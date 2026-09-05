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
export const WASM_BENCHMARK_CASES = Object.freeze([
  { name: 'add_100K', size: '100K', minTimeMs: 650 },
  { name: 'add_1M', size: '1M', minTimeMs: 700 },
  { name: 'sum_all_1M', size: '1M', minTimeMs: 700 },
  { name: 'sum_all_10M', size: '10M', minTimeMs: 1100 },
  { name: 'matmul_128x128', size: '128x128', minTimeMs: 700 },
  { name: 'matmul_256x256', size: '256x256', minTimeMs: 900 },
  { name: 'index_take_1K_from_100K', size: '100K/1K', minTimeMs: 700 },
].map(Object.freeze));

export function wasmSelection({ caseIds = [], targetMs = null } = {}) {
  if (!Array.isArray(caseIds) || caseIds.some((id) => typeof id !== 'string')) {
    throw new Error('--case values must be case IDs');
  }
  const known = new Set(WASM_BENCHMARK_CASES.map(({ name }) => name));
  const unknown = caseIds.filter((id) => !known.has(id));
  if (unknown.length > 0) throw new Error(`unknown --case values: ${unknown.join(', ')}`);
  if (targetMs !== null && (!Number.isSafeInteger(targetMs) || targetMs < 1 || targetMs > 10_000)) {
    throw new Error('--target-ms must be an integer between 1 and 10000');
  }
  const selected = new Set(caseIds);
  return {
    caseSet: selected.size === 0 ? 'full' : 'subset',
    selectedCaseIds: WASM_BENCHMARK_CASES.filter(({ name }) => selected.size === 0 || selected.has(name))
      .map(({ name }) => name),
    timingMode: targetMs === null ? 'default' : 'custom',
    targetMilliseconds: targetMs,
    warmupMilliseconds: targetMs === null ? 120 : Math.min(120, targetMs),
  };
}

export function parseWasmWorkerArgs(args) {
  const options = { tier: null, packageRoot: null, caseIds: [], targetMs: null, listCases: false };
  let index = 0;
  if (args[0] && !args[0].startsWith('--')) options.tier = args[index++];
  for (; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--list-cases') {
      options.listCases = true;
      continue;
    }
    if (!['--package-root', '--case', '--target-ms'].includes(argument)) {
      throw new Error(`unknown option ${argument}`);
    }
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`${argument} requires a value`);
    if (argument === '--package-root') options.packageRoot = value;
    else if (argument === '--case') options.caseIds.push(value);
    else options.targetMs = Number(value);
  }
  if (!options.listCases && !['native', 'wasm'].includes(options.tier)) {
    throw new Error('Usage: node benchmarks/wasm-report-worker.mjs <native|wasm> [--case <id>] [--target-ms <n>]');
  }
  wasmSelection(options);
  return options;
}

async function main() {
  const options = parseWasmWorkerArgs(process.argv.slice(2));
  if (options.listCases) {
    process.stdout.write(`${JSON.stringify(WASM_BENCHMARK_CASES, null, 2)}\n`);
    return;
  }
  const tierArg = options.tier;
  const packageRootArgument = options.packageRoot;
  const selection = wasmSelection(options);
  const packageSource = resolveNdarxPackageRoot(packageRootArgument ?? CHECKOUT_ROOT, {
    requireWasm: true,
  });
  const packageRoot = packageSource.root;
  if (packageRootArgument && resolve(packageRoot) === resolve(CHECKOUT_ROOT)) {
    console.error('--package-root must name an installed package, not this benchmark checkout');
    process.exit(2);
  }
  const DIST_ENTRY = join(packageRoot, 'dist', 'index.js');

  if (!existsSync(DIST_ENTRY)) {
    console.error(`Missing ${DIST_ENTRY}. Run \`npm run build:ts\` first.`);
    process.exit(2);
  }

  if (tierArg === 'wasm') process.env.NDARX_FORCE_WASM = '1';
  else delete process.env.NDARX_FORCE_WASM;

  const ndarx = await import(pathToFileURL(DIST_ENTRY).href);
  const { tier, showRuntime } = ndarx;
  if (tier !== tierArg) {
    console.error(`Requested tier=${tierArg}, but loaded tier=${tier}.`);
    process.exit(2);
  }

  const results = executeWasmCases(ndarx, options);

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

  process.stdout.write(`${JSON.stringify({
    requestedTier: tierArg,
    loadedTier: tier,
    selection,
    artifactProvenance: {
      packageMode: packageRootArgument ? 'package-root' : 'checkout',
      packageRoot,
      packageIdentity: packageSource.packageMetadata,
      bindingBuildIdentity: runtime.package.buildIdentity,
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
        warmupMilliseconds: selection.warmupMilliseconds,
        timing: 'one timed window per case; parent aggregates counterbalanced samples',
        resultRetention: 'process-global last-result sink',
      },
    }),
    correctness: { status: 'pass' },
    timestamp: new Date().toISOString(),
    results,
  })}\n`);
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

function prepareCase(api, descriptor) {
  const { name } = descriptor;
  if (name.startsWith('add_')) {
    const length = name === 'add_100K' ? 100_000 : 1_000_000;
    const left = api.ones([length]);
    const right = api.ones([length]);
    return {
      run: () => api.add(left, right),
      validate(result) {
        assertEqual(result.shape.join(','), String(length), `${name} shape`);
        assertClose(result.item([0]), 2, `${name} first value`);
        assertClose(result.item([length - 1]), 2, `${name} final value`);
      },
    };
  }
  if (name.startsWith('sum_all_')) {
    const length = name === 'sum_all_1M' ? 1_000_000 : 10_000_000;
    const input = api.ones([length]);
    return {
      run: () => api.sum(input),
      validate: (result) => assertClose(result, length, name),
    };
  }
  if (name.startsWith('matmul_')) {
    const size = name === 'matmul_128x128' ? 128 : 256;
    const matrix = api.ones([size, size]);
    return {
      run: () => api.matmul(matrix, matrix),
      validate(result) {
        assertEqual(result.shape.join(','), `${size},${size}`, `${name} shape`);
        assertClose(result.item([0, 0]), size, `${name} first value`);
        assertClose(result.item([size - 1, size - 1]), size, `${name} final value`);
      },
    };
  }
  const source = api.arange(100_000);
  const indices = Array.from({ length: 1000 }, (_, index) => index);
  return {
    run: () => source.take(indices, 0),
    validate(result) {
      assertEqual(result.shape.join(','), '1000', `${name} shape`);
      assertClose(result.item([0]), 0, `${name} first value`);
      assertClose(result.item([999]), 999, `${name} final value`);
    },
  };
}

export function executeWasmCases(api, options, { benchmark = bench } = {}) {
  const selection = wasmSelection(options);
  const selected = new Set(selection.selectedCaseIds);
  // Prepare only selected fixtures. The default full run preserves its complete
  // held input set and validates every selected operation before any timing.
  const cases = WASM_BENCHMARK_CASES.filter(({ name }) => selected.has(name))
    .map((descriptor) => ({ ...descriptor, ...prepareCase(api, descriptor) }));
  for (const benchmarkCase of cases) benchmarkCase.validate(benchmarkCase.run());
  const results = {};
  for (const benchmarkCase of cases) {
    results[benchmarkCase.name] = {
      size: benchmarkCase.size,
      ...benchmark(benchmarkCase.run, {
        minTimeMs: selection.targetMilliseconds ?? benchmarkCase.minTimeMs,
        warmupMs: selection.warmupMilliseconds,
      }),
    };
  }
  return results;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Wasm benchmark worker failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  });
}
