import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { Worker, parentPort } from 'node:worker_threads';
import { runBoundedWorker } from '../../examples/preview-consumer/run-worker.mjs';
import { analyticComposition, compositionGrowth, readNativeMemorySnapshot, SOAK_ROWS, validateSoak } from './native-memory-soak.mjs';

const require = createRequire(import.meta.url);
const mode = process.argv[2];
const gcControlParent = mode === 'soak-trace-gc-control';
const traceParent = mode === 'soak-trace' || mode === 'soak-trace-smoke' || gcControlParent;
const gcControlWorker = mode === 'soak-worker' && process.argv[4] === 'trace-gc-control';
const traceWorker = mode === 'soak-worker' && ['trace', 'trace-gc-control'].includes(process.argv[4]);
const soakParent = mode === 'soak' || mode === 'soak-smoke' || traceParent;
let packageRoot = resolve(import.meta.dirname, '../..');
if (traceWorker || mode === 'ledger' || mode === 'ledger-worker') {
  assert.equal(process.argv.length, traceWorker ? 6 : 4, 'diagnostic package root required');
  packageRoot = resolve(process.argv[traceWorker ? 5 : 3]);
}
const packageEntry = join(packageRoot, 'dist/index.js');
const np = soakParent ? undefined : require(packageEntry);
if (np) assert.equal(np.tier, 'native');
const raw = traceWorker || mode === 'ledger' || mode === 'ledger-worker'
  ? require(join(packageRoot, 'index.js')) : undefined;
const snapshot = () => readNativeMemorySnapshot(raw);
const MIB = 1024 * 1024;
const elements = 2 * MIB;
const bytes = elements * 8;
const turn = () => new Promise((resolve) => setImmediate(resolve));
const collect = async () => {
  assert.equal(typeof globalThis.gc, 'function');
  for (let i = 0; i < 6; i++) {
    globalThis.gc();
    await turn();
  }
};
const external = () => process.memoryUsage().external;
const approximately = (actual, expected, message) => {
  assert.ok(Math.abs(actual - expected) < MIB, `${message}: ${actual} vs ${expected}`);
};

