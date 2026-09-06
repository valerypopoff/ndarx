import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  CREATION_VIEW_CASES, CREATION_VIEW_PAYLOAD_BYTES, CREATION_VIEW_BATCH_CALLS,
  createCreationViewCase, parseCreationViewArgs, runCreationViewCases, main,
} from './creation-views.microbench.mjs';
import { COMPARISON_MAX_RSS_GROWTH_BYTES, COMPARISON_NODE_GC_POLICY } from './comparison-lifecycle.mjs';

// Virtual arrays test work counts and correctness checks without running native benchmarks.
class VirtualArray {
  constructor(shape, value, dtype = 'float64', owner = {}) {
    this.shape = shape; this.value = value; this.dtype = dtype; this.owner = owner;
    this.size = shape.reduce((a, b) => a * b, 1);
  }
  item(indices) {
    assert.equal(indices.length, this.shape.length);
    return this.value(indices.reduce((flat, index, axis) => flat * this.shape[axis] + index, 0));
  }
  reshape(shape) { return new VirtualArray(shape, this.value, this.dtype, this.owner); }
  get T() {
    assert.equal(this.shape.length, 2);
    const [rows, columns] = this.shape;
    return new VirtualArray([columns, rows], (index) => this.value((index % rows) * columns + Math.floor(index / rows)), this.dtype, this.owner);
  }
  sliceAxis(axis, start = null, stop = null, step = 1) {
    assert.equal(axis, 0); assert.equal(this.shape.length, 1);
    start ??= 0; stop ??= this.size;
    return new VirtualArray([Math.ceil((stop - start) / step)], (index) => this.value(start + index * step), this.dtype, this.owner);
  }
  copy() { return new VirtualArray(this.shape, this.value, this.dtype); }
  flatten() { return new VirtualArray([this.size], this.value, this.dtype); }
  astype(dtype) { return new VirtualArray(this.shape, this.value, dtype); }
  sharesMemory(other) { return this.owner === other.owner; }
}
function virtualApi(onCall = () => {}) {
  return Object.fromEntries(Object.entries({
    zeros: (shape) => new VirtualArray(shape, () => 0),
    arange: (size) => new VirtualArray([size], (index) => index),
    linspace: (start, end, size) => new VirtualArray([size], (index) => start + (end - start) * index / (size - 1)),
    array: (data, shape) => new VirtualArray(shape, (index) => data[index]),
    full: (shape, value) => new VirtualArray(shape, () => value),
  }).map(([name, create]) => [name, (...args) => { onCall(name, args); return create(...args); }]));
}
const optionsFor = (id, iterations = 1, rounds = 1) => parseCreationViewArgs(['--case', id, '--iterations', String(iterations), '--rounds', String(rounds)]);
function hooks(overrides = {}) {
  let tick = 0;
  return { gc() {}, async turn() {}, rss: () => 100, now: () => ++tick, ...overrides };
}
function temporary(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ndarx-creation-views-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return join(root, 'report.json');
}
function mainDependencies(overrides = {}) {
  const source = { inventoryKind: 'synthetic-unit-test' };
  return {
    gc() {}, log() {},
    openRuntime: async () => ({ experimental: virtualApi(), captureSource: async () => source, verifySource: async (actual) => assert.equal(actual, source) }),
    captureEnvironment: async ({ policy }) => ({ tier: 'native', policy }),
    execute: async () => ({ rows: [], memory: {} }),
    ...overrides,
  };
}

test('catalog preserves all 29 original labels and per-case caps', () => {
  assert.deepEqual(CREATION_VIEW_CASES.map((entry) => [entry.id, entry.maximumIterations]), [
    ['zeros [10]', 20000], ['zeros [1K]', 4000], ['zeros [1M]', 40],
    ['arange 10', 20000], ['arange 1K', 4000], ['arange 1M', 40],
    ['linspace 10', 20000], ['linspace 1K', 4000], ['linspace 1M', 40],
    ['array from JS 10', 20000], ['array from JS 1K', 2000], ['array from JS 100K', 60],
    ['ffi zeros([1])', 100000], ['ffi zeros([])', 100000], ['ffi arange(1)', 100000], ['ffi full([],42)', 100000],
    ['ffi shape getter', 500000], ['ffi dtype getter', 500000], ['ffi size getter', 500000], ['ffi item([0])', 500000],
    ['view T on 100x100', 500000], ['view reshape 10K->100x100', 300000], ['view reshape 10K->10x10x100', 300000],
    ['view sliceAxis 100K[::2]', 300000], ['view sliceAxis 100K[1000:2000]', 300000],
    ['copy copy() 1K', 2000], ['copy copy() 1M', 40], ['copy flatten() 100x100 T', 2000], ['copy astype int32 10K', 2000],
  ]);
  assert.ok(Object.isFrozen(CREATION_VIEW_CASES));
  assert.ok(CREATION_VIEW_CASES.every(Object.isFrozen));
  assert.equal(parseCreationViewArgs([]).rounds, 1);
  assert.equal(parseCreationViewArgs([]).cases, CREATION_VIEW_CASES);
});

