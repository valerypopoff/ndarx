import { describe, expect, it } from 'vitest';
import { createRng, NdarxError, toTypedArray } from '../../js/index.js';

describe('seeded simulation streams', () => {
  it('matches independent reference vectors', () => {
    // Python integer arithmetic with explicit 64/32-bit masks, followed by
    // four 53-bit uniform draws and two polar pairs per seed and stream.
    for (const [seed, stream, uniforms, normals] of [
      [0, 0, [0.870254774404272, 0.6697971505310978, 0.3616586206733957, 0.759190638670705],
        [0.5091696722201664, 1.2651303497097, -0.009156545904271375, 0.9218089196537821]],
      [0xffffffff, 0xffffffff, [0.11122081116347982, 0.12938300625619603, 0.014282055722108056, 0.5770673274801271],
        [-0.741899705651818, -1.749424793927239, -0.7494088137672471, 0.7434971545749179]],
      [3, 5, [0.1811567548597658, 0.5833515116489382, 0.501746728620387, 0.9972127407963841],
        [-0.3299483810995421, -0.1301216897837786, -2.046532056467027, 0.25475965725972965]],
    ] as const) {
      const rng = createRng(seed, stream);
      expect(Array.from(toTypedArray(rng.uniform([2, 2])))).toEqual(uniforms);
      toTypedArray(rng.normal(4)).forEach((v, i) => expect(v).toBeCloseTo(normals[i], 14));
    }
  });

  it('isolates instances and preserves odd batch boundaries and subviews', () => {
    const rng = createRng(0), other = createRng(0, 1);
    const expected = toTypedArray(createRng(0, 0).normal(9));
    expect(rng.normal()).toBe(expected[0]);
    expect(other.normal()).not.toBe(expected[0]);
    expect(createRng(1).normal()).not.toBe(expected[0]);
    const output = new Float64Array(5).fill(100);
    const view = output.subarray(1, 4);
    expect(rng.fillNormal(view)).toBe(view);
    expect(output).toEqual(Float64Array.of(100, ...expected.slice(1, 4), 100));
    expect(rng.normal([2, 0]).shape).toEqual([2, 0]);
    expect(rng.normal([]).item([])).toBe(expected[4]);
    const sample = rng.normal([2, 2]);
    output.fill(42);
    expect(toTypedArray(sample)).toEqual(expected.slice(5));
    expect(sample.sharesMemory(rng.normal([2, 2]))).toBe(false);
  });

  it('preserves the spare across uniform draws, empty fills and large shaped draws', () => {
    const a = createRng(77, 6), b = createRng(77, 6);
    const pair = b.fillNormal(new Float64Array(2));
    expect(a.normal()).toBe(pair[0]);
    a.fillNormal(new Float64Array(0));
    expect(a.uniform()).toBe(b.uniform());
    expect(a.normal()).toBe(pair[1]);
    expect(toTypedArray(a.uniform(65536))).toEqual(b.fillUniform(new Float64Array(65536)));
  });

  it('rejects invalid arguments without consuming draws or writing output', () => {
    for (const bad of [-1, 2 ** 32, NaN, Infinity, 0.5]) {
      expect(() => createRng(bad)).toThrow(NdarxError);
      expect(() => createRng(0, bad)).toThrow(NdarxError);
    }
    const rng = createRng(23);
    const output = new Float64Array(new SharedArrayBuffer(32));
    const detached = new Float64Array(4);
    structuredClone(detached.buffer, { transfer: [detached.buffer] });
    for (const target of [output, detached, new Float32Array(4), new DataView(new ArrayBuffer(8)), {}]) {
      expect(() => rng.fillNormal(target as Float64Array)).toThrow(NdarxError);
    }
    for (const shape of [[-1], [0.1], [50000, 50000], [Infinity]]) {
      expect(() => rng.uniform(shape)).toThrow(NdarxError);
    }
    expect(output.every(v => v === 0)).toBe(true);
    expect(rng.uniform()).toBe(createRng(23).uniform());
  });

  it('keeps distinct streams centered with low sample correlation', () => {
    const a = createRng(101, 1), b = createRng(101, 2);
    const n = 100000;
    const u = a.fillUniform(new Float64Array(n));
    const x = a.fillNormal(new Float64Array(n)), y = b.fillNormal(new Float64Array(n));
    let sum = 0, squares = 0, product = 0, uniformSum = 0;
    for (let i = 0; i < n; i++) {
      sum += x[i];
      squares += x[i] ** 2;
      product += x[i] * y[i];
      uniformSum += u[i];
    }
    expect(u.every(v => v >= 0 && v < 1)).toBe(true);
    expect(Math.abs(uniformSum / n - 0.5)).toBeLessThan(0.005);
    expect(Math.abs(sum / n)).toBeLessThan(0.015);
    expect(Math.abs(squares / n - 1)).toBeLessThan(0.025);
    expect(Math.abs(product / n)).toBeLessThan(0.015);
  });
});
