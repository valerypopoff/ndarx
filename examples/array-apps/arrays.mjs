import * as np from 'ndarx';

export function checkLength(values, length) {
  if (!(values instanceof Float64Array) || values.length !== length) {
    throw new RangeError('expected finite Float64 readings of the configured length');
  }
}

export function vector(values, length) {
  checkLength(values, length);
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(values[i]));
  if (!Number.isFinite(peak)) throw new RangeError('expected finite Float64 readings of the configured length');
  return peak;
}

// Leave room for centering, products and sums of up to 100,000 terms.
// Scaling by powers of two preserves the low bits of nearby readings.
export function scaleExponent(peak) {
  return peak > 0 && (peak < 2 ** -400 || peak > 2 ** 400)
    ? Math.min(1023, Math.floor(Math.log2(peak))) : 0;
}

// Count the payloads crossing the public array boundary, not internal
// allocations. A fresh counter belongs to each setup or request.
export function transfers(float64Scope) {
  const counts = { importBytes: 0, exportBytes: 0, importMs: 0, exportMs: 0 };
  function load(values, shape) {
    const start = performance.now();
    let array;
    if (float64Scope) array = float64Scope.from(values, shape);
    else if (values instanceof Uint8Array) array = np.fromUint8Array(values, shape, 'float32');
    else if (values instanceof Float32Array) array = np.fromFloat32Array(values, shape);
    else array = np.fromFloat64Array(values, shape);
    counts.importMs += performance.now() - start;
    counts.importBytes += values.byteLength;
    return array;
  }
  function read(array, shape, exportPixels = false, validate = vector) {
    // Scoped handles are opaque. Validate their exported type, length and values below.
    if (!float64Scope && (array.dtype !== (exportPixels ? 'float32' : 'float64') || array.shape.join() !== shape.join())) {
      throw new Error('unexpected numerical output');
    }
    const start = performance.now();
    const values = float64Scope ? float64Scope.read(array)
      : exportPixels ? np.toUint8ClampedArray(array) : np.toTypedArray(array);
    counts.exportMs += performance.now() - start;
    counts.exportBytes += values.byteLength;
    const size = shape.reduce((a, b) => a * b, 1);
    if (!exportPixels) validate(values, size);
    else if (!(values instanceof Uint8ClampedArray) || values.length !== size) {
      throw new Error('unexpected pixel output');
    }
    return values;
  }
  return { load, read, readPixels: (array, shape) => read(array, shape, true),
    readPredictions: (array, shape) => read(array, shape, false, checkLength), counts };
}
