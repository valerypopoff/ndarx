/**
 * Checked nested-number input normalization.
 *
 * This is deliberately lower-level than either the broad experimental API or
 * the p2 domain modules. Both can use it without making p2-internal depend on
 * the experimental API implementation.
 */

import {
  MAX_ARRAY_RANK,
  checkedJsNumberStagingSize,
} from './allocation-guards.js';

export interface FlattenedNestedArray {
  flat: number[];
  shape: number[];
}

/** Infer a checked nested-array shape and flatten its numeric leaves. */
export function inferShapeAndFlatten(data: unknown): FlattenedNestedArray {
  if (typeof data === 'number') {
    return { flat: [data], shape: [] };
  }
  if (!Array.isArray(data)) {
    throw new Error('array(): data must be a number or nested array of numbers');
  }
  const shape: number[] = [];
  let current: unknown = data;

  // Walk down the first element to infer shape.
  while (Array.isArray(current)) {
    if (shape.length === MAX_ARRAY_RANK) {
      throw new Error(`array input rank exceeds the cross-backend limit of ${MAX_ARRAY_RANK}`);
    }
    const length = current.length;
    shape.push(length);
    if (length === 0) break;
    current = current[0];
  }

  // Validate metadata and allocation before recursively traversing the input.
  const totalSize = checkedJsNumberStagingSize(shape, 'array input');
  const flat = new Array<number>(totalSize);
  flattenRecursiveInto(data, shape, 0, flat, { idx: 0 });
  return { flat, shape };
}

function flattenRecursiveInto(
  data: unknown,
  shape: readonly number[],
  depth: number,
  out: number[],
  ref: { idx: number },
): void {
  if (depth === shape.length) {
    if (typeof data !== 'number') {
      throw new Error(
        `array(): expected number at depth ${depth}, got ${typeof data}`,
      );
    }
    out[ref.idx++] = data;
    return;
  }
  if (!Array.isArray(data)) {
    throw new Error(
      `array(): expected array at depth ${depth}, got ${typeof data}`,
    );
  }
  const actualLength = data.length;
  if (actualLength !== shape[depth]) {
    throw new Error(
      `array(): inconsistent array size at depth ${depth}: expected ${shape[depth]}, got ${actualLength}`,
    );
  }
  for (let index = 0; index < shape[depth]; index++) {
    flattenRecursiveInto(data[index], shape, depth + 1, out, ref);
  }
}
