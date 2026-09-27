import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { allocationCap, buildAddLayerSchedule, captureAddLayerSource, createAddLayerPolicy, createAddLayers, createMemoryGuard, measureAddBatch, measureSize, parseAddLayerArgs, resolveAddLayerPackage, runSizeStages, settleFinalizers, validateAddLayers } from './add-layers.mjs';

const array = (data) => ({
  data: Float64Array.from(data), dtype: 'float64', shape: [data.length], isCContiguous: true,
  sharesMemory(other) { return this.data.buffer === other.data.buffer; },
  toF64Array() { return this.data.slice(); },
  setSliceScalar(index, value) { assert.equal(index, '...'); this.data.fill(value); },
});
function fixture() {
  const arange = (size) => array(Array.from({ length: size }, (_, index) => index));
  const zeros = ([size]) => array(new Float64Array(size));
  const add = (a, b, options) => {
    const out = options?.out || array(a.data);
    for (let i = 0; i < a.data.length; i += 1) out.data[i] = a.data[i] + b.data[i];
    return out;
  };
  return [
    { arange, add, toTypedArray: (value) => value.toF64Array() },
    { arange, zeros, add, addInto: (a, b, out) => { add(a, b, { out }); } },
    { __rawAdd: add, __rawAddInto: (a, b, out) => { add(a, b, { out }); } },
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
  assert.match(run.stdout, /--batch/);
  assert.match(run.stdout, /--placement/);
});

test('placement collection is an explicit diagnostic-only option', () => {
  assert.equal(Object.hasOwn(parseAddLayerArgs([]), 'placement'), false);
  const options = parseAddLayerArgs(['--placement', '--size', '17']);
  assert.equal(options.placement, true);
  assert.match(createAddLayerPolicy(options).placement, /post-timing/);
  assert.deepEqual(createAddLayerPolicy(options).placementDistanceOrder, ['a-b', 'a-output', 'b-output']);
  assert.throws(() => parseAddLayerArgs(['--placement', '--placement']), /duplicate/);
});

test('explicit size sequences preserve ordered repetitions and normal measurement policy', () => {
  const defaults = parseAddLayerArgs([]);
  assert.deepEqual(defaults, { sizes: [1000, 100000, 1000000], rounds: 6, targetMs: 10,
    budgetMiB: 32, gcMode: 'drain', retentions: ['latest', 'batch'], allocation: 'both' });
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
  // A malformed far tail must not be inspected or materialized after the first
  // overflow stage. The accepted maximum is covered in the preceding test.
  const oversized = `${'17,'.repeat(100000)}not-an-integer`;
  assert.throws(() => parseAddLayerArgs(['--sequence', oversized]), /2\.\.16 size stages/);
});

const fixedBatchArgs = ['--allocation', 'allocate', '--retention', 'batch'];

test('fixed batches are numeric opt-ins with explicit allocating retained contracts', () => {
  assert.equal(Object.hasOwn(parseAddLayerArgs([]), 'batch'), false);
  assert.equal(Object.hasOwn(parseAddLayerArgs(fixedBatchArgs), 'batch'), false);
  for (const count of [1, 41, 256]) {
    const options = parseAddLayerArgs([...fixedBatchArgs, '--batch', String(count), '--size', '17']);
    assert.equal(options.batch, count);
    assert.equal(options.allocation, 'allocate');
    assert.deepEqual(options.retentions, ['batch']);
  }
  const ordered = parseAddLayerArgs(['--batch', '32', '--sequence', '100000,131072,100000', ...fixedBatchArgs]);
  assert.equal(ordered.batch, 32);
  assert.deepEqual(ordered.sizes, [100000, 131072, 100000]);
});

