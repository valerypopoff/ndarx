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
#[cfg(all(
    feature = "faer-backend",
    not(any(feature = "mkl", feature = "openblas"))
))]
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

/// Report the actual solve/inverse backend. The legacy mkl selector and
/// OpenBLAS GEMM builds use the same nalgebra path as scalar builds.
pub fn configured_decomposition_backend() -> &'static str {
    if cfg!(all(
        not(feature = "mkl"),
        not(feature = "openblas"),
        feature = "faer-backend"
    )) {
        "faer"
    } else {
        "nalgebra"
    }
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

    if !matches!(b.ndim(), 1 | 2) || b.shape()[0] != n {
        return Err(NdarxError::ValueError(format!(
            "solve requires a vector or matrix with {n} rows"
        )));
    }
    if b.size() == 0 {
        return NdArray::try_zeros(b.shape(), DType::Float64);
    }
    solve_backend(a, b, n, b.shape().get(1).copied().unwrap_or(1))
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

// Work on the decomposition buffers only. Extreme rows can overflow during
// elimination or require an infinite pivot reciprocal even for a small solution.
fn prepare_solve<const ROW_MAJOR: bool>(
    a: &mut [f64],
    b: &mut [f64],
    n: usize,
    k: usize,
) -> NdarxResult<()> {
    let mut extreme = false;
    for &v in a.iter() {
        if !v.is_finite() {
            return Err(NdarxError::ValueError(
                "solve requires finite inputs".into(),
            ));
        }
        extreme |= v.abs() > 1e140 || (v != 0.0 && v.abs() < 1e-140);
    }
    if !b.iter().all(|v| v.is_finite()) {
        return Err(NdarxError::ValueError(
            "solve requires finite inputs".into(),
        ));
    }
    if extreme {
        for row in 0..n {
            let index = |col, width| {
                if ROW_MAJOR {
                    row * width + col
                } else {
                    col * n + row
                }
            };
            let peak = (0..n).map(|col| a[index(col, n)].abs()).fold(0.0, f64::max);
            if peak == 0.0 || (1e-140..=1e140).contains(&peak) {
                continue;
            }
            let factor = 2.0_f64.powi((-(peak.log2().floor() as i32)).clamp(-1022, 1022));
            for (data, width) in [(&mut *a, n), (&mut *b, k)] {
                for col in 0..width {
                    let v = &mut data[index(col, width)];
                    let scaled = *v * factor;
                    if !scaled.is_finite() || (scaled == 0.0 && *v != 0.0) {
                        return Err(NdarxError::ValueError(
                            "solve requires representable scaled inputs".into(),
                        ));
                    }
                    *v = scaled;
                }
            }
        }
    }
    Ok(())
}

fn check_solution(data: &[f64]) -> NdarxResult<()> {
    if data.iter().all(|v| v.is_finite()) {
        Ok(())
    } else {
        Err(NdarxError::ValueError(
            "solve requires a finite solution".into(),
        ))
    }
}

#[cfg(all(
    not(feature = "mkl"),
    not(feature = "openblas"),
    feature = "faer-backend"
))]
fn solve_backend(a: &NdArray, b: &NdArray, n: usize, k: usize) -> NdarxResult<NdArray> {
    let mut matrix = to_row_major_f64_vec_2d(a)?;
    let mut rhs = if b.ndim() == 1 {
        to_row_major_f64_vec_1d(b)?
    } else {
        to_row_major_f64_vec_2d(b)?
    };
    prepare_solve::<true>(&mut matrix, &mut rhs, n, k)?;
    let decomp = faer::mat::from_row_major_slice(&matrix, n, n).partial_piv_lu();
    let upper = decomp.compute_u();
    if (0..n).any(|i| upper[(i, i)] == 0.0) {
        return Err(NdarxError::ValueError("singular matrix in solve".into()));
    }
    decomp.solve_in_place(faer::mat::from_row_major_slice_mut(&mut rhs, n, k));
    check_solution(&rhs)?;
    NdArray::from_f64_vec(&rhs, b.shape(), DType::Float64)
}

