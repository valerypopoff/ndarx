#!/usr/bin/env node
/**
 * Broad NumPy name-and-analogue inventory with historical benchmark tables.
 *
 * Scans test files and the JS API surface to produce a strict compatibility
 * table (Implemented / Partial / Unsupported) for every high-usage NumPy API.
 *
 * Output: docs/compatibility-matrix.md  +  docs/compatibility-matrix.json
 *
 * Usage:
 *   node scripts/generate-compat-matrix.mjs
 *   node scripts/generate-compat-matrix.mjs --quiet --python-bin python
 *   node scripts/generate-compat-matrix.mjs --stable
 *   node scripts/generate-compat-matrix.mjs --stable --adaptive-rsd 5
 *   node scripts/generate-compat-matrix.mjs --profile local
 *   node scripts/generate-compat-matrix.mjs --inventory-only
 *   node scripts/generate-compat-matrix.mjs --inventory-only --check
 */

import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { buildOperationAlignedWinLossSummary } from '../benchmarks/comparison-schema.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');
const DOCS_DIR = join(ROOT, 'docs');
const TESTS_DIR = join(ROOT, 'tests');
const MATRIX_MD_PATH = join(DOCS_DIR, 'compatibility-matrix.md');
const MANUAL_NOTES_START = '<!-- MANUAL_NOTES_START -->';
const MANUAL_NOTES_END = '<!-- MANUAL_NOTES_END -->';
const require = createRequire(import.meta.url);
const benchmarkRequire = createRequire(join(ROOT, 'benchmarks', 'package.json'));
const CLI_ARGS = process.argv.slice(2);
const FAST_MODE = CLI_ARGS.includes('--fst') || CLI_ARGS.includes('--fast');
const STABLE_MODE = CLI_ARGS.includes('--stable');
const INVENTORY_ONLY = CLI_ARGS.includes('--inventory-only');
const CHECK_MODE = CLI_ARGS.includes('--check');
if (CHECK_MODE && !INVENTORY_ONLY) {
  throw new Error('--check requires --inventory-only; checking must not run benchmarks.');
}
const FORCE_ISOLATE_HARNESSES = CLI_ARGS.includes('--isolate-harnesses');
const FORCE_DISABLE_ISOLATE_HARNESSES = CLI_ARGS.includes('--no-isolate-harnesses');
const PROFILE_LOCAL_FLAG = CLI_ARGS.includes('--local');
const profileEq = CLI_ARGS.find((arg) => arg.startsWith('--profile='));
const profileIdx = CLI_ARGS.indexOf('--profile');
const BENCH_PROFILE_RAW = profileEq
  ? profileEq.slice('--profile='.length).trim().toLowerCase()
  : (profileIdx >= 0 ? String(CLI_ARGS[profileIdx + 1] || '').trim().toLowerCase() : '');
const BENCH_PROFILE = PROFILE_LOCAL_FLAG
  ? 'local'
  : (BENCH_PROFILE_RAW || 'full');
const LOCAL_PROFILE = BENCH_PROFILE === 'local';
const gcIntervalEq = CLI_ARGS.find((arg) => arg.startsWith('--gc-interval='));
const gcIntervalIdx = CLI_ARGS.indexOf('--gc-interval');
const ADAPTIVE_ROUNDS_FORCED_ON = CLI_ARGS.includes('--adaptive');
const ADAPTIVE_ROUNDS_FORCED_OFF = CLI_ARGS.includes('--no-adaptive');
const adaptiveRsdEq = CLI_ARGS.find((arg) => arg.startsWith('--adaptive-rsd='));
const adaptiveRsdIdx = CLI_ARGS.indexOf('--adaptive-rsd');
const HAS_ADAPTIVE_RSD = Boolean(adaptiveRsdEq || adaptiveRsdIdx >= 0);
const ADAPTIVE_RSD_RAW = adaptiveRsdEq
  ? adaptiveRsdEq.slice('--adaptive-rsd='.length).trim()
  : (adaptiveRsdIdx >= 0 ? String(CLI_ARGS[adaptiveRsdIdx + 1] || '').trim() : '');
const ADAPTIVE_RSD_REQUESTED = HAS_ADAPTIVE_RSD ? Number(ADAPTIVE_RSD_RAW) : null;
const workerEq = CLI_ARGS.find((arg) => arg.startsWith('--worker='));
const workerIdx = CLI_ARGS.indexOf('--worker');
const WORKER_KEY = workerEq
  ? workerEq.slice('--worker='.length).trim()
  : (workerIdx >= 0 ? String(CLI_ARGS[workerIdx + 1] || '').trim() : '');
const IS_WORKER_MODE = WORKER_KEY.length > 0;
const samplesIdx = CLI_ARGS.indexOf('--samples');
const benchIdx = CLI_ARGS.indexOf('--bench');
const sectionIdx = CLI_ARGS.indexOf('--section');
const pythonBinEq = CLI_ARGS.find((arg) => arg.startsWith('--python-bin='));
const pythonBinIdx = CLI_ARGS.indexOf('--python-bin');
const PYTHON_BIN = pythonBinEq
  ? pythonBinEq.slice('--python-bin='.length).trim()
  : (pythonBinIdx >= 0 ? String(CLI_ARGS[pythonBinIdx + 1] || '').trim() : 'python');
const REQUESTED_SAMPLES = samplesIdx >= 0 ? Number(CLI_ARGS[samplesIdx + 1]) : 5;
const BENCH_ROUNDS = FAST_MODE ? 1 : REQUESTED_SAMPLES;
const ADAPTIVE_ROUNDS_ENABLED = !FAST_MODE
  && (ADAPTIVE_ROUNDS_FORCED_ON || (STABLE_MODE && !ADAPTIVE_ROUNDS_FORCED_OFF));
const ADAPTIVE_MIN_ROUNDS = ADAPTIVE_ROUNDS_ENABLED ? Math.min(BENCH_ROUNDS, 3) : BENCH_ROUNDS;
const ADAPTIVE_RSD_TARGET = Number.isFinite(ADAPTIVE_RSD_REQUESTED)
  ? ADAPTIVE_RSD_REQUESTED
  : 6;
const ADAPTIVE_STREAK_REQUIRED = ADAPTIVE_ROUNDS_ENABLED ? Math.min(2, BENCH_ROUNDS) : 0;
const BENCH_SAMPLES = STABLE_MODE ? 5 : 1;
const STABLE_SAMPLE_RSD_TARGET = 6;
const STABLE_MAX_SAMPLES = 9;
const STABLE_MIN_SAMPLE_DURATION_MS = STABLE_MODE ? 50 : 10;
const STABLE_MAX_ADAPTIVE_EXTRA_MS = STABLE_MODE ? 400 : 0;
const MICRO_SAMPLE_REPEAT_COUNT = STABLE_MODE ? 5 : 2;
const MICRO_SAMPLE_REPS_MIN = 400;
const MICRO_SAMPLE_REPS_MAX = 2500;
const MICRO_SIZE_THRESHOLD = 1000;
const MIN_SAMPLE_DURATION_NS = STABLE_MIN_SAMPLE_DURATION_MS * 1_000_000;
const LOCAL_HEAVY_SIZE_THRESHOLD = 1_000_000;
const LOCAL_HEAVY_REPS_CAP = 2;
const LOCAL_HEAVY_MAX_SAMPLES = STABLE_MODE ? 2 : 1;
const LOCAL_LOW_REP_THRESHOLD = 3;
const LARGE_VECTOR_N = LOCAL_PROFILE ? 1_000_000 : 10_000_000;
const LARGE_VECTOR_LABEL = LOCAL_PROFILE ? '1M* (ops/s)' : '10M (ops/s)';
const ISOLATE_HARNESSES = FORCE_ISOLATE_HARNESSES;
const STABLE_GC_ENABLED = STABLE_MODE && !ISOLATE_HARNESSES;
const GC_INTERVAL_REQUESTED = gcIntervalEq
  ? Number(gcIntervalEq.slice('--gc-interval='.length).trim())
  : (gcIntervalIdx >= 0 ? Number(CLI_ARGS[gcIntervalIdx + 1]) : null);
const GC_INTERVAL = Number.isInteger(GC_INTERVAL_REQUESTED) && GC_INTERVAL_REQUESTED > 0
  ? GC_INTERVAL_REQUESTED
  : (STABLE_GC_ENABLED ? 8 : 0);
