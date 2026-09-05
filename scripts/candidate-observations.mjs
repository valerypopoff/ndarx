#!/usr/bin/env node

/**
 * Immutable alpha-candidate observation profile and portable evidence checks.
 * This module deliberately validates serialized evidence only: it never loads
 * ndarx or relies on the short-lived consumer directories used to create it.
 */

import { createHash, randomUUID } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import {
  JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM,
  assertPathBelow,
  assertRealPathBelow,
  isFullGitSha,
} from './artifact-provenance.mjs';
import {
  COMPARISON_REPORT_SCHEMA,
  validateComparisonEvidenceReport,
} from '../benchmarks/comparison-schema.mjs';
import { BENCHMARK_THREAD_ENV_KEYS } from '../benchmarks/environment.mjs';
import { WASM_BENCHMARK_CASES, wasmSelection } from '../benchmarks/wasm-report-worker.mjs';

export const ALPHA_OBSERVATION_PROFILE = 'alpha-observations-v1';
export const CANDIDATE_OBSERVATION_MANIFEST_SCHEMA = 1;
export const RETAINED_MEMORY_REPORT_SCHEMA = 4;
export const RETAINED_WASM_REPORT_SCHEMA = 3;
export const MAX_OBSERVATION_MANIFEST_BYTES = 1024 * 1024;
export const MAX_OBSERVATION_REPORT_BYTES = 32 * 1024 * 1024;
export const MAX_OBSERVATION_TOTAL_BYTES = 128 * 1024 * 1024;

export const ALPHA_OBSERVATION_REPORTS = Object.freeze([
  Object.freeze({
    id: 'comparison-fixed-1',
    file: 'comparison.fixed-1.json',
    schemaVersion: COMPARISON_REPORT_SCHEMA,
  }),
  Object.freeze({
    id: 'comparison-inherited',
    file: 'comparison.inherited.json',
    schemaVersion: COMPARISON_REPORT_SCHEMA,
  }),
  Object.freeze({
    id: 'native-wasm-fixed-1',
    file: 'native-wasm.fixed-1.json',
    schemaVersion: RETAINED_WASM_REPORT_SCHEMA,
  }),
  Object.freeze({
    id: 'memory-native',
    file: 'memory.native.json',
    schemaVersion: RETAINED_MEMORY_REPORT_SCHEMA,
  }),
]);

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const sha256 = (contents) => createHash('sha256').update(contents).digest('hex');
const exactFields = (value, fields, label, errors) => {
  if (!isRecord(value)) {
    errors.push(`${label} must be an object`);
    return false;
  }
  if (!isDeepStrictEqual(Object.keys(value).sort(), [...fields].sort())) {
    errors.push(`${label} fields must be exactly ${[...fields].sort().join(', ')}`);
    return false;
  }
  return true;
};
const isoMilliseconds = (value, label, errors) => {
  if (typeof value !== 'string') {
    errors.push(`${label} must be a canonical ISO-8601 timestamp`);
    return null;
  }
  const timestamp = Date.parse(value);
  try {
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== value) {
      errors.push(`${label} must be a canonical ISO-8601 timestamp`);
      return null;
    }
  } catch {
    errors.push(`${label} must be a canonical ISO-8601 timestamp`);
    return null;
  }
  return timestamp;
};
const positiveFinite = (value) => Number.isFinite(value) && value > 0;
const nonNegativeSafeInteger = (value) => Number.isSafeInteger(value) && value >= 0;
const positiveSafeInteger = (value) => Number.isSafeInteger(value) && value > 0;
const matchingClosure = (observed, expected) => isRecord(observed)
  && isRecord(expected)
  && observed.algorithm === expected.algorithm
  && observed.fileCount === expected.fileCount
  && observed.totalSizeBytes === expected.totalSizeBytes
  && observed.sha256 === expected.sha256;
const fixedOneThreadEnvironment = (value) => isRecord(value)
  && isDeepStrictEqual(Object.keys(value).sort(), [...BENCHMARK_THREAD_ENV_KEYS].sort())
  && Object.values(value).every((entry) => entry === '1');

const expectedReportsById = new Map(ALPHA_OBSERVATION_REPORTS.map((report) => [report.id, report]));
const CANONICAL_COMPARISON_MANIFEST = new URL('../benchmarks/comparison-cases.json', import.meta.url);
let canonicalComparisonManifest;
let canonicalComparisonManifestSha256;

