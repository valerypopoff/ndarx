/** Matched synthetic scope declarations; never reviewed or measured backend acceptance. */
import { createHash } from 'node:crypto';
import { requiredFixture } from './protected-required-scopes-fixture.mjs';
import { put, encode, bindReview } from './protected-evidence-fixture.mjs';
import { wasmFixture, rewriteWasmReport, rewriteWasmJson, bindWasmReview } from './protected-wasm-fixture.mjs';
import { protectedWasmBuild, protectedWasmConditions, PROTECTED_WASM_SCOPE } from '../../benchmarks/protected-wasm-schema.mjs';
import { PROTECTED_REQUIRED_BACKENDS_SCOPE, PROTECTED_REQUIRED_BACKENDS_POLICY } from '../../benchmarks/protected-required-backends.mjs';
import { REQUIRED_PROTECTED_NATIVE_SCOPES } from '../../benchmarks/protected-required-scopes.mjs';

const document = (input, ref) => JSON.parse(input.files.get(ref.file));
export const backendPolicyBytes = (policy) => Buffer.from(`${JSON.stringify(policy)}\n`);
export const backendPolicyDigest = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Actual comparison producers record installed absolute paths, unlike older pure fixtures. */
export function bindBackendComparisonConsumers(pair) {
  for (const role of ['baseline', 'candidate']) for (const [index, observation] of pair[role].envelope.observations.entries()) {
    const input = pair[role];
    const report = document(input, observation.report);
    const root = `/temporary/${role}-comparison-${index}/node_modules/ndarx`;
    Object.assign(report.source, { stableEntry: `${root}/dist/index.js`, experimentalEntry: `${root}/dist/experimental.js` });
    report.source.loadedJavaScriptClosure.root = `${root}/dist`;
    report.source.nativeArtifact.path = `${root}/ndarx.linux-x64-gnu.node`;
    report.source.releaseProvenance.path = `${root}/benchmark-release-provenance.json`;
    for (const artifact of report.source.loadedJavaScriptArtifacts) artifact.path = `${root}/dist/${artifact.relativePath}`;
    observation.report = put(input, observation.report.file, encode(report));
  }
  bindReview(pair);
}

/** Keep owning report mirrors and envelope/review bindings honest when testing cross-scope discrepancies. */
export function rewriteBackendWasm(pair, roles, change) {
  for (const role of roles) {
    const input = pair[role];
    for (let index = 0; index < input.envelope.observations.length; index += 1) rewriteWasmReport(input, index, (report) => {
      change(report, role, index);
      const raw = report.artifactProvenance;
      for (const sample of report.samples) for (const tier of ['native', 'wasm']) {
        const provenance = sample[tier].artifactProvenance;
        for (const key of ['packageRoot', 'packageIdentity', 'javascriptBuildIdentity', 'javascriptIdentityReason',
          'loadedJavaScriptArtifacts', 'loadedJavaScriptClosure']) provenance[key] = structuredClone(raw[key]);
        provenance.bindingBuildIdentity = raw[tier === 'native' ? 'nativeBuildIdentity' : 'wasmBuildIdentity'];
        provenance.nativeArtifact = tier === 'native' ? structuredClone(raw.nativeArtifact) : null;
        provenance.loadedNativeArtifacts = tier === 'native' ? [raw.nativeArtifact.path] : [];
        provenance.loadedWasmArtifacts = tier === 'wasm' ? structuredClone(raw.wasmArtifacts) : [];
      }
      raw.flavorIsolation.copiedArtifacts = [
        ...raw.flavorIsolation.copiedArtifacts.filter((entry) => !entry.relativePath.startsWith('dist/')
          && !entry.relativePath.endsWith('.node') && !entry.relativePath.startsWith('wasm-dist/')),
        { relativePath: raw.nativeArtifact.path.split('/').at(-1), sha256: raw.nativeArtifact.sha256, sizeBytes: raw.nativeArtifact.sizeBytes },
        ...raw.loadedJavaScriptArtifacts.map(({ relativePath, sha256, sizeBytes }) => ({ relativePath: `dist/${relativePath}`, sha256, sizeBytes })),
        ...raw.wasmArtifacts.map(({ path, ...artifact }) => artifact),
      ].sort((a, b) => a.relativePath.localeCompare(b.relativePath));
      report.runtime = { native: structuredClone(report.samples[0].native.runtime), wasm: structuredClone(report.samples[0].wasm.runtime) };
      report.artifacts = [raw.nativeArtifact, raw.loadedJavaScriptArtifacts.find((artifact) => artifact.relativePath === 'index.js'), ...raw.wasmArtifacts]
        .map((artifact) => ({ ...artifact, status: 'present' }));
    });
    const report = document(input, input.envelope.observations[0].report);
    input.envelope.build = protectedWasmBuild(report);
    const conditions = protectedWasmConditions(report);
    rewriteWasmJson(input, 'hostProfile', (host) => { host.environment = conditions.environment; });
    rewriteWasmJson(input, 'policy', (policy) => { policy.measurement = conditions.measurement; });
  }
  bindWasmReview(pair);
  return pair;
}

