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
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, sep } from 'node:path';
import {
  assertPathBelow,
  resolveNdarxPackageRoot,
  verifyJavaScriptBuildIdentity,
} from '../scripts/artifact-provenance.mjs';

if (typeof globalThis.gc !== 'function') {
  throw new Error('Run the alpha memory contract with --expose-gc');
}

const args = process.argv.slice(2);
let packageRootArgument = null;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] !== '--package-root') {
    throw new Error(`unknown option ${args[index]}; use --package-root <path>`);
  }
  packageRootArgument = args[index + 1];
  if (!packageRootArgument || packageRootArgument.startsWith('--')) {
    throw new Error('--package-root requires a package directory');
  }
  index += 1;
}
const checkoutRoot = resolve(import.meta.dirname, '..');
const packageSource = resolveNdarxPackageRoot(packageRootArgument ?? checkoutRoot, {
  requireWasm: Boolean(packageRootArgument),
});
if (packageRootArgument && resolve(packageSource.root) === checkoutRoot) {
  throw new Error('--package-root must name an installed package, not this benchmark checkout');
}
const packageRoot = packageSource.root;
const entry = resolve(packageRoot, 'dist', 'index.js');
const require = createRequire(entry);
const np = require(entry);
const loadedNativeArtifacts = Object.keys(require.cache)
  .filter((path) => path.endsWith('.node'));
for (const path of loadedNativeArtifacts) {
  assertPathBelow(packageRoot, path, 'loaded native artifact');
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
  schemaVersion: 2,
  packageVersion: np.showRuntime().package.version,
  backend: np.tier,
  node: process.version,
  workload: {
    arrayElements: ARRAY_ELEMENTS,
    heldArrays: 24,
    repeatIterations: 200,
  },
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
    packageMode: packageRootArgument ? 'package-root' : 'checkout',
    packageRoot,
    packageIdentity: packageSource.packageMetadata,
    bindingBuildIdentity: np.showRuntime().package.buildIdentity,
    javascriptBuildIdentity: javascriptIdentity.sidecar?.sourceRevision ?? null,
    javascriptIdentityReason: javascriptIdentity.reason,
    javascriptClosureKind: javascriptIdentity.closureKind,
    loadedJavaScriptClosure: javascriptIdentity.observedClosure,
    loadedNativeArtifacts,
  },
};

console.log(JSON.stringify(report, null, 2));
assert.ok(
  peakGrowth <= MAX_PEAK_GROWTH,
  `alpha workload peak RSS grew by ${peakGrowth} bytes (limit ${MAX_PEAK_GROWTH})`,
);
assert.ok(
  steadyGrowth <= MAX_STEADY_GROWTH,
  `alpha workload post-GC RSS grew by ${steadyGrowth} bytes (limit ${MAX_STEADY_GROWTH})`,
);
console.log('Alpha memory contract passed.');
