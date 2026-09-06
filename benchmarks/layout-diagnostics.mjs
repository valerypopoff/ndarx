#!/usr/bin/env node
/** Local native layout/layer probes. These cases never extend the protected comparison manifest. */
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { LAYOUT_CASES, DEFAULT_LAYOUT_CASE_IDS, LAYOUT_FIXTURE_ID, createLayoutCaseLayers,
  stableLayoutUnsupportedReason } from './layout-cases.mjs';
import { buildWilliamsSchedule, summarizeComparisonRounds } from './comparison-schema.mjs';
import { createComparisonLifecycle, calibrateComparisonIterations, COMPARISON_NODE_GC_POLICY,
  COMPARISON_RSS_OBSERVATION_POLICY, COMPARISON_MAX_RSS_GROWTH_BYTES } from './comparison-lifecycle.mjs';
import { captureBenchmarkEnvironment } from './environment.mjs';
import { openLocalDiagnosticRuntime, createLocalDiagnosticOutput } from './local-diagnostic-runtime.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SUITE = 'ndarx-native-layout-diagnostic';
const MIB = 1024 * 1024;
const LAYERS = ['stable', 'experimental', 'raw'];
const LAYOUTS = ['contiguous', 'stride2', 'reverse2', 'transpose'];
const check = (condition, message) => { if (!condition) throw new Error(message); };
const HELP = `Usage: node --expose-gc benchmarks/layout-diagnostics.mjs [options]
  --list                 List matching immutable cases; no runtime loads or output files
  --all                  Full 90-case inventory instead of the small default overview
  --case <id>            Repeat exact cases in the requested order
  --operation <name>     add, copy or matmul; repeat to select families
  --layout <name>        contiguous, stride2, reverse2 or transpose; repeat
  --layer <name>         stable, experimental or raw; repeat (default: all distinct layers)
  --rounds <n>           Complete balanced cycles, 6..60, multiple of 6 (default: 6)
  --target-ms <n>        Calibration target, 1..1000 ms (default: 10)
  --iterations <n>       Fixed 1..256 calls per sample; excludes --target-ms
  --budget-mib <n>       Per-sample output payload ceiling, 1..64 (default: 32)
  --package-root <path>  Already-built native ndarx package (default: checkout)
  --output <path>        Fresh JSON; default unique ignored local report
  --help                Show this message alone
stride2/reverse2 are genuine last-axis +2/-2 views, not materialized copies.
Unsupported stable layouts and identical API aliases are recorded, never timed as fake peers.
All layers share call counts within a case. Each sample retains only its latest result,
then drains four GC/event-loop turns. Payload caps do not bound RSS or native finalizer lag.
Core layout_matmul immediate-drop results have a different lifetime contract.
`;

