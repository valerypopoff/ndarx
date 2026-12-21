//! Allocation regressions for warmed, uncontended core calls.
//! This test executable alone wraps System; counts are scoped to the test thread.

use ndarx_core::flags::ArrayFlags;
use ndarx_core::stats::{std_all, std_axis, var_all, var_axis};
use ndarx_core::ufunc::{binary_ufunc, binary_ufunc_inplace, binary_ufunc_into, BinaryOp};
use ndarx_core::{DType, NdArray};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::sync::Arc;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Requests {
    calls: usize,
    bytes: usize,
}

thread_local! {
    // Const initialization and Copy-only access cannot allocate. try_with also
    // permits untracked allocator calls during thread teardown.
    static REQUESTS: Cell<Option<Requests>> = const { Cell::new(None) };
    static DENY_ONCE: Cell<Option<usize>> = const { Cell::new(None) };
}

fn record(bytes: usize) {
    let _ = REQUESTS.try_with(|state| {
        if let Some(previous) = state.get() {
            state.set(Some(Requests {
                calls: previous.calls.saturating_add(1),
                bytes: previous.bytes.saturating_add(bytes),
            }));
        }
    });
}

struct ObservedSystem;

// SAFETY: the failure test returns null before allocation for one matching
// request on its own thread. All other calls pass through to System unchanged.
// Recording touches only const-initialized, destructor-free Cell data.
unsafe impl GlobalAlloc for ObservedSystem {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        record(layout.size());
        if DENY_ONCE.try_with(|size| {
            if size.get() != Some(layout.size()) {
                return false;
            }
            size.set(None);
            true
        }) == Ok(true)
        {
            return std::ptr::null_mut();
        }
        unsafe { System.alloc(layout) }
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        record(layout.size());
        unsafe { System.alloc_zeroed(layout) }
    }

    unsafe fn realloc(&self, pointer: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        record(size);
        unsafe { System.realloc(pointer, layout, size) }
    }

    unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
        unsafe { System.dealloc(pointer, layout) }
    }
}

#[global_allocator]
static ALLOCATOR: ObservedSystem = ObservedSystem;

fn observe<T>(operation: impl FnOnce() -> T) -> (T, Option<Requests>) {
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            REQUESTS.with(|state| state.set(None));
        }
    }
    REQUESTS.with(|state| {
        assert!(state.get().is_none(), "nested allocation observation");
        state.set(Some(Requests::default()));
    });
    let reset = Reset;
    let result = operation();
    let requests = REQUESTS.with(Cell::get);
    drop(reset);
    (result, requests)
}

#[test]
fn widening_needs_only_the_output_and_can_retry() -> Result<(), Box<dyn std::error::Error>> {
    // Use an odd length above the pool limit so the allocation is observable.
    let n = 1_100_003;
    let owner = NdArray::try_zeros(&[n + 1], DType::Float32)?;
    let input = owner.slice_axis(0, Some(1), None, 1)?;
    input.set_item_scalar(&[0], -0.0)?;
    input.set_item_scalar(&[n - 1], 1.25)?;
    DENY_ONCE.with(|size| size.set(Some(n * 8)));
    let failure = input.astype(DType::Float64);
    assert!(DENY_ONCE.with(Cell::take).is_none());
    assert!(failure.is_err());

    let (result, requests) = observe(|| input.astype(DType::Float64));
    let output = result?;
    assert!(requests.is_some_and(|r| r.bytes < n * 8 + 4096));
    assert!(!output.shares_storage(&input));
    assert!(output.item(&[0])?.is_sign_negative());
    assert_eq!(output.item(&[n - 1])?, 1.25);
    assert_eq!(owner.item(&[n])?, 1.25);
    Ok(())
}

