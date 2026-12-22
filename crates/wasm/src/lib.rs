#![deny(clippy::unwrap_used)]
#![warn(clippy::expect_used)]
#![warn(clippy::panic)]

use wasm_bindgen::prelude::*;

use ndarx_core::blas;
use ndarx_core::concat;
use ndarx_core::creation;
use ndarx_core::indexing::{normalize_index, IndexSpec, Slice as CoreSlice};
use ndarx_core::linalg;
use ndarx_core::reduce::{reduce, reduce_to_scalar, ReduceOp, ReduceOptions};
use ndarx_core::shape::{checked_nbytes, checked_shape_size, MAX_CROSS_BACKEND_DIMENSION};
use ndarx_core::sort;
use ndarx_core::stats;
use ndarx_core::ufunc::{
    binary_ufunc, binary_ufunc_inplace, binary_ufunc_into, binary_ufunc_scalar,
    binary_ufunc_scalar_inplace, binary_ufunc_scalar_left, clip as core_clip, compare_ufunc,
    unary_ufunc, unary_ufunc_into, where_ternary as core_where, BinaryOp, CompareOp, UnaryOp,
};
use ndarx_core::{DType, NdArray as CoreNdArray};

const BUILD_IDENTITY: Option<&str> = option_env!("NDARX_BUILD_IDENTITY");

fn clean_build_identity() -> Option<String> {
    BUILD_IDENTITY
        .filter(|identity| {
            identity.len() == 40 && identity.bytes().all(|byte| byte.is_ascii_hexdigit())
        })
        .map(|identity| identity.to_ascii_lowercase())
}

/// Internal provenance diagnostic consumed by the TypeScript loader.
#[wasm_bindgen(js_name = __ndarxBuildIdentity)]
pub fn ndarx_build_identity() -> Option<String> {
    clean_build_identity()
}

// ---------------------------------------------------------------------------
// Error conversion helper
// ---------------------------------------------------------------------------

fn to_js_err<E: std::fmt::Display>(e: E) -> JsError {
    JsError::new(&e.to_string())
}

fn parse_dtype(dtype: Option<String>) -> Result<DType, JsError> {
    match dtype {
        None => Ok(DType::Float64),
        Some(s) => DType::from_str_code(&s)
            .ok_or_else(|| JsError::new(&format!("data type '{s}' not understood"))),
    }
}

fn parse_js_integer(value: f64, field: &str) -> Result<isize, JsError> {
    if !value.is_finite() {
        return Err(JsError::new(&format!(
            "{field} must be a finite integer, got {value}"
        )));
    }
    if value.fract() != 0.0 {
        return Err(JsError::new(&format!(
            "{field} must be an integer, got {value}"
        )));
    }
    if value.abs() > 9_007_199_254_740_991.0 {
        return Err(JsError::new(&format!(
            "{field} must be a safe integer, got {value}"
        )));
    }
    if value < i32::MIN as f64 || value > i32::MAX as f64 {
        return Err(JsError::new(&format!(
            "{field} is outside the cross-backend integer range: {value}"
        )));
    }
    Ok(value as isize)
}

fn parse_js_nonnegative_usize(value: f64, field: &str) -> Result<usize, JsError> {
    let parsed = parse_js_integer(value, field)?;
    usize::try_from(parsed)
        .map_err(|_| JsError::new(&format!("{field} must be non-negative, got {value}")))
}

fn parse_optional_nonnegative_usize(
    value: Option<f64>,
    field: &str,
) -> Result<Option<usize>, JsError> {
    value
        .map(|value| parse_js_nonnegative_usize(value, field))
        .transpose()
}

fn parse_js_nonnegative_indices(values: Vec<f64>, field: &str) -> Result<Vec<usize>, JsError> {
    values
        .into_iter()
        .enumerate()
        .map(|(index, value)| parse_js_nonnegative_usize(value, &format!("{field}[{index}]")))
        .collect()
}

fn parse_js_shape(shape: Vec<f64>, context: &str) -> Result<Vec<usize>, JsError> {
    shape
        .into_iter()
        .enumerate()
        .map(|(index, value)| {
            let field = format!("{context}[{index}]");
            let dimension = parse_js_nonnegative_usize(value, &field)?;
            if dimension > MAX_CROSS_BACKEND_DIMENSION {
                return Err(JsError::new(&format!(
                    "{field} exceeds the cross-backend dimension limit of {}",
                    MAX_CROSS_BACKEND_DIMENSION
                )));
            }
            Ok(dimension)
        })
        .collect()
}

fn parse_js_reshape_shape(shape: Vec<f64>) -> Result<Vec<isize>, JsError> {
    shape
        .into_iter()
        .enumerate()
        .map(|(index, value)| {
            let parsed = parse_js_integer(value, &format!("shape[{index}]"))?;
            if parsed < -1 {
                return Err(JsError::new(&format!(
                    "shape[{index}] must be -1 or non-negative, got {value}"
                )));
            }
            if parsed > i32::MAX as isize {
                return Err(JsError::new(&format!(
                    "shape[{index}] exceeds the cross-backend dimension limit of {}",
                    i32::MAX
                )));
            }
            Ok(parsed)
        })
        .collect()
}

fn parse_axis_argument(axis: &JsValue, ndim: usize) -> Result<Vec<usize>, JsError> {
    if js_sys::Array::is_array(axis) {
        let arr = js_sys::Array::from(axis);
        let mut out = Vec::with_capacity(arr.length() as usize);
        for i in 0..arr.length() {
            let value = arr
                .get(i)
                .as_f64()
                .ok_or_else(|| JsError::new(&format!("axis[{i}] must be an integer")))?;
            let axis_isize = parse_js_integer(value, &format!("axis[{i}]"))?;
            out.push(normalize_axis(axis_isize, ndim)?);
        }
        return Ok(out);
    }

    let axis_num = axis
        .as_f64()
        .ok_or_else(|| JsError::new("axis must be an integer or an array of integers"))?;
    let axis_isize = parse_js_integer(axis_num, "axis")?;
    Ok(vec![normalize_axis(axis_isize, ndim)?])
}

// ---------------------------------------------------------------------------
// Serde-based IndexSpec deserialization for getItemSpecs
// ---------------------------------------------------------------------------

#[derive(serde::Deserialize)]
#[serde(tag = "type")]
enum JsIndexSpec {
    #[serde(rename = "index")]
    Index { value: isize },
    #[serde(rename = "slice")]
    Slice {
        start: Option<isize>,
        stop: Option<isize>,
        step: Option<isize>,
    },
    #[serde(rename = "ellipsis")]
    Ellipsis,
    #[serde(rename = "newaxis")]
    NewAxis,
}

fn js_specs_to_index_specs(js_specs: &[JsIndexSpec]) -> Result<Vec<IndexSpec>, JsError> {
    let mut result = Vec::with_capacity(js_specs.len());
    for spec in js_specs {
        match spec {
            JsIndexSpec::Index { value } => {
                result.push(IndexSpec::Index(*value));
            }
            JsIndexSpec::Slice { start, stop, step } => {
                let st = step.unwrap_or(1);
                if st == 0 {
                    return Err(JsError::new("slice step cannot be zero"));
                }
                result.push(IndexSpec::Slice(CoreSlice {
                    start: *start,
                    stop: *stop,
                    step: st,
                }));
            }
            JsIndexSpec::Ellipsis => {
                result.push(IndexSpec::Ellipsis);
            }
            JsIndexSpec::NewAxis => {
                result.push(IndexSpec::NewAxis);
            }
        }
    }
    Ok(result)
}

fn normalize_axis(axis: isize, ndim: usize) -> Result<usize, JsError> {
    let ndim_isize =
        isize::try_from(ndim).map_err(|_| JsError::new("array rank exceeds isize::MAX"))?;
    let normalized = if axis < 0 { axis + ndim_isize } else { axis };
    if normalized < 0 || normalized >= ndim_isize {
        return Err(JsError::new(&format!(
            "axis {axis} is out of bounds for array of dimension {ndim}"
        )));
    }
    Ok(normalized as usize)
}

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

// ---------------------------------------------------------------------------
// NdArray вЂ” wasm-bindgen wrapper around the core Rust NdArray
// ---------------------------------------------------------------------------

#[wasm_bindgen]
pub struct NdArray {
    inner: CoreNdArray,
}

