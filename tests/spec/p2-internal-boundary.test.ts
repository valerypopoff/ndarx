import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import * as core from '../../js/p2-core.js';
import { asNdArray } from '../../js/p2-internal.js';
import * as indexing from '../../js/p2-indexing.js';

const P2_INTERNAL_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-internal.ts'),
  'utf8',
);
const P2_INTERNAL_IMPORTS = Array.from(
  P2_INTERNAL_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);
const P2_INDEXING_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-indexing.ts'),
  'utf8',
);
const P2_INDEXING_IMPORTS = Array.from(
  P2_INDEXING_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
  (match) => match[1],
);

describe('p2-internal ownership boundary', () => {
  it('normalizes nested input through a low-level utility without changing array construction', () => {
    const value = asNdArray([[1, 2], [3, 4]]);

    expect(value.shape).toEqual([2, 2]);
    expect(Array.from(value.toF64Array())).toEqual([1, 2, 3, 4]);
  });

  it('does not depend on the broad API or a p2 domain module', () => {
    expect(P2_INTERNAL_IMPORTS).not.toContain('./api.js');
    expect(P2_INTERNAL_IMPORTS.some(
      (specifier) => /^\.\/p2-(?!internal\.js$)/.test(specifier),
    )).toBe(false);
  });

  it('keeps the indexing domain independent from the compatibility barrel', () => {
    expect(P2_INDEXING_IMPORTS).not.toContain('./p2-core.js');
    expect(indexing).not.toHaveProperty('transposeWithAxes');
    expect(indexing).not.toHaveProperty('computeBroadcastShape');
    expect(indexing).not.toHaveProperty('canCast');

    const input = asNdArray([[1, 0], [0, 2]]);
    expect(indexing.transpose(input).shape).toEqual([2, 2]);
    expect(indexing.nonzero(input).map((axis) => Array.from(axis.toF64Array()))).toEqual([[0, 1], [0, 1]]);
  });

  it('keeps the compatibility barrel as the same indexing implementation', () => {
    for (const [name, implementation] of Object.entries(indexing)) {
      if (typeof implementation === 'function') {
        expect((core as Record<string, unknown>)[name]).toBe(implementation);
      }
    }
  });

  it('validates coordinate mode and order before choosing an optional kernel', () => {
    const coordinates = [[0], [1]];
    const dims = [2, 2];

    expect(() => indexing.ravel_multi_index(
      coordinates,
      dims,
      'invalid' as never,
    )).toThrow(/mode must be 'raise', 'wrap', or 'clip'/i);
    expect(() => indexing.ravel_multi_index(
      coordinates,
      dims,
      'raise',
      'invalid' as never,
    )).toThrow(/order must be 'C' or 'F'/i);
    expect(() => indexing.unravel_index(
      [0],
      dims,
      'invalid' as never,
    )).toThrow(/order must be 'C' or 'F'/i);
  });
});
