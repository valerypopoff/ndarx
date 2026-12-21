import { describe, expect, it } from 'vitest';

import {
  createDemoSamples,
  runPreprocessInWorker,
  runPreprocessProjection,
} from '../../examples/preprocess-worker.mjs';

const COLUMN_COUNT = 8;
const WEIGHTS = [
  0.5, -1,
  1.5, 0.25,
  -0.75, 2,
  0.125, -0.5,
  1, 1.25,
  -1.5, 0.75,
  0.25, -0.125,
  2, 0.5,
];

const referenceFirstProjection = (samples: Float64Array, rowCount: number): number[] => {
  const average = (read: (row: number) => number) => {
    let sum = 0, correction = 0;
    for (let row = 0; row < rowCount; row++) {
      const term = read(row) - correction;
      const next = sum + term;
      correction = (next - sum) - term;
      sum = next;
    }
    return sum / rowCount;
  };
  const standardized = Array.from({ length: COLUMN_COUNT }, (_, column) => {
    const origin = samples[(rowCount - 1) * COLUMN_COUNT + column];
    const shifted = (row: number) => samples[row * COLUMN_COUNT + column] - origin;
    const mean = average(shifted);
    const scale = Math.sqrt(average(row => (shifted(row) - mean) ** 2));
    return (shifted(0) - mean) / scale;
  });
  return [0, 1].map((outputColumn) => standardized.reduce(
    (sum, value, column) => sum + value * WEIGHTS[(column * 2) + outputColumn],
    0,
  ));
};

describe('alpha installed-consumer preprocessing workflow', () => {
  it('rejects row counts whose fixed eight-column shape would overflow a safe length', () => {
    expect(() => createDemoSamples(Number.MAX_SAFE_INTEGER)).toThrow(/8-column shape limit/);
  });

  it('creates nonconstant columns that are not affine copies of one another', () => {
    const rows = 16;
    const samples = createDemoSamples(rows);
    const baseAt = (row: number) => samples[row * COLUMN_COUNT];
    const baseDelta = baseAt(1) - baseAt(0);
    expect(baseDelta).not.toBe(0);

    for (let column = 1; column < COLUMN_COUNT; column += 1) {
      const at = (row: number) => samples[(row * COLUMN_COUNT) + column];
      const scale = (at(1) - at(0)) / baseDelta;
      expect(at(1) - at(0)).not.toBe(0);
      expect(
        Array.from({ length: rows - 2 }, (_, index) => index + 2)
          .some((row) => at(row) !== at(0) + ((baseAt(row) - baseAt(0)) * scale)),
      ).toBe(true);
    }
  });

  it('rejects represented constants and centers a sub-ULP midpoint inside the worker', async () => {
    const rows = 100_000;
    const x = new Float64Array(rows * COLUMN_COUNT).fill(1e16);
    await expect(runPreprocessInWorker(x, rows)).rejects.toThrow(/constant column 0/);
    for (let r = 1; r < rows; r += 2) x.fill(1e16 + 2, r * COLUMN_COUNT, (r + 1) * COLUMN_COUNT - 1);
    await expect(runPreprocessInWorker(x, rows)).rejects.toThrow(/constant column 7/);
    for (let r = 1; r < rows; r += 2) x[(r + 1) * COLUMN_COUNT - 1] = 1e16 + 2;
    const result = await runPreprocessInWorker(x, rows);
    expect(result.standardizedMeans).toEqual(Array(COLUMN_COUNT).fill(0));
    expect(result.firstProjection).toEqual([0, 1].map(k =>
      WEIGHTS.reduce((s, w, index) => index % 2 === k ? s - w : s, 0)));
    expect(referenceFirstProjection(x, rows)).toEqual(result.firstProjection);
    expect(x[0]).toBe(1e16);
  }, 30_000);

  it('normalizes adjacent readings even when their squared distance is out of range', async () => {
    const samples = Float64Array.from({ length: 4 * COLUMN_COUNT }, (_, i) => {
      const exponent = i % 2 ? 600 : -600;
      return 2 ** exponent + Math.floor(i / COLUMN_COUNT) * 2 ** (exponent - 52);
    });
    const result = await runPreprocessInWorker(samples, 4);
    expect(result.standardizedMeans).toEqual(Array(COLUMN_COUNT).fill(0));
    result.firstProjection.forEach((value: number, k: number) => {
      const total = WEIGHTS.reduce((s, w, index) => index % 2 === k ? s + w : s, 0);
      expect(value).toBeCloseTo(-3 * total / Math.sqrt(5), 12);
    });
  });

  it('preserves direct inputs and shared worker inputs during in-place conditioning', async () => {
    const rows = 32;
    const original = createDemoSamples(rows);
    const direct = original.slice();
    const expected = runPreprocessProjection(direct, rows);
    expect(direct).toEqual(original);
    const shared = new Float64Array(new SharedArrayBuffer(original.byteLength));
    shared.set(original);
    expect(await runPreprocessInWorker(shared, rows)).toEqual(expected);
    expect(shared).toEqual(original);
  });

  it('copies JS-owned data into a worker and returns independently checked output', async () => {
    const samples = createDemoSamples(4);
    const expected = referenceFirstProjection(samples, 4);
    const resultPromise = runPreprocessInWorker(samples, 4);
    samples[0] = 1_000_000;
    const result = await resultPromise;

    expect(result.projectionShape).toEqual([4, 2]);
    result.standardizedMeans.forEach((value: number) => expect(value).toBeCloseTo(0, 12));
    result.firstProjection.forEach((value: number, index: number) => expect(value).toBeCloseTo(expected[index], 12));
  }, 30_000);

  it.each([4_096, 32_768])(
    'runs the bounded %i x 8 projection workload without allocating at module import',
    async (rows) => {
      const samples = createDemoSamples(rows);
      const expected = referenceFirstProjection(samples, rows);
      const result = await runPreprocessInWorker(samples, rows);

      expect(result.projectionShape).toEqual([rows, 2]);
      result.standardizedMeans.forEach((value: number) => expect(value).toBeCloseTo(0, 11));
      result.firstProjection.forEach((value: number, index: number) => expect(value).toBeCloseTo(expected[index], 11));
    },
    60_000,
  );

  it('propagates input failures and aborts owned workers', async () => {
    const invalid = createDemoSamples(4);
    invalid[3] = Number.NaN;
    await expect(runPreprocessInWorker(invalid, 4)).rejects.toThrow(/missing, NaN, and infinite/);

    const controller = new AbortController();
    const pending = runPreprocessInWorker(createDemoSamples(32_768), 32_768, {
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toThrow('preprocess worker aborted');
  }, 30_000);

  it('terminates its owned worker when cloning caller input fails synchronously', async () => {
    await expect(runPreprocessInWorker(() => {}, 1)).rejects.toThrow(/could not be cloned/);
  });
});
