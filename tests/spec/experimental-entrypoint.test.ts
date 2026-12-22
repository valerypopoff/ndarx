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

const P2_MISC_NAMESPACE_EXPORTS = [
  'FlatIter', 'flatiter', 'iterable', 'nditer', 'ndindex', 'ndenumerate', 'nested_iters',
  'broadcast_shapes', 'broadcast', 'i0', 'setbufsize', 'getbufsize', 'show_runtime',
  'partition', 'argpartition', 'lexsort', 'nanToNum', 'applyAlongAxis', 'vectorize', 'select',
  'convolve', 'correlate', 'interp', 'block', 'dstack', 'columnStack', 'rowStack', 'vsplit',
  'hsplit', 'dsplit', 'unstack', 'piecewise', 'apply_over_axes', 'info', 'source', 'lookfor',
  'Nditer', 'Broadcast', 'finfo', 'iinfo', 'promote_types', 'result_type', 'can_cast', 'intp',
  'uintp', 'NumpyError', 'AxisError', 'DTypePromotionError', 'exceptions', 'to_dlpack',
  'from_dlpack', 'array_api', 'unwrap', 'angle', 'real_if_close', 'meshgrid', 'frompyfunc',
  'delete', 'char', 'datetime_as_string', 'busday_offset', 'busday_count', 'is_busday',
  'polynomial', 'bartlett', 'hanning', 'hamming', 'blackman', 'kaiser', 'emath', 'seterr',
  'geterr', 'errstate', 'packbits', 'unpackbits', 'testing',
] as const;

describe('experimental package entrypoint', () => {
  it('keeps the floating workflow exports as aliases of the supported functions', () => {
    for (const name of ['selectFloat32Rows', 'withFloat32Scope', 'withFloat64Scope', 'filterFiniteFloat64', 'filterFloat64Frame', 'projectionMeanSquareFloat64',
      'copyToFloat64Array', 'interleaveFloat64Into', 'addIntoFloat64Array'] as const) {
      expect(experimental[name]).toBe(supported[name]);
    }
  });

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

  it('routes p2Misc through the extracted owner while preserving the full namespace', () => {
    expect(Object.keys(experimental.p2Misc).sort()).toEqual([...P2_MISC_NAMESPACE_EXPORTS].sort());
    expect(experimental.p2Stats.partition).toBe(experimental.partition);
    expect(experimental.p2Stats.argpartition).toBe(experimental.argpartition);
    expect(experimental.p2Stats.lexsort).toBe(experimental.lexsort);
    expect(experimental.p2Misc.flatiter).toBe(experimental.flatiter);
    expect(experimental.p2Misc.nditer).toBe(experimental.nditer);
    expect(experimental.p2Misc.broadcast_shapes).toBe(experimental.broadcast_shapes);
    expect(experimental.p2Misc.i0).toBe(experimental.i0);
    expect(experimental.p2Misc.partition).toBe(experimental.partition);
    expect(experimental.p2Misc.block).toBe(experimental.block);
    expect(experimental.p2Misc.dstack).toBe(experimental.dstack);
    expect(experimental.p2Misc.unstack).toBe(experimental.unstack);
    expect(typeof experimental.p2Misc.packbits).toBe('function');
    for (const [name, implementation] of Object.entries(experimental.p2Misc)) {
      expect((experimental as Record<string, unknown>)[name]).toBe(implementation);
    }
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
