import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { analyzePrices, readPrices } from './rolling.mjs';

const sample = join(import.meta.dirname, 'prices.csv');
const rows = ['2024-02-28,8,16', '2024-02-29,12,12', '2024-03-01,9,18'];
function fixture(t, lines) {
  const folder = mkdtempSync(join(tmpdir(), 'ndarx-prices-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const path = join(folder, 'input.csv');
  writeFileSync(path, ['date,asset_a,asset_b', ...lines].join('\r\n') + '\r\n');
  return path;
}

test('daily dates include leap days and reject gaps, duplicates and invalid calendar dates', t => {
  assert.deepEqual(readPrices(fixture(t, rows)).a, [8, 12, 9]);
  const gap = fixture(t, [...rows.slice(0, 2), '2024-03-04,9,18']);
  assert.throws(() => readPrices(gap), /missing calendar date/);
  assert.equal(readPrices(gap, 'observations').labels[2], '2024-03-04');
  assert.throws(() => readPrices(gap, 'fill'), /daily or observations/);
  for (const date of ['2024-02-28', '2024-02-29', '2024-02-30', '2023-02-29', '2024-3-01']) {
    assert.throws(() => readPrices(fixture(t, [...rows.slice(0, 2), date + ',9,18']), 'observations'), /date/);
  }
});

test('malformed rows, missing values and invalid denominators cannot silently disappear', t => {
  for (const value of ['', '0', '-1', '1e-333', '1e333', 'NaN', 'Infinity', '0xf', '1,2']) {
    assert.throws(() => readPrices(fixture(t, [rows[0], '2024-02-29,' + value + ',12', rows[2]])));
  }
  assert.throws(() => readPrices(fixture(t, rows.slice(1))), /3\.\.10001/);
});

test('rejects invalid window and repetition counts before computation', async () => {
  for (const window of [1, 1.5, 5, NaN]) await assert.rejects(analyzePrices(sample, window), /window/);
  for (const iterations of [0, 11, 1.2]) await assert.rejects(analyzePrices(sample, 2, { iterations }), /iterations/);
});

let installed = false;
try { import.meta.resolve('ndarx'); installed = true; } catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
}
const requiresPackage = { skip: installed ? false : 'needs the installed application' };

test('sample covariance uses two returns, three prices and the last date', requiresPackage, async t => {
  const result = await analyzePrices(sample, 2, { iterations: 3 });
  assert.equal(result.runs.length, 3);
  assert.equal(result.windows.length, 3);
  const first = result.windows[0];
  assert.equal(first.end, '2024-03-01');
  assert.equal(first.covariance, -0.28125);
  for (const field of ['volatilityA', 'volatilityB']) assert.ok(Math.abs(first[field] - 0.75 / Math.sqrt(2)) < 1e-15);
  const gap = fixture(t, [rows[0], rows[1], '2024-03-04,9,18']);
  const delayed = await analyzePrices(gap, 2, { dates: 'observations' });
  assert.deepEqual(delayed.windows, [{ ...first, end: '2024-03-04' }]);
});

test('constant prices, non-finite returns, wrong tier and backend limits', requiresPackage, async t => {
  const { tier } = await import('ndarx');
  await assert.rejects(analyzePrices(sample, 2, { expectedTier: tier === 'wasm' ? 'native' : 'wasm' }), /backend/);
  await assert.rejects(analyzePrices(fixture(t, ['2024-02-28,5e-324,1', ...rows.slice(1)]), 2), /non-finite return/);
  const count = tier === 'wasm' ? 201 : 1101;
  const file = fixture(t, Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10) + ',1,1'));
  await assert.rejects(analyzePrices(file, 100, { iterations: 10 }), /window limit/);
  const result = await analyzePrices(file, 2);
  assert.ok(result.windows.every(w => w.volatilityA === 0 && w.volatilityB === 0 && w.covariance === 0));
});
