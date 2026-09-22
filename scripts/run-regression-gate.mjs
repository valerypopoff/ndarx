#!/usr/bin/env node

/**
 * Cross-platform launcher for the controlled regression gate.
 *
 * GitHub Actions runners may be Windows or Unix hosts. Keeping argument
 * construction in Node avoids shell-specific splitting and preserves baseline
 * paths as opaque values. The workflow supplies the accepted baseline list via
 * NDARX_BENCH_BASELINES as a comma-separated value.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { checkoutGitEnvironment } from './artifact-provenance.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const REGRESSION = resolve(ROOT, 'benchmarks', 'regression.mjs');
const BASELINE_ROOT = resolve(ROOT, 'benchmarks', 'baselines');
const BASELINE_ROOT_KEY = process.platform === 'win32' ? BASELINE_ROOT.toLowerCase() : BASELINE_ROOT;

function resolveBaselinePath(path) {
  return isAbsolute(path) ? resolve(path) : resolve(ROOT, path);
}

function positiveInteger(value, name, fallback) {
  const raw = value === undefined || value === '' ? String(fallback) : String(value);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return raw;
}

function nonNegativeNumber(value, name, fallback) {
  const raw = value === undefined || value === '' ? String(fallback) : String(value);
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${name} must be non-negative`);
  return raw;
}

function threadPolicy(value) {
  const raw = value === undefined || value === '' ? '1' : String(value);
  if (raw === 'inherited') return raw;
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < 1) {
    throw new Error('NDARX_BENCH_THREADS must be inherited or a positive safe integer');
  }
  return raw;
}

export function parseGateEnvironment(env = process.env) {
  const rawBaselines = String(env.NDARX_BENCH_BASELINES || '');
  const baselines = rawBaselines.split(',').map((path) => path.trim()).filter(Boolean);
  if (baselines.length === 0) {
    throw new Error('NDARX_BENCH_BASELINES must name at least one accepted baseline');
  }
  const baselineEntries = baselines.map((path) => {
    const resolved = resolveBaselinePath(path);
    return {
      path,
      resolved,
      key: process.platform === 'win32' ? resolved.toLowerCase() : resolved,
    };
  });
  if (new Set(baselineEntries.map((entry) => entry.key)).size !== baselineEntries.length) {
    throw new Error('NDARX_BENCH_BASELINES must contain distinct baseline paths');
  }
  for (const { resolved, key } of baselineEntries) {
    if (key !== BASELINE_ROOT_KEY && !key.startsWith(`${BASELINE_ROOT_KEY}${sep}`)) {
      throw new Error(`NDARX_BENCH_BASELINES paths must remain below ${BASELINE_ROOT}`);
    }
    const original = resolved;
    if (existsSync(original)) {
      const fileStat = lstatSync(original);
      if (fileStat.isSymbolicLink()) {
        throw new Error(`NDARX_BENCH_BASELINES path must be a regular tracked file, not a symlink: ${original}`);
      }
      if (!fileStat.isFile()) {
        throw new Error(`NDARX_BENCH_BASELINES path must be a regular file: ${original}`);
      }
      let real;
      try {
        real = realpathSync.native(original);
      } catch {
        throw new Error(`NDARX_BENCH_BASELINES path cannot be resolved: ${original}`);
      }
      const realKey = process.platform === 'win32' ? real.toLowerCase() : real;
      if (realKey !== BASELINE_ROOT_KEY && !realKey.startsWith(`${BASELINE_ROOT_KEY}${sep}`)) {
        throw new Error(`NDARX_BENCH_BASELINES path resolves outside ${BASELINE_ROOT}`);
      }
      const repositoryPath = relative(ROOT, original).replaceAll(sep, '/');
      const tracked = spawnSync('git', ['ls-files', '--error-unmatch', '--', repositoryPath], {
        cwd: ROOT,
        env: checkoutGitEnvironment(),
        encoding: 'utf8',
        windowsHide: true,
        timeout: 30_000,
      });
      if (tracked.status !== 0) {
        throw new Error(`NDARX_BENCH_BASELINES path must be tracked and reviewed: ${original}`);
      }
    }
  }
  return {
    baselines,
    samples: positiveInteger(env.NDARX_BENCH_SAMPLES, 'NDARX_BENCH_SAMPLES', 3),
    threshold: nonNegativeNumber(env.NDARX_BENCH_THRESHOLD, 'NDARX_BENCH_THRESHOLD', 10),
    madThreshold: nonNegativeNumber(env.NDARX_BENCH_MAD_THRESHOLD, 'NDARX_BENCH_MAD_THRESHOLD', 5),
    baselineCount: positiveInteger(
      env.NDARX_BENCH_BASELINE_COUNT,
      'NDARX_BENCH_BASELINE_COUNT',
      3,
    ),
    threads: threadPolicy(env.NDARX_BENCH_THREADS),
  };
}

export function runGate(env = process.env, runner = spawnSync) {
  const options = parseGateEnvironment(env);
  if (options.baselines.length < Number(options.baselineCount)) {
    throw new Error(
      `NDARX_BENCH_BASELINES provides ${options.baselines.length} path(s), `
      + `but NDARX_BENCH_BASELINE_COUNT requires ${options.baselineCount}`,
    );
  }
  const args = [
    REGRESSION,
    '--gate',
    '--samples', options.samples,
    '--threshold', options.threshold,
    '--mad-threshold', options.madThreshold,
    '--gate-baseline-count', options.baselineCount,
    '--threads', options.threads,
  ];
  for (const baseline of options.baselines) args.push('--baseline', baseline);
  const result = runner(process.execPath, args, {
    cwd: ROOT,
    env,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = runGate();
  } catch (error) {
    console.error(`Regression gate launcher failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
