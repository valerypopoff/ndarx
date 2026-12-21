import assert from 'node:assert/strict';
import test from 'node:test';
import * as np from 'ndarx';
import { filterFloat64Frame } from 'ndarx';
import { vibrationMonitor, vibrationNotch } from './signal.mjs';

test('private filter temporaries release on inverse errors without invalidating retained data', () => {
  for (const half of [true, false]) {
    const bins = half ? 3 : 4;
    const gain = np.ones([bins]);
    const invalid = np.array(Array(bins).fill(NaN));
    const samples = Float64Array.of(1, -2, 3, 4);
    const saved = filterFloat64Frame(samples, gain, half);
    for (let i = 0; i < 32; i++) {
      assert.throws(() => filterFloat64Frame(samples, invalid, half), /finite/);
      const next = filterFloat64Frame(samples, gain, half);
      next.fill(NaN);
      assert.deepEqual(saved, samples);
    }
    for (const x of [1e-300, 1e300]) {
      const frame = Float64Array.of(x, 0, -x, 0);
      assert.deepEqual(filterFloat64Frame(frame, gain, half), frame);
    }
    assert.deepEqual(np.toTypedArray(gain), new Float64Array(bins).fill(1));
    assert.throws(() => filterFloat64Frame(samples, np.ones([1]), half));
  }
});

test('reused real FFT workspace matches the composed transforms across changing frames', () => {
  for (const n of [1, 2, 3, 255, 4096, 257, 4096, 65536, 17]) {
    const bins = Math.floor(n / 2) + 1;
    const input = Float64Array.from({ length: n + 2 }, (_, i) => Math.sin(i * .3) + i % 3);
    const frame = input.subarray(1, n + 1);
    const original = input.slice();
    const held = [];
    for (const factor of [1, -2, 1e-200, 1e200, 0]) {
      const weights = Float64Array.from({ length: bins }, (_, i) => factor * Math.cos(i));
      const gain = np.fromFloat64Array(weights, [bins]);
      const z = np.rfft(np.fromFloat64Array(frame, [n]));
      const expected = np.toTypedArray(np.irfft({
        real: np.multiply(z.real, gain), imag: np.multiply(z.imag, gain),
      }, n));
      const actual = filterFloat64Frame(frame, gain);
      assert.deepEqual(actual, expected);
      assert.deepEqual(np.toTypedArray(gain), weights);
      const storage = new Float64Array(n + 2).fill(77);
      const dst = storage.subarray(1, n + 1);
      assert.equal(filterFloat64Frame(frame, gain, true, dst), dst);
      assert.deepEqual(dst, expected);
      assert.equal(storage[0], 77);
      assert.equal(storage[n + 1], 77);
      held.push([actual, expected]);
    }
    for (const [result, expected] of held) assert.deepEqual(result, expected);
    assert.deepEqual(input, original);
  }
});

test('real filter ignores shadowed span properties and recovers from overflow', () => {
  const x = Float64Array.of(999, 2, 2, 2, 2, 999).subarray(1, 5);
  Object.defineProperties(x, { length: { value: 1 }, byteOffset: { value: 0 } });
  assert.throws(() => filterFloat64Frame(x, np.array([Number.MAX_VALUE, 1, 1])), /finite/);
  const y = filterFloat64Frame(x, np.ones([3]));
  assert.deepEqual(y, Float64Array.of(2, 2, 2, 2));
  assert.deepEqual(structuredClone(y, {transfer: [y.buffer]}), Float64Array.of(2, 2, 2, 2));
  assert.equal(y.byteLength, 0);
});

test('streaming filter validates storage and preserves the destination on failure', () => {
  const frame = Float64Array.of(2, 2, 2, 2);
  const dst = new Float64Array(4).fill(77);
  const gain = np.ones([3]);
  for (const bad of [frame, frame.subarray(), new Float32Array(4), new Float64Array(5),
    new Float64Array(new SharedArrayBuffer(32))]) {
    assert.throws(() => filterFloat64Frame(frame, gain, true, bad), /destination/);
  }
  for (const value of [NaN, Infinity, Number.MAX_VALUE]) {
    assert.throws(() => filterFloat64Frame(frame, np.array([value, 1, 1]), true, dst), /finite/);
    assert.deepEqual([...dst], [77,77,77,77]);
  }
  for (const scale of [1, 1e-300, 1e300, 1]) {
    const input = frame.map(x => x * scale);
    for (const half of [true, false]) {
      assert.equal(filterFloat64Frame(input, half ? gain : np.ones([4]), half, dst), dst);
      assert.deepEqual(dst, input);
    }
  }
});

