// Extra workload kept separate from the unchanged 300-job soak.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';

const [, , consumer, dtype, ...args] = process.argv;
const trace = args.at(-1) === '--trace';
if (trace) args.pop();
const duration = ['--extended', '--sustained'].includes(args.at(-1)) ? args.pop() : undefined;
const [option, rowArg, outputArg] = args;
const custom = option === '--shape';
assert.ok(consumer && ['float32', 'float64'].includes(dtype) && (custom
  ? args.length === 3 && Number.isSafeInteger(+rowArg) && +rowArg >= 4 && +rowArg <= 1_000_000 &&
    +rowArg % 4 === 0 && [2, 8, 11, 16, 32].includes(+outputArg)
  : args.length <= 1 && [undefined, '--narrow', '--boundary', '--tail'].includes(option)),
  'Usage: node worker-normalization-recovery.mjs <consumer> float32|float64 [--narrow|--boundary|--tail|--shape <rows> <2|8|11|16|32>] [--extended|--sustained] [--trace]');
const summaries = duration === '--sustained' ? 100 : duration === '--extended' ? 20 : 4;
assert.equal(global.gc, undefined);
const app = file => pathToFileURL(resolve(consumer, 'batch-preprocessing', file));
const { BatchClient } = await import(app('client.mjs'));
const { generateRequest, arrayType } = await import(app('contract.mjs'));
const Type = arrayType(dtype);
const hash = (...arrays) => {
  const digest = createHash('sha256');
  for (const array of arrays) digest.update(array);
  return digest.digest('hex');
};
// Preserve the original full-output boundary and its four-row tail for
// historical comparisons. Use --shape to probe the summary cutoff.
const boundary = 4 * 1024 ** 2 / (2 * (8 + 8) * Type.BYTES_PER_ELEMENT);
const summaryRows = custom ? +rowArg : option === '--boundary' ? boundary : option === '--tail' ? boundary + 4 : 1_000_000;
const outputs = custom ? +outputArg : option === '--narrow' ? 2 : 8;
const request = generateRequest(summaryRows, 8, outputs, 'summary', dtype);
const original = hash(request.values, request.weights);
// The generator repeats four equally frequent rows. Compute the projected
// population directly, independent of ndarx's centering and reductions.
const pattern = Array.from({ length: 4 * outputs }, (_, index) => {
  let score = 0;
  for (let column = 0; column < 8; column++) {
    const centered = [-3, -1, 1, 3][(Math.floor(index / outputs) + column) % 4];
    score += centered / Math.sqrt(5) * request.weights[column * outputs + index % outputs];
  }
  return score;
});
function check(actual, expected) {
  const tolerance = dtype === 'float32' ? 1e-6 + 1e-5 * Math.abs(expected) : 1e-10 * (1 + Math.abs(expected));
  if (!(Math.abs(actual - expected) <= tolerance)) assert.fail(`${actual} != ${expected}`);
}
const channel = trace && new MessageChannel();
const traces = [];
const workerFactory = trace ? generation => new Worker(new URL('./trace-summary-worker.mjs', import.meta.url), {
  workerData: { generation, expectedTier: 'native', consumer, summaries, port: channel.port2 },
  transferList: [channel.port2], execArgv: [],
}) : undefined;
const client = new BatchClient({ expectedTier: 'native', workerFactory });
let peak = process.memoryUsage.rss();
const sample = () => {
  const rss = process.memoryUsage.rss();
  peak = Math.max(peak, rss);
  if (peak >= 1024 ** 3) void client.close();
  return rss;
};
const timer = setInterval(sample, 20);
const digests = { summary: [], full: [] };

async function verify(mode, failure) {
  const valid = client.submit({ ...request, mode });
  if (failure) assert.equal(client.status.pending, 1);
  const [, result] = await Promise.all([failure, valid]);
  sample();
  assert.equal(client.status.generation, 1);
  assert.equal(client.status.pendingBytes, 0);
  assert.equal(result.explicitGc, false);
  if (mode === 'full') {
    for (let i = 0; i < result.values.length; i++) check(result.values[i], pattern[i % pattern.length]);
  } else {
    for (let i = 0; i < outputs; i++) {
      const column = [0, 1, 2, 3].map(row => pattern[row * outputs + i]);
      const mean = column.reduce((a, b) => a + b) / 4;
      check(result.mean[i], mean);
      check(result.std[i], Math.sqrt(column.reduce((sum, x) => sum + (x - mean) ** 2, 0) / 4));
      check(result.min[i], Math.min(...column));
      check(result.max[i], Math.max(...column));
    }
  }
  const arrays = mode === 'full' ? [result.values] : [result.mean, result.std, result.min, result.max];
  digests[mode].push(hash(...arrays));
  assert.equal(new Set(digests[mode]).size, 1, 'result changed after rejection');
  return result.stages.endToEndMs;
}