async function readCanonicalComparisonManifest() {
  if (canonicalComparisonManifest) {
    return { manifest: canonicalComparisonManifest, sha256: canonicalComparisonManifestSha256 };
  }
  const bytes = await readFile(CANONICAL_COMPARISON_MANIFEST);
  canonicalComparisonManifest = JSON.parse(bytes.toString('utf8'));
  canonicalComparisonManifestSha256 = sha256(bytes);
  return { manifest: canonicalComparisonManifest, sha256: canonicalComparisonManifestSha256 };
}

function validateArtifactProvenance(provenance, {
  sourceRevision,
  packageIdentity,
  manifestSha256,
  closure,
  pairedTiers = false,
  requireReleaseProvenance = true,
  requireSourceArtifactMatch = true,
}, label) {
  const errors = [];
  if (!isRecord(provenance)) return [`${label} artifact provenance must be an object`];
  if (provenance.packageMode !== 'retained-package') errors.push(`${label} must use retained-package mode`);
  if (!isDeepStrictEqual(provenance.packageIdentity, packageIdentity)) {
    errors.push(`${label} package identity does not match candidate`);
  }
  const bindingIdentity = pairedTiers ? provenance.nativeBuildIdentity : provenance.bindingBuildIdentity;
  if (provenance.javascriptBuildIdentity !== sourceRevision
      || bindingIdentity !== sourceRevision
      || (pairedTiers && provenance.wasmBuildIdentity !== sourceRevision)) {
    errors.push(`${label} binding/JavaScript build identity does not match candidate source`);
  }
  if (pairedTiers && provenance.bindingIdentityMatches !== true) {
    errors.push(`${label} native/Wasm build identities must match the candidate source`);
  }
  if (provenance.javascriptIdentityReason !== null) {
    errors.push(`${label} JavaScript identity must be established`);
  }
  if (closure && (!matchingClosure(provenance.loadedJavaScriptClosure, closure)
      || provenance.loadedJavaScriptClosure?.algorithm !== JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM)) {
    errors.push(`${label} loaded JavaScript closure does not match retained root identity`);
  }
  if (requireSourceArtifactMatch && provenance.sourceArtifactMatch !== 'established') {
    errors.push(`${label} source/artifact match is not established`);
  }
  const release = provenance.releaseProvenance;
  if (requireReleaseProvenance && (!isRecord(release) || release.manifestSha256 !== manifestSha256
      || !Array.isArray(release.archives) || release.archives.length < 2)) {
    errors.push(`${label} release provenance does not match the retained archive manifest`);
  }
  return errors;
}

async function validateComparisonReport(report, context, reportId) {
  const errors = validateComparisonEvidenceReport(report).map((error) => `${reportId}: ${error}`);
  const canonical = await readCanonicalComparisonManifest();
  if (report?.selection?.manifestKind !== 'canonical'
      || report?.selection?.caseSet !== 'full'
      || report?.selection?.runMode !== 'full'
      || report?.selection?.numpyIncluded !== true
      || report?.selection?.selectedCaseCount !== report?.selection?.manifestCaseCount) {
    errors.push(`${reportId}: must use the full canonical NumPy comparison profile`);
  }
  if (report?.selection?.manifestSha256 !== canonical.sha256
      || report?.source?.manifest?.sha256 !== canonical.sha256
      || !isDeepStrictEqual(report?.selection?.selectedCaseIds, canonical.manifest.cases.map((entry) => entry.id))) {
    errors.push(`${reportId}: canonical case-manifest identity or complete case order does not match this source revision`);
  }
  for (const [index, expectedCase] of canonical.manifest.cases.entries()) {
    const actualCase = report?.cases?.[index];
    for (const field of ['id', 'operation', 'dtype', 'allocation', 'inputFixture', 'label']) {
      if (actualCase?.[field] !== expectedCase[field]) {
        errors.push(`${reportId}: case ${index + 1} ${field} does not match the canonical manifest`);
      }
    }
    for (const field of ['shape', 'ndarxSurfaces', 'jsBaselines']) {
      if (!isDeepStrictEqual(actualCase?.[field], expectedCase[field])) {
        errors.push(`${reportId}: case ${index + 1} ${field} does not match the canonical manifest`);
      }
    }
  }
  const expectedThreadMode = reportId === 'comparison-fixed-1' ? '1' : 'inherited';
  if (report?.environment?.threadMode !== expectedThreadMode) {
    errors.push(`${reportId}: thread mode must be ${expectedThreadMode}`);
  }
  if (report?.claimEligibility?.eligible !== true || report?.claimEligibility?.reasons?.length !== 0) {
    errors.push(`${reportId}: report eligibility must be established without disqualifiers`);
  }
  const source = report?.source;
  if (source?.gitRevision !== context.sourceRevision
      || !isDeepStrictEqual(source?.packageIdentity, context.packageIdentity)) {
    errors.push(`${reportId}: source/package identity does not match candidate`);
  }
  if (!matchingClosure(source?.loadedJavaScriptClosure, context.buildIdentity?.javascriptClosures?.comparison)) {
    errors.push(`${reportId}: comparison closure does not match retained root identity`);
  }
  if (source?.releaseProvenance?.manifestSha256 !== context.manifestSha256
      || source?.sourceArtifactMatch !== 'established') {
    errors.push(`${reportId}: retained archive provenance is not established`);
  }
  return errors;
}

