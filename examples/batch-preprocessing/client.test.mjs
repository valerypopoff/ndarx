import assert from 'node:assert/strict';
import { channel } from 'node:diagnostics_channel';
import { EventEmitter } from 'node:events';
import { setImmediate as turn } from 'node:timers/promises';
import { test } from 'node:test';
import { conditionColumns } from '../condition-columns.mjs';
import { BatchClient } from './client.mjs';
import { generateRequest, inspectRequest, matrixBytes } from './contract.mjs';

// Independent compensated reference centered on the last observation.
// Use closed forms below when even binary64 squares are out of range.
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

test('summary activation excludes the full score export, staged blocks still budget for it', async () => {
  const { projectionBlockRows } = await import('./compute.mjs');
  for (const dtype of ['float64', 'float32']) {
    const bytes = dtype === 'float64' ? 8 : 4;
    for (const [features, outputs] of [[8, 8], [8, 2], [6, 4]]) {
      const shape = { dtype, features, outputs };
      const size = 4 * 1024 ** 2;
      const whole = Math.floor(size / (bytes * (2 * features + outputs)));
      const block = Math.floor(size / (bytes * (2 * features + 2 * outputs)));
      const select = (rows, mode = 'summary', tier = 'native') =>
        projectionBlockRows({ ...shape, rows, mode }, tier);
      assert.equal(select(block + 1), block + 1);
      assert.equal(select(whole), whole);
      assert.equal(select(whole + 1), block);
      const streamed = dtype === 'float64' && process.platform === 'linux' && outputs <= 2;
      assert.equal(select(1_000_000), streamed ? 32_768 : block);
      assert.equal(select(block, 'full'), block);
      assert.equal(select(block + 1, 'full'), block);
      for (const mode of ['full', 'summary']) assert.equal(select(whole + 1, mode, 'wasm'), whole + 1);
    }
    const wide = { rows: 100_000, features: 3, outputs: 5, dtype, mode: 'summary' };
    assert.equal(projectionBlockRows(wide, 'native'), wide.rows);
  }
});

test('streamed row imports stay within 2 MiB and retain the whole score line', async () => {
  const { projectionBlockRows } = await import('./compute.mjs');
  const shape = { mode: 'summary', rows: 524_288, features: 8, dtype: 'float64' };
  const select = (outputs, change) => projectionBlockRows({ ...shape, outputs, ...change }, 'native');
  assert.equal(select(4), process.platform === 'linux' ? 32_768 : 21_845);
  assert.equal(select(4, { rows: 524_289 }), 21_845);
  assert.equal(select(4, { mode: 'full' }), 21_845);
  assert.equal(select(3, { rows: 699_050, features: 7 }), process.platform === 'linux' ? 37_449 : 26_214);
});

test('Float32 column groups keep every reduction line intact and bound assembly storage', async () => {
  const { statisticsBlockColumns } = await import('./compute.mjs');
  const shape = { rows: 1_000_000, features: 8, outputs: 2, dtype: 'float32', mode: 'summary' };
  const select = (overrides, tier = 'native') => statisticsBlockColumns({ ...shape, ...overrides }, tier);
  assert.equal(select({ rows: 131_072 }), 8);
  assert.equal(select({ rows: 131_073 }), 7);
  assert.equal(select({}), 1);
  assert.equal(select({ rows: 1_048_576 }), 1);
  assert.equal(select({ rows: 1_048_577 }), 8);
  assert.equal(select({ rows: 4, features: 524_289 }), 524_289);
  assert.equal(select({}, 'wasm'), 8);
  for (const overrides of [{ mode: 'full' }, { outputs: 8 }, { outputs: 9 }]) {
    assert.equal(select(overrides), 8);
  }
});

