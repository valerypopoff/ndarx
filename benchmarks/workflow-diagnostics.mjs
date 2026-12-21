/**
 * Report-only, fresh-process peer and application-workflow diagnostics.
 *
 * This intentionally cannot generate protected scorecard evidence or alpha
 * observations. It measures pinned local dependencies, preserves every raw
 * timing, and records unsupported/failed rows distinctly from a slow peer.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cpus, release, totalmem, type as osType } from 'node:os';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { isDeepStrictEqual } from 'node:util';
import { Worker } from 'node:worker_threads';

import {
  COMPARISON_MAX_RSS_GROWTH_BYTES,
  COMPARISON_NODE_GC_POLICY,
  COMPARISON_RSS_OBSERVATION_POLICY,
  createComparisonLifecycle,
} from './comparison-lifecycle.mjs';
import { buildWilliamsSchedule, summarizeComparisonRounds } from './comparison-schema.mjs';
import { captureBenchmarkThreadEnvironment } from './environment.mjs';
import { median } from './regression-policy.mjs';
import { createLocalDiagnosticOutput } from './local-diagnostic-runtime.mjs';
import { readCheckoutGitState, readRetainedReleaseProvenance } from '../scripts/artifact-provenance.mjs';
import {
  WORKFLOW_DIAGNOSTIC_ROOT,
  createWorkflowAdapters,
  peerWithoutInstalledSourceHashes,
  portablePeerProvenance,
  readLocalWorkflowContext,
} from './workflow-adapters.mjs';
import { createWorkflowFixture, selectWorkflowCases, verifyWorkflowOutput } from './workflow-cases.mjs';

export const WORKFLOW_DIAGNOSTIC_REPORT_SCHEMA = 1;
export const WORKFLOW_DIAGNOSTIC_POLICY = 'report-only-peer-workflow-v1';
const DEFAULT_IMPLEMENTATIONS = Object.freeze(['ndarx-stable', 'numpy-ts', 'typedarray']);
const DEFAULT_OPTIONS = Object.freeze({
  profile: 'smoke',
  caseIds: [],
  implementations: [...DEFAULT_IMPLEMENTATIONS],
  processes: 3,
  rounds: 6,
  warmups: 1,
  targetMs: 75,
  output: null,
  packageRoot: null,
  releaseProvenance: null,
  localPackageRoot: null,
});
const THIS_FILE = fileURLToPath(import.meta.url);
const WORKFLOW_WORKER_URL = new URL('./workflow-worker.mjs', import.meta.url);
const RUNNER_FILES = Object.freeze([
  THIS_FILE,
  fileURLToPath(new URL('./regression-policy.mjs', import.meta.url)),
  fileURLToPath(new URL('./workflow-adapters.mjs', import.meta.url)),
  fileURLToPath(new URL('./pyodide-runtime.mjs', import.meta.url)),
  fileURLToPath(new URL('./pyodide-workflow.py', import.meta.url)),
  fileURLToPath(new URL('./workflow-cases.mjs', import.meta.url)),
  fileURLToPath(new URL('../examples/preprocess-contract.mjs', import.meta.url)),
  fileURLToPath(new URL('../examples/condition-columns.mjs', import.meta.url)),
  fileURLToPath(WORKFLOW_WORKER_URL),
  fileURLToPath(new URL('./local-diagnostic-runtime.mjs', import.meta.url)),
  fileURLToPath(new URL('../scripts/artifact-provenance.mjs', import.meta.url)),
  fileURLToPath(new URL('../scripts/package-contract.mjs', import.meta.url)),
]);
const MAX_CHILD_OUTPUT_BYTES = 8 * 1024 * 1024;
const CHILD_TIMEOUT_MS = 10 * 60 * 1000;
const OWNED_WORKER_TIMEOUT_MS = 60_000;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function runnerIdentity() {
  const checkout = readCheckoutGitState(WORKFLOW_DIAGNOSTIC_ROOT);
  return {
    checkoutRevision: checkout.gitRevision,
    checkoutDirty: checkout.worktreeDirty,
    files: RUNNER_FILES.map((path) => ({
      path: relative(WORKFLOW_DIAGNOSTIC_ROOT, path).replaceAll('\\', '/'),
      sha256: createHash('sha256').update(readFileSync(path)).digest('hex'),
    })),
  };
}

function diagnosticEnvironment() {
  const cpu = cpus();
  return {
    platform: process.platform,
    arch: process.arch,
    os: `${osType()} ${release()}`,
    cpuModel: cpu[0]?.model?.trim() || 'unavailable',
    logicalCpuCount: cpu.length,
    totalMemoryBytes: totalmem(),
    node: process.version,
    v8: process.versions.v8,
    nodeArguments: [...process.execArgv],
    threadEnvironment: captureBenchmarkThreadEnvironment(),
    ndarxEnvironment: {
      NDARX_FORCE_WASM: process.env.NDARX_FORCE_WASM ?? 'unset',
      NDARX_WASM_TIER: process.env.NDARX_WASM_TIER ?? 'unset',
    },
    hostControl: {
      load: 'not-observed',
      powerThermal: 'not-observed',
      concurrentWorkload: 'not-observed',
    },
  };
}

function positiveInteger(value, flag, { minimum = 1, maximum = Number.MAX_SAFE_INTEGER } = {}) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${flag} must be a safe integer from ${minimum} to ${maximum}`);
  }
  return parsed;
}

function positiveNumber(value, flag) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${flag} must be a positive finite number`);
  return parsed;
}

function takeValue(args, index, flag) {
  const value = args[index + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${flag} requires a value`);
  return value;
}

export function parseWorkflowDiagnosticArgs(args) {
  if (!Array.isArray(args) || args.some((argument) => typeof argument !== 'string' || argument.includes('\0'))) {
    throw new Error('workflow diagnostic arguments must be strings without NUL bytes');
  }
  const options = { ...DEFAULT_OPTIONS, caseIds: [], implementations: [], help: false, workerRequest: null };
  const singletonOptions = new Set();
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!['--case', '--implementation'].includes(argument)) {
      if (singletonOptions.has(argument)) throw new Error(`duplicate workflow diagnostic option ${argument}`);
      singletonOptions.add(argument);
    }
    if (argument === '--help' || argument === '-h') options.help = true;
    else if (argument === '--output') {
      options.output = takeValue(args, index, argument);
      index += 1;
    } else if (argument === '--profile') {
      options.profile = takeValue(args, index, argument);
      index += 1;
    } else if (argument === '--case') {
      options.caseIds.push(takeValue(args, index, argument));
      index += 1;
    } else if (argument === '--implementation') {
      options.implementations.push(takeValue(args, index, argument));
      index += 1;
    } else if (argument === '--processes') {
      options.processes = positiveInteger(takeValue(args, index, argument), argument, { minimum: 3, maximum: 32 });
      index += 1;
    } else if (argument === '--rounds') {
      options.rounds = positiveInteger(takeValue(args, index, argument), argument, { minimum: 1, maximum: 240 });
      index += 1;
    } else if (argument === '--warmups') {
      options.warmups = positiveInteger(takeValue(args, index, argument), argument, { minimum: 0, maximum: 20 });
      index += 1;
    } else if (argument === '--target-ms') {
      options.targetMs = positiveNumber(takeValue(args, index, argument), argument);
      index += 1;
    } else if (argument === '--package-root') {
      options.packageRoot = takeValue(args, index, argument);
      index += 1;
    } else if (argument === '--local-package-root') {
      options.localPackageRoot = takeValue(args, index, argument);
      assert(options.localPackageRoot.trim().length > 0, '--local-package-root requires a nonempty path');
      index += 1;
    } else if (argument === '--release-provenance') {
      options.releaseProvenance = takeValue(args, index, argument);
      index += 1;
    } else if (argument === '--worker') {
      const encoded = takeValue(args, index, argument);
      try {
        options.workerRequest = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      } catch {
        throw new Error('--worker requires a valid base64url JSON request');
      }
      index += 1;
    } else {
      throw new Error(`unknown workflow diagnostic option ${argument}`);
    }
  }
  if (singletonOptions.has('--worker')) {
    assert(args.length === 2 && args[0] === '--worker',
      '--worker is an internal mode and must be used alone');
    assert(options.workerRequest && typeof options.workerRequest === 'object' && !Array.isArray(options.workerRequest),
      '--worker requires a JSON object request');
    return options;
  }
  if (options.implementations.length === 0) options.implementations = [...DEFAULT_IMPLEMENTATIONS];
  assert(new Set(options.implementations).size === options.implementations.length,
    'workflow diagnostic implementation selections must not contain duplicates');
  const schedule = buildWilliamsSchedule(options.implementations);
  assert(schedule.length > 0 && options.rounds % schedule.length === 0,
    `--rounds must complete Williams cycles of ${schedule.length} for ${options.implementations.length} implementations`);
  if (!options.workerRequest && !options.help && !options.output) {
    throw new Error('--output is required; report-only diagnostics never replace a default result');
  }
  assert(Boolean(options.packageRoot) === Boolean(options.releaseProvenance),
    '--package-root and --release-provenance must be supplied together');
  assert(!options.localPackageRoot || (!options.packageRoot && !options.releaseProvenance),
    '--local-package-root is mutually exclusive with retained package/provenance');
  assert(!options.localPackageRoot || options.implementations.includes('ndarx-stable'),
    'local installed workflow must include ndarx-stable');
  return options;
}

export function workflowDiagnosticUsage() {
  return `Usage: node --expose-gc benchmarks/workflow-diagnostics.mjs --output <fresh-report.json> [options]

Collect a report-only peer/workflow diagnostic. This is neither a protected
performance floor nor alpha-candidate evidence.

Options:
  --profile <smoke|full>        Case selection (default: smoke).
  --case <id>                   Select one bounded case; repeat to select more.
  --implementation <id>         ndarx-stable, numpy-ts, typedarray, or pyodide-numpy.
                                Repeat to select. Pyodide needs bench:install:pyodide first.
  --processes <n>               Fresh processes per peer/case, at least 3 (default: 3).
  --rounds <n>                  Complete Williams-order rounds (default: 6).
  --warmups <n>                 Unmeasured warmed runs per peer (default: 1).
  --target-ms <n>               Per-batch calibration target (default: 75).
  --output <path>               New JSON path; existing outputs are never replaced.
  --package-root <path>         Retained installed ndarx root (requires provenance).
  --release-provenance <path>  Retained archive receipt inside package root.
  --local-package-root <path>  Local installed native package; no retained claims.
`;
}

function retainedContext(input) {
  assert(Boolean(input.packageRoot) === Boolean(input.releaseProvenance),
    'retained workflow requires package root and release provenance together');
  if (!input.packageRoot) {
    assert(!input.expectedReleaseSha256, 'checkout workflow cannot claim retained provenance');
    return null;
  }
  if (Array.isArray(input.implementations)) {
    assert(input.implementations.includes('ndarx-stable'),
      'retained workflow must include ndarx-stable');
  }
  const release = readRetainedReleaseProvenance(input.packageRoot, input.releaseProvenance);
  if (input.expectedReleaseSha256) {
    assert(release.sha256 === input.expectedReleaseSha256,
      'workflow release provenance changed between processes');
  }
  return { packageRoot: input.packageRoot, releaseProvenance: input.releaseProvenance,
    expectedReleaseSha256: release.sha256, release };
}

function iterationCap(benchmarkCase) {
  if (benchmarkCase.kind === 'workflow' || benchmarkCase.operation === 'matmul') return 1;
  if (benchmarkCase.operation === 'sum') return Math.max(1, Math.min(128, Math.floor(8_000_000 / benchmarkCase.size)));
  return Math.max(1, Math.min(64, Math.floor(64_000_000 / (benchmarkCase.size * 8))));
}

/**
 * Reproduce the documented owned-worker boundary for every timed call. The
 * typed-array input is deliberately cloned (not transferred), and settlement
 * includes worker termination. A persistent worker would answer a useful but
 * different question and must never occupy this scenario's report rows.
 */
