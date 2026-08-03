#!/usr/bin/env node
/**
 * Benchmark regression suite (P3-F).
 *
 * - Saves baseline to benchmarks/baseline.json
 * - Compares current ndarx performance against baseline
 * - Fails when ndarx regresses more than threshold
 * - Reports relative speed vs plain JS, ndarray-ops, and numjs where available
 */

import { dirname, join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { performance } from 'perf_hooks';
import ndarray from 'ndarray';
import ops from 'ndarray-ops';
import nj from './numjs-numeric.cjs';
import {
  BENCHMARK_BASELINE_SCHEMA,
  BENCHMARK_THREAD_ENV_KEYS,
  baselineMismatches,
  captureBenchmarkEnvironment,
} from './environment.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_BASELINE_PATH = join(__dirname, 'baseline.json');
const DIST_ENTRY = join(__dirname, '..', 'dist', 'index.js');

const args = process.argv.slice(2);
const saveMode = args.includes('--save');
const thresholdIdx = args.indexOf('--threshold');
const baselineIdx = args.indexOf('--baseline');
const samplesIdx = args.indexOf('--samples');
const threadsIdx = args.indexOf('--threads');
const threshold = thresholdIdx >= 0 ? Number(args[thresholdIdx + 1]) : 10;
const baselinePath = baselineIdx >= 0 ? args[baselineIdx + 1] : DEFAULT_BASELINE_PATH;
const samples = samplesIdx >= 0 ? Number(args[samplesIdx + 1]) : 3;
const threads = threadsIdx >= 0 ? args[threadsIdx + 1] : '1';
const SUITE = 'ndarx-regression-v2';
const POLICY = {
  samples,
  aggregation: 'median ops/s across samples',
  noiseAdjustment: 'threshold + max(candidate RSD, baseline RSD)',
  warmupMs: 150,
  timedWindowMs: '700 normally; 1200 for 10M cases',
  threadMode: threads,
  workloadFamilies: [
    'elementwise-allocation',
    'reduction',
    'matrix-multiplication',
    'metadata-access',
    'creation',
    'indexing',
  ],
};

if (!Number.isFinite(threshold) || threshold < 0) {
  console.error(`Invalid threshold: ${args[thresholdIdx + 1]}`);
  process.exit(2);
}
if (!baselinePath) {
  console.error('Missing value after --baseline');
  process.exit(2);
}
if (!Number.isInteger(samples) || samples < 1) {
  console.error(`Invalid samples: ${args[samplesIdx + 1]}`);
  process.exit(2);
}
if (threads !== 'inherited' && (!/^\d+$/.test(threads) || Number(threads) < 1)) {
  console.error(`Invalid threads: ${threads}`);
  process.exit(2);
}
if (threads !== 'inherited') {
  for (const key of BENCHMARK_THREAD_ENV_KEYS) process.env[key] = threads;
}
const threadEnvironment = Object.fromEntries(
  BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, process.env[key] ?? 'unset']),
);
POLICY.threadPolicy = threads === 'inherited'
  ? `inherited:${BENCHMARK_THREAD_ENV_KEYS.map((key) => `${key}=${threadEnvironment[key]}`).join(';')}`
  : `fixed:${threads}`;
POLICY.threadEnvironment = threadEnvironment;

if (!existsSync(DIST_ENTRY)) {
  console.error(`Missing ${DIST_ENTRY}. Run \`npm run build:ts\` first.`);
  process.exit(2);
}

const ndarx = await import(pathToFileURL(DIST_ENTRY).href);
const {
  tier,
  ones,
  arange,
  add,
  matmul,
  sum,
} = ndarx;
const environment = captureBenchmarkEnvironment({ tier, suite: SUITE, policy: POLICY });
let comparisonBaseline = null;

