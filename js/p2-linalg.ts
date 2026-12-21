/**
 * Experimental linear-algebra domain.
 *
 * This module owns the characterized linalg and einsum helpers. p2-core keeps
 * compatibility re-exports so historical deep imports retain their identity.
 */

import { promoteTypes } from './experimental-dtype-policy.js';
import { linalg as baseLinalg } from './api.js';
import type { NdArrayLike } from './p2-internal.js';
import {
  flatData,
  flatIndex,
  makeArray,
  normalizeAxis,
  product,
  toActiveBackend,
  transposeWithAxes,
  unflattenIndex,
} from './p2-internal.js';
import {
  linalgEigvalsComplex,
  matmul as nativeMatmul,
  kernelVdot as nativeKernelVdot,
  kernelVecdot as nativeKernelVecdot,
} from './loader.js';
import { moveaxis, ravel } from './p2-indexing.js';
import { estimateEigenvaluesFallback } from './p2-linalg-internal.js';

function resultType(...args: (string | NdArrayLike)[]): string {
  if (args.length === 0) throw new Error('result_type requires at least one argument');
  const dtypes = args.map((a) => (typeof a === 'string' ? a : String(a.dtype)));
  let result = dtypes[0];
  for (let i = 1; i < dtypes.length; i++) result = promoteTypes(result, dtypes[i]);
  return result;
}

function castArrayToDtype(a: NdArrayLike, dtype: string): NdArrayLike {
  if (String(a.dtype) === dtype) return a;
  return (a as { astype: (dt: string) => NdArrayLike }).astype(dtype);
}

