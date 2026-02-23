// Thread-local buffer pool for reducing allocation overhead in repeated operations.
//
// When NdArray outputs are created in tight loops (benchmarks, streaming data),
// each call allocates a fresh Vec<u8> that becomes garbage after use.
// This pool reclaims buffers on NdArray drop and reuses them for new allocations,
// avoiding repeated malloc/free cycles and reducing GC pressure.

use std::cell::{Cell, RefCell};
use std::mem::ManuallyDrop;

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

type Buckets = Vec<Vec<Vec<u8>>>;

#[inline]
fn new_global_buckets() -> Buckets {
    (0..NUM_BUCKETS)
        .map(|_| Vec::with_capacity(MAX_PER_BUCKET))
        .collect()
}

#[inline]
fn new_arena_buckets() -> Buckets {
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
    static BUFFER_POOL: RefCell<Buckets> = RefCell::new(new_global_buckets());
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
    if cap < MIN_POOL_BYTES {
        return Some(buf);
    }
    if !(buf.as_ptr() as usize).is_multiple_of(std::mem::align_of::<f64>()) {
        // Reject misaligned buffers instead of pooling them.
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
        stack.push(new_arena_buckets());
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
                parent[bucket_idx].append(&mut finished[bucket_idx]);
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
    if min_capacity < MIN_POOL_BYTES {
        return Vec::with_capacity(min_capacity);
    }

    let start_bucket = bucket_index_for_size(min_capacity);

    // Fast path: skip arena borrow when no arena is active (common case).
    // Cell<u32> read is essentially free compared to RefCell::borrow_mut.
    if ARENA_DEPTH.with(|d| d.get()) > 0 {
        if let Some(buf) = try_take_from_arena(start_bucket, min_capacity) {
            return buf;
        }
    }

    BUFFER_POOL.with(|pool| {
        let mut pool = pool.borrow_mut();

        for bucket_idx in start_bucket..SIZE_CLASSES.len() {
            let bucket = &mut pool[bucket_idx];
            if let Some(mut buf) = bucket.pop() {
                buf.clear();
                return buf;
            }
        }

        let large_bucket = &mut pool[SIZE_CLASSES.len()];
        if let Some(buf_idx) = large_bucket
            .iter()
            .position(|b| b.capacity() >= min_capacity)
        {
            let mut buf = large_bucket.swap_remove(buf_idx);
            buf.clear();
            return buf;
        }

        Vec::with_capacity(normalized_alloc_capacity(min_capacity))
    })
}

/// Return a buffer to the pool for future reuse.
/// Only pools buffers above the minimum size threshold.
#[inline]
pub fn return_buffer(buf: Vec<u8>) {
    let cap = buf.capacity();
    if cap < MIN_POOL_BYTES {
        return;
    }
    if !(buf.as_ptr() as usize).is_multiple_of(std::mem::align_of::<f64>()) {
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

/// Allocate a `Vec<u8>` buffer suitable for `count` f64 elements, returning
/// a `*mut f64` pointer into it.  The caller writes f64 results through the
/// pointer, and the `Vec<u8>` already has its length set to `count * 8`.
/// This avoids the `Vec<f64>` → `vec_f64_into_bytes` conversion entirely.
///
/// # Safety
/// Caller MUST write all `count` f64 elements before the buffer is read.
#[inline]
pub fn alloc_uninit_byte_buffer_as_f64(count: usize) -> (*mut f64, Vec<u8>) {
    let nbytes = count * std::mem::size_of::<f64>();
    let mut buf = take_buffer(nbytes);
    // SAFETY: all bytes in 0..nbytes will be written before being read.
    unsafe {
        buf.set_len(nbytes);
    }
    let ptr = buf.as_mut_ptr() as *mut f64;
    if !(ptr as usize).is_multiple_of(std::mem::align_of::<f64>()) {
        drop(buf);
        return fallback_aligned_uninit_byte_buffer_as::<f64>(count);
    }
    (ptr, buf)
}

/// Allocate a `Vec<u8>` buffer suitable for `count` f32 elements, returning
/// a `*mut f32` pointer into it.
///
/// # Safety
/// Caller MUST write all `count` f32 elements before the buffer is read.
#[inline]
pub fn alloc_uninit_byte_buffer_as_f32(count: usize) -> (*mut f32, Vec<u8>) {
    let nbytes = count * std::mem::size_of::<f32>();
    let mut buf = take_buffer(nbytes);
    // SAFETY: all bytes in 0..nbytes will be written before being read.
    unsafe {
        buf.set_len(nbytes);
    }
    let ptr = buf.as_mut_ptr() as *mut f32;
    if !(ptr as usize).is_multiple_of(std::mem::align_of::<f32>()) {
        drop(buf);
        return fallback_aligned_uninit_byte_buffer_as::<f32>(count);
    }
    (ptr, buf)
}

/// Allocate a `Vec<u8>` buffer suitable for `count` i32 elements, returning
/// a `*mut i32` pointer into it.
///
/// # Safety
/// Caller MUST write all `count` i32 elements before the buffer is read.
#[inline]
pub fn alloc_uninit_byte_buffer_as_i32(count: usize) -> (*mut i32, Vec<u8>) {
    let nbytes = count * std::mem::size_of::<i32>();
    let mut buf = take_buffer(nbytes);
    // SAFETY: all bytes in 0..nbytes will be written before being read.
    unsafe {
        buf.set_len(nbytes);
    }
    let ptr = buf.as_mut_ptr() as *mut i32;
    if !(ptr as usize).is_multiple_of(std::mem::align_of::<i32>()) {
        drop(buf);
        return fallback_aligned_uninit_byte_buffer_as::<i32>(count);
    }
    (ptr, buf)
}

/// Allocate a `Vec<u8>` buffer suitable for `count` i64 elements, returning
/// a `*mut i64` pointer into it.
///
/// # Safety
/// Caller MUST write all `count` i64 elements before the buffer is read.
#[inline]
pub fn alloc_uninit_byte_buffer_as_i64(count: usize) -> (*mut i64, Vec<u8>) {
    let nbytes = count * std::mem::size_of::<i64>();
    let mut buf = take_buffer(nbytes);
    // SAFETY: all bytes in 0..nbytes will be written before being read.
    unsafe {
        buf.set_len(nbytes);
    }
    let ptr = buf.as_mut_ptr() as *mut i64;
    if !(ptr as usize).is_multiple_of(std::mem::align_of::<i64>()) {
        drop(buf);
        return fallback_aligned_uninit_byte_buffer_as::<i64>(count);
    }
    (ptr, buf)
}

/// Reinterpret a pooled byte buffer as a typed Vec<T> with the given count.
/// Returns None if alignment fails.
#[inline]
fn reinterpret_pool_buffer_uninit<T>(nbytes: usize, count: usize) -> Vec<T> {
    let buf = take_buffer(nbytes);
    let ptr = buf.as_ptr();
    // Modern allocators always return 8+ byte aligned for allocations >= 8 bytes.
    // Use debug_assert for safety; in release, skip the branch.
    debug_assert!(
        (ptr as usize).is_multiple_of(std::mem::align_of::<T>()),
        "pool buffer alignment mismatch"
    );
    if !(ptr as usize).is_multiple_of(std::mem::align_of::<T>()) {
        drop(buf);
        let mut v = Vec::with_capacity(count);
        // SAFETY: caller guarantees full overwrite before read.
        unsafe {
            v.set_len(count);
        }
        return v;
    }
    let byte_cap = buf.capacity();
    let t_cap = byte_cap / std::mem::size_of::<T>();
    let ptr = buf.as_ptr() as *mut T;
    std::mem::forget(buf);
    // SAFETY: ptr came from Vec<u8> with sufficient capacity and verified alignment.
    let mut v = unsafe { Vec::from_raw_parts(ptr, 0, t_cap) };
    // SAFETY: caller guarantees full overwrite before read.
    unsafe {
        v.set_len(count);
    }
    v
}

#[cold]
#[inline(never)]
fn fallback_aligned_uninit_byte_buffer_as<T>(count: usize) -> (*mut T, Vec<u8>) {
    let mut typed = Vec::<T>::with_capacity(count);
    // SAFETY: caller guarantees full overwrite before read.
    unsafe {
        typed.set_len(count);
    }
    let ptr = typed.as_mut_ptr();
    let mut typed = ManuallyDrop::new(typed);
    let byte_ptr = typed.as_mut_ptr() as *mut u8;
    let len = typed.len() * std::mem::size_of::<T>();
    let cap = typed.capacity() * std::mem::size_of::<T>();
    // SAFETY: this Vec<u8> now owns the exact same allocation that came from Vec<T>.
    let bytes = unsafe { Vec::from_raw_parts(byte_ptr, len, cap) };
    (ptr, bytes)
}

/// Take a `Vec<f64>` of `count` elements WITHOUT zeroing.
/// Caller MUST fully overwrite all elements before reading.
#[inline]
pub fn take_f64_buffer_uninit(count: usize) -> Vec<f64> {
    let nbytes = count * std::mem::size_of::<f64>();
    if nbytes < MIN_POOL_BYTES {
        let mut v = Vec::with_capacity(count);
        unsafe {
            v.set_len(count);
        }
        return v;
    }
    reinterpret_pool_buffer_uninit(nbytes, count)
}

/// Take a `Vec<f32>` of `count` elements WITHOUT zeroing.
#[inline]
pub fn take_f32_buffer_uninit(count: usize) -> Vec<f32> {
    let nbytes = count * std::mem::size_of::<f32>();
    if nbytes < MIN_POOL_BYTES {
        let mut v = Vec::with_capacity(count);
        unsafe {
            v.set_len(count);
        }
        return v;
    }
    reinterpret_pool_buffer_uninit(nbytes, count)
}

/// Reinterpret a `Vec<f64>` as `Vec<u8>` without copying.
/// This is the canonical zero-copy conversion used across the crate.
#[inline]
pub fn vec_f64_into_bytes(v: Vec<f64>) -> Vec<u8> {
    let mut v = std::mem::ManuallyDrop::new(v);
    let p = v.as_mut_ptr() as *mut u8;
    let len = v.len() * 8;
    let cap = v.capacity() * 8;
    unsafe { Vec::from_raw_parts(p, len, cap) }
}

pub fn vec_f32_into_bytes(v: Vec<f32>) -> Vec<u8> {
    let mut v = std::mem::ManuallyDrop::new(v);
    let p = v.as_mut_ptr() as *mut u8;
    let len = v.len() * 4;
    let cap = v.capacity() * 4;
    unsafe { Vec::from_raw_parts(p, len, cap) }
}

pub fn vec_i32_into_bytes(v: Vec<i32>) -> Vec<u8> {
    let mut v = std::mem::ManuallyDrop::new(v);
    let p = v.as_mut_ptr() as *mut u8;
    let len = v.len() * 4;
    let cap = v.capacity() * 4;
    unsafe { Vec::from_raw_parts(p, len, cap) }
}

pub fn vec_i64_into_bytes(v: Vec<i64>) -> Vec<u8> {
    let mut v = std::mem::ManuallyDrop::new(v);
    let p = v.as_mut_ptr() as *mut u8;
    let len = v.len() * 8;
    let cap = v.capacity() * 8;
    unsafe { Vec::from_raw_parts(p, len, cap) }
}

/// Take a `Vec<i32>` of `count` elements WITHOUT zeroing.
#[inline]
pub fn take_i32_buffer_uninit(count: usize) -> Vec<i32> {
    let nbytes = count * std::mem::size_of::<i32>();
    if nbytes < MIN_POOL_BYTES {
        let mut v = Vec::with_capacity(count);
        unsafe {
            v.set_len(count);
        }
        return v;
    }
    reinterpret_pool_buffer_uninit(nbytes, count)
}

/// Take a `Vec<i64>` of `count` elements WITHOUT zeroing.
#[inline]
pub fn take_i64_buffer_uninit(count: usize) -> Vec<i64> {
    let nbytes = count * std::mem::size_of::<i64>();
    if nbytes < MIN_POOL_BYTES {
        let mut v = Vec::with_capacity(count);
        unsafe {
            v.set_len(count);
        }
        return v;
    }
    reinterpret_pool_buffer_uninit(nbytes, count)
}

/// Take a zeroed `Vec<f64>` of `count` elements.
/// Reuses a pooled byte buffer when available, falling back to fresh allocation.
#[inline]
pub fn take_f64_buffer(count: usize) -> Vec<f64> {
    let nbytes = count * std::mem::size_of::<f64>();
    if nbytes < MIN_POOL_BYTES {
        return vec![0.0f64; count];
    }
    let buf = take_buffer(nbytes);
    let ptr = buf.as_ptr();
    // Check alignment: f64 requires 8-byte alignment. If the buffer from the pool
    // happens to be mis-aligned (shouldn't happen with standard allocators but be safe),
    // fall back to a fresh typed allocation.
    if !(ptr as usize).is_multiple_of(std::mem::align_of::<f64>()) {
        drop(buf);
        return vec![0.0f64; count];
    }
    let byte_cap = buf.capacity();
    let f64_cap = byte_cap / std::mem::size_of::<f64>();
    let ptr = buf.as_ptr() as *mut f64;
    std::mem::forget(buf);
    // SAFETY: ptr came from Vec<u8> with sufficient capacity and verified alignment.
    // The allocation layout is compatible because global allocator aligns to >= 8 bytes
    // for allocations >= 8 bytes on all supported platforms.
    let mut v = unsafe { Vec::from_raw_parts(ptr, 0, f64_cap) };
    v.resize(count, 0.0);
    v
}

/// Take a zeroed `Vec<f32>` of `count` elements.
#[inline]
pub fn take_f32_buffer(count: usize) -> Vec<f32> {
    let nbytes = count * std::mem::size_of::<f32>();
    if nbytes < MIN_POOL_BYTES {
        return vec![0.0f32; count];
    }
    let buf = take_buffer(nbytes);
    let ptr = buf.as_ptr();
    if !(ptr as usize).is_multiple_of(std::mem::align_of::<f32>()) {
        drop(buf);
        return vec![0.0f32; count];
    }
    let byte_cap = buf.capacity();
    let f32_cap = byte_cap / std::mem::size_of::<f32>();
    let ptr = buf.as_ptr() as *mut f32;
    std::mem::forget(buf);
    let mut v = unsafe { Vec::from_raw_parts(ptr, 0, f32_cap) };
    v.resize(count, 0.0);
    v
}

/// Take a zeroed `Vec<i32>` of `count` elements.
#[inline]
pub fn take_i32_buffer(count: usize) -> Vec<i32> {
    let nbytes = count * std::mem::size_of::<i32>();
    if nbytes < MIN_POOL_BYTES {
        return vec![0i32; count];
    }
    let buf = take_buffer(nbytes);
    let ptr = buf.as_ptr();
    if !(ptr as usize).is_multiple_of(std::mem::align_of::<i32>()) {
        drop(buf);
        return vec![0i32; count];
    }
    let byte_cap = buf.capacity();
    let i32_cap = byte_cap / std::mem::size_of::<i32>();
    let ptr = buf.as_ptr() as *mut i32;
    std::mem::forget(buf);
    let mut v = unsafe { Vec::from_raw_parts(ptr, 0, i32_cap) };
    v.resize(count, 0);
    v
}

/// Take a zeroed `Vec<i64>` of `count` elements.
#[inline]
pub fn take_i64_buffer(count: usize) -> Vec<i64> {
    let nbytes = count * std::mem::size_of::<i64>();
    if nbytes < MIN_POOL_BYTES {
        return vec![0i64; count];
    }
    let buf = take_buffer(nbytes);
    let ptr = buf.as_ptr();
    if !(ptr as usize).is_multiple_of(std::mem::align_of::<i64>()) {
        drop(buf);
        return vec![0i64; count];
    }
    let byte_cap = buf.capacity();
    let i64_cap = byte_cap / std::mem::size_of::<i64>();
    let ptr = buf.as_ptr() as *mut i64;
    std::mem::forget(buf);
    let mut v = unsafe { Vec::from_raw_parts(ptr, 0, i64_cap) };
    v.resize(count, 0);
    v
}

#[cfg(test)]
mod tests {
    use super::*;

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
}
