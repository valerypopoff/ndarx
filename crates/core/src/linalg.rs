// Linear algebra routines: solve, inv, det, norm, svd, qr, cholesky, eig, lstsq
//
// Uses nalgebra for decompositions, keeping API compatible with NumPy's linalg module.

use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::ndarray::NdArray;
use crate::pool;
use crate::shape::{checked_nbytes, checked_shape_size};
#[cfg(feature = "parallel")]
use crate::tuning::PARALLEL_LINALG_CONVERT_MIN_ELEMS;
#[cfg(feature = "faer-backend")]
use faer::prelude::SpSolver;

fn try_f64_buffer(count: usize, context: &str) -> NdarxResult<Vec<f64>> {
    let nbytes = checked_nbytes(&[count], std::mem::size_of::<f64>(), context)?;
    pool::try_take_f64_buffer_uninit(count).map_err(|error| {
        NdarxError::ValueError(format!(
            "{context}: could not reserve {nbytes} temporary bytes: {error}"
        ))
    })
}

fn checked_region_end(
    offset: usize,
    count: usize,
    itemsize: usize,
    context: &str,
) -> NdarxResult<usize> {
    let bytes = count
        .checked_mul(itemsize)
        .ok_or_else(|| NdarxError::ValueError(format!("{context}: byte-size overflow")))?;
    offset
        .checked_add(bytes)
        .ok_or_else(|| NdarxError::ValueError(format!("{context}: byte-offset overflow")))
}

/// Compile-time selected decomposition backend descriptor.
#[cfg(feature = "mkl")]
pub fn configured_decomposition_backend() -> &'static str {
    "mkl"
}

/// Compile-time selected decomposition backend descriptor.
#[cfg(all(not(feature = "mkl"), feature = "openblas"))]
pub fn configured_decomposition_backend() -> &'static str {
    "openblas"
}

/// Compile-time selected decomposition backend descriptor.
#[cfg(all(
    not(feature = "mkl"),
    not(feature = "openblas"),
    feature = "faer-backend"
))]
pub fn configured_decomposition_backend() -> &'static str {
    "faer"
}

/// Compile-time selected decomposition backend descriptor.
#[cfg(all(
    not(feature = "mkl"),
    not(feature = "openblas"),
    not(feature = "faer-backend")
))]
pub fn configured_decomposition_backend() -> &'static str {
    "nalgebra"
}

/// Solve a linear system Ax = b.
///
/// `a` must be a square 2-D matrix, `b` can be 1-D or 2-D.
pub fn solve(a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    validate_2d(a, "solve")?;
    let (m, n) = (a.shape()[0], a.shape()[1]);
    if m != n {
        return Err(NdarxError::ValueError(format!(
            "solve requires a square matrix, got ({m}, {n})"
        )));
    }

    match b.ndim() {
        1 => {
            if b.shape()[0] != m {
                return Err(NdarxError::ValueError(format!(
                    "solve: b has {} elements, expected {m}",
                    b.shape()[0]
                )));
            }
            if m == 0 {
                return NdArray::try_zeros(&[0], DType::Float64);
            }
            solve_backend_vec(a, b, m, n)
        }
        2 => {
            if b.shape()[0] != m {
                return Err(NdarxError::ValueError(format!(
                    "solve: b has {} rows, expected {m}",
                    b.shape()[0]
                )));
            }
            if m == 0 {
                return NdArray::try_zeros(&[0, b.shape()[1]], DType::Float64);
            }
            solve_backend_mat(a, b, m, n)
        }
        _ => Err(NdarxError::ValueError(
            "solve: b must be 1-D or 2-D".to_string(),
        )),
    }
}

/// Compute the matrix inverse.
pub fn inv(a: &NdArray) -> NdarxResult<NdArray> {
    validate_2d(a, "inv")?;
    let (m, n) = (a.shape()[0], a.shape()[1]);
    if m != n {
        return Err(NdarxError::ValueError(format!(
            "inv requires a square matrix, got ({m}, {n})"
        )));
    }
    let mat = to_nalgebra_dmatrix(a)?;
    match mat.try_inverse() {
        Some(inv_mat) => from_nalgebra_dmatrix(&inv_mat),
        None => Err(NdarxError::ValueError(
            "singular matrix cannot be inverted".to_string(),
        )),
    }
}