#[cfg(any(feature = "mkl", feature = "openblas", not(feature = "faer-backend")))]
fn solve_backend(a: &NdArray, b: &NdArray, n: usize, k: usize) -> NdarxResult<NdArray> {
    let mut matrix = to_nalgebra_dmatrix(a)?;
    let mut rhs = if b.ndim() == 1 {
        to_nalgebra_dvector(b)?.reshape_generic(nalgebra::Dyn(n), nalgebra::Dyn(1))
    } else {
        to_nalgebra_dmatrix(b)?
    };
    prepare_solve::<false>(matrix.as_mut_slice(), rhs.as_mut_slice(), n, k)?;
    if !matrix.lu().solve_mut(&mut rhs) {
        return Err(NdarxError::ValueError("singular matrix in solve".into()));
    }
    check_solution(rhs.as_slice())?;
    if b.ndim() == 1 {
        NdArray::from_f64_vec(rhs.as_slice(), b.shape(), DType::Float64)
    } else {
        from_nalgebra_dmatrix(&rhs)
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
/// Returns (u, s, vh) where a в‰€ u @ diag(s) @ vh.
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

    // Keep the longer axis contiguous in the solver. For wide inputs
    // C-order A already has the column-major layout of A^T.
    let k = m.min(n);
    let mut matrix = if m > n {
        to_nalgebra_dmatrix(a)?
    } else {
        nalgebra::DMatrix::from_vec(n, m, a.to_f64_vec()?)
    };
    // Absolute finite float bits are monotone. NaNs sort above infinity.
    let peak = f64::from_bits(matrix.iter().map(|x| x.abs().to_bits()).max().unwrap_or(0));
    if !peak.is_finite() {
        return Err(NdarxError::ValueError("svd requires finite entries".into()));
    }
    if peak == 0.0 {
        let identity = |rows: usize, cols: usize| {
            let mut data = try_f64_buffer(rows * cols, "svd zero basis")?;
            for j in 0..k {
                data[j * cols + j] = 1.0;
            }
            NdArray::try_from_f64_contiguous_output(data, vec![rows, cols])
        };
        drop(matrix);
        return Ok((
            identity(m, k)?,
            NdArray::try_zeros(&[k], DType::Float64)?,
            identity(k, n)?,
        ));
    }
    // Keep the solver's normalization and final singular values in range.
    let mut units = 1.0;
    if !(1e-140..=1e140).contains(&peak) {
        units = 2.0_f64.powi((peak.log2().floor() as i32).clamp(-1022, 1023));
        for x in matrix.iter_mut() {
            let scaled = *x / units;
            if *x != 0.0 && scaled == 0.0 {
                return Err(NdarxError::ValueError(
                    "svd requires representable scaled entries".into(),
                ));
            }
            *x = scaled;
        }
    }
    // Reduce tall problems to k by k. Delay forming thin Q until the
    // small decomposition has passed the conditioning check.
    let qr = if matrix.nrows() / k >= 4 {
        let qr = matrix.qr();
        matrix = qr.r();
        Some(qr)
    } else {
        None
    };
    let Some(result) = bidiagonal_svd(matrix, true) else {
        drop(qr);
        return jacobi_svd(a, units);
    };
    let (Some(left), Some(right)) = (result.u, result.v_t) else {
        return Err(NdarxError::InternalError("svd missing factors".into()));
    };
    let mut singular: Vec<f64> = result.singular_values.data.into();
    for x in &mut singular {
        *x = x.abs() * units;
        if !x.is_finite() {
            return Err(NdarxError::ValueError("svd singular value overflow".into()));
        }
    }
    let left = match qr {
        Some(qr) => {
            let q = qr.q();
            drop(qr);
            q * left
        }
        None => left,
    };
    let (u, vh) = if m > n {
        (left.transpose(), right.transpose())
    } else {
        (right, left)
    };
    let u = NdArray::try_from_f64_contiguous_output(u.data.into(), vec![m, k])?;
    let s = NdArray::try_from_f64_contiguous_output(singular, vec![k])?;
    let vh = NdArray::try_from_f64_contiguous_output(vh.data.into(), vec![k, n])?;
    Ok((u, s, vh))
}

// One-sided Jacobi on the taller orientation. Each consecutive block
// is a column, so a sweep needs no scratch matrix or normal equations.
fn jacobi_svd(a: &NdArray, units: f64) -> NdarxResult<(NdArray, NdArray, NdArray)> {
    let (m, n) = (a.shape()[0], a.shape()[1]);
    let (rows, k) = (m.max(n), m.min(n));
    let mut b: Vec<f64> = if m > n {
        to_nalgebra_dmatrix(a)?.data.into()
    } else {
        a.to_f64_vec()?
    };
    for x in &mut b {
        *x /= units;
    }
    let JacobiColumns { b, v, mut norms } = jacobi_columns(b, rows, k, true, true)?;
    for value in &mut norms {
        *value *= units;
        if !value.is_finite() {
            return Err(NdarxError::ValueError("svd singular value overflow".into()));
        }
    }
    let array = NdArray::try_from_f64_contiguous_output;
    let s = array(norms, vec![k])?;
    if m > n {
        let u = nalgebra::DMatrix::from_vec(rows, k, b).transpose();
        Ok((array(u.data.into(), vec![m, k])?, s, array(v, vec![k, n])?))
    } else {
        let u = nalgebra::DMatrix::from_vec(k, k, v).transpose();
        Ok((array(u.data.into(), vec![m, k])?, s, array(b, vec![k, n])?))
    }
}

struct JacobiColumns {
    b: Vec<f64>,
    v: Vec<f64>,
    norms: Vec<f64>,
}

fn jacobi_columns(
    mut b: Vec<f64>,
    rows: usize,
    k: usize,
    vectors: bool,
    complete: bool,
) -> NdarxResult<JacobiColumns> {
    let mut v = Vec::new();
    if vectors {
        v = try_f64_buffer(k * k, "svd rotations")?;
        for j in 0..k {
            v[j * k + j] = 1.0;
        }
    }
    let mut norms = try_f64_buffer(k, "svd column lengths")?;
    let norm = |x: &[f64]| {
        let peak = x.iter().fold(0.0_f64, |p, a| p.max(a.abs()));
        if peak == 0.0 {
            return 0.0;
        }
        peak * x.iter().map(|a| (a / peak).powi(2)).sum::<f64>().sqrt()
    };
    for (s, col) in norms.iter_mut().zip(b.chunks_exact(rows)) {
        *s = norm(col);
    }
    let mut converged = false;
    for _ in 0..64 {
        let mut changed = false;
        for j in 1..k {
            for i in 0..j {
                let (x, y) = (norms[i], norms[j]);
                if x == 0.0 || y == 0.0 {
                    continue;
                }
                let (head, tail) = b.split_at_mut(j * rows);
                let l = &mut head[i * rows..(i + 1) * rows];
                let r = &mut tail[..rows];
                let mut corr = 0.0;
                let mut error = 0.0;
                for (&p, &q) in l.iter().zip(r.iter()) {
                    compensated_add(&mut corr, &mut error, (p / x) * (q / y));
                }
                if corr.abs() <= 16.0 * f64::EPSILON {
                    continue;
                }
                let ratio = x.min(y) / x.max(y);
                let delta = (1.0 - ratio * ratio).copysign(y - x);
                let cross = 2.0 * ratio * corr;
                let t = cross / (delta + delta.hypot(cross).copysign(delta));
                let c = 1.0 / (1.0 + t * t).sqrt();
                let s = t * c;
                let rotate = |a: &mut [f64], b: &mut [f64]| {
                    for (p, q) in a.iter_mut().zip(b) {
                        (*p, *q) = (c * *p - s * *q, s * *p + c * *q);
                    }
                };
                rotate(l, r);
                if vectors {
                    let (head, tail) = v.split_at_mut(j * k);
                    rotate(&mut head[i * k..(i + 1) * k], &mut tail[..k]);
                }
                // A parallel pair can cancel to a rounding residue that
                // stays parallel forever. Deflate only below the squared
                // roundoff scale of this pair, never an untouched column.
                let floor = x.max(y) * f64::EPSILON.powi(2);
                let updated = |col: &[f64]| {
                    let z = norm(col);
                    if z <= floor {
                        0.0
                    } else {
                        z
                    }
                };
                norms[i] = updated(l);
                norms[j] = updated(r);
                changed = true;
            }
        }
        if !changed {
            converged = true;
            break;
        }
    }
    if !converged {
        return Err(NdarxError::ValueError("svd failed to converge".into()));
    }
    if !vectors {
        norms.sort_unstable_by(|a, b| b.total_cmp(a));
        return Ok(JacobiColumns { b, v, norms });
    }
    let mut next_axis = 0;
    for i in 0..k {
        let mut best = i;
        for j in i + 1..k {
            if norms[j] > norms[best] {
                best = j;
            }
        }
        if best != i {
            norms.swap(i, best);
            for (data, len) in [(&mut b, rows), (&mut v, k)] {
                let (head, tail) = data.split_at_mut(best * len);
                head[i * len..(i + 1) * len].swap_with_slice(&mut tail[..len]);
            }
        }
        let (basis, tail) = b.split_at_mut(i * rows);
        let col = &mut tail[..rows];
        let mut length = norms[i];
        // Complete a zero singular subspace with reorthogonalized axes.
        if length == 0.0 {
            // Solvers discard zero modes, so only public SVD needs a basis here.
            if !complete {
                col.fill(0.0);
                continue;
            }
            while length < f64::EPSILON.sqrt() && next_axis < rows {
                col.fill(0.0);
                col[next_axis] = 1.0;
                next_axis += 1;
                for _ in 0..2 {
                    for prev in basis.chunks_exact(rows) {
                        let dot = prev.iter().zip(col.iter()).map(|(x, y)| x * y).sum::<f64>();
                        for (x, y) in col.iter_mut().zip(prev) {
                            *x -= dot * y;
                        }
                    }
                }
                length = norm(col);
            }
            if length == 0.0 {
                return Err(NdarxError::ValueError("svd incomplete basis".into()));
            }
        }
        for x in col {
            *x /= length;
        }
    }
    Ok(JacobiColumns { b, v, norms })
}

type Factors = nalgebra::linalg::SVD<f64, nalgebra::Dyn, nalgebra::Dyn>;

// Near a null space, bidiagonal deflation can lose even leading vectors.
// Discard suspect factors before allocating the replacement workspace.
fn bidiagonal_svd(matrix: nalgebra::DMatrix<f64>, vectors: bool) -> Option<Factors> {
    let k = matrix.nrows().min(matrix.ncols());
    let result = matrix.try_svd(vectors, vectors, 5.0 * f64::EPSILON, 100 * k)?;
    let s = &result.singular_values;
    (s[0] == 0.0 || s[k - 1] > s[0] * 1e-5).then_some(result)
}

fn solver_svd(
    matrix: nalgebra::DMatrix<f64>,
    vectors: bool,
    reload: impl FnOnce() -> NdarxResult<nalgebra::DMatrix<f64>>,
) -> NdarxResult<Factors> {
    if let Some(factors) = bidiagonal_svd(matrix, vectors) {
        return Ok(factors);
    }
    let matrix = reload()?;
    let (m, n) = matrix.shape();
    let (rows, k) = (m.max(n), m.min(n));
    let tall = if m >= n { matrix } else { matrix.transpose() };
    let JacobiColumns { b, v, norms } = jacobi_columns(tall.data.into(), rows, k, vectors, false)?;
    let (u, v_t) = if vectors {
        let left = nalgebra::DMatrix::from_vec(rows, k, b);
        let right = nalgebra::DMatrix::from_vec(k, k, v);
        if m >= n {
            (Some(left), Some(right.transpose()))
        } else {
            (Some(right), Some(left.transpose()))
        }
    } else {
        (None, None)
    };
    Ok(Factors {
        u,
        v_t,
        singular_values: nalgebra::DVector::from_vec(norms),
    })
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

    // Positive column scaling preserves the Householder directions. A
    // single matrix scale could erase an independent small feature.
    let mut mat = to_nalgebra_dmatrix(a)?;
    let mut units = try_f64_buffer(n, "qr column scales")?;
    for (col, unit) in mat.as_mut_slice().chunks_exact_mut(m).zip(&mut units) {
        let peak = finite_peak(col, "qr")?;
        *unit = 1.0;
        if peak != 0.0 && !(1e-140..=1e140).contains(&peak) {
            *unit = 2.0_f64.powi((peak.log2().floor() as i32).clamp(-1022, 1023));
            for x in col {
                let scaled = *x / *unit;
                if *x != 0.0 && scaled == 0.0 {
                    return Err(NdarxError::ValueError(
                        "qr requires representable scaled entries".into(),
                    ));
                }
                *x = scaled;
            }
        }
    }
    let (q, mut r) = mat.qr().unpack();
    let k = m.min(n);
    for (col, unit) in r.as_mut_slice().chunks_exact_mut(k).zip(units) {
        for x in col {
            *x *= unit;
            if !x.is_finite() {
                return Err(NdarxError::ValueError("qr factor overflow".into()));
            }
        }
    }
    // Transfer each transposed buffer directly to its row-major owner.
    let pack = |matrix: nalgebra::DMatrix<f64>| {
        let (rows, cols) = matrix.shape();
        NdArray::try_from_f64_contiguous_output(matrix.transpose().data.into(), vec![rows, cols])
    };
    Ok((pack(q)?, pack(r)?))
}

/// Sample covariance of columns, with observations stored in rows.
pub fn cov(a: &NdArray) -> NdarxResult<NdArray> {
    column_moments(a, false)
}

/// Pearson correlation between columns. A constant column has no defined correlation.
pub fn corrcoef(a: &NdArray) -> NdarxResult<NdArray> {
    column_moments(a, true)
}

fn column_moments(a: &NdArray, correlation: bool) -> NdarxResult<NdArray> {
    let name = if correlation { "corrcoef" } else { "cov" };
    validate_2d(a, name)?;
    let (n, p) = (a.shape()[0], a.shape()[1]);
    if n < 2 || p == 0 || a.dtype() != DType::Float64 || !a.is_c_contiguous() {
        return Err(NdarxError::ValueError(format!(
            "{name} requires a contiguous Float64 matrix with at least two rows and one column"
        )));
    }
    let size = checked_shape_size(&[p, p], "cov output")?;
    checked_nbytes(&[p, p], 8, "cov output")?;
    let buffer = a.read_buffer();
    let Some(values) = crate::codec::try_as_f64(&buffer, a.offset(), a.size()) else {
        drop(buffer);
        return column_moments_rows(&a.to_f64_vec()?, n, p, size, correlation);
    };
    column_moments_rows(values, n, p, size, correlation)
}

#[inline]
fn compensated_add(sum: &mut f64, error: &mut f64, value: f64) {
    let y = value - *error;
    let t = *sum + y;
    *error = (t - *sum) - y;
    *sum = t;
}

#[inline(always)]
fn accumulate_moments(
    width: usize,
    (values, mean, scale): (&[f64], &[f64], &[f64]),
    (out, centered, error): (&mut [f64], &mut [f64], &mut [f64]),
) {
    let out = &mut out[..width * width];
    let centered = &mut centered[..width];
    let error = &mut error[..width];
    let scale = &scale[..width];
    let mean = &mean[..width];
    let origin = &values[..width];
    // The unused upper triangle stores the lower triangle's roundoff.
    for row in values.chunks_exact(width) {
        for i in 0..width {
            let x = row[i] * scale[i] - origin[i] * scale[i] - mean[i];
            centered[i] = x;
            let (upper, lower) = out.split_at_mut(i * width);
            for j in 0..i {
                compensated_add(&mut lower[j], &mut upper[j * width + i], x * centered[j]);
            }
            compensated_add(&mut lower[i], &mut error[i], x * x);
        }
    }
}

fn column_moments_rows(
    values: &[f64],
    n: usize,
    p: usize,
    size: usize,
    correlation: bool,
) -> NdarxResult<NdArray> {
    let mut scale = try_f64_buffer(p, "cov scales")?;
    scale.fill(0.0);
    for row in values.chunks_exact(p) {
        for (peak, &x) in scale.iter_mut().zip(row) {
            if !x.is_finite() {
                return Err(NdarxError::ValueError(
                    if correlation {
                        "corrcoef requires finite observations"
                    } else {
                        "cov requires finite observations"
                    }
                    .into(),
                ));
            }
            *peak = peak.max(x.abs());
        }
    }
    // Neighboring readings can differ by only one ulp. Keep even their
    // squared deviations out of the subnormal range when normalizing.
    for peak in &mut scale {
        *peak = if *peak == 0.0 || (1e-120..=1e140).contains(peak) {
            1.0
        } else {
            2.0_f64.powi((-(peak.log2().floor() as i32)).clamp(-1022, 1022))
        };
    }
    // Keep the mean relative to the first row. Adding the baseline back
    // would round away small differences on high-offset sensors.
    let mut mean = try_f64_buffer(p, "cov mean")?;
    let mut error = try_f64_buffer(p, "cov correction")?;
    mean.fill(0.0);
    error.fill(0.0);
    let delta = |row: &[f64], j: usize| row[j] * scale[j] - values[j] * scale[j];
    for row in values.chunks_exact(p).skip(1) {
        for j in 0..p {
            compensated_add(&mut mean[j], &mut error[j], delta(row, j));
        }
    }
    for x in &mut mean {
        *x /= n as f64;
    }
    let mut centered = try_f64_buffer(p, "cov row")?;
    let mut out = try_f64_buffer(size, "cov output")?;
    out.fill(0.0);
    error.fill(0.0);
    // Keep the input and scratch extents explicit to eliminate bounds checks
    // for short rows. The dynamic path uses the same accumulation order.
    let inputs = (values, mean.as_slice(), scale.as_slice());
    let work = (
        out.as_mut_slice(),
        centered.as_mut_slice(),
        error.as_mut_slice(),
    );
    match p {
        2 => accumulate_moments(2, inputs, work),
        3 => accumulate_moments(3, inputs, work),
        4 => accumulate_moments(4, inputs, work),
        5 => accumulate_moments(5, inputs, work),
        _ => accumulate_moments(p, inputs, work),
    }
    if correlation {
        // Normalize in scaled coordinates. Undoing the powers of two first
        // could overflow or erase a variance even when r is well defined.
        for i in 0..p {
            centered[i] = out[i * p + i].sqrt();
        }
        for i in 0..p {
            for j in 0..=i {
                let (x, y) = (centered[i], centered[j]);
                let r = if x == 0.0 || y == 0.0 {
                    f64::NAN
                } else if i == j {
                    1.0
                } else {
                    (out[i * p + j] / x.min(y) / x.max(y)).clamp(-1.0, 1.0)
                };
                out[i * p + j] = r;
                out[j * p + i] = r;
            }
        }
        return NdArray::try_from_f64_contiguous_output(out, vec![p, p]);
    }
    for i in 0..p {
        for j in 0..=i {
            let v = out[i * p + j] / (n - 1) as f64 / scale[i] / scale[j];
            if !v.is_finite() {
                return Err(NdarxError::ValueError("cov result overflow".into()));
            }
            out[i * p + j] = v;
            out[j * p + i] = v;
        }
    }
    NdArray::try_from_f64_contiguous_output(out, vec![p, p])
}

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
    if !mat.iter().all(|v| v.is_finite()) {
        return Err(NdarxError::ValueError(
            "cholesky requires finite inputs".into(),
        ));
    }
    match mat.cholesky() {
        Some(decomp) => {
            let l = decomp.unpack();
            if !l.iter().all(|v| v.is_finite()) {
                return Err(NdarxError::ValueError(
                    "cholesky requires a finite factor".into(),
                ));
            }
            from_nalgebra_dmatrix(&l)
        }
        None => Err(NdarxError::ValueError(
            "matrix is not positive definite".to_string(),
        )),
    }
}

