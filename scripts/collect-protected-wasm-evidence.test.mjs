import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { readProtectedEvidence } from '../benchmarks/evaluate-protected-evidence.mjs';
import { evaluateProtectedWasmEvidence } from '../benchmarks/protected-wasm-schema.mjs';
import { WASM_FLAVOR_BASE_NAMES, wasmFlavorFiles } from '../benchmarks/wasm-flavor-package.mjs';
import { validateWasmEvidenceReport } from '../benchmarks/wasm-schema.mjs';
import { encodeWasm } from '../tests/support/protected-wasm-fixture.mjs';
import { bindWasmCollectorReport, setupProtectedWasmCollector as setup } from '../tests/support/protected-wasm-collector-fixture.mjs';
import { JAVASCRIPT_BUILD_IDENTITY_SIDECAR } from './artifact-provenance.mjs';
import { nativeBinaryName } from './package-contract.mjs';
import { collectProtectedWasmEvidence, parseProtectedWasmEvidenceArgs } from './collect-protected-wasm-evidence.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const missing = (path) => assert.rejects(readFile(path), { code: 'ENOENT' });
const failed = async (paths, pattern) => {
  await assert.rejects(collectProtectedWasmEvidence(paths.options, paths.dependencies), pattern);
  await missing(join(paths.options.outputDirectory, 'collection.json'));
  const marker = await readJson(join(paths.options.outputDirectory, 'collection.failed.json'));
  assert.equal(marker.acceptanceEstablished, false);
  return marker;
};
const flip = async (path) => { const bytes = await readFile(path); bytes[0] ^= 1; await writeFile(path, bytes); return bytes; };
const rewrite = (details) => writeFile(details.output, encodeWasm(details.report));

test('Wasm collector accepts only the explicit candidate identity interface, never flavor or timing overrides', async (t) => {
  const paths = await setup(t);
  const fields = [['baseline-envelope', 'baselineEnvelope'], ['candidate-record', 'candidateRecord'],
    ['release-directory', 'releaseDirectory'], ['observations-directory', 'observationsDirectory'],
    ['output-directory', 'outputDirectory'], ['repository', 'repository'], ['source-revision', 'sourceRevision'],
    ['run-id', 'runId'], ['run-attempt', 'runAttempt'], ['manifest-sha256', 'manifestSha256'], ['observations-sha256', 'observationsSha256']];
  const args = fields.flatMap(([flag, key]) => [`--${flag}`, String(paths.options[key])]);
  assert.deepEqual(parseProtectedWasmEvidenceArgs(args), paths.options);
  assert.deepEqual(parseProtectedWasmEvidenceArgs(['--help']), { help: true });
  for (const extra of [['--wasm-flavor', 'simd'], ['--samples', '2'], ['--threads', '8'], ['--target-ms', '1'],
    ['--json-only', 'true'], ['--repository', 'other/ndarx']]) assert.throws(() => parseProtectedWasmEvidenceArgs([...args, ...extra]));
  assert.throws(() => parseProtectedWasmEvidenceArgs(args.slice(0, -1)), /value/);
});

