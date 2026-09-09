#!/usr/bin/env node
/** Shared retained collection lifecycle; measurement policy belongs to fixed scope profiles. */
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, unlinkSync } from 'node:fs';
import { evidencePathState as lstatSync, sameEvidenceIdentity as identityMatches,
  sameEvidenceFile as unchangedFile } from './evidence-file-identity.mjs';
import { writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { assertPathBelow, isFullGitSha } from './artifact-provenance.mjs';
import { verifyCandidateRecord } from './candidate-record.mjs';
import { runRetainedBenchmark } from './benchmark-retained-package.mjs';
import {
  acquireProtectedMeasurementLease, assertProtectedMeasurementLeaseOwned, borrowProtectedMeasurementLease,
  defaultHostMeasurementLockDirectory, finishProtectedMeasurementBorrow, getProtectedMeasurementLeaseState,
  preserveProtectedMeasurementLease, releaseProtectedMeasurementLease,
} from './protected-measurement-lease.mjs';
import { PLATFORM_PACKAGES, platformPackageName } from './package-contract.mjs';
import {
  assertDirectoryChain, readBoundedFile, readProtectedEvidence,
} from '../benchmarks/evaluate-protected-evidence.mjs';
import { MAX_PROTECTED_REPORT_BYTES } from '../benchmarks/protected-evidence-common.mjs';

const HASH = /^[a-f0-9]{64}$/;
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const FIELDS = {
  'baseline-envelope': 'baselineEnvelope', 'candidate-record': 'candidateRecord',
  'release-directory': 'releaseDirectory', 'observations-directory': 'observationsDirectory',
  'output-directory': 'outputDirectory', repository: 'repository', 'source-revision': 'sourceRevision',
  'run-id': 'runId', 'run-attempt': 'runAttempt', 'manifest-sha256': 'manifestSha256',
  'observations-sha256': 'observationsSha256',
};
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const encode = (value) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
const check = (condition, message) => { if (!condition) throw new Error(message); };
const same = (left, right, label) => check(isDeepStrictEqual(left, right), `${label} mismatch`);
const keyFor = (path) => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
const belowOrEqual = (parent, path) => keyFor(path) === keyFor(parent) || keyFor(path).startsWith(`${keyFor(parent)}${sep}`);
const reference = (file, bytes) => ({ file, sha256: hash(bytes), sizeBytes: bytes.length });
const timestamp = (value) => {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  check(Number.isFinite(time) && new Date(time).toISOString() === value, 'collector requires canonical wall-clock timestamps');
  return time;
};
const abortIfNeeded = (signal) => {
  if (signal?.aborted) throw Object.assign(new Error('protected collection cancelled'), { code: 'ABORT_ERR' });
};

export function validateProtectedEvidenceOptions(options) {
  check(options && typeof options === 'object', 'collector options are required');
  for (const field of Object.values(FIELDS)) check(options[field] !== undefined, `missing collector option ${field}`);
  for (const field of ['baselineEnvelope', 'candidateRecord', 'releaseDirectory', 'observationsDirectory', 'outputDirectory']) {
    check(typeof options[field] === 'string' && options[field].trim() !== '', `${field} requires a path`);
  }
  check(REPOSITORY.test(options.repository), 'repository must be an owner/name identity');
  check(isFullGitSha(options.sourceRevision), 'source revision must be a lowercase full Git SHA');
  for (const field of ['manifestSha256', 'observationsSha256']) check(HASH.test(options[field]), `${field} must be a lowercase SHA-256 digest`);
  for (const field of ['runId', 'runAttempt']) check(Number.isSafeInteger(options[field]) && options[field] > 0, `${field} must be a positive safe integer`);
}

export function parseProtectedEvidenceArgs(argv) {
  if (argv.length === 1 && argv[0] === '--help') return { help: true };
  const options = {};
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const name = flag?.startsWith('--') ? flag.slice(2) : '';
    check(Object.hasOwn(FIELDS, name), `unknown collector option: ${flag}`);
    const field = FIELDS[name];
    check(!Object.hasOwn(options, field), `duplicate collector option: ${flag}`);
    const value = argv[index + 1];
    check(typeof value === 'string' && value.length > 0 && !value.startsWith('--'), `${flag} requires a value`);
    if (field === 'runId' || field === 'runAttempt') {
      check(/^[1-9]\d*$/.test(value), `${flag} must be a positive decimal integer`);
      options[field] = Number(value);
    } else options[field] = value;
  }
  validateProtectedEvidenceOptions(options);
  return options;
}

