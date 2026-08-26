#!/usr/bin/env node
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';

import { captureBenchmarkEnvironment } from './environment.mjs';
import {
  assertPathBelow,
  assertRealPathBelow,
  resolveNdarxPackageRoot,
  verifyJavaScriptBuildIdentity,
} from '../scripts/artifact-provenance.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHECKOUT_ROOT = join(HERE, '..');
const tierArg = process.argv[2];
let packageRootArgument = null;
for (let index = 3; index < process.argv.length; index += 1) {
  if (process.argv[index] !== '--package-root') {
    console.error(`Unknown option ${process.argv[index]}`);
    process.exit(2);
  }
  packageRootArgument = process.argv[index + 1];
  if (!packageRootArgument || packageRootArgument.startsWith('--')) {
    console.error('--package-root requires a package directory');
    process.exit(2);
  }
  index += 1;
}
const packageSource = resolveNdarxPackageRoot(packageRootArgument ?? CHECKOUT_ROOT, {
  requireWasm: true,
});
const packageRoot = packageSource.root;
if (packageRootArgument && resolve(packageRoot) === resolve(CHECKOUT_ROOT)) {
  console.error('--package-root must name an installed package, not this benchmark checkout');
  process.exit(2);
}
const DIST_ENTRY = join(packageRoot, 'dist', 'index.js');

if (tierArg !== 'native' && tierArg !== 'wasm') {
  console.error('Usage: node benchmarks/wasm-report-worker.mjs <native|wasm>');
  process.exit(2);
}
if (!existsSync(DIST_ENTRY)) {
  console.error(`Missing ${DIST_ENTRY}. Run \`npm run build:ts\` first.`);
  process.exit(2);
}

if (tierArg === 'wasm') process.env.NDARX_FORCE_WASM = '1';
else delete process.env.NDARX_FORCE_WASM;

const ndarx = await import(pathToFileURL(DIST_ENTRY).href);
const { tier, showRuntime, ones, arange, add, matmul, sum } = ndarx;
if (tier !== tierArg) {
  console.error(`Requested tier=${tierArg}, but loaded tier=${tier}.`);
  process.exit(2);
}

