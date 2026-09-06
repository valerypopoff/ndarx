#!/usr/bin/env node
/**
 * Benchmark regression suite (P3-F).
 *
 * - Saves baseline to an explicit JSON file (schema 2).
 * - Compares current ndarx performance against one or more baselines.
 * - Rejects malformed or unstable baseline and candidate measurements.
 * - Gate mode requires clean source/native/JavaScript identity, distinct
 *   observation IDs, and at least three baseline records. Independence still
 *   requires controlled collection and review outside this diagnostic runner.
 * - Fails when ndarx regresses beyond a fixed throughput threshold.
 * - Remains a checkout diagnostic, not accepted retained-package evidence.
 */

import { dirname, join, resolve } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'fs';
import { performance } from 'perf_hooks';
import { spawnSync } from 'child_process';
import { randomUUID } from 'crypto';
import {
  BENCHMARK_BASELINE_SCHEMA,
  BENCHMARK_THREAD_ENV_KEYS,
  captureBenchmarkEnvironment,
} from './environment.mjs';
import {
  evaluateRegression,
  preflightRegressionBaselines,
  summarizeRegressionRounds,
  validateRegressionReport,
} from './regression-policy.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST_ENTRY = join(__dirname, '..', 'dist', 'index.js');
const DIST_LOADER = join(__dirname, '..', 'dist', 'loader.js');
const DEFAULT_BASELINE_PATH = join(__dirname, 'baseline.json');
const SUITE = 'ndarx-regression-v2';
const REPOSITORY_ROOT = join(__dirname, '..');
const FULL_SHA = /^[a-f0-9]{40}$/;

function gitOutput(args) {
  const result = spawnSync('git', args, {
    cwd: REPOSITORY_ROOT,
    encoding: 'utf8',
    windowsHide: true,
  });
  return result.status === 0 ? String(result.stdout || '').trim() : null;
}

function sourceProvenance({ ignoreBaselineEvidence = false } = {}) {
  const sourceRevision = gitOutput(['rev-parse', 'HEAD']);
  const statusArgs = ['status', '--porcelain', '--untracked-files=all'];
  if (ignoreBaselineEvidence) {
    statusArgs.push('--', '.', ':(exclude)benchmarks/baselines/**');
  }
  const status = gitOutput(statusArgs);
  const worktreeDirty = status === null ? true : status.length > 0;
  return {
    sourceRevision: FULL_SHA.test(sourceRevision || '') ? sourceRevision : null,
    worktreeDirty,
  };
}

function writeJsonAtomically(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}-${randomUUID()}`;
  try {
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    renameSync(temporary, path);
  } finally {
    try {
      unlinkSync(temporary);
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
}

function usage() {
  return `Usage: node benchmarks/regression.mjs [options]

Options:
  --help                          Show this help.
  --save                          Save baseline instead of comparing.
  --baseline <path>               Baseline path (repeatable when comparing).
  --candidate <path>              Compare a saved diagnostic report without timing.
  --samples <n>                   Sample count, at least 3 (default: 3).
  --threshold <pct>               Absolute regression threshold in percent (default: 10).
  --threads <n|inherited>         Set all benchmark thread env vars (default: 1).
  --gate                          Require clean checkout identities and raw rounds.
  --mad-threshold <pct>           Allowed within-run/across-baseline MAD (default: 5).
  --rsd-threshold <pct>           Allowed within-run RSD (default: 5).
  --gate-baseline-count <n>       Required baseline count in gate mode (default: 3).
