// BLAS/LAPACK integration — Phase 4 implementation
//
// Uses the `matrixmultiply` crate for efficient GEMM (pure Rust, no external
// BLAS dependency). This gives good performance across all platforms without
// the complexity of linking OpenBLAS/MKL.
//
// Supported operations:
// - dot(a, b): NumPy-compatible dot product
//   - 1D × 1D → scalar (inner product)
//   - 2D × 2D → matrix multiply
//   - 1D × 2D → vector-matrix (treated as (1,K)×(K,N) → (N,))
//   - 2D × 1D → matrix-vector (treated as (M,K)×(K,1) → (M,))
// - matmul(a, b): NumPy-compatible matrix multiply
//   - Same as dot for 1D/2D cases
//   - N-D: broadcasts batch dimensions, contracts last of a with second-to-last of b
//
// LAPACK routines deferred to Phase 7.

use crate::dtype::{promote, DType};
use crate::error::{NdarxError, NdarxResult};
use crate::flags::{compute_contiguity, ArrayFlags};
use crate::ndarray::NdArray;
#[cfg(feature = "openblas")]
use cblas_sys::{
    cblas_dgemm, CBLAS_LAYOUT::CblasRowMajor, CBLAS_TRANSPOSE::CblasNoTrans,
};
use std::sync::Arc;

const PARALLEL_DGEMM_MIN_FLOPS: usize = 256_000;

/// Compile-time selected matmul backend descriptor.
#[cfg(feature = "mkl")]
pub fn configured_matmul_backend() -> &'static str {
    "mkl"
}

/// Compile-time selected matmul backend descriptor.
#[cfg(all(not(feature = "mkl"), feature = "openblas"))]
pub fn configured_matmul_backend() -> &'static str {
    "openblas"
}

/// Compile-time selected matmul backend descriptor.
#[cfg(all(
    not(feature = "mkl"),
    not(feature = "openblas"),
    feature = "faer-backend"
))]
pub fn configured_matmul_backend() -> &'static str {
    "faer"
}

/// Compile-time selected matmul backend descriptor.
#[cfg(all(
    not(feature = "mkl"),
    not(feature = "openblas"),
    not(feature = "faer-backend")
))]
pub fn configured_matmul_backend() -> &'static str {
    "matrixmultiply"
}

#[cfg(feature = "openblas")]
fn dgemm_backend(a_data: &[f64], b_data: &[f64], c_data: &mut [f64], m: usize, k: usize, n: usize) {
    unsafe {
        cblas_dgemm(
            CblasRowMajor,
            CblasNoTrans,
            CblasNoTrans,
            m as i32,
            n as i32,
            k as i32,
            1.0,
            a_data.as_ptr(),
            k as i32,
            b_data.as_ptr(),
            n as i32,
            0.0,
            c_data.as_mut_ptr(),
            n as i32,
        );
    }
}

#[cfg(all(feature = "mkl", not(feature = "openblas")))]
fn dgemm_backend(a_data: &[f64], b_data: &[f64], c_data: &mut [f64], m: usize, k: usize, n: usize) {
    unsafe {
        matrixmultiply::dgemm(
            m,
            k,
            n,
            1.0,
            a_data.as_ptr(),
            k as isize,
            1,
            b_data.as_ptr(),
            n as isize,
            1,
            0.0,
            c_data.as_mut_ptr(),
            n as isize,
            1,
        );
    }
}

#[cfg(all(
    not(feature = "openblas"),
    not(feature = "mkl"),
    feature = "faer-backend"
))]
fn dgemm_backend(a_data: &[f64], b_data: &[f64], c_data: &mut [f64], m: usize, k: usize, n: usize) {
    let a = faer::mat::from_row_major_slice(a_data, m, k);
    let b = faer::mat::from_row_major_slice(b_data, k, n);
    let c = &a * &b;
    for i in 0..m {
        let row_offset = i * n;
        for j in 0..n {
            c_data[row_offset + j] = c[(i, j)];
        }
    }
}

#[cfg(all(
    not(feature = "openblas"),
    not(feature = "mkl"),
    not(feature = "faer-backend")
))]
fn dgemm_backend(a_data: &[f64], b_data: &[f64], c_data: &mut [f64], m: usize, k: usize, n: usize) {
    unsafe {
        matrixmultiply::dgemm(
            m,
            k,
            n,
            1.0,
            a_data.as_ptr(),
            k as isize,
            1,
            b_data.as_ptr(),
            n as isize,
            1,
            0.0,
            c_data.as_mut_ptr(),
            n as isize,
            1,
        );
    }
}

// ---------------------------------------------------------------------------
// Parallel DGEMM helper (P1-A)
// ---------------------------------------------------------------------------

/// Perform DGEMM (C = A × B) on f64 slices.
///
/// For matrices larger than ~1M FLOPs, splits output rows across rayon
/// threads. Each thread runs its own GEMM on a disjoint subset of rows,
/// reading all of B. The output regions never overlap, so this is safe.
fn dgemm_auto(a_data: &[f64], b_data: &[f64], c_data: &mut [f64], m: usize, k: usize, n: usize) {
    #[cfg(feature = "parallel")]
    {
        let flops = m.saturating_mul(k).saturating_mul(n);
        if flops > PARALLEL_DGEMM_MIN_FLOPS && n > 0 && m > 1 {
            use rayon::prelude::*;

            let num_threads = rayon::current_num_threads().max(1);
            let chunk_rows = m.div_ceil(num_threads);

            c_data
                .par_chunks_mut(chunk_rows * n)
                .enumerate()
                .for_each(|(chunk_idx, chunk)| {
                    let row_start = chunk_idx * chunk_rows;
                    let rows_in_chunk = chunk.len() / n;
                    if rows_in_chunk > 0 {
                        let a_start = row_start * k;
                        let a_end = a_start + rows_in_chunk * k;
                        dgemm_backend(&a_data[a_start..a_end], b_data, chunk, rows_in_chunk, k, n);
                    }
                });
            return;
        }
    }

    // Single-threaded GEMM for small matrices or when parallel feature is off
    dgemm_backend(a_data, b_data, c_data, m, k, n);
}

#[inline]
fn try_as_f64(buf: &[u8], offset: usize, count: usize) -> Option<&[f64]> {
    let bytes = count.checked_mul(std::mem::size_of::<f64>())?;
    let end = offset.checked_add(bytes)?;
    if end > buf.len() {
        return None;
    }
    bytemuck::try_cast_slice(&buf[offset..end]).ok()
}

// ---------------------------------------------------------------------------
// Element decode helper (f64 space, matching ufunc/reduce pattern)
// ---------------------------------------------------------------------------

#[allow(clippy::expect_used)]
fn blas_expect_prefix<const N: usize>(bytes: &[u8], message: &'static str) -> [u8; N] {
    bytes
        .get(..N)
        .and_then(|slice| slice.try_into().ok())
        .expect(message)
}

