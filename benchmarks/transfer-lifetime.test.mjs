import test from 'node:test';
import assert from 'node:assert/strict';
import { lifetimeOrder, runSchedule } from './transfer-lifetime.mjs';

test('each boundary and scheduling policy appears twice in mirrored process order', () => {
  const order = lifetimeOrder();
  assert.equal(order.length, 30);
  assert.equal(new Set(order.slice(0, 15).map(t => JSON.stringify(t))).size, 15);
  assert.deepEqual(order.slice(15), order.slice(0, 15).reverse());
});

test('only immediate policies cross turns and every batch contains the intended calls', async () => {
  for (const [policy, size] of Object.entries({
    burst: 108, microtask: 108, 'turn-36': 36, 'turn-12': 12, 'turn-1': 1,
  })) {
    const groups = [], samples = [];
    let pending = false, microtasks = 0, count = 0;
    const marker = await runSchedule(policy, () => {
      if (!pending) {
        pending = true;
        groups.push(0);
        setImmediate(() => { pending = false; });
      }
      assert.equal(microtasks, policy === 'microtask' ? count : Math.floor(count / size) * size);
      queueMicrotask(() => microtasks++);
      groups[groups.length - 1]++;
      count++;
    }, call => samples.push(call));
    assert.equal(marker, size < 108);
    assert.deepEqual(groups, Array(108 / size).fill(size));
    assert.deepEqual(samples, Array.from({ length: 9 }, (_, i) => 12 * (i + 1)));
    assert.equal(count, 108);
  }
});

test('unknown schedules and failed requests stop the experiment', async () => {
  await assert.rejects(runSchedule('fast', () => {}, () => {}), /unknown scheduling/);
  let count = 0;
  await assert.rejects(runSchedule('turn-1', () => {
    if (++count === 4) throw new Error('invalid output');
  }, () => {}), /invalid output/);
  assert.equal(count, 4);
});
