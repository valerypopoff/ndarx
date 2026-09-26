#![no_main]

use libfuzzer_sys::fuzz_target;
use ndarx_core::indexing::{IndexSpec, Slice};
use ndarx_core::shape::MAX_CROSS_BACKEND_STRIDE_BYTES;
use ndarx_core::{DType, NdArray, NdarxError};

const MAX_RANK: usize = 3;
const MAX_DIM: usize = 4;
const MAX_OPS: usize = 32;
const MAX_INPUT_BYTES: usize = 256;

const TIER1_DTYPES: [DType; 9] = [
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

    fn dtype(&mut self) -> DType {
        TIER1_DTYPES[usize::from(self.byte()) % TIER1_DTYPES.len()]
    }

    fn scalar(&mut self) -> f64 {
        f64::from(i16::from(self.byte() % 17) - 8)
    }

    fn bound(&mut self) -> Option<isize> {
        let raw = self.byte();
        if raw & 0b11 == 0 {
            None
        } else {
            Some(isize::from(raw % 13) - 6)
        }
    }
}

fn logical_size(shape: &[usize]) -> usize {
    if shape.is_empty() {
        1
    } else {
        shape.iter().copied().product()
    }
}

fn assert_storage_invariants(array: &NdArray) {
    assert_eq!(array.ndim(), array.shape().len());
    assert_eq!(array.ndim(), array.strides_bytes().len());
    assert_eq!(array.size(), logical_size(array.shape()));
    assert_eq!(array.nbytes(), array.size() * array.dtype().itemsize());

    let values = array
        .to_f64_vec()
        .expect("bounded, valid array must decode");
    assert_eq!(values.len(), array.size());

    let backing = array.snapshot_buffer();
    match array.touched_byte_bounds() {
        Some((start, end)) => {
            assert!(start <= end);
            assert!(end < backing.len());
        }
        None => assert_eq!(array.size(), 0),
    }
}

fn c_flat_index(shape: &[usize], indices: &[usize]) -> usize {
    shape
        .iter()
        .zip(indices)
        .fold(0usize, |flat, (&dim, &index)| flat * dim + index)
}

fuzz_target!(|data: &[u8]| {
    let bounded_data = &data[..data.len().min(MAX_INPUT_BYTES)];
    let mut cursor = Cursor::new(bounded_data);
    let rank = usize::from(cursor.byte()) % (MAX_RANK + 1);
    let shape: Vec<usize> = (0..rank)
        .map(|_| usize::from(cursor.byte()) % (MAX_DIM + 1))
        .collect();
    let size = logical_size(&shape);
    debug_assert!(size <= MAX_DIM.pow(MAX_RANK as u32));

    let dtype = cursor.dtype();
    let values: Vec<f64> = (0..size).map(|_| cursor.scalar()).collect();
    let owner = NdArray::from_f64_vec(&values, &shape, dtype)
        .expect("bounded shape and matching data must construct");
    let mut current = owner.view();

    assert_storage_invariants(&owner);
    assert_storage_invariants(&current);

    let operation_count = usize::from(cursor.byte()) % (MAX_OPS + 1);
    for _ in 0..operation_count {
        match cursor.byte() % 10 {
            0 => current = current.view(),
            1 => current = current.transpose(),
            2 if current.ndim() > 0 => {
                let axis = usize::from(cursor.byte()) % current.ndim();
                const STEPS: [isize; 6] = [-3, -2, -1, 1, 2, 3];
                let step = STEPS[usize::from(cursor.byte()) % STEPS.len()];
                let start = cursor.bound();
                let stop = cursor.bound();
                let next_stride = current.strides_bytes()[axis].checked_mul(step);
                let exceeds_portable_stride = next_stride
                    .is_none_or(|stride| stride.unsigned_abs() > MAX_CROSS_BACKEND_STRIDE_BYTES);
                match current.slice_axis(axis, start, stop, step) {
                    Ok(next) if !exceeds_portable_stride => current = next,
                    Err(NdarxError::ValueError(message)) if exceeds_portable_stride => {
                        assert!(
                            message.contains("cross-backend range")
                                || message.contains("stride overflow"),
                            "unexpected rejection for nonportable slice: {message}"
                        );
                    }
                    result => panic!(
                        "slice outcome disagreed with portable-stride bound: {result:?}"
                    ),
                }
            }
            3 => {
                let size = current.size() as isize;
                let target = match cursor.byte() % 3 {
                    0 => vec![size],
                    1 => vec![1, size],
                    _ if size > 0 => vec![-1],
                    _ => vec![0],
                };
                current = current
                    .reshape(&target)
                    .expect("shape with the same bounded size must reshape");
            }
            4 if current.size() > 0 && current.is_writeable() => {
                let indices: Vec<usize> = current
                    .shape()
                    .iter()
                    .map(|&dim| usize::from(cursor.byte()) % dim)
                    .collect();
                let value = cursor.scalar();
                current
                    .set_item_scalar(&indices, value)
                    .expect("valid writable element must accept assignment");

                let flat = c_flat_index(current.shape(), &indices);
                let observed = current.item(&indices).expect("assigned item must decode");
                let listed = current
                    .to_f64_vec()
                    .expect("assigned array must remain readable");
                assert_eq!(observed, listed[flat]);
            }
            5 if current.ndim() > 0 => {
                let axis = usize::from(cursor.byte()) % current.ndim();
                let dim = current.shape()[axis];
                if dim > 0 {
                    let normalized = usize::from(cursor.byte()) % dim;
                    let index = if cursor.byte() & 1 == 0 {
                        normalized as isize
                    } else {
                        normalized as isize - dim as isize
                    };
                    current = current
                        .index_axis(axis, index)
                        .expect("generated index is in bounds");
                }
            }
            6 => {
                current = current
                    .astype(cursor.dtype())
                    .expect("Tier-1 dtype conversion must succeed");
            }
            7 => current = current.to_c_contiguous(),
            8 if owner.size() > 1 => {
                let len = owner.size();
                let flat = owner
                    .reshape(&[len as isize])
                    .expect("owned C array must flatten as a view");
                let before = flat
                    .to_f64_vec()
                    .expect("source must be readable before overlapping assignment");
                let source = flat
                    .slice_axis(0, Some(0), Some(len as isize - 1), 1)
                    .expect("bounded source slice must construct");
                let destination =
                    Slice::new(Some(1), Some(len as isize), 1).expect("fixed nonzero slice step");

                flat.set_item_from_array(&[IndexSpec::Slice(destination)], &source)
                    .expect("overlapping assignment must snapshot its source");

                let after = flat
                    .to_f64_vec()
                    .expect("destination must remain readable after assignment");
                assert_eq!(after[0], before[0]);
                assert_eq!(&after[1..], &before[..len - 1]);
            }
            9 => {
                let mut target = Vec::with_capacity(current.ndim() + 1);
                target.push(2);
                target.extend_from_slice(current.shape());
                let broadcast = current
                    .broadcast_to(&target)
                    .expect("adding a leading broadcast dimension must succeed");
                assert!(!broadcast.is_writeable());
                assert_storage_invariants(&broadcast);
                if broadcast.size() > 0 {
                    let indices = vec![0; broadcast.ndim()];
                    assert!(matches!(
                        broadcast.set_item_scalar(&indices, 1.0),
                        Err(NdarxError::ReadOnlyError)
                    ));
                }
            }
            _ => {}
        }

        assert_storage_invariants(&owner);
        assert_storage_invariants(&current);
    }
});
