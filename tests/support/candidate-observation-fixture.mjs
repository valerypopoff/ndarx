import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  BUILD_IDENTITY_SCHEMA,
  JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM,
  javascriptClosureDigest,
} from '../../scripts/artifact-provenance.mjs';
import {
  createCandidateObservationManifest,
} from '../../scripts/candidate-observations.mjs';
import {
  COMPARISON_IMPLEMENTATION_ORDER,
  COMPARISON_REPORT_SCHEMA,
  buildPairwiseComparisons,
  expectedInputDescriptors,
  expectedMeasurementKeys,
  expectedOutputLength,
  expectedOutputShape,
} from '../../benchmarks/comparison-schema.mjs';
import { BENCHMARK_THREAD_ENV_KEYS } from '../../benchmarks/environment.mjs';
import {
  COMPARISON_NODE_GC_POLICY, COMPARISON_MAX_RSS_GROWTH_BYTES, COMPARISON_CASE_RSS_POLICY,
  COMPARISON_DEFAULT_BUDGET_BYTES, comparisonLifecycleId, iterationCapFor, outputBytesPerCall,
} from '../../benchmarks/comparison-lifecycle.mjs';
import { MEMORY_WORKLOAD, MEMORY_MEASUREMENT_POLICY } from '../../benchmarks/memory-schema.mjs';
import { WASM_BENCHMARK_CASES, wasmSelection } from '../../benchmarks/wasm-report-worker.mjs';
import { summarizeWasmSamples } from '../../benchmarks/wasm-report.mjs';
import { wasmFlavorFiles } from '../../benchmarks/wasm-flavor-package.mjs';

export const FIXTURE_SOURCE_REVISION = 'a'.repeat(40);
export const FIXTURE_TIME = '2026-08-26T09:59:00.000Z';
const COMPLETED_AT = '2026-08-26T09:59:30.000Z';
const DIGEST = 'b'.repeat(64);
const REPORT_SCOPE = 'source/artifact/report provenance prerequisite; not sufficient for controlled performance or release claims';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const canonicalManifestUrl = new URL('../../benchmarks/comparison-cases.json', import.meta.url);
const canonicalManifestBytes = await readFile(canonicalManifestUrl);
const canonicalManifest = JSON.parse(canonicalManifestBytes.toString('utf8'));
const canonicalManifestSha256 = sha256(canonicalManifestBytes);
const currentAlphaManifestUrl = new URL('../../benchmarks/comparison-cases-current.json', import.meta.url);
const currentAlphaManifestBytes = await readFile(currentAlphaManifestUrl);
const currentAlphaManifest = JSON.parse(currentAlphaManifestBytes.toString('utf8'));
const currentAlphaManifestSha256 = sha256(currentAlphaManifestBytes);
const artifact = (relativePath, digest) => ({
  path: `dist/${relativePath}`,
  relativePath,
  sha256: digest,
  sizeBytes: 1,
  modifiedAt: FIXTURE_TIME,
});
const stableArtifacts = [artifact('index.js', 'c'.repeat(64))];
const experimentalArtifacts = [artifact('experimental.js', 'd'.repeat(64))];
const comparisonArtifacts = [...experimentalArtifacts, ...stableArtifacts];
const closure = (artifacts) => ({
  algorithm: JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM,
  fileCount: artifacts.length,
  totalSizeBytes: artifacts.reduce((total, entry) => total + entry.sizeBytes, 0),
  sha256: javascriptClosureDigest(artifacts),
});
const stableClosure = closure(stableArtifacts);
const comparisonClosure = closure(comparisonArtifacts);
const fixedThreadEnvironment = Object.freeze(
  Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, '1'])),
);

export const fixtureBuildIdentity = (sourceRevision = FIXTURE_SOURCE_REVISION) => ({
  schemaVersion: BUILD_IDENTITY_SCHEMA,
  sourceRevision,
  javascriptClosures: {
    stable: stableClosure,
    experimental: closure(experimentalArtifacts),
    comparison: comparisonClosure,
  },
});

const checksum = (length) => ({
  length,
  encoding: 'float64-le',
  exactSha256: DIGEST,
  sampleIndices: [0],
  sampleValues: [0],
  weightedSample: 0,
});

