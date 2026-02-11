#![deny(clippy::unwrap_used)]
#![warn(clippy::expect_used)]
#![warn(clippy::panic)]

use wasm_bindgen::prelude::*;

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
    binary_ufunc, binary_ufunc_scalar, clip as core_clip, compare_ufunc, unary_ufunc,
    where_ternary as core_where, BinaryOp, CompareOp, UnaryOp,
};
use ndarx_core::{DType, NdArray as CoreNdArray};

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

fn is_integer_like(val: f64) -> bool {
    val.is_finite() && val.fract() == 0.0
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
    if value < isize::MIN as f64 || value > isize::MAX as f64 {
        return Err(JsError::new(&format!(
            "{field} is out of range for platform index size: {value}"
        )));
    }
    Ok(value as isize)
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
    let ndim_isize = ndim as isize;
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
// NdArray — wasm-bindgen wrapper around the core Rust NdArray
// ---------------------------------------------------------------------------

#[wasm_bindgen]
pub struct NdArray {
    inner: CoreNdArray,
}

#[wasm_bindgen]
impl NdArray {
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

    #[wasm_bindgen(getter)]
    pub fn dtype(&self) -> String {
        self.inner.dtype().str_code().to_string()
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
        let ptr = std::sync::Arc::as_ptr(self.inner.buffer()) as usize;
        ptr as f64
    }

    #[wasm_bindgen(js_name = "sharesMemory")]
    pub fn shares_memory(&self, other: &NdArray) -> bool {
        std::sync::Arc::ptr_eq(self.inner.buffer(), other.inner.buffer())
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

    #[wasm_bindgen]
    pub fn reshape(&self, shape: Vec<i32>) -> Result<NdArray, JsError> {
        let shape: Vec<isize> = shape.iter().map(|&s| s as isize).collect();
        self.inner
            .reshape(&shape)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen]
    pub fn copy(&self) -> NdArray {
        NdArray {
            inner: self.inner.clone(),
        }
    }

    #[wasm_bindgen]
    pub fn item(&self, indices: Vec<u32>) -> Result<f64, JsError> {
        let indices: Vec<usize> = indices.iter().map(|&i| i as usize).collect();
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
        axis: u32,
        start: Option<i32>,
        stop: Option<i32>,
        step: Option<i32>,
    ) -> Result<NdArray, JsError> {
        let st = step.unwrap_or(1) as isize;
        self.inner
            .slice_axis(
                axis as usize,
                start.map(|s| s as isize),
                stop.map(|s| s as isize),
                st,
            )
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "indexAxis")]
    pub fn index_axis(&self, axis: u32, index: i32) -> Result<NdArray, JsError> {
        self.inner
            .index_axis(axis as usize, index as isize)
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

    #[wasm_bindgen(js_name = "booleanMask")]
    pub fn boolean_mask(&self, mask: &NdArray) -> Result<NdArray, JsError> {
        self.inner
            .boolean_mask(&mask.inner)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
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
    pub fn set_item_scalar(&mut self, indices: Vec<f64>, value: f64) -> Result<(), JsError> {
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
    pub fn set_slice_scalar(&mut self, index_str: String, value: f64) -> Result<(), JsError> {
        let specs = ndarx_core::indexing::parse_index_str(&index_str).map_err(to_js_err)?;
        self.inner
            .set_item_from_scalar(&specs, value)
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "setSliceArray")]
    pub fn set_slice_array(&mut self, index_str: String, source: &NdArray) -> Result<(), JsError> {
        let specs = ndarx_core::indexing::parse_index_str(&index_str).map_err(to_js_err)?;
        self.inner
            .set_item_from_array(&specs, &source.inner)
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "setBooleanMaskScalar")]
    pub fn set_boolean_mask_scalar(&mut self, mask: &NdArray, value: f64) -> Result<(), JsError> {
        self.inner
            .set_boolean_mask_scalar(&mask.inner, value)
            .map_err(to_js_err)
    }

    #[wasm_bindgen]
    pub fn flatten(&self) -> NdArray {
        NdArray {
            inner: self.inner.flatten(),
        }
    }

    #[wasm_bindgen(js_name = "toF64Array")]
    pub fn to_f64_array(&self) -> Result<js_sys::Array, JsError> {
        let data = self.inner.to_f64_vec().map_err(to_js_err)?;
        Ok(data.iter().map(|&v| JsValue::from(v)).collect())
    }

    // -- Reduction methods --

    #[wasm_bindgen(js_name = "sumAll")]
    pub fn sum_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::Sum, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "sumAxis")]
    pub fn sum_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::Sum, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "meanAll")]
    pub fn mean_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::Mean, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "meanAxis")]
    pub fn mean_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::Mean, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "minAll")]
    pub fn min_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::Min, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "minAxis")]
    pub fn min_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::Min, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "maxAll")]
    pub fn max_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::Max, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "maxAxis")]
    pub fn max_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::Max, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "argminAll")]
    pub fn argmin_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::ArgMin, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "argminAxis")]
    pub fn argmin_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::ArgMin, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "argmaxAll")]
    pub fn argmax_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::ArgMax, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "argmaxAxis")]
    pub fn argmax_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::ArgMax, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "prodAll")]
    pub fn prod_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::Prod, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "prodAxis")]
    pub fn prod_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::Prod, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    // -- NaN-aware reductions --

    #[wasm_bindgen(js_name = "nansumAll")]
    pub fn nansum_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::NanSum, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "nansumAxis")]
    pub fn nansum_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::NanSum, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "nanmeanAll")]
    pub fn nanmean_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::NanMean, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "nanmeanAxis")]
    pub fn nanmean_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::NanMean, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "nanminAll")]
    pub fn nanmin_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::NanMin, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "nanminAxis")]
    pub fn nanmin_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::NanMin, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "nanmaxAll")]
    pub fn nanmax_all(&self) -> Result<f64, JsError> {
        reduce_to_scalar(ReduceOp::NanMax, &self.inner).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "nanmaxAxis")]
    pub fn nanmax_axis(&self, axis: f64, keepdims: Option<bool>) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(vec![axis]),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(ReduceOp::NanMax, &self.inner, &opts)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    // -- Statistics methods (P2-C) --

    #[wasm_bindgen(js_name = "varAll")]
    pub fn var_all(&self, ddof: Option<u32>) -> Result<f64, JsError> {
        stats::var_all(&self.inner, ddof.unwrap_or(0) as usize).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "varAxis")]
    pub fn var_axis(
        &self,
        axis: f64,
        ddof: Option<u32>,
        keepdims: Option<bool>,
    ) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        stats::var_axis(&self.inner, axis, ddof.unwrap_or(0) as usize, keepdims.unwrap_or(false))
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "stdAll")]
    pub fn std_all(&self, ddof: Option<u32>) -> Result<f64, JsError> {
        stats::std_all(&self.inner, ddof.unwrap_or(0) as usize).map_err(to_js_err)
    }

    #[wasm_bindgen(js_name = "stdAxis")]
    pub fn std_axis(
        &self,
        axis: f64,
        ddof: Option<u32>,
        keepdims: Option<bool>,
    ) -> Result<NdArray, JsError> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        stats::std_axis(&self.inner, axis, ddof.unwrap_or(0) as usize, keepdims.unwrap_or(false))
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen]
    pub fn cumsum(&self, axis: Option<f64>) -> Result<NdArray, JsError> {
        let ax = match axis {
            Some(a) => Some(normalize_axis(parse_js_integer(a, "axis")?, self.inner.ndim())?),
            None => None,
        };
        stats::cumsum(&self.inner, ax)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
    }

    #[wasm_bindgen]
    pub fn cumprod(&self, axis: Option<f64>) -> Result<NdArray, JsError> {
        let ax = match axis {
            Some(a) => Some(normalize_axis(parse_js_integer(a, "axis")?, self.inner.ndim())?),
            None => None,
        };
        stats::cumprod(&self.inner, ax)
            .map(|arr| NdArray { inner: arr })
            .map_err(to_js_err)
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
pub fn zeros(shape: Vec<u32>, dtype: Option<String>) -> Result<NdArray, JsError> {
    let dt = parse_dtype(dtype)?;
    let shape: Vec<usize> = shape.iter().map(|&s| s as usize).collect();
    Ok(NdArray {
        inner: CoreNdArray::zeros(&shape, dt),
    })
}

#[wasm_bindgen]
pub fn ones(shape: Vec<u32>, dtype: Option<String>) -> Result<NdArray, JsError> {
    let dt = parse_dtype(dtype)?;
    let shape: Vec<usize> = shape.iter().map(|&s| s as usize).collect();
    let fill = one_bytes(dt);
    CoreNdArray::full_bytes(&shape, dt, &fill)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn empty(shape: Vec<u32>, dtype: Option<String>) -> Result<NdArray, JsError> {
    zeros(shape, dtype)
}

#[wasm_bindgen]
pub fn array(data: Vec<f64>, shape: Vec<u32>, dtype: Option<String>) -> Result<NdArray, JsError> {
    let dt = parse_dtype(dtype)?;
    let shape_usize: Vec<usize> = shape.iter().map(|&s| s as usize).collect();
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
    num: Option<u32>,
    dtype: Option<String>,
) -> Result<NdArray, JsError> {
    let dt = parse_dtype(dtype)?;
    let n = num.unwrap_or(50) as usize;
    CoreNdArray::linspace(start, stop, n, dt)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen]
pub fn full(shape: Vec<u32>, fill_value: f64, dtype: Option<String>) -> Result<NdArray, JsError> {
    let dt = parse_dtype(dtype)?;
    let shape_usize: Vec<usize> = shape.iter().map(|&s| s as usize).collect();
    CoreNdArray::full(&shape_usize, fill_value, dt)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "fromFloat64Array")]
pub fn from_float64_array(data: Vec<f64>, shape: Vec<u32>) -> Result<NdArray, JsError> {
    let shape_usize: Vec<usize> = shape.iter().map(|&s| s as usize).collect();
    let expected_size: usize = if shape_usize.is_empty() {
        1
    } else {
        shape_usize.iter().product()
    };

    if data.len() != expected_size {
        return Err(JsError::new(&format!(
            "data length ({}) does not match shape product ({})",
            data.len(),
            expected_size
        )));
    }

    let mut buffer = Vec::with_capacity(expected_size * 8);
    for &val in &data {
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
    .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "fromInt32Array")]
pub fn from_int32_array(data: Vec<i32>, shape: Vec<u32>) -> Result<NdArray, JsError> {
    let shape_usize: Vec<usize> = shape.iter().map(|&s| s as usize).collect();
    let expected_size: usize = if shape_usize.is_empty() {
        1
    } else {
        shape_usize.iter().product()
    };

    if data.len() != expected_size {
        return Err(JsError::new(&format!(
            "data length ({}) does not match shape product ({})",
            data.len(),
            expected_size
        )));
    }

    let mut buffer = Vec::with_capacity(expected_size * 4);
    for &val in &data {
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
    binary_ufunc_scalar(BinaryOp::Add, &a.inner, scalar, is_integer_like(scalar))
        .map(|arr| NdArray { inner: arr })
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
    binary_ufunc_scalar(
        BinaryOp::Subtract,
        &a.inner,
        scalar,
        is_integer_like(scalar),
    )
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
    binary_ufunc_scalar(
        BinaryOp::Multiply,
        &a.inner,
        scalar,
        is_integer_like(scalar),
    )
    .map(|arr| NdArray { inner: arr })
    .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "divide")]
pub fn divide_arrays(a: &NdArray, b: &NdArray) -> Result<NdArray, JsError> {
    binary_ufunc(BinaryOp::Divide, &a.inner, &b.inner)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "divideScalar")]
