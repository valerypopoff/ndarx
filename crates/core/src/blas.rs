// BLAS/LAPACK integration — Phase 4 implementation
//
// GEMM dispatch is selected at compile time: OpenBLAS when enabled, otherwise
// faer when enabled, otherwise the portable `matrixmultiply` crate. The legacy
// mkl selector does not enable a separate GEMM implementation.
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

use crate::codec::{decode_element, encode_element, try_as_f64};
use crate::dtype::{promote, DType};
use crate::error::{NdarxError, NdarxResult};
#[cfg(test)]
use crate::flags::ArrayFlags;
use crate::ndarray::NdArray;
use crate::pool;
use crate::shape::{
    checked_allocation_nbytes, checked_byte_offset, checked_nbytes, checked_shape_size,
};
#[cfg(feature = "openblas")]
use cblas_sys::{
    cblas_dgemm, cblas_sgemm,
    CBLAS_LAYOUT::CblasRowMajor,
    CBLAS_TRANSPOSE::{CblasNoTrans, CblasTrans},
};
#[cfg(feature = "openblas")]
use openblas_src as _;
#[cfg(test)]
use std::sync::Arc;

#[cfg(all(
    feature = "parallel",
    not(feature = "openblas"),
    not(feature = "faer-matmul")
))]
use crate::tuning::{PARALLEL_DGEMM_MIN_FLOPS, PARALLEL_DGEMM_MIN_ROWS_PER_THREAD};

/// Compile-time selected matmul backend descriptor.
#[cfg(feature = "openblas")]
pub fn configured_matmul_backend() -> &'static str {
    "openblas"
}

/// Compile-time selected matmul backend descriptor.
#[cfg(all(not(feature = "openblas"), feature = "faer-matmul"))]
pub fn configured_matmul_backend() -> &'static str {
    "faer"
}

/// Compile-time selected matmul backend descriptor.
#[cfg(all(not(feature = "openblas"), not(feature = "faer-matmul")))]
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

#[cfg(all(not(feature = "openblas"), feature = "faer-matmul"))]
fn dgemm_backend(a_data: &[f64], b_data: &[f64], c_data: &mut [f64], m: usize, k: usize, n: usize) {
    let a = faer::mat::from_row_major_slice(a_data, m, k);
    let b = faer::mat::from_row_major_slice(b_data, k, n);
    let mut c = faer::mat::from_row_major_slice_mut(c_data, m, n);
    faer::linalg::matmul::matmul(c.as_mut(), a, b, None, 1.0, faer::get_global_parallelism());
}

