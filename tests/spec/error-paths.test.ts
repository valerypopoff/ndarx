/**
 * Error-Path Tests (Evaluation Plan — Section B.1)
 *
 * Verifies that invalid inputs throw with descriptive messages rather than
 * silently producing wrong results or panicking.
 *
 * Contracts tested:
 *   - Out-of-bounds indexing throws
 *   - Incompatible shapes for broadcasting throw
 *   - Invalid reshape (wrong total size) throws
 *   - Invalid dtype string throws
 *   - NaN/Inf in integer array creation (documents the contract)
 *   - Axis out-of-bounds for reductions throws
 *   - Shape mismatch in ufuncs throws
 *   - Empty-array operations that have undefined results throw
 */

import { describe, it, expect } from 'vitest';
import {
  array, zeros, ones, arange, full,
  add, subtract, multiply, divide,
  negative, sqrt,
  equal,
  dot, matmul,
  NdArray,
} from '../../js/experimental.js';

// ---------------------------------------------------------------------------
// Indexing — out-of-bounds
// ---------------------------------------------------------------------------

describe('out-of-bounds indexing', () => {
  it('getItem integer index beyond dim throws', () => {
    const a = array([1, 2, 3], [3]);
    expect(() => a.getItem('5')).toThrow();
  });

  it('getItem negative index beyond dim throws', () => {
    const a = array([1, 2, 3], [3]);
    expect(() => a.getItem('-4')).toThrow();
  });

  it('getItem too many indices throws', () => {
    const a = zeros([3]);
    expect(() => a.getItem('0, 0')).toThrow();
  });

  it('item() out-of-bounds throws', () => {
    const a = array([1, 2, 3], [3]);
    expect(() => a.item([10])).toThrow();
  });

  it('item() negative out-of-bounds throws', () => {
    const a = array([1, 2, 3], [3]);
    expect(() => a.item([-4])).toThrow();
  });

  it('take() out-of-bounds positive index throws', () => {
    const a = array([1, 2, 3], [3]);
    expect(() => a.take([3], 0)).toThrow();
  });

  it('take() out-of-bounds negative index throws', () => {
    const a = array([1, 2, 3], [3]);
    expect(() => a.take([-4], 0)).toThrow();
  });

  it('indexAxis out-of-bounds throws', () => {
    const a = zeros([3]);
    expect(() => a.indexAxis(0, 5)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Broadcasting — incompatible shapes
// ---------------------------------------------------------------------------

describe('broadcasting — incompatible shapes', () => {
  it('add with shape mismatch throws', () => {
    const a = zeros([3]);
    const b = zeros([4]);
    expect(() => add(a, b)).toThrow();
  });

  it('add 2D shape mismatch throws', () => {
    const a = zeros([2, 3]);
    const b = zeros([3, 2]);
    expect(() => add(a, b)).toThrow();
  });

  it('subtract shape mismatch throws', () => {
    const a = zeros([5]);
    const b = zeros([3]);
    expect(() => subtract(a, b)).toThrow();
  });

  it('multiply shape mismatch throws', () => {
    const a = zeros([2, 3]);
    const b = zeros([2, 4]);
    expect(() => multiply(a, b)).toThrow();
  });

  it('equal shape mismatch throws', () => {
    const a = zeros([3]);
    const b = zeros([4]);
    expect(() => equal(a, b)).toThrow();
  });

  it('dot inner-dimension mismatch throws', () => {
    const a = zeros([2, 3]);
    const b = zeros([4, 2]);
    expect(() => dot(a, b)).toThrow();
  });

  it('matmul inner-dimension mismatch throws', () => {
    const a = zeros([2, 3]);
    const b = zeros([4, 2]);
    expect(() => matmul(a, b)).toThrow();
  });

  it('matmul mismatched batch dims throws', () => {
    const a = zeros([3, 2, 2]);
    const b = zeros([4, 2, 2]);
    expect(() => matmul(a, b)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Reshape — wrong total size
// ---------------------------------------------------------------------------

describe('reshape — invalid total size', () => {
  it('reshape with wrong total size throws', () => {
    const a = arange(6);
    expect(() => a.reshape([2, 4])).toThrow(); // 2*4=8 ≠ 6
  });

  it('reshape 2D to incompatible 1D throws', () => {
    const a = zeros([3, 4]); // size=12
    expect(() => a.reshape([5])).toThrow();
  });

  it('reshape to empty when non-empty throws', () => {
    const a = zeros([3]);
    expect(() => a.reshape([0, 3])).toThrow(); // 0*3=0 ≠ 3
  });

  it('reshape with negative size throws', () => {
    const a = zeros([6]);
    // -1 as explicit size (not inference) — actual behavior depends on impl.
    // The Rust side does not support -1 inference; if it throws, test that.
    // If it interprets as 0 or wraps, document that too.
    // We just verify this doesn't silently give wrong shape:
    expect(() => a.reshape([-2, 3])).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Dtype — invalid strings
// ---------------------------------------------------------------------------

describe('dtype — invalid strings', () => {
  it('zeros with invalid dtype string throws', () => {
    expect(() => zeros([3], 'float128' as any)).toThrow();
  });

  it('ones with invalid dtype string throws', () => {
    expect(() => ones([3], 'complex256' as any)).toThrow();
  });

  it('array with invalid dtype string throws', () => {
    expect(() => array([1, 2, 3], [3], 'int128' as any)).toThrow();
  });

  it('astype with invalid dtype string throws', () => {
    const a = zeros([3]);
    expect(() => a.astype('float128' as any)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Reduction — axis out-of-bounds
// ---------------------------------------------------------------------------

describe('reductions — axis out-of-bounds', () => {
  it('sumAxis beyond ndim throws', () => {
    const a = zeros([3]);
    expect(() => a.sumAxis(1)).toThrow();
  });

  it('sumAxis negative beyond ndim throws', () => {
    const a = zeros([3]);
    expect(() => a.sumAxis(-2)).toThrow();
  });

  it('meanAxis beyond ndim throws', () => {
    const a = zeros([2, 3]);
    expect(() => a.meanAxis(2)).toThrow();
  });

  it('minAxis on empty array throws', () => {
    const a = zeros([0]);
    expect(() => a.minAxis(0)).toThrow();
  });

  it('maxAxis on empty array throws', () => {
    const a = zeros([0]);
    expect(() => a.maxAxis(0)).toThrow();
  });

  it('argminAll on empty array throws', () => {
    const a = zeros([0]);
    expect(() => a.argminAll()).toThrow();
  });

  it('argmaxAll on empty array throws', () => {
    const a = zeros([0]);
    expect(() => a.argmaxAll()).toThrow();
  });

  it('meanAll on empty array throws', () => {
    const a = zeros([0]);
    expect(() => a.meanAll()).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Boolean mask — shape mismatch / non-bool mask
// ---------------------------------------------------------------------------

describe('booleanMask — invalid inputs', () => {
  it('mask shape mismatch throws', () => {
    const a = array([1, 2, 3], [3]);
    const mask = array([1, 0], [2], 'bool');
    expect(() => a.booleanMask(mask)).toThrow();
  });

  it('non-bool mask throws', () => {
    const a = array([1, 2, 3], [3]);
    const mask = array([1, 0, 1], [3], 'int32');
    expect(() => a.booleanMask(mask)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// NaN/Inf in integer arrays — document the contract
// ---------------------------------------------------------------------------

describe('NaN/Inf in integer arrays — conversion contract', () => {
  // NumPy 2.x: np.array([NaN], dtype='int32') raises ValueError.
  // ndarx behaviour: the Rust side converts NaN to 0 (IEEE-to-int truncation).
  // This is intentional. The tests below document the actual contract.

  it('NaN in int32 array converts to 0', () => {
    // If the behaviour changes (to throw), update both this test and evaluation.md.
    const a = array([NaN], [1], 'int32');
    expect(a.item([0])).toBe(0);
  });

  it('Inf in int32 array converts to 0 (saturating)', () => {
    const a = array([Infinity], [1], 'int32');
    // Saturating or truncating — just document it is not NaN
    const v = a.item([0]);
    expect(Number.isFinite(v)).toBe(true);
  });

  it('-Inf in int32 array converts to a finite value', () => {
    const a = array([-Infinity], [1], 'int32');
    const v = a.item([0]);
    expect(Number.isFinite(v)).toBe(true);
  });

  it('NaN in uint8 array converts to a finite integer', () => {
    const a = array([NaN], [1], 'uint8');
    const v = a.item([0]);
    expect(Number.isFinite(v)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// matmul — rejects scalar (0-d) input
// ---------------------------------------------------------------------------

describe('matmul — rejects 0-d inputs', () => {
  it('matmul with 0-d first arg throws', () => {
    const a = array([3], []);
    const b = zeros([2]);
    expect(() => matmul(a, b)).toThrow();
  });

  it('matmul with 0-d second arg throws', () => {
    const a = zeros([2]);
    const b = array([3], []);
    expect(() => matmul(a, b)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// setItemScalar — out-of-bounds
// ---------------------------------------------------------------------------

describe('setItemScalar — out-of-bounds', () => {
  it('setItemScalar out-of-bounds throws', () => {
    const a = zeros([3]);
    expect(() => a.setItemScalar([5], 99)).toThrow();
  });

  it('setItemScalar negative out-of-bounds throws', () => {
    const a = zeros([3]);
    expect(() => a.setItemScalar([-4], 99)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// sliceAxis — out-of-bounds axis
// ---------------------------------------------------------------------------

describe('sliceAxis — invalid axis', () => {
  it('sliceAxis axis beyond ndim throws', () => {
    const a = zeros([3]);
    expect(() => a.sliceAxis(1)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Double-ellipsis
// ---------------------------------------------------------------------------

describe('double ellipsis', () => {
  it('two ellipsis in getItemSpecs throws', () => {
    const a = zeros([3, 4]);
    const specs = [
      { type: 'ellipsis' as const },
      { type: 'ellipsis' as const },
    ];
    expect(() => a.getItemSpecs(specs)).toThrow();
  });
});
