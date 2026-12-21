use crate::dtype::DType;
use crate::error::{NdarxError, NdarxResult};

/// Unified decode element error handler
#[inline]
#[allow(clippy::panic)]
fn codec_expect<'a>(val: Option<&'a u8>, prefix: &str) -> &'a u8 {
    val.unwrap_or_else(|| panic!("{prefix} decode invariant violated: insufficient bytes"))
}

/// Unified chunk decode error handler
#[inline]
#[allow(clippy::panic)]
fn codec_expect_chunk<'a>(chunk: Option<&'a [u8]>, prefix: &str) -> &'a [u8] {
    chunk.unwrap_or_else(|| panic!("{prefix} decode invariant violated: insufficient bytes"))
}

#[inline]
fn to_2(chunk: &[u8]) -> [u8; 2] {
    <[u8; 2]>::try_from(chunk).unwrap_or([chunk[0], chunk[1]])
}

#[inline]
fn to_4(chunk: &[u8]) -> [u8; 4] {
    <[u8; 4]>::try_from(chunk).unwrap_or([chunk[0], chunk[1], chunk[2], chunk[3]])
}

#[inline]
fn to_8(chunk: &[u8]) -> [u8; 8] {
    <[u8; 8]>::try_from(chunk).unwrap_or([
        chunk[0], chunk[1], chunk[2], chunk[3], chunk[4], chunk[5], chunk[6], chunk[7],
    ])
}

#[inline]
fn to_2_safe(chunk: &[u8], prefix: &str) -> NdarxResult<[u8; 2]> {
    <[u8; 2]>::try_from(chunk).map_err(|_| {
        NdarxError::ValueError(format!(
            "{prefix} decode invariant violated: insufficient bytes"
        ))
    })
}

#[inline]
fn to_4_safe(chunk: &[u8], prefix: &str) -> NdarxResult<[u8; 4]> {
    <[u8; 4]>::try_from(chunk).map_err(|_| {
        NdarxError::ValueError(format!(
            "{prefix} decode invariant violated: insufficient bytes"
        ))
    })
}

#[inline]
fn to_8_safe(chunk: &[u8], prefix: &str) -> NdarxResult<[u8; 8]> {
    <[u8; 8]>::try_from(chunk).map_err(|_| {
        NdarxError::ValueError(format!(
            "{prefix} decode invariant violated: insufficient bytes"
        ))
    })
}

#[inline]
fn dtype_label(dtype: DType) -> &'static str {
    match dtype {
        DType::Bool => "bool",
        DType::Int8 => "int8",
        DType::Int16 => "int16",
        DType::Int32 => "int32",
        DType::Int64 => "int64",
        DType::Uint8 => "uint8",
        DType::Uint16 => "uint16",
        DType::Uint32 => "uint32",
        DType::Uint64 => "uint64",
        DType::Float16 => "float16",
        DType::Float32 => "float32",
        DType::Float64 => "float64",
        DType::Complex64 => "complex64",
        DType::Complex128 => "complex128",
    }
}

/// Decode a single element with explicit length checks and contextual panic prefix.
#[allow(clippy::panic)]
pub fn decode_element_checked(bytes: &[u8], dtype: DType, prefix: &str) -> f64 {
    let need = dtype.itemsize();
    if bytes.len() < need {
        panic!(
            "{prefix} decode invariant violated: {} requires {} bytes",
            dtype_label(dtype),
            need
        );
    }
    decode_element(bytes, dtype)
}

/// Decode a single element and return an error instead of panicking on malformed input.
pub fn decode_element_safe(bytes: &[u8], dtype: DType) -> NdarxResult<f64> {
    let prefix = "codec";
    let need = dtype.itemsize();
    if bytes.len() < need {
        return Err(NdarxError::ValueError(format!(
            "{prefix} decode invariant violated: {} requires {} bytes, got {}",
            dtype_label(dtype),
            need,
            bytes.len()
        )));
    }
    let out = match dtype {
        DType::Bool => {
            if bytes.first().copied().unwrap_or(0) != 0 {
                1.0
            } else {
                0.0
            }
        }
        DType::Int8 => bytes.first().copied().unwrap_or(0) as i8 as f64,
        DType::Uint8 => bytes.first().copied().unwrap_or(0) as f64,
        DType::Int16 => i16::from_ne_bytes(to_2_safe(&bytes[0..2], prefix)?) as f64,
        DType::Uint16 => u16::from_ne_bytes(to_2_safe(&bytes[0..2], prefix)?) as f64,
        DType::Int32 => i32::from_ne_bytes(to_4_safe(&bytes[0..4], prefix)?) as f64,
        DType::Uint32 => u32::from_ne_bytes(to_4_safe(&bytes[0..4], prefix)?) as f64,
        DType::Float16 => half::f16::from_ne_bytes(to_2_safe(&bytes[0..2], prefix)?).to_f64(),
        DType::Float32 => f32::from_ne_bytes(to_4_safe(&bytes[0..4], prefix)?) as f64,
        DType::Float64 => f64::from_ne_bytes(to_8_safe(&bytes[0..8], prefix)?),
        DType::Int64 => i64::from_ne_bytes(to_8_safe(&bytes[0..8], prefix)?) as f64,
        DType::Uint64 => u64::from_ne_bytes(to_8_safe(&bytes[0..8], prefix)?) as f64,
        DType::Complex64 => f32::from_ne_bytes(to_4_safe(&bytes[0..4], prefix)?) as f64,
        DType::Complex128 => f64::from_ne_bytes(to_8_safe(&bytes[0..8], prefix)?),
    };
    Ok(out)
}

