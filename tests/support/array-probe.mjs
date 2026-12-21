// This verifier lives in the checkout. Only the application uses the installed package.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate as turn } from 'node:timers/promises';
import { checkSignal, checkImage, checkModel } from './array-reference.mjs';

const task = process.argv[2];
assert.ok(['signal', 'image', 'regression'].includes(task));
assert.equal(global.gc, undefined);
const load = name => import(pathToFileURL(resolve('array-apps', name + '.mjs')));
const { signalFrame, testCard, powerReadings } = await load('samples');
const { vibrationMonitor, colorCorrector, fitPowerModel } = await load(task);

function prepare() {
  if (task === 'signal') {
    const samples = signalFrame();
    return { inputs: [samples], args: [samples], setup: () => vibrationMonitor(255, 1020, 8, 32),
      bytes: [102000, 2040, 400], verify: result => checkSignal(samples, result),
      reject: plan => assert.throws(() => plan.run(new Float64Array(255).fill(NaN)), /finite/) };
  }
  if (task === 'image') {
    const card = testCard();
    const { pixels, width, height } = card;
    return { inputs: [new Uint8Array(pixels.buffer)], args: [pixels, width, height], setup: () => colorCorrector(),
      bytes: [36, 43200, 43200], verify: result => checkImage(card, result),
      reject: plan => assert.throws(() => plan.run(pixels, width + 1, height), /dimensions/) };
  }
  const inputs = powerReadings();
  return { inputs, args: inputs.slice(2), setup: () => fitPowerModel(inputs[0], inputs[1]),
    bytes: [8192, 1024, 1024], verify: result => checkModel(inputs, result),
    reject: plan => assert.throws(() => plan.run(inputs[2], new Float64Array(128).fill(Infinity)), /finite/) };
}

const { inputs, args, setup, bytes, verify, reject } = prepare();
const digest = () => inputs.map(v => createHash('sha256').update(v).digest('hex'));
const original = digest();
const start = performance.now();
const plan = setup();
const setupMs = performance.now() - start;
const runs = [];
for (let i = 0; i < 3; i++) {
  if (i === 1) reject(plan);
  const before = performance.now();
  const result = plan.run(...args);
  const done = performance.now();
  const { importMs, exportMs, importBytes, exportBytes } = result.copies;
  assert.deepEqual([plan.setup.importBytes, importBytes, exportBytes], bytes);
  verify(result);
  assert.deepEqual(digest(), original);
  const verifyMs = performance.now() - done;
  await turn();
  runs.push({ ...result.copies, elapsedMs: done - before, computeMs: done - before - importMs - exportMs,
    verifyMs, rss: process.memoryUsage.rss() });
}
const peak = process.resourceUsage().maxRSS * 1024;
const growth = runs.at(-1).rss - runs[0].rss;
assert.ok(peak < 1024 ** 3 && growth < 128 * 1024 ** 2);
console.log(JSON.stringify({ task, original, setupMs, setup: plan.setup, peak, growth, runs }));