const allocationProof = (allocation) => (
  allocation === 'allocate'
    ? {
        contract: 'allocate',
        proof: 'fresh-non-shared',
        secondCallSameObject: false,
        firstSecondShareMemory: false,
        outputSharesInput: false,
      }
    : allocation === 'preallocate'
      ? {
          contract: 'preallocate',
          proof: 'supplied-destination',
          secondCallSameObject: true,
          firstSecondShareMemory: true,
          outputSharesInput: false,
        }
      : {
          contract: 'scalar-result',
          proof: 'scalar-result',
          secondCallSameObject: null,
          firstSecondShareMemory: null,
          outputSharesInput: null,
        }
);

const releaseProvenance = (packageIdentity, manifestSha256) => ({
  path: 'benchmark-release-provenance.json',
  sha256: 'e'.repeat(64),
  manifestSha256,
  archives: [
    { name: packageIdentity.name, file: 'ndarx.tgz', sha256: 'f'.repeat(64) },
    { name: 'ndarx-linux-x64-gnu', file: 'ndarx-linux-x64-gnu.tgz', sha256: '0'.repeat(64) },
  ],
});

const matchingComponents = (sourceRevision, { wasm = false } = {}) => ({
  nativeBuildIdentity: sourceRevision,
  nativeBuildIdentityMatchesRevision: true,
  wasmBuildIdentity: wasm ? sourceRevision : null,
  wasmBuildIdentityMatchesRevision: wasm ? true : null,
  bindingIdentitiesMatch: wasm ? true : null,
  javascriptSourceMatch: 'established',
  javascriptBuildIdentity: sourceRevision,
  javascriptBuildIdentityMatchesRevision: true,
  javascriptClosureMatchesSidecar: true,
  javascriptClosureKind: wasm ? 'stable' : 'comparison',
  bindingMatchesJavaScript: true,
  javascriptIdentityReason: null,
  retainedReleaseProvenanceMatchesPackage: true,
});

/**
 * Make a fully validated comparison-report fixture. The current-alpha variant
 * deliberately remains a custom manifest: it proves the bounded stable-root
 * floor only and cannot be mistaken for the historical canonical scorecard.
 */
