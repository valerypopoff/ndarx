#!/usr/bin/env node
/** Offline before/after diagnostics; never confers protected-baseline eligibility. */
import { createHash } from 'node:crypto';
import { closeSync, existsSync, fstatSync, openSync, readSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { summarizeComparisonRounds, validateComparisonEvidenceReport } from './comparison-schema.mjs';
import { beginComparisonOutputAttempt, commitComparisonOutput, failComparisonOutputAttempt } from './comparison-output.mjs';

function measuredStatistics(measurement) {
  const { medianHz, madPercent } = summarizeComparisonRounds(measurement.statistics.roundHz);
  return { hz: medianHz, madPercent };
}

function condition(report) {
  const env = report.environment;
  const numpy = report.numpyEnvironment;
  const fields = ['platform', 'arch', 'os', 'cpuModel', 'logicalCpuCount', 'totalMemoryBytes', 'node', 'v8', 'napi', 'rustc', 'rustHost', 'rustFlags', 'targetFeatures', 'ndarxTier', 'ndarxLinalgBackends', 'threadMode', 'threadPolicy', 'threadEnvironment', 'dependencies'];
  const environment = Object.fromEntries(fields.map((key) => {
    if (env[key] === undefined) throw new Error(`environment.${key} is required for local comparison`);
    return [key, env[key]];
  }));
  return {
    environment,
    manifestSha256: report.selection.manifestSha256,
    selection: [report.selection.selectedCaseIds, report.selection.runMode, report.selection.numpyIncluded],
    // History, fixture construction and result retention also define measured
    // work. Equal round budgets alone cannot make those contracts comparable.
    methodology: report.methodology,
    // Installation paths may differ. Dependency, backend and observed thread conditions may not.
    numpy: numpy ? Object.fromEntries(['python', 'pythonImplementation', 'platform', 'machine', 'processor', 'numpy', 'threadpoolctl', 'threadMode', 'threadPolicy', 'threadEnvironment', 'numpyConfig'].map((key) => [key, numpy[key]])) : null,
    numpyPools: numpy?.threadPools?.map(({ filepath, ...pool }) => pool) ?? null,
  };
}

export function compareLocalReports(before, after) {
  for (const [name, report] of [['before', before], ['after', after]]) {
    const errors = validateComparisonEvidenceReport(report);
    if (errors.length) throw new Error(`${name} report is invalid: ${errors.join('; ')}`);
  }
  if (!isDeepStrictEqual(condition(before), condition(after))) {
    throw new Error('reports have different host, dependency, manifest, selection, thread, or methodology (timing/lifecycle/history) conditions; rerun with matching conditions');
  }
  const rows = [];
  for (let index = 0; index < before.cases.length; index += 1) {
    const baseline = before.cases[index];
    const candidate = after.cases[index];
    if (!candidate || baseline.id !== candidate.id) throw new Error('case ordering differs');
    const contractKeys = ['operation', 'dtype', 'allocation', 'inputFixture', 'shape', 'ndarxSurfaces', 'jsBaselines', 'threadPolicy', 'lifecyclePolicy', 'timingPolicy', 'scheduleCycleLength', 'outputBytesPerCall', 'iterationCap', 'inputChecksum'];
    for (const key of contractKeys) {
      if (!isDeepStrictEqual(baseline[key], candidate[key])) throw new Error(`${baseline.id}: ${key} differs`);
    }
    const byKey = new Map(candidate.measurements.map((entry) => [`${entry.library}/${entry.apiSurface}`, entry]));
    if (baseline.measurements.length !== byKey.size) throw new Error(`${baseline.id}: implementation set differs`);
    for (const measurement of baseline.measurements) {
      const key = `${measurement.library}/${measurement.apiSurface}`;
      const current = byKey.get(key);
      if (!current || (measurement.library !== 'ndarx' && current.libraryVersion !== measurement.libraryVersion)) throw new Error(`${baseline.id}: ${key} missing or version differs`);
      const left = measuredStatistics(measurement);
      const right = measuredStatistics(current);
      const ratio = right.hz / left.hz;
      const changePercent = (ratio - 1) * 100;
      if (!Number.isFinite(ratio) || ratio <= 0 || !Number.isFinite(changePercent)) {
        throw new Error(`${baseline.id}: ${key} derived throughput change must be finite`);
      }
      const unstable = left.madPercent > 5 || right.madPercent > 5;
      rows.push({
        caseId: baseline.id, implementation: key,
        beforeHz: left.hz, afterHz: right.hz,
        beforeMadPercent: left.madPercent, afterMadPercent: right.madPercent,
        throughputChangePercent: changePercent,
        status: unstable ? 'unstable' : ratio < 0.9 ? 'regression' : ratio > 1.1 ? 'improvement' : 'unchanged',
      });
    }
  }
  return {
    schemaVersion: 1, suite: 'ndarx-local-before-after', generatedAt: new Date().toISOString(),
    claimEligibility: { eligible: false, reasons: ['local-diagnostic', 'single-observation-per-build'] },
    policy: { maximumMadPercent: 5, throughputFloor: 0.9, statistic: 'recomputed median and MAD of original round throughput' },
    before: { generatedAt: before.generatedAt, sourceRevision: before.source.gitRevision, nativeSha256: before.source.nativeArtifact.sha256, javascriptClosure: before.source.loadedJavaScriptClosure },
    after: { generatedAt: after.generatedAt, sourceRevision: after.source.gitRevision, nativeSha256: after.source.nativeArtifact.sha256, javascriptClosure: after.source.loadedJavaScriptClosure },
    rows,
  };
}

function localBuild(report) {
  const source = report.source;
  const { root, ...javascriptClosure } = source.loadedJavaScriptClosure;
  return {
    sourceRevision: source.gitRevision,
    packageIdentity: source.packageIdentity,
    packageMode: source.packageMode,
    worktreeDirty: source.worktreeDirty,
    sourceArtifactMatch: source.sourceArtifactMatch,
    nativeArtifact: { sha256: source.nativeArtifact.sha256, sizeBytes: source.nativeArtifact.sizeBytes },
    javascriptClosure,
    runtimeIdentity: source.runtimeIdentity,
  };
}

function observationStatistics(reports, row) {
  const observations = reports.map((report) => {
    const measurement = report.cases.find((entry) => entry.id === row.caseId).measurements
      .find((entry) => `${entry.library}/${entry.apiSurface}` === row.implementation);
    const rounds = measurement.statistics.roundHz;
    return { ...summarizeComparisonRounds(rounds), minimumHz: Math.min(...rounds), maximumHz: Math.max(...rounds) };
  });
  const medians = observations.map((entry) => entry.medianHz);
  const across = summarizeComparisonRounds(medians);
  const minimumMedianHz = Math.min(...medians);
  const maximumMedianHz = Math.max(...medians);
  const rangePercent = (maximumMedianHz / across.medianHz - minimumMedianHz / across.medianHz) * 100;
  if (!Number.isFinite(rangePercent)) throw new Error('derived observation range must be finite');
  return { medianHz: across.medianHz, acrossRunMadPercent: across.madPercent,
    withinRunMadPercent: observations.map((entry) => entry.madPercent),
    minimumMedianHz, maximumMedianHz, rangePercent, observations };
}

/** Repeated local observations, not proof of independent processes or protected acceptance. */
export function compareLocalReportSets(before, after) {
  if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length
      || before.length < 3 || before.length > 32) {
    throw new Error('repeated comparison requires equal groups of 3..32 observations');
  }
  // Keep every original pair verdict. Reuse the existing validator/comparator
  // across each group as well, so a later pair cannot silently change conditions.
  const pairs = before.map((report, index) => compareLocalReports(report, after[index]));
  const seenTimes = new Set();
  const observationOrder = [];
  for (const [side, reports] of [['before', before], ['after', after]]) {
    const build = localBuild(reports[0]);
    let previousTime = -Infinity;
    for (const [index, report] of reports.entries()) {
      if (index > 0) compareLocalReports(reports[0], report);
      if (!isDeepStrictEqual(localBuild(report), build)) throw new Error(`${side}: observations must use one native, JavaScript, package and runtime identity`);
      const time = Date.parse(report.generatedAt);
      if (!Number.isFinite(time) || new Date(time).toISOString() !== report.generatedAt
          || time <= previousTime || seenTimes.has(time)) {
        throw new Error('observations must have unique ISO timestamps in chronological order within each group');
      }
      previousTime = time;
      seenTimes.add(time);
      observationOrder.push({ side, index, generatedAt: report.generatedAt });
    }
  }
  observationOrder.sort((left, right) => left.generatedAt.localeCompare(right.generatedAt));
  const pairRows = pairs.map((pair) => new Map(pair.rows.map((row) => [`${row.caseId}\0${row.implementation}`, row])));
  const rows = pairs[0].rows.map((row) => {
    const left = observationStatistics(before, row);
    const right = observationStatistics(after, row);
    const ratio = right.medianHz / left.medianHz;
    const throughputChangePercent = (ratio - 1) * 100;
    if (!Number.isFinite(ratio) || ratio <= 0 || !Number.isFinite(throughputChangePercent)) {
      throw new Error(`${row.caseId}: ${row.implementation} derived throughput change must be finite`);
    }
    const observationRows = pairRows.map((entries) => entries.get(`${row.caseId}\0${row.implementation}`));
    const medianStatus = ratio < 0.9 ? 'regression' : ratio > 1.1 ? 'improvement' : 'unchanged';
    const warnings = [];
    if ([...left.withinRunMadPercent, ...right.withinRunMadPercent].some((value) => value > 5)) warnings.push('within-observation-mad-above-5-percent');
    if (left.acrossRunMadPercent > 5 || right.acrossRunMadPercent > 5) warnings.push('across-observation-mad-above-5-percent');
    // Three-point MAD can be zero despite one large loss. Never turn an original
    // stable regression into green by averaging it away or hiding its range.
    if (observationRows.some((entry) => ['regression', 'improvement'].includes(entry.status)
        && entry.status !== medianStatus)) warnings.push('paired-verdicts-disagree-with-aggregate');
    if (medianStatus !== 'unchanged'
        && Math.max(left.rangePercent, right.rangePercent) > Math.abs(throughputChangePercent)) {
      warnings.push('observation-range-exceeds-throughput-change');
    }
    return {
      caseId: row.caseId, implementation: row.implementation,
      beforeHz: left.medianHz, afterHz: right.medianHz,
      beforeMadPercent: Math.max(left.acrossRunMadPercent, ...left.withinRunMadPercent),
      afterMadPercent: Math.max(right.acrossRunMadPercent, ...right.withinRunMadPercent),
      throughputChangePercent, medianStatus, status: warnings.length ? 'unstable' : medianStatus,
      warnings, before: left, after: right,
      pairedStatuses: observationRows.map((entry) => entry.status),
    };
  });
  return {
    schemaVersion: 1, suite: 'ndarx-local-repeated-before-after', generatedAt: new Date().toISOString(),
    claimEligibility: { eligible: false, reasons: ['local-diagnostic', 'independent-process-execution-not-established'] },
    policy: { minimumObservations: 3, maximumObservations: 32, maximumWithinRunMadPercent: 5,
      maximumAcrossRunMadPercent: 5, throughputFloor: 0.9,
      statistic: 'median of per-observation medians, recomputed from original round throughput',
      pairing: 'before and after observations paired by their supplied index',
      observationOrder: 'unique chronological completion timestamps do not prove independent or non-overlapping processes',
      disagreement: 'paired stable verdict disagreement or ranges exceeding a claimed change remain inconclusive' },
    before: localBuild(before[0]), after: localBuild(after[0]), observationOrder, pairs, rows,
  };
}