const median = (values) => {
  const sorted = values.slice().sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
};
const madPercent = (values) => {
  const middle = median(values);
  return middle === 0 ? 0 : median(values.map((value) => Math.abs(value - middle))) / Math.abs(middle) * 100;
};
const closeEnough = (actual, expected) => Number.isFinite(actual) && Math.abs(actual - expected) <= Math.max(1e-12, Math.abs(expected) * 1e-9);
const WASM_CASES = WASM_BENCHMARK_CASES;
const FULL_WASM_SELECTION = wasmSelection();

function validateWasmReport(report, context) {
  const errors = [];
  if (!isRecord(report) || report.schemaVersion !== RETAINED_WASM_REPORT_SCHEMA
      || report.suite !== 'ndarx-native-wasm-slowdown') {
    return ['native-wasm-fixed-1: report schema or suite is invalid'];
  }
  if (report.policy?.samples !== 4 || report.policy?.threadMode !== '1'
      || report.policy?.threadPolicy !== 'fixed:1') {
    errors.push('native-wasm-fixed-1: policy must be four counterbalanced fixed-one-thread pairs');
  }
  if (!isDeepStrictEqual(report.selection, FULL_WASM_SELECTION)) {
    errors.push('native-wasm-fixed-1: selection must include every case with the default timing policy');
  }
  if (!fixedOneThreadEnvironment(report.policy?.threadEnvironment)) {
    errors.push('native-wasm-fixed-1: fixed numeric thread environment must be recorded');
  }
  if (report.claimEligibility?.eligible !== true || report.claimEligibility?.reasons?.length !== 0) {
    errors.push('native-wasm-fixed-1: report eligibility must be established without disqualifiers');
  }
  if (report.source?.gitRevision !== context.sourceRevision
      || report.source?.worktreeDirty !== false) {
    errors.push('native-wasm-fixed-1: source identity is not the candidate revision');
  }
  const raw = report.artifactProvenance;
  errors.push(...validateArtifactProvenance(raw, {
    ...context,
    pairedTiers: true,
  }, 'native-wasm-fixed-1'));
  if (!Array.isArray(report.samples) || report.samples.length !== 4 || !Array.isArray(report.rows) || report.rows.length === 0) {
    return [...errors, 'native-wasm-fixed-1: exactly four raw samples and nonempty rows are required'];
  }
  const rowNames = report.rows.map((row) => row?.name);
  if (!isDeepStrictEqual(rowNames.slice().sort(), WASM_CASES.map(({ name }) => name).sort())) {
    errors.push('native-wasm-fixed-1: rows must exactly match the declared worker case inventory');
  }
  const wasmFlavors = new Set();
  const orderCounts = new Map([['native->wasm', 0], ['wasm->native', 0]]);
  for (let index = 0; index < report.samples.length; index += 1) {
    const sample = report.samples[index];
    if (!isRecord(sample) || sample.sample !== index + 1
        || !['native->wasm', 'wasm->native'].includes(sample.order)) {
      errors.push(`native-wasm-fixed-1: sample ${index + 1} ordering is invalid`);
      continue;
    }
    orderCounts.set(sample.order, orderCounts.get(sample.order) + 1);
    const nativePackageRoot = sample.native?.artifactProvenance?.packageRoot;
    const wasmPackageRoot = sample.wasm?.artifactProvenance?.packageRoot;
    if (typeof nativePackageRoot !== 'string' || nativePackageRoot.length === 0
        || nativePackageRoot !== wasmPackageRoot
        || !isDeepStrictEqual(
          sample.native?.artifactProvenance?.packageIdentity,
          sample.wasm?.artifactProvenance?.packageIdentity,
        )) {
      errors.push(`native-wasm-fixed-1: sample ${index + 1} tiers must load one installed package root`);
    }
    for (const tier of ['native', 'wasm']) {
      const run = sample[tier];
      if (!isDeepStrictEqual(run?.selection, FULL_WASM_SELECTION)) {
        errors.push(`native-wasm-fixed-1: sample ${index + 1} ${tier} must use the full default selection`);
      }
      if (run?.requestedTier !== tier || run?.loadedTier !== tier || run?.correctness?.status !== 'pass') {
        errors.push(`native-wasm-fixed-1: sample ${index + 1} ${tier} correctness/tier is invalid`);
      }
      const names = Object.keys(run?.results || {}).sort();
      if (JSON.stringify(names) !== JSON.stringify(rowNames.slice().sort())) {
        errors.push(`native-wasm-fixed-1: sample ${index + 1} ${tier} case inventory differs from rows`);
      }
      for (const [name, result] of Object.entries(run?.results || {})) {
        const expectedCase = WASM_CASES.find((entry) => entry.name === name);
        if (result?.size !== expectedCase?.size || !positiveFinite(result?.opsPerSec) || !positiveFinite(result?.meanMs)
            || !positiveSafeInteger(result?.iterations)) {
          errors.push(`native-wasm-fixed-1: sample ${index + 1} ${tier} ${name} timing is invalid`);
        }
      }
      if (tier === 'wasm') {
        const flavor = run?.runtime?.backend?.wasmFlavor;
        if (typeof flavor !== 'string' || flavor.length === 0) {
          errors.push(`native-wasm-fixed-1: sample ${index + 1} Wasm flavor is missing`);
        } else {
          wasmFlavors.add(flavor);
        }
      }
      errors.push(...validateArtifactProvenance(run?.artifactProvenance, {
        ...context,
        closure: context.buildIdentity?.javascriptClosures?.stable,
        requireReleaseProvenance: false,
        requireSourceArtifactMatch: false,
      }, `native-wasm-fixed-1 sample ${index + 1} ${tier}`));
    }
  }
  if (orderCounts.get('native->wasm') !== 2 || orderCounts.get('wasm->native') !== 2) {
    errors.push('native-wasm-fixed-1: sample order must contain two pairs in each counterbalanced direction');
  }
  if (wasmFlavors.size !== 1) errors.push('native-wasm-fixed-1: every sample must load one consistent Wasm flavor');
  if (!Array.isArray(raw?.wasmArtifacts) || raw.wasmArtifacts.length !== 2) {
    errors.push('native-wasm-fixed-1: selected Wasm module and binary artifacts must be recorded');
  }
  for (const row of report.rows) {
    const expectedCase = WASM_CASES.find((entry) => entry.name === row?.name);
    if (row?.size !== expectedCase?.size) errors.push(`native-wasm-fixed-1: ${row?.name ?? 'unknown'} has an unexpected case size`);
    const samples = report.samples.map((sample) => ({
      native: sample.native?.results?.[row.name],
      wasm: sample.wasm?.results?.[row.name],
    }));
    const nativeOps = samples.map(({ native }) => native?.opsPerSec);
    const nativeMeans = samples.map(({ native }) => native?.meanMs);
    const wasmOps = samples.map(({ wasm }) => wasm?.opsPerSec);
    const wasmMeans = samples.map(({ wasm }) => wasm?.meanMs);
    const slowdowns = samples.map(({ native, wasm }) => wasm?.meanMs / native?.meanMs);
    if ([...nativeOps, ...nativeMeans, ...wasmOps, ...wasmMeans, ...slowdowns].some((value) => !positiveFinite(value))) continue;
    for (const [actual, expected, label] of [
      [row.native?.opsPerSec, median(nativeOps), 'native median throughput'],
      [row.native?.meanMs, median(nativeMeans), 'native median latency'],
      [row.native?.madPercent, madPercent(nativeOps), 'native MAD'],
      [row.wasm?.opsPerSec, median(wasmOps), 'Wasm median throughput'],
      [row.wasm?.meanMs, median(wasmMeans), 'Wasm median latency'],
      [row.wasm?.madPercent, madPercent(wasmOps), 'Wasm MAD'],
      [row.wasmSlowdown, median(slowdowns), 'slowdown'],
      [row.wasmSlowdownMadPercent, madPercent(slowdowns), 'slowdown MAD'],
    ]) {
      if (!closeEnough(actual, expected)) errors.push(`native-wasm-fixed-1: ${row.name} ${label} does not match raw samples`);
    }
  }
  return errors;
}

