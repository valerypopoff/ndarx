#!/usr/bin/env node
/** Counterbalanced, repeated native-versus-Wasm diagnostic report. */

import { existsSync, lstatSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { WASM_BENCHMARK_CASES, wasmSelection } from './wasm-report-worker.mjs';
import { createWasmFlavorPackage } from './wasm-flavor-package.mjs';
import { verifyWasmWorkerArtifacts } from './wasm-provenance.mjs';
import { WASM_REPORT_SCHEMA, validateWasmEvidenceReport, validateWasmWorkerEvidence } from './wasm-schema.mjs';
import { runBoundedCommand } from '../scripts/run-bounded-command.mjs';
import { assertDirectoryChain } from '../scripts/bounded-evidence-file.mjs';

import {
  beginComparisonOutputAttempt,
  commitComparisonOutput,
  failComparisonOutputAttempt,
  recoverInterruptedComparisonOutput,
} from './comparison-output.mjs';
import {
  BENCHMARK_THREAD_ENV_KEYS,
  captureBenchmarkEnvironment,
} from './environment.mjs';
import {
  assessArtifactClaimProvenance,
  isFullGitSha,
  readRetainedReleaseProvenance,
  resolveNdarxPackageRoot,
} from '../scripts/artifact-provenance.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const WORKER = join(HERE, 'wasm-report-worker.mjs');
const DEFAULT_OUT = join(HERE, 'reports', 'wasm-slowdown.md');
const DEFAULT_JSON = join(HERE, 'reports', 'wasm-slowdown.json');
const outputPathKey = (path) => {
  const absolute = resolve(ROOT, path);
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute;
};

function usage() {
  return `Usage: node benchmarks/wasm-report.mjs [options]

Options:
  --samples <n>            Counterbalanced native/Wasm pairs; even (default: 4)
  --threads <n|inherited>  Pin Rayon/BLAS thread variables (default: 1)
  --list-cases             List workload IDs without loading either backend
  --case <id>              Select one workload; repeat for several (diagnostic)
  --target-ms <n>          Override each timing window, 1–10000 ms (diagnostic)
  --wasm-flavor <name>     Isolate scalar, simd, or relaxed-simd (diagnostic; default: auto)
  --out <path>             Markdown report path
  --json <path>            JSON report path
  --json-only              Publish fresh JSON only; requires --json and forbids --out
  --package-root <path>    Load bindings only from this installed package root
  --release-provenance <path>  Validated retained-archive record below --package-root
  --help                   Show this message
`;
}

function valueAfter(args, index, flag) {
  const value = args[index + 1];
  if (!value || value.trim().length === 0 || value.includes('\0') || value.startsWith('--')) {
    throw new Error(`missing or invalid value after ${flag}`);
  }
  return value;
}

export function parseArgs(args) {
  const explicitOutputs = new Set();
  const seen = new Set();
  const options = {
    samples: 4,
    threads: '1',
    outPath: DEFAULT_OUT,
    jsonPath: DEFAULT_JSON,
    jsonOnly: false,
    packageRoot: null,
    releaseProvenance: null,
    caseIds: [],
    targetMs: null,
    wasmFlavor: null,
    listCases: false,
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const key = arg === '-h' ? '--help' : arg;
    if (key !== '--case' && seen.has(key)) throw new Error(`duplicate option ${arg}`);
    seen.add(key);
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--list-cases') options.listCases = true;
    else if (arg === '--json-only') options.jsonOnly = true;
    else if (arg === '--case') {
      options.caseIds.push(valueAfter(args, index, arg));
      index += 1;
    } else if (arg === '--target-ms') {
      options.targetMs = Number(valueAfter(args, index, arg));
      index += 1;
    } else if (arg === '--wasm-flavor') {
      options.wasmFlavor = valueAfter(args, index, arg);
      index += 1;
    } else if (arg === '--samples') {
      options.samples = Number(valueAfter(args, index, arg));
      index += 1;
    } else if (arg === '--threads') {
      options.threads = valueAfter(args, index, arg);
      index += 1;
    } else if (arg === '--out') {
      explicitOutputs.add('out');
      options.outPath = valueAfter(args, index, arg);
      index += 1;
    } else if (arg === '--json') {
      explicitOutputs.add('json');
      options.jsonPath = valueAfter(args, index, arg);
      index += 1;
    } else if (arg === '--package-root') {
      options.packageRoot = valueAfter(args, index, arg);
      index += 1;
    } else if (arg === '--release-provenance') {
      options.releaseProvenance = valueAfter(args, index, arg);
      index += 1;
    } else throw new Error(`unknown option ${arg}`);
  }
  if (!options.help && (!Number.isSafeInteger(options.samples) || options.samples < 2 || options.samples % 2 !== 0)) {
    throw new Error('--samples must be an even safe integer of at least 2');
  }
  if (!options.help && options.threads !== 'inherited'
      && (!/^[1-9]\d*$/.test(options.threads) || !Number.isSafeInteger(Number(options.threads)))) {
    throw new Error(`--threads must be a positive safe integer or inherited (received ${options.threads})`);
  }
  if (options.releaseProvenance && !options.packageRoot) {
    throw new Error('--release-provenance requires --package-root');
  }
  if (options.jsonOnly) {
    if (!explicitOutputs.has('json')) throw new Error('--json-only requires an explicit --json path');
    if (explicitOutputs.has('out')) throw new Error('--json-only forbids --out');
    if (outputPathKey(options.jsonPath) === outputPathKey(DEFAULT_OUT)) {
      throw new Error('--json-only must not target the default Markdown report');
    }
    options.outPath = null;
  }
  const selection = wasmSelection(options);
  if (selection.caseSet !== 'full' || selection.timingMode !== 'default' || options.wasmFlavor !== null) {
    // Keep the conventional full-profile files intact during local iterations.
    if (!options.jsonOnly && !explicitOutputs.has('out')) options.outPath = join(HERE, 'reports', 'wasm-slowdown.diagnostic.md');
    if (!explicitOutputs.has('json')) options.jsonPath = join(HERE, 'reports', 'wasm-slowdown.diagnostic.json');
    if ([DEFAULT_OUT, DEFAULT_JSON].some((path) => [options.outPath, options.jsonPath].filter(Boolean)
      .some((output) => outputPathKey(output) === outputPathKey(path)))) {
      throw new Error('diagnostic selection/timing/flavor must use paths separate from the default full reports');
    }
  }
  if (options.outPath && outputPathKey(options.outPath) === outputPathKey(options.jsonPath)) {
    throw new Error('--out and --json must be different paths');
  }
  return options;
}

function median(values) {
  const sorted = values.slice().sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function madPercent(values) {
  const middle = median(values);
  if (!Number.isFinite(middle) || middle === 0) return 0;
  return median(values.map((value) => Math.abs(value - middle))) / Math.abs(middle) * 100;
}

function commandOutput(command, args) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  return result.status === 0 ? String(result.stdout || '').trim() : 'unavailable';
}

function applyThreadPolicy(threads) {
  if (threads !== 'inherited') {
    for (const key of BENCHMARK_THREAD_ENV_KEYS) process.env[key] = threads;
  }
  const environment = Object.fromEntries(
    BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, process.env[key] ?? 'unset']),
  );
  return {
    mode: threads,
    policy: threads === 'inherited'
      ? `inherited:${BENCHMARK_THREAD_ENV_KEYS.map((key) => `${key}=${environment[key]}`).join(';')}`
      : `fixed:${threads}`,
    environment,
  };
}

