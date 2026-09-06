import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureBuildIdentity } from '../tests/support/candidate-observation-fixture.mjs';
import { javascriptClosureMetadata } from './artifact-provenance.mjs';
import { encode, fixture } from '../tests/support/protected-evidence-fixture.mjs';
import { BENCHMARK_THREAD_ENV_KEYS } from '../benchmarks/environment.mjs';
import { readProtectedEvidence } from '../benchmarks/evaluate-protected-evidence.mjs';
import { evaluateProtectedEvidence } from '../benchmarks/protected-baseline-schema.mjs';
import {
  collectProtectedNativeEvidence, parseProtectedNativeEvidenceArgs,
  verifyProtectedCollectorCheckout,
} from './collect-protected-native-evidence.mjs';

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const missing = async (path) => assert.rejects(readFile(path), { code: 'ENOENT' });
const CLI_KEYS = [
  ['baseline-envelope', 'baselineEnvelope'], ['candidate-record', 'candidateRecord'],
  ['release-directory', 'releaseDirectory'], ['observations-directory', 'observationsDirectory'],
  ['output-directory', 'outputDirectory'], ['repository', 'repository'],
  ['source-revision', 'sourceRevision'], ['run-id', 'runId'], ['run-attempt', 'runAttempt'],
  ['manifest-sha256', 'manifestSha256'], ['observations-sha256', 'observationsSha256'],
];
const cliArgs = (options) => CLI_KEYS.flatMap(([flag, key]) => [`--${flag}`, String(options[key])]);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const nativeBytes = Buffer.from('TEST ONLY: synthetic native comparison artifact');
const nativeDescriptor = { sha256: digest(nativeBytes), sizeBytes: nativeBytes.length };
const javascriptBytes = new Map([
  ['experimental.js', Buffer.from('/* TEST ONLY: synthetic comparison experimental module */\n')],
  ['index.js', Buffer.from('/* TEST ONLY: synthetic comparison stable module */\n')],
]);
const javascriptArtifacts = [...javascriptBytes].map(([relativePath, bytes]) => ({
  relativePath, sha256: digest(bytes), sizeBytes: bytes.length,
}));

function bindReportPaths(report, packageRoot) {
  const source = report.source;
  source.stableEntry = join(packageRoot, 'dist', 'index.js');
  source.experimentalEntry = join(packageRoot, 'dist', 'experimental.js');
  source.nativeArtifact.path = join(packageRoot, 'ndarx.linux-x64-gnu.node');
  source.loadedJavaScriptClosure.root = join(packageRoot, 'dist');
  for (const artifact of source.loadedJavaScriptArtifacts) artifact.path = join(packageRoot, 'dist', artifact.relativePath);
  source.releaseProvenance.path = join(packageRoot, 'benchmark-release-provenance.json');
}

function bindInstalledReport(report, packageRoot) {
  report.source.nativeArtifact = { ...report.source.nativeArtifact, ...nativeDescriptor };
  report.source.loadedJavaScriptArtifacts = javascriptArtifacts.map((entry) => ({ ...entry,
    modifiedAt: report.source.nativeArtifact.modifiedAt }));
  report.source.loadedJavaScriptClosure = javascriptClosureMetadata('', javascriptArtifacts);
  bindReportPaths(report, packageRoot);
  const release = { schemaVersion: 1, packageRoot, packageIdentity: report.source.packageIdentity,
    manifestSha256: report.source.releaseProvenance.manifestSha256, archives: report.source.releaseProvenance.archives };
  const bytes = encode(release);
  report.source.releaseProvenance.sha256 = digest(bytes);
  return bytes;
}

