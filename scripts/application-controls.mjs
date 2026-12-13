// Portable replay of the ordinary Windows evidence. Recompute warm growth
// from the original schedule instead of trusting the summary or exit code.
import assert from 'node:assert/strict';
import { validateSoak } from '../tests/support/native-memory-soak.mjs';
import { validateExportSamples } from '../tests/support/native-export-soak.mjs';
import { profile } from '../tests/support/application-cases.mjs';

const schedule = [[1024, 8, 4, 'summary'], [4096, 16, 8, 'full'],
  [16384, 4, 16, 'summary'], [100000, 8, 8, 'full'], [1000000, 8, 8, 'full']];

export function ordinaryCases(major) {
  return [
    ...['float64', 'float32'].flatMap(dtype => [
      ...[1, 2, 3].map(i => 'csv-' + dtype + (i === 1 ? '' : '-' + i)),
      'batch-' + dtype,
    ]),
    'installed-soak', 'retained-checkout-soak',
    'export-float32-c', 'export-float32-reverse', 'export-c', 'export-reverse',
    ...(major === 24 ? ['export-c-2', 'export-c-3'] : []),
  ];
}

function memory(peak, samples, from = 0) {
  assert.ok(Number.isSafeInteger(peak) && peak > 0 && peak < profile.peakBytes, 'peak RSS');
  // Worker samples can fall between the parent's timer ticks.
  for (const rss of samples) assert.ok(Number.isSafeInteger(rss) && rss > 0 && rss < profile.peakBytes, 'RSS sample');
  const growth = samples.at(-1) - samples[from];
  assert.ok(growth < profile.growthBytes, 'warm growth');
  return { peak: Math.max(peak, ...samples), growth };
}

export function replayOrdinary(label, r, { runtime, binding, closure }) {
  const dtype = label.includes('float32') ? 'float32' : 'float64';
  const bytes = dtype === 'float32' ? 4 : 8;
  const node = runtime.runtime.node;
  if (label.startsWith('batch-')) {
    assert.equal(r.node, node);
    assert.equal(r.dtype, dtype);
    assert.deepEqual(r.backend, { tier: 'native', wasmFlavor: null });
    assert.equal(r.forcedGc, false);
    assert.equal(r.workerGeneration, 1);
    assert.equal(r.passed, true);
    assert.deepEqual(r.schedule, schedule);
    assert.equal(r.jobs.length, 100);
    assert.equal(r.samples.length, 5);
    for (const [i, job] of r.jobs.entries()) {
      assert.deepEqual([job.rows, job.features, job.outputs, job.mode], schedule[i % 5]);
      for (const stage of ['generateMs', 'submitMs', 'verifyMs', 'computeMs', 'importMs',
        'transposeCopyMs', 'exportMs', 'endToEndMs']) assert.ok(Number.isFinite(job[stage]) && job[stage] >= 0);
      if (dtype === 'float64') assert.equal(job.transposeCopyMs, 0);
    }
    assert.deepEqual([r.fullJobs, r.summaryJobs, r.fullValueChecks, r.summaryValueChecks,
      r.inputBytes, r.transferBytes], [60, 40, 176655360, 1600, 178792320 * bytes, 176656960 * bytes]);
    const metrics = memory(r.peakRss, r.samples.map((s, i) => {
      assert.equal(s.completedJobs, (i + 1) * 20);
      assert.equal(s.phase, 'afterDrainAndOneTurn');
      return s.rss;
    }));
    assert.equal(r.warmGrowth, metrics.growth);
    return metrics;
  }
  if (label.startsWith('export-')) {
    assert.equal(r.mode, 'native-export-soak');
    assert.deepEqual(r.runtime, runtime);
    assert.equal(r.explicitGc, false);
    assert.equal(r.identity.nativeSha256, binding);
    assert.deepEqual(r.identity.javascript, closure);
    assert.equal(r.dtype ?? 'float64', dtype);
    assert.equal(r.reverse, label.endsWith('reverse'));
    assert.deepEqual(validateExportSamples(r.samples, r.reverse, dtype), r.acceptance);
    return memory(r.maximumSampledRss, r.samples.map(s => s.rss), 19);
  }
  assert.equal(r.runtime.node, node);
  assert.equal(r.runtime.tier, 'native');
  assert.equal(r.runtime.explicitGc, false);
  const peak = r.mainThread.maximumSampledRss;
  if (label.startsWith('csv-')) {
    assert.equal(r.runtime.packageEntry, 'node_modules/ndarx/dist/index.js');
    assert.equal(r.runtime.buildIdentity, runtime.package.buildIdentity);
    assert.equal(r.runtime.wasmFlavor, null);
    assert.equal(r.dtype, dtype);
    assert.equal(r.diagnosticWasm, false);
    assert.equal(r.rows, 1_000_000);
    assert.equal(r.inputBytes, 8_000_000 * bytes);
    assert.equal(r.runs.length, 10);
    assert.equal(r.maximumBudgetFraction, Math.max(...r.runs.map(s => s.maximumBudgetFraction)));
    for (const s of r.runs) {
      assert.ok(Number.isFinite(s.maximumBudgetFraction) && s.maximumBudgetFraction >= 0 && s.maximumBudgetFraction < 1);
      assert.ok(Number.isFinite(s.stagesMs.transposeCopy) && s.stagesMs.transposeCopy >= 0);
    }
    return memory(peak, r.runs.map(s => s.memoryAfterYield.rss), 2);
  }
  assert.ok(['installed-soak', 'retained-checkout-soak'].includes(label));
  assert.equal(r.runtime.packageEntry, label === 'installed-soak' ? 'node_modules/ndarx/dist/index.js' : 'dist/index.js');
  assert.equal(r.mode, 'native-memory-soak');
  assert.equal(r.runtime.memoryDiagnostics, false);
  assert.deepEqual(validateSoak(r.samples), r.acceptance);
  return memory(peak, r.samples.map(s => s.rss), 19);
}
