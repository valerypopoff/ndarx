import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setImmediate as turn } from 'node:timers/promises';
import { test } from 'node:test';
import { BatchClient } from './client.mjs';
import { generateRequest, inspectRequest, matrixBytes } from './contract.mjs';

// Independent compensated reference. Work from the last observation so
// rounding and the initial shift differ from the worker's computation.
function average(rows, read) {
  let total = 0, correction = 0;
  for (let i = 0; i < rows; i++) {
    const next = read(i) - correction;
    const sum = total + next;
    correction = (sum - total) - next;
    total = sum;
  }
  return total / rows;
}

function oracle(request) {
  const { rows, features, outputs, values, weights, mode } = request;
  const origin = values.subarray((rows - 1) * features);
  const means = Array.from(origin, (base, c) => average(rows, r => values[r * features + c] - base));
  const centered = (r, c) => (values[r * features + c] - origin[c]) - means[c];
  const scales = means.map((_, c) => Math.sqrt(average(rows, r => centered(r, c) ** 2)));
  assert.ok(scales.every(s => Number.isFinite(s) && s > 0), 'oracle requires varying columns');
  const projected = new Float64Array(rows * outputs);
  for (let r = 0; r < rows; r++) for (let k = 0; k < outputs; k++) for (let c = 0; c < features; c++) {
    projected[r * outputs + k] += centered(r, c) / scales[c] * weights[c * outputs + k];
  }
  const dtype = request.dtype ?? 'float64';
  const common = { mode, dtype, backend: { tier: 'native', wasmFlavor: null }, explicitGc: false,
    transferBytes: (mode === 'full' ? rows : 4) * outputs * (dtype === 'float32' ? 4 : 8), shape: [rows, outputs], stages: { computeMs: 0, exportMs: 0, importMs: 0, transposeCopyMs: 0 } };
  if (mode === 'full') return { ...common, values: projected };
  const mean = new Float64Array(outputs), std = new Float64Array(outputs);
  const min = new Float64Array(outputs).fill(Infinity), max = new Float64Array(outputs).fill(-Infinity);
  for (let r = 0; r < rows; r++) for (let k = 0; k < outputs; k++) {
    const value = projected[r * outputs + k];
    min[k] = Math.min(min[k], value); max[k] = Math.max(max[k], value);
  }
  for (let k = 0; k < outputs; k++) {
    mean[k] = average(rows, r => projected[r * outputs + k]);
    std[k] = Math.sqrt(average(rows, r => (projected[r * outputs + k] - mean[k]) ** 2));
  }
  return { ...common, mean, std, min, max };
}

const budget = (value, dtype) => dtype === 'float32'
  ? 1e-6 + Math.abs(value) * 1e-5 : 1e-10 + Math.abs(value) * 1e-10;

function closeEnough(actual, expected, dtype = 'float64') {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < actual.length; i++) assert.ok(Math.abs(actual[i] - expected[i]) <= budget(expected[i], dtype), `value ${i}: ${actual[i]} != ${expected[i]}`);
}

class FakeWorker extends EventEmitter {
  constructor(generation, receive = (message, worker) => worker.reply(message)) {
    super(); this.generation = generation; this.receive = receive; this.messages = []; this.terminated = false;
    queueMicrotask(() => this.emit('online'));
  }
  postMessage(message, transfer) {
    const owned = structuredClone(message, { transfer });
    this.messages.push(owned);
    this.receive(owned, this);
  }
  reply(message, result = oracle(message.request)) {
    queueMicrotask(() => this.emit('message', { id: message.id, generation: message.generation, result }));
  }
  async terminate() { this.terminated = true; this.messages.length = 0; this.emit('exit', 1); return 1; }
}

async function idle(client) {
  await client.waitForTermination();
  assert.equal(client.status.state, 'idle');
}

