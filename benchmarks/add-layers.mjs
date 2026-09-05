#!/usr/bin/env node
/** Matched native add layers; lifetime diagnostics, never protected evidence. */
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setImmediate as immediate } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { spawnSync } from 'node:child_process';
import { BENCHMARK_THREAD_ENV_KEYS, captureBenchmarkEnvironment } from './environment.mjs';
import { buildWilliamsSchedule, summarizeComparisonRounds } from './comparison-schema.mjs';
import { beginComparisonOutputAttempt, commitComparisonOutput, failComparisonOutputAttempt } from './comparison-output.mjs';
import { collectCompiledJavaScriptArtifacts, javascriptClosureMetadata } from '../scripts/artifact-provenance.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIB = 1024 ** 2;
const MAX_RSS_GROWTH_BYTES = 512 * MIB;
let sink;
const HELP = `Usage: node --expose-gc benchmarks/add-layers.mjs [options]
  --size <n>          Repeat for up to 16 sizes (default: 1000, 100000, 1000000)
  --sequence <n,...> Ordered 2..16 size stages, repeats allowed; excludes --size
  --rounds <n>        Complete six-round cycles, 6..60 (default: 6)
  --target-ms <n>     Calibration target, 1..1000 ms (default: 10)
  --budget-mib <n>    Allocating batch payload limit, 1..256 (default: 32)
  --gc-mode <mode>   Between samples: drain (GC/event-loop turns) or sync (GC only)
                     (default: drain; calibration and round boundaries always drain)
  --retention <mode> latest or batch; repeat for both (default: both)
  --output <path>    Fresh atomic JSON (default: unique benchmarks/reports/local file)
  --help             No runtime loads or writes
Native checkout only; build numerical/JS changes first. Raw adapters and preallocated
outputs are internal diagnostics, not public API or operation-aligned NumPy evidence.
Payload limits exclude inputs, pool capacity, allocator metadata and delayed finalizers.
Allocating batches hold at most 256 outputs; observed RSS growth above 512 MiB aborts.
Sequence stages preserve the process pool, with fresh fixtures and calibration per stage;
they measure post-transition behavior, not cold first-allocation latency.
`;

export function parseAddLayerArgs(args) {
  const options = { sizes: [], rounds: 6, targetMs: 10, budgetMiB: 32, gcMode: 'drain', retentions: [] };
  const seen = new Set();
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (flag === '--help') { options.help = true; continue; }
    const key = { '--size': 'sizes', '--sequence': 'sizeSequence', '--rounds': 'rounds', '--target-ms': 'targetMs', '--budget-mib': 'budgetMiB', '--gc-mode': 'gcMode', '--retention': 'retentions', '--output': 'output' }[flag];
    const value = args[++i];
    if (!key || !value || value.startsWith('--')) throw new Error(`unknown or missing value: ${flag}`);
    if (!['sizes', 'retentions'].includes(key) && seen.has(key)) throw new Error(`duplicate ${flag}`);
    seen.add(key);
    if (key === 'sizeSequence') {
      const sizes = value.split(',');
      if (sizes.some((size) => !/^[1-9]\d*$/.test(size) || !Number.isSafeInteger(Number(size)))) {
        throw new Error('--sequence requires comma-separated positive integers');
      }
      options.sizeSequence = { id: 'ordered-size-stages-v1', sizes: sizes.map(Number) };
    } else if (['sizes', 'rounds', 'targetMs', 'budgetMiB'].includes(key)) {
      if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`${flag} requires a positive integer`);
      if (key === 'sizes') options.sizes.push(Number(value));
      else options[key] = Number(value);
    } else if (key === 'retentions') options.retentions.push(value);
    else options[key] = value;
  }
  if (seen.has('sizes') && seen.has('sizeSequence')) throw new Error('--sequence and --size are mutually exclusive');
  if (options.sizeSequence) options.sizes = options.sizeSequence.sizes;
  if (!options.sizes.length) options.sizes = [1000, 100000, 1000000];
  if (!options.retentions.length) options.retentions = ['latest', 'batch'];
  if (options.rounds > 60 || options.rounds % 6 || options.targetMs > 1000 || options.budgetMiB > 256) throw new Error('round, target or budget outside supported bounds');
  if (options.sizeSequence) {
    if (options.sizes.length < 2 || options.sizes.length > 16) throw new Error('--sequence requires 2..16 size stages');
  } else if (options.sizes.length > 16 || new Set(options.sizes).size !== options.sizes.length) throw new Error('at most 16 distinct sizes are allowed');
  if (!['drain', 'sync'].includes(options.gcMode)) throw new Error('gc mode must be drain or sync');
  if (new Set(options.retentions).size !== options.retentions.length || options.retentions.some((value) => !['latest', 'batch'].includes(value))) throw new Error('retention must be latest and/or batch without duplicates');
  for (const size of options.sizes) allocationCap(size, options.budgetMiB * MIB);
  return options;
}