test('all three reviewed flavors collect exactly three sequential JSON-only observations with real physical inspection', async (t) => {
  for (const flavor of Object.keys(WASM_FLAVOR_BASE_NAMES)) {
    const paths = await setup(t, { flavor });
    paths.dependencies.environment.RAYON_NUM_THREADS = '8';
    const { receipt, verdict, envelopePath } = await collectProtectedWasmEvidence(paths.options, paths.dependencies);
    assert.equal(paths.calls.length, 3);
    assert.deepEqual(paths.events, Array.from({ length: 3 }, (_, index) =>
      [`start:${index}`, `isolated-cleaned:${index}`, `inspected:${index}`, `cleaned:${index}`, `end:${index}`]).flat());
    assert.ok(paths.verifierCalls() >= 5);
    const baseline = await readProtectedEvidence(paths.options.baselineEnvelope);
    const candidate = await readProtectedEvidence(envelopePath);
    assert.deepEqual(verdict, evaluateProtectedWasmEvidence(baseline, candidate));
    assert.equal(verdict.status, 'pass'); assert.equal(verdict.exitCode, 0);
    assert.equal(verdict.flavor, flavor); assert.equal(verdict.rows.length, 14); assert.equal(verdict.acceptanceEstablished, false);
    assert.equal(receipt.suite, 'ndarx-protected-wasm-flavor-collection');
    assert.deepEqual(receipt.authority, { workflowAuthenticated: false, baselineReviewAuthorized: false, physicalHostControlEstablished: false });
    assert.equal(new Set(candidate.envelope.observations.map((entry) => entry.id)).size, 3);
    assert.equal(new Set(receipt.observations.map((entry) => entry.packageRoot)).size, 3);
    for (const key of ['workload', 'policy', 'hostProfile', 'baselineReview']) {
      assert.deepEqual(candidate.files.get(candidate.envelope[key].file), baseline.files.get(baseline.envelope[key].file));
    }
    for (const [index, observation] of candidate.envelope.observations.entries()) {
      assert.equal(observation.report.file, `reports/${index + 1}.json`);
      assert.deepEqual(candidate.files.get(observation.report.file), paths.originalReports[index]);
      const report = JSON.parse(paths.originalReports[index]);
      for (const root of [report.artifactProvenance.packageRoot, report.artifactProvenance.flavorIsolation.sourcePackageRoot]) {
        await assert.rejects(readdir(root), { code: 'ENOENT' });
      }
      if (index) assert.ok(Date.parse(observation.startedAt) > Date.parse(candidate.envelope.observations[index - 1].completedAt));
    }
    assert.deepEqual(await readJson(join(paths.options.outputDirectory, 'collection.json')), receipt);
    await missing(join(paths.options.outputDirectory, 'collection.in-progress.json'));
    await missing(join(paths.options.outputDirectory, 'collection.failed.json'));
    await assert.rejects(readdir(paths.dependencies.hostLockDirectory), { code: 'ENOENT' });
  }
});

test('uncontrolled Node options and unstable reviewed baselines fail before any consumer', async (t) => {
  for (const configuration of [{}, { baselineHz: [80, 100, 120] },
    { baselineHz: Array.from({ length: 3 }, () => [80, 90, 110, 120]) }]) {
    const paths = await setup(t, configuration);
    if (Object.keys(configuration).length === 0) paths.dependencies.environment.NODE_OPTIONS = '--require arbitrary.cjs';
    await assert.rejects(collectProtectedWasmEvidence(paths.options, paths.dependencies), /NODE_OPTIONS|baseline.*5% MAD/);
    assert.equal(paths.calls.length, 0);
    await missing(join(paths.options.outputDirectory, 'collection.json'));
    await assert.rejects(readdir(paths.dependencies.hostLockDirectory), { code: 'ENOENT' });
  }
});

test('missing or repeated post-producer hooks cannot substitute for installed source inspection', async (t) => {
  for (const flag of ['skipHook', 'repeatHook']) {
    const paths = await setup(t); paths.control[flag] = true;
    await failed(paths, /before.*cleanup|exactly once|inspect/i);
    assert.equal(paths.calls.length, 1);
  }
});

test('malformed, empty and unfinished producer bytes stop inside the first consumer inspection', async (t) => {
  for (const kind of ['malformed', 'empty', 'marker']) {
    const paths = await setup(t);
    paths.control.beforeHook = async ({ output }) => {
      if (kind === 'marker') await writeFile(`${output}.in-progress.json`, '{}');
      else await writeFile(output, kind === 'empty' ? '' : '{incomplete JSON');
    };
    await failed(paths, /JSON|byte size|attempt marker/);
    assert.equal(paths.calls.length, 1);
    assert.equal(paths.events.includes('inspected:0'), false);
  }
});

