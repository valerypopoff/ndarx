/**
 * Gold comparison tests for ndarx.
 *
 * Loads NumPy-generated .npy fixtures and compares against ndarx output.
 * This validates that ndarx produces bit-identical (or tolerance-close)
 * results to NumPy for all implemented operations.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readNpy, allClose, type FixtureMeta } from '../harness/npy-reader.js';
import { zeros, ones, full, arange, linspace, array, fromFloat64Array } from '../../js/experimental.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const FIXTURES_DIR = join(__dirname, 'fixtures');

/** Load a fixture's metadata. */
function loadMeta(name: string): FixtureMeta {
  const metaPath = join(FIXTURES_DIR, name, 'meta.json');
  return JSON.parse(readFileSync(metaPath, 'utf-8'));
}

/** Load a fixture's .npy data as f64 values. */
function loadNpyAsF64(name: string): { values: number[]; meta: FixtureMeta } {
  const npy = readNpy(join(FIXTURES_DIR, name, 'result.npy'));
  const meta = loadMeta(name);
  // Convert typed array to number[]
  const values: number[] = [];
  for (let i = 0; i < npy.data.length; i++) {
    const v = npy.data[i];
    values.push(typeof v === 'bigint' ? Number(v) : v);
  }
  return { values, meta };
}

/** Extract all element values from an ndarx array by iterating in C order. */
function extractValues(arr: ReturnType<typeof zeros>, shape: number[]): number[] {
  const size = shape.length === 0 ? 1 : shape.reduce((a, b) => a * b, 1);
  const values: number[] = [];

  if (shape.length === 0) {
    values.push(arr.item([]));
    return values;
  }

  // Iterate in C order through all indices
  const indices = new Array(shape.length).fill(0);
  for (let i = 0; i < size; i++) {
    values.push(arr.item(indices));
    // Increment indices (C order: last axis fastest)
    for (let d = shape.length - 1; d >= 0; d--) {
      indices[d]++;
      if (indices[d] < shape[d]) break;
      indices[d] = 0;
    }
  }
  return values;
}

// ---------------------------------------------------------------------------
// zeros
// ---------------------------------------------------------------------------