/// Least-squares solution to Ax = b.
///
/// Minimizes ||Ax - b||^2. Works for over- and under-determined systems.
pub fn lstsq(a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    lstsq_impl(a, b, None)
}

/// The adapter supplies private storage for rank, cutoff, condition number
/// and the descending spectrum. No second factorization or full-size copy.
pub fn lstsq_diagnostics(a: &NdArray, b: &NdArray, report: &mut [f64]) -> NdarxResult<NdArray> {
    lstsq_impl(a, b, Some(report))
}

fn lstsq_impl(a: &NdArray, b: &NdArray, report: Option<&mut [f64]>) -> NdarxResult<NdArray> {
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

    let k = rhs_columns.unwrap_or(1);
    checked_nbytes(&[n, k], 8, "lstsq coefficients")?;
    if let Some(out) = report.as_ref() {
        if out.len() != 3 + m.min(n) {
            return Err(NdarxError::ValueError(
                "lstsq: invalid diagnostic buffer".into(),
            ));
        }
    }
    if a.size() == 0 || (k == 0 && report.is_none()) {
        if let Some(out) = report {
            out.copy_from_slice(&[0., 0., f64::INFINITY]);
        }
        return match rhs_columns {
            None => NdArray::try_zeros(&[n], DType::Float64),
            Some(columns) => NdArray::try_zeros(&[n, columns], DType::Float64),
        };
    }

    let mut design = to_nalgebra_dmatrix(a)?;
    let mut rhs = match rhs_columns {
        None => to_nalgebra_dvector(b)?.reshape_generic(nalgebra::Dyn(m), nalgebra::Dyn(1)),
        Some(_) => to_nalgebra_dmatrix(b)?,
    };
    let design_scale = solver_scale(design.as_mut_slice(), "lstsq")?;
    let mut rhs_scales = Vec::new();
    rhs_scales
        .try_reserve_exact(k)
        .map_err(|_| NdarxError::ValueError("lstsq: could not allocate target scales".into()))?;
    for column in rhs.as_mut_slice().chunks_exact_mut(m) {
        rhs_scales.push(solver_scale(column, "lstsq")?);
    }

    // Tall designs need only R and the leading rows of Q^T b. Apply the
    // reflectors in place. The small SVD has the same spectrum as A and
    // still uses the original row count for the numerical rank cutoff.
    let triangular = if m / n >= 4 {
        let qr = design.qr();
        if k != 0 {
            qr.q_tr_mul(&mut rhs);
        }
        let r = qr.r();
        rhs = rhs.rows(0, n).into_owned();
        design = r.clone();
        Some(r)
    } else {
        None
    };

    // On a tall fit, retry only the small R, never the whole design.
    let reload = || {
        let mut original = to_nalgebra_dmatrix(a)?;
        if design_scale != 0 {
            original *= 2.0_f64.powi(design_scale);
        }
        Ok(original)
    };
    let svd = solver_svd(design, true, || match &triangular {
        Some(r) => Ok(r.clone()),
        None => reload(),
    })?;
    let cutoff = (m.max(n) as f64 * f64::EPSILON) * svd.singular_values[0];
    let rank = svd
        .singular_values
        .iter()
        .take_while(|&&s| s > cutoff)
        .count();
    if let Some(out) = report {
        // Compute ratios before restoring units. Even the cutoff can round
        // to zero for subnormal inputs, so report the solver's actual rank.
        let values = svd.singular_values.as_slice();
        let unscale = 2.0_f64.powi(-design_scale);
        out[0] = rank as f64;
        out[1] = cutoff * unscale;
        out[2] = if rank == values.len() {
            values[0] / values[rank - 1]
        } else {
            f64::INFINITY
        };
        for (dst, &value) in out[3..].iter_mut().zip(values) {
            *dst = value * unscale;
            if !dst.is_finite() {
                return Err(NdarxError::ValueError(
                    "lstsq: singular value overflow".into(),
                ));
            }
        }
        if k == 0 {
            return NdArray::try_zeros(&[n, 0], DType::Float64);
        }
    }
    // The small left singular vectors in nalgebra's bidiagonal solve can
    // lose accuracy before division by a small singular value amplifies it.
    // Keep the same SVD cutoff, but use Householder QR for the fit when the
    // retained spectrum spans more than three orders of magnitude.
    let singular = || NdarxError::ValueError("lstsq requires a nonsingular retained basis".into());
    let mut x = if let Some(r) = triangular.as_ref().filter(|_| rank == n) {
        r.solve_upper_triangular(&rhs).ok_or_else(singular)?
    } else if rank > 0 && svd.singular_values[rank - 1] < 1e-3 * svd.singular_values[0] {
        let basis = if rank < n {
            let vt = svd.v_t.as_ref().ok_or_else(|| {
                NdarxError::InternalError("lstsq: missing right singular vectors".into())
            })?;
            Some(vt.rows(0, rank).transpose())
        } else {
            None
        };
        drop(svd);
        let original = match triangular {
            Some(r) => r,
            None => reload()?,
        };
        // Restrict to the retained right singular subspace for minimum norm.
        let reduced = match &basis {
            Some(v) => original * v,
            None => original,
        };
        let qr = reduced.qr();
        qr.q_tr_mul(&mut rhs);
        let weights = qr
            .unpack_r()
            .solve_upper_triangular(&rhs.rows(0, rank))
            .ok_or_else(singular)?;
        match basis {
            Some(v) => v * weights,
            None => weights,
        }
    } else {
        svd.solve(&rhs, cutoff)
            .map_err(|msg| NdarxError::InternalError(msg.into()))?
    };
    for (column, scale) in x.as_mut_slice().chunks_exact_mut(n).zip(rhs_scales) {
        // Split large exponent differences into two representable factors.
        let shift = design_scale - scale;
        let first = shift.clamp(-1022, 1022);
        let factor = 2.0_f64.powi(first);
        let remainder = 2.0_f64.powi(shift - first);
        for value in column {
            *value = (*value * factor) * remainder;
            if !value.is_finite() {
                return Err(NdarxError::ValueError("lstsq: coefficient overflow".into()));
            }
        }
    }
    match rhs_columns {
        None => NdArray::from_f64_vec(x.as_slice(), &[n], DType::Float64),
        Some(_) => from_nalgebra_dmatrix(&x),
    }
}

