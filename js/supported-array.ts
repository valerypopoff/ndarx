import type { SupportedDType } from './dtypes.js';

export type SupportedList<T = number> = T | T[] | T[][] | T[][][];

type SupportedCastTarget<DType extends SupportedDType> =
  [DType] extends ['bool'] ? 'int32'
    : [DType] extends ['int32' | 'float32'] ? 'float64'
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
  /** Logical C order, including strided views. Up to three axes. */
  tolist(): SupportedList<DType extends 'bool' ? boolean : number>;
  /** Independent, flat C-order data. Rejects NaN and infinity. */
  toJSON(): { dtype: DType; shape: number[]; data: (DType extends 'bool' ? boolean : number)[] };
  toF64Array(): number[] | Float64Array;
  astype<Target extends SupportedCastTarget<DType>>(dtype: Target): SupportedNdArray<Target>;

  sharesMemory(other: SupportedNdArray): boolean;
  mayShareMemory(other: SupportedNdArray): boolean;
}

interface SupportedFloatCapabilities<DType extends 'float32' | 'float64'> {
  readonly T: SupportedNdArray<DType>;
  reshape(shape: number[]): SupportedNdArray<DType>;
  /** Independent rank-one copy in logical C order, including strided views. */
  flatten(): SupportedNdArray<DType>;
  /** Independent C-contiguous copy of the logical view, preserving shape. */
  copy(): SupportedNdArray<DType>;

  getItem(index: number | string): SupportedNdArray<DType>;

  /** A vector mask selects rows. A same-shape matrix mask returns a flat selection. Both copy. */
  booleanMask(mask: SupportedNdArray<'bool'>): SupportedNdArray<DType>;
  /** Select rows and gather columns in the requested order in one copy. */
  booleanMask(mask: SupportedNdArray<'bool'>, columns: number[]): SupportedNdArray<DType>;
  take(indices: number[] | SupportedNdArray<'int32'>, axis: number): SupportedNdArray<DType>;
}

type SupportedCapabilities<DType extends SupportedDType> =
  DType extends 'float64' ? SupportedFloatCapabilities<'float64'>
    : DType extends 'float32' ? SupportedFloatCapabilities<'float32'> : object;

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
