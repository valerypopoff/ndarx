// Ufunc (universal function) dispatch engine
//
// Architecture (from plan section 4.1):
//   ufunc_call(op, a, b, out?)
//     -> broadcast shapes
//     -> promote dtypes
//     -> allocate output (or validate `out`)
//     -> dispatch to kernel via generic strided iteration
//
// Floating-point operations use auto-vectorization-friendly typed fast paths
// with an f64 generic fallback. Integer-result operations use exact modular
// kernels for every layout; routing them through f64 loses low bits above 2^53.

use crate::broadcast::{broadcast_binary, broadcast_shapes_multi, broadcast_strides};
use crate::codec::{decode_element, encode_element, try_as_f64};
use crate::dtype::{is_safe_integer_scalar, promote, DType};
use crate::error::{format_shape, NdarxError, NdarxResult};
use crate::ndarray::NdArray;
use crate::pool;
use crate::pool::{vec_f32_into_bytes, vec_f64_into_bytes, vec_i32_into_bytes};
use crate::shape::{allocation_error, checked_byte_offset, checked_nbytes, checked_shape_size};
use std::mem::MaybeUninit;

#[cfg(feature = "parallel")]
use crate::tuning::{
    PARALLEL_UFUNC_CHUNK_ELEMS, PARALLEL_UFUNC_MIN_ELEMS_CHEAP, PARALLEL_UFUNC_MIN_ELEMS_HEAVY,
};

// Direct binary kernels touch three memory streams and scale profitably below
// the general unary/FMA cutoff once input snapshots and the final copy are
// removed. Keep this local so unrelated kernels retain their tuned threshold.
#[cfg(feature = "parallel")]
const PARALLEL_BINARY_UFUNC_MIN_ELEMS_CHEAP: usize = 250_000;

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[inline(always)]
fn avx2_available() -> bool {
    use std::sync::OnceLock;
    static AVX2_AVAILABLE: OnceLock<bool> = OnceLock::new();
    *AVX2_AVAILABLE.get_or_init(|| std::is_x86_feature_detected!("avx2"))
}

#[inline]
fn binary_f64_scalar_right_into(op: BinaryOp, lhs: &[f64], scalar: f64, dst: &mut [f64]) {
    assert_eq!(lhs.len(), dst.len(), "ufunc source/output length mismatch");
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    {
        if std::is_x86_feature_detected!("avx2") {
            // SAFETY: guarded by runtime AVX2 feature detection.
            unsafe {
                match op {
                    BinaryOp::Add => binary_f64_add_scalar_right_avx2(lhs, scalar, dst),
                    BinaryOp::Subtract => binary_f64_subtract_scalar_right_avx2(lhs, scalar, dst),
                    BinaryOp::Multiply => binary_f64_multiply_scalar_right_avx2(lhs, scalar, dst),
                    BinaryOp::Divide => binary_f64_divide_scalar_right_avx2(lhs, scalar, dst),
                    BinaryOp::Power => {
                        for i in 0..dst.len() {
                            dst[i] = lhs[i].powf(scalar);
                        }
                    }
                }
            }
            return;
        }
    }

    match op {
        BinaryOp::Add => {
            for i in 0..dst.len() {
                dst[i] = lhs[i] + scalar;
            }
        }
        BinaryOp::Subtract => {
            for i in 0..dst.len() {
                dst[i] = lhs[i] - scalar;
            }
        }
        BinaryOp::Multiply => {
            for i in 0..dst.len() {
                dst[i] = lhs[i] * scalar;
            }
        }
        BinaryOp::Divide => {
            for i in 0..dst.len() {
                dst[i] = lhs[i] / scalar;
            }
        }
        BinaryOp::Power => {
            for i in 0..dst.len() {
                dst[i] = lhs[i].powf(scalar);
            }
        }
    }
}

#[inline]
fn binary_f64_scalar_left_into(op: BinaryOp, scalar: f64, rhs: &[f64], dst: &mut [f64]) {
    assert_eq!(rhs.len(), dst.len(), "ufunc source/output length mismatch");
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    {
        if std::is_x86_feature_detected!("avx2") {
            // SAFETY: guarded by runtime AVX2 feature detection.
            unsafe {
                match op {
                    BinaryOp::Add => binary_f64_add_scalar_left_avx2(scalar, rhs, dst),
                    BinaryOp::Subtract => binary_f64_subtract_scalar_left_avx2(scalar, rhs, dst),
                    BinaryOp::Multiply => binary_f64_multiply_scalar_left_avx2(scalar, rhs, dst),
                    BinaryOp::Divide => binary_f64_divide_scalar_left_avx2(scalar, rhs, dst),
                    BinaryOp::Power => {
                        for i in 0..dst.len() {
                            dst[i] = scalar.powf(rhs[i]);
                        }
                    }
                }
            }
            return;
        }
    }

    match op {
        BinaryOp::Add => {
            for i in 0..dst.len() {
                dst[i] = scalar + rhs[i];
            }
        }
        BinaryOp::Subtract => {
            for i in 0..dst.len() {
                dst[i] = scalar - rhs[i];
            }
        }
        BinaryOp::Multiply => {
            for i in 0..dst.len() {
                dst[i] = scalar * rhs[i];
            }
        }
        BinaryOp::Divide => {
            for i in 0..dst.len() {
                dst[i] = scalar / rhs[i];
            }
        }
        BinaryOp::Power => {
            for i in 0..dst.len() {
                dst[i] = scalar.powf(rhs[i]);
            }
        }
    }
}

#[inline(always)]
fn binary_f64_subtract_into(lhs: &[f64], rhs: &[f64], dst: &mut [f64]) {
    assert_eq!(lhs.len(), dst.len(), "ufunc lhs/output length mismatch");
    assert_eq!(rhs.len(), dst.len(), "ufunc rhs/output length mismatch");
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    {
        if avx2_available() {
            // SAFETY: guarded by runtime AVX2 feature detection.
            unsafe {
                binary_f64_subtract_into_avx2(lhs, rhs, dst);
            }
            return;
        }
    }
    for i in 0..dst.len() {
        dst[i] = lhs[i] - rhs[i];
    }
}

#[inline(always)]
fn binary_f64_divide_into(lhs: &[f64], rhs: &[f64], dst: &mut [f64]) {
    assert_eq!(lhs.len(), dst.len(), "ufunc lhs/output length mismatch");
    assert_eq!(rhs.len(), dst.len(), "ufunc rhs/output length mismatch");
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    {
        if avx2_available() {
            // SAFETY: guarded by runtime AVX2 feature detection.
            unsafe {
                binary_f64_divide_into_avx2(lhs, rhs, dst);
            }
            return;
        }
    }
    for i in 0..dst.len() {
        dst[i] = lhs[i] / rhs[i];
    }
}

// ---------------------------------------------------------------------------
// Contiguous fast-path helpers (P0-C: native dtype dispatch)
// ---------------------------------------------------------------------------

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
fn try_full_as_f64(buf: &[u8]) -> Option<&[f64]> {
    bytemuck::try_cast_slice(buf).ok()
}

