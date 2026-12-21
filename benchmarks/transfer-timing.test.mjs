import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze, schedule, planBlocks } from './transfer-timing.mjs';

const records = phase => schedule(phase).map((task, i) => ({
  task, pid: i + 1, samples: Array.from({ length: 6 }, () => Array(16).fill(1_000_000)),
}));

test('balance each position and every directed transition within blocks', () => {
  for (const phase of ['control', 'pilot']) {
    const order = schedule(phase);
    const cell = t => t.arm + t.boundary;
    const transitions = new Set();
    for (let i = 0; i < 6; i++) {
      const block = order.filter(t => t.block === i).map(cell);
      assert.equal(new Set(block).size, 6);
      assert.equal(new Set(order.filter(t => t.position === i).map(cell)).size, 6);
      block.slice(1).forEach((name, j) => transitions.add(block[j] + '/' + name));
    }
    assert.equal(transitions.size, 30);
    assert.equal(order.filter(t => t.id === 'numpy-ts').length, phase === 'control' ? 0 : 18);
  }
});

test('reject noisy rounds, block drift and steady arm bias even with perfect pooled medians', () => {
  for (const fault of ['round', 'block', 'arm']) {
    const rows = records('control');
    if (fault === 'round') rows[0].samples[3].fill(1_110_000);
    if (fault === 'block') rows[0].samples.forEach(s => s.fill(1_110_000));
    if (fault === 'arm') rows.filter(r => r.task.arm === 'B').forEach(r => r.samples.forEach(s => s.fill(800_000)));
    const result = analyze('control', rows);
    assert.equal(result.status, 'inconclusive');
    assert.equal(result.planning, null);
  }
  const clean = analyze('control', records('control'));
  assert.equal(clean.status, 'stable');
  assert.equal(clean.planning, null);
});

test('one paired contrast per block, precision planning only for stable pilot data', () => {
  const rows = records('pilot');
  for (const { task, samples } of rows) {
    if (task.arm === 'B' && task.boundary === 'resident') samples.forEach(s => s.fill(2_000_000));
  }
  const result = analyze('pilot', rows);
  assert.equal(result.ratios.length, 6);
  assert(result.ratios.every(r => r.contrast === 0.5));
  assert.equal(result.planning.independentBlocks, 12);
  assert.equal(planBlocks(0.1), 24);
  assert.equal(planBlocks(0.2), 84);
  assert.throws(() => planBlocks(NaN));
  rows[1].samples[0].fill(9_000_000);
  assert.equal(analyze('pilot', rows).planning, null);
  rows[1].samples[0][1] = -1;
  assert.throws(() => analyze('pilot', rows));
  assert.throws(() => analyze('pilot', rows.slice(1)));
  assert.throws(() => analyze('pilot', rows.reverse()));
});