/** Producer code and release-manifest expectations belong to this exact clean candidate checkout. */
export async function verifyProtectedCollectorCheckout({ root, sourceRevision, outputDirectory }) {
  const environment = { ...process.env };
  for (const name of Object.keys(environment)) if (/^GIT_/i.test(name)) delete environment[name];
  environment.GIT_OPTIONAL_LOCKS = '0';
  const git = (args) => execFileSync('git', args, {
    cwd: root, env: environment, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024, windowsHide: true,
  }).trim();
  same(keyFor(git(['rev-parse', '--show-toplevel'])), keyFor(root), 'collector checkout root');
  same(git(['rev-parse', 'HEAD']), sourceRevision, 'collector checkout source revision');
  const entries = git(['ls-files', '-v', '-z']).split('\0').filter(Boolean);
  check(entries.every((entry) => entry[0] === entry[0].toUpperCase() && entry[0] !== 'S'),
    'collector checkout cannot use skip-worktree or assume-unchanged index flags');
  check(git(['status', '--porcelain=v1', '--untracked-files=normal']) === '', 'collector checkout must be clean');
  // Evidence must not self-dirty the checkout, or hide source edits through a status exclusion.
  git(['check-ignore', '--no-index', '--', relative(root, outputDirectory)]);
  return { root, sourceRevision, worktreeDirty: false };
}

function ownDirectory(path) {
  assertDirectoryChain(dirname(path), { create: true });
  mkdirSync(path);
  const identity = lstatSync(path);
  const assertOwned = () => {
    assertDirectoryChain(path);
    check(identityMatches(identity, lstatSync(path)), `directory identity changed; replacement must remain untouched: ${path}`);
  };
  return { path, assertOwned };
}

/** Non-overwriting publication; original files and unexpected replacement directories are never removed. */
async function publishJson(directory, name, value) {
  directory.assertOwned();
  const temporary = join(directory.path, `.${name}.${randomUUID()}.tmp`);
  const path = join(directory.path, name);
  await writeFile(temporary, encode(value), { flag: 'wx' });
  directory.assertOwned();
  linkSync(temporary, path);
  unlinkSync(temporary);
  return path;
}

async function readRecord(root, path) {
  const bytes = await readBoundedFile(root, path, 1024 * 1024);
  return { bytes, record: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) };
}