test('fixed batches reject implicit or unused contracts, duplicates and malformed counts', () => {
  for (const args of [
    ['--batch', '1'],
    ['--batch', '1', '--allocation', 'allocate'],
    ['--batch', '1', '--retention', 'batch'],
    ['--batch', '1', '--allocation', 'both', '--retention', 'batch'],
    ['--batch', '1', '--allocation', 'preallocate', '--retention', 'batch'],
    ['--batch', '1', '--allocation', 'allocate', '--retention', 'latest'],
    [...fixedBatchArgs, '--batch', '1', '--retention', 'latest'],
    ['--retention', 'latest', ...fixedBatchArgs, '--batch', '1'],
    [...fixedBatchArgs, '--batch', '1', '--retention', 'batch'],
    [...fixedBatchArgs, '--batch', '1', '--batch', '1'],
    ['--batch', '1', ...fixedBatchArgs, '--batch', '2'],
    [...fixedBatchArgs, '--batch', '1', '--target-ms', '10'],
    ['--target-ms', '10', ...fixedBatchArgs, '--batch', '1'],
    [...fixedBatchArgs, '--batch'],
    ...['', '0', '257', '-1', '+1', '01', '1.5', '1e2', 'NaN', 'Infinity', ' 1', '1 ',
      '9007199254740992', '99999999999999999999999999', '--help']
      .map((value) => [...fixedBatchArgs, '--batch', value]),
  ]) assert.throws(() => parseAddLayerArgs(args), undefined, `accepted ${JSON.stringify(args)}`);
});

test('the fixed count must fit every selected stage without being silently reduced', () => {
  const valid = parseAddLayerArgs([...fixedBatchArgs, '--batch', '41', '--size', '100000']);
  assert.equal(valid.batch, 41);
  assert.throws(() => parseAddLayerArgs([...fixedBatchArgs, '--batch', '42', '--size', '100000']));
  for (const sequence of ['131072,17,17', '17,131072,17', '17,17,131072']) {
    assert.throws(() => parseAddLayerArgs([...fixedBatchArgs, '--batch', '2', '--budget-mib', '1', '--sequence', sequence]));
    assert.equal(parseAddLayerArgs([...fixedBatchArgs, '--batch', '1', '--budget-mib', '1', '--sequence', sequence]).batch, 1);
  }
  assert.throws(() => parseAddLayerArgs([...fixedBatchArgs, '--batch', '41', '--sequence', '100000,131072,100000']));
  assert.throws(() => parseAddLayerArgs([...fixedBatchArgs, '--batch', '2', '--budget-mib', '1', '--size', '17', '--size', '131072']));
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
  const identity = createAddLayers(...fixture(), 17);
  identity[1].into = () => array(identity[1].out.data);
  assert.throws(() => validateAddLayers(identity, 17), /identity changed/);
});

test('canonical arange fixtures are shared only by experimental and raw calls, using direct addInto', () => {
  const api = fixture();
  const original = api[1].addInto;
  let call;
  api[1].addInto = (...args) => { call = args; original(...args); return 'ignored void return'; };
  api[1].add = () => { throw new Error('preallocation must not use add options'); };
  const [stable, experimental, raw] = createAddLayers(...api, 17);
  assert.equal(experimental.a, raw.a);
  assert.equal(experimental.b, raw.b);
  assert.equal(experimental.out, raw.out);
  assert.notEqual(experimental.a, experimental.b);
  assert.notEqual(experimental.out, experimental.a);
  assert.equal(stable.out, null);
  for (const input of [stable.a, stable.b]) {
    assert.notEqual(input, experimental.a);
    assert.notEqual(input, experimental.b);
  }
  assert.deepEqual(Array.from(experimental.a.data), Array.from({ length: 17 }, (_, index) => index));
  assert.ok(experimental.out.data.every((value) => value === 0));
  assert.equal(experimental.into(), experimental.out);
  assert.deepEqual(call, [experimental.a, experimental.b, experimental.out]);
  assert.deepEqual(Array.from(experimental.out.data), Array.from({ length: 17 }, (_, index) => index * 2));
});

test('allocation selection rejects unused retention settings and leaves defaults explicit', () => {
  assert.equal(parseAddLayerArgs([]).allocation, 'both');
  assert.deepEqual(parseAddLayerArgs(['--allocation', 'preallocate']).retentions, []);
  assert.deepEqual(parseAddLayerArgs(['--allocation', 'allocate']).retentions, ['latest', 'batch']);
  for (const args of [
    ['--allocation'], ['--allocation', ''], ['--allocation', 'none'],
    ['--allocation', 'allocate', '--allocation', 'allocate'],
    ['--allocation', 'preallocate', '--retention', 'batch'],
    ['--retention', 'latest', '--allocation', 'preallocate'],
  ]) assert.throws(() => parseAddLayerArgs(args));
});

