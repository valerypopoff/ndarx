// Replay the local soak and recovery reports. Compare only like Node versions
// and precisions, and retain the original boundaries for every growth window.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , directory, version = process.version] = process.argv;
assert.ok(directory, 'Usage: node check-normalization-workers.mjs <results> [vX.Y.Z]');
const read = name => JSON.parse(readFileSync(join(directory, name + '.json'), 'utf8'));
const mib = bytes => (bytes / 2 ** 20).toFixed(1);
const schedule = [[1024, 8, 4, 'summary'], [4096, 16, 8, 'full'],
  [16384, 4, 16, 'summary'], [100000, 8, 8, 'full'], [1000000, 8, 8, 'full']];
for (const dtype of ['float32', 'float64']) {
  let reference;
  for (const variant of ['fresh', 'reuse', 'fused']) {
    const name = [version, dtype, variant].join('-');
    const soak = read(name);
    const repeats = ['', '-2', '-3'].map(suffix => read(name + '-recovery' + suffix));
    for (const report of [soak, ...repeats]) {
      assert.equal(report.node, version);
      assert.equal(report.dtype, dtype);
    }
    assert.equal(soak.passed, true, soak.error);
    assert.deepEqual(soak.backend, { tier: 'native', wasmFlavor: null });
    assert.deepEqual([soak.workerGeneration, soak.forcedGc, soak.jobs.length], [1, false, 300]);
    assert.deepEqual(soak.schedule, schedule);
    for (const [i, job] of soak.jobs.entries()) {
      assert.deepEqual([job.rows, job.features, job.outputs, job.mode], schedule[i % schedule.length]);
    }
    assert.deepEqual([soak.fullJobs, soak.summaryJobs, soak.fullValueChecks, soak.summaryValueChecks],
      [180, 120, 529966080, 4800]);
    assert.equal(soak.samples.length, 15);
    const rss = soak.samples.map((sample, i) => {
      assert.equal(sample.completedJobs, (i + 1) * 20);
      assert.equal(sample.phase, 'afterDrainAndOneTurn');
      assert.ok(sample.rss > 0 && sample.rss <= soak.peakRss);
      return sample.rss;
    });
    assert.deepEqual(soak.windowGrowth, [0, 5, 10].map(i => rss[i + 4] - rss[i]));
    assert.equal(soak.totalGrowth, rss[14] - rss[0]);
    assert.ok(soak.peakRss < 1024 ** 3);
    assert.ok([...soak.windowGrowth, soak.totalGrowth].every(n => n < 128 * 2 ** 20));
    for (const recovery of repeats) {
      assert.equal(recovery.generation, 1);
      assert.equal(recovery.rejections, 2);
      assert.ok(recovery.summaryPeak > 0 && recovery.summaryPeak <= recovery.peak && recovery.peak < 1024 ** 3);
      for (const [mode, count] of [['summary', 5], ['full', 3]]) {
        const hashes = recovery.digests[mode];
        assert.equal(hashes.length, count);
        assert.equal(new Set(hashes).size, 1);
        assert.match(hashes[0], /^[a-f0-9]{64}$/);
      }
      const values = [soak.inputBytes, soak.transferBytes, recovery.original, recovery.digests];
      reference ??= values;
      assert.deepEqual(values, reference, name);
    }
    const peaks = repeats.map(r => r.summaryPeak).sort((a, b) => a - b);
    console.log(name, 'peak/end/growth MiB', ...[soak.peakRss, rss[14], soak.totalGrowth].map(mib),
      'windows', ...soak.windowGrowth.map(mib), 'summary min/median/max', ...peaks.map(mib));
  }
}
