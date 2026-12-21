import test from 'node:test';
import assert from 'node:assert/strict';
import * as np from 'ndarx';
import { cleanSensors } from './clean-sensors.mjs';

test('fallback readings preserve target alignment and only return the valid prefix', () => {
  const table = np.array([[1, 2, 10], [NaN, 3, 11], [4, 5, Infinity]]);
  const saved = cleanSensors(np, table);
  const buffers = [new Float64Array(3), new Float64Array(3)];
  assert.deepEqual(cleanSensors(np, table, buffers), saved);
  const next = cleanSensors(np, np.array([[9, 0, 17]]), buffers);
  assert.equal(next.temperatures.buffer, buffers[0].buffer);
  assert.equal(next.targets.buffer, buffers[1].buffer);
  assert.deepEqual(next, { temperatures: Float64Array.of(9), targets: Float64Array.of(17) });
  assert.deepEqual(saved, { temperatures: Float64Array.of(1, 3), targets: Float64Array.of(10, 11) });
});