describe('Gold: zeros', () => {
  it('zeros_1d matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('zeros_1d');
    const a = zeros([5]);
    expect(a.shape).toEqual(meta.shape);
    expect(a.dtype).toBe('float64');
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('zeros_2d matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('zeros_2d');
    const a = zeros([3, 4]);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('zeros_0d matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('zeros_0d');
    const a = zeros([]);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, []);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('zeros_f32 matches NumPy', () => {
    const { meta } = loadNpyAsF64('zeros_f32');
    const a = zeros([3, 4], 'float32');
    expect(a.shape).toEqual(meta.shape);
    expect(a.dtype).toBe('float32');
    // All zeros, just verify shape and dtype
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 4; j++)
        expect(a.item([i, j])).toBe(0);
  });

  it('zeros_i32 matches NumPy', () => {
    const { meta } = loadNpyAsF64('zeros_i32');
    const a = zeros([5], 'int32');
    expect(a.dtype).toBe('int32');
    expect(a.size).toBe(meta.size);
  });

  it('zeros_bool matches NumPy', () => {
    const { meta } = loadNpyAsF64('zeros_bool');
    const a = zeros([3], 'bool');
    expect(a.dtype).toBe('bool');
    expect(a.size).toBe(meta.size);
  });

  it('zeros_3d matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('zeros_3d');
    const a = zeros([2, 3, 4]);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// ones
// ---------------------------------------------------------------------------

describe('Gold: ones', () => {
  it('ones_1d matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('ones_1d');
    const a = ones([5]);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('ones_2d matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('ones_2d');
    const a = ones([3, 4]);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('ones_int32 matches NumPy', () => {
    const { meta } = loadNpyAsF64('ones_int32');
    const a = ones([3, 4], 'int32');
    expect(a.shape).toEqual(meta.shape);
    expect(a.dtype).toBe('int32');
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 4; j++)
        expect(a.item([i, j])).toBe(1);
  });

  it('ones_f32 matches NumPy', () => {
    const { meta } = loadNpyAsF64('ones_f32');
    const a = ones([3], 'float32');
    expect(a.dtype).toBe('float32');
    expect(a.size).toBe(meta.size);
  });

  it('ones_0d matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('ones_0d');
    const a = ones([]);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, []);
    expect(allClose(actual, values).close).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// full
// ---------------------------------------------------------------------------

describe('Gold: full', () => {
  it('full_2d matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('full_2d');
    const a = full([3, 4], 7.0);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('full_1d matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('full_1d');
    const a = full([5], 2.5);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('full_i32 matches NumPy', () => {
    const { meta } = loadNpyAsF64('full_i32');
    const a = full([2, 3], 42, 'int32');
    expect(a.shape).toEqual(meta.shape);
    expect(a.dtype).toBe('int32');
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 3; j++)
        expect(a.item([i, j])).toBe(42);
  });

  it('full_0d matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('full_0d');
    const a = full([], 99.5);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, []);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('full_neg matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('full_neg');
    const a = full([3], -3.14);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// arange
// ---------------------------------------------------------------------------

describe('Gold: arange', () => {
  it('arange_basic matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('arange_basic');
    const a = arange(10);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('arange_start_stop matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('arange_start_stop');
    const a = arange(2, 7);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('arange_step matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('arange_step');
    const a = arange(0, 10, 0.5);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('arange_step2 matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('arange_step2');
    const a = arange(0, 10, 2);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('arange_neg_step matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('arange_neg_step');
    const a = arange(5, 0, -1);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('arange_i32 matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('arange_i32');
    const a = arange(0, 5, 1, 'int32');
    expect(a.dtype).toBe('int32');
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// linspace
// ---------------------------------------------------------------------------

describe('Gold: linspace', () => {
  it('linspace_100 matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('linspace_100');
    const a = linspace(0, 1, 100);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('linspace_5 matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('linspace_5');
    const a = linspace(0, 1, 5);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('linspace_1 matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('linspace_1');
    const a = linspace(5, 10, 1);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('linspace_neg matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('linspace_neg');
    const a = linspace(1, -1, 3);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// array
// ---------------------------------------------------------------------------

describe('Gold: array', () => {
  it('array_1d matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('array_1d');
    const a = array([1.0, 2.0, 3.0], [3]);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('array_2d matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('array_2d');
    const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('array_i32 matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('array_i32');
    const a = array([10, 20, 30], [3], 'int32');
    expect(a.dtype).toBe('int32');
    expect(a.shape).toEqual(meta.shape);
    const actual = extractValues(a, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// reshape
// ---------------------------------------------------------------------------

describe('Gold: reshape', () => {
  it('reshape_3x4 matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('reshape_3x4');
    const a = arange(12);
    const r = a.reshape([3, 4]);
    expect(r.shape).toEqual(meta.shape);
    const actual = extractValues(r, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('reshape_to_12 matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('reshape_to_12');
    const a = arange(12);
    const r = a.reshape([12]);
    expect(r.shape).toEqual(meta.shape);
    const actual = extractValues(r, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('reshape_to_2x6 matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('reshape_to_2x6');
    const a = arange(12);
    const r = a.reshape([2, 6]);
    expect(r.shape).toEqual(meta.shape);
    const actual = extractValues(r, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('reshape_to_2x2x3 matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('reshape_to_2x2x3');
    const a = arange(12);
    const r = a.reshape([2, 2, 3]);
    expect(r.shape).toEqual(meta.shape);
    const actual = extractValues(r, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });

  it('reshape_infer matches NumPy', () => {
    const { values, meta } = loadNpyAsF64('reshape_infer');
    const a = arange(12);
    const r = a.reshape([6, -1]);
    expect(r.shape).toEqual(meta.shape);
    const actual = extractValues(r, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// transpose
// ---------------------------------------------------------------------------

describe('Gold: transpose', () => {
  it('transpose_3x4 matches NumPy', () => {
    const meta = loadMeta('transpose_3x4');
    // NumPy: arange(12).reshape(3,4).T -> shape (4,3)
    // T[i,j] = original[j,i] = j*4 + i
    const a = arange(12);
    const r = a.reshape([3, 4]);
    const t = r.T;
    expect(t.shape).toEqual(meta.shape);
    // Verify element-by-element: t[i,j] = r[j,i] = j*4+i
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 3; j++) {
        expect(t.item([i, j])).toBe(j * 4 + i);
      }
    }
  });

  it('transpose_3d matches NumPy', () => {
    const meta = loadMeta('transpose_3d');
    // NumPy: arange(24).reshape(2,3,4).T -> shape (4,3,2)
    // T[i,j,k] = original[k,j,i] = k*12 + j*4 + i
    const a = arange(24);
    const r = a.reshape([2, 3, 4]);
    const t = r.T;
    expect(t.shape).toEqual(meta.shape);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 3; j++) {
        for (let k = 0; k < 2; k++) {
          expect(t.item([i, j, k])).toBe(k * 12 + j * 4 + i);
        }
      }
    }
  });

  it('transpose_1d matches NumPy (identity)', () => {
    const { values, meta } = loadNpyAsF64('transpose_1d');
    const a = arange(5);
    const t = a.T;
    expect(t.shape).toEqual(meta.shape);
    const actual = extractValues(t, meta.shape);
    expect(allClose(actual, values).close).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Metadata validation
// ---------------------------------------------------------------------------

describe('Gold: metadata consistency', () => {
  const fixtures = [
    'zeros_1d', 'zeros_2d', 'zeros_0d', 'zeros_3d',
    'ones_1d', 'ones_2d', 'ones_0d',
    'full_2d', 'full_1d', 'full_0d', 'full_neg',
    'arange_basic', 'arange_step', 'arange_step2',
    'linspace_100', 'linspace_5',
    'reshape_3x4', 'reshape_to_12',
  ];

  for (const name of fixtures) {
    it(`${name}: .npy shape matches meta.json shape`, () => {
      const npy = readNpy(join(FIXTURES_DIR, name, 'result.npy'));
      const meta = loadMeta(name);
      expect(npy.shape).toEqual(meta.shape);
    });

    it(`${name}: .npy dtype matches meta.json dtype`, () => {
      const npy = readNpy(join(FIXTURES_DIR, name, 'result.npy'));
      const meta = loadMeta(name);
      expect(npy.dtype).toBe(meta.dtype);
    });
  }
});