/// Compute the determinant of a square matrix.
pub fn det(a: &NdArray) -> NdarxResult<f64> {
    validate_2d(a, "det")?;
    let (m, n) = (a.shape()[0], a.shape()[1]);
    if m != n {
        return Err(NdarxError::ValueError(format!(
            "det requires a square matrix, got ({m}, {n})"
        )));
    }
    det_backend(a, m, n)
}

#[cfg(all(
    not(feature = "mkl"),
    not(feature = "openblas"),
    feature = "faer-backend"
))]
fn solve_backend_vec(a: &NdArray, b: &NdArray, m: usize, n: usize) -> NdarxResult<NdArray> {
    let a_data = to_row_major_f64_vec_2d(a)?;
    let a_mat = faer::mat::from_row_major_slice(&a_data, m, n);
    let decomp = a_mat.partial_piv_lu();
    let upper = decomp.compute_u();
    if (0..n).any(|i| upper[(i, i)] == 0.0) {
        return Err(NdarxError::ValueError(
            "singular matrix in solve".to_string(),
        ));
    }
    let b_data = to_row_major_f64_vec_1d(b)?;
    let rhs = faer::mat::from_row_major_slice(&b_data, m, 1);
    let x = decomp.solve(&rhs);
    let mut data = try_f64_buffer(n, "solve output")?;
    data.clear();
    for i in 0..n {
        data.push(x[(i, 0)]);
    }
    NdArray::from_f64_vec(&data, &[n], DType::Float64)
}

#[cfg(any(feature = "mkl", feature = "openblas", not(feature = "faer-backend")))]
fn solve_backend_vec(a: &NdArray, b: &NdArray, _m: usize, n: usize) -> NdarxResult<NdArray> {
    let a_mat = to_nalgebra_dmatrix(a)?;
    let decomp = a_mat.lu();
    let b_vec = to_nalgebra_dvector(b)?;
    match decomp.solve(&b_vec) {
        Some(x) => {
            let data: Vec<f64> = x.iter().copied().collect();
            NdArray::from_f64_vec(&data, &[n], DType::Float64)
        }
        None => Err(NdarxError::ValueError(
            "singular matrix in solve".to_string(),
        )),
    }
}

#[cfg(all(
    not(feature = "mkl"),
    not(feature = "openblas"),
    feature = "faer-backend"
))]
fn solve_backend_mat(a: &NdArray, b: &NdArray, m: usize, n: usize) -> NdarxResult<NdArray> {
    let a_data = to_row_major_f64_vec_2d(a)?;
    let a_mat = faer::mat::from_row_major_slice(&a_data, m, n);
    let decomp = a_mat.partial_piv_lu();
    let upper = decomp.compute_u();
    if (0..n).any(|i| upper[(i, i)] == 0.0) {
        return Err(NdarxError::ValueError(
            "singular matrix in solve".to_string(),
        ));
    }

    let k = b.shape()[1];
    let b_data = to_row_major_f64_vec_2d(b)?;
    let rhs = faer::mat::from_row_major_slice(&b_data, m, k);
    let x = decomp.solve(&rhs);
    let size = checked_shape_size(&[n, k], "solve output")?;
    let mut data = try_f64_buffer(size, "solve output")?;
    data.clear();
    for i in 0..n {
        for j in 0..k {
            data.push(x[(i, j)]);
        }
    }
    NdArray::from_f64_vec(&data, &[n, k], DType::Float64)
}

#[cfg(any(feature = "mkl", feature = "openblas", not(feature = "faer-backend")))]
fn solve_backend_mat(a: &NdArray, b: &NdArray, _m: usize, _n: usize) -> NdarxResult<NdArray> {
    let a_mat = to_nalgebra_dmatrix(a)?;
    let decomp = a_mat.lu();
    let b_mat = to_nalgebra_dmatrix(b)?;
    match decomp.solve(&b_mat) {
        Some(x) => from_nalgebra_dmatrix(&x),
        None => Err(NdarxError::ValueError(
            "singular matrix in solve".to_string(),
        )),
    }
}

#[cfg(all(
    not(feature = "mkl"),
    not(feature = "openblas"),
    feature = "faer-backend"
))]
fn det_backend(a: &NdArray, m: usize, n: usize) -> NdarxResult<f64> {
    let data = to_row_major_f64_vec_2d(a)?;
    let mat = faer::mat::from_row_major_slice(&data, m, n);
    Ok(mat.determinant())
}

