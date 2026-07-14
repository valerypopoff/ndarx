import { describe, expect, it } from 'vitest';
import * as publicEntry from '../../index.js';
import type { INdArray } from '../../js/ndarray.js';

type SourceFacade = {
  tier: 'native' | 'wasm';
  NdArray: abstract new (...args: never[]) => INdArray;
  zeros(shape: readonly number[], dtype?: string | null): INdArray;
};

const facade = publicEntry as unknown as SourceFacade;
const forcedWasm = ['1', 'true'].includes(
  (process.env.NDARX_FORCE_WASM ?? '').trim().toLowerCase(),
);

describe('public source-suite routing', () => {
  it('routes the root import through the facade and selected backend', () => {
    expect(facade.tier).toBe(forcedWasm ? 'wasm' : 'native');
    expect(facade.zeros([1])).toBeInstanceOf(facade.NdArray);
  });
});
