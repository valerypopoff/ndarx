// Array creation functions: eye, diag, tril, triu
//
// Implements NumPy-compatible array creation routines.

use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::ndarray::NdArray;
use crate::shape::{checked_shape_size, try_vec_with_capacity, try_zeroed_vec};

/// Create a 2-D identity matrix (or rectangular with offset diagonal).
///
/// `n` = number of rows, `m` = number of columns (defaults to n),
/// `k` = diagonal offset (0 = main, >0 = above, <0 = below).
pub fn eye(n: usize, m: Option<usize>, k: isize, dtype: DType) -> NdarxResult<NdArray> {
    let cols = m.unwrap_or(n);
    let shape = [n, cols];
    let size = checked_shape_size(&shape, "eye")?;
    if size == 0 {
        return NdArray::try_zeros(&shape, dtype);
    }
    let mut data = try_zeroed_vec::<f64>(size, "eye temporary")?;
    for i in 0..n {
        let j = if k >= 0 {
            i.checked_add(k.unsigned_abs())
        } else {
            i.checked_sub(k.unsigned_abs())
        };
        if let Some(j) = j.filter(|&j| j < cols) {
            let offset = i
                .checked_mul(cols)
                .and_then(|row| row.checked_add(j))
                .ok_or_else(|| {
                    NdarxError::ValueError("eye: element offset overflow".to_string())
                })?;
            data[offset] = 1.0;
        }
    }
    NdArray::from_f64_vec(&data, &shape, dtype)
}

/// Extract a diagonal or construct a diagonal matrix.
///
/// If input is 2-D: extract the k-th diagonal as a 1-D array.
/// If input is 1-D: construct a 2-D matrix with the input on the k-th diagonal.
pub fn diag(a: &NdArray, k: isize) -> NdarxResult<NdArray> {
    match a.ndim() {
        1 => diag_from_1d(a, k),
        2 => diag_extract_2d(a, k),
        n => Err(NdarxError::ValueError(format!(
            "diag requires 1-D or 2-D input, got {n}-D"
        ))),
    }
}

fn diag_from_1d(a: &NdArray, k: isize) -> NdarxResult<NdArray> {
    let len = a.shape()[0];
    let n = len
        .checked_add(k.unsigned_abs())
        .ok_or_else(|| NdarxError::ValueError("diag: output dimension overflow".to_string()))?;
    let size = checked_shape_size(&[n, n], "diag")?;
    let mut data = try_zeroed_vec::<f64>(size, "diag temporary")?;
    for i in 0..len {
        let row = if k >= 0 { i } else { i + k.unsigned_abs() };
        let col = if k >= 0 { i + k as usize } else { i };
        let offset = row
            .checked_mul(n)
            .and_then(|base| base.checked_add(col))
            .ok_or_else(|| NdarxError::ValueError("diag: element offset overflow".to_string()))?;
        data[offset] = a.item(&[i])?;
    }
    NdArray::from_f64_vec(&data, &[n, n], a.dtype())
}

fn diag_extract_2d(a: &NdArray, k: isize) -> NdarxResult<NdArray> {
    let rows = a.shape()[0];
    let cols = a.shape()[1];

    let (start_row, start_col) = if k >= 0 {
        (0, k as usize)
    } else {
        (k.unsigned_abs(), 0)
    };

    let max_len = if k >= 0 {
        rows.min(cols.saturating_sub(k as usize))
    } else {
        rows.saturating_sub(k.unsigned_abs()).min(cols)
    };

    let mut data = try_vec_with_capacity::<f64>(max_len, "diag temporary")?;
    for i in 0..max_len {
        data.push(a.item(&[start_row + i, start_col + i])?);
    }
    NdArray::from_f64_vec(&data, &[max_len], a.dtype())
}

