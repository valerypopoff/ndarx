import { fromFloat64Array } from 'ndarx';
import { addIntoFloat64Array, copyToFloat64Array, interleaveFloat64Into, array, interp } from 'ndarx/experimental';
import type {
  ExperimentalNdArray,
  INdArray,
  NDArray,
  RawNdArray,
} from 'ndarx/experimental';
// @ts-expect-error raw experimental names must not widen the supported root
import type { ExperimentalNdArray as StableExperimentalNdArray } from 'ndarx';
// @ts-expect-error raw experimental names must not widen the supported root
import type { RawNdArray as StableRawNdArray } from 'ndarx';

const experimentalArray = array([1, 2], [2], 'int32');
const samples = Float64Array.of(1, 2);
const resampled: Float64Array = interp(samples, samples, samples);
const resampledArray: ExperimentalNdArray = interp(experimentalArray, experimentalArray, experimentalArray);
// @ts-expect-error all inputs must use the same representation
interp(samples, experimentalArray, samples);
// @ts-expect-error raw interpolation is Float64 only
interp(new Float32Array(2), samples, samples);
const vector = fromFloat64Array(new Float64Array(2), [2]);
const reused: Float64Array = addIntoFloat64Array(vector, vector, new Float64Array(2));
// @ts-expect-error output precision must match the kernel
addIntoFloat64Array(vector, vector, new Float32Array(2));
const copied: Float64Array = copyToFloat64Array(vector, reused);
// @ts-expect-error destination must preserve Float64 precision
copyToFloat64Array(vector, new Float32Array(2));
const interleaved: Float64Array = interleaveFloat64Into(copied, reused, 2, new Float64Array(4));
// @ts-expect-error destination is Float64 only
interleaveFloat64Into(copied, reused, 2, new Float32Array(4));
void interleaved;
const explicitExperimental: ExperimentalNdArray = experimentalArray;
const explicitRaw: RawNdArray = experimentalArray;
const compatibilityAlias: INdArray = explicitExperimental;
const numpyAlias: NDArray = explicitRaw;
const rawAliasToken: number = explicitRaw.bufferPtr();
const compatibilityAliasRawToken: number = compatibilityAlias.bufferPtr();
const numpyAliasRawToken: number = numpyAlias.bufferPtr();

void rawAliasToken;
void compatibilityAliasRawToken;
void numpyAliasRawToken;