#[cfg(all(not(feature = "openblas"), not(feature = "faer-matmul")))]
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
/// For sufficiently large matrices on the portable backend, splits output
/// rows across Rayon workers. OpenBLAS and faer own their threading decisions;
/// wrapping them in an outer Rayon split risks oversubscription.
fn dgemm_auto(a_data: &[f64], b_data: &[f64], c_data: &mut [f64], m: usize, k: usize, n: usize) {
    #[cfg(all(
        feature = "parallel",
        not(feature = "openblas"),
        not(feature = "faer-matmul")
    ))]
    {
        let work = m.saturating_mul(k).saturating_mul(n);
        let available_threads = rayon::current_num_threads().max(1);
        let useful_threads = available_threads
            .min(m / PARALLEL_DGEMM_MIN_ROWS_PER_THREAD)
            .max(1);
        if work >= PARALLEL_DGEMM_MIN_FLOPS && n > 0 && useful_threads > 1 {
            use rayon::prelude::*;

            let chunk_rows = m.div_ceil(useful_threads);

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

/// Dense C/F inputs borrow their physical spans, with no transpose staging.
/// The C/C case retains the original dispatch and portable row splitting.
fn dgemm_dense(
    a: &[f64],
    b: &[f64],
    c: &mut [f64],
    m: usize,
    k: usize,
    n: usize,
    column_major: [bool; 2],
) {
    let [a_f, b_f] = column_major;
    if !a_f && !b_f {
        dgemm_auto(a, b, c, m, k, n);
        return;
    }
    #[cfg(feature = "openblas")]
    unsafe {
        // All dimensions/physical spans passed checked ndarray construction;
        // rank-2 dense C/F storage supplies these leading dimensions.
        cblas_dgemm(
            CblasRowMajor,
            if a_f { CblasTrans } else { CblasNoTrans },
            if b_f { CblasTrans } else { CblasNoTrans },
            m as i32,
            n as i32,
            k as i32,
            1.,
            a.as_ptr(),
            if a_f { m } else { k } as i32,
            b.as_ptr(),
            if b_f { k } else { n } as i32,
            0.,
            c.as_mut_ptr(),
            n as i32,
        );
    }
    #[cfg(all(not(feature = "openblas"), feature = "faer-matmul"))]
    {
        let a = if a_f {
            faer::mat::from_column_major_slice(a, m, k)
        } else {
            faer::mat::from_row_major_slice(a, m, k)
        };
        let b = if b_f {
            faer::mat::from_column_major_slice(b, k, n)
        } else {
            faer::mat::from_row_major_slice(b, k, n)
        };
        let mut c = faer::mat::from_row_major_slice_mut(c, m, n);
        faer::linalg::matmul::matmul(c.as_mut(), a, b, None, 1., faer::get_global_parallelism());
    }
    #[cfg(all(not(feature = "openblas"), not(feature = "faer-matmul")))]
    unsafe {
        // Do not apply the C-only row-slice parallel helper to a column-major
        // span: its original leading dimension must remain intact.
        matrixmultiply::dgemm(
            m,
            k,
            n,
            1.,
            a.as_ptr(),
            if a_f { 1 } else { k as isize },
            if a_f { m as isize } else { 1 },
            b.as_ptr(),
            if b_f { 1 } else { n as isize },
            if b_f { k as isize } else { 1 },
            0.,
            c.as_mut_ptr(),
            n as isize,
            1,
        );
    }
}

/// Genuine f32 GEMM; dense physical input spans never widen to f64.
fn sgemm_dense(
    a: &[f32],
    b: &[f32],
    c: &mut [f32],
    dimensions: [usize; 3],
    column_major: [bool; 2],
) {
    let [m, k, n] = dimensions;
    let [a_f, b_f] = column_major;
    #[cfg(feature = "openblas")]
    unsafe {
        cblas_sgemm(
            CblasRowMajor,
            if a_f { CblasTrans } else { CblasNoTrans },
            if b_f { CblasTrans } else { CblasNoTrans },
            m as i32,
            n as i32,
            k as i32,
            1.,
            a.as_ptr(),
            if a_f { m } else { k } as i32,
            b.as_ptr(),
            if b_f { k } else { n } as i32,
            0.,
            c.as_mut_ptr(),
            n as i32,
        );
    }
    #[cfg(all(not(feature = "openblas"), feature = "faer-matmul"))]
    {
        let a = if a_f {
            faer::mat::from_column_major_slice(a, m, k)
        } else {
            faer::mat::from_row_major_slice(a, m, k)
        };
        let b = if b_f {
            faer::mat::from_column_major_slice(b, k, n)
        } else {
            faer::mat::from_row_major_slice(b, k, n)
        };
        let mut c = faer::mat::from_row_major_slice_mut(c, m, n);
        faer::linalg::matmul::matmul(c.as_mut(), a, b, None, 1., faer::get_global_parallelism());
    }
    #[cfg(all(not(feature = "openblas"), not(feature = "faer-matmul")))]
    unsafe {
        matrixmultiply::sgemm(
            m,
            k,
            n,
            1.,
            a.as_ptr(),
            if a_f { 1 } else { k as isize },
            if a_f { m as isize } else { 1 },
            b.as_ptr(),
            if b_f { 1 } else { n as isize },
            if b_f { k as isize } else { 1 },
            0.,
            c.as_mut_ptr(),
            n as isize,
            1,
        );
    }
}

/// Compute Z.T @ Z in the same order as the blocked Float32 consumer.
/// Scratch belongs to this call, independent of JS wrapper finalization.
pub fn standardized_gram_f32(data: &[f32], means: &[f32], scales: &[f32]) -> NdarxResult<Vec<f32>> {
    let width = means.len();
    if !(1..=64).contains(&width)
        || scales.len() != width
        || data.is_empty()
        || !data.len().is_multiple_of(width)
    {
        return Err(NdarxError::ValueError(
            "invalid standardized Gram dimensions".into(),
        ));
    }
    let block = 16_384 * width;
    let mut z = crate::shape::try_vec_with_capacity::<f32>(
        data.len().min(block),
        "standardized Gram scratch",
    )?;
    z.resize(data.len().min(block), 0.);
    let mut total = vec![0.; width * width];
    let mut product = vec![0.; width * width];
    for (i, values) in data.chunks(block).enumerate() {
        let z = &mut z[..values.len()];
        for (out, row) in z.chunks_exact_mut(width).zip(values.chunks_exact(width)) {
            for j in 0..width {
                out[j] = (row[j] - means[j]) / scales[j];
            }
        }
        sgemm_dense(
            z,
            z,
            &mut product,
            [width, values.len() / width, width],
            [true, false],
        );
        if i == 0 {
            total.copy_from_slice(&product);
        } else {
            for (sum, value) in total.iter_mut().zip(&product) {
                *sum += value;
            }
        }
    }
    Ok(total)
}

fn dense_f32_span(bytes: &[u8]) -> NdarxResult<std::borrow::Cow<'_, [f32]>> {
    if let Ok(values) = bytemuck::try_cast_slice(bytes) {
        return Ok(std::borrow::Cow::Borrowed(values));
    }
    // Valid but unaligned byte owners need only f32 staging, never f64.
    let mut values = crate::shape::try_vec_with_capacity::<f32>(
        bytes.len() / 4,
        "unaligned Float32 GEMM input",
    )?;
    for at in (0..bytes.len()).step_by(4) {
        values.push(crate::float32::read(bytes, at));
    }
    Ok(std::borrow::Cow::Owned(values))
}

fn matmul_2d_2d_f32(a: &NdArray, b: &NdArray, dimensions: [usize; 3]) -> NdarxResult<NdArray> {
    let [m, _, n] = dimensions;
    let shape = vec![m, n];
    let bytes = checked_nbytes(&shape, 4, "Float32 matmul output")?;
    let multiply = |a_buffer: &[u8], b_buffer: &[u8]| {
        let a_values = dense_f32_span(&a_buffer[a.offset()..a.offset() + a.nbytes()])?;
        let b_values = dense_f32_span(&b_buffer[b.offset()..b.offset() + b.nbytes()])?;
        let mut output = pool::try_take_f32_buffer_uninit(bytes / 4)
            .map_err(|error| crate::shape::allocation_error("Float32 GEMM output", bytes, error))?;
        sgemm_dense(
            &a_values,
            &b_values,
            &mut output,
            dimensions,
            [!a.is_c_contiguous(), !b.is_c_contiguous()],
        );
        // Keep the allocation layout sound. This owned f32-to-byte copy is
        // output-sized; there is no f64 input or work array.
        let mut owned = crate::shape::try_vec_with_capacity::<u8>(bytes, "Float32 matmul output")?;
        owned.extend_from_slice(bytemuck::cast_slice(&output));
        NdArray::try_from_contiguous_output(owned, shape.clone(), DType::Float32)
    };
    if a.shares_storage(b) {
        let buffer = a.read_buffer();
        multiply(&buffer, &buffer)
    } else if a.storage_id() < b.storage_id() {
        let a_buffer = a.read_buffer();
        let b_buffer = b.read_buffer();
        multiply(&a_buffer, &b_buffer)
    } else {
        let b_buffer = b.read_buffer();
        let a_buffer = a.read_buffer();
        multiply(&a_buffer, &b_buffer)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod dense_layout_tests {
    use super::*;

    #[test]
    fn standardized_gram_validates_shapes_and_accumulates_the_final_row() {
        for (len, width, scales) in [(0, 1, 1), (1, 0, 0), (3, 2, 2), (2, 2, 1), (65, 65, 65)] {
            assert!(
                standardized_gram_f32(&vec![0.; len], &vec![0.; width], &vec![1.; scales]).is_err()
            );
        }
        let mut rows = [3., 2.].repeat(32_768);
        rows.extend([7., -6.]);
        // Standardized rows are [1, 2] followed by a single [3, -2].
        let gram = standardized_gram_f32(&rows, &[1., -2.], &[2., 2.]).unwrap();
        assert_eq!(gram, [32_777., 65_530., 65_530., 131_076.]);
    }

    #[test]
    fn dense_rank2_matmul_preserves_all_c_f_orientations() {
        for a_f in [false, true] {
            for b_f in [false, true] {
                let a = if a_f {
                    NdArray::from_f64_vec(&[1., 3., 5., 2., 4., 6.], &[2, 3], DType::Float64)
                        .unwrap()
                        .transpose()
                } else {
                    NdArray::from_f64_vec(&[1., 2., 3., 4., 5., 6.], &[3, 2], DType::Float64)
                        .unwrap()
                };
                let b = if b_f {
                    NdArray::from_f64_vec(
                        &[2., 6., 3., 7., 4., 8., 5., 9.],
                        &[4, 2],
                        DType::Float64,
                    )
                    .unwrap()
                    .transpose()
                } else {
                    NdArray::from_f64_vec(
                        &[2., 3., 4., 5., 6., 7., 8., 9.],
                        &[2, 4],
                        DType::Float64,
                    )
                    .unwrap()
                };
                let a_before = a.to_f64_vec().unwrap();
                let b_before = b.to_f64_vec().unwrap();
                let result = matmul(&a, &b).unwrap();
                assert_eq!(
                    result.to_f64_vec().unwrap(),
                    vec![14., 17., 20., 23., 30., 37., 44., 51., 46., 57., 68., 79.]
                );
                assert_eq!(a.to_f64_vec().unwrap(), a_before);
                assert_eq!(b.to_f64_vec().unwrap(), b_before);
                assert!(!result.shares_storage(&a) && !result.shares_storage(&b));
            }
        }
    }

    #[test]
    fn dense_rank2_matmul_preserves_offset_shared_owner_and_unaligned_fallback() {
        let owner =
            NdArray::from_f64_vec(&[9., 9., 1., 2., 3., 4., 5., 6.], &[4, 2], DType::Float64)
                .unwrap();
        let input = owner.slice_axis(0, Some(1), None, 1).unwrap();
        let result = matmul(&input.transpose(), &input).unwrap();
        assert_eq!(result.to_f64_vec().unwrap(), vec![35., 44., 44., 56.]);
        owner.set_item_scalar(&[1, 0], 99.).unwrap();
        assert_eq!(result.item(&[0, 0]).unwrap(), 35.);

        let mut bytes = vec![0; 6 * 8 + 8];
        let offset = bytes.as_ptr().align_offset(8) + 1;
        for (target, value) in bytes[offset..offset + 48]
            .chunks_exact_mut(8)
            .zip([1_f64, 3., 5., 2., 4., 6.])
        {
            target.copy_from_slice(&value.to_ne_bytes());
        }
        let a = NdArray::from_raw_parts(
            Arc::new(bytes),
            vec![2, 3],
            vec![24, 8],
            offset,
            DType::Float64,
            ArrayFlags::new_c_owned(&[2, 3]),
        )
        .unwrap()
        .transpose();
        let b = NdArray::from_f64_vec(&[1., 0., 0., 1.], &[2, 2], DType::Float64).unwrap();
        assert_eq!(
            matmul(&a, &b).unwrap().to_f64_vec().unwrap(),
            vec![1., 2., 3., 4., 5., 6.]
        );
    }
}

#[inline]
fn read_element(buffer: &[u8], byte_offset: usize, dtype: DType) -> f64 {
    let itemsize = dtype.itemsize();
    decode_element(&buffer[byte_offset..byte_offset + itemsize], dtype)
}

fn build_c_contiguous_array(
    buffer: Vec<u8>,
    shape: Vec<usize>,
    dtype: DType,
) -> NdarxResult<NdArray> {
    NdArray::try_from_contiguous_output(buffer, shape, dtype)
}

fn try_output_buffer(shape: &[usize], dtype: DType, context: &str) -> NdarxResult<Vec<u8>> {
    let nbytes = checked_allocation_nbytes(shape, dtype.itemsize(), context)?;
    pool::try_take_buffer(nbytes).map_err(|error| {
        NdarxError::ValueError(format!(
            "{context}: could not reserve {nbytes} output bytes: {error}"
        ))
    })
}

fn try_f64_work_buffer(count: usize, context: &str) -> NdarxResult<Vec<f64>> {
    let nbytes = checked_allocation_nbytes(&[count], 8, context)?;
    pool::try_take_f64_buffer_uninit(count).map_err(|error| {
        NdarxError::ValueError(format!(
            "{context}: could not reserve {nbytes} temporary bytes: {error}"
        ))
    })
}

// ---------------------------------------------------------------------------
// Collect array elements to f64 vec (handles strides)
// ---------------------------------------------------------------------------

fn to_f64_flat(a: &NdArray) -> NdarxResult<Vec<f64>> {
    let size = a.size();
    let mut result = try_f64_work_buffer(size, "BLAS input staging")?;
    let buf = a.read_buffer();
    let offset = a.offset();
    let dtype = a.dtype();
    let shape = a.shape();
    let strides = a.strides_bytes();
    let ndim = a.ndim();

    if ndim == 0 {
        result[0] = read_element(&buf, offset, dtype);
        return Ok(result);
    }

    let mut indices = vec![0usize; ndim];
    for value in &mut result {
        let off = checked_byte_offset(strides, offset, &indices, "BLAS traversal")?;
        *value = read_element(&buf, off, dtype);

        // Increment indices in C order
        for d in (0..ndim).rev() {
            indices[d] += 1;
            if indices[d] < shape[d] {
                break;
            }
            indices[d] = 0;
        }
    }
    Ok(result)
}

#[inline]
fn c_strides_elems(shape: &[usize]) -> NdarxResult<Vec<usize>> {
    checked_shape_size(shape, "BLAS element strides")?;
    let mut strides = vec![0usize; shape.len()];
    let mut stride = 1usize;
    for d in (0..shape.len()).rev() {
        strides[d] = stride;
        stride = stride
            .checked_mul(shape[d])
            .ok_or_else(|| NdarxError::ValueError("BLAS element-stride overflow".to_string()))?;
    }
    Ok(strides)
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
        let buffer = a.read_buffer();
        (read_element(&buffer, a.offset(), a.dtype()), b)
    } else {
        let buffer = b.read_buffer();
        (read_element(&buffer, b.offset(), b.dtype()), a)
    };

    let result_dtype = matmul_result_dtype(a.dtype(), b.dtype());
    let out_shape = other.shape().to_vec();
    let values = to_f64_flat(other)?;
    let mut out_buffer = try_output_buffer(&out_shape, result_dtype, "dot scalar output")?;
    for v in values {
        encode_element(scalar * v, result_dtype, &mut out_buffer);
    }

    build_c_contiguous_array(out_buffer, out_shape, result_dtype)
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

    let out_size = checked_shape_size(&out_shape, "dot output")?;
    let mut out_buffer = try_output_buffer(&out_shape, result_dtype, "dot output")?;
    if out_size == 0 {
        return build_c_contiguous_array(out_buffer, out_shape, result_dtype);
    }

    let a_vals = to_f64_flat(a)?;
    let b_vals = to_f64_flat(b)?;
    let a_strides = c_strides_elems(a_shape)?;
    let b_strides = c_strides_elems(b_shape)?;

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

    build_c_contiguous_array(out_buffer, out_shape, result_dtype)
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
    let a_vals = to_f64_flat(a)?;
    let b_vals = to_f64_flat(b)?;

    let mut sum = 0.0f64;
    for i in 0..k {
        sum += a_vals[i] * b_vals[i];
    }

    // Return 0-d scalar
    let mut buf = try_output_buffer(&[], result_dtype, "dot output")?;
    encode_element(sum, result_dtype, &mut buf);
    build_c_contiguous_array(buf, vec![], result_dtype)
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
    let a_vals = to_f64_flat(a)?;
    let b_vals = to_f64_flat(b)?;

    let shape = vec![m];
    let mut result = try_output_buffer(&shape, result_dtype, "dot output")?;
    for i in 0..m {
        let mut sum = 0.0f64;
        for j in 0..k {
            sum += a_vals[i * k + j] * b_vals[j];
        }
        encode_element(sum, result_dtype, &mut result);
    }

    build_c_contiguous_array(result, shape, result_dtype)
}

/// Run dense C/F f64 GEMM while holding each distinct input storage once.
/// Storage IDs define the global multi-array acquisition order, while two
/// views of one allocation reuse a single guard.
fn matmul_2d_2d_from_locked_inputs(
    a: &NdArray,
    b: &NdArray,
    m: usize,
    k: usize,
    n: usize,
) -> Option<NdarxResult<NdArray>> {
    let a_count = m.checked_mul(k)?;
    let b_count = k.checked_mul(n)?;
    let multiply = |a_slice: &[f64], b_slice: &[f64]| {
        matmul_2d_2d_dgemm(
            a_slice,
            b_slice,
            [m, k, n],
            [!a.is_c_contiguous(), !b.is_c_contiguous()],
        )
    };

    if a.shares_storage(b) {
        let buffer = a.read_buffer();
        let a_slice = try_as_f64(&buffer, a.offset(), a_count)?;
        let b_slice = try_as_f64(&buffer, b.offset(), b_count)?;
        return Some(multiply(a_slice, b_slice));
    }

    if a.storage_id() < b.storage_id() {
        let a_buffer = a.read_buffer();
        let b_buffer = b.read_buffer();
        let a_slice = try_as_f64(&a_buffer, a.offset(), a_count)?;
        let b_slice = try_as_f64(&b_buffer, b.offset(), b_count)?;
        Some(multiply(a_slice, b_slice))
    } else {
        let b_buffer = b.read_buffer();
        let a_buffer = a.read_buffer();
        let a_slice = try_as_f64(&a_buffer, a.offset(), a_count)?;
        let b_slice = try_as_f64(&b_buffer, b.offset(), b_count)?;
        Some(multiply(a_slice, b_slice))
    }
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
    let a_vals = to_f64_flat(a)?;
    let b_vals = to_f64_flat(b)?;

    let shape = vec![n];
    let mut result = try_output_buffer(&shape, result_dtype, "dot output")?;
    for j in 0..n {
        let mut sum = 0.0f64;
        for i in 0..k {
            sum += a_vals[i] * b_vals[i * n + j];
        }
        encode_element(sum, result_dtype, &mut result);
    }

    build_c_contiguous_array(result, shape, result_dtype)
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
        return NdArray::try_zeros(&[m, n], result_dtype);
    }

    if a.dtype() == DType::Float32
        && b.dtype() == DType::Float32
        && (a.is_c_contiguous() || a.is_f_contiguous())
        && (b.is_c_contiguous() || b.is_f_contiguous())
    {
        return matmul_2d_2d_f32(a, b, [m, k, n]);
    }

    // Borrow only verified dense spans. try_as_f64 below preserves the safe
    // staging fallback for byte-backed input that is not f64-aligned.
    if a.dtype() == DType::Float64
        && b.dtype() == DType::Float64
        && (a.is_c_contiguous() || a.is_f_contiguous())
        && (b.is_c_contiguous() || b.is_f_contiguous())
    {
        if let Some(result) = matmul_2d_2d_from_locked_inputs(a, b, m, k, n) {
            return result;
        }
    }

    // Generic path: decode to f64, multiply, encode
    let a_vals = to_f64_flat(a)?;
    let b_vals = to_f64_flat(b)?;

    let shape = vec![m, n];
    let out_size = checked_shape_size(&shape, "matmul output")?;
    checked_nbytes(&shape, result_dtype.itemsize(), "matmul output")?;
    let mut c_vals = try_f64_work_buffer(out_size, "matmul work buffer")?;

    // Use dgemm_auto (parallelized for large matrices)
    dgemm_auto(&a_vals, &b_vals, &mut c_vals, m, k, n);

    if result_dtype == DType::Float64 {
        return NdArray::try_from_f64_contiguous_output(c_vals, shape);
    }

    let mut buf = try_output_buffer(&shape, result_dtype, "matmul output")?;
    for &v in &c_vals {
        encode_element(v, result_dtype, &mut buf);
    }

    build_c_contiguous_array(buf, shape, result_dtype)
}

// Faer 0.19.4 selects GEMM at 32^3 scalar products. On ARM64, smaller
// tiles can switch to nano-gemm and change the contraction rounding.
// For narrow outputs accumulate each row in GEMM's fused feature order.
#[cfg(all(
    target_arch = "aarch64",
    feature = "faer-matmul",
    not(feature = "openblas")
))]
fn centered_fma<const N: usize>(data: &[f64], center: &[f64], weights: &[f64], output: &mut [f64]) {
    let weights = weights.as_chunks::<N>().0;
    for (row, dst) in data
        .chunks_exact(center.len())
        .zip(output.chunks_exact_mut(N))
    {
        let mut scores = [0.; N];
        for ((&x, &offset), w) in row.iter().zip(center).zip(weights) {
            let delta = x - offset;
            for j in 0..N {
                scores[j] = delta.mul_add(w[j], scores[j]);
            }
        }
        dst.copy_from_slice(&scores);
    }
}

