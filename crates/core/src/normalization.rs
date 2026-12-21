//! Single-output normalization experiment. Kept out of ordinary builds.
use crate::shape::{allocation_error, checked_allocation_nbytes, checked_byte_offset};
use crate::{pool, DType, NdArray, NdarxError, NdarxResult};
use std::ops::{Div, Sub};

/// Evaluate (matrix - means) / scales with the same two rounding steps as
/// the separate ufuncs. The caller supplies the statistics, including ddof.
pub fn normalize_columns(
    matrix: &NdArray,
    means: &NdArray,
    scales: &NdArray,
) -> NdarxResult<NdArray> {
    let shape = matrix.shape();
    if shape.len() != 2 || means.shape() != [shape[1]] || scales.shape() != [shape[1]] {
        return Err(NdarxError::ValueError(
            "normalize_columns requires [rows, columns] and two [columns] vectors".into(),
        ));
    }
    let dtype = matrix.dtype();
    if !matches!(dtype, DType::Float32 | DType::Float64)
        || means.dtype() != dtype
        || scales.dtype() != dtype
    {
        return Err(NdarxError::TypeError(
            "normalize_columns requires matching float32 or float64 inputs".into(),
        ));
    }
    let bytes = checked_allocation_nbytes(shape, dtype.itemsize(), "normalize_columns")?;
    let mut output = pool::try_take_buffer(bytes)
        .map_err(|e| allocation_error("normalize_columns", bytes, e))?;
    if bytes != 0 {
        let inputs = [matrix, means, scales];
        // Acquire each non-reentrant storage lock once, in the same order
        // as binary ufuncs. The three views can share one or two owners.
        let mut order = [0, 1, 2];
        order.sort_unstable_by_key(|&i| inputs[i].storage_id());
        let [i, j, k] = order;
        let first = inputs[i].read_buffer();
        let second = (!inputs[j].shares_storage(inputs[i])).then(|| inputs[j].read_buffer());
        let third = (!inputs[k].shares_storage(inputs[j])).then(|| inputs[k].read_buffer());
        let mut buffers = [&first[..]; 3];
        buffers[j] = second.as_deref().unwrap_or(buffers[i]);
        buffers[k] = third.as_deref().unwrap_or(buffers[j]);
        if dtype == DType::Float32 {
            fill::<f32>(inputs, buffers, &mut output)?;
        } else {
            fill::<f64>(inputs, buffers, &mut output)?;
        }
    }
    NdArray::try_from_contiguous_output(output, shape.to_vec(), dtype)
}

