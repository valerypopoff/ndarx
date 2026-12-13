#!/usr/bin/env node
/**
 * One-shot, operation-aligned ndarx comparison report.
 *
 * This is the canonical stable-vs-experimental-vs-NumPy/JS evidence runner.
 * It deliberately does not compute one overall performance percentage.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import { BENCHMARK_THREAD_ENV_KEYS as THREAD_ENV_KEYS, captureBenchmarkEnvironment } from './environment.mjs';
import { discoverPythonCommand } from './python-discovery.mjs';
import {
  COMPARISON_MAX_RSS_GROWTH_BYTES,
  COMPARISON_NODE_GC_POLICY,
  COMPARISON_CASE_RSS_POLICY,
  COMPARISON_DEFAULT_BUDGET_MIB,
  comparisonLifecycleId,
  comparisonMemory,
  iterationCapFor,
  outputBytesPerCall,
  calibrateComparisonIterations,
  createComparisonLifecycle,
} from './comparison-lifecycle.mjs';
import {
  assessArtifactClaimProvenance,
  assertPathBelow,
  readCheckoutGitState,
  readRetainedReleaseProvenance,
  reportSourceRevision,
  resolveNdarxPackageRoot,
  verifyJavaScriptBuildIdentity,
} from '../scripts/artifact-provenance.mjs';
import {
  COMPARISON_IMPLEMENTATION_ORDER,
  COMPARISON_MANIFEST_SCHEMA,
  COMPARISON_REPORT_SCHEMA,
  JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM,
  buildWilliamsSchedule,
  buildPairwiseComparisons,
  comparisonCaseSet,
  expectedOutputLength,
  expectedOutputShape,
  javascriptClosureDigest,
  requiredWilliamsRounds,
  summarizeComparisonRounds,
  validateComparisonManifest,
  validateComparisonEvidenceReport,
} from './comparison-schema.mjs';
import {
  beginComparisonOutputAttempt,
  commitComparisonOutput,
  failComparisonOutputAttempt,
  recoverInterruptedComparisonOutput,
} from './comparison-output.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const DEFAULT_MANIFEST = join(HERE, 'comparison-cases.json');
const canonicalPathKey = (path) => {
  const resolvedPath = resolve(path);
  return process.platform === 'win32' ? resolvedPath.toLowerCase() : resolvedPath;
};
const RESERVED_OUTPUTS = new Map([
  [canonicalPathKey(join(HERE, 'reports', 'current-comparison.json')), {
    runMode: 'full', targetMs: 150, rounds: 12, warmup: 3,
  }],
  [canonicalPathKey(join(HERE, 'reports', 'current-comparison.quick.json')), {
    runMode: 'quick-smoke', targetMs: 15, rounds: 12, warmup: 1,
  }],
]);
let sink;

function usage() {
  return `Usage: node --expose-gc benchmarks/comparison-report.mjs [options]

Options:
  --target-ms <n>       Target time per implementation per round (default: 150)
  --rounds <n>          Timed rounds (default: 12; must cover complete Node-peer Williams cycles)
  --warmup <n>          Warmup calls per implementation (default: 3)
  --threads <n|inherited> Pin ndarx/NumPy thread libraries, or preserve the environment (default: 1)
  --allocation-budget-mib <n>  Max allocated output bytes per timed round (default: 128)
  --python-bin <path>   Python executable (default: auto-select pinned NumPy + tuned BLAS)
  --python-arg <value>  Argument before the script; repeatable (for example -3.12)
  --case <id>           Run one case; repeat to select several
  --manifest <path>     Comparison manifest override
  --package-root <path> Load ndarx only from this installed package root
  --release-provenance <path>  Validated retained-archive record below --package-root
  --output <path>       Write the full JSON report
  --json                Print full JSON instead of the compact table
  --skip-python         Run only ndarx and matched JavaScript baselines
  --quick               15 ms, 12 rounds, 1 warmup (smoke verification)
  --preflight           Validate Python, NumPy, threadpoolctl, BLAS, and threads; do not time
  --print-python-command  Print the reusable selected/install-target Python command as JSON
  --help                Show this message
`;
}

function parsePositiveNumber(raw, flag, integer = false) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || (integer && !Number.isInteger(value))) {
    throw new Error(`${flag} expects a positive ${integer ? 'integer' : 'number'}`);
  }
  return value;
}

function parseArgs(argv) {
  const options = {
    targetMs: 150,
    rounds: 12,
    warmup: 3,
    threads: '1',
    allocationBudgetMiB: COMPARISON_DEFAULT_BUDGET_MIB,
    pythonBin: 'python',
    pythonArgs: [],
    pythonExplicit: false,
    manifest: DEFAULT_MANIFEST,
    packageRoot: null,
    releaseProvenance: null,
    output: null,
    json: false,
    skipPython: false,
    quick: false,
    preflight: false,
    printPythonCommand: false,
    caseIds: [],
  };
  let targetExplicit = false;
  let roundsExplicit = false;
  let warmupExplicit = false;

  const takeValue = (index, flag) => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} requires a value`);
    return value;
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help') {
      process.stdout.write(usage());
      process.exit(0);
    } else if (arg === '--json') options.json = true;
    else if (arg === '--skip-python') options.skipPython = true;
    else if (arg === '--quick') options.quick = true;
    else if (arg === '--preflight') options.preflight = true;
    else if (arg === '--print-python-command') options.printPythonCommand = true;
    else if (arg === '--target-ms') {
      options.targetMs = parsePositiveNumber(takeValue(index, arg), arg);
      targetExplicit = true;
      index += 1;
    } else if (arg === '--rounds') {
      options.rounds = parsePositiveNumber(takeValue(index, arg), arg, true);
      roundsExplicit = true;
      index += 1;
    } else if (arg === '--warmup') {
      const value = Number(takeValue(index, arg));
      if (!Number.isInteger(value) || value < 0) throw new Error(`${arg} expects a non-negative integer`);
      options.warmup = value;
      warmupExplicit = true;
      index += 1;
    } else if (arg === '--threads') {
      options.threads = takeValue(index, arg);
      if (options.threads !== 'inherited') {
        parsePositiveNumber(options.threads, arg, true);
      }
      index += 1;
    } else if (arg === '--allocation-budget-mib') {
      options.allocationBudgetMiB = parsePositiveNumber(takeValue(index, arg), arg);
      index += 1;
    } else if (arg === '--python-bin') {
      options.pythonBin = takeValue(index, arg);
      options.pythonExplicit = true;
      index += 1;
    } else if (arg === '--python-arg') {
      options.pythonArgs.push(takeValue(index, arg));
      options.pythonExplicit = true;
      index += 1;
    } else if (arg === '--manifest') {
      options.manifest = takeValue(index, arg);
      index += 1;
    } else if (arg === '--package-root') {
      options.packageRoot = takeValue(index, arg);
      index += 1;
    } else if (arg === '--release-provenance') {
      options.releaseProvenance = takeValue(index, arg);
      index += 1;
    } else if (arg === '--output') {
      options.output = takeValue(index, arg);
      index += 1;
    } else if (arg === '--case') {
      options.caseIds.push(takeValue(index, arg));
      index += 1;
    } else {
      throw new Error(`unknown option ${arg}`);
    }
  }

  if (options.quick) {
    if (!targetExplicit) options.targetMs = 15;
    if (!roundsExplicit) options.rounds = 12;
    if (!warmupExplicit) options.warmup = 1;
  }
  if ((options.preflight || options.printPythonCommand) && options.skipPython) {
    throw new Error('--preflight/--print-python-command cannot be combined with --skip-python');
  }
  if ((options.preflight || options.printPythonCommand) && options.output) {
    throw new Error('--preflight/--print-python-command do not write a benchmark report');
  }
  if (options.releaseProvenance && !options.packageRoot) {
    throw new Error('--release-provenance requires --package-root');
  }
  return options;
}

const options = parseArgs(process.argv.slice(2));
if (options.threads !== 'inherited') {
  for (const key of THREAD_ENV_KEYS) process.env[key] = options.threads;
}

const threadEnvironment = Object.fromEntries(
  THREAD_ENV_KEYS.map((key) => [key, process.env[key] ?? 'unset']),
);
const threadPolicy = options.threads === 'inherited'
  ? `inherited:${THREAD_ENV_KEYS.map((key) => `${key}=${threadEnvironment[key]}`).join(';')}`
  : `fixed:${options.threads}`;
if (options.output) recoverInterruptedComparisonOutput(options.output);
const outputAttempt = options.output
  ? beginComparisonOutputAttempt(options.output, {
      suite: 'ndarx-operation-aligned-comparison',
      requestedAt: new Date().toISOString(),
    })
  : null;
let terminalFailure;
// Create the attempt before manifest/policy validation so any rejected run
// cannot leave a stale successful output at its requested path.
process.on('uncaughtExceptionMonitor', (error) => {
  terminalFailure = { error: error instanceof Error ? error.message : String(error) };
});
process.on('exit', (code) => {
  if (code === 0 || !outputAttempt || outputAttempt.finished) return;
  try { failComparisonOutputAttempt(outputAttempt, terminalFailure); } catch { /* preserve original failure */ }
});

