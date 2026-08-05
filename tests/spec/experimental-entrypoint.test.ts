import { describe, expect, it } from 'vitest';

import * as experimental from '../../js/experimental.js';
import * as supported from '../../js/index.js';
import contract from '../../docs/public-api-contract.json';

const P2_ARRAY_NAMESPACE_EXPORTS = [
  'asarray', 'asanyarray', 'asarray_chkfinite', 'ascontiguousarray',
  'asfortranarray', 'requireArray', 'atleast_1d', 'atleast_2d', 'atleast_3d',
  'logspace', 'geomspace', 'indices', 'ix_', 'ogrid', 'mgrid', 'vander',
  'diagflat', 'tri', 'tile', 'repeat', 'append', 'delete_', 'insert', 'resize',
  'trim_zeros', 'pad', 'choose', 'place', 'put', 'putmask', 'fill_diagonal',
  'mask_indices',
] as const;

describe('experimental package entrypoint', () => {
  it('contains the supported surface plus the labelled long tail', () => {
    const names = new Set(Object.keys(experimental));
    for (const record of contract.runtimeExports) expect(names.has(record.name)).toBe(true);
    expect(names.size).toBeGreaterThan(contract.runtimeExports.length);
    expect(typeof experimental.memmap).toBe('function');
    expect(typeof experimental.fft).toBe('function');
  });

  it('preserves the complete p2Array namespace while domains are extracted incrementally', () => {
    expect(Object.keys(experimental.p2Array).sort()).toEqual([...P2_ARRAY_NAMESPACE_EXPORTS].sort());
    for (const name of P2_ARRAY_NAMESPACE_EXPORTS) {
      expect(experimental.p2Array[name]).toBe((experimental as Record<string, unknown>)[name]);
    }
  });

  it('routes p2Linalg through the extracted owner without exposing its fallback', () => {
    expect(experimental.p2Linalg.linalg).toBe(experimental.linalg);
    expect(experimental.p2Linalg.einsum).toBe(experimental.einsum);
    expect(experimental.p2Linalg.linalg.diagonal).toBe(experimental.linalgDiagonal);
    expect(experimental.p2Linalg).not.toHaveProperty('estimateEigenvaluesFallback');
  });

  it('routes p2Io through the extracted owner without exposing serialization internals', () => {
    expect(experimental.p2Io.save).toBe(experimental.save);
    expect(experimental.p2Io.fromstring).toBe(experimental.fromstring);
    expect(experimental.p2Io.NpzFile).toBe(experimental.NpzFile);
    for (const [name, implementation] of Object.entries(experimental.p2Io)) {
      expect((experimental as Record<string, unknown>)[name]).toBe(implementation);
    }
    expect(experimental.p2Io).not.toHaveProperty('SavePayloadV1');
    expect(experimental.p2Io).not.toHaveProperty('parseSavezFile');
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