function validateMemoryReport(report, context) {
  const errors = [];
  if (!isRecord(report) || report.schemaVersion !== RETAINED_MEMORY_REPORT_SCHEMA
      || report.suite !== 'ndarx-alpha-memory-contract') {
    return ['memory-native: report schema or suite is invalid'];
  }
  if (report.backend !== 'native' || report.health?.status !== 'pass'
      || report.health?.peakGrowthWithinLimit !== true || report.health?.steadyGrowthWithinLimit !== true) {
    errors.push('memory-native: native alpha health contract did not pass');
  }
  const threadEnvironment = report.environment?.policy?.threadEnvironment;
  if (!fixedOneThreadEnvironment(threadEnvironment)) {
    errors.push('memory-native: fixed numeric thread environment must be recorded');
  }
  if (report.source?.gitRevision !== context.sourceRevision || report.source?.worktreeDirty !== false
      || !isDeepStrictEqual(report.packageIdentity, context.packageIdentity)) {
    errors.push('memory-native: source/package identity does not match candidate');
  }
  errors.push(...validateArtifactProvenance(report.artifactProvenance, {
    ...context,
    closure: context.buildIdentity?.javascriptClosures?.stable,
  }, 'memory-native'));
  const rss = report.rssBytes;
  if (!isRecord(rss) || ![rss.baseline, rss.peak, rss.afterGc, rss.peakGrowth]
    .every(nonNegativeSafeInteger) || !Number.isSafeInteger(rss.steadyGrowth)) {
    errors.push('memory-native: RSS observations must be safe integers and sampled values non-negative');
  } else {
    if (rss.peak < rss.baseline || rss.peakGrowth !== rss.peak - rss.baseline) {
      errors.push('memory-native: sampled peak growth is inconsistent');
    }
    if (rss.steadyGrowth !== rss.afterGc - rss.baseline) {
      errors.push('memory-native: steady growth is inconsistent');
    }
    const peakWithinLimit = rss.peakGrowth <= 256 * 1024 * 1024;
    const steadyWithinLimit = rss.steadyGrowth <= 96 * 1024 * 1024;
    if (!peakWithinLimit || !steadyWithinLimit) {
      errors.push('memory-native: sampled RSS growth exceeds the alpha memory policy');
    }
    if (report.health?.peakGrowthWithinLimit !== peakWithinLimit
        || report.health?.steadyGrowthWithinLimit !== steadyWithinLimit
        || report.health?.status !== (peakWithinLimit && steadyWithinLimit ? 'pass' : 'fail')) {
      errors.push('memory-native: health outcome is not derived from the sampled RSS observations');
    }
  }
  if (!isDeepStrictEqual(report.limitsBytes, {
    maxPeakGrowth: 256 * 1024 * 1024,
    maxSteadyGrowth: 96 * 1024 * 1024,
  })) errors.push('memory-native: alpha memory limits are not the approved policy');
  if (report.allocationFailureCode !== 'NDARX_E_VALUE') {
    errors.push('memory-native: allocation limit rejection is missing');
  }
  return errors;
}