// Separate workers bound the memory of each numerical check. The ordinary
// repeated-job memory gate remains the uninterrupted schedule in soak.mjs.
for (const dtype of ['float64', 'float32']) for (const mode of ['full', 'summary']) {
  test(`${dtype} million-row generated batch matches all four analytic patterns in ${mode} mode`, async (t) => {
    const client = new BatchClient(); t.after(() => client.close());
    const request = generateRequest(1_000_000, 8, 8, mode, dtype);
    const result = await client.submit(request);
    const { tier, wasmTierFlavor } = await import('ndarx');
    assert.deepEqual(result.backend, { tier, wasmFlavor: wasmTierFlavor });
    assert.ok(result.stages.importMs <= result.stages.computeMs);
    assert.ok(result.stages.transposeCopyMs <= result.stages.computeMs);
    if (dtype === 'float64') assert.equal(result.stages.transposeCopyMs, 0);
    assert.equal(result.dtype, dtype);
    const Type = dtype === 'float32' ? Float32Array : Float64Array;
    assert.equal(result.transferBytes, (mode === 'full' ? 1_000_000 : 4) * 8 * Type.BYTES_PER_ELEMENT);
    for (const key of mode === 'full' ? ['values'] : ['mean', 'std', 'min', 'max']) assert.ok(result[key] instanceof Type);
    if (tier === 'wasm') await assert.rejects(client.submit(generateRequest(2, 1, 1)), /Wasm preview limit/);
    const q = [-3, -1, 1, 3];
    const patterns = q.map((_, r) => Array.from({ length: 8 }, (_, k) => {
      let value = 0;
      for (let c = 0; c < 8; c++) value += q[(r + c) % 4] / Math.sqrt(5) * request.weights[c * 8 + k];
      return value;
    }));
    if (mode === 'full') {
      assert.equal(result.values.length, 8_000_000);
      for (let r = 0; r < request.rows; r++) for (let k = 0; k < 8; k++) {
        const v = result.values[r * 8 + k], expected = patterns[r % 4][k];
        if (!(Math.abs(v - expected) <= budget(expected, dtype))) {
          assert.fail(`projection [${r}, ${k}] = ${v}, expected ${expected}`);
        }
      }
    } else {
      for (let k = 0; k < 8; k++) {
        const values = patterns.map(row => row[k]);
        closeEnough([result.mean[k], result.std[k], result.min[k], result.max[k]],
          [0, Math.sqrt(average(4, r => values[r] ** 2)), Math.min(...values), Math.max(...values)], dtype);
      }
    }
  });
}

test('real persistent worker matches an independent loop for multiple widths and both modes', async (t) => {
  const client = new BatchClient(); t.after(() => client.close());
  for (const [rows, features, outputs] of [[8, 3, 2], [12, 5, 4], [4, 1, 1]]) for (const mode of ['full', 'summary']) {
    const request = generateRequest(rows, features, outputs, mode), expected = oracle(request);
    const before = new Float64Array(request.values);
    const result = await client.submit(request);
    for (const key of mode === 'full' ? ['values'] : ['mean', 'std', 'min', 'max']) closeEnough(result[key], expected[key]);
    assert.deepEqual(request.values, before);
    assert.ok(result.stages.endToEndMs >= result.stages.computeMs);
    assert.equal(client.status.generation, 1);
  }
});

test('Float32 validation uses the requested type, attached storage and exact byte budgets', () => {
  const x = generateRequest(4, 2, 1, 'full', 'float32');
  assert.equal(matrixBytes(1_048_576, 16, 'x', 'float32'), 64 * 1024 ** 2);
  assert.throws(() => matrixBytes(1_048_577, 16, 'x', 'float32'), /64 MiB/);
  assert.throws(() => generateRequest(1_048_576, 16, 1, 'full', 'float32'), /aggregate/);
  assert.throws(() => generateRequest(1_000_000, 2, 17, 'summary', 'float32'), /projected/);
  assert.equal(inspectRequest(x).payloadBytes, 40);
  for (const patch of [{ dtype: 'f32' }, { dtype: undefined }, { weights: new Float64Array(2) },
    { values: new Float32Array(new SharedArrayBuffer(32)) }, { values: new Float32Array(8).fill(1e40) }]) {
    assert.throws(() => inspectRequest({ ...x, ...patch }));
  }
  structuredClone(x.weights, { transfer: [x.weights.buffer] });
  assert.throws(() => inspectRequest(x), /attached/);
});