function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function loadManifest(path) {
  const resolvedPath = resolve(path);
  const rawManifest = readFileSync(resolvedPath);
  const manifest = JSON.parse(rawManifest.toString('utf8'));
  const errors = validateComparisonManifest(manifest);
  if (errors.length > 0) {
    throw new Error(`invalid comparison manifest:\n- ${errors.join('\n- ')}`);
  }
  const selected = new Set(options.caseIds);
  const known = new Set(manifest.cases.map((benchmarkCase) => benchmarkCase.id));
  const unknown = Array.from(selected).filter((id) => !known.has(id));
  if (unknown.length > 0) throw new Error(`unknown --case values: ${unknown.join(', ')}`);
  const selectedManifest = {
    ...manifest,
    cases: selected.size === 0
      ? manifest.cases
      : manifest.cases.filter((benchmarkCase) => selected.has(benchmarkCase.id)),
  };
  const manifestKind = canonicalPathKey(resolvedPath) === canonicalPathKey(DEFAULT_MANIFEST)
    ? 'canonical'
    : 'custom';
  const caseSet = comparisonCaseSet(selectedManifest.cases.length, manifest.cases.length);
  const reservedPolicy = options.output
    ? RESERVED_OUTPUTS.get(canonicalPathKey(options.output))
    : null;
  if (reservedPolicy) {
    const runMode = options.quick ? 'quick-smoke' : 'full';
    const violations = [];
    if (manifestKind !== 'canonical') violations.push('checked-in manifest required');
    if (caseSet !== 'full') violations.push('full case set required');
    if (options.skipPython) violations.push('NumPy required');
    if (options.threads !== '1') violations.push('fixed one-thread policy required');
    if (runMode !== reservedPolicy.runMode) violations.push(`${reservedPolicy.runMode} run mode required`);
    if (options.targetMs !== reservedPolicy.targetMs
        || options.rounds !== reservedPolicy.rounds
        || options.warmup !== reservedPolicy.warmup) {
      violations.push('canonical timing policy required');
    }
    if (options.allocationBudgetMiB !== COMPARISON_DEFAULT_BUDGET_MIB) {
      violations.push('canonical 128 MiB lifecycle budget required');
    }
    if (violations.length > 0) {
      throw new Error(
        `canonical current-comparison output policy violation: ${violations.join('; ')}; `
        + 'use a distinct --output path for investigative runs',
      );
    }
  }
  const implementationCounts = selectedManifest.cases.map((benchmarkCase) => (
    benchmarkCase.ndarxSurfaces.length + benchmarkCase.jsBaselines.length
  ));
  const requiredRounds = requiredWilliamsRounds(implementationCounts);
  if (options.rounds % requiredRounds !== 0) {
    throw new Error(
      `--rounds ${options.rounds} does not cover complete Node-peer Williams schedules for the selected cases; `
      + `use a multiple of ${requiredRounds}`,
    );
  }
  return {
    ...selectedManifest,
    provenance: {
      path: resolvedPath,
      sha256: createHash('sha256').update(rawManifest).digest('hex'),
      manifestKind,
      caseSet,
      manifestCaseCount: manifest.cases.length,
      requiredWilliamsRounds: requiredRounds,
    },
  };
}

const manifest = loadManifest(options.manifest);
const requirementsFile = manifest.schemaVersion === 2
  ? 'requirements-comparison-current.txt'
  : 'requirements-comparison.txt';
if (!options.preflight && !options.printPythonCommand && typeof globalThis.gc !== 'function') {
  throw new Error('comparison evidence requires node --expose-gc for its declared lifecycle policy');
}
const allocationIterationBudgetBytes = Math.floor(options.allocationBudgetMiB * 1024 * 1024);
const lifecyclePolicy = comparisonLifecycleId(allocationIterationBudgetBytes);
const timingPolicy = Object.freeze({
  targetMillisecondsPerRound: options.targetMs,
  rounds: options.rounds,
  warmupCalls: options.warmup,
});

function probePython(command, leadingArguments) {
  const code = [
    'import json, platform, sys',
    'from importlib.metadata import PackageNotFoundError, version',
    'result = {"python": platform.python_version(), "executable": sys.executable}',
    'try:',
    '    import numpy as np',
    '    result["numpy"] = np.__version__',
    '    try:',
    '        cfg = np.show_config(mode="dicts")',
    '    except TypeError:',
    '        cfg = {}',
    '    result["blas"] = cfg.get("Build Dependencies", {}).get("blas", {}).get("name", "unknown")',
    '    try:',
    '        result["threadpoolctl"] = version("threadpoolctl")',
    '        from threadpoolctl import threadpool_info',
    '        probe = np.ones((8, 8), dtype=np.float64)',
    '        np.matmul(probe, probe)',
    '        result["threadPools"] = threadpool_info()',
    '    except (ImportError, PackageNotFoundError, RuntimeError) as error:',
    '        result["threadpoolError"] = str(error)',
    'except Exception as error:',
    '    result["numpyError"] = str(error)',
    'print(json.dumps(result, default=str))',
  ].join('\n');
  const run = spawnSync(command, [...leadingArguments, '-c', code], {
    cwd: ROOT,
    env: process.env,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15_000,
  });
  if (run.status !== 0) return null;
  try {
    return JSON.parse(run.stdout);
  } catch {
    return null;
  }
}

function isTunedBlasName(value) {
  return typeof value === 'string' && /(?:openblas|mkl|blis|accelerate)/i.test(value);
}

function pythonPreflightProblems(probe, needsTunedBlas) {
  const problems = [];
  if (!probe) return ['interpreter could not be executed'];
  if (probe.numpy !== manifest.numpyVersion) {
    problems.push(`NumPy ${manifest.numpyVersion} required (found ${probe.numpy || 'missing'})`);
  }
  if (probe.threadpoolctl !== '3.6.0') {
    problems.push(`threadpoolctl 3.6.0 required (found ${probe.threadpoolctl || 'missing'})`);
  }
  const pools = Array.isArray(probe.threadPools) ? probe.threadPools : [];
  const tunedPool = pools.find((pool) => (
    String(pool?.user_api || '').toLowerCase() === 'blas'
    || isTunedBlasName(pool?.internal_api)
  ));
  if (needsTunedBlas && !tunedPool) {
    problems.push('a usable OpenBLAS, MKL, BLIS, or Accelerate pool is required');
  }
  if (options.threads !== 'inherited') {
    const requested = Number(options.threads);
    for (const pool of pools.filter((entry) => (
      ['blas', 'openmp'].includes(String(entry?.user_api || '').toLowerCase())
      || isTunedBlasName(entry?.internal_api)
    ))) {
      if (pool.num_threads !== requested) {
        problems.push(
          `${pool.internal_api || pool.user_api || 'thread pool'} reports ${pool.num_threads ?? 'unknown'} threads; requested ${requested}`,
        );
      }
    }
  }
  return problems;
}