/// Lower triangle of a matrix.
///
/// Returns a copy of the array with elements above the k-th diagonal zeroed.
/// `k` = 0 (default) is the main diagonal, `k` > 0 is above, `k` < 0 is below.
pub fn tril(a: &NdArray, k: isize) -> NdarxResult<NdArray> {
    if a.ndim() < 2 {
        return Err(NdarxError::ValueError(
            "tril requires at least a 2-D array".to_string(),
        ));
    }

    let shape = a.shape().to_vec();
    let size = a.size();
    if size == 0 {
        return NdArray::try_zeros(&shape, a.dtype());
    }
    let rows = shape[shape.len() - 2];
    let cols = shape[shape.len() - 1];
    let batch_size = checked_shape_size(&shape[..shape.len() - 2], "tril batch")?;
    let mat_size = checked_shape_size(&[rows, cols], "tril matrix")?;

    let mut data = try_vec_with_capacity::<f64>(size, "tril temporary")?;

    for b in 0..batch_size {
        for i in 0..rows {
            for j in 0..cols {
                let flat = b
                    .checked_mul(mat_size)
                    .and_then(|base| i.checked_mul(cols).and_then(|row| base.checked_add(row)))
                    .and_then(|base| base.checked_add(j))
                    .ok_or_else(|| {
                        NdarxError::ValueError("tril: element offset overflow".to_string())
                    })?;
                let indices = unflatten_index(flat, &shape);
                let v = a.item(&indices)?;
                let in_triangle = if k >= 0 {
                    i.checked_add(k.unsigned_abs())
                        .is_none_or(|limit| j <= limit)
                } else {
                    j.checked_add(k.unsigned_abs()).is_some_and(|col| col <= i)
                };
                if in_triangle {
                    data.push(v);
                } else {
                    data.push(0.0);
                }
            }
        }
    }

    NdArray::from_f64_vec(&data, &shape, a.dtype())
}

/// Upper triangle of a matrix.
///
/// Returns a copy of the array with elements below the k-th diagonal zeroed.
pub fn triu(a: &NdArray, k: isize) -> NdarxResult<NdArray> {
    if a.ndim() < 2 {
        return Err(NdarxError::ValueError(
            "triu requires at least a 2-D array".to_string(),
        ));
    }

    let shape = a.shape().to_vec();
    let size = a.size();
    if size == 0 {
        return NdArray::try_zeros(&shape, a.dtype());
    }
    let rows = shape[shape.len() - 2];
    let cols = shape[shape.len() - 1];
    let batch_size = checked_shape_size(&shape[..shape.len() - 2], "triu batch")?;
    let mat_size = checked_shape_size(&[rows, cols], "triu matrix")?;

    let mut data = try_vec_with_capacity::<f64>(size, "triu temporary")?;

    for b in 0..batch_size {
        for i in 0..rows {
            for j in 0..cols {
                let flat = b
                    .checked_mul(mat_size)
                    .and_then(|base| i.checked_mul(cols).and_then(|row| base.checked_add(row)))
                    .and_then(|base| base.checked_add(j))
                    .ok_or_else(|| {
                        NdarxError::ValueError("triu: element offset overflow".to_string())
                    })?;
                let indices = unflatten_index(flat, &shape);
                let v = a.item(&indices)?;
                let in_triangle = if k >= 0 {
                    i.checked_add(k.unsigned_abs())
                        .is_some_and(|limit| j >= limit)
                } else {
                    i.checked_sub(k.unsigned_abs())
                        .is_none_or(|limit| j >= limit)
                };
                if in_triangle {
                    data.push(v);
                } else {
                    data.push(0.0);
                }
            }
        }
    }

    NdArray::from_f64_vec(&data, &shape, a.dtype())
}