export function runOwnedWorkflowWorker(implementationId, benchmarkCase, samples, {
  WorkerClass = Worker,
  timeoutMs = OWNED_WORKER_TIMEOUT_MS,
  retained = null,
  local = null,
  expectedPeer = null,
} = {}) {
  assert(Number.isSafeInteger(timeoutMs) && timeoutMs > 0,
    'workflow worker timeout must be a positive safe integer');
  return new Promise((resolve, reject) => {
    const worker = new WorkerClass(WORKFLOW_WORKER_URL);
    let settled = false;
    let terminating = false;
    let timeout;
    const clearTimeoutGuard = () => {
      if (timeout !== undefined) {
        clearTimeout(timeout);
        timeout = undefined;
      }
    };
    const settle = ({ result, error }) => {
      if (settled) return;
      settled = true;
      clearTimeoutGuard();
      worker.removeAllListeners();
      if (error) reject(error);
      else resolve(result);
    };
    const terminate = () => Promise.resolve().then(() => worker.terminate());
    const finish = ({ result, error }) => {
      if (settled || terminating) return;
      terminating = true;
      // Once a reply/error arrives, no later worker event can improve the
      // outcome. Keep the deadline armed until termination itself settles.
      worker.removeAllListeners();
      terminate().then(
        () => settle({ result, error }),
        (terminationError) => settle({ error: error ?? new Error(
          `workflow worker termination failed: ${terminationError instanceof Error ? terminationError.message : String(terminationError)}`,
        ) }),
      );
    };
    worker.once('message', (message) => {
      if (message?.ok) finish({ result: message.result });
      else finish({ error: new Error(message?.error ?? 'workflow worker failed') });
    });
    worker.once('error', (error) => finish({ error }));
    worker.once('exit', (code) => {
      if (settled) return;
      settled = true;
      clearTimeoutGuard();
      worker.removeAllListeners();
      reject(new Error(`workflow worker exited before returning a result (code ${code})`));
    });
    timeout = setTimeout(() => {
      const timeoutError = new Error(`workflow worker timed out after ${timeoutMs} ms`);
      // Do not wait forever for a non-settling terminate() promise. Request
      // termination once, but fail the diagnostic at its declared deadline.
      if (!terminating) {
        terminating = true;
        worker.removeAllListeners();
        terminate().catch(() => {});
      }
      settle({ error: timeoutError });
    }, timeoutMs);
    try {
      // No transfer list: source samples stay caller-owned and each peer pays
      // the same clone cost as the published worker recipe.
      worker.postMessage({ implementationId, benchmarkCase, samples, retained, local, expectedPeer });
    } catch (error) {
      finish({ error });
    }
  });
}

