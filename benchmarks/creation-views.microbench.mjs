#!/usr/bin/env node
/** Bounded native experimental creation/view diagnostics, never canonical evidence. */
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { createComparisonLifecycle, COMPARISON_NODE_GC_POLICY, COMPARISON_MAX_RSS_GROWTH_BYTES } from './comparison-lifecycle.mjs';
import { captureBenchmarkEnvironment } from './environment.mjs';
import { summarizeComparisonRounds } from './comparison-schema.mjs';
import { openLocalDiagnosticRuntime, createLocalDiagnosticOutput } from './local-diagnostic-runtime.mjs';

const FILE = fileURLToPath(import.meta.url);
const HERE = dirname(FILE);
export const CREATION_VIEW_PAYLOAD_BYTES = 32 * 1024 * 1024;
export const CREATION_VIEW_BATCH_CALLS = 4096;
const check = (condition, message) => { if (!condition) throw new Error(message); };
const same = (actual, expected, label) => check(isDeepStrictEqual(actual, expected), `${label} mismatch`);
const builders = new Map();
const cases = [];

function indices(shape, flat) {
  const result = new Array(shape.length);
  for (let axis = shape.length - 1; axis >= 0; axis -= 1) { result[axis] = flat % shape[axis]; flat = Math.floor(flat / shape[axis]); }
  return result;
}
function validateArray(value, shape, expected, dtype = 'float64') {
  check(value && typeof value.item === 'function', 'case must return an array');
  same([...value.shape], shape, 'result shape');
  check(value.dtype === dtype && value.size === shape.reduce((a, b) => a * b, 1), 'result dtype/size mismatch');
  for (const index of new Set([0, Math.floor(value.size / 2), value.size - 1])) {
    const actual = value.item(indices(shape, index));
    const wanted = expected(index);
    check(Number.isFinite(actual) && Math.abs(actual - wanted) <= Math.max(1e-12, Math.abs(wanted) * 1e-10), 'result value mismatch');
  }
}
function register(id, kind, maximumIterations, outputBytesPerCall, prepare) {
  const descriptor = Object.freeze({ id, kind, maximumIterations, outputBytesPerCall });
  cases.push(descriptor); builders.set(id, prepare);
}
function creation(id, maximumIterations, size, prepare, expected, shape = [size]) {
  register(id, 'allocate', maximumIterations, size * 8, (api) => ({
    run: prepare(api), validate: (value) => validateArray(value, shape, expected),
  }));
}
for (const operation of ['zeros', 'arange', 'linspace']) for (const [size, label, reps] of [[10, '10', 20000], [1000, '1K', 4000], [1000000, '1M', 40]]) {
  const id = operation === 'zeros' ? `zeros [${label}]` : `${operation} ${label}`;
  creation(id, reps, size, (api) => operation === 'zeros' ? () => api.zeros([size])
    : operation === 'arange' ? () => api.arange(size) : () => api.linspace(0, 1, size),
  (index) => operation === 'zeros' ? 0 : operation === 'arange' ? index : index / (size - 1));
}
for (const [size, label, reps] of [[10, '10', 20000], [1000, '1K', 2000], [100000, '100K', 60]]) {
  creation(`array from JS ${label}`, reps, size, (api) => {
    const data = Array.from({ length: size }, (_, index) => index);
    return () => api.array(data, [size]);
  }, (index) => index);
}
creation('ffi zeros([1])', 100000, 1, (api) => () => api.zeros([1]), () => 0);
creation('ffi zeros([])', 100000, 1, (api) => () => api.zeros([]), () => 0, []);
creation('ffi arange(1)', 100000, 1, (api) => () => api.arange(1), () => 0);
creation('ffi full([],42)', 100000, 1, (api) => () => api.full([], 42), () => 42, []);
for (const [name, read, expected] of [
  ['shape getter', (value) => value.shape, [10]], ['dtype getter', (value) => value.dtype, 'float64'],
  ['size getter', (value) => value.size, 10], ['item([0])', (value) => value.item([0]), 0],
]) register(`ffi ${name}`, 'metadata', 500000, 0, (api) => {
  const input = api.arange(10);
  return { run: () => read(input), validate: (value) => same(value, expected, 'metadata result') };
});

