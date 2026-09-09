#!/usr/bin/env node
/**
 * Serialize and record the first-party Vitest benchmark inventory.
 *
 * Vitest's own JSON output contains timings, but not the host, thread policy,
 * Git state, or loaded-artifact identity required to compare two observations.
 * This wrapper owns those conditions and writes a single atomic report.
 */

import { createHash, randomUUID } from 'node:crypto';
import { constants, copyFileSync, existsSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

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

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const VITEST_ENTRY = join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');
const DEFAULT_OUTPUT = join(HERE, 'reports', 'current-vitest.json');
const DEFAULT_FILTERS = Object.freeze(['benchmarks/']);
const DEFAULT_EXCLUDES = Object.freeze(['benchmarks/vs-alternatives.bench.ts']);
const ALWAYS_EXCLUDES = Object.freeze(['benchmarks/reports/**']);

function usage() {
  return `Usage: node --expose-gc benchmarks/run-vitest-benches.mjs [options]

Options:
  --threads <n|inherited>  Pin Rayon/BLAS thread variables (default: 1)
  --tier <native|wasm>     Requested ndarx tier (default: native)
  --filter <path>          Benchmark file or directory; repeatable
  --name <regex>           Benchmark name pattern; requires an explicit --filter
  --output <path>          Wrapped JSON report path
  --help                   Show this message

The inventory always uses \`vitest bench --run\`, one worker, and no file
parallelism. A custom filter replaces the default inventory and is recorded in
the report. --name is a single JavaScript regex, matched against Vitest's full
benchmark name; it does not prevent selected files' module-level setup. Use a
distinct --output for localized runs and --tier wasm for Wasm diagnostics.
Archived reports/source snapshots are always excluded, even with custom filters.
`;
}

function valueAfter(args, index, flag) {
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`missing value after ${flag}`);
  return value;
}

export function parseArgs(args) {
  const options = {
    threads: '1',
    tier: 'native',
    filters: [],
    name: null,
    output: DEFAULT_OUTPUT,
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--threads') {
      options.threads = valueAfter(args, index, arg);
      index += 1;
    } else if (arg === '--tier') {
      options.tier = valueAfter(args, index, arg);
      index += 1;
    } else if (arg === '--filter') {
      const filter = valueAfter(args, index, arg);
      if (!filter.trim() || filter.startsWith('-')) {
        throw new Error('--filter must be a nonempty path that does not start with a dash');
      }
      options.filters.push(filter);
      index += 1;
    } else if (arg === '--name') {
      if (options.name !== null) throw new Error('--name may be specified only once');
      options.name = valueAfter(args, index, arg);
      if (!options.name.trim()) throw new Error('--name must be a nonempty regular expression');
      try {
        new RegExp(options.name);
      } catch {
        throw new Error('--name must be a valid JavaScript regular expression');
      }
      index += 1;
    } else if (arg === '--output') {
      options.output = valueAfter(args, index, arg);
      index += 1;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (!options.help && options.threads !== 'inherited'
      && (!/^\d+$/.test(options.threads) || !Number.isSafeInteger(Number(options.threads))
        || Number(options.threads) < 1)) {
    throw new Error(`--threads must be a positive integer or inherited (received ${options.threads})`);
  }
  if (!options.help && !['native', 'wasm'].includes(options.tier)) {
    throw new Error(`--tier must be native or wasm (received ${options.tier})`);
  }
  if (!options.help && options.name !== null && options.filters.length === 0) {
    throw new Error('--name requires an explicit --filter to bound the loaded benchmark inventory');
  }
  return options;
}

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true,
    ...options,
  });
}

function commandOutput(command, args) {
  const result = run(command, args);
  return result.status === 0 ? String(result.stdout || '').trim() : 'unavailable';
}

function gitSource() {
  const revision = commandOutput('git', ['rev-parse', 'HEAD']);
  const status = commandOutput('git', ['status', '--porcelain=v1']);
  return {
    gitRevision: revision || 'unavailable',
    worktreeDirty: status !== 'unavailable' && status.length > 0,
  };
}

function fingerprint(path) {
  const absolutePath = resolve(path);
  if (!existsSync(absolutePath)) {
    return { path: relative(ROOT, absolutePath).replaceAll('\\', '/'), status: 'missing' };
  }
  const stat = statSync(absolutePath);
  return {
    path: relative(ROOT, absolutePath).replaceAll('\\', '/'),
    status: 'present',
    sha256: createHash('sha256').update(readFileSync(absolutePath)).digest('hex'),
    sizeBytes: stat.size,
    modifiedAt: stat.mtime.toISOString(),
  };
}