test('notch removes mains interference without changing the other tones or DC', () => {
  for (const n of [255, 4096]) {
    const clean = Float64Array.from({ length: n }, (_, t) =>
      9.81 + 0.25 * Math.sin(2 * Math.PI * 17 * t / n + 0.3) + 0.5 * Math.cos(2 * Math.PI * 87 * t / n));
    const noisy = clean.map((x, t) => x + 2 * Math.sin(2 * Math.PI * 50 * t / n + 0.8));
    const saved = noisy.slice();
    const notch = vibrationNotch(n, n, 49, 51);
    const y = notch.run(noisy);
    const reference = vibrationNotch(n, n, 49, 51, 'full').run(noisy);
    assert.deepEqual(noisy, saved);
    assert.equal(notch.setupBytes, (Math.floor(n / 2) + 1) * 8);
    for (let i = 0; i < n; i++) {
      assert.ok(Math.abs(y[i] - clean[i]) < 1e-12);
      assert.ok(Math.abs(y[i] - reference[i]) < 1e-12);
    }
    assert.throws(() => notch.run(noisy.fill(NaN)), /finite/);
    assert.deepEqual(notch.run(saved), y);
    assert.deepEqual(notch.run(new Float64Array(n)), new Float64Array(n));
    assert.deepEqual(notch.run(saved), y);
  }
  assert.throws(() => vibrationNotch(64, 640, 51, 52), /no frequency/);
});

test('full vibration spectrum resolves two tones and reconstructs the original frame', () => {
  for (const n of [255, 4096]) {
    const last = Math.floor((n - 1) / 2);
    const samples = Float64Array.from({ length: n }, (_, t) =>
      9.81 + 0.25 * Math.sin(2 * Math.PI * 15 * t / n) + 1.5 * Math.cos(2 * Math.PI * 97 * t / n));
    const monitor = vibrationMonitor(n, 4 * n, 1, last);
    assert.equal(monitor.setup.importBytes, 0);
    const result = monitor.run(samples);
    const full = vibrationMonitor(n, 4 * n, 1, last, 'full').run(samples);
    assert.deepEqual(result.amplitudes, full.amplitudes);
    assert.equal(result.hz, 388);
    assert.equal(result.copies.importBytes, n * 8);
    assert.equal(result.copies.exportBytes, last * 16);
    for (let k = 1; k <= last; k++) {
      const expected = k === 97 ? 1.5 : k === 15 ? 0.25 : 0;
      assert.ok(Math.abs(result.amplitudes[k - 1] - expected) < 1e-12);
    }
    const z = np.ifft(np.fft(np.fromFloat64Array(samples, [n])));
    const real = np.toTypedArray(z.real);
    const imag = np.toTypedArray(z.imag);
    for (let t = 0; t < n; t++) {
      assert.ok(Math.abs(real[t] - samples[t]) < 1e-12 && Math.abs(imag[t]) < 1e-12);
    }
    result.amplitudes.fill(0);
    assert.throws(() => monitor.run(new Float64Array(n).fill(9.81)), /no AC/);
    assert.equal(monitor.run(samples).bin, 97);
  }
});

test('FFT and projection agree on offset bands, ties and extreme readings', () => {
  for (const method of ['bank', 'fft']) {
    const monitor = vibrationMonitor(75, 300, 2, 12, method);
    const frame = Float64Array.from({ length: 75 }, (_, t) =>
      20 + 2 * Math.cos(2 * Math.PI * 5 * t / 75) + 2 * Math.sin(2 * Math.PI * 10 * t / 75));
    assert.equal(monitor.run(frame).bin, 5);
    assert.throws(() => monitor.run(frame.fill(NaN)), /finite/);
    for (const a of [Number.MAX_VALUE, Number.MIN_VALUE, 1]) {
      const result = vibrationMonitor(4, 100, 1, 1, method).run(Float64Array.of(a, 0, -a, 0));
      assert.equal(result.amplitudes[0], a);
    }
  }
});
