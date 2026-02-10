// Ufunc (universal function) dispatch engine
//
// Architecture (from plan section 4.1):
//   ufunc_call(op, a, b, out?)
//     -> broadcast shapes
//     -> promote dtypes
//     -> allocate output (or validate `out`)
//     -> dispatch to kernel via generic strided iteration
//
// Current implementation: auto-vectorization-friendly scalar loops in f64 space.
// All elements are decoded to f64, operated on, then re-encoded to the result dtype.
// This is correct for all dtypes. SIMD specialization deferred to later.

use crate::broadcast::broadcast_binary;
use crate::dtype::{promote, DType};
use crate::error::NdarxResult;
use crate::flags::{compute_contiguity, ArrayFlags};
use crate::ndarray::NdArray;
use std::sync::Arc;

/// Supported unary ufunc operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnaryOp {
    Negative,
    Abs,
    Sqrt,
    Exp,
    Log,
}

/// Supported binary ufunc operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BinaryOp {
    Add,
    Subtract,
    Multiply,
    Divide,
    Power,
}

/// Supported comparison operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CompareOp {
    Equal,
    NotEqual,
    Less,
    LessEqual,
    Greater,
    GreaterEqual,
}

// ---------------------------------------------------------------------------
// Element decode/encode helpers (work in f64 space)
// ---------------------------------------------------------------------------

/// Decode a single element from raw bytes into f64.
/// For complex types, returns the real part.
fn decode_element(bytes: &[u8], dtype: DType) -> f64 {
    match dtype {
        DType::Bool => {
            if bytes[0] != 0 {
                1.0
            } else {
                0.0
            }
        }
        DType::Int8 => i8::from_ne_bytes([bytes[0]]) as f64,
        DType::Int16 => i16::from_ne_bytes(bytes[..2].try_into().unwrap_or([0; 2])) as f64,
        DType::Int32 => i32::from_ne_bytes(bytes[..4].try_into().unwrap_or([0; 4])) as f64,
        DType::Int64 => i64::from_ne_bytes(bytes[..8].try_into().unwrap_or([0; 8])) as f64,
        DType::Uint8 => bytes[0] as f64,
        DType::Uint16 => u16::from_ne_bytes(bytes[..2].try_into().unwrap_or([0; 2])) as f64,
        DType::Uint32 => u32::from_ne_bytes(bytes[..4].try_into().unwrap_or([0; 4])) as f64,
        DType::Uint64 => u64::from_ne_bytes(bytes[..8].try_into().unwrap_or([0; 8])) as f64,
        DType::Float16 => {
            half::f16::from_ne_bytes(bytes[..2].try_into().unwrap_or([0; 2])).to_f64()
        }
        DType::Float32 => f32::from_ne_bytes(bytes[..4].try_into().unwrap_or([0; 4])) as f64,
        DType::Float64 => f64::from_ne_bytes(bytes[..8].try_into().unwrap_or([0; 8])),
        DType::Complex64 => f32::from_ne_bytes(bytes[..4].try_into().unwrap_or([0; 4])) as f64,
        DType::Complex128 => f64::from_ne_bytes(bytes[..8].try_into().unwrap_or([0; 8])),
    }
}

/// Encode an f64 value into the target dtype, appending bytes to `out`.
fn encode_element(val: f64, dtype: DType, out: &mut Vec<u8>) {
    match dtype {
        DType::Bool => out.push(if val != 0.0 { 1 } else { 0 }),
        DType::Int8 => out.extend_from_slice(&(val as i8).to_ne_bytes()),
        DType::Int16 => out.extend_from_slice(&(val as i16).to_ne_bytes()),
        DType::Int32 => out.extend_from_slice(&(val as i32).to_ne_bytes()),
        DType::Int64 => out.extend_from_slice(&(val as i64).to_ne_bytes()),
        DType::Uint8 => out.extend_from_slice(&(val as u8).to_ne_bytes()),
        DType::Uint16 => out.extend_from_slice(&(val as u16).to_ne_bytes()),
        DType::Uint32 => out.extend_from_slice(&(val as u32).to_ne_bytes()),
        DType::Uint64 => out.extend_from_slice(&(val as u64).to_ne_bytes()),
        DType::Float16 => out.extend_from_slice(&half::f16::from_f64(val).to_ne_bytes()),
        DType::Float32 => out.extend_from_slice(&(val as f32).to_ne_bytes()),
        DType::Float64 => out.extend_from_slice(&val.to_ne_bytes()),
        DType::Complex64 => {
            out.extend_from_slice(&(val as f32).to_ne_bytes());
            out.extend_from_slice(&0.0f32.to_ne_bytes());
        }
        DType::Complex128 => {
            out.extend_from_slice(&val.to_ne_bytes());
            out.extend_from_slice(&0.0f64.to_ne_bytes());
        }
    }
}