export function parseLayoutDiagnosticArgs(args) {
  check(Array.isArray(args) && args.every((value) => typeof value === 'string' && !value.includes('\0')), 'arguments must be strings without NUL');
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const options = { cases: [], operations: [], layouts: [], layers: [], all: false, list: false,
    rounds: 6, targetMs: 10, budgetMiB: 32 };
  const seen = new Set();
  const mapping = { '--case': 'cases', '--operation': 'operations', '--layout': 'layouts', '--layer': 'layers',
    '--rounds': 'rounds', '--target-ms': 'targetMs', '--iterations': 'iterations', '--budget-mib': 'budgetMiB',
    '--package-root': 'packageRoot', '--output': 'output' };
  const repeated = ['cases', 'operations', 'layouts', 'layers'];
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag === '--all' || flag === '--list') {
      check(!seen.has(flag), `duplicate ${flag}`); seen.add(flag); options[flag.slice(2)] = true; continue;
    }
    check(Object.hasOwn(mapping, flag), `unknown option ${flag}; --help must be used alone`);
    const key = mapping[flag];
    check(repeated.includes(key) || !seen.has(key), `duplicate ${flag}`); seen.add(key);
    const value = args[++index];
    check(value?.trim() && !value.startsWith('--'), `${flag} requires a value`);
    if (repeated.includes(key)) {
      check(!options[key].includes(value), `duplicate ${flag} value`); options[key].push(value);
    } else if (['rounds', 'targetMs', 'iterations', 'budgetMiB'].includes(key)) {
      check(/^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)), `${flag} requires a positive safe integer`);
      options[key] = Number(value);
    } else options[key] = resolve(value);
  }
  check(options.rounds <= 60 && options.rounds % 6 === 0, 'rounds must be 6..60 in complete six-round cycles');
  check(options.targetMs <= 1000 && options.budgetMiB <= 64 && (options.iterations === undefined || options.iterations <= 256), 'timing, iteration or payload limit exceeded');
  check(!(seen.has('iterations') && seen.has('targetMs')), '--iterations excludes --target-ms');
  check(!(options.all && options.cases.length), '--all excludes --case');
  check(options.operations.every((value) => ['add', 'copy', 'matmul'].includes(value)), 'unknown operation');
  check(options.layouts.every((value) => LAYOUTS.includes(value)), 'unknown layout');
  check(options.layers.every((value) => LAYERS.includes(value)), 'unknown layer');
  check(!options.list || !['rounds', 'targetMs', 'iterations', 'budgetMiB', 'packageRoot', 'output'].some((key) => seen.has(key)), '--list excludes runtime, output and timing options');
  if (!options.layers.length) options.layers = [...LAYERS];
  options.selectedCases = selectLayoutCases(options);
  for (const spec of options.selectedCases) {
    const cap = layoutIterationCap(spec.outputPayloadBytes, options.budgetMiB * MIB);
    check(options.iterations === undefined || options.iterations <= cap, `fixed iterations exceed output payload budget for ${spec.id}`);
  }
  return options;
}

export function selectLayoutCases(options) {
  const catalog = new Map(LAYOUT_CASES.map((entry) => [entry.id, entry]));
  const chosen = options.cases.length ? options.cases.map((id) => {
    check(catalog.has(id), `unknown layout case ${id}`); return catalog.get(id);
  }) : (options.all || options.list || options.operations.length || options.layouts.length ? LAYOUT_CASES
    : DEFAULT_LAYOUT_CASE_IDS.map((id) => catalog.get(id)));
  const selected = chosen.filter((entry) => (!options.operations.length || options.operations.includes(entry.operation))
    && (!options.layouts.length || options.layouts.includes(entry.layout)));
  check(selected.length > 0, 'no layout cases match the selection');
  check(!options.cases.length || selected.length === chosen.length, 'explicit case conflicts with operation/layout filters');
  return selected;
}

export function layoutIterationCap(outputBytes, budgetBytes) {
  check(Number.isSafeInteger(outputBytes) && outputBytes > 0 && Number.isSafeInteger(budgetBytes)
    && budgetBytes >= outputBytes, 'one output must fit the payload budget');
  return Math.min(256, Math.floor(budgetBytes / outputBytes));
}

export function selectedLayoutLayers(fixture, requested) {
  const names = new Set(requested);
  for (const alias of fixture.aliases) if (names.has(alias.name)) names.add(alias.target);
  return fixture.layers.filter((layer) => names.has(layer.name));
}

function validateLayerPartition(spec, names, aliases, unsupported, requested) {
  check(new Set(names).size === names.length && names.every((name) => LAYERS.includes(name)), 'invalid timed layer inventory');
  check(Array.isArray(aliases) && aliases.length <= 1 && Array.isArray(unsupported)
    && unsupported.length <= 1, 'invalid diagnostic alias/unsupported inventory');
  for (const alias of aliases) check(alias.name === 'experimental' && alias.target === 'raw'
    && alias.reason === (spec.operation === 'copy' ? 'identical shared backend array.copy method' : 'identical exported function and shared inputs')
    && requested.includes(alias.name) && names.includes(alias.target), 'invalid diagnostic layer alias');
  const stableReason = stableLayoutUnsupportedReason(spec);
  const expectedUnsupported = requested.includes('stable') && stableReason !== null
    ? [{ name: 'stable', reason: stableReason }] : [];
  check(isDeepStrictEqual(unsupported, expectedUnsupported), 'unsupported stable contract must be reported exactly');
  if (spec.operation === 'copy' && requested.includes('experimental')) {
    check(aliases.length === 1, 'experimental copy must alias the shared raw method');
  }
  for (const name of requested) {
    const coverage = Number(names.includes(name)) + aliases.filter((entry) => entry.name === name).length
      + unsupported.filter((entry) => entry.name === name).length;
    check(coverage === 1, 'requested diagnostic layer must be measured, aliased or explicitly unsupported exactly once');
  }
  check(names.every((name) => requested.includes(name) || aliases.some((entry) => entry.target === name)),
    'unrequested diagnostic layer was measured');
  check(isDeepStrictEqual(names, LAYERS.filter((name) => names.includes(name))), 'diagnostic layers must use canonical initial order');
}