export const comparisonReport = ({ packageIdentity, sourceRevision, manifestSha256, threadMode,
  policy = 'canonical',
}) => {
  if (policy !== 'canonical' && policy !== 'current-alpha') {
    throw new Error(`unknown comparison fixture policy: ${policy}`);
  }
  const isCurrentAlpha = policy === 'current-alpha';
  const fixtureManifest = isCurrentAlpha ? currentAlphaManifest : canonicalManifest;
  const fixtureManifestSha256 = isCurrentAlpha
    ? currentAlphaManifestSha256
    : canonicalManifestSha256;
  const fixtureManifestPath = isCurrentAlpha
    ? 'benchmarks/comparison-cases-current.json'
    : 'benchmarks/comparison-cases.json';
  const timing = {
    targetMillisecondsPerRound: 150,
    rounds: 12,
    warmupCalls: 3,
  };
  const threadPolicy = threadMode === '1'
    ? 'fixed:1'
    : 'inherited:RAYON_NUM_THREADS=unset;OMP_NUM_THREADS=unset;MKL_NUM_THREADS=unset;OPENBLAS_NUM_THREADS=unset;NUMEXPR_NUM_THREADS=unset;VECLIB_MAXIMUM_THREADS=unset;BLIS_NUM_THREADS=unset';
  const measurement = (benchmarkCase, key) => {
    const [library, apiSurface] = key.split('/');
    return {
      library,
      apiSurface,
      ...(library === 'NumPy' ? { libraryVersion: fixtureManifest.numpyVersion } : {}),
      statistics: {
        medianHz: 100,
        medianNs: 10_000_000,
        roundHz: Array.from({ length: timing.rounds }, () => 100),
        iterationsPerRound: 1,
        madPercent: 0,
      },
      correctness: {
        status: 'pass',
        outputDtype: benchmarkCase.dtype,
        outputShape: expectedOutputShape(benchmarkCase),
        checksum: checksum(expectedOutputLength(benchmarkCase)),
        allocation: allocationProof(benchmarkCase.allocation),
        inputs: expectedInputDescriptors(benchmarkCase).map((input) => ({
          name: input.name,
          dtype: benchmarkCase.dtype,
          shape: input.shape,
          before: checksum(input.shape.reduce((total, dimension) => total * dimension, 1)),
          after: checksum(input.shape.reduce((total, dimension) => total * dimension, 1)),
        })),
      },
    };
  };
  const lifecyclePolicy = comparisonLifecycleId(COMPARISON_DEFAULT_BUDGET_BYTES);
  const cases = fixtureManifest.cases.map((benchmarkCase) => ({
    ...benchmarkCase,
    threadPolicy,
    lifecyclePolicy,
    timingPolicy: timing,
    iterationCap: iterationCapFor(benchmarkCase, COMPARISON_DEFAULT_BUDGET_BYTES),
    outputBytesPerCall: outputBytesPerCall(benchmarkCase),
    inputChecksum: checksum(benchmarkCase.operation === 'matmul'
      ? benchmarkCase.shape.at(-1) ** 2
      : benchmarkCase.shape.at(-1)),
    measurements: expectedMeasurementKeys(benchmarkCase).map((key) => measurement(benchmarkCase, key)),
  }));
  return {
    schemaVersion: COMPARISON_REPORT_SCHEMA,
    suite: 'ndarx-operation-aligned-comparison',
    generatedAt: FIXTURE_TIME,
    source: {
      gitRevision: sourceRevision,
      worktreeDirty: false,
      manifest: { path: fixtureManifestPath, sha256: fixtureManifestSha256 },
      nativeArtifact: {
        path: 'ndarx.linux-x64-gnu.node',
        sha256: '1'.repeat(64),
        sizeBytes: 1,
        modifiedAt: FIXTURE_TIME,
      },
      loadedJavaScriptArtifacts: comparisonArtifacts,
      loadedJavaScriptClosure: { root: 'dist', ...comparisonClosure },
      runtimeIdentity: { package: { ...packageIdentity, buildIdentity: sourceRevision } },
      packageIdentity,
      packageMode: 'retained-package',
      releaseProvenance: releaseProvenance(packageIdentity, manifestSha256),
      sourceArtifactMatch: 'established',
      sourceArtifactMatchComponents: matchingComponents(sourceRevision),
      stableEntry: 'dist/index.js',
      experimentalEntry: 'dist/experimental.js',
    },
    claimEligibility: {
      eligible: !isCurrentAlpha,
      scope: REPORT_SCOPE,
      reasons: isCurrentAlpha ? ['custom-manifest'] : [],
    },
    selection: {
      manifestPath: fixtureManifestPath,
      manifestSha256: fixtureManifestSha256,
      manifestCaseCount: cases.length,
      selectedCaseCount: cases.length,
      manifestKind: isCurrentAlpha ? 'custom' : 'canonical',
      caseSet: 'full',
      runMode: 'full',
      selectedCaseIds: cases.map((entry) => entry.id),
      numpyIncluded: true,
    },
    environment: {
      platform: 'linux',
      arch: 'x64',
      os: 'Linux',
      logicalCpuCount: 8,
      totalMemoryBytes: 16 * 1024 ** 3,
      threadMode,
      threadPolicy,
      threadEnvironment: Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, threadMode === '1' ? '1' : 'unset'])),
      garbageCollectionExposed: true,
      node: 'v24.18.0',
      v8: '13.6',
      napi: '10',
      tier: 'native',
      rustc: '1.95.0',
      rustHost: 'x86_64-unknown-linux-gnu',
      rustFlags: 'collector-process-v1: {"CARGO_ENCODED_RUSTFLAGS":null,"RUSTFLAGS":null}',
      targetFeatures: 'collector-process-v1: NDARX_BENCH_TARGET_FEATURES=null; artifact features not observed',
      ndarxTier: 'native',
      cpuModel: 'fixture CPU',
      ndarxLinalgBackends: { matmul: 'matrixmultiply', decomposition: 'nalgebra' },
      dependencies: { ndarray: '1.0.0', 'ndarray-ops': '1.0.0' },
    },
    numpyPolicy: { ...timing, lifecyclePolicy, threadPolicy },
    memory: {
      initialRssBytes: 100, coordinatorMaximumRssBytes: 120, maximumObservedRssBytes: 200,
      maximumObservedRssGrowthBytes: 100,
      cases: cases.map(({ id }) => ({
        id, initialRssBytes: 50, maximumObservedRssBytes: 80, maximumObservedRssGrowthBytes: 30,
      })),
    },
    numpyEnvironment: {
      python: '3.12.10', pythonImplementation: 'CPython', platform: 'Linux', machine: 'x86_64', processor: 'fixture CPU',
      numpy: isCurrentAlpha ? '2.5.3' : '2.2.6', threadpoolctl: '3.6.0', numpyConfig: { 'Build Dependencies': { blas: { name: 'openblas' } } },
      threadMode, threadPolicy,
      threadEnvironment: Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, threadMode === '1' ? '1' : 'unset'])),
      threadPools: [{ user_api: 'blas', internal_api: 'openblas', num_threads: 1, version: '0.3.29' }],
    },
    methodology: {
      implementationOrder: COMPARISON_IMPLEMENTATION_ORDER,
      timing,
      lifecycle: {
        id: lifecyclePolicy,
        allocationIterationBudgetBytes: COMPARISON_DEFAULT_BUDGET_BYTES,
        nodeGarbageCollection: COMPARISON_NODE_GC_POLICY,
        maximumObservedRssGrowthBytes: COMPARISON_MAX_RSS_GROWTH_BYTES,
        rssObservation: COMPARISON_CASE_RSS_POLICY,
      },
    },
    cases,
    comparisons: buildPairwiseComparisons(cases),
  };
};

