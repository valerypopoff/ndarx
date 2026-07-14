import { describe, expect, it } from 'vitest';

import * as experimental from '../../js/experimental.js';
import * as supported from '../../js/index.js';
import contract from '../../docs/public-api-contract.json';

describe('experimental package entrypoint', () => {
  it('contains the supported surface plus the labelled long tail', () => {
    const names = new Set(Object.keys(experimental));
    for (const record of contract.runtimeExports) expect(names.has(record.name)).toBe(true);
    expect(names.size).toBeGreaterThan(contract.runtimeExports.length);
    expect(typeof experimental.memmap).toBe('function');
    expect(typeof experimental.fft).toBe('function');
  });

  it('owns the private compatibility protocol patch', () => {
    const array = experimental.array([1, 2, 3]);
    expect(typeof (array as unknown as { __dlpack__?: unknown }).__dlpack__).toBe('function');
    expect(typeof (array as unknown as { tofile?: unknown }).tofile).toBe('function');
    expect(typeof (array as unknown as { bufferPtr?: unknown }).bufferPtr).toBe('function');
    expect(typeof (array as unknown as { setItemScalar?: unknown }).setItemScalar).toBe('function');
  });

  it('does not widen supported proxies and accepts mixed-entrypoint inputs', () => {
    const stable = supported.array([1, 2, 3]);
    expect('bufferPtr' in stable).toBe(false);
    expect((stable as unknown as { bufferPtr?: unknown }).bufferPtr).toBeUndefined();

    const broadResult = experimental.add(stable as never, stable as never);
    expect(experimental.tolist(broadResult)).toEqual([2, 4, 6]);
    expect(experimental.sum(stable as never)).toBe(6);

    const broad = experimental.array([4, 5, 6]);
    const stableResult = supported.add(broad as never, broad as never);
    expect(stableResult).toBeInstanceOf(supported.NdArray);
    expect(stableResult.tolist()).toEqual([8, 10, 12]);
    expect('bufferPtr' in stableResult).toBe(false);
  });
});
