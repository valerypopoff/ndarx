#!/usr/bin/env node
/** Offline before/after diagnostics; never confers protected-baseline eligibility. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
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
    timing: report.methodology.timing,
    lifecycle: report.methodology.lifecycle,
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
    throw new Error('reports have different host, dependency, manifest, selection, thread, timing, or lifecycle conditions; rerun with matching conditions');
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

function readReport(path) {
  if (!statSync(path).isFile() || statSync(path).size > 64 * 1024 * 1024) throw new Error('report must be a regular file of at most 64 MiB');
  if (existsSync(`${path}.in-progress.json`)) throw new Error(`report has an unfinished attempt marker: ${path}`);
  const bytes = readFileSync(path);
  return { report: JSON.parse(bytes), sha256: createHash('sha256').update(bytes).digest('hex') };
}

export function main(args = process.argv.slice(2)) {
  if (args.includes('--help')) {
    console.log('Usage: npm run bench:local:compare -- --before <report.json> --after <report.json> [--output <new-verdict.json>]\nExit 0: no ndarx warning; 1: stable ndarx regression over 10%; 2: incomparable/invalid or ndarx MAD above 5%. Diagnostic only.');
    return 0;
  }
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!['--before', '--after', '--output'].includes(args[i]) || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error('expected --before, --after or --output followed by a path');
    const key = args[i].slice(2);
    if (options[key]) throw new Error(`duplicate ${args[i]}`);
    options[key] = resolve(args[i + 1]);
  }
  if (!options.before || !options.after) throw new Error('--before and --after are required');
  const before = readReport(options.before);
  const after = readReport(options.after);
  if (before.sha256 === after.sha256) throw new Error('before and after must be distinct observations');
  const verdict = compareLocalReports(before.report, after.report);
  verdict.inputs = { before: { path: options.before, sha256: before.sha256 }, after: { path: options.after, sha256: after.sha256 } };
  if (options.output) {
    if (existsSync(options.output) || existsSync(`${options.output}.in-progress.json`)) throw new Error('verdict output already exists; choose a fresh path');
    const attempt = beginComparisonOutputAttempt(options.output, { suite: verdict.suite });
    try { commitComparisonOutput(attempt, `${JSON.stringify(verdict, null, 2)}\n`); }
    catch (error) { failComparisonOutputAttempt(attempt, { error: error.message }); throw error; }
  }
  console.table(verdict.rows.map((row) => ({ case: row.caseId, implementation: row.implementation, 'change %': row.throughputChangePercent.toFixed(2), 'before MAD %': row.beforeMadPercent.toFixed(2), 'after MAD %': row.afterMadPercent.toFixed(2), status: row.status })));
  const ndarx = verdict.rows.filter((row) => row.implementation.startsWith('ndarx/'));
  return ndarx.some((row) => row.status === 'unstable') ? 2 : ndarx.some((row) => row.status === 'regression') ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); } catch (error) { console.error(error.message); process.exitCode = 2; }
}