#[test]
fn cow_failed_first_write_is_retryable_through_a_view() -> Result<(), Box<dyn std::error::Error>> {
    let n = 1_100_000;
    let a = NdArray::try_zeros(&[n], DType::Float64)?;
    let (copy, requests) = observe(|| a.try_copy_on_write());
    let b = copy?;
    assert!(requests.is_some_and(|r| r.bytes < 4096));
    let view = b.slice_axis(0, Some(1), Some(3), 1)?;
    // A failed overlap snapshot must also be recoverable before detaching.
    DENY_ONCE.with(|size| size.set(Some(n * 8)));
    let failure = b.set_item_from_array(&[], &a);
    assert!(DENY_ONCE.with(Cell::take).is_none());
    assert!(failure.is_err());
    assert!(a.allocation_info() == b.allocation_info());
    DENY_ONCE.with(|size| size.set(Some(n * 8)));
    let failure = binary_ufunc_into(BinaryOp::Add, &b, &b, &b);
    assert!(DENY_ONCE.with(Cell::take).is_none());
    assert!(failure.is_err());
    assert!(a.allocation_info() == b.allocation_info());
    assert_eq!(b.item(&[2])?, 0.);
    DENY_ONCE.with(|size| size.set(Some(n * 8)));
    let failure = view.set_item_scalar(&[1], 12.);
    assert!(DENY_ONCE.with(Cell::take).is_none());
    assert!(failure.is_err());
    assert!(a.allocation_info() == b.allocation_info());
    assert_eq!(view.item(&[1])?, 0.);
    let (retry, requests) = observe(|| view.set_item_scalar(&[1], 12.));
    retry?;
    assert!(requests.is_some_and(|r| (n * 8..n * 8 + 4096).contains(&r.bytes)));
    assert_eq!(b.item(&[2])?, 12.);
    assert_eq!(a.item(&[2])?, 0.);
    let (again, requests) = observe(|| b.set_item_scalar(&[2], 13.));
    again?;
    assert!(requests.is_some_and(|r| r.bytes < 4096));
    assert_eq!(view.item(&[1])?, 13.);
    Ok(())
}

#[test]
fn recorder_observes_allocation_and_reallocation_without_changing_values() {
    let (mut values, requests) = observe(|| std::hint::black_box(vec![42_u64; 7]));
    assert!(requests.is_some_and(|count| count.calls > 0 && count.bytes >= 56));
    assert_eq!(values, [42; 7]);
    let (_, requests) = observe(|| std::hint::black_box(&mut values).reserve_exact(11));
    assert!(requests.is_some_and(|count| count.calls > 0 && count.bytes >= 144));
    assert_eq!(values, [42; 7]);
    let (_, requests) = observe(|| std::hint::black_box(values.len()));
    assert_eq!(requests, Some(Requests::default()));
}

#[test]
fn normalization_row_broadcast_scratch_is_independent_of_owner_size(
) -> Result<(), Box<dyn std::error::Error>> {
    let mut largest = 0;
    for dtype in [DType::Float64, DType::Float32] {
        let rows = 100_000;
        let cols = 8;
        let owner = NdArray::from_f64_vec(&vec![14.; rows * cols], &[rows, cols], dtype)?;
        let centers = NdArray::from_f64_vec(&[2.; 8], &[cols], dtype)?;
        let scales = NdArray::from_f64_vec(&[3.; 8], &[cols], dtype)?;
        for (start, stop, step) in [(1, 5, 1), (7, 27, 2), (40, 30, -1), (50, 100_000, 1)] {
            let block = owner.slice_axis(0, Some(start), Some(stop), step)?;
            let (centered, sub) = observe(|| binary_ufunc(BinaryOp::Subtract, &block, &centers));
            let centered = centered?;
            let (expected, div) = observe(|| binary_ufunc(BinaryOp::Divide, &centered, &scales));
            let expected = expected?;
            let (result, inplace) = observe(|| {
                binary_ufunc_inplace(BinaryOp::Subtract, &block, &centers)?;
                binary_ufunc_inplace(BinaryOp::Divide, &block, &scales)
            });
            result?;
            let scratch = inplace.ok_or("missing allocation count")?.bytes;
            let subtract = sub.ok_or("missing subtraction count")?.bytes;
            let divide = div.ok_or("missing division count")?.bytes;
            largest = largest.max(scratch);
            eprintln!(
                "{dtype:?} rows={} step={step}: subtract={subtract} divide={divide} in-place pair={scratch}",
                block.shape()[0]
            );
            assert_eq!(block.to_f64_vec()?, expected.to_f64_vec()?);
            assert!(!block.shares_storage(&centered));
            assert!(!expected.shares_storage(&centered));
            assert_eq!(centered.item(&[0, 0])?, 12.);
        }
        for row in [0, 5, 8, 30, 41, 49] {
            assert_eq!(owner.item(&[row, 0])?, 14.);
        }
        assert_eq!(centers.item(&[0])?, 2.);
        assert_eq!(scales.item(&[0])?, 3.);
    }
    assert!(
        largest < 4096,
        "in-place row arithmetic requested {largest} bytes"
    );
    Ok(())
}

