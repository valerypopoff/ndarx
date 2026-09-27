#!/usr/bin/env node
/** Matched native add layers; lifetime diagnostics, never protected evidence. */
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, lstatSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setImmediate as immediate } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { BENCHMARK_THREAD_ENV_KEYS, captureBenchmarkEnvironment } from './environment.mjs';
import { buildWilliamsSchedule, summarizeComparisonRounds } from './comparison-schema.mjs';
import { beginComparisonOutputAttempt, commitComparisonOutput, failComparisonOutputAttempt } from './comparison-output.mjs';
import { assertPathBelow, assertRealPathBelow, collectCompiledJavaScriptArtifacts, javascriptClosureMetadata, readCheckoutGitState, resolveNdarxPackageRoot } from '../scripts/artifact-provenance.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIB = 1024 ** 2;
const MAX_ALLOCATING_BATCH = 256;
const MAX_RSS_GROWTH_BYTES = 512 * MIB;
let sink;
const HELP = `Usage: node --expose-gc benchmarks/add-layers.mjs [options]
  --size <n>          Repeat for up to 16 sizes (default: 1000, 100000, 1000000)
  --sequence <n,...> Ordered 2..16 size stages, repeats allowed; excludes --size
  --rounds <n>        Complete six-round cycles, 6..60 (default: 6)
  --target-ms <n>     Calibration target, 1..1000 ms (default: 10)
  --budget-mib <n>    Allocating batch payload limit, 1..256 (default: 32)
  --batch <n>         Exact retained count, 1..256; requires --allocation allocate
                     and --retention batch; excludes --target-ms and calibration
  --gc-mode <mode>   Between samples: drain (GC/event-loop turns) or sync (GC only)
                     (default: drain; calibration and round boundaries always drain)
  --retention <mode> latest or batch; repeat for both (default: both)
  --allocation <mode> both, allocate or preallocate (default: both)
                     Preallocate excludes --retention and allocating-add calls
  --package-root <path> Load an already-built native ndarx package (default: checkout)
  --placement      Record relative data-buffer geometry after each timed sample;
                   requires a native build with benchmark-diagnostics enabled
  --output <path>    Fresh atomic JSON (default: unique benchmarks/reports/local file)
  --help             No runtime loads or writes
Native backend only; build numerical/JS changes first. Raw adapters and preallocated
outputs are internal diagnostics, not public API or operation-aligned NumPy evidence.
Payload limits exclude inputs, pool capacity, allocator metadata and delayed finalizers.
Allocating batches hold at most ${MAX_ALLOCATING_BATCH} outputs; observed RSS growth above 512 MiB aborts.
Sequence stages preserve the process pool, with fresh fixtures and automatic calibration
per stage unless --batch fixes the count. Correctness preflight remains in both modes;
they measure post-transition behavior, not cold first-allocation latency.
`;

