// FFT module using rustfft for O(n log n) transforms.
// Uses thread-local cached planner and scratch buffers to avoid per-call allocation.
// Complex-FFT buffers (work_buf + scratch) are grouped into FftBufs to reduce TLS
// accesses from 2 per call to 1. Plans/planners stay separate because
// `entry().or_insert_with()` would need a simultaneous borrow of planner.

use crate::error::{NdarxError, NdarxResult};
use crate::shape::{allocation_error, checked_allocation_nbytes, try_zeroed_vec};
use realfft::{ComplexToReal, RealFftPlanner, RealToComplex};
use rustfft::{num_complex::Complex, Fft, FftPlanner};
use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::Arc;

const MAX_CACHED_FFT_PLANS_PER_FAMILY: usize = 32;
const MAX_RETAINED_FFT_BUFFER_BYTES: usize = 16 * 1024 * 1024;

fn release_oversized_buffer<T>(buffer: &mut Vec<T>) {
    if buffer
        .capacity()
        .checked_mul(std::mem::size_of::<T>())
        .is_none_or(|bytes| bytes > MAX_RETAINED_FFT_BUFFER_BYTES)
    {
        *buffer = Vec::new();
    }
}

fn try_resize_zeroed<T>(buffer: &mut Vec<T>, len: usize, value: T, context: &str) -> NdarxResult<()>
where
    T: Clone,
{
    let nbytes = checked_allocation_nbytes(&[len], std::mem::size_of::<T>(), context)?;
    if len > buffer.len() {
        buffer
            .try_reserve_exact(len - buffer.len())
            .map_err(|error| allocation_error(context, nbytes, error))?;
    }
    buffer.resize(len, value);
    Ok(())
}

struct FftBufs {
    scratch: Vec<Complex<f64>>,
    work_buf: Vec<Complex<f64>>,
}

struct RfftBufs {
    forward_scratch: Vec<Complex<f64>>,
    inverse_scratch: Vec<Complex<f64>>,
    real_work: Vec<f64>,
    complex_work: Vec<Complex<f64>>,
    real_out_work: Vec<f64>,
}

thread_local! {
    static FFT_PLANNER: RefCell<FftPlanner<f64>> = RefCell::new(FftPlanner::new());
    static FFT_FORWARD_PLANS: RefCell<HashMap<usize, Arc<dyn Fft<f64>>>> = RefCell::new(HashMap::new());
    static FFT_INVERSE_PLANS: RefCell<HashMap<usize, Arc<dyn Fft<f64>>>> = RefCell::new(HashMap::new());
    static FFT_BUFS: RefCell<FftBufs> = RefCell::new(FftBufs {
        scratch: Vec::new(),
        work_buf: Vec::new(),
    });
    static RFFT_PLANNER: RefCell<RealFftPlanner<f64>> = RefCell::new(RealFftPlanner::new());
    static RFFT_FORWARD_PLANS: RefCell<HashMap<usize, Arc<dyn RealToComplex<f64>>>> = RefCell::new(HashMap::new());
    static RFFT_INVERSE_PLANS: RefCell<HashMap<usize, Arc<dyn ComplexToReal<f64>>>> = RefCell::new(HashMap::new());
    static RFFT_BUFS: RefCell<RfftBufs> = RefCell::new(RfftBufs {
        forward_scratch: Vec::new(),
        inverse_scratch: Vec::new(),
        real_work: Vec::new(),
        complex_work: Vec::new(),
        real_out_work: Vec::new(),
    });
}

fn fft_forward_plan(n: usize) -> Arc<dyn Fft<f64>> {
    if let Some(existing) = FFT_FORWARD_PLANS.with(|plans| plans.borrow().get(&n).cloned()) {
        return existing;
    }
    if FFT_FORWARD_PLANS.with(|plans| plans.borrow().len() >= MAX_CACHED_FFT_PLANS_PER_FAMILY) {
        FFT_FORWARD_PLANS.with(|plans| plans.borrow_mut().clear());
        FFT_INVERSE_PLANS.with(|plans| plans.borrow_mut().clear());
        FFT_PLANNER.with(|planner| *planner.borrow_mut() = FftPlanner::new());
    }
    let planned = FFT_PLANNER.with(|planner| planner.borrow_mut().plan_fft_forward(n));
    FFT_FORWARD_PLANS.with(|plans| plans.borrow_mut().insert(n, planned.clone()));
    planned
}

