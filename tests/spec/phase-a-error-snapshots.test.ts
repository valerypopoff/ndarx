import { PassThrough, Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';

import {
  arange,
  array,
  arrayFromFlat,
  zeros,
} from '../../js/experimental.js';
import {
  Arena,
  chunked,
  fromBuffer,
  fromStream,
  fromTypedArray,
  inferShapeAndFlatten,
  toStream,
} from '../../js/experimental.js';

function captureErrorMessage(fn_: () => unknown): string {
  try {
    fn_();
    return '<no error>';
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

async function captureAsyncErrorMessage(fn_: () => Promise<unknown>): Promise<string> {
  try {
    await fn_();
    return '<no error>';
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

describe('Phase A - top 30 invalid-call error snapshots', () => {
  it('captures explicit error messages for common invalid calls', async () => {
    let chunkedCall = 0;
    const dtypeMismatchMsg = captureErrorMessage(() =>
      chunked(arange(4), 2, () => {
        chunkedCall += 1;
        if (chunkedCall === 1) return arrayFromFlat([1, 2], [2], 'int32');
        return arrayFromFlat([3, 4], [2], 'float64');
      }),
    );

    const messages = {
      case01_array_data_not_nested: captureErrorMessage(() => array({ bad: true } as any)),
      case02_array_ragged_nested: captureErrorMessage(() => array([[1, 2], [3]] as any)),
      case03_array_non_number_leaf: captureErrorMessage(() =>
        array([[1, 2], ['x', 4]] as any),
      ),
      case04_array_mixed_depth: captureErrorMessage(() => array([1, [2]] as any)),
      case05_array_invalid_signature: captureErrorMessage(() =>
        array([1, 2, 3] as any, 'int32' as any, 'float32' as any),
      ),
      case06_array_from_flat_non_array_data: captureErrorMessage(() =>
        arrayFromFlat(123 as any, [1]),
      ),
      case07_array_from_flat_shape_mismatch: captureErrorMessage(() =>
        arrayFromFlat([1, 2, 3], [2, 2]),
      ),
      case08_array_from_flat_invalid_dtype: captureErrorMessage(() =>
        arrayFromFlat([1, 2], [2], 'float128' as any),
      ),
      case09_infer_shape_non_array: captureErrorMessage(() =>
        inferShapeAndFlatten({ bad: true } as any),
      ),
      case10_infer_shape_ragged: captureErrorMessage(() =>
        inferShapeAndFlatten([[1], [2, 3]] as any),
      ),
      case11_infer_shape_non_number_leaf: captureErrorMessage(() =>
        inferShapeAndFlatten([[1], ['x']] as any),
      ),
      case12_chunked_non_1d_input: captureErrorMessage(() =>
        chunked(zeros([2, 2]), 2, (c: any) => c),
      ),
      case13_chunked_invalid_chunk_size: captureErrorMessage(() =>
        chunked(arange(4), 0, (c: any) => c),
      ),
      case14_chunked_callback_non_array: captureErrorMessage(() =>
        chunked(arange(4), 2, () => null as any),
      ),
      case15_chunked_callback_ndim_mismatch: captureErrorMessage(() =>
        chunked(arange(4), 2, () => zeros([1, 2])),
      ),
      case16_chunked_callback_size_mismatch: captureErrorMessage(() =>
        chunked(arange(4), 2, () => zeros([1])),
      ),
      case17_chunked_callback_dtype_mismatch: dtypeMismatchMsg,
      case18_arena_run_async_callback: captureErrorMessage(() => {
        const arena = new Arena();
        return arena.run(async () => 1);
      }),
      case19_getitem_unsupported_index_type: captureErrorMessage(() => {
        const a = array([1, 2, 3], [3]);
        return a.getItem({ bad: true } as any);
      }),
      case20_setitem_unsupported_index_type: captureErrorMessage(() => {
        const a = array([1, 2, 3], [3]);
        a.setItem({ bad: true } as any, 1);
      }),
      case21_setitem_string_invalid_value: captureErrorMessage(() => {
        const a = array([1, 2, 3], [3]);
        a.setItem('0:2', { bad: true } as any);
      }),
      case22_setitem_number_index_on_2d: captureErrorMessage(() => {
        const a = array([[1, 2], [3, 4]]);
        a.setItem([0, 1], [9, 8]);
      }),
      case23_setitem_number_index_value_len_mismatch: captureErrorMessage(() => {
        const a = array([1, 2, 3], [3]);
        a.setItem([0, 2], [9, 8, 7]);
      }),
      case24_setitem_paired_index_len_mismatch: captureErrorMessage(() => {
        const a = array([[1, 2], [3, 4]]);
        a.setItem([[0, 1], [1]] as any, [9, 8]);
      }),
      case25_setitem_paired_index_on_1d: captureErrorMessage(() => {
        const a = array([1, 2, 3], [3]);
        a.setItem([[0], [0]] as any, [9]);
      }),
      case26_setitem_paired_value_len_mismatch: captureErrorMessage(() => {
        const a = array([[1, 2], [3, 4]]);
        a.setItem([[0, 1], [1, 0]] as any, [9, 8, 7]);
      }),
      case27_from_typed_array_shape_mismatch: captureErrorMessage(() =>
        fromTypedArray(new Float64Array([1, 2]), [3]),
      ),
      case28_from_buffer_unsupported_dtype: captureErrorMessage(() =>
        fromBuffer(Buffer.alloc(16), 'complex64'),
      ),
      case29_to_stream_invalid_chunk_elements: await captureAsyncErrorMessage(async () => {
        const out = new PassThrough();
        try {
          await toStream(array([1, 2], [2]), out, { mode: 'text', chunkElements: 0 });
        } finally {
          out.destroy();
        }
      }),
      case30_from_stream_invalid_mode: await captureAsyncErrorMessage(async () =>
        fromStream(Readable.from(['1 2']), 'float64', [2], { mode: 'csv' as any }),
      ),
    };

    expect(messages).toMatchSnapshot();
  });
});