function minMaxValues(values: readonly number[]): [number, number] {
  if (values.length === 0) return [0, 0];
  let min = values[0];
  let max = values[0];
  for (let i = 1; i < values.length; i++) {
    const value = values[i];
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return [min, max];
}

// Linear algebra completeness: lu, eig
// ---------------------------------------------------------------------------

function squareMatrixData(a: NdArrayLike): { n: number; data: number[] } {
  if (a.ndim !== 2) throw new Error(`expected 2-D matrix, got ${a.ndim}-D`);
  const [n, m] = a.shape;
  if (n !== m) throw new Error(`expected square matrix, got shape (${n}, ${m})`);
  return { n, data: flatData(a) };
}

export function lu(a: NdArrayLike): {
  p: NdArrayLike;
  l: NdArrayLike;
  u: NdArrayLike;
} {
  const { n, data } = squareMatrixData(a);
  const u = data.slice();
  const l = new Array<number>(n * n).fill(0);
  const p = new Array<number>(n * n).fill(0);
  for (let i = 0; i < n; i++) p[i * n + i] = 1;

  for (let k = 0; k < n; k++) {
    let pivot = k;
    let maxAbs = Math.abs(u[k * n + k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(u[i * n + k]);
      if (v > maxAbs) {
        maxAbs = v;
        pivot = i;
      }
    }
    if (pivot !== k) {
      for (let j = 0; j < n; j++) {
        [u[k * n + j], u[pivot * n + j]] = [u[pivot * n + j], u[k * n + j]];
        [p[k * n + j], p[pivot * n + j]] = [p[pivot * n + j], p[k * n + j]];
      }
      for (let j = 0; j < k; j++) {
        [l[k * n + j], l[pivot * n + j]] = [l[pivot * n + j], l[k * n + j]];
      }
    }

    const pivotVal = u[k * n + k];
    if (pivotVal !== 0) {
      for (let i = k + 1; i < n; i++) {
        const factor = u[i * n + k] / pivotVal;
        l[i * n + k] = factor;
        for (let j = k; j < n; j++) {
          u[i * n + j] -= factor * u[k * n + j];
        }
      }
    }
    l[k * n + k] = 1;
  }

  return {
    p: makeArray(p, [n, n], 'float64'),
    l: makeArray(l, [n, n], 'float64'),
    u: makeArray(u, [n, n], 'float64'),
  };
}

export function eig(a: NdArrayLike): {
  values: NdArrayLike;
  vectors: NdArrayLike;
  valuesReal: NdArrayLike;
  valuesImag: NdArrayLike;
  vectorsReal: NdArrayLike;
  vectorsImag: NdArrayLike;
} {
  const { n, data } = squareMatrixData(a);
  const mat = data.slice();
  const values = typeof linalgEigvalsComplex === 'function'
    ? (() => {
      const [valuesRealRaw, valuesImagRaw] = linalgEigvalsComplex(
        makeArray(mat, [n, n], 'float64'),
      ) as [NdArrayLike, NdArrayLike];
      const valuesReal = flatData(valuesRealRaw);
      const valuesImag = flatData(valuesImagRaw);
      if (valuesReal.length !== n || valuesImag.length !== n) {
        throw new Error('linalg.eig invariant violated: complex eigenvalue output length mismatch');
      }
      return { valuesReal, valuesImag };
    })()
    : estimateEigenvaluesFallback(mat, n);
  const { valuesReal, valuesImag } = values;

  const cAbs2 = (re: number, im: number): number => re * re + im * im;

  const solveEigenvector = (lambdaRe: number, lambdaIm: number): { re: number[]; im: number[] } => {
    const mr = new Array<number>(n * n);
    const mi = new Array<number>(n * n).fill(0);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const idx = r * n + c;
        mr[idx] = mat[idx] - (r === c ? lambdaRe : 0);
      }
      mi[r * n + r] = -lambdaIm;
    }

    // Convert complex system Mv=0 into a real block system:
    // [Mr -Mi; Mi Mr] [Re(v); Im(v)] = 0
    const dim = 2 * n;
    const block = new Array<number>(dim * dim).fill(0);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const idx = r * n + c;
        const b00 = r * dim + c;
        const b01 = r * dim + (c + n);
        const b10 = (r + n) * dim + c;
        const b11 = (r + n) * dim + (c + n);
        block[b00] = mr[idx];
        block[b01] = -mi[idx];
        block[b10] = mi[idx];
        block[b11] = mr[idx];
      }
    }

    const [, , vh] = baseLinalg.svd(makeArray(block, [dim, dim], 'float64'));
    const vhFlat = flatData(vh);
    const smallestRow = dim - 1;

    const vr = new Array<number>(n);
    const vi = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      vr[i] = vhFlat[smallestRow * dim + i];
      vi[i] = vhFlat[smallestRow * dim + (i + n)];
    }
    let norm = 0;
    for (let i = 0; i < n; i++) norm += cAbs2(vr[i], vi[i]);
    norm = Math.sqrt(norm);
    if (!(norm > 0)) {
      vr.fill(0);
      vi.fill(0);
      vr[0] = 1;
      norm = 1;
    }
    if (norm > 0) {
      for (let i = 0; i < n; i++) {
        vr[i] /= norm;
        vi[i] /= norm;
      }
    }

    // Fix eigenvector phase to make the dominant component real and >= 0.
    // This stabilizes `vectorsReal` aliases for real-eigenvalue cases.
    let pivot = 0;
    let pivotAbs2 = cAbs2(vr[0], vi[0]);
    for (let i = 1; i < n; i++) {
      const mag2 = cAbs2(vr[i], vi[i]);
      if (mag2 > pivotAbs2) {
        pivot = i;
        pivotAbs2 = mag2;
      }
    }
    if (pivotAbs2 > 0) {
      const pr = vr[pivot];
      const pi = vi[pivot];
      const invMag = 1 / Math.sqrt(pivotAbs2);
      for (let i = 0; i < n; i++) {
        const re = vr[i];
        const im = vi[i];
        vr[i] = (re * pr + im * pi) * invMag;
        vi[i] = (im * pr - re * pi) * invMag;
      }
    }
    return { re: vr, im: vi };
  };

  const vectorsReal = new Array<number>(n * n).fill(0);
  const vectorsImag = new Array<number>(n * n).fill(0);
  for (let j = 0; j < n; j++) {
    const vec = solveEigenvector(valuesReal[j], valuesImag[j]);
    for (let i = 0; i < n; i++) {
      vectorsReal[i * n + j] = vec.re[i];
      vectorsImag[i * n + j] = vec.im[i];
    }
  }

  const valuesRealArr = makeArray(valuesReal, [n], 'float64');
  const valuesImagArr = makeArray(valuesImag, [n], 'float64');
  const vectorsRealArr = makeArray(vectorsReal, [n, n], 'float64');
  const vectorsImagArr = makeArray(vectorsImag, [n, n], 'float64');
  return {
    values: valuesRealArr,
    vectors: vectorsRealArr,
    valuesReal: valuesRealArr,
    valuesImag: valuesImagArr,
    vectorsReal: vectorsRealArr,
    vectorsImag: vectorsImagArr,
  };
}

