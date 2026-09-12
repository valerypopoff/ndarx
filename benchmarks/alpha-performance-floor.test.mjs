import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import test from 'node:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { comparisonReport } from '../tests/support/candidate-observation-fixture.mjs';
import {
  buildPairwiseComparisons,
  javascriptClosureDigest,
  summarizeComparisonRounds,
  validateComparisonEvidenceReport,
} from './comparison-schema.mjs';
import { evaluateCurrentAlphaPerformanceFloor, main } from './alpha-performance-floor.mjs';

const packageIdentity = { name: 'ndarx', version: '0.1.0-alpha.1' };
const revision = 'a'.repeat(40);
const manifestSha256 = 'b'.repeat(64);
const runtimeIdentity = Object.freeze({
  package: { ...packageIdentity, buildIdentity: revision },
  backend: { tier: 'native', wasmFlavor: null, nativeFallbackReason: null },
  platform: { target: 'linux-x64-gnu', package: 'ndarx-linux-x64-gnu', os: 'linux', arch: 'x64' },
  runtime: { engine: 'node', node: 'v22.0.0', v8: 'fixture', napi: '10', modules: '127' },
});

function reports({ independentInstallations = false } = {}) {
  return [0, 1, 2].map((offset) => {
    const report = structuredClone(comparisonReport({
      packageIdentity,
      sourceRevision: revision,
      manifestSha256,
      threadMode: '1',
      policy: 'current-alpha',
    }));
    report.generatedAt = `2026-09-09T12:0${offset}:00.000Z`;
    report.source.runtimeIdentity = structuredClone(runtimeIdentity);
    if (independentInstallations) {
      report.source.releaseProvenance = {
        ...report.source.releaseProvenance,
        path: `/temporary/install-${offset}/benchmark-release-provenance.json`,
        sha256: String(offset + 1).repeat(64),
      };
      report.source.loadedJavaScriptClosure = {
        ...report.source.loadedJavaScriptClosure,
        root: `/temporary/install-${offset}/dist`,
      };
    }
    return report;
  });
}

function setSourceRevision(report, sourceRevision) {
  report.source.gitRevision = sourceRevision;
  report.source.runtimeIdentity.package.buildIdentity = sourceRevision;
  report.source.sourceArtifactMatchComponents.nativeBuildIdentity = sourceRevision;
  report.source.sourceArtifactMatchComponents.javascriptBuildIdentity = sourceRevision;
}

function expectIdentityMismatch(inputs, name) {
  for (const report of inputs) {
    assert.deepEqual(validateComparisonEvidenceReport(report, {
      requireCurrentLifecycle: true,
      expectedNumpyVersion: '2.5.3',
    }), [], `${name}: fixture must stay schema-valid`);
  }
  assert.throws(
    () => evaluateCurrentAlphaPerformanceFloor(inputs),
    /reports do not measure one exact retained source\/artifact identity/,
    name,
  );
}

function updateMeasurementRounds(report, caseIndex, key, roundHz) {
  const measurement = report.cases[caseIndex].measurements.find((entry) => (
    `${entry.library}/${entry.apiSurface}` === key
  ));
  assert.ok(measurement, `missing ${key} measurement`);
  const summary = summarizeComparisonRounds(roundHz);
  measurement.statistics.roundHz = [...roundHz];
  measurement.statistics.medianHz = summary.medianHz;
  measurement.statistics.medianNs = 1e9 / summary.medianHz;
  measurement.statistics.madPercent = summary.madPercent;
  report.comparisons = buildPairwiseComparisons(report.cases);
}

test('current-alpha floor composes independent installs of one immutable archive set', () => {
  const inputs = reports({ independentInstallations: true });
  // Archive order and temporary paths are not immutable archive identity. The
  // evaluator must canonicalize copies rather than mutate the original reports.
  inputs[1].source.releaseProvenance.archives.reverse();
  const before = structuredClone(inputs);
  for (const report of inputs) {
    assert.deepEqual(validateComparisonEvidenceReport(report, {
      requireCurrentLifecycle: true,
      expectedNumpyVersion: '2.5.3',
    }), []);
  }
  const verdict = evaluateCurrentAlphaPerformanceFloor(inputs);
  assert.equal(verdict.status, 'pass');
  assert.equal(verdict.schemaVersion, 2);
  assert.equal(verdict.acceptanceEstablished, false);
  assert.equal(verdict.rows.length, 8);
  assert.ok(verdict.rows.every((row) => row.ndarxToNumpy.medianHz === 1));
  assert.deepEqual(
    verdict.observations.map((observation) => observation.releaseProvenanceReceiptSha256),
    ['1'.repeat(64), '2'.repeat(64), '3'.repeat(64)],
  );
  assert.equal(verdict.source.releaseProvenance.sha256, undefined);
  assert.deepEqual(inputs, before);
});

test('current-alpha floor fails a single below-floor raw observation instead of averaging it away', () => {
  const inputs = reports({ independentInstallations: true });
  updateMeasurementRounds(inputs[1], 0, 'ndarx/stable', Array.from({ length: 12 }, () => 79));
  const verdict = evaluateCurrentAlphaPerformanceFloor(inputs);
  assert.equal(verdict.status, 'fail');
  assert.ok(verdict.rows[0].failures.includes('run-2-below-floor'));
});