/** Injected lifecycle tests exercise scheduling without executing or timing native kernels. */
export async function measureLayoutCase(spec, fixture, options, lifecycle, setSink,
  { calibrate = calibrateComparisonIterations } = {}) {
  const layers = selectedLayoutLayers(fixture, options.layers);
  const common = { case: spec, metadata: fixture.metadata,
    unsupported: fixture.unsupported.filter((entry) => options.layers.includes(entry.name)),
    aliases: fixture.aliases.filter((entry) => options.layers.includes(entry.name)) };
  validateLayerPartition(spec, layers.map((layer) => layer.name), common.aliases, common.unsupported, options.layers);
  if (!layers.length) return { ...common, status: 'unsupported', samples: [], summaries: [] };
  const validate = () => {
    for (const layer of layers) layer.validatePair(layer.run(), layer.run());
    fixture.validateInputs();
  };
  lifecycle.snapshot(); validate(); await lifecycle.drain();
  const cap = layoutIterationCap(spec.outputPayloadBytes, options.budgetMiB * MIB);
  const run = (layer, count) => { for (let index = 0; index < count; index += 1) setSink(layer.run()); };
  const reference = layers.find((layer) => layer.name === 'raw') ?? layers.at(-1);
  const iterations = options.iterations ?? await calibrate((count) => run(reference, count), options.targetMs, cap, lifecycle);
  check(Number.isSafeInteger(iterations) && iterations > 0 && iterations <= cap, 'calibration returned invalid iteration count');
  for (const layer of layers) await lifecycle.warmup(() => run(layer, 1));
  const schedule = buildWilliamsSchedule(layers);
  const samples = [];
  const before = lifecycle.snapshot();
  for (let round = 0; round < options.rounds; round += 1) {
    for (const [position, layer] of schedule[round % schedule.length].entries()) {
      const elapsedMs = await lifecycle.measure(() => run(layer, iterations));
      check(Number.isFinite(elapsedMs) && elapsedMs > 0, 'layout timing must be positive and finite');
      samples.push({ round, position, layer: layer.name, iterations, elapsedMs, hz: iterations * 1000 / elapsedMs,
        targetReached: options.iterations ? null : elapsedMs >= options.targetMs });
    }
  }
  await lifecycle.drain(); validate(); await lifecycle.drain();
  return { ...common, status: 'measured', correctnessPassed: true, iterations, iterationCap: cap,
    outputPayloadBytesPerSample: iterations * spec.outputPayloadBytes, calibrationLayer: options.iterations ? null : reference.name,
    memorySnapshots: { before, after: lifecycle.snapshot() }, samples,
    summaries: layers.map((layer) => ({ layer: layer.name,
      ...summarizeComparisonRounds(samples.filter((sample) => sample.layer === layer.name).map((sample) => sample.hz)) })) };
}

