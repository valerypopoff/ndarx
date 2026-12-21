//! Public-core Add regressions for independently offset, byte-owned f64 spans.
//! The logical spans are aligned explicitly; allocation ownership stays Vec<u8>.

use ndarx_core::flags::ArrayFlags;
use ndarx_core::ufunc::{binary_ufunc_into, BinaryOp};
use ndarx_core::{DType, NdArray};
use std::sync::Arc;

const MODULUS: usize = 32;
const GUARD: usize = 32;
const SENTINEL: u8 = 0xa5;
const OUTPUT_POISON: f64 = -1_234_567.0;
const VALUES: &[(f64, f64, f64)] = &[
    (0.0, 0.0, 0.0),
    (-0.0, -0.0, -0.0),
    (-0.0, 0.0, 0.0),
    (0.0, -0.0, 0.0),
    (f64::MAX, f64::MAX, f64::INFINITY),
    (-f64::MAX, -f64::MAX, f64::NEG_INFINITY),
    (f64::MAX, -f64::MAX, 0.0),
    (-f64::MAX, f64::MAX, 0.0),
    (f64::INFINITY, f64::MAX, f64::INFINITY),
    (f64::NEG_INFINITY, -f64::MAX, f64::NEG_INFINITY),
    (f64::INFINITY, f64::NEG_INFINITY, f64::NAN),
    (f64::NEG_INFINITY, f64::INFINITY, f64::NAN),
    (f64::NAN, 1.0, f64::NAN),
    (1.0, f64::NAN, f64::NAN),
    (f64::NAN, f64::NAN, f64::NAN),
    (f64::from_bits(0x7ff0_0000_0000_0001), 1.0, f64::NAN),
    (1.0, f64::from_bits(0xfff8_1234_5678_9abc), f64::NAN),
    (f64::MIN_POSITIVE, -f64::MIN_POSITIVE, 0.0),
    (f64::from_bits(1), f64::from_bits(1), f64::from_bits(2)),
    (-f64::from_bits(1), -f64::from_bits(1), -f64::from_bits(2)),
    (f64::from_bits(1), -f64::from_bits(1), 0.0),
    (1.25, 2.5, 3.75),
    (-1.25, 2.5, 1.25),
    (f64::MAX / 2.0, f64::MAX / 2.0, f64::MAX),
    (-f64::MAX / 2.0, -f64::MAX / 2.0, -f64::MAX),
];

#[derive(Clone, Copy)]
enum Role {
    Left,
    Right,
    Output,
}

struct PlacedArray {
    array: NdArray,
    original: Vec<u8>,
    offset: usize,
    logical_bytes: usize,
}

fn placed_array(
    size: usize,
    residue: usize,
    role: Role,
    phase: usize,
) -> Result<PlacedArray, Box<dyn std::error::Error>> {
    assert!(size <= 1001);
    assert!(residue < MODULUS && residue.is_multiple_of(8));
    // Nonoverlapping per-role prefix ranges make offsets independent even when
    // the allocator happens to give all three Vec<u8> the same base residue.
    let min_prefix = match role {
        Role::Left => GUARD,
        Role::Right => GUARD + 64,
        Role::Output => GUARD + 128,
    };
    let logical_bytes = size * 8;
    let mut bytes = vec![SENTINEL; min_prefix + logical_bytes + MODULUS - 1 + GUARD];
    let base_residue = bytes.as_ptr() as usize % MODULUS;
    let offset = min_prefix + (residue + MODULUS - (base_residue + min_prefix) % MODULUS) % MODULUS;
    assert_eq!((base_residue + offset) % MODULUS, residue);
    assert!(offset >= GUARD && bytes.len() - offset - logical_bytes >= GUARD);
    for (index, element) in bytes[offset..offset + logical_bytes]
        .chunks_exact_mut(8)
        .enumerate()
    {
        let (left, right, _) = VALUES[(index + phase) % VALUES.len()];
        let value = match role {
            Role::Left => left,
            Role::Right => right,
            Role::Output => OUTPUT_POISON,
        };
        element.copy_from_slice(&value.to_ne_bytes());
    }
    let original = bytes.clone();
    // The checked constructor unwraps this sole-owner Arc<Vec<u8>> without
    // copying. Only its logical span is cast by the core; no Vec<f64> ever owns
    // the byte allocation or deallocates it through a different Layout.
    let owner = Arc::new(bytes);
    assert_eq!(Arc::strong_count(&owner), 1);
    assert_eq!(Arc::weak_count(&owner), 0);
    let array = NdArray::from_raw_parts(
        owner,
        vec![size],
        vec![8],
        offset,
        DType::Float64,
        ArrayFlags::new_c_owned(&[size]),
    )?;
    assert_eq!(array.shape(), [size]);
    assert_eq!(array.strides_bytes(), [8]);
    assert_eq!(array.dtype(), DType::Float64);
    assert_eq!(array.offset(), offset);
    assert!(array.is_c_contiguous());
    Ok(PlacedArray {
        array,
        original,
        offset,
        logical_bytes,
    })
}

