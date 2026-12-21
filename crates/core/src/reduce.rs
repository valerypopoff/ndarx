// Reduction engine
//
// Supports: sum, mean, min, max, argmin, argmax, prod
// Features: axis parameter (single, multi, or all), keepdims, empty array handling
// Implementation: typed/exact integer accumulation and floating-point
// traversal with contiguous and checked-stride fast paths

use crate::accumulation::{axis_base, fast_axis, logical_offset, shifted_center, sum, sum_dense};
use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::ndarray::NdArray;
use crate::shape::{
    allocation_error, checked_byte_offset, checked_nbytes, checked_shape_size,
    try_vec_with_capacity,
};

// ---------------------------------------------------------------------------
// Contiguous fast-path helpers (P0-B)
// ---------------------------------------------------------------------------

/// Try to reinterpret a byte sub-slice as a typed slice.
/// Returns `None` if alignment requirements are not met.
#[inline]
fn try_as_f32(buf: &[u8], offset: usize, count: usize) -> Option<&[f32]> {
    let end = offset.checked_add(count.checked_mul(4)?)?;
    if end > buf.len() {
        return None;
    }
    bytemuck::try_cast_slice(&buf[offset..end]).ok()
}

#[inline]
fn try_as_i32(buf: &[u8], offset: usize, count: usize) -> Option<&[i32]> {
    let end = offset.checked_add(count.checked_mul(4)?)?;
    if end > buf.len() {
        return None;
    }
    bytemuck::try_cast_slice(&buf[offset..end]).ok()
}

#[inline]
fn try_as_i64(buf: &[u8], offset: usize, count: usize) -> Option<&[i64]> {
    let end = offset.checked_add(count.checked_mul(8)?)?;
    if end > buf.len() {
        return None;
    }
    bytemuck::try_cast_slice(&buf[offset..end]).ok()
}

#[inline]
fn try_full_as_f64(buf: &[u8]) -> Option<&[f64]> {
    bytemuck::try_cast_slice(buf).ok()
}

#[inline]
fn try_offset_in_elements(offset: usize, itemsize: usize) -> Option<isize> {
    if itemsize == 0 || !offset.is_multiple_of(itemsize) {
        return None;
    }
    isize::try_from(offset / itemsize).ok()
}

#[inline]
fn try_strides_in_elements(strides_bytes: &[isize], itemsize: usize) -> Option<Vec<isize>> {
    let itemsize_isize = isize::try_from(itemsize).ok()?;
    if itemsize_isize == 0 {
        return None;
    }
    let mut out = Vec::with_capacity(strides_bytes.len());
    for &stride in strides_bytes {
        if stride % itemsize_isize != 0 {
            return None;
        }
        out.push(stride / itemsize_isize);
    }
    Some(out)
}

#[inline]
fn checked_stride_offset(base: isize, step: usize, stride: isize) -> Option<isize> {
    let step = isize::try_from(step).ok()?;
    let delta = step.checked_mul(stride)?;
    base.checked_add(delta)
}

#[inline]
fn checked_stride_index(base: isize, step: usize, stride: isize) -> Option<usize> {
    usize::try_from(checked_stride_offset(base, step, stride)?).ok()
}

#[inline]
fn sum_f64(slice: &[f64]) -> f64 {
    sum_dense(slice)
}

#[inline]
fn nansum_f64(slice: &[f64]) -> f64 {
    sum(slice.len(), true, |i| {
        if slice[i].is_nan() {
            0.
        } else {
            slice[i]
        }
    })
}

/// Only means may translate a reduction line. Preserve the existing
/// summation order for sums and for data without a common offset.
fn shifted_mean<T: num_traits::Float>(
    op: ReduceOp,
    len: usize,
    read: impl Fn(usize) -> T,
) -> Option<T> {
    if !matches!(op, ReduceOp::Mean | ReduceOp::NanMean) {
        return None;
    }
    let (origin, offset) = shifted_center(len, op == ReduceOp::NanMean, &read)?;
    Some(origin + offset)
}

fn additive_f64(op: ReduceOp, len: usize, pairwise: bool, read: impl Fn(usize) -> f64) -> f64 {
    if let Some(mean) = shifted_mean(op, len, &read) {
        return mean;
    }
    let skip = matches!(op, ReduceOp::NanSum | ReduceOp::NanMean);
    let total = sum(len, pairwise, |i| {
        let v = read(i);
        if skip && v.is_nan() {
            0.
        } else {
            v
        }
    });
    match op {
        ReduceOp::Mean => total / len as f64,
        ReduceOp::NanMean => total / (0..len).filter(|&i| !read(i).is_nan()).count() as f64,
        _ => total,
    }
}

// Horizontal SIMD lanes can otherwise pick an earlier zero of the opposite
// sign. Arg reductions have their own first-index rule.
fn last_zero(slice: &[f64], result: f64) -> f64 {
    if result == 0. {
        slice
            .iter()
            .rev()
            .copied()
            .find(|&x| x == 0.)
            .unwrap_or(result)
    } else {
        result
    }
}

/// NaN-propagating min with 4-wide accumulator unrolling for auto-vectorization.
/// Two-pass: fast branch-free loop when no NaN, fallback with NaN check otherwise.
#[inline]
fn min_f64_nan_propagating(slice: &[f64]) -> f64 {
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    {
        if std::is_x86_feature_detected!("avx2") && slice.len() >= 8 {
            // SAFETY: guarded by runtime AVX2 feature detection.
            return unsafe { min_f64_nan_propagating_avx2(slice) };
        }
        if std::is_x86_feature_detected!("sse2") && slice.len() >= 4 {
            // SAFETY: guarded by runtime SSE2 feature detection.
            return unsafe { min_f64_nan_propagating_sse2(slice) };
        }
    }
    min_f64_nan_propagating_scalar(slice)
}