function viewOrCopy(id, kind, reps, shape, prepare, transform, expected, dtype = 'float64', outputBytes = 0) {
  register(id, kind, reps, outputBytes, (api) => {
    const input = prepare(api);
    const inputShape = [...input.shape];
    const inputValues = [0, Math.floor(input.size / 2), input.size - 1].map((flat) => [indices(inputShape, flat), input.item(indices(inputShape, flat))]);
    return { run: () => transform(input), validate(value) {
      validateArray(value, shape, expected, dtype);
      same([...input.shape], inputShape, 'input shape after operation');
      for (const [index, expected] of inputValues) same(input.item(index), expected, 'input value after operation');
      check(typeof value.sharesMemory === 'function' && value.sharesMemory(input) === (kind === 'view'), 'view/copy ownership mismatch');
    } };
  });
}
const transposed = (index) => (index % 100) * 100 + Math.floor(index / 100);
viewOrCopy('view T on 100x100', 'view', 500000, [100, 100], (api) => api.arange(10000).reshape([100, 100]), (input) => input.T, transposed);
viewOrCopy('view reshape 10K->100x100', 'view', 300000, [100, 100], (api) => api.arange(10000), (input) => input.reshape([100, 100]), (index) => index);
viewOrCopy('view reshape 10K->10x10x100', 'view', 300000, [10, 10, 100], (api) => api.arange(10000), (input) => input.reshape([10, 10, 100]), (index) => index);
viewOrCopy('view sliceAxis 100K[::2]', 'view', 300000, [50000], (api) => api.arange(100000), (input) => input.sliceAxis(0, null, null, 2), (index) => index * 2);
viewOrCopy('view sliceAxis 100K[1000:2000]', 'view', 300000, [1000], (api) => api.arange(100000), (input) => input.sliceAxis(0, 1000, 2000), (index) => index + 1000);
viewOrCopy('copy copy() 1K', 'allocate', 2000, [1000], (api) => api.arange(1000), (input) => input.copy(), (index) => index, 'float64', 8000);
viewOrCopy('copy copy() 1M', 'allocate', 40, [1000000], (api) => api.arange(1000000), (input) => input.copy(), (index) => index, 'float64', 8000000);
viewOrCopy('copy flatten() 100x100 T', 'allocate', 2000, [10000], (api) => api.arange(10000).reshape([100, 100]).T, (input) => input.flatten(), transposed, 'float64', 80000);
viewOrCopy('copy astype int32 10K', 'allocate', 2000, [10000], (api) => api.arange(10000), (input) => input.astype('int32'), (index) => index, 'int32', 40000);
export const CREATION_VIEW_CASES = Object.freeze(cases);

const HELP = `Usage: node --expose-gc benchmarks/creation-views.microbench.mjs [options]
  --list                 List case labels without loading ndarx or writing files
  --case <label>         Select an exact original case label; repeatable
  --rounds <n>           Fixed rounds, 1..20 (default: 1)
  --iterations <n>       Calls per round; may not exceed any selected case's original cap
  --package-root <path>  Load an existing built package (default: this checkout)
  --output <path>        Fresh JSON path (default: unique benchmarks/reports/local file)
  --help                Show this message without runtime loading
Native experimental diagnostics only. Calls are split into bounded batches with GC/event-loop
settlement outside timing. Selecting one case allocates only that case's fixtures.
`;
export function parseCreationViewArgs(args) {
  const options = { caseIds: [], rounds: 1 };
  const seen = new Set();
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index] === '-h' ? '--help' : args[index];
    if (flag !== '--case') { check(!seen.has(flag), `duplicate option: ${flag}`); seen.add(flag); }
    if (flag === '--help' || flag === '--list') { options[flag.slice(2)] = true; continue; }
    const keys = { '--case': 'caseIds', '--rounds': 'rounds', '--iterations': 'iterations', '--package-root': 'packageRoot', '--output': 'output' };
    check(Object.hasOwn(keys, flag), `unknown option: ${flag}`);
    const key = keys[flag];
    const value = args[++index];
    check(typeof value === 'string' && value.trim() && !value.startsWith('--') && !value.includes('\0'), `${flag} requires a nonempty value`);
    if (key === 'caseIds') { check(!options.caseIds.includes(value), 'duplicate case selection'); options.caseIds.push(value); }
    else if (key === 'rounds' || key === 'iterations') {
      check(/^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)), `${flag} must be a positive safe decimal integer`);
      options[key] = Number(value);
    } else options[key] = resolve(value);
  }
  if (options.help) check(args.length === 1, '--help must be used alone');
  if (options.list) check([...seen].every((flag) => flag === '--list') && options.caseIds.length === 0, '--list must be used alone');
  check(options.rounds <= 20, '--rounds must be between 1 and 20');
  const selected = options.caseIds.length ? CREATION_VIEW_CASES.filter((entry) => options.caseIds.includes(entry.id)) : CREATION_VIEW_CASES;
  check(selected.length === (options.caseIds.length || CREATION_VIEW_CASES.length), 'unknown case label');
  if (options.iterations !== undefined) check(selected.every((entry) => options.iterations <= entry.maximumIterations), '--iterations exceeds a selected case original cap');
  return { ...options, cases: selected };
}