function assertClose(actual, expected, label) {
  const tolerance = Math.max(1e-9, Math.abs(expected) * 1e-10);
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > tolerance) {
    throw new Error(`${label}: expected ${expected}, received ${actual}`);
  }
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: expected ${expected}, received ${actual}`);
}

function bench(fn, { minTimeMs = 700, warmupMs = 120 } = {}) {
  const warmupEnd = performance.now() + warmupMs;
  let sink;
  while (performance.now() < warmupEnd) sink = fn();

  let iterations = 0;
  const start = performance.now();
  const deadline = start + minTimeMs;
  while (performance.now() < deadline) {
    sink = fn();
    iterations += 1;
  }
  globalThis.__ndarxWasmBenchmarkSink = sink;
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
const idxTake1k = Array.from({ length: 1000 }, (_, index) => index);

function validateCorrectness() {
  const add100k = add(addA100k, addB100k);
  assertEqual(add100k.shape.join(','), '100000', 'add_100K shape');
  assertClose(add100k.item([0]), 2, 'add_100K first value');
  assertClose(add100k.item([n100k - 1]), 2, 'add_100K final value');
  const add1m = add(addA1m, addB1m);
  assertEqual(add1m.shape.join(','), '1000000', 'add_1M shape');
  assertClose(add1m.item([n1m - 1]), 2, 'add_1M final value');
  assertClose(sum(sum1m), n1m, 'sum_all_1M');
  assertClose(sum(sum10m), n10m, 'sum_all_10M');
  const product128 = matmul(m128, m128);
  assertEqual(product128.shape.join(','), '128,128', 'matmul_128x128 shape');
  assertClose(product128.item([0, 0]), 128, 'matmul_128x128 first value');
  assertClose(product128.item([127, 127]), 128, 'matmul_128x128 final value');
  const product256 = matmul(m256, m256);
  assertEqual(product256.shape.join(','), '256,256', 'matmul_256x256 shape');
  assertClose(product256.item([0, 0]), 256, 'matmul_256x256 first value');
  assertClose(product256.item([255, 255]), 256, 'matmul_256x256 final value');
  const picked = idxSrc.take(idxTake1k, 0);
  assertEqual(picked.shape.join(','), '1000', 'index_take shape');
  assertClose(picked.item([0]), 0, 'index_take first value');
  assertClose(picked.item([999]), 999, 'index_take final value');
}

validateCorrectness();

const loaderRequire = createRequire(DIST_ENTRY);
const loadedNativeArtifacts = Object.keys(loaderRequire.cache)
  .filter((path) => path.endsWith('.node'))
  .map((path) => resolve(path));
for (const path of loadedNativeArtifacts) {
  assertPathBelow(packageRoot, path, 'loaded native artifact');
  assertRealPathBelow(packageRoot, path, 'loaded native artifact');
}
const distRoot = `${resolve(packageRoot, 'dist')}${sep}`;
const loadedJavaScriptArtifacts = Object.keys(loaderRequire.cache)
  .map((path) => resolve(path))
  .filter((path) => path.startsWith(distRoot) && path.endsWith('.js'))
  .sort((left, right) => relative(distRoot, left).localeCompare(relative(distRoot, right)))
  .map((path) => ({
    path,
    relativePath: relative(distRoot, path).replaceAll(sep, '/'),
    sha256: createHash('sha256').update(readFileSync(path)).digest('hex'),
    sizeBytes: statSync(path).size,
  }));
const javascriptIdentity = verifyJavaScriptBuildIdentity(packageRoot, loadedJavaScriptArtifacts, {
  closureKind: 'stable',
});
const runtime = showRuntime();
const loadedWasmArtifacts = (() => {
  if (tier !== 'wasm') return [];
  const wasmFlavor = runtime.backend?.wasmFlavor;
  const { wasmLoadCandidates } = loaderRequire(join(packageRoot, 'dist', 'loader-strategy.js'));
  const candidate = wasmLoadCandidates(packageRoot)
    .find((entry) => entry.flavor === wasmFlavor);
  if (!candidate) {
    throw new Error(`could not resolve the loaded Wasm flavor ${String(wasmFlavor)}`);
  }
  return [candidate.modulePath, candidate.binaryPath].map((path) => {
    const resolvedPath = assertRealPathBelow(packageRoot, path, 'loaded Wasm artifact');
    if (!existsSync(resolvedPath) || !lstatSync(resolvedPath).isFile()) {
      throw new Error(`loaded Wasm artifact does not exist: ${resolvedPath}`);
    }
    return {
      path: resolvedPath,
      relativePath: relative(packageRoot, resolvedPath).replaceAll(sep, '/'),
      sha256: createHash('sha256').update(readFileSync(resolvedPath)).digest('hex'),
      sizeBytes: statSync(resolvedPath).size,
    };
  });
})();

const cases = [
  { name: 'add_100K', size: '100K', run: () => add(addA100k, addB100k), minTimeMs: 650 },
  { name: 'add_1M', size: '1M', run: () => add(addA1m, addB1m), minTimeMs: 700 },
  { name: 'sum_all_1M', size: '1M', run: () => sum(sum1m), minTimeMs: 700 },
  { name: 'sum_all_10M', size: '10M', run: () => sum(sum10m), minTimeMs: 1100 },
  { name: 'matmul_128x128', size: '128x128', run: () => matmul(m128, m128), minTimeMs: 700 },
  { name: 'matmul_256x256', size: '256x256', run: () => matmul(m256, m256), minTimeMs: 900 },
  { name: 'index_take_1K_from_100K', size: '100K/1K', run: () => idxSrc.take(idxTake1k, 0), minTimeMs: 700 },
];

const results = {};
for (const benchmarkCase of cases) {
  results[benchmarkCase.name] = {
    size: benchmarkCase.size,
    ...bench(benchmarkCase.run, { minTimeMs: benchmarkCase.minTimeMs, warmupMs: 120 }),
  };
}

process.stdout.write(`${JSON.stringify({
  requestedTier: tierArg,
  loadedTier: tier,
  artifactProvenance: {
    packageMode: packageRootArgument ? 'package-root' : 'checkout',
    packageRoot,
    packageIdentity: packageSource.packageMetadata,
    bindingBuildIdentity: showRuntime().package.buildIdentity,
    javascriptBuildIdentity: javascriptIdentity.sidecar?.sourceRevision ?? null,
    javascriptIdentityReason: javascriptIdentity.reason,
    javascriptClosureKind: javascriptIdentity.closureKind,
    loadedJavaScriptClosure: javascriptIdentity.observedClosure,
    loadedNativeArtifacts,
    loadedWasmArtifacts,
  },
  runtime,
  environment: captureBenchmarkEnvironment({
    tier,
    suite: 'native-wasm-slowdown-worker',
    policy: {
      warmupMilliseconds: 120,
      timing: 'one timed window per case; parent aggregates counterbalanced samples',
      resultRetention: 'process-global last-result sink',
    },
  }),
  correctness: { status: 'pass' },
  timestamp: new Date().toISOString(),
  results,
})}\n`);
