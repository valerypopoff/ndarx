//! Internal Float32 traversal and accumulation. No array-sized staging buffers.

#[cfg(test)]
use crate::accumulation::sum;
use crate::accumulation::{shifted_center, squared_deviations, sum_dense, sum_dense_by, BLOCK};
#[cfg(test)]
use crate::ndarray::NdArray;

#[inline]
pub(crate) fn read(bytes: &[u8], offset: usize) -> f32 {
    bytemuck::pod_read_unaligned(&bytes[offset..offset + 4])
}

pub(crate) fn variance(count: usize, ddof: usize, value: impl Fn(usize) -> f32) -> f32 {
    squared_deviations(count, count as f32, value) / count.saturating_sub(ddof) as f32
}

pub(crate) fn dense_variance(
    bytes: &[u8],
    offset: usize,
    count: usize,
    ddof: usize,
) -> Option<f32> {
    if count < BLOCK {
        return None;
    }
    let end = offset.checked_add(count.checked_mul(4)?)?;
    let values: &[f32] = bytemuck::try_cast_slice(bytes.get(offset..end)?).ok()?;
    let (origin, center) = shifted_center(count, false, &|i| values[i])
        .unwrap_or_else(|| (0.0, sum_dense(values) / count as f32));
    let total = sum_dense_by(values, |value| {
        let d = (value - origin) - center;
        d * d
    });
    Some(total / count.saturating_sub(ddof) as f32)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::{
        blas,
        flags::ArrayFlags,
        reduce::{reduce_to_scalar, ReduceOp},
        DType,
    };
    use std::sync::Arc;

    #[test]
    fn dense_variance_matches_indexed_rounding_and_rejects_unsuitable_spans() {
        for n in [BLOCK, BLOCK + 1, 2 * BLOCK + 129] {
            let mut v = vec![f32::NAN; n + 1];
            for (offset, scale) in [(0., 1.), (0., 1e-30), (0., 1e30), (1e8, 16.)] {
                for (i, x) in v[1..].iter_mut().enumerate() {
                    *x = offset + scale * (((i * 7919 % 101) as f32 - 48.) / 37.);
                }
                for ddof in [0, 1, n] {
                    let expected = variance(n, ddof, |i| v[i + 1]);
                    let actual = dense_variance(bytemuck::cast_slice(&v), 4, n, ddof).unwrap();
                    assert!(
                        actual.to_bits() == expected.to_bits()
                            || (actual.is_nan() && expected.is_nan())
                    );
                }
            }
            let bytes = bytemuck::cast_slice(&v);
            assert!(dense_variance(bytes, 0, n, 0).unwrap().is_nan());
            for (offset, size) in [(1, n), (8, n), (0, BLOCK - 1), (4, usize::MAX)] {
                assert_eq!(dense_variance(bytes, offset, size, 0), None);
            }
        }
    }

    #[test]
    fn reduction_precision_and_strided_variance_preserve_f32_rounding() {
        let input =
            NdArray::from_f64_vec(&[16_777_216., 1., -16_777_216.], &[3], DType::Float32).unwrap();
        for (view, expected) in [
            (input.transpose(), 0_f32),
            (input.slice_axis(0, None, None, -1).unwrap(), 1_f32),
        ] {
            assert_eq!(
                reduce_to_scalar(ReduceOp::Sum, &view).unwrap(),
                f64::from(expected)
            );
            assert_eq!(
                reduce_to_scalar(ReduceOp::Mean, &view).unwrap(),
                f64::from(expected / 3.)
            );
        }
        for count in [0, 1, 7, 8, 9, 127, 128, 129, 1024] {
            assert_eq!(sum(count, true, |_| 1.), count as f32);
            assert_eq!(sum(count, false, |_| 1.), count as f32);
        }
        for n in [8191, 8192, 8193, 10000, 100000] {
            assert_eq!(variance(n, 0, |_| 1e8), 0.);
        }
        let values = [1_f32, 2., 2.];
        assert_eq!(variance(3, 0, |i| values[i]), 0.22222221);
        assert!(variance(1, 1, |_| 1.).is_nan());
        assert!(variance(2, 2, |i| i as f32).is_infinite());
    }

    #[test]
    fn unaligned_dense_inputs_use_only_f32_gemm_staging_and_keep_owners_valid() {
        let mut bytes = vec![0xa5; 20];
        let offset = bytes.as_ptr().align_offset(4) + 1;
        for (chunk, value) in bytes[offset..offset + 16]
            .chunks_exact_mut(4)
            .zip([1_f32, 2., 3., 4.])
        {
            chunk.copy_from_slice(&value.to_ne_bytes());
        }
        let input = NdArray::from_raw_parts(
            Arc::new(bytes),
            vec![2, 2],
            vec![8, 4],
            offset,
            DType::Float32,
            ArrayFlags::new_c_owned(&[2, 2]),
        )
        .unwrap();
        let result = blas::matmul(&input.transpose(), &input).unwrap();
        assert_eq!(result.dtype(), DType::Float32);
        assert_eq!(result.to_f64_vec().unwrap(), [10., 14., 14., 20.]);
        assert_eq!(input.to_f64_vec().unwrap(), [1., 2., 3., 4.]);
    }
}
