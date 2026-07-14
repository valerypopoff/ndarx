/**
 * View vs Copy Semantics (Evaluation Plan — Section A.5)
 *
 * Verifies the NumPy memory model:
 *   - Operations that return *views* (transpose, slice, C-contiguous reshape)
 *     share the underlying buffer with the original array.
 *   - Operations that return *copies* (flatten, astype, reshape of
 *     non-contiguous input, copy()) do NOT share buffer.
 *   - Mutations via a view propagate to the base array (and vice-versa).
 */

import { describe, it, expect } from 'vitest';
import { arange, zeros } from '../../js/experimental.js';

// ---------------------------------------------------------------------------
// Transpose
// ---------------------------------------------------------------------------

describe('transpose — view semantics', () => {
  it('a.T shares memory with a', () => {
    const a = arange(12).reshape([3, 4]);
    expect(a.T.sharesMemory(a)).toBe(true);
  });

  it('a.T has reversed shape', () => {
    const a = arange(12).reshape([3, 4]);
    expect(a.T.shape).toEqual([4, 3]);
  });

  it('mutation through transpose view propagates to base', () => {
    const a = arange(6).reshape([2, 3]);
    const t = a.T; // shape [3, 2]; t[i,j] = a[j,i]
    t.setItemScalar([0, 0], 99); // t[0,0] = a[0,0]
    expect(a.item([0, 0])).toBe(99);
  });

  it('mutation of base propagates through transpose view', () => {
    const a = arange(6).reshape([2, 3]);
    const t = a.T; // t[2,1] = a[1,2]
    a.setItemScalar([1, 2], 42);
    expect(t.item([2, 1])).toBe(42);
  });

  it('double transpose has correct shape and is still a view', () => {
    const a = arange(12).reshape([3, 4]);
    const tt = a.T.T;
    expect(tt.shape).toEqual([3, 4]);
    expect(tt.sharesMemory(a)).toBe(true);
  });

  it('double transpose values match original', () => {
    const a = arange(12).reshape([3, 4]);
    const tt = a.T.T;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 4; j++) {
        expect(tt.item([i, j])).toBe(a.item([i, j]));
      }
    }
  });

  it('1-D transpose is identity (shape unchanged)', () => {
    const a = arange(5);
    expect(a.T.shape).toEqual([5]);
    expect(a.T.sharesMemory(a)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Slice / getItem
// ---------------------------------------------------------------------------

describe('slice — view semantics', () => {
  it('1-D slice shares memory with original', () => {
    const a = arange(10);
    const s = a.getItem('2:5');
    expect(s.sharesMemory(a)).toBe(true);
  });

  it('2-D row slice shares memory', () => {
    const a = arange(12).reshape([3, 4]);
    const s = a.getItem('0:2, :');
    expect(s.sharesMemory(a)).toBe(true);
  });

  it('2-D column slice shares memory', () => {
    const a = arange(12).reshape([3, 4]);
    const s = a.getItem(':, 1:3');
    expect(s.sharesMemory(a)).toBe(true);
  });

  it('mutation via slice updates base', () => {
    const a = arange(10);
    const s = a.getItem('2:5'); // s = [2,3,4]
    s.setItemScalar([0], 99);   // s[0] = a[2]
    expect(a.item([2])).toBe(99);
  });

  it('mutation of base updates slice', () => {
    const a = arange(10);
    const s = a.getItem('3:7'); // s[1] = a[4]
    a.setItemScalar([4], 77);
    expect(s.item([1])).toBe(77);
  });

  it('sliced shape is correct', () => {
    const a = arange(12).reshape([3, 4]);
    const s = a.getItem('0:2, 1:3');
    expect(s.shape).toEqual([2, 2]);
  });
});

// ---------------------------------------------------------------------------
// Reshape (C-contiguous input → view)
// ---------------------------------------------------------------------------

describe('reshape — C-contiguous view', () => {
  it('reshape of C-contiguous 1-D array shares memory', () => {
    const a = arange(12);
    const r = a.reshape([3, 4]);
    expect(r.sharesMemory(a)).toBe(true);
  });

  it('reshape of C-contiguous 2-D array shares memory', () => {
    const a = arange(12).reshape([3, 4]);
    const r = a.reshape([4, 3]);
    expect(r.sharesMemory(a)).toBe(true);
  });

  it('reshape values are correct', () => {
    const a = arange(6);
    const r = a.reshape([2, 3]);
    expect(r.item([0, 0])).toBe(0);
    expect(r.item([0, 2])).toBe(2);
    expect(r.item([1, 0])).toBe(3);
    expect(r.item([1, 2])).toBe(5);
  });

  it('mutation of reshaped view updates base', () => {
    const a = arange(6);
    const r = a.reshape([2, 3]);
    r.setItemScalar([1, 1], 99); // [1,1] = flat index 4
    expect(a.item([4])).toBe(99);
  });

  it('mutation of base updates reshaped view', () => {
    const a = arange(6);
    const r = a.reshape([2, 3]);
    a.setItemScalar([2], 55); // flat 2 = r[0,2]
    expect(r.item([0, 2])).toBe(55);
  });
});

// ---------------------------------------------------------------------------
// Reshape (non-contiguous input → copy)
// ---------------------------------------------------------------------------

describe('reshape — non-contiguous forces copy', () => {
  it('reshape of transposed array does NOT share memory with transpose', () => {
    const a = arange(12).reshape([3, 4]);
    const t = a.T; // non-contiguous (F-order view), shape [4,3]
    const r = t.reshape([12]);
    // t is not C-contiguous; reshape must copy → no longer shares memory
    expect(r.sharesMemory(a)).toBe(false);
  });

  it('values are correct after copy-reshape of transposed array', () => {
    const a = arange(12).reshape([3, 4]);
    const t = a.T; // t flattened in C order = columns of a
    const r = t.reshape([12]);
    // a = [[0,1,2,3],[4,5,6,7],[8,9,10,11]]
    // t = [[0,4,8],[1,5,9],[2,6,10],[3,7,11]]
    // r = [0,4,8,1,5,9,2,6,10,3,7,11]
    expect(r.item([0])).toBe(0);
    expect(r.item([1])).toBe(4);
    expect(r.item([2])).toBe(8);
    expect(r.item([3])).toBe(1);
  });

  it('mutating copy-reshape does not affect original', () => {
    const a = arange(6).reshape([2, 3]);
    const t = a.T;
    const r = t.reshape([6]);
    r.setItemScalar([0], 99);
    expect(a.item([0, 0])).toBe(0); // original unchanged
  });
});

// ---------------------------------------------------------------------------
// flatten — always a copy
// ---------------------------------------------------------------------------

describe('flatten — always a copy', () => {
  it('flatten of C-contiguous array does not share memory', () => {
    const a = arange(12).reshape([3, 4]);
    const f = a.flatten();
    expect(f.sharesMemory(a)).toBe(false);
  });

  it('flatten of transposed array does not share memory', () => {
    const a = arange(12).reshape([3, 4]);
    const f = a.T.flatten();
    expect(f.sharesMemory(a)).toBe(false);
  });

  it('mutating flattened copy does not affect original', () => {
    const a = arange(6).reshape([2, 3]);
    const f = a.flatten();
    f.setItemScalar([0], 99);
    expect(a.item([0, 0])).toBe(0);
  });

  it('flatten values are in C order', () => {
    const a = arange(6).reshape([2, 3]);
    const f = a.flatten();
    expect(f.shape).toEqual([6]);
    for (let i = 0; i < 6; i++) {
      expect(f.item([i])).toBe(i);
    }
  });

  it('flatten of transposed array gives column-major values', () => {
    const a = arange(6).reshape([2, 3]);
    // a = [[0,1,2],[3,4,5]], a.T = [[0,3],[1,4],[2,5]]
    // a.T.flatten() in C order = [0,3,1,4,2,5]
    const f = a.T.flatten();
    expect(f.item([0])).toBe(0);
    expect(f.item([1])).toBe(3);
    expect(f.item([2])).toBe(1);
    expect(f.item([3])).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// copy() — explicit copy
// ---------------------------------------------------------------------------

describe('copy — explicit copy', () => {
  it('copy() does not share memory', () => {
    const a = arange(6);
    const c = a.copy();
    expect(c.sharesMemory(a)).toBe(false);
  });

  it('mutating copy does not affect original', () => {
    const a = arange(6);
    const c = a.copy();
    c.setItemScalar([0], 99);
    expect(a.item([0])).toBe(0);
  });

  it('mutating original after copy does not affect copy', () => {
    const a = arange(6);
    const c = a.copy();
    a.setItemScalar([3], 77);
    expect(c.item([3])).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// astype — always a copy
// ---------------------------------------------------------------------------

describe('astype — always a copy', () => {
  it('astype to different dtype does not share memory', () => {
    const a = zeros([3], 'float64');
    const b = a.astype('int32');
    expect(b.sharesMemory(a)).toBe(false);
  });

  it('astype to same dtype does not share memory', () => {
    const a = zeros([3], 'float64');
    const b = a.astype('float64');
    expect(b.sharesMemory(a)).toBe(false);
  });

  it('mutating astype result does not affect original', () => {
    const a = arange(4);
    const b = a.astype('int32');
    b.setItemScalar([0], 99);
    expect(a.item([0])).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Chained views
// ---------------------------------------------------------------------------

describe('chained views', () => {
  it('transpose then slice still shares memory with base', () => {
    const a = arange(12).reshape([3, 4]);
    const view = a.T.getItem(':, 0:2');
    expect(view.sharesMemory(a)).toBe(true);
  });

  it('slice then C-contiguous reshape shares memory with base', () => {
    const a = arange(12).reshape([3, 4]);
    const s = a.getItem('0:2, :'); // shape [2,4] — C-contiguous
    const r = s.reshape([8]);
    expect(r.sharesMemory(a)).toBe(true);
  });

  it('mutation through chained view propagates to original', () => {
    const a = arange(12).reshape([3, 4]);
    // a.T[:, 0:2] is a view of a; a.T[i,j] = a[j,i]
    // so a.T[0, 0] = a[0, 0]
    const view = a.T.getItem(':, 0:2');
    view.setItemScalar([0, 0], 111); // T[0,0] = a[0,0]
    expect(a.item([0, 0])).toBe(111);
  });
});
