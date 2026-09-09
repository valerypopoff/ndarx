#!/usr/bin/env node
/**
 * Evaluate the bounded current-NumPy alpha scorecard.
 *
 * This is deliberately separate from protected-baseline evaluation. It proves
 * only that one retained, stable-root package cleared the documented local
 * floor in three fresh observations; it cannot establish host control,
 * independent review, or release acceptance.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import {
  summarizeComparisonRounds,
  validateComparisonEvidenceReport,
} from './comparison-schema.mjs';
import {
  beginComparisonOutputAttempt,
  commitComparisonOutput,
  failComparisonOutputAttempt,
} from './comparison-output.mjs';
import { readReport } from './compare-local-reports.mjs';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const CURRENT_MANIFEST_PATH = resolve(HERE, 'comparison-cases-current.json');
const CURRENT_MANIFEST_SHA256 = createHash('sha256').update(readFileSync(CURRENT_MANIFEST_PATH)).digest('hex');
const CURRENT_CASE_IDS = Object.freeze(JSON.parse(readFileSync(CURRENT_MANIFEST_PATH, 'utf8')).cases.map((entry) => entry.id));
const MAXIMUM_MAD_PERCENT = 5;
const MAXIMUM_RANGE_PERCENT = 10;
const MINIMUM_NUMPY_RATIO = 0.8;
const REPORT_COUNT = 3;

function reportIdentity(report) {
  const source = report.source;
  return {
    sourceRevision: source.gitRevision,
    packageIdentity: source.packageIdentity,
    nativeArtifact: {
      sha256: source.nativeArtifact.sha256,
      sizeBytes: source.nativeArtifact.sizeBytes,
    },
    javascriptClosure: source.loadedJavaScriptClosure,
    runtimeIdentity: source.runtimeIdentity,
    releaseProvenance: {
      sha256: source.releaseProvenance.sha256,
      manifestSha256: source.releaseProvenance.manifestSha256,
      archives: source.releaseProvenance.archives.map(({ name, file, sha256 }) => ({ name, file, sha256 })),
    },
  };
}

function requireComparableCondition(report, index) {
  const prefix = `report ${index + 1}`;
  const source = report.source;
  const environment = report.environment;
  const numpy = report.numpyEnvironment;
  const releaseProvenance = source?.releaseProvenance;
  if (!releaseProvenance || !Array.isArray(releaseProvenance.archives)
      || releaseProvenance.archives.length < 2
      || releaseProvenance.archives.some((archive) => (
        typeof archive?.name !== 'string' || archive.name.trim() === ''
        || typeof archive.file !== 'string' || archive.file.trim() === ''
      ))) {
    throw new Error(`${prefix} must record complete retained-release archive provenance`);
  }
  const archiveNames = releaseProvenance.archives.map((archive) => archive.name);
  const archiveFiles = releaseProvenance.archives.map((archive) => archive.file);
  if (new Set(archiveNames).size !== archiveNames.length
      || new Set(archiveFiles).size !== archiveFiles.length
      || archiveNames.filter((name) => name === source.packageIdentity?.name).length !== 1
      || !archiveNames.some((name) => name !== source.packageIdentity?.name)) {
    throw new Error(`${prefix} must bind one root and one distinct platform archive`);
  }
  const requiredEnvironmentStrings = [
    'platform', 'arch', 'os', 'cpuModel', 'node', 'v8', 'napi', 'tier', 'rustc',
    'rustHost', 'rustFlags', 'targetFeatures', 'ndarxTier', 'threadMode', 'threadPolicy',
  ];
  const missingEnvironmentStrings = requiredEnvironmentStrings.filter((field) => (
    typeof environment?.[field] !== 'string' || environment[field].trim() === ''
  ));
  if (missingEnvironmentStrings.length > 0) {
    throw new Error(`${prefix} must record every comparable environment field: ${missingEnvironmentStrings.join(', ')}`);
  }
  for (const field of ['logicalCpuCount', 'totalMemoryBytes']) {
    if (!Number.isSafeInteger(environment[field]) || environment[field] <= 0) {
      throw new Error(`${prefix} must record a positive comparable environment.${field}`);
    }
  }
  if (!environment.ndarxLinalgBackends || typeof environment.ndarxLinalgBackends !== 'object'
      || Array.isArray(environment.ndarxLinalgBackends)
      || !environment.threadEnvironment || typeof environment.threadEnvironment !== 'object'
      || Array.isArray(environment.threadEnvironment)
      || !environment.dependencies || typeof environment.dependencies !== 'object'
      || Array.isArray(environment.dependencies)) {
    throw new Error(`${prefix} must record comparable backend, thread, and dependency conditions`);
  }
  if (BENCHMARK_THREAD_ENV_KEYS.some((key) => environment.threadEnvironment[key] !== '1')) {
    throw new Error(`${prefix} must record every Node thread override fixed to one`);
  }
  const requiredNumpyStrings = [
    'python', 'pythonImplementation', 'platform', 'machine', 'processor', 'numpy',
    'threadpoolctl', 'threadMode', 'threadPolicy',
  ];
  const missingNumpyStrings = requiredNumpyStrings.filter((field) => (
    typeof numpy?.[field] !== 'string' || numpy[field].trim() === ''
  ));
  if (missingNumpyStrings.length > 0) {
    throw new Error(`${prefix} must record every comparable NumPy field: ${missingNumpyStrings.join(', ')}`);
  }
  if (!numpy.numpyConfig || typeof numpy.numpyConfig !== 'object' || Array.isArray(numpy.numpyConfig)
      || !numpy.threadEnvironment || typeof numpy.threadEnvironment !== 'object'
      || Array.isArray(numpy.threadEnvironment)
      || !Array.isArray(numpy.threadPools)
      || numpy.threadPools.some((pool) => !pool || typeof pool !== 'object' || Array.isArray(pool))) {
    throw new Error(`${prefix} must record comparable NumPy configuration, threads, and pools`);
  }
  if (BENCHMARK_THREAD_ENV_KEYS.some((key) => numpy.threadEnvironment[key] !== '1')) {
    throw new Error(`${prefix} must record every NumPy thread override fixed to one`);
  }
}

function executionCondition(report) {
  const environment = report.environment;
  const numpy = report.numpyEnvironment;
  const environmentFields = [
    'platform', 'arch', 'os', 'cpuModel', 'logicalCpuCount', 'totalMemoryBytes',
    'node', 'v8', 'napi', 'tier', 'rustc',
    'rustHost', 'rustFlags', 'targetFeatures', 'ndarxTier', 'ndarxLinalgBackends',
    'threadMode', 'threadPolicy', 'threadEnvironment', 'dependencies',
  ];
  const numpyFields = [
    'python', 'pythonImplementation', 'platform', 'machine', 'processor', 'numpy',
    'threadpoolctl', 'threadMode', 'threadPolicy', 'threadEnvironment', 'numpyConfig',
  ];
  return {
    environment: Object.fromEntries(environmentFields.map((field) => [field, environment[field]])),
    numpy: Object.fromEntries(numpyFields.map((field) => [field, numpy[field]])),
    numpyPools: numpy.threadPools.map(({ filepath, ...pool }) => pool),
    methodology: report.methodology,
  };
}

function rangePercent(values, median) {
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  return (maximum - minimum) / median * 100;
}

function measurement(report, caseId, key) {
  const benchmarkCase = report.cases.find((entry) => entry.id === caseId);
  const result = benchmarkCase?.measurements.find((entry) => `${entry.library}/${entry.apiSurface}` === key);
  if (!result) throw new Error(`${caseId}: required ${key} measurement is missing`);
  return summarizeComparisonRounds(result.statistics.roundHz);
}

function assertReportContract(report, index) {
  const prefix = `report ${index + 1}`;
  const schemaErrors = validateComparisonEvidenceReport(report, {
    requireCurrentLifecycle: true,
    expectedNumpyVersion: '2.5.3',
  });
  if (schemaErrors.length > 0) throw new Error(`${prefix} is invalid: ${schemaErrors.join('; ')}`);
  requireComparableCondition(report, index);
  if (report.source.worktreeDirty || report.source.packageMode !== 'retained-package'
      || report.source.sourceArtifactMatch !== 'established') {
    throw new Error(`${prefix} must be a clean retained package with an established source/artifact match`);
  }
  if (report.claimEligibility.eligible || !isDeepStrictEqual(report.claimEligibility.reasons, ['custom-manifest'])) {
    throw new Error(`${prefix} may be ineligible only because it uses the bounded current-alpha manifest`);
  }
  const { selection, environment, numpyEnvironment } = report;
  if (selection.manifestSha256 !== CURRENT_MANIFEST_SHA256
      || selection.manifestKind !== 'custom'
      || selection.caseSet !== 'full'
      || selection.runMode !== 'full'
      || selection.numpyIncluded !== true
      || !isDeepStrictEqual(selection.selectedCaseIds, CURRENT_CASE_IDS)) {
    throw new Error(`${prefix} does not use the complete current-alpha scorecard manifest`);
  }
  if (environment.threadMode !== '1' || environment.threadPolicy !== 'fixed:1'
      || numpyEnvironment.threadMode !== '1' || numpyEnvironment.threadPolicy !== 'fixed:1') {
    throw new Error(`${prefix} must use the fixed-one-thread policy`);
  }
  const timestamp = Date.parse(report.generatedAt);
  if (Number.isNaN(timestamp)) throw new Error(`${prefix} has an invalid generatedAt timestamp`);
}

/**
 * Evaluate exactly three current-policy reports. Throws for malformed or
 * incomparable evidence; a valid but below-floor scorecard returns `fail`.
 */
