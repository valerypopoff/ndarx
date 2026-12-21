/** Private numerical helpers shared by the experimental linalg owner and compatibility callers. */

import { linalg as baseLinalg } from './api.js';
import { flatData, makeArray } from './p2-internal.js';

export function estimateEigenvaluesFallback(
  mat: readonly number[],
  n: number,
): { valuesReal: number[]; valuesImag: number[] } {
  if (n === 0) {
    return { valuesReal: [], valuesImag: [] };
  }
  if (n === 1) {
    return { valuesReal: [mat[0] ?? 0], valuesImag: [0] };
  }

  const idx = (r: number, c: number): number => r * n + c;
  const tol = 1e-12;
  const blockTol = 1e-9;
  const maxIter = Math.max(4096, 2048 * n);

  const matmul = (left: readonly number[], right: readonly number[]): number[] => {
    const out = new Array<number>(n * n).fill(0);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < n; k++) {
        const lv = left[idx(i, k)];
        if (lv === 0) continue;
        for (let j = 0; j < n; j++) out[idx(i, j)] += lv * right[idx(k, j)];
      }
    }
    return out;
  };

  let ak = Array.from(mat);
  for (let iter = 0; iter < maxIter; iter++) {
    let converged = true;
    for (let i = 1; i < n; i++) {
      const sub = Math.abs(ak[idx(i, i - 1)]);
      const scale = Math.abs(ak[idx(i - 1, i - 1)]) + Math.abs(ak[idx(i, i)]) + 1;
      if (sub <= tol * scale) ak[idx(i, i - 1)] = 0;
      else converged = false;
    }
    if (converged) break;

    const a = ak[idx(n - 2, n - 2)];
    const b = ak[idx(n - 2, n - 1)];
    const c = ak[idx(n - 1, n - 2)];
    const d = ak[idx(n - 1, n - 1)];
    const tr = a + d;
    const det = a * d - b * c;
    const disc = tr * tr - 4 * det;
    let mu = d;
    if (disc >= 0) {
      const root = Math.sqrt(disc);
      const lam1 = (tr + root) / 2;
      const lam2 = (tr - root) / 2;
      mu = Math.abs(lam1 - d) < Math.abs(lam2 - d) ? lam1 : lam2;
    }

    const shifted = ak.slice();
    for (let i = 0; i < n; i++) shifted[idx(i, i)] -= mu;
    const [q, r] = baseLinalg.qr(makeArray(shifted, [n, n], 'float64'));
    ak = matmul(flatData(r), flatData(q));
    for (let i = 0; i < n; i++) ak[idx(i, i)] += mu;
  }

  const valuesReal: number[] = [];
  const valuesImag: number[] = [];
  for (let i = 0; i < n;) {
    const sub = i < n - 1 ? Math.abs(ak[idx(i + 1, i)]) : 0;
    const scale = Math.abs(ak[idx(i, i)]) + (i < n - 1 ? Math.abs(ak[idx(i + 1, i + 1)]) : 0) + 1;
    if (i < n - 1 && sub > blockTol * scale) {
      const a00 = ak[idx(i, i)];
      const a01 = ak[idx(i, i + 1)];
      const a10 = ak[idx(i + 1, i)];
      const a11 = ak[idx(i + 1, i + 1)];
      const tr = a00 + a11;
      const det = a00 * a11 - a01 * a10;
      const disc = tr * tr - 4 * det;
      if (disc >= 0) {
        const root = Math.sqrt(disc);
        valuesReal.push((tr + root) / 2, (tr - root) / 2);
        valuesImag.push(0, 0);
      } else {
        valuesReal.push(tr / 2, tr / 2);
        const im = Math.sqrt(-disc) / 2;
        valuesImag.push(im, -im);
      }
      i += 2;
    } else {
      valuesReal.push(ak[idx(i, i)]);
      valuesImag.push(0);
      i += 1;
    }
  }

  return { valuesReal, valuesImag };
}
