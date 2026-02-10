use crate::dtype::DType;
use thiserror::Error;

#[derive(Error, Debug)]
pub enum NdarxError {
    #[error("operands could not be broadcast together with shapes {0} {1}")]
    BroadcastError(String, String),

    #[error("cannot reshape array of size {size} into shape {shape}")]
    ReshapeError { size: usize, shape: String },

    #[error("index {index} is out of bounds for axis {axis} with size {size}")]
    IndexError {
        index: isize,
        axis: usize,
        size: usize,
    },

    #[error("axis {axis} is out of bounds for array of dimension {ndim}")]
    AxisError { axis: usize, ndim: usize },

    #[error("cannot cast {from:?} to {to:?} according to the rule '{casting}'")]
    CastError {
        from: DType,
        to: DType,
        casting: String,
    },

    #[error("data type {0:?} not understood")]
    DTypeError(String),

    #[error("{0}")]
    ValueError(String),

    #[error("{0}")]
    TypeError(String),

    #[error("array is not writeable")]
    ReadOnlyError,

    #[error("{0}")]
    InternalError(String),
}

pub type NdarxResult<T> = Result<T, NdarxError>;
