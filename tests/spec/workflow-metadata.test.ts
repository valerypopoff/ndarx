import { expect, it } from 'vitest';
import * as np from '../../js/index.js';
import { withFloat64Scope } from '../../js/index.js';
import { invokeStableBackendMethod } from '../../js/loader.js';
import { unwrapSupportedArray } from '../../js/supported-facade-internal.js';

function check(array: ReturnType<typeof np.fromFloat64Array>) {
  const backend = invokeStableBackendMethod(unwrapSupportedArray(array), 'metadata') as Record<string, unknown>;
  for (const key of ['shape', 'strides', 'dtype', 'ndim', 'size', 'nbytes', 'itemSize',
    'isView', 'isCContiguous', 'isFContiguous']) {
    const expected = backend[key];
    expect(Reflect.get(array, key), key).toEqual(key === 'shape' || key === 'strides'
      ? Array.from(expected as ArrayLike<number>) : expected);
  }
}

it('matches backend layout for fresh products, centered matrices and channel energies', () => {
  for (const [rows, width, outputs] of [[1,1,1], [1,3,2], [5,1,3], [9,3,1], [10,4,2]]) {
    const x = Float64Array.from({length: rows * width}, (_, i) => i);
    const a = np.fromFloat64Array(x, [rows, width]);
    const w = np.fromFloat64Array(new Float64Array(width * outputs).fill(1), [width, outputs]);
    const mean = np.mean(a, {axis: -2});
    const centered = np.subtract(a, mean);
    const scores = np.matmul(centered, w);
    const energy = np.multiply(scores, scores);
    for (const result of [mean, centered, scores, energy, np.matmul(a, mean),
      np.mean(energy, {axis: 0}), np.multiply(mean, mean)]) check(result);
    const before = np.toTypedArray(energy);
    const actual = withFloat64Scope(s => {
      const input = s.from(x, [rows, width]);
      const z = s.matmul(s.subtract(input, s.meanAlong(input, 0)), s.borrow(w));
      return s.read(s.multiply(z,z));
    });
    expect(actual).toEqual(before);
    expect(np.toTypedArray(energy)).toEqual(before);
  }
});

it('keeps vector and matrix target layouts distinct and rejects invalid inputs', () => {
  const a = np.array([[1,0],[0,1],[1,1]]);
  check(np.lstsq(a, np.array([1,2,3])));
  check(np.lstsq(a, np.array([[1],[2],[3]])));
  expect(() => withFloat64Scope(s => s.read(s.from(new Float64Array(3), [2,2])))).toThrow();
  expect(() => np.multiply(a, np.array([1,2,3]))).toThrow();
  check(np.multiply(a, np.array([1,2])));
});