// ---------------------------------------------------------------------------
// Strided element access
// ---------------------------------------------------------------------------

/// Compute the byte offset for a given multi-dimensional index using broadcast strides.
#[inline]
fn strided_offset(indices: &[usize], strides: &[isize], base_offset: usize) -> usize {
    let mut off = base_offset as isize;
    for (idx, &stride) in indices.iter().zip(strides.iter()) {
        off += *idx as isize * stride;
    }
    off as usize
}

/// Read one element from a buffer at a given byte offset with the given dtype.
#[inline]
fn read_element(buffer: &[u8], byte_offset: usize, dtype: DType) -> f64 {
    let itemsize = dtype.itemsize();
    decode_element(&buffer[byte_offset..byte_offset + itemsize], dtype)
}

// ---------------------------------------------------------------------------
// N-d index iteration (C-order)
// ---------------------------------------------------------------------------

/// Increment a multi-dimensional index in C order (rightmost dimension first).
/// Returns false if the index has wrapped around (iteration complete).
#[inline]
fn increment_indices(indices: &mut [usize], shape: &[usize]) -> bool {
    for d in (0..indices.len()).rev() {
        indices[d] += 1;
        if indices[d] < shape[d] {
            return true;
        }
        indices[d] = 0;
    }
    false
}

// ---------------------------------------------------------------------------
// Binary ufunc implementation
// ---------------------------------------------------------------------------

/// Apply a binary operation f64 -> f64.
fn apply_binary_op(op: BinaryOp, a: f64, b: f64) -> f64 {
    match op {
        BinaryOp::Add => a + b,
        BinaryOp::Subtract => a - b,
        BinaryOp::Multiply => a * b,
        BinaryOp::Divide => a / b,
        BinaryOp::Power => a.powf(b),
    }
}

/// Execute a binary ufunc on two arrays with broadcasting and dtype promotion.
pub fn binary_ufunc(op: BinaryOp, a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let promoted = promote(a.dtype(), b.dtype());
    // True division always produces float output (matching NumPy's np.divide).
    let result_dtype =
        if matches!(op, BinaryOp::Divide) && (promoted.is_integer() || promoted.is_bool()) {
            DType::Float64
        } else {
            promoted
        };

    // Broadcast shapes
    let br = broadcast_binary(a.shape(), a.strides_bytes(), b.shape(), b.strides_bytes())?;
    let out_shape = &br.shape;

    // Compute output size
    let out_size: usize = if out_shape.is_empty() {
        1
    } else {
        out_shape.iter().product()
    };
    let itemsize = result_dtype.itemsize();
    let mut out_buffer = Vec::with_capacity(out_size * itemsize);

    let a_buf = a.buffer();
    let b_buf = b.buffer();
    let a_offset = a.offset();
    let b_offset = b.offset();
    let a_dtype = a.dtype();
    let b_dtype = b.dtype();

    if out_shape.is_empty() {
        // 0-d: single element
        let va = read_element(a_buf, a_offset, a_dtype);
        let vb = read_element(b_buf, b_offset, b_dtype);
        encode_element(apply_binary_op(op, va, vb), result_dtype, &mut out_buffer);
    } else {
        let ndim = out_shape.len();
        let mut indices = vec![0usize; ndim];

        for _ in 0..out_size {
            let off_a = strided_offset(&indices, &br.strides_a, a_offset);
            let off_b = strided_offset(&indices, &br.strides_b, b_offset);
            let va = read_element(a_buf, off_a, a_dtype);
            let vb = read_element(b_buf, off_b, b_dtype);
            encode_element(apply_binary_op(op, va, vb), result_dtype, &mut out_buffer);
            increment_indices(&mut indices, out_shape);
        }
    }

    let strides = NdArray::c_strides(out_shape, itemsize);
    let (c_contig, f_contig) = compute_contiguity(out_shape, &strides, itemsize);

    NdArray::from_raw_parts(
        Arc::new(out_buffer),
        out_shape.to_vec(),
        strides,
        0,
        result_dtype,
        ArrayFlags {
            c_contiguous: c_contig,
            f_contiguous: f_contig,
            writeable: true,
            owns_data: true,
        },
    )
}