export function scenarioRunner(adapter, benchmarkCase, fixture, retained, local = null) {
  if (benchmarkCase.kind === 'workflow' && benchmarkCase.scenario === 'owned-worker') {
    return () => runOwnedWorkflowWorker(adapter.id, benchmarkCase, fixture.inputs.samples, {
      retained, local, expectedPeer: portablePeerProvenance(adapter),
    });
  }
  return adapter.createRunner(fixture);
}

async function runAsyncBatch(lifecycle, runIterations, iterations, { timed }) {
  await lifecycle.drain();
  lifecycle.snapshot();
  const started = timed ? performance.now() : null;
  let output;
  for (let index = 0; index < iterations; index += 1) output = await runIterations();
  const elapsedMs = timed ? performance.now() - started : null;
  const memory = lifecycle.snapshot();
  if (timed && (!Number.isFinite(elapsedMs) || elapsedMs < 0)) throw new Error('workflow diagnostic elapsed time is invalid');
  return { output, elapsedMs, memory };
}

async function calibrateAsync(run, lifecycle, targetMs, cap) {
  let calls = 1;
  const minimumMs = Math.min(10, targetMs / 5);
  while (true) {
    const probe = await runAsyncBatch(lifecycle, run, calls, { timed: true });
    if (probe.elapsedMs >= minimumMs || calls >= cap) {
      return Math.max(1, Math.min(cap, Math.floor(targetMs / (probe.elapsedMs / calls))));
    }
    calls = Math.min(cap, calls * 4);
  }
}

