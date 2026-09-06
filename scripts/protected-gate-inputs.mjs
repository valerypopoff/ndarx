#!/usr/bin/env node
/** Read-only baseline-set preflight. Digest pins are inputs, never review authority. */
import { opendirSync } from 'node:fs';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evidencePathState } from './evidence-file-identity.mjs';
import { assertDirectoryChain, readBoundedFile } from './bounded-evidence-file.mjs';
import { NATIVE_COMPARISON_COLLECTION, NATIVE_MEMORY_COLLECTION, WASM_FLAVOR_COLLECTION } from './protected-collection-profiles.mjs';
import { readProtectedEvidence, MAX_PROTECTED_ENVELOPE_BYTES } from '../benchmarks/evaluate-protected-evidence.mjs';
import { PROTECTED_BASELINE_SCOPE, validateProtectedBaselineEnvelope } from '../benchmarks/protected-baseline-schema.mjs';
import { PROTECTED_MEMORY_SCOPE, validateProtectedMemoryEnvelope } from '../benchmarks/protected-memory-schema.mjs';
import { PROTECTED_WASM_SCOPE, validateProtectedWasmEnvelope } from '../benchmarks/protected-wasm-schema.mjs';
import { MAX_REQUIRED_BACKEND_POLICY_BYTES, readProtectedRequiredBackendPolicy,
  validateRequiredBackendConditions, validateRequiredBackendObservations } from '../benchmarks/protected-required-backends.mjs';
import { fields, hash, reference, requireValue as check, same, protectedEvidenceReferences,
  MAX_PROTECTED_EVIDENCE_BYTES } from '../benchmarks/protected-evidence-common.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const PROTECTED_BASELINE_SET_SCOPE = 'ndarx-protected-baseline-set-v1';
export const MAX_BASELINE_SET_BYTES = 1024 * 1024;
export const MAX_BASELINE_SET_TOTAL_BYTES = MAX_PROTECTED_EVIDENCE_BYTES;
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const profiles = new Map([
  [PROTECTED_BASELINE_SCOPE, { collection: NATIVE_COMPARISON_COLLECTION, validate: validateProtectedBaselineEnvelope }],
  [PROTECTED_MEMORY_SCOPE, { collection: NATIVE_MEMORY_COLLECTION, validate: validateProtectedMemoryEnvelope }],
  [PROTECTED_WASM_SCOPE, { collection: WASM_FLAVOR_COLLECTION, validate: validateProtectedWasmEnvelope }],
]);
const decode = (bytes) => JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));

/** Structural validation only; original evidence and scope-owned health checks follow. */
export function validateProtectedBaselineSet(record, policy, repository) {
  fields(record, ['schemaVersion', 'scope', 'repository', 'backendPolicy', 'baselines'], 'baseline set');
  check(record.schemaVersion === 1 && record.scope === PROTECTED_BASELINE_SET_SCOPE, 'unsupported baseline-set schema/scope');
  check(typeof repository === 'string' && REPOSITORY.test(repository), 'expected repository must be owner/name');
  same(record.repository, repository, 'baseline-set repository');
  reference(record.backendPolicy, 'baseline-set backend policy', MAX_REQUIRED_BACKEND_POLICY_BYTES);
  const expected = [
    { scope: PROTECTED_BASELINE_SCOPE }, { scope: PROTECTED_MEMORY_SCOPE },
    ...policy.requiredWasmFlavors.map((flavor) => ({ scope: PROTECTED_WASM_SCOPE, flavor })),
  ];
  check(Array.isArray(record.baselines) && record.baselines.length === expected.length,
    'baseline set must contain exactly the required native scopes and Wasm flavors');
  for (const [index, entry] of record.baselines.entries()) {
    const { scope, flavor } = expected[index];
    fields(entry, ['scope', ...(flavor ? ['flavor'] : []), 'envelope'], 'baseline-set entry');
    same(entry.scope, scope, 'baseline-set canonical scope order');
    if (flavor) same(entry.flavor, flavor, 'baseline-set canonical flavor order');
    reference(entry.envelope, 'baseline-set envelope', MAX_PROTECTED_ENVELOPE_BYTES);
    check(posix.dirname(entry.envelope.file) !== '.', 'each baseline envelope needs a dedicated subdirectory');
  }
  const roots = record.baselines.map((entry) => posix.dirname(entry.envelope.file).toLowerCase());
  for (const [index, root] of roots.entries()) {
    check(!roots.slice(0, index).some((other) => root === other || root.startsWith(`${other}/`) || other.startsWith(`${root}/`)),
      'baseline envelope directories must be distinct and non-overlapping');
    check(!record.backendPolicy.file.toLowerCase().startsWith(`${root}/`), 'backend policy must be outside envelope directories');
  }
  return record;
}