#[wasm_bindgen]
impl NdArray {
    fn reduce_with_axis_argument(
        &self,
        op: ReduceOp,
        axis: JsValue,
        keepdims: Option<bool>,
    ) -> Result<NdArray, JsError> {
        let axes = parse_axis_argument(&axis, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(axes),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(op, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    // -- Properties --

    #[wasm_bindgen(getter)]
    pub fn shape(&self) -> js_sys::Array {
        self.inner
            .shape()
            .iter()
            .map(|&s| JsValue::from(s as u32))
            .collect()
    }

    #[wasm_bindgen(getter)]
    pub fn strides(&self) -> js_sys::Array {
        self.inner
            .strides_elements()
            .iter()
            .map(|&s| JsValue::from(s as i32))
            .collect()
    }

    #[wasm_bindgen(getter)]
    pub fn ndim(&self) -> u32 {
        self.inner.ndim() as u32
    }

    #[wasm_bindgen(getter)]
    pub fn size(&self) -> f64 {
        self.inner.size() as f64
    }

    #[wasm_bindgen(getter)]
    pub fn nbytes(&self) -> f64 {
        self.inner.nbytes() as f64
    }

    #[wasm_bindgen(getter, js_name = "itemSize")]
    pub fn item_size(&self) -> u32 {
        self.inner.dtype().itemsize() as u32
    }

    #[wasm_bindgen(getter)]
    pub fn dtype(&self) -> String {
        self.inner.dtype().str_code().to_string()
    }

    /// Fetch immutable array metadata in one Wasm boundary crossing.
    #[wasm_bindgen(js_name = "metadata")]
    pub fn metadata(&self) -> Result<JsValue, JsError> {
        let metadata = js_sys::Object::new();
        let set = |name: &str, value: JsValue| -> Result<(), JsError> {
            js_sys::Reflect::set(&metadata, &JsValue::from_str(name), &value)
                .map(|_| ())
                .map_err(|_| JsError::new("could not construct ndarray metadata"))
        };

        set("shape", self.shape().into())?;
        set("strides", self.strides().into())?;
        set("dtype", JsValue::from_str(&self.dtype()))?;
        set("ndim", JsValue::from(self.ndim()))?;
        set("size", JsValue::from(self.size()))?;
        set("nbytes", JsValue::from(self.nbytes()))?;
        set("itemSize", JsValue::from(self.item_size()))?;
        set("isView", JsValue::from(self.is_view()))?;
        set("isCContiguous", JsValue::from(self.is_c_contiguous()))?;
        set("isFContiguous", JsValue::from(self.is_f_contiguous()))?;
        Ok(metadata.into())
    }

    #[wasm_bindgen(getter, js_name = "isView")]
    pub fn is_view(&self) -> bool {
        self.inner.is_view()
    }

    #[wasm_bindgen(getter, js_name = "isCContiguous")]
    pub fn is_c_contiguous(&self) -> bool {
        self.inner.is_c_contiguous()
    }

    #[wasm_bindgen(getter, js_name = "isFContiguous")]
    pub fn is_f_contiguous(&self) -> bool {
        self.inner.is_f_contiguous()
    }

    #[wasm_bindgen(js_name = "bufferPtr")]
    pub fn buffer_ptr(&self) -> f64 {
        self.inner.storage_id() as f64
    }

    #[wasm_bindgen(js_name = "sharesMemory")]
    pub fn shares_memory(&self, other: &NdArray) -> bool {
        self.inner.shares_storage(&other.inner)
    }

    #[wasm_bindgen(js_name = "mayShareMemory")]
    pub fn may_share_memory(&self, other: &NdArray) -> bool {
        self.inner.may_share_memory(&other.inner)
    }

    #[wasm_bindgen(js_name = "shapeStr")]
    pub fn shape_str(&self) -> String {
        self.inner.shape_str()
    }

    // -- Core operations --

    #[wasm_bindgen(getter, js_name = "T")]
    pub fn transpose(&self) -> NdArray {
        NdArray {
            inner: self.inner.transpose(),
        }
    }

    /// Transpose with an explicit axis permutation. Returns a shared view.
    #[wasm_bindgen(js_name = "transposeAxes")]
    pub fn transpose_axes_js(&self, axes: Vec<f64>) -> Result<NdArray, JsError> {
        let parsed: Vec<isize> = axes
            .iter()
            .enumerate()
            .map(|(i, &value)| parse_js_integer(value, &format!("axes[{i}]")))
            .collect::<Result<Vec<_>, _>>()?;
        self.inner
            .transpose_axes(&parsed)
            .map(|inner| NdArray { inner })
            .map_err(to_js_err)
    }

    /// Swap two axes. Returns a shared view.
    #[wasm_bindgen(js_name = "swapAxes")]
    pub fn swap_axes_js(&self, axis1: f64, axis2: f64) -> Result<NdArray, JsError> {
        let axis1 = parse_js_integer(axis1, "axis1")?;
        let axis2 = parse_js_integer(axis2, "axis2")?;
        self.inner
            .swapaxes(axis1, axis2)
            .map(|inner| NdArray { inner })
            .map_err(to_js_err)
    }

    /// Move source axis/axes to destination positions. Returns a shared view.
    #[wasm_bindgen(js_name = "moveAxis")]
    pub fn move_axis_js(&self, source: JsValue, destination: JsValue) -> Result<NdArray, JsError> {
        let source = parse_axis_argument(&source, self.inner.ndim())?
            .into_iter()
            .map(|axis| {
                isize::try_from(axis)
                    .map_err(|_| JsError::new("source axis exceeds platform index size"))
            })
            .collect::<Result<Vec<_>, _>>()?;
        let destination = parse_axis_argument(&destination, self.inner.ndim())?
            .into_iter()
            .map(|axis| {
                isize::try_from(axis)
                    .map_err(|_| JsError::new("destination axis exceeds platform index size"))
            })
            .collect::<Result<Vec<_>, _>>()?;
        self.inner
            .moveaxis(&source, &destination)
            .map(|inner| NdArray { inner })
            .map_err(to_js_err)
    }

    /// Broadcast to a target shape as a shared, read-only view.
    #[wasm_bindgen(js_name = "broadcastTo")]
    pub fn broadcast_to_js(&self, shape: Vec<f64>) -> Result<NdArray, JsError> {
        let shape = parse_js_shape(shape, "broadcastTo shape")?;
        self.inner
            .broadcast_to(&shape)
            .map(|inner| NdArray { inner })
            .map_err(to_js_err)
    }

    #[wasm_bindgen]
    pub fn reshape(&self, shape: Vec<f64>) -> Result<NdArray, JsError> {
        let shape = parse_js_reshape_shape(shape)?;
        self.inner
            .reshape(&shape)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    // wasm-bindgen consumes wrappers in Vec<NdArray>. Only their handles
    // need to be disposable. Retain packing for layouts that cannot be
    // copied in runs, including strided stacks after axis insertion.
    #[wasm_bindgen(js_name = "joinInput")]
    pub fn join_input(&self, allow_rows: bool) -> Result<NdArray, JsError> {
        if self.inner.is_c_contiguous() || (allow_rows && concat::has_contiguous_rows(&self.inner))
        {
            Ok(NdArray {
                inner: self.inner.view(),
            })
        } else {
            self.copy()
        }
    }

    #[wasm_bindgen]
    pub fn copy(&self) -> Result<NdArray, JsError> {
        self.inner
            .try_copy()
            .map(|inner| NdArray { inner })
            .map_err(to_js_err)
    }

    #[wasm_bindgen]
    pub fn item(&self, indices: Vec<f64>) -> Result<f64, JsError> {
        let indices = parse_js_nonnegative_indices(indices, "indices")?;
        self.inner.item(&indices).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "toString")]
    pub fn to_string_js(&self) -> String {
        self.inner.format_array()
    }

    #[wasm_bindgen(js_name = "tolistFlat")]
    pub fn tolist_flat_js(&self) -> Result<js_sys::Array, JsError> {
        let flat = self.inner.tolist_flat().map_err(to_js_err)?;
        Ok(flat.iter().map(|&v| JsValue::from(v)).collect())
    }

    #[wasm_bindgen]
    pub fn clip(&self, a_min: Option<f64>, a_max: Option<f64>) -> Result<NdArray, JsError> {
        core_clip(&self.inner, a_min, a_max)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen]
    pub fn astype(&self, dtype: String) -> Result<NdArray, JsError> {
        let dt = DType::from_str_code(&dtype)
            .ok_or_else(|| JsError::new(&format!("data type '{dtype}' not understood")))?;
        self.inner
            .astype(dt)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "sliceAxis")]
    pub fn slice_axis(
        &self,
        axis: f64,
        start: Option<f64>,
        stop: Option<f64>,
        step: Option<f64>,
    ) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let start = start
            .map(|value| parse_js_integer(value, "start"))
            .transpose()?;
        let stop = stop
            .map(|value| parse_js_integer(value, "stop"))
            .transpose()?;
        let st = step
            .map(|value| parse_js_integer(value, "step"))
            .transpose()?
            .unwrap_or(1);
        self.inner
            .slice_axis(axis, start, stop, st)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "indexAxis")]
    pub fn index_axis(&self, axis: f64, index: f64) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let index = parse_js_integer(index, "index")?;
        self.inner
            .index_axis(axis, index)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "getItem")]
    pub fn get_item(&self, index_str: String) -> Result<NdArray, JsError> {
        self.inner
            .get_item_str(&index_str)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "getItemSpecs")]
    pub fn get_item_specs(&self, specs: JsValue) -> Result<NdArray, JsError> {
        let js_specs: Vec<JsIndexSpec> = serde_wasm_bindgen::from_value(specs)
            .map_err(|e| JsError::new(&format!("invalid spec objects: {e}")))?;
        let parsed = js_specs_to_index_specs(&js_specs)?;
        self.inner
            .get_item(&parsed)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "filterRows")]
    pub fn filter_rows(
        &self,
        mask: &NdArray,
        columns: Option<Vec<f64>>,
    ) -> Result<NdArray, JsError> {
        let columns = columns
            .map(|values| {
                values
                    .into_iter()
                    .enumerate()
                    .map(|(i, v)| parse_js_integer(v, &format!("columns[{i}]")))
                    .collect::<Result<Vec<_>, _>>()
            })
            .transpose()?;
        self.inner
            .filter_rows(&mask.inner, columns.as_deref())
            .map(|inner| NdArray { inner })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "booleanMask")]
    pub fn boolean_mask(&self, mask: &NdArray) -> Result<NdArray, JsError> {
        self.inner
            .boolean_mask(&mask.inner)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "stableArgsort")]
    pub fn stable_argsort(&self, axis: Option<f64>, descending: bool) -> Result<NdArray, JsError> {
        let axis = match axis {
            Some(ax) => Some(normalize_axis(
                parse_js_integer(ax, "axis")?,
                self.inner.ndim(),
            )?),
            None => None,
        };
        sort::stable_argsort(&self.inner, axis, descending)
            .map(|inner| NdArray { inner })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "gatherIndices")]
    pub fn gather_indices(
        &self,
        indices: &NdArray,
        axis: f64,
        along: bool,
    ) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        sort::gather_indices(&self.inner, &indices.inner, axis, along)
            .map(|inner| NdArray { inner })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "toI32TypedArray")]
    pub fn to_i32_typed_array(&self) -> Result<Vec<i32>, JsError> {
        sort::index_values(&self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen]
    pub fn take(&self, indices: Vec<f64>, axis: f64) -> Result<NdArray, JsError> {
        let idx: Vec<isize> = indices
            .iter()
            .enumerate()
            .map(|(i, &v)| parse_js_integer(v, &format!("indices[{i}]")))
            .collect::<Result<Vec<_>, _>>()?;
        let axis_isize = parse_js_integer(axis, "axis")?;
        let normalized_axis = normalize_axis(axis_isize, self.inner.ndim())?;
        self.inner
            .take(&idx, normalized_axis)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "setItemScalar")]
    pub fn set_item_scalar(&self, indices: Vec<f64>, value: f64) -> Result<(), JsError> {
        if indices.len() != self.inner.ndim() {
            return Err(JsError::new(&format!(
                "index has {} dimensions, array has {}",
                indices.len(),
                self.inner.ndim(),
            )));
        }
        let mut idx = Vec::with_capacity(indices.len());
        for (axis, &raw) in indices.iter().enumerate() {
            let parsed = parse_js_integer(raw, &format!("indices[{axis}]"))?;
            let norm = normalize_index(parsed, self.inner.shape()[axis]).map_err(|_| {
                JsError::new(&format!(
                    "index {parsed} is out of bounds for axis {axis} with size {}",
                    self.inner.shape()[axis]
                ))
            })?;
            idx.push(norm);
        }
        self.inner.set_item_scalar(&idx, value).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "setSliceScalar")]
    pub fn set_slice_scalar(&self, index_str: String, value: f64) -> Result<(), JsError> {
        let specs = ndarx_core::indexing::parse_index_str(&index_str).map_err(to_js_err)?;
        self.inner
            .set_item_from_scalar(&specs, value)
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "setSliceArray")]
    pub fn set_slice_array(&self, index_str: String, source: &NdArray) -> Result<(), JsError> {
        let specs = ndarx_core::indexing::parse_index_str(&index_str).map_err(to_js_err)?;
        self.inner
            .set_item_from_array(&specs, &source.inner)
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "setBooleanMaskScalar")]
    pub fn set_boolean_mask_scalar(&self, mask: &NdArray, value: f64) -> Result<(), JsError> {
        self.inner
            .set_boolean_mask_scalar(&mask.inner, value)
            .map_err(to_js_err)
    }

    #[wasm_bindgen]
    pub fn flatten(&self) -> Result<NdArray, JsError> {
        self.inner
            .try_flatten()
            .map(|inner| NdArray { inner })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "toF64Array")]
    pub fn to_f64_array(&self) -> Result<js_sys::Array, JsError> {
        let data = self.inner.to_f64_vec().map_err(to_js_err)?;
        Ok(data.iter().map(|&v| JsValue::from(v)).collect())
    }

    /// Fill a fresh host allocation. Keep the same snapshot boundary as
    /// toF64TypedArray when another handle can mutate the source.
    #[wasm_bindgen(js_name = toF64TypedArrayInto)]
    pub fn to_f64_typed_array_into(
        &mut self,
        output: &js_sys::Float64Array,
    ) -> Result<(), JsError> {
        if output.length() as usize != self.inner.size() {
            return Err(JsError::new("invalid Float64 destination length"));
        }
        if let Some(values) = self.inner.unique_f64_export_slice() {
            output.copy_from(values);
        } else {
            output.copy_from(&self.inner.to_f64_vec().map_err(to_js_err)?);
        }
        Ok(())
    }

    /// Gather a pair without exporting the entire table. Shared and
    /// strided views use the facade's general path.
    #[wasm_bindgen(js_name = "finiteColumnPair")]
    pub fn finite_column_pair(
        &mut self,
        x: usize,
        fallback_x: usize,
        y: usize,
        fallback_y: usize,
    ) -> Result<JsValue, JsError> {
        let [_, width] = *self.inner.shape() else {
            return Ok(JsValue::UNDEFINED);
        };
        if [x, fallback_x, y, fallback_y].iter().any(|&i| i >= width) {
            return Ok(JsValue::UNDEFINED);
        }
        let Some(data) = self.inner.unique_f64_export_slice() else {
            return Ok(JsValue::UNDEFINED);
        };

        // Count complete rows first so both JS buffers have their final size.
        // A fixed pair of tiles avoids allocating two more full columns in Wasm.
        let select = |row: &[f64]| {
            let a = if row[x].is_finite() {
                row[x]
            } else {
                row[fallback_x]
            };
            let b = if row[y].is_finite() {
                row[y]
            } else {
                row[fallback_y]
            };
            (a.is_finite() && b.is_finite()).then_some((a, b))
        };
        let kept = data.chunks_exact(width).filter_map(select).count() as u32;
        let left = js_sys::Float64Array::new_with_length(kept);
        let right = js_sys::Float64Array::new_with_length(kept);
        const TILE: usize = 128;
        let mut xs = [0.; TILE];
        let mut ys = [0.; TILE];
        let mut offset = 0;
        for batch in data.chunks(width.saturating_mul(TILE)) {
            let mut n = 0;
            for (a, b) in batch.chunks_exact(width).filter_map(select) {
                xs[n] = a;
                ys[n] = b;
                n += 1;
            }
            if n > 0 {
                let end = offset + n as u32;
                left.subarray(offset, end).copy_from(&xs[..n]);
                right.subarray(offset, end).copy_from(&ys[..n]);
                offset = end;
            }
        }
        let result = js_sys::Array::new();
        result.push(&left);
        result.push(&right);
        Ok(result.into())
    }

    /// Return an owned JS copy rather than a view into growable Wasm memory.
    #[wasm_bindgen(js_name = "toF64TypedArray")]
    pub fn to_f64_typed_array(&mut self) -> Result<js_sys::Float64Array, JsError> {
        if let Some(values) = self.inner.unique_f64_export_slice() {
            return Ok(js_sys::Float64Array::from(values));
        }
        let data = self.inner.to_f64_vec().map_err(to_js_err)?;
        Ok(js_sys::Float64Array::from(data.as_slice()))
    }

    #[wasm_bindgen(js_name = "toUint8ClampedArray")]
    pub fn to_uint8_clamped_array(&self) -> Result<js_sys::Uint8ClampedArray, JsError> {
        let mut bytes =
            ndarx_core::shape::try_zeroed_vec::<u8>(self.inner.size(), "toUint8ClampedArray")
                .map_err(to_js_err)?;
        self.inner
            .copy_u8_clamped_into(&mut bytes)
            .map_err(to_js_err)?;
        Ok(js_sys::Uint8ClampedArray::from(bytes.as_slice()))
    }

    /// Independent JS copy, not a view into growable Wasm memory.
    #[wasm_bindgen(js_name = "toF32TypedArray")]
    pub fn to_f32_typed_array(&mut self) -> Result<js_sys::Float32Array, JsError> {
        if self.inner.dtype() != DType::Float32 {
            return Err(JsError::new(
                "[NDARX_E_DTYPE] toF32TypedArray requires float32",
            ));
        }
        if let Some(values) = self.inner.unique_f32_export_slice() {
            return Ok(js_sys::Float32Array::from(values));
        }
        let data = self.inner.to_f32_vec().map_err(to_js_err)?;
        Ok(js_sys::Float32Array::from(data.as_slice()))
    }

    // -- Reduction methods --

    #[wasm_bindgen(js_name = "sumAll")]
    pub fn sum_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::Sum, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "sumAxis")]
    pub fn sum_axis(&self, axis: JsValue, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        self.reduce_with_axis_argument(ReduceOp::Sum, axis, keepdims)
    }

    #[wasm_bindgen(js_name = "meanAll")]
    pub fn mean_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::Mean, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "meanAxis")]
    pub fn mean_axis(&self, axis: JsValue, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        self.reduce_with_axis_argument(ReduceOp::Mean, axis, keepdims)
    }

    #[wasm_bindgen(js_name = "minAll")]
    pub fn min_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::Min, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "minAxis")]
    pub fn min_axis(&self, axis: JsValue, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        self.reduce_with_axis_argument(ReduceOp::Min, axis, keepdims)
    }

    #[wasm_bindgen(js_name = "maxAll")]
    pub fn max_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::Max, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "maxAxis")]
    pub fn max_axis(&self, axis: JsValue, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        self.reduce_with_axis_argument(ReduceOp::Max, axis, keepdims)
    }

    #[wasm_bindgen(js_name = "argminAll")]
    pub fn argmin_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::ArgMin, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "argminAxis")]
    pub fn argmin_axis(&self, axis: JsValue, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        self.reduce_with_axis_argument(ReduceOp::ArgMin, axis, keepdims)
    }

    #[wasm_bindgen(js_name = "argmaxAll")]
    pub fn argmax_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::ArgMax, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "argmaxAxis")]
    pub fn argmax_axis(&self, axis: JsValue, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        self.reduce_with_axis_argument(ReduceOp::ArgMax, axis, keepdims)
    }

    #[wasm_bindgen(js_name = "prodAll")]
    pub fn prod_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::Prod, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "prodAxis")]
    pub fn prod_axis(&self, axis: JsValue, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        self.reduce_with_axis_argument(ReduceOp::Prod, axis, keepdims)
    }

    // -- NaN-aware reductions --

    #[wasm_bindgen(js_name = "nansumAll")]
    pub fn nansum_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::NanSum, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "nansumAxis")]
    pub fn nansum_axis(&self, axis: JsValue, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        self.reduce_with_axis_argument(ReduceOp::NanSum, axis, keepdims)
    }

    #[wasm_bindgen(js_name = "nanmeanAll")]
    pub fn nanmean_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::NanMean, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "nanmeanAxis")]
    pub fn nanmean_axis(&self, axis: JsValue, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        self.reduce_with_axis_argument(ReduceOp::NanMean, axis, keepdims)
    }

    #[wasm_bindgen(js_name = "nanminAll")]
    pub fn nanmin_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::NanMin, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "nanminAxis")]
    pub fn nanmin_axis(&self, axis: JsValue, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        self.reduce_with_axis_argument(ReduceOp::NanMin, axis, keepdims)
    }

    #[wasm_bindgen(js_name = "nanmaxAll")]
    pub fn nanmax_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::NanMax, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "nanmaxAxis")]
    pub fn nanmax_axis(&self, axis: JsValue, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        self.reduce_with_axis_argument(ReduceOp::NanMax, axis, keepdims)
    }

    // -- Statistics methods (P2-C) --

    #[wasm_bindgen(js_name = "varAll")]
    pub fn var_all(&self, ddof: Option<f64>) -> Result<f64, JsError> {
        let ddof = parse_optional_nonnegative_usize(ddof, "ddof")?.unwrap_or(0);
        stats::var_all(&self.inner, ddof).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "varAxis")]
    pub fn var_axis(
        &self,
        axis: f64,
        ddof: Option<f64>,
        keepdims: Option<bool>,
    ) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let ddof = parse_optional_nonnegative_usize(ddof, "ddof")?.unwrap_or(0);
        stats::var_axis(&self.inner, axis, ddof, keepdims.unwrap_or(false))
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "sensorEnergy")]
    pub fn sensor_energy(&self, center: &[f64], weights: &[f64]) -> Result<Vec<f64>, JsError> {
        ndarx_core::reduce::sensor_energy(&self.inner, center, weights).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "sensorMeans")]
    pub fn sensor_means(&self, square: bool) -> Result<Vec<f64>, JsError> {
        ndarx_core::reduce::snapshot_means(&self.inner, square).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "sensorScores")]
    pub fn sensor_scores(&self, center: &[f64], weights: &[f64]) -> Result<Vec<f64>, JsError> {
        ndarx_core::blas::centered_product(&self.inner, center, weights).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "normAll")]
    pub fn norm_all(&self) -> Result<f64, JsError> {
        stats::magnitude_all(&self.inner, false).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "normAxis")]
    pub fn norm_axis(&self, axis: f64, keepdims: bool) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        stats::magnitude_axis(&self.inner, axis, keepdims, false)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "rmsAll")]
    pub fn rms_all(&self) -> Result<f64, JsError> {
        stats::magnitude_all(&self.inner, true).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "rmsAxis")]
    pub fn rms_axis(&self, axis: f64, keepdims: bool) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        stats::magnitude_axis(&self.inner, axis, keepdims, true)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "nanSpreadAll")]
    pub fn nan_spread_all(&self, ddof: f64, std: bool) -> Result<f64, JsError> {
        let ddof = parse_optional_nonnegative_usize(Some(ddof), "ddof")?.unwrap_or(0);
        stats::nan_spread_all(&self.inner, ddof, std).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "nanSpreadAxis")]
    pub fn nan_spread_axis(
        &self,
        axis: f64,
        ddof: f64,
        keepdims: bool,
        std: bool,
    ) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let ddof = parse_optional_nonnegative_usize(Some(ddof), "ddof")?.unwrap_or(0);
        stats::nan_spread_axis(&self.inner, axis, ddof, keepdims, std)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "stdAll")]
    pub fn std_all(&self, ddof: Option<f64>) -> Result<f64, JsError> {
        let ddof = parse_optional_nonnegative_usize(ddof, "ddof")?.unwrap_or(0);
        stats::std_all(&self.inner, ddof).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "stdAxis")]
    pub fn std_axis(
        &self,
        axis: f64,
        ddof: Option<f64>,
        keepdims: Option<bool>,
    ) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let ddof = parse_optional_nonnegative_usize(ddof, "ddof")?.unwrap_or(0);
        stats::std_axis(&self.inner, axis, ddof, keepdims.unwrap_or(false))
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen]
    pub fn diff(&self, axis: f64, n: f64) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        stats::diff(&self.inner, axis, parse_js_nonnegative_usize(n, "n")?)
            .map(|inner| NdArray { inner })
            .map_err(to_js_err)
    }

    #[wasm_bindgen]
    pub fn cumsum(&self, axis: Option<f64>) -> Result<NdArray, JsError> {
        let ax = match axis {
            Some(a) => Some(normalize_axis(
                parse_js_integer(a, "axis")?,
                self.inner.ndim(),
            )?),
            None => None,
        };
        stats::cumsum(&self.inner, ax)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "cumsumInto")]
    pub fn cumsum_into(&self, output: &NdArray, axis: Option<f64>) -> Result<bool, JsError> {
        let ax = match axis {
            Some(a) => Some(normalize_axis(
                parse_js_integer(a, "axis")?,
                self.inner.ndim(),
            )?),
            None => None,
        };
        stats::cumsum_into(&self.inner, &output.inner, ax).map_err(to_js_err)
    }

    #[wasm_bindgen]
    pub fn cumprod(&self, axis: Option<f64>) -> Result<NdArray, JsError> {
        let ax = match axis {
            Some(a) => Some(normalize_axis(
                parse_js_integer(a, "axis")?,
                self.inner.ndim(),
            )?),
            None => None,
        };
        stats::cumprod(&self.inner, ax)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "cumprodInto")]
    pub fn cumprod_into(&self, output: &NdArray, axis: Option<f64>) -> Result<bool, JsError> {
        let ax = match axis {
            Some(a) => Some(normalize_axis(
                parse_js_integer(a, "axis")?,
                self.inner.ndim(),
            )?),
            None => None,
        };
        stats::cumprod_into(&self.inner, &output.inner, ax).map_err(to_js_err)
    }

    // -- Binary ufuncs in-place --

    #[wasm_bindgen(js_name = "addInPlace")]
    pub fn add_in_place(&self, other: &NdArray) -> Result<(), JsError> {
        binary_ufunc_inplace(BinaryOp::Add, &self.inner, &other.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "subtractInPlace")]
    pub fn subtract_in_place(&self, other: &NdArray) -> Result<(), JsError> {
        binary_ufunc_inplace(BinaryOp::Subtract, &self.inner, &other.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "multiplyInPlace")]
    pub fn multiply_in_place(&self, other: &NdArray) -> Result<(), JsError> {
        binary_ufunc_inplace(BinaryOp::Multiply, &self.inner, &other.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "divideInPlace")]
    pub fn divide_in_place(&self, other: &NdArray) -> Result<(), JsError> {
        binary_ufunc_inplace(BinaryOp::Divide, &self.inner, &other.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "addScalarInPlace")]
    pub fn add_scalar_in_place(&self, scalar: f64) -> Result<(), JsError> {
        binary_ufunc_scalar_inplace(BinaryOp::Add, &self.inner, scalar).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "subtractScalarInPlace")]
    pub fn subtract_scalar_in_place(&self, scalar: f64) -> Result<(), JsError> {
        binary_ufunc_scalar_inplace(BinaryOp::Subtract, &self.inner, scalar).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "multiplyScalarInPlace")]
    pub fn multiply_scalar_in_place(&self, scalar: f64) -> Result<(), JsError> {
        binary_ufunc_scalar_inplace(BinaryOp::Multiply, &self.inner, scalar).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "divideScalarInPlace")]
    pub fn divide_scalar_in_place(&self, scalar: f64) -> Result<(), JsError> {
        binary_ufunc_scalar_inplace(BinaryOp::Divide, &self.inner, scalar).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "medianAll")]
    pub fn median_all(&self) -> Result<f64, JsError> {
        stats::median_all(&self.inner).map_err(to_js_err)
    }
}