/**
 * Validate one completed report before the collector proceeds to the next
 * costly retained-package workload. The complete bundle verifier calls this
 * same dispatch, so report policy cannot drift between collection and
 * promotion.
 */
export async function validateCandidateObservationReport(id, bytes, context) {
  const expectedReport = expectedReportsById.get(id);
  if (!expectedReport) throw new Error(`unsupported candidate observation ${id}`);
  if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > MAX_OBSERVATION_REPORT_BYTES) {
    throw new Error(`candidate observation ${id} must be a nonempty JSON file no larger than ${MAX_OBSERVATION_REPORT_BYTES} bytes`);
  }
  let report;
  try {
    report = JSON.parse(bytes.toString('utf8'));
  } catch (error) {
    throw new Error(`candidate observation ${id} must contain JSON: ${error.message}`);
  }
  const errors = [];
  isoMilliseconds(report?.generatedAt, `${id} generatedAt`, errors);
  errors.push(...(id.startsWith('comparison-')
    ? await validateComparisonReport(report, context, id)
    : id === 'native-wasm-fixed-1'
      ? validateWasmReport(report, context)
      : validateMemoryReport(report, context)));
  if (errors.length > 0) {
    throw new Error(`invalid candidate observation ${id}:\n- ${errors.join('\n- ')}`);
  }
  return report;
}

