import { bench, describe } from 'vitest';
import { arange, ones } from '../js/index.js';
import { fma } from '../js/ufunc.js';

const n = 100_000;
const a = arange(n);
const b = ones([n]);
const c = ones([n]);
const out = ones([n]);

describe('Ufuncs - fma options', () => {
  bench('fma(a,b,c)', () => {
    fma(a, b, c);
  });

  bench('fma(a,b,c,{out})', () => {
    fma(a, b, c, { out });
  });

  bench('fma(a,b,c,{pooled:true})', () => {
    fma(a, b, c, { pooled: true });
  });
});
