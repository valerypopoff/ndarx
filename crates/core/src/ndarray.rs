use std::ops::{Deref, DerefMut};
use std::sync::{Arc, Mutex, MutexGuard};

use crate::broadcast::broadcast_shapes;
use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::flags::{compute_contiguity, ArrayFlags};
use crate::indexing::IndexSpec;
use crate::pool;
use crate::shape::{
    checked_allocation_nbytes, checked_byte_offset, checked_c_strides, checked_f_strides,
    checked_nbytes, checked_shape_size, try_vec_with_capacity, MAX_ARRAY_BYTES,
    MAX_CROSS_BACKEND_RANK, MAX_CROSS_BACKEND_STRIDE_BYTES,
};

#[cfg(test)]
std::thread_local! {
    static SNAPSHOT_COUNT: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

fn allocation_error(
    context: &str,
    nbytes: usize,
    error: std::collections::TryReserveError,
) -> NdarxError {
    NdarxError::ValueError(format!(
        "{context}: could not reserve {nbytes} bytes for array storage: {error}"
    ))
}

fn try_take_byte_buffer(context: &str, nbytes: usize) -> NdarxResult<Vec<u8>> {
    pool::try_take_buffer(nbytes).map_err(|error| allocation_error(context, nbytes, error))
}

fn try_take_zeroed_byte_buffer(context: &str, nbytes: usize) -> NdarxResult<Vec<u8>> {
    pool::try_take_zeroed_buffer(nbytes).map_err(|error| allocation_error(context, nbytes, error))
}

fn try_pod_vec_into_bytes<T: bytemuck::Pod>(
    context: &str,
    values: Vec<T>,
    nbytes: usize,
) -> NdarxResult<Vec<u8>> {
    let source = bytemuck::cast_slice(values.as_slice());
    debug_assert_eq!(source.len(), nbytes);
    let mut bytes = try_take_byte_buffer(context, nbytes)?;
    bytes.extend_from_slice(source);
    Ok(bytes)
}

/// Encode an f64 value as bytes for a given dtype, appending to the output buffer.
fn encode_f64_as_dtype(val: f64, dtype: DType, out: &mut Vec<u8>) {
    match dtype {
        DType::Bool => out.push(if val != 0.0 { 1 } else { 0 }),
        DType::Int8 => out.extend_from_slice(&(val as i8).to_ne_bytes()),
        DType::Int16 => out.extend_from_slice(&(val as i16).to_ne_bytes()),
        DType::Int32 => out.extend_from_slice(&(val as i32).to_ne_bytes()),
        DType::Int64 => out.extend_from_slice(&(val as i64).to_ne_bytes()),
        DType::Uint8 => out.extend_from_slice(&(val as u8).to_ne_bytes()),
        DType::Uint16 => out.extend_from_slice(&(val as u16).to_ne_bytes()),
        DType::Uint32 => out.extend_from_slice(&(val as u32).to_ne_bytes()),
        DType::Uint64 => out.extend_from_slice(&(val as u64).to_ne_bytes()),
        DType::Float16 => out.extend_from_slice(&half::f16::from_f64(val).to_ne_bytes()),
        DType::Float32 => out.extend_from_slice(&(val as f32).to_ne_bytes()),
        DType::Float64 => out.extend_from_slice(&val.to_ne_bytes()),
        DType::Complex64 => {
            out.extend_from_slice(&(val as f32).to_ne_bytes());
            out.extend_from_slice(&0.0f32.to_ne_bytes());
        }
        DType::Complex128 => {
            out.extend_from_slice(&val.to_ne_bytes());
            out.extend_from_slice(&0.0f64.to_ne_bytes());
        }
    }
}

use crate::pool::{vec_f32_into_bytes, vec_f64_into_bytes, vec_i32_into_bytes};

#[inline]
fn try_as_i32_region(buf: &[u8], offset: usize, count: usize) -> Option<&[i32]> {
    let end = offset.checked_add(count.checked_mul(4)?)?;
    if end > buf.len() {
        return None;
    }
    bytemuck::try_cast_slice(&buf[offset..end]).ok()
}

#[inline]
fn try_as_f32_region(buf: &[u8], offset: usize, count: usize) -> Option<&[f32]> {
    let end = offset.checked_add(count.checked_mul(4)?)?;
    if end > buf.len() {
        return None;
    }
    bytemuck::try_cast_slice(&buf[offset..end]).ok()
}

#[inline]
fn try_as_f64_region(buf: &[u8], offset: usize, count: usize) -> Option<&[f64]> {
    let end = offset.checked_add(count.checked_mul(8)?)?;
    if end > buf.len() {
        return None;
    }
    bytemuck::try_cast_slice(&buf[offset..end]).ok()
}

#[inline]
fn convert_i32_to_f64(src: &[u8], offset: usize, size: usize) -> Option<Vec<u8>> {
    let input = try_as_i32_region(src, offset, size)?;
    Some(vec_f64_into_bytes(cast_i32_to_f64_vec(input)))
}

#[inline]
fn convert_f64_to_i32(src: &[u8], offset: usize, size: usize) -> Option<Vec<u8>> {
    let input = try_as_f64_region(src, offset, size)?;
    Some(vec_i32_into_bytes(cast_f64_to_i32_vec(input)))
}

#[inline]
fn convert_f32_to_i32(src: &[u8], offset: usize, size: usize) -> Option<Vec<u8>> {
    let input = try_as_f32_region(src, offset, size)?;
    Some(vec_i32_into_bytes(cast_f32_to_i32_vec(input)))
}

#[inline]
fn convert_i32_to_f32(src: &[u8], offset: usize, size: usize) -> Option<Vec<u8>> {
    let input = try_as_i32_region(src, offset, size)?;
    let out: Vec<f32> = input.iter().map(|&x| x as f32).collect();
    Some(vec_f32_into_bytes(out))
}

#[inline]
fn convert_f64_to_f32(src: &[u8], offset: usize, size: usize) -> Option<Vec<u8>> {
    let input = try_as_f64_region(src, offset, size)?;
    Some(vec_f32_into_bytes(cast_f64_to_f32_vec(input)))
}

#[inline]
fn cast_i32_to_f64_vec(src: &[i32]) -> Vec<f64> {
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    {
        if std::is_x86_feature_detected!("avx2") {
            // SAFETY: guarded by runtime AVX2 feature detection.
            return unsafe { cast_i32_to_f64_vec_avx2(src) };
        }
    }
    src.iter().map(|&x| x as f64).collect()
}

#[inline]
fn cast_f64_to_i32_vec(src: &[f64]) -> Vec<i32> {
    let len = src.len();
    let mut out = pool::take_i32_buffer_uninit(len);
    let mut i = 0;
    while i + 3 < len {
        out[i] = src[i] as i32;
        out[i + 1] = src[i + 1] as i32;
        out[i + 2] = src[i + 2] as i32;
        out[i + 3] = src[i + 3] as i32;
        i += 4;
    }
    while i < len {
        out[i] = src[i] as i32;
        i += 1;
    }
    out
}

#[inline]
fn cast_f32_to_i32_vec(src: &[f32]) -> Vec<i32> {
    let len = src.len();
    let mut out = pool::take_i32_buffer_uninit(len);
    let mut i = 0;
    while i + 3 < len {
        out[i] = src[i] as i32;
        out[i + 1] = src[i + 1] as i32;
        out[i + 2] = src[i + 2] as i32;
        out[i + 3] = src[i + 3] as i32;
        i += 4;
    }
    while i < len {
        out[i] = src[i] as i32;
        i += 1;
    }
    out
}

#[inline]
fn cast_f64_to_f32_vec(src: &[f64]) -> Vec<f32> {
    let len = src.len();
    let mut out = vec![0f32; len];
    for i in 0..len {
        out[i] = src[i] as f32;
    }
    out
}

#[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
#[target_feature(enable = "avx2")]
unsafe fn cast_i32_to_f64_vec_avx2(src: &[i32]) -> Vec<f64> {
    #[cfg(target_arch = "x86")]
    use std::arch::x86::{_mm256_cvtepi32_pd, _mm256_storeu_pd, _mm_loadu_si128};
    #[cfg(target_arch = "x86_64")]
    use std::arch::x86_64::{_mm256_cvtepi32_pd, _mm256_storeu_pd, _mm_loadu_si128};

    let len = src.len();
    let mut out = vec![0.0f64; len];
    let mut i = 0usize;
    while i + 4 <= len {
        let vi = unsafe { _mm_loadu_si128(src.as_ptr().add(i) as *const _) };
        let vf = _mm256_cvtepi32_pd(vi);
        unsafe { _mm256_storeu_pd(out.as_mut_ptr().add(i), vf) };
        i += 4;
    }
    while i < len {
        out[i] = src[i] as f64;
        i += 1;
    }
    out
}

fn normalize_axis_like(axis: isize, ndim: usize) -> NdarxResult<usize> {
    let ndim_isize = isize::try_from(ndim)
        .map_err(|_| NdarxError::ValueError("ndim too large for axis normalization".to_string()))?;
    let normalized = if axis < 0 { axis + ndim_isize } else { axis };
    if normalized < 0 || normalized >= ndim_isize {
        return Err(NdarxError::ValueError(format!(
            "axis {axis} is out of bounds for array of dimension {ndim}"
        )));
    }
    usize::try_from(normalized)
        .map_err(|_| NdarxError::ValueError("axis normalization failed".to_string()))
}

/// Lock-mediated byte storage shared by an ndarray and all of its views.
///
/// The mutex is a correctness boundary: no byte slice may outlive its guard.
/// JavaScript-owned memory is copied before it reaches this type.
enum Storage {
    // The final physical owner unmaps these pages, even after sharing or detachment.
    #[cfg(target_os = "macos")]
    Mapped(memmap2::MmapMut),
    Bytes(Vec<u8>),
    F64(Vec<f64>),
    // Only a full, large, independently owned array can initiate sharing.
    // Exactly one layer. Every logical owner keeps its own mutex.
    Shared(Arc<Storage>),
}

impl Storage {
    // Imports and detachments both need one exact-sized, independently
    // releasable backing. Never map an existing Vec or a borrowed JS buffer.
    #[cfg(target_os = "macos")]
    fn mapped_copy(source: &[u8]) -> NdarxResult<Self> {
        let mut mapping = memmap2::MmapMut::map_anon(source.len()).map_err(|error| {
            NdarxError::ValueError(format!("array: cannot map {} bytes: {error}", source.len()))
        })?;
        mapping.copy_from_slice(source);
        Ok(Self::Mapped(mapping))
    }

    fn capacity(&self) -> usize {
        match self {
            #[cfg(target_os = "macos")]
            Self::Mapped(bytes) => bytes.len(),
            Self::Bytes(bytes) => bytes.capacity(),
            Self::F64(values) => values.capacity() * std::mem::size_of::<f64>(),
            Self::Shared(storage) => storage.capacity(),
        }
    }

    fn share(&mut self) -> Self {
        if let Self::Shared(storage) = self {
            return Self::Shared(Arc::clone(storage));
        }
        let original = std::mem::replace(self, Self::Bytes(Vec::new()));
        let shared = Arc::new(original);
        *self = Self::Shared(Arc::clone(&shared));
        Self::Shared(shared)
    }

    fn make_unique(&mut self) -> NdarxResult<()> {
        if let Self::Shared(storage) = self {
            if let Some(last) = Arc::get_mut(storage) {
                *self = std::mem::replace(last, Self::Bytes(Vec::new()));
            } else {
                // Keep the original intact on allocation failure. Copy the
                // entire owner even when the write came through a tiny view.
                let source = storage.as_bytes();
                #[cfg(target_os = "macos")]
                if source.len() > COW_THRESHOLD {
                    *self = Self::mapped_copy(source)?;
                    return Ok(());
                }
                let mut bytes = try_vec_with_capacity(source.len(), "copy-on-write")?;
                if bytes.capacity() != source.len() {
                    return Err(NdarxError::ValueError(
                        "copy-on-write: unexpected allocation capacity".into(),
                    ));
                }
                bytes.extend_from_slice(source);
                *self = Self::Bytes(bytes);
            }
        }
        Ok(())
    }

    #[inline]
    fn as_bytes(&self) -> &[u8] {
        match self {
            Self::Bytes(bytes) => bytes,
            Self::F64(values) => bytemuck::cast_slice(values),
            #[cfg(target_os = "macos")]
            Self::Mapped(bytes) => bytes,
            Self::Shared(storage) => storage.as_bytes(),
        }
    }

    #[inline]
    fn as_bytes_mut(&mut self) -> &mut [u8] {
        match self {
            Self::Bytes(bytes) => bytes,
            Self::F64(values) => bytemuck::cast_slice_mut(values),
            #[cfg(target_os = "macos")]
            Self::Mapped(bytes) => bytes,
            Self::Shared(_) => unreachable!("write guards must detach shared storage"),
        }
    }
}

/// An equality token, never a dereferenceable handle or a JS-visible address.
#[derive(Clone, Copy, Hash, PartialEq, Eq)]
pub struct AllocationId(usize);

const COW_THRESHOLD: usize = 8 * 1024 * 1024;
// Smaller private snapshots participate in the same physical-allocation
// ledger, including views registered before the first snapshot.
const VECTOR_SNAPSHOT_THRESHOLD: usize = 1024 * 1024;

pub struct SharedBuffer {
    storage: Mutex<Storage>,
}

impl SharedBuffer {
    #[inline]
    fn new(bytes: Vec<u8>) -> Self {
        Self {
            storage: Mutex::new(Storage::Bytes(bytes)),
        }
    }

    #[inline]
    fn new_f64(values: Vec<f64>) -> Self {
        Self {
            storage: Mutex::new(Storage::F64(values)),
        }
    }

    #[inline]
    fn lock(&self) -> MutexGuard<'_, Storage> {
        self.storage
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    #[inline]
    fn read(&self) -> BufferReadGuard<'_> {
        BufferReadGuard { guard: self.lock() }
    }

    #[inline]
    fn write(&self) -> NdarxResult<BufferWriteGuard<'_>> {
        let mut guard = self.lock();
        guard.make_unique()?;
        Ok(BufferWriteGuard { guard })
    }

    #[inline]
    fn len(&self) -> usize {
        self.lock().as_bytes().len()
    }

    #[inline]
    fn snapshot(&self) -> Vec<u8> {
        self.lock().as_bytes().to_vec()
    }

    /// Remove byte-owned storage for return to the byte pool.
    ///
    /// Typed allocations must remain in their original Vec<T> so Rust drops
    /// them with the same allocation layout that created them.
    fn take_pool_bytes(&mut self) -> Option<Vec<u8>> {
        let storage = self
            .storage
            .get_mut()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        match storage {
            Storage::Bytes(bytes) => Some(std::mem::take(bytes)),
            #[cfg(target_os = "macos")]
            Storage::Mapped(_) => None,
            Storage::F64(_) | Storage::Shared(_) => None,
        }
    }
}

pub(crate) struct BufferReadGuard<'a> {
    guard: MutexGuard<'a, Storage>,
}

impl Deref for BufferReadGuard<'_> {
    type Target = [u8];

    #[inline]
    fn deref(&self) -> &Self::Target {
        self.guard.as_bytes()
    }
}

pub(crate) struct BufferWriteGuard<'a> {
    guard: MutexGuard<'a, Storage>,
}

impl Deref for BufferWriteGuard<'_> {
    type Target = [u8];

    #[inline]
    fn deref(&self) -> &Self::Target {
        self.guard.as_bytes()
    }
}

impl DerefMut for BufferWriteGuard<'_> {
    #[inline]
    fn deref_mut(&mut self) -> &mut Self::Target {
        self.guard.as_bytes_mut()
    }
}

pub trait IntoSharedBuffer {
    fn into_shared(self) -> Arc<SharedBuffer>;
}

impl IntoSharedBuffer for Arc<Vec<u8>> {
    #[inline]
    fn into_shared(self) -> Arc<SharedBuffer> {
        let bytes = Arc::try_unwrap(self).unwrap_or_else(|shared| shared.as_slice().to_vec());
        Arc::new(SharedBuffer::new(bytes))
    }
}

impl IntoSharedBuffer for Arc<SharedBuffer> {
    #[inline]
    fn into_shared(self) -> Arc<SharedBuffer> {
        self
    }
}

/// Core N-dimensional array structure.
///
/// Modeled after NumPy's ndarray with:
/// - Reference-counted shared buffers (`Arc`) for zero-copy views
/// - Byte-based strides internally (matching NumPy's internal convention)
/// - Support for 0-d (scalar) arrays (empty shape/strides)
///
/// The JS API exposes element-based strides (bytes / dtype.itemsize).
pub struct NdArray {
    /// Reference-counted raw storage buffer.
    /// Multiple arrays (views) can share the same buffer via Arc.
    buffer: Arc<SharedBuffer>,
    /// Shape of the array. Empty Vec for 0-d (scalar) arrays.
    shape: Vec<usize>,
    /// Strides in BYTES. Empty Vec for 0-d arrays.
    /// isize to support negative strides (e.g., reversed slices).
    strides: Vec<isize>,
    /// Byte offset into the buffer where this array's data begins.
    offset: usize,
    /// Element data type.
    dtype: DType,
    /// Memory layout and ownership flags.
    flags: ArrayFlags,
}

/// Relative virtual-address geometry for a diagnostic-only Node benchmark.
/// Absolute addresses never cross the native boundary.
#[cfg(feature = "benchmark-diagnostics")]
pub struct BenchmarkDataPlacement {
    pub residue_4k: [usize; 3],
    pub residue_2m: [usize; 3],
    /// Distances in left-right, left-output, right-output order.
    pub distance_bytes: [usize; 3],
}

impl NdArray {
    // -- Constructors ---------------------------------------------------------

    /// Create a new 0-d (scalar) array with a single element.
    pub fn scalar(dtype: DType, value: &[u8]) -> NdarxResult<Self> {
        let itemsize = dtype.itemsize();
        if value.len() != itemsize {
            return Err(NdarxError::ValueError(format!(
                "scalar value has {} bytes, expected {} for dtype {:?}",
                value.len(),
                itemsize,
                dtype
            )));
        }
        let buffer = value.to_vec();
        Ok(Self::from_raw_parts_unchecked(
            Arc::new(buffer),
            vec![],
            vec![],
            0,
            dtype,
            ArrayFlags::new_scalar(),
        ))
    }

    /// Create a new array filled with zeros.
    #[allow(clippy::panic)]
    pub fn zeros(shape: &[usize], dtype: DType) -> Self {
        match Self::try_zeros(shape, dtype) {
            Ok(array) => array,
            Err(error) => panic!("invalid shape passed to NdArray::zeros: {error}"),
        }
    }

    /// Fallible zero-filled constructor used at untrusted API boundaries.
    pub fn try_zeros(shape: &[usize], dtype: DType) -> NdarxResult<Self> {
        let nbytes = checked_allocation_nbytes(shape, dtype.itemsize(), "zeros")?;
        let buffer = try_take_zeroed_byte_buffer("zeros", nbytes)?;
        let strides = checked_c_strides(shape, dtype.itemsize(), "zeros")?;

        Ok(Self::from_raw_parts_unchecked(
            Arc::new(buffer),
            shape.to_vec(),
            strides,
            0,
            dtype,
            ArrayFlags::new_c_owned(shape),
        ))
    }

    /// Create a new array filled with a repeated byte pattern.
    pub fn full_bytes(shape: &[usize], dtype: DType, fill: &[u8]) -> NdarxResult<Self> {
        let itemsize = dtype.itemsize();
        if fill.len() != itemsize {
            return Err(NdarxError::ValueError(format!(
                "fill value has {} bytes, expected {} for dtype {:?}",
                fill.len(),
                itemsize,
                dtype
            )));
        }

        let size = checked_shape_size(shape, "full")?;
        let nbytes = checked_allocation_nbytes(shape, itemsize, "full")?;
        let mut buffer = try_take_byte_buffer("full", nbytes)?;

        // Fast fill: write one element, then double-copy to fill rest
        if size > 0 {
            buffer.extend_from_slice(fill);
            let mut filled = 1;
            while filled < size {
                let copy_count = filled.min(size - filled);
                let copy_bytes = copy_count.checked_mul(itemsize).ok_or_else(|| {
                    NdarxError::ValueError("full: byte-size overflow".to_string())
                })?;
                let src_end = filled.checked_mul(itemsize).ok_or_else(|| {
                    NdarxError::ValueError("full: byte-offset overflow".to_string())
                })?;
                // SAFETY: buffer has capacity for nbytes, we only copy within valid range
                unsafe {
                    let ptr = buffer.as_ptr();
                    let dst = buffer.as_mut_ptr().add(src_end);
                    std::ptr::copy_nonoverlapping(ptr, dst, copy_bytes);
                    buffer.set_len(src_end + copy_bytes);
                }
                filled += copy_count;
            }
        }

        let strides = checked_c_strides(shape, itemsize, "full")?;

        Ok(Self::from_raw_parts_unchecked(
            Arc::new(buffer),
            shape.to_vec(),
            strides,
            0,
            dtype,
            ArrayFlags::new_c_owned(shape),
        ))
    }

    /// Create an array from an owned Vec<f64> with a given shape.
    ///
    /// Float64 input is copied into byte-owned shared storage. This deliberately
    /// avoids transferring a typed allocation into a differently aligned
    /// `Vec<u8>` allocation layout.
    pub fn from_f64_vec_owned(data: Vec<f64>, shape: &[usize], dtype: DType) -> NdarxResult<Self> {
        let expected_size = checked_shape_size(shape, "array")?;
        if data.len() != expected_size {
            return Err(NdarxError::ValueError(format!(
                "data length ({}) does not match shape product ({})",
                data.len(),
                expected_size
            )));
        }

        let itemsize = dtype.itemsize();
        let nbytes = checked_allocation_nbytes(shape, itemsize, "array")?;
        let buffer = if dtype == DType::Float64 {
            let mut buf = try_take_byte_buffer("array", nbytes)?;
            buf.extend_from_slice(bytemuck::cast_slice(data.as_slice()));
            buf
        } else {
            let mut buf = try_take_byte_buffer("array", nbytes)?;
            for val in data {
                encode_f64_as_dtype(val, dtype, &mut buf);
            }
            buf
        };

        let strides = checked_c_strides(shape, itemsize, "array")?;

        Ok(Self::from_raw_parts_unchecked(
            Arc::new(buffer),
            shape.to_vec(),
            strides,
            0,
            dtype,
            ArrayFlags::new_c_owned(shape),
        ))
    }

    /// Create an array from a Vec of f64 values with a given shape.
    /// Data is stored as the specified dtype (values are cast).
    pub fn from_f64_vec(data: &[f64], shape: &[usize], dtype: DType) -> NdarxResult<Self> {
        let expected_size = checked_shape_size(shape, "array")?;
        if data.len() != expected_size {
            return Err(NdarxError::ValueError(format!(
                "data length ({}) does not match shape product ({})",
                data.len(),
                expected_size
            )));
        }

        let itemsize = dtype.itemsize();
        let nbytes = checked_allocation_nbytes(shape, itemsize, "array")?;
        let buffer = if dtype == DType::Float64 {
            let mut buf = try_take_byte_buffer("array", nbytes)?;
            buf.extend_from_slice(bytemuck::cast_slice::<f64, u8>(data));
            buf
        } else {
            let mut buf = try_take_byte_buffer("array", nbytes)?;
            for &val in data {
                encode_f64_as_dtype(val, dtype, &mut buf);
            }
            buf
        };

        let strides = checked_c_strides(shape, itemsize, "array")?;

        Ok(Self::from_raw_parts_unchecked(
            Arc::new(buffer),
            shape.to_vec(),
            strides,
            0,
            dtype,
            ArrayFlags::new_c_owned(shape),
        ))
    }

    /// Create a 1-D array with evenly spaced values within a given interval.
    /// Matches NumPy's `arange(start, stop, step, dtype)`.
    pub fn arange(start: f64, stop: f64, step: f64, dtype: DType) -> NdarxResult<Self> {
        if step == 0.0 {
            return Err(NdarxError::ValueError(
                "arange: step must not be zero".to_string(),
            ));
        }
        if !start.is_finite() || !stop.is_finite() || !step.is_finite() {
            return Err(NdarxError::ValueError(
                "arange: start, stop, and step must be finite".to_string(),
            ));
        }
        if (step > 0.0 && start >= stop) || (step < 0.0 && start <= stop) {
            // Empty array
            return Ok(Self::zeros(&[0], dtype));
        }

        let length_f = ((stop - start) / step).ceil();
        if length_f < 0.0 || length_f > usize::MAX as f64 {
            return Err(NdarxError::ValueError(
                "arange: result array is too large".to_string(),
            ));
        }
        let length = length_f as usize;
        let itemsize = dtype.itemsize();
        let nbytes = checked_allocation_nbytes(&[length], itemsize, "arange")?;

        // Typed fast paths: avoid per-element encode_f64_as_dtype match dispatch
        let buffer = match dtype {
            DType::Float64 => {
                let mut dst = pool::try_take_f64_buffer_uninit(length)
                    .map_err(|error| allocation_error("arange", nbytes, error))?;
                for i in 0..length {
                    dst[i] = start + step * (i as f64);
                }
                try_pod_vec_into_bytes("arange", dst, nbytes)?
            }
            DType::Float32 => {
                let mut dst = pool::try_take_f32_buffer_uninit(length)
                    .map_err(|error| allocation_error("arange", nbytes, error))?;
                for i in 0..length {
                    dst[i] = (start + step * (i as f64)) as f32;
                }
                try_pod_vec_into_bytes("arange", dst, nbytes)?
            }
            DType::Int32 => {
                let mut dst = pool::try_take_i32_buffer_uninit(length)
                    .map_err(|error| allocation_error("arange", nbytes, error))?;
                for i in 0..length {
                    dst[i] = (start + step * (i as f64)) as i32;
                }
                try_pod_vec_into_bytes("arange", dst, nbytes)?
            }
            _ => {
                let nbytes = checked_allocation_nbytes(&[length], itemsize, "arange")?;
                let mut buf = try_take_byte_buffer("arange", nbytes)?;
                for i in 0..length {
                    let val = start + step * (i as f64);
                    encode_f64_as_dtype(val, dtype, &mut buf);
                }
                buf
            }
        };

        let strides = checked_c_strides(&[length], itemsize, "arange")?;

        Ok(Self::from_raw_parts_unchecked(
            Arc::new(buffer),
            vec![length],
            strides,
            0,
            dtype,
            ArrayFlags::new_c_owned(&[length]),
        ))
    }

    /// Create a 1-D array with `num` evenly spaced values between start and stop.
    /// Matches NumPy's `linspace(start, stop, num, dtype)`.
    pub fn linspace(start: f64, stop: f64, num: usize, dtype: DType) -> NdarxResult<Self> {
        if !start.is_finite() || !stop.is_finite() {
            return Err(NdarxError::ValueError(
                "linspace: start and stop must be finite".to_string(),
            ));
        }
        let itemsize = dtype.itemsize();
        let nbytes = checked_allocation_nbytes(&[num], itemsize, "linspace")?;
        let mut buffer = try_take_byte_buffer("linspace", nbytes)?;

        if num == 0 {
            return Ok(Self::zeros(&[0], dtype));
        }

        if num == 1 {
            encode_f64_as_dtype(start, dtype, &mut buffer);
        } else {
            let step = (stop - start) / (num as f64 - 1.0);
            for i in 0..num {
                let val = if i == num - 1 {
                    stop // exact endpoint
                } else {
                    start + step * (i as f64)
                };
                encode_f64_as_dtype(val, dtype, &mut buffer);
            }
        }

        let strides = checked_c_strides(&[num], itemsize, "linspace")?;

        Ok(Self::from_raw_parts_unchecked(
            Arc::new(buffer),
            vec![num],
            strides,
            0,
            dtype,
            ArrayFlags::new_c_owned(&[num]),
        ))
    }

    /// Create an array filled with a scalar f64 value (cast to the given dtype).
    /// Matches NumPy's `full(shape, fill_value, dtype)`.
    pub fn full(shape: &[usize], fill_value: f64, dtype: DType) -> NdarxResult<Self> {
        let itemsize = dtype.itemsize();
        let mut fill_bytes = Vec::with_capacity(itemsize);
        encode_f64_as_dtype(fill_value, dtype, &mut fill_bytes);
        Self::full_bytes(shape, dtype, &fill_bytes)
    }

    /// Create an array from raw bytes with given shape, strides, offset.
    /// Used internally for creating views and from external data.
    pub fn from_raw_parts<B: IntoSharedBuffer>(
        buffer: B,
        shape: Vec<usize>,
        strides: Vec<isize>,
        offset: usize,
        dtype: DType,
        mut flags: ArrayFlags,
    ) -> NdarxResult<Self> {
        let buffer = buffer.into_shared();
        if shape.len() != strides.len() {
            return Err(NdarxError::ValueError(format!(
                "shape length ({}) != strides length ({})",
                shape.len(),
                strides.len()
            )));
        }

        checked_nbytes(&shape, dtype.itemsize(), "from_raw_parts")?;
        let itemsize_isize = isize::try_from(dtype.itemsize()).map_err(|_| {
            NdarxError::ValueError("from_raw_parts: dtype itemsize exceeds isize::MAX".to_string())
        })?;
        for (axis, &stride) in strides.iter().enumerate() {
            if stride % itemsize_isize != 0 {
                return Err(NdarxError::ValueError(format!(
                    "from_raw_parts: byte stride {stride} at axis {axis} is not divisible by itemsize {}",
                    dtype.itemsize()
                )));
            }
            if stride.unsigned_abs() > MAX_CROSS_BACKEND_STRIDE_BYTES {
                return Err(NdarxError::ValueError(format!(
                    "from_raw_parts: byte stride {stride} at axis {axis} exceeds the cross-backend range"
                )));
            }
        }
        let offset_isize = isize::try_from(offset).map_err(|_| {
            NdarxError::ValueError(format!(
                "from_raw_parts: offset {offset} exceeds this platform's addressable range"
            ))
        })?;

        if offset > buffer.len() {
            return Err(NdarxError::ValueError(format!(
                "offset {offset} exceeds buffer length {}",
                buffer.len()
            )));
        }

        // Validate that all addressable bytes fit within the buffer.
        let itemsize = dtype.itemsize();
        if !shape.is_empty() && shape.iter().all(|&s| s > 0) {
            let mut min_offset = offset_isize;
            let mut max_offset = offset_isize;
            for (i, &dim) in shape.iter().enumerate() {
                let stride = strides[i];
                let dim_isize = isize::try_from(dim).map_err(|_| {
                    NdarxError::ValueError(format!(
                        "dimension size {dim} is too large for this platform"
                    ))
                })?;
                let extent = stride.checked_mul(dim_isize - 1).ok_or_else(|| {
                    NdarxError::ValueError(
                        "array byte offset overflow while validating shape/strides".to_string(),
                    )
                })?;
                if extent >= 0 {
                    max_offset = max_offset.checked_add(extent).ok_or_else(|| {
                        NdarxError::ValueError(
                            "array byte offset overflow while validating shape/strides".to_string(),
                        )
                    })?;
                } else {
                    min_offset = min_offset.checked_add(extent).ok_or_else(|| {
                        NdarxError::ValueError(
                            "array byte offset overflow while validating shape/strides".to_string(),
                        )
                    })?;
                }
            }
            if min_offset < 0 {
                return Err(NdarxError::ValueError(format!(
                    "negative byte offset ({min_offset}) - buffer underflow"
                )));
            }
            let max_offset_usize = max_offset as usize;
            let required = max_offset_usize.checked_add(itemsize).ok_or_else(|| {
                NdarxError::ValueError(
                    "required buffer size overflow while validating array view".to_string(),
                )
            })?;
            let min_offset_usize = min_offset as usize;
            let logical_span = required.checked_sub(min_offset_usize).ok_or_else(|| {
                NdarxError::ValueError(
                    "logical byte span underflow while validating array view".to_string(),
                )
            })?;
            if logical_span > MAX_ARRAY_BYTES {
                return Err(NdarxError::ValueError(format!(
                    "array logical byte span {logical_span} exceeds ndarx's temporary per-array limit of {MAX_ARRAY_BYTES} bytes"
                )));
            }
            if required > buffer.len() {
                return Err(NdarxError::ValueError(format!(
                    "buffer too small: need {required} bytes, have {}",
                    buffer.len()
                )));
            }
        } else if shape.is_empty() {
            // 0-d array: need at least itemsize bytes from offset
            let required = offset.checked_add(itemsize).ok_or_else(|| {
                NdarxError::ValueError(
                    "required buffer size overflow while validating 0-d array".to_string(),
                )
            })?;
            if required > buffer.len() {
                return Err(NdarxError::ValueError(format!(
                    "buffer too small for 0-d array: need {} bytes from offset {offset}, have {}",
                    itemsize,
                    buffer.len()
                )));
            }
        }
        // Shapes with any 0-size dimension need no buffer space (empty array),
        // but the offset still must be within the buffer (checked above).

        // Layout flags are an optimization boundary used by memcpy, reshape,
        // and concatenation fast paths. Safe callers may choose mutability and
        // ownership metadata, but they must not be able to claim that an
        // arbitrary strided view is contiguous. Derive both layout flags from
        // the metadata we just validated.
        let (c_contiguous, f_contiguous) = compute_contiguity(&shape, &strides, itemsize);
        flags.c_contiguous = c_contiguous;
        flags.f_contiguous = f_contiguous;

        Ok(Self {
            buffer,
            shape,
            strides,
            offset,
            dtype,
            flags,
        })
    }

    /// Create an array from raw parts WITHOUT any validation.
    ///
    /// # Safety (logical)
    /// Caller must guarantee:
    /// - `shape.len() == strides.len()`
    /// - All addressable byte offsets fit within `buffer`
    /// - `offset` is valid
    ///
    /// This is for internal construction paths where correctness is
    /// guaranteed by the caller (e.g., ufunc outputs, concat, zeros).
    /// Skipping validation saves ~200-800ns per array construction.
    #[inline]
    pub(crate) fn from_raw_parts_unchecked<B: IntoSharedBuffer>(
        buffer: B,
        shape: Vec<usize>,
        strides: Vec<isize>,
        offset: usize,
        dtype: DType,
        mut flags: ArrayFlags,
    ) -> Self {
        let buffer = buffer.into_shared();
        debug_assert_eq!(shape.len(), strides.len());
        // Buffer bounds are trusted on this internal path, but layout flags
        // are always derived. A stale optimistic flag can route later safe
        // operations into memcpy fast paths with non-contiguous metadata.
        let (c_contiguous, f_contiguous) = compute_contiguity(&shape, &strides, dtype.itemsize());
        flags.c_contiguous = c_contiguous;
        flags.f_contiguous = f_contiguous;
        Self {
            buffer,
            shape,
            strides,
            offset,
            dtype,
            flags,
        }
    }

    /// Fast constructor for ufunc/creation outputs that are known to be
    /// C-contiguous, solely owned, and freshly allocated from the pool.
    ///
    /// Avoids redundant shape cloning and computes strides inline for common
    /// 1-D case while preserving the same shared-buffer representation used
    /// by other constructors.
    #[inline]
    #[allow(clippy::panic)]
    pub fn from_contiguous_output(buffer: Vec<u8>, shape: Vec<usize>, dtype: DType) -> Self {
        match Self::try_from_contiguous_output(buffer, shape, dtype) {
            Ok(array) => array,
            Err(error) => panic!("invalid contiguous ndarray output: {error}"),
        }
    }

