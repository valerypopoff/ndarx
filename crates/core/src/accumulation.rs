//! Reduction order is observable. Keep statistics in the input precision
//! and use the same grouping on every backend.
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
fn leaf<T: Float>(count: usize, start: usize, value: &mut impl FnMut(usize) -> T) -> T {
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

/// One pairwise tree. Callers must accumulate consecutive BLOCK-sized
/// trees in input order, followed by the (possibly shorter) tail.
pub(crate) fn pair<T: Float>(count: usize, start: usize, value: &mut impl FnMut(usize) -> T) -> T {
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
    sum_dense_by(values, |x| x)
}

// Apply pointwise operations inside each leaf, preserving both the original
// reduction tree and the irregular tail without a temporary array.
pub(crate) fn sum_dense_by<T: Float>(values: &[T], map: impl Fn(T) -> T + Copy) -> T {
    const { assert!(BLOCK >= 128 && BLOCK.is_power_of_two()) };
    fn tree<T: Float>(leaves: &[[T; 128]], map: impl Fn(T) -> T + Copy) -> T {
        if let [values] = leaves {
            return leaf(128, 0, &mut |i| map(values[i]));
        }
        let (left, right) = leaves.split_at(leaves.len() / 2);
        tree(left, map) + tree(right, map)
    }
    let (blocks, tail) = values.as_chunks::<BLOCK>();
    let mut total = T::zero();
    for block in blocks {
        total = total + tree(block.as_chunks::<128>().0, map);
    }
    if !tail.is_empty() {
        total = total + pair(tail.len(), 0, &mut |i| map(tail[i]));
    }
    total
}

pub(crate) fn sum<T: Float>(count: usize, pairwise: bool, mut value: impl FnMut(usize) -> T) -> T {
    let mut total = T::zero();
    if pairwise {
        for start in (0..count).step_by(BLOCK) {
            total = total + pair((count - start).min(BLOCK), start, &mut value);
        }
    } else {
        for i in 0..count {
            total = total + value(i);
        }
    }
    total
}

/// Ordinary means retain the reduction order and precision of the input.
/// Retry only nonfinite totals: a finite line can overflow in a partial sum
/// (including +inf + -inf), yet have a representable mean.
#[inline]
pub(crate) fn finish_mean<T: Float>(
    total: T,
    valid: usize,
    count: usize,
    read: impl Fn(usize) -> T,
) -> T {
    if total.is_finite() || valid == 0 {
        return total / T::from(valid).unwrap_or_else(T::nan);
    }
    exceptional_mean(valid, count, read)
}

#[cold]
fn exceptional_mean<T: Float>(valid: usize, count: usize, read: impl Fn(usize) -> T) -> T {
    // A power of two keeps normal values exact and bounds every partial
    // sum. Compensate cancellation, e.g. MAX, MAX, 1, -MAX, -MAX.
    let scale = valid.next_power_of_two() as f64;
    let mut total = 0.0_f64;
    let mut correction = 0.0;
    let mut infinity = 0.0;
    for i in 0..count {
        let value = read(i).to_f64().unwrap_or(f64::NAN);
        if value.is_nan() {
            if count == valid {
                return T::nan();
            }
            continue;
        }
        if value.is_infinite() {
            infinity += value;
            continue;
        }
        let x = value / scale;
        let next = total + x;
        correction += if total.abs() >= x.abs() {
            (total - next) + x
        } else {
            (x - next) + total
        };
        total = next;
    }
    if infinity != 0.0 {
        return T::from(infinity).unwrap_or_else(T::nan);
    }
    // Rounding at the largest finite value must not produce infinity.
    let result = (total + correction) / (valid as f64 / scale);
    T::from(result.clamp(-f64::MAX, f64::MAX)).unwrap_or_else(T::nan)
}

/// Keep the center as two numbers. For example, the mean of 1e16 and
/// 1e16 + 2 rounds to 1e16, but their deviations from the midpoint are ±1.
/// Within half the first magnitude subtraction is exact (Sterbenz's lemma).
/// Fall back early for mixed scales, cancellation and nonfinite inputs.
pub(crate) fn shifted_center<T: Float>(
    count: usize,
    skip_nan: bool,
    read: &impl Fn(usize) -> T,
) -> Option<(T, T)> {
    let first = (0..count).find(|&i| !skip_nan || !read(i).is_nan())?;
    let origin = read(first);
    if !origin.is_finite() || origin.is_zero() {
        return None;
    }
    let radius = origin.abs() / (T::one() + T::one());
    // Reject ordinary mixed-scale data before starting a whole pairwise
    // block. For a long eligible line, validate the remaining readings
    // while summing the residuals instead of scanning the line twice.
    for i in first + 1..count.min(first.saturating_add(8)) {
        let x = read(i);
        if skip_nan && x.is_nan() {
            continue;
        }
        if !x.is_finite() || (x - origin).abs() > radius {
            return None;
        }
    }
    let mut valid = count;
    let mut total = T::zero();
    for start in (0..count).step_by(BLOCK) {
        let mut rejected = false;
        let mut delta = |i| {
            let x = read(i);
            if skip_nan && x.is_nan() {
                valid -= 1;
                return T::zero();
            }
            let d = x - origin;
            if !x.is_finite() || d.abs() > radius {
                rejected = true;
            }
            d
        };
        total = total + pair((count - start).min(BLOCK), start, &mut delta);
        if rejected {
            return None;
        }
    }
    let n = T::from(valid)?;
    let offset = if total.is_finite() {
        total / n
    } else {
        // A finite mean can still have an overflowing sum of residuals.
        sum(count, true, |i| {
            let x = read(i);
            if skip_nan && x.is_nan() {
                T::zero()
            } else {
                (x - origin) / n
            }
        })
    };
    Some((origin, offset))
}

pub(crate) const COLUMN_TILE: usize = 8;

/// Reduce adjacent columns together so each row is read contiguously.
/// Full blocks have the same 64 × 128 split and eight lanes per column
/// as `pair`. Delegate irregular tails to that implementation.
pub(crate) fn sum_columns<const N: usize>(
    slab: &[f64],
    map: impl Fn(f64, usize) -> f64,
) -> [f64; N] {
    sum_column_values(slab, map)
}

pub(crate) fn sum_column_values<const N: usize, T: Copy + Into<f64>>(
    slab: &[T],
    map: impl Fn(f64, usize) -> f64,
) -> [f64; N] {
    const { assert!(BLOCK >= 128 && BLOCK.is_power_of_two()) };
    #[inline]
    fn add<const N: usize>(a: [f64; N], b: [f64; N]) -> [f64; N] {
        std::array::from_fn(|j| a[j] + b[j])
    }
    fn tree<const N: usize, T: Copy + Into<f64>>(
        leaves: &[[[T; N]; 128]],
        map: &impl Fn(f64, usize) -> f64,
    ) -> [f64; N] {
        if let [rows] = leaves {
            let read = |row: &[T; N]| std::array::from_fn(|j| map(row[j].into(), j));
            let mut lanes = std::array::from_fn::<_, 8, _>(|i| read(&rows[i]));
            for group in rows[8..].chunks_exact(8) {
                for (lane, row) in lanes.iter_mut().zip(group) {
                    *lane = add(*lane, read(row));
                }
            }
            let [a, b, c, d, e, f, g, h] = lanes;
            return add(add(add(a, b), add(c, d)), add(add(e, f), add(g, h)));
        }
        let (left, right) = leaves.split_at(leaves.len() / 2);
        add(tree(left, map), tree(right, map))
    }
    let (rows, rest) = slab.as_chunks::<N>();
    debug_assert!(rest.is_empty());
    let (blocks, tail) = rows.as_chunks::<BLOCK>();
    let mut total = [0.; N];
    for block in blocks {
        total = add(total, tree(block.as_chunks::<128>().0, &map));
    }
    // A power-of-two tail has the same split points as a complete
    // block. Keep channels together for common 1024–4096 sample frames.
    if tail.len() >= 128 && tail.len().is_power_of_two() {
        total = add(total, tree(tail.as_chunks::<128>().0, &map));
    } else if !tail.is_empty() {
        for (j, value) in total.iter_mut().enumerate() {
            *value += pair(tail.len(), 0, &mut |k| map(tail[k][j].into(), j));
        }
    }
    total
}

/// Centers for adjacent columns of a tall C-order slab. Keep the origin
/// separate for variance. Each column still adds its own BLOCK-sized
/// pairwise trees in order, but neighboring trees read the same cache lines.
pub(crate) fn column_centers(
    slab: &[f64],
    rows: usize,
    cols: usize,
    start: usize,
) -> [(f64, f64); COLUMN_TILE] {
    let width = COLUMN_TILE.min(cols - start);
    let mut shifted = [None; COLUMN_TILE];
    let mut totals = [0.; COLUMN_TILE];
    for j in 0..width {
        shifted[j] = shifted_center(rows, false, &|k| slab[k * cols + start + j]);
    }
    if matches!(cols, 2 | 8) && shifted.iter().all(Option::is_none) {
        if cols == 2 {
            totals[..2].copy_from_slice(&sum_columns::<2>(slab, |x, _| x));
        } else {
            totals = sum_columns(slab, |x, _| x);
        }
    } else {
        for block in slab.chunks(BLOCK * cols) {
            let len = block.len() / cols;
            for j in 0..width {
                if shifted[j].is_none() {
                    totals[j] += pair(len, 0, &mut |k| block[k * cols + start + j]);
                }
            }
        }
    }
    std::array::from_fn(|j| {
        shifted[j].unwrap_or_else(|| {
            (
                0.,
                finish_mean(totals[j], rows, rows, |k| slab[k * cols + start + j]),
            )
        })
    })
}

/// Use the same pairwise blocks for every layout. Even when translation
/// isn't applicable, sequential accumulation can drift over a long column.
pub(crate) fn squared_deviations<T: Float>(count: usize, n: T, read: impl Fn(usize) -> T) -> T {
    let (origin, center) = shifted_center(count, false, &read)
        .unwrap_or_else(|| (T::zero(), sum(count, true, &read) / n));
    sum(count, true, |i| {
        let d = (read(i) - origin) - center;
        d * d
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adjacent_columns_preserve_each_line_tree() {
        fn check<const N: usize>() {
            let values: Vec<_> = (0..(3 * BLOCK + 129) * N)
                .map(|i| {
                    let r = i / N;
                    let j = i % N;
                    [0., 1e16, -1e16, 0.1, -0., -3.25, 1e-300, 2.][(r * 5 + j) % 8]
                        + (r % (j + 3)) as f64
                })
                .collect();
            for rows in [BLOCK + 1, BLOCK + 7, BLOCK + 8, 2 * BLOCK, 3 * BLOCK + 129] {
                let slab = &values[..rows * N];
                let centers = column_centers(slab, rows, N, 0);
                for (j, &(origin, center)) in centers.iter().take(N).enumerate() {
                    let expected = sum(rows, true, |r| slab[r * N + j]) / rows as f64;
                    assert_eq!(origin, 0.);
                    assert_eq!(center.to_bits(), expected.to_bits());
                }
            }
        }
        check::<2>();
        check::<8>();
    }

    #[test]
    fn shifted_blocks_reject_late_outliers_and_count_missing_values_once() {
        let len = 2 * BLOCK + 3;
        let mut data = vec![1e12; len];
        for pos in [8, BLOCK - 1, BLOCK, len - 1] {
            for invalid in [-1e12, f64::INFINITY, f64::NAN] {
                data[pos] = invalid;
                assert_eq!(shifted_center(len, false, &|i| data[i]), None);
                if !invalid.is_nan() {
                    assert_eq!(shifted_center(len, true, &|i| data[i]), None);
                }
            }
            data[pos] = 1e12;
        }
        data.fill(f64::NAN);
        assert_eq!(shifted_center(len, true, &|i| data[i]), None);
        data[BLOCK - 1] = 1e12;
        data[BLOCK + 1] = 1e12 + 2.;
        data[len - 1] = 1e12 + 4.;
        assert_eq!(shifted_center(len, true, &|i| data[i]), Some((1e12, 2.)));
    }

    #[test]
    fn shifted_blocks_rescale_overflowing_residuals_with_the_valid_count() {
        // Eight finite values, seven residuals of 2^1022. Their sum
        // overflows, but dividing before addition is exact here.
        let origin = 2f64.powi(1023);
        let step = origin / 2.;
        let mut values = [origin + step; 10];
        values[0] = f64::NAN;
        values[1] = origin;
        values[9] = f64::NAN;
        assert_eq!(
            shifted_center(values.len(), true, &|i| values[i]),
            Some((origin, (step / 8.) * 7.))
        );
    }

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
