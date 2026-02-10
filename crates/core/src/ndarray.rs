use std::sync::Arc;

use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};
use crate::flags::{compute_contiguity, ArrayFlags};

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
    buffer: Arc<Vec<u8>>,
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
        Ok(Self {
            buffer: Arc::new(buffer),
            shape: vec![],
            strides: vec![],
            offset: 0,
            dtype,
            flags: ArrayFlags::new_scalar(),
        })
    }

    /// Create a new array filled with zeros.
    pub fn zeros(shape: &[usize], dtype: DType) -> Self {
        let size = shape.iter().product::<usize>();
        // Note: product() of empty shape (0-d) returns 1 (multiplicative identity),
        // so 0-d scalars correctly get 1 element. Zero-size dims (e.g. [0,4]) get 0.
        let nbytes = size * dtype.itemsize();
        let buffer = vec![0u8; nbytes];
        let strides = Self::c_strides(shape, dtype.itemsize());
        let (c_contig, f_contig) = compute_contiguity(shape, &strides, dtype.itemsize());

        Self {
            buffer: Arc::new(buffer),
            shape: shape.to_vec(),
            strides,
            offset: 0,
            dtype,
            flags: ArrayFlags {
                c_contiguous: c_contig,
                f_contiguous: f_contig,
                writeable: true,
                owns_data: true,
            },
        }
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

        // product() of empty shape (0-d) returns 1; zero-size dims return 0.
        let size = shape.iter().product::<usize>();
        let nbytes = size * itemsize;
        let mut buffer = Vec::with_capacity(nbytes);
        for _ in 0..size {
            buffer.extend_from_slice(fill);
        }

        let strides = Self::c_strides(shape, itemsize);
        let (c_contig, f_contig) = compute_contiguity(shape, &strides, itemsize);

        Ok(Self {
            buffer: Arc::new(buffer),
            shape: shape.to_vec(),
            strides,
            offset: 0,
            dtype,
            flags: ArrayFlags {
                c_contiguous: c_contig,
                f_contiguous: f_contig,
                writeable: true,
                owns_data: true,
            },
        })
    }

    /// Create an array from a Vec of f64 values with a given shape.
    /// Data is stored as the specified dtype (values are cast).
    pub fn from_f64_vec(data: &[f64], shape: &[usize], dtype: DType) -> NdarxResult<Self> {
        let expected_size: usize = if shape.is_empty() { 1 } else { shape.iter().product() };
        if data.len() != expected_size {
            return Err(NdarxError::ValueError(format!(
                "data length ({}) does not match shape product ({})",
                data.len(),
                expected_size
            )));
        }

        let itemsize = dtype.itemsize();
        let mut buffer = Vec::with_capacity(expected_size * itemsize);
        for &val in data {
            encode_f64_as_dtype(val, dtype, &mut buffer);
        }

        let strides = Self::c_strides(shape, itemsize);
        let (c_contig, f_contig) = compute_contiguity(shape, &strides, itemsize);

        Ok(Self {
            buffer: Arc::new(buffer),
            shape: shape.to_vec(),
            strides,
            offset: 0,
            dtype,
            flags: ArrayFlags {
                c_contiguous: c_contig,
                f_contiguous: f_contig,
                writeable: true,
                owns_data: true,
            },
        })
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
        let mut buffer = Vec::with_capacity(length * itemsize);
        for i in 0..length {
            let val = start + step * (i as f64);
            encode_f64_as_dtype(val, dtype, &mut buffer);
        }

        let strides = Self::c_strides(&[length], itemsize);
        let (c_contig, f_contig) = compute_contiguity(&[length], &strides, itemsize);

        Ok(Self {
            buffer: Arc::new(buffer),
            shape: vec![length],
            strides,
            offset: 0,
            dtype,
            flags: ArrayFlags {
                c_contiguous: c_contig,
                f_contiguous: f_contig,
                writeable: true,
                owns_data: true,
            },
        })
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
        let mut buffer = Vec::with_capacity(num * itemsize);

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

        let strides = Self::c_strides(&[num], itemsize);
        let (c_contig, f_contig) = compute_contiguity(&[num], &strides, itemsize);

        Ok(Self {
            buffer: Arc::new(buffer),
            shape: vec![num],
            strides,
            offset: 0,
            dtype,
            flags: ArrayFlags {
                c_contiguous: c_contig,
                f_contiguous: f_contig,
                writeable: true,
                owns_data: true,
            },
        })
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
    pub fn from_raw_parts(
        buffer: Arc<Vec<u8>>,
        shape: Vec<usize>,
        strides: Vec<isize>,
        offset: usize,
        dtype: DType,
        flags: ArrayFlags,
    ) -> NdarxResult<Self> {
        if shape.len() != strides.len() {
            return Err(NdarxError::ValueError(format!(
                "shape length ({}) != strides length ({})",
                shape.len(),
                strides.len()
            )));
        }

        // Validate that all addressable bytes fit within the buffer.
        let itemsize = dtype.itemsize();
        if !shape.is_empty() && shape.iter().all(|&s| s > 0) {
            let mut min_offset = offset as isize;
            let mut max_offset = offset as isize;
            for (i, &dim) in shape.iter().enumerate() {
                let stride = strides[i];
                let extent = stride * (dim as isize - 1);
                if extent >= 0 {
                    max_offset += extent;
                } else {
                    min_offset += extent;
                }
            }
            if min_offset < 0 {
                return Err(NdarxError::ValueError(format!(
                    "negative byte offset ({min_offset}) — buffer underflow"
                )));
            }
            let required = max_offset as usize + itemsize;
            if required > buffer.len() {
                return Err(NdarxError::ValueError(format!(
                    "buffer too small: need {required} bytes, have {}",
                    buffer.len()
                )));
            }
        } else if shape.is_empty() {
            // 0-d array: need at least itemsize bytes from offset
            if offset + itemsize > buffer.len() {
                return Err(NdarxError::ValueError(format!(
                    "buffer too small for 0-d array: need {} bytes from offset {offset}, have {}",
                    itemsize,
                    buffer.len()
                )));
            }
        }
        // Shapes with any 0-size dimension need no buffer space (empty array)

        Ok(Self {
            buffer,
            shape,
            strides,
            offset,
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
    pub fn size(&self) -> usize {
        if self.shape.is_empty() {
            1 // 0-d array has exactly one element
        } else {
            self.shape.iter().product()
        }
    }

    /// Total number of bytes in the array data.
    pub fn nbytes(&self) -> usize {
        self.size() * self.dtype.itemsize()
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

    /// Reference to the underlying shared buffer.
    pub fn buffer(&self) -> &Arc<Vec<u8>> {
        &self.buffer
    }

    /// Raw pointer to the start of this array's data (offset applied).
    pub fn data_ptr(&self) -> *const u8 {
        unsafe { self.buffer.as_ptr().add(self.offset) }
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

    // -- View creation --------------------------------------------------------

    /// Create a view of this array (shared buffer, not owned).
    pub fn view(&self) -> Self {
        Self {
            buffer: Arc::clone(&self.buffer),
            shape: self.shape.clone(),
            strides: self.strides.clone(),
            offset: self.offset,
            dtype: self.dtype,
            flags: ArrayFlags::new_view(self.flags.c_contiguous, self.flags.f_contiguous),
        }
    }

    /// Transpose the array (reverse axes). Always returns a view.
    pub fn transpose(&self) -> Self {
        let mut new_shape = self.shape.clone();
        let mut new_strides = self.strides.clone();
        new_shape.reverse();
        new_strides.reverse();

        let (c_contig, f_contig) =
            compute_contiguity(&new_shape, &new_strides, self.dtype.itemsize());

        Self {
            buffer: Arc::clone(&self.buffer),
            shape: new_shape,
            strides: new_strides,
            offset: self.offset,
            dtype: self.dtype,
            flags: ArrayFlags::new_view(c_contig, f_contig),
        }
    }

    /// Reshape the array. Returns a view if possible (contiguous data),
    /// otherwise returns an error (caller must copy first).
    ///
    /// Supports `-1` for exactly one dimension to auto-infer its size
    /// (matching NumPy behavior).
    pub fn reshape(&self, new_shape: &[isize]) -> NdarxResult<Self> {
        let resolved = Self::resolve_reshape(self.size(), new_shape)?;
        let new_size: usize = resolved.iter().product();
        if new_size != self.size() {
            return Err(NdarxError::ReshapeError {
                size: self.size(),
                shape: format!("{new_shape:?}"),
            });
        }
        let new_shape = &resolved;

        // Can only reshape as view if data is contiguous
        if !self.is_c_contiguous() && !self.is_f_contiguous() {
            return Err(NdarxError::ValueError(
                "cannot reshape non-contiguous array as a view; copy the array first".to_string(),
            ));
        }

        let strides = if self.is_c_contiguous() {
            Self::c_strides(new_shape, self.dtype.itemsize())
        } else {
            Self::f_strides(new_shape, self.dtype.itemsize())
        };

        let (c_contig, f_contig) = compute_contiguity(new_shape, &strides, self.dtype.itemsize());

        Ok(Self {
            buffer: Arc::clone(&self.buffer),
            shape: new_shape.to_vec(),
            strides,
            offset: self.offset,
            dtype: self.dtype,
            flags: ArrayFlags::new_view(c_contig, f_contig),
        })
    }

    /// Return a C-contiguous version of this array.
    ///
    /// If the array is already C-contiguous with offset 0, returns a view
    /// (no copy) — matching `np.ascontiguousarray()` semantics.
    /// Otherwise, copies the data into a new owned C-contiguous buffer.
    pub fn to_c_contiguous(&self) -> Self {
        if self.is_c_contiguous() && self.offset == 0 {
            return self.view();
        }

        let itemsize = self.dtype.itemsize();
        let size = self.size();
        let nbytes = size * itemsize;
        let mut buffer = vec![0u8; nbytes];

        self.copy_strided_to_c_contiguous(&mut buffer);

        let strides = Self::c_strides(&self.shape, itemsize);
        let (c_contig, f_contig) = compute_contiguity(&self.shape, &strides, itemsize);

        Self {
            buffer: Arc::new(buffer),
            shape: self.shape.clone(),
            strides,
            offset: 0,
            dtype: self.dtype,
            flags: ArrayFlags {
                c_contiguous: c_contig,
                f_contiguous: f_contig,
                writeable: true,
                owns_data: true,
            },
        }
    }

    /// Copy elements from this (possibly strided) array into a C-contiguous destination buffer.
    ///
    /// The destination buffer must have exactly `self.size() * self.dtype.itemsize()` bytes.
    fn copy_strided_to_c_contiguous(&self, dst: &mut [u8]) {
        let itemsize = self.dtype.itemsize();
        let ndim = self.ndim();

        if ndim == 0 {
            // 0-d scalar: copy single element
            dst[..itemsize].copy_from_slice(&self.buffer[self.offset..self.offset + itemsize]);
            return;
        }

        // Generic N-d strided iteration in C order
        let mut indices = vec![0usize; ndim];
        let size = self.size();
        for flat in 0..size {
            // Compute source byte offset from current indices
            let mut src_offset = self.offset as isize;
            for (idx, stride) in indices.iter().zip(self.strides.iter()) {
                src_offset += *idx as isize * stride;
            }

            let dst_start = flat * itemsize;
            assert!(
                src_offset >= 0,
                "BUG: negative byte offset {src_offset} at indices {indices:?} \
                 (shape={:?}, strides={:?}, offset={})",
                self.shape, self.strides, self.offset
            );
            let src_start = src_offset as usize;
            assert!(
                src_start + itemsize <= self.buffer.len(),
                "BUG: buffer overread at byte {src_start}+{itemsize} > {} \
                 (indices={indices:?}, shape={:?}, strides={:?}, offset={})",
                self.buffer.len(), self.shape, self.strides, self.offset
            );
            dst[dst_start..dst_start + itemsize]
                .copy_from_slice(&self.buffer[src_start..src_start + itemsize]);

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
                    let d = dim as usize;
                    known_product = known_product.saturating_mul(d);
                    resolved.push(d);
                }
            }
        }

        if let Some(idx) = inferred_idx {
            if known_product == 0 {
                if current_size == 0 {
                    // Zero-size reshape with -1: infer from non-zero dims.
                    // Match NumPy: when known dims include a zero, the -1 dim
                    // defaults to 1 (since 0 * anything = 0 = current_size).
                    resolved[idx] = 1;
                } else {
                    return Err(NdarxError::ReshapeError {
                        size: current_size,
                        shape: format!("{shape:?}"),
                    });
                }
            } else if current_size % known_product != 0 {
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
    pub fn c_strides(shape: &[usize], itemsize: usize) -> Vec<isize> {
        let ndim = shape.len();
        if ndim == 0 {
            return vec![];
        }

        let mut strides = vec![0isize; ndim];
        strides[ndim - 1] = itemsize as isize;
        for i in (0..ndim - 1).rev() {
            strides[i] = strides[i + 1] * shape[i + 1] as isize;
        }
        strides
    }

    /// Compute F-order (column-major) byte strides for a given shape.
    pub fn f_strides(shape: &[usize], itemsize: usize) -> Vec<isize> {
        let ndim = shape.len();
        if ndim == 0 {
            return vec![];
        }

        let mut strides = vec![0isize; ndim];
        strides[0] = itemsize as isize;
        for i in 1..ndim {
            strides[i] = strides[i - 1] * shape[i - 1] as isize;
        }
        strides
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

        let mut byte_offset = self.offset as isize;
        for (i, (&idx, &dim)) in indices.iter().zip(self.shape.iter()).enumerate() {
            if idx >= dim {
                return Err(NdarxError::IndexError {
                    index: idx as isize,
                    axis: i,
                    size: dim,
                });
            }
            byte_offset += idx as isize * self.strides[i];
        }

        if byte_offset < 0 {
            return Err(NdarxError::InternalError(format!(
                "computed byte offset {byte_offset} is negative for indices {indices:?}"
            )));
        }

        Ok(byte_offset as usize)
    }

    /// Read a single element by multi-dimensional index and return it as `f64`.
    ///
    /// For complex types, returns the real part only.
    /// For 0-d arrays, pass an empty index slice.
    pub fn item(&self, indices: &[usize]) -> NdarxResult<f64> {
        let byte_offset = self.flat_byte_offset(indices)?;
        let itemsize = self.dtype.itemsize();
        let bytes = &self.buffer[byte_offset..byte_offset + itemsize];
        self.decode_element_as_f64(bytes)
    }

    /// Decode raw bytes as f64 according to this array's dtype.
    fn decode_element_as_f64(&self, bytes: &[u8]) -> NdarxResult<f64> {
        let err = || {
            NdarxError::InternalError(format!(
                "byte slice length mismatch for {:?}",
                self.dtype
            ))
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

    // -- Dtype casting ---------------------------------------------------------

    /// Cast the array to a new dtype. Returns a new owned C-contiguous array.
    /// All elements are decoded to f64 then re-encoded to the target dtype
    /// (matching the saturating cast semantics used elsewhere in ndarx).
    pub fn astype(&self, target: DType) -> NdarxResult<Self> {
        if target == self.dtype {
            // Same dtype — still return a copy (matching NumPy behavior)
            return Ok(self.clone());
        }

        let size = self.size();
        let itemsize = target.itemsize();
        let mut buffer = Vec::with_capacity(size * itemsize);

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
        let (c_contig, f_contig) = compute_contiguity(&self.shape, &strides, itemsize);

        Self::from_raw_parts(
            Arc::new(buffer),
            self.shape.clone(),
            strides,
            0,
            target,
            ArrayFlags {
                c_contiguous: c_contig,
                f_contiguous: f_contig,
                writeable: true,
                owns_data: true,
            },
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
        let new_offset =
            (self.offset as isize + resolved_start * self.strides[axis]) as usize;

        new_shape[axis] = length;
        new_strides[axis] = self.strides[axis] * resolved_step;

        let itemsize = self.dtype.itemsize();
        let (c_contig, f_contig) = compute_contiguity(&new_shape, &new_strides, itemsize);

        Self::from_raw_parts(
            Arc::clone(&self.buffer),
            new_shape,
            new_strides,
            new_offset,
            self.dtype,
            ArrayFlags::new_view(c_contig, f_contig),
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

        let norm_idx = normalize_index(index, self.shape[axis]).map_err(|_| {
            NdarxError::IndexError {
                index,
                axis,
                size: self.shape[axis],
            }
        })?;

        let new_offset =
            (self.offset as isize + norm_idx as isize * self.strides[axis]) as usize;

        let mut new_shape = self.shape.clone();
        let mut new_strides = self.strides.clone();
        new_shape.remove(axis);
        new_strides.remove(axis);

        let itemsize = self.dtype.itemsize();
        let (c_contig, f_contig) = compute_contiguity(&new_shape, &new_strides, itemsize);

        Self::from_raw_parts(
            Arc::clone(&self.buffer),
            new_shape,
            new_strides,
            new_offset,
            self.dtype,
            ArrayFlags::new_view(c_contig, f_contig),
        )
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

    /// Return the array data as a Vec<f64> (all elements decoded to f64).
    pub fn to_f64_vec(&self) -> NdarxResult<Vec<f64>> {
        let size = self.size();
        let ndim = self.ndim();
        let mut result = Vec::with_capacity(size);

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
    /// Internal: always creates a new owned C-contiguous copy (even if already contiguous).
    fn to_c_contiguous_copy(&self) -> Self {
        let itemsize = self.dtype.itemsize();
        let nbytes = self.size() * itemsize;
        let mut buffer = vec![0u8; nbytes];

        self.copy_strided_to_c_contiguous(&mut buffer);

        let strides = Self::c_strides(&self.shape, itemsize);
        let (c_contig, f_contig) = compute_contiguity(&self.shape, &strides, itemsize);

        Self {
            buffer: Arc::new(buffer),
            shape: self.shape.clone(),
            strides,
            offset: 0,
            dtype: self.dtype,
            flags: ArrayFlags {
                c_contiguous: c_contig,
                f_contiguous: f_contig,
                writeable: true,
                owns_data: true,
            },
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
        assert!(Arc::ptr_eq(a.buffer(), v.buffer()));
        assert!(v.is_view());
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
            let bytes = &a.buffer()[off..off + 8];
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
        let bytes = &a.buffer()[0..8];
        let read_back = f64::from_ne_bytes(bytes.try_into().unwrap()); // OK in test
        assert_eq!(read_back, 99.5);
    }

    // -- clone / strided copy tests --

    #[test]
    fn test_clone_preserves_data() {
        let fill = 7.0f64.to_ne_bytes();
        let a = NdArray::full_bytes(&[2, 3], DType::Float64, &fill).unwrap(); // OK in test
        let b = a.clone();
        assert!(!Arc::ptr_eq(a.buffer(), b.buffer()));
        assert!(b.flags().owns_data);
        assert!(b.is_c_contiguous());
        // All elements should be 7.0
        for i in 0..2 {
            for j in 0..3 {
                let off = b.flat_byte_offset(&[i, j]).unwrap(); // OK in test
                let bytes = &b.buffer()[off..off + 8];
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

        // Clone the transpose — this exercises the strided copy path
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
            let bytes = &c.buffer()[off..off + 8];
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
        assert!(Arc::ptr_eq(a.buffer(), c.buffer()));
    }

    #[test]
    fn test_to_c_contiguous_from_view() {
        let a = NdArray::zeros(&[3, 4], DType::Float64);
        let v = a.view(); // view doesn't own data but is already C-contiguous
        let c = v.to_c_contiguous();
        // Already C-contiguous at offset 0 → returns a view sharing the same buffer (no copy)
        assert!(Arc::ptr_eq(a.buffer(), c.buffer()));
        assert!(!c.flags().owns_data);
        assert!(c.is_c_contiguous());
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
    fn test_reshape_non_contiguous_fails() {
        // Create a genuinely non-contiguous array (neither C nor F contiguous)
        // by using strides that skip elements.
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
        let r = a.reshape(&[4isize]);
        assert!(r.is_err());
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

    // -- Zero-size array buffer allocation (regression) --

    #[test]
    fn test_zeros_zero_dim_buffer_is_empty() {
        let a = NdArray::zeros(&[0, 4], DType::Float64);
        assert_eq!(a.buffer().len(), 0, "zero-size array should have empty buffer");
    }

    #[test]
    fn test_zeros_zero_dim_single() {
        let a = NdArray::zeros(&[0], DType::Int32);
        assert_eq!(a.size(), 0);
        assert_eq!(a.nbytes(), 0);
        assert_eq!(a.buffer().len(), 0);
    }

    #[test]
    fn test_full_bytes_zero_dim_buffer_is_empty() {
        let fill = 42.0f64.to_ne_bytes();
        let a = NdArray::full_bytes(&[0, 3], DType::Float64, &fill).unwrap(); // OK in test
        assert_eq!(a.size(), 0);
        assert_eq!(a.buffer().len(), 0, "full_bytes zero-size should have empty buffer");
    }

    #[test]
    fn test_full_bytes_0d_has_one_element() {
        let fill = 99.0f64.to_ne_bytes();
        let a = NdArray::full_bytes(&[], DType::Float64, &fill).unwrap(); // OK in test
        assert_eq!(a.size(), 1);
        assert_eq!(a.buffer().len(), 8);
        let val = f64::from_ne_bytes(a.buffer()[0..8].try_into().unwrap()); // OK in test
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

    // -- data_ptr correctness --

    #[test]
    fn test_data_ptr_with_offset() {
        let buf = Arc::new(vec![0u8; 32]);
        let a = NdArray::from_raw_parts(
            buf.clone(),
            vec![3],
            vec![8],
            8,
            DType::Float64,
            ArrayFlags::new_c_contiguous(),
        )
        .unwrap(); // OK in test
        let expected_ptr = unsafe { buf.as_ptr().add(8) };
        assert_eq!(a.data_ptr(), expected_ptr);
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
            assert_eq!(a.nbytes(), 3 * dt.itemsize(), "nbytes mismatch for {:?}", dt);
            assert!(a.is_c_contiguous(), "not c-contiguous for {:?}", dt);
            // All bytes should be zero
            for &b in a.buffer().iter() {
                assert_eq!(b, 0, "non-zero byte in zeros for {:?}", dt);
            }
        }
    }

    #[test]
    fn test_full_bytes_all_int_dtypes() {
        // Test that full_bytes works for all integer dtypes with value=1
        let int_dtypes = [
            DType::Int8, DType::Int16, DType::Int32, DType::Int64,
            DType::Uint8, DType::Uint16, DType::Uint32, DType::Uint64,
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
        let c = t.clone();     // deep copy, C-contiguous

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
        let a = NdArray::from_f64_vec(&[1.0, 2.0, 3.0, 4.0, 5.0, 6.0], &[2, 3], DType::Float64).unwrap();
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
        assert_eq!(a.item(&[0]).unwrap(), 0.0);   // -1 saturates to 0
        assert_eq!(a.item(&[1]).unwrap(), 0.0);
        assert_eq!(a.item(&[2]).unwrap(), 255.0);
        assert_eq!(a.item(&[3]).unwrap(), 255.0);  // 300 saturates to 255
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
        assert_eq!(a.buffer().len(), 0);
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
    fn test_reshape_zero_size_infer_1() {
        // NumPy: np.zeros(0).reshape(0, -1) -> (0, 1)
        let a = NdArray::zeros(&[0], DType::Float64);
        let r = a.reshape(&[0, -1]).unwrap();
        assert_eq!(r.shape(), &[0, 1]);
        assert_eq!(r.size(), 0);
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
    fn test_reshape_zero_size_infer_3d() {
        // zeros([0, 4]).reshape(0, 2, -1): known non-zero product = 2
        // but known_product = 0*2 = 0, so inferred = 1 (NumPy-matching default)
        let a = NdArray::zeros(&[0, 4], DType::Float64);
        let r = a.reshape(&[0, 2, -1]).unwrap();
        assert_eq!(r.shape(), &[0, 2, 1]);
        assert_eq!(r.size(), 0);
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
            vec![-8],    // negative stride: go backwards
            32,          // offset at last element (byte 32 = index 4)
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
        assert!(!Arc::ptr_eq(a.buffer(), c.buffer()));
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
        assert!(!Arc::ptr_eq(v.buffer(), c.buffer()));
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

    // -- NaN / Infinity → integer dtype encoding (Rust saturating cast) --

    #[test]
    fn test_from_f64_vec_nan_to_int_types() {
        // Rust saturating cast: NaN as iN/uN → 0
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
        // Rust saturating cast: +Inf as iN → iN::MAX, -Inf as iN → iN::MIN
        let a = NdArray::from_f64_vec(&[f64::INFINITY], &[1], DType::Int32).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), i32::MAX as f64);

        let a = NdArray::from_f64_vec(&[f64::NEG_INFINITY], &[1], DType::Int32).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), i32::MIN as f64);

        // +Inf as u8 → 255, -Inf as u8 → 0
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
        let a = NdArray::from_f64_vec(&[f64::INFINITY, f64::NEG_INFINITY], &[2], DType::Float64).unwrap();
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

    // -- reshape F-contiguous array preserving data values --

    #[test]
    fn test_reshape_f_contiguous_data_preserved() {
        // Create F-contiguous 3x2 array
        // a[i,j] values: a[0,0]=10, a[1,0]=20, a[2,0]=30, a[0,1]=40, a[1,1]=50, a[2,1]=60
        // F-order buffer: [10, 20, 30, 40, 50, 60]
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

        // Reshape to 1-D: should produce F-order traversal [10, 20, 30, 40, 50, 60]
        let r = a.reshape(&[6isize]).unwrap();
        assert_eq!(r.shape(), &[6]);
        // F-order reshape: elements come out in column-major order
        assert_eq!(r.item(&[0]).unwrap(), 10.0);
        assert_eq!(r.item(&[1]).unwrap(), 20.0);
        assert_eq!(r.item(&[2]).unwrap(), 30.0);
        assert_eq!(r.item(&[3]).unwrap(), 40.0);
        assert_eq!(r.item(&[4]).unwrap(), 50.0);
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
        // NaN != 0.0 is true → bool = 1
        let a = NdArray::full(&[1], f64::NAN, DType::Bool).unwrap();
        assert_eq!(a.item(&[0]).unwrap(), 1.0);
    }

    // -- arange with bool dtype --

    #[test]
    fn test_arange_bool() {
        let a = NdArray::arange(0.0, 2.0, 1.0, DType::Bool).unwrap();
        assert_eq!(a.dtype(), DType::Bool);
        assert_eq!(a.shape(), &[2]);
        assert_eq!(a.item(&[0]).unwrap(), 0.0); // 0.0 → false
        assert_eq!(a.item(&[1]).unwrap(), 1.0); // 1.0 → true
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

    // -- linspace with large num — verify endpoints exact --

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
        let a = NdArray::from_f64_vec(
            &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0],
            &[2, 3],
            DType::Float64,
        )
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
        assert!(Arc::ptr_eq(a.buffer(), s.buffer()));
    }

    #[test]
    fn test_slice_axis_empty() {
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Float64).unwrap();
        let s = a.slice_axis(0, Some(3), Some(1), 1).unwrap();
        assert_eq!(s.shape(), &[0]);
        assert_eq!(s.size(), 0);
    }

    #[test]
    fn test_slice_axis_invalid_axis() {
        let a = NdArray::arange(0.0, 5.0, 1.0, DType::Float64).unwrap();
        assert!(a.slice_axis(1, Some(0), Some(3), 1).is_err());
    }

    // -- index_axis tests --

    #[test]
    fn test_index_axis_2d_row() {
        let a = NdArray::from_f64_vec(
            &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let r = a.index_axis(0, 1).unwrap();
        assert_eq!(r.shape(), &[3]);
        assert_eq!(r.item(&[0]).unwrap(), 4.0);
        assert_eq!(r.item(&[2]).unwrap(), 6.0);
    }

    #[test]
    fn test_index_axis_2d_col() {
        let a = NdArray::from_f64_vec(
            &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0],
            &[2, 3],
            DType::Float64,
        )
        .unwrap();
        let r = a.index_axis(1, 0).unwrap();
        assert_eq!(r.shape(), &[2]);
        assert_eq!(r.item(&[0]).unwrap(), 1.0);
        assert_eq!(r.item(&[1]).unwrap(), 4.0);
    }

    #[test]
    fn test_index_axis_negative() {
        let a = NdArray::from_f64_vec(
            &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0],
            &[2, 3],
            DType::Float64,
        )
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
        assert!(Arc::ptr_eq(a.buffer(), r.buffer()));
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
        assert!(!Arc::ptr_eq(a.buffer(), b.buffer()));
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
        // Must not share buffer — flatten always produces a new copy
        assert!(!Arc::ptr_eq(a.buffer(), f.buffer()));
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
    fn test_flatten_0d() {
        let a = NdArray::from_f64_vec(&[42.0], &[], DType::Float64).unwrap();
        let f = a.flatten();
        assert_eq!(f.shape(), &[1]);
        assert_eq!(f.item(&[0]).unwrap(), 42.0);
    }

    // -- to_f64_vec tests --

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
}
