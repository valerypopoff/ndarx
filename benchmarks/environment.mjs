import { cpus, release, totalmem, type as osType } from 'node:os';
import { spawnSync } from 'node:child_process';

export const BENCHMARK_BASELINE_SCHEMA = 2;
export const BENCHMARK_THREAD_ENV_KEYS = Object.freeze([
  'RAYON_NUM_THREADS',
  'OMP_NUM_THREADS',
  'MKL_NUM_THREADS',
  'OPENBLAS_NUM_THREADS',
  'NUMEXPR_NUM_THREADS',
  'VECLIB_MAXIMUM_THREADS',
  'BLIS_NUM_THREADS',
]);

export function captureBenchmarkThreadEnvironment() {
  return Object.fromEntries(
    BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, process.env[key] ?? 'unset']),
  );
}

function commandOutput(command, args) {
  const run = spawnSync(command, args, {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (run.status !== 0) return 'unavailable';
  return String(run.stdout || '').trim() || 'unavailable';
}

function rustcMetadata() {
  const verbose = commandOutput('rustc', ['--version', '--verbose']);
  const releaseLine = /^release:\s*(.+)$/m.exec(verbose)?.[1];
  const hostLine = /^host:\s*(.+)$/m.exec(verbose)?.[1];
  return {
    version: releaseLine || commandOutput('rustc', ['--version']),
    host: hostLine || 'unavailable',
  };
}

function targetFeatureDeclaration() {
  const explicit = String(process.env.NDARX_BENCH_TARGET_FEATURES || '').trim();
  if (explicit) return explicit;

  const rustflags = String(
    process.env.CARGO_ENCODED_RUSTFLAGS || process.env.RUSTFLAGS || '',
  ).trim();
  return rustflags || 'default compiler target features (no override declared)';
}

export function captureBenchmarkEnvironment({ tier, suite, policy }) {
  const cpu = cpus();
  const compiler = rustcMetadata();
  return {
    suite,
    platform: process.platform,
    arch: process.arch,
    os: `${osType()} ${release()}`,
    cpuModel: cpu[0]?.model?.trim() || 'unavailable',
    logicalCpuCount: cpu.length,
    totalMemoryBytes: totalmem(),
    node: process.version,
    v8: process.versions.v8,
    napi: process.versions.napi || 'unavailable',
    tier,
    rustc: compiler.version,
    rustHost: compiler.host,
    rustFlags: String(process.env.CARGO_ENCODED_RUSTFLAGS || process.env.RUSTFLAGS || '').trim() || 'none',
    targetFeatures: targetFeatureDeclaration(),
    threadEnvironment: captureBenchmarkThreadEnvironment(),
    policy,
  };
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function baselineMismatches(baseline, currentEnvironment) {
  const mismatches = [];
  if (baseline?.schemaVersion !== BENCHMARK_BASELINE_SCHEMA) {
    mismatches.push(
      `schemaVersion: baseline=${baseline?.schemaVersion ?? 'missing'}, current=${BENCHMARK_BASELINE_SCHEMA}`,
    );
  }

  const baselineEnvironment = baseline?.environment;
  if (!baselineEnvironment || typeof baselineEnvironment !== 'object') {
    mismatches.push('environment: baseline metadata is missing');
    return mismatches;
  }

  const exactFields = [
    'suite',
    'platform',
    'arch',
    'os',
    'cpuModel',
    'logicalCpuCount',
    'totalMemoryBytes',
    'node',
    'v8',
    'napi',
    'tier',
    'rustc',
    'rustHost',
    'rustFlags',
    'targetFeatures',
  ];

  for (const field of exactFields) {
    if (baselineEnvironment[field] !== currentEnvironment[field]) {
      mismatches.push(
        `${field}: baseline=${JSON.stringify(baselineEnvironment[field] ?? 'missing')}, ` +
        `current=${JSON.stringify(currentEnvironment[field])}`,
      );
    }
  }

  if (!sameJson(baselineEnvironment.threadEnvironment, currentEnvironment.threadEnvironment)) {
    mismatches.push(
      `threadEnvironment: baseline=${JSON.stringify(baselineEnvironment.threadEnvironment ?? 'missing')}, ` +
      `current=${JSON.stringify(currentEnvironment.threadEnvironment)}`,
    );
  }

  if (!sameJson(baselineEnvironment.policy, currentEnvironment.policy)) {
    mismatches.push(
      `policy: baseline=${JSON.stringify(baselineEnvironment.policy ?? 'missing')}, ` +
      `current=${JSON.stringify(currentEnvironment.policy)}`,
    );
  }

  return mismatches;
}