async function writeBundle(directory, input) {
  await mkdir(directory, { recursive: true });
  for (const [file, bytes] of input.files) {
    const path = join(directory, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  const path = join(directory, 'envelope.json');
  await writeFile(path, encode(input.envelope));
  return path;
}

async function setup(t, pair = fixture()) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-protected-collector-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const buildIdentity = structuredClone(fixtureBuildIdentity('c'.repeat(40)));
  buildIdentity.javascriptClosures.comparison = javascriptClosureMetadata('', javascriptArtifacts);
  const record = {
    repository: 'fixture/ndarx', sourceRevision: 'c'.repeat(40),
    package: { name: 'ndarx', version: '0.1.0-alpha.2' },
    workflow: { runId: 123, runAttempt: 2 },
    manifest: { file: 'manifest.json', sha256: 'd'.repeat(64) },
    observations: { manifest: { file: 'manifest.json', sha256: 'e'.repeat(64) } },
    buildIdentity,
    archives: pair.candidate.envelope.build.archives,
  };
  const options = {
    baselineEnvelope: await writeBundle(join(root, 'baseline'), pair.baseline),
    candidateRecord: join(root, 'candidate-record.json'),
    releaseDirectory: join(root, 'release'), observationsDirectory: join(root, 'alpha-observations'),
    outputDirectory: join(root, 'protected'), repository: record.repository,
    sourceRevision: record.sourceRevision, runId: record.workflow.runId, runAttempt: record.workflow.runAttempt,
    manifestSha256: record.manifest.sha256, observationsSha256: record.observations.manifest.sha256,
  };
  await writeFile(options.candidateRecord, encode(record));
  await mkdir(options.releaseDirectory);
  await mkdir(options.observationsDirectory);
  await mkdir(join(root, 'benchmarks'));
  await writeFile(join(root, 'benchmarks', 'comparison-cases.json'),
    pair.baseline.files.get(pair.baseline.envelope.caseManifest.file));
  // The verifier injection stands in for archive validation, not for report or
  // protected-envelope validation. Its immutable bytes are rechecked each time.
  const retainedPath = join(options.releaseDirectory, 'retained-archive.fixture');
  const retainedBytes = Buffer.from('immutable retained archive fixture');
  await writeFile(retainedPath, retainedBytes);
  const archives = { manifest: { root: record.archives.find((entry) => entry.name === 'ndarx'),
    platforms: [{ ...record.archives.find((entry) => entry.name !== 'ndarx'), target: 'linux-x64-gnu' }] },
  platformNativeArtifacts: new Map([['linux-x64-gnu', nativeDescriptor]]) };
  const control = {};
  const calls = [];
  const events = [];
  const originalReports = [];
  let active = 0;
  let verifierCalls = 0;
  let clock = Date.parse('2026-09-06T12:00:00.000Z');
  const now = () => new Date(clock += 1000).toISOString();
  const dependencies = {
    root, hostLockDirectory: join(root, 'host.lock'), now,
    environment: { NDARX_FORCE_WASM: '1', RAYON_NUM_THREADS: '8' },
    verifyCheckout: async ({ root: actualRoot, sourceRevision }) => {
      assert.equal(actualRoot, root);
      assert.equal(sourceRevision, record.sourceRevision);
      return { root, sourceRevision, worktreeDirty: false };
    },
    verifyCandidate: async (input) => {
      verifierCalls += 1;
      assert.equal(input.root, root);
      assert.equal(input.releaseDirectory, options.releaseDirectory);
      assert.equal(input.observationsDirectory, options.observationsDirectory);
      assert.deepEqual(input.record, record);
      assert.deepEqual(input.expected, {
        repository: options.repository, sourceRevision: options.sourceRevision,
        runId: options.runId, runAttempt: options.runAttempt,
        manifestSha256: options.manifestSha256, observationsSha256: options.observationsSha256,
      });
      assert.deepEqual(await readFile(retainedPath), retainedBytes, 'retained archive bytes changed');
      return { record, stagingDirectory: options.releaseDirectory,
        manifestSha256: record.manifest.sha256, observationsSha256: record.observations.manifest.sha256 };
    },
    runRetained: async (input, context) => {
      assert.equal(++active, 1, 'retained consumers must never overlap');
      const index = calls.length;
      calls.push({ input, context });
      const consumer = join(root, `consumer-${control.consumerIndex ?? index + 1}`);
      const packageRoot = join(consumer, 'node_modules', 'ndarx');
      try {
        assert.equal(input.suite, 'comparison');
        assert.equal(input.releaseDirectory, options.releaseDirectory);
        assert.equal(context.root, root);
        assert.ok(context.signal instanceof AbortSignal, 'the producer must receive the collection cancellation signal');
        assert.equal(typeof context.afterProducer, 'function', 'installed bytes must be inspected before cleanup');
        assert.deepEqual(input.passthrough.slice(0, 3), ['--threads', '1', '--output']);
        assert.equal(input.passthrough.length, 4, 'no quick, subset, or policy overrides may leak through');
        for (const key of BENCHMARK_THREAD_ENV_KEYS) assert.equal(context.environment[key], '1', key);
        assert.equal(context.environment.NDARX_FORCE_WASM, undefined);
        const startedAt = now();
        const report = JSON.parse(pair.candidate.files.get(`reports/${index + 1}.json`));
        report.generatedAt = now();
        const releaseBytes = bindInstalledReport(report, packageRoot);
        for (const [relativePath, bytes] of javascriptBytes) {
          const path = join(packageRoot, 'dist', relativePath);
          await mkdir(dirname(path), { recursive: true });
          await writeFile(path, bytes);
        }
        await writeFile(report.source.nativeArtifact.path, nativeBytes);
        await writeFile(report.source.releaseProvenance.path, releaseBytes);
        const bytes = Buffer.from(`${JSON.stringify(report, null, 2)}\n`);
        originalReports.push(bytes);
        const output = input.passthrough[3];
        await mkdir(dirname(output), { recursive: true });
        await writeFile(output, bytes);
        const completedAt = now();
        const entrypoint = join(root, 'benchmarks', 'comparison-report.mjs');
        const receipt = {
          schemaVersion: 1, suite: 'comparison', target: 'linux-x64-gnu',
          packageIdentity: record.package, archiveManifestSha256: record.manifest.sha256, packageRoot,
          producer: { command: process.execPath, entrypoint, stdout: '', stderr: '',
            args: ['--expose-gc', entrypoint, '--package-root', packageRoot,
              '--release-provenance', join(packageRoot, 'benchmark-release-provenance.json'), ...input.passthrough],
            execution: { pid: 123, startedAt, completedAt, status: 0, signal: null } },
          consumerCleanupComplete: true,
        };
        const hook = { suite: 'comparison', packageRoot, target: receipt.target, archives, buildIdentity,
          manifestSha256: record.manifest.sha256, signal: context.signal,
          producer: { command: receipt.producer.command, entrypoint, args: [...receipt.producer.args],
            result: { execution: structuredClone(receipt.producer.execution) } } };
        const details = { index, packageRoot, report, output, hook };
        await control.beforeHook?.(details);
        context.signal.throwIfAborted();
        if (!control.skipHook) {
          await context.afterProducer(hook);
          events.push(`inspected:${index}`);
          if (control.repeatHook) await context.afterProducer(hook);
        }
        await control.afterHook?.(details);
        context.signal.throwIfAborted();
        return receipt;
      } finally {
        await rm(consumer, { recursive: true, force: true });
        events.push(`cleaned:${index}`);
        active -= 1;
      }
    },
  };
  return { root, pair, record, options, dependencies, calls, originalReports, retainedPath, control, archives, events,
    verifierCalls: () => verifierCalls };
}

async function expectFailed(paths, pattern, message) {
  await assert.rejects(collectProtectedNativeEvidence(paths.options, paths.dependencies), pattern, message);
  await missing(join(paths.options.outputDirectory, 'collection.json'));
  const marker = await readJson(join(paths.options.outputDirectory, 'collection.failed.json'));
  assert.equal(marker.acceptanceEstablished, false);
  return marker;
}

async function checkoutFixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-protected-checkout-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const environment = { ...process.env };
  for (const name of Object.keys(environment)) if (/^GIT_/i.test(name)) delete environment[name];
  const git = (...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: root, env: environment, encoding: 'utf8', timeout: 15_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  git('init', '--quiet');
  git('config', 'user.name', 'Protected collector fixture');
  git('config', 'user.email', 'protected-collector@example.invalid');
  git('config', 'commit.gpgSign', 'false');
  git('config', 'core.excludesFile', join(root, '.git', 'fixture-excludes'));
  await writeFile(join(root, '.git', 'fixture-excludes'), '');
  await writeFile(join(root, '.gitignore'), '/evidence/\n');
  await writeFile(join(root, 'producer.mjs'), 'export const producer = true;\n');
  git('add', '.gitignore', 'producer.mjs');
  git('commit', '--quiet', '-m', 'Create isolated collector checkout fixture');
  return { root, git, sourceRevision: git('rev-parse', 'HEAD'), outputDirectory: join(root, 'evidence', 'fresh-attempt') };
}

test('real checkout verification requires exact clean HEAD and a gitignored output directory', async (t) => {
  const paths = await checkoutFixture(t);
  assert.deepEqual(await verifyProtectedCollectorCheckout(paths), {
    root: paths.root, sourceRevision: paths.sourceRevision, worktreeDirty: false,
  });
  await assert.rejects(verifyProtectedCollectorCheckout({ ...paths, sourceRevision: '0'.repeat(40) }), /revision|HEAD/i);
  await assert.rejects(verifyProtectedCollectorCheckout({ ...paths, outputDirectory: join(paths.root, 'not-ignored') }));
  await mkdir(join(paths.root, 'subdirectory'));
  await assert.rejects(verifyProtectedCollectorCheckout({ ...paths, root: join(paths.root, 'subdirectory') }), /root/i);
  await writeFile(join(paths.root, 'producer.mjs'), 'export const producer = false;\n');
  await assert.rejects(verifyProtectedCollectorCheckout(paths), /clean|dirty/i);
});

test('real checkout verification rejects dirty tracked producers hidden by Git index flags', async (t) => {
  for (const flag of ['--assume-unchanged', '--skip-worktree']) {
    const paths = await checkoutFixture(t);
    paths.git('update-index', flag, '--', 'producer.mjs');
    await writeFile(join(paths.root, 'producer.mjs'), 'export const producer = false;\n');
    assert.equal(paths.git('status', '--porcelain=v1', '--untracked-files=normal'), '', 'the hidden edit must reproduce a clean porcelain status');
    await assert.rejects(verifyProtectedCollectorCheckout(paths), /assume|skip|hidden|index/i);
  }
});

test('real checkout verification ignores inherited Git redirection variables', async (t) => {
  const paths = await checkoutFixture(t);
  const names = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'];
  const previous = new Map(names.map((name) => [name, process.env[name]]));
  try {
    for (const name of names) process.env[name] = join(paths.root, `invalid-${name}`);
    const receipt = await verifyProtectedCollectorCheckout(paths);
    assert.equal(receipt.root, paths.root);
    assert.equal(receipt.sourceRevision, paths.sourceRevision);
    assert.equal(receipt.worktreeDirty, false);
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('CLI accepts the complete tuple and rejects duplicate, unknown, missing, and malformed inputs', async (t) => {
  const { options } = await setup(t);
  const args = cliArgs(options);
  assert.deepEqual(parseProtectedNativeEvidenceArgs(args), options);
  for (const [flag, key] of CLI_KEYS) {
    for (const value of [String(options[key]), 'conflicting-value']) {
      for (const duplicateFirst of [false, true]) {
        const duplicate = [`--${flag}`, value];
        assert.throws(() => parseProtectedNativeEvidenceArgs(duplicateFirst ? [...duplicate, ...args] : [...args, ...duplicate]));
      }
    }
    assert.throws(() => parseProtectedNativeEvidenceArgs(args.filter((_, index) => Math.floor(index / 2) !== CLI_KEYS.findIndex(([name]) => name === flag))));
  }
  for (const addition of [['--quick', 'true'], ['--output-directory'], ['unexpected', 'value']]) {
    assert.throws(() => parseProtectedNativeEvidenceArgs([...args, ...addition]));
  }
  for (const [key, values] of [
    ['repository', ['owner', '../owner/repo']], ['sourceRevision', ['short', 'C'.repeat(40)]],
    ['manifestSha256', ['d'.repeat(63), 'D'.repeat(64)]],
    ['observationsSha256', ['not-a-digest', 'E'.repeat(64)]],
    ['runId', [0, -1, 1.5, '01', Number.MAX_SAFE_INTEGER + 1]], ['runAttempt', [0, '1e2']],
    ['outputDirectory', ['', '--quick']],
  ]) for (const value of values) assert.throws(() => parseProtectedNativeEvidenceArgs(cliArgs({ ...options, [key]: value })));
});

test('real collector CLI cannot load its implementation from a different checkout', async (t) => {
  const paths = await setup(t);
  const entrypoint = fileURLToPath(new URL('./collect-protected-native-evidence.mjs', import.meta.url));
  assert.throws(() => execFileSync(process.execPath, [entrypoint, ...cliArgs(paths.options)], {
    cwd: paths.root, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024, stdio: 'pipe', windowsHide: true,
  }), (error) => error.status === 2 && /collector implementation checkout mismatch/.test(error.stderr));
  assert.equal(existsSync(paths.options.outputDirectory), false);
});

test('collects exactly three sequential retained consumers and verifies their original-byte envelope', async (t) => {
  const paths = await setup(t);
  const { receipt, verdict, envelopePath } = await collectProtectedNativeEvidence(paths.options, paths.dependencies);
  assert.equal(paths.calls.length, 3);
  assert.deepEqual(paths.events, ['inspected:0', 'cleaned:0', 'inspected:1', 'cleaned:1', 'inspected:2', 'cleaned:2']);
  assert.ok(paths.verifierCalls() >= 2, 'candidate archives must be revalidated before sealing');
  assert.equal(envelopePath, join(paths.options.outputDirectory, 'candidate', 'envelope.json'));
  const candidate = await readProtectedEvidence(envelopePath);
  const baseline = await readProtectedEvidence(paths.options.baselineEnvelope);
  const decision = evaluateProtectedEvidence(baseline, candidate);
  assert.equal(decision.status, 'pass');
  assert.equal(decision.acceptanceEstablished, false);
  assert.equal(verdict.status, decision.status);
  assert.equal(receipt.acceptanceEstablished, false);
  assert.notDeepEqual(candidate.envelope.build, baseline.envelope.build, 'a candidate is allowed to change the retained build');
  assert.equal(candidate.envelope.observations.length, 3);
  assert.equal(new Set(candidate.envelope.observations.map(({ id }) => id)).size, 3);
  for (const key of ['caseManifest', 'policy', 'hostProfile', 'baselineReview']) {
    assert.equal(candidate.envelope[key].sha256, baseline.envelope[key].sha256);
    assert.equal(candidate.envelope[key].sizeBytes, baseline.envelope[key].sizeBytes);
    assert.deepEqual(candidate.files.get(candidate.envelope[key].file), baseline.files.get(baseline.envelope[key].file));
  }
  for (const [index, observation] of candidate.envelope.observations.entries()) {
    assert.equal(observation.report.file, `reports/${index + 1}.json`);
    assert.deepEqual(candidate.files.get(observation.report.file), paths.originalReports[index], 'reports may not be rewritten while wrapping');
  }
  assert.deepEqual(await readJson(join(paths.options.outputDirectory, 'collection.json')), receipt);
  await missing(join(paths.options.outputDirectory, 'collection.in-progress.json'));
  await missing(join(paths.options.outputDirectory, 'collection.failed.json'));
  await assert.rejects(readdir(paths.dependencies.hostLockDirectory), { code: 'ENOENT' });
});

test('a stable regression is a collected verdict, never performance acceptance', async (t) => {
  const paths = await setup(t, fixture(undefined, [89, 89, 89]));
  const { verdict, receipt } = await collectProtectedNativeEvidence(paths.options, paths.dependencies);
  assert.equal(paths.calls.length, 3);
  assert.equal(verdict.status, 'regression');
  assert.equal(verdict.exitCode, 1);
  assert.equal(verdict.acceptanceEstablished, false);
  assert.equal(receipt.acceptanceEstablished, false);
});

test('the real comparison producer accepts the collected argument tuple in help-only mode', async (t) => {
  const paths = await setup(t);
  const { receipt } = await collectProtectedNativeEvidence(paths.options, paths.dependencies);
  const args = [...receipt.observations[0].producer.args];
  args[1] = fileURLToPath(new URL('../benchmarks/comparison-report.mjs', import.meta.url));
  // Help is last so the real parser checks every constructed flag first. This
  // proves the argument seam, not benchmark execution or timing defaults.
  args.push('--help');
  const stdout = execFileSync(process.execPath, args, {
    cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8',
    timeout: 10_000, maxBuffer: 1024 * 1024, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.match(stdout, /Usage:|--threads|--package-root/);
});

test('a malformed first report stops before any second retained consumer', async (t) => {
  const paths = await setup(t);
  const run = paths.dependencies.runRetained;
  paths.dependencies.runRetained = async (...args) => {
    const receipt = await run(...args);
    await writeFile(args[0].passthrough[3], '{incomplete JSON');
    return receipt;
  };
  await expectFailed(paths, /JSON|report|observation/);
  assert.equal(paths.calls.length, 1);
  await assert.rejects(readdir(paths.dependencies.hostLockDirectory), { code: 'ENOENT' });
});

test('comparison requires exactly one installed-consumer inspection and still cleans failed consumers', async (t) => {
  for (const control of ['skipHook', 'repeatHook']) {
    const paths = await setup(t);
    paths.control[control] = true;
    await expectFailed(paths, /inspected|inspection|exactly once|bytes verified/i);
    assert.equal(paths.calls.length, 1);
    assert.equal(paths.events.at(-1), 'cleaned:0');
    assert.equal(existsSync(join(paths.root, 'consumer-1')), false);
  }
});

test('comparison mutation after physical inspection cannot inherit its original report binding', async (t) => {
  const paths = await setup(t);
  paths.control.afterHook = async ({ output, report }) => {
    report.generatedAt = '2026-09-06T12:00:05.001Z';
    await writeFile(output, encode(report));
  };
  await expectFailed(paths, /report bytes verified before installed consumer cleanup/);
  assert.equal(paths.calls.length, 1);
  assert.deepEqual(paths.events, ['inspected:0', 'cleaned:0']);
});

test('cancellation after comparison inspection cleans its consumer and never seals a successful receipt', async (t) => {
  const paths = await setup(t);
  const controller = new AbortController();
  paths.dependencies.signal = controller.signal;
  paths.control.afterHook = async () => controller.abort();
  await expectFailed(paths, /abort|cancel/i);
  assert.equal(paths.calls.length, 1);
  assert.deepEqual(paths.events, ['inspected:0', 'cleaned:0']);
  await assert.rejects(readdir(paths.dependencies.hostLockDirectory), { code: 'ENOENT' });
});

test('valid reports with different host or measurement policy cannot enter the envelope', async (t) => {
  for (const mutate of [
    (report) => { report.environment.cpuModel = 'another host'; },
    (report) => { report.methodology.timing.targetMillisecondsPerRound = 20; },
    (report) => { report.selection.numpyIncluded = false; },
  ]) {
    const paths = await setup(t);
    paths.control.beforeHook = async ({ output, report }) => {
      mutate(report);
      await writeFile(output, encode(report));
    };
    await expectFailed(paths, /host|environment|policy|timing|NumPy|numpy|observation/i);
    assert.equal(paths.calls.length, 1);
  }
});

test('a second report cannot silently switch the retained native build', async (t) => {
  const paths = await setup(t);
  paths.control.beforeHook = async ({ index, output, report }) => {
    if (index === 1) {
      report.source.nativeArtifact.sha256 = '9'.repeat(64);
      await writeFile(output, encode(report));
    }
  };
  await expectFailed(paths, /build|identity|artifact/i);
  assert.equal(paths.calls.length, 2);
});

test('invalid process receipts stop before another consumer and cannot seal valid-looking reports', async (t) => {
  for (const mutate of [
    (receipt) => { receipt.producer.execution.status = 1; },
    (receipt) => { receipt.producer.execution.signal = 'SIGTERM'; },
    (receipt) => { receipt.producer.execution.startedAt = '2026-09-05T00:00:00.000Z'; },
    (receipt) => { receipt.producer.execution.completedAt = receipt.producer.execution.startedAt; },
    (receipt) => { receipt.archiveManifestSha256 = 'f'.repeat(64); },
    (receipt) => { receipt.producer.args.push('--quick'); },
    (receipt) => { receipt.target = 'darwin-arm64'; },
    (receipt) => { receipt.producer.stdout = null; },
    (receipt) => { receipt.producer.stderr = 'x'.repeat(1024 * 1024 + 1); },
  ]) {
    const paths = await setup(t);
    const run = paths.dependencies.runRetained;
    paths.dependencies.runRetained = async (...args) => {
      const receipt = await run(...args);
      mutate(receipt);
      return receipt;
    };
    await expectFailed(paths);
    assert.equal(paths.calls.length, 1);
  }
});

test('reported native and JavaScript artifact paths must belong to the exact installed consumer', async (t) => {
  for (const mutate of [
    (report, root) => { report.source.nativeArtifact.path = join(root, 'wrong-consumer', 'ndarx.linux-x64-gnu.node'); },
    (report) => { report.source.nativeArtifact.path = join(dirname(report.source.nativeArtifact.path), 'ndarx.darwin-arm64.node'); },
    (report, root) => { report.source.stableEntry = join(root, 'wrong-consumer', 'dist', 'index.js'); },
    (report, root) => { report.source.loadedJavaScriptArtifacts[0].path = join(root, 'wrong-consumer', 'dist', 'experimental.js'); },
  ]) {
    const paths = await setup(t);
    paths.control.beforeHook = async ({ output, report }) => {
      mutate(report, paths.root);
      await writeFile(output, encode(report));
    };
    await expectFailed(paths, /native|artifact|entry|consumer|root|path|JavaScript/i);
    assert.equal(paths.calls.length, 1);
  }
});

test('reusing an installed consumer directory is not an independent observation', async (t) => {
  const paths = await setup(t);
  paths.control.consumerIndex = 1;
  await expectFailed(paths, /consumer|package.*root|distinct|fresh|independent/i);
  assert.equal(paths.calls.length, 2);
});

test('candidate record and archive revalidation catches mutation after a valid observation', async (t) => {
  for (const mutate of [
    async (paths) => writeFile(paths.options.candidateRecord, encode({ ...paths.record, repository: 'replaced/ndarx' })),
    async (paths) => writeFile(paths.retainedPath, 'changed retained archive'),
  ]) {
    const paths = await setup(t);
    paths.dependencies.afterObservation = async ({ index }) => { if (index === 0) await mutate(paths); };
    await expectFailed(paths);
    assert.ok(paths.calls.length >= 1 && paths.calls.length <= 3);
  }
});

test('baseline, previous-report, and process-receipt byte mutation cannot be sealed', async (t) => {
  for (const target of ['baseline', 'previous-report', 'process-receipt']) {
    const paths = await setup(t);
    paths.dependencies.afterObservation = async ({ index, outputDirectory }) => {
      if (index !== 0) return;
      const path = target === 'baseline'
        ? join(dirname(paths.options.baselineEnvelope), 'reports', '1.json')
        : target === 'process-receipt' ? join(outputDirectory, 'processes', '1.json')
          : join(outputDirectory, 'candidate', 'reports', '1.json');
      const bytes = await readFile(path);
      await writeFile(path, Buffer.concat([bytes, Buffer.from(' ')]));
    };
    await expectFailed(paths, /changed|digest|size|bytes|validation/i);
    assert.ok(paths.calls.length >= 1 && paths.calls.length <= 3);
  }
});

test('failed checkout or baseline preflight never starts a retained consumer', async (t) => {
  const checkout = await setup(t);
  checkout.dependencies.verifyCheckout = async () => { throw new Error('checkout differs from candidate revision'); };
  await assert.rejects(collectProtectedNativeEvidence(checkout.options, checkout.dependencies), /checkout/);
  assert.equal(checkout.calls.length, 0);
  await missing(join(checkout.options.outputDirectory, 'collection.json'));
  const baseline = await setup(t);
  await writeFile(join(dirname(baseline.options.baselineEnvelope), 'undeclared.json'), '{}');
  await assert.rejects(collectProtectedNativeEvidence(baseline.options, baseline.dependencies), /unexpected|inventory/i);
  assert.equal(baseline.calls.length, 0);
  await missing(join(baseline.options.outputDirectory, 'collection.json'));
});

test('abort before collection and between observations never seals successful evidence', async (t) => {
  const before = await setup(t);
  const beforeController = new AbortController();
  beforeController.abort();
  before.dependencies.signal = beforeController.signal;
  await assert.rejects(collectProtectedNativeEvidence(before.options, before.dependencies), /abort|cancel/i);
  assert.equal(before.calls.length, 0);
  const between = await setup(t);
  const betweenController = new AbortController();
  between.dependencies.signal = betweenController.signal;
  between.dependencies.afterObservation = async ({ index }) => { if (index === 0) betweenController.abort(); };
  await expectFailed(between, /abort|cancel/i);
  assert.equal(between.calls.length, 1);
  await assert.rejects(readdir(between.dependencies.hostLockDirectory), { code: 'ENOENT' });
});

test('unconfirmed consumer cleanup preserves the host lock and failure evidence', async (t) => {
  for (const throws of [false, true]) {
    const paths = await setup(t);
    const run = paths.dependencies.runRetained;
    paths.dependencies.runRetained = async (...args) => {
      const receipt = await run(...args);
      if (throws) throw Object.assign(new Error('consumer timeout; cleanup not confirmed'), { cleanupComplete: false });
      return { ...receipt, consumerCleanupComplete: false };
    };
    await expectFailed(paths, /cleanup/i);
    assert.equal(paths.calls.length, 1);
    assert.ok((await readdir(paths.dependencies.hostLockDirectory)).includes('owner.json'));
    assert.ok((await readdir(join(paths.options.outputDirectory, 'candidate', 'reports'))).includes('1.json'));
  }
});

test('stale output and an existing host lock are preserved without running consumers', async (t) => {
  for (const target of ['output', 'lock']) {
    const paths = await setup(t);
    const directory = target === 'output' ? paths.options.outputDirectory : paths.dependencies.hostLockDirectory;
    await mkdir(directory);
    const sentinel = join(directory, 'do-not-overwrite.txt');
    await writeFile(sentinel, 'existing owner');
    await assert.rejects(collectProtectedNativeEvidence(paths.options, paths.dependencies), /fresh|exist|lock|empty/i);
    assert.equal(paths.calls.length, 0);
    assert.equal(await readFile(sentinel, 'utf8'), 'existing owner');
    await missing(join(paths.options.outputDirectory, 'collection.json'));
  }
});

test('the host lock excludes a second output directory while an observation is running', async (t) => {
  const paths = await setup(t);
  let entered;
  let release;
  const started = new Promise((resolve) => { entered = resolve; });
  const hold = new Promise((resolve) => { release = resolve; });
  const run = paths.dependencies.runRetained;
  let first = true;
  paths.dependencies.runRetained = async (...args) => {
    if (first) { first = false; entered(); await hold; }
    return run(...args);
  };
  const collecting = collectProtectedNativeEvidence(paths.options, paths.dependencies);
  await Promise.race([started, collecting.then(() => assert.fail('collector finished before its first producer'))]);
  let losingCandidateChecks = 0;
  let losingCheckoutChecks = 0;
  const competingDependencies = {
    ...paths.dependencies,
    verifyCandidate: async (...args) => {
      losingCandidateChecks += 1;
      return paths.dependencies.verifyCandidate(...args);
    },
    verifyCheckout: async (...args) => {
      losingCheckoutChecks += 1;
      return paths.dependencies.verifyCheckout(...args);
    },
  };
  try {
    await assert.rejects(collectProtectedNativeEvidence({
      ...paths.options, outputDirectory: join(paths.root, 'another-output'),
    }, competingDependencies), /lock/i);
    assert.equal(paths.calls.length, 0);
    assert.equal(losingCandidateChecks, 0, 'a competing collector must not hash retained archives during measurement');
    assert.equal(losingCheckoutChecks, 0, 'a competing collector must not start checkout preflight during measurement');
  } finally {
    release();
    await collecting;
  }
  assert.equal(paths.calls.length, 3);
});

test('replacing the owned host lock fails collection and never removes the replacement', async (t) => {
  const paths = await setup(t);
  let sentinel;
  paths.dependencies.afterObservation = async ({ index }) => {
    if (index !== 0) return;
    await rename(paths.dependencies.hostLockDirectory, join(paths.root, 'original-host-lock'));
    await mkdir(paths.dependencies.hostLockDirectory);
    sentinel = join(paths.dependencies.hostLockDirectory, 'owner.json');
    await writeFile(sentinel, encode({ owner: 'replacement owner' }));
  };
  await expectFailed(paths, /lock|owner|identity/i);
  assert.deepEqual(await readJson(sentinel), { owner: 'replacement owner' });
});

test('changing owner bytes in place or replacing the owner file preserves the new lock owner', async (t) => {
  for (const replaceFile of [false, true]) {
    const paths = await setup(t);
    const owner = join(paths.dependencies.hostLockDirectory, 'owner.json');
    paths.dependencies.afterObservation = async ({ index }) => {
      if (index !== 2) return;
      if (replaceFile) await rename(owner, join(paths.root, 'original-owner.json'));
      await writeFile(owner, encode({ owner: 'replacement owner' }));
    };
    await expectFailed(paths, /lock|owner|identity|bytes/i);
    assert.deepEqual(await readJson(owner), { owner: 'replacement owner' });
    await missing(join(paths.options.outputDirectory, 'verdict.json'));
  }
});

test('late marker replacement rolls back a pass verdict without deleting the replacement', async (t) => {
  const paths = await setup(t);
  const marker = join(paths.options.outputDirectory, 'collection.in-progress.json');
  paths.dependencies.afterObservation = async ({ index }) => {
    if (index !== 2) return;
    await rename(marker, join(paths.options.outputDirectory, 'original-marker.json'));
    await writeFile(marker, encode({ owner: 'replacement marker' }));
  };
  await expectFailed(paths, /marker|identity/i);
  assert.deepEqual(await readJson(marker), { owner: 'replacement marker' });
  await missing(join(paths.options.outputDirectory, 'verdict.json'));
});

test('input or verdict changes and verifier failure cannot leave a standalone pass', async (t) => {
  for (const target of ['baseline', 'candidate', 'record', 'verdict', 'verifier']) {
    const paths = await setup(t);
    const verify = paths.dependencies.verifyCandidate;
    let changed = false;
    paths.dependencies.verifyCandidate = async (...args) => {
      const result = await verify(...args);
      try {
        await readFile(join(paths.options.outputDirectory, 'verdict.json'));
      } catch (error) {
        if (error.code === 'ENOENT') return result;
        throw error;
      }
      if (!changed) {
        changed = true;
        if (target === 'verifier') throw new Error('late retained verification failed');
        const path = target === 'record' ? paths.options.candidateRecord
          : target === 'baseline' ? join(dirname(paths.options.baselineEnvelope), 'reports', '1.json')
            : target === 'verdict' ? join(paths.options.outputDirectory, 'verdict.json')
              : join(paths.options.outputDirectory, 'candidate', 'reports', '1.json');
        await writeFile(path, Buffer.concat([await readFile(path), Buffer.from(' ')]));
      }
      return result;
    };
    await expectFailed(paths, undefined, `late ${target} mutation must fail collection`);
    assert.equal(changed, true, 'the mutation must occur after the verdict was generated');
    await missing(join(paths.options.outputDirectory, 'verdict.json'));
  }
});

test('an overall collection timeout cancels the active producer and releases a confirmed-clean lock', async (t) => {
  const paths = await setup(t);
  paths.dependencies.collectionTimeoutMs = 2000;
  let started = false;
  paths.dependencies.runRetained = async (_input, { signal }) => {
    started = true;
    assert.ok(signal instanceof AbortSignal);
    if (signal.aborted) throw Object.assign(new Error('collection timeout cancelled producer'), { code: 'ABORT_ERR' });
    await new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('collection timeout cancelled producer'), {
        code: 'ABORT_ERR', cleanupComplete: true,
      })), { once: true });
    });
  };
  await expectFailed(paths, /timeout|cancel|abort/i);
  assert.equal(started, true);
  await assert.rejects(readdir(paths.dependencies.hostLockDirectory), { code: 'ENOENT' });
});

test('cancellation while sealing the final receipt rolls back the receipt and pass verdict', async (t) => {
  const paths = await setup(t);
  const controller = new AbortController();
  const now = paths.dependencies.now;
  const verdict = join(paths.options.outputDirectory, 'verdict.json');
  paths.dependencies.signal = controller.signal;
  paths.dependencies.now = () => {
    const value = now();
    if (paths.calls.length === 3 && existsSync(verdict)) controller.abort();
    return value;
  };
  await expectFailed(paths, /abort|cancel/i);
  assert.equal(paths.calls.length, 3);
  assert.equal(controller.signal.aborted, true);
  await missing(verdict);
  await assert.rejects(readdir(paths.dependencies.hostLockDirectory), { code: 'ENOENT' });
});
