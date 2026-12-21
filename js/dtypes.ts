/**
 * DType constants and supported-dtype helpers for ndarx.
 *
 * Matches NumPy 2.x dtype system with NEP 50 promotion rules.
 */

/**
 * Dtype labels accepted by the supported alpha facade.
 *
 * Support remains operation-specific: membership in this union means the
 * label has at least one contracted role, not that every operation accepts
 * every dtype.
 */
export type SupportedDType =
  | 'bool'
  | 'int32'
  | 'uint8'
  | 'uint32'
  | 'float32'
  | 'float64';

/** Dtype labels retained only for the experimental compatibility surface. */
export type ExperimentalDType =
  | 'int8'
  | 'int16'
  | 'int64'
  | 'uint16'
  | 'uint64'
  | 'float16'
  | 'complex64'
  | 'complex128';

/**
 * Full implementation dtype inventory.
 *
 * This alias is intentionally exported only from `ndarx/experimental`. Stable
 * APIs use `SupportedDType` or a narrower operation-specific subtype.
 */
export type DTypeLike = SupportedDType | ExperimentalDType;

/** Dtypes with direct alpha construction evidence. */
export type SupportedConstructionDType = 'bool' | 'int32' | 'float32' | 'float64';

/** Dtypes with direct alpha range-construction evidence. */
export type SupportedRangeDType = 'int32' | 'uint32' | 'float64';

/** Dtypes covered by the narrow NumPy-style `frombuffer` contract. */
export type SupportedFromBufferDType = 'uint8' | 'float64';

/** Dtype metadata. */
export interface DTypeInfo {
  readonly name: DTypeLike;
  readonly itemsize: number;
  readonly char: string;
  readonly kind: 'bool' | 'int' | 'uint' | 'float' | 'complex';
}

/** Full implementation dtype registry, including experimental labels. */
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

/** Stable dtype metadata, excluding implementation-only labels. */
export type SupportedDTypeInfo = Omit<DTypeInfo, 'name'> & {
  readonly name: SupportedDType;
};

const SUPPORTED_DTYPE_NAMES = [
  'bool',
  'int32',
  'uint8',
  'uint32',
  'float32',
  'float64',
] as const satisfies readonly SupportedDType[];

/** Metadata for dtype labels that have at least one supported alpha role. */
export const supportedDtypes: Readonly<Record<SupportedDType, SupportedDTypeInfo>> =
  Object.freeze(Object.fromEntries(
    SUPPORTED_DTYPE_NAMES.map((name) => [name, Object.freeze({ ...dtypes[name] })]),
  ) as Record<SupportedDType, SupportedDTypeInfo>);

/** Check if a string is a valid dtype name. */
export function isDType(s: string): s is DTypeLike {
  return Object.hasOwn(dtypes, s);
}

/** Check whether a string is part of the supported alpha dtype inventory. */
export function isSupportedDType(s: string): s is SupportedDType {
  return Object.hasOwn(supportedDtypes, s);
}

/**
 * Determine if a JS number should be treated as an integer scalar
 * for NEP 50 "weak scalar" promotion.
 *
 * A number is integer-like if it has no fractional part and is within
 * safe integer range.
 */
export function isIntegerLike(n: number): boolean {
  return Number.isSafeInteger(n);
}