#[cfg(feature = "benchmark-diagnostics")]
#[test]
fn normalization_allocates_one_result_and_recovers_after_denial(
) -> Result<(), Box<dyn std::error::Error>> {
    use ndarx_core::normalization::normalize_columns;
    for dtype in [DType::Float32, DType::Float64] {
        // Both widths exceed the largest pooled buffer, so a second result
        // or a snapshot cannot be hidden by reuse.
        let rows = 300_000;
        let bytes = rows * 8 * dtype.itemsize();
        let owner = NdArray::try_zeros(&[rows + 2, 8], dtype)?;
        let x = owner.slice_axis(0, Some(1), Some(rows as isize + 1), 1)?;
        let means = NdArray::from_f64_vec(&[3.; 8], &[8], dtype)?;
        let scales = NdArray::from_f64_vec(&[2.; 8], &[8], dtype)?;
        DENY_ONCE.with(|size| size.set(Some(bytes)));
        let rejected = normalize_columns(&x, &means, &scales);
        assert!(DENY_ONCE.with(Cell::take).is_none());
        assert!(rejected.is_err());
        let (result, requests) = observe(|| normalize_columns(&x, &means, &scales));
        let result = result?;
        let requested = requests.ok_or("missing allocation count")?.bytes;
        eprintln!("{dtype:?} output={bytes} requested={requested}");
        assert!((bytes..bytes + 4096).contains(&requested));
        assert_eq!(result.item(&[rows - 1, 7])?, -1.5);
        assert_eq!(owner.item(&[rows, 7])?, 0.);
        let tiny = x.slice_axis(0, Some(2), Some(6), 1)?;
        let (small, requests) = observe(|| normalize_columns(&tiny, &means, &scales));
        assert_eq!(small?.item(&[3, 7])?, -1.5);
        assert!(requests.is_some_and(|r| r.bytes < 4096));
    }
    Ok(())
}

#[test]
fn normalization_respects_unaligned_bytes_and_overlapping_rows(
) -> Result<(), Box<dyn std::error::Error>> {
    for dtype in [DType::Float32, DType::Float64] {
        let width = dtype.itemsize() as isize;
        let matrix = |stride: isize| {
            // Byte offset 1 deliberately rules out aligned typed borrows.
            let mut bytes = vec![0_u8];
            for v in [10_f64, 20., 30., 40.] {
                if dtype == DType::Float64 {
                    bytes.extend_from_slice(&v.to_ne_bytes());
                } else {
                    bytes.extend_from_slice(&(v as f32).to_ne_bytes());
                }
            }
            NdArray::from_raw_parts(
                Arc::new(bytes),
                vec![2, 2],
                vec![stride, width],
                1,
                dtype,
                ArrayFlags::new_c_owned(&[2, 2]),
            )
        };
        let row = NdArray::from_f64_vec(&[2., 4.], &[2], dtype)?;
        let dense = matrix(2 * width)?;
        binary_ufunc_inplace(BinaryOp::Divide, &dense, &row)?;
        assert_eq!(dense.to_f64_vec()?, [5., 5., 15., 10.]);

        // The second row starts at the first row's last element. Both
        // operations must read the original 20 before the last write wins.
        let overlap = matrix(width)?;
        binary_ufunc_inplace(BinaryOp::Subtract, &overlap, &row)?;
        assert_eq!(overlap.to_f64_vec()?, [8., 18., 18., 26.]);
    }
    Ok(())
}