test('selection is exact, canonical-order and bounded by every selected case', () => {
  const options = parseCreationViewArgs(['--case', 'copy copy() 1M', '--case', 'zeros [10]', '--rounds', '20', '--iterations', '40', '--package-root', '.', '--output', 'result.json']);
  assert.deepEqual(options.cases.map((entry) => entry.id), ['zeros [10]', 'copy copy() 1M']);
  assert.equal(options.rounds, 20); assert.equal(options.iterations, 40);
  assert.ok(isAbsolute(options.packageRoot)); assert.ok(isAbsolute(options.output));
  for (const args of [
    ['--bad'], ['constructor', '1'], ['__proto__', '1'], ['toString', '1'],
    ['--case'], ['--case', 'unknown'], ['--case', 'zeros [10]', '--case', 'zeros [10]'],
    ['--rounds', '1', '--rounds', '2'], ['--output', 'a.json', '--output', 'b.json'],
    ['--rounds', '0'], ['--rounds', '21'], ['--rounds', '1.0'], ['--iterations', '01'],
    ['--iterations', '9007199254740992'], ['--iterations', '41'], ['--case', 'zeros [1M]', '--iterations', '41'],
    ['--output', ''], ['--package-root', 'nul\0path'], ['--iterations', '--list'],
    ['--help', '--list'], ['--help', '--case', 'zeros [10]'], ['--list', '--rounds', '1'], ['--list', '--case', 'zeros [10]'],
  ]) assert.throws(() => parseCreationViewArgs(args), undefined, JSON.stringify(args));
});

test('help and listing neither open a runtime nor create output and do not need GC', async () => {
  for (const flag of ['--help', '-h', '--list']) {
    const lines = [];
    const forbidden = () => { throw new Error('unexpected side effect'); };
    await main([flag], { gc: undefined, log: (line) => lines.push(line), openRuntime: forbidden,
      createOutput: forbidden, captureEnvironment: forbidden, execute: forbidden });
    assert.equal(lines.length, 1);
    if (flag === '--list') assert.deepEqual(JSON.parse(lines[0]), CREATION_VIEW_CASES);
    else assert.match(lines[0], /--iterations/);
  }
  const cli = spawnSync(process.execPath, ['benchmarks/creation-views.microbench.mjs', '--list'], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout), CREATION_VIEW_CASES);
});

test('all lazy catalog builders check the unchanged numeric and ownership contracts', () => {
  const api = virtualApi();
  for (const descriptor of CREATION_VIEW_CASES) {
    const prepared = createCreationViewCase(api, descriptor);
    prepared.validate(prepared.run());
  }
  assert.throws(() => createCreationViewCase(api, { ...CREATION_VIEW_CASES[0] }), /catalog/);
});

test('single-case selection prepares no unrelated fixture and checks shape, dtype and values', async () => {
  const called = [];
  await runCreationViewCases(virtualApi((name, args) => called.push([name, args])), optionsFor('zeros [10]'), hooks());
  assert.equal(called.length, 6); // Two preflight, two warmup, one measured and one postflight.
  assert.ok(called.every(([name, args]) => name === 'zeros' && args[0][0] === 10));
  for (const broken of [
    () => new VirtualArray([11], () => 0),
    () => new VirtualArray([10], () => 0, 'int32'),
    () => new VirtualArray([10], () => NaN),
    () => new VirtualArray([10], () => 1),
  ]) await assert.rejects(runCreationViewCases({ zeros: broken }, optionsFor('zeros [10]'), hooks()), /mismatch/);
});

