import assert from 'node:assert/strict';
import { array, filterFloat64Frame } from 'ndarx';

// For eight real samples the one-sided spectrum has five bins.
// Zero the DC bin to remove a constant offset. Keep the other frequencies.
const gain = array([0, 1, 1, 1, 1], 'float64');
const out = new Float64Array(8);
for (const offset of [10, 20]) {
  const frame = Float64Array.from({ length: 8 }, (_, i) => offset + (i % 2 ? -1 : 1));
  const result = filterFloat64Frame(frame, gain, true, out);
  assert.equal(result, out);
  result.forEach((x, i) => assert.ok(Math.abs(x - (i % 2 ? -1 : 1)) < 1e-12));
  console.log('filter | removed offset', offset, result);
}
