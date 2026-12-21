import { cpus, release, totalmem, type as osType } from 'node:os';
import { runBoundedCommand } from '../scripts/run-bounded-command.mjs';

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

export function captureBenchmarkThreadEnvironment(env = process.env) {
  return Object.fromEntries(
    BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, env[key] ?? 'unset']),
  );
}

async function rustcMetadata(commandRunner, env, signal) {
  const unavailable = { version: 'unavailable', host: 'unavailable' };
  try {
    const run = await commandRunner('rustc', ['--version', '--verbose'], {
      env, signal, timeout: 5000, stdio: 'pipe', maxBuffer: 64 * 1024,
    });
    if (run.status !== 0) return unavailable;
    const verbose = String(run.stdout || '');
    const releaseLine = /^release:[ \t]*([^\r\n]*)/m.exec(verbose)?.[1].trim();
    const hostLine = /^host:[ \t]*([^\r\n]*)/m.exec(verbose)?.[1].trim();
    const versionLine = /^rustc[ \t]+([^\r\n]*)/m.exec(verbose)?.[1].trim();
    return { version: releaseLine || versionLine || 'unavailable', host: hostLine || 'unavailable' };
  } catch (error) {
    // Optional metadata must not hide cancellation or a process that may still
    // be running while the benchmark continues.
    if (error?.cleanupComplete === false || ['ABORT_ERR', 'SIGINT', 'SIGTERM'].includes(error?.code)) throw error;
    return unavailable;
  }
}

export async function captureBenchmarkEnvironment({ tier, suite, policy }, {
  commandRunner = runBoundedCommand, env = process.env, signal,
} = {}) {
  // Snapshot before the asynchronous probe so declarations and its child
  // environment describe the same collector state.
  // rustc may be a rustup proxy. Optional metadata must never install the
  // pinned toolchain, even if the caller allows automatic installation.
  const collectorEnv = { ...env, RUSTUP_AUTO_INSTALL: '0' };
  const declarations = Object.fromEntries(
    ['CARGO_ENCODED_RUSTFLAGS', 'RUSTFLAGS', 'NDARX_BENCH_TARGET_FEATURES']
      .map((key) => [key, collectorEnv[key] ?? null]),
  );
  const scope = 'collector-process-v1';
  const cpu = cpus();
  const compiler = await rustcMetadata(commandRunner, collectorEnv, signal);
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
    // Keep the legacy compared string keys, but scope every value (including
    // explicit overrides) so old and new interpretations cannot compare equal.
    // Cargo configuration and the selected artifact's compiler are not probed.
    rustFlags: `${scope}: ${JSON.stringify({ CARGO_ENCODED_RUSTFLAGS: declarations.CARGO_ENCODED_RUSTFLAGS, RUSTFLAGS: declarations.RUSTFLAGS })}`,
    targetFeatures: `${scope}: NDARX_BENCH_TARGET_FEATURES=${JSON.stringify(declarations.NDARX_BENCH_TARGET_FEATURES)}; artifact features not observed`,
    compilerMetadata: { scope, artifactBuild: 'not-observed', declarations },
    threadEnvironment: captureBenchmarkThreadEnvironment(collectorEnv),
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
