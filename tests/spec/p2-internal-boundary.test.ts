import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { asNdArray } from '../../js/p2-internal.js';

const P2_INTERNAL_SOURCE = readFileSync(
  join(process.cwd(), 'js', 'p2-internal.ts'),
  'utf8',
);
const P2_INTERNAL_IMPORTS = Array.from(
  P2_INTERNAL_SOURCE.matchAll(/from\s+['"]([^'"]+)['"]/g),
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
});