function validateManifest(manifest, expected) {
  const errors = [];
  exactFields(manifest, ['schemaVersion', 'profile', 'collection', 'candidate', 'host', 'reports'], 'observation manifest', errors);
  if (manifest?.schemaVersion !== CANDIDATE_OBSERVATION_MANIFEST_SCHEMA) errors.push('observation manifest schemaVersion is unsupported');
  if (manifest?.profile !== ALPHA_OBSERVATION_PROFILE) errors.push('observation manifest profile is unsupported');
  exactFields(manifest?.collection, ['id', 'startedAt', 'completedAt'], 'observation collection', errors);
  if (!UUID_PATTERN.test(manifest?.collection?.id || '')) errors.push('observation collection ID must be a UUID');
  const startedAt = isoMilliseconds(manifest?.collection?.startedAt, 'observation collection.startedAt', errors);
  const completedAt = isoMilliseconds(manifest?.collection?.completedAt, 'observation collection.completedAt', errors);
  if (startedAt !== null && completedAt !== null && completedAt < startedAt) errors.push('observation collection completion precedes start');
  exactFields(manifest?.candidate, ['repository', 'sourceRevision', 'package', 'workflow', 'archiveManifestSha256'], 'observation candidate', errors);
  if (manifest?.candidate?.repository !== expected.repository || manifest?.candidate?.sourceRevision !== expected.sourceRevision
      || !isDeepStrictEqual(manifest?.candidate?.package, expected.packageIdentity)
      || manifest?.candidate?.archiveManifestSha256 !== expected.manifestSha256) {
    errors.push('observation candidate identity does not match retained candidate');
  }
  if (manifest?.candidate?.workflow?.runId !== expected.runId || manifest?.candidate?.workflow?.runAttempt !== expected.runAttempt) {
    errors.push('observation workflow identity does not match retained candidate');
  }
  if (!isRecord(manifest?.host) || typeof manifest.host.platform !== 'string'
      || typeof manifest.host.arch !== 'string' || typeof manifest.host.node !== 'string') {
    errors.push('observation host identity is incomplete');
  }
  if (!Array.isArray(manifest?.reports) || manifest.reports.length !== ALPHA_OBSERVATION_REPORTS.length) {
    errors.push('observation manifest must contain exactly the required reports');
  }
  return { errors, startedAt, completedAt };
}

async function readEvidenceFile(root, relativePath, label, maximumBytes) {
  if (typeof relativePath !== 'string' || basename(relativePath) !== relativePath) {
    throw new Error(`${label} must be one filename below the observations directory`);
  }
  const path = assertPathBelow(root, resolve(root, relativePath), label);
  const details = await lstat(path);
  if (!details.isFile() || details.isSymbolicLink() || details.size > maximumBytes) {
    throw new Error(`${label} must be a regular file no larger than ${maximumBytes} bytes`);
  }
  assertRealPathBelow(root, path, label);
  return { path, bytes: await readFile(path), sizeBytes: details.size };
}