#[allow(clippy::expect_used)]
fn decode_element(bytes: &[u8], dtype: DType) -> f64 {
    match dtype {
        DType::Bool => {
            if *bytes.first().expect("blas decode invariant violated: bool requires 1 byte") != 0 {
                1.0
            } else {
                0.0
            }
        }
        DType::Int8 => i8::from_ne_bytes([*bytes.first().expect(
            "blas decode invariant violated: int8 requires 1 byte",
        )]) as f64,
        DType::Int16 => i16::from_ne_bytes(blas_expect_prefix(
            bytes,
            "blas decode invariant violated: int16 requires 2 bytes",
        )) as f64,
        DType::Int32 => i32::from_ne_bytes(blas_expect_prefix(
            bytes,
            "blas decode invariant violated: int32 requires 4 bytes",
        )) as f64,
        DType::Int64 => i64::from_ne_bytes(blas_expect_prefix(
            bytes,
            "blas decode invariant violated: int64 requires 8 bytes",
        )) as f64,
        DType::Uint8 => *bytes.first().expect(
            "blas decode invariant violated: uint8 requires 1 byte",
        ) as f64,
        DType::Uint16 => u16::from_ne_bytes(blas_expect_prefix(
            bytes,
            "blas decode invariant violated: uint16 requires 2 bytes",
        )) as f64,
        DType::Uint32 => u32::from_ne_bytes(blas_expect_prefix(
            bytes,
            "blas decode invariant violated: uint32 requires 4 bytes",
        )) as f64,
        DType::Uint64 => u64::from_ne_bytes(blas_expect_prefix(
            bytes,
            "blas decode invariant violated: uint64 requires 8 bytes",
        )) as f64,
        DType::Float16 => {
            half::f16::from_ne_bytes(blas_expect_prefix(
                bytes,
                "blas decode invariant violated: float16 requires 2 bytes",
            )).to_f64()
        }
        DType::Float32 => f32::from_ne_bytes(blas_expect_prefix(
            bytes,
            "blas decode invariant violated: float32 requires 4 bytes",
        )) as f64,
        DType::Float64 => f64::from_ne_bytes(blas_expect_prefix(
            bytes,
            "blas decode invariant violated: float64 requires 8 bytes",
        )),
        DType::Complex64 => f32::from_ne_bytes(blas_expect_prefix(
            bytes,
            "blas decode invariant violated: complex64 requires 4 bytes",
        )) as f64,
        DType::Complex128 => f64::from_ne_bytes(blas_expect_prefix(
            bytes,
            "blas decode invariant violated: complex128 requires 8 bytes",
        )),
    }
}

