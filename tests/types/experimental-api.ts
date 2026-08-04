import { array } from 'ndarx/experimental';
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
