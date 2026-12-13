import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import { comparisonReport } from '../tests/support/candidate-observation-fixture.mjs';
import {
  COMPARISON_NODE_GC_POLICY, COMPARISON_MAX_RSS_GROWTH_BYTES, COMPARISON_RSS_OBSERVATION_POLICY,
  COMPARISON_CASE_RSS_POLICY,
} from './comparison-lifecycle.mjs';

import {
  COMPARISON_REPORT_SCHEMA,
  JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM,
  COMPARISON_IMPLEMENTATION_ORDER,
  buildWilliamsSchedule,
  buildOperationAlignedWinLossSummary,
  buildPairwiseComparisons,
  comparisonCaseSet,
  javascriptClosureDigest,
  requiredWilliamsRounds,
  validateComparisonManifest,
  validateComparisonEvidenceReport,
} from './comparison-schema.mjs';

import {
  beginComparisonOutputAttempt,
  commitComparisonOutput,
  failComparisonOutputAttempt,
  writeFreshComparisonOutput,
} from './comparison-output.mjs';

test('explicit selection of every manifest case is a full case set', () => {
  assert.equal(comparisonCaseSet(3, 3), 'full');
  assert.equal(comparisonCaseSet(2, 3), 'subset');
  for (const [selected, manifest] of [[0, 3], [4, 3], [1, 0], [1.5, 3]]) {
    assert.throws(() => comparisonCaseSet(selected, manifest), /valid positive counts/);
  }
});

test('comparison JavaScript artifacts require canonical relative file names', () => {
  const source = comparisonReport({ packageIdentity: { name: 'ndarx', version: '0.1.0-alpha.1' },
    sourceRevision: 'a'.repeat(40), manifestSha256: 'b'.repeat(64), threadMode: '1' });
  assert.deepEqual(validateComparisonEvidenceReport(source), []);
  const withPath = (relativePath) => {
    const report = structuredClone(source);
    report.source.loadedJavaScriptArtifacts[1].relativePath = relativePath;
    report.source.loadedJavaScriptArtifacts.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
    report.source.loadedJavaScriptClosure.sha256 = javascriptClosureDigest(report.source.loadedJavaScriptArtifacts);
    return report;
  };
  for (const relativePath of ['', '.', './index.js', 'internal/./index.js', 'internal//index.js', 'index.js/',
    '../index.js', 'internal/../index.js', '/index.js', 'C:/index.js', 'C:index.js', 'internal\\index.js',
    '\0index.js', 'internal/index\0.js']) {
    const errors = validateComparisonEvidenceReport(withPath(relativePath));
    assert.ok(errors.some((error) => error.includes('.relativePath must be a normalized path below dist')),
      `${JSON.stringify(relativePath)}: ${errors.join('; ')}`);
  }
  for (const relativePath of ['index.js', 'internal/runtime.v2.js', 'internal/.runtime.js']) {
    assert.deepEqual(validateComparisonEvidenceReport(withPath(relativePath)), [], relativePath);
  }
});

