import test from 'node:test';
import assert from 'node:assert/strict';
import { runningEnergyCost } from './energy.mjs';

test('prices each interval and accumulates independent meter totals', () => {
  const readings = Float64Array.of(100, 20, 102, 24, 105, 24, 106, 26);
  const prices = Float64Array.of(.125, .25, -.0625);
  const cost = runningEnergyCost(readings, 2, prices);
  assert.deepEqual(cost, Float64Array.of(.25, .5, 1, .5, .9375, .375));
  assert.equal(readings[0], 100);
  assert.equal(prices[0], .125);
  readings.fill(0);
  prices.fill(0);
  assert.equal(cost[5], .375);
});

test('rejects reset or incomplete histories and recovers on the next batch', () => {
  for (const rows of [[2, 1], [NaN, 2], [0, Infinity], [1]]) {
    assert.throws(() => runningEnergyCost(Float64Array.from(rows), 1, Float64Array.of(.1)), RangeError);
  }
  assert.throws(() => runningEnergyCost(Float64Array.of(1, 2), 1, Float64Array.of(NaN)), RangeError);
  assert.deepEqual(runningEnergyCost(Float64Array.of(1, 2), 1, Float64Array.of(.1)), Float64Array.of(.1));
});

test('a year of quarter-hour readings agrees with sequential per-meter accounting', () => {
  const n = 365 * 96, m = 4;
  const readings = new Float64Array((n + 1) * m);
  readings.fill(1e9, 0, m);
  const rates = Float64Array.from({ length: n }, (_, i) => i % 96 < 32 ? .139 : .281);
  const expected = new Float64Array(n * m);
  for (let i = 0; i < n * m; i++) {
    readings[i + m] = readings[i] + (i % 17) / 10;
    expected[i] = (i < m ? 0 : expected[i - m]) + (readings[i + m] - readings[i]) * rates[Math.floor(i / m)];
  }
  assert.deepEqual(runningEnergyCost(readings, m, rates), expected);
});
