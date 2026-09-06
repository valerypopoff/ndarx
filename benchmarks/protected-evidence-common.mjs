/** Shared original-byte envelope mechanics; measurement policy stays scope-owned. */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { isFullGitSha } from '../scripts/artifact-provenance.mjs';

export const MAX_PROTECTED_REPORT_BYTES = 32 * 1024 * 1024;
export const MAX_PROTECTED_EVIDENCE_BYTES = 256 * 1024 * 1024;
const DIGEST = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const fail = (message) => { throw new Error(`protected evidence: ${message}`); };
export const requireValue = (condition, message) => { if (!condition) fail(message); };
export const same = (left, right, label) => requireValue(isDeepStrictEqual(left, right), `${label} mismatch`);
export const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const fields = (value, keys, label) => {
  requireValue(record(value), `${label} must be an object`);
  same(Object.keys(value).sort(), [...keys].sort(), `${label} fields`);
};
export const nonempty = (value, label) => requireValue(typeof value === 'string' && value.trim().length > 0
  && value !== 'unavailable', `${label} must be recorded`);
export const timestamp = (value, label) => {
  const milliseconds = typeof value === 'string' ? Date.parse(value) : NaN;
  requireValue(Number.isFinite(milliseconds) && new Date(milliseconds).toISOString() === value,
    `${label} must be a canonical ISO timestamp`);
  return milliseconds;
};
const canonical = (value) => {
  if (Array.isArray(value)) return value.map(canonical);
  if (record(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  return value;
};

// Review binds the entire inventory/identity without referencing its own file.
export function protectedEvidenceDigest(envelope) {
  const { baselineReview, role, ...subject } = envelope;
  return hash(JSON.stringify(canonical(subject)));
}

export function reference(value, label, maxBytes = MAX_PROTECTED_REPORT_BYTES) {
  fields(value, ['file', 'sha256', 'sizeBytes'], label);
  requireValue(typeof value.file === 'string' && value.file.length <= 240
    && value.file.split('/').every((part) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part)
      && !part.endsWith('.') && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)),
  `${label}.file must be a portable literal relative path`);
  requireValue(DIGEST.test(value.sha256), `${label}.sha256 must be a lowercase SHA-256 digest`);
  requireValue(Number.isSafeInteger(value.sizeBytes) && value.sizeBytes > 0 && value.sizeBytes <= maxBytes,
    `${label}.sizeBytes is out of bounds`);
}

export function protectedEvidenceReferences(envelope, contractField) {
  return [envelope[contractField], envelope.policy, envelope.hostProfile, envelope.baselineReview,
    ...envelope.observations.map((observation) => observation.report)];
}

/** Structural checks only; each scope must verify original bytes and semantics. */
export function validateProtectedEnvelope(envelope, { scope, suite, flavor, contractField = 'caseManifest', scopeError,
  buildValidator = validateBuild }) {
  try {
    fields(envelope, ['schemaVersion', 'scope', 'role', 'suite', 'flavor', contractField, 'policy',
      'hostProfile', 'baselineReview', 'build', 'observations'], 'envelope');
    requireValue(envelope.schemaVersion === 1, 'unsupported envelope schemaVersion');
    requireValue(envelope.scope === scope && envelope.suite === suite && envelope.flavor === flavor,
      scopeError ?? 'unsupported scope/suite/flavor');
    requireValue(['baseline', 'candidate'].includes(envelope.role), 'role must be baseline or candidate');
    for (const key of [contractField, 'policy', 'hostProfile', 'baselineReview']) reference(envelope[key], key, 1024 * 1024);
    buildValidator(envelope.build);
    requireValue(Array.isArray(envelope.observations) && envelope.observations.length >= 3
      && envelope.observations.length <= 64, 'between three and 64 observations are required');
    const ids = new Set();
    const digests = new Set();
    const files = new Set();
    let previousEnd = -Infinity;
    for (const [index, observation] of envelope.observations.entries()) {
      const at = `observations[${index}]`;
      fields(observation, ['id', 'startedAt', 'completedAt', 'report'], at);
      requireValue(typeof observation.id === 'string' && UUID.test(observation.id), `${at}.id must be a UUID`);
      const id = observation.id.toLowerCase();
      requireValue(!ids.has(id), `${at}: duplicate observation identity`);
      ids.add(id);
      const start = timestamp(observation.startedAt, `${at}.startedAt`);
      const end = timestamp(observation.completedAt, `${at}.completedAt`);
      requireValue(end > start && start > previousEnd, `${at}: observations must be ordered, non-overlapping intervals`);
      previousEnd = end;
      reference(observation.report, `${at}.report`);
      requireValue(!digests.has(observation.report.sha256), `${at}: duplicate original report digest`);
      digests.add(observation.report.sha256);
    }
    let totalSize = 0;
    for (const ref of protectedEvidenceReferences(envelope, contractField)) {
      const file = ref.file.toLowerCase();
      requireValue(!files.has(file), `duplicate or case-colliding evidence path ${ref.file}`);
      files.add(file);
      totalSize += ref.sizeBytes;
    }
    requireValue(totalSize <= MAX_PROTECTED_EVIDENCE_BYTES, 'total evidence exceeds byte limit');
    return [];
  } catch (error) { return [error.message]; }
}

export function validateBuild(build) {
  fields(build, ['sourceRevision', 'packageIdentity', 'releaseManifestSha256', 'nativeArtifactSha256',
    'javascriptClosureSha256', 'archives'], 'build');
  requireValue(isFullGitSha(build.sourceRevision), 'build.sourceRevision must be a full Git SHA');
  fields(build.packageIdentity, ['name', 'version'], 'build.packageIdentity');
  requireValue(build.packageIdentity.name === 'ndarx', 'build package must be ndarx');
  nonempty(build.packageIdentity.version, 'build package version');
  for (const key of ['releaseManifestSha256', 'nativeArtifactSha256', 'javascriptClosureSha256']) {
    requireValue(DIGEST.test(build[key]), `build.${key} must be a SHA-256 digest`);
  }
  requireValue(Array.isArray(build.archives) && build.archives.length === 2,
    'build must contain exactly the retained root and native-platform archive identities');
  const names = new Set();
  const paths = new Set();
  for (const archive of build.archives) {
    fields(archive, ['name', 'file', 'sha256'], 'build archive');
    nonempty(archive.name, 'archive.name');
    reference({ file: archive.file, sha256: archive.sha256, sizeBytes: 1 }, 'archive');
    requireValue(!names.has(archive.name) && !paths.has(archive.file.toLowerCase()), 'duplicate archive identity');
    names.add(archive.name);
    paths.add(archive.file.toLowerCase());
  }
  requireValue(names.has('ndarx') && [...names].some((name) => /^ndarx-(linux|darwin|win32)-/.test(name)),
    'build archives must identify ndarx and its native platform package');
}

export function readJson(files, ref, label) {
  const bytes = files.get(ref.file);
  requireValue(bytes instanceof Uint8Array, `${label}: original bytes are required`);
  requireValue(bytes.byteLength === ref.sizeBytes, `${label}: byte size mismatch`);
  requireValue(hash(bytes) === ref.sha256, `${label}: digest mismatch`);
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { fail(`${label}: invalid UTF-8 JSON`); }
}