export function requiredBackendsFixture({ flavors = ['scalar'], timing, memoryOptions, wasmOptions = {} } = {}) {
  const native = requiredFixture({ timing, memoryOptions });
  bindBackendComparisonConsumers(native.comparison);
  const wasm = new Map();
  for (const [flavorIndex, flavor] of flavors.entries()) {
    const pair = wasmFixture({ flavor, ...wasmOptions[flavor] });
    for (const role of ['baseline', 'candidate']) {
      const input = pair[role];
      const shift = (value) => new Date(Date.parse(value) + flavorIndex * 3_600_000).toISOString();
      for (const [index, observation] of input.envelope.observations.entries()) {
        observation.id = `00000000-0000-4000-8000-${String(2000 + flavorIndex * 100 + index + (role === 'baseline' ? 1 : 10)).padStart(12, '0')}`;
        observation.startedAt = shift(observation.startedAt);
        observation.completedAt = shift(observation.completedAt);
        rewriteWasmReport(input, index, (report) => {
          const oldRoot = report.artifactProvenance.packageRoot;
          const oldSource = report.artifactProvenance.flavorIsolation.sourcePackageRoot;
          const changed = JSON.parse(JSON.stringify(report).replaceAll(oldRoot, oldRoot.replace('-isolated-', `-${flavor}-isolated-`))
            .replaceAll(oldSource, oldSource.replace('-retained-', `-${flavor}-retained-`)));
          Object.assign(report, changed);
          report.generatedAt = shift(report.generatedAt);
          for (const sample of report.samples) for (const tier of ['native', 'wasm']) {
            sample[tier].timestamp = shift(sample[tier].timestamp);
            for (const key of ['startedAt', 'completedAt']) sample[tier].execution[key] = shift(sample[tier].execution[key]);
          }
        });
      }
    }
    rewriteBackendWasm(pair, ['baseline', 'candidate'], (report, role) => {
      const other = document(native.memory[role], native.memory[role].envelope.observations[0].report).artifactProvenance;
      const raw = report.artifactProvenance;
      raw.nativeArtifact.sha256 = other.nativeArtifact.sha256;
      raw.nativeArtifact.sizeBytes = other.nativeArtifact.sizeBytes;
      raw.releaseProvenance.archives = structuredClone(other.releaseProvenance.archives);
      raw.loadedJavaScriptArtifacts = other.loadedJavaScriptArtifacts.map((artifact) => ({ ...artifact,
        path: `${raw.packageRoot}/dist/${artifact.relativePath}` }));
      raw.loadedJavaScriptClosure = structuredClone(other.loadedJavaScriptClosure);
    });
    wasm.set(flavor, pair);
  }
  const policy = { schemaVersion: 1, id: PROTECTED_REQUIRED_BACKENDS_POLICY, scope: PROTECTED_REQUIRED_BACKENDS_SCOPE,
    requiredNativeScopes: [...REQUIRED_PROTECTED_NATIVE_SCOPES], requiredWasmFlavors: [...flavors] };
  const policyBytes = backendPolicyBytes(policy);
  return { ...native, wasm, policy, policyBytes, policySha256: backendPolicyDigest(policyBytes),
    entries: [...native.entries, ...[...wasm].map(([flavor, pair]) => ({ scope: PROTECTED_WASM_SCOPE, flavor, ...pair }))] };
}
