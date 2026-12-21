import type { DTypeLike } from './dtypes.js';
import type { ExperimentalNdArray } from './ndarray.js';
export type { ExperimentalNdArray, RawNdArray } from './ndarray.js';

/** NumPy-like ndarray typing alias for TypeScript users. */
export type NDArray = ExperimentalNdArray;

/** NumPy-like dtype typing alias for TypeScript users. */
export type DTypeLikeT = DTypeLike;

/** NumPy-like axis parameter typing. */
export type AxisLike = number | readonly number[];

/** NumPy-like shape parameter typing. */
export type ShapeLike = number | readonly number[];

/** Nested array-like numeric input. */
export type ArrayLike =
  | number
  | readonly number[]
  | readonly (readonly number[])[]
  | readonly (readonly (readonly number[])[])[];

/** NumPy-like frombuffer option typing. */
export interface FromBufferOptions {
  dtype?: DTypeLike;
  count?: number;
  offset?: number;
}