function unsupportedResult(adapter, benchmarkCase) {
  const reason = adapter.supports(benchmarkCase);
  return reason ? { implementation: adapter.id, status: 'unsupported', reason } : null;
}

async function runWarmWorker(request) {
  const runners = new Map();
  try {
    return await measureWarmWorker(request, runners);
  } finally {
    for (const { run } of runners.values()) run.dispose?.();
  }
}

async function measureWarmWorker(request, runners) {
  assert(typeof globalThis.gc === 'function', 'workflow diagnostic worker requires node --expose-gc');
  const retained = retainedContext(request);
  const local = await readLocalWorkflowContext(request);
  const benchmarkCase = selectWorkflowCases({ caseIds: [request.caseId], profile: 'full' })[0];
  const adapters = await createWorkflowAdapters({ include: request.implementations,
    packageRoot: retained?.packageRoot ?? local?.localPackageRoot });
  const unsupported = adapters.map((adapter) => unsupportedResult(adapter, benchmarkCase)).filter(Boolean);
  const supported = adapters.filter((adapter) => !adapter.supports(benchmarkCase));
  const schedule = buildWilliamsSchedule(supported.map((adapter) => adapter.id));
  assert(supported.length > 0, `no selected implementation supports ${benchmarkCase.id}`);
  assert(request.rounds % schedule.length === 0, 'worker request has incomplete Williams cycles');
  let sink = null;
  const lifecycle = createComparisonLifecycle({ clearSink: () => { sink = null; } });
  const validation = new Map();
  for (const adapter of supported) {
    const fixture = createWorkflowFixture(benchmarkCase);
    const run = scenarioRunner(adapter, benchmarkCase, fixture, retained && {
      packageRoot: retained.packageRoot, releaseProvenance: retained.releaseProvenance,
      expectedReleaseSha256: retained.expectedReleaseSha256,
    }, local);
    runners.set(adapter.id, { fixture, run });
    sink = await run();
    validation.set(adapter.id, verifyWorkflowOutput(fixture, sink, `${benchmarkCase.id}/${adapter.id} setup`));
  }
  const records = new Map(supported.map((adapter) => [adapter.id, {
    implementation: adapter.id,
    status: 'pass',
    calibratedIterations: null,
    rounds: [],
    correctness: validation.get(adapter.id),
  }]));
  for (const adapter of supported) {
    const { run, fixture } = runners.get(adapter.id);
    for (let warmup = 0; warmup < request.warmups; warmup += 1) {
      const batch = await runAsyncBatch(lifecycle, run, 1, { timed: false });
      sink = batch.output;
      verifyWorkflowOutput(fixture, sink, `${benchmarkCase.id}/${adapter.id} warmup`);
    }
    records.get(adapter.id).calibratedIterations = await calibrateAsync(run, lifecycle, request.targetMs,
      iterationCap(benchmarkCase));
  }
  for (let round = 0; round < request.rounds; round += 1) {
    const order = schedule[round % schedule.length];
    for (const id of order) {
      const { run, fixture } = runners.get(id);
      const iterations = records.get(id).calibratedIterations;
      const batch = await runAsyncBatch(lifecycle, run, iterations, { timed: true });
      sink = batch.output;
      const correctness = verifyWorkflowOutput(fixture, sink, `${benchmarkCase.id}/${id} round ${round + 1}`);
      records.get(id).rounds.push({
        round: round + 1,
        order,
        iterations,
        elapsedMs: batch.elapsedMs,
        millisecondsPerCall: batch.elapsedMs / iterations,
        correctness,
        memory: batch.memory,
      });
    }
  }
  await lifecycle.drain();
  if (local) await readLocalWorkflowContext(local);
  return {
    pid: process.pid,
    processIndex: request.processIndex,
    caseId: benchmarkCase.id,
    kind: benchmarkCase.kind,
    scenario: benchmarkCase.scenario ?? 'inline',
    orderSchedule: schedule,
    unsupported,
    records: [...records.values()],
    finalMemory: lifecycle.snapshot(),
    peers: Object.fromEntries(adapters.map((adapter) => [adapter.id, portablePeerProvenance(adapter)])),
    releaseProvenanceSha256: retained?.expectedReleaseSha256 ?? null,
  };
}