export function createCreationViewCase(api, descriptor) {
  check(CREATION_VIEW_CASES.includes(descriptor), 'case must come from the creation/view catalog');
  return builders.get(descriptor.id)(api);
}

/** Fixed work counts; only API calls and observable sink assignments are timed. */
export async function measureCreationViewCase(api, descriptor, options, lifecycle, retain) {
  const iterations = options.iterations ?? descriptor.maximumIterations;
  check(Number.isSafeInteger(iterations) && iterations > 0 && iterations <= descriptor.maximumIterations,
    'iterations must stay within the selected original case cap');
  check(Number.isSafeInteger(options.rounds) && options.rounds >= 1 && options.rounds <= 20, 'rounds must be between 1 and 20');
  const prepared = createCreationViewCase(api, descriptor);
  const cap = Math.min(CREATION_VIEW_BATCH_CALLS, descriptor.outputBytesPerCall === 0 ? CREATION_VIEW_BATCH_CALLS
    : Math.floor(CREATION_VIEW_PAYLOAD_BYTES / descriptor.outputBytesPerCall));
  check(cap >= 1, 'one output must fit the diagnostic payload budget');
  let first = prepared.run();
  let second = prepared.run();
  prepared.validate(first); prepared.validate(second);
  if (descriptor.kind === 'allocate') check(typeof first.sharesMemory === 'function' && !first.sharesMemory(second),
    'independently live allocating results must not alias');
  first = null; second = null;
  lifecycle.snapshot();
  await lifecycle.drain();
  const run = (count) => { for (let index = 0; index < count; index += 1) retain(prepared.run()); };
  const warmup = Math.min(10, Math.max(2, Math.floor(iterations / 20)), cap);
  await lifecycle.warmup(() => run(warmup));
  const rounds = [];
  for (let round = 0; round < options.rounds; round += 1) {
    const batches = [];
    for (let remaining = iterations; remaining > 0;) {
      const calls = Math.min(cap, remaining);
      const elapsedMs = await lifecycle.measure(() => run(calls));
      check(Number.isFinite(elapsedMs) && elapsedMs > 0, 'batch timing must be positive and finite');
      batches.push({ calls, elapsedMs }); remaining -= calls;
    }
    const elapsedMs = batches.reduce((sum, batch) => sum + batch.elapsedMs, 0);
    const meanMs = elapsedMs / iterations;
    const opsPerSec = iterations * 1000 / elapsedMs;
    check(Number.isFinite(elapsedMs) && Number.isFinite(meanMs) && Number.isFinite(opsPerSec), 'aggregate timing must remain finite');
    rounds.push({ round: round + 1, iterations, elapsedMs, meanMs, opsPerSec, batches });
  }
  await lifecycle.drain();
  prepared.validate(prepared.run());
  lifecycle.snapshot();
  await lifecycle.drain();
  return { ...descriptor, iterationsPerRound: iterations, batchCallCap: cap, warmupCalls: warmup, correctness: 'pass', rounds,
    summary: summarizeComparisonRounds(rounds.map((round) => round.opsPerSec)) };
}

