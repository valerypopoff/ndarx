import test from 'node:test';
import assert from 'node:assert/strict';
import { sensorSpread } from './sensor-spread.mjs';

for (const Type of [Float32Array, Float64Array]) {
  test(Type.name + ' preserves good readings in other channels and isolates batches', () => {
    const x = Type.of(1, NaN, NaN, 3, NaN, 8, NaN, Infinity, 5, 8, NaN, 4);
    const snapshot = x.slice();
    const result = sensorSpread(x, 4);
    assert.equal(result.missing, 5);
    assert.deepEqual(x, snapshot);
    x.fill(0);
    assert.deepEqual(sensorSpread(x, 4).std, new Type(4));
    assert.deepEqual(result.std, Type.of(2, 0, NaN, NaN));
    assert.deepEqual(sensorSpread(new Type(), 2).std, Type.of(NaN, NaN));
    assert.throws(() => sensorSpread(x, 5), RangeError);
  });
}