#[cfg(any(feature = "mkl", feature = "openblas", not(feature = "faer-backend")))]
fn det_backend(a: &NdArray, _m: usize, _n: usize) -> NdarxResult<f64> {
    let mat = to_nalgebra_dmatrix(a)?;
    Ok(mat.determinant())
}

/// Compute the matrix or vector norm.
///
/// `ord`: "fro" (Frobenius), "1", "inf", or None (2-norm for vectors, Frobenius for matrices).
pub fn norm(a: &NdArray, ord: Option<&str>) -> NdarxResult<f64> {
    match a.ndim() {
        1 => {
            let size = a.shape()[0];
            match ord.unwrap_or("2") {
                "2" | "" => {
                    let mut sum_sq = 0.0;
                    for i in 0..size {
                        let v = a.item(&[i])?;
                        sum_sq += v * v;
                    }
                    Ok(sum_sq.sqrt())
                }
                "1" => {
                    let mut sum = 0.0;
                    for i in 0..size {
                        sum += a.item(&[i])?.abs();
                    }
                    Ok(sum)
                }
                "inf" => {
                    if size == 0 {
                        return Err(NdarxError::ValueError(
                            "zero-size array to reduction operation maximum has no identity"
                                .to_string(),
                        ));
                    }
                    let mut max_val = 0.0f64;
                    for i in 0..size {
                        let v = a.item(&[i])?.abs();
                        if v > max_val {
                            max_val = v;
                        }
                    }
                    Ok(max_val)
                }
                other => Err(NdarxError::ValueError(format!(
                    "invalid norm order '{other}' for vectors"
                ))),
            }
        }
        2 => {
            let (m, n) = (a.shape()[0], a.shape()[1]);
            let order = ord.unwrap_or("fro");
            if a.size() == 0 {
                return match order {
                    "fro" | "" => Ok(0.0),
                    "1" if n > 0 => Ok(0.0),
                    "inf" if m > 0 => Ok(0.0),
                    "1" | "inf" => Err(NdarxError::ValueError(
                        "zero-size array to reduction operation maximum has no identity"
                            .to_string(),
                    )),
                    other => Err(NdarxError::ValueError(format!(
                        "invalid norm order '{other}' for matrices"
                    ))),
                };
            }
            match order {
                "fro" | "" => {
                    let mut sum_sq = 0.0;
                    for i in 0..m {
                        for j in 0..n {
                            let v = a.item(&[i, j])?;
                            sum_sq += v * v;
                        }
                    }
                    Ok(sum_sq.sqrt())
                }
                "1" => {
                    // Max absolute column sum
                    let mut max_sum = 0.0f64;
                    for j in 0..n {
                        let mut col_sum = 0.0;
                        for i in 0..m {
                            col_sum += a.item(&[i, j])?.abs();
                        }
                        if col_sum > max_sum {
                            max_sum = col_sum;
                        }
                    }
                    Ok(max_sum)
                }
                "inf" => {
                    // Max absolute row sum
                    let mut max_sum = 0.0f64;
                    for i in 0..m {
                        let mut row_sum = 0.0;
                        for j in 0..n {
                            row_sum += a.item(&[i, j])?.abs();
                        }
                        if row_sum > max_sum {
                            max_sum = row_sum;
                        }
                    }
                    Ok(max_sum)
                }
                other => Err(NdarxError::ValueError(format!(
                    "invalid norm order '{other}' for matrices"
                ))),
            }
        }
        _ => Err(NdarxError::ValueError(
            "norm requires 1-D or 2-D input".to_string(),
        )),
    }
}

/// Singular Value Decomposition.
///
/// Returns (u, s, vh) where a ≈ u @ diag(s) @ vh.
pub fn svd(a: &NdArray) -> NdarxResult<(NdArray, NdArray, NdArray)> {
    validate_2d(a, "svd")?;
    let (m, n) = (a.shape()[0], a.shape()[1]);
    if a.size() == 0 {
        let reduced = m.min(n);
        let u = NdArray::try_zeros(&[m, reduced], DType::Float64)?;
        let s = NdArray::try_zeros(&[reduced], DType::Float64)?;
        let vh = NdArray::try_zeros(&[reduced, n], DType::Float64)?;
        return Ok((u, s, vh));
    }

    let mat = to_nalgebra_dmatrix(a)?;
    let result = mat.svd(true, true);

    let s_data: Vec<f64> = result.singular_values.iter().copied().collect();
    let s = NdArray::from_f64_vec(&s_data, &[s_data.len()], DType::Float64)?;

    let u = match result.u {
        Some(u_mat) => from_nalgebra_dmatrix(&u_mat)?,
        None => {
            return Err(NdarxError::InternalError(
                "SVD did not compute U".to_string(),
            ))
        }
    };

    let vh = match result.v_t {
        Some(vt_mat) => from_nalgebra_dmatrix(&vt_mat)?,
        None => {
            return Err(NdarxError::InternalError(
                "SVD did not compute V^T".to_string(),
            ))
        }
    };

    Ok((u, s, vh))
}

