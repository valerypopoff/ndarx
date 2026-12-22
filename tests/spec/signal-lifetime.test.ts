import { expect, it, vi } from 'vitest';
import * as np from '../../js/index.js';
import * as loader from '../../js/loader.js';
import { vibrationMonitor } from '../../examples/array-apps/signal.mjs';

// Use the same source facade as the release spy, even with a prebuilt dist/.
vi.mock('ndarx', () => import('../../js/index.js'));

it('releases private signal arrays at the frame boundary, including rejected frames', () => {
  const n = 4096;
  const frame = Float64Array.from({ length: n }, (_, t) => 9 + Math.cos(2 * Math.PI * 17 * t / n));
  const saved = frame.slice();
  const flat = new Float64Array(n).fill(9);
  const release = vi.spyOn(loader, 'releasePrivateTemporary');
  try {
    for (const [method, bins, handles] of [
      ['auto', 64, 5], ['auto', 2047, 5], ['full', 64, 5], ['bank', 32, 4],
    ] as const) {
      const monitor = vibrationMonitor(n, n, 1, bins, method);
      // The two FFT paths own an input, two components and two views.
      // Projection owns four arrays and borrows its reusable coefficient bank.
      const checkCleanup = () => {
        if (np.tier === 'wasm') {
          expect(release).toHaveBeenCalledTimes(handles);
          expect(new Set(release.mock.calls.map(([a]) => a)).size).toBe(handles);
        }
        release.mockClear();
      };
      release.mockClear();
      const first = monitor.run(frame);
      checkCleanup();
      expect(first.bin).toBe(17);
      expect(first.amplitudes[16]).toBeCloseTo(1, 12);
      const retained = first.amplitudes.slice();
      expect(() => monitor.run(flat)).toThrow(/no AC signal/);
      checkCleanup();
      const recovered = monitor.run(frame);
      checkCleanup();
      expect(recovered.amplitudes).toEqual(retained);
      recovered.amplitudes.fill(NaN);
      expect(first.amplitudes).toEqual(retained);
      expect(frame).toEqual(saved);
    }
  } finally {
    release.mockRestore();
  }
});

it('keeps full FFT components independent of scope cleanup and rejects foreign handles', () => {
  const original = np.array([0, 1, 0, -1]);
  let stale!: np.ScopedFloat64;
  const saved = np.withFloat64Scope(s => {
    const z = s.fft(s.borrow(original));
    stale = z.imag;
    expect(() => np.withFloat64Scope(other => other.fft(z.real))).toThrow(/this Float64 scope/);
    return { real: s.read(z.real), imag: s.keep(z.imag) };
  });
  expect(() => np.withFloat64Scope(s => s.fft(stale))).toThrow(/this Float64 scope/);
  expect(() => np.withFloat64Scope(s => s.fft(s.from(Float64Array.of(1e308, 1e308), [2])))).toThrow(/overflow/);
  expect(saved.real).toEqual(np.toTypedArray(np.fft(original).real));
  expect(saved.imag.tolist()).toEqual([0, -2, 0, 2]);
  expect(original.tolist()).toEqual([0, 1, 0, -1]);
});
