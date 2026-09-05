import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { allocationCap, buildAddLayerSchedule, createAddLayers, createMemoryGuard, measureAddBatch, parseAddLayerArgs, runSizeStages, settleFinalizers, validateAddLayers } from './add-layers.mjs';

const array = (data) => ({
  data: Float64Array.from(data), dtype: 'float64', shape: [data.length], isCContiguous: true,
  sharesMemory(other) { return this.data.buffer === other.data.buffer; },
  toF64Array() { return this.data.slice(); },
});
function fixture() {
  const add = (a, b, options) => {
    const out = options?.out || array(a.data);
    for (let i = 0; i < a.data.length; i += 1) out.data[i] = a.data[i] + b.data[i];
    return out;
  };
  return [
    { array, add, toTypedArray: (value) => value.toF64Array() },
    { add },
    { __rawFromFloat64Array: array, __rawAdd: add, __rawAddInto: (a, b, out) => { add(a, b, { out }); } },
  ];
}

test('CLI is bounded, explicit and help does not import the native runtime or require GC', () => {
  assert.deepEqual(parseAddLayerArgs([]).sizes, [1000, 100000, 1000000]);
  assert.deepEqual(parseAddLayerArgs(['--size', '17', '--retention', 'batch']).retentions, ['batch']);
  for (const args of [
    ['--size', '0'], ['--size', '1000000', '--budget-mib', '1'], ['--rounds', '7'],
    ['--target-ms', '1001'], ['--budget-mib', '257'], ['--gc-mode', 'none'],
    ['--size', '17', '--size', '17'], ['--retention', 'batch', '--retention', 'batch'],
    ['--rounds', '6', '--rounds', '6'], ['--unknown'], ['--output'],
  ]) assert.throws(() => parseAddLayerArgs(args));
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('./add-layers.mjs', import.meta.url)), '--help'], {
    encoding: 'utf8', windowsHide: true, timeout: 15000,
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /Payload limits exclude/);
  assert.match(run.stdout, /--sequence/);
});

test('explicit size sequences preserve ordered repetitions and normal measurement policy', () => {
  const defaults = parseAddLayerArgs([]);
  assert.deepEqual(defaults, { sizes: [1000, 100000, 1000000], rounds: 6, targetMs: 10,
    budgetMiB: 32, gcMode: 'drain', retentions: ['latest', 'batch'] });
  const sequence = parseAddLayerArgs(['--sequence', '100000,1000000,100000']);
  assert.deepEqual(sequence.sizeSequence, { id: 'ordered-size-stages-v1', sizes: [100000, 1000000, 100000] });
  assert.deepEqual(sequence.sizes, sequence.sizeSequence.sizes);
  const { sizes, sizeSequence, ...policy } = sequence;
  const { sizes: defaultSizes, ...defaultPolicy } = defaults;
  assert.deepEqual(policy, defaultPolicy);
  assert.deepEqual(parseAddLayerArgs(['--sequence', '1000000,100000,1000000']).sizes, [1000000, 100000, 1000000]);
  assert.equal(parseAddLayerArgs(['--sequence', Array(16).fill('17').join(',')]).sizes.length, 16);
  assert.deepEqual(parseAddLayerArgs(['--size', '1000000', '--size', '100000']).sizes, [1000000, 100000]);
});

test('sequences reject ambiguous selectors, malformed values and oversized stages', () => {
  for (const args of [
    ['--size', '17', '--sequence', '17,19'], ['--sequence', '17,19', '--size', '17'],
    ['--sequence', '17,19', '--sequence', '19,17'], ['--sequence'], ['--sequence', ''],
    ...['17', '17,', ',17', '17,,19', '0,17', '-1,17', '1.5,17', '1e3,17', ' 17,19', '17, 19',
      '9007199254740992,17', Array(17).fill('17').join(',')].map((value) => ['--sequence', value]),
    ['--sequence', '17,1000000,17', '--budget-mib', '1'],
  ]) assert.throws(() => parseAddLayerArgs(args));
  assert.throws(() => parseAddLayerArgs(['--size', '17', '--size', '17']), /distinct sizes/);
});

test('stage execution drains and awaits every repeated stage in declared order', async () => {
  const options = parseAddLayerArgs(['--sequence', '100000,1000000,100000']);
  const events = [];
  let measurements = 0;
  const results = await runSizeStages(options, {
    drain: async () => { events.push('drain-start'); await Promise.resolve(); events.push('drain-end'); },
    measure: async (size) => {
      events.push(`measure-start:${size}`);
      await Promise.resolve();
      events.push(`measure-end:${size}`);
      return { size, marker: measurements++ };
    },
  });
  assert.deepEqual(events, options.sizes.flatMap((size) => ['drain-start', 'drain-end', `measure-start:${size}`, `measure-end:${size}`]));
  assert.deepEqual(results, [
    { size: 100000, marker: 0, stageIndex: 0 },
    { size: 1000000, marker: 1, stageIndex: 1 },
    { size: 100000, marker: 2, stageIndex: 2 },
  ]);
});

