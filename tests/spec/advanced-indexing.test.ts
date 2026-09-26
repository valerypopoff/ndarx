/**
 * Phase 3 — Advanced indexing tests.
 *
 * Tests for: getItem (multi-dim basic indexing with string + spec objects),
 * booleanMask, take (fancy indexing), setItemScalar, setSliceScalar,
 * setSliceArray, setBooleanMaskScalar, ellipsis, newaxis.
 */

import { describe, it, expect } from 'vitest';
import {
  NdArray,
  array,
  zeros,
  arange,
  fromFloat64Array,
} from '../../js/experimental.js';
import {
  newaxis,
  ellipsis,
  toSpecObjects,
  parseIndexString,
  s,
} from '../../js/experimental.js';

/** Helper: read all elements as flat f64 array */
function items(a: InstanceType<typeof NdArray>): number[] {
  return a.toF64Array() as unknown as number[];
}

// ---------------------------------------------------------------------------
// getItem — string-based multi-dimensional indexing
// ---------------------------------------------------------------------------

describe('getItem (string-based multi-dim indexing)', () => {
  it('should slice both axes of a 2D array', () => {
    const a = array([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
    const r = a.getItem('0:2, 1:3');
    expect(r.shape).toEqual([2, 2]);
    expect(items(r)).toEqual([2, 3, 5, 6]);
  });

  it('should index with integer to reduce dimension', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.getItem('0');
    expect(r.shape).toEqual([3]);
    expect(items(r)).toEqual([1, 2, 3]);
  });

  it('should index two integers to get scalar', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.getItem('1, 2');
    expect(r.ndim).toBe(0);
    expect(r.item([])).toBe(6);
  });

  it('should support negative indices', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.getItem('-1, -1');
    expect(r.ndim).toBe(0);
    expect(r.item([])).toBe(6);
  });

  it('should mix slice and integer index', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.getItem('0, 1:3');
    expect(r.shape).toEqual([2]);
    expect(items(r)).toEqual([2, 3]);
  });

  it('should support step slicing', () => {
    const a = arange(0, 10, 1);
    const r = a.getItem('::2');
    expect(r.shape).toEqual([5]);
    expect(items(r)).toEqual([0, 2, 4, 6, 8]);
  });

  it('should support negative step', () => {
    const a = arange(0, 5, 1);
    const r = a.getItem('::-1');
    expect(r.shape).toEqual([5]);
    expect(items(r)).toEqual([4, 3, 2, 1, 0]);
  });

  it('should return empty for out-of-range negative-step start', () => {
    // NumPy: np.arange(5)[-10::-1] -> []
    const a = arange(0, 5, 1);
    const r = a.getItem('-10::-1');
    expect(r.shape).toEqual([0]);
    expect(items(r)).toEqual([]);
  });

  it('should return a view (shares buffer)', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const r = a.getItem('0:1');
    expect(r.isView).toBe(true);
    expect(r.sharesMemory(a)).toBe(true);
  });

  it('should handle 3D mixed indexing', () => {
    const data = Array.from({ length: 24 }, (_, i) => i);
    const a = array(data, [2, 3, 4]);
    const r = a.getItem('1, :, 0:2');
    expect(r.shape).toEqual([3, 2]);
    expect(items(r)).toEqual([12, 13, 16, 17, 20, 21]);
  });

  it('should throw on too many indices', () => {
    const a = zeros([3]);
    expect(() => a.getItem('0, 0')).toThrow();
  });
});

// ---------------------------------------------------------------------------
// getItem — ellipsis
// ---------------------------------------------------------------------------

