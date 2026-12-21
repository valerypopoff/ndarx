import assert from 'node:assert/strict';
import test from 'node:test';
import * as np from 'ndarx';
import { voltages } from './network.mjs';

test('two current sources through a shared return path', () => {
  const edges = [[0, 1, 2], [1, -1, 4]];
  const currents = np.array([[1, 0, 1], [0, 1, -1]]);
  assert.deepEqual(voltages(edges, currents).tolist(), [[6, 4, 2], [4, 4, 0]]);
  assert.deepEqual(voltages(edges, np.array([1, 0])).tolist(), [6, 4]);
});

test('rejects bad components and a floating circuit, then solves parallel branches', () => {
  const currents = np.array([1, 0]);
  for (const edge of [[0, 2, 1], [1, 1, 2], [-1, 0, 0], [0, 1, NaN]]) {
    assert.throws(() => voltages([edge], currents), RangeError);
  }
  assert.throws(() => voltages([[0, 1, 2]], currents), /singular/);
  assert.deepEqual(voltages([[0, 1, 4], [0, 1, 4], [1, -1, 4]], currents).tolist(), [6, 4]);
});