const STABLE_INTERLEAVE_BUDGET = STABLE_MODE ? 3 : Number.POSITIVE_INFINITY;
const STABLE_HEAVY_ISOLATED_KEYS = new Set(['numpy', 'ndarx', 'tfjs', 'mathjs']);
const FAST_MAX_BENCH_SIZE = 100_000;
const WORKER_MAX_OLD_SPACE_MB = 4096;
const WORKER_TIMEOUT_MS = 10 * 60 * 1000;
const PROGRESS_ENABLED = !IS_WORKER_MODE && !CLI_ARGS.includes('--quiet');
const VERBOSE_BENCH = CLI_ARGS.includes('--verbose');
const REQUESTED_BENCHES = benchIdx >= 0
  ? new Set(
    String(CLI_ARGS[benchIdx + 1] || '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  )
  : null;
const REQUESTED_SECTIONS = sectionIdx >= 0
  ? new Set(
    String(CLI_ARGS[sectionIdx + 1] || '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean),
  )
  : null;

function progress(message) {
  if (!PROGRESS_ENABLED) return;
  const ts = new Date().toISOString().slice(11, 19);
  console.error(`[compat ${ts}] ${message}`);
}

let gcCycleCalls = 0;
function runGcCycle(force = false) {
  if (!global.gc) return;
  if (force) {
    global.gc();
    if (STABLE_MODE) global.gc();
    return;
  }
  if (GC_INTERVAL <= 0) return;
  gcCycleCalls++;
  if (gcCycleCalls % GC_INTERVAL !== 0) return;
  global.gc();
  if (STABLE_MODE) global.gc();
}

function benchmarkProcessEnv() {
  if (!STABLE_MODE) return process.env;
  const env = { ...process.env };
  // Stabilize cross-runtime threading to reduce run-to-run benchmark jitter.
  if (!env.OMP_NUM_THREADS) env.OMP_NUM_THREADS = '1';
  if (!env.MKL_NUM_THREADS) env.MKL_NUM_THREADS = '1';
  if (!env.OPENBLAS_NUM_THREADS) env.OPENBLAS_NUM_THREADS = '1';
  if (!env.NUMEXPR_NUM_THREADS) env.NUMEXPR_NUM_THREADS = '1';
  if (!env.RAYON_NUM_THREADS) env.RAYON_NUM_THREADS = '1';
  return env;
}

function runFftJsBenchmarks() {
  try {
    let FFT;
    try { FFT = require('fft.js'); } catch { return { metrics: null, error: 'fft.js not installed' }; }

    // FFT parity baselines should benchmark fft.js on typed arrays (same data path ndarx targets).

    const safe = (fn) => { try { return fn(); } catch { return null; } };

    const benchFft = (n, reps) => safe(() => {
      const fftInst = new FFT(n);
      const input = new Float64Array(n * 2);
      const out = new Float64Array(n * 2);
      for (let i = 0; i < input.length; i++) input[i] = i;

      // Warmup
      return benchOpsPerSec(() => fftInst.transform(out, input), reps);
    });

    const benchRfft = (n, reps) => safe(() => {
      const fftInst = new FFT(n);
      const input = new Float64Array(n);
      for (let i = 0; i < n; i++) input[i] = i;
      const out = new Float64Array(n * 2);

      return benchOpsPerSec(() => fftInst.realTransform(out, input), reps);
    });

    const sections = [];

    sections.push({ key: 'fft', section: 'FFT', label: 'fft.js: FFT benchmarks', fn: () => ({
      fft256: benchFft(256, 500),
      fft1024: benchFft(1024, 150),
      fft4096: benchFft(4096, 40),
      rfft256: benchRfft(256, 500),
      rfft1024: benchRfft(1024, 150),
      rfft4096: benchRfft(4096, 40),
    })});

    const metrics = runSectionsShuffled(sections);

    return { metrics, error: null };
  } catch (err) {
    return { metrics: null, error: shortErr(err, 'fft.js benchmark harness failed') };
  }
}

function withProgress(label, fn) {
  const start = Date.now();
  progress(`${label}...`);
  const result = fn();
  const secs = ((Date.now() - start) / 1000).toFixed(1);
  progress(`${label} done (${secs}s)`);
  return result;
}

if (!Number.isInteger(REQUESTED_SAMPLES) || REQUESTED_SAMPLES <= 0) {
  console.error(`Invalid --samples: ${CLI_ARGS[samplesIdx + 1]}`);
  process.exit(2);
}

if (FAST_MODE && REQUESTED_SAMPLES !== 1) {
  progress(`Fast mode enabled: forcing --samples to 1 (ignoring requested value ${REQUESTED_SAMPLES}).`);
}

if (REQUESTED_BENCHES && REQUESTED_BENCHES.size === 0) {
  console.error('Invalid --bench: provide a comma-separated list like --bench ndarx,tfjs');
  process.exit(2);
}

if (REQUESTED_SECTIONS && REQUESTED_SECTIONS.size === 0) {
  console.error('Invalid --section: provide a comma-separated list like --section Ufuncs,FFT');
  process.exit(2);
}

if (!['full', 'local'].includes(BENCH_PROFILE)) {
  console.error(`Invalid --profile: ${BENCH_PROFILE}. Allowed: full, local`);
  process.exit(2);
}

if (!PYTHON_BIN) {
  console.error('Invalid --python-bin: provide an interpreter path/name, e.g. --python-bin python or --python-bin=C:\\Python312\\python.exe');
  process.exit(2);
}

if (workerIdx >= 0 && !WORKER_KEY) {
  console.error('Invalid --worker: provide a harness key, e.g. --worker ndarx');
  process.exit(2);
}

if (ADAPTIVE_ROUNDS_FORCED_ON && ADAPTIVE_ROUNDS_FORCED_OFF) {
  console.error('Invalid options: use either --adaptive or --no-adaptive, not both.');
  process.exit(2);
}

if (FORCE_ISOLATE_HARNESSES && FORCE_DISABLE_ISOLATE_HARNESSES) {
  console.error('Invalid options: use either --isolate-harnesses or --no-isolate-harnesses, not both.');
  process.exit(2);
}

if ((gcIntervalEq || gcIntervalIdx >= 0) && (!Number.isInteger(GC_INTERVAL_REQUESTED) || GC_INTERVAL_REQUESTED < 0)) {
  console.error(`Invalid --gc-interval: ${gcIntervalEq ? gcIntervalEq.slice('--gc-interval='.length).trim() : CLI_ARGS[gcIntervalIdx + 1]}`);
  process.exit(2);
}

if (HAS_ADAPTIVE_RSD && (!Number.isFinite(ADAPTIVE_RSD_REQUESTED) || ADAPTIVE_RSD_REQUESTED <= 0)) {
  console.error(`Invalid --adaptive-rsd: ${ADAPTIVE_RSD_RAW}`);
  process.exit(2);
}

if (!Number.isFinite(ADAPTIVE_RSD_TARGET) || ADAPTIVE_RSD_TARGET <= 0) {
  console.error(`Invalid adaptive RSD target: ${ADAPTIVE_RSD_TARGET}`);
  process.exit(2);
}

const ALL_BENCH_NAMES = ['ndarx', 'js', 'numjs', 'numpy', 'tfjs', 'mlMatrix', 'mathjs', 'fftjs'];
const ALL_BENCH_SECTIONS = [
  'Creation',
  'Array Manipulation',
  'Indexing',
  'Ufuncs',
  'Reductions',
  'Sorting',
  'Concatenation',
  'Linear Algebra',
  'Random',
  'FFT',
];
const HARNESS_SECTION_SUPPORT = {
  ndarx: new Set(ALL_BENCH_SECTIONS),
  js: new Set(['Ufuncs', 'Reductions', 'Sorting', 'Concatenation', 'Linear Algebra']),
  numjs: new Set(['Creation', 'Array Manipulation', 'Indexing', 'Ufuncs', 'Reductions', 'Sorting', 'Concatenation', 'Linear Algebra']),
  numpy: new Set(ALL_BENCH_SECTIONS),
  tfjs: new Set(['Creation', 'Ufuncs', 'Reductions', 'Linear Algebra', 'Random']),
  mlMatrix: new Set(['Linear Algebra']),
  mathjs: new Set(['Creation', 'Ufuncs', 'Reductions', 'Linear Algebra']),
  fftjs: new Set(['FFT']),
};
if (REQUESTED_BENCHES) {
  const invalid = Array.from(REQUESTED_BENCHES).filter((name) => !ALL_BENCH_NAMES.includes(name));
  if (invalid.length > 0) {
    console.error(`Invalid --bench value(s): ${invalid.join(', ')}. Allowed: ${ALL_BENCH_NAMES.join(', ')}`);
    process.exit(2);
  }
}

if (REQUESTED_SECTIONS) {
  const invalid = Array.from(REQUESTED_SECTIONS).filter((name) => !ALL_BENCH_SECTIONS.includes(name));
  if (invalid.length > 0) {
    console.error(`Invalid --section value(s): ${invalid.join(', ')}. Allowed: ${ALL_BENCH_SECTIONS.join(', ')}`);
    process.exit(2);
  }
}

if (IS_WORKER_MODE && !ALL_BENCH_NAMES.includes(WORKER_KEY)) {
  console.error(`Invalid --worker value: ${WORKER_KEY}. Allowed: ${ALL_BENCH_NAMES.join(', ')}`);
  process.exit(2);
}

function includeBenchSection(cat) {
  return !REQUESTED_SECTIONS || REQUESTED_SECTIONS.has(cat);
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }
  return arr;
}

function latinSquareHarnessOrder(harnesses, roundIndex) {
  if (!Array.isArray(harnesses) || harnesses.length <= 1) return Array.isArray(harnesses) ? harnesses.slice() : [];
  const n = harnesses.length;
  const offset = roundIndex % n;
  const rotated = harnesses.slice(offset).concat(harnesses.slice(0, offset));
  // Alternate direction each round so each harness appears in both early and late positions.
  return roundIndex % 2 === 1 ? rotated.slice().reverse() : rotated;
}

function runSectionBench(section, label, fn, init) {
  if (!includeBenchSection(section)) {
    progress(`${label} skipped (--section filter)`);
    return null;
  }
  const start = Date.now();
  if (typeof init === 'function') init();
  const result = fn();
  const secs = ((Date.now() - start) / 1000).toFixed(1);
  progress(`  ${section} done (${secs}s)`);
  return result;
}

/**
 * Run benchmark sections in random order to avoid systematic positional bias
 * (e.g. thermal throttling, background process spikes affecting later sections).
 * Takes an array of { key, section, label, fn, init? } and returns { [key]: result }.
 */
function runSectionsShuffled(sections) {
  const order = shuffle(sections.slice());
  const result = {};
  for (const { key, section, label, fn, init } of order) {
    result[key] = runSectionBench(section, label, fn, init);
  }
  return result;
}

function harnessMemoryWeight(key) {
  switch (key) {
    case 'ndarx': return 3;
    case 'tfjs': return 3;
    case 'mathjs': return 3;
    case 'js': return 2;
    case 'numjs': return 1;
    case 'mlMatrix': return 1;
    case 'fftjs': return 1;
    case 'numpy': return 0; // already isolated subprocess
    default: return 1;
  }
}

function buildHarnessBatches(harnesses, budget) {
  if (!Array.isArray(harnesses) || harnesses.length === 0) return [];
  if (!Number.isFinite(budget) || budget <= 0) return [harnesses.slice()];
  const batches = [];
  let current = [];
  let used = 0;
  for (const h of harnesses) {
    const w = Math.max(1, harnessMemoryWeight(h.key));
    if (current.length > 0 && used + w > budget) {
      batches.push(current);
      current = [];
      used = 0;
    }
    current.push(h);
    used += w;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

function shouldIsolateHarnessInStableGlobalMode(key) {
  if (key === 'numpy') return true;
  return STABLE_MODE && !ISOLATE_HARNESSES && STABLE_HEAVY_ISOLATED_KEYS.has(key);
}

let BENCH_PLAN_CAPTURE = null;

function beginBenchPlanCapture() {
  BENCH_PLAN_CAPTURE = { tasks: [], cleanups: [] };
}

function endBenchPlanCapture() {
  const capture = BENCH_PLAN_CAPTURE;
  BENCH_PLAN_CAPTURE = null;
  return capture;
}

function registerBenchPlanCleanup(fn) {
  if (!BENCH_PLAN_CAPTURE || typeof fn !== 'function') return;
  BENCH_PLAN_CAPTURE.cleanups.push(fn);
}

function benchToken(taskId) {
  return { __benchTaskId: taskId };
}

function isBenchToken(value) {
  return Boolean(
    value
    && typeof value === 'object'
    && !Array.isArray(value)
    && Number.isInteger(value.__benchTaskId),
  );
}

function collectBenchTokenPaths(node, prefix = [], out = []) {
  if (isBenchToken(node)) {
    out.push({ path: prefix, taskId: node.__benchTaskId });
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  for (const key of Object.keys(node)) {
    collectBenchTokenPaths(node[key], prefix.concat(key), out);
  }
  return out;
}

function setAtPath(root, path, value) {
  if (!root || !Array.isArray(path) || path.length === 0) return;
  let cur = root;
  for (let i = 0; i < path.length - 1; i++) {
    cur = cur[path[i]];
    if (!cur || typeof cur !== 'object') return;
  }
  cur[path[path.length - 1]] = value;
}

function aggregateMetricNode(values) {
  const numeric = values.filter((value) => typeof value === 'number' && Number.isFinite(value));
  if (numeric.length > 0) return benchTrimmedMean(numeric);

  const objectValues = values.filter((value) => value && typeof value === 'object' && !Array.isArray(value));
  if (objectValues.length === 0) return null;

  const keys = new Set();
  for (const obj of objectValues) {
    for (const key of Object.keys(obj)) keys.add(key);
  }

  const out = {};
  for (const key of keys) {
    out[key] = aggregateMetricNode(values.map((value) => (
      value && typeof value === 'object' && !Array.isArray(value) ? value[key] : null
    )));
  }
  return out;
}

function collectNumericMetricPaths(node, prefix = '', out = new Map()) {
  if (typeof node === 'number' && Number.isFinite(node)) {
    out.set(prefix, node);
    return out;
  }
  if (!node || typeof node !== 'object' || Array.isArray(node)) return out;
  for (const key of Object.keys(node)) {
    const nextPrefix = prefix ? `${prefix}.${key}` : key;
    collectNumericMetricPaths(node[key], nextPrefix, out);
  }
  return out;
}

function evaluateHarnessRoundStability(rounds) {
  if (!ADAPTIVE_ROUNDS_ENABLED) {
    return { stable: false, p90Rsd: null, metricCount: 0 };
  }
  const successful = rounds.filter((round) => round && !round.error && round.metrics && typeof round.metrics === 'object');
  if (successful.length < ADAPTIVE_MIN_ROUNDS) {
    return { stable: false, p90Rsd: null, metricCount: 0 };
  }

  const seriesByPath = new Map();
  for (const round of successful) {
    const flat = collectNumericMetricPaths(round.metrics);
    for (const [path, value] of flat.entries()) {
      if (!seriesByPath.has(path)) seriesByPath.set(path, []);
      seriesByPath.get(path).push(value);
    }
  }

  const rsds = [];
  for (const values of seriesByPath.values()) {
    if (values.length < ADAPTIVE_MIN_ROUNDS) continue;
    rsds.push(benchRsd(values));
  }
  if (rsds.length === 0) {
    return { stable: false, p90Rsd: null, metricCount: 0 };
  }

  const sorted = rsds.slice().sort((a, b) => a - b);
  const p90 = sorted[Math.floor((sorted.length - 1) * 0.9)];
  return {
    stable: p90 <= ADAPTIVE_RSD_TARGET,
    p90Rsd: p90,
    metricCount: rsds.length,
  };
}

function runSelectedBench(name, label, fn) {
  if (REQUESTED_BENCHES && !REQUESTED_BENCHES.has(name)) {
    progress(`Skipping ${label} (filtered by --bench)`);
    return { metrics: null, error: `benchmark skipped by --bench (${name})` };
  }
  return withProgress(label, fn);
}

function buildHarnessMetricPlan(name, label, fn) {
  if (REQUESTED_BENCHES && !REQUESTED_BENCHES.has(name)) {
    progress(`Skipping ${label} (filtered by --bench)`);
    return { kind: 'skipped', result: { metrics: null, error: `benchmark skipped by --bench (${name})` } };
  }
  const start = Date.now();
  progress(`${label} [planning metric tasks]...`);
  beginBenchPlanCapture();
  let result = null;
  let thrownError = null;
  try {
    result = fn();
  } catch (err) {
    thrownError = err;
  }
  const capture = endBenchPlanCapture();
  const secs = ((Date.now() - start) / 1000).toFixed(1);
  if (thrownError) {
    progress(`${label} [planning metric tasks] done (${secs}s)`);
    return { kind: 'result', result: { metrics: null, error: shortErr(thrownError, `${name} plan failed`) } };
  }
  if (!result || result.error || !result.metrics || typeof result.metrics !== 'object') {
    progress(`${label} [planning metric tasks] done (${secs}s)`);
    return { kind: 'result', result: result || { metrics: null, error: `${name} plan failed` } };
  }
  const taskRefs = collectBenchTokenPaths(result.metrics);
  progress(`${label} [planning metric tasks] done (${secs}s, tasks=${taskRefs.length})`);
  return {
    kind: 'plan',
    plan: {
      key: name,
      label,
      metrics: result.metrics,
      tasks: capture.tasks,
      taskRefs,
      cleanups: capture.cleanups || [],
    },
  };
}

function aggregateBenchmarkRounds(name, rounds) {
  const totalRounds = rounds.length;
  const errors = rounds
    .map((roundResult, idx) => roundResult?.error ? `r${idx + 1}: ${roundResult.error}` : null)
    .filter(Boolean);
  const metrics = aggregateMetricNode(rounds.map((roundResult) => roundResult?.metrics ?? null));

  const previewCount = Math.min(2, errors.length);
  const preview = errors.slice(0, previewCount).join('; ');
  const extra = errors.length > previewCount ? `; +${errors.length - previewCount} more` : '';
  if (!metrics && errors.length > 0) {
    return { metrics: null, error: `${name} failed in all rounds (${preview}${extra})` };
  }

  if (errors.length > 0) {
    progress(`  ${name}: ${errors.length}/${totalRounds} round(s) failed but using successful rounds for aggregation`);
    return { metrics, error: `${name} had ${errors.length}/${totalRounds} round error(s) (${preview}${extra})` };
  }

  return { metrics, error: null };
}

// ---------------------------------------------------------------------------
// 1. Define the NumPy API surface we track
// ---------------------------------------------------------------------------

/**
 * Each entry: { numpy, ndarx, status, category, testFiles, notes, similarity? }
 *   status: 'implemented' | 'partial' | 'unsupported'
 */
const COMPAT_ENTRIES = [
  // -- Constants --
  { numpy: 'np.pi', ndarx: 'pi', category: 'Constants', status: 'implemented', notes: 'Exported as NumPy-style constants.' },
  { numpy: 'np.e', ndarx: 'e', category: 'Constants', status: 'implemented', notes: 'Exported as NumPy-style constants.' },
  { numpy: 'np.euler_gamma', ndarx: 'euler_gamma', category: 'Constants', status: 'implemented', notes: 'Exported as NumPy-style constants.' },
  { numpy: 'np.inf', ndarx: 'inf', category: 'Constants', status: 'implemented', notes: 'Exported as NumPy-style constants.' },
  { numpy: 'np.nan', ndarx: 'nan', category: 'Constants', status: 'implemented', notes: 'Exported as NumPy-style constants.' },

  // -- Array Creation --
  { numpy: 'np.array', ndarx: 'array(data, dtype?)', category: 'Creation', status: 'implemented', notes: 'Nested & flat forms supported.' },
  { numpy: 'np.zeros', ndarx: 'zeros(shape, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.ones', ndarx: 'ones(shape, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.full', ndarx: 'full(shape, value, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.empty', ndarx: 'empty(shape, dtype?)', category: 'Creation', status: 'implemented', notes: 'Zero-filled for safety (see Deviations).' },
  { numpy: 'np.arange', ndarx: 'arange(start, stop?, step?, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.linspace', ndarx: 'linspace(start, stop, num?, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.eye', ndarx: 'eye(n, m?, k?, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.diag', ndarx: 'diag(a, k?)', category: 'Creation', status: 'implemented', notes: '1-D→2-D and 2-D→1-D.' },
  { numpy: 'np.diagflat', ndarx: 'diagflat(a, k?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.tri', ndarx: 'tri(n, m?, k?, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.tril', ndarx: 'tril(a, k?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.triu', ndarx: 'triu(a, k?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.zeros_like', ndarx: 'zerosLike(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.ones_like', ndarx: 'onesLike(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.empty_like', ndarx: 'emptyLike(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.full_like', ndarx: 'fullLike(a, value, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.tile', ndarx: 'tile(a, reps)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.repeat', ndarx: 'repeat(a, repeats, axis?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.meshgrid', ndarx: 'meshgrid(...xi)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.fromiter', ndarx: 'fromiter(iter, dtype?, count?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.frombuffer', ndarx: 'frombuffer(buffer, { dtype?, count?, offset? })', category: 'Creation', status: 'implemented', notes: 'NumPy-style defaults and options; returns 1-D array.' },
  { numpy: 'np.fromfile', ndarx: '—', category: 'Creation', status: 'unsupported', notes: 'No file-reading implementation. fromstring parses an in-memory string and is not a substitute for np.fromfile.' },
  { numpy: 'np.fromstring', ndarx: 'fromstring(str, { sep? })', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.fromfunction', ndarx: 'fromfunction(fn, shape, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.identity', ndarx: 'eye(n)', category: 'Creation', status: 'implemented', notes: 'Equivalent semantics via eye(n).', similarity: 'High: same behavior, different API name.' },
  { numpy: 'np.bmat', ndarx: '—', category: 'Creation', status: 'unsupported', notes: 'Matrix-construction helper is intentionally not provided with matrix-class semantics in ndarx (intentional deviation).' },
  { numpy: 'np.asarray', ndarx: 'asarray(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.asanyarray', ndarx: 'asanyarray(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.asarray_chkfinite', ndarx: 'asarray_chkfinite(a, dtype?)', category: 'Creation', status: 'implemented', notes: 'Related constructor that rejects NaN and infinite values; this inventory row is not parity evidence.' },
  { numpy: 'np.asmatrix', ndarx: '—', category: 'Creation', status: 'unsupported', notes: 'Matrix class semantics are intentionally not provided (intentional deviation).' },
  { numpy: 'np.ascontiguousarray', ndarx: 'ascontiguousarray(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.asfortranarray', ndarx: 'asfortranarray(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.require', ndarx: 'require(a, { dtype?, requirements? })', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.atleast_1d', ndarx: 'atleast_1d(...a)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.atleast_2d', ndarx: 'atleast_2d(...a)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.atleast_3d', ndarx: 'atleast_3d(...a)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.logspace', ndarx: 'logspace(start, stop, num?, endpoint?, base?, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.geomspace', ndarx: 'geomspace(start, stop, num?, endpoint?, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.indices', ndarx: 'indices(dimensions, dtype?, sparse?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.ix_', ndarx: 'ix_(...args)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.ogrid', ndarx: 'ogrid(...sliceSpecs)', category: 'Creation', status: 'implemented', notes: 'Slice specs use tuple or "start:stop:step" strings.' },
  { numpy: 'np.mgrid', ndarx: 'mgrid(...sliceSpecs)', category: 'Creation', status: 'implemented', notes: 'Slice specs use tuple or "start:stop:step" strings.' },
  { numpy: 'np.vander', ndarx: 'vander(x, N?, increasing?)', category: 'Creation', status: 'implemented', notes: '' },

  // -- Array Manipulation --
  { numpy: 'np.reshape', ndarx: 'reshape(a, shape)', category: 'Array Manipulation', status: 'implemented', notes: 'Also via a.reshape(shape).' },
  { numpy: 'np.ravel', ndarx: 'ravel(a)', category: 'Array Manipulation', status: 'implemented', notes: 'Returns 1-D array.' },
  { numpy: 'np.squeeze', ndarx: 'squeeze(a, axis?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.expand_dims', ndarx: 'expandDims(a, axis)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.swapaxes', ndarx: 'swapaxes(a, axis1, axis2)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.moveaxis', ndarx: 'moveaxis(a, source, destination)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.broadcast_to', ndarx: 'broadcastTo(a, shape)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.broadcast_arrays', ndarx: 'broadcastArrays(...arrays)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.broadcast', ndarx: 'broadcast(...arrays)', category: 'Array Manipulation', status: 'implemented', notes: 'Lightweight broadcast iterator object exposing shape and JS iteration over tuples.' },
  { numpy: 'np.broadcast_shapes', ndarx: 'broadcast_shapes(...shapes)', category: 'Array Manipulation', status: 'implemented', notes: 'Pure shape-only broadcast resolution helper following NumPy rules.' },
  { numpy: 'np.flip', ndarx: 'flip', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.fliplr', ndarx: 'fliplr', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.flipud', ndarx: 'flipud', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.rot90', ndarx: 'rot90(a, k?, axes?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.roll', ndarx: 'roll(a, shift, axis?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.transpose(a, axes?)', ndarx: 'transpose(a, axes?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.rollaxis', ndarx: 'rollaxis(a, axis, start?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.permute_dims', ndarx: 'permute_dims(a, axes?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.matrix_transpose', ndarx: 'matrix_transpose(a)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.copy', ndarx: 'a.copy()', category: 'Array Manipulation', status: 'implemented', notes: 'Equivalent copy semantics via ndarray method.' },
  { numpy: 'np.copyto', ndarx: 'copyto(dst, src, { casting?, where? })', category: 'Array Manipulation', status: 'implemented', notes: 'Broadcasted in-place copy with optional casting rule and where-mask.' },
  { numpy: 'np.delete', ndarx: 'delete(a, obj, axis?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.insert', ndarx: 'insert(a, obj, values, axis?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.append', ndarx: 'append(a, values, axis?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.resize', ndarx: 'resize(a, newShape)', category: 'Array Manipulation', status: 'implemented', notes: 'Resize follows NumPy-style repeat semantics.' },
  { numpy: 'np.trim_zeros', ndarx: 'trim_zeros(filt, trim?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.pad', ndarx: 'pad(a, pad_width, mode?, kwargs?)', category: 'Array Manipulation', status: 'implemented', notes: 'Supports constant, edge, and reflect modes.' },

  // -- Data Types --
  { numpy: 'np.dtype (14 core types)', ndarx: 'dtypes.*', category: 'Data Types', status: 'implemented', notes: 'bool, int8/16/32/64, uint8/16/32/64, float16/32/64, complex64/128.' },
  { numpy: 'np.intp', ndarx: 'intp', category: 'Data Types', status: 'implemented', notes: 'Mapped to int32 for JS runtime.' },
  { numpy: 'np.uintp', ndarx: 'uintp', category: 'Data Types', status: 'implemented', notes: 'Mapped to uint32 for JS runtime.' },
  { numpy: 'np.longdouble', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.clongdouble', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.bytes_', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Non-numeric dtype not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.str_', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Non-numeric dtype not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.void_', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Non-numeric dtype not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.object_', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Non-numeric dtype not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.datetime64', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'No datetime dtype. JS Date-based formatting and business-day helpers are separate intentional analogues.' },
  { numpy: 'np.timedelta64', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'No timedelta dtype. JS Date-based formatting and business-day helpers are separate intentional analogues.' },
  { numpy: 'Structured / record dtypes', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Not applicable to JS runtime (intentional deviation).' },
  { numpy: 'Subarray / flexible dtypes', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Not applicable to JS runtime (intentional deviation).' },
  { numpy: 'Endianness-aware dtype descriptors', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.can_cast', ndarx: 'can_cast', category: 'Data Types', status: 'implemented', notes: 'NumPy-style cast checks.' },
  { numpy: 'np.promote_types', ndarx: 'promote_types', category: 'Data Types', status: 'implemented', notes: 'NumPy-style type promotion rules.' },
  { numpy: 'np.result_type', ndarx: 'result_type', category: 'Data Types', status: 'implemented', notes: 'NumPy-style result type inference.' },
  { numpy: 'np.finfo', ndarx: 'finfo', category: 'Data Types', status: 'implemented', notes: 'Machine limits for float16/32/64.' },
  { numpy: 'np.iinfo', ndarx: 'iinfo', category: 'Data Types', status: 'implemented', notes: 'Machine limits for all integer types.' },
  { numpy: 'NEP 50 type promotion', ndarx: 'Automatic', category: 'Data Types', status: 'implemented', notes: 'Full NEP 50 including JS weak scalar rule.' },
  { numpy: 'ndarray.astype', ndarx: 'a.astype(dtype)', category: 'Data Types', status: 'implemented', notes: 'Saturating casts (see Deviations).' },

  // -- Array Properties --
  { numpy: 'np.shape', ndarx: 'a.shape', category: 'Properties', status: 'implemented', notes: 'Shape helper is available as ndarray property.' },
  { numpy: 'np.ndim', ndarx: 'a.ndim', category: 'Properties', status: 'implemented', notes: 'Dimension-count helper is available as ndarray property.' },
  { numpy: 'np.size', ndarx: 'a.size', category: 'Properties', status: 'implemented', notes: 'Element-count helper is available as ndarray property.' },
  { numpy: 'ndarray.shape', ndarx: 'a.shape', category: 'Properties', status: 'implemented', notes: '' },
  { numpy: 'ndarray.strides', ndarx: 'a.strides', category: 'Properties', status: 'implemented', notes: 'Element-based (not byte-based) in JS API.' },
  { numpy: 'ndarray.ndim', ndarx: 'a.ndim', category: 'Properties', status: 'implemented', notes: '' },
  { numpy: 'ndarray.size', ndarx: 'a.size', category: 'Properties', status: 'implemented', notes: '' },
  { numpy: 'ndarray.dtype', ndarx: 'a.dtype', category: 'Properties', status: 'implemented', notes: '' },
  { numpy: 'ndarray.nbytes', ndarx: 'a.nbytes', category: 'Properties', status: 'implemented', notes: '' },
  { numpy: 'ndarray.itemsize', ndarx: 'a.itemSize', category: 'Properties', status: 'implemented', notes: '' },
  { numpy: 'ndarray.real', ndarx: 'real_if_close(z)', category: 'Properties', status: 'implemented', notes: 'Via ComplexArray helper.' },
  { numpy: 'ndarray.imag', ndarx: 'angle(z)', category: 'Properties', status: 'implemented', notes: 'Via ComplexArray helper.' },
  { numpy: 'ndarray.base', ndarx: 'a.isView', category: 'Properties', status: 'implemented', notes: 'isView boolean; no base reference (intentional deviation).' },
  { numpy: 'ndarray.T', ndarx: 'a.T', category: 'Properties', status: 'implemented', notes: 'Always a view.' },

  // -- Array Methods --
  { numpy: 'ndarray.reshape', ndarx: 'a.reshape(shape)', category: 'Shape Manipulation', status: 'implemented', notes: 'View when C-contiguous, copy otherwise.' },
  { numpy: 'ndarray.transpose', ndarx: 'a.T / transpose(a)', category: 'Shape Manipulation', status: 'implemented', notes: '' },
  { numpy: 'ndarray.flatten', ndarx: 'a.flatten()', category: 'Shape Manipulation', status: 'implemented', notes: 'Always C-order copy.' },
  { numpy: 'ndarray.ravel', ndarx: 'ravel(a)', category: 'Shape Manipulation', status: 'implemented', notes: 'Free function form.' },
  { numpy: 'ndarray.squeeze', ndarx: 'squeeze(a, axis?)', category: 'Shape Manipulation', status: 'implemented', notes: 'Free function form.' },
  { numpy: 'ndarray.swapaxes', ndarx: 'swapaxes(a, ax1, ax2)', category: 'Shape Manipulation', status: 'implemented', notes: 'Free function form.' },
  { numpy: 'ndarray.copy', ndarx: 'a.copy()', category: 'Shape Manipulation', status: 'implemented', notes: '' },
  { numpy: 'ndarray.item', ndarx: 'a.item(indices)', category: 'Shape Manipulation', status: 'implemented', notes: '' },
  { numpy: 'ndarray.tolist', ndarx: 'a.tolist()', category: 'Shape Manipulation', status: 'implemented', notes: '' },
  { numpy: 'ndarray.flat', ndarx: 'a.flat', category: 'Shape Manipulation', status: 'implemented', notes: 'Read-only flat iterator property with JS iteration semantics.' },
  { numpy: 'ndarray.sort', ndarx: 'sort(a, { axis? })', category: 'Shape Manipulation', status: 'implemented', notes: 'Equivalent behavior is available via sort(...) free function.' },

  // -- Indexing --
  { numpy: 'a[i]  (integer)', ndarx: 'a.indexAxis(axis, i)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'a[start:stop:step]', ndarx: 'a.sliceAxis(axis, start, stop, step)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'a[i, j:k, ...]', ndarx: 'a.getItem("i, j:k, ...")', category: 'Indexing', status: 'implemented', notes: 'String-based and structured spec indexing.' },
  { numpy: 'np.newaxis', ndarx: 'newaxis', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'Ellipsis (...)', ndarx: 'ellipsis', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'a[bool_mask]', ndarx: 'a.booleanMask(mask)', category: 'Indexing', status: 'implemented', notes: 'Returns 1-D copy.' },
  { numpy: 'a[[0,2,4]]  (fancy)', ndarx: 'a.take(indices, axis)', category: 'Indexing', status: 'implemented', notes: 'Returns copy.' },
  { numpy: 'a[idx] = value', ndarx: 'a.setItemScalar / setSliceScalar / setSliceArray', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'a[mask] = value', ndarx: 'a.setBooleanMaskScalar(mask, v)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.take_along_axis', ndarx: 'takeAlongAxis', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.put_along_axis', ndarx: 'putAlongAxis', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.take', ndarx: 'take(a, indices, axis?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.nonzero', ndarx: 'nonzero(a)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.argwhere', ndarx: 'argwhere(a)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.flatnonzero', ndarx: 'flatnonzero(a)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.extract', ndarx: 'extract(condition, a)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.choose', ndarx: 'choose(a, choices, mode?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.compress', ndarx: 'compress(condition, a, axis?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.ravel_multi_index', ndarx: 'ravel_multi_index(multi_index, dims, mode?, order?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.unravel_index', ndarx: 'unravel_index(indices, dims, order?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.diag_indices', ndarx: 'diag_indices(n, ndim?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.diag_indices_from', ndarx: 'diag_indices_from(arr)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.mask_indices', ndarx: 'mask_indices(n, mask_func, k?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.tril_indices', ndarx: 'tril_indices(n, k?, m?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.tril_indices_from', ndarx: 'tril_indices_from(arr, k?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.triu_indices', ndarx: 'triu_indices(n, k?, m?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.triu_indices_from', ndarx: 'triu_indices_from(arr, k?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.place', ndarx: 'place(arr, mask, vals)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.put', ndarx: 'put(arr, ind, v, mode?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.putmask', ndarx: 'putmask(arr, mask, values)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.fill_diagonal', ndarx: 'fill_diagonal(a, val, wrap?)', category: 'Indexing', status: 'implemented', notes: '' },

  // -- Iteration --
  { numpy: 'np.nditer', ndarx: 'nditer(arrays, { order?, readonly? })', category: 'Iteration', status: 'implemented', notes: "Read-only iterator contract with 'C'/'F' order and JS iterator protocol." },
  { numpy: 'np.ndenumerate', ndarx: 'ndenumerate(a)', category: 'Iteration', status: 'implemented', notes: 'Yields [indexTuple, value] pairs in C-order.' },
  { numpy: 'np.ndindex', ndarx: 'ndindex(shape)', category: 'Iteration', status: 'implemented', notes: 'Generates index tuples for the provided shape in C-order.' },
  { numpy: 'np.nested_iters', ndarx: 'nested_iters(arrays, opts?)', category: 'Iteration', status: 'implemented', notes: 'Compatibility shim exposing outer iterator plus per-operand iterators.' },
  { numpy: 'np.flatiter', ndarx: 'flatiter(a)', category: 'Iteration', status: 'implemented', notes: 'Read-only flat iterator helper over array elements in C-order.' },
  { numpy: 'np.iterable', ndarx: 'iterable(x)', category: 'Iteration', status: 'implemented', notes: 'Returns whether input implements the JS iteration protocol.' },

  // -- Ufuncs (Elementwise) --
  { numpy: 'np.add', ndarx: 'add(a, b)', category: 'Ufuncs', status: 'implemented', notes: 'Broadcasting + out= support.' },
  { numpy: 'np.positive', ndarx: 'positive(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.reciprocal', ndarx: 'reciprocal(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.subtract', ndarx: 'subtract(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.multiply', ndarx: 'multiply(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.divide', ndarx: 'divide(a, b)', category: 'Ufuncs', status: 'implemented', notes: 'True division (always float result for int inputs).' },
  { numpy: 'np.power', ndarx: 'power(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.negative', ndarx: 'negative(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.abs', ndarx: 'abs(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.absolute', ndarx: 'abs(a)', category: 'Ufuncs', status: 'implemented', notes: 'Alias mapped to abs.' },
  { numpy: 'np.sqrt', ndarx: 'sqrt(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.square', ndarx: 'square(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.exp', ndarx: 'exp(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.log', ndarx: 'log(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.log2', ndarx: 'log2', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.log10', ndarx: 'log10', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.log1p', ndarx: 'log1p', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.expm1', ndarx: 'expm1', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.exp2', ndarx: 'exp2(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.logaddexp', ndarx: 'logaddexp(a, b)', category: 'Ufuncs', status: 'implemented', notes: 'Numerically stable log-sum-exp form.' },
  { numpy: 'np.logaddexp2', ndarx: 'logaddexp2(a, b)', category: 'Ufuncs', status: 'implemented', notes: 'Numerically stable base-2 log-sum-exp form.' },
  { numpy: 'np.equal', ndarx: 'equal', category: 'Ufuncs', status: 'implemented', notes: 'Returns bool dtype.' },
  { numpy: 'np.not_equal', ndarx: 'notEqual', category: 'Ufuncs', status: 'implemented', notes: 'Returns bool dtype.' },
  { numpy: 'np.less', ndarx: 'less', category: 'Ufuncs', status: 'implemented', notes: 'Returns bool dtype.' },
  { numpy: 'np.less_equal', ndarx: 'lessEqual', category: 'Ufuncs', status: 'implemented', notes: 'Returns bool dtype.' },
  { numpy: 'np.greater', ndarx: 'greater', category: 'Ufuncs', status: 'implemented', notes: 'Returns bool dtype.' },
  { numpy: 'np.greater_equal', ndarx: 'greaterEqual', category: 'Ufuncs', status: 'implemented', notes: 'Returns bool dtype.' },
  { numpy: 'np.where', ndarx: 'where_(cond, x, y)', category: 'Ufuncs', status: 'implemented', notes: 'Historical ndarx naming; where is not a JavaScript reserved word.' },
  { numpy: 'np.clip', ndarx: 'a.clip(min, max) / clipArray(a, min, max)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'out= parameter', ndarx: 'addInto / subtractInto / multiplyInto / divideInto', category: 'Ufuncs', status: 'implemented', notes: 'Also via add(a, b, { out }).' },
  { numpy: 'In-place +=, -=, *=, /=', ndarx: 'a.addInPlace(b) etc.', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.sin', ndarx: 'sin', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.cos', ndarx: 'cos', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.tan', ndarx: 'tan', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arcsin', ndarx: 'arcsin', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arccos', ndarx: 'arccos', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arctan', ndarx: 'arctan', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arctan2', ndarx: 'arctan2', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.sinh', ndarx: 'sinh', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.cosh', ndarx: 'cosh', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.tanh', ndarx: 'tanh', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arcsinh / np.asinh', ndarx: 'arcsinh(a) / asinh(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arccosh / np.acosh', ndarx: 'arccosh(a) / acosh(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arctanh / np.atanh', ndarx: 'arctanh(a) / atanh(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.isfinite', ndarx: 'isfinite', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.isnan', ndarx: 'isnan', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.isinf', ndarx: 'isinf', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.sign', ndarx: 'sign', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.signbit', ndarx: 'signbit', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.copysign', ndarx: 'copysign(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.frexp', ndarx: 'frexp(a)', category: 'Ufuncs', status: 'implemented', notes: 'Returns [mantissa, exponent] arrays.' },
  { numpy: 'np.ldexp', ndarx: 'ldexp(a, exp)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.nextafter', ndarx: 'nextafter(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.spacing', ndarx: 'spacing(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.gcd', ndarx: 'gcd(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.lcm', ndarx: 'lcm(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.fmod', ndarx: 'fmod', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.mod', ndarx: 'mod', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.remainder', ndarx: 'remainder', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.floor_divide', ndarx: 'floor_divide(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.float_power', ndarx: 'float_power(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.modf', ndarx: 'modf(a)', category: 'Ufuncs', status: 'implemented', notes: 'Returns [fractional, integral] arrays.' },
  { numpy: 'np.divmod', ndarx: 'divmod(a, b)', category: 'Ufuncs', status: 'implemented', notes: 'Returns [quotient, remainder] arrays.' },
  { numpy: 'np.floor', ndarx: 'floor', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.ceil', ndarx: 'ceil', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.round', ndarx: 'round', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.around', ndarx: 'round', category: 'Ufuncs', status: 'implemented', notes: 'Alias semantics are provided via round.' },
  { numpy: 'np.rint', ndarx: 'rint(a)', category: 'Ufuncs', status: 'implemented', notes: 'Rounds to nearest even for half-way cases.' },
  { numpy: 'np.fix', ndarx: 'fix(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.trunc', ndarx: 'trunc(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.maximum', ndarx: 'maximum', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.minimum', ndarx: 'minimum', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.fmax', ndarx: 'fmax', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.fmin', ndarx: 'fmin', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.heaviside', ndarx: 'heaviside(x1, x2)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.real', ndarx: 'real(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.imag', ndarx: 'imag(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.conj / np.conjugate', ndarx: 'conj(a) / conjugate(a)', category: 'Ufuncs', status: 'implemented', notes: '' },

  // -- Reductions --
  { numpy: 'np.sum', ndarx: 'sum(a, { axis?, keepdims? })', category: 'Reductions', status: 'implemented', notes: 'Multi-axis supported.' },
  { numpy: 'np.mean', ndarx: 'mean(a, { axis?, keepdims? })', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.min', ndarx: 'min(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.max', ndarx: 'max(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.prod', ndarx: 'prod(a, { axis?, keepdims? })', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.argmin', ndarx: 'argmin(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.argmax', ndarx: 'argmax(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.nansum', ndarx: 'nansum', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.nanmean', ndarx: 'nanmean', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.nanmin', ndarx: 'nanmin', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.nanmax', ndarx: 'nanmax', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.var', ndarx: 'variance(a, { ddof?, axis? })', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.std', ndarx: 'std(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.diff', ndarx: 'diff(a, { n?, axis? })', category: 'Reductions', status: 'implemented', notes: 'Successive floating differences without prepend or append.' },
  { numpy: 'np.cumsum', ndarx: 'cumsum(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.cumprod', ndarx: 'cumprod(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.count_nonzero', ndarx: 'countNonzero / countNonzeroWithAxis', category: 'Reductions', status: 'implemented', notes: 'Full + axis/keepdims via countNonzeroWithAxis.' },
  { numpy: 'np.ptp', ndarx: 'ptp / ptpWithAxis', category: 'Reductions', status: 'implemented', notes: 'Full + axis/keepdims via ptpWithAxis.' },
  { numpy: 'np.nanargmin', ndarx: 'nanargmin / nanargminWithAxis', category: 'Reductions', status: 'implemented', notes: 'Full + axis/keepdims support.' },
  { numpy: 'np.nanargmax', ndarx: 'nanargmaxWithAxis', category: 'Reductions', status: 'implemented', notes: 'Axis/keepdims support.' },
  { numpy: 'np.median', ndarx: 'median(a)', category: 'Reductions', status: 'implemented', notes: 'Full reduction only (no axis).' },
  { numpy: 'np.percentile', ndarx: 'percentile(a, q)', category: 'Reductions', status: 'implemented', notes: 'Supports axis parameter.' },
  { numpy: 'np.quantile', ndarx: 'quantile(a, q)', category: 'Reductions', status: 'implemented', notes: 'Supports axis parameter.' },
  { numpy: 'np.average', ndarx: 'average / averageWithAxis', category: 'Reductions', status: 'implemented', notes: 'Weighted average with axis support.' },
  { numpy: 'np.bincount', ndarx: 'bincount', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.digitize', ndarx: 'digitize', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.histogram2d', ndarx: 'histogram2d', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.histogramdd', ndarx: 'histogramdd', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.histogram', ndarx: 'histogram(a, bins?, range?)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.cov', ndarx: 'cov(m)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.corrcoef', ndarx: 'corrcoef(x)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.any', ndarx: 'any / anyWithAxis', category: 'Reductions', status: 'implemented', notes: 'Full + axis/keepdims support.' },
  { numpy: 'np.all', ndarx: 'all / allWithAxis', category: 'Reductions', status: 'implemented', notes: 'Full + axis/keepdims support.' },
  { numpy: 'np.nanmedian', ndarx: 'nanmedian(a, axis?)', category: 'Reductions', status: 'implemented', notes: 'NaN-aware median with axis support.' },
  { numpy: 'np.nanstd', ndarx: 'nanstd(a, { axis?, ddof?, keepdims?, out? })', category: 'Reductions', status: 'implemented', notes: 'NaN-aware std with ddof/axis support.' },
  { numpy: 'np.nanvar', ndarx: 'nanvar(a, { axis?, ddof?, keepdims?, out? })', category: 'Reductions', status: 'implemented', notes: 'NaN-aware variance with ddof/axis support.' },
  { numpy: 'np.nanpercentile', ndarx: 'nanpercentile(a, q, axis?)', category: 'Reductions', status: 'implemented', notes: 'NaN-aware percentile with axis support.' },
  { numpy: 'np.nanquantile', ndarx: 'nanquantile(a, q, axis?)', category: 'Reductions', status: 'implemented', notes: 'NaN-aware quantile with axis support.' },
  { numpy: 'np.nanprod', ndarx: 'nanprod(a, { axis?, keepdims?, out? })', category: 'Reductions', status: 'implemented', notes: 'Treats NaN as multiplicative identity.' },
  { numpy: 'np.nancumsum', ndarx: 'nancumsum(a, { axis?, out? })', category: 'Reductions', status: 'implemented', notes: 'Treats NaN as additive identity.' },
  { numpy: 'np.nancumprod', ndarx: 'nancumprod(a, { axis?, out? })', category: 'Reductions', status: 'implemented', notes: 'Treats NaN as multiplicative identity.' },
  { numpy: 'np.histogram_bin_edges', ndarx: 'histogram_bin_edges(a, bins?, range?)', category: 'Reductions', status: 'implemented', notes: 'Supports integer, explicit edge array, and common string strategies.' },

  // -- Sorting & Searching --
  { numpy: 'np.sort', ndarx: 'sort(a, { axis? })', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.argsort', ndarx: 'argsort(a, { axis? })', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.searchsorted', ndarx: 'searchsorted(a, v, side?)', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.unique', ndarx: 'unique(a) / uniqueWithIndices(a)', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.partition', ndarx: 'partition(a, kth)', category: 'Sorting', status: 'implemented', notes: 'Flattened 1-D partition.' },
  { numpy: 'np.argpartition', ndarx: 'argpartition(a, kth)', category: 'Sorting', status: 'implemented', notes: 'Flattened 1-D partition.' },
  { numpy: 'np.lexsort', ndarx: 'lexsort(keys)', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.sort_complex', ndarx: 'sortComplex(a)', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.unique(..., return_index/return_inverse/return_counts, axis)', ndarx: 'unique(a, { axis?, return_*? })', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.searchsorted(..., sorter=...)', ndarx: 'searchsorted(a, v, side?, sorter?)', category: 'Sorting', status: 'implemented', notes: '' },

  // -- Concatenation & Stacking --
  { numpy: 'np.concatenate', ndarx: 'concatenate(arrays, { axis? })', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.concat', ndarx: 'concatenate(arrays, { axis? })', category: 'Concatenation', status: 'implemented', notes: 'Equivalent behavior via concatenate helper.' },
  { numpy: 'np.stack', ndarx: 'stack(arrays, { axis? })', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.vstack', ndarx: 'vstack(arrays)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.hstack', ndarx: 'hstack(arrays)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.dstack', ndarx: 'dstack(arrays)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.column_stack', ndarx: 'columnStack(arrays)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.row_stack', ndarx: 'rowStack(arrays)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.split', ndarx: 'split(a, indices)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.array_split', ndarx: 'splitEqual(a, n)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.vsplit', ndarx: 'vsplit(a, n)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.hsplit', ndarx: 'hsplit(a, n)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.dsplit', ndarx: 'dsplit(a, indicesOrSections)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.unstack', ndarx: 'unstack(a, axis?)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.block', ndarx: 'block(arrays)', category: 'Concatenation', status: 'implemented', notes: 'Recursive nested list assembly.' },

  // -- Linear Algebra --
  { numpy: 'np.dot', ndarx: 'dot(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Full N-D dispatch.' },
  { numpy: 'np.matmul', ndarx: 'matmul(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Batched broadcast supported.' },
  { numpy: '@ operator', ndarx: 'matmul(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Batched broadcast supported.' },
  { numpy: 'np.linalg.solve', ndarx: 'linalg.solve(A, b)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.inv', ndarx: 'linalg.inv(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.det', ndarx: 'linalg.det(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.norm', ndarx: 'linalg.norm(a, ord?)', category: 'Linear Algebra', status: 'implemented', notes: '1-D: L2/L1/Inf. 2-D: Fro/1/Inf.' },
  { numpy: 'np.linalg.svd', ndarx: 'linalg.svd(A)', category: 'Linear Algebra', status: 'implemented', notes: 'Returns [U, S, Vh].' },
  { numpy: 'np.linalg.qr', ndarx: 'linalg.qr(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.cholesky', ndarx: 'linalg.cholesky(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.lstsq', ndarx: 'linalg.lstsq(A, b)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.pinv', ndarx: 'linalg.pinv(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.matrix_rank', ndarx: 'linalg.matrix_rank(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.eig', ndarx: 'linalg.eig(A)', category: 'Linear Algebra', status: 'implemented', notes: 'General real square matrices. Returns split real/imag.' },
  { numpy: 'np.linalg.eigh', ndarx: 'linalg.eigh(A)', category: 'Linear Algebra', status: 'implemented', notes: 'Delegates to eig for real symmetric matrices.' },
  { numpy: 'np.linalg.eigvals', ndarx: 'linalg.eigvals(A)', category: 'Linear Algebra', status: 'implemented', notes: 'Returns { real, imag }.' },
  { numpy: 'np.linalg.eigvalsh', ndarx: 'linalg.eigvalsh(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.multi_dot', ndarx: 'linalg.multiDot(arrays)', category: 'Linear Algebra', status: 'implemented', notes: 'Sequential chain (no optimization).' },
  { numpy: 'np.linalg.cond', ndarx: 'linalg.cond(A, p?)', category: 'Linear Algebra', status: 'implemented', notes: 'Default p=2 via SVD.' },
  { numpy: 'np.linalg.trace', ndarx: 'linalg.trace(A, offset?)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.diagonal', ndarx: 'linalg.diagonal(a, offset?)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.einsum', ndarx: 'einsum(equation, ...operands)', category: 'Linear Algebra', status: 'implemented', notes: 'Einstein summation with ellipsis support.' },
  { numpy: 'np.vdot', ndarx: 'vdot(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Flattened vector dot product.' },
  { numpy: 'np.inner', ndarx: 'inner(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Contracts over last dimensions.' },
  { numpy: 'np.outer', ndarx: 'outer(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Also available via linalg.outer(a, b).' },
  { numpy: 'np.tensordot', ndarx: 'tensordot(a, b, axes?)', category: 'Linear Algebra', status: 'implemented', notes: 'Also available via linalg.tensordot(a, b, axes?).' },
  { numpy: 'np.kron', ndarx: 'kron(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Also available via linalg.kron(a, b).' },
  { numpy: 'np.cross', ndarx: 'cross(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Also available via linalg.cross(a, b).' },
  { numpy: 'np.vecdot', ndarx: 'vecdot(a, b, axis?)', category: 'Linear Algebra', status: 'implemented', notes: 'Vector dot over selected axis.' },
  { numpy: 'np.matvec', ndarx: 'matvec(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Matrix-vector helper over matmul kernel.' },
  { numpy: 'np.vecmat', ndarx: 'vecmat(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Vector-matrix helper over matmul kernel.' },
  { numpy: 'np.einsum_path', ndarx: 'einsum_path(equation, ...operands)', category: 'Linear Algebra', status: 'implemented', notes: 'Greedy contraction-path summary helper.' },
  { numpy: 'np.linalg.slogdet', ndarx: 'linalg.slogdet(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.matrix_power', ndarx: 'linalg.matrix_power(A, n)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.tensorinv', ndarx: 'linalg.tensorinv(a, ind?)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.tensorsolve', ndarx: 'linalg.tensorsolve(a, b, axes?)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.matrix_norm', ndarx: 'linalg.matrix_norm(x, ord?)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.vector_norm', ndarx: 'norm(x, options?)', category: 'Linear Algebra', status: 'implemented', notes: 'Supported root covers Euclidean length over one axis or all values. Experimental linalg.vector_norm also accepts ord.' },
  { numpy: 'np.linalg.svdvals', ndarx: 'linalg.svdvals(a)', category: 'Linear Algebra', status: 'implemented', notes: '' },

  // -- Random --
  { numpy: 'np.random.seed', ndarx: 'random.seed(s)', category: 'Random', status: 'implemented', notes: 'Deterministic xorshift PRNG.', similarity: 'High: naming and primary parameters closely mirror NumPy.' },
  { numpy: 'np.random.rand', ndarx: 'random.rand(...shape)', category: 'Random', status: 'implemented', notes: '', similarity: 'High: naming and primary parameters closely mirror NumPy.' },
  { numpy: 'np.random.randn', ndarx: 'random.randn(...shape)', category: 'Random', status: 'implemented', notes: 'Box-Muller transform.', similarity: 'High: naming and primary parameters closely mirror NumPy.' },
  { numpy: 'np.random.randint', ndarx: 'random.randint(low, high?, shape?)', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.choice', ndarx: 'random.choice(a, size?, replace?, p?)', category: 'Random', status: 'implemented', notes: 'Weighted without replacement supported.' },
  { numpy: 'np.random.shuffle', ndarx: 'random.shuffle(a)', category: 'Random', status: 'implemented', notes: 'N-D shuffle along axis 0.' },
  { numpy: 'np.random.permutation', ndarx: 'random.permutation(x)', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.Generator', ndarx: 'Generator', category: 'Random', status: 'implemented', notes: 'Generator with random/standard_normal/integers/normal/uniform.' },
  { numpy: 'np.random.default_rng', ndarx: 'default_rng(seed?)', category: 'Random', status: 'implemented', notes: 'Generator constructor helper.' },
  { numpy: 'np.random.normal', ndarx: 'random.normal(loc?, scale?, shape?)', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.uniform', ndarx: 'random.uniform', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.binomial', ndarx: 'random.binomial', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.poisson', ndarx: 'random.poisson', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.beta', ndarx: 'random.beta', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.gamma', ndarx: 'random.gamma', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'Generator.choice(axis=..., shuffle=...)', ndarx: 'Generator.choice(a, size?, replace?, p?, axis?, shuffle?)', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'Generator.integers(dtype=..., endpoint=...)', ndarx: 'Generator.integers(low, high?, size?, { dtype?, endpoint? })', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'Generator.bytes', ndarx: 'Generator.bytes(length)', category: 'Random', status: 'implemented', notes: 'Returns Uint8Array bytes.' },
  { numpy: 'Generator.spawn', ndarx: 'Generator.spawn(n)', category: 'Random', status: 'implemented', notes: 'Spawns independent child generators.' },
  { numpy: 'Generator.permuted', ndarx: 'Generator.permuted(x, axis?)', category: 'Random', status: 'implemented', notes: 'Returns permuted copy along selected axis.' },
  { numpy: 'np.random.multivariate_normal', ndarx: 'random.multivariate_normal(mean, cov, size?)', category: 'Random', status: 'implemented', notes: 'Cholesky-based Gaussian sampling.' },
  { numpy: 'np.random.exponential', ndarx: 'random.exponential(scale?, size?)', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.standard_t', ndarx: 'random.standard_t(df, size?)', category: 'Random', status: 'implemented', notes: '' },

  // -- FFT --
  { numpy: 'np.fft.fft', ndarx: 'fft(a)', category: 'FFT', status: 'implemented', notes: 'Returns { real, imag }.' },
  { numpy: 'np.fft.ifft', ndarx: 'ifft(a)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.fft2', ndarx: 'fft2(a)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.rfft', ndarx: 'rfft(a)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.irfft', ndarx: 'irfft(a, n?)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.ifft2', ndarx: 'ifft2(a)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.fftn', ndarx: 'fftn(a, axes?)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.ifftn', ndarx: 'ifftn', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.rfftn', ndarx: 'rfftn', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.irfftn', ndarx: 'irfftn', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.fftfreq', ndarx: 'fftfreq', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.rfftfreq', ndarx: 'rfftfreq', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.fftshift', ndarx: 'fftshift(a, axes?)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.ifftshift', ndarx: 'ifftshift(a, axes?)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.hfft', ndarx: 'hfft(a, n?)', category: 'FFT', status: 'implemented', notes: 'Hermitian helper over irfft path.' },
  { numpy: 'np.fft.ihfft', ndarx: 'ihfft(a, n?)', category: 'FFT', status: 'implemented', notes: 'Hermitian helper over rfft path.' },

  // -- I/O --
  { numpy: 'np.save', ndarx: 'save(path, a)', category: 'I/O', status: 'partial', similarity: 'Intentional analogue only: writes a private ndarx JSON document, not a NumPy .npy file.', notes: 'Private ndarx JSON format; not interoperable with NumPy .npy.' },
  { numpy: 'np.load', ndarx: 'load(path)', category: 'I/O', status: 'partial', similarity: 'Intentional analogue only: reads the private ndarx JSON document, not NumPy .npy files.', notes: 'Private ndarx JSON format; not interoperable with NumPy .npy.' },
  { numpy: 'np.savez', ndarx: 'savez', category: 'I/O', status: 'partial', similarity: 'Intentional analogue only: writes a private JSON archive, not a NumPy .npz archive.', notes: 'Private ndarx JSON archive; not interoperable with NumPy .npz.' },
  { numpy: 'np.savez_compressed', ndarx: 'savez_compressed', category: 'I/O', status: 'partial', similarity: 'Intentional analogue only: gzip-compresses a private JSON archive, not a NumPy .npz archive.', notes: 'Gzipped private ndarx JSON archive; not interoperable with NumPy .npz.' },
  { numpy: 'np.load(... .npz)', ndarx: 'loadz', category: 'I/O', status: 'partial', similarity: 'Intentional analogue only: reads a private ndarx JSON archive, not a NumPy .npz archive.', notes: 'Private ndarx JSON archive reader; not interoperable with NumPy .npz.' },
  { numpy: 'np.loadtxt', ndarx: 'loadtxt', category: 'I/O', status: 'implemented', notes: '' },
  { numpy: 'np.savetxt', ndarx: 'savetxt', category: 'I/O', status: 'implemented', notes: '' },
  { numpy: 'np.genfromtxt', ndarx: 'genfromtxt(path, opts?)', category: 'I/O', status: 'implemented', notes: 'Missing value handling supported.' },
  { numpy: 'np.memmap', ndarx: 'memmap (throwing stub)', category: 'I/O', status: 'unsupported', intentionalOmission: true, similarity: 'Unsupported: the export is a throwing stub, not memory-mapped array support.', notes: 'Exported diagnostic stub always throws. Memory mapping is outside the v0.1 product contract.' },
  { numpy: 'np.lib.npyio.NpzFile', ndarx: 'NpzFile / npzfile(path)', category: 'I/O', status: 'partial', similarity: 'Intentional analogue only: wraps a private ndarx JSON archive, not a NumPy .npz archive.', notes: 'Lazy private ndarx archive object; not interoperable with NumPy .npz.' },
  { numpy: 'np.fromregex', ndarx: 'fromregex(path, regexp, dtype?)', category: 'I/O', status: 'implemented', notes: 'Regex capture groups parsed into numeric arrays (structured dtypes are not supported).' },
  { numpy: 'ndarray.tofile', ndarx: 'a.tofile(path, { sep? })', category: 'I/O', status: 'implemented', notes: 'Binary writer for core numeric dtypes and text mode via separator option.' },

  // -- Memory & Interop --
  { numpy: 'ndarray.flags', ndarx: 'a.isCContiguous / a.isFContiguous / a.isView', category: 'Memory', status: 'implemented', notes: '' },
  { numpy: 'np.shares_memory', ndarx: 'a.sharesMemory(b)', category: 'Memory', status: 'implemented', notes: '' },
  { numpy: 'np.may_share_memory', ndarx: 'a.mayShareMemory(b)', category: 'Memory', status: 'implemented', notes: '' },
  { numpy: 'Buffer interop', ndarx: 'toTypedArray / fromTypedArray / toBuffer / fromBuffer', category: 'Memory', status: 'implemented', notes: '' },
  { numpy: 'Stream interop', ndarx: 'fromStream / toStream', category: 'Memory', status: 'implemented', notes: '' },

  // -- Logic / Set / Bitwise / Domain-Specific Modules --
  { numpy: 'np.logical_and', ndarx: 'logicalAnd', category: 'Logic', status: 'implemented', notes: '' },
  { numpy: 'np.logical_or', ndarx: 'logicalOr', category: 'Logic', status: 'implemented', notes: '' },
  { numpy: 'np.logical_xor', ndarx: 'logicalXor', category: 'Logic', status: 'implemented', notes: '' },
  { numpy: 'np.logical_not', ndarx: 'logicalNot', category: 'Logic', status: 'implemented', notes: '' },
  { numpy: 'np.allclose', ndarx: 'allclose', category: 'Logic', status: 'implemented', notes: '' },
  { numpy: 'np.isclose', ndarx: 'isclose', category: 'Logic', status: 'implemented', notes: '' },
  { numpy: 'np.isin', ndarx: 'isin', category: 'Set Routines', status: 'implemented', notes: '' },
  { numpy: 'np.in1d', ndarx: 'in1d', category: 'Set Routines', status: 'implemented', notes: '' },
  { numpy: 'np.intersect1d', ndarx: 'intersect1d', category: 'Set Routines', status: 'implemented', notes: '' },
  { numpy: 'np.union1d', ndarx: 'union1d', category: 'Set Routines', status: 'implemented', notes: '' },
  { numpy: 'np.setdiff1d', ndarx: 'setdiff1d', category: 'Set Routines', status: 'implemented', notes: '' },
  { numpy: 'np.setxor1d', ndarx: 'setxor1d', category: 'Set Routines', status: 'implemented', notes: '' },
  { numpy: 'np.bitwise_and', ndarx: 'bitwiseAnd', category: 'Bitwise', status: 'implemented', notes: '' },
  { numpy: 'np.bitwise_or', ndarx: 'bitwiseOr', category: 'Bitwise', status: 'implemented', notes: '' },
  { numpy: 'np.bitwise_xor', ndarx: 'bitwiseXor', category: 'Bitwise', status: 'implemented', notes: '' },
  { numpy: 'np.bitwise_invert', ndarx: 'bitwiseInvert', category: 'Bitwise', status: 'implemented', notes: '' },
  { numpy: 'np.left_shift', ndarx: 'leftShift', category: 'Bitwise', status: 'implemented', notes: '' },
  { numpy: 'np.right_shift', ndarx: 'rightShift', category: 'Bitwise', status: 'implemented', notes: '' },
  { numpy: 'np.char.* string routines', ndarx: 'char.*', category: 'String', status: 'implemented', notes: 'add, multiply, upper, lower, capitalize, strip, count, find, replace, etc.' },
  { numpy: 'np.datetime_as_string', ndarx: 'datetime_as_string', category: 'Datetime', status: 'implemented', notes: 'JS Date-based implementation.' },
  { numpy: 'np.busday_offset', ndarx: 'busday_offset', category: 'Datetime', status: 'implemented', notes: 'JS Date-based implementation.' },
  { numpy: 'np.busday_count', ndarx: 'busday_count', category: 'Datetime', status: 'implemented', notes: 'JS Date-based implementation.' },
  { numpy: 'np.is_busday', ndarx: 'is_busday', category: 'Datetime', status: 'implemented', notes: 'JS Date-based implementation.' },
  { numpy: 'np.poly* legacy polynomial functions', ndarx: 'polynomial.polyval / polyfit / polyder / polyint / roots', category: 'Polynomial', status: 'implemented', notes: '' },
  { numpy: 'numpy.polynomial.* classes', ndarx: 'polynomial.*', category: 'Polynomial', status: 'implemented', notes: 'Functional API (no Polynomial class objects).' },
  { numpy: 'np.bartlett', ndarx: 'bartlett', category: 'Window Functions', status: 'implemented', notes: '' },
  { numpy: 'np.hanning', ndarx: 'hanning', category: 'Window Functions', status: 'implemented', notes: '' },
  { numpy: 'np.hamming', ndarx: 'hamming', category: 'Window Functions', status: 'implemented', notes: '' },
  { numpy: 'np.blackman', ndarx: 'blackman', category: 'Window Functions', status: 'implemented', notes: '' },
  { numpy: 'np.kaiser', ndarx: 'kaiser', category: 'Window Functions', status: 'implemented', notes: '' },
  { numpy: 'np.ma masked arrays', ndarx: '—', category: 'Masked Arrays', status: 'unsupported', notes: 'Not applicable — use boolean masking via booleanMask (intentional deviation).' },

  // -- Error Handling / Testing / Typing --
  { numpy: 'np.errstate', ndarx: 'errstate', category: 'Error Handling', status: 'implemented', notes: '' },
  { numpy: 'np.seterr', ndarx: 'seterr', category: 'Error Handling', status: 'implemented', notes: '' },
  { numpy: 'np.geterr', ndarx: 'geterr', category: 'Error Handling', status: 'implemented', notes: '' },
  { numpy: 'numpy.exceptions.* (AxisError, DTypePromotionError, etc.)', ndarx: 'exceptions.NumpyError / AxisError / DTypePromotionError', category: 'Exceptions', status: 'implemented', notes: '' },
  { numpy: 'np.emath.sqrt', ndarx: 'emath.sqrt', category: 'Automatic Domain Math', status: 'implemented', notes: 'Returns complex objects for negative inputs.' },
  { numpy: 'np.emath.log', ndarx: 'emath.log', category: 'Automatic Domain Math', status: 'implemented', notes: 'Returns complex objects for negative inputs.' },
  { numpy: 'np.emath.power', ndarx: 'emath.power', category: 'Automatic Domain Math', status: 'implemented', notes: 'Returns complex objects for negative inputs.' },
  { numpy: 'np.emath.arccos', ndarx: 'emath.arccos', category: 'Automatic Domain Math', status: 'implemented', notes: 'Returns complex objects for negative inputs.' },
  { numpy: 'np.emath.arcsin', ndarx: 'emath.arcsin', category: 'Automatic Domain Math', status: 'implemented', notes: 'Returns complex objects for negative inputs.' },
  { numpy: 'np.apply_along_axis', ndarx: 'applyAlongAxis', category: 'Functional Programming', status: 'implemented', notes: '' },
  { numpy: 'np.apply_over_axes', ndarx: 'apply_over_axes', category: 'Functional Programming', status: 'implemented', notes: '' },
  { numpy: 'np.vectorize', ndarx: 'vectorize', category: 'Functional Programming', status: 'implemented', notes: '' },
  { numpy: 'np.frompyfunc', ndarx: 'frompyfunc', category: 'Functional Programming', status: 'implemented', notes: '' },
  { numpy: 'np.piecewise', ndarx: 'piecewise', category: 'Functional Programming', status: 'implemented', notes: '' },
  { numpy: 'np.select', ndarx: 'select(condlist, choicelist, default?)', category: 'Functional Programming', status: 'implemented', notes: '' },
  { numpy: 'np.convolve', ndarx: 'convolve', category: 'Miscellaneous', status: 'implemented', notes: '1-D with full/same/valid modes.' },
  { numpy: 'np.correlate', ndarx: 'correlate', category: 'Miscellaneous', status: 'implemented', notes: '1-D with full/same/valid modes.' },
  { numpy: 'np.interp', ndarx: 'interp', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.i0', ndarx: 'i0(a)', category: 'Miscellaneous', status: 'implemented', notes: 'Modified Bessel i0 helper for array inputs.' },
  { numpy: 'np.sinc', ndarx: 'sinc(a)', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.unwrap', ndarx: 'unwrap', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.angle', ndarx: 'angle', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.nan_to_num', ndarx: 'nanToNum', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.real_if_close', ndarx: 'real_if_close', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.packbits', ndarx: 'packbits', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.unpackbits', ndarx: 'unpackbits', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.setbufsize', ndarx: 'setbufsize(size)', category: 'Miscellaneous', status: 'implemented', notes: 'Advisory JS-level ufunc buffer-size tuning helper.' },
  { numpy: 'np.getbufsize', ndarx: 'getbufsize()', category: 'Miscellaneous', status: 'implemented', notes: 'Returns current advisory JS-level ufunc buffer size.' },
  { numpy: 'np.get_include', ndarx: '—', category: 'Miscellaneous', status: 'unsupported', notes: 'NumPy C-header location helper is not applicable in ndarx JS runtime (intentional deviation).' },
  { numpy: 'np.show_config', ndarx: '—', category: 'Miscellaneous', status: 'unsupported', notes: 'Build-time config introspection helper is not applicable in ndarx JS runtime (intentional deviation).' },
  { numpy: 'np.show_runtime', ndarx: 'show_runtime()', category: 'Miscellaneous', status: 'implemented', notes: 'Reports backend tier/flavor and Node runtime/build info.' },
  { numpy: 'np.info', ndarx: 'info (stub)', category: 'Miscellaneous', status: 'unsupported', intentionalOmission: true, similarity: 'Unsupported: placeholder only, without NumPy introspection behavior.', notes: 'Placeholder string helper, not NumPy introspection. Introspection helpers are outside the v0.1 contract.' },
  { numpy: 'np.source', ndarx: 'source (stub)', category: 'Miscellaneous', status: 'unsupported', intentionalOmission: true, similarity: 'Unsupported: placeholder only, without NumPy introspection behavior.', notes: 'Placeholder source-string helper, not NumPy introspection. Introspection helpers are outside the v0.1 contract.' },
  { numpy: 'np.lookfor', ndarx: 'lookfor (stub)', category: 'Miscellaneous', status: 'unsupported', intentionalOmission: true, similarity: 'Unsupported: placeholder only, without NumPy documentation-search behavior.', notes: 'Placeholder string helper, not NumPy documentation search. Introspection helpers are outside the v0.1 contract.' },
  { numpy: 'np.testing.* assertions', ndarx: 'testing.assert_array_equal / assert_allclose / etc.', category: 'Testing', status: 'implemented', notes: '' },
  { numpy: 'numpy.typing (NDArray, DTypeLike, etc.)', ndarx: 'NDArray / NumpyDTypeLike / AxisLike / ShapeLike / NumpyArrayLike / NumpyFromBufferOptions', category: 'Typing', status: 'implemented', notes: 'NumPy-like TS aliases exported from public API.' },
  { numpy: 'Array API standard namespace (__array_namespace__)', ndarx: 'array_api.__array_namespace_info__() (stub)', category: 'Array API Standard', status: 'unsupported', intentionalOmission: true, similarity: 'Unsupported: metadata placeholder only; no Array API conformance claim.', notes: 'Metadata placeholder only; ndarx has not run the Array API conformance suite and does not claim Array API conformance.' },
  { numpy: 'Array API data exchange (np.from_dlpack)', ndarx: 'from_dlpack / to_dlpack (JS copy helpers)', category: 'Array API Standard', status: 'unsupported', intentionalOmission: true, similarity: 'Unsupported: private copied JS object, not the DLPack protocol.', notes: 'Copies shape/dtype/data through a private JavaScript object. This is not DLPack and makes no DLPack interoperability claim.' },
];

// ---------------------------------------------------------------------------
// 1b. Benchmark data for categories with meaningful perf data
// ---------------------------------------------------------------------------
// Selection logic: benchmark a category when it involves computation/allocation,
// existing benchmark data exists, and users would reasonably care about throughput.
// Environment: Windows 10, AMD, Node v18.20.8, ndarx native release build.
// Sources: vs-alternatives.bench.ts, numpy-baseline.py, creation-views.microbench.mjs,
//          indexing.bench.ts, reduction-parallel.bench.ts, reductions.bench.ts, linalg.bench.ts.

function readPackageLock(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

const ROOT_PACKAGE_LOCK = readPackageLock(join(ROOT, 'package-lock.json'));
const BENCH_PACKAGE_LOCK = readPackageLock(join(ROOT, 'benchmarks', 'package-lock.json'));
const BENCH_VITEST_VERSION = ROOT_PACKAGE_LOCK?.packages?.['node_modules/vitest']?.version || 'unavailable';
const NDARX_VERSION = ROOT_PACKAGE_LOCK?.packages?.['']?.version || 'unavailable';

const BENCH_ENV = `${process.platform} ${process.arch}, Node ${process.version}, Python bin ${PYTHON_BIN}, ndarx ${NDARX_VERSION} native release build, Vitest bench v${BENCH_VITEST_VERSION}, profile=${BENCH_PROFILE}, trimmed-mean across up to ${BENCH_ROUNDS} Latin-square round${BENCH_ROUNDS === 1 ? '' : 's'} (${BENCH_SAMPLES} timed sample${BENCH_SAMPLES === 1 ? '' : 's'} per metric per round; micro/1K-style metrics use per-sample median across ${MICRO_SAMPLE_REPEAT_COUNT} timed sub-runs)${FAST_MODE ? ', fast mode (max benchmark size: 100K)' : ''}${LOCAL_PROFILE ? `, local profile downshifts heavy metrics (>=${LOCAL_HEAVY_SIZE_THRESHOLD.toLocaleString('en-US')} elements cap reps<=${LOCAL_HEAVY_REPS_CAP}, max samples=${LOCAL_HEAVY_MAX_SAMPLES}, adaptive resampling off for heavy metrics)` : ''}${ISOLATE_HARNESSES
  ? `, per-harness subprocess isolation for all harnesses (--max-old-space-size=${WORKER_MAX_OLD_SPACE_MB})`
  : `, globally shuffled cross-harness metric scheduling (JS harnesses in-process, memory-bounded batches budget=${STABLE_INTERLEAVE_BUDGET}), NumPy harness in isolated subprocess (--max-old-space-size=${WORKER_MAX_OLD_SPACE_MB})${STABLE_MODE ? `, stable hybrid isolation for heavy harnesses (${Array.from(STABLE_HEAVY_ISOLATED_KEYS).join(', ')})` : ''}`}${STABLE_MODE ? `, stable mode (threads pinned: OMP/MKL/OPENBLAS/NUMEXPR/RAYON=1, GC cadence ${GC_INTERVAL > 0 ? `every ${GC_INTERVAL} GC checkpoints` : 'off in isolated mode'}, min timed window ${(MIN_SAMPLE_DURATION_NS / 1e6).toFixed(0)}ms, adaptive per-metric resampling to RSD <= ${STABLE_SAMPLE_RSD_TARGET.toFixed(1)}% up to ${STABLE_MAX_SAMPLES} samples within ${STABLE_MAX_ADAPTIVE_EXTRA_MS}ms extra budget)` : ''}${ADAPTIVE_ROUNDS_ENABLED ? `, adaptive stop on (min rounds ${ADAPTIVE_MIN_ROUNDS}, p90 RSD <= ${ADAPTIVE_RSD_TARGET.toFixed(1)}%, streak ${ADAPTIVE_STREAK_REQUIRED})` : ''}.`;
const BENCH_NA_POLICY = `All performance sections include ndarx, NumPy, and JS ndarray-ecosystem rows. \`N/A\` means no direct equivalent API exists, a required runtime dependency is unavailable, or benchmark execution failed (reason shown inline). The compatibility-matrix benchmark harness imports \`dist/experimental.js\`; its ndarx rows are experimental-surface observations, not measurements of the supported root facade. Dtype/runtime parity caveat: ndarx/NumPy/Float64Array/ndarray-ops rows use float64-oriented paths where applicable, while TensorFlow.js CPU benchmarks use float32 kernels (tfjs core does not provide float64 kernels). Threading caveat: ndarx and NumPy may use multi-threaded kernels depending on backend/environment; ${STABLE_MODE ? 'stable mode pins worker subprocess thread env vars to 1 unless pre-set externally.' : 'thread counts are not pinned by this script.'}`;

const BENCH_JS_PACKAGES = [
  'ndarray',
  'ndarray-ops',
  'ndarray-gemm',
  'numjs',
  '@tensorflow/tfjs',
  'ml-matrix',
  'mathjs',
  'fft.js',
];

function resolveJsPackageVersionFromLock(name) {
  const lock = name === 'fft.js' ? ROOT_PACKAGE_LOCK : BENCH_PACKAGE_LOCK;
  const installed = lock?.packages?.[`node_modules/${name}`]?.version;
  if (typeof installed === 'string' && installed.trim().length > 0) {
    return installed;
  }

  const declared = lock?.packages?.['']?.devDependencies?.[name]
    ?? lock?.packages?.['']?.dependencies?.[name];
  if (typeof declared === 'string' && declared.trim().length > 0) {
    return `${declared} (declared)`;
  }

  return 'unavailable';
}

function resolveJsPackageVersion(name) {
  return `\`${name}@${resolveJsPackageVersionFromLock(name)}\``;
}

function resolvePythonNumpyVersion() {
  const proc = spawnSync(PYTHON_BIN, ['-c', [
    'import platform',
    'import importlib.metadata as metadata',
    'try:',
    '    print(f"NumPy {metadata.version(\'numpy\')} (Python {platform.python_version()})")',
    'except Exception as e:',
    '    print(f"NumPy unavailable ({e.__class__.__name__}) (Python {platform.python_version()})")',
  ].join('\n')], {
    cwd: ROOT,
    env: benchmarkProcessEnv(),
    encoding: 'utf-8',
    timeout: 15000,
  });

  const output = String(proc.stdout || '').trim();
  if (proc.status === 0 && output) return output;
  const errOutput = shortErr(proc.stderr || proc.error || 'python probe failed', 'python probe failed');
  return `NumPy version unavailable (${errOutput})`;
}

const BENCH_JS_PACKAGE_VERSIONS = BENCH_JS_PACKAGES.map(resolveJsPackageVersion).join(', ');
const BENCH_PY_NUMPY_VERSION = INVENTORY_ONLY
  ? 'NumPy version probe skipped by --inventory-only'
  : resolvePythonNumpyVersion();

const DIST_ENTRY = join(ROOT, 'dist', 'experimental.js');
if (!INVENTORY_ONLY && !existsSync(DIST_ENTRY)) {
  console.error(`Missing ${DIST_ENTRY}. Run npm run build:ts first.`);
  process.exit(2);
}

const ndarx = INVENTORY_ONLY ? {} : await import(pathToFileURL(DIST_ENTRY).href);
const {
  array,
  arange,
  zeros,
  linspace,
  add,
  addInto,
  fma,
  multiply,
  sqrt,
  abs,
  power,
  exp,
  sin,
  cumsum,
  sort,
  concatenate,
  sum,
  mean,
  min,
  max,
  std,
  variance,
  argmin,
  argmax,
  take,
  matmul,
  dot,
  linalg,
  random,
  fft,
  ifft,
  rfft,
} = ndarx;

function benchMedian(values) {
  const valid = values.filter((v) => Number.isFinite(v));
  if (!valid.length) return null;
  const sorted = valid.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function benchTrimmedMean(values, trimFrac = 0.2) {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length <= 2) return benchMedian(values);
  const sorted = valid.slice().sort((a, b) => a - b);
  const trimCount = Math.max(1, Math.floor(sorted.length * trimFrac));
  const trimmed = sorted.slice(trimCount, sorted.length - trimCount);
  if (!trimmed.length) return benchMedian(values);
  return trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
}

function benchRsd(values) {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length <= 1) return 0;
  const m = valid.reduce((a, b) => a + b, 0) / valid.length;
  const variance = valid.reduce((acc, x) => { const d = x - m; return acc + d * d; }, 0) / (valid.length - 1);
  return m > 0 ? (Math.sqrt(variance) / m) * 100 : 0;
}

function shouldUseMicroSampleMedian(reps, sizeHint = null) {
  if (Number.isFinite(sizeHint) && sizeHint > 0) return sizeHint <= MICRO_SIZE_THRESHOLD;
  return reps >= MICRO_SAMPLE_REPS_MIN && reps <= MICRO_SAMPLE_REPS_MAX;
}

function benchOpsPerSecNow(fn, reps, warmup = Math.min(8, Math.max(2, Math.floor(reps / 20))), opts = null) {
  // Warmup: at least 3 iterations for JIT
  const effectiveWarmup = Math.max(3, warmup);
  for (let i = 0; i < effectiveWarmup; i++) fn();
  runGcCycle(); // free warmup temporaries (native NdArray buffers are invisible to V8)

  // Calibrate reps for minimum timing floor using a bounded probe.
  // This prevents ultra-fast kernels (e.g. creation 1K) from being timed on
  // too-short windows where scheduler jitter dominates.
  let effectiveReps = reps;
  const probeReps = Math.max(1, Math.min(reps, 64));
  const probeStart = process.hrtime.bigint();
  for (let i = 0; i < probeReps; i++) fn();
  const probeNs = Number(process.hrtime.bigint() - probeStart);
  if (probeNs > 0 && Number.isFinite(probeNs)) {
    const nsPerRep = probeNs / probeReps;
    const projectedNs = nsPerRep * reps;
    if (projectedNs > 0 && projectedNs < MIN_SAMPLE_DURATION_NS) {
      effectiveReps = Math.max(reps, Math.ceil(MIN_SAMPLE_DURATION_NS / nsPerRep));
    }
  }
  runGcCycle(); // free calibration temporaries

  // More samples for inherently noisy low-rep benchmarks
  const requestedMaxSamples = Number.isInteger(opts?.maxSamples) && opts.maxSamples > 0
    ? opts.maxSamples
    : null;
  const localAutoHeavy = LOCAL_PROFILE && reps <= LOCAL_LOW_REP_THRESHOLD;
  const localAutoMaxSamples = localAutoHeavy
    ? Math.min(LOCAL_HEAVY_MAX_SAMPLES, requestedMaxSamples || LOCAL_HEAVY_MAX_SAMPLES)
    : null;
  const effectiveSamples = requestedMaxSamples ?? (
    (!FAST_MODE && BENCH_ROUNDS === 1 && reps <= 5)
      ? Math.max(BENCH_SAMPLES, 9)
      : BENCH_SAMPLES
  );
  const boundedSamples = localAutoMaxSamples ?? effectiveSamples;
  const allowAdaptiveResampling = localAutoHeavy
    ? opts?.allowAdaptiveResampling === true
    : (opts?.allowAdaptiveResampling !== false);
  const sizeHint = opts && Number.isFinite(opts.sizeHint) ? Number(opts.sizeHint) : null;
  const useMicroSampleMedian = shouldUseMicroSampleMedian(reps, sizeHint);
  const microSampleRepeats = useMicroSampleMedian ? MICRO_SAMPLE_REPEAT_COUNT : 1;

  // Collect samples with per-sample GC and mini-warmup.
  // In stable mode, force a full GC at the start of each sample (not on a
  // cadence) so that every sample begins from the same heap state.  This
  // removes the positional GC-bias that cadence-based collection introduces.
  const samples = [];
  for (let s = 0; s < boundedSamples; s++) {
    if (STABLE_MODE && global.gc) { global.gc(); global.gc(); }
    const perSampleValues = [];
    for (let r = 0; r < microSampleRepeats; r++) {
      fn(); fn(); fn(); // re-prime caches & JIT (3 calls for cold-start recovery)
      const t0 = process.hrtime.bigint();
      for (let i = 0; i < effectiveReps; i++) fn();
      const dtNs = Number(process.hrtime.bigint() - t0);
      if (!Number.isFinite(dtNs) || dtNs <= 0) continue;
      perSampleValues.push(effectiveReps / (dtNs / 1e9));
    }
    const perSampleMedian = benchMedian(perSampleValues);
    if (Number.isFinite(perSampleMedian)) samples.push(perSampleMedian);
  }

  if (STABLE_MODE && allowAdaptiveResampling && samples.length >= 2) {
    const adaptiveStartNs = process.hrtime.bigint();
    let rsd = benchRsd(samples);
    while (samples.length < STABLE_MAX_SAMPLES && rsd > STABLE_SAMPLE_RSD_TARGET) {
      const adaptiveElapsedMs = Number(process.hrtime.bigint() - adaptiveStartNs) / 1e6;
      if (adaptiveElapsedMs >= STABLE_MAX_ADAPTIVE_EXTRA_MS) break;
      if (global.gc) { global.gc(); global.gc(); }
      fn(); fn(); fn();
      const t0 = process.hrtime.bigint();
      for (let i = 0; i < effectiveReps; i++) fn();
      const dtNs = Number(process.hrtime.bigint() - t0);
      if (!Number.isFinite(dtNs) || dtNs <= 0) break;
      samples.push(effectiveReps / (dtNs / 1e9));
      rsd = benchRsd(samples);
    }
  }

  if (VERBOSE_BENCH && samples.length >= 2) {
    const rsd = benchRsd(samples);
    if (rsd > STABLE_SAMPLE_RSD_TARGET) {
      progress(`  [NOISY rsd=${rsd.toFixed(1)}% n=${samples.length}] samples=[${samples.map((s) => s.toFixed(0)).join(', ')}]`);
    }
  }

  return benchTrimmedMean(samples);
}

function benchOpsPerSec(fn, reps, warmup = Math.min(8, Math.max(2, Math.floor(reps / 20))), opts = null) {
  if (BENCH_PLAN_CAPTURE) {
    const taskId = BENCH_PLAN_CAPTURE.tasks.length;
    BENCH_PLAN_CAPTURE.tasks.push(() => benchOpsPerSecNow(fn, reps, warmup, opts));
    return benchToken(taskId);
  }
  return benchOpsPerSecNow(fn, reps, warmup, opts);
}

function benchOpsPerSecSized(size, fn, reps, warmup = Math.min(8, Math.max(2, Math.floor(reps / 20))), opts = null) {
  if (FAST_MODE && size > FAST_MAX_BENCH_SIZE) return null;
  const localHeavySized = LOCAL_PROFILE && size >= LOCAL_HEAVY_SIZE_THRESHOLD;
  const effectiveReps = localHeavySized ? Math.min(reps, LOCAL_HEAVY_REPS_CAP) : reps;
  const mergedOpts = localHeavySized
    ? {
      maxSamples: LOCAL_HEAVY_MAX_SAMPLES,
      allowAdaptiveResampling: false,
      ...(opts || {}),
    }
    : (opts || {});
  if (BENCH_PLAN_CAPTURE) {
    const taskId = BENCH_PLAN_CAPTURE.tasks.length;
    BENCH_PLAN_CAPTURE.tasks.push(() => benchOpsPerSecNow(fn, effectiveReps, warmup, { ...mergedOpts, sizeHint: size }));
    return benchToken(taskId);
  }
  return benchOpsPerSecNow(fn, effectiveReps, warmup, { ...mergedOpts, sizeHint: size });
}

function shortErr(err, fallback) {
  const raw = String(err ?? fallback ?? 'unknown error').replace(/\s+/g, ' ').trim();
  return raw.length > 180 ? `${raw.slice(0, 177)}...` : raw;
}

function readMetric(obj, path) {
  let cur = obj;
  for (const key of path) {
    if (!cur || typeof cur !== 'object') return null;
    cur = cur[key];
  }
  return typeof cur === 'number' && Number.isFinite(cur) ? cur : null;
}

function formatOps(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(value).toLocaleString('en-US');
}

function metricOrNA(value, reason) {
  const formatted = formatOps(value);
  if (formatted) return formatted;
  return `N/A (${reason})`;
}

function runNdarxParityBenchmarks() {
  try {
    const isRequested = (cat) => !REQUESTED_SECTIONS || REQUESTED_SECTIONS.has(cat);

    let arr2d, arr10k, arr100k, arr10m;
    let add100kA, add100kB, add1mA, add1mB, red100k, red1m, red10m, powExp10m, powExp100k, bc10k;
    let bcScalar, bc100x100, bcRow, bcCol, bc3dA, bc3dB;
    let idx100k, pairRows100k, boolMask100k, idx1m, pairRows1m, boolMask1m;
    let sort100kArr, sort1mArr;
    let conA100k, conB100k;
    let dot100A, dot100B, dot10kA, dot10kB, mv100A, mv100B, mv500A, mv500B;
    let mm64A, mm64B, mm100A, mm100B, mm256A, mm256B, mm500A, mm500B, mm512A, mm512B, mm1000A, mm1000B;
    let inv64A, inv128A, solve64B, solve128B;

    if (isRequested('Array Manipulation') || isRequested('Indexing')) {
      arr2d = arange(10_000).reshape([100, 100]);
      arr10k = arange(10_000);
      arr100k = arange(100_000);
    }
    if (isRequested('Ufuncs') || isRequested('Reductions')) {
      add100kA = arange(100_000);
      add100kB = arange(100_000);
      add1mA = FAST_MODE ? null : arange(1_000_000);
      add1mB = FAST_MODE ? null : arange(1_000_000);
      red100k = arange(100_000);
      red1m = FAST_MODE ? null : arange(1_000_000);
      red10m = FAST_MODE ? null : arange(LARGE_VECTOR_N);
      arr10m = red10m;
      powExp10m = FAST_MODE ? null : array(new Array(LARGE_VECTOR_N).fill(2), [LARGE_VECTOR_N]);
      powExp100k = array(new Array(100_000).fill(2), [100_000]);
      bc10k = arange(10_000);
      bcScalar = array([1], [1]);
      bc100x100 = arange(10_000).reshape([100, 100]);
      bcRow = arange(100);
      bcCol = arange(100).reshape([100, 1]);
      bc3dA = arange(1_000).reshape([10, 1, 100]);
      bc3dB = arange(10).reshape([1, 10, 1]);
    }
    
    const shuffleF64 = (n) => {
      const arr = new Float64Array(n);
      for (let i = 0; i < n; i++) arr[i] = i;
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
      }
      return arr;
    };

    if (isRequested('Sorting')) {
      sort100kArr = array(Array.from(shuffleF64(100_000)), [100_000]);
      sort1mArr = FAST_MODE ? null : array(Array.from(shuffleF64(1_000_000)), [1_000_000]);
    }
    
    if (isRequested('Concatenation')) {
      conA100k = arange(100_000);
      conB100k = arange(100_000);
    }

    if (isRequested('Linear Algebra')) {
      dot100A = arange(100);
      dot100B = arange(100);
      dot10kA = arange(10_000);
      dot10kB = arange(10_000);
      mv100A = arange(10_000).reshape([100, 100]);
      mv100B = arange(100);
      mv500A = arange(250_000).reshape([500, 500]);
      mv500B = arange(500);
      mm64A = arange(64 * 64).reshape([64, 64]);
      mm64B = arange(64 * 64).reshape([64, 64]);
      mm100A = arange(100 * 100).reshape([100, 100]);
      mm100B = arange(100 * 100).reshape([100, 100]);
      mm256A = arange(256 * 256).reshape([256, 256]);
      mm256B = arange(256 * 256).reshape([256, 256]);
      mm500A = arange(500 * 500).reshape([500, 500]);
      mm500B = arange(500 * 500).reshape([500, 500]);
      mm512A = arange(512 * 512).reshape([512, 512]);
      mm512B = arange(512 * 512).reshape([512, 512]);
      mm1000A = FAST_MODE ? null : arange(1000 * 1000).reshape([1000, 1000]);
      mm1000B = FAST_MODE ? null : arange(1000 * 1000).reshape([1000, 1000]);

      const mkInvertible = (n) => {
        const data = new Array(n * n).fill(0);
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < n; j++) {
            if (i === j) {
              data[i * n + j] = (4 * n) + 1;
            } else {
              data[i * n + j] = ((i * 17 + j * 13) % 5) - 2;
            }
          }
        }
        return array(data, [n, n]);
      };
      inv64A = mkInvertible(64);
      inv128A = mkInvertible(128);
      solve64B = arange(64);
      solve128B = arange(128);
    }


    const metrics = runSectionsShuffled([
      { key: 'creation', section: 'Creation', label: 'ndarx: creation benchmarks', fn: () => ({
        zeros: benchOpsPerSec(() => zeros([1000]), 800),
        arange: benchOpsPerSec(() => arange(1000), 800),
        linspace: benchOpsPerSec(() => linspace(0, 1, 1000), 800),
      })},
      { key: 'arrayManipulation', section: 'Array Manipulation', label: 'ndarx: array manipulation benchmarks', fn: () => ({
        transpose: benchOpsPerSec(() => arr2d.T, 20000),
        reshape: benchOpsPerSec(() => arr10k.reshape([100, 100]), 10000),
        sliceStep: benchOpsPerSec(() => arr100k.sliceAxis(0, null, null, 2), 3000),
        flatten: benchOpsPerSec(() => arr2d.T.flatten(), 300),
        astype: benchOpsPerSec(() => arr10k.astype('int32'), 300),
      })},
      { key: 'indexing', section: 'Indexing', label: 'ndarx: indexing benchmarks', fn: () => ({
        slice1d: benchOpsPerSec(() => arr100k.getItem('::2'), 3000),
        slice2d: benchOpsPerSec(() => arr2d.getItem('10:50,20:80'), 5000),
        ellipsisCol0: benchOpsPerSec(() => arr2d.getItem('...,0'), 5000),
      })},
      { key: 'random', section: 'Random', label: 'ndarx: random benchmarks', fn: () => ({
        rand100k: (() => { try { return benchOpsPerSec(() => random.rand(100_000), 80); } catch { return null; } })(),
        rand1m: (() => { try { return benchOpsPerSecSized(1_000_000, () => random.rand(1_000_000), 8); } catch { return null; } })(),
        randn100k: (() => { try { return benchOpsPerSec(() => random.randn(100_000), 80); } catch { return null; } })(),
        randn1m: (() => { try { return benchOpsPerSecSized(1_000_000, () => random.randn(1_000_000), 8); } catch { return null; } })(),
        randint100k: (() => { try { return benchOpsPerSec(() => random.randint(0, 100, [100_000]), 80); } catch { return null; } })(),
        randint1m: (() => { try { return benchOpsPerSecSized(1_000_000, () => random.randint(0, 100, [1_000_000]), 2); } catch { return null; } })(),
      })},
      { key: 'ufunc', section: 'Ufuncs', label: 'ndarx: ufunc benchmarks', fn: () => {
        const addOut100k = zeros([100000]);
        const addOut1m = FAST_MODE ? null : zeros([1000000]);
        // Shared benchmarks: compute once, reference from both addAlloc and ndOnly
        const addK100 = benchOpsPerSec(() => add(add100kA, add100kB), 120);
        const mulK100 = benchOpsPerSec(() => multiply(add100kA, add100kB), 120);
        const mulM1 = benchOpsPerSecSized(1_000_000, () => multiply(add1mA, add1mB), 30);
        return {
        addAlloc: {
          k100: addK100,
          m1: benchOpsPerSecSized(1_000_000, () => add(add1mA, add1mB), 30),
        },
        multiplyAlloc: {
          k100: mulK100,
          m1: mulM1,
        },
        addPrealloc: {
          k100: benchOpsPerSec(() => { addInto(add100kA, add100kB, addOut100k); return addOut100k; }, 120),
          m1: benchOpsPerSecSized(1_000_000, () => { addInto(add1mA, add1mB, addOut1m); return addOut1m; }, 30),
        },
        ndOnly: {
          add: {
            k100: addK100,
            m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => add(arr10m, arr10m), 4),
          },
          multiply: {
            k100: mulK100,
            m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => multiply(arr10m, arr10m), 4),
          },
          sqrt: {
            k100: benchOpsPerSec(() => sqrt(add100kA), 120),
            m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => sqrt(arr10m), 4),
          },
          abs: {
            k100: benchOpsPerSec(() => abs(add100kA), 120),
            m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => abs(arr10m), 4),
          },
          power: {
            k100: benchOpsPerSec(() => power(add100kA, powExp100k), 40),
            m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => power(arr10m, powExp10m), 1),
          },
        },
        broadcast: {
          addScalar: benchOpsPerSec(() => add(bc10k, bcScalar), 1000),
          addRow: benchOpsPerSec(() => add(bc100x100, bcRow), 900),
          addCol: benchOpsPerSec(() => add(bc100x100, bcCol), 900),
          multiply3d: benchOpsPerSec(() => multiply(bc3dA, bc3dB), 600),
        },
      };
      }},
      { key: 'reductions', section: 'Reductions', label: 'ndarx: reductions benchmarks', fn: () => {
        // Shared benchmarks: compute once, reference from both sumCross and ndOnly
        const sumK100 = benchOpsPerSec(() => sum(add100kA), 400);
        const sumM10 = benchOpsPerSecSized(LARGE_VECTOR_N, () => sum(arr10m), 8);
        return {
        sumCross: {
          k100: sumK100,
          m1: benchOpsPerSecSized(1_000_000, () => sum(add1mA), 80),
          m10: sumM10,
        },
        ndOnly: {
          sumAll: {
            k100: sumK100,
            m10: sumM10,
          },
          meanAll: {
            k100: benchOpsPerSec(() => mean(add100kA), 400),
            m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => mean(arr10m), 8),
          },
          minAll: {
            k100: benchOpsPerSec(() => min(add100kA), 400),
            m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => min(arr10m), 8),
          },
          maxAll: {
            k100: benchOpsPerSec(() => max(add100kA), 400),
            m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => max(arr10m), 8),
          },
          argminAll: {
            k100: benchOpsPerSec(() => argmin(add100kA), 400),
            m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => argmin(arr10m), 8),
          },
          argmaxAll: {
            k100: benchOpsPerSec(() => argmax(add100kA), 400),
            m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => argmax(arr10m), 8),
          },
        },
        cumsum: {
          k100: benchOpsPerSec(() => cumsum(add100kA), 80),
          m1: benchOpsPerSecSized(1_000_000, () => cumsum(add1mA), 16),
        },
      };
      }},
      { key: 'sorting', section: 'Sorting', label: 'ndarx: sorting benchmarks', fn: () => ({
        sort100k: benchOpsPerSec(() => sort(sort100kArr), 80),
        sort1m: benchOpsPerSecSized(1_000_000, () => sort(sort1mArr), 15),
      })},
      { key: 'concat', section: 'Concatenation', label: 'ndarx: concatenation benchmarks', fn: () => ({
        c2x100k: benchOpsPerSec(() => concatenate([conA100k, conB100k]), 80),
      })},
      { key: 'linalg', section: 'Linear Algebra', label: 'ndarx: linear algebra benchmarks', fn: () => ({
        matmul64: benchOpsPerSec(() => matmul(mm64A, mm64B), 180),
        matmul256: benchOpsPerSec(() => matmul(mm256A, mm256B), 14),
        matmul512: benchOpsPerSec(() => matmul(mm512A, mm512B), 3),
        dot100: benchOpsPerSec(() => dot(dot100A, dot100B), 1600),
        dot10k: benchOpsPerSec(() => dot(dot10kA, dot10kB), 300),
        matvec100: benchOpsPerSec(() => dot(mv100A, mv100B), 400),
        matvec500: benchOpsPerSec(() => dot(mv500A, mv500B), 45),
        matmul100: benchOpsPerSec(() => matmul(mm100A, mm100B), 80),
        matmul500: benchOpsPerSec(() => matmul(mm500A, mm500B), 5),
        matmul1000: LOCAL_PROFILE ? null : benchOpsPerSec(() => matmul(mm1000A, mm1000B), 1),
        svd64: (() => { try { return benchOpsPerSec(() => linalg.svd(mm64A), 8); } catch { return null; } })(),
        svd128: (() => { try { const m128 = arange(128 * 128).reshape([128, 128]); return benchOpsPerSec(() => linalg.svd(m128), 2); } catch { return null; } })(),
        inv64: (() => { try { return benchOpsPerSec(() => linalg.inv(inv64A), 30); } catch { return null; } })(),
        inv128: (() => { try { return benchOpsPerSec(() => linalg.inv(inv128A), 8); } catch { return null; } })(),
        solve64: (() => { try { return benchOpsPerSec(() => linalg.solve(inv64A, solve64B), 30); } catch { return null; } })(),
        solve128: (() => { try { return benchOpsPerSec(() => linalg.solve(inv128A, solve128B), 8); } catch { return null; } })(),
        det64: (() => { try { return benchOpsPerSec(() => linalg.det(inv64A), 60); } catch { return null; } })(),
        det128: (() => { try { return benchOpsPerSec(() => linalg.det(inv128A), 20); } catch { return null; } })(),
      })},
      { key: 'ufuncExpanded', section: 'Ufuncs', label: 'ndarx: expanded ufunc benchmarks', fn: () => ({
        multiply: {
          k100: benchOpsPerSec(() => multiply(add100kA, add100kB), 120),
          m1: benchOpsPerSecSized(1_000_000, () => multiply(add1mA, add1mB), 30),
        },
        exp: {
          k100: benchOpsPerSec(() => exp(add100kA), 120),
          m1: benchOpsPerSecSized(1_000_000, () => exp(add1mA), 30),
        },
        sin: {
          k100: benchOpsPerSec(() => sin(add100kA), 120),
          m1: benchOpsPerSecSized(1_000_000, () => sin(add1mA), 30),
        },
        fma: {
          chain: {
            k100: benchOpsPerSec(() => add(multiply(add100kA, add100kB), add100kA), 90),
            m1: benchOpsPerSecSized(1_000_000, () => add(multiply(add1mA, add1mB), add1mA), 20),
          },
          native: {
            k100: (() => { try { return benchOpsPerSec(() => fma(add100kA, add100kB, add100kA), 90); } catch { return null; } })(),
            m1: (() => { try { return benchOpsPerSecSized(1_000_000, () => fma(add1mA, add1mB, add1mA), 20); } catch { return null; } })(),
          },
        },
      })},
      { key: 'reductionsExpanded', section: 'Reductions', label: 'ndarx: expanded reduction benchmarks', fn: () => ({
        mean: {
          k100: benchOpsPerSec(() => mean(add100kA), 400),
          m1: benchOpsPerSecSized(1_000_000, () => mean(add1mA), 80),
          m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => mean(arr10m), 8),
        },
        min: {
          k100: benchOpsPerSec(() => min(add100kA), 400),
          m1: benchOpsPerSecSized(1_000_000, () => min(add1mA), 80),
          m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => min(arr10m), 8),
        },
        max: {
          k100: benchOpsPerSec(() => max(add100kA), 400),
          m1: benchOpsPerSecSized(1_000_000, () => max(add1mA), 80),
          m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => max(arr10m), 8),
        },
        std: {
          k100: benchOpsPerSec(() => std(add100kA), 200),
          m1: benchOpsPerSecSized(1_000_000, () => std(add1mA), 40),
          m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => std(arr10m), 2),
        },
        variance: {
          k100: benchOpsPerSec(() => variance(add100kA), 200),
          m1: benchOpsPerSecSized(1_000_000, () => variance(add1mA), 40),
          m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => variance(arr10m), 2),
        },
      })},
      { key: 'fftBench', section: 'FFT', label: 'ndarx: FFT benchmarks', fn: () => ({
        fft256: (() => { try { const sig256 = arange(256); return benchOpsPerSec(() => fft(sig256), 400); } catch { return null; } })(),
        fft1024: (() => { try { const sig1k = arange(1024); return benchOpsPerSec(() => fft(sig1k), 120); } catch { return null; } })(),
        fft4096: (() => { try { const sig4k = arange(4096); return benchOpsPerSec(() => fft(sig4k), 30); } catch { return null; } })(),
        rfft256: (() => { try { const sig256 = arange(256); return benchOpsPerSec(() => rfft(sig256), 400); } catch { return null; } })(),
        rfft1024: (() => { try { const sig1k = arange(1024); return benchOpsPerSec(() => rfft(sig1k), 120); } catch { return null; } })(),
        rfft4096: (() => { try { const sig4k = arange(4096); return benchOpsPerSec(() => rfft(sig4k), 30); } catch { return null; } })(),
      })},
    ]);

    return { metrics, error: null };
  } catch (err) {
    return {
      metrics: null,
      error: shortErr(err, 'ndarx benchmark harness failed'),
    };
  }
}

function runJsCrossBenchmarks() {
  try {
    const ndarrayLib = benchmarkRequire('ndarray');
    const ops = benchmarkRequire('ndarray-ops');
    const gemm = benchmarkRequire('ndarray-gemm');

    const mkSeq = (n, reverse = false) => {
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) out[i] = reverse ? (n - i) : i;
      return out;
    };

    let add100kA, add100kB, add1mA, add1mB, add10mA, add100kOut, add1mOut;
    let ndaAdd100kA, ndaAdd100kB, ndaAdd100kOut, ndaAdd1mA, ndaAdd1mB, ndaAdd1mOut, ndaAdd10mA;
    let cumsum100kIn, cumsum1mIn, cumsum100kOut, cumsum1mOut;
    let sort100k, sort1m;
    let con100kA, con100kB;
    let mm64AData, mm64BData, mm64OutData, mm256AData, mm256BData, mm256OutData, mm512AData, mm512BData, mm512OutData;
    let nda64A, nda64B, nda64Out, nda256A, nda256B, nda256Out, nda512A, nda512B, nda512Out;

    const sections = [];

    sections.push({ key: 'ufunc', section: 'Ufuncs', label: 'js: ufunc benchmarks', init: () => {
      add100kA = mkSeq(100_000);
      add100kB = mkSeq(100_000);
      add1mA = FAST_MODE ? null : mkSeq(1_000_000);
      add1mB = FAST_MODE ? null : mkSeq(1_000_000);
      add100kOut = new Float64Array(100_000);
      add1mOut = FAST_MODE ? null : new Float64Array(1_000_000);

      ndaAdd100kA = ndarrayLib(add100kA, [add100kA.length]);
      ndaAdd100kB = ndarrayLib(add100kB, [add100kB.length]);
      ndaAdd100kOut = ndarrayLib(add100kOut, [add100kOut.length]);
      ndaAdd1mA = FAST_MODE ? null : ndarrayLib(add1mA, [add1mA.length]);
      ndaAdd1mB = FAST_MODE ? null : ndarrayLib(add1mB, [add1mB.length]);
      ndaAdd1mOut = FAST_MODE ? null : ndarrayLib(add1mOut, [add1mOut.length]);
    }, fn: () => ({
      addPrealloc: {
        ndarrayOps: {
          k100: benchOpsPerSec(() => { ops.add(ndaAdd100kOut, ndaAdd100kA, ndaAdd100kB); return ndaAdd100kOut.data[0]; }, 120),
          m1: benchOpsPerSecSized(1_000_000, () => { ops.add(ndaAdd1mOut, ndaAdd1mA, ndaAdd1mB); return ndaAdd1mOut.data[0]; }, 30),
        },
        float64: {
          k100: benchOpsPerSec(() => { for (let i = 0; i < add100kOut.length; i++) add100kOut[i] = add100kA[i] + add100kB[i]; return add100kOut[0]; }, 120),
          m1: benchOpsPerSecSized(1_000_000, () => { for (let i = 0; i < add1mOut.length; i++) add1mOut[i] = add1mA[i] + add1mB[i]; return add1mOut[0]; }, 30),
        },
      },
    })});

    sections.push({ key: 'reductions', section: 'Reductions', label: 'js: reduction benchmarks', init: () => {
      add100kA = add100kA || mkSeq(100_000);
      add1mA = add1mA || (FAST_MODE ? null : mkSeq(1_000_000));
      add10mA = FAST_MODE ? null : mkSeq(LARGE_VECTOR_N);

      ndaAdd100kA = ndaAdd100kA || ndarrayLib(add100kA, [add100kA.length]);
      ndaAdd1mA = ndaAdd1mA || (FAST_MODE ? null : ndarrayLib(add1mA, [add1mA.length]));
      ndaAdd10mA = FAST_MODE ? null : ndarrayLib(add10mA, [add10mA.length]);

      cumsum100kIn = mkSeq(100_000);
      cumsum1mIn = FAST_MODE ? null : mkSeq(1_000_000);
      cumsum100kOut = new Float64Array(100_000);
      cumsum1mOut = FAST_MODE ? null : new Float64Array(1_000_000);
    }, fn: () => ({
      sumCross: {
        ndarrayOps: {
          k100: benchOpsPerSec(() => ops.sum(ndaAdd100kA), 400),
          m1: benchOpsPerSecSized(1_000_000, () => ops.sum(ndaAdd1mA), 80),
          m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => ops.sum(ndaAdd10mA), 8),
        },
        float64: {
          k100: benchOpsPerSec(() => { let s = 0; for (let i = 0; i < add100kA.length; i++) s += add100kA[i]; return s; }, 400),
          m1: benchOpsPerSecSized(1_000_000, () => { let s = 0; for (let i = 0; i < add1mA.length; i++) s += add1mA[i]; return s; }, 80),
          m10: benchOpsPerSecSized(LARGE_VECTOR_N, () => { let s = 0; for (let i = 0; i < add10mA.length; i++) s += add10mA[i]; return s; }, 8),
        },
      },
      cumsum: {
        float64: {
          k100: benchOpsPerSec(() => { cumsum100kOut[0] = cumsum100kIn[0]; for (let i = 1; i < cumsum100kIn.length; i++) cumsum100kOut[i] = cumsum100kOut[i - 1] + cumsum100kIn[i]; return cumsum100kOut[0]; }, 80),
          m1: benchOpsPerSecSized(1_000_000, () => { cumsum1mOut[0] = cumsum1mIn[0]; for (let i = 1; i < cumsum1mIn.length; i++) cumsum1mOut[i] = cumsum1mOut[i - 1] + cumsum1mIn[i]; return cumsum1mOut[0]; }, 16),
        },
      },
    })});

    sections.push({ key: 'sorting', section: 'Sorting', label: 'js: sorting benchmarks', init: () => {
      const shuffleF64 = (n) => {
        const arr = new Float64Array(n);
        for (let i = 0; i < n; i++) arr[i] = i;
        for (let i = n - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
        }
        return arr;
      };
      sort100k = shuffleF64(100_000);
      sort1m = FAST_MODE ? null : shuffleF64(1_000_000);
    }, fn: () => ({
      float64: {
        k100: benchOpsPerSec(() => sort100k.slice().sort(), 80),
        m1: benchOpsPerSecSized(1_000_000, () => sort1m.slice().sort(), 15),
      },
    })});

    sections.push({ key: 'concat', section: 'Concatenation', label: 'js: concatenation benchmarks', init: () => {
      con100kA = mkSeq(100_000);
      con100kB = mkSeq(100_000);
    }, fn: () => ({
      float64: {
        c2x100k: benchOpsPerSec(() => { const out = new Float64Array(con100kA.length + con100kB.length); out.set(con100kA, 0); out.set(con100kB, con100kA.length); return out[0]; }, 80),
      },
    })});

    sections.push({ key: 'linalg', section: 'Linear Algebra', label: 'js: linear algebra benchmarks', init: () => {
      mm64AData = mkSeq(64 * 64);
      mm64BData = mkSeq(64 * 64);
      mm64OutData = new Float64Array(64 * 64);
      mm256AData = mkSeq(256 * 256);
      mm256BData = mkSeq(256 * 256);
      mm256OutData = new Float64Array(256 * 256);
      mm512AData = mkSeq(512 * 512);
      mm512BData = mkSeq(512 * 512);
      mm512OutData = new Float64Array(512 * 512);

      nda64A = ndarrayLib(mm64AData, [64, 64]);
      nda64B = ndarrayLib(mm64BData, [64, 64]);
      nda64Out = ndarrayLib(mm64OutData, [64, 64]);
      nda256A = ndarrayLib(mm256AData, [256, 256]);
      nda256B = ndarrayLib(mm256BData, [256, 256]);
      nda256Out = ndarrayLib(mm256OutData, [256, 256]);
      nda512A = ndarrayLib(mm512AData, [512, 512]);
      nda512B = ndarrayLib(mm512BData, [512, 512]);
      nda512Out = ndarrayLib(mm512OutData, [512, 512]);
    }, fn: () => {
      const matmulRaw = (a, b, out, n) => {
        out.fill(0);
        for (let i = 0; i < n; i++) {
          const ioff = i * n;
          for (let k = 0; k < n; k++) {
            const aik = a[ioff + k];
            const koff = k * n;
            for (let j = 0; j < n; j++) {
              out[ioff + j] += aik * b[koff + j];
            }
          }
        }
        return out[0];
      };
      return {
        matmul: {
          ndarrayGemm: {
            k64: benchOpsPerSec(() => { gemm(nda64Out, nda64A, nda64B); return nda64Out.data[0]; }, 25),
            k256: benchOpsPerSec(() => { gemm(nda256Out, nda256A, nda256B); return nda256Out.data[0]; }, 3),
            k512: benchOpsPerSec(() => { gemm(nda512Out, nda512A, nda512B); return nda512Out.data[0]; }, 1),
          },
          float64: {
            k64: benchOpsPerSec(() => matmulRaw(mm64AData, mm64BData, mm64OutData, 64), 20),
            k256: benchOpsPerSec(() => matmulRaw(mm256AData, mm256BData, mm256OutData, 256), 2),
            k512: benchOpsPerSec(() => matmulRaw(mm512AData, mm512BData, mm512OutData, 512), 1),
          },
        },
      };
    }});

    const metrics = runSectionsShuffled(sections);

    return { metrics, error: null };
  } catch (err) {
    return {
      metrics: null,
      error: shortErr(err, 'js benchmark harness failed'),
    };
  }
}

function runTfjsBenchmarks() {
  try {
    let tf;
    try { tf = benchmarkRequire('@tensorflow/tfjs'); } catch { return { metrics: null, error: 'tfjs not installed' }; }

    // Disable tf warnings/logs
    try { tf.env().set('PROD', true); } catch {}

    const safe = (fn) => { try { return fn(); } catch { return null; } };

    const mkVec = (n) => {
      const data = new Float32Array(n);
      for (let i = 0; i < n; i++) data[i] = i + 1;
      return data;
    };
    const mkMat = (r, c) => {
      const data = new Float32Array(r * c);
      for (let i = 0; i < r * c; i++) data[i] = i + 1;
      return data;
    };
    const mkTensor = (n) => tf.tensor1d(mkVec(n), 'float32');
    const mkTensor2d = (r, c) => tf.tensor2d(mkMat(r, c), [r, c], 'float32');

    let t100k, t1m, t10m, t100kB, t1mB;
    let tm64A, tm64B, tm256A, tm256B, tm512A, tm512B;

    const sections = [];

    sections.push({ key: 'creation', section: 'Creation', label: 'tfjs: creation benchmarks', fn: () => ({
      zeros: safe(() => benchOpsPerSec(() => { const t = tf.zeros([1000]); t.dispose(); }, 800)),
      arange: safe(() => benchOpsPerSec(() => { const t = tf.range(0, 1000); t.dispose(); }, 800)),
      linspace: safe(() => benchOpsPerSec(() => { const t = tf.linspace(0, 1, 1000); t.dispose(); }, 800)),
    })});

    sections.push({ key: 'ufunc', section: 'Ufuncs', label: 'tfjs: ufunc benchmarks', init: () => {
      t100k = mkTensor(100_000);
      t1m = FAST_MODE ? null : mkTensor(1_000_000);
      t100kB = mkTensor(100_000);
      t1mB = FAST_MODE ? null : mkTensor(1_000_000);
    }, fn: () => ({
      addAlloc: {
        k100: safe(() => benchOpsPerSec(() => { const r = tf.add(t100k, t100kB); r.dispose(); }, 80)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => { const r = tf.add(t1m, t1mB); r.dispose(); }, 10)),
      },
      multiplyAlloc: {
        k100: safe(() => benchOpsPerSec(() => { const r = tf.mul(t100k, t100kB); r.dispose(); }, 80)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => { const r = tf.mul(t1m, t1mB); r.dispose(); }, 10)),
      },
      expAlloc: {
        k100: safe(() => benchOpsPerSec(() => { const r = tf.exp(t100k); r.dispose(); }, 80)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => { const r = tf.exp(t1m); r.dispose(); }, 10)),
      },
      sinAlloc: {
        k100: safe(() => benchOpsPerSec(() => { const r = tf.sin(t100k); r.dispose(); }, 80)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => { const r = tf.sin(t1m); r.dispose(); }, 10)),
      },
    })});

    sections.push({ key: 'reductions', section: 'Reductions', label: 'tfjs: reduction benchmarks', init: () => {
      t100k = t100k || mkTensor(100_000);
      t1m = t1m || (FAST_MODE ? null : mkTensor(1_000_000));
      t10m = FAST_MODE ? null : mkTensor(LARGE_VECTOR_N);
    }, fn: () => ({
      sumCross: {
        k100: safe(() => benchOpsPerSec(() => { const r = tf.sum(t100k); r.dispose(); }, 400)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => { const r = tf.sum(t1m); r.dispose(); }, 80)),
        m10: safe(() => benchOpsPerSecSized(LARGE_VECTOR_N, () => { const r = tf.sum(t10m); r.dispose(); }, 1, undefined, { maxSamples: 2, allowAdaptiveResampling: false })),
      },
      meanCross: {
        k100: safe(() => benchOpsPerSec(() => { const r = tf.mean(t100k); r.dispose(); }, 400)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => { const r = tf.mean(t1m); r.dispose(); }, 80)),
        m10: safe(() => benchOpsPerSecSized(LARGE_VECTOR_N, () => { const r = tf.mean(t10m); r.dispose(); }, 1, undefined, { maxSamples: 2, allowAdaptiveResampling: false })),
      },
      minCross: {
        k100: safe(() => benchOpsPerSec(() => { const r = tf.min(t100k); r.dispose(); }, 400)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => { const r = tf.min(t1m); r.dispose(); }, 80)),
        m10: safe(() => benchOpsPerSecSized(LARGE_VECTOR_N, () => { const r = tf.min(t10m); r.dispose(); }, 1, undefined, { maxSamples: 2, allowAdaptiveResampling: false })),
      },
      maxCross: {
        k100: safe(() => benchOpsPerSec(() => { const r = tf.max(t100k); r.dispose(); }, 400)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => { const r = tf.max(t1m); r.dispose(); }, 80)),
        m10: safe(() => benchOpsPerSecSized(LARGE_VECTOR_N, () => { const r = tf.max(t10m); r.dispose(); }, 1, undefined, { maxSamples: 2, allowAdaptiveResampling: false })),
      },
      stdCross: {
        k100: safe(() => benchOpsPerSec(() => { tf.tidy(() => { const m = tf.moments(t100k); tf.sqrt(m.variance); }); }, 200)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => { tf.tidy(() => { const m = tf.moments(t1m); tf.sqrt(m.variance); }); }, 40)),
        m10: safe(() => benchOpsPerSecSized(LARGE_VECTOR_N, () => { tf.tidy(() => { const m = tf.moments(t10m); tf.sqrt(m.variance); }); }, 1, undefined, { maxSamples: 2, allowAdaptiveResampling: false })),
      },
      varianceCross: {
        k100: safe(() => benchOpsPerSec(() => { tf.tidy(() => { tf.moments(t100k).variance; }); }, 200)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => { tf.tidy(() => { tf.moments(t1m).variance; }); }, 40)),
        m10: safe(() => benchOpsPerSecSized(LARGE_VECTOR_N, () => { tf.tidy(() => { tf.moments(t10m).variance; }); }, 1, undefined, { maxSamples: 2, allowAdaptiveResampling: false })),
      },
    })});

    sections.push({ key: 'linalg', section: 'Linear Algebra', label: 'tfjs: linear algebra benchmarks', init: () => {
      tm64A = mkTensor2d(64, 64);
      tm64B = mkTensor2d(64, 64);
      tm256A = mkTensor2d(256, 256);
      tm256B = mkTensor2d(256, 256);
      tm512A = mkTensor2d(512, 512);
      tm512B = mkTensor2d(512, 512);
    }, fn: () => ({
      matmul: {
        k64: safe(() => benchOpsPerSec(() => { const r = tf.matMul(tm64A, tm64B); r.dispose(); }, 18)),
        k256: safe(() => benchOpsPerSec(() => { const r = tf.matMul(tm256A, tm256B); r.dispose(); }, 2)),
        k512: safe(() => benchOpsPerSec(() => { const r = tf.matMul(tm512A, tm512B); r.dispose(); }, 1)),
      },
    })});

    sections.push({ key: 'random', section: 'Random', label: 'tfjs: random benchmarks', fn: () => ({
      rand100k: safe(() => benchOpsPerSec(() => { const r = tf.randomUniform([100000]); r.dispose(); }, 40)),
      rand1m: safe(() => benchOpsPerSecSized(1_000_000, () => { const r = tf.randomUniform([1000000]); r.dispose(); }, 5)),
      randn100k: safe(() => benchOpsPerSec(() => { const r = tf.randomNormal([100000]); r.dispose(); }, 40)),
      randn1m: safe(() => benchOpsPerSecSized(1_000_000, () => { const r = tf.randomNormal([1000000]); r.dispose(); }, 5)),
    })});

    const metrics = runSectionsShuffled(sections);

    const disposeTfjsState = () => {
      try { [t100k, t1m, t10m, t100kB, t1mB, tm64A, tm64B, tm256A, tm256B, tm512A, tm512B].forEach((t) => { if (t) t.dispose(); }); } catch {}
    };
    if (BENCH_PLAN_CAPTURE) {
      registerBenchPlanCleanup(disposeTfjsState);
    } else {
      disposeTfjsState();
    }

    return { metrics, error: null };
  } catch (err) {
    return { metrics: null, error: shortErr(err, 'tfjs benchmark harness failed') };
  }
}

function runMlMatrixBenchmarks() {
  try {
    let MLMatrix;
    try { MLMatrix = benchmarkRequire('ml-matrix'); } catch { return { metrics: null, error: 'ml-matrix not installed' }; }

    const { Matrix, inverse, solve, determinant, SVD, QR: QrDecomposition } = MLMatrix;
    const safe = (fn) => { try { return fn(); } catch { return null; } };

    const mkMatrix = (n) => {
      const data = [];
      for (let i = 0; i < n; i++) {
        const row = [];
        for (let j = 0; j < n; j++) row.push(i * n + j + 1);
        data.push(row);
      }
      return new Matrix(data);
    };

    const mkWellConditionedMatrix = (n) => {
      const data = [];
      for (let i = 0; i < n; i++) {
        const row = [];
        for (let j = 0; j < n; j++) {
          row.push(i === j ? ((4 * n) + 1) : (((i * 17 + j * 13) % 5) - 2));
        }
        data.push(row);
      }
      return new Matrix(data);
    };

    let m64, m128, decomp64, decomp128, b64, b128;
    let mm64A, mm64B, mm256A, mm256B, mm512A, mm512B;

    const sections = [];

    sections.push({ key: 'linalg', section: 'Linear Algebra', label: 'ml-matrix: linear algebra benchmarks', init: () => {
      mm64A = mkMatrix(64);
      mm64B = mkMatrix(64);
      mm256A = mkMatrix(256);
      mm256B = mkMatrix(256);
      mm512A = mkMatrix(512);
      mm512B = mkMatrix(512);
    }, fn: () => ({
      matmul: {
        k64: safe(() => benchOpsPerSec(() => mm64A.mmul(mm64B), 18)),
        k256: safe(() => benchOpsPerSec(() => mm256A.mmul(mm256B), 2)),
        k512: safe(() => benchOpsPerSec(() => mm512A.mmul(mm512B), 1)),
      },
    })});

    sections.push({ key: 'decompositions', section: 'Linear Algebra', label: 'ml-matrix: decompositions benchmarks', init: () => {
      m64 = mkMatrix(64);
      m128 = mkMatrix(128);
      decomp64 = mkWellConditionedMatrix(64);
      decomp128 = mkWellConditionedMatrix(128);
      b64 = Matrix.columnVector(Array.from({ length: 64 }, (_, i) => i + 1));
      b128 = Matrix.columnVector(Array.from({ length: 128 }, (_, i) => i + 1));
    }, fn: () => ({
      svd64: safe(() => benchOpsPerSec(() => new SVD(m64), 8)),
      svd128: safe(() => benchOpsPerSec(() => new SVD(m128), 2)),
      inv64: safe(() => benchOpsPerSec(() => inverse(decomp64), 30)),
      inv128: safe(() => benchOpsPerSec(() => inverse(decomp128), 8)),
      solve64: safe(() => benchOpsPerSec(() => solve(decomp64, b64), 30)),
      solve128: safe(() => benchOpsPerSec(() => solve(decomp128, b128), 8)),
      det64: safe(() => benchOpsPerSec(() => determinant(decomp64), 60)),
      det128: safe(() => benchOpsPerSec(() => determinant(decomp128), 20)),
    })});

    const metrics = runSectionsShuffled(sections);

    return { metrics, error: null };
  } catch (err) {
    return { metrics: null, error: shortErr(err, 'ml-matrix benchmark harness failed') };
  }
}

function runMathjsBenchmarks() {
  try {
    let math;
    try { math = benchmarkRequire('mathjs'); } catch { return { metrics: null, error: 'mathjs not installed' }; }

    const safe = (fn) => { try { return fn(); } catch { return null; } };
    const mkArray = (n) => Array.from({ length: n }, (_, i) => i + 1);
    const mkMatrix = (n) => {
      const rows = [];
      for (let i = 0; i < n; i++) {
        const row = [];
        for (let j = 0; j < n; j++) row.push(i * n + j + 1);
        rows.push(row);
      }
      return rows;
    };

    let add100kA, add100kB, add1mA, add1mB, red100k, red1m, red10m;
    let mm64A, mm64B, mm256A, mm256B, mm512A, mm512B;
    let m64, m128, b64, b128;

    const sections = [];

    sections.push({ key: 'creation', section: 'Creation', label: 'mathjs: creation benchmarks', fn: () => ({
      zeros: safe(() => benchOpsPerSec(() => math.zeros([1000]), 700)),
      arange: safe(() => benchOpsPerSec(() => math.range(0, 1000).toArray(), 700)),
      linspace: null,
    })});

    sections.push({ key: 'ufunc', section: 'Ufuncs', label: 'mathjs: ufunc benchmarks', init: () => {
      add100kA = mkArray(100_000);
      add100kB = mkArray(100_000);
      add1mA = FAST_MODE ? null : mkArray(1_000_000);
      add1mB = FAST_MODE ? null : mkArray(1_000_000);
    }, fn: () => ({
      addAlloc: {
        k100: safe(() => benchOpsPerSec(() => math.add(add100kA, add100kB), 40)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => math.add(add1mA, add1mB), 6)),
      },
    })});

    sections.push({ key: 'ufuncExpanded', section: 'Ufuncs', label: 'mathjs: expanded ufunc benchmarks', init: () => {
      add100kA = add100kA || mkArray(100_000);
      add100kB = add100kB || mkArray(100_000);
      add1mA = add1mA || (FAST_MODE ? null : mkArray(1_000_000));
      add1mB = add1mB || (FAST_MODE ? null : mkArray(1_000_000));
    }, fn: () => ({
      multiply: {
        k100: safe(() => benchOpsPerSec(() => math.dotMultiply(add100kA, add100kB), 40)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => math.dotMultiply(add1mA, add1mB), 6)),
      },
      exp: {
        k100: safe(() => benchOpsPerSec(() => math.map(add100kA, Math.exp), 40)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => math.map(add1mA, Math.exp), 2)),
      },
      sin: {
        k100: safe(() => benchOpsPerSec(() => math.map(add100kA, Math.sin), 40)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => math.map(add1mA, Math.sin), 2)),
      },
    })});

    sections.push({ key: 'reductions', section: 'Reductions', label: 'mathjs: reduction benchmarks', init: () => {
      red100k = mkArray(100_000);
      red1m = FAST_MODE ? null : mkArray(1_000_000);
      red10m = FAST_MODE ? null : mkArray(LARGE_VECTOR_N);
    }, fn: () => ({
      sumCross: {
        k100: safe(() => benchOpsPerSec(() => math.sum(red100k), 300)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => math.sum(red1m), 25)),
        m10: safe(() => benchOpsPerSecSized(LARGE_VECTOR_N, () => math.sum(red10m), 2)),
      },
    })});

    sections.push({ key: 'reductionsExpanded', section: 'Reductions', label: 'mathjs: expanded reduction benchmarks', init: () => {
      red100k = red100k || mkArray(100_000);
      red1m = red1m || (FAST_MODE ? null : mkArray(1_000_000));
      red10m = red10m || (FAST_MODE ? null : mkArray(LARGE_VECTOR_N));
    }, fn: () => ({
      mean: {
        k100: safe(() => benchOpsPerSec(() => math.mean(red100k), 300)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => math.mean(red1m), 25)),
        m10: safe(() => benchOpsPerSecSized(LARGE_VECTOR_N, () => math.mean(red10m), 2)),
      },
      min: {
        k100: safe(() => benchOpsPerSec(() => math.min(red100k), 300)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => math.min(red1m), 25)),
        m10: safe(() => benchOpsPerSecSized(LARGE_VECTOR_N, () => math.min(red10m), 2)),
      },
      max: {
        k100: safe(() => benchOpsPerSec(() => math.max(red100k), 300)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => math.max(red1m), 25)),
        m10: safe(() => benchOpsPerSecSized(LARGE_VECTOR_N, () => math.max(red10m), 2)),
      },
      std: {
        k100: safe(() => benchOpsPerSec(() => math.std(red100k), 200)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => math.std(red1m), 20)),
        m10: safe(() => benchOpsPerSecSized(LARGE_VECTOR_N, () => math.std(red10m), 2)),
      },
      variance: {
        k100: safe(() => benchOpsPerSec(() => math.variance(red100k), 200)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => math.variance(red1m), 20)),
        m10: safe(() => benchOpsPerSecSized(LARGE_VECTOR_N, () => math.variance(red10m), 2)),
      },
    })});

    sections.push({ key: 'linalg', section: 'Linear Algebra', label: 'mathjs: linear algebra benchmarks', init: () => {
      mm64A = mkMatrix(64);
      mm64B = mkMatrix(64);
      mm256A = mkMatrix(256);
      mm256B = mkMatrix(256);
      mm512A = mkMatrix(512);
      mm512B = mkMatrix(512);
    }, fn: () => ({
      matmul: {
        k64: safe(() => benchOpsPerSec(() => math.multiply(mm64A, mm64B), 10)),
        k256: safe(() => benchOpsPerSec(() => math.multiply(mm256A, mm256B), 1)),
        k512: safe(() => benchOpsPerSec(() => math.multiply(mm512A, mm512B), 1)),
      },
    })});

    sections.push({ key: 'decompositions', section: 'Linear Algebra', label: 'mathjs: decompositions benchmarks', init: () => {
      const mkWellConditionedMatrix = (n) => {
        const rows = [];
        for (let i = 0; i < n; i++) {
          const row = [];
          for (let j = 0; j < n; j++) {
            row.push(i === j ? ((4 * n) + 1) : (((i * 17 + j * 13) % 5) - 2));
          }
          rows.push(row);
        }
        return rows;
      };
      m64 = mkWellConditionedMatrix(64);
      m128 = mkWellConditionedMatrix(128);
      b64 = mkArray(64).map((v) => [v]);
      b128 = mkArray(128).map((v) => [v]);
    }, fn: () => ({
      svd64: null,
      svd128: null,
      inv64: safe(() => benchOpsPerSec(() => math.inv(m64), 12)),
      inv128: safe(() => benchOpsPerSec(() => math.inv(m128), 2)),
      solve64: safe(() => benchOpsPerSec(() => math.lusolve(m64, b64), 12)),
      solve128: safe(() => benchOpsPerSec(() => math.lusolve(m128, b128), 2)),
      det64: safe(() => benchOpsPerSec(() => math.det(m64), 20)),
      det128: safe(() => benchOpsPerSec(() => math.det(m128), 4)),
    })});

    const metrics = runSectionsShuffled(sections);

    return { metrics, error: null };
  } catch (err) {
    return { metrics: null, error: shortErr(err, 'mathjs benchmark harness failed') };
  }
}

function runNumjsParityBenchmarks() {
  try {
    const nj = benchmarkRequire('./numjs-numeric.cjs');
    const safe = (fn) => {
      try {
        return fn();
      } catch {
        return null;
      }
    };

    let arr2d, arr10k, arr100k, arr1m, arr10m, conA100k, conB100k;
    let add100kA, add100kB, add1mA, add1mB;
    let mm64A, mm64B, mm256A, mm256B, mm512A, mm512B;

    const sections = [];

    sections.push({ key: 'creation', section: 'Creation', label: 'numjs: creation benchmarks', fn: () => ({
      zeros: benchOpsPerSec(() => nj.zeros([1000]), 600),
      arange: benchOpsPerSec(() => nj.arange(1000), 600),
    })});

    sections.push({ key: 'arrayManipulation', section: 'Array Manipulation', label: 'numjs: array manipulation benchmarks', init: () => {
      arr2d = arr2d || nj.arange(10000).reshape(100, 100);
      arr10k = arr10k || nj.arange(10000);
      arr100k = arr100k || nj.arange(100000);
    }, fn: () => ({
      transpose: benchOpsPerSec(() => arr2d.T, 10000),
      reshape: benchOpsPerSec(() => arr10k.reshape(100, 100), 5000),
      sliceStep: benchOpsPerSec(() => arr100k.slice([null, null, 2]), 1000),
      flatten: benchOpsPerSec(() => arr2d.T.flatten(), 150),
    })});

    sections.push({ key: 'indexing', section: 'Indexing', label: 'numjs: indexing benchmarks', init: () => {
      arr2d = arr2d || nj.arange(10000).reshape(100, 100);
      arr100k = arr100k || nj.arange(100000);
    }, fn: () => ({
      slice1d: benchOpsPerSec(() => arr100k.slice([null, null, 2]), 1000),
      slice2d: benchOpsPerSec(() => arr2d.slice([10, 50], [20, 80]), 2000),
    })});

    sections.push({ key: 'ufunc', section: 'Ufuncs', label: 'numjs: ufunc benchmarks', init: () => {
      add100kA = nj.arange(100000);
      add100kB = nj.arange(100000);
      add1mA = FAST_MODE ? null : nj.arange(1000000);
      add1mB = FAST_MODE ? null : nj.arange(1000000);
    }, fn: () => ({
      addAlloc: {
        k100: safe(() => benchOpsPerSec(() => nj.add(add100kA, add100kB), 120)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => nj.add(add1mA, add1mB), 30)),
      },
    })});

    sections.push({ key: 'reductions', section: 'Reductions', label: 'numjs: reduction benchmarks', init: () => {
      arr100k = arr100k || nj.arange(100000);
      arr1m = FAST_MODE ? null : nj.arange(1000000);
      arr10m = FAST_MODE ? null : nj.arange(LARGE_VECTOR_N);
    }, fn: () => ({
      sumCross: {
        k100: safe(() => benchOpsPerSec(() => nj.sum(arr100k), 400)),
        m1: safe(() => benchOpsPerSecSized(1_000_000, () => nj.sum(arr1m), 80)),
        m10: safe(() => benchOpsPerSecSized(LARGE_VECTOR_N, () => nj.sum(arr10m), 8)),
      },
    })});

    sections.push({ key: 'sorting', section: 'Sorting', label: 'numjs: sorting benchmarks', fn: () => ({
      sort1k: null,
      sort100k: null,
      sort1m: null,
    })});

    sections.push({ key: 'concat', section: 'Concatenation', label: 'numjs: concatenation benchmarks', init: () => {
      conA100k = nj.arange(100000);
      conB100k = nj.arange(100000);
    }, fn: () => ({
      c2x100k: benchOpsPerSec(() => nj.concatenate([conA100k, conB100k]), 70),
    })});

    sections.push({ key: 'linalg', section: 'Linear Algebra', label: 'numjs: linear algebra benchmarks', init: () => {
      mm64A = nj.arange(64 * 64).reshape(64, 64);
      mm64B = nj.arange(64 * 64).reshape(64, 64);
      mm256A = nj.arange(256 * 256).reshape(256, 256);
      mm256B = nj.arange(256 * 256).reshape(256, 256);
      mm512A = nj.arange(512 * 512).reshape(512, 512);
      mm512B = nj.arange(512 * 512).reshape(512, 512);
    }, fn: () => ({
      matmul: {
        k64: safe(() => benchOpsPerSec(() => nj.dot(mm64A, mm64B), 18)),
        k256: safe(() => benchOpsPerSec(() => nj.dot(mm256A, mm256B), 2)),
        k512: safe(() => benchOpsPerSec(() => nj.dot(mm512A, mm512B), 1)),
      },
    })});

    const metrics = runSectionsShuffled(sections);

    return { metrics, error: null };
  } catch (err) {
    return {
      metrics: null,
      error: shortErr(err, 'numjs benchmark harness failed'),
    };
  }
}

const PY_SECTION_KEY_MAP = {
  'Creation': ['creation'],
  'Array Manipulation': ['arrayManipulation'],
  'Indexing': ['indexing'],
  'Ufuncs': ['ufunc', 'ufuncExpanded'],
  'Reductions': ['reductions', 'reductionsExpanded'],
  'Sorting': ['sorting'],
  'Concatenation': ['concat'],
  'Linear Algebra': ['linalg'],
  'Random': ['random'],
  'FFT': ['fft'],
};
const REQUESTED_PY_SECTIONS = REQUESTED_SECTIONS
  ? Array.from(REQUESTED_SECTIONS)
    .flatMap((name) => PY_SECTION_KEY_MAP[name] || [])
    .filter(Boolean)
  : [];

const PYTHON_PARITY_BENCH = `
import json, time
import numpy as np

SAMPLES = ${BENCH_SAMPLES}
BENCH_ROUNDS = ${BENCH_ROUNDS}
FAST_MODE = ${FAST_MODE ? 'True' : 'False'}
STABLE_MODE = ${STABLE_MODE ? 'True' : 'False'}
STABLE_SAMPLE_RSD_TARGET = ${STABLE_SAMPLE_RSD_TARGET}
STABLE_MAX_SAMPLES = ${STABLE_MAX_SAMPLES}
STABLE_MAX_ADAPTIVE_EXTRA_S = ${STABLE_MAX_ADAPTIVE_EXTRA_MS / 1000}
MICRO_SAMPLE_REPEAT_COUNT = ${MICRO_SAMPLE_REPEAT_COUNT}
MICRO_SAMPLE_REPS_MIN = ${MICRO_SAMPLE_REPS_MIN}
MICRO_SAMPLE_REPS_MAX = ${MICRO_SAMPLE_REPS_MAX}
MICRO_SIZE_THRESHOLD = ${MICRO_SIZE_THRESHOLD}
MAX_BENCH_N = 100000
LARGE_VECTOR_N = ${LARGE_VECTOR_N}
REQUESTED_SECTIONS = set(${JSON.stringify(REQUESTED_PY_SECTIONS)})

def bench_median(vals):
    valid = sorted([v for v in vals if isinstance(v, (int, float)) and v == v and v != float('inf') and v != float('-inf')])
    if not valid:
        return None
    n = len(valid)
    mid = n // 2
    return (valid[mid - 1] + valid[mid]) / 2 if n % 2 == 0 else valid[mid]

def bench_trimmed_mean(vals, trim_frac=0.2):
    valid = sorted([v for v in vals if isinstance(v, (int, float)) and v == v and v != float('inf') and v != float('-inf')])
    if len(valid) <= 2:
        return bench_median(vals)
    trim_count = max(1, int(len(valid) * trim_frac))
    trimmed = valid[trim_count:len(valid) - trim_count]
    if not trimmed:
        return bench_median(vals)
    return sum(trimmed) / len(trimmed)

MIN_SAMPLE_DURATION = ${STABLE_MIN_SAMPLE_DURATION_MS / 1000} if STABLE_MODE else 0.01

def bench(fn, reps, warmup=8, size_hint=None):
    effective_warmup = max(3, warmup)
    for _ in range(effective_warmup):
        fn()

    effective_reps = reps
    probe_reps = max(1, min(reps, 64))
    t0 = time.perf_counter()
    for _ in range(probe_reps):
        fn()
    probe_dt = time.perf_counter() - t0
    if probe_dt > 0:
        dt_per_rep = probe_dt / probe_reps
        projected_dt = dt_per_rep * reps
        if projected_dt > 0 and projected_dt < MIN_SAMPLE_DURATION:
            effective_reps = max(reps, int((MIN_SAMPLE_DURATION / dt_per_rep)) + 1)

    effective_samples = max(SAMPLES, 9) if (BENCH_ROUNDS == 1 and reps <= 5) else SAMPLES
    use_micro_sample_median = ((size_hint is not None and size_hint <= MICRO_SIZE_THRESHOLD)
                               or (MICRO_SAMPLE_REPS_MIN <= reps <= MICRO_SAMPLE_REPS_MAX))
    micro_sample_repeats = MICRO_SAMPLE_REPEAT_COUNT if use_micro_sample_median else 1

    samples = []
    for _ in range(effective_samples):
        per_sample = []
        for _ in range(micro_sample_repeats):
            fn(); fn(); fn()
            t0 = time.perf_counter()
            for _ in range(effective_reps):
                fn()
            dt = time.perf_counter() - t0
            if dt > 0:
                per_sample.append(effective_reps / dt)
        sample_median = bench_median(per_sample)
        if sample_median is not None:
            samples.append(sample_median)
    if STABLE_MODE and len(samples) >= 2:
        adaptive_t0 = time.perf_counter()
        def bench_rsd(vals):
            valid = [v for v in vals if isinstance(v, (int, float)) and v == v and v != float('inf') and v != float('-inf')]
            if len(valid) <= 1:
                return 0.0
            m = sum(valid) / len(valid)
            if m <= 0:
                return 0.0
            var = sum((x - m) ** 2 for x in valid) / (len(valid) - 1)
            return (var ** 0.5) / m * 100.0
        rsd = bench_rsd(samples)
        while len(samples) < STABLE_MAX_SAMPLES and rsd > STABLE_SAMPLE_RSD_TARGET:
            if (time.perf_counter() - adaptive_t0) >= STABLE_MAX_ADAPTIVE_EXTRA_S:
                break
            fn(); fn(); fn()
            t0 = time.perf_counter()
            for _ in range(effective_reps):
                fn()
            dt = time.perf_counter() - t0
            if dt <= 0:
                break
            samples.append(effective_reps / dt)
            rsd = bench_rsd(samples)
    return bench_trimmed_mean(samples)

def bench_sized(n, fn, reps, warmup=8):
    if FAST_MODE and n > MAX_BENCH_N:
        return None
    return bench(fn, reps, warmup=warmup, size_hint=n)

data1k = list(range(1000))
arr2d = np.arange(10000, dtype=np.float64).reshape(100, 100)
arr10k = np.arange(10000, dtype=np.float64)
arr100k = np.arange(100000, dtype=np.float64)
arr1k = np.arange(1000, dtype=np.float64)
arr1m = np.arange(1000000, dtype=np.float64) if not FAST_MODE else None
arr10m = np.arange(LARGE_VECTOR_N, dtype=np.float64) if not FAST_MODE else None
mask1k = (np.arange(1000) % 2) == 0
idx1k = np.arange(1000)
pair_rows_1k = np.arange(1000) % 100
pair_cols_1k = (np.arange(1000) * 7) % 100

add100k_a = np.arange(100000, dtype=np.float64)
add100k_b = np.arange(100000, dtype=np.float64)
add1m_a = np.arange(1000000, dtype=np.float64) if not FAST_MODE else None
add1m_b = np.arange(1000000, dtype=np.float64) if not FAST_MODE else None
add100k_out = np.empty(100000, dtype=np.float64)
add1m_out = np.empty(1000000, dtype=np.float64) if not FAST_MODE else None

rng = np.random.default_rng(42)
sort1k_arr = rng.permutation(1000).astype(np.float64)
sort100k_arr = rng.permutation(100000).astype(np.float64)
sort1m_arr = rng.permutation(1000000).astype(np.float64) if not FAST_MODE else None

mm64_a = np.arange(64 * 64, dtype=np.float64).reshape(64, 64)
mm64_b = np.arange(64 * 64, dtype=np.float64).reshape(64, 64)
mm256_a = np.arange(256 * 256, dtype=np.float64).reshape(256, 256)
mm256_b = np.arange(256 * 256, dtype=np.float64).reshape(256, 256)
mm512_a = np.arange(512 * 512, dtype=np.float64).reshape(512, 512)
mm512_b = np.arange(512 * 512, dtype=np.float64).reshape(512, 512)

def mk_invertible(n):
    m = np.empty((n, n), dtype=np.float64)
    for i in range(n):
        for j in range(n):
            m[i, j] = ((4 * n) + 1) if i == j else (((i * 17 + j * 13) % 5) - 2)
    return m

decomp64 = mk_invertible(64)
decomp128 = mk_invertible(128)
b64 = np.arange(64, dtype=np.float64)
b128 = np.arange(128, dtype=np.float64)

import random as _rng

def _run_sections(sections):
    items = list(sections.items())
    if REQUESTED_SECTIONS:
        items = [(k, fn) for (k, fn) in items if k in REQUESTED_SECTIONS]
    _rng.shuffle(items)
    out = {}
    for key, fn in items:
        out[key] = fn()
    return out

out = _run_sections({
  'creation': lambda: {
    'zeros': bench(lambda: np.zeros(1000), 800),
    'arange': bench(lambda: np.arange(1000), 800),
    'linspace': bench(lambda: np.linspace(0, 1, 1000), 800),
    'arrayFromJs': bench(lambda: np.array(data1k, dtype=np.float64), 500),
  },
  'arrayManipulation': lambda: {
    'transpose': bench(lambda: arr2d.T, 20000),
    'reshape': bench(lambda: arr10k.reshape((100, 100)), 10000),
    'sliceStep': bench(lambda: arr100k[::2], 3000),
    'copy': bench(lambda: arr1k.copy(), 12000),
    'flatten': bench(lambda: arr2d.T.flatten(), 300),
    'astype': bench(lambda: arr10k.astype(np.int32), 300),
  },
  'indexing': lambda: {
    'slice1d': bench(lambda: arr100k[::2], 3000),
    'slice2d': bench(lambda: arr2d[10:50, 20:80], 5000),
    'ellipsisCol0': bench(lambda: arr2d[..., 0], 5000),
    'booleanMask': bench(lambda: arr1k[mask1k], 2500),
    'take1k': bench(lambda: np.take(arr100k, idx1k), 800),
    'pairedFancy1k': bench(lambda: arr2d[pair_rows_1k, pair_cols_1k], 1200),
  },
  'random': lambda: {
    'rand100k': bench(lambda: rng.random(100000), 80),
    'rand1m': bench_sized(1000000, lambda: rng.random(1000000), 8),
    'randn100k': bench(lambda: rng.standard_normal(100000), 80),
    'randn1m': bench_sized(1000000, lambda: rng.standard_normal(1000000), 8),
    'randint100k': bench(lambda: rng.integers(0, 100, 100000), 80),
    'randint1m': bench_sized(1000000, lambda: rng.integers(0, 100, 1000000), 2),
  },
  'ufunc': lambda: {
    'addAlloc': {
      'k100': bench(lambda: np.add(add100k_a, add100k_b), 120),
      'm1': bench_sized(1000000, lambda: np.add(add1m_a, add1m_b), 30),
    },
    'addPrealloc': {
      'k100': bench(lambda: np.add(add100k_a, add100k_b, out=add100k_out), 120),
      'm1': bench_sized(1000000, lambda: np.add(add1m_a, add1m_b, out=add1m_out), 30),
    },
    'ndOnly': {
      'add': {
        'k100': bench(lambda: np.add(add100k_a, add100k_b), 120),
        'm10': bench_sized(LARGE_VECTOR_N, lambda: np.add(arr10m, arr10m), 4),
      },
      'multiply': {
        'k100': bench(lambda: np.multiply(add100k_a, add100k_b), 120),
        'm10': bench_sized(LARGE_VECTOR_N, lambda: np.multiply(arr10m, arr10m), 4),
      },
      'sqrt': {
        'k100': bench(lambda: np.sqrt(add100k_a), 120),
        'm10': bench_sized(LARGE_VECTOR_N, lambda: np.sqrt(arr10m), 4),
      },
      'abs': {
        'k100': bench(lambda: np.abs(add100k_a), 120),
        'm10': bench_sized(LARGE_VECTOR_N, lambda: np.abs(arr10m), 4),
      },
      'power': {
        'k100': bench(lambda: np.power(add100k_a, 2), 40),
        'm10': bench_sized(LARGE_VECTOR_N, lambda: np.power(arr10m, 2), 1),
      },
    },
  },
  'ufuncExpanded': lambda: {
    'multiply': {
      'k100': bench(lambda: np.multiply(add100k_a, add100k_b), 120),
      'm1': bench_sized(1000000, lambda: np.multiply(add1m_a, add1m_b), 30),
    },
    'exp': {
      'k100': bench(lambda: np.exp(add100k_a), 120),
      'm1': bench_sized(1000000, lambda: np.exp(add1m_a), 30),
    },
    'sin': {
      'k100': bench(lambda: np.sin(add100k_a), 120),
      'm1': bench_sized(1000000, lambda: np.sin(add1m_a), 30),
    },
    'fma': {
      'k100': bench(lambda: np.add(np.multiply(add100k_a, add100k_b), add100k_a), 90),
      'm1': bench_sized(1000000, lambda: np.add(np.multiply(add1m_a, add1m_b), add1m_a), 20),
    },
  },
  'reductions': lambda: {
    'sumCross': {
      'k100': bench(lambda: np.sum(arr100k), 400),
      'm1': bench_sized(1000000, lambda: np.sum(arr1m), 80),
      'm10': bench_sized(LARGE_VECTOR_N, lambda: np.sum(arr10m), 8),
    },
    'cumsum': {
      'k1': bench(lambda: np.cumsum(arr1k), 700),
      'k100': bench(lambda: np.cumsum(arr100k), 80),
      'm1': bench_sized(1000000, lambda: np.cumsum(arr1m), 16),
    },
  },
  'sorting': lambda: {
    'sort1k': bench(lambda: np.sort(sort1k_arr), 600),
    'sort100k': bench(lambda: np.sort(sort100k_arr), 80),
    'sort1m': bench_sized(1000000, lambda: np.sort(sort1m_arr), 15),
  },
  'concat': lambda: {
    'c2x1k': bench(lambda: np.concatenate((arr1k, arr1k)), 600),
    'c2x100k': bench(lambda: np.concatenate((arr100k, arr100k)), 80),
  },
  'linalg': lambda: {
    'matmul': {
      'k64': bench(lambda: np.matmul(mm64_a, mm64_b), 18),
      'k256': bench(lambda: np.matmul(mm256_a, mm256_b), 2),
      'k512': bench(lambda: np.matmul(mm512_a, mm512_b), 1),
    },
    'svd64': bench(lambda: np.linalg.svd(decomp64), 8),
    'svd128': bench(lambda: np.linalg.svd(decomp128), 2),
    'inv64': bench(lambda: np.linalg.inv(decomp64), 30),
    'inv128': bench(lambda: np.linalg.inv(decomp128), 8),
    'solve64': bench(lambda: np.linalg.solve(decomp64, b64), 30),
    'solve128': bench(lambda: np.linalg.solve(decomp128, b128), 8),
    'det64': bench(lambda: np.linalg.det(decomp64), 60),
    'det128': bench(lambda: np.linalg.det(decomp128), 20),
  },
  'reductionsExpanded': lambda: {
    'mean': {
      'k100': bench(lambda: np.mean(arr100k), 400),
      'm1': bench_sized(1000000, lambda: np.mean(arr1m), 80),
      'm10': bench_sized(LARGE_VECTOR_N, lambda: np.mean(arr10m), 8),
    },
    'min': {
      'k100': bench(lambda: np.min(arr100k), 400),
      'm1': bench_sized(1000000, lambda: np.min(arr1m), 80),
      'm10': bench_sized(LARGE_VECTOR_N, lambda: np.min(arr10m), 8),
    },
    'max': {
      'k100': bench(lambda: np.max(arr100k), 400),
      'm1': bench_sized(1000000, lambda: np.max(arr1m), 80),
      'm10': bench_sized(LARGE_VECTOR_N, lambda: np.max(arr10m), 8),
    },
    'std': {
      'k100': bench(lambda: np.std(arr100k), 200),
      'm1': bench_sized(1000000, lambda: np.std(arr1m), 40),
      'm10': bench_sized(LARGE_VECTOR_N, lambda: np.std(arr10m), 2),
    },
    'variance': {
      'k100': bench(lambda: np.var(arr100k), 200),
      'm1': bench_sized(1000000, lambda: np.var(arr1m), 40),
      'm10': bench_sized(LARGE_VECTOR_N, lambda: np.var(arr10m), 2),
    },
  },
  'fft': lambda: {
    'fft256': bench(lambda: np.fft.fft(np.arange(256, dtype=np.float64)), 400),
    'fft1024': bench(lambda: np.fft.fft(np.arange(1024, dtype=np.float64)), 120),
    'fft4096': bench(lambda: np.fft.fft(np.arange(4096, dtype=np.float64)), 30),
    'rfft256': bench(lambda: np.fft.rfft(np.arange(256, dtype=np.float64)), 400),
    'rfft1024': bench(lambda: np.fft.rfft(np.arange(1024, dtype=np.float64)), 120),
    'rfft4096': bench(lambda: np.fft.rfft(np.arange(4096, dtype=np.float64)), 30),
  },
})

print(json.dumps(out))
`;

function runNumpyParityBenchmarks() {
  const proc = spawnSync(PYTHON_BIN, ['-c', PYTHON_PARITY_BENCH], {
    cwd: ROOT,
    env: benchmarkProcessEnv(),
    encoding: 'utf-8',
    timeout: 180000,
  });

  if (proc.error) {
    return {
      metrics: null,
      error: shortErr(proc.error, 'python execution failed'),
    };
  }

  if (proc.status !== 0) {
    return {
      metrics: null,
      error: shortErr(proc.stderr || proc.stdout, `python exited with code ${proc.status}`),
    };
  }

  try {
    return {
      metrics: JSON.parse(proc.stdout),
      error: null,
    };
  } catch (err) {
    return {
      metrics: null,
      error: shortErr(err, 'failed to parse NumPy benchmark output'),
    };
  }
}

function buildDynamicParityRows(parity) {
  const ndarxError = parity.ndarx.error;
  const jsError = parity.js.error;
  const numjsError = parity.numjs.error;
  const numpyError = parity.numpy.error;

  const ndarxValue = (path) => {
    const value = readMetric(parity.ndarx.metrics, path);
    if (value != null) return metricOrNA(value, 'ndarx benchmark did not produce a value');
    if (ndarxError) return `N/A (ndarx benchmark failed: ${ndarxError})`;
    return 'N/A (ndarx benchmark did not produce a value)';
  };

  const numjsValue = (path, noApiReason) => {
    const value = readMetric(parity.numjs.metrics, path);
    if (value != null) return metricOrNA(value, noApiReason);
    if (noApiReason && noApiReason.startsWith('no ')) return `N/A (${noApiReason})`;
    if (numjsError) return `N/A (numjs benchmark failed: ${numjsError})`;
    return `N/A (${noApiReason || 'numjs benchmark did not produce a value'})`;
  };

  const jsValue = (path, fallbackReason = 'js benchmark did not produce a value') => {
    const value = readMetric(parity.js.metrics, path);
    if (value != null) return metricOrNA(value, fallbackReason);
    if (jsError) return `N/A (js benchmark failed: ${jsError})`;
    return `N/A (${fallbackReason})`;
  };

  const numpyValue = (path) => {
    const value = readMetric(parity.numpy.metrics, path);
    if (value != null) return metricOrNA(value, 'NumPy benchmark did not produce a value');
    if (numpyError) return `N/A (NumPy benchmark failed: ${numpyError})`;
    return 'N/A (NumPy benchmark did not produce a value)';
  };

  const tfjsError = parity.tfjs.error;
  const tfjsValue = (path, noApiReason) => {
    const value = readMetric(parity.tfjs.metrics, path);
    if (value != null) return metricOrNA(value, noApiReason);
    if (noApiReason && noApiReason.startsWith('no ')) return `N/A (${noApiReason})`;
    if (tfjsError) return `N/A (TensorFlow.js: ${tfjsError})`;
    return `N/A (${noApiReason || 'TensorFlow.js benchmark did not produce a value'})`;
  };

  const mlMatrixError = parity.mlMatrix.error;
  const mlMatrixValue = (path, noApiReason) => {
    const value = readMetric(parity.mlMatrix.metrics, path);
    if (value != null) return metricOrNA(value, noApiReason);
    if (noApiReason && noApiReason.startsWith('no ')) return `N/A (${noApiReason})`;
    if (mlMatrixError) return `N/A (ml-matrix: ${mlMatrixError})`;
    return `N/A (${noApiReason || 'ml-matrix benchmark did not produce a value'})`;
  };

  const mathjsError = parity.mathjs.error;
  const mathjsValue = (path, noApiReason) => {
    const value = readMetric(parity.mathjs.metrics, path);
    if (value != null) return metricOrNA(value, noApiReason);
    if (noApiReason && noApiReason.startsWith('no ')) return `N/A (${noApiReason})`;
    if (mathjsError) return `N/A (mathjs: ${mathjsError})`;
    return `N/A (${noApiReason || 'mathjs benchmark did not produce a value'})`;
  };

  const fftjsError = parity.fftjs.error;
  const fftjsValue = (path, noApiReason) => {
    const value = readMetric(parity.fftjs.metrics, path);
    if (value != null) return metricOrNA(value, noApiReason);
    if (noApiReason && noApiReason.startsWith('no ')) return `N/A (${noApiReason})`;
    if (fftjsError) return `N/A (fft.js: ${fftjsError})`;
    return `N/A (${noApiReason || 'fft.js benchmark did not produce a value'})`;
  };

  return {
    creation: {
      ndarx: ['**ndarx**', ndarxValue(['creation', 'zeros']), ndarxValue(['creation', 'arange']), ndarxValue(['creation', 'linspace']), ndarxValue(['creation', 'arrayFromJs'])],
      tfjs: ['TensorFlow.js', tfjsValue(['creation', 'zeros']), tfjsValue(['creation', 'arange']), tfjsValue(['creation', 'linspace']), 'N/A (no direct array-from-JS-data API)'],
      mathjs: ['mathjs', mathjsValue(['creation', 'zeros']), mathjsValue(['creation', 'arange']), mathjsValue(['creation', 'linspace'], 'no direct linspace API in mathjs core'), mathjsValue(['creation', 'arrayFromJs'])],
      numjs: ['numjs', numjsValue(['creation', 'zeros']), numjsValue(['creation', 'arange']), numjsValue(['creation', 'linspace'], 'no direct linspace API in numjs 0.16.1'), numjsValue(['creation', 'arrayFromJs'])],
      numpy: ['NumPy', numpyValue(['creation', 'zeros']), numpyValue(['creation', 'arange']), numpyValue(['creation', 'linspace']), numpyValue(['creation', 'arrayFromJs'])],
    },
    arrayManipulation: {
      ndarx: ['**ndarx**', ndarxValue(['arrayManipulation', 'transpose']), ndarxValue(['arrayManipulation', 'reshape']), ndarxValue(['arrayManipulation', 'sliceStep']), ndarxValue(['arrayManipulation', 'copy']), ndarxValue(['arrayManipulation', 'flatten']), ndarxValue(['arrayManipulation', 'astype'])],
      numjs: ['numjs', numjsValue(['arrayManipulation', 'transpose']), numjsValue(['arrayManipulation', 'reshape']), numjsValue(['arrayManipulation', 'sliceStep']), numjsValue(['arrayManipulation', 'copy']), numjsValue(['arrayManipulation', 'flatten']), numjsValue(['arrayManipulation', 'astype'], 'no direct astype API in numjs 0.16.1')],
      numpy: ['NumPy', numpyValue(['arrayManipulation', 'transpose']), numpyValue(['arrayManipulation', 'reshape']), numpyValue(['arrayManipulation', 'sliceStep']), numpyValue(['arrayManipulation', 'copy']), numpyValue(['arrayManipulation', 'flatten']), numpyValue(['arrayManipulation', 'astype'])],
    },
    indexing: {
      ndarx: ['**ndarx**', ndarxValue(['indexing', 'slice1d']), ndarxValue(['indexing', 'slice2d']), ndarxValue(['indexing', 'ellipsisCol0']), ndarxValue(['indexing', 'booleanMask']), ndarxValue(['indexing', 'take1k']), ndarxValue(['indexing', 'pairedFancy1k'])],
      numjs: ['numjs', numjsValue(['indexing', 'slice1d']), numjsValue(['indexing', 'slice2d']), numjsValue(['indexing', 'ellipsisCol0'], 'no NumPy-like ellipsis indexing API in numjs 0.16.1'), numjsValue(['indexing', 'booleanMask'], 'no direct boolean-mask indexing API in numjs 0.16.1'), numjsValue(['indexing', 'take1k'], 'no direct take API in numjs 0.16.1'), numjsValue(['indexing', 'pairedFancy1k'], 'no paired fancy indexing API in numjs 0.16.1')],
      numpy: ['NumPy', numpyValue(['indexing', 'slice1d']), numpyValue(['indexing', 'slice2d']), numpyValue(['indexing', 'ellipsisCol0']), numpyValue(['indexing', 'booleanMask']), numpyValue(['indexing', 'take1k']), numpyValue(['indexing', 'pairedFancy1k'])],
    },
    ufunc: {
      ndarxAddAlloc: ['**ndarx** (alloc output)', ndarxValue(['ufunc', 'addAlloc', 'k100']), ndarxValue(['ufunc', 'addAlloc', 'm1'])],
      ndarxAddPrealloc: ['**ndarx** `add(..., { out })` (prealloc)', ndarxValue(['ufunc', 'addPrealloc', 'k100']), ndarxValue(['ufunc', 'addPrealloc', 'm1'])],
      mathjsAddAlloc: ['mathjs (alloc output)', mathjsValue(['ufunc', 'addAlloc', 'k100']), mathjsValue(['ufunc', 'addAlloc', 'm1'])],
      ndarrayOpsAddPrealloc: ['ndarray-ops (prealloc)', jsValue(['ufunc', 'addPrealloc', 'ndarrayOps', 'k100']), jsValue(['ufunc', 'addPrealloc', 'ndarrayOps', 'm1'])],
      numjsAddAlloc: ['numjs (alloc output)', numjsValue(['ufunc', 'addAlloc', 'k100']), numjsValue(['ufunc', 'addAlloc', 'm1'])],
      float64AddPrealloc: ['Float64Array loop (prealloc)', jsValue(['ufunc', 'addPrealloc', 'float64', 'k100']), jsValue(['ufunc', 'addPrealloc', 'float64', 'm1'])],
      numpyAddAlloc: ['NumPy `np.add` (alloc)', numpyValue(['ufunc', 'addAlloc', 'k100']), numpyValue(['ufunc', 'addAlloc', 'm1'])],
      numpyAddPrealloc: ['NumPy `np.add` (prealloc out=)', numpyValue(['ufunc', 'addPrealloc', 'k100']), numpyValue(['ufunc', 'addPrealloc', 'm1'])],
      ndarxOnly: [
        ['`add` (array + array)', ndarxValue(['ufunc', 'ndOnly', 'add', 'k100']), ndarxValue(['ufunc', 'ndOnly', 'add', 'm10'])],
        ['`multiply` (array × array)', ndarxValue(['ufunc', 'ndOnly', 'multiply', 'k100']), ndarxValue(['ufunc', 'ndOnly', 'multiply', 'm10'])],
        ['`sqrt`', ndarxValue(['ufunc', 'ndOnly', 'sqrt', 'k100']), ndarxValue(['ufunc', 'ndOnly', 'sqrt', 'm10'])],
        ['`abs`', ndarxValue(['ufunc', 'ndOnly', 'abs', 'k100']), ndarxValue(['ufunc', 'ndOnly', 'abs', 'm10'])],
        ['`power` (array ** scalar)', ndarxValue(['ufunc', 'ndOnly', 'power', 'k100']), ndarxValue(['ufunc', 'ndOnly', 'power', 'm10'])],
      ],
      ndarxBroadcast: [
        ['`add`', '(10K,) + (1,) scalar broadcast', ndarxValue(['ufunc', 'broadcast', 'addScalar'])],
        ['`add`', '(100,100) + (100,) row broadcast', ndarxValue(['ufunc', 'broadcast', 'addRow'])],
        ['`add`', '(100,100) + (100,1) column broadcast', ndarxValue(['ufunc', 'broadcast', 'addCol'])],
        ['`multiply`', '(10,1,100) × (1,10,1) 3-D broadcast', ndarxValue(['ufunc', 'broadcast', 'multiply3d'])],
      ],
    },
    reductions: {
      ndarxSumCross: ['**ndarx** (parallel)', ndarxValue(['reductions', 'sumCross', 'k100']), ndarxValue(['reductions', 'sumCross', 'm1']), ndarxValue(['reductions', 'sumCross', 'm10'])],
      mathjsSumCross: ['mathjs', mathjsValue(['reductions', 'sumCross', 'k100']), mathjsValue(['reductions', 'sumCross', 'm1']), mathjsValue(['reductions', 'sumCross', 'm10'], 'no 10M benchmark in mathjs harness')],
      ndarrayOpsSumCross: ['ndarray-ops', jsValue(['reductions', 'sumCross', 'ndarrayOps', 'k100']), jsValue(['reductions', 'sumCross', 'ndarrayOps', 'm1']), jsValue(['reductions', 'sumCross', 'ndarrayOps', 'm10'])],
      numjsSumCross: ['numjs', numjsValue(['reductions', 'sumCross', 'k100']), numjsValue(['reductions', 'sumCross', 'm1']), numjsValue(['reductions', 'sumCross', 'm10'])],
      float64SumCross: ['Float64Array loop', jsValue(['reductions', 'sumCross', 'float64', 'k100']), jsValue(['reductions', 'sumCross', 'float64', 'm1']), jsValue(['reductions', 'sumCross', 'float64', 'm10'])],
      numpySumCross: ['NumPy `np.sum`', numpyValue(['reductions', 'sumCross', 'k100']), numpyValue(['reductions', 'sumCross', 'm1']), numpyValue(['reductions', 'sumCross', 'm10'])],
      ndarxOnly: [
        ['`sumAll`', ndarxValue(['reductions', 'ndOnly', 'sumAll', 'k1']), ndarxValue(['reductions', 'ndOnly', 'sumAll', 'k100']), ndarxValue(['reductions', 'ndOnly', 'sumAll', 'm10'])],
        ['`meanAll`', ndarxValue(['reductions', 'ndOnly', 'meanAll', 'k1']), ndarxValue(['reductions', 'ndOnly', 'meanAll', 'k100']), ndarxValue(['reductions', 'ndOnly', 'meanAll', 'm10'])],
        ['`minAll`', ndarxValue(['reductions', 'ndOnly', 'minAll', 'k1']), ndarxValue(['reductions', 'ndOnly', 'minAll', 'k100']), ndarxValue(['reductions', 'ndOnly', 'minAll', 'm10'])],
        ['`maxAll`', ndarxValue(['reductions', 'ndOnly', 'maxAll', 'k1']), ndarxValue(['reductions', 'ndOnly', 'maxAll', 'k100']), ndarxValue(['reductions', 'ndOnly', 'maxAll', 'm10'])],
        ['`argminAll`', ndarxValue(['reductions', 'ndOnly', 'argminAll', 'k1']), ndarxValue(['reductions', 'ndOnly', 'argminAll', 'k100']), ndarxValue(['reductions', 'ndOnly', 'argminAll', 'm10'])],
        ['`argmaxAll`', ndarxValue(['reductions', 'ndOnly', 'argmaxAll', 'k1']), ndarxValue(['reductions', 'ndOnly', 'argmaxAll', 'k100']), ndarxValue(['reductions', 'ndOnly', 'argmaxAll', 'm10'])],
      ],
      ndarxCumsum: ['**ndarx** `cumsum`', ndarxValue(['reductions', 'cumsum', 'k1']), ndarxValue(['reductions', 'cumsum', 'k100']), ndarxValue(['reductions', 'cumsum', 'm1'])],
      float64Cumsum: ['Float64Array loop (prealloc)', jsValue(['reductions', 'cumsum', 'float64', 'k1']), jsValue(['reductions', 'cumsum', 'float64', 'k100']), jsValue(['reductions', 'cumsum', 'float64', 'm1'])],
      numpyCumsum: ['NumPy `np.cumsum`', numpyValue(['reductions', 'cumsum', 'k1']), numpyValue(['reductions', 'cumsum', 'k100']), numpyValue(['reductions', 'cumsum', 'm1'])],
    },
    sorting: {
      ndarx: ['**ndarx**', ndarxValue(['sorting', 'sort1k']), ndarxValue(['sorting', 'sort100k']), ndarxValue(['sorting', 'sort1m'])],
      numjs: ['numjs', numjsValue(['sorting', 'sort1k'], 'no dedicated sort API in numjs 0.16.1'), numjsValue(['sorting', 'sort100k'], 'no dedicated sort API in numjs 0.16.1'), numjsValue(['sorting', 'sort1m'], 'no dedicated sort API in numjs 0.16.1')],
      float64: ['Float64Array slice().sort()', jsValue(['sorting', 'float64', 'k1']), jsValue(['sorting', 'float64', 'k100']), jsValue(['sorting', 'float64', 'm1'])],
      numpy: ['NumPy `np.sort`', numpyValue(['sorting', 'sort1k']), numpyValue(['sorting', 'sort100k']), numpyValue(['sorting', 'sort1m'])],
    },
    concatenation: {
      ndarx: ['**ndarx** `concatenate`', ndarxValue(['concat', 'c2x1k']), ndarxValue(['concat', 'c2x100k'])],
      numjs: ['numjs', numjsValue(['concat', 'c2x1k']), numjsValue(['concat', 'c2x100k'])],
      float64: ['Float64Array manual (set+set)', jsValue(['concat', 'float64', 'c2x1k']), jsValue(['concat', 'float64', 'c2x100k'])],
      numpy: ['NumPy `np.concatenate`', numpyValue(['concat', 'c2x1k']), numpyValue(['concat', 'c2x100k'])],
    },
    linalg: {
      ndarxMatmul: ['**ndarx** (alloc output)', ndarxValue(['linalg', 'matmul64']), ndarxValue(['linalg', 'matmul256']), ndarxValue(['linalg', 'matmul512'])],
      ndarrayGemmMatmul: ['ndarray-gemm (prealloc)', jsValue(['linalg', 'matmul', 'ndarrayGemm', 'k64']), jsValue(['linalg', 'matmul', 'ndarrayGemm', 'k256']), jsValue(['linalg', 'matmul', 'ndarrayGemm', 'k512'])],
      tfjsMatmul: ['TensorFlow.js', tfjsValue(['linalg', 'matmul', 'k64']), tfjsValue(['linalg', 'matmul', 'k256']), tfjsValue(['linalg', 'matmul', 'k512'])],
      mlMatrixMatmul: ['ml-matrix', mlMatrixValue(['linalg', 'matmul', 'k64']), mlMatrixValue(['linalg', 'matmul', 'k256']), mlMatrixValue(['linalg', 'matmul', 'k512'])],
      mathjsMatmul: ['mathjs', mathjsValue(['linalg', 'matmul', 'k64']), mathjsValue(['linalg', 'matmul', 'k256']), mathjsValue(['linalg', 'matmul', 'k512'])],
      numjsMatmul: ['numjs (alloc output)', numjsValue(['linalg', 'matmul', 'k64']), numjsValue(['linalg', 'matmul', 'k256']), numjsValue(['linalg', 'matmul', 'k512'])],
      float64Matmul: ['Float64Array triple loop (prealloc)', jsValue(['linalg', 'matmul', 'float64', 'k64']), jsValue(['linalg', 'matmul', 'float64', 'k256']), jsValue(['linalg', 'matmul', 'float64', 'k512'])],
      numpyMatmul: ['NumPy `np.matmul`', numpyValue(['linalg', 'matmul', 'k64']), numpyValue(['linalg', 'matmul', 'k256']), numpyValue(['linalg', 'matmul', 'k512'])],
      ndarxOnly: [
        ['`dot` (1-D inner)', '100', ndarxValue(['linalg', 'dot100'])],
        ['`dot` (1-D inner)', '10K', ndarxValue(['linalg', 'dot10k'])],
        ['`dot` (matrix-vector)', '100×100 · 100', ndarxValue(['linalg', 'matvec100'])],
        ['`dot` (matrix-vector)', '500×500 · 500', ndarxValue(['linalg', 'matvec500'])],
        ['`matmul`', '100×100', ndarxValue(['linalg', 'matmul100'])],
        ['`matmul`', '500×500', ndarxValue(['linalg', 'matmul500'])],
        ['`matmul`', LOCAL_PROFILE ? '1000×1000 (full profile only)' : '1000×1000', ndarxValue(['linalg', 'matmul1000'])],
      ],
      decompositions: {
        ndarxSvd: ['**ndarx** `linalg.svd`', ndarxValue(['linalg', 'svd64']), ndarxValue(['linalg', 'svd128'])],
        mlMatrixSvd: ['ml-matrix `SVD`', mlMatrixValue(['decompositions', 'svd64']), mlMatrixValue(['decompositions', 'svd128'])],
        numpySvd: ['NumPy `np.linalg.svd`', numpyValue(['linalg', 'svd64']), numpyValue(['linalg', 'svd128'])],
        ndarxInv: ['**ndarx** `linalg.inv`', ndarxValue(['linalg', 'inv64']), ndarxValue(['linalg', 'inv128'])],
        mlMatrixInv: ['ml-matrix `inverse`', mlMatrixValue(['decompositions', 'inv64']), mlMatrixValue(['decompositions', 'inv128'])],
        numpyInv: ['NumPy `np.linalg.inv`', numpyValue(['linalg', 'inv64']), numpyValue(['linalg', 'inv128'])],
        ndarxSolve: ['**ndarx** `linalg.solve`', ndarxValue(['linalg', 'solve64']), ndarxValue(['linalg', 'solve128'])],
        mlMatrixSolve: ['ml-matrix `solve`', mlMatrixValue(['decompositions', 'solve64']), mlMatrixValue(['decompositions', 'solve128'])],
        numpySolve: ['NumPy `np.linalg.solve`', numpyValue(['linalg', 'solve64']), numpyValue(['linalg', 'solve128'])],
        ndarxDet: ['**ndarx** `linalg.det`', ndarxValue(['linalg', 'det64']), ndarxValue(['linalg', 'det128'])],
        mlMatrixDet: ['ml-matrix `determinant`', mlMatrixValue(['decompositions', 'det64']), mlMatrixValue(['decompositions', 'det128'])],
        mathjsDet: ['mathjs `det`', mathjsValue(['decompositions', 'det64']), mathjsValue(['decompositions', 'det128'])],
        numpyDet: ['NumPy `np.linalg.det`', numpyValue(['linalg', 'det64']), numpyValue(['linalg', 'det128'])],
        mathjsInv: ['mathjs `inv`', mathjsValue(['decompositions', 'inv64']), mathjsValue(['decompositions', 'inv128'])],
        mathjsSolve: ['mathjs `lusolve`', mathjsValue(['decompositions', 'solve64']), mathjsValue(['decompositions', 'solve128'])],
      },
    },
    ufuncExpanded: {
      multiply: {
        ndarx: ['**ndarx**', ndarxValue(['ufunc', 'multiplyAlloc', 'k1']), ndarxValue(['ufunc', 'multiplyAlloc', 'k100']), ndarxValue(['ufunc', 'multiplyAlloc', 'm1'])],
        tfjs: ['TensorFlow.js', tfjsValue(['ufunc', 'multiplyAlloc', 'k1']), tfjsValue(['ufunc', 'multiplyAlloc', 'k100']), tfjsValue(['ufunc', 'multiplyAlloc', 'm1'])],
        mathjs: ['mathjs', mathjsValue(['ufuncExpanded', 'multiply', 'k1']), mathjsValue(['ufuncExpanded', 'multiply', 'k100']), mathjsValue(['ufuncExpanded', 'multiply', 'm1'])],
        numpy: ['NumPy', numpyValue(['ufuncExpanded', 'multiply', 'k1']), numpyValue(['ufuncExpanded', 'multiply', 'k100']), numpyValue(['ufuncExpanded', 'multiply', 'm1'])],
      },
      exp: {
        ndarx: ['**ndarx**', ndarxValue(['ufuncExpanded', 'exp', 'k1']), ndarxValue(['ufuncExpanded', 'exp', 'k100']), ndarxValue(['ufuncExpanded', 'exp', 'm1'])],
        tfjs: ['TensorFlow.js', tfjsValue(['ufunc', 'expAlloc', 'k1']), tfjsValue(['ufunc', 'expAlloc', 'k100']), tfjsValue(['ufunc', 'expAlloc', 'm1'])],
        mathjs: ['mathjs', mathjsValue(['ufuncExpanded', 'exp', 'k1']), mathjsValue(['ufuncExpanded', 'exp', 'k100']), mathjsValue(['ufuncExpanded', 'exp', 'm1'])],
        numpy: ['NumPy', numpyValue(['ufuncExpanded', 'exp', 'k1']), numpyValue(['ufuncExpanded', 'exp', 'k100']), numpyValue(['ufuncExpanded', 'exp', 'm1'])],
      },
      sin: {
        ndarx: ['**ndarx**', ndarxValue(['ufuncExpanded', 'sin', 'k1']), ndarxValue(['ufuncExpanded', 'sin', 'k100']), ndarxValue(['ufuncExpanded', 'sin', 'm1'])],
        tfjs: ['TensorFlow.js', tfjsValue(['ufunc', 'sinAlloc', 'k1']), tfjsValue(['ufunc', 'sinAlloc', 'k100']), tfjsValue(['ufunc', 'sinAlloc', 'm1'])],
        mathjs: ['mathjs', mathjsValue(['ufuncExpanded', 'sin', 'k1']), mathjsValue(['ufuncExpanded', 'sin', 'k100']), mathjsValue(['ufuncExpanded', 'sin', 'm1'])],
        numpy: ['NumPy', numpyValue(['ufuncExpanded', 'sin', 'k1']), numpyValue(['ufuncExpanded', 'sin', 'k100']), numpyValue(['ufuncExpanded', 'sin', 'm1'])],
      },
      fma: {
        ndarxChain: ['**ndarx** `add(multiply(a,b),c)`', ndarxValue(['ufuncExpanded', 'fma', 'chain', 'k1']), ndarxValue(['ufuncExpanded', 'fma', 'chain', 'k100']), ndarxValue(['ufuncExpanded', 'fma', 'chain', 'm1'])],
        ndarxNative: ['**ndarx** `fma(a,b,c)`', ndarxValue(['ufuncExpanded', 'fma', 'native', 'k1']), ndarxValue(['ufuncExpanded', 'fma', 'native', 'k100']), ndarxValue(['ufuncExpanded', 'fma', 'native', 'm1'])],
        numpy: ['NumPy `a*b+c`', numpyValue(['ufuncExpanded', 'fma', 'k1']), numpyValue(['ufuncExpanded', 'fma', 'k100']), numpyValue(['ufuncExpanded', 'fma', 'm1'])],
      },
      tfjsAdd: ['TensorFlow.js', tfjsValue(['ufunc', 'addAlloc', 'k1']), tfjsValue(['ufunc', 'addAlloc', 'k100']), tfjsValue(['ufunc', 'addAlloc', 'm1'])],
    },
    reductionsExpanded: {
      mean: {
        ndarx: ['**ndarx**', ndarxValue(['reductionsExpanded', 'mean', 'k100']), ndarxValue(['reductionsExpanded', 'mean', 'm1']), ndarxValue(['reductionsExpanded', 'mean', 'm10'])],
        tfjs: ['TensorFlow.js', tfjsValue(['reductions', 'meanCross', 'k100']), tfjsValue(['reductions', 'meanCross', 'm1']), tfjsValue(['reductions', 'meanCross', 'm10'])],
        mathjs: ['mathjs', mathjsValue(['reductionsExpanded', 'mean', 'k100']), mathjsValue(['reductionsExpanded', 'mean', 'm1']), mathjsValue(['reductionsExpanded', 'mean', 'm10'])],
        numpy: ['NumPy', numpyValue(['reductionsExpanded', 'mean', 'k100']), numpyValue(['reductionsExpanded', 'mean', 'm1']), numpyValue(['reductionsExpanded', 'mean', 'm10'])],
      },
      min: {
        ndarx: ['**ndarx**', ndarxValue(['reductionsExpanded', 'min', 'k100']), ndarxValue(['reductionsExpanded', 'min', 'm1']), ndarxValue(['reductionsExpanded', 'min', 'm10'])],
        tfjs: ['TensorFlow.js', tfjsValue(['reductions', 'minCross', 'k100']), tfjsValue(['reductions', 'minCross', 'm1']), tfjsValue(['reductions', 'minCross', 'm10'])],
        mathjs: ['mathjs', mathjsValue(['reductionsExpanded', 'min', 'k100']), mathjsValue(['reductionsExpanded', 'min', 'm1']), mathjsValue(['reductionsExpanded', 'min', 'm10'])],
        numpy: ['NumPy', numpyValue(['reductionsExpanded', 'min', 'k100']), numpyValue(['reductionsExpanded', 'min', 'm1']), numpyValue(['reductionsExpanded', 'min', 'm10'])],
      },
      max: {
        ndarx: ['**ndarx**', ndarxValue(['reductionsExpanded', 'max', 'k100']), ndarxValue(['reductionsExpanded', 'max', 'm1']), ndarxValue(['reductionsExpanded', 'max', 'm10'])],
        tfjs: ['TensorFlow.js', tfjsValue(['reductions', 'maxCross', 'k100']), tfjsValue(['reductions', 'maxCross', 'm1']), tfjsValue(['reductions', 'maxCross', 'm10'])],
        mathjs: ['mathjs', mathjsValue(['reductionsExpanded', 'max', 'k100']), mathjsValue(['reductionsExpanded', 'max', 'm1']), mathjsValue(['reductionsExpanded', 'max', 'm10'])],
        numpy: ['NumPy', numpyValue(['reductionsExpanded', 'max', 'k100']), numpyValue(['reductionsExpanded', 'max', 'm1']), numpyValue(['reductionsExpanded', 'max', 'm10'])],
      },
      std: {
        ndarx: ['**ndarx**', ndarxValue(['reductionsExpanded', 'std', 'k100']), ndarxValue(['reductionsExpanded', 'std', 'm1']), ndarxValue(['reductionsExpanded', 'std', 'm10'])],
        tfjs: ['TensorFlow.js', tfjsValue(['reductions', 'stdCross', 'k100']), tfjsValue(['reductions', 'stdCross', 'm1']), tfjsValue(['reductions', 'stdCross', 'm10'])],
        mathjs: ['mathjs', mathjsValue(['reductionsExpanded', 'std', 'k100']), mathjsValue(['reductionsExpanded', 'std', 'm1']), mathjsValue(['reductionsExpanded', 'std', 'm10'])],
        numpy: ['NumPy', numpyValue(['reductionsExpanded', 'std', 'k100']), numpyValue(['reductionsExpanded', 'std', 'm1']), numpyValue(['reductionsExpanded', 'std', 'm10'])],
      },
      variance: {
        ndarx: ['**ndarx**', ndarxValue(['reductionsExpanded', 'variance', 'k100']), ndarxValue(['reductionsExpanded', 'variance', 'm1']), ndarxValue(['reductionsExpanded', 'variance', 'm10'])],
        tfjs: ['TensorFlow.js', tfjsValue(['reductions', 'varianceCross', 'k100']), tfjsValue(['reductions', 'varianceCross', 'm1']), tfjsValue(['reductions', 'varianceCross', 'm10'])],
        mathjs: ['mathjs', mathjsValue(['reductionsExpanded', 'variance', 'k100']), mathjsValue(['reductionsExpanded', 'variance', 'm1']), mathjsValue(['reductionsExpanded', 'variance', 'm10'])],
        numpy: ['NumPy', numpyValue(['reductionsExpanded', 'variance', 'k100']), numpyValue(['reductionsExpanded', 'variance', 'm1']), numpyValue(['reductionsExpanded', 'variance', 'm10'])],
      },
      tfjsSum: ['TensorFlow.js', tfjsValue(['reductions', 'sumCross', 'k100']), tfjsValue(['reductions', 'sumCross', 'm1']), tfjsValue(['reductions', 'sumCross', 'm10'])],
    },
    random: {
      ndarxRand: ['**ndarx** `rand()`', ndarxValue(['random', 'rand100k']), ndarxValue(['random', 'rand1m'])],
      tfjsRand: ['TensorFlow.js `randomUniform()`', tfjsValue(['random', 'rand100k']), tfjsValue(['random', 'rand1m'])],
      numpyRand: ['NumPy `rng.random()`', numpyValue(['random', 'rand100k']), numpyValue(['random', 'rand1m'])],
      ndarxRandn: ['**ndarx** `randn()`', ndarxValue(['random', 'randn100k']), ndarxValue(['random', 'randn1m'])],
      tfjsRandn: ['TensorFlow.js `randomNormal()`', tfjsValue(['random', 'randn100k']), tfjsValue(['random', 'randn1m'])],
      numpyRandn: ['NumPy `rng.standard_normal()`', numpyValue(['random', 'randn100k']), numpyValue(['random', 'randn1m'])],
      ndarxRandint: ['**ndarx** `randint(0, 100)`', ndarxValue(['random', 'randint100k']), ndarxValue(['random', 'randint1m'])],
      numpyRandint: ['NumPy `rng.integers(0, 100)`', numpyValue(['random', 'randint100k']), numpyValue(['random', 'randint1m'])],
    },
    fft: {
      ndarxFft: ['**ndarx** `fft`', ndarxValue(['fftBench', 'fft256']), ndarxValue(['fftBench', 'fft1024']), ndarxValue(['fftBench', 'fft4096'])],
      ndarxRfft: ['**ndarx** `rfft`', ndarxValue(['fftBench', 'rfft256']), ndarxValue(['fftBench', 'rfft1024']), ndarxValue(['fftBench', 'rfft4096'])],
      fftjsFft: ['fft.js `transform`', fftjsValue(['fft', 'fft256']), fftjsValue(['fft', 'fft1024']), fftjsValue(['fft', 'fft4096'])],
      fftjsRfft: ['fft.js `realTransform`', fftjsValue(['fft', 'rfft256']), fftjsValue(['fft', 'rfft1024']), fftjsValue(['fft', 'rfft4096'])],
      numpyFft: ['NumPy `np.fft.fft`', numpyValue(['fft', 'fft256']), numpyValue(['fft', 'fft1024']), numpyValue(['fft', 'fft4096'])],
      numpyRfft: ['NumPy `np.fft.rfft`', numpyValue(['fft', 'rfft256']), numpyValue(['fft', 'rfft1024']), numpyValue(['fft', 'rfft4096'])],
    },
  };
}

const BENCH_HARNESSES = [
  { key: 'ndarx', label: 'Running ndarx benchmark harness', fn: () => runNdarxParityBenchmarks() },
  { key: 'js', label: 'Running ndarray/Float64Array benchmark harness', fn: () => runJsCrossBenchmarks() },
  { key: 'numjs', label: 'Running numjs benchmark harness', fn: () => runNumjsParityBenchmarks() },
  { key: 'numpy', label: 'Running NumPy benchmark harness (python)', fn: () => runNumpyParityBenchmarks() },
  { key: 'tfjs', label: 'Running TensorFlow.js benchmark harness', fn: () => runTfjsBenchmarks() },
  { key: 'mlMatrix', label: 'Running ml-matrix benchmark harness', fn: () => runMlMatrixBenchmarks() },
  { key: 'mathjs', label: 'Running mathjs benchmark harness', fn: () => runMathjsBenchmarks() },
  { key: 'fftjs', label: 'Running fft.js benchmark harness', fn: () => runFftJsBenchmarks() },
];

const BENCH_HARNESS_RUNNERS = Object.fromEntries(
  BENCH_HARNESSES.map(({ key, fn }) => [key, fn]),
);

function buildWorkerArgs(harnessKey, section = null) {
  const forwarded = [];
  for (let i = 0; i < CLI_ARGS.length; i++) {
    const arg = CLI_ARGS[i];
    if (arg === '--worker' || arg === '--bench' || arg === '--section') {
      i++;
      continue;
    }
    if (arg.startsWith('--worker=') || arg.startsWith('--bench=') || arg.startsWith('--section=')) continue;
    forwarded.push(arg);
  }
  forwarded.push('--worker', harnessKey);
  if (section) {
    forwarded.push('--section', section);
  }
  return forwarded;
}

function runHarnessInSubprocess(harnessKey, roundLabel, section = null) {
  const childArgs = [
    `--max-old-space-size=${WORKER_MAX_OLD_SPACE_MB}`,
    '--expose-gc',
    __filename,
    ...buildWorkerArgs(harnessKey, section),
  ];

  const proc = spawnSync(process.execPath, childArgs, {
    cwd: ROOT,
    env: benchmarkProcessEnv(),
    encoding: 'utf-8',
    timeout: WORKER_TIMEOUT_MS,
    maxBuffer: 16 * 1024 * 1024,
  });

  if (proc.error) {
    return { metrics: null, error: shortErr(proc.error, `${harnessKey} worker execution failed`) };
  }
  if (proc.status !== 0) {
    const errText = String(proc.stderr || proc.stdout || `worker exited with code ${proc.status}`).trim();
    return { metrics: null, error: shortErr(errText, `${harnessKey} worker exited with code ${proc.status}`) };
  }

  const output = String(proc.stdout || '').trim();
  const payload = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).at(-1);
  if (!payload) {
    return { metrics: null, error: `${harnessKey} worker produced no JSON output (${roundLabel})` };
  }

  try {
    const parsed = JSON.parse(payload);
    return {
      metrics: parsed?.metrics ?? null,
      error: parsed?.error ?? null,
    };
  } catch (err) {
    return { metrics: null, error: shortErr(err, `${harnessKey} worker returned invalid JSON`) };
  }
}