/// Decode a single element from raw bytes into f64.
/// For complex types, returns the real part.
pub fn decode_element(bytes: &[u8], dtype: DType) -> f64 {
    let prefix = "codec";
    match dtype {
        DType::Bool => {
            if *codec_expect(bytes.first(), prefix) != 0 {
                1.0
            } else {
                0.0
            }
        }
        DType::Int8 => *codec_expect(bytes.first(), prefix) as i8 as f64,
        DType::Uint8 => *codec_expect(bytes.first(), prefix) as f64,
        DType::Int16 => {
            let chunk = codec_expect_chunk(bytes.get(0..2), prefix);
            i16::from_ne_bytes(to_2(chunk)) as f64
        }
        DType::Uint16 => {
            let chunk = codec_expect_chunk(bytes.get(0..2), prefix);
            u16::from_ne_bytes(to_2(chunk)) as f64
        }
        DType::Int32 => {
            let chunk = codec_expect_chunk(bytes.get(0..4), prefix);
            i32::from_ne_bytes(to_4(chunk)) as f64
        }
        DType::Uint32 => {
            let chunk = codec_expect_chunk(bytes.get(0..4), prefix);
            u32::from_ne_bytes(to_4(chunk)) as f64
        }
        DType::Float16 => {
            let chunk = codec_expect_chunk(bytes.get(0..2), prefix);
            half::f16::from_ne_bytes(to_2(chunk)).to_f64()
        }
        DType::Float32 => {
            let chunk = codec_expect_chunk(bytes.get(0..4), prefix);
            f32::from_ne_bytes(to_4(chunk)) as f64
        }
        DType::Float64 => {
            let chunk = codec_expect_chunk(bytes.get(0..8), prefix);
            f64::from_ne_bytes(to_8(chunk))
        }
        DType::Int64 => {
            let chunk = codec_expect_chunk(bytes.get(0..8), prefix);
            i64::from_ne_bytes(to_8(chunk)) as f64
        }
        DType::Uint64 => {
            let chunk = codec_expect_chunk(bytes.get(0..8), prefix);
            u64::from_ne_bytes(to_8(chunk)) as f64
        }
        DType::Complex64 => {
            let chunk = codec_expect_chunk(bytes.get(0..4), prefix);
            f32::from_ne_bytes(to_4(chunk)) as f64
        }
        DType::Complex128 => {
            let chunk = codec_expect_chunk(bytes.get(0..8), prefix);
            f64::from_ne_bytes(to_8(chunk))
        }
    }
}

/// Encode an f64 value into the target dtype, appending bytes to `out`.
/// Integer types use NumPy-compatible wrapping semantics on overflow.
pub fn encode_element(val: f64, dtype: DType, out: &mut Vec<u8>) {
    use crate::dtype::{wrap_signed_from_f64, wrap_unsigned_from_f64};
    match dtype {
        DType::Bool => out.push(if val != 0.0 { 1 } else { 0 }),
        DType::Int8 => out.push(wrap_signed_from_f64(val, 8) as u8),
        DType::Uint8 => out.push(wrap_unsigned_from_f64(val, 8) as u8),
        DType::Int16 => {
            let w = wrap_signed_from_f64(val, 16) as i16;
            out.extend_from_slice(&w.to_ne_bytes());
        }
        DType::Uint16 => {
            let w = wrap_unsigned_from_f64(val, 16) as u16;
            out.extend_from_slice(&w.to_ne_bytes());
        }
        DType::Int32 => {
            let w = wrap_signed_from_f64(val, 32) as i32;
            out.extend_from_slice(&w.to_ne_bytes());
        }
        DType::Uint32 => {
            let w = wrap_unsigned_from_f64(val, 32) as u32;
            out.extend_from_slice(&w.to_ne_bytes());
        }
        DType::Float16 => {
            let w = half::f16::from_f64(val);
            out.extend_from_slice(&w.to_ne_bytes());
        }
        DType::Float32 => {
            let w = val as f32;
            out.extend_from_slice(&w.to_ne_bytes());
        }
        DType::Float64 => {
            out.extend_from_slice(&val.to_ne_bytes());
        }
        DType::Int64 => {
            let w = wrap_signed_from_f64(val, 64);
            out.extend_from_slice(&w.to_ne_bytes());
        }
        DType::Uint64 => {
            let w = wrap_unsigned_from_f64(val, 64);
            out.extend_from_slice(&w.to_ne_bytes());
        }
        DType::Complex64 => {
            let w = val as f32;
            out.extend_from_slice(&w.to_ne_bytes());
            out.extend_from_slice(&0.0f32.to_ne_bytes());
        }
        DType::Complex128 => {
            out.extend_from_slice(&val.to_ne_bytes());
            out.extend_from_slice(&0.0f64.to_ne_bytes());
        }
    }
}

/// Try to reinterpret a byte sub-slice as a typed slice.
/// Returns `None` if alignment requirements are not met.
#[inline]
pub fn try_as_f64(buf: &[u8], offset: usize, count: usize) -> Option<&[f64]> {
    let bytes = count.checked_mul(std::mem::size_of::<f64>())?;
    let end = offset.checked_add(bytes)?;
    if end > buf.len() {
        return None;
    }
    let sub = &buf[offset..end];
    let (head, body, tail) = unsafe { sub.align_to::<f64>() };
    if head.is_empty() && tail.is_empty() {
        Some(body)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_element_safe_short_buffer_returns_err() {
        let err = decode_element_safe(&[1, 2, 3], DType::Float64).unwrap_err();
        assert!(err.to_string().contains("float64 requires 8 bytes, got 3"));
    }

    #[test]
    fn decode_element_safe_empty_buffer_returns_err() {
        let err = decode_element_safe(&[], DType::Uint8).unwrap_err();
        assert!(err.to_string().contains("uint8 requires 1 bytes, got 0"));
    }
}
