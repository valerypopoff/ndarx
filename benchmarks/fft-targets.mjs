#!/usr/bin/env node

import { cpus } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const distEntry = join(root, 'dist', 'experimental.js');

if (!existsSync(distEntry)) {
  console.error(`Missing ${distEntry}. Run npm run build:ts first.`);
  process.exit(2);
}

const args = process.argv.slice(2);

function getArg(name, fallback = null) {
  const idx = args.indexOf(name);
  if (idx < 0) return fallback;
  return args[idx + 1] ?? fallback;
}

function hasFlag(name) {
  return args.includes(name);
}

const mode = String(getArg('--mode', 'candidate')).toLowerCase();
const outFile = getArg('--json', null);
const warmupMs = Number(getArg('--warmup-ms', '250'));
const measureMs = Number(getArg('--measure-ms', '900'));
const samples = Number(getArg('--samples', '9'));
const focus256Stability = hasFlag('--focus-256-stability');
const gcPerSample = hasFlag('--gc-per-sample');

if (mode !== 'baseline' && mode !== 'candidate') {
  console.error(`Invalid --mode: ${mode}. Expected baseline|candidate`);
  process.exit(2);
}
if (!Number.isFinite(warmupMs) || warmupMs <= 0) {
  console.error(`Invalid --warmup-ms: ${warmupMs}`);
  process.exit(2);
}
if (!Number.isFinite(measureMs) || measureMs <= 0) {
  console.error(`Invalid --measure-ms: ${measureMs}`);
  process.exit(2);
}
if (!Number.isInteger(samples) || samples <= 0) {
  console.error(`Invalid --samples: ${samples}`);
  process.exit(2);
}

if (typeof global.gc !== 'function') {
  console.error('global.gc is unavailable. Run with: node --expose-gc benchmarks/fft-targets.mjs ...');
  process.exit(2);
}

process.env.NDARX_FFT_TARGETS_MODE = mode;
if (!process.env.NDARX_FORCE_WASM && hasFlag('--force-wasm')) {
  process.env.NDARX_FORCE_WASM = '1';
}

const ndarx = await import(pathToFileURL(distEntry).href);
const { array, fft, rfft, tier, wasmTierFlavor } = ndarx;

function xorshift32(seed) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

function makeSignal(size, seed) {
  const rnd = xorshift32(seed);
  const out = new Array(size);
  for (let i = 0; i < size; i++) {
    const t = i / size;
    const base = Math.sin(2 * Math.PI * 3 * t) + 0.7 * Math.cos(2 * Math.PI * 9 * t);
    out[i] = base + (rnd() - 0.5) * 0.125;
  }
  return out;
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) return (sorted[mid - 1] + sorted[mid]) / 2;
  return sorted[mid];
}

function percentile(values, p) {
  const sorted = values.slice().sort((a, b) => a - b);
  if (!sorted.length) return NaN;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const t = idx - lo;
  return sorted[lo] * (1 - t) + sorted[hi] * t;
}

function mean(values) {
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function stddev(values) {
  if (values.length <= 1) return 0;
  const m = mean(values);
  const variance = values.reduce((acc, v) => {
    const d = v - m;
    return acc + d * d;
  }, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

function runSample(fn, targetMs) {
  let iterations = 0;
  const t0 = performance.now();
  const batch = 64;
  while (true) {
    for (let i = 0; i < batch; i++) {
      fn();
    }
    iterations += batch;
    if ((iterations & 1023) === 0 && performance.now() - t0 >= targetMs) {
      break;
    }
  }
  const elapsedMs = performance.now() - t0;
  const opsPerSec = iterations / (elapsedMs / 1000);
  return { iterations, elapsedMs, opsPerSec };
}

function benchCase(def) {
  const caseMeasureMs = focus256Stability && def.size === 256
    ? Math.max(measureMs * 2, 1600)
    : measureMs;
  const caseSamples = focus256Stability && def.size === 256
    ? Math.max(samples + 6, 15)
    : samples;

  if (typeof global.gc === 'function') global.gc();

  const warmupStop = performance.now() + warmupMs;
  while (performance.now() < warmupStop) {
    def.fn();
  }

  const rawSamples = [];
  for (let i = 0; i < caseSamples; i++) {
    if (gcPerSample && typeof global.gc === 'function') global.gc();
    rawSamples.push(runSample(def.fn, caseMeasureMs));
  }

  const ops = rawSamples.map((x) => x.opsPerSec);
  const opsMedian = median(ops);
  const opsP90 = percentile(ops, 0.9);
  const opsMean = mean(ops);
  const opsStd = stddev(ops);
  const rsdPct = opsMean > 0 ? (opsStd / opsMean) * 100 : 0;

  return {
    id: def.id,
    transform: def.transform,
    size: def.size,
    ops_per_sec: opsMedian,
    median_ops_per_sec: opsMedian,
    p90_ops_per_sec: opsP90,
    rsd_pct: rsdPct,
    measure_ms: caseMeasureMs,
    samples_count: caseSamples,
    samples: rawSamples,
  };
}

const sizes = [256, 1024, 4096];
const fftInputs = new Map();
for (const n of sizes) {
  fftInputs.set(n, array(makeSignal(n, 0xC0FFEE ^ n), [n], 'float64'));
}

const cases = [
  ...sizes.map((n) => ({
    id: `fft-${n}`,
    transform: 'fft',
    size: n,
    fn: () => {
      fft(fftInputs.get(n));
    },
  })),
  ...sizes.map((n) => ({
    id: `rfft-${n}`,
    transform: 'rfft',
    size: n,
    fn: () => {
      rfft(fftInputs.get(n));
    },
  })),
];

const startedAt = new Date().toISOString();
const results = [];
for (const c of cases) {
  const r = benchCase(c);
  results.push(r);
  console.log(`${r.id.padEnd(10)} median=${r.median_ops_per_sec.toFixed(1)} p90=${r.p90_ops_per_sec.toFixed(1)} rsd=${r.rsd_pct.toFixed(2)}%`);
}

const payload = {
  schema_version: 1,
  mode,
  timestamp: startedAt,
  benchmark: {
    warmup_ms: warmupMs,
    measure_ms: measureMs,
    samples,
    focus_256_stability: focus256Stability,
    gc_per_sample: gcPerSample,
  },
  metadata: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpu_model: cpus()?.[0]?.model ?? 'unknown',
    tier,
    wasm_tier_flavor: wasmTierFlavor ?? null,
    ndarx_force_wasm: process.env.NDARX_FORCE_WASM ?? null,
  },
  results,
};

if (outFile) {
  const abs = resolve(outFile);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`wrote ${abs}`);
}