/** Validate an observation directory against exact archive/candidate identities. */
export async function verifyCandidateObservationBundle({ observationsDirectory, expected, root = process.cwd() } = {}) {
  const normalizedRoot = resolve(root);
  const directory = assertPathBelow(normalizedRoot, resolve(normalizedRoot, observationsDirectory), 'observations directory');
  const details = await lstat(directory);
  if (!details.isDirectory() || details.isSymbolicLink()) throw new Error('observations directory must be a real directory');
  assertRealPathBelow(normalizedRoot, directory, 'observations directory');
  const manifestFile = await readEvidenceFile(directory, 'manifest.json', 'observation manifest', MAX_OBSERVATION_MANIFEST_BYTES);
  let manifest;
  try { manifest = JSON.parse(manifestFile.bytes.toString('utf8')); } catch (error) { throw new Error(`observation manifest must contain JSON: ${error.message}`); }
  const context = {
    repository: expected?.repository,
    sourceRevision: expected?.sourceRevision,
    packageIdentity: expected?.packageIdentity,
    runId: expected?.runId,
    runAttempt: expected?.runAttempt,
    manifestSha256: expected?.manifestSha256,
    buildIdentity: expected?.buildIdentity,
  };
  const manifestValidation = validateManifest(manifest, context);
  const errors = [...manifestValidation.errors];
  if (!context.buildIdentity?.javascriptClosures?.stable || !context.buildIdentity?.javascriptClosures?.comparison) {
    errors.push('retained root build identity is incomplete for observation verification');
  }
  const entries = manifest?.reports || [];
  const ids = entries.map((entry) => entry?.id);
  if (!isDeepStrictEqual(ids, ALPHA_OBSERVATION_REPORTS.map((report) => report.id))) {
    errors.push('observation reports must be ordered exactly by the alpha profile');
  }
  let totalBytes = 0;
  const reports = {};
  for (const entry of entries) {
    const expectedReport = expectedReportsById.get(entry?.id);
    if (!expectedReport || !exactFields(entry, ['id', 'file', 'schemaVersion', 'sha256', 'sizeBytes'], `observation ${entry?.id ?? '(unknown)'}`, errors)) continue;
    if (entry.file !== expectedReport.file || entry.schemaVersion !== expectedReport.schemaVersion
        || !SHA256_PATTERN.test(entry.sha256 || '') || !positiveSafeInteger(entry.sizeBytes)) {
      errors.push(`observation ${entry.id} metadata does not match its required profile`);
      continue;
    }
    try {
      const file = await readEvidenceFile(directory, entry.file, `observation ${entry.id}`, MAX_OBSERVATION_REPORT_BYTES);
      totalBytes += file.sizeBytes;
      if (file.sizeBytes !== entry.sizeBytes || sha256(file.bytes) !== entry.sha256) {
        errors.push(`observation ${entry.id} bytes do not match its manifest`);
        continue;
      }
      reports[entry.id] = await validateCandidateObservationReport(entry.id, file.bytes, context);
    } catch (error) {
      errors.push(`${entry?.id ?? 'unknown'} could not be read: ${error.message}`);
    }
  }
  if (totalBytes > MAX_OBSERVATION_TOTAL_BYTES) errors.push('observation reports exceed the total size limit');
  const files = await readdir(directory, { withFileTypes: true });
  const allowed = new Set(['manifest.json', ...ALPHA_OBSERVATION_REPORTS.map((report) => report.file), 'diagnostics']);
  if (files.some((entry) => !allowed.has(entry.name))) errors.push('observations directory contains unexpected evidence inputs');
  if (manifestValidation.completedAt !== null) {
    for (const [id, report] of Object.entries(reports)) {
      const timestamp = isoMilliseconds(report?.generatedAt ?? report?.timestamp, `${id} report timestamp`, errors);
      if (timestamp !== null && (timestamp < manifestValidation.startedAt || timestamp > manifestValidation.completedAt)) {
        errors.push(`${id} report timestamp falls outside the collection window`);
      }
    }
  }
  if (errors.length > 0) throw new Error(`invalid candidate observations:\n- ${errors.join('\n- ')}`);
  return Object.freeze({
    directory,
    manifest,
    manifestSha256: sha256(manifestFile.bytes),
    reports: Object.freeze(reports),
  });
}

/** Create an unsigned manifest from validated report bytes; collection owns atomic writing. */
export function createCandidateObservationManifest({ candidate, host, reports, startedAt, completedAt, id = randomUUID() } = {}) {
  const entries = ALPHA_OBSERVATION_REPORTS.map((required) => {
    const report = reports?.[required.id];
    if (!report || !Buffer.isBuffer(report.bytes)) throw new Error(`missing report bytes for ${required.id}`);
    return {
      id: required.id,
      file: required.file,
      schemaVersion: required.schemaVersion,
      sha256: sha256(report.bytes),
      sizeBytes: report.bytes.length,
    };
  });
  return {
    schemaVersion: CANDIDATE_OBSERVATION_MANIFEST_SCHEMA,
    profile: ALPHA_OBSERVATION_PROFILE,
    collection: { id, startedAt, completedAt },
    candidate,
    host,
    reports: entries,
  };
}