test('comparison output attempts finalize successful and failed marker states', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-comparison-output-'));
  const outputPath = join(directory, 'report.json');
  try {
    const successful = beginComparisonOutputAttempt(outputPath, { suite: 'test' });
    assert.ok(successful);
    assert.equal(existsSync(`${outputPath}.in-progress.json`), true);
    commitComparisonOutput(successful, '{"status":"ok"}\n');
    assert.equal(readFileSync(outputPath, 'utf8'), '{"status":"ok"}\n');
    assert.equal(existsSync(`${outputPath}.in-progress.json`), false);

    const failed = beginComparisonOutputAttempt(outputPath, { suite: 'test' });
    assert.ok(failed);
    failComparisonOutputAttempt(failed, { error: 'synthetic failure' });
    const marker = JSON.parse(readFileSync(`${outputPath}.in-progress.json`, 'utf8'));
    assert.equal(marker.state, 'failed');
    assert.equal(marker.error, 'synthetic failure');
    assert.equal(existsSync(outputPath), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('fresh consolidated verdict output is atomically create-only', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-comparison-fresh-output-'));
  const outputPath = join(directory, 'verdict.json');
  try {
    assert.equal(writeFreshComparisonOutput(outputPath, '{"status":"first"}\n'), outputPath);
    assert.equal(readFileSync(outputPath, 'utf8'), '{"status":"first"}\n');
    assert.equal(existsSync(`${outputPath}.in-progress.json`), false);
    assert.throws(
      () => writeFreshComparisonOutput(outputPath, '{"status":"replacement"}\n'),
      /output already exists/,
    );
    assert.equal(readFileSync(outputPath, 'utf8'), '{"status":"first"}\n');

    const directoryOutput = join(directory, 'verdict-directory.json');
    mkdirSync(directoryOutput);
    assert.throws(
      () => writeFreshComparisonOutput(directoryOutput, '{"status":"unexpected"}\n'),
      /output already exists/,
    );

    const markedOutput = join(directory, 'marked-verdict.json');
    writeFileSync(`${markedOutput}.in-progress.json`, '{"state":"in-progress"}\n');
    assert.throws(
      () => writeFreshComparisonOutput(markedOutput, '{"status":"unexpected"}\n'),
      /unfinished attempt marker/,
    );
    assert.equal(existsSync(markedOutput), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('top-level comparison runner failures retain their diagnostic in the marker', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-comparison-runner-'));
  const outputPath = join(directory, 'report.json');
  const runnerPath = fileURLToPath(new URL('./comparison-report.mjs', import.meta.url));
  try {
    const run = spawnSync(process.execPath, [
      '--expose-gc',
      runnerPath,
      '--skip-python',
      '--case', 'add/float64/allocate/1K',
      '--rounds', '1',
      '--output', outputPath,
    ], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      encoding: 'utf8',
      windowsHide: true,
    });

    assert.notEqual(run.status, 0);
    const marker = JSON.parse(readFileSync(`${outputPath}.in-progress.json`, 'utf8'));
    assert.equal(marker.state, 'failed');
    assert.match(
      marker.error,
      /does not cover complete Node-peer Williams schedules/,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('operation-aligned summary never selects a faster unrelated ndarx row', () => {
  const data = {
    Ufuncs: {
      tables: [{
        title: 'add',
        columns: ['Library', '100K'],
        rows: [
          ['ndarx add allocate', '10'],
          ['ndarx add preallocate', '1,000'],
          ['NumPy add allocate', '100'],
          ['NumPy add preallocate', '500'],
        ],
        comparisonGroups: [
          { id: 'add/allocate', candidateRow: 0, competitorRows: [2] },
          { id: 'add/preallocate', candidateRow: 1, competitorRows: [3] },
        ],
      }],
    },
  };

  const summary = buildOperationAlignedWinLossSummary(data);
  assert.deepEqual(
    { wins: summary.wins, losses: summary.losses, comparable: summary.comparable },
    { wins: 1, losses: 1, comparable: 2 },
  );
  assert.deepEqual(summary.cases.map((entry) => entry.id), [
    'add/allocate/100K',
    'add/preallocate/100K',
  ]);
});

test('tables without explicit comparison groups do not affect the tally', () => {
  const summary = buildOperationAlignedWinLossSummary({
    Reductions: {
      tables: [{
        title: 'mixed operations',
        columns: ['Operation', '100K'],
        rows: [
          ['ndarx sum', 1_000],
          ['NumPy variance', 1],
        ],
      }],
    },
  });
  assert.equal(summary.comparable, 0);
  assert.deepEqual(summary.byCompetitor, []);
});

test('explicit groups include every declared metric column by default', () => {
  const summary = buildOperationAlignedWinLossSummary({
    Ufuncs: {
      tables: [{
        title: 'add',
        columns: ['Library', '1K', '100K'],
        rows: [
          ['ndarx add', 20, 10],
          ['NumPy add', 10, 20],
        ],
        comparisonGroups: [{ id: 'add/allocate', candidateRow: 0, competitorRows: [1] }],
      }],
    },
  });
  assert.deepEqual(
    { wins: summary.wins, losses: summary.losses, comparable: summary.comparable },
    { wins: 1, losses: 1, comparable: 2 },
  );
});

test('manifest validation rejects duplicate or incomplete comparison cases', () => {
  const errors = validateComparisonManifest({
    schemaVersion: 1,
    numpyVersion: '2.2.6',
    cases: [
      {
        id: 'add/1K',
        operation: 'add',
        dtype: 'float64',
        allocation: 'allocate',
        inputFixture: 'arange',
        shape: [1_000],
        ndarxSurfaces: ['stable'],
        jsBaselines: [],
        label: '1K',
      },
      {
        id: 'add/1K',
        operation: '',
        dtype: 'float64',
        allocation: 'allocate',
        inputFixture: 'arange',
        shape: [0],
        ndarxSurfaces: ['unknown'],
        jsBaselines: ['unknown'],
        label: '',
      },
    ],
  });
  assert.ok(errors.some((error) => error.includes('duplicates add/1K')));
  assert.ok(errors.some((error) => error.includes('.operation')));
  assert.ok(errors.some((error) => error.includes('.shape')));
  assert.ok(errors.some((error) => error.includes('.ndarxSurfaces')));
});

test('checked-in comparison manifest satisfies the strict schema', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('./comparison-cases.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual(validateComparisonManifest(manifest), []);

  const invalidFixture = structuredClone(manifest);
  invalidFixture.fixture.sortMultiplier += 1;
  assert.ok(validateComparisonManifest(invalidFixture).some((error) => error.includes('multiplier')));

  const invalidRank = structuredClone(manifest);
  invalidRank.cases[0].shape = [1, 1_000];
  assert.ok(validateComparisonManifest(invalidRank).some((error) => error.includes('shape rank')));

  const invalidBaseline = structuredClone(manifest);
  invalidBaseline.cases[0].jsBaselines = [];
  assert.ok(validateComparisonManifest(invalidBaseline).some((error) => error.includes('jsBaselines')));
});

test('current-NumPy alpha manifest is a separate stable-root scorecard policy', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('./comparison-cases-current.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual(validateComparisonManifest(manifest), []);
  assert.equal(manifest.numpyVersion, '2.5.3');
  assert.equal(manifest.policy, 'alpha-current-numpy-v1');
  assert.deepEqual(
    manifest.cases.map((benchmarkCase) => benchmarkCase.id),
    [
      'add/float64/allocate/100K',
      'add/float64/allocate/1M',
      'sum/float64/scalar-result/100K',
      'sum/float64/scalar-result/1M',
      'sum/float64/scalar-result/10M',
      'concatenate/float64/allocate/2x100K',
      'matmul/float64/allocate/256',
      'matmul/float64/allocate/512',
    ],
  );
  assert.ok(manifest.cases.every((benchmarkCase) => (
    benchmarkCase.ndarxSurfaces.length === 1
      && benchmarkCase.ndarxSurfaces[0] === 'stable'
  )));

  const invalidVersion = structuredClone(manifest);
  invalidVersion.numpyVersion = '2.2.6';
  assert.ok(validateComparisonManifest(invalidVersion).some((error) => error.includes('2.5.3')));
});

test('Williams schedules balance positions and directed carryover', () => {
  for (const count of [3, 4]) {
    const items = Array.from({ length: count }, (_, index) => `i${index}`);
    const schedule = buildWilliamsSchedule(items);
    assert.equal(schedule.length, count % 2 === 0 ? count : count * 2);
    for (let position = 0; position < count; position += 1) {
      const occurrences = new Map(items.map((item) => [item, 0]));
      for (const row of schedule) occurrences.set(row[position], occurrences.get(row[position]) + 1);
      assert.equal(new Set(occurrences.values()).size, 1);
    }
    const carryover = new Map();
    for (const row of schedule) {
      for (let index = 1; index < row.length; index += 1) {
        const key = `${row[index - 1]}>${row[index]}`;
        carryover.set(key, (carryover.get(key) || 0) + 1);
      }
    }
    assert.equal(carryover.size, count * (count - 1));
    assert.equal(new Set(carryover.values()).size, 1);
  }
  assert.equal(requiredWilliamsRounds([2, 3, 4]), 12);
});

test('pairwise report preserves surface and case identity', () => {
  const comparisons = buildPairwiseComparisons([{
    id: 'sum/100K',
    operation: 'sum',
    shape: [100_000],
    dtype: 'float64',
    allocation: 'scalar-result',
    inputFixture: 'arange',
    threadPolicy: '1',
    lifecyclePolicy: 'bounded-output-134217728-bytes-v1',
    measurements: [
      { library: 'ndarx', apiSurface: 'stable', statistics: { medianHz: 200 }, correctness: { status: 'pass' } },
      { library: 'ndarx', apiSurface: 'experimental', statistics: { medianHz: 250 }, correctness: { status: 'pass' } },
      { library: 'NumPy', apiSurface: 'not-applicable', statistics: { medianHz: 100 }, correctness: { status: 'pass' } },
    ],
  }]);
  assert.equal(comparisons.length, 2);
  assert.deepEqual(comparisons.map((comparison) => comparison.ndarxSurface), [
    'stable',
    'experimental',
  ]);
  assert.deepEqual(comparisons.map((comparison) => comparison.ratio), [2, 2.5]);
  assert.ok(comparisons.every((comparison) => comparison.threadPolicy === '1'));
  assert.ok(comparisons.every((comparison) => (
    comparison.lifecyclePolicy === 'bounded-output-134217728-bytes-v1'
  )));
});

test('evidence report requires bounded lifecycle and thread provenance', () => {
  const timing = {
    targetMillisecondsPerRound: 15,
    rounds: 6,
    warmupCalls: 1,
  };
  const checksum = (length) => ({
    length,
    encoding: 'float64-le',
    exactSha256: 'a'.repeat(64),
    sampleIndices: [0],
    sampleValues: [0],
    weightedSample: 0,
  });
  const measurement = (library, apiSurface) => ({
    library,
    apiSurface,
    statistics: {
      medianHz: 100,
      medianNs: 10_000_000,
      roundHz: [90, 95, 100, 100, 105, 110],
      iterationsPerRound: 8,
      madPercent: 5,
    },
    correctness: {
      status: 'pass',
      outputDtype: 'float64',
      outputShape: [1_000],
      checksum: checksum(1_000),
      allocation: {
        contract: 'allocate',
        proof: 'fresh-non-shared',
        secondCallSameObject: false,
        firstSecondShareMemory: false,
        outputSharesInput: false,
      },
      inputs: ['left', 'right'].map((name) => ({
        name,
        dtype: 'float64',
        shape: [1_000],
        before: checksum(1_000),
        after: checksum(1_000),
      })),
    },
  });
  const valid = {
    schemaVersion: COMPARISON_REPORT_SCHEMA,
    source: {
      gitRevision: 'a'.repeat(40),
      worktreeDirty: true,
      manifest: { path: 'manifest.json', sha256: 'b'.repeat(64) },
      nativeArtifact: {
        path: 'ndarx.node',
        sha256: 'c'.repeat(64),
        sizeBytes: 1,
        modifiedAt: '2026-07-14T00:00:00.000Z',
      },
      loadedJavaScriptArtifacts: [
        {
          path: 'dist/experimental.js',
          relativePath: 'experimental.js',
          sha256: 'e'.repeat(64),
          sizeBytes: 1,
          modifiedAt: '2026-07-14T00:00:00.000Z',
        },
        {
          path: 'dist/index.js',
          relativePath: 'index.js',
          sha256: 'd'.repeat(64),
          sizeBytes: 1,
          modifiedAt: '2026-07-14T00:00:00.000Z',
        },
      ],
      loadedJavaScriptClosure: {
        root: 'dist',
        algorithm: JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM,
        fileCount: 2,
        totalSizeBytes: 2,
        sha256: '',
      },
      packageIdentity: { name: 'ndarx', version: '0.0.1' },
      runtimeIdentity: { package: { name: 'ndarx', version: '0.0.1', buildIdentity: null } },
      packageMode: 'checkout',
      releaseProvenance: null,
      sourceArtifactMatch: 'not-established',
      sourceArtifactMatchComponents: {
        nativeBuildIdentity: null,
        nativeBuildIdentityMatchesRevision: false,
        javascriptSourceMatch: 'not-established',
        javascriptBuildIdentity: null,
        javascriptBuildIdentityMatchesRevision: false,
        javascriptClosureMatchesSidecar: false,
        javascriptClosureKind: 'comparison',
        bindingMatchesJavaScript: false,
        javascriptIdentityReason: 'javascript-build-identity-missing',
        retainedReleaseProvenanceMatchesPackage: null,
      },
      stableEntry: 'dist/index.js',
      experimentalEntry: 'dist/experimental.js',
    },
    claimEligibility: {
      eligible: false,
      scope: 'source/artifact/report provenance prerequisite; not sufficient for controlled performance or release claims',
      reasons: [
        'not-retained-package',
        'native-build-identity-missing',
        'javascript-build-identity-missing',
        'binding-javascript-identity-mismatch',
        'complete-source-artifact-match-not-established',
        'worktree-dirty',
      ],
    },
    selection: {
      manifestPath: 'manifest.json',
      manifestSha256: 'b'.repeat(64),
      manifestCaseCount: 1,
      selectedCaseCount: 1,
      manifestKind: 'canonical',
      caseSet: 'full',
      runMode: 'full',
      selectedCaseIds: ['add/float64/allocate/1K'],
      numpyIncluded: true,
    },
    environment: {
      threadMode: '1',
      threadPolicy: 'fixed:1',
      garbageCollectionExposed: true,
      node: 'v22.0.0',
      cpuModel: 'test cpu',
      ndarxLinalgBackends: { matmul: 'matrixmultiply', decomposition: 'nalgebra' },
    },
    numpyPolicy: {
      ...timing,
      lifecyclePolicy: 'bounded-output-134217728-bytes-v1',
      threadPolicy: 'fixed:1',
    },
    numpyEnvironment: {
      python: '3.12.10', pythonImplementation: 'CPython', platform: 'Linux', machine: 'x86_64', processor: 'test cpu',
      numpy: '2.2.6', threadpoolctl: '3.6.0', numpyConfig: {},
      threadMode: '1', threadPolicy: 'fixed:1',
      threadEnvironment: Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, '1'])),
      threadPools: [],
    },
    methodology: {
      implementationOrder: COMPARISON_IMPLEMENTATION_ORDER,
      timing,
      lifecycle: {
        id: 'bounded-output-134217728-bytes-v1',
        allocationIterationBudgetBytes: 134_217_728,
        nodeGarbageCollection: 'outside-timed-region-between-implementations',
      },
    },
    cases: [{
      id: 'add/float64/allocate/1K',
      operation: 'add',
      dtype: 'float64',
      allocation: 'allocate',
      inputFixture: 'arange',
      shape: [1_000],
      ndarxSurfaces: ['stable', 'experimental'],
      jsBaselines: ['Float64Array'],
      threadPolicy: 'fixed:1',
      lifecyclePolicy: 'bounded-output-134217728-bytes-v1',
      timingPolicy: timing,
      iterationCap: 16,
      inputChecksum: checksum(1_000),
      measurements: [
        measurement('ndarx', 'stable'),
        measurement('ndarx', 'experimental'),
        measurement('Float64Array', 'not-applicable'),
        measurement('NumPy', 'not-applicable'),
      ],
    }],
  };
  valid.source.loadedJavaScriptClosure.sha256 = javascriptClosureDigest(
    valid.source.loadedJavaScriptArtifacts,
  );
  valid.comparisons = buildPairwiseComparisons(valid.cases);
  assert.deepEqual(validateComparisonEvidenceReport(valid), []);
  assert.ok(validateComparisonEvidenceReport(valid, { requireCurrentLifecycle: true })
    .some((error) => error.includes('current v3 lifecycle')));

  const currentLifecycle = structuredClone(valid);
  const lifecycleId = 'bounded-output-134217728-bytes-v2';
  currentLifecycle.numpyPolicy.lifecyclePolicy = lifecycleId;
  Object.assign(currentLifecycle.methodology.lifecycle, {
    id: lifecycleId, nodeGarbageCollection: COMPARISON_NODE_GC_POLICY,
    maximumObservedRssGrowthBytes: COMPARISON_MAX_RSS_GROWTH_BYTES,
    rssObservation: COMPARISON_RSS_OBSERVATION_POLICY,
  });
  currentLifecycle.memory = { initialRssBytes: 100, maximumObservedRssBytes: 200, maximumObservedRssGrowthBytes: 100 };
  for (const row of currentLifecycle.cases) row.lifecyclePolicy = lifecycleId;
  currentLifecycle.comparisons = buildPairwiseComparisons(currentLifecycle.cases);
  assert.deepEqual(validateComparisonEvidenceReport(currentLifecycle), []);
  assert.ok(validateComparisonEvidenceReport(currentLifecycle, { requireCurrentLifecycle: true })
    .some((error) => error.includes('current v3 lifecycle')));
  const currentId = 'bounded-output-134217728-bytes-v3';
  currentLifecycle.methodology.lifecycle.id = currentId;
  currentLifecycle.methodology.lifecycle.rssObservation = COMPARISON_CASE_RSS_POLICY;
  currentLifecycle.numpyPolicy.lifecyclePolicy = currentId;
  const [single] = currentLifecycle.cases;
  Object.assign(single, { lifecyclePolicy: currentId, outputBytesPerCall: 8000, iterationCap: 16777 });
  currentLifecycle.comparisons = buildPairwiseComparisons(currentLifecycle.cases);
  currentLifecycle.memory.cases = [{ id: single.id, ...currentLifecycle.memory }];
  currentLifecycle.memory.coordinatorMaximumRssBytes = 200;
  assert.deepEqual(validateComparisonEvidenceReport(currentLifecycle, { requireCurrentLifecycle: true }), []);
  const zeroGrowth = structuredClone(currentLifecycle);
  zeroGrowth.memory = { initialRssBytes: 100, maximumObservedRssBytes: 100, maximumObservedRssGrowthBytes: 0 };
  zeroGrowth.memory.cases = [{ id: single.id, ...zeroGrowth.memory }];
  zeroGrowth.memory.coordinatorMaximumRssBytes = 100;
  assert.deepEqual(validateComparisonEvidenceReport(zeroGrowth, { requireCurrentLifecycle: true }), []);
  for (const change of [
    (report) => { delete report.memory; },
    (report) => { report.memory.cases[0].initialRssBytes = 101; report.memory.cases[0].maximumObservedRssGrowthBytes = 99; },
    (report) => { report.cases[0].iterationCap += 1; },
    (report) => { report.cases[0].outputBytesPerCall -= 1; },
    (report) => { report.memory.initialRssBytes = -1; },
    (report) => { report.memory = { initialRssBytes: 0, maximumObservedRssBytes: 0, maximumObservedRssGrowthBytes: 0 }; },
    (report) => { report.memory = { initialRssBytes: 0, maximumObservedRssBytes: 100, maximumObservedRssGrowthBytes: 100 }; },
    (report) => { report.memory.maximumObservedRssGrowthBytes = 99; },
    (report) => { report.memory.maximumObservedRssBytes = Number.MAX_SAFE_INTEGER; report.memory.maximumObservedRssGrowthBytes = Number.MAX_SAFE_INTEGER - 100; },
    (report) => { report.methodology.lifecycle.maximumObservedRssGrowthBytes += 1; },
    (report) => { report.methodology.lifecycle.rssObservation = 'process-peak'; },
    (report) => { report.methodology.lifecycle.nodeGarbageCollection = 'outside-timed-region-between-implementations'; },
    (report) => { report.methodology.lifecycle.id = 'bounded-output-1-bytes-v2'; },
  ]) {
    const malformed = structuredClone(currentLifecycle); change(malformed);
    assert.notDeepEqual(validateComparisonEvidenceReport(malformed), []);
  }

  for (const change of [
    (report) => { delete report.numpyEnvironment; },
    (report) => { report.numpyEnvironment.threadEnvironment.OMP_NUM_THREADS = '2'; },
    (report) => { report.numpyEnvironment.threadPools = [{ user_api: 'blas', num_threads: 2 }]; },
    (report) => { report.cases[0].measurements[0].statistics.medianHz = 1000; },
    (report) => { report.cases[0].measurements[0].statistics.madPercent = 0; },
    (report) => {
      report.methodology.timing.rounds = 1;
      report.numpyPolicy.rounds = 1;
      for (const row of report.cases) {
        row.timingPolicy.rounds = 1;
        for (const entry of row.measurements) Object.assign(entry.statistics, { roundHz: [100], madPercent: 0 });
      }
    },
  ]) {
    const malformed = structuredClone(valid); change(malformed);
    assert.notDeepEqual(validateComparisonEvidenceReport(malformed), []);
  }

  const divergentPeer = structuredClone(valid);
  divergentPeer.cases[0].measurements[1].correctness.checksum.exactSha256 = 'f'.repeat(64);
  assert.ok(validateComparisonEvidenceReport(divergentPeer).some(
    (error) => error.includes('correctness hashes must agree'),
  ));

  const retainedPackage = structuredClone(valid);
  retainedPackage.source.worktreeDirty = false;
  retainedPackage.source.packageMode = 'retained-package';
  retainedPackage.source.releaseProvenance = {
    path: 'benchmark-release-provenance.json',
    sha256: '1'.repeat(64),
    manifestSha256: '2'.repeat(64),
    archives: [
      { name: 'ndarx', file: 'ndarx.tgz', sha256: '3'.repeat(64) },
      { name: 'ndarx-win32-x64-msvc', file: 'platform.tgz', sha256: '4'.repeat(64) },
    ],
  };
  retainedPackage.source.runtimeIdentity.package.buildIdentity = 'a'.repeat(40);
  retainedPackage.source.sourceArtifactMatchComponents = {
    nativeBuildIdentity: 'a'.repeat(40),
    nativeBuildIdentityMatchesRevision: true,
    javascriptSourceMatch: 'established',
    javascriptBuildIdentity: 'a'.repeat(40),
    javascriptBuildIdentityMatchesRevision: true,
    javascriptClosureMatchesSidecar: true,
    javascriptClosureKind: 'comparison',
    bindingMatchesJavaScript: true,
    javascriptIdentityReason: null,
    retainedReleaseProvenanceMatchesPackage: true,
  };
  retainedPackage.source.sourceArtifactMatch = 'established';
  retainedPackage.claimEligibility.eligible = true;
  retainedPackage.claimEligibility.reasons = [];
  assert.deepEqual(validateComparisonEvidenceReport(retainedPackage), []);

  const retainedPackageWithoutRecordMatch = structuredClone(retainedPackage);
  retainedPackageWithoutRecordMatch.source
    .sourceArtifactMatchComponents.retainedReleaseProvenanceMatchesPackage = null;
  assert.ok(validateComparisonEvidenceReport(retainedPackageWithoutRecordMatch).some(
    (error) => error.includes('retainedReleaseProvenanceMatchesPackage must match package mode'),
  ));

  const forgedJavaScriptBinding = structuredClone(valid);
  forgedJavaScriptBinding.source.worktreeDirty = false;
  forgedJavaScriptBinding.source.gitRevision = 'a'.repeat(40);
  forgedJavaScriptBinding.source.packageMode = 'retained-package';
  forgedJavaScriptBinding.source.releaseProvenance = {
    path: 'benchmark-release-provenance.json',
    sha256: '1'.repeat(64),
    manifestSha256: '2'.repeat(64),
    archives: [
      { name: 'ndarx', file: 'ndarx.tgz', sha256: '3'.repeat(64) },
      { name: 'ndarx-win32-x64-msvc', file: 'platform.tgz', sha256: '4'.repeat(64) },
    ],
  };
  forgedJavaScriptBinding.source.runtimeIdentity.package.buildIdentity = 'a'.repeat(40);
  forgedJavaScriptBinding.source.sourceArtifactMatchComponents = {
    nativeBuildIdentity: 'a'.repeat(40),
    nativeBuildIdentityMatchesRevision: true,
    javascriptSourceMatch: 'established',
    javascriptBuildIdentity: 'a'.repeat(40),
    javascriptBuildIdentityMatchesRevision: true,
    javascriptClosureMatchesSidecar: false,
    javascriptClosureKind: 'comparison',
    bindingMatchesJavaScript: true,
    javascriptIdentityReason: null,
    retainedReleaseProvenanceMatchesPackage: true,
  };
  forgedJavaScriptBinding.source.sourceArtifactMatch = 'established';
  forgedJavaScriptBinding.claimEligibility.eligible = true;
  forgedJavaScriptBinding.claimEligibility.reasons = [];
  assert.ok(validateComparisonEvidenceReport(forgedJavaScriptBinding).some(
    (error) => error.includes('JavaScript build identity match must be derived'),
  ));

  const invalid = structuredClone(valid);
  invalid.environment.garbageCollectionExposed = false;
  invalid.source.sourceArtifactMatch = 'not-established';
  invalid.claimEligibility.eligible = true;
  invalid.cases[0].measurements[0].statistics.iterationsPerRound = 17;
  const errors = validateComparisonEvidenceReport(invalid);
  assert.ok(errors.some((error) => error.includes('garbageCollectionExposed')));
  assert.ok(errors.some((error) => error.includes('claimEligibility.eligible')));
  assert.ok(errors.some((error) => error.includes('exceeds the case iteration cap')));
});