// ---------------------------------------------------------------------------
// Array creation free functions
// ---------------------------------------------------------------------------

#[wasm_bindgen]
pub fn zeros(shape: Vec<f64>, dtype: Option<String>) -> Result<NdArray, JsError> {
    let dt = parse_dtype(dtype)?;
    let shape = parse_js_shape(shape, "zeros shape")?;
    CoreNdArray::try_zeros(&shape, dt)
        .map(|inner| NdArray { inner })
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn ones(shape: Vec<f64>, dtype: Option<String>) -> Result<NdArray, JsError> {
    let dt = parse_dtype(dtype)?;
    let shape = parse_js_shape(shape, "ones shape")?;
    let fill = one_bytes(dt);
    CoreNdArray::full_bytes(&shape, dt, &fill)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn empty(shape: Vec<f64>, dtype: Option<String>) -> Result<NdArray, JsError> {
    zeros(shape, dtype)
}

#[wasm_bindgen]
pub fn array(data: Vec<f64>, shape: Vec<f64>, dtype: Option<String>) -> Result<NdArray, JsError> {
    let dt = parse_dtype(dtype)?;
    let shape_usize = parse_js_shape(shape, "array shape")?;
    CoreNdArray::from_f64_vec(&data, &shape_usize, dt)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn arange(
    start_or_stop: f64,
    stop: Option<f64>,
    step: Option<f64>,
    dtype: Option<String>,
) -> Result<NdArray, JsError> {
    let dt = parse_dtype(dtype)?;
    let (actual_start, actual_stop) = match stop {
        Some(s) => (start_or_stop, s),
        None => (0.0, start_or_stop),
    };
    let actual_step = step.unwrap_or(1.0);
    CoreNdArray::arange(actual_start, actual_stop, actual_step, dt)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn linspace(
    start: f64,
    stop: f64,
    num: Option<f64>,
    dtype: Option<String>,
) -> Result<NdArray, JsError> {
    let dt = parse_dtype(dtype)?;
    let n = parse_optional_nonnegative_usize(num, "num")?.unwrap_or(50);
    CoreNdArray::linspace(start, stop, n, dt)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn full(shape: Vec<f64>, fill_value: f64, dtype: Option<String>) -> Result<NdArray, JsError> {
    let dt = parse_dtype(dtype)?;
    let shape_usize = parse_js_shape(shape, "full shape")?;
    CoreNdArray::full(&shape_usize, fill_value, dt)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "fromFloat64Array")]
pub fn from_float64_array(data: Vec<f64>, shape: Vec<f64>) -> Result<NdArray, JsError> {
    let shape_usize = parse_js_shape(shape, "fromFloat64Array shape")?;
    let expected_size = checked_shape_size(&shape_usize, "fromFloat64Array").map_err(to_js_err)?;

    if data.len() != expected_size {
        return Err(JsError::new(&format!(
            "data length ({}) does not match shape product ({})",
            data.len(),
            expected_size
        )));
    }

    CoreNdArray::try_from_f64_contiguous_output(data, shape_usize)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

// wasm-bindgen copies the snapshot into a private Vec. Each pass rounds
// independently and the allocation returns to the allocator on export.
#[wasm_bindgen(js_name = scalarVector)]
pub fn scalar_vector(
    mut data: Vec<f64>,
    ops: &str,
    scalars: Vec<f64>,
) -> Result<Vec<f64>, JsError> {
    checked_nbytes(&[data.len()], 8, "scalarVector").map_err(to_js_err)?;
    if ops.len() != scalars.len() || ops.len() > 8 {
        return Err(JsError::new("invalid scalar vector operations"));
    }
    // Centered affine transforms can share a traversal. Keep both shifts
    // on each side of the multiply separate (no reassociation or FMA).
    if let ("--*++", [x0, mx, slope, my, y0]) = (ops, scalars.as_slice()) {
        for x in &mut data {
            *x = (((*x - x0) - mx) * slope + my) + y0;
        }
        return Ok(data);
    }
    for (op, scalar) in ops.bytes().zip(scalars) {
        match op {
            b'+' => data.iter_mut().for_each(|x| *x += scalar),
            b'-' => data.iter_mut().for_each(|x| *x -= scalar),
            b'*' => data.iter_mut().for_each(|x| *x *= scalar),
            b'/' => data.iter_mut().for_each(|x| *x /= scalar),
            _ => return Err(JsError::new("invalid scalar vector operation")),
        }
    }
    Ok(data)
}

// Copy to a host-allocated destination without an intermediate JS slice.
#[wasm_bindgen(js_name = scalarVectorInto)]
pub fn scalar_vector_into(
    data: Vec<f64>,
    ops: &str,
    scalars: Vec<f64>,
    output: &js_sys::Float64Array,
) -> Result<(), JsError> {
    if output.length() as usize != data.len() {
        return Err(JsError::new("invalid scalar vector destination length"));
    }
    output.copy_from(&scalar_vector(data, ops, scalars)?);
    Ok(())
}

// Leave room for the small, longer-lived results of the first dense
// computation. Otherwise they can split a just-freed matrix allocation,
// forcing linear memory to grow by a second full matrix on the next call.
thread_local! {
    static DENSE_HEADROOM: std::cell::Cell<Vec<u8>> = const { std::cell::Cell::new(Vec::new()) };
}

#[wasm_bindgen(js_name = denseHeadroom)]
pub fn dense_headroom(reserve: bool) {
    let mut space = Vec::new();
    if reserve {
        // Best effort only. The reservation never holds input data.
        let _ = space.try_reserve_exact(1024 * 1024);
    }
    DENSE_HEADROOM.set(space);
}

// A private, single-owner import. Reads borrow it until either the facade
// requests its ordinary handle or a derived matrix needs a host snapshot.
#[wasm_bindgen]
pub struct DenseSource(Option<NdArray>);

#[wasm_bindgen(js_name = denseSource)]
pub fn dense_source(data: Vec<f64>, shape: Vec<f64>) -> Result<DenseSource, JsError> {
    from_float64_array(data, shape).map(|matrix| DenseSource(Some(matrix)))
}

fn dense_snapshot_values(source: &mut DenseSource) -> Result<&[f64], JsError> {
    source
        .0
        .as_mut()
        .ok_or_else(|| JsError::new("empty dense source"))?
        .inner
        .unique_f64_slice()
        .ok_or_else(|| JsError::new("expected an exclusive Float64 import"))
}

#[wasm_bindgen(js_name = denseSnapshot)]
pub fn dense_snapshot(source: &mut DenseSource) -> Result<js_sys::Float64Array, JsError> {
    let snapshot = js_sys::Float64Array::from(dense_snapshot_values(source)?);
    source.0 = None;
    Ok(snapshot)
}

// The adapter supplies a private destination. Keep the source usable if
// validation fails and drop its Wasm storage only after the copy succeeds.
#[wasm_bindgen(js_name = denseSnapshotInto)]
pub fn dense_snapshot_into(
    source: &mut DenseSource,
    output: &js_sys::Float64Array,
) -> Result<(), JsError> {
    let values = dense_snapshot_values(source)?;
    if output.length() as usize != values.len() {
        return Err(JsError::new("invalid dense snapshot length"));
    }
    output.copy_from(values);
    source.0 = None;
    Ok(())
}

#[wasm_bindgen(js_name = denseRead)]
pub fn dense_read(
    source: &mut DenseSource,
    operation: &str,
    ddof: u32,
    keepdims: bool,
) -> Result<NdArray, JsError> {
    if operation == "matrix" {
        return source
            .0
            .take()
            .ok_or_else(|| JsError::new("empty dense source"));
    }
    let matrix = source
        .0
        .as_ref()
        .ok_or_else(|| JsError::new("empty dense source"))?;
    dense_result(&matrix.inner, operation, ddof, keepdims)
}

/// wasm-bindgen gives this call its own allocation. Apply row operations
/// there, preserving both IEEE rounding steps, then transfer it into core.
/// A reduction or Gram product drops the large owner before returning.
#[wasm_bindgen(js_name = denseFloat64)]
pub fn dense_float64(
    mut data: Vec<f64>,
    width: u32,
    center: Vec<f64>,
    scale: Vec<f64>,
    operation: &str,
    ddof: u32,
    keepdims: bool,
) -> Result<NdArray, JsError> {
    // wasm-bindgen has already allocated the matrix argument. Return the
    // headroom to the allocator before constructing the smaller results.
    DENSE_HEADROOM.take();
    let width = width as usize;
    if width == 0
        || data.is_empty()
        || !data.len().is_multiple_of(width)
        || (!center.is_empty() && center.len() != width)
        || (!scale.is_empty() && scale.len() != width)
    {
        return Err(JsError::new("invalid dense Float64 matrix dimensions"));
    }
    let shape = vec![data.len() / width, width];
    checked_nbytes(&shape, 8, "denseFloat64").map_err(to_js_err)?;
    if !center.is_empty() || !scale.is_empty() {
        for row in data.chunks_exact_mut(width) {
            for (value, offset) in row.iter_mut().zip(&center) {
                *value -= offset;
            }
            for (value, divisor) in row.iter_mut().zip(&scale) {
                *value /= divisor;
            }
        }
    }
    let inner = CoreNdArray::try_from_f64_contiguous_output(data, shape).map_err(to_js_err)?;
    if operation == "matrix" {
        return Ok(NdArray { inner });
    }
    dense_result(&inner, operation, ddof, keepdims)
}

fn dense_result(
    inner: &CoreNdArray,
    operation: &str,
    ddof: u32,
    keepdims: bool,
) -> Result<NdArray, JsError> {
    let result = match operation {
        "transposeCopy" => inner.transpose().try_copy(),
        "gram" => blas::matmul(&inner.transpose(), inner),
        "mean" => ndarx_core::reduce::dense_matrix_mean(inner, keepdims),
        "std" => stats::std_axis(inner, 0, ddof as usize, keepdims),
        "variance" => stats::var_axis(inner, 0, ddof as usize, keepdims),
        _ => return Err(JsError::new("unsupported dense Float64 operation")),
    };
    result.map(|inner| NdArray { inner }).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "fromUint8Array")]
pub fn from_uint8_array(data: Vec<u8>, shape: Vec<f64>, single: bool) -> Result<NdArray, JsError> {
    let shape = parse_js_shape(shape, "fromUint8Array shape")?;
    let dtype = if single {
        DType::Float32
    } else {
        DType::Float64
    };
    CoreNdArray::from_u8_as_float(&data, shape, dtype)
        .map(|inner| NdArray { inner })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "fromFloat32Array")]
pub fn from_float32_array(data: Vec<f32>, shape: Vec<f64>) -> Result<NdArray, JsError> {
    let shape = parse_js_shape(shape, "fromFloat32Array shape")?;
    let size = checked_shape_size(&shape, "fromFloat32Array").map_err(to_js_err)?;
    if data.len() != size {
        return Err(JsError::new("data length does not match shape product"));
    }
    let bytes = checked_nbytes(&shape, 4, "fromFloat32Array").map_err(to_js_err)?;
    let mut buffer = ndarx_core::shape::try_vec_with_capacity::<u8>(bytes, "fromFloat32Array")
        .map_err(to_js_err)?;
    for value in data {
        buffer.extend_from_slice(&value.to_ne_bytes());
    }
    CoreNdArray::try_from_contiguous_output(buffer, shape, DType::Float32)
        .map(|inner| NdArray { inner })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "fromInt32Array")]
pub fn from_int32_array(data: Vec<i32>, shape: Vec<f64>) -> Result<NdArray, JsError> {
    let shape_usize = parse_js_shape(shape, "fromInt32Array shape")?;
    let expected_size = checked_shape_size(&shape_usize, "fromInt32Array").map_err(to_js_err)?;

    if data.len() != expected_size {
        return Err(JsError::new(&format!(
            "data length ({}) does not match shape product ({})",
            data.len(),
            expected_size
        )));
    }

    let buffer_bytes = checked_nbytes(&shape_usize, 4, "fromInt32Array").map_err(to_js_err)?;
    let mut buffer = Vec::new();
    buffer.try_reserve_exact(buffer_bytes).map_err(|error| {
        JsError::new(&format!(
            "fromInt32Array: could not reserve {buffer_bytes} bytes: {error}"
        ))
    })?;
    for &val in &data {
        buffer.extend_from_slice(&val.to_ne_bytes());
    }

    CoreNdArray::try_from_contiguous_output(buffer, shape_usize, DType::Int32)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

// ---------------------------------------------------------------------------
// Ufunc free functions
// ---------------------------------------------------------------------------

#[wasm_bindgen(js_name = "add")]
pub fn add_arrays(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    binary_ufunc(BinaryOp::Add, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "addScalar")]
pub fn add_scalar(a: &NdArray, scalar: f64) -> Result<NdArray, JsError> {
    binary_ufunc_scalar(BinaryOp::Add, &a.inner, scalar)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "addScalarLeft")]
pub fn add_scalar_left(scalar: f64, b: &NdArray) -> Result<NdArray, JsError> {
    binary_ufunc_scalar_left(BinaryOp::Add, scalar, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[cfg(feature = "benchmark-diagnostics")]
#[wasm_bindgen(js_name = "__ndarxNormalizeColumns")]
pub fn normalize_columns(
    matrix: &NdArray,
    means: &NdArray,
    scales: &NdArray,
) -> Result<NdArray, JsError> {
    ndarx_core::normalization::normalize_columns(&matrix.inner, &means.inner, &scales.inner)
        .map(|inner| NdArray { inner })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "subtract")]
pub fn subtract_arrays(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    binary_ufunc(BinaryOp::Subtract, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "subtractScalar")]
pub fn subtract_scalar(a: &NdArray, scalar: f64) -> Result<NdArray, JsError> {
    binary_ufunc_scalar(BinaryOp::Subtract, &a.inner, scalar)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "subtractScalarLeft")]
pub fn subtract_scalar_left(scalar: f64, b: &NdArray) -> Result<NdArray, JsError> {
    binary_ufunc_scalar_left(BinaryOp::Subtract, scalar, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "multiply")]
pub fn multiply_arrays(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    binary_ufunc(BinaryOp::Multiply, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "multiplyScalar")]
pub fn multiply_scalar(a: &NdArray, scalar: f64) -> Result<NdArray, JsError> {
    binary_ufunc_scalar(BinaryOp::Multiply, &a.inner, scalar)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "multiplyScalarLeft")]
pub fn multiply_scalar_left(scalar: f64, b: &NdArray) -> Result<NdArray, JsError> {
    binary_ufunc_scalar_left(BinaryOp::Multiply, scalar, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "divide")]
pub fn divide_arrays(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    binary_ufunc(BinaryOp::Divide, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

// -- Binary ufuncs with pre-allocated output --

#[wasm_bindgen(js_name = "addInto")]
pub fn add_into(a: &NdArray, b: &NdArray, out: &NdArray) -> Result<(), JsError> {
    binary_ufunc_into(BinaryOp::Add, &a.inner, &b.inner, &out.inner).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "subtractInto")]
pub fn subtract_into(a: &NdArray, b: &NdArray, out: &NdArray) -> Result<(), JsError> {
    binary_ufunc_into(BinaryOp::Subtract, &a.inner, &b.inner, &out.inner).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "multiplyInto")]
pub fn multiply_into(a: &NdArray, b: &NdArray, out: &NdArray) -> Result<(), JsError> {
    binary_ufunc_into(BinaryOp::Multiply, &a.inner, &b.inner, &out.inner).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "divideInto")]