test('legacy stages keep their existing result payload without sequence labels', async () => {
  const options = parseAddLayerArgs([]);
  const expected = options.sizes.map((size) => ({ size, dtype: 'float64', samples: [{ iterations: 4 }] }));
  let index = 0;
  const results = await runSizeStages(options, { drain: async () => {}, measure: async () => expected[index++] });
  assert.deepEqual(results, expected);
  assert.ok(results.every((result) => !Object.hasOwn(result, 'stageIndex')));
  assert.equal(Object.hasOwn(options, 'sizeSequence'), false);
});

test('a failed drain or measurement stops the sequence before any later stage', async () => {
  const options = parseAddLayerArgs(['--sequence', '17,19,17']);
  for (const failureAt of ['drain', 'measure']) {
    const events = [];
    let stage = -1;
    await assert.rejects(runSizeStages(options, {
      drain: async () => {
        stage += 1;
        events.push(`drain:${stage}`);
        if (stage === 1 && failureAt === 'drain') throw new Error('stage failed');
      },
      measure: async (size) => {
        events.push(`measure:${stage}`);
        if (stage === 1 && failureAt === 'measure') throw new Error('stage failed');
        return { size };
      },
    }), /stage failed/);
    assert.deepEqual(events, failureAt === 'drain'
      ? ['drain:0', 'measure:0', 'drain:1']
      : ['drain:0', 'measure:0', 'drain:1', 'measure:1']);
  }
});

test('allocation caps bound every identical allocating layer batch', () => {
  assert.equal(allocationCap(100000, 32 * 1024 ** 2), 41);
  assert.equal(allocationCap(1000000, 32 * 1024 ** 2), 4);
  assert.equal(allocationCap(1000, 32 * 1024 ** 2), 256);
  assert.equal(allocationCap(1, 256 * 1024 ** 2), 256);
  assert.throws(() => allocationCap(Number.MAX_SAFE_INTEGER, 1024));
});

test('all layers preserve full values, independent output storage and inputs', () => {
  const layers = createAddLayers(...fixture(), 17);
  assert.deepEqual(layers.map((layer) => layer.name), ['stable', 'experimental', 'raw']);
  assert.equal(layers[0].into, null, 'the stable API has no preallocated contract');
  validateAddLayers(layers, 17);
  const alias = createAddLayers(...fixture(), 17);
  alias[1].add = () => alias[1].a;
  assert.throws(() => validateAddLayers(alias, 17), /aliases/);
  const wrong = createAddLayers(...fixture(), 17);
  const original = wrong[0].add;
  wrong[0].add = () => { const output = original(); output.data[8] = NaN; return output; };
  assert.throws(() => validateAddLayers(wrong, 17), /incorrect element 8/);
  const layout = createAddLayers(...fixture(), 17);
  layout[0].a.isCContiguous = false;
  assert.throws(() => validateAddLayers(layout, 17), /layout differs/);
  const api = fixture();
  const add = api[1].add;
  api[1].add = (a, b, options) => {
    const result = add(a, b, options);
    return options?.out ? array(result.data) : result;
  };
  assert.throws(() => validateAddLayers(createAddLayers(...api, 17), 17), /identity changed/);
});

test('contracts and their layers each visit every timing position equally', () => {
  for (const count of [2, 3]) {
    const groups = Array.from({ length: count }, (_, index) => ({
      name: index, layers: index === count - 1 ? ['experimental', 'raw'] : ['stable', 'experimental', 'raw'],
    }));
    const schedule = buildAddLayerSchedule(groups, 6);
    for (const group of groups) {
      const visits = schedule.map((round) => round.find((entry) => entry.group === group));
      for (let position = 0; position < count; position += 1) {
        assert.equal(visits.filter((entry) => entry.contractPosition === position).length, 6 / count);
      }
      for (const layer of group.layers) for (let position = 0; position < group.layers.length; position += 1) {
        assert.equal(visits.filter((entry) => entry.layers[position] === layer).length, 6 / group.layers.length);
      }
    }
  }
});

test('RSS checkpoints enforce growth limits and label observed maxima without claiming peaks', () => {
  const initial = 1000;
  let rss = initial + 512 * 1024 ** 2;
  const guard = createMemoryGuard(initial, () => ({ rss }));
  const boundary = guard();
  assert.equal(boundary.maxObservedRss, rss);
  rss = initial;
  assert.equal(guard().maxObservedRss, boundary.rss);
  rss = boundary.rss + 1;
  assert.throws(guard, /RSS growth exceeded/);
});

test('GC modes distinguish synchronous calls from explicit event-loop settlement', async () => {
  for (const mode of ['sync', 'drain']) {
    const calls = [];
    await settleFinalizers(mode, { gc: () => calls.push('gc'), turn: async () => { calls.push('turn'); } });
    assert.deepEqual(calls, mode === 'sync' ? Array(4).fill('gc') : Array(4).fill(['gc', 'turn']).flat());
  }
});

test('timed batch runs exactly its calibrated count under each retention contract', () => {
  for (const retention of ['latest', 'batch', 'caller-owned-output']) {
    let operations = 0;
    let reads = 0;
    const sample = measureAddBatch(() => { operations += 1; return {}; }, 4, retention, () => reads++ * 2);
    assert.deepEqual(sample, { iterations: 4, elapsedMs: 2, hz: 2000 });
    assert.equal(operations, 4);
  }
  assert.throws(() => measureAddBatch(() => ({}), 1, 'latest', () => 1), /positive finite/);
});
