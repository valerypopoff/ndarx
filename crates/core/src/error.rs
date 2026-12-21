use crate::dtype::DType;
use thiserror::Error;

#[derive(Error, Debug)]
pub enum NdarxError {
    #[error("operands could not be broadcast together with shapes {0} {1}")]
    BroadcastError(String, String),

    #[error("operands could not be broadcast together with shapes {shape_a} {shape_b}\n  a: shape {shape_a}, dtype {dtype_a}\n  b: shape {shape_b}, dtype {dtype_b}\n  Result dtype would be: {result_dtype}")]
    BroadcastErrorWithDtype {
        shape_a: String,
        shape_b: String,
        dtype_a: DType,
        dtype_b: DType,
        result_dtype: DType,
    },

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

    #[error("cannot cast {from} to {to} according to the rule '{casting}'")]
    CastError {
        from: DType,
        to: DType,
        casting: String,
    },

    #[error("data type '{0}' not understood")]
    DTypeError(String),

    #[error("{0}")]
    ValueError(String),

    #[error("{0}")]
    TypeError(String),

    #[error(
        "[NDARX_E_INTEGER_NEGATIVE_POWER] integers to negative integer powers are not allowed"
    )]
    IntegerNegativePower,

    #[error("[NDARX_E_INTEGER_REDUCTION_RANGE] {operation} cannot be represented exactly under the JavaScript number contract")]
    IntegerReductionRange { operation: &'static str },

    #[error("array is not writeable")]
    ReadOnlyError,

    #[error("{0}")]
    InternalError(String),
}

impl NdarxError {
    /// Stable machine-readable identifier for cross-backend error matching.
    ///
    /// Existing general-purpose variants retain broad codes; new public
    /// numeric contracts should prefer a dedicated variant when callers need
    /// to distinguish a failure without parsing its descriptive message.
    pub const fn code(&self) -> &'static str {
        match self {
            Self::BroadcastError(..) | Self::BroadcastErrorWithDtype { .. } => "NDARX_E_BROADCAST",
            Self::ReshapeError { .. } => "NDARX_E_RESHAPE",
            Self::IndexError { .. } => "NDARX_E_INDEX",
            Self::AxisError { .. } => "NDARX_E_AXIS",
            Self::CastError { .. } => "NDARX_E_CAST",
            Self::DTypeError(..) => "NDARX_E_DTYPE",
            Self::ValueError(..) => "NDARX_E_VALUE",
            Self::TypeError(..) => "NDARX_E_TYPE",
            Self::IntegerNegativePower => "NDARX_E_INTEGER_NEGATIVE_POWER",
            Self::IntegerReductionRange { .. } => "NDARX_E_INTEGER_REDUCTION_RANGE",
            Self::ReadOnlyError => "NDARX_E_READ_ONLY",
            Self::InternalError(..) => "NDARX_E_INTERNAL",
        }
    }
}

/// Format a shape slice into NumPy-style parenthesized string, e.g. "(3, 4)".
pub fn format_shape(shape: &[usize]) -> String {
    if shape.is_empty() {
        "()".to_string()
    } else if shape.len() == 1 {
        format!("({},)", shape[0])
    } else {
        format!(
            "({})",
            shape
                .iter()
                .map(|s| s.to_string())
                .collect::<Vec<_>>()
                .join(", ")
        )
    }
}

pub type NdarxResult<T> = Result<T, NdarxError>;
