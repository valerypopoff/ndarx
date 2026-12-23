import assert from 'node:assert/strict';

export const SOAK_ROWS = Object.freeze(Array.from({ length: 100 }, (_, i) =>
  (i + 1) % 10 === 0 ? 1_000_000 : [1024, 250_000, 1_000_000][i % 3]));

export const NATIVE_MEMORY_FIELDS = Object.freeze([
  'liveWrappers', 'liveBackings', 'liveBytes', 'pooledBytes', 'wrapperRegistrations',
  'wrapperReleases', 'backingRegistrations', 'backingReleases',
  'bytesRegistered', 'bytesReleased', 'finalizedWrappers', 'finalizerNanos',
]);

export function readNativeMemorySnapshot(raw) {
  assert.equal(typeof raw?.__ndarxNativeMemorySnapshot, 'function',
    'native memory tracing requires a benchmark-diagnostics build');
  const snapshot = raw.__ndarxNativeMemorySnapshot();
  assert.ok(snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot));
  assert.deepEqual(Object.keys(snapshot).sort(), [...NATIVE_MEMORY_FIELDS].sort());
  for (const field of NATIVE_MEMORY_FIELDS) {
    assert.ok(Number.isSafeInteger(snapshot[field]) && snapshot[field] >= 0, `invalid ${field}`);
  }
  assert.equal(snapshot.wrapperRegistrations - snapshot.wrapperReleases, snapshot.liveWrappers);
  assert.equal(snapshot.backingRegistrations - snapshot.backingReleases, snapshot.liveBackings);
  assert.equal(snapshot.bytesRegistered - snapshot.bytesReleased, snapshot.liveBytes);
  assert.ok(snapshot.liveBackings <= snapshot.liveWrappers);
  assert.ok(snapshot.finalizedWrappers <= snapshot.wrapperReleases);
  return snapshot;
}

export function analyticComposition(np, rows, onPhase) {
  assert.ok(Number.isSafeInteger(rows) && rows >= 2 && rows <= 1_000_000 && rows % 2 === 0);
  const width = 8;
  const input = new Float64Array(rows * width);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < width; column++) {
      input[row * width + column] = 10 * column
        + (row % 2 === column % 2 ? -1 : 1) * (column + 1);
    }
  }
  const array = np.fromFloat64Array(input, [rows, width]);
  onPhase?.('input');
  const means = np.mean(array, { axis: 0 });
  onPhase?.('mean');
  const scales = np.std(array, { axis: 0 });
  onPhase?.('std');
  const standardized = np.divide(np.subtract(array, means), scales);
  onPhase?.('standardize');
  const correlation = np.divide(np.matmul(standardized.T.copy(), standardized), rows);
  onPhase?.('correlation');
  const expected = [
    Array.from({ length: width }, (_, i) => 10 * i),
    Array.from({ length: width }, (_, i) => i + 1),
    Array.from({ length: width * width }, (_, i) => (Math.floor(i / width) + i % width) % 2 === 0 ? 1 : -1),
  ];
  let maximumError = 0;
  let checkedValues = 0;
  for (const [index, output] of [means, scales, correlation].entries()) {
    const actual = np.toTypedArray(output);
    assert.equal(actual.length, expected[index].length);
    for (let i = 0; i < actual.length; i++) {
      maximumError = Math.max(maximumError, Math.abs(actual[i] - expected[index][i]));
      checkedValues++;
    }
  }
  assert.ok(maximumError < 1e-12, `analytic soak oracle mismatch: ${maximumError}`);
  assert.equal(checkedValues, 80);
  return { maximumError, checkedValues };
}

// On Windows Node 24 and 26 serial marking can finalize all four matrices at
// the third yield alone. Check the same batch boundaries before yielding
// and retain the raw post-yield delta even when that baseline dips.
export function compositionGrowth(samples) {
  assert.equal(samples.length, 10);
  for (const { rss, computeRss } of samples) {
    assert.ok(Number.isSafeInteger(rss) && rss > 0 && rss < 768 * 1024 ** 2);
    assert.ok(Number.isSafeInteger(computeRss) && computeRss > 0 && computeRss < 768 * 1024 ** 2);
  }
  const limit = 128 * 1024 ** 2;
  const warm = samples[2];
  const earlier = Math.min(samples[0].rss, samples[1].rss);
  const dip = earlier - warm.rss >= limit;
  // Both earlier observations must corroborate a drop. Check every
  // later sample against the lower of them, never against a later peak.
  const baseline = dip ? earlier : warm.rss;
  const afterYield = samples[9].rss - warm.rss;
  const later = samples.slice(3);
  const afterCompute = Math.max(...later.map(s => s.computeRss)) - warm.computeRss;
  const retained = Math.max(...later.map(s => s.rss)) - baseline;
  return { afterCompute, afterYield, dip, retained, passes: afterCompute < limit && retained < limit };
}

export function validateSoak(samples) {
  return validateBatches(samples, 'afterYield');
}

export function validateSynchronousSoak(samples, fixedRows) {
  if (fixedRows !== undefined) assert.ok(fixedRows === 250_000 || fixedRows === 1_000_000, 'invalid fixed row count');
  return validateBatches(samples, 'afterCompute', fixedRows);
}

function validateBatches(samples, phase, fixedRows) {
  assert.equal(samples.length, SOAK_ROWS.length, 'soak requires all 100 batches');
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    assert.equal(sample.phase, phase);
    assert.equal(sample.batch, i + 1);
    assert.equal(sample.rows, fixedRows ?? SOAK_ROWS[i], 'soak row schedule changed');
    assert.equal(sample.checkedValues, 80);
    assert.ok(Number.isFinite(sample.maximumError) && sample.maximumError >= 0 && sample.maximumError < 1e-12);
    assert.ok(Number.isSafeInteger(sample.rss) && sample.rss > 0 && sample.rss < 1024 ** 3, 'soak exceeded 1 GiB RSS');
  }
  assert.equal(samples[19].rows, fixedRows ?? 1_000_000);
  assert.equal(samples[99].rows, samples[19].rows, 'compare the same warmed shape');
  const growthBytes = samples[99].rss - samples[19].rss;
  assert.ok(growthBytes < 128 * 1024 ** 2, 'soak retains more than 128 MiB after warmup');
  return { passes: true, growthBytes, warmupBatch: 20, finalBatch: 100 };
}
