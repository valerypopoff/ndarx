#![allow(clippy::expect_used)]

use std::sync::Arc;

use ndarx_core::indexing::{IndexSpec, Slice};
use ndarx_core::{ArrayFlags, DType, NdArray, NdarxError};

fn array(values: &[f64], shape: &[usize]) -> NdArray {
    NdArray::from_f64_vec(values, shape, DType::Float64).expect("valid test array")
}

#[test]
fn storage_capacity_counts_reserved_bytes_even_for_empty_views() {
    let mut bytes = Vec::with_capacity(4096);
    bytes.extend_from_slice(&1.0f64.to_ne_bytes());
    let capacity = bytes.capacity();
    let owner = NdArray::try_from_contiguous_output(bytes, vec![1], DType::Float64)
        .expect("valid reserved byte buffer");
    let empty = owner
        .slice_axis(0, Some(0), Some(0), 1)
        .expect("empty view");
    assert_eq!(owner.storage_capacity_bytes(), capacity);
    assert_eq!(empty.size(), 0);
    assert_eq!(empty.storage_id(), owner.storage_id());
    assert_eq!(empty.storage_capacity_bytes(), capacity);
    drop(owner);
    assert_eq!(empty.storage_capacity_bytes(), capacity);
}

#[test]
fn fallible_materialization_owns_values_for_strided_and_empty_views() {
    for dtype in [DType::Float32, DType::Float64] {
        let base = NdArray::from_f64_vec(&[0., 1., 2., 3.], &[4], dtype).expect("owner");
        let step = base.slice_axis(0, None, None, -2).expect("negative step");
        let view = step.broadcast_to(&[2, 2]).expect("broadcast");
        let copy = view.try_copy().expect("materialize");
        let flat = view.try_flatten().expect("flatten");
        assert_eq!(copy.shape(), &[2, 2]);
        assert_eq!(flat.shape(), &[4]);
        assert!(!flat.shares_storage(&copy));
        for result in [copy, flat] {
            assert_eq!(result.dtype(), dtype);
            assert!(result.is_c_contiguous());
            assert!(!result.shares_storage(&view));
            assert_eq!(result.to_f64_vec().expect("C order"), [3., 1., 3., 1.]);
        }
        let empty = view.slice_axis(1, Some(2), None, 1).expect("empty");
        assert_eq!(empty.try_copy().expect("empty copy").shape(), &[2, 0]);
        assert_eq!(empty.try_flatten().expect("empty flatten").shape(), &[0]);
    }
}

#[test]
fn writable_views_share_mutations_at_their_logical_offsets() {
    let owner = array(&[0.0, 1.0, 2.0, 3.0, 4.0, 5.0], &[2, 3]);
    let sibling = owner.view();
    let reversed = owner.slice_axis(1, None, None, -1).expect("reverse view");
    let transposed = owner.transpose();
    let flat = owner.reshape(&[6]).expect("contiguous reshape view");

    assert!(owner.shares_storage(&sibling));
    assert!(owner.shares_storage(&reversed));
    assert!(owner.shares_storage(&transposed));
    assert!(owner.shares_storage(&flat));

    reversed
        .set_item_scalar(&[0, 0], 20.0)
        .expect("write through negative-stride view");
    transposed
        .set_item_scalar(&[1, 1], 40.0)
        .expect("write through transpose view");
    flat.set_item_scalar(&[3], 30.0)
        .expect("write through reshape view");

    assert_eq!(
        owner.to_f64_vec().expect("owner values"),
        [0.0, 1.0, 20.0, 30.0, 40.0, 5.0]
    );
    assert_eq!(sibling.item(&[0, 2]).expect("sibling item"), 20.0);
}

#[test]
fn overlapping_assignment_reads_from_a_snapshot() {
    let owner = array(&[0.0, 1.0, 2.0, 3.0, 4.0, 5.0], &[6]);
    let source = owner
        .slice_axis(0, Some(0), Some(5), 1)
        .expect("overlapping source view");
    let destination = Slice::new(Some(1), Some(6), 1).expect("destination slice");

    owner
        .set_item_from_array(&[IndexSpec::Slice(destination)], &source)
        .expect("overlapping assignment");

    assert_eq!(
        owner.to_f64_vec().expect("shifted values"),
        [0.0, 0.0, 1.0, 2.0, 3.0, 4.0]
    );
}

