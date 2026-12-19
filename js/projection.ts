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

/**
 * Column means of squared, centered linear projections. Both matrices are
 * nonempty row-major Float64 spans with shapes [rows, features] and
 * [features, outputs]. Reads synchronously and returns owned storage.
 */
export function projectionMeanSquareFloat64(
  data: Float64Array, features: number, weights: Float64Array,
): Float64Array {
  if (arguments.length !== 3) throw new TypeError('expected data, feature count and weights');
  const size = length(data), coefficients = length(weights);
  if (!Number.isSafeInteger(features) || features < 1 || size % features || coefficients % features) {
    throw new RangeError('expected complete data rows and one weight row per feature');
  }
  const rows = size / features, outputs = coefficients / features;
  const means = new Float64Array(features), out = new Float64Array(outputs);
  const squares = new Float64Array(Math.min(rows, 128));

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
    if (!Number.isNaN(sum)) return origin + (Number.isFinite(sum) ? sum / rows : total(rows));
  }

  for (const dest of [means, out]) {
    if (dest === out && features === 4 && outputs === 2) {
      const other = new Float64Array(squares.length);
      for (let start = 0; start < rows; start += 8192) {
        out[0] += paired(start, Math.min(8192, rows-start), other);
        out[1] += second;
      }
      out[0] = shifted(0, true) ?? out[0] / rows;
      out[1] = shifted(1, true) ?? out[1] / rows;
      return out;
    }
    for (let j = 0; j < dest.length; j++) {
      const center = shifted(j, dest === out);
      if (center !== undefined) {
        dest[j] = center;
        continue;
      }
      let sum = 0;
      for (let start = 0; start < rows; start += 8192) {
        sum += pair(start, Math.min(8192, rows-start), j, dest === out);
      }
      dest[j] = sum / rows;
    }
  }
  return out;
}