test('reported policy describes only the selected fixtures and validation', () => {
  for (const allocation of ['both', 'allocate', 'preallocate']) {
    const options = parseAddLayerArgs(['--allocation', allocation, '--sequence', '17,19,17']);
    const policy = createAddLayerPolicy(options);
    assert.equal(policy.allocation, allocation);
    assert.equal(policy.measurementContract, 'native-add-layers-v2');
    assert.equal(policy.targetMs, options.targetMs);
    assert.equal(Object.hasOwn(policy, 'fixedAllocatingIterations'), false);
    assert.deepEqual(policy.retentions, options.retentions);
    assert.deepEqual(policy.sizeSequence, options.sizeSequence);
    assert.equal(policy.preallocatedApi, allocation === 'allocate' ? null : 'experimental.addInto(a,b,out)');
    assert.equal(policy.preallocatedValidation, allocation === 'allocate' ? null : 'poison-complete-output-before-each-layer-outside-timing');
    assert.equal(policy.inputFixture, allocation === 'allocate' ? 'arange-inputs-v1' : 'arange-zero-output-v1');
    assert.equal(policy.fixtureSharing, {
      both: 'experimental-and-raw-share-inputs-and-output;stable-inputs-independent',
      allocate: 'experimental-and-raw-share-inputs;stable-inputs-independent',
      preallocate: 'experimental-and-raw-share-inputs-and-output;stable-fixtures-omitted',
    }[allocation]);
  }
});

test('fixed-batch policy cannot be mistaken for calibrated or cold-transition evidence', () => {
  const options = parseAddLayerArgs([...fixedBatchArgs, '--batch', '5', '--sequence', '17,19,17', '--rounds', '12']);
  const policy = createAddLayerPolicy(options);
  assert.equal(policy.measurementContract, 'native-add-layers-fixed-batch-v1');
  assert.equal(policy.targetMs, null);
  assert.equal(policy.fixedAllocatingIterations, 5);
  assert.equal(policy.allocation, 'allocate');
  assert.deepEqual(policy.retentions, ['batch']);
  assert.deepEqual(policy.sizeSequence, options.sizeSequence);
  assert.equal(policy.rounds, 12);
  assert.equal(policy.preallocatedApi, null);
  assert.equal(policy.preallocatedValidation, null);
  assert.match(policy.calibration, /none/i);
  assert.match(policy.calibration, /preflight.*warms/);
  assert.equal(policy.maxAllocatingIterations, 256);
  assert.equal(policy.gcPasses, 4);
  assert.equal(policy.maxRssGrowthBytes, 512 * 1024 ** 2);
  assert.equal(policy.threadPolicy, 'fixed:1');
  assert.equal(createAddLayerPolicy(parseAddLayerArgs(fixedBatchArgs)).measurementContract, 'native-add-layers-v2');
});

test('fixed counts skip calibration and preserve exact balanced calls, validation, GC and repeated stages', async () => {
  const options = parseAddLayerArgs([...fixedBatchArgs, '--batch', '5', '--sequence', '17,19,17', '--gc-mode', 'sync']);
  let drains = 0;
  const results = await runSizeStages(options, {
    drain: async () => { drains += 1; },
    measure: async (size) => {
      const api = fixture();
      for (const [owner, key] of [[api[1], 'zeros'], [api[1], 'addInto'], [api[2], '__rawAddInto']]) {
        owner[key] = () => assert.fail('fixed allocating path must omit preallocated work');
      }
      const layers = createAddLayers(...api, size, 'allocate');
      const counts = Object.fromEntries(layers.map(({ name }) => [name, { timed: 0, untimed: 0 }]));
      let measuring = false;
      let memoryChecks = 0;
      const settlements = [];
      for (const layer of layers) {
        const add = layer.add;
        layer.add = () => {
          counts[layer.name][measuring ? 'timed' : 'untimed'] += 1;
          return add();
        };
      }
      const result = await measureSize(layers, size, options, () => {
        assert.equal(measuring, false, 'RSS checks belong outside measured batches');
        return { rss: ++memoryChecks };
      }, {
        settle: async (mode) => { assert.equal(measuring, false); settlements.push(mode); },
        calibrateBatch: async () => assert.fail('fixed batches must perform no calibration'),
        measureBatch: (fn, iterations, retention) => {
          assert.equal(iterations, options.batch);
          assert.equal(retention, 'batch');
          const before = Object.values(counts).reduce((sum, count) => sum + count.timed, 0);
          let ticks = 0;
          measuring = true;
          const sample = measureAddBatch(fn, iterations, retention, () => ticks++ * 2);
          measuring = false;
          assert.equal(Object.values(counts).reduce((sum, count) => sum + count.timed, 0) - before, options.batch);
          return sample;
        },
      });
      for (const { name } of layers) {
        assert.deepEqual(counts[name], { timed: options.rounds * options.batch, untimed: 4 },
          'two preflight and two postcheck outputs remain outside timing');
        for (const position of [0, 1, 2]) {
          assert.equal(result.samples.filter((sample) => sample.layer === name && sample.position === position).length, 2);
        }
      }
      assert.equal(result.samples.length, options.rounds * 3);
      assert.equal(result.summaries.length, 3);
      assert.equal(result.correctnessPassed, true);
      assert.equal(result.allocatingBatchPayloadBytes, options.batch * size * 8);
      assert.ok(result.samples.every((sample) => sample.iterations === options.batch && sample.allocation === 'allocate'
        && sample.retention === 'batch' && sample.contractPosition === 0));
      assert.deepEqual(settlements, ['drain', ...Array.from({ length: options.rounds }, () => ['sync', 'sync', 'sync', 'drain']).flat()]);
      assert.ok(memoryChecks > result.samples.length);
      return result;
    },
  });
  assert.equal(drains, 3);
  assert.deepEqual(results.map(({ stageIndex, size }) => ({ stageIndex, size })),
    [{ stageIndex: 0, size: 17 }, { stageIndex: 1, size: 19 }, { stageIndex: 2, size: 17 }]);
});

