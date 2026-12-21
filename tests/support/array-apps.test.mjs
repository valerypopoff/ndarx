import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { checkSignal, checkImage, checkModel } from './array-reference.mjs';

test('scalar references reject corrupted results, swapped geometry and wrong dtypes', () => {
  const input = Float64Array.from({ length: 255 }, (_, i) => Math.sin(2 * Math.PI * 15 * i / 255));
  const spectrum = { bin: 15, hz: 60, amplitudes: new Float64Array(25) };
  spectrum.amplitudes[7] = 1;
  checkSignal(input, spectrum);
  spectrum.amplitudes[24] = 0.1;
  assert.throws(() => checkSignal(input, spectrum));
  const image = { width: 2, height: 1, pixels: Uint8Array.of(80, 16, 32, 0, 255, 0) };
  const corrected = { ...image, order: 'RGB', pixels: Uint8ClampedArray.of(88, 16, 33, 0, 255, 0) };
  checkImage(image, corrected);
  assert.throws(() => checkImage(image, { ...corrected, height: 2, width: 1 }));
  const model = { slope: 2, intercept: 1, predictions: Float64Array.of(5), residuals: Float64Array.of(1), rmse: 1 };
  const data = [[0, 1], [1, 3], [2], [6]];
  checkModel(data, model);
  assert.throws(() => checkModel(data, { ...model, residuals: Float32Array.of(1) }));
  assert.throws(() => checkModel(data, { ...model, slope: NaN }));
});

const consumer = process.env.NDARX_ARRAY_CONSUMER;
const installed = { skip: consumer ? false : 'requires local archive install' };
const load = name => import(pathToFileURL(resolve(consumer, 'array-apps', name + '.mjs')));

test('three-axis vibration levels preserve independent scales and recover after invalid data', installed, async () => {
  const { vibrationLevels } = await load('signal');
  const frame = Float64Array.of(3, -4, 0, -3, 4, 0);
  const report = vibrationLevels(frame);
  assert.deepEqual(report.axes, Float64Array.of(3, 4, 0));
  assert.equal(report.resultant, 5);
  frame[1] = NaN;
  assert.throws(() => vibrationLevels(frame), /non-finite/);
  assert.throws(() => vibrationLevels(frame.subarray(1)), /triples/);
  for (const a of [Number.MIN_VALUE, 1e-200, 1e200, Number.MAX_VALUE]) {
    assert.equal(vibrationLevels(Float64Array.of(a, 0, 0, -a, 0, 0)).resultant, a);
  }
  const mixed = vibrationLevels(Float64Array.of(1e200, 1e-200, 0, -1e200, 1e-200, 8));
  assert.deepEqual(mixed.axes, Float64Array.of(1e200, 1e-200, Math.sqrt(32)));
  assert.equal(mixed.resultant, 1e200);
  assert.deepEqual(report.axes, Float64Array.of(3, 4, 0));
});

test('one cycle in four samples retains its amplitude at Float64 extremes', installed, async () => {
  const { vibrationMonitor } = await load('signal');
  const monitor = vibrationMonitor(4, 100, 1, 1);
  for (const a of [Number.MAX_VALUE, Number.MIN_VALUE, 1]) {
    assert.throws(() => monitor.run(new Float64Array(4).fill(a)), /no AC/);
    const result = monitor.run(Float64Array.of(a, 0, -a, 0));
    assert.equal(result.hz, 25);
    assert.equal(result.amplitudes[0], a);
  }
});

test('signal bank removes DC and breaks tied peaks at the lower frequency', installed, async () => {
  const { vibrationMonitor } = await load('signal');
  const plan = vibrationMonitor(75, 300, 2, 12);
  assert.throws(() => plan.run(new Float64Array(75).fill(9.81)), /no AC/);
  assert.throws(() => plan.run(Float64Array.from({ length: 75 }, (_, i) =>
    Math.cos(2 * Math.PI * 15 * i / 75))), /no AC/);
  const samples = Float64Array.from({ length: 75 }, (_, i) =>
    20 + 2 * Math.cos(2 * Math.PI * 5 * i / 75) + 2 * Math.sin(2 * Math.PI * 10 * i / 75));
  const result = plan.run(samples);
  assert.equal(result.hz, 20);
  assert.ok(Math.abs(result.amplitudes[3] - 2) < 1e-12);
  assert.ok(Math.abs(result.amplitudes[8] - 2) < 1e-12);
  result.amplitudes.fill(0);
  assert.equal(plan.run(samples).bin, 5);
});

test('camera accepts an offset BGR patch and clamps RGB output without aliasing', installed, async () => {
  const { colorCorrector } = await load('image');
  const bytes = Buffer.from([99, 32, 16, 80, 255, 0, 255, 99]);
  const patch = bytes.subarray(1, 7);
  assert.throws(() => colorCorrector('RGBA'), /RGB/);
  const plan = colorCorrector('BGR');
  const output = plan.run(patch, 2, 1);
  assert.deepEqual([...output.pixels], [88, 16, 33, 255, 0, 255]);
  output.pixels.fill(0);
  assert.deepEqual([...bytes], [99, 32, 16, 80, 255, 0, 255, 99]);
});

test('camera preserves all red-green and blue-green input pairs', installed, async () => {
  const { colorCorrector } = await load('image');
  // Each corrected channel depends only on itself and green. Sweep both
  // pairs exhaustively, keeping red and blue distinct to detect swaps.
  const pixels = new Uint8Array(256 * 256 * 3);
  for (let i = 0; i < 65536; i++) {
    pixels[3 * i] = i & 255;
    pixels[3 * i + 1] = i >> 8;
    pixels[3 * i + 2] = 255 - (i & 255);
  }
  const result = colorCorrector().run(pixels, 256, 256);
  checkImage({ pixels, width: 256, height: 256 }, result);
  assert.equal(result.copies.exportBytes, pixels.byteLength);
  assert.equal(result.copies.importBytes, pixels.byteLength);
});