export function parseAddLayerArgs(args) {
  const options = { sizes: [], rounds: 6, targetMs: 10, budgetMiB: 32, gcMode: 'drain', retentions: [], allocation: 'both' };
  const seen = new Set();
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (flag === '--help') { options.help = true; continue; }
    if (flag === '--placement') {
      if (seen.has(flag)) throw new Error('duplicate --placement');
      seen.add(flag);
      options.placement = true;
      continue;
    }
    const key = { '--size': 'sizes', '--sequence': 'sizeSequence', '--rounds': 'rounds', '--target-ms': 'targetMs', '--budget-mib': 'budgetMiB', '--batch': 'batch', '--gc-mode': 'gcMode', '--retention': 'retentions', '--allocation': 'allocation', '--package-root': 'packageRoot', '--output': 'output' }[flag];
    const value = args[++i];
    if (!key || !value || value.startsWith('--')) throw new Error(`unknown or missing value: ${flag}`);
    if (!['sizes', 'retentions'].includes(key) && seen.has(key)) throw new Error(`duplicate ${flag}`);
    if (key === 'packageRoot' && !value.trim()) throw new Error('--package-root requires a non-empty path');
    seen.add(key);
    if (key === 'sizeSequence') {
      const sizes = value.split(',', 17);
      if (sizes.length > 16) throw new Error('--sequence requires 2..16 size stages');
      if (sizes.some((size) => !/^[1-9]\d*$/.test(size) || !Number.isSafeInteger(Number(size)))) {
        throw new Error('--sequence requires comma-separated positive integers');
      }
      options.sizeSequence = { id: 'ordered-size-stages-v1', sizes: sizes.map(Number) };
    } else if (['sizes', 'rounds', 'targetMs', 'budgetMiB', 'batch'].includes(key)) {
      if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`${flag} requires a positive integer`);
      if (key === 'sizes') options.sizes.push(Number(value));
      else options[key] = Number(value);
    } else if (key === 'retentions') options.retentions.push(value);
    else options[key] = value;
  }
  if (seen.has('sizes') && seen.has('sizeSequence')) throw new Error('--sequence and --size are mutually exclusive');
  if (options.sizeSequence) options.sizes = options.sizeSequence.sizes;
  if (!options.sizes.length) options.sizes = [1000, 100000, 1000000];
  if (!['both', 'allocate', 'preallocate'].includes(options.allocation)) throw new Error('allocation must be both, allocate or preallocate');
  if (options.allocation === 'preallocate' && seen.has('retentions')) throw new Error('--retention is unused with --allocation preallocate');
  if (!options.retentions.length && options.allocation !== 'preallocate') options.retentions = ['latest', 'batch'];
  if (options.rounds > 60 || options.rounds % 6 || options.targetMs > 1000 || options.budgetMiB > 256) throw new Error('round, target or budget outside supported bounds');
  if (options.sizeSequence) {
    if (options.sizes.length < 2 || options.sizes.length > 16) throw new Error('--sequence requires 2..16 size stages');
  } else if (options.sizes.length > 16 || new Set(options.sizes).size !== options.sizes.length) throw new Error('at most 16 distinct sizes are allowed');
  if (!['drain', 'sync'].includes(options.gcMode)) throw new Error('gc mode must be drain or sync');
  if (new Set(options.retentions).size !== options.retentions.length || options.retentions.some((value) => !['latest', 'batch'].includes(value))) throw new Error('retention must be latest and/or batch without duplicates');
  if (options.batch !== undefined) {
    if (options.allocation !== 'allocate' || options.retentions.length !== 1 || options.retentions[0] !== 'batch') {
      throw new Error('--batch requires --allocation allocate --retention batch');
    }
    if (seen.has('targetMs')) throw new Error('--target-ms is unused with --batch');
    if (options.batch > MAX_ALLOCATING_BATCH) throw new Error('--batch exceeds 256 retained outputs');
  }
  for (const size of options.sizes) {
    const cap = allocationCap(size, options.budgetMiB * MIB);
    if (options.batch !== undefined && options.batch > cap) {
      throw new Error('--batch exceeds a stage\'s allocation payload budget');
    }
  }
  return options;
}

/** Preserve ordered stages in one process; each owns fixtures and optional calibration. */
export async function runSizeStages(options, { measure, drain = () => settleFinalizers('drain') }) {
  const results = [];
  for (const [stageIndex, size] of options.sizes.entries()) {
    await drain();
    const measured = await measure(size);
    results.push(options.sizeSequence ? { ...measured, stageIndex } : measured);
  }
  return results;
}

export function allocationCap(size, budgetBytes) {
  const bytes = size * 8;
  if (!Number.isSafeInteger(size) || size <= 0 || !Number.isSafeInteger(bytes) || bytes > budgetBytes) throw new Error('one float64 output must fit in the allocation payload budget');
  return Math.min(MAX_ALLOCATING_BATCH, Math.floor(budgetBytes / bytes));
}

/** A checkpoint guard, not a sampled peak or a hard operating-system memory limit. */
export function createMemoryGuard(initialRss, read = process.memoryUsage) {
  let maxObservedRss = initialRss;
  return () => {
    const snapshot = read();
    maxObservedRss = Math.max(maxObservedRss, snapshot.rss);
    if (snapshot.rss - initialRss > MAX_RSS_GROWTH_BYTES) throw new Error('observed RSS growth exceeded the 512 MiB diagnostic limit');
    return { ...snapshot, maxObservedRss };
  };
}