test('mixed precision FIFO reserves correct bytes and snapshots dtype, samples and weights once', async (t) => {
  const client = new BatchClient(); t.after(() => client.close());
  for (const dtype of ['float32', 'float64']) {
    const first = client.submit(generateRequest(4, 1, 1, 'full', dtype === 'float32' ? 'float64' : 'float32'));
    const request = generateRequest(8, 2, 1, 'full', dtype);
    const expected = oracle(request);
    let reads = 0;
    const second = client.submit({ ...request, get dtype() { reads++; return dtype; } });
    assert.equal(client.status.pendingBytes, dtype === 'float32' ? 72 : 144);
    request.values.fill(0); request.weights.fill(0);
    assert.equal(reads, 1);
    await first;
    const result = await second;
    assert.equal(result.dtype, dtype); closeEnough(result.values, expected.values, dtype);
    assert.equal(client.status.pendingBytes, 0);
    assert.equal(client.status.generation, 1);
  }
});

test('Float32 worker rejects quantized constants and overflow, then recovers through exact cancellation', async (t) => {
  const client = new BatchClient(); t.after(() => client.close());
  const x = generateRequest(100_000, 8, 2, 'summary', 'float32');
  for (let r = 0; r < x.rows; r++) x.values[r * 8] = 1e8 + r % 2;
  await assert.rejects(client.submit(x), /nonzero/);
  const invalid = generateRequest(4, 1, 1, 'full', 'float32');
  invalid.weights.fill(3.4e38);
  await assert.rejects(client.submit(invalid), /finite/);
  for (let i = 0; i < x.values.length; i++) x.values[i] = 1e6 + (Math.floor(i / 8) % 7) * 0.125;
  for (let c = 0; c < 8; c++) x.weights[c * 2] = c % 2 ? -1 : 1;
  for (const mode of ['full', 'summary']) {
    const request = { ...x, mode };
    const expected = oracle(request);
    const result = await client.submit(request);
    for (const key of mode === 'full' ? ['values'] : ['mean', 'std', 'min', 'max']) {
      assert.ok(result[key] instanceof Float32Array);
      closeEnough(result[key], expected[key], 'float32');
    }
    assert.equal(client.status.generation, 1);
    assert.equal(x.values[0], 1e6);
  }
});

test('worker verifies its own tier and enforces fallback limits without an expected tier', async (t) => {
  const { tier } = await import('ndarx');
  const wrong = new BatchClient({ expectedTier: tier === 'wasm' ? 'native' : 'wasm' });
  t.after(() => wrong.close());
  await assert.rejects(wrong.submit(generateRequest(4, 1, 1)), /wrong backend/);
  if (tier !== 'wasm') return;
  const client = new BatchClient(); t.after(() => client.close());
  await assert.rejects(client.submit(generateRequest(4, 17, 1)), /Install the matching native/);
  await assert.rejects(client.submit(generateRequest(4, 1, 17)), /Install the matching native/);
  // Isolate the row, sample and projected-element guards. Each request fits
  // the ordinary byte limits and must fail before any numerical work.
  for (const [rows, features, outputs] of [[1_000_001, 1, 1], [500_001, 16, 1], [500_001, 1, 16]]) {
    const request = { rows, features, outputs, dtype: 'float32', mode: 'summary',
      values: new Float32Array(rows * features), weights: new Float32Array(features * outputs) };
    await assert.rejects(client.submit(request), /Wasm preview limit/);
  }
  // An admitted numerical failure consumes a slot, rejected shapes do not.
  const constant = generateRequest(4, 1, 1);
  constant.values.fill(0);
  await assert.rejects(client.submit(constant), /nonzero/);
  for (let i = 0; i < 99; i++) {
    const result = await client.submit(generateRequest(4, 16, 16, 'summary', i % 2 ? 'float32' : 'float64'));
    assert.equal(result.backend.tier, 'wasm');
  }
  await assert.rejects(client.submit(generateRequest(4, 1, 1)), /Wasm preview limit/);
});