fn encode_element(val: f64, dtype: DType, out: &mut Vec<u8>) {
    use crate::dtype::{wrap_signed_from_f64, wrap_unsigned_from_f64};
    match dtype {
        DType::Bool => out.push(if val != 0.0 { 1 } else { 0 }),
        DType::Int8 => out.extend_from_slice(&(wrap_signed_from_f64(val, 8) as i8).to_ne_bytes()),
        DType::Int16 => {
            out.extend_from_slice(&(wrap_signed_from_f64(val, 16) as i16).to_ne_bytes())
        }
        DType::Int32 => {
            out.extend_from_slice(&(wrap_signed_from_f64(val, 32) as i32).to_ne_bytes())
        }
        DType::Int64 => out.extend_from_slice(&wrap_signed_from_f64(val, 64).to_ne_bytes()),
        DType::Uint8 => {
            out.extend_from_slice(&(wrap_unsigned_from_f64(val, 8) as u8).to_ne_bytes())
        }
        DType::Uint16 => {
            out.extend_from_slice(&(wrap_unsigned_from_f64(val, 16) as u16).to_ne_bytes())
        }
        DType::Uint32 => {
            out.extend_from_slice(&(wrap_unsigned_from_f64(val, 32) as u32).to_ne_bytes())
        }
        DType::Uint64 => out.extend_from_slice(&wrap_unsigned_from_f64(val, 64).to_ne_bytes()),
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

#[inline]
fn read_element(buffer: &[u8], byte_offset: usize, dtype: DType) -> f64 {
    let itemsize = dtype.itemsize();
    decode_element(&buffer[byte_offset..byte_offset + itemsize], dtype)
}

// ---------------------------------------------------------------------------
// Collect array elements to f64 vec (handles strides)
// ---------------------------------------------------------------------------

fn to_f64_flat(a: &NdArray) -> Vec<f64> {
    let size = a.size();
    let mut result = Vec::with_capacity(size);
    let buf = a.buffer();
    let offset = a.offset();
    let dtype = a.dtype();
    let shape = a.shape();
    let strides = a.strides_bytes();
    let ndim = a.ndim();

    if ndim == 0 {
        result.push(read_element(buf, offset, dtype));
        return result;
    }

    let mut indices = vec![0usize; ndim];
    for _ in 0..size {
        let mut off = offset as isize;
        for (idx, &stride) in indices.iter().zip(strides.iter()) {
            off += *idx as isize * stride;
        }
        result.push(read_element(buf, off as usize, dtype));

        // Increment indices in C order
        for d in (0..ndim).rev() {
            indices[d] += 1;
            if indices[d] < shape[d] {
                break;
            }
            indices[d] = 0;
        }
    }
    result
}

#[inline]
fn c_strides_elems(shape: &[usize]) -> Vec<usize> {
    let mut strides = vec![0usize; shape.len()];
    let mut stride = 1usize;
    for d in (0..shape.len()).rev() {
        strides[d] = stride;
        stride = stride.saturating_mul(shape[d]);
    }
    strides
}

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
// Result dtype for matmul/dot
// ---------------------------------------------------------------------------

fn matmul_result_dtype(a_dtype: DType, b_dtype: DType) -> DType {
    // NumPy preserves the promoted operand dtype for dot/matmul.
    // Examples:
    // - int32 @ int32 -> int32
    // - bool @ bool -> bool
    // - float32 @ float64 -> float64
    promote(a_dtype, b_dtype)
}

/// Dot behavior when at least one operand is 0-d: elementwise multiply.
/// Uses dot/matmul integer wrapping encode semantics (not ufunc cast semantics).
fn dot_with_scalar_operand(a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let (scalar, other) = if a.ndim() == 0 {
        (read_element(a.buffer(), a.offset(), a.dtype()), b)
    } else {
        (read_element(b.buffer(), b.offset(), b.dtype()), a)
    };

    let result_dtype = matmul_result_dtype(a.dtype(), b.dtype());
    let out_shape = other.shape().to_vec();
    let values = to_f64_flat(other);
    let mut out_buffer = Vec::with_capacity(values.len() * result_dtype.itemsize());
    for v in values {
        encode_element(scalar * v, result_dtype, &mut out_buffer);
    }

    let strides = NdArray::c_strides(&out_shape, result_dtype.itemsize());
    let (c, f) = compute_contiguity(&out_shape, &strides, result_dtype.itemsize());
    NdArray::from_raw_parts(
        Arc::new(out_buffer),
        out_shape,
        strides,
        0,
        result_dtype,
        ArrayFlags {
            c_contiguous: c,
            f_contiguous: f,
            writeable: true,
            owns_data: true,
        },
    )
}

// ---------------------------------------------------------------------------
// dot product
// ---------------------------------------------------------------------------

/// Compute dot product of two arrays (NumPy-compatible semantics).
///
/// - 1D × 1D → 0-d scalar (inner product)
/// - 2D × 1D → 1D (matrix-vector)
/// - 1D × 2D → 1D (vector-matrix)
/// - 2D × 2D → 2D (matrix multiply)
/// - N-D × M-D (M >= 2) → sum-product over last axis of `a` and second-last axis of `b`
/// - N-D × 1-D → sum-product over last axis of `a` and axis 0 of `b`
/// - 0-d × any or any × 0-d → elementwise multiply (matching NumPy)
pub fn dot(a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let a_ndim = a.ndim();
    let b_ndim = b.ndim();

    // 0-d: elementwise multiply (NumPy behavior)
    if a_ndim == 0 || b_ndim == 0 {
        return dot_with_scalar_operand(a, b);
    }

    match (a_ndim, b_ndim) {
        (1, 1) => dot_1d_1d(a, b),
        (2, 1) => dot_2d_1d(a, b),
        (1, 2) => dot_1d_2d(a, b),
        (2, 2) => matmul_2d_2d(a, b),
        _ => dot_nd(a, b),
    }
}

/// General N-D dot implementation (NumPy semantics).
///
/// Contracts:
/// - last axis of `a`
/// - second-to-last axis of `b` (or axis 0 if `b` is 1-D)
///
/// Output shape:
/// - if `b` is 1-D: `a.shape[:-1]`
/// - otherwise: `a.shape[:-1] + b.shape[:-2] + [b.shape[-1]]`
fn dot_nd(a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let a_shape = a.shape();
    let b_shape = b.shape();
    let a_ndim = a_shape.len();
    let b_ndim = b_shape.len();

    let k = a_shape[a_ndim - 1];
    let (k_b, b_contract_dim) = if b_ndim == 1 {
        (b_shape[0], 0usize)
    } else {
        (b_shape[b_ndim - 2], b_ndim - 2)
    };

    if k != k_b {
        return Err(NdarxError::ValueError(format!(
            "shapes {:?} and {:?} not aligned: {} (dim {}) != {} (dim {})",
            a_shape,
            b_shape,
            k,
            a_ndim - 1,
            k_b,
            b_contract_dim,
        )));
    }

    let result_dtype = matmul_result_dtype(a.dtype(), b.dtype());

    let mut out_shape = a_shape[..a_ndim - 1].to_vec();
    if b_ndim >= 2 {
        out_shape.extend_from_slice(&b_shape[..b_ndim - 2]);
        out_shape.push(b_shape[b_ndim - 1]);
    }

    let out_size: usize = if out_shape.is_empty() {
        1
    } else {
        out_shape.iter().product()
    };
    let mut out_buffer = Vec::with_capacity(out_size * result_dtype.itemsize());
    if out_size == 0 {
        let strides = NdArray::c_strides(&out_shape, result_dtype.itemsize());
        let (c, f) = compute_contiguity(&out_shape, &strides, result_dtype.itemsize());
        return NdArray::from_raw_parts(
            Arc::new(out_buffer),
            out_shape,
            strides,
            0,
            result_dtype,
            ArrayFlags {
                c_contiguous: c,
                f_contiguous: f,
                writeable: true,
                owns_data: true,
            },
        );
    }

    let a_vals = to_f64_flat(a);
    let b_vals = to_f64_flat(b);
    let a_strides = c_strides_elems(a_shape);
    let b_strides = c_strides_elems(b_shape);

    let a_outer_ndim = a_ndim - 1;
    let b_outer_ndim = b_ndim.saturating_sub(2);
    let out_ndim = out_shape.len();
    let mut out_indices = vec![0usize; out_ndim];

    for _ in 0..out_size {
        let mut sum = 0.0f64;
        if b_ndim == 1 {
            let a_base = (0..a_outer_ndim)
                .map(|i| out_indices[i] * a_strides[i])
                .sum::<usize>();
            for (kk, &b_val) in b_vals.iter().take(k).enumerate() {
                let a_linear = a_base + kk * a_strides[a_ndim - 1];
                sum += a_vals[a_linear] * b_val;
            }
        } else {
            let b_col = out_indices[out_ndim - 1];
            let a_base = (0..a_outer_ndim)
                .map(|i| out_indices[i] * a_strides[i])
                .sum::<usize>();
            let b_outer_base = (0..b_outer_ndim)
                .map(|i| out_indices[a_outer_ndim + i] * b_strides[i])
                .sum::<usize>();
            for kk in 0..k {
                let a_linear = a_base + kk * a_strides[a_ndim - 1];
                let b_linear =
                    b_outer_base + kk * b_strides[b_ndim - 2] + b_col * b_strides[b_ndim - 1];
                sum += a_vals[a_linear] * b_vals[b_linear];
            }
        }
        encode_element(sum, result_dtype, &mut out_buffer);
        increment_indices(&mut out_indices, &out_shape);
    }

    let strides = NdArray::c_strides(&out_shape, result_dtype.itemsize());
    let (c, f) = compute_contiguity(&out_shape, &strides, result_dtype.itemsize());
    NdArray::from_raw_parts(
        Arc::new(out_buffer),
        out_shape,
        strides,
        0,
        result_dtype,
        ArrayFlags {
            c_contiguous: c,
            f_contiguous: f,
            writeable: true,
            owns_data: true,
        },
    )
}

/// 1D × 1D inner product → 0-d scalar array.
fn dot_1d_1d(a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let k = a.shape()[0];
    if b.shape()[0] != k {
        return Err(NdarxError::ValueError(format!(
            "shapes ({},) and ({},) not aligned: {} (dim 0) != {} (dim 0)",
            k,
            b.shape()[0],
            k,
            b.shape()[0]
        )));
    }

    let result_dtype = matmul_result_dtype(a.dtype(), b.dtype());
    let a_vals = to_f64_flat(a);
    let b_vals = to_f64_flat(b);

    let mut sum = 0.0f64;
    for i in 0..k {
        sum += a_vals[i] * b_vals[i];
    }

    // Return 0-d scalar
    let mut buf = Vec::with_capacity(result_dtype.itemsize());
    encode_element(sum, result_dtype, &mut buf);
    NdArray::from_raw_parts(
        Arc::new(buf),
        vec![],
        vec![],
        0,
        result_dtype,
        ArrayFlags::new_scalar(),
    )
}

/// 2D × 1D matrix-vector → 1D result.
fn dot_2d_1d(a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let m = a.shape()[0];
    let k = a.shape()[1];
    if b.shape()[0] != k {
        return Err(NdarxError::ValueError(format!(
            "shapes ({},{}) and ({},) not aligned: {} (dim 1) != {} (dim 0)",
            m,
            k,
            b.shape()[0],
            k,
            b.shape()[0]
        )));
    }

    let result_dtype = matmul_result_dtype(a.dtype(), b.dtype());
    let a_vals = to_f64_flat(a);
    let b_vals = to_f64_flat(b);

    let mut result = Vec::with_capacity(m * result_dtype.itemsize());
    for i in 0..m {
        let mut sum = 0.0f64;
        for j in 0..k {
            sum += a_vals[i * k + j] * b_vals[j];
        }
        encode_element(sum, result_dtype, &mut result);
    }

    let shape = vec![m];
    let strides = NdArray::c_strides(&shape, result_dtype.itemsize());
    let (c, f) = compute_contiguity(&shape, &strides, result_dtype.itemsize());
    NdArray::from_raw_parts(
        Arc::new(result),
        shape,
        strides,
        0,
        result_dtype,
        ArrayFlags {
            c_contiguous: c,
            f_contiguous: f,
            writeable: true,
            owns_data: true,
        },
    )
}

/// 1D × 2D vector-matrix → 1D result.
fn dot_1d_2d(a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let k = a.shape()[0];
    if b.shape()[0] != k {
        return Err(NdarxError::ValueError(format!(
            "shapes ({},) and ({},{}) not aligned: {} (dim 0) != {} (dim 0)",
            k,
            b.shape()[0],
            b.shape()[1],
            k,
            b.shape()[0]
        )));
    }
    let n = b.shape()[1];

    let result_dtype = matmul_result_dtype(a.dtype(), b.dtype());
    let a_vals = to_f64_flat(a);
    let b_vals = to_f64_flat(b);

    let mut result = Vec::with_capacity(n * result_dtype.itemsize());
    for j in 0..n {
        let mut sum = 0.0f64;
        for i in 0..k {
            sum += a_vals[i] * b_vals[i * n + j];
        }
        encode_element(sum, result_dtype, &mut result);
    }

    let shape = vec![n];
    let strides = NdArray::c_strides(&shape, result_dtype.itemsize());
    let (c, f) = compute_contiguity(&shape, &strides, result_dtype.itemsize());
    NdArray::from_raw_parts(
        Arc::new(result),
        shape,
        strides,
        0,
        result_dtype,
        ArrayFlags {
            c_contiguous: c,
            f_contiguous: f,
            writeable: true,
            owns_data: true,
        },
    )
}

/// 2D × 2D matrix multiply using matrixmultiply crate for f64 fast path.
fn matmul_2d_2d(a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let m = a.shape()[0];
    let k = a.shape()[1];
    if b.shape()[0] != k {
        return Err(NdarxError::ValueError(format!(
            "matmul: shapes ({},{}) and ({},{}) not aligned: {} (dim 1) != {} (dim 0)",
            m,
            k,
            b.shape()[0],
            b.shape()[1],
            k,
            b.shape()[0]
        )));
    }
    let n = b.shape()[1];
    let result_dtype = matmul_result_dtype(a.dtype(), b.dtype());

    // Avoid calling GEMM with empty operands/output. For k==0 the mathematical
    // result is a zero-filled (m, n) array; when m==0 or n==0 the result is empty.
    if m == 0 || n == 0 || k == 0 {
        return Ok(NdArray::zeros(&[m, n], result_dtype));
    }

    // Fast path: both f64 and C-contiguous → use matrixmultiply::dgemm
    if a.dtype() == DType::Float64
        && b.dtype() == DType::Float64
        && a.is_c_contiguous()
        && b.is_c_contiguous()
    {
        if let (Some(a_slice), Some(b_slice)) = (
            try_as_f64(a.buffer(), a.offset(), m * k),
            try_as_f64(b.buffer(), b.offset(), k * n),
        ) {
            return matmul_2d_2d_dgemm(a_slice, b_slice, m, k, n, result_dtype);
        }
    }

    // Generic path: decode to f64, multiply, encode
    let a_vals = to_f64_flat(a);
    let b_vals = to_f64_flat(b);

    let out_size = m * n;
    let mut c_vals = vec![0.0f64; out_size];

    // Use dgemm_auto (parallelized for large matrices)
    dgemm_auto(&a_vals, &b_vals, &mut c_vals, m, k, n);

    let mut buf = Vec::with_capacity(out_size * result_dtype.itemsize());
    for &v in &c_vals {
        encode_element(v, result_dtype, &mut buf);
    }

    let shape = vec![m, n];
    let strides = NdArray::c_strides(&shape, result_dtype.itemsize());
    let (c, f) = compute_contiguity(&shape, &strides, result_dtype.itemsize());
    NdArray::from_raw_parts(
        Arc::new(buf),
        shape,
        strides,
        0,
        result_dtype,
        ArrayFlags {
            c_contiguous: c,
            f_contiguous: f,
            writeable: true,
            owns_data: true,
        },
    )
}

/// Fast path: both inputs are C-contiguous f64, use dgemm directly on buffers.
fn matmul_2d_2d_dgemm(
    a_slice: &[f64],
    b_slice: &[f64],
    m: usize,
    k: usize,
    n: usize,
    result_dtype: DType,
) -> NdarxResult<NdArray> {
    let out_size = m * n;
    let mut c_vals = vec![0.0f64; out_size];

    // Use dgemm_auto (parallelized for large matrices)
    dgemm_auto(a_slice, b_slice, &mut c_vals, m, k, n);

    // For Float64 result, use bulk copy instead of per-element encoding
    let buf = if result_dtype == DType::Float64 {
        bytemuck::cast_slice::<f64, u8>(&c_vals).to_vec()
    } else {
        let mut buf = Vec::with_capacity(out_size * result_dtype.itemsize());
        for &v in &c_vals {
            encode_element(v, result_dtype, &mut buf);
        }
        buf
    };

    let shape = vec![m, n];
    let strides = NdArray::c_strides(&shape, result_dtype.itemsize());
    let (c, f) = compute_contiguity(&shape, &strides, result_dtype.itemsize());
    NdArray::from_raw_parts(
        Arc::new(buf),
        shape,
        strides,
        0,
        result_dtype,
        ArrayFlags {
            c_contiguous: c,
            f_contiguous: f,
            writeable: true,
            owns_data: true,
        },
    )
}

// ---------------------------------------------------------------------------
// matmul — NumPy-compatible matrix multiply
// ---------------------------------------------------------------------------

/// Matrix product of two arrays (NumPy `np.matmul` semantics).
///
/// - 1D × 1D → 0-d scalar (inner product)
/// - 2D × 1D → 1D (matrix-vector)
/// - 1D × 2D → 1D (vector-matrix)
/// - 2D × 2D → 2D (matrix multiply)
/// - N-D × N-D → batched matmul with broadcasting on batch dims
///
/// Scalars (0-d) are NOT allowed (unlike dot). Raises ValueError.
pub fn matmul(a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let a_ndim = a.ndim();
    let b_ndim = b.ndim();

    if a_ndim == 0 || b_ndim == 0 {
        return Err(NdarxError::ValueError(
            "matmul: Input operand does not have enough dimensions \
             (has 0, but requires at least 1)"
                .to_string(),
        ));
    }

    match (a_ndim, b_ndim) {
        (1, 1) => dot_1d_1d(a, b),
        (2, 1) => dot_2d_1d(a, b),
        (1, 2) => dot_1d_2d(a, b),
        (2, 2) => matmul_2d_2d(a, b),
        _ => matmul_nd(a, b),
    }
}

/// N-D matmul with batch broadcasting.
///
/// Treats the last two dims as the matrix dims, broadcasts the leading dims.
fn matmul_nd(a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let a_shape = a.shape();
    let b_shape = b.shape();
    let a_ndim = a_shape.len();
    let b_ndim = b_shape.len();

    // Prepend 1 to make both at least 2D for the matrix dims
    let (a_batch, a_m, a_k) = if a_ndim == 1 {
        (vec![], 1usize, a_shape[0])
    } else {
        (
            a_shape[..a_ndim - 2].to_vec(),
            a_shape[a_ndim - 2],
            a_shape[a_ndim - 1],
        )
    };

    let (b_batch, b_k, b_n) = if b_ndim == 1 {
        (vec![], b_shape[0], 1usize)
    } else {
        (
            b_shape[..b_ndim - 2].to_vec(),
            b_shape[b_ndim - 2],
            b_shape[b_ndim - 1],
        )
    };

    if a_k != b_k {
        return Err(NdarxError::ValueError(format!(
            "matmul: shapes {:?} and {:?} not aligned: {} (dim {}) != {} (dim {})",
            a_shape,
            b_shape,
            a_k,
            if a_ndim == 1 { 0 } else { a_ndim - 1 },
            b_k,
            if b_ndim == 1 { 0 } else { b_ndim - 2 },
        )));
    }

    // Broadcast batch dimensions
    let batch_shape = broadcast_batch_shapes(&a_batch, &b_batch)?;

    let result_dtype = matmul_result_dtype(a.dtype(), b.dtype());

    // Build output shape before doing any compute so we can short-circuit
    // zero-sized results without calling into GEMM with invalid pointers.
    let squeeze_first = a_ndim == 1;
    let squeeze_last = b_ndim == 1;
    let mut out_shape = batch_shape.clone();
    if !squeeze_first {
        out_shape.push(a_m);
    }
    if !squeeze_last {
        out_shape.push(b_n);
    }
    let actual_size: usize = if out_shape.is_empty() {
        1
    } else {
        out_shape.iter().product()
    };
    if actual_size == 0 {
        let strides = NdArray::c_strides(&out_shape, result_dtype.itemsize());
        let (c, f) = compute_contiguity(&out_shape, &strides, result_dtype.itemsize());
        return NdArray::from_raw_parts(
            Arc::new(Vec::new()),
            out_shape,
            strides,
            0,
            result_dtype,
            ArrayFlags {
                c_contiguous: c,
                f_contiguous: f,
                writeable: true,
                owns_data: true,
            },
        );
    }
    if a_k == 0 {
        return Ok(NdArray::zeros(&out_shape, result_dtype));
    }

    // Flatten arrays to f64
    let a_flat = to_f64_flat(a);
    let b_flat = to_f64_flat(b);

    // Compute batch sizes
    let batch_size: usize = if batch_shape.is_empty() {
        1
    } else {
        batch_shape.iter().product()
    };

    let mat_a_size = a_m * a_k;
    let mat_b_size = b_k * b_n;
    let mat_c_size = a_m * b_n;

    let total_out = batch_size * mat_c_size;
    debug_assert_eq!(total_out, actual_size);
    let mut out_flat = vec![0.0f64; total_out];

    // Pre-compute batch offsets for both a and b (handles broadcasting)
    let batch_ndim = batch_shape.len();
    let (a_offsets, b_offsets) = {
        let mut a_offs = Vec::with_capacity(batch_size);
        let mut b_offs = Vec::with_capacity(batch_size);
        let mut batch_indices = vec![0usize; batch_ndim];
        for _ in 0..batch_size {
            a_offs.push(if a_batch.is_empty() {
                0
            } else {
                batch_linear_index(&batch_indices, &a_batch)
            });
            b_offs.push(if b_batch.is_empty() {
                0
            } else {
                batch_linear_index(&batch_indices, &b_batch)
            });
            for d in (0..batch_ndim).rev() {
                batch_indices[d] += 1;
                if batch_indices[d] < batch_shape[d] {
                    break;
                }
                batch_indices[d] = 0;
            }
        }
        (a_offs, b_offs)
    };

    // Parallel batch loop when there are enough batches and the per-batch
    // matmul is non-trivial.
    #[cfg(feature = "parallel")]
    if batch_size > 1 && mat_c_size > 0 {
        use rayon::prelude::*;

        out_flat
            .par_chunks_mut(mat_c_size)
            .enumerate()
            .for_each(|(batch_idx, chunk)| {
                let a_off = a_offsets[batch_idx] * mat_a_size;
                let b_off = b_offsets[batch_idx] * mat_b_size;
                unsafe {
                    matrixmultiply::dgemm(
                        a_m,
                        a_k,
                        b_n,
                        1.0,
                        a_flat.as_ptr().add(a_off),
                        a_k as isize,
                        1,
                        b_flat.as_ptr().add(b_off),
                        b_n as isize,
                        1,
                        0.0,
                        chunk.as_mut_ptr(),
                        b_n as isize,
                        1,
                    );
                }
            });
    }

    // Serial fallback (single batch or parallel feature disabled)
    #[cfg(feature = "parallel")]
    if batch_size <= 1 || mat_c_size == 0 {
        for batch_idx in 0..batch_size {
            let a_off = a_offsets[batch_idx] * mat_a_size;
            let b_off = b_offsets[batch_idx] * mat_b_size;
            let c_off = batch_idx * mat_c_size;
            dgemm_auto(
                &a_flat[a_off..a_off + mat_a_size],
                &b_flat[b_off..b_off + mat_b_size],
                &mut out_flat[c_off..c_off + mat_c_size],
                a_m,
                a_k,
                b_n,
            );
        }
    }

    #[cfg(not(feature = "parallel"))]
    for batch_idx in 0..batch_size {
        let a_off = a_offsets[batch_idx] * mat_a_size;
        let b_off = b_offsets[batch_idx] * mat_b_size;
        let c_off = batch_idx * mat_c_size;
        dgemm_auto(
            &a_flat[a_off..a_off + mat_a_size],
            &b_flat[b_off..b_off + mat_b_size],
            &mut out_flat[c_off..c_off + mat_c_size],
            a_m,
            a_k,
            b_n,
        );
    }

    // Encode result
    let mut buf = Vec::with_capacity(total_out * result_dtype.itemsize());
    for &v in &out_flat {
        encode_element(v, result_dtype, &mut buf);
    }

    let strides = NdArray::c_strides(&out_shape, result_dtype.itemsize());
    let (c, f) = compute_contiguity(&out_shape, &strides, result_dtype.itemsize());
    NdArray::from_raw_parts(
        Arc::new(buf),
        out_shape,
        strides,
        0,
        result_dtype,
        ArrayFlags {
            c_contiguous: c,
            f_contiguous: f,
            writeable: true,
            owns_data: true,
        },
    )
}

// ---------------------------------------------------------------------------
// Batch broadcasting helpers
// ---------------------------------------------------------------------------

fn broadcast_batch_shapes(a: &[usize], b: &[usize]) -> NdarxResult<Vec<usize>> {
    let max_ndim = a.len().max(b.len());
    let mut result = Vec::with_capacity(max_ndim);

    for i in 0..max_ndim {
        let a_dim = if i < max_ndim - a.len() {
            1
        } else {
            a[i - (max_ndim - a.len())]
        };
        let b_dim = if i < max_ndim - b.len() {
            1
        } else {
            b[i - (max_ndim - b.len())]
        };

        if a_dim == b_dim {
            result.push(a_dim);
        } else if a_dim == 1 {
            result.push(b_dim);
        } else if b_dim == 1 {
            result.push(a_dim);
        } else {
            return Err(NdarxError::BroadcastError(
                format!("{a:?}"),
                format!("{b:?}"),
            ));
        }
    }
    Ok(result)
}

/// Compute the linear index into a batch given batch indices and batch shape,
/// handling broadcasting (dimension size 1 → index clamped to 0).
fn batch_linear_index(indices: &[usize], shape: &[usize]) -> usize {
    let offset = indices.len().saturating_sub(shape.len());
    let mut linear = 0usize;
    let mut stride = 1usize;
    for d in (0..shape.len()).rev() {
        let idx = if d + offset < indices.len() {
            let raw = indices[d + offset];
            if shape[d] == 1 {
                0
            } else {
                raw
            }
        } else {
            0
        };
        linear += idx * stride;
        stride *= shape[d];
    }
    linear
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(feature = "mkl")]
    #[test]
    fn test_configured_matmul_backend_mkl() {
        assert_eq!(configured_matmul_backend(), "mkl");
    }

    #[cfg(all(not(feature = "mkl"), feature = "openblas"))]
    #[test]
    fn test_configured_matmul_backend_openblas() {
        assert_eq!(configured_matmul_backend(), "openblas");
    }

    #[cfg(all(
        not(feature = "mkl"),
        not(feature = "openblas"),
        feature = "faer-backend"
    ))]
    #[test]
    fn test_configured_matmul_backend_faer() {
        assert_eq!(configured_matmul_backend(), "faer");
    }

    #[cfg(all(
        not(feature = "mkl"),
        not(feature = "openblas"),
        not(feature = "faer-backend")
    ))]
    #[test]
    fn test_configured_matmul_backend_matrixmultiply() {
        assert_eq!(configured_matmul_backend(), "matrixmultiply");
    }

    fn arr1(data: &[f64]) -> NdArray {
        NdArray::from_f64_vec(data, &[data.len()], DType::Float64).unwrap_or_else(|_| {
            std::process::abort();
        })
    }

    fn arr2(data: &[f64], rows: usize, cols: usize) -> NdArray {
        NdArray::from_f64_vec(data, &[rows, cols], DType::Float64).unwrap_or_else(|_| {
            std::process::abort();
        })
    }

    fn to_vec(a: &NdArray) -> Vec<f64> {
        to_f64_flat(a)
    }

    fn approx_eq(a: f64, b: f64) -> bool {
        (a - b).abs() < 1e-10
    }

    fn assert_shape(a: &NdArray, expected: &[usize]) {
        assert_eq!(a.shape(), expected, "shape mismatch");
    }

    // -- dot 1D × 1D --

    #[test]
    fn test_dot_1d_1d_basic() {
        let a = arr1(&[1.0, 2.0, 3.0]);
        let b = arr1(&[4.0, 5.0, 6.0]);
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[]);
        assert!(approx_eq(to_vec(&c)[0], 32.0)); // 1*4 + 2*5 + 3*6
    }

    #[test]
    fn test_dot_1d_1d_single() {
        let a = arr1(&[3.0]);
        let b = arr1(&[7.0]);
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[]);
        assert!(approx_eq(to_vec(&c)[0], 21.0));
    }

    #[test]
    fn test_dot_1d_1d_mismatch() {
        let a = arr1(&[1.0, 2.0]);
        let b = arr1(&[1.0, 2.0, 3.0]);
        assert!(dot(&a, &b).is_err());
    }

    // -- dot 2D × 1D --

    #[test]
    fn test_dot_2d_1d() {
        let a = arr2(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], 2, 3);
        let b = arr1(&[1.0, 2.0, 3.0]);
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2]);
        let vals = to_vec(&c);
        assert!(approx_eq(vals[0], 14.0)); // 1+4+9
        assert!(approx_eq(vals[1], 32.0)); // 4+10+18
    }

    #[test]
    fn test_dot_2d_1d_mismatch() {
        let a = arr2(&[1.0, 2.0, 3.0, 4.0], 2, 2);
        let b = arr1(&[1.0, 2.0, 3.0]);
        assert!(dot(&a, &b).is_err());
    }

    // -- dot 1D × 2D --

    #[test]
    fn test_dot_1d_2d() {
        let a = arr1(&[1.0, 2.0]);
        let b = arr2(&[1.0, 2.0, 3.0, 4.0], 2, 2);
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2]);
        let vals = to_vec(&c);
        assert!(approx_eq(vals[0], 7.0)); // 1*1 + 2*3
        assert!(approx_eq(vals[1], 10.0)); // 1*2 + 2*4
    }

    // -- dot 2D × 2D (matmul) --

    #[test]
    fn test_dot_2d_2d() {
        let a = arr2(&[1.0, 2.0, 3.0, 4.0], 2, 2);
        let b = arr2(&[5.0, 6.0, 7.0, 8.0], 2, 2);
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 2]);
        let vals = to_vec(&c);
        assert!(approx_eq(vals[0], 19.0)); // 1*5+2*7
        assert!(approx_eq(vals[1], 22.0)); // 1*6+2*8
        assert!(approx_eq(vals[2], 43.0)); // 3*5+4*7
        assert!(approx_eq(vals[3], 50.0)); // 3*6+4*8
    }

    #[test]
    fn test_dot_2d_2d_non_square() {
        let a = arr2(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], 2, 3);
        let b = arr2(&[7.0, 8.0, 9.0, 10.0, 11.0, 12.0], 3, 2);
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 2]);
        let vals = to_vec(&c);
        assert!(approx_eq(vals[0], 58.0)); // 1*7+2*9+3*11
        assert!(approx_eq(vals[1], 64.0)); // 1*8+2*10+3*12
        assert!(approx_eq(vals[2], 139.0)); // 4*7+5*9+6*11
        assert!(approx_eq(vals[3], 154.0)); // 4*8+5*10+6*12
    }

    #[test]
    fn test_dot_2d_2d_mismatch() {
        let a = arr2(&[1.0, 2.0, 3.0, 4.0], 2, 2);
        let b = arr2(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], 3, 2);
        assert!(dot(&a, &b).is_err());
    }

    // -- dot with 0-d (scalar multiply) --

    #[test]
    fn test_dot_0d_scalar() {
        let a = NdArray::full(&[], 3.0, DType::Float64).unwrap_or_else(|_| std::process::abort());
        let b = arr1(&[1.0, 2.0, 3.0]);
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[3]);
        let vals = to_vec(&c);
        assert!(approx_eq(vals[0], 3.0));
        assert!(approx_eq(vals[1], 6.0));
        assert!(approx_eq(vals[2], 9.0));
    }

    #[test]
    fn test_dot_0d_int32_wraps_like_numpy() {
        let a = NdArray::from_f64_vec(&[50_000.0], &[], DType::Int32)
            .unwrap_or_else(|_| std::process::abort());
        let b = NdArray::from_f64_vec(&[50_000.0, 1.0], &[2], DType::Int32)
            .unwrap_or_else(|_| std::process::abort());
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_eq!(c.dtype(), DType::Int32);
        assert_shape(&c, &[2]);
        // 50_000 * 50_000 wraps in int32 => -1_794_967_296
        assert!(approx_eq(to_vec(&c)[0], -1_794_967_296.0));
        assert!(approx_eq(to_vec(&c)[1], 50_000.0));
    }

    // -- dot with integer dtypes --

    #[test]
    fn test_dot_int32() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Int32)
            .unwrap_or_else(|_| std::process::abort());
        let b = NdArray::from_f64_vec(&[4.0, 5.0, 6.0], &[3], DType::Int32)
            .unwrap_or_else(|_| std::process::abort());
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_eq!(c.dtype(), DType::Int32);
        assert!(approx_eq(to_vec(&c)[0], 32.0));
    }

    #[test]
    fn test_dot_int32_wraps_on_overflow() {
        let a = NdArray::from_f64_vec(&[50_000.0, 50_000.0], &[2], DType::Int32)
            .unwrap_or_else(|_| std::process::abort());
        let b = NdArray::from_f64_vec(&[50_000.0, 50_000.0], &[2], DType::Int32)
            .unwrap_or_else(|_| std::process::abort());
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_eq!(c.dtype(), DType::Int32);
        // NumPy int32 semantics wrap modulo 2^32: 5_000_000_000 -> 705_032_704
        assert!(approx_eq(to_vec(&c)[0], 705_032_704.0));
    }

    #[test]
    fn test_dot_bool() {
        let a = NdArray::from_f64_vec(&[1.0, 0.0, 1.0], &[3], DType::Bool)
            .unwrap_or_else(|_| std::process::abort());
        let b = NdArray::from_f64_vec(&[1.0, 1.0, 0.0], &[3], DType::Bool)
            .unwrap_or_else(|_| std::process::abort());
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_eq!(c.dtype(), DType::Bool);
        assert!(approx_eq(to_vec(&c)[0], 1.0));
    }

    // -- dot with transposed arrays --

    #[test]
    fn test_dot_transposed() {
        let a = arr2(&[1.0, 2.0, 3.0, 4.0], 2, 2);
        let at = a.transpose();
        let b = arr1(&[1.0, 2.0]);
        let c = dot(&at, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2]);
        let vals = to_vec(&c);
        assert!(approx_eq(vals[0], 7.0)); // 1*1 + 3*2
        assert!(approx_eq(vals[1], 10.0)); // 2*1 + 4*2
    }

    // -- N-D dot semantics --

    #[test]
    fn test_dot_3d_2d() {
        // (2,3,4) · (4,5) -> (2,3,5)
        let a = NdArray::full(&[2, 3, 4], 1.0, DType::Float64)
            .unwrap_or_else(|_| std::process::abort());
        let b =
            NdArray::full(&[4, 5], 1.0, DType::Float64).unwrap_or_else(|_| std::process::abort());
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 3, 5]);
        for v in &to_vec(&c) {
            assert!(approx_eq(*v, 4.0));
        }
    }

    #[test]
    fn test_dot_2d_3d() {
        // (2,3) · (4,3,5) -> (2,4,5)
        let a =
            NdArray::full(&[2, 3], 1.0, DType::Float64).unwrap_or_else(|_| std::process::abort());
        let b = NdArray::full(&[4, 3, 5], 1.0, DType::Float64)
            .unwrap_or_else(|_| std::process::abort());
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 4, 5]);
        for v in &to_vec(&c) {
            assert!(approx_eq(*v, 3.0));
        }
    }

    #[test]
    fn test_dot_3d_1d() {
        // (2,3,4) · (4,) -> (2,3)
        let a = NdArray::full(&[2, 3, 4], 1.0, DType::Float64)
            .unwrap_or_else(|_| std::process::abort());
        let b = NdArray::full(&[4], 1.0, DType::Float64).unwrap_or_else(|_| std::process::abort());
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 3]);
        for v in &to_vec(&c) {
            assert!(approx_eq(*v, 4.0));
        }
    }

    #[test]
    fn test_dot_1d_3d() {
        // (4,) · (2,4,3) -> (2,3)
        let a = NdArray::full(&[4], 1.0, DType::Float64).unwrap_or_else(|_| std::process::abort());
        let b = NdArray::full(&[2, 4, 3], 1.0, DType::Float64)
            .unwrap_or_else(|_| std::process::abort());
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 3]);
        for v in &to_vec(&c) {
            assert!(approx_eq(*v, 4.0));
        }
    }

    #[test]
    fn test_dot_nd_mismatch() {
        let a = NdArray::full(&[2, 3, 4], 1.0, DType::Float64)
            .unwrap_or_else(|_| std::process::abort());
        let b =
            NdArray::full(&[2, 5], 1.0, DType::Float64).unwrap_or_else(|_| std::process::abort());
        assert!(dot(&a, &b).is_err());
    }

    #[test]
    fn test_dot_nd_empty_contract_dim() {
        // (2,3,0) · (0,4) -> (2,3,4), all zeros
        let a = NdArray::zeros(&[2, 3, 0], DType::Float64);
        let b = NdArray::zeros(&[0, 4], DType::Float64);
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 3, 4]);
        for v in &to_vec(&c) {
            assert!(approx_eq(*v, 0.0));
        }
    }

    // -- matmul basic --

    #[test]
    fn test_matmul_rejects_0d() {
        let a = NdArray::full(&[], 3.0, DType::Float64).unwrap_or_else(|_| std::process::abort());
        let b = arr1(&[1.0, 2.0]);
        assert!(matmul(&a, &b).is_err());
    }

    #[test]
    fn test_matmul_2d_2d() {
        let a = arr2(&[1.0, 0.0, 0.0, 1.0], 2, 2); // identity
        let b = arr2(&[5.0, 6.0, 7.0, 8.0], 2, 2);
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 2]);
        let vals = to_vec(&c);
        assert!(approx_eq(vals[0], 5.0));
        assert!(approx_eq(vals[1], 6.0));
        assert!(approx_eq(vals[2], 7.0));
        assert!(approx_eq(vals[3], 8.0));
    }

    #[test]
    fn test_matmul_2d_2d_misaligned_f64_buffers_fallback() {
        fn misaligned_2x2(vals: [f64; 4]) -> NdArray {
            let mut raw = vec![0u8; 1 + vals.len() * 8];
            for (i, v) in vals.iter().enumerate() {
                let start = 1 + i * 8;
                raw[start..start + 8].copy_from_slice(&v.to_ne_bytes());
            }
            NdArray::from_raw_parts(
                Arc::new(raw),
                vec![2, 2],
                vec![16, 8],
                1, // intentionally not aligned for f64
                DType::Float64,
                ArrayFlags {
                    c_contiguous: true,
                    f_contiguous: false,
                    writeable: true,
                    owns_data: true,
                },
            )
            .unwrap_or_else(|_| std::process::abort())
        }

        let a = misaligned_2x2([1.0, 2.0, 3.0, 4.0]);
        let b = misaligned_2x2([5.0, 6.0, 7.0, 8.0]);
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 2]);
        assert_eq!(to_vec(&c), vec![19.0, 22.0, 43.0, 50.0]);
    }

    // -- matmul batched (3D × 3D) --

    #[test]
    fn test_matmul_3d_3d() {
        // (2,2,3) × (2,3,2) → (2,2,2)
        let a = NdArray::from_f64_vec(
            &[
                1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0, 12.0,
            ],
            &[2, 2, 3],
            DType::Float64,
        )
        .unwrap_or_else(|_| std::process::abort());
        let b = NdArray::from_f64_vec(
            &[
                1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0, 12.0,
            ],
            &[2, 3, 2],
            DType::Float64,
        )
        .unwrap_or_else(|_| std::process::abort());
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 2, 2]);
        let vals = to_vec(&c);
        // Batch 0: [[1,2,3],[4,5,6]] @ [[1,2],[3,4],[5,6]]
        assert!(approx_eq(vals[0], 22.0)); // 1*1+2*3+3*5
        assert!(approx_eq(vals[1], 28.0)); // 1*2+2*4+3*6
        assert!(approx_eq(vals[2], 49.0)); // 4*1+5*3+6*5
        assert!(approx_eq(vals[3], 64.0)); // 4*2+5*4+6*6
    }

    // -- matmul broadcast batch (1,2,3) × (2,3,2) → (2,2,2) --

    #[test]
    fn test_matmul_broadcast_batch() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[1, 2, 3], DType::Float64)
            .unwrap_or_else(|_| std::process::abort());
        let b = NdArray::from_f64_vec(
            &[
                1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0, 12.0,
            ],
            &[2, 3, 2],
            DType::Float64,
        )
        .unwrap_or_else(|_| std::process::abort());
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 2, 2]);
    }

    // -- matmul 3D × 1D --

    #[test]
    fn test_matmul_3d_1d() {
        // (2,2,3) × (3,) → (2,2)
        let a = NdArray::from_f64_vec(
            &[
                1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0, 12.0,
            ],
            &[2, 2, 3],
            DType::Float64,
        )
        .unwrap_or_else(|_| std::process::abort());
        let b = arr1(&[1.0, 2.0, 3.0]);
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 2]);
        let vals = to_vec(&c);
        assert!(approx_eq(vals[0], 14.0)); // 1+4+9
        assert!(approx_eq(vals[1], 32.0)); // 4+10+18
        assert!(approx_eq(vals[2], 50.0)); // 7+16+27
        assert!(approx_eq(vals[3], 68.0)); // 10+22+36
    }

    // -- matmul 1D × 3D --

    #[test]
    fn test_matmul_1d_3d() {
        // (3,) × (2,3,2) → (2,2)
        let a = arr1(&[1.0, 2.0, 3.0]);
        let b = NdArray::from_f64_vec(
            &[
                1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0, 12.0,
            ],
            &[2, 3, 2],
            DType::Float64,
        )
        .unwrap_or_else(|_| std::process::abort());
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 2]);
        let vals = to_vec(&c);
        assert!(approx_eq(vals[0], 22.0)); // 1*1+2*3+3*5
        assert!(approx_eq(vals[1], 28.0)); // 1*2+2*4+3*6
    }

    // -- empty dimensions --

    #[test]
    fn test_matmul_empty_k() {
        // (2,0) × (0,3) → (2,3) filled with zeros
        let a = NdArray::zeros(&[2, 0], DType::Float64);
        let b = NdArray::zeros(&[0, 3], DType::Float64);
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 3]);
        let vals = to_vec(&c);
        for v in &vals {
            assert!(approx_eq(*v, 0.0));
        }
    }

    #[test]
    fn test_matmul_zero_rows() {
        // (0,3) × (3,2) → (0,2)
        let a = NdArray::zeros(&[0, 3], DType::Float64);
        let b = NdArray::zeros(&[3, 2], DType::Float64);
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[0, 2]);
        assert_eq!(c.size(), 0);
        assert_eq!(to_vec(&c).len(), 0);
    }

    #[test]
    fn test_matmul_zero_columns() {
        // (2,3) × (3,0) → (2,0)
        let a = NdArray::zeros(&[2, 3], DType::Float64);
        let b = NdArray::zeros(&[3, 0], DType::Float64);
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 0]);
        assert_eq!(c.size(), 0);
        assert_eq!(to_vec(&c).len(), 0);
    }

    #[test]
    fn test_matmul_zero_batch_dimension() {
        // (0,2,3) × (0,3,4) → (0,2,4), no crash and no reads from empty inputs
        let a = NdArray::zeros(&[0, 2, 3], DType::Float64);
        let b = NdArray::zeros(&[0, 3, 4], DType::Float64);
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[0, 2, 4]);
        assert_eq!(c.size(), 0);
        assert_eq!(to_vec(&c).len(), 0);
    }

    #[test]
    fn test_matmul_zero_batch_dimension_with_broadcast() {
        // (1,2,3) × (0,3,4) → (0,2,4), broadcasting batch 1 against 0
        let a = NdArray::zeros(&[1, 2, 3], DType::Float64);
        let b = NdArray::zeros(&[0, 3, 4], DType::Float64);
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[0, 2, 4]);
        assert_eq!(c.size(), 0);
        assert_eq!(to_vec(&c).len(), 0);
    }

    // -- mixed dtypes --

    #[test]
    fn test_matmul_mixed_dtypes() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float32)
            .unwrap_or_else(|_| std::process::abort());
        let b = NdArray::from_f64_vec(&[5.0, 6.0, 7.0, 8.0], &[2, 2], DType::Float64)
            .unwrap_or_else(|_| std::process::abort());
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_eq!(c.dtype(), DType::Float64);
        assert_shape(&c, &[2, 2]);
    }

    #[test]
    fn test_matmul_int32_preserves_dtype() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Int32)
            .unwrap_or_else(|_| std::process::abort());
        let b = NdArray::from_f64_vec(&[5.0, 6.0, 7.0, 8.0], &[2, 2], DType::Int32)
            .unwrap_or_else(|_| std::process::abort());
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_eq!(c.dtype(), DType::Int32);
        let vals = to_vec(&c);
        assert!(approx_eq(vals[0], 19.0));
        assert!(approx_eq(vals[1], 22.0));
        assert!(approx_eq(vals[2], 43.0));
        assert!(approx_eq(vals[3], 50.0));
    }

    #[test]
    fn test_matmul_int32_wraps_on_overflow() {
        let a = NdArray::from_f64_vec(&[50_000.0, 50_000.0], &[1, 2], DType::Int32)
            .unwrap_or_else(|_| std::process::abort());
        let b = NdArray::from_f64_vec(&[50_000.0, 50_000.0], &[2, 1], DType::Int32)
            .unwrap_or_else(|_| std::process::abort());
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_eq!(c.dtype(), DType::Int32);
        assert_shape(&c, &[1, 1]);
        // NumPy int32 semantics wrap modulo 2^32: 5_000_000_000 -> 705_032_704
        assert!(approx_eq(to_vec(&c)[0], 705_032_704.0));
    }

    #[test]
    fn test_matmul_bool_preserves_dtype() {
        let a = NdArray::from_f64_vec(&[1.0, 0.0, 1.0, 1.0], &[2, 2], DType::Bool)
            .unwrap_or_else(|_| std::process::abort());
        let b = NdArray::from_f64_vec(&[1.0, 1.0, 0.0, 1.0], &[2, 2], DType::Bool)
            .unwrap_or_else(|_| std::process::abort());
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_eq!(c.dtype(), DType::Bool);
        let vals = to_vec(&c);
        assert!(approx_eq(vals[0], 1.0));
        assert!(approx_eq(vals[1], 1.0));
        assert!(approx_eq(vals[2], 1.0));
        assert!(approx_eq(vals[3], 1.0));
    }

    // -- NaN propagation in dot/matmul --

    #[test]
    fn test_dot_1d_1d_nan_propagates() {
        let a = arr1(&[1.0, f64::NAN, 3.0]);
        let b = arr1(&[4.0, 5.0, 6.0]);
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert!(to_vec(&c)[0].is_nan());
    }

    #[test]
    fn test_dot_2d_2d_nan_propagates() {
        let a = arr2(&[1.0, f64::NAN, 3.0, 4.0], 2, 2);
        let b = arr2(&[5.0, 6.0, 7.0, 8.0], 2, 2);
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 2]);
        // Row 0 of a has NaN → result row 0 should have NaN
        assert!(to_vec(&c)[0].is_nan());
        assert!(to_vec(&c)[1].is_nan());
        // Row 1 of a is clean → normal result
        assert!(approx_eq(to_vec(&c)[2], 43.0));
        assert!(approx_eq(to_vec(&c)[3], 50.0));
    }

    #[test]
    fn test_matmul_nan_propagates() {
        let a = arr2(&[f64::NAN, 1.0, 2.0, 3.0], 2, 2);
        let b = arr2(&[1.0, 0.0, 0.0, 1.0], 2, 2); // identity
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        // Row 0 of a has NaN → NaN*0=NaN in IEEE754, so entire row 0 is NaN
        assert!(to_vec(&c)[0].is_nan());
        assert!(to_vec(&c)[1].is_nan());
        // Row 1 is clean
        assert!(approx_eq(to_vec(&c)[2], 2.0));
        assert!(approx_eq(to_vec(&c)[3], 3.0));
    }

    // -- empty 1D × 1D dot --

    #[test]
    fn test_dot_1d_1d_empty() {
        let a = NdArray::zeros(&[0], DType::Float64);
        let b = NdArray::zeros(&[0], DType::Float64);
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[]);
        assert!(approx_eq(to_vec(&c)[0], 0.0));
    }

    // -- matmul with transposed 3D input --

    #[test]
    fn test_matmul_3d_transposed() {
        // (2,3,2) transposed → (2,2,3), then matmul with (2,3,4) → (2,2,4)
        let a = NdArray::from_f64_vec(
            &[
                1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0, 12.0,
            ],
            &[2, 2, 3],
            DType::Float64,
        )
        .unwrap_or_else(|_| std::process::abort());
        let b = NdArray::full(&[2, 3, 4], 1.0, DType::Float64)
            .unwrap_or_else(|_| std::process::abort());
        let c = matmul(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_shape(&c, &[2, 2, 4]);
        // Batch 0: [[1,2,3],[4,5,6]] @ ones(3,4) → rows sum to 6 and 15
        let vals = to_vec(&c);
        for i in 0..4 {
            assert!(approx_eq(vals[i], 6.0));
        }
        for i in 4..8 {
            assert!(approx_eq(vals[i], 15.0));
        }
    }

    // -- dot N-D with mixed integer dtypes --

    #[test]
    fn test_dot_3d_2d_int32() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[1, 2, 2], DType::Int32)
            .unwrap_or_else(|_| std::process::abort());
        let b = NdArray::from_f64_vec(&[1.0, 0.0, 0.0, 1.0], &[2, 2], DType::Int32)
            .unwrap_or_else(|_| std::process::abort());
        let c = dot(&a, &b).unwrap_or_else(|_| std::process::abort());
        assert_eq!(c.dtype(), DType::Int32);
        assert_shape(&c, &[1, 2, 2]);
        let vals = to_vec(&c);
        assert!(approx_eq(vals[0], 1.0));
        assert!(approx_eq(vals[1], 2.0));
        assert!(approx_eq(vals[2], 3.0));
        assert!(approx_eq(vals[3], 4.0));
    }
}