async function preflightTier(tier) {
  if (tier === 'wasm') process.env.NDARX_FORCE_WASM = '1';
  else delete process.env.NDARX_FORCE_WASM;
  const distEntry = join(ROOT, 'dist', 'index.js');
  if (!existsSync(distEntry)) {
    throw new Error(`missing ${relative(ROOT, distEntry)}; run npm run build:ts first`);
  }
  const ndarx = await import(`${pathToFileURL(distEntry).href}?vitest-bench-preflight=${randomUUID()}`);
  if (ndarx.tier !== tier) {
    throw new Error(`requested ${tier} tier but the current artifacts loaded ${ndarx.tier}`);
  }
  return ndarx.showRuntime?.() ?? { backend: { tier: ndarx.tier } };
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

export function vitestInvocation(options, rawOutputPath) {
  const filters = options.filters.length > 0 ? options.filters : DEFAULT_FILTERS;
  const excludes = [...ALWAYS_EXCLUDES, ...(options.filters.length === 0 ? DEFAULT_EXCLUDES : [])];
  const nameFilter = options.name ?? null;
  const args = [
    VITEST_ENTRY,
    'bench',
    '--run',
    '--no-file-parallelism',
    '--maxWorkers=1',
    '--outputJson', rawOutputPath,
    ...filters,
  ];
  for (const exclude of excludes) args.push('--exclude', exclude);
  if (nameFilter !== null) args.push(`--testNamePattern=${nameFilter}`);
  return { filters, excludes, nameFilter, args };
}

// Vitest's benchmark reporter emits files[].groups[].benchmarks[] and omits
// skipped tasks. Do not publish an empty selection as a successful observation.
export function validateVitestMeasurements(report) {
  if (!Array.isArray(report?.files)) throw new Error('invalid Vitest benchmark files');
  let count = 0;
  for (const file of report.files) {
    if (!Array.isArray(file?.groups)) throw new Error('invalid Vitest benchmark groups');
    for (const group of file.groups) {
      if (!Array.isArray(group?.benchmarks)) throw new Error('invalid Vitest benchmark measurements');
      for (const benchmark of group.benchmarks) {
        if (!Number.isFinite(benchmark?.hz) || benchmark.hz <= 0
            || !Number.isSafeInteger(benchmark.sampleCount) || benchmark.sampleCount < 1) {
          throw new Error('Vitest benchmark did not contain a completed positive measurement');
        }
        count += 1;
      }
    }
  }
  if (count === 0) throw new Error('Vitest completed without any measured benchmarks; check --filter and --name');
  return count;
}

// Keep the real child/read/validate/publish lifecycle in one testable owner.
// A failed observation is evidence: retain its raw bytes and selector metadata.
export async function recordVitestObservation({ outputPath, rawOutputPath, details, runChild, wrapReport }) {
  const previousMarker = `${resolve(outputPath)}.in-progress.json`;
  if (existsSync(previousMarker)) {
    // Preserve exact prior marker bytes (including malformed/interrupted ones)
    // before shared recovery replaces them. The new raw path is attempt-unique.
    copyFileSync(previousMarker, `${rawOutputPath}.previous-attempt.json`, constants.COPYFILE_EXCL);
  }
  recoverInterruptedComparisonOutput(outputPath);
  const attempt = beginComparisonOutputAttempt(outputPath, { ...details, rawOutputPath });
  try {
    const child = runChild();
    if (child.error) throw new Error(`Vitest benchmark failed to start: ${child.error.message}`);
    if (child.status !== 0) {
      throw new Error(`Vitest benchmark exited with ${child.status ?? child.signal ?? 'an unknown failure'}`);
    }
    if (!existsSync(rawOutputPath)) {
      throw new Error('Vitest completed without its requested JSON output');
    }
    const vitest = JSON.parse(readFileSync(rawOutputPath, 'utf8'));
    validateVitestMeasurements(vitest);
    const report = await wrapReport(vitest);
    commitComparisonOutput(attempt, `${JSON.stringify(report, null, 2)}\n`);
  } catch (error) {
    failComparisonOutputAttempt(attempt, {
      ...details,
      rawOutputPath: existsSync(rawOutputPath) ? rawOutputPath : null,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
  // Publication has committed. Cleanup trouble must not relabel that completed
  // report as failed or remove it; leaving the redundant raw file is harmless.
  try {
    unlinkSync(rawOutputPath);
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      process.stderr.write(`Vitest report published, but raw cleanup failed for ${rawOutputPath}: ${error.message}\n`);
    }
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }
  if (!existsSync(VITEST_ENTRY)) {
    throw new Error('Vitest is not installed; run npm ci first');
  }

  const thread = applyThreadPolicy(options.threads);
  const runtime = await preflightTier(options.tier);
  const outputPath = resolve(ROOT, options.output);
  const rawOutputPath = `${outputPath}.${process.pid}.${randomUUID()}.raw.json`;
  const { filters, excludes, nameFilter, args } = vitestInvocation(options, rawOutputPath);
  const details = {
    suite: 'ndarx-vitest-benchmark-inventory',
    requestedTier: options.tier,
    thread,
    filters,
    excludes,
    nameFilter,
  };

  await recordVitestObservation({
    outputPath,
    rawOutputPath,
    details,
    runChild: () => spawnSync(process.execPath, [...process.execArgv, ...args], {
      cwd: ROOT,
      stdio: 'inherit',
      env: process.env,
      windowsHide: true,
    }),
    wrapReport: async (vitest) => {
      const policy = {
        threadMode: thread.mode,
        threadPolicy: thread.policy,
        threadEnvironment: thread.environment,
        requestedTier: options.tier,
        runner: 'vitest bench --run --no-file-parallelism --maxWorkers=1',
        filters,
        excludes,
        nameFilter,
      };
      return {
        schemaVersion: 1,
        suite: 'ndarx-vitest-benchmark-inventory',
        generatedAt: new Date().toISOString(),
        source: gitSource(),
        environment: await captureBenchmarkEnvironment({
          tier: runtime.backend?.tier ?? options.tier,
          suite: 'ndarx-vitest-benchmark-inventory',
          policy,
        }),
        runtime,
        artifacts: [
          ...(runtime.platform?.target
            ? [fingerprint(join(ROOT, `ndarx.${runtime.platform.target}.node`))]
            : []),
          fingerprint(join(ROOT, 'dist', 'index.js')),
          fingerprint(join(ROOT, 'dist', 'experimental.js')),
          fingerprint(join(ROOT, 'wasm-dist', 'ndarx_wasm_bg.wasm')),
        ],
        vitest,
      };
    },
  });
  process.stdout.write(`\nVitest benchmark report written to ${relative(ROOT, outputPath)}\n`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(`Vitest benchmark runner failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