test('tiled conditioning preserves every bit across row boundaries and tails', async () => {
  const { conditionColumnTiles, conditionAndPackPair } = await import('./compute.mjs');
  const constant = j => new RangeError(`constant column ${j}`);
  for (const Type of [Float64Array, Float32Array]) for (const width of [1, 2, 3, 4, 5, 6, 7, 8, 13, 31, 4097]) {
    const [tiny, epsilon, peak] = Type === Float32Array
      ? [2 ** -149, 2 ** -23, 2 ** 127] : [Number.MIN_VALUE, Number.EPSILON, Number.MAX_VALUE];
    const tileRows = Math.floor(4096 / width);
    for (const rows of tileRows ? [tileRows - 1, tileRows, tileRows + 1, 3 * tileRows + 5] : [5]) {
      const storage = new Type(rows * width + 2).fill(42);
      const values = storage.subarray(1, -1);
      for (let r = 0; r < rows; r++) {
        const pattern = [
          Math.sin(r), (r % 5 - 2) * tiny, 1 + (r % 3) * epsilon,
          r % 2 ? -peak : peak, r === rows - 1 ? 1 : -0,
        ];
        for (let j = 0; j < width; j++) values[r * width + j] = pattern[j % pattern.length];
      }
      const expected = storage.slice();
      const paired = storage.slice();
      const fused = Type === Float64Array && width === 8 ? storage.slice() : undefined;
      conditionColumns(expected.subarray(1, -1), width, constant);
      conditionColumnTiles(values, width, constant);
      conditionColumnTiles(paired.subarray(1, -1), width, constant, true);
      assert.deepEqual(new Uint8Array(storage.buffer), new Uint8Array(expected.buffer), `${rows} × ${width}`);
      assert.deepEqual(new Uint8Array(paired.buffer), new Uint8Array(expected.buffer), `paired ${rows} × ${width}`);
      if (fused) {
        const packed = new Float64Array(2 * rows + 2).fill(42);
        const reference = packed.slice();
        for (let r = 0; r < rows; r++) {
          reference.set(expected.subarray(1 + r * width, 3 + r * width), 1 + r * 2);
        }
        const snapshot = fused.subarray(1, -1);
        const deferred = conditionColumnTiles(snapshot, width, constant, true, true);
        conditionAndPackPair(snapshot, deferred, packed.subarray(1, -1));
        assert.deepEqual(new Uint8Array(fused.buffer), new Uint8Array(expected.buffer));
        assert.deepEqual(new Uint8Array(packed.buffer), new Uint8Array(reference.buffer));
      }
    }
  }

  // The last addition in tile one rounds away. Tile two must use its correction.
  const crossing = new Float64Array(513 * 8);
  crossing.fill(1, 0, 8);
  crossing.fill(2 ** -53, 511 * 8, 512 * 8);
  crossing.fill(-1, 512 * 8);
  for (const paired of [false, true]) {
    const sample = crossing.slice();
    conditionColumnTiles(sample, 8, constant, paired);
    for (const value of sample.subarray(8, 16)) assert.equal(value, -(2 ** -53) / 513);
  }
  const invalid = new Float64Array(513 * 8);
  invalid.fill(1, 512 * 8, 512 * 8 + 3);
  assert.throws(() => conditionColumnTiles(invalid, 8, constant), /constant column 3/);

  // Early variation must not suppress a larger peak in the last tile.
  // The other column varies only at the final row.
  const late = new Float64Array(2049 * 2);
  late[2] = 1;
  late[4096] = -Number.MAX_VALUE;
  late[4097] = Number.MIN_VALUE;
  const reference = late.slice();
  conditionColumns(reference, 2, constant);
  conditionColumnTiles(late, 2, constant, true);
  assert.deepEqual(new Uint8Array(late.buffer), new Uint8Array(reference.buffer));
});

test('only Linux native row reuse yields before the first statistics group', async () => {
  const { tier } = await import('ndarx');
  const { compute } = await import('./compute.mjs');
  const phases = channel('ndarx.batch.projection');
  async function firstGroup(outputs) {
    let handle, turns = 0, observed;
    function tick() {
      turns++;
      handle = setImmediate(tick);
    }
    function observe(phase) {
      if (phase === 'received') handle = setImmediate(tick);
      if ((phase === 'columnGroup' || phase === 'imported') && observed === undefined) {
        observed = { phase, turns };
        clearImmediate(handle);
      }
    }
    phases.subscribe(observe);
    try {
      await compute(generateRequest(tier === 'native' ? 524_288 : 32_769, 8, outputs, 'summary', 'float64'));
      return observed;
    } finally {
      phases.unsubscribe(observe);
      clearImmediate(handle);
    }
  }
  const phase = tier === 'native' ? 'columnGroup' : 'imported';
  const reuse = tier === 'native' && process.platform === 'linux';
  assert.deepEqual(await firstGroup(4), { phase, turns: reuse ? 2 : 0 });
  assert.deepEqual(await firstGroup(5), { phase, turns: 0 });
});