/** Synthetic schema-4 producer declarations, not authenticated execution or measurements. */
export const wasmEvidenceFixture = ({ packageIdentity, sourceRevision, manifestSha256, flavor = null,
  generatedAt = FIXTURE_TIME, packageRoot = '/temporary/package', sourcePackageRoot = '/temporary/source-package',
}) => {
  const selectedFlavor = flavor ?? 'scalar';
  const selection = wasmSelection({ wasmFlavor: flavor });
  const nativeArtifact = { path: `${packageRoot}/ndarx.linux-x64-gnu.node`, sha256: '1'.repeat(64), sizeBytes: 1024 };
  const loadedJavaScriptArtifacts = [{ path: `${packageRoot}/dist/index.js`, relativePath: 'index.js', sha256: 'c'.repeat(64), sizeBytes: 1 }];
  const wasmArtifacts = wasmFlavorFiles(selectedFlavor).map((relativePath, index) => ({
    path: `${packageRoot}/${relativePath}`, relativePath, sha256: String(index + 2).repeat(64), sizeBytes: 1024,
  }));
  const host = { platform: 'linux', arch: 'x64', os: 'fixture Linux', cpuModel: 'fixture CPU', logicalCpuCount: 8,
    totalMemoryBytes: 16 * 1024 ** 3, node: 'v24.18.0', v8: '13.6', napi: '10', rustc: '1.95.0',
    rustHost: 'x86_64-unknown-linux-gnu',
    rustFlags: 'collector-process-v1: {"CARGO_ENCODED_RUSTFLAGS":null,"RUSTFLAGS":null}',
    targetFeatures: 'collector-process-v1: NDARX_BENCH_TARGET_FEATURES=null; artifact features not observed',
    compilerMetadata: { scope: 'collector-process-v1', artifactBuild: 'not-observed',
      declarations: { CARGO_ENCODED_RUSTFLAGS: null, RUSTFLAGS: null, NDARX_BENCH_TARGET_FEATURES: null } },
  };
  const policy = { samples: 4, threadMode: '1', threadPolicy: 'fixed:1', threadEnvironment: fixedThreadEnvironment };
  const run = (tier, ordinal) => {
    const end = Date.parse(generatedAt) - (7 - ordinal) * 12_000;
    return {
      requestedTier: tier, loadedTier: tier, selection: structuredClone(selection),
      artifactProvenance: {
        packageMode: 'package-root', packageRoot, packageIdentity: structuredClone(packageIdentity),
        bindingBuildIdentity: sourceRevision, javascriptBuildIdentity: sourceRevision, javascriptIdentityReason: null,
        javascriptClosureKind: 'stable', loadedJavaScriptArtifacts: structuredClone(loadedJavaScriptArtifacts),
        loadedJavaScriptClosure: structuredClone(stableClosure),
        nativeArtifact: tier === 'native' ? structuredClone(nativeArtifact) : null,
        loadedNativeArtifacts: tier === 'native' ? [nativeArtifact.path] : [],
        loadedWasmArtifacts: tier === 'wasm' ? structuredClone(wasmArtifacts) : [],
      },
      runtime: {
        package: { ...packageIdentity, buildIdentity: sourceRevision },
        backend: { tier, wasmFlavor: tier === 'wasm' ? selectedFlavor : null,
          nativeFallbackReason: tier === 'wasm' ? 'forced-wasm' : null },
        platform: { target: 'linux-x64-gnu', package: tier === 'native' ? 'ndarx-linux-x64-gnu' : null, os: 'linux', arch: 'x64' },
        runtime: { engine: 'node', node: host.node, v8: host.v8, napi: host.napi, modules: '137' },
      },
      environment: { ...structuredClone(host), tier, suite: 'native-wasm-slowdown-worker', threadEnvironment: fixedThreadEnvironment,
        policy: { warmupMilliseconds: selection.warmupMilliseconds,
          timing: 'one timed window per case; parent aggregates counterbalanced samples', resultRetention: 'process-global last-result sink' } },
      correctness: { status: 'pass' }, timestamp: new Date(end - 1).toISOString(),
      execution: { pid: 2000 + ordinal, startedAt: new Date(end - 12_000).toISOString(),
        completedAt: new Date(end).toISOString(), status: 0, signal: null },
      results: Object.fromEntries(WASM_BENCHMARK_CASES.map(({ name, size, minTimeMs }) => [name,
        { size, opsPerSec: 100, meanMs: 10, iterations: Math.ceil(minTimeMs / 10) }])),
    };
  };
  const samples = Array.from({ length: 4 }, (_, index) => ({
    sample: index + 1,
    order: index % 2 === 0 ? 'native->wasm' : 'wasm->native',
    native: run('native', index * 2 + index % 2),
    wasm: run('wasm', index * 2 + (index + 1) % 2),
  }));
  const release = { ...releaseProvenance(packageIdentity, manifestSha256),
    path: `${flavor === null ? packageRoot : sourcePackageRoot}/benchmark-release-provenance.json` };
  const copiedArtifacts = [
    { relativePath: 'package.json', sha256: '4'.repeat(64), sizeBytes: 100 },
    { relativePath: 'index.js', sha256: '5'.repeat(64), sizeBytes: 100 },
    { relativePath: 'dist/index.js', sha256: loadedJavaScriptArtifacts[0].sha256, sizeBytes: loadedJavaScriptArtifacts[0].sizeBytes },
    { relativePath: 'ndarx.linux-x64-gnu.node', sha256: nativeArtifact.sha256, sizeBytes: nativeArtifact.sizeBytes },
    ...wasmArtifacts.map(({ path, ...descriptor }) => descriptor),
  ].sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  return {
    schemaVersion: 4,
    suite: 'ndarx-native-wasm-slowdown',
    selection, generatedAt,
    source: { gitRevision: sourceRevision, worktreeDirty: false },
    artifactProvenance: {
      packageMode: 'retained-package',
      packageRoot, packageIdentity,
      javascriptBuildIdentity: sourceRevision,
      javascriptIdentityReason: null,
      nativeBuildIdentity: sourceRevision,
      wasmBuildIdentity: sourceRevision,
      bindingIdentityMatches: true,
      nativeArtifact, loadedJavaScriptArtifacts, loadedJavaScriptClosure: structuredClone(stableClosure), wasmArtifacts,
      releaseProvenance: release,
      ...(flavor === null ? {} : { flavorIsolation: { schemaVersion: 1, mode: 'disposable-package-flavor-isolation',
        requestedFlavor: flavor, sourcePackageRoot, packageRoot, copiedArtifacts } }),
      sourceArtifactMatch: 'established',
      sourceArtifactMatchComponents: matchingComponents(sourceRevision, { wasm: true }),
    },
    claimEligibility: { eligible: flavor === null, reasons: flavor === null ? [] : ['explicit-wasm-flavor-selection'] },
    environment: { ...structuredClone(host), tier: 'native-versus-wasm diagnostic', suite: 'ndarx-native-wasm-slowdown',
      threadEnvironment: fixedThreadEnvironment, policy: { ...policy,
        sampleOrder: 'alternating native->wasm and wasm->native worker pairs', statistic: 'median with median absolute deviation percentage' } },
    runtime: { native: structuredClone(samples[0].native.runtime), wasm: structuredClone(samples[0].wasm.runtime) },
    artifacts: [nativeArtifact, loadedJavaScriptArtifacts[0], ...wasmArtifacts].map((artifact) => ({ ...artifact, status: 'present' })),
    policy,
    samples,
    rows: summarizeWasmSamples(samples),
  };
};