#[inline]
fn min_f64_nan_propagating_scalar(slice: &[f64]) -> f64 {
    debug_assert!(!slice.is_empty());
    let len = slice.len();

    // 4-wide accumulator for SIMD-friendly min
    let mut m0 = slice[0];
    let mut m1 = slice[0];
    let mut m2 = slice[0];
    let mut m3 = slice[0];
    let mut has_nan = m0.is_nan();
    let mut i = 1usize;
    while i + 4 <= len {
        let v0 = slice[i];
        let v1 = slice[i + 1];
        let v2 = slice[i + 2];
        let v3 = slice[i + 3];
        has_nan = has_nan || v0.is_nan() || v1.is_nan() || v2.is_nan() || v3.is_nan();
        if v0 < m0 {
            m0 = v0;
        }
        if v1 < m1 {
            m1 = v1;
        }
        if v2 < m2 {
            m2 = v2;
        }
        if v3 < m3 {
            m3 = v3;
        }
        i += 4;
    }
    let mut result = if m0 < m1 { m0 } else { m1 };
    let m23 = if m2 < m3 { m2 } else { m3 };
    if m23 < result {
        result = m23;
    }
    while i < len {
        has_nan = has_nan || slice[i].is_nan();
        if slice[i] < result {
            result = slice[i];
        }
        i += 1;
    }
    if has_nan {
        return f64::NAN;
    }
    result
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "sse2")]
unsafe fn min_f64_nan_propagating_sse2(slice: &[f64]) -> f64 {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{
        __m128d, _mm_cmpunord_pd, _mm_loadu_pd, _mm_min_pd, _mm_movemask_pd, _mm_storeu_pd,
    };
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{
        __m128d, _mm_cmpunord_pd, _mm_loadu_pd, _mm_min_pd, _mm_movemask_pd, _mm_storeu_pd,
    };

    debug_assert!(!slice.is_empty());
    let len = slice.len();
    let mut i = 0usize;
    let mut acc: __m128d = _mm_loadu_pd(slice.as_ptr());
    let mut has_nan = _mm_movemask_pd(_mm_cmpunord_pd(acc, acc)) != 0;
    i += 2;

    while i + 2 <= len {
        let v = _mm_loadu_pd(slice.as_ptr().add(i));
        if _mm_movemask_pd(_mm_cmpunord_pd(v, v)) != 0 {
            has_nan = true;
        }
        acc = _mm_min_pd(acc, v);
        i += 2;
    }

    let mut lanes = [0.0f64; 2];
    _mm_storeu_pd(lanes.as_mut_ptr(), acc);
    let mut result = if lanes[0] < lanes[1] {
        lanes[0]
    } else {
        lanes[1]
    };

    while i < len {
        has_nan = has_nan || slice[i].is_nan();
        if slice[i] < result {
            result = slice[i];
        }
        i += 1;
    }

    if has_nan {
        return f64::NAN;
    }
    result
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn max_f64_nan_propagating_avx2(slice: &[f64]) -> f64 {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{
        __m256d, _mm256_cmp_pd, _mm256_loadu_pd, _mm256_max_pd, _mm256_movemask_pd,
        _mm256_storeu_pd,
    };
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{
        __m256d, _mm256_cmp_pd, _mm256_loadu_pd, _mm256_max_pd, _mm256_movemask_pd,
        _mm256_storeu_pd,
    };

    debug_assert!(!slice.is_empty());
    let len = slice.len();
    let mut i = 0usize;
    let mut acc: __m256d = _mm256_loadu_pd(slice.as_ptr());
    let mut has_nan = _mm256_movemask_pd(_mm256_cmp_pd(acc, acc, 0x03)) != 0;
    i += 4;

    while i + 4 <= len {
        let v = _mm256_loadu_pd(slice.as_ptr().add(i));
        if _mm256_movemask_pd(_mm256_cmp_pd(v, v, 0x03)) != 0 {
            has_nan = true;
        }
        acc = _mm256_max_pd(acc, v);
        i += 4;
    }

    let mut lanes = [0.0f64; 4];
    _mm256_storeu_pd(lanes.as_mut_ptr(), acc);
    let mut result = lanes[0];
    if lanes[1] > result {
        result = lanes[1];
    }
    if lanes[2] > result {
        result = lanes[2];
    }
    if lanes[3] > result {
        result = lanes[3];
    }

    while i < len {
        has_nan = has_nan || slice[i].is_nan();
        if slice[i] > result {
            result = slice[i];
        }
        i += 1;
    }

    if has_nan {
        return f64::NAN;
    }
    result
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn min_f64_nan_propagating_avx2(slice: &[f64]) -> f64 {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{
        __m256d, _mm256_cmp_pd, _mm256_loadu_pd, _mm256_min_pd, _mm256_movemask_pd,
        _mm256_storeu_pd,
    };
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{
        __m256d, _mm256_cmp_pd, _mm256_loadu_pd, _mm256_min_pd, _mm256_movemask_pd,
        _mm256_storeu_pd,
    };

    debug_assert!(!slice.is_empty());
    let len = slice.len();
    let mut i = 0usize;
    let mut acc: __m256d = _mm256_loadu_pd(slice.as_ptr());
    let mut has_nan = _mm256_movemask_pd(_mm256_cmp_pd(acc, acc, 0x03)) != 0;
    i += 4;

    while i + 4 <= len {
        let v = _mm256_loadu_pd(slice.as_ptr().add(i));
        if _mm256_movemask_pd(_mm256_cmp_pd(v, v, 0x03)) != 0 {
            has_nan = true;
        }
        acc = _mm256_min_pd(acc, v);
        i += 4;
    }

    let mut lanes = [0.0f64; 4];
    _mm256_storeu_pd(lanes.as_mut_ptr(), acc);
    let mut result = lanes[0];
    if lanes[1] < result {
        result = lanes[1];
    }
    if lanes[2] < result {
        result = lanes[2];
    }
    if lanes[3] < result {
        result = lanes[3];
    }

    while i < len {
        has_nan = has_nan || slice[i].is_nan();
        if slice[i] < result {
            result = slice[i];
        }
        i += 1;
    }

    if has_nan {
        return f64::NAN;
    }
    result
}

/// NaN-propagating max with 4-wide accumulator unrolling.
#[inline]
fn max_f64_nan_propagating(slice: &[f64]) -> f64 {
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    {
        if std::is_x86_feature_detected!("avx2") && slice.len() >= 8 {
            // SAFETY: guarded by runtime AVX2 feature detection.
            return unsafe { max_f64_nan_propagating_avx2(slice) };
        }
        if std::is_x86_feature_detected!("sse2") && slice.len() >= 4 {
            // SAFETY: guarded by runtime SSE2 feature detection.
            return unsafe { max_f64_nan_propagating_sse2(slice) };
        }
    }
    max_f64_nan_propagating_scalar(slice)
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "sse2")]
unsafe fn max_f64_nan_propagating_sse2(slice: &[f64]) -> f64 {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{
        __m128d, _mm_cmpunord_pd, _mm_loadu_pd, _mm_max_pd, _mm_movemask_pd, _mm_storeu_pd,
    };
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{
        __m128d, _mm_cmpunord_pd, _mm_loadu_pd, _mm_max_pd, _mm_movemask_pd, _mm_storeu_pd,
    };

    debug_assert!(!slice.is_empty());
    let len = slice.len();
    let mut i = 0usize;
    let mut acc: __m128d = _mm_loadu_pd(slice.as_ptr());
    let mut has_nan = _mm_movemask_pd(_mm_cmpunord_pd(acc, acc)) != 0;
    i += 2;

    while i + 2 <= len {
        let v = _mm_loadu_pd(slice.as_ptr().add(i));
        if _mm_movemask_pd(_mm_cmpunord_pd(v, v)) != 0 {
            has_nan = true;
        }
        acc = _mm_max_pd(acc, v);
        i += 2;
    }

    let mut lanes = [0.0f64; 2];
    _mm_storeu_pd(lanes.as_mut_ptr(), acc);
    let mut result = if lanes[0] > lanes[1] {
        lanes[0]
    } else {
        lanes[1]
    };

    while i < len {
        has_nan = has_nan || slice[i].is_nan();
        if slice[i] > result {
            result = slice[i];
        }
        i += 1;
    }

    if has_nan {
        return f64::NAN;
    }
    result
}

#[inline]
fn max_f64_nan_propagating_scalar(slice: &[f64]) -> f64 {
    debug_assert!(!slice.is_empty());
    let len = slice.len();

    let mut m0 = slice[0];
    let mut m1 = slice[0];
    let mut m2 = slice[0];
    let mut m3 = slice[0];
    let mut has_nan = m0.is_nan();
    let mut i = 1usize;
    while i + 4 <= len {
        let v0 = slice[i];
        let v1 = slice[i + 1];
        let v2 = slice[i + 2];
        let v3 = slice[i + 3];
        has_nan = has_nan || v0.is_nan() || v1.is_nan() || v2.is_nan() || v3.is_nan();
        if v0 > m0 {
            m0 = v0;
        }
        if v1 > m1 {
            m1 = v1;
        }
        if v2 > m2 {
            m2 = v2;
        }
        if v3 > m3 {
            m3 = v3;
        }
        i += 4;
    }
    let mut result = if m0 > m1 { m0 } else { m1 };
    let m23 = if m2 > m3 { m2 } else { m3 };
    if m23 > result {
        result = m23;
    }
    while i < len {
        has_nan = has_nan || slice[i].is_nan();
        if slice[i] > result {
            result = slice[i];
        }
        i += 1;
    }
    if has_nan {
        return f64::NAN;
    }
    result
}

/// Contiguous fast-path reduction for all elements.
/// Returns `Some(result)` if the fast path was taken, `None` to fall back.
fn reduce_all_contiguous(op: ReduceOp, a: &NdArray) -> Option<NdarxResult<f64>> {
    let buffer_guard = a.read_buffer();
    let buf: &[u8] = &buffer_guard;
    let offset = a.offset();
    let size = a.size();
    let dtype = a.dtype();

    match dtype {
        DType::Float64 => {
            let slice = try_as_f64(buf, offset, size)?;
            Some(reduce_typed_slice_f64(op, slice))
        }
        DType::Float32 => {
            let slice = try_as_f32(buf, offset, size)?;
            Some(reduce_typed_slice_f32(op, slice))
        }
        DType::Int32 => {
            let slice = try_as_i32(buf, offset, size)?;
            Some(reduce_typed_slice_i32(op, slice))
        }
        DType::Int64 => {
            let slice = try_as_i64(buf, offset, size)?;
            Some(reduce_typed_slice_i64(op, slice))
        }
        _ => None,
    }
}

macro_rules! reduce_typed_slice_float {
    ($op:expr, $slice:expr, $sum:expr, $nansum:expr, $min:expr, $max:expr) => {{
        let slice = $slice;
        debug_assert!(!slice.is_empty());
        match $op {
            ReduceOp::Sum => Ok($sum),
            ReduceOp::Prod => {
                let mut acc = 1.0f64;
                for &v in slice {
                    acc *= v as f64;
                }
                Ok(acc)
            }
            ReduceOp::Mean => Ok($sum / slice.len() as f64),
            ReduceOp::Min => Ok($min),
            ReduceOp::Max => Ok($max),
            ReduceOp::ArgMin => {
                let mut best_val = slice[0];
                let mut best_idx: usize = 0;
                for (i, &v) in slice.iter().enumerate().skip(1) {
                    if v < best_val || (v.is_nan() && !best_val.is_nan()) {
                        best_val = v;
                        best_idx = i;
                    }
                }
                Ok(best_idx as f64)
            }
            ReduceOp::ArgMax => {
                let mut best_val = slice[0];
                let mut best_idx: usize = 0;
                for (i, &v) in slice.iter().enumerate().skip(1) {
                    if v > best_val || (v.is_nan() && !best_val.is_nan()) {
                        best_val = v;
                        best_idx = i;
                    }
                }
                Ok(best_idx as f64)
            }
            ReduceOp::NanSum => Ok($nansum + 0.0),
            ReduceOp::NanMean => {
                let count = slice.iter().filter(|v| !v.is_nan()).count();
                Ok($nansum / count as f64)
            }
            ReduceOp::NanMin => {
                let first = slice[0];
                let out = slice[1..].iter().copied().fold(first, |acc, v| {
                    if acc.is_nan() || (!v.is_nan() && v.total_cmp(&acc).is_lt()) {
                        v
                    } else {
                        acc
                    }
                });
                Ok(out as f64)
            }
            ReduceOp::NanMax => {
                let first = slice[0];
                let out = slice[1..].iter().copied().fold(first, |acc, v| {
                    if acc.is_nan() || (!v.is_nan() && v.total_cmp(&acc).is_gt()) {
                        v
                    } else {
                        acc
                    }
                });
                Ok(out as f64)
            }
        }
    }};
}

macro_rules! reduce_typed_slice_int {
    ($op:expr, $slice:expr, $acc_ty:ty) => {{
        let slice = $slice;
        debug_assert!(!slice.is_empty());
        match $op {
            ReduceOp::Sum | ReduceOp::NanSum => {
                let mut acc: $acc_ty = 0;
                for &v in slice {
                    acc += v as $acc_ty;
                }
                Ok(acc as f64)
            }
            ReduceOp::Prod => {
                let mut acc = 1.0f64;
                for &v in slice {
                    acc *= v as f64;
                }
                Ok(acc)
            }
            ReduceOp::Mean | ReduceOp::NanMean => {
                let mut acc: $acc_ty = 0;
                for &v in slice {
                    acc += v as $acc_ty;
                }
                Ok(acc as f64 / slice.len() as f64)
            }
            ReduceOp::Min | ReduceOp::NanMin => {
                let mut best = slice[0];
                for &v in &slice[1..] {
                    if v < best {
                        best = v;
                    }
                }
                Ok(best as f64)
            }
            ReduceOp::Max | ReduceOp::NanMax => {
                let mut best = slice[0];
                for &v in &slice[1..] {
                    if v > best {
                        best = v;
                    }
                }
                Ok(best as f64)
            }
            ReduceOp::ArgMin => {
                let mut best = slice[0];
                let mut idx = 0usize;
                for (i, &v) in slice.iter().enumerate().skip(1) {
                    if v < best {
                        best = v;
                        idx = i;
                    }
                }
                Ok(idx as f64)
            }
            ReduceOp::ArgMax => {
                let mut best = slice[0];
                let mut idx = 0usize;
                for (i, &v) in slice.iter().enumerate().skip(1) {
                    if v > best {
                        best = v;
                        idx = i;
                    }
                }
                Ok(idx as f64)
            }
        }
    }};
}

/// Fast-path reduction over a contiguous `&[f64]` slice.
/// Handles all reduction ops with correct NaN semantics.
fn reduce_typed_slice_f64(op: ReduceOp, slice: &[f64]) -> NdarxResult<f64> {
    if let Some(mean) = shifted_mean(op, slice.len(), |i| slice[i]) {
        return Ok(mean);
    }
    reduce_typed_slice_float!(
        op,
        slice,
        sum_f64(slice),
        nansum_f64(slice),
        last_zero(slice, min_f64_nan_propagating(slice)),
        last_zero(slice, max_f64_nan_propagating(slice))
    )
}

fn reduce_typed_slice_f32(op: ReduceOp, slice: &[f32]) -> NdarxResult<f64> {
    let sum = || {
        let mut acc = 0.0f32;
        for &v in slice {
            acc += v;
        }
        acc as f64
    };
    let nansum = || {
        let mut acc = 0.0f32;
        for &v in slice {
            if !v.is_nan() {
                acc += v;
            }
        }
        acc as f64
    };
    let min = || {
        let mut best = slice[0];
        for &v in &slice[1..] {
            if v <= best || v.is_nan() {
                best = v;
            }
        }
        best as f64
    };
    let max = || {
        let mut best = slice[0];
        for &v in &slice[1..] {
            if v >= best || v.is_nan() {
                best = v;
            }
        }
        best as f64
    };
    reduce_typed_slice_float!(op, slice, sum(), nansum(), min(), max())
}

fn reduce_typed_slice_i32(op: ReduceOp, slice: &[i32]) -> NdarxResult<f64> {
    reduce_typed_slice_int!(op, slice, i64)
}

fn reduce_typed_slice_i64(op: ReduceOp, slice: &[i64]) -> NdarxResult<f64> {
    reduce_typed_slice_int!(op, slice, i128)
}

// ---------------------------------------------------------------------------
// Parallel full-reduction fast path (P1-B)
// ---------------------------------------------------------------------------

#[cfg(feature = "parallel")]
use crate::tuning::{
    PARALLEL_REDUCE_ALL_ARGMINMAX_MIN_ELEMS, PARALLEL_REDUCE_ALL_MINMAX_MIN_ELEMS,
    PARALLEL_REDUCE_ALL_MIN_ELEMS, PARALLEL_REDUCE_CHUNK_ELEMS,
};

#[cfg(feature = "parallel")]
#[inline]
fn should_use_parallel_reduce_all(
    op: ReduceOp,
    dtype: DType,
    is_c_contiguous: bool,
    size: usize,
) -> bool {
    if !is_c_contiguous || dtype != DType::Float64 {
        return false;
    }

    let enough_elements = match op {
        ReduceOp::ArgMin | ReduceOp::ArgMax => size >= PARALLEL_REDUCE_ALL_ARGMINMAX_MIN_ELEMS,
        ReduceOp::Min | ReduceOp::Max => size >= PARALLEL_REDUCE_ALL_MINMAX_MIN_ELEMS,
        ReduceOp::Sum | ReduceOp::Mean | ReduceOp::Prod | ReduceOp::NanSum => {
            size >= PARALLEL_REDUCE_ALL_MIN_ELEMS
        }
        _ => false,
    };

    // A one-worker pool cannot amortize scheduling with concurrent work. Check
    // eligibility first so small or unsupported reductions do not initialize
    // the global Rayon pool just to discover its worker count.
    enough_elements && rayon::current_num_threads() > 1
}

#[cfg(feature = "parallel")]
#[inline]
fn argmin_prefers_candidate(
    cand_val: f64,
    cand_idx: usize,
    best_val: f64,
    best_idx: usize,
) -> bool {
    let cand_nan = cand_val.is_nan();
    let best_nan = best_val.is_nan();
    if cand_nan != best_nan {
        return cand_nan;
    }
    if cand_val < best_val {
        return true;
    }
    if cand_val > best_val {
        return false;
    }
    cand_idx < best_idx
}

#[cfg(feature = "parallel")]
#[inline]
fn argmax_prefers_candidate(
    cand_val: f64,
    cand_idx: usize,
    best_val: f64,
    best_idx: usize,
) -> bool {
    let cand_nan = cand_val.is_nan();
    let best_nan = best_val.is_nan();
    if cand_nan != best_nan {
        return cand_nan;
    }
    if cand_val > best_val {
        return true;
    }
    if cand_val < best_val {
        return false;
    }
    cand_idx < best_idx
}

/// Parallel contiguous reduction for very large arrays.
/// Uses rayon to split the work across threads.
#[cfg(feature = "parallel")]
fn reduce_all_contiguous_parallel(op: ReduceOp, a: &NdArray) -> Option<NdarxResult<f64>> {
    let buffer_guard = a.read_buffer();
    let buf: &[u8] = &buffer_guard;
    let offset = a.offset();
    let size = a.size();

    if a.dtype() != DType::Float64 {
        return None;
    }

    let slice = try_as_f64(buf, offset, size)?;

    use rayon::prelude::*;

    match op {
        ReduceOp::Sum | ReduceOp::Mean | ReduceOp::NanSum => {
            if let Some(mean) = shifted_mean(op, size, |i| slice[i]) {
                return Some(Ok(mean));
            }
            // Independent inner blocks, ordered outer fold. Bound scratch
            // regardless of the array size or the Rayon worker count.
            use crate::accumulation::BLOCK;
            let mut partials = [0.; 64];
            let mut total = 0.;
            for batch in slice.chunks(BLOCK * partials.len()) {
                let outputs = &mut partials[..batch.len().div_ceil(BLOCK)];
                outputs
                    .par_iter_mut()
                    .zip(batch.par_chunks(BLOCK))
                    .for_each(|(out, chunk)| {
                        *out = if op == ReduceOp::NanSum {
                            nansum_f64(chunk)
                        } else {
                            sum_f64(chunk)
                        };
                    });
                for &value in outputs.iter() {
                    total += value;
                }
            }
            Some(Ok(if op == ReduceOp::Mean {
                total / size as f64
            } else {
                total
            }))
        }
        ReduceOp::Prod => Some(Ok(slice.par_iter().copied().product())),
        ReduceOp::Min => {
            let result = slice
                .par_chunks(PARALLEL_REDUCE_CHUNK_ELEMS)
                .map(min_f64_nan_propagating)
                .reduce(
                    || f64::INFINITY,
                    |a, b| {
                        if a.is_nan() || b.is_nan() {
                            f64::NAN
                        } else if b < a {
                            b
                        } else {
                            a
                        }
                    },
                );
            Some(Ok(last_zero(slice, result)))
        }
        ReduceOp::Max => {
            let result = slice
                .par_chunks(PARALLEL_REDUCE_CHUNK_ELEMS)
                .map(max_f64_nan_propagating)
                .reduce(
                    || f64::NEG_INFINITY,
                    |a, b| {
                        if a.is_nan() || b.is_nan() {
                            f64::NAN
                        } else if b > a {
                            b
                        } else {
                            a
                        }
                    },
                );
            Some(Ok(last_zero(slice, result)))
        }
        ReduceOp::ArgMin => {
            let best = slice
                .par_chunks(PARALLEL_REDUCE_CHUNK_ELEMS)
                .enumerate()
                .map(|(chunk_i, chunk)| {
                    let base = chunk_i * PARALLEL_REDUCE_CHUNK_ELEMS;
                    let mut best_val = chunk[0];
                    let mut best_idx = base;
                    for (i, &v) in chunk.iter().enumerate().skip(1) {
                        let idx = base + i;
                        if argmin_prefers_candidate(v, idx, best_val, best_idx) {
                            best_val = v;
                            best_idx = idx;
                        }
                    }
                    (best_val, best_idx)
                })
                .reduce_with(|a, b| {
                    if argmin_prefers_candidate(b.0, b.1, a.0, a.1) {
                        b
                    } else {
                        a
                    }
                })?;
            Some(Ok(best.1 as f64))
        }
        ReduceOp::ArgMax => {
            let best = slice
                .par_chunks(PARALLEL_REDUCE_CHUNK_ELEMS)
                .enumerate()
                .map(|(chunk_i, chunk)| {
                    let base = chunk_i * PARALLEL_REDUCE_CHUNK_ELEMS;
                    let mut best_val = chunk[0];
                    let mut best_idx = base;
                    for (i, &v) in chunk.iter().enumerate().skip(1) {
                        let idx = base + i;
                        if argmax_prefers_candidate(v, idx, best_val, best_idx) {
                            best_val = v;
                            best_idx = idx;
                        }
                    }
                    (best_val, best_idx)
                })
                .reduce_with(|a, b| {
                    if argmax_prefers_candidate(b.0, b.1, a.0, a.1) {
                        b
                    } else {
                        a
                    }
                })?;
            Some(Ok(best.1 as f64))
        }
        _ => None, // ArgMin, ArgMax, NanMean, NanMin, NanMax need sequential logic
    }
}

// ---------------------------------------------------------------------------
// Contiguous axis-reduction fast paths (P1-B)
// ---------------------------------------------------------------------------

/// Contiguous fast path for axis reduction.
///
/// For C-contiguous Float64 and Float32 arrays:
/// - Reducing last axis: rows are contiguous chunks — use SIMD-friendly iter
/// - Reducing axis 0 of 2D (Float64 only): column-wise reduction
///
/// Returns `Some(reduced_f64_values)` if the fast path was taken, `None` to fall
/// back to the generic strided loop.
fn reduce_axis_contiguous(
    op: ReduceOp,
    a: &NdArray,
    axis: usize,
    axis_len: usize,
    out_size: usize,
) -> Option<NdarxResult<Vec<f64>>> {
    if !a.is_c_contiguous() {
        return None;
    }

    let dtype = a.dtype();
    let ndim = a.ndim();
    let buffer_guard = a.read_buffer();
    let buf: &[u8] = &buffer_guard;
    let offset = a.offset();
    let size = a.size();

    match dtype {
        DType::Float64 => {
            let slice = try_as_f64(buf, offset, size)?;

            // Case 1: Reducing the last axis — rows are contiguous chunks
            if axis == ndim - 1 {
                let mut results = match try_vec_with_capacity(out_size, "contiguous reduction") {
                    Ok(results) => results,
                    Err(error) => return Some(Err(error)),
                };

                #[cfg(feature = "parallel")]
                if out_size > 1000 {
                    use rayon::prelude::*;
                    results.resize(out_size, 0.0);
                    let reduction: NdarxResult<()> = results
                        .par_iter_mut()
                        .zip(slice.par_chunks_exact(axis_len))
                        .try_for_each(|(output, chunk)| {
                            *output = reduce_typed_slice_f64(op, chunk)?;
                            Ok(())
                        });
                    return Some(reduction.map(|()| results));
                }

                for chunk in slice.chunks_exact(axis_len) {
                    match reduce_typed_slice_f64(op, chunk) {
                        Ok(v) => results.push(v),
                        Err(e) => return Some(Err(e)),
                    }
                }
                return Some(Ok(results));
            }

            // Case 2: Reducing axis 0 of a 2D array — column-wise reduction
            if axis == 0 && ndim == 2 {
                let cols = a.shape()[1];
                return reduce_axis0_2d_f64(op, slice, axis_len, cols);
            }

            None
        }
        DType::Float32 => {
            let slice = try_as_f32(buf, offset, size)?;

            // Reducing the last axis — rows are contiguous f32 chunks
            if axis == ndim - 1 {
                let mut results = match try_vec_with_capacity(out_size, "contiguous reduction") {
                    Ok(results) => results,
                    Err(error) => return Some(Err(error)),
                };

                #[cfg(feature = "parallel")]
                if out_size > 1000 {
                    use rayon::prelude::*;
                    results.resize(out_size, 0.0);
                    let reduction: NdarxResult<()> = results
                        .par_iter_mut()
                        .zip(slice.par_chunks_exact(axis_len))
                        .try_for_each(|(output, chunk)| {
                            *output = reduce_typed_slice_f32(op, chunk)?;
                            Ok(())
                        });
                    return Some(reduction.map(|()| results));
                }

                for chunk in slice.chunks_exact(axis_len) {
                    match reduce_typed_slice_f32(op, chunk) {
                        Ok(v) => results.push(v),
                        Err(e) => return Some(Err(e)),
                    }
                }
                return Some(Ok(results));
            }

            None
        }
        _ => None,
    }
}

/// Mean of columns of a private dense snapshot, optionally squaring on
/// read. Preserve the shifted mean and pairwise grouping of axis reductions.
pub fn snapshot_means(a: &NdArray, square: bool) -> NdarxResult<Vec<f64>> {
    if a.dtype() != DType::Float64 || !a.is_c_contiguous() || a.ndim() != 2 || a.offset() != 0 {
        return Err(NdarxError::ValueError("invalid mean input".into()));
    }
    let width = a.shape()[1];
    let storage = a.read_buffer();
    let data = try_as_f64(&storage, a.offset(), a.size())
        .ok_or_else(|| NdarxError::ValueError("invalid mean storage".into()))?;
    column_means(data, width, square)
}

/// Reduce a centered four-feature projection directly into two energies.
/// Bound scratch to one reduction leaf. The ordinary score kernel remains
/// authoritative for backends with a different contraction order.
pub fn sensor_energy(a: &NdArray, center: &[f64], weights: &[f64]) -> NdarxResult<Vec<f64>> {
    let ordinary = || column_means(&crate::blas::centered_product(a, center, weights)?, 2, true);
    if a.dtype() != DType::Float64
        || a.ndim() != 2
        || !a.is_c_contiguous()
        || a.shape()[1] != 4
        || a.shape()[0] < 256
        || center.len() != 4
        || weights.len() != 8
    {
        return Err(NdarxError::ValueError("invalid sensor projection".into()));
    }
    #[cfg(all(
        target_arch = "x86_64",
        feature = "faer-matmul",
        not(feature = "openblas")
    ))]
    let fused = std::is_x86_feature_detected!("fma") && std::is_x86_feature_detected!("avx2");
    // Match centered_product's ARM64 GEMM contraction only above the
    // nano-gemm cutoff. The leaf then needs just 128 rows of scratch.
    #[cfg(all(
        target_arch = "aarch64",
        feature = "faer-matmul",
        not(feature = "openblas")
    ))]
    let fused = a.shape()[0] >= 32768 / 8;
    #[cfg(not(all(
        any(target_arch = "x86_64", target_arch = "aarch64"),
        feature = "faer-matmul",
        not(feature = "openblas")
    )))]
    let fused = false;
    if !fused && !cfg!(target_arch = "wasm32") {
        return ordinary();
    }
    let storage = a.read_buffer();
    let data = try_as_f64(&storage, a.offset(), a.size())
        .ok_or_else(|| NdarxError::ValueError("invalid projection storage".into()))?;
    let rows = data.as_chunks::<4>().0;
    let center = [center[0], center[1], center[2], center[3]];
    let w = weights.as_chunks::<2>().0;
    let weights = [w[0], w[1], w[2], w[3]];
    let mut sums = [0.; 2];
    for block in rows.chunks(crate::accumulation::BLOCK) {
        let partial = energy_tree(block, &center, &weights, fused);
        sums[0] += partial[0];
        sums[1] += partial[1];
    }
    // Preserve translated means for near-constant energy, including an
    // overflowing residual sum. Ordinary signals reject the shift early.
    Ok((0..2)
        .map(|j| {
            shifted_mean(ReduceOp::Mean, rows.len(), |i| {
                let v = sensor_score(&rows[i], &center, &weights, j, fused);
                v * v
            })
            .unwrap_or(sums[j] / rows.len() as f64)
        })
        .collect())
}

#[inline(always)]
fn sensor_score(
    row: &[f64; 4],
    center: &[f64; 4],
    w: &[[f64; 2]; 4],
    j: usize,
    fused: bool,
) -> f64 {
    let mut score = 0.;
    for k in 0..4 {
        let x = row[k] - center[k];
        score = if fused {
            x.mul_add(w[k][j], score)
        } else {
            score + x * w[k][j]
        };
    }
    score
}