test('fixed-count runs fail closed on preflight, postcheck, settlement and RSS failures', async () => {
  const options = parseAddLayerArgs([...fixedBatchArgs, '--batch', '4', '--size', '17']);
  for (const failure of ['preflight', 'postcheck', 'settlement', 'rss']) {
    const layers = createAddLayers(...fixture(), 17, 'allocate');
    if (failure === 'preflight') layers[0].a.data[8] = NaN;
    let samples = 0;
    await assert.rejects(measureSize(layers, 17, options, () => {
      if (failure === 'rss' && samples === 1) throw new Error('injected RSS guard');
      return { rss: 1 };
    }, {
      settle: async () => { if (failure === 'settlement') throw new Error('injected settlement failure'); },
      calibrateBatch: async () => assert.fail('fixed batches must not calibrate before failure'),
      measureBatch: (fn, iterations, retention) => {
        let ticks = 0;
        const sample = measureAddBatch(fn, iterations, retention, () => ticks++ * 2);
        samples += 1;
        if (failure === 'postcheck' && samples === options.rounds * 3) layers[0].a.data[8] = NaN;
        return sample;
      },
    }), failure === 'preflight' || failure === 'postcheck' ? /incorrect element 8/ : /injected/);
    assert.equal(samples, { preflight: 0, postcheck: options.rounds * 3, settlement: 0, rss: 1 }[failure]);
  }
});

test('shared output is poisoned before every layer so no-op and partial writers fail', () => {
  for (const allocation of ['both', 'preallocate']) {
    for (const brokenLayer of ['experimental', 'raw']) {
      for (const partial of [false, true]) {
        const layers = createAddLayers(...fixture(), 17, allocation);
        const broken = layers.find((layer) => layer.name === brokenLayer);
        // First validate a fully correct shared fixture, as post-timing checks do.
        validateAddLayers(layers, 17, allocation);
        broken.into = () => {
          if (partial) broken.out.data[0] = 0;
          return broken.out;
        };
        assert.throws(() => validateAddLayers(layers, 17, allocation), /incorrect element/);
      }
    }
  }
});

