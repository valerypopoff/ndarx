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
const MAX_PER_BUCKET: usize = 4;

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
            let mut taken = maybe_buf.take().expect("buffer present");
            taken.clear();
            current.push(taken);
            true
        } else {
            false
        }
    });

    if returned_to_arena {
        return;
    }

    let mut buf = maybe_buf.expect("buffer present when not returned to arena");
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