/// QR decomposition.
///
/// Returns (q, r) where a = q @ r.
pub fn qr(a: &NdArray) -> NdarxResult<(NdArray, NdArray)> {
    validate_2d(a, "qr")?;
    let (m, n) = (a.shape()[0], a.shape()[1]);
    if a.size() == 0 {
        let reduced = m.min(n);
        let q = NdArray::try_zeros(&[m, reduced], DType::Float64)?;
        let r = NdArray::try_zeros(&[reduced, n], DType::Float64)?;
        return Ok((q, r));
    }

    let mat = to_nalgebra_dmatrix(a)?;
    let decomp = mat.qr();
    let q = from_nalgebra_dmatrix(&decomp.q())?;
    let r = from_nalgebra_dmatrix(&decomp.r())?;
    Ok((q, r))
}

/// Cholesky decomposition.
///
/// Returns the lower-triangular matrix L where a = L @ L^T.
/// The input must be symmetric positive-definite.
pub fn cholesky(a: &NdArray) -> NdarxResult<NdArray> {
    validate_2d(a, "cholesky")?;
    let (m, n) = (a.shape()[0], a.shape()[1]);
    if m != n {
        return Err(NdarxError::ValueError(format!(
            "cholesky requires a square matrix, got ({m}, {n})"
        )));
    }
    let mat = to_nalgebra_dmatrix(a)?;
    match mat.cholesky() {
        Some(decomp) => from_nalgebra_dmatrix(&decomp.l()),
        None => Err(NdarxError::ValueError(
            "matrix is not positive definite".to_string(),
        )),
    }
}

/// Least-squares solution to Ax = b.
///
/// Minimizes ||Ax - b||^2. Works for over- and under-determined systems.
pub fn lstsq(a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    validate_2d(a, "lstsq")?;
    let (m, n) = (a.shape()[0], a.shape()[1]);

    let rhs_columns = match b.ndim() {
        1 => {
            if b.shape()[0] != m {
                return Err(NdarxError::ValueError(format!(
                    "lstsq: b has {} elements, expected {m}",
                    b.shape()[0]
                )));
            }
            None
        }
        2 => {
            if b.shape()[0] != m {
                return Err(NdarxError::ValueError(format!(
                    "lstsq: b has {} rows, expected {m}",
                    b.shape()[0]
                )));
            }
            Some(b.shape()[1])
        }
        _ => {
            return Err(NdarxError::ValueError(
                "lstsq: b must be 1-D or 2-D".to_string(),
            ))
        }
    };

    if a.size() == 0 {
        return match rhs_columns {
            None => NdArray::try_zeros(&[n], DType::Float64),
            Some(columns) => NdArray::try_zeros(&[n, columns], DType::Float64),
        };
    }

    // Use SVD-based least squares: x = V @ diag(1/s) @ U^T @ b
    let a_mat = to_nalgebra_dmatrix(a)?;
    let svd_result = a_mat.svd(true, true);

    let u = svd_result
        .u
        .ok_or_else(|| NdarxError::InternalError("SVD did not compute U for lstsq".to_string()))?;
    let vt = svd_result.v_t.ok_or_else(|| {
        NdarxError::InternalError("SVD did not compute V^T for lstsq".to_string())
    })?;

    // Threshold for singular value
    let max_sv = svd_result
        .singular_values
        .iter()
        .copied()
        .next()
        .unwrap_or(0.0);
    let eps = (m.max(n)) as f64 * f64::EPSILON * max_sv;

    match rhs_columns {
        None => {
            let b_vec = to_nalgebra_dvector(b)?;
            let ut_b = u.transpose() * &b_vec;

            // Apply pseudo-inverse of singular values
            let mut s_inv_ut_b = nalgebra::DVector::zeros(svd_result.singular_values.len());
            for (i, &s_val) in svd_result.singular_values.iter().enumerate() {
                if s_val > eps {
                    s_inv_ut_b[i] = ut_b[i] / s_val;
                }
            }

            let x = vt.transpose() * s_inv_ut_b;
            let data: Vec<f64> = x.iter().copied().collect();
            NdArray::from_f64_vec(&data, &[n], DType::Float64)
        }
        Some(k) => {
            let b_mat = to_nalgebra_dmatrix(b)?;
            let ut_b = u.transpose() * &b_mat;

            let nsvd = svd_result.singular_values.len();
            let mut s_inv_ut_b = nalgebra::DMatrix::zeros(nsvd, k);
            for i in 0..nsvd {
                let s_val = svd_result.singular_values[i];
                if s_val > eps {
                    for j in 0..k {
                        s_inv_ut_b[(i, j)] = ut_b[(i, j)] / s_val;
                    }
                }
            }

            let x = vt.transpose() * s_inv_ut_b;
            from_nalgebra_dmatrix(&x)
        }
    }
}

