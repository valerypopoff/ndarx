//! Internal Float32 traversal and accumulation. No array-sized staging buffers.

use crate::accumulation::sum;
#[cfg(test)]
use crate::ndarray::NdArray;

#[inline]
pub(crate) fn read(bytes: &[u8], offset: usize) -> f32 {
    bytemuck::pod_read_unaligned(&bytes[offset..offset + 4])
}

pub(crate) fn variance(
    count: usize,
    ddof: usize,
    pairwise: bool,
    value: impl Fn(usize) -> f32,
) -> f32 {
    let mean = sum(count, pairwise, &value) / count as f32;
    let squared = sum(count, pairwise, |i| {
        let difference = value(i) - mean;
        difference * difference
    });
    squared / count.saturating_sub(ddof) as f32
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
            assert_eq!(variance(n, 0, true, |_| 1e8), 0.);
        }
        // Non-fast reductions intentionally retain sequential f32 rounding.
        assert_eq!(variance(10000, 0, false, |_| 1e8), 46343544.);
        let values = [1_f32, 2., 2.];
        assert_eq!(variance(3, 0, true, |i| values[i]), 0.22222221);
        assert!(variance(1, 1, true, |_| 1.).is_nan());
        assert!(variance(2, 2, true, |i| i as f32).is_infinite());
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
