#!/usr/bin/env node
/**
 * Serialize and record the first-party Vitest benchmark inventory.
 *
 * Vitest's own JSON output contains timings, but not the host, thread policy,
 * Git state, or loaded-artifact identity required to compare two observations.
 * This wrapper owns those conditions and writes a single atomic report.
 */

import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync, unlinkSync } from 'node:fs';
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

function usage() {
  return `Usage: node --expose-gc benchmarks/run-vitest-benches.mjs [options]

Options:
  --threads <n|inherited>  Pin Rayon/BLAS thread variables (default: 1)
  --tier <native|wasm>     Requested ndarx tier (default: native)
  --filter <path>          Benchmark file or directory; repeatable
  --output <path>          Wrapped JSON report path
  --help                   Show this message

The inventory always uses \`vitest bench --run\`, one worker, and no file
parallelism. A custom filter replaces the default inventory and is recorded in
the report. Use --tier wasm only for a separate diagnostic observation.
`;
}

function valueAfter(args, index, flag) {
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`missing value after ${flag}`);
  return value;
}

function parseArgs(args) {
  const options = {
    threads: '1',
    tier: 'native',
    filters: [],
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
      options.filters.push(valueAfter(args, index, arg));
      index += 1;
    } else if (arg === '--output') {
      options.output = valueAfter(args, index, arg);
      index += 1;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (!options.help && options.threads !== 'inherited'
      && (!/^\d+$/.test(options.threads) || Number(options.threads) < 1)) {
    throw new Error(`--threads must be a positive integer or inherited (received ${options.threads})`);
  }
  if (!options.help && !['native', 'wasm'].includes(options.tier)) {
    throw new Error(`--tier must be native or wasm (received ${options.tier})`);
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

function vitestInvocation(options, rawOutputPath) {
  const filters = options.filters.length > 0 ? options.filters : DEFAULT_FILTERS;
  const args = [
    VITEST_ENTRY,
    'bench',
    '--run',
    '--no-file-parallelism',
    '--maxWorkers=1',
    '--outputJson', rawOutputPath,
    ...filters,
  ];
  if (options.filters.length === 0) {
    for (const exclude of DEFAULT_EXCLUDES) args.push('--exclude', exclude);
  }
  return { filters, args };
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
  recoverInterruptedComparisonOutput(outputPath);
  const attempt = beginComparisonOutputAttempt(outputPath, {
    suite: 'ndarx-vitest-benchmark-inventory',
    requestedTier: options.tier,
    thread,
  });
  const rawOutputPath = `${outputPath}.${process.pid}.${randomUUID()}.raw.json`;
  const { filters, args } = vitestInvocation(options, rawOutputPath);

  try {
    const child = spawnSync(process.execPath, [...process.execArgv, ...args], {
      cwd: ROOT,
      stdio: 'inherit',
      env: process.env,
      windowsHide: true,
    });
    if (child.status !== 0) {
      throw new Error(`Vitest benchmark exited with ${child.status ?? child.signal ?? 'an unknown failure'}`);
    }
    if (!existsSync(rawOutputPath)) {
      throw new Error('Vitest completed without its requested JSON output');
    }
    const vitest = JSON.parse(readFileSync(rawOutputPath, 'utf8'));
    const policy = {
      threadMode: thread.mode,
      threadPolicy: thread.policy,
      threadEnvironment: thread.environment,
      requestedTier: options.tier,
      runner: 'vitest bench --run --no-file-parallelism --maxWorkers=1',
      filters,
      excludes: options.filters.length === 0 ? DEFAULT_EXCLUDES : [],
    };
    const report = {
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
    commitComparisonOutput(attempt, `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`\nVitest benchmark report written to ${relative(ROOT, outputPath)}\n`);
  } catch (error) {
    failComparisonOutputAttempt(attempt, {
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  } finally {
    try {
      unlinkSync(rawOutputPath);
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
}

main().catch((error) => {
  console.error(`Vitest benchmark runner failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
