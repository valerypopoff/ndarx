#!/usr/bin/env node

/**
 * Bounded alpha memory contract.
 *
 * This is a regression detector, not a precise heap profiler. It records RSS
 * around a repeatable supported workflow, verifies that post-GC steady state
 * stays bounded, and proves that an over-limit allocation rejects without
 * terminating the process.
 *
 * Run with: node --expose-gc benchmarks/memory-check.mjs
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, sep } from 'node:path';
import {
  beginComparisonOutputAttempt,
  commitComparisonOutput,
  failComparisonOutputAttempt,
  recoverInterruptedComparisonOutput,
} from './comparison-output.mjs';
import { captureBenchmarkEnvironment } from './environment.mjs';
import {
  assessArtifactClaimProvenance,
  assertPathBelow,
  assertRealPathBelow,
  isFullGitSha,
  readRetainedReleaseProvenance,
  resolveNdarxPackageRoot,
  verifyJavaScriptBuildIdentity,
} from '../scripts/artifact-provenance.mjs';

const args = process.argv.slice(2);
let packageRootArgument = null;
let releaseProvenanceArgument = null;
let jsonOutputArgument = null;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === '--package-root') {
    packageRootArgument = args[index + 1];
    if (!packageRootArgument || packageRootArgument.startsWith('--')) {
      throw new Error('--package-root requires a package directory');
    }
  } else if (args[index] === '--release-provenance') {
    releaseProvenanceArgument = args[index + 1];
    if (!releaseProvenanceArgument || releaseProvenanceArgument.startsWith('--')) {
      throw new Error('--release-provenance requires a provenance record path');
    }
  } else if (args[index] === '--json') {
    jsonOutputArgument = args[index + 1];
    if (!jsonOutputArgument || jsonOutputArgument.startsWith('--')) {
      throw new Error('--json requires an output path');
    }
  } else {
    throw new Error(`unknown option ${args[index]}; use --package-root <path>, optional --release-provenance <path>, and optional --json <path>`);
  }
  index += 1;
}
if (releaseProvenanceArgument && !packageRootArgument) {
  throw new Error('--release-provenance requires --package-root');
}
const jsonOutputPath = jsonOutputArgument ? resolve(jsonOutputArgument) : null;
if (jsonOutputPath) recoverInterruptedComparisonOutput(jsonOutputPath);
const jsonAttempt = jsonOutputPath
  ? beginComparisonOutputAttempt(jsonOutputPath, {
      suite: 'ndarx-alpha-memory-contract',
      requestedAt: new Date().toISOString(),
    })
  : null;
let terminalFailure;
process.on('uncaughtExceptionMonitor', (error) => {
  terminalFailure = { error: error instanceof Error ? error.message : String(error) };
});
process.on('exit', (code) => {
  if (code === 0 || !jsonAttempt || jsonAttempt.finished) return;
  try { failComparisonOutputAttempt(jsonAttempt, terminalFailure); } catch { /* preserve original failure */ }
});
if (typeof globalThis.gc !== 'function') {
  throw new Error('Run the alpha memory contract with --expose-gc');
}
const checkoutRoot = resolve(import.meta.dirname, '..');
const packageSource = resolveNdarxPackageRoot(packageRootArgument ?? checkoutRoot, {
  requireWasm: Boolean(packageRootArgument),
});
if (packageRootArgument && resolve(packageSource.root) === checkoutRoot) {
  throw new Error('--package-root must name an installed package, not this benchmark checkout');
}
const packageRoot = packageSource.root;
const releaseProvenance = readRetainedReleaseProvenance(packageRoot, releaseProvenanceArgument, {
  packageMetadata: packageSource.packageMetadata,
});
const packageMode = releaseProvenance ? 'retained-package'
  : packageRootArgument ? 'package-root' : 'checkout';
const entry = resolve(packageRoot, 'dist', 'index.js');
const require = createRequire(entry);
const np = require(entry);
const loadedNativeArtifacts = Object.keys(require.cache)
  .filter((path) => path.endsWith('.node'));