function validateProcessReceipt(receipt, { profile, root, record, report, output, startedAt, completedAt }) {
  check(receipt?.schemaVersion === 1 && receipt.suite === profile.producerSuite && receipt.consumerCleanupComplete === true,
    `retained process receipt must confirm ${profile.producerSuite} execution and consumer cleanup`);
  same(receipt.packageIdentity, record.package, 'receipt package identity');
  same(receipt.archiveManifestSha256, record.manifest.sha256, 'receipt archive manifest');
  const target = PLATFORM_PACKAGES.find((entry) => entry.target === receipt.target);
  check(target && target.os === report.environment.platform && target.arch === report.environment.arch,
    'receipt native target must match the observed runtime');
  check(profile.build(report).archives.some((entry) => entry.name === platformPackageName('ndarx', receipt.target)),
    'receipt native target must match the measured platform archive');
  check(typeof receipt.packageRoot === 'string' && receipt.packageRoot === resolve(receipt.packageRoot), 'receipt requires an absolute installed package root');
  for (const [field, wanted] of profile.artifactPaths(report, receipt.packageRoot, receipt.target)) {
    same(field, wanted, 'report installed package artifact path');
  }
  const entrypoint = join(root, 'benchmarks', profile.entrypoint);
  same(receipt.producer?.command, process.execPath, 'receipt Node executable');
  same(receipt.producer?.entrypoint, entrypoint, 'receipt producer entrypoint');
  same(receipt.producer?.args, [...(profile.exposeGc === false ? [] : ['--expose-gc']), entrypoint,
    '--package-root', receipt.packageRoot,
    '--release-provenance', join(receipt.packageRoot, 'benchmark-release-provenance.json'),
    ...profile.passthrough(output)], 'receipt fixed producer arguments');
  const execution = receipt.producer.execution;
  check(Number.isSafeInteger(execution?.pid) && execution.pid > 0 && execution.status === 0 && execution.signal === null,
    'receipt requires a successful owned child process execution');
  const begin = timestamp(execution.startedAt);
  const end = timestamp(execution.completedAt);
  check(begin >= timestamp(startedAt) && end >= begin && end <= timestamp(completedAt), 'process receipt lies outside collection interval');
  check(timestamp(report.generatedAt) >= begin && timestamp(report.generatedAt) <= end, 'report timestamp lies outside producer execution');
  profile.validateExecution?.(report, execution);
  check(typeof receipt.producer.stdout === 'string' && typeof receipt.producer.stderr === 'string'
    && Buffer.byteLength(receipt.producer.stdout) + Buffer.byteLength(receipt.producer.stderr) <= 1024 * 1024,
  'producer diagnostic capture must be bounded to 1 MiB');
}