`;
}

function valueAfter(args, index, flag) {
  const value = args[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`missing value after ${flag}`);
  }
  return value;
}

function parsePositiveNumber(raw, label, options = {}) {
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`invalid ${label}: ${raw}`);
  }
  if (options.integer) {
    if (!Number.isSafeInteger(value) || value < (options.min ?? 1)) {
      throw new Error(`invalid ${label}: ${raw}`);
    }
    return value;
  }
  if (value < (options.min ?? 0)) {
    throw new Error(`invalid ${label}: ${raw}`);
  }
  return value;
}

function parseArgs(args) {
  const options = {
    help: false,
    saveMode: false,
    threshold: 10,
    baselinePaths: [],
    candidatePath: null,
    samples: 3,
    threads: '1',
    gateMode: false,
    gateMadThreshold: 5,
    rsdThreshold: 5,
    gateBaselineCount: 3,
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--save') {
      options.saveMode = true;
    } else if (arg === '--gate') {
      options.gateMode = true;
    } else if (arg === '--baseline') {
      options.baselinePaths.push(valueAfter(args, index, arg));
      index += 1;
    } else if (arg === '--candidate') {
      if (options.candidatePath !== null) throw new Error('--candidate may only be specified once');
      options.candidatePath = valueAfter(args, index, arg);
      index += 1;
    } else if (arg === '--threshold') {
      options.threshold = parsePositiveNumber(valueAfter(args, index, arg), '--threshold');
      index += 1;
    } else if (arg === '--samples') {
      options.samples = parsePositiveNumber(valueAfter(args, index, arg), '--samples', {
        integer: true,
        min: 3,
      });
      index += 1;
    } else if (arg === '--threads') {
      options.threads = valueAfter(args, index, arg);
      index += 1;
    } else if (arg === '--mad-threshold') {
      options.gateMadThreshold = parsePositiveNumber(
        valueAfter(args, index, arg),
        '--mad-threshold',
        { min: 0 },
      );
      index += 1;
    } else if (arg === '--rsd-threshold') {
      options.rsdThreshold = parsePositiveNumber(valueAfter(args, index, arg), '--rsd-threshold');
      index += 1;
    } else if (arg === '--gate-baseline-count') {
      options.gateBaselineCount = parsePositiveNumber(
        valueAfter(args, index, arg),
        '--gate-baseline-count',
        { integer: true, min: 3 },
      );
      index += 1;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }

  if (options.baselinePaths.length === 0) {
    options.baselinePaths = [DEFAULT_BASELINE_PATH];
  }
  if (options.saveMode && options.baselinePaths.length > 1) {
    throw new Error('--save is single-baseline; provide only one --baseline path');
  }
  if (options.saveMode && options.gateMode) {
    throw new Error('--save cannot be combined with --gate');
  }
  if (options.candidatePath && (options.saveMode || options.gateMode)) {
    throw new Error('--candidate is an offline diagnostic and cannot be combined with --save or --gate');
  }
  if (options.candidatePath && args.some((arg) => ['--samples', '--threads', '--gate-baseline-count'].includes(arg))) {
    throw new Error('--candidate uses saved measurement settings; --samples, --threads and --gate-baseline-count do not apply');
  }
  if (!options.saveMode && options.gateMode && options.baselinePaths.length < options.gateBaselineCount) {
    throw new Error(
      `gate requires at least ${options.gateBaselineCount} baseline(s); ` +
      `received ${options.baselinePaths.length}.`,
    );
  }
  if (options.threshold >= 100) throw new Error('--threshold must be less than 100');
  if (
    options.threads !== 'inherited'
    && (!/^\d+$/.test(options.threads)
      || !Number.isSafeInteger(Number(options.threads))
      || Number(options.threads) < 1)
  ) {
    throw new Error(`invalid --threads value (must be inherited or a positive integer): ${options.threads}`);
  }

  return options;
}

function applyThreadPolicy(threads) {
  if (threads !== 'inherited') {
    for (const key of BENCHMARK_THREAD_ENV_KEYS) process.env[key] = threads;
  }
  const threadEnvironment = Object.fromEntries(
    BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, process.env[key] ?? 'unset']),
  );
  return {
    threads,
    mode: threads === 'inherited' ? 'inherited' : 'fixed',
    policy: threads === 'inherited'
      ? `inherited:${BENCHMARK_THREAD_ENV_KEYS.map((key) => `${key}=${threadEnvironment[key]}`).join(';')}`
      : `fixed:${threads}`,
    threadEnvironment,
  };
}

function bench(fn, { minTimeMs = 600, warmupMs = 150 } = {}) {
  const warmupEnd = performance.now() + warmupMs;
  while (performance.now() < warmupEnd) fn();

  let iterations = 0;
  const start = performance.now();
  const deadline = start + minTimeMs;
  while (performance.now() < deadline) {
    fn();
    iterations += 1;
  }

  const elapsed = performance.now() - start;
  const opsPerSec = iterations / (elapsed / 1000);
  return {
    opsPerSec,
    meanMs: elapsed / iterations,
  };
}

function ratio(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return null;
  return a / b;
}

function benchMedian(fn, options, sampleCount) {
  const runs = [];
  for (let i = 0; i < sampleCount; i += 1) {
    runs.push(bench(fn, options));
  }
  return {
    ...summarizeRegressionRounds(runs),
    rounds: runs,
  };
}

function readBaselineRecords(paths, environment, policyOptions) {
  const records = [];
  const seenPaths = new Set();
  for (const baselinePath of paths) {
    const pathKey = process.platform === 'win32'
      ? resolve(baselinePath).toLowerCase()
      : resolve(baselinePath);
    if (seenPaths.has(pathKey)) {
      throw new Error(`duplicate baseline path: ${baselinePath}`);
    }
    seenPaths.add(pathKey);
    if (!existsSync(baselinePath)) {
      throw new Error(`baseline not found: ${baselinePath}`);
    }
    let baseline;
    try {
      baseline = JSON.parse(readFileSync(baselinePath, 'utf-8'));
    } catch (error) {
      throw new Error(
        `cannot parse baseline ${baselinePath}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    records.push({ baselinePath, baseline });
  }
  return preflightRegressionBaselines(records, environment, policyOptions);
}