#[test]
fn normalization_detaches_a_shared_copy_once_even_through_a_slice(
) -> Result<(), Box<dyn std::error::Error>> {
    let original = NdArray::try_zeros(&[140_000, 8], DType::Float64)?;
    let copy = original.try_copy_on_write()?;
    let slice = copy.slice_axis(0, Some(2), Some(6), 2)?;
    let row = NdArray::from_f64_vec(&[2.; 8], &[8], DType::Float64)?;
    assert!(original.allocation_info() == copy.allocation_info());
    // Other platforms detach via a Vec. macOS may use mapped storage.
    #[cfg(not(target_os = "macos"))]
    {
        DENY_ONCE.with(|size| size.set(Some(140_000 * 8 * 8)));
        let result = binary_ufunc_inplace(BinaryOp::Subtract, &slice, &row);
        assert!(DENY_ONCE.with(Cell::take).is_none());
        assert!(result.is_err());
        assert_eq!(copy.item(&[2, 0])?, 0.);
        assert!(original.allocation_info() == copy.allocation_info());
    }
    binary_ufunc_inplace(BinaryOp::Subtract, &slice, &row)?;
    assert!(original.allocation_info() != copy.allocation_info());
    let (result, requests) = observe(|| binary_ufunc_inplace(BinaryOp::Divide, &slice, &row));
    result?;
    assert!(requests.is_some_and(|r| r.bytes < 4096));
    assert_eq!(copy.item(&[2, 0])?, -1.);
    assert_eq!(copy.item(&[3, 0])?, 0.);
    assert_eq!(copy.item(&[4, 7])?, -1.);
    assert_eq!(original.item(&[2, 0])?, 0.);
    Ok(())
}

#[test]
fn copy_f64_into_makes_no_heap_requests_for_contiguous_or_strided_exports(
) -> Result<(), Box<dyn std::error::Error>> {
    for size in [0, 1, 1_000, 1_000_000] {
        for dtype in [DType::Float64, DType::Int32] {
            let input = NdArray::from_f64_vec(&vec![3.; size], &[size], dtype)?;
            let reversed = input.slice_axis(0, None, None, -1)?;
            let mut destination = vec![0; size * 8];
            for array in [&input, &reversed] {
                array.copy_f64_into(&mut destination)?;
                let (result, requests) = observe(|| array.copy_f64_into(&mut destination));
                result?;
                assert_eq!(requests, Some(Requests::default()), "{size} {dtype:?}");
                for bytes in destination.chunks_exact(8) {
                    assert_eq!(f64::from_ne_bytes(bytes.try_into()?), 3.);
                }
            }
        }
    }
    Ok(())
}

#[test]
fn copy_f32_into_makes_no_heap_requests_for_contiguous_or_strided_exports(
) -> Result<(), Box<dyn std::error::Error>> {
    for size in [0, 1, 1_000, 1_000_000] {
        let input = NdArray::from_f64_vec(&vec![3.; size], &[size], DType::Float32)?;
        let reversed = input.slice_axis(0, None, None, -1)?;
        let mut destination = vec![0; size * 4];
        for array in [&input, &reversed] {
            array.copy_f32_into(&mut destination)?;
            let (result, requests) = observe(|| array.copy_f32_into(&mut destination));
            result?;
            assert_eq!(requests, Some(Requests::default()), "{size}");
            for bytes in destination.chunks_exact(4) {
                assert_eq!(f32::from_ne_bytes(bytes.try_into()?), 3.);
            }
        }
    }
    Ok(())
}

#[test]
fn dense_transposed_matmul_does_not_stage_the_full_inputs() -> Result<(), Box<dyn std::error::Error>>
{
    let rows = 262_144;
    let nbytes = rows * 8 * 8;
    let mut bytes = vec![0; nbytes + 7];
    let offset = bytes.as_ptr().align_offset(8);
    for target in bytes[offset..offset + nbytes].chunks_exact_mut(8) {
        target.copy_from_slice(&1_f64.to_ne_bytes());
    }
    let input = NdArray::from_raw_parts(
        Arc::new(bytes),
        vec![rows, 8],
        vec![64, 8],
        offset,
        DType::Float64,
        ArrayFlags::new_c_owned(&[rows, 8]),
    )?;
    let transposed = input.transpose();
    drop(ndarx_core::blas::matmul(&transposed, &input)?);
    let (result, requests) = observe(|| ndarx_core::blas::matmul(&transposed, &input));
    let result = result?;
    assert!(
        requests.is_some_and(|count| count.bytes < input.nbytes()),
        "full input staging reappeared: {requests:?}"
    );
    assert_eq!(result.shape(), &[8, 8]);
    assert_eq!(result.to_f64_vec()?, vec![rows as f64; 64]);
    assert!(!result.shares_storage(&input));
    Ok(())
}

