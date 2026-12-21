/** Cross-backend allocation and metadata limits shared by the JS facade. */

export const MAX_ARRAY_BYTES = 1024 * 1024 * 1024;
export const MAX_ARRAY_RANK = 64;
export const JS_NUMBER_STAGING_BYTES_PER_ELEMENT = 8;
export const MAX_JS_NUMBER_STAGING_ELEMENTS = Math.floor(
  MAX_ARRAY_BYTES / JS_NUMBER_STAGING_BYTES_PER_ELEMENT,
);
export const INT32_MAX = 0x7fff_ffff;

const TYPED_ARRAY_PROTOTYPE = Object.getPrototypeOf(Uint8Array.prototype) as object;
const TYPED_ARRAY_LENGTH_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  'length',
)?.get;
const TYPED_ARRAY_BUFFER_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  'buffer',
)?.get;
const TYPED_ARRAY_NAME_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  Symbol.toStringTag,
)?.get;
const SHARED_ARRAY_BUFFER_BYTE_LENGTH_GETTER = typeof SharedArrayBuffer === 'undefined'
  ? undefined
  : Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype, 'byteLength')?.get;

export function intrinsicTypedArrayLength(value: ArrayBufferView): number {
  if (!TYPED_ARRAY_LENGTH_GETTER) throw new Error('TypedArray length getter is unavailable');
  try {
    return Number(TYPED_ARRAY_LENGTH_GETTER.call(value));
  } catch {
    throw new TypeError('expected a genuine TypedArray');
  }
}

export function intrinsicTypedArrayBuffer(value: ArrayBufferView): ArrayBufferLike {
  if (!TYPED_ARRAY_BUFFER_GETTER) throw new Error('TypedArray buffer getter is unavailable');
  try {
    return TYPED_ARRAY_BUFFER_GETTER.call(value) as ArrayBufferLike;
  } catch {
    throw new TypeError('expected a genuine TypedArray');
  }
}

export function intrinsicTypedArrayName(value: ArrayBufferView): string {
  if (!TYPED_ARRAY_NAME_GETTER) throw new Error('TypedArray name getter is unavailable');
  try {
    const name = TYPED_ARRAY_NAME_GETTER.call(value);
    if (typeof name !== 'string') throw new TypeError();
    return name;
  } catch {
    throw new TypeError('expected a genuine TypedArray');
  }
}

export function isSharedArrayBuffer(value: ArrayBufferLike): value is SharedArrayBuffer {
  if (!SHARED_ARRAY_BUFFER_BYTE_LENGTH_GETTER) return false;
  try {
    SHARED_ARRAY_BUFFER_BYTE_LENGTH_GETTER.call(value);
    return true;
  } catch {
    return false;
  }
}

export function validateMetadataVectorLength(
  value: { readonly length: number },
  context: string,
  maxLength = MAX_ARRAY_RANK,
): number {
  const { length } = value;
  if (!Number.isSafeInteger(length) || length < 0 || length > maxLength) {
    throw new Error(`${context}: metadata length ${length} exceeds the limit of ${maxLength}`);
  }
  return length;
}

export function snapshotNumberVector(
  value: readonly number[],
  context: string,
  maxLength = MAX_ARRAY_RANK,
): number[] {
  const length = validateMetadataVectorLength(value, context, maxLength);
  const snapshot = new Array<number>(length);
  for (let i = 0; i < length; i++) {
    const item = value[i];
    if (typeof item !== 'number') {
      throw new TypeError(`${context}: expected a numeric value at index ${i}`);
    }
    snapshot[i] = item;
  }
  return snapshot;
}

export function validateShapeVector(shape: readonly number[], context: string): number[] {
  if (!Array.isArray(shape)) {
    throw new TypeError(`${context}: expected a shape array`);
  }
  const length = validateMetadataVectorLength(shape, context);
  const out = new Array<number>(length);
  for (let i = 0; i < out.length; i++) {
    const dimension = shape[i];
    if (typeof dimension !== 'number') {
      throw new TypeError(`${context}: expected a numeric shape dimension at axis ${i}`);
    }
    if (!Number.isSafeInteger(dimension) || dimension < 0 || dimension > INT32_MAX) {
      throw new Error(
        `${context}: invalid shape dimension ${dimension} at axis ${i}; `
        + `expected non-negative integers; each must be a safe integer within the cross-backend limit of ${INT32_MAX}`,
      );
    }
    out[i] = dimension;
  }
  return out;
}

export function checkedShapeProduct(shape: readonly number[], context: string): number {
  const normalized = validateShapeVector(shape, context);
  if (normalized.length === 0) return 1;
  if (normalized.includes(0)) return 0;

  let size = 1;
  for (const dimension of normalized) {
    if (size > Math.floor(Number.MAX_SAFE_INTEGER / dimension)) {
      throw new Error(`${context}: shape product overflow for shape [${normalized.join(', ')}]`);
    }
    size *= dimension;
  }
  return size;
}

export function checkedJsNumberStagingSize(
  shape: readonly number[],
  context: string,
): number {
  return checkedArrayByteSize(shape, JS_NUMBER_STAGING_BYTES_PER_ELEMENT, context);
}

export function checkedArrayByteSize(
  shape: readonly number[],
  bytesPerElement: number,
  context: string,
): number {
  if (!Number.isSafeInteger(bytesPerElement) || bytesPerElement <= 0) {
    throw new Error(`${context}: invalid element size ${bytesPerElement}`);
  }
  const size = checkedShapeProduct(shape, context);
  const maxElements = Math.floor(MAX_ARRAY_BYTES / bytesPerElement);
  if (size > maxElements) {
    throw new Error(
      `${context}: array byte size ${size * bytesPerElement} exceeds `
      + `ndarx's temporary per-array limit of ${MAX_ARRAY_BYTES} bytes`,
    );
  }
  return size;
}