/// Center row blocks directly before GEMM. Use the same backend and dot
/// order as a materialized C-order product, including the final short block.
pub fn centered_product(a: &NdArray, center: &[f64], weights: &[f64]) -> NdarxResult<Vec<f64>> {
    if a.dtype() != DType::Float64
        || !a.is_c_contiguous()
        || a.ndim() != 2
        || a.shape()[1] != center.len()
    {
        return Err(NdarxError::ValueError("invalid centered input".into()));
    }
    let storage = a.read_buffer();
    let data = try_as_f64(&storage, a.offset(), a.size())
        .ok_or_else(|| NdarxError::ValueError("invalid centered storage".into()))?;
    let width = center.len();
    if !(1..=16).contains(&width)
        || data.is_empty()
        || weights.is_empty()
        || !data.len().is_multiple_of(width)
        || !weights.len().is_multiple_of(width)
    {
        return Err(NdarxError::ValueError("invalid centered product".into()));
    }
    let rows = data.len() / width;
    let cols = weights.len() / width;
    let size = checked_shape_size(&[rows, cols], "centered product")?;
    checked_nbytes(&[rows, cols], 8, "centered product")?;
    let mut output = try_f64_work_buffer(size, "centered product")?;
    #[cfg(all(
        target_arch = "aarch64",
        feature = "faer-matmul",
        not(feature = "openblas")
    ))]
    if width >= 3 && (2..=16).contains(&cols) && rows >= 32768usize.div_ceil(weights.len()) {
        let kernel = match cols {
            2 => centered_fma::<2>,
            3 => centered_fma::<3>,
            4 => centered_fma::<4>,
            5 => centered_fma::<5>,
            6 => centered_fma::<6>,
            7 => centered_fma::<7>,
            8 => centered_fma::<8>,
            9 => centered_fma::<9>,
            10 => centered_fma::<10>,
            11 => centered_fma::<11>,
            12 => centered_fma::<12>,
            13 => centered_fma::<13>,
            14 => centered_fma::<14>,
            15 => centered_fma::<15>,
            _ => centered_fma::<16>,
        };
        kernel(data, center, weights, &mut output);
        return Ok(output);
    }
    let mut block = [0.; 2048];
    let step = (block.len() / width / 8) * 8;
    let mut start = 0;
    while start < rows {
        // Faer uses a differently rounded small GEMM below 32 combined
        // rows and columns. Leave at least 32 rows for the last call.
        let remaining = rows - start;
        let count = if remaining <= step {
            remaining
        } else {
            step.min((remaining - 32) / 8 * 8)
        };
        let end = start + count;
        let input = &data[start * width..end * width];
        let out = &mut output[start * cols..end * cols];
        let part = &mut block[..input.len()];
        for (row, source) in part.chunks_exact_mut(width).zip(input.chunks_exact(width)) {
            for ((dst, &v), &offset) in row.iter_mut().zip(source).zip(center) {
                *dst = v - offset;
            }
        }
        dgemm_auto(part, weights, out, count, width, cols);
        start = end;
    }
    Ok(output)
}