/// Execute a binary ufunc with a scalar (f64) as the second operand.
pub fn binary_ufunc_scalar(
    op: BinaryOp,
    a: &NdArray,
    scalar: f64,
    scalar_is_integer_like: bool,
) -> NdarxResult<NdArray> {
    use crate::dtype::promote_scalar_number;
    let promoted = promote_scalar_number(a.dtype(), scalar_is_integer_like);
    // True division always produces float output (matching NumPy's np.divide).
    let result_dtype =
        if matches!(op, BinaryOp::Divide) && (promoted.is_integer() || promoted.is_bool()) {
            DType::Float64
        } else {
            promoted
        };
    let shape = a.shape();
    let size = a.size();
    let itemsize = result_dtype.itemsize();
    let mut out_buffer = Vec::with_capacity(size * itemsize);

    let a_buf = a.buffer();
    let a_offset = a.offset();
    let a_dtype = a.dtype();
    let a_strides = a.strides_bytes();

    if shape.is_empty() {
        // 0-d
        let va = read_element(a_buf, a_offset, a_dtype);
        encode_element(
            apply_binary_op(op, va, scalar),
            result_dtype,
            &mut out_buffer,
        );
    } else {
        let ndim = shape.len();
        let mut indices = vec![0usize; ndim];
        for _ in 0..size {
            let off = strided_offset(&indices, a_strides, a_offset);
            let va = read_element(a_buf, off, a_dtype);
            encode_element(
                apply_binary_op(op, va, scalar),
                result_dtype,
                &mut out_buffer,
            );
            increment_indices(&mut indices, shape);
        }
    }

    let out_shape = shape.to_vec();
    let strides = NdArray::c_strides(&out_shape, itemsize);
    let (c_contig, f_contig) = compute_contiguity(&out_shape, &strides, itemsize);

    NdArray::from_raw_parts(
        Arc::new(out_buffer),
        out_shape,
        strides,
        0,
        result_dtype,
        ArrayFlags {
            c_contiguous: c_contig,
            f_contiguous: f_contig,
            writeable: true,
            owns_data: true,
        },
    )
}

/// Execute a binary ufunc with a scalar as the FIRST operand: scalar op array.
pub fn binary_ufunc_scalar_left(
    op: BinaryOp,
    scalar: f64,
    scalar_is_integer_like: bool,
    b: &NdArray,
) -> NdarxResult<NdArray> {
    use crate::dtype::promote_scalar_number;
    let promoted = promote_scalar_number(b.dtype(), scalar_is_integer_like);
    // True division always produces float output (matching NumPy's np.divide).
    let result_dtype =
        if matches!(op, BinaryOp::Divide) && (promoted.is_integer() || promoted.is_bool()) {
            DType::Float64
        } else {
            promoted
        };
    let shape = b.shape();
    let size = b.size();
    let itemsize = result_dtype.itemsize();
    let mut out_buffer = Vec::with_capacity(size * itemsize);

    let b_buf = b.buffer();
    let b_offset = b.offset();
    let b_dtype = b.dtype();
    let b_strides = b.strides_bytes();

    if shape.is_empty() {
        let vb = read_element(b_buf, b_offset, b_dtype);
        encode_element(
            apply_binary_op(op, scalar, vb),
            result_dtype,
            &mut out_buffer,
        );
    } else {
        let ndim = shape.len();
        let mut indices = vec![0usize; ndim];
        for _ in 0..size {
            let off = strided_offset(&indices, b_strides, b_offset);
            let vb = read_element(b_buf, off, b_dtype);
            encode_element(
                apply_binary_op(op, scalar, vb),
                result_dtype,
                &mut out_buffer,
            );
            increment_indices(&mut indices, shape);
        }
    }

    let out_shape = shape.to_vec();
    let strides = NdArray::c_strides(&out_shape, itemsize);
    let (c_contig, f_contig) = compute_contiguity(&out_shape, &strides, itemsize);

    NdArray::from_raw_parts(
        Arc::new(out_buffer),
        out_shape,
        strides,
        0,
        result_dtype,
        ArrayFlags {
            c_contiguous: c_contig,
            f_contiguous: f_contig,
            writeable: true,
            owns_data: true,
        },
    )
}

// ---------------------------------------------------------------------------
// Unary ufunc implementation
// ---------------------------------------------------------------------------

/// Apply a unary operation f64 -> f64.
fn apply_unary_op(op: UnaryOp, val: f64) -> f64 {
    match op {
        UnaryOp::Negative => -val,
        UnaryOp::Abs => val.abs(),
        UnaryOp::Sqrt => val.sqrt(),
        UnaryOp::Exp => val.exp(),
        UnaryOp::Log => val.ln(),
    }
}

