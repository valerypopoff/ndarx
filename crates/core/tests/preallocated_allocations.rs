//! Allocation regressions for a warmed, uncontended, same-shape core call.
//! This test executable alone wraps System; counts are scoped to the test thread.

use ndarx_core::flags::ArrayFlags;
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

// SAFETY: all pointers, layouts and return values are forwarded unchanged to
// System. Recording touches only const-initialized, destructor-free Cell data.
unsafe impl GlobalAlloc for ObservedSystem {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        record(layout.size());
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