pub fn divide_into(a: &NdArray, b: &NdArray, out: &NdArray) -> Result<(), JsError> {
    binary_ufunc_into(BinaryOp::Divide, &a.inner, &b.inner, &out.inner).map_err(to_js_err)
}

// -- Unary ufuncs with pre-allocated output --

#[wasm_bindgen(js_name = "negativeInto")]
pub fn negative_into(a: &NdArray, out: &NdArray) -> Result<(), JsError> {
    unary_ufunc_into(UnaryOp::Negative, &a.inner, &out.inner).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "absInto")]
pub fn abs_into(a: &NdArray, out: &NdArray) -> Result<(), JsError> {
    unary_ufunc_into(UnaryOp::Abs, &a.inner, &out.inner).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "sqrtInto")]
pub fn sqrt_into(a: &NdArray, out: &NdArray) -> Result<(), JsError> {
    unary_ufunc_into(UnaryOp::Sqrt, &a.inner, &out.inner).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "expInto")]
pub fn exp_into(a: &NdArray, out: &NdArray) -> Result<(), JsError> {
    unary_ufunc_into(UnaryOp::Exp, &a.inner, &out.inner).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "logInto")]
pub fn log_into(a: &NdArray, out: &NdArray) -> Result<(), JsError> {
    unary_ufunc_into(UnaryOp::Log, &a.inner, &out.inner).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "divideScalar")]