function printVerdict(verdict) {
  console.log('Checkout diagnostic comparison (not accepted retained-package evidence)');
  for (const row of verdict.cases) {
    const delta = row.deltaPct === null ? 'invalid' : `${row.deltaPct >= 0 ? '+' : ''}${row.deltaPct.toFixed(1)}%`;
    console.log(`  ${row.name}: ${delta} ${row.status} `
      + `(${row.baselineMedian.toFixed(1)} -> ${row.candidateThroughput.toFixed(1)} ops/s; `
      + `baseline MAD=${row.baselineMadPct.toFixed(2)}%, candidate RSD=${row.candidateRsdPct.toFixed(2)}%; `
      + `fixed threshold=${verdict.policy.threshold}%)`);
    if (row.reason) console.error(`    ${row.reason}`);
  }
  console.log(`\nResult: ${verdict.exitCode === 2 ? 'invalid or unstable measurements' : verdict.exitCode === 1 ? 'regressions detected' : 'no regressions detected'}`);
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(`Invalid benchmark arguments: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}
if (options.help) {
  process.stdout.write(usage());
  process.exit(0);
}

const evaluationOptions = {
  threshold: options.threshold,
  madThreshold: options.gateMadThreshold,
  rsdThreshold: options.rsdThreshold,
  requireIdentity: options.gateMode,
  minimumCount: options.gateMode ? options.gateBaselineCount : 1,
};

if (options.candidatePath) {
  try {
    const candidate = JSON.parse(readFileSync(options.candidatePath, 'utf8'));
    validateRegressionReport(candidate, options.candidatePath);
    const records = readBaselineRecords(options.baselinePaths, candidate.environment, evaluationOptions);
    const verdict = evaluateRegression(candidate, records, evaluationOptions);
    printVerdict(verdict);
    process.exit(verdict.exitCode);
  } catch (error) {
    console.error(`Invalid diagnostic evidence: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }
}

if (!existsSync(DIST_ENTRY)) {
  console.error(`Missing ${DIST_ENTRY}. Run \`npm run build:ts\` first.`);
  process.exit(2);
}
if (!existsSync(DIST_LOADER)) {
  console.error(`Missing ${DIST_LOADER}. Run \`npm run build:ts\` first.`);
  process.exit(2);
}

const threadPolicy = applyThreadPolicy(options.threads);
// Gate thresholds are enforcement settings, not measurement identity. They
// must not make a baseline saved with --save incomparable to the same
// workload invoked later with --gate.
const POLICY = {
  samples: options.samples,
  aggregation: 'median ops/s across samples',
  rawRounds: true,
  warmupMs: 150,
  timedWindowMs: '700 normally; 1200 for 10M cases',
  threadMode: threadPolicy.mode,
  threadPolicy: threadPolicy.policy,
  threadEnvironment: threadPolicy.threadEnvironment,
  workloadFamilies: [
    'elementwise-allocation',
    'reduction',
    'matrix-multiplication',
    'metadata-access',
    'creation',
    'indexing',
  ],
};

const ndarx = await import(pathToFileURL(DIST_ENTRY).href);
const {
  tier,
  ones,
  arange,
  add,
  matmul,
  sum,
  showRuntime,
} = ndarx;
const runtime = typeof showRuntime === 'function' ? showRuntime() : null;
const loaderProvenance = await import(pathToFileURL(DIST_LOADER).href);
const javascriptBuildIdentity = loaderProvenance.loaderArtifactProvenance?.javascriptBuildIdentity ?? null;
const bindingMatchesJavaScript = loaderProvenance.loaderArtifactProvenance?.bindingMatchesJavaScript === true;
// Baseline files are evidence outputs, not source inputs. Exclude only that
// directory while creating a baseline so repeated --save observations do not
// invalidate one another; gate mode always uses the full worktree status.
const provenance = sourceProvenance({ ignoreBaselineEvidence: options.saveMode });
const nativeBuildIdentity = runtime?.package?.buildIdentity ?? null;
const environment = {
  ...await captureBenchmarkEnvironment({ tier, suite: SUITE, policy: POLICY }),
  ...provenance,
  nativeBuildIdentity: FULL_SHA.test(nativeBuildIdentity || '') ? nativeBuildIdentity : null,
  javascriptBuildIdentity: FULL_SHA.test(javascriptBuildIdentity || '') ? javascriptBuildIdentity : null,
  bindingMatchesJavaScript,
  sourceArtifactMatch: tier === 'native'
    && !provenance.worktreeDirty
    && FULL_SHA.test(provenance.sourceRevision || '')
    && FULL_SHA.test(nativeBuildIdentity || '')
    && provenance.sourceRevision === nativeBuildIdentity
    && FULL_SHA.test(javascriptBuildIdentity || '')
    && provenance.sourceRevision === javascriptBuildIdentity
    && bindingMatchesJavaScript,
};

