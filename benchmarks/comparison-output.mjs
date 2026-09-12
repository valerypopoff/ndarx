import { randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';

const MARKER_SCHEMA = 1;

function safeTimestamp(value) {
  return value.replace(/[:.]/g, '-');
}

function atomicWrite(path, contents) {
  const resolvedPath = resolve(path);
  const directory = dirname(resolvedPath);
  mkdirSync(directory, { recursive: true });
  const temporaryPath = join(
    directory,
    `.${basename(resolvedPath)}.${process.pid}.${randomUUID()}.tmp`,
  );
  let descriptor;
  try {
    descriptor = openSync(temporaryPath, 'wx');
    writeFileSync(descriptor, contents, 'utf8');
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    renameSync(temporaryPath, resolvedPath);
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
    rmSync(temporaryPath, { force: true });
  }
}

/**
 * Publish a completed, fresh diagnostic without a check-then-replace window.
 *
 * The ordinary attempt lifecycle intentionally archives a prior report before
 * beginning a replacement run. Consolidated verdicts are different: their
 * inputs have already been completely validated, so they only need one
 * all-or-nothing, never-overwrite publication. A same-directory hard link is
 * atomic and fails when another writer won the destination name.
 */
function atomicCreate(path, contents) {
  const resolvedPath = resolve(path);
  const directory = dirname(resolvedPath);
  mkdirSync(directory, { recursive: true });
  const temporaryPath = join(
    directory,
    `.${basename(resolvedPath)}.${process.pid}.${randomUUID()}.tmp`,
  );
  let descriptor;
  try {
    descriptor = openSync(temporaryPath, 'wx');
    writeFileSync(descriptor, contents, 'utf8');
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    // Unlike rename, link cannot replace an existing destination on the
    // supported filesystems. Keep the staging file in the same directory so
    // the operation cannot cross a volume boundary.
    linkSync(temporaryPath, resolvedPath);
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
    rmSync(temporaryPath, { force: true });
  }
}

function markerPathFor(outputPath) {
  return `${resolve(outputPath)}.in-progress.json`;
}

/**
 * Publish a completed verdict only if neither a prior output nor an unfinished
 * attempt marker owns its requested path. This is for short, pure consumers
 * that finish all validation before publishing; long-running collectors must
 * use the attempt lifecycle below so interrupted work remains diagnosable.
 */
export function writeFreshComparisonOutput(outputPath, contents) {
  if (!outputPath) return null;
  const resolvedPath = resolve(outputPath);
  if (existsSync(resolvedPath)) {
    throw new Error('verdict output already exists; choose a fresh path');
  }
  if (existsSync(markerPathFor(resolvedPath))) {
    throw new Error('verdict output has an unfinished attempt marker; choose a fresh path');
  }
  try {
    atomicCreate(resolvedPath, contents);
  } catch (error) {
    // Keep the preflight helpful for ordinary existing files/directories, but
    // still inspect the destination after a failed link: a concurrent writer
    // may have claimed it after that preflight.
    if (error?.code === 'EEXIST' || existsSync(resolvedPath)) {
      throw new Error('verdict output already exists; choose a fresh path');
    }
    throw error;
  }
  return resolvedPath;
}

function archivePathFor(outputPath, timestamp) {
  const resolvedPath = resolve(outputPath);
  const extension = extname(resolvedPath);
  const stem = extension ? resolvedPath.slice(0, -extension.length) : resolvedPath;
  const suffix = safeTimestamp(timestamp);
  let candidate = `${stem}.last-successful-${suffix}${extension || '.json'}`;
  let attempt = 1;
  while (existsSync(candidate)) {
    candidate = `${stem}.last-successful-${suffix}-${attempt}${extension || '.json'}`;
    attempt += 1;
  }
  return candidate;
}

function archiveCurrentOutput(outputPath, timestamp) {
  const resolvedPath = resolve(outputPath);
  if (!existsSync(resolvedPath)) return null;
  const archivePath = archivePathFor(resolvedPath, timestamp);
  renameSync(resolvedPath, archivePath);
  return archivePath;
}

export function recoverInterruptedComparisonOutput(outputPath) {
  if (!outputPath) return null;
  const markerPath = markerPathFor(outputPath);
  if (!existsSync(markerPath)) return null;
  let marker;
  try {
    marker = JSON.parse(readFileSync(markerPath, 'utf8'));
  } catch {
    marker = null;
  }
  const timestamp = typeof marker?.startedAt === 'string'
    ? marker.startedAt
    : new Date().toISOString();
  const archivedOutput = archiveCurrentOutput(outputPath, timestamp);
  atomicWrite(markerPath, `${JSON.stringify({
    schemaVersion: MARKER_SCHEMA,
    state: 'interrupted',
    outputPath: resolve(outputPath),
    detectedAt: new Date().toISOString(),
    archivedOutput,
    previousMarker: marker,
  }, null, 2)}\n`);
  return { markerPath, archivedOutput };
}

export function beginComparisonOutputAttempt(outputPath, details = {}) {
  if (!outputPath) return null;
  const resolvedPath = resolve(outputPath);
  const markerPath = markerPathFor(resolvedPath);
  const startedAt = new Date().toISOString();
  // Never leave an older successful report at the canonical path while a new
  // attempt is running. Preserve it under an explicit historical name instead.
  const archivedOutput = archiveCurrentOutput(resolvedPath, startedAt);
  const state = {
    schemaVersion: MARKER_SCHEMA,
    state: 'in-progress',
    outputPath: resolvedPath,
    startedAt,
    pid: process.pid,
    archivedOutput,
    ...details,
  };
  atomicWrite(markerPath, `${JSON.stringify(state, null, 2)}\n`);
  return { outputPath: resolvedPath, markerPath, startedAt: state.startedAt, finished: false };
}

export function failComparisonOutputAttempt(attempt, details = {}) {
  if (!attempt || attempt.finished) return null;
  attempt.finished = true;
  const archivedOutput = archiveCurrentOutput(attempt.outputPath, attempt.startedAt);
  atomicWrite(attempt.markerPath, `${JSON.stringify({
    schemaVersion: MARKER_SCHEMA,
    state: 'failed',
    outputPath: attempt.outputPath,
    startedAt: attempt.startedAt,
    failedAt: new Date().toISOString(),
    archivedOutput,
    ...details,
  }, null, 2)}\n`);
  return archivedOutput;
}

export function commitComparisonOutput(attempt, contents) {
  if (!attempt || attempt.finished) {
    throw new Error('comparison output attempt is missing or already finalized');
  }
  atomicWrite(attempt.outputPath, contents);
  rmSync(attempt.markerPath, { force: true });
  attempt.finished = true;
}
