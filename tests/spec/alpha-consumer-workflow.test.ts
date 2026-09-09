import { describe, expect, it } from 'vitest';

import {
  createDemoSamples,
  runPreprocessInWorker,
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
  const means = new Array<number>(COLUMN_COUNT).fill(0);
  for (let row = 0; row < rowCount; row += 1) {
    for (let column = 0; column < COLUMN_COUNT; column += 1) {
      means[column] += samples[(row * COLUMN_COUNT) + column];
    }
  }
  for (let column = 0; column < COLUMN_COUNT; column += 1) means[column] /= rowCount;

  const variances = new Array<number>(COLUMN_COUNT).fill(0);
  for (let row = 0; row < rowCount; row += 1) {
    for (let column = 0; column < COLUMN_COUNT; column += 1) {
      const delta = samples[(row * COLUMN_COUNT) + column] - means[column];
      variances[column] += delta * delta;
    }
  }
  const standardized = means.map((mean, column) => (
    (samples[column] - mean) / Math.sqrt(variances[column] / rowCount)
  ));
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

  it('copies JS-owned data into a worker and returns independently checked output', async () => {
    const samples = createDemoSamples(4);
    const expected = referenceFirstProjection(samples, 4);
    const resultPromise = runPreprocessInWorker(samples, 4);
    samples[0] = 1_000_000;
    const result = await resultPromise;

    expect(result.projectionShape).toEqual([4, 2]);
    result.standardizedMeans.forEach((value) => expect(value).toBeCloseTo(0, 12));
    result.firstProjection.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 12));
  }, 30_000);

  it.each([4_096, 32_768])(
    'runs the bounded %i x 8 projection workload without allocating at module import',
    async (rows) => {
      const samples = createDemoSamples(rows);
      const expected = referenceFirstProjection(samples, rows);
      const result = await runPreprocessInWorker(samples, rows);

      expect(result.projectionShape).toEqual([rows, 2]);
      result.standardizedMeans.forEach((value) => expect(value).toBeCloseTo(0, 11));
      result.firstProjection.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 11));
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
