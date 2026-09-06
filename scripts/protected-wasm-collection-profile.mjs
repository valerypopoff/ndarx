/** Fixed retained flavor collection; the shared lifecycle owns locks, receipts and publication. */
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readBoundedFile } from './bounded-evidence-file.mjs';
import { JAVASCRIPT_BUILD_IDENTITY_SIDECAR } from './artifact-provenance.mjs';
import { nativeBinaryName } from './package-contract.mjs';
import { BENCHMARK_THREAD_ENV_KEYS } from '../benchmarks/environment.mjs';
import { verifyWasmFlavorSourceArtifacts, wasmFlavorFiles } from '../benchmarks/wasm-flavor-package.mjs';
import { WASM_BENCHMARK_CASES } from '../benchmarks/wasm-report-worker.mjs';
import { validateRetainedWasmEvidenceReport } from '../benchmarks/wasm-schema.mjs';
import {
  evaluateProtectedWasmEvidence, protectedWasmBuild, protectedWasmConditions,
  summarizeProtectedWasmReports, verifyProtectedWasmEvidenceBytes,
} from '../benchmarks/protected-wasm-schema.mjs';

const check = (condition, message) => { if (!condition) throw new Error(message); };
const same = (actual, expected, label) => check(isDeepStrictEqual(actual, expected), `${label} mismatch`);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const decode = (bytes) => JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
const workers = (report) => report.samples.flatMap((pair) => pair.order.split('->').map((tier) => pair[tier]));
const artifactBytes = ({ sha256, sizeBytes }) => ({ sha256, sizeBytes });

