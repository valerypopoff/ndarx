import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

const single = (values: number[], shape = [values.length]) =>
  np.fromFloat32Array(Float32Array.from(values), shape);

describe('Float32 masking and filtering', () => {
  it('rounds thresholds once, in either order, and supports broadcast array pairs', () => {
    const values = Float32Array.of(NaN, -Infinity, -0, 0, 2 ** -149, 0.1, 1, 16777216, Infinity);
    const x = np.fromFloat32Array(values, [values.length]);
    const ops = [
      [np.equal, (a, b) => a === b], [np.notEqual, (a, b) => a !== b],
      [np.less, (a, b) => a < b], [np.lessEqual, (a, b) => a <= b],
      [np.greater, (a, b) => a > b], [np.greaterEqual, (a, b) => a >= b],
    ] as const satisfies readonly (readonly [typeof np.equal, (a: number, b: number) => boolean])[];
    const cuts = [0.1, -0, 16777217, NaN, Infinity, 1e100];
    const thresholds = single(cuts, [cuts.length, 1]);
    for (const [op, test] of ops) {
      const mask = op(x, thresholds);
      expect(mask.shape).toEqual([cuts.length, values.length]);
      expect(mask.nbytes).toBe(cuts.length * values.length);
      cuts.forEach((cut, j) => {
        const right = op(x, cut), left = op(cut, x);
        const rounded = Math.fround(cut);
        values.forEach((v, i) => {
          expect(right.item([i])).toBe(Number(test(v, rounded)));
          expect(left.item([i])).toBe(Number(test(rounded, v)));
          expect(mask.item([j, i])).toBe(right.item([i]));
        });
      });
    }
  });

  it('selects and composes masks without widening or contaminating chosen values', () => {
    const x = single([NaN, -0, -Infinity, 1, 2 ** -149, Infinity], [3, 2]);
    const good = np.logicalAnd(np.isfinite(x), np.logicalNot(np.less(x, 0)));
    const clean = np.where(good, x, 0.1);
    const f = Math.fround(0.1);
    expect(clean.dtype).toBe('float32');
    expect(clean.nbytes).toBe(24);
    expect(clean.tolist()).toEqual([[f, -0], [f, 1], [2 ** -149, f]]);
    expect(np.where(good, -0, x).item([0, 1])).toBe(-0);
    expect(np.where(good, x, x.getItem('::-1,:')).item([0, 0])).toBe(2 ** -149);
    expect(np.where(good, 1, 0).dtype).toBe('float64');
    expect(np.where(np.isfinite(single([NaN], [])), single([1], []), -0).item([])).toBe(-0);
    expect(x.booleanMask(np.logicalOr(good, np.equal(x, Infinity))).tolist())
      .toEqual([-0, 1, 2 ** -149, Infinity]);
  });

  it('keeps offsets, reversed rows, labels and duplicate columns aligned and independent', () => {
    const a = single([0, -0, 10, 1, 2, 11, 3, 4, 12], [3, 3]).getItem('::-1,:');
    const keep = np.greater(single([0, 1, 0, 1]).getItem('1:'), 0);
    const rows = a.booleanMask(keep, [1, 0, -2]);
    const labels = a.getItem(':,-1').booleanMask(keep);
    expect(rows.shape).toEqual([2, 3]);
    expect(rows.nbytes).toBe(24);
    expect(rows.sharesMemory(a)).toBe(false);
    expect(labels.tolist()).toEqual([12, 10]);
    const exported = np.toTypedArray(rows);
    expect(exported).toBeInstanceOf(Float32Array);
    exported.fill(77);
    expect(rows.tolist()).toEqual([[4, 3, 4], [-0, 0, -0]]);
    expect(a.copy().T.booleanMask(keep).tolist()).toEqual([[3, 1, 0], [12, 11, 10]]);
    expect(a.booleanMask(keep, []).shape).toEqual([2, 0]);
  });

  it('rejects mixed precision and bad selectors, including on empty selections', () => {
    const a = single([1, 2, 3, 4], [2, 2]), b = np.ones([2, 2]);
    const none = np.less(a.getItem(':,0'), 0);
    for (const call of [() => Reflect.apply(np.equal, null, [a, b]),
      () => Reflect.apply(np.where, null, [none, b, a])]) expect(call).toThrow(/NDARX_E_DTYPE/);
    expect(() => a.booleanMask(none, [2])).toThrow();
    expect(() => a.booleanMask(np.isfinite(single([1])))).toThrow();
    expect(a.booleanMask(none).shape).toEqual([0, 2]);
    const empty = single([]);
    expect(empty.booleanMask(np.less(empty, 1)).size).toBe(0);
    expect(np.where(np.equal(empty, 0), empty, 1).shape).toEqual([0]);
  });

  it('keeps large flat selections in four-byte storage across repeated exports', () => {
    const n = 131072;
    const data = new Float32Array(n).fill(0.125);
    data.set([-0, 2 ** -149, NaN, Infinity]);
    const a = np.fromFloat32Array(data, [256, 512]);
    const kept = a.booleanMask(np.isfinite(a));
    data.fill(0);
    expect(kept.nbytes).toBe((n - 2) * 4);
    expect(kept.dtype).toBe('float32');
    np.toTypedArray(kept).fill(1);
    expect([...np.toTypedArray(kept).subarray(0, 3)]).toEqual([-0, 2 ** -149, 0.125]);
  });
});