test('camera keeps offset BGR triples intact across an uneven block boundary', installed, async () => {
  const { colorCorrector } = await load('image');
  const count = 131073;
  const bytes = Buffer.alloc(count * 3 + 2, 99);
  const patch = bytes.subarray(1, -1);
  const expected = new Uint8Array(patch.length);
  for (let i = 0; i < count; i++) {
    patch.set([i & 255, 128, 255 - (i & 255)], i * 3);
    expected.set([255 - (i & 255), 128, i & 255], i * 3);
  }
  const result = colorCorrector('BGR').run(patch, count, 1);
  checkImage({ pixels: expected, width: count, height: 1 }, result);
  assert.equal(result.copies.exportBytes, patch.length);
  assert.equal(result.copies.importBytes, patch.length);
});

test('calibration rejects a constant predictor and scores held-out outliers at a large intercept', installed, async () => {
  const { fitPowerModel } = await load('regression');
  const f = Float64Array.of.bind(Float64Array);
  const base = 2 ** 50;
  assert.throws(() => fitPowerModel(f(3, 3), f(1, 2)), /predictor spread/);
  const x = f(-2, 0, 2), y = f(base - 3, base, base + 3);
  const plan = fitPowerModel(x, y);
  x.fill(NaN);
  y.fill(NaN);
  const report = plan.run(f(1, 4), f(base + 1.5, base + 16));
  assert.equal(report.slope, 1.5);
  assert.equal(report.intercept, base);
  assert.deepEqual(report.predictions, f(base + 1.5, base + 6));
  assert.deepEqual(report.residuals, f(0, 10));
  assert.equal(report.rmse, Math.sqrt(50));
});

test('calibration preserves extreme spreads and finite RMS errors', installed, async () => {
  const { fitPowerModel } = await load('regression');
  const f = Float64Array.of.bind(Float64Array);
  const zero = fitPowerModel(f(0, 1), f(0, 0));
  for (const a of [Number.MIN_VALUE, 1e-200, 1e200, Number.MAX_VALUE]) {
    const identity = fitPowerModel(f(-a, a), f(-a, a));
    const fit = identity.run(f(-a, 0, a), f(-a, 0, a));
    assert.equal(fit.slope, 1);
    assert.equal(fit.intercept, 0);
    assert.deepEqual(fit.predictions, f(-a, 0, a));
    assert.equal(fit.rmse, 0);
    assert.equal(zero.run(f(0, 1), f(-a, a)).rmse, a);
  }
  for (const a of [2 ** -700, 2 ** 700]) {
    const plan = fitPowerModel(f(0, a), f(0, 1));
    const result = plan.run(f(a / 2), f(0.5));
    assert.equal(result.slope, 1 / a);
    assert.equal(result.rmse, 0);
    assert.equal(zero.run(f(0, 0, 0, 0), f(0, a, 0, 0)).rmse, a / 2);
    const inverse = fitPowerModel(f(0, 1), f(0, a));
    assert.equal(inverse.run(f(0.5), f(a / 2)).slope, a);
  }
  const barely = 2 ** -520;
  assert.equal(zero.run(f(0, 1), f(barely, -barely)).rmse, barely);
  const high = 2 ** 511;
  assert.equal(zero.run(f(0, 1, 2, 3), f(high, high, high, high)).rmse, high);
  const large = fitPowerModel(f(0, 1), f(Number.MAX_VALUE, Number.MAX_VALUE));
  assert.throws(() => large.run(f(0), f(-Number.MAX_VALUE)), /non-finite residuals/);
  assert.equal(large.run(f(0), f(Number.MAX_VALUE)).rmse, 0);
});

test('full-size predictions and residuals survive recovery, resizing and later calls', installed, async () => {
  const { fitPowerModel } = await load('regression');
  const f = Float64Array.of.bind(Float64Array);
  const plan = fitPowerModel(f(0, 2), f(1, 5));
  const x = new Float64Array(100000).fill(3);
  const y = new Float64Array(100000).fill(9);
  const first = plan.run(x, y);
  assert.notEqual(first.predictions.buffer, first.residuals.buffer);
  const short = x.subarray(0, 65536);
  const shortY = y.subarray(0, short.length);
  const second = plan.run(short, shortY);
  assert.equal(second.predictions.length, short.length);
  assert.equal(second.residuals.length, short.length);
  assert.equal(second.rmse, 2);
  structuredClone(second.predictions.buffer, { transfer: [second.predictions.buffer] });
  if (second.residuals.buffer.resizable) second.residuals.buffer.resize(0);
  else second.residuals.fill(0);
  x[x.length - 1] = Number.MAX_VALUE;
  assert.throws(() => plan.run(x, y), /finite Float64/);
  x.fill(4);
  y[y.length - 1] = NaN;
  assert.throws(() => plan.run(x, y), /finite Float64/);
  y.fill(9);
  const recovered = plan.run(x, y);
  assert.equal(recovered.rmse, 0);
  assert.ok(recovered.predictions.every(v => v === 9));
  assert.ok(recovered.residuals.every(v => v === 0));
  assert.ok(first.predictions.every(v => v === 7));
  assert.ok(first.residuals.every(v => v === 2));
  assert.ok(x.every(v => v === 4) && y.every(v => v === 9));
});