export function validateLayoutDiagnosticReport(report) {
  check(report?.schemaVersion === 1 && report.suite === SUITE && report.claimEligibility?.eligible === false, 'invalid diagnostic report identity');
  check(report.fixtureId === LAYOUT_FIXTURE_ID && report.policy?.measurementContract === 'native-layout-latest-result-v1', 'invalid diagnostic fixture/policy');
  const options = report.policy;
  check(Number.isSafeInteger(options.rounds) && options.rounds >= 6 && options.rounds <= 60 && options.rounds % 6 === 0,
    'invalid diagnostic round policy');
  check(Array.isArray(options.caseIds) && new Set(options.caseIds).size === options.caseIds.length
    && Array.isArray(options.requestedLayers) && options.requestedLayers.length > 0
    && new Set(options.requestedLayers).size === options.requestedLayers.length
    && options.requestedLayers.every((name) => LAYERS.includes(name)), 'invalid diagnostic selection policy');
  check(Number.isSafeInteger(options.outputPayloadBudgetBytes) && options.outputPayloadBudgetBytes >= MIB
    && options.outputPayloadBudgetBytes <= 64 * MIB && options.maximumCallsPerSample === 256, 'invalid diagnostic payload policy');
  check(options.fixedIterations === null ? Number.isSafeInteger(options.targetMs) && options.targetMs >= 1 && options.targetMs <= 1000
    : options.targetMs === null && Number.isSafeInteger(options.fixedIterations) && options.fixedIterations >= 1 && options.fixedIterations <= 256,
  'invalid exclusive diagnostic fixed/target policy');
  check(Array.isArray(report.results) && report.results.length === options.caseIds.length, 'incomplete diagnostic case inventory');
  let measured = 0;
  for (const [index, result] of report.results.entries()) {
    check(result.case.id === options.caseIds[index]
      && isDeepStrictEqual(LAYOUT_CASES.find((entry) => entry.id === result.case.id), result.case), 'diagnostic case order/contract mismatch');
    const names = result.summaries.map((entry) => entry.layer);
    validateLayerPartition(result.case, names, result.aliases, result.unsupported, options.requestedLayers);
    check(result.metadata?.outputPayloadBytes === result.case.outputPayloadBytes, 'diagnostic fixture payload metadata mismatch');
    if (result.status === 'unsupported') {
      check(result.samples.length === 0 && result.summaries.length === 0 && result.unsupported.length > 0, 'unsupported diagnostic case contains timing'); continue;
    }
    measured += 1;
    check(result.status === 'measured' && result.correctnessPassed === true && result.summaries.length > 0, 'diagnostic correctness is incomplete');
    check(result.iterations <= 256 && (options.fixedIterations === null || result.iterations === options.fixedIterations), 'diagnostic iteration policy mismatch');
    check(result.iterationCap === layoutIterationCap(result.case.outputPayloadBytes, options.outputPayloadBudgetBytes)
      && result.iterations <= result.iterationCap, 'diagnostic iteration cap mismatch');
    const reference = names.includes('raw') ? 'raw' : names.at(-1);
    check(result.calibrationLayer === (options.fixedIterations === null ? reference : null), 'diagnostic calibration layer mismatch');
    check(result.samples.length === names.length * options.rounds, 'incomplete raw diagnostic rounds');
    const schedule = buildWilliamsSchedule(names);
    for (const [sampleIndex, sample] of result.samples.entries()) {
      const round = Math.floor(sampleIndex / names.length), position = sampleIndex % names.length;
      check(sample.round === round && sample.position === position && sample.layer === schedule[round % schedule.length][position], 'diagnostic layer schedule mismatch');
      check(sample.iterations === result.iterations && Number.isSafeInteger(sample.iterations) && sample.iterations > 0
        && Number.isFinite(sample.elapsedMs) && sample.elapsedMs > 0 && Number.isFinite(sample.hz)
        && sample.hz === sample.iterations * 1000 / sample.elapsedMs, 'invalid raw diagnostic timing');
      check(sample.targetReached === (options.fixedIterations === null ? sample.elapsedMs >= options.targetMs : null), 'diagnostic target completion mismatch');
    }
    for (const summary of result.summaries) {
      const actual = summarizeComparisonRounds(result.samples.filter((sample) => sample.layer === summary.layer).map((sample) => sample.hz));
      check(isDeepStrictEqual(summary, { layer: summary.layer, ...actual }), 'diagnostic summary does not match raw rounds');
    }
    check(result.outputPayloadBytesPerSample === result.iterations * result.case.outputPayloadBytes
      && result.outputPayloadBytesPerSample <= options.outputPayloadBudgetBytes, 'diagnostic output payload budget mismatch');
  }
  check(measured > 0, 'selected layers support none of the requested cases');
  return report;
}