export function trace(a: NdArrayLike, offset = 0): number {
  if (a.ndim !== 2) throw new Error(`trace requires a 2-D array, got ${a.ndim}-D`);
  const [rows, cols] = a.shape;
  let sum = 0;
  for (let i = 0; i < rows && i + offset < cols; i++) {
    const col = i + offset;
    if (col >= 0 && col < cols) sum += a.item([i, col]);
  }
  return sum;
}

export function outer(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  const dtype = resultType(a, b);
  const aFlat = flatData(ravel(castArrayToDtype(a, dtype)));
  const bFlat = flatData(ravel(castArrayToDtype(b, dtype)));
  const m = aFlat.length;
  const n = bFlat.length;
  const out = new Array<number>(m * n);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      out[i * n + j] = aFlat[i] * bFlat[j];
    }
  }
  return makeArray(out, [m, n], dtype);
}

export function cross(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  const dtype = resultType(a, b);
  const aa = castArrayToDtype(a, dtype);
  const bb = castArrayToDtype(b, dtype);
  const aFlat = flatData(aa);
  const bFlat = flatData(bb);
  if (aFlat.length === 3 && bFlat.length === 3) {
    return makeArray([
      aFlat[1] * bFlat[2] - aFlat[2] * bFlat[1],
      aFlat[2] * bFlat[0] - aFlat[0] * bFlat[2],
      aFlat[0] * bFlat[1] - aFlat[1] * bFlat[0],
    ], [3], dtype);
  }
  if (aFlat.length === 2 && bFlat.length === 2) {
    return makeArray([aFlat[0] * bFlat[1] - aFlat[1] * bFlat[0]], [], dtype);
  }
  throw new Error('cross product requires 2-D or 3-D vectors');
}

export function kron(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  if (a.ndim !== 2 || b.ndim !== 2) throw new Error('kron requires 2-D arrays');
  const dtype = resultType(a, b);
  const aa = castArrayToDtype(a, dtype);
  const bb = castArrayToDtype(b, dtype);
  const [am, an] = aa.shape;
  const [bm, bn] = bb.shape;
  const outRows = am * bm;
  const outCols = an * bn;
  const out = new Array<number>(outRows * outCols);
  for (let i = 0; i < am; i++) {
    for (let j = 0; j < an; j++) {
      const aVal = aa.item([i, j]);
      for (let k = 0; k < bm; k++) {
        for (let l = 0; l < bn; l++) {
          out[(i * bm + k) * outCols + (j * bn + l)] = aVal * bb.item([k, l]);
        }
      }
    }
  }
  return makeArray(out, [outRows, outCols], dtype);
}

export function tensordot(a: NdArrayLike, b: NdArrayLike, axes: number | [number[], number[]] = 2): NdArrayLike {
  let axesA: number[];
  let axesB: number[];
  if (typeof axes === 'number') {
    axesA = Array.from({ length: axes }, (_, i) => a.ndim - axes + i);
    axesB = Array.from({ length: axes }, (_, i) => i);
  } else {
    axesA = axes[0];
    axesB = axes[1];
  }
  if (axesA.length !== axesB.length) throw new Error('tensordot axes must have matching lengths');

  // Build einsum-like contraction
  const allLabels = 'abcdefghijklmnopqrstuvwxyz';
  let labelIdx = 0;
  const aLabels = new Array<string>(a.ndim);
  const bLabels = new Array<string>(b.ndim);

  // Assign labels for contracted axes
  const contractLabels: string[] = [];
  for (let i = 0; i < axesA.length; i++) {
    const label = allLabels[labelIdx++];
    contractLabels.push(label);
    aLabels[normalizeAxis(axesA[i], a.ndim)] = label;
    bLabels[normalizeAxis(axesB[i], b.ndim)] = label;
  }

  // Assign labels for free axes
  const outLabelsA: string[] = [];
  for (let i = 0; i < a.ndim; i++) {
    if (!aLabels[i]) {
      aLabels[i] = allLabels[labelIdx++];
      outLabelsA.push(aLabels[i]);
    }
  }
  const outLabelsB: string[] = [];
  for (let i = 0; i < b.ndim; i++) {
    if (!bLabels[i]) {
      bLabels[i] = allLabels[labelIdx++];
      outLabelsB.push(bLabels[i]);
    }
  }

  const eq = `${aLabels.join('')},${bLabels.join('')}->${outLabelsA.join('')}${outLabelsB.join('')}`;
  return einsum(eq, a, b);
}