fn fft_inverse_plan(n: usize) -> Arc<dyn Fft<f64>> {
    if let Some(existing) = FFT_INVERSE_PLANS.with(|plans| plans.borrow().get(&n).cloned()) {
        return existing;
    }
    if FFT_INVERSE_PLANS.with(|plans| plans.borrow().len() >= MAX_CACHED_FFT_PLANS_PER_FAMILY) {
        FFT_FORWARD_PLANS.with(|plans| plans.borrow_mut().clear());
        FFT_INVERSE_PLANS.with(|plans| plans.borrow_mut().clear());
        FFT_PLANNER.with(|planner| *planner.borrow_mut() = FftPlanner::new());
    }
    let planned = FFT_PLANNER.with(|planner| planner.borrow_mut().plan_fft_inverse(n));
    FFT_INVERSE_PLANS.with(|plans| plans.borrow_mut().insert(n, planned.clone()));
    planned
}

fn rfft_forward_plan(n: usize) -> Arc<dyn RealToComplex<f64>> {
    if let Some(existing) = RFFT_FORWARD_PLANS.with(|plans| plans.borrow().get(&n).cloned()) {
        return existing;
    }
    if RFFT_FORWARD_PLANS.with(|plans| plans.borrow().len() >= MAX_CACHED_FFT_PLANS_PER_FAMILY) {
        RFFT_FORWARD_PLANS.with(|plans| plans.borrow_mut().clear());
        RFFT_INVERSE_PLANS.with(|plans| plans.borrow_mut().clear());
        RFFT_PLANNER.with(|planner| *planner.borrow_mut() = RealFftPlanner::new());
    }
    let planned = RFFT_PLANNER.with(|planner| planner.borrow_mut().plan_fft_forward(n));
    RFFT_FORWARD_PLANS.with(|plans| plans.borrow_mut().insert(n, planned.clone()));
    planned
}

fn rfft_inverse_plan(n: usize) -> Arc<dyn ComplexToReal<f64>> {
    if let Some(existing) = RFFT_INVERSE_PLANS.with(|plans| plans.borrow().get(&n).cloned()) {
        return existing;
    }
    if RFFT_INVERSE_PLANS.with(|plans| plans.borrow().len() >= MAX_CACHED_FFT_PLANS_PER_FAMILY) {
        RFFT_FORWARD_PLANS.with(|plans| plans.borrow_mut().clear());
        RFFT_INVERSE_PLANS.with(|plans| plans.borrow_mut().clear());
        RFFT_PLANNER.with(|planner| *planner.borrow_mut() = RealFftPlanner::new());
    }
    let planned = RFFT_PLANNER.with(|planner| planner.borrow_mut().plan_fft_inverse(n));
    RFFT_INVERSE_PLANS.with(|plans| plans.borrow_mut().insert(n, planned.clone()));
    planned
}

