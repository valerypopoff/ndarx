import { randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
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

function markerPathFor(outputPath) {
  return `${resolve(outputPath)}.in-progress.json`;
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