test('score groups fit complete columns and preserve whole-import fallbacks', async () => {
  const { scoreBlockColumns } = await import('./compute.mjs');
  const shape = { rows: 1_000_000, features: 8, outputs: 8, dtype: 'float64', mode: 'summary' };
  const select = (overrides, tier = 'native') => scoreBlockColumns({ ...shape, ...overrides }, tier);
  assert.equal(select({}), 2);
  assert.equal(select({ outputs: 2 }), 2);
  assert.equal(select({ outputs: 3 }), 2);
  assert.equal(select({ rows: 524_287 }), 8);
  assert.equal(select({ rows: 524_288 }), 4);
  assert.equal(select({ rows: 2_097_153, features: 3, outputs: 3 }), 3);
  assert.equal(select({ dtype: 'float32' }), 4);
  assert.equal(select({ dtype: 'float32', rows: 524_288 }), 8);
  assert.equal(select({ dtype: 'float32', rows: 524_289 }), 7);
  for (const dtype of ['float64', 'float32']) {
    assert.equal(select({ dtype, mode: 'full' }), 8);
    assert.equal(select({ dtype, outputs: 9 }), dtype === 'float64' ? 2 : 4);
    assert.equal(select({ dtype }, 'wasm'), 8);
  }
});

test('wide native projections require two complete columns and bounded weight and output storage', async () => {
  const { scoreBlockColumns } = await import('./compute.mjs');
  for (const dtype of ['float64', 'float32']) {
    const elements = 16 * 1024 ** 2 / (dtype === 'float64' ? 8 : 4);
    const rows = 28 * 1024 ** 2 / (16 * (dtype === 'float64' ? 8 : 4));
    const shape = { dtype, features: 8, outputs: 16, mode: 'summary', rows };
    const select = (overrides, tier = 'native') => scoreBlockColumns({ ...shape, ...overrides }, tier);
    assert.equal(select({ rows: elements / 16 }), 16);
    assert.equal(select({ rows: rows - 1 }), 16);
    assert.equal(select({}), 9);
    assert.equal(select({ rows: elements / 2, features: 2, outputs: 4 }), 2);
    assert.equal(select({ rows: elements / 2 + 1, features: 2, outputs: 4 }), 4);
    assert.equal(select({ mode: 'full' }), 16);
    assert.equal(select({}, 'wasm'), 16);
    assert.equal(select({ rows: 1024, features: 1025, outputs: 5000 }), 5000);
    assert.equal(select({ rows: 32, outputs: elements / 16 + 1 }), elements / 16 + 1);
  }
});

for (const [dtype, nativeRows, features, nativeOutputs, width] of [
  // Seven columns fit. The final column must not use a vector kernel.
  ['float64', 262_145, 5, 15, 7],
  ['float32', 524_289, 5, 15, 7],
  // Four complete groups exercise Linux Float64 snapshot reuse.
  ['float64', 250_000, 8, 32, 8],
]) {
  test(`${dtype} wide summary with ${features} features matches whole projection after overflow in the last column`, async (t) => {
    const np = await import('ndarx');
    const native = np.tier === 'native';
    const rows = native ? nativeRows : 16_385;
    const outputs = native ? nativeOutputs : Math.min(nativeOutputs, 16);
    const single = dtype === 'float32';
    const Type = single ? Float32Array : Float64Array;
    const from = single ? np.fromFloat32Array : np.fromFloat64Array;
    const client = new BatchClient();
    t.after(() => client.close());
    if (outputs < nativeOutputs) {
      await assert.rejects(client.submit(generateRequest(4, features, nativeOutputs, 'summary', dtype)), /Wasm preview limit/);
    }
    const bad = generateRequest(rows, features, outputs, 'summary', dtype);
    bad.values.fill(0);
    bad.values.fill(1, bad.values.length - features);
    bad.weights.fill(0);
    bad.weights[outputs - 1] = single ? 1e38 : 1e308;
    const request = generateRequest(rows, features, outputs, 'summary', dtype);
    for (let i = 0; i < request.weights.length; i++) request.weights[i] = Math.sin(i + 0.1);
    const values = request.values.slice(), weights = request.weights.slice();
    const failure = assert.rejects(client.submit(bad), /projection must have finite/);
    const queued = client.submit(request);
    request.values.fill(0);
    request.weights.fill(0);
    const [, result] = await Promise.all([failure, queued]);
    assert.equal(client.status.generation, 1);
    assert.equal(result.stages.projectionColumns, native ? width : outputs);
    assert.equal(result.stages.maxScoreImportBytes, 0);
    assert.equal(result.transferBytes, 4 * outputs * Type.BYTES_PER_ELEMENT);
    assert.ok(request.values.every(x => x === 0) && request.weights.every(x => x === 0));

    conditionColumns(values, features, () => new Error('unexpected constant'));
    const x = from(values, [rows, features]);
    const lines = a => single ? a.T.copy() : a;
    const opts = { axis: single ? 1 : 0 };
    const input = lines(x);
    const z = np.divide(np.subtract(x, np.mean(input, opts)), np.std(input, opts));
    const scores = lines(np.matmul(z, from(weights, [features, outputs])));
    for (const key of ['mean', 'std', 'min', 'max']) {
      assert.deepEqual(result[key], np.toTypedArray(np[key](scores, opts)));
    }
  });
}

