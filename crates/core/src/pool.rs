// Thread-local buffer pool for reducing allocation overhead in repeated operations.
//
// When NdArray outputs are created in tight loops (benchmarks, streaming data),
// each call allocates a fresh Vec<u8> that becomes garbage after use.
// This pool reclaims buffers on NdArray drop and reuses them for new allocations,
// avoiding repeated malloc/free cycles and reducing GC pressure.

use std::cell::{Cell, RefCell};

/// Size classes used for pooled buffers (bytes).
const SIZE_CLASSES: [usize; 9] = [
    4 * 1024,
    8 * 1024,
    16 * 1024,
    32 * 1024,
    64 * 1024,
    128 * 1024,
    256 * 1024,
    512 * 1024,
    1024 * 1024,
];

/// Number of explicit size-class buckets plus one "large" bucket.
const NUM_BUCKETS: usize = SIZE_CLASSES.len() + 1;

/// Maximum number of buffers to keep per bucket.
const MAX_PER_BUCKET: usize = 8;

/// Minimum buffer size worth pooling (below this, allocation is cheap enough).
const MIN_POOL_BYTES: usize = 4096;

/// Largest single allocation retained after an operation completes.
///
/// The explicit size classes stop at 1 MiB; the large bucket covers a bounded
/// 1-8 MiB window. Bigger arrays are returned to the allocator so the
/// count-based bucket limit cannot pin several GiB per thread.
const MAX_POOLABLE_BYTES: usize = 8 * 1024 * 1024;

type Buckets = Vec<Vec<Vec<u8>>>;

#[inline]
fn new_buckets() -> Buckets {
    (0..NUM_BUCKETS)
        .map(|_| Vec::with_capacity(MAX_PER_BUCKET))
        .collect()
}

#[inline]
fn class_capacity_for_bucket(bucket_idx: usize) -> Option<usize> {
    if bucket_idx < SIZE_CLASSES.len() {
        Some(SIZE_CLASSES[bucket_idx])
    } else {
        None
    }
}

#[inline]
fn normalized_alloc_capacity(min_capacity: usize) -> usize {
    let bucket_idx = bucket_index_for_size(min_capacity);
    class_capacity_for_bucket(bucket_idx).unwrap_or(min_capacity)
}

thread_local! {
    static BUFFER_POOL: RefCell<Buckets> = RefCell::new(new_buckets());
    static ARENA_POOL_STACK: RefCell<Vec<Buckets>> = const { RefCell::new(Vec::new()) };
    static ARENA_DEPTH: Cell<u32> = const { Cell::new(0) };
}

#[inline]
fn update_arena_depth_from_len(len: usize) {
    let depth = u32::try_from(len).unwrap_or(u32::MAX);
    ARENA_DEPTH.with(|d| d.set(depth));
}

#[inline]
fn sync_arena_depth_empty() {
    ARENA_DEPTH.with(|d| d.set(0));
}

#[inline]
fn try_take_from_arena(start_bucket: usize, min_capacity: usize) -> Option<Vec<u8>> {
    ARENA_POOL_STACK.with(|stack| {
        let mut stack = stack.borrow_mut();
        let Some(current) = stack.last_mut() else {
            // Defensive self-heal if depth bookkeeping is stale.
            sync_arena_depth_empty();
            return None;
        };
        for bucket_idx in start_bucket..SIZE_CLASSES.len() {
            let bucket = &mut current[bucket_idx];
            if let Some(mut buf) = bucket.pop() {
                buf.clear();
                return Some(buf);
            }
        }
        let large_bucket = &mut current[SIZE_CLASSES.len()];
        if let Some(buf_idx) = large_bucket
            .iter()
            .position(|b| b.capacity() >= min_capacity)
        {
            let mut buf = large_bucket.swap_remove(buf_idx);
            buf.clear();
            return Some(buf);
        }
        None
    })
}

#[inline]
fn bucket_index_for_size(size: usize) -> usize {
    if size <= SIZE_CLASSES[0] {
        return 0;
    }
    // O(1) lookup via bit tricks: SIZE_CLASSES[0] = 4KB = 2^12,
    // each subsequent class doubles, so index = log2(size-1) - 11.
    let log2 = (usize::BITS - (size - 1).leading_zeros()) as usize; // ceil-log2-ish
    let idx = log2.saturating_sub(12); // 4KB = 2^12 is bucket 0
    if idx >= SIZE_CLASSES.len() {
        SIZE_CLASSES.len()
    } else {
        idx
    }
}