export function evaluateCurrentAlphaPerformanceFloor(reports) {
  if (!Array.isArray(reports) || reports.length !== REPORT_COUNT) {
    throw new Error(`current-alpha floor requires exactly ${REPORT_COUNT} reports`);
  }
  reports.forEach(assertReportContract);
  if (new Set(reports.map((report) => report.generatedAt)).size !== reports.length) {
    throw new Error('reports must have distinct completion timestamps');
  }
  const identity = reportIdentity(reports[0]);
  const condition = executionCondition(reports[0]);
  for (const report of reports.slice(1)) {
    if (!isDeepStrictEqual(reportIdentity(report), identity)) {
      throw new Error('reports do not measure one exact retained source/artifact identity');
    }
    if (!isDeepStrictEqual(executionCondition(report), condition)) {
      throw new Error('reports have different host, runtime, thread, or measurement conditions');
    }
  }

  const rows = CURRENT_CASE_IDS.map((caseId) => {
    const observations = reports.map((report) => {
      const ndarx = measurement(report, caseId, 'ndarx/stable');
      const numpy = measurement(report, caseId, 'NumPy/not-applicable');
      const ratio = ndarx.medianHz / numpy.medianHz;
      if (!Number.isFinite(ratio) || ratio <= 0) throw new Error(`${caseId}: invalid ndarx/NumPy ratio`);
      return { generatedAt: report.generatedAt, ndarx, numpy, ratio };
    });
    const ndarxHz = observations.map((entry) => entry.ndarx.medianHz);
    const numpyHz = observations.map((entry) => entry.numpy.medianHz);
    const ratios = observations.map((entry) => entry.ratio);
    const ndarx = summarizeComparisonRounds(ndarxHz);
    const numpy = summarizeComparisonRounds(numpyHz);
    const ratio = summarizeComparisonRounds(ratios);
    const failures = [];
    for (const [run, observation] of observations.entries()) {
      if (observation.ndarx.madPercent > MAXIMUM_MAD_PERCENT
          || observation.numpy.madPercent > MAXIMUM_MAD_PERCENT) {
        failures.push(`run-${run + 1}-within-run-mad`);
      }
      if (observation.ratio < MINIMUM_NUMPY_RATIO) failures.push(`run-${run + 1}-below-floor`);
    }
    if (ndarx.madPercent > MAXIMUM_MAD_PERCENT || numpy.madPercent > MAXIMUM_MAD_PERCENT
        || ratio.madPercent > MAXIMUM_MAD_PERCENT) failures.push('aggregate-mad');
    if (rangePercent(ndarxHz, ndarx.medianHz) > MAXIMUM_RANGE_PERCENT
        || rangePercent(numpyHz, numpy.medianHz) > MAXIMUM_RANGE_PERCENT
        || rangePercent(ratios, ratio.medianHz) > MAXIMUM_RANGE_PERCENT) failures.push('aggregate-range');
    if (ratio.medianHz < MINIMUM_NUMPY_RATIO) failures.push('aggregate-below-floor');
    return {
      caseId,
      status: failures.length === 0 ? 'pass' : 'fail',
      failures,
      ndarx: { ...ndarx, rangePercent: rangePercent(ndarxHz, ndarx.medianHz) },
      numpy: { ...numpy, rangePercent: rangePercent(numpyHz, numpy.medianHz) },
      ndarxToNumpy: { ...ratio, rangePercent: rangePercent(ratios, ratio.medianHz) },
      observations,
    };
  });
  return {
    schemaVersion: 1,
    suite: 'ndarx-current-alpha-performance-floor',
    generatedAt: new Date().toISOString(),
    acceptanceEstablished: false,
    claimEligibility: {
      eligible: false,
      reasons: ['bounded-current-alpha-scorecard', 'physical-host-control-and-independent-review-not-established'],
    },
    policy: {
      manifestSha256: CURRENT_MANIFEST_SHA256,
      numpyVersion: '2.5.3',
      requiredReports: REPORT_COUNT,
      threadPolicy: 'fixed:1',
      minimumNdarxToNumpyRatio: MINIMUM_NUMPY_RATIO,
      maximumWithinAndAggregateMadPercent: MAXIMUM_MAD_PERCENT,
      maximumAggregateRangePercent: MAXIMUM_RANGE_PERCENT,
      statistic: 'per-run raw-round medians; aggregate median of the three per-run medians and paired throughput ratios',
    },
    source: identity,
    condition,
    observations: reports.map((report) => ({ generatedAt: report.generatedAt })),
    rows,
    status: rows.every((row) => row.status === 'pass') ? 'pass' : 'fail',
  };
}

