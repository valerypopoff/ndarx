use ndarx_core::stats::{magnitude_all, magnitude_axis};
use ndarx_core::{DType, NdArray, NdarxResult};

#[test]
fn magnitudes_avoid_intermediate_overflow_and_underflow() -> NdarxResult<()> {
    for x in [f64::MAX, f64::from_bits(1), 1e-200, 1e200, 1.0] {
        let a = NdArray::from_f64_vec(&[-x, x], &[2], DType::Float64)?;
        assert_eq!(magnitude_all(&a, true)?, x);
        assert_eq!(magnitude_all(&a, false)?, x * std::f64::consts::SQRT_2);
    }
    let invalid = NdArray::from_f64_vec(&[f64::INFINITY, f64::NAN], &[2], DType::Float64)?;
    for rms in [true, false] {
        assert!(magnitude_all(&invalid, rms)?.is_nan());
        assert!(magnitude_axis(&invalid, 1, false, rms).is_err());
        assert!(magnitude_all(&NdArray::zeros(&[2], DType::Int32), rms).is_err());
    }
    Ok(())
}

#[test]
fn adjacent_channels_match_strided_reductions_bitwise() -> NdarxResult<()> {
    for width in [2, 3, 4, 8] {
        for rows in [127, 128, 129, 4096, 8192, 8192 + 256] {
            let values = (0..rows * width)
                .map(|i| ((i * 113 % 251) as f64 - 125.) / 17.)
                .collect::<Vec<_>>();
            let x = NdArray::from_f64_vec(&values, &[rows, width], DType::Float64)?;
            for rms in [false, true] {
                let fast = magnitude_axis(&x, 0, true, rms)?;
                let reference = magnitude_axis(&x.transpose(), 1, false, rms)?;
                assert_eq!(fast.shape(), &[1, width]);
                for (x, y) in fast.to_f64_vec()?.iter().zip(reference.to_f64_vec()?) {
                    assert_eq!(x.to_bits(), y.to_bits());
                }
            }
        }
    }
    Ok(())
}
