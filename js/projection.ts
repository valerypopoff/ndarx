import { nativeProjectionSums, nativeProjectionSums64 } from './loader.js';
import { types } from 'node:util';
import { checkedArrayByteSize, intrinsicTypedArrayBuffer, intrinsicTypedArrayLength } from './allocation-guards.js';

function length(view: Float64Array): number {
  if (!types.isFloat64Array(view) || types.isSharedArrayBuffer(intrinsicTypedArrayBuffer(view))) {
    throw new TypeError('expected a non-shared Float64Array');
  }
  const n = intrinsicTypedArrayLength(view);
  if (!n) throw new RangeError('expected nonempty storage');
  checkedArrayByteSize([n], 8, 'projection');
  return n;
}

// Match crates/core/src/accumulation.rs, including short tails and the
// eight independent accumulators in each leaf. No per-leaf allocation.
function leaf(x: Float64Array, i: number, step: number, count: number): number {
  const end = i + step * count;
  let total = -0;
  if (count >= 8) {
    let a = x[i], b = x[i+step], c = x[i+2*step], d = x[i+3*step];
    let e = x[i+4*step], f = x[i+5*step], g = x[i+6*step], h = x[i+7*step];
    i += 8*step;
    for (; i + 7*step < end; i += 8*step) {
      a += x[i]; b += x[i+step]; c += x[i+2*step]; d += x[i+3*step];
      e += x[i+4*step]; f += x[i+5*step]; g += x[i+6*step]; h += x[i+7*step];
    }
    total = ((a+b)+(c+d)) + ((e+f)+(g+h));
  }
  for (; i < end; i += step) total += x[i];
  return total;
}

// Apply each two-part center once per row and share it across a tile
// of outputs. Reuse the leaf scratch for scores and Kahan corrections.
function relativeEnergy(data: Float64Array, weights: Float64Array, means: Float64Array,
    errors: Float64Array, scratch: Float64Array, out: Float64Array, size: number) {
  const features = means.length, outputs = out.length;
  // One row has zero residual, so this path always has at least two slots.
  const stride = scratch.length >> 1;
  for (let first = 0; first < outputs; first += stride) {
    const count = Math.min(stride, outputs - first);
    scratch.fill(0);
    for (let i = 0; i < size; i += features) {
      for (let j = 0, k = first; j < features; j++, k += outputs) {
        const v = (data[i+j] - means[j]) - errors[j];
        for (let c = 0; c < count; c++) scratch[c] += v * weights[k+c];
      }
      for (let c = 0; c < count; c++) {
        const z = scratch[c], sum = out[first+c];
        const term = z*z - scratch[stride+c];
        const next = sum + term;
        scratch[stride+c] = (next - sum) - term;
        out[first+c] = next;
        scratch[c] = 0;
      }
    }
  }
}

/**
 * Column means of squared, centered linear projections. Both matrices are
 * nonempty row-major Float64 spans with shapes [rows, features] and
 * [features, outputs]. Reads synchronously and returns owned storage.
 * Relative centering keeps the low part of tightly clustered means and
 * rescales finite scores when their individual squares overflow.
 */