function pythonCandidates() {
  if (options.pythonExplicit) {
    return [{ executable: options.pythonBin, args: options.pythonArgs }];
  }
  return process.platform === 'win32'
    ? [
        { executable: 'python', args: [] },
        { executable: 'py', args: ['-3.12'] },
        { executable: 'python3', args: [] },
      ]
    : [
        { executable: 'python3', args: [] },
        { executable: 'python', args: [] },
      ];
}

function selectPythonCommand() {
  if (options.skipPython) return null;
  const needsTunedBlas = manifest.cases.some((benchmarkCase) => benchmarkCase.operation === 'matmul');
  const { candidates, ready, installTarget } = discoverPythonCommand(pythonCandidates(), {
    probe: probePython,
    preflightProblems: (probe) => pythonPreflightProblems(probe, needsTunedBlas),
    platform: process.platform,
  });
  if (options.printPythonCommand) {
    if (!installTarget) throw new Error('no usable Python interpreter was found');
    process.stdout.write(`${JSON.stringify({
      executable: installTarget.executable,
      leadingArguments: installTarget.args,
      resolvedExecutable: installTarget.probe?.executable || null,
      pythonVersion: installTarget.probe?.python || null,
      ready: installTarget.problems.length === 0,
      problems: installTarget.problems,
      installArguments: [
        ...installTarget.args,
        '-m', 'pip', 'install', '-r', join(HERE, requirementsFile),
      ],
    })}\n`);
    process.exit(0);
  }
  if (!ready) {
    const diagnostics = candidates.map((candidate) => (
      `${candidate.executable} ${candidate.args.join(' ')}`.trim()
      + `: ${candidate.problems.join('; ')}`
    ));
    throw new Error(
      `Python comparison preflight failed before Node timing:\n- ${diagnostics.join('\n- ')}`,
    );
  }
  options.pythonBin = ready.executable;
  options.pythonArgs = ready.args;
  if (options.preflight) {
    process.stdout.write(
      `Python comparison preflight passed: ${ready.probe.executable} `
      + `(Python ${ready.probe.python}, NumPy ${ready.probe.numpy}, `
      + `threadpoolctl ${ready.probe.threadpoolctl}, BLAS ${ready.probe.blas})\n`,
    );
    process.exit(0);
  }
  return ready.probe;
}

const pythonPreflight = selectPythonCommand();
const lifecycle = createComparisonLifecycle({ clearSink: () => { sink = null; } });
// Dependency-only modes exit from selectPythonCommand before this package
// boundary is reached, so pinned Python setup never needs a checkout build.
const packageSource = resolveNdarxPackageRoot(options.packageRoot ?? ROOT, {
  requireWasm: Boolean(options.packageRoot),
});
const packageRoot = packageSource.root;
const packageMode = options.releaseProvenance
  ? 'retained-package'
  : options.packageRoot ? 'package-root' : 'checkout';
if (options.packageRoot && canonicalPathKey(packageRoot) === canonicalPathKey(ROOT)) {
  throw new Error('--package-root must name an installed package, not this benchmark checkout');
}

const releaseProvenance = readRetainedReleaseProvenance(packageRoot, options.releaseProvenance, {
  packageMetadata: packageSource.packageMetadata,
});
const stableEntry = join(packageRoot, 'dist', 'index.js');
const experimentalEntry = join(packageRoot, 'dist', 'experimental.js');
for (const entry of [stableEntry, experimentalEntry]) {
  try {
    statSync(entry);
  } catch {
    throw new Error(`missing ${entry}; run npm run build first`);
  }
}

// Dynamic imports happen only after RAYON_NUM_THREADS has been applied.
const stable = await import(pathToFileURL(stableEntry).href);
const experimental = await import(pathToFileURL(experimentalEntry).href);
const benchmarkRequire = createRequire(join(HERE, 'package.json'));
const rootPackage = packageSource.packageMetadata;
const loadedNativeArtifacts = Object.keys(benchmarkRequire.cache)
  .filter((path) => path.endsWith('.node'));
if (loadedNativeArtifacts.length !== 1) {
  throw new Error(
    `expected exactly one loaded native artifact, found ${loadedNativeArtifacts.length}: `
    + (loadedNativeArtifacts.join(', ') || 'none'),
  );
}
const nativeArtifactPath = resolve(loadedNativeArtifacts[0]);
assertPathBelow(packageRoot, nativeArtifactPath, 'loaded native artifact');
const nativeArtifactStat = statSync(nativeArtifactPath);
const nativeArtifact = {
  path: nativeArtifactPath,
  sha256: sha256File(nativeArtifactPath),
  sizeBytes: nativeArtifactStat.size,
  modifiedAt: nativeArtifactStat.mtime.toISOString(),
};
const distRoot = `${resolve(packageRoot, 'dist')}${sep}`;
const loadedJavaScriptArtifacts = Object.keys(benchmarkRequire.cache)
  .map((path) => resolve(path))
  .filter((path) => path.startsWith(distRoot) && path.endsWith('.js'))
  .sort((left, right) => relative(distRoot, left).localeCompare(relative(distRoot, right)))
  .map((path) => {
    const details = statSync(path);
    return {
      path,
      relativePath: relative(distRoot, path).replaceAll(sep, '/'),
      sha256: sha256File(path),
      sizeBytes: details.size,
      modifiedAt: details.mtime.toISOString(),
    };
  });
if (!loadedJavaScriptArtifacts.some((artifact) => artifact.path === resolve(stableEntry))
    || !loadedJavaScriptArtifacts.some((artifact) => artifact.path === resolve(experimentalEntry))) {
  throw new Error('the recorded JavaScript artifact closure does not include both loaded entry points');
}
const loadedJavaScriptClosure = {
  root: resolve(packageRoot, 'dist'),
  algorithm: JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM,
  fileCount: loadedJavaScriptArtifacts.length,
  totalSizeBytes: loadedJavaScriptArtifacts.reduce((total, artifact) => total + artifact.sizeBytes, 0),
  sha256: javascriptClosureDigest(loadedJavaScriptArtifacts),
};
const runtimeIdentity = stable.showRuntime();
const loaderModule = await import(pathToFileURL(join(packageRoot, 'dist', 'loader.js')).href);
const loaderArtifactProvenance = loaderModule.loaderArtifactProvenance;
const javascriptIdentity = verifyJavaScriptBuildIdentity(packageRoot, loadedJavaScriptArtifacts);
let ndarray;
let ndarrayOps;
if (manifest.cases.some((entry) => entry.jsBaselines.includes('ndarray-ops'))) {
  try {
    ndarray = benchmarkRequire('ndarray');
    ndarrayOps = benchmarkRequire('ndarray-ops');
  } catch (error) {
    throw new Error(`comparison dependencies are missing; run npm run bench:install (${error.message})`);
  }
}

function packageVersion(name, fallback = 'unavailable') {
  try {
    return benchmarkRequire(`${name}/package.json`).version || fallback;
  } catch {
    return fallback;
  }
}

function makeArange(n, start = 0) {
  const values = new Float64Array(n);
  for (let index = 0; index < n; index += 1) values[index] = start + index;
  return values;
}

function makeSortFixture(n, fixture) {
  const values = new Float64Array(n);
  const multiplier = fixture.sortMultiplier;
  const modulus = fixture.sortModulus;
  for (let index = 0; index < n; index += 1) {
    values[index] = ((index + 1) * multiplier) % modulus;
  }
  return values;
}

function hashFloat64(hash, flat) {
  const littleEndian = new Uint8Array(Uint16Array.of(1).buffer)[0] === 1;
  if (littleEndian) {
    hash.update(Buffer.from(flat.buffer, flat.byteOffset, flat.byteLength));
  } else {
    const chunk = Buffer.allocUnsafe(64 * 1024);
    const view = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    for (let start = 0; start < flat.length; start += chunk.byteLength / 8) {
      const count = Math.min(chunk.byteLength / 8, flat.length - start);
      for (let index = 0; index < count; index += 1) {
        view.setFloat64(index * 8, flat[start + index], true);
      }
      hash.update(chunk.subarray(0, count * 8));
    }
  }
}

