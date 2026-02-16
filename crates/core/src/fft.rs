// FFT module using rustfft for O(n log n) transforms.
// Uses thread-local cached planner and scratch buffers to avoid per-call allocation.

use crate::error::{NdarxError, NdarxResult};
use realfft::{ComplexToReal, RealFftPlanner, RealToComplex};
use rustfft::{num_complex::Complex, FftPlanner};
use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::Arc;

thread_local! {
    static FFT_PLANNER: RefCell<FftPlanner<f64>> = RefCell::new(FftPlanner::new());
    static FFT_SCRATCH: RefCell<Vec<Complex<f64>>> = const { RefCell::new(Vec::new()) };
    static RFFT_PLANNER: RefCell<RealFftPlanner<f64>> = RefCell::new(RealFftPlanner::new());
    static RFFT_FORWARD_PLANS: RefCell<HashMap<usize, Arc<dyn RealToComplex<f64>>>> = RefCell::new(HashMap::new());
    static RFFT_INVERSE_PLANS: RefCell<HashMap<usize, Arc<dyn ComplexToReal<f64>>>> = RefCell::new(HashMap::new());
    static RFFT_FORWARD_SCRATCH: RefCell<Vec<Complex<f64>>> = const { RefCell::new(Vec::new()) };
    static RFFT_INVERSE_SCRATCH: RefCell<Vec<Complex<f64>>> = const { RefCell::new(Vec::new()) };
}

fn rfft_forward_plan(n: usize) -> Arc<dyn RealToComplex<f64>> {
    RFFT_FORWARD_PLANS.with(|plans| {
        let mut plans = plans.borrow_mut();
        if let Some(existing) = plans.get(&n) {
            return existing.clone();
        }
        let planned = RFFT_PLANNER.with(|planner| planner.borrow_mut().plan_fft_forward(n));
        plans.insert(n, planned.clone());
        planned
    })
}

fn rfft_inverse_plan(n: usize) -> Arc<dyn ComplexToReal<f64>> {
    RFFT_INVERSE_PLANS.with(|plans| {
        let mut plans = plans.borrow_mut();
        if let Some(existing) = plans.get(&n) {
            return existing.clone();
        }
        let planned = RFFT_PLANNER.with(|planner| planner.borrow_mut().plan_fft_inverse(n));
        plans.insert(n, planned.clone());
        planned
    })
}

/// Compute 1-D forward FFT on interleaved (real, imag) pairs.
/// Input: real[n], imag[n]. Output: (real[n], imag[n]).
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

    let mut buffer: Vec<Complex<f64>> = real_in
        .iter()
        .zip(imag_in.iter())
        .map(|(&r, &i)| Complex::new(r, i))
        .collect();

    FFT_PLANNER.with(|planner| {
        let fft = planner.borrow_mut().plan_fft_forward(n);
        let scratch_len = fft.get_inplace_scratch_len();
        FFT_SCRATCH.with(|scratch| {
            let mut scratch = scratch.borrow_mut();
            scratch.resize(scratch_len, Complex::new(0.0, 0.0));
            fft.process_with_scratch(&mut buffer, &mut scratch);
        });
    });

    let mut out_real = Vec::with_capacity(n);
    let mut out_imag = Vec::with_capacity(n);
    for c in &buffer {
        out_real.push(c.re);
        out_imag.push(c.im);
    }
    Ok((out_real, out_imag))
}

/// Compute 1-D inverse FFT.
/// Input: real[n], imag[n]. Output: (real[n], imag[n]) scaled by 1/n.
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

    let mut buffer: Vec<Complex<f64>> = real_in
        .iter()
        .zip(imag_in.iter())
        .map(|(&r, &i)| Complex::new(r, i))
        .collect();

    FFT_PLANNER.with(|planner| {
        let fft = planner.borrow_mut().plan_fft_inverse(n);
        let scratch_len = fft.get_inplace_scratch_len();
        FFT_SCRATCH.with(|scratch| {
            let mut scratch = scratch.borrow_mut();
            scratch.resize(scratch_len, Complex::new(0.0, 0.0));
            fft.process_with_scratch(&mut buffer, &mut scratch);
        });
    });

    let scale = 1.0 / n as f64;
    let mut out_real = Vec::with_capacity(n);
    let mut out_imag = Vec::with_capacity(n);
    for c in &buffer {
        out_real.push(c.re * scale);
        out_imag.push(c.im * scale);
    }
    Ok((out_real, out_imag))
}

/// Real-input FFT: compute FFT of real data, returning n/2+1 complex coefficients.
/// Uses `realfft` with cached plans/scratch for reduced work vs complex FFT path.
pub fn rfft_1d(real_in: &[f64]) -> NdarxResult<(Vec<f64>, Vec<f64>)> {
    let n = real_in.len();
    if n == 0 {
        return Ok((vec![], vec![]));
    }

    let mut in_real = real_in.to_vec();
    let plan = rfft_forward_plan(n);
    let mut spectrum = plan.make_output_vec();

    let required_scratch = plan.get_scratch_len();
    RFFT_FORWARD_SCRATCH.with(|scratch| {
        let mut scratch = scratch.borrow_mut();
        scratch.resize(required_scratch, Complex::new(0.0, 0.0));
        plan.process_with_scratch(&mut in_real, &mut spectrum, &mut scratch)
            .map_err(|e| NdarxError::InternalError(format!("rfft_1d failed: {e}")))
    })?;

    let mut out_real = Vec::with_capacity(spectrum.len());
    let mut out_imag = Vec::with_capacity(spectrum.len());
    for c in &spectrum {
        out_real.push(c.re);
        out_imag.push(c.im);
    }
    Ok((out_real, out_imag))
}

/// Inverse real FFT: from n/2+1 complex coefficients, reconstruct n real values.
pub fn irfft_1d(
    real_in: &[f64],
    imag_in: &[f64],
    n: usize,
) -> NdarxResult<Vec<f64>> {
    if real_in.len() != imag_in.len() {
        return Err(NdarxError::ValueError(
            "irfft_1d: real and imag length mismatch".to_string(),
        ));
    }
    if n == 0 {
        return Ok(vec![]);
    }

    let expected = n / 2 + 1;
    if real_in.len() != expected {
        return Err(NdarxError::ValueError(format!(
            "irfft_1d: expected {expected} frequency bins for n={n}, got {}",
            real_in.len()
        )));
    }

    let plan = rfft_inverse_plan(n);
    let mut spectrum = plan.make_input_vec();
    for i in 0..expected {
        spectrum[i] = Complex::new(real_in[i], imag_in[i]);
    }

    let mut out_real = plan.make_output_vec();
    let required_scratch = plan.get_scratch_len();
    RFFT_INVERSE_SCRATCH.with(|scratch| {
        let mut scratch = scratch.borrow_mut();
        scratch.resize(required_scratch, Complex::new(0.0, 0.0));
        plan.process_with_scratch(&mut spectrum, &mut out_real, &mut scratch)
            .map_err(|e| NdarxError::InternalError(format!("irfft_1d failed: {e}")))
    })?;

    let scale = 1.0 / n as f64;
    for x in &mut out_real {
        *x *= scale;
    }
    Ok(out_real)
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