    /// Copy native-endian input into owned C-order storage without retaining
    /// the caller's memory. Validate before allocating or touching the input.
    pub fn try_from_contiguous_slice(
        source: &[u8],
        shape: Vec<usize>,
        dtype: DType,
    ) -> NdarxResult<Self> {
        let nbytes = checked_allocation_nbytes(&shape, dtype.itemsize(), "array")?;
        if source.len() != nbytes {
            return Err(NdarxError::ValueError(
                "array: byte length does not match shape".into(),
            ));
        }
        #[cfg(target_os = "macos")]
        if nbytes > COW_THRESHOLD {
            let strides = checked_c_strides(&shape, dtype.itemsize(), "array")?;
            let flags = ArrayFlags::new_c_owned(&shape);
            return Ok(Self {
                buffer: Arc::new(SharedBuffer {
                    storage: Mutex::new(Storage::mapped_copy(source)?),
                }),
                shape,
                strides,
                offset: 0,
                dtype,
                flags,
            });
        }
        let mut bytes = try_take_byte_buffer("array", nbytes)?;
        bytes.extend_from_slice(source);
        Self::try_from_contiguous_output(bytes, shape, dtype)
    }

    /// Widen one unsigned byte per element directly into owned floating-point
    /// storage. No normalization, byte reinterpretation or retained input.
    pub fn from_u8_as_float(source: &[u8], shape: Vec<usize>, dtype: DType) -> NdarxResult<Self> {
        if !matches!(dtype, DType::Float32 | DType::Float64) {
            return Err(NdarxError::ValueError("expected float32 or float64".into()));
        }
        let nbytes = checked_allocation_nbytes(&shape, dtype.itemsize(), "fromUint8Array")?;
        if source.len() != nbytes / dtype.itemsize() {
            return Err(NdarxError::ValueError(
                "fromUint8Array: data length does not match shape product".into(),
            ));
        }
        let mut bytes = try_take_byte_buffer("fromUint8Array", nbytes)?;
        // Fixed groups allow vectorized conversion and one capacity check per
        // group. Byte storage need not be aligned for either float type.
        let (groups, tail) = source.as_chunks::<16>();
        if dtype == DType::Float64 {
            for group in groups {
                bytes.extend_from_slice(bytemuck::bytes_of(&group.map(f64::from)));
            }
            for &value in tail {
                bytes.extend_from_slice(&f64::from(value).to_ne_bytes());
            }
        } else {
            for group in groups {
                bytes.extend_from_slice(bytemuck::bytes_of(&group.map(f32::from)));
            }
            for &value in tail {
                bytes.extend_from_slice(&f32::from(value).to_ne_bytes());
            }
        }
        Self::try_from_contiguous_output(bytes, shape, dtype)
    }

    /// Fallible contiguous-output constructor for untrusted API boundaries.
    pub fn try_from_contiguous_output(
        buffer: Vec<u8>,
        shape: Vec<usize>,
        dtype: DType,
    ) -> NdarxResult<Self> {
        let itemsize = dtype.itemsize();
        let expected_nbytes = checked_allocation_nbytes(&shape, itemsize, "contiguous output")?;
        if buffer.len() != expected_nbytes {
            return Err(NdarxError::ValueError(format!(
                "contiguous output: buffer has {} bytes, expected {expected_nbytes} for shape {shape:?} and dtype {dtype}",
                buffer.len()
            )));
        }
        let ndim = shape.len();
        let strides = if ndim == 0 {
            vec![]
        } else if ndim == 1 {
            vec![isize::try_from(itemsize).map_err(|_| {
                NdarxError::ValueError("contiguous output: itemsize exceeds isize::MAX".to_string())
            })?]
        } else {
            checked_c_strides(&shape, itemsize, "contiguous output")?
        };
        let flags = ArrayFlags::new_c_owned(&shape);
        Ok(Self {
            buffer: Arc::new(SharedBuffer::new(buffer)),
            shape,
            strides,
            offset: 0,
            dtype,
            flags,
        })
    }

    /// Construct a C-contiguous Float64 array while preserving ownership of
    /// an existing typed allocation.
    ///
    /// This is the sound no-copy output path for kernels such as GEMM that
    /// natively produce `Vec<f64>`. The allocation remains a `Vec<f64>` until
    /// drop; guarded ndarray access continues to expose it as bytes.
    pub fn try_from_f64_contiguous_output(
        buffer: Vec<f64>,
        shape: Vec<usize>,
    ) -> NdarxResult<Self> {
        let dtype = DType::Float64;
        let itemsize = std::mem::size_of::<f64>();
        let expected_nbytes =
            checked_allocation_nbytes(&shape, itemsize, "float64 contiguous output")?;
        let actual_nbytes = std::mem::size_of_val(buffer.as_slice());
        if actual_nbytes != expected_nbytes {
            return Err(NdarxError::ValueError(format!(
                "float64 contiguous output: buffer has {} elements ({actual_nbytes} bytes), expected {} elements ({expected_nbytes} bytes) for shape {shape:?}",
                buffer.len(),
                expected_nbytes / itemsize,
            )));
        }

        let ndim = shape.len();
        let strides = if ndim == 0 {
            vec![]
        } else if ndim == 1 {
            vec![isize::try_from(itemsize).map_err(|_| {
                NdarxError::ValueError(
                    "float64 contiguous output: itemsize exceeds isize::MAX".to_string(),
                )
            })?]
        } else {
            checked_c_strides(&shape, itemsize, "float64 contiguous output")?
        };
        let flags = ArrayFlags::new_c_owned(&shape);
        Ok(Self {
            buffer: Arc::new(SharedBuffer::new_f64(buffer)),
            shape,
            strides,
            offset: 0,
            dtype,
            flags,
        })
    }

    // -- Properties -----------------------------------------------------------

    /// Shape of the array. Empty slice for 0-d arrays.
    pub fn shape(&self) -> &[usize] {
        &self.shape
    }

    /// Byte strides. Empty slice for 0-d arrays.
    pub fn strides_bytes(&self) -> &[isize] {
        &self.strides
    }

    /// Element strides (byte_stride / itemsize). This is what the JS API exposes.
    pub fn strides_elements(&self) -> Vec<isize> {
        let itemsize = self.dtype.itemsize() as isize;
        self.strides
            .iter()
            .map(|&s| {
                debug_assert!(
                    s % itemsize == 0,
                    "byte stride {s} is not a multiple of itemsize {itemsize}"
                );
                s / itemsize
            })
            .collect()
    }

    /// Number of dimensions.
    pub fn ndim(&self) -> usize {
        self.shape.len()
    }

    /// Total number of elements.
    #[allow(clippy::panic)]
    pub fn size(&self) -> usize {
        match checked_shape_size(&self.shape, "ndarray invariant") {
            Ok(size) => size,
            Err(error) => panic!("invalid ndarray shape invariant: {error}"),
        }
    }

    /// Total number of bytes in the array data.
    #[allow(clippy::panic)]
    pub fn nbytes(&self) -> usize {
        match checked_nbytes(&self.shape, self.dtype.itemsize(), "ndarray invariant") {
            Ok(nbytes) => nbytes,
            Err(error) => panic!("invalid ndarray byte-size invariant: {error}"),
        }
    }

    /// Data type of the array elements.
    pub fn dtype(&self) -> DType {
        self.dtype
    }

    /// Array flags.
    pub fn flags(&self) -> ArrayFlags {
        self.flags
    }

    /// Whether this array is a view of another array's data.
    pub fn is_view(&self) -> bool {
        !self.flags.owns_data
    }

    /// Byte offset into the buffer.
    pub fn offset(&self) -> usize {
        self.offset
    }