/// Compute the numerical rank of a matrix.
pub fn matrix_rank(a: &NdArray, tol: Option<f64>) -> NdarxResult<usize> {
    validate_2d(a, "matrix_rank")?;
    if a.size() == 0 {
        if tol.is_some() {
            return Ok(0);
        }
        return Err(NdarxError::ValueError(
            "matrix_rank is undefined for a zero-size matrix".to_string(),
        ));
    }
    let mat = to_nalgebra_dmatrix(a)?;
    let svd_result = mat.svd(false, false);
    let s = &svd_result.singular_values;

    let threshold = tol.unwrap_or_else(|| {
        let max_dim = a.shape()[0].max(a.shape()[1]);
        let max_sv = s.iter().copied().next().unwrap_or(0.0);
        max_sv * max_dim as f64 * f64::EPSILON
    });

    Ok(s.iter().filter(|&&v| v > threshold).count())
}

/// Moore-Penrose pseudoinverse via SVD.
pub fn pinv(a: &NdArray) -> NdarxResult<NdArray> {
    validate_2d(a, "pinv")?;
    if a.size() == 0 {
        return NdArray::try_zeros(&[a.shape()[1], a.shape()[0]], DType::Float64);
    }
    let mat = to_nalgebra_dmatrix(a)?;
    let result = mat
        .pseudo_inverse(1e-15)
        .map_err(|e| NdarxError::ValueError(format!("pinv failed: {e}")))?;
    from_nalgebra_dmatrix(&result)
}

/// Compute complex eigenvalues of a real square matrix.
///
/// Returns split real/imag outputs as float64 1-D arrays:
/// `(values_real, values_imag)`.
pub fn eigvals_complex(a: &NdArray) -> NdarxResult<(NdArray, NdArray)> {
    validate_2d(a, "eigvals_complex")?;
    let (m, n) = (a.shape()[0], a.shape()[1]);
    if m != n {
        return Err(NdarxError::ValueError(format!(
            "eigvals_complex requires a square matrix, got ({m}, {n})"
        )));
    }
    if n == 0 {
        let empty = NdArray::from_f64_vec(&[], &[0], DType::Float64)?;
        return Ok((empty.clone(), empty));
    }

    let mat = to_nalgebra_dmatrix(a)?;
    let eig = mat.complex_eigenvalues();
    let mut values_real = try_f64_buffer(eig.len(), "eigenvalue output")?;
    let mut values_imag = try_f64_buffer(eig.len(), "eigenvalue output")?;
    values_real.clear();
    values_imag.clear();
    for val in eig.iter() {
        values_real.push(val.re);
        values_imag.push(val.im);
    }

    let real_arr = NdArray::from_f64_vec(&values_real, &[values_real.len()], DType::Float64)?;
    let imag_arr = NdArray::from_f64_vec(&values_imag, &[values_imag.len()], DType::Float64)?;
    Ok((real_arr, imag_arr))
}

// ---------------------------------------------------------------------------
// Helpers: conversion between NdArray and nalgebra types
// ---------------------------------------------------------------------------

fn validate_2d(a: &NdArray, func: &str) -> NdarxResult<()> {
    if a.ndim() != 2 {
        return Err(NdarxError::ValueError(format!(
            "{func} requires a 2-D array, got {}-D",
            a.ndim()
        )));
    }
    Ok(())
}

