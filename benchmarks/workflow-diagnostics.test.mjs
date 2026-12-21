import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createDemoSamples } from '../examples/preprocess-worker.mjs';
import { currentPlatformTarget, nativeBinaryName } from '../scripts/package-contract.mjs';
import { createWorkflowAdapters, peerWithoutInstalledSourceHashes, portablePeerProvenance, readLocalWorkflowContext } from './workflow-adapters.mjs';
import {
  createPreprocessSamples,
  createWorkflowFixture,
  preprocessOracle,
  selectWorkflowCases,
  verifyWorkflowOutput,
} from './workflow-cases.mjs';
import {
  collectWorkflowDiagnostic,
  createWorkflowDiagnosticReport,
  invokeWorkflowDiagnosticWorker,
  parseWorkflowDiagnosticArgs,
  runOwnedWorkflowWorker,
  runWorkflowDiagnostic,
  summarizeWarmStability,
} from './workflow-diagnostics.mjs';

function warmRecord(...groups) {
  return {
    status: 'pass',
    processes: groups.map((_, processIndex) => ({ processIndex, pid: 10 + processIndex })),
    rounds: groups.flatMap((values, processIndex) => values.map((millisecondsPerCall, i) => ({
      processIndex, processPid: 10 + processIndex, round: i + 1, millisecondsPerCall,
    }))),
  };
}

test('warm stability checks latency within launches and across their medians independently', () => {
  const options = { processes: 3, rounds: 4 };
  const flat = [100, 100, 100, 100];
  const boundary = warmRecord(flat, [95, 95, 105, 105], flat);
  const summary = summarizeWarmStability(boundary, options);
  assert.equal(summary.status, 'stable');
  assert.deepEqual(summary.perProcess[1], {
    processIndex: 1, pid: 11, medianMs: 100, madPercent: 5, rangePercent: 10, withinLimits: true,
  });
  const spike = summarizeWarmStability(warmRecord(flat, flat, [100, 100, 100, 111]), options);
  assert.equal(spike.status, 'noisy');
  assert.equal(spike.acrossProcesses.withinLimits, true);
  assert.equal(spike.perProcess[2].madPercent, 0);
  const drift = summarizeWarmStability(warmRecord(flat, flat, flat.map(() => 112)), options);
  assert.equal(drift.status, 'noisy');
  assert.ok(drift.perProcess.every(p => p.withinLimits));
  assert.equal(drift.acrossProcesses.rangePercent, 12);
  assert.equal(summarizeWarmStability(warmRecord([1], [1], [1]), { ...options, rounds: 1 }).status,
    'insufficient');
});

test('warm stability rejects missing, duplicated, misattributed and invalid observations', () => {
  const group = [1, 1, 1];
  for (const corrupt of [
    r => r.processes.pop(), r => r.rounds.pop(), r => { r.status = 'unsupported'; },
    r => { r.processes[0].processIndex = 2; }, r => { r.rounds[2].round = 1; },
    r => { r.rounds[2].processPid = 11; }, r => { r.rounds[2].processIndex = 1; },
    ...[0, -1, NaN, Infinity, null, '1'].map(value => r => { r.rounds[2].millisecondsPerCall = value; }),
  ]) {
    const record = warmRecord(group, group, group);
    corrupt(record);
    assert.throws(() => summarizeWarmStability(record, { processes: 3, rounds: 3 }), /warm/);
  }
});

test('preprocessing oracle distinguishes constants and adjacent Float64 observations', () => {
  const rows = 100_000;
  const samples = new Float64Array(rows * 8).fill(1e16);
  assert.throws(() => preprocessOracle(rows, samples), /constant column 0/);
  for (let row = 1; row < rows; row += 2) samples.fill(1e16 + 2, row * 8, row * 8 + 8);
  // Each standardized feature alternates -1 and 1. The sums of the
  // fixed weight columns are 3.125 and 3.125 respectively.
  const first = [-3.125, -3.125];
  assert.deepEqual([...preprocessOracle(rows, samples).values], [...Array(8).fill(0), ...first]);
  const full = preprocessOracle(rows, samples, 'full');
  assert.deepEqual([...full.values.subarray(0, 4)], [...first, 3.125, 3.125]);
  assert.deepEqual([...preprocessOracle(rows, samples, 'summary').values],
    [0, 0, 3.125, 3.125, ...first, 3.125, 3.125]);
});