export function wasmWorkerArgs(tier, packageRoot, packageRootExplicit, options) {
  const args = packageRootExplicit
    ? [WORKER, tier, '--package-root', packageRoot]
    : [WORKER, tier];
  for (const id of options.caseIds) args.push('--case', id);
  if (options.targetMs !== null) args.push('--target-ms', String(options.targetMs));
  if (options.wasmFlavor != null) args.push('--wasm-flavor', options.wasmFlavor);
  return args;
}

export async function runWasmTier(tier, sample, order, packageRoot, packageRootExplicit, options, {
  commandRunner = runBoundedCommand, verifyArtifacts = verifyWasmWorkerArtifacts,
} = {}) {
  const workerArgs = wasmWorkerArgs(tier, packageRoot, packageRootExplicit, options);
  const result = await commandRunner(process.execPath, workerArgs, {
    cwd: packageRoot,
    env: process.env,
    stdio: 'pipe',
    timeout: 120_000,
  }).catch((error) => {
    error.message = `failed ${tier} worker for sample ${sample} (${order}): ${error.message}; ${(error.stderr || error.stdout || '').trim()}`;
    throw error;
  });
  let parsed;
  try {
    parsed = JSON.parse(result.stdout.trim());
  } catch (error) {
    throw new Error(`failed to parse ${tier} worker JSON: ${String(error)}`);
  }
  if (parsed?.requestedTier !== tier || parsed?.loadedTier !== tier || parsed?.correctness?.status !== 'pass') {
    throw new Error(`${tier} worker did not load the requested validated tier`);
  }
  if (tier === 'wasm' && options.wasmFlavor !== null
      && parsed.runtime?.backend?.wasmFlavor !== options.wasmFlavor) {
    throw new Error('Wasm worker did not load the explicitly selected flavor');
  }
  const selection = wasmSelection(options);
  if (!isDeepStrictEqual(parsed.selection, selection)
      || !isDeepStrictEqual(Object.keys(parsed.results || {}), selection.selectedCaseIds)) {
    throw new Error(`${tier} worker did not execute the requested case selection and timing policy`);
  }
  const run = { ...parsed, execution: structuredClone(result.execution) };
  const errors = validateWasmWorkerEvidence(run, { selection, tier });
  if (errors.length) throw new Error(`invalid ${tier} worker evidence: ${errors.join('; ')}`);
  await verifyArtifacts(run, { packageRoot });
  return run;
}