/// Compute 1-D forward FFT on interleaved (real, imag) pairs.
/// Input: real[n], imag[n]. Output: (real[n], imag[n]).
pub fn fft_1d_into(
    real_in: &[f64],
    imag_in: &[f64],
    out_real: &mut [f64],
    out_imag: &mut [f64],
) -> NdarxResult<()> {
    let n = real_in.len();
    if n != imag_in.len() {
        return Err(NdarxError::ValueError(
            "fft_1d_into: real and imag length mismatch".to_string(),
        ));
    }
    if out_real.len() != n || out_imag.len() != n {
        return Err(NdarxError::ValueError(format!(
            "fft_1d_into: output length mismatch, expected {n}, got {}/{}",
            out_real.len(),
            out_imag.len()
        )));
    }
    if n == 0 {
        return Ok(());
    }

    checked_allocation_nbytes(&[n], std::mem::size_of::<Complex<f64>>(), "fft_1d work")?;

    let fft = fft_forward_plan(n);
    FFT_BUFS.with(|bufs| {
        let mut b = bufs.borrow_mut();
        let FftBufs { work_buf, scratch } = &mut *b;
        try_resize_zeroed(work_buf, n, Complex::new(0.0, 0.0), "fft_1d work")?;
        for i in 0..n {
            work_buf[i] = Complex::new(real_in[i], imag_in[i]);
        }

        let scratch_len = fft.get_inplace_scratch_len();
        try_resize_zeroed(
            scratch,
            scratch_len,
            Complex::new(0.0, 0.0),
            "fft_1d scratch",
        )?;
        fft.process_with_scratch(work_buf, scratch);

        for i in 0..n {
            out_real[i] = work_buf[i].re;
            out_imag[i] = work_buf[i].im;
        }
        release_oversized_buffer(work_buf);
        release_oversized_buffer(scratch);
        Ok(())
    })
}

pub fn fft_1d(real_in: &[f64], imag_in: &[f64]) -> NdarxResult<(Vec<f64>, Vec<f64>)> {
    let n = real_in.len();
    if n != imag_in.len() {
        return Err(NdarxError::ValueError(
            "fft_1d: real and imag length mismatch".to_string(),
        ));
    }
    if n == 0 {
        return Ok((vec![], vec![]));
    }

    let mut out_real = try_zeroed_vec(n, "fft_1d real output")?;
    let mut out_imag = try_zeroed_vec(n, "fft_1d imaginary output")?;
    fft_1d_into(real_in, imag_in, &mut out_real, &mut out_imag)?;
    Ok((out_real, out_imag))
}

/// Compute 1-D inverse FFT.
/// Input: real[n], imag[n]. Output: (real[n], imag[n]) scaled by 1/n.
pub fn ifft_1d_into(
    real_in: &[f64],
    imag_in: &[f64],
    out_real: &mut [f64],
    out_imag: &mut [f64],
) -> NdarxResult<()> {
    let n = real_in.len();
    if n != imag_in.len() {
        return Err(NdarxError::ValueError(
            "ifft_1d_into: real and imag length mismatch".to_string(),
        ));
    }
    if out_real.len() != n || out_imag.len() != n {
        return Err(NdarxError::ValueError(format!(
            "ifft_1d_into: output length mismatch, expected {n}, got {}/{}",
            out_real.len(),
            out_imag.len()
        )));
    }
    if n == 0 {
        return Ok(());
    }

    checked_allocation_nbytes(&[n], std::mem::size_of::<Complex<f64>>(), "ifft_1d work")?;

    let fft = fft_inverse_plan(n);
    FFT_BUFS.with(|bufs| {
        let mut b = bufs.borrow_mut();
        let FftBufs { work_buf, scratch } = &mut *b;
        try_resize_zeroed(work_buf, n, Complex::new(0.0, 0.0), "ifft_1d work")?;
        for i in 0..n {
            work_buf[i] = Complex::new(real_in[i], imag_in[i]);
        }

        let scratch_len = fft.get_inplace_scratch_len();
        try_resize_zeroed(
            scratch,
            scratch_len,
            Complex::new(0.0, 0.0),
            "ifft_1d scratch",
        )?;
        fft.process_with_scratch(work_buf, scratch);

        let scale = 1.0 / n as f64;
        for i in 0..n {
            out_real[i] = work_buf[i].re * scale;
            out_imag[i] = work_buf[i].im * scale;
        }
        release_oversized_buffer(work_buf);
        release_oversized_buffer(scratch);
        Ok(())
    })
}

pub fn ifft_1d(real_in: &[f64], imag_in: &[f64]) -> NdarxResult<(Vec<f64>, Vec<f64>)> {
    let n = real_in.len();
    if n != imag_in.len() {
        return Err(NdarxError::ValueError(
            "ifft_1d: real and imag length mismatch".to_string(),
        ));
    }
    if n == 0 {
        return Ok((vec![], vec![]));
    }

    let mut out_real = try_zeroed_vec(n, "ifft_1d real output")?;
    let mut out_imag = try_zeroed_vec(n, "ifft_1d imaginary output")?;
    ifft_1d_into(real_in, imag_in, &mut out_real, &mut out_imag)?;
    Ok((out_real, out_imag))
}

