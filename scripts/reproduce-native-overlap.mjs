// Local diagnostic only. Force specific lifetime schedules, never an RSS result.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import { readNativeMemorySnapshot } from '../tests/support/native-memory-soak.mjs';
import { currentPlatformTarget, nativeBinaryName } from './package-contract.mjs';

const rows = 900_000;
const width = 8;
const bytes = rows * width * Float64Array.BYTES_PER_ELEMENT;
const MiB = 1024 ** 2;
const schedules = ['burst', 'burst-marking', 'steady', 'delayed'];
const controlled = (name) => name === 'steady' || name === 'delayed';
const writes = (name) => name === 'write-all' || name === 'write-yield';
const batchCount = (name) => controlled(name) ? 10 : name === 'burst-marking' ? 3 : 4;

export function summarize(name, samples, model = 'eager') {
  assert.ok(['eager', 'cow'].includes(model));
  assert.ok(schedules.includes(name) || writes(name));
  const perBatch = model === 'cow' && !writes(name) ? 1 : 4;
  const warm = controlled(name);
  const count = batchCount(name);
  assert.equal(samples.length, count + 1);
  for (const [i, { ledger, rss }] of samples.entries()) {
    assert.ok(Number.isSafeInteger(rss) && rss > 0);
    const last = i === count;
    assert.equal(samples[i].phase, last ? (warm ? 'released' : 'after-three-turns') : 'batch-' + (i + 1));
    const batches = Math.min(i + 1, count);
    const created = perBatch * batches;
    assert.equal(ledger.backingRegistrations, created);
    assert.equal(ledger.wrapperRegistrations, 4 * batches);
    assert.equal(ledger.bytesRegistered, created * bytes);
    assert.ok(ledger.liveWrappers >= ledger.liveBackings);
    assert.ok(ledger.liveWrappers <= ledger.liveBackings * (4 / perBatch));
    assert.equal(ledger.liveBytes, ledger.liveBackings * bytes);
    assert.equal(ledger.finalizedWrappers, 4 * batches - ledger.liveWrappers);
    if (name === 'write-yield') {
      // During each call the new owners must still be live. Older batches
      // can finalize between calls, with no guaranteed collection deadline.
      assert.ok(ledger.liveBackings >= (last ? 0 : perBatch) && ledger.liveBackings <= created);
      continue;
    }
    // The unforced observation after three turns depends on the runtime.
    if (!warm && last) continue;
    const live = warm ? (last ? 0 : name === 'delayed' && i === 9 ? 2 : 1) : batches;
    assert.equal(ledger.liveBackings, live * perBatch, name + ' sample ' + (i + 1));
    assert.equal(ledger.liveWrappers, live * 4);
  }
  const peak = Math.max(...samples.slice(0, -1).map(({ rss }) => rss));
  const growth = warm ? samples[9].rss - samples[2].rss : null;
  return {
    peakSampleMiB: peak / MiB, reached768MiB: peak >= 768 * MiB,
    growthMiB: warm ? growth / MiB : null,
    reached128MiBGrowth: warm ? growth >= 128 * MiB : null,
  };
}

async function measure(root, name, model) {
  const require = createRequire(import.meta.url);
  const np = require(join(root, 'dist/index.js'));
  assert.equal(np.tier, 'native');
  const raw = require(join(root, 'index.js'));
  const binary = join(root, nativeBinaryName(currentPlatformTarget()));
  assert.equal(require.cache[require.resolve(binary)]?.exports, raw, 'expected local binding');
  assert.equal(readNativeMemorySnapshot(raw).wrapperRegistrations, 0);
  assert.ok(process.execArgv.includes('--no-concurrent-marking'));
  assert.equal(typeof globalThis.gc, controlled(name) ? 'function' : 'undefined');
  if (name === 'burst-marking') {
    globalThis.markingRoots = Array.from({ length: 1_200_000 }, (_, i) => ({ i }));
  }
  const input = new Float64Array(rows * width);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < width; col++) {
      input[row * width + col] = (row % 2 === 0 ? -1 : 1) * (col + 1);
    }
  }
  function batch(keep) {
    // The stable facade is read-only. Use the binding for the write control.
    const a = (writes(name) ? raw : np).fromFloat64Array(input, [rows, width]);
    const b = a.copy();
    const c = b.copy();
    const d = c.copy();
    assert.deepEqual(d.shape, [rows, width]);
    assert.equal(d.item([0, 0]), -1);
    assert.equal(d.item([rows - 1, width - 1]), width);
    if (writes(name)) {
      const copies = [a, b, c, d];
      copies.forEach((copy, i) => copy.setItemScalar([0, 0], i + 1));
      assert.deepEqual(copies.map(copy => copy.item([0, 0])), [1, 2, 3, 4]);
    }
    if (keep) keep.push(a, b, c, d);
  }
  const samples = [];
  function sample(phase) {
    samples.push({ phase, rss: process.memoryUsage.rss(), ledger: readNativeMemorySnapshot(raw) });
  }
  const owners = [];
  if (controlled(name)) {
    async function settle() {
      globalThis.gc();
      await turn();
      await turn();
      await turn();
    }
    for (let i = 1; i <= batchCount(name); i++) {
      if (name !== 'delayed' || i !== 10) owners.length = 0;
      batch(owners);
      await settle();
      sample('batch-' + i);
      assert.equal(owners[0].item([0, 0]), -1);
    }
    owners.length = 0;
    await settle();
    sample('released');
  } else {
    // The optional comparison gives Node one turn between identical batches.
    // Leave the original synchronous schedules and cleanup observations intact.
    for (let i = 1; i <= batchCount(name); i++) {
      if (name === 'write-yield' && i > 1) await turn();
      batch();
      sample('batch-' + i);
    }
    await turn();
    await turn();
    await turn();
    sample('after-three-turns');
  }
  // Keep the input reachable throughout both experiments.
  assert.equal(input.at(-1), width);
  return { name, forcedGC: controlled(name), ...summarize(name, samples, model), samples };
}

function run(root, model) {
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.NDARX_FORCE_WASM;
  const results = [...schedules, 'write-all'].map((name) => {
    const flags = ['--no-concurrent-marking'];
    if (controlled(name)) flags.push('--expose-gc');
    const child = spawnSync(process.execPath, [...flags, import.meta.filename, root, model, name], {
      env, encoding: 'utf8', timeout: 90_000,
    });
    if (child.error) throw child.error;
    assert.equal(child.status, 0, name + ' failed: ' + (child.signal ?? child.stderr));
    return JSON.parse(child.stdout);
  });
  return { diagnosticOnly: true, model, node: process.version, platform: process.platform,
    arch: process.arch, root, bytesPerBacking: bytes, results };
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const [, , root = resolve(import.meta.dirname, '..'), model = 'cow', name] = process.argv;
  assert.ok(process.argv.length <= 5 && ['cow', 'eager'].includes(model)
    && (name === undefined || schedules.includes(name) || writes(name)),
  'usage: node scripts/reproduce-native-overlap.mjs [diagnostic-package-root] [cow|eager] [schedule]');
  console.log(JSON.stringify(name ? await measure(resolve(root), name, model) : run(resolve(root), model)));
}
