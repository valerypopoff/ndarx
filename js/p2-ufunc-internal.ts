/**
 * Private map helpers shared by the experimental ufunc owner and the
 * compatibility barrel's remaining long-tail functions.
 *
 * This module is intentionally domain-local: it may depend on indexing's
 * broadcast implementation, but it must not depend on p2-core or a public
 * entry point.
 */

import type { DTypeLike } from './dtypes.js';
import type { NdArrayLike } from './p2-internal.js';
import { flatData, makeArray } from './p2-internal.js';
import { broadcastArrays } from './p2-indexing.js';

export function unaryMap(
  a: NdArrayLike,
  fn: (value: number) => number,
  dtype: DTypeLike | string = a.dtype,
): NdArrayLike {
  return makeArray(flatData(a).map(fn), a.shape, dtype);
}

export function binaryMap(
  a: NdArrayLike,
  b: NdArrayLike,
  fn: (left: number, right: number) => number,
  dtype: DTypeLike | string = a.dtype,
): NdArrayLike {
  // Keep the no-broadcast path in the caller's representation. Besides
  // avoiding an unnecessary promote/broadcast round-trip, this preserves
  // IEEE-754 sign bits that a JS-owned NdArrayLite can still carry (notably
  // for copysign/signbit's signed-NaN handling).
  const sameShape = a.ndim === b.ndim && a.shape.every((dim, i) => dim === b.shape[i]);
  if (sameShape) {
    const leftData = flatData(a);
    const rightData = flatData(b);
    const out = new Array<number>(leftData.length);
    for (let i = 0; i < leftData.length; i++) out[i] = fn(leftData[i], rightData[i]);
    return makeArray(out, a.shape, dtype);
  }
  const [left, right] = broadcastArrays(a, b);
  const leftData = flatData(left);
  const rightData = flatData(right);
  const out = new Array<number>(leftData.length);
  for (let i = 0; i < leftData.length; i++) out[i] = fn(leftData[i], rightData[i]);
  return makeArray(out, left.shape, dtype);
}