test('isolated measured native, JavaScript and Wasm mutations are rejected before publication', async (t) => {
  for (const file of ['native', 'javascript', 'wasm-module', 'wasm-binary']) {
    const paths = await setup(t);
    paths.control.beforeDispose = async ({ packageRoot }) => {
      const relativePath = file === 'native' ? nativeBinaryName(paths.target) : file === 'javascript' ? 'dist/index.js'
        : wasmFlavorFiles('scalar')[file === 'wasm-module' ? 0 : 1];
      await flip(join(packageRoot, relativePath));
    };
    await failed(paths, /artifact changed/);
    assert.equal(paths.calls.length, 1);
    assert.equal(paths.originalReports.length, 0);
  }
});

test('every copied retained-source runtime file and release record is reopened before cleanup', async (t) => {
  for (const file of ['native', 'javascript', 'lazy-javascript', 'root-entry', 'wasm-module', 'wasm-binary', 'package', 'sidecar', 'release', 'empty-auxiliary']) {
    const paths = await setup(t);
    paths.control.beforeHook = async ({ sourcePackageRoot, report }) => {
      const relativePath = file === 'native' ? nativeBinaryName(paths.target) : file === 'javascript' ? 'dist/index.js'
        : file === 'lazy-javascript' ? 'dist/internal/runtime.js' : file === 'root-entry' ? 'index.js'
          : file === 'package' ? 'package.json' : file === 'sidecar' ? JAVASCRIPT_BUILD_IDENTITY_SIDECAR
            : file === 'release' ? 'benchmark-release-provenance.json' : file === 'empty-auxiliary' ? 'dist/empty.d.ts'
              : wasmFlavorFiles(report.selection.wasmFlavor)[file === 'wasm-module' ? 0 : 1];
      if (file === 'empty-auxiliary') await writeFile(join(sourcePackageRoot, relativePath), 'no longer empty');
      else await flip(join(sourcePackageRoot, relativePath));
    };
    await failed(paths, /artifact changed|release provenance bytes/);
    assert.equal(paths.calls.length, 1);
    assert.equal(paths.events.includes('inspected:0'), false);
  }
});

test('claimed measured descriptors cannot drift from the report pair or copied inventory', async (t) => {
  for (const mutate of [
    (report) => { report.samples[0].native.artifactProvenance.nativeArtifact.sha256 = 'f'.repeat(64); },
    (report) => { report.samples[3].wasm.artifactProvenance.loadedWasmArtifacts[1].sizeBytes += 1; },
    (report) => { report.samples[2].native.artifactProvenance.loadedJavaScriptArtifacts[0].sha256 = 'f'.repeat(64); },
    (report) => { report.artifactProvenance.flavorIsolation.copiedArtifacts[0].sizeBytes += 1; },
  ]) {
    const paths = await setup(t);
    paths.control.beforeHook = async (details) => { mutate(details.report); await rewrite(details); };
    await failed(paths, /invalid protected Wasm report|artifact changed|copied runtime inventory against retained archives/);
    assert.equal(paths.calls.length, 1);
  }
});

test('installed native and both selected Wasm files must match the independently supplied archive snapshot', async (t) => {
  for (const artifact of ['native', ...wasmFlavorFiles('scalar')]) {
    const paths = await setup(t);
    const map = artifact === 'native' ? paths.archives.platformNativeArtifacts : paths.archives.rootWasmArtifacts;
    const key = artifact === 'native' ? paths.target : artifact;
    map.set(key, { ...map.get(key), sha256: 'f'.repeat(64) });
    await failed(paths, /retained platform archive|retained root archive/);
    assert.equal(paths.calls.length, 1);
  }
});

