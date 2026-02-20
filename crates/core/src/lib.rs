#![deny(clippy::unwrap_used)]
#![warn(clippy::expect_used)]
#![warn(clippy::panic)]

pub mod blas;
pub mod broadcast;
pub mod codec;
pub mod concat;
pub mod creation;
pub mod dtype;
pub mod error;
pub mod fft;
pub mod flags;
pub mod indexing;
pub mod linalg;
pub mod ndarray;
pub mod pool;
pub mod reduce;
pub mod sort;
pub mod stats;
pub mod tuning;
pub mod ufunc;

// Re-export primary types at crate root for convenience.
pub use dtype::DType;
pub use error::{NdarxError, NdarxResult};
pub use flags::ArrayFlags;
pub use ndarray::NdArray;