export async function settleFinalizers(mode, { gc = globalThis.gc, turn = immediate } = {}) {
  sink = null;
  for (let index = 0; index < 4; index += 1) {
    gc();
    if (mode === 'drain') await turn();
  }
}

function checkValues(values, size, expected) {
  if (values.length !== size) throw new Error('incorrect output length');
  for (let i = 0; i < size; i += 1) if (values[i] !== expected(i)) throw new Error(`incorrect element ${i}`);
}

export function createAddLayers(stable, experimental, raw, size, allocation = 'both') {
  const allocating = allocation !== 'preallocate';
  const preallocated = allocation !== 'allocate';
  // Match the canonical comparison's constructors and values. The raw and
  // experimental calls share physical fixtures so only the call seam differs.
  const a = experimental.arange(size), b = experimental.arange(size);
  const out = preallocated ? experimental.zeros([size]) : null;
  const stableLayer = allocating ? (() => {
    const a = stable.arange(size), b = stable.arange(size);
    return { name: 'stable', a, b, out: null, read: stable.toTypedArray,
      add: () => stable.add(a, b), into: null };
  })() : null;
  return [
    ...(stableLayer ? [stableLayer] : []),
    { name: 'experimental', a, b, out, read: (array) => array.toF64Array(),
      add: allocating ? () => experimental.add(a, b) : null,
      into: preallocated ? () => { experimental.addInto(a, b, out); return out; } : null },
    { name: 'raw', a, b, out, read: (array) => array.toF64Array(),
      add: allocating ? () => raw.__rawAdd(a, b) : null,
      into: preallocated ? () => { raw.__rawAddInto(a, b, out); return out; } : null },
  ];
}

export function validateAddLayers(layers, size, allocation = 'both') {
  for (const layer of layers) {
    const checkLayout = (array) => {
      if (array.dtype !== 'float64' || array.shape.length !== 1 || array.shape[0] !== size
          || array.isCContiguous !== true) throw new Error(`${layer.name}: array dtype/shape/layout differs`);
    };
    for (const input of [layer.a, layer.b]) checkLayout(input);
    if (allocation !== 'preallocate') {
      const first = layer.add(), second = layer.add();
      for (const output of [first, second]) {
        checkLayout(output);
        if (output.sharesMemory(layer.a) || output.sharesMemory(layer.b)
            || (layer.out && output.sharesMemory(layer.out))) throw new Error(`${layer.name}: output aliases input/preallocated storage`);
        checkValues(layer.read(output), size, (i) => i + i);
      }
      if (first.sharesMemory(second)) throw new Error(`${layer.name}: independently live outputs alias`);
    }
    if (allocation !== 'allocate' && layer.into) {
      checkLayout(layer.out);
      if (layer.out.sharesMemory(layer.a) || layer.out.sharesMemory(layer.b)) throw new Error(`${layer.name}: preallocated output aliases inputs`);
      // Shared fixtures must not let an earlier layer's correct result conceal
      // a no-op or partial write in this layer. Poison outside timing, every time.
      layer.out.setSliceScalar('...', NaN);
      if (layer.into() !== layer.out) throw new Error(`${layer.name}: preallocated output identity changed`);
      checkValues(layer.read(layer.out), size, (i) => i + i);
    }
    checkValues(layer.read(layer.a), size, (i) => i);
    checkValues(layer.read(layer.b), size, (i) => i);
  }
}

export function measureAddBatch(fn, iterations, retention, now = performance.now.bind(performance), observe) {
  const outputs = retention === 'batch' ? new Array(iterations) : null;
  const started = now();
  if (outputs) {
    for (let index = 0; index < iterations; index += 1) outputs[index] = fn();
    sink = outputs;
  }
  else for (let index = 0; index < iterations; index += 1) sink = fn();
  const elapsedMs = now() - started;
  // Inspect retained outputs only after the timed interval and before clearing
  // references. The default path has no observer and retains its old behavior.
  let placement;
  try { if (observe) placement = observe(outputs ?? [sink]); }
  finally {
    if (outputs) outputs.fill(null);
    sink = null;
  }
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) throw new Error('no positive finite timing interval');
  return { iterations, elapsedMs, hz: iterations * 1000 / elapsedMs,
    ...(observe ? { placement } : {}) };
}