async function runColdWorker(request) {
  assert(typeof globalThis.gc === 'function', 'workflow diagnostic worker requires node --expose-gc');
  const retained = retainedContext(request);
  const local = await readLocalWorkflowContext(request);
  const benchmarkCase = selectWorkflowCases({ caseIds: [request.caseId], profile: 'full' })[0];
  // Cold children load only one implementation. Warm processes deliberately
  // share all peers, so their RSS cannot be attributed to individual libraries.
  const rssBeforeAdapterBytes = process.memoryUsage.rss();
  const loadStarted = performance.now();
  const [adapter] = await createWorkflowAdapters({ include: [request.implementation],
    packageRoot: retained?.packageRoot ?? local?.localPackageRoot, verifyInstalledSource: !retained });
  const adapterLoadMs = performance.now() - loadStarted;
  const rssAfterAdapterBytes = process.memoryUsage.rss();
  const unsupported = unsupportedResult(adapter, benchmarkCase);
  if (unsupported) {
    if (local) await readLocalWorkflowContext(local);
    return {
      pid: process.pid,
      processIndex: request.processIndex,
      caseId: benchmarkCase.id,
      ...unsupported,
      peer: portablePeerProvenance(adapter),
      releaseProvenanceSha256: retained?.expectedReleaseSha256 ?? null,
    };
  }
  const fixture = createWorkflowFixture(benchmarkCase);
  const run = scenarioRunner(adapter, benchmarkCase, fixture, retained && {
    packageRoot: retained.packageRoot, releaseProvenance: retained.releaseProvenance,
    expectedReleaseSha256: retained.expectedReleaseSha256,
  }, local);
  let output, elapsedMs;
  try {
    const started = performance.now();
    output = await run();
    elapsedMs = performance.now() - started;
  } finally {
    run.dispose?.();
  }
  const correctness = verifyWorkflowOutput(fixture, output, `${benchmarkCase.id}/${adapter.id} cold first task`);
  if (local) await readLocalWorkflowContext(local);
  return {
    pid: process.pid,
    processIndex: request.processIndex,
    caseId: benchmarkCase.id,
    implementation: adapter.id,
    status: 'pass',
    adapterLoadMs,
    rssBeforeAdapterBytes,
    rssAfterAdapterBytes,
    taskElapsedMs: elapsedMs,
    correctness,
    peer: portablePeerProvenance(adapter),
    releaseProvenanceSha256: retained?.expectedReleaseSha256 ?? null,
  };
}

export async function executeWorkflowDiagnosticWorker(request) {
  if (!request || typeof request !== 'object') throw new Error('workflow diagnostic worker request is required');
  if (request.mode === 'warm') return runWarmWorker(request);
  if (request.mode === 'cold') return runColdWorker(request);
  throw new Error(`unknown workflow diagnostic worker mode ${request.mode}`);
}