#[inline]
fn try_push_into_pool(mut buf: Vec<u8>, pool: &mut [Vec<Vec<u8>>]) -> Option<Vec<u8>> {
    let cap = buf.capacity();
    if !(MIN_POOL_BYTES..=MAX_POOLABLE_BYTES).contains(&cap) {
        return Some(buf);
    }
    let bucket_idx = bucket_index_for_size(cap);
    if let Some(class_cap) = class_capacity_for_bucket(bucket_idx) {
        if cap < class_cap {
            return Some(buf);
        }
    }
    buf.clear();
    let bucket = &mut pool[bucket_idx];
    if bucket.len() < MAX_PER_BUCKET {
        bucket.push(buf);
        return None;
    }
    Some(buf)
}

/// Enter a native arena scope for pooled buffers.
#[inline]
pub fn arena_enter() {
    ARENA_POOL_STACK.with(|stack| {
        let mut stack = stack.borrow_mut();
        stack.push(new_buckets());
        update_arena_depth_from_len(stack.len());
    });
}

/// Exit a native arena scope and bulk-transfer remaining buffers.
#[inline]
pub fn arena_exit() {
    ARENA_POOL_STACK.with(|stack| {
        let mut stack = stack.borrow_mut();
        let Some(mut finished) = stack.pop() else {
            ARENA_DEPTH.with(|d| d.set(0));
            return;
        };
        update_arena_depth_from_len(stack.len());

        if let Some(parent) = stack.last_mut() {
            for bucket_idx in 0..NUM_BUCKETS {
                for buf in finished[bucket_idx].drain(..) {
                    let _ = try_push_into_pool(buf, parent);
                }
            }
            return;
        }

        BUFFER_POOL.with(|pool| {
            let mut pool = pool.borrow_mut();
            for bucket_idx in 0..NUM_BUCKETS {
                for buf in finished[bucket_idx].drain(..) {
                    let _ = try_push_into_pool(buf, &mut pool);
                }
            }
        });
    });
}

/// Take a buffer from the pool with at least `min_capacity` bytes.
/// Returns a pooled buffer if one of sufficient capacity exists, otherwise allocates fresh.
/// The returned buffer has length 0 but at least `min_capacity` bytes of capacity.
#[inline(always)]
pub fn take_buffer(min_capacity: usize) -> Vec<u8> {
    try_take_buffer(min_capacity)
        .unwrap_or_else(|_| Vec::with_capacity(normalized_alloc_capacity(min_capacity)))
}

/// Fallible variant of [`take_buffer`] for user-controlled allocation paths.
/// Reused pooled buffers cannot fail; fresh buffers use `try_reserve_exact` so
/// allocator rejection becomes an ordinary error rather than a Rust OOM abort.
pub fn try_take_buffer(min_capacity: usize) -> Result<Vec<u8>, std::collections::TryReserveError> {
    if min_capacity < MIN_POOL_BYTES {
        let mut buffer = Vec::new();
        buffer.try_reserve_exact(min_capacity)?;
        return Ok(buffer);
    }

    let start_bucket = bucket_index_for_size(min_capacity);

    // Fast path: skip arena borrow when no arena is active (common case).
    // Cell<u32> read is essentially free compared to RefCell::borrow_mut.
    if ARENA_DEPTH.with(|d| d.get()) > 0 {
        if let Some(buf) = try_take_from_arena(start_bucket, min_capacity) {
            return Ok(buf);
        }
    }

    let pooled = BUFFER_POOL.with(|pool| {
        let mut pool = pool.borrow_mut();

        for bucket_idx in start_bucket..SIZE_CLASSES.len() {
            let bucket = &mut pool[bucket_idx];
            if let Some(mut buf) = bucket.pop() {
                buf.clear();
                return Some(buf);
            }
        }

        let large_bucket = &mut pool[SIZE_CLASSES.len()];
        if let Some(buf_idx) = large_bucket
            .iter()
            .position(|b| b.capacity() >= min_capacity)
        {
            let mut buf = large_bucket.swap_remove(buf_idx);
            buf.clear();
            return Some(buf);
        }

        None
    });
    if let Some(buffer) = pooled {
        return Ok(buffer);
    }

    let mut buffer = Vec::new();
    buffer.try_reserve_exact(normalized_alloc_capacity(min_capacity))?;
    Ok(buffer)
}