const MAX_REPORT_BYTES = 64 * 1024 * 1024;
const MAX_INPUT_BYTES = 128 * 1024 * 1024;

export function readReport(path, remainingInputBytes = MAX_INPUT_BYTES) {
  if (!Number.isSafeInteger(remainingInputBytes) || remainingInputBytes < 0 || remainingInputBytes > MAX_INPUT_BYTES) {
    throw new Error('remaining report input budget must be 0..128 MiB');
  }
  if (existsSync(`${path}.in-progress.json`)) throw new Error(`report has an unfinished attempt marker: ${path}`);
  const descriptor = openSync(path, 'r');
  try {
    const before = fstatSync(descriptor);
    if (!before.isFile() || before.size > MAX_REPORT_BYTES) throw new Error('report must be a regular file of at most 64 MiB');
    if (before.size > remainingInputBytes) throw new Error('combined report inputs exceed the 128 MiB aggregate limit');
    // Read no more than the checked file size plus one overflow sentinel. A
    // growing input cannot make readFileSync allocate beyond the packet budget.
    const buffer = Buffer.allocUnsafe(before.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(descriptor, buffer, offset, buffer.length - offset, offset);
      if (count === 0) break;
      offset += count;
    }
    const after = fstatSync(descriptor);
    if (offset !== before.size || after.size !== before.size
        || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) {
      throw new Error('report changed while reading; use an immutable completed observation');
    }
    if (existsSync(`${path}.in-progress.json`)) throw new Error(`report has an unfinished attempt marker: ${path}`);
    const bytes = buffer.subarray(0, offset);
    return { report: JSON.parse(bytes), sha256: createHash('sha256').update(bytes).digest('hex'), sizeBytes: offset };
  } finally { closeSync(descriptor); }
}

