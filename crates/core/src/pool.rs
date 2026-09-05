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

/// Preserve the original retention allowance in every bucket under pressure.
const BASE_PER_BUCKET: usize = 8;

/// Explicit classes may borrow unused byte capacity for retained-result bursts.
const MAX_PER_BUCKET: usize = 64;
const MAX_LARGE_BUCKET: usize = BASE_PER_BUCKET;

/// Minimum buffer size worth pooling (below this, allocation is cheap enough).
const MIN_POOL_BYTES: usize = 4096;

/// Largest single allocation retained after an operation completes.
///
/// The explicit size classes stop at 1 MiB; the large bucket covers a bounded
/// 1-8 MiB window. Larger allocations always go back to the allocator.
const MAX_POOLABLE_BYTES: usize = 8 * 1024 * 1024;

/// Exact original worst case: eight buffers in each explicit class and eight
/// 8 MiB buffers. Each global pool and each arena has its own independent bound.
const MAX_RETAINED_BYTES: usize = BASE_PER_BUCKET
    * (2 * SIZE_CLASSES[SIZE_CLASSES.len() - 1] - MIN_POOL_BYTES + MAX_POOLABLE_BYTES);

struct BufferPool {
    buckets: Vec<Vec<Vec<u8>>>,
    retained_bytes: usize,
}

impl BufferPool {
    fn new() -> Self {
        Self {
            buckets: (0..NUM_BUCKETS)
                .map(|_| Vec::with_capacity(BASE_PER_BUCKET))
                .collect(),
            retained_bytes: 0,
        }
    }

    #[inline]
    fn take(&mut self, start_bucket: usize, min_capacity: usize) -> Option<Vec<u8>> {
        let mut found = None;
        for bucket in &mut self.buckets[start_bucket..SIZE_CLASSES.len()] {
            if let Some(buffer) = bucket.pop() {
                found = Some(buffer);
                break;
            }
        }
        let mut buffer = found.or_else(|| {
            let large = &mut self.buckets[SIZE_CLASSES.len()];
            best_fit_index(large, min_capacity).map(|index| large.swap_remove(index))
        })?;
        self.retained_bytes -= buffer.capacity();
        buffer.clear();
        Some(buffer)
    }

    /// Only protected admissions reach this slow path. Removing all surplus
    /// would restore the old eight-per-bucket bound, so enough room must exist.
    #[cold]
    fn reclaim_surplus(&mut self, additional_bytes: usize) {
        for bucket in self.buckets[..SIZE_CLASSES.len()].iter_mut().rev() {
            while bucket.len() > BASE_PER_BUCKET
                && self.retained_bytes + additional_bytes > MAX_RETAINED_BYTES
            {
                if let Some(buffer) = bucket.pop() {
                    self.retained_bytes -= buffer.capacity();
                    // Byte vectors have no array/TLS callbacks on destruction.
                    drop(buffer);
                }
            }
            if self.retained_bytes + additional_bytes <= MAX_RETAINED_BYTES {
                return;
            }
        }
    }
}

#[inline]
fn bucket_limit(bucket_idx: usize) -> usize {
    if bucket_idx < SIZE_CLASSES.len() {
        MAX_PER_BUCKET
    } else {
        MAX_LARGE_BUCKET
    }
}

