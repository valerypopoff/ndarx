import * as ndarx from 'ndarx';
import { arrayType } from './contract.mjs';

export function compute(input) {
  const started = performance.now();
  // Only the transferred worker snapshot is modified. Translate before
  // reduction so a rounded large mean cannot erase a small real signal.
  const { values, features } = input;
  for (let c = 0; c < features; c++) {
    const origin = values[c];
    let varies = false;
    for (let i = c; i < values.length; i += features) {
      if (values[i] !== origin) varies = true;
      values[i] -= origin;
    }
    if (!varies) throw new RangeError('columns require nonzero finite population scale');
  }
  const { dtype } = input;
  const single = dtype === 'float32';
  const typed = (array) => {
    if (array.dtype !== dtype) throw new Error('unexpected intermediate precision');
    return array;
  };
  const from = single ? ndarx.fromFloat32Array : ndarx.fromFloat64Array;
  const importStart = performance.now();
  const x = typed(from(values, [input.rows, features]));
  const w = typed(from(input.weights, [features, input.outputs]));
  const importMs = performance.now() - importStart;
  let transposeCopyMs = 0;
  const reductionInput = array => {
    if (!single) return array;
    const start = performance.now();
    const copy = typed(array.T.copy());
    transposeCopyMs += performance.now() - start;
    return copy;
  };
  const lines = reductionInput(x);
  const axis = single ? 1 : 0;
  const means = typed(ndarx.mean(lines, { axis }));
  const scales = typed(ndarx.std(lines, { axis, ddof: 0 }));
  for (const scale of ndarx.toTypedArray(scales)) {
    if (!Number.isFinite(scale) || scale <= 0) throw new RangeError('columns require nonzero finite population scale');
  }
  const centered = typed(ndarx.subtract(x, means));
  const z = typed(ndarx.divide(centered, scales));
  const projected = typed(ndarx.matmul(z, w));
  let outputs = [projected];
  if (input.mode === 'summary') {
    const scores = reductionInput(projected);
    outputs = [ndarx.mean, ndarx.std, ndarx.min, ndarx.max].map(op => typed(op(scores, { axis })));
  }
  const computed = performance.now();
  // Summary exports only four short vectors, never the whole projected matrix.
  const exported = outputs.map((array) => ndarx.toTypedArray(array));
  const stages = { computeMs: computed - started, exportMs: performance.now() - computed, importMs, transposeCopyMs };
  const backend = { tier: ndarx.tier, wasmFlavor: ndarx.wasmTierFlavor };
  const Type = arrayType(dtype);
  if (!exported.every(vector => vector instanceof Type && vector.every(Number.isFinite))) {
    throw new RangeError('projection must have finite results in requested dtype');
  }
  const transferBytes = exported.reduce((total, vector) => total + vector.byteLength, 0);
  const common = { mode: input.mode, shape: [input.rows, input.outputs], stages, backend,
    dtype, transferBytes, explicitGc: typeof global.gc === 'function' };
  return input.mode === 'full' ? { ...common, values: exported[0] }
    : { ...common, mean: exported[0], std: exported[1], min: exported[2], max: exported[3] };
}
