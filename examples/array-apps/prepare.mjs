import * as np from 'ndarx';
import { isSharedArrayBuffer } from 'node:util/types';

// Both execution modes use the same chronological split and quality rules.
const arrays = {
  from: np.fromFloat64Array,
  slice: (a, index) => a.getItem(index),
  rowMask: flags => np.equal(np.fromUint8Array(flags, [flags.length]), np.ones([1])),
  booleanMask: (a, mask, columns) => columns ? a.booleanMask(mask, columns) : a.booleanMask(mask),
  take: (a, columns, axis) => a.take(columns, axis),
  copy: a => a.copy(),
  meanAlong: (a, axis) => np.mean(a, { axis }),
  subtract: np.subtract,
};

// Chronological observations: timestamp, (sensor, quality flag) pairs,
// then the prediction target. Feature indices refer only to sensor values.
export function prepareForecast(data, width, split, features, options) {
  return prepareWith(arrays, data, width, split, features, options);
}

export function prepareWith(s, data, width, split, features, { requireQuality = false } = {}) {
  if (!(data instanceof Float64Array) || !Number.isSafeInteger(width) || width < 4
      || width % 2 || data.length % width) throw new RangeError('invalid sensor table');
  const rows = data.length / width;
  if (!Number.isSafeInteger(split) || split <= 0 || split >= rows) throw new RangeError('invalid split');
  if (!Array.isArray(features) || !features.length) throw new RangeError('select at least one sensor');
  // Quality flags and model values must come from the same local snapshot.
  if (requireQuality && isSharedArrayBuffer(data.buffer)) data = new Float64Array(data);
  const sensorCount = width / 2 - 1;
  const columns = Array.from(features, index => {
    if (!Number.isSafeInteger(index) || index < -sensorCount || index >= sensorCount) {
      throw new RangeError('invalid sensor index');
    }
    return index < 0 ? sensorCount + index : index;
  });
  const table = s.from(data, [rows, width]);
  const sensors = s.slice(table, ':,1:-1:2');
  function partition(start, end) {
    const span = `${start}:${end}`;
    const labels = s.slice(table, `${span},-1`);
    const input = s.slice(sensors, span);
    if (requireQuality) {
      const flags = new Uint8Array(end - start);
      let kept = 0;
      for (let row = start; row < end; row++) {
        const base = row * width;
        if (!Number.isFinite(data[base + width - 1])) continue;
        let valid = true;
        for (const col of columns) {
          const offset = base + 1 + 2 * col;
          if (data[offset + 1] !== 1 || !Number.isFinite(data[offset])) {
            valid = false;
            break;
          }
        }
        if (valid) { flags[row - start] = 1; kept++; }
      }
      if (!kept) throw new RangeError('no valid rows in ' + (start ? 'test' : 'training') + ' partition');
      if (kept !== flags.length) {
        const mask = s.rowMask(flags);
        return [s.booleanMask(input, mask, columns), s.booleanMask(labels, mask)];
      }
    }
    return [s.take(input, columns, 1), s.copy(labels)];
  }
  // Split before filtering so rejected observations cannot move the boundary.
  const [train, trainY] = partition(0, split);
  const [test, testY] = partition(split, rows);
  const center = s.meanAlong(train, 0);
  return {
    center,
    trainX: s.subtract(train, center),
    testX: s.subtract(test, center),
    trainY,
    testY,
  };
}
