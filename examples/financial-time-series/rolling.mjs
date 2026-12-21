// Standalone, bounded Float64 application using only the public ndarx entry point.
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const price = /^(?:\d+(?:\.\d+)?|\.\d+)(?:[Ee][+-]?\d+)?$/;
const day = 86_400_000;

export function readPrices(file, dates = 'daily') {
  if (dates !== 'daily' && dates !== 'observations') throw new TypeError('expected daily or observations');
  const info = statSync(file);
  if (!info.isFile() || info.size > 2 ** 21) throw new RangeError('expected a regular CSV file up to 2 MiB');
  const lines = readFileSync(file, 'utf8').replace(/\r?\n$/, '').split(/\r?\n/);
  if (lines.shift() !== 'date,asset_a,asset_b') throw new Error('expected date,asset_a,asset_b');
  if (lines.length < 3 || lines.length > 10001) throw new RangeError('expected 3..10001 prices');
  const labels = [], a = [], b = [];
  let previous;
  for (const line of lines) {
    const fields = line.split(',', 4);
    const [date, x, y] = fields;
    if (fields.length !== 3) throw new Error('expected three fields per row');
    const time = Date.parse(date + 'T00:00:00Z');
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(time) ||
        new Date(time).toISOString().slice(0, 10) !== date) throw new Error('invalid calendar date');
    if (previous !== undefined) {
      if (time <= previous) throw new Error('dates must increase strictly');
      if (dates === 'daily' && time - previous !== day) throw new Error('missing calendar date');
    }
    for (const value of [x, y]) {
      if (!price.test(value) || !Number.isFinite(Number(value)) || Number(value) <= 0) {
        throw new RangeError('prices must be finite and positive');
      }
    }
    previous = time;
    labels.push(date);
    a.push(Number(x));
    b.push(Number(y));
  }
  return { labels, a, b };
}

function calculate(np, prices, window) {
  const count = prices.labels.length - window;
  const start = performance.now();
  function center(series) {
    // Difference before division preserves small changes between similar prices.
    const returns = new Float64Array(series.length - 1);
    for (let i = 0; i < returns.length; i++) {
      returns[i] = (series[i + 1] - series[i]) / series[i];
      if (!Number.isFinite(returns[i])) throw new RangeError('non-finite return');
    }
    // Translate each window before reduction, including nearly constant returns.
    const shifted = new Float64Array(count * window);
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < window; j++) shifted[i * window + j] = returns[i + j] - returns[i];
    }
    const copying = performance.now();
    const matrix = np.fromFloat64Array(shifted, [count, window]);
    importMs += performance.now() - copying;
    return np.subtract(matrix, np.mean(matrix, { axis: 1, keepdims: true }));
  }
  let importMs = 0;
  const a = center(prices.a);
  const b = center(prices.b);
  const moment = (x, y) => np.divide(np.sum(np.multiply(x, y), { axis: 1 }), window - 1);
  const outputs = [np.sqrt(moment(a, a)), np.sqrt(moment(b, b)), moment(a, b)];
  const computed = performance.now();
  const [volA, volB, cov] = outputs.map(output => {
    const vector = np.toTypedArray(output);
    if (!(vector instanceof Float64Array) || vector.length !== count || !vector.every(Number.isFinite)) {
      throw new RangeError('expected finite Float64 rolling statistics');
    }
    return vector;
  });
  const windows = Array.from({ length: count }, (_, i) => ({
    end: prices.labels[i + window], volatilityA: volA[i], volatilityB: volB[i], covariance: cov[i],
  }));
  return { windows, importMs, computeMs: computed - start - importMs, exportMs: performance.now() - computed,
    importBytes: 2 * count * window * 8, exportBytes: 3 * count * 8 };
}

export async function analyzePrices(file, window, { dates = 'daily', iterations = 1, expectedTier } = {}) {
  if (!Number.isSafeInteger(window) || window < 2) throw new RangeError('window must be at least two returns');
  if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > 10) throw new RangeError('iterations must be 1..10');
  const started = performance.now();
  const prices = readPrices(file, dates);
  if (prices.labels.length <= window) throw new RangeError('window exceeds available returns');
  const np = await import('ndarx');
  if (expectedTier !== undefined && np.tier !== expectedTier) throw new Error('incorrect financial analysis backend');
  const cells = (prices.labels.length - window) * window * iterations;
  const limit = np.tier === 'wasm' ? 100_000 : 1_000_000;
  if (cells > limit) throw new RangeError('rolling window limit exceeded for ' + np.tier + ' backend');
  const runs = [];
  let windows;
  for (let i = 0; i < iterations; i++) {
    const result = calculate(np, prices, window);
    const { windows: output, ...metrics } = result;
    windows = output;
    runs.push({ ...metrics, rss: process.memoryUsage.rss() });
  }
  return { dtype: 'float64', dates, window, observations: prices.labels.length, ddof: 1,
    runtime: np.showRuntime(), runs, windows, elapsedMs: performance.now() - started };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [file, window, iterations = '1', dates, expectedTier, ...extra] = process.argv.slice(2);
  if (!file || !window || extra.length) {
    throw new Error('Usage: node rolling.mjs prices.csv window [iterations] [daily|observations] [native|wasm]');
  }
  const result = await analyzePrices(file, Number(window), { iterations: Number(iterations), dates, expectedTier });
  console.log(JSON.stringify(result, null, 2));
}