export async function main(args = process.argv.slice(2), { openRuntime = openLocalDiagnosticRuntime,
  createOutput = createLocalDiagnosticOutput, createFixture = createLayoutCaseLayers,
  createLifecycle = createComparisonLifecycle, captureEnvironment = captureBenchmarkEnvironment, gc = globalThis.gc } = {}) {
  const options = parseLayoutDiagnosticArgs(args);
  if (options.help) { console.log(HELP); return; }
  if (options.list) { console.log(JSON.stringify(options.selectedCases, null, 2)); return options.selectedCases; }
  check(typeof gc === 'function', 'exposed GC required; use node --expose-gc');
  const output = options.output ?? join(ROOT, 'benchmarks', 'reports', 'local', `layout-${Date.now()}-${randomUUID()}.json`);
  const attempt = createOutput(output, SUITE);
  let sink = null;
  try {
    const runtime = await openRuntime({ packageRoot: options.packageRoot,
      runnerPaths: ['layout-diagnostics.mjs', 'layout-cases.mjs', 'comparison-lifecycle.mjs', 'comparison-schema.mjs', 'environment.mjs']
        .map((name) => join(ROOT, 'benchmarks', name)) });
    const source = await runtime.captureSource();
    const policy = { measurementContract: 'native-layout-latest-result-v1', allocationContract: 'independent allocating result',
      retention: 'latest-result-per-sample; native finalizers deferred', fixtureId: LAYOUT_FIXTURE_ID,
      caseIds: options.selectedCases.map((spec) => spec.id), requestedLayers: options.layers, rounds: options.rounds,
      targetMs: options.iterations ? null : options.targetMs, fixedIterations: options.iterations ?? null,
      outputPayloadBudgetBytes: options.budgetMiB * MIB, maximumCallsPerSample: 256,
      threadPolicy: 'fixed:1', gcPolicy: COMPARISON_NODE_GC_POLICY, rssObservationPolicy: COMPARISON_RSS_OBSERVATION_POLICY,
      maximumRssGrowthBytes: COMPARISON_MAX_RSS_GROWTH_BYTES,
      caseOrdering: 'selected case order; balanced API layers within each case, not cross-case order' };
    const environment = await captureEnvironment({ tier: 'native', suite: SUITE, policy });
    const lifecycle = createLifecycle({ clearSink: () => { sink = null; }, gc });
    const results = [];
    for (const spec of options.selectedCases) {
      let fixture;
      try {
        await lifecycle.drain();
        fixture = createFixture(spec, { ...runtime, requestedLayers: options.layers });
        results.push(await measureLayoutCase(spec, fixture, options, lifecycle, (output) => { sink = output; }));
      } finally { fixture = null; sink = null; await lifecycle.drain(); }
    }
    await runtime.verifySource(source);
    const report = validateLayoutDiagnosticReport({ schemaVersion: 1, suite: SUITE, fixtureId: LAYOUT_FIXTURE_ID,
      generatedAt: new Date().toISOString(), claimEligibility: { eligible: false, reasons: ['layout-layer-diagnostic', 'not-protected-evidence'] },
      policy, environment, source, results, memory: lifecycle.snapshot(),
      limitations: ['Payload caps exclude inputs, pools, allocator overhead and delayed finalizers; RSS checkpoints are not peaks.',
        'Setup, full-value validation, source hashing, GC and event-loop drains are outside timed regions.',
        'Core immediate-drop timings and JavaScript latest-result timings have different lifetime contracts.',
        'No automatic conversion of unsupported layouts or promotion into canonical competitor/protected evidence.'] });
    attempt.publish(report);
    console.table(results.flatMap((result) => result.summaries.map((row) => ({ case: result.case.id, layer: row.layer,
      'ns/op': Math.round(row.medianNs), 'MAD %': row.madPercent.toFixed(2) }))));
    console.log(`Diagnostic saved: ${output}`);
    return report;
  } catch (error) {
    try { attempt.fail(error); } catch (cleanupError) { error.cleanupError = cleanupError; }
    throw error;
  } finally { sink = null; }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 2; });
}
