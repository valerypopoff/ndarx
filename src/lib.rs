#![deny(clippy::unwrap_used)]
#![warn(clippy::expect_used)]
#![warn(clippy::panic)]

use napi::bindgen_prelude::*;
use napi_derive::napi;

use ndarx_core::blas;
use ndarx_core::concat;
use ndarx_core::creation;
use ndarx_core::flags::compute_contiguity;
use ndarx_core::indexing::{normalize_index, IndexSpec, Slice as CoreSlice};
use ndarx_core::linalg;
use ndarx_core::reduce::{reduce, reduce_to_scalar, ReduceOp, ReduceOptions};
use ndarx_core::sort;
use ndarx_core::stats;
use ndarx_core::ufunc::{
    binary_ufunc, binary_ufunc_into, binary_ufunc_inplace, binary_ufunc_scalar,
    binary_ufunc_scalar_inplace, clip as core_clip, compare_ufunc, unary_ufunc,
    where_ternary as core_where, BinaryOp, CompareOp, UnaryOp,
};
use ndarx_core::{DType, NdArray as CoreNdArray};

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

    /// NumPy-style string representation.
    #[napi(js_name = "toString")]
    pub fn to_string_js(&self) -> String {
        self.inner.format_array()
    }

    /// Return flat f64 data for tolist(). The JS layer builds nesting from shape.
    /// For 0-d arrays returns a single-element array.
    #[napi(js_name = "tolistFlat")]
    pub fn tolist_flat_js(&self) -> Result<Vec<f64>> {
        self.inner
            .tolist_flat()
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Clamp every element to [min, max]. Returns a new array.
    #[napi]
    pub fn clip(&self, a_min: Option<f64>, a_max: Option<f64>) -> Result<NdArray> {
        core_clip(&self.inner, a_min, a_max)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Cast the array to a new dtype. Returns a new owned copy.
    #[napi]
    pub fn astype(&self, dtype: String) -> Result<NdArray> {
        let dt = DType::from_str_code(&dtype)
            .ok_or_else(|| Error::from_reason(format!("data type '{dtype}' not understood")))?;
        self.inner
            .astype(dt)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Slice along a single axis, returning a view.
    #[napi(js_name = "sliceAxis")]
    pub fn slice_axis(
        &self,
        axis: u32,
        start: Option<i32>,
        stop: Option<i32>,
        step: Option<i32>,
    ) -> Result<NdArray> {
        let st = step.unwrap_or(1) as isize;
        self.inner
            .slice_axis(
                axis as usize,
                start.map(|s| s as isize),
                stop.map(|s| s as isize),
                st,
            )
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Integer index along a single axis, reducing that dimension.
    #[napi(js_name = "indexAxis")]
    pub fn index_axis(&self, axis: u32, index: i32) -> Result<NdArray> {
        self.inner
            .index_axis(axis as usize, index as isize)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Multi-dimensional basic indexing from a string like "1:3, :, 0".
    ///
    /// Supports: integer indices, slices (start:stop:step), ellipsis ("..."),
    /// newaxis ("newaxis"/"None").
    /// Returns a view — no data is copied.
    #[napi(js_name = "getItem")]
    pub fn get_item(&self, index_str: String) -> Result<NdArray> {
        self.inner
            .get_item_str(&index_str)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Multi-dimensional basic indexing from structured specs.
    ///
    /// Accepts an array of spec objects:
    /// - { type: "index", value: number }
    /// - { type: "slice", start?: number, stop?: number, step?: number }
    /// - { type: "ellipsis" }
    /// - { type: "newaxis" }
    #[napi(js_name = "getItemSpecs")]
    pub fn get_item_specs(&self, env: Env, specs: Vec<Object>) -> Result<NdArray> {
        let _ = env;
        let parsed = parse_js_spec_objects(&specs)?;
        self.inner
            .get_item(&parsed)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Boolean mask indexing — select elements where mask is True.
    ///
    /// Returns a 1-D copy of the selected elements.
    /// The mask must be Bool dtype and its shape must match the array's shape.
    #[napi(js_name = "booleanMask")]
    pub fn boolean_mask(&self, mask: &NdArray) -> Result<NdArray> {
        self.inner
            .boolean_mask(&mask.inner)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Take elements along an axis using an array of integer indices (fancy indexing).
    ///
    /// Returns a new owned array.
    #[napi]
    pub fn take(&self, indices: Vec<f64>, axis: f64) -> Result<NdArray> {
        let idx: Vec<isize> = indices
            .iter()
            .enumerate()
            .map(|(i, &v)| parse_js_integer(v, &format!("indices[{i}]")))
            .collect::<Result<Vec<_>>>()?;
        let axis_isize = parse_js_integer(axis, "axis")?;
        let normalized_axis = normalize_axis(axis_isize, self.inner.ndim())?;
        self.inner
            .take(&idx, normalized_axis)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Set a single element by multi-dimensional index.
    #[napi(js_name = "setItemScalar")]
    pub fn set_item_scalar(&mut self, indices: Vec<f64>, value: f64) -> Result<()> {
        if indices.len() != self.inner.ndim() {
            return Err(Error::from_reason(format!(
                "index has {} dimensions, array has {}",
                indices.len(),
                self.inner.ndim(),
            )));
        }
        let mut idx = Vec::with_capacity(indices.len());
        for (axis, &raw) in indices.iter().enumerate() {
            let parsed = parse_js_integer(raw, &format!("indices[{axis}]"))?;
            let norm = normalize_index(parsed, self.inner.shape()[axis]).map_err(|_| {
                Error::from_reason(format!(
                    "index {parsed} is out of bounds for axis {axis} with size {}",
                    self.inner.shape()[axis]
                ))
            })?;
            idx.push(norm);
        }
        self.inner
            .set_item_scalar(&idx, value)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Assign a scalar value to a slice region (string-based indexing).
    #[napi(js_name = "setSliceScalar")]
    pub fn set_slice_scalar(&mut self, index_str: String, value: f64) -> Result<()> {
        let specs = ndarx_core::indexing::parse_index_str(&index_str)
            .map_err(|e| Error::from_reason(e.to_string()))?;
        self.inner
            .set_item_from_scalar(&specs, value)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Assign values from a source array to a slice region (string-based indexing).
    #[napi(js_name = "setSliceArray")]
    pub fn set_slice_array(&mut self, index_str: String, source: &NdArray) -> Result<()> {
        let specs = ndarx_core::indexing::parse_index_str(&index_str)
            .map_err(|e| Error::from_reason(e.to_string()))?;
        self.inner
            .set_item_from_array(&specs, &source.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Set elements selected by a boolean mask to a scalar value.
    #[napi(js_name = "setBooleanMaskScalar")]
    pub fn set_boolean_mask_scalar(&mut self, mask: &NdArray, value: f64) -> Result<()> {
        self.inner
            .set_boolean_mask_scalar(&mask.inner, value)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Flatten the array into a 1-D C-contiguous copy.
    #[napi]
    pub fn flatten(&self) -> NdArray {
        NdArray {
            inner: self.inner.flatten(),
        }
    }

    /// Return all elements as a Float64Array (decoded to f64).
    #[napi(js_name = "toF64Array")]
    pub fn to_f64_array(&self) -> Result<Vec<f64>> {
        self.inner
            .to_f64_vec()
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    // -- Reduction methods on NdArray -----------------------------------------

    /// Sum of array elements. Full reduction returns f64.
    #[napi(js_name = "sumAll")]
    pub fn sum_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::Sum, &self.inner).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Sum along an axis, returning a new array.
    #[napi(js_name = "sumAxis")]
    pub fn sum_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::Sum, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Mean of array elements. Full reduction returns f64.
    #[napi(js_name = "meanAll")]
    pub fn mean_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::Mean, &self.inner).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Mean along an axis.
    #[napi(js_name = "meanAxis")]
    pub fn mean_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::Mean, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Minimum of array elements. Full reduction returns f64.
    #[napi(js_name = "minAll")]
    pub fn min_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::Min, &self.inner).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Min along an axis.
    #[napi(js_name = "minAxis")]
    pub fn min_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::Min, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Maximum of array elements. Full reduction returns f64.
    #[napi(js_name = "maxAll")]
    pub fn max_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::Max, &self.inner).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Max along an axis.
    #[napi(js_name = "maxAxis")]
    pub fn max_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::Max, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Argmin of array elements. Full reduction returns f64 (index).
    #[napi(js_name = "argminAll")]
    pub fn argmin_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::ArgMin, &self.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Argmin along an axis.
    #[napi(js_name = "argminAxis")]
    pub fn argmin_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::ArgMin, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Argmax of array elements. Full reduction returns f64 (index).
    #[napi(js_name = "argmaxAll")]
    pub fn argmax_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::ArgMax, &self.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Argmax along an axis.
    #[napi(js_name = "argmaxAxis")]
    pub fn argmax_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::ArgMax, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Product of array elements. Full reduction returns f64.
    #[napi(js_name = "prodAll")]
    pub fn prod_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::Prod, &self.inner).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Product along an axis.
    #[napi(js_name = "prodAxis")]
    pub fn prod_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::Prod, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    // -- NaN-aware reduction methods --

    /// NaN-safe sum of array elements. Treats NaN as zero.
    #[napi(js_name = "nansumAll")]
    pub fn nansum_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::NanSum, &self.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// NaN-safe sum along an axis.
    #[napi(js_name = "nansumAxis")]
    pub fn nansum_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::NanSum, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// NaN-safe mean of array elements.
    #[napi(js_name = "nanmeanAll")]
    pub fn nanmean_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::NanMean, &self.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// NaN-safe mean along an axis.
    #[napi(js_name = "nanmeanAxis")]
    pub fn nanmean_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::NanMean, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// NaN-safe minimum of array elements.
    #[napi(js_name = "nanminAll")]
    pub fn nanmin_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::NanMin, &self.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// NaN-safe minimum along an axis.
    #[napi(js_name = "nanminAxis")]
    pub fn nanmin_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::NanMin, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// NaN-safe maximum of array elements.
    #[napi(js_name = "nanmaxAll")]
    pub fn nanmax_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::NanMax, &self.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// NaN-safe maximum along an axis.
    #[napi(js_name = "nanmaxAxis")]
    pub fn nanmax_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::NanMax, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    // -- In-place arithmetic methods (P0-A) -----------------------------------

    /// In-place addition: `this += other` (with broadcasting of `other`).
    #[napi(js_name = "addInPlace")]
    pub fn add_in_place(&mut self, other: &NdArray) -> Result<()> {
        binary_ufunc_inplace(BinaryOp::Add, &mut self.inner, &other.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// In-place subtraction: `this -= other`.
    #[napi(js_name = "subtractInPlace")]
    pub fn subtract_in_place(&mut self, other: &NdArray) -> Result<()> {
        binary_ufunc_inplace(BinaryOp::Subtract, &mut self.inner, &other.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// In-place multiplication: `this *= other`.
    #[napi(js_name = "multiplyInPlace")]
    pub fn multiply_in_place(&mut self, other: &NdArray) -> Result<()> {
        binary_ufunc_inplace(BinaryOp::Multiply, &mut self.inner, &other.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// In-place division: `this /= other`.
    /// Only works when `this` is a float dtype (since int / int produces float).
    #[napi(js_name = "divideInPlace")]
    pub fn divide_in_place(&mut self, other: &NdArray) -> Result<()> {
        binary_ufunc_inplace(BinaryOp::Divide, &mut self.inner, &other.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// In-place scalar addition: `this += scalar`.
    #[napi(js_name = "addScalarInPlace")]
    pub fn add_scalar_in_place(&mut self, scalar: f64) -> Result<()> {
        binary_ufunc_scalar_inplace(
            BinaryOp::Add,
            &mut self.inner,
            scalar,
            is_integer_like(scalar),
        )
        .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// In-place scalar subtraction: `this -= scalar`.
    #[napi(js_name = "subtractScalarInPlace")]
    pub fn subtract_scalar_in_place(&mut self, scalar: f64) -> Result<()> {
        binary_ufunc_scalar_inplace(
            BinaryOp::Subtract,
            &mut self.inner,
            scalar,
            is_integer_like(scalar),
        )
        .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// In-place scalar multiplication: `this *= scalar`.
    #[napi(js_name = "multiplyScalarInPlace")]
    pub fn multiply_scalar_in_place(&mut self, scalar: f64) -> Result<()> {
        binary_ufunc_scalar_inplace(
            BinaryOp::Multiply,
            &mut self.inner,
            scalar,
            is_integer_like(scalar),
        )
        .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// In-place scalar division: `this /= scalar`.
    #[napi(js_name = "divideScalarInPlace")]
    pub fn divide_scalar_in_place(&mut self, scalar: f64) -> Result<()> {
        binary_ufunc_scalar_inplace(
            BinaryOp::Divide,
            &mut self.inner,
            scalar,
            is_integer_like(scalar),
        )
        .map_err(|e| Error::from_reason(e.to_string()))
    }

    // -- Statistical methods (P2-C) -------------------------------------------

    /// Variance of all elements. ddof = degrees of freedom (0 = population, 1 = sample).
    #[napi(js_name = "varAll")]
    pub fn var_all(&self, ddof: Option<f64>) -> Result<f64> {
        let ddof = ddof.unwrap_or(0.0) as usize;
        stats::var_all(&self.inner, ddof).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Standard deviation of all elements.
    #[napi(js_name = "stdAll")]
    pub fn std_all(&self, ddof: Option<f64>) -> Result<f64> {
        let ddof = ddof.unwrap_or(0.0) as usize;
        stats::std_all(&self.inner, ddof).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Variance along an axis.
    #[napi(js_name = "varAxis")]
    pub fn var_axis(&self, axis: f64, ddof: Option<f64>, keepdims: Option<bool>) -> Result<NdArray> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let ddof = ddof.unwrap_or(0.0) as usize;
        stats::var_axis(&self.inner, axis, ddof, keepdims.unwrap_or(false))
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Standard deviation along an axis.
    #[napi(js_name = "stdAxis")]
    pub fn std_axis(&self, axis: f64, ddof: Option<f64>, keepdims: Option<bool>) -> Result<NdArray> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let ddof = ddof.unwrap_or(0.0) as usize;
        stats::std_axis(&self.inner, axis, ddof, keepdims.unwrap_or(false))
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Cumulative sum (flattened or along an axis).
    #[napi(js_name = "cumsum")]
    pub fn cumsum_js(&self, axis: Option<f64>) -> Result<NdArray> {
        let ax = match axis {
            Some(a) => {
                let a_isize = parse_js_integer(a, "axis")?;
                let norm = normalize_axis(a_isize, self.inner.ndim())?;
                Some(norm)
            }
            None => None,
        };
        stats::cumsum(&self.inner, ax)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Cumulative product (flattened or along an axis).
    #[napi(js_name = "cumprod")]
    pub fn cumprod_js(&self, axis: Option<f64>) -> Result<NdArray> {
        let ax = match axis {
            Some(a) => {
                let a_isize = parse_js_integer(a, "axis")?;
                let norm = normalize_axis(a_isize, self.inner.ndim())?;
                Some(norm)
            }
            None => None,
        };
        stats::cumprod(&self.inner, ax)
            .map(|arr| NdArray { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Median of all elements.
    #[napi(js_name = "medianAll")]
    pub fn median_all(&self) -> Result<f64> {
        stats::median_all(&self.inner).map_err(|e| Error::from_reason(e.to_string()))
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

// ---------------------------------------------------------------------------
// Ufunc free functions — np.add, np.subtract, etc.
// ---------------------------------------------------------------------------

/// Helper: determine if a JS number is "integer-like" for weak scalar rule.
fn is_integer_like(val: f64) -> bool {
    val.is_finite() && val.fract() == 0.0
}

/// Elementwise addition of two arrays (with broadcasting).
#[napi(js_name = "add")]
pub fn add_arrays(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    binary_ufunc(BinaryOp::Add, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise addition: array + scalar.
#[napi(js_name = "addScalar")]
pub fn add_scalar(a: &NdArray, scalar: f64) -> Result<NdArray> {
    binary_ufunc_scalar(BinaryOp::Add, &a.inner, scalar, is_integer_like(scalar))
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise subtraction of two arrays.
#[napi(js_name = "subtract")]
pub fn subtract_arrays(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    binary_ufunc(BinaryOp::Subtract, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise subtraction: array - scalar.
#[napi(js_name = "subtractScalar")]
pub fn subtract_scalar(a: &NdArray, scalar: f64) -> Result<NdArray> {
    binary_ufunc_scalar(
        BinaryOp::Subtract,
        &a.inner,
        scalar,
        is_integer_like(scalar),
    )
    .map(|arr| NdArray { inner: arr })
    .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise multiplication of two arrays.
#[napi(js_name = "multiply")]
pub fn multiply_arrays(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    binary_ufunc(BinaryOp::Multiply, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise multiplication: array * scalar.
#[napi(js_name = "multiplyScalar")]
pub fn multiply_scalar(a: &NdArray, scalar: f64) -> Result<NdArray> {
    binary_ufunc_scalar(
        BinaryOp::Multiply,
        &a.inner,
        scalar,
        is_integer_like(scalar),
    )
    .map(|arr| NdArray { inner: arr })
    .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise division of two arrays.
#[napi(js_name = "divide")]
pub fn divide_arrays(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    binary_ufunc(BinaryOp::Divide, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise division: array / scalar.
#[napi(js_name = "divideScalar")]
pub fn divide_scalar(a: &NdArray, scalar: f64) -> Result<NdArray> {
    binary_ufunc_scalar(BinaryOp::Divide, &a.inner, scalar, is_integer_like(scalar))
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise power of two arrays.
#[napi(js_name = "power")]
pub fn power_arrays(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    binary_ufunc(BinaryOp::Power, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise power: array ** scalar.
#[napi(js_name = "powerScalar")]
pub fn power_scalar(a: &NdArray, scalar: f64) -> Result<NdArray> {
    binary_ufunc_scalar(BinaryOp::Power, &a.inner, scalar, is_integer_like(scalar))
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// -- Binary ufuncs with `out` parameter (P0-A) --

/// Elementwise addition writing into a pre-allocated output array.
#[napi(js_name = "addInto")]
pub fn add_into(a: &NdArray, b: &NdArray, out: &mut NdArray) -> Result<()> {
    binary_ufunc_into(BinaryOp::Add, &a.inner, &b.inner, &mut out.inner)
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise subtraction writing into a pre-allocated output array.
#[napi(js_name = "subtractInto")]
pub fn subtract_into(a: &NdArray, b: &NdArray, out: &mut NdArray) -> Result<()> {
    binary_ufunc_into(BinaryOp::Subtract, &a.inner, &b.inner, &mut out.inner)
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise multiplication writing into a pre-allocated output array.
#[napi(js_name = "multiplyInto")]
pub fn multiply_into(a: &NdArray, b: &NdArray, out: &mut NdArray) -> Result<()> {
    binary_ufunc_into(BinaryOp::Multiply, &a.inner, &b.inner, &mut out.inner)
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise division writing into a pre-allocated output array.
#[napi(js_name = "divideInto")]
pub fn divide_into(a: &NdArray, b: &NdArray, out: &mut NdArray) -> Result<()> {
    binary_ufunc_into(BinaryOp::Divide, &a.inner, &b.inner, &mut out.inner)
        .map_err(|e| Error::from_reason(e.to_string()))
}

// -- Unary ufuncs --

/// Elementwise negation.
#[napi]
pub fn negative(a: &NdArray) -> Result<NdArray> {
    unary_ufunc(UnaryOp::Negative, &a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise absolute value.
#[napi(js_name = "abs")]
pub fn abs_array(a: &NdArray) -> Result<NdArray> {
    unary_ufunc(UnaryOp::Abs, &a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise square root.
#[napi]
pub fn sqrt(a: &NdArray) -> Result<NdArray> {
    unary_ufunc(UnaryOp::Sqrt, &a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise exponential.
#[napi]
pub fn exp(a: &NdArray) -> Result<NdArray> {
    unary_ufunc(UnaryOp::Exp, &a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise natural logarithm.
#[napi]
pub fn log(a: &NdArray) -> Result<NdArray> {
    unary_ufunc(UnaryOp::Log, &a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// -- Comparison ufuncs --

/// Elementwise equality comparison. Returns Bool array.
#[napi]
pub fn equal(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    compare_ufunc(CompareOp::Equal, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise not-equal comparison.
#[napi(js_name = "notEqual")]
pub fn not_equal(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    compare_ufunc(CompareOp::NotEqual, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise less-than comparison.
#[napi]
pub fn less(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    compare_ufunc(CompareOp::Less, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise less-than-or-equal comparison.
#[napi(js_name = "lessEqual")]
pub fn less_equal(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    compare_ufunc(CompareOp::LessEqual, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise greater-than comparison.
#[napi]
pub fn greater(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    compare_ufunc(CompareOp::Greater, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise greater-than-or-equal comparison.
#[napi(js_name = "greaterEqual")]
pub fn greater_equal(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    compare_ufunc(CompareOp::GreaterEqual, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// ---------------------------------------------------------------------------
// Linear algebra — np.dot, np.matmul
// ---------------------------------------------------------------------------

/// Dot product of two arrays (NumPy-compatible).
///
/// - 1D × 1D → scalar (inner product)
/// - 2D × 1D → 1D (matrix-vector)
/// - 1D × 2D → 1D (vector-matrix)
/// - 2D × 2D → 2D (matrix multiply)
/// - N-D × 1-D → N-1-D (contract last axis of `a` with axis 0 of `b`)
/// - N-D × M-D (M>=2) → N+M-2-D (contract last axis of `a` with second-last of `b`)
/// - 0-d × any → elementwise multiply
#[napi(js_name = "dot")]
pub fn dot_arrays(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    blas::dot(&a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Matrix product of two arrays (NumPy-compatible).
///
/// Like dot, but also supports N-D batched matmul with broadcasting.
/// Scalars (0-d) are NOT allowed.
#[napi]
pub fn matmul(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    blas::matmul(&a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// ---------------------------------------------------------------------------
// Ternary where — np.where(condition, x, y)
// ---------------------------------------------------------------------------

/// Conditional element selection: where condition is true pick from x, else y.
/// All three arrays are broadcast together. Condition must be Bool dtype.
#[napi(js_name = "where")]
pub fn where_arrays(condition: &NdArray, x: &NdArray, y: &NdArray) -> Result<NdArray> {
    core_where(&condition.inner, &x.inner, &y.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Clamp every element of an array to [a_min, a_max]. Free function variant.
#[napi(js_name = "clipArray")]
pub fn clip_array(a: &NdArray, a_min: Option<f64>, a_max: Option<f64>) -> Result<NdArray> {
    core_clip(&a.inner, a_min, a_max)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// ---------------------------------------------------------------------------
// Array creation — P2-D: eye, diag, tril, triu
// ---------------------------------------------------------------------------

/// Create a 2-D identity/diagonal matrix.
#[napi(js_name = "eye")]
pub fn eye_array(n: u32, m: Option<u32>, k: Option<i32>, dtype: Option<String>) -> Result<NdArray> {
    let dt = parse_dtype(dtype)?;
    let m_usize = m.map(|v| v as usize);
    let k_val = k.unwrap_or(0) as isize;
    creation::eye(n as usize, m_usize, k_val, dt)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Extract a diagonal or construct a diagonal matrix.
#[napi(js_name = "diag")]
pub fn diag_array(a: &NdArray, k: Option<i32>) -> Result<NdArray> {
    creation::diag(&a.inner, k.unwrap_or(0) as isize)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Lower triangle of a matrix.
#[napi(js_name = "tril")]
pub fn tril_array(a: &NdArray, k: Option<i32>) -> Result<NdArray> {
    creation::tril(&a.inner, k.unwrap_or(0) as isize)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Upper triangle of a matrix.
#[napi(js_name = "triu")]
pub fn triu_array(a: &NdArray, k: Option<i32>) -> Result<NdArray> {
    creation::triu(&a.inner, k.unwrap_or(0) as isize)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// ---------------------------------------------------------------------------
// Sorting and searching — P2-B: sort, argsort, searchsorted
// ---------------------------------------------------------------------------

/// Sort an array along an axis (or flattened if axis is null).
#[napi(js_name = "sort")]
pub fn sort_array(a: &NdArray, axis: Option<f64>) -> Result<NdArray> {
    let ax = match axis {
        Some(a) => Some(parse_js_integer(a, "axis")?),
        None => None,
    };
    sort::sort(&a.inner, ax)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Return the indices that would sort an array.
#[napi(js_name = "argsort")]
pub fn argsort_array(a: &NdArray, axis: Option<f64>) -> Result<NdArray> {
    let ax = match axis {
        Some(a) => Some(parse_js_integer(a, "axis")?),
        None => None,
    };
    sort::argsort(&a.inner, ax)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Binary search in a sorted 1-D array.
#[napi(js_name = "searchsorted")]
pub fn searchsorted_array(a: &NdArray, v: &NdArray, side: Option<String>) -> Result<NdArray> {
    let side_str = side.as_deref().unwrap_or("left");
    sort::searchsorted(&a.inner, &v.inner, side_str)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// ---------------------------------------------------------------------------
// Concatenation and stacking — P2-E
// ---------------------------------------------------------------------------

/// Concatenate arrays along an existing axis.
#[napi(js_name = "concatenate")]
pub fn concatenate_arrays(arrays: Vec<&NdArray>, axis: Option<f64>) -> Result<NdArray> {
    if arrays.is_empty() {
        return Err(Error::from_reason(
            "need at least one array to concatenate".to_string(),
        ));
    }
    let axis_isize = parse_js_integer(axis.unwrap_or(0.0), "axis")?;
    let axis = normalize_axis(axis_isize, arrays[0].inner.ndim())?;
    let inner_refs: Vec<&CoreNdArray> = arrays.iter().map(|a| &a.inner).collect();
    concat::concatenate(&inner_refs, axis)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Stack arrays along a new axis.
#[napi(js_name = "stack")]
pub fn stack_arrays(arrays: Vec<&NdArray>, axis: Option<f64>) -> Result<NdArray> {
    if arrays.is_empty() {
        return Err(Error::from_reason(
            "need at least one array to stack".to_string(),
        ));
    }
    let axis_isize = parse_js_integer(axis.unwrap_or(0.0), "axis")?;
    // stack inserts a new axis, so valid range is [0, ndim] (ndim+1 total positions)
    let ndim = arrays[0].inner.ndim();
    let ndim_plus = ndim + 1;
    let normalized = if axis_isize < 0 {
        axis_isize + ndim_plus as isize
    } else {
        axis_isize
    };
    if normalized < 0 || normalized as usize > ndim {
        return Err(Error::from_reason(format!(
            "axis {axis_isize} is out of bounds for array of dimension {ndim_plus}"
        )));
    }
    let axis = normalized as usize;
    let inner_refs: Vec<&CoreNdArray> = arrays.iter().map(|a| &a.inner).collect();
    concat::stack(&inner_refs, axis)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Vertical stack (row-wise concatenation).
#[napi(js_name = "vstack")]
pub fn vstack_arrays(arrays: Vec<&NdArray>) -> Result<NdArray> {
    let inner_refs: Vec<&CoreNdArray> = arrays.iter().map(|a| &a.inner).collect();
    concat::vstack(&inner_refs)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Horizontal stack (column-wise concatenation).
#[napi(js_name = "hstack")]
pub fn hstack_arrays(arrays: Vec<&NdArray>) -> Result<NdArray> {
    let inner_refs: Vec<&CoreNdArray> = arrays.iter().map(|a| &a.inner).collect();
    concat::hstack(&inner_refs)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Split an array into sub-arrays at given indices along an axis.
#[napi(js_name = "split")]
pub fn split_array(a: &NdArray, indices: Vec<u32>, axis: Option<f64>) -> Result<Vec<NdArray>> {
    let axis_isize = parse_js_integer(axis.unwrap_or(0.0), "axis")?;
    let axis = normalize_axis(axis_isize, a.inner.ndim())?;
    let indices_usize: Vec<usize> = indices.iter().map(|&i| i as usize).collect();
    concat::split(&a.inner, &indices_usize, axis)
        .map(|arrs| arrs.into_iter().map(|arr| NdArray { inner: arr }).collect())
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Split an array into equal sections along an axis.
#[napi(js_name = "splitEqual")]
pub fn split_equal_array(a: &NdArray, sections: u32, axis: Option<f64>) -> Result<Vec<NdArray>> {
    let axis_isize = parse_js_integer(axis.unwrap_or(0.0), "axis")?;
    let axis = normalize_axis(axis_isize, a.inner.ndim())?;
    concat::split_equal(&a.inner, sections as usize, axis)
        .map(|arrs| arrs.into_iter().map(|arr| NdArray { inner: arr }).collect())
        .map_err(|e| Error::from_reason(e.to_string()))
}

// ---------------------------------------------------------------------------
// Linear algebra — P2-A: solve, inv, det, norm, svd, qr, cholesky, etc.
// ---------------------------------------------------------------------------

/// Solve a linear system Ax = b.
#[napi(js_name = "linalgSolve")]
pub fn linalg_solve(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    linalg::solve(&a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Compute the matrix inverse.
#[napi(js_name = "linalgInv")]
pub fn linalg_inv(a: &NdArray) -> Result<NdArray> {
    linalg::inv(&a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Compute the determinant of a square matrix.
#[napi(js_name = "linalgDet")]
pub fn linalg_det(a: &NdArray) -> Result<f64> {
    linalg::det(&a.inner).map_err(|e| Error::from_reason(e.to_string()))
}

/// Compute the matrix or vector norm.
#[napi(js_name = "linalgNorm")]
pub fn linalg_norm(a: &NdArray, ord: Option<String>) -> Result<f64> {
    linalg::norm(&a.inner, ord.as_deref()).map_err(|e| Error::from_reason(e.to_string()))
}

/// Singular Value Decomposition. Returns [u, s, vh].
#[napi(js_name = "linalgSvd")]
pub fn linalg_svd(a: &NdArray) -> Result<Vec<NdArray>> {
    let (u, s, vh) = linalg::svd(&a.inner).map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(vec![
        NdArray { inner: u },
        NdArray { inner: s },
        NdArray { inner: vh },
    ])
}

/// QR decomposition. Returns [q, r].
#[napi(js_name = "linalgQr")]
pub fn linalg_qr(a: &NdArray) -> Result<Vec<NdArray>> {
    let (q, r) = linalg::qr(&a.inner).map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(vec![NdArray { inner: q }, NdArray { inner: r }])
}

/// Cholesky decomposition. Returns lower-triangular matrix L.
#[napi(js_name = "linalgCholesky")]
pub fn linalg_cholesky(a: &NdArray) -> Result<NdArray> {
    linalg::cholesky(&a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Least-squares solution to Ax = b.
#[napi(js_name = "linalgLstsq")]
pub fn linalg_lstsq(a: &NdArray, b: &NdArray) -> Result<NdArray> {
    linalg::lstsq(&a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Compute the numerical rank of a matrix.
#[napi(js_name = "linalgMatrixRank")]
pub fn linalg_matrix_rank(a: &NdArray, tol: Option<f64>) -> Result<u32> {
    linalg::matrix_rank(&a.inner, tol)
        .map(|r| r as u32)
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Moore-Penrose pseudoinverse.
#[napi(js_name = "linalgPinv")]
pub fn linalg_pinv(a: &NdArray) -> Result<NdArray> {
    linalg::pinv(&a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// ---------------------------------------------------------------------------
// Helper: parse JS spec objects into IndexSpec values
// ---------------------------------------------------------------------------

fn parse_js_spec_objects(specs: &[Object]) -> Result<Vec<IndexSpec>> {
    let mut result = Vec::with_capacity(specs.len());
    for obj in specs {
        let spec_type: String = obj
            .get::<&str, String>("type")
            .map_err(|e| Error::from_reason(format!("invalid spec object: {e}")))?
            .ok_or_else(|| Error::from_reason("spec object missing 'type' field".to_string()))?;

        match spec_type.as_str() {
            "index" => {
                let value = parse_required_isize_field(obj, "value", "index spec")?;
                result.push(IndexSpec::Index(value));
            }
            "slice" => {
                let start = parse_optional_isize_field(obj, "start", "slice spec")?;
                let stop = parse_optional_isize_field(obj, "stop", "slice spec")?;
                let st = parse_optional_isize_field(obj, "step", "slice spec")?.unwrap_or(1);
                if st == 0 {
                    return Err(Error::from_reason("slice step cannot be zero".to_string()));
                }
                result.push(IndexSpec::Slice(CoreSlice {
                    start,
                    stop,
                    step: st,
                }));
            }
            "ellipsis" => {
                result.push(IndexSpec::Ellipsis);
            }
            "newaxis" => {
                result.push(IndexSpec::NewAxis);
            }
            other => {
                return Err(Error::from_reason(format!("unknown spec type: '{other}'")));
            }
        }
    }
    Ok(result)
}

fn parse_required_isize_field(obj: &Object, field: &str, context: &str) -> Result<isize> {
    parse_optional_isize_field(obj, field, context)?
        .ok_or_else(|| Error::from_reason(format!("{context} missing '{field}' field")))
}

fn parse_optional_isize_field(obj: &Object, field: &str, context: &str) -> Result<Option<isize>> {
    let value: Option<f64> = obj
        .get::<&str, f64>(field)
        .map_err(|e| Error::from_reason(format!("invalid {context}: {e}")))?;
    value.map(|v| parse_js_integer(v, field)).transpose()
}

fn parse_js_integer(value: f64, field: &str) -> Result<isize> {
    if !value.is_finite() {
        return Err(Error::from_reason(format!(
            "{field} must be a finite integer, got {value}"
        )));
    }
    if value.fract() != 0.0 {
        return Err(Error::from_reason(format!(
            "{field} must be an integer, got {value}"
        )));
    }
    if value < isize::MIN as f64 || value > isize::MAX as f64 {
        return Err(Error::from_reason(format!(
            "{field} is out of range for platform index size: {value}"
        )));
    }
    Ok(value as isize)
}

fn normalize_axis(axis: isize, ndim: usize) -> Result<usize> {
    let ndim_isize = ndim as isize;
    let normalized = if axis < 0 { axis + ndim_isize } else { axis };
    if normalized < 0 || normalized >= ndim_isize {
        return Err(Error::from_reason(format!(
            "axis {axis} is out of bounds for array of dimension {ndim}"
        )));
    }
    Ok(normalized as usize)
}
