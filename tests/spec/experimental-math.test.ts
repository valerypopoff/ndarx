import { describe, expect, it } from 'vitest';
import * as experimental from '../../js/experimental.js';

describe('Experimental unary math', () => {
  it('keeps the original float precision and uses nearest-even rounding', () => {
    const a = experimental.fromFloat32Array(Float32Array.of(-2.5, -0.5, 0.5, 1.5), [4]);
    for (const name of ['log2', 'log10', 'log1p', 'expm1', 'sin', 'cos', 'tan', 'floor', 'ceil', 'trunc', 'round'] as const) {
      expect(experimental[name](a).dtype).toBe('float32');
    }
    expect(Array.from(experimental.round(a).toF64Array())).toEqual([-2, -0, 0, 2]);
    expect(Array.from(experimental.round(experimental.array([-0.5, 0.5, 2.5])).toF64Array())).toEqual([-0, 0, 2]);
  });
  it('preserves Float32 through experimental fallbacks and finite replacements', () => {
    const a = experimental.fromFloat32Array(Float32Array.of(-Infinity, NaN, Infinity, -0), [4]);
    const max = 3.4028234663852886e38;
    expect(Array.from(experimental.nanToNum(a).toF64Array())).toEqual([-max, 0, max, -0]);
    for (const fn of [experimental.exp2, experimental.arcsin, experimental.tanh, experimental.reciprocal]) {
      expect(fn(a).dtype).toBe('float32');
    }
  });
});
