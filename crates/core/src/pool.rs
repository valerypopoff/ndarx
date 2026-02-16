// Thread-local buffer pool for reducing allocation overhead in repeated operations.
//
// When NdArray outputs are created in tight loops (benchmarks, streaming data),
// each call allocates a fresh Vec<u8> that becomes garbage after use.
// This pool reclaims buffers on NdArray drop and reuses them for new allocations,
// avoiding repeated malloc/free cycles and reducing GC pressure.

use std::cell::RefCell;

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
const MIN_POOL_BYTES: usize = 256;

thread_local! {
    static BUFFER_POOL: RefCell<Vec<Vec<Vec<u8>>>> = RefCell::new((0..NUM_BUCKETS).map(|_| Vec::new()).collect());
    static ARENA_POOL_STACK: RefCell<Vec<Vec<Vec<u8>>>> = const { RefCell::new(Vec::new()) };
}

#[inline]
fn bucket_index_for_size(size: usize) -> usize {
    for (i, &class_max) in SIZE_CLASSES.iter().enumerate() {
        if size <= class_max {
            return i;
        }
    }
    SIZE_CLASSES.len()
}

#[inline]
fn push_into_global_pool(mut buf: Vec<u8>, global_pool: &mut [Vec<Vec<u8>>]) {
    let cap = buf.capacity();
    if cap < MIN_POOL_BYTES {
        return;
    }
    buf.clear();
    let bucket_idx = bucket_index_for_size(cap);
    let bucket = &mut global_pool[bucket_idx];
    if bucket.len() < MAX_PER_BUCKET {
        bucket.push(buf);
    }
}

/// Enter a native arena scope for pooled buffers.
#[inline]
pub fn arena_enter() {
    ARENA_POOL_STACK.with(|stack| {
        stack.borrow_mut().push(Vec::new());
    });
}

/// Exit a native arena scope and bulk-transfer remaining buffers.
#[inline]
pub fn arena_exit() {
    ARENA_POOL_STACK.with(|stack| {
        let mut stack = stack.borrow_mut();
        let Some(mut finished) = stack.pop() else {
            return;
        };

        if let Some(parent) = stack.last_mut() {
            parent.append(&mut finished);
            return;
        }

        BUFFER_POOL.with(|pool| {
            let mut pool = pool.borrow_mut();
            for buf in finished.drain(..) {
                push_into_global_pool(buf, &mut pool);
            }
        });
    });
}

/// Take a buffer from the pool with at least `min_capacity` bytes.
/// Returns a pooled buffer if one of sufficient capacity exists, otherwise allocates fresh.
/// The returned buffer has length 0 but at least `min_capacity` bytes of capacity.
#[inline]
pub fn take_buffer(min_capacity: usize) -> Vec<u8> {
    if min_capacity < MIN_POOL_BYTES {
        return Vec::with_capacity(min_capacity);
    }

    if let Some(buf) = ARENA_POOL_STACK.with(|stack| {
        let mut stack = stack.borrow_mut();
        let current = stack.last_mut()?;
        let idx = current.iter().position(|b| b.capacity() >= min_capacity)?;
        let mut buf = current.swap_remove(idx);
        buf.clear();
        Some(buf)
    }) {
        return buf;
    }

    let start_bucket = bucket_index_for_size(min_capacity);
    BUFFER_POOL.with(|pool| {
        let mut pool = pool.borrow_mut();

        for bucket_idx in start_bucket..NUM_BUCKETS {
            let bucket = &mut pool[bucket_idx];
            if let Some(buf_idx) = bucket.iter().position(|b| b.capacity() >= min_capacity) {
                let mut buf = bucket.swap_remove(buf_idx);
                buf.clear();
                return buf;
            }
        }

        Vec::with_capacity(min_capacity)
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

    let mut maybe_buf = Some(buf);
    let returned_to_arena = ARENA_POOL_STACK.with(|stack| {
        let mut stack = stack.borrow_mut();
        if let Some(current) = stack.last_mut() {
            if let Some(mut taken) = maybe_buf.take() {
                taken.clear();
                current.push(taken);
                return true;
            }
            false
        } else {
            false
        }
    });

    if returned_to_arena {
        return;
    }

    let Some(mut buf) = maybe_buf else { return };
    buf.clear();
    let bucket_idx = bucket_index_for_size(cap);

    BUFFER_POOL.with(|pool| {
        let mut pool = pool.borrow_mut();
        let bucket = &mut pool[bucket_idx];
        if bucket.len() < MAX_PER_BUCKET {
            bucket.push(buf);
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