#[inline(always)]
fn energy_leaf(rows: &[[f64; 4]], center: &[f64; 4], w: &[[f64; 2]; 4], fused: bool) -> [f64; 2] {
    let mut values = [[0.; 128]; 2];
    for (i, row) in rows.iter().enumerate() {
        for (j, lane) in values.iter_mut().enumerate() {
            let z = sensor_score(row, center, w, j, fused);
            lane[i] = z * z;
        }
    }
    std::array::from_fn(|j| crate::accumulation::pair(rows.len(), 0, &mut |i| values[j][i]))
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2,fma")]
fn energy_fma(rows: &[[f64; 4]], center: &[f64; 4], w: &[[f64; 2]; 4]) -> [f64; 2] {
    energy_leaf(rows, center, w, true)
}

fn energy_tree(rows: &[[f64; 4]], center: &[f64; 4], w: &[[f64; 2]; 4], fused: bool) -> [f64; 2] {
    if rows.len() > 128 {
        let (a, b) = rows.split_at(rows.len() / 16 * 8);
        let left = energy_tree(a, center, w, fused);
        let right = energy_tree(b, center, w, fused);
        return [left[0] + right[0], left[1] + right[1]];
    }
    #[cfg(target_arch = "x86_64")]
    if fused {
        // SAFETY: sensor_energy checks AVX2 and FMA before setting fused.
        return unsafe { energy_fma(rows, center, w) };
    }
    energy_leaf(rows, center, w, fused)
}

/// Same grouping for private score buffers as for native arrays.
pub fn column_means(data: &[f64], width: usize, square: bool) -> NdarxResult<Vec<f64>> {
    if !(1..=16).contains(&width) || data.is_empty() || !data.len().is_multiple_of(width) {
        return Err(NdarxError::ValueError("invalid mean dimensions".into()));
    }
    let rows = data.len() / width;
    Ok((0..width)
        .map(|j| {
            additive_f64(ReduceOp::Mean, rows, true, |i| {
                let value = data[i * width + j];
                if square {
                    value * value
                } else {
                    value
                }
            })
        })
        .collect())
}

/// Finish neighboring columns while the same rows are still hot. Each
/// column keeps its own 8192-row tree and rounding order, including tails.
fn dense_column_means(
    op: ReduceOp,
    slab: &[f64],
    rows: usize,
    cols: usize,
    mut emit: impl FnMut(f64),
) {
    use crate::accumulation::{column_centers, BLOCK, COLUMN_TILE};
    if rows <= BLOCK || cols == 1 || op == ReduceOp::NanMean {
        for col in 0..cols {
            emit(additive_f64(op, rows, true, |k| slab[k * cols + col]));
        }
        return;
    }

    for start in (0..cols).step_by(COLUMN_TILE) {
        let centers = column_centers(slab, rows, cols, start);
        for &(origin, center) in &centers[..COLUMN_TILE.min(cols - start)] {
            // Untranslated means can underflow to negative zero.
            emit(if origin == 0. {
                center
            } else {
                origin + center
            });
        }
    }
}

// For narrow rows a fixed-size accumulator lets the compiler keep the
// extrema in registers. Combine consecutive ranges in row order, so
// the last equal value and the last NaN (including its payload) win.
fn column_extrema(slice: &[f64], acc: &mut [f64], take: impl Fn(f64, f64) -> bool) {
    fn fixed<const N: usize>(slice: &[f64], take: impl Fn(f64, f64) -> bool) -> [f64; N] {
        let (rows, tail) = slice.as_chunks::<N>();
        debug_assert!(tail.is_empty());
        let combine = |left: &[f64; N], right: &[f64; N]| {
            std::array::from_fn(|j| {
                if take(right[j], left[j]) {
                    right[j]
                } else {
                    left[j]
                }
            })
        };
        let mut best = rows[0];
        // Only one comparison per four rows depends on the running best.
        let (groups, rest) = rows[1..].as_chunks::<4>();
        for [a, b, c, d] in groups {
            let group = combine(&combine(a, b), &combine(c, d));
            best = combine(&best, &group);
        }
        for row in rest {
            best = combine(&best, row);
        }
        best
    }

    match acc.len() {
        2 => acc.copy_from_slice(&fixed::<2>(slice, take)),
        4 => acc.copy_from_slice(&fixed::<4>(slice, take)),
        8 => acc.copy_from_slice(&fixed::<8>(slice, take)),
        cols => {
            for row in slice[cols..].chunks_exact(cols) {
                for (a, &v) in acc.iter_mut().zip(row) {
                    if take(v, *a) {
                        *a = v;
                    }
                }
            }
        }
    }
}

/// Column-wise reduction for C-contiguous 2D f64 arrays (reduce axis 0).
///
/// Iterates through rows sequentially (cache-friendly) and accumulates
/// each column independently.
fn reduce_axis0_2d_f64(
    op: ReduceOp,
    slice: &[f64],
    rows: usize,
    cols: usize,
) -> Option<NdarxResult<Vec<f64>>> {
    // Only handle the common ops in the fast path
    match op {
        ReduceOp::Sum | ReduceOp::Min | ReduceOp::Max | ReduceOp::Prod => {}
        ReduceOp::NanSum | ReduceOp::NanMin | ReduceOp::NanMax => {}
        _ => return None, // Means use pairwise lines. Arg reductions track indices.
    }

    let mut acc = match try_vec_with_capacity(cols, "axis-0 reduction") {
        Ok(acc) => acc,
        Err(error) => return Some(Err(error)),
    };
    acc.extend_from_slice(&slice[..cols]);

    match op {
        ReduceOp::Sum => {
            for r in 1..rows {
                let row = &slice[r * cols..(r + 1) * cols];
                for (a, &v) in acc.iter_mut().zip(row.iter()) {
                    *a += v;
                }
            }
        }
        ReduceOp::Min => column_extrema(slice, &mut acc, |v, a| (v <= a) | v.is_nan()),
        ReduceOp::Max => column_extrema(slice, &mut acc, |v, a| (v >= a) | v.is_nan()),
        ReduceOp::Prod => {
            for r in 1..rows {
                let row = &slice[r * cols..(r + 1) * cols];
                for (a, &v) in acc.iter_mut().zip(row.iter()) {
                    *a *= v;
                }
            }
        }
        ReduceOp::NanSum => {
            // Re-initialize: treat NaN as 0
            for a in acc.iter_mut() {
                if a.is_nan() {
                    *a = 0.0;
                }
            }
            for r in 1..rows {
                let row = &slice[r * cols..(r + 1) * cols];
                for (a, &v) in acc.iter_mut().zip(row.iter()) {
                    if !v.is_nan() {
                        *a += v;
                    }
                }
            }
        }
        ReduceOp::NanMin => {
            for r in 1..rows {
                let row = &slice[r * cols..(r + 1) * cols];
                for (a, &v) in acc.iter_mut().zip(row.iter()) {
                    if a.is_nan() || (!v.is_nan() && v.total_cmp(a).is_lt()) {
                        *a = v;
                    }
                }
            }
        }
        ReduceOp::NanMax => {
            for r in 1..rows {
                let row = &slice[r * cols..(r + 1) * cols];
                for (a, &v) in acc.iter_mut().zip(row.iter()) {
                    if a.is_nan() || (!v.is_nan() && v.total_cmp(a).is_gt()) {
                        *a = v;
                    }
                }
            }
        }
        _ => return None,
    }

    Some(Ok(acc))
}

#[inline]
fn reduce_line_strided_f64(
    op: ReduceOp,
    slice: &[f64],
    base: isize,
    stride: isize,
    len: usize,
) -> Option<f64> {
    if len == 0 {
        return None;
    }

    let first_idx = checked_stride_index(base, 0, stride)?;
    let first = *slice.get(first_idx)?;

    match op {
        ReduceOp::Sum => {
            let mut acc = first;
            for i in 1..len {
                let idx = checked_stride_index(base, i, stride)?;
                acc += *slice.get(idx)?;
            }
            Some(acc)
        }
        ReduceOp::Prod => {
            let mut acc = first;
            for i in 1..len {
                let idx = checked_stride_index(base, i, stride)?;
                acc *= *slice.get(idx)?;
            }
            Some(acc)
        }
        ReduceOp::Mean => {
            let mut acc = first;
            for i in 1..len {
                let idx = checked_stride_index(base, i, stride)?;
                acc += *slice.get(idx)?;
            }
            Some(acc / len as f64)
        }
        ReduceOp::Min => {
            let mut best = first;
            for i in 1..len {
                let idx = checked_stride_index(base, i, stride)?;
                let v = *slice.get(idx)?;
                if v <= best || v.is_nan() {
                    best = v;
                }
            }
            Some(best)
        }
        ReduceOp::Max => {
            let mut best = first;
            for i in 1..len {
                let idx = checked_stride_index(base, i, stride)?;
                let v = *slice.get(idx)?;
                if v >= best || v.is_nan() {
                    best = v;
                }
            }
            Some(best)
        }
        ReduceOp::ArgMin => {
            let mut best = first;
            let mut best_idx = 0usize;
            for i in 1..len {
                let idx = checked_stride_index(base, i, stride)?;
                let v = *slice.get(idx)?;
                if v < best || (v.is_nan() && !best.is_nan()) {
                    best = v;
                    best_idx = i;
                }
            }
            Some(best_idx as f64)
        }
        ReduceOp::ArgMax => {
            let mut best = first;
            let mut best_idx = 0usize;
            for i in 1..len {
                let idx = checked_stride_index(base, i, stride)?;
                let v = *slice.get(idx)?;
                if v > best || (v.is_nan() && !best.is_nan()) {
                    best = v;
                    best_idx = i;
                }
            }
            Some(best_idx as f64)
        }
        ReduceOp::NanSum => {
            let mut acc = if first.is_nan() { 0.0 } else { first };
            for i in 1..len {
                let idx = checked_stride_index(base, i, stride)?;
                let v = *slice.get(idx)?;
                if !v.is_nan() {
                    acc += v;
                }
            }
            Some(acc + 0.0)
        }
        ReduceOp::NanMean => {
            let mut acc = 0.0f64;
            let mut count = 0usize;
            if !first.is_nan() {
                acc += first;
                count += 1;
            }
            for i in 1..len {
                let idx = checked_stride_index(base, i, stride)?;
                let v = *slice.get(idx)?;
                if !v.is_nan() {
                    acc += v;
                    count += 1;
                }
            }
            if count == 0 {
                Some(f64::NAN)
            } else {
                Some(acc / count as f64)
            }
        }
        ReduceOp::NanMin => {
            let mut best = first;
            for i in 1..len {
                let idx = checked_stride_index(base, i, stride)?;
                let v = *slice.get(idx)?;
                if best.is_nan() || (!v.is_nan() && v.total_cmp(&best).is_lt()) {
                    best = v;
                }
            }
            Some(best)
        }
        ReduceOp::NanMax => {
            let mut best = first;
            for i in 1..len {
                let idx = checked_stride_index(base, i, stride)?;
                let v = *slice.get(idx)?;
                if best.is_nan() || (!v.is_nan() && v.total_cmp(&best).is_gt()) {
                    best = v;
                }
            }
            Some(best)
        }
    }
}

/// Fast path for 2-D Float64 axis reductions on non-C-contiguous arrays.
///
/// Handles common high-impact layouts:
/// - transposed views (F-contiguous)
/// - strided row/column slices
fn reduce_axis2d_strided_f64(
    op: ReduceOp,
    a: &NdArray,
    axis: usize,
) -> Option<NdarxResult<Vec<f64>>> {
    if a.ndim() != 2 || a.dtype() != DType::Float64 || a.is_c_contiguous() {
        return None;
    }
    if axis > 1 {
        return None;
    }

    let shape = a.shape();
    let rows = shape[0];
    let cols = shape[1];
    let (line_len, out_len) = if axis == 0 {
        (rows, cols)
    } else {
        (cols, rows)
    };
    if line_len == 0 {
        return None;
    }

    let itemsize = DType::Float64.itemsize();
    let base = try_offset_in_elements(a.offset(), itemsize)?;
    let strides = try_strides_in_elements(a.strides_bytes(), itemsize)?;
    if strides.len() != 2 {
        return None;
    }
    let row_stride = strides[0];
    let col_stride = strides[1];
    let buffer = a.read_buffer();
    let slice = try_full_as_f64(&buffer)?;

    let mut values = match try_vec_with_capacity(out_len, "strided reduction") {
        Ok(values) => values,
        Err(error) => return Some(Err(error)),
    };
    if axis == 0 {
        for c in 0..cols {
            let line_base = checked_stride_offset(base, c, col_stride)?;
            let v = reduce_line_strided_f64(op, slice, line_base, row_stride, rows)?;
            values.push(v);
        }
    } else {
        for r in 0..rows {
            let line_base = checked_stride_offset(base, r, row_stride)?;
            let v = reduce_line_strided_f64(op, slice, line_base, col_stride, cols)?;
            values.push(v);
        }
    }

    Some(Ok(values))
}

/// Supported reduction operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReduceOp {
    Sum,
    Mean,
    Min,
    Max,
    ArgMin,
    ArgMax,
    Prod,
    NanSum,
    NanMean,
    NanMin,
    NanMax,
}

/// Options for reduction operations.
#[derive(Debug, Clone, Default)]
pub struct ReduceOptions {
    /// Axis or axes to reduce along. None = reduce all axes.
    pub axis: Option<Vec<usize>>,
    /// Whether to keep the reduced dimensions with size 1.
    pub keepdims: bool,
    /// Optional output dtype override.
    pub dtype: Option<DType>,
}

// ---------------------------------------------------------------------------
// Element decode helper (reused from ufunc pattern)
// ---------------------------------------------------------------------------

use crate::codec::{decode_element, encode_element, try_as_f64};
use std::cmp::Ordering;

#[inline]
#[allow(clippy::expect_used)]
fn read_element(buffer: &[u8], byte_offset: usize, dtype: DType) -> f64 {
    let itemsize = dtype.itemsize();
    let end = byte_offset
        .checked_add(itemsize)
        .expect("reduce decode invariant violated: byte offset overflow");
    let bytes = buffer
        .get(byte_offset..end)
        .expect("reduce decode invariant violated: element byte range out of bounds");
    decode_element(bytes, dtype)
}

#[derive(Clone, Copy, Debug)]
enum ExactReductionInteger {
    Signed(i128),
    Unsigned(u128),
}

impl ExactReductionInteger {
    fn checked_add(self, other: Self) -> Option<Self> {
        match (self, other) {
            (Self::Signed(a), Self::Signed(b)) => a.checked_add(b).map(Self::Signed),
            (Self::Unsigned(a), Self::Unsigned(b)) => a.checked_add(b).map(Self::Unsigned),
            _ => None,
        }
    }

    fn checked_mul(self, other: Self) -> Option<Self> {
        match (self, other) {
            (Self::Signed(a), Self::Signed(b)) => a.checked_mul(b).map(Self::Signed),
            (Self::Unsigned(a), Self::Unsigned(b)) => a.checked_mul(b).map(Self::Unsigned),
            _ => None,
        }
    }

    fn compare(self, other: Self) -> Ordering {
        match (self, other) {
            (Self::Signed(a), Self::Signed(b)) => a.cmp(&b),
            (Self::Unsigned(a), Self::Unsigned(b)) => a.cmp(&b),
            (Self::Signed(a), Self::Unsigned(_)) if a < 0 => Ordering::Less,
            (Self::Signed(a), Self::Unsigned(b)) => (a as u128).cmp(&b),
            (Self::Unsigned(_), Self::Signed(b)) if b < 0 => Ordering::Greater,
            (Self::Unsigned(a), Self::Signed(b)) => a.cmp(&(b as u128)),
        }
    }

    fn to_safe_f64(self, operation: &'static str) -> NdarxResult<f64> {
        const MAX_SAFE: i128 = 9_007_199_254_740_991;
        match self {
            Self::Signed(value) if (-MAX_SAFE..=MAX_SAFE).contains(&value) => Ok(value as f64),
            Self::Unsigned(value) if value <= MAX_SAFE as u128 => Ok(value as f64),
            _ => Err(NdarxError::IntegerReductionRange { operation }),
        }
    }

    fn to_f64(self) -> f64 {
        match self {
            Self::Signed(value) => value as f64,
            Self::Unsigned(value) => value as f64,
        }
    }
}

#[derive(Clone, Copy, Debug)]
enum ExactReductionValue {
    Integer(ExactReductionInteger),
    Float(f64),
}

#[inline]
fn is_integer_reduction_input(dtype: DType) -> bool {
    dtype.is_integer() || dtype.is_bool()
}

#[inline]
fn reduction_operation_name(op: ReduceOp) -> &'static str {
    match op {
        ReduceOp::Sum => "integer sum",
        ReduceOp::Mean => "integer mean",
        ReduceOp::Min => "integer minimum",
        ReduceOp::Max => "integer maximum",
        ReduceOp::ArgMin => "integer argmin",
        ReduceOp::ArgMax => "integer argmax",
        ReduceOp::Prod => "integer product",
        ReduceOp::NanSum => "integer nansum",
        ReduceOp::NanMean => "integer nanmean",
        ReduceOp::NanMin => "integer nanmin",
        ReduceOp::NanMax => "integer nanmax",
    }
}

fn read_exact_reduction_integer(
    buffer: &[u8],
    byte_offset: usize,
    dtype: DType,
) -> NdarxResult<ExactReductionInteger> {
    let end = byte_offset.checked_add(dtype.itemsize()).ok_or_else(|| {
        NdarxError::InternalError("integer reduction byte offset overflow".to_string())
    })?;
    let bytes = buffer.get(byte_offset..end).ok_or_else(|| {
        NdarxError::InternalError("integer reduction byte range out of bounds".to_string())
    })?;
    let value = match dtype {
        DType::Bool => ExactReductionInteger::Unsigned(u128::from(bytes[0] != 0)),
        DType::Int8 => ExactReductionInteger::Signed(i128::from(bytes[0] as i8)),
        DType::Uint8 => ExactReductionInteger::Unsigned(u128::from(bytes[0])),
        DType::Int16 => {
            let mut raw = [0u8; 2];
            raw.copy_from_slice(bytes);
            ExactReductionInteger::Signed(i128::from(i16::from_ne_bytes(raw)))
        }
        DType::Uint16 => {
            let mut raw = [0u8; 2];
            raw.copy_from_slice(bytes);
            ExactReductionInteger::Unsigned(u128::from(u16::from_ne_bytes(raw)))
        }
        DType::Int32 => {
            let mut raw = [0u8; 4];
            raw.copy_from_slice(bytes);
            ExactReductionInteger::Signed(i128::from(i32::from_ne_bytes(raw)))
        }
        DType::Uint32 => {
            let mut raw = [0u8; 4];
            raw.copy_from_slice(bytes);
            ExactReductionInteger::Unsigned(u128::from(u32::from_ne_bytes(raw)))
        }
        DType::Int64 => {
            let mut raw = [0u8; 8];
            raw.copy_from_slice(bytes);
            ExactReductionInteger::Signed(i128::from(i64::from_ne_bytes(raw)))
        }
        DType::Uint64 => {
            let mut raw = [0u8; 8];
            raw.copy_from_slice(bytes);
            ExactReductionInteger::Unsigned(u128::from(u64::from_ne_bytes(raw)))
        }
        _ => {
            return Err(NdarxError::InternalError(format!(
                "non-integer dtype {dtype} reached integer reduction"
            )))
        }
    };
    Ok(value)
}

fn reduce_exact_integer_values<F>(
    op: ReduceOp,
    len: usize,
    mut read: F,
) -> NdarxResult<ExactReductionValue>
where
    F: FnMut(usize) -> NdarxResult<ExactReductionInteger>,
{
    debug_assert!(len > 0);
    let operation = reduction_operation_name(op);
    let first = read(0)?;
    match op {
        ReduceOp::Sum | ReduceOp::NanSum => {
            let mut acc = first;
            for index in 1..len {
                acc = acc
                    .checked_add(read(index)?)
                    .ok_or(NdarxError::IntegerReductionRange { operation })?;
            }
            Ok(ExactReductionValue::Integer(acc))
        }
        ReduceOp::Prod => {
            let mut acc = first;
            for index in 1..len {
                acc = acc
                    .checked_mul(read(index)?)
                    .ok_or(NdarxError::IntegerReductionRange { operation })?;
            }
            Ok(ExactReductionValue::Integer(acc))
        }
        ReduceOp::Mean | ReduceOp::NanMean => {
            let mut acc = first;
            for index in 1..len {
                acc = acc
                    .checked_add(read(index)?)
                    .ok_or(NdarxError::IntegerReductionRange { operation })?;
            }
            Ok(ExactReductionValue::Float(acc.to_f64() / len as f64))
        }
        ReduceOp::Min | ReduceOp::NanMin => {
            let mut best = first;
            for index in 1..len {
                let candidate = read(index)?;
                if candidate.compare(best) == Ordering::Less {
                    best = candidate;
                }
            }
            Ok(ExactReductionValue::Integer(best))
        }
        ReduceOp::Max | ReduceOp::NanMax => {
            let mut best = first;
            for index in 1..len {
                let candidate = read(index)?;
                if candidate.compare(best) == Ordering::Greater {
                    best = candidate;
                }
            }
            Ok(ExactReductionValue::Integer(best))
        }
        ReduceOp::ArgMin | ReduceOp::ArgMax => {
            let mut best = first;
            let mut best_index = 0usize;
            for index in 1..len {
                let candidate = read(index)?;
                let ordering = candidate.compare(best);
                let preferred = if matches!(op, ReduceOp::ArgMin) {
                    ordering == Ordering::Less
                } else {
                    ordering == Ordering::Greater
                };
                if preferred {
                    best = candidate;
                    best_index = index;
                }
            }
            Ok(ExactReductionValue::Integer(
                ExactReductionInteger::Unsigned(best_index as u128),
            ))
        }
    }
}

fn exact_reduction_to_scalar(
    value: ExactReductionValue,
    operation: &'static str,
) -> NdarxResult<f64> {
    match value {
        ExactReductionValue::Integer(value) => value.to_safe_f64(operation),
        ExactReductionValue::Float(value) => Ok(value),
    }
}

