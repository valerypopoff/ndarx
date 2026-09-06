#!/usr/bin/env node

import { dirname, join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { performance } from 'perf_hooks';
import nj from './numjs-numeric.cjs';
import ndarray from 'ndarray';
import ops from 'ndarray-ops';
import {
  BENCHMARK_BASELINE_SCHEMA,
  baselineMismatches,
  captureBenchmarkEnvironment,
} from './environment.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST_ENTRY = join(__dirname, '..', 'dist', 'experimental.js');
const DEFAULT_BASELINE_PATH = join(__dirname, 'baseline.phase0.json');
const PERF_ARTIFACTS_DIR = join(__dirname, '..', 'docs', 'perf-artifacts');
const PHASE_SCORECARD_JSON = join(PERF_ARTIFACTS_DIR, 'phase0-scorecard.json');
const PHASE_SCORECARD_MD = join(PERF_ARTIFACTS_DIR, 'phase0-scorecard.md');

const args = process.argv.slice(2);
const forceWasm = args.includes('--force-wasm');
const saveMode = args.includes('--save');
const enforceFastest = !args.includes('--no-enforce-fastest');
const thresholdIdx = args.indexOf('--threshold');
const baselineIdx = args.indexOf('--baseline');
const winMarginIdx = args.indexOf('--win-margin');
const samplesIdx = args.indexOf('--samples');

const threshold = thresholdIdx >= 0 ? Number(args[thresholdIdx + 1]) : 10;
const baselinePath = baselineIdx >= 0 ? args[baselineIdx + 1] : DEFAULT_BASELINE_PATH;
const winMargin = winMarginIdx >= 0 ? Number(args[winMarginIdx + 1]) : 0.15;
const samples = samplesIdx >= 0
  ? Number(args[samplesIdx + 1])
  : 1;
const SUITE = 'ndarx-phase0-v2';
const POLICY = {
  samples,
  aggregation: 'median ops/s across samples',
  warmupMs: 100,
  timedWindowMs: '500 normally; 700 for 1M cases',
  competitorGate: enforceFastest ? `best competitor + ${(winMargin * 100).toFixed(0)}%` : 'disabled',
  workloadFamilies: [
    'creation',
    'copy',
    'elementwise',
    'reduction',
    'view-metadata',
    'indexing',
    'fft',
    'scan',
    'sorting',
    'concatenation',
  ],
};

if (!Number.isFinite(threshold) || threshold < 0) {
  console.error(`Invalid threshold: ${args[thresholdIdx + 1]}`);
  process.exit(2);
}

function writePhaseScorecard({
  tierValue,
  forceWasmValue,
  thresholdValue,
  winMarginValue,
  sampleCount,
  baselineFile,
  resultsMap,
  baselineObj,
}) {
  const requiredRows = [
    'array_from_js_1K',
    'copy_1K',
    'add_alloc_1M',
    'add_prealloc_100K',
    'sum_1M',
    'reshape_10K',
    'indexing_ellipsis_0',
    'fft_1024',
    'cumsum_1M',
    'sort_1M',
    'concatenate_2x100K',
  ];

  const protectedRows = [
    'add_prealloc_100K',
    'sum_1M',
    'reshape_10K',
    'indexing_ellipsis_0',
    'fft_1024',
    'add_alloc_1M',
    'cumsum_1M',
    'sort_1M',
    'concatenate_2x100K',
  ];

  const metadataMismatches = baselineObj ? baselineMismatches(baselineObj, environment) : ['baseline missing'];
  const baselineComparable = metadataMismatches.length === 0;

  const rows = requiredRows.map((name) => {
    const candidate = resultsMap[name]?.ndarx?.opsPerSec ?? null;
    const baseline = baselineComparable
      ? (baselineObj?.results?.[name]?.ndarx?.opsPerSec ?? null)
      : null;
    const deltaPct = pctChange(candidate, baseline);
    return {
      name,
      baselineOpsPerSec: baseline,
      candidateOpsPerSec: candidate,
      deltaPct,
      hasBaseline: Number.isFinite(baseline),
    };
  });

  const guardRows = rows
    .filter((row) => protectedRows.includes(row.name))
    .map((row) => ({
      ...row,
      regressedOver5Pct: typeof row.deltaPct === 'number' ? row.deltaPct < -5 : false,
    }));

  const guardFailures = guardRows.filter(
    (row) => !row.hasBaseline || row.regressedOver5Pct,
  ).length;

  const artifact = {
    phase: 0,
    timestamp: new Date().toISOString(),
    tier: tierValue,
    forceWasm: forceWasmValue,
    thresholdPct: thresholdValue,
    winMarginPct: winMarginValue * 100,
    samples: sampleCount,
    baselinePath: baselineFile,
    baselineComparable,
    metadataMismatches,
    rows,
    guard: {
      protectedRows,
      maxAllowedRegressionPct: 5,
      failures: guardFailures,
      pass: baselineComparable && guardFailures === 0,
    },
  };

  mkdirSync(PERF_ARTIFACTS_DIR, { recursive: true });
  writeFileSync(PHASE_SCORECARD_JSON, `${JSON.stringify(artifact, null, 2)}\n`);

  const lines = [
    '# Phase 0 Scorecard',
    '',
    `- Tier: ${tierValue}`,
    `- force-wasm: ${forceWasmValue ? 'on' : 'off'}`,
    `- Samples: ${sampleCount}`,
    `- Baseline: ${baselineFile}`,
    `- Guard pass: ${artifact.guard.pass ? 'YES' : 'NO'} (${artifact.guard.failures} failures)` ,
    '',
    '| Row | Baseline ops/s | Candidate ops/s | Delta |',
    '| --- | ---: | ---: | ---: |',
    ...rows.map((row) => {
      const b = Number.isFinite(row.baselineOpsPerSec) ? row.baselineOpsPerSec.toFixed(1) : 'n/a';
      const c = Number.isFinite(row.candidateOpsPerSec) ? row.candidateOpsPerSec.toFixed(1) : 'n/a';
      const d = typeof row.deltaPct === 'number' ? `${row.deltaPct >= 0 ? '+' : ''}${row.deltaPct.toFixed(1)}%` : 'n/a';
      return `| ${row.name} | ${b} | ${c} | ${d} |`;
    }),
    '',
  ];
  writeFileSync(PHASE_SCORECARD_MD, `${lines.join('\n')}\n`);
  return artifact;
}
if (!Number.isFinite(winMargin) || winMargin < 0) {
  console.error(`Invalid --win-margin: ${args[winMarginIdx + 1]}`);
  process.exit(2);
}
if (!Number.isInteger(samples) || samples <= 0) {
  console.error(`Invalid --samples: ${args[samplesIdx + 1]}`);
  process.exit(2);
}
if (!existsSync(DIST_ENTRY)) {
  console.error(`Missing ${DIST_ENTRY}. Run npm run build:ts first.`);
  process.exit(2);
}

if (forceWasm) {
  process.env.NDARX_FORCE_WASM = '1';
}

const ndarx = await import(pathToFileURL(DIST_ENTRY).href);
const {
  tier,
  array,
  arange,
  add,
  sum,
  fft,
  cumsum,
  sort,
  concatenate,
} = ndarx;
const environment = await captureBenchmarkEnvironment({ tier, suite: SUITE, policy: POLICY });
let comparisonBaseline = null;

if (!saveMode) {
  if (!existsSync(baselinePath)) {
    console.error(`No baseline found at ${baselinePath}.`);
    console.error('The quarantined Phase-0 comparison cannot pass without explicit evidence.');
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
    for (const mismatch of mismatches) console.error(`  - ${mismatch}`);
    console.error('Comparison failed; it was not skipped or counted as a pass.');
    process.exit(2);
  }
}

function bench(fn, { minTimeMs = 450, warmupMs = 100 } = {}) {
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
  return {
    opsPerSec: iterations / (elapsed / 1000),
    meanMs: elapsed / Math.max(1, iterations),
  };
}

function ratio(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return null;
  return a / b;
}

function median(values) {
  const sorted = values
    .filter((v) => Number.isFinite(v))
    .slice()
    .sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

function benchMedian(fn, options) {
  const runs = [];
  for (let i = 0; i < samples; i++) {
    runs.push(bench(fn, options));
  }
  const opsPerSec = median(runs.map((r) => r.opsPerSec));
  const meanMs = median(runs.map((r) => r.meanMs));
  return { opsPerSec, meanMs, runs };
}

function pctChange(current, base) {
  if (!Number.isFinite(current) || !Number.isFinite(base) || base <= 0) return null;
  return ((current - base) / base) * 100;
}

function bestCompetitor(row) {
  const candidates = ['plain_js', 'ndarray_ops', 'numjs']
    .map((name) => ({ name, value: row[name]?.opsPerSec ?? null }))
    .filter((x) => Number.isFinite(x.value));
  if (!candidates.length) return null;
  return candidates.reduce((best, cur) => (cur.value > best.value ? cur : best));
}

console.log('ndarx phase-0 performance gate');
console.log(`Tier: ${tier}`);
console.log(`force-wasm: ${forceWasm ? 'on' : 'off'}`);
console.log(`Regression threshold: ${threshold}%`);
console.log(`Fastest gate: ${enforceFastest ? `enabled (margin ${(winMargin * 100).toFixed(0)}%)` : 'disabled'}`);
console.log(`Samples per benchmark: ${samples}`);
console.log('');

const data1k = Array.from({ length: 1000 }, (_, i) => i);
const ndData1k = data1k;
const ndCopy1k = arange(1000);
const ndAddA1m = arange(1_000_000);
const ndAddB1m = arange(1_000_000);
const ndAddA100k = arange(100_000);
const ndAddB100k = arange(100_000);
const ndAddOut100k = arange(100_000);
const ndSum1m = arange(1_000_000);
const ndReshape10k = arange(10_000);
const ndIndexingBase = arange(100_000).reshape([1000, 100]);
const ndFft1024 = arange(1024);
const ndCum1m = arange(1_000_000);
const ndSort1m = arange(1_000_000);
const ndConA100k = arange(100_000);
const ndConB100k = arange(100_000);

const njData1k = data1k;
const njCopy1k = nj.arange(1000);
const njAddA1m = nj.arange(1_000_000);
const njAddB1m = nj.arange(1_000_000);
const njConA100k = nj.arange(100_000);
const njConB100k = nj.arange(100_000);

const rawAddA1m = new Float64Array(1_000_000);
const rawAddB1m = new Float64Array(1_000_000);
for (let i = 0; i < rawAddA1m.length; i++) {
  rawAddA1m[i] = i;
  rawAddB1m[i] = i + 1;
}
const rawAddOut1m = new Float64Array(1_000_000);

const rawCum1m = new Float64Array(1_000_000);
for (let i = 0; i < rawCum1m.length; i++) rawCum1m[i] = i;
const rawCumOut1m = new Float64Array(1_000_000);

const rawSort1m = new Float64Array(1_000_000);
for (let i = 0; i < rawSort1m.length; i++) rawSort1m[i] = rawSort1m.length - i;

const rawConA100k = new Float64Array(100_000);
const rawConB100k = new Float64Array(100_000);
for (let i = 0; i < 100_000; i++) {
  rawConA100k[i] = i;
  rawConB100k[i] = i + 1;
}

const ndaAddA1m = ndarray(rawAddA1m, [rawAddA1m.length]);
const ndaAddB1m = ndarray(rawAddB1m, [rawAddB1m.length]);
const ndaAddOut1m = ndarray(new Float64Array(rawAddA1m.length), [rawAddA1m.length]);

const benchmarks = [
  {
    name: 'array_from_js_1K',
    family: 'creation',
    run: {
      ndarx: () => array(ndData1k, [1000]),
      plain_js: null,
      ndarray_ops: null,
      numjs: () => nj.array(njData1k),
    },
  },
  {
    name: 'copy_1K',
    family: 'copy',
    run: {
      ndarx: () => ndCopy1k.copy(),
      plain_js: null,
      ndarray_ops: null,
      numjs: () => njCopy1k.clone(),
    },
  },
  {
    name: 'add_alloc_1M',
    family: 'elementwise',
    run: {
      ndarx: () => add(ndAddA1m, ndAddB1m),
      plain_js: () => {
        for (let i = 0; i < rawAddOut1m.length; i++) rawAddOut1m[i] = rawAddA1m[i] + rawAddB1m[i];
        return rawAddOut1m[0];
      },
      ndarray_ops: () => {
        ops.add(ndaAddOut1m, ndaAddA1m, ndaAddB1m);
        return ndaAddOut1m.data[0];
      },
      numjs: () => nj.add(njAddA1m, njAddB1m),
    },
  },
  {
    name: 'add_prealloc_100K',
    family: 'elementwise',
    run: {
      ndarx: () => add(ndAddA100k, ndAddB100k, { out: ndAddOut100k }),
      plain_js: null,
      ndarray_ops: null,
      numjs: null,
    },
  },
  {
    name: 'sum_1M',
    family: 'reduction',
    run: {
      ndarx: () => sum(ndSum1m),
      plain_js: null,
      ndarray_ops: null,
      numjs: null,
    },
  },
  {
    name: 'reshape_10K',
    family: 'view-metadata',
    run: {
      ndarx: () => ndReshape10k.reshape([100, 100]),
      plain_js: null,
      ndarray_ops: null,
      numjs: null,
    },
  },
  {
    name: 'indexing_ellipsis_0',
    family: 'indexing',
    run: {
      ndarx: () => ndIndexingBase.getItem('...,0'),
      plain_js: null,
      ndarray_ops: null,
      numjs: null,
    },
  },
  {
    name: 'fft_1024',
    family: 'fft',
    run: {
      ndarx: () => fft(ndFft1024),
      plain_js: null,
      ndarray_ops: null,
      numjs: null,
    },
  },
  {
    name: 'cumsum_1M',
    family: 'scan',
    run: {
      ndarx: () => cumsum(ndCum1m),
      plain_js: () => {
        rawCumOut1m[0] = rawCum1m[0];
        for (let i = 1; i < rawCum1m.length; i++) rawCumOut1m[i] = rawCumOut1m[i - 1] + rawCum1m[i];
        return rawCumOut1m[0];
      },
      ndarray_ops: null,
      numjs: null,
    },
  },
  {
    name: 'sort_1M',
    family: 'sorting',
    run: {
      ndarx: () => sort(ndSort1m),
      plain_js: () => Float64Array.from(rawSort1m).sort(),
      ndarray_ops: null,
      numjs: null,
    },
  },
  {
    name: 'concatenate_2x100K',
    family: 'concatenation',
    run: {
      ndarx: () => concatenate([ndConA100k, ndConB100k]),
      plain_js: () => {
        const out = new Float64Array(rawConA100k.length + rawConB100k.length);
        out.set(rawConA100k, 0);
        out.set(rawConB100k, rawConA100k.length);
        return out;
      },
      ndarray_ops: null,
      numjs: () => nj.concatenate([njConA100k, njConB100k]),
    },
  },
];

const results = {};
let fastestFailures = 0;

for (const benchDef of benchmarks) {
  const { name, family, run } = benchDef;
  console.log(`Running ${name}...`);
  const nd = benchMedian(run.ndarx, { minTimeMs: name.includes('1M') ? 700 : 500 });
  const pj = run.plain_js ? benchMedian(run.plain_js, { minTimeMs: 450 }) : null;
  const no = run.ndarray_ops ? benchMedian(run.ndarray_ops, { minTimeMs: 450 }) : null;
  const njr = run.numjs ? benchMedian(run.numjs, { minTimeMs: 450 }) : null;

  results[name] = {
    family,
    ndarx: { opsPerSec: nd.opsPerSec, meanMs: nd.meanMs },
    plain_js: pj ? { opsPerSec: pj.opsPerSec, meanMs: pj.meanMs } : null,
    ndarray_ops: no ? { opsPerSec: no.opsPerSec, meanMs: no.meanMs } : null,
    numjs: njr ? { opsPerSec: njr.opsPerSec, meanMs: njr.meanMs } : null,
  };

  const row = results[name];
  const best = bestCompetitor(row);
  const ratioToBest = best ? ratio(nd.opsPerSec, best.value) : null;
  const gatePass = !best || !enforceFastest || (ratioToBest != null && ratioToBest >= (1 + winMargin));
  if (!gatePass) fastestFailures += 1;

  const line = [
    `  ndarx=${nd.opsPerSec.toFixed(1)} ops/s`,
    pj ? `plain_js=${pj.opsPerSec.toFixed(1)} (${ratio(nd.opsPerSec, pj.opsPerSec)?.toFixed(2)}x)` : null,
    no ? `ndarray_ops=${no.opsPerSec.toFixed(1)} (${ratio(nd.opsPerSec, no.opsPerSec)?.toFixed(2)}x)` : null,
    njr ? `numjs=${njr.opsPerSec.toFixed(1)} (${ratio(nd.opsPerSec, njr.opsPerSec)?.toFixed(2)}x)` : null,
    best ? `best=${best.name} (${best.value.toFixed(1)}), score=${(ratioToBest ?? 0).toFixed(2)}x` : null,
    gatePass ? 'PASS' : 'FAIL',
  ].filter(Boolean).join(' | ');
  console.log(line);
}

if (saveMode) {
  const baseline = {
    schemaVersion: BENCHMARK_BASELINE_SCHEMA,
    timestamp: new Date().toISOString(),
    environment,
    threshold,
    winMargin,
    results,
  };
  mkdirSync(dirname(baselinePath), { recursive: true });
  writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`\nSaved baseline to ${baselinePath}`);
  process.exit(0);
}

let regressions = 0;
let missingEvidence = 0;
const loadedBaseline = comparisonBaseline;
console.log(`\nComparing against baseline from ${loadedBaseline.timestamp}`);
for (const [name, current] of Object.entries(results)) {
  const base = loadedBaseline.results?.[name];
  if (!base?.ndarx || !Number.isFinite(base.ndarx.opsPerSec) || base.family !== current.family) {
    console.error(`  ${name}: missing, invalid, or wrong-family protected baseline result`);
    missingEvidence += 1;
    continue;
  }
  const delta = pctChange(current.ndarx.opsPerSec, base.ndarx.opsPerSec);
  if (delta == null) {
    missingEvidence += 1;
    continue;
  }
  const status = delta < -threshold ? 'REGRESSED' : delta > threshold ? 'IMPROVED' : 'UNCHANGED';
  if (status === 'REGRESSED') regressions += 1;
  console.log(`  ${name.padEnd(24)} ${delta >= 0 ? '+' : ''}${delta.toFixed(1)}% ${status}`);
}

const phaseScorecard = writePhaseScorecard({
  tierValue: tier,
  forceWasmValue: forceWasm,
  thresholdValue: threshold,
  winMarginValue: winMargin,
  sampleCount: samples,
  baselineFile: baselinePath,
  resultsMap: results,
  baselineObj: loadedBaseline,
});

console.log('');
console.log(`Fastest gate failures: ${fastestFailures}`);
console.log(`Regression failures: ${regressions}`);
console.log(`Missing baseline results: ${missingEvidence}`);

if (missingEvidence > 0) {
  console.error(`\nProtected comparison failed: ${missingEvidence} result(s) lack comparable evidence.`);
  process.exit(2);
}

if (enforceFastest && fastestFailures > 0) {
  console.log('\nPhase-0 fastest gate failed. ndarx must beat the best JS competitor by the configured margin.');
  process.exit(1);
}
if (regressions > 0) {
  console.log(`\nRegression gate failed (${regressions} cases over ${threshold}%).`);
  process.exit(1);
}

if (phaseScorecard?.guard?.failures > 0) {
  console.log(`\nProtected-row guard failed (${phaseScorecard.guard.failures} rows missing or regressed more than 5%).`);
  process.exit(1);
}

console.log('\nPhase-0 gate passed');