export async function runCreationViewCases(api, options, { gc = globalThis.gc, turn, rss, now } = {}) {
  const clearSink = () => { globalThis.__ndarxCreationViewDiagnosticSink = null; };
  const lifecycle = createComparisonLifecycle({ clearSink, gc,
    ...(turn ? { turn } : {}), ...(rss ? { rss } : {}), ...(now ? { now } : {}) });
  const rows = [];
  try {
    for (const descriptor of options.cases) {
      await lifecycle.drain();
      rows.push(await measureCreationViewCase(api, descriptor, options, lifecycle,
        (value) => { globalThis.__ndarxCreationViewDiagnosticSink = value; }));
    }
    await lifecycle.drain();
    return { rows, memory: lifecycle.snapshot(), resultRetention: 'latest-result-sink; cleared before every drained batch' };
  } finally { clearSink(); }
}

export const CREATION_VIEW_POLICY = Object.freeze({ measurementContract: 'native-experimental-creation-views-bounded-v1',
  threadPolicy: 'fixed:1', nodeGcPolicy: COMPARISON_NODE_GC_POLICY, maximumRssGrowthBytes: COMPARISON_MAX_RSS_GROWTH_BYTES,
  allocationPayloadBudgetBytes: CREATION_VIEW_PAYLOAD_BYTES, maximumBatchCalls: CREATION_VIEW_BATCH_CALLS,
  timing: 'fixed calls per round, summed bounded-batch intervals; setup, validation and finalizer drains excluded',
  caveat: 'Payload excludes fixture storage, wrappers and allocator overhead; RSS checkpoints are not peaks and GC turns do not prove finalizer completion.' });

export async function main(args = process.argv.slice(2), {
  openRuntime = openLocalDiagnosticRuntime, createOutput = createLocalDiagnosticOutput,
  captureEnvironment = captureBenchmarkEnvironment, execute = runCreationViewCases, log = console.log,
  gc = globalThis.gc, turn, rss, now,
} = {}) {
  const options = parseCreationViewArgs(args);
  if (options.help) { log(HELP); return; }
  if (options.list) { log(JSON.stringify(CREATION_VIEW_CASES, null, 2)); return; }
  check(typeof gc === 'function', 'exposed GC is required; use node --expose-gc');
  const output = options.output ?? join(HERE, 'reports', 'local', `creation-views-${Date.now()}-${randomUUID()}.json`);
  const publication = createOutput(output, 'ndarx-native-experimental-creation-views');
  try {
    const runtime = await openRuntime({ packageRoot: options.packageRoot,
      runnerPaths: [FILE, join(HERE, 'comparison-lifecycle.mjs'), join(HERE, 'comparison-schema.mjs'),
        join(HERE, 'local-diagnostic-runtime.mjs'), join(HERE, 'environment.mjs')] });
    const source = await runtime.captureSource();
    const policy = { ...CREATION_VIEW_POLICY, rounds: options.rounds, selectedCases: options.cases.map((entry) => entry.id),
      iterations: options.iterations ?? 'original-per-case-cap' };
    const environment = await captureEnvironment({ tier: 'native', suite: 'ndarx-native-experimental-creation-views', policy });
    const result = await execute(runtime.experimental, options, { gc, turn, rss, now });
    await runtime.verifySource(source);
    const report = { schemaVersion: 1, suite: 'ndarx-native-experimental-creation-views', generatedAt: new Date().toISOString(),
      claimEligibility: { eligible: false, reasons: ['creation-view-diagnostic', 'experimental-surface', 'not-protected-evidence'] },
      policy, environment, source, ...result };
    publication.publish(report);
    log(`Diagnostic saved: ${output}`);
    return report;
  } catch (error) {
    try { publication.fail(error); }
    catch (cleanupError) { error.cleanupError = cleanupError; error.message += `; failed diagnostic cleanup: ${cleanupError.message}`; }
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === FILE) {
  main().catch((error) => { console.error(error.message); process.exitCode = 2; });
}