#[inline]
fn try_full_as_f32(buf: &[u8]) -> Option<&[f32]> {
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
fn can_collapse_operand_dim(outer_stride: isize, inner_stride: isize, inner_extent: usize) -> bool {
    if outer_stride == 0 {
        return inner_stride == 0;
    }
    let inner_extent = match isize::try_from(inner_extent) {
        Ok(v) => v,
        Err(_) => return false,
    };
    match inner_stride.checked_mul(inner_extent) {
        Some(expected_outer) => outer_stride == expected_outer,
        None => false,
    }
}

// wide 0.7 truncates the low part of ln(2). Split positive normal x into
// 2^e * m with m in [1/sqrt(2), sqrt(2)), so the mantissa stays near one.
// ln(m) = 2 atanh(t), |t| <= 0.172. Through t^21 the relative truncation
// error is bounded by 0.172^22 / (23 * (1 - 0.172^2)) < 7e-19.
#[inline]
fn log_base_chunk(x: wide::f64x4, log_e: f64, log_two: f64) -> wide::f64x4 {
    use wide::{f64x4, i64x4};
    let bits: i64x4 = bytemuck::cast(x);
    // Keep the shifted quantity positive even on logical-shift SIMD targets.
    let fraction = std::f64::consts::FRAC_1_SQRT_2.to_bits() & ((1 << 52) - 1);
    let biased: i64x4 = (bits - i64x4::splat(fraction as i64)) >> 52;
    let exponent = biased - i64x4::splat(1022);
    let m: f64x4 = bytemuck::cast(bits - (exponent << 52));
    let t = (m - 1.0) / (m + 1.0);
    let z = t * t;
    let z2 = z * z;
    // Two independent Horner chains for the even and odd powers of z.
    let mut even = f64x4::splat(1.0 / 21.0);
    let mut odd = f64x4::splat(1.0 / 19.0);
    for d in [17.0, 13.0, 9.0, 5.0] {
        even = even * z2 + 1.0 / d;
        odd = odd * z2 + 1.0 / (d - 2.0);
    }
    let series = 1.0 + z * (odd + z * even);
    // The biased exponent fits in 11 bits. At 2^52 one ULP is exactly
    // one, so the low bits encode it without four scalar i64 conversions.
    const BASE: f64 = (1_u64 << 52) as f64;
    let encoded: f64x4 = bytemuck::cast(biased | i64x4::splat(BASE.to_bits() as i64));
    (encoded - (BASE + 1022.0)) * log_two + (t * series) * (2.0 * log_e)
}

// Large arguments exceed wide's accurate trigonometric range reduction.
// Use scalar math for the entire chunk if any lane is out of range.
#[inline]
fn is_wide_angle_safe(x: wide::f64x4) -> bool {
    use wide::CmpLe;
    x.abs().cmp_le(wide::f64x4::splat(8192.0)).all()
}

#[inline]
fn positive_normal_chunk(x: wide::f64x4) -> bool {
    use wide::CmpGe;
    (x.cmp_ge(wide::f64x4::splat(f64::MIN_POSITIVE)) & x.is_finite()).all()
}

#[inline]
fn guarded_simd_unary_f64x4(
    src: &[f64],
    dst: &mut [f64],
    simd_fn: fn(wide::f64x4) -> wide::f64x4,
    scalar_fn: fn(f64) -> f64,
    chunk_is_safe: fn(wide::f64x4) -> bool,
) {
    assert_eq!(src.len(), dst.len(), "ufunc source/output length mismatch");
    let chunks = src.len() / 4;

    for chunk in 0..chunks {
        let base = chunk * 4;
        let v = wide::f64x4::new([src[base], src[base + 1], src[base + 2], src[base + 3]]);
        if chunk_is_safe(v) {
            let arr = simd_fn(v).to_array();
            dst[base] = arr[0];
            dst[base + 1] = arr[1];
            dst[base + 2] = arr[2];
            dst[base + 3] = arr[3];
        } else {
            for lane in 0..4 {
                dst[base + lane] = scalar_fn(src[base + lane]);
            }
        }
    }

    let tail_base = chunks * 4;
    for i in tail_base..src.len() {
        dst[i] = scalar_fn(src[i]);
    }
}

fn apply_unary_op_f64_slice(op: UnaryOp, src: &[f64], dst: &mut [f64]) {
    match op {
        UnaryOp::Negative => {
            for i in 0..dst.len() {
                dst[i] = -src[i];
            }
        }
        UnaryOp::Abs => {
            for i in 0..dst.len() {
                dst[i] = src[i].abs();
            }
        }
        UnaryOp::Sqrt => {
            for i in 0..dst.len() {
                dst[i] = src[i].sqrt();
            }
        }
        UnaryOp::Exp => {
            #[cfg(target_arch = "wasm32")]
            for i in 0..dst.len() {
                dst[i] = exp_f64(src[i]);
            }
            #[cfg(not(target_arch = "wasm32"))]
            guarded_simd_unary_f64x4(src, dst, wide::f64x4::exp, exp_f64, |x| {
                x.to_array().into_iter().all(is_wide_exp_safe)
            });
        }
        UnaryOp::Log => {
            #[cfg(target_arch = "wasm32")]
            for i in 0..dst.len() {
                dst[i] = log_f64(src[i]);
            }
            #[cfg(not(target_arch = "wasm32"))]
            guarded_simd_unary_f64x4(src, dst, wide::f64x4::ln, log_f64, |x| {
                x.to_array().into_iter().all(is_wide_log_safe)
            });
        }
        UnaryOp::Sin => {
            guarded_simd_unary_f64x4(src, dst, wide::f64x4::sin, f64::sin, is_wide_angle_safe);
        }
        UnaryOp::Cos => {
            guarded_simd_unary_f64x4(src, dst, wide::f64x4::cos, f64::cos, is_wide_angle_safe);
        }
        UnaryOp::Tan => {
            guarded_simd_unary_f64x4(src, dst, wide::f64x4::tan, f64::tan, is_wide_angle_safe);
        }
        UnaryOp::Log2 => guarded_simd_unary_f64x4(
            src,
            dst,
            |x| log_base_chunk(x, std::f64::consts::LOG2_E, 1.0),
            f64::log2,
            positive_normal_chunk,
        ),
        UnaryOp::Log10 => guarded_simd_unary_f64x4(
            src,
            dst,
            |x| log_base_chunk(x, std::f64::consts::LOG10_E, std::f64::consts::LOG10_2),
            f64::log10,
            positive_normal_chunk,
        ),
        _ => {
            for i in 0..dst.len() {
                dst[i] = apply_unary_op(op, src[i]);
            }
        }
    }
}

// `wide`'s f64 exp/ln implementations intentionally use narrower domains:
// exp clamps outside +/- 708.39 and ln treats values below the smallest f32
// normal as an underflow case. Guard those domains and use scalar f64 math at
// the boundaries instead of inheriting their incorrect special-value results.
#[cfg(not(target_arch = "wasm32"))]
const WIDE_EXP_MAX: f64 = 708.39;
#[cfg(not(target_arch = "wasm32"))]
const WIDE_LOG_MIN: f64 = 1.175_494_35e-38;

#[cfg(not(target_arch = "wasm32"))]
#[inline]
fn is_wide_exp_safe(value: f64) -> bool {
    value.is_finite() && value.abs() < WIDE_EXP_MAX
}

#[cfg(not(target_arch = "wasm32"))]
#[inline]
fn is_wide_log_safe(value: f64) -> bool {
    value.is_finite() && value >= WIDE_LOG_MIN
}

#[inline]
fn exp_f64(value: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    {
        libm::exp(value)
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        value.exp()
    }
}

#[inline]
fn log_f64(value: f64) -> f64 {
    #[cfg(target_arch = "wasm32")]
    {
        libm::log(value)
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        value.ln()
    }
}

#[inline]
fn collapse_broadcast_dims(
    shape: &[usize],
    strides_a: &[isize],
    strides_b: &[isize],
) -> (Vec<usize>, Vec<isize>, Vec<isize>) {
    if shape.len() <= 1 || strides_a.len() != shape.len() || strides_b.len() != shape.len() {
        return (shape.to_vec(), strides_a.to_vec(), strides_b.to_vec());
    }

    let mut out_shape: Vec<usize> = Vec::with_capacity(shape.len());
    let mut out_strides_a: Vec<isize> = Vec::with_capacity(shape.len());
    let mut out_strides_b: Vec<isize> = Vec::with_capacity(shape.len());

    out_shape.push(shape[0]);
    out_strides_a.push(strides_a[0]);
    out_strides_b.push(strides_b[0]);

    for dim in 1..shape.len() {
        let prev = out_shape.len() - 1;
        let prev_a = out_strides_a[prev];
        let prev_b = out_strides_b[prev];
        let next_a = strides_a[dim];
        let next_b = strides_b[dim];
        let next_extent = shape[dim];

        let can_collapse = can_collapse_operand_dim(prev_a, next_a, next_extent)
            && can_collapse_operand_dim(prev_b, next_b, next_extent);

        if can_collapse {
            if let Some(merged_extent) = out_shape[prev].checked_mul(next_extent) {
                out_shape[prev] = merged_extent;
                out_strides_a[prev] = next_a;
                out_strides_b[prev] = next_b;
                continue;
            }
        }

        out_shape.push(next_extent);
        out_strides_a.push(next_a);
        out_strides_b.push(next_b);
    }

    (out_shape, out_strides_a, out_strides_b)
}

#[inline]
fn apply_binary_op_f64_fast(op: BinaryOp, a: f64, b: f64) -> f64 {
    match op {
        BinaryOp::Add => a + b,
        BinaryOp::Subtract => a - b,
        BinaryOp::Multiply => a * b,
        BinaryOp::Divide => a / b,
        BinaryOp::Power => a.powf(b),
    }
}

#[inline(always)]
fn binary_f64_add_into(lhs: &[f64], rhs: &[f64], dst: &mut [f64]) {
    assert_eq!(lhs.len(), dst.len(), "ufunc lhs/output length mismatch");
    assert_eq!(rhs.len(), dst.len(), "ufunc rhs/output length mismatch");
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    {
        if avx2_available() {
            // SAFETY: guarded by runtime AVX2 feature detection.
            unsafe {
                binary_f64_add_into_avx2(lhs, rhs, dst);
            }
            return;
        }
    }
    for i in 0..dst.len() {
        dst[i] = lhs[i] + rhs[i];
    }
}

#[inline(always)]
fn binary_f64_multiply_into(lhs: &[f64], rhs: &[f64], dst: &mut [f64]) {
    assert_eq!(lhs.len(), dst.len(), "ufunc lhs/output length mismatch");
    assert_eq!(rhs.len(), dst.len(), "ufunc rhs/output length mismatch");
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    {
        if avx2_available() {
            // SAFETY: guarded by runtime AVX2 feature detection.
            unsafe {
                binary_f64_multiply_into_avx2(lhs, rhs, dst);
            }
            return;
        }
    }
    for i in 0..dst.len() {
        dst[i] = lhs[i] * rhs[i];
    }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn binary_f64_add_into_avx2(lhs: &[f64], rhs: &[f64], dst: &mut [f64]) {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{_mm256_add_pd, _mm256_loadu_pd, _mm256_storeu_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{_mm256_add_pd, _mm256_loadu_pd, _mm256_storeu_pd};

    let len = dst.len();
    let mut i = 0usize;
    while i + 4 <= len {
        let a = unsafe { _mm256_loadu_pd(lhs.as_ptr().add(i)) };
        let b = unsafe { _mm256_loadu_pd(rhs.as_ptr().add(i)) };
        let c = _mm256_add_pd(a, b);
        unsafe { _mm256_storeu_pd(dst.as_mut_ptr().add(i), c) };
        i += 4;
    }
    while i < len {
        dst[i] = lhs[i] + rhs[i];
        i += 1;
    }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn binary_f64_multiply_into_avx2(lhs: &[f64], rhs: &[f64], dst: &mut [f64]) {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{_mm256_loadu_pd, _mm256_mul_pd, _mm256_storeu_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{_mm256_loadu_pd, _mm256_mul_pd, _mm256_storeu_pd};

    let len = dst.len();
    let mut i = 0usize;
    while i + 4 <= len {
        let a = unsafe { _mm256_loadu_pd(lhs.as_ptr().add(i)) };
        let b = unsafe { _mm256_loadu_pd(rhs.as_ptr().add(i)) };
        let c = _mm256_mul_pd(a, b);
        unsafe { _mm256_storeu_pd(dst.as_mut_ptr().add(i), c) };
        i += 4;
    }
    while i < len {
        dst[i] = lhs[i] * rhs[i];
        i += 1;
    }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn binary_f64_subtract_into_avx2(lhs: &[f64], rhs: &[f64], dst: &mut [f64]) {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{_mm256_loadu_pd, _mm256_storeu_pd, _mm256_sub_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{_mm256_loadu_pd, _mm256_storeu_pd, _mm256_sub_pd};

    let len = dst.len();
    let mut i = 0usize;
    while i + 4 <= len {
        let a = unsafe { _mm256_loadu_pd(lhs.as_ptr().add(i)) };
        let b = unsafe { _mm256_loadu_pd(rhs.as_ptr().add(i)) };
        let c = _mm256_sub_pd(a, b);
        unsafe { _mm256_storeu_pd(dst.as_mut_ptr().add(i), c) };
        i += 4;
    }
    while i < len {
        dst[i] = lhs[i] - rhs[i];
        i += 1;
    }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn binary_f64_divide_into_avx2(lhs: &[f64], rhs: &[f64], dst: &mut [f64]) {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{_mm256_div_pd, _mm256_loadu_pd, _mm256_storeu_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{_mm256_div_pd, _mm256_loadu_pd, _mm256_storeu_pd};

    let len = dst.len();
    let mut i = 0usize;
    while i + 4 <= len {
        let a = unsafe { _mm256_loadu_pd(lhs.as_ptr().add(i)) };
        let b = unsafe { _mm256_loadu_pd(rhs.as_ptr().add(i)) };
        let c = _mm256_div_pd(a, b);
        unsafe { _mm256_storeu_pd(dst.as_mut_ptr().add(i), c) };
        i += 4;
    }
    while i < len {
        dst[i] = lhs[i] / rhs[i];
        i += 1;
    }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn binary_f64_add_scalar_right_avx2(lhs: &[f64], scalar: f64, dst: &mut [f64]) {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{_mm256_add_pd, _mm256_loadu_pd, _mm256_set1_pd, _mm256_storeu_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{_mm256_add_pd, _mm256_loadu_pd, _mm256_set1_pd, _mm256_storeu_pd};

    let s = _mm256_set1_pd(scalar);
    let len = dst.len();
    let mut i = 0usize;
    while i + 4 <= len {
        let a = unsafe { _mm256_loadu_pd(lhs.as_ptr().add(i)) };
        let c = _mm256_add_pd(a, s);
        unsafe { _mm256_storeu_pd(dst.as_mut_ptr().add(i), c) };
        i += 4;
    }
    while i < len {
        dst[i] = lhs[i] + scalar;
        i += 1;
    }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn binary_f64_subtract_scalar_right_avx2(lhs: &[f64], scalar: f64, dst: &mut [f64]) {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{_mm256_loadu_pd, _mm256_set1_pd, _mm256_storeu_pd, _mm256_sub_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{_mm256_loadu_pd, _mm256_set1_pd, _mm256_storeu_pd, _mm256_sub_pd};

    let s = _mm256_set1_pd(scalar);
    let len = dst.len();
    let mut i = 0usize;
    while i + 4 <= len {
        let a = unsafe { _mm256_loadu_pd(lhs.as_ptr().add(i)) };
        let c = _mm256_sub_pd(a, s);
        unsafe { _mm256_storeu_pd(dst.as_mut_ptr().add(i), c) };
        i += 4;
    }
    while i < len {
        dst[i] = lhs[i] - scalar;
        i += 1;
    }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn binary_f64_multiply_scalar_right_avx2(lhs: &[f64], scalar: f64, dst: &mut [f64]) {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{_mm256_loadu_pd, _mm256_mul_pd, _mm256_set1_pd, _mm256_storeu_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{_mm256_loadu_pd, _mm256_mul_pd, _mm256_set1_pd, _mm256_storeu_pd};

    let s = _mm256_set1_pd(scalar);
    let len = dst.len();
    let mut i = 0usize;
    while i + 4 <= len {
        let a = unsafe { _mm256_loadu_pd(lhs.as_ptr().add(i)) };
        let c = _mm256_mul_pd(a, s);
        unsafe { _mm256_storeu_pd(dst.as_mut_ptr().add(i), c) };
        i += 4;
    }
    while i < len {
        dst[i] = lhs[i] * scalar;
        i += 1;
    }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn binary_f64_divide_scalar_right_avx2(lhs: &[f64], scalar: f64, dst: &mut [f64]) {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{_mm256_div_pd, _mm256_loadu_pd, _mm256_set1_pd, _mm256_storeu_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{_mm256_div_pd, _mm256_loadu_pd, _mm256_set1_pd, _mm256_storeu_pd};

    let s = _mm256_set1_pd(scalar);
    let len = dst.len();
    let mut i = 0usize;
    while i + 4 <= len {
        let a = unsafe { _mm256_loadu_pd(lhs.as_ptr().add(i)) };
        let c = _mm256_div_pd(a, s);
        unsafe { _mm256_storeu_pd(dst.as_mut_ptr().add(i), c) };
        i += 4;
    }
    while i < len {
        dst[i] = lhs[i] / scalar;
        i += 1;
    }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn binary_f64_add_scalar_left_avx2(scalar: f64, rhs: &[f64], dst: &mut [f64]) {
    unsafe { binary_f64_add_scalar_right_avx2(rhs, scalar, dst) }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn binary_f64_multiply_scalar_left_avx2(scalar: f64, rhs: &[f64], dst: &mut [f64]) {
    unsafe { binary_f64_multiply_scalar_right_avx2(rhs, scalar, dst) }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn binary_f64_subtract_scalar_left_avx2(scalar: f64, rhs: &[f64], dst: &mut [f64]) {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{_mm256_loadu_pd, _mm256_set1_pd, _mm256_storeu_pd, _mm256_sub_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{_mm256_loadu_pd, _mm256_set1_pd, _mm256_storeu_pd, _mm256_sub_pd};

    let s = _mm256_set1_pd(scalar);
    let len = dst.len();
    let mut i = 0usize;
    while i + 4 <= len {
        let b = unsafe { _mm256_loadu_pd(rhs.as_ptr().add(i)) };
        let c = _mm256_sub_pd(s, b);
        unsafe { _mm256_storeu_pd(dst.as_mut_ptr().add(i), c) };
        i += 4;
    }
    while i < len {
        dst[i] = scalar - rhs[i];
        i += 1;
    }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn binary_f64_divide_scalar_left_avx2(scalar: f64, rhs: &[f64], dst: &mut [f64]) {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{_mm256_div_pd, _mm256_loadu_pd, _mm256_set1_pd, _mm256_storeu_pd};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{_mm256_div_pd, _mm256_loadu_pd, _mm256_set1_pd, _mm256_storeu_pd};

    let s = _mm256_set1_pd(scalar);
    let len = dst.len();
    let mut i = 0usize;
    while i + 4 <= len {
        let b = unsafe { _mm256_loadu_pd(rhs.as_ptr().add(i)) };
        let c = _mm256_div_pd(s, b);
        unsafe { _mm256_storeu_pd(dst.as_mut_ptr().add(i), c) };
        i += 4;
    }
    while i < len {
        dst[i] = scalar / rhs[i];
        i += 1;
    }
}

#[inline]
fn apply_binary_op_f32_fast(op: BinaryOp, a: f32, b: f32) -> f32 {
    match op {
        BinaryOp::Add => a + b,
        BinaryOp::Subtract => a - b,
        BinaryOp::Multiply => a * b,
        BinaryOp::Divide => a / b,
        BinaryOp::Power => a.powf(b),
    }
}

#[inline]
fn apply_binary_op_typed(op: BinaryOp, a: f64, b: f64, dtype: DType) -> f64 {
    if dtype == DType::Float32 {
        f64::from(apply_binary_op_f32_fast(op, a as f32, b as f32))
    } else {
        apply_binary_op(op, a, b)
    }
}

#[inline]
fn apply_unary_op_typed(op: UnaryOp, value: f64, dtype: DType) -> f64 {
    if dtype == DType::Float32 {
        let v = value as f32;
        let result = match op {
            UnaryOp::Negative => -v,
            UnaryOp::Abs => v.abs(),
            UnaryOp::Sqrt => v.sqrt(),
            UnaryOp::Exp => v.exp(),
            UnaryOp::Log => v.ln(),
            _ => return apply_unary_op(op, value),
        };
        f64::from(result)
    } else {
        apply_unary_op(op, value)
    }
}

/// Run a closure while holding immutable input buffers in stable address order.
///
/// Views of the same array share one non-reentrant mutex, so they must reuse a
/// single guard. Distinct buffers are always locked by storage identity. This
/// is the common synchronization primitive for fresh-output binary kernels and
/// prevents both full-buffer snapshots and lock-order cycles.
#[inline]
pub(crate) fn with_ordered_binary_reads<R>(
    a: &NdArray,
    b: &NdArray,
    f: impl FnOnce(&[u8], &[u8]) -> R,
) -> R {
    if a.shares_storage(b) {
        let buffer = a.read_buffer();
        f(&buffer, &buffer)
    } else if a.storage_id() < b.storage_id() {
        let a_buffer = a.read_buffer();
        let b_buffer = b.read_buffer();
        f(&a_buffer, &b_buffer)
    } else {
        let b_buffer = b.read_buffer();
        let a_buffer = a.read_buffer();
        f(&a_buffer, &b_buffer)
    }
}

/// Run an `out=` kernel with three distinct backing allocations locked in
/// stable address order. The inputs may share one allocation with each other,
/// but the output must not share storage with either input.
#[inline]
fn with_ordered_binary_reads_and_write<R>(
    a: &NdArray,
    b: &NdArray,
    out: &NdArray,
    f: impl FnOnce(&[u8], &[u8], &mut [u8]) -> NdarxResult<R>,
) -> NdarxResult<R> {
    debug_assert!(!a.shares_storage(out));
    debug_assert!(!b.shares_storage(out));

    let a_id = a.storage_id();
    let b_id = b.storage_id();
    let out_id = out.storage_id();

    if a.shares_storage(b) {
        if a_id < out_id {
            let input = a.read_buffer();
            let mut output = out.write_buffer()?;
            return f(&input, &input, &mut output);
        }
        let mut output = out.write_buffer()?;
        let input = a.read_buffer();
        return f(&input, &input, &mut output);
    }

    if a_id < b_id {
        if out_id < a_id {
            let mut output = out.write_buffer()?;
            let a_buffer = a.read_buffer();
            let b_buffer = b.read_buffer();
            f(&a_buffer, &b_buffer, &mut output)
        } else if out_id < b_id {
            let a_buffer = a.read_buffer();
            let mut output = out.write_buffer()?;
            let b_buffer = b.read_buffer();
            f(&a_buffer, &b_buffer, &mut output)
        } else {
            let a_buffer = a.read_buffer();
            let b_buffer = b.read_buffer();
            let mut output = out.write_buffer()?;
            f(&a_buffer, &b_buffer, &mut output)
        }
    } else if out_id < b_id {
        let mut output = out.write_buffer()?;
        let b_buffer = b.read_buffer();
        let a_buffer = a.read_buffer();
        f(&a_buffer, &b_buffer, &mut output)
    } else if out_id < a_id {
        let b_buffer = b.read_buffer();
        let mut output = out.write_buffer()?;
        let a_buffer = a.read_buffer();
        f(&a_buffer, &b_buffer, &mut output)
    } else {
        let b_buffer = b.read_buffer();
        let a_buffer = a.read_buffer();
        let mut output = out.write_buffer()?;
        f(&a_buffer, &b_buffer, &mut output)
    }
}

#[inline]
fn with_ordered_read_and_write<R>(
    input: &NdArray,
    out: &NdArray,
    f: impl FnOnce(&[u8], &mut [u8]) -> NdarxResult<R>,
) -> NdarxResult<R> {
    debug_assert!(!input.shares_storage(out));
    if input.storage_id() < out.storage_id() {
        let input_buffer = input.read_buffer();
        let mut output_buffer = out.write_buffer()?;
        f(&input_buffer, &mut output_buffer)
    } else {
        let mut output_buffer = out.write_buffer()?;
        let input_buffer = input.read_buffer();
        f(&input_buffer, &mut output_buffer)
    }
}

#[inline(always)]
fn binary_f64_into_uninit_bytes(
    op: BinaryOp,
    lhs: &[f64],
    rhs: &[f64],
    dst: &mut [MaybeUninit<u8>],
) {
    assert_eq!(lhs.len(), rhs.len(), "ufunc input length mismatch");
    assert_eq!(
        dst.len(),
        std::mem::size_of_val(lhs),
        "ufunc byte-output length mismatch"
    );

    let dst_ptr = dst.as_mut_ptr().cast::<u8>();
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    if avx2_available() && !matches!(op, BinaryOp::Power) {
        // SAFETY: AVX2 availability is checked above. The destination spans
        // exactly lhs.len() f64 values and the kernel uses unaligned stores.
        unsafe {
            binary_f64_into_uninit_bytes_avx2(op, lhs, rhs, dst_ptr);
        }
        return;
    }

    for i in 0..lhs.len() {
        let value = apply_binary_op_f64_fast(op, lhs[i], rhs[i]);
        // SAFETY: each iteration initializes one disjoint native-endian f64
        // within the MaybeUninit<u8> destination. Unaligned writes are valid
        // for the byte-owned allocation.
        unsafe {
            std::ptr::write_unaligned(dst_ptr.add(i * 8).cast::<f64>(), value);
        }
    }
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn binary_f64_into_uninit_bytes_avx2(op: BinaryOp, lhs: &[f64], rhs: &[f64], dst: *mut u8) {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{
        _mm256_add_pd, _mm256_div_pd, _mm256_loadu_pd, _mm256_mul_pd, _mm256_storeu_pd,
        _mm256_sub_pd,
    };
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{
        _mm256_add_pd, _mm256_div_pd, _mm256_loadu_pd, _mm256_mul_pd, _mm256_storeu_pd,
        _mm256_sub_pd,
    };

    let mut i = 0usize;
    while i + 4 <= lhs.len() {
        let a = unsafe { _mm256_loadu_pd(lhs.as_ptr().add(i)) };
        let b = unsafe { _mm256_loadu_pd(rhs.as_ptr().add(i)) };
        let value = match op {
            BinaryOp::Add => _mm256_add_pd(a, b),
            BinaryOp::Subtract => _mm256_sub_pd(a, b),
            BinaryOp::Multiply => _mm256_mul_pd(a, b),
            BinaryOp::Divide => _mm256_div_pd(a, b),
            BinaryOp::Power => unreachable!("power is handled by the scalar kernel"),
        };
        unsafe {
            _mm256_storeu_pd(dst.add(i * 8).cast::<f64>(), value);
        }
        i += 4;
    }
    while i < lhs.len() {
        let value = apply_binary_op_f64_fast(op, lhs[i], rhs[i]);
        unsafe {
            std::ptr::write_unaligned(dst.add(i * 8).cast::<f64>(), value);
        }
        i += 1;
    }
}

#[inline(always)]
fn binary_f32_into_uninit_bytes(
    op: BinaryOp,
    lhs: &[f32],
    rhs: &[f32],
    dst: &mut [MaybeUninit<u8>],
) {
    assert_eq!(lhs.len(), rhs.len(), "ufunc input length mismatch");
    assert_eq!(
        dst.len(),
        std::mem::size_of_val(lhs),
        "ufunc byte-output length mismatch"
    );

    let dst_ptr = dst.as_mut_ptr().cast::<u8>();
    for i in 0..lhs.len() {
        let value = apply_binary_op_f32_fast(op, lhs[i], rhs[i]);
        // SAFETY: see binary_f64_into_uninit_bytes; the same argument applies
        // to native-endian f32 values.
        unsafe {
            std::ptr::write_unaligned(dst_ptr.add(i * 4).cast::<f32>(), value);
        }
    }
}

/// Apply a binary op to two contiguous f64 slices, producing an f64 result buffer.
fn binary_f64_contiguous(op: BinaryOp, a: &[f64], b: &[f64]) -> Vec<u8> {
    #[cfg(feature = "parallel")]
    let len = a.len();
    let nbytes = std::mem::size_of_val(a);
    let mut result = pool::take_buffer(nbytes);

    #[cfg(feature = "parallel")]
    {
        let parallel_min = if matches!(op, BinaryOp::Power) {
            PARALLEL_UFUNC_MIN_ELEMS_HEAVY
        } else {
            PARALLEL_BINARY_UFUNC_MIN_ELEMS_CHEAP
        };
        if len >= parallel_min && rayon::current_num_threads() > 1 {
            use rayon::prelude::*;
            result.spare_capacity_mut()[..nbytes]
                .par_chunks_mut(PARALLEL_UFUNC_CHUNK_ELEMS * std::mem::size_of::<f64>())
                .zip(a.par_chunks(PARALLEL_UFUNC_CHUNK_ELEMS))
                .zip(b.par_chunks(PARALLEL_UFUNC_CHUNK_ELEMS))
                .for_each(|((dst, lhs), rhs)| {
                    binary_f64_into_uninit_bytes(op, lhs, rhs, dst);
                });
            // SAFETY: every spare-capacity byte in 0..nbytes was initialized
            // exactly once by the disjoint parallel chunks above.
            unsafe {
                result.set_len(nbytes);
            }
            return result;
        }
    }

    binary_f64_into_uninit_bytes(op, a, b, &mut result.spare_capacity_mut()[..nbytes]);
    // SAFETY: the kernel initialized every byte in 0..nbytes.
    unsafe {
        result.set_len(nbytes);
    }
    result
}

/// Apply a binary op to two contiguous f32 slices, producing an f32 result buffer.
fn binary_f32_contiguous(op: BinaryOp, a: &[f32], b: &[f32]) -> Vec<u8> {
    let nbytes = std::mem::size_of_val(a);
    let mut result = pool::take_buffer(nbytes);
    binary_f32_into_uninit_bytes(op, a, b, &mut result.spare_capacity_mut()[..nbytes]);
    // SAFETY: the kernel initialized every byte in 0..nbytes.
    unsafe {
        result.set_len(nbytes);
    }
    result
}

/// Fill an independent aligned JS destination without a native sum allocation.
pub fn add_f64_vector_into(a: &NdArray, b: &NdArray, dst: &mut [u8]) -> NdarxResult<()> {
    let invalid =
        || NdarxError::ValueError("expected matching contiguous float64 vectors and output".into());
    if a.dtype() != DType::Float64
        || b.dtype() != DType::Float64
        || a.shape().len() != 1
        || a.shape() != b.shape()
        || !a.is_c_contiguous()
        || !b.is_c_contiguous()
        || dst.len() != checked_nbytes(a.shape(), 8, "vector addition")?
    {
        return Err(invalid());
    }
    if dst.is_empty() {
        return Ok(());
    }
    with_ordered_binary_reads(a, b, |left, right| {
        let lhs = try_as_f64(left, a.offset(), a.size()).ok_or_else(invalid)?;
        let rhs = try_as_f64(right, b.offset(), b.size()).ok_or_else(invalid)?;
        binary_f64_add_into(
            lhs,
            rhs,
            bytemuck::try_cast_slice_mut(dst).map_err(|_| invalid())?,
        );
        Ok(())
    })
}

/// Try the contiguous fast path for binary ufuncs.
/// Returns `Some(result_array)` if the fast path succeeded, `None` otherwise.
fn try_binary_contiguous(
    op: BinaryOp,
    a: &NdArray,
    b: &NdArray,
    result_dtype: DType,
) -> Option<NdarxResult<NdArray>> {
    // Requirements: same shape, both C-contiguous, same dtype, result dtype matches
    if a.shape() != b.shape() || !a.is_c_contiguous() || !b.is_c_contiguous() {
        return None;
    }
    if a.dtype() != b.dtype() || a.dtype() != result_dtype {
        return None;
    }

    let size = a.size();
    if size == 0 {
        return None; // Let the generic path handle empty arrays
    }

    let a_off = a.offset();
    let b_off = b.offset();

    let out_buffer = with_ordered_binary_reads(a, b, |a_buf, b_buf| match result_dtype {
        DType::Float64 => {
            let a_slice = try_as_f64(a_buf, a_off, size)?;
            let b_slice = try_as_f64(b_buf, b_off, size)?;
            Some(binary_f64_contiguous(op, a_slice, b_slice))
        }
        DType::Float32 => {
            let a_slice = try_as_f32(a_buf, a_off, size)?;
            let b_slice = try_as_f32(b_buf, b_off, size)?;
            Some(binary_f32_contiguous(op, a_slice, b_slice))
        }
        _ => None,
    })?;

    Some(Ok(NdArray::from_contiguous_output(
        out_buffer,
        a.shape().to_vec(),
        result_dtype,
    )))
}

/// Try a typed 2-D column broadcast fast path: (M,N) op (M,1).
///
/// Supports both operand orders while preserving operation order:
/// - matrix op column
/// - column op matrix
#[allow(clippy::needless_range_loop)]
fn try_binary_broadcast_column(
    op: BinaryOp,
    a: &NdArray,
    b: &NdArray,
    br: &crate::broadcast::BroadcastResult,
    result_dtype: DType,
) -> Option<NdarxResult<NdArray>> {
    if br.shape.len() != 2 {
        return None;
    }
    let rows = br.shape[0];
    let cols = br.shape[1];
    if rows == 0 || cols == 0 {
        return None;
    }

    let a_is_matrix =
        a.is_c_contiguous() && a.dtype() == result_dtype && a.shape() == br.shape.as_slice();
    let b_is_matrix =
        b.is_c_contiguous() && b.dtype() == result_dtype && b.shape() == br.shape.as_slice();
    let a_is_col = a.is_c_contiguous() && a.dtype() == result_dtype && a.shape() == [rows, 1];
    let b_is_col = b.is_c_contiguous() && b.dtype() == result_dtype && b.shape() == [rows, 1];

    let matrix_is_a = a_is_matrix && b_is_col;
    let matrix_is_b = b_is_matrix && a_is_col;
    if !matrix_is_a && !matrix_is_b {
        return None;
    }

    let matrix = if matrix_is_a { a } else { b };
    let column = if matrix_is_a { b } else { a };

    let matrix_buf = matrix.snapshot_buffer();
    let matrix_off = matrix.offset();
    let column_buf = column.snapshot_buffer();
    let column_off = column.offset();
    let size = rows * cols;

    let out_buffer = match result_dtype {
        DType::Float64 => {
            let matrix_slice = try_as_f64(&matrix_buf, matrix_off, size)?;
            let column_slice = try_as_f64(&column_buf, column_off, rows)?;
            let mut result = pool::take_f64_buffer_uninit(size);
            for r in 0..rows {
                let col_val = column_slice[r];
                let row_start = r * cols;
                let m_row = &matrix_slice[row_start..row_start + cols];
                let out_row = &mut result[row_start..row_start + cols];
                if matrix_is_a {
                    for i in 0..cols {
                        out_row[i] = apply_binary_op_f64_fast(op, m_row[i], col_val);
                    }
                } else {
                    for i in 0..cols {
                        out_row[i] = apply_binary_op_f64_fast(op, col_val, m_row[i]);
                    }
                }
            }
            vec_f64_into_bytes(result)
        }
        DType::Float32 => {
            let matrix_slice = try_as_f32(&matrix_buf, matrix_off, size)?;
            let column_slice = try_as_f32(&column_buf, column_off, rows)?;
            let mut result = pool::take_f32_buffer_uninit(size);
            for r in 0..rows {
                let col_val = column_slice[r];
                let row_start = r * cols;
                let m_row = &matrix_slice[row_start..row_start + cols];
                let out_row = &mut result[row_start..row_start + cols];
                if matrix_is_a {
                    for i in 0..cols {
                        out_row[i] = apply_binary_op_f32_fast(op, m_row[i], col_val);
                    }
                } else {
                    for i in 0..cols {
                        out_row[i] = apply_binary_op_f32_fast(op, col_val, m_row[i]);
                    }
                }
            }
            vec_f32_into_bytes(result)
        }
        _ => return None,
    };

    Some(Ok(NdArray::from_contiguous_output(
        out_buffer,
        br.shape.clone(),
        result_dtype,
    )))
}

/// Try a same-shape 2-D strided fast path.
///
/// This targets common non-contiguous cases such as transposed matrices and
/// regularly-strided slices (for example every-other-row views).
fn try_binary_strided_2d(
    op: BinaryOp,
    a: &NdArray,
    b: &NdArray,
    result_dtype: DType,
) -> Option<NdarxResult<NdArray>> {
    const STRIDED_TILE: usize = 32;
    if a.shape() != b.shape() || a.ndim() != 2 {
        return None;
    }
    if a.is_c_contiguous() && b.is_c_contiguous() {
        return None;
    }
    if a.dtype() != b.dtype() || a.dtype() != result_dtype {
        return None;
    }

    let shape = a.shape();
    let rows = shape[0];
    let cols = shape[1];
    let size = rows.checked_mul(cols)?;
    if size == 0 {
        return None;
    }

    let itemsize = result_dtype.itemsize();
    let a_base = try_offset_in_elements(a.offset(), itemsize)?;
    let b_base = try_offset_in_elements(b.offset(), itemsize)?;
    let a_strides = try_strides_in_elements(a.strides_bytes(), itemsize)?;
    let b_strides = try_strides_in_elements(b.strides_bytes(), itemsize)?;
    if a_strides.len() != 2 || b_strides.len() != 2 {
        return None;
    }
    let (a_row_stride, a_col_stride) = (a_strides[0], a_strides[1]);
    let (b_row_stride, b_col_stride) = (b_strides[0], b_strides[1]);
    let a_buffer = a.snapshot_buffer();
    let b_buffer = b.snapshot_buffer();

    let out_buffer = match result_dtype {
        DType::Float64 => {
            let a_slice = try_full_as_f64(&a_buffer)?;
            let b_slice = try_full_as_f64(&b_buffer)?;
            let mut out = pool::take_f64_buffer_uninit(size);
            for r0 in (0..rows).step_by(STRIDED_TILE) {
                let r_end = (r0 + STRIDED_TILE).min(rows);
                for c0 in (0..cols).step_by(STRIDED_TILE) {
                    let c_end = (c0 + STRIDED_TILE).min(cols);
                    for r in r0..r_end {
                        let base_a = checked_stride_offset(a_base, r, a_row_stride)?;
                        let base_b = checked_stride_offset(b_base, r, b_row_stride)?;
                        let out_row = r * cols;
                        for c in c0..c_end {
                            let ia = checked_stride_index(base_a, c, a_col_stride)?;
                            let ib = checked_stride_index(base_b, c, b_col_stride)?;
                            let va = *a_slice.get(ia)?;
                            let vb = *b_slice.get(ib)?;
                            out[out_row + c] = apply_binary_op_f64_fast(op, va, vb);
                        }
                    }
                }
            }
            vec_f64_into_bytes(out)
        }
        DType::Float32 => {
            let a_slice = try_full_as_f32(&a_buffer)?;
            let b_slice = try_full_as_f32(&b_buffer)?;
            let mut out = pool::take_f32_buffer_uninit(size);
            for r0 in (0..rows).step_by(STRIDED_TILE) {
                let r_end = (r0 + STRIDED_TILE).min(rows);
                for c0 in (0..cols).step_by(STRIDED_TILE) {
                    let c_end = (c0 + STRIDED_TILE).min(cols);
                    for r in r0..r_end {
                        let base_a = checked_stride_offset(a_base, r, a_row_stride)?;
                        let base_b = checked_stride_offset(b_base, r, b_row_stride)?;
                        let out_row = r * cols;
                        for c in c0..c_end {
                            let ia = checked_stride_index(base_a, c, a_col_stride)?;
                            let ib = checked_stride_index(base_b, c, b_col_stride)?;
                            let va = *a_slice.get(ia)?;
                            let vb = *b_slice.get(ib)?;
                            out[out_row + c] = apply_binary_op_f32_fast(op, va, vb);
                        }
                    }
                }
            }
            vec_f32_into_bytes(out)
        }
        _ => return None,
    };

    Some(Ok(NdArray::from_contiguous_output(
        out_buffer,
        shape.to_vec(),
        result_dtype,
    )))
}

// Write directly to the final pooled allocation for contiguous scalar
// operations. A byte allocation need not have f64 alignment, so keep a
// typed fallback without ever changing a Vec's allocation layout.
fn scalar_f64_output(shape: &[usize], fill: impl FnOnce(&mut [f64])) -> NdarxResult<NdArray> {
    let bytes = checked_nbytes(shape, 8, "scalar output")?;
    let mut result = pool::try_take_zeroed_buffer(bytes)
        .map_err(|e| allocation_error("scalar output", bytes, e))?;
    if let Ok(dst) = bytemuck::try_cast_slice_mut(&mut result) {
        fill(dst);
        NdArray::try_from_contiguous_output(result, shape.to_vec(), DType::Float64)
    } else {
        drop(result);
        let mut aligned = crate::shape::try_zeroed_vec(bytes / 8, "scalar output")?;
        fill(&mut aligned);
        NdArray::try_from_f64_contiguous_output(aligned, shape.to_vec())
    }
}

/// Try the contiguous fast path for scalar binary ufuncs (array op scalar).
fn try_binary_scalar_contiguous(
    op: BinaryOp,
    a: &NdArray,
    scalar: f64,
    result_dtype: DType,
) -> Option<NdarxResult<NdArray>> {
    if !a.is_c_contiguous() || a.dtype() != result_dtype {
        return None;
    }

    let size = a.size();
    if size == 0 {
        return None;
    }

    let a_buf = a.read_buffer();
    let a_off = a.offset();

    let out_buffer = match result_dtype {
        DType::Float64 => {
            let a_slice = try_as_f64(&a_buf, a_off, size)?;
            return Some(scalar_f64_output(a.shape(), |dst| {
                binary_f64_scalar_right_into(op, a_slice, scalar, dst);
            }));
        }
        DType::Float32 => {
            let source = try_as_f32(&a_buf, a_off, size)?;
            let scalar = scalar as f32;
            let mut result = pool::take_f32_buffer_uninit(size);
            for (destination, &value) in result.iter_mut().zip(source) {
                *destination = apply_binary_op_f32_fast(op, value, scalar);
            }
            vec_f32_into_bytes(result)
        }
        _ => return None,
    };

    Some(Ok(NdArray::from_contiguous_output(
        out_buffer,
        a.shape().to_vec(),
        result_dtype,
    )))
}

/// Try the contiguous fast path for scalar-left binary ufuncs (scalar op array).
fn try_binary_scalar_left_contiguous(
    op: BinaryOp,
    scalar: f64,
    b: &NdArray,
    result_dtype: DType,
) -> Option<NdarxResult<NdArray>> {
    if !b.is_c_contiguous() || b.dtype() != result_dtype {
        return None;
    }

    let size = b.size();
    if size == 0 {
        return None;
    }

    let b_buf = b.read_buffer();
    let b_off = b.offset();

    let out_buffer = match result_dtype {
        DType::Float64 => {
            let b_slice = try_as_f64(&b_buf, b_off, size)?;
            return Some(scalar_f64_output(b.shape(), |dst| {
                binary_f64_scalar_left_into(op, scalar, b_slice, dst);
            }));
        }
        DType::Float32 => {
            let b_slice = try_as_f32(&b_buf, b_off, size)?;
            let scalar = scalar as f32;
            let mut result = pool::take_f32_buffer_uninit(size);
            for (output, &value) in result.iter_mut().zip(b_slice) {
                *output = apply_binary_op_f32_fast(op, scalar, value);
            }
            vec_f32_into_bytes(result)
        }
        _ => return None,
    };

    Some(Ok(NdArray::from_contiguous_output(
        out_buffer,
        b.shape().to_vec(),
        result_dtype,
    )))
}

/// Try a typed 2-D row broadcast fast path: (M,N) op (N,).
///
/// When A is C-contiguous 2-D and B is C-contiguous 1-D matching A's last dim,
/// we can process row-by-row with tight typed loops.
fn try_binary_broadcast_row(
    op: BinaryOp,
    a: &NdArray,
    b: &NdArray,
    br: &crate::broadcast::BroadcastResult,
    result_dtype: DType,
) -> Option<NdarxResult<NdArray>> {
    if br.shape.len() != 2 {
        return None;
    }
    let rows = br.shape[0];
    let cols = br.shape[1];
    if rows == 0 || cols == 0 {
        return None;
    }

    // A must be C-contiguous 2-D with matching shape, same dtype as result
    if !a.is_c_contiguous() || a.dtype() != result_dtype || a.shape() != br.shape.as_slice() {
        return None;
    }
    // B must be C-contiguous 1-D with shape [cols]
    if !b.is_c_contiguous() || b.dtype() != result_dtype || b.shape() != [cols] {
        return None;
    }

    let a_off = a.offset();
    let b_off = b.offset();
    let size = rows * cols;
    // binary_ufunc has already checked the complete broadcast allocation bound.
    let nbytes = size * result_dtype.itemsize();
    if !matches!(result_dtype, DType::Float64 | DType::Float32) {
        return None;
    }

    with_ordered_binary_reads(a, b, |a_buf, b_buf| {
        // Fresh output never aliases either input. Borrow shared/offset inputs
        // once and initialize final byte storage directly: no full-input
        // snapshots, typed scratch output, or typed-to-byte copy.
        let mut out_buffer = match pool::try_take_buffer(nbytes) {
            Ok(buffer) => buffer,
            Err(error) => return Some(Err(allocation_error("row broadcast", nbytes, error))),
        };
        match result_dtype {
            DType::Float64 => {
                let a_slice = try_as_f64(a_buf, a_off, size)?;
                let b_slice = try_as_f64(b_buf, b_off, cols)?;
                for (a_row, out_row) in a_slice
                    .chunks_exact(cols)
                    .zip(out_buffer.spare_capacity_mut()[..nbytes].chunks_exact_mut(cols * 8))
                {
                    binary_f64_into_uninit_bytes(op, a_row, b_slice, out_row);
                }
            }
            DType::Float32 => {
                let a_slice = try_as_f32(a_buf, a_off, size)?;
                let b_slice = try_as_f32(b_buf, b_off, cols)?;
                for (a_row, out_row) in a_slice
                    .chunks_exact(cols)
                    .zip(out_buffer.spare_capacity_mut()[..nbytes].chunks_exact_mut(cols * 4))
                {
                    binary_f32_into_uninit_bytes(op, a_row, b_slice, out_row);
                }
            }
            _ => return None,
        }

        // SAFETY: the nonempty rows partition 0..nbytes exactly. Each existing
        // unaligned byte kernel initialized every byte in its disjoint row.
        unsafe {
            out_buffer.set_len(nbytes);
        }
        Some(Ok(NdArray::from_contiguous_output(
            out_buffer,
            br.shape.clone(),
            result_dtype,
        )))
    })
}

/// Supported unary ufunc operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnaryOp {
    Negative,
    Abs,
    Sqrt,
    Exp,
    Log,
    // Trig
    Sin,
    Cos,
    Tan,
    Asin,
    Acos,
    Atan,
    // Hyperbolic
    Sinh,
    Cosh,
    Tanh,
    Asinh,
    Acosh,
    Atanh,
    // Transcendental
    Exp2,
    Log2,
    Log10,
    Log1p,
    Expm1,
    // Rounding
    Floor,
    Ceil,
    Round,
    Trunc,
    // Other
    Sign,
    Square,
    Reciprocal,
    Cbrt,
}

impl UnaryOp {
    /// Returns true for compute-heavy transcendental ops that benefit from
    /// earlier parallelization (lower element threshold).
    #[cfg(feature = "parallel")]
    #[inline]
    fn is_heavy_transcendental(self) -> bool {
        matches!(
            self,
            UnaryOp::Sin
                | UnaryOp::Cos
                | UnaryOp::Tan
                | UnaryOp::Asin
                | UnaryOp::Acos
                | UnaryOp::Atan
                | UnaryOp::Sinh
                | UnaryOp::Cosh
                | UnaryOp::Tanh
                | UnaryOp::Asinh
                | UnaryOp::Acosh
                | UnaryOp::Atanh
                | UnaryOp::Exp
                | UnaryOp::Log
                | UnaryOp::Exp2
                | UnaryOp::Log2
                | UnaryOp::Log10
                | UnaryOp::Log1p
                | UnaryOp::Expm1
                | UnaryOp::Sqrt
                | UnaryOp::Cbrt
        )
    }
}

/// Supported binary ufunc operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BinaryOp {
    Add,
    Subtract,
    Multiply,
    Divide,
    Power,
}

/// Supported comparison operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CompareOp {
    Equal,
    NotEqual,
    Less,
    LessEqual,
    Greater,
    GreaterEqual,
}

// ---------------------------------------------------------------------------
// Strided element access
// ---------------------------------------------------------------------------

/// Compute the byte offset for a given multi-dimensional index using broadcast strides.
#[inline]
#[allow(clippy::panic)]
fn strided_offset(indices: &[usize], strides: &[isize], base_offset: usize) -> usize {
    match checked_byte_offset(strides, base_offset, indices, "ufunc traversal") {
        Ok(offset) => offset,
        Err(error) => panic!("invalid ufunc traversal invariant: {error}"),
    }
}

/// Read one element from a buffer at a given byte offset with the given dtype.
#[inline]
fn read_element(buffer: &[u8], byte_offset: usize, dtype: DType) -> f64 {
    let itemsize = dtype.itemsize();
    decode_element(&buffer[byte_offset..byte_offset + itemsize], dtype)
}

#[derive(Clone, Copy, Debug)]
enum ExactInteger {
    Signed(i128),
    Unsigned(u128),
}

impl ExactInteger {
    #[inline]
    fn wrapping_bits(self, mask: u128) -> u128 {
        match self {
            Self::Signed(value) => (value as u128) & mask,
            Self::Unsigned(value) => value & mask,
        }
    }

    fn nonnegative_exponent(self) -> NdarxResult<u64> {
        match self {
            Self::Signed(value) if value < 0 => Err(NdarxError::IntegerNegativePower),
            Self::Signed(value) => u64::try_from(value)
                .map_err(|_| NdarxError::InternalError("integer exponent exceeds u64".to_string())),
            Self::Unsigned(value) => u64::try_from(value)
                .map_err(|_| NdarxError::InternalError("integer exponent exceeds u64".to_string())),
        }
    }
}

#[inline]
fn integer_width(dtype: DType) -> Option<u32> {
    match dtype {
        DType::Int8 | DType::Uint8 => Some(8),
        DType::Int16 | DType::Uint16 => Some(16),
        DType::Int32 | DType::Uint32 => Some(32),
        DType::Int64 | DType::Uint64 => Some(64),
        _ => None,
    }
}

#[inline]
fn integer_mask(dtype: DType) -> Option<u128> {
    let bits = integer_width(dtype)?;
    Some((1u128 << bits) - 1)
}

fn read_exact_integer(
    buffer: &[u8],
    byte_offset: usize,
    dtype: DType,
) -> NdarxResult<ExactInteger> {
    let end = byte_offset.checked_add(dtype.itemsize()).ok_or_else(|| {
        NdarxError::InternalError("integer ufunc byte offset overflow".to_string())
    })?;
    let bytes = buffer.get(byte_offset..end).ok_or_else(|| {
        NdarxError::InternalError("integer ufunc byte range out of bounds".to_string())
    })?;

    let value = match dtype {
        DType::Bool => ExactInteger::Unsigned(u128::from(bytes[0] != 0)),
        DType::Int8 => ExactInteger::Signed(i128::from(bytes[0] as i8)),
        DType::Uint8 => ExactInteger::Unsigned(u128::from(bytes[0])),
        DType::Int16 => {
            let mut raw = [0u8; 2];
            raw.copy_from_slice(bytes);
            ExactInteger::Signed(i128::from(i16::from_ne_bytes(raw)))
        }
        DType::Uint16 => {
            let mut raw = [0u8; 2];
            raw.copy_from_slice(bytes);
            ExactInteger::Unsigned(u128::from(u16::from_ne_bytes(raw)))
        }
        DType::Int32 => {
            let mut raw = [0u8; 4];
            raw.copy_from_slice(bytes);
            ExactInteger::Signed(i128::from(i32::from_ne_bytes(raw)))
        }
        DType::Uint32 => {
            let mut raw = [0u8; 4];
            raw.copy_from_slice(bytes);
            ExactInteger::Unsigned(u128::from(u32::from_ne_bytes(raw)))
        }
        DType::Int64 => {
            let mut raw = [0u8; 8];
            raw.copy_from_slice(bytes);
            ExactInteger::Signed(i128::from(i64::from_ne_bytes(raw)))
        }
        DType::Uint64 => {
            let mut raw = [0u8; 8];
            raw.copy_from_slice(bytes);
            ExactInteger::Unsigned(u128::from(u64::from_ne_bytes(raw)))
        }
        _ => {
            return Err(NdarxError::InternalError(format!(
                "non-integer dtype {dtype} reached the exact integer kernel"
            )))
        }
    };
    Ok(value)
}

#[inline]
fn modular_power(mut base: u128, mut exponent: u64, mask: u128) -> u128 {
    let mut result = 1u128;
    while exponent != 0 {
        if exponent & 1 == 1 {
            // Inputs are masked to at most 64 bits, so one multiplication fits
            // in u128 before the next modular reduction.
            result = result.wrapping_mul(base) & mask;
        }
        exponent >>= 1;
        if exponent != 0 {
            base = base.wrapping_mul(base) & mask;
        }
    }
    result & mask
}

fn apply_exact_integer_op(
    op: BinaryOp,
    lhs: ExactInteger,
    rhs: ExactInteger,
    result_dtype: DType,
) -> NdarxResult<u128> {
    let mask = integer_mask(result_dtype).ok_or_else(|| {
        NdarxError::InternalError(format!(
            "non-integer result dtype {result_dtype} reached the exact integer kernel"
        ))
    })?;
    let lhs = lhs.wrapping_bits(mask);
    let rhs_bits = rhs.wrapping_bits(mask);
    let result = match op {
        BinaryOp::Add => lhs.wrapping_add(rhs_bits) & mask,
        BinaryOp::Subtract => lhs.wrapping_sub(rhs_bits) & mask,
        BinaryOp::Multiply => lhs.wrapping_mul(rhs_bits) & mask,
        BinaryOp::Power => modular_power(lhs, rhs.nonnegative_exponent()?, mask),
        BinaryOp::Divide => {
            return Err(NdarxError::InternalError(
                "integer division reached an integer-result kernel".to_string(),
            ))
        }
    };
    Ok(result)
}

fn encode_integer_bits(bits: u128, dtype: DType, out: &mut Vec<u8>) -> NdarxResult<()> {
    match dtype {
        DType::Int8 | DType::Uint8 => out.push(bits as u8),
        DType::Int16 | DType::Uint16 => out.extend_from_slice(&(bits as u16).to_ne_bytes()),
        DType::Int32 | DType::Uint32 => out.extend_from_slice(&(bits as u32).to_ne_bytes()),
        DType::Int64 | DType::Uint64 => out.extend_from_slice(&(bits as u64).to_ne_bytes()),
        _ => {
            return Err(NdarxError::InternalError(format!(
                "non-integer result dtype {dtype} reached integer encoding"
            )))
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// N-d index iteration (C-order)
// ---------------------------------------------------------------------------

/// Increment a multi-dimensional index in C order (rightmost dimension first).
/// Returns false if the index has wrapped around (iteration complete).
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
// Binary ufunc implementation
// ---------------------------------------------------------------------------

/// Apply a binary operation f64 -> f64.
fn apply_binary_op(op: BinaryOp, a: f64, b: f64) -> f64 {
    match op {
        BinaryOp::Add => a + b,
        BinaryOp::Subtract => a - b,
        BinaryOp::Multiply => a * b,
        BinaryOp::Divide => a / b,
        BinaryOp::Power => a.powf(b),
    }
}

fn fill_binary_integer_output(
    op: BinaryOp,
    a: &NdArray,
    b: &NdArray,
    br: &crate::broadcast::BroadcastResult,
    result_dtype: DType,
    a_buffer: &[u8],
    b_buffer: &[u8],
    out_buffer: &mut Vec<u8>,
) -> NdarxResult<()> {
    let out_size = checked_shape_size(&br.shape, "integer binary ufunc")?;
    let a_offset = a.offset();
    let b_offset = b.offset();
    let a_dtype = a.dtype();
    let b_dtype = b.dtype();

    let mut encode_at = |off_a: usize, off_b: usize| -> NdarxResult<()> {
        let lhs = read_exact_integer(a_buffer, off_a, a_dtype)?;
        let rhs = read_exact_integer(b_buffer, off_b, b_dtype)?;
        let bits = apply_exact_integer_op(op, lhs, rhs, result_dtype)?;
        encode_integer_bits(bits, result_dtype, out_buffer)
    };

    if br.shape.is_empty() {
        encode_at(a_offset, b_offset)?;
    } else {
        let (iter_shape, iter_strides_a, iter_strides_b) =
            collapse_broadcast_dims(&br.shape, &br.strides_a, &br.strides_b);
        let mut indices = vec![0usize; iter_shape.len()];
        for _ in 0..out_size {
            let off_a = strided_offset(&indices, &iter_strides_a, a_offset);
            let off_b = strided_offset(&indices, &iter_strides_b, b_offset);
            encode_at(off_a, off_b)?;
            increment_indices(&mut indices, &iter_shape);
        }
    }

    Ok(())
}

fn binary_integer_ufunc(
    op: BinaryOp,
    a: &NdArray,
    b: &NdArray,
    br: &crate::broadcast::BroadcastResult,
    result_dtype: DType,
    out_nbytes: usize,
) -> NdarxResult<NdArray> {
    let mut out_buffer = pool::try_take_buffer(out_nbytes)
        .map_err(|error| allocation_error("integer binary ufunc", out_nbytes, error))?;

    if a.shares_storage(b) {
        let buffer = a.read_buffer();
        fill_binary_integer_output(
            op,
            a,
            b,
            br,
            result_dtype,
            &buffer,
            &buffer,
            &mut out_buffer,
        )?;
    } else if a.storage_id() < b.storage_id() {
        let a_buffer = a.read_buffer();
        let b_buffer = b.read_buffer();
        fill_binary_integer_output(
            op,
            a,
            b,
            br,
            result_dtype,
            &a_buffer,
            &b_buffer,
            &mut out_buffer,
        )?;
    } else {
        let b_buffer = b.read_buffer();
        let a_buffer = a.read_buffer();
        fill_binary_integer_output(
            op,
            a,
            b,
            br,
            result_dtype,
            &a_buffer,
            &b_buffer,
            &mut out_buffer,
        )?;
    }

    NdArray::try_from_contiguous_output(out_buffer, br.shape.clone(), result_dtype)
}

fn binary_integer_scalar_ufunc(
    op: BinaryOp,
    array: &NdArray,
    scalar: f64,
    result_dtype: DType,
    scalar_left: bool,
    out_nbytes: usize,
) -> NdarxResult<NdArray> {
    debug_assert!(is_safe_integer_scalar(scalar));
    let scalar = ExactInteger::Signed(scalar as i128);
    let shape = array.shape();
    let size = array.size();
    let mut out_buffer = pool::try_take_buffer(out_nbytes)
        .map_err(|error| allocation_error("integer scalar ufunc", out_nbytes, error))?;
    let buffer = array.read_buffer();
    let offset = array.offset();
    let dtype = array.dtype();
    let strides = array.strides_bytes();

    let mut encode_at = |array_offset: usize| -> NdarxResult<()> {
        let array_value = read_exact_integer(&buffer, array_offset, dtype)?;
        let (lhs, rhs) = if scalar_left {
            (scalar, array_value)
        } else {
            (array_value, scalar)
        };
        let bits = apply_exact_integer_op(op, lhs, rhs, result_dtype)?;
        encode_integer_bits(bits, result_dtype, &mut out_buffer)
    };

    if shape.is_empty() {
        encode_at(offset)?;
    } else {
        let mut indices = vec![0usize; shape.len()];
        for _ in 0..size {
            let array_offset = strided_offset(&indices, strides, offset);
            encode_at(array_offset)?;
            increment_indices(&mut indices, shape);
        }
    }

    NdArray::try_from_contiguous_output(out_buffer, shape.to_vec(), result_dtype)
}

/// Execute a binary ufunc on two arrays with broadcasting and dtype promotion.
pub fn binary_ufunc(op: BinaryOp, a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let promoted = promote(a.dtype(), b.dtype());
    // True division always produces float output (matching NumPy's np.divide).
    let result_dtype =
        if matches!(op, BinaryOp::Divide) && (promoted.is_integer() || promoted.is_bool()) {
            DType::Float64
        } else {
            promoted
        };

    // The dominant elementwise case does not need broadcasting metadata.
    // Validate its complete output bound, then dispatch while the equal-shape
    // fact is still explicit. This removes several temporary shape/stride
    // vectors from every contiguous array-array call.
    let equal_shape = a.shape() == b.shape();
    if equal_shape && !result_dtype.is_integer() {
        checked_nbytes(a.shape(), result_dtype.itemsize(), "binary ufunc")?;
        if let Some(result) = try_binary_contiguous(op, a, b, result_dtype) {
            return result;
        }
    }

    // Establish the complete output bound before an optimized path can
    // allocate. Broadcast fast paths can produce an output much larger than
    // either operand individually.
    let br = broadcast_binary(a.shape(), a.strides_bytes(), b.shape(), b.strides_bytes()).map_err(
        |e| match e {
            NdarxError::BroadcastError(sa, sb) => NdarxError::BroadcastErrorWithDtype {
                shape_a: sa,
                shape_b: sb,
                dtype_a: a.dtype(),
                dtype_b: b.dtype(),
                result_dtype,
            },
            other => other,
        },
    )?;
    let out_nbytes = checked_nbytes(&br.shape, result_dtype.itemsize(), "binary ufunc")?;

    // Integer arithmetic must never fall through the f64 traversal. Besides
    // losing 64-bit inputs, f64 multiplication cannot retain low uint32 bits
    // once the intermediate exceeds 2^53. One exact kernel owns every layout.
    if result_dtype.is_integer() {
        return binary_integer_ufunc(op, a, b, &br, result_dtype, out_nbytes);
    }

    // --- Non-contiguous 2-D fast path (P1-C) ---
    // Handles transposed and regularly-strided views with the same shape/dtype.
    if let Some(result) = try_binary_strided_2d(op, a, b, result_dtype) {
        return result;
    }

    // Broadcast shapes — enrich error with dtype context (P3-E)
    let out_shape = &br.shape;

    // --- Broadcast fast path: detect scalar-like operand (all broadcast strides 0) ---
    if !out_shape.is_empty() {
        let b_is_scalar_like = br.strides_b.iter().all(|&s| s == 0);
        let a_is_scalar_like = !b_is_scalar_like && br.strides_a.iter().all(|&s| s == 0);

        if b_is_scalar_like
            && a.is_c_contiguous()
            && a.dtype() == result_dtype
            && br.shape == a.shape()
        {
            // b is effectively a scalar — extract its value and use scalar contiguous kernel
            let b_val = {
                let b_buffer = b.read_buffer();
                read_element(&b_buffer, b.offset(), b.dtype())
            };
            if let Some(result) = try_binary_scalar_contiguous(op, a, b_val, result_dtype) {
                return result;
            }
        } else if a_is_scalar_like
            && b.is_c_contiguous()
            && b.dtype() == result_dtype
            && br.shape == b.shape()
        {
            // a is effectively a scalar — extract its value and use scalar-left kernel
            let a_val = {
                let a_buffer = a.read_buffer();
                read_element(&a_buffer, a.offset(), a.dtype())
            };
            // Dispatch to scalar-left contiguous fast path inline
            if let Some(result) = try_binary_scalar_left_contiguous(op, a_val, b, result_dtype) {
                return result;
            }
        }

        // --- Broadcast fast path: 2-D row broadcast (M,N) + (N,) ---
        if let Some(result) = try_binary_broadcast_row(op, a, b, &br, result_dtype) {
            return result;
        }

        // --- Broadcast fast path: 2-D column broadcast (M,N) + (M,1) ---
        if let Some(result) = try_binary_broadcast_column(op, a, b, &br, result_dtype) {
            return result;
        }
    }

    // Compute output size
    let out_size = checked_shape_size(out_shape, "binary ufunc")?;
    let mut out_buffer = pool::try_take_buffer(out_nbytes)
        .map_err(|error| allocation_error("binary ufunc", out_nbytes, error))?;

    let a_offset = a.offset();
    let b_offset = b.offset();
    let a_dtype = a.dtype();
    let b_dtype = b.dtype();

    with_ordered_binary_reads(a, b, |a_buf, b_buf| {
        if out_shape.is_empty() {
            // 0-d: single element
            let va = read_element(a_buf, a_offset, a_dtype);
            let vb = read_element(b_buf, b_offset, b_dtype);
            encode_element(
                apply_binary_op_typed(op, va, vb, result_dtype),
                result_dtype,
                &mut out_buffer,
            );
        } else {
            let (iter_shape, iter_strides_a, iter_strides_b) =
                collapse_broadcast_dims(out_shape, &br.strides_a, &br.strides_b);
            let ndim = iter_shape.len();
            let mut indices = vec![0usize; ndim];

            for _ in 0..out_size {
                let off_a = strided_offset(&indices, &iter_strides_a, a_offset);
                let off_b = strided_offset(&indices, &iter_strides_b, b_offset);
                let va = read_element(a_buf, off_a, a_dtype);
                let vb = read_element(b_buf, off_b, b_dtype);
                encode_element(
                    apply_binary_op_typed(op, va, vb, result_dtype),
                    result_dtype,
                    &mut out_buffer,
                );
                increment_indices(&mut indices, &iter_shape);
            }
        }
    });

    Ok(NdArray::from_contiguous_output(
        out_buffer,
        out_shape.to_vec(),
        result_dtype,
    ))
}

/// Execute a binary ufunc with a scalar (f64) as the second operand.
pub fn binary_ufunc_scalar(op: BinaryOp, a: &NdArray, scalar: f64) -> NdarxResult<NdArray> {
    use crate::dtype::promote_scalar_number;
    let scalar_is_integer_like = is_safe_integer_scalar(scalar);
    let promoted = promote_scalar_number(a.dtype(), scalar_is_integer_like);
    // True division always produces float output (matching NumPy's np.divide).
    let result_dtype =
        if matches!(op, BinaryOp::Divide) && (promoted.is_integer() || promoted.is_bool()) {
            DType::Float64
        } else {
            promoted
        };
    let shape = a.shape();
    let out_nbytes = checked_nbytes(shape, result_dtype.itemsize(), "binary scalar ufunc")?;

    if result_dtype.is_integer() {
        return binary_integer_scalar_ufunc(op, a, scalar, result_dtype, false, out_nbytes);
    }

    // --- Contiguous fast path (P0-C) ---
    if let Some(result) = try_binary_scalar_contiguous(op, a, scalar, result_dtype) {
        return result;
    }

    let size = a.size();
    let mut out_buffer = pool::try_take_buffer(out_nbytes)
        .map_err(|error| allocation_error("binary scalar ufunc", out_nbytes, error))?;

    let a_buf = a.read_buffer();
    let a_offset = a.offset();
    let a_dtype = a.dtype();
    let a_strides = a.strides_bytes();

    if shape.is_empty() {
        // 0-d
        let va = read_element(&a_buf, a_offset, a_dtype);
        encode_element(
            apply_binary_op_typed(op, va, scalar, result_dtype),
            result_dtype,
            &mut out_buffer,
        );
    } else {
        let ndim = shape.len();
        let mut indices = vec![0usize; ndim];
        for _ in 0..size {
            let off = strided_offset(&indices, a_strides, a_offset);
            let va = read_element(&a_buf, off, a_dtype);
            encode_element(
                apply_binary_op_typed(op, va, scalar, result_dtype),
                result_dtype,
                &mut out_buffer,
            );
            increment_indices(&mut indices, shape);
        }
    }

    Ok(NdArray::from_contiguous_output(
        out_buffer,
        shape.to_vec(),
        result_dtype,
    ))
}

/// Execute a binary ufunc with a scalar as the FIRST operand: scalar op array.
pub fn binary_ufunc_scalar_left(op: BinaryOp, scalar: f64, b: &NdArray) -> NdarxResult<NdArray> {
    use crate::dtype::promote_scalar_number;
    let scalar_is_integer_like = is_safe_integer_scalar(scalar);
    let promoted = promote_scalar_number(b.dtype(), scalar_is_integer_like);
    // True division always produces float output (matching NumPy's np.divide).
    let result_dtype =
        if matches!(op, BinaryOp::Divide) && (promoted.is_integer() || promoted.is_bool()) {
            DType::Float64
        } else {
            promoted
        };
    let shape = b.shape();
    let size = b.size();
    let out_nbytes = checked_nbytes(shape, result_dtype.itemsize(), "binary scalar-left ufunc")?;

    if result_dtype.is_integer() {
        return binary_integer_scalar_ufunc(op, b, scalar, result_dtype, true, out_nbytes);
    }

    // --- Contiguous fast path (scalar-left) ---
    if !shape.is_empty() {
        if let Some(result) = try_binary_scalar_left_contiguous(op, scalar, b, result_dtype) {
            return result;
        }
    }

    let mut out_buffer = pool::try_take_buffer(out_nbytes)
        .map_err(|error| allocation_error("binary scalar-left ufunc", out_nbytes, error))?;

    let b_buf = b.read_buffer();
    let b_offset = b.offset();
    let b_dtype = b.dtype();
    let b_strides = b.strides_bytes();

    if shape.is_empty() {
        let vb = read_element(&b_buf, b_offset, b_dtype);
        encode_element(
            apply_binary_op_typed(op, scalar, vb, result_dtype),
            result_dtype,
            &mut out_buffer,
        );
    } else {
        let ndim = shape.len();
        let mut indices = vec![0usize; ndim];
        for _ in 0..size {
            let off = strided_offset(&indices, b_strides, b_offset);
            let vb = read_element(&b_buf, off, b_dtype);
            encode_element(
                apply_binary_op_typed(op, scalar, vb, result_dtype),
                result_dtype,
                &mut out_buffer,
            );
            increment_indices(&mut indices, shape);
        }
    }

    Ok(NdArray::from_contiguous_output(
        out_buffer,
        shape.to_vec(),
        result_dtype,
    ))
}

// ---------------------------------------------------------------------------
// Unary ufunc implementation
// ---------------------------------------------------------------------------

/// Apply a unary operation f64 -> f64.
fn apply_unary_op(op: UnaryOp, val: f64) -> f64 {
    match op {
        UnaryOp::Negative => -val,
        UnaryOp::Abs => val.abs(),
        UnaryOp::Sqrt => val.sqrt(),
        UnaryOp::Exp => exp_f64(val),
        UnaryOp::Log => log_f64(val),
        UnaryOp::Sin => val.sin(),
        UnaryOp::Cos => val.cos(),
        UnaryOp::Tan => val.tan(),
        UnaryOp::Asin => val.asin(),
        UnaryOp::Acos => val.acos(),
        UnaryOp::Atan => val.atan(),
        UnaryOp::Sinh => val.sinh(),
        UnaryOp::Cosh => val.cosh(),
        UnaryOp::Tanh => val.tanh(),
        UnaryOp::Asinh => val.asinh(),
        UnaryOp::Acosh => val.acosh(),
        UnaryOp::Atanh => val.atanh(),
        UnaryOp::Exp2 => val.exp2(),
        UnaryOp::Log2 => val.log2(),
        UnaryOp::Log10 => val.log10(),
        UnaryOp::Log1p => val.ln_1p(),
        UnaryOp::Expm1 => val.exp_m1(),
        UnaryOp::Floor => val.floor(),
        UnaryOp::Ceil => val.ceil(),
        UnaryOp::Round => val.round_ties_even(),
        UnaryOp::Trunc => val.trunc(),
        UnaryOp::Sign => {
            if val.is_nan() {
                f64::NAN
            } else if val > 0.0 {
                1.0
            } else if val < 0.0 {
                -1.0
            } else {
                val
            } // preserves +0.0/-0.0
        }
        UnaryOp::Square => val * val,
        UnaryOp::Reciprocal => 1.0 / val,
        UnaryOp::Cbrt => val.cbrt(),
    }
}

/// Try a Float64 2-D strided unary fast path.
fn try_unary_strided_2d(
    op: UnaryOp,
    a: &NdArray,
    result_dtype: DType,
) -> Option<NdarxResult<NdArray>> {
    if a.ndim() != 2 || a.dtype() != DType::Float64 || result_dtype != DType::Float64 {
        return None;
    }
    if a.is_c_contiguous() {
        return None;
    }

    let shape = a.shape();
    let rows = shape[0];
    let cols = shape[1];
    let size = rows.checked_mul(cols)?;
    if size == 0 {
        return None;
    }

    let itemsize = result_dtype.itemsize();
    let base = try_offset_in_elements(a.offset(), itemsize)?;
    let strides = try_strides_in_elements(a.strides_bytes(), itemsize)?;
    if strides.len() != 2 {
        return None;
    }
    let (row_stride, col_stride) = (strides[0], strides[1]);

    let buffer = a.read_buffer();
    let src = try_full_as_f64(&buffer)?;
    let mut out = pool::take_f64_buffer_uninit(size);
    let mut out_idx = 0usize;
    for r in 0..rows {
        let row_base = checked_stride_offset(base, r, row_stride)?;
        for c in 0..cols {
            let i = checked_stride_index(row_base, c, col_stride)?;
            let v = *src.get(i)?;
            out[out_idx] = apply_unary_op(op, v);
            out_idx += 1;
        }
    }

    let out_buffer = vec_f64_into_bytes(out);

    Some(Ok(NdArray::from_contiguous_output(
        out_buffer,
        shape.to_vec(),
        result_dtype,
    )))
}

/// Try the contiguous fast path for unary ufuncs.
/// Returns `Some(result_array)` if the fast path succeeded, `None` otherwise.
fn try_unary_contiguous(
    op: UnaryOp,
    a: &NdArray,
    result_dtype: DType,
) -> Option<NdarxResult<NdArray>> {
    if !a.is_c_contiguous() || a.dtype() != result_dtype {
        return None;
    }
    let size = a.size();
    if size == 0 {
        return None;
    }

    let a_buf = a.read_buffer();
    let a_off = a.offset();

    let out_buffer = match result_dtype {
        DType::Float64 => {
            let src = try_as_f64(&a_buf, a_off, size)?;
            let mut result = pool::take_f64_buffer_uninit(size);
            #[cfg(feature = "parallel")]
            {
                let threshold = if op.is_heavy_transcendental() {
                    PARALLEL_UFUNC_MIN_ELEMS_HEAVY
                } else {
                    PARALLEL_UFUNC_MIN_ELEMS_CHEAP
                };
                if size >= threshold {
                    use rayon::prelude::*;
                    result
                        .par_chunks_mut(PARALLEL_UFUNC_CHUNK_ELEMS)
                        .zip(src.par_chunks(PARALLEL_UFUNC_CHUNK_ELEMS))
                        .for_each(|(dst, s)| apply_unary_op_f64_slice(op, s, dst));
                } else {
                    apply_unary_op_f64_slice(op, src, &mut result);
                }
            }
            #[cfg(not(feature = "parallel"))]
            {
                apply_unary_op_f64_slice(op, src, &mut result);
            }
            vec_f64_into_bytes(result)
        }
        DType::Float32 => {
            let src = try_as_f32(&a_buf, a_off, size)?;
            // Dispatch once per dense frame. Keep the same widened evaluation
            // and single final cast as the strided implementation.
            fn map(src: &[f32], f: impl Fn(f64) -> f64) -> Vec<f32> {
                src.iter().map(|&x| f(f64::from(x)) as f32).collect()
            }
            let result = match op {
                UnaryOp::Log2 => map(src, f64::log2),
                UnaryOp::Log10 => map(src, f64::log10),
                UnaryOp::Log1p => map(src, f64::ln_1p),
                UnaryOp::Expm1 => map(src, f64::exp_m1),
                UnaryOp::Sin => map(src, f64::sin),
                UnaryOp::Cos => map(src, f64::cos),
                UnaryOp::Tan => map(src, f64::tan),
                UnaryOp::Floor => map(src, f64::floor),
                UnaryOp::Ceil => map(src, f64::ceil),
                UnaryOp::Trunc => map(src, f64::trunc),
                UnaryOp::Round => map(src, f64::round_ties_even),
                _ => map(src, |v| apply_unary_op_typed(op, v, DType::Float32)),
            };
            vec_f32_into_bytes(result)
        }
        DType::Int32 => {
            // Only negative, abs, and square make sense for int32 (others promote to float)
            let src = try_as_i32(&a_buf, a_off, size)?;
            let mut result = pool::take_i32_buffer_uninit(size);
            match op {
                UnaryOp::Negative => {
                    for i in 0..size {
                        result[i] = src[i].wrapping_neg();
                    }
                }
                UnaryOp::Abs => {
                    for i in 0..size {
                        result[i] = src[i].wrapping_abs();
                    }
                }
                UnaryOp::Square => {
                    for i in 0..size {
                        result[i] = src[i].wrapping_mul(src[i]);
                    }
                }
                _ => return None,
            }
            vec_i32_into_bytes(result)
        }
        _ => return None,
    };

    Some(Ok(NdArray::from_contiguous_output(
        out_buffer,
        a.shape().to_vec(),
        result_dtype,
    )))
}

/// Execute a unary ufunc on an array.
pub fn unary_ufunc(op: UnaryOp, a: &NdArray) -> NdarxResult<NdArray> {
    // For unary ops, result dtype matches input dtype (except bool->float64 for sqrt/exp/log)
    let result_dtype = unary_result_dtype(op, a.dtype());
    let shape = a.shape();
    let out_nbytes = checked_nbytes(shape, result_dtype.itemsize(), "unary ufunc")?;

    // --- Contiguous fast path (P0-C) ---
    if let Some(result) = try_unary_contiguous(op, a, result_dtype) {
        return result;
    }

    // --- Non-contiguous 2-D fast path (P1-C) ---
    if let Some(result) = try_unary_strided_2d(op, a, result_dtype) {
        return result;
    }

    let size = a.size();
    let mut out_buffer = pool::try_take_buffer(out_nbytes)
        .map_err(|error| allocation_error("unary ufunc", out_nbytes, error))?;

    let a_buf = a.read_buffer();
    let a_offset = a.offset();
    let a_dtype = a.dtype();
    let a_strides = a.strides_bytes();

    if shape.is_empty() {
        let va = read_element(&a_buf, a_offset, a_dtype);
        encode_element(
            apply_unary_op_typed(op, va, result_dtype),
            result_dtype,
            &mut out_buffer,
        );
    } else {
        let ndim = shape.len();
        let mut indices = vec![0usize; ndim];
        for _ in 0..size {
            let off = strided_offset(&indices, a_strides, a_offset);
            let va = read_element(&a_buf, off, a_dtype);
            encode_element(
                apply_unary_op_typed(op, va, result_dtype),
                result_dtype,
                &mut out_buffer,
            );
            increment_indices(&mut indices, shape);
        }
    }

    Ok(NdArray::from_contiguous_output(
        out_buffer,
        shape.to_vec(),
        result_dtype,
    ))
}

/// Fill a validated unary `out=` destination while its required buffers are locked.
fn fill_unary_ufunc_into_locked(
    op: UnaryOp,
    a: &NdArray,
    out: &NdArray,
    result_dtype: DType,
    a_buf: &[u8],
    out_buf: &mut [u8],
) -> NdarxResult<()> {
    // --- Contiguous fast path for unary_ufunc_into ---
    if a.is_c_contiguous() && out.is_c_contiguous() && a.dtype() == result_dtype {
        let size = out.size();
        if size > 0 {
            let a_off = a.offset();
            let o_off = out.offset();
            match result_dtype {
                DType::Float64 => {
                    if let Some(a_s) = try_as_f64(a_buf, a_off, size) {
                        let end = o_off + size * 8;
                        if end <= out_buf.len() {
                            if let Ok(out_s) =
                                bytemuck::try_cast_slice_mut::<u8, f64>(&mut out_buf[o_off..end])
                            {
                                #[cfg(feature = "parallel")]
                                {
                                    let threshold = if op.is_heavy_transcendental() {
                                        PARALLEL_UFUNC_MIN_ELEMS_HEAVY
                                    } else {
                                        PARALLEL_UFUNC_MIN_ELEMS_CHEAP
                                    };
                                    if size >= threshold {
                                        use rayon::prelude::*;
                                        out_s
                                            .par_chunks_mut(PARALLEL_UFUNC_CHUNK_ELEMS)
                                            .zip(a_s.par_chunks(PARALLEL_UFUNC_CHUNK_ELEMS))
                                            .for_each(|(dst, src)| {
                                                apply_unary_op_f64_slice(op, src, dst)
                                            });
                                        return Ok(());
                                    }
                                }
                                apply_unary_op_f64_slice(op, a_s, out_s);
                                return Ok(());
                            }
                        }
                    }
                }
                DType::Float32 => {
                    if let Some(a_s) = try_as_f32(a_buf, a_off, size) {
                        let end = o_off + size * 4;
                        if end <= out_buf.len() {
                            if let Ok(out_s) =
                                bytemuck::try_cast_slice_mut::<u8, f32>(&mut out_buf[o_off..end])
                            {
                                for i in 0..size {
                                    out_s[i] = apply_unary_op(op, a_s[i] as f64) as f32;
                                }
                                return Ok(());
                            }
                        }
                    }
                }
                DType::Int32 => {
                    if let Some(a_s) = try_as_i32(a_buf, a_off, size) {
                        let end = o_off + size * 4;
                        if end <= out_buf.len() {
                            if let Ok(out_s) =
                                bytemuck::try_cast_slice_mut::<u8, i32>(&mut out_buf[o_off..end])
                            {
                                match op {
                                    UnaryOp::Negative => {
                                        for i in 0..size {
                                            out_s[i] = a_s[i].wrapping_neg();
                                        }
                                    }
                                    UnaryOp::Abs => {
                                        for i in 0..size {
                                            out_s[i] = a_s[i].wrapping_abs();
                                        }
                                    }
                                    UnaryOp::Square => {
                                        for i in 0..size {
                                            out_s[i] = a_s[i].wrapping_mul(a_s[i]);
                                        }
                                    }
                                    _ => {
                                        for i in 0..size {
                                            out_s[i] = apply_unary_op(op, a_s[i] as f64) as i32;
                                        }
                                    }
                                }
                                return Ok(());
                            }
                        }
                    }
                }
                _ => {}
            }
        }
    }

    let a_offset = a.offset();
    let a_dtype = a.dtype();
    let a_strides = a.strides_bytes();
    let out_offset = out.offset();
    let out_strides = out.strides_bytes().to_vec();
    let out_shape = out.shape().to_vec();

    let out_size = checked_shape_size(&out_shape, "unary ufunc output")?;
    let itemsize = result_dtype.itemsize();

    let mut encoded = Vec::with_capacity(itemsize);

    if out_shape.is_empty() {
        let va = read_element(a_buf, a_offset, a_dtype);
        let result = apply_unary_op(op, va);
        encode_element(result, result_dtype, &mut encoded);
        out_buf[out_offset..out_offset + itemsize].copy_from_slice(&encoded);
    } else {
        let ndim = out_shape.len();
        let mut indices = vec![0usize; ndim];
        for _ in 0..out_size {
            let off_a = strided_offset(&indices, a_strides, a_offset);
            let off_out = strided_offset(&indices, &out_strides, out_offset);
            let va = read_element(a_buf, off_a, a_dtype);
            let result = apply_unary_op(op, va);
            encoded.clear();
            encode_element(result, result_dtype, &mut encoded);
            out_buf[off_out..off_out + itemsize].copy_from_slice(&encoded);
            increment_indices(&mut indices, &out_shape);
        }
    }

    Ok(())
}

/// Execute a unary ufunc writing into a pre-allocated output array.
pub fn unary_ufunc_into(op: UnaryOp, a: &NdArray, out: &NdArray) -> NdarxResult<()> {
    let result_dtype = unary_result_dtype(op, a.dtype());

    if result_dtype != out.dtype() {
        return Err(NdarxError::TypeError(format!(
            "output array dtype {} does not match computed result dtype {}\n  out shape: {}\n  a: shape {}, dtype {}",
            out.dtype(),
            result_dtype,
            format_shape(out.shape()),
            format_shape(a.shape()),
            a.dtype(),
        )));
    }

    if !out.is_writeable() {
        return Err(NdarxError::ReadOnlyError);
    }

    if a.shape() != out.shape() {
        return Err(NdarxError::ValueError(format!(
            "output array shape {} does not match input shape {}\n  out: dtype {}\n  a: dtype {}\n  result dtype would be: {}",
            format_shape(out.shape()),
            format_shape(a.shape()),
            out.dtype(),
            a.dtype(),
            result_dtype,
        )));
    }

    if out.size() == 0 {
        return Ok(());
    }

    if !a.shares_storage(out) {
        return with_ordered_read_and_write(a, out, |a_buf, out_buf| {
            fill_unary_ufunc_into_locked(op, a, out, result_dtype, a_buf, out_buf)
        });
    }

    // Same-allocation views need a complete input snapshot: their shared,
    // non-reentrant lock cannot be borrowed for both reading and writing, and
    // the snapshot preserves NumPy-style alias semantics.
    let a_snapshot = a.try_snapshot_buffer()?;
    let mut out_buf = out.write_buffer()?;
    fill_unary_ufunc_into_locked(op, a, out, result_dtype, &a_snapshot, &mut out_buf)
}

/// Determine the result dtype for a unary op.
/// Negative promotes bool to int8 (matching NumPy). Abs preserves dtype.
/// Sqrt/exp/log promote bool/int to float64.
fn unary_result_dtype(op: UnaryOp, input: DType) -> DType {
    match op {
        UnaryOp::Negative => {
            if input.is_bool() {
                DType::Int8
            } else {
                input
            }
        }
        UnaryOp::Abs => input,
        UnaryOp::Square => input,
        UnaryOp::Sqrt
        | UnaryOp::Exp
        | UnaryOp::Log
        | UnaryOp::Sin
        | UnaryOp::Cos
        | UnaryOp::Tan
        | UnaryOp::Asin
        | UnaryOp::Acos
        | UnaryOp::Atan
        | UnaryOp::Sinh
        | UnaryOp::Cosh
        | UnaryOp::Tanh
        | UnaryOp::Asinh
        | UnaryOp::Acosh
        | UnaryOp::Atanh
        | UnaryOp::Exp2
        | UnaryOp::Log2
        | UnaryOp::Log10
        | UnaryOp::Log1p
        | UnaryOp::Expm1
        | UnaryOp::Floor
        | UnaryOp::Ceil
        | UnaryOp::Round
        | UnaryOp::Trunc
        | UnaryOp::Sign
        | UnaryOp::Reciprocal
        | UnaryOp::Cbrt => {
            if input.is_float() || input.is_complex() {
                input
            } else {
                DType::Float64
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Comparison ufunc implementation
// ---------------------------------------------------------------------------

fn apply_compare_op(op: CompareOp, a: f64, b: f64) -> bool {
    match op {
        CompareOp::Equal => a == b,
        CompareOp::NotEqual => a != b,
        CompareOp::Less => a < b,
        CompareOp::LessEqual => a <= b,
        CompareOp::Greater => a > b,
        CompareOp::GreaterEqual => a >= b,
    }
}

/// NumPy-style, asymmetric comparison. Keep subtraction and tolerance
/// arithmetic in the input precision. Exact equality includes signed zeros
/// and same-sign infinities. Never accept an infinite operand by tolerance.
fn scan_close(
    a: &NdArray,
    b: &NdArray,
    rtol: f64,
    atol: f64,
    equal_nan: bool,
    br: &crate::broadcast::BroadcastResult,
    mut emit: impl FnMut(bool) -> bool,
) -> NdarxResult<bool> {
    if a.dtype() != b.dtype()
        || !matches!(a.dtype(), DType::Float32 | DType::Float64)
        || !rtol.is_finite()
        || !atol.is_finite()
        || rtol < 0.
        || atol < 0.
    {
        return Err(NdarxError::ValueError(
            "expected matching float arrays and finite nonnegative tolerances".into(),
        ));
    }

    let n = checked_shape_size(&br.shape, "close comparison")?;
    if n == 0 {
        return Ok(true);
    }
    Ok(with_ordered_binary_reads(a, b, |left, right| {
        macro_rules! scan {
            ($ty:ty, $slice:ident, $dtype:expr) => {{
                let r = rtol as $ty;
                let t = atol as $ty;
                let close = |x: $ty, y: $ty| {
                    x == y
                        || (x.is_finite() && y.is_finite() && (x - y).abs() <= t + r * y.abs())
                        || (equal_nan && x.is_nan() && y.is_nan())
                };
                if a.is_c_contiguous() && b.is_c_contiguous() {
                    if let (Some(xs), Some(ys)) = (
                        $slice(left, a.offset(), a.size()),
                        $slice(right, b.offset(), b.size()),
                    ) {
                        if xs.len() == n && ys.len() == n {
                            return xs.iter().zip(ys).all(|(&x, &y)| emit(close(x, y)));
                        }
                        if xs.len() == 1 && ys.len() == n {
                            let x = xs[0];
                            return ys.iter().all(|&y| emit(close(x, y)));
                        }
                        if ys.len() == 1 && xs.len() == n {
                            let y = ys[0];
                            return xs.iter().all(|&x| emit(close(x, y)));
                        }
                    }
                }
                let mut indices = vec![0; br.shape.len()];
                for _ in 0..n {
                    let x = strided_offset(&indices, &br.strides_a, a.offset());
                    let y = strided_offset(&indices, &br.strides_b, b.offset());
                    if !emit(close(
                        read_element(left, x, $dtype) as $ty,
                        read_element(right, y, $dtype) as $ty,
                    )) {
                        return false;
                    }
                    increment_indices(&mut indices, &br.shape);
                }
                true
            }};
        }
        match a.dtype() {
            DType::Float32 => scan!(f32, try_as_f32, DType::Float32),
            _ => scan!(f64, try_as_f64, DType::Float64),
        }
    }))
}

pub fn allclose(
    a: &NdArray,
    b: &NdArray,
    rtol: f64,
    atol: f64,
    equal_nan: bool,
) -> NdarxResult<bool> {
    let br = broadcast_binary(a.shape(), a.strides_bytes(), b.shape(), b.strides_bytes())?;
    scan_close(a, b, rtol, atol, equal_nan, &br, |value| value)
}

pub fn isclose(
    a: &NdArray,
    b: &NdArray,
    rtol: f64,
    atol: f64,
    equal_nan: bool,
) -> NdarxResult<NdArray> {
    let br = broadcast_binary(a.shape(), a.strides_bytes(), b.shape(), b.strides_bytes())?;
    let n = checked_nbytes(&br.shape, DType::Bool.itemsize(), "isclose")?;
    let mut out = pool::try_take_buffer(n).map_err(|e| allocation_error("isclose", n, e))?;
    scan_close(a, b, rtol, atol, equal_nan, &br, |value| {
        out.push(u8::from(value));
        true
    })?;
    NdArray::try_from_contiguous_output(out, br.shape, DType::Bool)
}

/// Execute a comparison ufunc on two arrays. Returns a Bool-dtype array.
pub fn compare_ufunc(op: CompareOp, a: &NdArray, b: &NdArray) -> NdarxResult<NdArray> {
    let br = broadcast_binary(a.shape(), a.strides_bytes(), b.shape(), b.strides_bytes()).map_err(
        |e| match e {
            NdarxError::BroadcastError(sa, sb) => NdarxError::BroadcastErrorWithDtype {
                shape_a: sa,
                shape_b: sb,
                dtype_a: a.dtype(),
                dtype_b: b.dtype(),
                result_dtype: DType::Bool,
            },
            other => other,
        },
    )?;
    let out_shape = &br.shape;
    let out_size = checked_shape_size(out_shape, "comparison ufunc")?;
    let out_nbytes = checked_nbytes(out_shape, DType::Bool.itemsize(), "comparison ufunc")?;
    let mut out_buffer = pool::try_take_buffer(out_nbytes)
        .map_err(|error| allocation_error("comparison ufunc", out_nbytes, error))?;

    // isnan compares a floating array with itself. Only the identical
    // view qualifies: two slices of one owner can address different data.
    // Use one sequential read, falling back for unaligned or strided views.
    if matches!(op, CompareOp::NotEqual) && std::ptr::eq(a, b) && a.is_c_contiguous() {
        let bytes = a.read_buffer();
        let scanned = match a.dtype() {
            DType::Float32 => try_as_f32(&bytes, a.offset(), out_size).map(|xs| {
                out_buffer.extend(xs.iter().map(|x| u8::from(x.is_nan())));
            }),
            DType::Float64 => try_as_f64(&bytes, a.offset(), out_size).map(|xs| {
                out_buffer.extend(xs.iter().map(|x| u8::from(x.is_nan())));
            }),
            _ => None,
        };
        if scanned.is_some() {
            return NdArray::try_from_contiguous_output(out_buffer, br.shape, DType::Bool);
        }
    }

    // A column can retain an entire table. Borrow both owners in lock order,
    // including the case where the columns share the same allocation.
    with_ordered_binary_reads(a, b, |left, right| {
        if out_shape.len() == 1
            && a.dtype() == b.dtype()
            && matches!(a.dtype(), DType::Float32 | DType::Float64)
        {
            // Keep the element width constant and read a broadcast threshold
            // only once. Empty columns have no readable first element.
            if out_size == 0 {
                return;
            }
            let (mut x, mut y) = (a.offset(), b.offset());
            let (dx, dy) = (br.strides_a[0], br.strides_b[0]);
            macro_rules! compare_line {
                ($dtype:expr) => {{
                    if dy == 0 {
                        let rhs = read_element(right, y, $dtype);
                        for _ in 0..out_size {
                            let lhs = read_element(left, x, $dtype);
                            out_buffer.push(u8::from(apply_compare_op(op, lhs, rhs)));
                            x = x.wrapping_add_signed(dx);
                        }
                    } else {
                        for _ in 0..out_size {
                            let lhs = read_element(left, x, $dtype);
                            let rhs = read_element(right, y, $dtype);
                            out_buffer.push(u8::from(apply_compare_op(op, lhs, rhs)));
                            x = x.wrapping_add_signed(dx);
                            y = y.wrapping_add_signed(dy);
                        }
                    }
                }};
            }
            if a.dtype() == DType::Float32 {
                compare_line!(DType::Float32);
            } else {
                compare_line!(DType::Float64);
            }
        } else {
            let mut indices = vec![0usize; out_shape.len()];
            for _ in 0..out_size {
                let x = strided_offset(&indices, &br.strides_a, a.offset());
                let y = strided_offset(&indices, &br.strides_b, b.offset());
                let lhs = read_element(left, x, a.dtype());
                let rhs = read_element(right, y, b.dtype());
                out_buffer.push(u8::from(apply_compare_op(op, lhs, rhs)));
                increment_indices(&mut indices, out_shape);
            }
        }
    });

    Ok(NdArray::from_contiguous_output(
        out_buffer,
        out_shape.to_vec(),
        DType::Bool,
    ))
}

// ---------------------------------------------------------------------------
// where — ternary conditional selection (np.where)
// ---------------------------------------------------------------------------

/// Combine compact masks directly, without numeric conversion.
pub fn logical_mask(a: &NdArray, b: &NdArray, and: bool) -> NdarxResult<NdArray> {
    if a.dtype() != DType::Bool || b.dtype() != DType::Bool {
        return Err(NdarxError::TypeError("expected boolean masks".into()));
    }
    let br = broadcast_binary(a.shape(), a.strides_bytes(), b.shape(), b.strides_bytes())?;
    let n = checked_nbytes(&br.shape, 1, "logical mask")?;
    let mut out = pool::try_take_buffer(n).map_err(|e| allocation_error("logical mask", n, e))?;
    with_ordered_binary_reads(a, b, |left, right| {
        let combine = |x: u8, y: u8| if and { x & y } else { x | y };
        if a.shape() == b.shape() && a.is_c_contiguous() && b.is_c_contiguous() && n != 0 {
            let l = &left[a.offset()..a.offset() + n];
            let r = &right[b.offset()..b.offset() + n];
            out.extend(l.iter().zip(r).map(|(&x, &y)| combine(x, y)));
        } else {
            let mut idx = vec![0usize; br.shape.len()];
            for _ in 0..n {
                let i = strided_offset(&idx, &br.strides_a, a.offset());
                let j = strided_offset(&idx, &br.strides_b, b.offset());
                out.push(combine(left[i], right[j]));
                increment_indices(&mut idx, &br.shape);
            }
        }
    });
    NdArray::try_from_contiguous_output(out, br.shape, DType::Bool)
}

// Stream logical values straight into one owned result. Dense frames use
// contiguous chunks even when the underlying byte allocation is unaligned.
fn map_float_bytes<const N: usize>(
    a: &NdArray,
    dtype: DType,
    map: impl Fn(f64) -> [u8; N],
) -> NdarxResult<NdArray> {
    let len = checked_nbytes(a.shape(), N, "nonfinite")?;
    let mut out = pool::try_take_buffer(len).map_err(|e| allocation_error("nonfinite", len, e))?;
    let bytes = a.read_buffer();
    let offset = a.offset();
    match a.dtype() {
        DType::Float32 | DType::Float64 if a.size() == 0 => {}
        DType::Float32 if a.is_c_contiguous() => {
            for &word in bytes[offset..offset + a.size() * 4].as_chunks::<4>().0 {
                out.extend_from_slice(&map(f32::from_ne_bytes(word) as f64));
            }
        }
        DType::Float64 if a.is_c_contiguous() => {
            for &word in bytes[offset..offset + a.size() * 8].as_chunks::<8>().0 {
                out.extend_from_slice(&map(f64::from_ne_bytes(word)));
            }
        }
        DType::Float32 | DType::Float64 => {
            for i in 0..a.size() {
                let at = crate::accumulation::logical_offset(a, i);
                out.extend_from_slice(&map(read_element(&bytes, at, a.dtype())));
            }
        }
        _ => return Err(NdarxError::TypeError("expected floating input".into())),
    }
    NdArray::try_from_contiguous_output(out, a.shape().to_vec(), dtype)
}

/// Zero selects either infinity. A signed selector matches only its own sign.
pub fn infinity_mask(a: &NdArray, sign: i32) -> NdarxResult<NdArray> {
    match sign {
        0 => map_float_bytes(a, DType::Bool, |x| [u8::from(x.is_infinite())]),
        1 => map_float_bytes(a, DType::Bool, |x| [u8::from(x == f64::INFINITY)]),
        -1 => map_float_bytes(a, DType::Bool, |x| [u8::from(x == f64::NEG_INFINITY)]),
        _ => Err(NdarxError::ValueError("invalid infinity selector".into())),
    }
}

pub fn nan_to_num(a: &NdArray, nan: f64, pos: f64, neg: f64) -> NdarxResult<NdArray> {
    let replace = |x: f64| {
        if x.is_finite() {
            x
        } else if x.is_nan() {
            nan
        } else if x.is_sign_positive() {
            pos
        } else {
            neg
        }
    };
    match a.dtype() {
        DType::Float32 => map_float_bytes(a, DType::Float32, |x| (replace(x) as f32).to_ne_bytes()),
        DType::Float64 => map_float_bytes(a, DType::Float64, |x| replace(x).to_ne_bytes()),
        _ => Err(NdarxError::TypeError("expected floating input".into())),
    }
}

/// Test finiteness or negate a boolean mask without materializing a view.
pub fn unary_mask(a: &NdArray, invert: bool) -> NdarxResult<NdArray> {
    if !(if invert {
        a.dtype() == DType::Bool
    } else {
        matches!(a.dtype(), DType::Float32 | DType::Float64)
    }) {
        return Err(NdarxError::TypeError("invalid mask operand".into()));
    }
    let count = a.size();
    let mut out = pool::try_take_buffer(count).map_err(|e| allocation_error("mask", count, e))?;
    let bytes = a.read_buffer();
    let step = if a.shape().len() == 1 {
        Some(a.strides_bytes()[0])
    } else if a.is_c_contiguous() {
        Some(a.dtype().itemsize() as isize)
    } else {
        None
    };
    for i in 0..count {
        let at = match step {
            Some(dx) => a.offset().wrapping_add_signed(dx.wrapping_mul(i as isize)),
            None => crate::accumulation::logical_offset(a, i),
        };
        out.push(u8::from(if invert {
            bytes[at] == 0
        } else {
            read_element(&bytes, at, a.dtype()).is_finite()
        }));
    }
    NdArray::try_from_contiguous_output(out, a.shape().to_vec(), DType::Bool)
}

// Lock each distinct owner once in storage order, including aliased views.
fn selection_reads<R>(
    c: &NdArray,
    x: &NdArray,
    y: &NdArray,
    f: impl FnOnce(&[u8], &[u8], &[u8]) -> R,
) -> R {
    if c.shares_storage(x) {
        return with_ordered_binary_reads(x, y, |a, b| f(a, a, b));
    }
    if c.shares_storage(y) {
        return with_ordered_binary_reads(x, y, |a, b| f(b, a, b));
    }
    if x.shares_storage(y) {
        return with_ordered_binary_reads(c, x, |a, b| f(a, b, b));
    }
    if c.storage_id() < x.storage_id() && c.storage_id() < y.storage_id() {
        let mask = c.read_buffer();
        with_ordered_binary_reads(x, y, |a, b| f(&mask, a, b))
    } else if x.storage_id() < y.storage_id() {
        let left = x.read_buffer();
        with_ordered_binary_reads(c, y, |a, b| f(a, &left, b))
    } else {
        let right = y.read_buffer();
        with_ordered_binary_reads(c, x, |a, b| f(a, b, &right))
    }
}

/// Ternary conditional: for each element, select from `x` where `condition` is
/// true, else from `y`. All three arrays are broadcast together.
///
/// `condition` must be Bool dtype.
/// Result dtype is `promote(x.dtype(), y.dtype())`.
pub fn where_ternary(condition: &NdArray, x: &NdArray, y: &NdArray) -> NdarxResult<NdArray> {
    if condition.dtype() != DType::Bool {
        return Err(crate::error::NdarxError::TypeError(format!(
            "where: condition must have dtype bool, got {} with shape {}",
            condition.dtype(),
            format_shape(condition.shape())
        )));
    }

    let result_dtype = promote(x.dtype(), y.dtype());
    let out_shape =
        broadcast_shapes_multi(&[condition.shape(), x.shape(), y.shape()]).map_err(|e| match e {
            NdarxError::BroadcastError(_, _) => NdarxError::ValueError(format!(
                "operands could not be broadcast together with shapes {} {} {}\n  condition: shape {}, dtype {}\n  x: shape {}, dtype {}\n  y: shape {}, dtype {}\n  result dtype would be: {}",
                format_shape(condition.shape()),
                format_shape(x.shape()),
                format_shape(y.shape()),
                format_shape(condition.shape()),
                condition.dtype(),
                format_shape(x.shape()),
                x.dtype(),
                format_shape(y.shape()),
                y.dtype(),
                result_dtype,
            )),
            other => other,
        })?;
    let out_size = checked_shape_size(&out_shape, "where")?;

    let cond_strides = broadcast_strides(condition.shape(), condition.strides_bytes(), &out_shape);
    let x_strides = broadcast_strides(x.shape(), x.strides_bytes(), &out_shape);
    let y_strides = broadcast_strides(y.shape(), y.strides_bytes(), &out_shape);

    let out_nbytes = checked_nbytes(&out_shape, result_dtype.itemsize(), "where")?;
    let mut out_buffer = pool::try_take_buffer(out_nbytes)
        .map_err(|error| allocation_error("where", out_nbytes, error))?;

    selection_reads(condition, x, y, |c_buf, x_buf, y_buf| {
        let c_off = condition.offset();
        let x_off = x.offset();
        let y_off = y.offset();
        let x_dtype = x.dtype();
        let y_dtype = y.dtype();

        if out_shape.len() == 1
            && x_dtype == y_dtype
            && matches!(x_dtype, DType::Float32 | DType::Float64)
        {
            let mut select = |width| {
                let (mut c, mut l, mut r) = (c_off, x_off, y_off);
                for _ in 0..out_size {
                    let (data, index) = if c_buf[c] != 0 {
                        (x_buf, l)
                    } else {
                        (y_buf, r)
                    };
                    out_buffer.extend_from_slice(&data[index..index + width]);
                    c = c.wrapping_add_signed(cond_strides[0]);
                    l = l.wrapping_add_signed(x_strides[0]);
                    r = r.wrapping_add_signed(y_strides[0]);
                }
            };
            if x_dtype == DType::Float32 {
                select(4)
            } else {
                select(8)
            }
        } else if out_shape.is_empty() {
            // 0-d
            let cv = read_element(c_buf, c_off, DType::Bool);
            let val = if cv != 0.0 {
                read_element(x_buf, x_off, x_dtype)
            } else {
                read_element(y_buf, y_off, y_dtype)
            };
            encode_element(val, result_dtype, &mut out_buffer);
        } else {
            let ndim = out_shape.len();
            let mut indices = vec![0usize; ndim];
            for _ in 0..out_size {
                let off_c = strided_offset(&indices, &cond_strides, c_off);
                let cv = read_element(c_buf, off_c, DType::Bool);
                let val = if cv != 0.0 {
                    let off_x = strided_offset(&indices, &x_strides, x_off);
                    read_element(x_buf, off_x, x_dtype)
                } else {
                    let off_y = strided_offset(&indices, &y_strides, y_off);
                    read_element(y_buf, off_y, y_dtype)
                };
                encode_element(val, result_dtype, &mut out_buffer);
                increment_indices(&mut indices, &out_shape);
            }
        }
    });
    Ok(NdArray::from_contiguous_output(
        out_buffer,
        out_shape,
        result_dtype,
    ))
}

// ---------------------------------------------------------------------------
// Clip
// ---------------------------------------------------------------------------

/// Clamp every element of `a` to the range `[a_min, a_max]`.
///
/// If `a_min` is `None`, no lower bound is applied.
/// If `a_max` is `None`, no upper bound is applied.
/// Result dtype matches `a`.
pub fn clip(a: &NdArray, a_min: Option<f64>, a_max: Option<f64>) -> NdarxResult<NdArray> {
    if a_min.is_none() && a_max.is_none() {
        return Err(crate::error::NdarxError::ValueError(
            "clip: at least one of a_min or a_max must be provided".to_string(),
        ));
    }

    let result_dtype = a.dtype();
    let shape = a.shape();
    let size = a.size();
    let out_nbytes = checked_nbytes(shape, result_dtype.itemsize(), "clip")?;
    let mut out_buffer = pool::try_take_buffer(out_nbytes)
        .map_err(|error| allocation_error("clip", out_nbytes, error))?;

    let a_buf = a.read_buffer();
    let a_offset = a.offset();
    let a_dtype = a.dtype();
    let a_strides = a.strides_bytes();

    // Strict comparisons preserve signed zero and input NaNs. Apply the
    // upper bound last, including when the supplied bounds are reversed.
    let bounded = |mut v: f64| {
        if let Some(lo) = a_min {
            if v < lo {
                v = lo;
            }
        }
        if let Some(hi) = a_max {
            if v > hi {
                v = hi;
            }
        }
        v
    };
    if a_dtype == DType::Float32 && a.is_c_contiguous() {
        // Visit the joined batch in storage order without rebuilding coordinates.
        // Keep the same comparisons and final rounding as the strided kernel.
        let bytes = &a_buf[a_offset..a_offset + out_nbytes];
        for &word in bytes.as_chunks::<4>().0 {
            let value = f32::from_ne_bytes(word);
            out_buffer.extend_from_slice(&(bounded(value as f64) as f32).to_ne_bytes());
        }
    } else if a_dtype == DType::Float64 && (shape.len() == 1 || a.is_c_contiguous()) {
        let stride = if shape.len() == 1 { a_strides[0] } else { 8 };
        let mut offset = a_offset;
        for _ in 0..size {
            let value = read_element(&a_buf, offset, DType::Float64);
            out_buffer.extend_from_slice(&bounded(value).to_ne_bytes());
            offset = offset.wrapping_add_signed(stride);
        }
    } else {
        let ndim = shape.len();
        let mut indices = vec![0usize; ndim];
        for _ in 0..size {
            let off = strided_offset(&indices, a_strides, a_offset);
            let v = read_element(&a_buf, off, a_dtype);
            encode_element(bounded(v), result_dtype, &mut out_buffer);
            increment_indices(&mut indices, shape);
        }
    }

    Ok(NdArray::from_contiguous_output(
        out_buffer,
        shape.to_vec(),
        result_dtype,
    ))
}

// ---------------------------------------------------------------------------
// P0-A: In-place binary ufuncs (a += b pattern)
// ---------------------------------------------------------------------------

fn copy_array_bytes_locked(
    src: &NdArray,
    dst: &NdArray,
    src_buffer: &[u8],
    dst_buffer: &mut [u8],
    context: &str,
) -> NdarxResult<()> {
    let shape = src.shape();
    let size = src.size();
    let itemsize = src.dtype().itemsize();
    let src_offset = src.offset();
    let src_strides = src.strides_bytes();
    let dst_offset = dst.offset();
    let dst_strides = dst.strides_bytes();

    let mut copy_at = |source: usize, destination: usize| -> NdarxResult<()> {
        let source_end = source.checked_add(itemsize).ok_or_else(|| {
            NdarxError::InternalError(format!("{context}: source byte offset overflow"))
        })?;
        let destination_end = destination.checked_add(itemsize).ok_or_else(|| {
            NdarxError::InternalError(format!("{context}: destination byte offset overflow"))
        })?;
        let source_bytes = src_buffer.get(source..source_end).ok_or_else(|| {
            NdarxError::InternalError(format!("{context}: source byte range out of bounds"))
        })?;
        let destination_bytes = dst_buffer
            .get_mut(destination..destination_end)
            .ok_or_else(|| {
                NdarxError::InternalError(format!(
                    "{context}: destination byte range out of bounds"
                ))
            })?;
        destination_bytes.copy_from_slice(source_bytes);
        Ok(())
    };

    if shape.is_empty() {
        copy_at(src_offset, dst_offset)?;
    } else {
        let mut indices = vec![0usize; shape.len()];
        for _ in 0..size {
            let source = strided_offset(&indices, src_strides, src_offset);
            let destination = strided_offset(&indices, dst_strides, dst_offset);
            copy_at(source, destination)?;
            increment_indices(&mut indices, shape);
        }
    }
    Ok(())
}

/// Copy a freshly computed result into a distinct destination allocation.
///
/// Exact integer `out=` and in-place paths calculate into a private array
/// first so errors cannot expose a partial mutation. The distinct-storage
/// invariant lets this final copy hold scoped guards instead of cloning the
/// result's complete backing allocation.
fn copy_fresh_array_bytes(src: &NdArray, dst: &NdArray, context: &str) -> NdarxResult<()> {
    if src.shape() != dst.shape() || src.dtype() != dst.dtype() {
        return Err(NdarxError::InternalError(format!(
            "{context}: source and destination metadata differ"
        )));
    }
    if !dst.is_writeable() {
        return Err(NdarxError::ReadOnlyError);
    }
    if src.shares_storage(dst) {
        return Err(NdarxError::InternalError(format!(
            "{context}: fresh result unexpectedly shares destination storage"
        )));
    }

    if dst.size() == 0 {
        return Ok(());
    }

    if src.storage_id() < dst.storage_id() {
        let src_buffer = src.read_buffer();
        let mut dst_buffer = dst.write_buffer()?;
        copy_array_bytes_locked(src, dst, &src_buffer, &mut dst_buffer, context)
    } else {
        let mut dst_buffer = dst.write_buffer()?;
        let src_buffer = src.read_buffer();
        copy_array_bytes_locked(src, dst, &src_buffer, &mut dst_buffer, context)
    }
}

/// A dense row can be updated one element at a time when no other row
/// reads those bytes. Check actual strides, including stepped/reversed
/// rows, rather than assuming a writable view has no internal overlap.
fn try_inplace_normalization_row(
    op: BinaryOp,
    a: &NdArray,
    b: &NdArray,
) -> Option<NdarxResult<()>> {
    let &[rows, cols] = a.shape() else {
        return None;
    };
    if !matches!(op, BinaryOp::Subtract | BinaryOp::Divide)
        || !matches!(a.dtype(), DType::Float32 | DType::Float64)
        || b.dtype() != a.dtype()
        || b.shape() != [cols]
        || a.shares_storage(b)
    {
        return None;
    }
    let width = a.dtype().itemsize();
    let row_bytes = cols.checked_mul(width)?;
    if a.strides_bytes()[1] != width as isize
        || a.strides_bytes()[0].unsigned_abs() < row_bytes
        || b.strides_bytes()[0] != width as isize
    {
        return None;
    }

    // Distinct logical owners can still be copy-on-write siblings. The
    // ordered write guard detaches before any store, including on a view.
    Some(with_ordered_read_and_write(b, a, |input, output| {
        let rhs = &input[b.offset()..b.offset() + row_bytes];
        for row in 0..rows {
            let start = strided_offset(&[row, 0], a.strides_bytes(), a.offset());
            let dst = &mut output[start..start + row_bytes];
            for (x, y) in dst.chunks_exact_mut(width).zip(rhs.chunks_exact(width)) {
                // Raw views may have unaligned byte offsets.
                if width == 8 {
                    let value = apply_binary_op_f64_fast(
                        op,
                        bytemuck::pod_read_unaligned(x),
                        bytemuck::pod_read_unaligned(y),
                    );
                    x.copy_from_slice(&value.to_ne_bytes());
                } else {
                    let value = apply_binary_op_f32_fast(
                        op,
                        bytemuck::pod_read_unaligned(x),
                        bytemuck::pod_read_unaligned(y),
                    );
                    x.copy_from_slice(&value.to_ne_bytes());
                }
            }
        }
        Ok(())
    }))
}

/// Execute a binary ufunc in-place: `a = a op b`.
///
/// Requirements:
/// - The result dtype must match `a`'s dtype (no dtype promotion that changes `a`).
/// - `b` must be broadcastable to `a`'s shape (but not the other way around).
/// - `a` must be writeable.
///
/// If `a` and `b` share memory, the operation still reads the complete input
/// before mutation: exact integers compute a fresh result, while other dtypes
/// snapshot both inputs before locking `a`.
pub fn binary_ufunc_inplace(op: BinaryOp, a: &NdArray, b: &NdArray) -> NdarxResult<()> {
    let promoted = promote(a.dtype(), b.dtype());
    let result_dtype =
        if matches!(op, BinaryOp::Divide) && (promoted.is_integer() || promoted.is_bool()) {
            DType::Float64
        } else {
            promoted
        };

    if result_dtype != a.dtype() {
        return Err(NdarxError::TypeError(format!(
            "in-place operation would change dtype from {} to {}\n  lhs shape: {}\n  rhs shape: {}, dtype {}",
            a.dtype(),
            result_dtype,
            format_shape(a.shape()),
            format_shape(b.shape()),
            b.dtype(),
        )));
    }

    if !a.is_writeable() {
        return Err(NdarxError::ReadOnlyError);
    }

    // Broadcast b to a's shape. Verify the result shape equals a's shape.
    let br = broadcast_binary(a.shape(), a.strides_bytes(), b.shape(), b.strides_bytes()).map_err(
        |e| match e {
            NdarxError::BroadcastError(sa, sb) => NdarxError::BroadcastErrorWithDtype {
                shape_a: sa,
                shape_b: sb,
                dtype_a: a.dtype(),
                dtype_b: b.dtype(),
                result_dtype,
            },
            other => other,
        },
    )?;
    if br.shape != a.shape() {
        return Err(NdarxError::ValueError(format!(
            "non-broadcastable output operand with shape {} does not match broadcast shape {}\n  out: dtype {}\n  rhs: shape {}, dtype {}\n  result dtype would be: {}",
            format_shape(a.shape()),
            format_shape(&br.shape),
            a.dtype(),
            format_shape(b.shape()),
            b.dtype(),
            result_dtype,
        )));
    }

    if a.size() == 0 {
        return Ok(());
    }

    if result_dtype.is_integer() {
        let result = binary_ufunc(op, a, b)?;
        return copy_fresh_array_bytes(&result, a, "in-place integer ufunc");
    }

    if let Some(result) = try_inplace_normalization_row(op, a, b) {
        return result;
    }

    let a_buf_copy = a.try_snapshot_buffer()?;
    let b_buf_copy = b.try_snapshot_buffer()?;
    let b_buf: &[u8] = &b_buf_copy;

    let a_offset = a.offset();
    let a_dtype = a.dtype();
    let b_offset = b.offset();
    let b_dtype = b.dtype();
    let out_shape = br.shape.clone();

    let out_size = checked_shape_size(&out_shape, "in-place binary ufunc")?;

    // Acquire guarded mutable access only after both inputs were snapshotted.
    // Correctness comes from SharedBuffer's mutex and the writeable check, not
    // from any assumption that the caller or runtime is single-threaded.
    let mut a_buf_ptr = a.write_buffer()?;

    let itemsize = a_dtype.itemsize();
    let mut encoded = Vec::with_capacity(itemsize);

    if out_shape.is_empty() {
        // 0-d: single element
        let va = read_element(&a_buf_copy, a_offset, a_dtype);
        let vb = read_element(b_buf, b_offset, b_dtype);
        let result = apply_binary_op(op, va, vb);
        encode_element(result, a_dtype, &mut encoded);
        a_buf_ptr[a_offset..a_offset + itemsize].copy_from_slice(&encoded);
    } else {
        let ndim = out_shape.len();
        let mut indices = vec![0usize; ndim];

        for _ in 0..out_size {
            let off_a = strided_offset(&indices, &br.strides_a, a_offset);
            let off_b = strided_offset(&indices, &br.strides_b, b_offset);
            let va = read_element(&a_buf_copy, off_a, a_dtype);
            let vb = read_element(b_buf, off_b, b_dtype);
            let result = apply_binary_op(op, va, vb);
            encoded.clear();
            encode_element(result, a_dtype, &mut encoded);
            a_buf_ptr[off_a..off_a + itemsize].copy_from_slice(&encoded);
            increment_indices(&mut indices, &out_shape);
        }
    }

    Ok(())
}

/// Execute a binary ufunc with a scalar, in-place: `a = a op scalar`.
pub fn binary_ufunc_scalar_inplace(op: BinaryOp, a: &NdArray, scalar: f64) -> NdarxResult<()> {
    use crate::dtype::promote_scalar_number;
    let scalar_is_integer_like = is_safe_integer_scalar(scalar);
    let promoted = promote_scalar_number(a.dtype(), scalar_is_integer_like);
    let result_dtype =
        if matches!(op, BinaryOp::Divide) && (promoted.is_integer() || promoted.is_bool()) {
            DType::Float64
        } else {
            promoted
        };

    if result_dtype != a.dtype() {
        return Err(NdarxError::TypeError(format!(
            "in-place operation would change dtype from {} to {}",
            a.dtype(),
            result_dtype
        )));
    }

    if !a.is_writeable() {
        return Err(NdarxError::ReadOnlyError);
    }

    if a.size() == 0 {
        return Ok(());
    }

    if result_dtype.is_integer() {
        let result = binary_ufunc_scalar(op, a, scalar)?;
        return copy_fresh_array_bytes(&result, a, "in-place integer scalar ufunc");
    }

    let a_offset = a.offset();
    let a_dtype = a.dtype();
    let shape = a.shape().to_vec();
    let a_strides = a.strides_bytes().to_vec();
    let size = a.size();

    let a_snapshot = a.try_snapshot_buffer()?;
    let mut a_buf = a.write_buffer()?;

    let itemsize = a_dtype.itemsize();
    let mut encoded = Vec::with_capacity(itemsize);

    if shape.is_empty() {
        // 0-d
        let va = read_element(&a_snapshot, a_offset, a_dtype);
        let result = apply_binary_op(op, va, scalar);
        encode_element(result, a_dtype, &mut encoded);
        a_buf[a_offset..a_offset + itemsize].copy_from_slice(&encoded);
    } else {
        let ndim = shape.len();
        let mut indices = vec![0usize; ndim];

        for _ in 0..size {
            let off = strided_offset(&indices, &a_strides, a_offset);
            let va = read_element(&a_snapshot, off, a_dtype);
            let result = apply_binary_op(op, va, scalar);
            encoded.clear();
            encode_element(result, a_dtype, &mut encoded);
            a_buf[off..off + itemsize].copy_from_slice(&encoded);
            increment_indices(&mut indices, &shape);
        }
    }

    Ok(())
}

/// Borrowed metadata for an output kernel, backed by either the input arrays
/// themselves or an owned broadcast result when the input shapes differ.
struct BinaryBroadcastView<'a> {
    shape: &'a [usize],
    strides_a: &'a [isize],
    strides_b: &'a [isize],
}

fn fill_binary_ufunc_into_locked(
    op: BinaryOp,
    a: &NdArray,
    b: &NdArray,
    out: &NdArray,
    br: &BinaryBroadcastView<'_>,
    result_dtype: DType,
    a_buf: &[u8],
    b_buf: &[u8],
    out_buf: &mut [u8],
) -> NdarxResult<()> {
    // Same-shape contiguous arrays use typed kernels. The caller has already
    // established a safe guard/snapshot arrangement for all three buffers.
    if a.shape() == b.shape()
        && a.shape() == out.shape()
        && a.is_c_contiguous()
        && b.is_c_contiguous()
        && out.is_c_contiguous()
        && a.dtype() == result_dtype
        && b.dtype() == result_dtype
    {
        let size = out.size();
        if size > 0 {
            let a_off = a.offset();
            let b_off = b.offset();
            let o_off = out.offset();
            match result_dtype {
                DType::Float64 => {
                    if let (Some(a_s), Some(b_s)) = (
                        try_as_f64(a_buf, a_off, size),
                        try_as_f64(b_buf, b_off, size),
                    ) {
                        let end = o_off + size * std::mem::size_of::<f64>();
                        if end <= out_buf.len() {
                            if let Ok(out_s) =
                                bytemuck::try_cast_slice_mut::<u8, f64>(&mut out_buf[o_off..end])
                            {
                                #[cfg(feature = "parallel")]
                                {
                                    let parallel_min = if matches!(op, BinaryOp::Power) {
                                        PARALLEL_UFUNC_MIN_ELEMS_HEAVY
                                    } else {
                                        PARALLEL_BINARY_UFUNC_MIN_ELEMS_CHEAP
                                    };
                                    if size >= parallel_min && rayon::current_num_threads() > 1 {
                                        use rayon::prelude::*;
                                        out_s
                                            .par_chunks_mut(PARALLEL_UFUNC_CHUNK_ELEMS)
                                            .zip(a_s.par_chunks(PARALLEL_UFUNC_CHUNK_ELEMS))
                                            .zip(b_s.par_chunks(PARALLEL_UFUNC_CHUNK_ELEMS))
                                            .for_each(|((dst, lhs), rhs)| match op {
                                                BinaryOp::Add => binary_f64_add_into(lhs, rhs, dst),
                                                BinaryOp::Subtract => {
                                                    binary_f64_subtract_into(lhs, rhs, dst)
                                                }
                                                BinaryOp::Multiply => {
                                                    binary_f64_multiply_into(lhs, rhs, dst)
                                                }
                                                BinaryOp::Divide => {
                                                    binary_f64_divide_into(lhs, rhs, dst)
                                                }
                                                BinaryOp::Power => {
                                                    for i in 0..dst.len() {
                                                        dst[i] = lhs[i].powf(rhs[i]);
                                                    }
                                                }
                                            });
                                        return Ok(());
                                    }
                                }
                                match op {
                                    BinaryOp::Add => binary_f64_add_into(a_s, b_s, out_s),
                                    BinaryOp::Subtract => binary_f64_subtract_into(a_s, b_s, out_s),
                                    BinaryOp::Multiply => binary_f64_multiply_into(a_s, b_s, out_s),
                                    BinaryOp::Divide => binary_f64_divide_into(a_s, b_s, out_s),
                                    BinaryOp::Power => {
                                        for i in 0..size {
                                            out_s[i] = a_s[i].powf(b_s[i]);
                                        }
                                    }
                                }
                                return Ok(());
                            }
                        }
                    }
                }
                DType::Float32 => {
                    if let (Some(a_s), Some(b_s)) = (
                        try_as_f32(a_buf, a_off, size),
                        try_as_f32(b_buf, b_off, size),
                    ) {
                        let end = o_off + size * std::mem::size_of::<f32>();
                        if end <= out_buf.len() {
                            if let Ok(out_s) =
                                bytemuck::try_cast_slice_mut::<u8, f32>(&mut out_buf[o_off..end])
                            {
                                for i in 0..size {
                                    out_s[i] = apply_binary_op_f32_fast(op, a_s[i], b_s[i]);
                                }
                                return Ok(());
                            }
                        }
                    }
                }
                _ => {}
            }
        }
    }

    let a_offset = a.offset();
    let b_offset = b.offset();
    let a_dtype = a.dtype();
    let b_dtype = b.dtype();
    let out_offset = out.offset();
    let out_strides = out.strides_bytes();
    let out_shape = br.shape;
    let out_size = checked_shape_size(out_shape, "binary ufunc output")?;
    let itemsize = result_dtype.itemsize();
    let mut encoded = Vec::with_capacity(itemsize);

    if out_shape.is_empty() {
        let va = read_element(a_buf, a_offset, a_dtype);
        let vb = read_element(b_buf, b_offset, b_dtype);
        encode_element(apply_binary_op(op, va, vb), result_dtype, &mut encoded);
        out_buf[out_offset..out_offset + itemsize].copy_from_slice(&encoded);
    } else {
        let mut indices = vec![0usize; out_shape.len()];
        for _ in 0..out_size {
            let off_a = strided_offset(&indices, br.strides_a, a_offset);
            let off_b = strided_offset(&indices, br.strides_b, b_offset);
            let off_out = strided_offset(&indices, out_strides, out_offset);
            let va = read_element(a_buf, off_a, a_dtype);
            let vb = read_element(b_buf, off_b, b_dtype);
            encoded.clear();
            encode_element(apply_binary_op(op, va, vb), result_dtype, &mut encoded);
            out_buf[off_out..off_out + itemsize].copy_from_slice(&encoded);
            increment_indices(&mut indices, out_shape);
        }
    }

    Ok(())
}

/// Execute a binary ufunc writing into a pre-allocated output array.
///
/// The `out` array must have the correct shape and a compatible dtype.
/// The result dtype is determined by dtype promotion of `a` and `b`.
pub fn binary_ufunc_into(op: BinaryOp, a: &NdArray, b: &NdArray, out: &NdArray) -> NdarxResult<()> {
    let promoted = promote(a.dtype(), b.dtype());
    let result_dtype =
        if matches!(op, BinaryOp::Divide) && (promoted.is_integer() || promoted.is_bool()) {
            DType::Float64
        } else {
            promoted
        };

    if result_dtype != out.dtype() {
        return Err(NdarxError::TypeError(format!(
            "output array dtype {} does not match computed result dtype {}\n  out shape: {}\n  a: shape {}, dtype {}\n  b: shape {}, dtype {}",
            out.dtype(),
            result_dtype,
            format_shape(out.shape()),
            format_shape(a.shape()),
            a.dtype(),
            format_shape(b.shape()),
            b.dtype(),
        )));
    }

    if !out.is_writeable() {
        return Err(NdarxError::ReadOnlyError);
    }

    // Equal shapes need no adjusted strides. Preserve the broadcast shape
    // validation while borrowing existing metadata instead of allocating three
    // temporary vectors for every preallocated call, including strided views.
    let owned_broadcast = if a.shape() == b.shape() {
        checked_shape_size(a.shape(), "broadcast")?;
        None
    } else {
        Some(
            broadcast_binary(a.shape(), a.strides_bytes(), b.shape(), b.strides_bytes()).map_err(
                |e| match e {
                    NdarxError::BroadcastError(sa, sb) => NdarxError::BroadcastErrorWithDtype {
                        shape_a: sa,
                        shape_b: sb,
                        dtype_a: a.dtype(),
                        dtype_b: b.dtype(),
                        result_dtype,
                    },
                    other => other,
                },
            )?,
        )
    };
    let br = match &owned_broadcast {
        Some(owned) => BinaryBroadcastView {
            shape: &owned.shape,
            strides_a: &owned.strides_a,
            strides_b: &owned.strides_b,
        },
        None => BinaryBroadcastView {
            shape: a.shape(),
            strides_a: a.strides_bytes(),
            strides_b: b.strides_bytes(),
        },
    };
    if br.shape != out.shape() {
        return Err(NdarxError::ValueError(format!(
            "output array shape {} does not match broadcast result shape {}\n  out: dtype {}\n  a: shape {}, dtype {}\n  b: shape {}, dtype {}\n  result dtype would be: {}",
            format_shape(out.shape()),
            format_shape(br.shape),
            out.dtype(),
            format_shape(a.shape()),
            a.dtype(),
            format_shape(b.shape()),
            b.dtype(),
            result_dtype,
        )));
    }

    if out.size() == 0 {
        return Ok(());
    }

    if result_dtype.is_integer() {
        let result = binary_ufunc(op, a, b)?;
        return copy_fresh_array_bytes(&result, out, "integer ufunc out");
    }

    let a_shares_out = a.shares_storage(out);
    let b_shares_out = b.shares_storage(out);

    if !a_shares_out && !b_shares_out {
        return with_ordered_binary_reads_and_write(a, b, out, |a_buf, b_buf, out_buf| {
            fill_binary_ufunc_into_locked(op, a, b, out, &br, result_dtype, a_buf, b_buf, out_buf)
        });
    }

    // Exact in-place multiplication (including FFT gains) reads each left
    // element only once. Borrow it exclusively through the output guard.
    // Shifted, broadcast or shared right operands still require snapshots.
    if matches!(op, BinaryOp::Multiply)
        && std::ptr::eq(a, out)
        && !b_shares_out
        && a.dtype() == DType::Float64
        && b.dtype() == DType::Float64
        && a.shape() == b.shape()
        && a.is_c_contiguous()
        && b.is_c_contiguous()
        && with_ordered_read_and_write(b, out, |input, dst| {
            let Some(weights) = try_as_f64(input, b.offset(), b.size()) else {
                return Ok(false);
            };
            let Some(bytes) = dst
                .get_mut(out.offset()..)
                .and_then(|d| d.get_mut(..weights.len() * 8))
            else {
                return Ok(false);
            };
            let Ok(values) = bytemuck::try_cast_slice_mut::<u8, f64>(bytes) else {
                return Ok(false);
            };
            for (value, weight) in values.iter_mut().zip(weights) {
                *value *= weight;
            }
            Ok(true)
        })?
    {
        return Ok(());
    }

    // An overlapping source must be captured before mutation to preserve
    // NumPy-style out semantics. Disjoint views of the same allocation are
    // also captured because SharedBuffer deliberately has one mutex for the
    // complete allocation; borrowing it simultaneously for read and write
    // would violate both the lock and Rust aliasing boundaries.
    debug_assert!(
        !out.may_share_memory(a) || a_shares_out,
        "overlap requires shared storage"
    );
    debug_assert!(
        !out.may_share_memory(b) || b_shares_out,
        "overlap requires shared storage"
    );

    if a_shares_out && b_shares_out {
        let input_snapshot = out.try_snapshot_buffer()?;
        let mut out_buf = out.write_buffer()?;
        return fill_binary_ufunc_into_locked(
            op,
            a,
            b,
            out,
            &br,
            result_dtype,
            &input_snapshot,
            &input_snapshot,
            &mut out_buf,
        );
    }

    if a_shares_out {
        let a_snapshot = a.try_snapshot_buffer()?;
        return with_ordered_read_and_write(b, out, |b_buf, out_buf| {
            fill_binary_ufunc_into_locked(
                op,
                a,
                b,
                out,
                &br,
                result_dtype,
                &a_snapshot,
                b_buf,
                out_buf,
            )
        });
    }

    let b_snapshot = b.try_snapshot_buffer()?;
    with_ordered_read_and_write(a, out, |a_buf, out_buf| {
        fill_binary_ufunc_into_locked(
            op,
            a,
            b,
            out,
            &br,
            result_dtype,
            a_buf,
            &b_snapshot,
            out_buf,
        )
    })
}

/// FMA on contiguous f64 slices with parallel dispatch for large arrays.
pub fn fma_f64_contiguous(a: &[f64], b: &[f64], c: &[f64]) -> Vec<f64> {
    let len = a.len();
    let mut out = pool::take_f64_buffer_uninit(len);

    #[cfg(feature = "parallel")]
    if len >= PARALLEL_UFUNC_MIN_ELEMS_CHEAP && rayon::current_num_threads() > 1 {
        use rayon::prelude::*;
        out.par_chunks_mut(PARALLEL_UFUNC_CHUNK_ELEMS)
            .zip(a.par_chunks(PARALLEL_UFUNC_CHUNK_ELEMS))
            .zip(b.par_chunks(PARALLEL_UFUNC_CHUNK_ELEMS))
            .zip(c.par_chunks(PARALLEL_UFUNC_CHUNK_ELEMS))
            .for_each(|(((dst, av), bv), cv)| {
                for i in 0..dst.len() {
                    dst[i] = av[i].mul_add(bv[i], cv[i]);
                }
            });
        return out;
    }

    for i in 0..len {
        out[i] = a[i].mul_add(b[i], c[i]);
    }
    out
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::panic)]
mod tests {
    use super::*;

    fn arr_1d(data: &[f64]) -> NdArray {
        NdArray::from_f64_vec(data, &[data.len()], DType::Float64).unwrap()
    }

    #[test]
    fn direct_vector_add_checks_output_before_writing_and_handles_aliases() {
        let a = arr_1d(&[1., 2., 3., 4., 5.]);
        let mut dst = [99.0_f64; 5];
        assert!(add_f64_vector_into(&a, &a, bytemuck::cast_slice_mut(&mut dst[..4])).is_err());
        assert!(
            add_f64_vector_into(&a, &arr_1d(&[1.]), bytemuck::cast_slice_mut(&mut dst)).is_err()
        );
        let reversed = a.slice_axis(0, None, None, -1).unwrap();
        assert!(add_f64_vector_into(&a, &reversed, bytemuck::cast_slice_mut(&mut dst)).is_err());
        assert_eq!(dst, [99.; 5]);
        add_f64_vector_into(&a, &a, bytemuck::cast_slice_mut(&mut dst)).unwrap();
        assert_eq!(dst, [2., 4., 6., 8., 10.]);
    }

    fn arr_items(a: &NdArray) -> Vec<f64> {
        let size = a.size();
        let ndim = a.ndim();
        if ndim == 0 {
            return vec![a.item(&[]).unwrap()];
        }
        let shape = a.shape();
        let mut indices = vec![0usize; ndim];
        let mut result = Vec::with_capacity(size);
        for _ in 0..size {
            result.push(a.item(&indices).unwrap());
            increment_indices(&mut indices, shape);
        }
        result
    }

    fn integer_array_from_bits(bits: u64, dtype: DType) -> NdArray {
        let bytes = match dtype {
            DType::Int8 | DType::Uint8 => vec![bits as u8],
            DType::Int16 | DType::Uint16 => (bits as u16).to_ne_bytes().to_vec(),
            DType::Int32 | DType::Uint32 => (bits as u32).to_ne_bytes().to_vec(),
            DType::Int64 | DType::Uint64 => bits.to_ne_bytes().to_vec(),
            _ => panic!("test helper requires an integer dtype"),
        };
        NdArray::try_from_contiguous_output(bytes, vec![1], dtype).unwrap()
    }

    fn integer_array_bits(a: &NdArray) -> u64 {
        let buffer = a.read_buffer();
        match a.dtype() {
            DType::Int8 | DType::Uint8 => u64::from(buffer[0]),
            DType::Int16 | DType::Uint16 => {
                let mut raw = [0u8; 2];
                raw.copy_from_slice(&buffer[..2]);
                u64::from(u16::from_ne_bytes(raw))
            }
            DType::Int32 | DType::Uint32 => {
                let mut raw = [0u8; 4];
                raw.copy_from_slice(&buffer[..4]);
                u64::from(u32::from_ne_bytes(raw))
            }
            DType::Int64 | DType::Uint64 => {
                let mut raw = [0u8; 8];
                raw.copy_from_slice(&buffer[..8]);
                u64::from_ne_bytes(raw)
            }
            _ => panic!("test helper requires an integer dtype"),
        }
    }

    #[test]
    fn test_add_same_shape() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let b = arr_1d(&[4.0, 5.0, 6.0]);
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![5.0, 7.0, 9.0]);
    }

    #[test]
    fn test_subtract() {
        let a = arr_1d(&[10.0, 20.0, 30.0]);
        let b = arr_1d(&[1.0, 2.0, 3.0]);
        let c = binary_ufunc(BinaryOp::Subtract, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![9.0, 18.0, 27.0]);
    }

    #[test]
    fn test_multiply() {
        let a = arr_1d(&[2.0, 3.0, 4.0]);
        let b = arr_1d(&[5.0, 6.0, 7.0]);
        let c = binary_ufunc(BinaryOp::Multiply, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![10.0, 18.0, 28.0]);
    }

    #[test]
    fn test_divide() {
        let a = arr_1d(&[10.0, 20.0, 30.0]);
        let b = arr_1d(&[2.0, 5.0, 6.0]);
        let c = binary_ufunc(BinaryOp::Divide, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![5.0, 4.0, 5.0]);
    }

    #[test]
    fn test_power() {
        let a = arr_1d(&[2.0, 3.0, 4.0]);
        let b = arr_1d(&[3.0, 2.0, 0.5]);
        let c = binary_ufunc(BinaryOp::Power, &a, &b).unwrap();
        let items = arr_items(&c);
        assert!((items[0] - 8.0).abs() < 1e-10);
        assert!((items[1] - 9.0).abs() < 1e-10);
        assert!((items[2] - 2.0).abs() < 1e-10);
    }

    #[test]
    fn test_binary_broadcast() {
        // (3,) + (1,) -> (3,)
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let b = arr_1d(&[10.0]);
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![11.0, 12.0, 13.0]);
    }

    #[test]
    fn test_binary_broadcast_2d() {
        // (2, 3) + (3,) -> (2, 3)
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let b = arr_1d(&[10.0, 20.0, 30.0]);
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(c.shape(), &[2, 3]);
        assert_eq!(arr_items(&c), vec![11.0, 22.0, 33.0, 14.0, 25.0, 36.0]);
    }

    #[test]
    fn test_binary_scalar() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let c = binary_ufunc_scalar(BinaryOp::Add, &a, 10.0).unwrap();
        assert_eq!(arr_items(&c), vec![11.0, 12.0, 13.0]);
    }

    #[test]
    fn test_binary_scalar_left() {
        let b = arr_1d(&[1.0, 2.0, 3.0]);
        let c = binary_ufunc_scalar_left(BinaryOp::Subtract, 10.0, &b).unwrap();
        assert_eq!(arr_items(&c), vec![9.0, 8.0, 7.0]);
    }

    #[test]
    fn test_binary_0d() {
        let a = NdArray::from_f64_vec(&[5.0], &[], DType::Float64).unwrap();
        let b = NdArray::from_f64_vec(&[3.0], &[], DType::Float64).unwrap();
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(c.shape(), &[] as &[usize]);
        assert_eq!(arr_items(&c), vec![8.0]);
    }

    #[test]
    fn test_binary_dtype_promotion() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Int32).unwrap();
        let b = NdArray::from_f64_vec(&[0.5, 1.5, 2.5], &[3], DType::Float64).unwrap();
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
    }

    #[test]
    fn test_negative() {
        let a = arr_1d(&[1.0, -2.0, 3.0]);
        let c = unary_ufunc(UnaryOp::Negative, &a).unwrap();
        assert_eq!(arr_items(&c), vec![-1.0, 2.0, -3.0]);
    }

    #[test]
    fn test_abs() {
        let a = arr_1d(&[-1.0, 2.0, -3.0]);
        let c = unary_ufunc(UnaryOp::Abs, &a).unwrap();
        assert_eq!(arr_items(&c), vec![1.0, 2.0, 3.0]);
    }

    #[test]
    fn test_sqrt() {
        let a = arr_1d(&[4.0, 9.0, 16.0]);
        let c = unary_ufunc(UnaryOp::Sqrt, &a).unwrap();
        assert_eq!(arr_items(&c), vec![2.0, 3.0, 4.0]);
    }

    #[test]
    fn dense_logarithms_cover_every_binary_exponent() {
        let mut inputs = Vec::new();
        for exponent in 1_u64..=2046 {
            let base = exponent << 52;
            let boundary = std::f64::consts::SQRT_2.to_bits() & ((1 << 52) - 1);
            for fraction in [0, 1, boundary - 1, boundary, boundary + 1, (1 << 52) - 1] {
                inputs.push(f64::from_bits(base | fraction));
            }
        }
        for op in [UnaryOp::Log2, UnaryOp::Log10] {
            let mut results = vec![0.0; inputs.len()];
            apply_unary_op_f64_slice(op, &inputs, &mut results);
            for (&x, &actual) in inputs.iter().zip(&results) {
                let expected = apply_unary_op(op, x);
                assert!(
                    (actual - expected).abs() <= 8.0 * f64::EPSILON * expected.abs(),
                    "{op:?}({x}) returned {actual}, expected {expected}"
                );
            }
        }
    }

    #[test]
    fn test_exp_log_roundtrip() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let e = unary_ufunc(UnaryOp::Exp, &a).unwrap();
        let l = unary_ufunc(UnaryOp::Log, &e).unwrap();
        let items = arr_items(&l);
        for (i, &v) in items.iter().enumerate() {
            assert!((v - (i as f64 + 1.0)).abs() < 1e-10);
        }
    }

    #[test]
    fn test_unary_0d() {
        let a = NdArray::from_f64_vec(&[-5.0], &[], DType::Float64).unwrap();
        let c = unary_ufunc(UnaryOp::Abs, &a).unwrap();
        assert_eq!(c.shape(), &[] as &[usize]);
        assert_eq!(arr_items(&c), vec![5.0]);
    }

    #[test]
    fn test_compare_equal() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let b = arr_1d(&[1.0, 0.0, 3.0]);
        let c = compare_ufunc(CompareOp::Equal, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Bool);
        assert_eq!(arr_items(&c), vec![1.0, 0.0, 1.0]);
    }

    #[test]
    fn test_compare_less() {
        let a = arr_1d(&[1.0, 5.0, 3.0]);
        let b = arr_1d(&[2.0, 3.0, 3.0]);
        let c = compare_ufunc(CompareOp::Less, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![1.0, 0.0, 0.0]);
    }

    #[test]
    fn test_compare_broadcast() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let b = arr_1d(&[2.0, 2.0, 2.0]);
        let c = compare_ufunc(CompareOp::Greater, &a, &b).unwrap();
        assert_eq!(c.shape(), &[2, 3]);
        assert_eq!(arr_items(&c), vec![0.0, 0.0, 1.0, 1.0, 1.0, 1.0]);
    }

    #[test]
    fn test_unary_int_sqrt_promotes() {
        let a = NdArray::from_f64_vec(&[4.0, 9.0], &[2], DType::Int32).unwrap();
        let c = unary_ufunc(UnaryOp::Sqrt, &a).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
        assert_eq!(arr_items(&c), vec![2.0, 3.0]);
    }

    #[test]
    fn test_binary_empty_array() {
        let a = NdArray::zeros(&[0], DType::Float64);
        let b = NdArray::zeros(&[0], DType::Float64);
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(c.shape(), &[0]);
        assert_eq!(c.size(), 0);
    }

    // -- NaN propagation in binary ops --

    #[test]
    fn test_add_nan_propagates() {
        let a = arr_1d(&[1.0, f64::NAN, 3.0]);
        let b = arr_1d(&[4.0, 5.0, 6.0]);
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        let items = arr_items(&c);
        assert_eq!(items[0], 5.0);
        assert!(items[1].is_nan());
        assert_eq!(items[2], 9.0);
    }

    #[test]
    fn test_multiply_nan() {
        let a = arr_1d(&[f64::NAN, 2.0]);
        let b = arr_1d(&[0.0, f64::NAN]);
        let c = binary_ufunc(BinaryOp::Multiply, &a, &b).unwrap();
        let items = arr_items(&c);
        assert!(items[0].is_nan());
        assert!(items[1].is_nan());
    }

    // -- Division by zero --

    #[test]
    fn test_divide_by_zero() {
        let a = arr_1d(&[1.0, 0.0, -1.0]);
        let b = arr_1d(&[0.0, 0.0, 0.0]);
        let c = binary_ufunc(BinaryOp::Divide, &a, &b).unwrap();
        let items = arr_items(&c);
        assert_eq!(items[0], f64::INFINITY);
        assert!(items[1].is_nan()); // 0/0 = NaN
        assert_eq!(items[2], f64::NEG_INFINITY);
    }

    // -- Ufuncs on non-contiguous (transposed) arrays --

    #[test]
    fn test_add_transposed() {
        // a = [[1,2,3],[4,5,6]], t = a.T = [[1,4],[2,5],[3,6]] shape (3,2)
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let t = a.transpose();
        let ones = NdArray::from_f64_vec(
            &[10.0, 20.0, 30.0, 40.0, 50.0, 60.0],
            &[3, 2],
            DType::Float64,
        )
        .unwrap();
        let c = binary_ufunc(BinaryOp::Add, &t, &ones).unwrap();
        assert_eq!(c.shape(), &[3, 2]);
        let items = arr_items(&c);
        assert_eq!(items, vec![11.0, 24.0, 32.0, 45.0, 53.0, 66.0]);
    }

    #[test]
    fn test_unary_transposed() {
        let a = NdArray::from_f64_vec(&[1.0, -2.0, 3.0, -4.0], &[2, 2], DType::Float64).unwrap();
        let t = a.transpose();
        let c = unary_ufunc(UnaryOp::Abs, &t).unwrap();
        assert_eq!(c.shape(), &[2, 2]);
        // t = [[1,3],[-2,-4]], abs = [[1,3],[2,4]]
        let items = arr_items(&c);
        assert_eq!(items, vec![1.0, 3.0, 2.0, 4.0]);
    }

    #[test]
    fn test_add_same_shape_strided_slice_2d() {
        // base shape (4,3), slice rows [::2] -> shape (2,3), non-contiguous.
        let a_base = NdArray::from_f64_vec(
            &[
                1.0, 2.0, 3.0, 10.0, 20.0, 30.0, 4.0, 5.0, 6.0, 40.0, 50.0, 60.0,
            ],
            &[4, 3],
            DType::Float64,
        )
        .unwrap();
        let b_base = NdArray::from_f64_vec(
            &[
                100.0, 200.0, 300.0, 0.0, 0.0, 0.0, 400.0, 500.0, 600.0, 0.0, 0.0, 0.0,
            ],
            &[4, 3],
            DType::Float64,
        )
        .unwrap();
        let a = a_base.slice_axis(0, None, None, 2).unwrap();
        let b = b_base.slice_axis(0, None, None, 2).unwrap();
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(c.shape(), &[2, 3]);
        assert_eq!(
            arr_items(&c),
            vec![101.0, 202.0, 303.0, 404.0, 505.0, 606.0]
        );
    }

    #[test]
    fn test_multiply_same_shape_strided_slice_2d_float32() {
        let a_base = NdArray::from_f64_vec(
            &[1.0, 2.0, 3.0, 0.0, 0.0, 0.0, 4.0, 5.0, 6.0, 0.0, 0.0, 0.0],
            &[4, 3],
            DType::Float32,
        )
        .unwrap();
        let b_base = NdArray::from_f64_vec(
            &[
                10.0, 20.0, 30.0, 0.0, 0.0, 0.0, 40.0, 50.0, 60.0, 0.0, 0.0, 0.0,
            ],
            &[4, 3],
            DType::Float32,
        )
        .unwrap();
        let a = a_base.slice_axis(0, None, None, 2).unwrap();
        let b = b_base.slice_axis(0, None, None, 2).unwrap();
        let c = binary_ufunc(BinaryOp::Multiply, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float32);
        assert_eq!(c.shape(), &[2, 3]);
        assert_eq!(arr_items(&c), vec![10.0, 40.0, 90.0, 160.0, 250.0, 360.0]);
    }

    #[test]
    fn test_add_same_shape_transposed_int32() {
        let a =
            NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Int32).unwrap();
        let b = NdArray::from_f64_vec(&[10.0, 20.0, 30.0, 40.0, 50.0, 60.0], &[2, 3], DType::Int32)
            .unwrap();
        let ta = a.transpose();
        let tb = b.transpose();
        let c = binary_ufunc(BinaryOp::Add, &ta, &tb).unwrap();
        assert_eq!(c.dtype(), DType::Int32);
        assert_eq!(c.shape(), &[3, 2]);
        assert_eq!(arr_items(&c), vec![11.0, 44.0, 22.0, 55.0, 33.0, 66.0]);
    }

    #[test]
    fn test_divide_transposed_int32_stays_float64() {
        let a =
            NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Int32).unwrap();
        let b = NdArray::from_f64_vec(&[10.0, 20.0, 30.0, 40.0, 50.0, 60.0], &[2, 3], DType::Int32)
            .unwrap();
        let ta = a.transpose();
        let tb = b.transpose();
        let c = binary_ufunc(BinaryOp::Divide, &ta, &tb).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
        assert_eq!(c.shape(), &[3, 2]);
        for v in arr_items(&c) {
            assert!((v - 0.1).abs() < 1e-14);
        }
    }

    #[test]
    fn test_unary_sqrt_same_shape_strided_slice_2d() {
        let base = NdArray::from_f64_vec(
            &[
                1.0, 4.0, 9.0, 100.0, 100.0, 100.0, 16.0, 25.0, 36.0, 100.0, 100.0, 100.0,
            ],
            &[4, 3],
            DType::Float64,
        )
        .unwrap();
        let s = base.slice_axis(0, None, None, 2).unwrap(); // shape (2,3), non-contiguous
        let c = unary_ufunc(UnaryOp::Sqrt, &s).unwrap();
        assert_eq!(c.shape(), &[2, 3]);
        assert_eq!(arr_items(&c), vec![1.0, 2.0, 3.0, 4.0, 5.0, 6.0]);
    }

    // -- Compare with NaN (NaN != NaN) --

    #[test]
    fn test_compare_nan_not_equal_to_self() {
        let a = arr_1d(&[f64::NAN, 1.0, f64::NAN]);
        let b = arr_1d(&[f64::NAN, 1.0, 2.0]);
        let c = compare_ufunc(CompareOp::Equal, &a, &b).unwrap();
        assert_eq!(arr_items(&c), vec![0.0, 1.0, 0.0]); // NaN != NaN
    }

    // -- Scalar ops on 0-d arrays --

    #[test]
    fn test_scalar_add_0d() {
        let a = NdArray::from_f64_vec(&[5.0], &[], DType::Float64).unwrap();
        let c = binary_ufunc_scalar(BinaryOp::Add, &a, 10.0).unwrap();
        assert_eq!(c.shape(), &[] as &[usize]);
        assert_eq!(arr_items(&c), vec![15.0]);
    }

    #[test]
    fn test_scalar_left_0d() {
        let b = NdArray::from_f64_vec(&[3.0], &[], DType::Float64).unwrap();
        let c = binary_ufunc_scalar_left(BinaryOp::Subtract, 10.0, &b).unwrap();
        assert_eq!(arr_items(&c), vec![7.0]);
    }

    // -- Unary sqrt of negative produces NaN --

    #[test]
    fn test_sqrt_negative_nan() {
        let a = arr_1d(&[-1.0, 4.0]);
        let c = unary_ufunc(UnaryOp::Sqrt, &a).unwrap();
        let items = arr_items(&c);
        assert!(items[0].is_nan());
        assert_eq!(items[1], 2.0);
    }

    // -- Log of zero and negative --

    #[test]
    fn test_log_zero_and_negative() {
        let a = arr_1d(&[0.0, -1.0, 1.0]);
        let c = unary_ufunc(UnaryOp::Log, &a).unwrap();
        let items = arr_items(&c);
        assert_eq!(items[0], f64::NEG_INFINITY);
        assert!(items[1].is_nan());
        assert_eq!(items[2], 0.0);
    }

    // -- Bug fix: negative on Bool promotes to Int8 (matching NumPy) --

    #[test]
    fn test_negative_bool_promotes_to_int8() {
        let a = NdArray::from_f64_vec(&[1.0, 0.0], &[2], DType::Bool).unwrap();
        let c = unary_ufunc(UnaryOp::Negative, &a).unwrap();
        assert_eq!(c.dtype(), DType::Int8);
        let items = arr_items(&c);
        assert_eq!(items[0], -1.0); // -True = -1
        assert_eq!(items[1], 0.0); // -False = 0
    }

    #[test]
    fn test_negative_int32_preserves_dtype() {
        let a = NdArray::from_f64_vec(&[1.0, -2.0, 3.0], &[3], DType::Int32).unwrap();
        let c = unary_ufunc(UnaryOp::Negative, &a).unwrap();
        assert_eq!(c.dtype(), DType::Int32);
        assert_eq!(arr_items(&c), vec![-1.0, 2.0, -3.0]);
    }

    #[test]
    fn test_abs_bool_preserves_dtype() {
        let a = NdArray::from_f64_vec(&[1.0, 0.0], &[2], DType::Bool).unwrap();
        let c = unary_ufunc(UnaryOp::Abs, &a).unwrap();
        assert_eq!(c.dtype(), DType::Bool);
        assert_eq!(arr_items(&c), vec![1.0, 0.0]);
    }

    // -- Bug fix: divide on integers produces float64 (matching NumPy) --

    #[test]
    fn test_divide_int32_produces_float64() {
        let a = NdArray::from_f64_vec(&[10.0, 7.0], &[2], DType::Int32).unwrap();
        let b = NdArray::from_f64_vec(&[3.0, 2.0], &[2], DType::Int32).unwrap();
        let c = binary_ufunc(BinaryOp::Divide, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
        let items = arr_items(&c);
        assert!((items[0] - 10.0 / 3.0).abs() < 1e-14);
        assert_eq!(items[1], 3.5);
    }

    #[test]
    fn test_divide_uint8_produces_float64() {
        let a = NdArray::from_f64_vec(&[10.0], &[1], DType::Uint8).unwrap();
        let b = NdArray::from_f64_vec(&[4.0], &[1], DType::Uint8).unwrap();
        let c = binary_ufunc(BinaryOp::Divide, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
        assert_eq!(arr_items(&c), vec![2.5]);
    }

    #[test]
    fn test_divide_bool_produces_float64() {
        let a = NdArray::from_f64_vec(&[1.0, 0.0], &[2], DType::Bool).unwrap();
        let b = NdArray::from_f64_vec(&[1.0, 1.0], &[2], DType::Bool).unwrap();
        let c = binary_ufunc(BinaryOp::Divide, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
        assert_eq!(arr_items(&c), vec![1.0, 0.0]);
    }

    #[test]
    fn test_divide_float32_stays_float32() {
        let a = NdArray::from_f64_vec(&[10.0, 7.0], &[2], DType::Float32).unwrap();
        let b = NdArray::from_f64_vec(&[3.0, 2.0], &[2], DType::Float32).unwrap();
        let c = binary_ufunc(BinaryOp::Divide, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float32); // already float, no override needed
    }

    #[test]
    fn test_divide_scalar_int32_produces_float64() {
        let a = NdArray::from_f64_vec(&[10.0, 7.0], &[2], DType::Int32).unwrap();
        let c = binary_ufunc_scalar(BinaryOp::Divide, &a, 3.0).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
        let items = arr_items(&c);
        assert!((items[0] - 10.0 / 3.0).abs() < 1e-14);
    }

    #[test]
    fn test_divide_scalar_left_int32_produces_float64() {
        let b = NdArray::from_f64_vec(&[3.0, 4.0], &[2], DType::Int32).unwrap();
        let c = binary_ufunc_scalar_left(BinaryOp::Divide, 10.0, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float64);
        let items = arr_items(&c);
        assert!((items[0] - 10.0 / 3.0).abs() < 1e-14);
        assert_eq!(items[1], 2.5);
    }

    // -- add/multiply on int32 still produce int32 (not affected by divide fix) --

    #[test]
    fn test_add_int32_stays_int32() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0], &[2], DType::Int32).unwrap();
        let b = NdArray::from_f64_vec(&[3.0, 4.0], &[2], DType::Int32).unwrap();
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Int32);
        assert_eq!(arr_items(&c), vec![4.0, 6.0]);
    }

    #[test]
    fn test_multiply_int32_stays_int32() {
        let a = NdArray::from_f64_vec(&[2.0, 3.0], &[2], DType::Int32).unwrap();
        let b = NdArray::from_f64_vec(&[4.0, 5.0], &[2], DType::Int32).unwrap();
        let c = binary_ufunc(BinaryOp::Multiply, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Int32);
        assert_eq!(arr_items(&c), vec![8.0, 15.0]);
    }

    #[test]
    fn test_uint32_multiply_retains_low_overflow_bits() {
        let a = NdArray::from_f64_vec(&[4_294_967_295.0], &[1], DType::Uint32).unwrap();
        let c = binary_ufunc(BinaryOp::Multiply, &a, &a).unwrap();
        assert_eq!(c.dtype(), DType::Uint32);
        assert_eq!(arr_items(&c), vec![1.0]);
    }

    #[test]
    fn test_every_integer_width_uses_modular_binary_rules() {
        let cases = [
            (DType::Int8, 0x7f, 0x80, 0xff),
            (DType::Uint8, 0xff, 0x00, 0xff),
            (DType::Int16, 0x7fff, 0x8000, 0xffff),
            (DType::Uint16, 0xffff, 0x0000, 0xffff),
            (DType::Int32, 0x7fff_ffff, 0x8000_0000, 0xffff_ffff),
            (DType::Uint32, 0xffff_ffff, 0x0000_0000, 0xffff_ffff),
            (
                DType::Int64,
                0x7fff_ffff_ffff_ffff,
                0x8000_0000_0000_0000,
                u64::MAX,
            ),
            (DType::Uint64, u64::MAX, 0x0000_0000_0000_0000, u64::MAX),
        ];

        for (dtype, positive_max, wrapped_min, width_mask) in cases {
            let one = integer_array_from_bits(1, dtype);
            let two = integer_array_from_bits(2, dtype);
            let zero = integer_array_from_bits(0, dtype);
            let maximum = integer_array_from_bits(positive_max, dtype);
            let all_ones = integer_array_from_bits(width_mask, dtype);

            let addition = binary_ufunc(BinaryOp::Add, &maximum, &one).unwrap();
            assert_eq!(
                integer_array_bits(&addition),
                wrapped_min,
                "addition dtype {dtype}"
            );

            let subtraction = binary_ufunc(BinaryOp::Subtract, &zero, &one).unwrap();
            assert_eq!(
                integer_array_bits(&subtraction),
                width_mask,
                "subtraction dtype {dtype}"
            );

            let multiplication = binary_ufunc(BinaryOp::Multiply, &all_ones, &all_ones).unwrap();
            assert_eq!(
                integer_array_bits(&multiplication),
                1,
                "multiplication dtype {dtype}"
            );

            let power = binary_ufunc(BinaryOp::Power, &all_ones, &two).unwrap();
            assert_eq!(integer_array_bits(&power), 1, "power dtype {dtype}");
        }
    }

    #[test]
    fn test_integer_broadcast_and_transpose_share_modular_semantics() {
        let matrix = NdArray::from_f64_vec(
            &[
                4_294_967_295.0,
                4_294_967_295.0,
                4_294_967_295.0,
                4_294_967_295.0,
            ],
            &[2, 2],
            DType::Uint32,
        )
        .unwrap();
        let row = NdArray::from_f64_vec(&[4_294_967_295.0, 4_294_967_295.0], &[2], DType::Uint32)
            .unwrap();
        let broadcast = binary_ufunc(BinaryOp::Multiply, &matrix, &row).unwrap();
        assert_eq!(arr_items(&broadcast), vec![1.0, 1.0, 1.0, 1.0]);

        let transposed = matrix.transpose();
        let transposed_result = binary_ufunc(BinaryOp::Multiply, &transposed, &transposed).unwrap();
        assert_eq!(arr_items(&transposed_result), vec![1.0, 1.0, 1.0, 1.0]);
    }

    #[test]
    fn test_int32_power_wraps_identically_for_contiguous_and_reversed_views() {
        let base = NdArray::from_f64_vec(&[1.0, 50_000.0], &[2], DType::Int32).unwrap();
        let exponent = NdArray::from_f64_vec(&[2.0, 2.0], &[2], DType::Int32).unwrap();

        let contiguous = binary_ufunc(BinaryOp::Power, &base, &exponent).unwrap();
        assert_eq!(arr_items(&contiguous), vec![1.0, -1_794_967_296.0]);

        let reversed_base = base.slice_axis(0, None, None, -1).unwrap();
        let reversed_exponent = exponent.slice_axis(0, None, None, -1).unwrap();
        let reversed = binary_ufunc(BinaryOp::Power, &reversed_base, &reversed_exponent).unwrap();
        assert_eq!(arr_items(&reversed), vec![-1_794_967_296.0, 1.0]);
    }

    #[test]
    fn test_integer_power_rejects_negative_exponents_before_mutation() {
        let base = NdArray::from_f64_vec(&[2.0, 3.0], &[2], DType::Int32).unwrap();
        let exponent = NdArray::from_f64_vec(&[2.0, -1.0], &[2], DType::Int32).unwrap();
        let error = binary_ufunc(BinaryOp::Power, &base, &exponent).unwrap_err();
        assert_eq!(error.code(), "NDARX_E_INTEGER_NEGATIVE_POWER");
        assert_eq!(arr_items(&base), vec![2.0, 3.0]);
    }

    #[test]
    fn test_integer_out_and_inplace_use_exact_modular_kernel() {
        let a = NdArray::from_f64_vec(&[4_294_967_295.0], &[1], DType::Uint32).unwrap();
        let b = NdArray::from_f64_vec(&[4_294_967_295.0], &[1], DType::Uint32).unwrap();
        let out = NdArray::zeros(&[1], DType::Uint32);
        binary_ufunc_into(BinaryOp::Multiply, &a, &b, &out).unwrap();
        assert_eq!(arr_items(&out), vec![1.0]);

        binary_ufunc_inplace(BinaryOp::Multiply, &a, &b).unwrap();
        assert_eq!(arr_items(&a), vec![1.0]);
    }

    #[test]
    fn test_integer_scalar_orders_and_inplace_use_exact_modular_kernel() {
        let value = 4_294_967_295.0;
        let a = NdArray::from_f64_vec(&[value], &[1], DType::Uint32).unwrap();
        let right = binary_ufunc_scalar(BinaryOp::Multiply, &a, value).unwrap();
        let left = binary_ufunc_scalar_left(BinaryOp::Multiply, value, &a).unwrap();
        assert_eq!(arr_items(&right), vec![1.0]);
        assert_eq!(arr_items(&left), vec![1.0]);

        binary_ufunc_scalar_inplace(BinaryOp::Multiply, &a, value).unwrap();
        assert_eq!(arr_items(&a), vec![1.0]);
    }

    #[test]
    fn test_integer_noncontiguous_out_preserves_logical_order() {
        let value = 4_294_967_295.0;
        let a = NdArray::from_f64_vec(&[value, 2.0], &[2], DType::Uint32).unwrap();
        let b = NdArray::from_f64_vec(&[value, 2.0], &[2], DType::Uint32).unwrap();
        let owner = NdArray::zeros(&[2], DType::Uint32);
        let reversed_out = owner.slice_axis(0, None, None, -1).unwrap();
        binary_ufunc_into(BinaryOp::Multiply, &a, &b, &reversed_out).unwrap();
        assert_eq!(arr_items(&reversed_out), vec![1.0, 4.0]);
        assert_eq!(arr_items(&owner), vec![4.0, 1.0]);
    }

    #[test]
    fn test_negative_integer_power_leaves_out_and_inplace_destinations_unchanged() {
        let base = NdArray::from_f64_vec(&[2.0, 3.0], &[2], DType::Int32).unwrap();
        let exponent = NdArray::from_f64_vec(&[2.0, -1.0], &[2], DType::Int32).unwrap();
        let out = NdArray::from_f64_vec(&[7.0, 8.0], &[2], DType::Int32).unwrap();
        let out_error = binary_ufunc_into(BinaryOp::Power, &base, &exponent, &out).unwrap_err();
        assert_eq!(out_error.code(), "NDARX_E_INTEGER_NEGATIVE_POWER");
        assert_eq!(arr_items(&out), vec![7.0, 8.0]);

        let inplace_error = binary_ufunc_inplace(BinaryOp::Power, &base, &exponent).unwrap_err();
        assert_eq!(inplace_error.code(), "NDARX_E_INTEGER_NEGATIVE_POWER");
        assert_eq!(arr_items(&base), vec![2.0, 3.0]);
    }

    #[test]
    fn test_non_integer_weak_scalars_promote_integer_arrays_to_float64() {
        let a = NdArray::from_f64_vec(&[1.0], &[1], DType::Int32).unwrap();
        for scalar in [1.5, f64::NAN, f64::INFINITY, 9_007_199_254_740_992.0] {
            let result = binary_ufunc_scalar(BinaryOp::Add, &a, scalar).unwrap();
            assert_eq!(result.dtype(), DType::Float64, "scalar {scalar}");
        }
    }

    #[test]
    fn test_unsafe_integral_scalar_promotes_instead_of_weak_integer_absorption() {
        let a = NdArray::from_f64_vec(&[1.0], &[1], DType::Int32).unwrap();
        let result = binary_ufunc_scalar(BinaryOp::Add, &a, 9_007_199_254_740_992.0).unwrap();
        assert_eq!(result.dtype(), DType::Float64);
    }

    // -- power on sliced (non-contiguous) array --

    #[test]
    fn test_power_on_sliced_array() {
        let a = NdArray::arange(1.0, 5.0, 1.0, DType::Float64).unwrap(); // [1,2,3,4]
        let s = a.slice_axis(0, Some(0), Some(3), 1).unwrap(); // [1,2,3]
        let b = NdArray::from_f64_vec(&[2.0, 2.0, 2.0], &[3], DType::Float64).unwrap();
        let c = binary_ufunc(BinaryOp::Power, &s, &b).unwrap();
        assert_eq!(arr_items(&c), vec![1.0, 4.0, 9.0]);
    }

    // -- compare on non-contiguous (sliced) array --

    #[test]
    fn test_compare_on_sliced_array() {
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Float64).unwrap();
        let s = a.slice_axis(0, Some(1), Some(4), 1).unwrap(); // [1,2,3]
        let b = NdArray::from_f64_vec(&[2.0, 2.0, 2.0], &[3], DType::Float64).unwrap();
        let c = compare_ufunc(CompareOp::Less, &s, &b).unwrap();
        assert_eq!(c.dtype(), DType::Bool);
        assert_eq!(arr_items(&c), vec![1.0, 0.0, 0.0]);
    }

    #[test]
    fn compare_and_clip_views_do_not_snapshot_their_parent() {
        let input = arr_1d(&[0.0, -0.0, 3.0, -4.0, 1.0, 6.0]);
        let even = input.slice_axis(0, Some(0), None, 2).unwrap();
        let odd = input.slice_axis(0, Some(1), None, 2).unwrap();
        let scalar = NdArray::from_f64_vec(&[1.0], &[], DType::Float64).unwrap();
        NdArray::reset_snapshot_count_for_test();
        let mask = compare_ufunc(CompareOp::Greater, &even, &odd).unwrap();
        let threshold = compare_ufunc(CompareOp::Less, &scalar, &even).unwrap();
        let bounded = clip(&odd, Some(0.0), Some(1.0)).unwrap();
        let finite = unary_mask(&odd, false).unwrap();
        let usable = logical_mask(&mask, &finite, true).unwrap();
        let selected = where_ternary(&usable, &even, &odd).unwrap();
        assert!(!selected.shares_storage(&input));
        assert_eq!(NdArray::snapshot_count_for_test(), 0);
        assert_eq!(arr_items(&mask), [0.0, 1.0, 0.0]);
        assert_eq!(arr_items(&threshold), [0.0, 1.0, 0.0]);
        assert_eq!(arr_items(&selected), [-0.0, 3.0, 6.0]);
        assert!(selected.item(&[0]).unwrap().is_sign_negative());
        assert_eq!(arr_items(&bounded), [-0.0, 0.0, 1.0]);
        assert!(bounded.item(&[0]).unwrap().is_sign_negative());
        assert!(!bounded.shares_storage(&input));
    }

    // -- unary on sliced array --

    #[test]
    fn test_unary_on_sliced_array() {
        let a = NdArray::from_f64_vec(&[1.0, -2.0, 3.0, -4.0, 5.0], &[5], DType::Float64).unwrap();
        let s = a.slice_axis(0, Some(1), Some(4), 1).unwrap(); // [-2, 3, -4]
        let c = unary_ufunc(UnaryOp::Abs, &s).unwrap();
        assert_eq!(arr_items(&c), vec![2.0, 3.0, 4.0]);
    }

    // -- scalar_left on 0-d array --

    #[test]
    fn test_scalar_left_subtract_0d() {
        let b = NdArray::from_f64_vec(&[3.0], &[], DType::Float64).unwrap();
        let c = binary_ufunc_scalar_left(BinaryOp::Subtract, 10.0, &b).unwrap();
        assert_eq!(c.ndim(), 0);
        assert_eq!(arr_items(&c), vec![7.0]);
    }

    // -- power int32 preserves dtype --

    #[test]
    fn test_power_int32_preserves_dtype() {
        let a = NdArray::from_f64_vec(&[2.0, 3.0], &[2], DType::Int32).unwrap();
        let b = NdArray::from_f64_vec(&[3.0, 2.0], &[2], DType::Int32).unwrap();
        let c = binary_ufunc(BinaryOp::Power, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Int32);
        assert_eq!(arr_items(&c), vec![8.0, 9.0]);
    }

    #[test]
    fn test_power_float32_contiguous_fast_path_preserves_values() {
        let a = NdArray::from_f64_vec(&[2.0, 3.0], &[2], DType::Float32).unwrap();
        let b = NdArray::from_f64_vec(&[3.0, 2.0], &[2], DType::Float32).unwrap();
        let c = binary_ufunc(BinaryOp::Power, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Float32);
        let vals = arr_items(&c);
        assert!((vals[0] - 8.0).abs() < 1e-6);
        assert!((vals[1] - 9.0).abs() < 1e-6);
    }

    #[test]
    fn test_binary_ufunc_into_aliasing_broadcast_source() {
        // out aliases both inputs; b is a broadcasted view from out[0].
        // Correct result must use original b value for every element.
        let mut out = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let a_in = out.view();
        let b_in = out.slice_axis(0, Some(0), Some(1), 1).unwrap(); // shape [1]

        binary_ufunc_into(BinaryOp::Add, &a_in, &b_in, &mut out).unwrap();
        assert_eq!(arr_items(&out), vec![2.0, 3.0, 4.0]);
    }

    #[test]
    fn test_binary_ufunc_into_non_contiguous_out_view() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let b = NdArray::from_f64_vec(
            &[10.0, 20.0, 30.0, 40.0, 50.0, 60.0],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let out_base = NdArray::zeros(&[3, 2], DType::Float64);
        let mut out = out_base.transpose(); // shape [2, 3], non-C contiguous

        binary_ufunc_into(BinaryOp::Add, &a, &b, &mut out).unwrap();
        assert_eq!(arr_items(&out), vec![11.0, 22.0, 33.0, 44.0, 55.0, 66.0]);
    }

    #[test]
    fn test_binary_ufunc_same_array_and_view_aliases() {
        let base = arr_1d(&[1.0, 2.0, 3.0]);
        NdArray::reset_snapshot_count_for_test();
        let same = binary_ufunc(BinaryOp::Add, &base, &base).unwrap();
        assert_eq!(NdArray::snapshot_count_for_test(), 0);
        assert_eq!(arr_items(&same), vec![2.0, 4.0, 6.0]);

        let view = base.view();
        NdArray::reset_snapshot_count_for_test();
        let mixed = binary_ufunc(BinaryOp::Add, &base, &view).unwrap();
        assert_eq!(NdArray::snapshot_count_for_test(), 0);
        assert_eq!(arr_items(&mixed), vec![2.0, 4.0, 6.0]);
    }

    #[test]
    fn test_contiguous_float_outputs_initialize_final_byte_storage_directly() {
        let lhs_values = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0];
        let rhs_values = [2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0];

        for (op, expected) in [
            (BinaryOp::Add, vec![3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0]),
            (BinaryOp::Subtract, vec![-1.0, 0.0, 1.0, 2.0, 3.0, 4.0, 5.0]),
            (
                BinaryOp::Multiply,
                vec![2.0, 4.0, 6.0, 8.0, 10.0, 12.0, 14.0],
            ),
            (BinaryOp::Divide, vec![0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5]),
            (BinaryOp::Power, vec![1.0, 4.0, 9.0, 16.0, 25.0, 36.0, 49.0]),
        ] {
            let lhs = NdArray::from_f64_vec(&lhs_values, &[7], DType::Float64).unwrap();
            let rhs = NdArray::from_f64_vec(&rhs_values, &[7], DType::Float64).unwrap();
            NdArray::reset_snapshot_count_for_test();
            let result = binary_ufunc(op, &lhs, &rhs).unwrap();
            assert_eq!(NdArray::snapshot_count_for_test(), 0, "operation {op:?}");
            assert_eq!(arr_items(&result), expected, "operation {op:?}");
            assert_eq!(result.snapshot_buffer().len(), 7 * 8);
        }

        let lhs = NdArray::from_f64_vec(&lhs_values, &[7], DType::Float32).unwrap();
        let rhs = NdArray::from_f64_vec(&rhs_values, &[7], DType::Float32).unwrap();
        NdArray::reset_snapshot_count_for_test();
        let result = binary_ufunc(BinaryOp::Multiply, &lhs, &rhs).unwrap();
        assert_eq!(NdArray::snapshot_count_for_test(), 0);
        assert_eq!(
            arr_items(&result),
            vec![2.0, 4.0, 6.0, 8.0, 10.0, 12.0, 14.0]
        );
        assert_eq!(result.snapshot_buffer().len(), 7 * 4);
    }

    #[cfg(feature = "parallel")]
    #[test]
    fn test_parallel_contiguous_output_initializes_every_byte_including_tail() {
        let size = PARALLEL_BINARY_UFUNC_MIN_ELEMS_CHEAP + 3;
        let lhs = NdArray::arange(0.0, size as f64, 1.0, DType::Float64).unwrap();
        let rhs = NdArray::from_f64_vec_owned(vec![2.0; size], &[size], DType::Float64).unwrap();

        NdArray::reset_snapshot_count_for_test();
        let result = binary_ufunc(BinaryOp::Multiply, &lhs, &rhs).unwrap();
        assert_eq!(NdArray::snapshot_count_for_test(), 0);
        assert_eq!(result.item(&[0]).unwrap(), 0.0);
        assert_eq!(
            result.item(&[PARALLEL_UFUNC_CHUNK_ELEMS]).unwrap(),
            131_072.0
        );
        assert_eq!(result.item(&[size - 1]).unwrap(), 2.0 * (size - 1) as f64);
        assert_eq!(result.snapshot_buffer().len(), size * 8);
    }

    #[test]
    fn test_row_broadcast_reads_shared_and_offset_inputs_without_snapshots() {
        for dtype in [DType::Float64, DType::Float32] {
            let values: Vec<f64> = (1..=35).map(f64::from).collect();
            let owner = NdArray::from_f64_vec(&values, &[5, 7], dtype).unwrap();
            let matrix = owner.slice_axis(0, Some(1), Some(4), 1).unwrap();
            let row = owner.index_axis(0, 1).unwrap();
            assert!(matrix.shares_storage(&row));
            for op in [
                BinaryOp::Add,
                BinaryOp::Subtract,
                BinaryOp::Multiply,
                BinaryOp::Divide,
                BinaryOp::Power,
            ] {
                NdArray::reset_snapshot_count_for_test();
                let output = binary_ufunc(op, &matrix, &row).unwrap();
                assert_eq!(
                    NdArray::snapshot_count_for_test(),
                    0,
                    "row broadcast {op:?}, {dtype:?}"
                );
                assert_eq!(output.shape(), &[3, 7]);
                assert!(!output.shares_storage(&matrix));
                for r in 0..3 {
                    for c in 0..7 {
                        let a = values[(r + 1) * 7 + c];
                        let b = values[7 + c];
                        let expected = if dtype == DType::Float64 {
                            apply_binary_op_f64_fast(op, a, b)
                        } else {
                            f64::from(apply_binary_op_f32_fast(op, a as f32, b as f32))
                        };
                        assert_eq!(output.item(&[r, c]).unwrap(), expected);
                    }
                }
            }
            assert_eq!(
                arr_items(&owner),
                values,
                "fresh output must not mutate shared inputs"
            );
        }
    }

    #[test]
    fn test_row_broadcast_direct_output_preserves_ieee_values_and_scalar_tails() {
        let values = [
            0.0,
            -0.0,
            f64::NAN,
            f64::INFINITY,
            f64::NEG_INFINITY,
            2.0,
            -2.0,
        ];
        let rhs = [0.0, -0.0, 1.0, 2.0, 2.0, 0.5, 3.0];
        for dtype in [DType::Float64, DType::Float32] {
            let matrix = NdArray::from_f64_vec(&values.repeat(2), &[2, 7], dtype).unwrap();
            let row = NdArray::from_f64_vec(&rhs, &[7], dtype).unwrap();
            for op in [
                BinaryOp::Add,
                BinaryOp::Subtract,
                BinaryOp::Multiply,
                BinaryOp::Divide,
                BinaryOp::Power,
            ] {
                let output = binary_ufunc(op, &matrix, &row).unwrap();
                for r in 0..2 {
                    for c in 0..7 {
                        let expected = if dtype == DType::Float64 {
                            apply_binary_op_f64_fast(op, values[c], rhs[c])
                        } else {
                            f64::from(apply_binary_op_f32_fast(
                                op,
                                values[c] as f32,
                                rhs[c] as f32,
                            ))
                        };
                        let actual = output.item(&[r, c]).unwrap();
                        if expected.is_nan() {
                            assert!(actual.is_nan());
                        } else {
                            assert_eq!(actual.to_bits(), expected.to_bits());
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn test_binary_into_borrowed_metadata_preserves_float_layouts() {
        for (a_dtype, b_dtype) in [
            (DType::Float64, DType::Float64),
            (DType::Float32, DType::Float32),
            (DType::Float32, DType::Float64),
        ] {
            for reverse in [false, true] {
                let a_owner =
                    NdArray::from_f64_vec(&[99.0, 2.0, 4.0, 8.0, 99.0], &[5], a_dtype).unwrap();
                let a = a_owner.slice_axis(0, Some(1), Some(4), 1).unwrap();
                let a = if reverse {
                    a.slice_axis(0, None, None, -1).unwrap()
                } else {
                    a
                };
                let b = NdArray::from_f64_vec(&[2.0; 3], &[3], b_dtype).unwrap();
                for op in [
                    BinaryOp::Add,
                    BinaryOp::Subtract,
                    BinaryOp::Multiply,
                    BinaryOp::Divide,
                    BinaryOp::Power,
                ] {
                    let expected = binary_ufunc(op, &a, &b).unwrap();
                    let owner = NdArray::from_f64_vec(&[77.0; 5], &[5], expected.dtype()).unwrap();
                    let out = owner.slice_axis(0, Some(1), Some(4), 1).unwrap();
                    let out = if reverse {
                        out.slice_axis(0, None, None, -1).unwrap()
                    } else {
                        out
                    };
                    binary_ufunc_into(op, &a, &b, &out).unwrap();
                    assert_eq!(arr_items(&out), arr_items(&expected));
                    assert_eq!(owner.item(&[0]).unwrap(), 77.0);
                    assert_eq!(owner.item(&[4]).unwrap(), 77.0);
                    assert_eq!(arr_items(&a_owner), vec![99.0, 2.0, 4.0, 8.0, 99.0]);
                    assert_eq!(arr_items(&b), vec![2.0; 3]);
                }
            }
        }
    }

    #[test]
    fn test_binary_into_borrowed_metadata_handles_scalar_empty_and_shared_reads() {
        for shape in [vec![], vec![0, 3], vec![1, 1], vec![2, 3]] {
            let size = checked_shape_size(&shape, "test").unwrap();
            let a = NdArray::from_f64_vec(&vec![2.0; size], &shape, DType::Float64).unwrap();
            let out = NdArray::zeros(&shape, DType::Float64);
            NdArray::reset_snapshot_count_for_test();
            binary_ufunc_into(BinaryOp::Add, &a, &a, &out).unwrap();
            assert_eq!(NdArray::snapshot_count_for_test(), 0);
            assert_eq!(arr_items(&out), vec![4.0; size]);
            assert_eq!(arr_items(&a), vec![2.0; size]);
        }
    }

    #[test]
    fn test_binary_into_borrowed_metadata_preserves_error_order_and_output() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let b = arr_1d(&[4.0, 5.0, 6.0]);
        let wrong_dtype = NdArray::from_f64_vec(&[42.0; 2], &[2], DType::Int32).unwrap();
        let wrong_dtype_readonly = wrong_dtype.broadcast_to(&[2]).unwrap();
        assert!(matches!(
            binary_ufunc_into(BinaryOp::Add, &a, &b, &wrong_dtype_readonly),
            Err(NdarxError::TypeError(_))
        ));
        assert_eq!(arr_items(&wrong_dtype), vec![42.0; 2]);

        let wrong_shape = arr_1d(&[42.0; 2]);
        let readonly = wrong_shape.broadcast_to(&[2]).unwrap();
        assert!(matches!(
            binary_ufunc_into(BinaryOp::Add, &a, &b, &readonly),
            Err(NdarxError::ReadOnlyError)
        ));
        let error = binary_ufunc_into(BinaryOp::Add, &a, &b, &wrong_shape).unwrap_err();
        assert!(matches!(error, NdarxError::ValueError(_)));
        assert!(error.to_string().contains(&format!(
            "broadcast result shape {}",
            format_shape(a.shape())
        )));
        assert_eq!(arr_items(&wrong_shape), vec![42.0; 2]);
    }

    #[test]
    fn test_binary_ufunc_into_snapshots_only_shared_output_storage() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let b = arr_1d(&[10.0, 20.0, 30.0]);
        let out = NdArray::zeros(&[3], DType::Float64);

        NdArray::reset_snapshot_count_for_test();
        binary_ufunc_into(BinaryOp::Add, &a, &b, &out).unwrap();
        assert_eq!(NdArray::snapshot_count_for_test(), 0);
        assert_eq!(arr_items(&out), vec![11.0, 22.0, 33.0]);

        let alias = arr_1d(&[1.0, 2.0, 3.0]);
        let alias_view = alias.view();
        NdArray::reset_snapshot_count_for_test();
        binary_ufunc_into(BinaryOp::Add, &alias_view, &b, &alias).unwrap();
        assert_eq!(NdArray::snapshot_count_for_test(), 1);
        assert_eq!(arr_items(&alias), vec![11.0, 22.0, 33.0]);
    }

    #[test]
    fn test_unary_ufunc_into_snapshots_only_shared_output_storage() {
        let input = arr_1d(&[1.0, 2.0, 3.0]);
        let out = NdArray::zeros(&[3], DType::Float64);

        NdArray::reset_snapshot_count_for_test();
        unary_ufunc_into(UnaryOp::Exp, &input, &out).unwrap();
        assert_eq!(NdArray::snapshot_count_for_test(), 0);
        assert_eq!(
            arr_items(&out),
            vec![1.0_f64.exp(), 2.0_f64.exp(), 3.0_f64.exp()]
        );

        let owner = arr_1d(&[1.0, 2.0, 3.0, 99.0, 99.0, 99.0]);
        let input = owner.slice_axis(0, Some(0), Some(3), 1).unwrap();
        let out = owner.slice_axis(0, Some(3), Some(6), 1).unwrap();
        assert!(!input.may_share_memory(&out));

        NdArray::reset_snapshot_count_for_test();
        unary_ufunc_into(UnaryOp::Negative, &input, &out).unwrap();
        // SharedBuffer locks at allocation scope, so disjoint views still need
        // one input snapshot before the output can be mutated.
        assert_eq!(NdArray::snapshot_count_for_test(), 1);
        assert_eq!(arr_items(&owner), vec![1.0, 2.0, 3.0, -1.0, -2.0, -3.0]);
    }

    #[test]
    fn inplace_spectrum_gain_skips_only_safe_snapshots() {
        let bins = arr_1d(&[99., 2., -3., 4., 98.]);
        let part = bins.slice_axis(0, Some(1), Some(4), 1).unwrap();
        let gain = arr_1d(&[1., 0.5, -2.]);
        NdArray::reset_snapshot_count_for_test();
        binary_ufunc_into(BinaryOp::Multiply, &part, &gain, &part).unwrap();
        assert_eq!(NdArray::snapshot_count_for_test(), 0);
        assert_eq!(arr_items(&bins), vec![99., 2., -1.5, -8., 98.]);
        let shifted = bins.slice_axis(0, Some(0), Some(3), 1).unwrap();
        NdArray::reset_snapshot_count_for_test();
        binary_ufunc_into(BinaryOp::Multiply, &part, &shifted, &part).unwrap();
        assert_eq!(NdArray::snapshot_count_for_test(), 1);
        assert_eq!(arr_items(&bins), vec![99., 198., -3., 12., 98.]);
    }

    #[test]
    fn test_binary_ufunc_into_disjoint_views_of_one_storage_remain_correct() {
        let owner = arr_1d(&[1.0, 2.0, 3.0, 99.0, 99.0, 99.0]);
        let input = owner.slice_axis(0, Some(0), Some(3), 1).unwrap();
        let out = owner.slice_axis(0, Some(3), Some(6), 1).unwrap();
        let rhs = arr_1d(&[10.0, 20.0, 30.0]);
        assert!(!input.may_share_memory(&out));

        NdArray::reset_snapshot_count_for_test();
        binary_ufunc_into(BinaryOp::Add, &input, &rhs, &out).unwrap();
        // SharedBuffer has allocation-wide locking, so one source snapshot is
        // still required even though touched byte bounds are disjoint.
        assert_eq!(NdArray::snapshot_count_for_test(), 1);
        assert_eq!(arr_items(&owner), vec![1.0, 2.0, 3.0, 11.0, 22.0, 33.0]);
    }

    #[test]
    fn test_unary_and_binary_out_may_alias_inputs() {
        let unary = arr_1d(&[1.0, -2.0, 3.0]);
        unary_ufunc_into(UnaryOp::Negative, &unary, &unary).unwrap();
        assert_eq!(arr_items(&unary), vec![-1.0, 2.0, -3.0]);

        let binary = arr_1d(&[1.0, 2.0, 3.0]);
        binary_ufunc_into(BinaryOp::Add, &binary, &binary, &binary).unwrap();
        assert_eq!(arr_items(&binary), vec![2.0, 4.0, 6.0]);
    }

    #[test]
    fn test_binary_inplace_same_array_uses_original_values() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        binary_ufunc_inplace(BinaryOp::Add, &a, &a).unwrap();
        assert_eq!(arr_items(&a), vec![2.0, 4.0, 6.0]);
    }

    #[test]
    fn test_opposite_operand_order_completes_without_lock_cycle() {
        use std::sync::{mpsc, Arc};
        use std::time::Duration;

        let a = Arc::new(arr_1d(&[1.0, 2.0, 3.0]));
        let b = Arc::new(arr_1d(&[10.0, 20.0, 30.0]));
        let (tx, rx) = mpsc::channel();

        for reverse in [false, true] {
            let a = Arc::clone(&a);
            let b = Arc::clone(&b);
            let tx = tx.clone();
            std::thread::spawn(move || {
                let result = if reverse {
                    binary_ufunc(BinaryOp::Add, &b, &a)
                } else {
                    binary_ufunc(BinaryOp::Add, &a, &b)
                };
                let _ = tx.send(result.map(|array| arr_items(&array)));
            });
        }
        drop(tx);

        for _ in 0..2 {
            let values = rx
                .recv_timeout(Duration::from_secs(2))
                .expect("opposite-order ufunc should not deadlock")
                .unwrap();
            assert_eq!(values, vec![11.0, 22.0, 33.0]);
        }
    }

    #[test]
    fn inplace_gains_lock_opposite_operands_in_storage_order() {
        use std::sync::{Arc, Barrier};
        let a = Arc::new(arr_1d(&[1.; 256]));
        let b = Arc::new(arr_1d(&[1.; 256]));
        let barrier = Arc::new(Barrier::new(2));
        let (tx, rx) = std::sync::mpsc::channel();
        for (left, right) in [(a.clone(), b.clone()), (b, a)] {
            let barrier = barrier.clone();
            let done = tx.clone();
            std::thread::spawn(move || {
                barrier.wait();
                for _ in 0..64 {
                    binary_ufunc_into(BinaryOp::Multiply, &left, &right, &left).unwrap();
                }
                done.send(()).unwrap();
            });
        }
        drop(tx);
        for _ in 0..2 {
            rx.recv_timeout(std::time::Duration::from_secs(2)).unwrap();
        }
    }

    #[test]
    fn test_opposite_read_write_roles_complete_without_lock_cycle() {
        use std::sync::{mpsc, Arc, Barrier};
        use std::time::Duration;

        let a = Arc::new(
            NdArray::from_f64_vec(&vec![1.0; 100_000], &[100_000], DType::Float64).unwrap(),
        );
        let b = Arc::new(
            NdArray::from_f64_vec(&vec![2.0; 100_000], &[100_000], DType::Float64).unwrap(),
        );
        let c = Arc::new(NdArray::zeros(&[100_000], DType::Float64));
        let barrier = Arc::new(Barrier::new(2));
        let (tx, rx) = mpsc::channel();

        {
            let (a, b, c) = (Arc::clone(&a), Arc::clone(&b), Arc::clone(&c));
            let barrier = Arc::clone(&barrier);
            let tx = tx.clone();
            std::thread::spawn(move || {
                barrier.wait();
                let _ = tx.send(binary_ufunc_into(BinaryOp::Add, &a, &b, &c));
            });
        }
        {
            let (a, b, c) = (Arc::clone(&a), Arc::clone(&b), Arc::clone(&c));
            let barrier = Arc::clone(&barrier);
            let tx = tx.clone();
            std::thread::spawn(move || {
                barrier.wait();
                let _ = tx.send(binary_ufunc_into(BinaryOp::Add, &c, &b, &a));
            });
        }
        drop(tx);

        for _ in 0..2 {
            rx.recv_timeout(Duration::from_secs(2))
                .expect("opposite read/write roles should not deadlock")
                .unwrap();
        }
    }

    // -- where_ternary tests --

    #[test]
    fn test_where_basic() {
        let cond = NdArray::from_f64_vec(&[1.0, 0.0, 1.0, 0.0], &[4], DType::Bool).unwrap();
        let x = arr_1d(&[10.0, 20.0, 30.0, 40.0]);
        let y = arr_1d(&[1.0, 2.0, 3.0, 4.0]);
        let r = where_ternary(&cond, &x, &y).unwrap();
        assert_eq!(arr_items(&r), vec![10.0, 2.0, 30.0, 4.0]);
    }

    #[test]
    fn test_where_broadcast() {
        // cond (4,), x (4,), y scalar (1,) -> (4,)
        let cond = NdArray::from_f64_vec(&[1.0, 0.0, 1.0, 0.0], &[4], DType::Bool).unwrap();
        let x = arr_1d(&[10.0, 20.0, 30.0, 40.0]);
        let y = NdArray::from_f64_vec(&[0.0], &[1], DType::Float64).unwrap();
        let r = where_ternary(&cond, &x, &y).unwrap();
        assert_eq!(arr_items(&r), vec![10.0, 0.0, 30.0, 0.0]);
    }

    #[test]
    fn test_where_2d_broadcast() {
        // cond (2,3), x (3,), y (1,) -> (2,3)
        let cond =
            NdArray::from_f64_vec(&[1.0, 0.0, 1.0, 0.0, 1.0, 0.0], &[2, 3], DType::Bool).unwrap();
        let x = arr_1d(&[10.0, 20.0, 30.0]);
        let y = NdArray::from_f64_vec(&[-1.0], &[1], DType::Float64).unwrap();
        let r = where_ternary(&cond, &x, &y).unwrap();
        assert_eq!(r.shape(), &[2, 3]);
        assert_eq!(arr_items(&r), vec![10.0, -1.0, 30.0, -1.0, 20.0, -1.0]);
    }

    #[test]
    fn test_where_0d() {
        let cond = NdArray::from_f64_vec(&[1.0], &[], DType::Bool).unwrap();
        let x = NdArray::from_f64_vec(&[42.0], &[], DType::Float64).unwrap();
        let y = NdArray::from_f64_vec(&[99.0], &[], DType::Float64).unwrap();
        let r = where_ternary(&cond, &x, &y).unwrap();
        assert_eq!(r.ndim(), 0);
        assert_eq!(arr_items(&r), vec![42.0]);

        let cond_f = NdArray::from_f64_vec(&[0.0], &[], DType::Bool).unwrap();
        let r2 = where_ternary(&cond_f, &x, &y).unwrap();
        assert_eq!(arr_items(&r2), vec![99.0]);
    }

    #[test]
    fn test_where_dtype_promotion() {
        let cond = NdArray::from_f64_vec(&[1.0, 0.0], &[2], DType::Bool).unwrap();
        let x = NdArray::from_f64_vec(&[1.0, 2.0], &[2], DType::Int32).unwrap();
        let y = NdArray::from_f64_vec(&[0.5, 1.5], &[2], DType::Float64).unwrap();
        let r = where_ternary(&cond, &x, &y).unwrap();
        assert_eq!(r.dtype(), DType::Float64);
        assert_eq!(arr_items(&r), vec![1.0, 1.5]);
    }

    #[test]
    fn test_where_non_bool_cond_rejected() {
        let cond = arr_1d(&[1.0, 0.0]);
        let x = arr_1d(&[10.0, 20.0]);
        let y = arr_1d(&[1.0, 2.0]);
        assert!(where_ternary(&cond, &x, &y).is_err());
    }

    #[test]
    fn test_where_empty() {
        let cond = NdArray::from_f64_vec(&[], &[0], DType::Bool).unwrap();
        let x = NdArray::zeros(&[0], DType::Float64);
        let y = NdArray::zeros(&[0], DType::Float64);
        let r = where_ternary(&cond, &x, &y).unwrap();
        assert_eq!(r.shape(), &[0]);
        assert_eq!(r.size(), 0);
    }

    #[test]
    fn test_where_nan_propagates() {
        let cond = NdArray::from_f64_vec(&[1.0, 0.0], &[2], DType::Bool).unwrap();
        let x = arr_1d(&[f64::NAN, 2.0]);
        let y = arr_1d(&[3.0, f64::NAN]);
        let r = where_ternary(&cond, &x, &y).unwrap();
        let items = arr_items(&r);
        assert!(items[0].is_nan()); // selected NaN from x
        assert!(items[1].is_nan()); // selected NaN from y
    }

    // -- clip tests --

    #[test]
    fn test_clip_both_bounds() {
        let a = arr_1d(&[1.0, 5.0, 10.0, -3.0, 7.0]);
        let r = clip(&a, Some(0.0), Some(8.0)).unwrap();
        assert_eq!(arr_items(&r), vec![1.0, 5.0, 8.0, 0.0, 7.0]);
    }

    #[test]
    fn test_clip_min_only() {
        let a = arr_1d(&[-5.0, 0.0, 5.0]);
        let r = clip(&a, Some(0.0), None).unwrap();
        assert_eq!(arr_items(&r), vec![0.0, 0.0, 5.0]);
    }

    #[test]
    fn test_clip_max_only() {
        let a = arr_1d(&[-5.0, 0.0, 5.0]);
        let r = clip(&a, None, Some(0.0)).unwrap();
        assert_eq!(arr_items(&r), vec![-5.0, 0.0, 0.0]);
    }

    #[test]
    fn test_clip_no_bounds_rejected() {
        let a = arr_1d(&[1.0]);
        assert!(clip(&a, None, None).is_err());
    }

    #[test]
    fn test_clip_0d() {
        let a = NdArray::from_f64_vec(&[5.0], &[], DType::Float64).unwrap();
        let r = clip(&a, Some(0.0), Some(3.0)).unwrap();
        assert_eq!(r.ndim(), 0);
        assert_eq!(arr_items(&r), vec![3.0]);
    }

    #[test]
    fn test_clip_preserves_dtype() {
        let a = NdArray::from_f64_vec(&[1.0, 100.0, 200.0], &[3], DType::Int32).unwrap();
        let r = clip(&a, Some(0.0), Some(150.0)).unwrap();
        assert_eq!(r.dtype(), DType::Int32);
        assert_eq!(arr_items(&r), vec![1.0, 100.0, 150.0]);
    }

    #[test]
    fn test_clip_nan_passthrough() {
        // NaN compares as false with < and >, so NaN passes through
        let a = arr_1d(&[f64::NAN, 1.0, 5.0]);
        let r = clip(&a, Some(0.0), Some(3.0)).unwrap();
        let items = arr_items(&r);
        assert!(items[0].is_nan());
        assert_eq!(items[1], 1.0);
        assert_eq!(items[2], 3.0);
    }

    #[test]
    fn test_clip_on_sliced() {
        let a = NdArray::arange(0.0, 10.0, 1.0, DType::Float64).unwrap();
        let s = a.slice_axis(0, Some(2), Some(7), 1).unwrap(); // [2,3,4,5,6]
        let r = clip(&s, Some(3.0), Some(5.0)).unwrap();
        assert_eq!(arr_items(&r), vec![3.0, 3.0, 4.0, 5.0, 5.0]);
    }

    #[test]
    fn test_clip_empty() {
        let a = NdArray::zeros(&[0], DType::Float64);
        let r = clip(&a, Some(0.0), Some(1.0)).unwrap();
        assert_eq!(r.shape(), &[0]);
        assert_eq!(r.size(), 0);
    }

    // -- where_ternary on transposed (non-contiguous) inputs --

    #[test]
    fn test_where_transposed_condition() {
        // cond = [[1,0],[0,1]].T = [[1,0],[0,1]] (symmetric, but strides differ)
        let cond = NdArray::from_f64_vec(&[1.0, 0.0, 0.0, 1.0], &[2, 2], DType::Bool).unwrap();
        let cond_t = cond.transpose();
        let x = NdArray::from_f64_vec(&[10.0, 20.0, 30.0, 40.0], &[2, 2], DType::Float64).unwrap();
        let y = NdArray::zeros(&[2, 2], DType::Float64);
        let r = where_ternary(&cond_t, &x, &y).unwrap();
        assert_eq!(r.shape(), &[2, 2]);
        assert_eq!(arr_items(&r), vec![10.0, 0.0, 0.0, 40.0]);
    }

    #[test]
    fn test_where_transposed_x_y() {
        // x = [[1,2],[3,4]].T = [[1,3],[2,4]], y = [[10,20],[30,40]].T = [[10,30],[20,40]]
        let cond = NdArray::from_f64_vec(&[1.0, 0.0, 1.0, 0.0], &[2, 2], DType::Bool).unwrap();
        let x = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let y = NdArray::from_f64_vec(&[10.0, 20.0, 30.0, 40.0], &[2, 2], DType::Float64).unwrap();
        let r = where_ternary(&cond, &x.transpose(), &y.transpose()).unwrap();
        assert_eq!(r.shape(), &[2, 2]);
        // x.T = [[1,3],[2,4]], y.T = [[10,30],[20,40]]
        // cond[0,0]=1 → x.T[0,0]=1, cond[0,1]=0 → y.T[0,1]=30
        // cond[1,0]=1 → x.T[1,0]=2, cond[1,1]=0 → y.T[1,1]=40
        assert_eq!(arr_items(&r), vec![1.0, 30.0, 2.0, 40.0]);
    }

    // -- clip on transposed (non-contiguous) 2D array --

    #[test]
    fn test_clip_on_transposed_2d() {
        // a = [[1,10],[5,-3]].T = [[1,5],[10,-3]]
        let a = NdArray::from_f64_vec(&[1.0, 10.0, 5.0, -3.0], &[2, 2], DType::Float64).unwrap();
        let t = a.transpose();
        let r = clip(&t, Some(0.0), Some(8.0)).unwrap();
        assert_eq!(r.shape(), &[2, 2]);
        // t = [[1,5],[10,-3]], clipped to [0,8] → [[1,5],[8,0]]
        assert_eq!(arr_items(&r), vec![1.0, 5.0, 8.0, 0.0]);
    }

    // -- All CompareOp variants (B.3: every variant must be explicitly tested) --

    #[test]
    fn test_compare_not_equal() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let b = arr_1d(&[1.0, 0.0, 3.0]);
        let c = compare_ufunc(CompareOp::NotEqual, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Bool);
        assert_eq!(arr_items(&c), vec![0.0, 1.0, 0.0]);
    }

    #[test]
    fn test_compare_less_equal() {
        let a = arr_1d(&[1.0, 2.0, 3.0]);
        let b = arr_1d(&[2.0, 2.0, 2.0]);
        let c = compare_ufunc(CompareOp::LessEqual, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Bool);
        // 1<=2, 2<=2, 3<=2 → [1,1,0]
        assert_eq!(arr_items(&c), vec![1.0, 1.0, 0.0]);
    }

    #[test]
    fn test_compare_greater() {
        let a = arr_1d(&[1.0, 5.0, 3.0]);
        let b = arr_1d(&[2.0, 3.0, 3.0]);
        let c = compare_ufunc(CompareOp::Greater, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Bool);
        // 1>2, 5>3, 3>3 → [0,1,0]
        assert_eq!(arr_items(&c), vec![0.0, 1.0, 0.0]);
    }

    #[test]
    fn test_compare_greater_equal() {
        let a = arr_1d(&[1.0, 5.0, 3.0]);
        let b = arr_1d(&[2.0, 3.0, 3.0]);
        let c = compare_ufunc(CompareOp::GreaterEqual, &a, &b).unwrap();
        assert_eq!(c.dtype(), DType::Bool);
        // 1>=2, 5>=3, 3>=3 → [0,1,1]
        assert_eq!(arr_items(&c), vec![0.0, 1.0, 1.0]);
    }

    // -- Binary ufunc broadcasting with >2 dimensions (B.3) --

    #[test]
    fn test_binary_broadcast_3d() {
        // shape (2,1,3) + (1,4,3) → (2,4,3), all ones → result = 2
        let data_a = vec![1.0f64; 2 * 1 * 3];
        let data_b = vec![1.0f64; 1 * 4 * 3];
        let a = NdArray::from_f64_vec(&data_a, &[2, 1, 3], DType::Float64).unwrap();
        let b = NdArray::from_f64_vec(&data_b, &[1, 4, 3], DType::Float64).unwrap();
        let c = binary_ufunc(BinaryOp::Add, &a, &b).unwrap();
        assert_eq!(c.shape(), &[2, 4, 3]);
        assert_eq!(c.size(), 24);
        for v in arr_items(&c) {
            assert_eq!(v, 2.0);
        }
    }

    #[test]
    fn test_binary_broadcast_4d() {
        // shape (2,1,1,3) + (1,1,4,3) → (2,1,4,3), all ones → result = 2
        let data_a = vec![1.0f64; 2 * 1 * 1 * 3];
        let data_b = vec![1.0f64; 1 * 1 * 4 * 3];
        let a = NdArray::from_f64_vec(&data_a, &[2, 1, 1, 3], DType::Float64).unwrap();
        let b = NdArray::from_f64_vec(&data_b, &[1, 1, 4, 3], DType::Float64).unwrap();
        let c = binary_ufunc(BinaryOp::Multiply, &a, &b).unwrap();
        assert_eq!(c.shape(), &[2, 1, 4, 3]);
        assert_eq!(c.size(), 24);
        for v in arr_items(&c) {
            assert_eq!(v, 1.0);
        }
    }
}