const memoryReport = ({ packageIdentity, sourceRevision, manifestSha256 }) => ({
  schemaVersion: 4,
  suite: 'ndarx-alpha-memory-contract',
  generatedAt: FIXTURE_TIME,
  packageIdentity,
  packageVersion: packageIdentity.version,
  backend: 'native',
  node: 'v24.18.0',
  workload: { ...MEMORY_WORKLOAD },
  source: { gitRevision: sourceRevision, worktreeDirty: false },
  environment: {
    suite: 'ndarx-alpha-memory-contract',
    tier: 'native',
    node: 'v24.18.0',
    threadEnvironment: fixedThreadEnvironment,
    policy: {
      ...MEMORY_MEASUREMENT_POLICY,
      threadEnvironment: fixedThreadEnvironment,
    },
  },
  rssBytes: { baseline: 100, peak: 200, afterGc: 120, peakGrowth: 100, steadyGrowth: 20 },
  limitsBytes: { maxPeakGrowth: 256 * 1024 * 1024, maxSteadyGrowth: 96 * 1024 * 1024 },
  allocationFailureCode: 'NDARX_E_VALUE',
  artifactProvenance: {
    packageMode: 'retained-package',
    packageRoot: '/temporary/native',
    packageIdentity,
    bindingBuildIdentity: sourceRevision,
    javascriptBuildIdentity: sourceRevision,
    javascriptIdentityReason: null,
    loadedJavaScriptClosure: stableClosure,
    releaseProvenance: releaseProvenance(packageIdentity, manifestSha256),
    sourceArtifactMatch: 'established',
  },
  health: { status: 'pass', peakGrowthWithinLimit: true, steadyGrowthWithinLimit: true },
});

