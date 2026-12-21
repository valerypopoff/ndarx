use ndarx_core::reduce::{reduce_to_scalar, ReduceOp};
use ndarx_core::{DType, NdArray};

#[test]
fn boolean_reductions_respect_offsets_layout_and_nonzero_bytes() -> ndarx_core::NdarxResult<()> {
    let data = NdArray::try_from_contiguous_output(
        vec![0, 0, 2, 255, 1, 3, 0, 0],
        vec![4, 2],
        DType::Bool,
    )?;
    let middle = data.slice_axis(0, Some(1), Some(3), 1)?;
    let strided = data.slice_axis(1, Some(0), Some(1), 1)?;
    for (mask, count, minimum) in [
        (middle.transpose(), 4.0, 1.0),
        (middle, 4.0, 1.0),
        (strided, 2.0, 0.0),
        (data, 4.0, 0.0),
    ] {
        assert_eq!(reduce_to_scalar(ReduceOp::Sum, &mask)?, count);
        assert_eq!(reduce_to_scalar(ReduceOp::Min, &mask)?, minimum);
        assert_eq!(reduce_to_scalar(ReduceOp::Max, &mask)?, 1.0);
    }
    Ok(())
}