/** Dependency injection is for functional tests; the CLI always uses the real checkout, archive and process owners. */
async function collect(profile, options, {
  root = process.cwd(), verifyCandidate = verifyCandidateRecord, verifyCheckout = verifyProtectedCollectorCheckout,
  runRetained = runRetainedBenchmark, now = () => new Date().toISOString(), environment = process.env,
  hostLockDirectory = defaultHostMeasurementLockDirectory(), measurementLease, signal, afterObservation,
} = {}) {
  const SUITE = profile.suite;
  validateProtectedEvidenceOptions(options);
  abortIfNeeded(signal);
  root = assertDirectoryChain(resolve(root));
  if (verifyCheckout === verifyProtectedCollectorCheckout) {
    same(keyFor(root), keyFor(fileURLToPath(new URL('../', import.meta.url))), 'collector implementation checkout');
  }
  const paths = Object.fromEntries(['baselineEnvelope', 'candidateRecord', 'releaseDirectory', 'observationsDirectory', 'outputDirectory']
    .map((field) => [field, assertPathBelow(root, resolve(root, options[field]), field)]));
  const inputRoots = [dirname(paths.baselineEnvelope), paths.candidateRecord, paths.releaseDirectory, paths.observationsDirectory];
  for (const input of inputRoots) check(!belowOrEqual(input, paths.outputDirectory) && !belowOrEqual(paths.outputDirectory, input),
    'collection output must be separate from immutable input directories');
  const expected = { repository: options.repository, sourceRevision: options.sourceRevision, runId: options.runId,
    runAttempt: options.runAttempt, manifestSha256: options.manifestSha256, observationsSha256: options.observationsSha256 };
  const checkout = () => verifyCheckout({ root, sourceRevision: options.sourceRevision, outputDirectory: paths.outputDirectory });
  assertDirectoryChain(paths.releaseDirectory);
  assertDirectoryChain(paths.observationsDirectory);
  let lease;
  let borrow;
  let ownsLease = false;
  let output;
  let markerIdentity;
  let preserveLock = false;
  let success = false;
  const publishedSuccess = [];
  const retractedSuccess = new Set();
  // This in-process capability retains the original directory/file snapshots.
  // A parent collector must not rediscover ownership from summary path names.
  const retractSummary = () => {
    const failures = [];
    for (const published of publishedSuccess) {
      if (retractedSuccess.has(published.path)) continue;
      try {
        output.assertOwned();
        check(unchangedFile(published.identity, lstatSync(published.path)),
          `published summary identity changed; replacement must remain untouched: ${published.path}`);
        unlinkSync(published.path);
        retractedSuccess.add(published.path);
      } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures,
      `original collection summaries could not all be retracted: ${failures.map((error) => error.message).join('; ')}`);
  };
  const attemptId = randomUUID();
  const startedAt = now();
  timestamp(startedAt);
  const releaseLock = (completing = false) => {
    if (completing) assertProtectedMeasurementLeaseOwned(lease, { hostLockDirectory });
    if (borrow) {
      finishProtectedMeasurementBorrow(borrow);
      borrow = null;
    }
    if (!lease || !ownsLease || preserveLock) return;
    check(releaseProtectedMeasurementLease(lease).released, 'measurement lock remains preserved');
    lease = null;
  };
  try {
    abortIfNeeded(signal);
    if (measurementLease !== undefined) {
      borrow = borrowProtectedMeasurementLease(measurementLease, { hostLockDirectory });
      lease = measurementLease;
    } else {
      lease = await acquireProtectedMeasurementLease({ hostLockDirectory,
        owner: { attemptId, startedAt, outputDirectory: paths.outputDirectory } });
      ownsLease = true;
    }
    // Even a rejected concurrent collector must not hash archives or load large
    // baseline reports while another collector is measuring on this account.
    const input = await readRecord(root, paths.candidateRecord);
    const verifyInputs = async () => {
      abortIfNeeded(signal);
      same((await readRecord(root, paths.candidateRecord)).bytes, input.bytes, 'original candidate record bytes');
      const verified = await verifyCandidate({ record: input.record, releaseDirectory: paths.releaseDirectory,
        observationsDirectory: paths.observationsDirectory, root, expected });
      same((await readRecord(root, paths.candidateRecord)).bytes, input.bytes, 'original candidate record bytes');
      abortIfNeeded(signal);
      return verified;
    };
    await checkout();
    await verifyInputs();
    const baseline = await readProtectedEvidence(paths.baselineEnvelope);
    const checkedBaseline = profile.verify(baseline.envelope, baseline.files);
    check(baseline.envelope.role === 'baseline', 'collector requires a reviewed baseline envelope');
    // Resolve a flavor only from the original reviewed baseline while holding
    // the shared measurement lock, never from caller-controlled producer flags.
    profile = profile.forBaseline?.(checkedBaseline) ?? profile;
    await profile.validateBaseline(checkedBaseline, { root });
    const childEnvironment = profile.environment(checkedBaseline, environment);
    output = ownDirectory(paths.outputDirectory);
    const marker = await publishJson(output, 'collection.in-progress.json', { schemaVersion: 1, suite: SUITE, attemptId, startedAt, acceptanceEstablished: false });
    markerIdentity = lstatSync(marker);
    const candidateDirectory = ownDirectory(join(output.path, 'candidate'));
    const reportsDirectory = ownDirectory(join(candidateDirectory.path, 'reports'));
    const processesDirectory = ownDirectory(join(output.path, 'processes'));
    const owned = () => {
      output.assertOwned(); candidateDirectory.assertOwned(); reportsDirectory.assertOwned(); processesDirectory.assertOwned();
      assertProtectedMeasurementLeaseOwned(lease, { hostLockDirectory });
      check(unchangedFile(markerIdentity, lstatSync(marker)), 'collection marker identity changed');
    };
    const envelope = { ...baseline.envelope, role: 'candidate', observations: [] };
    const files = new Map();
    const names = { [profile.contractField]: profile.contractFile, policy: 'policy.json', hostProfile: 'host-profile.json', baselineReview: 'baseline-review.json' };
    for (const [field, name] of Object.entries(names)) {
      const bytes = baseline.files.get(baseline.envelope[field].file);
      await writeFile(join(candidateDirectory.path, name), bytes, { flag: 'wx' });
      envelope[field] = reference(name, bytes);
      files.set(name, bytes);
    }
    const receipts = [];
    const processReports = [];
    const validateReceiptBytes = async () => {
      for (const [index, ref] of processReports.entries()) {
        same(await readBoundedFile(output.path, join(output.path, ref.file), 8 * 1024 * 1024, ref.sizeBytes),
          encode(receipts[index]), 'original process receipt bytes');
      }
    };
    const packageRoots = new Set();
    let previousEnd = -Infinity;
    let previousArtifactDetails;
    for (let index = 0; index < profile.observations; index += 1) {
      owned();
      for (const [file, original] of files) {
        same(await readBoundedFile(candidateDirectory.path, join(candidateDirectory.path, file), MAX_PROTECTED_REPORT_BYTES,
          original.length), original, 'previously retained evidence bytes');
      }
      await validateReceiptBytes();
      await verifyInputs();
      await checkout();
      const currentBaseline = await readProtectedEvidence(paths.baselineEnvelope);
      same(currentBaseline.document.sha256, baseline.document.sha256, 'original baseline envelope bytes');
      const reportPath = join(reportsDirectory.path, `${index + 1}.json`);
      let observationStart = now();
      if (timestamp(observationStart) <= previousEnd) { await delay(1, undefined, { signal }); observationStart = now(); }
      check(timestamp(observationStart) > previousEnd, 'wall clock must advance between sequential observations');
      check(timestamp(observationStart) >= timestamp(checkedBaseline.review.reviewedAt), 'candidate observation predates baseline review');
      const reportContext = { sourceRevision: options.sourceRevision, packageIdentity: input.record.package,
        manifestSha256: options.manifestSha256, buildIdentity: input.record.buildIdentity };
      let inspected;
      let inspectionStarted = false;
      const afterProducer = profile.inspectInstalled ? async (context) => {
        check(!inspectionStarted, 'installed consumer must be inspected exactly once');
        inspectionStarted = true;
        owned();
        const bytes = await readBoundedFile(candidateDirectory.path, reportPath, MAX_PROTECTED_REPORT_BYTES);
        const report = await profile.validateReport(bytes, reportContext);
        await profile.inspectInstalled(report, context, reportContext);
        inspected = { bytes, packageRoot: context.packageRoot, target: context.target,
          producer: structuredClone({ command: context.producer.command, entrypoint: context.producer.entrypoint,
            args: context.producer.args, execution: context.producer.result?.execution }) };
      } : undefined;
      const receipt = await runRetained({ releaseDirectory: paths.releaseDirectory, suite: profile.producerSuite,
        passthrough: profile.passthrough(reportPath) },
      { root, environment: childEnvironment, signal, stdio: 'pipe', maxBuffer: 1024 * 1024, afterProducer });
      if (receipt?.consumerCleanupComplete === false) throw Object.assign(
        new Error('retained process receipt reports incomplete consumer cleanup'), { consumerCleanupComplete: false });
      abortIfNeeded(signal);
      const observationEnd = now();
      check(timestamp(observationEnd) > timestamp(observationStart), 'observation must have a positive wall-clock interval');
      owned();
      const bytes = await readBoundedFile(candidateDirectory.path, reportPath, MAX_PROTECTED_REPORT_BYTES);
      if (profile.inspectInstalled) {
        same(bytes, inspected?.bytes, 'report bytes verified before installed consumer cleanup');
        same(receipt.packageRoot, inspected.packageRoot, 'inspected consumer root');
        same(receipt.target, inspected.target, 'inspected consumer target');
        const { command, entrypoint, args, execution } = receipt.producer ?? {};
        same({ command, entrypoint, args, execution }, inspected.producer, 'inspected producer receipt');
      }
      const report = await profile.validateReport(bytes, reportContext);
      validateProcessReceipt(receipt, { profile, root, record: input.record, report, output: reportPath, startedAt: observationStart, completedAt: observationEnd });
      for (const consumer of profile.consumerRoots?.(report) ?? [receipt.packageRoot]) {
        check(!packageRoots.has(keyFor(consumer)), 'each observation must use a fresh installed consumer and isolated package path');
        packageRoots.add(keyFor(consumer));
      }
      profile.validateConditions(report, checkedBaseline);
      const build = profile.build(report);
      if (profile.artifactDetails) {
        const details = profile.artifactDetails(report);
        if (index > 0) same(details, previousArtifactDetails, 'single retained candidate artifact details');
        previousArtifactDetails = details;
      }
      for (const archive of build.archives) check(input.record.archives.some((entry) => entry.name === archive.name
        && entry.file === archive.file && entry.sha256 === archive.sha256), 'report archive identities must belong to the candidate record');
      if (index === 0) envelope.build = build;
      else same(build, envelope.build, 'single retained candidate build');
      const observation = { id: randomUUID(), startedAt: observationStart, completedAt: observationEnd,
        report: reference(`reports/${index + 1}.json`, bytes) };
      check(!envelope.observations.some((entry) => entry.report.sha256 === observation.report.sha256), 'duplicate original report digest');
      envelope.observations.push(observation);
      files.set(observation.report.file, bytes);
      receipts.push({ observationId: observation.id, ...receipt });
      await publishJson(processesDirectory, `${index + 1}.json`, receipts.at(-1));
      processReports.push(reference(`processes/${index + 1}.json`, encode(receipts.at(-1))));
      previousEnd = timestamp(observationEnd);
      await afterObservation?.({ index, outputDirectory: output.path });
    }
    owned();
    profile.verify(envelope, files);
    await publishJson(candidateDirectory, 'envelope.json', envelope);
    const envelopePath = join(candidateDirectory.path, 'envelope.json');
    const candidate = await readProtectedEvidence(envelopePath);
    await verifyInputs();
    await checkout();
    const finalBaseline = await readProtectedEvidence(paths.baselineEnvelope);
    same(finalBaseline.document.sha256, baseline.document.sha256, 'original baseline envelope bytes');
    const verdict = profile.evaluate(finalBaseline, candidate);
    const verdictPath = await publishJson(output, 'verdict.json', verdict);
    if (verdict.exitCode !== 2) publishedSuccess.push({ path: verdictPath, identity: lstatSync(verdictPath) });
    check(verdict.exitCode !== 2, `protected collection is invalid: ${verdict.reasons.join('; ')}`);
    abortIfNeeded(signal);
    owned();
    // A baseline/record or completed report changed during validation cannot inherit this verdict.
    same((await readProtectedEvidence(envelopePath)).document.sha256, candidate.document.sha256, 'candidate envelope bytes');
    await verifyInputs();
    await checkout();
    same((await readProtectedEvidence(paths.baselineEnvelope)).document.sha256, baseline.document.sha256, 'original baseline envelope bytes');
    same((await readProtectedEvidence(envelopePath)).document.sha256, candidate.document.sha256, 'candidate envelope bytes');
    await validateReceiptBytes();
    const verdictBytes = encode(verdict);
    same(await readBoundedFile(output.path, verdictPath, MAX_PROTECTED_REPORT_BYTES, verdictBytes.length), verdictBytes,
      'original verdict bytes');
    abortIfNeeded(signal);
    const receipt = { schemaVersion: 1, suite: SUITE, attemptId, startedAt, completedAt: now(), acceptanceEstablished: false,
      candidate: expected, candidateRecord: reference(relative(root, paths.candidateRecord).split(sep).join('/'), input.bytes),
      runner: { root, sourceRevision: options.sourceRevision, worktreeDirty: false },
      documents: { baseline: baseline.document, candidate: candidate.document }, observations: receipts, processReports,
      verdict: { ...reference('verdict.json', verdictBytes), status: verdict.status, exitCode: verdict.exitCode },
      authority: { workflowAuthenticated: false, baselineReviewAuthorized: false, physicalHostControlEstablished: false } };
    check(timestamp(receipt.completedAt) >= previousEnd, 'collection completion predates its observations');
    output.assertOwned();
    const currentMarker = lstatSync(marker);
    check(unchangedFile(markerIdentity, currentMarker), 'collection marker identity changed');
    const receiptPath = await publishJson(output, 'collection.json', receipt);
    publishedSuccess.push({ path: receiptPath, identity: lstatSync(receiptPath) });
    abortIfNeeded(signal);
    releaseLock(true);
    output.assertOwned();
    check(unchangedFile(lstatSync(marker), markerIdentity), 'collection marker identity changed');
    unlinkSync(marker);
    success = true;
    return { receipt, verdict, envelopePath, retractSummary, summaryDocuments: {
      collection: reference('collection.json', encode(receipt)), verdict: reference('verdict.json', verdictBytes),
    } };
  } catch (error) {
    preserveLock = error.measurementLockPreserved === true || error.cleanupComplete === false || error.consumerCleanupComplete === false;
    if (lease) {
      if (preserveLock) preserveProtectedMeasurementLease(lease, `collection cleanup is uncertain: ${error.message}`);
      else {
        try { assertProtectedMeasurementLeaseOwned(lease, { hostLockDirectory }); }
        catch (ownershipError) { preserveProtectedMeasurementLease(lease, ownershipError.message); }
      }
      preserveLock = getProtectedMeasurementLeaseState(lease).preserved;
    }
    if (output) {
      for (const published of publishedSuccess) {
        try {
          output.assertOwned();
          if (identityMatches(published.identity, lstatSync(published.path))) unlinkSync(published.path);
        } catch { /* Preserve any concurrent replacement rather than deleting by name. */ }
      }
      try { await publishJson(output, 'collection.failed.json', { schemaVersion: 1, suite: SUITE, attemptId, startedAt,
        failedAt: now(), acceptanceEstablished: false, error: String(error.message).slice(0, 4096),
        measurementLockPreserved: preserveLock, code: error.code ?? null }); }
      catch (markerError) { error.message += `; failure marker could not be written: ${markerError.message}`; }
    }
    throw error;
  } finally {
    if (!success && (lease || borrow)) {
      try { releaseLock(); }
      catch { /* An altered/nonempty lock remains evidence and must never be force-removed. */ }
    }
  }
}