function checksumState(length) {
  const hash = createHash('sha256');
  const sampleIndices = length === 0 ? [] : [...new Set([
    0, Math.floor(length / 3), Math.floor(length * 2 / 3), length - 1,
  ])];
  const sampleValues = [];
  let offset = 0;
  return {
    append(flat) {
      if (!(flat instanceof Float64Array) || offset + flat.length > length) {
        throw new Error('invalid Float64 checksum block');
      }
      hashFloat64(hash, flat);
      for (const index of sampleIndices) {
        if (index >= offset && index < offset + flat.length) sampleValues.push(flat[index - offset]);
      }
      offset += flat.length;
    },
    finish() {
      if (offset !== length) throw new Error('incomplete Float64 checksum');
      return {
        length, encoding: 'float64-le', exactSha256: hash.digest('hex'), sampleIndices, sampleValues,
        weightedSample: sampleValues.reduce((sum, value, index) => sum + (index + 1) * value, 0),
      };
    },
  };
}

function checksum(values) {
  const flat = typeof values === 'number'
    ? Float64Array.of(values)
    : (values instanceof Float64Array ? values : Float64Array.from(values));
  const state = checksumState(flat.length);
  state.append(flat);
  return state.finish();
}

// Bound extra validation storage for the four independent 10M sum inputs.
// Hash every byte in order and keep sample indices relative to the full input.
const CHECKSUM_BLOCK_ELEMENTS = 1_000_000;
async function vectorChecksum(length, read) {
  const state = checksumState(length);
  for (let start = 0; start < length; start += CHECKSUM_BLOCK_ELEMENTS) {
    const end = Math.min(start + CHECKSUM_BLOCK_ELEMENTS, length);
    state.append(read(start, end));
    lifecycle.snapshot();
    await lifecycle.drain();
  }
  return state.finish();
}

function assertClose(actual, expected, label) {
  const tolerance = Math.max(1e-9, Math.abs(expected) * 1e-10);
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > tolerance) {
    throw new Error(`${label}: expected ${expected}, received ${actual}`);
  }
}

function matmulExpected(n, row, column) {
  let total = 0;
  for (let k = 0; k < n; k += 1) total += (row * n + k) * (k * n + column);
  return total;
}

function validateOutput(benchmarkCase, output) {
  const operation = benchmarkCase.operation;
  const n = benchmarkCase.shape.at(-1);
  const actualLength = typeof output === 'number' ? 1 : output.length;
  const requiredLength = expectedOutputLength(benchmarkCase);
  if (actualLength !== requiredLength) {
    throw new Error(`${operation} output length: expected ${requiredLength}, received ${actualLength}`);
  }
  if (operation === 'add') {
    for (const index of new Set([0, Math.floor(output.length / 2), output.length - 1])) {
      assertClose(output[index], 2 * index, `add[${index}]`);
    }
  } else if (operation === 'sum') {
    assertClose(output, n * (n - 1) / 2, 'sum');
  } else if (operation === 'matmul') {
    for (const [row, column] of [[0, 0], [Math.floor(n / 2), Math.floor(n / 3)], [n - 1, n - 1]]) {
      assertClose(output[row * n + column], matmulExpected(n, row, column), `matmul[${row},${column}]`);
    }
  } else if (operation === 'concatenate') {
    for (const [row, column] of [[0, 0], [0, n - 1], [1, Math.floor(n / 2)]]) {
      assertClose(output[row * n + column], column, `concatenate[${row},${column}]`);
    }
  } else if (operation === 'cumsum') {
    for (const index of new Set([0, Math.floor(output.length / 2), output.length - 1])) {
      assertClose(output[index], index * (index + 1) / 2, `cumsum[${index}]`);
    }
  } else if (operation === 'sort') {
    const expected = makeSortFixture(n, manifest.fixture).sort();
    for (let index = 0; index < output.length; index += 1) {
      if (output[index] !== expected[index]) {
        throw new Error(`sort membership/order mismatch at index ${index}`);
      }
    }
  } else {
    throw new Error(`unsupported comparison operation ${operation}`);
  }
  return checksum(output);
}

function typedArraysShareMemory(left, right) {
  if (!ArrayBuffer.isView(left) || !ArrayBuffer.isView(right) || left.buffer !== right.buffer) return false;
  const leftEnd = left.byteOffset + left.byteLength;
  const rightEnd = right.byteOffset + right.byteLength;
  return left.byteOffset < rightEnd && right.byteOffset < leftEnd;
}

async function inputRecord(input, phase) {
  const shape = input.shape();
  const digest = input.readSlice && shape.length === 1 && shape[0] > CHECKSUM_BLOCK_ELEMENTS
    ? await vectorChecksum(shape[0], input.readSlice)
    : checksum(input.materialize());
  return {
    name: input.name,
    dtype: input.dtype(),
    shape,
    [phase]: digest,
  };
}

function allocationProof(benchmarkCase, implementation, firstOutput, secondOutput) {
  if (benchmarkCase.allocation === 'scalar-result') {
    return {
      contract: 'scalar-result',
      proof: 'scalar-result',
      secondCallSameObject: null,
      firstSecondShareMemory: null,
      outputSharesInput: null,
    };
  }
  const proof = {
    contract: benchmarkCase.allocation,
    proof: benchmarkCase.allocation === 'allocate' ? 'fresh-non-shared' : 'supplied-destination',
    secondCallSameObject: firstOutput === secondOutput,
    firstSecondShareMemory: implementation.outputsShareMemory(firstOutput, secondOutput),
    outputSharesInput: implementation.outputSharesInput(firstOutput),
  };
  const expected = benchmarkCase.allocation === 'allocate'
    ? [false, false, false]
    : [true, true, false];
  if (JSON.stringify([
    proof.secondCallSameObject,
    proof.firstSecondShareMemory,
    proof.outputSharesInput,
  ]) !== JSON.stringify(expected)) {
    throw new Error(`${benchmarkCase.id}/${implementation.id} does not satisfy its ${benchmarkCase.allocation} allocation contract`);
  }
  return proof;
}

function ndarxImplementation(benchmarkCase, surface) {
  const library = surface === 'stable' ? stable : experimental;
  const n = benchmarkCase.shape.at(-1);
  // Avoid the experimental generic export's intermediate array of boxed numbers.
  const exportInput = (array) => surface === 'stable' ? library.toTypedArray(array) : array.toF64TypedArray();
  const materialize = (value) => (
    typeof value === 'number' ? value : library.toTypedArray(value)
  );
  let fn;
  let inputs;
  const input = (name, array) => ({
    name,
    dtype: () => array.dtype,
    shape: () => Array.from(array.shape),
    materialize: () => exportInput(array),
    readSlice: (start, end) => exportInput(array.getItem(`${start}:${end}`)),
    sharesOutput: (output) => output.sharesMemory(array),
  });

  if (benchmarkCase.operation === 'add') {
    const left = library.arange(n);
    const right = library.arange(n);
    inputs = [input('left', left), input('right', right)];
    if (benchmarkCase.allocation === 'preallocate') {
      if (surface !== 'experimental') throw new Error('preallocated add is not part of the stable API');
      const out = library.zeros([n]);
      fn = () => {
        library.addInto(left, right, out);
        return out;
      };
    } else {
      fn = () => library.add(left, right);
    }
  } else if (benchmarkCase.operation === 'sum') {
    const source = library.arange(n);
    inputs = [input('source', source)];
    fn = () => library.sum(source);
  } else if (benchmarkCase.operation === 'matmul') {
    const left = library.arange(n * n).reshape([n, n]);
    const right = library.arange(n * n).reshape([n, n]);
    inputs = [input('left', left), input('right', right)];
    fn = () => library.matmul(left, right);
  } else if (benchmarkCase.operation === 'concatenate') {
    const left = library.arange(n).reshape([1, n]);
    const right = library.arange(n).reshape([1, n]);
    inputs = [input('left', left), input('right', right)];
    fn = () => library.concatenate([left, right], { axis: 0 });
  } else if (benchmarkCase.operation === 'cumsum') {
    if (surface !== 'experimental') throw new Error('cumsum is not part of the stable API');
    const source = library.arange(n);
    inputs = [input('source', source)];
    if (benchmarkCase.allocation === 'preallocate') {
      const out = library.zeros([n]);
      fn = () => {
        library.cumsum(source, { out });
        return out;
      };
    } else {
      fn = () => library.cumsum(source);
    }
  } else if (benchmarkCase.operation === 'sort') {
    if (surface !== 'experimental') throw new Error('sort is not part of the stable API');
    const sourceValues = Array.from(makeSortFixture(n, manifest.fixture));
    const source = library.array(sourceValues);
    fn = () => library.sort(source);
    inputs = [input('source', source)];
  } else {
    throw new Error(`unsupported ndarx operation ${benchmarkCase.operation}`);
  }

  return {
    id: `ndarx/${surface}`,
    library: 'ndarx',
    libraryVersion: rootPackage.version,
    apiSurface: surface,
    fn,
    materialize,
    outputShape: (value) => (typeof value === 'number' ? [] : Array.from(value.shape)),
    outputDtype: (value) => (typeof value === 'number' ? 'float64' : value.dtype),
    inputs,
    outputsShareMemory: (left, right) => left.sharesMemory(right),
    outputSharesInput: (output) => inputs.some((entry) => entry.sharesOutput(output)),
  };
}

