#![deny(clippy::unwrap_used)]
#![warn(clippy::expect_used)]
#![warn(clippy::panic)]

use napi::bindgen_prelude::*;
use napi_derive::napi;

use ndarx_core::{DType, NdArray as CoreNdArray};
use ndarx_core::flags::compute_contiguity;

// ---------------------------------------------------------------------------
// NdArray — napi-rs wrapper around the core Rust NdArray
// ---------------------------------------------------------------------------

/// N-dimensional array exposed to JavaScript.
///
/// This is a thin wrapper that holds the native Rust NdArray and caches
/// frequently-accessed metadata (shape, strides, dtype) on the JS side
/// to avoid FFI round-trips for property access.
#[napi]
pub struct NdArray {
    inner: CoreNdArray,
}

#[napi]
impl NdArray {
    /// Shape of the array as a JS array of numbers.
    #[napi(getter)]
    pub fn shape(&self) -> Result<Vec<u32>> {
        self.inner
            .shape()
            .iter()
            .map(|&s| {
                u32::try_from(s).map_err(|_| {
                    Error::from_reason(format!(
                        "dimension size {s} exceeds u32::MAX — array too large for JS"
                    ))
                })
            })
            .collect()
    }

    /// Element strides (not byte strides) as a JS array.
    #[napi(getter)]
    pub fn strides(&self) -> Result<Vec<i32>> {
        self.inner
            .strides_elements()
            .iter()
            .map(|&s| {
                i32::try_from(s).map_err(|_| {
                    Error::from_reason(format!(
                        "element stride {s} exceeds i32 range — array too large for JS"
                    ))
                })
            })
            .collect()
    }

    /// Number of dimensions.
    #[napi(getter)]
    pub fn ndim(&self) -> u32 {
        self.inner.ndim() as u32
    }

    /// Total number of elements.
    #[napi(getter)]
    pub fn size(&self) -> i64 {
        self.inner.size() as i64
    }

    /// Total number of bytes.
    #[napi(getter)]
    pub fn nbytes(&self) -> i64 {
        self.inner.nbytes() as i64
    }

    /// Dtype string (e.g., "float64", "int32").
    #[napi(getter)]
    pub fn dtype(&self) -> String {
        self.inner.dtype().str_code().to_string()
    }

    /// Whether this array is a view of another array's data.
    #[napi(getter, js_name = "isView")]
    pub fn is_view(&self) -> bool {
        self.inner.is_view()
    }

    /// Whether this array's data is C-contiguous.
    #[napi(getter, js_name = "isCContiguous")]
    pub fn is_c_contiguous(&self) -> bool {
        self.inner.is_c_contiguous()
    }

    /// Whether this array's data is Fortran-contiguous.
    #[napi(getter, js_name = "isFContiguous")]
    pub fn is_f_contiguous(&self) -> bool {
        self.inner.is_f_contiguous()
    }

    /// Returns an opaque integer identifying the underlying buffer.
    /// Two arrays that share memory (views) will return the same value.
    /// This is used for view/copy testing (plan Phase 1 Tier 1 item 12).
    #[napi(js_name = "bufferPtr")]
    pub fn buffer_ptr(&self) -> i64 {
        // Use Arc's pointer as a unique buffer identity
        let ptr = std::sync::Arc::as_ptr(self.inner.buffer()) as usize;
        ptr as i64
    }

    /// Check if two arrays share the same underlying buffer (memory).
    /// This is the recommended way to test the view/copy relationship.
    #[napi(js_name = "sharesMemory")]
    pub fn shares_memory(&self, other: &NdArray) -> bool {
        std::sync::Arc::ptr_eq(self.inner.buffer(), other.inner.buffer())
    }

    /// Formatted shape string, e.g., "(3, 4)".
    #[napi]
    pub fn shape_str(&self) -> String {
        self.inner.shape_str()
    }

    /// Transpose the array (returns a view with reversed axes).
    #[napi(getter, js_name = "T")]
    pub fn transpose(&self) -> NdArray {
        NdArray {
            inner: self.inner.transpose(),
        }
    }

