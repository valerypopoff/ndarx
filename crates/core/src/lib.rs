#![deny(clippy::unwrap_used)]
#![warn(clippy::expect_used)]
#![warn(clippy::panic)]
#![allow(clippy::arc_with_non_send_sync)]
#![allow(clippy::missing_const_for_thread_local)]
#![allow(clippy::mut_from_ref)]
#![allow(clippy::needless_range_loop)]
#![allow(clippy::too_many_arguments)]
#![allow(clippy::type_complexity)]
#![allow(clippy::uninit_vec)]

mod accumulation;
pub mod blas;
pub mod broadcast;
pub mod codec;
pub mod concat;
pub mod creation;
pub mod dtype;
pub mod error;
pub mod fft;
pub mod flags;
mod float32;
pub mod indexing;
pub mod linalg;
pub mod ndarray;
#[cfg(any(test, feature = "benchmark-diagnostics"))]
pub mod normalization;
pub mod pool;
pub mod reduce;
pub mod shape;
pub mod sort;
pub mod stats;
pub mod tuning;
pub mod ufunc;

// Re-export primary types at crate root for convenience.
pub use dtype::DType;
pub use error::{NdarxError, NdarxResult};
pub use flags::ArrayFlags;
pub use ndarray::NdArray;
