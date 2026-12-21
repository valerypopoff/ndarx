import assert from 'node:assert/strict';
import test from 'node:test';
import { summarize } from './reproduce-native-overlap.mjs';

const MiB = 1024 ** 2;
function sequence(live, finalPhase = 'released') {
  return live.map((count, i) => {
    const created = 4 * Math.min(i + 1, live.length - 1);
    return {
      phase: i === live.length - 1 ? finalPhase : 'batch-' + (i + 1),
      rss: 384 * MiB,
      ledger: {
        wrapperRegistrations: created, backingRegistrations: created,
        bytesRegistered: created * 57_600_000, finalizedWrappers: created - count,
        liveBackings: count, liveWrappers: count, liveBytes: count * 57_600_000,
      },
    };
  });
}

test('the synchronous proof depends on live allocations, independently of RSS and later GC', () => {
  for (const remaining of [0, 4, 16]) {
    const samples = sequence([4, 8, 12, 16, remaining], 'after-three-turns');
    assert.equal(summarize('burst', samples).reached768MiB, false);
  }
  const earlyRelease = sequence([4, 8, 8, 4], 'after-three-turns');
  assert.throws(() => summarize('burst-marking', earlyRelease), /sample 3/);
});

test('yielding writes allow older batches to drain but still require every new owner', () => {
  const samples = sequence([4, 8, 8, 8, 4], 'after-three-turns');
  summarize('write-yield', samples, 'cow');
  assert.throws(() => summarize('write-all', samples, 'cow'), /sample 3/);
  // A turn offers an opportunity to finalize. No collection is guaranteed.
  summarize('write-yield', sequence([4, 8, 12, 16, 16], 'after-three-turns'), 'cow');
  for (const invalid of [[4, 3, 4, 4, 0], [4, 9, 8, 8, 4]]) {
    assert.throws(() => summarize('write-yield', sequence(invalid, 'after-three-turns'), 'cow'));
  }
});

test('use strict limits and measure growth from three to ten, excluding cleanup', () => {
  const samples = sequence([...Array(9).fill(4), 8, 0]);
  samples[0].rss = 768 * MiB;
  samples[2].rss = 400 * MiB;
  samples[9].rss = 528 * MiB;
  samples[10].rss = 900 * MiB;
  assert.deepEqual(summarize('delayed', samples), {
    peakSampleMiB: 768, reached768MiB: true, growthMiB: 128, reached128MiBGrowth: true,
  });
  samples[0].rss--;
  samples[9].rss--;
  assert.equal(summarize('delayed', samples).reached768MiB, false);
  assert.equal(summarize('delayed', samples).reached128MiBGrowth, false);
  assert.throws(() => summarize('steady', samples), /sample 10/);
});

test('reject missing samples, unbalanced ownership, or residual controlled owners', () => {
  const samples = sequence([...Array(10).fill(4), 0]);
  summarize('steady', samples);
  assert.throws(() => summarize('delayed', samples), /sample 10/);
  assert.throws(() => summarize('steady', samples.slice(1)));
  assert.throws(() => summarize('steady', sequence(Array(11).fill(4))), /sample 11/);
  for (const field of Object.keys(samples[1].ledger)) {
    const bad = structuredClone(samples);
    bad[1].ledger[field]++;
    assert.throws(() => summarize('steady', bad));
  }
});

test('copy-on-write keeps all wrappers and shares only until first mutation', () => {
  const samples = sequence([4, 8, 12, 16, 4], 'after-three-turns');
  summarize('write-all', samples, 'cow');
  assert.throws(() => summarize('burst', samples, 'cow'));
  for (const { ledger } of samples) {
    ledger.liveBackings /= 4;
    ledger.backingRegistrations /= 4;
    ledger.liveBytes /= 4;
    ledger.bytesRegistered /= 4;
  }
  summarize('burst', samples, 'cow');
  assert.throws(() => summarize('write-all', samples, 'cow'));
  samples[2].ledger.liveWrappers--;
  samples[2].ledger.finalizedWrappers++;
  assert.throws(() => summarize('burst', samples, 'cow'));
});
