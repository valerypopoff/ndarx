import type { SupportedDType } from './dtypes.js';

export type SupportedList = number | number[] | number[][] | number[][][];

type SupportedCastTarget<DType extends SupportedDType> =
  [DType] extends ['bool'] ? 'int32'
    : [DType] extends ['int32'] ? 'float64'
      : [DType] extends ['uint32'] ? 'float32'
        : [DType] extends ['float64'] ? 'int32'
          : never;

interface SupportedNdArrayBase<DType extends SupportedDType> {
  readonly shape: readonly number[];
  readonly strides: readonly number[];
  readonly dtype: DType;
  readonly ndim: number;
  readonly size: number;
  readonly nbytes: number;
  readonly itemSize: number;
  readonly isView: boolean;
  readonly isCContiguous: boolean;
  readonly isFContiguous: boolean;

  item(indices: number[]): number;
  toF64Array(): number[] | Float64Array;
  astype<Target extends SupportedCastTarget<DType>>(dtype: Target): SupportedNdArray<Target>;

  sharesMemory(other: SupportedNdArray): boolean;
  mayShareMemory(other: SupportedNdArray): boolean;
}

interface SupportedFloat64Capabilities {
  readonly T: SupportedNdArray<'float64'>;
  tolist(): SupportedList;
  reshape(shape: number[]): SupportedNdArray<'float64'>;
  flatten(): SupportedNdArray<'float64'>;
  copy(): SupportedNdArray<'float64'>;

  getItem(index: number | string): SupportedNdArray<'float64'>;
  booleanMask(mask: SupportedNdArray<'bool'>): SupportedNdArray<'float64'>;
  take(indices: number[], axis: number): SupportedNdArray<'float64'>;
}

type SupportedCapabilities<DType extends SupportedDType> =
  DType extends 'float64' ? SupportedFloat64Capabilities : object;

/**
 * Array contract exposed by the supported package root.
 *
 * The selected backend object contains additional implementation and
 * experimental methods at runtime. They are deliberately absent here until a
 * public-contract record and cross-backend evidence promote them. Dtype-specific
 * values expose only the operations with a recorded role for that dtype.
 */
export type SupportedNdArray<
  DType extends SupportedDType = SupportedDType,
> = SupportedNdArrayBase<DType> & SupportedCapabilities<DType>;