fn integer_dtype_bounds(dtype: DType) -> Option<(i128, u128)> {
    match dtype {
        DType::Bool => Some((0, 1)),
        DType::Int8 => Some((i8::MIN as i128, i8::MAX as u128)),
        DType::Int16 => Some((i16::MIN as i128, i16::MAX as u128)),
        DType::Int32 => Some((i32::MIN as i128, i32::MAX as u128)),
        DType::Int64 => Some((i64::MIN as i128, i64::MAX as u128)),
        DType::Uint8 => Some((0, u8::MAX as u128)),
        DType::Uint16 => Some((0, u16::MAX as u128)),
        DType::Uint32 => Some((0, u32::MAX as u128)),
        DType::Uint64 => Some((0, u64::MAX as u128)),
        _ => None,
    }
}

fn encode_exact_reduction_value(
    value: ExactReductionValue,
    dtype: DType,
    operation: &'static str,
    out: &mut Vec<u8>,
) -> NdarxResult<()> {
    let ExactReductionValue::Integer(integer) = value else {
        if let ExactReductionValue::Float(value) = value {
            encode_element(value, dtype, out);
        }
        return Ok(());
    };

    if let Some((minimum, maximum)) = integer_dtype_bounds(dtype) {
        let in_range = match integer {
            ExactReductionInteger::Signed(value) => {
                value >= minimum && (value < 0 || (value as u128) <= maximum)
            }
            ExactReductionInteger::Unsigned(value) => value <= maximum,
        };
        if !in_range {
            return Err(NdarxError::IntegerReductionRange { operation });
        }
        match dtype {
            DType::Bool | DType::Int8 | DType::Uint8 => {
                let byte = match integer {
                    ExactReductionInteger::Signed(value) => value as u8,
                    ExactReductionInteger::Unsigned(value) => value as u8,
                };
                out.push(byte);
            }
            DType::Int16 | DType::Uint16 => {
                let value = match integer {
                    ExactReductionInteger::Signed(value) => value as u16,
                    ExactReductionInteger::Unsigned(value) => value as u16,
                };
                out.extend_from_slice(&value.to_ne_bytes());
            }
            DType::Int32 | DType::Uint32 => {
                let value = match integer {
                    ExactReductionInteger::Signed(value) => value as u32,
                    ExactReductionInteger::Unsigned(value) => value as u32,
                };
                out.extend_from_slice(&value.to_ne_bytes());
            }
            DType::Int64 | DType::Uint64 => {
                let value = match integer {
                    ExactReductionInteger::Signed(value) => value as u64,
                    ExactReductionInteger::Unsigned(value) => value as u64,
                };
                out.extend_from_slice(&value.to_ne_bytes());
            }
            _ => {
                return Err(NdarxError::InternalError(format!(
                    "non-integer dtype {dtype} reached exact integer encoding"
                )))
            }
        }
        return Ok(());
    }

    encode_element(integer.to_f64(), dtype, out);
    Ok(())
}

