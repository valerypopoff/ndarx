import assert from 'node:assert/strict';
import { selectFloat32Rows } from 'ndarx';

// One interleaved x, y, depth (metres), confidence row per pixel.
// null means finite. The smallest positive Float32 excludes both zeros.
const ranges = [null, null, [2 ** -149, 8], [0.8, 1]] as const;
const xyz = [0, 1, 2] as const;
const pixels = Float32Array.of(1, 2, 3, 0.8, 4, 5, 0, 1, 6, 7, 8, 1);

// Omit the destination to retain independent results across frames.
const saved = selectFloat32Rows(pixels, ranges, xyz, 2);
assert.deepEqual(saved.aligned, Float32Array.of(3, 0, 8));
assert.deepEqual(saved.selected, Float32Array.of(1, 2, 3, 6, 7, 8));

// For synchronous display, allocate once per frame size. Keep the full
// destination and consume the returned prefix before the next write.
const rows = pixels.length / 4;
const buffers = { aligned: new Float32Array(rows), selected: new Float32Array(3 * rows) };
const next = Float32Array.of(1, 2, 3, 0.5, NaN, 5, 2, 1, -0, 7, 1, 1);
for (const frame of [pixels, next]) {
  const { aligned, selected } = selectFloat32Rows(frame, ranges, xyz, 2, buffers);
  assert.equal(aligned, buffers.aligned);
  assert.equal(selected.buffer, buffers.selected.buffer);
  if (frame === pixels) assert.deepEqual(selected, saved.selected);
  else {
    assert.deepEqual(aligned, Float32Array.of(0, 0, 1));
    assert.deepEqual(selected, Float32Array.of(-0, 7, 1));
  }
  console.log('camera | visible points', selected.length / 3);
}
assert.deepEqual(saved.aligned, Float32Array.of(3, 0, 8));
assert.deepEqual(saved.selected, Float32Array.of(1, 2, 3, 6, 7, 8));
