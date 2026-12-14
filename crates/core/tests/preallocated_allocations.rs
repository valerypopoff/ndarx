//! Allocation regressions for warmed, uncontended core calls.
//! This test executable alone wraps System; counts are scoped to the test thread.

use ndarx_core::flags::ArrayFlags;
use ndarx_core::stats::{std_all, std_axis, var_all, var_axis};
use ndarx_core::ufunc::{binary_ufunc_into, BinaryOp};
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