/// Dense f64 output, preserving C/F input layouts under their storage guards.
fn matmul_2d_2d_dgemm(
    a_slice: &[f64],
    b_slice: &[f64],
    dimensions: [usize; 3],
    column_major: [bool; 2],
) -> NdarxResult<NdArray> {
    let [m, k, n] = dimensions;
    let shape = vec![m, n];
    let out_size = checked_shape_size(&shape, "matmul output")?;
    checked_nbytes(&shape, 8, "matmul output")?;
    let mut c_vals = try_f64_work_buffer(out_size, "matmul work buffer")?;
    dgemm_dense(a_slice, b_slice, &mut c_vals, m, k, n, column_major);
    NdArray::try_from_f64_contiguous_output(c_vals, shape)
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
    let actual_size = checked_shape_size(&out_shape, "matmul output")?;
    checked_nbytes(&out_shape, result_dtype.itemsize(), "matmul output")?;
    if actual_size == 0 {
        return build_c_contiguous_array(Vec::new(), out_shape, result_dtype);
    }
    if a_k == 0 {
        return NdArray::try_zeros(&out_shape, result_dtype);
    }

    // Flatten arrays to f64
    let a_flat = to_f64_flat(a)?;
    let b_flat = to_f64_flat(b)?;

    // Compute batch sizes
    let batch_size = checked_shape_size(&batch_shape, "matmul batch")?;

    let mat_a_size = checked_shape_size(&[a_m, a_k], "matmul left matrix")?;
    let mat_b_size = checked_shape_size(&[b_k, b_n], "matmul right matrix")?;
    let mat_c_size = checked_shape_size(&[a_m, b_n], "matmul output matrix")?;

    let total_out = batch_size.checked_mul(mat_c_size).ok_or_else(|| {
        NdarxError::ValueError("matmul output element count overflow".to_string())
    })?;
    debug_assert_eq!(total_out, actual_size);
    let mut out_flat = try_f64_work_buffer(total_out, "matmul work buffer")?;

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
    #[cfg(all(
        feature = "parallel",
        not(feature = "openblas"),
        not(feature = "faer-matmul")
    ))]
    if batch_size > 1 && mat_c_size > 0 {
        use rayon::prelude::*;

        out_flat
            .par_chunks_mut(mat_c_size)
            .enumerate()
            .for_each(|(batch_idx, chunk)| {
                let a_off = a_offsets[batch_idx] * mat_a_size;
                let b_off = b_offsets[batch_idx] * mat_b_size;
                dgemm_backend(
                    &a_flat[a_off..a_off + mat_a_size],
                    &b_flat[b_off..b_off + mat_b_size],
                    chunk,
                    a_m,
                    a_k,
                    b_n,
                );
            });
    }

    // Serial fallback (single batch or parallel feature disabled)
    #[cfg(all(
        feature = "parallel",
        not(feature = "openblas"),
        not(feature = "faer-matmul")
    ))]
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

    #[cfg(any(
        not(feature = "parallel"),
        feature = "openblas",
        feature = "faer-matmul"
    ))]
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

    if result_dtype == DType::Float64 {
        return NdArray::try_from_f64_contiguous_output(out_flat, out_shape);
    }

    // Encode non-f64 result.
    let mut buf = try_output_buffer(&out_shape, result_dtype, "matmul output")?;
    for &v in &out_flat {
        encode_element(v, result_dtype, &mut buf);
    }

    build_c_contiguous_array(buf, out_shape, result_dtype)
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

    #[cfg(feature = "openblas")]
    #[test]
    fn test_configured_matmul_backend_openblas() {
        assert_eq!(configured_matmul_backend(), "openblas");
    }

    #[cfg(all(not(feature = "openblas"), feature = "faer-matmul"))]
    #[test]
    fn test_configured_matmul_backend_faer() {
        assert_eq!(configured_matmul_backend(), "faer");
    }

    #[cfg(all(not(feature = "openblas"), not(feature = "faer-matmul")))]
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
        to_f64_flat(a).unwrap()
    }

    #[test]
    fn matmul_same_storage_uses_one_read_guard() {
        let matrix = arr2(&[1.0, 2.0, 3.0, 4.0], 2, 2);
        let result = matmul(&matrix, &matrix).unwrap();
        assert_eq!(to_vec(&result), vec![7.0, 10.0, 15.0, 22.0]);
    }

    #[test]
    fn opposite_matmul_operand_order_does_not_deadlock() {
        use std::sync::mpsc;
        use std::time::Duration;

        let left = Arc::new(arr2(&[1.0, 2.0, 3.0, 4.0], 2, 2));
        let right = Arc::new(arr2(&[5.0, 6.0, 7.0, 8.0], 2, 2));
        let (sender, receiver) = mpsc::channel();

        for reverse in [false, true] {
            let left = Arc::clone(&left);
            let right = Arc::clone(&right);
            let sender = sender.clone();
            std::thread::spawn(move || {
                let result = if reverse {
                    matmul(&right, &left)
                } else {
                    matmul(&left, &right)
                };
                let _ = sender.send(result.and_then(|array| to_f64_flat(&array)));
            });
        }
        drop(sender);

        for _ in 0..2 {
            let values = receiver
                .recv_timeout(Duration::from_secs(2))
                .expect("opposite-order matmul should not deadlock")
                .unwrap();
            assert_eq!(values.len(), 4);
        }
    }

    #[test]
    fn narrow_dtype_staging_obeys_the_f64_temporary_limit() {
        let count = crate::shape::MAX_ARRAY_BYTES / std::mem::size_of::<f64>() + 1;
        let broadcast = NdArray::from_raw_parts(
            Arc::new(vec![1_u8]),
            vec![count],
            vec![0],
            0,
            DType::Bool,
            ArrayFlags::new_c_contiguous(),
        )
        .unwrap();

        assert!(to_f64_flat(&broadcast).is_err());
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
            NdArray::from_raw_parts_unchecked(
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
