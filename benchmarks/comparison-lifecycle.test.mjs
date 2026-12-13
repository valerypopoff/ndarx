import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  calibrateComparisonIterations, createComparisonLifecycle, comparisonMemory, COMPARISON_MAX_RSS_GROWTH_BYTES,
} from './comparison-lifecycle.mjs';

test('the coordinator charges the largest whole child RSS against its own baseline, including the first child', () => {
  const coordinator = { initialRssBytes: 100, maximumObservedRssBytes: 120 };
  const limit = COMPARISON_MAX_RSS_GROWTH_BYTES;
  const small = { id: 'small', maximumObservedRssBytes: 100 };
  const large = { id: 'large', maximumObservedRssBytes: limit - 20 };
  assert.equal(comparisonMemory(coordinator, [small]).maximumObservedRssGrowthBytes, 20);
  assert.equal(comparisonMemory(coordinator, [large, small]).maximumObservedRssGrowthBytes, limit);
  assert.equal(comparisonMemory(coordinator, [small, large]).maximumObservedRssGrowthBytes, limit);
  large.maximumObservedRssBytes++;
  assert.throws(() => comparisonMemory(coordinator, [large], true), /large: combined comparison RSS growth/);
  assert.throws(() => comparisonMemory(coordinator, [small, large]), /exceeded/);
});

function fixture({ maximumRssGrowthBytes = 1000 } = {}) {
  const events = [];
  let rss = 1000;
  let clock = 0;
  let timed = false;
  const lifecycle = createComparisonLifecycle({
    clearSink() { assert.equal(timed, false); events.push('clear'); },
    gc() { assert.equal(timed, false); events.push('gc'); },
    async turn() { assert.equal(timed, false); events.push('turn'); },
    rss() { assert.equal(timed, false, 'RSS sampling belongs outside timing'); events.push('rss'); return rss; },
    now() { events.push(timed ? 'stop' : 'start'); timed = !timed; return clock; },
    maximumRssGrowthBytes,
  });
  return { lifecycle, events, advance: (ms) => { clock += ms; }, setRss: (value) => { rss = value; } };
}

const drainEvents = ['clear', ...Array.from({ length: 4 }, () => ['gc', 'turn']).flat(), 'rss'];

test('warmup and every timed sample drain finalizers before allocation without charging GC/RSS to timing', async () => {
  const { lifecycle, events, advance } = fixture();
  assert.deepEqual(events.splice(0), ['rss']);
  await lifecycle.warmup(() => events.push('warmup'));
  assert.deepEqual(events.splice(0), [...drainEvents, 'rss', 'warmup', 'rss']);
  for (let round = 0; round < 3; round += 1) {
    assert.equal(await lifecycle.measure(() => { events.push('work'); advance(2); }), 2);
    assert.deepEqual(events.splice(0), [...drainEvents, 'rss', 'start', 'work', 'stop', 'rss']);
  }
  await lifecycle.drain();
  assert.deepEqual(events.splice(0), drainEvents);
});

test('every geometric probe gets an independent drain, including the final clipped probe', async () => {
  const { lifecycle, events, advance } = fixture();
  events.length = 0;
  const calls = [];
  const iterations = await calibrateComparisonIterations((count) => {
    calls.push(count); events.push(`probe:${count}`); advance(0.1);
  }, 150, 17, lifecycle);
  assert.equal(iterations, 17);
  assert.deepEqual(calls, [1, 4, 16, 17]);
  assert.deepEqual(events, calls.flatMap((count) => [...drainEvents, 'rss', 'start', `probe:${count}`, 'stop', 'rss']));
});

test('calibration stops on its timing target without exceeding the allocation cap', async () => {
  const { lifecycle, advance } = fixture();
  const calls = [];
  const iterations = await calibrateComparisonIterations((count) => {
    calls.push(count); advance(count);
  }, 10, 1000, lifecycle);
  assert.deepEqual(calls, [1, 4]);
  assert.equal(iterations, 10);
  for (const [target, cap] of [[0, 1], [1, 0], [Infinity, 1], [1, 1.5]]) {
    await assert.rejects(calibrateComparisonIterations(() => {}, target, cap, lifecycle), /must be positive/);
  }
});

test('zero-duration clocks preserve finite round rates and bounded calibration', async () => {
  const { lifecycle } = fixture();
  assert.equal(await lifecycle.measure(() => {}), 0.000001);
  assert.equal(await calibrateComparisonIterations(() => {}, 10, 17, lifecycle), 17);
});

test('RSS guard records observed high water and aborts before the next sample or after a growing batch', async () => {
  const { lifecycle, setRss, advance } = fixture({ maximumRssGrowthBytes: 100 });
  setRss(1050);
  await lifecycle.measure(() => advance(1));
  setRss(1001);
  assert.deepEqual(lifecycle.snapshot(), { initialRssBytes: 1000, maximumObservedRssBytes: 1050, maximumObservedRssGrowthBytes: 50 });
  setRss(1101);
  await assert.rejects(lifecycle.measure(() => assert.fail('over-budget memory must abort before more allocations')), /RSS growth 101 bytes exceeded/);

  const during = fixture({ maximumRssGrowthBytes: 100 });
  await assert.rejects(during.lifecycle.measure(() => {
    during.setRss(1101); during.advance(1);
  }), /RSS growth 101 bytes exceeded/);
});

test('invalid hooks, observed RSS and memory budgets fail closed', () => {
  const options = { clearSink() {}, gc() {}, turn: async () => {}, rss: () => 1, now: () => 0 };
  for (const key of ['clearSink', 'gc', 'turn', 'rss', 'now']) {
    assert.throws(() => createComparisonLifecycle({ ...options, [key]: null }), /must be a function/);
  }
  for (const value of [0, -1, Infinity, 1.5]) {
    assert.throws(() => createComparisonLifecycle({ ...options, rss: () => value }), /RSS observation/);
    assert.throws(() => createComparisonLifecycle({ ...options, maximumRssGrowthBytes: value }), /positive safe integer/);
  }
});

test('dependency-only producer mode still reaches Python discovery without exposed GC or native loading', () => {
  const producer = fileURLToPath(new URL('./comparison-report.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [producer, '--print-python-command', '--python-bin', 'ndarx-no-python-lifecycle-test'], {
    encoding: 'utf8', windowsHide: true, timeout: 15_000,
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /no usable Python interpreter/);
  assert.doesNotMatch(result.stderr, /exposed GC|lifecycle gc|native artifact/);
});
