#![allow(clippy::expect_used, clippy::panic)]

use std::sync::Arc;

use ndarx_core::concat::concatenate;
use ndarx_core::creation::{eye, tril, triu};
use ndarx_core::linalg::{lstsq, matrix_rank, norm, pinv, qr, solve, svd};
use ndarx_core::reduce::{reduce, ReduceOp, ReduceOptions};
use ndarx_core::shape::{MAX_ARRAY_BYTES, MAX_CROSS_BACKEND_DIMENSION, MAX_CROSS_BACKEND_RANK};
use ndarx_core::sort::sort;
use ndarx_core::ufunc::{binary_ufunc, BinaryOp};
use ndarx_core::{ArrayFlags, DType, NdArray};

fn oversized_shape() -> [usize; 2] {
    [isize::MAX as usize, 2]
}

#[test]
fn fallible_constructors_reject_hostile_shapes_before_allocation() {
    let shape = oversized_shape();

    assert!(NdArray::try_zeros(&shape, DType::Bool).is_err());
    assert!(NdArray::full(&shape, 1.0, DType::Bool).is_err());
    assert!(NdArray::from_f64_vec(&[], &shape, DType::Bool).is_err());
    assert!(NdArray::from_f64_vec_owned(vec![], &shape, DType::Bool).is_err());
    assert!(NdArray::try_from_contiguous_output(vec![], shape.to_vec(), DType::Bool).is_err());
}

#[test]
fn ranks_above_the_cross_backend_limit_are_rejected_even_when_zero_sized() {
    let mut shape = vec![1; MAX_CROSS_BACKEND_RANK + 1];
    shape[MAX_CROSS_BACKEND_RANK] = 0;

    let error = NdArray::try_zeros(&shape, DType::Bool)
        .expect_err("metadata-only shapes must still obey the rank limit");
    assert!(error.to_string().contains("rank 65"));
}

#[test]
fn infallible_zero_constructor_panics_before_creating_invalid_metadata() {
    let result = std::panic::catch_unwind(|| NdArray::zeros(&oversized_shape(), DType::Bool));
    assert!(result.is_err());
}

#[test]
fn reshape_and_broadcast_reject_unaddressable_output_shapes() {
    let scalar = NdArray::from_f64_vec(&[1.0], &[], DType::Bool).expect("valid scalar");

    let reshape = scalar.reshape(&[isize::MAX, 2]);
    assert!(reshape.is_err());

    let broadcast = scalar.broadcast_to(&oversized_shape());
    assert!(broadcast.is_err());

    let long = scalar
        .broadcast_to(&[MAX_ARRAY_BYTES / 2 + 1, 1])
        .expect("zero-stride view within the product limit");
    let pair = scalar.broadcast_to(&[1, 2]).expect("small broadcast");
    assert!(binary_ufunc(BinaryOp::Add, &long, &pair).is_err());
}

#[test]
fn concat_rejects_axis_growth_beyond_addressable_shape_range() {
    let scalar = NdArray::from_f64_vec(&[1.0], &[], DType::Bool).expect("valid scalar");
    let long = scalar
        .broadcast_to(&[MAX_ARRAY_BYTES])
        .expect("zero-stride view at the product limit");
    let one = scalar.broadcast_to(&[1]).expect("one-element view");

    assert!(concatenate(&[&long, &one], 0).is_err());

    let empty = NdArray::try_zeros(&[i32::MAX as usize, 0], DType::Bool)
        .expect("maximum portable empty dimension");
    assert!(concatenate(&[&empty, &empty], 0).is_err());
}

#[test]
fn raw_parts_and_stride_helpers_reject_offset_arithmetic_overflow() {
    assert!(NdArray::try_c_strides(&oversized_shape(), 1).is_err());
    assert!(NdArray::try_f_strides(&oversized_shape(), 1).is_err());

    let array = NdArray::from_raw_parts(
        Arc::new(vec![0u8; 3]),
        vec![3],
        vec![isize::MAX],
        0,
        DType::Bool,
        ArrayFlags::new_c_owned(&[3]),
    );
    assert!(array.is_err());
}

#[test]
fn scalar_and_zero_sized_shapes_keep_existing_semantics() {
    let scalar = NdArray::try_zeros(&[], DType::Float64).expect("valid scalar");
    assert_eq!(scalar.size(), 1);
    assert_eq!(scalar.nbytes(), 8);

    let empty = NdArray::try_zeros(&[7, 0, 9], DType::Float64).expect("valid empty array");
    assert_eq!(empty.size(), 0);
    assert_eq!(empty.nbytes(), 0);
}