fn finite_peak(values: &[f64], op: &str) -> NdarxResult<f64> {
    let mut peak = 0.0_f64;
    for &v in values.iter() {
        if !v.is_finite() {
            return Err(NdarxError::ValueError(format!(
                "{op} requires finite inputs"
            )));
        }
        peak = peak.max(v.abs());
    }
    Ok(peak)
}

// Normalize only extreme exponents, before forming singular values or U^T b.
// Scale the design as a whole to preserve its minimum-norm solution.
fn solver_scale(values: &mut [f64], op: &str) -> NdarxResult<i32> {
    let peak = finite_peak(values, op)?;
    if peak == 0.0 || (1e-140..=1e140).contains(&peak) {
        return Ok(0);
    }
    let exponent = (-(peak.log2().floor() as i32)).clamp(-1022, 1022);
    let scale = 2.0_f64.powi(exponent);
    for value in values {
        *value *= scale;
    }
    Ok(exponent)
}

struct ScaledFactors {
    factors: Factors,
    scale: f64,
    q: Option<nalgebra::DMatrix<f64>>,
}

fn scaled_factors(a: &NdArray, op: &str, vectors: bool) -> NdarxResult<ScaledFactors> {
    let (m, n) = (a.shape()[0], a.shape()[1]);
    // For long thin inputs keep all sweeps on the small triangular factor.
    // C-order wide data already stores the columns of the transpose.
    let mut mat = if n / m >= 4 {
        nalgebra::DMatrix::from_vec(n, m, a.to_f64_vec()?)
    } else {
        to_nalgebra_dmatrix(a)?
    };
    let scale = 2.0_f64.powi(solver_scale(mat.as_mut_slice(), op)?);
    if mat.nrows() / mat.ncols() >= 4 {
        let qr = mat.qr();
        let r = qr.r();
        let factors = solver_svd(r.clone(), vectors, || Ok(r))?;
        return Ok(ScaledFactors {
            factors,
            scale,
            q: vectors.then(|| qr.q()),
        });
    }
    let factors = solver_svd(mat, vectors, || {
        let mut original = to_nalgebra_dmatrix(a)?;
        if scale != 1.0 {
            original *= scale;
        }
        Ok(original)
    })?;
    Ok(ScaledFactors {
        factors,
        scale,
        q: None,
    })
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
    let ScaledFactors { factors, scale, .. } = scaled_factors(a, "matrix_rank", false)?;
    let s = &factors.singular_values;
    let threshold = tol.map_or_else(
        || {
            let max_dim = a.shape()[0].max(a.shape()[1]);
            s[0] * (max_dim as f64 * f64::EPSILON)
        },
        |t| t * scale,
    );
    Ok(s.iter().filter(|&&v| v > threshold).count())
}