/// Smallest fitting capacity preserves larger buffers for harder requests.
/// First-fit plus swap_remove does not preserve this property after upgrades.
#[inline]
fn best_fit_index(bucket: &[Vec<u8>], min_capacity: usize) -> Option<usize> {
    bucket
        .iter()
        .enumerate()
        .filter(|(_, buffer)| buffer.capacity() >= min_capacity)
        .min_by_key(|(_, buffer)| buffer.capacity())
        .map(|(index, _)| index)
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
    static BUFFER_POOL: RefCell<BufferPool> = RefCell::new(BufferPool::new());
    static ARENA_POOL_STACK: RefCell<Vec<BufferPool>> = const { RefCell::new(Vec::new()) };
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
        current.take(start_bucket, min_capacity)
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
fn try_push_into_pool(mut buf: Vec<u8>, pool: &mut BufferPool) -> Option<Vec<u8>> {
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
    let bucket = &mut pool.buckets[bucket_idx];
    let replacement = if bucket.len() >= bucket_limit(bucket_idx) {
        if bucket_idx != SIZE_CLASSES.len() {
            return Some(buf);
        }
        let Some(index) = best_fit_index(bucket, 0) else {
            return Some(buf);
        };
        if bucket[index].capacity() >= cap {
            return Some(buf);
        }
        Some(index)
    } else {
        None
    };
    let additional_bytes = cap - replacement.map_or(0, |index| bucket[index].capacity());
    let needs_room = pool.retained_bytes + additional_bytes > MAX_RETAINED_BYTES;
    if needs_room && replacement.is_none() && bucket.len() >= BASE_PER_BUCKET {
        // Surplus borrows only currently idle capacity, never another bucket's
        // protected entries or surplus. Below-base returns can reclaim it later.
        return Some(buf);
    }
    // Optional cache metadata must not make array destruction abort. Reserve
    // before any eviction, so a rejected growth leaves the cache unchanged.
    if replacement.is_none() && bucket.len() == bucket.capacity() && bucket.try_reserve(1).is_err()
    {
        return Some(buf);
    }
    if needs_room {
        pool.reclaim_surplus(additional_bytes);
    }
    if pool.retained_bytes + additional_bytes > MAX_RETAINED_BYTES {
        return Some(buf);
    }
    buf.clear();
    if let Some(index) = replacement {
        let previous = std::mem::replace(&mut pool.buckets[bucket_idx][index], buf);
        pool.retained_bytes += additional_bytes;
        drop(previous);
    } else {
        pool.buckets[bucket_idx].push(buf);
        pool.retained_bytes += additional_bytes;
    }
    None
}

fn merge_pool(finished: BufferPool, destination: &mut BufferPool) {
    for buffer in finished.buckets.into_iter().flatten() {
        let _ = try_push_into_pool(buffer, destination);
    }
}

/// Enter a native arena scope for pooled buffers.
#[inline]
pub fn arena_enter() {
    ARENA_POOL_STACK.with(|stack| {
        let mut stack = stack.borrow_mut();
        stack.push(BufferPool::new());
        update_arena_depth_from_len(stack.len());
    });
}

/// Exit a native arena scope and bulk-transfer remaining buffers.
#[inline]
pub fn arena_exit() {
    ARENA_POOL_STACK.with(|stack| {
        let mut stack = stack.borrow_mut();
        let Some(finished) = stack.pop() else {
            ARENA_DEPTH.with(|d| d.set(0));
            return;
        };
        update_arena_depth_from_len(stack.len());

        if let Some(parent) = stack.last_mut() {
            merge_pool(finished, parent);
            return;
        }

        BUFFER_POOL.with(|pool| {
            let mut pool = pool.borrow_mut();
            merge_pool(finished, &mut pool);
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

    let pooled = BUFFER_POOL.with(|pool| pool.borrow_mut().take(start_bucket, min_capacity));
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

    fn assert_pool_invariants(pool: &BufferPool) {
        let mut retained = 0;
        for (index, bucket) in pool.buckets.iter().enumerate() {
            assert!(bucket.len() <= bucket_limit(index));
            for buffer in bucket {
                let capacity = buffer.capacity();
                assert!(buffer.is_empty());
                assert!((MIN_POOL_BYTES..=MAX_POOLABLE_BYTES).contains(&capacity));
                assert_eq!(bucket_index_for_size(capacity), index);
                if let Some(class_capacity) = class_capacity_for_bucket(index) {
                    assert_eq!(capacity, class_capacity);
                }
                retained += capacity;
            }
        }
        assert_eq!(pool.retained_bytes, retained);
        assert!(retained <= MAX_RETAINED_BYTES);
    }

    fn retain(pool: &mut BufferPool, capacity: usize, count: usize) {
        for _ in 0..count {
            assert!(try_push_into_pool(Vec::with_capacity(capacity), pool).is_none());
            assert_pool_invariants(pool);
        }
    }

    fn retain_baseline(pool: &mut BufferPool) {
        for capacity in SIZE_CLASSES {
            retain(pool, capacity, BASE_PER_BUCKET);
        }
        retain(pool, MAX_POOLABLE_BYTES, MAX_LARGE_BUCKET);
    }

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
        let mut pool = BufferPool::new();
        let oversized = Vec::with_capacity(MAX_POOLABLE_BYTES + 1);
        let returned = try_push_into_pool(oversized, &mut pool);

        assert!(returned.is_some());
        assert!(pool.buckets.iter().all(Vec::is_empty));
        assert_pool_invariants(&pool);
    }

    #[test]
    fn impossible_capacity_requests_preserve_global_and_active_arena_pools() -> Result<(), String> {
        std::thread::spawn(|| {
            let snapshot = |pool: &BufferPool| {
                assert_pool_invariants(pool);
                pool.buckets
                    .iter()
                    .enumerate()
                    .flat_map(|(index, bucket)| {
                        bucket
                            .iter()
                            .map(move |buffer| (index, buffer.as_ptr() as usize, buffer.capacity()))
                    })
                    .collect::<Vec<_>>()
            };
            return_buffer(Vec::with_capacity(MIN_POOL_BYTES));
            return_buffer(Vec::with_capacity(1024 * 1024 + 8));
            let global_before = BUFFER_POOL.with(|pool| snapshot(&pool.borrow()));
            assert!(try_take_buffer(usize::MAX).is_err());
            BUFFER_POOL.with(|pool| assert_eq!(snapshot(&pool.borrow()), global_before));

            arena_enter();
            return_buffer(Vec::with_capacity(8192));
            return_buffer(Vec::with_capacity(1024 * 1024 + 16));
            let arena_before = ARENA_POOL_STACK.with(|stack| snapshot(&stack.borrow()[0]));
            assert!(try_take_buffer(usize::MAX).is_err());
            ARENA_POOL_STACK.with(|stack| {
                let stack = stack.borrow();
                assert_eq!(stack.len(), 1);
                assert_eq!(snapshot(&stack[0]), arena_before);
            });
            BUFFER_POOL.with(|pool| assert_eq!(snapshot(&pool.borrow()), global_before));
            arena_exit();
            ARENA_DEPTH.with(|depth| assert_eq!(depth.get(), 0));
            ARENA_POOL_STACK.with(|stack| assert!(stack.borrow().is_empty()));
            BUFFER_POOL.with(|pool| assert_pool_invariants(&pool.borrow()));
        })
        .join()
        .map_err(|_| "capacity-overflow pool test thread panicked".to_owned())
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
                assert_eq!(
                    parent.buckets[bucket_index_for_size(8192)].len(),
                    MAX_PER_BUCKET
                );
                assert_pool_invariants(parent);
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
                assert!(pool.borrow().buckets.iter().all(Vec::is_empty));
            });
            drop(view);
            BUFFER_POOL.with(|pool| {
                let pool = pool.borrow();
                assert_eq!(pool.retained_bytes, 1024 * 1024);
                assert_pool_invariants(&pool);
            });
            let reused = try_take_buffer(800_000).map_err(|error| error.to_string())?;
            assert_eq!(reused.as_ptr(), pointer);
            BUFFER_POOL.with(|pool| {
                let pool = pool.borrow();
                assert_eq!(pool.retained_bytes, 0);
                assert_pool_invariants(&pool);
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
                assert_eq!(stack[0].buckets[bucket].len(), MAX_PER_BUCKET);
                assert_pool_invariants(&stack[0]);
            });
            BUFFER_POOL.with(|pool| {
                let pool = pool.borrow();
                assert_eq!(pool.buckets[bucket].len(), 1);
                assert_eq!(pool.buckets[bucket][0].as_ptr(), overflow_pointer);
                assert_pool_invariants(&pool);
            });

            // Taking while the arena is active still prefers its own cache.
            let reused = take_buffer(capacity);
            assert_ne!(reused.as_ptr(), overflow_pointer);
            BUFFER_POOL.with(|pool| assert_eq!(pool.borrow().buckets[bucket].len(), 1));
            arena_exit();
            BUFFER_POOL.with(|pool| {
                let pool = pool.borrow();
                assert_eq!(pool.buckets[bucket].len(), MAX_PER_BUCKET);
                assert_eq!(pool.retained_bytes, MAX_PER_BUCKET * capacity);
                assert_pool_invariants(&pool);
            });

            // The global class is now full; an ordinary return is discarded.
            return_buffer(reused);
            BUFFER_POOL.with(|pool| {
                let pool = pool.borrow();
                assert_eq!(pool.buckets[bucket].len(), MAX_PER_BUCKET);
                assert_pool_invariants(&pool);
            });
            ARENA_DEPTH.with(|depth| assert_eq!(depth.get(), 0));
        })
        .join()
        .map_err(|_| "arena overflow test thread panicked".to_owned())
    }

    #[test]
    fn full_small_classes_preserve_all_large_bucket_slots() {
        let mut pool = BufferPool::new();
        for capacity in SIZE_CLASSES {
            retain(&mut pool, capacity, BASE_PER_BUCKET);
        }
        assert_eq!(pool.retained_bytes, 16_744_448);
        retain(&mut pool, MAX_POOLABLE_BYTES, MAX_LARGE_BUCKET);
        assert_eq!(pool.retained_bytes, 83_853_312);
        assert_eq!(MAX_RETAINED_BYTES, 83_853_312);

        // Full small classes cannot reduce large-buffer admission, while a
        // ninth large buffer still cannot increase the original capacity bound.
        assert!(try_push_into_pool(Vec::with_capacity(MAX_POOLABLE_BYTES), &mut pool).is_some());
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES);
        assert!(pool
            .buckets
            .iter()
            .all(|bucket| bucket.len() == BASE_PER_BUCKET));
        assert_pool_invariants(&pool);
    }

    #[test]
    fn explicit_bursts_borrow_capacity_without_changing_cold_metadata_or_count_limits() {
        let mut pool = BufferPool::new();
        assert!(pool
            .buckets
            .iter()
            .all(|bucket| bucket.capacity() == BASE_PER_BUCKET));
        retain(&mut pool, 1024 * 1024, MAX_PER_BUCKET);
        assert_eq!(pool.retained_bytes, 64 * 1024 * 1024);
        for capacity in [1024 * 1024, 1, 6144, MAX_POOLABLE_BYTES + 1] {
            let mut buffer = Vec::with_capacity(capacity);
            buffer.push(17);
            let pointer = buffer.as_ptr();
            let before = pool.retained_bytes;
            let returned = try_push_into_pool(buffer, &mut pool);
            assert_eq!(returned.as_ref().map(Vec::capacity), Some(capacity));
            assert_eq!(returned.as_ref().map(Vec::as_ptr), Some(pointer));
            assert_eq!(returned.as_ref().map(Vec::len), Some(1));
            assert_eq!(pool.retained_bytes, before);
            assert_pool_invariants(&pool);
        }
        let mut held = Vec::new();
        for _ in 0..MAX_PER_BUCKET {
            let buffer = pool.take(bucket_index_for_size(800_000), 800_000);
            assert_eq!(buffer.as_ref().map(Vec::capacity), Some(1024 * 1024));
            held.push(buffer);
            assert_pool_invariants(&pool);
        }
        assert_eq!(pool.retained_bytes, 0);
    }

    #[test]
    fn small_surplus_yields_to_every_original_baseline_slot() {
        let mut pool = BufferPool::new();
        retain(&mut pool, 1024 * 1024, MAX_PER_BUCKET);
        retain(&mut pool, MAX_POOLABLE_BYTES, MAX_LARGE_BUCKET);
        assert_eq!(pool.buckets[SIZE_CLASSES.len()].len(), MAX_LARGE_BUCKET);
        assert_eq!(pool.buckets[SIZE_CLASSES.len() - 1].len(), 15);
        for capacity in &SIZE_CLASSES[..SIZE_CLASSES.len() - 1] {
            retain(&mut pool, *capacity, BASE_PER_BUCKET);
        }
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES);
        assert!(pool
            .buckets
            .iter()
            .all(|bucket| bucket.len() == BASE_PER_BUCKET));
        assert_pool_invariants(&pool);
    }

    #[test]
    fn large_baseline_does_not_yield_to_small_surplus() {
        let mut pool = BufferPool::new();
        retain(&mut pool, MAX_POOLABLE_BYTES, MAX_LARGE_BUCKET);
        let pointers: Vec<_> = pool.buckets[SIZE_CLASSES.len()]
            .iter()
            .map(Vec::as_ptr)
            .collect();
        retain(&mut pool, 1024 * 1024, 15);
        let before = pool.retained_bytes;
        assert!(try_push_into_pool(Vec::with_capacity(1024 * 1024), &mut pool).is_some());
        assert_eq!(pool.retained_bytes, before);
        assert_eq!(
            pool.buckets[SIZE_CLASSES.len()]
                .iter()
                .map(Vec::as_ptr)
                .collect::<Vec<_>>(),
            pointers
        );
        assert_pool_invariants(&pool);
    }

    #[test]
    fn surplus_return_cannot_evict_another_buckets_surplus() {
        let mut pool = BufferPool::new();
        retain(&mut pool, MAX_POOLABLE_BYTES, MAX_LARGE_BUCKET);
        retain(&mut pool, 1024 * 1024, 15);
        for capacity in [512, 256, 128, 64].map(|kib| kib * 1024) {
            retain(&mut pool, capacity, 1);
        }
        retain(&mut pool, MIN_POOL_BYTES, BASE_PER_BUCKET);
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES);
        assert!(try_push_into_pool(Vec::with_capacity(MIN_POOL_BYTES), &mut pool).is_some());
        assert_eq!(pool.buckets[SIZE_CLASSES.len() - 1].len(), 15);
        assert_eq!(pool.buckets[0].len(), BASE_PER_BUCKET);
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES);
        assert_pool_invariants(&pool);
    }

    #[test]
    fn returning_large_loan_reclaims_borrowed_capacity_using_actual_buffer_size(
    ) -> Result<(), String> {
        let mut pool = BufferPool::new();
        retain_baseline(&mut pool);
        let loan = pool
            .take(SIZE_CLASSES.len(), MAX_POOLABLE_BYTES)
            .ok_or("missing large loan")?;
        let pointer = loan.as_ptr();
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES - MAX_POOLABLE_BYTES);
        retain(&mut pool, 1024 * 1024, 8);
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES);
        assert!(try_push_into_pool(loan, &mut pool).is_none());
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES);
        assert_eq!(pool.buckets[SIZE_CLASSES.len() - 1].len(), BASE_PER_BUCKET);
        assert!(pool.buckets[SIZE_CLASSES.len()]
            .iter()
            .any(|buffer| buffer.as_ptr() == pointer));
        assert_pool_invariants(&pool);

        let mut higher_class = BufferPool::new();
        retain(&mut higher_class, 1024 * 1024, 1);
        let taken = higher_class
            .take(0, MIN_POOL_BYTES)
            .ok_or("missing higher-class loan")?;
        assert_eq!(taken.capacity(), 1024 * 1024);
        assert_eq!(higher_class.retained_bytes, 0);
        assert!(try_push_into_pool(taken, &mut higher_class).is_none());
        assert_eq!(higher_class.retained_bytes, 1024 * 1024);
        assert_pool_invariants(&higher_class);
        Ok(())
    }

    #[test]
    fn full_large_bucket_upgrades_near_class_edge_pollution() {
        let mut pool = BufferPool::new();
        retain(&mut pool, 1024 * 1024 + 8, MAX_LARGE_BUCKET);
        retain(&mut pool, 8_000_000, 4);
        assert_eq!(pool.buckets[SIZE_CLASSES.len()].len(), MAX_LARGE_BUCKET);
        let mut held = Vec::new();
        for _ in 0..4 {
            let taken = pool.take(SIZE_CLASSES.len(), 8_000_000);
            assert_eq!(taken.as_ref().map(Vec::capacity), Some(8_000_000));
            held.push(taken);
            assert_pool_invariants(&pool);
        }
        assert!(pool.take(SIZE_CLASSES.len(), 8_000_000).is_none());
        assert_eq!(pool.retained_bytes, 4 * (1024 * 1024 + 8));
    }

    #[test]
    fn large_best_fit_preserves_hard_requests_after_a_strict_capacity_upgrade() -> Result<(), String>
    {
        // First-fit plus swap_remove consumes an 8 MiB buffer for the second
        // request after replacing 2 with 6, leaving only three hits instead of
        // four. Best-fit preserves both 8 MiB buffers regardless of bucket order.
        for sizes in [
            [2, 4, 8, 4, 4, 4, 4, 8],
            [8, 8, 4, 4, 4, 4, 4, 2],
            [4, 8, 4, 2, 4, 4, 8, 4],
        ] {
            let mut pool = BufferPool::new();
            for size in sizes {
                retain(&mut pool, size * 1024 * 1024, 1);
            }
            retain(&mut pool, 6 * 1024 * 1024, 1);
            let mut held = Vec::new();
            for (requested, expected) in [(3, 4), (2, 4), (8, 8), (8, 8)] {
                let taken = pool
                    .take(SIZE_CLASSES.len(), requested * 1024 * 1024)
                    .ok_or("best-fit lost an available large-buffer match")?;
                assert_eq!(taken.capacity(), expected * 1024 * 1024);
                held.push(taken);
                assert_pool_invariants(&pool);
            }
        }
        Ok(())
    }

    #[test]
    fn large_upgrade_reclaims_only_explicit_surplus_and_rejects_non_upgrades() {
        let mut pool = BufferPool::new();
        for capacity in SIZE_CLASSES {
            retain(&mut pool, capacity, BASE_PER_BUCKET);
        }
        retain(&mut pool, 2 * 1024 * 1024, MAX_LARGE_BUCKET);
        retain(&mut pool, 1024 * 1024, 48);
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES);
        retain(&mut pool, MAX_POOLABLE_BYTES, 1);
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES);
        assert_eq!(pool.buckets[SIZE_CLASSES.len() - 1].len(), 50);
        for capacity in [1024 * 1024 + 8, 2 * 1024 * 1024, MAX_POOLABLE_BYTES + 1] {
            let before = pool.retained_bytes;
            assert!(try_push_into_pool(Vec::with_capacity(capacity), &mut pool).is_some());
            assert_eq!(pool.retained_bytes, before);
            assert_pool_invariants(&pool);
        }
        assert!(pool.buckets[..SIZE_CLASSES.len() - 1]
            .iter()
            .all(|bucket| bucket.len() == BASE_PER_BUCKET));
    }

    #[test]
    fn nested_merges_restore_large_baselines_by_reclaiming_surplus() -> Result<(), String> {
        std::thread::spawn(|| {
            return_buffer(Vec::with_capacity(MAX_POOLABLE_BYTES));
            arena_enter();
            for _ in 0..50 {
                return_buffer(Vec::with_capacity(1024 * 1024));
            }
            arena_enter();
            for _ in 0..4 {
                return_buffer(Vec::with_capacity(MAX_POOLABLE_BYTES));
            }
            arena_exit();
            ARENA_POOL_STACK.with(|stack| {
                let stack = stack.borrow();
                assert_eq!(stack.len(), 1);
                let parent = &stack[0];
                assert_eq!(parent.buckets[SIZE_CLASSES.len()].len(), 4);
                assert_eq!(parent.buckets[SIZE_CLASSES.len() - 1].len(), 47);
                assert_eq!(parent.retained_bytes, 79 * 1024 * 1024);
                assert_pool_invariants(parent);
            });
            arena_exit();
            BUFFER_POOL.with(|pool| {
                let pool = pool.borrow();
                assert_eq!(pool.buckets[SIZE_CLASSES.len()].len(), 5);
                assert_eq!(pool.buckets[SIZE_CLASSES.len() - 1].len(), 39);
                assert_eq!(pool.retained_bytes, 79 * 1024 * 1024);
                assert_pool_invariants(&pool);
            });
            ARENA_DEPTH.with(|depth| assert_eq!(depth.get(), 0));
        })
        .join()
        .map_err(|_| "nested merge test thread panicked".to_owned())
    }

    #[test]
    fn last_view_returns_to_the_thread_where_it_is_dropped() -> Result<(), String> {
        std::thread::spawn(|| -> Result<(), String> {
            let original = crate::NdArray::try_zeros(&[100_000], crate::DType::Float64)
                .map_err(|error| error.to_string())?;
            let pointer = original.read_buffer().as_ptr() as usize;
            let view = original.view();
            drop(original);
            BUFFER_POOL.with(|pool| assert_eq!(pool.borrow().retained_bytes, 0));
            std::thread::spawn(move || -> Result<(), String> {
                drop(view);
                BUFFER_POOL.with(|pool| {
                    let pool = pool.borrow();
                    assert_eq!(pool.retained_bytes, 1024 * 1024);
                    assert_pool_invariants(&pool);
                });
                let reused = try_take_buffer(800_000).map_err(|error| error.to_string())?;
                assert_eq!(reused.as_ptr() as usize, pointer);
                BUFFER_POOL.with(|pool| assert_eq!(pool.borrow().retained_bytes, 0));
                Ok(())
            })
            .join()
            .map_err(|_| "destination pool test thread panicked".to_owned())??;
            BUFFER_POOL.with(|pool| assert_eq!(pool.borrow().retained_bytes, 0));
            Ok(())
        })
        .join()
        .map_err(|_| "source pool test thread panicked".to_owned())?
    }
}