test('single-contract runs skip unselected fixture creation, validation, calibration and samples', async () => {
  for (const allocation of ['allocate', 'preallocate']) {
    const api = fixture();
    const unexpected = () => { throw new Error(`unselected work executed in ${allocation} run`); };
    if (allocation === 'preallocate') {
      api[0].arange = unexpected;
      api[1].add = unexpected;
      api[2].__rawAdd = unexpected;
    } else {
      api[1].zeros = unexpected;
      api[1].addInto = unexpected;
      api[2].__rawAddInto = unexpected;
    }
    const options = parseAddLayerArgs(['--size', '17', '--allocation', allocation]);
    const layers = createAddLayers(...api, 17, allocation);
    let calibrations = 0;
    let checks = 0;
    const result = await measureSize(layers, 17, options, () => ({ rss: ++checks }), {
      settle: async () => {},
      calibrateBatch: async (fn, cap) => {
        calibrations += 1;
        assert.equal(cap, allocation === 'allocate' ? 256 : 500000);
        fn();
        return 2;
      },
      measureBatch: (fn, iterations, retention) => {
        assert.equal(retention === 'caller-owned-output', allocation === 'preallocate');
        for (let index = 0; index < iterations; index += 1) fn();
        return { iterations, elapsedMs: 2, hz: 1000 };
      },
    });
    assert.equal(calibrations, 1);
    assert.equal(result.correctnessPassed, true);
    assert.ok(checks > result.samples.length);
    assert.ok(result.samples.every((sample) => sample.allocation === allocation));
    assert.ok(result.summaries.every((summary) => summary.allocation === allocation));
    assert.equal(result.samples.length, allocation === 'allocate' ? 36 : 12);
    assert.equal(result.allocatingIterationCap, allocation === 'allocate' ? 256 : null);
    assert.equal(result.allocatingBatchPayloadBytes, allocation === 'allocate' ? 2 * 17 * 8 : null);
    assert.deepEqual(layers.map((layer) => layer.name), allocation === 'allocate'
      ? ['stable', 'experimental', 'raw'] : ['experimental', 'raw']);
  }
});