test('Float64 wide summaries yield according to snapshot reuse and score grouping', async () => {
  const { tier } = await import('ndarx');
  const { compute } = await import('./compute.mjs');
  const phases = channel('ndarx.batch.projection');
  // Observe event-loop opportunities in the same isolate as compute.
  // Whether GC actually runs, and how much RSS falls, varies by runtime.
  async function gaps(outputs) {
    const counts = [];
    let handle, turns = 0;
    function tick() {
      turns++;
      handle = setImmediate(tick);
    }
    function observe(phase) {
      if (phase === 'statistics') handle = setImmediate(tick);
      if (phase === 'scoreGroup') {
        counts.push(turns);
        turns = 0;
      }
    }
    phases.subscribe(observe);
    try {
      const result = await compute(generateRequest(tier === 'native' ? 250_000 : 16_385, 8, outputs, 'summary', 'float64'));
      assert.equal(result.stages.projectionColumns, tier === 'native' ? 8 : outputs);
      return { counts, afterLastGroup: turns };
    } finally {
      phases.unsubscribe(observe);
      clearImmediate(handle);
    }
  }
  // Two turns before each product and one afterward. The first group
  // also yields twice before normalizing the snapshot.
  if (tier === 'wasm') {
    assert.deepEqual(await gaps(16), { counts: [], afterLastGroup: 0 });
    assert.deepEqual(await gaps(12), { counts: [], afterLastGroup: 0 });
  } else {
    assert.deepEqual(await gaps(32), process.platform === 'linux'
      ? { counts: [5, 3, 3, 3], afterLastGroup: 2 }
      : { counts: [0, 1, 1, 1], afterLastGroup: 0 });
    assert.deepEqual(await gaps(24), { counts: [0, 1, 1], afterLastGroup: 0 });
  }
});

test('Float64 score extrema retain the last signed zero across tiles and blocks', async () => {
  const { checkScoreExtrema } = await import('./compute.mjs');
  const low = new Float64Array(3).fill(Infinity);
  const high = new Float64Array(3).fill(-Infinity);
  const block = new Float64Array(3 * 1366);
  block.set([0, -0, -Number.MAX_VALUE]);
  block.set([-0, 0, Number.MIN_VALUE], block.length - 3);
  checkScoreExtrema(block, low, high);
  assert.deepEqual(low, new Float64Array([-0, 0, -Number.MAX_VALUE]));
  assert.deepEqual(high, new Float64Array([-0, 0, Number.MIN_VALUE]));
  checkScoreExtrema(new Float64Array([0, -0, -1]), low, high);
  assert.deepEqual(low, new Float64Array([0, -0, -Number.MAX_VALUE]));
  assert.deepEqual(high, new Float64Array([0, -0, Number.MIN_VALUE]));
  for (const x of [Infinity, -Infinity, NaN]) {
    block[block.length - 1] = x;
    assert.throws(() => checkScoreExtrema(block, low, high), /projection must have finite/);
  }
});

