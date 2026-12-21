#![deny(clippy::unwrap_used)]
#![warn(clippy::expect_used)]
#![warn(clippy::panic)]

use napi::bindgen_prelude::*;
use napi::NapiRaw;
use napi_derive::napi;

use ndarx_core::blas;
use ndarx_core::concat;
use ndarx_core::creation;
use ndarx_core::error::format_shape;
use ndarx_core::fft as core_fft;
use ndarx_core::indexing::{normalize_index, IndexSpec, Slice as CoreSlice};
use ndarx_core::linalg;
use ndarx_core::pool;
use ndarx_core::reduce::{reduce, reduce_to_scalar, ReduceOp, ReduceOptions};
use ndarx_core::shape::{
    checked_byte_offset, checked_nbytes, checked_shape_size, MAX_CROSS_BACKEND_DIMENSION,
};
use ndarx_core::sort;
use ndarx_core::stats;
use ndarx_core::ufunc::{
    binary_ufunc, binary_ufunc_inplace, binary_ufunc_into, binary_ufunc_scalar,
    binary_ufunc_scalar_inplace, binary_ufunc_scalar_left, clip as core_clip, compare_ufunc,
    fma_f64_contiguous, unary_ufunc, unary_ufunc_into, where_ternary as core_where, BinaryOp,
    CompareOp, UnaryOp,
};
use ndarx_core::{DType, NdArray as CoreNdArray};

mod external_memory;
mod module_lifetime;
mod projection;
use external_memory::{ArrayOutput, MemoryCharge};

const BUILD_IDENTITY: Option<&str> = option_env!("NDARX_BUILD_IDENTITY");

fn clean_build_identity() -> Option<String> {
    BUILD_IDENTITY
        .filter(|identity| {
            identity.len() == 40 && identity.bytes().all(|byte| byte.is_ascii_hexdigit())
        })
        .map(|identity| identity.to_ascii_lowercase())
}

/// Internal provenance diagnostic consumed by the TypeScript loader.
///
/// It is intentionally not re-exported by the supported facade: an absent
/// value means that this binding was not built from a provably clean source.
#[napi(js_name = "__ndarxBuildIdentity")]
pub fn ndarx_build_identity() -> Option<String> {
    clean_build_identity()
}

/// Local-only placement probe. The release build does not compile this export.
#[cfg(feature = "benchmark-diagnostics")]
#[napi(object)]
pub struct BenchmarkDataPlacement {
    pub residue_4k: Vec<u32>,
    pub residue_2m: Vec<u32>,
    /// Decimal strings preserve exact 64-bit distances in JavaScript.
    pub distance_bytes: Vec<String>,
}

#[cfg(feature = "benchmark-diagnostics")]
#[napi(js_name = "__ndarxBenchmarkDataPlacement")]
pub fn benchmark_data_placement(
    left: &NdArray,
    right: &NdArray,
    output: &NdArray,
) -> Option<BenchmarkDataPlacement> {
    let placement =
        CoreNdArray::benchmark_data_placement(&left.inner, &right.inner, &output.inner)?;
    Some(BenchmarkDataPlacement {
        residue_4k: placement.residue_4k.map(|value| value as u32).to_vec(),
        residue_2m: placement.residue_2m.map(|value| value as u32).to_vec(),
        distance_bytes: placement
            .distance_bytes
            .map(|value| value.to_string())
            .to_vec(),
    })
}