if (options.gateMode && !environment.sourceArtifactMatch) {
  console.error(
    'Controlled regression gate requires a clean worktree plus native and JavaScript artifacts built from the same full source SHA.',
  );
  console.error(JSON.stringify({
    tier,
    sourceRevision: environment.sourceRevision,
    nativeBuildIdentity: environment.nativeBuildIdentity,
    javascriptBuildIdentity: environment.javascriptBuildIdentity,
    bindingMatchesJavaScript: environment.bindingMatchesJavaScript,
    worktreeDirty: environment.worktreeDirty,
  }));
  process.exit(2);
}

let baselineRecords = [];
if (!options.saveMode) {
  try {
    baselineRecords = readBaselineRecords(options.baselinePaths, environment, evaluationOptions);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error('A protected comparison cannot pass without comparable baselines.');
    console.error(
      `Create with: node benchmarks/regression.mjs --save --baseline ${options.baselinePaths[0]}`,
    );
    process.exit(2);
  }
}

// Keep --help, argument validation, and missing-baseline errors usable without
// installing the isolated legacy comparison tree. Load those dependencies only
// once a real benchmark run has passed the cheap preflight checks.
const { default: ndarray } = await import('ndarray');
const { default: ops } = await import('ndarray-ops');
const { default: nj } = await import('./numjs-numeric.cjs');

console.log('ndarx benchmark regression suite');
console.log(`Tier: ${tier}`);
console.log(`Regression threshold: ${options.threshold}%`);
console.log(`Samples per ndarx benchmark: ${options.samples}`);
console.log(`Threads: ${options.threads} [${threadPolicy.policy}]`);
if (!options.saveMode) {
  const list = options.baselinePaths.map((path) => `  - ${path}`).join('\n');
  console.log(`Comparing against ${options.baselinePaths.length} baseline(s):\n${list}`);
  if (options.gateMode) {
    console.log(
      `Gate diagnostics: within-run RSD <= ${options.rsdThreshold}%, MAD <= ${options.gateMadThreshold}% with at least ` +
      `${options.gateBaselineCount} baselines`,
    );
  }
}
console.log('');

// ---------------------------------------------------------------------------
// Shared benchmark fixtures
// ---------------------------------------------------------------------------

const n1m = 1_000_000;
const n10m = 10_000_000;

const ndA1m = ones([n1m]);
const ndB1m = ones([n1m]);
const ndA10m = ones([n10m]);
const ndM256 = ones([256, 256]);
const ndIdx100k = arange(100_000);
const ndTake1k = Array.from({ length: 1000 }, (_, i) => i);

const jsA1m = new Float64Array(n1m).fill(1);
const jsB1m = new Float64Array(n1m).fill(1);
const jsOut1m = new Float64Array(n1m);
const jsA10m = new Float64Array(n10m).fill(1);
const jsIdx100k = new Float64Array(100_000).map((_, i) => i);
const jsTakeOut1k = new Float64Array(1000);

const ndaA1m = ndarray(new Float64Array(n1m).fill(1), [n1m]);
const ndaB1m = ndarray(new Float64Array(n1m).fill(1), [n1m]);
const ndaOut1m = ndarray(new Float64Array(n1m), [n1m]);
const ndaA10m = new Float64Array(n10m).fill(1);

const njA1m = nj.ones([n1m]);
const njB1m = nj.ones([n1m]);
const njA10m = nj.ones([n10m]);

// ---------------------------------------------------------------------------
// Bench definitions
// ---------------------------------------------------------------------------