pub fn divide_scalar(a: &NdArray, scalar: f64) -> Result<NdArray, JsError> {
    binary_ufunc_scalar(BinaryOp::Divide, &a.inner, scalar, is_integer_like(scalar))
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
    binary_ufunc_scalar(BinaryOp::Power, &a.inner, scalar, is_integer_like(scalar))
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

// ---------------------------------------------------------------------------
// Ternary where & clip
// ---------------------------------------------------------------------------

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
pub fn searchsorted_array(a: &NdArray, v: &NdArray, side: Option<String>) -> Result<NdArray, JsError> {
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
pub fn split_array(a: &NdArray, indices: Vec<u32>, axis: Option<f64>) -> Result<Vec<NdArray>, JsError> {
    let axis_isize = parse_js_integer(axis.unwrap_or(0.0), "axis")?;
    let axis = normalize_axis(axis_isize, a.inner.ndim())?;
    let indices_usize: Vec<usize> = indices.iter().map(|&i| i as usize).collect();
    concat::split(&a.inner, &indices_usize, axis)
        .map(|arrs| arrs.into_iter().map(|arr| NdArray { inner: arr }).collect())
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "splitEqual")]
pub fn split_equal_array(a: &NdArray, sections: u32, axis: Option<f64>) -> Result<Vec<NdArray>, JsError> {
    let axis_isize = parse_js_integer(axis.unwrap_or(0.0), "axis")?;
    let axis = normalize_axis(axis_isize, a.inner.ndim())?;
    concat::split_equal(&a.inner, sections as usize, axis)
        .map(|arrs| arrs.into_iter().map(|arr| NdArray { inner: arr }).collect())
        .map_err(to_js_err)
}

// ---------------------------------------------------------------------------
// Creation (P2-D): eye, diag, tril, triu
// ---------------------------------------------------------------------------

#[wasm_bindgen(js_name = "eye")]
pub fn eye_array(n: u32, m: Option<u32>, k: Option<i32>, dtype: Option<String>) -> Result<NdArray, JsError> {
    let dt = parse_dtype(dtype)?;
    let m_usize = m.map(|v| v as usize);
    let k_val = k.unwrap_or(0) as isize;
    creation::eye(n as usize, m_usize, k_val, dt)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "diag")]
pub fn diag_array(a: &NdArray, k: Option<i32>) -> Result<NdArray, JsError> {
    creation::diag(&a.inner, k.unwrap_or(0) as isize)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "tril")]
pub fn tril_array(a: &NdArray, k: Option<i32>) -> Result<NdArray, JsError> {
    creation::tril(&a.inner, k.unwrap_or(0) as isize)
        .map(|arr| NdArray { inner: arr })
        .map_err(to_js_err)
}

#[wasm_bindgen(js_name = "triu")]
pub fn triu_array(a: &NdArray, k: Option<i32>) -> Result<NdArray, JsError> {
    creation::triu(&a.inner, k.unwrap_or(0) as isize)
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

#[wasm_bindgen(js_name = "linalgCholesky")]
pub fn linalg_cholesky(a: &NdArray) -> Result<NdArray, JsError> {
    linalg::cholesky(&a.inner)
        .map(|arr| NdArray { inner: arr })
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