export function multiDot(arrays: NdArrayLike[]): NdArrayLike {
  if (arrays.length === 0) throw new Error('multiDot requires at least one array');
  if (arrays.length === 1) return arrays[0];
  let result = arrays[0];
  for (let i = 1; i < arrays.length; i++) {
    result = nativeMatmul(toActiveBackend(result), toActiveBackend(arrays[i])) as unknown as NdArrayLike;
  }
  return result;
}

export function cond(a: NdArrayLike, p?: number | 'fro'): number {
  if (a.ndim !== 2) throw new Error('cond requires a 2-D array');
  const [u, s, vh] = baseLinalg.svd(a);
  void u; void vh;
  const sData = flatData(s);
  if (sData.length === 0) return Number.POSITIVE_INFINITY;
  const [sMin, sMax] = minMaxValues(sData);
  if (sMin === 0) return Number.POSITIVE_INFINITY;
  if (p === undefined || p === 2) return sMax / sMin;
  // For other norms, fall back to norm(A) * norm(inv(A))
  const normA = baseLinalg.norm(a, p === 'fro' ? 'fro' : String(p));
  const invA = baseLinalg.inv(a);
  const normInvA = baseLinalg.norm(invA, p === 'fro' ? 'fro' : String(p));
  return normA * normInvA;
}

export function eigh(a: NdArrayLike): { values: NdArrayLike; vectors: NdArrayLike } {
  // For real symmetric matrices, eig gives real eigenvalues/vectors
  const result = eig(a);
  return { values: result.valuesReal, vectors: result.vectorsReal };
}

export function eigvals(a: NdArrayLike): { real: NdArrayLike; imag: NdArrayLike } {
  const result = eig(a);
  return { real: result.valuesReal, imag: result.valuesImag };
}

export function eigvalsh(a: NdArrayLike): NdArrayLike {
  const result = eig(a);
  return result.valuesReal;
}

export function vdot(a: NdArrayLike, b: NdArrayLike): number {
  if (typeof nativeKernelVdot === 'function') {
    return nativeKernelVdot(toActiveBackend(a), toActiveBackend(b)) as number;
  }
  const av = flatData(ravel(a));
  const bv = flatData(ravel(b));
  if (av.length !== bv.length) {
    throw new Error(`vdot requires vectors of the same length, got ${av.length} and ${bv.length}`);
  }
  let acc = 0;
  for (let i = 0; i < av.length; i++) acc += av[i] * bv[i];
  return acc;
}

export function inner(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  if (a.ndim === 0 || b.ndim === 0) return makeArray([a.item([]) * b.item([])], [], 'float64');
  if (a.shape[a.ndim - 1] !== b.shape[b.ndim - 1]) {
    throw new Error('inner: last dimensions must match');
  }
  return tensordot(a, b, [[a.ndim - 1], [b.ndim - 1]]);
}

export function vecdot(
  a: NdArrayLike,
  b: NdArrayLike,
  axis = -1,
): number | NdArrayLike {
  if (typeof nativeKernelVecdot === 'function') {
    const out = nativeKernelVecdot(toActiveBackend(a), toActiveBackend(b), axis) as NdArrayLike;
    return out.ndim === 0 ? out.item([]) : out;
  }
  const axA = normalizeAxis(axis, a.ndim);
  const axB = normalizeAxis(axis, b.ndim);
  if (a.shape[axA] !== b.shape[axB]) {
    throw new Error(`vecdot: axis dimensions must match, got ${a.shape[axA]} and ${b.shape[axB]}`);
  }
  const ma = moveaxis(a, axA, -1);
  const mb = moveaxis(b, axB, -1);
  const sa = Array.from(ma.shape);
  const sb = Array.from(mb.shape);
  const tail = sa[sa.length - 1];
  const pa = sa.slice(0, -1);
  const pb = sb.slice(0, -1);
  if (pa.length !== pb.length || pa.some((d, i) => d !== pb[i])) {
    throw new Error('vecdot currently requires broadcast-equal non-contracted dimensions');
  }
  const outer = product(pa);
  const av = flatData(ma);
  const bv = flatData(mb);
  const out = new Array<number>(outer);
  for (let o = 0; o < outer; o++) {
    let acc = 0;
    const base = o * tail;
    for (let i = 0; i < tail; i++) acc += av[base + i] * bv[base + i];
    out[o] = acc;
  }
  if (pa.length === 0) return out[0];
  return makeArray(out, pa, 'float64');
}

