import { BENCHMARK_BASELINE_SCHEMA, BENCHMARK_THREAD_ENV_KEYS, baselineMismatches } from './environment.mjs';

// This policy evaluates checkout diagnostics. It does not establish reviewed,
// retained-package evidence or independence of the reported observations.
export const REGRESSION_CASES = Object.freeze({
  add_1M: 'elementwise-allocation',
  sumAll_10M: 'reduction',
  matmul_256x256: 'matrix-multiplication',
  shape_access_cached: 'metadata-access',
  arange_1M: 'creation',
  index_take_1K_100K: 'indexing',
});

const FULL_SHA = /^[a-f0-9]{40}$/;
const OBSERVATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function requireNumber(value, label, { zero = false } = {}) {
  if (!Number.isFinite(value) || (zero ? value < 0 : value <= 0)) {
    throw new Error(`${label} must be a finite ${zero ? 'non-negative' : 'positive'} number`);
  }
}

export function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  // Avoid overflow when two individually finite throughputs are very large.
  return sorted.length % 2 ? sorted[mid] : sorted[mid - 1] / 2 + sorted[mid] / 2;
}

function madPercent(values, center = median(values)) {
  return median(values.map((value) => Math.abs(value / center - 1))) * 100;
}

export function summarizeRegressionRounds(rounds) {
  if (!Array.isArray(rounds) || rounds.length < 3) {
    throw new Error('regression measurements require at least three raw rounds');
  }
  for (const [index, round] of rounds.entries()) {
    requireNumber(round?.opsPerSec, `round ${index} throughput`);
    requireNumber(round?.meanMs, `round ${index} latency`);
  }
  const values = rounds.map((round) => round.opsPerSec);
  const scale = values.reduce((maximum, value) => Math.max(maximum, value), 0);
  const scaled = values.map((value) => value / scale);
  const mean = scaled.reduce((sum, value) => sum + value, 0) / scaled.length;
  const variance = scaled.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (scaled.length - 1);
  const opsPerSec = median(values);
  return {
    opsPerSec,
    meanMs: median(rounds.map((round) => round.meanMs)),
    rsdPct: Math.sqrt(variance) / mean * 100,
    madPct: madPercent(values, opsPerSec),
  };
}

function sameNumber(actual, expected) {
  return Number.isFinite(actual) && Number.isFinite(expected)
    && Math.abs(actual - expected) <= Math.max(Math.abs(actual), Math.abs(expected)) * 1e-10;
}

export function validateRegressionReport(report, label = 'report', { requireIdentity = false } = {}) {
  if (!object(report) || report.schemaVersion !== BENCHMARK_BASELINE_SCHEMA) {
    throw new Error(`${label} must be a schema-${BENCHMARK_BASELINE_SCHEMA} diagnostic report`);
  }
  if (!OBSERVATION_ID.test(report.observationId || '')) {
    throw new Error(`${label} is missing a unique observationId`);
  }
  if (!Number.isSafeInteger(report.samples) || report.samples < 3) {
    throw new Error(`${label} samples must be an integer of at least 3`);
  }
  const environment = report.environment;
  if (!object(environment) || !object(environment.policy)
    || environment.policy.samples !== report.samples) {
    throw new Error(`${label} environment policy samples must match report samples`);
  }
  if (environment.suite !== 'ndarx-regression-v2') throw new Error(`${label} has an invalid diagnostic suite`);
  for (const field of ['platform', 'arch', 'os', 'cpuModel', 'node', 'v8', 'napi', 'tier', 'rustc', 'rustHost', 'rustFlags', 'targetFeatures']) {
    if (typeof environment[field] !== 'string' || !environment[field].trim()) {
      throw new Error(`${label} environment ${field} is missing`);
    }
  }
  for (const field of ['logicalCpuCount', 'totalMemoryBytes']) {
    if (!Number.isSafeInteger(environment[field]) || environment[field] <= 0) {
      throw new Error(`${label} environment ${field} must be a positive integer`);
    }
  }
  if (!object(environment.threadEnvironment)
    || BENCHMARK_THREAD_ENV_KEYS.some((key) => typeof environment.threadEnvironment[key] !== 'string'
      || !environment.threadEnvironment[key])) {
    throw new Error(`${label} is missing benchmark thread environment`);
  }
  if (requireIdentity || environment.sourceArtifactMatch === true) {
    if (environment.tier !== 'native' || !FULL_SHA.test(environment.sourceRevision || '') || environment.worktreeDirty !== false) {
      throw new Error(`${label} requires a clean source revision identity`);
    }
    for (const field of ['nativeBuildIdentity', 'javascriptBuildIdentity']) {
      if (environment[field] !== environment.sourceRevision) {
        throw new Error(`${label} ${field} does not match its source revision`);
      }
    }
    if (environment.bindingMatchesJavaScript !== true || environment.sourceArtifactMatch !== true) {
      throw new Error(`${label} does not attest to matching source/native/JavaScript artifacts`);
    }
  }
  if (!object(report.results)
    || Object.keys(report.results).length !== Object.keys(REGRESSION_CASES).length) {
    throw new Error(`${label} must contain exactly the required regression cases`);
  }
  for (const [name, family] of Object.entries(REGRESSION_CASES)) {
    const row = report.results[name];
    if (row?.family !== family) throw new Error(`${label} ${name} workload family mismatch`);
    const measurement = row.ndarx;
    requireNumber(measurement?.opsPerSec, `${label} ${name} throughput`);
    requireNumber(measurement?.meanMs, `${label} ${name} latency`);
    requireNumber(measurement?.rsdPct, `${label} ${name} RSD`, { zero: true });
    if (measurement.madPct !== undefined) {
      requireNumber(measurement.madPct, `${label} ${name} MAD`, { zero: true });
    }
    if (measurement.rounds !== undefined) {
      if (!Array.isArray(measurement.rounds) || measurement.rounds.length !== report.samples) {
        throw new Error(`${label} ${name} raw round count does not match samples`);
      }
      const summary = summarizeRegressionRounds(measurement.rounds);
      for (const [metric, expected] of Object.entries(summary)) {
        if (!sameNumber(measurement[metric], expected)) {
          throw new Error(`${label} ${name} ${metric} does not match its raw rounds`);
        }
      }
    } else if (requireIdentity || environment.policy.rawRounds === true || measurement.madPct !== undefined) {
      throw new Error(`${label} ${name} is missing raw rounds required by the measurement policy`);
    }
  }
  return report;
}