function rawImplementation(benchmarkCase) {
  const n = benchmarkCase.shape.at(-1);
  let fn;
  let inputs;
  const input = (name, values, shape = [values.length]) => ({
    name,
    dtype: () => 'float64',
    shape: () => shape.slice(),
    materialize: () => values,
    sharesOutput: (output) => typedArraysShareMemory(output, values),
  });
  if (benchmarkCase.operation === 'add') {
    const left = makeArange(n);
    const right = makeArange(n);
    inputs = [input('left', left), input('right', right)];
    if (benchmarkCase.allocation === 'preallocate') {
      const out = new Float64Array(n);
      fn = () => {
        for (let index = 0; index < n; index += 1) out[index] = left[index] + right[index];
        return out;
      };
    } else {
      fn = () => {
        const out = new Float64Array(n);
        for (let index = 0; index < n; index += 1) out[index] = left[index] + right[index];
        return out;
      };
    }
  } else if (benchmarkCase.operation === 'sum') {
    const source = makeArange(n);
    inputs = [input('source', source)];
    fn = () => {
      let total = 0;
      for (let index = 0; index < n; index += 1) total += source[index];
      return total;
    };
  } else if (benchmarkCase.operation === 'concatenate') {
    const left = makeArange(n);
    const right = makeArange(n);
    inputs = [input('left', left, [1, n]), input('right', right, [1, n])];
    fn = () => {
      const out = new Float64Array(n * 2);
      out.set(left, 0);
      out.set(right, n);
      return out;
    };
  } else if (benchmarkCase.operation === 'cumsum') {
    const source = makeArange(n);
    inputs = [input('source', source)];
    const scan = (out) => {
      if (n > 0) out[0] = source[0];
      for (let index = 1; index < n; index += 1) out[index] = out[index - 1] + source[index];
      return out;
    };
    if (benchmarkCase.allocation === 'preallocate') {
      const out = new Float64Array(n);
      fn = () => scan(out);
    } else {
      fn = () => scan(new Float64Array(n));
    }
  } else if (benchmarkCase.operation === 'sort') {
    const source = makeSortFixture(n, manifest.fixture);
    fn = () => Float64Array.from(source).sort();
    inputs = [input('source', source)];
  } else {
    throw new Error(`no Float64Array baseline for ${benchmarkCase.operation}`);
  }
  return {
    id: 'Float64Array/not-applicable',
    library: 'Float64Array',
    libraryVersion: `V8 ${process.versions.v8}`,
    apiSurface: 'not-applicable',
    fn,
    materialize: (value) => value,
    outputShape: () => expectedOutputShape(benchmarkCase),
    outputDtype: () => 'float64',
    inputs,
    outputsShareMemory: typedArraysShareMemory,
    outputSharesInput: (output) => inputs.some((entry) => entry.sharesOutput(output)),
  };
}

function ndarrayOpsImplementation(benchmarkCase) {
  const n = benchmarkCase.shape.at(-1);
  const sourceValues = makeArange(n);
  const left = ndarray(sourceValues, [n]);
  let fn;
  let materialize;
  let inputs;
  const input = (name, array) => ({
    name,
    dtype: () => 'float64',
    shape: () => Array.from(array.shape),
    materialize: () => array.data,
    sharesOutput: (output) => typedArraysShareMemory(output.data, array.data),
  });
  if (benchmarkCase.operation === 'add' && benchmarkCase.allocation === 'preallocate') {
    const right = ndarray(makeArange(n), [n]);
    const out = ndarray(new Float64Array(n), [n]);
    inputs = [input('left', left), input('right', right)];
    fn = () => {
      ndarrayOps.add(out, left, right);
      return out;
    };
    materialize = (value) => value.data;
  } else if (benchmarkCase.operation === 'sum') {
    inputs = [input('source', left)];
    fn = () => ndarrayOps.sum(left);
    materialize = (value) => value;
  } else {
    throw new Error(`no ndarray-ops baseline for ${benchmarkCase.id}`);
  }
  return {
    id: 'ndarray-ops/not-applicable',
    library: 'ndarray-ops',
    libraryVersion: packageVersion('ndarray-ops'),
    apiSurface: 'not-applicable',
    fn,
    materialize,
    outputShape: (value) => (typeof value === 'number' ? [] : Array.from(value.shape)),
    outputDtype: () => 'float64',
    inputs,
    outputsShareMemory: (leftOutput, rightOutput) => typedArraysShareMemory(leftOutput.data, rightOutput.data),
    outputSharesInput: (output) => inputs.some((entry) => entry.sharesOutput(output)),
  };
}

function setupImplementations(benchmarkCase) {
  const implementations = benchmarkCase.ndarxSurfaces.map((surface) => (
    ndarxImplementation(benchmarkCase, surface)
  ));
  for (const baseline of benchmarkCase.jsBaselines || []) {
    if (baseline === 'Float64Array') implementations.push(rawImplementation(benchmarkCase));
    else if (baseline === 'ndarray-ops') implementations.push(ndarrayOpsImplementation(benchmarkCase));
    else throw new Error(`unknown JS baseline ${baseline}`);
  }
  return implementations;
}

function calibrateIterations(fn, targetMs, iterationCap) {
  return calibrateComparisonIterations((calls) => {
    for (let index = 0; index < calls; index += 1) sink = fn();
  }, targetMs, iterationCap, lifecycle);
}

async function measureImplementations(implementations, benchmarkCase) {
  const iterationCap = iterationCapFor(benchmarkCase, allocationIterationBudgetBytes);
  const state = new Map();
  for (const implementation of implementations) {
    await lifecycle.warmup(() => {
      for (let index = 0; index < Math.min(options.warmup, iterationCap); index += 1) sink = implementation.fn();
    });
    state.set(implementation.id, {
      implementation,
      iterations: await calibrateIterations(implementation.fn, options.targetMs, iterationCap),
      roundHz: [],
    });
  }

  const schedule = buildWilliamsSchedule(Array.from(state.values()));
  for (let round = 0; round < options.rounds; round += 1) {
    for (const entry of schedule[round % schedule.length]) {
      const elapsedMs = await lifecycle.measure(() => {
        for (let iteration = 0; iteration < entry.iterations; iteration += 1) sink = entry.implementation.fn();
      });
      const elapsedSeconds = elapsedMs / 1000;
      entry.roundHz.push(entry.iterations / elapsedSeconds);
    }
  }

  const results = Array.from(state.values()).map(({ implementation, iterations, roundHz }) => {
    return {
      library: implementation.library,
      libraryVersion: implementation.libraryVersion,
      apiSurface: implementation.apiSurface,
      statistics: {
        ...summarizeComparisonRounds(roundHz),
        roundHz,
        iterationsPerRound: iterations,
      },
      correctness: implementation.correctness,
    };
  });
  await lifecycle.drain();
  return results;
}

