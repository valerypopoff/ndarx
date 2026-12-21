import test from 'node:test';
import assert from 'node:assert/strict';
import { inventory, summarize, verdict } from './run.mjs';
import { resources } from './resources.mjs';

function trial(ratio) {
  const blocks = Array.from({ length: 16 }, (_, i) =>
    (i % 2 ? [1, 0, 0, 1] : [0, 1, 1, 0]).map(side => {
      const samples = Array(12).fill(side ? 10 * ratio : 10);
      return { side, samples, count: samples.length, elapsed: samples.reduce((a, b) => a + b) };
    }));
  return { blocks };
}

test('control-only runs cover every standard workload with no peer launches', () => {
  const controls = inventory('controls');
  assert.deepEqual(Object.keys(controls), Object.keys(inventory()));
  assert.equal(Object.values(controls).flat().length, 0);
  assert.throws(() => inventory('unknown'));
});

test('throughput counts stalled slots even if CPU or GC explains the delay', () => {
  const stalled = trial(1);
  for (const block of stalled.blocks.slice(0, 3)) {
    for (const slot of block) if (slot.side) {
      slot.elapsed *= 2;
      slot.profile = { user: 120000, system: 0, gc: [{ offset: 0, ms: 120 }] };
    }
  }
  assert.equal(verdict([trial(1), stalled], true, false), 'blocked');
});

test('a displaced control blocks the case even when the other launch passes', () => {
  assert.equal(verdict([trial(1), trial(1)], true, true), 'pass');
  assert.equal(verdict([trial(1), trial(1.15)], true, true), 'blocked');
  assert.throws(() => verdict([trial(1)], true, true));
});

test('both launches must agree beyond the practical margin', () => {
  assert.equal(verdict([trial(2), trial(1.2)], false, true), 'ndarx faster');
  assert.equal(verdict([trial(0.6), trial(0.7)], false, true), 'peer faster');
  assert.equal(verdict([trial(1.2), trial(0.6)], false, true), 'inconclusive');
  assert.equal(verdict([trial(1.2), trial(1.05)], false, true), 'inconclusive');
  const noisy = trial(2);
  noisy.blocks.splice(0, 4, ...trial(1).blocks.slice(0, 4));
  assert.equal(verdict([trial(2), noisy], false, true), 'inconclusive');
});

test('a stall changes elapsed throughput without changing the typical call', () => {
  const { blocks } = trial(1);
  for (const slot of blocks.flat()) if (slot.side) {
    slot.samples[0] += 120;
    slot.elapsed += 120;
  }
  assert.equal(summarize(blocks, true).median, 1);
  assert.ok(Math.abs(summarize(blocks, false).median - 2) < 1e-12);
  assert.equal(blocks[0][1].samples[0], 130);
});

test('reject incomplete or reordered evidence and nonfinite samples', () => {
  const { blocks } = trial(1);
  assert.throws(() => summarize(blocks.slice(1), true));
  blocks[0][0].samples.push(10);
  assert.throws(() => summarize(blocks, true));
  blocks[0][0].samples.pop();
  blocks[0][0].samples[0] = NaN;
  assert.throws(() => summarize(blocks, true));
  [blocks[0], blocks[1]] = [blocks[1], blocks[0]];
  assert.throws(() => summarize(blocks, false));
});

test('balanced timing cancels a linear drift in log latency', () => {
  const { blocks } = trial(1);
  blocks.flat().forEach((slot, i) => {
    slot.samples = slot.samples.map(x => x * 1.01 ** i);
    slot.elapsed *= 1.01 ** i;
  });
  const { low, high } = summarize(blocks, true);
  assert(Math.abs(low - 1) < 1e-12 && Math.abs(high - 1) < 1e-12);
});

test('resource accounting preserves descheduled time and clips boundary GC', () => {
  function slot(count, user) {
    const memory = { rss: 1024 };
    return { elapsed: 300, count, profile: { user, system: 0, memory, after: memory,
      gc: [{ offset: 297, ms: 10 }] } };
  }
  const stats = resources([slot(100, 300000), slot(50, 150000)]);
  assert.equal(stats.cpuShare, 0.75);
  assert.equal(stats.cpuMsPerCall, 3);
  assert.equal(stats.gcShare, 0.01);
  assert.equal(stats.gcCount, 2);
  assert.equal(stats.costVsCpuShare, -1);
  assert.equal(stats.costVsGcShare, null);
  const overlap = slot(100, 300000);
  overlap.profile.gc.push({ offset: 295, ms: 4 });
  assert.equal(resources([overlap]).gcShare, 5 / 300);
  assert.throws(() => resources([]));
  assert.throws(() => resources([{ ...slot(10, 0), elapsed: 60 }]));
  assert.throws(() => resources([slot(10, NaN)]));
});