export function invokeWorkflowDiagnosticWorker(request, {
  spawn = spawnSync,
  now = performance.now.bind(performance),
} = {}) {
  const encoded = Buffer.from(JSON.stringify(request)).toString('base64url');
  const started = now();
  const result = spawn(process.execPath, ['--expose-gc', THIS_FILE, '--worker', encoded], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: CHILD_TIMEOUT_MS,
    maxBuffer: MAX_CHILD_OUTPUT_BYTES,
  });
  const processWallMs = now() - started;
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`workflow diagnostic worker failed (${result.status ?? 'unknown'}): ${String(result.stderr || result.stdout).trim()}`);
  }
  try {
    return { ...JSON.parse(String(result.stdout)), processWallMs };
  } catch {
    throw new Error('workflow diagnostic worker did not return one valid JSON result');
  }
}

// Use call latencies here. The pooled throughput summary below answers a
// different question and can hide both outliers and process-to-process drift.
function latencySpread(samples) {
  const medianMs = median(samples);
  const madPercent = median(samples.map(ms => Math.abs(ms - medianMs))) / medianMs * 100;
  const rangePercent = (Math.max(...samples) - Math.min(...samples)) / medianMs * 100;
  assert(Number.isFinite(madPercent) && Number.isFinite(rangePercent), 'invalid warm latency spread');
  return { medianMs, madPercent, rangePercent, withinLimits: madPercent <= 5 && rangePercent <= 10 };
}

export function summarizeWarmStability(record, { processes, rounds }) {
  assert(Number.isSafeInteger(processes) && processes >= 3 && processes <= 32
    && Number.isSafeInteger(rounds) && rounds >= 1 && rounds <= 240
    && record?.status === 'pass' && Array.isArray(record.processes) && record.processes.length === processes
    && Array.isArray(record.rounds) && record.rounds.length === processes * rounds,
  'incomplete warm process or round set');
  // The collector emits a complete block per launch. Check its index as
  // well as the PID because the OS can reuse PIDs between launches.
  const perProcess = Array.from(record.processes, (process, index) => {
    assert(process?.processIndex === index && Number.isSafeInteger(process.pid) && process.pid > 0,
      'invalid warm process identity');
    const samples = Array.from({ length: rounds }, (_, offset) => {
      const sample = record.rounds[index * rounds + offset];
      assert(sample?.round === offset + 1 && sample.processPid === process.pid
        && sample.processIndex === index && Number.isFinite(sample.millisecondsPerCall)
        && sample.millisecondsPerCall > 0, 'invalid warm round identity or latency');
      return sample.millisecondsPerCall;
    });
    return { processIndex: index, pid: process.pid, ...latencySpread(samples) };
  });
  const acrossProcesses = latencySpread(perProcess.map(p => p.medianMs));
  const status = rounds < 3 ? 'insufficient'
    : acrossProcesses.withinLimits && perProcess.every(p => p.withinLimits) ? 'stable' : 'noisy';
  return { status, perProcess, acrossProcesses };
}

function summarizeRecords(records, options) {
  return records.map((record) => {
    if (record.status !== 'pass') return record;
    const warmStability = summarizeWarmStability(record, options);
    const roundHz = record.rounds.map(round => 1_000 / round.millisecondsPerCall);
    return {
      ...record,
      warmStability,
      warmSummary: {
        ...summarizeComparisonRounds(roundHz),
        sampleCount: roundHz.length,
        rawMillisecondsPerCall: record.rounds.map((round) => round.millisecondsPerCall),
      },
    };
  });
}

function mergeWarmProcesses(warmProcesses, implementations) {
  const records = new Map(implementations.map((id) => [id, { implementation: id, status: 'pass', processes: [] }]));
  const unsupported = new Map();
  for (const processResult of warmProcesses) {
    for (const row of processResult.unsupported) unsupported.set(row.implementation, row);
    for (const record of processResult.records) records.get(record.implementation).processes.push({
      pid: processResult.pid,
      processIndex: processResult.processIndex,
      processWallMs: processResult.processWallMs,
      finalMemory: processResult.finalMemory,
      ...record,
    });
  }
  return implementations.map((id) => {
    if (unsupported.has(id)) return unsupported.get(id);
    const row = records.get(id);
    const flattened = row.processes.flatMap((process) => process.rounds.map((round) => ({
      ...round,
      processPid: process.pid,
      processIndex: process.processIndex,
      processWallMs: process.processWallMs,
    })));
    return {
      ...row,
      processes: row.processes.map((process) => ({
        ...process,
        rounds: undefined,
      })),
      rounds: flattened,
    };
  });
}

function peerIds(peers) {
  return Object.keys(peers ?? {}).sort();
}

