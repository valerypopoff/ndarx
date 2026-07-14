import { describe, expect, it } from 'vitest';
import {
  frombuffer,
  array,
} from '../../js/index.js';
import {
  pi,
  e,
  euler_gamma,
  inf,
  nan,
} from '../../js/experimental.js';
import type {
  NDArray,
} from '../../js/index.js';
import type {
  NumpyDTypeLike,
  AxisLike,
  ShapeLike,
  NumpyArrayLike,
  NumpyFromBufferOptions,
} from '../../js/experimental.js';

describe('NumPy compatibility partials', () => {
  it('exports NumPy-style constants with expected values', () => {
    expect(pi).toBe(Math.PI);
    expect(e).toBe(Math.E);
    expect(euler_gamma).toBeCloseTo(0.5772156649015329, 15);
    expect(inf).toBe(Number.POSITIVE_INFINITY);
    expect(Number.isNaN(nan)).toBe(true);
  });

  it('frombuffer defaults match NumPy-like defaults (float64, count=-1, offset=0)', () => {
    const raw = Buffer.alloc(8 * 2);
    raw.writeDoubleLE(1.25, 0);
    raw.writeDoubleLE(2.5, 8);

    const a = frombuffer(raw);
    expect(a.shape).toEqual([2]);
    expect(a.dtype).toBe('float64');
    expect(a.toF64Array()).toEqual([1.25, 2.5]);
  });

  it('type aliases provide NumPy-like typing contracts', () => {
    const dtype: NumpyDTypeLike = 'float64';
    const axis: AxisLike = [0, 1];
    const shape: ShapeLike = [2, 3];
    const arrayLike: NumpyArrayLike = [[1, 2], [3, 4]];
    const opts: NumpyFromBufferOptions = { dtype: 'float64', count: 2, offset: 0 };

    const nd: NDArray = array(arrayLike, dtype);
    expect(nd.shape).toEqual([2, 2]);
    expect(axis).toEqual([0, 1]);
    expect(shape).toEqual([2, 3]);
    expect(opts.count).toBe(2);
  });
});