/** Environment normalization is injected by the fixed profile registry, not exposed through the CLI. */
export function createWasmFlavorCollectionProfile(normalizeEnvironment) {
  const profile = {
    suite: 'ndarx-protected-wasm-flavor-collection', producerSuite: 'wasm', observations: 3, exposeGc: false,
    cli: 'collect-protected-wasm-evidence.mjs', entrypoint: 'wasm-report.mjs',
    description: 'Three full fixed-one-thread native/Wasm reports for the exact reviewed explicit flavor',
    contractField: 'workload', contractFile: 'wasm-workload.json',
    verify: verifyProtectedWasmEvidenceBytes, evaluate: evaluateProtectedWasmEvidence, build: protectedWasmBuild,
    forBaseline(baseline) {
      const flavor = baseline.envelope.flavor;
      return Object.freeze({ ...profile,
        passthrough: (output) => ['--samples', '4', '--threads', '1', '--wasm-flavor', flavor, '--json-only', '--json', output],
        validateReport(bytes, context) {
          const report = decode(bytes);
          const errors = validateRetainedWasmEvidenceReport(report, context, { flavor });
          check(errors.length === 0, `invalid protected Wasm report: ${errors.join('; ')}`);
          return report;
        },
      });
    },
    environment(_baseline, environment) {
      return { ...normalizeEnvironment(environment), ...Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, '1'])) };
    },
    validateBaseline(baseline) {
      for (const { name } of WASM_BENCHMARK_CASES) for (const tier of ['native', 'wasm']) {
        check(summarizeProtectedWasmReports(baseline.reports, name, tier).stable,
          'baseline Wasm measurements exceed within-report or across-report 5% MAD');
      }
    },
    validateConditions(report, baseline) {
      const conditions = protectedWasmConditions(report);
      same(conditions.measurement, baseline.policy.measurement, 'baseline Wasm measurement policy');
      same(conditions.environment, baseline.host.environment, 'reviewed Wasm host/runtime environment');
      same(report.runtime.native.runtime, baseline.nodeRuntime, 'reviewed Wasm Node runtime and ABI');
    },
    artifactPaths(report, root) {
      return [[report.artifactProvenance.flavorIsolation.sourcePackageRoot, root],
        [report.artifactProvenance.releaseProvenance.path, join(root, 'benchmark-release-provenance.json')]];
    },
    consumerRoots(report) {
      return [report.artifactProvenance.flavorIsolation.sourcePackageRoot, report.artifactProvenance.packageRoot];
    },
    artifactDetails(report) {
      const provenance = report.artifactProvenance;
      return { native: artifactBytes(provenance.nativeArtifact),
        javascript: provenance.loadedJavaScriptArtifacts.map(({ path, ...descriptor }) => descriptor),
        wasm: provenance.wasmArtifacts.map(({ path, ...descriptor }) => descriptor),
        nodeRuntime: report.runtime.native.runtime };
    },
    validateExecution(report, execution) {
      check(Number.isSafeInteger(execution?.pid) && execution.pid > 0
        && execution.status === 0 && execution.signal === null,
      'Wasm collection requires a successful owned parent producer receipt');
      const start = Date.parse(execution.startedAt);
      const end = Date.parse(execution.completedAt);
      for (const run of workers(report)) {
        check(run.execution.pid !== execution.pid
          && Date.parse(run.execution.startedAt) >= start && Date.parse(run.execution.completedAt) <= end,
        'Wasm worker receipt must belong inside its owned parent producer lifetime');
      }
    },
    async inspectInstalled(report, context, expected) {
      const { packageRoot, archives, target, signal } = context;
      signal?.throwIfAborted();
      same(context.suite, 'wasm', 'inspected retained suite');
      same(context.buildIdentity, expected.buildIdentity, 'inspected retained build identity');
      same(context.manifestSha256, expected.manifestSha256, 'inspected archive manifest');
      same(report.runtime.native.platform.target, target, 'inspected native target');
      profile.validateExecution(report, context.producer.result?.execution);
      for (const [actual, wanted] of profile.artifactPaths(report, packageRoot)) same(actual, wanted, 'inspected installed artifact path');
      const provenance = report.artifactProvenance;
      // The producer removed its isolated copy before publishing. Schema validation
      // has bound every measured descriptor to this copied inventory. Reopen only
      // the original retained source, never the now-unowned isolated paths.
      same(artifactBytes(provenance.nativeArtifact), archives.platformNativeArtifacts?.get(target),
        'installed native bytes against retained platform archive');
      same(provenance.loadedJavaScriptClosure, expected.buildIdentity.javascriptClosures.stable,
        'installed stable JavaScript closure');
      for (const artifact of provenance.wasmArtifacts) {
        signal?.throwIfAborted();
        same(artifactBytes(artifact), archives.rootWasmArtifacts?.get(artifact.relativePath),
          'installed selected Wasm bytes against retained root archive');
      }
      check(archives.rootRuntimeArtifacts instanceof Map, 'retained root runtime artifact snapshots are required');
      const [module, binary] = wasmFlavorFiles(report.selection.wasmFlavor);
      const selected = new Set(['package.json', 'index.js', 'wasm-dist/package.json', module, binary,
        module.replace(/\.js$/, '.d.ts'), `${binary}.d.ts`]);
      const expectedCopies = [...archives.rootRuntimeArtifacts]
        .filter(([path]) => selected.has(path) || path.startsWith('dist/'))
        .map(([relativePath, descriptor]) => ({ relativePath, ...descriptor }));
      expectedCopies.push({ relativePath: nativeBinaryName(target), ...archives.platformNativeArtifacts.get(target) });
      expectedCopies.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
      same(provenance.flavorIsolation.copiedArtifacts, expectedCopies,
        'complete selected copied runtime inventory against retained archives');
      await verifyWasmFlavorSourceArtifacts(packageRoot, expectedCopies, { signal });
      const sidecar = decode(await readBoundedFile(packageRoot, join(packageRoot, JAVASCRIPT_BUILD_IDENTITY_SIDECAR), 1024 * 1024));
      same(sidecar, expected.buildIdentity, 'installed JavaScript build sidecar');
      const metadata = decode(await readBoundedFile(packageRoot, join(packageRoot, 'package.json'), 1024 * 1024));
      same({ name: metadata.name, version: metadata.version }, expected.packageIdentity, 'installed package identity');
      const releaseBytes = await readBoundedFile(packageRoot, provenance.releaseProvenance.path, 1024 * 1024);
      same(hash(releaseBytes), provenance.releaseProvenance.sha256, 'inspected release provenance bytes');
      same(decode(releaseBytes), { schemaVersion: 1, packageRoot, packageIdentity: expected.packageIdentity,
        manifestSha256: expected.manifestSha256, archives: provenance.releaseProvenance.archives },
      'inspected release provenance declarations');
      signal?.throwIfAborted();
    },
  };
  return Object.freeze(profile);
}