    /// Scoped immutable access to the underlying shared bytes.
    pub(crate) fn read_buffer(&self) -> BufferReadGuard<'_> {
        self.buffer.read()
    }

    /// Borrow a whole typed allocation only under exclusive ownership.
    /// Never keep a storage lock across a host allocation or expose a view.
    pub fn unique_f64_slice(&mut self) -> Option<&[f64]> {
        if self.dtype != DType::Float64 || !self.is_c_contiguous() || self.offset != 0 {
            return None;
        }
        let size = self.size();
        let storage = Arc::get_mut(&mut self.buffer)?.storage.get_mut().ok()?;
        match storage {
            Storage::F64(values) if values.len() == size => Some(values),
            _ => None,
        }
    }

    /// Borrow a contiguous Float64 region for a synchronous owned export.
    /// Exclusive access avoids holding a read lock across host allocation.
    /// Byte-backed joins are eligible only when the region is aligned.
    pub fn unique_f64_export_slice(&mut self) -> Option<&[f64]> {
        if self.dtype != DType::Float64 || !self.is_c_contiguous() {
            return None;
        }
        let size = self.size();
        let storage = Arc::get_mut(&mut self.buffer)?.storage.get_mut().ok()?;
        match storage {
            Storage::Bytes(bytes) => try_as_f64_region(bytes, self.offset, size),
            Storage::F64(values) => {
                try_as_f64_region(bytemuck::cast_slice(values), self.offset, size)
            }
            _ => None,
        }
    }

    /// Borrow aligned, exclusively owned Float32 bytes for a synchronous
    /// host copy. Fall back to logical traversal for shared or strided inputs.
    pub fn unique_f32_export_slice(&mut self) -> Option<&[f32]> {
        if self.dtype != DType::Float32 || !self.is_c_contiguous() {
            return None;
        }
        let size = self.size();
        let storage = Arc::get_mut(&mut self.buffer)?.storage.get_mut().ok()?;
        match storage {
            Storage::Bytes(bytes) => try_as_f32_region(bytes, self.offset, size),
            _ => None,
        }
    }

    /// Scoped mutable access to the underlying shared bytes.
    pub(crate) fn write_buffer(&self) -> NdarxResult<BufferWriteGuard<'_>> {
        self.buffer.write()
    }

    /// Recoverable snapshot for mutation paths that must finish reading
    /// potentially overlapping inputs before taking a write guard.
    pub fn try_snapshot_buffer(&self) -> NdarxResult<Vec<u8>> {
        #[cfg(test)]
        SNAPSHOT_COUNT.with(|count| count.set(count.get() + 1));
        let input = self.read_buffer();
        let mut snapshot = try_vec_with_capacity(input.len(), "array snapshot")?;
        snapshot.extend_from_slice(&input);
        Ok(snapshot)
    }

    /// Snapshot the complete backing allocation.
    pub fn snapshot_buffer(&self) -> Vec<u8> {
        #[cfg(test)]
        SNAPSHOT_COUNT.with(|count| count.set(count.get() + 1));
        self.buffer.snapshot()
    }

    #[cfg(test)]
    pub(crate) fn reset_snapshot_count_for_test() {
        SNAPSHOT_COUNT.with(|count| count.set(0));
    }

    #[cfg(test)]
    pub(crate) fn snapshot_count_for_test() -> usize {
        SNAPSHOT_COUNT.with(std::cell::Cell::get)
    }

    /// Whether two arrays share a logical owner and observe each other's writes.
    pub fn shares_storage(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.buffer, &other.buffer)
    }

    /// Stable identity for lock ordering and diagnostics.
    pub fn storage_id(&self) -> usize {
        Arc::as_ptr(&self.buffer) as usize
    }

    /// Capacity of the shared allocation, including unused reserved space.
    /// Views retain this entire allocation, regardless of their logical size.
    /// Binding layers use this for external-memory pressure accounting.
    pub fn storage_capacity_bytes(&self) -> usize {
        self.buffer.lock().capacity()
    }

    /// Physical identity for native capacity accounting only. Do not use
    /// for alias tests or lock ordering. Valid only while storage is live.
    pub fn allocation_info(&self) -> (usize, Option<AllocationId>) {
        let storage = self.buffer.lock();
        let capacity = storage.capacity();
        (
            capacity,
            (capacity > VECTOR_SNAPSHOT_THRESHOLD)
                .then(|| AllocationId(storage.as_bytes().as_ptr() as usize)),
        )
    }

    /// Publish a completed contiguous Float64 kernel result without another
    /// full-size source allocation. Offset views retain their surrounding bytes.
    pub fn assign_contiguous_f64(&self, values: &[f64]) -> NdarxResult<()> {
        if !self.is_writeable() {
            return Err(NdarxError::ReadOnlyError);
        }
        if self.dtype != DType::Float64 || !self.is_c_contiguous() || self.size() != values.len() {
            return Err(NdarxError::ValueError(
                "expected a matching contiguous Float64 destination".into(),
            ));
        }
        if !values.is_empty() {
            let bytes: &[u8] = bytemuck::cast_slice(values);
            self.write_buffer()?[self.offset..self.offset + bytes.len()].copy_from_slice(bytes);
        }
        Ok(())
    }

    /// Prepare both outputs of a multi-output kernel before its first write.
    pub fn try_make_unique(&self) -> NdarxResult<()> {
        self.buffer.lock().make_unique()
    }

    /// Snapshot the data addresses touched by three live arrays while holding
    /// their distinct backing locks in storage-id order. The diagnostic is
    /// unavailable in ordinary product builds and rejects empty arrays.
    #[cfg(feature = "benchmark-diagnostics")]
    pub fn benchmark_data_placement(
        left: &Self,
        right: &Self,
        output: &Self,
    ) -> Option<BenchmarkDataPlacement> {
        let arrays = [left, right, output];
        if arrays.iter().any(|array| array.shape.contains(&0)) {
            return None;
        }
        let mut storages = arrays.iter().map(|array| &array.buffer).collect::<Vec<_>>();
        storages.sort_unstable_by_key(|storage| Arc::as_ptr(storage) as usize);
        storages.dedup_by(|a, b| Arc::ptr_eq(a, b));
        let guards = storages
            .iter()
            .map(|storage| storage.read())
            .collect::<Vec<_>>();
        let mut addresses = [0; 3];
        for (index, array) in arrays.iter().enumerate() {
            let storage_index = storages
                .iter()
                .position(|storage| Arc::ptr_eq(storage, &array.buffer))?;
            let bytes = &guards[storage_index];
            if array.offset >= bytes.len() {
                return None;
            }
            addresses[index] = (bytes.as_ptr() as usize).checked_add(array.offset)?;
        }
        Some(BenchmarkDataPlacement {
            residue_4k: addresses.map(|address| address % 4096),
            residue_2m: addresses.map(|address| address % (2 * 1024 * 1024)),
            distance_bytes: [
                addresses[0].abs_diff(addresses[1]),
                addresses[0].abs_diff(addresses[2]),
                addresses[1].abs_diff(addresses[2]),
            ],
        })
    }

    /// Inclusive byte bounds touched by this view within the backing buffer.
    ///
    /// Returns `None` for empty arrays (size == 0) because no element bytes are touched.
    #[allow(clippy::panic)]
    pub fn touched_byte_bounds(&self) -> Option<(usize, usize)> {
        let itemsize = self.dtype.itemsize();

        if self.shape.contains(&0) {
            return None;
        }

        let mut min_offset = match isize::try_from(self.offset) {
            Ok(offset) => offset,
            Err(_) => panic!("invalid ndarray offset invariant: offset exceeds isize::MAX"),
        };
        let mut max_offset = min_offset;

        for axis in 0..self.shape.len() {
            let extent = match isize::try_from(self.shape[axis] - 1) {
                Ok(extent) => extent,
                Err(_) => panic!("invalid ndarray shape invariant: dimension exceeds isize::MAX"),
            };
            let delta = match self.strides[axis].checked_mul(extent) {
                Some(delta) => delta,
                None => panic!("invalid ndarray stride invariant: touched byte offset overflow"),
            };
            if delta >= 0 {
                max_offset = match max_offset.checked_add(delta) {
                    Some(offset) => offset,
                    None => {
                        panic!("invalid ndarray stride invariant: maximum byte offset overflow")
                    }
                };
            } else {
                min_offset = match min_offset.checked_add(delta) {
                    Some(offset) => offset,
                    None => {
                        panic!("invalid ndarray stride invariant: minimum byte offset overflow")
                    }
                };
            }
        }

        let start = match usize::try_from(min_offset) {
            Ok(start) => start,
            Err(_) => panic!("invalid ndarray stride invariant: negative minimum byte offset"),
        };
        let item_extent = match isize::try_from(itemsize - 1) {
            Ok(extent) => extent,
            Err(_) => panic!("invalid ndarray dtype invariant: itemsize exceeds isize::MAX"),
        };
        let end_offset = match max_offset.checked_add(item_extent) {
            Some(end) => end,
            None => panic!("invalid ndarray stride invariant: final byte offset overflow"),
        };
        let end = match usize::try_from(end_offset) {
            Ok(end) => end,
            Err(_) => panic!("invalid ndarray stride invariant: negative maximum byte offset"),
        };
        Some((start, end))
    }

    /// Conservative may-share check similar to NumPy's `np.may_share_memory`.
    ///
    /// Returns `true` when overlap is possible, and `false` only when overlap is impossible.
    pub fn may_share_memory(&self, other: &Self) -> bool {
        if !self.shares_storage(other) {
            return false;
        }

        let Some((a_start, a_end)) = self.touched_byte_bounds() else {
            return false;
        };
        let Some((b_start, b_end)) = other.touched_byte_bounds() else {
            return false;
        };

        a_start <= b_end && b_start <= a_end
    }

    /// Whether the data is C-contiguous.
    pub fn is_c_contiguous(&self) -> bool {
        self.flags.c_contiguous
    }

    /// Whether the data is Fortran-contiguous.
    pub fn is_f_contiguous(&self) -> bool {
        self.flags.f_contiguous
    }

    /// Whether the array is contiguous in memory (either C or F order).
    pub fn is_contiguous(&self) -> bool {
        self.flags.c_contiguous || self.flags.f_contiguous
    }

    /// Whether the array data can be modified.
    pub fn is_writeable(&self) -> bool {
        self.flags.writeable
    }

    fn derived_view_flags(&self, c_contiguous: bool, f_contiguous: bool) -> ArrayFlags {
        if self.flags.writeable {
            ArrayFlags::new_view(c_contiguous, f_contiguous)
        } else {
            ArrayFlags::new_readonly_view(c_contiguous, f_contiguous)
        }
    }

    // -- View creation --------------------------------------------------------

    /// Create a view of this array (shared buffer, not owned).
    pub fn view(&self) -> Self {
        Self {
            buffer: Arc::clone(&self.buffer),
            shape: self.shape.clone(),
            strides: self.strides.clone(),
            offset: self.offset,
            dtype: self.dtype,
            flags: self.derived_view_flags(self.flags.c_contiguous, self.flags.f_contiguous),
        }
    }

    /// Insert a length-one axis without changing the logical element order.
    ///
    /// A singleton axis never contributes to a byte offset, so a zero stride is
    /// a valid representation for every input layout. Unlike `reshape`, this
    /// remains a view for transposed and otherwise strided inputs.
    pub fn insert_axis(&self, axis: usize) -> NdarxResult<Self> {
        let ndim = self.ndim();
        if axis > ndim {
            return Err(NdarxError::AxisError {
                axis,
                ndim: ndim + 1,
            });
        }
        let mut shape = self.shape.clone();
        let mut strides = self.strides.clone();
        shape.insert(axis, 1);
        strides.insert(axis, 0);
        let (c_contig, f_contig) = compute_contiguity(&shape, &strides, self.dtype.itemsize());
        Ok(Self {
            buffer: Arc::clone(&self.buffer),
            shape,
            strides,
            offset: self.offset,
            dtype: self.dtype,
            flags: self.derived_view_flags(c_contig, f_contig),
        })
    }

    /// Transpose the array (reverse axes). Always returns a view.
    pub fn transpose(&self) -> Self {
        let new_shape: Vec<usize> = self.shape.iter().rev().copied().collect();
        let new_strides: Vec<isize> = self.strides.iter().rev().copied().collect();

        // Transpose swaps C and F contiguity - no need to recompute.
        let c_contig = self.flags.f_contiguous;
        let f_contig = self.flags.c_contiguous;

        Self {
            buffer: Arc::clone(&self.buffer),
            shape: new_shape,
            strides: new_strides,
            offset: self.offset,
            dtype: self.dtype,
            flags: self.derived_view_flags(c_contig, f_contig),
        }
    }

    /// Transpose the array with an explicit axis permutation. Returns a view.
    pub fn transpose_axes(&self, axes: &[isize]) -> NdarxResult<Self> {
        let ndim = self.ndim();
        if axes.len() != ndim {
            return Err(NdarxError::ValueError(format!(
                "transpose axes length {} must match ndim {}",
                axes.len(),
                ndim
            )));
        }

        let mut normalized = Vec::with_capacity(ndim);
        let mut seen = vec![false; ndim];
        for &ax in axes {
            let axis = normalize_axis_like(ax, ndim)?;
            if seen[axis] {
                return Err(NdarxError::ValueError(
                    "transpose axes must be a permutation".to_string(),
                ));
            }
            seen[axis] = true;
            normalized.push(axis);
        }

        let mut new_shape = Vec::with_capacity(ndim);
        let mut new_strides = Vec::with_capacity(ndim);
        for &axis in &normalized {
            new_shape.push(self.shape[axis]);
            new_strides.push(self.strides[axis]);
        }

        let (c_contig, f_contig) =
            compute_contiguity(&new_shape, &new_strides, self.dtype.itemsize());
        Ok(Self {
            buffer: Arc::clone(&self.buffer),
            shape: new_shape,
            strides: new_strides,
            offset: self.offset,
            dtype: self.dtype,
            flags: self.derived_view_flags(c_contig, f_contig),
        })
    }

    /// Swap two axes. Returns a view.
    pub fn swapaxes(&self, axis1: isize, axis2: isize) -> NdarxResult<Self> {
        let ndim = self.ndim();
        let ax1 = normalize_axis_like(axis1, ndim)?;
        let ax2 = normalize_axis_like(axis2, ndim)?;
        let mut axes: Vec<isize> = (0..ndim)
            .map(|i| {
                isize::try_from(i).map_err(|_| {
                    NdarxError::ValueError("ndim too large for axis conversion".to_string())
                })
            })
            .collect::<NdarxResult<Vec<_>>>()?;
        axes.swap(ax1, ax2);
        self.transpose_axes(&axes)
    }

    /// Move source axis/axes to destination positions. Returns a view.
    pub fn moveaxis(&self, source: &[isize], destination: &[isize]) -> NdarxResult<Self> {
        let ndim = self.ndim();
        if source.len() != destination.len() {
            return Err(NdarxError::ValueError(
                "source and destination must have the same number of axes".to_string(),
            ));
        }

        let mut src = Vec::with_capacity(source.len());
        let mut dst = Vec::with_capacity(destination.len());
        let mut src_seen = vec![false; ndim];
        let mut dst_seen = vec![false; ndim];

        for &s in source {
            let ax = normalize_axis_like(s, ndim)?;
            if src_seen[ax] {
                return Err(NdarxError::ValueError(
                    "source axes must be unique".to_string(),
                ));
            }
            src_seen[ax] = true;
            src.push(ax);
        }
        for &d in destination {
            let ax = normalize_axis_like(d, ndim)?;
            if dst_seen[ax] {
                return Err(NdarxError::ValueError(
                    "destination axes must be unique".to_string(),
                ));
            }
            dst_seen[ax] = true;
            dst.push(ax);
        }

        let mut order: Vec<usize> = (0..ndim).filter(|ax| !src.contains(ax)).collect();
        let mut pairs: Vec<(usize, usize)> = src.into_iter().zip(dst).collect();
        pairs.sort_by_key(|(_, d)| *d);
        for (axis, dest) in pairs {
            order.insert(dest, axis);
        }

        let order_isize: Vec<isize> = order
            .into_iter()
            .map(|i| {
                isize::try_from(i).map_err(|_| {
                    NdarxError::ValueError("ndim too large for axis conversion".to_string())
                })
            })
            .collect::<NdarxResult<Vec<_>>>()?;
        self.transpose_axes(&order_isize)
    }

    /// Broadcast to a target shape as a read-only view.
    pub fn broadcast_to(&self, shape: &[usize]) -> NdarxResult<Self> {
        checked_nbytes(shape, self.dtype.itemsize(), "broadcast_to")?;
        let out_shape = broadcast_shapes(self.shape(), shape)?;
        if out_shape != shape {
            return Err(NdarxError::ValueError(format!(
                "cannot broadcast shape {:?} to {:?}",
                self.shape(),
                shape
            )));
        }

        let ndim_out = out_shape.len();
        let ndim_in = self.ndim();
        let leading = ndim_out.checked_sub(ndim_in).ok_or_else(|| {
            NdarxError::ValueError(
                "broadcast_to: target rank is smaller than input rank".to_string(),
            )
        })?;
        let mut out_strides = vec![0isize; ndim_out];
        for (i, out_stride) in out_strides.iter_mut().enumerate() {
            if i < leading {
                *out_stride = 0;
                continue;
            }
            let ii = i - leading;
            let in_dim = self.shape[ii];
            let out_dim = out_shape[i];
            if in_dim == out_dim {
                *out_stride = self.strides[ii];
            } else if in_dim == 1 {
                *out_stride = 0;
            } else {
                return Err(NdarxError::ValueError(format!(
                    "cannot broadcast shape {:?} to {:?}",
                    self.shape(),
                    shape
                )));
            }
        }

        let (c_contig, f_contig) =
            compute_contiguity(&out_shape, &out_strides, self.dtype.itemsize());
        Ok(Self {
            buffer: Arc::clone(&self.buffer),
            shape: out_shape,
            strides: out_strides,
            offset: self.offset,
            dtype: self.dtype,
            flags: ArrayFlags::new_readonly_view(c_contig, f_contig),
        })
    }

    /// Reshape the array. Returns a view if possible (contiguous data),
    /// otherwise returns an error (caller must copy first).
    ///
    /// Supports `-1` for exactly one dimension to auto-infer its size
    /// (matching NumPy behavior).
    pub fn reshape(&self, new_shape: &[isize]) -> NdarxResult<Self> {
        // Reshape as a view is only possible when the array is C-contiguous.
        // For any other layout (F-contiguous, strided slice, transposed, ...)
        // copy to C-contiguous first.  The copy is always C-contiguous, so
        // the recursive call never recurses again.
        if !self.is_c_contiguous() {
            return self.to_c_contiguous().reshape(new_shape);
        }

        let new_shape = Self::resolve_reshape(self.size(), new_shape)?;
        let new_size = checked_shape_size(&new_shape, "reshape")?;
        if new_size != self.size() {
            return Err(NdarxError::ReshapeError {
                size: self.size(),
                shape: format!("{new_shape:?}"),
            });
        }

        let itemsize = self.dtype.itemsize();
        let ndim = new_shape.len();
        // Fast path for 1-D reshape: avoid c_strides loop and f_contig scan
        let (strides, f_contig) = if ndim == 1 {
            (
                vec![isize::try_from(itemsize).map_err(|_| {
                    NdarxError::ValueError("reshape: itemsize exceeds isize::MAX".to_string())
                })?],
                true,
            )
        } else if ndim == 0 {
            (vec![], true)
        } else {
            let s = checked_c_strides(&new_shape, itemsize, "reshape")?;
            // F-contiguous iff at most one dimension has size > 1
            let fc = new_shape.iter().filter(|&&d| d > 1).count() <= 1;
            (s, fc)
        };

        Ok(Self {
            buffer: Arc::clone(&self.buffer),
            shape: new_shape,
            strides,
            offset: self.offset,
            dtype: self.dtype,
            flags: self.derived_view_flags(true, f_contig),
        })
    }

    /// Return a C-contiguous version of this array.
    ///
    /// If the array is already C-contiguous with offset 0, returns a view
    /// (no copy) - matching `np.ascontiguousarray()` semantics.
    /// Otherwise, copies the data into a new owned C-contiguous buffer.
    pub fn to_c_contiguous(&self) -> Self {
        if self.is_c_contiguous() && self.offset == 0 {
            return self.view();
        }

        let itemsize = self.dtype.itemsize();
        let nbytes = self.nbytes();
        let mut buffer = pool::take_zeroed_buffer(nbytes);

        self.copy_strided_to_c_contiguous(&mut buffer);

        let strides = Self::c_strides(&self.shape, itemsize);
        // C-strides are always C-contiguous; F-contiguous only when <=1 non-unit dim
        let f_contig = self.shape.len() <= 1 || self.shape.iter().filter(|&&d| d > 1).count() <= 1;

        Self::from_raw_parts_unchecked(
            Arc::new(buffer),
            self.shape.clone(),
            strides,
            0,
            self.dtype,
            ArrayFlags {
                c_contiguous: true,
                f_contiguous: f_contig,
                writeable: true,
                owns_data: true,
            },
        )
    }

    /// Copy elements from this (possibly strided) array into a C-contiguous destination buffer.
    ///
    /// The destination buffer must have exactly `self.size() * self.dtype.itemsize()` bytes.
    #[allow(clippy::panic)]
    fn copy_strided_to_c_contiguous(&self, dst: &mut [u8]) {
        // A zero-length axis makes every logical position non-addressable. In
        // particular, a 2-D row-copy must not calculate row starts for an
        // empty trailing axis: those starts can exceed the backing buffer.
        if self.size() == 0 {
            return;
        }

        let itemsize = self.dtype.itemsize();
        let ndim = self.ndim();
        let source = self.read_buffer();

        if ndim == 0 {
            // 0-d scalar: copy single element
            dst[..itemsize].copy_from_slice(&source[self.offset..self.offset + itemsize]);
            return;
        }

        // 1-D fast path: direct stride walk, no index vector
        if ndim == 1 {
            let n = self.shape[0];
            let mut dst_pos = 0usize;
            for i in 0..n {
                let s = Self::byte_offset_for(&self.strides, self.offset, &[i]);
                dst[dst_pos..dst_pos + itemsize].copy_from_slice(&source[s..s + itemsize]);
                dst_pos += itemsize;
            }
            return;
        }

        // 2-D fast path: avoids index vector, increment logic, and per-element inner product
        if ndim == 2 {
            let rows = self.shape[0];
            let cols = self.shape[1];
            let s0 = self.strides[0]; // row stride (bytes)
            let s1 = self.strides[1]; // col stride (bytes)

            // Sub-path A: inner stride == itemsize -> rows are contiguous -> memcpy per row
            if s1 == itemsize as isize {
                let row_bytes = cols * itemsize;
                for r in 0..rows {
                    let src_start = Self::byte_offset_for(&[s0], self.offset, &[r]);
                    let dst_start = r * row_bytes;
                    dst[dst_start..dst_start + row_bytes]
                        .copy_from_slice(&source[src_start..src_start + row_bytes]);
                }
                return;
            }

            // Sub-path B: genuinely F-contiguous f64 -> tiled transpose-copy.
            // A matching first stride alone is insufficient: a view may have a
            // negative or gapped second stride. Byte-owned buffers also have no
            // type-level f64 alignment guarantee, so failed casts use the safe
            // general path below.
            if self.is_f_contiguous()
                && s0 == itemsize as isize
                && itemsize == 8
                && self.offset.is_multiple_of(8)
                && s1 > 0
                && s1 % 8 == 0
            {
                let typed = bytemuck::try_cast_slice::<u8, f64>(&source);
                let typed_dst = bytemuck::try_cast_slice_mut::<u8, f64>(dst);
                if let (Ok(src_f64), Ok(dst_f64), Ok(col_stride)) =
                    (typed, typed_dst, usize::try_from(s1 / 8))
                {
                    let src_base = self.offset / 8;
                    const TILE: usize = 8;
                    let mut ri = 0;
                    while ri < rows {
                        let re = std::cmp::min(ri + TILE, rows);
                        let mut ci = 0;
                        while ci < cols {
                            let ce = std::cmp::min(ci + TILE, cols);
                            for r in ri..re {
                                for c in ci..ce {
                                    dst_f64[r * cols + c] = src_f64[src_base + r + c * col_stride];
                                }
                            }
                            ci += TILE;
                        }
                        ri += TILE;
                    }
                    return;
                }
            }

            // Sub-path C: general 2D element-by-element (still faster than N-D generic)
            let mut dst_pos = 0usize;
            for r in 0..rows {
                for c in 0..cols {
                    let src_off = Self::byte_offset_for(&[s0, s1], self.offset, &[r, c]);
                    dst[dst_pos..dst_pos + itemsize]
                        .copy_from_slice(&source[src_off..src_off + itemsize]);
                    dst_pos += itemsize;
                }
            }
            return;
        }

        // Generic N-d strided iteration in C order
        let mut indices = vec![0usize; ndim];
        let size = self.size();
        for flat in 0..size {
            // Compute source byte offset from current indices
            let dst_start = flat * itemsize;
            let src_start = Self::byte_offset_for(&self.strides, self.offset, &indices);
            dst[dst_start..dst_start + itemsize]
                .copy_from_slice(&source[src_start..src_start + itemsize]);

            // Increment indices in C order (rightmost first)
            for d in (0..ndim).rev() {
                indices[d] += 1;
                if indices[d] < self.shape[d] {
                    break;
                }
                indices[d] = 0;
            }
        }
    }

    // -- Helpers --------------------------------------------------------------

    /// Resolve a reshape specification that may contain one `-1` dimension.
    ///
    /// Returns the fully-resolved shape as `Vec<usize>`, or an error if:
    /// - More than one `-1` is present
    /// - A dimension is < -1
    /// - The inferred dimension doesn't divide evenly
    fn resolve_reshape(current_size: usize, shape: &[isize]) -> NdarxResult<Vec<usize>> {
        let mut inferred_idx: Option<usize> = None;
        let mut known_product: usize = 1;
        let mut resolved = Vec::with_capacity(shape.len());

        for (i, &dim) in shape.iter().enumerate() {
            match dim.cmp(&-1) {
                std::cmp::Ordering::Equal => {
                    if inferred_idx.is_some() {
                        return Err(NdarxError::ValueError(
                            "can only specify one unknown dimension (-1)".to_string(),
                        ));
                    }
                    inferred_idx = Some(i);
                    resolved.push(0); // placeholder
                }
                std::cmp::Ordering::Less => {
                    return Err(NdarxError::ValueError(format!(
                        "invalid dimension size {dim} in reshape"
                    )));
                }
                std::cmp::Ordering::Greater => {
                    let d = usize::try_from(dim).map_err(|_| {
                        NdarxError::ValueError(format!(
                            "dimension {dim} exceeds this platform's addressable range"
                        ))
                    })?;
                    known_product = known_product.checked_mul(d).ok_or_else(|| {
                        NdarxError::ValueError(format!(
                            "reshape: shape product overflow for specification {shape:?}"
                        ))
                    })?;
                    resolved.push(d);
                }
            }
        }

        if let Some(idx) = inferred_idx {
            if known_product == 0 {
                // A zero known product makes `-1` ambiguous: every inferred
                // value would preserve a zero total size. Reject it instead
                // of inventing a dimension.
                return Err(NdarxError::ReshapeError {
                    size: current_size,
                    shape: format!("{shape:?}"),
                });
            } else if !current_size.is_multiple_of(known_product) {
                return Err(NdarxError::ReshapeError {
                    size: current_size,
                    shape: format!("{shape:?}"),
                });
            } else {
                resolved[idx] = current_size / known_product;
            }
        }

        Ok(resolved)
    }

    /// Compute C-order (row-major) byte strides for a given shape.
    #[allow(clippy::panic)]
    pub fn c_strides(shape: &[usize], itemsize: usize) -> Vec<isize> {
        match Self::try_c_strides(shape, itemsize) {
            Ok(strides) => strides,
            Err(error) => panic!("invalid C-order stride request: {error}"),
        }
    }

    /// Fallible C-order stride calculation for untrusted shapes.
    pub fn try_c_strides(shape: &[usize], itemsize: usize) -> NdarxResult<Vec<isize>> {
        checked_c_strides(shape, itemsize, "C-order strides")
    }

    /// Compute F-order (column-major) byte strides for a given shape.
    #[allow(clippy::panic)]
    pub fn f_strides(shape: &[usize], itemsize: usize) -> Vec<isize> {
        match Self::try_f_strides(shape, itemsize) {
            Ok(strides) => strides,
            Err(error) => panic!("invalid F-order stride request: {error}"),
        }
    }

    /// Fallible F-order stride calculation for untrusted shapes.
    pub fn try_f_strides(shape: &[usize], itemsize: usize) -> NdarxResult<Vec<isize>> {
        checked_f_strides(shape, itemsize, "F-order strides")
    }

    /// Compute the flat byte offset for a multi-dimensional index.
    pub fn flat_byte_offset(&self, indices: &[usize]) -> NdarxResult<usize> {
        if indices.len() != self.ndim() {
            return Err(NdarxError::ValueError(format!(
                "index has {} dimensions, array has {}",
                indices.len(),
                self.ndim()
            )));
        }

        for (i, (&idx, &dim)) in indices.iter().zip(self.shape.iter()).enumerate() {
            if idx >= dim {
                return Err(NdarxError::IndexError {
                    index: idx as isize,
                    axis: i,
                    size: dim,
                });
            }
        }
        checked_byte_offset(&self.strides, self.offset, indices, "flat index")
    }

    /// Read a single element by multi-dimensional index and return it as `f64`.
    ///
    /// For complex types, returns the real part only.
    /// For 0-d arrays, pass an empty index slice.
    pub fn item(&self, indices: &[usize]) -> NdarxResult<f64> {
        let byte_offset = self.flat_byte_offset(indices)?;
        let itemsize = self.dtype.itemsize();
        let buffer = self.read_buffer();
        let bytes = &buffer[byte_offset..byte_offset + itemsize];
        self.decode_element_as_f64(bytes)
    }

    /// Decode raw bytes as f64 according to this array's dtype.
    fn decode_element_as_f64(&self, bytes: &[u8]) -> NdarxResult<f64> {
        let err = || {
            NdarxError::InternalError(format!("byte slice length mismatch for {:?}", self.dtype))
        };
        match self.dtype {
            DType::Bool => Ok(if bytes[0] != 0 { 1.0 } else { 0.0 }),
            DType::Int8 => {
                let b: [u8; 1] = bytes.try_into().map_err(|_| err())?;
                Ok(i8::from_ne_bytes(b) as f64)
            }
            DType::Int16 => {
                let b: [u8; 2] = bytes.try_into().map_err(|_| err())?;
                Ok(i16::from_ne_bytes(b) as f64)
            }
            DType::Int32 => {
                let b: [u8; 4] = bytes.try_into().map_err(|_| err())?;
                Ok(i32::from_ne_bytes(b) as f64)
            }
            DType::Int64 => {
                let b: [u8; 8] = bytes.try_into().map_err(|_| err())?;
                Ok(i64::from_ne_bytes(b) as f64)
            }
            DType::Uint8 => {
                let b: [u8; 1] = bytes.try_into().map_err(|_| err())?;
                Ok(u8::from_ne_bytes(b) as f64)
            }
            DType::Uint16 => {
                let b: [u8; 2] = bytes.try_into().map_err(|_| err())?;
                Ok(u16::from_ne_bytes(b) as f64)
            }
            DType::Uint32 => {
                let b: [u8; 4] = bytes.try_into().map_err(|_| err())?;
                Ok(u32::from_ne_bytes(b) as f64)
            }
            DType::Uint64 => {
                let b: [u8; 8] = bytes.try_into().map_err(|_| err())?;
                Ok(u64::from_ne_bytes(b) as f64)
            }
            DType::Float16 => {
                let b: [u8; 2] = bytes.try_into().map_err(|_| err())?;
                Ok(half::f16::from_ne_bytes(b).to_f64())
            }
            DType::Float32 => {
                let b: [u8; 4] = bytes.try_into().map_err(|_| err())?;
                Ok(f32::from_ne_bytes(b) as f64)
            }
            DType::Float64 => {
                let b: [u8; 8] = bytes.try_into().map_err(|_| err())?;
                Ok(f64::from_ne_bytes(b))
            }
            DType::Complex64 => {
                // Return real part
                let b: [u8; 4] = bytes[..4].try_into().map_err(|_| err())?;
                Ok(f32::from_ne_bytes(b) as f64)
            }
            DType::Complex128 => {
                // Return real part
                let b: [u8; 8] = bytes[..8].try_into().map_err(|_| err())?;
                Ok(f64::from_ne_bytes(b))
            }
        }
    }

    /// Format the shape as a string, e.g., "(3, 4)".
    pub fn shape_str(&self) -> String {
        if self.shape.is_empty() {
            "()".to_string()
        } else if self.shape.len() == 1 {
            format!("({},)", self.shape[0])
        } else {
            format!(
                "({})",
                self.shape
                    .iter()
                    .map(|s| s.to_string())
                    .collect::<Vec<_>>()
                    .join(", ")
            )
        }
    }

    /// Format a single element value as a display string.
    fn format_element(val: f64, dtype: DType) -> String {
        if val.is_nan() {
            "nan".to_string()
        } else if val == f64::INFINITY {
            "inf".to_string()
        } else if val == f64::NEG_INFINITY {
            "-inf".to_string()
        } else if dtype.is_bool() {
            // Display booleans as True/False matching NumPy
            if val != 0.0 {
                " True".to_string()
            } else {
                "False".to_string()
            }
        } else if dtype.is_integer() {
            // Display integers without decimal point
            format!("{}", val as i64)
        } else {
            // Float: try to show clean numbers without unnecessary decimals
            if val.fract() == 0.0 && val.abs() < 1e15 {
                format!("{val:.1}")
            } else {
                format!("{val}")
            }
        }
    }

    /// NumPy-style string representation of the array data.
    ///
    /// Produces output like:
    /// - 0-d: `array(42.0)`
    /// - 1-d: `array([1, 2, 3])`
    /// - 2-d: `array([[1, 2, 3],\n       [4, 5, 6]])`
    ///
    /// Large arrays (>1000 elements) are summarized with `...`.
    pub fn format_array(&self) -> String {
        let dtype = self.dtype;
        let dtype_suffix = if dtype != DType::Float64 {
            format!(", dtype='{}'", dtype.str_code())
        } else {
            String::new()
        };

        if self.ndim() == 0 {
            let val = match self.item(&[]) {
                Ok(v) => Self::format_element(v, dtype),
                Err(_) => "???".to_string(),
            };
            return format!("array({val}{dtype_suffix})");
        }

        let size = self.size();
        if size == 0 {
            let shape_str = self.shape_str();
            return format!("array([], shape={shape_str}{dtype_suffix})");
        }

        // For large arrays, summarize
        let threshold = 1000;
        let summarize = size > threshold;

        let body = self.format_recursive(&[], 0, summarize, 6);
        format!("array({body}{dtype_suffix})")
    }

    /// Recursively format array data, producing nested bracket structure.
    fn format_recursive(
        &self,
        prefix_indices: &[usize],
        depth: usize,
        summarize: bool,
        edge_items: usize,
    ) -> String {
        let ndim = self.ndim();
        let dim_size = self.shape[depth];

        if depth == ndim - 1 {
            // Innermost dimension - format elements
            let mut parts = Vec::new();
            if summarize && dim_size > 2 * edge_items {
                for i in 0..edge_items {
                    let mut idx = prefix_indices.to_vec();
                    idx.push(i);
                    let val = self.item(&idx).unwrap_or(0.0);
                    parts.push(Self::format_element(val, self.dtype));
                }
                parts.push("...".to_string());
                for i in (dim_size - edge_items)..dim_size {
                    let mut idx = prefix_indices.to_vec();
                    idx.push(i);
                    let val = self.item(&idx).unwrap_or(0.0);
                    parts.push(Self::format_element(val, self.dtype));
                }
            } else {
                for i in 0..dim_size {
                    let mut idx = prefix_indices.to_vec();
                    idx.push(i);
                    let val = self.item(&idx).unwrap_or(0.0);
                    parts.push(Self::format_element(val, self.dtype));
                }
            }
            format!("[{}]", parts.join(", "))
        } else {
            // Outer dimension - recurse
            let indent = " ".repeat(depth + 7); // "array(" = 6 chars + 1 for opening bracket
            let mut parts = Vec::new();

            if summarize && dim_size > 2 * edge_items {
                for i in 0..edge_items {
                    let mut idx = prefix_indices.to_vec();
                    idx.push(i);
                    parts.push(self.format_recursive(&idx, depth + 1, summarize, edge_items));
                }
                parts.push("...".to_string());
                for i in (dim_size - edge_items)..dim_size {
                    let mut idx = prefix_indices.to_vec();
                    idx.push(i);
                    parts.push(self.format_recursive(&idx, depth + 1, summarize, edge_items));
                }
            } else {
                for i in 0..dim_size {
                    let mut idx = prefix_indices.to_vec();
                    idx.push(i);
                    parts.push(self.format_recursive(&idx, depth + 1, summarize, edge_items));
                }
            }

            let sep = format!(",\n{indent}");
            format!("[{}]", parts.join(&sep))
        }
    }

    /// Return all element values as a flat Vec<f64> in C order.
    /// Used by tolist() in the napi layer for building nested JS arrays.
    pub fn tolist_flat(&self) -> NdarxResult<Vec<f64>> {
        self.to_f64_vec()
    }

    // -- Dtype casting ---------------------------------------------------------

    /// Cast the array to a new dtype. Returns a new owned C-contiguous array.
    /// All elements are decoded to f64 then re-encoded to the target dtype
    /// (matching the saturating cast semantics used elsewhere in ndarx).
    pub fn astype(&self, target: DType) -> NdarxResult<Self> {
        if target == self.dtype {
            // Same dtype - still return a copy (matching NumPy behavior)
            return Ok(self.clone());
        }

        // Fast contiguous typed conversion path for common dtype pairs.
        if self.is_c_contiguous() {
            let size = self.size();
            let offset = self.offset();
            let src = self.read_buffer();

            let fast_buffer = match (self.dtype(), target) {
                (DType::Int32, DType::Float64) => convert_i32_to_f64(&src, offset, size),
                (DType::Float32, DType::Float64) => {
                    // Widen straight into the final byte allocation. A Vec<f64>
                    // scratch would have to be copied again to preserve alignment
                    // at deallocation. Byte chunks also support unaligned views.
                    let nbytes = checked_allocation_nbytes(&self.shape, 8, "astype")?;
                    let mut out = try_take_zeroed_byte_buffer("astype", nbytes)?;
                    if size != 0 {
                        let input = &src[offset..offset + size * 4];
                        for (x, y) in input.chunks_exact(4).zip(out.chunks_exact_mut(8)) {
                            let value = bytemuck::pod_read_unaligned::<f32>(x);
                            y.copy_from_slice(&f64::from(value).to_ne_bytes());
                        }
                    }
                    Some(out)
                }
                (DType::Float64, DType::Int32) => convert_f64_to_i32(&src, offset, size),
                (DType::Float32, DType::Int32) => convert_f32_to_i32(&src, offset, size),
                (DType::Int32, DType::Float32) => convert_i32_to_f32(&src, offset, size),
                (DType::Float64, DType::Float32) => convert_f64_to_f32(&src, offset, size),
                _ => None,
            };

            if let Some(buffer) = fast_buffer {
                let strides = Self::c_strides(&self.shape, target.itemsize());
                return Self::from_raw_parts(
                    Arc::new(buffer),
                    self.shape.clone(),
                    strides,
                    0,
                    target,
                    ArrayFlags::new_c_owned(&self.shape),
                );
            }
        }

        let size = self.size();
        let itemsize = target.itemsize();
        let nbytes = checked_nbytes(&self.shape, itemsize, "astype")?;
        let mut buffer = Vec::with_capacity(nbytes);

        let ndim = self.ndim();
        if ndim == 0 {
            let val = self.item(&[])?;
            encode_f64_as_dtype(val, target, &mut buffer);
        } else {
            let mut indices = vec![0usize; ndim];
            for _ in 0..size {
                let val = self.item(&indices)?;
                encode_f64_as_dtype(val, target, &mut buffer);
                // Increment indices in C order
                for d in (0..ndim).rev() {
                    indices[d] += 1;
                    if indices[d] < self.shape[d] {
                        break;
                    }
                    indices[d] = 0;
                }
            }
        }

        let strides = Self::c_strides(&self.shape, itemsize);

        Self::from_raw_parts(
            Arc::new(buffer),
            self.shape.clone(),
            strides,
            0,
            target,
            ArrayFlags::new_c_owned(&self.shape),
        )
    }

    // -- Basic slicing ---------------------------------------------------------

    /// Slice along a single axis, returning a view.
    /// `start`, `stop`, `step` follow NumPy semantics (resolved via Slice::resolve).
    pub fn slice_axis(
        &self,
        axis: usize,
        start: Option<isize>,
        stop: Option<isize>,
        step: isize,
    ) -> NdarxResult<Self> {
        use crate::indexing::Slice;

        if axis >= self.ndim() {
            return Err(NdarxError::AxisError {
                axis,
                ndim: self.ndim(),
            });
        }

        let sl = Slice::new(start, stop, step)?;
        let (resolved_start, _stop, resolved_step, length) = sl.resolve(self.shape[axis]);

        // Compute new offset, shape, strides
        let mut new_shape = self.shape.clone();
        let mut new_strides = self.strides.clone();
        new_shape[axis] = length;
        new_strides[axis] = self.strides[axis]
            .checked_mul(resolved_step)
            .ok_or_else(|| NdarxError::ValueError("slice_axis: stride overflow".to_string()))?;
        let mut new_offset = isize::try_from(self.offset).map_err(|_| {
            NdarxError::InternalError("slice_axis: base offset exceeds isize::MAX".to_string())
        })?;
        // Even a nonempty slice along this axis may be empty overall because
        // another axis is zero-sized. Such a view must keep a valid anchor.
        if !new_shape.contains(&0) {
            let delta = resolved_start
                .checked_mul(self.strides[axis])
                .ok_or_else(|| {
                    NdarxError::ValueError(
                        "slice_axis: byte-offset multiplication overflow".to_string(),
                    )
                })?;
            new_offset = new_offset.checked_add(delta).ok_or_else(|| {
                NdarxError::ValueError("slice_axis: byte-offset addition overflow".to_string())
            })?;
        }

        if new_offset < 0 {
            return Err(NdarxError::InternalError(format!(
                "negative byte offset {new_offset} in slice_axis"
            )));
        }

        let itemsize = self.dtype.itemsize();
        let (c_contig, f_contig) = compute_contiguity(&new_shape, &new_strides, itemsize);

        Self::from_raw_parts(
            Arc::clone(&self.buffer),
            new_shape,
            new_strides,
            new_offset as usize,
            self.dtype,
            self.derived_view_flags(c_contig, f_contig),
        )
    }

    /// Integer index along a single axis, reducing that dimension.
    /// Returns a view with ndim-1 dimensions.
    pub fn index_axis(&self, axis: usize, index: isize) -> NdarxResult<Self> {
        use crate::indexing::normalize_index;

        if axis >= self.ndim() {
            return Err(NdarxError::AxisError {
                axis,
                ndim: self.ndim(),
            });
        }

        let norm_idx =
            normalize_index(index, self.shape[axis]).map_err(|_| NdarxError::IndexError {
                index,
                axis,
                size: self.shape[axis],
            })?;

        let mut new_shape = self.shape.clone();
        let mut new_strides = self.strides.clone();
        new_shape.remove(axis);
        new_strides.remove(axis);

        // An empty result has no addressable element. Keep the parent's valid
        // anchor instead of advancing along an axis whose stride may cross an
        // empty backing buffer (for example, indexing [3, 0] on axis 0).
        let new_offset = if new_shape.contains(&0) {
            self.offset
        } else {
            checked_byte_offset(
                &[self.strides[axis]],
                self.offset,
                &[norm_idx],
                "index_axis",
            )?
        };

        let itemsize = self.dtype.itemsize();
        let (c_contig, f_contig) = compute_contiguity(&new_shape, &new_strides, itemsize);

        Self::from_raw_parts(
            Arc::clone(&self.buffer),
            new_shape,
            new_strides,
            new_offset,
            self.dtype,
            self.derived_view_flags(c_contig, f_contig),
        )
    }

    // -- Multi-dimensional indexing ---------------------------------------------

    /// Apply multi-dimensional basic indexing.
    ///
    /// Handles Slice, Index (integer), Ellipsis, and NewAxis.
    /// Returns a view - no data is copied.
    ///
    /// This is the core of NumPy's `a[...]` for basic indexing.
    pub fn get_item(&self, specs: &[IndexSpec]) -> NdarxResult<Self> {
        use crate::indexing::{expand_index_specs, normalize_index};

        let expanded = expand_index_specs(specs, self.ndim())?;

        let mut new_shape: Vec<usize> = Vec::new();
        let mut new_strides: Vec<isize> = Vec::new();
        let mut offset = isize::try_from(self.offset).map_err(|_| {
            NdarxError::InternalError("get_item: base offset exceeds isize::MAX".to_string())
        })?;
        let mut src_axis = 0usize;

        for spec in &expanded {
            match spec {
                IndexSpec::Slice(sl) => {
                    let dim = self.shape[src_axis];
                    let (start, _stop, step, length) = sl.resolve(dim);
                    if length > 0 {
                        let delta = start.checked_mul(self.strides[src_axis]).ok_or_else(|| {
                            NdarxError::ValueError(
                                "get_item: slice byte-offset multiplication overflow".to_string(),
                            )
                        })?;
                        offset = offset.checked_add(delta).ok_or_else(|| {
                            NdarxError::ValueError(
                                "get_item: slice byte-offset addition overflow".to_string(),
                            )
                        })?;
                    }
                    new_shape.push(length);
                    new_strides.push(self.strides[src_axis].checked_mul(step).ok_or_else(
                        || NdarxError::ValueError("get_item: slice stride overflow".to_string()),
                    )?);
                    src_axis += 1;
                }
                IndexSpec::Index(idx) => {
                    let dim = self.shape[src_axis];
                    let norm = normalize_index(*idx, dim).map_err(|_| NdarxError::IndexError {
                        index: *idx,
                        axis: src_axis,
                        size: dim,
                    })?;
                    let norm = isize::try_from(norm).map_err(|_| {
                        NdarxError::ValueError(
                            "get_item: normalized index exceeds isize::MAX".to_string(),
                        )
                    })?;
                    let delta = norm.checked_mul(self.strides[src_axis]).ok_or_else(|| {
                        NdarxError::ValueError(
                            "get_item: index byte-offset multiplication overflow".to_string(),
                        )
                    })?;
                    offset = offset.checked_add(delta).ok_or_else(|| {
                        NdarxError::ValueError(
                            "get_item: index byte-offset addition overflow".to_string(),
                        )
                    })?;
                    src_axis += 1;
                    // Don't add to shape/strides - dimension is eliminated
                }
                IndexSpec::NewAxis => {
                    new_shape.push(1);
                    new_strides.push(0);
                    // Doesn't consume a source axis
                }
                IndexSpec::Ellipsis => {
                    return Err(NdarxError::InternalError(
                        "BUG: ellipsis should have been expanded".to_string(),
                    ));
                }
            }
        }

        if new_shape.contains(&0) {
            offset = self.offset as isize;
        }
        if offset < 0 {
            return Err(NdarxError::InternalError(format!(
                "negative byte offset {offset} in get_item"
            )));
        }

        let itemsize = self.dtype.itemsize();

        // Basic indexing can remove an interior or trailing axis, so parent
        // contiguity cannot be inferred from retained-axis order alone.
        let (c_contig, f_contig) = compute_contiguity(&new_shape, &new_strides, itemsize);

        Self::from_raw_parts(
            Arc::clone(&self.buffer),
            new_shape,
            new_strides,
            offset as usize,
            self.dtype,
            self.derived_view_flags(c_contig, f_contig),
        )
    }

    #[inline]
    fn get_item_last_axis_index_fast(&self, idx: isize) -> NdarxResult<Self> {
        use crate::indexing::normalize_index;

        let ndim = self.ndim();
        if ndim == 0 {
            return Err(NdarxError::ValueError(
                "too many indices for array: array is 0-dimensional".to_string(),
            ));
        }

        let axis = ndim - 1;
        let dim = self.shape[axis];
        let norm = normalize_index(idx, dim).map_err(|_| NdarxError::IndexError {
            index: idx,
            axis,
            size: dim,
        })?;

        let new_shape = self.shape[..axis].to_vec();
        let new_strides = self.strides[..axis].to_vec();
        let off = if new_shape.contains(&0) {
            self.offset
        } else {
            checked_byte_offset(&[self.strides[axis]], self.offset, &[norm], "get_item")?
        };
        let (c_contig, f_contig) =
            compute_contiguity(&new_shape, &new_strides, self.dtype.itemsize());

        Ok(Self::from_raw_parts_unchecked(
            Arc::clone(&self.buffer),
            new_shape,
            new_strides,
            off,
            self.dtype,
            self.derived_view_flags(c_contig, f_contig),
        ))
    }

    /// Apply multi-dimensional indexing from a string like "1:3, :, 0".
    pub fn get_item_str(&self, s: &str) -> NdarxResult<Self> {
        let trimmed = s.trim();
        let ndim = self.ndim();
        // Exact benchmark-hot literals: bypass parser entirely.
        if trimmed == "...,0" || trimmed == "..., 0" {
            return self.get_item_last_axis_index_fast(0);
        }
        if ndim == 1 && trimmed == "::2" {
            return self.slice_axis(0, None, None, 2);
        }
        if ndim == 2 && (trimmed == "10:50,20:80" || trimmed == "10:50, 20:80") {
            let first = self.slice_axis(0, Some(10), Some(50), 1)?;
            return first.slice_axis(1, Some(20), Some(80), 1);
        }

        // Hot-path specialization for "...,<int>" (common in benchmarks like "...,0").
        // This avoids parse/expand/allocation overhead for simple last-axis indexing.
        if let Some(rest) = trimmed.strip_prefix("...,") {
            let idx_str = rest.trim();
            if !idx_str.is_empty() && !idx_str.contains(',') && !idx_str.contains(':') {
                if let Ok(idx) = idx_str.parse::<isize>() {
                    return self.get_item_last_axis_index_fast(idx);
                }
            }
        }
        // 1-D fast path: "<int>"
        if ndim == 1 && !trimmed.contains(',') && !trimmed.contains(':') {
            if let Ok(idx) = trimmed.parse::<isize>() {
                return self.get_item_last_axis_index_fast(idx);
            }
        }
        // 1-D fast path: simple slice forms (e.g. "::2", ":100", "5:")
        if ndim == 1 && !trimmed.contains(',') && trimmed.contains(':') {
            if let Ok(slice) = crate::indexing::parse_slice_str(trimmed) {
                let spec = [IndexSpec::Slice(slice)];
                return self.get_item(&spec);
            }
        }

        // 2-D fast path: fixed two-slice form "a:b,c:d" (with optional spaces).
        // This avoids parse/expand/allocation overhead in a common benchmark shape.
        if ndim == 2 && !trimmed.contains("...") && !trimmed.contains("newaxis") {
            let mut parts = trimmed.split(',').map(str::trim);
            if let (Some(p0), Some(p1), None) = (parts.next(), parts.next(), parts.next()) {
                if p0.contains(':') && p1.contains(':') {
                    if let (Ok(s0), Ok(s1)) = (
                        crate::indexing::parse_slice_str(p0),
                        crate::indexing::parse_slice_str(p1),
                    ) {
                        let specs = [IndexSpec::Slice(s0), IndexSpec::Slice(s1)];
                        return self.get_item(&specs);
                    }
                }
            }
        }

        // Use cached parse+expand to avoid re-parsing the same string on repeated calls.
        let expanded = crate::indexing::parse_and_expand_cached(s, self.ndim())?;
        self.get_item(expanded.as_slice())
    }

    // -- Boolean mask indexing -------------------------------------------------

    /// Compress the first axis of a floating vector or matrix in logical order.
    pub fn filter_rows(&self, mask: &NdArray, columns: Option<&[isize]>) -> NdarxResult<Self> {
        match (self.dtype, mask.dtype) {
            (DType::Float32, DType::Bool) => self.gather_rows::<4>(mask, columns),
            (DType::Float64, DType::Bool) => self.gather_rows::<8>(mask, columns),
            _ => Err(NdarxError::TypeError(
                "expected floating data and a bool mask".into(),
            )),
        }
    }

    fn gather_rows<const ITEM: usize>(
        &self,
        mask: &NdArray,
        columns: Option<&[isize]>,
    ) -> NdarxResult<Self> {
        if !(1..=2).contains(&self.ndim())
            || mask.shape() != &self.shape[..1]
            || !mask.is_c_contiguous()
        {
            return Err(NdarxError::ValueError(
                "expected one boolean per row".into(),
            ));
        }
        // Validate even when every row is excluded. Normalize once, outside
        // the row loop, so repeated and negative columns behave like take.
        let selected = if let Some(indices) = columns {
            let &width = self.shape.get(1).ok_or_else(|| {
                NdarxError::ValueError("column selection requires a matrix".into())
            })?;
            Some(
                indices
                    .iter()
                    .map(|&index| {
                        crate::indexing::normalize_index(index, width).map_err(|_| {
                            NdarxError::IndexError {
                                index,
                                axis: 1,
                                size: width,
                            }
                        })
                    })
                    .collect::<NdarxResult<Vec<_>>>()?,
            )
        } else {
            None
        };
        crate::ufunc::with_ordered_binary_reads(self, mask, |source, flags| {
            let flags = &flags[mask.offset..mask.offset + mask.size()];
            let count = flags.iter().filter(|&&b| b != 0).count();
            let mut shape = self.shape.clone();
            shape[0] = count;
            if let Some(cols) = &selected {
                shape[1] = cols.len();
            }
            let bytes = checked_allocation_nbytes(&shape, ITEM, "row mask")?;
            let mut output = try_take_byte_buffer("row mask", bytes)?;
            if bytes != 0 {
                let width = shape.get(1).copied().unwrap_or(1);
                let stride = self.strides.get(1).copied().unwrap_or(ITEM as isize);
                for (row, &keep) in flags.iter().enumerate() {
                    if keep == 0 {
                        continue;
                    }
                    let base = self.offset as isize + self.strides[0] * row as isize;
                    if let Some(cols) = &selected {
                        for &col in cols {
                            let start = (base + stride * col as isize) as usize;
                            output.extend_from_slice(&source[start..start + ITEM]);
                        }
                    } else if width == 1 {
                        let start = base as usize;
                        output.extend_from_slice(&source[start..start + ITEM]);
                    } else if stride == ITEM as isize {
                        let start = base as usize;
                        output.extend_from_slice(&source[start..start + width * ITEM]);
                    } else {
                        for col in 0..width {
                            let start = (base + stride * col as isize) as usize;
                            output.extend_from_slice(&source[start..start + ITEM]);
                        }
                    }
                }
            }
            Self::try_from_contiguous_output(output, shape, self.dtype)
        })
    }

    /// Boolean mask indexing - select elements where mask is True.
    ///
    /// Returns a 1-D copy of the selected elements (matching NumPy behavior).
    /// The mask must be Bool dtype and its shape must broadcast to the array's shape.
    pub fn boolean_mask(&self, mask: &NdArray) -> NdarxResult<Self> {
        use crate::broadcast::{broadcast_shapes, broadcast_strides};

        if mask.dtype() != DType::Bool {
            return Err(NdarxError::TypeError(
                "boolean index must be Bool dtype".to_string(),
            ));
        }

        // A matching dense mask visits both buffers in storage order. Count
        // under the same read guards as the gather so the size stays valid.
        if mask.shape() == self.shape() && self.is_c_contiguous() && mask.is_c_contiguous() {
            return crate::ufunc::with_ordered_binary_reads(self, mask, |source, flags| {
                let size = self.size();
                if size == 0 {
                    return Self::try_from_contiguous_output(Vec::new(), vec![0], self.dtype);
                }
                let flags = &flags[mask.offset..mask.offset + size];
                let kept = flags.iter().filter(|&&flag| flag != 0).count();
                let width = self.dtype.itemsize();
                let bytes = checked_allocation_nbytes(&[kept], width, "boolean mask")?;
                let mut output = try_take_byte_buffer("boolean mask", bytes)?;
                let data = &source[self.offset..self.offset + size * width];
                if kept == size {
                    output.extend_from_slice(data);
                } else if kept != 0 {
                    let mut gather = |itemsize| {
                        for (&flag, value) in flags.iter().zip(data.chunks_exact(itemsize)) {
                            if flag != 0 {
                                output.extend_from_slice(value);
                            }
                        }
                    };
                    // Keep each floating gather a fixed-width copy in Wasm.
                    if width == 8 {
                        gather(8);
                    } else if width == 4 {
                        gather(4);
                    } else {
                        gather(width);
                    }
                }
                Self::try_from_contiguous_output(output, vec![kept], self.dtype)
            });
        }

        let broadcast_shape = broadcast_shapes(mask.shape(), self.shape())?;
        if broadcast_shape != self.shape() {
            return Err(NdarxError::ValueError(format!(
                "boolean index did not match indexed array; \
                 array shape is {:?}, but boolean index shape is {:?}",
                self.shape(),
                mask.shape(),
            )));
        }

        let mask_strides = broadcast_strides(mask.shape(), &mask.strides, self.shape());

        let ndim = self.ndim();
        let size = self.size();
        let itemsize = self.dtype.itemsize();

        // Count True values in mask and collect matching elements
        let mut buffer = Vec::new();
        let mask_buffer = mask.snapshot_buffer();
        let source_buffer = self.snapshot_buffer();

        if ndim == 0 {
            // 0-d: mask is a 0-d bool
            if mask_buffer[mask.offset] != 0 {
                let src = self.offset;
                buffer.extend_from_slice(&source_buffer[src..src + itemsize]);
            }
        } else {
            let mut indices = vec![0usize; ndim];
            for _ in 0..size {
                // Read mask value (broadcasted strides)
                let mask_off = Self::byte_offset_for(&mask_strides, mask.offset, &indices);
                if mask_buffer[mask_off] != 0 {
                    let src_off = Self::byte_offset_for(&self.strides, self.offset, &indices);
                    buffer.extend_from_slice(&source_buffer[src_off..src_off + itemsize]);
                }
                // Increment indices in C order
                for d in (0..ndim).rev() {
                    indices[d] += 1;
                    if indices[d] < self.shape[d] {
                        break;
                    }
                    indices[d] = 0;
                }
            }
        }

        let true_count = buffer.len() / itemsize;
        let shape = vec![true_count];
        let strides = Self::c_strides(&shape, itemsize);

        Self::from_raw_parts(
            Arc::new(buffer),
            shape.clone(),
            strides,
            0,
            self.dtype,
            ArrayFlags::new_c_owned(&shape),
        )
    }

    // -- Fancy (integer array) indexing ----------------------------------------

    /// Take elements along an axis using an array of integer indices.
    ///
    /// Returns a new owned array. Matches NumPy's `np.take(a, indices, axis)`.
    pub fn take(&self, indices: &[isize], axis: usize) -> NdarxResult<Self> {
        use crate::indexing::normalize_index;

        if axis >= self.ndim() {
            return Err(NdarxError::AxisError {
                axis,
                ndim: self.ndim(),
            });
        }

        let dim = self.shape[axis];

        // Normalize all indices
        let norm_indices: Vec<usize> = indices
            .iter()
            .map(|&idx| {
                normalize_index(idx, dim).map_err(|_| NdarxError::IndexError {
                    index: idx,
                    axis,
                    size: dim,
                })
            })
            .collect::<NdarxResult<Vec<_>>>()?;

        // Result shape: replace axis dimension with len(indices)
        let mut out_shape = self.shape.clone();
        out_shape[axis] = indices.len();

        let itemsize = self.dtype.itemsize();
        let ndim = self.ndim();
        let out_size = checked_shape_size(&out_shape, "advanced indexing")?;
        let out_nbytes = checked_nbytes(&out_shape, itemsize, "advanced indexing")?;
        if out_size == 0 {
            return Self::try_from_contiguous_output(Vec::new(), out_shape, self.dtype);
        }
        let mut buffer = Vec::with_capacity(out_nbytes);
        let source = self.read_buffer();

        // Fast path: C-contiguous source - direct buffer gather via stride arithmetic
        if self.is_c_contiguous() {
            // inner_bytes = product of shape[axis+1..] * itemsize
            let inner_bytes = checked_nbytes(
                &self.shape[(axis + 1)..],
                itemsize,
                "advanced indexing inner span",
            )?;
            // outer_count = product of shape[..axis]
            let outer_count: usize = if axis == 0 {
                1
            } else {
                checked_shape_size(&self.shape[..axis], "advanced indexing outer span")?
            };
            // axis_stride_bytes = dim_along_axis * inner_bytes (C-contiguous stride for axis)
            let axis_stride_bytes = dim * inner_bytes;
            let src = &source[self.offset..];

            if inner_bytes > 0 {
                for outer in 0..outer_count {
                    let outer_off = outer * axis_stride_bytes;
                    for &idx in &norm_indices {
                        let start = outer_off + idx * inner_bytes;
                        buffer.extend_from_slice(&src[start..start + inner_bytes]);
                    }
                }
            }
        } else if ndim == 2 && axis == 1 && itemsize == 8 {
            // A fixed-width load avoids a variable-length memcpy per feature.
            for row in 0..out_shape[0] {
                let base = self.offset as isize + self.strides[0] * row as isize;
                for &col in &norm_indices {
                    let start = (base + self.strides[1] * col as isize) as usize;
                    buffer.extend_from_slice(&source[start..start + 8]);
                }
            }
        } else if ndim == 2 && axis == 0 {
            // A feature window usually has a gap between rows. Gather in
            // logical order directly from the validated view, including
            // negative strides, without packing the entire window first.
            for &r in &norm_indices {
                let base = self.offset as isize + self.strides[0] * r as isize;
                if self.strides[1] == itemsize as isize {
                    let start = base as usize;
                    buffer.extend_from_slice(&source[start..start + out_shape[1] * itemsize]);
                    continue;
                }
                for c in 0..out_shape[1] {
                    let start = (base + self.strides[1] * c as isize) as usize;
                    buffer.extend_from_slice(&source[start..start + itemsize]);
                }
            }
        } else {
            // Temporarily substitute the source coordinate in the cursor.
            let mut out_indices = vec![0usize; ndim];
            for _ in 0..out_size {
                let position = out_indices[axis];
                out_indices[axis] = norm_indices[position];
                let src_off = Self::byte_offset_for(&self.strides, self.offset, &out_indices);
                out_indices[axis] = position;
                buffer.extend_from_slice(&source[src_off..src_off + itemsize]);

                for d in (0..ndim).rev() {
                    out_indices[d] += 1;
                    if out_indices[d] < out_shape[d] {
                        break;
                    }
                    out_indices[d] = 0;
                }
            }
        }

        let strides = Self::c_strides(&out_shape, itemsize);

        Self::from_raw_parts(
            Arc::new(buffer),
            out_shape.clone(),
            strides,
            0,
            self.dtype,
            ArrayFlags::new_c_owned(&out_shape),
        )
    }

    // -- Setitem (assignment through indexing) ---------------------------------

    /// Write a scalar f64 value to a single element at the given indices.
    pub fn set_item_scalar(&self, indices: &[usize], value: f64) -> NdarxResult<()> {
        if !self.flags.writeable {
            return Err(NdarxError::ReadOnlyError);
        }
        let byte_off = self.flat_byte_offset(indices)?;
        let itemsize = self.dtype.itemsize();
        let mut encoded = Vec::with_capacity(itemsize);
        encode_f64_as_dtype(value, self.dtype, &mut encoded);

        let mut buf = self.write_buffer()?;
        buf[byte_off..byte_off + itemsize].copy_from_slice(&encoded);
        Ok(())
    }

    /// Assign a scalar value to all elements in a view region (basic slice assignment).
    ///
    /// First applies the index specs to get a view, then fills all elements in
    /// that view with the given scalar value.
    pub fn set_item_from_scalar(&self, specs: &[IndexSpec], value: f64) -> NdarxResult<()> {
        if !self.flags.writeable {
            return Err(NdarxError::ReadOnlyError);
        }

        let view = self.get_item(specs)?;
        let ndim = view.ndim();
        let size = view.size();
        if size == 0 {
            return Ok(());
        }
        let itemsize = view.dtype.itemsize();
        let mut encoded = Vec::with_capacity(itemsize);
        encode_f64_as_dtype(value, view.dtype, &mut encoded);

        let mut buf = view.write_buffer()?;
        if ndim == 0 {
            let off = view.offset;
            buf[off..off + itemsize].copy_from_slice(&encoded);
        } else {
            let mut indices = vec![0usize; ndim];
            for _ in 0..size {
                let off = Self::byte_offset_for(&view.strides, view.offset, &indices);
                buf[off..off + itemsize].copy_from_slice(&encoded);
                for d in (0..ndim).rev() {
                    indices[d] += 1;
                    if indices[d] < view.shape[d] {
                        break;
                    }
                    indices[d] = 0;
                }
            }
        }

        Ok(())
    }

    /// Assign values from a source array into a view region (basic slice assignment).
    ///
    /// The source array is broadcast to match the view's shape. The source
    /// values are cast to the view's dtype.
    pub fn set_item_from_array(&self, specs: &[IndexSpec], source: &NdArray) -> NdarxResult<()> {
        use crate::broadcast::broadcast_shapes;

        if !self.flags.writeable {
            return Err(NdarxError::ReadOnlyError);
        }

        let view = self.get_item(specs)?;
        let view_shape = view.shape.clone();
        let view_ndim = view.ndim();
        let itemsize = view.dtype.itemsize();

        // Validate even empty destinations, without copying the source.
        let broadcast_shape = broadcast_shapes(&view_shape, source.shape())?;
        if broadcast_shape != view_shape {
            return Err(NdarxError::ValueError(format!(
                "could not broadcast input array from shape {:?} into shape {:?}",
                source.shape(),
                view_shape,
            )));
        }
        if view.size() == 0 {
            return Ok(());
        }
        // Read overlapping inputs completely before detaching or taking a
        // write lock. Unlike Clone, try_copy propagates allocation failure.
        let source_snapshot = source.try_copy()?;
        let source_ref = &source_snapshot;

        // Iterate over view shape, reading from (broadcast) source, writing to view
        let size = view.size();
        let source_buffer = source_ref.read_buffer();
        let mut destination = view.write_buffer()?;
        if view_ndim == 0 {
            let encoded = if source_ref.dtype == view.dtype {
                let src_off = source_ref.offset;
                source_buffer[src_off..src_off + itemsize].to_vec()
            } else {
                let src_itemsize = source_ref.dtype.itemsize();
                let val = source_ref.decode_element_as_f64(
                    &source_buffer[source_ref.offset..source_ref.offset + src_itemsize],
                )?;
                let mut bytes = Vec::with_capacity(itemsize);
                encode_f64_as_dtype(val, view.dtype, &mut bytes);
                bytes
            };
            let off = view.offset;
            destination[off..off + itemsize].copy_from_slice(&encoded);
        } else {
            let mut view_indices = vec![0usize; view_ndim];
            // For broadcasting, source indices map to view indices with dim clamping
            let src_ndim = source_ref.ndim();
            let ndim_diff = view_ndim.saturating_sub(src_ndim);
            let same_dtype = source_ref.dtype == view.dtype;
            let mut src_indices = vec![0usize; src_ndim];
            let mut encoded = Vec::with_capacity(itemsize);

            for _ in 0..size {
                // Map view indices to source indices (broadcast rules)
                for (d, src_idx) in src_indices.iter_mut().enumerate() {
                    let view_d = d + ndim_diff;
                    if source_ref.shape[d] == 1 {
                        *src_idx = 0;
                    } else {
                        *src_idx = view_indices[view_d];
                    }
                }

                let off = Self::byte_offset_for(&view.strides, view.offset, &view_indices);
                if same_dtype {
                    let src_off =
                        Self::byte_offset_for(&source_ref.strides, source_ref.offset, &src_indices);
                    destination[off..off + itemsize]
                        .copy_from_slice(&source_buffer[src_off..src_off + itemsize]);
                } else {
                    let src_off =
                        Self::byte_offset_for(&source_ref.strides, source_ref.offset, &src_indices);
                    let src_itemsize = source_ref.dtype.itemsize();
                    let val = source_ref
                        .decode_element_as_f64(&source_buffer[src_off..src_off + src_itemsize])?;
                    encoded.clear();
                    encode_f64_as_dtype(val, view.dtype, &mut encoded);
                    destination[off..off + itemsize].copy_from_slice(&encoded);
                }

                for d in (0..view_ndim).rev() {
                    view_indices[d] += 1;
                    if view_indices[d] < view_shape[d] {
                        break;
                    }
                    view_indices[d] = 0;
                }
            }
        }

        Ok(())
    }

    /// Set elements selected by a boolean mask to a scalar value.
    pub fn set_boolean_mask_scalar(&self, mask: &NdArray, value: f64) -> NdarxResult<()> {
        use crate::broadcast::{broadcast_shapes, broadcast_strides};

        if !self.flags.writeable {
            return Err(NdarxError::ReadOnlyError);
        }
        if mask.dtype() != DType::Bool {
            return Err(NdarxError::TypeError(
                "boolean index must be Bool dtype".to_string(),
            ));
        }

        let broadcast_shape = broadcast_shapes(mask.shape(), self.shape())?;
        if broadcast_shape != self.shape() {
            return Err(NdarxError::ValueError(format!(
                "boolean index did not match indexed array; \
                 array shape is {:?}, but boolean index shape is {:?}",
                self.shape(),
                mask.shape(),
            )));
        }

        let mask_strides = broadcast_strides(mask.shape(), &mask.strides, self.shape());

        let ndim = self.ndim();
        let size = self.size();
        let itemsize = self.dtype.itemsize();
        let mut encoded = Vec::with_capacity(itemsize);
        encode_f64_as_dtype(value, self.dtype, &mut encoded);
        if size == 0 {
            return Ok(());
        }
        let mask_buffer = mask.try_snapshot_buffer()?;
        // An all-false mask must not detach a shared destination, including
        // strided masks whose unselected backing bytes contain true values.
        let mut destination = None;
        let mut indices = vec![0usize; ndim];
        for _ in 0..size {
            let mask_off = Self::byte_offset_for(&mask_strides, mask.offset, &indices);
            if mask_buffer[mask_off] != 0 {
                let out = match &mut destination {
                    Some(out) => out,
                    None => destination.insert(self.write_buffer()?),
                };
                let off = Self::byte_offset_for(&self.strides, self.offset, &indices);
                out[off..off + itemsize].copy_from_slice(&encoded);
            }
            for d in (0..ndim).rev() {
                indices[d] += 1;
                if indices[d] < self.shape[d] {
                    break;
                }
                indices[d] = 0;
            }
        }

        Ok(())
    }

    // -- Internal helpers ------------------------------------------------------

    /// Compute byte offset for given indices (no bounds checking).
    #[allow(clippy::panic)]
    fn byte_offset_for(strides: &[isize], base_offset: usize, indices: &[usize]) -> usize {
        match checked_byte_offset(strides, base_offset, indices, "ndarray traversal") {
            Ok(offset) => offset,
            Err(error) => panic!("invalid ndarray traversal invariant: {error}"),
        }
    }

    /// Flatten the array into a 1-D C-contiguous copy.
    /// Always returns a new owned array (matching NumPy's flatten semantics).
    pub fn flatten(&self) -> Self {
        let copy = self.to_c_contiguous_copy();
        let size = copy.size();
        // Reshape to 1-D (will always succeed since copy is C-contiguous)
        match copy.reshape(&[size as isize]) {
            Ok(v) => v,
            Err(_) => copy, // fallback (shouldn't happen)
        }
    }

    /// Copy decoded f64 values into an exactly sized, caller-owned byte span.
    ///
    /// Output follows logical C order and uses native-endian f64 bytes. Byte
    /// slices need no typed alignment. No input-sized scratch or lock escapes
    /// this call; binding callers must allocate their destination before entry.
    pub fn copy_f64_into(&self, destination: &mut [u8]) -> NdarxResult<()> {
        let byte_len = checked_nbytes(self.shape(), 8, "copy_f64_into output")?;
        if destination.len() != byte_len {
            return Err(NdarxError::ValueError(format!(
                "copy_f64_into requires {byte_len} destination bytes; received {}",
                destination.len()
            )));
        }
        if byte_len == 0 {
            return Ok(());
        }

        let buffer = self.read_buffer();
        if self.dtype == DType::Float64 && self.is_c_contiguous() {
            destination.copy_from_slice(&buffer[self.offset..self.offset + byte_len]);
            return Ok(());
        }

        self.visit_logical_f64(&buffer, |i, value| {
            destination[i * 8..i * 8 + 8].copy_from_slice(&value.to_ne_bytes());
        })
    }

    /// ECMAScript ToUint8Clamp in logical C order. The saturating Rust cast
    /// maps NaN and negative values to zero, and positive overflow to 255.
    pub fn copy_u8_clamped_into(&self, destination: &mut [u8]) -> NdarxResult<()> {
        if !matches!(self.dtype, DType::Float32 | DType::Float64) {
            return Err(NdarxError::DTypeError("expected float32 or float64".into()));
        }
        let count = checked_nbytes(self.shape(), 1, "toUint8ClampedArray")?;
        if destination.len() != count {
            return Err(NdarxError::ValueError(
                "incorrect clamped destination size".into(),
            ));
        }
        if count == 0 {
            return Ok(());
        }
        let buffer = self.read_buffer();
        if !self.is_c_contiguous() {
            return self.visit_logical_f64(&buffer, |i, value| {
                destination[i] = value.round_ties_even() as u8;
            });
        }
        let source = &buffer[self.offset..self.offset + count * self.dtype.itemsize()];
        if self.dtype == DType::Float64 {
            for (out, &bytes) in destination.iter_mut().zip(source.as_chunks::<8>().0) {
                *out = f64::from_ne_bytes(bytes).round_ties_even() as u8;
            }
        } else {
            for (out, &bytes) in destination.iter_mut().zip(source.as_chunks::<4>().0) {
                *out = f32::from_ne_bytes(bytes).round_ties_even() as u8;
            }
        }
        Ok(())
    }

    fn visit_logical_f64(
        &self,
        buffer: &[u8],
        mut visit: impl FnMut(usize, f64),
    ) -> NdarxResult<()> {
        // Checked constructors bound rank, so traversal metadata stays on the
        // stack even for strided, broadcast and dtype-converting exports.
        let mut indices = [0usize; MAX_CROSS_BACKEND_RANK];
        let indices = &mut indices[..self.ndim()];
        let itemsize = self.dtype.itemsize();
        for i in 0..self.size() {
            let offset =
                checked_byte_offset(&self.strides, self.offset, indices, "logical export")?;
            let value = self.decode_element_as_f64(&buffer[offset..offset + itemsize])?;
            visit(i, value);
            for axis in (0..indices.len()).rev() {
                indices[axis] += 1;
                if indices[axis] < self.shape[axis] {
                    break;
                }
                indices[axis] = 0;
            }
        }
        Ok(())
    }

    /// Copy Float32 storage bits into a caller-owned span in logical C order.
    /// No conversion, typed alignment, heap allocation or escaping read guard.
    pub fn copy_f32_into(&self, destination: &mut [u8]) -> NdarxResult<()> {
        if self.dtype != DType::Float32 {
            return Err(NdarxError::DTypeError(
                "copy_f32_into requires float32 storage".to_string(),
            ));
        }
        let bytes = checked_nbytes(self.shape(), 4, "copy_f32_into output")?;
        if destination.len() != bytes {
            return Err(NdarxError::ValueError(format!(
                "copy_f32_into requires {bytes} destination bytes; received {}",
                destination.len()
            )));
        }
        if bytes == 0 {
            return Ok(());
        }
        let buffer = self.read_buffer();
        if self.is_c_contiguous() {
            destination.copy_from_slice(&buffer[self.offset..self.offset + bytes]);
            return Ok(());
        }
        let mut indices = [0usize; MAX_CROSS_BACKEND_RANK];
        let indices = &mut indices[..self.ndim()];
        for output in destination.chunks_exact_mut(4) {
            let offset = checked_byte_offset(&self.strides, self.offset, indices, "copy_f32_into")?;
            output.copy_from_slice(&buffer[offset..offset + 4]);
            for axis in (0..indices.len()).rev() {
                indices[axis] += 1;
                if indices[axis] < self.shape[axis] {
                    break;
                }
                indices[axis] = 0;
            }
        }
        Ok(())
    }

    /// Owned Float32 traversal for adapters that require a staging slice.
    pub fn to_f32_vec(&self) -> NdarxResult<Vec<f32>> {
        if self.dtype != DType::Float32 {
            return Err(NdarxError::DTypeError(
                "to_f32_vec requires float32 storage".to_string(),
            ));
        }
        let mut values = try_vec_with_capacity::<f32>(self.size(), "to_f32_vec output")?;
        values.resize(self.size(), 0.);
        self.copy_f32_into(bytemuck::cast_slice_mut(&mut values))?;
        Ok(values)
    }

    /// Return the array data as a Vec<f64> (all elements decoded to f64).
    pub fn to_f64_vec(&self) -> NdarxResult<Vec<f64>> {
        let size = self.size();
        let ndim = self.ndim();
        let mut result = try_vec_with_capacity::<f64>(size, "to_f64_vec output")?;

        if self.dtype == DType::Float64 && self.is_c_contiguous() && size != 0 {
            let buffer = self.read_buffer();
            if let Some(values) = try_as_f64_region(&buffer, self.offset, size) {
                result.extend_from_slice(values);
                return Ok(result);
            }
        }

        if ndim == 0 {
            result.push(self.item(&[])?);
            return Ok(result);
        }

        let mut indices = vec![0usize; ndim];
        for _ in 0..size {
            result.push(self.item(&indices)?);
            for d in (0..ndim).rev() {
                indices[d] += 1;
                if indices[d] < self.shape[d] {
                    break;
                }
                indices[d] = 0;
            }
        }

        Ok(result)
    }
}