pub fn divide_scalar(a: &NdArray, scalar: f64) -> Result<NdArray, JsError> {
    binary_ufunc_scalar(BinaryOp::Divide, &a.inner, scalar)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "divideScalarLeft")]
pub fn divide_scalar_left(scalar: f64, b: &NdArray) -> Result<NdArray, JsError> {
    binary_ufunc_scalar_left(BinaryOp::Divide, scalar, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "power")]
pub fn power_arrays(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    binary_ufunc(BinaryOp::Power, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "powerScalar")]
pub fn power_scalar(a: &NdArray, scalar: f64) -> Result<NdArray, JsError> {
    binary_ufunc_scalar(BinaryOp::Power, &a.inner, scalar)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "powerScalarLeft")]
pub fn power_scalar_left(scalar: f64, b: &NdArray) -> Result<NdArray, JsError> {
    binary_ufunc_scalar_left(BinaryOp::Power, scalar, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

// -- Unary ufuncs --

#[wasm_bindgen]
pub fn negative(a: &NdArray) -> Result<NdArray, JsError> {
    unary_ufunc(UnaryOp::Negative, &a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "abs")]
pub fn abs_array(a: &NdArray) -> Result<NdArray, JsError> {
    unary_ufunc(UnaryOp::Abs, &a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn sqrt(a: &NdArray) -> Result<NdArray, JsError> {
    unary_ufunc(UnaryOp::Sqrt, &a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn exp(a: &NdArray) -> Result<NdArray, JsError> {
    unary_ufunc(UnaryOp::Exp, &a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn log(a: &NdArray) -> Result<NdArray, JsError> {
    unary_ufunc(UnaryOp::Log, &a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

// Share native unary dispatch, including dtype promotion and strided traversal.
macro_rules! unary_kernel {
    ($name:ident, $js:ident, $op:ident) => {
        #[wasm_bindgen(js_name = $js)]
        pub fn $name(a: &NdArray) -> Result<NdArray, JsError> {
            unary_ufunc(UnaryOp::$op, &a.inner)
                .map(|inner| NdArray { inner })
                .map_err(to_js_err)
        }
    };
}

unary_kernel!(kernel_log2, kernelLog2, Log2);
unary_kernel!(kernel_log10, kernelLog10, Log10);
unary_kernel!(kernel_log1p, kernelLog1p, Log1p);
unary_kernel!(kernel_expm1, kernelExpm1, Expm1);
unary_kernel!(kernel_sin, kernelSin, Sin);
unary_kernel!(kernel_cos, kernelCos, Cos);
unary_kernel!(kernel_tan, kernelTan, Tan);
unary_kernel!(kernel_floor, kernelFloor, Floor);
unary_kernel!(kernel_ceil, kernelCeil, Ceil);
unary_kernel!(kernel_trunc, kernelTrunc, Trunc);
unary_kernel!(kernel_round, kernelRound, Round);

// -- Comparison ufuncs --

#[wasm_bindgen]
pub fn equal(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    compare_ufunc(CompareOp::Equal, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "notEqual")]
pub fn not_equal(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    compare_ufunc(CompareOp::NotEqual, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn less(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    compare_ufunc(CompareOp::Less, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "lessEqual")]
pub fn less_equal(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    compare_ufunc(CompareOp::LessEqual, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn greater(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    compare_ufunc(CompareOp::Greater, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "greaterEqual")]
pub fn greater_equal(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    compare_ufunc(CompareOp::GreaterEqual, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

// ---------------------------------------------------------------------------
// Linear algebra
// ---------------------------------------------------------------------------

#[wasm_bindgen(js_name = "dot")]
pub fn dot_arrays(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    blas::dot(&a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn matmul(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    blas::matmul(&a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

// Keep the widened input local. Neither the source nor a clamped-only
// product needs a wasm-bindgen handle awaiting JS finalization.
#[wasm_bindgen(js_name = matmulUint8)]
pub fn matmul_uint8(data: Vec<u8>, rows: u32, weights: &NdArray) -> Result<NdArray, JsError> {
    if weights.inner.ndim() != 2 || weights.inner.dtype() != DType::Float64 {
        return Err(JsError::new("expected a Float64 weight matrix"));
    }
    let shape = vec![rows as usize, weights.inner.shape()[0]];
    let input = CoreNdArray::from_u8_as_float(&data, shape, DType::Float64).map_err(to_js_err)?;
    drop(data);
    blas::matmul(&input, &weights.inner)
        .map(|inner| NdArray { inner })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = matmulUint8Clamped)]
pub fn matmul_uint8_clamped(
    data: Vec<u8>,
    rows: u32,
    weights: &NdArray,
) -> Result<js_sys::Uint8ClampedArray, JsError> {
    matmul_uint8(data, rows, weights)?.to_uint8_clamped_array()
}

// ---------------------------------------------------------------------------
// Ternary where & clip
// ---------------------------------------------------------------------------

#[wasm_bindgen(js_name = "logicalAnd")]
pub fn logical_and(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    ndarx_core::ufunc::logical_mask(&a.inner, &b.inner, true)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "logicalOr")]
pub fn logical_or(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    ndarx_core::ufunc::logical_mask(&a.inner, &b.inner, false)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "logicalNot")]
pub fn logical_not(a: &NdArray) -> Result<NdArray, JsError> {
    ndarx_core::ufunc::unary_mask(&a.inner, true)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "channelSpread32")]
pub fn channel_spread_32(data: &[f32], width: f64) -> Result<Vec<f64>, JsError> {
    stats::channel_spread(data, parse_js_nonnegative_usize(width, "width")?).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "channelSpread64")]
pub fn channel_spread_64(data: &[f64], width: f64) -> Result<Vec<f64>, JsError> {
    stats::channel_spread(data, parse_js_nonnegative_usize(width, "width")?).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "isclose")]
pub fn isclose(
    a: &NdArray,
    b: &NdArray,
    rtol: f64,
    atol: f64,
    equal_nan: bool,
) -> Result<NdArray, JsError> {
    ndarx_core::ufunc::isclose(&a.inner, &b.inner, rtol, atol, equal_nan)
        .map(|inner| NdArray { inner })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "allclose")]
pub fn allclose(
    a: &NdArray,
    b: &NdArray,
    rtol: f64,
    atol: f64,
    equal_nan: bool,
) -> Result<bool, JsError> {
    ndarx_core::ufunc::allclose(&a.inner, &b.inner, rtol, atol, equal_nan).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "nanToNum")]
pub fn nan_to_num(a: &NdArray, nan: f64, pos: f64, neg: f64) -> Result<NdArray, JsError> {
    ndarx_core::ufunc::nan_to_num(&a.inner, nan, pos, neg)
        .map(|inner| NdArray { inner })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "infinityMask")]
pub fn infinity_mask(a: &NdArray, sign: i32) -> Result<NdArray, JsError> {
    ndarx_core::ufunc::infinity_mask(&a.inner, sign)
        .map(|inner| NdArray { inner })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "isfinite")]
pub fn isfinite(a: &NdArray) -> Result<NdArray, JsError> {
    ndarx_core::ufunc::unary_mask(&a.inner, false)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "where")]
pub fn where_arrays(condition: &NdArray, x: &NdArray, y: &NdArray) -> Result<NdArray, JsError> {
    core_where(&condition.inner, &x.inner, &y.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "clipArray")]
pub fn clip_array(a: &NdArray, a_min: Option<f64>, a_max: Option<f64>) -> Result<NdArray, JsError> {
    core_clip(&a.inner, a_min, a_max)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

// ---------------------------------------------------------------------------
// Sorting and searching (P2-B)
// ---------------------------------------------------------------------------

#[wasm_bindgen(js_name = "sort")]
pub fn sort_array(a: &NdArray, axis: Option<f64>) -> Result<NdArray, JsError> {
    let ax = match axis {
        Some(a) => Some(parse_js_integer(a, "axis")?),
        None => None,
    };
    sort::sort(&a.inner, ax)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "argsort")]
pub fn argsort_array(a: &NdArray, axis: Option<f64>) -> Result<NdArray, JsError> {
    let ax = match axis {
        Some(a) => Some(parse_js_integer(a, "axis")?),
        None => None,
    };
    sort::argsort(&a.inner, ax)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "searchsorted")]
pub fn searchsorted_array(
    a: &NdArray,
    v: &NdArray,
    side: Option<String>,
) -> Result<NdArray, JsError> {
    let side_str = side.as_deref().unwrap_or("left");
    sort::searchsorted(&a.inner, &v.inner, side_str)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

// ---------------------------------------------------------------------------
// Concatenation and stacking (P2-E)
// ---------------------------------------------------------------------------

#[wasm_bindgen(js_name = "concatenate")]
pub fn concatenate_arrays(arrays: Vec<NdArray>, axis: Option<f64>) -> Result<NdArray, JsError> {
    if arrays.is_empty() {
        return Err(JsError::new("need at least one array to concatenate"));
    }
    let axis_isize = parse_js_integer(axis.unwrap_or(0.0), "axis")?;
    let axis = normalize_axis(axis_isize, arrays[0].inner.ndim())?;
    let inner_refs: Vec<&CoreNdArray> = arrays.iter().map(|a| &a.inner).collect();
    concat::concatenate(&inner_refs, axis)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "stack")]
pub fn stack_arrays(arrays: Vec<NdArray>, axis: Option<f64>) -> Result<NdArray, JsError> {
    if arrays.is_empty() {
        return Err(JsError::new("need at least one array to stack"));
    }
    let axis_isize = parse_js_integer(axis.unwrap_or(0.0), "axis")?;
    let ndim = arrays[0].inner.ndim();
    let ndim_plus = ndim + 1;
    let normalized = if axis_isize < 0 {
        axis_isize + ndim_plus as isize
    } else {
        axis_isize
    };
    if normalized < 0 || normalized as usize > ndim {
        return Err(JsError::new(&format!(
            "axis {axis_isize} is out of bounds for array of dimension {ndim_plus}"
        )));
    }
    let axis = normalized as usize;
    let inner_refs: Vec<&CoreNdArray> = arrays.iter().map(|a| &a.inner).collect();
    concat::stack(&inner_refs, axis)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "vstack")]
pub fn vstack_arrays(arrays: Vec<NdArray>) -> Result<NdArray, JsError> {
    let inner_refs: Vec<&CoreNdArray> = arrays.iter().map(|a| &a.inner).collect();
    concat::vstack(&inner_refs)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "hstack")]
pub fn hstack_arrays(arrays: Vec<NdArray>) -> Result<NdArray, JsError> {
    let inner_refs: Vec<&CoreNdArray> = arrays.iter().map(|a| &a.inner).collect();
    concat::hstack(&inner_refs)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "split")]
pub fn split_array(
    a: &NdArray,
    indices: Vec<f64>,
    axis: Option<f64>,
) -> Result<Vec<NdArray>, JsError> {
    let axis_isize = parse_js_integer(axis.unwrap_or(0.0), "axis")?;
    let axis = normalize_axis(axis_isize, a.inner.ndim())?;
    let indices_usize = parse_js_nonnegative_indices(indices, "indices")?;
    concat::split(&a.inner, &indices_usize, axis)
        .map(|arrs| arrs.into_iter().map(|arr| NdArray { inner: arr }).collect())
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "splitEqual")]
pub fn split_equal_array(
    a: &NdArray,
    sections: f64,
    axis: Option<f64>,
) -> Result<Vec<NdArray>, JsError> {
    let axis_isize = parse_js_integer(axis.unwrap_or(0.0), "axis")?;
    let axis = normalize_axis(axis_isize, a.inner.ndim())?;
    let sections = parse_js_nonnegative_usize(sections, "sections")?;
    concat::split_equal(&a.inner, sections, axis)
        .map(|arrs| arrs.into_iter().map(|arr| NdArray { inner: arr }).collect())
        .map_err(to_js_err)
}

// ---------------------------------------------------------------------------
// Creation (P2-D): eye, diag, tril, triu
// ---------------------------------------------------------------------------

#[wasm_bindgen(js_name = "eye")]
pub fn eye_array(
    n: f64,
    m: Option<f64>,
    k: Option<f64>,
    dtype: Option<String>,
) -> Result<NdArray, JsError> {
    let dt = parse_dtype(dtype)?;
    let n = parse_js_nonnegative_usize(n, "n")?;
    let m = parse_optional_nonnegative_usize(m, "m")?;
    let k = k
        .map(|value| parse_js_integer(value, "k"))
        .transpose()?
        .unwrap_or(0);
    creation::eye(n, m, k, dt)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "diag")]
pub fn diag_array(a: &NdArray, k: Option<f64>) -> Result<NdArray, JsError> {
    let k = k
        .map(|value| parse_js_integer(value, "k"))
        .transpose()?
        .unwrap_or(0);
    creation::diag(&a.inner, k)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "tril")]
pub fn tril_array(a: &NdArray, k: Option<f64>) -> Result<NdArray, JsError> {
    let k = k
        .map(|value| parse_js_integer(value, "k"))
        .transpose()?
        .unwrap_or(0);
    creation::tril(&a.inner, k)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "triu")]
pub fn triu_array(a: &NdArray, k: Option<f64>) -> Result<NdArray, JsError> {
    let k = k
        .map(|value| parse_js_integer(value, "k"))
        .transpose()?
        .unwrap_or(0);
    creation::triu(&a.inner, k)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

// ---------------------------------------------------------------------------
// Linear algebra (P2-A)
// ---------------------------------------------------------------------------

#[wasm_bindgen(js_name = "linalgSolve")]
pub fn linalg_solve(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    linalg::solve(&a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "linalgInv")]
pub fn linalg_inv(a: &NdArray) -> Result<NdArray, JsError> {
    linalg::inv(&a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "linalgDet")]
pub fn linalg_det(a: &NdArray) -> Result<f64, JsError> {
    linalg::det(&a.inner).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "linalgNorm")]
pub fn linalg_norm(a: &NdArray, ord: Option<String>) -> Result<f64, JsError> {
    linalg::norm(&a.inner, ord.as_deref()).map_err(to_js_err)
}

#[wasm_bindgen(js_name = "linalgSvd")]
pub fn linalg_svd(a: &NdArray) -> Result<Vec<NdArray>, JsError> {
    let (u, s, vh) = linalg::svd(&a.inner).map_err(to_js_err)?;
    Ok(vec![
        NdArray { inner: u },
        NdArray { inner: s },
        NdArray { inner: vh },
    ])
}

#[wasm_bindgen(js_name = "linalgQr")]
pub fn linalg_qr(a: &NdArray) -> Result<Vec<NdArray>, JsError> {
    let (q, r) = linalg::qr(&a.inner).map_err(to_js_err)?;
    Ok(vec![NdArray { inner: q }, NdArray { inner: r }])
}

#[wasm_bindgen(js_name = "percentileVectorWithPolicy")]
pub fn percentile_vector(
    values: Vec<f64>,
    levels: Vec<f64>,
    keep: bool,
    list: bool,
    omit_nan: bool,
) -> Result<NdArray, JsError> {
    stats::percentile_vector_with_policy(values, &levels, keep, list, omit_nan)
        .map(|inner| NdArray { inner })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "linearPercentileWithPolicy")]