function mergeMetricsNonNull(target, source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return target;
  const out = target && typeof target === 'object' && !Array.isArray(target) ? target : {};
  for (const [key, value] of Object.entries(source)) {
    if (value == null) continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = mergeMetricsNonNull(out[key], value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

function runHarnessBySectionInSubprocess(harnessKey, roundLabel) {
  const sections = REQUESTED_SECTIONS ? Array.from(REQUESTED_SECTIONS) : ALL_BENCH_SECTIONS.slice();
  shuffle(sections);
  let mergedMetrics = {};
  const errors = [];
  for (const section of sections) {
    const start = Date.now();
    progress(`  ${harnessKey} section ${section} [subprocess]...`);
    const result = runHarnessInSubprocess(harnessKey, `${roundLabel}:${section}`, section);
    const secs = ((Date.now() - start) / 1000).toFixed(1);
    progress(`  ${harnessKey} section ${section} [subprocess] done (${secs}s)`);
    if (result?.error) {
      errors.push(`${section}: ${result.error}`);
      continue;
    }
    mergedMetrics = mergeMetricsNonNull(mergedMetrics, result?.metrics);
    // In isolated subprocess mode, force parent GC between tasks to reclaim
    // transient parse/merge allocations even when cadence GC is disabled.
    runGcCycle(true);
  }
  return {
    metrics: Object.keys(mergedMetrics).length > 0 ? mergedMetrics : null,
    error: errors.length > 0 ? errors.join('; ') : null,
  };
}

function runIsolatedRoundShuffled(orderedHarnesses, round, totalRounds, roundResults) {
  const queue = [];
  for (const { key, label } of orderedHarnesses) {
    const requested = REQUESTED_SECTIONS ? Array.from(REQUESTED_SECTIONS) : ALL_BENCH_SECTIONS.slice();
    const supported = HARNESS_SECTION_SUPPORT[key] || new Set(ALL_BENCH_SECTIONS);
    const sections = requested.filter((section) => supported.has(section));
    for (const section of sections) {
      queue.push({ key, label, section });
    }
  }
  shuffle(queue);
  progress(`Executing isolated subprocess queue (${queue.length} harness-section tasks)...`);

  const perHarness = new Map(
    orderedHarnesses.map(({ key }) => [key, { metrics: {}, errors: [] }]),
  );

  for (let i = 0; i < queue.length; i++) {
    const { key, section } = queue[i];
    const taskLabel = `[${i + 1}/${queue.length}] ${key} section ${section} [subprocess]`;
    const start = Date.now();
    progress(`  ${taskLabel}...`);
    const result = runHarnessInSubprocess(
      key,
      `${round + 1}/${totalRounds}:${section}`,
      section,
    );
    const secs = ((Date.now() - start) / 1000).toFixed(1);
    progress(`  ${taskLabel} done (${secs}s)`);

    const acc = perHarness.get(key);
    if (result?.error) {
      acc.errors.push(`${section}: ${result.error}`);
    } else {
      acc.metrics = mergeMetricsNonNull(acc.metrics, result?.metrics);
    }
    // Each harness-section task is an independent subprocess; force parent GC
    // after task completion to keep isolate mode memory-flat.
    runGcCycle(true);
  }

  progress(`Executing isolated subprocess queue (${queue.length} harness-section tasks) done`);

  for (const { key, label } of orderedHarnesses) {
    const acc = perHarness.get(key) || { metrics: {}, errors: [] };
    const metrics = Object.keys(acc.metrics).length > 0 ? acc.metrics : null;
    const error = acc.errors.length > 0 ? acc.errors.join('; ') : null;
    roundResults[key].push({ metrics, error });
    progress(`${label} done (isolated shuffled section queue)`);
    runGcCycle();
  }
}

if (IS_WORKER_MODE) {
  const runHarness = BENCH_HARNESS_RUNNERS[WORKER_KEY];
  if (!runHarness) {
    console.error(`Unknown worker harness: ${WORKER_KEY}`);
    process.exit(2);
  }

  try {
    const result = runHarness();
    process.stdout.write(`${JSON.stringify(result)}\n`);
    process.exit(0);
  } catch (err) {
    process.stdout.write(`${JSON.stringify({ metrics: null, error: shortErr(err, 'worker failed') })}\n`);
    process.exit(0);
  }
}

const SCRIPT_START = Date.now();

const PARITY_MEASUREMENTS = {};
if (!INVENTORY_ONLY) {
  const selectedHarnesses = REQUESTED_BENCHES
    ? BENCH_HARNESSES.filter(({ key }) => REQUESTED_BENCHES.has(key))
    : BENCH_HARNESSES;
  const roundResults = Object.fromEntries(BENCH_HARNESSES.map(({ key }) => [key, []]));
  const activeHarnessKeys = new Set(selectedHarnesses.map(({ key }) => key));
  const stableStreaks = new Map(selectedHarnesses.map(({ key }) => [key, 0]));
  let executedRounds = 0;
  if (ISOLATE_HARNESSES) {
    progress('Low-pressure mode: per-section subprocess isolation with globally shuffled harness-section queue.');
  } else {
    progress(`Global metric shuffle mode: JS harness metrics are interleaved in-process (memory-bounded batches, budget=${STABLE_INTERLEAVE_BUDGET}).`);
    if (STABLE_MODE) {
      progress(`Stable hybrid isolation: ${Array.from(STABLE_HEAVY_ISOLATED_KEYS).join(', ')} run in subprocesses.`);
    }
  }
  if (STABLE_MODE) {
    progress(`Stable GC cadence: ${GC_INTERVAL > 0 ? `forced GC every ${GC_INTERVAL} GC checkpoints` : 'disabled for isolated harness mode'}.`);
    progress(`Stable sampling: min ${(MIN_SAMPLE_DURATION_NS / 1e6).toFixed(0)}ms windows, target RSD <= ${STABLE_SAMPLE_RSD_TARGET.toFixed(1)}%, max ${STABLE_MAX_SAMPLES} samples per metric, +${STABLE_MAX_ADAPTIVE_EXTRA_MS}ms adaptive budget.`);
  }

  for (let round = 0; round < BENCH_ROUNDS; round++) {
    const orderedHarnesses = latinSquareHarnessOrder(selectedHarnesses, round)
      .filter(({ key }) => activeHarnessKeys.has(key));
    if (orderedHarnesses.length === 0) break;

    executedRounds++;
    progress(`Benchmark round ${round + 1}/${BENCH_ROUNDS} (Latin-square, active harnesses: ${orderedHarnesses.length})`);
    if (ISOLATE_HARNESSES) {
      runIsolatedRoundShuffled(orderedHarnesses, round, BENCH_ROUNDS, roundResults);
    } else {
      const harnessBatches = buildHarnessBatches(orderedHarnesses, STABLE_INTERLEAVE_BUDGET);
      for (let batchIdx = 0; batchIdx < harnessBatches.length; batchIdx++) {
        const batch = harnessBatches[batchIdx];
        const plannedHarnesses = [];
        for (const { key, label, fn } of batch) {
          const roundLabel = `${label} [round ${round + 1}/${BENCH_ROUNDS}]`;
          if (shouldIsolateHarnessInStableGlobalMode(key)) {
            roundResults[key].push(runSelectedBench(
              key,
              roundLabel,
              () => runHarnessInSubprocess(key, `${round + 1}/${BENCH_ROUNDS}`),
            ));
            runGcCycle();
            continue;
          }

          const planned = buildHarnessMetricPlan(key, roundLabel, fn);
          if (planned.kind === 'result' || planned.kind === 'skipped') {
            roundResults[key].push(planned.result);
            runGcCycle();
            continue;
          }
          plannedHarnesses.push(planned.plan);
          runGcCycle();
        }

        // Deduplicate tasks that share the same bench token (same harness + taskId).
        // Shared tokens arise when a single benchOpsPerSec result is referenced from
        // multiple metric paths (e.g. addAlloc.k1 and ndOnly.add.k1).  Without dedup,
        // each path would trigger a separate benchmark run for the same operation.
        const dedupedTasks = [];
        const seenTaskKeys = new Map();
        for (const plan of plannedHarnesses) {
          for (const ref of plan.taskRefs) {
            const dedupKey = `${plan.key}:${ref.taskId}`;
            if (seenTaskKeys.has(dedupKey)) {
              seenTaskKeys.get(dedupKey).extraPaths.push({ path: ref.path, metrics: plan.metrics });
              continue;
            }
            const entry = {
              key: plan.key,
              label: plan.label,
              path: ref.path,
              taskId: ref.taskId,
              run: plan.tasks[ref.taskId],
              metrics: plan.metrics,
              extraPaths: [],
            };
            seenTaskKeys.set(dedupKey, entry);
            dedupedTasks.push(entry);
          }
        }
        shuffle(dedupedTasks);
        const runHarnessCleanups = () => {
          for (const plan of plannedHarnesses) {
            if (!Array.isArray(plan.cleanups) || plan.cleanups.length === 0) continue;
            for (const cleanup of plan.cleanups) {
              try { cleanup(); } catch {}
            }
          }
        };

        try {
          if (dedupedTasks.length > 0) {
            const totalRefs = dedupedTasks.reduce((n, t) => n + 1 + t.extraPaths.length, 0);
            progress(`Executing globally-shuffled metric queue (${dedupedTasks.length} unique tasks, ${totalRefs} metric paths across ${plannedHarnesses.length} harnesses, batch ${batchIdx + 1}/${harnessBatches.length})...`);
            for (const task of dedupedTasks) {
              if (VERBOSE_BENCH) {
                progress(`  task ${task.key}:${task.path.join('.')}${task.extraPaths.length > 0 ? ` (+${task.extraPaths.length} shared)` : ''}`);
              }
              let value = null;
              try {
                value = task.run();
              } catch (err) {
                progress(`  task failed ${task.key}:${task.path.join('.')} (${shortErr(err, 'task failed')})`);
              }
              setAtPath(task.metrics, task.path, value);
              for (const extra of task.extraPaths) {
                setAtPath(extra.metrics, extra.path, value);
              }
              runGcCycle();
            }
            progress(`Executing globally-shuffled metric queue (${dedupedTasks.length} unique tasks across ${plannedHarnesses.length} harnesses, batch ${batchIdx + 1}/${harnessBatches.length}) done`);
          }

          for (const plan of plannedHarnesses) {
            roundResults[plan.key].push({ metrics: plan.metrics, error: null });
            progress(`${plan.label} done (global metric schedule)`);
            runGcCycle();
          }
        } finally {
          runHarnessCleanups();
          runGcCycle();
        }
      }
    }

    if (ADAPTIVE_ROUNDS_ENABLED && executedRounds >= ADAPTIVE_MIN_ROUNDS && activeHarnessKeys.size > 0) {
      for (const { key } of selectedHarnesses) {
        if (!activeHarnessKeys.has(key)) continue;
        const recentRounds = roundResults[key].slice(-ADAPTIVE_MIN_ROUNDS);
        const recentFailures = recentRounds.some((roundResult) => (
          !roundResult
          || roundResult.error
          || !roundResult.metrics
          || typeof roundResult.metrics !== 'object'
        ));
        if (recentFailures) {
          stableStreaks.set(key, 0);
          continue;
        }
        const stability = evaluateHarnessRoundStability(roundResults[key]);
        const nextStreak = stability.stable ? (stableStreaks.get(key) || 0) + 1 : 0;
        stableStreaks.set(key, nextStreak);
        if (nextStreak >= ADAPTIVE_STREAK_REQUIRED) {
          activeHarnessKeys.delete(key);
          progress(`Adaptive stop: ${key} stabilized (p90 RSD=${stability.p90Rsd.toFixed(2)}%, metrics=${stability.metricCount}, rounds=${roundResults[key].length})`);
        }
      }
    }
  }

  if (ADAPTIVE_ROUNDS_ENABLED && executedRounds < BENCH_ROUNDS) {
    progress(`Adaptive stop ended benchmark rounds early: executed ${executedRounds}/${BENCH_ROUNDS} rounds.`);
  }

  for (const { key } of BENCH_HARNESSES) {
    if (REQUESTED_BENCHES && !REQUESTED_BENCHES.has(key)) {
      PARITY_MEASUREMENTS[key] = { metrics: null, error: `benchmark skipped by --bench (${key})` };
      continue;
    }
    PARITY_MEASUREMENTS[key] = aggregateBenchmarkRounds(key, roundResults[key]);
  }
} else {
  progress('Inventory-only mode: preserving committed benchmark tables without executing benchmark harnesses.');
  for (const { key } of BENCH_HARNESSES) {
    PARITY_MEASUREMENTS[key] = { metrics: null, error: 'benchmark preserved by --inventory-only' };
  }
}
const DYNAMIC_PARITY_ROWS = buildDynamicParityRows(PARITY_MEASUREMENTS);

const BENCH_DATA = {
  'Creation': {
    description: 'Array creation throughput with explicit cross-library coverage.',
    tables: [
      {
        title: 'Array creation — float64, 1K elements',
        columns: ['Library', '`zeros`', '`arange`', '`linspace`', '`array` from JS data'],
        rows: [
          DYNAMIC_PARITY_ROWS.creation.ndarx,
          DYNAMIC_PARITY_ROWS.creation.tfjs,
          DYNAMIC_PARITY_ROWS.creation.mathjs,
          ['ndarray + ndarray-ops', 'N/A (no unified creation API in ndarray-ops)', 'N/A (constructor-level, no parity harness yet)', 'N/A (no native linspace helper)', 'N/A (constructor-level, no parity harness yet)'],
          DYNAMIC_PARITY_ROWS.creation.numjs,
          DYNAMIC_PARITY_ROWS.creation.numpy,
        ],
        comparisonGroups: [
          { id: 'creation/float64/allocate', candidateRow: 0, competitorRows: [5] },
        ],
        notes: 'Cross-library rows are generated at matrix build time from local benchmark runs. TensorFlow.js uses CPU backend.',
      },
    ],
  },
  'Array Manipulation': {
    description: 'View/copy throughput with explicit cross-library comparability status.',
    tables: [
      {
        title: 'Views and copies — comparability matrix',
        columns: ['Library', '`transpose` view (100x100)', '`reshape` (10K -> 100x100)', '`sliceAxis [::2]` (100K)', '`copy()` (1K)', '`flatten()` transposed (100x100)', '`astype` int32 (10K)'],
        rows: [
          DYNAMIC_PARITY_ROWS.arrayManipulation.ndarx,
          ['ndarray + ndarray-ops', 'N/A (view APIs differ; no parity harness yet)', 'N/A (reshape semantics differ; no parity harness yet)', 'N/A (slice helper mismatch; no parity harness yet)', 'N/A (copy helper mismatch; no parity harness yet)', 'N/A (flatten helper mismatch; no parity harness yet)', 'N/A (dtype cast helper mismatch; no parity harness yet)'],
          DYNAMIC_PARITY_ROWS.arrayManipulation.numjs,
          DYNAMIC_PARITY_ROWS.arrayManipulation.numpy,
        ],
        comparisonGroups: [
          { id: 'array-manipulation/float64', candidateRow: 0, competitorRows: [3] },
        ],
        notes: 'This section auto-populates cross-library values from local benchmark probes; unsupported APIs remain explicit N/A with reasons.',
      },
    ],
  },
  'Indexing': {
    description: 'Indexing/selection throughput with explicit cross-library comparability status.',
    tables: [
      {
        title: 'Indexing operations — comparability matrix',
        columns: ['Library', '`getItem("::2")` 1-D slice (100K)', '`getItem("10:50,20:80")` 2-D slice (100x100)', '`getItem("...,0")` 2-D ellipsis (100x100)', '`booleanMask` 50% true (1K)', '`take` 1K indices (100K source)', '`getItem([[rows],[cols]])` paired fancy (1K picks)'],
        rows: [
          DYNAMIC_PARITY_ROWS.indexing.ndarx,
          ['ndarray + ndarray-ops', 'N/A (no NumPy-like string indexing API)', 'N/A (no NumPy-like string indexing API)', 'N/A (no NumPy-like string indexing API)', 'N/A (no boolean-mask helper in ndarray-ops)', 'N/A (no direct take helper in ndarray-ops core)', 'N/A (no paired fancy indexing helper in ndarray-ops core)'],
          DYNAMIC_PARITY_ROWS.indexing.numjs,
          DYNAMIC_PARITY_ROWS.indexing.numpy,
        ],
        comparisonGroups: [
          { id: 'indexing/float64', candidateRow: 0, competitorRows: [3] },
        ],
        notes: 'Indexing APIs differ substantially across JS ndarray libraries; N/A is used instead of synthetic mappings to avoid misleading comparisons.',
      },
    ],
  },
  'Ufuncs': {
    description: 'Elementwise operations with cross-library comparison.',
    tables: [
      {
        title: 'Elementwise add — float64, array + array',
        columns: ['Library', '1K (ops/s)', '100K (ops/s)', '1M (ops/s)'],
        rows: [
          DYNAMIC_PARITY_ROWS.ufunc.ndarxAddAlloc,
          DYNAMIC_PARITY_ROWS.ufunc.ndarxAddPrealloc,
          DYNAMIC_PARITY_ROWS.ufuncExpanded.tfjsAdd,
          DYNAMIC_PARITY_ROWS.ufunc.mathjsAddAlloc,
          DYNAMIC_PARITY_ROWS.ufunc.ndarrayOpsAddPrealloc,
          DYNAMIC_PARITY_ROWS.ufunc.numjsAddAlloc,
          DYNAMIC_PARITY_ROWS.ufunc.float64AddPrealloc,
          DYNAMIC_PARITY_ROWS.ufunc.numpyAddAlloc,
          DYNAMIC_PARITY_ROWS.ufunc.numpyAddPrealloc,
        ],
        comparisonGroups: [
          { id: 'add/float64/allocate', candidateRow: 0, competitorRows: [7] },
          { id: 'add/float64/preallocate', candidateRow: 1, competitorRows: [4, 6, 8] },
        ],
        notes: 'ndarx supports both alloc and preallocated out= paths; TensorFlow.js and numjs rows allocate output each call. ndarray-ops and Float64Array use pre-allocated buffers.',
      },
      {
        title: 'Elementwise multiply — float64, array × array (cross-library)',
        columns: ['Library', '1K (ops/s)', '100K (ops/s)', '1M (ops/s)'],
        rows: [
          DYNAMIC_PARITY_ROWS.ufuncExpanded.multiply.ndarx,
          DYNAMIC_PARITY_ROWS.ufuncExpanded.multiply.tfjs,
          DYNAMIC_PARITY_ROWS.ufuncExpanded.multiply.mathjs,
          DYNAMIC_PARITY_ROWS.ufuncExpanded.multiply.numpy,
        ],
        comparisonGroups: [
          { id: 'multiply/float64/allocate', candidateRow: 0, competitorRows: [3] },
        ],
        notes: 'All libraries allocate output each call.',
      },
      {
        title: 'Elementwise exp — float64, unary (cross-library)',
        columns: ['Library', '1K (ops/s)', '100K (ops/s)', '1M (ops/s)'],
        rows: [
          DYNAMIC_PARITY_ROWS.ufuncExpanded.exp.ndarx,
          DYNAMIC_PARITY_ROWS.ufuncExpanded.exp.tfjs,
          DYNAMIC_PARITY_ROWS.ufuncExpanded.exp.mathjs,
          DYNAMIC_PARITY_ROWS.ufuncExpanded.exp.numpy,
        ],
        notes: 'Transcendental functions are compute-bound; allocation overhead is secondary.',
      },
      {
        title: 'Elementwise sin — float64, unary (cross-library)',
        columns: ['Library', '1K (ops/s)', '100K (ops/s)', '1M (ops/s)'],
        rows: [
          DYNAMIC_PARITY_ROWS.ufuncExpanded.sin.ndarx,
          DYNAMIC_PARITY_ROWS.ufuncExpanded.sin.tfjs,
          DYNAMIC_PARITY_ROWS.ufuncExpanded.sin.mathjs,
          DYNAMIC_PARITY_ROWS.ufuncExpanded.sin.numpy,
        ],
        comparisonGroups: [
          { id: 'sin/float64/allocate', candidateRow: 0, competitorRows: [3] },
        ],
      },
      {
        title: 'Fused multiply-add (`a*b + c`) — float64',
        columns: ['Library / Form', '1K (ops/s)', '100K (ops/s)', '1M (ops/s)'],
        rows: [
          DYNAMIC_PARITY_ROWS.ufuncExpanded.fma.ndarxChain,
          DYNAMIC_PARITY_ROWS.ufuncExpanded.fma.ndarxNative,
          DYNAMIC_PARITY_ROWS.ufuncExpanded.fma.numpy,
        ],
        notes: 'Compares chained expression vs fused ndarx fma kernel. NumPy row uses the equivalent expression `a*b+c`.',
      },
      {
        title: 'Elementwise operations — ndarx only (float64)',
        columns: ['Operation', '1K (ops/s)', '100K (ops/s)', LARGE_VECTOR_LABEL],
        rows: DYNAMIC_PARITY_ROWS.ufunc.ndarxOnly,
      },
      {
        title: 'Broadcasting throughput — ndarx (common shape patterns)',
        columns: ['Operation', 'Shapes', 'ops/s'],
        rows: DYNAMIC_PARITY_ROWS.ufunc.ndarxBroadcast,
      },
    ],
  },
  'Reductions': {
    description: 'Reduction operations with cross-library comparison.',
    tables: [
      {
        title: 'Sum reduction — float64, all elements',
        columns: ['Library', '100K (ops/s)', '1M (ops/s)', LARGE_VECTOR_LABEL],
        rows: [
          DYNAMIC_PARITY_ROWS.reductions.ndarxSumCross,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.tfjsSum,
          DYNAMIC_PARITY_ROWS.reductions.mathjsSumCross,
          DYNAMIC_PARITY_ROWS.reductions.ndarrayOpsSumCross,
          DYNAMIC_PARITY_ROWS.reductions.numjsSumCross,
          DYNAMIC_PARITY_ROWS.reductions.float64SumCross,
          DYNAMIC_PARITY_ROWS.reductions.numpySumCross,
        ],
        comparisonGroups: [
          { id: 'sum/float64/scalar-result', candidateRow: 0, competitorRows: [3, 5, 6] },
        ],
        notes: 'ndarx uses parallel reduction (Rayon) for large arrays. NumPy/JS rows are measured as configured by their local runtime/backends; this script does not force thread pinning across libraries.',
      },
      {
        title: 'Mean reduction — float64, all elements (cross-library)',
        columns: ['Library', '100K (ops/s)', '1M (ops/s)', LARGE_VECTOR_LABEL],
        rows: [
          DYNAMIC_PARITY_ROWS.reductionsExpanded.mean.ndarx,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.mean.tfjs,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.mean.mathjs,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.mean.numpy,
        ],
        comparisonGroups: [
          { id: 'mean/float64/scalar-result', candidateRow: 0, competitorRows: [3] },
        ],
      },
      {
        title: 'Min reduction — float64, all elements (cross-library)',
        columns: ['Library', '100K (ops/s)', '1M (ops/s)', LARGE_VECTOR_LABEL],
        rows: [
          DYNAMIC_PARITY_ROWS.reductionsExpanded.min.ndarx,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.min.tfjs,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.min.mathjs,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.min.numpy,
        ],
        comparisonGroups: [
          { id: 'min/float64/scalar-result', candidateRow: 0, competitorRows: [3] },
        ],
      },
      {
        title: 'Max reduction — float64, all elements (cross-library)',
        columns: ['Library', '100K (ops/s)', '1M (ops/s)', LARGE_VECTOR_LABEL],
        rows: [
          DYNAMIC_PARITY_ROWS.reductionsExpanded.max.ndarx,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.max.tfjs,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.max.mathjs,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.max.numpy,
        ],
        comparisonGroups: [
          { id: 'max/float64/scalar-result', candidateRow: 0, competitorRows: [3] },
        ],
      },
      {
        title: 'Std reduction — float64, all elements (cross-library)',
        columns: ['Library', '100K (ops/s)', '1M (ops/s)', LARGE_VECTOR_LABEL],
        rows: [
          DYNAMIC_PARITY_ROWS.reductionsExpanded.std.ndarx,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.std.tfjs,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.std.mathjs,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.std.numpy,
        ],
        comparisonGroups: [
          { id: 'std/float64/scalar-result', candidateRow: 0, competitorRows: [3] },
        ],
      },
      {
        title: 'Variance reduction — float64, all elements (cross-library)',
        columns: ['Library', '100K (ops/s)', '1M (ops/s)', LARGE_VECTOR_LABEL],
        rows: [
          DYNAMIC_PARITY_ROWS.reductionsExpanded.variance.ndarx,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.variance.tfjs,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.variance.mathjs,
          DYNAMIC_PARITY_ROWS.reductionsExpanded.variance.numpy,
        ],
        comparisonGroups: [
          { id: 'variance/float64/scalar-result', candidateRow: 0, competitorRows: [3] },
        ],
      },
      {
        title: 'Reductions — ndarx only (float64)',
        columns: ['Operation', '1K (ops/s)', '100K (ops/s)', LARGE_VECTOR_LABEL],
        rows: DYNAMIC_PARITY_ROWS.reductions.ndarxOnly,
      },
      {
        title: 'Cumulative sum — float64 (cross-library)',
        columns: ['Library', '1K (ops/s)', '100K (ops/s)', '1M (ops/s)'],
        rows: [
          DYNAMIC_PARITY_ROWS.reductions.ndarxCumsum,
          ['ndarray + ndarray-ops', 'N/A (no built-in cumulative sum helper)', 'N/A (no built-in cumulative sum helper)', 'N/A (no built-in cumulative sum helper)'],
          ['numjs', 'N/A (no built-in cumulative sum helper in numjs 0.16.1)', 'N/A (no built-in cumulative sum helper in numjs 0.16.1)', 'N/A (no built-in cumulative sum helper in numjs 0.16.1)'],
          DYNAMIC_PARITY_ROWS.reductions.float64Cumsum,
          DYNAMIC_PARITY_ROWS.reductions.numpyCumsum,
        ],
        comparisonGroups: [
          { id: 'cumsum/float64/allocate', candidateRow: 0, competitorRows: [4] },
        ],
        notes: `Cumsum is inherently sequential. At 1M: ndarx ${DYNAMIC_PARITY_ROWS.reductions.ndarxCumsum[3]} ops/s (allocates output each call) vs Float64Array loop ${DYNAMIC_PARITY_ROWS.reductions.float64Cumsum[3]} ops/s (pre-allocated) vs NumPy ${DYNAMIC_PARITY_ROWS.reductions.numpyCumsum[3]} ops/s (allocates). ndarx pays FFI + Rust allocation overhead per call.`,
      },
    ],
  },
  'Sorting': {
    description: 'Sort throughput with cross-library comparison.',
    tables: [
      {
        title: 'Sort — float64 (returns sorted copy)',
        columns: ['Library', '1K (ops/s)', '100K (ops/s)', '1M (ops/s)'],
        rows: [
          DYNAMIC_PARITY_ROWS.sorting.ndarx,
          ['ndarray + ndarray-ops', 'N/A (no dedicated sort helper; would require custom data-layer benchmark)', 'N/A (no dedicated sort helper; would require custom data-layer benchmark)', 'N/A (no dedicated sort helper; would require custom data-layer benchmark)'],
          DYNAMIC_PARITY_ROWS.sorting.numjs,
          DYNAMIC_PARITY_ROWS.sorting.float64,
          DYNAMIC_PARITY_ROWS.sorting.numpy,
        ],
        comparisonGroups: [],
        notes: 'Historical harnesses independently randomize same-sized inputs, so these rows are excluded from the operation-aligned tally. Use the canonical comparison report for matched sort inputs. ndarx uses Rust pdqsort, Float64Array uses V8 TimSort, NumPy uses C introsort.',
      },
    ],
  },
  'Concatenation': {
    description: 'Array join and split throughput with cross-library comparison.',
    tables: [
      {
        title: 'Concatenate two arrays — float64',
        columns: ['Library', '2×1K (ops/s)', '2×100K (ops/s)'],
        rows: [
          DYNAMIC_PARITY_ROWS.concatenation.ndarx,
          ['ndarray + ndarray-ops', 'N/A (no dedicated concatenate helper in ndarray-ops)', 'N/A (no dedicated concatenate helper in ndarray-ops)'],
          DYNAMIC_PARITY_ROWS.concatenation.numjs,
          DYNAMIC_PARITY_ROWS.concatenation.float64,
          DYNAMIC_PARITY_ROWS.concatenation.numpy,
        ],
        comparisonGroups: [
          { id: 'concatenate/float64/allocate', candidateRow: 0, competitorRows: [3, 4] },
        ],
        notes: 'Concatenation is allocation-dominated. Float64Array set() is a raw memory copy with no FFI overhead. At 2×100K, ndarx overhead from Rust allocation + FFI round-trip is visible.',
      },
    ],
  },
  'Linear Algebra': {
    description: 'Matrix multiply, dot product, and decompositions with cross-library comparison.',
    tables: [
      {
        title: 'Matmul — float64, square matrices',
        columns: ['Library', '64×64 (ops/s)', '256×256 (ops/s)', '512×512 (ops/s)'],
        rows: [
          DYNAMIC_PARITY_ROWS.linalg.ndarxMatmul,
          DYNAMIC_PARITY_ROWS.linalg.tfjsMatmul,
          DYNAMIC_PARITY_ROWS.linalg.mlMatrixMatmul,
          DYNAMIC_PARITY_ROWS.linalg.mathjsMatmul,
          DYNAMIC_PARITY_ROWS.linalg.ndarrayGemmMatmul,
          DYNAMIC_PARITY_ROWS.linalg.numjsMatmul,
          DYNAMIC_PARITY_ROWS.linalg.float64Matmul,
          DYNAMIC_PARITY_ROWS.linalg.numpyMatmul,
        ],
        comparisonGroups: [
          { id: 'matmul/float64/allocate', candidateRow: 0, competitorRows: [7] },
        ],
        notes: 'ndarx uses matrixmultiply crate (cache-oblivious); NumPy uses OpenBLAS/MKL. TensorFlow.js uses its CPU backend. ml-matrix is pure JS. ndarray-gemm and Float64Array triple-loop use pre-allocated output.',
      },
      {
        title: 'Decompositions — float64, square matrices (cross-library)',
        columns: ['Library / Operation', '64×64 (ops/s)', '128×128 (ops/s)'],
        rows: [
          DYNAMIC_PARITY_ROWS.linalg.decompositions.ndarxSvd,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.mlMatrixSvd,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.numpySvd,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.ndarxInv,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.mlMatrixInv,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.mathjsInv,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.numpyInv,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.ndarxSolve,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.mlMatrixSolve,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.mathjsSolve,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.numpySolve,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.ndarxDet,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.mlMatrixDet,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.mathjsDet,
          DYNAMIC_PARITY_ROWS.linalg.decompositions.numpyDet,
        ],
        comparisonGroups: [
          { id: 'svd/float64/allocate', candidateRow: 0, competitorRows: [2] },
          { id: 'inv/float64/allocate', candidateRow: 3, competitorRows: [6] },
          { id: 'solve/float64/allocate', candidateRow: 7, competitorRows: [10] },
          { id: 'det/float64/scalar-result', candidateRow: 11, competitorRows: [14] },
        ],
        notes: 'ml-matrix is the most popular pure-JS linear algebra library (~270K weekly npm downloads). TensorFlow.js does not expose direct SVD/inv/solve APIs at the JS level.',
      },
      {
        title: 'Dot product and matmul — ndarx only',
        columns: ['Operation', 'Size', 'ops/s'],
        rows: DYNAMIC_PARITY_ROWS.linalg.ndarxOnly,
      },
    ],
  },
  'Random': {
    description: 'Random number generation throughput with cross-library comparison.',
    tables: [
      {
        title: 'Random generation — float64',
        columns: ['Library / Distribution', '1K (ops/s)', '100K (ops/s)', '1M (ops/s)'],
        rows: [
          DYNAMIC_PARITY_ROWS.random.ndarxRand,
          DYNAMIC_PARITY_ROWS.random.ndarxRandn,
          DYNAMIC_PARITY_ROWS.random.ndarxRandint,
          DYNAMIC_PARITY_ROWS.random.tfjsRand,
          DYNAMIC_PARITY_ROWS.random.tfjsRandn,
          DYNAMIC_PARITY_ROWS.random.numpyRand,
          DYNAMIC_PARITY_ROWS.random.numpyRandn,
          DYNAMIC_PARITY_ROWS.random.numpyRandint,
        ],
        notes: 'ndarx uses xorshift PRNG; NumPy uses PCG64. TensorFlow.js uses its own PRNG. ndarray-ops/numjs have no built-in random generation APIs.',
      },
    ],
  },
  'FFT': {
    description: 'FFT throughput with cross-library comparison.',
    tables: [
      {
        title: 'FFT — float64, 1-D (cross-library)',
        columns: ['Library / Transform', '256-pt (ops/s)', '1024-pt (ops/s)', '4096-pt (ops/s)'],
        rows: [
          DYNAMIC_PARITY_ROWS.fft.ndarxFft,
          DYNAMIC_PARITY_ROWS.fft.ndarxRfft,
          DYNAMIC_PARITY_ROWS.fft.fftjsFft,
          DYNAMIC_PARITY_ROWS.fft.fftjsRfft,
          DYNAMIC_PARITY_ROWS.fft.numpyFft,
          DYNAMIC_PARITY_ROWS.fft.numpyRfft,
        ],
        comparisonGroups: [
          { id: 'fft/complex128/allocate', candidateRow: 0, competitorRows: [4] },
          { id: 'rfft/float64/allocate', candidateRow: 1, competitorRows: [5] },
        ],
        notes: 'ndarx FFT uses fft.js as a JS-side fast path for power-of-2 sizes (≤8192), with Rust rustfft fallback for larger/non-power-of-2 sizes. fft.js is a popular pure-JS FFT implementation. NumPy uses pocketfft (C). ndarray-ops, numjs, and TensorFlow.js CPU backend do not expose direct FFT APIs for 1-D real input.',
      },
    ],
  },
};

let EFFECTIVE_BENCH_ENV = BENCH_ENV;
if (INVENTORY_ONLY) {
  const committedMatrixPath = join(DOCS_DIR, 'compatibility-matrix.json');
  if (!existsSync(committedMatrixPath)) {
    console.error(`Cannot use --inventory-only without ${committedMatrixPath}.`);
    process.exit(2);
  }

  let committedMatrix;
  try {
    committedMatrix = JSON.parse(readFileSync(committedMatrixPath, 'utf8'));
  } catch (err) {
    console.error(`Cannot parse ${committedMatrixPath}: ${shortErr(err, 'invalid JSON')}`);
    process.exit(2);
  }
  if (!committedMatrix?.benchmarks || typeof committedMatrix.benchmarks !== 'object') {
    console.error(`Cannot use --inventory-only: ${committedMatrixPath} has no benchmark snapshot.`);
    process.exit(2);
  }

  for (const category of Object.keys(BENCH_DATA)) delete BENCH_DATA[category];
  Object.assign(BENCH_DATA, committedMatrix.benchmarks);
  if (typeof committedMatrix.benchmarkEnv === 'string' && committedMatrix.benchmarkEnv.trim()) {
    EFFECTIVE_BENCH_ENV = committedMatrix.benchmarkEnv;
  }
}

const REMOVE_1K_BENCHMARKS = true;

function is1kMeasurementLabel(value) {
  if (value == null) return false;
  const text = String(value);
  return /\b2(?:x|\u00D7)1K\b|\b1K\b/i.test(text);
}

function normalizeBenchRowToColumns(row, columnCount) {
  if (!Array.isArray(row)) return row;
  if (!Number.isInteger(columnCount) || columnCount <= 0) return row;
  if (row.length === columnCount) return row;

  if (columnCount === 1) return [row[0]];

  const label = row[0];
  const metrics = row.slice(1);
  const metricCount = columnCount - 1;

  if (metrics.length > metricCount) {
    // Keep the largest-size measurements when over-specified.
    return [label, ...metrics.slice(metrics.length - metricCount)];
  }

  if (metrics.length < metricCount) {
    // Right-align available measurements and make missing slots explicit.
    const missing = metricCount - metrics.length;
    const pad = Array.from({ length: missing }, () => 'N/A (benchmark did not produce a value)');
    return [label, ...pad, ...metrics];
  }

  return [label, ...metrics];
}

function strip1kBenchmarksFromTable(table) {
  if (!table || !Array.isArray(table.columns) || !Array.isArray(table.rows)) return table;
  if (is1kMeasurementLabel(table.title)) return null;
  const normalizedRows = table.rows.map((row) => normalizeBenchRowToColumns(row, table.columns.length));

  const dropColumnIdx = [];
  for (let i = 1; i < table.columns.length; i++) {
    if (is1kMeasurementLabel(table.columns[i])) dropColumnIdx.push(i);
  }
  if (dropColumnIdx.length === 0) {
    return {
      ...table,
      rows: normalizedRows.filter((row) => (
        Array.isArray(row) && !row.some((cell) => is1kMeasurementLabel(cell))
      )),
    };
  }

  const keepColumn = (idx) => !dropColumnIdx.includes(idx);
  const columns = table.columns.filter((_, idx) => keepColumn(idx));
  const rows = normalizedRows
    .map((row) => (Array.isArray(row) ? row.filter((_, idx) => keepColumn(idx)) : row))
    .filter((row) => (
      Array.isArray(row) && !row.some((cell) => is1kMeasurementLabel(cell))
    ));

  if (columns.length < 2 || rows.length === 0) return null;
  return { ...table, columns, rows };
}

function strip1kBenchmarks(data) {
  if (!REMOVE_1K_BENCHMARKS) return data;
  const out = {};
  for (const [category, entry] of Object.entries(data)) {
    const tables = Array.isArray(entry.tables)
      ? entry.tables.map(strip1kBenchmarksFromTable).filter(Boolean)
      : [];
    if (tables.length === 0) continue;
    out[category] = { ...entry, tables };
  }
  return out;
}

const FILTERED_BENCH_DATA = strip1kBenchmarks(BENCH_DATA);

// ---------------------------------------------------------------------------
// 2. Scan test files for coverage signals
// ---------------------------------------------------------------------------

function scanTestFiles() {
  const testFiles = [];
  const scanDir = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) scanDir(join(dir, entry.name));
      else if (entry.name.endsWith('.test.ts')) testFiles.push(join(dir, entry.name));
    }
  };
  scanDir(TESTS_DIR);

  const testCounts = {};
  let totalTests = 0;
  for (const file of testFiles) {
    const content = readFileSync(file, 'utf-8');
    const itCount = (content.match(/\bit\s*\(/g) || []).length;
    const testCount = (content.match(/\btest\s*\(/g) || []).length;
    const count = itCount + testCount;
    testCounts[file.replace(ROOT + '\\', '').replace(ROOT + '/', '').replace(/\\/g, '/')] = count;
    totalTests += count;
  }
  return { testCounts, totalTests };
}

function loadManualNotesBlock() {
  if (!existsSync(MATRIX_MD_PATH)) return '';
  const existing = readFileSync(MATRIX_MD_PATH, 'utf-8');
  const startIdx = existing.indexOf(MANUAL_NOTES_START);
  const endIdx = existing.indexOf(MANUAL_NOTES_END);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return '';

  const contentStart = startIdx + MANUAL_NOTES_START.length;
  return existing.slice(contentStart, endIdx).trim();
}

function isIntentionalOmission(entry) {
  if (entry.intentionalOmission === true) return true;
  const notes = String(entry.notes || '').toLowerCase();
  return notes.includes('intentional deviation') || notes.includes('not applicable to js runtime');
}

function computeStatusCounts(entries) {
  const implemented = entries.filter(e => e.status === 'implemented').length;
  const partial = entries.filter(e => e.status === 'partial').length;
  const unsupported = entries.filter(e => e.status === 'unsupported').length;
  const intentionallyOmitted = entries.filter(e => e.status === 'unsupported' && isIntentionalOmission(e)).length;
  const unsupportedOnly = unsupported - intentionallyOmitted;

  return {
    implemented,
    partial,
    unsupported,
    intentionallyOmitted,
    unsupportedOnly,
  };
}

function percent(count, total) {
  if (total === 0) return '0.0%';
  return `${(count / total * 100).toFixed(1)}%`;
}

function inferSimilarity(entry) {
  if (entry.similarity && entry.similarity.trim().length > 0) return entry.similarity;
  if (entry.status === 'unsupported') {
    if (isIntentionalOmission(entry)) {
      return 'Intentionally omitted in ndarx for JS runtime constraints.';
    }
    return 'Not supported in ndarx.';
  }
  if (entry.status === 'partial') {
    return 'Related subset or intentional analogue; parameters, formats, or edge cases may differ.';
  }

  const numpyHead = String(entry.numpy)
    .replace(/^np\./, '')
    .replace(/^ndarray\./, '')
    .split(/[\s(/]/)[0]
    .toLowerCase();
  const ndarxHead = String(entry.ndarx)
    .replace(/^a\./, '')
    .split(/[\s(/]/)[0]
    .toLowerCase();

  if (numpyHead && ndarxHead && (ndarxHead === numpyHead || ndarxHead.includes(numpyHead))) {
    return 'High: naming and primary parameters closely mirror NumPy.';
  }
  return 'A related ndarx export exists; behavioral equivalence is not established by this inventory.';
}

function escapeMarkdownTableCell(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, '<br>')
    .trim();
}

function validateCompatEntries(entries) {
  const allowedStatuses = new Set(['implemented', 'partial', 'unsupported']);
  const errors = [];
  const seenNumpy = new Map();

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const at = `entry[${i}]`;

    if (!e || typeof e !== 'object') {
      errors.push(`${at}: must be an object.`);
      continue;
    }
    if (typeof e.numpy !== 'string' || e.numpy.trim().length === 0) {
      errors.push(`${at}: missing/invalid "numpy" string.`);
    }
    if (typeof e.ndarx !== 'string' || e.ndarx.trim().length === 0) {
      errors.push(`${at}: missing/invalid "ndarx" string.`);
    }
    if (typeof e.category !== 'string' || e.category.trim().length === 0) {
      errors.push(`${at}: missing/invalid "category" string.`);
    }
    if (!allowedStatuses.has(e.status)) {
      errors.push(`${at}: invalid status "${e.status}" (expected implemented|partial|unsupported).`);
    }

    if (typeof e.numpy === 'string' && e.numpy.trim().length > 0) {
      const key = e.numpy.trim();
      if (seenNumpy.has(key)) {
        errors.push(`${at}: duplicate numpy key "${key}" (already at entry[${seenNumpy.get(key)}]).`);
      } else {
        seenNumpy.set(key, i);
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`COMPAT_ENTRIES validation failed:\n- ${errors.join('\n- ')}`);
  }
}

// ---------------------------------------------------------------------------
// 3. Generate markdown
// ---------------------------------------------------------------------------

function renderBenchTable(table) {
  let out = '';
  out += `**${table.title}**\n\n`;
  out += `| ${table.columns.join(' | ')} |\n`;
  out += `|${table.columns.map((_, i) => i === 0 ? '---' : '---:').join('|')}|\n`;
  for (const row of table.rows) {
    out += `| ${row.join(' | ')} |\n`;
  }
  if (table.notes) {
    out += `\n> ${table.notes}\n`;
  }
  out += '\n';
  return out;
}

function generateMarkdown(entries, testInfo, manualNotes) {
  const now = new Date().toISOString().split('T')[0];
  const categories = [...new Set(entries.map(e => e.category))];
  const counts = computeStatusCounts(entries);
  const benchSummary = buildOperationAlignedWinLossSummary(
    FILTERED_BENCH_DATA,
    includeBenchSection,
  );
  const benchVsList = benchSummary.byCompetitor
    .filter((c) => c.comparable > 0)
    .map((c) => `${c.name}: ${c.wins}W/${c.losses}L${c.ties ? `/${c.ties}T` : ''}`)
    .join('; ');
  const statusLabel = (entry) => {
    if (entry.status === 'implemented') return '✅ analogue exists';
    if (entry.status === 'partial') return '⚠️ subset / analogue';
    if (isIntentionalOmission(entry)) return '🚫 intentionally omitted';
    return '❌ unsupported';
  };
  const benchmarkEnvironmentBlock = INVENTORY_ONLY
    ? `**Benchmark snapshot:** preserved from the previously committed matrix; inventory-only generation did not execute benchmarks. Recorded environment: ${EFFECTIVE_BENCH_ENV}`
    : `**Benchmark environment:** ${EFFECTIVE_BENCH_ENV}\nJS competitor packages: ${BENCH_JS_PACKAGE_VERSIONS}. ${BENCH_PY_NUMPY_VERSION}.`;

  let md = `# Broad NumPy API Inventory & Performance Matrix

> **Auto-generated** by \`scripts/generate-compat-matrix.mjs\` on ${now}.
> Do not edit manually — re-run the script to update.
> Recommended status/docs command: \`node scripts/generate-compat-matrix.mjs --inventory-only --quiet\`
>
> This is a broad name-and-analogue inventory, not the Tier-1 compatibility contract. See
> [\`docs/compatibility.md\`](compatibility.md) and
> [\`docs/tier1-compatibility.json\`](tier1-compatibility.json) for evidence-backed claims.

## Summary

| Status | Count | Percentage |
|--------|-------|------------|
| ✅ Analogue exists | ${counts.implemented} | ${percent(counts.implemented, entries.length)} |
| ⚠️ Supported subset or intentional analogue | ${counts.partial} | ${percent(counts.partial, entries.length)} |
| ❌ Unsupported (not intentionally omitted) | ${counts.unsupportedOnly} | ${percent(counts.unsupportedOnly, entries.length)} |
| 🚫 Intentionally omitted / out of scope | ${counts.intentionallyOmitted} | ${percent(counts.intentionallyOmitted, entries.length)} |
| **Total tracked** | **${entries.length}** | |

**Repository test inventory:** ${testInfo.totalTests} static test definitions across ${Object.keys(testInfo.testCounts).length} test files (runtime count is higher due to parameterized tests). This global count is not per-API compatibility evidence.

**NumPy reference baseline:** evidence-backed Tier-1 records use the checked-in NumPy 2.2.6 fixtures. Entries in this broad inventory may have no NumPy fixture evidence.

${benchmarkEnvironmentBlock}
${BENCH_NA_POLICY}

**Operation-aligned benchmark tally (ops/s, higher is better):** ndarx wins ${benchSummary.wins} explicitly matched cells and loses ${benchSummary.losses}${benchSummary.ties ? ` (ties: ${benchSummary.ties})` : ''} across ${benchSummary.comparable} measurements. This is an unweighted inventory tally, not an overall performance score; tables without explicit operation/dtype/input/allocation alignment are excluded.
${benchVsList ? `Explicitly matched competitors: ${benchVsList}.` : 'No explicitly operation-aligned cross-library cells were available in this snapshot.'}

---

`;

  for (const cat of categories) {
    const catEntries = entries.filter(e => e.category === cat);
    md += `## ${cat}\n\n`;
    md += `| NumPy | ndarx | Status | Similarity to NumPy | Notes |\n`;
    md += `|-------|-------|--------|---------------------|-------|\n`;
    for (const e of catEntries) {
      const numpy = escapeMarkdownTableCell(e.numpy);
      const ndarx = escapeMarkdownTableCell(e.ndarx);
      const similarity = escapeMarkdownTableCell(inferSimilarity(e));
      const notes = escapeMarkdownTableCell(e.notes || '—');
      md += `| \`${numpy}\` | \`${ndarx}\` | ${statusLabel(e)} | ${similarity} | ${notes} |\n`;
    }
    md += '\n';

    // Inject benchmark tables for categories that have perf data
    if (FILTERED_BENCH_DATA[cat] && includeBenchSection(cat)) {
      const bench = FILTERED_BENCH_DATA[cat];
      md += `### ${cat} — Performance\n\n`;
      md += `*${bench.description}*\n\n`;
      for (const table of bench.tables) {
        md += renderBenchTable(table);
      }
    }
  }

  md += `---

## How to Read This Matrix

- **✅ Analogue exists (broad-inventory status)** — A related ndarx export exists. This status alone makes no NumPy-parity claim.
- **⚠️ Subset / analogue (broad-inventory status)** — Some related behavior exists, but the API, format, arguments, or edge cases differ.
- **❌ Unsupported** — Not yet available in ndarx.
- **🚫 Intentionally omitted** — Outside the current product contract; a diagnostic or throwing stub may still be exported.

Only a \`parity-tested\` record in \`docs/tier1-compatibility.json\` may be described as NumPy-compatible, and only for that record's explicit scope.

## Intentional Deviations from NumPy

These are deliberate design choices, not bugs:

1. **Saturating integer casts** — ndarx uses saturating semantics instead of C-style wrapping for float→int casts.
2. **\`empty()\` is zero-filled** — For safety, unlike NumPy's truly uninitialized memory.
3. **\`where_\` trailing underscore** — Historical API naming retained for compatibility with existing ndarx callers; \`where\` is not a JavaScript reserved word.
4. **Element-based strides** — JS API exposes strides in elements, not bytes.
5. **Private persistence formats** — \`save/load\` use ndarx JSON and \`savez*\` use private JSON/gzip archives; none are NumPy \`.npy\`/\`.npz\` interchange.
6. **FFT returns split complex** — \`{ real, imag }\` instead of complex arrays (JS has no native complex type).
7. **\`dot\` integer overflow** — Wrapping (same as NumPy) but deterministic across platforms.

## Manual Notes (Preserved Across Regeneration)

${MANUAL_NOTES_START}
${manualNotes || 'Add durable, hand-written notes here. Content between MANUAL_NOTES_START/END is preserved by the generator.'}
${MANUAL_NOTES_END}

## Benchmark Infrastructure

For the current benchmark contract, regression-baseline policy, and report-only workflow, see [\`docs/benchmarking.md\`](benchmarking.md).

## Regenerating This Matrix

\`\`\`bash
node scripts/generate-compat-matrix.mjs
# Inventory/status-only update (preserves the committed benchmark snapshot)
node scripts/generate-compat-matrix.mjs --inventory-only
# Fast mode (caps benchmarks at 100K and uses 1 sample per metric)
node scripts/generate-compat-matrix.mjs --fst
\`\`\`
`;

  return md;
}

// ---------------------------------------------------------------------------
// 4. Generate JSON
// ---------------------------------------------------------------------------

function generateJSON(entries, testInfo) {
  const counts = computeStatusCounts(entries);
  const operationAlignedTally = buildOperationAlignedWinLossSummary(
    FILTERED_BENCH_DATA,
    includeBenchSection,
  );
  return {
    generated: new Date().toISOString(),
    totalTracked: entries.length,
    implemented: counts.implemented,
    partial: counts.partial,
    unsupported: counts.unsupported,
    unsupportedOnly: counts.unsupportedOnly,
    intentionallyOmitted: counts.intentionallyOmitted,
    totalTests: testInfo.totalTests,
    benchmarkEnv: EFFECTIVE_BENCH_ENV,
    benchmarkApiSurface: 'experimental',
    benchmarkTally: {
      methodology: 'explicit operation/dtype/input/allocation comparison groups; unweighted',
      wins: operationAlignedTally.wins,
      losses: operationAlignedTally.losses,
      ties: operationAlignedTally.ties,
      comparable: operationAlignedTally.comparable,
      byCompetitor: operationAlignedTally.byCompetitor,
      cases: operationAlignedTally.cases,
    },
    benchmarks: Object.fromEntries(
      Object.entries(FILTERED_BENCH_DATA)
        .filter(([cat]) => includeBenchSection(cat))
        .map(([cat, data]) => [cat, {
        description: data.description,
        tables: data.tables.map(t => ({
          title: t.title,
          columns: t.columns,
          rows: t.rows,
          notes: t.notes || '',
          comparisonGroups: t.comparisonGroups || [],
        })),
      }])
    ),
    entries: entries.map(e => ({
      numpy: e.numpy,
      ndarx: e.ndarx,
      category: e.category,
      status: e.status,
      intentionalOmission: isIntentionalOmission(e),
      similarity: e.similarity || '',
      notes: e.notes || '',
    })),
  };
}

function validateGeneratedArtifacts(entries, markdown, jsonData) {
  const counts = computeStatusCounts(entries);
  const total = entries.length;

  if (counts.unsupportedOnly < 0) {
    throw new Error('Generated counts are invalid: unsupportedOnly is negative.');
  }
  if ((counts.implemented + counts.partial + counts.unsupported) !== total) {
    throw new Error('Generated counts are invalid: status counts do not sum to total tracked entries.');
  }

  const expectedSummaryLines = [
    `| ✅ Analogue exists | ${counts.implemented} | ${percent(counts.implemented, total)} |`,
    `| ⚠️ Supported subset or intentional analogue | ${counts.partial} | ${percent(counts.partial, total)} |`,
    `| ❌ Unsupported (not intentionally omitted) | ${counts.unsupportedOnly} | ${percent(counts.unsupportedOnly, total)} |`,
    `| 🚫 Intentionally omitted / out of scope | ${counts.intentionallyOmitted} | ${percent(counts.intentionallyOmitted, total)} |`,
  ];

  for (const line of expectedSummaryLines) {
    if (!markdown.includes(line)) {
      throw new Error(`Generated markdown summary mismatch: missing line "${line}".`);
    }
  }

  if (jsonData.totalTracked !== total) {
    throw new Error(`Generated JSON mismatch: totalTracked=${jsonData.totalTracked}, expected ${total}.`);
  }
  if (jsonData.implemented !== counts.implemented || jsonData.partial !== counts.partial || jsonData.unsupported !== counts.unsupported) {
    throw new Error('Generated JSON mismatch: implemented/partial/unsupported counts are inconsistent.');
  }
  if (jsonData.unsupportedOnly !== counts.unsupportedOnly || jsonData.intentionallyOmitted !== counts.intentionallyOmitted) {
    throw new Error('Generated JSON mismatch: unsupported split counts are inconsistent.');
  }
  if (!Array.isArray(jsonData.entries) || jsonData.entries.length !== total) {
    throw new Error('Generated JSON mismatch: entries array size is inconsistent with totalTracked.');
  }
  const tally = jsonData.benchmarkTally;
  if (!tally
      || tally.comparable !== tally.wins + tally.losses + tally.ties
      || !Array.isArray(tally.cases)
      || tally.cases.length !== tally.comparable) {
    throw new Error('Generated JSON mismatch: operation-aligned benchmark tally is inconsistent.');
  }

  const comparisonGroupIds = new Set();
  for (const [category, section] of Object.entries(FILTERED_BENCH_DATA)) {
    const tables = Array.isArray(section?.tables) ? section.tables : [];
    for (const table of tables) {
      const expectedCols = Array.isArray(table.columns) ? table.columns.length : 0;
      if (expectedCols < 2) continue;
      const rows = Array.isArray(table.rows) ? table.rows : [];
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (!Array.isArray(row)) {
          throw new Error(`Benchmark table validation failed: ${category}/${table.title} row[${i}] is not an array.`);
        }
        if (row.length !== expectedCols) {
          throw new Error(`Benchmark table validation failed: ${category}/${table.title} row[${i}] has ${row.length} columns; expected ${expectedCols}.`);
        }
      }
      for (const group of table.comparisonGroups || []) {
        const location = `${category}/${table.title}/comparisonGroups`;
        if (!group || typeof group.id !== 'string' || group.id.trim().length === 0) {
          throw new Error(`Benchmark comparison validation failed: ${location} contains a group without an id.`);
        }
        if (comparisonGroupIds.has(group.id)) {
          throw new Error(`Benchmark comparison validation failed: duplicate comparison group id "${group.id}".`);
        }
        comparisonGroupIds.add(group.id);
        if (!Number.isInteger(group.candidateRow) || !Array.isArray(rows[group.candidateRow])) {
          throw new Error(`Benchmark comparison validation failed: ${location}/${group.id} has an invalid candidateRow.`);
        }
        if (!/ndarx/i.test(String(rows[group.candidateRow][0]))) {
          throw new Error(`Benchmark comparison validation failed: ${location}/${group.id} candidateRow is not ndarx.`);
        }
        if (!Array.isArray(group.competitorRows) || group.competitorRows.length === 0) {
          throw new Error(`Benchmark comparison validation failed: ${location}/${group.id} has no competitorRows.`);
        }
        for (const competitorRow of group.competitorRows) {
          if (!Number.isInteger(competitorRow)
              || competitorRow === group.candidateRow
              || !Array.isArray(rows[competitorRow])) {
            throw new Error(`Benchmark comparison validation failed: ${location}/${group.id} has invalid competitorRow ${competitorRow}.`);
          }
        }
        for (const column of group.columns || []) {
          if (!Number.isInteger(column) || column <= 0 || column >= expectedCols) {
            throw new Error(`Benchmark comparison validation failed: ${location}/${group.id} has invalid column ${column}.`);
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

if (!CHECK_MODE && !existsSync(DOCS_DIR)) mkdirSync(DOCS_DIR);

const testInfo = withProgress('Scanning tests', () => scanTestFiles());
const manualNotes = withProgress('Loading manual notes block', () => loadManualNotesBlock());
withProgress('Validating compatibility entries', () => validateCompatEntries(COMPAT_ENTRIES));
const md = withProgress('Generating compatibility markdown', () => generateMarkdown(COMPAT_ENTRIES, testInfo, manualNotes));
const jsonData = withProgress('Generating compatibility JSON', () => generateJSON(COMPAT_ENTRIES, testInfo));
withProgress('Validating generated artifacts', () => validateGeneratedArtifacts(COMPAT_ENTRIES, md, jsonData));
const json = JSON.stringify(jsonData, null, 2);

if (CHECK_MODE) {
  const committedJson = JSON.parse(readFileSync(join(DOCS_DIR, 'compatibility-matrix.json'), 'utf8'));
  const committedContent = { ...committedJson };
  const currentContent = { ...jsonData };
  delete committedContent.generated;
  delete currentContent.generated;
  const normalizeMarkdown = (value) => value.replace(/\r\n?/g, '\n').replace(
    /on \d{4}-\d{2}-\d{2}\./,
    'on YYYY-MM-DD.',
  );
  if (JSON.stringify(committedContent) !== JSON.stringify(currentContent)
      || normalizeMarkdown(readFileSync(MATRIX_MD_PATH, 'utf8')) !== normalizeMarkdown(md)) {
    throw new Error('Compatibility matrix artifacts are out of date. Run npm run compat:matrix and commit both files.');
  }
  console.log('Compatibility matrix JSON and Markdown are up to date.');
} else {
  withProgress('Writing compatibility-matrix.md', () => writeFileSync(MATRIX_MD_PATH, md));
  withProgress('Writing compatibility-matrix.json', () => writeFileSync(join(DOCS_DIR, 'compatibility-matrix.json'), json));

  console.log(`✔ Compatibility matrix generated:`);
  console.log(`  docs/compatibility-matrix.md`);
  console.log(`  docs/compatibility-matrix.json`);
  console.log(`  Tracked: ${COMPAT_ENTRIES.length} APIs (${COMPAT_ENTRIES.filter(e => e.status === 'implemented').length} analogues exist, ${COMPAT_ENTRIES.filter(e => e.status === 'partial').length} subsets/analogues, ${COMPAT_ENTRIES.filter(e => e.status === 'unsupported').length} unsupported)`);
  console.log(`  Tests: ${testInfo.totalTests} across ${Object.keys(testInfo.testCounts).length} files`);
  console.log(`  Total time: ${((Date.now() - SCRIPT_START) / 1000).toFixed(1)}s`);
}