export function projectionMeanSquareFloat64(
  data: Float64Array, features: number, weights: Float64Array,
  options: { readonly centering: 'relative' } | undefined = undefined,
): Float64Array {
  if (arguments.length < 3 || arguments.length > 4) throw new TypeError('expected data, feature count, weights and optional centering');
  const relative = options !== undefined;
  if (relative && (options?.centering !== 'relative' || Object.keys(options).some(k => k !== 'centering'))) {
    throw new TypeError('expected { centering: "relative" }');
  }
  const size = length(data), coefficients = length(weights);
  if (!Number.isSafeInteger(features) || features < 1 || size % features || coefficients % features) {
    throw new RangeError('expected complete data rows and one weight row per feature');
  }
  const rows = size / features, outputs = coefficients / features;
  const means = new Float64Array(features), out = new Float64Array(outputs);
  const squares = new Float64Array(Math.min(rows, 128));
  let low: Float64Array | undefined;

  // Reduce both channels with the same tree, passing the second subtotal
  // through a local scalar so recursive calls never allocate tuples.
  let second = 0;
  function paired(start: number, count: number, other: Float64Array): number {
    if (count > 128) {
      const left = Math.floor(count / 16) * 8;
      const a = paired(start, left, other), b = second;
      const c = paired(start + left, count - left, other);
      second = b + second;
      return a + c;
    }
    for (let r = 0, i = start * 4; r < count; r++, i += 4) {
      const a = data[i] - means[0], b = data[i+1] - means[1];
      const c = data[i+2] - means[2], d = data[i+3] - means[3];
      const x = a*weights[0] + b*weights[2] + c*weights[4] + d*weights[6];
      const y = a*weights[1] + b*weights[3] + c*weights[5] + d*weights[7];
      squares[r] = x*x;
      other[r] = y*y;
    }
    second = leaf(other, 0, 1, count);
    return leaf(squares, 0, 1, count);
  }

  // Share each centered sample across four or eight adjacent outputs. Reuse the
  // scalar scratch for eight sets of eight lanes plus up to seven tail rows.
  let sumB = 0, sumC = 0, sumD = 0, sumE = 0, sumF = 0, sumG = 0, sumH = 0;
  function tile(start: number, count: number, column: number): number {
    if (count > 128) {
      const left = Math.floor(count / 16) * 8;
      const a = tile(start, left, column), b = sumB, c = sumC, d = sumD;
      const e = sumE, f = sumF, g = sumG, h = sumH;
      const right = tile(start + left, count - left, column);
      sumB = b + sumB;
      sumC = c + sumC;
      sumD = d + sumD;
      sumE = e + sumE;
      sumF = f + sumF;
      sumG = g + sumG;
      sumH = h + sumH;
      return a + right;
    }
    const full = column + 8 <= outputs;
    const aligned = count - count % 8;
    squares.fill(0, 0, full ? 128 : 64);
    for (let r = 0, i = start * features; r < count; r++, i += features) {
      let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0;
      if (full) {
        for (let j = 0, k = column; j < features; j++, k += outputs) {
          const v = data[i+j] - means[j];
          a += v * weights[k];
          b += v * weights[k+1];
          c += v * weights[k+2];
          d += v * weights[k+3];
          e += v * weights[k+4];
          f += v * weights[k+5];
          g += v * weights[k+6];
          h += v * weights[k+7];
        }
      } else {
        for (let j = 0, k = column; j < features; j++, k += outputs) {
          const v = data[i+j] - means[j];
          a += v * weights[k];
          b += v * weights[k+1];
          c += v * weights[k+2];
          d += v * weights[k+3];
        }
      }
      const lane = r < aligned ? r % 8 : 8 + r - aligned;
      squares[lane] += a*a;
      squares[16+lane] += b*b;
      squares[32+lane] += c*c;
      squares[48+lane] += d*d;
      if (full) {
        squares[64+lane] += e*e;
        squares[80+lane] += f*f;
        squares[96+lane] += g*g;
        squares[112+lane] += h*h;
      }
    }
    // Each lane holds the same partial sum as leaf(). Appending the
    // tail after those eight sums also handles blocks shorter than eight.
    const n = 8 + count % 8;
    sumB = leaf(squares, 16, 1, n);
    sumC = leaf(squares, 32, 1, n);
    sumD = leaf(squares, 48, 1, n);
    if (full) {
      sumE = leaf(squares, 64, 1, n);
      sumF = leaf(squares, 80, 1, n);
      sumG = leaf(squares, 96, 1, n);
      sumH = leaf(squares, 112, 1, n);
    }
    return leaf(squares, 0, 1, n);
  }

  function pair(start: number, count: number, column: number, project: boolean): number {
    if (count > 128) {
      const left = Math.floor(count / 16) * 8;
      return pair(start, left, column, project) + pair(start + left, count - left, column, project);
    }
    if (!project) return leaf(data, start * features + column, features, count);
    let i = start * features;
    if (features === 4) {
      const a = weights[column], b = weights[column + outputs];
      const c = weights[column + 2*outputs], d = weights[column + 3*outputs];
      for (let r = 0; r < count; r++, i += 4) {
        const z = (data[i] - means[0])*a + (data[i+1] - means[1])*b
          + (data[i+2] - means[2])*c + (data[i+3] - means[3])*d;
        squares[r] = z*z;
      }
    } else {
      for (let r = 0; r < count; r++, i += features) {
        let z = 0;
        for (let j = 0; j < features; j++) z += (data[i+j] - means[j]) * weights[j*outputs + column];
        squares[r] = z*z;
      }
    }
    return leaf(squares, 0, 1, count);
  }

  // Retry only an overflowing reduction. Match the core's power-of-two
  // scaling and compensated sum without allocating a score matrix.
  function finish(total: number, column: number, project: boolean): number {
    if (Number.isFinite(total)) return total / rows;
    const scale = 2 ** Math.ceil(Math.log2(rows));
    // For representable energy, sum(score²) <= rows * MAX_VALUE.
    // Divide scores by this power of two before squaring on the precision
    // path. The default must still match multiply followed by mean.
    const scaleScores = project && relative;
    let sum = 0, correction = 0, nonfinite = 0;
    for (let row = 0; row < rows; row++) {
      const i = row * features;
      let x = data[i + column];
      if (project) {
        let score = 0;
        for (let j = 0; j < features; j++) {
          score += ((data[i+j] - means[j]) - (low?.[j] ?? 0)) * weights[j*outputs + column];
        }
        if (scaleScores) score /= scale;
        x = score * score;
      }
      if (!Number.isFinite(x)) { nonfinite += x; continue; }
      if (!scaleScores) x /= scale;
      const next = sum + x;
      // Continue scanning so a later NaN still wins over genuine overflow.
      if (scaleScores && !Number.isFinite(next)) { nonfinite += next; continue; }
      correction += Math.abs(sum) >= Math.abs(x) ? (sum - next) + x : (x - next) + sum;
      sum = next;
    }
    if (nonfinite !== 0) return nonfinite;
    const result = (sum + correction) / (rows / scale);
    if (scaleScores) return result * scale;
    return Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, result));
  }

  // The core also shifts tightly clustered columns before summing.
  // Probe the first eight values before spending a pass on residuals.
  function shifted(column: number, project: boolean): number | undefined {
    function value(r: number): number {
      const i = r * features;
      if (!project) return data[i + column];
      let z = 0;
      for (let j = 0; j < features; j++) z += (data[i+j] - means[j]) * weights[j*outputs + column];
      return z*z;
    }
    const origin = value(0), radius = Math.abs(origin) / 2;
    if (!origin || !Number.isFinite(origin)) return;
    for (let r = 1; r < Math.min(rows, 8); r++) {
      if (!(Math.abs(value(r) - origin) <= radius)) return;
    }
    function residual(start: number, count: number, scale: number): number {
      if (count > 128) {
        const left = Math.floor(count / 16) * 8;
        return residual(start, left, scale) + residual(start + left, count - left, scale);
      }
      for (let r = 0; r < count; r++) {
        const delta = value(start + r) - origin;
        if (!(Math.abs(delta) <= radius)) return NaN;
        squares[r] = delta / scale;
      }
      return leaf(squares, 0, 1, count);
    }
    function total(scale: number): number {
      let sum = 0;
      for (let start = 0; start < rows; start += 8192) {
        sum += residual(start, Math.min(8192, rows-start), scale);
        if (Number.isNaN(sum)) break;
      }
      return sum;
    }
    const sum = total(1);
    if (Number.isNaN(sum)) return;
    const delta = Number.isFinite(sum) ? sum / rows : total(rows);
    const center = origin + delta;
    if (relative && !project) {
      // FastTwoSum: the radius check guarantees |delta| <= |origin|.
      const error = delta - (center - origin);
      if (error !== 0) (low ??= new Float64Array(features))[column] = error;
    }
    return center;
  }

  for (const dest of [means, out]) {
    if (dest === out && low) {
      relativeEnergy(data, weights, means, low, squares, out, size);
      for (let c = 0; c < outputs; c++) out[c] = finish(out[c], c, true);
      return out;
    }
    if (dest === out && features === 4 && outputs === 2) {
      const other = new Float64Array(squares.length);
      for (let start = 0; start < rows; start += 8192) {
        out[0] += paired(start, Math.min(8192, rows-start), other);
        out[1] += second;
      }
      out[0] = shifted(0, true) ?? finish(out[0], 0, true);
      out[1] = shifted(1, true) ?? finish(out[1], 1, true);
      return out;
    }
    // Keep shifted means and constant-energy corrections identical across
    // backends. Only the unshifted sums use the fixed-width native kernel.
    const kernel = features === 64 ? nativeProjectionSums64 : nativeProjectionSums;
    if (dest === out && kernel && rows >= 256 && coefficients === 512 &&
        (features === 16 || features === 32 || features === 64)) {
      const sums = kernel(data, means, weights);
      for (let j = 0; j < outputs; j++) out[j] = shifted(j, true) ?? finish(sums[j], j, true);
      return out;
    }
    let first = 0;
    if (dest === out && rows >= 256 && features > 4) {
      while (first + 4 <= outputs) {
        // Constant-energy channels already have a stable shifted result.
        const center = shifted(first, true);
        if (center !== undefined) {
          out[first++] = center;
          continue;
        }
        const width = first + 8 <= outputs ? 8 : 4;
        for (let start = 0; start < rows; start += 8192) {
          out[first] += tile(start, Math.min(8192, rows-start), first);
          out[first+1] += sumB;
          out[first+2] += sumC;
          out[first+3] += sumD;
          if (width === 8) {
            out[first+4] += sumE;
            out[first+5] += sumF;
            out[first+6] += sumG;
            out[first+7] += sumH;
          }
        }
        out[first] = finish(out[first], first, true);
        for (let j = first + 1; j < first + width; j++) {
          out[j] = shifted(j, true) ?? finish(out[j], j, true);
        }
        first += width;
      }
    }
    for (let j = first; j < dest.length; j++) {
      const center = shifted(j, dest === out);
      if (center !== undefined) {
        dest[j] = center;
        continue;
      }
      let sum = 0;
      for (let start = 0; start < rows; start += 8192) {
        sum += pair(start, Math.min(8192, rows-start), j, dest === out);
      }
      dest[j] = finish(sum, j, dest === out);
    }
  }
  return out;
}