/// Moore-Penrose pseudoinverse via SVD.
pub fn pinv(a: &NdArray) -> NdarxResult<NdArray> {
    validate_2d(a, "pinv")?;
    if a.size() == 0 {
        return NdArray::try_zeros(&[a.shape()[1], a.shape()[0]], DType::Float64);
    }
    let ScaledFactors {
        mut factors,
        scale,
        q,
    } = scaled_factors(a, "pinv", true)?;
    // On long inputs even exact duplicates can leave QR roundoff above
    // 1e-15. Never invert directions below the default numerical rank.
    let relative = (a.shape()[0].max(a.shape()[1]) as f64 * f64::EPSILON).max(1e-15);
    let cutoff = factors.singular_values[0] * relative;
    for s in factors.singular_values.iter_mut() {
        *s = if *s > cutoff { 1.0 / *s } else { 0.0 };
    }
    // U S+ V^T in column-major order is already the row-major pseudoinverse.
    let mut result = factors
        .recompose()
        .map_err(|e| NdarxError::InternalError(e.into()))?;
    if let Some(q) = q {
        result = q * result;
        if a.shape()[1] > a.shape()[0] {
            result = result.transpose();
        }
    }
    for x in result.iter_mut() {
        *x *= scale;
        if !x.is_finite() {
            return Err(NdarxError::ValueError("pinv: result overflow".into()));
        }
    }
    NdArray::try_from_f64_contiguous_output(result.data.into(), vec![a.shape()[1], a.shape()[0]])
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
        assert_eq!(configured_decomposition_backend(), "nalgebra");
    }

    #[cfg(all(not(feature = "mkl"), feature = "openblas"))]
    #[test]
    fn test_configured_decomposition_backend_openblas() {
        assert_eq!(configured_decomposition_backend(), "nalgebra");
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
    fn solve_extreme_rows() {
        for (entries, targets, expected) in [
            ([1e308, 1e308, 1e308, -1e308], [1e308, 0.0], [0.5, 0.5]),
            ([1e308, 0.0, 0.0, 1e-310], [1e308, 2e-310], [1.0, 2.0]),
        ] {
            let a = NdArray::from_f64_vec(&entries, &[2, 2], DType::Float64).unwrap();
            for shape in [&[2][..], &[2, 1][..]] {
                let b = NdArray::from_f64_vec(&targets, shape, DType::Float64).unwrap();
                assert_eq!(solve(&a, &b).unwrap().to_f64_vec().unwrap(), expected);
            }
        }
    }

    #[test]
    fn correlation_normalizes_before_restoring_extreme_units() {
        let a = NdArray::from_f64_vec(
            &[1e308, -1e-310, 0., 0., -1e308, 1e-310],
            &[3, 2],
            DType::Float64,
        )
        .unwrap();
        assert!(cov(&a).is_err());
        let r = corrcoef(&a).unwrap().to_f64_vec().unwrap();
        assert_eq!(r[0], 1.);
        assert_eq!(r[1], r[2]);
        assert!((r[1] + 1.).abs() <= 2. * f64::EPSILON);
    }

    #[test]
    fn covariance_keeps_sub_ulp_mean_and_symmetry() {
        let base = 1e16;
        let a =
            NdArray::from_f64_vec(&[base, 2., base + 2., -2.], &[2, 2], DType::Float64).unwrap();
        assert_eq!(cov(&a).unwrap().to_f64_vec().unwrap(), [2., -4., -4., 8.]);
    }

    #[test]
    fn test_solve_simple() {
        // 2x + y = 5, x + 3y = 7 в†’ x=1.6, y=1.8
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
    fn svd_and_solvers_reconstruct_dependent_rows_and_columns() {
        for m in 1..=18 {
            for n in 1..=24 {
                for kind in 0..10 {
                    let data: Vec<_> = (0..m * n)
                        .map(|index| {
                            let (i, j) = (index / n, index % n);
                            let x = (index + 1) as f64;
                            match kind {
                                0 => x.sin(),
                                1 => {
                                    if j == 0 {
                                        0.0
                                    } else {
                                        x.sin()
                                    }
                                }
                                2 => (i * j) as f64,
                                3 => f64::from(i == j),
                                4 => ((i + j) % 2) as f64,
                                5 => {
                                    if i < 2 {
                                        0.0
                                    } else {
                                        x.cos()
                                    }
                                }
                                6 => {
                                    if i == j {
                                        1.0
                                    } else {
                                        1.0 + 1e-14
                                    }
                                }
                                7 => x.sqrt(),
                                8 => x.sin() + 1e-12 * x.sqrt(),
                                _ => x * x,
                            }
                        })
                        .collect();
                    let a = NdArray::from_f64_vec(&data, &[m, n], DType::Float64).unwrap();
                    // For well-separated spectra, fitting the identity must
                    // produce the Moore-Penrose inverse. Check the projection
                    // identities independently of either solver's vectors.
                    if !matches!(kind, 6..=8) {
                        let mat = to_nalgebra_dmatrix(&a).unwrap();
                        let p = to_nalgebra_dmatrix(&pinv(&a).unwrap()).unwrap();
                        let identity = NdArray::from_f64_vec(
                            nalgebra::DMatrix::identity(m, m).as_slice(),
                            &[m, m],
                            DType::Float64,
                        )
                        .unwrap();
                        let fit = to_nalgebra_dmatrix(&lstsq(&a, &identity).unwrap()).unwrap();
                        let check =
                            |actual: nalgebra::DMatrix<f64>, expected: &nalgebra::DMatrix<f64>| {
                                assert!(
                                    (actual - expected).norm() <= 1e-9 * expected.norm().max(1.0),
                                    "shape {m}x{n}, family {kind}"
                                );
                            };
                        check(fit, &p);
                        let ap = &mat * &p;
                        let pa = &p * &mat;
                        check(&ap * &mat, &mat);
                        check(&pa * &p, &p);
                        check(ap.transpose(), &ap);
                        check(pa.transpose(), &pa);
                    }
                    let (u, s, v) = svd(&a).unwrap_or_else(|e| panic!("{m} {n} {kind} {e}"));
                    let (u, s, v) = (
                        u.to_f64_vec().unwrap(),
                        s.to_f64_vec().unwrap(),
                        v.to_f64_vec().unwrap(),
                    );
                    let k = m.min(n);
                    let tol = 1e-12 * data.iter().fold(1.0_f64, |p, x| p.max(x.abs()));
                    for i in 0..m {
                        for j in 0..n {
                            let x = (0..k)
                                .map(|h| u[i * k + h] * s[h] * v[h * n + j])
                                .sum::<f64>();
                            assert!(
                                (x - data[i * n + j]).abs() <= tol,
                                "{m} {n} {kind} {x} vs {}",
                                data[i * n + j]
                            );
                        }
                    }
                }
            }
        }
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
    fn lstsq_nearly_collinear_columns() {
        for delta in [1e-7, 1e-9, 1e-12] {
            let a = NdArray::from_f64_vec(
                &[1., 1., 1., 1. + delta, 1., 1. - delta],
                &[3, 2],
                DType::Float64,
            )
            .unwrap();
            let b =
                NdArray::from_f64_vec(&[1., 1. - delta, 1. + delta], &[3], DType::Float64).unwrap();
            let x = lstsq(&a, &b).unwrap().to_f64_vec().unwrap();
            assert!((x[0] - 2.).abs() < 10. * f64::EPSILON / delta, "{x:?}");
            assert!((x[0] + x[1] - 1.).abs() < 1e-14);
        }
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
