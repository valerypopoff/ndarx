import * as np from 'ndarx';
import { filterFloat64Frame } from 'ndarx';
import { checkLength, scaleExponent, transfers, vector } from './arrays.mjs';

// Calibrated, gravity-removed acceleration triples in sample order.
// The norm of the three axis RMS values is the RMS resultant.
export function vibrationLevels(samples) {
  if (!(samples instanceof Float64Array) || !samples.length || samples.length % 3) {
    throw new TypeError('expected nonempty interleaved Float64 acceleration triples');
  }
  const axes = np.rmsColumns(samples, 3);
  const resultant = np.norm(axes);
  if (!Number.isFinite(resultant)) throw new RangeError('non-finite vibration level');
  return { axes, resultant };
}

// A block filter for periodic records. Remove an inclusive frequency band
// from both quadratures. The full-spectrum control also masks its mirror.
export function vibrationNotch(length, sampleRate, lowHz, highHz, method = 'real') {
  if (!Number.isSafeInteger(length) || length < 3 || length > 4096 ||
      ![sampleRate, lowHz, highHz].every(Number.isFinite) ||
      !(0 < lowHz && lowHz <= highHz && highHz < sampleRate / 2) ||
      !['real', 'full'].includes(method)) throw new RangeError('invalid notch configuration');
  const oneSided = method === 'real';
  const bins = oneSided ? Math.floor(length / 2) + 1 : length;
  const response = new Float64Array(bins).fill(1);
  let removed = 0;
  for (let k = 1; k < bins; k++) {
    const hz = Math.min(k, length - k) / length * sampleRate;
    if (hz >= lowHz && hz <= highHz) {
      response[k] = 0;
      removed++;
    }
  }
  if (!removed) throw new RangeError('no frequency bins inside notch');
  const gain = np.fromFloat64Array(response, [bins]);
  function run(samples, destination) {
    checkLength(samples, length);
    return filterFloat64Frame(samples, gain, oneSided, destination);
  }
  return { run, setupBytes: gain.nbytes };
}

// Exclude DC and Nyquist, whose one-sided amplitude convention differs.
export function vibrationMonitor(length, sampleRate, firstBin, lastBin, method = 'auto') {
  const bins = lastBin - firstBin + 1;
  if (![length, firstBin, lastBin].every(Number.isSafeInteger) || length > 4096 ||
      !(sampleRate > 0 && Number.isFinite(sampleRate)) || firstBin < 1 ||
      lastBin >= length / 2 || bins < 1 || !['auto', 'bank', 'fft', 'full'].includes(method) ||
      (method === 'bank' && bins > 64)) {
    throw new RangeError('invalid frequency band or frame length');
  }
  const setup = transfers();
  const useFFT = method === 'fft' || method === 'full' || (method === 'auto' && (bins > 64 || (length === 4096 && bins === 64)));
  const project = useFFT ? spectrum(length, firstBin, bins, method === 'full')
    : projection(length, firstBin, bins, setup);
  function measure(samples, scope) {
    const scale = 2 ** scaleExponent(vector(samples, length));
    const io = transfers(scope);
    const origin = samples[0] / scale;
    const { amplitudes, span, peak } = project(samples, scale, origin, io, scope);
    if (peak <= 1e-12 * span) throw new RangeError('no AC signal in band');
    const winner = amplitudes.findIndex(value => peak - value <= peak * 1e-12);
    if (scale !== 1) {
      for (let j = 0; j < bins; j++) amplitudes[j] *= scale;
      if (amplitudes[winner] === 0) throw new RangeError('peak amplitude underflow');
    }
    vector(amplitudes, bins);
    const bin = firstBin + winner;
    return { bin, hz: bin / length * sampleRate, amplitudes, copies: io.counts };
  }
  // Release the frame, coefficients and views together on success or failure.
  // Only the independent JS amplitudes escape. The projection bank spans frames.
  const run = np.tier === 'wasm'
    ? samples => np.withFloat64Scope(s => measure(samples, s))
    : samples => measure(samples);
  return { run, setup: setup.counts };
}

function spectrum(length, firstBin, bins, full) {
  const centered = new Float64Array(length);
  const band = `${firstBin}:${firstBin + bins}`;
  return (samples, scale, origin, io, scope) => {
    let sum = 0, span = 0;
    for (let t = 0; t < length; t++) {
      centered[t] = samples[t] / scale - origin;
      sum += centered[t];
      span = Math.max(span, Math.abs(centered[t]));
    }
    const mean = sum / length;
    for (let t = 0; t < length; t++) centered[t] -= mean;
    const ops = scope ?? np;
    const input = io.load(centered, [length]);
    const { real, imag } = full ? ops.fft(input) : ops.rfft(input);
    const readBand = part => io.read(scope ? scope.slice(part, band) : part.getItem(band), [bins]);
    // Reuse the owned real export as the amplitude result.
    const amplitudes = readBand(real);
    const imaginary = readBand(imag);
    let peak = 0;
    for (let j = 0; j < bins; j++) {
      amplitudes[j] = Math.hypot(amplitudes[j] / length, imaginary[j] / length) * 2;
      peak = Math.max(peak, amplitudes[j]);
    }
    return { amplitudes, span, peak };
  };
}

function projection(length, firstBin, bins, setup) {
  const basis = new Float64Array(length * 2 * bins);
  for (let t = 0; t < length; t++) {
    for (let j = 0; j < bins; j++) {
      const angle = 2 * Math.PI * (firstBin + j) * t / length;
      const i = 2 * (t * bins + j);
      basis[i] = Math.cos(angle);
      basis[i + 1] = Math.sin(angle);
    }
  }
  const bank = setup.load(basis, [length, 2 * bins]);
  return (samples, scale, origin, io, scope) => {
    const ops = scope ?? np;
    const frame = io.load(samples, [1, length]);
    const shifted = ops.subtract(scale === 1 ? frame : ops.divide(frame, scale), origin);
    const centered = ops.subtract(shifted, ops.mean(shifted));
    const coefficients = io.read(ops.matmul(centered, scope ? scope.borrow(bank) : bank), [1, 2 * bins]);
    const amplitudes = new Float64Array(bins);
    for (let j = 0; j < bins; j++) {
      amplitudes[j] = Math.hypot(coefficients[2 * j] / length, coefficients[2 * j + 1] / length) * 2;
    }
    let span = 0;
    for (const sample of samples) span = Math.max(span, Math.abs(sample / scale - origin));
    return { amplitudes, span, peak: Math.max(...amplitudes) };
  };
}
