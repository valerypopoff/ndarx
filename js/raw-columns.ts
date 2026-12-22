import { channelSpread32, channelSpread64, float32ReadView, float64ReadView } from './loader.js';
import { checkedArrayByteSize, intrinsicTypedArrayLength, intrinsicTypedArrayName } from './allocation-guards.js';

type Samples = Float32Array | Float64Array;
type ColumnResult<T> = T extends Float32Array ? Float32Array : Float64Array;

function columns(data: Samples, width: number) {
  if (!Number.isSafeInteger(width) || width < 1) throw new RangeError('expected a positive channel count');
  const length = intrinsicTypedArrayLength(data);
  if (length % width) throw new RangeError('expected complete sample rows');
  const single = intrinsicTypedArrayName(data) === 'Float32Array';
  checkedArrayByteSize([width], single ? 4 : 8, 'column results');
  const shape = [length / width, width];
  // Reuse the importer's offset, attachment and shared snapshot rules.
  const x = single ? float32ReadView(data as Float32Array, shape) : float64ReadView(data as Float64Array, shape);
  return { x, rows: shape[0], out: single ? new Float32Array(width) : new Float64Array(width) };
}

// Match the Rust axis reductions: consecutive 8192-row blocks, pairwise
// splits on eight-row boundaries and eight accumulators per leaf.
function squares(x: Samples, start: number, step: number, count: number, scale: number): number {
  if (count > 128) {
    const half = (count >> 4) << 3;
    return squares(x, start, step, half, scale) + squares(x, start + half * step, step, count - half, scale);
  }
  let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0;
  const end = start + count * step;
  let i = start;
  // Only an exceptional channel needs divisions. Dividing directly also
  // works when the reciprocal of a subnormal peak would overflow.
  if (scale === 1) {
    for (; i + 7 * step < end; i += 8 * step) {
      const p = x[i], q = x[i + step], r = x[i + 2 * step], s = x[i + 3 * step];
      const t = x[i + 4 * step], u = x[i + 5 * step], v = x[i + 6 * step], w = x[i + 7 * step];
      a += p * p; b += q * q; c += r * r; d += s * s;
      e += t * t; f += u * u; g += v * v; h += w * w;
    }
  } else {
    for (; i + 7 * step < end; i += 8 * step) {
      a += (x[i] / scale) ** 2; b += (x[i + step] / scale) ** 2;
      c += (x[i + 2 * step] / scale) ** 2; d += (x[i + 3 * step] / scale) ** 2;
      e += (x[i + 4 * step] / scale) ** 2; f += (x[i + 5 * step] / scale) ** 2;
      g += (x[i + 6 * step] / scale) ** 2; h += (x[i + 7 * step] / scale) ** 2;
    }
  }
  let sum = ((a + b) + (c + d)) + ((e + f) + (g + h));
  for (; i < end; i += step) sum += (x[i] / scale) ** 2;
  return sum;
}

function energy(x: Samples, j: number, width: number, rows: number, scale: number) {
  let sum = 0;
  for (let row = 0; row < rows; row += 8192) {
    sum += squares(x, row * width + j, width, Math.min(8192, rows - row), scale);
  }
  return sum;
}

// Check samples directly: squaring a tiny reading can produce zero.
// Return the start of the first potentially active group. NaN breaks silence.
function quietPrefix(x: Samples, start: number, step: number, rows: number) {
  const end = x.length;
  let i = start;
  for (; i + 7 * step < end; i += 8 * step) {
    if (x[i] !== 0 || x[i + step] !== 0 || x[i + 2 * step] !== 0 || x[i + 3 * step] !== 0 ||
        x[i + 4 * step] !== 0 || x[i + 5 * step] !== 0 || x[i + 6 * step] !== 0 || x[i + 7 * step] !== 0) {
      return (i - start) / step;
    }
  }
  for (; i < end; i += step) if (x[i] !== 0) return (i - start) / step;
  return rows;
}

function recoveryPeak(x: Samples, start: number, step: number) {
  let peak = 0;
  for (let i = start; i < x.length; i += step) peak = Math.max(peak, Math.abs(x[i]));
  return peak;
}

/** RMS per channel of interleaved samples. */
export function rmsColumns<T extends Samples>(data: T, width: number): ColumnResult<T> {
  if (arguments.length !== 2) throw new TypeError('expected samples and channel count');
  const { x, rows, out } = columns(data, width);
  for (let j = 0; j < width; j++) {
    const sum = energy(x, j, width, rows, 1);
    if (Number.isNaN(sum) || (Number.isFinite(sum) && sum >= rows * 2 ** -1022)) {
      out[j] = Math.sqrt(sum / rows);
      continue;
    }
    const skip = sum === 0 ? quietPrefix(x, j, width, rows) : 0;
    if (skip === rows) continue;
    const peak = recoveryPeak(x, j + skip * width, width);
    out[j] = !peak || !Number.isFinite(peak) ? peak : peak * Math.sqrt(energy(x, j, width, rows, peak) / rows);
  }
  return out as ColumnResult<T>;
}

// Count NaNs while computing centered moments. Copy only one value per
// channel into fresh transferable storage of the original precision.
export function nanstdColumns<T extends Samples>(data: T, width: number) {
  if (arguments.length !== 2) throw new TypeError('expected samples and channel count');
  const { x, out } = columns(data, width);
  let missing = 0;
  if (x.length === 0) out.fill(NaN);
  else {
    const result = x instanceof Float32Array ? channelSpread32(x, width) : channelSpread64(x, width);
    out.set(result.subarray(0, width));
    missing = result[width];
  }
  return { missing, std: out as ColumnResult<T> };
}
