#![no_main]

use std::mem::discriminant;

use libfuzzer_sys::fuzz_target;
use ndarx_core::reduce::{reduce, ReduceOp, ReduceOptions};
use ndarx_core::ufunc::{binary_ufunc, BinaryOp};
use ndarx_core::{DType, NdArray, NdarxResult};

const MAX_ELEMENTS: usize = 16;

const ALPHA_DTYPES: [DType; 9] = [
    DType::Bool,
    DType::Int8,
    DType::Int16,
    DType::Int32,
    DType::Uint8,
    DType::Uint16,
    DType::Uint32,
    DType::Float32,
    DType::Float64,
];

const EDGE_VALUES: [f64; 12] = [
    -2_147_483_648.0,
    -50_000.0,
    -1.0,
    0.0,
    1.0,
    2.0,
    127.0,
    255.0,
    32_767.0,
    50_000.0,
    2_147_483_647.0,
    4_294_967_295.0,
];

fn assert_same_array_result(strided: NdarxResult<NdArray>, contiguous: NdarxResult<NdArray>) {
    match (strided, contiguous) {
        (Ok(left), Ok(right)) => {
            assert_eq!(left.dtype(), right.dtype());
            assert_eq!(left.shape(), right.shape());
            let left_values = left.to_f64_vec().expect("valid strided result");
            let right_values = right.to_f64_vec().expect("valid contiguous result");
            assert_eq!(left_values.len(), right_values.len());
            for (left_value, right_value) in left_values.iter().zip(right_values.iter()) {
                assert!(
                    left_value.to_bits() == right_value.to_bits()
                        || (left_value.is_nan() && right_value.is_nan()),
                    "layout changed numeric result: {left_value:?} != {right_value:?}",
                );
            }
        }
        (Err(left), Err(right)) => {
            assert_eq!(discriminant(&left), discriminant(&right));
        }
        (left, right) => panic!("layout changed success/error behavior: {left:?} != {right:?}"),
    }
}

fn binary_op(selector: u8) -> BinaryOp {
    match selector % 4 {
        0 => BinaryOp::Add,
        1 => BinaryOp::Subtract,
        2 => BinaryOp::Multiply,
        _ => BinaryOp::Power,
    }
}

fn reduce_op(selector: u8) -> ReduceOp {
    match selector % 5 {
        0 => ReduceOp::Sum,
        1 => ReduceOp::Prod,
        2 => ReduceOp::Min,
        3 => ReduceOp::Max,
        _ => ReduceOp::Mean,
    }
}

fuzz_target!(|data: &[u8]| {
    if data.is_empty() {
        return;
    }

    let dtype = ALPHA_DTYPES[usize::from(data[0]) % ALPHA_DTYPES.len()];
    let length = usize::from(data.get(1).copied().unwrap_or(1)) % (MAX_ELEMENTS + 1);
    let values: Vec<f64> = (0..length)
        .map(|index| {
            let selector = data.get(index + 2).copied().unwrap_or(index as u8);
            EDGE_VALUES[usize::from(selector) % EDGE_VALUES.len()]
        })
        .collect();
    let owner = NdArray::from_f64_vec(&values, &[length], dtype)
        .expect("bounded values and shape must construct");
    let strided = owner
        .slice_axis(0, None, None, -1)
        .expect("a one-dimensional reverse view must construct");
    let contiguous = strided.to_c_contiguous();

    let selected_binary = binary_op(data.get(length + 2).copied().unwrap_or(0));
    assert_same_array_result(
        binary_ufunc(selected_binary, &strided, &strided),
        binary_ufunc(selected_binary, &contiguous, &contiguous),
    );

    let selected_reduce = reduce_op(data.get(length + 3).copied().unwrap_or(0));
    let options = ReduceOptions {
        axis: Some(vec![0]),
        keepdims: data.get(length + 4).copied().unwrap_or(0) & 1 != 0,
        dtype: None,
    };
    assert_same_array_result(
        reduce(selected_reduce, &strided, &options),
        reduce(selected_reduce, &contiguous, &options),
    );
});