test('preflight rejects allocating aliases and view/copy ownership mistakes before timing', async () => {
  const shared = new VirtualArray([10], () => 0);
  let clockCalls = 0;
  await assert.rejects(runCreationViewCases({ zeros: () => shared }, optionsFor('zeros [10]'), hooks({ now: () => ++clockCalls })), /must not alias/);
  assert.equal(clockCalls, 0);
  const brokenApi = virtualApi();
  const original = brokenApi.arange;
  brokenApi.arange = (...args) => { const array = original(...args); array.copy = () => array; return array; };
  await assert.rejects(runCreationViewCases(brokenApi, optionsFor('copy copy() 1K'), hooks()), /ownership mismatch/);
  const viewApi = virtualApi();
  const originalView = viewApi.arange;
  viewApi.arange = (...args) => { const array = originalView(...args); array.reshape = (shape) => new VirtualArray(shape, array.value); return array; };
  await assert.rejects(runCreationViewCases(viewApi, optionsFor('view reshape 10K->100x100'), hooks()), /ownership mismatch/);
});

test('payload-bounded batches retain only the latest result and exclude all drains from timed regions', async () => {
  let measured = false, tick = 0, calls = 0, gcCalls = 0, turns = 0;
  const timedCalls = [];
  const result = await runCreationViewCases(virtualApi(() => { calls += 1; if (measured) timedCalls.push(calls); }), optionsFor('zeros [1M]', 9, 2), {
    gc() { assert.equal(measured, false); assert.equal(globalThis.__ndarxCreationViewDiagnosticSink, null); gcCalls += 1; },
    async turn() { assert.equal(measured, false); turns += 1; },
    rss() { assert.equal(measured, false); return 100; },
    now() {
      if (measured) assert.ok(globalThis.__ndarxCreationViewDiagnosticSink instanceof VirtualArray);
      measured = !measured; return ++tick;
    },
  });
  assert.equal(CREATION_VIEW_PAYLOAD_BYTES, 32 * 1024 * 1024);
  assert.equal(calls, 23); assert.equal(timedCalls.length, 18);
  assert.equal(gcCalls, turns); assert.equal(gcCalls % 4, 0);
  const row = result.rows[0];
  assert.equal(row.batchCallCap, 4); assert.equal(row.warmupCalls, 2);
  assert.deepEqual(row.rounds.map((round) => round.batches), Array.from({ length: 2 }, () => [4, 4, 1].map((calls) => ({ calls, elapsedMs: 1 }))));
  assert.ok(row.rounds.every((round) => round.iterations === 9 && round.elapsedMs === 3 && round.opsPerSec === 3000 && round.meanMs === 1 / 3));
  assert.deepEqual(row.summary, { medianHz: 3000, medianNs: 1e9 / 3000, madPercent: 0 });
  assert.deepEqual(result.memory, { initialRssBytes: 100, maximumObservedRssBytes: 100, maximumObservedRssGrowthBytes: 0 });
  assert.equal(globalThis.__ndarxCreationViewDiagnosticSink, null);
});

test('metadata batches also have a fixed call cap despite having no numeric output payload', async () => {
  const calls = [];
  const result = await runCreationViewCases(virtualApi((name, args) => calls.push([name, args])), optionsFor('ffi shape getter', 4097), hooks());
  assert.deepEqual(calls, [['arange', [10]]]);
  assert.equal(CREATION_VIEW_BATCH_CALLS, 4096);
  assert.deepEqual(result.rows[0].rounds[0].batches.map((batch) => batch.calls), [4096, 1]);
});

test('invalid direct work counts reject before fixture construction', async () => {
  const api = virtualApi(() => assert.fail('invalid options constructed a fixture'));
  for (const changes of [{ iterations: 0 }, { iterations: 41 }, { rounds: 0 }, { rounds: 21 }, { rounds: 1.5 }]) {
    await assert.rejects(runCreationViewCases(api, { ...optionsFor('zeros [1M]'), ...changes }, hooks()), /iterations|rounds/);
  }
});

test('RSS and clock failures stop later cases and always release the observable result sink', async () => {
  let observations = 0;
  await assert.rejects(runCreationViewCases(virtualApi(), optionsFor('zeros [10]'), hooks({
    rss: () => ++observations < 5 ? 100 : 101 + COMPARISON_MAX_RSS_GROWTH_BYTES,
  })), /RSS growth/);
  for (const values of [[1, NaN], [2, 1]]) {
    await assert.rejects(runCreationViewCases(virtualApi(), optionsFor('zeros [10]'), hooks({ now: () => values.shift() })), /timing/);
    assert.equal(globalThis.__ndarxCreationViewDiagnosticSink, null);
  }
  const api = virtualApi((name) => { if (name !== 'zeros') assert.fail('later case ran'); });
  let count = 0;
  const zeros = api.zeros;
  api.zeros = (...args) => { if (++count === 6) throw new Error('postflight failure'); return zeros(...args); };
  await assert.rejects(runCreationViewCases(api, parseCreationViewArgs(['--case', 'zeros [10]', '--case', 'arange 10', '--iterations', '1']), hooks()), /postflight failure/);
  assert.equal(globalThis.__ndarxCreationViewDiagnosticSink, null);
});

