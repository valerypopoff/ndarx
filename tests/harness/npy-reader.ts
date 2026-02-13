/**
 * .npy file reader for the gold test harness.
 *
 * Reads NumPy's .npy binary format (v1.0/v2.0) and returns the raw data
 * along with dtype, shape, and fortran-order metadata.
 *
 * Format spec: https://numpy.org/devdocs/reference/generated/numpy.lib.format.html
 */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** Parsed .npy file contents. */
export interface NpyFile {
  dtype: string;
  shape: number[];
  fortranOrder: boolean;
  data: Float64Array | Float32Array | Int32Array | Uint8Array | Int8Array | Int16Array | Uint16Array | Uint32Array | BigInt64Array | BigUint64Array;
  /** Raw bytes for dtypes we can't represent with TypedArrays. */
  rawBytes: Buffer;
}

/** Map NumPy dtype descriptors to our dtype names and byte sizes. */
const DTYPE_MAP: Record<string, { name: string; size: number }> = {
  // Little-endian (most common on x86)
  '<f8': { name: 'float64', size: 8 },
  '<f4': { name: 'float32', size: 4 },
  '<f2': { name: 'float16', size: 2 },
  '<i4': { name: 'int32', size: 4 },
  '<i8': { name: 'int64', size: 8 },
  '<i2': { name: 'int16', size: 2 },
  '<i1': { name: 'int8', size: 1 },
  '<u1': { name: 'uint8', size: 1 },
  '<u2': { name: 'uint16', size: 2 },
  '<u4': { name: 'uint32', size: 4 },
  '<u8': { name: 'uint64', size: 8 },
  '|b1': { name: 'bool', size: 1 },
  '|u1': { name: 'uint8', size: 1 },
  '|i1': { name: 'int8', size: 1 },
  // Big-endian variants (less common)
  '>f8': { name: 'float64', size: 8 },
  '>f4': { name: 'float32', size: 4 },
  '>i4': { name: 'int32', size: 4 },
  '>i8': { name: 'int64', size: 8 },
  // Native byte order (= means native)
  '=f8': { name: 'float64', size: 8 },
  '=f4': { name: 'float32', size: 4 },
  '=i4': { name: 'int32', size: 4 },
  '<c8': { name: 'complex64', size: 8 },
  '<c16': { name: 'complex128', size: 16 },
};

/**
 * Read a .npy file and return its contents.
 */
export function readNpy(filePath: string): NpyFile {
  const buf = readFileSync(filePath);

  // Magic number: \x93NUMPY
  if (buf[0] !== 0x93 || buf.toString('ascii', 1, 6) !== 'NUMPY') {
    throw new Error(`Not a .npy file: ${filePath}`);
  }

  const majorVersion = buf[6];
  const minorVersion = buf[7];

  let headerLen: number;
  let headerStart: number;

  if (majorVersion === 1 && minorVersion === 0) {
    // v1.0: 2-byte little-endian header length
    headerLen = buf.readUInt16LE(8);
    headerStart = 10;
  } else if (majorVersion === 2 && minorVersion === 0) {
    // v2.0: 4-byte little-endian header length
    headerLen = buf.readUInt32LE(8);
    headerStart = 12;
  } else {
    throw new Error(`Unsupported .npy version: ${majorVersion}.${minorVersion}`);
  }

  const headerStr = buf.toString('ascii', headerStart, headerStart + headerLen).trim();
  const dataStart = headerStart + headerLen;

  // Parse the Python dict-like header string
  // Example: {'descr': '<f8', 'fortran_order': False, 'shape': (3, 4), }
  const descrMatch = headerStr.match(/'descr'\s*:\s*'([^']+)'/);
  const fortranMatch = headerStr.match(/'fortran_order'\s*:\s*(True|False)/);
  const shapeMatch = headerStr.match(/'shape'\s*:\s*\(([^)]*)\)/);

  if (!descrMatch || !fortranMatch || !shapeMatch) {
    throw new Error(`Failed to parse .npy header: ${headerStr}`);
  }

  const npyDescr = descrMatch[1];
  const fortranOrder = fortranMatch[1] === 'True';
  const shapeStr = shapeMatch[1].trim();
  const shape = shapeStr === ''
    ? []
    : shapeStr.split(',').map((s: string) => s.trim()).filter((s: string) => s !== '').map(Number);

  const dtypeInfo = DTYPE_MAP[npyDescr];
  if (!dtypeInfo) {
    throw new Error(`Unsupported numpy dtype descriptor: '${npyDescr}'`);
  }

  const totalElements = shape.length === 0 ? 1 : shape.reduce((a: number, b: number) => a * b, 1);
  const rawBytes = buf.subarray(dataStart, dataStart + totalElements * dtypeInfo.size);

  // Create appropriate TypedArray view
  let data: NpyFile['data'];
  const arrayBuf = rawBytes.buffer.slice(rawBytes.byteOffset, rawBytes.byteOffset + rawBytes.length);

  switch (dtypeInfo.name) {
    case 'float64':
      data = new Float64Array(arrayBuf);
      break;
    case 'float32':
      data = new Float32Array(arrayBuf);
      break;
    case 'int32':
      data = new Int32Array(arrayBuf);
      break;
    case 'int8':
      data = new Int8Array(arrayBuf);
      break;
    case 'int16':
      data = new Int16Array(arrayBuf);
      break;
    case 'uint8':
    case 'bool':
      data = new Uint8Array(arrayBuf);
      break;
    case 'uint16':
      data = new Uint16Array(arrayBuf);
      break;
    case 'uint32':
      data = new Uint32Array(arrayBuf);
      break;
    case 'int64':
      data = new BigInt64Array(arrayBuf);
      break;
    case 'uint64':
      data = new BigUint64Array(arrayBuf);
      break;
    default:
      // For complex and float16, fall back to raw bytes
      data = new Uint8Array(arrayBuf);
      break;
  }

  return {
    dtype: dtypeInfo.name,
    shape,
    fortranOrder,
    data,
    rawBytes: Buffer.from(rawBytes),
  };
}