export function matvec(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return nativeMatmul(toActiveBackend(a), toActiveBackend(b)) as unknown as NdArrayLike;
}

export function vecmat(a: NdArrayLike, b: NdArrayLike): NdArrayLike {
  return nativeMatmul(toActiveBackend(a), toActiveBackend(b)) as unknown as NdArrayLike;
}

export function einsum_path(
  equation: string,
  ...operands: NdArrayLike[]
): [string[], string] {
  const path = ['einsum_path', ...operands.map((_, i) => String(i))];
  const summary = `einsum_path(${equation}): greedy path over ${operands.length} operands`;
  return [path, summary];
}

export function slogdet(a: NdArrayLike): { sign: number; logabsdet: number } {
  const detVal = baseLinalg.det(a);
  if (Number.isNaN(detVal)) return { sign: Number.NaN, logabsdet: Number.NaN };
  if (detVal === 0) return { sign: 0, logabsdet: Number.NEGATIVE_INFINITY };
  return { sign: detVal > 0 ? 1 : -1, logabsdet: Math.log(Math.abs(detVal)) };
}

export function matrix_power(a: NdArrayLike, n: number): NdArrayLike {
  if (!Number.isInteger(n)) throw new Error(`matrix_power exponent must be integer, got ${n}`);
  if (a.ndim !== 2 || a.shape[0] !== a.shape[1]) {
    throw new Error('matrix_power requires a square 2-D array');
  }
  const size = a.shape[0];
  if (n === 0) {
    const out = new Array<number>(size * size).fill(0);
    for (let i = 0; i < size; i++) out[i * size + i] = 1;
    return makeArray(out, [size, size], 'float64');
  }
  if (n < 0) return matrix_power(baseLinalg.inv(a), -n);

  let base = a;
  let exp = n;
  let result = matrix_power(a, 0);
  while (exp > 0) {
    if ((exp & 1) === 1) result = nativeMatmul(toActiveBackend(result), toActiveBackend(base)) as unknown as NdArrayLike;
    exp >>= 1;
    if (exp > 0) base = nativeMatmul(toActiveBackend(base), toActiveBackend(base)) as unknown as NdArrayLike;
  }
  return result;
}

export function tensorinv(a: NdArrayLike, ind = 2): NdArrayLike {
  if (!Number.isInteger(ind)) throw new Error(`tensorinv: ind must be an integer, got ${ind}`);
  const rank = a.ndim;
  const split = ind < 0 ? ind + rank : ind;
  if (split <= 0 || split >= rank) throw new Error(`tensorinv: ind must be in (0, ndim), got ${ind}`);
  const left = Array.from(a.shape.slice(0, split));
  const right = Array.from(a.shape.slice(split));
  const leftSize = product(left);
  const rightSize = product(right);
  if (leftSize !== rightSize) {
    throw new Error(`tensorinv: product of first axes (${leftSize}) must equal product of remaining axes (${rightSize})`);
  }
  const inv = baseLinalg.inv(a.reshape([leftSize, rightSize]));
  return inv.reshape([...right, ...left]);
}

export function tensorsolve(
  a: NdArrayLike,
  b: NdArrayLike,
  axes?: number[],
): NdArrayLike {
  const base = axes && axes.length > 0 ? transposeWithAxes(a, axes) : a;
  if (base.ndim < 2) throw new Error('tensorsolve requires an array with ndim >= 2');
  const bShape = Array.from(b.shape);
  const bSize = product(bShape);
  let split = 0;
  let leftSize = 1;
  for (let i = 0; i <= base.ndim; i++) {
    if (leftSize === bSize) {
      split = i;
      break;
    }
    if (i < base.ndim) leftSize *= base.shape[i];
  }
  if (leftSize !== bSize || split <= 0 || split >= base.ndim) {
    throw new Error('tensorsolve could not infer a valid split matching b shape');
  }
  const rightShape = Array.from(base.shape.slice(split));
  const rightSize = product(rightShape);
  if (leftSize !== rightSize) {
    throw new Error('tensorsolve requires square reshaped system');
  }
  const a2 = base.reshape([leftSize, rightSize]);
  const b2 = b.reshape([leftSize]);
  const x = baseLinalg.solve(a2, b2);
  return x.reshape(rightShape);
}