function checkedPolicy({ threshold = 10, madThreshold = 5, rsdThreshold = 5, minimumCount = 1 } = {}) {
  requireNumber(threshold, 'regression threshold', { zero: true });
  if (threshold >= 100) throw new Error('regression threshold must be less than 100%');
  requireNumber(madThreshold, 'MAD threshold', { zero: true });
  requireNumber(rsdThreshold, 'RSD threshold', { zero: true });
  if (!Number.isSafeInteger(minimumCount) || minimumCount < 1) {
    throw new Error('minimum baseline count must be a positive integer');
  }
  return { threshold, madThreshold, rsdThreshold, minimumCount };
}

function instability(measurement, label, policy) {
  if (measurement.rsdPct > policy.rsdThreshold) {
    return `${label} within-run RSD ${measurement.rsdPct}% exceeds ${policy.rsdThreshold}%`;
  }
  if (measurement.madPct !== undefined && measurement.madPct > policy.madThreshold) {
    return `${label} within-run MAD ${measurement.madPct}% exceeds ${policy.madThreshold}%`;
  }
  return null;
}

export function preflightRegressionBaselines(records, environment, options = {}) {
  const policy = checkedPolicy(options);
  if (!Array.isArray(records) || records.length < policy.minimumCount) {
    throw new Error(`comparison requires at least ${policy.minimumCount} baseline(s)`);
  }
  const observationIds = new Set();
  let buildIdentity;
  for (const { baseline, baselinePath = 'baseline' } of records) {
    validateRegressionReport(baseline, baselinePath, options);
    const id = baseline.observationId.toLowerCase();
    if (observationIds.has(id)) throw new Error(`${baselinePath} repeats an observationId`);
    observationIds.add(id);
    const mismatch = baselineMismatches(baseline, environment);
    if (mismatch.length) throw new Error(`${baselinePath} is not comparable:\n  - ${mismatch.join('\n  - ')}`);
    const build = JSON.stringify([
      baseline.environment.sourceRevision,
      baseline.environment.nativeBuildIdentity,
      baseline.environment.javascriptBuildIdentity,
    ]);
    if (buildIdentity !== undefined && build !== buildIdentity) {
      throw new Error(`${baselinePath} was captured from a different source/native/JavaScript build than the other baselines`);
    }
    buildIdentity = build;
    for (const [name, row] of Object.entries(baseline.results)) {
      const problem = instability(row.ndarx, `${baselinePath} ${name}`, policy);
      if (problem) throw new Error(problem);
    }
  }
  for (const name of Object.keys(REGRESSION_CASES)) {
    const values = records.map(({ baseline }) => baseline.results[name].ndarx.opsPerSec);
    const mad = madPercent(values);
    if (!Number.isFinite(mad) || mad > policy.madThreshold) {
      throw new Error(`${name} across-baseline MAD ${mad}% exceeds ${policy.madThreshold}%`);
    }
  }
  return records;
}

export function evaluateRegression(candidate, records, options = {}) {
  const policy = checkedPolicy(options);
  validateRegressionReport(candidate, 'candidate', options);
  preflightRegressionBaselines(records, candidate.environment, options);
  if (records.some(({ baseline }) => baseline.observationId.toLowerCase() === candidate.observationId.toLowerCase())) {
    throw new Error('candidate repeats a baseline observationId');
  }
  const cases = Object.entries(REGRESSION_CASES).map(([name, family]) => {
    const measurement = candidate.results[name].ndarx;
    const baselineValues = records.map(({ baseline }) => baseline.results[name].ndarx.opsPerSec);
    const baselineMedian = median(baselineValues);
    const ratio = measurement.opsPerSec / baselineMedian;
    const reason = instability(measurement, `candidate ${name}`, policy);
    const status = reason || !Number.isFinite(ratio) ? 'UNSTABLE'
      : measurement.opsPerSec < baselineMedian * (1 - policy.threshold / 100) ? 'REGRESSED'
        : measurement.opsPerSec > baselineMedian * (1 + policy.threshold / 100) ? 'IMPROVED'
          : 'UNCHANGED';
    return {
      name, family, status, reason: reason ?? (!Number.isFinite(ratio) ? 'non-finite throughput ratio' : null),
      baselineMedian, candidateThroughput: measurement.opsPerSec,
      deltaPct: Number.isFinite(ratio) ? (ratio - 1) * 100 : null,
      baselineMadPct: madPercent(baselineValues, baselineMedian),
      candidateRsdPct: measurement.rsdPct,
      candidateMadPct: measurement.madPct ?? null,
    };
  });
  return {
    kind: 'checkout-diagnostic',
    policy,
    cases,
    exitCode: cases.some(({ status }) => status === 'UNSTABLE') ? 2
      : cases.some(({ status }) => status === 'REGRESSED') ? 1 : 0,
  };
}