test('current-alpha floor rejects every changed portable source or archive identity', () => {
  const mutations = [
    ['source revision', (report) => { setSourceRevision(report, 'b'.repeat(40)); }],
    ['package version', (report) => {
      report.source.packageIdentity.version = '0.1.0-alpha.2';
      report.source.runtimeIdentity.package.version = '0.1.0-alpha.2';
    }],
    ['native artifact', (report) => { report.source.nativeArtifact.sha256 = '2'.repeat(64); }],
    ['native artifact size', (report) => { report.source.nativeArtifact.sizeBytes = 2; }],
    ['JavaScript closure', (report) => {
      report.source.loadedJavaScriptArtifacts[0].sha256 = '3'.repeat(64);
      report.source.loadedJavaScriptClosure.sha256 = javascriptClosureDigest(
        report.source.loadedJavaScriptArtifacts,
      );
    }],
    ['runtime identity', (report) => {
      report.source.runtimeIdentity.runtime.modules = '128';
    }],
    ['release manifest', (report) => { report.source.releaseProvenance.manifestSha256 = '5'.repeat(64); }],
    ['release archive name', (report) => { report.source.releaseProvenance.archives[1].name = 'ndarx-linux-x64-gnu-repacked'; }],
    ['release archive', (report) => { report.source.releaseProvenance.archives[1].sha256 = '6'.repeat(64); }],
    ['release archive filename', (report) => { report.source.releaseProvenance.archives[1].file = 'ndarx-win32-x64-repacked.tgz'; }],
  ];
  for (const [name, mutate] of mutations) {
    const inputs = reports({ independentInstallations: true });
    mutate(inputs[2]);
    expectIdentityMismatch(inputs, name);
  }
});

test('current-alpha floor separates stable below-floor results from instability', () => {
  const belowFloor = reports({ independentInstallations: true });
  updateMeasurementRounds(belowFloor[1], 0, 'ndarx/stable', Array.from({ length: 12 }, () => 79));
  const belowFloorVerdict = evaluateCurrentAlphaPerformanceFloor(belowFloor);
  assert.equal(belowFloorVerdict.status, 'fail');
  assert.ok(belowFloorVerdict.rows[0].failures.includes('run-2-below-floor'));
  assert.ok(!belowFloorVerdict.rows[0].failures.includes('run-2-within-run-mad'));

  const unstable = reports({ independentInstallations: true });
  updateMeasurementRounds(unstable[1], 0, 'ndarx/stable', [
    80, 80, 80, 80, 80, 80, 160, 160, 160, 160, 160, 160,
  ]);
  const unstableVerdict = evaluateCurrentAlphaPerformanceFloor(unstable);
  assert.equal(unstableVerdict.status, 'fail');
  assert.ok(unstableVerdict.rows[0].failures.includes('run-2-within-run-mad'));
  assert.ok(!unstableVerdict.rows[0].failures.includes('run-2-below-floor'));

  const aggregateRange = reports({ independentInstallations: true });
  updateMeasurementRounds(aggregateRange[2], 0, 'ndarx/stable', Array.from({ length: 12 }, () => 200));
  updateMeasurementRounds(aggregateRange[2], 0, 'NumPy/not-applicable', Array.from({ length: 12 }, () => 200));
  const aggregateRangeVerdict = evaluateCurrentAlphaPerformanceFloor(aggregateRange);
  assert.ok(aggregateRangeVerdict.rows[0].failures.includes('aggregate-range'));
});

test('current-alpha floor rejects an unfrozen or mismatched observation set', () => {
  const dirty = reports();
  dirty[0].source.worktreeDirty = true;
  assert.throws(() => evaluateCurrentAlphaPerformanceFloor(dirty), /invalid|clean retained package/);

  const mismatched = reports();
  mismatched[2].environment.node = 'v25.0.0';
  assert.throws(() => evaluateCurrentAlphaPerformanceFloor(mismatched), /different host, runtime, thread, or measurement conditions/);
});