function inputChecksum(benchmarkCase) {
  const n = benchmarkCase.shape.at(-1);
  if (benchmarkCase.inputFixture === 'modular-permutation') {
    return checksum(makeSortFixture(n, manifest.fixture));
  }
  const length = benchmarkCase.operation === 'matmul' ? n * n : n;
  if (length > CHECKSUM_BLOCK_ELEMENTS) {
    return vectorChecksum(length, (start, end) => makeArange(end - start, start));
  }
  return checksum(makeArange(length));
}

async function runNodeCase(benchmarkCase) {
  const implementations = setupImplementations(benchmarkCase);
  lifecycle.snapshot();
  for (const implementation of implementations) {
    const recordedInputs = [];
    for (const input of implementation.inputs) recordedInputs.push(await inputRecord(input, 'before'));
    const rawOutput = implementation.fn();
    const outputShape = implementation.outputShape(rawOutput);
    const requiredShape = expectedOutputShape(benchmarkCase);
    if (JSON.stringify(outputShape) !== JSON.stringify(requiredShape)) {
      throw new Error(
        `${benchmarkCase.id}/${implementation.id} output shape: `
        + `expected ${JSON.stringify(requiredShape)}, received ${JSON.stringify(outputShape)}`,
      );
    }
    const output = implementation.materialize(rawOutput);
    const outputDtype = implementation.outputDtype(rawOutput);
    if (outputDtype !== benchmarkCase.dtype) {
      throw new Error(
        `${benchmarkCase.id}/${implementation.id} output dtype: `
        + `expected ${benchmarkCase.dtype}, received ${outputDtype}`,
      );
    }
    const secondOutput = benchmarkCase.allocation === 'scalar-result'
      ? null
      : implementation.fn();
    implementation.correctness = {
      status: 'pass',
      outputDtype,
      outputShape,
      checksum: validateOutput(benchmarkCase, output),
      allocation: allocationProof(benchmarkCase, implementation, rawOutput, secondOutput),
      inputs: recordedInputs,
    };
    lifecycle.snapshot();
    await lifecycle.drain();
  }
  const measurements = await measureImplementations(implementations, benchmarkCase);
  for (const implementation of implementations) {
    const recordedInputs = implementation.correctness.inputs;
    for (let index = 0; index < implementation.inputs.length; index += 1) {
      const { after } = await inputRecord(implementation.inputs[index], 'after');
      recordedInputs[index].after = after;
      assertChecksumsEquivalent(
        recordedInputs[index].before,
        after,
        `${benchmarkCase.id}/${implementation.id}/${recordedInputs[index].name} input mutation`,
      );
    }
    lifecycle.snapshot();
    await lifecycle.drain();
  }
  assertAllPeerChecksums(measurements, `${benchmarkCase.id} Node peers`);
  return {
    ...benchmarkCase,
    threadPolicy,
    lifecyclePolicy,
    timingPolicy,
    scheduleCycleLength: buildWilliamsSchedule(implementations).length,
    outputBytesPerCall: outputBytesPerCall(benchmarkCase),
    iterationCap: iterationCapFor(benchmarkCase, allocationIterationBudgetBytes),
    inputChecksum: await inputChecksum(benchmarkCase),
    measurements,
  };
}

function runNumpy() {
  const args = [
    ...options.pythonArgs,
    join(HERE, 'numpy-baseline.py'),
    '--json',
    '--manifest', manifest.provenance.path,
    '--target-ms', String(options.targetMs),
    '--rounds', String(options.rounds),
    '--warmup', String(options.warmup),
    '--threads', options.threads,
    '--allocation-budget-mib', String(options.allocationBudgetMiB),
  ];
  for (const caseId of options.caseIds) args.push('--case', caseId);
  const run = spawnSync(options.pythonBin, args, {
    cwd: ROOT,
    env: process.env,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.status !== 0) {
    throw new Error(
      `NumPy runner failed (${run.status ?? 'spawn error'}): `
      + String(run.stderr || run.error || run.stdout || 'no diagnostics').trim(),
    );
  }
  let report;
  try {
    report = JSON.parse(run.stdout);
  } catch (error) {
    throw new Error(`NumPy runner returned invalid JSON: ${error.message}`);
  }
  if (report.schemaVersion !== COMPARISON_REPORT_SCHEMA) {
    throw new Error(`NumPy report schema ${report.schemaVersion} is not ${COMPARISON_REPORT_SCHEMA}`);
  }
  if (report.environment?.numpy !== manifest.numpyVersion) {
    throw new Error(
      `NumPy ${manifest.numpyVersion} is required; runner reported ${report.environment?.numpy || 'unknown'}`,
    );
  }
  if (report.environment?.threadpoolctl !== '3.6.0') {
    throw new Error(
      `threadpoolctl 3.6.0 is required; runner reported ${report.environment?.threadpoolctl || 'unknown'}`,
    );
  }
  return report;
}

function numpyBlasBackend(numpyReport) {
  const configured = numpyReport.environment?.numpyConfig?.['Build Dependencies']?.blas?.name;
  if (isTunedBlasName(configured)) {
    return configured;
  }
  const threadPool = numpyReport.environment?.threadPools?.find((pool) => (
    typeof pool?.internal_api === 'string' && /openblas|mkl|blis|accelerate/i.test(pool.internal_api)
  ));
  return threadPool?.internal_api || null;
}

function validateNumpyThreadPools(numpyReport) {
  if (options.threads === 'inherited') return;
  const requested = Number(options.threads);
  const pools = Array.isArray(numpyReport.environment?.threadPools)
    ? numpyReport.environment.threadPools
    : [];
  const relevantPools = pools.filter((pool) => (
    ['blas', 'openmp'].includes(String(pool?.user_api || '').toLowerCase())
    || isTunedBlasName(pool?.internal_api)
  ));
  if (manifest.cases.some((benchmarkCase) => benchmarkCase.operation === 'matmul')
      && !relevantPools.some((pool) => (
        String(pool?.user_api || '').toLowerCase() === 'blas'
        || isTunedBlasName(pool?.internal_api)
      ))) {
    throw new Error('fixed-thread NumPy matmul evidence requires a detected BLAS thread pool');
  }
  for (const pool of relevantPools) {
    if (pool.num_threads !== requested) {
      throw new Error(
        `NumPy thread pool ${pool.internal_api || pool.user_api || 'unknown'} reports `
        + `${pool.num_threads ?? 'unknown'} threads; requested ${requested}`,
      );
    }
  }
}

function caseContract(benchmarkCase) {
  return JSON.stringify({
    id: benchmarkCase.id,
    operation: benchmarkCase.operation,
    dtype: benchmarkCase.dtype,
    allocation: benchmarkCase.allocation,
    inputFixture: benchmarkCase.inputFixture,
    shape: benchmarkCase.shape,
    threadPolicy: benchmarkCase.threadPolicy,
    lifecyclePolicy: benchmarkCase.lifecyclePolicy,
    timingPolicy: benchmarkCase.timingPolicy,
    iterationCap: benchmarkCase.iterationCap,
  });
}

function assertChecksumsEquivalent(left, right, label) {
  if (!left || !right
      || left.length !== right.length
      || left.encoding !== 'float64-le'
      || right.encoding !== 'float64-le'
      || left.exactSha256 !== right.exactSha256
      || !Array.isArray(left.sampleIndices)
      || !Array.isArray(right.sampleIndices)
      || !Array.isArray(left.sampleValues)
      || !Array.isArray(right.sampleValues)
      || JSON.stringify(left.sampleIndices) !== JSON.stringify(right.sampleIndices)
      || left.sampleValues.length !== right.sampleValues.length) {
    throw new Error(`${label} checksum structure mismatch`);
  }
  for (let index = 0; index < left.sampleValues.length; index += 1) {
    assertClose(left.sampleValues[index], right.sampleValues[index], `${label} sample ${index}`);
  }
  assertClose(left.weightedSample, right.weightedSample, `${label} weighted sample`);
}

function assertAllPeerChecksums(measurements, label) {
  for (let leftIndex = 0; leftIndex < measurements.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < measurements.length; rightIndex += 1) {
      const left = measurements[leftIndex];
      const right = measurements[rightIndex];
      assertChecksumsEquivalent(
        left.correctness?.checksum,
        right.correctness?.checksum,
        `${label}: ${left.library}/${left.apiSurface} vs ${right.library}/${right.apiSurface}`,
      );
    }
  }
}

