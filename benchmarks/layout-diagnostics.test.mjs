import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { LAYOUT_CASES, DEFAULT_LAYOUT_CASE_IDS, stableLayoutUnsupportedReason } from './layout-cases.mjs';
import { main, parseLayoutDiagnosticArgs, layoutIterationCap, measureLayoutCase,
  selectedLayoutLayers, validateLayoutDiagnosticReport } from './layout-diagnostics.mjs';

const spec = LAYOUT_CASES.find((entry) => entry.id === 'add-1000-by-1000-contiguous');
function fixture(names = ['stable', 'experimental', 'raw']) {
  const calls = [], validation = [];
  return { calls, validation, unsupported: [], aliases: [], metadata: { outputPayloadBytes: spec.outputPayloadBytes },
    validateInputs() { validation.push('inputs'); },
    layers: names.map((name) => ({ name, run() { calls.push(name); return { name }; },
      validatePair(a, b) { assert.equal(a.name, name); assert.equal(b.name, name); assert.notEqual(a, b); validation.push(name); } })) };
}
function lifecycle() {
  const events = [];
  return { events, async drain() { events.push('drain'); }, snapshot() { return { fixture: true }; },
    async warmup(run) { events.push('warmup'); run(); }, async measure(run) { events.push('measure'); run(); return 2; } };
}

test('localized selection preserves explicit order and exposes the full bounded catalog without defaults hiding neighbors', () => {
  const defaults = parseLayoutDiagnosticArgs([]);
  assert.deepEqual(defaults.selectedCases.map((entry) => entry.id), DEFAULT_LAYOUT_CASE_IDS);
  assert.ok(defaults.selectedCases.length < LAYOUT_CASES.length);
  assert.equal(parseLayoutDiagnosticArgs(['--list']).selectedCases.length, 90);
  assert.equal(parseLayoutDiagnosticArgs(['--all']).selectedCases.length, 90);
  const cases = [LAYOUT_CASES[9], LAYOUT_CASES[0]];
  assert.deepEqual(parseLayoutDiagnosticArgs(cases.flatMap((entry) => ['--case', entry.id])).selectedCases, cases);
  const selected = parseLayoutDiagnosticArgs(['--operation', 'matmul', '--layout', 'reverse2']);
  assert.ok(selected.selectedCases.length > 0);
  assert.ok(selected.selectedCases.every((entry) => entry.operation === 'matmul' && entry.layout === 'reverse2'));
});

test('CLI bounds and contradictory controls fail before runtime work', () => {
  for (const args of [
    ['--case', 'missing'], ['--rounds', '5'], ['--rounds', '66'], ['--rounds', '6', '--rounds', '6'],
    ['--target-ms', '0'], ['--target-ms', '1001'], ['--target-ms', '1.5'], ['--iterations', '257'],
    ['--iterations', '2', '--target-ms', '5'], ['--budget-mib', '65'], ['--operation', 'bogus'],
    ['--layout', 'bogus'], ['--layer', 'bogus'], ['--layer', 'raw', '--layer', 'raw'], ['--all', '--case', spec.id],
    ['--case', spec.id, '--operation', 'matmul'], ['--help', '--all'], ['--list', '--output', 'test.json'],
    ['--output', '\0'], ['--output', '  '], ['--all', '--all'],
    ['--case', 'copy-1000000-contiguous', '--iterations', '256'],
    ...['constructor', '__proto__', 'toString', 'hasOwnProperty'].map((key) => [key, 'ignored']),
  ]) assert.throws(() => parseLayoutDiagnosticArgs(args), undefined, args.join(' '));
  assert.equal(layoutIterationCap(8, 1024 * 1024), 256);
  assert.equal(layoutIterationCap(8_000_000, 32 * 1024 * 1024), 4);
  assert.throws(() => layoutIterationCap(8_000_000, 1024), /one output/);
});

