#!/usr/bin/env node
/** Offline native evidence evaluation. This command does not authorize a baseline or run benchmarks. */
import { createHash, randomUUID } from 'node:crypto';
import {
  constants, linkSync, lstatSync, mkdirSync, mkdtempSync, opendirSync, rmdirSync, unlinkSync,
} from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, dirname, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPathBelow, assertRealPathBelow } from '../scripts/artifact-provenance.mjs';
import {
  PROTECTED_BASELINE_SCOPE, MAX_PROTECTED_REPORT_BYTES,
  evaluateProtectedEvidence, validateProtectedBaselineEnvelope, verifyProtectedEvidenceBytes,
} from './protected-baseline-schema.mjs';
import {
  beginComparisonOutputAttempt, commitComparisonOutput, failComparisonOutputAttempt,
} from './comparison-output.mjs';

export const MAX_PROTECTED_ENVELOPE_BYTES = 1024 * 1024;
const SUITE = 'ndarx-offline-protected-evidence-evaluation';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const pathKey = (path) => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
const fail = (message) => { throw new Error(message); };
const check = (condition, message) => { if (!condition) fail(message); };
const exists = (path) => {
  try { lstatSync(path); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
};
const unlinkIfPresent = (path) => {
  try { unlinkSync(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
};

export function assertDirectoryChain(directory, { create = false } = {}) {
  const absolute = resolve(directory);
  let current = parse(absolute).root;
  for (const component of relative(current, absolute).split(sep).filter(Boolean)) {
    current = join(current, component);
    if (create && !exists(current)) mkdirSync(current);
    const state = lstatSync(current);
    check(state.isDirectory() && !state.isSymbolicLink(), `directory must be physical and cannot be a symlink/junction: ${current}`);
  }
  return absolute;
}

function assertRegularEvidenceFile(root, file) {
  assertPathBelow(root, file, 'evidence file');
  assertDirectoryChain(dirname(file));
  const state = lstatSync(file);
  check(state.isFile() && !state.isSymbolicLink(), `evidence must be a regular file, not a symlink: ${file}`);
  assertRealPathBelow(root, file, 'evidence file');
  check(!exists(`${file}.in-progress.json`), `evidence has an unfinished or failed attempt marker: ${file}`);
  return state;
}

const sameFile = (left, right) => left.dev === right.dev && left.ino === right.ino
  && left.size === right.size && left.mtimeMs === right.mtimeMs && left.ctimeMs === right.ctimeMs;

/** Bounded descriptor reads prevent a growing file from turning readFile into an unbounded allocation. */
export async function readBoundedFile(root, file, maximum, expectedSize) {
  const before = assertRegularEvidenceFile(root, file);
  check(Number.isSafeInteger(before.size) && before.size > 0 && before.size <= maximum,
    `evidence byte size is out of bounds: ${file}`);
  if (expectedSize !== undefined) check(before.size === expectedSize, `evidence byte size mismatch: ${file}`);
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const opened = await handle.stat();
    check(opened.isFile() && sameFile(before, opened), `evidence changed while opening: ${file}`);
    const bytes = Buffer.alloc(opened.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = await handle.read(bytes, length, bytes.length - length, length);
      if (read.bytesRead === 0) break;
      length += read.bytesRead;
    }
    check(length === opened.size, `evidence changed size while reading: ${file}`);
    check(sameFile(opened, await handle.stat()) && sameFile(opened, assertRegularEvidenceFile(root, file)),
      `evidence changed while reading: ${file}`);
    return bytes.subarray(0, length);
  } finally { await handle.close(); }
}

function references(envelope) {
  return [envelope.caseManifest, envelope.policy, envelope.hostProfile, envelope.baselineReview,
    ...envelope.observations.map((observation) => observation.report)];
}

function assertInventory(root, envelopeFile, refs) {
  const expectedFiles = new Set([basename(envelopeFile), ...refs.map((ref) => ref.file)]);
  check(expectedFiles.size === refs.length + 1, 'envelope cannot also be a referenced evidence file');
  const expectedDirectories = new Set(['']);
  for (const file of expectedFiles) {
    const pieces = file.split('/');
    for (let index = 1; index < pieces.length; index += 1) expectedDirectories.add(pieces.slice(0, index).join('/'));
  }
  const found = new Set();
  const walk = (folder, prefix = '') => {
    assertDirectoryChain(folder);
    assertRealPathBelow(root, folder, 'evidence directory');
    const directory = opendirSync(folder);
    try {
      for (let entry = directory.readSync(); entry; entry = directory.readSync()) {
        const key = prefix ? `${prefix}/${entry.name}` : entry.name;
        const path = join(folder, entry.name);
        const state = lstatSync(path);
        check(!state.isSymbolicLink(), `evidence tree cannot contain a symlink/junction: ${key}`);
        if (state.isDirectory()) {
          check(expectedDirectories.has(key), `unexpected evidence directory: ${key}`);
          walk(path, key);
        } else {
          check(state.isFile(), `evidence tree must contain only regular files: ${key}`);
          check(expectedFiles.has(key), `unexpected evidence file: ${key}`);
          found.add(key);
        }
      }
    } finally { directory.closeSync(); }
  };
  walk(root);
  check(found.size === expectedFiles.size, 'evidence tree is missing a referenced file');
}

/** Each envelope owns a dedicated directory containing exactly itself and its declared files. */
export async function readProtectedEvidence(envelopePath) {
  const path = resolve(envelopePath);
  const root = assertDirectoryChain(dirname(path));
  const envelopeBytes = await readBoundedFile(root, path, MAX_PROTECTED_ENVELOPE_BYTES);
  let envelope;
  try { envelope = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(envelopeBytes)); }
  catch { fail(`envelope must contain valid UTF-8 JSON: ${path}`); }
  const errors = validateProtectedBaselineEnvelope(envelope);
  check(errors.length === 0, errors.join('; '));
  const refs = references(envelope);
  assertInventory(root, path, refs);
  const files = new Map();
  for (const ref of refs) {
    const file = assertPathBelow(root, resolve(root, ref.file), 'evidence reference');
    files.set(ref.file, await readBoundedFile(root, file, MAX_PROTECTED_REPORT_BYTES, ref.sizeBytes));
  }
  verifyProtectedEvidenceBytes(envelope, files);
  return { envelope, files, document: { path, sha256: hash(envelopeBytes), sizeBytes: envelopeBytes.length } };
}

async function revalidateFiles(input) {
  const root = dirname(input.document.path);
  const envelope = await readBoundedFile(root, input.document.path, MAX_PROTECTED_ENVELOPE_BYTES, input.document.sizeBytes);
  check(hash(envelope) === input.document.sha256, 'envelope changed after validation');
  const refs = references(input.envelope);
  assertInventory(root, input.document.path, refs);
  for (const ref of refs) {
    const bytes = await readBoundedFile(root, resolve(root, ref.file), MAX_PROTECTED_REPORT_BYTES, ref.sizeBytes);
    check(hash(bytes) === ref.sha256, `evidence changed after validation: ${ref.file}`);
  }
}

function parseArguments(argv) {
  if (argv.length === 1 && argv[0] === '--help') return { help: true };
  const options = {};
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    check(['--baseline', '--candidate', '--output'].includes(flag), `unknown option: ${flag}`);
    const value = argv[index + 1];
    check(typeof value === 'string' && value.length > 0 && !value.startsWith('--'), `${flag} requires a path`);
    const key = flag.slice(2);
    check(options[key] === undefined, `duplicate option: ${flag}`);
    options[key] = resolve(value);
  }
  check(options.baseline && options.candidate && options.output, '--baseline, --candidate and --output are required');
  check(pathKey(options.baseline) !== pathKey(options.candidate), 'baseline and candidate envelopes must be distinct');
  for (const input of [options.baseline, options.candidate]) {
    const root = pathKey(dirname(input));
    check(pathKey(options.output) !== root && !pathKey(options.output).startsWith(`${root}${sep}`),
      'verdict output must be outside both immutable evidence directories');
  }
  return options;
}