function assertNumpyPolicyEquivalent(numpyReport) {
  const policy = numpyReport.policy;
  if (numpyReport.manifest?.sha256 !== manifest.provenance.sha256
      || JSON.stringify(numpyReport.manifest?.selectedCaseIds)
        !== JSON.stringify(manifest.cases.map((benchmarkCase) => benchmarkCase.id))) {
    throw new Error('NumPy manifest digest or selected case set does not match the Node run');
  }
  if (policy?.targetMillisecondsPerRound !== timingPolicy.targetMillisecondsPerRound
      || policy?.rounds !== timingPolicy.rounds
      || policy?.warmupCalls !== timingPolicy.warmupCalls
      || policy?.lifecycle?.id !== lifecyclePolicy
      || policy?.lifecycle?.allocationIterationBudgetBytes !== allocationIterationBudgetBytes
      || numpyReport.environment?.threadPolicy !== threadPolicy
      || numpyReport.environment?.threadMode !== options.threads) {
    throw new Error('NumPy timing, lifecycle, or thread policy does not match the Node run');
  }
}

function mergeNumpyCases(nodeCases, numpyReport) {
  assertNumpyPolicyEquivalent(numpyReport);
  const numpyById = new Map(numpyReport.cases.map((benchmarkCase) => [benchmarkCase.id, benchmarkCase]));
  if (numpyById.size !== nodeCases.length) {
    throw new Error(`NumPy report case count ${numpyById.size} does not match Node case count ${nodeCases.length}`);
  }
  for (const nodeCase of nodeCases) {
    const numpyCase = numpyById.get(nodeCase.id);
    if (!numpyCase) throw new Error(`NumPy report omitted ${nodeCase.id}`);
    if (caseContract(nodeCase) !== caseContract(numpyCase)) {
      throw new Error(`NumPy contract mismatch for ${nodeCase.id}`);
    }
    assertChecksumsEquivalent(
      nodeCase.inputChecksum,
      numpyCase.inputChecksum,
      `${nodeCase.id} input`,
    );
    nodeCase.measurements.push(...numpyCase.measurements);
    assertAllPeerChecksums(nodeCase.measurements, `${nodeCase.id} all peers`);
  }
}

function surfaceComparisons(cases) {
  const results = [];
  for (const benchmarkCase of cases) {
    const stableMeasurement = benchmarkCase.measurements.find(
      (measurement) => measurement.library === 'ndarx' && measurement.apiSurface === 'stable',
    );
    const experimentalMeasurement = benchmarkCase.measurements.find(
      (measurement) => measurement.library === 'ndarx' && measurement.apiSurface === 'experimental',
    );
    if (!stableMeasurement || !experimentalMeasurement) continue;
    const stableHz = stableMeasurement.statistics.medianHz;
    const experimentalHz = experimentalMeasurement.statistics.medianHz;
    results.push({
      caseId: benchmarkCase.id,
      stableToExperimentalRatio: stableHz / experimentalHz,
      stablePercentDelta: (stableHz / experimentalHz - 1) * 100,
    });
  }
  return results;
}

// Each child is a normal single-case diagnostic. Only the coordinator owns
// the output attempt, NumPy pass and final evidence. Keep the child in the
// caller's process group so the retained runner can cancel the whole tree.
function runIsolatedCase(benchmarkCase) {
  const args = [
    '--expose-gc', fileURLToPath(import.meta.url), '--json', '--skip-python',
    '--case', benchmarkCase.id, '--manifest', manifest.provenance.path,
    '--threads', options.threads, '--rounds', String(options.rounds),
    '--target-ms', String(options.targetMs), '--warmup', String(options.warmup),
    '--allocation-budget-mib', String(options.allocationBudgetMiB),
  ];
  if (options.packageRoot) args.push('--package-root', packageRoot);
  if (options.releaseProvenance) args.push('--release-provenance', resolve(options.releaseProvenance));
  const child = spawnSync(process.execPath, args, {
    encoding: 'utf8', windowsHide: true, maxBuffer: 4 * 1024 * 1024,
  });
  if (child.status !== 0) {
    throw new Error(String(child.stderr || child.error || `child exited with ${child.signal ?? child.status}`).trim());
  }
  const result = JSON.parse(child.stdout);
  const errors = validateComparisonEvidenceReport(result, {
    requireCurrentLifecycle: true, expectedNumpyVersion: manifest.numpyVersion,
  });
  if (errors.length) throw new Error(`invalid case report: ${errors.join('; ')}`);
  const [row] = result.cases;
  if (result.cases.length !== 1 || row.id !== benchmarkCase.id || result.selection.numpyIncluded
      || row.threadPolicy !== threadPolicy || row.lifecyclePolicy !== lifecyclePolicy
      || !isDeepStrictEqual(row.timingPolicy, timingPolicy)
      || result.source.manifest.sha256 !== manifest.provenance.sha256
      || result.source.nativeArtifact.sha256 !== nativeArtifact.sha256
      || result.source.loadedJavaScriptClosure.sha256 !== loadedJavaScriptClosure.sha256
      || !isDeepStrictEqual(result.source.releaseProvenance, releaseProvenance)) {
    throw new Error('case identity, policy or loaded artifacts differ from the coordinator');
  }
  const { initialRssBytes, maximumObservedRssBytes, maximumObservedRssGrowthBytes } = result.memory;
  return { row, memory: { id: row.id, initialRssBytes, maximumObservedRssBytes, maximumObservedRssGrowthBytes } };
}

const nodeCases = [];
const caseMemory = [];
await lifecycle.drain();
for (const benchmarkCase of manifest.cases) {
  try {
    if (manifest.cases.length === 1) {
      nodeCases.push(await runNodeCase(benchmarkCase));
      lifecycle.snapshot();
      await lifecycle.drain();
      caseMemory.push({ id: benchmarkCase.id, ...lifecycle.snapshot() });
    } else {
      const { row, memory } = runIsolatedCase(benchmarkCase);
      nodeCases.push(row);
      caseMemory.push(memory);
      comparisonMemory(lifecycle.snapshot(), caseMemory, true);
      await lifecycle.drain();
    }
  } catch (error) {
    throw new Error(`comparison case ${benchmarkCase.id} failed: ${error.message}`, { cause: error });
  }
}
const numpyReport = options.skipPython ? null : runNumpy();
if (numpyReport
    && nodeCases.some((benchmarkCase) => benchmarkCase.operation === 'matmul')
    && !numpyBlasBackend(numpyReport)) {
  throw new Error(
    'NumPy matmul evidence requires an identified tuned BLAS backend; '
    + 'select a NumPy environment with OpenBLAS, MKL, BLIS, or Accelerate',
  );
}
if (numpyReport) {
  validateNumpyThreadPools(numpyReport);
  mergeNumpyCases(nodeCases, numpyReport);
}

const checkoutState = options.packageRoot ? null : readCheckoutGitState(ROOT);
const sidecarRevision = javascriptIdentity.sidecar?.sourceRevision ?? null;
const gitRevision = reportSourceRevision(checkoutState, sidecarRevision);
// Retained package builds encode clean-source eligibility in the generated
// identity. The benchmark checkout may legitimately have unrelated edits.
const worktreeDirty = checkoutState?.worktreeDirty ?? false;
const ndarxLinalgBackends = experimental.linalgBackendConfig();
const buildIdentity = loaderArtifactProvenance?.bindingBuildIdentity
  ?? runtimeIdentity?.package?.buildIdentity
  ?? null;