fn check_output(out: &PlacedArray, phase: usize, residues: [usize; 3]) {
    let actual = out.array.snapshot_buffer();
    let end = out.offset + out.logical_bytes;
    assert_eq!(actual.len(), out.original.len());
    assert_eq!(&actual[..out.offset], &out.original[..out.offset]);
    assert_eq!(&actual[end..], &out.original[end..]);
    for (index, element) in actual[out.offset..end].chunks_exact(8).enumerate() {
        let mut encoded = [0; 8];
        encoded.copy_from_slice(element);
        let value = f64::from_ne_bytes(encoded);
        let expected = VALUES[(index + phase) % VALUES.len()].2;
        if expected.is_nan() {
            // NaN payload/sign propagation is not an Add API promise.
            assert!(
                value.is_nan(),
                "residues {residues:?}, index {index}: {value}"
            );
        } else {
            assert_eq!(
                value.to_bits(),
                expected.to_bits(),
                "residues {residues:?}, index {index}: {value} != {expected}"
            );
        }
    }
}

fn check_case(
    size: usize,
    residues: [usize; 3],
    phase: usize,
) -> Result<(), Box<dyn std::error::Error>> {
    let left = placed_array(size, residues[0], Role::Left, phase)?;
    let right = placed_array(size, residues[1], Role::Right, phase)?;
    let out = placed_array(size, residues[2], Role::Output, phase)?;
    assert!(!left.array.shares_storage(&right.array));
    assert!(!left.array.shares_storage(&out.array));
    assert!(!right.array.shares_storage(&out.array));
    assert!(left.offset < right.offset && right.offset < out.offset);
    for _ in 0..2 {
        binary_ufunc_into(BinaryOp::Add, &left.array, &right.array, &out.array)?;
        check_output(&out, phase, residues);
        // Whole snapshots cover both logical input bit patterns (including
        // signaling/quiet NaNs) and their complete prefix/suffix sentinels.
        assert_eq!(left.array.snapshot_buffer(), left.original);
        assert_eq!(right.array.snapshot_buffer(), right.original);
    }
    Ok(())
}

#[test]
fn preallocated_add_preserves_values_and_guards_at_all_f64_residues(
) -> Result<(), Box<dyn std::error::Error>> {
    // This 16-row orthogonal arrangement covers every left/right, left/output
    // and right/output residue pair, without a 4 x 4 x 4 Cartesian expansion.
    for left in 0..4 {
        for right in 0..4 {
            let residues = [left * 8, right * 8, ((left + right) % 4) * 8];
            for size in [
                1, 2, 3, 4, 5, 7, 8, 9, 15, 16, 17, 31, 32, 33, 999, 1000, 1001,
            ] {
                check_case(size, residues, left * 4 + right)?;
            }
        }
    }
    Ok(())
}

#[test]
fn special_values_work_in_every_vector_lane_and_scalar_tail(
) -> Result<(), Box<dyn std::error::Error>> {
    // Rotate the edge table through every lane and scalar tail, also crossing
    // 16-element boundaries to cover future blocked-loop changes. Independent
    // residues exercise split stores.
    for phase in 0..VALUES.len() {
        for size in [9, 17, 33] {
            check_case(size, [24, 8, 16], phase)?;
        }
    }
    Ok(())
}

#[test]
fn empty_preallocated_add_leaves_all_guarded_storage_untouched(
) -> Result<(), Box<dyn std::error::Error>> {
    for residue in [0, 8, 16, 24] {
        check_case(0, [residue, (residue + 8) % 32, (residue + 16) % 32], 0)?;
        let source = placed_array(17, residue, Role::Left, 0)?;
        let empty = source.array.slice_axis(0, Some(3), Some(3), 1)?;
        assert!(empty.offset() > 0);
        add_and_check_written_span(&empty, &empty, &empty)?;
        assert_eq!(source.array.snapshot_buffer(), source.original);
    }
    Ok(())
}

