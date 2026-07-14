#!/usr/bin/env node

import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const np = require(join(process.cwd(), 'dist', 'index.js'));

const encodeNumber = (value) => {
  if (Number.isNaN(value)) return 'NaN';
  if (value === Number.POSITIVE_INFINITY) return 'Infinity';
  if (value === Number.NEGATIVE_INFINITY) return '-Infinity';
  if (Object.is(value, -0)) return '-0';
  return value;
};

const serializeArray = (value) => ({
  dtype: value.dtype,
  shape: [...value.shape],
  strides: [...value.strides],
  size: value.size,
  nbytes: value.nbytes,
  isView: value.isView,
  isCContiguous: value.isCContiguous,
  isFContiguous: value.isFContiguous,
  values: Array.from(value.toF64Array(), encodeNumber),
});

const captureError = (operation) => {
  try {
    operation();
    return { threw: false };
  } catch (error) {
    const value = error instanceof Error ? error : new Error(String(error));
    return {
      threw: true,
      name: value.name,
      code: typeof value.code === 'string' ? value.code : null,
      messageCategory: value.message.split(':', 1)[0],
    };
  }
};

const base = np.array([[1, 2, 3], [4, 5, 6]], 'float64');
const reverse = base.getItem('::-1, ::-1');
const broadcastSource = np.array([10, 20, 30], 'float64');
const broadcast = np.broadcastTo(broadcastSource, [2, 3]);
const uintRange = np.arange(0, 3, 1, 'uint32');
const castIntegers = np.array([0, 1, 2], 'float64').astype('int32');
const vector = np.array([1, 2, 3], 'float64');

const cases = {
  nestedArray: serializeArray(base),
  transpose: serializeArray(base.T),
  reverse: serializeArray(reverse),
  broadcast: serializeArray(broadcast),
  standardDeviation: serializeArray(np.std(base, { axis: 0 })),
  matrixMultiply: serializeArray(
    np.matmul(base, np.array([[1, 0], [0, 1], [1, 1]], 'float64')),
  ),
  uint32Range: serializeArray(uintRange),
  recordedCast: serializeArray(castIntegers),
  rankZeroDot: serializeArray(np.dot(vector, vector)),
};

const aliasing = {
  transposeShares: base.T.sharesMemory(base),
  reverseShares: reverse.sharesMemory(base),
  copyShares: base.copy().sharesMemory(base),
  broadcastShares: broadcast.sharesMemory(broadcastSource),
};

const errors = {
  raggedArray: captureError(() => np.array([[1], [2, 3]], 'float64')),
  invalidReshape: captureError(() => base.reshape([5])),
  invalidBroadcast: captureError(() => np.broadcastTo(base, [4, 4])),
  mutateFacade: captureError(() => { broadcast.shape = [1, 6]; }),
  fractionalIntegerRange: captureError(() => np.arange(0, 3, 0.5, 'int32')),
};

const surface = {
  isSupportedInstance: base instanceof np.NdArray,
  rawMutationMethodHidden: typeof base.setItemScalar === 'undefined',
  shapeFrozen: Object.isFrozen(base.shape),
  shapeReferentiallyStable: base.shape === base.shape,
  stridesFrozen: Object.isFrozen(base.strides),
  stridesReferentiallyStable: base.strides === base.strides,
};

process.stdout.write(`${JSON.stringify({
  backend: {
    tier: np.tier,
    wasmFlavor: np.wasmTierFlavor,
  },
  cases,
  aliasing,
  errors,
  surface,
})}\n`);