export function matrix_norm(
  x: NdArrayLike,
  ord: number | string = 'fro',
): number {
  return baseLinalg.norm(x, String(ord));
}

export function vector_norm(
  x: NdArrayLike,
  ord: number | string = 2,
): number {
  return baseLinalg.norm(ravel(x), String(ord));
}

export function svdvals(a: NdArrayLike): NdArrayLike {
  const [, s] = baseLinalg.svd(a);
  return s;
}

export const linalg = {
  ...baseLinalg,
  eig,
  lu,
  trace,
  outer,
  cross,
  kron,
  tensordot,
  multiDot,
  cond,
  eigh,
  eigvals,
  eigvalsh,
  slogdet,
  matrix_power,
  tensorinv,
  tensorsolve,
  matrix_norm,
  vector_norm,
  svdvals,
  diagonal: linalgDiagonal,
};

// ---------------------------------------------------------------------------
// Einsum (general explicit-index implementation)
// ---------------------------------------------------------------------------

function forEachIndex(shape: readonly number[], fn: (indices: number[]) => void): void {
  const total = product(shape);
  for (let i = 0; i < total; i++) fn(unflattenIndex(i, shape));
}

type ParsedEinsumTerm = {
  before: string[];
  after: string[];
  hasEllipsis: boolean;
};

function parseEinsumTerm(term: string): ParsedEinsumTerm {
  const before: string[] = [];
  const after: string[] = [];
  let hasEllipsis = false;
  let i = 0;

  while (i < term.length) {
    if (term.slice(i, i + 3) === '...') {
      if (hasEllipsis) {
        throw new Error(`invalid einsum term '${term}': multiple ellipsis are not allowed`);
      }
      hasEllipsis = true;
      i += 3;
      continue;
    }
    const label = term[i];
    if (!/[A-Za-z]/.test(label)) {
      throw new Error(`invalid einsum label '${label}' in term '${term}'`);
    }
    if (hasEllipsis) after.push(label);
    else before.push(label);
    i += 1;
  }

  return { before, after, hasEllipsis };
}

function applyLabelDimBroadcast(
  labelDim: Map<string, number>,
  label: string,
  dim: number,
): void {
  const prev = labelDim.get(label);
  if (prev === undefined) {
    labelDim.set(label, dim);
    return;
  }
  if (prev === dim) return;
  if (prev === 1) {
    labelDim.set(label, dim);
    return;
  }
  if (dim === 1) return;
  throw new Error(`dimension mismatch for label '${label}': ${prev} vs ${dim}`);
}

