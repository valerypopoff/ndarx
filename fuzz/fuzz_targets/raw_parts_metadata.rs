#![no_main]

use std::sync::Arc;

use libfuzzer_sys::fuzz_target;
use ndarx_core::{ArrayFlags, DType, NdArray};

const MAX_BUFFER_BYTES: usize = 128;
const MAX_RANK: usize = 4;

const ALPHA_DTYPES: [DType; 9] = [
    DType::Bool,
    DType::Int8,
    DType::Int16,
    DType::Int32,
    DType::Uint8,
    DType::Uint16,
    DType::Uint32,
    DType::Float32,
    DType::Float64,
];

struct Cursor<'a> {
    data: &'a [u8],
    position: usize,
}

impl<'a> Cursor<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, position: 0 }
    }

    fn byte(&mut self) -> u8 {
        let value = self.data.get(self.position).copied().unwrap_or(0);
        self.position = self.position.saturating_add(1);
        value
    }
}

fuzz_target!(|data: &[u8]| {
    let bounded = &data[..data.len().min(MAX_BUFFER_BYTES)];
    let mut cursor = Cursor::new(bounded);
    let dtype = ALPHA_DTYPES[usize::from(cursor.byte()) % ALPHA_DTYPES.len()];
    let rank = usize::from(cursor.byte()) % (MAX_RANK + 1);
    let shape: Vec<usize> = (0..rank).map(|_| usize::from(cursor.byte()) % 7).collect();
    let itemsize = dtype.itemsize() as isize;
    let strides: Vec<isize> = (0..rank)
        .map(|_| {
            let units = i16::from(cursor.byte()) - 128;
            isize::from(units) * itemsize
        })
        .collect();
    let offset = usize::from(cursor.byte());
    let flags_byte = cursor.byte();
    let flags = ArrayFlags {
        c_contiguous: flags_byte & 1 != 0,
        f_contiguous: flags_byte & 2 != 0,
        writeable: flags_byte & 4 != 0,
        owns_data: flags_byte & 8 != 0,
    };

    let buffer = Arc::new(bounded.to_vec());
    if let Ok(array) = NdArray::from_raw_parts(buffer, shape.clone(), strides, offset, dtype, flags)
    {
        assert_eq!(array.shape(), shape);
        assert_eq!(array.ndim(), shape.len());
        assert_eq!(array.strides_bytes().len(), shape.len());
        assert_eq!(
            array
                .to_f64_vec()
                .expect("validated metadata must decode")
                .len(),
            array.size(),
        );
        if let Some((start, end)) = array.touched_byte_bounds() {
            assert!(start <= end);
            assert!(end < array.snapshot_buffer().len());
        } else {
            assert_eq!(array.size(), 0);
        }
    }
});