pub fn linear_percentile(
    a: &NdArray,
    levels: Vec<f64>,
    axis: i32,
    keep: bool,
    list: bool,
    omit_nan: bool,
) -> Result<NdArray, JsError> {
    stats::percentile_with_policy(
        &a.inner,
        &levels,
        (axis != -1).then_some(axis as usize),
        keep,
        list,
        omit_nan,
    )
    .map(|arr| NdArray { inner: arr })
    .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "quantileVectorWithPolicy")]
pub fn quantile_vector(
    values: Vec<f64>,
    levels: Vec<f64>,
    keep: bool,
    list: bool,
    omit_nan: bool,
) -> Result<NdArray, JsError> {
    stats::select_vector_with_policy::<true>(values, &levels, keep, list, omit_nan)
        .map(|inner| NdArray { inner })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "linearQuantileWithPolicy")]
pub fn linear_quantile(
    a: &NdArray,
    levels: Vec<f64>,
    axis: i32,
    keep: bool,
    list: bool,
    omit_nan: bool,
) -> Result<NdArray, JsError> {
    stats::select_with_policy::<true>(
        &a.inner,
        &levels,
        (axis != -1).then_some(axis as usize),
        keep,
        list,
        omit_nan,
    )
    .map(|arr| NdArray { inner: arr })
    .map_err(to_js_err)
}