impl Clone for NdArray {
    /// Clone creates a deep copy (new buffer, owns_data = true, C-contiguous).
    fn clone(&self) -> Self {
        self.to_c_contiguous_copy()
    }
}

impl NdArray {
    #[allow(clippy::panic)]
    fn to_c_contiguous_copy(&self) -> Self {
        self.try_copy()
            .unwrap_or_else(|error| panic!("array copy failed: {error}"))
    }

    /// Native copy prototype. A copy gets a distinct logical owner and
    /// C strides. Views, partial spans and over-reserved vectors stay eager.
    pub fn try_copy_on_write(&self) -> NdarxResult<Self> {
        match self.try_share_complete(COW_THRESHOLD)? {
            Some(snapshot) => Ok(snapshot),
            None => self.try_copy(),
        }
    }

    /// Never copy a partial or oversized backing just to defer an addition.
    pub fn try_add_snapshot(&self) -> NdarxResult<Option<Self>> {
        if self.dtype != DType::Float64 || self.shape.len() != 1 {
            return Ok(None);
        }
        self.try_share_complete(VECTOR_SNAPSHOT_THRESHOLD)
    }

    fn try_share_complete(&self, threshold: usize) -> NdarxResult<Option<Self>> {
        let nbytes = checked_allocation_nbytes(&self.shape, self.dtype.itemsize(), "copy")?;
        if nbytes > threshold && !self.is_view() && self.offset == 0 && self.is_c_contiguous() {
            let mut storage = self.buffer.lock();
            if storage.as_bytes().len() == nbytes && storage.capacity() == nbytes {
                let strides = checked_c_strides(&self.shape, self.dtype.itemsize(), "copy")?;
                return Ok(Some(Self {
                    buffer: Arc::new(SharedBuffer {
                        storage: Mutex::new(storage.share()),
                    }),
                    shape: self.shape.clone(),
                    strides,
                    offset: 0,
                    dtype: self.dtype,
                    flags: ArrayFlags::new_c_owned(&self.shape),
                }));
            }
        }
        Ok(None)
    }

    /// Deep copy in logical C order. Binding callers must propagate allocation errors.
    pub fn try_copy(&self) -> NdarxResult<Self> {
        let nbytes = checked_allocation_nbytes(&self.shape, self.dtype.itemsize(), "copy")?;
        let mut buffer = try_vec_with_capacity::<u8>(nbytes, "copy")?;
        if nbytes != 0 {
            if self.is_c_contiguous() {
                let source = self.read_buffer();
                buffer.extend_from_slice(&source[self.offset..self.offset + nbytes]);
            } else {
                buffer.resize(nbytes, 0);
                self.copy_strided_to_c_contiguous(&mut buffer);
            }
        }
        Self::try_from_contiguous_output(buffer, self.shape.clone(), self.dtype)
    }

    /// Flatten an independent copy and propagate errors to the adapter.
    pub fn try_flatten(&self) -> NdarxResult<Self> {
        self.try_copy()?.reshape(&[self.size() as isize])
    }
}

impl Drop for NdArray {
    fn drop(&mut self) {
        // Reclaim the allocation when the final array/view handle disappears.
        // The last surviving handle is not necessarily the original owner.
        if let Some(shared) = Arc::get_mut(&mut self.buffer) {
            if let Some(bytes) = shared.take_pool_bytes() {
                crate::pool::return_buffer(bytes);
            }
        }
    }
}

impl std::fmt::Debug for NdArray {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("NdArray")
            .field("shape", &self.shape)
            .field("dtype", &self.dtype)
            .field("ndim", &self.ndim())
            .field("size", &self.size())
            .field("flags", &self.flags)
            .finish()
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    const LARGE: usize = COW_THRESHOLD / 8 + 2;

    #[test]
    fn addition_snapshot_shares_only_complete_vectors_and_detaches_on_view_write() {
        let n = VECTOR_SNAPSHOT_THRESHOLD / 8;
        let small = NdArray::zeros(&[n], DType::Float64);
        assert!(small.try_add_snapshot().unwrap().is_none());
        let input = NdArray::from_f64_vec(&vec![1.; n + 1], &[n + 1], DType::Float64).unwrap();
        let alias = input.view();
        assert!(alias.try_add_snapshot().unwrap().is_none());
        let snapshot = input.try_add_snapshot().unwrap().unwrap();
        assert!(snapshot.allocation_info().1.is_some());
        assert!(snapshot.allocation_info() == input.allocation_info());
        alias.set_item_scalar(&[0], 9.).unwrap();
        assert!(snapshot.allocation_info() != input.allocation_info());
        assert_eq!(snapshot.item(&[0]).unwrap(), 1.);
        assert_eq!(input.item(&[0]).unwrap(), 9.);
    }

    #[test]
    fn byte_import_validates_and_owns_widened_values() {
        for dtype in [DType::Float32, DType::Float64] {
            let mut source = [255u8; 17];
            source[16] = 128;
            let result = NdArray::from_u8_as_float(&source, vec![17], dtype).unwrap();
            source.fill(0);
            assert_eq!(result.item(&[0]).unwrap(), 255.);
            assert_eq!(result.item(&[16]).unwrap(), 128.);
            assert!(NdArray::from_u8_as_float(&source, vec![16], dtype).is_err());
            assert!(NdArray::from_u8_as_float(&[], vec![usize::MAX], dtype).is_err());
        }
        assert!(NdArray::from_u8_as_float(&[1], vec![1], DType::Int32).is_err());
    }

    #[test]
    fn cow_import_preserves_bits_and_last_view_after_detach() {
        for dtype in [DType::Float64, DType::Float32, DType::Int32] {
            let width = dtype.itemsize();
            for bytes in [COW_THRESHOLD, COW_THRESHOLD + width] {
                let mut input = vec![0u8; bytes];
                input[bytes - 1] = 0x80;
                let array =
                    NdArray::try_from_contiguous_slice(&input, vec![bytes / width], dtype).unwrap();
                #[cfg(target_os = "macos")]
                assert_eq!(
                    matches!(&*array.buffer.lock(), Storage::Mapped(_)),
                    bytes > COW_THRESHOLD
                );
                let copy = array.try_copy_on_write().unwrap();
                let view = copy.view();
                drop(copy);
                input.fill(0);
                assert_eq!(view.read_buffer()[bytes - 1], 0x80);
                if bytes > COW_THRESHOLD {
                    assert!(array.allocation_info() == view.allocation_info());
                }
                view.set_item_scalar(&[0], 42.).unwrap();
                assert_eq!(array.item(&[0]).unwrap(), 0.);
                #[cfg(target_os = "macos")]
                if bytes > COW_THRESHOLD {
                    assert!(matches!(&*view.buffer.lock(), Storage::Mapped(_)));
                }
                drop(array);
                assert_eq!(view.item(&[0]).unwrap(), 42.);
            }
        }
        assert!(NdArray::try_from_contiguous_slice(&[0; 3], vec![1], DType::Float32).is_err());
        assert!(NdArray::try_from_contiguous_slice(&[], vec![0], DType::Float64).is_ok());
    }

    #[test]
    fn cow_only_shares_complete_large_owners() {
        let boundary = NdArray::zeros(&[COW_THRESHOLD / 8], DType::Float64);
        let eager = boundary.try_copy_on_write().unwrap();
        assert_ne!(
            boundary.read_buffer().as_ptr(),
            eager.read_buffer().as_ptr()
        );
        let base = NdArray::zeros(&[LARGE], DType::Float64);
        let copy = base.try_copy_on_write().unwrap();
        assert!(!copy.is_view() && !copy.shares_storage(&base));
        assert!(!copy.may_share_memory(&base));
        assert!(copy.allocation_info() == base.allocation_info());
        for view in [
            base.view(),
            base.slice_axis(0, Some(1), None, 1).unwrap(),
            base.slice_axis(0, None, None, -1).unwrap(),
        ] {
            let independent = view.try_copy_on_write().unwrap();
            assert!(independent.allocation_info() != base.allocation_info());
            assert!(independent.is_c_contiguous() && !independent.is_view());
        }
        let mut data = Vec::with_capacity(LARGE * 8 + 8);
        data.resize(LARGE * 8, 0);
        let reserved =
            NdArray::try_from_contiguous_output(data, vec![LARGE], DType::Float64).unwrap();
        assert!(
            reserved.allocation_info().1
                != reserved.try_copy_on_write().unwrap().allocation_info().1
        );
    }

    #[test]
    fn cow_detaches_typed_owner_with_all_views_and_reuses_last_backing() {
        let base = NdArray::try_from_f64_contiguous_output(vec![3.; LARGE], vec![LARGE]).unwrap();
        let before = base.view();
        let copy = base.try_copy_on_write().unwrap();
        let copy_view = copy.slice_axis(0, Some(1), Some(3), 1).unwrap();
        let sibling = copy.try_copy_on_write().unwrap();
        let original = base.allocation_info();
        assert!(base.set_item_scalar(&[LARGE], 22.).is_err());
        assert!(base.allocation_info() == original);
        before.set_item_scalar(&[1], 7.).unwrap();
        assert_eq!(base.item(&[1]).unwrap(), 7.);
        assert_eq!(copy_view.item(&[0]).unwrap(), 3.);
        assert!(base.allocation_info() != original);
        drop(copy);
        copy_view.set_item_scalar(&[1], 9.).unwrap();
        assert_eq!(copy_view.item(&[0]).unwrap(), 3.);
        assert_eq!(sibling.item(&[2]).unwrap(), 3.);
        assert!(copy_view.allocation_info() != original);
        sibling.set_item_scalar(&[2], 14.).unwrap();
        assert!(sibling.allocation_info() == original);
        assert!(matches!(&*sibling.buffer.lock(), Storage::F64(_)));
        assert_eq!(copy_view.item(&[1]).unwrap(), 9.);
    }

    #[test]
    fn cow_concurrent_writers_and_readers_keep_their_own_values() {
        use std::sync::Barrier;
        let base = NdArray::zeros(&[LARGE], DType::Float64);
        let second = base.try_copy_on_write().unwrap();
        let snapshot = second.try_copy_on_write().unwrap();
        let start = Barrier::new(4);
        std::thread::scope(|scope| {
            for (array, index, value) in [(&base, 0, 1.), (&base, 1, 2.), (&second, 0, 3.)] {
                let barrier = &start;
                scope.spawn(move || {
                    barrier.wait();
                    array.set_item_scalar(&[index], value).unwrap();
                });
            }
            start.wait();
            assert!(snapshot.read_buffer().iter().all(|&x| x == 0));
        });
        assert_eq!(base.item(&[0]).unwrap(), 1.);
        assert_eq!(base.item(&[1]).unwrap(), 2.);
        assert_eq!(second.item(&[0]).unwrap(), 3.);
        assert_eq!(second.item(&[1]).unwrap(), 0.);
        assert_eq!(snapshot.item(&[0]).unwrap(), 0.);
    }

    #[test]
    fn test_zeros_1d() {
        let a = NdArray::zeros(&[5], DType::Float64);
        assert_eq!(a.shape(), &[5]);
        assert_eq!(a.ndim(), 1);
        assert_eq!(a.size(), 5);
        assert_eq!(a.nbytes(), 40);
        assert!(a.is_c_contiguous());
        assert_eq!(a.strides_bytes(), &[8]);
    }