/** A set is a dedicated inventory, not a directory scan that silently selects extra baselines. */
function assertInventory(root, paths) {
  const files = new Set(), directories = new Set(['']);
  const folded = new Set();
  for (const path of paths) {
    check(!folded.has(path.toLowerCase()), 'baseline set has duplicate or case-colliding evidence paths');
    folded.add(path.toLowerCase()); files.add(path);
    for (let parent = posix.dirname(path); parent !== '.'; parent = posix.dirname(parent)) directories.add(parent);
  }
  const seen = new Set();
  const visit = (prefix) => {
    const path = join(root, prefix);
    assertDirectoryChain(path);
    const directory = opendirSync(path);
    try {
      for (let entry = directory.readSync(); entry; entry = directory.readSync()) {
        const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
        const state = evidencePathState(join(root, relative));
        check(!state.isSymbolicLink(), 'baseline-set inventory cannot contain links');
        if (state.isDirectory()) {
          check(directories.has(relative), `unexpected baseline-set directory: ${relative}`); visit(relative);
        } else {
          check(state.isFile() && files.has(relative), `unexpected baseline-set file: ${relative}`); seen.add(relative);
        }
      }
    } finally { directory.closeSync(); }
  };
  visit('');
  same([...seen].sort(), [...files].sort(), 'complete baseline-set inventory');
}

/**
 * Resolve an externally pinned set without measuring, installing or authorizing it.
 * Call revalidate() after awaited work and use its fresh returned snapshot.
 */