test('current-alpha floor rejects missing condition provenance instead of treating it as matching', () => {
  const incomplete = reports();
  delete incomplete[0].environment.v8;
  assert.throws(
    () => evaluateCurrentAlphaPerformanceFloor(incomplete),
    /must record every comparable environment field: v8/,
  );

  const incompleteThreadPolicy = reports();
  delete incompleteThreadPolicy[1].environment.threadEnvironment.OMP_NUM_THREADS;
  assert.throws(
    () => evaluateCurrentAlphaPerformanceFloor(incompleteThreadPolicy),
    /must record every Node thread override fixed to one/,
  );

  const incompleteRuntimeIdentity = reports();
  delete incompleteRuntimeIdentity[1].source.runtimeIdentity.backend;
  assert.throws(
    () => evaluateCurrentAlphaPerformanceFloor(incompleteRuntimeIdentity),
    /must record runtime identity sections: backend/,
  );

  const contradictoryNativeRuntime = reports();
  contradictoryNativeRuntime[1].source.runtimeIdentity.backend.wasmFlavor = 'scalar';
  assert.throws(
    () => evaluateCurrentAlphaPerformanceFloor(contradictoryNativeRuntime),
    /contradictory native runtime diagnostics/,
  );

  const incompleteWasmRuntime = reports();
  incompleteWasmRuntime[1].source.runtimeIdentity.backend.tier = 'wasm';
  incompleteWasmRuntime[1].source.runtimeIdentity.backend.wasmFlavor = 'scalar';
  assert.throws(
    () => evaluateCurrentAlphaPerformanceFloor(incompleteWasmRuntime),
    /incomplete Wasm fallback diagnostics/,
  );

  const contradictoryWasmPlatform = reports();
  contradictoryWasmPlatform[1].source.runtimeIdentity.backend.tier = 'wasm';
  contradictoryWasmPlatform[1].source.runtimeIdentity.backend.wasmFlavor = 'scalar';
  contradictoryWasmPlatform[1].source.runtimeIdentity.backend.nativeFallbackReason = 'forced-wasm';
  assert.throws(
    () => evaluateCurrentAlphaPerformanceFloor(contradictoryWasmPlatform),
    /contradictory backend platform diagnostics/,
  );

  const incompleteReleaseProvenance = reports();
  delete incompleteReleaseProvenance[2].source.releaseProvenance.archives[1].file;
  assert.throws(
    () => evaluateCurrentAlphaPerformanceFloor(incompleteReleaseProvenance),
    /must record complete retained-release archive provenance/,
  );

  const incompleteReceipt = reports();
  delete incompleteReceipt[2].source.releaseProvenance.sha256;
  assert.throws(
    () => evaluateCurrentAlphaPerformanceFloor(incompleteReceipt),
    /release provenance digests must be recorded/,
  );

  const duplicateArchive = reports();
  duplicateArchive[2].source.releaseProvenance.archives[1].name = 'ndarx';
  assert.throws(
    () => evaluateCurrentAlphaPerformanceFloor(duplicateArchive),
    /must bind one root and one distinct platform archive/,
  );

});

test('current-alpha floor CLI writes a schema-2 verdict without overwriting evidence', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ndarx-alpha-floor-'));
  try {
    const inputs = reports({ independentInstallations: true });
    const paths = await Promise.all(inputs.map(async (report, index) => {
      const path = join(directory, `report-${index + 1}.json`);
      await writeFile(path, `${JSON.stringify(report)}\n`, 'utf8');
      return path;
    }));
    const output = join(directory, 'verdict.json');
    const table = console.table;
    console.table = () => {};
    try {
      assert.equal(main([
        '--report', paths[0], '--report', paths[1], '--report', paths[2], '--output', output,
      ]), 0);
    } finally {
      console.table = table;
    }
    const verdict = JSON.parse(await readFile(output, 'utf8'));
    assert.equal(verdict.schemaVersion, 2);
    assert.deepEqual(
      verdict.observations.map((observation) => observation.releaseProvenanceReceiptSha256),
      ['1'.repeat(64), '2'.repeat(64), '3'.repeat(64)],
    );
    assert.throws(
      () => main(['--report', paths[0], '--report', paths[1], '--report', paths[2], '--output', output]),
      /output already exists/,
    );

    const belowFloor = reports({ independentInstallations: true });
    updateMeasurementRounds(belowFloor[1], 0, 'ndarx/stable', Array.from({ length: 12 }, () => 79));
    const belowFloorPaths = await Promise.all(belowFloor.map(async (report, index) => {
      const path = join(directory, `below-floor-report-${index + 1}.json`);
      await writeFile(path, `${JSON.stringify(report)}\n`, 'utf8');
      return path;
    }));
    const belowFloorOutput = join(directory, 'below-floor-verdict.json');
    console.table = () => {};
    try {
      assert.equal(main([
        '--report', belowFloorPaths[0], '--report', belowFloorPaths[1], '--report', belowFloorPaths[2],
        '--output', belowFloorOutput,
      ]), 1);
    } finally {
      console.table = table;
    }
    const belowFloorVerdict = JSON.parse(await readFile(belowFloorOutput, 'utf8'));
    assert.equal(belowFloorVerdict.status, 'fail');
    assert.ok(belowFloorVerdict.rows[0].failures.includes('run-2-below-floor'));

    const invalidOutput = join(directory, 'invalid-verdict.json');
    assert.throws(
      () => main(['--report', paths[0], '--report', paths[0], '--report', paths[2], '--output', invalidOutput]),
      /--report paths must be distinct/,
    );
    assert.equal(existsSync(invalidOutput), false);

    const copiedBytesPath = join(directory, 'copied-report.json');
    await writeFile(copiedBytesPath, await readFile(paths[0]));
    assert.throws(
      () => main(['--report', paths[0], '--report', copiedBytesPath, '--report', paths[2], '--output', invalidOutput]),
      /reports must contain distinct original bytes/,
    );
    assert.equal(existsSync(invalidOutput), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
