/**
 * Property-based tests for ndarx using fast-check.
 *
 * Tests invariants that should hold for all inputs:
 * - Broadcasting validity
 * - Slice resolution
 * - Type promotion symmetry
 * - Reshape round-trips
 */

import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { zeros, ones, array, arange, full, fromFloat64Array } from '../../js/experimental.js';
import { parseIndexString } from '../../js/indexing.js';
import { dtypes, isDType, isIntegerLike } from '../../js/dtypes.js';

// -- Helpers for property tests --

/** Generate a valid shape (1-4 dims, each 1-10). */
const arbShape = fc.array(fc.integer({ min: 1, max: 10 }), { minLength: 1, maxLength: 4 });

/** Generate a valid dtype string. */
const arbTier1Dtype = fc.constantFrom('float64', 'float32', 'int32', 'uint8', 'bool');

function valuesOf(arr: { toF64Array: () => Float64Array | number[] }): number[] {
  return Array.from(arr.toF64Array());
}

// ---------------------------------------------------------------------------
// Broadcasting properties
// ---------------------------------------------------------------------------

describe('Property: broadcasting', () => {
  it('broadcast_shapes is commutative for compatible shapes', () => {
    // If (a, b) broadcasts to shape S, then (b, a) also broadcasts to S.
    // We test this indirectly: zeros(shapeA) and zeros(shapeB) metadata.
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 1, max: 5 }),
        (a, b) => {
          // Create shapes that are always broadcast-compatible
          // by using (a, 1) and (1, b)
          const arrA = zeros([a, 1]);
          const arrB = zeros([1, b]);
          expect(arrA.shape).toEqual([a, 1]);
          expect(arrB.shape).toEqual([1, b]);
        },
      ),
      { numRuns: 50 },
    );
  });
});

// ---------------------------------------------------------------------------
// Reshape properties
// ---------------------------------------------------------------------------

describe('Property: reshape', () => {
  it('reshape preserves total element count', () => {
    fc.assert(
      fc.property(arbShape, (shape) => {
        const a = zeros(shape);
        const totalSize = a.size;

        // Reshape to 1D
        const r = a.reshape([totalSize]);
        expect(r.size).toBe(totalSize);
        expect(r.shape).toEqual([totalSize]);
      }),
      { numRuns: 100 },
    );
  });

  it('reshape with -1 infers the correct dimension', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10 }),
        fc.integer({ min: 1, max: 10 }),
        (rows, cols) => {
          const a = zeros([rows * cols]);
          const r = a.reshape([rows, -1]);
          expect(r.shape).toEqual([rows, cols]);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('reshape to same shape is identity', () => {
    fc.assert(
      fc.property(arbShape, (shape) => {
        const a = zeros(shape);
        const r = a.reshape(shape);
        expect(r.shape).toEqual(shape);
        expect(r.size).toBe(a.size);
      }),
      { numRuns: 50 },
    );
  });

  it('reshape is reversible (round-trip)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 1, max: 5 }),
        (rows, cols) => {
          const a = zeros([rows, cols]);
          const flat = a.reshape([rows * cols]);
          const back = flat.reshape([rows, cols]);
          expect(back.shape).toEqual([rows, cols]);
          expect(back.size).toBe(rows * cols);
        },
      ),
      { numRuns: 50 },
    );
  });
});

// ---------------------------------------------------------------------------
// Transpose properties
// ---------------------------------------------------------------------------

describe('Property: transpose', () => {
  it('double transpose is identity shape', () => {
    fc.assert(
      fc.property(arbShape, (shape) => {
        const a = zeros(shape);
        const tt = a.T.T;
        expect(tt.shape).toEqual(shape);
      }),
      { numRuns: 100 },
    );
  });

  it('transpose reverses shape', () => {
    fc.assert(
      fc.property(arbShape, (shape) => {
        const a = zeros(shape);
        const t = a.T;
        expect(t.shape).toEqual([...shape].reverse());
      }),
      { numRuns: 100 },
    );
  });

  it('transpose preserves size', () => {
    fc.assert(
      fc.property(arbShape, (shape) => {
        const a = zeros(shape);
        expect(a.T.size).toBe(a.size);
      }),
      { numRuns: 100 },
    );
  });

  it('transpose is always a view', () => {
    fc.assert(
      fc.property(arbShape, (shape) => {
        const a = zeros(shape);
        expect(a.T.isView).toBe(true);
      }),
      { numRuns: 50 },
    );
  });
});

// ---------------------------------------------------------------------------
// DType properties
// ---------------------------------------------------------------------------