/// Real-input FFT: compute FFT of real data, returning n/2+1 complex coefficients.
/// Uses `realfft` with cached plans/scratch for reduced work vs complex FFT path.
pub fn rfft_1d_into(
    real_in: &[f64],
    out_real: &mut [f64],
    out_imag: &mut [f64],
) -> NdarxResult<()> {
    let n = real_in.len();
    if n == 0 {
        if out_real.is_empty() && out_imag.is_empty() {
            return Ok(());
        }
        return Err(NdarxError::ValueError(
            "rfft_1d_into: output must be empty when input is empty".to_string(),
        ));
    }

    let spec_len = n / 2 + 1;
    if out_real.len() != spec_len || out_imag.len() != spec_len {
        return Err(NdarxError::ValueError(format!(
            "rfft_1d_into: output length mismatch, expected {spec_len}, got {}/{}",
            out_real.len(),
            out_imag.len()
        )));
    }

    checked_allocation_nbytes(&[n], std::mem::size_of::<f64>(), "rfft_1d real work")?;
    checked_allocation_nbytes(
        &[spec_len],
        std::mem::size_of::<Complex<f64>>(),
        "rfft_1d complex work",
    )?;

    let plan = rfft_forward_plan(n);
    let required_scratch = plan.get_scratch_len();

    RFFT_BUFS.with(|bufs| {
        let mut b = bufs.borrow_mut();
        let RfftBufs {
            real_work,
            complex_work,
            forward_scratch,
            ..
        } = &mut *b;
        try_resize_zeroed(real_work, n, 0.0, "rfft_1d real work")?;
        real_work[..n].copy_from_slice(real_in);
        try_resize_zeroed(
            complex_work,
            spec_len,
            Complex::new(0.0, 0.0),
            "rfft_1d complex work",
        )?;
        try_resize_zeroed(
            forward_scratch,
            required_scratch,
            Complex::new(0.0, 0.0),
            "rfft_1d scratch",
        )?;

        plan.process_with_scratch(
            &mut real_work[..n],
            &mut complex_work[..spec_len],
            forward_scratch,
        )
        .map_err(|e| NdarxError::InternalError(format!("rfft_1d failed: {e}")))?;

        for i in 0..spec_len {
            out_real[i] = complex_work[i].re;
            out_imag[i] = complex_work[i].im;
        }
        release_oversized_buffer(real_work);
        release_oversized_buffer(complex_work);
        release_oversized_buffer(forward_scratch);
        Ok(())
    })
}

