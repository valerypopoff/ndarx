#!/usr/bin/env node
import { dirname, join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { existsSync } from 'fs';
import { performance } from 'perf_hooks';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST_ENTRY = join(__dirname, '..', 'dist', 'index.js');

const tierArg = process.argv[2];
if (tierArg !== 'native' && tierArg !== 'wasm') {
  console.error('Usage: node benchmarks/wasm-report-worker.mjs <native|wasm>');
  process.exit(2);
}

if (!existsSync(DIST_ENTRY)) {
  console.error(`Missing ${DIST_ENTRY}. Run \`npm run build:ts\` first.`);
  process.exit(2);
}

if (tierArg === 'wasm') {
  process.env.NDARX_FORCE_WASM = '1';
} else {
  delete process.env.NDARX_FORCE_WASM;
}

const ndarx = await import(pathToFileURL(DIST_ENTRY).href);
const {
  tier,
  ones,
  arange,
  add,
  matmul,
} = ndarx;

if (tier !== tierArg) {
  console.error(`Requested tier=${tierArg}, but loaded tier=${tier}.`);
  process.exit(2);
}

function bench(fn, { minTimeMs = 700, warmupMs = 120 } = {}) {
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
    meanMs: elapsed / Math.max(iterations, 1),
    iterations,
  };
}

const n100k = 100_000;
const n1m = 1_000_000;
const n10m = 10_000_000;

const addA100k = ones([n100k]);
const addB100k = ones([n100k]);

const addA1m = ones([n1m]);
const addB1m = ones([n1m]);

const sum1m = ones([n1m]);
const sum10m = ones([n10m]);

const m128 = ones([128, 128]);
const m256 = ones([256, 256]);

const idxSrc = arange(100_000);
const idxTake1k = Array.from({ length: 1000 }, (_, i) => i);

const cases = [
  {
    name: 'add_100K',
    size: '100K',
    run: () => add(addA100k, addB100k),
    minTimeMs: 650,
  },
  {
    name: 'add_1M',
    size: '1M',
    run: () => add(addA1m, addB1m),
    minTimeMs: 700,
  },
  {
    name: 'sum_all_1M',
    size: '1M',
    run: () => sum1m.sumAll(),
    minTimeMs: 700,
  },
  {
    name: 'sum_all_10M',
    size: '10M',
    run: () => sum10m.sumAll(),
    minTimeMs: 1100,
  },
  {
    name: 'matmul_128x128',
    size: '128x128',
    run: () => matmul(m128, m128),
    minTimeMs: 700,
  },
  {
    name: 'matmul_256x256',
    size: '256x256',
    run: () => matmul(m256, m256),
    minTimeMs: 900,
  },
  {
    name: 'index_take_1K_from_100K',
    size: '100K/1K',
    run: () => idxSrc.take(idxTake1k, 0),
    minTimeMs: 700,
  },
];

const results = {};
for (const c of cases) {
  results[c.name] = {
    size: c.size,
    ...bench(c.run, { minTimeMs: c.minTimeMs, warmupMs: 120 }),
  };
}

const out = {
  requestedTier: tierArg,
  loadedTier: tier,
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  timestamp: new Date().toISOString(),
  results,
};

process.stdout.write(`${JSON.stringify(out)}\n`);