#[inline]
#[allow(clippy::panic)]
fn strided_offset(indices: &[usize], strides: &[isize], base_offset: usize) -> usize {
    match checked_byte_offset(strides, base_offset, indices, "reduction traversal") {
        Ok(offset) => offset,
        Err(error) => panic!("invalid reduction traversal invariant: {error}"),
    }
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
// Identity values for empty reductions
// ---------------------------------------------------------------------------

fn reduction_identity(op: ReduceOp) -> NdarxResult<f64> {
    match op {
        ReduceOp::Sum | ReduceOp::NanSum => Ok(0.0),
        ReduceOp::Prod => Ok(1.0),
        ReduceOp::Mean => Err(NdarxError::ValueError("mean of empty slice".to_string())),
        // NumPy returns NaN for nanmean on empty inputs/slices (with a warning).
        // We do not surface warnings, but we preserve the value semantics.
        ReduceOp::NanMean => Ok(f64::NAN),
        ReduceOp::Min => Err(NdarxError::ValueError(
            "zero-size array reduction operation minimum has no identity".to_string(),
        )),
        ReduceOp::NanMin => Err(NdarxError::ValueError(
            "zero-size array reduction operation fmin has no identity".to_string(),
        )),
        ReduceOp::Max => Err(NdarxError::ValueError(
            "zero-size array reduction operation maximum has no identity".to_string(),
        )),
        ReduceOp::NanMax => Err(NdarxError::ValueError(
            "zero-size array reduction operation fmax has no identity".to_string(),
        )),
        ReduceOp::ArgMin => Err(NdarxError::ValueError(
            "attempt to get argmin of an empty sequence".to_string(),
        )),
        ReduceOp::ArgMax => Err(NdarxError::ValueError(
            "attempt to get argmax of an empty sequence".to_string(),
        )),
    }
}

// ---------------------------------------------------------------------------
// Determine result dtype for reductions
// ---------------------------------------------------------------------------

fn reduce_result_dtype(op: ReduceOp, input_dtype: DType, override_dtype: Option<DType>) -> DType {
    if let Some(dt) = override_dtype {
        return dt;
    }
    match op {
        ReduceOp::Sum | ReduceOp::Prod | ReduceOp::NanSum => {
            // NumPy upcasts small ints to int64/uint64 for sum/prod
            match input_dtype {
                DType::Bool | DType::Int8 | DType::Int16 | DType::Int32 => DType::Int64,
                DType::Uint8 | DType::Uint16 | DType::Uint32 => DType::Uint64,
                other => other,
            }
        }
        ReduceOp::Mean | ReduceOp::NanMean => {
            // Mean always returns float
            if input_dtype.is_complex() || input_dtype == DType::Float32 {
                input_dtype
            } else {
                DType::Float64
            }
        }
        ReduceOp::Min | ReduceOp::Max | ReduceOp::NanMin | ReduceOp::NanMax => input_dtype,
        ReduceOp::ArgMin | ReduceOp::ArgMax => DType::Int64,
    }
}

// ---------------------------------------------------------------------------
// Full reduction (all axes)
// ---------------------------------------------------------------------------

fn reduce_f32_values(
    op: ReduceOp,
    count: usize,
    pairwise: bool,
    value: impl Fn(usize) -> f32,
) -> NdarxResult<f32> {
    debug_assert!(count > 0);
    if let Some(mean) = shifted_mean(op, count, &value) {
        return Ok(mean);
    }
    match op {
        ReduceOp::Sum => Ok(sum(count, pairwise, value)),
        ReduceOp::Mean => Ok(sum(count, pairwise, value) / count as f32),
        ReduceOp::NanSum | ReduceOp::NanMean => {
            let mut valid = 0usize;
            for i in 0..count {
                valid += usize::from(!value(i).is_nan());
            }
            let total = sum(count, pairwise, |i| {
                let v = value(i);
                if v.is_nan() {
                    0.
                } else {
                    v
                }
            });
            Ok(if op == ReduceOp::NanMean {
                total / valid as f32
            } else {
                total
            })
        }
        ReduceOp::Prod => {
            let mut product = 1.0f32;
            for i in 0..count {
                product *= value(i);
            }
            Ok(product)
        }
        ReduceOp::Min | ReduceOp::Max | ReduceOp::NanMin | ReduceOp::NanMax => {
            let skip_nan = matches!(op, ReduceOp::NanMin | ReduceOp::NanMax);
            let minimum = matches!(op, ReduceOp::Min | ReduceOp::NanMin);
            let mut best = value(0);
            for i in 1..count {
                let v = value(i);
                if (skip_nan && best.is_nan())
                    || (!skip_nan && v.is_nan())
                    || (!v.is_nan()
                        && if skip_nan {
                            !best.is_nan()
                                && if minimum {
                                    v.total_cmp(&best).is_lt()
                                } else {
                                    v.total_cmp(&best).is_gt()
                                }
                        } else if minimum {
                            v <= best
                        } else {
                            v >= best
                        })
                {
                    best = v;
                }
            }
            Ok(best)
        }
        _ => Err(NdarxError::ValueError(
            "Float32 index reductions use the existing index kernel".to_string(),
        )),
    }
}

fn reduce_all_exact_integer(op: ReduceOp, a: &NdArray) -> NdarxResult<ExactReductionValue> {
    let size = a.size();
    debug_assert!(size > 0);
    debug_assert!(is_integer_reduction_input(a.dtype()));

    let buffer = a.read_buffer();
    let offset = a.offset();
    let dtype = a.dtype();
    let shape = a.shape();
    // Whole-mask counts and existence checks are order independent. Bool
    // occupies one byte, and every nonzero representation means true.
    if dtype == DType::Bool && (a.is_c_contiguous() || a.is_f_contiguous()) {
        let bytes = &buffer[offset..offset + size];
        let value = match op {
            ReduceOp::Sum => Some(bytes.iter().filter(|&&b| b != 0).count()),
            ReduceOp::Max => Some(usize::from(bytes.iter().any(|&b| b != 0))),
            ReduceOp::Min => Some(usize::from(!bytes.contains(&0))),
            _ => None,
        };
        if let Some(n) = value {
            return Ok(ExactReductionValue::Integer(
                ExactReductionInteger::Unsigned(n as u128),
            ));
        }
    }
    let strides = a.strides_bytes();
    let mut indices = vec![0usize; shape.len()];
    reduce_exact_integer_values(op, size, |flat_index| {
        if flat_index > 0 && !shape.is_empty() {
            increment_indices(&mut indices, shape);
        }
        let byte_offset = if shape.is_empty() {
            offset
        } else {
            strided_offset(&indices, strides, offset)
        };
        read_exact_reduction_integer(&buffer, byte_offset, dtype)
    })
}

fn reduce_all_value(op: ReduceOp, a: &NdArray) -> NdarxResult<ExactReductionValue> {
    if a.size() == 0 {
        return reduction_identity(op).map(ExactReductionValue::Float);
    }
    if is_integer_reduction_input(a.dtype()) {
        return reduce_all_exact_integer(op, a);
    }
    reduce_all_float(op, a).map(ExactReductionValue::Float)
}

/// Reduce all non-integer elements to a single scalar value.
fn reduce_all_float(op: ReduceOp, a: &NdArray) -> NdarxResult<f64> {
    let size = a.size();
    debug_assert!(size > 0);
    debug_assert!(!is_integer_reduction_input(a.dtype()));

    let offset = a.offset();
    let dtype = a.dtype();
    let shape = a.shape();
    let strides = a.strides_bytes();
    let ndim = a.ndim();

    if dtype == DType::Float32 && !matches!(op, ReduceOp::ArgMin | ReduceOp::ArgMax) {
        let buffer = a.read_buffer();
        let dense = a.is_c_contiguous() || a.is_f_contiguous();
        if dense && matches!(op, ReduceOp::Sum | ReduceOp::Mean) {
            if let Some(values) = try_as_f32(&buffer, offset, size) {
                if let Some(mean) = shifted_mean(op, size, |i| values[i]) {
                    return Ok(f64::from(mean));
                }
                let total = sum_dense(values);
                return Ok(f64::from(if op == ReduceOp::Mean {
                    total / size as f32
                } else {
                    total
                }));
            }
        }
        return reduce_f32_values(op, size, true, |i| {
            let at = if dense {
                offset + i * 4
            } else {
                logical_offset(a, i)
            };
            crate::float32::read(&buffer, at)
        })
        .map(f64::from);
    }

    if ndim == 0 {
        // For ArgMin/ArgMax, the only element is at index 0
        if matches!(op, ReduceOp::ArgMin | ReduceOp::ArgMax) {
            return Ok(0.0);
        }
        let buffer_guard = a.read_buffer();
        let v = read_element(&buffer_guard, offset, dtype);
        return match op {
            ReduceOp::NanSum => Ok(if v.is_nan() { 0.0 } else { v }),
            _ => Ok(v),
        };
    }

    // --- Parallel contiguous fast path (P1-B) ---
    // Require enough work and multiple workers to amortize Rayon scheduling.
    #[cfg(feature = "parallel")]
    if should_use_parallel_reduce_all(op, dtype, a.is_c_contiguous(), size) {
        if let Some(result) = reduce_all_contiguous_parallel(op, a) {
            return result;
        }
    }

    // --- Contiguous fast path (P0-B) ---
    // For C-contiguous arrays, bypass the strided decode loop and operate
    // directly on typed slices. LLVM auto-vectorizes iter().sum() etc.
    if a.is_c_contiguous() {
        if let Some(result) = reduce_all_contiguous(op, a) {
            return result;
        }
    }

    let buffer_guard = a.read_buffer();
    let buf: &[u8] = &buffer_guard;

    if dtype == DType::Float64
        && matches!(
            op,
            ReduceOp::Sum | ReduceOp::Mean | ReduceOp::NanSum | ReduceOp::NanMean
        )
    {
        let dense = a.is_c_contiguous() || a.is_f_contiguous();
        return Ok(additive_f64(op, size, true, |i| {
            let at = if dense {
                offset + i * 8
            } else {
                logical_offset(a, i)
            };
            read_element(buf, at, dtype)
        }));
    }

    let mut indices = vec![0usize; ndim];
    let first_val = read_element(buf, strided_offset(&indices, strides, offset), dtype);

    match op {
        ReduceOp::Sum => {
            let mut acc = first_val;
            while increment_indices(&mut indices, shape) {
                acc += read_element(buf, strided_offset(&indices, strides, offset), dtype);
            }
            Ok(acc)
        }
        ReduceOp::Prod => {
            let mut acc = first_val;
            while increment_indices(&mut indices, shape) {
                acc *= read_element(buf, strided_offset(&indices, strides, offset), dtype);
            }
            Ok(acc)
        }
        ReduceOp::Mean => {
            let mut acc = first_val;
            while increment_indices(&mut indices, shape) {
                acc += read_element(buf, strided_offset(&indices, strides, offset), dtype);
            }
            Ok(acc / size as f64)
        }
        ReduceOp::Min => {
            let mut acc = first_val;
            while increment_indices(&mut indices, shape) {
                let v = read_element(buf, strided_offset(&indices, strides, offset), dtype);
                if v <= acc || v.is_nan() {
                    acc = v;
                }
            }
            Ok(acc)
        }
        ReduceOp::Max => {
            let mut acc = first_val;
            while increment_indices(&mut indices, shape) {
                let v = read_element(buf, strided_offset(&indices, strides, offset), dtype);
                if v >= acc || v.is_nan() {
                    acc = v;
                }
            }
            Ok(acc)
        }
        ReduceOp::ArgMin => {
            let mut best_val = first_val;
            let mut best_idx: usize = 0;
            let mut flat: usize = 1;
            while increment_indices(&mut indices, shape) {
                let v = read_element(buf, strided_offset(&indices, strides, offset), dtype);
                if v < best_val || (v.is_nan() && !best_val.is_nan()) {
                    best_val = v;
                    best_idx = flat;
                }
                flat += 1;
            }
            Ok(best_idx as f64)
        }
        ReduceOp::ArgMax => {
            let mut best_val = first_val;
            let mut best_idx: usize = 0;
            let mut flat: usize = 1;
            while increment_indices(&mut indices, shape) {
                let v = read_element(buf, strided_offset(&indices, strides, offset), dtype);
                if v > best_val || (v.is_nan() && !best_val.is_nan()) {
                    best_val = v;
                    best_idx = flat;
                }
                flat += 1;
            }
            Ok(best_idx as f64)
        }
        ReduceOp::NanSum => {
            let mut acc = if first_val.is_nan() { 0.0 } else { first_val };
            while increment_indices(&mut indices, shape) {
                let v = read_element(buf, strided_offset(&indices, strides, offset), dtype);
                if !v.is_nan() {
                    acc += v;
                }
            }
            Ok(acc)
        }
        ReduceOp::NanMean => {
            let mut acc = if first_val.is_nan() { 0.0 } else { first_val };
            let mut count: usize = if first_val.is_nan() { 0 } else { 1 };
            while increment_indices(&mut indices, shape) {
                let v = read_element(buf, strided_offset(&indices, strides, offset), dtype);
                if !v.is_nan() {
                    acc += v;
                    count += 1;
                }
            }
            if count == 0 {
                // All NaN → NumPy returns NaN (with warning)
                Ok(f64::NAN)
            } else {
                Ok(acc / count as f64)
            }
        }
        ReduceOp::NanMin => {
            // Skip NaN values; if all NaN, return NaN (with warning in NumPy)
            let mut acc = first_val;
            while increment_indices(&mut indices, shape) {
                let v = read_element(buf, strided_offset(&indices, strides, offset), dtype);
                if acc.is_nan() || (!v.is_nan() && v.total_cmp(&acc).is_lt()) {
                    acc = v;
                }
            }
            Ok(acc)
        }
        ReduceOp::NanMax => {
            let mut acc = first_val;
            while increment_indices(&mut indices, shape) {
                let v = read_element(buf, strided_offset(&indices, strides, offset), dtype);
                if acc.is_nan() || (!v.is_nan() && v.total_cmp(&acc).is_gt()) {
                    acc = v;
                }
            }
            Ok(acc)
        }
    }
}

/// Reduce ALL elements to a JavaScript-compatible scalar value.
fn reduce_all(op: ReduceOp, a: &NdArray) -> NdarxResult<f64> {
    exact_reduction_to_scalar(reduce_all_value(op, a)?, reduction_operation_name(op))
}

// ---------------------------------------------------------------------------
// Single-axis reduction
// ---------------------------------------------------------------------------

fn reduce_axis_exact_integer(
    op: ReduceOp,
    a: &NdArray,
    axis: usize,
    axis_len: usize,
    out_shape: Vec<usize>,
    out_size: usize,
    result_dtype: DType,
    out_nbytes: usize,
) -> NdarxResult<NdArray> {
    let mut out_buffer = Vec::new();
    out_buffer
        .try_reserve_exact(out_nbytes)
        .map_err(|error| allocation_error("integer reduction", out_nbytes, error))?;
    let buffer = a.read_buffer();
    let offset = a.offset();
    let dtype = a.dtype();
    let strides = a.strides_bytes();
    let ndim = a.ndim();
    let mut out_indices = vec![0usize; out_shape.len()];
    let operation = reduction_operation_name(op);

    for _ in 0..out_size {
        let mut in_indices = Vec::with_capacity(ndim);
        let mut output_axis = 0usize;
        for dimension in 0..ndim {
            if dimension == axis {
                in_indices.push(0);
            } else {
                in_indices.push(out_indices[output_axis]);
                output_axis += 1;
            }
        }

        let value = reduce_exact_integer_values(op, axis_len, |axis_index| {
            in_indices[axis] = axis_index;
            let byte_offset = strided_offset(&in_indices, strides, offset);
            read_exact_reduction_integer(&buffer, byte_offset, dtype)
        })?;
        encode_exact_reduction_value(value, result_dtype, operation, &mut out_buffer)?;

        if !out_indices.is_empty() {
            increment_indices(&mut out_indices, &out_shape);
        }
    }

    NdArray::try_from_contiguous_output(out_buffer, out_shape, result_dtype)
}

/// Reduce along a single axis, producing an (ndim-1)-dimensional result.
fn reduce_axis(
    op: ReduceOp,
    a: &NdArray,
    axis: usize,
    override_dtype: Option<DType>,
) -> NdarxResult<NdArray> {
    reduce_axis_with_order(op, a, axis, override_dtype, None)
}

fn reduce_axis_with_order(
    op: ReduceOp,
    a: &NdArray,
    axis: usize,
    override_dtype: Option<DType>,
    pairwise_order: Option<bool>,
) -> NdarxResult<NdArray> {
    let shape = a.shape();
    let ndim = a.ndim();

    if axis >= ndim {
        return Err(NdarxError::AxisError { axis, ndim });
    }

    let axis_len = shape[axis];

    // Build output shape: remove the reduced axis
    let mut out_shape: Vec<usize> = Vec::with_capacity(ndim - 1);
    for (i, &s) in shape.iter().enumerate() {
        if i != axis {
            out_shape.push(s);
        }
    }

    // Handle empty axis
    let out_size = checked_shape_size(&out_shape, "reduction output")?;

    if axis_len == 0 {
        // Empty reduction along this axis
        let identity = reduction_identity(op)?;
        let result_dtype = reduce_result_dtype(op, a.dtype(), override_dtype);
        let itemsize = result_dtype.itemsize();
        let out_nbytes = checked_nbytes(&out_shape, itemsize, "reduction output")?;
        let mut buffer = try_vec_with_capacity::<u8>(out_nbytes, "reduction output")?;
        for _ in 0..out_size {
            encode_element(identity, result_dtype, &mut buffer);
        }
        return NdArray::try_from_contiguous_output(buffer, out_shape, result_dtype);
    }

    let result_dtype = reduce_result_dtype(op, a.dtype(), override_dtype);
    let itemsize = result_dtype.itemsize();
    let out_nbytes = checked_nbytes(&out_shape, itemsize, "reduction output")?;
    if out_size == 0 {
        return NdArray::try_from_contiguous_output(Vec::new(), out_shape, result_dtype);
    }

    if is_integer_reduction_input(a.dtype()) {
        return reduce_axis_exact_integer(
            op,
            a,
            axis,
            axis_len,
            out_shape,
            out_size,
            result_dtype,
            out_nbytes,
        );
    }

    // Means and variance use pairwise groups even down slow axes. Sums
    // retain the original layout's NumPy grouping across the owning copy.
    let mean = matches!(op, ReduceOp::Mean | ReduceOp::NanMean);
    let pairwise = mean || pairwise_order.unwrap_or_else(|| fast_axis(a, axis));
    if a.dtype() == DType::Float32 && !matches!(op, ReduceOp::ArgMin | ReduceOp::ArgMax) {
        let input = a.read_buffer();
        let stride = a.strides_bytes()[axis];
        let mut output = try_vec_with_capacity::<u8>(out_nbytes, "Float32 axis reduction")?;
        for i in 0..out_size {
            let base = axis_base(a, axis, i) as isize;
            let value = reduce_f32_values(op, axis_len, pairwise, |k| {
                crate::float32::read(&input, (base + k as isize * stride) as usize)
            })?;
            encode_element(f64::from(value), result_dtype, &mut output);
        }
        return NdArray::try_from_contiguous_output(output, out_shape, result_dtype);
    }

    if a.dtype() == DType::Float64
        && matches!(
            op,
            ReduceOp::Sum | ReduceOp::Mean | ReduceOp::NanSum | ReduceOp::NanMean
        )
    {
        // Keep the row-wise and column-wise dense loops when their order
        // already agrees with the source. A normalized transpose can flip it.
        if !a.is_c_contiguous() || pairwise != (axis == ndim - 1) {
            let input = a.read_buffer();
            let mut output = try_vec_with_capacity::<u8>(out_nbytes, "Float64 axis reduction")?;
            // Each C-order slab is an axis_len × inner matrix. Check the
            // span once and read typed columns with the same pairwise tree
            // and shifted center as the byte reader below.
            if mean && a.is_c_contiguous() {
                if let Some(values) = try_as_f64(&input, a.offset(), a.size()) {
                    let inner = checked_shape_size(&shape[axis + 1..], "mean inner span")?;
                    for slab in values.chunks_exact(axis_len * inner) {
                        dense_column_means(op, slab, axis_len, inner, |value| {
                            encode_element(value, result_dtype, &mut output);
                        });
                    }
                    return NdArray::try_from_contiguous_output(output, out_shape, result_dtype);
                }
            }
            let stride = a.strides_bytes()[axis];
            for i in 0..out_size {
                let base = axis_base(a, axis, i) as isize;
                let value = additive_f64(op, axis_len, pairwise, |k| {
                    read_element(
                        &input,
                        (base + k as isize * stride) as usize,
                        DType::Float64,
                    )
                });
                encode_element(value, result_dtype, &mut output);
            }
            return NdArray::try_from_contiguous_output(output, out_shape, result_dtype);
        }
    }

    // --- Contiguous axis-reduction fast path (P1-B) ---
    if let Some(result) = reduce_axis_contiguous(op, a, axis, axis_len, out_size) {
        let values = result?;
        let mut out_buffer = try_vec_with_capacity::<u8>(out_nbytes, "reduction output")?;
        for &v in &values {
            encode_element(v, result_dtype, &mut out_buffer);
        }
        return NdArray::try_from_contiguous_output(out_buffer, out_shape, result_dtype);
    }

    // --- Non-contiguous 2-D Float64 axis fast path (P1-C) ---
    if let Some(result) = reduce_axis2d_strided_f64(op, a, axis) {
        let values = result?;
        let mut out_buffer = try_vec_with_capacity::<u8>(out_nbytes, "reduction output")?;
        for &v in &values {
            encode_element(v, result_dtype, &mut out_buffer);
        }
        return NdArray::try_from_contiguous_output(out_buffer, out_shape, result_dtype);
    }

    let mut out_buffer = try_vec_with_capacity::<u8>(out_nbytes, "reduction output")?;

    let buffer_guard = a.read_buffer();
    let buf: &[u8] = &buffer_guard;
    let offset = a.offset();
    let dtype = a.dtype();
    let strides = a.strides_bytes();

    // Iterate over all output positions
    let out_ndim = out_shape.len();
    let mut out_indices = vec![0usize; out_ndim];

    for _ in 0..out_size {
        // Map output indices back to input indices (inserting axis dimension)
        let mut in_indices = Vec::with_capacity(ndim);
        let mut oi = 0;
        for d in 0..ndim {
            if d == axis {
                in_indices.push(0); // placeholder for reduction axis
            } else {
                in_indices.push(out_indices[oi]);
                oi += 1;
            }
        }

        // Reduce along the axis
        in_indices[axis] = 0;
        let first_off = strided_offset(&in_indices, strides, offset);
        let first_val = read_element(buf, first_off, dtype);

        let reduced = match op {
            ReduceOp::Sum => {
                let mut acc = first_val;
                for k in 1..axis_len {
                    in_indices[axis] = k;
                    acc += read_element(buf, strided_offset(&in_indices, strides, offset), dtype);
                }
                acc
            }
            ReduceOp::Prod => {
                let mut acc = first_val;
                for k in 1..axis_len {
                    in_indices[axis] = k;
                    acc *= read_element(buf, strided_offset(&in_indices, strides, offset), dtype);
                }
                acc
            }
            ReduceOp::Mean => {
                let mut acc = first_val;
                for k in 1..axis_len {
                    in_indices[axis] = k;
                    acc += read_element(buf, strided_offset(&in_indices, strides, offset), dtype);
                }
                acc / axis_len as f64
            }
            ReduceOp::Min => {
                let mut acc = first_val;
                for k in 1..axis_len {
                    in_indices[axis] = k;
                    let v = read_element(buf, strided_offset(&in_indices, strides, offset), dtype);
                    if v <= acc || v.is_nan() {
                        acc = v;
                    }
                }
                acc
            }
            ReduceOp::Max => {
                let mut acc = first_val;
                for k in 1..axis_len {
                    in_indices[axis] = k;
                    let v = read_element(buf, strided_offset(&in_indices, strides, offset), dtype);
                    if v >= acc || v.is_nan() {
                        acc = v;
                    }
                }
                acc
            }
            ReduceOp::ArgMin => {
                let mut best_val = first_val;
                let mut best_k: usize = 0;
                for k in 1..axis_len {
                    in_indices[axis] = k;
                    let v = read_element(buf, strided_offset(&in_indices, strides, offset), dtype);
                    if v < best_val || (v.is_nan() && !best_val.is_nan()) {
                        best_val = v;
                        best_k = k;
                    }
                }
                best_k as f64
            }
            ReduceOp::ArgMax => {
                let mut best_val = first_val;
                let mut best_k: usize = 0;
                for k in 1..axis_len {
                    in_indices[axis] = k;
                    let v = read_element(buf, strided_offset(&in_indices, strides, offset), dtype);
                    if v > best_val || (v.is_nan() && !best_val.is_nan()) {
                        best_val = v;
                        best_k = k;
                    }
                }
                best_k as f64
            }
            ReduceOp::NanSum => {
                let mut acc = if first_val.is_nan() { 0.0 } else { first_val };
                for k in 1..axis_len {
                    in_indices[axis] = k;
                    let v = read_element(buf, strided_offset(&in_indices, strides, offset), dtype);
                    if !v.is_nan() {
                        acc += v;
                    }
                }
                acc
            }
            ReduceOp::NanMean => {
                let mut acc = if first_val.is_nan() { 0.0 } else { first_val };
                let mut count: usize = if first_val.is_nan() { 0 } else { 1 };
                for k in 1..axis_len {
                    in_indices[axis] = k;
                    let v = read_element(buf, strided_offset(&in_indices, strides, offset), dtype);
                    if !v.is_nan() {
                        acc += v;
                        count += 1;
                    }
                }
                if count == 0 {
                    f64::NAN
                } else {
                    acc / count as f64
                }
            }
            ReduceOp::NanMin => {
                let mut acc = first_val;
                for k in 1..axis_len {
                    in_indices[axis] = k;
                    let v = read_element(buf, strided_offset(&in_indices, strides, offset), dtype);
                    if acc.is_nan() || (!v.is_nan() && v.total_cmp(&acc).is_lt()) {
                        acc = v;
                    }
                }
                acc
            }
            ReduceOp::NanMax => {
                let mut acc = first_val;
                for k in 1..axis_len {
                    in_indices[axis] = k;
                    let v = read_element(buf, strided_offset(&in_indices, strides, offset), dtype);
                    if acc.is_nan() || (!v.is_nan() && v.total_cmp(&acc).is_gt()) {
                        acc = v;
                    }
                }
                acc
            }
        };

        encode_element(reduced, result_dtype, &mut out_buffer);
        if !out_indices.is_empty() {
            increment_indices(&mut out_indices, &out_shape);
        }
    }

    NdArray::try_from_contiguous_output(out_buffer, out_shape, result_dtype)
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/// Perform a full reduction (all axes) returning a scalar f64.
pub fn reduce_to_scalar(op: ReduceOp, a: &NdArray) -> NdarxResult<f64> {
    reduce_all(op, a)
}

/// Perform a reduction, returning an NdArray.
/// If axis is None, reduces all axes to a 0-d scalar array.
/// If keepdims is true, reduced axes are kept with size 1.
pub fn reduce(op: ReduceOp, a: &NdArray, opts: &ReduceOptions) -> NdarxResult<NdArray> {
    match &opts.axis {
        None => {
            // Full reduction -> 0-d or keepdims
            let result_dtype = reduce_result_dtype(op, a.dtype(), opts.dtype);
            let itemsize = result_dtype.itemsize();
            let mut buffer = Vec::with_capacity(itemsize);
            let value = reduce_all_value(op, a)?;
            encode_exact_reduction_value(
                value,
                result_dtype,
                reduction_operation_name(op),
                &mut buffer,
            )?;

            if opts.keepdims {
                // Keep all dims as size 1
                let out_shape: Vec<usize> = a.shape().iter().map(|_| 1).collect();
                NdArray::try_from_contiguous_output(buffer, out_shape, result_dtype)
            } else {
                // 0-d scalar
                NdArray::try_from_contiguous_output(buffer, vec![], result_dtype)
            }
        }
        Some(axes) => {
            if axes.is_empty() {
                // No-op axis tuple: values/shapes are preserved, but dtype semantics
                // of the reduction op still apply (e.g. sum int32 -> int64).
                if matches!(op, ReduceOp::ArgMin | ReduceOp::ArgMax) {
                    return Err(NdarxError::ValueError(
                        "argmin/argmax do not support an empty axis tuple".to_string(),
                    ));
                }
                let result_dtype = reduce_result_dtype(op, a.dtype(), opts.dtype);
                if result_dtype == a.dtype() {
                    return Ok(a.clone());
                }
                return a.astype(result_dtype);
            }

            // Validate axes
            let ndim = a.ndim();
            for &ax in axes {
                if ax >= ndim {
                    return Err(NdarxError::AxisError { axis: ax, ndim });
                }
            }

            // Multi-axis: reduce in descending order to avoid axis renumbering
            let mut sorted_axes = axes.clone();
            sorted_axes.sort_unstable();
            if sorted_axes.windows(2).any(|w| w[0] == w[1]) {
                return Err(NdarxError::ValueError(
                    "duplicate value in 'axis'".to_string(),
                ));
            }

            // Reduce one axis at a time (descending order).
            // Keep C-order normalization: the borrowed-input prototype passed
            // numeric tests but did not pass the long-lived native memory soak.
            // Retain the original fast-axis order for floating-point sums.
            let pairwise_order = (matches!(a.dtype(), DType::Float32 | DType::Float64)
                && sorted_axes.len() == 1)
                .then(|| fast_axis(a, sorted_axes[0]));
            let mut current = a.clone();
            for &ax in sorted_axes.iter().rev() {
                current = if pairwise_order.is_some() {
                    reduce_axis_with_order(op, &current, ax, opts.dtype, pairwise_order)?
                } else {
                    reduce_axis(op, &current, ax, opts.dtype)?
                };
            }

            if opts.keepdims {
                // Insert size-1 dims back at the reduced positions
                let mut out_shape = current.shape().to_vec();
                for &ax in &sorted_axes {
                    out_shape.insert(ax, 1);
                }
                let reshaped =
                    current.reshape(&out_shape.iter().map(|&s| s as isize).collect::<Vec<_>>())?;
                return Ok(reshaped);
            }

            Ok(current)
        }
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::codec::decode_element_checked;

    fn arr_1d(data: &[f64]) -> NdArray {
        NdArray::from_f64_vec(data, &[data.len()], DType::Float64).unwrap()
    }

    #[test]
    fn column_extrema_keep_last_ties_and_nan_payloads() {
        for cols in [1, 2, 3, 4, 7, 8, 9] {
            for rows in [1, 2, 4, 5, 6, 7, 8, 9, 17, 131, 8193] {
                let mut data = vec![0.; rows * cols];
                for (r, row) in data.chunks_exact_mut(cols).enumerate() {
                    for (j, value) in row.iter_mut().enumerate() {
                        *value = match j % 4 {
                            0 if r % 2 == 0 => -0.,
                            0 => 0.,
                            1 if r % 3 == 0 => f64::from_bits(0x7ff8_0000_0000_0001 + r as u64),
                            2 if r == 1 => f64::INFINITY,
                            3 if r + 1 == rows => f64::NEG_INFINITY,
                            _ => ((r * 37 + j) % 29) as f64 - 14.,
                        };
                    }
                }
                let array = NdArray::from_f64_vec(&data, &[rows, cols], DType::Float64).unwrap();
                for op in [ReduceOp::Min, ReduceOp::Max] {
                    let result = reduce_axis(op, &array, 0, None).unwrap();
                    for j in 0..cols {
                        let mut expected = data[j];
                        for r in 1..rows {
                            let x = data[r * cols + j];
                            if x.is_nan()
                                || (op == ReduceOp::Min && x <= expected)
                                || (op == ReduceOp::Max && x >= expected)
                            {
                                expected = x;
                            }
                        }
                        assert_eq!(result.item(&[j]).unwrap().to_bits(), expected.to_bits());
                    }
                }
            }
        }
    }

    #[test]
    fn dense_column_means_match_packed_lines_across_slabs() {
        // An offset C-order view, two different slabs and a partial final
        // pairwise block exercise both the typed base and the row stride.
        let rows = crate::accumulation::BLOCK + 131;
        let cols = 10;
        let mut data = Vec::new();
        for slab in 0..3 {
            for row in 0..rows {
                let i = row + slab;
                data.extend_from_slice(&[
                    [1e16, 1., -1e16, 3.][i % 4],
                    1e16 + (i % 2) as f64 * 2.,
                    if i % 3 == 0 {
                        f64::NAN
                    } else {
                        1e12 + (i % 7) as f64
                    },
                    f64::NAN,
                    if row == rows - 1 { f64::INFINITY } else { 2. },
                    // The mean underflows to -0. Adding a zero origin would lose its sign.
                    if row == 0 { -f64::from_bits(1) } else { 0. },
                    (row * (slab + 1)) as f64,
                    1e16,
                    (row % 13) as f64 - 6.,
                    1e12 + (i % 11) as f64,
                ]);
            }
        }
        let owner = NdArray::from_f64_vec(&data, &[3, rows, cols], DType::Float64).unwrap();
        let view = owner.slice_axis(0, Some(1), None, 1).unwrap();
        assert!(view.is_c_contiguous() && view.offset() > 0);
        for op in [ReduceOp::Mean, ReduceOp::NanMean] {
            let result = reduce_axis(op, &view, 1, None).unwrap();
            assert_eq!(result.shape(), &[2, cols]);
            assert!(!result.shares_storage(&owner));
            for slab in 0..2 {
                for col in 0..cols {
                    let line: Vec<_> = (0..rows)
                        .map(|k| data[((slab + 1) * rows + k) * cols + col])
                        .collect();
                    let expected = reduce_typed_slice_f64(op, &line).unwrap();
                    let actual = result.item(&[slab, col]).unwrap();
                    assert!(
                        actual.to_bits() == expected.to_bits()
                            || actual.is_nan() && expected.is_nan(),
                        "{op:?} slab {slab} column {col}: {actual} vs {expected}"
                    );
                }
            }
        }
    }

    #[test]
    fn column_statistics_read_budget() {
        // Count logical reads for one line of the installed statistics profile.
        // Early rejection should cost only two probes per center. An eligible
        // finite line permits eight probes per center. Exclude
        // the overflow recovery path, which intentionally reads the line again.
        use std::cell::Cell;
        const N: usize = 100_000;
        for (base, limit) in [(0., 3 * N + 4), (1e12, 3 * N + 16)] {
            let reads = Cell::new(0usize);
            let read = |i: usize| {
                reads.set(reads.get() + 1);
                base + [-3., -1., 1., 3.][i % 4]
            };
            let mean = additive_f64(ReduceOp::Mean, N, true, read);
            let variance = crate::accumulation::squared_deviations(N, N as f64, read) / N as f64;
            assert_eq!((mean, variance), (base, 5.));
            println!("Float64 base {base} logical reads {}", reads.get());
            assert!(reads.get() <= limit);
        }
        for (base, limit) in [(0f32, 3 * N + 4), (1e6, 3 * N + 16)] {
            let reads = Cell::new(0usize);
            let read = |i: usize| {
                reads.set(reads.get() + 1);
                base + [-3., -1., 1., 3.][i % 4]
            };
            let mean = reduce_f32_values(ReduceOp::Mean, N, true, read).unwrap();
            let variance = crate::float32::variance(N, 0, read);
            assert_eq!((mean, variance), (base, 5.));
            println!("Float32 base {base} logical reads {}", reads.get());
            assert!(reads.get() <= limit);
        }
    }

    fn uint64_array(values: &[u64], shape: &[usize]) -> NdArray {
        let mut bytes = Vec::with_capacity(values.len() * 8);
        for value in values {
            bytes.extend_from_slice(&value.to_ne_bytes());
        }
        NdArray::from_contiguous_output(bytes, shape.to_vec(), DType::Uint64)
    }

    fn uint64_item_bits(array: &NdArray, index: usize) -> u64 {
        let buffer = array.read_buffer();
        let start = index * 8;
        let mut raw = [0u8; 8];
        raw.copy_from_slice(&buffer[start..start + 8]);
        u64::from_ne_bytes(raw)
    }

    #[test]
    #[should_panic(expected = "reduce decode invariant violated: uint8 requires 1 byte")]
    fn test_decode_invariant_panics_with_explicit_uint8_message() {
        let _ = decode_element_checked(&[], DType::Uint8, "reduce");
    }

    #[test]
    #[should_panic(expected = "reduce decode invariant violated: float64 requires 8 bytes")]
    fn test_decode_invariant_panics_with_explicit_float64_message() {
        let _ = decode_element_checked(&[1, 2, 3], DType::Float64, "reduce");
    }

    #[test]
    #[should_panic(expected = "reduce decode invariant violated: element byte range out of bounds")]
    fn test_read_element_invariant_panics_with_explicit_range_message() {
        let _ = read_element(&[], 0, DType::Float64);
    }

    #[test]
    fn test_sum_all() {
        let a = arr_1d(&[1.0, 2.0, 3.0, 4.0]);
        assert_eq!(reduce_to_scalar(ReduceOp::Sum, &a).unwrap(), 10.0);
    }

    #[test]
    fn test_mean_all() {
        let a = arr_1d(&[1.0, 2.0, 3.0, 4.0]);
        assert_eq!(reduce_to_scalar(ReduceOp::Mean, &a).unwrap(), 2.5);
    }

    #[test]
    fn test_min_all() {
        let a = arr_1d(&[3.0, 1.0, 4.0, 1.5]);
        assert_eq!(reduce_to_scalar(ReduceOp::Min, &a).unwrap(), 1.0);
    }

    #[test]
    fn test_max_all() {
        let a = arr_1d(&[3.0, 1.0, 4.0, 1.5]);
        assert_eq!(reduce_to_scalar(ReduceOp::Max, &a).unwrap(), 4.0);
    }

    #[test]
    fn test_prod_all() {
        let a = arr_1d(&[2.0, 3.0, 4.0]);
        assert_eq!(reduce_to_scalar(ReduceOp::Prod, &a).unwrap(), 24.0);
    }

    #[test]
    fn test_argmin_all() {
        let a = arr_1d(&[3.0, 1.0, 4.0, 2.0]);
        assert_eq!(reduce_to_scalar(ReduceOp::ArgMin, &a).unwrap(), 1.0);
    }

    #[test]
    fn test_argmax_all() {
        let a = arr_1d(&[3.0, 1.0, 4.0, 2.0]);
        assert_eq!(reduce_to_scalar(ReduceOp::ArgMax, &a).unwrap(), 2.0);
    }

    #[test]
    fn test_sum_axis0_2d() {
        // [[1, 2, 3], [4, 5, 6]] -> sum axis=0 -> [5, 7, 9]
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let r = reduce_axis(ReduceOp::Sum, &a, 0, None).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.item(&[0]).unwrap(), 5.0);
        assert_eq!(r.item(&[1]).unwrap(), 7.0);
        assert_eq!(r.item(&[2]).unwrap(), 9.0);
    }

    #[test]
    fn test_sum_axis1_2d() {
        // [[1, 2, 3], [4, 5, 6]] -> sum axis=1 -> [6, 15]
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let r = reduce_axis(ReduceOp::Sum, &a, 1, None).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 6.0);
        assert_eq!(r.item(&[1]).unwrap(), 15.0);
    }

    #[test]
    fn test_mean_axis() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let r = reduce_axis(ReduceOp::Mean, &a, 1, None).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 2.0);
        assert_eq!(r.item(&[1]).unwrap(), 5.0);
    }

    #[test]
    fn test_reduce_keepdims() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let opts = ReduceOptions {
            axis: None,
            keepdims: true,
            dtype: None,
        };
        let r = reduce(ReduceOp::Sum, &a, &opts).unwrap();
        assert_eq!(r.shape(), &[1, 1]);
        assert_eq!(r.item(&[0, 0]).unwrap(), 21.0);
    }

    #[test]
    fn test_reduce_0d() {
        let a = NdArray::from_f64_vec(&[42.0], &[], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::Sum, &a).unwrap(), 42.0);
        assert_eq!(reduce_to_scalar(ReduceOp::Min, &a).unwrap(), 42.0);
    }

    #[test]
    fn test_empty_sum() {
        let a = NdArray::zeros(&[0], DType::Float64);
        assert_eq!(reduce_to_scalar(ReduceOp::Sum, &a).unwrap(), 0.0);
    }

    #[test]
    fn test_empty_prod() {
        let a = NdArray::zeros(&[0], DType::Float64);
        assert_eq!(reduce_to_scalar(ReduceOp::Prod, &a).unwrap(), 1.0);
    }

    #[test]
    fn test_empty_min_error() {
        let a = NdArray::zeros(&[0], DType::Float64);
        assert!(reduce_to_scalar(ReduceOp::Min, &a).is_err());
    }

    #[test]
    fn test_empty_mean_error() {
        let a = NdArray::zeros(&[0], DType::Float64);
        assert!(reduce_to_scalar(ReduceOp::Mean, &a).is_err());
    }

    #[test]
    fn test_sum_int32_upcasts() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Int32).unwrap();
        let opts = ReduceOptions {
            axis: None,
            keepdims: false,
            dtype: None,
        };
        let r = reduce(ReduceOp::Sum, &a, &opts).unwrap();
        assert_eq!(r.dtype(), DType::Int64);
    }

    #[test]
    fn test_argmin_axis() {
        // [[3, 1, 2], [6, 5, 4]] -> argmin axis=1 -> [1, 2]
        let a = NdArray::from_f64_vec(&[3.0, 1.0, 2.0, 6.0, 5.0, 4.0], &[2, 3], DType::Float64)
            .unwrap();
        let r = reduce_axis(ReduceOp::ArgMin, &a, 1, None).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 1.0);
        assert_eq!(r.item(&[1]).unwrap(), 2.0);
    }

    #[test]
    fn test_axis_out_of_bounds() {
        let a = arr_1d(&[1.0, 2.0]);
        assert!(reduce_axis(ReduceOp::Sum, &a, 1, None).is_err());
    }

    #[test]
    fn test_max_axis0() {
        let a = NdArray::from_f64_vec(&[1.0, 5.0, 3.0, 4.0, 2.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let r = reduce_axis(ReduceOp::Max, &a, 0, None).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.item(&[0]).unwrap(), 4.0);
        assert_eq!(r.item(&[1]).unwrap(), 5.0);
        assert_eq!(r.item(&[2]).unwrap(), 6.0);
    }

    // -- NaN propagation tests (regression for min/max bug fix) --

    #[test]
    fn test_min_all_nan_propagates() {
        let a = NdArray::from_f64_vec(&[3.0, f64::NAN, 1.0], &[3], DType::Float64).unwrap();
        assert!(reduce_to_scalar(ReduceOp::Min, &a).unwrap().is_nan());
    }

    #[test]
    fn test_max_all_nan_propagates() {
        let a = NdArray::from_f64_vec(&[3.0, f64::NAN, 1.0], &[3], DType::Float64).unwrap();
        assert!(reduce_to_scalar(ReduceOp::Max, &a).unwrap().is_nan());
    }

    #[test]
    fn test_min_all_nan_first_element() {
        let a = NdArray::from_f64_vec(&[f64::NAN, 2.0, 1.0], &[3], DType::Float64).unwrap();
        assert!(reduce_to_scalar(ReduceOp::Min, &a).unwrap().is_nan());
    }

    #[test]
    fn test_max_all_nan_first_element() {
        let a = NdArray::from_f64_vec(&[f64::NAN, 2.0, 5.0], &[3], DType::Float64).unwrap();
        assert!(reduce_to_scalar(ReduceOp::Max, &a).unwrap().is_nan());
    }

    #[test]
    fn test_min_axis_nan_propagates() {
        // [[1, NaN, 3], [4, 5, 6]] -> min axis=1 -> [NaN, 4]
        let a = NdArray::from_f64_vec(
            &[1.0, f64::NAN, 3.0, 4.0, 5.0, 6.0],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let r = reduce_axis(ReduceOp::Min, &a, 1, None).unwrap();
        assert!(r.item(&[0]).unwrap().is_nan());
        assert_eq!(r.item(&[1]).unwrap(), 4.0);
    }

    #[test]
    fn test_max_axis_nan_propagates() {
        // [[1, NaN, 3], [4, 5, 6]] -> max axis=1 -> [NaN, 6]
        let a = NdArray::from_f64_vec(
            &[1.0, f64::NAN, 3.0, 4.0, 5.0, 6.0],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let r = reduce_axis(ReduceOp::Max, &a, 1, None).unwrap();
        assert!(r.item(&[0]).unwrap().is_nan());
        assert_eq!(r.item(&[1]).unwrap(), 6.0);
    }

    // -- Reduction on non-contiguous (transposed) array --

    #[test]
    fn test_sum_all_transposed() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let t = a.transpose(); // shape [3, 2], F-contiguous
        assert_eq!(reduce_to_scalar(ReduceOp::Sum, &t).unwrap(), 21.0);
    }

    #[test]
    fn test_sum_axis_transposed() {
        // a = [[1,2,3],[4,5,6]], t = a.T shape [3,2]
        // t = [[1,4],[2,5],[3,6]] -> sum axis=0 -> [6, 15]
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let t = a.transpose();
        let r = reduce_axis(ReduceOp::Sum, &t, 0, None).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 6.0);
        assert_eq!(r.item(&[1]).unwrap(), 15.0);
    }

    #[test]
    fn test_sum_axis0_strided_slice_2d() {
        // base shape (4,3), slice rows [::2] -> [[1,2,3],[4,5,6]]
        let base = NdArray::from_f64_vec(
            &[
                1.0, 2.0, 3.0, 10.0, 20.0, 30.0, 4.0, 5.0, 6.0, 40.0, 50.0, 60.0,
            ],
            &[4, 3],
            DType::Float64,
        )
        .unwrap();
        let s = base.slice_axis(0, None, None, 2).unwrap(); // shape [2,3], non-contiguous
        let r = reduce_axis(ReduceOp::Sum, &s, 0, None).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.item(&[0]).unwrap(), 5.0);
        assert_eq!(r.item(&[1]).unwrap(), 7.0);
        assert_eq!(r.item(&[2]).unwrap(), 9.0);
    }

    #[test]
    fn test_mean_axis1_transposed() {
        // a = [[1,2,3],[4,5,6]], t = a.T = [[1,4],[2,5],[3,6]]
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let t = a.transpose();
        let r = reduce_axis(ReduceOp::Mean, &t, 1, None).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.item(&[0]).unwrap(), 2.5);
        assert_eq!(r.item(&[1]).unwrap(), 3.5);
        assert_eq!(r.item(&[2]).unwrap(), 4.5);
    }

    #[test]
    fn test_nanmean_axis1_transposed() {
        let a = NdArray::from_f64_vec(
            &[1.0, f64::NAN, 3.0, 4.0, 5.0, f64::NAN],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let t = a.transpose();
        let r = reduce_axis(ReduceOp::NanMean, &t, 1, None).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert!((r.item(&[0]).unwrap() - 2.5).abs() < 1e-12);
        assert_eq!(r.item(&[1]).unwrap(), 5.0);
        assert_eq!(r.item(&[2]).unwrap(), 3.0);
    }

    #[test]
    fn test_argmin_axis1_transposed_with_nan() {
        let a = NdArray::from_f64_vec(
            &[1.0, f64::NAN, 3.0, 4.0, 5.0, f64::NAN],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let t = a.transpose();
        let r = reduce_axis(ReduceOp::ArgMin, &t, 1, None).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.item(&[0]).unwrap(), 0.0);
        assert_eq!(r.item(&[1]).unwrap(), 0.0);
        assert_eq!(r.item(&[2]).unwrap(), 1.0);
    }

    // -- keepdims with single axis --

    #[test]
    fn test_sum_axis_keepdims() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let opts = ReduceOptions {
            axis: Some(vec![1]),
            keepdims: true,
            dtype: None,
        };
        let r = reduce(ReduceOp::Sum, &a, &opts).unwrap();
        assert_eq!(r.shape(), &[2, 1]);
        assert_eq!(r.item(&[0, 0]).unwrap(), 6.0);
        assert_eq!(r.item(&[1, 0]).unwrap(), 15.0);
    }

    // -- prod along axis --

    #[test]
    fn test_prod_axis() {
        // [[1, 2], [3, 4]] -> prod axis=1 -> [2, 12]
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let r = reduce_axis(ReduceOp::Prod, &a, 1, None).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 2.0);
        assert_eq!(r.item(&[1]).unwrap(), 12.0);
    }

    // -- 1-d reduction produces 0-d result --

    #[test]
    fn test_reduce_axis_1d_to_scalar() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let r = reduce_axis(ReduceOp::Sum, &a, 0, None).unwrap();
        assert_eq!(r.shape(), &[] as &[usize]);
        assert_eq!(r.ndim(), 0);
        assert_eq!(r.item(&[]).unwrap(), 6.0);
    }

    #[test]
    fn test_integer_scalar_sum_rejects_unsafe_javascript_number() {
        let a = NdArray::from_f64_vec(&[9_007_199_254_740_991.0, 2.0], &[2], DType::Int64).unwrap();
        let error = reduce_to_scalar(ReduceOp::Sum, &a).unwrap_err();
        assert_eq!(error.code(), "NDARX_E_INTEGER_REDUCTION_RANGE");
    }

    #[test]
    fn test_integer_mean_allows_exact_sum_above_javascript_safe_range() {
        const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;
        let a = NdArray::from_f64_vec(&[MAX_SAFE_INTEGER, MAX_SAFE_INTEGER], &[1, 2], DType::Int64)
            .unwrap();

        for op in [ReduceOp::Mean, ReduceOp::NanMean] {
            assert_eq!(reduce_to_scalar(op, &a).unwrap(), MAX_SAFE_INTEGER);

            let axis_result = reduce_axis(op, &a, 1, None).unwrap();
            assert_eq!(axis_result.dtype(), DType::Float64);
            assert_eq!(axis_result.item(&[0]).unwrap(), MAX_SAFE_INTEGER);
        }
    }

    #[test]
    fn test_integer_axis_sum_preserves_exact_int64_storage() {
        let a =
            NdArray::from_f64_vec(&[9_007_199_254_740_991.0, 2.0], &[1, 2], DType::Int64).unwrap();
        let result = reduce_axis(ReduceOp::Sum, &a, 1, None).unwrap();
        assert_eq!(result.dtype(), DType::Int64);
        let buffer = result.read_buffer();
        let mut raw = [0u8; 8];
        raw.copy_from_slice(&buffer[..8]);
        assert_eq!(i64::from_ne_bytes(raw), 9_007_199_254_740_993);
    }

    #[test]
    fn test_integer_full_array_reduction_preserves_exact_storage() {
        let a = NdArray::from_f64_vec(&[9_007_199_254_740_991.0, 2.0], &[2], DType::Int64).unwrap();
        let raw_value = |array: &NdArray| {
            let buffer = array.read_buffer();
            let mut raw = [0u8; 8];
            raw.copy_from_slice(&buffer[array.offset()..array.offset() + 8]);
            i64::from_ne_bytes(raw)
        };

        let full = reduce(
            ReduceOp::Sum,
            &a,
            &ReduceOptions {
                axis: None,
                keepdims: false,
                dtype: None,
            },
        )
        .unwrap();
        assert_eq!(full.shape(), &[] as &[usize]);
        assert_eq!(raw_value(&full), 9_007_199_254_740_993);

        let axis = reduce(
            ReduceOp::Sum,
            &a,
            &ReduceOptions {
                axis: Some(vec![0]),
                keepdims: false,
                dtype: None,
            },
        )
        .unwrap();
        assert_eq!(raw_value(&axis), raw_value(&full));

        let keepdims = reduce(
            ReduceOp::Sum,
            &a,
            &ReduceOptions {
                axis: None,
                keepdims: true,
                dtype: None,
            },
        )
        .unwrap();
        assert_eq!(keepdims.shape(), &[1]);
        assert_eq!(raw_value(&keepdims), raw_value(&full));

        let scalar_error = reduce_to_scalar(ReduceOp::Sum, &a).unwrap_err();
        assert_eq!(scalar_error.code(), "NDARX_E_INTEGER_REDUCTION_RANGE");
    }

    #[test]
    fn test_integer_sum_with_float_output_allows_normal_rounding() {
        let a =
            NdArray::from_f64_vec(&[9_007_199_254_740_991.0, 2.0], &[1, 2], DType::Int64).unwrap();
        let expected = 9_007_199_254_740_992.0;

        let full = reduce(
            ReduceOp::Sum,
            &a,
            &ReduceOptions {
                axis: None,
                keepdims: false,
                dtype: Some(DType::Float64),
            },
        )
        .unwrap();
        assert_eq!(full.dtype(), DType::Float64);
        assert_eq!(full.item(&[]).unwrap(), expected);

        let axis = reduce_axis(ReduceOp::Sum, &a, 1, Some(DType::Float64)).unwrap();
        assert_eq!(axis.dtype(), DType::Float64);
        assert_eq!(axis.item(&[0]).unwrap(), expected);
    }

    #[test]
    fn test_exact_integer_sum_reads_each_input_once() {
        let values = [
            ExactReductionInteger::Signed(1),
            ExactReductionInteger::Signed(2),
            ExactReductionInteger::Signed(3),
        ];

        for op in [ReduceOp::Sum, ReduceOp::NanSum] {
            let mut reads = 0usize;
            let result = reduce_exact_integer_values(op, values.len(), |index| {
                reads += 1;
                Ok(values[index])
            })
            .unwrap();
            assert_eq!(reads, values.len());
            assert!(matches!(
                result,
                ExactReductionValue::Integer(ExactReductionInteger::Signed(6))
            ));
        }
    }

    #[test]
    fn test_integer_axis_allocation_failure_is_recoverable() {
        let a = NdArray::from_f64_vec(&[1.0], &[1], DType::Int32).unwrap();
        let error =
            reduce_axis_exact_integer(ReduceOp::Sum, &a, 0, 1, vec![], 1, DType::Int64, usize::MAX)
                .unwrap_err();
        assert_eq!(error.code(), "NDARX_E_VALUE");
    }

    #[test]
    fn test_integer_axis_comparisons_preserve_uint64_bits_above_f64_precision() {
        let smaller = 9_007_199_254_740_992u64;
        let larger = smaller + 1;
        let a = uint64_array(&[larger, smaller], &[1, 2]);

        let minimum = reduce_axis(ReduceOp::Min, &a, 1, None).unwrap();
        let maximum = reduce_axis(ReduceOp::Max, &a, 1, None).unwrap();
        assert_eq!(uint64_item_bits(&minimum, 0), smaller);
        assert_eq!(uint64_item_bits(&maximum, 0), larger);

        let argmin = reduce_axis(ReduceOp::ArgMin, &a, 1, None).unwrap();
        let argmax = reduce_axis(ReduceOp::ArgMax, &a, 1, None).unwrap();
        assert_eq!(argmin.item(&[0]).unwrap(), 1.0);
        assert_eq!(argmax.item(&[0]).unwrap(), 0.0);
    }

    #[test]
    fn test_integer_axis_accumulator_rejects_result_dtype_overflow() {
        let a = uint64_array(&[u64::MAX, 1], &[1, 2]);
        let error = reduce_axis(ReduceOp::Sum, &a, 1, None).unwrap_err();
        assert_eq!(error.code(), "NDARX_E_INTEGER_REDUCTION_RANGE");
        assert!(error
            .to_string()
            .starts_with("[NDARX_E_INTEGER_REDUCTION_RANGE] integer sum"));
    }

    #[test]
    fn test_integer_product_rejects_unsafe_scalar_result() {
        let a = NdArray::from_f64_vec(&[9_007_199_254_740_991.0, 2.0], &[2], DType::Int64).unwrap();
        let error = reduce_to_scalar(ReduceOp::Prod, &a).unwrap_err();
        assert_eq!(error.code(), "NDARX_E_INTEGER_REDUCTION_RANGE");
    }

    #[test]
    fn test_integer_axis_sum_is_negative_stride_independent() {
        let a = NdArray::from_f64_vec(
            &[2_147_483_647.0, 1.0, -2_147_483_648.0],
            &[1, 3],
            DType::Int32,
        )
        .unwrap();
        let reversed = a.slice_axis(1, None, None, -1).unwrap();
        let direct = reduce_axis(ReduceOp::Sum, &a, 1, None).unwrap();
        let reversed_result = reduce_axis(ReduceOp::Sum, &reversed, 1, None).unwrap();
        assert_eq!(direct.item(&[0]).unwrap(), 0.0);
        assert_eq!(reversed_result.item(&[0]).unwrap(), 0.0);
    }

    // -- mean result dtype is always float --

    #[test]
    fn test_mean_axis_int32_returns_float64() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Int32).unwrap();
        let r = reduce_axis(ReduceOp::Mean, &a, 0, None).unwrap();
        assert_eq!(r.dtype(), DType::Float64);
    }

    // -- min/max preserve dtype --

    #[test]
    fn test_min_axis_preserves_dtype() {
        let a = NdArray::from_f64_vec(&[3.0, 1.0, 2.0], &[3], DType::Int32).unwrap();
        let r = reduce_axis(ReduceOp::Min, &a, 0, None).unwrap();
        assert_eq!(r.dtype(), DType::Int32);
    }

    // -- argmin/argmax NaN handling (regression for bug fix) --

    #[test]
    fn test_argmin_all_nan_returns_first_nan_index() {
        // NumPy: np.argmin([3, NaN, 1]) -> 1 (index of first NaN)
        let a = NdArray::from_f64_vec(&[3.0, f64::NAN, 1.0], &[3], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::ArgMin, &a).unwrap(), 1.0);
    }

    #[test]
    fn test_argmax_all_nan_returns_first_nan_index() {
        // NumPy: np.argmax([3, NaN, 1]) -> 1 (index of first NaN)
        let a = NdArray::from_f64_vec(&[3.0, f64::NAN, 1.0], &[3], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::ArgMax, &a).unwrap(), 1.0);
    }

    #[test]
    fn test_argmin_all_nan_first_element() {
        // NumPy: np.argmin([NaN, 2, 1]) -> 0
        let a = NdArray::from_f64_vec(&[f64::NAN, 2.0, 1.0], &[3], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::ArgMin, &a).unwrap(), 0.0);
    }

    #[test]
    fn test_argmax_all_nan_first_element() {
        // NumPy: np.argmax([NaN, 2, 5]) -> 0
        let a = NdArray::from_f64_vec(&[f64::NAN, 2.0, 5.0], &[3], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::ArgMax, &a).unwrap(), 0.0);
    }

    #[test]
    fn test_argmin_all_nan_last_element() {
        // NumPy: np.argmin([3, 1, NaN]) -> 2
        let a = NdArray::from_f64_vec(&[3.0, 1.0, f64::NAN], &[3], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::ArgMin, &a).unwrap(), 2.0);
    }

    #[test]
    fn test_argmax_all_nan_last_element() {
        // NumPy: np.argmax([3, 5, NaN]) -> 2
        let a = NdArray::from_f64_vec(&[3.0, 5.0, f64::NAN], &[3], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::ArgMax, &a).unwrap(), 2.0);
    }

    #[test]
    fn test_argmin_all_multiple_nans() {
        // NumPy: np.argmin([3, NaN, 1, NaN]) -> 1 (first NaN)
        let a =
            NdArray::from_f64_vec(&[3.0, f64::NAN, 1.0, f64::NAN], &[4], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::ArgMin, &a).unwrap(), 1.0);
    }

    #[test]
    fn test_argmin_axis_nan_propagates() {
        // [[3, NaN, 2], [6, 5, 4]] -> argmin axis=1 -> [1, 2]
        // First row: NaN at index 1 -> argmin = 1
        let a = NdArray::from_f64_vec(
            &[3.0, f64::NAN, 2.0, 6.0, 5.0, 4.0],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let r = reduce_axis(ReduceOp::ArgMin, &a, 1, None).unwrap();
        assert_eq!(r.item(&[0]).unwrap(), 1.0); // index of NaN
        assert_eq!(r.item(&[1]).unwrap(), 2.0); // index of 4
    }

    #[test]
    fn test_argmax_axis_nan_propagates() {
        // [[3, NaN, 2], [6, 5, 4]] -> argmax axis=1 -> [1, 0]
        let a = NdArray::from_f64_vec(
            &[3.0, f64::NAN, 2.0, 6.0, 5.0, 4.0],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let r = reduce_axis(ReduceOp::ArgMax, &a, 1, None).unwrap();
        assert_eq!(r.item(&[0]).unwrap(), 1.0); // index of NaN
        assert_eq!(r.item(&[1]).unwrap(), 0.0); // index of 6
    }

    // -- reduce_axis with override_dtype (regression for dtype passthrough bug) --

    #[test]
    fn test_reduce_axis_dtype_override() {
        let a =
            NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Int32).unwrap();
        let r = reduce_axis(ReduceOp::Sum, &a, 1, Some(DType::Float32)).unwrap();
        assert_eq!(r.dtype(), DType::Float32);
    }

    #[test]
    fn test_reduce_with_axis_and_dtype() {
        let a =
            NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Int32).unwrap();
        let opts = ReduceOptions {
            axis: Some(vec![1]),
            keepdims: false,
            dtype: Some(DType::Float32),
        };
        let r = reduce(ReduceOp::Sum, &a, &opts).unwrap();
        assert_eq!(r.dtype(), DType::Float32);
        // int32 [1,2,3] -> sum = 6.0, [4,5,6] -> sum = 15.0
        assert!((r.item(&[0]).unwrap() - 6.0).abs() < 1e-6);
        assert!((r.item(&[1]).unwrap() - 15.0).abs() < 1e-6);
    }

    #[test]
    fn axis_reductions_preserve_layout_dispatch_and_ownership() {
        use crate::flags::ArrayFlags;
        use std::sync::Arc;
        for dtype in [DType::Float64, DType::Float32] {
            let values: Vec<f64> = (0..35)
                .map(|i| [1e16, 1.0, -1e16, -0.0, 3.0, f64::NAN, f64::INFINITY][i % 7])
                .collect();
            let owner = NdArray::from_f64_vec(&values, &[5, 7], dtype).unwrap();
            let offset_view = owner.slice_axis(0, Some(1), Some(4), 1).unwrap();
            let transposed = offset_view.transpose();
            // A C-contiguous but deliberately unaligned span must retain the
            // old copy-to-aligned dispatch, not switch its summation order.
            let itemsize = dtype.itemsize();
            let mut bytes = vec![0; 21 * itemsize + itemsize];
            let offset = bytes.as_ptr().align_offset(itemsize) + 1;
            for (index, target) in bytes[offset..offset + 21 * itemsize]
                .chunks_exact_mut(itemsize)
                .enumerate()
            {
                if dtype == DType::Float64 {
                    target.copy_from_slice(&values[index + 7].to_ne_bytes());
                } else {
                    target.copy_from_slice(&(values[index + 7] as f32).to_ne_bytes());
                }
            }
            let unaligned = NdArray::from_raw_parts(
                Arc::new(bytes),
                vec![3, 7],
                vec![(7 * itemsize) as isize, itemsize as isize],
                offset,
                dtype,
                ArrayFlags::new_c_owned(&[3, 7]),
            )
            .unwrap();
            for input in [&offset_view, &transposed, &unaligned] {
                let original = input.read_buffer().to_vec();
                let normalized = input.clone();
                for axes in [vec![0], vec![1], vec![1, 0]] {
                    for keepdims in [false, true] {
                        for op in [
                            ReduceOp::Sum,
                            ReduceOp::Mean,
                            ReduceOp::Min,
                            ReduceOp::Max,
                            ReduceOp::Prod,
                            ReduceOp::NanSum,
                            ReduceOp::NanMean,
                            ReduceOp::NanMin,
                            ReduceOp::NanMax,
                        ] {
                            let options = ReduceOptions {
                                axis: Some(axes.clone()),
                                keepdims,
                                dtype: None,
                            };
                            let expected = reduce(op, &normalized, &options).unwrap();
                            let actual = reduce(op, input, &options).unwrap();
                            assert_eq!(actual.shape(), expected.shape());
                            assert_eq!(actual.dtype(), expected.dtype());
                            assert!(!actual.shares_storage(input));
                            for (actual, expected) in actual
                                .to_f64_vec()
                                .unwrap()
                                .into_iter()
                                .zip(expected.to_f64_vec().unwrap())
                            {
                                assert!(
                                    actual.to_bits() == expected.to_bits()
                                        || actual.is_nan() && expected.is_nan(),
                                    "{op:?}, {dtype:?}, {axes:?}"
                                );
                            }
                        }
                    }
                }
                assert_eq!(input.read_buffer().as_ref(), original);
            }
            let result = reduce(
                ReduceOp::Sum,
                &offset_view,
                &ReduceOptions {
                    axis: Some(vec![0]),
                    keepdims: false,
                    dtype: None,
                },
            )
            .unwrap();
            let first = result.item(&[0]).unwrap();
            owner.set_item_scalar(&[1, 0], 123.0).unwrap();
            assert_eq!(
                result.item(&[0]).unwrap(),
                first,
                "result must be independent of source mutation"
            );
        }
    }

    #[test]
    fn unaligned_axis_reduction_retains_normalized_rounding() {
        use crate::flags::ArrayFlags;
        use std::sync::Arc;
        for dtype in [DType::Float64, DType::Float32] {
            let itemsize = dtype.itemsize();
            let mut bytes = vec![0; 128 * itemsize + itemsize];
            let offset = bytes.as_ptr().align_offset(itemsize) + 1;
            for (index, target) in bytes[offset..offset + 128 * itemsize]
                .chunks_exact_mut(itemsize)
                .enumerate()
            {
                let value: f64 = [1e16, 1.0, -1e16, 3.0][index % 4];
                if dtype == DType::Float64 {
                    target.copy_from_slice(&value.to_ne_bytes());
                } else {
                    target.copy_from_slice(&(value as f32).to_ne_bytes());
                }
            }
            let input = NdArray::from_raw_parts(
                Arc::new(bytes),
                vec![2, 64],
                vec![(64 * itemsize) as isize, itemsize as isize],
                offset,
                dtype,
                ArrayFlags::new_c_owned(&[2, 64]),
            )
            .unwrap();
            let normalized = input.clone();
            for op in [ReduceOp::Sum, ReduceOp::Mean] {
                let options = ReduceOptions {
                    axis: Some(vec![1]),
                    keepdims: false,
                    dtype: None,
                };
                assert_eq!(
                    reduce(op, &input, &options).unwrap().to_f64_vec().unwrap(),
                    reduce(op, &normalized, &options)
                        .unwrap()
                        .to_f64_vec()
                        .unwrap()
                );
            }
        }
    }

    // -- ufunc on empty arrays (missing coverage) --

    #[test]
    fn test_unary_empty() {
        let a = NdArray::zeros(&[0], DType::Float64);
        let c = crate::ufunc::unary_ufunc(crate::ufunc::UnaryOp::Negative, &a).unwrap();
        assert_eq!(c.shape(), &[0]);
        assert_eq!(c.size(), 0);
    }

    #[test]
    fn test_compare_empty() {
        let a = NdArray::zeros(&[0], DType::Float64);
        let b = NdArray::zeros(&[0], DType::Float64);
        let c = crate::ufunc::compare_ufunc(crate::ufunc::CompareOp::Equal, &a, &b).unwrap();
        assert_eq!(c.shape(), &[0]);
        assert_eq!(c.dtype(), DType::Bool);
    }

    #[test]
    fn test_scalar_ufunc_empty() {
        let a = NdArray::zeros(&[0], DType::Float64);
        let c = crate::ufunc::binary_ufunc_scalar(crate::ufunc::BinaryOp::Add, &a, 5.0).unwrap();
        assert_eq!(c.shape(), &[0]);
        assert_eq!(c.size(), 0);
    }

    // -- multi-axis reduction --

    #[test]
    fn test_reduce_multi_axis() {
        // 2x3x4 array, reduce axes [0, 2] -> shape [3]
        let data: Vec<f64> = (0..24).map(|i| i as f64).collect();
        let a = NdArray::from_f64_vec(&data, &[2, 3, 4], DType::Float64).unwrap();
        let opts = ReduceOptions {
            axis: Some(vec![0, 2]),
            keepdims: false,
            dtype: None,
        };
        let r = reduce(ReduceOp::Sum, &a, &opts).unwrap();
        assert_eq!(r.shape(), &[3]);
        // Row 0, all k in [0..4], all i in [0..2]: sum of a[0,0,:] + a[1,0,:] = (0+1+2+3) + (12+13+14+15) = 60
        assert_eq!(r.item(&[0]).unwrap(), 60.0);
    }

    #[test]
    fn test_reduce_duplicate_axes_error() {
        let data: Vec<f64> = (0..24).map(|i| i as f64).collect();
        let a = NdArray::from_f64_vec(&data, &[2, 3, 4], DType::Float64).unwrap();
        let opts = ReduceOptions {
            axis: Some(vec![1, 1]),
            keepdims: false,
            dtype: None,
        };
        let err = reduce(ReduceOp::Sum, &a, &opts).unwrap_err();
        assert_eq!(err.to_string(), "duplicate value in 'axis'");
    }

    // -- 3D reduction along middle axis --

    #[test]
    fn test_reduce_3d_middle_axis() {
        // 2x3x2 array
        let data: Vec<f64> = (0..12).map(|i| i as f64).collect();
        let a = NdArray::from_f64_vec(&data, &[2, 3, 2], DType::Float64).unwrap();
        let r = reduce_axis(ReduceOp::Sum, &a, 1, None).unwrap();
        assert_eq!(r.shape(), &[2, 2]);
        // a[0,:,:] = [[0,1],[2,3],[4,5]] -> sum axis=0 -> [6, 9]
        assert_eq!(r.item(&[0, 0]).unwrap(), 6.0);
        assert_eq!(r.item(&[0, 1]).unwrap(), 9.0);
        // a[1,:,:] = [[6,7],[8,9],[10,11]] -> sum axis=0 -> [24, 27]
        assert_eq!(r.item(&[1, 0]).unwrap(), 24.0);
        assert_eq!(r.item(&[1, 1]).unwrap(), 27.0);
    }

    // -- 0-d array reductions --

    #[test]
    fn test_prod_0d() {
        let a = NdArray::from_f64_vec(&[42.0], &[], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::Prod, &a).unwrap(), 42.0);
    }

    #[test]
    fn test_mean_0d() {
        let a = NdArray::from_f64_vec(&[5.0], &[], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::Mean, &a).unwrap(), 5.0);
    }

    #[test]
    fn test_argmin_0d() {
        let a = NdArray::from_f64_vec(&[99.0], &[], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::ArgMin, &a).unwrap(), 0.0); // index, not value
    }

    #[test]
    fn test_argmax_0d() {
        let a = NdArray::from_f64_vec(&[99.0], &[], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::ArgMax, &a).unwrap(), 0.0); // index, not value
    }

    // -- reduce on sliced (non-contiguous) array --

    #[test]
    fn test_sum_all_on_sliced_array() {
        let a = NdArray::arange(0.0, 10.0, 1.0, DType::Float64).unwrap();
        let s = a.slice_axis(0, Some(2), Some(5), 1).unwrap(); // [2, 3, 4]
        assert_eq!(reduce_to_scalar(ReduceOp::Sum, &s).unwrap(), 9.0);
    }

    #[test]
    fn test_min_all_on_sliced_array() {
        let a = NdArray::from_f64_vec(&[5.0, 1.0, 3.0, 2.0, 4.0], &[5], DType::Float64).unwrap();
        let s = a.slice_axis(0, Some(2), Some(5), 1).unwrap(); // [3, 2, 4]
        assert_eq!(reduce_to_scalar(ReduceOp::Min, &s).unwrap(), 2.0);
    }

    // -- keepdims with argmin axis --

    #[test]
    fn test_argmin_axis_keepdims() {
        let a = NdArray::from_f64_vec(&[3.0, 1.0, 2.0, 6.0, 5.0, 4.0], &[2, 3], DType::Float64)
            .unwrap();
        let opts = ReduceOptions {
            axis: Some(vec![1]),
            keepdims: true,
            dtype: None,
        };
        let r = reduce(ReduceOp::ArgMin, &a, &opts).unwrap();
        assert_eq!(r.shape(), &[2, 1]);
        assert_eq!(r.item(&[0, 0]).unwrap(), 1.0);
        assert_eq!(r.item(&[1, 0]).unwrap(), 2.0);
    }

    // -- multi-axis reduction with keepdims --

    #[test]
    fn test_reduce_multi_axis_keepdims() {
        let data: Vec<f64> = (0..24).map(|i| i as f64).collect();
        let a = NdArray::from_f64_vec(&data, &[2, 3, 4], DType::Float64).unwrap();
        let opts = ReduceOptions {
            axis: Some(vec![0, 2]),
            keepdims: true,
            dtype: None,
        };
        let r = reduce(ReduceOp::Sum, &a, &opts).unwrap();
        assert_eq!(r.shape(), &[1, 3, 1]);
        assert_eq!(r.item(&[0, 0, 0]).unwrap(), 60.0);
    }

    // -- empty axes = copy --

    // -- NaN-aware reductions --

    #[test]
    fn test_nansum_all_skips_nan() {
        let a = NdArray::from_f64_vec(&[1.0, f64::NAN, 3.0], &[3], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::NanSum, &a).unwrap(), 4.0);
    }

    #[test]
    fn test_nansum_all_no_nan() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        assert_eq!(reduce_to_scalar(ReduceOp::NanSum, &a).unwrap(), 6.0);
    }

    #[test]
    fn test_nansum_all_all_nan() {
        let a = NdArray::from_f64_vec(&[f64::NAN, f64::NAN], &[2], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::NanSum, &a).unwrap(), 0.0);
    }

    #[test]
    fn test_nanmean_all_skips_nan() {
        let a = NdArray::from_f64_vec(&[1.0, f64::NAN, 3.0], &[3], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::NanMean, &a).unwrap(), 2.0);
    }

    #[test]
    fn test_nanmean_all_all_nan() {
        let a = NdArray::from_f64_vec(&[f64::NAN, f64::NAN], &[2], DType::Float64).unwrap();
        assert!(reduce_to_scalar(ReduceOp::NanMean, &a).unwrap().is_nan());
    }

    #[test]
    fn test_nanmin_all_skips_nan() {
        let a = NdArray::from_f64_vec(&[3.0, f64::NAN, 1.0], &[3], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::NanMin, &a).unwrap(), 1.0);
    }

    #[test]
    fn test_nanmin_all_all_nan() {
        let a = NdArray::from_f64_vec(&[f64::NAN, f64::NAN], &[2], DType::Float64).unwrap();
        assert!(reduce_to_scalar(ReduceOp::NanMin, &a).unwrap().is_nan());
    }

    #[test]
    fn test_nanmax_all_skips_nan() {
        let a = NdArray::from_f64_vec(&[3.0, f64::NAN, 1.0], &[3], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::NanMax, &a).unwrap(), 3.0);
    }

    #[test]
    fn test_nanmax_all_all_nan() {
        let a = NdArray::from_f64_vec(&[f64::NAN, f64::NAN], &[2], DType::Float64).unwrap();
        assert!(reduce_to_scalar(ReduceOp::NanMax, &a).unwrap().is_nan());
    }

    #[test]
    fn test_nansum_axis() {
        // [[1, NaN, 3], [NaN, 5, 6]] -> nansum axis=1 -> [4, 11]
        let a = NdArray::from_f64_vec(
            &[1.0, f64::NAN, 3.0, f64::NAN, 5.0, 6.0],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let r = reduce_axis(ReduceOp::NanSum, &a, 1, None).unwrap();
        assert_eq!(r.item(&[0]).unwrap(), 4.0);
        assert_eq!(r.item(&[1]).unwrap(), 11.0);
    }

    #[test]
    fn test_nanmean_axis() {
        // [[1, NaN, 3], [4, 5, 6]] -> nanmean axis=1 -> [2.0, 5.0]
        let a = NdArray::from_f64_vec(
            &[1.0, f64::NAN, 3.0, 4.0, 5.0, 6.0],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let r = reduce_axis(ReduceOp::NanMean, &a, 1, None).unwrap();
        assert_eq!(r.item(&[0]).unwrap(), 2.0);
        assert_eq!(r.item(&[1]).unwrap(), 5.0);
    }

    #[test]
    fn test_nanmin_axis() {
        // [[1, NaN, 3], [4, 5, 6]] -> nanmin axis=1 -> [1, 4]
        let a = NdArray::from_f64_vec(
            &[1.0, f64::NAN, 3.0, 4.0, 5.0, 6.0],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let r = reduce_axis(ReduceOp::NanMin, &a, 1, None).unwrap();
        assert_eq!(r.item(&[0]).unwrap(), 1.0);
        assert_eq!(r.item(&[1]).unwrap(), 4.0);
    }

    #[test]
    fn test_nanmax_axis() {
        // [[1, NaN, 3], [4, 5, 6]] -> nanmax axis=1 -> [3, 6]
        let a = NdArray::from_f64_vec(
            &[1.0, f64::NAN, 3.0, 4.0, 5.0, 6.0],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let r = reduce_axis(ReduceOp::NanMax, &a, 1, None).unwrap();
        assert_eq!(r.item(&[0]).unwrap(), 3.0);
        assert_eq!(r.item(&[1]).unwrap(), 6.0);
    }

    #[test]
    fn test_nansum_empty() {
        let a = NdArray::zeros(&[0], DType::Float64);
        assert_eq!(reduce_to_scalar(ReduceOp::NanSum, &a).unwrap(), 0.0);
    }

    #[test]
    fn test_nanmin_empty_error() {
        let a = NdArray::zeros(&[0], DType::Float64);
        assert!(reduce_to_scalar(ReduceOp::NanMin, &a).is_err());
    }

    #[test]
    fn test_nanmax_empty_error() {
        let a = NdArray::zeros(&[0], DType::Float64);
        assert!(reduce_to_scalar(ReduceOp::NanMax, &a).is_err());
    }

    #[test]
    fn test_nanmean_empty_returns_nan() {
        let a = NdArray::zeros(&[0], DType::Float64);
        assert!(reduce_to_scalar(ReduceOp::NanMean, &a).unwrap().is_nan());
    }

    #[test]
    fn test_nanmean_axis_empty_slice_returns_nan() {
        let a = NdArray::zeros(&[2, 0], DType::Float64);
        let r = reduce_axis(ReduceOp::NanMean, &a, 1, None).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert!(r.item(&[0]).unwrap().is_nan());
        assert!(r.item(&[1]).unwrap().is_nan());
    }

    #[test]
    fn test_nansum_0d() {
        let a = NdArray::from_f64_vec(&[42.0], &[], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::NanSum, &a).unwrap(), 42.0);
    }

    #[test]
    fn test_nansum_0d_nan_returns_zero() {
        let a = NdArray::from_f64_vec(&[f64::NAN], &[], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::NanSum, &a).unwrap(), 0.0);
    }

    #[test]
    fn test_nanmin_0d_nan() {
        let a = NdArray::from_f64_vec(&[f64::NAN], &[], DType::Float64).unwrap();
        assert!(reduce_to_scalar(ReduceOp::NanMin, &a).unwrap().is_nan());
    }

    #[test]
    fn test_reduce_empty_axes_sum_upcasts_int32() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Int32).unwrap();
        let opts = ReduceOptions {
            axis: Some(vec![]),
            keepdims: false,
            dtype: None,
        };
        let r = reduce(ReduceOp::Sum, &a, &opts).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.dtype(), DType::Int64);
        assert_eq!(r.item(&[0]).unwrap(), 1.0);
        assert_eq!(r.item(&[2]).unwrap(), 3.0);
    }

    #[test]
    fn test_reduce_empty_axes_mean_upcasts_to_float64() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Int32).unwrap();
        let opts = ReduceOptions {
            axis: Some(vec![]),
            keepdims: false,
            dtype: None,
        };
        let r = reduce(ReduceOp::Mean, &a, &opts).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.dtype(), DType::Float64);
        assert_eq!(r.item(&[0]).unwrap(), 1.0);
        assert_eq!(r.item(&[2]).unwrap(), 3.0);
    }

    #[test]
    fn test_reduce_empty_axes_respects_dtype_override() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Int32).unwrap();
        let opts = ReduceOptions {
            axis: Some(vec![]),
            keepdims: false,
            dtype: Some(DType::Float32),
        };
        let r = reduce(ReduceOp::Sum, &a, &opts).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.dtype(), DType::Float32);
        assert!((r.item(&[0]).unwrap() - 1.0).abs() < 1e-6);
        assert!((r.item(&[2]).unwrap() - 3.0).abs() < 1e-6);
    }

    #[test]
    fn test_reduce_empty_axes_argmin_errors() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let opts = ReduceOptions {
            axis: Some(vec![]),
            keepdims: false,
            dtype: None,
        };
        assert!(reduce(ReduceOp::ArgMin, &a, &opts).is_err());
    }

    // -- 0-d NaN-aware reduction edge cases --

    #[test]
    fn test_nanmax_0d_nan() {
        let a = NdArray::from_f64_vec(&[f64::NAN], &[], DType::Float64).unwrap();
        assert!(reduce_to_scalar(ReduceOp::NanMax, &a).unwrap().is_nan());
    }

    #[test]
    fn test_nanmean_0d_nan() {
        let a = NdArray::from_f64_vec(&[f64::NAN], &[], DType::Float64).unwrap();
        assert!(reduce_to_scalar(ReduceOp::NanMean, &a).unwrap().is_nan());
    }

    #[test]
    fn test_nanmean_0d_non_nan() {
        let a = NdArray::from_f64_vec(&[5.0], &[], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::NanMean, &a).unwrap(), 5.0);
    }

    #[test]
    fn test_nanmax_0d_non_nan() {
        let a = NdArray::from_f64_vec(&[7.0], &[], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::NanMax, &a).unwrap(), 7.0);
    }

    #[test]
    fn test_nanmin_0d_non_nan() {
        let a = NdArray::from_f64_vec(&[3.0], &[], DType::Float64).unwrap();
        assert_eq!(reduce_to_scalar(ReduceOp::NanMin, &a).unwrap(), 3.0);
    }

    // -- NaN-aware reductions on transposed arrays --

    #[test]
    fn test_nansum_axis_transposed() {
        // a = [[1, NaN, 3], [4, 5, 6]], t = a.T shape [3,2]
        // t = [[1,4],[NaN,5],[3,6]] -> nansum axis=0 -> [4, 15]
        let a = NdArray::from_f64_vec(
            &[1.0, f64::NAN, 3.0, 4.0, 5.0, 6.0],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let t = a.transpose();
        let r = reduce_axis(ReduceOp::NanSum, &t, 0, None).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 4.0);
        assert_eq!(r.item(&[1]).unwrap(), 15.0);
    }

    // -- NanSum on int32 (no NaN possible, should just sum) --

    #[test]
    fn test_nansum_int32_upcasts() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Int32).unwrap();
        let opts = ReduceOptions {
            axis: None,
            keepdims: false,
            dtype: None,
        };
        let r = reduce(ReduceOp::NanSum, &a, &opts).unwrap();
        assert_eq!(r.dtype(), DType::Int64);
        assert_eq!(r.item(&[]).unwrap(), 6.0);
    }

    fn with_reduction_worker_counts(test: impl Fn(usize) + Sync) {
        #[cfg(feature = "parallel")]
        for workers in [1, 2] {
            rayon::ThreadPoolBuilder::new()
                .num_threads(workers)
                .build()
                .unwrap()
                .install(|| {
                    assert_eq!(rayon::current_num_threads(), workers);
                    test(workers);
                });
        }
        #[cfg(not(feature = "parallel"))]
        test(1);
    }

    #[cfg(feature = "parallel")]
    #[test]
    fn test_parallel_reduce_all_heuristic_threshold_and_workers() {
        with_reduction_worker_counts(|workers| {
            for (op, threshold) in [
                (ReduceOp::Sum, PARALLEL_REDUCE_ALL_MIN_ELEMS),
                (ReduceOp::Mean, PARALLEL_REDUCE_ALL_MIN_ELEMS),
                (ReduceOp::Prod, PARALLEL_REDUCE_ALL_MIN_ELEMS),
                (ReduceOp::NanSum, PARALLEL_REDUCE_ALL_MIN_ELEMS),
                (ReduceOp::Min, PARALLEL_REDUCE_ALL_MINMAX_MIN_ELEMS),
                (ReduceOp::Max, PARALLEL_REDUCE_ALL_MINMAX_MIN_ELEMS),
                (ReduceOp::ArgMin, PARALLEL_REDUCE_ALL_ARGMINMAX_MIN_ELEMS),
                (ReduceOp::ArgMax, PARALLEL_REDUCE_ALL_ARGMINMAX_MIN_ELEMS),
            ] {
                for size in [threshold - 1, threshold, threshold + 1] {
                    assert_eq!(
                        should_use_parallel_reduce_all(op, DType::Float64, true, size),
                        workers > 1 && size >= threshold,
                        "{op:?}, size={size}, workers={workers}",
                    );
                }
            }
        });
    }

    #[cfg(feature = "parallel")]
    #[test]
    fn test_parallel_reduce_all_heuristic_dtype_layout_and_operation() {
        with_reduction_worker_counts(|_| {
            for dtype in [DType::Float32, DType::Int32, DType::Int64] {
                assert!(!should_use_parallel_reduce_all(
                    ReduceOp::Sum,
                    dtype,
                    true,
                    usize::MAX,
                ));
            }
            assert!(!should_use_parallel_reduce_all(
                ReduceOp::Sum,
                DType::Float64,
                false,
                usize::MAX,
            ));
            for op in [ReduceOp::NanMean, ReduceOp::NanMin, ReduceOp::NanMax] {
                assert!(!should_use_parallel_reduce_all(
                    op,
                    DType::Float64,
                    true,
                    usize::MAX
                ));
            }
        });
    }

    #[test]
    fn test_full_reduction_sum_mean_worker_boundary() {
        let threshold = crate::tuning::PARALLEL_REDUCE_ALL_MIN_ELEMS;
        with_reduction_worker_counts(|workers| {
            for size in [threshold - 1, threshold, threshold + 1] {
                // Small integral values keep every intermediate sum exact;
                // differences in grouping need no widened floating tolerance.
                let data: Vec<f64> = (0..size).map(|i| (i % 9) as f64 - 4.0).collect();
                let expected = (0..size).map(|i| (i % 9) as i64 - 4).sum::<i64>() as f64;
                let a = arr_1d(&data);
                for (op, value) in [
                    (ReduceOp::Sum, expected),
                    (ReduceOp::NanSum, expected),
                    (ReduceOp::Mean, expected / size as f64),
                ] {
                    assert_eq!(
                        reduce_to_scalar(op, &a).unwrap(),
                        value,
                        "{op:?}, size={size}, workers={workers}"
                    );
                }
            }
        });
    }

    #[test]
    fn high_offset_grouping_is_independent_of_worker_count() {
        // NumPy 2.2.6, including both sides of the old chunk and pool
        // boundaries and more than one batch of ordered partials.
        with_reduction_worker_counts(|workers| {
            for (n, total) in [
                (65535, 65535000000196.6),
                (65536, 65536000000196.6),
                (65537, 65537000000196.6),
                (99999, 99999000000299.98),
                (100000, 100000000000300.0),
                (100001, 100001000000300.0),
                (1000000, 1000000000003002.1),
            ] {
                let data: Vec<_> = (0..n).map(|i| 1e9 + (i % 7) as f64 * 0.001).collect();
                let a = arr_1d(&data);
                // The seven represented offsets are exact multiples of
                // 2^-23. Count their occurrences independently of grouping.
                let residual: f64 = (0..7)
                    .map(|i| (data[i] - 1e9) * ((n + 6 - i) / 7) as f64)
                    .sum();
                let mean = 1e9 + residual / n as f64;
                for (op, expected) in [
                    (ReduceOp::Sum, total),
                    (ReduceOp::NanSum, total),
                    (ReduceOp::Mean, mean),
                    (ReduceOp::NanMean, mean),
                ] {
                    assert_eq!(
                        reduce_to_scalar(op, &a).unwrap(),
                        expected,
                        "{op:?}, n={n}, workers={workers}"
                    );
                }
            }
        });
    }

    #[test]
    fn test_full_reduction_nonfinite_worker_paths() {
        let size = crate::tuning::PARALLEL_REDUCE_ALL_MIN_ELEMS + 1;
        let chunk = crate::tuning::PARALLEL_REDUCE_CHUNK_ELEMS;
        with_reduction_worker_counts(|workers| {
            for position in [0, chunk - 1, chunk, size - 1] {
                for special in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
                    let mut data = vec![1.0; size];
                    data[position] = special;
                    let a = arr_1d(&data);
                    for op in [
                        ReduceOp::Sum,
                        ReduceOp::Mean,
                        ReduceOp::Prod,
                        ReduceOp::NanSum,
                    ] {
                        let actual = reduce_to_scalar(op, &a).unwrap();
                        if special.is_nan() && op == ReduceOp::NanSum {
                            assert_eq!(actual, (size - 1) as f64);
                        } else if special.is_nan() {
                            assert!(
                                actual.is_nan(),
                                "{op:?}, position={position}, workers={workers}"
                            );
                        } else {
                            assert_eq!(
                                actual, special,
                                "{op:?}, position={position}, workers={workers}"
                            );
                        }
                    }
                }
            }
            let mut data = vec![1.0; size];
            data[chunk - 1] = f64::INFINITY;
            data[chunk] = f64::NEG_INFINITY;
            let a = arr_1d(&data);
            for op in [ReduceOp::Sum, ReduceOp::Mean, ReduceOp::NanSum] {
                assert!(reduce_to_scalar(op, &a).unwrap().is_nan());
            }
        });
    }

    #[test]
    fn test_full_reduction_zero_and_product_worker_paths() {
        let size = crate::tuning::PARALLEL_REDUCE_ALL_MIN_ELEMS + 1;
        with_reduction_worker_counts(|_| {
            for value in [f64::NAN, -0.0] {
                let a = arr_1d(&vec![value; size]);
                assert_eq!(
                    reduce_to_scalar(ReduceOp::NanSum, &a).unwrap().to_bits(),
                    0.0f64.to_bits()
                );
            }
            let mut data = vec![1.0; size];
            data[0] = -0.0;
            let a = arr_1d(&data);
            assert_eq!(
                reduce_to_scalar(ReduceOp::Prod, &a).unwrap().to_bits(),
                (-0.0f64).to_bits()
            );
            data[0] = -2.0;
            data[size - 1] = 4.0;
            assert_eq!(
                reduce_to_scalar(ReduceOp::Prod, &arr_1d(&data)).unwrap(),
                -8.0
            );
            data[0] = 0.0;
            data[size - 1] = f64::INFINITY;
            assert!(reduce_to_scalar(ReduceOp::Prod, &arr_1d(&data))
                .unwrap()
                .is_nan());
        });
    }

    #[test]
    fn test_full_reduction_extrema_worker_paths() {
        let size = crate::tuning::PARALLEL_REDUCE_ALL_ARGMINMAX_MIN_ELEMS + 1;
        let chunk = crate::tuning::PARALLEL_REDUCE_CHUNK_ELEMS;
        with_reduction_worker_counts(|workers| {
            let mut data = vec![0.0; size];
            data[chunk - 1] = -2.0;
            data[size - 2] = -2.0;
            data[chunk] = 3.0;
            data[size - 1] = 3.0;
            let a = arr_1d(&data);
            for (op, expected) in [
                (ReduceOp::Min, -2.0),
                (ReduceOp::Max, 3.0),
                (ReduceOp::ArgMin, (chunk - 1) as f64),
                (ReduceOp::ArgMax, chunk as f64),
            ] {
                assert_eq!(
                    reduce_to_scalar(op, &a).unwrap(),
                    expected,
                    "{op:?}, workers={workers}"
                );
            }
            data[chunk] = f64::NAN;
            data[size - 1] = f64::NAN;
            let a = arr_1d(&data);
            for op in [ReduceOp::Min, ReduceOp::Max] {
                assert!(reduce_to_scalar(op, &a).unwrap().is_nan());
            }
            for op in [ReduceOp::ArgMin, ReduceOp::ArgMax] {
                assert_eq!(reduce_to_scalar(op, &a).unwrap(), chunk as f64);
            }
        });
    }

    #[test]
    fn test_full_reduction_views_worker_paths() {
        let size = crate::tuning::PARALLEL_REDUCE_ALL_MIN_ELEMS + 2;
        with_reduction_worker_counts(|workers| {
            let data: Vec<f64> = (0..size).map(|i| (i % 9) as f64 - 4.0).collect();
            let expected = (0..size).map(|i| (i % 9) as i64 - 4).sum::<i64>() as f64;
            let mut storage = vec![f64::NAN];
            storage.extend_from_slice(&data);
            storage.push(f64::NAN);
            let owner = arr_1d(&storage);
            let offset = owner
                .slice_axis(0, Some(1), Some((size + 1) as isize), 1)
                .unwrap();
            assert!(offset.is_c_contiguous());
            assert!(offset.offset() > 0);
            let reversed = offset.slice_axis(0, None, None, -1).unwrap();
            let matrix = NdArray::from_f64_vec(&data, &[2, size / 2], DType::Float64).unwrap();
            let transposed = matrix.transpose();
            assert!(!reversed.is_c_contiguous());
            assert!(!transposed.is_c_contiguous());
            for a in [&offset, &reversed, &transposed] {
                assert_eq!(
                    reduce_to_scalar(ReduceOp::Sum, a).unwrap(),
                    expected,
                    "workers={workers}"
                );
                assert_eq!(
                    reduce_to_scalar(ReduceOp::Mean, a).unwrap(),
                    expected / size as f64
                );
            }
        });
    }
}
