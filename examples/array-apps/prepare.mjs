import * as np from 'ndarx';
import { isFloat64Array, isSharedArrayBuffer } from 'node:util/types';

// Both execution modes use the same chronological split and quality rules.
const arrays = {
  from: np.fromFloat64Array,
  slice: (a, index) => a.getItem(index),
  rowMask: flags => np.equal(np.fromUint8Array(flags, [flags.length]), 1),
  booleanMask: (a, mask, columns) => columns ? a.booleanMask(mask, columns) : a.booleanMask(mask),
  take: (a, columns, axis) => a.take(columns, axis),
  copy: a => a.copy(),
  meanAlong: (a, axis) => np.mean(a, { axis }),
  subtract: np.subtract,
};

// Chronological observations: timestamp, (sensor, quality flag) pairs,
// then the prediction target. Feature indices refer only to sensor values.
export function prepareForecast(data, width, split, features, options) {
  return prepare(arrays, data, width, split, features, options, true);
}

// Only trusted synchronous importers see the private workspace.
export function withPreparedForecast(data, width, split, features, options, compute) {
  return np.withFloat64Scope(s => compute(s, prepare(s, data, width, split, features, options, true)));
}

// Keep the general mask implementation available for adapter comparisons.
export function prepareWith(s = arrays, data, width, split, features, options) {
  return prepare(s, data, width, split, features, options, false);
}

const maxScratch = 4 * 1024 * 1024 / Float64Array.BYTES_PER_ELEMENT;
let scratch = new Float64Array(0);
const typed = Object.getPrototypeOf(Float64Array.prototype);
const bufferOf = Object.getOwnPropertyDescriptor(typed, 'buffer').get;
const lengthOf = Object.getOwnPropertyDescriptor(typed, 'length').get;

function prepare(s, data, width, split, features, { requireQuality = false } = {}, reuse) {
  if (!isFloat64Array(data) || !Number.isSafeInteger(width) || width < 4
      || width % 2 || lengthOf.call(data) % width) throw new RangeError('invalid sensor table');
  const rows = lengthOf.call(data) / width;
  if (!Number.isSafeInteger(split) || split <= 0 || split >= rows) throw new RangeError('invalid split');
  if (!Array.isArray(features) || !features.length) throw new RangeError('select at least one sensor');
  // Quality flags and model values must come from the same local snapshot.
  if (requireQuality && isSharedArrayBuffer(bufferOf.call(data))) data = new Float64Array(data);
  const sensorCount = width / 2 - 1;
  const columns = Array.from(features, index => {
    if (!Number.isSafeInteger(index) || index < -sensorCount || index >= sensorCount) {
      throw new RangeError('invalid sensor index');
    }
    return index < 0 ? sensorCount + index : index;
  });
  // Feature accessors may have detached or resized the input.
  if (lengthOf.call(data) !== rows * width) throw new RangeError('sensor table changed size');
  const capacity = Math.max(split, rows - split);
  const needed = capacity * (columns.length + 1);
  const pack = reuse && requireQuality && needed <= maxScratch;
  // Amortize gradually growing batches. Targets occupy [0, capacity),
  // then the selected feature rows follow in model order.
  if (pack && scratch.length < needed) {
    scratch = new Float64Array(Math.max(needed, Math.min(maxScratch, scratch.length * 2)));
  }
  const table = pack ? null : s.from(data, [rows, width]);
  const sensors = pack ? null : s.slice(table, ':,1:-1:2');
  function partition(start, end) {
    const span = `${start}:${end}`;
    const labels = pack ? null : s.slice(table, `${span},-1`);
    const input = pack ? null : s.slice(sensors, span);
    if (requireQuality) {
      const flags = pack ? null : new Uint8Array(end - start);
      let kept = 0;
      nextRow: for (let row = start; row < end; row++) {
        const base = row * width;
        const target = data[base + width - 1];
        if (!Number.isFinite(target)) continue;
        for (let j = 0; j < columns.length; j++) {
          const offset = base + 1 + 2 * columns[j];
          const value = data[offset];
          if (data[offset + 1] !== 1 || !Number.isFinite(value)) continue nextRow;
          if (pack) scratch[capacity + kept * columns.length + j] = value;
        }
        // Commit features and target together only after the last flag passes.
        if (pack) scratch[kept] = target;
        else flags[row - start] = 1;
        kept++;
      }
      if (!kept) throw new RangeError('no valid rows in ' + (start ? 'test' : 'training') + ' partition');
      if (pack) {
        // Both imports take independent snapshots before the next partition.
        return [
          s.from(scratch.subarray(capacity, capacity + kept * columns.length), [kept, columns.length]),
          s.from(scratch.subarray(0, kept), [kept]),
        ];
      }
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
