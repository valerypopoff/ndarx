/**
 * Shared, side-effect-free contract for the documented preprocessing recipe.
 *
 * Keep worker wiring in preprocess-worker.mjs. Benchmark and fixture consumers
 * import this module so they cannot accidentally register another parentPort
 * listener while reproducing the recipe's input and projection boundary.
 */
export const PREPROCESS_COLUMN_COUNT = 8;
export const PREPROCESS_PROJECTION_WIDTH = 2;
export const PREPROCESS_PROJECTION_WEIGHTS = Object.freeze([
  0.5, -1,
  1.5, 0.25,
  -0.75, 2,
  0.125, -0.5,
  1, 1.25,
  -1.5, 0.75,
  0.25, -0.125,
  2, 0.5,
]);

export const PREPROCESS_MAX_ROW_COUNT = Math.floor(Number.MAX_SAFE_INTEGER / PREPROCESS_COLUMN_COUNT);

export function requirePreprocessRowCount(rowCount) {
  if (!Number.isSafeInteger(rowCount) || rowCount <= 0 || rowCount > PREPROCESS_MAX_ROW_COUNT) {
    throw new Error('preprocess worker requires a positive safe-integer row count within the 8-column shape limit');
  }
}

/** Create deterministic, non-constant, non-collinear Float64 rows without import-time allocation. */
export function createPreprocessDemoSamples(rowCount) {
  requirePreprocessRowCount(rowCount);
  const samples = new Float64Array(rowCount * PREPROCESS_COLUMN_COUNT);
  for (let row = 0; row < rowCount; row += 1) {
    for (let column = 0; column < PREPROCESS_COLUMN_COUNT; column += 1) {
      // Keep a simple increasing baseline while varying each feature with a
      // different short cycle. A column-scaled row signal would standardize to
      // the same series in every column and make this projection meaningless.
      const cycle = (((row + 1) * (column + 3) + (column * column)) % 11) - 5;
      samples[(row * PREPROCESS_COLUMN_COUNT) + column] = (
        ((row + 1) * (column + 1))
        + cycle * (0.125 + ((column % 3) * 0.0625))
        + (column * 0.25)
      );
    }
  }
  return samples;
}