if (mode === 'ledger-worker') {
  assert.ok(parentPort, 'ledger control requires an owned worker');
  const baseline = snapshot();
  const array = np.full([1024], 9);
  const view = array.reshape([32, 32]);
  parentPort.postMessage({ baseline, retained: snapshot(), value: view.item([0, 0]) });
  parentPort.close(); // Also exercise teardown with live native owners.
} else if (mode === 'ledger') {
  await collect();
  const baseline = snapshot();
  let owner = np.full([1024], 7);
  let view = owner.reshape([32, 32]);
  let transposed = view.T;
  const shared = snapshot();
  assert.equal(shared.liveWrappers - baseline.liveWrappers, 3);
  assert.equal(shared.liveBackings - baseline.liveBackings, 1);
  assert.ok(shared.liveBytes - baseline.liveBytes >= 8192);
  let copy = transposed.copy();
  const copied = snapshot();
  assert.equal(copied.liveBackings - baseline.liveBackings, 2);
  assert.ok(copied.liveBytes > shared.liveBytes);
  const isolated = await new Promise((fulfill, reject) => {
    const worker = new Worker(new URL(import.meta.url), { argv: ['ledger-worker', packageRoot] });
    let result;
    worker.once('message', message => { result = message; });
    worker.once('error', reject);
    worker.once('exit', code => code === 0 && result ? fulfill(result) : reject(new Error(`ledger worker exited ${code}`)));
  });
  assert.equal(isolated.baseline.liveWrappers, 0);
  assert.equal(isolated.baseline.wrapperRegistrations, 0);
  assert.equal(isolated.retained.liveWrappers, 2);
  assert.equal(isolated.retained.liveBackings, 1);
  assert.equal(isolated.value, 9);
  assert.equal(view.item([0, 0]), 7);
  assert.deepEqual(snapshot(), copied, 'worker counters must not contaminate the parent environment');
  assert.throws(() => owner.reshape([1025]));
  assert.throws(() => np.zeros([2 ** 30]));
  assert.deepEqual(snapshot(), copied, 'errors must not leave ledger entries');
  let exported = np.toTypedArray(copy);
  assert.deepEqual(snapshot(), copied, 'JS-owned export is independent of native ledger');
  owner = null; view = null;
  await collect();
  assert.equal(snapshot().liveWrappers - baseline.liveWrappers, 2);
  assert.equal(snapshot().liveBackings - baseline.liveBackings, 2);
  assert.equal(transposed.item([0, 0]), 7);
  transposed = null;
  await collect();
  assert.equal(snapshot().liveBackings - baseline.liveBackings, 1);
  assert.equal(copy.item([0, 0]), 7);
  copy = null;
  await collect();
  const released = snapshot();
  assert.equal(released.liveWrappers, baseline.liveWrappers);
  assert.equal(released.liveBackings, baseline.liveBackings);
  assert.equal(released.liveBytes, baseline.liveBytes);
  assert.equal(released.finalizedWrappers - baseline.finalizedWrappers, 4);
  assert.equal(exported[0], 7);
  assert.equal(exported.at(-1), 7);
  exported = null;
  console.log(JSON.stringify({ mode, baseline, shared, copied, released, isolated }));
} else if (mode === 'lifetime' || mode === 'worker') {
  await collect();
  const baseline = external();
  let owner = np.full([elements], 7);
  const original = new WeakRef(owner);
  let views = Array.from({ length: 40 }, () => owner.reshape([1024, 2048]).T);
  const firstView = new WeakRef(views[0]);
  owner = null;
  await collect();
  assert.equal(original.deref(), undefined, 'view must not keep parent wrapper alive');
  assert.equal(views[0].item([0, 0]), 7);
  let copy = views[0].copy();
  const copied = new WeakRef(copy);
  views = null;
  await collect();
  assert.equal(firstView.deref(), undefined, 'unreachable views must finalize');
  assert.equal(copy.item([0, 0]), 7);
  let exported = np.toTypedArray(copy);
  // V8's reported external-memory statistic covers ArrayBuffers/strings, not
  // N-API's pressure adjustment. Exact backing counts are tested in Rust; this
  // statistic verifies only the independently exported JS-owned buffer.
  approximately(external() - baseline, bytes, 'typed export owns an independent copy');
  assert.throws(() => copy.reshape([elements + 1]));
  assert.throws(() => np.zeros([2 ** 30]));
  await collect();
  assert.equal(copy.item([0, 0]), 7, 'errors leave the source valid');
  copy = null;
  await collect();
  assert.equal(copied.deref(), undefined, 'export must not keep source wrapper alive');
  approximately(external() - baseline, bytes, 'export survives source finalization');
  assert.equal(exported[0], 7);
  assert.equal(exported.at(-1), 7);
  exported = null;
  await collect();
  approximately(external(), baseline, 'exported buffer is reclaimed');
  if (mode === 'worker') {
    // Keep live allocations until environment teardown, not merely post-GC.
    const retained = np.full([elements], 11).reshape([1024, 2048]).T;
    parentPort.postMessage(retained.item([0, 0]));
    if (process.argv[3] === 'terminate') {
      setInterval(() => assert.equal(retained.item([0, 0]), 11), 1000);
    } else {
      parentPort.close();
    }
  } else {
    console.log(JSON.stringify({ mode, baseline, after: external() }));
  }
} else if (mode === 'ordinary') {
  assert.equal(typeof globalThis.gc, 'undefined', 'ordinary pressure must not force GC');
  const samples = [];
  const batch = (i) => {
    const input = np.full([elements], i);
    const added = np.add(input, 2);
    const output = np.divide(added, 2);
    assert.equal(output.reshape([1024, 2048]).T.item([0, 0]), (i + 2) / 2);
    assert.equal(np.mean(output), (i + 2) / 2);
  };
  for (let i = 0; i < 24; i++) {
    batch(i);
    await turn(); await turn(); await turn();
    samples.push(process.memoryUsage());
    assert.ok(samples.at(-1).rss < 768 * MIB, 'ordinary allocation RSS exceeded 768 MiB');
  }
  assert.ok(samples.at(-1).rss - samples[7].rss < 128 * MIB, 'ordinary allocation retains repeated batches');
  console.log(JSON.stringify({ mode, samples }));
} else if (mode === 'composition' || mode === 'composition-marking' || mode === 'copy-burst') {
  assert.equal(typeof globalThis.gc, 'undefined', 'composed pressure must not force GC');
  const traceBatch = process.argv[3] === '--ledger';
  const diagnostic = traceBatch ? require(join(packageRoot, 'index.js')) : undefined;
  const copyBurst = mode === 'copy-burst';
  const paired = mode === 'composition' && process.platform === 'win32' && process.arch === 'x64'
    && /^(24|26)\./.test(process.versions.node) && process.execArgv.includes('--no-concurrent-marking');
  if (copyBurst || mode === 'composition-marking') {
    assert.ok(process.execArgv.includes('--no-concurrent-marking'));
  }
  // Keep a nontrivial JS object graph reachable across every native batch.
  // A nearly empty heap can finish serial marking before old backings pile up.
  if (mode === 'composition-marking') {
    globalThis.markingRoots = Array.from({ length: 1_200_000 }, (_, i) => ({ i }));
  }
  const rows = copyBurst ? 900_000 : 1_000_000;
  const width = 8;
  const input = new Float64Array(rows * width);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < width; column++) {
      input[row * width + column] = (row % 2 === 0 ? -1 : 1) * (column + 1);
    }
  }
  const batch = () => {
    const array = np.fromFloat64Array(input, [rows, width]);
    if (copyBurst) {
      // Four independent logical arrays without computing statistics.
      const last = array.copy().copy().copy();
      assert.deepEqual(last.shape, [rows, width]);
      return;
    }
    const means = np.mean(array, { axis: 0 });
    const scales = np.std(array, { axis: 0 });
    const standardized = np.divide(np.subtract(array, means), scales);
    const transposed = standardized.T.copy();
    const correlation = np.divide(np.matmul(transposed, standardized), rows);
    assert.deepEqual(Array.from(np.toTypedArray(means)), Array(width).fill(0));
    assert.deepEqual(Array.from(np.toTypedArray(scales)), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual(Array.from(np.toTypedArray(correlation)), Array(width * width).fill(1));
  };
  const samples = [];
  const checkMemory = (ok, message) => {
    if (!ok) {
      assert.fail(`${message}\n${JSON.stringify({
        mode, node: process.version, v8: process.versions.v8,
        platform: process.platform, arch: process.arch,
        serialMarking: process.execArgv.includes('--no-concurrent-marking'),
        batch: samples.length, samples,
      })}`);
    }
  };
  for (let i = 0; i < 10; i++) {
    batch();
    const computeRss = paired ? process.memoryUsage.rss() : undefined;
    await turn(); await turn(); await turn();
    samples.push(process.memoryUsage());
    if (paired) {
      samples.at(-1).computeRss = computeRss;
      checkMemory(computeRss < 768 * MIB, 'composed compute RSS reached 768 MiB');
    }
    if (traceBatch) samples.at(-1).ledger = readNativeMemorySnapshot(diagnostic);
    checkMemory(samples.at(-1).rss < 768 * MIB, 'composed allocation RSS reached 768 MiB');
  }
  const growth = paired ? compositionGrowth(samples) : undefined;
  checkMemory(growth ? growth.passes : samples.at(-1).rss - samples[2].rss < 128 * MIB,
    'composed allocation retains old batches');
  console.log(JSON.stringify({ mode, samples, growth }));
} else if (soakParent) {
  assert.equal(typeof globalThis.gc, gcControlParent ? 'function' : 'undefined', 'invalid soak GC policy');
  assert.equal(process.argv.length, traceParent ? 4 : 3, 'soak accepts no workload or budget overrides');
  const full = mode === 'soak' || mode === 'soak-trace' || gcControlParent;
  let report;
  try {
    report = await runBoundedWorker(new URL(import.meta.url), {
      argv: ['soak-worker', full ? 'full' : 'smoke',
        ...(traceParent ? [gcControlParent ? 'trace-gc-control' : 'trace', resolve(process.argv[3])] : [])],
    });
    if (full && !gcControlParent) report.acceptance = validateSoak(report.samples);
    console.log(JSON.stringify(report));
  } catch (error) {
    console.error(JSON.stringify({ status: 'failed', error: error.message,
      samples: report?.samples ?? error.memoryTrace?.filter(sample => sample.phase === 'afterYield') ?? [],
      memoryTrace: error.memoryTrace ?? report?.memoryTrace ?? [], mainThread: report?.mainThread }));
    process.exitCode = 1;
  }
} else if (mode === 'soak-worker') {
  assert.ok(parentPort, 'soak must run in one owned worker');
  assert.equal(typeof globalThis.gc, gcControlWorker ? 'function' : 'undefined', 'invalid soak GC policy');
  assert.ok(['full', 'smoke'].includes(process.argv[3]) && process.argv.length === (traceWorker ? 6 : 4), 'invalid soak profile');
  if (traceWorker) snapshot(); // Fail before allocating if the private build is absent.
  const rows = process.argv[3] === 'full' ? SOAK_ROWS : [128, 256, 1024];
  const samples = [];
  const memoryTrace = [];
  for (const [index, count] of rows.entries()) {
    const traceBatch = traceWorker && (index + 1 === 20 || index === rows.length - 1);
    const result = analyticComposition(np, count, traceBatch ? (phase) => {
      const sample = {
        phase, batch: index + 1, rows: count, ...process.memoryUsage(), ...snapshot(),
      };
      memoryTrace.push(sample);
      parentPort.postMessage({ type: 'memory-phase', sample });
    } : undefined);
    await turn(); await turn(); await turn();
    const sample = { phase: 'afterYield', batch: index + 1, rows: count, ...result,
      ...process.memoryUsage(), ...(traceWorker ? snapshot() : {}) };
    samples.push(sample);
    parentPort.postMessage({ type: 'memory-phase', sample });
    assert.ok(sample.rss < 1024 ** 3, 'soak exceeded 1 GiB RSS');
  }
  let gcControl;
  if (gcControlWorker) {
    await collect();
    gcControl = { phase: 'afterGcControl', batch: rows.length, rows: rows.at(-1),
      ...process.memoryUsage(), ...snapshot() };
    parentPort.postMessage({ type: 'memory-phase', sample: gcControl });
  }
  parentPort.postMessage({ type: 'result', report: {
    mode: gcControlWorker ? 'native-memory-soak-gc-control'
      : process.argv[3] === 'full' ? 'native-memory-soak' : 'native-memory-soak-control-only',
    runtime: { node: process.version, tier: np.tier, explicitGc: gcControlWorker,
      packageEntry: require.resolve(packageEntry), memoryDiagnostics: traceWorker },
    samples,
    ...(traceWorker ? { memoryTrace } : {}),
    ...(gcControl ? { gcControl } : {}),
  } });
} else if (mode === 'workers') {
  for (let round = 0; round < 3; round++) {
    await Promise.all(['natural', 'terminate'].map((exitMode) => new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { argv: ['worker', exitMode] });
      let answered = false;
      worker.once('message', (value) => {
        try { assert.equal(value, 11); answered = true; } catch (error) { reject(error); }
        if (exitMode === 'terminate') void worker.terminate();
      });
      worker.once('error', reject);
      worker.once('exit', (code) => {
        if (answered && (code === 0 || exitMode === 'terminate')) resolve();
        else reject(new Error(`memory worker exited ${code}, answered=${answered}`));
      });
    })));
  }
  console.log(JSON.stringify({ mode, workers: 6 }));
} else {
  throw new Error(`Unknown memory test mode: ${mode}`);
}