// One SIMD lane per field. Limit temporary storage to a single tile,
// independent of frame size, and copy only accepted triples back to JS.
#[cfg(target_feature = "simd128")]
#[wasm_bindgen(js_name = "selectDenseXYZ")]
pub fn select_dense_xyz(
    input: &js_sys::Float32Array,
    aligned: &js_sys::Float32Array,
    selected: &js_sys::Float32Array,
    z_min: f32,
    z_max: f32,
    q_min: f32,
    q_max: f32,
) -> Result<u32, JsError> {
    use wide::{f32x4, CmpGe, CmpLe};
    const TILE: usize = 4096;
    let rows = aligned.length();
    if rows.checked_mul(4) != Some(input.length()) || rows.checked_mul(3) != Some(selected.length())
    {
        return Err(JsError::new("invalid XYZ buffers"));
    }
    let low = f32x4::new([-f32::MAX, -f32::MAX, z_min, q_min]);
    let high = f32x4::new([f32::MAX, f32::MAX, z_max, q_max]);
    let mut data = [0.0_f32; 4 * TILE];
    let mut plane = [0.0_f32; TILE];
    // A full SIMD store includes confidence. The next triple overwrites
    // that lane, and the spare final lane never reaches the caller.
    let mut xyz = [0.0_f32; 3 * TILE + 1];
    let mut used = 0;
    for start in (0..rows).step_by(TILE) {
        let end = rows.min(start + TILE as u32);
        let n = (end - start) as usize;
        let block = &mut data[..4 * n];
        input.subarray(4 * start, 4 * end).copy_to(block);
        let mut kept = 0;
        for (row, depth) in block.chunks_exact(4).zip(&mut plane) {
            let v = f32x4::new([row[0], row[1], row[2], row[3]]);
            if (v.cmp_ge(low) & v.cmp_le(high)).all() {
                *depth = row[2];
                xyz[kept..kept + 4].copy_from_slice(&v.to_array());
                kept += 3;
            } else {
                *depth = 0.0;
            }
        }
        aligned.subarray(start, end).copy_from(&plane[..n]);
        if kept > 0 {
            let next = used + kept as u32;
            selected.subarray(used, next).copy_from(&xyz[..kept]);
            used = next;
        }
    }
    Ok(used)
}