function assertPeerMapMatches(expected, observed, context) {
  assert(isDeepStrictEqual(peerIds(observed), peerIds(expected)),
    `${context} resolved a different peer set`);
  for (const id of peerIds(expected)) {
    assert(isDeepStrictEqual(observed?.[id], expected[id]),
      `${context} resolved ${id} with different package or backend provenance`);
  }
}

function validatePeerProvenance(warmProcesses, cold, implementations, expectedReleaseSha256 = null) {
  const expected = warmProcesses[0]?.peers;
  assert(expected && typeof expected === 'object', 'workflow diagnostic first warm process has no peer provenance');
  for (const implementation of implementations) {
    assert(expected[implementation] && typeof expected[implementation] === 'object',
      `workflow diagnostic first warm process has no ${implementation} provenance`);
  }
  assertPeerMapMatches(Object.fromEntries(implementations.map((id) => [id, expected[id]])), expected,
    'workflow diagnostic first warm process');
  for (const processResult of warmProcesses.slice(1)) {
    assertPeerMapMatches(expected, processResult.peers,
      `workflow diagnostic warm process ${processResult.processIndex}`);
  }
  for (const processResult of warmProcesses) {
    assert((processResult.releaseProvenanceSha256 ?? null) === expectedReleaseSha256,
      `workflow diagnostic warm process ${processResult.processIndex} changed release provenance`);
  }
  for (const implementation of implementations) {
    for (const processResult of cold.get(implementation) ?? []) {
      assert((processResult.releaseProvenanceSha256 ?? null) === expectedReleaseSha256,
        `workflow diagnostic cold process ${processResult.processIndex} changed release provenance`);
      const expectedPeer = expectedReleaseSha256
        ? peerWithoutInstalledSourceHashes(expected[implementation]) : expected[implementation];
      assert(isDeepStrictEqual(processResult.peer, expectedPeer),
        `workflow diagnostic cold process ${processResult.processIndex} resolved ${implementation} with different package or backend provenance`);
    }
  }
  return expected;
}

export function createWorkflowDiagnosticReport(options, caseReports, metadata = {}) {
  return {
    schemaVersion: WORKFLOW_DIAGNOSTIC_REPORT_SCHEMA,
    policy: WORKFLOW_DIAGNOSTIC_POLICY,
    status: 'complete',
    reportOnly: true,
    claimEligibility: {
      eligible: false,
      reasons: ['local-pinned-peer-diagnostic',
        ...(metadata.candidateArchiveReference ? [] : ['not-retained-package-evidence']),
        'not-alpha-observation'],
    },
    generatedAt: new Date().toISOString(),
    methodology: {
      processesPerPeerCase: options.processes,
      roundsPerProcess: options.rounds,
      warmupRuns: options.warmups,
      targetBatchMilliseconds: options.targetMs,
      counterbalance: 'Williams order within each fresh-process warm diagnostic',
      coldMeasurement: 'fresh Node process wall time plus first task; separate from warmed task timings',
      adapterMeasurement: 'fresh single-peer load including provenance checks, before fixtures, with RSS sampled at both endpoints',
      operationMeasurement: 'prepared inputs in the case dtype and owned JS output, except roundtrip which also imports on each call',
      workflowMeasurement: 'import samples and weights, standardize, project and export requested JS results on every call',
      workerMeasurement: 'owned Worker creation, typed-array clone, task, message, and termination in every call',
      gcPolicy: COMPARISON_NODE_GC_POLICY,
      rssPolicy: COMPARISON_RSS_OBSERVATION_POLICY,
      maximumObservedRssGrowthBytes: COMPARISON_MAX_RSS_GROWTH_BYTES,
      caveats: [
        'Raw durations are local diagnostics, not a protected scorecard or release claim.',
        'RSS is sampled before/after batches and after finalizer draining; it is not a true process peak.',
        'Warm processes share all peers. Only cold adapter RSS samples isolate a single implementation.',
        'Event-loop delay and stage attribution require separate instrumentation runs and are intentionally absent here.',
        ...(metadata.localInstalledSource ? ['Local installed cold/owned-worker wall times include source identity checks; not retained-mode startup timing.'] : []),
      ],
    },
    environment: diagnosticEnvironment(),
    runner: runnerIdentity(),
    selectedProfile: metadata.selectedProfile ?? null,
    selectedImplementations: metadata.selectedImplementations ?? null,
    candidateArchiveReference: metadata.candidateArchiveReference ?? null,
    localInstalledSource: metadata.localInstalledSource ?? null,
    cases: caseReports,
  };
}