/// Execute a unary ufunc on an array.
pub fn unary_ufunc(op: UnaryOp, a: &NdArray) -> NdarxResult<NdArray> {
    // For unary ops, result dtype matches input dtype (except bool->float64 for sqrt/exp/log)
    let result_dtype = unary_result_dtype(op, a.dtype());
    let shape = a.shape();
    let size = a.size();
    let itemsize = result_dtype.itemsize();
    let mut out_buffer = Vec::with_capacity(size * itemsize);

    let a_buf = a.buffer();
    let a_offset = a.offset();
    let a_dtype = a.dtype();
    let a_strides = a.strides_bytes();

    if shape.is_empty() {
        let va = read_element(a_buf, a_offset, a_dtype);
        encode_element(apply_unary_op(op, va), result_dtype, &mut out_buffer);
    } else {
        let ndim = shape.len();
        let mut indices = vec![0usize; ndim];
        for _ in 0..size {
            let off = strided_offset(&indices, a_strides, a_offset);
            let va = read_element(a_buf, off, a_dtype);
            encode_element(apply_unary_op(op, va), result_dtype, &mut out_buffer);
            increment_indices(&mut indices, shape);
        }
    }

    let out_shape = shape.to_vec();
    let strides = NdArray::c_strides(&out_shape, itemsize);
    let (c_contig, f_contig) = compute_contiguity(&out_shape, &strides, itemsize);

    NdArray::from_raw_parts(
        Arc::new(out_buffer),
        out_shape,
        strides,
        0,
        result_dtype,
        ArrayFlags {
            c_contiguous: c_contig,
            f_contiguous: f_contig,
            writeable: true,
            owns_data: true,
        },
    )
}