#[test]
fn float32_views_statistics_and_gemm_do_not_widen_full_inputs(
) -> Result<(), Box<dyn std::error::Error>> {
    let rows = 262_144;
    let nbytes = rows * 8 * 4;
    let mut bytes = vec![0; nbytes + 3];
    let offset = bytes.as_ptr().align_offset(4);
    for target in bytes[offset..offset + nbytes].chunks_exact_mut(4) {
        target.copy_from_slice(&1_f32.to_ne_bytes());
    }
    let input = NdArray::from_raw_parts(
        Arc::new(bytes),
        vec![rows, 8],
        vec![32, 4],
        offset,
        DType::Float32,
        ArrayFlags::new_c_owned(&[rows, 8]),
    )?;
    let transposed = input.transpose();
    drop(ndarx_core::blas::matmul(&transposed, &input)?);
    let (result, requests) = observe(|| ndarx_core::blas::matmul(&transposed, &input));
    let result = result?;
    assert!(
        requests.is_some_and(|count| count.bytes < input.nbytes()),
        "Float32 input staging: {requests:?}"
    );
    assert_eq!(result.dtype(), DType::Float32);
    assert_eq!(result.to_f64_vec()?, vec![rows as f64; 64]);
    assert!(!result.shares_storage(&input));
    for view in [&input, &transposed] {
        let (result, requests) = observe(|| var_all(view, 0));
        assert_eq!(result?, 0.);
        assert_eq!(requests, Some(Requests::default()));
    }
    for operation in [var_axis, std_axis] {
        let (result, requests) = observe(|| operation(&input, 0, 0, false));
        let result = result?;
        assert_eq!(result.dtype(), DType::Float32);
        assert!(
            requests.is_some_and(|count| count.bytes < 16 * 1024),
            "{requests:?}"
        );
        assert_eq!(result.to_f64_vec()?, vec![0.; 8]);
    }
    Ok(())
}

#[test]
fn same_shape_preallocated_f64_add_makes_no_heap_requests() -> Result<(), Box<dyn std::error::Error>>
{
    // Stay below the parallel threshold: thread-pool setup and contended-lock
    // allocation are outside this narrow contract. Keep byte ownership, but
    // align the logical span explicitly: Vec<u8> itself promises only align 1.
    for size in [1, 1_000, 100_000] {
        let array = |value: f64| {
            let alignment = std::mem::align_of::<f64>();
            let nbytes = size * std::mem::size_of::<f64>();
            let mut bytes = vec![0_u8; nbytes + alignment - 1];
            let offset = bytes.as_ptr().align_offset(alignment);
            assert!(offset < alignment);
            for element in bytes[offset..offset + nbytes].chunks_exact_mut(8) {
                element.copy_from_slice(&value.to_ne_bytes());
            }
            // A sole-owner Arc<Vec<u8>> is unwrapped without copying by the
            // checked constructor, preserving the aligned span in byte storage.
            NdArray::from_raw_parts(
                Arc::new(bytes),
                vec![size],
                vec![8],
                offset,
                DType::Float64,
                ArrayFlags::new_c_owned(&[size]),
            )
        };
        let left = array(2.0)?;
        let right = array(3.0)?;
        let out = array(0.0)?;
        binary_ufunc_into(BinaryOp::Add, &left, &right, &out)?;
        let (result, requests) = observe(|| binary_ufunc_into(BinaryOp::Add, &left, &right, &out));
        result?;
        assert_eq!(requests, Some(Requests::default()), "size {size}");
        assert_eq!(out.item(&[0])?, 5.0);
        assert_eq!(out.item(&[size - 1])?, 5.0);
        assert_eq!(left.item(&[0])?, 2.0);
        assert_eq!(right.item(&[0])?, 3.0);
    }
    Ok(())
}

