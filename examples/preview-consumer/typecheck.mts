import { divide, fromFloat32Array, fromFloat64Array, matmul, mean, min, max, std, subtract, toTypedArray } from 'ndarx';

const samples = fromFloat64Array(new Float64Array(16), [2, 8]);
const averages = mean(samples, { axis: 0 });
const output: Float64Array = toTypedArray(averages);
if (output.length !== 8) throw new Error('Unexpected result shape');
const scales = std(samples, { axis: 0 });
const standardized = divide(subtract(samples, averages), scales);
const correlations = divide(matmul(standardized.T.copy(), standardized), 2);
const matrix: Float64Array = toTypedArray(correlations);
if (matrix.length !== 64) throw new Error('Unexpected correlation shape');

// The bounded Float32 numerical slice preserves dtype through typed export.
const float32Copy: Float32Array = toTypedArray(fromFloat32Array(new Float32Array(6), [2, 3]).T.copy());
if (float32Copy.length !== 6) throw new Error('Unexpected Float32 copy shape');
const float32Samples = fromFloat32Array(new Float32Array(16), [2, 8]);
const lines = float32Samples.T.copy();
const float32Normalized = divide(subtract(float32Samples, mean(lines, { axis: 1 })), std(lines, { axis: 1 }));
const float32Correlation: Float32Array = toTypedArray(divide(matmul(float32Normalized.T.copy(), float32Normalized), 2));
if (float32Correlation.length !== 64) throw new Error('Unexpected Float32 correlation shape');
const projected = matmul(float32Normalized, fromFloat32Array(new Float32Array(16), [8, 2]));
const scores = projected.T.copy();
const full: Float32Array = toTypedArray(projected);
const summary: Float32Array[] = [mean(scores, { axis: 1 }), std(scores, { axis: 1 }),
  min(scores, { axis: 1 }), max(scores, { axis: 1 })].map(vector => toTypedArray(vector));
// @ts-expect-error Float32 full output cannot be treated as a Float64 vector
const widened: Float64Array = full;
// @ts-expect-error cross-dtype array arithmetic is deliberately rejected
subtract(float32Samples, samples);