export async function collectWorkflowDiagnostic(options, {
  invokeWorker = invokeWorkflowDiagnosticWorker,
  onCaseComplete,
} = {}) {
  const retained = retainedContext(options);
  const local = await readLocalWorkflowContext(options);
  const requestSource = retained ? { packageRoot: retained.packageRoot,
    releaseProvenance: retained.releaseProvenance, expectedReleaseSha256: retained.expectedReleaseSha256 } : local;
  const selectedCases = selectWorkflowCases(options);
  const caseReports = [];
  for (const benchmarkCase of selectedCases) {
    const warmProcesses = [];
    for (let processIndex = 0; processIndex < options.processes; processIndex += 1) {
      warmProcesses.push(invokeWorker({
        mode: 'warm', caseId: benchmarkCase.id, implementations: options.implementations,
        rounds: options.rounds, warmups: options.warmups, targetMs: options.targetMs, processIndex,
        ...requestSource,
      }));
    }
    const cold = new Map(options.implementations.map((id) => [id, []]));
    const coldOrder = buildWilliamsSchedule(options.implementations);
    for (let processIndex = 0; processIndex < options.processes; processIndex += 1) {
      for (const implementation of coldOrder[processIndex % coldOrder.length]) {
        cold.get(implementation).push(invokeWorker({
          mode: 'cold', caseId: benchmarkCase.id, implementation, processIndex,
          ...requestSource,
        }));
      }
    }
    const peers = validatePeerProvenance(warmProcesses, cold, options.implementations,
      retained?.expectedReleaseSha256 ?? null);
    const merged = mergeWarmProcesses(warmProcesses, options.implementations);
    const results = summarizeRecords(merged, options).map((row) => ({
      ...row,
      cold: cold.get(row.implementation) ?? [],
    }));
    caseReports.push({
      id: benchmarkCase.id,
      kind: benchmarkCase.kind,
      scenario: benchmarkCase.scenario ?? 'inline',
      dtype: benchmarkCase.dtype,
      input: createWorkflowFixture(benchmarkCase).inputHash,
      peers,
      results,
    });
    onCaseComplete?.(caseReports.at(-1), caseReports.length, selectedCases.length);
  }
  if (local) await readLocalWorkflowContext(local);
  return caseReports;
}

export async function runWorkflowDiagnostic(options, dependencies = {}) {
  const output = dependencies.createOutput ?? createLocalDiagnosticOutput;
  const attempt = output(options.output, 'workflow-diagnostic');
  try {
    const retained = retainedContext(options);
    const local = await readLocalWorkflowContext(options);
    const cases = await collectWorkflowDiagnostic({ ...options, ...local }, dependencies);
    if (retained) {
      assert(retainedContext(options).expectedReleaseSha256 === retained.expectedReleaseSha256,
        'workflow release provenance changed during collection');
      // Re-read installed bytes after the final child: otherwise a late
      // replacement could evade all cross-process comparisons.
      const [finalAdapter] = await (dependencies.inspectFinalAdapters ?? createWorkflowAdapters)({
        include: ['ndarx-stable'], packageRoot: retained.packageRoot,
      });
      assert(isDeepStrictEqual(portablePeerProvenance(finalAdapter), cases[0]?.peers['ndarx-stable']),
        'workflow installed package or backend changed during collection');
    }
    if (local) await readLocalWorkflowContext(local);
    const report = createWorkflowDiagnosticReport(options, cases, {
      selectedProfile: options.profile,
      selectedImplementations: options.implementations,
      localInstalledSource: local?.expectedLocalSource ?? null,
      candidateArchiveReference: retained && { manifestSha256: retained.release.manifestSha256,
        archives: retained.release.archives, releaseProvenanceSha256: retained.release.sha256,
        packageRoot: retained.packageRoot },
    });
    attempt.publish(report);
    return report;
  } catch (error) {
    attempt.fail(error);
    throw error;
  }
}

async function main() {
  const options = parseWorkflowDiagnosticArgs(process.argv.slice(2));
  if (options.help) {
    console.log(workflowDiagnosticUsage());
    return;
  }
  if (options.workerRequest) {
    console.log(JSON.stringify(await executeWorkflowDiagnosticWorker(options.workerRequest)));
    return;
  }
  const report = await runWorkflowDiagnostic(options, {
    onCaseComplete({ id, results }, count, total) {
      const times = results.map(row => `${row.implementation} ${row.warmSummary
        ? (row.warmSummary.medianNs / 1e6).toPrecision(4) + ' ms ' + row.warmStability.status : row.status}`);
      console.error(`[${count}/${total}] ${id} (warm)  ${times.join('  ')}`);
    },
  });
  console.log(`workflow diagnostic wrote ${report.cases.length} case(s) to ${options.output}`);
}

if (process.argv[1] === THIS_FILE) {
  main().catch((error) => {
    console.error(`Workflow diagnostic failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