#[cfg(all(
    not(feature = "mkl"),
    not(feature = "openblas"),
    feature = "faer-backend"
))]
fn to_row_major_f64_vec_2d(a: &NdArray) -> NdarxResult<Vec<f64>> {
    let (m, n) = (a.shape()[0], a.shape()[1]);
    let size = checked_shape_size(&[m, n], "linalg matrix conversion")?;

    if a.dtype() == DType::Float64 && a.is_c_contiguous() {
        let offset = a.offset();
        let end = checked_region_end(
            offset,
            size,
            std::mem::size_of::<f64>(),
            "linalg matrix conversion",
        )?;
        let buffer = a.read_buffer();
        if end <= buffer.len() {
            if let Ok(src) = bytemuck::try_cast_slice::<u8, f64>(&buffer[offset..end]) {
                let mut data = try_f64_buffer(size, "linalg matrix conversion")?;
                data.copy_from_slice(src);
                return Ok(data);
            }
        }
    }

    let mut data = try_f64_buffer(size, "linalg matrix conversion")?;
    data.clear();
    for i in 0..m {
        for j in 0..n {
            data.push(a.item(&[i, j])?);
        }
    }
    Ok(data)
}

#[cfg(all(
    not(feature = "mkl"),
    not(feature = "openblas"),
    feature = "faer-backend"
))]
fn to_row_major_f64_vec_1d(a: &NdArray) -> NdarxResult<Vec<f64>> {
    let n = a.shape()[0];
    if a.dtype() == DType::Float64 && a.is_c_contiguous() {
        let offset = a.offset();
        let end = checked_region_end(
            offset,
            n,
            std::mem::size_of::<f64>(),
            "linalg vector conversion",
        )?;
        let buffer = a.read_buffer();
        if end <= buffer.len() {
            if let Ok(src) = bytemuck::try_cast_slice::<u8, f64>(&buffer[offset..end]) {
                let mut data = try_f64_buffer(n, "linalg vector conversion")?;
                data.copy_from_slice(src);
                return Ok(data);
            }
        }
    }

    let mut data = try_f64_buffer(n, "linalg vector conversion")?;
    data.clear();
    for i in 0..n {
        data.push(a.item(&[i])?);
    }
    Ok(data)
}

fn to_nalgebra_dmatrix(a: &NdArray) -> NdarxResult<nalgebra::DMatrix<f64>> {
    let (m, n) = (a.shape()[0], a.shape()[1]);

    if a.dtype() == DType::Float64 && a.is_c_contiguous() {
        let size = checked_shape_size(&[m, n], "nalgebra matrix conversion")?;
        let offset = a.offset();
        let end = checked_region_end(
            offset,
            size,
            std::mem::size_of::<f64>(),
            "nalgebra matrix conversion",
        )?;
        let buffer = a.read_buffer();
        if end <= buffer.len() {
            if let Ok(src_row_major) = bytemuck::try_cast_slice::<u8, f64>(&buffer[offset..end]) {
                let mut data = try_f64_buffer(size, "nalgebra matrix conversion")?;
                #[cfg(feature = "parallel")]
                {
                    if size >= PARALLEL_LINALG_CONVERT_MIN_ELEMS {
                        use rayon::prelude::*;
                        data.par_chunks_mut(m).enumerate().for_each(|(j, col)| {
                            for i in 0..m {
                                col[i] = src_row_major[i * n + j];
                            }
                        });
                    } else {
                        for j in 0..n {
                            let col = &mut data[j * m..(j + 1) * m];
                            for i in 0..m {
                                col[i] = src_row_major[i * n + j];
                            }
                        }
                    }
                }
                #[cfg(not(feature = "parallel"))]
                {
                    for j in 0..n {
                        let col = &mut data[j * m..(j + 1) * m];
                        for i in 0..m {
                            col[i] = src_row_major[i * n + j];
                        }
                    }
                }
                return Ok(nalgebra::DMatrix::from_vec(m, n, data));
            }
        }
    }

    let size = checked_shape_size(&[m, n], "nalgebra matrix conversion")?;
    let mut data = try_f64_buffer(size, "nalgebra matrix conversion")?;
    data.clear();
    // nalgebra uses column-major storage
    for j in 0..n {
        for i in 0..m {
            data.push(a.item(&[i, j])?);
        }
    }
    Ok(nalgebra::DMatrix::from_vec(m, n, data))
}