describe('getItem — ellipsis', () => {
  it('keeps empty indexed views valid across general and last-axis paths', () => {
    const rows = zeros([3, 0]);
    for (const view of [
      rows.indexAxis(0, 2),
      rows.getItem('2, :'),
      rows.getItemSpecs([{ type: 'index', value: 2 }]),
    ]) {
      expect(view.shape).toEqual([0]);
      expect(items(view)).toEqual([]);
    }

    const columns = zeros([0, 3]);
    const fast = columns.getItem('...,2');
    expect(fast.shape).toEqual([0]);
    expect(items(fast)).toEqual([]);
    expect(() => columns.getItem('...,3')).toThrow();

    const sliced = columns.T.sliceAxis(0, 2, 3);
    expect(sliced.shape).toEqual([1, 0]);
    expect(items(sliced)).toEqual([]);
  });

  it('should expand ellipsis in 2D', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.getItem('..., 0');
    expect(r.shape).toEqual([2]);
    expect(items(r)).toEqual([1, 4]);
  });

  it('should expand ellipsis in 3D', () => {
    const data = Array.from({ length: 12 }, (_, i) => i + 1);
    const a = array(data, [2, 2, 3]);
    const r = a.getItem('..., 0');
    expect(r.shape).toEqual([2, 2]);
    expect(items(r)).toEqual([1, 4, 7, 10]);
  });

  it('should handle ellipsis-only as full view', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const r = a.getItem('...');
    expect(r.shape).toEqual([2, 2]);
    expect(r.isView).toBe(true);
  });

  it('should error on double ellipsis via specs', () => {
    const a = zeros([3, 4]);
    const specs = [
      { type: 'ellipsis' as const },
      { type: 'ellipsis' as const },
    ];
    expect(() => a.getItemSpecs(specs)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// getItem — newaxis
// ---------------------------------------------------------------------------

describe('getItem — newaxis', () => {
  it('should insert leading dimension via specs', () => {
    const a = array([1, 2, 3], [3]);
    const specs = [{ type: 'newaxis' as const }];
    const r = a.getItemSpecs(specs);
    expect(r.shape).toEqual([1, 3]);
    expect(items(r)).toEqual([1, 2, 3]);
  });

  it('should insert trailing dimension via specs', () => {
    const a = array([1, 2, 3], [3]);
    const specs = [
      { type: 'slice' as const },
      { type: 'newaxis' as const },
    ];
    const r = a.getItemSpecs(specs);
    expect(r.shape).toEqual([3, 1]);
    expect(items(r)).toEqual([1, 2, 3]);
  });

  it('should support multiple newaxis via specs', () => {
    const a = array([1, 2], [2]);
    const specs = [
      { type: 'newaxis' as const },
      { type: 'ellipsis' as const },
      { type: 'newaxis' as const },
    ];
    const r = a.getItemSpecs(specs);
    expect(r.shape).toEqual([1, 2, 1]);
  });

  it('should parse newaxis from string', () => {
    const a = array([1, 2, 3], [3]);
    const r = a.getItem('newaxis, :');
    expect(r.shape).toEqual([1, 3]);
  });
});

// ---------------------------------------------------------------------------
// getItemSpecs — structured spec objects
// ---------------------------------------------------------------------------

describe('getItemSpecs (structured specs)', () => {
  it('should handle index spec', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const specs = [{ type: 'index' as const, value: 1 }];
    const r = a.getItemSpecs(specs);
    expect(r.shape).toEqual([3]);
    expect(items(r)).toEqual([4, 5, 6]);
  });

  it('should handle slice spec', () => {
    const a = arange(0, 10, 1);
    const specs = [{ type: 'slice' as const, start: 2, stop: 5 }];
    const r = a.getItemSpecs(specs);
    expect(r.shape).toEqual([3]);
    expect(items(r)).toEqual([2, 3, 4]);
  });

  it('should handle mixed specs', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const specs = [
      { type: 'index' as const, value: 0 },
      { type: 'slice' as const, start: 1, stop: 3 },
    ];
    const r = a.getItemSpecs(specs);
    expect(r.shape).toEqual([2]);
    expect(items(r)).toEqual([2, 3]);
  });

  it('should reject non-integer index values', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const specs = [{ type: 'index' as const, value: 1.5 }];
    expect(() => a.getItemSpecs(specs)).toThrow();
  });

  it('should reject non-integer slice components', () => {
    const a = arange(0, 10, 1);
    const specs = [{ type: 'slice' as const, start: 0.5, stop: 5 }];
    expect(() => a.getItemSpecs(specs)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// toSpecObjects helper
// ---------------------------------------------------------------------------

describe('toSpecObjects', () => {
  it('should convert number to index spec', () => {
    const specs = toSpecObjects([0]);
    expect(specs).toEqual([{ type: 'index', value: 0 }]);
  });

  it('should convert ellipsis symbol', () => {
    const specs = toSpecObjects([ellipsis]);
    expect(specs).toEqual([{ type: 'ellipsis' }]);
  });

  it('should convert newaxis symbol', () => {
    const specs = toSpecObjects([newaxis]);
    expect(specs).toEqual([{ type: 'newaxis' }]);
  });

  it('should convert slice object', () => {
    const specs = toSpecObjects([{ start: 1, stop: 3, step: 2 }]);
    expect(specs).toEqual([{ type: 'slice', start: 1, stop: 3, step: 2 }]);
  });

  it('should convert mixed keys', () => {
    const specs = toSpecObjects([ellipsis, 0, { start: 1, stop: 3 }]);
    expect(specs.length).toBe(3);
    expect(specs[0].type).toBe('ellipsis');
    expect(specs[1]).toEqual({ type: 'index', value: 0 });
    expect(specs[2].type).toBe('slice');
  });

  it('should throw on boolean[]', () => {
    expect(() => toSpecObjects([[true, false] as any])).toThrow();
  });
});

// ---------------------------------------------------------------------------
// parseIndexString — newaxis support
// ---------------------------------------------------------------------------

describe('parseIndexString — newaxis', () => {
  it('should parse newaxis', () => {
    const keys = parseIndexString('newaxis, :');
    expect(keys[0]).toBe(newaxis);
  });

  it('should parse None as newaxis', () => {
    const keys = parseIndexString('None, :');
    expect(keys[0]).toBe(newaxis);
  });
});

// ---------------------------------------------------------------------------
// booleanMask
// ---------------------------------------------------------------------------

describe('booleanMask', () => {
  it('should select elements where mask is true (1D)', () => {
    const a = array([10, 20, 30, 40, 50], [5]);
    const mask = array([1, 0, 1, 0, 1], [5], 'bool');
    const r = a.booleanMask(mask);
    expect(r.shape).toEqual([3]);
    expect(items(r)).toEqual([10, 30, 50]);
  });

  it('should work on 2D arrays (flattened selection)', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const mask = array([1, 0, 0, 1], [2, 2], 'bool');
    const r = a.booleanMask(mask);
    expect(r.shape).toEqual([2]);
    expect(items(r)).toEqual([1, 4]);
  });

  it('should return empty array when all false', () => {
    const a = array([1, 2, 3], [3]);
    const mask = array([0, 0, 0], [3], 'bool');
    const r = a.booleanMask(mask);
    expect(r.shape).toEqual([0]);
    expect(r.size).toBe(0);
  });

  it('should return copy of all elements when all true', () => {
    const a = array([1, 2, 3], [3]);
    const mask = array([1, 1, 1], [3], 'bool');
    const r = a.booleanMask(mask);
    expect(r.shape).toEqual([3]);
    expect(items(r)).toEqual([1, 2, 3]);
    expect(r.sharesMemory(a)).toBe(false);
  });

  it('should preserve source dtype', () => {
    const a = array([10, 20, 30], [3], 'int32');
    const mask = array([0, 1, 1], [3], 'bool');
    const r = a.booleanMask(mask);
    expect(r.dtype).toBe('int32');
    expect(items(r)).toEqual([20, 30]);
  });

  it('should throw on non-bool mask', () => {
    const a = array([1, 2, 3], [3]);
    const mask = array([1, 0, 1], [3], 'int32');
    expect(() => a.booleanMask(mask)).toThrow();
  });

  it('should throw on shape mismatch', () => {
    const a = array([1, 2, 3], [3]);
    const mask = array([1, 0], [2], 'bool');
    expect(() => a.booleanMask(mask)).toThrow();
  });

  it('should handle 0-d true', () => {
    const a = fromFloat64Array(new Float64Array([42]), []);
    const mask = array([1], [], 'bool');
    const r = a.booleanMask(mask);
    expect(r.shape).toEqual([1]);
    expect(items(r)).toEqual([42]);
  });

  it('should handle 0-d false', () => {
    const a = fromFloat64Array(new Float64Array([42]), []);
    const mask = array([0], [], 'bool');
    const r = a.booleanMask(mask);
    expect(r.shape).toEqual([0]);
  });
});

// ---------------------------------------------------------------------------
// take (fancy indexing)
// ---------------------------------------------------------------------------

describe('take (fancy indexing)', () => {
  it('should take elements from 1D array', () => {
    const a = array([10, 20, 30, 40, 50], [5]);
    const r = a.take([0, 2, 4], 0);
    expect(r.shape).toEqual([3]);
    expect(items(r)).toEqual([10, 30, 50]);
  });

  it('should take rows from 2D array (axis 0)', () => {
    const a = array([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
    const r = a.take([2, 0], 0);
    expect(r.shape).toEqual([2, 3]);
    expect(items(r)).toEqual([7, 8, 9, 1, 2, 3]);
  });

  it('should take columns from 2D array (axis 1)', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.take([2, 0], 1);
    expect(r.shape).toEqual([2, 2]);
    expect(items(r)).toEqual([3, 1, 6, 4]);
  });

  it('should support negative axis', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.take([2, 0], -1);
    expect(r.shape).toEqual([2, 2]);
    expect(items(r)).toEqual([3, 1, 6, 4]);
  });

  it('should support negative indices', () => {
    const a = array([10, 20, 30], [3]);
    const r = a.take([-1, -3], 0);
    expect(items(r)).toEqual([30, 10]);
  });

  it('should support duplicate indices', () => {
    const a = array([10, 20, 30], [3]);
    const r = a.take([1, 1, 1], 0);
    expect(items(r)).toEqual([20, 20, 20]);
  });

  it('should return a copy', () => {
    const a = array([1, 2, 3], [3]);
    const r = a.take([0, 1], 0);
    expect(r.sharesMemory(a)).toBe(false);
  });

  it('should throw on out-of-bounds index', () => {
    const a = array([1, 2, 3], [3]);
    expect(() => a.take([3], 0)).toThrow();
    expect(() => a.take([-4], 0)).toThrow();
  });

  it('should throw on invalid axis', () => {
    const a = array([1, 2, 3], [3]);
    expect(() => a.take([0], 1)).toThrow();
  });

  it('should reject non-integer indices and axis', () => {
    const a = array([1, 2, 3], [3]);
    expect(() => a.take([0.5], 0)).toThrow();
    expect(() => a.take([0], 0.5)).toThrow();
  });

  it('should handle empty indices', () => {
    const a = array([1, 2, 3], [3]);
    const r = a.take([], 0);
    expect(r.shape).toEqual([0]);
    expect(r.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// setItemScalar
// ---------------------------------------------------------------------------

describe('setItemScalar', () => {
  it('should set a single element in 2D array', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    a.setItemScalar([0, 1], 99);
    expect(a.item([0, 1])).toBe(99);
    expect(a.item([0, 0])).toBe(1); // unchanged
  });

  it('should set element in 1D array', () => {
    const a = array([10, 20, 30], [3]);
    a.setItemScalar([1], 99);
    expect(items(a)).toEqual([10, 99, 30]);
  });

  it('should support negative indices', () => {
    const a = array([10, 20, 30], [3]);
    a.setItemScalar([-1], 77);
    expect(items(a)).toEqual([10, 20, 77]);
  });

  it('should reject non-integer indices', () => {
    const a = array([10, 20, 30], [3]);
    expect(() => a.setItemScalar([1.2], 5)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// setSliceScalar
// ---------------------------------------------------------------------------

describe('setSliceScalar', () => {
  it('should fill a row with scalar', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    a.setSliceScalar('0', 99);
    expect(items(a)).toEqual([99, 99, 99, 4, 5, 6]);
  });

  it('should fill a column with scalar', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    a.setSliceScalar(':, 1', 0);
    expect(items(a)).toEqual([1, 0, 3, 4, 0, 6]);
  });

  it('should fill a subarray with scalar', () => {
    const a = array([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
    a.setSliceScalar('0:2, 0:2', 0);
    expect(items(a)).toEqual([0, 0, 3, 0, 0, 6, 7, 8, 9]);
  });

  it('should fill with step slice', () => {
    const a = arange(0, 10, 1);
    a.setSliceScalar('::2', -1);
    expect(items(a)).toEqual([-1, 1, -1, 3, -1, 5, -1, 7, -1, 9]);
  });
});

// ---------------------------------------------------------------------------
// setSliceArray
// ---------------------------------------------------------------------------

describe('setSliceArray', () => {
  it('should assign array to a row', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const val = array([10, 20, 30], [3]);
    a.setSliceArray('1', val);
    expect(items(a)).toEqual([1, 2, 3, 10, 20, 30]);
  });

  it('should assign broadcasted scalar array', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const val = fromFloat64Array(new Float64Array([0]), []);
    a.setSliceArray('0', val);
    expect(items(a)).toEqual([0, 0, 0, 4, 5, 6]);
  });

  it('should handle overlapping self-assignment like NumPy', () => {
    const a = array([1, 2, 3, 4], [4]);
    const src = a.getItem('0:3');
    a.setSliceArray('1:4', src);
    expect(items(a)).toEqual([1, 1, 2, 3]);
  });
});

// ---------------------------------------------------------------------------
// setBooleanMaskScalar
// ---------------------------------------------------------------------------

describe('setBooleanMaskScalar', () => {
  it('should set masked elements to scalar', () => {
    const a = array([1, 2, 3, 4, 5], [5]);
    const mask = array([1, 0, 1, 0, 1], [5], 'bool');
    a.setBooleanMaskScalar(mask, 0);
    expect(items(a)).toEqual([0, 2, 0, 4, 0]);
  });

  it('should work on 2D arrays', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const mask = array([1, 0, 0, 1], [2, 2], 'bool');
    a.setBooleanMaskScalar(mask, -1);
    expect(items(a)).toEqual([-1, 2, 3, -1]);
  });

  it('should throw on non-bool mask', () => {
    const a = array([1, 2, 3], [3]);
    const mask = array([1, 0, 1], [3], 'int32');
    expect(() => a.setBooleanMaskScalar(mask, 0)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// s template tag — integration with toSpecObjects
// ---------------------------------------------------------------------------

describe('s template tag integration', () => {
  it('should parse and use with toSpecObjects', () => {
    const keys = s`1:3, ::2`;
    const specs = toSpecObjects(keys);
    expect(specs.length).toBe(2);
    expect(specs[0].type).toBe('slice');
    expect(specs[1].type).toBe('slice');
  });
});

// ---------------------------------------------------------------------------
// Phase 3 audit — additional edge case tests
// ---------------------------------------------------------------------------

describe('getItem — 0-d edge cases', () => {
  it('should return 0-d view with ellipsis on 0-d', () => {
    const a = fromFloat64Array(new Float64Array([42]), []);
    const r = a.getItem('...');
    expect(r.ndim).toBe(0);
    expect(r.item([])).toBe(42);
    expect(r.isView).toBe(true);
  });

  it('should insert newaxis on 0-d via string', () => {
    const a = fromFloat64Array(new Float64Array([5]), []);
    const r = a.getItem('newaxis');
    expect(r.shape).toEqual([1]);
    expect(r.item([0])).toBe(5);
  });

  it('should insert multiple newaxis on 0-d via specs', () => {
    const a = fromFloat64Array(new Float64Array([7]), []);
    const specs = [
      { type: 'newaxis' as const },
      { type: 'ellipsis' as const },
      { type: 'newaxis' as const },
    ];
    const r = a.getItemSpecs(specs);
    expect(r.shape).toEqual([1, 1]);
    expect(r.item([0, 0])).toBe(7);
  });
});

describe('booleanMask — non-contiguous and empty', () => {
  it('should work on transposed (non-contiguous) array', () => {
    const a = array([1, 2, 3, 4], [2, 2]);
    const t = a.T; // [[1,3],[2,4]]
    const mask = array([1, 0, 0, 1], [2, 2], 'bool');
    const r = t.booleanMask(mask);
    expect(r.shape).toEqual([2]);
    expect(items(r)).toEqual([1, 4]);
  });

  it('should handle empty (size-0) array', () => {
    const a = zeros([0]);
    const mask = array([], [0], 'bool');
    const r = a.booleanMask(mask);
    expect(r.shape).toEqual([0]);
    expect(r.size).toBe(0);
  });
});

describe('take — non-contiguous and 2D empty', () => {
  it('should work on transposed array', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const t = a.T; // shape [3, 2]: [[1,4],[2,5],[3,6]]
    const r = t.take([2, 0], 0);
    expect(r.shape).toEqual([2, 2]);
    expect(items(r)).toEqual([3, 6, 1, 4]);
  });

  it('should return shape [0, cols] for empty take axis 0 on 2D', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.take([], 0);
    expect(r.shape).toEqual([0, 3]);
    expect(r.size).toBe(0);
  });

  it('should return shape [rows, 0] for empty take axis 1 on 2D', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.take([], 1);
    expect(r.shape).toEqual([2, 0]);
    expect(r.size).toBe(0);
  });
});

describe('setItemScalar — 0-d', () => {
  it('should set value on 0-d array', () => {
    const a = fromFloat64Array(new Float64Array([10]), []);
    a.setItemScalar([], 99);
    expect(a.item([])).toBe(99);
  });
});

describe('setSliceScalar — empty slice no-op', () => {
  it('should not modify array for empty slice', () => {
    const a = array([1, 2, 3], [3]);
    a.setSliceScalar('2:0', 99);
    expect(items(a)).toEqual([1, 2, 3]);
  });
});

describe('setSliceArray — dtype cast and broadcast', () => {
  it('should assign broadcasted 0-d scalar array', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const scalar = fromFloat64Array(new Float64Array([0]), []);
    a.setSliceArray('0', scalar);
    expect(items(a)).toEqual([0, 0, 0, 4, 5, 6]);
  });
});

describe('getItem — step + newaxis combined', () => {
  it('should handle step slice with trailing newaxis', () => {
    const a = arange(0, 6, 1);
    const specs = [
      { type: 'slice' as const, step: 2 },
      { type: 'newaxis' as const },
    ];
    const r = a.getItemSpecs(specs);
    expect(r.shape).toEqual([3, 1]);
    expect(r.item([0, 0])).toBe(0);
    expect(r.item([1, 0])).toBe(2);
    expect(r.item([2, 0])).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// Phase 3 audit v2 — additional edge case tests
// ---------------------------------------------------------------------------

describe('toSpecObjects — empty Slice bug fix', () => {
  it('should convert bare {} as full slice', () => {
    const specs = toSpecObjects([{}]);
    expect(specs).toEqual([{ type: 'slice' }]);
  });

  it('should use bare {} slice with getItemSpecs', () => {
    const a = array([1, 2, 3], [3]);
    const r = a.getItemSpecs(toSpecObjects([{}]));
    expect(r.shape).toEqual([3]);
    expect(items(r)).toEqual([1, 2, 3]);
  });
});

describe('setBooleanMaskScalar — 0-d', () => {
  it('should set value on 0-d array when mask is true', () => {
    const a = fromFloat64Array(new Float64Array([10]), []);
    const mask = array([1], [], 'bool');
    a.setBooleanMaskScalar(mask, 99);
    expect(a.item([])).toBe(99);
  });

  it('should not modify 0-d array when mask is false', () => {
    const a = fromFloat64Array(new Float64Array([10]), []);
    const mask = array([0], [], 'bool');
    a.setBooleanMaskScalar(mask, 99);
    expect(a.item([])).toBe(10);
  });
});

describe('getItem — chained indexing on views with offset', () => {
  it('should chain getItem on a view with non-zero offset', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const row1 = a.getItem('1');
    expect(row1.shape).toEqual([3]);
    const sub = row1.getItem('0:2');
    expect(sub.shape).toEqual([2]);
    expect(items(sub)).toEqual([4, 5]);
  });
});

describe('getItem — 2D reverse both axes', () => {
  it('should reverse 2D array with ::-1, ::-1', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const r = a.getItem('::-1, ::-1');
    expect(r.shape).toEqual([2, 3]);
    expect(items(r)).toEqual([6, 5, 4, 3, 2, 1]);
  });
});

describe('setSliceScalar — step slice', () => {
  it('should fill with step slice on 2D', () => {
    const a = array([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);
    a.setSliceScalar(':, ::2', 0);
    // Columns 0, 2 set to 0
    expect(items(a)).toEqual([0, 2, 0, 0, 5, 0, 0, 8, 0]);
  });
});

describe('setSliceArray — shape mismatch error', () => {
  it('should throw on incompatible source shape', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const val = array([10, 20, 30, 40], [4]);
    expect(() => a.setSliceArray('0', val)).toThrow();
  });
});

describe('take — dtype preservation', () => {
  it('should preserve int32 dtype', () => {
    const a = array([10, 20, 30], [3], 'int32');
    const r = a.take([2, 0], 0);
    expect(r.dtype).toBe('int32');
    expect(items(r)).toEqual([30, 10]);
  });
});

describe('booleanMask — dtype preservation', () => {
  it('should preserve uint8 dtype', () => {
    const a = array([10, 20, 30], [3], 'uint8');
    const mask = array([1, 0, 1], [3], 'bool');
    const r = a.booleanMask(mask);
    expect(r.dtype).toBe('uint8');
    expect(items(r)).toEqual([10, 30]);
  });
});

describe('getItem — 3D ellipsis in middle position', () => {
  it('should handle a[0, ..., 0] on 3D array', () => {
    const data = Array.from({ length: 24 }, (_, i) => i);
    const a = array(data, [2, 3, 4]);
    const specs = [
      { type: 'index' as const, value: 0 },
      { type: 'ellipsis' as const },
      { type: 'index' as const, value: 0 },
    ];
    const r = a.getItemSpecs(specs);
    expect(r.shape).toEqual([3]);
    expect(r.item([0])).toBe(0);  // a[0,0,0]
    expect(r.item([1])).toBe(4);  // a[0,1,0]
    expect(r.item([2])).toBe(8);  // a[0,2,0]
  });
});

describe('setSliceArray — broadcast row to 2D', () => {
  it('should broadcast 1D row to fill all rows', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    const row = array([10, 20, 30], [3]);
    a.setSliceArray(':', row);
    expect(items(a)).toEqual([10, 20, 30, 10, 20, 30]);
  });
});

describe('setItemScalar — int32 truncation', () => {
  it('should truncate float value when setting on int32 array', () => {
    const a = array([0, 0, 0], [3], 'int32');
    a.setItemScalar([1], 42.7);
    expect(a.item([1])).toBe(42);
  });
});
