import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const np = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
import { cleanSensors } from '../../examples/array-apps/clean-sensors.mjs';

test('sensor cleaning keeps rows aligned, survives empty selections and recovers', () => {
  const x = np.array([[20, 19, 100], [NaN, 22, 110], [Infinity, NaN, 120],
    [24, 23, NaN], [-Infinity, -0, 130], [1, 2, Infinity]]);
  const original = np.toTypedArray(x);
  const expected = { temperatures: Float64Array.of(20, 22, -0), targets: Float64Array.of(100, 110, 130) };
  const first = cleanSensors(np, x);
  assert.deepEqual(first, expected);
  assert.throws(() => cleanSensors(np, np.zeros([2, 4])), /three columns/);
  for (const empty of [np.array([[0, 1, NaN]]), np.zeros([0, 3])]) {
    assert.deepEqual(cleanSensors(np, empty), { temperatures: new Float64Array(), targets: new Float64Array() });
  }
  const next = cleanSensors(np, x);
  next.temperatures.fill(1);
  next.targets.fill(1);
  assert.deepEqual(first, expected);
  assert.deepEqual(np.toTypedArray(x), original);
});

test('repeated cleaning reuses caller outputs across changing workloads', () => {
  const a = new Float64Array(7).fill(-1);
  const b = new Float64Array(7).fill(-2);
  const buffers = [a, b];
  const full = np.array([[NaN, -0, 8], [2, 3, 4], [1, Infinity, 6]]);
  const sparse = np.array([[3, 7, NaN], [4, 5, 1]]);
  const empty = np.zeros([0, 3]);
  const held = cleanSensors(np, full);
  for (let i = 0; i < 100; i++) {
    const result = cleanSensors(np, full, buffers);
    assert.equal(result.temperatures.buffer, a.buffer);
    assert.equal(result.targets.buffer, b.buffer);
    assert.deepEqual(result, held);
    assert.equal(cleanSensors(np, empty, buffers).targets.length, 0);
    assert.throws(() => cleanSensors(np, sparse, [a, a]));
    assert.deepEqual(cleanSensors(np, sparse, buffers), {
      temperatures: Float64Array.of(4), targets: Float64Array.of(1),
    });
    assert.deepEqual(a, Float64Array.of(4, 2, 1, -1, -1, -1, -1));
    assert.deepEqual(b, Float64Array.of(1, 4, 6, -2, -2, -2, -2));
  }
  assert.deepEqual(held.temperatures, Float64Array.of(-0, 2, 1));
});

test('fresh small batches keep exact, transferable outputs across changes of size and density', () => {
  const held = [];
  for (const rows of [256, 1024, 2048, 4096, 8191, 8192, 16384, 32768, 8193, 4097, 4095]) {
    const input = new Float64Array(rows * 3).fill(NaN);
    for (const i of [0, 127, 128, rows - 1]) {
      input.set([Infinity, i === 0 ? -0 : i, i === 0 ? Number.MIN_VALUE : -i], i * 3);
    }
    const source = np.fromFloat64Array(input, [rows, 3]);
    const result = cleanSensors(np, source);
    const expected = {
      temperatures: Float64Array.of(-0, 127, 128, rows - 1),
      targets: Float64Array.of(Number.MIN_VALUE, -127, -128, 1 - rows),
    };
    assert.deepEqual(result, expected);
    for (const column of Object.values(result)) assert.equal(column.buffer.byteLength, column.byteLength);
    const transferred = structuredClone(result.temperatures, { transfer: [result.temperatures.buffer] });
    assert.equal(result.temperatures.byteLength, 0);
    held.push([{ temperatures: transferred, targets: result.targets }, expected]);
    const next = cleanSensors(np, source);
    next.temperatures.fill(42);
    next.targets.fill(42);
    assert.deepEqual(np.toTypedArray(source), input);
  }
  for (const [result, expected] of held) assert.deepEqual(result, expected);
});