fn to_nalgebra_dvector(a: &NdArray) -> NdarxResult<nalgebra::DVector<f64>> {
    let n = a.shape()[0];

    if a.dtype() == DType::Float64 && a.is_c_contiguous() {
        let offset = a.offset();
        let end = checked_region_end(
            offset,
            n,
            std::mem::size_of::<f64>(),
            "nalgebra vector conversion",
        )?;
        let buffer = a.read_buffer();
        if end <= buffer.len() {
            if let Ok(src) = bytemuck::try_cast_slice::<u8, f64>(&buffer[offset..end]) {
                let mut data = try_f64_buffer(n, "nalgebra vector conversion")?;
                data.copy_from_slice(src);
                return Ok(nalgebra::DVector::from_vec(data));
            }
        }
    }

    let mut data = try_f64_buffer(n, "nalgebra vector conversion")?;
    data.clear();
    for i in 0..n {
        data.push(a.item(&[i])?);
    }
    Ok(nalgebra::DVector::from_vec(data))
}

fn from_nalgebra_dmatrix(mat: &nalgebra::DMatrix<f64>) -> NdarxResult<NdArray> {
    let (m, n) = mat.shape();
    let size = checked_shape_size(&[m, n], "nalgebra output conversion")?;
    let mut data = try_f64_buffer(size, "nalgebra output conversion")?;
    let src_col_major = mat.as_slice();

    #[cfg(feature = "parallel")]
    {
        if size >= PARALLEL_LINALG_CONVERT_MIN_ELEMS {
            use rayon::prelude::*;
            data.par_chunks_mut(n).enumerate().for_each(|(i, row)| {
                for j in 0..n {
                    row[j] = src_col_major[j * m + i];
                }
            });
        } else {
            for i in 0..m {
                let row = &mut data[i * n..(i + 1) * n];
                for j in 0..n {
                    row[j] = src_col_major[j * m + i];
                }
            }
        }
    }
    #[cfg(not(feature = "parallel"))]
    {
        for i in 0..m {
            let row = &mut data[i * n..(i + 1) * n];
            for j in 0..n {
                row[j] = src_col_major[j * m + i];
            }
        }
    }

    NdArray::from_f64_vec(&data, &[m, n], DType::Float64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(feature = "mkl")]
    #[test]
    fn test_configured_decomposition_backend_mkl() {
        assert_eq!(configured_decomposition_backend(), "mkl");
    }

    #[cfg(all(not(feature = "mkl"), feature = "openblas"))]
    #[test]
    fn test_configured_decomposition_backend_openblas() {
        assert_eq!(configured_decomposition_backend(), "openblas");
    }

    #[cfg(all(
        not(feature = "mkl"),
        not(feature = "openblas"),
        feature = "faer-backend"
    ))]
    #[test]
    fn test_configured_decomposition_backend_faer() {
        assert_eq!(configured_decomposition_backend(), "faer");
    }

    #[cfg(all(
        not(feature = "mkl"),
        not(feature = "openblas"),
        not(feature = "faer-backend")
    ))]
    #[test]
    fn test_configured_decomposition_backend_nalgebra() {
        assert_eq!(configured_decomposition_backend(), "nalgebra");
    }

    #[test]
    fn test_solve_simple() {
        // 2x + y = 5, x + 3y = 7 → x=1.6, y=1.8
        let a = NdArray::from_f64_vec(&[2.0, 1.0, 1.0, 3.0], &[2, 2], DType::Float64).unwrap();
        let b = NdArray::from_f64_vec(&[5.0, 7.0], &[2], DType::Float64).unwrap();
        let x = solve(&a, &b).unwrap();
        assert_eq!(x.shape(), &[2]);
        assert!((x.item(&[0]).unwrap() - 1.6).abs() < 1e-10);
        assert!((x.item(&[1]).unwrap() - 1.8).abs() < 1e-10);
    }

    #[test]
    fn test_solve_rejects_singular_matrix_for_both_rhs_ranks() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 2.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let vector = NdArray::from_f64_vec(&[3.0, 6.0], &[2], DType::Float64).unwrap();
        let matrix = NdArray::from_f64_vec(&[3.0, 6.0], &[2, 1], DType::Float64).unwrap();
        for rhs in [&vector, &matrix] {
            assert!(
                matches!(solve(&a, rhs), Err(NdarxError::ValueError(message))
                if message == "singular matrix in solve")
            );
        }
    }

    #[test]
    fn test_inv() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let ai = inv(&a).unwrap();
        assert_eq!(ai.shape(), &[2, 2]);
        assert!((ai.item(&[0, 0]).unwrap() - (-2.0)).abs() < 1e-10);
        assert!((ai.item(&[0, 1]).unwrap() - 1.0).abs() < 1e-10);
    }

    #[test]
    fn test_det() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let d = det(&a).unwrap();
        assert!((d - (-2.0)).abs() < 1e-10);
    }

    #[test]
    fn test_norm_vector() {
        let v = NdArray::from_f64_vec(&[3.0, 4.0], &[2], DType::Float64).unwrap();
        assert!((norm(&v, None).unwrap() - 5.0).abs() < 1e-10);
        assert!((norm(&v, Some("1")).unwrap() - 7.0).abs() < 1e-10);
        assert!((norm(&v, Some("inf")).unwrap() - 4.0).abs() < 1e-10);
    }

    #[test]
    fn test_svd() {
        let a = NdArray::from_f64_vec(&[1.0, 0.0, 0.0, 0.0, 0.0, 1.0], &[2, 3], DType::Float64)
            .unwrap();
        let (u, s, vh) = svd(&a).unwrap();
        assert_eq!(u.shape(), &[2, 2]);
        assert_eq!(s.shape(), &[2]);
        assert_eq!(vh.shape()[1], 3); // vh has n columns
        assert!((s.item(&[0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((s.item(&[1]).unwrap() - 1.0).abs() < 1e-10);
    }

    #[test]
    fn test_qr() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let (q, r) = qr(&a).unwrap();
        assert_eq!(q.shape(), &[2, 2]);
        assert_eq!(r.shape(), &[2, 2]);
    }

    #[test]
    fn test_cholesky() {
        // Symmetric positive-definite
        let a = NdArray::from_f64_vec(&[4.0, 2.0, 2.0, 3.0], &[2, 2], DType::Float64).unwrap();
        let l = cholesky(&a).unwrap();
        assert_eq!(l.shape(), &[2, 2]);
        assert!((l.item(&[0, 0]).unwrap() - 2.0).abs() < 1e-10);
        assert!((l.item(&[0, 1]).unwrap()).abs() < 1e-10); // lower triangular
    }

    #[test]
    fn test_lstsq() {
        // Overdetermined system: y = 2x + 1, points: (0,1), (1,3), (2,5)
        let a = NdArray::from_f64_vec(&[0.0, 1.0, 1.0, 1.0, 2.0, 1.0], &[3, 2], DType::Float64)
            .unwrap();
        let b = NdArray::from_f64_vec(&[1.0, 3.0, 5.0], &[3], DType::Float64).unwrap();
        let x = lstsq(&a, &b).unwrap();
        assert_eq!(x.shape(), &[2]);
        assert!((x.item(&[0]).unwrap() - 2.0).abs() < 1e-10);
        assert!((x.item(&[1]).unwrap() - 1.0).abs() < 1e-10);
    }

    #[test]
    fn test_pinv() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let pi = pinv(&a).unwrap();
        assert_eq!(pi.shape(), &[2, 2]);
        // pinv should be approximately inv for invertible matrices
        assert!((pi.item(&[0, 0]).unwrap() - (-2.0)).abs() < 1e-8);
    }

    #[test]
    fn test_matrix_rank() {
        let a = NdArray::from_f64_vec(
            &[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0],
            &[3, 3],
            DType::Float64,
        )
        .unwrap();
        assert_eq!(matrix_rank(&a, None).unwrap(), 2);
    }

    #[test]
    fn test_eigvals_complex_rotation_matrix() {
        let a = NdArray::from_f64_vec(&[0.0, -1.0, 1.0, 0.0], &[2, 2], DType::Float64).unwrap();
        let (re, im) = eigvals_complex(&a).unwrap();
        assert_eq!(re.shape(), &[2]);
        assert_eq!(im.shape(), &[2]);

        let mut pairs = [
            (re.item(&[0]).unwrap(), im.item(&[0]).unwrap()),
            (re.item(&[1]).unwrap(), im.item(&[1]).unwrap()),
        ];
        pairs.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap());

        assert!(pairs[0].0.abs() < 1e-10);
        assert!((pairs[0].1 + 1.0).abs() < 1e-10);
        assert!(pairs[1].0.abs() < 1e-10);
        assert!((pairs[1].1 - 1.0).abs() < 1e-10);
    }

    #[test]
    fn test_eigvals_complex_empty_matrix() {
        let a = NdArray::from_f64_vec(&[], &[0, 0], DType::Float64).unwrap();
        let (re, im) = eigvals_complex(&a).unwrap();
        assert_eq!(re.shape(), &[0]);
        assert_eq!(im.shape(), &[0]);
    }
}
