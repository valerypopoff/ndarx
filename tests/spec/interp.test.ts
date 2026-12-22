import { describe, expect, it } from 'vitest';
import { array, fromFloat64Array, interp, toTypedArray } from '../../js/experimental.js';

const vector = (v: Float64Array) => fromFloat64Array(v, [v.length]);

for (const mode of ['raw', 'array']) {
  const run = (x: number[], xp: number[], fp: number[]) => {
    const q = new Float64Array(x), t = new Float64Array(xp), y = new Float64Array(fp);
    return mode === 'raw' ? interp(q, t, y) : toTypedArray(interp(vector(q), vector(t), vector(y)));
  };
  describe('experimental interp ' + mode, () => {
    it('handles overflowing widths, rises, and both at once', () => {
      const m = Number.MAX_VALUE;
      for (const [w, h] of [[1, 1e308], [1e308, 1], [m, m]]) {
        expect(run([0, w / 2, -w / 2], [-w, w], [-h, h]))
          .toEqual(Float64Array.of(0, h / 2, -h / 2));
      }
      expect(run([1, -1], [-m, m], [-m, m])).toEqual(Float64Array.of(1, -1));
      expect(run([0], [-m, m / 2], [0, 3])).toEqual(Float64Array.of(2));
      expect(run([1], [0, 3], [-m / 2, m])[0]).toBeCloseTo(0);
    });

    it('preserves tiny increments, near-endpoint readings and midpoint ties', () => {
      const u = Number.MIN_VALUE;
      expect(run([u], [0, 1e308], [0, 1e308])[0]).toBe(u);
      expect(run([-1], [-1e308, 0], [1e308, 0])[0]).toBeCloseTo(1, 14);
      expect(run([0.5], [0, 1], [u, 2 * u])[0]).toBe(2 * u);
    });

    it('clamps, honors exact knots, and isolates nonfinite samples', () => {
      expect(run([-Infinity, 1, 1.5, 2, 3, 3.5, Infinity, NaN],
        [0, 1, 2, 3, 4], [5, -0, NaN, 7, Infinity]))
        .toEqual(Float64Array.of(5, -0, NaN, NaN, 7, Infinity, Infinity, NaN));
      expect(run([0.5], [0, 1], [-Infinity, Infinity])[0]).toBeNaN();
      expect(run([-1, 0, 1, NaN], [0], [3])).toEqual(Float64Array.of(3, 3, 3, NaN));
      expect(run([], [0], [3])).toHaveLength(0);
    });

    it('handles reverse jumps and repeated queries on an irregular grid', () => {
      const t = Array.from({ length: 101 }, (_, i) => i * i);
      const q = Array.from({ length: 1200 }, (_, i) => (i * 5171) % 10001);
      for (const x of [q, q.slice().reverse()]) {
        const actual = run(x, t, t.map(v => 2 * v - 300));
        x.forEach((v, i) => expect(actual[i]).toBeCloseTo(2 * v - 300, 10));
      }
    });

    it('rejects invalid grids and recovers on the next call', () => {
      for (const grid of [[], [NaN], [0, Infinity], [0, 0], [1, 0]]) {
        expect(() => run([1], grid, grid)).toThrow(/xp/);
      }
      expect(() => run([1], [0, 1], [2])).toThrow(/length/);
      expect(run([1], [0, 2], [2, 6])[0]).toBe(4);
    });
  });
}

it('keeps query shape, logical view order and Float64 output', () => {
  const x = array([1, 3, 2, 4], [2, 2], 'int32').T;
  const y = interp(x, array([0, 4], [2]), array([0, 2], [2], 'float32'));
  expect(y.shape).toEqual([2, 2]);
  expect(y.dtype).toBe('float64');
  expect(toTypedArray(y)).toEqual(Float64Array.of(0.5, 1, 1.5, 2));
  expect(() => interp(x, x, x)).toThrow(/vectors/);
});

it('owns raw results and honors offsets, shared buffers and attachment', () => {
  const frame = Float64Array.of(99, 0, 2, 99);
  const grid = frame.subarray(1, 3);
  const q = new Float64Array(new SharedArrayBuffer(8));
  q[0] = 1;
  const held = interp(q, grid, grid);
  expect(frame).toEqual(Float64Array.of(99, 0, 2, 99));
  interp(q, grid, grid).fill(-1);
  frame.fill(0);
  q.fill(0);
  expect(held).toEqual(Float64Array.of(1));
  structuredClone(frame.buffer, { transfer: [frame.buffer] });
  expect(() => interp(grid, q, q)).toThrow();
  expect(() => Reflect.apply(interp, null, [q, vector(q), q])).toThrow(TypeError);
});