function parseArgs(args) {
  const options = { reports: [], output: null };
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag === '--help') return null;
    if ((flag !== '--report' && flag !== '--output') || !args[index + 1] || args[index + 1].startsWith('--')) {
      throw new Error('expected --report <completed-report.json> or --output <fresh-verdict.json>');
    }
    const path = resolve(args[index + 1]);
    if (flag === '--report') options.reports.push(path);
    else if (options.output) throw new Error('only one --output path is allowed');
    else options.output = path;
    index += 1;
  }
  if (options.reports.length !== REPORT_COUNT) {
    throw new Error(`exactly ${REPORT_COUNT} --report paths are required`);
  }
  if (new Set(options.reports).size !== options.reports.length) throw new Error('--report paths must be distinct');
  return options;
}

export function main(args = process.argv.slice(2)) {
  const options = parseArgs(args);
  if (options === null) {
    console.log('Usage: npm run bench:alpha:floor -- --report <report-1.json> --report <report-2.json> --report <report-3.json> [--output <fresh-verdict.json>]\nValidates exactly three completed retained-package reports from comparison-cases-current.json. Exit 0: every stable-root row is >=80% of NumPy with stability controls; 1: valid scorecard below the floor; 2: invalid or incomparable evidence. This remains local diagnostic evidence, not release acceptance.');
    return 0;
  }
  let remainingBytes = 128 * 1024 * 1024;
  const entries = options.reports.map((path) => {
    const entry = readReport(path, remainingBytes);
    remainingBytes -= entry.sizeBytes;
    return entry;
  });
  if (new Set(entries.map((entry) => entry.sha256)).size !== entries.length) {
    throw new Error('reports must contain distinct original bytes');
  }
  const verdict = evaluateCurrentAlphaPerformanceFloor(entries.map((entry) => entry.report));
  verdict.inputs = entries.map((entry, index) => ({ path: options.reports[index], sha256: entry.sha256 }));
  if (options.output) {
    if (existsSync(options.output) || existsSync(`${options.output}.in-progress.json`)) {
      throw new Error('verdict output already exists; choose a fresh path');
    }
    const attempt = beginComparisonOutputAttempt(options.output, { suite: verdict.suite });
    try { commitComparisonOutput(attempt, `${JSON.stringify(verdict, null, 2)}\n`); }
    catch (error) { failComparisonOutputAttempt(attempt, { error: error.message }); throw error; }
  }
  console.table(verdict.rows.map((row) => ({
    case: row.caseId,
    'ndarx/NumPy %': (row.ndarxToNumpy.medianHz * 100).toFixed(2),
    'ratio MAD %': row.ndarxToNumpy.madPercent.toFixed(2),
    status: row.status,
    failures: row.failures.join(', '),
  })));
  return verdict.status === 'pass' ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); } catch (error) { console.error(error.message); process.exitCode = 2; }
}
