import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, open, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { captureMemoryNativeArtifact, MAX_MEMORY_NATIVE_ARTIFACT_BYTES } from './memory-provenance.mjs';
import {
  MEMORY_GC_TURNS, MEMORY_LIMITS_BYTES, MEMORY_MEASUREMENT_POLICY, MEMORY_REPEAT_BATCHES,
  MEMORY_REPORT_SCHEMA, MEMORY_WARMUP_ITERATIONS, MEMORY_WORKLOAD,
} from './memory-schema.mjs';

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-memory-provenance-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const packageRoot = join(root, 'package');
  await mkdir(packageRoot);
  const path = join(packageRoot, 'ndarx.fixture.node');
  const bytes = Buffer.from([0, 255, 1, 128, 42]);
  await writeFile(path, bytes);
  return { root, packageRoot, path, bytes };
}

test('captures exact native digest and size while returning metadata only', async (t) => {
  const { packageRoot, path, bytes } = await fixture(t);
  assert.deepEqual(await captureMemoryNativeArtifact(packageRoot, [path]), {
    path, sha256: createHash('sha256').update(bytes).digest('hex'), sizeBytes: bytes.length,
  });
});

test('requires exactly one loaded native artifact', async (t) => {
  const { packageRoot, path } = await fixture(t);
  for (const artifacts of [undefined, null, {}, path, [], [path, path]]) {
    await assert.rejects(captureMemoryNativeArtifact(packageRoot, artifacts), /exactly one loaded native artifact/);
  }
});

test('requires an absolute native path and rejects missing or escaped files', async (t) => {
  const { root, packageRoot } = await fixture(t);
  for (const path of [undefined, null, 1, {}, 'relative.node', join(packageRoot, 'not-native.js')]) {
    await assert.rejects(captureMemoryNativeArtifact(packageRoot, [path]), /absolute \.node path/);
  }
  await assert.rejects(captureMemoryNativeArtifact(packageRoot, [join(packageRoot, 'missing.node')]), /ENOENT/);
  const outside = join(root, 'outside.node');
  await writeFile(outside, 'fixture');
  await assert.rejects(captureMemoryNativeArtifact(packageRoot, [outside]), /must remain below/);
});

for (const kind of ['directory', 'empty', 'marked', 'oversized']) {
  test(`rejects ${kind} native files before trusting a descriptor`, async (t) => {
    const { packageRoot, path } = await fixture(t);
    if (kind === 'directory') {
      await rm(path);
      await mkdir(path);
    } else if (kind === 'marked') {
      await writeFile(`${path}.in-progress.json`, '{}');
    } else {
      const handle = await open(path, 'w');
      try { await handle.truncate(kind === 'oversized' ? MAX_MEMORY_NATIVE_ARTIFACT_BYTES + 1 : 0); }
      finally { await handle.close(); }
    }
    await assert.rejects(captureMemoryNativeArtifact(packageRoot, [path]), /regular file|byte size is out of bounds|attempt marker/);
  });
}

test('rejects native paths redirected through a package directory link', async (t) => {
  const { root, packageRoot } = await fixture(t);
  const alias = join(root, 'package-alias');
  await symlink(packageRoot, alias, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(captureMemoryNativeArtifact(alias, [join(alias, 'ndarx.fixture.node')]), /physical.*symlink\/junction/);
});

test('rejects a native file symlink even when its target stays inside the package',
  { skip: process.platform === 'win32' }, async (t) => {
    const { packageRoot, path } = await fixture(t);
    const alias = join(packageRoot, 'alias.node');
    await symlink(path, alias);
    await assert.rejects(captureMemoryNativeArtifact(packageRoot, [alias]), /regular file.*symlink/);
  });

test('native provenance capture leaves the alpha memory limits and measurement protocol unchanged', () => {
  assert.equal(MEMORY_REPORT_SCHEMA, 4);
  assert.deepEqual(MEMORY_WORKLOAD, { arrayElements: 131072, heldArrays: 24, repeatIterations: 200 });
  assert.deepEqual(MEMORY_LIMITS_BYTES, { maxPeakGrowth: 256 * 1024 * 1024, maxSteadyGrowth: 96 * 1024 * 1024 });
  assert.deepEqual([MEMORY_GC_TURNS, MEMORY_WARMUP_ITERATIONS, MEMORY_REPEAT_BATCHES], [4, 12, 20]);
  assert.deepEqual(MEMORY_MEASUREMENT_POLICY, {
    garbageCollection: 'four GC plus setImmediate turns before each retained RSS observation',
    peakMeasurement: 'sampled process RSS during bounded held and repeated supported workloads',
  });
});
