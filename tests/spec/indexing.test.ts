/**
 * Indexing tests for ndarx.
 *
 * Tests the JS-side index parsing and slice resolution.
 * Native indexing tests will be added once Phase 3 is implemented.
 */

import { describe, it, expect } from 'vitest';
import { parseIndexString, ellipsis, newaxis, s } from '../../js/indexing.js';

describe('Index string parsing', () => {
  it('should parse simple integer index', () => {
    const result = parseIndexString('2');
    expect(result).toEqual([2]);
  });

  it('should parse negative integer index', () => {
    const result = parseIndexString('-1');
    expect(result).toEqual([-1]);
  });

  it('should parse basic slice', () => {
    const result = parseIndexString('1:3');
    expect(result).toEqual([{ start: 1, stop: 3, step: undefined }]);
  });

  it('should parse slice with step', () => {
    const result = parseIndexString('::2');
    expect(result).toEqual([{ start: undefined, stop: undefined, step: 2 }]);
  });

  it('should parse reverse slice', () => {
    const result = parseIndexString('::-1');
    expect(result).toEqual([{ start: undefined, stop: undefined, step: -1 }]);
  });

  it('should parse full slice', () => {
    const result = parseIndexString(':');
    expect(result).toEqual([{ start: undefined, stop: undefined, step: undefined }]);
  });

  it('should parse multi-dim index', () => {
    const result = parseIndexString('1:3, :, ::2');
    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({ start: 1, stop: 3, step: undefined });
    expect(result[1]).toEqual({ start: undefined, stop: undefined, step: undefined });
    expect(result[2]).toEqual({ start: undefined, stop: undefined, step: 2 });
  });

  it('should parse ellipsis', () => {
    const result = parseIndexString('...');
    expect(result).toEqual([ellipsis]);
  });

  it('should throw on invalid index', () => {
    expect(() => parseIndexString('abc')).toThrow();
  });

  it('should reject non-integer numeric index tokens', () => {
    expect(() => parseIndexString('1.5')).toThrow();
    expect(() => parseIndexString('Infinity')).toThrow();
  });

  it('should reject partially numeric tokens', () => {
    expect(() => parseIndexString('1abc')).toThrow();
  });

  it('should reject empty index components', () => {
    expect(() => parseIndexString('1,')).toThrow();
    expect(() => parseIndexString(',1')).toThrow();
  });
});

describe('Template literal slice tag', () => {
  it('should parse via template literal', () => {
    const result = s`1:3, ::2`;
    expect(result).toHaveLength(2);
  });

  it('should handle interpolated values', () => {
    const start = 1;
    const stop = 5;
    const result = s`${start}:${stop}`;
    expect(result).toEqual([{ start: 1, stop: 5, step: undefined }]);
  });

  it('should handle mixed interpolation and static parts', () => {
    const step = 2;
    const result = s`0:10:${step}`;
    expect(result).toEqual([{ start: 0, stop: 10, step: 2 }]);
  });
});

describe('Slice parsing edge cases', () => {
  it('should reject float slice components', () => {
    expect(() => parseIndexString('1.5:3')).toThrow('must be an integer');
    expect(() => parseIndexString('0:2.5')).toThrow('must be an integer');
    expect(() => parseIndexString('::0.5')).toThrow('must be an integer');
  });

  it('should reject NaN slice components', () => {
    expect(() => parseIndexString('NaN:3')).toThrow();
  });

  it('should reject Infinity slice components', () => {
    expect(() => parseIndexString('Infinity:3')).toThrow();
  });

  it('"1:3" and "1:3:" should both have step=undefined', () => {
    const a = parseIndexString('1:3');
    const b = parseIndexString('1:3:');
    expect(a).toEqual([{ start: 1, stop: 3, step: undefined }]);
    expect(b).toEqual([{ start: 1, stop: 3, step: undefined }]);
  });

  it('":" should produce full slice with all undefined', () => {
    const result = parseIndexString(':');
    expect(result).toEqual([{ start: undefined, stop: undefined, step: undefined }]);
  });

  it('"::" should produce full slice with step undefined', () => {
    const result = parseIndexString('::');
    expect(result).toEqual([{ start: undefined, stop: undefined, step: undefined }]);
  });

  it('negative start and stop', () => {
    const result = parseIndexString('-3:-1');
    expect(result).toEqual([{ start: -3, stop: -1, step: undefined }]);
  });

  it('negative step with explicit bounds', () => {
    const result = parseIndexString('4:1:-1');
    expect(result).toEqual([{ start: 4, stop: 1, step: -1 }]);
  });

  it('should reject step=0', () => {
    expect(() => parseIndexString('0:5:0')).toThrow('slice step cannot be zero');
    expect(() => parseIndexString('::0')).toThrow('slice step cannot be zero');
  });

  it('should reject too many colons', () => {
    expect(() => parseIndexString('1:2:3:4')).toThrow();
  });
});

describe('Multi-dim index parsing', () => {
  it('should parse ellipsis with slices', () => {
    const result = parseIndexString('..., 1:3');
    expect(result).toHaveLength(2);
    expect(result[0]).toBe(ellipsis);
    expect(result[1]).toEqual({ start: 1, stop: 3, step: undefined });
  });

  it('should parse multiple integer indices', () => {
    const result = parseIndexString('0, 1, 2');
    expect(result).toEqual([0, 1, 2]);
  });

  it('should parse mixed integers and slices', () => {
    const result = parseIndexString('0, :, 2');
    expect(result).toHaveLength(3);
    expect(result[0]).toBe(0);
    expect(result[1]).toEqual({ start: undefined, stop: undefined, step: undefined });
    expect(result[2]).toBe(2);
  });
});