/** The total deadline includes validation/install/cleanup, not only bounded benchmark children. */
export async function collectProtectedEvidence(profile, options, dependencies = {}) {
  const { collectionTimeoutMs = 90 * 60 * 1000, signal, ...rest } = dependencies;
  check(Number.isSafeInteger(collectionTimeoutMs) && collectionTimeoutMs > 0 && collectionTimeoutMs <= 90 * 60 * 1000,
    'collection timeout must be a positive integer no greater than 90 minutes');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), collectionTimeoutMs);
  const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  try { return await collect(profile, Object.freeze({ ...options }), { ...rest, signal: combined }); }
  finally { clearTimeout(timer); }
}

export async function runProtectedCollectionCli(profile, argv = process.argv.slice(2)) {
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  try {
    const options = parseProtectedEvidenceArgs(argv);
    if (options.help) {
      console.log(`Usage: node scripts/${profile.cli} ${Object.keys(FIELDS).map((key) => `--${key} <value>`).join(' ')}\n${profile.description}; no workflow, review or host authority is established.`);
      return 0;
    }
    const { verdict } = await collectProtectedEvidence(profile, options, { signal: controller.signal });
    console.log(`${verdict.status}; collection complete, acceptanceEstablished: false`);
    return verdict.exitCode;
  } catch (error) { console.error(error.message); return 2; }
  finally { process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt); }
}
