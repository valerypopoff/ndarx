// Reduction engine
//
// Supports: sum, mean, min, max, argmin, argmax, prod
// Features: axis parameter (single, multi, or all), keepdims, empty array handling
// Implementation: strided iteration in f64 space

use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::flags::ArrayFlags;
use crate::ndarray::NdArray;
use std::sync::Arc;

// ---------------------------------------------------------------------------
// Contiguous fast-path helpers (P0-B)
// ---------------------------------------------------------------------------

/// Try to reinterpret a byte sub-slice as a typed slice.
/// Returns `None` if alignment requirements are not met.
#[inline]
fn try_as_f64(buf: &[u8], offset: usize, count: usize) -> Option<&[f64]> {
    let end = offset.checked_add(count.checked_mul(8)?)?;
    if end > buf.len() {
        return None;
    }
    bytemuck::try_cast_slice(&buf[offset..end]).ok()
}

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
fn sum_f64_unrolled(slice: &[f64]) -> f64 {
    let len = slice.len();
    let mut i = 0usize;
    let mut s0 = 0.0f64;
    let mut s1 = 0.0f64;
    let mut s2 = 0.0f64;
    let mut s3 = 0.0f64;

    while i + 4 <= len {
        s0 += slice[i];
        s1 += slice[i + 1];
        s2 += slice[i + 2];
        s3 += slice[i + 3];
        i += 4;
    }

    let mut sum = (s0 + s1) + (s2 + s3);
    while i < len {
        sum += slice[i];
        i += 1;
    }
    sum
}