function assertMatchingProvenance(nativeRun, wasmRun, packageMode) {
  const native = nativeRun.artifactProvenance;
  const wasm = wasmRun.artifactProvenance;
  if (!native || !wasm) throw new Error('native/Wasm workers did not record artifact provenance');
  if (native.packageRoot !== wasm.packageRoot
      || native.packageIdentity?.name !== wasm.packageIdentity?.name
      || native.packageIdentity?.version !== wasm.packageIdentity?.version) {
    throw new Error('native/Wasm workers did not load the same package root');
  }
  if (native.javascriptIdentityReason !== wasm.javascriptIdentityReason
      || native.javascriptBuildIdentity !== wasm.javascriptBuildIdentity) {
    throw new Error('native/Wasm workers disagree about the compiled JavaScript identity');
  }
  if (!isDeepStrictEqual(native.loadedJavaScriptArtifacts, wasm.loadedJavaScriptArtifacts)
      || !isDeepStrictEqual(native.loadedJavaScriptClosure, wasm.loadedJavaScriptClosure)) {
    throw new Error('native/Wasm workers disagree about the loaded JavaScript artifact bytes');
  }
  if (!Array.isArray(native.loadedWasmArtifacts) || native.loadedWasmArtifacts.length !== 0) {
    throw new Error('native worker unexpectedly recorded Wasm artifacts');
  }
  if (!Array.isArray(wasm.loadedWasmArtifacts) || wasm.loadedWasmArtifacts.length !== 2) {
    throw new Error('Wasm worker did not record its selected module and binary');
  }
  const identities = [native.bindingBuildIdentity, wasm.bindingBuildIdentity];
  if (identities.some((identity) => identity !== null && !isFullGitSha(identity))) {
    throw new Error('native/Wasm worker reported an invalid binding build identity');
  }
  if (new Set(identities).size > 1) {
    throw new Error('native and Wasm bindings have different build identities');
  }
  const bindingIdentityMatches = isFullGitSha(identities[0])
    && identities[0] === identities[1];
  return Object.freeze({
    packageMode,
    packageRoot: native.packageRoot,
    packageIdentity: native.packageIdentity,
    javascriptBuildIdentity: native.javascriptBuildIdentity,
    javascriptIdentityReason: native.javascriptIdentityReason,
    nativeBuildIdentity: native.bindingBuildIdentity,
    wasmBuildIdentity: wasm.bindingBuildIdentity,
    bindingIdentityMatches,
    nativeArtifact: native.nativeArtifact,
    loadedJavaScriptArtifacts: native.loadedJavaScriptArtifacts,
    loadedJavaScriptClosure: native.loadedJavaScriptClosure,
    wasmArtifacts: wasm.loadedWasmArtifacts,
  });
}