fn add_and_check_written_span(
    left: &NdArray,
    right: &NdArray,
    out: &NdArray,
) -> Result<(), Box<dyn std::error::Error>> {
    // Capture both logical inputs before Add. An aliased output is deliberately
    // not poisoned: doing so would destroy the source values being tested.
    let left_values = left.to_f64_vec()?;
    let right_values = right.to_f64_vec()?;
    assert_eq!(left_values.len(), left.size());
    assert_eq!(right_values.len(), right.size());
    assert_eq!(left_values.len(), right_values.len());
    let expected: Vec<f64> = left_values
        .iter()
        .zip(&right_values)
        .map(|(a, b)| a + b)
        .collect();
    let before = out.snapshot_buffer();
    binary_ufunc_into(BinaryOp::Add, left, right, out)?;
    assert_eq!(out.shape(), [expected.len()]);
    assert_eq!(out.dtype(), DType::Float64);
    assert!(out.is_c_contiguous());
    let after = out.snapshot_buffer();
    let end = out.offset() + expected.len() * 8;
    assert_eq!(after.len(), before.len());
    assert_eq!(&after[..out.offset()], &before[..out.offset()]);
    assert_eq!(&after[end..], &before[end..]);
    // Decode the exact checked span already captured above: another conversion
    // and zip could hide a truncated vector from the output converter.
    for (index, (element, expected)) in after[out.offset()..end]
        .chunks_exact(8)
        .zip(expected)
        .enumerate()
    {
        let mut encoded = [0; 8];
        encoded.copy_from_slice(element);
        let actual = f64::from_ne_bytes(encoded);
        if expected.is_nan() {
            assert!(actual.is_nan(), "aliased Add index {index}: {actual}");
        } else {
            assert_eq!(
                actual.to_bits(),
                expected.to_bits(),
                "aliased Add index {index}"
            );
        }
    }
    Ok(())
}

#[test]
fn shared_read_views_preserve_their_storage_with_distinct_output(
) -> Result<(), Box<dyn std::error::Error>> {
    for size in [9, 17, 33] {
        let width = size as isize;
        for right_start in [0, 1] {
            let source = placed_array(size + 8, 24, Role::Left, 0)?;
            let left = source.array.slice_axis(0, Some(0), Some(width), 1)?;
            let right =
                source
                    .array
                    .slice_axis(0, Some(right_start), Some(right_start + width), 1)?;
            let out = placed_array(size, 8, Role::Output, 0)?;
            assert!(left.shares_storage(&right));
            assert!(!left.shares_storage(&out.array));
            assert!(left.offset() > 0 && right.offset() > 0);
            add_and_check_written_span(&left, &right, &out.array)?;
            assert_eq!(source.array.snapshot_buffer(), source.original);
        }
    }
    Ok(())
}

#[test]
fn output_views_aliasing_either_input_obey_snapshot_semantics(
) -> Result<(), Box<dyn std::error::Error>> {
    for size in [9, 17, 33] {
        let width = size as isize;
        for alias_right in [false, true] {
            // Exact alias, forward/backward overlap, and disjoint views of the
            // same owner all require the core's snapshot/lock boundary.
            for (input_start, output_start) in [(0, 0), (0, 1), (1, 0), (0, width)] {
                let source_role = if alias_right { Role::Right } else { Role::Left };
                let other_role = if alias_right { Role::Left } else { Role::Right };
                let source = placed_array(size * 2, 16, source_role, 0)?;
                let other = placed_array(size, 24, other_role, 0)?;
                let input =
                    source
                        .array
                        .slice_axis(0, Some(input_start), Some(input_start + width), 1)?;
                let out = source.array.slice_axis(
                    0,
                    Some(output_start),
                    Some(output_start + width),
                    1,
                )?;
                assert!(input.shares_storage(&out));
                assert!(!other.array.shares_storage(&out));
                assert!(input.offset() > 0 && out.offset() > 0);
                let (left, right) = if alias_right {
                    (&other.array, &input)
                } else {
                    (&input, &other.array)
                };
                add_and_check_written_span(left, right, &out)?;
                assert_eq!(other.array.snapshot_buffer(), other.original);
            }
        }
    }
    Ok(())
}

#[test]
fn output_sharing_both_input_owners_uses_original_logical_values(
) -> Result<(), Box<dyn std::error::Error>> {
    for size in [9, 17, 33] {
        let width = size as isize;
        for (left_start, right_start, out_start) in [(0, 0, 0), (0, 2, 1)] {
            let source = placed_array(size + 8, 8, Role::Left, 0)?;
            let left = source
                .array
                .slice_axis(0, Some(left_start), Some(left_start + width), 1)?;
            let right =
                source
                    .array
                    .slice_axis(0, Some(right_start), Some(right_start + width), 1)?;
            let out = source
                .array
                .slice_axis(0, Some(out_start), Some(out_start + width), 1)?;
            assert!(left.shares_storage(&right) && left.shares_storage(&out));
            assert!(left.offset() > 0 && right.offset() > 0 && out.offset() > 0);
            add_and_check_written_span(&left, &right, &out)?;
        }
    }
    Ok(())
}
