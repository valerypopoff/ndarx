/**
 * Experimental array-composition helpers.
 *
 * These APIs combine existing backend concatenate/stack/split primitives while
 * retaining the historical Phase 2 compatibility behavior. They deliberately
 * own only the experimental composition surface; supported `concatenate` and
 * `stack` remain outside this module.
 */

import type { NdArrayLike } from './p2-internal.js';
import {
  isNdArrayLike,
  normalizeAxis,
  toActiveBackend,
  toActiveBackendAll,
} from './p2-internal.js';
import {
  NdArray,
  concatenate as nativeConcatenate,
  hstack as nativeHstack,
  split as nativeSplit,
  splitEqual as nativeSplitEqual,
  vstack as nativeVstack,
} from './loader.js';
import { squeeze } from './p2-indexing.js';

type ActiveBackendArray = InstanceType<typeof NdArray>;

function toActiveArray(a: NdArrayLike): ActiveBackendArray {
  return toActiveBackend(a) as unknown as ActiveBackendArray;
}

function toActiveArrays(arrays: NdArrayLike[]): ActiveBackendArray[] {
  return toActiveBackendAll(arrays) as unknown as ActiveBackendArray[];
}

/** Recursively assemble nested arrays using the historical depth-to-axis rule. */
export function block(arrays: unknown): NdArrayLike {
  function processBlock(input: unknown, depth: number): NdArrayLike {
    if (isNdArrayLike(input)) return input;
    if (!Array.isArray(input)) throw new Error('block input must be arrays or nested lists of arrays');
    if (input.length === 0) throw new Error('block requires non-empty arrays');
    const processed = input.map((item) => processBlock(item, depth + 1));
    return nativeConcatenate(
      toActiveArrays(processed),
      depth,
    ) as unknown as NdArrayLike;
  }

  return processBlock(arrays, 0);
}

function atLeast3d(a: NdArrayLike): NdArrayLike {
  if (a.ndim === 0) return a.reshape([1, 1, 1]);
  if (a.ndim === 1) return a.reshape([1, a.shape[0], 1]);
  if (a.ndim === 2) return a.reshape([a.shape[0], a.shape[1], 1]);
  return a;
}

export function dstack(arrays: NdArrayLike[]): NdArrayLike {
  if (arrays.length === 0) throw new Error('need at least one array to dstack');
  const prepared = arrays.map(atLeast3d);
  return nativeConcatenate(
    toActiveArrays(prepared),
    2,
  ) as unknown as NdArrayLike;
}

export function columnStack(arrays: NdArrayLike[]): NdArrayLike {
  if (arrays.length === 0) throw new Error('need at least one array to columnStack');
  const prepared = arrays.map((a) => {
    if (a.ndim === 1) return a.reshape([a.shape[0], 1]);
    if (a.ndim === 2) return a;
    throw new Error(`columnStack expects 1-D or 2-D inputs, got ${a.ndim}-D`);
  });
  return nativeHstack(
    toActiveArrays(prepared),
  ) as unknown as NdArrayLike;
}

export function rowStack(arrays: NdArrayLike[]): NdArrayLike {
  return nativeVstack(
    toActiveArrays(arrays),
  ) as unknown as NdArrayLike;
}

function splitOnAxis(
  a: NdArrayLike,
  indicesOrSections: number | number[],
  axis: number,
): NdArrayLike[] {
  const active = toActiveArray(a);
  if (typeof indicesOrSections === 'number') {
    return nativeSplitEqual(active, indicesOrSections, axis) as unknown as NdArrayLike[];
  }
  return nativeSplit(active, indicesOrSections, axis) as unknown as NdArrayLike[];
}

export function vsplit(
  a: NdArrayLike,
  indicesOrSections: number | number[],
): NdArrayLike[] {
  if (a.ndim < 2) throw new Error('vsplit only works on arrays of 2 or more dimensions');
  return splitOnAxis(a, indicesOrSections, 0);
}

export function hsplit(
  a: NdArrayLike,
  indicesOrSections: number | number[],
): NdArrayLike[] {
  const axis = a.ndim === 1 ? 0 : 1;
  return splitOnAxis(a, indicesOrSections, axis);
}

export function dsplit(
  a: NdArrayLike,
  indicesOrSections: number | number[],
): NdArrayLike[] {
  if (a.ndim < 3) throw new Error('dsplit only works on arrays of 3 or more dimensions');
  return splitOnAxis(a, indicesOrSections, 2);
}

export function unstack(a: NdArrayLike, axis = 0): NdArrayLike[] {
  const ax = normalizeAxis(axis, a.ndim);
  const out: NdArrayLike[] = [];
  for (let i = 0; i < a.shape[ax]; i++) {
    if (typeof a.indexAxis === 'function') {
      out.push(a.indexAxis(ax, i));
      continue;
    }
    const picked = a.take([i], ax);
    out.push(squeeze(picked, ax));
  }
  return out;
}