#[wasm_bindgen(js_name = "filterRealFrame")]
pub fn filter_real_frame(
    mut samples: Vec<f64>,
    gain: &NdArray,
    output: &js_sys::Float64Array,
) -> Result<(), JsError> {
    if output.length() as usize != samples.len() {
        return Err(JsError::new("invalid filter output length"));
    }
    ndarx_core::fft::filter_real_frame(&mut samples, &gain.inner).map_err(to_js_err)?;
    output.copy_from(&samples);
    Ok(())
}

#[wasm_bindgen(js_name = "inverseRealSpectrum")]
pub fn inverse_real_spectrum(
    real: &NdArray,
    imag: &NdArray,
    length: f64,
) -> Result<NdArray, JsError> {
    ndarx_core::fft::inverse_real_spectrum(&real.inner, &imag.inner, length)
        .map(|inner| NdArray { inner })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "realSpectrum")]
pub fn real_spectrum(real: &NdArray) -> Result<Vec<NdArray>, JsError> {
    let (r, i) = ndarx_core::fft::real_spectrum(&real.inner).map_err(to_js_err)?;
    Ok(vec![NdArray { inner: r }, NdArray { inner: i }])
}

#[wasm_bindgen(js_name = "fourierTransform")]
pub fn fourier_transform(
    real: &NdArray,
    imag: &NdArray,
    complex: bool,
    inverse: bool,
) -> Result<Vec<NdArray>, JsError> {
    let (r, i) = ndarx_core::fft::transform(&real.inner, complex.then_some(&imag.inner), inverse)
        .map_err(to_js_err)?;
    Ok(vec![NdArray { inner: r }, NdArray { inner: i }])
}

#[wasm_bindgen(js_name = "linalgCorrcoef")]
pub fn linalg_corrcoef(a: &NdArray) -> Result<NdArray, JsError> {
    linalg::corrcoef(&a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "linalgCov")]
pub fn linalg_cov(a: &NdArray) -> Result<NdArray, JsError> {
    linalg::cov(&a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "linalgCholesky")]
pub fn linalg_cholesky(a: &NdArray) -> Result<NdArray, JsError> {
    linalg::cholesky(&a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "linalgLstsqDiagnostics")]
pub fn linalg_lstsq_diagnostics(
    a: &NdArray,
    b: &NdArray,
    report: &mut [f64],
) -> Result<NdArray, JsError> {
    linalg::lstsq_diagnostics(&a.inner, &b.inner, report)
        .map(|inner| NdArray { inner })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "linalgLstsq")]
pub fn linalg_lstsq(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    linalg::lstsq(&a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "linalgMatrixRank")]
pub fn linalg_matrix_rank(a: &NdArray, tol: Option<f64>) -> Result<u32, JsError> {
    linalg::matrix_rank(&a.inner, tol)
        .map(|r| r as u32)
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "linalgPinv")]
pub fn linalg_pinv(a: &NdArray) -> Result<NdArray, JsError> {
    linalg::pinv(&a.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "linalgEigvalsComplex")]
pub fn linalg_eigvals_complex(a: &NdArray) -> Result<Vec<NdArray>, JsError> {
    let (values_real, values_imag) = linalg::eigvals_complex(&a.inner).map_err(to_js_err)?;
    Ok(vec![
        NdArray { inner: values_real },
        NdArray { inner: values_imag },
    ])
}