const bindingMatchesJavaScript = loaderArtifactProvenance?.bindingMatchesJavaScript === true;
const baseProvenance = assessArtifactClaimProvenance({
  packageMode,
  sourceRevision: gitRevision,
  worktreeDirty,
  releaseProvenance,
  nativeBuildIdentity: buildIdentity,
  javascriptIdentity,
  bindingMatchesJavaScript,
});
const claimEligibilityReasons = [...baseProvenance.claimEligibility.reasons];
if (manifest.provenance.manifestKind !== 'canonical') claimEligibilityReasons.push('custom-manifest');
if (manifest.provenance.caseSet !== 'full') claimEligibilityReasons.push('case-subset');
if (options.skipPython) claimEligibilityReasons.push('numpy-skipped');
if (options.quick) claimEligibilityReasons.push('quick-smoke-policy');
const environment = await captureBenchmarkEnvironment({
  tier: 'native release build (caller-built artifact)',
  suite: 'operation-aligned-comparison',
  policy: {
    threadPolicy,
    threadMode: options.threads,
    targetMillisecondsPerRound: options.targetMs,
    rounds: options.rounds,
    warmupCalls: options.warmup,
    statistic: 'median throughput across Williams-counterbalanced Node-peer order; when included, NumPy is measured independently',
    inputConstructionTimed: false,
    correctnessGuardTimed: false,
  },
});

const report = {
  schemaVersion: COMPARISON_REPORT_SCHEMA,
  suite: 'ndarx-operation-aligned-comparison',
  generatedAt: new Date().toISOString(),
  source: {
    gitRevision,
    worktreeDirty,
    manifest: {
      path: manifest.provenance.path,
      sha256: manifest.provenance.sha256,
    },
    nativeArtifact,
    loadedJavaScriptArtifacts,
    loadedJavaScriptClosure,
    runtimeIdentity,
    packageIdentity: { name: rootPackage.name, version: rootPackage.version },
    packageMode,
    releaseProvenance,
    sourceArtifactMatch: baseProvenance.sourceArtifactMatch,
    sourceArtifactMatchComponents: baseProvenance.sourceArtifactMatchComponents,
    sourceArtifactMatchDetail: baseProvenance.sourceArtifactMatch === 'established'
      ? 'the retained native package, compiled JavaScript closure, and release archives match one clean source revision'
      : 'the loaded package does not satisfy every retained native plus JavaScript provenance requirement',
    stableEntry,
    experimentalEntry,
    stableEntryModifiedAt: statSync(stableEntry).mtime.toISOString(),
    experimentalEntryModifiedAt: statSync(experimentalEntry).mtime.toISOString(),
  },
  claimEligibility: {
    eligible: claimEligibilityReasons.length === 0,
    scope: baseProvenance.claimEligibility.scope,
    reasons: claimEligibilityReasons,
  },
  selection: {
    manifestPath: manifest.provenance.path,
    manifestSha256: manifest.provenance.sha256,
    manifestCaseCount: manifest.provenance.manifestCaseCount,
    selectedCaseCount: manifest.cases.length,
    manifestKind: manifest.provenance.manifestKind,
    caseSet: manifest.provenance.caseSet,
    runMode: options.quick ? 'quick-smoke' : 'full',
    selectedCaseIds: manifest.cases.map((benchmarkCase) => benchmarkCase.id),
    numpyIncluded: !options.skipPython,
  },
  environment: {
    ...environment,
    threadMode: options.threads,
    threadPolicy,
    threadEnvironment,
    garbageCollectionExposed: typeof globalThis.gc === 'function',
    ndarxTier: experimental.tier || 'unavailable',
    ndarxLinalgBackends,
    dependencies: {
      ndarray: packageVersion('ndarray'),
      'ndarray-ops': packageVersion('ndarray-ops'),
    },
  },
  numpyEnvironment: numpyReport?.environment ?? null,
  numpyPolicy: numpyReport ? {
    targetMillisecondsPerRound: numpyReport.policy.targetMillisecondsPerRound,
    rounds: numpyReport.policy.rounds,
    warmupCalls: numpyReport.policy.warmupCalls,
    lifecyclePolicy: numpyReport.policy.lifecycle.id,
    threadMode: numpyReport.environment.threadMode,
    threadPolicy: numpyReport.environment.threadPolicy,
  } : null,
  numpyCommand: options.skipPython
    ? null
    : { executable: options.pythonBin, leadingArguments: options.pythonArgs },
  methodology: {
    comparisonKey: 'operation + shape + dtype + inputFixture + allocation + threadPolicy + lifecyclePolicy + timingPolicy + iterationCap',
    caseOrder: 'manifest order; one fresh Node process per case',
    implementationOrder: COMPARISON_IMPLEMENTATION_ORDER,
    schedulePolicy: {
      id: 'williams-first-order-counterbalanced-v1',
      requiredRounds: manifest.provenance.requiredWilliamsRounds,
      enforcement: 'round count must be a whole multiple of every selected case schedule cycle',
    },
    timing: timingPolicy,
    inputConstructionTimed: false,
    correctnessGuardTimed: false,
    outputUse: 'every result is assigned to a process-global sink',
    lifecycle: {
      id: lifecyclePolicy,
      allocationIterationBudgetBytes,
      allocationIterationCap: 'floor(budget/outputBytesPerCall), at least 1',
      nodeGarbageCollection: COMPARISON_NODE_GC_POLICY,
      maximumObservedRssGrowthBytes: COMPARISON_MAX_RSS_GROWTH_BYTES,
      rssObservation: COMPARISON_CASE_RSS_POLICY,
      sinkRetention: 'only the most recent result remains strongly reachable',
      pythonLifecycle: 'CPython reference deallocation plus the same allocation iteration cap',
    },
    caveats: [
      'Node and Python run in separate processes and are not interleaved at the individual round level.',
      'CPU affinity, frequency scaling, and background operating-system activity are not controlled by this script.',
      'Float64Array and ndarray-ops rows are included only for cases whose dtype and allocation contracts match.',
      'No global win percentage is computed because operation weighting belongs to a declared product workload.',
    ],
  },
  cases: nodeCases,
  memory: comparisonMemory(lifecycle.snapshot(), caseMemory),
  comparisons: buildPairwiseComparisons(nodeCases),
  stableVsExperimental: surfaceComparisons(nodeCases),
};

const reportErrors = validateComparisonEvidenceReport(report, {
  requireCurrentLifecycle: true,
  expectedNumpyVersion: manifest.numpyVersion,
});
if (reportErrors.length > 0) {
  throw new Error(`generated comparison report is invalid:\n- ${reportErrors.join('\n- ')}`);
}

const encoded = `${JSON.stringify(report, null, 2)}\n`;
if (options.output) {
  commitComparisonOutput(outputAttempt, encoded);
}

if (options.json) {
  process.stdout.write(encoded);
} else {
  console.log('ndarx operation-aligned comparison');
  console.log(`Source: ${gitRevision}${report.source.worktreeDirty ? ' (dirty)' : ''}`);
  console.log(`Native artifact: ${nativeArtifact.path} (${nativeArtifact.sha256})`);
  console.log(
    `Claim provenance prerequisite satisfied: ${report.claimEligibility.eligible ? 'yes' : 'NO'}`
    + (report.claimEligibility.reasons.length > 0
      ? ` (${report.claimEligibility.reasons.join(', ')})`
      : ''),
  );
  console.log(`Threads: ${options.threads} [${threadPolicy}]; rounds: ${options.rounds}; target: ${options.targetMs} ms/implementation/round`);
  console.log(`NumPy: ${numpyReport?.environment?.numpy || 'skipped'}; Node: ${process.version}`);
  console.log('');
  for (const benchmarkCase of report.cases) {
    console.log(`${benchmarkCase.id}`);
    const numpy = benchmarkCase.measurements.find((measurement) => measurement.library === 'NumPy');
    for (const measurement of benchmarkCase.measurements) {
      const ratio = measurement.library === 'ndarx' && numpy
        ? `; ${(measurement.statistics.medianHz / numpy.statistics.medianHz * 100).toFixed(1)}% of NumPy`
        : '';
      const surface = measurement.apiSurface === 'not-applicable'
        ? ''
        : ` [${measurement.apiSurface}]`;
      console.log(
        `  ${measurement.library}${surface}: ${measurement.statistics.medianHz.toLocaleString('en-US', { maximumFractionDigits: 1 })} ops/s`
        + ` (MAD ${measurement.statistics.madPercent.toFixed(2)}%${ratio})`,
      );
    }
  }
  if (options.output) console.log(`\nWrote ${options.output}`);
}
