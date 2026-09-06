/**
 * TEST ONLY: real archives, offline npm, owned reporting children, selected
 * isolation and pre-cleanup source binding. Numerical data and ALL worker and
 * parent lifetime declarations are synthetic. The injected command runner keeps
 * actual launch/PID/exit results separately and explicitly substitutes a virtual
 * interval; these tests neither run full timing windows nor establish acceptance.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { collectProtectedWasmEvidence } from './collect-protected-wasm-evidence.mjs';
import { runRetainedBenchmark } from './benchmark-retained-package.mjs';
import { runBoundedCommand } from './run-bounded-command.mjs';
import { verifyCandidateRecord } from './candidate-record.mjs';
import { readProtectedEvidence } from '../benchmarks/evaluate-protected-evidence.mjs';
import { protectedEvidenceDigest } from '../benchmarks/protected-evidence-common.mjs';
import { protectedWasmBuild, protectedWasmConditions } from '../benchmarks/protected-wasm-schema.mjs';
import { wasmFlavorFiles } from '../benchmarks/wasm-flavor-package.mjs';
import { wasmFixture, encodeWasm, putWasmFile } from '../tests/support/protected-wasm-fixture.mjs';
import { bindWasmCollectorReport } from '../tests/support/protected-wasm-collector-fixture.mjs';
import { setupRetainedCollectorIntegration } from '../tests/support/retained-collector-integration-fixture.mjs';
import { SYNTHETIC_EVIDENCE_LABEL } from '../tests/support/retained-collector-producer-fixture.mjs';

const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const iso = (value) => new Date(value).toISOString();
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const helperUrl = new URL('../tests/support/retained-wasm-producer-fixture.mjs', import.meta.url).href;
const flavors = ['scalar', 'simd', 'relaxed-simd'];

async function writeBaseline(root, flavor, time) {
  const baseline = wasmFixture({ flavor }).baseline;
  for (const [index, observation] of baseline.envelope.observations.entries()) {
    const report = JSON.parse(baseline.files.get(observation.report.file));
    const generatedAt = iso(time - 20 * 60_000 + index * 180_000);
    bindWasmCollectorReport(report, { packageRoot: join(root, 'baseline-isolated', String(index), 'package'),
      sourcePackageRoot: join(root, 'baseline-source', String(index), 'node_modules', 'ndarx'), generatedAt });
    observation.startedAt = iso(Date.parse(report.samples[0].native.execution.startedAt) - 1000);
    observation.completedAt = iso(Date.parse(generatedAt) + 1000);
    observation.report = putWasmFile(baseline, observation.report.file, encodeWasm(report));
  }
  const first = JSON.parse(baseline.files.get(baseline.envelope.observations[0].report.file));
  baseline.envelope.build = protectedWasmBuild(first);
  const host = JSON.parse(baseline.files.get(baseline.envelope.hostProfile.file));
  Object.assign(host, { environment: protectedWasmConditions(first).environment, reviewedAt: iso(time - 30 * 60_000) });
  baseline.envelope.hostProfile = putWasmFile(baseline, baseline.envelope.hostProfile.file, encodeWasm(host));
  const review = JSON.parse(baseline.files.get(baseline.envelope.baselineReview.file));
  Object.assign(review, { reviewedAt: iso(time - 10 * 60_000), evidenceSha256: protectedEvidenceDigest(baseline.envelope) });
  baseline.envelope.baselineReview = putWasmFile(baseline, baseline.envelope.baselineReview.file, encodeWasm(review));
  const directory = join(root, 'wasm-baseline');
  for (const [file, bytes] of baseline.files) {
    await mkdir(dirname(join(directory, file)), { recursive: true });
    await writeFile(join(directory, file), bytes);
  }
  const path = join(directory, 'envelope.json');
  await writeFile(path, encodeWasm(baseline.envelope));
  return path;
}

async function setup(t, flavor = 'scalar') {
  const paths = await setupRetainedCollectorIntegration(t, { wasmFlavors: flavors });
  let virtualTime = Date.now();
  paths.options.baselineEnvelope = await writeBaseline(paths.root, flavor, virtualTime);
  const configurationPath = join(paths.root, 'synthetic-wasm-producer.json');
  await mkdir(join(paths.root, 'benchmarks'));
  const entrypoint = join(paths.root, 'benchmarks', 'wasm-report.mjs');
  await writeFile(entrypoint, `// TEST ONLY: synthetic timings/worker lifetimes; real byte checks and cleanup.\nimport { runRetainedWasmFixtureProducer } from ${JSON.stringify(helperUrl)};\nawait runRetainedWasmFixtureProducer(${JSON.stringify(configurationPath)});\n`);
  Object.assign(paths, { flavor, inspected: [], states: [], actualExecutions: [], virtualExecutions: [] });
  paths.dependencies.now = () => iso(virtualTime += 1000);
  let active = false;
  paths.dependencies.runRetained = async (options, context) => {
    assert.equal(active, false, 'retained installations and reporting children must be sequential');
    active = true;
    paths.runs.push(options);
    const statePath = join(paths.root, `synthetic-wasm-state-${paths.runs.length}.json`);
    const generatedAt = iso(virtualTime + 100_000);
    await writeFile(configurationPath, JSON.stringify({ flavor, generatedAt, statePath, mutation: paths.producerMutation }));
    try {
      const receipt = await runRetainedBenchmark(options, { ...context,
        commandRunner: async (command, args, processOptions) => {
          paths.commands.push({ command, args: [...args], ...processOptions });
          assert.equal(processOptions.env.npm_config_offline, 'true');
          assert.equal(processOptions.env.npm_config_registry, 'http://127.0.0.1:9');
          const result = await runBoundedCommand(command, args, processOptions);
          if (args[0] !== entrypoint) return result;
          paths.actualExecutions.push(structuredClone(result.execution));
          if (paths.preserveActualReceipt) return result;
          // Explicit dependency injection, never production behavior: the full
          // profile fixture declares 96 virtual seconds of workers but performs
          // no waits or numerical timing. The real execution remains above.
          result.execution = { ...result.execution, startedAt: iso(virtualTime + 1),
            completedAt: iso(Date.parse(generatedAt) + 1) };
          paths.virtualExecutions.push(structuredClone(result.execution));
          return result;
        },
        afterProducer: async (producer) => {
          const reportPath = options.passthrough.at(-1);
          assert.equal(typeof context.afterProducer, 'function');
          assert.equal(existsSync(producer.packageRoot), true);
          const report = await json(reportPath);
          assert.equal(existsSync(report.artifactProvenance.packageRoot), false,
            'nested isolation must already be removed when the outer source binding runs');
          await paths.beforeHook?.({ producer, report, reportPath });
          await context.afterProducer(producer);
          paths.inspected.push({ bytes: await readFile(reportPath), packageRoot: producer.packageRoot,
            isolatedRoot: report.artifactProvenance.packageRoot, execution: producer.producer.result.execution });
          await paths.afterHook?.({ producer, report, reportPath });
        },
      });
      assert.equal(existsSync(receipt.packageRoot), false);
      return receipt;
    } finally {
      if (existsSync(statePath)) paths.states.push(await json(statePath));
      virtualTime = Date.parse(generatedAt) + 1000;
      active = false;
    }
  };
  return paths;
}

test('all three flavors bind real offline archive/installed/copied bytes through nine owned synthetic reporting children', { timeout: 120_000 }, async (t) => {
  for (const flavor of flavors) {
    const paths = await setup(t, flavor);
    paths.beforeHook = async ({ producer, report }) => {
      const provenance = report.artifactProvenance;
      assert.equal(provenance.flavorIsolation.sourcePackageRoot, producer.packageRoot);
      for (const descriptor of provenance.flavorIsolation.copiedArtifacts) {
        const bytes = await readFile(join(producer.packageRoot, descriptor.relativePath));
        assert.equal(hash(bytes), descriptor.sha256);
        assert.equal(bytes.length, descriptor.sizeBytes);
      }
      assert.deepEqual(provenance.wasmArtifacts.map(({ relativePath }) => relativePath), wasmFlavorFiles(flavor));
      for (const descriptor of provenance.wasmArtifacts) assert.deepEqual(
        producer.archives.rootWasmArtifacts.get(descriptor.relativePath), { sha256: descriptor.sha256, sizeBytes: descriptor.sizeBytes });
    };
    const { receipt, verdict, envelopePath } = await collectProtectedWasmEvidence(paths.options, paths.dependencies);
    assert.equal(verdict.exitCode, 0);
    assert.equal(receipt.acceptanceEstablished, false);
    assert.deepEqual(receipt.authority, { workflowAuthenticated: false, baselineReviewAuthorized: false, physicalHostControlEstablished: false });
    assert.equal(paths.runs.length, 3);
    assert.equal(paths.inspected.length, 3);
    assert.equal(paths.commands.length, 6);
    assert.equal(new Set(paths.actualExecutions.map(({ pid }) => pid)).size, 3);
    assert.equal(new Set(paths.states.flatMap(({ sourcePackageRoot, packageRoot }) => [sourcePackageRoot, packageRoot])).size, 6);
    for (const state of paths.states) {
      assert.equal(existsSync(state.sourcePackageRoot), false);
      assert.equal(existsSync(state.packageRoot), false);
    }
    const candidate = await readProtectedEvidence(envelopePath);
    assert.equal(candidate.envelope.flavor, flavor);
    assert.equal(candidate.envelope.observations.length, 3);
    for (const [index, observation] of candidate.envelope.observations.entries()) {
      assert.deepEqual(candidate.files.get(observation.report.file), paths.inspected[index].bytes);
      const report = JSON.parse(paths.inspected[index].bytes);
      assert.equal(report.testFixture, SYNTHETIC_EVIDENCE_LABEL);
      assert.match(report.syntheticExecution, /fabricated/);
      assert.equal(receipt.observations[index].consumerCleanupComplete, true);
      const actual = paths.actualExecutions[index];
      const declared = receipt.observations[index].producer.execution;
      assert.equal(declared.pid, actual.pid);
      assert.equal(declared.status, actual.status);
      assert.equal(declared.signal, actual.signal);
      assert.notEqual(declared.startedAt, actual.startedAt, 'the lifetime is explicitly virtual, not relabeled as observed');
      const installer = paths.commands[index * 2];
      assert.ok(installer.args.includes('--ignore-scripts'));
      assert.ok(installer.args.includes('--omit=optional'));
      assert.deepEqual(installer.args.slice(-2), [paths.archives.rootTarball, paths.archives.platformTarballs.get(paths.archives.target)]);
      assert.deepEqual(paths.commands[index * 2 + 1].args.slice(-9),
        ['--samples', '4', '--threads', '1', '--wasm-flavor', flavor, '--json-only', '--json', join(paths.options.outputDirectory, 'candidate', 'reports', `${index + 1}.json`)]);
    }
    assert.equal(existsSync(paths.dependencies.hostLockDirectory), false);
    await verifyCandidateRecord({ record: paths.record, root: paths.root, releaseDirectory: paths.options.releaseDirectory,
      observationsDirectory: paths.options.observationsDirectory });
  }
});

test('a short real parent receipt cannot inherit fabricated full-policy worker lifetimes', { timeout: 30_000 }, async (t) => {
  const paths = await setup(t);
  paths.preserveActualReceipt = true;
  await assert.rejects(collectProtectedWasmEvidence(paths.options, paths.dependencies), /inside its owned parent producer lifetime/);
  assert.equal(paths.runs.length, 1);
  assert.equal(paths.actualExecutions.length, 1);
  assert.equal(paths.virtualExecutions.length, 0);
  assert.equal(existsSync(paths.states[0].sourcePackageRoot), false);
  assert.equal(existsSync(paths.states[0].packageRoot), false);
  assert.equal(existsSync(join(paths.options.outputDirectory, 'collection.json')), false);
});

test('real archive, source, selected-copy and original-report corruption prevent the next Wasm child', { timeout: 120_000 }, async (t) => {
  for (const mutation of ['archive-before-start', 'source-wasm', 'source-wasm-and-report', 'source-javascript',
    'root-loader-and-report', 'package-metadata-and-report', 'isolated-copy', 'report-after-hook', 'archive-after-observation']) {
    const paths = await setup(t, 'simd');
    if (mutation === 'archive-before-start') await appendFile(paths.archives.rootTarball, '\n');
    if (mutation === 'isolated-copy') paths.producerMutation = mutation;
    paths.beforeHook = async ({ producer, report, reportPath }) => {
      const provenance = report.artifactProvenance;
      if (mutation.startsWith('source-wasm')) {
        const artifact = provenance.wasmArtifacts[1];
        const path = join(producer.packageRoot, artifact.relativePath);
        await appendFile(path, '\n');
        if (mutation === 'source-wasm-and-report') {
          const bytes = await readFile(path);
          Object.assign(artifact, { sha256: hash(bytes), sizeBytes: bytes.length });
          const copied = provenance.flavorIsolation.copiedArtifacts.map((descriptor) => descriptor.relativePath === artifact.relativePath
            ? { relativePath: descriptor.relativePath, sha256: artifact.sha256, sizeBytes: artifact.sizeBytes } : descriptor);
          bindWasmCollectorReport(report, { packageRoot: provenance.packageRoot, sourcePackageRoot: producer.packageRoot,
            nativeDescriptor: provenance.nativeArtifact, javascriptArtifacts: provenance.loadedJavaScriptArtifacts,
            wasmArtifacts: provenance.wasmArtifacts, copiedArtifacts: copied, releaseProvenance: provenance.releaseProvenance });
          await writeFile(reportPath, encodeWasm(report));
        }
      }
      if (mutation === 'source-javascript') await appendFile(join(producer.packageRoot, 'dist', 'index.js'), '\n');
      if (mutation === 'root-loader-and-report' || mutation === 'package-metadata-and-report') {
        const relativePath = mutation === 'root-loader-and-report' ? 'index.js' : 'package.json';
        const path = join(producer.packageRoot, relativePath);
        // Preserve package name/version or stable JS closure while changing an
        // independently executable/package-boundary member and its copied claim.
        if (relativePath === 'package.json') await writeFile(path, encodeWasm({ ...await json(path), syntheticTamper: true }));
        else await appendFile(path, '\n// coherent synthetic root loader tamper\n');
        const bytes = await readFile(path);
        const copied = provenance.flavorIsolation.copiedArtifacts.find((entry) => entry.relativePath === relativePath);
        Object.assign(copied, { sha256: hash(bytes), sizeBytes: bytes.length });
        await writeFile(reportPath, encodeWasm(report));
      }
    };
    if (mutation === 'report-after-hook') paths.afterHook = ({ reportPath }) => appendFile(reportPath, '\n');
    if (mutation === 'archive-after-observation') paths.dependencies.afterObservation = async ({ index }) => {
      if (index === 0) await appendFile(paths.archives.rootTarball, '\n');
    };
    const expected = {
      'archive-before-start': /checksum mismatch/,
      'source-wasm': /package artifact changed during Wasm diagnostic/,
      'source-wasm-and-report': /installed selected Wasm bytes against retained root archive/,
      'source-javascript': /package artifact changed during Wasm diagnostic/,
      'root-loader-and-report': /complete selected copied runtime inventory against retained archives/,
      'package-metadata-and-report': /complete selected copied runtime inventory against retained archives/,
      'isolated-copy': (error) => {
        assert.equal(error.code, 'COMMAND_FAILED');
        assert.equal(error.status, 1);
        assert.match(error.stderr, /inspected worker loadedWasmArtifacts mismatch/);
        return true;
      },
      'report-after-hook': /report bytes verified before installed consumer cleanup/,
      'archive-after-observation': /checksum mismatch/,
    }[mutation];
    await assert.rejects(collectProtectedWasmEvidence(paths.options, paths.dependencies), expected, mutation);
    assert.equal(paths.runs.length, mutation === 'archive-before-start' ? 0 : 1, mutation);
    assert.equal(paths.commands.length, mutation === 'archive-before-start' ? 0 : 2, mutation);
    for (const state of paths.states) {
      assert.equal(existsSync(state.sourcePackageRoot), false);
      assert.equal(existsSync(state.packageRoot), false);
    }
    assert.equal(existsSync(join(paths.options.outputDirectory, 'collection.json')), false);
    assert.equal(existsSync(paths.dependencies.hostLockDirectory), false);
  }
});

test('cancellation after physical binding cleans both consumers and cannot publish success', { timeout: 30_000 }, async (t) => {
  const paths = await setup(t, 'relaxed-simd');
  const controller = new AbortController();
  paths.dependencies.signal = AbortSignal.any([t.signal, controller.signal]);
  paths.afterHook = async () => controller.abort(new Error('synthetic integration cancellation after physical binding'));
  await assert.rejects(collectProtectedWasmEvidence(paths.options, paths.dependencies), { code: 'ABORT_ERR' });
  assert.equal(paths.runs.length, 1);
  assert.equal(paths.inspected.length, 1);
  assert.equal(existsSync(paths.states[0].sourcePackageRoot), false);
  assert.equal(existsSync(paths.states[0].packageRoot), false);
  assert.equal(existsSync(join(paths.options.outputDirectory, 'collection.json')), false);
  assert.equal((await json(join(paths.options.outputDirectory, 'collection.failed.json'))).acceptanceEstablished, false);
  assert.equal(existsSync(paths.dependencies.hostLockDirectory), false);
});
