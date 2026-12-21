import type { NdArrayLike } from './p2-internal.js';
import { flatData, makeArray } from './p2-internal.js';

function membershipValues(element: NdArrayLike, testElements: NdArrayLike): number[] {
  const set = new Set(flatData(testElements));
  return flatData(element).map((value) => (set.has(value) ? 1 : 0));
}

/** Return a boolean array indicating whether each element occurs in the test set. */
export function isin(element: NdArrayLike, testElements: NdArrayLike): NdArrayLike {
  const values = membershipValues(element, testElements);
  return makeArray(values, element.shape, 'bool');
}

/** One-dimensional membership test, matching NumPy's flattened result shape. */
export function in1d(ar1: NdArrayLike, ar2: NdArrayLike): NdArrayLike {
  const values = membershipValues(ar1, ar2);
  return makeArray(values, [values.length], 'bool');
}

export function intersect1d(ar1: NdArrayLike, ar2: NdArrayLike): NdArrayLike {
  const other = new Set(flatData(ar2));
  const values = [...new Set(flatData(ar1).filter((value) => other.has(value)))].sort((a, b) => a - b);
  return makeArray(values, [values.length], ar1.dtype);
}

export function union1d(ar1: NdArrayLike, ar2: NdArrayLike): NdArrayLike {
  const values = [...new Set([...flatData(ar1), ...flatData(ar2)])].sort((a, b) => a - b);
  return makeArray(values, [values.length], ar1.dtype);
}

export function setdiff1d(ar1: NdArrayLike, ar2: NdArrayLike): NdArrayLike {
  const other = new Set(flatData(ar2));
  const values = [...new Set(flatData(ar1).filter((value) => !other.has(value)))].sort((a, b) => a - b);
  return makeArray(values, [values.length], ar1.dtype);
}

export function setxor1d(ar1: NdArrayLike, ar2: NdArrayLike): NdArrayLike {
  const a = flatData(ar1);
  const b = flatData(ar2);
  const setA = new Set(a);
  const setB = new Set(b);
  const values = [...new Set([
    ...a.filter((value) => !setB.has(value)),
    ...b.filter((value) => !setA.has(value)),
  ])].sort((left, right) => left - right);
  return makeArray(values, [values.length], ar1.dtype);
}