for (const path of loadedNativeArtifacts) {
  assertPathBelow(packageRoot, path, 'loaded native artifact');
  assertRealPathBelow(packageRoot, path, 'loaded native artifact');
}
const distRoot = resolve(packageRoot, 'dist');
const loadedJavaScriptArtifacts = Object.keys(require.cache)
  .map((path) => resolve(path))
  .filter((path) => path.startsWith(`${distRoot}${sep}`) && path.endsWith('.js'))
  .sort()
  .map((path) => ({
    path,
    relativePath: path.slice(distRoot.length + 1).replaceAll(sep, '/'),
    sha256: createHash('sha256').update(readFileSync(path)).digest('hex'),
    sizeBytes: statSync(path).size,
  }));
const javascriptIdentity = verifyJavaScriptBuildIdentity(packageRoot, loadedJavaScriptArtifacts, {
  closureKind: 'stable',
});
const runtime = np.showRuntime();
const runtimeIdentity = runtime.package.buildIdentity;
const commandOutput = (command, commandArgs) => {
  const result = spawnSync(command, commandArgs, {
    cwd: checkoutRoot,
    encoding: 'utf8',
    windowsHide: true,
  });
  return result.status === 0 ? String(result.stdout || '').trim() : null;
};
const checkoutRevision = commandOutput('git', ['rev-parse', 'HEAD']);
const sourceRevision = isFullGitSha(javascriptIdentity.sidecar?.sourceRevision)
  ? javascriptIdentity.sidecar.sourceRevision
  : (!packageRootArgument && isFullGitSha(checkoutRevision) ? checkoutRevision : null);
const worktreeDirty = packageRootArgument ? false : (() => {
  const status = commandOutput('git', ['status', '--porcelain=v1', '--untracked-files=all']);
  return status !== null && status !== '';
})();
const provenanceAssessment = assessArtifactClaimProvenance({
  packageMode,
  sourceRevision,
  worktreeDirty,
  releaseProvenance,
  nativeBuildIdentity: runtimeIdentity,
  javascriptIdentity,
  bindingMatchesJavaScript: isFullGitSha(runtimeIdentity)
    && runtimeIdentity === javascriptIdentity.sidecar?.sourceRevision,
});
const MIB = 1024 * 1024;
const ARRAY_ELEMENTS = 131_072; // 1 MiB of float64 payload.
const MAX_STEADY_GROWTH = 96 * MIB;
const MAX_PEAK_GROWTH = 256 * MIB;

const rss = () => process.memoryUsage().rss;
const settle = async () => {
  for (let i = 0; i < 4; i++) {
    globalThis.gc();
    await new Promise((resolveTurn) => setImmediate(resolveTurn));
  }
};

// Warm JIT, loader, Rust pool, and finalizer paths before taking the baseline.
for (let i = 0; i < 12; i++) {
  const left = np.full([ARRAY_ELEMENTS], i, 'float64');
  const right = np.ones([ARRAY_ELEMENTS], 'float64');
  assert.equal(np.mean(np.add(left, right)), i + 1);
}
await settle();

const baseline = rss();
let peak = baseline;

// Hold a bounded working set so peak reporting has a real signal.
let held = [];
for (let i = 0; i < 24; i++) {
  held.push(np.full([ARRAY_ELEMENTS], i, 'float64'));
  peak = Math.max(peak, rss());
}
held = [];
await settle();

// Exercise repeated allocations, reductions, arithmetic, and zero-copy views.
for (let batch = 0; batch < 20; batch++) {
  for (let i = 0; i < 10; i++) {
    const input = np.full([ARRAY_ELEMENTS], batch + i, 'float64');
    const centered = np.subtract(input, np.full([ARRAY_ELEMENTS], batch, 'float64'));
    const scaled = np.divide(centered, np.full([ARRAY_ELEMENTS], 2, 'float64'));
    assert.equal(scaled.reshape([256, 512]).T.shape[0], 512);
    assert.ok(Number.isFinite(np.sum(scaled)));
    peak = Math.max(peak, rss());
  }
  await settle();
}

