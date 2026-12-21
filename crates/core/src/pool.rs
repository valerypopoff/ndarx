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

/// Bound extra idle retention independently of the original baseline allowance.
const MAX_SURPLUS_BYTES: usize = 32 * 1024 * 1024;

/// Avoid rounding every medium allocation to the next power of two without
/// multiplying the number of coarse buckets or their protected positions.
const CAPACITY_QUANTUM: usize = 16 * 1024;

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
    surplus_bytes: usize,
}

impl BufferPool {
    fn new() -> Self {
        Self {
            buckets: (0..NUM_BUCKETS)
                .map(|_| Vec::with_capacity(BASE_PER_BUCKET))
                .collect(),
            retained_bytes: 0,
            surplus_bytes: 0,
        }
    }

    #[inline]
    fn take(&mut self, start_bucket: usize, min_capacity: usize) -> Option<Vec<u8>> {
        let mut found = None;
        let preferred_capacity = normalized_alloc_capacity(min_capacity);
        for bucket in &mut self.buckets[start_bucket..SIZE_CLASSES.len()] {
            // Homogeneous repeated allocations retain the original LIFO path.
            // Every explicit entry lies on the normalization grid, so this is
            // also the smallest possible fitting capacity.
            let index = if bucket
                .last()
                .is_some_and(|buffer| buffer.capacity() == preferred_capacity)
            {
                bucket.len() - 1
            } else if let Some(index) = best_fit_index(bucket, min_capacity) {
                index
            } else {
                continue;
            };
            if bucket.len() > BASE_PER_BUCKET {
                // swap_remove promotes the last surplus entry when a protected
                // slot is taken. Its capacity, not the taken capacity, then
                // leaves the surplus charge.
                let charged_index = if index < BASE_PER_BUCKET {
                    bucket.len() - 1
                } else {
                    index
                };
                self.surplus_bytes -= bucket[charged_index].capacity();
            }
            found = Some(bucket.swap_remove(index));
            break;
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
                    self.surplus_bytes -= buffer.capacity();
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

/// Plan a strictly capacity-improving surplus replacement without modifying
/// the bucket. Return indexes in descending order for stable swap removals.
fn surplus_upgrade_indices(
    bucket: &[Vec<u8>],
    incoming_capacity: usize,
    headroom: usize,
) -> Option<(usize, Option<usize>)> {
    let surplus = bucket.get(BASE_PER_BUCKET..)?;
    let required = incoming_capacity.saturating_sub(headroom);
    if let Some(index) = best_fit_index(surplus, required) {
        if surplus[index].capacity() < incoming_capacity {
            return Some((BASE_PER_BUCKET + index, None));
        }
    }
    let first = best_fit_index(surplus, 0)?;
    if surplus[first].capacity() >= incoming_capacity {
        return None;
    }
    let second = surplus
        .iter()
        .enumerate()
        .filter(|(index, buffer)| *index != first && buffer.capacity() < incoming_capacity)
        .min_by_key(|(_, buffer)| buffer.capacity())
        .map(|(index, _)| index)?;
    // Eligible entries in one mixed coarse class exceed half its ceiling, so
    // two suffice. Keep the actual-byte check at this mutation boundary too.
    if surplus[first].capacity() + surplus[second].capacity() + headroom < incoming_capacity {
        return None;
    }
    Some((
        BASE_PER_BUCKET + first.max(second),
        Some(BASE_PER_BUCKET + first.min(second)),
    ))
}

/// After ordinary admission and protected upgrades are unavailable, replace
/// only smaller surplus in this same explicit class. Other caches and all
/// protected positions remain untouched, and rejection has no side effects.
#[cold]
fn try_upgrade_surplus(
    mut buffer: Vec<u8>,
    pool: &mut BufferPool,
    bucket_idx: usize,
) -> Option<Vec<u8>> {
    if bucket_idx == SIZE_CLASSES.len() {
        return Some(buffer);
    }
    let capacity = buffer.capacity();
    let headroom =
        (MAX_RETAINED_BYTES - pool.retained_bytes).min(MAX_SURPLUS_BYTES - pool.surplus_bytes);
    let bucket = &mut pool.buckets[bucket_idx];
    let Some((first, second)) = surplus_upgrade_indices(bucket, capacity, headroom) else {
        return Some(buffer);
    };
    for index in [Some(first), second].into_iter().flatten() {
        let previous = bucket.swap_remove(index);
        pool.retained_bytes -= previous.capacity();
        pool.surplus_bytes -= previous.capacity();
        drop(previous);
    }
    // At least one entry was removed, so this cannot grow bucket metadata.
    buffer.clear();
    bucket.push(buffer);
    pool.retained_bytes += capacity;
    pool.surplus_bytes += capacity;
    None
}

#[inline]
fn normalized_alloc_capacity(min_capacity: usize) -> usize {
    if min_capacity <= CAPACITY_QUANTUM {
        SIZE_CLASSES[bucket_index_for_size(min_capacity)]
    } else if min_capacity <= SIZE_CLASSES[SIZE_CLASSES.len() - 1] {
        min_capacity.div_ceil(CAPACITY_QUANTUM) * CAPACITY_QUANTUM
    } else {
        // In particular, do not round or overflow unpoolable requests.
        min_capacity
    }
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
    let _ = ARENA_DEPTH.try_with(|d| d.set(0));
}

#[inline]
fn try_take_from_arena(start_bucket: usize, min_capacity: usize) -> Option<Vec<u8>> {
    ARENA_POOL_STACK
        .try_with(|stack| {
            let mut stack = stack.try_borrow_mut().ok()?;
            let Some(current) = stack.last_mut() else {
                // Defensive self-heal if depth bookkeeping is stale.
                sync_arena_depth_empty();
                return None;
            };
            current.take(start_bucket, min_capacity)
        })
        .ok()
        .flatten()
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
    if normalized_alloc_capacity(cap) != cap {
        return Some(buf);
    }
    let bucket_idx = bucket_index_for_size(cap);
    let bucket = &mut pool.buckets[bucket_idx];
    let above_baseline = bucket.len() >= BASE_PER_BUCKET;
    let can_append = bucket.len() < bucket_limit(bucket_idx)
        && (!above_baseline
            || (pool.retained_bytes + cap <= MAX_RETAINED_BYTES
                && pool.surplus_bytes + cap <= MAX_SURPLUS_BYTES));
    let replacement = if can_append {
        None
    } else {
        // A blocked surplus return may still improve a protected position.
        // Otherwise smaller quanta could permanently exclude class-ceiling
        // buffers. Replacing only protected positions adds no surplus charge.
        let protected = &bucket[..bucket.len().min(BASE_PER_BUCKET)];
        let Some(index) = best_fit_index(protected, 0) else {
            return Some(buf);
        };
        if bucket[index].capacity() >= cap {
            return try_upgrade_surplus(buf, pool, bucket_idx);
        }
        Some(index)
    };
    let additional_bytes = cap - replacement.map_or(0, |index| bucket[index].capacity());
    let needs_room = pool.retained_bytes + additional_bytes > MAX_RETAINED_BYTES;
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
        if above_baseline {
            pool.surplus_bytes += cap;
        }
    }
    None
}

fn merge_pool(finished: BufferPool, destination: &mut BufferPool) {
    for buffer in finished.buckets.into_iter().flatten() {
        let _ = try_push_into_pool(buffer, destination);
    }
}

/// Idle capacity on this thread, including nested arenas. Excludes buffers
/// checked out to callers and memory returned to the system allocator.
#[cfg(feature = "benchmark-diagnostics")]
pub fn pooled_bytes() -> usize {
    let global = BUFFER_POOL.with(|pool| pool.borrow().retained_bytes);
    ARENA_POOL_STACK.with(|stack| {
        stack
            .borrow()
            .iter()
            .fold(global, |sum, pool| sum + pool.retained_bytes)
    })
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
    if ARENA_DEPTH.try_with(|d| d.get()).unwrap_or(0) > 0 {
        if let Some(buf) = try_take_from_arena(start_bucket, min_capacity) {
            return Ok(buf);
        }
    }

    // A cache may already be destroyed during a later TLS destructor, or be
    // borrowed by a reentrant caller. Optional reuse must not prevent a fresh
    // allocation in either case.
    let pooled = BUFFER_POOL
        .try_with(|pool| pool.try_borrow_mut().ok()?.take(start_bucket, min_capacity))
        .ok()
        .flatten();
    if let Some(buffer) = pooled {
        return Ok(buffer);
    }

    let mut buffer = Vec::new();
    buffer.try_reserve_exact(normalized_alloc_capacity(min_capacity))?;
    Ok(buffer)
}

/// Return a buffer to the pool for future reuse.
/// Only pools buffers above the minimum size threshold.
/// Unavailable or borrowed thread-local caches are skipped; ownership then
/// falls through to the next cache or ordinary vector destruction.
#[inline]
pub fn return_buffer(buf: Vec<u8>) {
    let cap = buf.capacity();
    if cap < MIN_POOL_BYTES {
        return;
    }
    // Fast path: skip arena borrow when no arena is active (common case).
    if ARENA_DEPTH.try_with(|d| d.get()).unwrap_or(0) > 0 {
        let mut maybe_buf = Some(buf);
        let _ = ARENA_POOL_STACK.try_with(|stack| {
            let Ok(mut stack) = stack.try_borrow_mut() else {
                return;
            };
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
        // Empty, unavailable, or borrowed arenas fall through to the global pool.
        if let Some(buf) = maybe_buf {
            let _ = BUFFER_POOL.try_with(|pool| {
                if let Ok(mut pool) = pool.try_borrow_mut() {
                    let _ = try_push_into_pool(buf, &mut pool);
                }
            });
        }
        return;
    }

    let _ = BUFFER_POOL.try_with(|pool| {
        if let Ok(mut pool) = pool.try_borrow_mut() {
            let _ = try_push_into_pool(buf, &mut pool);
        }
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

    #[cfg(feature = "benchmark-diagnostics")]
    #[test]
    fn pooled_bytes_counts_idle_capacity_once_across_arenas() {
        return_buffer(Vec::with_capacity(4096));
        assert_eq!(pooled_bytes(), 4096);
        arena_enter();
        return_buffer(Vec::with_capacity(8192));
        arena_enter();
        return_buffer(Vec::with_capacity(16384));
        assert_eq!(pooled_bytes(), 4096 + 8192 + 16384);
        let checked_out = take_buffer(16384);
        assert_eq!(pooled_bytes(), 4096 + 8192);
        arena_exit();
        arena_exit();
        assert_eq!(pooled_bytes(), 4096 + 8192);
        return_buffer(checked_out);
        assert_eq!(pooled_bytes(), 4096 + 8192 + 16384);
    }

    fn assert_pool_invariants(pool: &BufferPool) {
        let mut retained = 0;
        let mut surplus = 0;
        for (index, bucket) in pool.buckets.iter().enumerate() {
            assert!(bucket.len() <= bucket_limit(index));
            for (position, buffer) in bucket.iter().enumerate() {
                let capacity = buffer.capacity();
                assert!(buffer.is_empty());
                assert!((MIN_POOL_BYTES..=MAX_POOLABLE_BYTES).contains(&capacity));
                assert_eq!(bucket_index_for_size(capacity), index);
                assert_eq!(normalized_alloc_capacity(capacity), capacity);
                retained += capacity;
                if position >= BASE_PER_BUCKET {
                    surplus += capacity;
                }
            }
        }
        assert_eq!(pool.retained_bytes, retained);
        assert!(retained <= MAX_RETAINED_BYTES);
        assert_eq!(pool.surplus_bytes, surplus);
        assert!(surplus <= MAX_SURPLUS_BYTES);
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

    #[test]
    fn normalization_preserves_small_classes_and_bounds_every_quantum_transition() {
        for (requested, expected) in [
            (4096, 4096),
            (4097, 8192),
            (8192, 8192),
            (8193, 16384),
            (16384, 16384),
            (16385, 32768),
            (32769, 49152),
            (800_000, 802_816),
            (1024 * 1024 + 1, 1024 * 1024 + 1),
            (MAX_POOLABLE_BYTES + 1, MAX_POOLABLE_BYTES + 1),
            (usize::MAX, usize::MAX),
        ] {
            assert_eq!(normalized_alloc_capacity(requested), expected);
        }
        for quantum in 1..=64 {
            let edge = quantum * CAPACITY_QUANTUM;
            for requested in [edge - 1, edge, edge + 1] {
                let normalized = normalized_alloc_capacity(requested);
                assert!(normalized >= requested);
                if requested <= SIZE_CLASSES[SIZE_CLASSES.len() - 1] {
                    assert_eq!(normalized % CAPACITY_QUANTUM, 0);
                    assert!(normalized <= SIZE_CLASSES[bucket_index_for_size(requested)]);
                    assert!(normalized - requested < CAPACITY_QUANTUM);
                } else {
                    assert_eq!(normalized, requested);
                }
            }
        }
    }

    #[test]
    fn off_grid_returns_preserve_ownership_and_leave_the_pool_unchanged() {
        let mut pool = BufferPool::new();
        retain(&mut pool, 49 * CAPACITY_QUANTUM, 9);
        for capacity in [4095, 4097, 6144, 16385, 49151, 800_000, 1024 * 1024 - 1] {
            let mut buffer = Vec::with_capacity(capacity);
            buffer.push(23);
            let pointer = buffer.as_ptr();
            let before = (pool.retained_bytes, pool.surplus_bytes);
            let returned = try_push_into_pool(buffer, &mut pool);
            assert_eq!(returned.as_ref().map(Vec::as_ptr), Some(pointer));
            assert_eq!(returned.as_ref().map(Vec::capacity), Some(capacity));
            assert_eq!(returned.as_deref(), Some([23].as_slice()));
            assert_eq!((pool.retained_bytes, pool.surplus_bytes), before);
            assert_pool_invariants(&pool);
        }
    }

    #[test]
    fn mixed_explicit_takes_use_smallest_fit_and_keep_exact_capacity_lifo() -> Result<(), String> {
        let mut pool = BufferPool::new();
        let bucket = bucket_index_for_size(40_000);
        retain(&mut pool, 48 * 1024, 1);
        retain(&mut pool, 64 * 1024, 1);
        let first = pool.take(bucket, 40_000).ok_or("missing smaller fit")?;
        assert_eq!(first.capacity(), 48 * 1024);
        assert_pool_invariants(&pool);
        let second = pool.take(bucket, 60_000).ok_or("lost harder fit")?;
        assert_eq!(second.capacity(), 64 * 1024);
        assert_pool_invariants(&pool);

        retain(&mut pool, 48 * 1024, 1);
        assert!(pool.take(bucket, 60_000).is_none());
        retain(&mut pool, 80 * 1024, 1);
        let higher = pool
            .take(bucket, 60_000)
            .ok_or("missing higher-class fit")?;
        assert_eq!(higher.capacity(), 80 * 1024);
        assert_pool_invariants(&pool);
        let last = Vec::with_capacity(48 * 1024);
        let pointer = last.as_ptr();
        assert!(try_push_into_pool(last, &mut pool).is_none());
        let exact = pool.take(bucket, 40_000).ok_or("missing normalized fit")?;
        assert_eq!(exact.as_ptr(), pointer);
        assert_pool_invariants(&pool);
        Ok(())
    }

    #[test]
    fn mixed_take_accounts_for_protected_promotion_and_interior_surplus() -> Result<(), String> {
        for (protected, surplus, requested) in [
            (48 * 1024, 64 * 1024, 40_000),
            (64 * 1024, 48 * 1024, 60_000),
        ] {
            let mut pool = BufferPool::new();
            let bucket = bucket_index_for_size(protected);
            retain(&mut pool, protected, BASE_PER_BUCKET);
            retain(&mut pool, surplus, 1);
            let taken = pool
                .take(bucket, requested)
                .ok_or("missing protected fit")?;
            assert_eq!(taken.capacity(), protected);
            assert_eq!(pool.surplus_bytes, 0);
            assert_eq!(pool.retained_bytes, 7 * protected + surplus);
            assert_pool_invariants(&pool);
            assert!(try_push_into_pool(taken, &mut pool).is_none());
            assert_eq!(pool.surplus_bytes, protected);
            assert_pool_invariants(&pool);
        }

        let mut pool = BufferPool::new();
        let bucket = bucket_index_for_size(80_000);
        retain(&mut pool, 128 * 1024, BASE_PER_BUCKET);
        retain(&mut pool, 80 * 1024, 1);
        retain(&mut pool, 112 * 1024, 1);
        let taken = pool
            .take(bucket, 80_000)
            .ok_or("missing interior surplus fit")?;
        assert_eq!(taken.capacity(), 80 * 1024);
        assert_eq!(pool.surplus_bytes, 112 * 1024);
        assert_pool_invariants(&pool);
        Ok(())
    }

    #[test]
    fn surplus_byte_limit_is_shared_across_classes_and_never_blocks_baseline_slots() {
        let mut pool = BufferPool::new();
        retain(&mut pool, 1024 * 1024, 39);
        retain(&mut pool, 512 * 1024, 10);
        assert_eq!(pool.surplus_bytes, MAX_SURPLUS_BYTES);
        assert!(pool.retained_bytes < MAX_RETAINED_BYTES);
        for capacity in [1024 * 1024, 512 * 1024] {
            let before = (pool.retained_bytes, pool.surplus_bytes);
            assert!(try_push_into_pool(Vec::with_capacity(capacity), &mut pool).is_some());
            assert_eq!((pool.retained_bytes, pool.surplus_bytes), before);
        }
        retain(&mut pool, MIN_POOL_BYTES, BASE_PER_BUCKET);
        assert_eq!(pool.surplus_bytes, MAX_SURPLUS_BYTES);
        assert!(try_push_into_pool(Vec::with_capacity(MIN_POOL_BYTES), &mut pool).is_some());
        assert_pool_invariants(&pool);
    }

    #[test]
    fn surplus_cap_limits_large_explicit_bursts_without_discarding_the_41_result_quantized_batch() {
        for (capacity, count) in [(1024 * 1024, 40), (802_816, 49)] {
            let mut pool = BufferPool::new();
            retain(&mut pool, capacity, count);
            assert_eq!(pool.retained_bytes, count * capacity);
            assert_eq!(pool.surplus_bytes, (count - BASE_PER_BUCKET) * capacity);
            assert!(try_push_into_pool(Vec::with_capacity(capacity), &mut pool).is_some());
            assert_pool_invariants(&pool);
        }
        let mut pool = BufferPool::new();
        retain(&mut pool, 802_816, 41);
        assert_eq!(pool.retained_bytes, 32_915_456);
        assert_eq!(pool.surplus_bytes, 26_492_928);
        assert_pool_invariants(&pool);
    }

    #[test]
    fn denied_surplus_returns_upgrade_protected_slots_first_at_count_and_byte_limits() {
        for (small, large, count) in [(48 * 1024, 64 * 1024, 64), (802_816, 1024 * 1024, 49)] {
            let mut pool = BufferPool::new();
            let bucket = bucket_index_for_size(small);
            retain(&mut pool, small, count);
            let surplus_before = pool.surplus_bytes;
            let surplus_pointers: Vec<_> = pool.buckets[bucket][BASE_PER_BUCKET..]
                .iter()
                .map(Vec::as_ptr)
                .collect();
            for upgraded in 1..=BASE_PER_BUCKET {
                retain(&mut pool, large, 1);
                assert_eq!(pool.buckets[bucket].len(), count);
                assert_eq!(pool.surplus_bytes, surplus_before);
                assert_eq!(
                    pool.retained_bytes,
                    count * small + upgraded * (large - small)
                );
            }
            assert!(pool.buckets[bucket][..BASE_PER_BUCKET]
                .iter()
                .all(|buffer| buffer.capacity() == large));
            assert_eq!(
                pool.buckets[bucket][BASE_PER_BUCKET..]
                    .iter()
                    .map(Vec::as_ptr)
                    .collect::<Vec<_>>(),
                surplus_pointers
            );
            // Equal smaller returns cannot upgrade protected or surplus slots.
            // Larger returns may subsequently dominate smaller surplus.
            let before = (pool.retained_bytes, pool.surplus_bytes);
            assert!(try_push_into_pool(Vec::with_capacity(small), &mut pool).is_some());
            assert_eq!((pool.retained_bytes, pool.surplus_bytes), before);
            assert_pool_invariants(&pool);
        }
    }

    #[test]
    fn surplus_upgrade_plan_prefers_one_smallest_sufficient_victim_before_two() {
        let mut pool = BufferPool::new();
        retain(&mut pool, 1024 * 1024, BASE_PER_BUCKET);
        for kib in [768, 640, 896] {
            retain(&mut pool, kib * 1024, 1);
        }
        let bucket = &pool.buckets[SIZE_CLASSES.len() - 1];
        assert_eq!(
            surplus_upgrade_indices(bucket, 1024 * 1024, 256 * 1024),
            Some((8, None))
        );
        assert_eq!(
            surplus_upgrade_indices(bucket, 1024 * 1024, 256 * 1024 - 1),
            Some((10, None))
        );
        assert_eq!(
            surplus_upgrade_indices(bucket, 1024 * 1024, 128 * 1024),
            Some((10, None))
        );
        assert_eq!(
            surplus_upgrade_indices(bucket, 1024 * 1024, 128 * 1024 - 1),
            Some((9, Some(8)))
        );
        assert_pool_invariants(&pool);
    }

    #[test]
    fn count_blocked_surplus_upgrade_preserves_protected_equal_larger_and_other_class_buffers() {
        let mut pool = BufferPool::new();
        retain(&mut pool, 128 * 1024, BASE_PER_BUCKET);
        retain(&mut pool, 96 * 1024, 1);
        retain(&mut pool, 112 * 1024, 1);
        retain(&mut pool, 80 * 1024, 1);
        retain(&mut pool, 96 * 1024, MAX_PER_BUCKET - BASE_PER_BUCKET - 3);
        retain(&mut pool, MIN_POOL_BYTES, BASE_PER_BUCKET + 1);
        let bucket = bucket_index_for_size(96 * 1024);
        let victim = pool.buckets[bucket][10].as_ptr();
        let preserved: Vec<_> = pool.buckets[bucket]
            .iter()
            .enumerate()
            .filter(|(index, _)| *index != 10)
            .map(|(_, buffer)| buffer.as_ptr())
            .collect();
        let protected: Vec<_> = pool.buckets[bucket][..BASE_PER_BUCKET]
            .iter()
            .map(Vec::as_ptr)
            .collect();
        let other: Vec<_> = pool.buckets[0].iter().map(Vec::as_ptr).collect();
        let metadata = (
            pool.buckets[bucket].as_ptr(),
            pool.buckets[bucket].capacity(),
        );
        let before = (pool.retained_bytes, pool.surplus_bytes);
        let mut incoming = Vec::with_capacity(96 * 1024);
        incoming.push(19);
        let pointer = incoming.as_ptr();
        assert!(try_push_into_pool(incoming, &mut pool).is_none());
        assert_eq!(pool.buckets[bucket].len(), MAX_PER_BUCKET);
        assert_eq!(pool.retained_bytes, before.0 + 16 * 1024);
        assert_eq!(pool.surplus_bytes, before.1 + 16 * 1024);
        assert_eq!(
            (
                pool.buckets[bucket].as_ptr(),
                pool.buckets[bucket].capacity()
            ),
            metadata
        );
        assert_eq!(
            pool.buckets[bucket][..BASE_PER_BUCKET]
                .iter()
                .map(Vec::as_ptr)
                .collect::<Vec<_>>(),
            protected
        );
        assert_eq!(
            pool.buckets[0].iter().map(Vec::as_ptr).collect::<Vec<_>>(),
            other
        );
        assert!(!pool.buckets[bucket]
            .iter()
            .any(|buffer| buffer.as_ptr() == victim));
        assert!(preserved.iter().all(|pointer| pool.buckets[bucket]
            .iter()
            .any(|buffer| buffer.as_ptr() == *pointer)));
        assert_eq!(pool.buckets[bucket].last().map(Vec::as_ptr), Some(pointer));
        assert_pool_invariants(&pool);
    }

    #[test]
    fn surplus_upgrade_uses_exact_shared_byte_headroom_and_two_smallest_victims() {
        let mut pool = BufferPool::new();
        retain(&mut pool, 512 * 1024, MAX_PER_BUCKET);
        retain(&mut pool, 1024 * 1024, BASE_PER_BUCKET);
        for kib in [768, 1024, 640, 960, 704] {
            retain(&mut pool, kib * 1024, 1);
        }
        assert_eq!(pool.surplus_bytes, MAX_SURPLUS_BYTES);
        assert!(pool.retained_bytes < MAX_RETAINED_BYTES);
        let bucket = SIZE_CLASSES.len() - 1;
        let victim_pointers = [
            pool.buckets[bucket][10].as_ptr(),
            pool.buckets[bucket][12].as_ptr(),
        ];
        let preserved: Vec<_> = pool.buckets[bucket]
            .iter()
            .enumerate()
            .filter(|(index, _)| ![10, 12].contains(index))
            .map(|(_, buffer)| buffer.as_ptr())
            .collect();
        let other: Vec<_> = pool.buckets[bucket - 1].iter().map(Vec::as_ptr).collect();
        let before = pool.retained_bytes;
        let metadata = (
            pool.buckets[bucket].as_ptr(),
            pool.buckets[bucket].capacity(),
        );
        retain(&mut pool, 1024 * 1024, 1);
        assert_eq!(pool.buckets[bucket].len(), 12);
        assert_eq!(pool.retained_bytes, before - 320 * 1024);
        assert_eq!(pool.surplus_bytes, MAX_SURPLUS_BYTES - 320 * 1024);
        assert_eq!(
            (
                pool.buckets[bucket].as_ptr(),
                pool.buckets[bucket].capacity()
            ),
            metadata
        );
        assert!(victim_pointers.iter().all(|pointer| !pool.buckets[bucket]
            .iter()
            .any(|buffer| buffer.as_ptr() == *pointer)));
        assert!(preserved.iter().all(|pointer| pool.buckets[bucket]
            .iter()
            .any(|buffer| buffer.as_ptr() == *pointer)));
        assert_eq!(
            pool.buckets[bucket - 1]
                .iter()
                .map(Vec::as_ptr)
                .collect::<Vec<_>>(),
            other
        );
        assert_pool_invariants(&pool);

        // The released 320 KiB makes a single 768 KiB victim sufficient next.
        let before = pool.retained_bytes;
        retain(&mut pool, 1024 * 1024, 1);
        assert_eq!(pool.buckets[bucket].len(), 12);
        assert_eq!(pool.retained_bytes, before + 256 * 1024);
        assert_eq!(pool.surplus_bytes, MAX_SURPLUS_BYTES - 64 * 1024);
        assert_pool_invariants(&pool);
    }

    #[test]
    fn surplus_upgrade_honors_total_headroom_even_when_surplus_budget_has_room() {
        let mut pool = BufferPool::new();
        for capacity in SIZE_CLASSES {
            retain(&mut pool, capacity, BASE_PER_BUCKET);
        }
        retain(&mut pool, 7 * 1024 * 1024, MAX_LARGE_BUCKET);
        retain(&mut pool, 768 * 1024, 8);
        retain(&mut pool, 1024 * 1024, 2);
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES);
        assert_eq!(pool.surplus_bytes, 8 * 1024 * 1024);
        let bucket = SIZE_CLASSES.len() - 1;
        let large: Vec<_> = pool.buckets[SIZE_CLASSES.len()]
            .iter()
            .map(Vec::as_ptr)
            .collect();
        let protected: Vec<_> = pool.buckets[bucket][..BASE_PER_BUCKET]
            .iter()
            .map(Vec::as_ptr)
            .collect();
        retain(&mut pool, 1024 * 1024, 1);
        assert_eq!(pool.buckets[bucket].len(), 17);
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES - 512 * 1024);
        assert_eq!(pool.surplus_bytes, 8 * 1024 * 1024 - 512 * 1024);
        assert_eq!(
            pool.buckets[SIZE_CLASSES.len()]
                .iter()
                .map(Vec::as_ptr)
                .collect::<Vec<_>>(),
            large
        );
        assert_eq!(
            pool.buckets[bucket][..BASE_PER_BUCKET]
                .iter()
                .map(Vec::as_ptr)
                .collect::<Vec<_>>(),
            protected
        );
        assert_pool_invariants(&pool);
    }

    #[test]
    fn insufficient_smaller_surplus_rejects_without_touching_any_buffer_or_ledger() {
        let mut pool = BufferPool::new();
        retain(&mut pool, 512 * 1024, MAX_PER_BUCKET);
        retain(&mut pool, 256 * 1024, BASE_PER_BUCKET + 1);
        retain(&mut pool, 1024 * 1024, BASE_PER_BUCKET);
        retain(&mut pool, 768 * 1024, 1);
        retain(&mut pool, 1024 * 1024, 3);
        assert_eq!(pool.surplus_bytes, MAX_SURPLUS_BYTES);
        let snapshot = |pool: &BufferPool| {
            pool.buckets
                .iter()
                .map(|bucket| {
                    (
                        bucket.as_ptr(),
                        bucket.iter().map(Vec::as_ptr).collect::<Vec<_>>(),
                    )
                })
                .collect::<Vec<_>>()
        };
        let before_pointers = snapshot(&pool);
        let before_bytes = (pool.retained_bytes, pool.surplus_bytes);
        for capacity in [768 * 1024, 960 * 1024, 1024 * 1024] {
            let mut incoming = Vec::with_capacity(capacity);
            incoming.push(29);
            let pointer = incoming.as_ptr();
            let returned = try_push_into_pool(incoming, &mut pool);
            assert_eq!(returned.as_ref().map(Vec::as_ptr), Some(pointer));
            assert_eq!(returned.as_ref().map(Vec::capacity), Some(capacity));
            assert_eq!(returned.as_deref(), Some([29].as_slice()));
            assert_eq!(snapshot(&pool), before_pointers);
            assert_eq!((pool.retained_bytes, pool.surplus_bytes), before_bytes);
            assert_pool_invariants(&pool);
        }
    }

    #[test]
    fn repeated_same_class_returns_converge_to_capacity_usable_by_harder_requests(
    ) -> Result<(), String> {
        let mut pool = BufferPool::new();
        retain(&mut pool, 802_816, 49);
        for _ in 0..64 {
            let _ = try_push_into_pool(Vec::with_capacity(1024 * 1024), &mut pool);
            assert_pool_invariants(&pool);
        }
        let bucket = SIZE_CLASSES.len() - 1;
        assert_eq!(pool.buckets[bucket].len(), 40);
        assert!(pool.buckets[bucket]
            .iter()
            .all(|buffer| buffer.capacity() == 1024 * 1024));
        assert_eq!(pool.surplus_bytes, MAX_SURPLUS_BYTES);
        let mut held = Vec::new();
        for _ in 0..40 {
            held.push(
                pool.take(bucket, 1024 * 1024)
                    .ok_or("lost upgraded same-class buffer")?,
            );
            assert_pool_invariants(&pool);
        }
        assert!(pool.take(bucket, 1024 * 1024).is_none());
        assert_eq!((pool.retained_bytes, pool.surplus_bytes), (0, 0));
        Ok(())
    }

    #[test]
    fn protected_upgrade_reclaims_same_bucket_surplus_without_invalidating_its_slot() {
        let mut pool = BufferPool::new();
        for capacity in &SIZE_CLASSES[..SIZE_CLASSES.len() - 1] {
            retain(&mut pool, *capacity, BASE_PER_BUCKET);
        }
        retain(&mut pool, 768 * 1024, BASE_PER_BUCKET);
        retain(&mut pool, 1024 * 1024, 16);
        // Baseline protection is positional, not a largest-eight policy:
        // restoring the large baseline reclaims six larger explicit entries
        // while leaving all eight smaller protected capacities in place.
        retain(&mut pool, 7 * 1024 * 1024, MAX_LARGE_BUCKET);
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES);
        let bucket = SIZE_CLASSES.len() - 1;
        assert_eq!(pool.surplus_bytes, 10 * 1024 * 1024);
        assert!(pool.buckets[bucket][..BASE_PER_BUCKET]
            .iter()
            .all(|buffer| buffer.capacity() == 768 * 1024));
        // A subsequent return denied by the total-byte limit still recovers
        // class-ceiling capacity through a strict protected-slot upgrade.
        let incoming = Vec::with_capacity(1024 * 1024);
        let pointer = incoming.as_ptr();
        assert!(try_push_into_pool(incoming, &mut pool).is_none());
        assert_eq!(pool.buckets[bucket].len(), 17);
        assert!(pool.buckets[bucket][..BASE_PER_BUCKET]
            .iter()
            .any(|buffer| buffer.as_ptr() == pointer));
        assert_eq!(pool.surplus_bytes, 9 * 1024 * 1024);
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES - 768 * 1024);
        assert_pool_invariants(&pool);
    }

    #[test]
    fn quantized_reuse_zeroes_logical_bytes_and_never_returns_an_undersized_buffer(
    ) -> Result<(), String> {
        std::thread::spawn(|| -> Result<(), String> {
            let mut buffer = Vec::with_capacity(48 * 1024);
            buffer.resize(48 * 1024, 0xa5);
            let pointer = buffer.as_ptr();
            return_buffer(buffer);
            let reused = try_take_zeroed_buffer(40_000).map_err(|error| error.to_string())?;
            assert_eq!(reused.as_ptr(), pointer);
            assert_eq!(reused.capacity(), 48 * 1024);
            assert_eq!(reused.len(), 40_000);
            assert!(reused.iter().all(|&value| value == 0));
            return_buffer(reused);
            let larger = try_take_zeroed_buffer(60_000).map_err(|error| error.to_string())?;
            assert_eq!(larger.capacity(), 64 * 1024);
            assert_eq!(larger.len(), 60_000);
            assert!(larger.iter().all(|&value| value == 0));
            BUFFER_POOL.with(|pool| assert_pool_invariants(&pool.borrow()));
            Ok(())
        })
        .join()
        .map_err(|_| "quantized zeroed allocation thread panicked".to_owned())?
    }

    #[test]
    fn nested_arena_surplus_budgets_are_independent_and_merges_reapply_the_destination_limit(
    ) -> Result<(), String> {
        std::thread::spawn(|| {
            arena_enter();
            for _ in 0..40 {
                return_buffer(Vec::with_capacity(1024 * 1024));
            }
            let overflow = Vec::with_capacity(1024 * 1024);
            let pointer = overflow.as_ptr();
            return_buffer(overflow);
            BUFFER_POOL.with(|pool| {
                let pool = pool.borrow();
                assert_eq!(pool.retained_bytes, 1024 * 1024);
                assert_eq!(pool.buckets[SIZE_CLASSES.len() - 1][0].as_ptr(), pointer);
                assert_pool_invariants(&pool);
            });
            arena_enter();
            for _ in 0..40 {
                return_buffer(Vec::with_capacity(1024 * 1024));
            }
            ARENA_POOL_STACK.with(|stack| {
                for pool in stack.borrow().iter() {
                    assert_eq!(pool.surplus_bytes, MAX_SURPLUS_BYTES);
                    assert_pool_invariants(pool);
                }
            });
            arena_exit();
            ARENA_POOL_STACK.with(|stack| {
                let stack = stack.borrow();
                assert_eq!(stack.len(), 1);
                assert_eq!(stack[0].retained_bytes, 40 * 1024 * 1024);
                assert_pool_invariants(&stack[0]);
            });
            // Merge rejects are not redirected to the global pool.
            BUFFER_POOL.with(|pool| assert_eq!(pool.borrow().retained_bytes, 1024 * 1024));
            arena_exit();
            BUFFER_POOL.with(|pool| {
                let pool = pool.borrow();
                assert_eq!(pool.retained_bytes, 40 * 1024 * 1024);
                assert_eq!(pool.surplus_bytes, MAX_SURPLUS_BYTES);
                assert_pool_invariants(&pool);
            });
            ARENA_DEPTH.with(|depth| assert_eq!(depth.get(), 0));
        })
        .join()
        .map_err(|_| "nested surplus budget thread panicked".to_owned())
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
                assert_eq!(pool.retained_bytes, 802_816);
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
        retain(&mut pool, 512 * 1024, MAX_PER_BUCKET);
        assert_eq!(pool.retained_bytes, 32 * 1024 * 1024);
        for capacity in [512 * 1024, 1, 6144, MAX_POOLABLE_BYTES + 1] {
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
            let buffer = pool.take(bucket_index_for_size(400_000), 400_000);
            assert_eq!(buffer.as_ref().map(Vec::capacity), Some(512 * 1024));
            held.push(buffer);
            assert_pool_invariants(&pool);
        }
        assert_eq!(pool.retained_bytes, 0);
    }

    #[test]
    fn small_surplus_yields_to_every_original_baseline_slot() {
        let mut pool = BufferPool::new();
        retain(&mut pool, 1024 * 1024, 40);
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
        retain(&mut pool, 7 * 1024 * 1024, MAX_LARGE_BUCKET);
        retain(&mut pool, 1024 * 1024, 8);
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES);
        retain(&mut pool, MAX_POOLABLE_BYTES, 1);
        assert_eq!(pool.retained_bytes, MAX_RETAINED_BYTES);
        assert_eq!(pool.buckets[SIZE_CLASSES.len() - 1].len(), 15);
        for capacity in [1024 * 1024 + 8, 7 * 1024 * 1024, MAX_POOLABLE_BYTES + 1] {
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
            for _ in 0..40 {
                return_buffer(Vec::with_capacity(1024 * 1024));
            }
            arena_enter();
            for _ in 0..6 {
                return_buffer(Vec::with_capacity(MAX_POOLABLE_BYTES));
            }
            arena_exit();
            ARENA_POOL_STACK.with(|stack| {
                let stack = stack.borrow();
                assert_eq!(stack.len(), 1);
                let parent = &stack[0];
                assert_eq!(parent.buckets[SIZE_CLASSES.len()].len(), 6);
                assert_eq!(parent.buckets[SIZE_CLASSES.len() - 1].len(), 31);
                assert_eq!(parent.retained_bytes, 79 * 1024 * 1024);
                assert_pool_invariants(parent);
            });
            arena_exit();
            BUFFER_POOL.with(|pool| {
                let pool = pool.borrow();
                assert_eq!(pool.buckets[SIZE_CLASSES.len()].len(), 7);
                assert_eq!(pool.buckets[SIZE_CLASSES.len() - 1].len(), 23);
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
                    assert_eq!(pool.retained_bytes, 802_816);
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

    #[test]
    fn thread_local_array_drop_survives_pool_teardown() -> Result<(), String> {
        struct LateArray {
            array: RefCell<Option<crate::NdArray>>,
            result: RefCell<Option<std::sync::mpsc::Sender<bool>>>,
        }

        impl Drop for LateArray {
            fn drop(&mut self) {
                // Catch here so the regression reports an ordinary test failure
                // instead of aborting the process during TLS destruction.
                let succeeded = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    drop(self.array.get_mut().take());
                    // Allocation from a later TLS destructor must also work
                    // after optional caches are gone; the new array drops here.
                    crate::NdArray::try_zeros(&[1024], crate::DType::Float64).is_ok()
                }))
                .unwrap_or(false);
                if let Some(result) = self.result.get_mut().take() {
                    let _ = result.send(succeeded);
                }
            }
        }

        thread_local! {
            static LATE_ARRAY: LateArray = const { LateArray {
                array: RefCell::new(None),
                result: RefCell::new(None),
            } };
        }

        for active_arena in [false, true] {
            let (sender, receiver) = std::sync::mpsc::channel();
            std::thread::spawn(move || -> Result<(), String> {
                // Register the holder first, so the subsequently initialized
                // pool keys are destroyed before the holder's final array.
                LATE_ARRAY.with(|holder| *holder.result.borrow_mut() = Some(sender));
                if active_arena {
                    arena_enter();
                }
                let array = crate::NdArray::try_zeros(&[1024], crate::DType::Float64)
                    .map_err(|error| error.to_string())?;
                LATE_ARRAY.with(|holder| *holder.array.borrow_mut() = Some(array));
                Ok(())
            })
            .join()
            .map_err(|_| "TLS array test thread panicked".to_owned())??;
            assert!(
                receiver.recv().map_err(|error| error.to_string())?,
                "array destruction must survive torn-down pools (active arena: {active_arena})"
            );
        }
        Ok(())
    }

    #[test]
    fn borrowed_global_cache_does_not_block_allocation_or_drop() -> Result<(), String> {
        std::thread::spawn(|| -> Result<(), String> {
            return_buffer(Vec::with_capacity(8192));
            BUFFER_POOL.with(|cache| -> Result<(), String> {
                let pool = cache.borrow_mut();
                let pointer = pool.buckets[1][0].as_ptr();
                let fresh = try_take_buffer(8192).map_err(|error| error.to_string())?;
                assert!(fresh.is_empty());
                assert!(fresh.capacity() >= 8192);
                assert_ne!(fresh.as_ptr(), pointer);
                return_buffer(fresh);
                assert_eq!(pool.retained_bytes, 8192);
                assert_eq!(pool.buckets[1][0].as_ptr(), pointer);
                assert_pool_invariants(&pool);
                Ok(())
            })
        })
        .join()
        .map_err(|_| "borrowed global cache test thread panicked".to_owned())?
    }

    #[test]
    fn borrowed_arena_cache_falls_back_to_global_without_changing_arena() -> Result<(), String> {
        std::thread::spawn(|| -> Result<(), String> {
            return_buffer(Vec::with_capacity(8192));
            arena_enter();
            return_buffer(Vec::with_capacity(8192));
            ARENA_POOL_STACK.with(|stack| -> Result<(), String> {
                let stack = stack.borrow_mut();
                let arena_pointer = stack[0].buckets[1][0].as_ptr();
                let global_pointer = BUFFER_POOL.with(|pool| pool.borrow().buckets[1][0].as_ptr());
                let reused = try_take_buffer(8192).map_err(|error| error.to_string())?;
                assert_eq!(reused.as_ptr(), global_pointer);
                assert_ne!(reused.as_ptr(), arena_pointer);
                return_buffer(reused);
                assert_eq!(stack[0].retained_bytes, 8192);
                assert_eq!(stack[0].buckets[1][0].as_ptr(), arena_pointer);
                assert_pool_invariants(&stack[0]);
                BUFFER_POOL.with(|pool| {
                    let pool = pool.borrow();
                    assert_eq!(pool.retained_bytes, 8192);
                    assert_eq!(pool.buckets[1][0].as_ptr(), global_pointer);
                    assert_pool_invariants(&pool);
                });
                Ok(())
            })?;
            arena_exit();
            Ok(())
        })
        .join()
        .map_err(|_| "borrowed arena cache test thread panicked".to_owned())?
    }
}