test('help/list are import-safe and require no runtime, exposed GC or output', async () => {
  const forbidden = () => { throw new Error('must not run'); };
  const result = await main(['--list', '--operation', 'matmul'], { openRuntime: forbidden, createOutput: forbidden, gc: undefined });
  assert.equal(result.length, 28);
  const child = spawnSync(process.execPath, [fileURLToPath(new URL('./layout-diagnostics.mjs', import.meta.url)), '--help'],
    { encoding: 'utf8', windowsHide: true, timeout: 5000 });
  assert.equal(child.status, 0, child.stderr); assert.match(child.stdout, /stride2/);
});

test('layer aliases resolve once without timing duplicate peers', () => {
  const f = fixture(['stable', 'raw']); f.aliases = [{ name: 'experimental', target: 'raw', reason: 'same method' }];
  assert.deepEqual(selectedLayoutLayers(f, ['experimental']).map((layer) => layer.name), ['raw']);
  assert.deepEqual(selectedLayoutLayers(f, ['experimental', 'raw']).map((layer) => layer.name), ['raw']);
});

test('each layer uses matched bounded counts and balanced raw rounds with untimed correctness', async () => {
  const f = fixture(), life = lifecycle(), options = parseLayoutDiagnosticArgs(['--case', spec.id, '--iterations', '3']);
  const held = [];
  const result = await measureLayoutCase(spec, f, options, life, (output) => held.push(output));
  assert.equal(result.samples.length, 18);
  assert.ok(result.samples.every((sample) => sample.iterations === 3 && sample.hz === 1500));
  assert.equal(result.outputPayloadBytesPerSample, 24000);
  assert.equal(result.calibrationLayer, null);
  for (const name of ['stable', 'experimental', 'raw']) {
    assert.equal(result.samples.filter((sample) => sample.layer === name && sample.position === 0).length, 2);
    assert.equal(f.calls.filter((call) => call === name).length, 23); // 4 validation + 1 warmup + 18 timed calls
  }
  assert.equal(life.events.filter((event) => event === 'measure').length, 18);
  assert.deepEqual(f.validation, ['stable', 'experimental', 'raw', 'inputs', 'stable', 'experimental', 'raw', 'inputs']);
});

test('calibration uses a single reference and invalid counts/times never become summaries', async () => {
  const options = parseLayoutDiagnosticArgs(['--case', spec.id]);
  let calibrations = 0;
  const measured = await measureLayoutCase(spec, fixture(), options, lifecycle(), () => {}, {
    calibrate: async (run, target, cap) => { calibrations += 1; assert.equal(target, 10); assert.equal(cap, 256); run(2); return 4; },
  });
  assert.equal(calibrations, 1); assert.equal(measured.calibrationLayer, 'raw');
  await assert.rejects(measureLayoutCase(spec, fixture(), options, lifecycle(), () => {}, { calibrate: async () => 257 }), /invalid iteration/);
  const invalidClock = { ...lifecycle(), measure: async () => Number.NaN };
  await assert.rejects(measureLayoutCase(spec, fixture(), { ...options, iterations: 1 }, invalidClock, () => {}), /positive and finite/);
});

test('unsupported requested cases are explicit and contain no fabricated timings', async () => {
  const stepped = LAYOUT_CASES.find((entry) => entry.id === 'matmul-64x64-by-64x64-reverse2');
  const f = fixture(['raw']); f.metadata.outputPayloadBytes = stepped.outputPayloadBytes; f.unsupported = [{ name: 'stable', reason: stableLayoutUnsupportedReason(stepped) }];
  const options = parseLayoutDiagnosticArgs(['--case', stepped.id, '--layer', 'stable']);
  const result = await measureLayoutCase(stepped, f, options, lifecycle(), () => {});
  assert.equal(result.status, 'unsupported'); assert.deepEqual(result.samples, []); assert.deepEqual(f.calls, []);
  const fabricated = fixture(['stable']); fabricated.metadata.outputPayloadBytes = stepped.outputPayloadBytes;
  await assert.rejects(measureLayoutCase(stepped, fabricated, options, lifecycle(), () => {}), /unsupported stable contract/);
  assert.deepEqual(fabricated.calls, []);
});