test('self-consistent native and selected Wasm source/report tampering still fails archive binding', async (t) => {
  for (const file of ['native', ...wasmFlavorFiles('scalar')]) {
    const paths = await setup(t);
    paths.control.beforeHook = async (details) => {
      const relativePath = file === 'native' ? nativeBinaryName(paths.target) : file;
      const bytes = await flip(join(details.sourcePackageRoot, relativePath));
      const descriptor = { sha256: hash(bytes), sizeBytes: bytes.length };
      const copiedArtifacts = details.report.artifactProvenance.flavorIsolation.copiedArtifacts
        .map((entry) => entry.relativePath === relativePath ? { ...entry, ...descriptor } : entry);
      const inputs = structuredClone(paths.artifactInputs);
      if (file === 'native') inputs.nativeDescriptor = descriptor;
      else Object.assign(inputs.wasmArtifacts.find((entry) => entry.relativePath === file), descriptor);
      bindWasmCollectorReport(details.report, { ...inputs, packageRoot: details.packageRoot, sourcePackageRoot: details.sourcePackageRoot,
        copiedArtifacts, releaseProvenance: details.report.artifactProvenance.releaseProvenance });
      assert.deepEqual(validateWasmEvidenceReport(details.report), []);
      await rewrite(details);
    };
    await failed(paths, /retained platform archive|retained root archive/);
    assert.equal(paths.calls.length, 1);
  }
});

test('coherently rehashed root loader, metadata, sidecar and auxiliary files still must match the root archive', async (t) => {
  for (const relativePath of ['index.js', 'package.json', JAVASCRIPT_BUILD_IDENTITY_SIDECAR,
    'dist/experimental.js', 'dist/empty.d.ts', 'wasm-dist/ndarx_wasm.d.ts', 'wasm-dist/ndarx_wasm_bg.wasm.d.ts']) {
    const paths = await setup(t);
    paths.control.beforeHook = async (details) => {
      const path = join(details.sourcePackageRoot, relativePath);
      const original = await readFile(path);
      const bytes = relativePath.endsWith('.json') ? encodeWasm({ ...JSON.parse(original), syntheticChangedMetadata: true })
        : Buffer.concat([original, Buffer.from('// changed copied artifact\n')]);
      await writeFile(path, bytes);
      Object.assign(details.report.artifactProvenance.flavorIsolation.copiedArtifacts.find((entry) => entry.relativePath === relativePath),
        { sha256: hash(bytes), sizeBytes: bytes.length });
      assert.deepEqual(validateWasmEvidenceReport(details.report), []);
      await rewrite(details);
    };
    await failed(paths, /copied runtime inventory against retained archives/);
    assert.equal(paths.calls.length, 1);
  }
});

test('coherent loaded JavaScript and closure changes cannot substitute for the candidate build sidecar', async (t) => {
  const paths = await setup(t);
  paths.control.beforeHook = async (details) => {
    const bytes = await flip(join(details.sourcePackageRoot, 'dist/index.js'));
    const changed = { sha256: hash(bytes), sizeBytes: bytes.length };
    const inputs = structuredClone(paths.artifactInputs);
    Object.assign(inputs.javascriptArtifacts.find((entry) => entry.relativePath === 'index.js'), changed);
    const copiedArtifacts = details.report.artifactProvenance.flavorIsolation.copiedArtifacts
      .map((entry) => entry.relativePath === 'dist/index.js' ? { ...entry, ...changed } : entry);
    bindWasmCollectorReport(details.report, { ...inputs, copiedArtifacts, packageRoot: details.packageRoot,
      sourcePackageRoot: details.sourcePackageRoot, releaseProvenance: details.report.artifactProvenance.releaseProvenance });
    assert.deepEqual(validateWasmEvidenceReport(details.report), []);
    await rewrite(details);
  };
  await failed(paths, /stable closure against retained candidate identity/);
  assert.equal(paths.calls.length, 1);
});

test('self-consistent release bytes cannot name another source consumer', async (t) => {
  const paths = await setup(t);
  paths.control.beforeHook = async (details) => {
    const provenance = details.report.artifactProvenance.releaseProvenance;
    const release = await readJson(provenance.path); release.packageRoot = join(paths.root, 'different-source');
    const bytes = encodeWasm(release); await writeFile(provenance.path, bytes);
    provenance.sha256 = hash(bytes); await rewrite(details);
  };
  await failed(paths, /release provenance declarations/);
  assert.equal(paths.calls.length, 1);
});