#[inline]
fn sum_f64(slice: &[f64]) -> f64 {
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    {
        if std::is_x86_feature_detected!("avx2") {
            // SAFETY: guarded by runtime AVX2 feature detection.
            return unsafe { sum_f64_avx2(slice) };
        }
    }
    sum_f64_unrolled(slice)
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn sum_f64_avx2(slice: &[f64]) -> f64 {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{
        __m256d, _mm256_add_pd, _mm256_loadu_pd, _mm256_setzero_pd, _mm256_storeu_pd,
    };
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{
        __m256d, _mm256_add_pd, _mm256_loadu_pd, _mm256_setzero_pd, _mm256_storeu_pd,
    };

    let len = slice.len();
    let mut i = 0usize;
    let mut acc: __m256d = _mm256_setzero_pd();

    while i + 4 <= len {
        let v = unsafe { _mm256_loadu_pd(slice.as_ptr().add(i)) };
        acc = _mm256_add_pd(acc, v);
        i += 4;
    }

    let mut lanes = [0.0f64; 4];
    unsafe { _mm256_storeu_pd(lanes.as_mut_ptr(), acc) };
    let mut sum = (lanes[0] + lanes[1]) + (lanes[2] + lanes[3]);
    while i < len {
        sum += slice[i];
        i += 1;
    }
    sum
}

#[inline]
fn nansum_f64_unrolled(slice: &[f64]) -> f64 {
    let len = slice.len();
    let mut i = 0usize;
    let mut s0 = 0.0f64;
    let mut s1 = 0.0f64;
    let mut s2 = 0.0f64;
    let mut s3 = 0.0f64;

    while i + 4 <= len {
        let v0 = slice[i];
        if !v0.is_nan() {
            s0 += v0;
        }
        let v1 = slice[i + 1];
        if !v1.is_nan() {
            s1 += v1;
        }
        let v2 = slice[i + 2];
        if !v2.is_nan() {
            s2 += v2;
        }
        let v3 = slice[i + 3];
        if !v3.is_nan() {
            s3 += v3;
        }
        i += 4;
    }

    let mut sum = (s0 + s1) + (s2 + s3);
    while i < len {
        let v = slice[i];
        if !v.is_nan() {
            sum += v;
        }
        i += 1;
    }
    sum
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
        if v0 < m0 { m0 = v0; }
        if v1 < m1 { m1 = v1; }
        if v2 < m2 { m2 = v2; }
        if v3 < m3 { m3 = v3; }
        i += 4;
    }
    let mut result = if m0 < m1 { m0 } else { m1 };
    let m23 = if m2 < m3 { m2 } else { m3 };
    if m23 < result { result = m23; }
    while i < len {
        has_nan = has_nan || slice[i].is_nan();
        if slice[i] < result { result = slice[i]; }
        i += 1;
    }
    if has_nan { return f64::NAN; }
    result
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "sse2")]
unsafe fn min_f64_nan_propagating_sse2(slice: &[f64]) -> f64 {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{__m128d, _mm_loadu_pd, _mm_min_pd, _mm_storeu_pd, _mm_cmpunord_pd, _mm_movemask_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{__m128d, _mm_loadu_pd, _mm_min_pd, _mm_storeu_pd, _mm_cmpunord_pd, _mm_movemask_pd};

    debug_assert!(!slice.is_empty());
    let len = slice.len();
    let mut i = 0usize;
    let mut acc: __m128d = _mm_loadu_pd(slice.as_ptr());
    let mut has_nan = _mm_movemask_pd(_mm_cmpunord_pd(acc, acc)) != 0;
    i += 2;

    while i + 2 <= len {
        let v = _mm_loadu_pd(slice.as_ptr().add(i));
        if _mm_movemask_pd(_mm_cmpunord_pd(v, v)) != 0 { has_nan = true; }
        acc = _mm_min_pd(acc, v);
        i += 2;
    }

    let mut lanes = [0.0f64; 2];
    _mm_storeu_pd(lanes.as_mut_ptr(), acc);
    let mut result = if lanes[0] < lanes[1] { lanes[0] } else { lanes[1] };

    while i < len {
        has_nan = has_nan || slice[i].is_nan();
        if slice[i] < result {
            result = slice[i];
        }
        i += 1;
    }

    if has_nan { return f64::NAN; }
    result
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn max_f64_nan_propagating_avx2(slice: &[f64]) -> f64 {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{__m256d, _mm256_loadu_pd, _mm256_max_pd, _mm256_storeu_pd, _mm256_cmp_pd, _mm256_movemask_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{__m256d, _mm256_loadu_pd, _mm256_max_pd, _mm256_storeu_pd, _mm256_cmp_pd, _mm256_movemask_pd};

    debug_assert!(!slice.is_empty());
    let len = slice.len();
    let mut i = 0usize;
    let mut acc: __m256d = _mm256_loadu_pd(slice.as_ptr());
    let mut has_nan = _mm256_movemask_pd(_mm256_cmp_pd(acc, acc, 0x03)) != 0;
    i += 4;

    while i + 4 <= len {
        let v = _mm256_loadu_pd(slice.as_ptr().add(i));
        if _mm256_movemask_pd(_mm256_cmp_pd(v, v, 0x03)) != 0 { has_nan = true; }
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

    if has_nan { return f64::NAN; }
    result
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn min_f64_nan_propagating_avx2(slice: &[f64]) -> f64 {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{__m256d, _mm256_loadu_pd, _mm256_min_pd, _mm256_storeu_pd, _mm256_cmp_pd, _mm256_movemask_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{__m256d, _mm256_loadu_pd, _mm256_min_pd, _mm256_storeu_pd, _mm256_cmp_pd, _mm256_movemask_pd};

    debug_assert!(!slice.is_empty());
    let len = slice.len();
    let mut i = 0usize;
    let mut acc: __m256d = _mm256_loadu_pd(slice.as_ptr());
    let mut has_nan = _mm256_movemask_pd(_mm256_cmp_pd(acc, acc, 0x03)) != 0;
    i += 4;

    while i + 4 <= len {
        let v = _mm256_loadu_pd(slice.as_ptr().add(i));
        if _mm256_movemask_pd(_mm256_cmp_pd(v, v, 0x03)) != 0 { has_nan = true; }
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

    if has_nan { return f64::NAN; }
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
    use std::arch::x86::{__m128d, _mm_loadu_pd, _mm_max_pd, _mm_storeu_pd, _mm_cmpunord_pd, _mm_movemask_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{__m128d, _mm_loadu_pd, _mm_max_pd, _mm_storeu_pd, _mm_cmpunord_pd, _mm_movemask_pd};

    debug_assert!(!slice.is_empty());
    let len = slice.len();
    let mut i = 0usize;
    let mut acc: __m128d = _mm_loadu_pd(slice.as_ptr());
    let mut has_nan = _mm_movemask_pd(_mm_cmpunord_pd(acc, acc)) != 0;
    i += 2;

    while i + 2 <= len {
        let v = _mm_loadu_pd(slice.as_ptr().add(i));
        if _mm_movemask_pd(_mm_cmpunord_pd(v, v)) != 0 { has_nan = true; }
        acc = _mm_max_pd(acc, v);
        i += 2;
    }

    let mut lanes = [0.0f64; 2];
    _mm_storeu_pd(lanes.as_mut_ptr(), acc);
    let mut result = if lanes[0] > lanes[1] { lanes[0] } else { lanes[1] };

    while i < len {
        has_nan = has_nan || slice[i].is_nan();
        if slice[i] > result {
            result = slice[i];
        }
        i += 1;
    }

    if has_nan { return f64::NAN; }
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
        if v0 > m0 { m0 = v0; }
        if v1 > m1 { m1 = v1; }
        if v2 > m2 { m2 = v2; }
        if v3 > m3 { m3 = v3; }
        i += 4;
    }
    let mut result = if m0 > m1 { m0 } else { m1 };
    let m23 = if m2 > m3 { m2 } else { m3 };
    if m23 > result { result = m23; }
    while i < len {
        has_nan = has_nan || slice[i].is_nan();
        if slice[i] > result { result = slice[i]; }
        i += 1;
    }
    if has_nan { return f64::NAN; }
    result
}

/// Contiguous fast-path reduction for all elements.
/// Returns `Some(result)` if the fast path was taken, `None` to fall back.
fn reduce_all_contiguous(op: ReduceOp, a: &NdArray) -> Option<NdarxResult<f64>> {
    let buf = a.buffer();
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

/// Fast-path reduction over a contiguous `&[f64]` slice.
/// Handles all reduction ops with correct NaN semantics.
fn reduce_typed_slice_f64(op: ReduceOp, slice: &[f64]) -> NdarxResult<f64> {
    debug_assert!(!slice.is_empty());
    match op {
        ReduceOp::Sum => Ok(sum_f64(slice)),
        ReduceOp::Prod => Ok(slice.iter().copied().product()),
        ReduceOp::Mean => Ok(sum_f64(slice) / slice.len() as f64),
        ReduceOp::Min => Ok(min_f64_nan_propagating(slice)),
        ReduceOp::Max => Ok(max_f64_nan_propagating(slice)),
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
        ReduceOp::NanSum => {
            // IEEE 754: -0.0 + 0.0 = +0.0, ensures NumPy-compatible +0 for all-NaN
            let r = nansum_f64_unrolled(slice);
            Ok(r + 0.0)
        }
        ReduceOp::NanMean => {
            let mut acc = 0.0f64;
            let mut count = 0usize;
            for &v in slice {
                if !v.is_nan() {
                    acc += v;
                    count += 1;
                }
            }
            if count == 0 {
                Ok(f64::NAN)
            } else {
                Ok(acc / count as f64)
            }
        }
        ReduceOp::NanMin => {
            let first = slice[0];
            Ok(slice[1..].iter().copied().fold(first, |acc, v| {
                if acc.is_nan() || (!v.is_nan() && v < acc) {
                    v
                } else {
                    acc
                }
            }))
        }
        ReduceOp::NanMax => {
            let first = slice[0];
            Ok(slice[1..].iter().copied().fold(first, |acc, v| {
                if acc.is_nan() || (!v.is_nan() && v > acc) {
                    v
                } else {
                    acc
                }
            }))
        }
    }
}

fn reduce_typed_slice_f32(op: ReduceOp, slice: &[f32]) -> NdarxResult<f64> {
    debug_assert!(!slice.is_empty());
    match op {
        ReduceOp::Sum => {
            let mut acc = 0.0f32;
            for &v in slice {
                acc += v;
            }
            Ok(acc as f64)
        }
        ReduceOp::Prod => {
            let mut acc = 1.0f32;
            for &v in slice {
                acc *= v;
            }
            Ok(acc as f64)
        }
        ReduceOp::Mean => {
            let mut acc = 0.0f32;
            for &v in slice {
                acc += v;
            }
            Ok((acc / slice.len() as f32) as f64)
        }
        ReduceOp::Min => {
            let mut best = slice[0];
            for &v in &slice[1..] {
                if v < best || v.is_nan() {
                    best = v;
                }
            }
            Ok(best as f64)
        }
        ReduceOp::Max => {
            let mut best = slice[0];
            for &v in &slice[1..] {
                if v > best || v.is_nan() {
                    best = v;
                }
            }
            Ok(best as f64)
        }
        ReduceOp::ArgMin => {
            let mut best = slice[0];
            let mut idx = 0usize;
            for (i, &v) in slice.iter().enumerate().skip(1) {
                if v < best || (v.is_nan() && !best.is_nan()) {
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
                if v > best || (v.is_nan() && !best.is_nan()) {
                    best = v;
                    idx = i;
                }
            }
            Ok(idx as f64)
        }
        ReduceOp::NanSum => {
            let mut acc = 0.0f32;
            for &v in slice {
                if !v.is_nan() {
                    acc += v;
                }
            }
            Ok(acc as f64 + 0.0)
        }
        ReduceOp::NanMean => {
            let mut acc = 0.0f32;
            let mut count = 0usize;
            for &v in slice {
                if !v.is_nan() {
                    acc += v;
                    count += 1;
                }
            }
            if count == 0 {
                Ok(f64::NAN)
            } else {
                Ok((acc / count as f32) as f64)
            }
        }
        ReduceOp::NanMin => {
            let mut best = slice[0];
            for &v in &slice[1..] {
                if best.is_nan() || (!v.is_nan() && v < best) {
                    best = v;
                }
            }
            Ok(best as f64)
        }
        ReduceOp::NanMax => {
            let mut best = slice[0];
            for &v in &slice[1..] {
                if best.is_nan() || (!v.is_nan() && v > best) {
                    best = v;
                }
            }
            Ok(best as f64)
        }
    }
}

fn reduce_typed_slice_i32(op: ReduceOp, slice: &[i32]) -> NdarxResult<f64> {
    debug_assert!(!slice.is_empty());
    match op {
        ReduceOp::Sum | ReduceOp::NanSum => {
            let mut acc: i64 = 0;
            for &v in slice {
                acc += v as i64;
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
            let mut acc: i64 = 0;
            for &v in slice {
                acc += v as i64;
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
}

fn reduce_typed_slice_i64(op: ReduceOp, slice: &[i64]) -> NdarxResult<f64> {
    debug_assert!(!slice.is_empty());
    match op {
        ReduceOp::Sum | ReduceOp::NanSum => {
            let mut acc: i128 = 0;
            for &v in slice {
                acc += v as i128;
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
            let mut acc: i128 = 0;
            for &v in slice {
                acc += v as i128;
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
}

// ---------------------------------------------------------------------------
// Parallel full-reduction fast path (P1-B)
// ---------------------------------------------------------------------------

#[cfg(feature = "parallel")]
const PARALLEL_REDUCE_ALL_MIN_ELEMS: usize = 100_000;
#[cfg(feature = "parallel")]
const PARALLEL_REDUCE_CHUNK_ELEMS: usize = 65_536;
#[cfg(feature = "parallel")]
const PARALLEL_REDUCE_ALL_ARGMINMAX_MIN_ELEMS: usize = 500_000;
#[cfg(feature = "parallel")]
const PARALLEL_REDUCE_ALL_MINMAX_MIN_ELEMS: usize = 200_000;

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

    match op {
        ReduceOp::ArgMin | ReduceOp::ArgMax => size >= PARALLEL_REDUCE_ALL_ARGMINMAX_MIN_ELEMS,
        ReduceOp::Min | ReduceOp::Max => size >= PARALLEL_REDUCE_ALL_MINMAX_MIN_ELEMS,
        ReduceOp::Sum
        | ReduceOp::Mean
        | ReduceOp::Prod
        | ReduceOp::NanSum => size >= PARALLEL_REDUCE_ALL_MIN_ELEMS,
        _ => false,
    }
}

#[cfg(feature = "parallel")]
#[inline]
fn argmin_prefers_candidate(cand_val: f64, cand_idx: usize, best_val: f64, best_idx: usize) -> bool {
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
fn argmax_prefers_candidate(cand_val: f64, cand_idx: usize, best_val: f64, best_idx: usize) -> bool {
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
    let buf = a.buffer();
    let offset = a.offset();
    let size = a.size();

    if a.dtype() != DType::Float64 {
        return None;
    }

    let slice = try_as_f64(buf, offset, size)?;

    use rayon::prelude::*;

    match op {
        ReduceOp::Sum => Some(Ok(
            slice
                .par_chunks(PARALLEL_REDUCE_CHUNK_ELEMS)
                .map(sum_f64_unrolled)
                .sum::<f64>(),
        )),
        ReduceOp::Mean => Some(Ok(
            slice
                .par_chunks(PARALLEL_REDUCE_CHUNK_ELEMS)
                .map(sum_f64_unrolled)
                .sum::<f64>()
                / size as f64,
        )),
        ReduceOp::Prod => Some(Ok(slice.par_iter().copied().product())),
        ReduceOp::Min => {
            let result = slice
                .par_chunks(PARALLEL_REDUCE_CHUNK_ELEMS)
                .map(min_f64_nan_propagating)
                .reduce(|| f64::INFINITY, |a, b| {
                    if a.is_nan() || b.is_nan() { f64::NAN }
                    else if b < a { b } else { a }
                });
            Some(Ok(result))
        }
        ReduceOp::Max => {
            let result = slice
                .par_chunks(PARALLEL_REDUCE_CHUNK_ELEMS)
                .map(max_f64_nan_propagating)
                .reduce(|| f64::NEG_INFINITY, |a, b| {
                    if a.is_nan() || b.is_nan() { f64::NAN }
                    else if b > a { b } else { a }
                });
            Some(Ok(result))
        }
        ReduceOp::NanSum => {
            let r: f64 = slice
                .par_chunks(PARALLEL_REDUCE_CHUNK_ELEMS)
                .map(nansum_f64_unrolled)
                .sum();
            Some(Ok(r + 0.0))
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
    let buf = a.buffer();
    let offset = a.offset();
    let size = a.size();

    match dtype {
        DType::Float64 => {
            let slice = try_as_f64(buf, offset, size)?;

            // Case 1: Reducing the last axis — rows are contiguous chunks
            if axis == ndim - 1 {
                #[cfg(feature = "parallel")]
                if out_size > 1000 {
                    use rayon::prelude::*;
                    let results: std::result::Result<Vec<f64>, _> = slice
                        .par_chunks_exact(axis_len)
                        .map(|chunk| reduce_typed_slice_f64(op, chunk))
                        .collect();
                    return match results {
                        Ok(v) => Some(Ok(v)),
                        Err(e) => Some(Err(e)),
                    };
                }

                let mut results = Vec::with_capacity(out_size);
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
                #[cfg(feature = "parallel")]
                if out_size > 1000 {
                    use rayon::prelude::*;
                    let results: std::result::Result<Vec<f64>, _> = slice
                        .par_chunks_exact(axis_len)
                        .map(|chunk| reduce_typed_slice_f32(op, chunk))
                        .collect();
                    return match results {
                        Ok(v) => Some(Ok(v)),
                        Err(e) => Some(Err(e)),
                    };
                }

                let mut results = Vec::with_capacity(out_size);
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
        ReduceOp::Sum | ReduceOp::Mean | ReduceOp::Min | ReduceOp::Max | ReduceOp::Prod => {}
        ReduceOp::NanSum | ReduceOp::NanMin | ReduceOp::NanMax => {}
        _ => return None, // ArgMin, ArgMax, NanMean need index tracking
    }

    let mut acc = slice[..cols].to_vec();

    match op {
        ReduceOp::Sum | ReduceOp::Mean => {
            for r in 1..rows {
                let row = &slice[r * cols..(r + 1) * cols];
                for (a, &v) in acc.iter_mut().zip(row.iter()) {
                    *a += v;
                }
            }
            if matches!(op, ReduceOp::Mean) {
                let rows_f = rows as f64;
                for a in acc.iter_mut() {
                    *a /= rows_f;
                }
            }
        }
        ReduceOp::Min => {
            for r in 1..rows {
                let row = &slice[r * cols..(r + 1) * cols];
                for (a, &v) in acc.iter_mut().zip(row.iter()) {
                    if v < *a || v.is_nan() {
                        *a = v;
                    }
                }
            }
        }
        ReduceOp::Max => {
            for r in 1..rows {
                let row = &slice[r * cols..(r + 1) * cols];
                for (a, &v) in acc.iter_mut().zip(row.iter()) {
                    if v > *a || v.is_nan() {
                        *a = v;
                    }
                }
            }
        }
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
                    if a.is_nan() || (!v.is_nan() && v < *a) {
                        *a = v;
                    }
                }
            }
        }
        ReduceOp::NanMax => {
            for r in 1..rows {
                let row = &slice[r * cols..(r + 1) * cols];
                for (a, &v) in acc.iter_mut().zip(row.iter()) {
                    if a.is_nan() || (!v.is_nan() && v > *a) {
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
                if v < best || v.is_nan() {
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
                if v > best || v.is_nan() {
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
                if best.is_nan() || (!v.is_nan() && v < best) {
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
                if best.is_nan() || (!v.is_nan() && v > best) {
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
    let slice = try_full_as_f64(a.buffer())?;

    let mut values = Vec::with_capacity(out_len);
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

#[allow(clippy::expect_used)]
fn expect_byte(bytes: &[u8], message: &'static str) -> u8 {
    *bytes.first().expect(message)
}

#[allow(clippy::expect_used)]
fn expect_prefix<const N: usize>(bytes: &[u8], message: &'static str) -> [u8; N] {
    bytes
        .get(..N)
        .and_then(|slice| slice.try_into().ok())
        .expect(message)
}

fn decode_element(bytes: &[u8], dtype: DType) -> f64 {
    match dtype {
        DType::Bool => {
            if expect_byte(
                bytes,
                "reduce decode invariant violated: bool requires 1 byte",
            ) != 0
            {
                1.0
            } else {
                0.0
            }
        }
        DType::Int8 => i8::from_ne_bytes([expect_byte(
            bytes,
            "reduce decode invariant violated: int8 requires 1 byte",
        )]) as f64,
        DType::Int16 => i16::from_ne_bytes(expect_prefix(
            bytes,
            "reduce decode invariant violated: int16 requires 2 bytes",
        )) as f64,
        DType::Int32 => i32::from_ne_bytes(expect_prefix(
            bytes,
            "reduce decode invariant violated: int32 requires 4 bytes",
        )) as f64,
        DType::Int64 => i64::from_ne_bytes(expect_prefix(
            bytes,
            "reduce decode invariant violated: int64 requires 8 bytes",
        )) as f64,
        DType::Uint8 => expect_byte(
            bytes,
            "reduce decode invariant violated: uint8 requires 1 byte",
        ) as f64,
        DType::Uint16 => u16::from_ne_bytes(expect_prefix(
            bytes,
            "reduce decode invariant violated: uint16 requires 2 bytes",
        )) as f64,
        DType::Uint32 => u32::from_ne_bytes(expect_prefix(
            bytes,
            "reduce decode invariant violated: uint32 requires 4 bytes",
        )) as f64,
        DType::Uint64 => u64::from_ne_bytes(expect_prefix(
            bytes,
            "reduce decode invariant violated: uint64 requires 8 bytes",
        )) as f64,
        DType::Float16 => half::f16::from_ne_bytes(expect_prefix(
            bytes,
            "reduce decode invariant violated: float16 requires 2 bytes",
        ))
        .to_f64(),
        DType::Float32 => f32::from_ne_bytes(expect_prefix(
            bytes,
            "reduce decode invariant violated: float32 requires 4 bytes",
        )) as f64,
        DType::Float64 => f64::from_ne_bytes(expect_prefix(
            bytes,
            "reduce decode invariant violated: float64 requires 8 bytes",
        )),
        DType::Complex64 => f32::from_ne_bytes(expect_prefix(
            bytes,
            "reduce decode invariant violated: complex64 real part requires 4 bytes",
        )) as f64,
        DType::Complex128 => f64::from_ne_bytes(expect_prefix(
            bytes,
            "reduce decode invariant violated: complex128 real part requires 8 bytes",
        )),
    }
}

fn encode_element(val: f64, dtype: DType, out: &mut Vec<u8>) {
    use crate::dtype::{wrap_signed_from_f64, wrap_unsigned_from_f64};
    match dtype {
        DType::Bool => out.push(if val != 0.0 { 1 } else { 0 }),
        DType::Int8 => out.extend_from_slice(&(wrap_signed_from_f64(val, 8) as i8).to_ne_bytes()),
        DType::Int16 => {
            out.extend_from_slice(&(wrap_signed_from_f64(val, 16) as i16).to_ne_bytes())
        }
        DType::Int32 => {
            out.extend_from_slice(&(wrap_signed_from_f64(val, 32) as i32).to_ne_bytes())
        }
        DType::Int64 => out.extend_from_slice(&wrap_signed_from_f64(val, 64).to_ne_bytes()),
        DType::Uint8 => {
            out.extend_from_slice(&(wrap_unsigned_from_f64(val, 8) as u8).to_ne_bytes())
        }
        DType::Uint16 => {
            out.extend_from_slice(&(wrap_unsigned_from_f64(val, 16) as u16).to_ne_bytes())
        }
        DType::Uint32 => {
            out.extend_from_slice(&(wrap_unsigned_from_f64(val, 32) as u32).to_ne_bytes())
        }
        DType::Uint64 => out.extend_from_slice(&wrap_unsigned_from_f64(val, 64).to_ne_bytes()),
        DType::Float16 => out.extend_from_slice(&half::f16::from_f64(val).to_ne_bytes()),
        DType::Float32 => out.extend_from_slice(&(val as f32).to_ne_bytes()),
        DType::Float64 => out.extend_from_slice(&val.to_ne_bytes()),
        DType::Complex64 => {
            out.extend_from_slice(&(val as f32).to_ne_bytes());
            out.extend_from_slice(&0.0f32.to_ne_bytes());
        }
        DType::Complex128 => {
            out.extend_from_slice(&val.to_ne_bytes());
            out.extend_from_slice(&0.0f64.to_ne_bytes());
        }
    }
}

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

#[inline]
fn strided_offset(indices: &[usize], strides: &[isize], base_offset: usize) -> usize {
    let mut off = base_offset as isize;
    for (idx, &stride) in indices.iter().zip(strides.iter()) {
        off += *idx as isize * stride;
    }
    off as usize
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
            if input_dtype.is_complex() {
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

/// Reduce ALL elements to a single scalar value.
fn reduce_all(op: ReduceOp, a: &NdArray) -> NdarxResult<f64> {
    let size = a.size();
    if size == 0 {
        return reduction_identity(op);
    }

    let buf = a.buffer();
    let offset = a.offset();
    let dtype = a.dtype();
    let shape = a.shape();
    let strides = a.strides_bytes();
    let ndim = a.ndim();

    if ndim == 0 {
        // For ArgMin/ArgMax, the only element is at index 0
        if matches!(op, ReduceOp::ArgMin | ReduceOp::ArgMax) {
            return Ok(0.0);
        }
        let v = read_element(buf, offset, dtype);
        return match op {
            ReduceOp::NanSum => Ok(if v.is_nan() { 0.0 } else { v }),
            _ => Ok(v),
        };
    }

    // --- Parallel contiguous fast path (P1-B) ---
    // Only use rayon when large enough to amortize parallel scheduling overhead.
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
                if v < acc || v.is_nan() {
                    acc = v;
                }
            }
            Ok(acc)
        }
        ReduceOp::Max => {
            let mut acc = first_val;
            while increment_indices(&mut indices, shape) {
                let v = read_element(buf, strided_offset(&indices, strides, offset), dtype);
                if v > acc || v.is_nan() {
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
                if acc.is_nan() || (!v.is_nan() && v < acc) {
                    acc = v;
                }
            }
            Ok(acc)
        }
        ReduceOp::NanMax => {
            let mut acc = first_val;
            while increment_indices(&mut indices, shape) {
                let v = read_element(buf, strided_offset(&indices, strides, offset), dtype);
                if acc.is_nan() || (!v.is_nan() && v > acc) {
                    acc = v;
                }
            }
            Ok(acc)
        }
    }
}

// ---------------------------------------------------------------------------
// Single-axis reduction
// ---------------------------------------------------------------------------

/// Reduce along a single axis, producing an (ndim-1)-dimensional result.
fn reduce_axis(
    op: ReduceOp,
    a: &NdArray,
    axis: usize,
    override_dtype: Option<DType>,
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
    let out_size: usize = if out_shape.is_empty() {
        1
    } else {
        out_shape.iter().product()
    };

    if axis_len == 0 {
        // Empty reduction along this axis
        let identity = reduction_identity(op)?;
        let result_dtype = reduce_result_dtype(op, a.dtype(), override_dtype);
        let itemsize = result_dtype.itemsize();
        let mut buffer = Vec::with_capacity(out_size * itemsize);
        for _ in 0..out_size {
            encode_element(identity, result_dtype, &mut buffer);
        }
        let strides = NdArray::c_strides(&out_shape, itemsize);
        return Ok(NdArray::from_raw_parts_unchecked(
            Arc::new(buffer),
            out_shape.clone(),
            strides,
            0,
            result_dtype,
            ArrayFlags::new_c_owned(&out_shape),
        ));
    }

    let result_dtype = reduce_result_dtype(op, a.dtype(), override_dtype);
    let itemsize = result_dtype.itemsize();

    // --- Contiguous axis-reduction fast path (P1-B) ---
    if let Some(result) = reduce_axis_contiguous(op, a, axis, axis_len, out_size) {
        let values = result?;
        let mut out_buffer = Vec::with_capacity(out_size * itemsize);
        for &v in &values {
            encode_element(v, result_dtype, &mut out_buffer);
        }
        let strides = NdArray::c_strides(&out_shape, itemsize);
        return Ok(NdArray::from_raw_parts_unchecked(
            Arc::new(out_buffer),
            out_shape.clone(),
            strides,
            0,
            result_dtype,
            ArrayFlags::new_c_owned(&out_shape),
        ));
    }

    // --- Non-contiguous 2-D Float64 axis fast path (P1-C) ---
    if let Some(result) = reduce_axis2d_strided_f64(op, a, axis) {
        let values = result?;
        let mut out_buffer = Vec::with_capacity(out_size * itemsize);
        for &v in &values {
            encode_element(v, result_dtype, &mut out_buffer);
        }
        let strides = NdArray::c_strides(&out_shape, itemsize);
        return Ok(NdArray::from_raw_parts_unchecked(
            Arc::new(out_buffer),
            out_shape.clone(),
            strides,
            0,
            result_dtype,
            ArrayFlags::new_c_owned(&out_shape),
        ));
    }

    let mut out_buffer = Vec::with_capacity(out_size * itemsize);

    let buf = a.buffer();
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
                    if v < acc || v.is_nan() {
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
                    if v > acc || v.is_nan() {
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
                    if acc.is_nan() || (!v.is_nan() && v < acc) {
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
                    if acc.is_nan() || (!v.is_nan() && v > acc) {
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

    let strides = NdArray::c_strides(&out_shape, itemsize);

    Ok(NdArray::from_raw_parts_unchecked(
        Arc::new(out_buffer),
        out_shape.clone(),
        strides,
        0,
        result_dtype,
        ArrayFlags::new_c_owned(&out_shape),
    ))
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
            let val = reduce_all(op, a)?;
            let result_dtype = reduce_result_dtype(op, a.dtype(), opts.dtype);
            let itemsize = result_dtype.itemsize();
            let mut buffer = Vec::with_capacity(itemsize);
            encode_element(val, result_dtype, &mut buffer);

            if opts.keepdims {
                // Keep all dims as size 1
                let out_shape: Vec<usize> = a.shape().iter().map(|_| 1).collect();
                let strides = NdArray::c_strides(&out_shape, itemsize);
                Ok(NdArray::from_raw_parts_unchecked(
                    Arc::new(buffer),
                    out_shape.clone(),
                    strides,
                    0,
                    result_dtype,
                    ArrayFlags::new_c_owned(&out_shape),
                ))
            } else {
                // 0-d scalar
                Ok(NdArray::from_raw_parts_unchecked(
                    Arc::new(buffer),
                    vec![],
                    vec![],
                    0,
                    result_dtype,
                    ArrayFlags {
                        c_contiguous: true,
                        f_contiguous: true,
                        writeable: true,
                        owns_data: true,
                    },
                ))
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

            // Reduce one axis at a time (descending order)
            let mut current = a.clone();
            for &ax in sorted_axes.iter().rev() {
                current = reduce_axis(op, &current, ax, opts.dtype)?;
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

    fn arr_1d(data: &[f64]) -> NdArray {
        NdArray::from_f64_vec(data, &[data.len()], DType::Float64).unwrap()
    }

    #[test]
    #[should_panic(expected = "reduce decode invariant violated: uint8 requires 1 byte")]
    fn test_decode_invariant_panics_with_explicit_uint8_message() {
        let _ = decode_element(&[], DType::Uint8);
    }

    #[test]
    #[should_panic(expected = "reduce decode invariant violated: float64 requires 8 bytes")]
    fn test_decode_invariant_panics_with_explicit_float64_message() {
        let _ = decode_element(&[1, 2, 3], DType::Float64);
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
        let c =
            crate::ufunc::binary_ufunc_scalar(crate::ufunc::BinaryOp::Add, &a, 5.0, true).unwrap();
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

    #[cfg(feature = "parallel")]
    #[test]
    fn test_parallel_reduce_all_heuristic_threshold() {
        assert!(!should_use_parallel_reduce_all(
            ReduceOp::Sum,
            DType::Float64,
            true,
            PARALLEL_REDUCE_ALL_MIN_ELEMS - 1,
        ));
        assert!(should_use_parallel_reduce_all(
            ReduceOp::Sum,
            DType::Float64,
            true,
            PARALLEL_REDUCE_ALL_MIN_ELEMS,
        ));
    }

    #[cfg(feature = "parallel")]
    #[test]
    fn test_parallel_reduce_all_heuristic_dtype_and_layout() {
        assert!(!should_use_parallel_reduce_all(
            ReduceOp::Sum,
            DType::Float32,
            true,
            PARALLEL_REDUCE_ALL_MIN_ELEMS,
        ));
        assert!(!should_use_parallel_reduce_all(
            ReduceOp::Sum,
            DType::Float64,
            false,
            PARALLEL_REDUCE_ALL_MIN_ELEMS,
        ));
        assert!(!should_use_parallel_reduce_all(
            ReduceOp::ArgMin,
            DType::Float64,
            true,
            PARALLEL_REDUCE_ALL_MIN_ELEMS,
        ));
    }
}