try {
  // Sample after draining the same queue and yielding once at each checkpoint.
  const summarySamples = [];
  const endToEndMs = [];
  for (let i = 1; i <= summaries; i++) {
    endToEndMs.push(await verify('summary'));
    if (trace) {
      // The worker posts the trace before the reply. Missing phase data
      // must fail, including when the installed worker predates tracing.
      const record = receiveMessageOnPort(channel.port1)?.message;
      assert.equal(record?.job, i, 'expected trace from instrumented worker');
      const phases = record.samples.map(s => s.phase);
      const streamed = phases.includes('weightsImported');
      const imported = phases.indexOf(streamed ? 'weightsImported' : 'imported');
      assert.equal(phases[0], 'received');
      assert.ok(imported > 0 && phases.slice(1, imported).every(p => p === 'columnGroup'));
      assert.equal(phases[imported + 1], 'statistics');
      assert.deepEqual(phases.slice(-2), ['scores', 'exported']);
      const groups = phases.indexOf('scoreGroup');
      if (groups !== -1) {
        const scorePhases = phases.slice(groups, -2);
        assert.ok(scorePhases.length >= 2 && scorePhases.every(phase => phase === 'scoreGroup'));
      }
      const blocks = phases.slice(imported + 2, groups === -1 ? -2 : groups);
      const cycle = streamed ? ['beforeBlock', 'blockImported', 'afterBlock'] : ['beforeBlock', 'afterBlock'];
      if (streamed) {
        assert.equal(dtype, 'float64');
        assert.ok(outputs <= request.features && imported > 1 && blocks.length > cycle.length);
      }
      assert.equal(blocks.length % cycle.length, 0);
      for (const [j, phase] of blocks.entries()) assert.equal(phase, cycle[j % cycle.length]);
      traces.push(record);
    }
    if (i % 4 === 0) {
      await turn();
      summarySamples.push({ jobs: i, rss: sample(), highWaterBytes: process.resourceUsage().maxRSS * 1024 });
    }
  }
  const summaryPeak = peak;
  // Short projections can finish between 20 ms samples. Read the process
  // high-water mark before later failure injection and full responses.
  const summaryHighWaterBytes = process.resourceUsage().maxRSS * 1024;
  let latency;
  if (duration === '--sustained') {
    const warm = summarySamples.find(sample => sample.jobs === 20);
    assert.ok(summaryHighWaterBytes < 1024 ** 3, 'summary peak reached 1 GiB');
    assert.ok(summarySamples.at(-1).rss - warm.rss < 128 * 1024 ** 2, 'summary RSS growth reached 128 MiB');
    // Match the memory window. Exclude warmup and subsequent recovery
    // calls. Keep all observations so slow jobs can be inspected in order.
    assert.ok(endToEndMs.every(ms => Number.isFinite(ms) && ms > 0));
    const sorted = endToEndMs.slice(warm.jobs).toSorted((a, b) => a - b);
    const mid = sorted.length / 2;
    const medianMs = (sorted[mid - 1] + sorted[mid]) / 2;
    const p95Ms = sorted[Math.ceil(sorted.length * 0.95) - 1];
    latency = { endToEndMs, warmupJobs: warm.jobs, medianMs, p95Ms, spreadMs: p95Ms - medianMs };
  }
  const constant = generateRequest(4, 2, 1, 'summary', dtype);
  constant.values.fill(1);
  await verify('summary', assert.rejects(client.submit(constant), /nonzero finite population scale/));
  await verify('full');
  // Only the final row overflows. One block has already been projected
  // before the failure in the second block.
  const rows = (4 * 1024 * 1024) / (2 * (3 + 5) * Type.BYTES_PER_ELEMENT) + 1;
  const values = new Type(rows * 3);
  values.set([1, 1, 1], values.length - 3);
  const weights = new Type(15);
  weights[0] = dtype === 'float32' ? 1e38 : 1e308;
  const bad = { rows, values, weights, features: 3, outputs: 5, mode: 'full', dtype };
  const before = hash(values, weights);
  await verify('full', assert.rejects(client.submit(bad), /projection must have finite/));
  await verify('full');
  assert.equal(hash(values, weights), before);
  assert.equal(hash(request.values, request.weights), original);
  sample();
  assert.ok(peak < 1024 ** 3);
  console.log(JSON.stringify({ node: process.version, dtype, summaryRows, outputs, original, digests, summarySamples, summaryPeak, summaryHighWaterBytes, peak,
    ...(trace && { traces }), latency, generation: client.status.generation, rejections: 2 }));
} finally {
  clearInterval(timer);
  if (trace) channel.port1.close();
  await client.close();
  assert.equal(client.status.terminationError, undefined);
}