/** Gold fixture metadata JSON structure. */
export interface FixtureMeta {
  name: string;
  dtype: string;
  shape: number[];
  is_fortran: boolean;
  size: number;
  [key: string]: unknown;
}

export type ToleranceContext = 'default' | 'reduction' | 'linalg' | 'fft' | 'random';

export interface TolerancePolicy {
  rtol: number;
  atol: number;
}

const BASE_TOLERANCE_BY_DTYPE: Record<string, TolerancePolicy> = {
  bool: { rtol: 0, atol: 0 },
  int8: { rtol: 0, atol: 0 },
  int16: { rtol: 0, atol: 0 },
  int32: { rtol: 0, atol: 0 },
  int64: { rtol: 0, atol: 0 },
  uint8: { rtol: 0, atol: 0 },
  uint16: { rtol: 0, atol: 0 },
  uint32: { rtol: 0, atol: 0 },
  uint64: { rtol: 0, atol: 0 },
  float16: { rtol: 5e-3, atol: 5e-4 },
  float32: { rtol: 1e-5, atol: 1e-6 },
  float64: { rtol: 1e-7, atol: 1e-14 },
};

const CONTEXT_SCALE: Record<ToleranceContext, number> = {
  default: 1,
  reduction: 2,
  linalg: 4,
  fft: 4,
  random: 3,
};

/**
 * Return tolerance policy by dtype and algorithm class.
 * Integer and boolean dtypes always use exact comparison.
 */
export function toleranceFor(dtype: string, context: ToleranceContext = 'default'): TolerancePolicy {
  const base = BASE_TOLERANCE_BY_DTYPE[dtype] ?? BASE_TOLERANCE_BY_DTYPE.float64;
  if (base.rtol === 0 && base.atol === 0) {
    return base;
  }

  const scale = CONTEXT_SCALE[context] ?? 1;
  return {
    rtol: base.rtol * scale,
    atol: base.atol * scale,
  };
}

/**
 * Load a gold test fixture (result.npy + meta.json) from the fixtures directory.
 */
export function loadFixture(fixtureName: string): { npy: NpyFile; meta: FixtureMeta } {
  const fixturesDir = join(__dirname, '..', 'gold', 'fixtures');
  const fixtureDir = join(fixturesDir, fixtureName);

  const npy = readNpy(join(fixtureDir, 'result.npy'));
  const metaStr = readFileSync(join(fixtureDir, 'meta.json'), 'utf-8');
  const meta: FixtureMeta = JSON.parse(metaStr);

  return { npy, meta };
}

/**
 * Compare two arrays element-wise with configurable tolerance.
 * Matches NumPy's `allclose(a, b, rtol, atol)` semantics:
 *   |a - b| <= atol + rtol * |b|
 */
export function allClose(
  actual: number[],
  expected: number[],
  rtol = 1e-7,
  atol = 1e-14,
): { close: boolean; maxDiff: number; failIndex: number } {
  if (actual.length !== expected.length) {
    return { close: false, maxDiff: Infinity, failIndex: 0 };
  }

  let maxDiff = 0;
  let failIndex = -1;

  for (let i = 0; i < actual.length; i++) {
    const a = actual[i];
    const b = expected[i];

    // Handle NaN
    if (Number.isNaN(a) && Number.isNaN(b)) continue;
    if (Number.isNaN(a) || Number.isNaN(b)) {
      return { close: false, maxDiff: Infinity, failIndex: i };
    }

    // Handle infinities
    if (a === b) continue;

    const diff = Math.abs(a - b);
    const threshold = atol + rtol * Math.abs(b);

    if (diff > maxDiff) maxDiff = diff;
    if (diff > threshold && failIndex === -1) {
      failIndex = i;
    }
  }

  return { close: failIndex === -1, maxDiff, failIndex };
}

/**
 * Compare arrays using a dtype/context-derived tolerance policy.
 */
export function allCloseWithPolicy(
  actual: number[],
  expected: number[],
  dtype: string,
  context: ToleranceContext = 'default',
): { close: boolean; maxDiff: number; failIndex: number } {
  const tol = toleranceFor(dtype, context);
  return allClose(actual, expected, tol.rtol, tol.atol);
}