test('hook ownership cannot substitute source, target, candidate sidecar or archive identity', async (t) => {
  for (const change of [
    (hook) => { hook.suite = 'memory'; }, (hook) => { hook.packageRoot = join(hook.packageRoot, 'another'); },
    (hook) => { hook.target = 'wrong-target'; }, (hook) => { hook.manifestSha256 = 'f'.repeat(64); },
    (hook) => { hook.buildIdentity = { ...hook.buildIdentity, sourceRevision: 'f'.repeat(40) }; },
  ]) {
    const paths = await setup(t);
    paths.control.beforeHook = ({ hook }) => change(hook);
    await failed(paths, /inspected|retained platform archive/);
    assert.equal(paths.calls.length, 1);
  }
});

test('final receipts cannot drift from the exact inspected producer and retained source', async (t) => {
  for (const change of [
    (receipt) => { receipt.packageRoot = join(receipt.packageRoot, 'other'); }, (receipt) => { receipt.target = 'wrong-target'; },
    (receipt) => { receipt.producer.execution.pid += 1; }, (receipt) => { receipt.producer.execution.status = 1; },
    (receipt) => { receipt.producer.args.push('--samples', '2'); },
  ]) {
    const paths = await setup(t); paths.control.mutateReceipt = change;
    await failed(paths, /inspected/);
    assert.equal(paths.calls.length, 1);
  }
});

test('successful parent receipts still must contain every worker lifetime and distinct worker PID', async (t) => {
  for (const change of [
    ({ hook, report }) => { hook.producer.result.execution.startedAt = new Date(Date.parse(report.samples[0].native.execution.startedAt) + 1).toISOString(); },
    ({ hook, report }) => { for (const sample of report.samples) for (const tier of ['native', 'wasm']) sample[tier].execution.pid = hook.producer.result.execution.pid; },
  ]) {
    const paths = await setup(t);
    paths.control.beforeHook = async (details) => { change(details); await rewrite(details); };
    await failed(paths, /inside its owned parent producer lifetime/);
    assert.equal(paths.calls.length, 1);
  }
});

test('host, ABI and reviewed flavor drift reject before the second producer', async (t) => {
  for (const kind of ['host', 'abi', 'flavor']) {
    const paths = await setup(t);
    paths.control.beforeHook = async (details) => {
      const report = details.report;
      if (kind === 'host') {
        report.environment.cpuModel = 'another host';
        for (const sample of report.samples) for (const tier of ['native', 'wasm']) sample[tier].environment.cpuModel = 'another host';
      } else if (kind === 'abi') {
        for (const tier of ['native', 'wasm']) report.runtime[tier].runtime.modules = 'other ABI';
        for (const sample of report.samples) for (const tier of ['native', 'wasm']) sample[tier].runtime.runtime.modules = 'other ABI';
      } else {
        report.selection.wasmFlavor = 'simd';
        for (const sample of report.samples) for (const tier of ['native', 'wasm']) {
          sample[tier].selection.wasmFlavor = 'simd';
          if (tier === 'wasm') sample[tier].runtime.backend.wasmFlavor = 'simd';
        }
        const copiedArtifacts = report.artifactProvenance.flavorIsolation.copiedArtifacts.filter((entry) => !entry.relativePath.startsWith('wasm-dist/'));
        copiedArtifacts.push(...paths.artifactInputs.wasmArtifacts.filter((entry) => wasmFlavorFiles('simd').includes(entry.relativePath)));
        bindWasmCollectorReport(report, { ...paths.artifactInputs, packageRoot: details.packageRoot, sourcePackageRoot: details.sourcePackageRoot,
          copiedArtifacts, releaseProvenance: report.artifactProvenance.releaseProvenance });
      }
      assert.deepEqual(validateWasmEvidenceReport(report), []);
      await rewrite(details);
    };
    await failed(paths, /host\/runtime environment|Node runtime and ABI|expected flavor/);
    assert.equal(paths.calls.length, 1);
  }
});