async function calibrate(fn, cap, options, checkMemory) {
  let count = 1;
  while (true) {
    await settleFinalizers('drain');
    const measured = measureAddBatch(fn, count, 'latest');
    checkMemory();
    if (measured.elapsedMs >= Math.min(2, options.targetMs / 5) || count === cap) {
      return Math.max(1, Math.min(cap, Math.floor(count * options.targetMs / measured.elapsedMs)));
    }
    count = Math.min(cap, count * 4);
  }
}

export function buildAddLayerSchedule(groups, rounds) {
  const contracts = buildWilliamsSchedule(groups);
  const layers = new Map(groups.map((group) => [group, buildWilliamsSchedule(group.layers)]));
  return Array.from({ length: rounds }, (_, round) => contracts[round % contracts.length]
    .map((group, contractPosition) => ({ group, contractPosition,
      layers: layers.get(group)[round % layers.get(group).length] })));
}

export async function measureSize(layers, size, options, checkMemory, {
  settle = settleFinalizers, calibrateBatch = calibrate, measureBatch = measureAddBatch,
  placementProbe,
} = {}) {
  const allocation = options.allocation ?? 'both';
  checkMemory();
  validateAddLayers(layers, size, allocation);
  checkMemory();
  const cap = allocationCap(size, options.budgetMiB * MIB);
  const allocatingIterations = allocation === 'preallocate' ? null
    : options.batch ?? await calibrateBatch(layers.find((layer) => layer.name === 'raw').add, cap, options, checkMemory);
  const intoLayers = layers.filter((layer) => layer.into);
  const intoIterations = allocation === 'allocate' ? null
    : await calibrateBatch(intoLayers.find((layer) => layer.name === 'raw').into, 500000, options, checkMemory);
  const groups = [
    ...(allocation === 'preallocate' ? [] : options.retentions.map((retention) => ({ allocation: 'allocate', retention, layers, iterations: allocatingIterations }))),
    ...(allocation === 'allocate' ? [] : [{ allocation: 'preallocate', retention: 'caller-owned-output', layers: intoLayers, iterations: intoIterations }]),
  ];
  await settle('drain');
  const schedule = buildAddLayerSchedule(groups, options.rounds);
  const samples = [];
  const before = checkMemory();
  for (let round = 0; round < options.rounds; round += 1) {
    for (const { group, contractPosition, layers: orderedLayers } of schedule[round]) {
      for (const [position, layer] of orderedLayers.entries()) {
        await settle(options.gcMode);
        const observe = placementProbe
          ? (outputs) => outputs.map((output) => placementProbe(layer.a, layer.b, output))
          : undefined;
        const sample = measureBatch(group.allocation === 'allocate' ? layer.add : layer.into,
          group.iterations, group.retention, undefined, observe);
        checkMemory();
        samples.push({ round, contractPosition, position, layer: layer.name, allocation: group.allocation, retention: group.retention, ...sample });
      }
    }
    // Even sync mode must yield between rounds so deferred native finalizers
    // cannot accumulate across the entire run. Settlement is not proof of release.
    await settle('drain');
    checkMemory();
  }
  const after = checkMemory();
  validateAddLayers(layers, size, allocation);
  checkMemory();
  const summaries = groups.flatMap((group) => group.layers.map((layer) => ({
    layer: layer.name, allocation: group.allocation, retention: group.retention,
    ...summarizeComparisonRounds(samples.filter((sample) => sample.layer === layer.name && sample.retention === group.retention).map((sample) => sample.hz)),
  })));
  return { size, dtype: 'float64', layout: 'contiguous', allocatingIterationCap: allocatingIterations === null ? null : cap,
    allocatingBatchPayloadBytes: allocatingIterations === null ? null : allocatingIterations * size * 8, memorySnapshots: { before, after },
    correctnessPassed: true, samples, summaries };
}