export function main(args = process.argv.slice(2)) {
  if (args.includes('--help')) {
    console.log('Usage: npm run bench:local:compare -- --before <report.json> --after <report.json> [--output <new-verdict.json>]\nRepeat --before and --after for equal groups of 3..32 distinct observations, in chronological order per group.\nExit 0: no ndarx warning; 1: stable ndarx regression over 10%; 2: incomparable/invalid or inconclusive ndarx evidence (MAD, range or paired-verdict disagreement). Diagnostic only.');
    return 0;
  }
  const options = { before: [], after: [] };
  for (let i = 0; i < args.length; i += 2) {
    if (!['--before', '--after', '--output'].includes(args[i]) || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error('expected --before, --after or --output followed by a path');
    const key = args[i].slice(2);
    if (key === 'output') {
      if (options.output) throw new Error(`duplicate ${args[i]}`);
      options.output = resolve(args[i + 1]);
    } else options[key].push(resolve(args[i + 1]));
  }
  if (!options.before.length || !options.after.length) throw new Error('--before and --after are required');
  const single = options.before.length === 1 && options.after.length === 1;
  if (!single && (options.before.length !== options.after.length || options.before.length < 3 || options.before.length > 32)) {
    throw new Error('repeated comparison requires equal groups of 3..32 observations');
  }
  let remainingInputBytes = MAX_INPUT_BYTES;
  const readInputs = (paths) => paths.map((path) => {
    const entry = readReport(path, remainingInputBytes);
    remainingInputBytes -= entry.sizeBytes;
    return entry;
  });
  const before = readInputs(options.before);
  const after = readInputs(options.after);
  if (new Set([...before, ...after].map((entry) => entry.sha256)).size !== before.length + after.length) {
    throw new Error('before and after must be distinct observations');
  }
  const verdict = single ? compareLocalReports(before[0].report, after[0].report)
    : compareLocalReportSets(before.map((entry) => entry.report), after.map((entry) => entry.report));
  const inputs = Object.fromEntries([['before', before], ['after', after]].map(([side, entries]) =>
    [side, entries.map((entry, index) => ({ path: options[side][index], sha256: entry.sha256 }))]));
  verdict.inputs = single ? { before: inputs.before[0], after: inputs.after[0] } : inputs;
  if (options.output) {
    if (existsSync(options.output) || existsSync(`${options.output}.in-progress.json`)) throw new Error('verdict output already exists; choose a fresh path');
    const attempt = beginComparisonOutputAttempt(options.output, { suite: verdict.suite });
    try { commitComparisonOutput(attempt, `${JSON.stringify(verdict, null, 2)}\n`); }
    catch (error) { failComparisonOutputAttempt(attempt, { error: error.message }); throw error; }
  }
  console.table(verdict.rows.map((row) => ({ case: row.caseId, implementation: row.implementation, 'change %': row.throughputChangePercent.toFixed(2),
    [single ? 'before MAD %' : 'before max MAD %']: row.beforeMadPercent.toFixed(2),
    [single ? 'after MAD %' : 'after max MAD %']: row.afterMadPercent.toFixed(2), status: row.status,
    ...(!single ? { warnings: row.warnings.join(', ') } : {}) })));
  const ndarx = verdict.rows.filter((row) => row.implementation.startsWith('ndarx/'));
  return ndarx.some((row) => row.status === 'unstable') ? 2 : ndarx.some((row) => row.status === 'regression') ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); } catch (error) { console.error(error.message); process.exitCode = 2; }
}
