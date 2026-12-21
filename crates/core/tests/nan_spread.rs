use ndarx_core::stats::{nan_spread_all, nan_spread_axis};
use ndarx_core::{DType, NdArray, NdarxResult};

#[test]
fn scaled_nan_statistics_preserve_extremes_and_nonfinite_policy() -> NdarxResult<()> {
    for x in [f64::MAX, f64::from_bits(1), 1e-200, 1e200, 1.0] {
        let a = NdArray::from_f64_vec(&[f64::NAN, -x, x], &[3], DType::Float64)?;
        assert_eq!(nan_spread_all(&a, 0, true)?, x);
        assert_eq!(nan_spread_all(&a, 0, false)?, x * x);
    }
    let a = NdArray::from_f64_vec(&[f64::INFINITY, f64::NAN, 4.0], &[3], DType::Float64)?;
    assert!(nan_spread_all(&a, 0, true)?.is_nan());
    assert!(nan_spread_all(&a, 0, false)?.is_nan());
    Ok(())
}

#[test]
fn nan_statistics_validate_dimensions_and_preserve_float_storage() -> NdarxResult<()> {
    for dtype in [DType::Float32, DType::Float64] {
        let a = NdArray::from_f64_vec(&[1., 2., 3., f64::NAN], &[2, 2], dtype)?;
        let by_row = nan_spread_axis(&a.transpose(), 1, 1, true, false)?;
        assert_eq!(by_row.shape(), &[2, 1]);
        assert_eq!(by_row.dtype(), dtype);
        assert!(nan_spread_axis(&a, 2, 0, false, false).is_err());
        assert!(nan_spread_all(&a, 3, true)?.is_nan());
        assert_eq!(nan_spread_all(&a, 1, false)?, 1.);
    }
    assert!(nan_spread_all(&NdArray::zeros(&[1], DType::Int32), 0, true).is_err());
    Ok(())
}