test('Float64 imports split only large native matrices with room for complete columns', async () => {
  const { statisticsBlockColumns } = await import('./compute.mjs');
  const shape = { rows: 1_000_000, features: 8, outputs: 2, dtype: 'float64', mode: 'summary' };
  const select = (overrides, tier = 'native') => statisticsBlockColumns({ ...shape, ...overrides }, tier);
  assert.equal(select({ rows: 524_287 }), 8);
  assert.equal(select({ rows: 524_288 }), 4);
  assert.equal(select({ rows: 524_289 }), 3);
  assert.equal(select({}), 2);
  assert.equal(select({ outputs: 8 }), 2);
  assert.equal(select({ rows: 2_097_152, features: 3 }), 1);
  assert.equal(select({ rows: 2_097_153, features: 3 }), 3);
  assert.equal(select({ rows: 16, features: 262_145 }), 262_145);
  assert.equal(select({ rows: 524_288, outputs: 9 }), 8);
  assert.equal(select({ rows: 524_288, outputs: 9, mode: 'full' }), 4);
  assert.equal(select({}, 'wasm'), 8);
});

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
    const { conditionMs, columnPackMs, computeMs } = result.stages;
    const { featureReductionMs, normalizeMs, matmulMs, scoreReductionMs } = result.stages;
    const { featureMeanMs, featureStdMs, scoreMeanMs, scoreStdMs, scoreMinMs, scoreMaxMs } = result.stages;
    assert.equal(featureReductionMs, featureMeanMs + featureStdMs);
    assert.equal(scoreReductionMs, scoreMeanMs + scoreStdMs + scoreMinMs + scoreMaxMs);
    for (const ms of [featureMeanMs, featureStdMs]) assert.ok(ms > 0);
    for (const ms of [scoreMeanMs, scoreStdMs]) assert.equal(ms > 0, mode === 'summary');
    // Streamed Float64 summaries track extrema in the export check.
    for (const ms of [scoreMinMs, scoreMaxMs]) {
      assert.equal(ms > 0, mode === 'summary' && (tier !== 'native' || dtype !== 'float64'));
    }
    for (const ms of [featureReductionMs, normalizeMs, matmulMs]) assert.ok(Number.isFinite(ms) && ms > 0);
    if (mode === 'summary') assert.ok(scoreReductionMs > 0);
    else assert.equal(scoreReductionMs, 0);
    assert.ok(featureReductionMs + normalizeMs + matmulMs + scoreReductionMs +
      conditionMs + columnPackMs + result.stages.importMs <= computeMs + 1e-6);
    assert.ok(conditionMs >= 0 && conditionMs <= computeMs);
    if (tier === 'native' && dtype === 'float64') assert.ok(columnPackMs > 0 && columnPackMs <= computeMs);
    else assert.equal(columnPackMs, 0);
    const { scorePackMs, scoreImportMs, maxScoreImportBytes } = result.stages;
    const grouped = tier === 'native' && mode === 'summary';
    assert.equal(maxScoreImportBytes, grouped ? 16_000_000 : 0);
    assert.equal(scorePackMs > 0, grouped && dtype === 'float64');
    assert.equal(scoreImportMs > 0, grouped);
    assert.ok(scoreImportMs <= result.stages.importMs && scorePackMs <= computeMs);
    const { typedExportMs, finiteCheckMs, rowCopyMs, exportMs } = result.stages;
    for (const ms of [typedExportMs, finiteCheckMs, rowCopyMs]) assert.ok(Number.isFinite(ms) && ms >= 0);
    assert.equal(exportMs, typedExportMs + finiteCheckMs + rowCopyMs);
    if (tier === 'wasm' || (mode === 'summary' && dtype === 'float32')) assert.equal(rowCopyMs, 0);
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
    const { stages } = result;
    const intervals = ['inspectMs', 'snapshotMs', 'dispatchWaitMs', 'handoffMs', 'workerMs', 'replyMs', 'responseCheckMs'];
    for (const key of [...intervals, 'workerInspectMs']) {
      assert.ok(Number.isFinite(stages[key]) && stages[key] >= 0, key);
    }
    assert.ok(intervals.reduce((sum, key) => sum + stages[key], 0) <= stages.endToEndMs + 1e-6);
    assert.ok(stages.workerInspectMs + stages.computeMs + stages.exportMs <= stages.workerMs + 1e-6);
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

