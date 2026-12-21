/**
 * Private handshake between the supported facade and broad implementation
 * modules. This symbol is intentionally absent from both package entrypoints.
 */
export const SUPPORTED_ARRAY_RAW = Symbol('ndarx.supported-array.raw');

/** Unwrap a supported facade proxy before passing it to a backend receiver. */
export function unwrapSupportedArray<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  const raw = Reflect.get(value, SUPPORTED_ARRAY_RAW) as unknown;
  return raw === undefined ? value : raw as T;
}