test('workflow diagnostic keeps the peer set counterbalanced and requires a fresh output', () => {
  assert.throws(() => parseWorkflowDiagnosticArgs([]), /--output is required/);
  assert.throws(() => parseWorkflowDiagnosticArgs([
    '--output', 'report.json', '--rounds', '5',
  ]), /Williams cycles of 6/);
  const parsed = parseWorkflowDiagnosticArgs([
    '--output', 'report.json', '--case', 'add-100k', '--rounds', '6', '--processes', '3',
  ]);
  assert.deepEqual(parsed.caseIds, ['add-100k']);
  assert.deepEqual(parsed.implementations, ['ndarx-stable', 'numpy-ts', 'typedarray']);
  assert.throws(() => parseWorkflowDiagnosticArgs([
    '--output', 'report.json', '--package-root', 'installed',
  ]), /must be supplied together/);
  assert.throws(() => parseWorkflowDiagnosticArgs([
    '--output', 'report.json', '--release-provenance', 'receipt.json',
  ]), /must be supplied together/);
});

test('the three numerical peers share a complete six-round schedule', () => {
  const implementations = ['ndarx-stable', 'numpy-ts', 'pyodide-numpy'];
  const args = ['--output', 'fresh.json', ...implementations.flatMap(id => ['--implementation', id])];
  assert.deepEqual(parseWorkflowDiagnosticArgs(args).implementations, implementations);
  assert.throws(() => parseWorkflowDiagnosticArgs([...args, '--rounds', '3']), /Williams cycles of 6/);
});

test('workflow diagnostic rejects ambiguous source and internal-worker arguments', () => {
  const request = Buffer.from(JSON.stringify({ mode: 'cold' })).toString('base64url');
  assert.equal(parseWorkflowDiagnosticArgs(['--worker', request]).workerRequest.mode, 'cold');
  for (const args of [
    ['--worker', request, '--output', 'report.json'],
    ['--output', 'report.json', '--worker', request],
    ['--worker', Buffer.from('null').toString('base64url')],
    ['--output', 'report.json', '--package-root', 'first', '--package-root', 'second',
      '--release-provenance', 'receipt.json'],
    ['--output', 'first.json', '--output', 'second.json'],
    ['--output', 'report.json', '--release-provenance', 'first', '--release-provenance', 'second',
      '--package-root', 'installed'],
    ['--output', 'report.json', '--worker', 'bad\0request'],
  ]) assert.throws(() => parseWorkflowDiagnosticArgs(args));
});

test('local installed workflow selection is explicit and cannot impersonate retained evidence', () => {
  const base = ['--output', 'fresh.json', '--local-package-root', 'installed'];
  assert.equal(parseWorkflowDiagnosticArgs(base).localPackageRoot, 'installed');
  for (const args of [
    [...base, '--package-root', 'retained', '--release-provenance', 'receipt'],
    [...base, '--implementation', 'typedarray'],
    [...base, '--local-package-root', 'other'],
    ['--output', 'fresh.json', '--local-package-root', ''],
  ]) assert.throws(() => parseWorkflowDiagnosticArgs(args));
});