test('finite checks cover every lane and tail without reading outside subviews', () => {
  for (const dtype of ['float32', 'float64']) {
    for (const rows of [8, 9, 10, 11]) {
      const request = generateRequest(rows, 1, 1, 'summary', dtype);
      const Type = request.values.constructor;
      const storage = new Type(rows + 2).fill(NaN);
      const values = storage.subarray(1, -1);
      values.fill(dtype === 'float64' ? Number.MAX_VALUE : 2 ** 127);
      Object.defineProperty(values, 'length', { value: 1 });
      assert.doesNotThrow(() => inspectRequest({ ...request, values }));
      for (let i = 0; i < rows; i++) {
        values[i] = [Infinity, -Infinity, NaN][i % 3];
        assert.throws(() => inspectRequest({ ...request, values }), /input: values must be finite/);
        values[i] = -0;
      }
    }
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

// Closed forms avoid squaring large or tiny differences in the test itself.
async function checkColumnRanges(client, dtype) {
  const single = dtype === 'float32';
  const Type = single ? Float32Array : Float64Array;
  const bits = single ? 23 : 52;
  const max = single ? 3.4028234663852886e38 : Number.MAX_VALUE;
  const exponents = single ? [100, -90] : [600, -600];
  const request = generateRequest(4, 3, 3, 'full', dtype);
  request.weights.set([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const expected = [];
  for (let row = 0; row < 4; row++) {
    const sign = row % 2 ? -1 : 1;
    const z = (2 * row - 3) / Math.sqrt(5);
    expected.push(z, -z, sign);
    const [big, tiny] = exponents;
    request.values.set([2 ** big + row * 2 ** (big - bits),
      2 ** tiny + (3 - row) * 2 ** (tiny - bits), sign * max], row * 3);
  }
  const before = request.values.slice();
  closeEnough((await client.submit(request)).values, expected, dtype);
  const summary = await client.submit({ ...request, mode: 'summary' });
  closeEnough(summary.mean, [0, 0, 0], dtype);
  closeEnough(summary.std, [1, 1, 1], dtype);
  closeEnough(summary.max, [3 / Math.sqrt(5), 3 / Math.sqrt(5), 1], dtype);
  closeEnough(summary.min, [-3 / Math.sqrt(5), -3 / Math.sqrt(5), -1], dtype);
  assert.deepEqual(request.values, before);

  // One isolated sample has z = sqrt(n-1), wherever it occurs. Two
  // columns exercise both row orders with the same reduction layout.
  const rows = 99_991, high = Math.sqrt(rows - 1), low = -1 / high;
  const values = new Type(rows * 2);
  values[0] = values[values.length - 1] = single ? 1e8 : 1e16;
  const sparse = { values, weights: Type.of(1, 0, 0, 1), rows, features: 2, outputs: 2, dtype };
  const full = await client.submit({ ...sparse, mode: 'full' });
  for (let i = 0; i < full.values.length; i++) {
    const target = i === 0 || i === full.values.length - 1 ? high : low;
    assert.ok(Math.abs(full.values[i] - target) <= budget(target, dtype));
  }
  const stats = await client.submit({ ...sparse, mode: 'summary' });
  closeEnough(stats.mean, [0, 0], dtype);
  closeEnough(stats.std, [1, 1], dtype);
  closeEnough(stats.min, [low, low], dtype);
  closeEnough(stats.max, [high, high], dtype);
}

test('real worker rejects represented constants then normalizes extreme ranges and outliers in both modes', async (t) => {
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
  for (const dtype of ['float32', 'float64']) await checkColumnRanges(client, dtype);
  assert.equal(client.status.generation, 1);
});

for (const dtype of ['float32', 'float64']) {
  test(`${dtype} repeated rows agree across native block boundaries and short tails`, async (t) => {
    const client = new BatchClient();
    t.after(() => client.close());
    const capacity = dtype === 'float32' ? 65_536 : 32_768;
    // The input repeats every four rows. Identical rows used to round
    // differently when the final two rows switched to a tiny product.
    for (const tail of [1, 2, 25]) {
      const request = generateRequest(2 * capacity + tail, 4, 4, 'full', dtype);
      for (let i = 0; i < request.weights.length; i++) {
        request.weights[i] = ((i * 7343 + 23) % 173 - 85) / 256;
      }
      const { values } = await client.submit(request);
      closeEnough(values, oracle(request).values, dtype);
      for (let i = 16; i < values.length; i++) assert.equal(values[i], values[i % 16]);
      const summary = await client.submit({ ...request, mode: 'summary' });
      for (let j = 0; j < 4; j++) {
        const scores = [values[j], values[j + 4], values[j + 8], values[j + 12]];
        assert.equal(summary.min[j], Math.min(...scores));
        assert.equal(summary.max[j], Math.max(...scores));
      }
    }
  });
}

test('early and final-row failures leave the same worker available for queued work', async (t) => {
  const client = new BatchClient(); t.after(() => client.close());
  await assert.rejects(client.submit({ ...generateRequest(4, 1, 1), values: new Float64Array(4) }), /nonzero/);
  await client.submit(generateRequest(4, 1, 1)); assert.equal(client.status.generation, 1);
  for (const Type of [Float64Array, Float32Array]) {
    // One row over the native block capacity. Each column varies
    // only in that row, so per-block normalization would reject the first block.
    const dtype = Type === Float32Array ? 'float32' : 'float64';
    const rows = (4 * 1024 * 1024) / (2 * (3 + 5) * Type.BYTES_PER_ELEMENT) + 1;
    const values = new Type(rows * 3);
    values.set([1, 1, 1], values.length - 3);
    const weights = new Type(15);
    weights.set([1, 2, 3, 4, 5]);
    const request = { values, weights, rows, features: 3, outputs: 5, mode: 'full', dtype };
    const invalid = weights.slice();
    invalid[0] = Type === Float32Array ? 1e38 : 1e308;
    const rejected = assert.rejects(client.submit({ ...request, weights: invalid }), /projection must have finite/);
    const [, result] = await Promise.all([rejected, client.submit(request)]);
    assert.equal(client.status.generation, 1);
    assert.equal(client.status.pendingBytes, 0);
    const high = Math.sqrt(rows - 1);
    for (const row of [0, rows - 2, rows - 1]) {
      const normalized = row === rows - 1 ? high : -1 / high;
      closeEnough(result.values.subarray(row * 5, row * 5 + 5),
        [1, 2, 3, 4, 5].map(weight => weight * normalized), dtype);
    }
    assert.equal(values[0], 0);
    assert.equal(values.at(-1), 1);
  }
});

for (const dtype of ['float64', 'float32']) {
  test(`${dtype} narrow summaries reject a late overflow and recover across the switch`, async (t) => {
    const client = new BatchClient(); t.after(() => client.close());
    const block = dtype === 'float64' ? 32_768 : 65_536;
    // A one-row tail above the old boundary now fits whole. Two blocks
    // plus one row must still reject a failure in the last partial block.
    for (const rows of [block + 1, 2 * block + 1]) await checkNarrowSummary(client, dtype, rows);
  });
}

test('Float32 statistics with a partial column group match full scores after queued recovery', async (t) => {
  const client = new BatchClient(); t.after(() => client.close());
  // Three columns then two. One row over a multiple of the block capacity.
  await checkNarrowSummary(client, 'float32', 262_145);
});

test('Float64 active and queued jobs isolate subviews through the last imported row', async (t) => {
  const { tier } = await import('ndarx');
  const client = new BatchClient(); t.after(() => client.close());
  // Native groups of 3, 3 and 2 columns, with a one-row remainder.
  // Stay inside the separate Wasm generation budget for the ownership control.
  const rows = tier === 'native' ? 524_289 : 16_385;
  const values = new Float64Array(rows * 8 + 2).fill(NaN).subarray(1, -1);
  const weights = new Float64Array(66).fill(NaN).subarray(1, -1);
  weights.fill(0);
  const outliers = [0, 1, 15, 16_383, 16_384, rows - 3, rows - 2, rows - 1];
  for (let j = 0; j < 8; j++) {
    weights[j * 8 + j] = 1;
    const base = j % 2 ? 1e16 : 0;
    for (let i = j; i < values.length; i += 8) values[i] = base;
    values[outliers[j] * 8 + j] = j % 2 ? base + 2 : 1e-280;
  }
  const request = { rows, features: 8, outputs: 8, values, weights };
  const active = client.submit(request);
  const queued = client.submit({ ...request, mode: 'summary' });
  assert.equal(client.status.pending, 1);
  values.fill(7);
  weights.fill(0);
  const [full, summary] = await Promise.all([active, queued]);
  const high = Math.sqrt(rows - 1), low = -1 / high;
  for (let i = 0; i < full.values.length; i++) {
    const expected = Math.floor(i / 8) === outliers[i % 8] ? high : low;
    assert.ok(Math.abs(full.values[i] - expected) <= budget(expected, 'float64'));
  }
  for (const [key, expected] of [['mean', 0], ['std', 1], ['min', low], ['max', high]]) {
    closeEnough(summary[key], Array(8).fill(expected));
  }
  assert.ok(values.every(value => value === 7));
  assert.ok(weights.every(value => value === 0));
  assert.equal(client.status.generation, 1);
});

test('Float32 summaries include the last column after a final-row failure', async (t) => {
  const { tier } = await import('ndarx');
  const client = new BatchClient(); t.after(() => client.close());
  await checkNarrowSummary(client, 'float32', tier === 'native' ? 1_441_793 : 131_073);
});

test('Float64 narrow summaries recover from late overflow with a partial statistics group', async (t) => {
  const { tier } = await import('ndarx');
  const client = new BatchClient(); t.after(() => client.close());
  // Native groups of 2, 2 and 1. Both modes have a one-row remainder.
  await checkNarrowSummary(client, 'float64', tier === 'native' ? 851_969 : 98_305);
});

test('two-output Float64 summaries match full scores after overflow', async (t) => {
  const { tier } = await import('ndarx');
  const client = new BatchClient(); t.after(() => client.close());
  // Two columns per statistics group, one left over. A one-row tail
  // shifts the last two blocks, including the last in-place write.
  const inPlace = process.platform === 'linux';
  const block = Math.floor(4 * 1024 ** 2 / (2 * (inPlace ? 5 : 5 + 2) * 8));
  await checkNarrowSummary(client, 'float64', tier === 'native' ? (inPlace ? 17 : 23) * block + 1 : block + 1, 2);
});

test('eight-feature Float64 summaries match full scores after overflow', async (t) => {
  const { tier } = await import('ndarx');
  const client = new BatchClient(); t.after(() => client.close());
  // Four pairs, with a one-row remainder after 22 projection blocks.
  await checkNarrowSummary(client, 'float64', tier === 'native' ? 22 * 32_768 + 1 : 32_769, 2, 8);
});

async function checkNarrowSummary(client, dtype, rows, outputs = 3, features = 5) {
  const np = await import('ndarx');
  const single = dtype === 'float32';
  const Type = single ? Float32Array : Float64Array;
  // All rows except the last are constant.
  const values = new Type(rows * features);
  values.fill(1, values.length - features);
  const weights = new Type(features * outputs);
  weights[0] = single ? 1e38 : 1e308;
  const bad = { values, weights, rows, features, outputs, mode: 'summary', dtype };
  const rejected = assert.rejects(client.submit(bad), /projection must have finite/);
  const request = generateRequest(rows, features, outputs, 'summary', dtype);
  // Distinct column patterns and an uneven split expose layout mistakes.
  for (let i = 0; i < request.values.length; i++) request.values[i] += (i * 37 % 101) / 113;
  if (outputs === 2) {
    for (let i = 0; i < request.values.length; i += features) {
      request.values[i] += 1e16;
      request.values[i + 4] *= 2 ** -970;
    }
  }
  const before = request.values.slice();
  const [, summary] = await Promise.all([rejected, client.submit(request)]);
  if (np.tier === 'wasm') {
    assert.equal(summary.stages.maxScoreImportBytes, 0);
    assert.equal(summary.stages.projectionColumns, outputs);
  } else if (outputs === 2 || rows === 851_969 || rows === 1_441_793) {
    assert.equal(summary.stages.maxScoreImportBytes, 2 * rows * Type.BYTES_PER_ELEMENT);
  }
  if (rows === (single ? 65_537 : 32_769)) assert.equal(summary.stages.rowCopyMs, 0);
  assert.equal(values.at(-1), 1);
  assert.equal(values[0], 0);
  const full = await client.submit({ ...request, mode: 'full' });
  const from = single ? np.fromFloat32Array : np.fromFloat64Array;
  const matrix = from(full.values, [rows, outputs]);
  const lines = single ? matrix.T.copy() : matrix;
  for (const key of ['mean', 'std', 'min', 'max']) {
    const expected = np.toTypedArray(np[key](lines, { axis: single ? 1 : 0 }));
    assert.deepEqual(summary[key], expected);
  }
  assert.equal(summary.transferBytes, 4 * outputs * Type.BYTES_PER_ELEMENT);
  assert.deepEqual(request.values, before);
  assert.equal(client.status.generation, 1);
  assert.equal(client.status.pendingBytes, 0);
}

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
