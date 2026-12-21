import { types } from 'node:util';

// Application bounds, not ndarray or process-RSS limits. No backend imports.
export const MAX_BYTES = 64 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 60_000;

export function arrayType(dtype) {
  if (dtype === 'float64') return Float64Array;
  if (dtype === 'float32') return Float32Array;
  throw new TypeError('dtype must be float64 or float32');
}

export function matrixBytes(rows, columns, label, dtype = 'float64') {
  if (!Number.isSafeInteger(rows) || rows < 1 || !Number.isSafeInteger(columns) || columns < 1) {
    throw new TypeError(`${label}: dimensions must be positive safe integers`);
  }
  const bytes = rows * columns * arrayType(dtype).BYTES_PER_ELEMENT;
  if (!Number.isSafeInteger(bytes) || bytes > MAX_BYTES) throw new RangeError(`${label}: exceeds 64 MiB`);
  return bytes;
}

// A caller can shadow .buffer, .byteLength and .length even on a real
// TypedArray. Check the storage the typed-array copy constructor will read.
const typedArray = Object.getPrototypeOf(Uint8Array.prototype);
function inspectValues(values, bytes, label, dtype, owned = false) {
  const matches = dtype === 'float32' ? types.isFloat32Array : types.isFloat64Array;
  const buffer = matches(values) && Reflect.get(typedArray, 'buffer', values);
  if (!types.isArrayBuffer(buffer) || Reflect.get(typedArray, 'byteLength', values) !== bytes ||
      (owned && Reflect.get(ArrayBuffer.prototype, 'byteLength', buffer) !== bytes)) {
    throw new TypeError(`${label}: expected attached ordinary ${arrayType(dtype).name} of exact length`);
  }
  const length = Reflect.get(typedArray, 'length', values);
  // Check independent lanes together on both sides of the transfer.
  // Keep the intrinsic view length even for the final partial group.
  let i = 0;
  for (; i + 3 < length; i += 4) {
    if (!Number.isFinite(values[i]) || !Number.isFinite(values[i + 1]) ||
        !Number.isFinite(values[i + 2]) || !Number.isFinite(values[i + 3])) {
      throw new TypeError(`${label}: values must be finite`);
    }
  }
  for (; i < length; i++) {
    if (!Number.isFinite(values[i])) throw new TypeError(`${label}: values must be finite`);
  }
  return buffer;
}

function sizes(rows, features, outputs, mode, dtype) {
  if (!Number.isSafeInteger(rows) || rows < 2) throw new RangeError('rows must be a safe integer >= 2');
  if (mode !== 'full' && mode !== 'summary') throw new TypeError('mode must be full or summary');
  const inputBytes = matrixBytes(rows, features, 'input', dtype);
  const weightBytes = matrixBytes(features, outputs, 'weights', dtype);
  matrixBytes(rows, outputs, 'projected', dtype);
  if (inputBytes + weightBytes > MAX_BYTES) throw new RangeError('aggregate submitted payload exceeds 64 MiB');
  return { inputBytes, weightBytes };
}

// Snapshot caller properties once. Validation/allocation are separate so queue
// capacity can be rejected before cloning any large payload.
export function inspectRequest(request) {
  if (!request || typeof request !== 'object') throw new TypeError('request must be an object');
  const { values, weights, rows, features, outputs, mode = 'full', dtype = 'float64' } = request;
  const { inputBytes, weightBytes } = sizes(rows, features, outputs, mode, dtype);
  inspectValues(values, inputBytes, 'input', dtype);
  inspectValues(weights, weightBytes, 'weights', dtype);
  return { values, weights, rows, features, outputs, mode, dtype, payloadBytes: inputBytes + weightBytes };
}

export function cloneRequest(request) {
  const { payloadBytes: _bytes, ...snapshot } = request;
  const Type = arrayType(request.dtype);
  return { ...snapshot, values: new Type(request.values), weights: new Type(request.weights) };
}

export function validateResponse(result, request, expectedTier) {
  if (!result || typeof result !== 'object' || result.mode !== request.mode
      || !Array.isArray(result.shape) || result.shape.length !== 2
      || result.shape[0] !== request.rows || result.shape[1] !== request.outputs) {
    throw new Error('worker protocol: invalid output shape or mode');
  }
  if (!result.stages || ['computeMs', 'exportMs', 'importMs', 'transposeCopyMs'].some((key) =>
    typeof result.stages[key] !== 'number' || !Number.isFinite(result.stages[key]) || result.stages[key] < 0)) {
    throw new Error('worker protocol: invalid stages');
  }
  const { tier, wasmFlavor } = result.backend ?? {};
  if ((expectedTier && tier !== expectedTier) || typeof result.explicitGc !== 'boolean' ||
      !(tier === 'native' && wasmFlavor === null ||
        tier === 'wasm' && ['scalar', 'simd', 'relaxed-simd'].includes(wasmFlavor))) {
    throw new Error('worker protocol: wrong backend or GC metadata');
  }
  if (result.dtype !== request.dtype) throw new Error('worker protocol: wrong dtype');
  const full = request.mode === 'full';
  const keys = full ? ['values'] : ['mean', 'std', 'min', 'max'];
  const bytes = matrixBytes(full ? request.rows : 1, request.outputs, 'result', request.dtype);
  const buffers = keys.map(key => inspectValues(result[key], bytes, key, request.dtype, true));
  const unexpected = full ? ['mean', 'std', 'min', 'max'] : ['values'];
  if (new Set(buffers).size !== keys.length || result.transferBytes !== bytes * keys.length ||
      unexpected.some(key => key in result)) {
    throw new Error('worker protocol: invalid output transfer');
  }
  return result;
}

export function generateRequest(rows, features, outputs, mode = 'full', dtype = 'float64') {
  const { inputBytes, weightBytes } = sizes(rows, features, outputs, mode, dtype);
  const Type = arrayType(dtype);
  const q = [-3, -1, 1, 3];
  const values = Type.from({ length: inputBytes / Type.BYTES_PER_ELEMENT }, (_, i) => {
    const row = Math.floor(i / features), column = i % features;
    return 10 * column + (column + 1) * q[(row + column) % 4];
  });
  const weights = Type.from({ length: weightBytes / Type.BYTES_PER_ELEMENT }, (_, i) =>
    (((Math.floor(i / outputs) + 1) * ((i % outputs) + 3)) % 7 - 3) / 8);
  return { values, weights, rows, features, outputs, mode, dtype };
}