export function resolveAddLayerPackage(packageRoot = ROOT) {
  const source = resolveNdarxPackageRoot(packageRoot, { requireWasm: false });
  const loaderEntry = assertPathBelow(source.root, join(source.distRoot, 'loader.js'), 'native loader entry');
  if (!existsSync(loaderEntry) || !lstatSync(loaderEntry).isFile()) throw new Error(`incomplete package root: missing regular file ${loaderEntry}`);
  assertRealPathBelow(source.root, loaderEntry, 'native loader entry');
  return source;
}

export function captureAddLayerSource(packageSource, nativePaths, runtime) {
  if (nativePaths.length !== 1) throw new Error('expected exactly one native artifact');
  const path = assertPathBelow(packageSource.root, nativePaths[0], 'loaded native artifact');
  assertRealPathBelow(packageSource.root, path, 'loaded native artifact');
  if (!lstatSync(path).isFile()) throw new Error('loaded native artifact must be a regular file');
  const artifact = (path) => ({ path, sha256: createHash('sha256').update(readFileSync(path)).digest('hex'), sizeBytes: statSync(path).size });
  const nativeArtifact = artifact(path);
  const checkout = readCheckoutGitState(ROOT);
  return {
    packageRoot: packageSource.root, packageMetadata: packageSource.packageMetadata,
    // These executed/configuration inputs lie outside the compiled dist closure.
    packageLoaderArtifact: artifact(join(packageSource.root, 'index.js')),
    packageManifestArtifact: artifact(packageSource.packageJsonPath),
    // This identifies the runner checkout, never the selected package's code.
    benchmarkCheckout: { root: ROOT, revision: checkout.gitRevision, dirty: checkout.worktreeDirty },
    nativeArtifact, runnerSha256: createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex'),
    runtime, javascriptClosure: javascriptClosureMetadata(packageSource.distRoot,
      collectCompiledJavaScriptArtifacts(packageSource.distRoot, { entries: ['index.js', 'experimental.js', 'loader.js'] })),
  };
}

export function createAddLayerPolicy(options) {
  const allocating = options.allocation !== 'preallocate';
  const preallocated = options.allocation !== 'allocate';
  const fixedBatch = options.batch !== undefined;
  return { rounds: options.rounds, targetMs: fixedBatch ? null : options.targetMs, allocationPayloadBudgetBytes: options.budgetMiB * MIB,
    measurementContract: fixedBatch ? 'native-add-layers-fixed-batch-v1' : 'native-add-layers-v2', allocation: options.allocation,
    preallocatedApi: preallocated ? 'experimental.addInto(a,b,out)' : null,
    inputFixture: preallocated ? 'arange-zero-output-v1' : 'arange-inputs-v1',
    fixtureSharing: `experimental-and-raw-share-inputs${preallocated ? '-and-output' : ''};${allocating ? 'stable-inputs-independent' : 'stable-fixtures-omitted'}`,
    preallocatedValidation: preallocated ? 'poison-complete-output-before-each-layer-outside-timing' : null,
    gcMode: options.gcMode, gcPasses: 4, calibrationAndRoundBoundaryGcMode: 'drain',
    maxAllocatingIterations: MAX_ALLOCATING_BATCH, maxRssGrowthBytes: MAX_RSS_GROWTH_BYTES,
    threadPolicy: 'fixed:1', retentions: options.retentions,
    calibration: fixedBatch ? 'none; explicit retained count across every stage and layer; correctness preflight still warms the process'
      : 'raw layer sets identical counts within each contract; setup, GC and finalizer settlement excluded',
    ...(fixedBatch ? { fixedAllocatingIterations: options.batch } : {}),
    ...(options.sizeSequence ? { sizeSequence: options.sizeSequence } : {}),
    ...(options.placement ? {
      placement: 'post-timing-all-retained-outputs-v1;virtual-only;diagnostic-native-build',
      placementResidueOrder: ['a', 'b', 'output'],
      placementDistanceOrder: ['a-b', 'a-output', 'b-output'],
    } : {}) };
}