export async function readProtectedBaselineSet(options, { beforeEvidenceRead = async () => {} } = {}) {
  fields(options, ['path', 'sha256', 'repository'], 'baseline-set inputs');
  check(typeof options.path === 'string' && options.path.trim() && !options.path.includes('\0'), 'baseline-set path is required');
  const pinned = Object.freeze({ path: resolve(options.path), sha256: options.sha256, repository: options.repository });
  const root = assertDirectoryChain(dirname(pinned.path));
  // Validate the caller-owned digest before reading a potentially large bundle.
  reference({ file: basename(pinned.path), sha256: pinned.sha256, sizeBytes: 1 }, 'pinned baseline set', MAX_BASELINE_SET_BYTES);
  check(typeof pinned.repository === 'string' && REPOSITORY.test(pinned.repository), 'expected repository must be owner/name');
  const bytes = await readBoundedFile(root, pinned.path, MAX_BASELINE_SET_BYTES);
  same(hash(bytes), pinned.sha256, 'original baseline-set digest');
  const record = decode(bytes);
  fields(record, ['schemaVersion', 'scope', 'repository', 'backendPolicy', 'baselines'], 'baseline set');
  reference(record.backendPolicy, 'baseline-set backend policy', MAX_REQUIRED_BACKEND_POLICY_BYTES);
  const policyBytes = await readBoundedFile(root, join(root, record.backendPolicy.file), MAX_REQUIRED_BACKEND_POLICY_BYTES, record.backendPolicy.sizeBytes);
  const policy = readProtectedRequiredBackendPolicy(policyBytes, record.backendPolicy.sha256);
  validateProtectedBaselineSet(record, policy, pinned.repository);

  const documents = [{ file: basename(pinned.path), sha256: pinned.sha256, sizeBytes: bytes.length }, record.backendPolicy];
  let totalBytes = documents.reduce((sum, document) => sum + document.sizeBytes, 0);
  const headers = [];
  // Inspect bounded envelope headers and the total declared budget BEFORE reading any report.
  for (const entry of record.baselines) {
    const profile = profiles.get(entry.scope);
    const envelopeBytes = await readBoundedFile(root, join(root, entry.envelope.file), MAX_PROTECTED_ENVELOPE_BYTES, entry.envelope.sizeBytes);
    same(hash(envelopeBytes), entry.envelope.sha256, 'baseline-set envelope digest');
    const envelope = decode(envelopeBytes);
    const errors = profile.validate(envelope);
    check(errors.length === 0, errors.join('; '));
    same(envelope.role, 'baseline', 'baseline-set envelope role');
    same(envelope.scope, entry.scope, 'baseline-set envelope scope');
    if (entry.flavor) same(envelope.flavor, entry.flavor, 'baseline-set envelope flavor');
    const refs = protectedEvidenceReferences(envelope, profile.collection.contractField);
    documents.push(entry.envelope, ...refs.map((ref) => ({ ...ref, file: `${posix.dirname(entry.envelope.file)}/${ref.file}` })));
    totalBytes += envelopeBytes.length + refs.reduce((sum, ref) => sum + ref.sizeBytes, 0);
    check(totalBytes <= MAX_BASELINE_SET_TOTAL_BYTES, 'baseline-set total evidence exceeds 256 MiB');
    headers.push({ entry, profile });
  }
  assertInventory(root, documents.map((document) => document.file));
  // Internal seam for deterministic changes between header preflight and payload reads.
  await beforeEvidenceRead();
  const baselines = [];
  for (const { entry, profile } of headers) {
    const input = await readProtectedEvidence(join(root, entry.envelope.file), {
      sha256: entry.envelope.sha256, sizeBytes: entry.envelope.sizeBytes,
    });
    const verified = profile.collection.verify(input.envelope, input.files);
    await profile.collection.validateBaseline(verified, { root: ROOT });
    baselines.push({ ...entry, input, verified });
  }
  const side = { comparison: baselines[0].verified, memory: baselines[1].verified,
    flavors: baselines.slice(2).map((entry) => entry.verified) };
  validateRequiredBackendConditions(side);
  validateRequiredBackendObservations([side]);
  // Recheck original bytes and the exact inventory after all asynchronous reads.
  for (const document of documents) {
    const current = await readBoundedFile(root, join(root, document.file), document.sizeBytes, document.sizeBytes);
    same(hash(current), document.sha256, `original baseline-set file ${document.file}`);
  }
  assertInventory(root, documents.map((document) => document.file));
  return { document: { path: pinned.path, sha256: pinned.sha256, sizeBytes: bytes.length }, record, policy, policyBytes,
    baselines, totalBytes, acceptanceEstablished: false,
    authority: { baselineReviewAuthorized: false, workflowAuthenticated: false, physicalHostControlEstablished: false },
    revalidate: () => readProtectedBaselineSet(pinned) };
}

export function parseProtectedBaselineSetArgs(args) {
  if (args.length === 1 && args[0] === '--help') return { help: true };
  const options = {}, keys = { '--baseline-set': 'path', '--baseline-set-sha256': 'sha256', '--repository': 'repository' };
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    check(Object.hasOwn(keys, flag), `unknown baseline-set option: ${flag}`);
    const key = keys[flag], value = args[index + 1];
    check(!Object.hasOwn(options, key), `duplicate baseline-set option: ${flag}`);
    check(typeof value === 'string' && value.trim() && !value.startsWith('--') && !value.includes('\0'), `${flag} requires a value`);
    options[key] = value;
  }
  fields(options, ['path', 'sha256', 'repository'], 'baseline-set inputs');
  return options;
}

export async function main(args = process.argv.slice(2), { read = readProtectedBaselineSet, log = console.log } = {}) {
  const options = parseProtectedBaselineSetArgs(args);
  if (options.help) {
    log('Usage: node scripts/protected-gate-inputs.mjs --baseline-set <path> --baseline-set-sha256 <sha256> --repository <owner/name>\nRead-only preflight; no timing, installation, accepted baseline, review authorization or output files. The digest must come from a separate trusted boundary.');
    return;
  }
  const input = await read(options);
  log(JSON.stringify({ schemaVersion: 1, scope: PROTECTED_BASELINE_SET_SCOPE, status: 'preflight-pass',
    document: input.document, totalBytes: input.totalBytes,
    baselines: input.baselines.map(({ scope, flavor, input: baseline }) => ({ scope, ...(flavor ? { flavor } : {}), document: baseline.document })),
    acceptanceEstablished: false, authority: input.authority }, null, 2));
  return input;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 2; });
}
