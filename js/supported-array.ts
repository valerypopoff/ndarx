import type { SupportedDType } from './dtypes.js';

export type SupportedList<T = number> = T | T[] | T[][] | T[][][];

type SupportedCastTarget<DType extends SupportedDType> =
  [DType] extends ['bool'] ? 'int32'
    : [DType] extends ['int32' | 'float32'] ? 'float64'
      : [DType] extends ['uint32'] ? 'float32'
        : [DType] extends ['float64'] ? 'int32' | 'float32'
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

  /** Read one element. Omit indices only when the array has exactly one value.
   * @example n.std(x, { axis: 0 }).item() // for a vector x
   */
  item(): number;
  item(indices: readonly number[]): number;
  /** Logical C order, including strided views. Up to three axes. */
  tolist(): SupportedList<DType extends 'bool' ? boolean : number>;
  /** Independent, flat C-order data. Rejects NaN and infinity. */
  toJSON(): { dtype: DType; shape: number[]; data: (DType extends 'bool' ? boolean : number)[] };
  /** Explicit missing-value policy for HTTP responses. JSON.stringify stays strict.
   * @example result.toJSON({ nonFinite: 'null' })
   */
  toJSON(options: { nonFinite: 'null' }): { dtype: DType; shape: number[]; data: (DType extends 'bool' ? boolean : number | null)[] };
  toF64Array(): number[] | Float64Array;
  astype<Target extends SupportedCastTarget<DType>>(dtype: Target): SupportedNdArray<Target>;

  sharesMemory(other: SupportedNdArray): boolean;
  mayShareMemory(other: SupportedNdArray): boolean;
}

interface SupportedSelection<DType extends 'int32' | 'float32' | 'float64'> {
  /** Copy selected rows or flatten a same-shape selection.
   * @example ids.booleanMask(keep)
   */
  booleanMask(mask: SupportedNdArray<'bool'>): SupportedNdArray<DType>;
  booleanMask(mask: SupportedNdArray<'bool'>, columns: readonly number[]): SupportedNdArray<DType>;
  /** Basic slices share storage except strided Int32 results, which are packed for indexing.
   * A list gathers rows. Two lists gather paired matrix coordinates, broadcasting a singleton.
   * @example const best = argsort(scores, { descending: true }).getItem(':5')
   */
  getItem(index: number | string | readonly number[] | readonly [readonly number[], readonly number[]]): SupportedNdArray<DType>;
  /** Gather a list along one axis, preserving repeats and negative indices. */
  take(indices: readonly number[] | SupportedNdArray<'int32'>, axis: number): SupportedNdArray<DType>;
}

interface SupportedFloatCapabilities<DType extends 'float32' | 'float64'> extends SupportedSelection<DType> {
  readonly T: SupportedNdArray<DType>;
  /** Shared C-order view. Use x.copy().reshape(shape) for strided inputs.
   * @example x.reshape([2, -1])
   */
  reshape(shape: readonly number[]): SupportedNdArray<DType>;
  /** Independent rank-one copy in logical C order, including strided views. */
  flatten(): SupportedNdArray<DType>;
  /** Independent C-contiguous copy of the logical view, preserving shape. */
  copy(): SupportedNdArray<DType>;
}

type SupportedCapabilities<DType extends SupportedDType> =
  DType extends 'float64' ? SupportedFloatCapabilities<'float64'>
    : DType extends 'float32' ? SupportedFloatCapabilities<'float32'>
      : DType extends 'int32' ? SupportedSelection<'int32'> : object;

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
