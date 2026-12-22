import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as np from '../../js/index.js';
import { observeAlphaFixture, validateAlphaFixture, type Fixtures } from '../crossval/alpha-fixture-runner.js';

const values = (array: np.SupportedNdArray<'float32'>) => Array.from(np.toTypedArray(array));
const fails = (operation: () => unknown, code: np.NdarxErrorCode) => {
  let error: unknown;
  try { operation(); } catch (caught) { error = caught; }
  expect(error).toBeInstanceOf(np.NdarxError);
  expect((error as np.NdarxError).code).toBe(code);
};

describe('Float32 owned interchange', () => {
  const corpus = JSON.parse(readFileSync(new URL('../crossval/fixtures.json', import.meta.url), 'utf8')) as Fixtures;
  const cases = corpus.cases.filter(fixture => fixture.id.startsWith('float32_') && fixture.op !== 'float32Kernel');
  it('keeps interchange cases separate from the frozen source oracle and promoted kernels', () => {
    expect(corpus.numpy_version).toBe('2.2.6'); expect(cases).toHaveLength(12);
    const reference = JSON.parse(readFileSync(new URL('../crossval/float32-kernel-reference.json', import.meta.url), 'utf8'));
    expect(reference.numpy_version).toBe('2.2.6'); expect(reference.total_cases).toBe(110);
    expect(reference.evidence_class).toContain('NOT runtime parity');
    expect(new Set(reference.cases.map((item: { id: string }) => item.id)).size).toBe(110);
    expect(reference.cases.every((item: { expected: { dtype: string } }) => item.expected.dtype === 'float32')).toBe(true);
    // Source-oracle provenance is not runtime proof; promoted cases execute in float32-kernels.test.ts.
    expect(reference.cases.find((item: { id: string }) => item.id === 'p5_ref_mean_cancellation').expected.values).toEqual([0]);
  });
  for (const fixture of cases) it(`matches NumPy: ${fixture.id}`, () => {
    expect(validateAlphaFixture(fixture, observeAlphaFixture(np, fixture))).toEqual([]);
  });

  it('copies typed subarrays and exports independent Float32 buffers', () => {
    const source = new Float32Array([99, 1.25, 2.5, 3.75, 5, 99]);
    const array = np.fromFloat32Array(source.subarray(1, 5), [2, 2]);
    expect(array.dtype).toBe('float32'); expect(array.nbytes).toBe(16); expect(array.itemSize).toBe(4);
    source.fill(99);
    const first = np.toTypedArray(array), second = np.toTypedArray(array);
    expect(first).toBeInstanceOf(Float32Array);
    expect(Array.from(first)).toEqual([1.25, 2.5, 3.75, 5]);
    first[0] = -999; expect(second[0]).toBe(1.25); expect(array.item([0, 0])).toBe(1.25);
    const received = structuredClone(second, { transfer: [second.buffer] });
    expect(second.byteLength).toBe(0); expect(Array.from(received)).toEqual([1.25, 2.5, 3.75, 5]);
    expect(values(array)).toEqual([1.25, 2.5, 3.75, 5]);
  });

  it('preserves special values, signed zeros and subnormal bits', () => {
    const bits = new Uint32Array([0, 0x80000000, 0x7f800000, 0xff800000, 1, 0x007fffff, 0x00800000, 0x7fc01234]);
    const output = np.toTypedArray(np.fromFloat32Array(new Float32Array(bits.buffer), [2, 4]));
    expect(Array.from(new Uint32Array(output.buffer, output.byteOffset, output.length))).toEqual(Array.from(bits));
  });

  it('traverses transpose, offset, reversed and zero-stride views in logical C order', () => {
    const owner = np.fromFloat32Array(new Float32Array([1, 2, 3, 4, 5, 6]), [2, 3]);
    const transpose = owner.T;
    expect(transpose.dtype).toBe('float32'); expect(transpose.sharesMemory(owner)).toBe(true);
    expect(values(transpose)).toEqual([1, 4, 2, 5, 3, 6]);
    expect(values(owner.getItem('1:,:'))).toEqual([4, 5, 6]);
    expect(values(owner.getItem('::-1,::-1'))).toEqual([6, 5, 4, 3, 2, 1]);
    const broadcast = np.broadcastTo(np.fromFloat32Array(new Float32Array([1, 2, 3]), [3]), [2, 3]);
    expect(values(broadcast)).toEqual([1, 2, 3, 1, 2, 3]);
    expect(owner.tolist()).toEqual([[1, 2, 3], [4, 5, 6]]);
    expect(np.tolist(owner)).toEqual(owner.tolist());
    const copy = transpose.copy(); expect(copy.sharesMemory(owner)).toBe(false); expect(copy.isCContiguous).toBe(true);
    expect(values(transpose.flatten())).toEqual(values(transpose));
    expect(np.ascontiguousarray(owner)).toBe(owner);
    expect(np.ascontiguousarray(transpose).sharesMemory(owner)).toBe(false);
    expect(values(owner)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('handles scalar, empty, rank-3 reshape and retained rank-64 import/export', () => {
    const scalar = np.fromFloat32Array(new Float32Array([-0]), []);
    expect(Object.is(np.toTypedArray(scalar)[0], -0)).toBe(true);
    expect(scalar.reshape([1]).sharesMemory(scalar)).toBe(true);
    const empty = np.fromFloat32Array(new Float32Array(0), [0, 3]);
    expect(np.toTypedArray(empty.T)).toHaveLength(0);
    const cube = np.fromFloat32Array(Float32Array.from({ length: 24 }, (_, i) => i), [24]).reshape([2, 3, -1]);
    expect(cube.shape).toEqual([2, 3, 4]); expect(values(cube.T)).toHaveLength(24);
    expect(np.toTypedArray(np.fromFloat32Array(new Float32Array([7]), Array(64).fill(1)))[0]).toBe(7);
    fails(() => cube.reshape([1, 2, 3, 4]), 'NDARX_E_VALUE');
    fails(() => cube.T.reshape([24]), 'NDARX_E_VALUE');
  });

  it('snapshots caller shape once and does not trust shadowed typed-array metadata', () => {
    const source = new Float32Array([1, 2, 3, 4]);
    for (const name of ['length', 'byteOffset', 'byteLength', 'buffer']) {
      Object.defineProperty(source, name, { get() { throw new Error(`must not read caller ${name}`); } });
    }
    let reads = 0;
    const shape = [2, 2]; Object.defineProperty(shape, 0, { get() { reads++; return 2; } });
    expect(values(np.fromFloat32Array(source, shape))).toEqual([1, 2, 3, 4]); expect(reads).toBe(1);
    fails(() => np.fromFloat32Array(source, [3]), 'NDARX_E_VALUE');
    fails(() => np.fromFloat32Array(new Float32Array(1), [2 ** 30]), 'NDARX_E_VALUE');
    fails(() => np.fromFloat32Array(new Float64Array(1) as unknown as Float32Array, [1]), 'NDARX_E_TYPE');
  });

  it('rejects detached inputs including detached empty buffers and keeps failure sources valid', () => {
    for (const length of [0, 1]) {
      const input = new Float32Array(length); structuredClone(input, { transfer: [input.buffer] });
      fails(() => np.fromFloat32Array(input, [length]), 'NDARX_E_TYPE');
    }
    const input = np.fromFloat32Array(new Float32Array([1, 2]), [2]);
    fails(() => input.reshape([3]), 'NDARX_E_RESHAPE'); expect(values(input)).toEqual([1, 2]);
  });

  it('copies shared input before handing it to either raw adapter', () => {
    const input = new Float32Array(new SharedArrayBuffer(16)); input.set([1, 2, 3, 4]);
    const array = np.fromFloat32Array(input, [2, 2]); input.fill(0);
    expect(values(array)).toEqual([1, 2, 3, 4]);
  });

  it('keeps unpromoted Float32 roles and raw export methods outside the supported contract', () => {
    const array = np.fromFloat32Array(new Float32Array([1, 2]), [2]);
    for (const call of [() => (np.dot as Function)(array, array),
      () => (np.toBuffer as Function)(np.zeros(2, 'int32')), () => (np.equal as Function)(array, np.ones([2]))]) fails(call, 'NDARX_E_DTYPE');
    expect(np.toBuffer(array)).toEqual(Buffer.from(Float32Array.of(1, 2).buffer));
    expect(np.equal(array, array).dtype).toBe('bool');
    expect((array as unknown as Record<string, unknown>).toF32TypedArray).toBeUndefined();
    fails(() => (np.fromFloat32Array as Function)(new Float32Array([1]), [1], 'extra'), 'NDARX_E_TYPE');
  });
});