/** Write a complete, internally validated schema fixture below `directory`. */
export async function writeCandidateObservationFixture({
  directory,
  releaseDirectory,
  repository = 'valerypopoff/ndarx',
  sourceRevision = FIXTURE_SOURCE_REVISION,
  packageIdentity,
  runId = 1234,
  runAttempt = 2,
} = {}) {
  const manifestSha256 = sha256(await readFile(join(releaseDirectory, 'manifest.json')));
  const reports = {
    'comparison-fixed-1': comparisonReport({ packageIdentity, sourceRevision, manifestSha256, threadMode: '1' }),
    'comparison-inherited': comparisonReport({ packageIdentity, sourceRevision, manifestSha256, threadMode: 'inherited' }),
    'native-wasm-fixed-1': wasmEvidenceFixture({ packageIdentity, sourceRevision, manifestSha256 }),
    'memory-native': memoryReport({ packageIdentity, sourceRevision, manifestSha256 }),
  };
  const files = {
    'comparison-fixed-1': 'comparison.fixed-1.json',
    'comparison-inherited': 'comparison.inherited.json',
    'native-wasm-fixed-1': 'native-wasm.fixed-1.json',
    'memory-native': 'memory.native.json',
  };
  const bytes = {};
  for (const [id, report] of Object.entries(reports)) {
    bytes[id] = Buffer.from(`${JSON.stringify(report)}\n`);
    await writeFile(join(directory, files[id]), bytes[id]);
  }
  const manifest = createCandidateObservationManifest({
    candidate: {
      repository,
      sourceRevision,
      package: packageIdentity,
      workflow: { runId, runAttempt },
      archiveManifestSha256: manifestSha256,
    },
    host: { platform: 'linux', arch: 'x64', node: 'v24.18.0' },
    reports: Object.fromEntries(Object.entries(bytes).map(([id, reportBytes]) => [id, { bytes: reportBytes }])),
    startedAt: FIXTURE_TIME,
    completedAt: COMPLETED_AT,
    id: '11111111-1111-4111-8111-111111111111',
  });
  await writeFile(join(directory, 'manifest.json'), `${JSON.stringify(manifest)}\n`);
  return { manifest, manifestSha256, reports };
}