test('checked bounds and input validation precede cloning', () => {
  assert.throws(() => matrixBytes(Number.MAX_SAFE_INTEGER, 2, 'input'), /64 MiB/);
  assert.throws(() => generateRequest(1_000_000, 8, 9), /64 MiB/);
  for (const patch of [{ rows: 1 }, { features: 0 }, { mode: 'other' }, { values: new Float64Array(1) }, { weights: new Float64Array([NaN]) }]) {
    assert.throws(() => inspectRequest({ ...generateRequest(4, 1, 1), ...patch }));
  }
  const detached = generateRequest(4, 1, 1); structuredClone(detached.values, { transfer: [detached.values.buffer] });
  assert.throws(() => inspectRequest(detached), /attached/);
  const shared = generateRequest(4, 1, 1); shared.values = new Float64Array(new SharedArrayBuffer(32));
  assert.throws(() => inspectRequest(shared), /ordinary/);
});

test('payload bounds follow actual typed storage even with shadowed metadata', () => {
  for (const dtype of ['float32', 'float64']) {
    const request = generateRequest(4, 1, 1, 'full', dtype);
    const Type = request.values.constructor;
    const bytes = request.values.byteLength;
    const oversized = new Type(5);
    Object.defineProperty(oversized, 'byteLength', { value: bytes });
    const shared = new Type(new SharedArrayBuffer(bytes));
    Object.defineProperty(shared, 'buffer', { value: new ArrayBuffer(bytes) });
    const invalid = new Type([1, 2, 3, NaN]);
    Object.defineProperty(invalid, 'length', { value: 3 });
    for (const values of [oversized, shared, invalid]) {
      assert.throws(() => inspectRequest({ ...request, values }), /attached|finite/);
    }
    const subview = new Type(6).subarray(1, 5);
    Object.defineProperty(subview, 'buffer', { get() { throw new Error('shadow'); } });
    assert.equal(inspectRequest({ ...request, values: subview }).payloadBytes, bytes + Type.BYTES_PER_ELEMENT);
  }
});

test('FIFO, one pending reservation, and accepted-submission snapshot ownership', async (t) => {
  let worker;
  const client = new BatchClient({ workerFactory: g => (worker = new FakeWorker(g, () => {})) }); t.after(() => client.close());
  const first = generateRequest(4, 2, 1), second = generateRequest(8, 2, 1);
  const expected = oracle(second);
  const a = client.submit(first), b = client.submit(second);
  const overflow = { get values() { throw new Error('must not inspect overflow'); } };
  await assert.rejects(client.submit(overflow), /queue is full/);
  second.values.fill(999); second.weights.fill(999);
  assert.equal(worker.messages.length, 1);
  assert.equal(client.status.pendingBytes, 144);
  worker.reply(worker.messages[0]); await a;
  assert.equal(worker.messages.length, 2);
  worker.reply(worker.messages[1]); closeEnough((await b).values, expected.values);
  assert.deepEqual(client.status.active, 0); assert.equal(client.status.pendingBytes, 0);
  assert.equal(first.values.byteLength, 64);
});