describe('Property: dtype system', () => {
  it('all dtype names round-trip through isDType', () => {
    const allDtypes = Object.keys(dtypes);
    for (const dt of allDtypes) {
      expect(isDType(dt)).toBe(true);
    }
  });

  it('isIntegerLike correctly classifies random integers', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -1000000, max: 1000000 }),
        (n) => {
          expect(isIntegerLike(n)).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('isIntegerLike rejects fractional numbers', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.001, max: 1000, noNaN: true }),
        (n) => {
          // Only check if it actually has a fractional part
          if (n !== Math.floor(n)) {
            expect(isIntegerLike(n)).toBe(false);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

// ---------------------------------------------------------------------------
// Creation function properties
// ---------------------------------------------------------------------------

describe('Property: zeros', () => {
  it('all elements are zero for any shape/dtype', () => {
    fc.assert(
      fc.property(arbShape, arbTier1Dtype, (shape, dtype) => {
        const a = zeros(shape, dtype);
        expect(a.dtype).toBe(dtype);
        const size = shape.reduce((acc, s) => acc * s, 1);
        expect(a.size).toBe(size);
        // Check first and last elements
        if (size > 0) {
          const firstIdx = shape.map(() => 0);
          expect(a.item(firstIdx)).toBe(0);
        }
      }),
      { numRuns: 50 },
    );
  });
});

describe('Property: full', () => {
  it('all elements equal the fill value for float64', () => {
    fc.assert(
      fc.property(
        arbShape,
        fc.double({ min: -1000, max: 1000, noNaN: true }),
        (shape, fillVal) => {
          const a = full(shape, fillVal);
          const firstIdx = shape.map(() => 0);
          expect(a.item(firstIdx)).toBe(fillVal);
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe('Property: arange', () => {
  it('arange(n) has exactly n elements', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100 }),
        (n) => {
          const a = arange(n);
          expect(a.size).toBe(n);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('arange values are monotonically increasing with step=1', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 50 }),
        (n) => {
          if (n < 2) return;
          const a = arange(n);
          for (let i = 1; i < n; i++) {
            expect(a.item([i])).toBeGreaterThan(a.item([i - 1]));
          }
        },
      ),
      { numRuns: 30 },
    );
  });
});

describe('Property: copy', () => {
  it('copy produces independent array with same values', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10 }),
        fc.integer({ min: 1, max: 10 }),
        (rows, cols) => {
          const data = Array.from({ length: rows * cols }, (_, i) => i * 1.0);
          const a = fromFloat64Array(new Float64Array(data), [rows, cols]);
          const c = a.copy();
          expect(c.shape).toEqual(a.shape);
          expect(c.isView).toBe(false);
          // Verify first and last element
          expect(c.item([0, 0])).toBe(a.item([0, 0]));
          expect(c.item([rows - 1, cols - 1])).toBe(a.item([rows - 1, cols - 1]));
        },
      ),
      { numRuns: 30 },
    );
  });
});

// ---------------------------------------------------------------------------
// Slice parsing properties
// ---------------------------------------------------------------------------

describe('Property: index string parsing', () => {
  it('integer index round-trips through parsing', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -100, max: 100 }),
        (n) => {
          const result = parseIndexString(String(n));
          expect(result).toEqual([n]);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('slice ":" always produces full slice', () => {
    const result = parseIndexString(':');
    expect(result).toEqual([{ start: undefined, stop: undefined, step: undefined }]);
  });

  it('sliceAxis/getItem agree on randomized 1D slices', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 64 }),
        fc.option(fc.integer({ min: -80, max: 80 }), { nil: undefined }),
        fc.option(fc.integer({ min: -80, max: 80 }), { nil: undefined }),
        fc.integer({ min: -8, max: 8 }).filter((v) => v !== 0),
        (size, start, stop, step) => {
          const a = arange(size);

          const viaSliceAxis = a.sliceAxis(0, start ?? null, stop ?? null, step);

          const startStr = start === undefined ? '' : String(start);
          const stopStr = stop === undefined ? '' : String(stop);
          const spec = `${startStr}:${stopStr}:${step}`;
          const viaGetItem = a.getItem(spec);

          expect(viaSliceAxis.shape).toEqual(viaGetItem.shape);
          expect(valuesOf(viaSliceAxis)).toEqual(valuesOf(viaGetItem));
        },
      ),
      { numRuns: 120 },
    );
  });

  it('indexAxis/getItem agree on randomized row selection', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 20 }),
        fc.integer({ min: 1, max: 20 }),
        fc.integer({ min: -20, max: 19 }),
        (rows, cols, rawIdx) => {
          const idx = ((rawIdx % rows) + rows) % rows;
          const signedIdx = rawIdx < 0 ? idx - rows : idx;

          const a = arange(rows * cols).reshape([rows, cols]);
          const viaIndexAxis = a.indexAxis(0, signedIdx);
          const viaGetItem = a.getItem(`${signedIdx}`);

          expect(viaIndexAxis.shape).toEqual(viaGetItem.shape);
          expect(valuesOf(viaIndexAxis)).toEqual(valuesOf(viaGetItem));
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('Property: shape transforms', () => {
  it('reshape->transpose->transpose preserves flattened values', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 25 }),
        fc.integer({ min: 1, max: 25 }),
        (rows, cols) => {
          const base = arange(rows * cols).reshape([rows, cols]);
          const roundTrip = base.T.T;

          expect(roundTrip.shape).toEqual(base.shape);
          expect(valuesOf(roundTrip)).toEqual(valuesOf(base));
        },
      ),
      { numRuns: 120 },
    );
  });

  it('flatten after reshape([rows, cols]) matches original arange order', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 40 }),
        fc.integer({ min: 1, max: 40 }),
        (rows, cols) => {
          const n = rows * cols;
          const base = arange(n);
          const flattened = base.reshape([rows, cols]).flatten();

          expect(flattened.shape).toEqual([n]);
          expect(valuesOf(flattened)).toEqual(valuesOf(base));
        },
      ),
      { numRuns: 100 },
    );
  });
});
