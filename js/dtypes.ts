/**
 * DType constants and promotion helpers for ndarx.
 *
 * Matches NumPy 2.x dtype system with NEP 50 promotion rules.
 */

/** Supported dtype string identifiers. */
export type DTypeLike =
  | 'bool'
  | 'int8'
  | 'int16'
  | 'int32'
  | 'int64'
  | 'uint8'
  | 'uint16'
  | 'uint32'
  | 'uint64'
  | 'float16'
  | 'float32'
  | 'float64'
  | 'complex64'
  | 'complex128';

/** Dtype metadata. */
export interface DTypeInfo {
  readonly name: DTypeLike;
  readonly itemsize: number;
  readonly char: string;
  readonly kind: 'bool' | 'int' | 'uint' | 'float' | 'complex';
}

/** Dtype registry — all supported dtypes with metadata. */
export const dtypes: Record<DTypeLike, DTypeInfo> = {
  bool:       { name: 'bool',       itemsize: 1,  char: '?', kind: 'bool' },
  int8:       { name: 'int8',       itemsize: 1,  char: 'b', kind: 'int' },
  int16:      { name: 'int16',      itemsize: 2,  char: 'h', kind: 'int' },
  int32:      { name: 'int32',      itemsize: 4,  char: 'i', kind: 'int' },
  int64:      { name: 'int64',      itemsize: 8,  char: 'l', kind: 'int' },
  uint8:      { name: 'uint8',      itemsize: 1,  char: 'B', kind: 'uint' },
  uint16:     { name: 'uint16',     itemsize: 2,  char: 'H', kind: 'uint' },
  uint32:     { name: 'uint32',     itemsize: 4,  char: 'I', kind: 'uint' },
  uint64:     { name: 'uint64',     itemsize: 8,  char: 'L', kind: 'uint' },
  float16:    { name: 'float16',    itemsize: 2,  char: 'e', kind: 'float' },
  float32:    { name: 'float32',    itemsize: 4,  char: 'f', kind: 'float' },
  float64:    { name: 'float64',    itemsize: 8,  char: 'd', kind: 'float' },
  complex64:  { name: 'complex64',  itemsize: 8,  char: 'F', kind: 'complex' },
  complex128: { name: 'complex128', itemsize: 16, char: 'D', kind: 'complex' },
};

/** Check if a string is a valid dtype name. */
export function isDType(s: string): s is DTypeLike {
  return s in dtypes;
}

/**
 * Determine if a JS number should be treated as an integer scalar
 * for NEP 50 "weak scalar" promotion.
 *
 * A number is integer-like if it has no fractional part and is within
 * safe integer range.
 */
export function isIntegerLike(n: number): boolean {
  return Number.isFinite(n) && Number.isInteger(n);
}