/** Preserve ordered stages in one process; each measurement owns its fixtures and calibration. */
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
  return Math.min(256, Math.floor(budgetBytes / bytes));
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

function leftValue(i) { return (i % 97) * 0.25 - 12; }
function rightValue(i) { return (i % 89) * 0.5 + 1; }
function checkValues(values, size, expected) {
  if (values.length !== size) throw new Error('incorrect output length');
  for (let i = 0; i < size; i += 1) if (values[i] !== expected(i)) throw new Error(`incorrect element ${i}`);
}

export function createAddLayers(stable, experimental, raw, size) {
  const left = Float64Array.from({ length: size }, (_, i) => leftValue(i));
  const right = Float64Array.from({ length: size }, (_, i) => rightValue(i));
  const native = (data) => raw.__rawFromFloat64Array(data, [size]);
  const make = (name, create, read, add, into) => {
    const a = create(left), b = create(right), out = create(new Float64Array(size));
    return { name, a, b, out, read, add: () => add(a, b), into: into ? () => into(a, b, out) : null };
  };
  return [
    make('stable', (data) => stable.array(Array.from(data), [size]), stable.toTypedArray, stable.add),
    make('experimental', native, (array) => array.toF64Array(), experimental.add, (a, b, out) => experimental.add(a, b, { out })),
    make('raw', native, (array) => array.toF64Array(), raw.__rawAdd, (a, b, out) => { raw.__rawAddInto(a, b, out); return out; }),
  ];
}

export function validateAddLayers(layers, size) {
  for (const layer of layers) {
    const checkLayout = (array) => {
      if (array.dtype !== 'float64' || array.shape.length !== 1 || array.shape[0] !== size
          || array.isCContiguous !== true) throw new Error(`${layer.name}: array dtype/shape/layout differs`);
    };
    for (const input of [layer.a, layer.b, layer.out]) checkLayout(input);
    const first = layer.add(), second = layer.add();
    for (const output of [first, second]) {
      checkLayout(output);
      if (output.sharesMemory(layer.a) || output.sharesMemory(layer.b) || output.sharesMemory(layer.out)) throw new Error(`${layer.name}: output aliases input/preallocated storage`);
      checkValues(layer.read(output), size, (i) => leftValue(i) + rightValue(i));
    }
    if (first.sharesMemory(second)) throw new Error(`${layer.name}: independently live outputs alias`);
    if (layer.into) {
      if (layer.out.sharesMemory(layer.a) || layer.out.sharesMemory(layer.b)) throw new Error(`${layer.name}: preallocated output aliases inputs`);
      if (layer.into() !== layer.out) throw new Error(`${layer.name}: preallocated output identity changed`);
      checkValues(layer.read(layer.out), size, (i) => leftValue(i) + rightValue(i));
    }
    checkValues(layer.read(layer.a), size, leftValue);
    checkValues(layer.read(layer.b), size, rightValue);
  }
}

export function measureAddBatch(fn, iterations, retention, now = performance.now.bind(performance)) {
  const outputs = retention === 'batch' ? new Array(iterations) : null;
  const started = now();
  if (outputs) {
    for (let index = 0; index < iterations; index += 1) outputs[index] = fn();
    sink = outputs;
  }
  else for (let index = 0; index < iterations; index += 1) sink = fn();
  const elapsedMs = now() - started;
  // Clearing references is outside timing; native finalizers settle separately.
  if (outputs) outputs.fill(null);
  sink = null;
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) throw new Error('no positive finite timing interval');
  return { iterations, elapsedMs, hz: iterations * 1000 / elapsedMs };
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