export async function main(args = process.argv.slice(2)) {
  const options = parseAddLayerArgs(args);
  if (options.help) { console.log(HELP); return; }
  if (typeof globalThis.gc !== 'function') throw new Error('exposed GC is required; use node --expose-gc');
  const output = resolve(options.output || join(ROOT, 'benchmarks', 'reports', 'local', `add-layers-${Date.now()}-${randomUUID()}.json`));
  if (existsSync(output) || existsSync(`${output}.in-progress.json`)) throw new Error('output must be fresh; preserve prior reports and failed attempts');
  const attempt = beginComparisonOutputAttempt(output, { suite: 'ndarx-native-add-layers' });
  try {
    const initialRss = process.memoryUsage().rss;
    const checkMemory = createMemoryGuard(initialRss);
    for (const key of BENCHMARK_THREAD_ENV_KEYS) process.env[key] = '1';
    const packageSource = resolveAddLayerPackage(options.packageRoot);
    const stable = await import(pathToFileURL(join(packageSource.distRoot, 'index.js')).href);
    const experimental = await import(pathToFileURL(join(packageSource.distRoot, 'experimental.js')).href);
    const raw = await import(pathToFileURL(join(packageSource.distRoot, 'loader.js')).href);
    if (stable.tier !== 'native' || raw.tier !== 'native') throw new Error('native backend required');
    for (const name of [
      ...(options.allocation === 'preallocate' ? [] : ['__rawAdd']),
      ...(options.allocation === 'allocate' ? [] : ['__rawAddInto']),
    ]) if (typeof raw[name] !== 'function') throw new Error(`missing native capability ${name}`);
    if (options.allocation !== 'allocate' && typeof experimental.addInto !== 'function') throw new Error('missing experimental capability addInto');
    const require = createRequire(join(packageSource.root, 'package.json'));
    let placementProbe;
    if (options.placement) {
      const binding = require(join(packageSource.root, 'index.js'));
      if (typeof binding.__ndarxBenchmarkDataPlacement !== 'function') {
        throw new Error('--placement requires a native benchmark-diagnostics build');
      }
      const { unwrapSupportedArray } = await import(pathToFileURL(join(packageSource.distRoot, 'supported-facade-internal.js')).href);
      placementProbe = (left, right, output) => {
        const result = binding.__ndarxBenchmarkDataPlacement(
          unwrapSupportedArray(left), unwrapSupportedArray(right), unwrapSupportedArray(output));
        if (!result) throw new Error('placement probe rejected a nonempty Add fixture');
        return result;
      };
    }
    const paths = Object.keys(require.cache).filter((path) => path.endsWith('.node'));
    const policy = createAddLayerPolicy(options);
    const environment = await captureBenchmarkEnvironment({ tier: 'native', suite: 'ndarx-native-add-layers', policy });
    const source = captureAddLayerSource(packageSource, paths, stable.showRuntime());
    const sizes = await runSizeStages(options, {
      measure: (size) => measureSize(createAddLayers(stable, experimental, raw, size, options.allocation), size, options, checkMemory, { placementProbe }),
    });
    const report = { schemaVersion: 2, suite: 'ndarx-native-add-layers', generatedAt: new Date().toISOString(),
      claimEligibility: { eligible: false, reasons: ['layer-lifetime-diagnostic', 'not-protected-evidence'] },
      policy, environment, source, initialRss,
      memoryContract: 'RSS checkpoints are not peaks or a hard OS memory limit; payload bounds exclude inputs, allocator overhead, pools and delayed native finalizers; GC turns do not prove all finalizers completed', sizes };
    commitComparisonOutput(attempt, `${JSON.stringify(report, null, 2)}\n`);
    console.table(sizes.flatMap((entry) => entry.summaries.map((row) => ({ ...(options.sizeSequence ? { stageIndex: entry.stageIndex } : {}), size: entry.size, layer: row.layer, contract: `${row.allocation}/${row.retention}`, 'ns/op': Math.round(row.medianNs), 'MAD %': row.madPercent.toFixed(2) }))));
    console.log(`Diagnostic saved: ${output}`);
    return report;
  } catch (error) { failComparisonOutputAttempt(attempt, { error: error.message }); throw error; }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 2; });
}