const benchmarks = [
  {
    name: 'add_1M',
    family: 'elementwise-allocation',
    run: {
      ndarx: () => add(ndA1m, ndB1m),
      plain_js: () => {
        for (let i = 0; i < n1m; i++) jsOut1m[i] = jsA1m[i] + jsB1m[i];
        return jsOut1m[0];
      },
      ndarray_ops: () => {
        ops.add(ndaOut1m, ndaA1m, ndaB1m);
        return ndaOut1m.data[0];
      },
      numjs: () => nj.add(njA1m, njB1m),
    },
  },
  {
    name: 'sumAll_10M',
    family: 'reduction',
    run: {
      ndarx: () => sum(ndA10m),
      plain_js: () => {
        let s = 0;
        for (let i = 0; i < n10m; i += 1) s += jsA10m[i];
        return s;
      },
      ndarray_ops: () => {
        let s = 0;
        for (let i = 0; i < ndaA10m.length; i += 1) s += ndaA10m[i];
        return s;
      },
      numjs: () => nj.sum(njA10m),
    },
  },
  {
    name: 'matmul_256x256',
    family: 'matrix-multiplication',
    run: {
      ndarx: () => matmul(ndM256, ndM256),
      plain_js: null,
      ndarray_ops: null,
      numjs: null,
    },
  },
  {
    name: 'shape_access_cached',
    family: 'metadata-access',
    run: {
      ndarx: () => ndA1m.shape,
      plain_js: () => jsA1m.length,
      ndarray_ops: () => ndaA1m.shape[0],
      numjs: null,
    },
  },
  {
    name: 'arange_1M',
    family: 'creation',
    run: {
      ndarx: () => arange(n1m),
      plain_js: null,
      ndarray_ops: null,
      numjs: null,
    },
  },
  {
    name: 'index_take_1K_100K',
    family: 'indexing',
    run: {
      ndarx: () => ndIdx100k.take(ndTake1k, 0),
      plain_js: () => {
        for (let i = 0; i < ndTake1k.length; i += 1) {
          jsTakeOut1k[i] = jsIdx100k[ndTake1k[i]];
        }
        return jsTakeOut1k[0];
      },
      ndarray_ops: null,
      numjs: null,
    },
  },
];

const results = {};

for (const benchDef of benchmarks) {
  const { name, family, run } = benchDef;
  console.log(`Running ${name}...`);

  const nd = benchMedian(run.ndarx, { minTimeMs: name.includes('10M') ? 1200 : 700 }, options.samples);
  const pj = run.plain_js ? bench(run.plain_js, { minTimeMs: 500 }) : null;
  const no = run.ndarray_ops ? bench(run.ndarray_ops, { minTimeMs: 500 }) : null;
  const njr = run.numjs ? bench(run.numjs, { minTimeMs: 500 }) : null;

  results[name] = {
    family,
    ndarx: nd,
    plain_js: pj ? { opsPerSec: pj.opsPerSec, meanMs: pj.meanMs } : null,
    ndarray_ops: no ? { opsPerSec: no.opsPerSec, meanMs: no.meanMs } : null,
    numjs: njr ? { opsPerSec: njr.opsPerSec, meanMs: njr.meanMs } : null,
  };

  const line = [
    `  ndarx=${nd.opsPerSec.toFixed(1)} ops/s (rsd=${nd.rsdPct.toFixed(1)}%)`,
    pj ? `plain_js=${pj.opsPerSec.toFixed(1)} (${ratio(nd.opsPerSec, pj.opsPerSec)?.toFixed(2)}x)` : null,
    no ? `ndarray_ops=${no.opsPerSec.toFixed(1)} (${ratio(nd.opsPerSec, no.opsPerSec)?.toFixed(2)}x)` : null,
    njr ? `numjs=${njr.opsPerSec.toFixed(1)} (${ratio(nd.opsPerSec, njr.opsPerSec)?.toFixed(2)}x)` : null,
  ].filter(Boolean).join(' | ');
  console.log(line);
}

const candidate = {
  schemaVersion: BENCHMARK_BASELINE_SCHEMA,
  observationId: randomUUID(),
  timestamp: new Date().toISOString(),
  environment,
  threshold: options.threshold,
  gateMode: false,
  samples: options.samples,
  threads: options.threads,
  results,
};

if (options.saveMode) {
  validateRegressionReport(candidate, 'new diagnostic baseline');
  const baselinePath = options.baselinePaths[0] ?? DEFAULT_BASELINE_PATH;
  writeJsonAtomically(baselinePath, candidate);
  console.log(`\nSaved baseline to ${baselinePath}`);
  process.exit(0);
}

try {
  const verdict = evaluateRegression(candidate, baselineRecords, evaluationOptions);
  printVerdict(verdict);
  process.exit(verdict.exitCode);
} catch (error) {
  console.error(`Invalid diagnostic evidence: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}
