import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';
import { observeAlphaFixture, validateAlphaFixture, type Fixtures } from '../crossval/alpha-fixture-runner.js';

const make = (values: number[], shape = [values.length]) => np.fromFloat32Array(Float32Array.from(values), shape);
const values = (array: np.SupportedNdArray<'float32'>) => Array.from(np.toTypedArray(array));
const fails = (operation: () => unknown, code: np.NdarxErrorCode) => {
  try { operation(); } catch (error) {
    expect(error).toBeInstanceOf(np.NdarxError);
    expect((error as np.NdarxError).code).toBe(code); return;
  }
  throw new Error(`Expected ${code}`);
};

describe('Float32 numerical vertical slice', () => {
  const corpus = JSON.parse(readFileSync(new URL('../crossval/fixtures.json', import.meta.url), 'utf8')) as Fixtures;
  const cases = corpus.cases.filter(fixture => fixture.op === 'float32Kernel');
  it('executes promoted NumPy cases rather than counting planned expectations', () => {
    expect(corpus.numpy_version).toBe('2.2.6'); expect(cases).toHaveLength(257);
    expect(new Set(cases.map(fixture => fixture.id)).size).toBe(257);
  });
  for (const fixture of cases) it(`checks Float32 reference: ${fixture.id}`, () => {
    expect(validateAlphaFixture(fixture, observeAlphaFixture(np, fixture))).toEqual([]);
  });

  it('groups wide-range column statistics like contiguous rows over a million samples', () => {
    // Last feature of generateRequest(1_000_000, 8, 8), with a second
    // column to force the slow axis. The first column has no common offset.
    const rows = 1_000_000;
    const cycle = [94, 46, 62, 78];
    const data = new Float32Array(rows * 2);
    for (let i = 0; i < rows; i++) data[2 * i] = cycle[i % 4];
    const x = np.fromFloat32Array(data, [rows, 2]);
    const options = { axis: 0 };
    expect(values(np.mean(x, options))).toEqual([70, 0]);
    expect(values(np.nanmean(x, options))).toEqual([70, 0]);
    expect(values(np.variance(x, options))).toEqual([320, 0]);
    expect(values(np.std(x, options))).toEqual([Math.fround(Math.sqrt(320)), 0]);
    expect(x.item([rows - 1, 0])).toBe(78);
  });

  it('rounds weak scalars before arithmetic on contiguous, transposed and reversed inputs', () => {
    const owner = make([1, 2, 3, 4], [2, 2]);
    for (const input of [owner, owner.T, owner.getItem('::-1,::-1')]) {
      for (const operation of [np.add, np.subtract, np.multiply, np.divide, np.power]) {
        const output = operation(input, 1e40);
        expect(output.dtype).toBe('float32'); expect(output.itemSize).toBe(4);
      }
      expect(values(np.multiply(input, 1e-50))).toEqual([0, 0, 0, 0]);
      expect(values(np.add(input, 1e40))).toEqual([Infinity, Infinity, Infinity, Infinity]);
      expect(values(np.subtract(1e40, input))).toEqual([Infinity, Infinity, Infinity, Infinity]);
    }
    expect(values(owner)).toEqual([1, 2, 3, 4]);
  });

  it('keeps all numerical intermediates Float32 through a complete normalization and projection', () => {
    const input = make([1, 3, 7, 2, 8, 4, 4, 5, 10, 8, 11, 12], [4, 3]);
    const before = values(input);
    const means = np.mean(input, { axis: 0, keepdims: true });
    const scales = np.std(input, { axis: 0, keepdims: true });
    const centered = np.subtract(input, means);
    const normalized = np.divide(centered, scales);
    const correlation = np.matmul(normalized.T, normalized);
    for (const output of [means, scales, centered, normalized, correlation]) {
      expect(output.dtype).toBe('float32'); expect(output.nbytes).toBe(output.size * 4);
      expect(np.toTypedArray(output)).toBeInstanceOf(Float32Array);
    }
    const smallMeans = values(np.mean(normalized, { axis: 0 }));
    expect(smallMeans.every(value => Math.abs(value) < 1e-6)).toBe(true);
    const output = np.toTypedArray(correlation);
    if (!(output.buffer instanceof ArrayBuffer)) throw new Error('Expected a transferable Float32 result');
    const received = structuredClone(output, { transfer: [output.buffer] });
    expect(output.byteLength).toBe(0); expect(received).toBeInstanceOf(Float32Array);
    expect(received[0]).toBeCloseTo(4, 5); expect(received[4]).toBeCloseTo(4, 5);
    expect(values(input)).toEqual(before); expect(values(correlation)).toEqual(Array.from(received));
  });

  it('uses f32 accumulators for scalar and axis reductions, including cancellation and nonfinite values', () => {
    const cancellation = make([16777216, 1, -16777216]);
    expect(np.sum(cancellation)).toBe(0); expect(np.mean(cancellation)).toBe(0);
    expect(values(np.mean(cancellation.reshape([1, 3]), { axis: 1 }))).toEqual([0]);
    const scalar = np.mean(make([1, 2, 2])); expect(scalar).toBe(Math.fround(5 / 3));
    const source = make([1, 2, 4], [3]);
    const broadcast = np.broadcastTo(source, [8, 3]);
    expect(values(np.mean(broadcast, { axis: 0 }))).toEqual([1, 2, 4]);
    expect(values(np.std(broadcast, { axis: 0 }))).toEqual([0, 0, 0]);
    expect(Number.isNaN(np.std(make([1]), { ddof: 1 }))).toBe(true);
    expect(Number.isNaN(np.variance(make([Infinity, 1])))).toBe(true);
    fails(() => np.std(make([])), 'NDARX_E_VALUE');
    fails(() => np.mean(make([])), 'NDARX_E_VALUE');
    expect(np.sum(make([]))).toBe(0); expect(np.prod(make([]))).toBe(1);
  });

  it('separates quantization from normalization on a represented low-spread signal', () => {
    // These distinct JS numbers collapse at ingress. No normalization
    // formula can recover the original difference.
    expect(values(make([1e8, 1e8 + 1]))).toEqual([1e8, 1e8]);
    const rows = 100_000;
    const raw = Float32Array.from({ length: rows * 2 }, (_, i) =>
      1e6 + (i % 2 ? -1 : 1) * (Math.floor(i / 2) % 7) * 0.125);
    const samples = np.fromFloat32Array(raw, [rows, 2]);
    const relative = np.subtract(samples, make([1e6, 1e6]));
    const lines = relative.T.copy();
    const centers = np.mean(lines, { axis: 1 });
    const scales = np.std(lines, { axis: 1 });
    const normalized = np.divide(np.subtract(relative, centers), scales);
    for (const x of [samples, relative, lines, centers, scales, normalized]) expect(x.dtype).toBe('float32');
    // 14285 cycles of 0..6 and the tail 0..4, with exact 1/8 spacing.
    const center = (14285 * 21 + 10) / rows;
    const spread = Math.sqrt((14285 * 91 + 30) / rows - center ** 2);
    expect(Math.abs(values(centers)[0] - center / 8)).toBeLessThan(1e-6);
    expect(Math.abs(values(scales)[0] - spread / 8)).toBeLessThan(1e-6);
    const actual = np.toTypedArray(normalized);
    let worst = 0;
    for (let r = 0; r < rows; r++) {
      const z = (r % 7 - center) / spread;
      worst = Math.max(worst, Math.abs(actual[r * 2] - z), Math.abs(actual[r * 2 + 1] + z));
    }
    expect(worst).toBeLessThan(1e-6);
    expect(np.toTypedArray(samples)).toEqual(raw);
  });

  it('multiplies every dense C/F orientation, offsets and shared storage without changing inputs', () => {
    const aValues = [1, 2, 3, 4, 5, 6], bValues = [1, 2, 3, 4, 5, 6, 7, 8];
    const a = make(aValues, [3, 2]), b = make(bValues, [2, 4]);
    const af = make([1, 3, 5, 2, 4, 6], [2, 3]).T;
    const bf = make([1, 5, 2, 6, 3, 7, 4, 8], [4, 2]).T;
    for (const left of [a, af]) for (const right of [b, bf]) {
      const result = np.matmul(left, right);
      expect(values(result)).toEqual([11, 14, 17, 20, 23, 30, 37, 44, 35, 46, 57, 68]);
      expect(result.dtype).toBe('float32'); expect(result.sharesMemory(left)).toBe(false);
    }
    const offset = make([99, 99, ...aValues], [4, 2]).getItem('1:,:');
    expect(values(np.matmul(offset, b))).toEqual(values(np.matmul(a, b)));
    expect(values(np.matmul(a.T, a))).toEqual([35, 44, 44, 56]);
    expect(values(a)).toEqual(aValues); expect(values(b)).toEqual(bValues);
    expect(np.matmul(make([], [2, 0]), make([], [0, 3])).shape).toEqual([2, 3]);
    expect(values(np.matmul(make([], [2, 0]), make([], [0, 3])))).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('rejects mixed dtypes and excluded Float32 roles, layouts and options', () => {
    const a = make([1, 2, 3, 4], [2, 2]), f64 = np.array([[1, 2], [3, 4]]);
    for (const operation of [np.add, np.subtract, np.multiply, np.divide, np.power, np.matmul]) {
      fails(() => (operation as Function)(a, f64), 'NDARX_E_DTYPE');
      fails(() => (operation as Function)(f64, a), 'NDARX_E_DTYPE');
    }
    expect(np.matmul(make([1, 2]), make([1, 2])).item([])).toBe(5);
    fails(() => np.matmul(make([1, 2], [1, 1, 2]), make([1, 2])), 'NDARX_E_VALUE');
    fails(() => np.matmul(a.getItem('::-1,:'), a), 'NDARX_E_VALUE');
    fails(() => (np.argmax as Function)(np.zeros([2], 'int32')), 'NDARX_E_DTYPE');
    fails(() => (np.dot as Function)(a, a), 'NDARX_E_DTYPE');
    fails(() => (np.add as Function)(a, a, { out: a }), 'NDARX_E_TYPE');
    fails(() => (np.std as Function)(a, { ddof: 2 }), 'NDARX_E_VALUE');
  });
});
