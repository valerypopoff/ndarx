import test from 'node:test';
import assert from 'node:assert/strict';
import { policies, runSchedule } from './transfer-lifetime.mjs';
import { analyze, order, qualified } from './transfer-throughput.mjs';

test('only three valid quiet readings below 15% qualify', () => {
  const low = { busy: 14.9, elapsed: 5000, coverage: 1 };
  assert(qualified([low, low, low]));
  assert(!qualified([low, low]));
  for (const bad of [{ busy: 15 }, { busy: -1 }, { busy: NaN }, { coverage: 0.85 }, { elapsed: 7500 }]) {
    assert(!qualified([low, { ...low, ...bad }, low]));
  }
});

test('each schedule charges the last wait and samples after verification', async () => {
  for (const policy of policies) {
    let n = 0, checked = 0, immediate = false, resolved = false;
    const interval = Number(policy.split('-')[1]);
    const marker = await runSchedule(policy, () => {
      assert.equal(n, checked);
      n++;
      immediate = resolved = false;
      if (n === 108 || n % interval === 0) setImmediate(() => { immediate = true; });
      Promise.resolve().then(() => { resolved = true; });
    }, i => assert.equal(checked, i), i => {
      assert.equal(n, i);
      assert.equal(immediate, i % interval === 0);
      assert.equal(resolved, policy === 'microtask' || immediate);
      checked++;
    });
    assert.equal(checked, 108);
    assert.equal(marker, policy.startsWith('turn-'));
  }
});

test('control and pilot balance positions and transitions', () => {
  for (const phase of ['control', 'pilot']) {
    const tasks = order(phase), n = phase === 'control' ? 4 : 5;
    const repeats = phase === 'control' ? 1 : 2;
    const transitions = new Map();
    const name = t => t.policy + t.arm;
    assert.equal(tasks.length, n * n * repeats);
    for (let p = 0; p < n; p++) {
      const names = tasks.filter(t => t.position === p).map(name);
      assert.equal(new Set(names).size, n);
      for (const id of names) assert.equal(names.filter(k => k === id).length, repeats);
    }
    for (const [i, t] of tasks.entries()) {
      if (!t.position) continue;
      const key = name(tasks[i - 1]) + '>' + name(t);
      transitions.set(key, (transitions.get(key) ?? 0) + 1);
    }
    assert.equal(transitions.size, n * (n - 1));
    for (const count of transitions.values()) assert.equal(count, repeats);
  }
});

const rows = phase => order(phase).map((task, i) => ({
  task, pid: i + 1, wallNs: 300_000_000, peakBytes: task.policy === 'burst' ? 200 : 100,
  durationsNs: Array(108).fill(task.policy === 'burst' ? 1_000_000 : 2_000_000),
}));

test('use paired process contrasts, preserve slow calls and suppress noisy comparisons', () => {
  const control = rows('control');
  assert.equal(analyze('control', control).status, 'stable');
  for (const r of control.filter(r => r.task.arm === 'B')) r.durationsNs = r.durationsNs.map(t => t * 1.2);
  assert.equal(analyze('control', control).status, 'inconclusive');
  const pilot = rows('pilot');
  const result = analyze('pilot', pilot);
  assert.equal(result.comparisons.length, 5);
  for (const c of result.comparisons.filter(c => c.policy !== 'burst')) {
    assert.equal(c.medianPeakRatio, 0.5);
    assert.equal(c.medianThroughputRatio, 0.5);
    assert.equal(c.pairs.length, 10);
  }
  pilot[0].durationsNs[107] *= 20;
  assert.deepEqual(analyze('pilot', pilot).comparisons, []);
  pilot[0].durationsNs.pop();
  assert.throws(() => analyze('pilot', pilot));
  assert.throws(() => analyze('pilot', pilot.slice(1)));
  assert.throws(() => analyze('pilot', pilot.reverse()));
});