#[cfg(feature = "benchmark-diagnostics")]
#[napi(js_name = "__ndarxNormalizeColumns", ts_return_type = "NdArray")]
pub fn normalize_columns(
    matrix: &NdArray,
    means: &NdArray,
    scales: &NdArray,
) -> Result<ArrayOutput> {
    ndarx_core::normalization::normalize_columns(&matrix.inner, &means.inner, &scales.inner)
        .map(|inner| ArrayOutput { inner })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Local-only owner counters. Absent from ordinary builds and the public facade.
#[cfg(feature = "benchmark-diagnostics")]
#[napi(js_name = "__ndarxNativeMemorySnapshot")]
pub fn native_memory_snapshot(env: Env) -> external_memory::MemorySnapshot {
    external_memory::native_memory_snapshot(env)
}

fn try_vec_with_capacity<T>(count: usize, context: &str) -> Result<Vec<T>> {
    let nbytes = checked_nbytes(&[count], std::mem::size_of::<T>(), context)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    let mut values = Vec::new();
    values.try_reserve_exact(count).map_err(|error| {
        Error::from_reason(format!(
            "{context}: could not reserve {nbytes} bytes: {error}"
        ))
    })?;
    Ok(values)
}

fn try_zeroed_f64_vec(count: usize, context: &str) -> Result<Vec<f64>> {
    let mut values = try_vec_with_capacity(count, context)?;
    values.resize(count, 0.0);
    Ok(values)
}

fn try_byte_buffer(shape: &[usize], itemsize: usize, context: &str) -> Result<Vec<u8>> {
    let nbytes =
        checked_nbytes(shape, itemsize, context).map_err(|e| Error::from_reason(e.to_string()))?;
    pool::try_take_buffer(nbytes).map_err(|error| {
        Error::from_reason(format!(
            "{context}: could not reserve {nbytes} bytes: {error}"
        ))
    })
}

// ---------------------------------------------------------------------------
// NdArray РІР‚вЂќ napi-rs wrapper around the core Rust NdArray
// ---------------------------------------------------------------------------

/// N-dimensional array exposed to JavaScript.
///
/// This is a thin wrapper that holds the native Rust NdArray and caches
/// frequently-accessed metadata (shape, strides, dtype) on the JS side
/// to avoid FFI round-trips for property access.
#[napi(custom_finalize)]
pub struct NdArray {
    inner: CoreNdArray,
    charge: Option<MemoryCharge>,
}

#[napi(object)]
pub struct NdArrayMetadata {
    pub shape: Vec<u32>,
    pub strides: Vec<i32>,
    pub dtype: String,
    pub ndim: u32,
    pub size: i64,
    pub nbytes: i64,
    #[napi(js_name = "itemSize")]
    pub item_size: u32,
    #[napi(js_name = "isView")]
    pub is_view: bool,
    #[napi(js_name = "isCContiguous")]
    pub is_c_contiguous: bool,
    #[napi(js_name = "isFContiguous")]
    pub is_f_contiguous: bool,
}

#[napi(object)]
pub struct LinalgBackendConfig {
    pub matmul: String,
    pub decomposition: String,
}

#[napi(js_name = "arenaEnter")]
pub fn arena_enter() {
    pool::arena_enter();
}

#[napi(js_name = "arenaExit")]
pub fn arena_exit() {
    pool::arena_exit();
}

#[napi]
impl NdArray {
    fn reduce_with_axis_argument(
        &self,
        op: ReduceOp,
        axis: Either<f64, Vec<f64>>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        let axes = parse_axis_argument(axis, self.inner.ndim())?;
        let opts = ReduceOptions {
            axis: Some(axes),
            keepdims: keepdims.unwrap_or(false),
            dtype: None,
        };
        reduce(op, &self.inner, &opts)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Shape of the array as a JS array of numbers.
    #[napi(getter)]
    pub fn shape(&self) -> Result<Vec<u32>> {
        self.inner
            .shape()
            .iter()
            .map(|&s| {
                u32::try_from(s).map_err(|_| {
                    Error::from_reason(format!(
                        "dimension size {s} exceeds u32::MAX РІР‚вЂќ array too large for JS"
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
                        "element stride {s} exceeds i32 range РІР‚вЂќ array too large for JS"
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

    /// Element size in bytes for this array's dtype.
    #[napi(getter, js_name = "itemSize")]
    pub fn item_size(&self) -> u32 {
        self.inner.dtype().itemsize() as u32
    }

    /// Dtype string (e.g., "float64", "int32").
    #[napi(getter)]
    pub fn dtype(&self) -> String {
        self.inner.dtype().str_code().to_string()
    }

    /// Batched metadata fetch to reduce repeated property getter FFI round-trips.
    #[napi(js_name = "metadata")]
    pub fn metadata(&self) -> Result<NdArrayMetadata> {
        Ok(NdArrayMetadata {
            shape: self.shape()?,
            strides: self.strides()?,
            dtype: self.dtype(),
            ndim: self.ndim(),
            size: self.size(),
            nbytes: self.nbytes(),
            item_size: self.item_size(),
            is_view: self.is_view(),
            is_c_contiguous: self.is_c_contiguous(),
            is_f_contiguous: self.is_f_contiguous(),
        })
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
        self.inner.storage_id() as i64
    }

    /// Check if two arrays share the same underlying buffer (memory).
    /// This is the recommended way to test the view/copy relationship.
    #[napi(js_name = "sharesMemory")]
    pub fn shares_memory(&self, other: &NdArray) -> bool {
        self.inner.shares_storage(&other.inner)
    }

    /// Conservative overlap probe similar to NumPy's `np.may_share_memory`.
    #[napi(js_name = "mayShareMemory")]
    pub fn may_share_memory(&self, other: &NdArray) -> bool {
        self.inner.may_share_memory(&other.inner)
    }

    /// Formatted shape string, e.g., "(3, 4)".
    #[napi]
    pub fn shape_str(&self) -> String {
        self.inner.shape_str()
    }

    /// Transpose the array (returns a view with reversed axes).
    #[napi(getter, js_name = "T", ts_return_type = "NdArray")]
    pub fn transpose(&self) -> ArrayOutput {
        ArrayOutput {
            inner: self.inner.transpose(),
        }
    }

    /// Transpose with an explicit axis permutation. Returns a view.
    #[napi(js_name = "transposeAxes", ts_return_type = "NdArray")]
    pub fn transpose_axes_js(&self, axes: Vec<f64>) -> Result<ArrayOutput> {
        let parsed: Vec<isize> = axes
            .iter()
            .enumerate()
            .map(|(i, &v)| parse_js_integer_indexed(v, "axes", i))
            .collect::<Result<Vec<_>>>()?;
        self.inner
            .transpose_axes(&parsed)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Swap two axes. Returns a view.
    #[napi(js_name = "swapAxes", ts_return_type = "NdArray")]
    pub fn swap_axes_js(&self, axis1: f64, axis2: f64) -> Result<ArrayOutput> {
        let a1 = parse_js_integer(axis1, "axis1")?;
        let a2 = parse_js_integer(axis2, "axis2")?;
        self.inner
            .swapaxes(a1, a2)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Move source axis/axes to destination positions. Returns a view.
    #[napi(js_name = "moveAxis", ts_return_type = "NdArray")]
    pub fn move_axis_js(
        &self,
        source: Either<f64, Vec<f64>>,
        destination: Either<f64, Vec<f64>>,
    ) -> Result<ArrayOutput> {
        let src = parse_axis_argument(source, self.inner.ndim())?;
        let dst = parse_axis_argument(destination, self.inner.ndim())?;
        let src_isize: Vec<isize> = src
            .into_iter()
            .map(|v| {
                isize::try_from(v).map_err(|_| {
                    Error::from_reason("axis value exceeds platform index size".to_string())
                })
            })
            .collect::<Result<Vec<_>>>()?;
        let dst_isize: Vec<isize> = dst
            .into_iter()
            .map(|v| {
                isize::try_from(v).map_err(|_| {
                    Error::from_reason("axis value exceeds platform index size".to_string())
                })
            })
            .collect::<Result<Vec<_>>>()?;
        self.inner
            .moveaxis(&src_isize, &dst_isize)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Broadcast to target shape as a read-only view.
    #[napi(js_name = "broadcastTo", ts_return_type = "NdArray")]
    pub fn broadcast_to_js(&self, shape: Vec<f64>) -> Result<ArrayOutput> {
        let shape = parse_js_shape(shape, "broadcastTo shape")?;
        self.inner
            .broadcast_to(&shape)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Reshape the array. Returns a view if data is contiguous.
    /// Supports `-1` for exactly one dimension to auto-infer its size.
    #[napi(ts_return_type = "NdArray")]
    pub fn reshape(&self, shape: Vec<f64>) -> Result<ArrayOutput> {
        let shape = parse_js_reshape_shape(shape)?;
        self.inner
            .reshape(&shape)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Create a deep copy of this array.
    #[napi(ts_return_type = "NdArray")]
    pub fn copy(&self) -> Result<ArrayOutput> {
        self.inner
            .try_copy_on_write()
            .map(|inner| ArrayOutput { inner })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Read a single element by multi-dimensional index, returned as f64.
    /// For 0-d arrays, pass an empty array.
    /// For complex types, returns the real part.
    #[napi]
    pub fn item(&self, indices: Vec<f64>) -> Result<f64> {
        let indices = parse_js_nonnegative_indices(indices, "indices")?;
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
    #[napi(ts_return_type = "NdArray")]
    pub fn clip(&self, a_min: Option<f64>, a_max: Option<f64>) -> Result<ArrayOutput> {
        core_clip(&self.inner, a_min, a_max)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Cast the array to a new dtype. Returns a new owned copy.
    #[napi(ts_return_type = "NdArray")]
    pub fn astype(&self, dtype: String) -> Result<ArrayOutput> {
        let dt = DType::from_str_code(&dtype)
            .ok_or_else(|| Error::from_reason(format!("data type '{dtype}' not understood")))?;
        self.inner
            .astype(dt)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Slice along a single axis, returning a view.
    #[napi(js_name = "sliceAxis", ts_return_type = "NdArray")]
    pub fn slice_axis(
        &self,
        axis: f64,
        start: Option<f64>,
        stop: Option<f64>,
        step: Option<f64>,
    ) -> Result<ArrayOutput> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let start = parse_optional_js_integer(start, "start")?;
        let stop = parse_optional_js_integer(stop, "stop")?;
        let st = parse_optional_js_integer(step, "step")?.unwrap_or(1);
        self.inner
            .slice_axis(axis, start, stop, st)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Integer index along a single axis, reducing that dimension.
    #[napi(js_name = "indexAxis", ts_return_type = "NdArray")]
    pub fn index_axis(&self, axis: f64, index: f64) -> Result<ArrayOutput> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        let index = parse_js_integer(index, "index")?;
        self.inner
            .index_axis(axis, index)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Multi-dimensional basic indexing from a string like "1:3, :, 0".
    ///
    /// Supports: integer indices, slices (start:stop:step), ellipsis ("..."),
    /// newaxis ("newaxis"/"None").
    /// Returns a view РІР‚вЂќ no data is copied.
    #[napi(js_name = "getItem", ts_return_type = "NdArray")]
    pub fn get_item(&self, index_str: String) -> Result<ArrayOutput> {
        self.inner
            .get_item_str(&index_str)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Multi-dimensional basic indexing from structured specs.
    ///
    /// Accepts an array of spec objects:
    /// - { type: "index", value: number }
    /// - { type: "slice", start?: number, stop?: number, step?: number }
    /// - { type: "ellipsis" }
    /// - { type: "newaxis" }
    #[napi(js_name = "getItemSpecs", ts_return_type = "NdArray")]
    pub fn get_item_specs(&self, env: Env, specs: Vec<Object>) -> Result<ArrayOutput> {
        let _ = env;
        let parsed = parse_js_spec_objects(&specs)?;
        self.inner
            .get_item(&parsed)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    #[napi(js_name = "filterRows", ts_return_type = "NdArray")]
    pub fn filter_rows(&self, mask: &NdArray, columns: Option<Vec<f64>>) -> Result<ArrayOutput> {
        let columns = columns
            .map(|values| {
                values
                    .into_iter()
                    .enumerate()
                    .map(|(i, v)| parse_js_integer_indexed(v, "columns", i))
                    .collect::<Result<Vec<_>>>()
            })
            .transpose()?;
        self.inner
            .filter_rows(&mask.inner, columns.as_deref())
            .map(|inner| ArrayOutput { inner })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Boolean mask indexing РІР‚вЂќ select elements where mask is True.
    ///
    /// Returns a 1-D copy of the selected elements.
    /// The mask must be Bool dtype and its shape must match the array's shape.
    #[napi(js_name = "booleanMask", ts_return_type = "NdArray")]
    pub fn boolean_mask(&self, mask: &NdArray) -> Result<ArrayOutput> {
        self.inner
            .boolean_mask(&mask.inner)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    #[napi(js_name = "stableArgsort", ts_return_type = "NdArray")]
    pub fn stable_argsort(&self, axis: Option<f64>, descending: bool) -> Result<ArrayOutput> {
        let axis = match axis {
            Some(ax) => Some(normalize_axis(
                parse_js_integer(ax, "axis")?,
                self.inner.ndim(),
            )?),
            None => None,
        };
        sort::stable_argsort(&self.inner, axis, descending)
            .map(|inner| ArrayOutput { inner })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    #[napi(js_name = "gatherIndices", ts_return_type = "NdArray")]
    pub fn gather_indices(&self, indices: &NdArray, axis: f64, along: bool) -> Result<ArrayOutput> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        sort::gather_indices(&self.inner, &indices.inner, axis, along)
            .map(|inner| ArrayOutput { inner })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    #[napi(js_name = "toI32TypedArray")]
    pub fn to_i32_typed_array(&self, env: Env) -> Result<Int32Array> {
        let bytes = checked_nbytes(self.inner.shape(), 4, "index readback")
            .map_err(|e| Error::from_reason(e.to_string()))?;
        let mut buffer = env.create_arraybuffer(bytes)?;
        sort::copy_index_bytes(&self.inner, buffer.as_mut())
            .map_err(|e| Error::from_reason(e.to_string()))?;
        let typed = buffer
            .value
            .into_typedarray(TypedArrayType::Int32, self.inner.size(), 0)?;
        // SAFETY: the JS-owned Int32Array above remains rooted in this handle scope.
        unsafe { Int32Array::from_napi_value(env.raw(), typed.raw()) }
    }

    #[napi(js_name = "readRowsF64", ts_return_type = "Float64Array")]
    pub fn read_rows_f64(&self, env: Env, indices: &NdArray) -> Result<napi::JsTypedArray> {
        if self.inner.ndim() != 2 || indices.inner.ndim() != 1 {
            return Err(Error::from_reason("expected a matrix and index vector"));
        }
        let bytes = checked_nbytes(
            &[indices.inner.size(), self.inner.shape()[1]],
            8,
            "readRows",
        )
        .map_err(|e| Error::from_reason(e.to_string()))?;
        let mut buffer = env.create_arraybuffer(bytes)?;
        sort::read_rows_f64(&self.inner, &indices.inner, buffer.as_mut())
            .map_err(|e| Error::from_reason(e.to_string()))?;
        buffer
            .value
            .into_typedarray(TypedArrayType::Float64, bytes / 8, 0)
    }

    /// Take elements along an axis using an array of integer indices (fancy indexing).
    ///
    /// Returns a new owned array.
    #[napi(js_name = "take", ts_return_type = "NdArray")]
    pub fn take(&self, indices: Vec<f64>, axis: f64) -> Result<ArrayOutput> {
        let idx: Vec<isize> = indices
            .iter()
            .enumerate()
            .map(|(i, &v)| parse_js_integer_indexed(v, "indices", i))
            .collect::<Result<Vec<_>>>()?;
        let axis_isize = parse_js_integer(axis, "axis")?;
        let normalized_axis = normalize_axis(axis_isize, self.inner.ndim())?;
        self.inner
            .take(&idx, normalized_axis)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// 2-D paired fancy indexing gather in one native call.
    ///
    /// Equivalent to NumPy-style `a[[rows], [cols]]` for 2-D arrays.
    #[napi(js_name = "getItemPaired2d", ts_return_type = "NdArray")]
    pub fn get_item_paired_2d(&self, rows: Vec<f64>, cols: Vec<f64>) -> Result<ArrayOutput> {
        if rows.len() != cols.len() {
            return Err(Error::from_reason(format!(
                "paired fancy indices must have the same length, got {} and {}",
                rows.len(),
                cols.len()
            )));
        }
        let shape = self.inner.shape().to_vec();
        if shape.len() != 2 {
            return Err(Error::from_reason(format!(
                "paired fancy indexing requires a 2-D array, got {}-D",
                shape.len()
            )));
        }

        let indices = paired_indices(&rows, &cols, &shape)?;
        let buf = self
            .inner
            .try_snapshot_buffer()
            .map_err(|e| Error::from_reason(e.to_string()))?;
        let strides = self.inner.strides_bytes();
        let base_offset = self.inner.offset();
        let itemsize = self.inner.dtype().itemsize();
        let stride0 = strides[0];
        let stride1 = strides[1];

        // Bulk gather: direct byte-buffer access, no per-element item() overhead
        let out_shape = vec![rows.len()];
        let mut out_buf = try_byte_buffer(&out_shape, itemsize, "paired fancy indexing")?;
        let buf_bytes: &[u8] = &buf;
        for pair in indices {
            let byte_off = checked_byte_offset(
                &[stride0, stride1],
                base_offset,
                &pair,
                "paired fancy indexing",
            )
            .map_err(|e| Error::from_reason(e.to_string()))?;
            let byte_end = byte_off.checked_add(itemsize).ok_or_else(|| {
                Error::from_reason("paired fancy indexing: element byte range overflow".to_string())
            })?;
            out_buf.extend_from_slice(&buf_bytes[byte_off..byte_end]);
        }

        let out = CoreNdArray::try_from_contiguous_output(out_buf, out_shape, self.inner.dtype())
            .map_err(|e| Error::from_reason(e.to_string()))?;
        Ok(ArrayOutput { inner: out })
    }

    /// 2-D paired fancy assignment in one native call.
    #[napi(js_name = "setItemPaired2d")]
    pub fn set_item_paired_2d(
        &self,
        env: Env,
        rows: Vec<f64>,
        cols: Vec<f64>,
        values: Vec<f64>,
    ) -> Result<()> {
        if rows.len() != cols.len() {
            return Err(Error::from_reason(format!(
                "paired fancy indices must have the same length, got {} and {}",
                rows.len(),
                cols.len()
            )));
        }
        if values.len() != rows.len() {
            return Err(Error::from_reason(format!(
                "value length {} does not match target length {}",
                values.len(),
                rows.len()
            )));
        }
        let shape = self.inner.shape();
        if shape.len() != 2 {
            return Err(Error::from_reason(format!(
                "paired fancy assignment requires a 2-D array, got {}-D",
                shape.len()
            )));
        }

        let indices = paired_indices(&rows, &cols, shape)?;
        self.mutate(env, || {
            for (index, value) in indices.into_iter().zip(values) {
                self.inner
                    .set_item_scalar(&index, value)
                    .map_err(|e| Error::from_reason(e.to_string()))?;
            }
            Ok(())
        })
    }

    /// Set a single element by multi-dimensional index.
    #[napi(js_name = "setItemScalar")]
    pub fn set_item_scalar(&self, env: Env, indices: Vec<f64>, value: f64) -> Result<()> {
        self.mutate(env, || {
            if indices.len() != self.inner.ndim() {
                return Err(Error::from_reason(format!(
                    "index has {} dimensions, array has {}",
                    indices.len(),
                    self.inner.ndim(),
                )));
            }
            let mut idx = Vec::with_capacity(indices.len());
            for (axis, &raw) in indices.iter().enumerate() {
                let parsed = parse_js_integer_indexed(raw, "indices", axis)?;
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
        })
    }

    /// Assign a scalar value to a slice region (string-based indexing).
    #[napi(js_name = "setSliceScalar")]
    pub fn set_slice_scalar(&self, env: Env, index_str: String, value: f64) -> Result<()> {
        self.mutate(env, || {
            let specs = ndarx_core::indexing::parse_index_str(&index_str)
                .map_err(|e| Error::from_reason(e.to_string()))?;
            self.inner
                .set_item_from_scalar(&specs, value)
                .map_err(|e| Error::from_reason(e.to_string()))
        })
    }

    /// Assign values from a source array to a slice region (string-based indexing).
    #[napi(js_name = "setSliceArray")]
    pub fn set_slice_array(&self, env: Env, index_str: String, source: &NdArray) -> Result<()> {
        self.mutate(env, || {
            let specs = ndarx_core::indexing::parse_index_str(&index_str)
                .map_err(|e| Error::from_reason(e.to_string()))?;
            self.inner
                .set_item_from_array(&specs, &source.inner)
                .map_err(|e| Error::from_reason(e.to_string()))
        })
    }

    /// Set elements selected by a boolean mask to a scalar value.
    #[napi(js_name = "setBooleanMaskScalar")]
    pub fn set_boolean_mask_scalar(&self, env: Env, mask: &NdArray, value: f64) -> Result<()> {
        self.mutate(env, || {
            self.inner
                .set_boolean_mask_scalar(&mask.inner, value)
                .map_err(|e| Error::from_reason(e.to_string()))
        })
    }

    /// Flatten the array into a 1-D C-contiguous copy.
    #[napi(ts_return_type = "NdArray")]
    pub fn flatten(&self) -> Result<ArrayOutput> {
        self.inner
            .try_flatten()
            .map(|inner| ArrayOutput { inner })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Return all elements as a Float64Array (decoded to f64).
    #[napi(js_name = "toF64Array")]
    pub fn to_f64_array(&self) -> Result<Vec<f64>> {
        self.inner
            .to_f64_vec()
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    // Internal scoped-import fast path. The loader validates the shape and
    // snapshots shared inputs. Only copy into an unaliased native owner.
    #[napi(js_name = "refillF64", strict)]
    pub fn refill_f64(&self, values: Float64Array) -> Result<bool> {
        if self.inner.is_view() || !self.can_refill() {
            return Ok(false);
        }
        self.inner
            .assign_contiguous_f64(values.as_ref())
            .map_err(|e| Error::from_reason(e.to_string()))?;
        Ok(true)
    }

    #[napi(js_name = "snapshotForAdd", ts_return_type = "NdArray | null")]
    pub fn snapshot_for_add(&self) -> Result<Option<ArrayOutput>> {
        if !self.can_snapshot_for_add() {
            return Ok(None);
        }
        self.inner
            .try_add_snapshot()
            .map(|snapshot| snapshot.map(|inner| ArrayOutput { inner }))
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    // Strict N-API validation excludes shared buffers. Keep the borrow inside
    // the synchronous kernel, with no JS callbacks or retained destination.
    #[napi(js_name = "copyF64Into", strict)]
    pub fn copy_f64_into(&self, output: napi::JsArrayBuffer, byte_offset: f64) -> Result<()> {
        let start = parse_js_nonnegative_usize(byte_offset, "byteOffset")?;
        let bytes = checked_nbytes(self.inner.shape(), 8, "copyF64Into")
            .map_err(|e| Error::from_reason(e.to_string()))?;
        if output.is_detached()? || !start.is_multiple_of(8) {
            return Err(Error::from_reason("Invalid Float64 destination"));
        }
        let end = start
            .checked_add(bytes)
            .ok_or_else(|| Error::from_reason("Float64 destination overflow"))?;
        let mut buffer = output.into_value()?;
        let destination = buffer
            .as_mut()
            .get_mut(start..end)
            .ok_or_else(|| Error::from_reason("Float64 destination out of bounds"))?;
        self.inner
            .copy_f64_into(destination)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    #[napi(js_name = "addIntoF64", strict)]
    pub fn add_into_f64(&self, other: &NdArray, output: napi::JsArrayBuffer) -> Result<()> {
        if output.is_detached()? {
            return Err(Error::from_reason("Detached addition output"));
        }
        let mut buf = output.into_value()?;
        ndarx_core::ufunc::add_f64_vector_into(&self.inner, &other.inner, buf.as_mut())
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    #[napi(js_name = "addToF64", ts_return_type = "Float64Array")]
    pub fn add_to_f64(&self, env: Env, other: &NdArray) -> Result<napi::JsTypedArray> {
        let bytes = checked_nbytes(self.inner.shape(), 8, "vector addition")
            .map_err(|e| Error::from_reason(e.to_string()))?;
        // Allocate before acquiring either read lock. No native storage escapes.
        let mut buffer = env.create_arraybuffer(bytes)?;
        ndarx_core::ufunc::add_f64_vector_into(&self.inner, &other.inner, buffer.as_mut())
            .map_err(|e| Error::from_reason(e.to_string()))?;
        buffer
            .value
            .into_typedarray(TypedArrayType::Float64, self.inner.size(), 0)
    }

    /// Return an independent, transferable JS-owned Float64Array without boxing
    /// every element as a JS number or exposing native array storage.
    #[napi(js_name = "toF64TypedArray")]
    pub fn to_f64_typed_array(&self, env: Env) -> Result<Float64Array> {
        let size = self.inner.size();
        let byte_len = checked_nbytes(
            &[size],
            std::mem::size_of::<f64>(),
            "toF64TypedArray output",
        )
        .map_err(|e| Error::from_reason(e.to_string()))?;
        let mut buffer = env.create_arraybuffer(byte_len)?;
        // JS allocation may trigger finalizers: allocate/root first, then hold
        // the core read guard only inside the destination fill call.
        self.inner
            .copy_f64_into(buffer.as_mut())
            .map_err(|e| Error::from_reason(e.to_string()))?;
        let typed = buffer
            .value
            .into_typedarray(TypedArrayType::Float64, size, 0)?;
        // The array was constructed above with the Float64 element type and
        // remains rooted in this N-API handle scope. Rewrap its JS-owned
        // buffer in the bindgen type so generated declarations stay precise.
        unsafe { Float64Array::from_napi_value(env.raw(), typed.raw()) }
    }

    #[napi(js_name = "toUint8ClampedArray", ts_return_type = "Uint8ClampedArray")]
    pub fn to_uint8_clamped_array(&self, env: Env) -> Result<napi::JsTypedArray> {
        let size = checked_nbytes(self.inner.shape(), 1, "toUint8ClampedArray")
            .map_err(|error| Error::from_reason(error.to_string()))?;
        let mut buffer = env.create_arraybuffer(size)?;
        self.inner
            .copy_u8_clamped_into(buffer.as_mut())
            .map_err(|error| Error::from_reason(error.to_string()))?;
        buffer
            .value
            .into_typedarray(TypedArrayType::Uint8Clamped, size, 0)
    }

    /// Return an independent JS-owned Float32 copy; no Float64 staging.
    #[napi(js_name = "toF32TypedArray")]
    pub fn to_f32_typed_array(&self, env: Env) -> Result<Float32Array> {
        if self.inner.dtype() != DType::Float32 {
            return Err(Error::from_reason(
                "[NDARX_E_DTYPE] toF32TypedArray requires float32",
            ));
        }
        let size = self.inner.size();
        let bytes = checked_nbytes(&[size], 4, "toF32TypedArray output")
            .map_err(|error| Error::from_reason(error.to_string()))?;
        let mut buffer = env.create_arraybuffer(bytes)?;
        self.inner
            .copy_f32_into(buffer.as_mut())
            .map_err(|error| Error::from_reason(error.to_string()))?;
        let typed = buffer
            .value
            .into_typedarray(TypedArrayType::Float32, size, 0)?;
        // Constructed with the exact element type, rooted in this handle scope.
        unsafe { Float32Array::from_napi_value(env.raw(), typed.raw()) }
    }

    /// Native Rust storage is not exposed as a persistent JavaScript view.
    ///
    /// Returns `null`. Call `toF64Array()` for an owned copy. Keeping this
    /// optional method preserves the tier contract while the shared-storage
    /// model is being redesigned.
    #[napi(js_name = "toF64View")]
    pub fn to_f64_view(&self) -> Result<Option<Float64Array>> {
        Ok(None)
    }

    // -- Reduction methods on NdArray -----------------------------------------

    /// Sum of array elements. Full reduction returns f64.
    #[napi(js_name = "sumAll")]
    pub fn sum_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::Sum, &self.inner).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Sum along an axis, returning a new array.
    #[napi(js_name = "sumAxis", ts_return_type = "NdArray")]
    pub fn sum_axis(
        &self,
        axis: Either<f64, Vec<f64>>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        self.reduce_with_axis_argument(ReduceOp::Sum, axis, keepdims)
    }

    /// Mean of array elements. Full reduction returns f64.
    #[napi(js_name = "meanAll")]
    pub fn mean_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::Mean, &self.inner).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Mean along an axis.
    #[napi(js_name = "meanAxis", ts_return_type = "NdArray")]
    pub fn mean_axis(
        &self,
        axis: Either<f64, Vec<f64>>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        self.reduce_with_axis_argument(ReduceOp::Mean, axis, keepdims)
    }

    /// Minimum of array elements. Full reduction returns f64.
    #[napi(js_name = "minAll")]
    pub fn min_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::Min, &self.inner).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Min along an axis.
    #[napi(js_name = "minAxis", ts_return_type = "NdArray")]
    pub fn min_axis(
        &self,
        axis: Either<f64, Vec<f64>>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        self.reduce_with_axis_argument(ReduceOp::Min, axis, keepdims)
    }

    /// Maximum of array elements. Full reduction returns f64.
    #[napi(js_name = "maxAll")]
    pub fn max_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::Max, &self.inner).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Max along an axis.
    #[napi(js_name = "maxAxis", ts_return_type = "NdArray")]
    pub fn max_axis(
        &self,
        axis: Either<f64, Vec<f64>>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        self.reduce_with_axis_argument(ReduceOp::Max, axis, keepdims)
    }

    /// Argmin of array elements. Full reduction returns f64 (index).
    #[napi(js_name = "argminAll")]
    pub fn argmin_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::ArgMin, &self.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Argmin along an axis.
    #[napi(js_name = "argminAxis", ts_return_type = "NdArray")]
    pub fn argmin_axis(
        &self,
        axis: Either<f64, Vec<f64>>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        self.reduce_with_axis_argument(ReduceOp::ArgMin, axis, keepdims)
    }

    /// Argmax of array elements. Full reduction returns f64 (index).
    #[napi(js_name = "argmaxAll")]
    pub fn argmax_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::ArgMax, &self.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Argmax along an axis.
    #[napi(js_name = "argmaxAxis", ts_return_type = "NdArray")]
    pub fn argmax_axis(
        &self,
        axis: Either<f64, Vec<f64>>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        self.reduce_with_axis_argument(ReduceOp::ArgMax, axis, keepdims)
    }

    /// Product of array elements. Full reduction returns f64.
    #[napi(js_name = "prodAll")]
    pub fn prod_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::Prod, &self.inner).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Product along an axis.
    #[napi(js_name = "prodAxis", ts_return_type = "NdArray")]
    pub fn prod_axis(
        &self,
        axis: Either<f64, Vec<f64>>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        self.reduce_with_axis_argument(ReduceOp::Prod, axis, keepdims)
    }

    // -- NaN-aware reduction methods --

    /// NaN-safe sum of array elements. Treats NaN as zero.
    #[napi(js_name = "nansumAll")]
    pub fn nansum_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::NanSum, &self.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// NaN-safe sum along an axis.
    #[napi(js_name = "nansumAxis", ts_return_type = "NdArray")]
    pub fn nansum_axis(
        &self,
        axis: Either<f64, Vec<f64>>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        self.reduce_with_axis_argument(ReduceOp::NanSum, axis, keepdims)
    }

    /// NaN-safe mean of array elements.
    #[napi(js_name = "nanmeanAll")]
    pub fn nanmean_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::NanMean, &self.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// NaN-safe mean along an axis.
    #[napi(js_name = "nanmeanAxis", ts_return_type = "NdArray")]
    pub fn nanmean_axis(
        &self,
        axis: Either<f64, Vec<f64>>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        self.reduce_with_axis_argument(ReduceOp::NanMean, axis, keepdims)
    }

    /// NaN-safe minimum of array elements.
    #[napi(js_name = "nanminAll")]
    pub fn nanmin_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::NanMin, &self.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// NaN-safe minimum along an axis.
    #[napi(js_name = "nanminAxis", ts_return_type = "NdArray")]
    pub fn nanmin_axis(
        &self,
        axis: Either<f64, Vec<f64>>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        self.reduce_with_axis_argument(ReduceOp::NanMin, axis, keepdims)
    }

    /// NaN-safe maximum of array elements.
    #[napi(js_name = "nanmaxAll")]
    pub fn nanmax_all(&self) -> Result<f64> {
        reduce_to_scalar(ReduceOp::NanMax, &self.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// NaN-safe maximum along an axis.
    #[napi(js_name = "nanmaxAxis", ts_return_type = "NdArray")]
    pub fn nanmax_axis(
        &self,
        axis: Either<f64, Vec<f64>>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        self.reduce_with_axis_argument(ReduceOp::NanMax, axis, keepdims)
    }

    // -- In-place arithmetic methods (P0-A) -----------------------------------

    /// In-place addition: `this += other` (with broadcasting of `other`).
    #[napi(js_name = "addInPlace")]
    pub fn add_in_place(&self, env: Env, other: &NdArray) -> Result<()> {
        self.mutate(env, || {
            binary_ufunc_inplace(BinaryOp::Add, &self.inner, &other.inner)
                .map_err(|e| Error::from_reason(e.to_string()))
        })
    }

    /// In-place subtraction: `this -= other`.
    #[napi(js_name = "subtractInPlace")]
    pub fn subtract_in_place(&self, env: Env, other: &NdArray) -> Result<()> {
        self.mutate(env, || {
            binary_ufunc_inplace(BinaryOp::Subtract, &self.inner, &other.inner)
                .map_err(|e| Error::from_reason(e.to_string()))
        })
    }

    /// In-place multiplication: `this *= other`.
    #[napi(js_name = "multiplyInPlace")]
    pub fn multiply_in_place(&self, env: Env, other: &NdArray) -> Result<()> {
        self.mutate(env, || {
            binary_ufunc_inplace(BinaryOp::Multiply, &self.inner, &other.inner)
                .map_err(|e| Error::from_reason(e.to_string()))
        })
    }

    /// In-place division: `this /= other`.
    /// Only works when `this` is a float dtype (since int / int produces float).
    #[napi(js_name = "divideInPlace")]
    pub fn divide_in_place(&self, env: Env, other: &NdArray) -> Result<()> {
        self.mutate(env, || {
            binary_ufunc_inplace(BinaryOp::Divide, &self.inner, &other.inner)
                .map_err(|e| Error::from_reason(e.to_string()))
        })
    }

    /// In-place scalar addition: `this += scalar`.
    #[napi(js_name = "addScalarInPlace")]
    pub fn add_scalar_in_place(&self, env: Env, scalar: f64) -> Result<()> {
        self.mutate(env, || {
            binary_ufunc_scalar_inplace(BinaryOp::Add, &self.inner, scalar)
                .map_err(|e| Error::from_reason(e.to_string()))
        })
    }

    /// In-place scalar subtraction: `this -= scalar`.
    #[napi(js_name = "subtractScalarInPlace")]
    pub fn subtract_scalar_in_place(&self, env: Env, scalar: f64) -> Result<()> {
        self.mutate(env, || {
            binary_ufunc_scalar_inplace(BinaryOp::Subtract, &self.inner, scalar)
                .map_err(|e| Error::from_reason(e.to_string()))
        })
    }

    /// In-place scalar multiplication: `this *= scalar`.
    #[napi(js_name = "multiplyScalarInPlace")]
    pub fn multiply_scalar_in_place(&self, env: Env, scalar: f64) -> Result<()> {
        self.mutate(env, || {
            binary_ufunc_scalar_inplace(BinaryOp::Multiply, &self.inner, scalar)
                .map_err(|e| Error::from_reason(e.to_string()))
        })
    }

    /// In-place scalar division: `this /= scalar`.
    #[napi(js_name = "divideScalarInPlace")]
    pub fn divide_scalar_in_place(&self, env: Env, scalar: f64) -> Result<()> {
        self.mutate(env, || {
            binary_ufunc_scalar_inplace(BinaryOp::Divide, &self.inner, scalar)
                .map_err(|e| Error::from_reason(e.to_string()))
        })
    }

    // -- Statistical methods (P2-C) -------------------------------------------

    /// Variance of all elements. ddof = degrees of freedom (0 = population, 1 = sample).
    #[napi(js_name = "varAll")]
    pub fn var_all(&self, ddof: Option<f64>) -> Result<f64> {
        let ddof = parse_optional_nonnegative_usize(ddof, "ddof")?.unwrap_or(0);
        stats::var_all(&self.inner, ddof).map_err(|e| Error::from_reason(e.to_string()))
    }

    #[napi(js_name = "sensorEnergy")]
    pub fn sensor_energy(
        &self,
        center: Float64Array,
        weights: Float64Array,
    ) -> Result<Float64Array> {
        ndarx_core::reduce::sensor_energy(&self.inner, &center, &weights)
            .map(Float64Array::from)
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    #[napi(js_name = "normAll")]
    pub fn norm_all(&self) -> Result<f64> {
        stats::magnitude_all(&self.inner, false).map_err(|e| Error::from_reason(e.to_string()))
    }

    #[napi(js_name = "normAxis", ts_return_type = "NdArray")]
    pub fn norm_axis(&self, axis: f64, keepdims: bool) -> Result<ArrayOutput> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        stats::magnitude_axis(&self.inner, axis, keepdims, false)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    #[napi(js_name = "rmsAll")]
    pub fn rms_all(&self) -> Result<f64> {
        stats::magnitude_all(&self.inner, true).map_err(|e| Error::from_reason(e.to_string()))
    }

    #[napi(js_name = "rmsAxis", ts_return_type = "NdArray")]
    pub fn rms_axis(&self, axis: f64, keepdims: bool) -> Result<ArrayOutput> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        stats::magnitude_axis(&self.inner, axis, keepdims, true)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// NaN-skipping variance or standard deviation of all elements.
    #[napi(js_name = "nanSpreadAll")]
    pub fn nan_spread_all(&self, ddof: f64, std: bool) -> Result<f64> {
        let ddof = parse_optional_nonnegative_usize(Some(ddof), "ddof")?.unwrap_or(0);
        stats::nan_spread_all(&self.inner, ddof, std).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// NaN-skipping variance or standard deviation along an axis.
    #[napi(js_name = "nanSpreadAxis", ts_return_type = "NdArray")]
    pub fn nan_spread_axis(
        &self,
        axis: f64,
        ddof: f64,
        keepdims: bool,
        std: bool,
    ) -> Result<ArrayOutput> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let ddof = parse_optional_nonnegative_usize(Some(ddof), "ddof")?.unwrap_or(0);
        stats::nan_spread_axis(&self.inner, axis, ddof, keepdims, std)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Standard deviation of all elements.
    #[napi(js_name = "stdAll")]
    pub fn std_all(&self, ddof: Option<f64>) -> Result<f64> {
        let ddof = parse_optional_nonnegative_usize(ddof, "ddof")?.unwrap_or(0);
        stats::std_all(&self.inner, ddof).map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Variance along an axis.
    #[napi(js_name = "varAxis", ts_return_type = "NdArray")]
    pub fn var_axis(
        &self,
        axis: f64,
        ddof: Option<f64>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let ddof = parse_optional_nonnegative_usize(ddof, "ddof")?.unwrap_or(0);
        stats::var_axis(&self.inner, axis, ddof, keepdims.unwrap_or(false))
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Standard deviation along an axis.
    #[napi(js_name = "stdAxis", ts_return_type = "NdArray")]
    pub fn std_axis(
        &self,
        axis: f64,
        ddof: Option<f64>,
        keepdims: Option<bool>,
    ) -> Result<ArrayOutput> {
        let axis_isize = parse_js_integer(axis, "axis")?;
        let axis = normalize_axis(axis_isize, self.inner.ndim())?;
        let ddof = parse_optional_nonnegative_usize(ddof, "ddof")?.unwrap_or(0);
        stats::std_axis(&self.inner, axis, ddof, keepdims.unwrap_or(false))
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    #[napi(js_name = "diff", ts_return_type = "NdArray")]
    pub fn diff(&self, axis: f64, n: f64) -> Result<ArrayOutput> {
        let axis = normalize_axis(parse_js_integer(axis, "axis")?, self.inner.ndim())?;
        stats::diff(&self.inner, axis, parse_js_nonnegative_usize(n, "n")?)
            .map(|inner| ArrayOutput { inner })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Cumulative sum (flattened or along an axis).
    #[napi(js_name = "cumsum", ts_return_type = "NdArray")]
    pub fn cumsum_js(&self, axis: Option<f64>) -> Result<ArrayOutput> {
        let ax = match axis {
            Some(a) => {
                let a_isize = parse_js_integer(a, "axis")?;
                let norm = normalize_axis(a_isize, self.inner.ndim())?;
                Some(norm)
            }
            None => None,
        };
        stats::cumsum(&self.inner, ax)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Try to write a cumulative sum directly into a compatible output array.
    #[napi(js_name = "cumsumInto")]
    pub fn cumsum_into_js(&self, env: Env, output: &NdArray, axis: Option<f64>) -> Result<bool> {
        output.mutate(env, || {
            let ax = match axis {
                Some(a) => {
                    let a_isize = parse_js_integer(a, "axis")?;
                    Some(normalize_axis(a_isize, self.inner.ndim())?)
                }
                None => None,
            };
            stats::cumsum_into(&self.inner, &output.inner, ax)
                .map_err(|e| Error::from_reason(e.to_string()))
        })
    }

    /// Cumulative product (flattened or along an axis).
    #[napi(js_name = "cumprod", ts_return_type = "NdArray")]
    pub fn cumprod_js(&self, axis: Option<f64>) -> Result<ArrayOutput> {
        let ax = match axis {
            Some(a) => {
                let a_isize = parse_js_integer(a, "axis")?;
                let norm = normalize_axis(a_isize, self.inner.ndim())?;
                Some(norm)
            }
            None => None,
        };
        stats::cumprod(&self.inner, ax)
            .map(|arr| ArrayOutput { inner: arr })
            .map_err(|e| Error::from_reason(e.to_string()))
    }

    /// Try to write a cumulative product directly into a compatible output array.
    #[napi(js_name = "cumprodInto")]
    pub fn cumprod_into_js(&self, env: Env, output: &NdArray, axis: Option<f64>) -> Result<bool> {
        output.mutate(env, || {
            let ax = match axis {
                Some(a) => {
                    let a_isize = parse_js_integer(a, "axis")?;
                    Some(normalize_axis(a_isize, self.inner.ndim())?)
                }
                None => None,
            };
            stats::cumprod_into(&self.inner, &output.inner, ax)
                .map_err(|e| Error::from_reason(e.to_string()))
        })
    }

    /// Median of all elements.
    #[napi(js_name = "medianAll")]
    pub fn median_all(&self) -> Result<f64> {
        stats::median_all(&self.inner).map_err(|e| Error::from_reason(e.to_string()))
    }
}

// ---------------------------------------------------------------------------
// Array creation functions РІР‚вЂќ np.* namespace
// ---------------------------------------------------------------------------

/// Parse a dtype string into a DType enum. Defaults to float64.
fn parse_dtype(dtype: Option<String>) -> Result<DType> {
    match dtype {
        None => Ok(DType::Float64),
        Some(s) => DType::from_str_code(&s)
            .ok_or_else(|| Error::from_reason(format!("data type '{s}' not understood"))),
    }
}

/// Native scalar reduction: sum over all elements.
#[napi(js_name = "sumAllScalar")]
pub fn sum_all_scalar(a: &NdArray) -> Result<f64> {
    reduce_to_scalar(ReduceOp::Sum, &a.inner).map_err(|e| Error::from_reason(e.to_string()))
}

/// Native scalar reduction: mean over all elements.
#[napi(js_name = "meanAllScalar")]
pub fn mean_all_scalar(a: &NdArray) -> Result<f64> {
    reduce_to_scalar(ReduceOp::Mean, &a.inner).map_err(|e| Error::from_reason(e.to_string()))
}

/// Native scalar reduction: min over all elements.
#[napi(js_name = "minAllScalar")]
pub fn min_all_scalar(a: &NdArray) -> Result<f64> {
    reduce_to_scalar(ReduceOp::Min, &a.inner).map_err(|e| Error::from_reason(e.to_string()))
}

/// Native scalar reduction: max over all elements.
#[napi(js_name = "maxAllScalar")]
pub fn max_all_scalar(a: &NdArray) -> Result<f64> {
    reduce_to_scalar(ReduceOp::Max, &a.inner).map_err(|e| Error::from_reason(e.to_string()))
}

/// Create an array filled with zeros.
///
/// ```js
/// const a = ndarx.zeros([3, 4]);              // float64 by default
/// const b = ndarx.zeros([2, 3], 'float32');
/// ```
#[napi(ts_return_type = "NdArray")]
pub fn zeros(shape: Vec<f64>, dtype: Option<String>) -> Result<ArrayOutput> {
    let dt = parse_dtype(dtype)?;
    let shape = parse_js_shape(shape, "zeros shape")?;
    CoreNdArray::try_zeros(&shape, dt)
        .map(|inner| ArrayOutput { inner })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Create an array filled with ones.
#[napi(ts_return_type = "NdArray")]
pub fn ones(shape: Vec<f64>, dtype: Option<String>) -> Result<ArrayOutput> {
    let dt = parse_dtype(dtype)?;
    let shape = parse_js_shape(shape, "ones shape")?;

    // Fill with the byte representation of 1 for the given dtype
    let fill = one_bytes(dt);
    CoreNdArray::full_bytes(&shape, dt, &fill)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Create an empty (uninitialized РІР‚вЂќ actually zero-filled for safety) array.
#[napi(ts_return_type = "NdArray")]
pub fn empty(shape: Vec<f64>, dtype: Option<String>) -> Result<ArrayOutput> {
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
/// The input is copied into Rust-owned byte storage. This prevents JavaScript
/// aliases (including transferred ArrayBuffers) from racing native reads or
/// writes.
#[napi(ts_return_type = "NdArray")]
pub fn from_float64_array(data: Float64Array, shape: Vec<f64>) -> Result<ArrayOutput> {
    let shape_usize = parse_js_shape(shape, "fromFloat64Array shape")?;
    let expected_size = checked_shape_size(&shape_usize, "fromFloat64Array")
        .map_err(|e| Error::from_reason(e.to_string()))?;

    if data.len() != expected_size {
        return Err(Error::from_reason(format!(
            "data length ({}) does not match shape product ({})",
            data.len(),
            expected_size
        )));
    }

    CoreNdArray::try_from_contiguous_slice(
        bytemuck::cast_slice::<f64, u8>(data.as_ref()),
        shape_usize,
        DType::Float64,
    )
    .map(|inner| ArrayOutput { inner })
    .map_err(|e| Error::from_reason(e.to_string()))
}

/// Convert the selected byte view without an intermediate JS float array.
#[napi(ts_return_type = "NdArray")]
pub fn from_uint8_array(data: Uint8Array, shape: Vec<f64>, single: bool) -> Result<ArrayOutput> {
    let shape = parse_js_shape(shape, "fromUint8Array shape")?;
    let dtype = if single {
        DType::Float32
    } else {
        DType::Float64
    };
    CoreNdArray::from_u8_as_float(data.as_ref(), shape, dtype)
        .map(|inner| ArrayOutput { inner })
        .map_err(|error| Error::from_reason(error.to_string()))
}

/// Copy Float32 input bytes directly into owned Float32 storage.
#[napi(ts_return_type = "NdArray")]
pub fn from_float32_array(data: Float32Array, shape: Vec<f64>) -> Result<ArrayOutput> {
    let shape = parse_js_shape(shape, "fromFloat32Array shape")?;
    let size = checked_shape_size(&shape, "fromFloat32Array")
        .map_err(|error| Error::from_reason(error.to_string()))?;
    if data.len() != size {
        return Err(Error::from_reason(
            "data length does not match shape product",
        ));
    }
    CoreNdArray::try_from_contiguous_slice(
        bytemuck::cast_slice::<f32, u8>(data.as_ref()),
        shape,
        DType::Float32,
    )
    .map(|inner| ArrayOutput { inner })
    .map_err(|error| Error::from_reason(error.to_string()))
}

/// Create an array from a flat Int32Array with a given shape.
#[napi(ts_return_type = "NdArray")]
pub fn from_int32_array(data: Int32Array, shape: Vec<f64>) -> Result<ArrayOutput> {
    let shape_usize = parse_js_shape(shape, "fromInt32Array shape")?;
    let expected_size = checked_shape_size(&shape_usize, "fromInt32Array")
        .map_err(|e| Error::from_reason(e.to_string()))?;

    if data.len() != expected_size {
        return Err(Error::from_reason(format!(
            "data length ({}) does not match shape product ({})",
            data.len(),
            expected_size
        )));
    }

    CoreNdArray::try_from_contiguous_slice(
        bytemuck::cast_slice::<i32, u8>(data.as_ref()),
        shape_usize,
        DType::Int32,
    )
    .map(|inner| ArrayOutput { inner })
    .map_err(|e| Error::from_reason(e.to_string()))
}

/// Create an array from a flat JS array of numbers with a given shape and dtype.
///
/// ```js
/// const a = ndarx.array([1, 2, 3, 4, 5, 6], [2, 3]);
/// const b = ndarx.array([1, 2, 3], [3], 'int32');
/// ```
#[napi(ts_return_type = "NdArray")]
pub fn array(data: Vec<f64>, shape: Vec<f64>, dtype: Option<String>) -> Result<ArrayOutput> {
    let dt = parse_dtype(dtype)?;
    let shape_usize = parse_js_shape(shape, "array shape")?;
    CoreNdArray::from_f64_vec_owned(data, &shape_usize, dt)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Create a 1-D array with evenly spaced values within a given interval.
///
/// ```js
/// const a = ndarx.arange(10);           // [0, 1, ..., 9] float64
/// const b = ndarx.arange(0, 10, 2);     // [0, 2, 4, 6, 8] float64
/// const c = ndarx.arange(0, 5, 1, 'int32');
/// ```
#[napi(ts_return_type = "NdArray")]
pub fn arange(
    start_or_stop: f64,
    stop: Option<f64>,
    step: Option<f64>,
    dtype: Option<String>,
) -> Result<ArrayOutput> {
    let dt = parse_dtype(dtype)?;
    let (actual_start, actual_stop) = match stop {
        Some(s) => (start_or_stop, s),
        None => (0.0, start_or_stop),
    };
    let actual_step = step.unwrap_or(1.0);
    CoreNdArray::arange(actual_start, actual_stop, actual_step, dt)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Create a 1-D array with evenly spaced values between start and stop.
///
/// ```js
/// const a = ndarx.linspace(0, 1, 100);  // 100 values from 0 to 1
/// ```
#[napi(ts_return_type = "NdArray")]
pub fn linspace(
    start: f64,
    stop: f64,
    num: Option<f64>,
    dtype: Option<String>,
) -> Result<ArrayOutput> {
    let dt = parse_dtype(dtype)?;
    let n = parse_optional_nonnegative_usize(num, "num")?.unwrap_or(50);
    CoreNdArray::linspace(start, stop, n, dt)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Create an array filled with a given value.
///
/// ```js
/// const a = ndarx.full([3, 4], 7.0);            // 3x4 of 7.0, float64
/// const b = ndarx.full([2, 2], 1, 'int32');
/// ```
#[napi(ts_return_type = "NdArray")]
pub fn full(shape: Vec<f64>, fill_value: f64, dtype: Option<String>) -> Result<ArrayOutput> {
    let dt = parse_dtype(dtype)?;
    let shape_usize = parse_js_shape(shape, "full shape")?;
    CoreNdArray::full(&shape_usize, fill_value, dt)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// ---------------------------------------------------------------------------
// Ufunc free functions РІР‚вЂќ np.add, np.subtract, etc.
// ---------------------------------------------------------------------------

/// Elementwise addition of two arrays (with broadcasting).
#[napi(js_name = "add", ts_return_type = "NdArray")]
pub fn add_arrays(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    binary_ufunc(BinaryOp::Add, &a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise addition: array + scalar.
#[napi(js_name = "addScalar", ts_return_type = "NdArray")]
pub fn add_scalar(a: &NdArray, scalar: f64) -> Result<ArrayOutput> {
    binary_ufunc_scalar(BinaryOp::Add, &a.inner, scalar)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise addition: scalar + array.
#[napi(js_name = "addScalarLeft", ts_return_type = "NdArray")]
pub fn add_scalar_left(scalar: f64, b: &NdArray) -> Result<ArrayOutput> {
    binary_ufunc_scalar_left(BinaryOp::Add, scalar, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise subtraction of two arrays.
#[napi(js_name = "subtract", ts_return_type = "NdArray")]
pub fn subtract_arrays(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    binary_ufunc(BinaryOp::Subtract, &a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise subtraction: array - scalar.
#[napi(js_name = "subtractScalar", ts_return_type = "NdArray")]
pub fn subtract_scalar(a: &NdArray, scalar: f64) -> Result<ArrayOutput> {
    binary_ufunc_scalar(BinaryOp::Subtract, &a.inner, scalar)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise subtraction: scalar - array.
#[napi(js_name = "subtractScalarLeft", ts_return_type = "NdArray")]
pub fn subtract_scalar_left(scalar: f64, b: &NdArray) -> Result<ArrayOutput> {
    binary_ufunc_scalar_left(BinaryOp::Subtract, scalar, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise multiplication of two arrays.
#[napi(js_name = "multiply", ts_return_type = "NdArray")]
pub fn multiply_arrays(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    binary_ufunc(BinaryOp::Multiply, &a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise multiplication: array * scalar.
#[napi(js_name = "multiplyScalar", ts_return_type = "NdArray")]
pub fn multiply_scalar(a: &NdArray, scalar: f64) -> Result<ArrayOutput> {
    binary_ufunc_scalar(BinaryOp::Multiply, &a.inner, scalar)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise multiplication: scalar * array.
#[napi(js_name = "multiplyScalarLeft", ts_return_type = "NdArray")]
pub fn multiply_scalar_left(scalar: f64, b: &NdArray) -> Result<ArrayOutput> {
    binary_ufunc_scalar_left(BinaryOp::Multiply, scalar, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise division of two arrays.
#[napi(js_name = "divide", ts_return_type = "NdArray")]
pub fn divide_arrays(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    binary_ufunc(BinaryOp::Divide, &a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise division: array / scalar.
#[napi(js_name = "divideScalar", ts_return_type = "NdArray")]
pub fn divide_scalar(a: &NdArray, scalar: f64) -> Result<ArrayOutput> {
    binary_ufunc_scalar(BinaryOp::Divide, &a.inner, scalar)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise division: scalar / array.
#[napi(js_name = "divideScalarLeft", ts_return_type = "NdArray")]
pub fn divide_scalar_left(scalar: f64, b: &NdArray) -> Result<ArrayOutput> {
    binary_ufunc_scalar_left(BinaryOp::Divide, scalar, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise power of two arrays.
#[napi(js_name = "power", ts_return_type = "NdArray")]
pub fn power_arrays(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    binary_ufunc(BinaryOp::Power, &a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise power: array ** scalar.
#[napi(js_name = "powerScalar", ts_return_type = "NdArray")]
pub fn power_scalar(a: &NdArray, scalar: f64) -> Result<ArrayOutput> {
    binary_ufunc_scalar(BinaryOp::Power, &a.inner, scalar)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise power: scalar ** array.
#[napi(js_name = "powerScalarLeft", ts_return_type = "NdArray")]
pub fn power_scalar_left(scalar: f64, b: &NdArray) -> Result<ArrayOutput> {
    binary_ufunc_scalar_left(BinaryOp::Power, scalar, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Unified binary ufunc dispatch РІР‚вЂќ reduces FFI overhead by using a single
/// entry point with a u8 op discriminant instead of per-op napi functions.
#[napi(js_name = "binaryUfunc", ts_return_type = "NdArray")]
pub fn binary_ufunc_dispatch(op: u8, a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    let binary_op = match op {
        0 => BinaryOp::Add,
        1 => BinaryOp::Subtract,
        2 => BinaryOp::Multiply,
        3 => BinaryOp::Divide,
        4 => BinaryOp::Power,
        _ => return Err(Error::from_reason(format!("Unknown binary op: {op}"))),
    };
    binary_ufunc(binary_op, &a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Backward-compatible alias for older JS bindings that reference
/// `binaryUfuncDispatch`.
#[napi(js_name = "binaryUfuncDispatch", ts_return_type = "NdArray")]
pub fn binary_ufunc_dispatch_legacy(op: u8, a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    binary_ufunc_dispatch(op, a, b)
}

// -- Binary ufuncs with `out` parameter (P0-A) --

/// Elementwise addition writing into a pre-allocated output array.
#[napi(js_name = "addInto")]
pub fn add_into(env: Env, a: &NdArray, b: &NdArray, out: &NdArray) -> Result<()> {
    out.mutate(env, || {
        binary_ufunc_into(BinaryOp::Add, &a.inner, &b.inner, &out.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    })
}

/// Elementwise subtraction writing into a pre-allocated output array.
#[napi(js_name = "subtractInto")]
pub fn subtract_into(env: Env, a: &NdArray, b: &NdArray, out: &NdArray) -> Result<()> {
    out.mutate(env, || {
        binary_ufunc_into(BinaryOp::Subtract, &a.inner, &b.inner, &out.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    })
}

/// Elementwise multiplication writing into a pre-allocated output array.
#[napi(js_name = "multiplyInto")]
pub fn multiply_into(env: Env, a: &NdArray, b: &NdArray, out: &NdArray) -> Result<()> {
    out.mutate(env, || {
        binary_ufunc_into(BinaryOp::Multiply, &a.inner, &b.inner, &out.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    })
}

/// Elementwise division writing into a pre-allocated output array.
#[napi(js_name = "divideInto")]
pub fn divide_into(env: Env, a: &NdArray, b: &NdArray, out: &NdArray) -> Result<()> {
    out.mutate(env, || {
        binary_ufunc_into(BinaryOp::Divide, &a.inner, &b.inner, &out.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    })
}

// -- Unary ufuncs --

/// Elementwise negation.
#[napi(ts_return_type = "NdArray")]
pub fn negative(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Negative, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise absolute value.
#[napi(js_name = "abs", ts_return_type = "NdArray")]
pub fn abs_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Abs, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise square root.
#[napi(ts_return_type = "NdArray")]
pub fn sqrt(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Sqrt, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise exponential.
#[napi(ts_return_type = "NdArray")]
pub fn exp(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Exp, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise natural logarithm.
#[napi(ts_return_type = "NdArray")]
pub fn log(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Log, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// -- Unary ufuncs with `out` parameter (Phase 10.3) --

#[napi(js_name = "negativeInto")]
pub fn negative_into(env: Env, a: &NdArray, out: &NdArray) -> Result<()> {
    out.mutate(env, || {
        unary_ufunc_into(UnaryOp::Negative, &a.inner, &out.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    })
}

#[napi(js_name = "absInto")]
pub fn abs_into(env: Env, a: &NdArray, out: &NdArray) -> Result<()> {
    out.mutate(env, || {
        unary_ufunc_into(UnaryOp::Abs, &a.inner, &out.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    })
}

#[napi(js_name = "sqrtInto")]
pub fn sqrt_into(env: Env, a: &NdArray, out: &NdArray) -> Result<()> {
    out.mutate(env, || {
        unary_ufunc_into(UnaryOp::Sqrt, &a.inner, &out.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    })
}

#[napi(js_name = "expInto")]
pub fn exp_into(env: Env, a: &NdArray, out: &NdArray) -> Result<()> {
    out.mutate(env, || {
        unary_ufunc_into(UnaryOp::Exp, &a.inner, &out.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    })
}

#[napi(js_name = "logInto")]
pub fn log_into(env: Env, a: &NdArray, out: &NdArray) -> Result<()> {
    out.mutate(env, || {
        unary_ufunc_into(UnaryOp::Log, &a.inner, &out.inner)
            .map_err(|e| Error::from_reason(e.to_string()))
    })
}

// -- FFT kernels (P0: native rustfft path) --

// Validate the entire batch before any write can detach or change an owner.
fn paired_indices(rows: &[f64], cols: &[f64], shape: &[usize]) -> Result<Vec<[usize; 2]>> {
    let mut pairs = try_vec_with_capacity(rows.len(), "paired fancy indices")?;
    for i in 0..rows.len() {
        let r_raw = parse_js_integer_indexed(rows[i], "rows", i)?;
        let c_raw = parse_js_integer_indexed(cols[i], "cols", i)?;
        let r = normalize_index(r_raw, shape[0]).map_err(|_| {
            Error::from_reason(format!(
                "index {r_raw} is out of bounds for axis 0 with size {}",
                shape[0]
            ))
        })?;
        let c = normalize_index(c_raw, shape[1]).map_err(|_| {
            Error::from_reason(format!(
                "index {c_raw} is out of bounds for axis 1 with size {}",
                shape[1]
            ))
        })?;
        pairs.push([r, c]);
    }
    Ok(pairs)
}

fn write_kernel_pair(
    env: Env,
    operation: &str,
    out_real: &NdArray,
    out_imag: &NdArray,
    real_values: Vec<f64>,
    imag_values: Vec<f64>,
) -> Result<()> {
    if real_values.len() != imag_values.len() {
        return Err(Error::from_reason(format!(
            "{operation}: internal real/imag output length mismatch"
        )));
    }
    let expected = real_values.len();
    for (component, out) in [("real", out_real), ("imag", out_imag)] {
        if out.inner.dtype() != DType::Float64
            || !out.inner.is_c_contiguous()
            || out.inner.ndim() != 1
            || out.inner.size() != expected
        {
            return Err(Error::from_reason(format!(
                "{operation} {component}: output must be a writable 1-D C-contiguous float64 array of length {expected}"
            )));
        }
        if !out.inner.is_writeable() {
            return Err(Error::from_reason(format!(
                "{operation} {component}: output is read-only"
            )));
        }
    }
    if out_real.inner.may_share_memory(&out_imag.inner) {
        return Err(Error::from_reason(format!(
            "{operation}: real and imaginary outputs must not overlap"
        )));
    }

    if expected == 0 {
        return Ok(());
    }
    // Detach both destinations before publishing either FFT component.
    for out in [out_real, out_imag] {
        out.mutate(env, || {
            out.inner
                .try_make_unique()
                .map_err(|e| Error::from_reason(e.to_string()))
        })?;
    }
    out_real
        .inner
        .assign_contiguous_f64(&real_values)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    out_imag
        .inner
        .assign_contiguous_f64(&imag_values)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(())
}

#[napi(js_name = "kernelFft", ts_return_type = "Array<NdArray>")]
pub fn kernel_fft(real: &NdArray, imag: &NdArray) -> Result<Vec<ArrayOutput>> {
    let real_vec = kernel_input_f64_slice_or_vec(&real.inner)?;
    let imag_vec = kernel_input_f64_slice_or_vec(&imag.inner)?;

    let (out_real, out_imag) = core_fft::fft_1d(real_vec.as_ref(), imag_vec.as_ref())
        .map_err(|e| Error::from_reason(e.to_string()))?;

    let n = out_real.len();
    let out_real_arr = CoreNdArray::from_f64_vec_owned(out_real, &[n], DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    let out_imag_arr = CoreNdArray::from_f64_vec_owned(out_imag, &[n], DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;

    Ok(vec![
        ArrayOutput {
            inner: out_real_arr,
        },
        ArrayOutput {
            inner: out_imag_arr,
        },
    ])
}

#[napi(js_name = "kernelIfft", ts_return_type = "Array<NdArray>")]
pub fn kernel_ifft(real: &NdArray, imag: &NdArray) -> Result<Vec<ArrayOutput>> {
    let real_vec = kernel_input_f64_slice_or_vec(&real.inner)?;
    let imag_vec = kernel_input_f64_slice_or_vec(&imag.inner)?;

    let (out_real, out_imag) = core_fft::ifft_1d(real_vec.as_ref(), imag_vec.as_ref())
        .map_err(|e| Error::from_reason(e.to_string()))?;

    let n = out_real.len();
    let out_real_arr = CoreNdArray::from_f64_vec_owned(out_real, &[n], DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    let out_imag_arr = CoreNdArray::from_f64_vec_owned(out_imag, &[n], DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;

    Ok(vec![
        ArrayOutput {
            inner: out_real_arr,
        },
        ArrayOutput {
            inner: out_imag_arr,
        },
    ])
}

#[napi(js_name = "kernelRfft", ts_return_type = "Array<NdArray>")]
pub fn kernel_rfft(real: &NdArray) -> Result<Vec<ArrayOutput>> {
    let real_vec = kernel_input_f64_slice_or_vec(&real.inner)?;

    let (out_real, out_imag) =
        core_fft::rfft_1d(real_vec.as_ref()).map_err(|e| Error::from_reason(e.to_string()))?;

    let n = out_real.len();
    let out_real_arr = CoreNdArray::from_f64_vec_owned(out_real, &[n], DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    let out_imag_arr = CoreNdArray::from_f64_vec_owned(out_imag, &[n], DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;

    Ok(vec![
        ArrayOutput {
            inner: out_real_arr,
        },
        ArrayOutput {
            inner: out_imag_arr,
        },
    ])
}

#[napi(js_name = "kernelFftInto")]
pub fn kernel_fft_into(
    env: Env,
    real: &NdArray,
    imag: &NdArray,
    out_real: &NdArray,
    out_imag: &NdArray,
) -> Result<()> {
    let real_vec = kernel_input_f64_slice_or_vec(&real.inner)?;
    let imag_vec = kernel_input_f64_slice_or_vec(&imag.inner)?;
    let (out_r, out_i) = core_fft::fft_1d(real_vec.as_ref(), imag_vec.as_ref())
        .map_err(|e| Error::from_reason(e.to_string()))?;
    write_kernel_pair(env, "kernelFftInto", out_real, out_imag, out_r, out_i)
}

#[napi(js_name = "kernelIfftInto")]
pub fn kernel_ifft_into(
    env: Env,
    real: &NdArray,
    imag: &NdArray,
    out_real: &NdArray,
    out_imag: &NdArray,
) -> Result<()> {
    let real_vec = kernel_input_f64_slice_or_vec(&real.inner)?;
    let imag_vec = kernel_input_f64_slice_or_vec(&imag.inner)?;
    let (out_r, out_i) = core_fft::ifft_1d(real_vec.as_ref(), imag_vec.as_ref())
        .map_err(|e| Error::from_reason(e.to_string()))?;
    write_kernel_pair(env, "kernelIfftInto", out_real, out_imag, out_r, out_i)
}

#[napi(js_name = "kernelRfftInto")]
pub fn kernel_rfft_into(
    env: Env,
    real: &NdArray,
    out_real: &NdArray,
    out_imag: &NdArray,
) -> Result<()> {
    let real_vec = kernel_input_f64_slice_or_vec(&real.inner)?;
    let (out_r, out_i) =
        core_fft::rfft_1d(real_vec.as_ref()).map_err(|e| Error::from_reason(e.to_string()))?;
    write_kernel_pair(env, "kernelRfftInto", out_real, out_imag, out_r, out_i)
}

#[napi(js_name = "kernelFftRealInto")]
pub fn kernel_fft_real_into(
    env: Env,
    real: &NdArray,
    out_real: &NdArray,
    out_imag: &NdArray,
) -> Result<()> {
    let real_vec = kernel_input_f64_slice_or_vec(&real.inner)?;
    let zeros = try_zeroed_f64_vec(real_vec.len(), "kernelFftRealInto imaginary scratch")?;
    let (out_r, out_i) = core_fft::fft_1d(real_vec.as_ref(), &zeros)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    write_kernel_pair(env, "kernelFftRealInto", out_real, out_imag, out_r, out_i)
}

#[napi(js_name = "kernelIrfft", ts_return_type = "NdArray")]
pub fn kernel_irfft(real: &NdArray, imag: &NdArray, n: f64) -> Result<ArrayOutput> {
    let n = parse_js_nonnegative_usize(n, "n")?;
    let real_vec = kernel_input_f64_slice_or_vec(&real.inner)?;
    let imag_vec = kernel_input_f64_slice_or_vec(&imag.inner)?;

    let out_real = core_fft::irfft_1d(real_vec.as_ref(), imag_vec.as_ref(), n)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    let out_len = out_real.len();
    let out_arr = CoreNdArray::from_f64_vec_owned(out_real, &[out_len], DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(ArrayOutput { inner: out_arr })
}

// -- Trig ufuncs --

#[napi(js_name = "kernelSin", ts_return_type = "NdArray")]
pub fn sin_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Sin, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelCos", ts_return_type = "NdArray")]
pub fn cos_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Cos, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelTan", ts_return_type = "NdArray")]
pub fn tan_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Tan, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelAsin", ts_return_type = "NdArray")]
pub fn asin_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Asin, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelAcos", ts_return_type = "NdArray")]
pub fn acos_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Acos, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelAtan", ts_return_type = "NdArray")]
pub fn atan_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Atan, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// -- Hyperbolic ufuncs --

#[napi(js_name = "kernelSinh", ts_return_type = "NdArray")]
pub fn sinh_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Sinh, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelCosh", ts_return_type = "NdArray")]
pub fn cosh_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Cosh, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelTanh", ts_return_type = "NdArray")]
pub fn tanh_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Tanh, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelAsinh", ts_return_type = "NdArray")]
pub fn asinh_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Asinh, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelAcosh", ts_return_type = "NdArray")]
pub fn acosh_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Acosh, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelAtanh", ts_return_type = "NdArray")]
pub fn atanh_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Atanh, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// -- Transcendental ufuncs --

#[napi(js_name = "kernelExp2", ts_return_type = "NdArray")]
pub fn exp2_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Exp2, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelLog2", ts_return_type = "NdArray")]
pub fn log2_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Log2, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelLog10", ts_return_type = "NdArray")]
pub fn log10_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Log10, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelLog1p", ts_return_type = "NdArray")]
pub fn log1p_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Log1p, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelExpm1", ts_return_type = "NdArray")]
pub fn expm1_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Expm1, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// -- Rounding ufuncs --

#[napi(js_name = "kernelFloor", ts_return_type = "NdArray")]
pub fn floor_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Floor, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelCeil", ts_return_type = "NdArray")]
pub fn ceil_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Ceil, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelRound", ts_return_type = "NdArray")]
pub fn round_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Round, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelTrunc", ts_return_type = "NdArray")]
pub fn trunc_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Trunc, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// -- Other unary ufuncs --

#[napi(js_name = "kernelSign", ts_return_type = "NdArray")]
pub fn sign_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Sign, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelSquare", ts_return_type = "NdArray")]
pub fn square_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Square, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelReciprocal", ts_return_type = "NdArray")]
pub fn reciprocal_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Reciprocal, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelCbrt", ts_return_type = "NdArray")]
pub fn cbrt_array(a: &NdArray) -> Result<ArrayOutput> {
    unary_ufunc(UnaryOp::Cbrt, &a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// -- Comparison ufuncs --

/// Elementwise equality comparison. Returns Bool array.
#[napi(ts_return_type = "NdArray")]
pub fn equal(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    compare_ufunc(CompareOp::Equal, &a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise not-equal comparison.
#[napi(js_name = "notEqual", ts_return_type = "NdArray")]
pub fn not_equal(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    compare_ufunc(CompareOp::NotEqual, &a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise less-than comparison.
#[napi(ts_return_type = "NdArray")]
pub fn less(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    compare_ufunc(CompareOp::Less, &a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise less-than-or-equal comparison.
#[napi(js_name = "lessEqual", ts_return_type = "NdArray")]
pub fn less_equal(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    compare_ufunc(CompareOp::LessEqual, &a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise greater-than comparison.
#[napi(ts_return_type = "NdArray")]
pub fn greater(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    compare_ufunc(CompareOp::Greater, &a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Elementwise greater-than-or-equal comparison.
#[napi(js_name = "greaterEqual", ts_return_type = "NdArray")]
pub fn greater_equal(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    compare_ufunc(CompareOp::GreaterEqual, &a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// ---------------------------------------------------------------------------
// Linear algebra РІР‚вЂќ np.dot, np.matmul
// ---------------------------------------------------------------------------

/// Dot product of two arrays (NumPy-compatible).
///
/// - 1D Р“вЂ” 1D РІвЂ вЂ™ scalar (inner product)
/// - 2D Р“вЂ” 1D РІвЂ вЂ™ 1D (matrix-vector)
/// - 1D Р“вЂ” 2D РІвЂ вЂ™ 1D (vector-matrix)
/// - 2D Р“вЂ” 2D РІвЂ вЂ™ 2D (matrix multiply)
/// - N-D Р“вЂ” 1-D РІвЂ вЂ™ N-1-D (contract last axis of `a` with axis 0 of `b`)
/// - N-D Р“вЂ” M-D (M>=2) РІвЂ вЂ™ N+M-2-D (contract last axis of `a` with second-last of `b`)
/// - 0-d Р“вЂ” any РІвЂ вЂ™ elementwise multiply
#[napi(js_name = "dot", ts_return_type = "NdArray")]
pub fn dot_arrays(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    blas::dot(&a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Matrix product of two arrays (NumPy-compatible).
///
/// Like dot, but also supports N-D batched matmul with broadcasting.
/// Scalars (0-d) are NOT allowed.
#[napi(ts_return_type = "NdArray")]
pub fn matmul(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    blas::matmul(&a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Return the compile-time selected linear algebra backends.
#[napi(js_name = "linalgBackendConfig")]
pub fn linalg_backend_config() -> LinalgBackendConfig {
    LinalgBackendConfig {
        matmul: blas::configured_matmul_backend().to_string(),
        decomposition: linalg::configured_decomposition_backend().to_string(),
    }
}

// ---------------------------------------------------------------------------
// Ternary where РІР‚вЂќ np.where(condition, x, y)
// ---------------------------------------------------------------------------

#[napi(js_name = "logicalAnd", ts_return_type = "NdArray")]
pub fn logical_and(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    ndarx_core::ufunc::logical_mask(&a.inner, &b.inner, true)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "logicalOr", ts_return_type = "NdArray")]
pub fn logical_or(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    ndarx_core::ufunc::logical_mask(&a.inner, &b.inner, false)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "logicalNot", ts_return_type = "NdArray")]
pub fn logical_not(a: &NdArray) -> Result<ArrayOutput> {
    ndarx_core::ufunc::unary_mask(&a.inner, true)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "channelSpread32", strict)]
pub fn channel_spread_32(data: Float32Array, width: f64) -> Result<Float64Array> {
    stats::channel_spread(data.as_ref(), parse_js_nonnegative_usize(width, "width")?)
        .map(Float64Array::from)
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "channelSpread64", strict)]
pub fn channel_spread_64(data: Float64Array, width: f64) -> Result<Float64Array> {
    stats::channel_spread(data.as_ref(), parse_js_nonnegative_usize(width, "width")?)
        .map(Float64Array::from)
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "isclose", ts_return_type = "NdArray")]
pub fn isclose(
    a: &NdArray,
    b: &NdArray,
    rtol: f64,
    atol: f64,
    equal_nan: bool,
) -> Result<ArrayOutput> {
    ndarx_core::ufunc::isclose(&a.inner, &b.inner, rtol, atol, equal_nan)
        .map(|inner| ArrayOutput { inner })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi]
pub fn allclose(a: &NdArray, b: &NdArray, rtol: f64, atol: f64, equal_nan: bool) -> Result<bool> {
    ndarx_core::ufunc::allclose(&a.inner, &b.inner, rtol, atol, equal_nan)
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "nanToNum", ts_return_type = "NdArray")]
pub fn nan_to_num(a: &NdArray, nan: f64, pos: f64, neg: f64) -> Result<ArrayOutput> {
    ndarx_core::ufunc::nan_to_num(&a.inner, nan, pos, neg)
        .map(|inner| ArrayOutput { inner })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "infinityMask", ts_return_type = "NdArray")]
pub fn infinity_mask(a: &NdArray, sign: i32) -> Result<ArrayOutput> {
    ndarx_core::ufunc::infinity_mask(&a.inner, sign)
        .map(|inner| ArrayOutput { inner })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "isfinite", ts_return_type = "NdArray")]
pub fn isfinite(a: &NdArray) -> Result<ArrayOutput> {
    ndarx_core::ufunc::unary_mask(&a.inner, false)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Conditional element selection: where condition is true pick from x, else y.
/// All three arrays are broadcast together. Condition must be Bool dtype.
#[napi(js_name = "where", ts_return_type = "NdArray")]
pub fn where_arrays(condition: &NdArray, x: &NdArray, y: &NdArray) -> Result<ArrayOutput> {
    core_where(&condition.inner, &x.inner, &y.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Clamp every element of an array to [a_min, a_max]. Free function variant.
#[napi(js_name = "clipArray", ts_return_type = "NdArray")]
pub fn clip_array(a: &NdArray, a_min: Option<f64>, a_max: Option<f64>) -> Result<ArrayOutput> {
    core_clip(&a.inner, a_min, a_max)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// ---------------------------------------------------------------------------
// Array creation РІР‚вЂќ P2-D: eye, diag, tril, triu
// ---------------------------------------------------------------------------

/// Create a 2-D identity/diagonal matrix.
#[napi(js_name = "eye", ts_return_type = "NdArray")]
pub fn eye_array(
    n: f64,
    m: Option<f64>,
    k: Option<f64>,
    dtype: Option<String>,
) -> Result<ArrayOutput> {
    let dt = parse_dtype(dtype)?;
    let n = parse_js_nonnegative_usize(n, "n")?;
    let m = parse_optional_nonnegative_usize(m, "m")?;
    let k = parse_optional_js_integer(k, "k")?.unwrap_or(0);
    creation::eye(n, m, k, dt)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Extract a diagonal or construct a diagonal matrix.
#[napi(js_name = "diag", ts_return_type = "NdArray")]
pub fn diag_array(a: &NdArray, k: Option<f64>) -> Result<ArrayOutput> {
    creation::diag(&a.inner, parse_optional_js_integer(k, "k")?.unwrap_or(0))
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Lower triangle of a matrix.
#[napi(js_name = "tril", ts_return_type = "NdArray")]
pub fn tril_array(a: &NdArray, k: Option<f64>) -> Result<ArrayOutput> {
    creation::tril(&a.inner, parse_optional_js_integer(k, "k")?.unwrap_or(0))
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Upper triangle of a matrix.
#[napi(js_name = "triu", ts_return_type = "NdArray")]
pub fn triu_array(a: &NdArray, k: Option<f64>) -> Result<ArrayOutput> {
    creation::triu(&a.inner, parse_optional_js_integer(k, "k")?.unwrap_or(0))
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// ---------------------------------------------------------------------------
// Sorting and searching РІР‚вЂќ P2-B: sort, argsort, searchsorted
// ---------------------------------------------------------------------------

/// Sort an array along an axis (or flattened if axis is null).
#[napi(js_name = "sort", ts_return_type = "NdArray")]
pub fn sort_array(a: &NdArray, axis: Option<f64>) -> Result<ArrayOutput> {
    let ax = match axis {
        Some(a) => Some(parse_js_integer(a, "axis")?),
        None => None,
    };
    sort::sort(&a.inner, ax)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Return the indices that would sort an array.
#[napi(js_name = "argsort", ts_return_type = "NdArray")]
pub fn argsort_array(a: &NdArray, axis: Option<f64>) -> Result<ArrayOutput> {
    let ax = match axis {
        Some(a) => Some(parse_js_integer(a, "axis")?),
        None => None,
    };
    sort::argsort(&a.inner, ax)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Binary search in a sorted 1-D array.
#[napi(js_name = "searchsorted", ts_return_type = "NdArray")]
pub fn searchsorted_array(a: &NdArray, v: &NdArray, side: Option<String>) -> Result<ArrayOutput> {
    let side_str = side.as_deref().unwrap_or("left");
    sort::searchsorted(&a.inner, &v.inner, side_str)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// ---------------------------------------------------------------------------
// Concatenation and stacking РІР‚вЂќ P2-E
// ---------------------------------------------------------------------------

/// Concatenate arrays along an existing axis.
#[napi(js_name = "concatenate", ts_return_type = "NdArray")]
pub fn concatenate_arrays(arrays: Vec<&NdArray>, axis: Option<f64>) -> Result<ArrayOutput> {
    if arrays.is_empty() {
        return Err(Error::from_reason(
            "need at least one array to concatenate".to_string(),
        ));
    }
    let axis_isize = parse_js_integer(axis.unwrap_or(0.0), "axis")?;
    let axis = normalize_axis(axis_isize, arrays[0].inner.ndim())?;
    let inner_refs: Vec<&CoreNdArray> = arrays.iter().map(|a| &a.inner).collect();
    concat::concatenate(&inner_refs, axis)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Stack arrays along a new axis.
#[napi(js_name = "stack", ts_return_type = "NdArray")]
pub fn stack_arrays(arrays: Vec<&NdArray>, axis: Option<f64>) -> Result<ArrayOutput> {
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
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Vertical stack (row-wise concatenation).
#[napi(js_name = "vstack", ts_return_type = "NdArray")]
pub fn vstack_arrays(arrays: Vec<&NdArray>) -> Result<ArrayOutput> {
    let inner_refs: Vec<&CoreNdArray> = arrays.iter().map(|a| &a.inner).collect();
    concat::vstack(&inner_refs)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Horizontal stack (column-wise concatenation).
#[napi(js_name = "hstack", ts_return_type = "NdArray")]
pub fn hstack_arrays(arrays: Vec<&NdArray>) -> Result<ArrayOutput> {
    let inner_refs: Vec<&CoreNdArray> = arrays.iter().map(|a| &a.inner).collect();
    concat::hstack(&inner_refs)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Split an array into sub-arrays at given indices along an axis.
#[napi(js_name = "split", ts_return_type = "Array<NdArray>")]
pub fn split_array(a: &NdArray, indices: Vec<f64>, axis: Option<f64>) -> Result<Vec<ArrayOutput>> {
    let axis_isize = parse_js_integer(axis.unwrap_or(0.0), "axis")?;
    let axis = normalize_axis(axis_isize, a.inner.ndim())?;
    let indices_usize = parse_js_nonnegative_indices(indices, "indices")?;
    concat::split(&a.inner, &indices_usize, axis)
        .map(|arrs| {
            arrs.into_iter()
                .map(|arr| ArrayOutput { inner: arr })
                .collect()
        })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Split an array into equal sections along an axis.
#[napi(js_name = "splitEqual", ts_return_type = "Array<NdArray>")]
pub fn split_equal_array(
    a: &NdArray,
    sections: f64,
    axis: Option<f64>,
) -> Result<Vec<ArrayOutput>> {
    let axis_isize = parse_js_integer(axis.unwrap_or(0.0), "axis")?;
    let axis = normalize_axis(axis_isize, a.inner.ndim())?;
    let sections = parse_js_nonnegative_usize(sections, "sections")?;
    concat::split_equal(&a.inner, sections, axis)
        .map(|arrs| {
            arrs.into_iter()
                .map(|arr| ArrayOutput { inner: arr })
                .collect()
        })
        .map_err(|e| Error::from_reason(e.to_string()))
}

// ---------------------------------------------------------------------------
// Linear algebra РІР‚вЂќ P2-A: solve, inv, det, norm, svd, qr, cholesky, etc.
// ---------------------------------------------------------------------------

/// Solve a linear system Ax = b.
#[napi(js_name = "linalgSolve", ts_return_type = "NdArray")]
pub fn linalg_solve(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    linalg::solve(&a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Compute the matrix inverse.
#[napi(js_name = "linalgInv", ts_return_type = "NdArray")]
pub fn linalg_inv(a: &NdArray) -> Result<ArrayOutput> {
    linalg::inv(&a.inner)
        .map(|arr| ArrayOutput { inner: arr })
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
#[napi(js_name = "linalgSvd", ts_return_type = "Array<NdArray>")]
pub fn linalg_svd(a: &NdArray) -> Result<Vec<ArrayOutput>> {
    let (u, s, vh) = linalg::svd(&a.inner).map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(vec![
        ArrayOutput { inner: u },
        ArrayOutput { inner: s },
        ArrayOutput { inner: vh },
    ])
}

/// QR decomposition. Returns [q, r].
#[napi(js_name = "linalgQr", ts_return_type = "Array<NdArray>")]
pub fn linalg_qr(a: &NdArray) -> Result<Vec<ArrayOutput>> {
    let (q, r) = linalg::qr(&a.inner).map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(vec![ArrayOutput { inner: q }, ArrayOutput { inner: r }])
}

#[napi(js_name = "percentileVector", ts_return_type = "NdArray")]
pub fn percentile_vector(
    data: Float64Array,
    levels: Vec<f64>,
    keep: bool,
    list: bool,
) -> Result<ArrayOutput> {
    let mut values = try_vec_with_capacity(data.len(), "percentile snapshot")?;
    values.extend_from_slice(data.as_ref());
    stats::percentile_vector(values, &levels, keep, list)
        .map(|inner| ArrayOutput { inner })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Linear percentiles over all values or one axis.
#[napi(js_name = "linearPercentile", ts_return_type = "NdArray")]
pub fn linear_percentile(
    a: &NdArray,
    levels: Vec<f64>,
    axis: i32,
    keep: bool,
    list: bool,
) -> Result<ArrayOutput> {
    stats::percentile(
        &a.inner,
        &levels,
        (axis != -1).then_some(axis as usize),
        keep,
        list,
    )
    .map(|arr| ArrayOutput { inner: arr })
    .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "filterRealFrame", strict)]
pub fn filter_real_frame(
    samples: Float64Array,
    gain: &NdArray,
    output: napi::JsArrayBuffer,
    byte_offset: f64,
) -> Result<()> {
    let n = samples.len();
    let start = parse_js_nonnegative_usize(byte_offset, "byteOffset")?;
    if !(1..=65536).contains(&n) || output.is_detached()? || !start.is_multiple_of(8) {
        return Err(Error::from_reason("invalid filter destination"));
    }
    let end = start
        .checked_add(n * 8)
        .ok_or_else(|| Error::from_reason("filter destination overflow"))?;
    let mut buffer = output.into_value()?;
    // Check raw calls before taking any exclusive destination borrow.
    let bytes: &[u8] = buffer.as_ref();
    let input = bytemuck::cast_slice::<f64, u8>(samples.as_ref()).as_ptr_range();
    let out = bytes.as_ptr_range();
    if input.start < out.end && out.start < input.end {
        return Err(Error::from_reason("filter requires separate buffers"));
    }
    let destination = buffer
        .as_mut()
        .get_mut(start..end)
        .ok_or_else(|| Error::from_reason("filter destination out of bounds"))?;
    core_fft::filter_real_frame_into(samples.as_ref(), &gain.inner, destination)
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "inverseRealSpectrum", ts_return_type = "NdArray")]
pub fn inverse_real_spectrum(real: &NdArray, imag: &NdArray, length: f64) -> Result<ArrayOutput> {
    core_fft::inverse_real_spectrum(&real.inner, &imag.inner, length)
        .map(|inner| ArrayOutput { inner })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Nonnegative frequencies of a real vector.
#[napi(js_name = "realSpectrum", ts_return_type = "Array<NdArray>")]
pub fn real_spectrum(real: &NdArray) -> Result<Vec<ArrayOutput>> {
    let (r, i) =
        core_fft::real_spectrum(&real.inner).map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(vec![ArrayOutput { inner: r }, ArrayOutput { inner: i }])
}

#[napi(js_name = "fourierTransform", ts_return_type = "Array<NdArray>")]
pub fn fourier_transform(
    real: &NdArray,
    imag: &NdArray,
    complex: bool,
    inverse: bool,
) -> Result<Vec<ArrayOutput>> {
    let (r, i) = core_fft::transform(&real.inner, complex.then_some(&imag.inner), inverse)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(vec![ArrayOutput { inner: r }, ArrayOutput { inner: i }])
}

#[napi(js_name = "linalgCorrcoef", ts_return_type = "NdArray")]
pub fn linalg_corrcoef(a: &NdArray) -> Result<ArrayOutput> {
    linalg::corrcoef(&a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Sample covariance of feature columns.
#[napi(js_name = "linalgCov", ts_return_type = "NdArray")]
pub fn linalg_cov(a: &NdArray) -> Result<ArrayOutput> {
    linalg::cov(&a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Cholesky decomposition. Returns lower-triangular matrix L.
#[napi(js_name = "linalgCholesky", ts_return_type = "NdArray")]
pub fn linalg_cholesky(a: &NdArray) -> Result<ArrayOutput> {
    linalg::cholesky(&a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Least-squares solution to Ax = b.
#[napi(js_name = "linalgLstsqDiagnostics", ts_return_type = "NdArray")]
pub fn linalg_lstsq_diagnostics(
    a: &NdArray,
    b: &NdArray,
    mut report: Float64Array,
) -> Result<ArrayOutput> {
    linalg::lstsq_diagnostics(&a.inner, &b.inner, report.as_mut())
        .map(|inner| ArrayOutput { inner })
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "linalgLstsq", ts_return_type = "NdArray")]
pub fn linalg_lstsq(a: &NdArray, b: &NdArray) -> Result<ArrayOutput> {
    linalg::lstsq(&a.inner, &b.inner)
        .map(|arr| ArrayOutput { inner: arr })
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
#[napi(js_name = "linalgPinv", ts_return_type = "NdArray")]
pub fn linalg_pinv(a: &NdArray) -> Result<ArrayOutput> {
    linalg::pinv(&a.inner)
        .map(|arr| ArrayOutput { inner: arr })
        .map_err(|e| Error::from_reason(e.to_string()))
}

/// Complex eigenvalues of a real square matrix.
///
/// Returns `[valuesReal, valuesImag]`, both float64 arrays of shape `[n]`.
#[napi(js_name = "linalgEigvalsComplex", ts_return_type = "Array<NdArray>")]
pub fn linalg_eigvals_complex(a: &NdArray) -> Result<Vec<ArrayOutput>> {
    let (values_real, values_imag) =
        linalg::eigvals_complex(&a.inner).map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(vec![
        ArrayOutput { inner: values_real },
        ArrayOutput { inner: values_imag },
    ])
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
    if value.abs() > 9_007_199_254_740_991.0 {
        return Err(Error::from_reason(format!(
            "{field} must be a safe integer, got {value}"
        )));
    }
    if value < i32::MIN as f64 || value > i32::MAX as f64 {
        return Err(Error::from_reason(format!(
            "{field} is outside the cross-backend integer range: {value}"
        )));
    }
    Ok(value as isize)
}

fn parse_js_nonnegative_usize(value: f64, field: &str) -> Result<usize> {
    let parsed = parse_js_integer(value, field)?;
    usize::try_from(parsed)
        .map_err(|_| Error::from_reason(format!("{field} must be non-negative, got {value}")))
}

fn parse_optional_nonnegative_usize(value: Option<f64>, field: &str) -> Result<Option<usize>> {
    value
        .map(|value| parse_js_nonnegative_usize(value, field))
        .transpose()
}

fn parse_optional_js_integer(value: Option<f64>, field: &str) -> Result<Option<isize>> {
    value
        .map(|value| parse_js_integer(value, field))
        .transpose()
}

fn parse_js_nonnegative_indices(values: Vec<f64>, field: &str) -> Result<Vec<usize>> {
    values
        .into_iter()
        .enumerate()
        .map(|(index, value)| parse_js_nonnegative_usize(value, &format!("{field}[{index}]")))
        .collect()
}

fn parse_js_shape(shape: Vec<f64>, context: &str) -> Result<Vec<usize>> {
    shape
        .into_iter()
        .enumerate()
        .map(|(index, value)| {
            let field = format!("{context}[{index}]");
            let dimension = parse_js_nonnegative_usize(value, &field)?;
            if dimension > MAX_CROSS_BACKEND_DIMENSION {
                return Err(Error::from_reason(format!(
                    "{field} exceeds the cross-backend dimension limit of {}",
                    MAX_CROSS_BACKEND_DIMENSION
                )));
            }
            Ok(dimension)
        })
        .collect()
}

fn parse_js_reshape_shape(shape: Vec<f64>) -> Result<Vec<isize>> {
    shape
        .into_iter()
        .enumerate()
        .map(|(index, value)| {
            let parsed = parse_js_integer(value, &format!("shape[{index}]"))?;
            if parsed < -1 {
                return Err(Error::from_reason(format!(
                    "shape[{index}] must be -1 or non-negative, got {value}"
                )));
            }
            if parsed > i32::MAX as isize {
                return Err(Error::from_reason(format!(
                    "shape[{index}] exceeds the cross-backend dimension limit of {}",
                    i32::MAX
                )));
            }
            Ok(parsed)
        })
        .collect()
}

fn parse_js_integer_indexed(value: f64, field: &str, index: usize) -> Result<isize> {
    parse_js_integer(value, &format!("{field}[{index}]"))
}

fn parse_axis_argument(axis: Either<f64, Vec<f64>>, ndim: usize) -> Result<Vec<usize>> {
    match axis {
        Either::A(single) => {
            let axis_isize = parse_js_integer(single, "axis")?;
            Ok(vec![normalize_axis(axis_isize, ndim)?])
        }
        Either::B(list) => {
            let mut out = Vec::with_capacity(list.len());
            for (i, value) in list.iter().enumerate() {
                let axis_isize = parse_js_integer_indexed(*value, "axis", i)?;
                out.push(normalize_axis(axis_isize, ndim)?);
            }
            Ok(out)
        }
    }
}

fn normalize_axis(axis: isize, ndim: usize) -> Result<usize> {
    let ndim_isize = isize::try_from(ndim)
        .map_err(|_| Error::from_reason("array rank exceeds isize::MAX".to_string()))?;
    let normalized = if axis < 0 { axis + ndim_isize } else { axis };
    if normalized < 0 || normalized >= ndim_isize {
        return Err(Error::from_reason(format!(
            "axis {axis} is out of bounds for array of dimension {ndim}"
        )));
    }
    Ok(normalized as usize)
}

// ---------------------------------------------------------------------------
// 5.1 native kernels for JS hot paths
// ---------------------------------------------------------------------------

fn c_strides(shape: &[usize]) -> Result<Vec<usize>> {
    checked_shape_size(shape, "kernel strides").map_err(|e| Error::from_reason(e.to_string()))?;
    if shape.is_empty() {
        return Ok(Vec::new());
    }
    let mut out = vec![0usize; shape.len()];
    let mut stride = 1usize;
    for i in (0..shape.len()).rev() {
        out[i] = stride;
        stride = stride
            .checked_mul(shape[i])
            .ok_or_else(|| Error::from_reason("kernel C-order stride overflow".to_string()))?;
    }
    Ok(out)
}

fn unflatten_index(mut flat: usize, shape: &[usize]) -> Vec<usize> {
    if shape.is_empty() {
        return Vec::new();
    }
    let mut out = vec![0usize; shape.len()];
    for i in (0..shape.len()).rev() {
        let dim = shape[i];
        if dim == 0 {
            out[i] = 0;
        } else {
            out[i] = flat % dim;
            flat /= dim;
        }
    }
    out
}

fn parse_index_mode(mode: Option<String>) -> Result<&'static str> {
    match mode.as_deref().unwrap_or("raise") {
        "raise" => Ok("raise"),
        "wrap" => Ok("wrap"),
        "clip" => Ok("clip"),
        other => Err(Error::from_reason(format!(
            "mode must be 'raise', 'wrap', or 'clip', got '{other}'"
        ))),
    }
}

fn parse_order(order: Option<String>) -> Result<&'static str> {
    match order.as_deref().unwrap_or("C") {
        "C" => Ok("C"),
        "F" => Ok("F"),
        other => Err(Error::from_reason(format!(
            "order must be 'C' or 'F', got '{other}'"
        ))),
    }
}

const KERNEL_SMALL_ARRAY_FALLBACK_THRESHOLD: usize = 32;

fn decode_f64_at(buf: &[u8], offset: usize) -> Result<f64> {
    let end = offset.checked_add(8).ok_or_else(|| {
        Error::from_reason("byte offset overflow while decoding float64 kernel input".to_string())
    })?;
    let bytes = buf.get(offset..end).ok_or_else(|| {
        Error::from_reason("out-of-bounds read while decoding float64 kernel input".to_string())
    })?;
    let mut arr = [0u8; 8];
    arr.copy_from_slice(bytes);
    Ok(f64::from_ne_bytes(arr))
}

fn decode_f32_at(buf: &[u8], offset: usize) -> Result<f64> {
    let end = offset.checked_add(4).ok_or_else(|| {
        Error::from_reason("byte offset overflow while decoding float32 kernel input".to_string())
    })?;
    let bytes = buf.get(offset..end).ok_or_else(|| {
        Error::from_reason("out-of-bounds read while decoding float32 kernel input".to_string())
    })?;
    let mut arr = [0u8; 4];
    arr.copy_from_slice(bytes);
    Ok(f32::from_ne_bytes(arr) as f64)
}

fn decode_i32_at(buf: &[u8], offset: usize) -> Result<f64> {
    let end = offset.checked_add(4).ok_or_else(|| {
        Error::from_reason("byte offset overflow while decoding int32 kernel input".to_string())
    })?;
    let bytes = buf.get(offset..end).ok_or_else(|| {
        Error::from_reason("out-of-bounds read while decoding int32 kernel input".to_string())
    })?;
    let mut arr = [0u8; 4];
    arr.copy_from_slice(bytes);
    Ok(i32::from_ne_bytes(arr) as f64)
}

fn increment_indices_c_order(indices: &mut [usize], shape: &[usize]) {
    if shape.is_empty() {
        return;
    }
    for d in (0..shape.len()).rev() {
        indices[d] += 1;
        if indices[d] < shape[d] {
            break;
        }
        indices[d] = 0;
    }
}

fn byte_offset_for_indices(base: isize, strides: &[isize], indices: &[usize]) -> Result<usize> {
    let mut off = base;
    for (idx, stride) in indices.iter().zip(strides.iter()) {
        let idx_isize = isize::try_from(*idx)
            .map_err(|_| Error::from_reason("index conversion overflow".to_string()))?;
        let delta = idx_isize
            .checked_mul(*stride)
            .ok_or_else(|| Error::from_reason("stride multiplication overflow".to_string()))?;
        off = off
            .checked_add(delta)
            .ok_or_else(|| Error::from_reason("stride offset addition overflow".to_string()))?;
    }
    usize::try_from(off).map_err(|_| {
        Error::from_reason("negative byte offset while traversing strided kernel input".to_string())
    })
}

fn collect_c_contiguous_specialized_f64(a: &CoreNdArray) -> Option<Result<Vec<f64>>> {
    if !a.is_c_contiguous() {
        return None;
    }
    let size = a.size();
    let itemsize = a.dtype().itemsize();
    let start = a.offset();
    let end = start.checked_add(size.checked_mul(itemsize)?);
    let buf = a.snapshot_buffer();
    let end = end?;
    if end > buf.len() {
        return Some(Err(Error::from_reason(
            "out-of-bounds contiguous kernel read".to_string(),
        )));
    }

    let mut out = match try_vec_with_capacity(size, "kernel input conversion") {
        Ok(out) => out,
        Err(error) => return Some(Err(error)),
    };
    match a.dtype() {
        DType::Float64 => {
            for i in 0..size {
                let off = match i.checked_mul(8).and_then(|delta| start.checked_add(delta)) {
                    Some(off) => off,
                    None => {
                        return Some(Err(Error::from_reason(
                            "kernel input conversion: float64 byte offset overflow".to_string(),
                        )))
                    }
                };
                match decode_f64_at(&buf, off) {
                    Ok(v) => out.push(v),
                    Err(e) => return Some(Err(e)),
                }
            }
        }
        DType::Float32 => {
            for i in 0..size {
                let off = match i.checked_mul(4).and_then(|delta| start.checked_add(delta)) {
                    Some(off) => off,
                    None => {
                        return Some(Err(Error::from_reason(
                            "kernel input conversion: float32 byte offset overflow".to_string(),
                        )))
                    }
                };
                match decode_f32_at(&buf, off) {
                    Ok(v) => out.push(v),
                    Err(e) => return Some(Err(e)),
                }
            }
        }
        DType::Int32 => {
            for i in 0..size {
                let off = match i.checked_mul(4).and_then(|delta| start.checked_add(delta)) {
                    Some(off) => off,
                    None => {
                        return Some(Err(Error::from_reason(
                            "kernel input conversion: int32 byte offset overflow".to_string(),
                        )))
                    }
                };
                match decode_i32_at(&buf, off) {
                    Ok(v) => out.push(v),
                    Err(e) => return Some(Err(e)),
                }
            }
        }
        _ => return None,
    }
    Some(Ok(out))
}

fn collect_strided_specialized_f64(a: &CoreNdArray) -> Option<Result<Vec<f64>>> {
    match a.dtype() {
        DType::Float64 | DType::Float32 | DType::Int32 => {}
        _ => return None,
    }

    let shape = a.shape();
    let size = a.size();
    let buf = a.snapshot_buffer();
    let strides = a.strides_bytes();
    let base = match isize::try_from(a.offset()) {
        Ok(v) => v,
        Err(_) => return None,
    };

    if shape.is_empty() {
        let out = match a.dtype() {
            DType::Float64 => decode_f64_at(&buf, a.offset()).map(|v| vec![v]),
            DType::Float32 => decode_f32_at(&buf, a.offset()).map(|v| vec![v]),
            DType::Int32 => decode_i32_at(&buf, a.offset()).map(|v| vec![v]),
            _ => unreachable!(),
        };
        return out.ok().map(Ok);
    }

    let mut out = Vec::with_capacity(size);
    let mut indices = vec![0usize; shape.len()];
    for _ in 0..size {
        let off = match byte_offset_for_indices(base, strides, &indices) {
            Ok(v) => v,
            Err(_) => return None,
        };

        let decoded = match a.dtype() {
            DType::Float64 => decode_f64_at(&buf, off),
            DType::Float32 => decode_f32_at(&buf, off),
            DType::Int32 => decode_i32_at(&buf, off),
            _ => unreachable!(),
        };
        match decoded {
            Ok(v) => out.push(v),
            Err(_) => return None,
        }

        increment_indices_c_order(&mut indices, shape);
    }

    Some(Ok(out))
}

fn collect_kernel_input_f64(a: &CoreNdArray) -> Result<Vec<f64>> {
    // Small-array fallback: skip specialization setup and delegate to the
    // generic core decoder, which is already low-overhead at this scale.
    if a.size() <= KERNEL_SMALL_ARRAY_FALLBACK_THRESHOLD {
        return a
            .to_f64_vec()
            .map_err(|e| Error::from_reason(e.to_string()));
    }

    // C-contiguous dtype-specialized fast path.
    if let Some(out) = collect_c_contiguous_specialized_f64(a) {
        return out;
    }

    // Strided/F-contiguous dtype-specialized path.
    if let Some(out) = collect_strided_specialized_f64(a) {
        return out;
    }

    // Generic fallback for remaining dtypes/layouts.
    a.to_f64_vec()
        .map_err(|e| Error::from_reason(e.to_string()))
}

fn kernel_input_f64_slice_or_vec(a: &CoreNdArray) -> Result<Vec<f64>> {
    collect_kernel_input_f64(a)
}

fn quantile_1d(values: &[f64], q: f64, ignore_nan: bool) -> Result<f64> {
    if q.is_nan() || !(0.0..=1.0).contains(&q) {
        return Err(Error::from_reason(format!(
            "quantile q must be in [0, 1], got {q}"
        )));
    }
    let mut sorted: Vec<f64> = if ignore_nan {
        values.iter().copied().filter(|v| !v.is_nan()).collect()
    } else {
        values.to_vec()
    };
    if sorted.is_empty() {
        return Ok(f64::NAN);
    }
    sorted.sort_by(|a, b| a.total_cmp(b));
    let pos = (sorted.len() as f64 - 1.0) * q;
    let lo = pos.floor() as usize;
    let hi = pos.ceil() as usize;
    if lo == hi {
        return Ok(sorted[lo]);
    }
    let t = pos - lo as f64;
    Ok(sorted[lo] * (1.0 - t) + sorted[hi] * t)
}

fn quantile_all_core(a: &CoreNdArray, q: &[f64], ignore_nan: bool) -> Result<CoreNdArray> {
    let src = collect_kernel_input_f64(a)?;
    let mut out = Vec::with_capacity(q.len());
    for &qq in q {
        out.push(quantile_1d(&src, qq, ignore_nan)?);
    }
    CoreNdArray::from_f64_vec_owned(out, &[q.len()], DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))
}

fn quantile_axis_core(
    a: &CoreNdArray,
    q: &[f64],
    axis: usize,
    ignore_nan: bool,
) -> Result<CoreNdArray> {
    let shape = a.shape();
    let ndim = shape.len();
    let axis_len = shape[axis];
    let outer_shape: Vec<usize> = shape
        .iter()
        .enumerate()
        .filter_map(|(i, &d)| if i == axis { None } else { Some(d) })
        .collect();
    let outer_size = checked_shape_size(&outer_shape, "quantile output")
        .map_err(|e| Error::from_reason(e.to_string()))?;
    let mut out_shape = Vec::with_capacity(outer_shape.len() + 1);
    out_shape.push(q.len());
    out_shape.extend_from_slice(&outer_shape);
    let out_size = checked_shape_size(&out_shape, "quantile output")
        .map_err(|e| Error::from_reason(e.to_string()))?;
    let mut out = try_zeroed_f64_vec(out_size, "quantile output")?;
    let src = collect_kernel_input_f64(a)?;
    let strides = c_strides(shape)?;

    for outer_flat in 0..outer_size {
        let outer_idx = unflatten_index(outer_flat, &outer_shape);
        let mut vals = try_vec_with_capacity(axis_len, "quantile axis values")?;
        for k in 0..axis_len {
            let mut full = vec![0usize; ndim];
            let mut oi = 0usize;
            #[allow(clippy::needless_range_loop)]
            for d in 0..ndim {
                if d == axis {
                    full[d] = k;
                } else {
                    full[d] = outer_idx[oi];
                    oi += 1;
                }
            }
            let mut flat = 0usize;
            for d in 0..ndim {
                let delta = full[d].checked_mul(strides[d]).ok_or_else(|| {
                    Error::from_reason("quantile: flat index multiplication overflow".to_string())
                })?;
                flat = flat.checked_add(delta).ok_or_else(|| {
                    Error::from_reason("quantile: flat index addition overflow".to_string())
                })?;
            }
            vals.push(src[flat]);
        }
        for (qi, &qq) in q.iter().enumerate() {
            out[qi * outer_size + outer_flat] = quantile_1d(&vals, qq, ignore_nan)?;
        }
    }

    CoreNdArray::from_f64_vec_owned(out, &out_shape, DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi(js_name = "kernelQuantileAll", ts_return_type = "NdArray")]
pub fn kernel_quantile_all(
    a: &NdArray,
    q: Vec<f64>,
    ignore_nan: Option<bool>,
) -> Result<ArrayOutput> {
    let arr = quantile_all_core(&a.inner, &q, ignore_nan.unwrap_or(false))?;
    Ok(ArrayOutput { inner: arr })
}

#[napi(js_name = "kernelQuantileAxis", ts_return_type = "NdArray")]
pub fn kernel_quantile_axis(
    a: &NdArray,
    q: Vec<f64>,
    axis: f64,
    ignore_nan: Option<bool>,
) -> Result<ArrayOutput> {
    let axis_isize = parse_js_integer(axis, "axis")?;
    let ax = normalize_axis(axis_isize, a.inner.ndim())?;
    let arr = quantile_axis_core(&a.inner, &q, ax, ignore_nan.unwrap_or(false))?;
    Ok(ArrayOutput { inner: arr })
}

#[napi(js_name = "kernelHistogramFromEdges", ts_return_type = "NdArray")]
pub fn kernel_histogram_from_edges(a: &NdArray, edges: Vec<f64>) -> Result<ArrayOutput> {
    if edges.len() < 2 {
        return Err(Error::from_reason(
            "bins array must have at least two edges".to_string(),
        ));
    }
    let src = collect_kernel_input_f64(&a.inner)?;
    let mut counts = vec![0.0; edges.len() - 1];
    let first = edges[0];
    let last = edges[edges.len() - 1];

    for &v in &src {
        if !v.is_finite() || v < first || v > last {
            continue;
        }
        if v == last {
            let tail = counts.len() - 1;
            counts[tail] += 1.0;
            continue;
        }
        let mut lo = 0usize;
        let mut hi = edges.len() - 1;
        while lo + 1 < hi {
            let mid = (lo + hi) >> 1;
            if v >= edges[mid] {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        counts[lo] += 1.0;
    }

    let out = CoreNdArray::from_f64_vec_owned(counts, &[edges.len() - 1], DType::Int32)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(ArrayOutput { inner: out })
}

fn normalize_ravel_index(v: isize, dim: usize, mode: &str) -> Result<usize> {
    if dim == 0 {
        return Err(Error::from_reason(
            "dims entries must be positive for ravel_multi_index".to_string(),
        ));
    }
    let dim_i = dim as isize;
    match mode {
        "wrap" => Ok(v.rem_euclid(dim_i) as usize),
        "clip" => Ok(v.clamp(0, dim_i - 1) as usize),
        _ => {
            if v < 0 || v >= dim_i {
                Err(Error::from_reason(format!(
                    "invalid entry in coordinates array ({v})"
                )))
            } else {
                Ok(v as usize)
            }
        }
    }
}

#[napi(js_name = "kernelRavelMultiIndex", ts_return_type = "NdArray")]
pub fn kernel_ravel_multi_index(
    coords: Vec<Vec<f64>>,
    dims: Vec<f64>,
    mode: Option<String>,
    order: Option<String>,
) -> Result<ArrayOutput> {
    let dims_usize = parse_js_shape(dims, "dims")?;
    checked_nbytes(&dims_usize, 1, "ravel_multi_index dimensions")
        .map_err(|e| Error::from_reason(e.to_string()))?;
    if coords.len() != dims_usize.len() {
        return Err(Error::from_reason(
            "parameter multi_index must provide one index array per dimension".to_string(),
        ));
    }
    let n = coords.first().map_or(0, Vec::len);
    for c in &coords {
        if c.len() != n {
            return Err(Error::from_reason(
                "all coordinate arrays must have the same length".to_string(),
            ));
        }
    }
    let m = parse_index_mode(mode)?;
    let ord = parse_order(order)?;
    let strides = if ord == "C" {
        c_strides(&dims_usize)?
    } else {
        checked_shape_size(&dims_usize, "ravel_multi_index")
            .map_err(|e| Error::from_reason(e.to_string()))?;
        let mut strides = Vec::with_capacity(dims_usize.len());
        let mut stride = 1usize;
        for &dim in &dims_usize {
            strides.push(stride);
            stride = stride.checked_mul(dim).ok_or_else(|| {
                Error::from_reason("ravel_multi_index: F-order stride overflow".to_string())
            })?;
        }
        strides
    };
    let mut out = try_zeroed_f64_vec(n, "ravel_multi_index output")?;
    for i in 0..n {
        let mut flat = 0usize;
        for d in 0..dims_usize.len() {
            let raw = parse_js_integer(coords[d][i], &format!("coordinates[{d}][{i}]"))?;
            let coord = normalize_ravel_index(raw, dims_usize[d], m)?;
            let delta = coord.checked_mul(strides[d]).ok_or_else(|| {
                Error::from_reason("ravel_multi_index: coordinate offset overflow".to_string())
            })?;
            flat = flat.checked_add(delta).ok_or_else(|| {
                Error::from_reason("ravel_multi_index: flat index overflow".to_string())
            })?;
        }
        out[i] = flat as f64;
    }
    let arr = CoreNdArray::from_f64_vec_owned(out, &[n], DType::Int32)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(ArrayOutput { inner: arr })
}

#[napi(js_name = "kernelUnravelIndex", ts_return_type = "Array<NdArray>")]
pub fn kernel_unravel_index(
    indices: Vec<f64>,
    dims: Vec<f64>,
    order: Option<String>,
) -> Result<Vec<ArrayOutput>> {
    let dims_usize = parse_js_shape(dims, "dims")?;
    let total = checked_shape_size(&dims_usize, "unravel_index dimensions")
        .map_err(|e| Error::from_reason(e.to_string()))?;
    checked_nbytes(&dims_usize, 1, "unravel_index dimensions")
        .map_err(|e| Error::from_reason(e.to_string()))?;
    let ord = parse_order(order)?;
    let coord_count =
        checked_shape_size(&[dims_usize.len(), indices.len()], "unravel_index output")
            .map_err(|e| Error::from_reason(e.to_string()))?;
    checked_nbytes(&[coord_count], 8, "unravel_index output")
        .map_err(|e| Error::from_reason(e.to_string()))?;
    let mut coords = Vec::with_capacity(dims_usize.len());
    for _ in 0..dims_usize.len() {
        coords.push(try_zeroed_f64_vec(indices.len(), "unravel_index output")?);
    }
    for (i, raw) in indices.iter().enumerate() {
        let mut v = parse_js_integer_indexed(*raw, "indices", i)?;
        if v < 0 || v as usize >= total {
            return Err(Error::from_reason(format!(
                "index {} is out of bounds for array with size {total}",
                raw.trunc()
            )));
        }
        if ord == "C" {
            for d in (0..dims_usize.len()).rev() {
                let dim = dims_usize[d] as isize;
                coords[d][i] = (v % dim) as f64;
                v /= dim;
            }
        } else {
            for d in 0..dims_usize.len() {
                let dim = dims_usize[d] as isize;
                coords[d][i] = (v % dim) as f64;
                v /= dim;
            }
        }
    }
    let mut out = Vec::with_capacity(coords.len());
    for c in coords {
        let arr = CoreNdArray::from_f64_vec_owned(c, &[indices.len()], DType::Int32)
            .map_err(|e| Error::from_reason(e.to_string()))?;
        out.push(ArrayOutput { inner: arr });
    }
    Ok(out)
}

#[napi(js_name = "kernelVdot")]
pub fn kernel_vdot(a: &NdArray, b: &NdArray) -> Result<f64> {
    let av = collect_kernel_input_f64(&a.inner)?;
    let bv = collect_kernel_input_f64(&b.inner)?;
    if av.len() != bv.len() {
        return Err(Error::from_reason(format!(
            "vdot requires vectors of the same length, got {} and {}",
            av.len(),
            bv.len()
        )));
    }
    let mut acc = 0.0;
    for i in 0..av.len() {
        acc += av[i] * bv[i];
    }
    Ok(acc)
}

#[napi(js_name = "kernelFma", ts_return_type = "NdArray")]
pub fn kernel_fma(a: &NdArray, b: &NdArray, c: &NdArray) -> Result<ArrayOutput> {
    if a.inner.shape() != b.inner.shape() || a.inner.shape() != c.inner.shape() {
        return Err(Error::from_reason(format!(
            "kernelFma requires matching shapes, got a={}, b={}, c={}",
            format_shape(a.inner.shape()),
            format_shape(b.inner.shape()),
            format_shape(c.inner.shape())
        )));
    }

    let av = collect_kernel_input_f64(&a.inner)?;
    let bv = collect_kernel_input_f64(&b.inner)?;
    let cv = collect_kernel_input_f64(&c.inner)?;
    if av.len() != bv.len() || av.len() != cv.len() {
        return Err(Error::from_reason(format!(
            "kernelFma requires equal element counts, got a={}, b={}, c={}",
            av.len(),
            bv.len(),
            cv.len()
        )));
    }

    let out = fma_f64_contiguous(&av, &bv, &cv);

    let out_arr = CoreNdArray::from_f64_vec_owned(out, a.inner.shape(), DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(ArrayOutput { inner: out_arr })
}

#[napi(js_name = "kernelVecdot", ts_return_type = "NdArray")]
pub fn kernel_vecdot(a: &NdArray, b: &NdArray, axis: f64) -> Result<ArrayOutput> {
    let ax_a = normalize_axis(parse_js_integer(axis, "axis")?, a.inner.ndim())?;
    let ax_b = normalize_axis(parse_js_integer(axis, "axis")?, b.inner.ndim())?;
    let shape_a = a.inner.shape();
    let shape_b = b.inner.shape();
    if shape_a[ax_a] != shape_b[ax_b] {
        return Err(Error::from_reason(format!(
            "vecdot: axis dimensions must match, got {} and {}",
            shape_a[ax_a], shape_b[ax_b]
        )));
    }
    let rem_a: Vec<usize> = shape_a
        .iter()
        .enumerate()
        .filter_map(|(i, &d)| if i == ax_a { None } else { Some(d) })
        .collect();
    let rem_b: Vec<usize> = shape_b
        .iter()
        .enumerate()
        .filter_map(|(i, &d)| if i == ax_b { None } else { Some(d) })
        .collect();
    if rem_a != rem_b {
        return Err(Error::from_reason(
            "vecdot currently requires broadcast-equal non-contracted dimensions".to_string(),
        ));
    }
    let outer = checked_shape_size(&rem_a, "vecdot output")
        .map_err(|e| Error::from_reason(e.to_string()))?;
    let k = shape_a[ax_a];
    let av = collect_kernel_input_f64(&a.inner)?;
    let bv = collect_kernel_input_f64(&b.inner)?;
    let sa = c_strides(shape_a)?;
    let sb = c_strides(shape_b)?;
    let mut out = try_zeroed_f64_vec(outer, "vecdot output")?;
    #[allow(clippy::needless_range_loop)]
    for o in 0..outer {
        let ridx = unflatten_index(o, &rem_a);
        let mut acc = 0.0;
        for i in 0..k {
            let mut ia = vec![0usize; shape_a.len()];
            let mut ib = vec![0usize; shape_b.len()];
            let mut rp = 0usize;
            for d in 0..shape_a.len() {
                if d == ax_a {
                    ia[d] = i;
                } else {
                    ia[d] = ridx[rp];
                    rp += 1;
                }
            }
            rp = 0;
            for d in 0..shape_b.len() {
                if d == ax_b {
                    ib[d] = i;
                } else {
                    ib[d] = ridx[rp];
                    rp += 1;
                }
            }
            let mut fa = 0usize;
            for d in 0..shape_a.len() {
                let delta = ia[d].checked_mul(sa[d]).ok_or_else(|| {
                    Error::from_reason("vecdot: left flat index overflow".to_string())
                })?;
                fa = fa.checked_add(delta).ok_or_else(|| {
                    Error::from_reason("vecdot: left flat index overflow".to_string())
                })?;
            }
            let mut fb = 0usize;
            for d in 0..shape_b.len() {
                let delta = ib[d].checked_mul(sb[d]).ok_or_else(|| {
                    Error::from_reason("vecdot: right flat index overflow".to_string())
                })?;
                fb = fb.checked_add(delta).ok_or_else(|| {
                    Error::from_reason("vecdot: right flat index overflow".to_string())
                })?;
            }
            acc += av[fa] * bv[fb];
        }
        out[o] = acc;
    }
    let out_shape = if rem_a.is_empty() { Vec::new() } else { rem_a };
    let arr = CoreNdArray::from_f64_vec_owned(out, &out_shape, DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(ArrayOutput { inner: arr })
}

struct KernelRng {
    seed: u32,
    spare: Option<f64>,
}

impl KernelRng {
    fn new(seed: u32, spare: Option<f64>) -> Self {
        let normalized = if seed == 0 { 1 } else { seed };
        Self {
            seed: normalized,
            spare,
        }
    }

    fn next_u32(&mut self) -> u32 {
        self.seed ^= self.seed << 13;
        self.seed ^= self.seed >> 17;
        self.seed ^= self.seed << 5;
        self.seed
    }

    fn next_uniform(&mut self) -> f64 {
        self.next_u32() as f64 / 4_294_967_296.0
    }

    fn next_normal(&mut self) -> f64 {
        if let Some(v) = self.spare.take() {
            return v;
        }
        let u1 = self.next_uniform().max(f64::MIN_POSITIVE);
        let u2 = self.next_uniform();
        let r = (-2.0 * u1.ln()).sqrt();
        let theta = 2.0 * std::f64::consts::PI * u2;
        self.spare = Some(r * theta.sin());
        r * theta.cos()
    }

    fn gamma_variate(&mut self, shape: f64) -> f64 {
        if shape < 1.0 {
            let g = self.gamma_variate(shape + 1.0);
            return g * self.next_uniform().max(f64::MIN_POSITIVE).powf(1.0 / shape);
        }
        let d = shape - 1.0 / 3.0;
        let c = 1.0 / (9.0 * d).sqrt();
        loop {
            let mut x;
            let mut v;
            loop {
                x = self.next_normal();
                v = 1.0 + c * x;
                if v > 0.0 {
                    break;
                }
            }
            v = v * v * v;
            let u = self.next_uniform();
            if u < 1.0 - 0.0331 * (x * x) * (x * x) {
                return d * v;
            }
            if u.ln() < 0.5 * x * x + d * (1.0 - v + v.ln()) {
                return d * v;
            }
        }
    }

    fn state_array(&self) -> Result<ArrayOutput> {
        let spare = self.spare.unwrap_or(f64::NAN);
        let state = CoreNdArray::from_f64_vec(&[self.seed as f64, spare], &[2], DType::Float64)
            .map_err(|e| Error::from_reason(e.to_string()))?;
        Ok(ArrayOutput { inner: state })
    }
}

fn parse_safe_i64(value: f64, field: &str) -> Result<i64> {
    if !value.is_finite() || value.fract() != 0.0 || value.abs() > 9_007_199_254_740_991.0 {
        return Err(Error::from_reason(format!(
            "{field} must be a safe integer, got {value}"
        )));
    }
    Ok(value as i64)
}

fn parse_seed(seed: f64) -> Result<u32> {
    Ok((parse_safe_i64(seed, "seed")? as u32).max(1))
}

fn parse_random_int32_bound(value: f64, field: &str, allow_exclusive_max: bool) -> Result<i64> {
    let parsed = parse_safe_i64(value, field)?;
    let maximum = i64::from(i32::MAX) + i64::from(allow_exclusive_max);
    if parsed < i64::from(i32::MIN) || parsed > maximum {
        return Err(Error::from_reason(format!(
            "{field} is outside the int32 sampling range: {value}"
        )));
    }
    Ok(parsed)
}

#[napi(js_name = "kernelRandomRand", ts_return_type = "Array<NdArray>")]
pub fn kernel_random_rand(
    size: f64,
    seed: f64,
    spare_gaussian: Option<f64>,
) -> Result<Vec<ArrayOutput>> {
    let size = parse_js_nonnegative_usize(size, "size")?;
    let mut rng = KernelRng::new(parse_seed(seed)?, spare_gaussian);
    let mut data = try_zeroed_f64_vec(size, "kernelRandomRand output")?;
    for v in &mut data {
        *v = rng.next_uniform();
    }
    let out = CoreNdArray::from_f64_vec_owned(data, &[size], DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(vec![ArrayOutput { inner: out }, rng.state_array()?])
}

#[napi(js_name = "kernelRandomRandn", ts_return_type = "Array<NdArray>")]
pub fn kernel_random_randn(
    size: f64,
    seed: f64,
    spare_gaussian: Option<f64>,
) -> Result<Vec<ArrayOutput>> {
    let size = parse_js_nonnegative_usize(size, "size")?;
    let mut rng = KernelRng::new(parse_seed(seed)?, spare_gaussian);
    let mut data = try_zeroed_f64_vec(size, "kernelRandomRandn output")?;
    for v in &mut data {
        *v = rng.next_normal();
    }
    let out = CoreNdArray::from_f64_vec_owned(data, &[size], DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(vec![ArrayOutput { inner: out }, rng.state_array()?])
}

#[napi(js_name = "kernelRandomRandint", ts_return_type = "Array<NdArray>")]
pub fn kernel_random_randint(
    low: f64,
    high: f64,
    size: f64,
    seed: f64,
    spare_gaussian: Option<f64>,
) -> Result<Vec<ArrayOutput>> {
    let low = parse_random_int32_bound(low, "low", false)?;
    let high = parse_random_int32_bound(high, "high", true)?;
    let size = parse_js_nonnegative_usize(size, "size")?;
    if high <= low {
        return Err(Error::from_reason(format!(
            "randint requires high > low, got low={low}, high={high}"
        )));
    }

    let mut rng = KernelRng::new(parse_seed(seed)?, spare_gaussian);
    let span = high - low;
    // The kernel stages values as f64 before encoding Int32 output, so bound
    // the actual temporary representation rather than only the final dtype.
    let mut data = try_zeroed_f64_vec(size, "kernelRandomRandint output")?;
    for v in &mut data {
        let sample = (rng.next_uniform() * span as f64).floor() as i64 + low;
        *v = sample as f64;
    }
    let out = CoreNdArray::from_f64_vec_owned(data, &[size], DType::Int32)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(vec![ArrayOutput { inner: out }, rng.state_array()?])
}

#[napi(js_name = "kernelRandomExponential", ts_return_type = "Array<NdArray>")]
pub fn kernel_random_exponential(
    scale: f64,
    size: f64,
    seed: f64,
    spare_gaussian: Option<f64>,
) -> Result<Vec<ArrayOutput>> {
    let size = parse_js_nonnegative_usize(size, "size")?;
    if scale.partial_cmp(&0.0) != Some(std::cmp::Ordering::Greater) {
        return Err(Error::from_reason(format!(
            "scale must be positive, got {scale}"
        )));
    }
    let mut rng = KernelRng::new(parse_seed(seed)?, spare_gaussian);
    let mut data = try_zeroed_f64_vec(size, "kernelRandomExponential output")?;
    for v in &mut data {
        let u = rng.next_uniform().max(f64::MIN_POSITIVE);
        *v = -u.ln() * scale;
    }
    let out = CoreNdArray::from_f64_vec_owned(data, &[size], DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(vec![ArrayOutput { inner: out }, rng.state_array()?])
}

#[napi(js_name = "kernelRandomStandardT", ts_return_type = "Array<NdArray>")]
pub fn kernel_random_standard_t(
    df: f64,
    size: f64,
    seed: f64,
    spare_gaussian: Option<f64>,
) -> Result<Vec<ArrayOutput>> {
    let size = parse_js_nonnegative_usize(size, "size")?;
    if df.partial_cmp(&0.0) != Some(std::cmp::Ordering::Greater) {
        return Err(Error::from_reason(format!("df must be positive, got {df}")));
    }
    let mut rng = KernelRng::new(parse_seed(seed)?, spare_gaussian);
    let mut data = try_zeroed_f64_vec(size, "kernelRandomStandardT output")?;
    for v in &mut data {
        let z = rng.next_normal();
        let chi2 = 2.0 * rng.gamma_variate(df / 2.0);
        *v = z / (chi2 / df).sqrt();
    }
    let out = CoreNdArray::from_f64_vec_owned(data, &[size], DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(vec![ArrayOutput { inner: out }, rng.state_array()?])
}

#[napi(
    js_name = "kernelRandomMultivariateNormal",
    ts_return_type = "Array<NdArray>"
)]
pub fn kernel_random_multivariate_normal(
    mean: &NdArray,
    cov: &NdArray,
    samples: f64,
    seed: f64,
    spare_gaussian: Option<f64>,
) -> Result<Vec<ArrayOutput>> {
    let samples = parse_js_nonnegative_usize(samples, "samples")?;
    if mean.inner.ndim() != 1 {
        return Err(Error::from_reason(
            "multivariate_normal: mean must be 1-D".to_string(),
        ));
    }
    if cov.inner.ndim() != 2 {
        return Err(Error::from_reason(
            "multivariate_normal: cov must be 2-D".to_string(),
        ));
    }
    let d = mean.inner.shape()[0];
    if cov.inner.shape()[0] != d || cov.inner.shape()[1] != d {
        return Err(Error::from_reason(format!(
            "multivariate_normal: cov shape must be [{d}, {d}]"
        )));
    }

    let mut rng = KernelRng::new(parse_seed(seed)?, spare_gaussian);
    let mu = collect_kernel_input_f64(&mean.inner)?;
    let l = linalg::cholesky(&cov.inner).map_err(|e| Error::from_reason(e.to_string()))?;
    let l_data = l
        .to_f64_vec()
        .map_err(|e| Error::from_reason(e.to_string()))?;
    let n = samples;
    let out_size = checked_shape_size(&[n, d], "multivariate_normal output")
        .map_err(|e| Error::from_reason(e.to_string()))?;
    let mut out = try_zeroed_f64_vec(out_size, "multivariate_normal output")?;
    let mut z = try_zeroed_f64_vec(d, "multivariate_normal scratch")?;
    for s in 0..n {
        for zi in &mut z {
            *zi = rng.next_normal();
        }
        for i in 0..d {
            let mut acc = 0.0;
            for j in 0..=i {
                acc += l_data[i * d + j] * z[j];
            }
            out[s * d + i] = mu[i] + acc;
        }
    }
    let arr = CoreNdArray::from_f64_vec_owned(out, &[n, d], DType::Float64)
        .map_err(|e| Error::from_reason(e.to_string()))?;
    Ok(vec![ArrayOutput { inner: arr }, rng.state_array()?])
}