#[test]
fn broadcast_views_remain_read_only() {
    let owner = array(&[1.0, 2.0], &[1, 2]);
    let broadcast = owner.broadcast_to(&[3, 2]).expect("broadcast view");

    assert!(owner.shares_storage(&broadcast));
    assert!(!broadcast.is_writeable());
    assert!(matches!(
        broadcast.set_item_scalar(&[2, 1], 99.0),
        Err(NdarxError::ReadOnlyError)
    ));
    assert_eq!(owner.to_f64_vec().expect("owner unchanged"), [1.0, 2.0]);
}

#[test]
fn explicit_copies_do_not_alias_the_source() {
    let owner = array(&[0.0, 1.0, 2.0, 3.0], &[2, 2]);
    let cloned = owner.clone();
    let flattened = owner.flatten();
    let cast = owner.astype(DType::Float32).expect("dtype copy");

    assert!(!owner.shares_storage(&cloned));
    assert!(!owner.shares_storage(&flattened));
    assert!(!owner.shares_storage(&cast));

    cloned
        .set_item_scalar(&[0, 0], 10.0)
        .expect("write cloned copy");
    flattened
        .set_item_scalar(&[1], 11.0)
        .expect("write flattened copy");
    cast.set_item_scalar(&[1, 0], 12.0)
        .expect("write cast copy");

    assert_eq!(
        owner.to_f64_vec().expect("owner unchanged"),
        [0.0, 1.0, 2.0, 3.0]
    );
}

#[test]
fn final_view_remains_valid_after_the_original_owner_drops() {
    let view = {
        let owner = array(&[1.0, 2.0, 3.0, 4.0], &[4]);
        owner
            .slice_axis(0, None, None, -1)
            .expect("reverse view outlives owner")
    };

    assert_eq!(
        view.to_f64_vec().expect("view remains readable"),
        [4.0, 3.0, 2.0, 1.0]
    );
    view.set_item_scalar(&[0], 40.0)
        .expect("surviving view remains writable");
    assert_eq!(view.item(&[0]).expect("updated view item"), 40.0);

    let (start, end) = view
        .touched_byte_bounds()
        .expect("nonempty view has byte bounds");
    assert!(start <= end);
    assert!(end < view.snapshot_buffer().len());
}

#[test]
fn safe_raw_parts_derives_layout_flags_instead_of_trusting_callers() {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(&1.0f64.to_ne_bytes());
    bytes.extend_from_slice(&2.0f64.to_ne_bytes());

    let array = NdArray::from_raw_parts(
        Arc::new(bytes),
        vec![2],
        vec![0],
        0,
        DType::Float64,
        ArrayFlags {
            c_contiguous: true,
            f_contiguous: true,
            writeable: true,
            owns_data: true,
        },
    )
    .expect("valid zero-stride array");

    assert!(!array.is_c_contiguous());
    assert!(!array.is_f_contiguous());
    assert_eq!(
        array.clone().to_f64_vec().expect("logical clone"),
        [1.0, 1.0]
    );
}

#[test]
fn internal_index_views_cannot_preserve_stale_parent_contiguity() {
    let base = array(&[0.0, 1.0, 2.0, 3.0, 4.0, 5.0], &[2, 3]);
    let parsed_fast_path = base.get_item_str("...,0").expect("first-column view");
    let full_axis = Slice::new(None, None, 1).expect("full slice");
    let structured_path = base
        .get_item(&[IndexSpec::Slice(full_axis), IndexSpec::Index(0)])
        .expect("structured first-column view");

    for column in [parsed_fast_path, structured_path] {
        assert!(!column.is_c_contiguous());
        assert_eq!(
            column.clone().to_f64_vec().expect("logical column clone"),
            [0.0, 3.0]
        );
    }
}