/// Return a buffer to the pool for future reuse.
/// Only pools buffers above the minimum size threshold.
#[inline]
pub fn return_buffer(buf: Vec<u8>) {
    let cap = buf.capacity();
    if cap < MIN_POOL_BYTES {
        return;
    }
    // Fast path: skip arena borrow when no arena is active (common case).
    if ARENA_DEPTH.with(|d| d.get()) > 0 {
        let mut maybe_buf = Some(buf);
        ARENA_POOL_STACK.with(|stack| {
            let mut stack = stack.borrow_mut();
            let Some(current) = stack.last_mut() else {
                // Defensive self-heal if depth bookkeeping is stale.
                sync_arena_depth_empty();
                return;
            };
            if let Some(taken) = maybe_buf.take() {
                maybe_buf = try_push_into_pool(taken, current);
            }
        });
        // If arena consumed the buf (maybe_buf is None), we're done.
        // If arena stack was empty (maybe_buf is still Some), fall through to global pool.
        if let Some(buf) = maybe_buf {
            BUFFER_POOL.with(|pool| {
                let _ = try_push_into_pool(buf, &mut pool.borrow_mut());
            });
        }
        return;
    }

    BUFFER_POOL.with(|pool| {
        let _ = try_push_into_pool(buf, &mut pool.borrow_mut());
    });
}

/// Take a zeroed buffer of exactly `nbytes` length from the pool.
/// If a pooled buffer is available, it is resized and zeroed; otherwise a fresh one is allocated.
#[inline]
pub fn take_zeroed_buffer(nbytes: usize) -> Vec<u8> {
    let mut buf = take_buffer(nbytes);
    buf.resize(nbytes, 0);
    buf
}

/// Fallible zeroed allocation for user-controlled constructor paths.
pub fn try_take_zeroed_buffer(nbytes: usize) -> Result<Vec<u8>, std::collections::TryReserveError> {
    let mut buf = try_take_buffer(nbytes)?;
    buf.resize(nbytes, 0);
    Ok(buf)
}

/// Take a typed scratch buffer.
///
/// The historical function name is retained for callers, but the elements are
/// deliberately initialized. A safe `Vec<T>` may not claim uninitialized
/// elements in its length, and typed allocations are never borrowed from the
/// byte pool because doing so would change the allocation layout used at drop.
#[inline]
pub fn take_f64_buffer_uninit(count: usize) -> Vec<f64> {
    vec![0.0; count]
}

pub fn try_take_f64_buffer_uninit(
    count: usize,
) -> Result<Vec<f64>, std::collections::TryReserveError> {
    let mut values = Vec::new();
    values.try_reserve_exact(count)?;
    values.resize(count, 0.0);
    Ok(values)
}

/// See [`take_f64_buffer_uninit`].
#[inline]
pub fn take_f32_buffer_uninit(count: usize) -> Vec<f32> {
    vec![0.0; count]
}

pub fn try_take_f32_buffer_uninit(
    count: usize,
) -> Result<Vec<f32>, std::collections::TryReserveError> {
    let mut values = Vec::new();
    values.try_reserve_exact(count)?;
    values.resize(count, 0.0);
    Ok(values)
}

/// Copy a primitive vector into a byte allocation owned by the byte pool.
///
/// The copy is intentional: a `Vec<T>` allocation must be deallocated using
/// the same `Layout` it was allocated with. Re-owning it as `Vec<u8>` would
/// use a different alignment and is undefined behavior.
#[inline]
pub(crate) fn vec_pod_into_bytes<T: bytemuck::Pod>(values: Vec<T>) -> Vec<u8> {
    let source = bytemuck::cast_slice(values.as_slice());
    let mut bytes = take_buffer(source.len());
    bytes.extend_from_slice(source);
    bytes
}

#[inline]
pub fn vec_f64_into_bytes(v: Vec<f64>) -> Vec<u8> {
    vec_pod_into_bytes(v)
}

pub fn vec_f32_into_bytes(v: Vec<f32>) -> Vec<u8> {
    vec_pod_into_bytes(v)
}

pub fn vec_i32_into_bytes(v: Vec<i32>) -> Vec<u8> {
    vec_pod_into_bytes(v)
}

pub fn vec_i64_into_bytes(v: Vec<i64>) -> Vec<u8> {
    vec_pod_into_bytes(v)
}

/// See [`take_f64_buffer_uninit`].
#[inline]
pub fn take_i32_buffer_uninit(count: usize) -> Vec<i32> {
    vec![0; count]
}

pub fn try_take_i32_buffer_uninit(
    count: usize,
) -> Result<Vec<i32>, std::collections::TryReserveError> {
    let mut values = Vec::new();
    values.try_reserve_exact(count)?;
    values.resize(count, 0);
    Ok(values)
}

/// See [`take_f64_buffer_uninit`].
#[inline]
pub fn take_i64_buffer_uninit(count: usize) -> Vec<i64> {
    vec![0; count]
}

