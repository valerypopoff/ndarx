export type NdarxErrorCode =
  | 'NDARX_E_AXIS'
  | 'NDARX_E_BROADCAST'
  | 'NDARX_E_CAST'
  | 'NDARX_E_DTYPE'
  | 'NDARX_E_INDEX'
  | 'NDARX_E_INTEGER_NEGATIVE_POWER'
  | 'NDARX_E_INTEGER_REDUCTION_RANGE'
  | 'NDARX_E_INTERNAL'
  | 'NDARX_E_READ_ONLY'
  | 'NDARX_E_RESHAPE'
  | 'NDARX_E_TYPE'
  | 'NDARX_E_VALUE'
  | 'NDARX_E_UNKNOWN';

/** Backend-independent error exposed by the supported facade. */
export class NdarxError extends Error {
  readonly code: NdarxErrorCode;

  constructor(code: NdarxErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'NdarxError';
    this.code = code;
  }
}

const PREFIXED_CODE = /^\[(NDARX_E_[A-Z0-9_]+)\]/;

const isKnownCode = (value: string): value is NdarxErrorCode =>
  value === 'NDARX_E_AXIS'
  || value === 'NDARX_E_BROADCAST'
  || value === 'NDARX_E_CAST'
  || value === 'NDARX_E_DTYPE'
  || value === 'NDARX_E_INDEX'
  || value === 'NDARX_E_INTEGER_NEGATIVE_POWER'
  || value === 'NDARX_E_INTEGER_REDUCTION_RANGE'
  || value === 'NDARX_E_INTERNAL'
  || value === 'NDARX_E_READ_ONLY'
  || value === 'NDARX_E_RESHAPE'
  || value === 'NDARX_E_TYPE'
  || value === 'NDARX_E_VALUE'
  || value === 'NDARX_E_UNKNOWN';

const classifyLegacyMessage = (message: string): NdarxErrorCode => {
  if (/slice step cannot be zero|too many indices/i.test(message)) return 'NDARX_E_INDEX';
  if (/broadcast|shape .* incompatible/i.test(message)) return 'NDARX_E_BROADCAST';
  if (/cannot reshape|reshape.*size/i.test(message)) return 'NDARX_E_RESHAPE';
  if (/axis .*out of bounds/i.test(message)) return 'NDARX_E_AXIS';
  if (/index .*out of bounds/i.test(message)) return 'NDARX_E_INDEX';
  if (/cannot cast|casting rule/i.test(message)) return 'NDARX_E_CAST';
  if (/data type|unsupported dtype|invalid dtype/i.test(message)) return 'NDARX_E_DTYPE';
  if (/not writeable|read.?only/i.test(message)) return 'NDARX_E_READ_ONLY';
  if (
    /shapes? .*not aligned|contracted dimensions|requested count .*exceeds|count exceeds .*available|zero-size array .* reduction|cannot reduce an empty array|mean of empty slice|cannot compute variance (?:of empty array|along zero-length axis)/i
      .test(message)
  ) return 'NDARX_E_VALUE';
  if (/failed to convert napi value|expected .*array|expected .*number/i.test(message)) {
    return 'NDARX_E_TYPE';
  }
  if (
    /allocat|overflow|too large|exceeds? (?:the )?(?:cross-backend )?limit|temporary per-array limit|metadata length|maximum (?:nested )?rank|shape product|finite integer|safe integer/i
      .test(message)
  ) return 'NDARX_E_VALUE';
  if (/must be|expected|requires|invalid signature|singular matrix in solve|matrix is not positive definite/i.test(message)) return 'NDARX_E_VALUE';
  return 'NDARX_E_UNKNOWN';
};

const safeInstanceOf = (value: unknown, constructor: Function): boolean => {
  try {
    return value instanceof constructor;
  } catch {
    return false;
  }
};

const safeProperty = (value: unknown, property: string): unknown => {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
    return undefined;
  }
  try {
    return Reflect.get(value, property);
  } catch {
    return undefined;
  }
};

const safeString = (value: unknown): string => {
  try {
    return String(value);
  } catch {
    return '[unprintable thrown value]';
  }
};

/** Normalize native, Wasm, and JavaScript facade failures to one error shape. */
export function normalizeNdarxError(error: unknown): NdarxError {
  if (safeInstanceOf(error, NdarxError)) {
    const existingCode = safeProperty(error, 'code');
    const existingMessage = safeProperty(error, 'message');
    if (typeof existingCode === 'string'
        && isKnownCode(existingCode)
        && typeof existingMessage === 'string') {
      return error as NdarxError;
    }
  }

  const rawMessage = safeProperty(error, 'message');
  const message = typeof rawMessage === 'string' ? rawMessage : safeString(error);
  const explicitCode = safeProperty(error, 'code');
  const prefixedCode = PREFIXED_CODE.exec(message)?.[1];
  const code = typeof explicitCode === 'string' && isKnownCode(explicitCode)
    ? explicitCode
    : prefixedCode && isKnownCode(prefixedCode)
      ? prefixedCode
      : safeInstanceOf(error, TypeError)
        ? 'NDARX_E_TYPE'
        : classifyLegacyMessage(message);

  return new NdarxError(
    code,
    message,
    safeInstanceOf(error, Error) ? { cause: error } : undefined,
  );
}

/** Execute one supported facade call with backend-independent error shaping. */
export function invokeSupported<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    throw normalizeNdarxError(error);
  }
}
