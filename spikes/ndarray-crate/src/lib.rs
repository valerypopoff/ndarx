//! Spike 0.0.3 — Rust `ndarray` crate feasibility test
//!
//! Questions to answer:
//! (a) Can we create a view from a slice and return it as the same JS type?
//! (b) Can we expose the underlying buffer as ArrayBuffer?
//! (c) Can we handle 0-d arrays?
//!
//! Findings should determine whether we use ndarray crate internally
//! or build a custom struct on raw buffers.

use napi::bindgen_prelude::*;
use napi_derive::napi;
use ndarray::{ArrayD, IxDyn, s};

/// Wrapper around ndarray::ArrayD<f64> for testing napi-rs integration.
#[napi]
pub struct SpikeArray {
    inner: ArrayD<f64>,
}

#[napi]
impl SpikeArray {
    /// (a) Test: Create array and return a slice as the same type.
    ///
    /// FINDING: ndarray slices return ArrayView (borrow), not owned ArrayD.
    /// We can't return a borrow across FFI — must convert to owned (copy)
    /// or store the original and the view together (lifetime complexity).
    /// This is a significant friction point vs raw buffer + offset model.
    #[napi(factory)]
    pub fn create_2d(rows: u32, cols: u32) -> SpikeArray {
        let arr = ArrayD::<f64>::zeros(IxDyn(&[rows as usize, cols as usize]));
        SpikeArray { inner: arr }
    }

    /// Test slicing — must copy because ArrayView borrows self.
    #[napi]
    pub fn slice_first_row(&self) -> SpikeArray {
        // ndarray slice returns a view (borrow of self.inner).
        // To return across FFI, we must .to_owned() — this copies.
        // FINDING: Views require lifetime management that doesn't map
        // cleanly to napi External<T>. Our custom NdArray with Arc<buffer>
        // handles this naturally via shared ownership.
        let view = self.inner.slice(s![0, ..]);
        SpikeArray {
            inner: view.to_owned().into_dyn(),
        }
    }

    /// (b) Test: Expose buffer as flat Vec<f64>.
    ///
    /// FINDING: ArrayD stores data internally; we can get a slice view
    /// of the underlying data IF the array is contiguous. For standard
    /// (non-sliced) arrays this works. For views, the data may not be
    /// contiguous, requiring as_standard_layout() (which copies).
    #[napi]
    pub fn to_flat_array(&self) -> Vec<f64> {
        // This works for contiguous arrays.
        // For non-contiguous, iter() gives correct elements but
        // the raw slice may have gaps.
        self.inner.iter().cloned().collect()
    }

    /// (c) Test: 0-d (scalar) arrays.
    ///
    /// FINDING: ArrayD supports 0-d arrays via IxDyn(&[]).
    /// Shape is empty, ndim is 0, single element. This works correctly.
    #[napi(factory)]
    pub fn create_scalar(value: f64) -> SpikeArray {
        let arr = ArrayD::<f64>::from_elem(IxDyn(&[]), value);
        SpikeArray { inner: arr }
    }

    #[napi(getter)]
    pub fn shape(&self) -> Vec<u32> {
        self.inner.shape().iter().map(|&s| s as u32).collect()
    }

    #[napi(getter)]
    pub fn ndim(&self) -> u32 {
        self.inner.ndim() as u32
    }

    #[napi(getter)]
    pub fn size(&self) -> u32 {
        self.inner.len() as u32
    }

    /// Test: Can we get the raw data pointer for ArrayBuffer exposure?
    ///
    /// FINDING: .as_slice() returns Some(&[f64]) only if contiguous.
    /// For non-contiguous arrays it returns None.
    /// Our custom NdArray with raw buffer + offset always has direct
    /// buffer access regardless of view status — this is better.
    #[napi]
    pub fn is_contiguous(&self) -> bool {
        self.inner.as_slice().is_some()
    }
}

// ==========================================================================
// SPIKE CONCLUSIONS (to be verified by building and testing):
//
// (a) VIEWS: ndarray slices produce borrowed ArrayViews that cannot cross
//     the FFI boundary without copying. Our Arc<Vec<u8>> + offset model
//     handles this naturally — views share the buffer via Arc, no lifetimes.
//     VERDICT: Custom struct is better for our use case.
//
// (b) BUFFER EXPOSURE: ndarray can expose contiguous data as a slice, but
//     non-contiguous views (from slicing/transposing) cannot be exposed
//     without copying. Our model gives direct buffer access always.
//     VERDICT: Custom struct is better.
//
// (c) 0-D ARRAYS: ndarray handles 0-d arrays correctly with IxDyn(&[]).
//     No issues here. Our custom struct also handles this.
//     VERDICT: Tie.
//
// ADDITIONAL FINDING: ndarray uses element strides, not byte strides.
//     Our custom struct uses byte strides (matching NumPy internals),
//     which simplifies multi-dtype operations.
//
// OVERALL RECOMMENDATION: Build custom NdArray struct on raw buffers.
//     The ndarray crate's ownership/lifetime model fights NumPy's
//     "everything shares the same buffer" view semantics. Our Arc-based
//     model maps directly to how NumPy works.
//
// The ndarray crate remains useful as a reference for algorithms
// (broadcasting, BLAS integration patterns) but should not be a
// runtime dependency for the core data structure.
// ==========================================================================
