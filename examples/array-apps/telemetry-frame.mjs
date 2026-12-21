import { types } from 'node:util';
import { copyToFloat64Array, interleaveFloat64Into } from 'ndarx';

// Synchronous dashboard sink. Each batch contains complete chronological
// rows. Consume the frame before submitting the next set of batches.
export function telemetryFrame(batchRows, width, batchCount, leftWidth) {
  if (leftWidth !== undefined && !(Number.isSafeInteger(leftWidth) && leftWidth > 0 && leftWidth < width)) {
    throw new RangeError('expected a split inside the telemetry columns');
  }
  const length = batchRows * width;
  if (![batchRows, width, batchCount, length * batchCount].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new RangeError('expected positive telemetry dimensions');
  }
  const frame = new Float64Array(length * batchCount);
  const slots = Array.from({ length: batchCount }, (_, i) => frame.subarray(i * length, (i + 1) * length));
  function checkStream(data, columns) {
    if (!types.isFloat64Array(data) || data.length !== columns * batchRows
        || data.buffer === frame.buffer || types.isSharedArrayBuffer(data.buffer)) {
      throw new RangeError('unexpected telemetry stream');
    }
  }
  function check(batch) {
    if (leftWidth !== undefined) {
      if (!Array.isArray(batch) || batch.length !== 2) throw new RangeError('expected two streams');
      checkStream(batch[0], leftWidth);
      checkStream(batch[1], width - leftWidth);
      return;
    }
    const shape = batch?.shape;
    if (batch?.dtype !== 'float64' || shape?.length !== 2 || shape[0] !== batchRows || shape[1] !== width) {
      throw new RangeError('unexpected telemetry batch');
    }
  }
  function write(batch, slot) {
    if (leftWidth === undefined) copyToFloat64Array(batch, slot);
    else interleaveFloat64Into(batch[0], batch[1], batchRows, slot);
  }
  function reset(batches) {
    if (!Array.isArray(batches) || batches.length !== batchCount) throw new RangeError('incomplete frame');
    for (const batch of batches) check(batch);
    for (let i = 0; i < batchCount; i++) write(batches[i], slots[i]);
    return frame;
  }
  // The dashboard reads the returned frame synchronously. Missing history
  // starts at zero. Call reset to load a complete initial window.
  function append(batch) {
    check(batch);
    frame.copyWithin(0, length);
    write(batch, slots[batchCount - 1]);
    return frame;
  }
  return { reset, append };
}