#[test]
fn zero_sized_kernels_do_not_scale_work_with_nonzero_metadata_dimensions() {
    let shape = [MAX_CROSS_BACKEND_DIMENSION, 0];
    let empty = NdArray::try_zeros(&shape, DType::Float64).expect("valid portable empty array");

    let identity = eye(shape[0], Some(0), 0, DType::Float64).expect("empty rectangular eye");
    assert_eq!(identity.shape(), shape);

    let lower = tril(&empty, 0).expect("empty lower triangle");
    let upper = triu(&empty, 0).expect("empty upper triangle");
    assert_eq!(lower.shape(), shape);
    assert_eq!(upper.shape(), shape);

    let joined = concatenate(&[&empty, &empty], 1).expect("empty concatenation");
    assert_eq!(joined.shape(), shape);

    let sorted_rows = sort(&empty, Some(0)).expect("sort empty rows");
    let sorted_columns = sort(&empty, Some(1)).expect("sort empty columns");
    assert_eq!(sorted_rows.shape(), shape);
    assert_eq!(sorted_columns.shape(), shape);

    for order in [None, Some("fro"), Some("inf")] {
        assert_eq!(norm(&empty, order).expect("empty matrix norm"), 0.0);
    }
    assert!(norm(&empty, Some("1")).is_err());
    let transposed_empty = empty.transpose();
    assert_eq!(
        norm(&transposed_empty, Some("1")).expect("empty matrix one-norm"),
        0.0
    );
    assert!(norm(&transposed_empty, Some("inf")).is_err());

    let taken = empty.take(&[], 1).expect("empty advanced indexing result");
    assert_eq!(taken.shape(), shape);

    let (q, r) = qr(&empty).expect("empty QR");
    assert_eq!(q.shape(), shape);
    assert_eq!(r.shape(), &[0, 0]);

    let reduction = ReduceOptions {
        axis: Some(vec![0]),
        keepdims: false,
        dtype: None,
    };
    for operation in [ReduceOp::Sum, ReduceOp::Min, ReduceOp::Max] {
        let reduced = reduce(operation, &empty, &reduction).expect("metadata-only reduction");
        assert_eq!(reduced.shape(), &[0]);
    }
}

#[test]
fn empty_linalg_inputs_do_not_reach_dependency_panics() {
    let empty_matrix = NdArray::try_zeros(&[0, 0], DType::Float64).expect("empty matrix");
    let empty_vector = NdArray::try_zeros(&[0], DType::Float64).expect("empty vector");
    let empty_rhs = NdArray::try_zeros(&[0, 2], DType::Float64).expect("empty matrix RHS");

    assert_eq!(norm(&empty_vector, None).expect("empty vector norm"), 0.0);
    assert!(norm(&empty_vector, Some("inf")).is_err());
    assert_eq!(
        norm(&empty_matrix, None).expect("empty Frobenius norm"),
        0.0
    );
    assert!(norm(&empty_matrix, Some("1")).is_err());
    assert!(norm(&empty_matrix, Some("inf")).is_err());

    assert_eq!(
        solve(&empty_matrix, &empty_vector)
            .expect("empty vector solve")
            .shape(),
        &[0]
    );
    assert_eq!(
        solve(&empty_matrix, &empty_rhs)
            .expect("empty matrix solve")
            .shape(),
        &[0, 2]
    );

    let (u, singular_values, vh) = svd(&empty_matrix).expect("empty SVD");
    assert_eq!(u.shape(), &[0, 0]);
    assert_eq!(singular_values.shape(), &[0]);
    assert_eq!(vh.shape(), &[0, 0]);

    assert_eq!(
        lstsq(&empty_matrix, &empty_vector)
            .expect("empty vector least squares")
            .shape(),
        &[0]
    );
    assert_eq!(
        lstsq(&empty_matrix, &empty_rhs)
            .expect("empty matrix least squares")
            .shape(),
        &[0, 2]
    );
    assert!(matrix_rank(&empty_matrix, None).is_err());
    assert_eq!(
        matrix_rank(&empty_matrix, Some(0.0)).expect("explicit rank tolerance"),
        0
    );
    assert_eq!(
        pinv(&empty_matrix).expect("empty pseudoinverse").shape(),
        &[0, 0]
    );

    let tall = NdArray::try_zeros(&[3, 0], DType::Float64).expect("tall empty matrix");
    let wide = tall.transpose();
    let (tall_u, _, tall_vh) = svd(&tall).expect("tall empty SVD");
    let (wide_u, _, wide_vh) = svd(&wide).expect("wide empty SVD");
    assert_eq!(tall_u.shape(), &[3, 0]);
    assert_eq!(tall_vh.shape(), &[0, 0]);
    assert_eq!(wide_u.shape(), &[0, 0]);
    assert_eq!(wide_vh.shape(), &[0, 3]);
    let (tall_q, tall_r) = qr(&tall).expect("tall empty QR");
    let (wide_q, wide_r) = qr(&wide).expect("wide empty QR");
    assert_eq!(tall_q.shape(), &[3, 0]);
    assert_eq!(tall_r.shape(), &[0, 0]);
    assert_eq!(wide_q.shape(), &[0, 0]);
    assert_eq!(wide_r.shape(), &[0, 3]);
    assert_eq!(
        pinv(&tall).expect("tall empty pseudoinverse").shape(),
        &[0, 3]
    );
    assert_eq!(
        pinv(&wide).expect("wide empty pseudoinverse").shape(),
        &[3, 0]
    );
    let tall_rhs = NdArray::try_zeros(&[3], DType::Float64).expect("tall RHS");
    assert_eq!(
        lstsq(&tall, &tall_rhs)
            .expect("tall empty least squares")
            .shape(),
        &[0]
    );
    assert_eq!(
        lstsq(&wide, &empty_vector)
            .expect("wide empty least squares")
            .shape(),
        &[3]
    );
}

#[test]
fn temporary_array_limit_rejects_the_first_byte_above_the_boundary_without_allocating() {
    let scalar = NdArray::from_f64_vec(&[1.0], &[], DType::Bool).expect("valid scalar");

    assert!(scalar.broadcast_to(&[MAX_ARRAY_BYTES]).is_ok());
    let error = match scalar.broadcast_to(&[MAX_ARRAY_BYTES + 1]) {
        Ok(_) => panic!("logical views must obey the same byte limit as owned arrays"),
        Err(error) => error,
    };
    assert!(error.to_string().contains("temporary per-array limit"));
}