async function measureSize(layers, size, options, checkMemory) {
  checkMemory();
  validateAddLayers(layers, size);
  checkMemory();
  const cap = allocationCap(size, options.budgetMiB * MIB);
  const allocatingIterations = await calibrate(layers.find((layer) => layer.name === 'raw').add, cap, options, checkMemory);
  const intoLayers = layers.filter((layer) => layer.into);
  const intoIterations = await calibrate(intoLayers.find((layer) => layer.name === 'raw').into, 500000, options, checkMemory);
  const groups = [
    ...options.retentions.map((retention) => ({ allocation: 'allocate', retention, layers, iterations: allocatingIterations })),
    { allocation: 'preallocate', retention: 'caller-owned-output', layers: intoLayers, iterations: intoIterations },
  ];
  await settleFinalizers('drain');
  const schedule = buildAddLayerSchedule(groups, options.rounds);
  const samples = [];
  const before = checkMemory();
  for (let round = 0; round < options.rounds; round += 1) {
    for (const { group, contractPosition, layers: orderedLayers } of schedule[round]) {
      for (const [position, layer] of orderedLayers.entries()) {
        await settleFinalizers(options.gcMode);
        const sample = measureAddBatch(group.allocation === 'allocate' ? layer.add : layer.into, group.iterations, group.retention);
        checkMemory();
        samples.push({ round, contractPosition, position, layer: layer.name, allocation: group.allocation, retention: group.retention, ...sample });
      }
    }
    // Even sync mode must yield between rounds so deferred native finalizers
    // cannot accumulate across the entire run. Settlement is not proof of release.
    await settleFinalizers('drain');
    checkMemory();
  }
  const after = checkMemory();
  validateAddLayers(layers, size);
  checkMemory();
  const summaries = groups.flatMap((group) => group.layers.map((layer) => ({
    layer: layer.name, allocation: group.allocation, retention: group.retention,
    ...summarizeComparisonRounds(samples.filter((sample) => sample.layer === layer.name && sample.retention === group.retention).map((sample) => sample.hz)),
  })));
  return { size, dtype: 'float64', layout: 'contiguous', allocatingIterationCap: cap,
    allocatingBatchPayloadBytes: allocatingIterations * size * 8, memorySnapshots: { before, after },
    correctnessPassed: true, samples, summaries };
}

function git(args) {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 15000 });
  return result.status === 0 ? result.stdout.trim() : null;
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
    const stable = await import(pathToFileURL(join(ROOT, 'dist', 'index.js')).href);
    const experimental = await import(pathToFileURL(join(ROOT, 'dist', 'experimental.js')).href);
    const raw = await import(pathToFileURL(join(ROOT, 'dist', 'loader.js')).href);
    if (stable.tier !== 'native' || raw.tier !== 'native') throw new Error('native backend required');
    for (const name of ['__rawFromFloat64Array', '__rawAdd', '__rawAddInto']) if (typeof raw[name] !== 'function') throw new Error(`missing native capability ${name}`);
    const require = createRequire(join(ROOT, 'package.json'));
    const paths = Object.keys(require.cache).filter((path) => path.endsWith('.node'));
    if (paths.length !== 1) throw new Error('expected exactly one native artifact');
    const nativeArtifact = { path: paths[0], sha256: createHash('sha256').update(readFileSync(paths[0])).digest('hex'), sizeBytes: statSync(paths[0]).size };
    const policy = { rounds: options.rounds, targetMs: options.targetMs, allocationPayloadBudgetBytes: options.budgetMiB * MIB,
      gcMode: options.gcMode, gcPasses: 4, calibrationAndRoundBoundaryGcMode: 'drain',
      maxAllocatingIterations: 256, maxRssGrowthBytes: MAX_RSS_GROWTH_BYTES,
      threadPolicy: 'fixed:1', retentions: options.retentions,
      calibration: 'raw layer sets identical counts within each contract; setup, GC and finalizer settlement excluded',
      ...(options.sizeSequence ? { sizeSequence: options.sizeSequence } : {}) };
    const environment = captureBenchmarkEnvironment({ tier: 'native', suite: 'ndarx-native-add-layers', policy });
    const source = { revision: git(['rev-parse', 'HEAD']), dirty: git(['status', '--porcelain']) !== '', nativeArtifact,
      runnerSha256: createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex'),
      runtime: stable.showRuntime(), javascriptClosure: javascriptClosureMetadata(join(ROOT, 'dist'), collectCompiledJavaScriptArtifacts(join(ROOT, 'dist'))) };
    const sizes = await runSizeStages(options, {
      measure: (size) => measureSize(createAddLayers(stable, experimental, raw, size), size, options, checkMemory),
    });
    const report = { schemaVersion: 1, suite: 'ndarx-native-add-layers', generatedAt: new Date().toISOString(),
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
