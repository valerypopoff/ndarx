use crate::dtype::DType;

/// Unified decode element error handler
#[inline]
fn codec_expect<'a>(val: Option<&'a u8>, prefix: &str) -> &'a u8 {
    val.unwrap_or_else(|| panic!("{prefix} decode invariant violated: insufficient bytes"))
}

/// Unified chunk decode error handler
#[inline]
fn codec_expect_chunk<'a>(chunk: Option<&'a [u8]>, prefix: &str) -> &'a [u8] {
    chunk.unwrap_or_else(|| panic!("{prefix} decode invariant violated: insufficient bytes"))
}

/// Decode a single element from raw bytes into f64.
/// For complex types, returns the real part.
#[allow(clippy::expect_used)]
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
            i16::from_ne_bytes(chunk.try_into().unwrap()) as f64
        }
        DType::Uint16 => {
            let chunk = codec_expect_chunk(bytes.get(0..2), prefix);
            u16::from_ne_bytes(chunk.try_into().unwrap()) as f64
        }
        DType::Int32 => {
            let chunk = codec_expect_chunk(bytes.get(0..4), prefix);
            i32::from_ne_bytes(chunk.try_into().unwrap()) as f64
        }
        DType::Uint32 => {
            let chunk = codec_expect_chunk(bytes.get(0..4), prefix);
            u32::from_ne_bytes(chunk.try_into().unwrap()) as f64
        }
        DType::Float16 => {
            let chunk = codec_expect_chunk(bytes.get(0..2), prefix);
            half::f16::from_ne_bytes(chunk.try_into().unwrap()).to_f64()
        }
        DType::Float32 => {
            let chunk = codec_expect_chunk(bytes.get(0..4), prefix);
            f32::from_ne_bytes(chunk.try_into().unwrap()) as f64
        }
        DType::Float64 => {
            let chunk = codec_expect_chunk(bytes.get(0..8), prefix);
            f64::from_ne_bytes(chunk.try_into().unwrap())
        }
        DType::Int64 => {
            let chunk = codec_expect_chunk(bytes.get(0..8), prefix);
            i64::from_ne_bytes(chunk.try_into().unwrap()) as f64
        }
        DType::Uint64 => {
            let chunk = codec_expect_chunk(bytes.get(0..8), prefix);
            u64::from_ne_bytes(chunk.try_into().unwrap()) as f64
        }
        DType::Complex64 => {
            let chunk = codec_expect_chunk(bytes.get(0..4), prefix);
            f32::from_ne_bytes(chunk.try_into().unwrap()) as f64
        }
        DType::Complex128 => {
            let chunk = codec_expect_chunk(bytes.get(0..8), prefix);
            f64::from_ne_bytes(chunk.try_into().unwrap())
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
            let w = wrap_signed_from_f64(val, 64) as i64;
            out.extend_from_slice(&w.to_ne_bytes());
        }
        DType::Uint64 => {
            let w = wrap_unsigned_from_f64(val, 64) as u64;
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
