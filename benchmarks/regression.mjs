#!/usr/bin/env node
/**
 * Benchmark regression suite (P3-F).
 *
 * - Saves baseline to an explicit JSON file (schema 2).
 * - Compares current ndarx performance against one or more baselines.
 * - Supports a strict gate mode that rejects unstable baselines.
 * - Gate mode requires clean source/native/JavaScript identity, distinct
 *   observation IDs, and three independent observations by default.
 * - Fails when ndarx regresses beyond a noise-adjusted threshold.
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
  baselineMismatches,
  captureBenchmarkEnvironment,
} from './environment.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST_ENTRY = join(__dirname, '..', 'dist', 'index.js');
const DIST_LOADER = join(__dirname, '..', 'dist', 'loader.js');
const DEFAULT_BASELINE_PATH = join(__dirname, 'baseline.json');
const SUITE = 'ndarx-regression-v2';
const REPOSITORY_ROOT = join(__dirname, '..');
const FULL_SHA = /^[a-f0-9]{40}$/;
const OBSERVATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  --samples <n>                   Sample count (default: 3).
  --threshold <pct>               Absolute regression threshold in percent (default: 10).
  --threads <n|inherited>         Set all benchmark thread env vars (default: 1).
  --gate                          Enable controlled-gate semantics.
  --mad-threshold <pct>           Gate-only allowed baseline MAD percent (default: 5).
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
    samples: 3,
    threads: '1',
    gateMode: false,
    gateMadThreshold: 5,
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
    } else if (arg === '--threshold') {
      options.threshold = parsePositiveNumber(valueAfter(args, index, arg), '--threshold');
      index += 1;
    } else if (arg === '--samples') {
      options.samples = parsePositiveNumber(valueAfter(args, index, arg), '--samples', {
        integer: true,
        min: 1,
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
    } else if (arg === '--gate-baseline-count') {
      options.gateBaselineCount = parsePositiveNumber(
        valueAfter(args, index, arg),
        '--gate-baseline-count',
        { integer: true, min: 1 },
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
  if (!options.saveMode && options.gateMode && options.baselinePaths.length < options.gateBaselineCount) {
    throw new Error(
      `gate requires at least ${options.gateBaselineCount} baseline(s); ` +
      `received ${options.baselinePaths.length}.`,
    );
  }
  if (!options.saveMode && !Number.isFinite(options.threshold)) {
    throw new Error('invalid --threshold');
  }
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

function toNiceCaseName(name) {
  return name
    .replaceAll('_', ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2');
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((acc, x) => acc + x, 0) / values.length;
}

function stddev(values) {
  if (values.length <= 1) return 0;
  const m = mean(values);
  const variance = values.reduce((acc, x) => {
    const d = x - m;
    return acc + d * d;
  }, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

function medianAbsoluteDeviation(values, center) {
  if (values.length === 0) return 0;
  const reference = center === undefined ? median(values) : center;
  if (!Number.isFinite(reference) || reference === 0) return 0;
  const deviations = values.map((value) => Math.abs(value - reference));
  return median(deviations);
}

function madPercent(values, reference) {
  if (values.length === 0) return 0;
  return (medianAbsoluteDeviation(values, reference) / reference) * 100;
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

function pctChange(current, base) {
  if (!Number.isFinite(current) || !Number.isFinite(base) || base <= 0) return null;
  return ((current - base) / base) * 100;
}

function benchMedian(fn, options, sampleCount) {
  const runs = [];
  for (let i = 0; i < sampleCount; i += 1) {
    runs.push(bench(fn, options));
  }
  const opsSamples = runs.map((x) => x.opsPerSec);
  const meanSamples = runs.map((x) => x.meanMs);
  const opsMean = mean(opsSamples);
  const opsStd = stddev(opsSamples);
  const rsdPct = opsMean > 0 ? (opsStd / opsMean) * 100 : 0;
  return {
    opsPerSec: median(opsSamples),
    meanMs: median(meanSamples),
    rsdPct,
  };
}

function readBaselineRecords(paths, environment, { requireIdentity = false } = {}) {
  const records = [];
  const seenPaths = new Set();
  const seenObservationIds = new Set();
  let sharedBuildIdentity = null;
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
    const mismatches = baselineMismatches(baseline, environment);
    if (mismatches.length > 0) {
      const details = mismatches.map((line) => `  - ${line}`).join('\n');
      throw new Error(`baseline ${baselinePath} is not comparable:\n${details}`);
    }
    if (baseline.schemaVersion !== BENCHMARK_BASELINE_SCHEMA) {
      throw new Error(
        `${baselinePath} has schema ${baseline.schemaVersion ?? 'missing'}, expected ${BENCHMARK_BASELINE_SCHEMA}`,
      );
    }
    if (requireIdentity) {
      const baselineEnvironment = baseline.environment;
      if (!FULL_SHA.test(baselineEnvironment?.sourceRevision || '')) {
        throw new Error(`${baselinePath} is missing a clean source revision identity`);
      }
      if (baselineEnvironment.worktreeDirty !== false) {
        throw new Error(`${baselinePath} was not captured from a clean worktree`);
      }
      if (!FULL_SHA.test(baselineEnvironment.nativeBuildIdentity || '')) {
        throw new Error(`${baselinePath} is missing a native build identity`);
      }
      if (baselineEnvironment.nativeBuildIdentity !== baselineEnvironment.sourceRevision) {
        throw new Error(`${baselinePath} native build identity does not match its source revision`);
      }
      if (!FULL_SHA.test(baselineEnvironment.javascriptBuildIdentity || '')) {
        throw new Error(`${baselinePath} is missing a JavaScript build identity`);
      }
      if (baselineEnvironment.javascriptBuildIdentity !== baselineEnvironment.sourceRevision) {
        throw new Error(`${baselinePath} JavaScript build identity does not match its source revision`);
      }
      if (baselineEnvironment.bindingMatchesJavaScript !== true) {
        throw new Error(`${baselinePath} does not attest that native and JavaScript identities match`);
      }
      if (baselineEnvironment.sourceArtifactMatch !== true) {
        throw new Error(`${baselinePath} does not attest to a matching source/native artifact`);
      }
      if (!OBSERVATION_ID.test(baseline.observationId || '')) {
        throw new Error(`${baselinePath} is missing a unique observationId`);
      }
      if (seenObservationIds.has(baseline.observationId.toLowerCase())) {
        throw new Error(`${baselinePath} repeats an observationId from another baseline`);
      }
      seenObservationIds.add(baseline.observationId.toLowerCase());
      if (sharedBuildIdentity === null) {
        sharedBuildIdentity = baselineEnvironment.sourceRevision;
      } else if (baselineEnvironment.sourceRevision !== sharedBuildIdentity) {
        throw new Error(
          `${baselinePath} was captured from a different source/native build than the other gate baselines`,
        );
      }
    }
    records.push({ baselinePath, baseline });
  }
  return records;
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
  noiseAdjustment: 'threshold + max(candidate RSD, baseline RSD median)',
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
  ...captureBenchmarkEnvironment({ tier, suite: SUITE, policy: POLICY }),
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
    baselineRecords = readBaselineRecords(options.baselinePaths, environment, {
      requireIdentity: options.gateMode,
    });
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
      `Gate mode: baseline MAD <= ${options.gateMadThreshold}% with at least ` +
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
    ndarx: { opsPerSec: nd.opsPerSec, meanMs: nd.meanMs, rsdPct: nd.rsdPct },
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

if (options.saveMode) {
  const baseline = {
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

  const baselinePath = options.baselinePaths[0] ?? DEFAULT_BASELINE_PATH;
  writeJsonAtomically(baselinePath, baseline);
  console.log(`\nSaved baseline to ${baselinePath}`);
  process.exit(0);
}

function collectBaselineRows(caseName) {
  const rows = [];
  for (const { baseline, baselinePath } of baselineRecords) {
    const row = baseline.results?.[caseName];
    if (row?.ndarx && Number.isFinite(row.ndarx.opsPerSec)) {
      rows.push({ baselinePath, row });
      continue;
    }
    return { missing: true, baselinePath, row: null };
  }
  return { rows };
}

console.log(`\nComparing against baseline from ${baselineRecords.length} file(s)`);

let regressions = 0;
let improvements = 0;
let unchanged = 0;
let missingEvidence = 0;
let gateFailures = 0;

for (const [name, current] of Object.entries(results)) {
  const collection = collectBaselineRows(name);
  if (collection.missing) {
    console.error(
      `  ${name}: missing or invalid protected baseline result (${collection.baselinePath})`,
    );
    missingEvidence += 1;
    continue;
  }

  const rows = collection.rows.map((entry) => entry.row).filter(Boolean);
  if (!rows.length) {
    console.error(`  ${name}: missing protected baseline row`);
    missingEvidence += 1;
    continue;
  }

  if (rows.some((row) => row.family !== current.family)) {
    console.error(
      `  ${name}: workload family mismatch ` +
      `(${rows.map((row) => row.family ?? 'missing').join(', ')} != ${current.family})`,
    );
    missingEvidence += 1;
    continue;
  }

  const baselineValues = rows.map((row) => row.ndarx.opsPerSec);
  const baselineNoise = rows.map((row) => Number.isFinite(row.ndarx.rsdPct) ? row.ndarx.rsdPct : 0);
  const baselineAgg = median(baselineValues);
  if (!Number.isFinite(baselineAgg) || baselineAgg <= 0) {
    console.error(`  ${name}: non-finite baseline median`);
    missingEvidence += 1;
    continue;
  }

  const baselineMad = madPercent(baselineValues, baselineAgg);
  const baselineRsd = median(baselineNoise);
  const baselinePaths = collection.rows.map((entry) => entry.baselinePath);

  if (options.gateMode && baselineValues.length < options.gateBaselineCount) {
    console.error(
      `  ${name}: gate needs ${options.gateBaselineCount} baseline row(s) but found ${baselineValues.length}`,
    );
    missingEvidence += 1;
    continue;
  }
  if (options.gateMode && baselineMad > options.gateMadThreshold) {
    console.error(
      `  ${name}: baseline variability too high (` +
      `${baselineMad.toFixed(2)}% MAD across baselines > ${options.gateMadThreshold}%)`,
    );
    gateFailures += 1;
    continue;
  }

  const delta = pctChange(current.ndarx.opsPerSec, baselineAgg);
  if (delta === null) {
    console.error(`  ${name}: invalid numeric comparison`);
    missingEvidence += 1;
    continue;
  }

  const currentNoise = Number.isFinite(current.ndarx.rsdPct) ? current.ndarx.rsdPct : 0;
  const effectiveThreshold = options.threshold + Math.max(currentNoise, baselineRsd);
  const status = delta < -effectiveThreshold
    ? 'REGRESSED'
    : delta > effectiveThreshold
      ? 'IMPROVED'
      : 'UNCHANGED';

  if (status === 'REGRESSED') regressions += 1;
  else if (status === 'IMPROVED') improvements += 1;
  else unchanged += 1;

  console.log(
    `  ${name.padEnd(18)} ${delta >= 0 ? '+' : ''}${delta.toFixed(1)}% ${status} ` +
    `(${baselineAgg.toFixed(1)} -> ${current.ndarx.opsPerSec.toFixed(1)} ops/s, ` +
    `baselineMad=${baselineMad.toFixed(2)}%, threshold=${effectiveThreshold.toFixed(1)}%; ` +
    `families=${current.family}; baselines=${baselinePaths.length})`,
  );
}

console.log('');
console.log(
  `Summary: ${improvements} improved, ${regressions} regressed, ` +
  `${unchanged} unchanged, ${missingEvidence} missing evidence`,
);
if (options.gateMode) {
  console.log(`Gate stability checks: ${gateFailures} failed`);
}

if (missingEvidence > 0) {
  console.error(`\n${missingEvidence} benchmark(s) lacked comparable protected evidence.`);
  process.exit(2);
}
if (options.gateMode && gateFailures > 0) {
  console.error(`\n${gateFailures} baseline row(s) failed gate instability checks.`);
  process.exit(2);
}
if (regressions > 0) {
  console.log(`\n${regressions} benchmark(s) regressed more than ${options.threshold}%`);
  process.exit(1);
}

console.log('\nNo regressions detected');
process.exit(0);