/// Real-input forward FFT returning full complex spectrum (length n).
/// Uses realfft and reconstructs the redundant upper half via Hermitian symmetry.
pub fn fft_real_1d_into(
    real_in: &[f64],
    out_real: &mut [f64],
    out_imag: &mut [f64],
) -> NdarxResult<()> {
    let n = real_in.len();
    if out_real.len() != n || out_imag.len() != n {
        return Err(NdarxError::ValueError(format!(
            "fft_real_1d_into: output length mismatch, expected {n}, got {}/{}",
            out_real.len(),
            out_imag.len()
        )));
    }
    if n == 0 {
        return Ok(());
    }

    let spec_len = n / 2 + 1;
    checked_allocation_nbytes(&[n], std::mem::size_of::<f64>(), "fft_real_1d real work")?;
    checked_allocation_nbytes(
        &[spec_len],
        std::mem::size_of::<Complex<f64>>(),
        "fft_real_1d complex work",
    )?;
    let plan = rfft_forward_plan(n);
    let required_scratch = plan.get_scratch_len();

    RFFT_BUFS.with(|bufs| {
        let mut b = bufs.borrow_mut();
        let RfftBufs {
            real_work,
            complex_work,
            forward_scratch,
            ..
        } = &mut *b;
        try_resize_zeroed(real_work, n, 0.0, "fft_real_1d real work")?;
        real_work[..n].copy_from_slice(real_in);
        try_resize_zeroed(
            complex_work,
            spec_len,
            Complex::new(0.0, 0.0),
            "fft_real_1d complex work",
        )?;
        try_resize_zeroed(
            forward_scratch,
            required_scratch,
            Complex::new(0.0, 0.0),
            "fft_real_1d scratch",
        )?;

        plan.process_with_scratch(
            &mut real_work[..n],
            &mut complex_work[..spec_len],
            forward_scratch,
        )
        .map_err(|e| NdarxError::InternalError(format!("fft_real_1d_into failed: {e}")))?;

        for k in 0..spec_len {
            out_real[k] = complex_work[k].re;
            out_imag[k] = complex_work[k].im;
        }
        out_imag[0] = 0.0;
        if (n & 1) == 0 {
            out_imag[n / 2] = 0.0;
        }

        for k in (n / 2 + 1)..n {
            let mirror = n - k;
            out_real[k] = out_real[mirror];
            out_imag[k] = -out_imag[mirror];
        }
        release_oversized_buffer(real_work);
        release_oversized_buffer(complex_work);
        release_oversized_buffer(forward_scratch);
        Ok(())
    })
}

pub fn rfft_1d(real_in: &[f64]) -> NdarxResult<(Vec<f64>, Vec<f64>)> {
    let n = real_in.len();
    if n == 0 {
        return Ok((vec![], vec![]));
    }
    let spec_len = n / 2 + 1;

    let mut out_real = try_zeroed_vec(spec_len, "rfft_1d real output")?;
    let mut out_imag = try_zeroed_vec(spec_len, "rfft_1d imaginary output")?;
    rfft_1d_into(real_in, &mut out_real, &mut out_imag)?;
    Ok((out_real, out_imag))
}

/// Inverse real FFT: from n/2+1 complex coefficients, reconstruct n real values.
pub fn irfft_1d_into(real_in: &[f64], imag_in: &[f64], out: &mut [f64]) -> NdarxResult<()> {
    if real_in.len() != imag_in.len() {
        return Err(NdarxError::ValueError(
            "irfft_1d_into: real and imag length mismatch".to_string(),
        ));
    }
    let n = out.len();
    if n == 0 {
        if real_in.is_empty() {
            return Ok(());
        }
        return Err(NdarxError::ValueError(
            "irfft_1d_into: expected empty frequency bins for n=0".to_string(),
        ));
    }

    let expected = n / 2 + 1;
    if real_in.len() != expected {
        return Err(NdarxError::ValueError(format!(
            "irfft_1d_into: expected {expected} frequency bins for n={n}, got {}",
            real_in.len()
        )));
    }

    checked_allocation_nbytes(&[n], std::mem::size_of::<f64>(), "irfft_1d real work")?;
    checked_allocation_nbytes(
        &[expected],
        std::mem::size_of::<Complex<f64>>(),
        "irfft_1d complex work",
    )?;

    let plan = rfft_inverse_plan(n);
    let required_scratch = plan.get_scratch_len();

    RFFT_BUFS.with(|bufs| {
        let mut b = bufs.borrow_mut();
        let RfftBufs {
            complex_work,
            real_out_work,
            inverse_scratch,
            ..
        } = &mut *b;
        try_resize_zeroed(
            complex_work,
            expected,
            Complex::new(0.0, 0.0),
            "irfft_1d complex work",
        )?;
        for i in 0..expected {
            complex_work[i] = Complex::new(real_in[i], imag_in[i]);
        }
        try_resize_zeroed(real_out_work, n, 0.0, "irfft_1d real work")?;
        try_resize_zeroed(
            inverse_scratch,
            required_scratch,
            Complex::new(0.0, 0.0),
            "irfft_1d scratch",
        )?;

        plan.process_with_scratch(
            &mut complex_work[..expected],
            &mut real_out_work[..n],
            inverse_scratch,
        )
        .map_err(|e| NdarxError::InternalError(format!("irfft_1d failed: {e}")))?;

        let scale = 1.0 / n as f64;
        for i in 0..n {
            out[i] = real_out_work[i] * scale;
        }
        release_oversized_buffer(complex_work);
        release_oversized_buffer(real_out_work);
        release_oversized_buffer(inverse_scratch);
        Ok(())
    })
}