test('main binds native experimental source and environment before work and verifies before publication', async () => {
  const events = [], source = {}, experimental = {};
  let saved;
  const report = await main(['--case', 'zeros [10]', '--iterations', '1', '--package-root', '.'], mainDependencies({
    createOutput(path, suite) { events.push('output'); assert.ok(isAbsolute(path)); assert.equal(suite, 'ndarx-native-experimental-creation-views'); return { publish(value) { events.push('publish'); saved = value; }, fail() { assert.fail('unexpected failure'); } }; },
    async openRuntime(options) {
      events.push('load'); assert.ok(isAbsolute(options.packageRoot)); assert.ok(options.runnerPaths.length >= 4 && options.runnerPaths.every(isAbsolute));
      return { experimental, async captureSource() { events.push('source'); return source; }, async verifySource(value) { events.push('verify'); assert.equal(value, source); } };
    },
    async captureEnvironment({ tier, policy }) { events.push('environment'); assert.equal(tier, 'native'); assert.equal(policy.threadPolicy, 'fixed:1'); return { policy }; },
    async execute(api, options) { events.push('execute'); assert.equal(api, experimental); assert.deepEqual(options.cases.map((entry) => entry.id), ['zeros [10]']); return { rows: [] }; },
  }));
  assert.deepEqual(events, ['output', 'load', 'source', 'environment', 'execute', 'verify', 'publish']);
  assert.equal(saved, report); assert.equal(report.source, source);
  assert.equal(report.claimEligibility.eligible, false);
  assert.ok(report.claimEligibility.reasons.includes('not-protected-evidence'));
  assert.equal(report.policy.nodeGcPolicy, COMPARISON_NODE_GC_POLICY);
  assert.deepEqual(report.policy.selectedCases, ['zeros [10]']);
});

test('success publishes one fresh diagnostic JSON and removes its in-progress marker', async (t) => {
  const output = temporary(t);
  const report = await main(['--case', 'zeros [10]', '--iterations', '1', '--output', output], mainDependencies());
  assert.deepEqual(JSON.parse(readFileSync(output, 'utf8')), report);
  assert.equal(existsSync(`${output}.lock`), false);
  assert.equal(existsSync(`${output}.in-progress.json`), false);
});

test('producer and final source failures never publish success and preserve failed diagnostics', async (t) => {
  for (const phase of ['load', 'execute', 'verify']) {
    const output = temporary(t);
    const deps = mainDependencies();
    if (phase === 'load') deps.openRuntime = async () => { throw new Error('load failed'); };
    if (phase === 'execute') deps.execute = async () => { throw new Error('execute failed'); };
    if (phase === 'verify') deps.openRuntime = async () => ({ experimental: {}, captureSource: async () => ({}), verifySource: async () => { throw new Error('verify failed'); } });
    await assert.rejects(main(['--case', 'zeros [10]', '--output', output], deps), new RegExp(`${phase} failed`));
    assert.equal(existsSync(output), false); assert.equal(existsSync(`${output}.lock`), false);
    const marker = JSON.parse(readFileSync(`${output}.in-progress.json`, 'utf8'));
    assert.equal(marker.state, 'failed'); assert.match(marker.error, new RegExp(`${phase} failed`));
    assert.equal(marker.claimEligibility.eligible, false);
  }
});

test('existing outputs and missing GC fail before loading without overwriting user data', async (t) => {
  const output = temporary(t);
  writeFileSync(output, 'existing bytes');
  await assert.rejects(main(['--output', output], mainDependencies({ openRuntime: () => assert.fail('loaded despite existing output') })), /fresh path/);
  assert.equal(readFileSync(output, 'utf8'), 'existing bytes');
  await assert.rejects(main([], { gc: undefined, createOutput: () => assert.fail('created output without GC') }), /exposed GC/);
});

test('cleanup failures preserve the primary diagnostic failure and expose the cleanup error', async () => {
  const primary = new Error('primary failure'), cleanup = new Error('cleanup ownership lost');
  await assert.rejects(main([], mainDependencies({
    openRuntime: async () => { throw primary; },
    createOutput: () => ({ fail() { throw cleanup; }, publish() { assert.fail('published failure'); } }),
  })), (error) => error === primary && error.cleanupError === cleanup && /primary failure.*cleanup ownership lost/.test(error.message));
});
