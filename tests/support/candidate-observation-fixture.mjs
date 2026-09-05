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
  COMPARISON_NODE_GC_POLICY, COMPARISON_MAX_RSS_GROWTH_BYTES, COMPARISON_RSS_OBSERVATION_POLICY,
} from '../../benchmarks/comparison-lifecycle.mjs';
import { MEMORY_WORKLOAD, MEMORY_MEASUREMENT_POLICY } from '../../benchmarks/memory-schema.mjs';
import { WASM_BENCHMARK_CASES, wasmSelection } from '../../benchmarks/wasm-report-worker.mjs';
import { summarizeWasmSamples } from '../../benchmarks/wasm-report.mjs';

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

export const comparisonReport = ({ packageIdentity, sourceRevision, manifestSha256, threadMode }) => {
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
  const cases = canonicalManifest.cases.map((benchmarkCase) => ({
    ...benchmarkCase,
    threadPolicy,
    lifecyclePolicy: 'bounded-output-134217728-bytes-v2',
    timingPolicy: timing,
    iterationCap: 1,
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
      manifest: { path: 'benchmarks/comparison-cases.json', sha256: canonicalManifestSha256 },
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
    claimEligibility: { eligible: true, scope: REPORT_SCOPE, reasons: [] },
    selection: {
      manifestPath: 'benchmarks/comparison-cases.json',
      manifestSha256: canonicalManifestSha256,
      manifestCaseCount: cases.length,
      selectedCaseCount: cases.length,
      manifestKind: 'canonical',
      caseSet: 'full',
      runMode: 'full',
      selectedCaseIds: cases.map((entry) => entry.id),
      numpyIncluded: true,
    },
    environment: {
      platform: 'linux',
      arch: 'x64',
      os: 'Linux',
      threadMode,
      threadPolicy,
      garbageCollectionExposed: true,
      node: 'v24.18.0',
      cpuModel: 'fixture CPU',
      ndarxLinalgBackends: { matmul: 'matrixmultiply', decomposition: 'nalgebra' },
    },
    numpyPolicy: { ...timing, lifecyclePolicy: 'bounded-output-134217728-bytes-v2', threadPolicy },
    memory: { initialRssBytes: 100, maximumObservedRssBytes: 200, maximumObservedRssGrowthBytes: 100 },
    numpyEnvironment: {
      python: '3.12.10', pythonImplementation: 'CPython', platform: 'Linux', machine: 'x86_64', processor: 'fixture CPU',
      numpy: '2.2.6', threadpoolctl: '3.6.0', numpyConfig: { 'Build Dependencies': { blas: { name: 'openblas' } } },
      threadMode, threadPolicy,
      threadEnvironment: Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, threadMode === '1' ? '1' : 'unset'])),
      threadPools: [{ user_api: 'blas', internal_api: 'openblas', num_threads: 1, version: '0.3.29' }],
    },
    methodology: {
      implementationOrder: COMPARISON_IMPLEMENTATION_ORDER,
      timing,
      lifecycle: {
        id: 'bounded-output-134217728-bytes-v2',
        allocationIterationBudgetBytes: 134_217_728,
        nodeGarbageCollection: COMPARISON_NODE_GC_POLICY,
        maximumObservedRssGrowthBytes: COMPARISON_MAX_RSS_GROWTH_BYTES,
        rssObservation: COMPARISON_RSS_OBSERVATION_POLICY,
      },
    },
    cases,
    comparisons: buildPairwiseComparisons(cases),
  };
};

const wasmCases = WASM_BENCHMARK_CASES.map(({ name, size }) => [name, size]);
const wasmRun = ({ tier, packageIdentity, sourceRevision }) => ({
  requestedTier: tier,
  loadedTier: tier,
  selection: wasmSelection(),
  artifactProvenance: {
    packageMode: 'retained-package',
    packageRoot: '/temporary/package',
    packageIdentity,
    bindingBuildIdentity: sourceRevision,
    javascriptBuildIdentity: sourceRevision,
    javascriptIdentityReason: null,
    loadedJavaScriptClosure: stableClosure,
  },
  runtime: tier === 'wasm' ? { backend: { wasmFlavor: 'scalar' } } : {},
  correctness: { status: 'pass' },
  timestamp: FIXTURE_TIME,
  results: Object.fromEntries(wasmCases.map(([name, size]) => [name, {
    size,
    opsPerSec: 100,
    meanMs: 1,
    iterations: 1,
  }])),
});

const wasmReport = ({ packageIdentity, sourceRevision, manifestSha256 }) => {
  const samples = Array.from({ length: 4 }, (_, index) => ({
    sample: index + 1,
    order: index % 2 === 0 ? 'native->wasm' : 'wasm->native',
    native: wasmRun({ tier: 'native', packageIdentity, sourceRevision }),
    wasm: wasmRun({ tier: 'wasm', packageIdentity, sourceRevision }),
  }));
  return {
    schemaVersion: 3,
    suite: 'ndarx-native-wasm-slowdown',
    selection: wasmSelection(),
    generatedAt: FIXTURE_TIME,
    source: { gitRevision: sourceRevision, worktreeDirty: false },
    artifactProvenance: {
      packageMode: 'retained-package',
      packageRoot: '/temporary/native',
      packageIdentity,
      javascriptBuildIdentity: sourceRevision,
      javascriptIdentityReason: null,
      nativeBuildIdentity: sourceRevision,
      wasmBuildIdentity: sourceRevision,
      bindingIdentityMatches: true,
      wasmArtifacts: [{ path: 'wasm-dist/ndarx_wasm.js' }, { path: 'wasm-dist/ndarx_wasm_bg.wasm' }],
      releaseProvenance: releaseProvenance(packageIdentity, manifestSha256),
      sourceArtifactMatch: 'established',
      sourceArtifactMatchComponents: matchingComponents(sourceRevision, { wasm: true }),
    },
    claimEligibility: { eligible: true, scope: REPORT_SCOPE, reasons: [] },
    policy: {
      samples: 4,
      threadMode: '1',
      threadPolicy: 'fixed:1',
      threadEnvironment: fixedThreadEnvironment,
    },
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
    'native-wasm-fixed-1': wasmReport({ packageIdentity, sourceRevision, manifestSha256 }),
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