for (const real of [false, true]) {
  test(`nested submit cannot overwrite the pending job (${real ? 'real' : 'controlled'} worker)`,
    { timeout: 5000 }, async (t) => {
      let worker;
      const client = new BatchClient(real ? {} : {
        workerFactory: g => (worker = new FakeWorker(g, () => {})),
      });
      t.after(() => client.close());
      const request = generateRequest(4, 2, 1, 'summary');
      const first = client.submit(request);
      let nested, reads = 0;
      const outer = client.submit({ ...request, get values() {
        reads++;
        nested = client.submit(request, { timeoutMs: 90 });
        return request.values;
      } });
      const outcomes = Promise.allSettled([first, outer, nested]);
      assert.equal(reads, 1);
      assert.equal(client.status.pending, 1);
      if (!real) {
        worker.reply(worker.messages[0]); await turn();
        worker.reply(worker.messages[1]);
      }
      await Promise.all([first, outer]);
      await client.close();
      const results = await outcomes;
      assert.deepEqual(results.map(r => r.status), ['fulfilled', 'fulfilled', 'rejected']);
      assert.match(results[2].reason.message, /admission/);
      assert.equal(client.status.pendingBytes, 0);
    });
}

test('inspection throw, abort and close release admission without dispatch', async (t) => {
  const client = new BatchClient({ workerFactory: g => new FakeWorker(g) });
  t.after(() => client.close());
  const request = generateRequest(4, 2, 1);
  const controller = new AbortController();
  await assert.rejects(client.submit({ ...request, get values() { throw new Error('read failed'); } }), /read failed/);
  await assert.rejects(client.submit({ ...request, get values() {
    controller.abort(); return request.values;
  } }, { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(client.status.generation, 0);
  await client.submit(request);
  await assert.rejects(client.submit({ ...request, get values() {
    void client.close(); return request.values;
  } }), /closed/);
  assert.equal(client.status.active + client.status.pending + client.status.pendingBytes, 0);
  assert.equal(client.status.generation, 1);
});

test('queued abort and queued timeout remove only that request', async (t) => {
  let worker;
  const client = new BatchClient({ workerFactory: g => (worker = new FakeWorker(g, () => {})) }); t.after(() => client.close());
  const active = client.submit(generateRequest(4, 2, 1));
  const controller = new AbortController();
  const queued = client.submit(generateRequest(4, 2, 1), { signal: controller.signal });
  const rejected = assert.rejects(queued, { name: 'AbortError' }); controller.abort(); await rejected;
  await assert.rejects(client.submit(generateRequest(4, 2, 1), { timeoutMs: 10 }), { name: 'TimeoutError' });
  assert.equal(worker.terminated, false); assert.equal(client.status.pending, 0);
  worker.reply(worker.messages[0]); await active;
});

test('late replies cannot win a deadline or dispatch expired queued work before the timer runs', async t => {
  let now = 0, worker;
  t.mock.method(performance, 'now', () => now);
  const client = new BatchClient({ workerFactory: g => (worker = new FakeWorker(g, () => {})) });
  t.after(() => client.close());
  const request = generateRequest(4, 1, 1);
  const active = client.submit(request);
  const pending = assert.rejects(client.submit(request, { timeoutMs: 1000 }), { name: 'TimeoutError' });
  now = 1000;
  worker.reply(worker.messages[0]);
  await Promise.all([active, pending]);
  assert.equal(worker.messages.length, 1);
  assert.equal(client.status.pendingBytes, 0);
  const late = assert.rejects(client.submit(request, { timeoutMs: 1000 }), { name: 'TimeoutError' });
  now = 2001;
  worker.reply(worker.messages[1]);
  await late;
  await idle(client);
  assert.equal(worker.terminated, true);
});

test('closing inside the worker factory waits for that worker and stays closed', async () => {
  const worker = new FakeWorker(1);
  let closing;
  const client = new BatchClient({ workerFactory() { closing = client.close(); return worker; } });
  await assert.rejects(client.submit(generateRequest(4, 1, 1)), /closed/);
  await closing;
  assert.equal(worker.terminated, true);
  assert.equal(client.status.state, 'closed');
  assert.equal(client.close(), closing);
  await assert.rejects(client.submit(generateRequest(4, 1, 1)), /closed/);
});

for (const reason of ['abort', 'timeout']) test(`active ${reason} fails the generation and never replays pending work`, async (t) => {
  let worker;
  const client = new BatchClient({ workerFactory: g => (worker = new FakeWorker(g, () => {})) }); t.after(() => client.close());
  const controller = new AbortController();
  controller.signal.addEventListener('abort', event => event.stopImmediatePropagation());
  const active = client.submit(generateRequest(4, 2, 1), { signal: controller.signal, timeoutMs: reason === 'timeout' ? 10 : 1000 });
  const pending = client.submit(generateRequest(4, 2, 1));
  const expected = { name: reason === 'abort' ? 'AbortError' : 'TimeoutError' };
  const rejected = Promise.all([assert.rejects(active, expected), assert.rejects(pending, expected)]);
  if (reason === 'abort') controller.abort();
  await rejected; await idle(client);
  assert.equal(worker.terminated, true); assert.equal(client.status.pendingBytes, 0);
});

test('pre-abort, timeout bounds, repeated close and request after close', async () => {
  const client = new BatchClient({ workerFactory: () => { throw new Error('must not start'); } });
  await assert.rejects(client.submit(generateRequest(4, 1, 1), { signal: AbortSignal.abort() }), { name: 'AbortError' });
  for (const timeoutMs of [0, 300001, Infinity, 1.5]) await assert.rejects(client.submit(generateRequest(4, 1, 1), { timeoutMs }), /timeoutMs/);
  assert.equal(client.status.generation, 0);
  const closing = client.close(); assert.equal(client.close(), closing); await closing;
  await assert.rejects(client.submit(generateRequest(4, 1, 1)), /closed/);
});

for (const fault of ['startup', 'falsy-error', 'extra-vector', 'post', 'exit', 'error', 'id', 'generation', 'shape', 'mode', 'nan', 'missing-summary', 'wrong-type', 'dtype', 'bytes', 'backend', 'stages', 'duplicate']) {
  test(`fault cleanup/recovery: ${fault}`, async (t) => {
    let oldWorker;
    const client = new BatchClient({ workerFactory: g => {
      if (g > 1) return new FakeWorker(g);
      if (fault === 'falsy-error') throw null;
      if (fault === 'startup') throw new Error('startup');
      const worker = oldWorker = new FakeWorker(g, (message, self) => {
        if (fault === 'post') throw new Error('postMessage');
        queueMicrotask(() => {
          if (fault === 'exit') { self.emit('exit', 0); return; }
          if (fault === 'error') { self.emit('error', new Error('worker failed')); return; }
          const response = { id: message.id, generation: g, result: oracle(message.request) };
          if (fault === 'id') response.id++;
          if (fault === 'generation') response.generation++;
          if (fault === 'shape') response.result.shape = [999, 1];
          if (fault === 'mode') response.result.mode = 'bad';
          if (fault === 'wrong-type') response.result.values = new Float32Array(4);
          if (fault === 'dtype') response.result.dtype = 'float32';
          if (fault === 'extra-vector') response.result.mean = new Float64Array(1);
          if (fault === 'bytes') response.result.transferBytes--;
          if (fault === 'stages') response.result.stages.importMs = NaN;
          if (fault === 'backend') response.result.backend.wasmFlavor = 'bogus';
          if (fault === 'nan') response.result.values[0] = NaN;
          if (fault === 'missing-summary') delete response.result.std;
          self.emit('message', response);
          if (fault === 'duplicate') self.emit('message', response);
        });
      });
      return worker;
    } }); t.after(() => client.close());
    const request = generateRequest(4, 2, 1, fault === 'missing-summary' ? 'summary' : 'full');
    if (fault === 'duplicate') await client.submit(request); else await assert.rejects(client.submit(request));
    await idle(client);
    if (oldWorker) assert.equal(oldWorker.terminated, true);
    const result = await client.submit(generateRequest(4, 2, 1));
    assert.equal(result.values.length, 4); assert.equal(client.status.generation, 2);
    oldWorker?.emit('message', { id: 1, generation: 1 }); // demonstrably obsolete generation
    assert.equal(client.status.state, 'running');
  });
}

test('real worker rejects represented constants and recovers for both output modes', async (t) => {
  const client = new BatchClient(); t.after(() => client.close());
  const request = generateRequest(100_000, 8, 2, 'summary');
  request.values.fill(1e16);
  const failed = assert.rejects(client.submit(request), /nonzero finite population scale/);
  const queued = generateRequest(8, 2, 2);
  const [, recovered] = await Promise.all([failed, client.submit(queued)]);
  closeEnough(recovered.values, oracle(queued).values);
  for (let i = 0; i < request.values.length; i++) {
    if (i % 8 !== 0) request.values[i] = 1e12 + Math.floor(i / 8) % 7;
  }
  request.mode = 'full';
  await assert.rejects(client.submit(request), /nonzero finite population scale/);
  for (let r = 0; r < request.rows; r++) request.values[r * 8] = 1e16 + (r % 2) * 2;
  for (const mode of ['full', 'summary']) {
    const expected = oracle({ ...request, mode });
    const actual = await client.submit({ ...request, mode });
    for (const key of mode === 'full' ? ['values'] : ['mean', 'std', 'min', 'max']) closeEnough(actual[key], expected[key]);
    assert.equal(client.status.generation, 1);
    assert.equal(request.values[0], 1e16);
  }
});

test('constant-column application failure keeps a healthy worker reusable', async (t) => {
  const client = new BatchClient(); t.after(() => client.close());
  await assert.rejects(client.submit({ ...generateRequest(4, 1, 1), values: new Float64Array(4) }), /nonzero/);
  await client.submit(generateRequest(4, 1, 1)); assert.equal(client.status.generation, 1);
});

test('result/abort race settles once and removes abort listener before later abort', async (t) => {
  const client = new BatchClient({ workerFactory: g => new FakeWorker(g) }); t.after(() => client.close());
  const controller = new AbortController();
  const result = await client.submit(generateRequest(4, 1, 1), { signal: controller.signal });
  controller.abort(); await turn();
  assert.equal(result.values.length, 4); assert.equal(client.status.state, 'running');
});

test('real numerical-job cancellation reports completed termination before replacement', async (t) => {
  const client = new BatchClient(); t.after(() => client.close());
  const controller = new AbortController();
  const pending = client.submit(generateRequest(100_000, 8, 8), { signal: controller.signal });
  const rejection = assert.rejects(pending, { name: 'AbortError' });
  // Wait until the worker is online, then yield to let its synchronous job start.
  for (let i = 0; i < 1000 && client.status.state === 'starting'; i++) await turn();
  await turn(); controller.abort(); await rejection;
  if (client.status.state === 'terminating') await assert.rejects(client.submit(generateRequest(4, 1, 1)), /terminating/);
  await idle(client); assert.ok(client.status.terminationMs >= 0);
  await client.submit(generateRequest(4, 1, 1)); assert.equal(client.status.generation, 2);
});

test('unconfirmed termination closes permanently instead of starting a second worker', async () => {
  const worker = new FakeWorker(1, () => {});
  worker.terminate = () => Promise.reject(new Error('termination failed'));
  const client = new BatchClient({ workerFactory: () => worker });
  const controller = new AbortController();
  const rejected = assert.rejects(client.submit(generateRequest(4, 1, 1), { signal: controller.signal }));
  controller.abort(); await rejected; await client.waitForTermination();
  assert.equal(client.status.state, 'closed'); assert.equal(client.status.terminationError, 'termination failed');
  await assert.rejects(client.submit(generateRequest(4, 1, 1)), /closed/);
});
