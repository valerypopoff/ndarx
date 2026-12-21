import * as np from 'ndarx';
import { transfers } from './arrays.mjs';

// Input channels form the rows, output channels the columns. Compensate
// for green spill in a camera feed, with a small red and blue gain.
export function colorCorrector(order = 'RGB') {
  if (order !== 'RGB' && order !== 'BGR') throw new RangeError('expected RGB or BGR');
  const rows = [[1.125, 0, 0], [-0.125, 1, -0.0625], [0, 0, 1.0625]];
  if (order === 'BGR') rows.reverse();
  const setup = transfers();
  // Every term and sum is a multiple of 1/16 with magnitude below 512,
  // so Float32 preserves even the exact half-channel cases.
  const transform = setup.load(Float32Array.from(rows.flat()), [3, 3]);
  function run(pixels, width, height) {
    const count = width * height;
    if (![width, height].every(n => Number.isSafeInteger(n) && n > 0) || count > 262144 ||
        !(pixels instanceof Uint8Array) || pixels.length !== count * 3) {
      throw new RangeError('expected packed three-channel bytes matching image dimensions');
    }
    // Read only the caller's view. No slice of the backing Buffer and
    // no channel shuffle. Clamped assignment rounds ties to even.
    const io = transfers();
    function project(bytes, columns) {
      const n = bytes.length / 3;
      const shape = [n / columns, columns, 3];
      const flat = io.load(bytes, [n, 3]);
      return io.readPixels(np.matmul(flat, transform).reshape(shape), shape);
    }
    // Bound large native projections to 1.5 MiB per Float32 matrix.
    // Split only between pixels. The output joins two byte blocks.
    let rgb;
    if (np.tier === 'native' && count > 131072) {
      const columns = height % 2 === 0 ? width : 1;
      const split = Math.ceil(count / 2) * 3;
      rgb = new Uint8ClampedArray(pixels.length);
      rgb.set(project(pixels.subarray(0, split), columns));
      rgb.set(project(pixels.subarray(split), columns), split);
    } else {
      rgb = project(pixels, width);
    }
    return { width, height, order: 'RGB', pixels: rgb, copies: io.counts };
  }
  return { run, setup: setup.counts };
}