function freshAttempt(output, attemptId) {
  assertDirectoryChain(dirname(output), { create: true });
  const lock = `${output}.lock`;
  mkdirSync(lock);
  const lockIdentity = lstatSync(lock);
  const assertOwnedLock = () => {
    assertDirectoryChain(dirname(lock));
    const current = lstatSync(lock);
    check(current.isDirectory() && !current.isSymbolicLink()
      && current.dev === lockIdentity.dev && current.ino === lockIdentity.ino,
    'output lock identity changed; replacement must remain untouched');
  };
  let owned = true;
  const cleanup = () => {
    if (!owned) return true;
    owned = false;
    try { assertOwnedLock(); }
    catch { return false; }
    for (const name of ['verdict.json', 'verdict.json.in-progress.json']) unlinkIfPresent(join(lock, name));
    rmdirSync(lock);
    return true;
  };
  try {
    check(!exists(output) && !exists(`${output}.in-progress.json`), 'output or attempt marker already exists; choose a fresh --output');
    const attempt = beginComparisonOutputAttempt(output, { suite: SUITE, attemptId });
    return { attempt, attemptId, lock, assertOwnedLock, cleanup };
  } catch (error) { cleanup(); throw error; }
}

function failAttempt(state, details) {
  if (!state || state.attempt.finished) return;
  // The requested output and even the former lock may have been replaced by a
  // concurrent writer. Update only our marker using a fresh, empty scratch root.
  const directory = assertDirectoryChain(dirname(state.attempt.outputPath));
  const scratch = mkdtempSync(join(directory, `.${basename(state.attempt.outputPath)}.failure-`));
  try {
    failComparisonOutputAttempt({ ...state.attempt, outputPath: join(scratch, 'unpublished.json') },
      { ...details, attemptId: state.attemptId, outputPath: state.attempt.outputPath });
  } finally { rmdirSync(scratch); }
  state.attempt.finished = true;
}

