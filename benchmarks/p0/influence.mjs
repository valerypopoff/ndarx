import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as turn } from 'node:timers/promises';
import { createRequire } from 'node:module';
const np = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
import { diagnoseBatch, diagnoseFit, deletionErrors } from '../../examples/array-apps/influence.mjs';

const [mode = 'check', repeat = '1', schedule = 'short'] = process.argv.slice(2);
assert(['check', 'qr', 'svd', 'batch'].includes(mode));
assert(['1', '160'].includes(repeat));
assert(['short', 'soak'].includes(schedule));
const lines = readFileSync(new URL('./telemetry.csv', import.meta.url), 'utf8').trim().split(/\r?\n/);
assert.equal(lines.shift(), 'rss,heapTotal,heapUsed,external,arrayBuffers');
assert.equal(lines.length, 400);
const samples = lines.map(line => line.split(',').map(x => Number(x) / 2 ** 20));
// Estimate resident memory from heap capacity, usage and external memory.
// Repetition is a throughput control only. The 400 observations are fixed.
const rows = samples.length * Number(repeat);
const x = new Float64Array(rows * 4), y = new Float64Array(rows);
for (let i = 0; i < rows; i++) {
  const [rss, total, used, external] = samples[i % samples.length];
  x.set([1, total, used, external], 4 * i);
  y[i] = rss;
}
function run() {
  if (mode === 'batch') return diagnoseBatch(x, y, 4);
  const a = np.fromFloat64Array(x, [rows, 4]), b = np.fromFloat64Array(y, [rows]);
  if (mode !== 'svd') {
    const result = diagnoseFit(a, b);
    if (mode === 'qr') result.coefficients = np.toTypedArray(result.coefficients);
    return result;
  }
  const [u, s, vh] = np.svd(a);
  assert(s.item([3]) > Math.sqrt(Number.EPSILON) * s.item([0]));
  const projection = np.matmul(b, u);
  const weights = np.matmul(np.divide(projection, s), vh);
  return deletionErrors(b, u, projection, weights);
}

if (mode === 'check') {
  assert.equal(rows, 400);
  const { errors, leverage, coefficients } = run();
  const scoped = diagnoseBatch(x, y, 4);
  assert.deepEqual(scoped.errors, errors);
  assert.deepEqual(scoped.leverage, leverage);
  assert.deepEqual(scoped.coefficients, np.toTypedArray(coefficients));
  const a = np.fromFloat64Array(x, [rows, 4]), b = np.fromFloat64Array(y, [rows]);
  let worst = 0;
  const start = performance.now();
  for (let i = 0; i < rows; i++) {
    const keep = Array.from({ length: rows - 1 }, (_, j) => j < i ? j : j + 1);
    const fit = np.toTypedArray(np.lstsq(a.take(keep, 0), b.take(keep, 0)));
    let residual = y[i];
    for (let j = 0; j < 4; j++) residual -= x[4 * i + j] * fit[j];
    worst = Math.max(worst, Math.abs(residual - errors[i]));
  }
  const refitMs = performance.now() - start;
  assert(worst < 1e-8);
  console.log(JSON.stringify({ tier: np.tier, worst, refitMs, maxLeverageRow: leverage.indexOf(Math.max(...leverage)),
    maxErrorRow: errors.map(Math.abs).indexOf(Math.max(...errors.map(Math.abs))),
    rmse: Math.hypot(...errors) / Math.sqrt(rows) }));
} else {
  const times = [];
  const batch = rows === 400 ? 50 : 1;
  const iterations = schedule === 'soak' ? 300 : 50;
  const checkpoints = [];
  for (let i = -10; i < iterations; i++) {
    const start = performance.now();
    let result;
    for (let j = 0; j < batch; j++) result = run();
    if (i >= 0) times.push((performance.now() - start) / batch);
    assert(Math.abs(result.leverage.reduce((a, v) => a + v, 0) - 4) < 1e-9);
    // Reference RMSE from NumPy 2.2.6 reduced QR on the same fixed design.
    const squared = result.errors.reduce((a, v) => a + v * v, 0);
    const expected = rows === 400 ? 39.80984987764365 : 39.28032079305974;
    assert(Math.abs(Math.sqrt(squared / rows) - expected) < 1e-8);
    await turn();
    if (schedule === 'soak' && (i + 1) % 50 === 0) {
      const { rss, external } = process.memoryUsage();
      checkpoints.push({ iteration: i + 1, rss, external });
    }
  }
  console.log(JSON.stringify({ node: process.version, tier: np.tier, rows, mode, times, checkpoints,
    peakKiB: process.resourceUsage().maxRSS }));
}