const afterGc = rss();
const steadyGrowth = afterGc - baseline;
const peakGrowth = peak - baseline;

let allocationError;
try {
  np.zeros([Math.floor((1024 * MIB) / 8) + 1], 'float64');
} catch (error) {
  allocationError = error;
}
assert.ok(allocationError instanceof np.NdarxError, 'over-limit allocation must be recoverable');
assert.equal(allocationError.code, 'NDARX_E_VALUE');
assert.deepEqual(np.tolist(np.ones([2], 'float64')), [1, 1]);

const report = {
  schemaVersion: 4,
  suite: 'ndarx-alpha-memory-contract',
  generatedAt: new Date().toISOString(),
  packageVersion: runtime.package.version,
  packageIdentity: packageSource.packageMetadata,
  backend: np.tier,
  node: process.version,
  source: {
    gitRevision: sourceRevision,
    worktreeDirty,
  },
  workload: {
    arrayElements: ARRAY_ELEMENTS,
    heldArrays: 24,
    repeatIterations: 200,
  },
  environment: captureBenchmarkEnvironment({
    tier: np.tier,
    suite: 'ndarx-alpha-memory-contract',
    policy: {
      garbageCollection: 'four GC plus setImmediate turns before each retained RSS observation',
      peakMeasurement: 'sampled process RSS during bounded held and repeated supported workloads',
      threadEnvironment: Object.fromEntries(
        ['RAYON_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'NUMEXPR_NUM_THREADS', 'VECLIB_MAXIMUM_THREADS', 'BLIS_NUM_THREADS']
          .map((key) => [key, process.env[key] ?? 'unset']),
      ),
    },
  }),
  rssBytes: {
    baseline,
    peak,
    afterGc,
    peakGrowth,
    steadyGrowth,
  },
  limitsBytes: {
    maxPeakGrowth: MAX_PEAK_GROWTH,
    maxSteadyGrowth: MAX_STEADY_GROWTH,
  },
  allocationFailureCode: allocationError.code,
  artifactProvenance: {
    packageMode,
    packageRoot,
    packageIdentity: packageSource.packageMetadata,
    bindingBuildIdentity: runtimeIdentity,
    javascriptBuildIdentity: javascriptIdentity.sidecar?.sourceRevision ?? null,
    javascriptIdentityReason: javascriptIdentity.reason,
    javascriptClosureKind: javascriptIdentity.closureKind,
    loadedJavaScriptClosure: javascriptIdentity.observedClosure,
    loadedNativeArtifacts,
    releaseProvenance,
    sourceArtifactMatch: provenanceAssessment.sourceArtifactMatch,
    sourceArtifactMatchComponents: provenanceAssessment.sourceArtifactMatchComponents,
  },
  claimEligibility: provenanceAssessment.claimEligibility,
  health: {
    status: peakGrowth <= MAX_PEAK_GROWTH && steadyGrowth <= MAX_STEADY_GROWTH ? 'pass' : 'fail',
    peakGrowthWithinLimit: peakGrowth <= MAX_PEAK_GROWTH,
    steadyGrowthWithinLimit: steadyGrowth <= MAX_STEADY_GROWTH,
  },
};

assert.ok(
  peakGrowth <= MAX_PEAK_GROWTH,
  `alpha workload peak RSS grew by ${peakGrowth} bytes (limit ${MAX_PEAK_GROWTH})`,
);
assert.ok(
  steadyGrowth <= MAX_STEADY_GROWTH,
  `alpha workload post-GC RSS grew by ${steadyGrowth} bytes (limit ${MAX_STEADY_GROWTH})`,
);
if (jsonAttempt) commitComparisonOutput(jsonAttempt, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
console.log('Alpha memory contract passed.');