fn fill<T: bytemuck::Pod + Sub<Output = T> + Div<Output = T>>(
    [matrix, means, scales]: [&NdArray; 3],
    [values, centers, divisors]: [&[u8]; 3],
    output: &mut Vec<u8>,
) -> NdarxResult<()> {
    let width = std::mem::size_of::<T>();
    let read = |data: &[u8], offset: usize| {
        bytemuck::pod_read_unaligned::<T>(&data[offset..offset + width])
    };
    for row in 0..matrix.shape()[0] {
        let mut x = checked_byte_offset(
            matrix.strides_bytes(),
            matrix.offset(),
            &[row, 0],
            "normalize_columns",
        )?;
        let mut m = means.offset();
        let mut s = scales.offset();
        for _ in 0..matrix.shape()[1] {
            let centered = read(values, x) - read(centers, m);
            let result = centered / read(divisors, s);
            output.extend_from_slice(bytemuck::bytes_of(&result));
            // NdArray validates every reachable byte span. The increment
            // after the final element can leave the span and is never read.
            x = x.wrapping_add_signed(matrix.strides_bytes()[1]);
            m = m.wrapping_add_signed(means.strides_bytes()[0]);
            s = s.wrapping_add_signed(scales.strides_bytes()[0]);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ufunc::{binary_ufunc, BinaryOp};

    fn compare(x: &NdArray, m: &NdArray, s: &NdArray) -> NdarxResult<()> {
        let centered = binary_ufunc(BinaryOp::Subtract, x, m)?;
        let expected = binary_ufunc(BinaryOp::Divide, &centered, s)?;
        let actual = normalize_columns(x, m, s)?;
        assert_eq!(actual.shape(), x.shape());
        assert_eq!(actual.dtype(), x.dtype());
        assert!(actual.is_c_contiguous());
        for input in [x, m, s] {
            assert!(!actual.shares_storage(input));
        }
        for (got, want) in actual.to_f64_vec()?.iter().zip(expected.to_f64_vec()?) {
            assert!(got.to_bits() == want.to_bits() || (got.is_nan() && want.is_nan()));
        }
        Ok(())
    }

    #[test]
    fn precision_and_ieee_division() -> NdarxResult<()> {
        for dtype in [DType::Float32, DType::Float64] {
            let large = if dtype == DType::Float32 {
                16777216.
            } else {
                9007199254740992.
            };
            let x =
                NdArray::from_f64_vec(&[large, -0., 0., 1., -1., f64::INFINITY], &[1, 6], dtype)?;
            let means = NdArray::from_f64_vec(&[-1., 0., 0., 0., 0., f64::INFINITY], &[6], dtype)?;
            let scales = NdArray::from_f64_vec(&[5., 1., 0., -0., 0., 1.], &[6], dtype)?;
            compare(&x, &means, &scales)?;
            let z = normalize_columns(&x, &means, &scales)?;
            if dtype == DType::Float32 {
                // Rounding only after division would give 3355443.5.
                assert_eq!(z.item(&[0, 0])?, 3355443.25);
            }
            assert_eq!(z.item(&[0, 1])?.to_bits(), (-0.0_f64).to_bits());
        }
        Ok(())
    }

    #[test]
    fn shared_reversed_and_transposed_views_preserve_owners() -> NdarxResult<()> {
        for dtype in [DType::Float32, DType::Float64] {
            let values: Vec<_> = (1..=42).map(f64::from).collect();
            let x = NdArray::from_f64_vec(&values, &[7, 6], dtype)?;
            let reversed = x
                .slice_axis(0, Some(6), None, -2)?
                .slice_axis(1, None, None, -1)?;
            let means = x.index_axis(0, 1)?;
            let scales = reversed.index_axis(0, 0)?;
            let independent = scales.try_copy()?;
            compare(&reversed, &means, &scales)?;
            compare(&reversed, &means, &independent)?;
            compare(&reversed, &independent, &scales)?;
            compare(&reversed, &independent, &independent)?;
            let t = reversed.transpose();
            compare(&t, &t.index_axis(0, 1)?, &t.index_axis(0, 2)?)?;
            let result = normalize_columns(&reversed, &means, &scales)?;
            result.set_item_scalar(&[0, 0], -99.)?;
            assert_eq!(x.to_f64_vec()?, values);
            let snapshot = result.to_f64_vec()?;
            x.set_item_scalar(&[6, 5], 99.)?;
            assert_eq!(result.to_f64_vec()?, snapshot);
        }
        Ok(())
    }

    #[test]
    fn unaligned_rows_and_broadcast_statistics() -> NdarxResult<()> {
        for dtype in [DType::Float32, DType::Float64] {
            let width = dtype.itemsize() as isize;
            let mut data = vec![0u8];
            for i in 0..17 * 11 {
                let value = f64::from(i * 37 % 97 - 48) / 7.;
                if dtype == DType::Float32 {
                    data.extend_from_slice(&(value as f32).to_ne_bytes());
                } else {
                    data.extend_from_slice(&value.to_ne_bytes());
                }
            }
            let x = NdArray::from_raw_parts(
                std::sync::Arc::new(data),
                vec![17, 11],
                vec![11 * width, width],
                1,
                dtype,
                crate::ArrayFlags::new_c_owned(&[17, 11]),
            )?;
            let means = NdArray::from_f64_vec(&[0.1], &[1], dtype)?.broadcast_to(&[11])?;
            let scales = NdArray::from_f64_vec(
                &(1..=22).map(|i| f64::from(i) / 3.).collect::<Vec<_>>(),
                &[22],
                dtype,
            )?
            .slice_axis(0, Some(1), None, 2)?;
            compare(&x, &means, &scales)?;
            compare(
                &x.index_axis(0, 3)?.broadcast_to(&[17, 11])?,
                &means,
                &scales,
            )?;
        }
        Ok(())
    }

    #[test]
    fn validates_empty_shapes_and_rejects_implicit_promotion() -> NdarxResult<()> {
        let zeros = |shape: &[usize]| NdArray::try_zeros(shape, DType::Float32);
        let vector = zeros(&[3])?;
        compare(&zeros(&[0, 3])?, &vector, &vector)?;
        compare(&zeros(&[3, 0])?, &zeros(&[0])?, &zeros(&[0])?)?;
        assert!(normalize_columns(&vector, &vector, &vector).is_err());
        assert!(normalize_columns(&zeros(&[0, 3])?, &zeros(&[1])?, &vector).is_err());
        assert!(normalize_columns(&zeros(&[1, 3])?, &vector, &zeros(&[1, 3])?).is_err());
        let doubles = NdArray::try_zeros(&[3], DType::Float64)?;
        assert!(normalize_columns(&zeros(&[1, 3])?, &doubles, &vector).is_err());
        let i = NdArray::try_zeros(&[2, 3], DType::Int32)?;
        let row = i.index_axis(0, 0)?;
        assert!(normalize_columns(&i, &row, &row).is_err());
        Ok(())
    }
}