pub fn irfft_1d(real_in: &[f64], imag_in: &[f64], n: usize) -> NdarxResult<Vec<f64>> {
    if real_in.len() != imag_in.len() {
        return Err(NdarxError::ValueError(
            "irfft_1d: real and imag length mismatch".to_string(),
        ));
    }
    if n == 0 {
        if real_in.is_empty() {
            return Ok(vec![]);
        }
        return Err(NdarxError::ValueError(
            "irfft_1d: expected empty frequency bins for n=0".to_string(),
        ));
    }

    // `n` is supplied independently of the input arrays at adapter
    // boundaries, so reject an oversized output before even validating the
    // expected spectrum length. This keeps hostile requests allocation-free.
    checked_allocation_nbytes(&[n], std::mem::size_of::<f64>(), "irfft_1d output")?;

    let expected = n / 2 + 1;
    if real_in.len() != expected {
        return Err(NdarxError::ValueError(format!(
            "irfft_1d: expected {expected} frequency bins for n={n}, got {}",
            real_in.len()
        )));
    }

    let mut out = try_zeroed_vec(n, "irfft_1d output")?;
    irfft_1d_into(real_in, imag_in, &mut out)?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shape::MAX_ARRAY_BYTES;

    fn approx_eq(a: &[f64], b: &[f64], tol: f64) {
        assert_eq!(a.len(), b.len(), "length mismatch");
        for (i, (&x, &y)) in a.iter().zip(b.iter()).enumerate() {
            assert!(
                (x - y).abs() < tol,
                "index {i}: {x} vs {y} (diff {})",
                (x - y).abs()
            );
        }
    }

    #[test]
    fn test_fft_ifft_roundtrip() {
        let real = vec![1.0, 2.0, 3.0, 4.0];
        let imag = vec![0.0, 0.0, 0.0, 0.0];
        let (fr, fi) = fft_1d(&real, &imag).expect("fft ok");
        let (rr, ri) = ifft_1d(&fr, &fi).expect("ifft ok");
        approx_eq(&rr, &real, 1e-12);
        approx_eq(&ri, &imag, 1e-12);
    }

    #[test]
    fn irfft_zero_length_requires_an_empty_spectrum() {
        assert_eq!(irfft_1d(&[], &[], 0).unwrap(), Vec::<f64>::new());
        assert!(irfft_1d(&[1.0], &[0.0], 0).is_err());
    }

    #[test]
    fn test_rfft_known() {
        let real = vec![1.0, 2.0, 3.0, 4.0];
        let (rr, ri) = rfft_1d(&real).expect("rfft ok");
        // n=4 → output length 3
        assert_eq!(rr.len(), 3);
        assert_eq!(ri.len(), 3);
        // DC component = sum = 10
        assert!((rr[0] - 10.0).abs() < 1e-12);
        assert!(ri[0].abs() < 1e-12);
    }

    #[test]
    fn test_irfft_roundtrip() {
        let real = vec![1.0, 2.0, 3.0, 4.0];
        let (fr, fi) = rfft_1d(&real).expect("rfft ok");
        let reconstructed = irfft_1d(&fr, &fi, 4).expect("irfft ok");
        approx_eq(&reconstructed, &real, 1e-12);
    }

    #[test]
    fn irfft_rejects_oversized_output_before_spectrum_allocation() {
        let first_oversized_len = MAX_ARRAY_BYTES / std::mem::size_of::<f64>() + 1;
        let error = irfft_1d(&[], &[], first_oversized_len)
            .expect_err("oversized output must fail before allocation");
        assert!(error.to_string().contains("temporary per-array limit"));
    }
}