/// Convert a flat index to multi-dimensional indices (C-order).
fn unflatten_index(flat: usize, shape: &[usize]) -> Vec<usize> {
    let ndim = shape.len();
    if ndim == 0 {
        return vec![];
    }
    let mut indices = vec![0usize; ndim];
    let mut remaining = flat;
    for d in (0..ndim).rev() {
        indices[d] = remaining % shape[d];
        remaining /= shape[d];
    }
    indices
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_eye_basic() {
        let e = eye(3, None, 0, DType::Float64).unwrap();
        assert_eq!(e.shape(), &[3, 3]);
        assert!((e.item(&[0, 0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((e.item(&[1, 1]).unwrap() - 1.0).abs() < 1e-10);
        assert!((e.item(&[2, 2]).unwrap() - 1.0).abs() < 1e-10);
        assert!((e.item(&[0, 1]).unwrap()).abs() < 1e-10);
    }

    #[test]
    fn test_eye_rectangular() {
        let e = eye(3, Some(4), 0, DType::Float64).unwrap();
        assert_eq!(e.shape(), &[3, 4]);
    }

    #[test]
    fn test_eye_offset() {
        let e = eye(3, None, 1, DType::Float64).unwrap();
        assert!((e.item(&[0, 1]).unwrap() - 1.0).abs() < 1e-10);
        assert!((e.item(&[1, 2]).unwrap() - 1.0).abs() < 1e-10);
        assert!((e.item(&[0, 0]).unwrap()).abs() < 1e-10);
    }

    #[test]
    fn test_diag_from_1d() {
        let v = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let d = diag(&v, 0).unwrap();
        assert_eq!(d.shape(), &[3, 3]);
        assert!((d.item(&[0, 0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((d.item(&[1, 1]).unwrap() - 2.0).abs() < 1e-10);
        assert!((d.item(&[2, 2]).unwrap() - 3.0).abs() < 1e-10);
        assert!((d.item(&[0, 1]).unwrap()).abs() < 1e-10);
    }

    #[test]
    fn test_diag_extract_2d() {
        let m = NdArray::from_f64_vec(
            &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0],
            &[3, 3],
            DType::Float64,
        )
        .unwrap();
        let d = diag(&m, 0).unwrap();
        assert_eq!(d.shape(), &[3]);
        assert!((d.item(&[0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((d.item(&[1]).unwrap() - 5.0).abs() < 1e-10);
        assert!((d.item(&[2]).unwrap() - 9.0).abs() < 1e-10);
    }

    #[test]
    fn test_tril() {
        let m = NdArray::from_f64_vec(
            &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0],
            &[3, 3],
            DType::Float64,
        )
        .unwrap();
        let t = tril(&m, 0).unwrap();
        assert!((t.item(&[0, 0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((t.item(&[0, 1]).unwrap()).abs() < 1e-10);
        assert!((t.item(&[1, 0]).unwrap() - 4.0).abs() < 1e-10);
        assert!((t.item(&[1, 1]).unwrap() - 5.0).abs() < 1e-10);
    }

    #[test]
    fn test_triu() {
        let m = NdArray::from_f64_vec(
            &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0],
            &[3, 3],
            DType::Float64,
        )
        .unwrap();
        let t = triu(&m, 0).unwrap();
        assert!((t.item(&[0, 0]).unwrap() - 1.0).abs() < 1e-10);
        assert!((t.item(&[0, 1]).unwrap() - 2.0).abs() < 1e-10);
        assert!((t.item(&[1, 0]).unwrap()).abs() < 1e-10);
        assert!((t.item(&[1, 1]).unwrap() - 5.0).abs() < 1e-10);
    }

    #[test]
    fn test_tril_zero_sized_batch_dimension() {
        let m = NdArray::from_f64_vec(&[], &[0, 2, 2], DType::Float64).unwrap();
        let t = tril(&m, 0).unwrap();
        assert_eq!(t.shape(), &[0, 2, 2]);
        assert_eq!(t.size(), 0);
    }

    #[test]
    fn test_triu_zero_sized_batch_dimension() {
        let m = NdArray::from_f64_vec(&[], &[0, 2, 2], DType::Float64).unwrap();
        let t = triu(&m, 0).unwrap();
        assert_eq!(t.shape(), &[0, 2, 2]);
        assert_eq!(t.size(), 0);
    }
}
