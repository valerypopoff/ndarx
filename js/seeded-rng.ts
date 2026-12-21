import {
  checkedArrayByteSize, intrinsicTypedArrayBuffer, intrinsicTypedArrayLength,
  intrinsicTypedArrayName, isSharedArrayBuffer, validateShapeVector,
} from './allocation-guards.js';
import { invokeSupported, NdarxError } from './errors.js';
import { fromFloat64Array } from './stable-api.js';
import type { SupportedNdArray } from './supported-array.js';

type Shape = number | readonly number[];
type Draw = {
  (): number;
  (shape: Shape): SupportedNdArray<'float64'>;
};

export interface SeededRng {
  /** Uniform samples in [0, 1). */
  readonly uniform: Draw;
  /** Standard normal samples with mean zero and unit variance. */
  readonly normal: Draw;
  readonly fillUniform: (output: Float64Array) => Float64Array;
  readonly fillNormal: (output: Float64Array) => Float64Array;
}

// SplitMix64 is used only at construction. The two 32-bit identifiers
// occupy separate halves of the key, including when either is zero.
function mix64(x: bigint): bigint {
  x = BigInt.asUintN(64, (x ^ (x >> 30n)) * 0xbf58476d1ce4e5b9n);
  x = BigInt.asUintN(64, (x ^ (x >> 27n)) * 0x94d049bb133111ebn);
  return x ^ (x >> 31n);
}

function invalid(message: string): never {
  throw new NdarxError('NDARX_E_VALUE', '[NDARX_E_VALUE] ' + message);
}

const checkAttached = Float64Array.prototype.set;

/** Reproducible simulation stream. Each instance owns its state and normal spare. */
export function createRng(seed: number, stream = 0): SeededRng {
  if (arguments.length > 2 || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff ||
      !Number.isInteger(stream) || stream < 0 || stream > 0xffffffff) {
    invalid('createRng expects an unsigned 32-bit seed and optional unsigned 32-bit stream');
  }
  const key = (BigInt(seed) << 32n) | BigInt(stream);
  const step = 0x9e3779b97f4a7c15n;
  const first = mix64(BigInt.asUintN(64, key + step));
  const second = mix64(BigInt.asUintN(64, key + 2n * step));
  let s0 = Number(BigInt.asIntN(32, first)), s1 = Number(first >> 32n) | 0;
  let s2 = Number(BigInt.asIntN(32, second)), s3 = Number(second >> 32n) | 0;
  let spare = 0, hasSpare = false;

  // Keep all four words local to the loop. Scalar and bulk draws use
  // exactly the same transitions, including a pending normal variate.
  function generate(gaussian: boolean, output?: Float64Array, length = 1): number {
    let a = s0 | 0, b = s1 | 0, c = s2 | 0, d = s3 | 0;
    let value = 0, i = 0;
    if (gaussian && hasSpare && length) {
      hasSpare = false;
      value = spare;
      if (output) output[0] = value;
      i++;
    }
    let x = 0, needSecond = false;
    while (i < length) {
      // Two xoshiro128** words supply 27 and 26 high bits respectively.
      let high = 0, low = 0;
      for (let word = 0; word < 2; word++) {
        const product = Math.imul(b, 5);
        const bits = Math.imul((product << 7) | (product >>> 25), 9);
        if (word === 0) high = bits >>> 5;
        else low = bits >>> 6;
        const t = b << 9;
        c ^= a;
        d ^= b;
        b ^= c;
        a ^= d;
        c ^= t;
        d = (d << 11) | (d >>> 21);
      }
      value = (high * 67108864 + low) / 9007199254740992;
      if (gaussian) {
        // Marsaglia polar method. Exclude zero before taking the logarithm.
        if (!needSecond) {
          x = 2 * value - 1;
          needSecond = true;
          continue;
        }
        needSecond = false;
        const y = 2 * value - 1;
        const r = x * x + y * y;
        if (r >= 1 || r === 0) continue;
        const scale = Math.sqrt(-2 * Math.log(r) / r);
        value = x * scale;
        if (i + 1 === length) {
          spare = y * scale;
          hasSpare = true;
        } else {
          if (output) output[i] = value;
          i++;
          value = y * scale;
        }
      }
      if (output) output[i] = value;
      i++;
    }
    s0 = a;
    s1 = b;
    s2 = c;
    s3 = d;
    return value;
  }

  function writer(gaussian: boolean) {
    return function (data: Float64Array) {
      if (arguments.length !== 1 || !ArrayBuffer.isView(data) ||
          invokeSupported(() => intrinsicTypedArrayName(data)) !== 'Float64Array' ||
          isSharedArrayBuffer(intrinsicTypedArrayBuffer(data))) {
        throw new NdarxError('NDARX_E_TYPE', '[NDARX_E_TYPE] expected one non-shared Float64Array');
      }
      const n = intrinsicTypedArrayLength(data);
      if (!n) invokeSupported(() => checkAttached.call(data, []));
      generate(gaussian, data, n);
      return data;
    };
  }

  function draw(gaussian: boolean): Draw {
    return function (shape?: Shape) {
      if (!arguments.length) return generate(gaussian);
      if (arguments.length !== 1) invalid('expected a single shape');
      return invokeSupported(() => {
        const dims = validateShapeVector(typeof shape === 'number' ? [shape] : shape as readonly number[], 'random shape');
        const n = checkedArrayByteSize(dims, 8, 'random output');
        const values = new Float64Array(n);
        generate(gaussian, values, n);
        return fromFloat64Array(values, dims);
      });
    } as Draw;
  }

  return Object.freeze({ uniform: draw(false), normal: draw(true), fillUniform: writer(false), fillNormal: writer(true) });
}