    /// Reshape the array. Returns a view if data is contiguous.
    /// Supports `-1` for exactly one dimension to auto-infer its size.
    #[napi]
    pub fn reshape(&self, shape: Vec<i32>) -> Result<NdArray> {
        let shape: Vec<isize> = shape.iter().map(|&s| s as isize).collect();
        self.inner
            .reshape(&shape)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Create a deep copy of this array.
    #[napi]
    pub fn copy(&self) -> NdArray {
        NdArray {
            inner: self.inner.clone(),
        }
    }

    /// Read a single element by multi-dimensional index, returned as f64.
    /// For 0-d arrays, pass an empty array.
    /// For complex types, returns the real part.
    #[napi]
    pub fn item(&self, indices: Vec<u32>) -> Result<f64> {
        let indices: Vec<usize> = indices.iter().map(|&i| i as usize).collect();
        self.inner
            .item(&indices)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Debug string representation.
    #[napi(js_name = "toString")]
    pub fn to_string_js(&self) -> String {
        format!(
            "ndarx.array(shape={}, dtype={})",
            self.inner.shape_str(),
            self.inner.dtype().str_code()
        )
    }
}

// ---------------------------------------------------------------------------
// Array creation functions — np.* namespace
// ---------------------------------------------------------------------------

/// Parse a dtype string into a DType enum. Defaults to float64.
fn parse_dtype(dtype: Option<String>) -> Result<DType> {
    match dtype {
        None => Ok(DType::Float64),
        Some(s) => DType::from_str_code(&s)
            .ok_or_else(|| Error::from_reason(format!("data type '{s}' not understood"))),
    }
}

/// Create an array filled with zeros.
///
/// ```js
/// const a = ndarx.zeros([3, 4]);              // float64 by default
/// const b = ndarx.zeros([2, 3], 'float32');
/// ```
#[napi]
pub fn zeros(shape: Vec<u32>, dtype: Option<String>) -> Result<NdArray> {
    let dt = parse_dtype(dtype)?;
    let shape: Vec<usize> = shape.iter().map(|&s| s as usize).collect();
    Ok(NdArray {
        inner: CoreNdArray::zeros(&shape, dt),
    })
}

/// Create an array filled with ones.
#[napi]
pub fn ones(shape: Vec<u32>, dtype: Option<String>) -> Result<NdArray> {
    let dt = parse_dtype(dtype)?;
    let shape: Vec<usize> = shape.iter().map(|&s| s as usize).collect();

    // Fill with the byte representation of 1 for the given dtype
    let fill = one_bytes(dt);
    CoreNdArray::full_bytes(&shape, dt, &fill)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Create an empty (uninitialized — actually zero-filled for safety) array.
#[napi]
pub fn empty(shape: Vec<u32>, dtype: Option<String>) -> Result<NdArray> {
    // For safety, we zero-fill. NumPy's empty returns uninitialized memory.
    zeros(shape, dtype)
}

/// Return the byte representation of 1 for each dtype.
fn one_bytes(dtype: DType) -> Vec<u8> {
    match dtype {
        DType::Bool => vec![1],
        DType::Int8 => 1i8.to_ne_bytes().to_vec(),
        DType::Int16 => 1i16.to_ne_bytes().to_vec(),
        DType::Int32 => 1i32.to_ne_bytes().to_vec(),
        DType::Int64 => 1i64.to_ne_bytes().to_vec(),
        DType::Uint8 => 1u8.to_ne_bytes().to_vec(),
        DType::Uint16 => 1u16.to_ne_bytes().to_vec(),
        DType::Uint32 => 1u32.to_ne_bytes().to_vec(),
        DType::Uint64 => 1u64.to_ne_bytes().to_vec(),
        DType::Float16 => half::f16::from_f32(1.0).to_ne_bytes().to_vec(),
        DType::Float32 => 1.0f32.to_ne_bytes().to_vec(),
        DType::Float64 => 1.0f64.to_ne_bytes().to_vec(),
        DType::Complex64 => {
            let mut v = 1.0f32.to_ne_bytes().to_vec();
            v.extend_from_slice(&0.0f32.to_ne_bytes());
            v
        }
        DType::Complex128 => {
            let mut v = 1.0f64.to_ne_bytes().to_vec();
            v.extend_from_slice(&0.0f64.to_ne_bytes());
            v
        }
    }
}

/// Create an array from a flat Float64Array with a given shape.
///
/// This copies the data into a Rust-owned buffer.
#[napi]
pub fn from_float64_array(data: Float64Array, shape: Vec<u32>) -> Result<NdArray> {
    let shape_usize: Vec<usize> = shape.iter().map(|&s| s as usize).collect();
    let expected_size: usize = if shape_usize.is_empty() {
        1
    } else {
        shape_usize.iter().product()
    };

    if data.len() != expected_size {
        return Err(Error::from_reason(format!(
            "data length ({}) does not match shape product ({})",
            data.len(),
            expected_size
        )));
    }

    // Copy f64 values into byte buffer
    let mut buffer = Vec::with_capacity(expected_size * 8);
    for &val in data.as_ref() {
        buffer.extend_from_slice(&val.to_ne_bytes());
    }

    let strides = CoreNdArray::c_strides(&shape_usize, 8);
    let (c_contig, f_contig) = compute_contiguity(&shape_usize, &strides, 8);
    let flags = ndarx_core::ArrayFlags {
        c_contiguous: c_contig,
        f_contiguous: f_contig,
        writeable: true,
        owns_data: true,
    };

    CoreNdArray::from_raw_parts(
        std::sync::Arc::new(buffer),
        shape_usize,
        strides,
        0,
        DType::Float64,
        flags,
    )
    .map(|arr| NdArray { inner: arr })
    .map_err(|e| Error::from_reason(e.to_string()))
}

/// Create an array from a flat Int32Array with a given shape.
#[napi]
pub fn from_int32_array(data: Int32Array, shape: Vec<u32>) -> Result<NdArray> {
    let shape_usize: Vec<usize> = shape.iter().map(|&s| s as usize).collect();
    let expected_size: usize = if shape_usize.is_empty() {
        1
    } else {
        shape_usize.iter().product()
    };

    if data.len() != expected_size {
        return Err(Error::from_reason(format!(
            "data length ({}) does not match shape product ({})",
            data.len(),
            expected_size
        )));
    }

    let mut buffer = Vec::with_capacity(expected_size * 4);
    for &val in data.as_ref() {
        buffer.extend_from_slice(&val.to_ne_bytes());
    }

    let strides = CoreNdArray::c_strides(&shape_usize, 4);
    let (c_contig, f_contig) = compute_contiguity(&shape_usize, &strides, 4);
    let flags = ndarx_core::ArrayFlags {
        c_contiguous: c_contig,
        f_contiguous: f_contig,
        writeable: true,
        owns_data: true,
    };

    CoreNdArray::from_raw_parts(
        std::sync::Arc::new(buffer),
        shape_usize,
        strides,
        0,
        DType::Int32,
        flags,
    )
    .map(|arr| NdArray { inner: arr })
    .map_err(|e| Error::from_reason(e.to_string()))
}

/// Create an array from a flat JS array of numbers with a given shape and dtype.
///
/// ```js
/// const a = ndarx.array([1, 2, 3, 4, 5, 6], [2, 3]);
/// const b = ndarx.array([1, 2, 3], [3], 'int32');
/// ```
#[napi]
pub fn array(data: Vec<f64>, shape: Vec<u32>, dtype: Option<String>) -> Result<NdArray> {
    let dt = parse_dtype(dtype)?;
    let shape_usize: Vec<usize> = shape.iter().map(|&s| s as usize).collect();
    CoreNdArray::from_f64_vec(&data, &shape_usize, dt)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Create a 1-D array with evenly spaced values within a given interval.
///
/// ```js
/// const a = ndarx.arange(10);           // [0, 1, ..., 9] float64
/// const b = ndarx.arange(0, 10, 2);     // [0, 2, 4, 6, 8] float64
/// const c = ndarx.arange(0, 5, 1, 'int32');
/// ```
#[napi]
pub fn arange(
    start_or_stop: f64,
    stop: Option<f64>,
    step: Option<f64>,
    dtype: Option<String>,
) -> Result<NdArray> {
    let dt = parse_dtype(dtype)?;
    let (actual_start, actual_stop) = match stop {
        Some(s) => (start_or_stop, s),
        None => (0.0, start_or_stop),
    };
    let actual_step = step.unwrap_or(1.0);
    CoreNdArray::arange(actual_start, actual_stop, actual_step, dt)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Create a 1-D array with evenly spaced values between start and stop.
///
/// ```js
/// const a = ndarx.linspace(0, 1, 100);  // 100 values from 0 to 1
/// ```
#[napi]
pub fn linspace(start: f64, stop: f64, num: Option<u32>, dtype: Option<String>) -> Result<NdArray> {
    let dt = parse_dtype(dtype)?;
    let n = num.unwrap_or(50) as usize;
    CoreNdArray::linspace(start, stop, n, dt)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Create an array filled with a given value.
///
/// ```js
/// const a = ndarx.full([3, 4], 7.0);            // 3x4 of 7.0, float64
/// const b = ndarx.full([2, 2], 1, 'int32');
/// ```
#[napi]
pub fn full(shape: Vec<u32>, fill_value: f64, dtype: Option<String>) -> Result<NdArray> {
    let dt = parse_dtype(dtype)?;
    let shape_usize: Vec<usize> = shape.iter().map(|&s| s as usize).collect();
    CoreNdArray::full(&shape_usize, fill_value, dt)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}