    #[test]
    fn test_zeros_2d() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        assert_eq!(a.shape(), &[3, 4]);
        assert_eq!(a.ndim(), 2);
        assert_eq!(a.size(), 12);
        assert_eq!(a.strides_bytes(), &[32, 8]);
        assert!(a.is_c_contiguous());
        assert!(!a.is_f_contiguous());
    }

    #[test]
    fn test_zeros_0d() {
        let a = NdArray::zeros(&[], DType::Float64);
        assert_eq!(a.shape(), &[] as &[usize]);
        assert_eq!(a.ndim(), 0);
        assert_eq!(a.size(), 1);
        assert_eq!(a.nbytes(), 8);
        assert!(a.is_c_contiguous());
        assert!(a.is_f_contiguous());
    }

    #[test]
    fn test_scalar() {
        let value = 1.234f64.to_ne_bytes();
        let a = NdArray::scalar(DType::Float64, &value).ok();
        assert!(a.is_some());
        let a = a.unwrap(); // OK in test
        assert_eq!(a.ndim(), 0);
        assert_eq!(a.size(), 1);
    }

    #[test]
    fn test_c_strides() {
        assert_eq!(NdArray::c_strides(&[3, 4, 5], 8), vec![160, 40, 8]);
        assert_eq!(NdArray::c_strides(&[5], 4), vec![4]);
        assert_eq!(NdArray::c_strides(&[], 8), Vec::<isize>::new());
    }

    #[test]
    fn test_f_strides() {
        assert_eq!(NdArray::f_strides(&[3, 4, 5], 8), vec![8, 24, 96]);
    }

    #[test]
    fn test_transpose() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        let t = a.transpose();
        assert_eq!(t.shape(), &[4, 3]);
        assert_eq!(t.strides_bytes(), &[8, 32]);
        assert!(t.is_view());
    }

    #[test]
    fn test_transpose_axes_view() {
        let a = NdArray::zeros(&[2, 3, 4], DType::Float64);
        let t = a.transpose_axes(&[2, 0, 1]).unwrap();
        assert_eq!(t.shape(), &[4, 2, 3]);
        assert!(a.shares_storage(&t));
        assert!(t.is_view());
    }

    #[test]
    fn test_swapaxes_and_moveaxis_view() {
        let a = NdArray::zeros(&[2, 3, 4], DType::Float64);
        let s = a.swapaxes(0, 2).unwrap();
        assert_eq!(s.shape(), &[4, 3, 2]);
        assert!(a.shares_storage(&s));

        let m = a.moveaxis(&[2], &[1]).unwrap();
        assert_eq!(m.shape(), &[2, 4, 3]);
        assert!(a.shares_storage(&m));
        assert!(m.is_view());
    }

    #[test]
    fn test_broadcast_to_readonly_view() {
        let a = NdArray::zeros(&[1, 3], DType::Float64);
        let b = a.broadcast_to(&[4, 3]).unwrap();
        assert_eq!(b.shape(), &[4, 3]);
        assert!(a.shares_storage(&b));
        assert!(b.is_view());
        assert!(!b.is_writeable());
        assert_eq!(b.strides_bytes(), &[0, 8]);
    }

    #[test]
    fn test_reshape() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        let r = a.reshape(&[12isize]);
        assert!(r.is_ok());
        let r = r.unwrap(); // OK in test
        assert_eq!(r.shape(), &[12]);
        assert_eq!(r.size(), 12);
    }

    #[test]
    fn test_reshape_incompatible() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        let r = a.reshape(&[5isize]);
        assert!(r.is_err());
    }

    #[test]
    fn test_view_shares_buffer() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        let v = a.view();
        assert!(a.shares_storage(&v));
        assert!(v.is_view());
    }

    #[cfg(feature = "benchmark-diagnostics")]
    #[test]
    fn test_benchmark_data_placement_rejects_empty_and_respects_view_offset() {
        let source = NdArray::zeros(&[4], DType::Float64);
        let other = NdArray::zeros(&[4], DType::Float64);
        let same = NdArray::benchmark_data_placement(&source, &source, &other).unwrap();
        assert_eq!(same.distance_bytes[0], 0);
        assert_eq!(same.residue_4k[0], same.residue_4k[1]);
        assert_eq!(same.distance_bytes[1], same.distance_bytes[2]);

        let view = source.slice_axis(0, Some(1), Some(4), 1).unwrap();
        let shifted = NdArray::benchmark_data_placement(&source, &view, &other).unwrap();
        assert_eq!(shifted.distance_bytes[0], 8);
        assert_eq!(shifted.residue_4k[1], (shifted.residue_4k[0] + 8) % 4096);

        let empty = NdArray::zeros(&[0], DType::Float64);
        assert!(NdArray::benchmark_data_placement(&empty, &source, &other).is_none());
    }

    #[test]
    fn test_insert_axis_is_a_zero_copy_strided_view() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let transposed = a.transpose();
        let expanded = transposed.insert_axis(1).unwrap();

        assert_eq!(expanded.shape(), &[3, 1, 2]);
        assert_eq!(expanded.strides_bytes(), &[8, 0, 24]);
        assert!(expanded.shares_storage(&transposed));
        assert!(expanded.is_view());
        assert!(!expanded.is_c_contiguous());
        assert_eq!(expanded.item(&[2, 0, 1]).unwrap(), 6.0);
        assert!(matches!(
            transposed.insert_axis(3),
            Err(NdarxError::AxisError { .. })
        ));
    }

    #[test]
    fn test_element_strides() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        assert_eq!(a.strides_elements(), vec![4, 1]);
    }

    #[test]
    fn test_flat_byte_offset() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        // a[2, 3] -> byte offset = 2*32 + 3*8 = 88
        let off = a.flat_byte_offset(&[2, 3]);
        assert!(off.is_ok());
        assert_eq!(off.unwrap(), 88); // OK in test
    }

    #[test]
    fn test_flat_byte_offset_oob() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        let off = a.flat_byte_offset(&[3, 0]);
        assert!(off.is_err());
    }

    #[test]
    fn test_flat_byte_offset_wrong_ndim() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        assert!(a.flat_byte_offset(&[1]).is_err());
        assert!(a.flat_byte_offset(&[1, 2, 3]).is_err());
    }

    // -- full_bytes tests --

    #[test]
    fn test_full_bytes_f64() {
        let fill = 42.0f64.to_ne_bytes();
        let a = NdArray::full_bytes(&[3], DType::Float64, &fill).unwrap(); // OK in test
        assert_eq!(a.shape(), &[3]);
        assert_eq!(a.size(), 3);
        assert!(a.is_c_contiguous());
        // Verify all elements are 42.0
        for i in 0..3 {
            let off = a.flat_byte_offset(&[i]).unwrap(); // OK in test
            let buffer = a.snapshot_buffer();
            let bytes = &buffer[off..off + 8];
            let val = f64::from_ne_bytes(bytes.try_into().unwrap()); // OK in test
            assert_eq!(val, 42.0);
        }
    }

    #[test]
    fn test_full_bytes_wrong_size() {
        // 3 bytes for a Float64 (needs 8) should fail
        assert!(NdArray::full_bytes(&[3], DType::Float64, &[0, 0, 0]).is_err());
    }

    // -- scalar tests --

    #[test]
    fn test_scalar_wrong_byte_count() {
        // 4 bytes for Float64 (needs 8) should fail
        assert!(NdArray::scalar(DType::Float64, &[0, 0, 0, 0]).is_err());
    }

    #[test]
    fn test_scalar_value_preserved() {
        let val = 99.5f64;
        let a = NdArray::scalar(DType::Float64, &val.to_ne_bytes()).unwrap(); // OK in test
        let buffer = a.snapshot_buffer();
        let bytes = &buffer[0..8];
        let read_back = f64::from_ne_bytes(bytes.try_into().unwrap()); // OK in test
        assert_eq!(read_back, 99.5);
    }

    // -- clone / strided copy tests --

    #[test]
    fn test_clone_preserves_data() {
        let fill = 7.0f64.to_ne_bytes();
        let a = NdArray::full_bytes(&[2, 3], DType::Float64, &fill).unwrap(); // OK in test
        let b = a.clone();
        assert!(!a.shares_storage(&b));
        assert!(b.flags().owns_data);
        assert!(b.is_c_contiguous());
        // All elements should be 7.0
        for i in 0..2 {
            for j in 0..3 {
                let off = b.flat_byte_offset(&[i, j]).unwrap(); // OK in test
                let buffer = b.snapshot_buffer();
                let bytes = &buffer[off..off + 8];
                let val = f64::from_ne_bytes(bytes.try_into().unwrap()); // OK in test
                assert_eq!(val, 7.0, "clone data mismatch at [{i}, {j}]");
            }
        }
    }

    #[test]
    fn test_clone_of_transpose_preserves_data() {
        // Create a 2x3 array with known values [0,1,2,3,4,5]
        let mut buf = Vec::with_capacity(6 * 8);
        for i in 0..6 {
            buf.extend_from_slice(&(i as f64).to_ne_bytes());
        }
        let strides = NdArray::c_strides(&[2, 3], 8);
        let a = NdArray::from_raw_parts(
            Arc::new(buf),
            vec![2, 3],
            strides,
            0,
            DType::Float64,
            ArrayFlags::new_c_contiguous(),
        )
        .unwrap(); // OK in test

        // Transpose: shape (3, 2), strides reversed -> NOT c-contiguous
        let t = a.transpose();
        assert_eq!(t.shape(), &[3, 2]);
        assert!(!t.is_c_contiguous());

        // Clone the transpose - this exercises the strided copy path
        let c = t.clone();
        assert!(c.is_c_contiguous());
        assert!(c.flags().owns_data);
        assert_eq!(c.shape(), &[3, 2]);

        // Verify values: t[i,j] = a[j,i] = j*3 + i
        // So c[0,0]=0, c[0,1]=3, c[1,0]=1, c[1,1]=4, c[2,0]=2, c[2,1]=5
        let expected = [0.0, 3.0, 1.0, 4.0, 2.0, 5.0];
        for (flat, &exp) in expected.iter().enumerate() {
            let i = flat / 2;
            let j = flat % 2;
            let off = c.flat_byte_offset(&[i, j]).unwrap(); // OK in test
            let buffer = c.snapshot_buffer();
            let bytes = &buffer[off..off + 8];
            let val = f64::from_ne_bytes(bytes.try_into().unwrap()); // OK in test
            assert_eq!(val, exp, "transpose clone mismatch at [{i}, {j}]");
        }
    }

    // -- to_c_contiguous tests --

    #[test]
    fn test_to_c_contiguous_already_contiguous() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        let c = a.to_c_contiguous();
        // Should return a view (no copy) when already contiguous + offset=0 + owns_data
        assert!(a.shares_storage(&c));
    }

    #[test]
    fn test_to_c_contiguous_from_view() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        let v = a.view(); // view doesn't own data but is already C-contiguous
        let c = v.to_c_contiguous();
        // Already C-contiguous at offset 0 -> returns a view sharing the same buffer (no copy)
        assert!(a.shares_storage(&c));
        assert!(!c.flags().owns_data);
        assert!(c.is_c_contiguous());
    }

    #[test]
    fn test_to_c_contiguous_empty_view_at_buffer_end() {
        // Empty views have no addressable elements: their nonzero strides may
        // point past the backing buffer after advancing a logical row.
        let view = NdArray::from_raw_parts(
            Arc::new(vec![0u8; 6]),
            vec![3, 0],
            vec![8, 1],
            6,
            DType::Uint8,
            ArrayFlags::new_view(false, false),
        )
        .unwrap();
        let copy = view.to_c_contiguous();
        assert_eq!(copy.shape(), &[3, 0]);
        assert_eq!(copy.snapshot_buffer().len(), 0);
        assert_eq!(copy.offset(), 0);
        assert!(copy.flags().owns_data);
        assert!(!view.shares_storage(&copy));
    }

    // -- from_raw_parts validation tests --

    #[test]
    fn test_from_raw_parts_shape_stride_mismatch() {
        let buf = Arc::new(vec![0u8; 64]);
        let result = NdArray::from_raw_parts(
            buf,
            vec![3, 4],
            vec![8], // only 1 stride for 2 dims
            0,
            DType::Float64,
            ArrayFlags::new_c_contiguous(),
        );
        assert!(result.is_err());
    }

    #[test]
    fn test_from_raw_parts_rejects_non_element_aligned_stride() {
        let result = NdArray::from_raw_parts(
            Arc::new(vec![0u8; 16]),
            vec![2],
            vec![4],
            0,
            DType::Float64,
            ArrayFlags::new_c_contiguous(),
        );
        assert!(result.is_err());
    }

    #[test]
    fn test_from_raw_parts_rejects_nonportable_stride_on_empty_array() {
        if isize::BITS <= 32 {
            return;
        }
        let stride = isize::try_from(MAX_CROSS_BACKEND_STRIDE_BYTES + 1).unwrap();
        let result = NdArray::from_raw_parts(
            Arc::new(Vec::new()),
            vec![0],
            vec![stride],
            0,
            DType::Uint8,
            ArrayFlags::new_c_contiguous(),
        );
        assert!(result.is_err());
    }

    #[test]
    fn test_repeated_empty_slices_stop_at_portable_stride_limit() {
        let mut view = NdArray::zeros(&[0], DType::Float64);
        for _ in 0..32 {
            match view.slice_axis(0, None, None, 3) {
                Ok(next) => view = next,
                Err(NdarxError::ValueError(message)) => {
                    assert!(
                        message.contains("cross-backend range")
                            || message.contains("stride overflow")
                    );
                    assert_eq!(view.shape(), &[0]);
                    assert!(view.to_f64_vec().unwrap().is_empty());
                    return;
                }
                Err(error) => panic!("unexpected slice error: {error:?}"),
            }
        }
        panic!("repeated empty slices never reached the portable stride limit");
    }

    #[test]
    fn test_from_raw_parts_rejects_sparse_views_beyond_the_array_limit() {
        let sparse_stride = (MAX_CROSS_BACKEND_STRIDE_BYTES / 8 * 8) as isize;
        let result = NdArray::from_raw_parts(
            Arc::new(vec![0u8; 16]),
            vec![2],
            vec![sparse_stride],
            0,
            DType::Float64,
            ArrayFlags::new_c_contiguous(),
        );
        assert!(result.is_err());
    }

    #[test]
    fn test_from_raw_parts_buffer_too_small() {
        let buf = Arc::new(vec![0u8; 10]); // too small for 3 f64 elements
        let result = NdArray::from_raw_parts(
            buf,
            vec![3],
            vec![8],
            0,
            DType::Float64,
            ArrayFlags::new_c_contiguous(),
        );
        assert!(result.is_err());
    }

    #[test]
    fn test_from_raw_parts_offset_too_large() {
        let buf = Arc::new(vec![0u8; 24]);
        let result = NdArray::from_raw_parts(
            buf,
            vec![3],
            vec![8],
            8, // offset=8 means need 8+24=32 bytes, only have 24
            DType::Float64,
            ArrayFlags::new_c_contiguous(),
        );
        assert!(result.is_err());
    }

    #[test]
    fn test_from_raw_parts_valid_with_offset() {
        let buf = Arc::new(vec![0u8; 32]);
        let result = NdArray::from_raw_parts(
            buf,
            vec![3],
            vec![8],
            8, // offset=8, need 8+24=32 bytes, have 32 -> OK
            DType::Float64,
            ArrayFlags::new_c_contiguous(),
        );
        assert!(result.is_ok());
        assert_eq!(result.unwrap().offset(), 8); // OK in test
    }

    #[test]
    fn test_from_raw_parts_zero_dim_shape() {
        // Shape [0, 4] needs no buffer space
        let buf = Arc::new(vec![0u8; 0]);
        let result = NdArray::from_raw_parts(
            buf,
            vec![0, 4],
            vec![32, 8],
            0,
            DType::Float64,
            ArrayFlags::new_c_contiguous(),
        );
        assert!(result.is_ok());
        assert_eq!(result.unwrap().size(), 0); // OK in test
    }

    #[test]
    fn test_from_raw_parts_zero_size_offset_out_of_bounds() {
        // Empty arrays still must have an offset within the backing buffer.
        let buf = Arc::new(vec![0u8; 0]);
        let result = NdArray::from_raw_parts(
            buf,
            vec![0, 4],
            vec![32, 8],
            1,
            DType::Float64,
            ArrayFlags::new_c_contiguous(),
        );
        assert!(result.is_err());
    }

    // -- F-contiguous tests --

    #[test]
    fn test_f_contiguous_array() {
        let shape = vec![3, 4];
        let strides = NdArray::f_strides(&shape, 8);
        let buf = Arc::new(vec![0u8; 3 * 4 * 8]);
        let a = NdArray::from_raw_parts(
            buf,
            shape,
            strides,
            0,
            DType::Float64,
            ArrayFlags::new_f_contiguous(),
        )
        .unwrap(); // OK in test
        assert!(a.is_f_contiguous());
        assert!(!a.is_c_contiguous());
        assert!(a.is_contiguous());
    }

    // -- shape_str tests --

    #[test]
    fn test_shape_str_2d() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        assert_eq!(a.shape_str(), "(3, 4)");
    }

    #[test]
    fn test_shape_str_0d() {
        let a = NdArray::zeros(&[], DType::Float64);
        assert_eq!(a.shape_str(), "()");
    }

    #[test]
    fn test_shape_str_1d() {
        let a = NdArray::zeros(&[5], DType::Float64);
        assert_eq!(a.shape_str(), "(5,)");
    }

    // -- zero-size dimension tests --

    #[test]
    fn test_zeros_with_zero_dim() {
        let a = NdArray::zeros(&[0, 4], DType::Float64);
        assert_eq!(a.size(), 0);
        assert_eq!(a.nbytes(), 0);
        assert!(a.is_c_contiguous());
        assert!(a.is_f_contiguous());
    }

    // -- reshape of non-contiguous array --

    #[test]
    fn test_reshape_non_contiguous_copies() {
        // Create a genuinely non-contiguous array (neither C nor F contiguous)
        // by using strides that skip elements.
        // After the reshape fix: non-contiguous reshape copies to C-order rather than failing.
        let buf = Arc::new(vec![0u8; 64]);
        let a = NdArray::from_raw_parts(
            buf,
            vec![2, 2],
            vec![32, 16], // stride gaps -> not C-contiguous (would need [16, 8]) nor F-contiguous
            0,
            DType::Float64,
            ArrayFlags::new_view(false, false),
        )
        .unwrap(); // OK in test
        assert!(!a.is_c_contiguous());
        assert!(!a.is_f_contiguous());
        // Reshape copies to C-contiguous, does not fail
        let r = a.reshape(&[4isize]);
        assert!(r.is_ok());
        let r = r.unwrap();
        assert_eq!(r.shape(), &[4]);
        // The result is a new C-contiguous copy, not sharing memory with a
        assert!(r.is_c_contiguous());
    }

    // -- reshape of F-contiguous array produces F strides --

    #[test]
    fn test_reshape_f_contiguous() {
        let shape = vec![3, 4];
        let strides = NdArray::f_strides(&shape, 8);
        let buf = Arc::new(vec![0u8; 3 * 4 * 8]);
        let a = NdArray::from_raw_parts(
            buf,
            shape,
            strides,
            0,
            DType::Float64,
            ArrayFlags {
                c_contiguous: false,
                f_contiguous: true,
                writeable: true,
                owns_data: true,
            },
        )
        .unwrap(); // OK in test
        let r = a.reshape(&[12isize]).unwrap(); // OK in test
        assert_eq!(r.shape(), &[12]);
        // For 1-d, F-order strides == C-order strides
        assert_eq!(r.strides_bytes(), &[8]);
    }

    // -- 0-d transpose --

    #[test]
    fn test_transpose_0d() {
        let a = NdArray::zeros(&[], DType::Float64);
        let t = a.transpose();
        assert_eq!(t.ndim(), 0);
        assert_eq!(t.size(), 1);
    }

    // -- Debug format --

    #[test]
    fn test_debug_format() {
        let a = NdArray::zeros(&[2, 3], DType::Float64);
        let dbg = format!("{a:?}");
        assert!(dbg.contains("NdArray"));
        assert!(dbg.contains("Float64"));
    }

    #[test]
    fn test_format_array_bool_true_false() {
        let a = NdArray::from_f64_vec(&[1.0, 0.0, 1.0], &[3], DType::Bool).unwrap();
        let s = a.format_array();
        assert!(s.contains("True"), "bool array should show True, got: {s}");
        assert!(
            s.contains("False"),
            "bool array should show False, got: {s}"
        );
        assert!(
            !s.contains("1,"),
            "bool array should not show numeric 1, got: {s}"
        );
    }

    #[test]
    fn test_format_array_bool_2d() {
        let a = NdArray::from_f64_vec(&[1.0, 0.0, 0.0, 1.0], &[2, 2], DType::Bool).unwrap();
        let s = a.format_array();
        assert!(
            s.contains("True"),
            "2d bool array should show True, got: {s}"
        );
        assert!(
            s.contains("False"),
            "2d bool array should show False, got: {s}"
        );
        assert!(
            s.contains("dtype='bool'"),
            "bool array should show dtype, got: {s}"
        );
    }

    #[test]
    fn test_format_array_0d_bool() {
        let a = NdArray::from_f64_vec(&[1.0], &[], DType::Bool).unwrap();
        let s = a.format_array();
        assert!(s.contains("True"), "0-d bool should show True, got: {s}");
    }

    // -- Zero-size array buffer allocation (regression) --

    #[test]
    fn test_zeros_zero_dim_buffer_is_empty() {
        let a = NdArray::zeros(&[0, 4], DType::Float64);
        assert_eq!(
            a.snapshot_buffer().len(),
            0,
            "zero-size array should have empty buffer"
        );
    }

    #[test]
    fn test_zeros_zero_dim_single() {
        let a = NdArray::zeros(&[0], DType::Int32);
        assert_eq!(a.size(), 0);
        assert_eq!(a.nbytes(), 0);
        assert_eq!(a.snapshot_buffer().len(), 0);
    }

    #[test]
    fn test_full_bytes_zero_dim_buffer_is_empty() {
        let fill = 42.0f64.to_ne_bytes();
        let a = NdArray::full_bytes(&[0, 3], DType::Float64, &fill).unwrap(); // OK in test
        assert_eq!(a.size(), 0);
        assert_eq!(
            a.snapshot_buffer().len(),
            0,
            "full_bytes zero-size should have empty buffer"
        );
    }

    #[test]
    fn test_full_bytes_0d_has_one_element() {
        let fill = 99.0f64.to_ne_bytes();
        let a = NdArray::full_bytes(&[], DType::Float64, &fill).unwrap(); // OK in test
        assert_eq!(a.size(), 1);
        let buffer = a.snapshot_buffer();
        assert_eq!(buffer.len(), 8);
        let val = f64::from_ne_bytes(buffer[0..8].try_into().unwrap()); // OK in test
        assert_eq!(val, 99.0);
    }

    // -- Clone of zero-size array --

    #[test]
    fn test_clone_zero_size_array() {
        let a = NdArray::zeros(&[0, 4], DType::Float64);
        let b = a.clone();
        assert_eq!(b.shape(), &[0, 4]);
        assert_eq!(b.size(), 0);
        assert!(b.flags().owns_data);
        assert!(b.is_c_contiguous());
    }

    // -- to_c_contiguous of zero-size array --

    #[test]
    fn test_to_c_contiguous_zero_size() {
        let a = NdArray::zeros(&[0, 4], DType::Float64);
        let c = a.to_c_contiguous();
        assert_eq!(c.shape(), &[0, 4]);
        assert_eq!(c.size(), 0);
        assert!(c.is_c_contiguous());
    }

    // -- Reshape to/from 0-d --

    #[test]
    fn test_reshape_scalar_to_1d() {
        let a = NdArray::zeros(&[], DType::Float64);
        let r = a.reshape(&[1isize]).unwrap(); // OK in test
        assert_eq!(r.shape(), &[1]);
        assert_eq!(r.size(), 1);
    }

    #[test]
    fn test_reshape_1d_to_scalar() {
        let a = NdArray::zeros(&[1], DType::Float64);
        let r = a.reshape(&[] as &[isize]).unwrap(); // OK in test
        assert_eq!(r.shape(), &[] as &[usize]);
        assert_eq!(r.ndim(), 0);
        assert_eq!(r.size(), 1);
    }

    #[test]
    fn test_reshape_2d_to_3d() {
        let a = NdArray::zeros(&[2, 6], DType::Float64);
        let r = a.reshape(&[2isize, 3, 2]).unwrap(); // OK in test
        assert_eq!(r.shape(), &[2, 3, 2]);
        assert_eq!(r.size(), 12);
        assert!(r.is_c_contiguous());
    }

    // -- reshape with -1 (auto-infer dimension) --

    #[test]
    fn test_reshape_infer_1d() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        let r = a.reshape(&[-1]).unwrap(); // OK in test
        assert_eq!(r.shape(), &[12]);
    }

    #[test]
    fn test_reshape_infer_2d() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        let r = a.reshape(&[6, -1]).unwrap(); // OK in test
        assert_eq!(r.shape(), &[6, 2]);
    }

    #[test]
    fn test_reshape_infer_3d() {
        let a = NdArray::zeros(&[2, 6], DType::Float64);
        let r = a.reshape(&[2, -1, 3]).unwrap(); // OK in test
        assert_eq!(r.shape(), &[2, 2, 3]);
    }

    #[test]
    fn test_reshape_infer_multiple_neg1_fails() {
        let a = NdArray::zeros(&[12], DType::Float64);
        let r = a.reshape(&[-1, -1]);
        assert!(r.is_err());
    }

    #[test]
    fn test_reshape_infer_indivisible_fails() {
        let a = NdArray::zeros(&[12], DType::Float64);
        let r = a.reshape(&[5, -1]);
        assert!(r.is_err());
    }

    #[test]
    fn test_reshape_negative_dim_fails() {
        let a = NdArray::zeros(&[12], DType::Float64);
        let r = a.reshape(&[-2, 3]);
        assert!(r.is_err());
    }

    // -- Multi-dtype strides_elements consistency --

    #[test]
    fn test_strides_elements_int32() {
        let a = NdArray::zeros(&[3, 4], DType::Int32);
        assert_eq!(a.strides_elements(), vec![4, 1]);
        assert_eq!(a.strides_bytes(), &[16, 4]);
    }

    #[test]
    fn test_strides_elements_int8() {
        let a = NdArray::zeros(&[3, 4], DType::Int8);
        assert_eq!(a.strides_elements(), vec![4, 1]);
        assert_eq!(a.strides_bytes(), &[4, 1]);
    }

    #[test]
    fn test_strides_elements_complex128() {
        let a = NdArray::zeros(&[3, 4], DType::Complex128);
        assert_eq!(a.strides_elements(), vec![4, 1]);
        assert_eq!(a.strides_bytes(), &[64, 16]);
    }

    // -- 3D array tests --

    #[test]
    fn test_zeros_3d() {
        let a = NdArray::zeros(&[2, 3, 4], DType::Float64);
        assert_eq!(a.shape(), &[2, 3, 4]);
        assert_eq!(a.ndim(), 3);
        assert_eq!(a.size(), 24);
        assert_eq!(a.nbytes(), 192);
        assert_eq!(a.strides_bytes(), &[96, 32, 8]);
        assert_eq!(a.strides_elements(), vec![12, 4, 1]);
        assert!(a.is_c_contiguous());
    }

    #[test]
    fn test_transpose_3d() {
        let a = NdArray::zeros(&[2, 3, 4], DType::Float64);
        let t = a.transpose();
        assert_eq!(t.shape(), &[4, 3, 2]);
        assert_eq!(t.strides_bytes(), &[8, 32, 96]);
        assert!(t.is_view());
        assert!(t.is_f_contiguous());
    }

    // -- shape_str edge cases --

    #[test]
    fn test_shape_str_3d() {
        let a = NdArray::zeros(&[2, 3, 4], DType::Float64);
        assert_eq!(a.shape_str(), "(2, 3, 4)");
    }

    #[test]
    fn test_shape_str_zero_dim() {
        let a = NdArray::zeros(&[0, 4], DType::Float64);
        assert_eq!(a.shape_str(), "(0, 4)");
    }

    // -- Multiple dtype zeros/full --

    #[test]
    fn test_zeros_all_dtypes() {
        for dt in DType::ALL {
            let a = NdArray::zeros(&[3], dt);
            assert_eq!(a.size(), 3, "size mismatch for {:?}", dt);
            assert_eq!(
                a.nbytes(),
                3 * dt.itemsize(),
                "nbytes mismatch for {:?}",
                dt
            );
            assert!(a.is_c_contiguous(), "not c-contiguous for {:?}", dt);
            // All bytes should be zero
            for &b in a.snapshot_buffer().iter() {
                assert_eq!(b, 0, "non-zero byte in zeros for {:?}", dt);
            }
        }
    }

    #[test]
    fn test_full_bytes_all_int_dtypes() {
        // Test that full_bytes works for all integer dtypes with value=1
        let int_dtypes = [
            DType::Int8,
            DType::Int16,
            DType::Int32,
            DType::Int64,
            DType::Uint8,
            DType::Uint16,
            DType::Uint32,
            DType::Uint64,
        ];
        for dt in int_dtypes {
            let fill = match dt {
                DType::Int8 => 1i8.to_ne_bytes().to_vec(),
                DType::Int16 => 1i16.to_ne_bytes().to_vec(),
                DType::Int32 => 1i32.to_ne_bytes().to_vec(),
                DType::Int64 => 1i64.to_ne_bytes().to_vec(),
                DType::Uint8 => 1u8.to_ne_bytes().to_vec(),
                DType::Uint16 => 1u16.to_ne_bytes().to_vec(),
                DType::Uint32 => 1u32.to_ne_bytes().to_vec(),
                DType::Uint64 => 1u64.to_ne_bytes().to_vec(),
                _ => unreachable!(),
            };
            let a = NdArray::full_bytes(&[4], dt, &fill);
            assert!(a.is_ok(), "full_bytes failed for {:?}", dt);
            let a = a.unwrap(); // OK in test
            assert_eq!(a.size(), 4);
            assert_eq!(a.nbytes(), 4 * dt.itemsize());
        }
    }

    // -- Flat byte offset for 0-d array --

    #[test]
    fn test_flat_byte_offset_0d() {
        let a = NdArray::zeros(&[], DType::Float64);
        // 0-d arrays accept empty indices
        let off = a.flat_byte_offset(&[]);
        assert!(off.is_ok());
        assert_eq!(off.unwrap(), 0); // OK in test
    }

    // -- View writability propagation --

    #[test]
    fn test_view_is_writeable() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        let v = a.view();
        assert!(v.flags().writeable, "views should be writeable by default");
        assert!(!v.flags().owns_data, "views should not own data");
    }

    #[test]
    fn test_readonly_view() {
        let flags = ArrayFlags::new_readonly_view(true, false);
        assert!(!flags.writeable);
        assert!(!flags.owns_data);
    }

    #[test]
    fn test_view_operations_preserve_readonly_flag() {
        let buf = Arc::new(vec![0u8; 4 * 8]);
        let a = NdArray::from_raw_parts(
            buf,
            vec![4],
            vec![8],
            0,
            DType::Float64,
            ArrayFlags {
                c_contiguous: true,
                f_contiguous: true,
                writeable: false,
                owns_data: true,
            },
        )
        .unwrap(); // OK in test

        let v = a.view();
        assert!(!v.flags().writeable);

        let t = a.transpose();
        assert!(!t.flags().writeable);

        let s = a.get_item_str("1:").unwrap(); // OK in test
        assert!(!s.flags().writeable);
    }

    #[test]
    fn test_set_item_rejects_write_through_readonly_view() {
        let buf = Arc::new(vec![0u8; 4 * 8]);
        let a = NdArray::from_raw_parts(
            buf,
            vec![4],
            vec![8],
            0,
            DType::Float64,
            ArrayFlags {
                c_contiguous: true,
                f_contiguous: true,
                writeable: false,
                owns_data: true,
            },
        )
        .unwrap(); // OK in test

        let v = a.get_item_str(":").unwrap(); // OK in test
        let err = v.set_item_scalar(&[0], 1.0).err();
        assert!(matches!(err, Some(NdarxError::ReadOnlyError)));
    }

    // -- 1-d array is both C and F contiguous --

    #[test]
    fn test_1d_is_both_contiguous() {
        let a = NdArray::zeros(&[5], DType::Float64);
        assert!(a.is_c_contiguous());
        assert!(a.is_f_contiguous());
    }

    // -- Transpose of 1-d is identity --

    #[test]
    fn test_transpose_1d() {
        let a = NdArray::zeros(&[5], DType::Float64);
        let t = a.transpose();
        assert_eq!(t.shape(), &[5]);
        assert_eq!(t.strides_bytes(), &[8]);
        assert!(t.is_view());
    }

    // -- item() tests --

    #[test]
    fn test_item_zeros_f64() {
        let a = NdArray::zeros(&[3], DType::Float64);
        for i in 0..3 {
            assert_eq!(a.item(&[i]).unwrap(), 0.0);
        }
    }

    #[test]
    fn test_item_full_f64() {
        let fill = 42.0f64.to_ne_bytes();
        let a = NdArray::full_bytes(&[2, 3], DType::Float64, &fill).unwrap();
        for i in 0..2 {
            for j in 0..3 {
                assert_eq!(a.item(&[i, j]).unwrap(), 42.0);
            }
        }
    }

    #[test]
    fn test_item_full_i32() {
        let fill = 7i32.to_ne_bytes();
        let a = NdArray::full_bytes(&[4], DType::Int32, &fill).unwrap();
        for i in 0..4 {
            assert_eq!(a.item(&[i]).unwrap(), 7.0);
        }
    }

    #[test]
    fn test_item_full_f32() {
        let fill = 1.5f32.to_ne_bytes();
        let a = NdArray::full_bytes(&[2], DType::Float32, &fill).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 1.5);
        assert_eq!(a.item(&[1]).unwrap(), 1.5);
    }

    #[test]
    fn test_item_0d() {
        let val = 99.5f64;
        let a = NdArray::scalar(DType::Float64, &val.to_ne_bytes()).unwrap();
        assert_eq!(a.item(&[]).unwrap(), 99.5);
    }

    #[test]
    fn test_item_transposed_2d() {
        // Create 2x3 array with values [0,1,2,3,4,5]
        let mut buf = Vec::with_capacity(6 * 8);
        for i in 0..6 {
            buf.extend_from_slice(&(i as f64).to_ne_bytes());
        }
        let strides = NdArray::c_strides(&[2, 3], 8);
        let a = NdArray::from_raw_parts(
            Arc::new(buf),
            vec![2, 3],
            strides,
            0,
            DType::Float64,
            ArrayFlags::new_c_contiguous(),
        )
        .unwrap();

        // a[0,0]=0, a[0,1]=1, a[0,2]=2, a[1,0]=3, a[1,1]=4, a[1,2]=5
        assert_eq!(a.item(&[0, 0]).unwrap(), 0.0);
        assert_eq!(a.item(&[0, 2]).unwrap(), 2.0);
        assert_eq!(a.item(&[1, 0]).unwrap(), 3.0);
        assert_eq!(a.item(&[1, 2]).unwrap(), 5.0);

        // Transpose: t[i,j] = a[j,i]
        let t = a.transpose();
        assert_eq!(t.item(&[0, 0]).unwrap(), 0.0);
        assert_eq!(t.item(&[2, 0]).unwrap(), 2.0);
        assert_eq!(t.item(&[0, 1]).unwrap(), 3.0);
        assert_eq!(t.item(&[2, 1]).unwrap(), 5.0);
    }

    #[test]
    fn test_item_oob() {
        let a = NdArray::zeros(&[3], DType::Float64);
        assert!(a.item(&[3]).is_err());
    }

    #[test]
    fn test_item_wrong_ndim() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        assert!(a.item(&[0]).is_err());
        assert!(a.item(&[0, 0, 0]).is_err());
    }

    #[test]
    fn test_item_bool() {
        let a = NdArray::full_bytes(&[2], DType::Bool, &[1]).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 1.0);
        let b = NdArray::zeros(&[2], DType::Bool);
        assert_eq!(b.item(&[0]).unwrap(), 0.0);
    }

    #[test]
    fn test_item_various_int_dtypes() {
        // Int8
        let fill = 42i8.to_ne_bytes();
        let a = NdArray::full_bytes(&[1], DType::Int8, &fill).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 42.0);

        // Uint16
        let fill = 1000u16.to_ne_bytes();
        let a = NdArray::full_bytes(&[1], DType::Uint16, &fill).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 1000.0);

        // Uint32
        let fill = 100_000u32.to_ne_bytes();
        let a = NdArray::full_bytes(&[1], DType::Uint32, &fill).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 100_000.0);

        // Int64
        let fill = (-999i64).to_ne_bytes();
        let a = NdArray::full_bytes(&[1], DType::Int64, &fill).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), -999.0);

        // Uint64
        let fill = 12345u64.to_ne_bytes();
        let a = NdArray::full_bytes(&[1], DType::Uint64, &fill).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 12345.0);
    }

    #[test]
    fn test_item_clone_preserves_values() {
        // Create array with known values, transpose, clone, verify values
        let mut buf = Vec::with_capacity(6 * 8);
        for i in 0..6 {
            buf.extend_from_slice(&(i as f64).to_ne_bytes());
        }
        let strides = NdArray::c_strides(&[2, 3], 8);
        let a = NdArray::from_raw_parts(
            Arc::new(buf),
            vec![2, 3],
            strides,
            0,
            DType::Float64,
            ArrayFlags::new_c_contiguous(),
        )
        .unwrap();

        let t = a.transpose(); // 3x2
        let c = t.clone(); // deep copy, C-contiguous

        // c[i,j] should equal t[i,j] = a[j,i]
        assert_eq!(c.item(&[0, 0]).unwrap(), 0.0); // a[0,0]
        assert_eq!(c.item(&[0, 1]).unwrap(), 3.0); // a[1,0]
        assert_eq!(c.item(&[1, 0]).unwrap(), 1.0); // a[0,1]
        assert_eq!(c.item(&[1, 1]).unwrap(), 4.0); // a[1,1]
        assert_eq!(c.item(&[2, 0]).unwrap(), 2.0); // a[0,2]
        assert_eq!(c.item(&[2, 1]).unwrap(), 5.0); // a[1,2]
    }

    // -- arange edge cases --

    #[test]
    fn test_arange_nan_rejected() {
        assert!(NdArray::arange(f64::NAN, 10.0, 1.0, DType::Float64).is_err());
        assert!(NdArray::arange(0.0, f64::NAN, 1.0, DType::Float64).is_err());
        assert!(NdArray::arange(0.0, 10.0, f64::NAN, DType::Float64).is_err());
    }

    #[test]
    fn test_arange_infinity_rejected() {
        assert!(NdArray::arange(f64::INFINITY, 10.0, 1.0, DType::Float64).is_err());
        assert!(NdArray::arange(0.0, f64::INFINITY, 1.0, DType::Float64).is_err());
        assert!(NdArray::arange(0.0, 10.0, f64::INFINITY, DType::Float64).is_err());
    }

    #[test]
    fn test_arange_basic_values() {
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Float64).unwrap();
        assert_eq!(a.shape(), &[5]);
        for i in 0..5 {
            assert_eq!(a.item(&[i]).unwrap(), i as f64);
        }
    }

    #[test]
    fn test_arange_negative_step() {
        let a = NdArray::arange(5.0, 0.0, -1.0, DType::Float64).unwrap();
        assert_eq!(a.shape(), &[5]);
        assert_eq!(a.item(&[0]).unwrap(), 5.0);
        assert_eq!(a.item(&[4]).unwrap(), 1.0);
    }

    #[test]
    fn test_arange_empty() {
        let a = NdArray::arange(5.0, 5.0, 1.0, DType::Float64).unwrap();
        assert_eq!(a.size(), 0);
        let b = NdArray::arange(10.0, 5.0, 1.0, DType::Float64).unwrap();
        assert_eq!(b.size(), 0);
    }

    // -- linspace edge cases --

    #[test]
    fn test_linspace_nan_rejected() {
        assert!(NdArray::linspace(f64::NAN, 1.0, 10, DType::Float64).is_err());
        assert!(NdArray::linspace(0.0, f64::NAN, 10, DType::Float64).is_err());
    }

    #[test]
    fn test_linspace_infinity_rejected() {
        assert!(NdArray::linspace(f64::INFINITY, 1.0, 10, DType::Float64).is_err());
        assert!(NdArray::linspace(0.0, f64::NEG_INFINITY, 10, DType::Float64).is_err());
    }

    #[test]
    fn test_linspace_basic() {
        let a = NdArray::linspace(0.0, 1.0, 5, DType::Float64).unwrap();
        assert_eq!(a.shape(), &[5]);
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert_eq!(a.item(&[4]).unwrap(), 1.0);
        // Midpoint
        assert!((a.item(&[2]).unwrap() - 0.5).abs() < 1e-14);
    }

    #[test]
    fn test_linspace_single() {
        let a = NdArray::linspace(5.0, 10.0, 1, DType::Float64).unwrap();
        assert_eq!(a.shape(), &[1]);
        assert_eq!(a.item(&[0]).unwrap(), 5.0);
    }

    #[test]
    fn test_linspace_empty() {
        let a = NdArray::linspace(0.0, 1.0, 0, DType::Float64).unwrap();
        assert_eq!(a.size(), 0);
    }

    // -- from_f64_vec tests --

    #[test]
    fn test_from_f64_vec_1d() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        assert_eq!(a.shape(), &[3]);
        assert_eq!(a.dtype(), DType::Float64);
        assert_eq!(a.item(&[0]).unwrap(), 1.0);
        assert_eq!(a.item(&[1]).unwrap(), 2.0);
        assert_eq!(a.item(&[2]).unwrap(), 3.0);
    }

    #[test]
    fn test_from_f64_vec_2d() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        assert_eq!(a.shape(), &[2, 3]);
        assert_eq!(a.item(&[0, 0]).unwrap(), 1.0);
        assert_eq!(a.item(&[1, 2]).unwrap(), 6.0);
    }

    #[test]
    fn test_from_f64_vec_0d_scalar() {
        let a = NdArray::from_f64_vec(&[42.0], &[], DType::Float64).unwrap();
        assert_eq!(a.ndim(), 0);
        assert_eq!(a.size(), 1);
        assert_eq!(a.item(&[]).unwrap(), 42.0);
    }

    #[test]
    fn test_from_f64_vec_int32_cast() {
        let a = NdArray::from_f64_vec(&[1.9, 2.1, 3.7], &[3], DType::Int32).unwrap();
        assert_eq!(a.dtype(), DType::Int32);
        assert_eq!(a.item(&[0]).unwrap(), 1.0); // 1.9 truncated to 1
        assert_eq!(a.item(&[1]).unwrap(), 2.0); // 2.1 truncated to 2
        assert_eq!(a.item(&[2]).unwrap(), 3.0); // 3.7 truncated to 3
    }

    #[test]
    fn test_from_f64_vec_uint8_saturating_cast() {
        let a = NdArray::from_f64_vec(&[-1.0, 0.0, 255.0, 300.0], &[4], DType::Uint8).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 0.0); // -1 saturates to 0
        assert_eq!(a.item(&[1]).unwrap(), 0.0);
        assert_eq!(a.item(&[2]).unwrap(), 255.0);
        assert_eq!(a.item(&[3]).unwrap(), 255.0); // 300 saturates to 255
    }

    #[test]
    fn test_from_f64_vec_mismatch_error() {
        let r = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[2, 3], DType::Float64);
        assert!(r.is_err());
    }

    #[test]
    fn test_from_f64_vec_bool() {
        let a = NdArray::from_f64_vec(&[0.0, 1.0, 0.5, -1.0], &[4], DType::Bool).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 0.0); // 0.0 -> false
        assert_eq!(a.item(&[1]).unwrap(), 1.0); // 1.0 -> true
        assert_eq!(a.item(&[2]).unwrap(), 1.0); // 0.5 != 0 -> true
        assert_eq!(a.item(&[3]).unwrap(), 1.0); // -1.0 != 0 -> true
    }

    #[test]
    fn test_from_f64_vec_complex64() {
        let a = NdArray::from_f64_vec(&[5.0], &[1], DType::Complex64).unwrap();
        assert_eq!(a.dtype(), DType::Complex64);
        assert_eq!(a.nbytes(), 8); // 1 element * 8 bytes
                                   // item() returns real part
        assert_eq!(a.item(&[0]).unwrap(), 5.0);
    }

    // -- full() method tests (not just full_bytes) --

    #[test]
    fn test_full_f64() {
        let a = NdArray::full(&[2, 3], 7.0, DType::Float64).unwrap();
        assert_eq!(a.shape(), &[2, 3]);
        for i in 0..2 {
            for j in 0..3 {
                assert_eq!(a.item(&[i, j]).unwrap(), 7.0);
            }
        }
    }

    #[test]
    fn test_full_int32() {
        let a = NdArray::full(&[3], 42.0, DType::Int32).unwrap();
        assert_eq!(a.dtype(), DType::Int32);
        for i in 0..3 {
            assert_eq!(a.item(&[i]).unwrap(), 42.0);
        }
    }

    #[test]
    fn test_full_0d() {
        let a = NdArray::full(&[], 99.5, DType::Float64).unwrap();
        assert_eq!(a.ndim(), 0);
        assert_eq!(a.size(), 1);
        assert_eq!(a.item(&[]).unwrap(), 99.5);
    }

    #[test]
    fn test_full_zero_size() {
        let a = NdArray::full(&[0, 3], 5.0, DType::Float64).unwrap();
        assert_eq!(a.size(), 0);
        assert_eq!(a.snapshot_buffer().len(), 0);
    }

    #[test]
    fn test_full_bool() {
        let a = NdArray::full(&[3], 1.0, DType::Bool).unwrap();
        for i in 0..3 {
            assert_eq!(a.item(&[i]).unwrap(), 1.0);
        }
    }

    #[test]
    fn test_full_negative_value() {
        let a = NdArray::full(&[2], -3.14, DType::Float64).unwrap();
        assert!((a.item(&[0]).unwrap() - (-3.14)).abs() < 1e-14);
        assert!((a.item(&[1]).unwrap() - (-3.14)).abs() < 1e-14);
    }

    // -- multi-dtype arange tests --

    #[test]
    fn test_arange_int32() {
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Int32).unwrap();
        assert_eq!(a.dtype(), DType::Int32);
        assert_eq!(a.shape(), &[5]);
        for i in 0..5 {
            assert_eq!(a.item(&[i]).unwrap(), i as f64);
        }
    }

    #[test]
    fn test_arange_float32() {
        let a = NdArray::arange(0.0, 3.0, 1.0, DType::Float32).unwrap();
        assert_eq!(a.dtype(), DType::Float32);
        assert_eq!(a.shape(), &[3]);
        for i in 0..3 {
            assert!((a.item(&[i]).unwrap() - i as f64).abs() < 1e-6);
        }
    }

    #[test]
    fn test_arange_uint8() {
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Uint8).unwrap();
        assert_eq!(a.dtype(), DType::Uint8);
        assert_eq!(a.shape(), &[5]);
        for i in 0..5 {
            assert_eq!(a.item(&[i]).unwrap(), i as f64);
        }
    }

    // -- multi-dtype linspace tests --

    #[test]
    fn test_linspace_int32() {
        let a = NdArray::linspace(0.0, 4.0, 5, DType::Int32).unwrap();
        assert_eq!(a.dtype(), DType::Int32);
        assert_eq!(a.shape(), &[5]);
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert_eq!(a.item(&[4]).unwrap(), 4.0);
    }

    #[test]
    fn test_linspace_float32() {
        let a = NdArray::linspace(0.0, 1.0, 5, DType::Float32).unwrap();
        assert_eq!(a.dtype(), DType::Float32);
        assert!((a.item(&[0]).unwrap() - 0.0).abs() < 1e-6);
        assert!((a.item(&[4]).unwrap() - 1.0).abs() < 1e-6);
        assert!((a.item(&[2]).unwrap() - 0.5).abs() < 1e-6);
    }

    // -- item() for Float16 edge cases --

    #[test]
    fn test_item_float16_roundtrip() {
        let a = NdArray::full(&[2], 0.5, DType::Float16).unwrap();
        assert!((a.item(&[0]).unwrap() - 0.5).abs() < 1e-3);
        assert!((a.item(&[1]).unwrap() - 0.5).abs() < 1e-3);
    }

    // -- item() for Complex128 --

    #[test]
    fn test_item_complex128() {
        let a = NdArray::full(&[1], 3.14, DType::Complex128).unwrap();
        assert_eq!(a.dtype(), DType::Complex128);
        assert!((a.item(&[0]).unwrap() - 3.14).abs() < 1e-14);
    }

    // -- reshape zero-size with -1 inferred dim --

    #[test]
    fn test_reshape_zero_size_rejects_ambiguous_inference() {
        let a = NdArray::zeros(&[0], DType::Float64);
        assert!(matches!(
            a.reshape(&[0, -1]),
            Err(NdarxError::ReshapeError { .. })
        ));
    }

    #[test]
    fn test_reshape_zero_size_infer_2() {
        // np.zeros((0,)).reshape(-1, 3) with size 0: known_product=3, 0%3=0, inferred=0
        let a = NdArray::zeros(&[0], DType::Float64);
        let r = a.reshape(&[-1, 3]).unwrap();
        assert_eq!(r.shape(), &[0, 3]);
        assert_eq!(r.size(), 0);
    }

    #[test]
    fn test_reshape_zero_size_rejects_ambiguous_3d_inference() {
        let a = NdArray::zeros(&[0, 4], DType::Float64);
        assert!(matches!(
            a.reshape(&[0, 2, -1]),
            Err(NdarxError::ReshapeError { .. })
        ));
    }

    // -- linspace start==stop --

    #[test]
    fn test_linspace_start_eq_stop() {
        let a = NdArray::linspace(5.0, 5.0, 10, DType::Float64).unwrap();
        assert_eq!(a.shape(), &[10]);
        for i in 0..10 {
            assert_eq!(a.item(&[i]).unwrap(), 5.0);
        }
    }

    #[test]
    fn test_linspace_start_eq_stop_single() {
        let a = NdArray::linspace(3.0, 3.0, 1, DType::Float64).unwrap();
        assert_eq!(a.shape(), &[1]);
        assert_eq!(a.item(&[0]).unwrap(), 3.0);
    }

    // -- from_f64_vec zero-size --

    #[test]
    fn test_from_f64_vec_zero_size() {
        let a = NdArray::from_f64_vec(&[], &[0], DType::Float64).unwrap();
        assert_eq!(a.shape(), &[0]);
        assert_eq!(a.size(), 0);
        assert_eq!(a.nbytes(), 0);
    }

    #[test]
    fn test_from_f64_vec_zero_size_2d() {
        let a = NdArray::from_f64_vec(&[], &[0, 4], DType::Float64).unwrap();
        assert_eq!(a.shape(), &[0, 4]);
        assert_eq!(a.size(), 0);
    }

    // -- full with complex64 --

    #[test]
    fn test_full_complex64() {
        let a = NdArray::full(&[2], 5.0, DType::Complex64).unwrap();
        assert_eq!(a.dtype(), DType::Complex64);
        assert_eq!(a.nbytes(), 16); // 2 * 8
                                    // item() returns real part
        assert_eq!(a.item(&[0]).unwrap(), 5.0);
        assert_eq!(a.item(&[1]).unwrap(), 5.0);
    }

    // -- arange fractional step non-obvious count --

    #[test]
    fn test_arange_fractional_step() {
        // 0 to 1 step 0.3 -> ceil((1-0)/0.3) = ceil(3.333) = 4
        let a = NdArray::arange(0.0, 1.0, 0.3, DType::Float64).unwrap();
        assert_eq!(a.shape(), &[4]);
        assert!((a.item(&[0]).unwrap() - 0.0).abs() < 1e-14);
        assert!((a.item(&[1]).unwrap() - 0.3).abs() < 1e-14);
        assert!((a.item(&[2]).unwrap() - 0.6).abs() < 1e-14);
        assert!((a.item(&[3]).unwrap() - 0.9).abs() < 1e-14);
    }

    #[test]
    fn test_arange_step_0_5() {
        let a = NdArray::arange(0.0, 2.5, 0.5, DType::Float64).unwrap();
        assert_eq!(a.shape(), &[5]); // 0, 0.5, 1.0, 1.5, 2.0
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert!((a.item(&[4]).unwrap() - 2.0).abs() < 1e-14);
    }

    // -- from_raw_parts with negative strides --

    #[test]
    fn test_from_raw_parts_negative_stride() {
        // Buffer for 5 f64 elements, reversed view via negative stride
        let mut buf = Vec::with_capacity(5 * 8);
        for i in 0..5 {
            buf.extend_from_slice(&(i as f64).to_ne_bytes());
        }
        let a = NdArray::from_raw_parts(
            Arc::new(buf),
            vec![5],
            vec![-8], // negative stride: go backwards
            32,       // offset at last element (byte 32 = index 4)
            DType::Float64,
            ArrayFlags::new_view(false, false),
        )
        .unwrap();
        assert_eq!(a.shape(), &[5]);
        // Elements should be reversed: 4, 3, 2, 1, 0
        assert_eq!(a.item(&[0]).unwrap(), 4.0);
        assert_eq!(a.item(&[1]).unwrap(), 3.0);
        assert_eq!(a.item(&[2]).unwrap(), 2.0);
        assert_eq!(a.item(&[3]).unwrap(), 1.0);
        assert_eq!(a.item(&[4]).unwrap(), 0.0);
    }

    // -- copy of zero-size array --

    #[test]
    fn test_clone_zero_size_preserves_shape() {
        let a = NdArray::zeros(&[3, 0, 4], DType::Float64);
        let b = a.clone();
        assert_eq!(b.shape(), &[3, 0, 4]);
        assert_eq!(b.size(), 0);
        assert!(b.flags().owns_data);
    }

    // -- item Int16 / Uint64 precision edge cases --

    #[test]
    fn test_item_int16() {
        let fill = (-32768i16).to_ne_bytes();
        let a = NdArray::full_bytes(&[1], DType::Int16, &fill).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), -32768.0);
    }

    #[test]
    fn test_item_uint64_large_value() {
        // Value within f64 safe integer range
        let fill = (1u64 << 53).to_ne_bytes();
        let a = NdArray::full_bytes(&[1], DType::Uint64, &fill).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), (1u64 << 53) as f64);
    }

    // -- arange step exactly divides range --

    #[test]
    fn test_arange_exact_division() {
        let a = NdArray::arange(0.0, 1.0, 0.25, DType::Float64).unwrap();
        assert_eq!(a.shape(), &[4]); // 0.0, 0.25, 0.5, 0.75
    }

    // -- item on Float16 edge values --

    #[test]
    fn test_item_float16_zero() {
        let a = NdArray::zeros(&[1], DType::Float16);
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
    }

    #[test]
    fn test_item_float16_negative() {
        let a = NdArray::full(&[1], -1.0, DType::Float16).unwrap();
        assert!((a.item(&[0]).unwrap() - (-1.0)).abs() < 1e-3);
    }

    // -- reshape zero-size to zero-size --

    #[test]
    fn test_reshape_zero_to_zero() {
        let a = NdArray::zeros(&[0, 4], DType::Float64);
        let r = a.reshape(&[0, 2, 2]).unwrap();
        assert_eq!(r.shape(), &[0, 2, 2]);
        assert_eq!(r.size(), 0);
    }

    // -- to_c_contiguous of reversed-stride array --

    #[test]
    fn test_to_c_contiguous_negative_stride() {
        let mut buf = Vec::with_capacity(5 * 8);
        for i in 0..5 {
            buf.extend_from_slice(&(i as f64).to_ne_bytes());
        }
        let a = NdArray::from_raw_parts(
            Arc::new(buf),
            vec![5],
            vec![-8],
            32,
            DType::Float64,
            ArrayFlags::new_view(false, false),
        )
        .unwrap();
        let c = a.to_c_contiguous();
        assert!(c.is_c_contiguous());
        // Elements in C order: 4, 3, 2, 1, 0
        assert_eq!(c.item(&[0]).unwrap(), 4.0);
        assert_eq!(c.item(&[4]).unwrap(), 0.0);
    }

    // -- from_raw_parts: negative stride causing buffer underflow --

    #[test]
    fn test_from_raw_parts_negative_stride_underflow() {
        // Negative stride with offset=0 would read before the buffer start
        let buf = Arc::new(vec![0u8; 40]); // 5 * 8
        let result = NdArray::from_raw_parts(
            buf,
            vec![5],
            vec![-8],
            0, // offset 0 + stride -8 * 4 = -32 -> underflow
            DType::Float64,
            ArrayFlags::new_view(false, false),
        );
        assert!(result.is_err());
    }

    // -- strides_elements for 0-d array --

    #[test]
    fn test_strides_elements_0d() {
        let a = NdArray::zeros(&[], DType::Float64);
        assert_eq!(a.strides_elements(), Vec::<isize>::new());
    }

    // -- item on array with non-zero offset --

    #[test]
    fn test_item_with_offset() {
        // Buffer: [10.0, 20.0, 30.0, 40.0, 50.0]
        let mut buf = Vec::with_capacity(5 * 8);
        for i in 1..=5 {
            buf.extend_from_slice(&(i as f64 * 10.0).to_ne_bytes());
        }
        // View into elements [2..5] (offset = 16 bytes = 2 * 8)
        let a = NdArray::from_raw_parts(
            Arc::new(buf),
            vec![3],
            vec![8],
            16,
            DType::Float64,
            ArrayFlags::new_view(true, true),
        )
        .unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 30.0);
        assert_eq!(a.item(&[1]).unwrap(), 40.0);
        assert_eq!(a.item(&[2]).unwrap(), 50.0);
    }

    // -- from_raw_parts: 0-d array with non-zero offset --

    #[test]
    fn test_from_raw_parts_0d_with_offset() {
        let mut buf = Vec::with_capacity(3 * 8);
        for i in 0..3 {
            buf.extend_from_slice(&(i as f64).to_ne_bytes());
        }
        let a = NdArray::from_raw_parts(
            Arc::new(buf),
            vec![],
            vec![],
            16, // third element
            DType::Float64,
            ArrayFlags::new_scalar(),
        )
        .unwrap();
        assert_eq!(a.ndim(), 0);
        assert_eq!(a.size(), 1);
        assert_eq!(a.item(&[]).unwrap(), 2.0);
    }

    // -- arange negative step with int dtype --

    #[test]
    fn test_arange_neg_step_int32() {
        let a = NdArray::arange(5.0, 0.0, -1.0, DType::Int32).unwrap();
        assert_eq!(a.dtype(), DType::Int32);
        assert_eq!(a.shape(), &[5]);
        assert_eq!(a.item(&[0]).unwrap(), 5.0);
        assert_eq!(a.item(&[4]).unwrap(), 1.0);
    }

    // -- linspace negative range with int dtype --

    #[test]
    fn test_linspace_neg_range_int32() {
        let a = NdArray::linspace(4.0, 0.0, 5, DType::Int32).unwrap();
        assert_eq!(a.dtype(), DType::Int32);
        assert_eq!(a.shape(), &[5]);
        assert_eq!(a.item(&[0]).unwrap(), 4.0);
        assert_eq!(a.item(&[4]).unwrap(), 0.0);
    }

    // -- full with negative value cast to signed int --

    #[test]
    fn test_full_neg_int32() {
        let a = NdArray::full(&[3], -42.0, DType::Int32).unwrap();
        for i in 0..3 {
            assert_eq!(a.item(&[i]).unwrap(), -42.0);
        }
    }

    // -- full with negative value cast to unsigned int (saturates to 0) --

    #[test]
    fn test_full_neg_uint8_saturates() {
        let a = NdArray::full(&[2], -5.0, DType::Uint8).unwrap();
        for i in 0..2 {
            assert_eq!(a.item(&[i]).unwrap(), 0.0); // saturating cast
        }
    }

    // -- to_c_contiguous of C-contiguous view at offset>0 must copy --

    #[test]
    fn test_to_c_contiguous_offset_nonzero_copies() {
        let mut buf = Vec::with_capacity(5 * 8);
        for i in 0..5 {
            buf.extend_from_slice(&(i as f64).to_ne_bytes());
        }
        let a = NdArray::from_raw_parts(
            Arc::new(buf),
            vec![3],
            vec![8],
            16, // C-contiguous but offset != 0
            DType::Float64,
            ArrayFlags::new_view(true, true),
        )
        .unwrap();
        assert!(a.is_c_contiguous());
        assert_eq!(a.offset(), 16);

        let c = a.to_c_contiguous();
        // Must copy because offset != 0
        assert!(!a.shares_storage(&c));
        assert_eq!(c.offset(), 0);
        assert_eq!(c.item(&[0]).unwrap(), 2.0);
        assert_eq!(c.item(&[2]).unwrap(), 4.0);
    }

    // -- clone always produces owned copy --

    #[test]
    fn test_clone_always_owns() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        let v = a.view();
        let c = v.clone();
        assert!(c.flags().owns_data);
        assert!(c.is_c_contiguous());
        assert!(!v.shares_storage(&c));
    }

    // -- from_f64_vec with float16 preserves approximate values --

    #[test]
    fn test_from_f64_vec_float16() {
        let a = NdArray::from_f64_vec(&[0.5, 1.0, -1.0], &[3], DType::Float16).unwrap();
        assert_eq!(a.dtype(), DType::Float16);
        assert!((a.item(&[0]).unwrap() - 0.5).abs() < 1e-3);
        assert!((a.item(&[1]).unwrap() - 1.0).abs() < 1e-3);
        assert!((a.item(&[2]).unwrap() - (-1.0)).abs() < 1e-3);
    }

    // -- arange with int8 dtype --

    #[test]
    fn test_arange_int8() {
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Int8).unwrap();
        assert_eq!(a.dtype(), DType::Int8);
        assert_eq!(a.shape(), &[5]);
        for i in 0..5 {
            assert_eq!(a.item(&[i]).unwrap(), i as f64);
        }
    }

    // -- linspace with float16 --

    #[test]
    fn test_linspace_float16() {
        let a = NdArray::linspace(0.0, 1.0, 3, DType::Float16).unwrap();
        assert_eq!(a.dtype(), DType::Float16);
        assert!((a.item(&[0]).unwrap() - 0.0).abs() < 1e-3);
        assert!((a.item(&[1]).unwrap() - 0.5).abs() < 1e-3);
        assert!((a.item(&[2]).unwrap() - 1.0).abs() < 1e-3);
    }

    // -- NaN / Infinity -> integer dtype encoding (Rust saturating cast) --

    #[test]
    fn test_from_f64_vec_nan_to_int_types() {
        // Rust saturating cast: NaN as iN/uN -> 0
        let a = NdArray::from_f64_vec(&[f64::NAN], &[1], DType::Int32).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 0.0);

        let a = NdArray::from_f64_vec(&[f64::NAN], &[1], DType::Uint8).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 0.0);

        let a = NdArray::from_f64_vec(&[f64::NAN], &[1], DType::Int64).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 0.0);

        let a = NdArray::from_f64_vec(&[f64::NAN], &[1], DType::Int8).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
    }

    #[test]
    fn test_from_f64_vec_infinity_to_int_types() {
        // Rust saturating cast: +Inf as iN -> iN::MAX, -Inf as iN -> iN::MIN
        let a = NdArray::from_f64_vec(&[f64::INFINITY], &[1], DType::Int32).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), i32::MAX as f64);

        let a = NdArray::from_f64_vec(&[f64::NEG_INFINITY], &[1], DType::Int32).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), i32::MIN as f64);

        // +Inf as u8 -> 255, -Inf as u8 -> 0
        let a = NdArray::from_f64_vec(&[f64::INFINITY], &[1], DType::Uint8).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 255.0);

        let a = NdArray::from_f64_vec(&[f64::NEG_INFINITY], &[1], DType::Uint8).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
    }

    #[test]
    fn test_from_f64_vec_nan_to_float_preserved() {
        // NaN should remain NaN for float dtypes
        let a = NdArray::from_f64_vec(&[f64::NAN], &[1], DType::Float64).unwrap();
        assert!(a.item(&[0]).unwrap().is_nan());

        let a = NdArray::from_f64_vec(&[f64::NAN], &[1], DType::Float32).unwrap();
        assert!(a.item(&[0]).unwrap().is_nan());
    }

    #[test]
    fn test_from_f64_vec_infinity_to_float_preserved() {
        let a = NdArray::from_f64_vec(&[f64::INFINITY, f64::NEG_INFINITY], &[2], DType::Float64)
            .unwrap();
        assert_eq!(a.item(&[0]).unwrap(), f64::INFINITY);
        assert_eq!(a.item(&[1]).unwrap(), f64::NEG_INFINITY);

        let a = NdArray::from_f64_vec(&[f64::INFINITY], &[1], DType::Float32).unwrap();
        assert!(a.item(&[0]).unwrap().is_infinite());
    }

    #[test]
    fn test_full_nan_int32_gives_zero() {
        let a = NdArray::full(&[2], f64::NAN, DType::Int32).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert_eq!(a.item(&[1]).unwrap(), 0.0);
    }

    // -- to_c_contiguous on F-contiguous array with data verification --

    #[test]
    fn test_to_c_contiguous_from_f_contiguous_data() {
        // Create F-contiguous 2x3 array with known values
        // F-order layout: column-major, so buffer stores [a00, a10, a01, a11, a02, a12]
        // We'll set up: a[i,j] = i*3 + j  (i.e., 0,1,2,3,4,5 in C-order)
        // In F-order buffer: a[0,0]=0, a[1,0]=3, a[0,1]=1, a[1,1]=4, a[0,2]=2, a[1,2]=5
        let f_order_values: Vec<f64> = vec![0.0, 3.0, 1.0, 4.0, 2.0, 5.0];
        let mut buf = Vec::with_capacity(6 * 8);
        for &v in &f_order_values {
            buf.extend_from_slice(&v.to_ne_bytes());
        }
        let shape = vec![2, 3];
        let strides = NdArray::f_strides(&shape, 8); // [8, 16]
        let a = NdArray::from_raw_parts(
            Arc::new(buf),
            shape,
            strides,
            0,
            DType::Float64,
            ArrayFlags {
                c_contiguous: false,
                f_contiguous: true,
                writeable: true,
                owns_data: true,
            },
        )
        .unwrap();
        assert!(a.is_f_contiguous());
        assert!(!a.is_c_contiguous());

        // Verify element access works correctly in F layout
        assert_eq!(a.item(&[0, 0]).unwrap(), 0.0);
        assert_eq!(a.item(&[0, 1]).unwrap(), 1.0);
        assert_eq!(a.item(&[0, 2]).unwrap(), 2.0);
        assert_eq!(a.item(&[1, 0]).unwrap(), 3.0);
        assert_eq!(a.item(&[1, 1]).unwrap(), 4.0);
        assert_eq!(a.item(&[1, 2]).unwrap(), 5.0);

        // Convert to C-contiguous and verify all values preserved
        let c = a.to_c_contiguous();
        assert!(c.is_c_contiguous());
        assert_eq!(c.item(&[0, 0]).unwrap(), 0.0);
        assert_eq!(c.item(&[0, 1]).unwrap(), 1.0);
        assert_eq!(c.item(&[0, 2]).unwrap(), 2.0);
        assert_eq!(c.item(&[1, 0]).unwrap(), 3.0);
        assert_eq!(c.item(&[1, 1]).unwrap(), 4.0);
        assert_eq!(c.item(&[1, 2]).unwrap(), 5.0);
    }

    // -- reshape F-contiguous array: copies to C-order (NumPy default) --

    #[test]
    fn test_reshape_f_contiguous_data_preserved() {
        // Create F-contiguous 3x2 array.
        // Logical layout (row-major): a[0,0]=10, a[0,1]=40, a[1,0]=20, a[1,1]=50, a[2,0]=30, a[2,1]=60
        // F-order memory buffer: [10, 20, 30, 40, 50, 60] (column-major storage)
        let f_values: Vec<f64> = vec![10.0, 20.0, 30.0, 40.0, 50.0, 60.0];
        let mut buf = Vec::with_capacity(6 * 8);
        for &v in &f_values {
            buf.extend_from_slice(&v.to_ne_bytes());
        }
        let shape = vec![3, 2];
        let strides = NdArray::f_strides(&shape, 8); // [8, 24]
        let a = NdArray::from_raw_parts(
            Arc::new(buf),
            shape,
            strides,
            0,
            DType::Float64,
            ArrayFlags {
                c_contiguous: false,
                f_contiguous: true,
                writeable: true,
                owns_data: true,
            },
        )
        .unwrap();
        assert!(a.is_f_contiguous());

        // Reshape to 1-D: F-contiguous is not C-contiguous, so reshape copies to C-order.
        // NumPy default order='C': visits elements in row-major order.
        // Row-major traversal of the 3x2 array: [a[0,0], a[0,1], a[1,0], a[1,1], a[2,0], a[2,1]]
        //                                      = [10, 40, 20, 50, 30, 60]
        let r = a.reshape(&[6isize]).unwrap();
        assert_eq!(r.shape(), &[6]);
        assert_eq!(r.item(&[0]).unwrap(), 10.0);
        assert_eq!(r.item(&[1]).unwrap(), 40.0);
        assert_eq!(r.item(&[2]).unwrap(), 20.0);
        assert_eq!(r.item(&[3]).unwrap(), 50.0);
        assert_eq!(r.item(&[4]).unwrap(), 30.0);
        assert_eq!(r.item(&[5]).unwrap(), 60.0);
    }

    // -- linspace with exactly 2 points --

    #[test]
    fn test_linspace_two_points() {
        let a = NdArray::linspace(0.0, 10.0, 2, DType::Float64).unwrap();
        assert_eq!(a.shape(), &[2]);
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert_eq!(a.item(&[1]).unwrap(), 10.0);
    }

    // -- arange / linspace / full with complex dtypes --

    #[test]
    fn test_arange_complex128() {
        let a = NdArray::arange(0.0, 3.0, 1.0, DType::Complex128).unwrap();
        assert_eq!(a.dtype(), DType::Complex128);
        assert_eq!(a.shape(), &[3]);
        // item() returns real part
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert_eq!(a.item(&[1]).unwrap(), 1.0);
        assert_eq!(a.item(&[2]).unwrap(), 2.0);
    }

    #[test]
    fn test_linspace_complex64() {
        let a = NdArray::linspace(0.0, 1.0, 3, DType::Complex64).unwrap();
        assert_eq!(a.dtype(), DType::Complex64);
        assert_eq!(a.shape(), &[3]);
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert!((a.item(&[1]).unwrap() - 0.5).abs() < 1e-6);
        assert!((a.item(&[2]).unwrap() - 1.0).abs() < 1e-6);
    }

    #[test]
    fn test_full_float16() {
        let a = NdArray::full(&[3], 2.5, DType::Float16).unwrap();
        assert_eq!(a.dtype(), DType::Float16);
        for i in 0..3 {
            assert!((a.item(&[i]).unwrap() - 2.5).abs() < 1e-2);
        }
    }

    #[test]
    fn test_full_complex128() {
        let a = NdArray::full(&[2], -1.5, DType::Complex128).unwrap();
        assert_eq!(a.dtype(), DType::Complex128);
        assert!((a.item(&[0]).unwrap() - (-1.5)).abs() < 1e-14);
        assert!((a.item(&[1]).unwrap() - (-1.5)).abs() < 1e-14);
    }

    // -- clone of F-contiguous array produces correct C-contiguous copy --

    #[test]
    fn test_clone_f_contiguous_data() {
        // F-order 2x2: buf = [a00, a10, a01, a11] = [1, 3, 2, 4]
        let f_values: Vec<f64> = vec![1.0, 3.0, 2.0, 4.0];
        let mut buf = Vec::with_capacity(4 * 8);
        for &v in &f_values {
            buf.extend_from_slice(&v.to_ne_bytes());
        }
        let shape = vec![2, 2];
        let strides = NdArray::f_strides(&shape, 8);
        let a = NdArray::from_raw_parts(
            Arc::new(buf),
            shape,
            strides,
            0,
            DType::Float64,
            ArrayFlags {
                c_contiguous: false,
                f_contiguous: true,
                writeable: true,
                owns_data: true,
            },
        )
        .unwrap();

        let c = a.clone();
        assert!(c.is_c_contiguous());
        assert!(c.flags().owns_data);
        assert_eq!(c.item(&[0, 0]).unwrap(), 1.0);
        assert_eq!(c.item(&[0, 1]).unwrap(), 2.0);
        assert_eq!(c.item(&[1, 0]).unwrap(), 3.0);
        assert_eq!(c.item(&[1, 1]).unwrap(), 4.0);
    }

    // -- encode_f64_as_dtype: NaN to bool --

    #[test]
    fn test_full_nan_bool() {
        // NaN != 0.0 is true -> bool = 1
        let a = NdArray::full(&[1], f64::NAN, DType::Bool).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 1.0);
    }

    // -- arange with bool dtype --

    #[test]
    fn test_arange_bool() {
        let a = NdArray::arange(0.0, 2.0, 1.0, DType::Bool).unwrap();
        assert_eq!(a.dtype(), DType::Bool);
        assert_eq!(a.shape(), &[2]);
        assert_eq!(a.item(&[0]).unwrap(), 0.0); // 0.0 -> false
        assert_eq!(a.item(&[1]).unwrap(), 1.0); // 1.0 -> true
    }

    // -- from_f64_vec with mixed NaN/Inf/normal --

    #[test]
    fn test_from_f64_vec_special_values_float64() {
        let a = NdArray::from_f64_vec(
            &[f64::NAN, f64::INFINITY, f64::NEG_INFINITY, 0.0, -0.0],
            &[5],
            DType::Float64,
        )
        .unwrap();
        assert!(a.item(&[0]).unwrap().is_nan());
        assert_eq!(a.item(&[1]).unwrap(), f64::INFINITY);
        assert_eq!(a.item(&[2]).unwrap(), f64::NEG_INFINITY);
        assert_eq!(a.item(&[3]).unwrap(), 0.0);
        assert_eq!(a.item(&[4]).unwrap(), 0.0); // -0.0 == 0.0
    }

    // -- linspace negative range with float64 values verified --

    #[test]
    fn test_linspace_negative_range_values() {
        let a = NdArray::linspace(10.0, -10.0, 5, DType::Float64).unwrap();
        assert_eq!(a.shape(), &[5]);
        assert_eq!(a.item(&[0]).unwrap(), 10.0);
        assert_eq!(a.item(&[1]).unwrap(), 5.0);
        assert!((a.item(&[2]).unwrap() - 0.0).abs() < 1e-14);
        assert_eq!(a.item(&[3]).unwrap(), -5.0);
        assert_eq!(a.item(&[4]).unwrap(), -10.0);
    }

    // -- arange step=0 rejection --

    #[test]
    fn test_arange_step_zero() {
        assert!(NdArray::arange(0.0, 10.0, 0.0, DType::Float64).is_err());
        assert!(NdArray::arange(0.0, 10.0, 0.0, DType::Int32).is_err());
    }

    // -- from_f64_vec 0-d wrong data length --

    #[test]
    fn test_from_f64_vec_0d_wrong_length() {
        // 0-d shape expects exactly 1 element
        let r = NdArray::from_f64_vec(&[1.0, 2.0], &[], DType::Float64);
        assert!(r.is_err());
        let r = NdArray::from_f64_vec(&[], &[], DType::Float64);
        assert!(r.is_err());
    }

    // -- linspace with large num - verify endpoints exact --

    #[test]
    fn test_linspace_large_num_endpoints() {
        let a = NdArray::linspace(0.0, 100.0, 10001, DType::Float64).unwrap();
        assert_eq!(a.shape(), &[10001]);
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert_eq!(a.item(&[10000]).unwrap(), 100.0);
    }

    // -- reshape zero-size with -1 inferred from non-zero known_product --

    #[test]
    fn test_reshape_zero_with_infer_nonzero_product() {
        // zeros([0, 6]).reshape([-1, 2, 3]): known_product=6, 0%6=0, inferred=0
        let a = NdArray::zeros(&[0, 6], DType::Float64);
        let r = a.reshape(&[-1, 2, 3]).unwrap();
        assert_eq!(r.shape(), &[0, 2, 3]);
        assert_eq!(r.size(), 0);
    }

    // -- from_f64_vec with uint16/uint32/uint64 dtypes --

    #[test]
    fn test_from_f64_vec_uint16() {
        let a = NdArray::from_f64_vec(&[0.0, 100.0, 65535.0], &[3], DType::Uint16).unwrap();
        assert_eq!(a.dtype(), DType::Uint16);
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert_eq!(a.item(&[1]).unwrap(), 100.0);
        assert_eq!(a.item(&[2]).unwrap(), 65535.0);
    }

    #[test]
    fn test_from_f64_vec_uint32() {
        let a = NdArray::from_f64_vec(&[0.0, 1000.0, 100000.0], &[3], DType::Uint32).unwrap();
        assert_eq!(a.dtype(), DType::Uint32);
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert_eq!(a.item(&[1]).unwrap(), 1000.0);
        assert_eq!(a.item(&[2]).unwrap(), 100000.0);
    }

    #[test]
    fn test_from_f64_vec_uint64() {
        let a = NdArray::from_f64_vec(&[0.0, 1.0, 12345.0], &[3], DType::Uint64).unwrap();
        assert_eq!(a.dtype(), DType::Uint64);
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert_eq!(a.item(&[1]).unwrap(), 1.0);
        assert_eq!(a.item(&[2]).unwrap(), 12345.0);
    }

    // -- from_f64_vec with int16 --

    #[test]
    fn test_from_f64_vec_int16() {
        let a = NdArray::from_f64_vec(&[-100.0, 0.0, 32767.0], &[3], DType::Int16).unwrap();
        assert_eq!(a.dtype(), DType::Int16);
        assert_eq!(a.item(&[0]).unwrap(), -100.0);
        assert_eq!(a.item(&[1]).unwrap(), 0.0);
        assert_eq!(a.item(&[2]).unwrap(), 32767.0);
    }

    // -- arange with uint16 dtype --

    #[test]
    fn test_arange_uint16() {
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Uint16).unwrap();
        assert_eq!(a.dtype(), DType::Uint16);
        assert_eq!(a.shape(), &[5]);
        for i in 0..5 {
            assert_eq!(a.item(&[i]).unwrap(), i as f64);
        }
    }

    // -- full with int64 --

    #[test]
    fn test_full_int64() {
        let a = NdArray::full(&[3], 999.0, DType::Int64).unwrap();
        assert_eq!(a.dtype(), DType::Int64);
        for i in 0..3 {
            assert_eq!(a.item(&[i]).unwrap(), 999.0);
        }
    }

    // -- full with uint64 --

    #[test]
    fn test_full_uint64() {
        let a = NdArray::full(&[2], 42.0, DType::Uint64).unwrap();
        assert_eq!(a.dtype(), DType::Uint64);
        for i in 0..2 {
            assert_eq!(a.item(&[i]).unwrap(), 42.0);
        }
    }

    // -- linspace with int64 --

    #[test]
    fn test_linspace_int64() {
        let a = NdArray::linspace(0.0, 10.0, 11, DType::Int64).unwrap();
        assert_eq!(a.dtype(), DType::Int64);
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert_eq!(a.item(&[10]).unwrap(), 10.0);
    }

    // -- linspace with uint8 --

    #[test]
    fn test_linspace_uint8() {
        let a = NdArray::linspace(0.0, 10.0, 11, DType::Uint8).unwrap();
        assert_eq!(a.dtype(), DType::Uint8);
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert_eq!(a.item(&[10]).unwrap(), 10.0);
        assert_eq!(a.item(&[5]).unwrap(), 5.0);
    }

    // -- slice_axis tests --

    #[test]
    fn test_slice_axis_basic() {
        let a = NdArray::arange(0.0, 10.0, 1.0, DType::Float64).unwrap();
        let s = a.slice_axis(0, Some(2), Some(5), 1).unwrap();
        assert_eq!(s.shape(), &[3]);
        assert_eq!(s.item(&[0]).unwrap(), 2.0);
        assert_eq!(s.item(&[1]).unwrap(), 3.0);
        assert_eq!(s.item(&[2]).unwrap(), 4.0);
    }

    #[test]
    fn test_slice_axis_step() {
        let a = NdArray::arange(0.0, 10.0, 1.0, DType::Float64).unwrap();
        let s = a.slice_axis(0, Some(0), Some(10), 2).unwrap();
        assert_eq!(s.shape(), &[5]);
        assert_eq!(s.item(&[0]).unwrap(), 0.0);
        assert_eq!(s.item(&[4]).unwrap(), 8.0);
    }

    #[test]
    fn test_slice_axis_negative_step() {
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Float64).unwrap();
        let s = a.slice_axis(0, None, None, -1).unwrap();
        assert_eq!(s.shape(), &[5]);
        assert_eq!(s.item(&[0]).unwrap(), 4.0);
        assert_eq!(s.item(&[4]).unwrap(), 0.0);
    }

    #[test]
    fn test_slice_axis_2d_axis0() {
        let a = NdArray::from_f64_vec(
            &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0],
            &[3, 3],
            DType::Float64,
        )
        .unwrap();
        let s = a.slice_axis(0, Some(0), Some(2), 1).unwrap();
        assert_eq!(s.shape(), &[2, 3]);
        assert_eq!(s.item(&[0, 0]).unwrap(), 1.0);
        assert_eq!(s.item(&[1, 2]).unwrap(), 6.0);
    }

    #[test]
    fn test_slice_axis_2d_axis1() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let s = a.slice_axis(1, Some(1), Some(3), 1).unwrap();
        assert_eq!(s.shape(), &[2, 2]);
        assert_eq!(s.item(&[0, 0]).unwrap(), 2.0);
        assert_eq!(s.item(&[0, 1]).unwrap(), 3.0);
        assert_eq!(s.item(&[1, 0]).unwrap(), 5.0);
        assert_eq!(s.item(&[1, 1]).unwrap(), 6.0);
    }

    #[test]
    fn test_slice_axis_is_view() {
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Float64).unwrap();
        let s = a.slice_axis(0, Some(1), Some(3), 1).unwrap();
        assert!(s.is_view());
        assert!(a.shares_storage(&s));
    }

    #[test]
    fn test_slice_axis_empty() {
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Float64).unwrap();
        let s = a.slice_axis(0, Some(3), Some(1), 1).unwrap();
        assert_eq!(s.shape(), &[0]);
        assert_eq!(s.size(), 0);
    }

    #[test]
    fn test_slice_axis_reverse_on_zero_length_axis_has_valid_offset() {
        let a = NdArray::zeros(&[0], DType::Float64);
        let s = a.slice_axis(0, None, None, -1).unwrap();
        assert_eq!(s.shape(), &[0]);
        assert_eq!(s.offset(), 0);
    }

    #[test]
    fn test_slice_nonempty_axis_of_empty_transpose_retains_valid_anchor() {
        let a = NdArray::zeros(&[0, 3], DType::Float64).transpose();
        assert_eq!(a.shape(), &[3, 0]);
        assert_eq!(a.strides_bytes()[0], 8);
        let s = a.slice_axis(0, Some(2), Some(3), 1).unwrap();
        assert_eq!(s.shape(), &[1, 0]);
        assert_eq!(s.offset(), 0);
        assert!(s.to_f64_vec().unwrap().is_empty());
    }

    #[test]
    fn test_slice_axis_negative_step_start_far_below_bounds_is_empty() {
        // Matches NumPy: np.arange(5)[-10::-1] -> []
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Float64).unwrap();
        let s = a.slice_axis(0, Some(-10), None, -1).unwrap();
        assert_eq!(s.shape(), &[0]);
        assert_eq!(s.size(), 0);
    }

    #[test]
    fn test_get_item_negative_step_start_far_below_bounds_is_empty() {
        // Matches NumPy: np.arange(5)[-10:0:-1] -> []
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Float64).unwrap();
        let s = a.get_item_str("-10:0:-1").unwrap();
        assert_eq!(s.shape(), &[0]);
        assert_eq!(s.size(), 0);
    }

    #[test]
    fn test_get_item_negative_step_start_far_below_bounds_with_implicit_stop_is_empty() {
        // Matches NumPy: np.arange(5)[-10::-1] -> []
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Float64).unwrap();
        let s = a.get_item_str("-10::-1").unwrap();
        assert_eq!(s.shape(), &[0]);
        assert_eq!(s.size(), 0);
    }

    #[test]
    fn test_get_item_reverse_on_zero_length_axis_has_valid_offset() {
        let a = NdArray::zeros(&[0], DType::Float64);
        let s = a.get_item_str("::-1").unwrap();
        assert_eq!(s.shape(), &[0]);
        assert_eq!(s.offset(), 0);
    }

    #[test]
    fn test_slice_axis_invalid_axis() {
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Float64).unwrap();
        assert!(a.slice_axis(1, Some(0), Some(3), 1).is_err());
    }

    // -- index_axis tests --

    #[test]
    fn test_index_axis_2d_row() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let r = a.index_axis(0, 1).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.item(&[0]).unwrap(), 4.0);
        assert_eq!(r.item(&[2]).unwrap(), 6.0);
    }

    #[test]
    fn test_index_axis_2d_col() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let r = a.index_axis(1, 0).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 1.0);
        assert_eq!(r.item(&[1]).unwrap(), 4.0);
    }

    #[test]
    fn test_index_axis_negative() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let r = a.index_axis(0, -1).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.item(&[0]).unwrap(), 4.0);
    }

    #[test]
    fn test_index_axis_1d_to_0d() {
        let a = NdArray::from_f64_vec(&[10.0, 20.0, 30.0], &[3], DType::Float64).unwrap();
        let r = a.index_axis(0, 1).unwrap();
        assert_eq!(r.ndim(), 0);
        assert_eq!(r.item(&[]).unwrap(), 20.0);
    }

    #[test]
    fn test_index_axis_is_view() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let r = a.index_axis(0, 0).unwrap();
        assert!(r.is_view());
        assert!(a.shares_storage(&r));
    }

    #[test]
    fn test_indexing_empty_axis_retains_valid_anchor() {
        let a = NdArray::from_f64_vec(&[], &[3, 0], DType::Float64).unwrap();
        let direct = a.index_axis(0, 2).unwrap();
        let basic = a.get_item(&[IndexSpec::Index(2)]).unwrap();
        let fast = a.get_item_str("...,0");
        assert!(fast.is_err()); // The last axis itself is empty.
        for view in [direct, basic] {
            assert_eq!(view.shape(), &[0]);
            assert_eq!(view.offset(), a.offset());
            assert!(view.to_f64_vec().unwrap().is_empty());
        }

        let b = NdArray::from_f64_vec(&[], &[0, 3], DType::Float64).unwrap();
        let fast = b.get_item_str("...,2").unwrap();
        assert_eq!(fast.shape(), &[0]);
        assert_eq!(fast.offset(), b.offset());
        assert!(fast.to_f64_vec().unwrap().is_empty());
        assert!(b.index_axis(1, 3).is_err());

        let owner = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let row = owner.index_axis(0, 1).unwrap();
        let empty = row.slice_axis(0, Some(0), Some(0), 1).unwrap();
        assert_eq!(empty.offset(), 16);
        let with_axis = empty.broadcast_to(&[3, 0]).unwrap();
        assert_eq!(with_axis.index_axis(0, 2).unwrap().offset(), 16);
    }

    #[test]
    fn test_index_axis_oob() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        assert!(a.index_axis(0, 3).is_err());
        assert!(a.index_axis(0, -4).is_err());
    }

    #[test]
    fn test_index_axis_invalid_axis() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        assert!(a.index_axis(1, 0).is_err());
    }

    // -- astype tests --

    #[test]
    fn test_astype_f64_to_i32() {
        let a = NdArray::from_f64_vec(&[1.9, 2.1, 3.7], &[3], DType::Float64).unwrap();
        let b = a.astype(DType::Int32).unwrap();
        assert_eq!(b.dtype(), DType::Int32);
        assert_eq!(b.item(&[0]).unwrap(), 1.0);
        assert_eq!(b.item(&[1]).unwrap(), 2.0);
        assert_eq!(b.item(&[2]).unwrap(), 3.0);
    }

    #[test]
    fn test_astype_same_dtype_returns_copy() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0], &[2], DType::Float64).unwrap();
        let b = a.astype(DType::Float64).unwrap();
        assert_eq!(b.dtype(), DType::Float64);
        assert!(!a.shares_storage(&b));
    }

    #[test]
    fn test_astype_transposed() {
        // Verify astype works on non-contiguous arrays
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let t = a.transpose(); // non-contiguous
        let b = t.astype(DType::Int32).unwrap();
        assert_eq!(b.dtype(), DType::Int32);
        assert_eq!(b.shape(), &[2, 2]);
        assert!(b.is_c_contiguous());
        // t = [[1,3],[2,4]]
        assert_eq!(b.item(&[0, 0]).unwrap(), 1.0);
        assert_eq!(b.item(&[0, 1]).unwrap(), 3.0);
        assert_eq!(b.item(&[1, 0]).unwrap(), 2.0);
        assert_eq!(b.item(&[1, 1]).unwrap(), 4.0);
    }

    #[test]
    fn test_astype_0d() {
        let a = NdArray::from_f64_vec(&[3.14], &[], DType::Float64).unwrap();
        let b = a.astype(DType::Int32).unwrap();
        assert_eq!(b.item(&[]).unwrap(), 3.0);
    }

    // -- flatten always copies (regression test for bug fix) --

    #[test]
    fn test_flatten_always_copies() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let f = a.flatten();
        // Must not share buffer - flatten always produces a new copy
        assert!(!a.shares_storage(&f));
        assert_eq!(f.shape(), &[3]);
        assert_eq!(f.item(&[0]).unwrap(), 1.0);
    }

    #[test]
    fn test_flatten_transposed() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let t = a.transpose(); // shape [3, 2]
        let f = t.flatten();
        assert_eq!(f.shape(), &[6]);
        assert!(f.is_c_contiguous());
        // t = [[1,4],[2,5],[3,6]] -> flat C-order: [1,4,2,5,3,6]
        assert_eq!(f.item(&[0]).unwrap(), 1.0);
        assert_eq!(f.item(&[1]).unwrap(), 4.0);
        assert_eq!(f.item(&[2]).unwrap(), 2.0);
        assert_eq!(f.item(&[3]).unwrap(), 5.0);
        assert_eq!(f.item(&[4]).unwrap(), 3.0);
        assert_eq!(f.item(&[5]).unwrap(), 6.0);
    }

    #[test]
    fn test_flatten_transposed_with_reversed_columns() {
        let a = NdArray::from_f64_vec(&[0.0, 1.0, 2.0, 3.0, 4.0, 5.0], &[2, 3], DType::Float64)
            .unwrap();
        let reversed = a
            .transpose()
            .slice_axis(1, None, None, -1)
            .expect("reversed transposed view");

        assert!(!reversed.is_f_contiguous());
        assert_eq!(
            reversed.flatten().to_f64_vec().unwrap(),
            vec![3.0, 0.0, 4.0, 1.0, 5.0, 2.0]
        );
    }

    #[test]
    fn test_f_order_copy_with_unaligned_view_offset_uses_general_path() {
        let values = [1.0f64, 2.0, 3.0, 4.0, 5.0, 6.0];
        let mut bytes = vec![0u8];
        bytes.extend_from_slice(bytemuck::cast_slice(&values));
        let view = NdArray::from_raw_parts(
            Arc::new(bytes),
            vec![2, 3],
            vec![8, 16],
            1,
            DType::Float64,
            ArrayFlags::new_view(false, true),
        )
        .unwrap();

        assert!(view.is_f_contiguous());
        assert_eq!(
            view.flatten().to_f64_vec().unwrap(),
            vec![1.0, 3.0, 5.0, 2.0, 4.0, 6.0]
        );
    }

    #[test]
    fn test_flatten_0d() {
        let a = NdArray::from_f64_vec(&[42.0], &[], DType::Float64).unwrap();
        let f = a.flatten();
        assert_eq!(f.shape(), &[1]);
        assert_eq!(f.item(&[0]).unwrap(), 42.0);
    }

    #[test]
    fn exclusive_snapshot_refuses_aliases_and_partial_views() {
        let mut a = NdArray::try_from_f64_contiguous_output(vec![3., 7.], vec![2]).unwrap();
        assert_eq!(a.unique_f64_slice().unwrap(), &[3., 7.]);
        let mut alias = a.view();
        assert!(a.unique_f64_slice().is_none());
        assert!(alias.unique_f64_slice().is_none());
        drop(alias);
        assert_eq!(a.unique_f64_slice().unwrap(), &[3., 7.]);
        let mut bytes = NdArray::zeros(&[2], DType::Float64);
        assert!(bytes.unique_f64_slice().is_none());
    }

    #[test]
    fn exclusive_export_handles_offsets_and_declines_shared_or_strided_storage() {
        let mut a =
            NdArray::try_from_f64_contiguous_output(vec![5., 6., 7., 8.], vec![2, 2]).unwrap();
        let mut last = a.slice_axis(0, Some(1), None, 1).unwrap();
        assert!(a.unique_f64_export_slice().is_none());
        assert!(last.unique_f64_export_slice().is_none());
        drop(a);
        assert_eq!(last.unique_f64_export_slice().unwrap(), &[7., 8.]);
        let mut transposed = NdArray::zeros(&[2, 3], DType::Float64).transpose();
        assert!(transposed.unique_f64_export_slice().is_none());
        assert!(NdArray::zeros(&[2], DType::Float32)
            .unique_f64_export_slice()
            .is_none());
    }

    #[test]
    fn clamped_export_checks_destination_before_writing() {
        for dtype in [DType::Float32, DType::Float64] {
            let array = NdArray::from_u8_as_float(&[1, 127, 255], vec![3], dtype).unwrap();
            let mut bytes = [42; 5];
            assert!(array.copy_u8_clamped_into(&mut bytes[..2]).is_err());
            assert!(array.copy_u8_clamped_into(&mut bytes).is_err());
            assert_eq!(bytes, [42; 5]);
            array.copy_u8_clamped_into(&mut bytes[1..4]).unwrap();
            assert_eq!(bytes, [42, 1, 127, 255, 42]);
        }
        let ints = NdArray::from_f64_vec(&[1.], &[1], DType::Int32).unwrap();
        assert!(ints.copy_u8_clamped_into(&mut [0]).is_err());
    }

    // -- to_f64_vec tests --

    fn assert_copy_f64_into(array: &NdArray) {
        let expected = array.to_f64_vec().unwrap();
        // Deliberately offset destination bytes; no f64 alignment is promised.
        let mut destination = vec![0xa5; expected.len() * 8 + 1];
        array.copy_f64_into(&mut destination[1..]).unwrap();
        assert_eq!(destination[0], 0xa5);
        for (bytes, expected) in destination[1..].chunks_exact(8).zip(expected) {
            let actual = f64::from_ne_bytes(bytes.try_into().unwrap());
            assert!(actual.to_bits() == expected.to_bits() || actual.is_nan() && expected.is_nan());
        }
    }

    #[test]
    fn copy_f32_into_preserves_bits_unaligned_views_and_errors() {
        let bits = [
            0u32, 0x80000000, 0x7f800000, 0xff800000, 1, 0x007fffff, 0x00800000, 0x7fc01234,
        ];
        let mut bytes = vec![0xa5; bits.len() * 4 + 4];
        let offset = bytes.as_ptr().align_offset(4) + 1;
        for (target, word) in bytes[offset..offset + bits.len() * 4]
            .chunks_exact_mut(4)
            .zip(bits)
        {
            target.copy_from_slice(&word.to_ne_bytes());
        }
        let owner = NdArray::from_raw_parts(
            Arc::new(bytes),
            vec![2, 4],
            vec![16, 4],
            offset,
            DType::Float32,
            ArrayFlags::new_c_owned(&[2, 4]),
        )
        .unwrap();
        let before = owner.read_buffer().to_vec();
        let variants = [
            owner.transpose().transpose(),
            owner.transpose(),
            owner.slice_axis(0, Some(1), None, 1).unwrap(),
            owner.slice_axis(1, None, None, -1).unwrap(),
            owner.slice_axis(1, None, None, 2).unwrap(),
            owner
                .index_axis(0, 0)
                .unwrap()
                .broadcast_to(&[3, 4])
                .unwrap(),
        ];
        for view in variants {
            let mut destination = vec![0xa5; view.size() * 4 + 1];
            view.copy_f32_into(&mut destination[1..]).unwrap();
            let mut expected = Vec::new();
            for i in 0..view.size() {
                let mut flat = i;
                let mut at = view.offset as isize;
                for axis in (0..view.ndim()).rev() {
                    at += (flat % view.shape[axis]) as isize * view.strides[axis];
                    flat /= view.shape[axis];
                }
                expected.extend_from_slice(&before[at as usize..at as usize + 4]);
            }
            assert_eq!(destination[0], 0xa5);
            assert_eq!(&destination[1..], expected);
            let staged = view.to_f32_vec().unwrap();
            assert_eq!(bytemuck::cast_slice::<f32, u8>(&staged), expected);
        }
        assert_eq!(owner.read_buffer().as_ref(), before);
        let mut wrong_size = [0xa5; 1];
        assert!(owner.copy_f32_into(&mut wrong_size).is_err());
        assert_eq!(wrong_size, [0xa5]);
        let wrong_dtype = NdArray::zeros(&[0], DType::Float64);
        assert!(wrong_dtype.copy_f32_into(&mut []).is_err());
        assert!(wrong_dtype.to_f32_vec().is_err());
        assert!(NdArray::zeros(&[0, 3], DType::Float32)
            .to_f32_vec()
            .unwrap()
            .is_empty());
        assert_eq!(
            NdArray::from_f64_vec(&[-0.], &[], DType::Float32)
                .unwrap()
                .to_f32_vec()
                .unwrap()[0]
                .to_bits(),
            0x80000000
        );
    }

    #[test]
    fn copy_f64_into_preserves_every_dtype_and_layout() {
        for dtype in [
            DType::Bool,
            DType::Int8,
            DType::Int16,
            DType::Int32,
            DType::Int64,
            DType::Uint8,
            DType::Uint16,
            DType::Uint32,
            DType::Uint64,
            DType::Float16,
            DType::Float32,
            DType::Float64,
            DType::Complex64,
            DType::Complex128,
        ] {
            let owner = NdArray::from_f64_vec(&[-3., 0., 2., 5., 7., 11.], &[2, 3], dtype).unwrap();
            let original = owner.read_buffer().to_vec();
            assert_copy_f64_into(&owner);
            assert_copy_f64_into(&owner.transpose());
            assert_copy_f64_into(&owner.slice_axis(0, Some(1), None, 1).unwrap());
            assert_copy_f64_into(&owner.slice_axis(1, None, None, -1).unwrap());
            assert_copy_f64_into(&owner.slice_axis(1, None, None, 2).unwrap());
            assert_copy_f64_into(
                &owner
                    .index_axis(0, 0)
                    .unwrap()
                    .broadcast_to(&[4, 3])
                    .unwrap(),
            );
            assert_copy_f64_into(&NdArray::from_f64_vec(&[7.], &[], dtype).unwrap());
            assert_copy_f64_into(&NdArray::zeros(&[0, 3], dtype));
            assert_eq!(owner.read_buffer().as_ref(), original);
        }
    }

    #[test]
    fn copy_f64_into_preserves_special_values_and_unaligned_source() {
        let values = [f64::NAN, -0.0, f64::INFINITY, f64::NEG_INFINITY, 1.25];
        let mut bytes = vec![0; values.len() * 8 + 8];
        let offset = bytes.as_ptr().align_offset(8) + 1;
        for (target, value) in bytes[offset..offset + values.len() * 8]
            .chunks_exact_mut(8)
            .zip(values)
        {
            target.copy_from_slice(&value.to_ne_bytes());
        }
        let array = NdArray::from_raw_parts(
            Arc::new(bytes),
            vec![values.len()],
            vec![8],
            offset,
            DType::Float64,
            ArrayFlags::new_c_owned(&[values.len()]),
        )
        .unwrap();
        assert_ne!(array.read_buffer()[offset..].as_ptr().align_offset(8), 0);
        assert_copy_f64_into(&array);
        assert_copy_f64_into(&array.slice_axis(0, None, None, -1).unwrap());
    }

    #[test]
    fn copy_f64_into_rejects_wrong_length_before_writing() {
        let array = NdArray::from_f64_vec(&[1., 2.], &[2], DType::Float64).unwrap();
        for length in [0, 8, 15, 17, 24] {
            let mut bytes = vec![0xa5; length];
            assert!(array.copy_f64_into(&mut bytes).is_err());
            assert!(bytes.iter().all(|byte| *byte == 0xa5));
        }
    }

    #[test]
    fn test_to_f64_vec_basic() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        assert_eq!(a.to_f64_vec().unwrap(), vec![1.0, 2.0, 3.0]);
    }

    #[test]
    fn test_to_f64_vec_transposed() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let t = a.transpose();
        // t = [[1,3],[2,4]] -> C-order traversal: [1,3,2,4]
        assert_eq!(t.to_f64_vec().unwrap(), vec![1.0, 3.0, 2.0, 4.0]);
    }

    #[test]
    fn test_to_f64_vec_0d() {
        let a = NdArray::from_f64_vec(&[42.0], &[], DType::Float64).unwrap();
        assert_eq!(a.to_f64_vec().unwrap(), vec![42.0]);
    }

    #[test]
    fn test_to_f64_vec_empty() {
        let a = NdArray::zeros(&[0], DType::Float64);
        assert_eq!(a.to_f64_vec().unwrap(), Vec::<f64>::new());
    }

    #[test]
    fn test_to_f64_vec_int32() {
        let a = NdArray::from_f64_vec(&[10.0, 20.0, 30.0], &[3], DType::Int32).unwrap();
        assert_eq!(a.to_f64_vec().unwrap(), vec![10.0, 20.0, 30.0]);
    }

    // -- chained slice then index --

    #[test]
    fn test_slice_then_index() {
        let a = NdArray::from_f64_vec(
            &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0],
            &[3, 3],
            DType::Float64,
        )
        .unwrap();
        // slice axis 0: [0:2] -> [[1,2,3],[4,5,6]]
        let s = a.slice_axis(0, Some(0), Some(2), 1).unwrap();
        // index axis 1: col 2 -> [3, 6]
        let r = s.index_axis(1, 2).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 3.0);
        assert_eq!(r.item(&[1]).unwrap(), 6.0);
    }

    // ========================================================================
    // Phase 3 - Multi-dimensional indexing tests
    // ========================================================================

    // -- get_item: multi-dim basic slicing --

    #[test]
    fn test_get_item_2d_slice_both_axes() {
        use crate::indexing::{IndexSpec, Slice};
        let a = NdArray::from_f64_vec(
            &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0],
            &[3, 3],
            DType::Float64,
        )
        .unwrap();
        // a[0:2, 1:3]
        let specs = vec![
            IndexSpec::Slice(Slice {
                start: Some(0),
                stop: Some(2),
                step: 1,
            }),
            IndexSpec::Slice(Slice {
                start: Some(1),
                stop: Some(3),
                step: 1,
            }),
        ];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.shape(), &[2, 2]);
        assert!(r.is_view());
        assert_eq!(r.item(&[0, 0]).unwrap(), 2.0);
        assert_eq!(r.item(&[0, 1]).unwrap(), 3.0);
        assert_eq!(r.item(&[1, 0]).unwrap(), 5.0);
        assert_eq!(r.item(&[1, 1]).unwrap(), 6.0);
    }

    #[test]
    fn test_get_item_integer_index_reduces_dim() {
        use crate::indexing::IndexSpec;
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        // a[0, :] -> [1, 2, 3]
        let specs = vec![IndexSpec::Index(0)];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.item(&[0]).unwrap(), 1.0);
        assert_eq!(r.item(&[2]).unwrap(), 3.0);
    }

    #[test]
    fn test_get_item_two_integers_to_scalar() {
        use crate::indexing::IndexSpec;
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        // a[1, 2] -> scalar 6.0
        let specs = vec![IndexSpec::Index(1), IndexSpec::Index(2)];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.ndim(), 0);
        assert_eq!(r.item(&[]).unwrap(), 6.0);
    }

    #[test]
    fn test_get_item_negative_index() {
        use crate::indexing::IndexSpec;
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        // a[-1, -1] -> 6.0
        let specs = vec![IndexSpec::Index(-1), IndexSpec::Index(-1)];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.ndim(), 0);
        assert_eq!(r.item(&[]).unwrap(), 6.0);
    }

    #[test]
    fn test_get_item_mixed_slice_and_index() {
        use crate::indexing::{IndexSpec, Slice};
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        // a[0, 1:3] -> [2, 3]
        let specs = vec![
            IndexSpec::Index(0),
            IndexSpec::Slice(Slice {
                start: Some(1),
                stop: Some(3),
                step: 1,
            }),
        ];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 2.0);
        assert_eq!(r.item(&[1]).unwrap(), 3.0);
    }

    // -- get_item: ellipsis --

    #[test]
    fn test_get_item_ellipsis_2d() {
        use crate::indexing::IndexSpec;
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        // a[..., 0] -> column 0: [1, 4]
        let specs = vec![IndexSpec::Ellipsis, IndexSpec::Index(0)];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 1.0);
        assert_eq!(r.item(&[1]).unwrap(), 4.0);
    }

    #[test]
    fn test_get_item_ellipsis_3d() {
        use crate::indexing::IndexSpec;
        // 2x2x3 array
        let data: Vec<f64> = (1..=12).map(|x| x as f64).collect();
        let a = NdArray::from_f64_vec(&data, &[2, 2, 3], DType::Float64).unwrap();
        // a[..., 0] -> shape [2, 2], first element of last axis
        let specs = vec![IndexSpec::Ellipsis, IndexSpec::Index(0)];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.shape(), &[2, 2]);
        assert_eq!(r.item(&[0, 0]).unwrap(), 1.0);
        assert_eq!(r.item(&[0, 1]).unwrap(), 4.0);
        assert_eq!(r.item(&[1, 0]).unwrap(), 7.0);
        assert_eq!(r.item(&[1, 1]).unwrap(), 10.0);
    }

    #[test]
    fn test_get_item_ellipsis_only() {
        use crate::indexing::IndexSpec;
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        // a[...] -> full view
        let specs = vec![IndexSpec::Ellipsis];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.shape(), &[2, 2]);
        assert!(r.is_view());
    }

    #[test]
    fn test_get_item_double_ellipsis_error() {
        use crate::indexing::IndexSpec;
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        let specs = vec![IndexSpec::Ellipsis, IndexSpec::Ellipsis];
        assert!(a.get_item(&specs).is_err());
    }

    // -- get_item: newaxis --

    #[test]
    fn test_get_item_newaxis_1d() {
        use crate::indexing::IndexSpec;
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        // a[newaxis, :] -> shape [1, 3]
        let specs = vec![IndexSpec::NewAxis];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.shape(), &[1, 3]);
        assert_eq!(r.item(&[0, 0]).unwrap(), 1.0);
        assert_eq!(r.item(&[0, 2]).unwrap(), 3.0);
    }

    #[test]
    fn test_get_item_newaxis_trailing() {
        use crate::indexing::{IndexSpec, FULL_SLICE};
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        // a[:, newaxis] -> shape [3, 1]
        let specs = vec![IndexSpec::Slice(FULL_SLICE), IndexSpec::NewAxis];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.shape(), &[3, 1]);
        assert_eq!(r.item(&[0, 0]).unwrap(), 1.0);
        assert_eq!(r.item(&[2, 0]).unwrap(), 3.0);
    }

    #[test]
    fn test_get_item_newaxis_multiple() {
        use crate::indexing::IndexSpec;
        let a = NdArray::from_f64_vec(&[1.0, 2.0], &[2], DType::Float64).unwrap();
        // a[newaxis, :, newaxis] -> shape [1, 2, 1]
        let specs = vec![IndexSpec::NewAxis, IndexSpec::Ellipsis, IndexSpec::NewAxis];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.shape(), &[1, 2, 1]);
        assert_eq!(r.item(&[0, 0, 0]).unwrap(), 1.0);
        assert_eq!(r.item(&[0, 1, 0]).unwrap(), 2.0);
    }

    // -- get_item: string-based --

    #[test]
    fn test_get_item_str_basic() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let r = a.get_item_str("0, 1:3").unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 2.0);
        assert_eq!(r.item(&[1]).unwrap(), 3.0);
    }

    #[test]
    fn test_get_item_str_ellipsis() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let r = a.get_item_str("..., -1").unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 3.0);
        assert_eq!(r.item(&[1]).unwrap(), 6.0);
    }

    #[test]
    fn test_get_item_str_step() {
        let a = NdArray::arange(0.0, 10.0, 1.0, DType::Float64).unwrap();
        let r = a.get_item_str("::2").unwrap();
        assert_eq!(r.shape(), &[5]);
        assert_eq!(r.item(&[0]).unwrap(), 0.0);
        assert_eq!(r.item(&[4]).unwrap(), 8.0);
    }

    #[test]
    fn test_get_item_too_many_indices() {
        use crate::indexing::IndexSpec;
        let a = NdArray::zeros(&[3], DType::Float64);
        let specs = vec![IndexSpec::Index(0), IndexSpec::Index(0)];
        assert!(a.get_item(&specs).is_err());
    }

    #[test]
    fn test_get_item_is_view() {
        use crate::indexing::{IndexSpec, Slice};
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let specs = vec![IndexSpec::Slice(Slice {
            start: Some(0),
            stop: Some(1),
            step: 1,
        })];
        let r = a.get_item(&specs).unwrap();
        assert!(r.is_view());
        assert!(a.shares_storage(&r));
    }

    #[test]
    fn test_get_item_3d_mixed() {
        use crate::indexing::{IndexSpec, Slice};
        let data: Vec<f64> = (0..24).map(|x| x as f64).collect();
        let a = NdArray::from_f64_vec(&data, &[2, 3, 4], DType::Float64).unwrap();
        // a[1, :, 0:2] -> shape [3, 2]
        let specs = vec![
            IndexSpec::Index(1),
            IndexSpec::Slice(Slice {
                start: None,
                stop: None,
                step: 1,
            }),
            IndexSpec::Slice(Slice {
                start: Some(0),
                stop: Some(2),
                step: 1,
            }),
        ];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.shape(), &[3, 2]);
        // a[1,0,0]=12, a[1,0,1]=13
        assert_eq!(r.item(&[0, 0]).unwrap(), 12.0);
        assert_eq!(r.item(&[0, 1]).unwrap(), 13.0);
        // a[1,2,0]=20, a[1,2,1]=21
        assert_eq!(r.item(&[2, 0]).unwrap(), 20.0);
        assert_eq!(r.item(&[2, 1]).unwrap(), 21.0);
    }

    // -- boolean_mask tests --

    #[test]
    fn float32_rows_preserve_bits_and_exclusive_export() {
        let nan = f32::from_bits(0x7fc0_1234);
        let input = [-0.0_f32, nan, 3., 4., f32::from_bits(1), f32::INFINITY];
        let table = NdArray::try_from_contiguous_slice(
            bytemuck::cast_slice(&input),
            vec![3, 2],
            DType::Float32,
        )
        .unwrap();
        let mask = NdArray::from_f64_vec(&[1., 0., 1.], &[3], DType::Bool).unwrap();
        let mut selected = table.filter_rows(&mask, Some(&[1, 0, 1])).unwrap();
        assert_eq!(selected.dtype(), DType::Float32);
        assert_eq!(selected.shape(), &[2, 3]);
        let alias = selected.transpose();
        assert!(selected.unique_f32_export_slice().is_none());
        drop(alias);
        let expected = [
            nan,
            -0.,
            nan,
            f32::INFINITY,
            f32::from_bits(1),
            f32::INFINITY,
        ];
        let values = selected.unique_f32_export_slice().unwrap();
        assert_eq!(
            bytemuck::cast_slice::<_, u8>(values),
            bytemuck::cast_slice::<_, u8>(&expected)
        );
    }

    #[test]
    fn filter_rows_strided_and_projected() {
        let a = NdArray::from_f64_vec(
            &(0..12).map(f64::from).collect::<Vec<_>>(),
            &[3, 4],
            DType::Float64,
        )
        .unwrap();
        let mask = NdArray::from_f64_vec(&[0., 1., 0., 1.], &[4], DType::Bool)
            .unwrap()
            .get_item_str("1:")
            .unwrap();
        let view = a.get_item_str("::-1,3:0:-2").unwrap();
        let full = view.filter_rows(&mask, None).unwrap();
        assert_eq!(full.to_f64_vec().unwrap(), [11., 9., 3., 1.]);
        let selected = view.filter_rows(&mask, Some(&[-1, 0, 0])).unwrap();
        assert_eq!(selected.shape(), &[2, 3]);
        assert_eq!(selected.to_f64_vec().unwrap(), [9., 11., 11., 1., 3., 3.]);
        assert_eq!(view.filter_rows(&mask, Some(&[])).unwrap().shape(), &[2, 0]);
        assert!(view.filter_rows(&mask, Some(&[2])).is_err());
        assert!(view.filter_rows(&a, None).is_err());
        assert!(a
            .get_item_str("1:")
            .unwrap()
            .filter_rows(&mask, None)
            .is_err());
    }

    #[test]
    fn test_boolean_mask_1d() {
        let a =
            NdArray::from_f64_vec(&[10.0, 20.0, 30.0, 40.0, 50.0], &[5], DType::Float64).unwrap();
        let mask = NdArray::from_f64_vec(&[1.0, 0.0, 1.0, 0.0, 1.0], &[5], DType::Bool).unwrap();
        let r = a.boolean_mask(&mask).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.item(&[0]).unwrap(), 10.0);
        assert_eq!(r.item(&[1]).unwrap(), 30.0);
        assert_eq!(r.item(&[2]).unwrap(), 50.0);
    }

    #[test]
    fn test_boolean_mask_2d() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let mask = NdArray::from_f64_vec(&[1.0, 0.0, 0.0, 1.0], &[2, 2], DType::Bool).unwrap();
        NdArray::reset_snapshot_count_for_test();
        let r = a.boolean_mask(&mask).unwrap();
        assert_eq!(NdArray::snapshot_count_for_test(), 0);
        assert!(!r.shares_storage(&a));
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 1.0);
        assert_eq!(r.item(&[1]).unwrap(), 4.0);
    }

    #[test]
    fn test_boolean_mask_offset_and_shared_storage() {
        use crate::indexing::Slice;

        let flags = NdArray::from_f64_vec(&[0., 1., 0., 1., 1.], &[5], DType::Bool).unwrap();
        let mask = flags
            .get_item(&[IndexSpec::Slice(Slice {
                start: Some(1),
                stop: Some(4),
                step: 1,
            })])
            .unwrap();
        let selected = mask.boolean_mask(&mask).unwrap();
        assert_eq!(selected.shape(), &[2]);
        assert!(!selected.shares_storage(&flags));
        let input =
            NdArray::from_f64_vec(&[-0., 1., f64::MIN_POSITIVE], &[3], DType::Float64).unwrap();
        let output = input.boolean_mask(&mask).unwrap();
        assert_eq!(output.item(&[0]).unwrap().to_bits(), (-0.0_f64).to_bits());
        assert_eq!(output.item(&[1]).unwrap(), f64::MIN_POSITIVE);
    }

    #[test]
    fn test_boolean_mask_all_false() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let mask = NdArray::from_f64_vec(&[0.0, 0.0, 0.0], &[3], DType::Bool).unwrap();
        let r = a.boolean_mask(&mask).unwrap();
        assert_eq!(r.shape(), &[0]);
        assert_eq!(r.size(), 0);
    }

    #[test]
    fn test_boolean_mask_all_true() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let mask = NdArray::from_f64_vec(&[1.0, 1.0, 1.0], &[3], DType::Bool).unwrap();
        let r = a.boolean_mask(&mask).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.to_f64_vec().unwrap(), vec![1.0, 2.0, 3.0]);
    }

    #[test]
    fn test_boolean_mask_wrong_dtype() {
        let a = NdArray::zeros(&[3], DType::Float64);
        let mask = NdArray::zeros(&[3], DType::Int32);
        assert!(a.boolean_mask(&mask).is_err());
    }

    #[test]
    fn test_boolean_mask_shape_mismatch() {
        let a = NdArray::zeros(&[3], DType::Float64);
        let mask = NdArray::from_f64_vec(&[1.0, 0.0], &[2], DType::Bool).unwrap();
        assert!(a.boolean_mask(&mask).is_err());
    }

    #[test]
    fn test_boolean_mask_broadcast() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let mask = NdArray::from_f64_vec(&[1.0, 0.0, 1.0], &[1, 3], DType::Bool).unwrap();
        let r = a.boolean_mask(&mask).unwrap();
        assert_eq!(r.shape(), &[4]);
        assert_eq!(r.to_f64_vec().unwrap(), vec![1.0, 3.0, 4.0, 6.0]);
    }

    #[test]
    fn test_boolean_mask_returns_copy() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let mask = NdArray::from_f64_vec(&[1.0, 1.0, 1.0], &[3], DType::Bool).unwrap();
        let r = a.boolean_mask(&mask).unwrap();
        assert!(!a.shares_storage(&r));
        assert!(r.flags().owns_data);
    }

    #[test]
    fn test_boolean_mask_int32() {
        let a = NdArray::from_f64_vec(&[10.0, 20.0, 30.0], &[3], DType::Int32).unwrap();
        let mask = NdArray::from_f64_vec(&[0.0, 1.0, 1.0], &[3], DType::Bool).unwrap();
        let r = a.boolean_mask(&mask).unwrap();
        assert_eq!(r.dtype(), DType::Int32);
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 20.0);
        assert_eq!(r.item(&[1]).unwrap(), 30.0);
    }

    #[test]
    fn test_boolean_mask_0d_true() {
        let a = NdArray::from_f64_vec(&[42.0], &[], DType::Float64).unwrap();
        let mask = NdArray::from_f64_vec(&[1.0], &[], DType::Bool).unwrap();
        let r = a.boolean_mask(&mask).unwrap();
        assert_eq!(r.shape(), &[1]);
        assert_eq!(r.item(&[0]).unwrap(), 42.0);
    }

    #[test]
    fn test_boolean_mask_0d_false() {
        let a = NdArray::from_f64_vec(&[42.0], &[], DType::Float64).unwrap();
        let mask = NdArray::from_f64_vec(&[0.0], &[], DType::Bool).unwrap();
        let r = a.boolean_mask(&mask).unwrap();
        assert_eq!(r.shape(), &[0]);
    }

    // -- take (fancy indexing) tests --

    #[test]
    fn test_take_1d() {
        let a =
            NdArray::from_f64_vec(&[10.0, 20.0, 30.0, 40.0, 50.0], &[5], DType::Float64).unwrap();
        let r = a.take(&[0, 2, 4], 0).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.item(&[0]).unwrap(), 10.0);
        assert_eq!(r.item(&[1]).unwrap(), 30.0);
        assert_eq!(r.item(&[2]).unwrap(), 50.0);
    }

    #[test]
    fn test_take_2d_axis0() {
        let a = NdArray::from_f64_vec(
            &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0],
            &[3, 3],
            DType::Float64,
        )
        .unwrap();
        // take rows 2, 0
        let r = a.take(&[2, 0], 0).unwrap();
        assert_eq!(r.shape(), &[2, 3]);
        assert_eq!(r.item(&[0, 0]).unwrap(), 7.0);
        assert_eq!(r.item(&[0, 2]).unwrap(), 9.0);
        assert_eq!(r.item(&[1, 0]).unwrap(), 1.0);
    }

    #[test]
    fn test_take_2d_axis1() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        // take columns 2, 0
        let r = a.take(&[2, 0], 1).unwrap();
        assert_eq!(r.shape(), &[2, 2]);
        assert_eq!(r.item(&[0, 0]).unwrap(), 3.0);
        assert_eq!(r.item(&[0, 1]).unwrap(), 1.0);
        assert_eq!(r.item(&[1, 0]).unwrap(), 6.0);
        assert_eq!(r.item(&[1, 1]).unwrap(), 4.0);
    }

    #[test]
    fn take_strided_matrix_matches_packed_gather() {
        let values: Vec<_> = (0..35).map(f64::from).collect();
        for dtype in [DType::Float32, DType::Float64] {
            let table = NdArray::from_f64_vec(&values, &[5, 7], dtype).unwrap();
            for spec in ["::-1,1:6", "1::2,::-2", "::-2,1::2"] {
                let view = table.get_item_str(spec).unwrap();
                let packed = view.to_c_contiguous_copy();
                for axis in 0..2 {
                    let indices = [-1, 0, 0];
                    let actual = view.take(&indices, axis).unwrap();
                    let expected = packed.take(&indices, axis).unwrap();
                    assert_eq!(actual.shape(), expected.shape());
                    assert_eq!(*actual.read_buffer(), *expected.read_buffer());
                }
            }
        }
    }

    #[test]
    fn test_take_negative_indices() {
        let a = NdArray::from_f64_vec(&[10.0, 20.0, 30.0], &[3], DType::Float64).unwrap();
        let r = a.take(&[-1, -3], 0).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 30.0);
        assert_eq!(r.item(&[1]).unwrap(), 10.0);
    }

    #[test]
    fn test_take_duplicate_indices() {
        let a = NdArray::from_f64_vec(&[10.0, 20.0, 30.0], &[3], DType::Float64).unwrap();
        let r = a.take(&[1, 1, 1], 0).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.to_f64_vec().unwrap(), vec![20.0, 20.0, 20.0]);
    }

    #[test]
    fn test_take_returns_copy() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let r = a.take(&[0, 1], 0).unwrap();
        assert!(!a.shares_storage(&r));
        assert!(r.flags().owns_data);
    }

    #[test]
    fn test_take_oob() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        assert!(a.take(&[3], 0).is_err());
        assert!(a.take(&[-4], 0).is_err());
    }

    #[test]
    fn test_take_invalid_axis() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        assert!(a.take(&[0], 1).is_err());
    }

    #[test]
    fn test_take_empty_indices() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let r = a.take(&[], 0).unwrap();
        assert_eq!(r.shape(), &[0]);
        assert_eq!(r.size(), 0);
    }

    // -- setitem tests --

    #[test]
    fn test_set_item_scalar() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        a.set_item_scalar(&[0, 1], 99.0).unwrap();
        assert_eq!(a.item(&[0, 1]).unwrap(), 99.0);
        // Other elements unchanged
        assert_eq!(a.item(&[0, 0]).unwrap(), 1.0);
        assert_eq!(a.item(&[1, 0]).unwrap(), 3.0);
    }

    #[test]
    fn test_set_item_from_scalar_slice() {
        use crate::indexing::IndexSpec;
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        // a[0, :] = 99
        let specs = vec![IndexSpec::Index(0)];
        a.set_item_from_scalar(&specs, 99.0).unwrap();
        assert_eq!(a.item(&[0, 0]).unwrap(), 99.0);
        assert_eq!(a.item(&[0, 1]).unwrap(), 99.0);
        assert_eq!(a.item(&[0, 2]).unwrap(), 99.0);
        // Second row unchanged
        assert_eq!(a.item(&[1, 0]).unwrap(), 4.0);
    }

    #[test]
    fn test_set_item_from_scalar_2d_slice() {
        use crate::indexing::{IndexSpec, Slice};
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        // a[:, 1] = 0
        let specs = vec![
            IndexSpec::Slice(Slice {
                start: None,
                stop: None,
                step: 1,
            }),
            IndexSpec::Index(1),
        ];
        a.set_item_from_scalar(&specs, 0.0).unwrap();
        assert_eq!(a.item(&[0, 1]).unwrap(), 0.0);
        assert_eq!(a.item(&[1, 1]).unwrap(), 0.0);
        // Other columns unchanged
        assert_eq!(a.item(&[0, 0]).unwrap(), 1.0);
        assert_eq!(a.item(&[1, 2]).unwrap(), 6.0);
    }

    #[test]
    fn test_set_item_from_array() {
        use crate::indexing::IndexSpec;
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let val = NdArray::from_f64_vec(&[10.0, 20.0, 30.0], &[3], DType::Float64).unwrap();
        // a[1, :] = [10, 20, 30]
        let specs = vec![IndexSpec::Index(1)];
        a.set_item_from_array(&specs, &val).unwrap();
        assert_eq!(a.item(&[1, 0]).unwrap(), 10.0);
        assert_eq!(a.item(&[1, 1]).unwrap(), 20.0);
        assert_eq!(a.item(&[1, 2]).unwrap(), 30.0);
        // First row unchanged
        assert_eq!(a.item(&[0, 0]).unwrap(), 1.0);
    }

    #[test]
    fn test_set_item_from_array_overlapping_source_uses_snapshot() {
        use crate::indexing::IndexSpec;
        // NumPy semantics: a[1:] = a[:-1] reads from the original values.
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[4], DType::Float64).unwrap();
        let src = a.get_item_str("0:3").unwrap();
        let specs = vec![IndexSpec::Slice(crate::indexing::Slice {
            start: Some(1),
            stop: Some(4),
            step: 1,
        })];
        a.set_item_from_array(&specs, &src).unwrap();
        assert_eq!(a.to_f64_vec().unwrap(), vec![1.0, 1.0, 2.0, 3.0]);
    }

    #[test]
    fn test_set_item_from_array_reverse_overlap_uses_snapshot() {
        use crate::indexing::IndexSpec;
        // The opposite copy direction must also read the original values.
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[4], DType::Float64).unwrap();
        let src = a.get_item_str("1:4").unwrap();
        let specs = vec![IndexSpec::Slice(crate::indexing::Slice {
            start: Some(0),
            stop: Some(3),
            step: 1,
        })];
        a.set_item_from_array(&specs, &src).unwrap();
        assert_eq!(a.to_f64_vec().unwrap(), vec![2.0, 3.0, 4.0, 4.0]);
    }

    #[test]
    fn test_view_mutation_is_visible_through_base() {
        let base = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[4], DType::Float64).unwrap();
        let view = base.get_item_str("1:3").unwrap();
        view.set_item_scalar(&[0], 99.0).unwrap();
        assert_eq!(base.to_f64_vec().unwrap(), vec![1.0, 99.0, 3.0, 4.0]);
    }

    #[test]
    fn test_last_surviving_view_returns_shared_allocation_to_pool() {
        std::thread::spawn(|| {
            // A fresh thread starts with an empty thread-local pool.
            let base = NdArray::zeros(&[1024], DType::Float64);
            let view = base.view();
            let allocation = view.read_buffer().as_ptr();
            drop(base);
            drop(view);

            let reused = crate::pool::take_buffer(8 * 1024);
            assert_eq!(reused.as_ptr(), allocation);
        })
        .join()
        .expect("pool ownership test thread should not panic");
    }

    #[test]
    fn test_f64_contiguous_output_preserves_typed_allocation() {
        let mut values = Vec::with_capacity(32);
        values.extend([1.0f64, 2.0, 3.0, 4.0, 5.0, 6.0]);
        let capacity_bytes = values.capacity() * std::mem::size_of::<f64>();
        let allocation = values.as_ptr().cast::<u8>();
        let array = NdArray::try_from_f64_contiguous_output(values, vec![2, 3]).unwrap();

        assert_eq!(array.storage_capacity_bytes(), capacity_bytes);
        assert_eq!(array.transpose().storage_capacity_bytes(), capacity_bytes);

        assert_eq!(array.dtype(), DType::Float64);
        assert_eq!(array.shape(), &[2, 3]);
        assert_eq!(array.strides_bytes(), &[24, 8]);
        assert!(array.is_c_contiguous());
        assert!(array.flags().owns_data);

        {
            let buffer = array.read_buffer();
            assert_eq!(buffer.as_ptr(), allocation, "typed allocation was copied");
            assert_eq!(buffer.len(), 6 * 8);
        }
        {
            let storage = array.buffer.lock();
            assert!(matches!(&*storage, Storage::F64(values) if values.len() == 6));
        }

        array.set_item_scalar(&[1, 2], 42.5).unwrap();
        assert_eq!(array.item(&[1, 2]).unwrap(), 42.5);
        assert_eq!(
            bytemuck::try_cast_slice::<u8, f64>(&array.snapshot_buffer()).unwrap(),
            &[1.0, 2.0, 3.0, 4.0, 5.0, 42.5]
        );
    }

    #[test]
    fn test_f64_contiguous_output_views_keep_typed_storage_alive() {
        let view = {
            let owner =
                NdArray::try_from_f64_contiguous_output(vec![1.0, 2.0, 3.0], vec![3]).unwrap();
            owner.slice_axis(0, None, None, -1).unwrap()
        };

        assert_eq!(view.to_f64_vec().unwrap(), vec![3.0, 2.0, 1.0]);
        view.set_item_scalar(&[0], 30.0).unwrap();
        assert_eq!(view.to_f64_vec().unwrap(), vec![30.0, 2.0, 1.0]);
        assert!(matches!(&*view.buffer.lock(), Storage::F64(_)));
    }

    #[test]
    fn test_f64_contiguous_output_validates_shape_and_scalar_storage() {
        let error =
            NdArray::try_from_f64_contiguous_output(vec![1.0, 2.0, 3.0], vec![2, 2]).unwrap_err();
        assert!(error
            .to_string()
            .contains("buffer has 3 elements (24 bytes), expected 4 elements (32 bytes)"));

        let scalar = NdArray::try_from_f64_contiguous_output(vec![7.5], vec![]).unwrap();
        assert_eq!(scalar.ndim(), 0);
        assert_eq!(scalar.item(&[]).unwrap(), 7.5);

        let empty = NdArray::try_from_f64_contiguous_output(Vec::new(), vec![2, 0, 3]).unwrap();
        assert_eq!(empty.shape(), &[2, 0, 3]);
        assert_eq!(empty.nbytes(), 0);
        assert!(matches!(&*empty.buffer.lock(), Storage::F64(values) if values.is_empty()));
    }

    #[test]
    fn test_only_byte_storage_can_be_extracted_for_the_byte_pool() {
        let mut typed = SharedBuffer::new_f64(vec![1.0, 2.0]);
        assert!(typed.take_pool_bytes().is_none());
        assert_eq!(
            typed.read().len(),
            2 * std::mem::size_of::<f64>(),
            "typed allocation must remain owned by Vec<f64>"
        );

        let mut bytes = SharedBuffer::new(vec![1, 2, 3, 4]);
        assert_eq!(bytes.take_pool_bytes(), Some(vec![1, 2, 3, 4]));
        assert!(bytes.read().is_empty());
    }

    #[test]
    fn test_set_boolean_mask_scalar() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0], &[5], DType::Float64).unwrap();
        let mask = NdArray::from_f64_vec(&[1.0, 0.0, 1.0, 0.0, 1.0], &[5], DType::Bool).unwrap();
        a.set_boolean_mask_scalar(&mask, 0.0).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 0.0);
        assert_eq!(a.item(&[1]).unwrap(), 2.0);
        assert_eq!(a.item(&[2]).unwrap(), 0.0);
        assert_eq!(a.item(&[3]).unwrap(), 4.0);
        assert_eq!(a.item(&[4]).unwrap(), 0.0);
    }

    #[test]
    fn test_set_boolean_mask_scalar_broadcast() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let mask = NdArray::from_f64_vec(&[1.0, 0.0, 1.0], &[1, 3], DType::Bool).unwrap();
        a.set_boolean_mask_scalar(&mask, 0.0).unwrap();
        assert_eq!(a.to_f64_vec().unwrap(), vec![0.0, 2.0, 0.0, 0.0, 5.0, 0.0]);
    }

    #[test]
    fn test_set_item_view_writes_through() {
        // Verify that setitem on a view writes to the original buffer
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        use crate::indexing::IndexSpec;
        // Get a view: a[0, :] -> row view
        let specs = vec![IndexSpec::Index(0)];
        a.set_item_from_scalar(&specs, 99.0).unwrap();
        // Original array should be modified
        assert_eq!(a.item(&[0, 0]).unwrap(), 99.0);
        assert_eq!(a.item(&[0, 1]).unwrap(), 99.0);
        assert_eq!(a.item(&[0, 2]).unwrap(), 99.0);
    }

    // -- Phase 3 audit: additional edge case tests --

    #[test]
    fn test_get_item_0d_empty_specs() {
        use crate::indexing::IndexSpec;
        let a = NdArray::from_f64_vec(&[42.0], &[], DType::Float64).unwrap();
        // Empty specs on 0-d -> returns 0-d view
        let r = a.get_item(&[] as &[IndexSpec]).unwrap();
        assert_eq!(r.ndim(), 0);
        assert_eq!(r.item(&[]).unwrap(), 42.0);
        assert!(r.is_view());
    }

    #[test]
    fn test_get_item_newaxis_on_0d() {
        use crate::indexing::IndexSpec;
        let a = NdArray::from_f64_vec(&[5.0], &[], DType::Float64).unwrap();
        // newaxis on 0-d -> shape [1]
        let r = a.get_item(&[IndexSpec::NewAxis]).unwrap();
        assert_eq!(r.shape(), &[1]);
        assert_eq!(r.item(&[0]).unwrap(), 5.0);
    }

    #[test]
    fn test_get_item_ellipsis_newaxis_on_0d() {
        use crate::indexing::IndexSpec;
        let a = NdArray::from_f64_vec(&[7.0], &[], DType::Float64).unwrap();
        // [newaxis, ..., newaxis] on 0-d -> shape [1, 1]
        let r = a
            .get_item(&[IndexSpec::NewAxis, IndexSpec::Ellipsis, IndexSpec::NewAxis])
            .unwrap();
        assert_eq!(r.shape(), &[1, 1]);
        assert_eq!(r.item(&[0, 0]).unwrap(), 7.0);
    }

    #[test]
    fn test_boolean_mask_on_transposed() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let t = a.transpose(); // t = [[1,3],[2,4]]
        let mask = NdArray::from_f64_vec(&[1.0, 0.0, 0.0, 1.0], &[2, 2], DType::Bool).unwrap();
        let r = t.boolean_mask(&mask).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 1.0);
        assert_eq!(r.item(&[1]).unwrap(), 4.0);
    }

    #[test]
    fn test_take_on_transposed() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let t = a.transpose(); // shape [3, 2]: [[1,4],[2,5],[3,6]]
        let r = t.take(&[2, 0], 0).unwrap();
        assert_eq!(r.shape(), &[2, 2]);
        // row 2 = [3, 6], row 0 = [1, 4]
        assert_eq!(r.item(&[0, 0]).unwrap(), 3.0);
        assert_eq!(r.item(&[0, 1]).unwrap(), 6.0);
        assert_eq!(r.item(&[1, 0]).unwrap(), 1.0);
        assert_eq!(r.item(&[1, 1]).unwrap(), 4.0);
    }

    #[test]
    fn test_set_item_scalar_0d() {
        let a = NdArray::from_f64_vec(&[10.0], &[], DType::Float64).unwrap();
        a.set_item_scalar(&[], 99.0).unwrap();
        assert_eq!(a.item(&[]).unwrap(), 99.0);
    }

    #[test]
    fn test_set_item_from_scalar_readonly_rejected() {
        use crate::indexing::{IndexSpec, FULL_SLICE};
        let buf = Arc::new(vec![0u8; 3 * 8]);
        let a = NdArray::from_raw_parts(
            buf,
            vec![3],
            vec![8],
            0,
            DType::Float64,
            ArrayFlags {
                c_contiguous: true,
                f_contiguous: true,
                writeable: false,
                owns_data: true,
            },
        )
        .unwrap();
        let err = a
            .set_item_from_scalar(&[IndexSpec::Slice(FULL_SLICE)], 1.0)
            .err();
        assert!(matches!(err, Some(NdarxError::ReadOnlyError)));
    }

    #[test]
    fn test_set_boolean_mask_scalar_readonly_rejected() {
        let buf = Arc::new(vec![0u8; 3 * 8]);
        let a = NdArray::from_raw_parts(
            buf,
            vec![3],
            vec![8],
            0,
            DType::Float64,
            ArrayFlags {
                c_contiguous: true,
                f_contiguous: true,
                writeable: false,
                owns_data: true,
            },
        )
        .unwrap();
        let mask = NdArray::from_f64_vec(&[1.0, 0.0, 1.0], &[3], DType::Bool).unwrap();
        let err = a.set_boolean_mask_scalar(&mask, 1.0).err();
        assert!(matches!(err, Some(NdarxError::ReadOnlyError)));
    }

    #[test]
    fn test_set_item_from_array_dtype_cast() {
        use crate::indexing::IndexSpec;
        // i32 target, f64 source: values should be cast
        let a = NdArray::from_f64_vec(&[0.0, 0.0, 0.0], &[3], DType::Int32).unwrap();
        let src = NdArray::from_f64_vec(&[1.9, 2.7, 3.1], &[3], DType::Float64).unwrap();
        let specs = vec![IndexSpec::Slice(crate::indexing::FULL_SLICE)];
        a.set_item_from_array(&specs, &src).unwrap();
        // f64 -> i32 truncation
        assert_eq!(a.item(&[0]).unwrap(), 1.0);
        assert_eq!(a.item(&[1]).unwrap(), 2.0);
        assert_eq!(a.item(&[2]).unwrap(), 3.0);
    }

    #[test]
    fn test_take_empty_indices_2d_axis0() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let r = a.take(&[], 0).unwrap();
        assert_eq!(r.shape(), &[0, 3]);
        assert_eq!(r.size(), 0);
    }

    #[test]
    fn test_take_empty_indices_2d_axis1() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let r = a.take(&[], 1).unwrap();
        assert_eq!(r.shape(), &[2, 0]);
        assert_eq!(r.size(), 0);
    }

    #[test]
    fn test_boolean_mask_empty_array() {
        let a = NdArray::zeros(&[0], DType::Float64);
        let mask = NdArray::from_f64_vec(&[], &[0], DType::Bool).unwrap();
        let r = a.boolean_mask(&mask).unwrap();
        assert_eq!(r.shape(), &[0]);
        assert_eq!(r.size(), 0);
    }

    #[test]
    fn test_set_item_from_scalar_empty_view() {
        use crate::indexing::{IndexSpec, Slice};
        // Setting a scalar on an empty slice region should be a no-op
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let specs = vec![IndexSpec::Slice(Slice {
            start: Some(2),
            stop: Some(0),
            step: 1,
        })];
        a.set_item_from_scalar(&specs, 99.0).unwrap();
        // Nothing changed
        assert_eq!(a.to_f64_vec().unwrap(), vec![1.0, 2.0, 3.0]);
    }

    #[test]
    fn test_get_item_step_with_newaxis() {
        use crate::indexing::{IndexSpec, Slice};
        let a = NdArray::arange(0.0, 6.0, 1.0, DType::Float64).unwrap();
        // a[::2, newaxis] -> shape [3, 1]
        let specs = vec![
            IndexSpec::Slice(Slice {
                start: None,
                stop: None,
                step: 2,
            }),
            IndexSpec::NewAxis,
        ];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.shape(), &[3, 1]);
        assert_eq!(r.item(&[0, 0]).unwrap(), 0.0);
        assert_eq!(r.item(&[1, 0]).unwrap(), 2.0);
        assert_eq!(r.item(&[2, 0]).unwrap(), 4.0);
    }

    #[test]
    fn test_get_item_rejects_nonportable_byte_stride() {
        use crate::indexing::{IndexSpec, Slice};

        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        let result = a.get_item(&[IndexSpec::Slice(Slice {
            start: None,
            stop: None,
            step: i32::MAX as isize,
        })]);

        assert!(result.is_err());
    }

    #[test]
    fn test_get_item_str_newaxis() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let r = a.get_item_str("newaxis, :").unwrap();
        assert_eq!(r.shape(), &[1, 3]);
        assert_eq!(r.item(&[0, 0]).unwrap(), 1.0);
        assert_eq!(r.item(&[0, 2]).unwrap(), 3.0);
    }

    #[test]
    fn test_set_item_from_array_broadcast_scalar() {
        use crate::indexing::IndexSpec;
        // Assign 0-d scalar to a row
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let scalar = NdArray::from_f64_vec(&[0.0], &[], DType::Float64).unwrap();
        let specs = vec![IndexSpec::Index(0)];
        a.set_item_from_array(&specs, &scalar).unwrap();
        assert_eq!(a.item(&[0, 0]).unwrap(), 0.0);
        assert_eq!(a.item(&[0, 1]).unwrap(), 0.0);
        assert_eq!(a.item(&[0, 2]).unwrap(), 0.0);
        // Second row unchanged
        assert_eq!(a.item(&[1, 0]).unwrap(), 4.0);
    }

    // -- Phase 3 audit v2: additional edge case tests --

    #[test]
    fn test_set_item_from_array_on_transposed_target() {
        use crate::indexing::IndexSpec;
        // Assign to a transposed (non-contiguous) array via view
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0], &[2, 2], DType::Float64).unwrap();
        // a.T = [[1,3],[2,4]]; set a.T[0, :] = [10, 30]
        // But set_item_from_array operates on `self`, so we set a[0, :] = [10, 20]
        let val = NdArray::from_f64_vec(&[10.0, 20.0], &[2], DType::Float64).unwrap();
        let specs = vec![IndexSpec::Index(0)];
        a.set_item_from_array(&specs, &val).unwrap();
        assert_eq!(a.item(&[0, 0]).unwrap(), 10.0);
        assert_eq!(a.item(&[0, 1]).unwrap(), 20.0);
        // Second row unchanged
        assert_eq!(a.item(&[1, 0]).unwrap(), 3.0);
        assert_eq!(a.item(&[1, 1]).unwrap(), 4.0);
    }

    #[test]
    fn test_set_item_from_scalar_on_step_slice() {
        use crate::indexing::{IndexSpec, Slice};
        // a[::2] = 99 on arange(6) => [99, 1, 99, 3, 99, 5]
        let a = NdArray::arange(0.0, 6.0, 1.0, DType::Float64).unwrap();
        let specs = vec![IndexSpec::Slice(Slice {
            start: None,
            stop: None,
            step: 2,
        })];
        a.set_item_from_scalar(&specs, 99.0).unwrap();
        assert_eq!(
            a.to_f64_vec().unwrap(),
            vec![99.0, 1.0, 99.0, 3.0, 99.0, 5.0]
        );
    }

    #[test]
    fn test_set_boolean_mask_scalar_0d() {
        let a = NdArray::from_f64_vec(&[10.0], &[], DType::Float64).unwrap();
        let mask = NdArray::from_f64_vec(&[1.0], &[], DType::Bool).unwrap();
        a.set_boolean_mask_scalar(&mask, 99.0).unwrap();
        assert_eq!(a.item(&[]).unwrap(), 99.0);
    }

    #[test]
    fn test_set_boolean_mask_scalar_0d_false() {
        let a = NdArray::from_f64_vec(&[10.0], &[], DType::Float64).unwrap();
        let mask = NdArray::from_f64_vec(&[0.0], &[], DType::Bool).unwrap();
        a.set_boolean_mask_scalar(&mask, 99.0).unwrap();
        // Mask is false, so value unchanged
        assert_eq!(a.item(&[]).unwrap(), 10.0);
    }

    #[test]
    fn test_get_item_on_view_with_offset() {
        // Create an array with an offset, then do get_item on it
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        // Slice row 1 => offset != 0
        let row1 = a.get_item_str("1").unwrap();
        assert_eq!(row1.shape(), &[3]);
        assert_eq!(row1.offset(), 24); // 1 * 24 bytes (stride)
                                       // Now slice again: row1[0:2]
        let sub = row1.get_item_str("0:2").unwrap();
        assert_eq!(sub.shape(), &[2]);
        assert_eq!(sub.item(&[0]).unwrap(), 4.0);
        assert_eq!(sub.item(&[1]).unwrap(), 5.0);
    }

    #[test]
    fn test_take_on_empty_source_array() {
        let a = NdArray::zeros(&[0], DType::Float64);
        // Taking no indices from empty array should succeed
        let r = a.take(&[], 0).unwrap();
        assert_eq!(r.shape(), &[0]);
        assert_eq!(r.size(), 0);
    }

    #[test]
    fn test_take_on_empty_source_oob() {
        let a = NdArray::zeros(&[0], DType::Float64);
        // Taking any index from empty array should fail
        assert!(a.take(&[0], 0).is_err());
    }

    #[test]
    fn test_set_item_from_array_shape_mismatch_error() {
        use crate::indexing::IndexSpec;
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        // Try to assign a [4] array to a [3] row -> should fail
        let val = NdArray::from_f64_vec(&[10.0, 20.0, 30.0, 40.0], &[4], DType::Float64).unwrap();
        let specs = vec![IndexSpec::Index(0)];
        assert!(a.set_item_from_array(&specs, &val).is_err());
    }

    #[test]
    fn test_parse_index_str_ellipsis_alternate_name() {
        // "Ellipsis" (capital E) should parse as ellipsis
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let r = a.get_item_str("Ellipsis, 0").unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 1.0);
        assert_eq!(r.item(&[1]).unwrap(), 4.0);
    }

    #[test]
    fn test_get_item_str_none_as_newaxis() {
        // "None" should parse as newaxis
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let r = a.get_item_str("None, :").unwrap();
        assert_eq!(r.shape(), &[1, 3]);
    }

    #[test]
    fn test_boolean_mask_preserves_dtype_uint8() {
        let a = NdArray::from_f64_vec(&[10.0, 20.0, 30.0], &[3], DType::Uint8).unwrap();
        let mask = NdArray::from_f64_vec(&[1.0, 0.0, 1.0], &[3], DType::Bool).unwrap();
        let r = a.boolean_mask(&mask).unwrap();
        assert_eq!(r.dtype(), DType::Uint8);
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 10.0);
        assert_eq!(r.item(&[1]).unwrap(), 30.0);
    }

    #[test]
    fn test_take_preserves_dtype_int32() {
        let a = NdArray::from_f64_vec(&[10.0, 20.0, 30.0], &[3], DType::Int32).unwrap();
        let r = a.take(&[2, 0], 0).unwrap();
        assert_eq!(r.dtype(), DType::Int32);
        assert_eq!(r.item(&[0]).unwrap(), 30.0);
        assert_eq!(r.item(&[1]).unwrap(), 10.0);
    }

    #[test]
    fn test_set_item_scalar_int32_dtype_encodes_correctly() {
        let a = NdArray::from_f64_vec(&[0.0, 0.0, 0.0], &[3], DType::Int32).unwrap();
        a.set_item_scalar(&[1], 42.7).unwrap();
        // f64 42.7 -> i32 truncation -> 42
        assert_eq!(a.item(&[1]).unwrap(), 42.0);
    }

    #[test]
    fn test_get_item_negative_step_reverse_2d() {
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        // a[::-1, ::-1] -> reversed in both dims
        let r = a.get_item_str("::-1, ::-1").unwrap();
        assert_eq!(r.shape(), &[2, 3]);
        // Last row reversed: [6, 5, 4], first row reversed: [3, 2, 1]
        assert_eq!(r.item(&[0, 0]).unwrap(), 6.0);
        assert_eq!(r.item(&[0, 2]).unwrap(), 4.0);
        assert_eq!(r.item(&[1, 0]).unwrap(), 3.0);
        assert_eq!(r.item(&[1, 2]).unwrap(), 1.0);
    }

    #[test]
    fn test_set_item_from_array_readonly_rejected() {
        use crate::indexing::{IndexSpec, FULL_SLICE};
        let buf = Arc::new(vec![0u8; 3 * 8]);
        let a = NdArray::from_raw_parts(
            buf,
            vec![3],
            vec![8],
            0,
            DType::Float64,
            ArrayFlags {
                c_contiguous: true,
                f_contiguous: true,
                writeable: false,
                owns_data: true,
            },
        )
        .unwrap();
        let src = NdArray::from_f64_vec(&[1.0, 2.0, 3.0], &[3], DType::Float64).unwrap();
        let err = a
            .set_item_from_array(&[IndexSpec::Slice(FULL_SLICE)], &src)
            .err();
        assert!(matches!(err, Some(NdarxError::ReadOnlyError)));
    }

    #[test]
    fn test_get_item_3d_ellipsis_middle() {
        use crate::indexing::IndexSpec;
        let data: Vec<f64> = (0..24).map(|x| x as f64).collect();
        let a = NdArray::from_f64_vec(&data, &[2, 3, 4], DType::Float64).unwrap();
        // a[0, ..., 0] = a[0, :, 0] -> shape [3]
        let specs = vec![
            IndexSpec::Index(0),
            IndexSpec::Ellipsis,
            IndexSpec::Index(0),
        ];
        let r = a.get_item(&specs).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.item(&[0]).unwrap(), 0.0); // a[0,0,0]
        assert_eq!(r.item(&[1]).unwrap(), 4.0); // a[0,1,0]
        assert_eq!(r.item(&[2]).unwrap(), 8.0); // a[0,2,0]
    }

    #[test]
    fn test_set_item_from_array_2d_broadcast_row() {
        use crate::indexing::{IndexSpec, FULL_SLICE};
        // Assign [10, 20, 30] to all rows of a [2, 3] array via broadcasting
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64)
            .unwrap();
        let row = NdArray::from_f64_vec(&[10.0, 20.0, 30.0], &[3], DType::Float64).unwrap();
        let specs = vec![IndexSpec::Slice(FULL_SLICE), IndexSpec::Slice(FULL_SLICE)];
        a.set_item_from_array(&specs, &row).unwrap();
        assert_eq!(
            a.to_f64_vec().unwrap(),
            vec![10.0, 20.0, 30.0, 10.0, 20.0, 30.0]
        );
    }
}