function assertMatchingCases(nativeRun, wasmRun) {
  const nativeNames = Object.keys(nativeRun.results || {}).sort();
  const wasmNames = Object.keys(wasmRun.results || {}).sort();
  if (JSON.stringify(nativeNames) !== JSON.stringify(wasmNames)) {
    throw new Error(`native/Wasm result keys differ: native=${nativeNames.join(',')} wasm=${wasmNames.join(',')}`);
  }
  return nativeNames;
}

export function summarizeWasmSamples(samples) {
  const names = assertMatchingCases(samples[0].native, samples[0].wasm);
  return names.map((name) => {
    const nativeOps = samples.map((sample) => sample.native.results[name].opsPerSec);
    const nativeMeans = samples.map((sample) => sample.native.results[name].meanMs);
    const wasmOps = samples.map((sample) => sample.wasm.results[name].opsPerSec);
    const wasmMeans = samples.map((sample) => sample.wasm.results[name].meanMs);
    const slowdowns = samples.map((sample) => sample.wasm.results[name].meanMs / sample.native.results[name].meanMs);
    return {
      name,
      size: samples[0].native.results[name].size,
      native: { opsPerSec: median(nativeOps), meanMs: median(nativeMeans), madPercent: madPercent(nativeOps) },
      wasm: { opsPerSec: median(wasmOps), meanMs: median(wasmMeans), madPercent: madPercent(wasmOps) },
      wasmSlowdown: median(slowdowns),
      wasmSlowdownMadPercent: madPercent(slowdowns),
    };
  });
}

function markdown(report) {
  return [
    '# Wasm Slowdown Report',
    '',
    `Generated: ${report.generatedAt}`,
    `Host: ${report.environment.cpuModel}; ${report.environment.logicalCpuCount} logical CPUs; ${(report.environment.totalMemoryBytes / 1024 ** 3).toFixed(1)} GiB RAM`,
    `Node: ${report.environment.node}; thread policy: ${report.policy.threadPolicy}; paired samples: ${report.policy.samples}`,
    `Selection: ${report.selection.caseSet}; timing: ${report.selection.timingMode}; cases: ${report.selection.selectedCaseIds.join(', ')}`,
    `Wasm flavor: ${report.selection.wasmFlavor ?? 'auto'} (loaded: ${report.runtime.wasm?.backend?.wasmFlavor ?? 'unknown'})`,
    `Source: ${report.source.gitRevision}${report.source.worktreeDirty ? ' (dirty)' : ''}`,
    '',
    '| Operation | Size | Native ops/s (MAD) | Wasm ops/s (MAD) | Wasm/native slowdown (MAD) |',
    '|---|---:|---:|---:|---:|',
    ...report.rows.map((row) => (
      `| ${row.name} | ${row.size} | ${row.native.opsPerSec.toFixed(2)} (${row.native.madPercent.toFixed(2)}%) | `
      + `${row.wasm.opsPerSec.toFixed(2)} (${row.wasm.madPercent.toFixed(2)}%) | `
      + `${row.wasmSlowdown.toFixed(2)}x (${row.wasmSlowdownMadPercent.toFixed(2)}%) |`
    )),
    '',
    'Notes:',
    '- Each row is the median of counterbalanced native/Wasm worker pairs; odd pairs run native first and even pairs run Wasm first.',
    '- Workers validate shapes and representative values before timing, retain the final timed result, and exit after one tier observation.',
    '- This is diagnostic tier evidence, not a cross-library or release-performance claim.',
    '',
  ].join('\n');
}

export function commitWasmReport(report, markdownAttempt, jsonAttempt, isolation) {
  const markdownText = markdownAttempt ? markdown(report) : null;
  const jsonText = `${JSON.stringify(report, null, 2)}\n`;
  // A failed cleanup must not leave reports that look successfully finalized.
  // Fingerprints are already captured, and all workers have stopped.
  isolation?.dispose();
  // Keep every requested attempt unfinished until publication is complete. If
  // paired publication fails, the caller can archive the first file and mark
  // both attempts failed. JSON-only mode never formats or opens Markdown.
  if (markdownAttempt) commitComparisonOutput({ ...markdownAttempt }, markdownText);
  commitComparisonOutput({ ...jsonAttempt }, jsonText);
  if (markdownAttempt) markdownAttempt.finished = true;
  jsonAttempt.finished = true;
}