fn statistics_input(dtype: DType) -> Result<NdArray, Box<dyn std::error::Error>> {
    // Explicitly align byte-owned storage: Vec<u8> does not promise typed
    // alignment. Padding and a row slice exercise a nonzero logical offset.
    let rows = 8_194;
    let cols = 8;
    let itemsize = dtype.itemsize();
    let mut bytes = vec![0; rows * cols * itemsize + itemsize - 1];
    let offset = bytes.as_ptr().align_offset(itemsize);
    for (index, target) in bytes[offset..offset + rows * cols * itemsize]
        .chunks_exact_mut(itemsize)
        .enumerate()
    {
        let column = index % cols;
        let sign = if index / cols % 2 == 0 { -1 } else { 1 };
        let value = 10 * column as i32 + sign * (column as i32 + 1);
        match dtype {
            DType::Float64 => target.copy_from_slice(&f64::from(value).to_ne_bytes()),
            DType::Float32 => target.copy_from_slice(&(value as f32).to_ne_bytes()),
            DType::Int32 => target.copy_from_slice(&value.to_ne_bytes()),
            _ => unreachable!("only tested statistics dtypes"),
        }
    }
    let owner = NdArray::from_raw_parts(
        Arc::new(bytes),
        vec![rows, cols],
        vec![(cols * itemsize) as isize, itemsize as isize],
        offset,
        dtype,
        ArrayFlags::new_c_owned(&[rows, cols]),
    )?;
    Ok(owner.slice_axis(0, Some(1), Some(8_193), 1)?)
}

#[test]
fn contiguous_scalar_statistics_make_no_heap_requests() -> Result<(), Box<dyn std::error::Error>> {
    for dtype in [DType::Float64, DType::Float32, DType::Int32] {
        let input = statistics_input(dtype)?;
        for operation in [var_all, std_all] {
            let expected = operation(&input, 0)?;
            let (result, requests) = observe(|| operation(&input, 0));
            assert_eq!(result?, expected);
            assert_eq!(requests, Some(Requests::default()), "dtype {dtype:?}");
        }
    }
    Ok(())
}

#[test]
fn float64_view_statistics_make_no_heap_requests() -> Result<(), Box<dyn std::error::Error>> {
    let input = statistics_input(DType::Float64)?;
    let row = input.slice_axis(0, Some(0), Some(1), 1)?;
    for view in [
        input.slice_axis(0, None, None, -1)?,
        input.slice_axis(1, Some(1), None, 2)?.transpose(),
        row.broadcast_to(&[8_193, 8])?,
    ] {
        assert!(view.shares_storage(&input));
        let dense = NdArray::from_f64_vec(&view.to_f64_vec()?, view.shape(), DType::Float64)?;
        for operation in [var_all, std_all] {
            for ddof in [0, 1] {
                let expected = operation(&dense, ddof)?;
                let (result, requests) = observe(|| operation(&view, ddof));
                assert_eq!(result?.to_bits(), expected.to_bits());
                assert_eq!(
                    requests,
                    Some(Requests::default()),
                    "{:?}",
                    view.strides_bytes()
                );
            }
        }
    }
    Ok(())
}

#[test]
fn scaled_std_keeps_scratch_bounded() -> Result<(), Box<dyn std::error::Error>> {
    for (dtype, exponent) in [(DType::Float64, 700), (DType::Float32, 100)] {
        for power in [exponent, -exponent] {
            let s = 2.0_f64.powi(power);
            let data = [s, s, -s, -s].repeat(4096);
            let input = NdArray::from_f64_vec(&data, &[8192, 2], dtype)?;
            let view = input.slice_axis(0, None, None, -1)?;
            let (global, requests) = observe(|| std_all(&view, 0));
            assert_eq!(requests, Some(Requests::default()));
            assert_eq!(global?, s);
            let (axis, requests) = observe(|| std_axis(&view, 0, 0, false));
            assert!(requests.is_some_and(|r| r.bytes < 4096), "{requests:?}");
            let axis = axis?;
            assert_eq!(axis.item(&[1])?, s);
            assert!(!axis.shares_storage(&view));
        }
    }
    Ok(())
}

#[test]
fn contiguous_axis_statistics_do_not_copy_the_input() -> Result<(), Box<dyn std::error::Error>> {
    let input = statistics_input(DType::Float64)?;
    for (index, operation) in [var_axis, std_axis].into_iter().enumerate() {
        drop(operation(&input, 0, 0, false)?);
        let (result, requests) = observe(|| operation(&input, 0, 0, false));
        let result = result?;
        assert!(
            requests.is_some_and(|count| count.bytes < 16 * 1024),
            "{requests:?}"
        );
        for column in 0..8 {
            let scale = (column + 1) as f64;
            assert_eq!(
                result.item(&[column])?,
                if index == 0 { scale * scale } else { scale }
            );
        }
        assert!(!result.shares_storage(&input));
    }
    Ok(())
}
