/**
 * DType system tests.
 *
 * Tests the JS-side dtype utilities and promotion helpers.
 */

import { describe, it, expect } from 'vitest';
import { dtypes, isDType, isIntegerLike } from '../../js/dtypes.js';

describe('DType utilities', () => {
  it('should have all expected dtypes', () => {
    const expected = [
      'bool', 'int8', 'int16', 'int32', 'int64',
      'uint8', 'uint16', 'uint32', 'uint64',
      'float16', 'float32', 'float64',
      'complex64', 'complex128',
    ];
    for (const dt of expected) {
      expect(isDType(dt)).toBe(true);
      expect(dtypes[dt as keyof typeof dtypes]).toBeDefined();
    }
  });

  it('should reject invalid dtype strings', () => {
    expect(isDType('float128')).toBe(false);
    expect(isDType('string')).toBe(false);
    expect(isDType('')).toBe(false);
  });

  it('should have correct itemsizes', () => {
    expect(dtypes.bool.itemsize).toBe(1);
    expect(dtypes.float32.itemsize).toBe(4);
    expect(dtypes.float64.itemsize).toBe(8);
    expect(dtypes.complex128.itemsize).toBe(16);
    expect(dtypes.int64.itemsize).toBe(8);
  });
});

describe('isIntegerLike', () => {
  it('should return true for integer values', () => {
    expect(isIntegerLike(0)).toBe(true);
    expect(isIntegerLike(1)).toBe(true);
    expect(isIntegerLike(-5)).toBe(true);
    expect(isIntegerLike(1e10)).toBe(true);
  });

  it('should return false for non-integer values', () => {
    expect(isIntegerLike(1.5)).toBe(false);
    expect(isIntegerLike(0.1)).toBe(false);
    expect(isIntegerLike(NaN)).toBe(false);
    expect(isIntegerLike(Infinity)).toBe(false);
    expect(isIntegerLike(-Infinity)).toBe(false);
  });

  it('should handle edge cases', () => {
    expect(isIntegerLike(-0)).toBe(true);
    expect(isIntegerLike(Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(isIntegerLike(Number.MIN_SAFE_INTEGER)).toBe(true);
    expect(isIntegerLike(Number.MAX_SAFE_INTEGER + 1)).toBe(false);
    expect(isIntegerLike(Number.MIN_SAFE_INTEGER - 1)).toBe(false);
  });
});

describe('DType metadata completeness', () => {
  it('all dtypes should have distinct char codes', () => {
    const chars = new Set<string>();
    for (const [, info] of Object.entries(dtypes)) {
      expect(chars.has(info.char)).toBe(false);
      chars.add(info.char);
    }
  });

  it('all dtypes should have a valid kind', () => {
    const validKinds = ['bool', 'int', 'uint', 'float', 'complex'];
    for (const [, info] of Object.entries(dtypes)) {
      expect(validKinds).toContain(info.kind);
    }
  });

  it('integer dtypes should have kind int or uint', () => {
    const intDtypes = ['int8', 'int16', 'int32', 'int64'] as const;
    const uintDtypes = ['uint8', 'uint16', 'uint32', 'uint64'] as const;
    for (const dt of intDtypes) {
      expect(dtypes[dt].kind).toBe('int');
    }
    for (const dt of uintDtypes) {
      expect(dtypes[dt].kind).toBe('uint');
    }
  });

  it('float dtypes should have kind float', () => {
    const floatDtypes = ['float16', 'float32', 'float64'] as const;
    for (const dt of floatDtypes) {
      expect(dtypes[dt].kind).toBe('float');
    }
  });

  it('complex dtypes should have kind complex', () => {
    expect(dtypes.complex64.kind).toBe('complex');
    expect(dtypes.complex128.kind).toBe('complex');
  });

  it('itemsizes should be consistent with dtype names', () => {
    expect(dtypes.int8.itemsize).toBe(1);
    expect(dtypes.int16.itemsize).toBe(2);
    expect(dtypes.int32.itemsize).toBe(4);
    expect(dtypes.int64.itemsize).toBe(8);
    expect(dtypes.uint8.itemsize).toBe(1);
    expect(dtypes.uint16.itemsize).toBe(2);
    expect(dtypes.uint32.itemsize).toBe(4);
    expect(dtypes.uint64.itemsize).toBe(8);
    expect(dtypes.float16.itemsize).toBe(2);
    expect(dtypes.float32.itemsize).toBe(4);
    expect(dtypes.complex64.itemsize).toBe(8);
  });

  it('should have exactly 14 dtypes', () => {
    expect(Object.keys(dtypes)).toHaveLength(14);
  });
});
