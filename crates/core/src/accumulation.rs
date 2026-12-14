//! Reduction order is observable. Keep both passes of variance, sum and
//! mean in the input precision and use the same grouping on every backend.
use crate::ndarray::NdArray;
use num_traits::Float;

/// Input storage/strides have already passed NdArray construction validation.
/// Every partial index denotes a valid point with remaining coordinates zero.
#[inline]
pub(crate) fn logical_offset(array: &NdArray, mut flat: usize) -> usize {
    let mut offset = array.offset() as isize;
    for axis in (0..array.ndim()).rev() {
        offset += (flat % array.shape()[axis]) as isize * array.strides_bytes()[axis];
        flat /= array.shape()[axis];
    }
    offset as usize
}

pub(crate) fn axis_base(array: &NdArray, axis: usize, mut flat: usize) -> usize {
    let mut offset = array.offset() as isize;
    for dimension in (0..array.ndim()).rev() {
        if dimension != axis {
            offset += (flat % array.shape()[dimension]) as isize * array.strides_bytes()[dimension];
            flat /= array.shape()[dimension];
        }
    }
    offset as usize
}

/// Ignore singleton dimensions when finding the inner traversal. A
/// one-dimensional stepped or broadcast input still has one reduction line.
pub(crate) fn fast_axis(array: &NdArray, axis: usize) -> bool {
    let stride = array.strides_bytes()[axis].unsigned_abs();
    array
        .shape()
        .iter()
        .zip(array.strides_bytes())
        .all(|(&len, &step)| {
            len <= 1 || step == 0 || (stride != 0 && step.unsigned_abs() >= stride)
        })
}

// NumPy 2.2.6 uses an 8192-element outer buffer in addition to the inner
// 128-element pairwise block. Recursing across buffers changes rounding.
pub(crate) const BLOCK: usize = 8192;

#[inline]
fn leaf<T: Float>(count: usize, start: usize, value: &impl Fn(usize) -> T) -> T {
    if count < 8 {
        let mut total = -T::zero();
        for i in 0..count {
            total = total + value(start + i);
        }
        total
    } else {
        let mut lanes = std::array::from_fn::<_, 8, _>(|i| value(start + i));
        let end = count - count % 8;
        for i in (8..end).step_by(8) {
            for lane in 0..8 {
                lanes[lane] = lanes[lane] + value(start + i + lane);
            }
        }
        let mut total = ((lanes[0] + lanes[1]) + (lanes[2] + lanes[3]))
            + ((lanes[4] + lanes[5]) + (lanes[6] + lanes[7]));
        for i in end..count {
            total = total + value(start + i);
        }
        total
    }
}

fn pair<T: Float>(count: usize, start: usize, value: &impl Fn(usize) -> T) -> T {
    if count <= 128 {
        leaf(count, start, value)
    } else {
        let half = (count / 2) / 8 * 8;
        pair(half, start, value) + pair(count - half, start + half, value)
    }
}

/// A full buffer splits into 64 equal leaves. Give LLVM a fixed-size
/// slice for each leaf so the eight lanes need no per-element bounds checks.
/// Retain the exact split tree, including for the irregular final buffer.
pub(crate) fn sum_dense<T: Float>(values: &[T]) -> T {
    const { assert!(BLOCK >= 128 && BLOCK.is_power_of_two()) };
    fn tree<T: Float>(leaves: &[[T; 128]]) -> T {
        if let [values] = leaves {
            return leaf(128, 0, &|i| values[i]);
        }
        let (left, right) = leaves.split_at(leaves.len() / 2);
        tree(left) + tree(right)
    }
    let (blocks, tail) = values.as_chunks::<BLOCK>();
    let mut total = T::zero();
    for block in blocks {
        total = total + tree(block.as_chunks::<128>().0);
    }
    if !tail.is_empty() {
        total = total + pair(tail.len(), 0, &|i| tail[i]);
    }
    total
}

pub(crate) fn sum<T: Float>(count: usize, pairwise: bool, value: impl Fn(usize) -> T) -> T {
    let mut total = T::zero();
    if pairwise {
        for start in (0..count).step_by(BLOCK) {
            total = total + pair((count - start).min(BLOCK), start, &value);
        }
    } else {
        for i in 0..count {
            total = total + value(i);
        }
    }
    total
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dense_sum_preserves_the_indexed_tree_in_both_precisions() {
        let values: Vec<_> = (0..3 * BLOCK + 129)
            .map(|i| [1e18, -1e18, 0.1, -0.3, 0., -0., 1.25][i % 7])
            .collect::<Vec<f64>>();
        let single: Vec<_> = values.iter().map(|&v| v as f32).collect();
        for len in [
            0,
            1,
            7,
            8,
            127,
            128,
            129,
            BLOCK - 1,
            BLOCK,
            BLOCK + 1,
            2 * BLOCK,
            values.len(),
        ] {
            assert_eq!(
                sum_dense(&values[..len]).to_bits(),
                sum(len, true, |i| values[i]).to_bits()
            );
            assert_eq!(
                sum_dense(&single[..len]).to_bits(),
                sum(len, true, |i| single[i]).to_bits()
            );
        }
        let mut special = vec![-0f64; BLOCK];
        assert_eq!(sum_dense(&special).to_bits(), 0f64.to_bits());
        special[0] = f64::INFINITY;
        assert_eq!(sum_dense(&special), f64::INFINITY);
        special[BLOCK - 1] = f64::NEG_INFINITY;
        assert!(sum_dense(&special).is_nan());
    }
}