test('local source snapshot is propagated to every child and detects changes before publication', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ndarx-local-workflow-'));
  const binary = nativeBinaryName(currentPlatformTarget());
  try {
    mkdirSync(join(root, 'dist'));
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'ndarx', version: '0.0.1' }));
    for (const name of ['index.js', 'dist/index.js', 'dist/experimental.js']) writeFileSync(join(root, name), 'module.exports = {};\n');
    writeFileSync(join(root, binary), 'fixture-native');
    const local = await readLocalWorkflowContext({ localPackageRoot: root });
    await assert.rejects(readLocalWorkflowContext({ ...local, packageRoot: root }), /mutually exclusive/);
    await assert.rejects(readLocalWorkflowContext({ expectedLocalSource: local.expectedLocalSource }), /requires/);
    const options = parseWorkflowDiagnosticArgs(['--output', join(root, 'report.json'), '--local-package-root', root,
      '--implementation', 'ndarx-stable', '--case', 'add-100k']);
    let calls = 0, published;
    const peer = { id: 'ndarx-stable', package: { name: 'ndarx', version: '0.0.1' }, runtime: { tier: 'native' } };
    const invokeWorker = request => {
      calls++;
      assert.equal(request.localPackageRoot, root);
      assert.deepEqual(request.expectedLocalSource, local.expectedLocalSource);
      assert.equal(request.packageRoot, undefined);
      assert.equal(request.releaseProvenance, undefined);
      if (request.mode === 'cold') return { pid: calls, processIndex: request.processIndex,
        implementation: 'ndarx-stable', status: 'pass', taskElapsedMs: 1, peer };
      return { pid: calls, processIndex: request.processIndex, peers: { 'ndarx-stable': peer },
        unsupported: [], finalMemory: {}, records: [{ implementation: 'ndarx-stable', status: 'pass', calibratedIterations: 1,
          rounds: Array.from({ length: request.rounds }, (_, i) => ({ round: i + 1, millisecondsPerCall: 1, elapsedMs: 1, iterations: 1 })) }] };
    };
    await runWorkflowDiagnostic(options, {
      createOutput: () => ({ publish: value => { published = value; }, fail: () => {} }), invokeWorker,
    });
    assert.equal(calls, 6);
    assert.equal(published.candidateArchiveReference, null);
    assert.equal(published.claimEligibility.eligible, false);
    assert.deepEqual(published.localInstalledSource, local.expectedLocalSource);
    assert.equal(published.methodology.roundsPerProcess, options.rounds);
    assert.equal(published.cases[0].results[0].warmStability.status, 'stable');
    await assert.rejects(collectWorkflowDiagnostic(options, { invokeWorker: request => {
      const result = invokeWorker(request);
      if (request.mode === 'cold' && request.processIndex === 2) writeFileSync(join(root, binary), 'changed-native');
      return result;
    } }), /installed source changed/);
    await assert.rejects(readLocalWorkflowContext(local), /installed source changed/);
    await assert.rejects(readLocalWorkflowContext({ localPackageRoot: process.cwd() }), /cannot select the checkout/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('retained workflow propagates and binds the installed package receipt across child processes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ndarx-retained-workflow-'));
  const packageRoot = join(root, 'node_modules', 'ndarx');
  const receiptPath = join(packageRoot, 'benchmark-release-provenance.json');
  const digest = 'a'.repeat(64);
  try {
    mkdirSync(join(packageRoot, 'dist'), { recursive: true });
    writeFileSync(join(packageRoot, 'package.json'), JSON.stringify({ name: 'ndarx', version: '0.0.1' }));
    writeFileSync(join(packageRoot, 'index.js'), 'module.exports = {};\n');
    writeFileSync(join(packageRoot, 'dist', 'index.js'), 'module.exports = {};\n');
    writeFileSync(join(packageRoot, 'dist', 'experimental.js'), 'module.exports = {};\n');
    writeFileSync(receiptPath, JSON.stringify({ schemaVersion: 1, packageRoot,
      packageIdentity: { name: 'ndarx', version: '0.0.1' }, manifestSha256: digest,
      archives: [{ name: 'ndarx', file: 'ndarx.tgz', sha256: digest },
        { name: 'ndarx-win32-x64-msvc', file: 'platform.tgz', sha256: digest }],
    }));
    const receiptSha = createHash('sha256').update(readFileSync(receiptPath)).digest('hex');
    const options = parseWorkflowDiagnosticArgs(['--output', join(root, 'report.json'),
      '--package-root', packageRoot, '--release-provenance', receiptPath,
      '--implementation', 'ndarx-stable', '--case', 'add-100k']);
    const finalAdapter = { provenance: { id: 'ndarx-stable',
      package: { name: 'ndarx', version: '0.0.1' }, root: packageRoot,
      resolvedEntry: join(packageRoot, 'dist', 'index.js'), runtime: { tier: 'native' } } };
    const peer = portablePeerProvenance(finalAdapter);
    const requests = [];
    let report;
    const invokeWorker = (request) => {
      requests.push(request);
      assert.equal(request.packageRoot, packageRoot);
      assert.equal(request.releaseProvenance, receiptPath);
      assert.equal(request.expectedReleaseSha256, receiptSha);
      if (request.mode === 'cold') return { pid: 2, processIndex: request.processIndex,
        implementation: 'ndarx-stable', status: 'pass', taskElapsedMs: 1,
        peer, releaseProvenanceSha256: receiptSha };
      return { pid: 1, processIndex: request.processIndex, peers: { 'ndarx-stable': peer },
        releaseProvenanceSha256: receiptSha, unsupported: [], finalMemory: {},
        records: [{ implementation: 'ndarx-stable', status: 'pass', calibratedIterations: 1,
          rounds: Array.from({ length: request.rounds }, (_, index) => ({
            round: index + 1, millisecondsPerCall: 1, elapsedMs: 1, iterations: 1,
          })) }],
      };
    };
    await runWorkflowDiagnostic(options, {
      createOutput: () => ({ publish: (value) => { report = value; }, fail: (error) => { throw error; } }),
      inspectFinalAdapters: async () => [finalAdapter],
      invokeWorker,
    });
    assert.equal(requests.length, 6);
    assert.equal(report.candidateArchiveReference.manifestSha256, digest);
    assert.equal(report.candidateArchiveReference.releaseProvenanceSha256, receiptSha);
    assert.equal(report.reportOnly, true);
    // Reused mock PIDs still correspond to three distinct process launches.
    assert.equal(report.cases[0].results[0].warmStability.perProcess.length, 3);
    assert.equal(report.claimEligibility.eligible, false);
    assert.ok(!report.claimEligibility.reasons.includes('not-retained-package-evidence'));
    await assert.rejects(collectWorkflowDiagnostic(options, { invokeWorker: (request) => ({
      ...invokeWorker(request), releaseProvenanceSha256: 'c'.repeat(64),
    }) }), /changed release provenance/);
    writeFileSync(receiptPath, '{}');
    await assert.rejects(collectWorkflowDiagnostic(options, { invokeWorker: () => {
      throw new Error('must not spawn after invalid receipt');
    } }), /release provenance schemaVersion/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('workflow diagnostic fixtures fail closed for unsupported dtype, wrong values, and mutation', () => {
  const benchmarkCase = selectWorkflowCases({ caseIds: ['add-100k'], profile: 'full' })[0];
  const fixture = createWorkflowFixture(benchmarkCase);
  assert.throws(() => verifyWorkflowOutput(fixture, new Float64Array(fixture.expected.values.length)), /expected/);

  const mutated = createWorkflowFixture(benchmarkCase);
  mutated.inputs.left[0] += 1;
  assert.throws(() => verifyWorkflowOutput(mutated, mutated.expected.values), /mutated diagnostic input/);

  assert.throws(() => createWorkflowFixture({ ...benchmarkCase, dtype: 'float32' }), /only supports float64/);
});

test('Float32 cases require an owned output of the requested precision', () => {
  const [single] = selectWorkflowCases({ caseIds: ['roundtrip-100k-f32'] });
  const fixture = createWorkflowFixture(structuredClone(single));
  assert.throws(() => createWorkflowFixture({ ...single, size: 1 }), /registered float32/);
  const { source } = fixture.inputs;
  assert.ok(source instanceof Float32Array);
  assert.throws(() => verifyWorkflowOutput(fixture, source), /owned Float32Array/);
  assert.throws(() => verifyWorkflowOutput(fixture, Float64Array.from(source)), /owned Float32Array/);
  verifyWorkflowOutput(fixture, source.slice());
  const wrong = source.slice();
  wrong[0] += 1;
  assert.throws(() => verifyWorkflowOutput(fixture, wrong), /expected/);
  assert.ok(selectWorkflowCases({ profile: 'full' }).every(c => c.dtype === 'float64'));
});

test('round trips reject borrowed results and respect bounded typed-array spans', async () => {
  const [benchmarkCase] = selectWorkflowCases({ caseIds: ['roundtrip-100k'] });
  const fixture = createWorkflowFixture(benchmarkCase);
  const { source } = fixture.inputs;
  assert.throws(() => verifyWorkflowOutput(fixture, source.subarray()), /owned Float64Array/);
  const padded = new Float64Array(source.length + 2).fill(NaN);
  padded.set(source, 1);
  fixture.inputs.source = padded.subarray(1, -1);
  assert.throws(() => verifyWorkflowOutput(fixture, padded.slice().subarray(1, -1)), /owned Float64Array/);
  for (const adapter of await createWorkflowAdapters({ include: ['numpy-ts', 'typedarray'] })) {
    const run = adapter.createRunner(fixture);
    const first = run();
    verifyWorkflowOutput(fixture, first, adapter.id);
    first.fill(NaN);
    verifyWorkflowOutput(fixture, run(), adapter.id);
  }
});

test('workflow diagnostic shares the documented worker recipe fixture exactly', () => {
  assert.deepEqual(createPreprocessSamples(17), createDemoSamples(17));
});

test('full-output and summary batch cases match all three independent adapters', async () => {
  // Native loading is process-global. Keep this real-backend check isolated
  // from the later synthetic installed-source/cache fault test.
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import {createWorkflowAdapters} from ${JSON.stringify(new URL('./workflow-adapters.mjs', import.meta.url).href)};
    import {selectWorkflowCases,createWorkflowFixture,verifyWorkflowOutput} from ${JSON.stringify(new URL('./workflow-cases.mjs', import.meta.url).href)};
    const cases=selectWorkflowCases({profile:'full'}).filter(value=>value.task==='batch-projection');
    assert.equal(cases.length,4);
    const single=selectWorkflowCases({caseIds:['roundtrip-100k-f32','add-100k-f32','sum-1m-f32',
      'matmul-256-f32','batch-full-inline-1k-f32']});
    for(const adapter of await createWorkflowAdapters()) {
      for(const benchmarkCase of cases) {
        const fixture=createWorkflowFixture(benchmarkCase);
        assert.equal(fixture.expected.values.length,benchmarkCase.outputMode==='full'?benchmarkCase.rows*2:8);
        assert.equal(adapter.supports(benchmarkCase),null);
        verifyWorkflowOutput(fixture,adapter.createRunner(fixture)(),adapter.id+'/'+benchmarkCase.id);
      }
      for(const benchmarkCase of single) {
        if(adapter.id!=='ndarx-stable') {
          assert.match(adapter.supports(benchmarkCase),/Float64/);
          continue;
        }
        const fixture=createWorkflowFixture(benchmarkCase);
        assert.equal(adapter.supports(benchmarkCase),null);
        verifyWorkflowOutput(fixture,adapter.createRunner(fixture)(),benchmarkCase.id);
      }
    }
  `], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
  assert.equal(result.error, undefined); assert.equal(result.status, 0, result.stderr);
});

test('conditioned cases preserve inputs, recover after rejection and export only requested values', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import {createWorkflowAdapters} from ${JSON.stringify(new URL('./workflow-adapters.mjs', import.meta.url).href)};
    import {CONDITIONED_WORKFLOW_CASES,selectWorkflowCases,createWorkflowFixture,verifyWorkflowOutput}
      from ${JSON.stringify(new URL('./workflow-cases.mjs', import.meta.url).href)};
    assert.equal(CONDITIONED_WORKFLOW_CASES.length,6);
    assert.ok(selectWorkflowCases({profile:'full'}).every(item => !item.conditioned));
    for (const adapter of await createWorkflowAdapters()) {
      const ops = adapter.projectionOps;
      const imports = [], exports = [];
      const instrumented = !ops ? adapter : { ...adapter, projectionOps: {
        ...ops,
        load(input,shape) { imports.push(input.byteLength); return ops.load(input,shape); },
        export(handle) { const values = ops.export(handle); exports.push(values.byteLength); return values; },
      }};
      for (const item of CONDITIONED_WORKFLOW_CASES.filter(c => c.scenario === 'inline')) {
        const f = createWorkflowFixture(item);
        const run = instrumented.createRunner(f);
        const original = f.inputs.samples.slice();
        f.inputs.samples.fill(1e16);
        assert.throws(run,/constant column/);
        f.inputs.samples.set(original);
        f.inputs.samples[0] = NaN;
        assert.throws(run,/NaN/);
        f.inputs.samples.set(original);
        for (let i = 0; i < 2; i++) {
          const output = run();
          verifyWorkflowOutput(f,output);
          if (ops) {
            assert.deepEqual(imports.splice(0),[original.byteLength,128]);
            assert.deepEqual(exports.splice(0),item.outputMode === 'full' ? [16000]
              : item.outputMode === 'summary' ? [16,16,16,16] : [64,16]);
          }
          output.fill(NaN);
        }
      }
    }
  `], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
});

test('retained adapter resolves only installed stable entry and colocated native bytes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ndarx-workflow-installed-'));
  const binaryName = nativeBinaryName(currentPlatformTarget());
  try {
    mkdirSync(join(root, 'dist'));
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'ndarx', version: '9.9.9',
      main: 'dist/index.js', exports: { '.': './dist/index.js' } }));
    writeFileSync(join(root, 'index.js'), 'module.exports = {};\n');
    writeFileSync(join(root, binaryName), 'fixture native bytes');
    writeFileSync(join(root, 'dist', 'index.js'), `
const path = require.resolve('../${binaryName}');
require.cache[path] = { filename: path, loaded: true, exports: {} };
module.exports = { tier: 'native', version: 'installed-only' };
`);
    writeFileSync(join(root, 'dist', 'experimental.js'), 'module.exports = {};\n');
    const [adapter] = await createWorkflowAdapters({ include: ['ndarx-stable'], packageRoot: root });
    assert.equal(adapter.provenance.package.version, '9.9.9');
    assert.equal(adapter.provenance.runtime.version, 'installed-only');
    assert.equal(adapter.provenance.resolvedEntry, join(root, 'dist', 'index.js'));
    assert.match(adapter.provenance.runtime.nativeArtifact.installedSourceSha256, /^[a-f0-9]{64}$/);
    const [timedAdapter] = await createWorkflowAdapters({ include: ['ndarx-stable'],
      packageRoot: root, verifyInstalledSource: false });
    assert.deepEqual(portablePeerProvenance(timedAdapter),
      peerWithoutInstalledSourceHashes(portablePeerProvenance(adapter)));
    assert.deepEqual(timedAdapter.provenance.runtime.nativeArtifact,
      { path: join(root, binaryName) });
    assert.notEqual(adapter.provenance.root, process.cwd());
    const receiptPath = join(root, 'benchmark-release-provenance.json');
    const digest = 'b'.repeat(64);
    writeFileSync(receiptPath, JSON.stringify({ schemaVersion: 1, packageRoot: root,
      packageIdentity: { name: 'ndarx', version: '9.9.9' }, manifestSha256: digest,
      archives: [{ name: 'ndarx', file: 'ndarx.tgz', sha256: digest },
        { name: 'ndarx-test-platform', file: 'platform.tgz', sha256: digest }],
    }));
    const receiptSha = createHash('sha256').update(readFileSync(receiptPath)).digest('hex');
    const workerCase = selectWorkflowCases({ caseIds: ['preprocess-worker-1k'], profile: 'full' })[0];
    await assert.rejects(runOwnedWorkflowWorker('ndarx-stable', workerCase,
      createPreprocessSamples(1_000), { retained: { packageRoot: root,
        releaseProvenance: receiptPath, expectedReleaseSha256: receiptSha },
      expectedPeer: { ...adapter.provenance, runtime: { tier: 'wasm' } },
    }), /owned workflow worker changed package or backend provenance/);
    await assert.rejects(runOwnedWorkflowWorker('ndarx-stable', workerCase,
      createPreprocessSamples(1_000), { retained: { packageRoot: root,
        releaseProvenance: receiptPath, expectedReleaseSha256: receiptSha },
      expectedPeer: portablePeerProvenance(adapter),
    }), /library\.fromFloat64Array is not a function/);
    await assert.rejects(createWorkflowAdapters({ include: ['ndarx-stable'],
      packageRoot: join(root, 'missing') }), /package root does not exist/);
    const local = await readLocalWorkflowContext({ localPackageRoot: root });
    await assert.rejects(runOwnedWorkflowWorker('ndarx-stable', workerCase,
      createPreprocessSamples(1_000), { local, expectedPeer: portablePeerProvenance(adapter) }),
    /library\.fromFloat64Array is not a function/);
    await assert.rejects(runOwnedWorkflowWorker('ndarx-stable', workerCase,
      createPreprocessSamples(1_000), { local: { ...local,
        expectedLocalSource: { ...local.expectedLocalSource, packageIdentity: { name: 'wrong' } } } }),
    /installed source changed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('worker process failures remain errors rather than becoming missing timing rows', () => {
  assert.throws(() => invokeWorkflowDiagnosticWorker({ mode: 'cold' }, {
    now: () => 0,
    spawn: () => ({ status: 1, stdout: '', stderr: 'missing benchmark peer' }),
  }), /worker failed.*missing benchmark peer/);
  assert.throws(() => invokeWorkflowDiagnosticWorker({ mode: 'cold' }, {
    now: () => 0,
    spawn: () => ({ status: 0, stdout: 'not-json', stderr: '' }),
  }), /one valid JSON result/);
});

test('workflow diagnostic rejects cross-process peer/backend provenance drift', async () => {
  const options = parseWorkflowDiagnosticArgs([
    '--output', 'report.json', '--case', 'sum-100k', '--rounds', '6', '--processes', '3',
  ]);
  const peer = (runtime) => ({
    id: 'ndarx-stable', package: { name: 'ndarx', version: '0.1.0-alpha.1' },
    root: '.', manifestSha256: 'manifest', resolvedEntry: 'index.js', resolvedEntrySha256: 'entry', runtime,
  });
  const typed = { id: 'typedarray', package: null, runtime: { implementation: 'plain-javascript-float64' } };
  const numpy = {
    id: 'numpy-ts', package: { name: 'numpy-ts', version: '1.7.0' }, root: 'benchmarks/node_modules/numpy-ts',
    manifestSha256: 'numpy-manifest', resolvedEntry: 'benchmarks/node_modules/numpy-ts/index.js',
    resolvedEntrySha256: 'numpy-entry', runtime: { backend: 'package-selected', version: '1.7.0' },
  };
  const invokeWorker = (request) => {
    const peers = {
      'ndarx-stable': peer(request.processIndex === 1 ? { tier: 'wasm' } : { tier: 'native' }),
      'numpy-ts': numpy,
      typedarray: typed,
    };
    if (request.mode === 'warm') {
      return {
        pid: request.processIndex + 1,
        processIndex: request.processIndex,
        unsupported: [],
        peers,
        finalMemory: {},
        records: request.implementations.map((implementation) => ({
          implementation,
          status: 'pass',
          calibratedIterations: 1,
          correctness: {},
          rounds: Array.from({ length: request.rounds }, (_, index) => ({
            round: index + 1, millisecondsPerCall: 1, elapsedMs: 1, iterations: 1, correctness: {}, memory: {},
          })),
        })),
      };
    }
    return {
      pid: request.processIndex + 10,
      processIndex: request.processIndex,
      implementation: request.implementation,
      status: 'pass',
      taskElapsedMs: 1,
      correctness: {},
      peer: peers[request.implementation],
    };
  };
  await assert.rejects(
    collectWorkflowDiagnostic(options, { invokeWorker }),
    /warm process 1 resolved ndarx-stable with different package or backend provenance/,
  );
});

test('owned-worker scenario keeps caller input, returns its message, and terminates every worker', async () => {
  const created = [];
  class FakeWorker extends EventEmitter {
    constructor(url) {
      super();
      this.url = url;
      this.terminated = false;
      created.push(this);
    }

    postMessage(message) {
      this.message = message;
      queueMicrotask(() => this.emit('message', { ok: true, result: Float64Array.of(1, 2) }));
    }

    terminate() {
      this.terminated = true;
      return Promise.resolve(0);
    }
  }
  const samples = Float64Array.of(3, 4);
  const result = await runOwnedWorkflowWorker('typedarray', { id: 'worker-case' }, samples, {
    WorkerClass: FakeWorker,
  });
  assert.deepEqual(result, Float64Array.of(1, 2));
  assert.equal(created.length, 1);
  assert.equal(created[0].message.samples, samples);
  assert.equal(created[0].terminated, true);

  class FailingWorker extends FakeWorker {
    postMessage() {
      queueMicrotask(() => this.emit('message', { ok: false, error: 'worker task failed' }));
    }
  }
  await assert.rejects(
    runOwnedWorkflowWorker('typedarray', { id: 'worker-case' }, samples, { WorkerClass: FailingWorker }),
    /worker task failed/,
  );
  assert.equal(created.at(-1).terminated, true);

  class TerminationFailingWorker extends FakeWorker {
    terminate() {
      this.terminated = true;
      return Promise.reject(new Error('could not terminate worker'));
    }
  }
  await assert.rejects(
    runOwnedWorkflowWorker('typedarray', { id: 'worker-case' }, samples, { WorkerClass: TerminationFailingWorker }),
    /termination failed.*could not terminate worker/,
  );

  class EarlyExitWorker extends FakeWorker {
    postMessage() {
      queueMicrotask(() => this.emit('exit', 0));
    }
  }
  await assert.rejects(
    runOwnedWorkflowWorker('typedarray', { id: 'worker-case' }, samples, { WorkerClass: EarlyExitWorker }),
    /exited before returning a result \(code 0\)/,
  );

  class SilentWorker extends FakeWorker {
    postMessage() {}
  }
  await assert.rejects(
    runOwnedWorkflowWorker('typedarray', { id: 'worker-case' }, samples, {
      WorkerClass: SilentWorker,
      timeoutMs: 20,
    }),
    /timed out after 20 ms/,
  );
  assert.equal(created.at(-1).terminated, true);

  class HangingTerminationWorker extends FakeWorker {
    terminate() {
      this.terminated = true;
      return new Promise(() => {});
    }
  }
  await assert.rejects(
    runOwnedWorkflowWorker('typedarray', { id: 'worker-case' }, samples, {
      WorkerClass: HangingTerminationWorker,
      timeoutMs: 20,
    }),
    /timed out after 20 ms/,
  );
  assert.equal(created.at(-1).terminated, true);
});

test('failed collection retains a failure marker and does not publish a partial output', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-workflow-diagnostic-'));
  const output = join(directory, 'report.json');
  let published = false;
  let failed = null;
  try {
    await assert.rejects(() => runWorkflowDiagnostic({
      ...parseWorkflowDiagnosticArgs(['--output', output, '--case', 'add-100k']),
    }, {
      createOutput: () => ({
        publish: () => { published = true; },
        fail: (error) => { failed = error; },
      }),
      invokeWorker: () => { throw new Error('unavailable benchmark dependency'); },
    }), /unavailable benchmark dependency/);
    assert.equal(published, false);
    assert.match(String(failed?.message), /unavailable benchmark dependency/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('report is permanently labelled as local diagnostic evidence', () => {
  const report = createWorkflowDiagnosticReport({
    processes: 3, warmups: 1, targetMs: 75,
  }, []);
  assert.equal(report.reportOnly, true);
  assert.equal(report.claimEligibility.eligible, false);
  assert.ok(report.claimEligibility.reasons.includes('not-alpha-observation'));
  assert.equal(report.environment.threadEnvironment.RAYON_NUM_THREADS, process.env.RAYON_NUM_THREADS ?? 'unset');
  assert.equal(report.environment.hostControl.load, 'not-observed');
  assert.ok(report.runner.files.some((file) => file.path === 'examples/preprocess-contract.mjs'
    && /^[a-f\d]{64}$/.test(file.sha256)));
  const attemptedOverride = createWorkflowDiagnosticReport({
    processes: 3, warmups: 1, targetMs: 75,
  }, [], { reportOnly: false, claimEligibility: { eligible: true }, status: 'accepted', cases: ['forged'] });
  assert.equal(attemptedOverride.reportOnly, true);
  assert.equal(attemptedOverride.claimEligibility.eligible, false);
  assert.equal(attemptedOverride.status, 'complete');
  assert.deepEqual(attemptedOverride.cases, []);
});