function publishVerdict(state, verdict) {
  state.assertOwnedLock();
  const stage = beginComparisonOutputAttempt(join(state.lock, 'verdict.json'));
  commitComparisonOutput(stage, `${JSON.stringify(verdict, null, 2)}\n`);
  const stagedIdentity = lstatSync(stage.outputPath);
  assertDirectoryChain(dirname(state.attempt.outputPath));
  // Same-directory hard-link publication is atomic and fails if the final name
  // already exists. rename would overwrite a concurrent writer on some hosts.
  linkSync(stage.outputPath, state.attempt.outputPath);
  try {
    check(state.cleanup(), 'output lock identity changed during publication');
    unlinkSync(state.attempt.markerPath);
  } catch (error) {
    // The marker must remain until all owned staging cleanup has succeeded.
    // Retract only our new hard link, never a concurrent writer's replacement.
    try {
      const current = lstatSync(state.attempt.outputPath);
      if (current.isFile() && current.dev === stagedIdentity.dev && current.ino === stagedIdentity.ino) {
        unlinkSync(state.attempt.outputPath);
      }
    } catch (cleanupError) { if (cleanupError.code !== 'ENOENT') throw cleanupError; }
    throw error;
  }
  state.attempt.finished = true;
}

function invalidVerdict(attemptId, error, documents) {
  return { schemaVersion: 1, scope: PROTECTED_BASELINE_SCOPE, suite: SUITE, attemptId,
    generatedAt: new Date().toISOString(), status: 'invalid', exitCode: 2, acceptanceEstablished: false,
    reasons: [error], rows: [], ...(documents ? { documents } : {}) };
}

/** Hooks exercise lifecycle interruption and stale-input handling without timing kernels. */
export async function main(argv = process.argv.slice(2), { afterAttemptStarted, afterInputsRead } = {}) {
  let state;
  let verdict;
  const attemptId = randomUUID();
  const interrupt = (signal) => {
    const error = `interrupted by ${signal}`;
    try { failAttempt(state, { error, signal, verdict: invalidVerdict(attemptId, error) }); state?.cleanup(); }
    catch (error) { console.error(error.message); }
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  const onSigint = () => interrupt('SIGINT');
  const onSigterm = () => interrupt('SIGTERM');
  try {
    const options = parseArguments(argv);
    if (options.help) {
      console.log('Usage: node benchmarks/evaluate-protected-evidence.mjs --baseline <envelope.json> --candidate <envelope.json> --output <fresh-verdict.json>\nOffline native comparisons only. Exit 0: pass; 1: stable regression; 2: invalid or unstable evidence. Review authorization and archive authenticity remain unproven.');
      return 0;
    }
    state = freshAttempt(options.output, attemptId);
    process.once('SIGINT', onSigint);
    process.once('SIGTERM', onSigterm);
    await afterAttemptStarted?.();
    const baseline = await readProtectedEvidence(options.baseline);
    const candidate = await readProtectedEvidence(options.candidate);
    await afterInputsRead?.();
    verdict = { ...evaluateProtectedEvidence(baseline, candidate), suite: SUITE, attemptId,
      generatedAt: new Date().toISOString(), documents: { baseline: baseline.document, candidate: candidate.document } };
    await revalidateFiles(baseline);
    await revalidateFiles(candidate);
    if (verdict.exitCode === 2) failAttempt(state, { verdict });
    else publishVerdict(state, verdict);
    console.log(`${verdict.status}: ${verdict.rows.length} comparison rows; baseline acceptance remains unproven.`);
    if (verdict.reasons.length) console.error(verdict.reasons.join('\n'));
    return verdict.exitCode;
  } catch (error) {
    const failure = invalidVerdict(attemptId, error.message, verdict?.documents);
    try { failAttempt(state, { error: error.message, verdict: failure }); }
    catch (markerError) { console.error(`failed to finalize attempt marker: ${markerError.message}`); }
    console.error(error.message);
    return 2;
  } finally {
    process.removeListener('SIGINT', onSigint);
    process.removeListener('SIGTERM', onSigterm);
    state?.cleanup();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = await main(); }
  catch (error) { console.error(error.message); process.exitCode = 2; }
}