export function einsum(equation: string, ...operands: NdArrayLike[]): NdArrayLike {
  const parts = equation.split('->');
  if (parts.length > 2) throw new Error(`invalid einsum equation: ${equation}`);
  const inputTerms = parts[0].split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  if (inputTerms.length !== operands.length) {
    throw new Error(`equation expects ${inputTerms.length} operands, got ${operands.length}`);
  }
  const parsedTerms = inputTerms.map(parseEinsumTerm);
  const ellipsisDimsPerOperand = parsedTerms.map((parsed, opi) => {
    const explicit = parsed.before.length + parsed.after.length;
    const ndim = operands[opi].shape.length;
    const dims = ndim - explicit;
    if (dims < 0) {
      throw new Error(
        `operand ${opi} has ndim=${ndim} but equation term '${inputTerms[opi]}' has ${explicit} explicit labels`,
      );
    }
    if (!parsed.hasEllipsis && dims !== 0) {
      throw new Error(
        `operand ${opi} has ndim=${ndim} but equation term '${inputTerms[opi]}' has ${explicit} labels`,
      );
    }
    return dims;
  });
  const ellipsisLen = ellipsisDimsPerOperand.reduce((mx, cur) => Math.max(mx, cur), 0);
  const ellipsisLabels = Array.from({ length: ellipsisLen }, (_, i) => `@ellipsis${i}`);

  const operandAxisLabels: string[][] = [];
  const labelDim = new Map<string, number>();
  const labelCount = new Map<string, number>();

  for (let opi = 0; opi < operands.length; opi++) {
    const parsed = parsedTerms[opi];
    const shape = Array.from(operands[opi].shape);
    const ellipsisDims = ellipsisDimsPerOperand[opi];
    const axisLabels = new Array<string>(shape.length);
    const localDims = new Map<string, number>();

    let axis = 0;
    for (const label of parsed.before) {
      axisLabels[axis] = label;
      axis += 1;
    }

    if (parsed.hasEllipsis) {
      const offset = ellipsisLen - ellipsisDims;
      for (let i = 0; i < ellipsisDims; i++) {
        axisLabels[axis] = ellipsisLabels[offset + i];
        axis += 1;
      }
    }

    for (const label of parsed.after) {
      axisLabels[axis] = label;
      axis += 1;
    }

    operandAxisLabels.push(axisLabels);

    for (let i = 0; i < axisLabels.length; i++) {
      const label = axisLabels[i];
      const dim = shape[i];
      const local = localDims.get(label);
      if (local !== undefined && local !== dim) {
        throw new Error(`repeated label '${label}' must have identical dimensions, got ${local} and ${dim}`);
      }
      localDims.set(label, dim);
      labelCount.set(label, (labelCount.get(label) ?? 0) + 1);
      applyLabelDimBroadcast(labelDim, label, dim);
    }
  }

  const outLabels = (() => {
    if (parts[1] === undefined) {
      return [
        ...ellipsisLabels,
        ...Array.from(labelCount.entries())
          .filter(([label, count]) => count === 1 && !label.startsWith('@ellipsis'))
          .map(([label]) => label)
          .sort(),
      ];
    }
    const parsedOut = parseEinsumTerm(parts[1].trim());
    const labels = [
      ...parsedOut.before,
      ...(parsedOut.hasEllipsis ? ellipsisLabels : []),
      ...parsedOut.after,
    ];
    const seen = new Set<string>();
    for (const label of labels) {
      if (seen.has(label)) throw new Error(`output term has duplicate label '${label}'`);
      if (!labelDim.has(label)) {
        throw new Error(`output label '${label}' does not appear in any input`);
      }
      seen.add(label);
    }
    return labels;
  })();

  const allLabels = Array.from(labelDim.keys());
  const contracted = allLabels.filter((l) => !outLabels.includes(l));
  const outShape = outLabels.map((l) => labelDim.get(l) ?? 1);
  const contractedShape = contracted.map((l) => labelDim.get(l) ?? 1);
  const outData = new Array<number>(product(outShape));

  forEachIndex(outShape, (outIdx) => {
    const env = new Map<string, number>();
    for (let i = 0; i < outLabels.length; i++) env.set(outLabels[i], outIdx[i]);

    let accum = 0;
    forEachIndex(contractedShape, (ctrIdx) => {
      for (let i = 0; i < contracted.length; i++) env.set(contracted[i], ctrIdx[i]);
      let term = 1;
      for (let opi = 0; opi < operands.length; opi++) {
        const shape = operands[opi].shape;
        const labels = operandAxisLabels[opi];
        const idx = labels.map((label, axis) => {
          const dim = shape[axis];
          const raw = env.get(label) ?? 0;
          return dim === 1 ? 0 : raw;
        });
        term *= operands[opi].item(idx);
      }
      accum += term;
    });

    outData[flatIndex(outIdx, outShape)] = accum;
  });

  return makeArray(outData, outShape, 'float64');
}

// ---------------------------------------------------------------------------

// Linalg diagonal compatibility helper.
export function linalgDiagonal(a: NdArrayLike, offset = 0): NdArrayLike {
  if (a.ndim !== 2) throw new Error(`linalg.diagonal requires a 2-D array, got ${a.ndim}-D`);
  const [rows, cols] = a.shape;
  const out: number[] = [];
  for (let i = 0; i < rows; i++) {
    const j = i + offset;
    if (j >= 0 && j < cols) out.push(a.item([i, j]));
  }
  return makeArray(out, [out.length], a.dtype);
}