test('package selection is singleton and preserves paths as data, with no runtime work in help', () => {
  const path = 'snapshot with spaces & punctuation';
  assert.equal(parseAddLayerArgs(['--package-root', path]).packageRoot, path);
  for (const args of [
    ['--package-root'], ['--package-root', '--help'], ['--package-root', ''], ['--package-root', '   '],
    ['--package-root', path, '--package-root', path], ['--package-root', path, '--package-root', 'other'],
  ]) assert.throws(() => parseAddLayerArgs(args));
  const root = mkdtempSync(join(tmpdir(), 'ndarx-layer-help-'));
  const output = join(root, 'report.json');
  try {
    const run = spawnSync(process.execPath, [fileURLToPath(new URL('./add-layers.mjs', import.meta.url)),
      '--help', '--package-root', path, '--output', output], {
      cwd: root, encoding: 'utf8', windowsHide: true, timeout: 15000,
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /--package-root/);
    assert.match(run.stdout, /--allocation/);
    assert.equal(existsSync(output), false);
    assert.equal(existsSync(`${output}.in-progress.json`), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

function packageFixture(root) {
  mkdirSync(join(root, 'dist'), { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'ndarx', version: 'test-snapshot' }));
  writeFileSync(join(root, 'index.js'), 'module.exports = {};\n');
  for (const name of ['index.js', 'experimental.js', 'loader.js']) {
    writeFileSync(join(root, 'dist', name), `module.exports = { name: '${name}' };\n`);
  }
  writeFileSync(join(root, 'native.node'), 'selected native bytes');
  return root;
}

test('selected package owns provenance while checkout revision labels only the benchmark runner', () => {
  const root = mkdtempSync(join(tmpdir(), 'ndarx-layer-source-'));
  try {
    const selected = packageFixture(join(root, 'snapshot'));
    const source = resolveAddLayerPackage(selected);
    assert.equal(source.root, resolve(selected));
    assert.equal(existsSync(join(selected, 'wasm-dist')), false, 'native-only packages need no Wasm');
    const runtime = { native: { sourceRevision: 'snapshot-identity' } };
    const captured = captureAddLayerSource(source, [join(selected, 'native.node')], runtime);
    assert.equal(captured.packageRoot, source.root);
    assert.deepEqual(captured.packageMetadata, { name: 'ndarx', version: 'test-snapshot' });
    assert.equal(captured.runtime, runtime);
    assert.equal(captured.nativeArtifact.path, join(selected, 'native.node'));
    assert.equal(captured.nativeArtifact.sha256, createHash('sha256').update('selected native bytes').digest('hex'));
    assert.equal(captured.javascriptClosure.fileCount, 3);
    assert.equal(captured.packageLoaderArtifact.path, join(selected, 'index.js'));
    assert.equal(captured.packageManifestArtifact.path, join(selected, 'package.json'));
    writeFileSync(join(selected, 'index.js'), 'module.exports = { changedLoader: true };\n');
    const changedLoader = captureAddLayerSource(source, [join(selected, 'native.node')], runtime);
    assert.notEqual(changedLoader.packageLoaderArtifact.sha256, captured.packageLoaderArtifact.sha256);
    assert.deepEqual(changedLoader.javascriptClosure, captured.javascriptClosure);
    assert.deepEqual(changedLoader.nativeArtifact, captured.nativeArtifact);
    assert.equal(Object.hasOwn(captured, 'revision'), false);
    assert.equal(Object.hasOwn(captured, 'dirty'), false);
    assert.equal(captured.benchmarkCheckout.root, fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, ''));
    assert.ok(Object.hasOwn(captured.benchmarkCheckout, 'revision'));
    assert.ok(Object.hasOwn(captured.benchmarkCheckout, 'dirty'));
    for (const nativePaths of [[], [join(selected, 'native.node'), join(selected, 'native.node')]]) {
      assert.throws(() => captureAddLayerSource(source, nativePaths, runtime), /exactly one/);
    }
    const outside = join(root, 'outside.node');
    writeFileSync(outside, 'outside bytes');
    assert.throws(() => captureAddLayerSource(source, [outside], runtime), /must remain below/);
    const linked = join(selected, 'external');
    const external = join(root, 'external');
    mkdirSync(external);
    writeFileSync(join(external, 'native.node'), 'external bytes');
    symlinkSync(external, linked, process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => captureAddLayerSource(source, [join(linked, 'native.node')], runtime), /must resolve below/);
    rmSync(linked);
    rmSync(join(selected, 'dist', 'loader.js'));
    assert.throws(() => resolveAddLayerPackage(selected), /missing regular file/);
    mkdirSync(join(selected, 'dist', 'loader.js'));
    assert.throws(() => resolveAddLayerPackage(selected), /missing regular file/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('caller-relative package failure leaves a failed attempt, never a success report', () => {
  const root = mkdtempSync(join(tmpdir(), 'ndarx-layer-output-'));
  const output = join(root, 'report.json');
  try {
    const run = spawnSync(process.execPath, ['--expose-gc', fileURLToPath(new URL('./add-layers.mjs', import.meta.url)),
      '--package-root', 'missing snapshot', '--output', output], {
      cwd: root, encoding: 'utf8', windowsHide: true, timeout: 15000,
    });
    assert.notEqual(run.status, 0);
    assert.equal(existsSync(output), false);
    const marker = JSON.parse(readFileSync(`${output}.in-progress.json`, 'utf8'));
    assert.equal(marker.state, 'failed');
    assert.ok(marker.error.includes(join(root, 'missing snapshot')));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('contracts and their layers each visit every timing position equally', () => {
  for (const count of [1, 2, 3]) {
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

test('placement observer sees all retained outputs after the timing interval', () => {
  const events = [];
  let tick = 0;
  const sample = measureAddBatch(() => {
    const output = { id: events.length };
    events.push('add');
    return output;
  }, 3, 'batch', () => { events.push('clock'); return tick++ * 2; }, (outputs) => {
    events.push('observe');
    assert.equal(outputs.length, 3);
    assert.ok(outputs.every(Boolean));
    return outputs.map((output) => output.id);
  });
  assert.deepEqual(events, ['clock', 'add', 'add', 'add', 'clock', 'observe']);
  assert.deepEqual(sample.placement, [1, 2, 3]);
  assert.equal(sample.elapsedMs, 2);
  assert.throws(() => measureAddBatch(() => ({}), 1, 'batch', () => tick++, () => {
    throw new Error('probe failure');
  }), /probe failure/);
});

test('placement collection covers every timed output in every Add layer', async () => {
  const options = parseAddLayerArgs([...fixedBatchArgs, '--batch', '2', '--size', '17', '--placement']);
  const [stable, experimental, raw] = fixture();
  let probes = 0;
  const result = await measureSize(createAddLayers(stable, experimental, raw, 17, 'allocate'),
    17, options, () => ({ rss: 1 }), {
      settle: async () => {},
      placementProbe: (a, b, output) => {
        assert.equal(output.data.length, 17);
        assert.equal(a.data.length, b.data.length);
        return { diagnostic: probes++ };
      },
    });
  assert.equal(result.samples.length, 18);
  assert.equal(probes, 36);
  assert.ok(result.samples.every((sample) => sample.placement.length === 2));
});
