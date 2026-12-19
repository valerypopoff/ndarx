/** Shared schema-4 alpha RSS payload contract; no protected budgets or stability are inferred. */
import { isDeepStrictEqual } from 'node:util';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';

export const MEMORY_REPORT_SCHEMA = 4;
export const MEMORY_REPORT_SUITE = 'ndarx-alpha-memory-contract';
export const MEMORY_WORKLOAD = Object.freeze({ arrayElements: 131_072, heldArrays: 24, repeatIterations: 200 });
export const MEMORY_LIMITS_BYTES = Object.freeze({ maxPeakGrowth: 256 * 1024 * 1024, maxSteadyGrowth: 96 * 1024 * 1024 });
export const MEMORY_GC_TURNS = 4;
export const MEMORY_WARMUP_ITERATIONS = 12;
export const MEMORY_REPEAT_BATCHES = 20;
export const MEMORY_MEASUREMENT_POLICY = Object.freeze({
  garbageCollection: 'four GC plus setImmediate turns before each retained RSS observation',
  peakMeasurement: 'sampled process RSS during bounded held and repeated supported workloads',
});

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
const positiveSafeInteger = (value) => Number.isSafeInteger(value) && value > 0;
const nonNegativeSafeInteger = (value) => Number.isSafeInteger(value) && value >= 0;
const exactFields = (value, names) => record(value)
  && isDeepStrictEqual(Object.keys(value).sort(), [...names].sort());
const threadEnvironment = (value) => exactFields(value, BENCHMARK_THREAD_ENV_KEYS)
  && Object.values(value).every((entry) => typeof entry === 'string');

function rssErrors(rss) {
  if (!exactFields(rss, ['baseline', 'peak', 'afterGc', 'peakGrowth', 'steadyGrowth'])
    || ![rss.baseline, rss.peak, rss.afterGc].every(positiveSafeInteger)
    || !nonNegativeSafeInteger(rss.peakGrowth)
    || !Number.isSafeInteger(rss.steadyGrowth)) {
    return ['RSS observations must be safe integers and sampled values non-negative; absolute RSS snapshots must be positive'];
  }
  const errors = [];
  if (rss.peak < rss.baseline || rss.peakGrowth !== rss.peak - rss.baseline) {
    errors.push('sampled peak growth is inconsistent');
  }
  if (rss.steadyGrowth !== rss.afterGc - rss.baseline) errors.push('steady growth is inconsistent');
  // Final post-GC RSS is a separate observation, outside the sampled-peak window.
  // It may exceed the sampled peak or fall below the initial baseline.
  return errors;
}

export function deriveMemoryHealth(rss) {
  const errors = rssErrors(rss);
  if (errors.length) throw new Error(errors.join('; '));
  const peakGrowthWithinLimit = rss.peakGrowth <= MEMORY_LIMITS_BYTES.maxPeakGrowth;
  const steadyGrowthWithinLimit = rss.steadyGrowth <= MEMORY_LIMITS_BYTES.maxSteadyGrowth;
  return {
    status: peakGrowthWithinLimit && steadyGrowthWithinLimit ? 'pass' : 'fail',
    peakGrowthWithinLimit,
    steadyGrowthWithinLimit,
  };
}

/** Validate emitted payload/health only; retained artifacts, fixed threads and candidate ownership belong to the caller. */
export function validateMemoryEvidenceReport(report) {
  if (!record(report) || report.schemaVersion !== MEMORY_REPORT_SCHEMA || report.suite !== MEMORY_REPORT_SUITE) {
    return ['report schema or suite is invalid'];
  }
  const errors = [];
  const time = typeof report.generatedAt === 'string' ? Date.parse(report.generatedAt) : NaN;
  if (!Number.isFinite(time) || new Date(time).toISOString() !== report.generatedAt) {
    errors.push('generatedAt must be a canonical ISO timestamp');
  }
  if (!exactFields(report.packageIdentity, ['name', 'version']) || report.packageIdentity.name !== 'ndarx'
    || !nonempty(report.packageIdentity.version) || report.packageVersion !== report.packageIdentity.version) {
    errors.push('packageVersion must match the ndarx package identity');
  }
  if (!isDeepStrictEqual(report.artifactProvenance?.packageIdentity, report.packageIdentity)) {
    errors.push('artifact package identity must match the reported package identity');
  }
  const environment = report.environment;
  if (!nonempty(report.node) || environment?.node !== report.node) errors.push('Node version must match the captured environment');
  if (!['native', 'wasm'].includes(report.backend) || environment?.tier !== report.backend) {
    errors.push('backend must match the captured native or Wasm tier');
  }
  if (environment?.suite !== MEMORY_REPORT_SUITE) errors.push('environment suite must match the memory report');
  if (!isDeepStrictEqual(report.workload, MEMORY_WORKLOAD)) errors.push('workload must match the complete alpha memory workload');
  const policy = environment?.policy;
  if (!exactFields(policy, [...Object.keys(MEMORY_MEASUREMENT_POLICY), 'threadEnvironment'])
    || Object.entries(MEMORY_MEASUREMENT_POLICY).some(([key, value]) => policy[key] !== value)) {
    errors.push('GC and sampled-RSS measurement policy must match the alpha contract');
  }
  if (!threadEnvironment(environment?.threadEnvironment) || !threadEnvironment(policy?.threadEnvironment)
    || !isDeepStrictEqual(environment.threadEnvironment, policy.threadEnvironment)) {
    errors.push('numeric thread environment must be complete and match the measurement policy');
  }
  const numericErrors = rssErrors(report.rssBytes);
  errors.push(...numericErrors);
  if (numericErrors.length === 0) {
    const expectedHealth = deriveMemoryHealth(report.rssBytes);
    if (expectedHealth.status !== 'pass') errors.push('sampled RSS growth exceeds the alpha memory policy');
    if (!isDeepStrictEqual(report.health, expectedHealth)) errors.push('health outcome is not derived from the sampled RSS observations');
  }
  if (!isDeepStrictEqual(report.limitsBytes, MEMORY_LIMITS_BYTES)) errors.push('alpha memory limits are not the approved policy');
  if (report.allocationFailureCode !== 'NDARX_E_VALUE') errors.push('allocation limit rejection is missing');
  return errors;
}
