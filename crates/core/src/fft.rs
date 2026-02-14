// FFT module using rustfft for O(n log n) transforms.

use crate::error::{NdarxError, NdarxResult};
use rustfft::{num_complex::Complex, FftPlanner};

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

    let mut planner = FftPlanner::new();
    let fft = planner.plan_fft_forward(n);
    fft.process(&mut buffer);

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

    let mut planner = FftPlanner::new();
    let fft = planner.plan_fft_inverse(n);
    fft.process(&mut buffer);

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
pub fn rfft_1d(real_in: &[f64]) -> NdarxResult<(Vec<f64>, Vec<f64>)> {
    let n = real_in.len();
    if n == 0 {
        return Ok((vec![], vec![]));
    }

    let imag_in = vec![0.0; n];
    let (full_real, full_imag) = fft_1d(real_in, &imag_in)?;

    let out_len = n / 2 + 1;
    Ok((
        full_real[..out_len].to_vec(),
        full_imag[..out_len].to_vec(),
    ))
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

    // Reconstruct full spectrum from Hermitian symmetry
    let mut full_real = vec![0.0; n];
    let mut full_imag = vec![0.0; n];
    let half = real_in.len();

    for i in 0..half.min(n) {
        full_real[i] = real_in[i];
        full_imag[i] = imag_in[i];
    }
    // Mirror: X[n-k] = conj(X[k])
    for k in 1..half.min(n) {
        if n - k < n && n - k >= half {
            full_real[n - k] = real_in[k];
            full_imag[n - k] = -imag_in[k];
        }
    }

    let (out_real, _) = ifft_1d(&full_real, &full_imag)?;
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
