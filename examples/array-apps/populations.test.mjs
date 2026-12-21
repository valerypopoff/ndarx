import assert from 'node:assert/strict';
import test from 'node:test';
import { simulatePopulation, stressDetector } from './populations.mjs';

test('replay a single population in any order without sharing stream state', () => {
  const a = simulatePopulation(0, 1);
  const b = simulatePopulation(0, 2);
  assert.notDeepEqual(a.alerts, b.alerts);
  assert.notEqual(a.threshold, b.threshold);
  assert.deepEqual(a, simulatePopulation(0, 1));
  assert.notDeepEqual(a.alerts, simulatePopulation(1, 1).alerts);
  assert.throws(() => simulatePopulation(0, 2 ** 29), RangeError);
  assert.throws(() => stressDetector(0, 0), RangeError);
});

// With known population moments, the squared score is noncentral chi-square
// with two degrees of freedom. Sum its Poisson mixture of even-df tails.
function idealAlertRate(shift) {
  const z = -Math.log(0.01);
  const m = shift ** 2 / 2;
  let weight = Math.exp(-m), term = Math.exp(-z);
  let tail = term, rate = 0;
  for (let k = 1; k <= 150; k++) {
    rate += weight * tail;
    weight *= m / k;
    term *= z / k;
    tail += term;
  }
  return rate;
}

test('fitted detector tracks the ideal Gaussian response across fresh populations', () => {
  const { groups } = stressDetector();
  assert.deepEqual(groups.map(g => g.shift), [0, 2, 4, 6]);
  assert.deepEqual(groups.map(g => g.rows), [1048576, 262144, 262144, 262144]);
  assert.deepEqual(groups.map(g => g.alerts), [10844, 53700, 227608, 261872]);
  for (const g of groups) {
    assert(g.minRate <= g.rate && g.rate <= g.maxRate);
    // Finite training and calibration windows add variation to the ideal rate.
    assert(Math.abs(g.rate - idealAlertRate(g.shift)) < (g.shift === 0 ? 0.002 : 0.01));
  }
});