test('report changes after physical inspection cannot inherit the inspected receipt', async (t) => {
  const paths = await setup(t);
  paths.control.afterHook = async ({ output }) => writeFile(output, Buffer.concat([await readFile(output), Buffer.from(' ')]));
  await failed(paths, /report bytes verified before installed consumer cleanup/);
  assert.equal(paths.calls.length, 1);
});

test('reusing either a cleaned retained root or isolated path is not a fresh observation', async (t) => {
  for (const change of [(control) => { control.consumerIndex = 1; }, (control) => { control.reuseIsolatedRoot = true; }]) {
    const paths = await setup(t); change(paths.control);
    await failed(paths, /fresh installed consumer.*isolated package path/);
    assert.equal(paths.calls.length, 2);
  }
});

test('record, archive, baseline, completed report and process receipt bytes are revalidated between observations', async (t) => {
  for (const kind of ['record', 'archive', 'baseline', 'report', 'receipt']) {
    const paths = await setup(t);
    paths.dependencies.afterObservation = async ({ index, outputDirectory }) => {
      if (index) return;
      const path = kind === 'record' ? paths.options.candidateRecord : kind === 'archive' ? paths.retainedPath
        : kind === 'baseline' ? join(dirname(paths.options.baselineEnvelope), 'reports', '1.json')
          : kind === 'report' ? join(outputDirectory, 'candidate', 'reports', '1.json') : join(outputDirectory, 'processes', '1.json');
      await writeFile(path, Buffer.concat([await readFile(path), Buffer.from(' ')]));
    };
    await failed(paths, /bytes|size|digest|archive/);
    assert.equal(paths.calls.length, 1);
  }
});

test('cancellation before/after inspection or after an observation never seals and releases an owned lock', async (t) => {
  for (const stage of ['beforeHook', 'afterHook', 'afterObservation']) {
    const paths = await setup(t); const controller = new AbortController(); paths.dependencies.signal = controller.signal;
    if (stage === 'afterObservation') paths.dependencies.afterObservation = () => controller.abort();
    else paths.control[stage] = () => controller.abort();
    await failed(paths, /abort|cancel/i);
    assert.equal(paths.calls.length, 1);
    await assert.rejects(readdir(paths.dependencies.hostLockDirectory), { code: 'ENOENT' });
  }
});

test('incomplete consumer cleanup preserves owned evidence, host lock and nonaccepting failure marker', async (t) => {
  const paths = await setup(t); paths.control.cleanupComplete = false;
  const marker = await failed(paths, /incomplete consumer cleanup/);
  assert.equal(marker.measurementLockPreserved, true);
  assert.equal(paths.calls.length, 1);
  assert.ok((await readdir(paths.dependencies.hostLockDirectory)).includes('owner.json'));
  assert.ok((await readdir(join(paths.root, 'consumer-1', 'node_modules', 'ndarx'))).includes('package.json'));
});

test('exact 90 percent performance boundary passes while a representably lower stable result publishes regression', async (t) => {
  for (const [candidateHz, status, exitCode] of [[90, 'pass', 0], [89.99999999999999, 'regression', 1]]) {
    const paths = await setup(t, { candidateHz });
    const result = await collectProtectedWasmEvidence(paths.options, paths.dependencies);
    assert.equal(paths.calls.length, 3); assert.equal(result.verdict.status, status); assert.equal(result.verdict.exitCode, exitCode);
    assert.equal(result.receipt.verdict.exitCode, exitCode); assert.equal(result.receipt.acceptanceEstablished, false);
  }
});

test('candidate instability preserves all decision diagnostics without a successful collection receipt', async (t) => {
  const paths = await setup(t, { candidateHz: [80, 100, 120] });
  await failed(paths, /collection is invalid.*MAD/);
  assert.equal(paths.calls.length, 3);
  const verdict = await readJson(join(paths.options.outputDirectory, 'verdict.json'));
  assert.equal(verdict.status, 'invalid'); assert.equal(verdict.exitCode, 2); assert.equal(verdict.rows.length, 14);
  assert.equal(verdict.acceptanceEstablished, false);
});
