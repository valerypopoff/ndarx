import * as np from 'ndarx';

// One sensor per column. Missing readings are independent between sensors.
// Infinity indicates a fault and leaves that sensor's spread undefined.
export function sensorSpread(readings, width) {
  const single = readings instanceof Float32Array;
  if (!single && !(readings instanceof Float64Array)) throw new TypeError('Expected floating readings');
  if (!Number.isSafeInteger(width) || width <= 0 || readings.length % width) {
    throw new RangeError('Expected complete sensor rows');
  }
  return np.nanstdColumns(readings, width);
}