if (!saveMode) {
  if (!existsSync(baselinePath)) {
    console.error(`No baseline found at ${baselinePath}.`);
    console.error('A protected comparison cannot pass without a baseline.');
    console.error(`Create a candidate deliberately with: node benchmarks/regression.mjs --save --baseline ${baselinePath}`);
    process.exit(2);
  }

  try {
    comparisonBaseline = JSON.parse(readFileSync(baselinePath, 'utf-8'));
  } catch (error) {
    console.error(`Cannot parse baseline ${baselinePath}: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }

  const mismatches = baselineMismatches(comparisonBaseline, environment);
  if (mismatches.length > 0) {
    console.error('Baseline is not comparable to this run:');
    for (const mismatch of mismatches) {
      console.error(`  - ${mismatch}`);
    }
    console.error('Comparison failed; it was not skipped or counted as a pass.');
    process.exit(2);
  }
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
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  return a / b;
}

function pctChange(current, base) {
  if (!Number.isFinite(current) || !Number.isFinite(base) || base === 0) return null;
  return ((current - base) / base) * 100;
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function mean(values) {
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

function benchMedian(fn, options, sampleCount) {
  const runs = [];
  for (let i = 0; i < sampleCount; i++) {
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

console.log('ndarx benchmark regression suite');
console.log(`Tier: ${tier}`);
console.log(`Regression threshold: ${threshold}%`);
console.log(`Samples per ndarx benchmark: ${samples}`);
console.log(`Threads: ${threads} [${POLICY.threadPolicy}]`);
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
        for (let i = 0; i < n10m; i++) s += jsA10m[i];
        return s;
      },
      ndarray_ops: () => {
        let s = 0;
        for (let i = 0; i < ndaA10m.length; i++) s += ndaA10m[i];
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
        for (let i = 0; i < ndTake1k.length; i++) {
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

  const nd = benchMedian(run.ndarx, { minTimeMs: name.includes('10M') ? 1200 : 700 }, samples);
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

if (saveMode) {
  const baseline = {
    schemaVersion: BENCHMARK_BASELINE_SCHEMA,
    timestamp: new Date().toISOString(),
    environment,
    threshold,
    results,
  };

  mkdirSync(dirname(baselinePath), { recursive: true });
  writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`\nSaved baseline to ${baselinePath}`);
  process.exit(0);
}

const baseline = comparisonBaseline;
console.log(`\nComparing against baseline from ${baseline.timestamp}`);

let regressions = 0;
let improvements = 0;
let unchanged = 0;
let missingEvidence = 0;

for (const [name, current] of Object.entries(results)) {
  const base = baseline.results?.[name];
  if (!base?.ndarx || !Number.isFinite(base.ndarx.opsPerSec)) {
    console.error(`  ${name}: missing or invalid protected baseline result`);
    missingEvidence += 1;
    continue;
  }
  if (base.family !== current.family) {
    console.error(`  ${name}: workload family mismatch (${base.family ?? 'missing'} != ${current.family})`);
    missingEvidence += 1;
    continue;
  }

  const delta = pctChange(current.ndarx.opsPerSec, base.ndarx.opsPerSec);
  if (delta === null) {
    console.error(`  ${name}: invalid numeric comparison`);
    missingEvidence += 1;
    continue;
  }

  const currentNoise = current.ndarx.rsdPct ?? 0;
  const baselineNoise = base.ndarx.rsdPct ?? 0;
  const effectiveThreshold = threshold + Math.max(currentNoise, baselineNoise);
  const status =
    delta < -effectiveThreshold
      ? 'REGRESSED'
      : delta > effectiveThreshold
        ? 'IMPROVED'
        : 'UNCHANGED';

  if (status === 'REGRESSED') regressions += 1;
  else if (status === 'IMPROVED') improvements += 1;
  else unchanged += 1;

  console.log(
    `  ${name.padEnd(18)} ${delta >= 0 ? '+' : ''}${delta.toFixed(1)}% ${status} ` +
    `(${base.ndarx.opsPerSec.toFixed(1)} -> ${current.ndarx.opsPerSec.toFixed(1)} ops/s, ` +
    `threshold=${effectiveThreshold.toFixed(1)}%)`,
  );
}

console.log('');
console.log(
  `Summary: ${improvements} improved, ${regressions} regressed, ${unchanged} unchanged, ` +
  `${missingEvidence} missing evidence`,
);

if (missingEvidence > 0) {
  console.error(`\n${missingEvidence} benchmark(s) lacked comparable protected evidence.`);
  process.exit(2);
}

if (regressions > 0) {
  console.log(`\n${regressions} benchmark(s) regressed more than ${threshold}%`);
  process.exit(1);
}

console.log('\nNo regressions detected');
process.exit(0);