function assertFreshJsonOutput(jsonPath) {
  assertDirectoryChain(dirname(jsonPath), { create: true });
  for (const path of [jsonPath, `${jsonPath}.in-progress.json`]) {
    try { lstatSync(path); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    throw new Error('--json-only output or attempt marker already exists; choose a fresh --json path');
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }
  if (options.listCases) {
    process.stdout.write(`${JSON.stringify(WASM_BENCHMARK_CASES, null, 2)}\n`);
    return;
  }
  const outPath = options.outPath ? resolve(ROOT, options.outPath) : null;
  const jsonPath = resolve(ROOT, options.jsonPath);
  if (options.jsonOnly) assertFreshJsonOutput(jsonPath);
  const selection = wasmSelection(options);
  if (!existsSync(WORKER)) throw new Error(`missing worker script: ${WORKER}`);
  const packageSource = resolveNdarxPackageRoot(options.packageRoot ?? ROOT, {
    requireWasm: true,
  });
  const packageRoot = packageSource.root;
  const packageRootExplicit = Boolean(options.packageRoot);
  if (options.packageRoot && resolve(packageRoot) === resolve(ROOT)) {
    throw new Error('--package-root must name an installed package, not this benchmark checkout');
  }
  const releaseProvenance = readRetainedReleaseProvenance(packageRoot, options.releaseProvenance, {
    packageMetadata: packageSource.packageMetadata,
  });
  const packageMode = releaseProvenance ? 'retained-package'
    : packageRootExplicit ? 'package-root' : 'checkout';
  const thread = applyThreadPolicy(options.threads);
  if (outPath) recoverInterruptedComparisonOutput(outPath);
  if (options.jsonOnly) assertFreshJsonOutput(jsonPath);
  else recoverInterruptedComparisonOutput(jsonPath);
  const markdownAttempt = beginComparisonOutputAttempt(outPath, { suite: 'ndarx-native-wasm-slowdown' });
  const jsonAttempt = beginComparisonOutputAttempt(jsonPath, { suite: 'ndarx-native-wasm-slowdown' });
  let isolation;
  let cleanupComplete = true;
  try {
    isolation = options.wasmFlavor === null ? null : await createWasmFlavorPackage(packageRoot, options.wasmFlavor);
    const workerPackageRoot = isolation?.packageRoot ?? packageRoot;
    const samples = [];
    let observedProvenance;
    for (let index = 0; index < options.samples; index += 1) {
      const order = index % 2 === 0 ? ['native', 'wasm'] : ['wasm', 'native'];
      const pair = { sample: index + 1, order: order.join('->') };
      for (const tier of order) {
        pair[tier] = await runWasmTier(
          tier,
          index + 1,
          pair.order,
          workerPackageRoot,
          packageRootExplicit || Boolean(isolation),
          options,
        );
      }
      assertMatchingCases(pair.native, pair.wasm);
      const pairedProvenance = assertMatchingProvenance(pair.native, pair.wasm, packageMode);
      if (observedProvenance && !isDeepStrictEqual(pairedProvenance, observedProvenance)) {
        throw new Error('native/Wasm artifact provenance changed between worker pairs');
      }
      observedProvenance = pairedProvenance;
      isolation?.assertSelectedArtifacts(pair.wasm.artifactProvenance.loadedWasmArtifacts);
      samples.push(pair);
    }
    await isolation?.assertUnchanged();
    const rows = summarizeWasmSamples(samples);
    const checkoutRevision = options.packageRoot
      ? null
      : commandOutput('git', ['rev-parse', 'HEAD']);
    const source = {
      gitRevision: isFullGitSha(samples[0].native.artifactProvenance.javascriptBuildIdentity)
        ? samples[0].native.artifactProvenance.javascriptBuildIdentity
        : (isFullGitSha(checkoutRevision)
          ? checkoutRevision
          : null),
      worktreeDirty: options.packageRoot ? false : (() => {
        const status = commandOutput('git', ['status', '--porcelain=v1', '--untracked-files=all']);
        return status !== 'unavailable' && status !== '';
      })(),
    };
    const runtime = {
      native: samples[0].native.runtime,
      wasm: samples[0].wasm.runtime,
    };
    const rawArtifactProvenance = assertMatchingProvenance(samples[0].native, samples[0].wasm, packageMode);
    const javascriptIdentity = {
      established: rawArtifactProvenance.javascriptIdentityReason === null
        && isFullGitSha(rawArtifactProvenance.javascriptBuildIdentity),
      reason: rawArtifactProvenance.javascriptIdentityReason,
      closureKind: 'stable',
      sidecar: { sourceRevision: rawArtifactProvenance.javascriptBuildIdentity },
    };
    const bindingMatchesJavaScript = isFullGitSha(rawArtifactProvenance.javascriptBuildIdentity)
      && rawArtifactProvenance.nativeBuildIdentity === rawArtifactProvenance.javascriptBuildIdentity
      && rawArtifactProvenance.wasmBuildIdentity === rawArtifactProvenance.javascriptBuildIdentity;
    const provenanceAssessment = assessArtifactClaimProvenance({
      packageMode,
      sourceRevision: source.gitRevision,
      worktreeDirty: source.worktreeDirty,
      releaseProvenance,
      nativeBuildIdentity: rawArtifactProvenance.nativeBuildIdentity,
      wasmBuildIdentity: rawArtifactProvenance.wasmBuildIdentity,
      javascriptIdentity,
      bindingMatchesJavaScript,
    });
    const artifactProvenance = {
      ...rawArtifactProvenance,
      releaseProvenance,
      ...(isolation ? { flavorIsolation: isolation.metadata } : {}),
      sourceArtifactMatch: provenanceAssessment.sourceArtifactMatch,
      sourceArtifactMatchComponents: provenanceAssessment.sourceArtifactMatchComponents,
    };
    const report = {
      schemaVersion: WASM_REPORT_SCHEMA,
      suite: 'ndarx-native-wasm-slowdown',
      generatedAt: new Date().toISOString(),
      source,
      artifactProvenance,
      selection,
      claimEligibility: {
        eligible: provenanceAssessment.claimEligibility.eligible
          && selection.caseSet === 'full' && selection.timingMode === 'default' && options.wasmFlavor === null,
        reasons: [
          ...provenanceAssessment.claimEligibility.reasons,
          ...(selection.caseSet !== 'full' ? ['subset-case-selection'] : []),
          ...(selection.timingMode !== 'default' ? ['custom-timing-policy'] : []),
          ...(options.wasmFlavor !== null ? ['explicit-wasm-flavor-selection'] : []),
        ],
      },
      environment: await captureBenchmarkEnvironment({
        tier: 'native-versus-wasm diagnostic',
        suite: 'ndarx-native-wasm-slowdown',
        policy: {
          samples: options.samples,
          sampleOrder: 'alternating native->wasm and wasm->native worker pairs',
          threadMode: thread.mode,
          threadPolicy: thread.policy,
          threadEnvironment: thread.environment,
          statistic: 'median with median absolute deviation percentage',
        },
      }),
      policy: {
        samples: options.samples,
        threadMode: thread.mode,
        threadPolicy: thread.policy,
        threadEnvironment: thread.environment,
      },
      runtime,
      artifacts: [
        artifactProvenance.nativeArtifact,
        artifactProvenance.loadedJavaScriptArtifacts.find((entry) => entry.relativePath === 'index.js'),
        ...artifactProvenance.wasmArtifacts,
      ].map((artifact) => ({ ...artifact, status: 'present' })),
      samples,
      rows,
    };
    const errors = validateWasmEvidenceReport(report);
    if (errors.length) throw new Error(`invalid native/Wasm report: ${errors.join('; ')}`);
    commitWasmReport(report, markdownAttempt, jsonAttempt, isolation);
    if (outPath) process.stdout.write(`Wasm slowdown report written to ${relative(ROOT, outPath)}\n`);
    process.stdout.write(`Raw JSON written to ${relative(ROOT, jsonPath)}\n`);
  } catch (error) {
    cleanupComplete = error?.cleanupComplete !== false;
    if (!cleanupComplete && isolation) error.message += `; isolated Wasm package preserved at ${isolation.packageRoot}`;
    const details = { error: error instanceof Error ? error.message : String(error) };
    failComparisonOutputAttempt(markdownAttempt, details);
    failComparisonOutputAttempt(jsonAttempt, details);
    throw error;
  } finally {
    if (cleanupComplete) isolation?.dispose();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((error) => {
  console.error(`Wasm benchmark report failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