/// Take a zeroed `Vec<f64>` of `count` elements.
#[inline]
pub fn take_f64_buffer(count: usize) -> Vec<f64> {
    vec![0.0; count]
}

/// Take a zeroed `Vec<f32>` of `count` elements.
#[inline]
pub fn take_f32_buffer(count: usize) -> Vec<f32> {
    vec![0.0; count]
}

/// Take a zeroed `Vec<i32>` of `count` elements.
#[inline]
pub fn take_i32_buffer(count: usize) -> Vec<i32> {
    vec![0; count]
}

/// Take a zeroed `Vec<i64>` of `count` elements.
#[inline]
pub fn take_i64_buffer(count: usize) -> Vec<i64> {
    vec![0; count]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_typed_copy<T>(values: Vec<T>)
    where
        T: bytemuck::Pod,
    {
        let source_ptr = values.as_ptr().cast::<u8>();
        let expected = bytemuck::cast_slice(values.as_slice()).to_vec();
        let bytes = vec_pod_into_bytes(values);

        assert_eq!(bytes, expected);
        if !bytes.is_empty() {
            assert!(!std::ptr::eq(bytes.as_ptr(), source_ptr));
        }
    }

    #[test]
    fn typed_vectors_are_copied_into_byte_owned_allocations() {
        assert_typed_copy(vec![1.25f64, -2.5, f64::INFINITY, f64::NAN]);
        assert_typed_copy(vec![1.25f32, -2.5, f32::INFINITY, f32::NAN]);
        assert_typed_copy(vec![i32::MIN, -1, 0, i32::MAX]);
        assert_typed_copy(vec![i64::MIN, -1, 0, i64::MAX]);
    }

    #[test]
    fn typed_scratch_buffers_are_initialized() {
        assert!(take_f64_buffer_uninit(1024).iter().all(|&v| v == 0.0));
        assert!(take_f32_buffer_uninit(1024).iter().all(|&v| v == 0.0));
        assert!(take_i32_buffer_uninit(1024).iter().all(|&v| v == 0));
        assert!(take_i64_buffer_uninit(1024).iter().all(|&v| v == 0));
    }

    #[test]
    fn copied_byte_allocation_can_be_reused_by_the_byte_pool() {
        std::thread::spawn(|| {
            let bytes = vec_f64_into_bytes(vec![3.5; 1024]);
            let expected_element = 3.5f64.to_ne_bytes();
            assert_eq!(&bytes[..expected_element.len()], &expected_element);
            assert_eq!(
                &bytes[bytes.len() - expected_element.len()..],
                &expected_element
            );
            let byte_ptr = bytes.as_ptr();
            return_buffer(bytes);

            let reused = take_buffer(1024 * std::mem::size_of::<f64>());
            assert_eq!(reused.as_ptr(), byte_ptr);
        })
        .join()
        .expect("pool ownership test thread should not panic");
    }

    #[test]
    fn arena_reuses_returned_buffer_within_scope() {
        arena_enter();
        return_buffer(Vec::with_capacity(8192));
        let reused = take_buffer(4096);
        assert!(reused.capacity() >= 8192);
        arena_exit();
    }

    #[test]
    fn arena_exit_moves_buffers_to_global_pool() {
        arena_enter();
        return_buffer(Vec::with_capacity(16384));
        arena_exit();

        let reused = take_buffer(8192);
        assert!(reused.capacity() >= 16384);
    }

    #[test]
    fn oversized_buffers_are_not_retained() {
        let mut buckets = new_buckets();
        let oversized = Vec::with_capacity(MAX_POOLABLE_BYTES + 1);
        let returned = try_push_into_pool(oversized, &mut buckets);

        assert!(returned.is_some());
        assert!(buckets.iter().all(Vec::is_empty));
    }

    #[test]
    fn nested_arena_merge_preserves_bucket_limit() {
        std::thread::spawn(|| {
            arena_enter();
            for _ in 0..MAX_PER_BUCKET {
                return_buffer(Vec::with_capacity(8192));
            }

            arena_enter();
            for _ in 0..MAX_PER_BUCKET {
                return_buffer(Vec::with_capacity(8192));
            }
            arena_exit();

            ARENA_POOL_STACK.with(|stack| {
                let stack = stack.borrow();
                let parent = stack.last().expect("parent arena remains active");
                assert_eq!(parent[bucket_index_for_size(8192)].len(), MAX_PER_BUCKET);
            });
            arena_exit();
        })
        .join()
        .expect("arena limit test thread should not panic");
    }

    #[test]
    fn native_storage_returns_only_after_the_final_view_disappears() -> Result<(), String> {
        std::thread::spawn(|| -> Result<(), String> {
            let original = crate::NdArray::try_zeros(&[100_000], crate::DType::Float64)
                .map_err(|error| error.to_string())?;
            let pointer = original.read_buffer().as_ptr();
            let view = original.view();
            drop(original);
            BUFFER_POOL.with(|pool| {
                assert!(pool.borrow().iter().all(Vec::is_empty));
            });
            drop(view);
            BUFFER_POOL.with(|pool| {
                let pool = pool.borrow();
                let retained: usize = pool.iter().flatten().map(Vec::capacity).sum();
                assert_eq!(retained, 1024 * 1024);
            });
            let reused = try_take_buffer(800_000).map_err(|error| error.to_string())?;
            assert_eq!(reused.as_ptr(), pointer);
            BUFFER_POOL.with(|pool| {
                assert!(pool.borrow().iter().all(Vec::is_empty));
            });
            Ok(())
        })
        .join()
        .map_err(|_| "pool ownership test thread panicked".to_owned())?
    }

    #[test]
    fn active_arena_return_overflow_falls_back_to_the_global_pool() -> Result<(), String> {
        std::thread::spawn(|| {
            let capacity = 8192;
            let bucket = bucket_index_for_size(capacity);
            arena_enter();
            for _ in 0..MAX_PER_BUCKET {
                return_buffer(Vec::with_capacity(capacity));
            }
            let overflow = Vec::with_capacity(capacity);
            let overflow_pointer = overflow.as_ptr();
            return_buffer(overflow);

            ARENA_POOL_STACK.with(|stack| {
                let stack = stack.borrow();
                assert_eq!(stack.len(), 1);
                assert_eq!(stack[0][bucket].len(), MAX_PER_BUCKET);
            });
            BUFFER_POOL.with(|pool| {
                let pool = pool.borrow();
                assert_eq!(pool[bucket].len(), 1);
                assert_eq!(pool[bucket][0].as_ptr(), overflow_pointer);
            });

            // Taking while the arena is active still prefers its own cache.
            let reused = take_buffer(capacity);
            assert_ne!(reused.as_ptr(), overflow_pointer);
            BUFFER_POOL.with(|pool| assert_eq!(pool.borrow()[bucket].len(), 1));
            arena_exit();
            BUFFER_POOL.with(|pool| {
                let pool = pool.borrow();
                assert_eq!(pool[bucket].len(), MAX_PER_BUCKET);
                assert_eq!(
                    pool.iter().flatten().map(Vec::capacity).sum::<usize>(),
                    MAX_PER_BUCKET * capacity,
                );
            });

            // The global class is now full; an ordinary return is discarded.
            return_buffer(reused);
            BUFFER_POOL.with(|pool| {
                assert_eq!(pool.borrow()[bucket].len(), MAX_PER_BUCKET);
            });
            ARENA_DEPTH.with(|depth| assert_eq!(depth.get(), 0));
        })
        .join()
        .map_err(|_| "arena overflow test thread panicked".to_owned())
    }

    #[test]
    fn full_small_classes_preserve_all_large_bucket_slots() {
        let mut buckets = new_buckets();
        for capacity in SIZE_CLASSES {
            for _ in 0..MAX_PER_BUCKET {
                assert!(try_push_into_pool(Vec::with_capacity(capacity), &mut buckets).is_none());
            }
        }
        let small_retained = buckets.iter().flatten().map(Vec::capacity).sum::<usize>();
        assert_eq!(small_retained, 16_744_448);
        for _ in 0..MAX_PER_BUCKET {
            assert!(
                try_push_into_pool(Vec::with_capacity(MAX_POOLABLE_BYTES), &mut buckets).is_none()
            );
        }
        assert_eq!(buckets[SIZE_CLASSES.len()].len(), MAX_PER_BUCKET);
        let retained = buckets.iter().flatten().map(Vec::capacity).sum::<usize>();
        assert_eq!(retained, 83_853_312);

        // Full small classes cannot reduce large-buffer admission, while a
        // ninth large buffer still cannot increase the original capacity bound.
        assert!(try_push_into_pool(Vec::with_capacity(MAX_POOLABLE_BYTES), &mut buckets).is_some());
        assert_eq!(
            buckets.iter().flatten().map(Vec::capacity).sum::<usize>(),
            retained
        );
        assert!(buckets.iter().all(|bucket| bucket.len() == MAX_PER_BUCKET));
    }
}
