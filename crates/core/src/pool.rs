// Thread-local buffer pool for reducing allocation overhead in repeated operations.
//
// When NdArray outputs are created in tight loops (benchmarks, streaming data),
// each call allocates a fresh Vec<u8> that becomes garbage after use.
// This pool reclaims buffers on NdArray drop and reuses them for new allocations,
// avoiding repeated malloc/free cycles and reducing GC pressure.

use std::cell::RefCell;

/// Maximum number of buffers to keep in the pool per thread.
const MAX_POOL_SIZE: usize = 8;

/// Minimum buffer size worth pooling (below this, allocation is cheap enough).
const MIN_POOL_BYTES: usize = 4096;

thread_local! {
    static BUFFER_POOL: RefCell<Vec<Vec<u8>>> = const { RefCell::new(Vec::new()) };
}

/// Take a buffer from the pool with at least `min_capacity` bytes.
/// Returns a pooled buffer if one of sufficient capacity exists, otherwise allocates fresh.
/// The returned buffer has length 0 but at least `min_capacity` bytes of capacity.
#[inline]
pub fn take_buffer(min_capacity: usize) -> Vec<u8> {
    BUFFER_POOL.with(|pool| {
        let mut pool = pool.borrow_mut();
        if let Some(idx) = pool.iter().position(|b| b.capacity() >= min_capacity) {
            let mut buf = pool.swap_remove(idx);
            buf.clear();
            buf
        } else {
            Vec::with_capacity(min_capacity)
        }
    })
}

/// Return a buffer to the pool for future reuse.
/// Only pools buffers above the minimum size threshold.
#[inline]
pub fn return_buffer(mut buf: Vec<u8>) {
    if buf.capacity() < MIN_POOL_BYTES {
        return;
    }
    buf.clear();
    BUFFER_POOL.with(|pool| {
        let mut pool = pool.borrow_mut();
        if pool.len() < MAX_POOL_SIZE {
            pool.push(buf);
        }
    });
}