/// Determine the result dtype for a unary op.
/// Negative promotes bool to int8 (matching NumPy). Abs preserves dtype.
/// Sqrt/exp/log promote bool/int to float64.
fn unary_result_dtype(op: UnaryOp, input: DType) -> DType {
    match op {
        UnaryOp::Negative => {
            if input.is_bool() {
                DType::Int8
            } else {
                input
            }
        }
        UnaryOp::Abs => input,
        UnaryOp::Sqrt | UnaryOp::Exp | UnaryOp::Log => {
            if input.is_float() || input.is_complex() {
                input
            } else {
                DType::Float64
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Comparison ufunc implementation
// ---------------------------------------------------------------------------

fn apply_compare_op(op: CompareOp, a: f64, b: f64) -> bool {
    match op {
        CompareOp::Equal => a == b,
        CompareOp::NotEqual => a != b,
        CompareOp::Less => a < b,
        CompareOp::LessEqual => a <= b,
        CompareOp::Greater => a > b,
        CompareOp::GreaterEqual => a >= b,
    }
}

/// Execute a comparison ufunc on two arrays. Returns a Bool-dtype array.
pub fn compare_ufunc(op: CompareOp, a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let br = broadcast_binary(a.shape(), a.strides_bytes(), b.shape(), b.strides_bytes())?;
    let out_shape = &br.shape;
    let out_size: usize = if out_shape.is_empty() {
        1
    } else {
        out_shape.iter().product()
    };
    let mut out_buffer = Vec::with_capacity(out_size);

    let a_buf = a.buffer();
    let b_buf = b.buffer();
    let a_offset = a.offset();
    let b_offset = b.offset();
    let a_dtype = a.dtype();
    let b_dtype = b.dtype();

    if out_shape.is_empty() {
        let va = read_element(a_buf, a_offset, a_dtype);
        let vb = read_element(b_buf, b_offset, b_dtype);
        out_buffer.push(if apply_compare_op(op, va, vb) { 1 } else { 0 });
    } else {
        let ndim = out_shape.len();
        let mut indices = vec![0usize; ndim];
        for _ in 0..out_size {
            let off_a = strided_offset(&indices, &br.strides_a, a_offset);
            let off_b = strided_offset(&indices, &br.strides_b, b_offset);
            let va = read_element(a_buf, off_a, a_dtype);
            let vb = read_element(b_buf, off_b, b_dtype);
            out_buffer.push(if apply_compare_op(op, va, vb) { 1 } else { 0 });
            increment_indices(&mut indices, out_shape);
        }
    }

    let result_dtype = DType::Bool;
    let strides = NdArray::c_strides(out_shape, 1);
    let (c_contig, f_contig) = compute_contiguity(out_shape, &strides, 1);

    NdArray::from_raw_parts(
        Arc::new(out_buffer),
        out_shape.to_vec(),
        strides,
        0,
        result_dtype,
        ArrayFlags {
            c_contiguous: c_contig,
            f_contiguous: f_contig,
            writeable: true,
            owns_data: true,
        },
    )
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn arr_1d(data: &[f64]) -> NdArray {
        NdArray::from_f64_vec(data, &[data.len()], DType::Float64).unwrap()
    }

    fn arr_items(a: &NdArray) -> Vec<f64> {
        let size = a.size();
        let ndim = a.ndim();
        if ndim == 0 {
            return vec![a.item(&[]).unwrap()];
        }
        let shape = a.shape();
        let mut indices = vec![0usize; ndim];
        let mut result = Vec::with_capacity(size);
        for _ in 0..size {
            result.push(a.item(&indices).unwrap());
            increment_indices(&mut indices, shape);
        }
        result
    }

    #[test]
    fn test_add_same_shape() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let b = arr_1d(&[4.0, 5.0, 6.0]);
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![5.0, 7.0, 9.0]);
    }

    #[test]
    fn test_subtract() {
        let a = arr_1d(&[10.0, 20.0, 30.0]);
        let b = arr_1d(&[1.0, 2.0, 3.0]);
        let c = binary_ufunc(BinaryOp::Subtract, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![9.0, 18.0, 27.0]);
    }

    #[test]
    fn test_multiply() {
        let a = arr_1d(&[2.0, 3.0, 4.0]);
        let b = arr_1d(&[5.0, 6.0, 7.0]);
        let c = binary_ufunc(BinaryOp::Multiply, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![10.0, 18.0, 28.0]);
    }

    #[test]
    fn test_divide() {
        let a = arr_1d(&[10.0, 20.0, 30.0]);
        let b = arr_1d(&[2.0, 5.0, 6.0]);
        let c = binary_ufunc(BinaryOp::Divide, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![5.0, 4.0, 5.0]);
    }

    #[test]
    fn test_power() {
        let a = arr_1d(&[2.0, 3.0, 4.0]);
        let b = arr_1d(&[3.0, 2.0, 0.5]);
        let c = binary_ufunc(BinaryOp::Power, &a, &b).unwrap();
        let items = arr_items(&c);
        assert!((items[0] - 8.0).abs() < 1e-10);
        assert!((items[1] - 9.0).abs() < 1e-10);
        assert!((items[2] - 2.0).abs() < 1e-10);
    }

    #[test]
    fn test_binary_broadcast() {
        // (3,) + (1,) -> (3,)
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let b = arr_1d(&[10.0]);
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![11.0, 12.0, 13.0]);
    }

    #[test]
    fn test_binary_broadcast_2d() {
        // (2, 3) + (3,) -> (2, 3)
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let b = arr_1d(&[10.0, 20.0, 30.0]);
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(c.shape(), &[2, 3]);
        assert_eq!(arr_items(&c), vec![11.0, 22.0, 33.0, 14.0, 25.0, 36.0]);
    }

    #[test]
    fn test_binary_scalar() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let c = binary_ufunc_scalar(BinaryOp::Add, &a, 10.0, true).unwrap();
        assert_eq!(arr_items(&c), vec![11.0, 12.0, 13.0]);
    }

    #[test]
    fn test_binary_scalar_left() {
        let b = arr_1d(&[1.0, 2.0, 3.0]);
        let c = binary_ufunc_scalar_left(BinaryOp::Subtract, 10.0, true, &b).unwrap();
        assert_eq!(arr_items(&c), vec![9.0, 8.0, 7.0]);
    }

    #[test]
    fn test_binary_0d() {
        let a = NdArray::from_f64_vec(&[5.0], &[], DType::Float64).unwrap();
        let b = NdArray::from_f64_vec(&[3.0], &[], DType::Float64).unwrap();
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(c.shape(), &[] as &[usize]);
        assert_eq!(arr_items(&c), vec![8.0]);
    }

    #[test]
    fn test_binary_dtype_promotion() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Int32).unwrap();
        let b = NdArray::from_f64_vec(&[0.5, 1.5, 2.5], &[3], DType::Float64).unwrap();
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
    }

    #[test]
    fn test_negative() {
        let a = arr_1d(&[1.0, -2.0, 3.0]);
        let c = unary_ufunc(UnaryOp::Negative, &a).unwrap();
        assert_eq!(arr_items(&c), vec![-1.0, 2.0, -3.0]);
    }

    #[test]
    fn test_abs() {
        let a = arr_1d(&[-1.0, 2.0, -3.0]);
        let c = unary_ufunc(UnaryOp::Abs, &a).unwrap();
        assert_eq!(arr_items(&c), vec![1.0, 2.0, 3.0]);
    }

    #[test]
    fn test_sqrt() {
        let a = arr_1d(&[4.0, 9.0, 16.0]);
        let c = unary_ufunc(UnaryOp::Sqrt, &a).unwrap();
        assert_eq!(arr_items(&c), vec![2.0, 3.0, 4.0]);
    }

    #[test]
    fn test_exp_log_roundtrip() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let e = unary_ufunc(UnaryOp::Exp, &a).unwrap();
        let l = unary_ufunc(UnaryOp::Log, &e).unwrap();
        let items = arr_items(&l);
        for (i, &v) in items.iter().enumerate() {
            assert!((v - (i as f64 + 1.0)).abs() < 1e-10);
        }
    }

    #[test]
    fn test_unary_0d() {
        let a = NdArray::from_f64_vec(&[-5.0], &[], DType::Float64).unwrap();
        let c = unary_ufunc(UnaryOp::Abs, &a).unwrap();
        assert_eq!(c.shape(), &[] as &[usize]);
        assert_eq!(arr_items(&c), vec![5.0]);
    }

    #[test]
    fn test_compare_equal() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let b = arr_1d(&[1.0, 0.0, 3.0]);
        let c = compare_ufunc(CompareOp::Equal, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Bool);
        assert_eq!(arr_items(&c), vec![1.0, 0.0, 1.0]);
    }

    #[test]
    fn test_compare_less() {
        let a = arr_1d(&[1.0, 5.0, 3.0]);
        let b = arr_1d(&[2.0, 3.0, 3.0]);
        let c = compare_ufunc(CompareOp::Less, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![1.0, 0.0, 0.0]);
    }

    #[test]
    fn test_compare_broadcast() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let b = arr_1d(&[2.0, 2.0, 2.0]);
        let c = compare_ufunc(CompareOp::Greater, &a, &b).unwrap();
        assert_eq!(c.shape(), &[2, 3]);
        assert_eq!(arr_items(&c), vec![0.0, 0.0, 1.0, 1.0, 1.0, 1.0]);
    }

    #[test]
    fn test_unary_int_sqrt_promotes() {
        let a = NdArray::from_f64_vec(&[4.0, 9.0], &[2], DType::Int32).unwrap();
        let c = unary_ufunc(UnaryOp::Sqrt, &a).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
        assert_eq!(arr_items(&c), vec![2.0, 3.0]);
    }

    #[test]
    fn test_binary_empty_array() {
        let a = NdArray::zeros(&[0], DType::Float64);
        let b = NdArray::zeros(&[0], DType::Float64);
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(c.shape(), &[0]);
        assert_eq!(c.size(), 0);
    }

    // -- NaN propagation in binary ops --

    #[test]
    fn test_add_nan_propagates() {
        let a = arr_1d(&[1.0, f64::NAN, 3.0]);
        let b = arr_1d(&[4.0, 5.0, 6.0]);
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        let items = arr_items(&c);
        assert_eq!(items[0], 5.0);
        assert!(items[1].is_nan());
        assert_eq!(items[2], 9.0);
    }

    #[test]
    fn test_multiply_nan() {
        let a = arr_1d(&[f64::NAN, 2.0]);
        let b = arr_1d(&[0.0, f64::NAN]);
        let c = binary_ufunc(BinaryOp::Multiply, &a, &b).unwrap();
        let items = arr_items(&c);
        assert!(items[0].is_nan());
        assert!(items[1].is_nan());
    }

    // -- Division by zero --

    #[test]
    fn test_divide_by_zero() {
        let a = arr_1d(&[1.0, 0.0, -1.0]);
        let b = arr_1d(&[0.0, 0.0, 0.0]);
        let c = binary_ufunc(BinaryOp::Divide, &a, &b).unwrap();
        let items = arr_items(&c);
        assert_eq!(items[0], f64::INFINITY);
        assert!(items[1].is_nan()); // 0/0 = NaN
        assert_eq!(items[2], f64::NEG_INFINITY);
    }

    // -- Ufuncs on non-contiguous (transposed) arrays --

    #[test]
    fn test_add_transposed() {
        // a = [[1,2,3],[4,5,6]], t = a.T = [[1,4],[2,5],[3,6]] shape (3,2)
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let t = a.transpose();
        let ones = NdArray::from_f64_vec(
            &[10.0, 20.0, 30.0, 40.0, 50.0, 60.0],
            &[3, 2],
            DType::Float64,
        )
        .unwrap();
        let c = binary_ufunc(BinaryOp::Add, &t, &ones).unwrap();
        assert_eq!(c.shape(), &[3, 2]);
        let items = arr_items(&c);
        assert_eq!(items, vec![11.0, 24.0, 32.0, 45.0, 53.0, 66.0]);
    }

    #[test]
    fn test_unary_transposed() {
        let a = NdArray::from_f64_vec(&[1.0, -2.0, 3.0, -4.0], &[2, 2], DType::Float64).unwrap();
        let t = a.transpose();
        let c = unary_ufunc(UnaryOp::Abs, &t).unwrap();
        assert_eq!(c.shape(), &[2, 2]);
        // t = [[1,3],[-2,-4]], abs = [[1,3],[2,4]]
        let items = arr_items(&c);
        assert_eq!(items, vec![1.0, 3.0, 2.0, 4.0]);
    }

    // -- Compare with NaN (NaN != NaN) --

    #[test]
    fn test_compare_nan_not_equal_to_self() {
        let a = arr_1d(&[f64::NAN, 1.0, f64::NAN]);
        let b = arr_1d(&[f64::NAN, 1.0, 2.0]);
        let c = compare_ufunc(CompareOp::Equal, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![0.0, 1.0, 0.0]); // NaN != NaN
    }

    // -- Scalar ops on 0-d arrays --

    #[test]
    fn test_scalar_add_0d() {
        let a = NdArray::from_f64_vec(&[5.0], &[], DType::Float64).unwrap();
        let c = binary_ufunc_scalar(BinaryOp::Add, &a, 10.0, true).unwrap();
        assert_eq!(c.shape(), &[] as &[usize]);
        assert_eq!(arr_items(&c), vec![15.0]);
    }

    #[test]
    fn test_scalar_left_0d() {
        let b = NdArray::from_f64_vec(&[3.0], &[], DType::Float64).unwrap();
        let c = binary_ufunc_scalar_left(BinaryOp::Subtract, 10.0, true, &b).unwrap();
        assert_eq!(arr_items(&c), vec![7.0]);
    }

    // -- Unary sqrt of negative produces NaN --

    #[test]
    fn test_sqrt_negative_nan() {
        let a = arr_1d(&[-1.0, 4.0]);
        let c = unary_ufunc(UnaryOp::Sqrt, &a).unwrap();
        let items = arr_items(&c);
        assert!(items[0].is_nan());
        assert_eq!(items[1], 2.0);
    }

    // -- Log of zero and negative --

    #[test]
    fn test_log_zero_and_negative() {
        let a = arr_1d(&[0.0, -1.0, 1.0]);
        let c = unary_ufunc(UnaryOp::Log, &a).unwrap();
        let items = arr_items(&c);
        assert_eq!(items[0], f64::NEG_INFINITY);
        assert!(items[1].is_nan());
        assert_eq!(items[2], 0.0);
    }

    // -- Bug fix: negative on Bool promotes to Int8 (matching NumPy) --

    #[test]
    fn test_negative_bool_promotes_to_int8() {
        let a = NdArray::from_f64_vec(&[1.0, 0.0], &[2], DType::Bool).unwrap();
        let c = unary_ufunc(UnaryOp::Negative, &a).unwrap();
        assert_eq!(c.dtype(), DType::Int8);
        let items = arr_items(&c);
        assert_eq!(items[0], -1.0); // -True = -1
        assert_eq!(items[1], 0.0); // -False = 0
    }

    #[test]
    fn test_negative_int32_preserves_dtype() {
        let a = NdArray::from_f64_vec(&[1.0, -2.0, 3.0], &[3], DType::Int32).unwrap();
        let c = unary_ufunc(UnaryOp::Negative, &a).unwrap();
        assert_eq!(c.dtype(), DType::Int32);
        assert_eq!(arr_items(&c), vec![-1.0, 2.0, -3.0]);
    }

    #[test]
    fn test_abs_bool_preserves_dtype() {
        let a = NdArray::from_f64_vec(&[1.0, 0.0], &[2], DType::Bool).unwrap();
        let c = unary_ufunc(UnaryOp::Abs, &a).unwrap();
        assert_eq!(c.dtype(), DType::Bool);
        assert_eq!(arr_items(&c), vec![1.0, 0.0]);
    }

    // -- Bug fix: divide on integers produces float64 (matching NumPy) --

    #[test]
    fn test_divide_int32_produces_float64() {
        let a = NdArray::from_f64_vec(&[10.0, 7.0], &[2], DType::Int32).unwrap();
        let b = NdArray::from_f64_vec(&[3.0, 2.0], &[2], DType::Int32).unwrap();
        let c = binary_ufunc(BinaryOp::Divide, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
        let items = arr_items(&c);
        assert!((items[0] - 10.0 / 3.0).abs() < 1e-14);
        assert_eq!(items[1], 3.5);
    }

    #[test]
    fn test_divide_uint8_produces_float64() {
        let a = NdArray::from_f64_vec(&[10.0], &[1], DType::Uint8).unwrap();
        let b = NdArray::from_f64_vec(&[4.0], &[1], DType::Uint8).unwrap();
        let c = binary_ufunc(BinaryOp::Divide, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
        assert_eq!(arr_items(&c), vec![2.5]);
    }

    #[test]
    fn test_divide_bool_produces_float64() {
        let a = NdArray::from_f64_vec(&[1.0, 0.0], &[2], DType::Bool).unwrap();
        let b = NdArray::from_f64_vec(&[1.0, 1.0], &[2], DType::Bool).unwrap();
        let c = binary_ufunc(BinaryOp::Divide, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
        assert_eq!(arr_items(&c), vec![1.0, 0.0]);
    }

    #[test]
    fn test_divide_float32_stays_float32() {
        let a = NdArray::from_f64_vec(&[10.0, 7.0], &[2], DType::Float32).unwrap();
        let b = NdArray::from_f64_vec(&[3.0, 2.0], &[2], DType::Float32).unwrap();
        let c = binary_ufunc(BinaryOp::Divide, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float32); // already float, no override needed
    }

    #[test]
    fn test_divide_scalar_int32_produces_float64() {
        let a = NdArray::from_f64_vec(&[10.0, 7.0], &[2], DType::Int32).unwrap();
        let c = binary_ufunc_scalar(BinaryOp::Divide, &a, 3.0, true).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
        let items = arr_items(&c);
        assert!((items[0] - 10.0 / 3.0).abs() < 1e-14);
    }

    #[test]
    fn test_divide_scalar_left_int32_produces_float64() {
        let b = NdArray::from_f64_vec(&[3.0, 4.0], &[2], DType::Int32).unwrap();
        let c = binary_ufunc_scalar_left(BinaryOp::Divide, 10.0, true, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
        let items = arr_items(&c);
        assert!((items[0] - 10.0 / 3.0).abs() < 1e-14);
        assert_eq!(items[1], 2.5);
    }

    // -- add/multiply on int32 still produce int32 (not affected by divide fix) --

    #[test]
    fn test_add_int32_stays_int32() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0], &[2], DType::Int32).unwrap();
        let b = NdArray::from_f64_vec(&[3.0, 4.0], &[2], DType::Int32).unwrap();
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Int32);
        assert_eq!(arr_items(&c), vec![4.0, 6.0]);
    }

    #[test]
    fn test_multiply_int32_stays_int32() {
        let a = NdArray::from_f64_vec(&[2.0, 3.0], &[2], DType::Int32).unwrap();
        let b = NdArray::from_f64_vec(&[4.0, 5.0], &[2], DType::Int32).unwrap();
        let c = binary_ufunc(BinaryOp::Multiply, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Int32);
        assert_eq!(arr_items(&c), vec![8.0, 15.0]);
    }

    // -- power on sliced (non-contiguous) array --

    #[test]
    fn test_power_on_sliced_array() {
        let a = NdArray::arange(1.0, 5.0, 1.0, DType::Float64).unwrap(); // [1,2,3,4]
        let s = a.slice_axis(0, Some(0), Some(3), 1).unwrap(); // [1,2,3]
        let b = NdArray::from_f64_vec(&[2.0, 2.0, 2.0], &[3], DType::Float64).unwrap();
        let c = binary_ufunc(BinaryOp::Power, &s, &b).unwrap();
        assert_eq!(arr_items(&c), vec![1.0, 4.0, 9.0]);
    }

    // -- compare on non-contiguous (sliced) array --

    #[test]
    fn test_compare_on_sliced_array() {
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Float64).unwrap();
        let s = a.slice_axis(0, Some(1), Some(4), 1).unwrap(); // [1,2,3]
        let b = NdArray::from_f64_vec(&[2.0, 2.0, 2.0], &[3], DType::Float64).unwrap();
        let c = compare_ufunc(CompareOp::Less, &s, &b).unwrap();
        assert_eq!(c.dtype(), DType::Bool);
        assert_eq!(arr_items(&c), vec![1.0, 0.0, 0.0]);
    }

    // -- unary on sliced array --

    #[test]
    fn test_unary_on_sliced_array() {
        let a = NdArray::from_f64_vec(&[1.0, -2.0, 3.0, -4.0, 5.0], &[5], DType::Float64).unwrap();
        let s = a.slice_axis(0, Some(1), Some(4), 1).unwrap(); // [-2, 3, -4]
        let c = unary_ufunc(UnaryOp::Abs, &s).unwrap();
        assert_eq!(arr_items(&c), vec![2.0, 3.0, 4.0]);
    }

    // -- scalar_left on 0-d array --

    #[test]
    fn test_scalar_left_subtract_0d() {
        let b = NdArray::from_f64_vec(&[3.0], &[], DType::Float64).unwrap();
        let c = binary_ufunc_scalar_left(BinaryOp::Subtract, 10.0, true, &b).unwrap();
        assert_eq!(c.ndim(), 0);
        assert_eq!(arr_items(&c), vec![7.0]);
    }

    // -- power int32 preserves dtype --

    #[test]
    fn test_power_int32_preserves_dtype() {
        let a = NdArray::from_f64_vec(&[2.0, 3.0], &[2], DType::Int32).unwrap();
        let b = NdArray::from_f64_vec(&[3.0, 2.0], &[2], DType::Int32).unwrap();
        let c = binary_ufunc(BinaryOp::Power, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Int32);
        assert_eq!(arr_items(&c), vec![8.0, 9.0]);
    }
}