test('main revalidates sources before publication and rejects incomplete/raw-inconsistent diagnostic reports', async () => {
  let published, failed = 0, verified = 0;
  const dependencies = {
    gc: () => {}, openRuntime: async () => ({ captureSource: async () => ({ fixture: true }), verifySource: async () => { verified += 1; } }),
    createOutput: () => ({ publish: (report) => { assert.equal(verified, 1); published = report; }, fail: () => { failed += 1; } }),
    createFixture: () => fixture(), createLifecycle: lifecycle, captureEnvironment: async () => ({ fixture: true }),
  };
  const report = await main(['--case', spec.id, '--iterations', '1'], dependencies);
  assert.equal(report, published); assert.equal(failed, 0);
  assert.equal(validateLayoutDiagnosticReport(report), report);
  for (const edit of [
    (r) => { r.results[0].samples.pop(); }, (r) => { r.results[0].samples[0].hz += 1; },
    (r) => { r.results[0].summaries[0].medianHz += 1; }, (r) => { r.results[0].case.outputPayloadBytes = 1; },
    (r) => { r.results[0].correctnessPassed = false; }, (r) => { r.claimEligibility.eligible = true; },
    (r) => { r.policy.requestedLayers = ['raw']; }, (r) => { r.policy.targetMs = 10; },
    (r) => { r.results[0].calibrationLayer = 'raw'; }, (r) => { r.results[0].samples[0].targetReached = true; },
    (r) => { r.results[0].metadata.outputPayloadBytes = 1; },
    (r) => {
      r.results[0].case = LAYOUT_CASES.find((entry) => entry.id === 'matmul-64x64-by-64x64-stride2');
      r.results[0].metadata.outputPayloadBytes = r.results[0].case.outputPayloadBytes;
      r.policy.caseIds = [r.results[0].case.id];
    },
  ]) { const changed = structuredClone(report); edit(changed); assert.throws(() => validateLayoutDiagnosticReport(changed)); }
  await assert.rejects(main(['--case', spec.id, '--iterations', '1'], { ...dependencies,
    openRuntime: async () => ({ captureSource: async () => ({}), verifySource: async () => { throw new Error('source changed'); } }),
  }), /source changed/);
  assert.equal(failed, 1);
});

test('operation-specific aliases cannot relabel distinct calls or fabricate duplicate copy measurements', async () => {
  const aliasFixture = () => {
    const f = fixture(['raw']);
    f.aliases = [{ name: 'experimental', target: 'raw', reason: 'identical exported function and shared inputs' }];
    return f;
  };
  const report = await main(['--case', spec.id, '--layer', 'experimental', '--iterations', '1'], {
    gc: () => {}, openRuntime: async () => ({ captureSource: async () => ({}), verifySource: async () => {} }),
    createOutput: () => ({ publish() {}, fail() {} }), createFixture: aliasFixture,
    createLifecycle: lifecycle, captureEnvironment: async () => ({}),
  });
  assert.deepEqual(report.results[0].summaries.map((entry) => entry.layer), ['raw']);
  const changed = structuredClone(report);
  changed.results[0].aliases[0].reason = 'identical shared backend array.copy method';
  assert.throws(() => validateLayoutDiagnosticReport(changed), /invalid diagnostic layer alias/);
  const copy = LAYOUT_CASES.find((entry) => entry.id === 'copy-1000-contiguous');
  const f = fixture(), options = parseLayoutDiagnosticArgs(['--case', copy.id]);
  await assert.rejects(measureLayoutCase(copy, f, options, lifecycle(), () => {}), /experimental copy must alias/);
  assert.deepEqual(f.calls, []);
});
