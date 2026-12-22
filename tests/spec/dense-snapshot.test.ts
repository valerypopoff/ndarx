import { setImmediate as turn } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { withDenseHeadroom, withSnapshotCleanup } from '../../js/dense-snapshot.js';
import * as np from '../../js/index.js';
import { wasmDense } from '../../js/loader.js';
import { unwrapSupportedArray } from '../../js/supported-facade-internal.js';

// Drive notifications explicitly so these checks never depend on GC timing.
function observeCleanup(onAllocate?: (pending: number) => void) {
  const entries = new Map<Float64Array, { buffer: ArrayBufferLike; group: object }>();
  let finalize!: (buffer: ArrayBufferLike) => void;
  class Registry {
    constructor(callback: typeof finalize) { finalize = callback; }
    register(view: Float64Array, buffer: ArrayBufferLike, group: object) {
      entries.set(view, { buffer, group });
    }
    unregister(group: object) {
      for (const [view, entry] of entries) if (entry.group === group) entries.delete(view);
    }
  }
  vi.stubGlobal('FinalizationRegistry', Registry);
  try {
    const take = withSnapshotCleanup(source => {
      onAllocate?.(entries.size);
      return new Float64Array(source as Float64Array);
    }, 16, 32);
    const snapshot = (values: Float64Array) => take(values, values.length);
    function collect(view: Float64Array) {
      const { buffer } = entries.get(view)!;
      entries.delete(view);
      finalize(buffer);
    }
    return { snapshot, entries, collect };
  } finally {
    vi.unstubAllGlobals();
  }
}

it('reserves once at the large threshold and releases even for read-only use', async () => {
  const events: string[] = [];
  const source = (data: Float64Array) => { events.push('import'); return data; };
  const read = withDenseHeadroom(source, reserve => events.push(reserve ? 'reserve' : 'release'));
  const input = new Float64Array(1024 ** 2);
  read(input.subarray(0, 8), [1, 8]);
  expect(read(input, [131072, 8])).toBe(input);
  read(input, [131072, 8]);
  expect(events).toEqual(['import', 'import', 'import']);
  const larger = new Float64Array(4 * input.length);
  read(larger, [524288, 8]);
  read(input, [131072, 8]);
  read(larger, [524288, 8]);
  await turn();
  read(larger, [524288, 8]);
  expect(events.slice(3)).toEqual(['reserve', 'import', 'import', 'import', 'release', 'import']);
  expect(withDenseHeadroom(source)).toBe(source);
});

it('reserves earlier on a single CPU and releases immediately if the import throws', async () => {
  const headroom = vi.fn();
  const read = withDenseHeadroom(() => { throw new Error('bad import'); }, headroom, true);
  expect(() => read(new Float64Array(1024 ** 2), [131072, 8])).toThrow('bad import');
  expect(headroom.mock.calls).toEqual([[true], [false]]);
  await turn();
  expect(headroom).toHaveBeenCalledTimes(2);
});

it('uses one bounded destination only for consecutive large snapshots and copies the tail', async () => {
  const fallback = vi.fn((source: object) => new Float64Array(source as Float64Array));
  const input = new Float64Array(1024 ** 2 + 1);
  input.set([-0, Infinity, Number.MIN_VALUE, NaN]);
  input[input.length - 1] = 7;
  const copy = vi.fn((source: object, out: Float64Array) => out.set(source as Float64Array));
  const read = withSnapshotCleanup(fallback, 16, 128 * 1024 ** 2, copy, true);
  const first = Float64Array.of(1, 2);
  read(first, first.length);
  const actual = read(input, input.length);
  expect(fallback).toHaveBeenCalledTimes(1);
  expect(copy).toHaveBeenCalledTimes(1);
  expect(copy.mock.calls[0][1]).toBe(actual);
  expect(actual.buffer.byteLength).toBe(input.byteLength);
  expect(Buffer.from(actual.buffer).equals(Buffer.from(input.buffer))).toBe(true);
  actual.fill(0);
  expect(input.at(-1)).toBe(7);
  read(Float64Array.of(4), 1);
  read(first, first.length);
  expect(copy).toHaveBeenCalledTimes(1);
  read(first, first.length);
  expect(copy).toHaveBeenCalledTimes(2);
  await turn();
  read(first, first.length);
  expect(copy).toHaveBeenCalledTimes(2);
  expect(fallback).toHaveBeenCalledTimes(4);
});

it('resumes equal-size bursts on the next turn after a mixed-size run', async () => {
  const fallback = (source: object) => new Float64Array(source as Float64Array);
  const copy = vi.fn((source: object, out: Float64Array) => out.set(source as Float64Array));
  const read = withSnapshotCleanup(fallback, 16, 64, copy);
  for (const length of [2, 3, 3, 2, 2]) read(new Float64Array(length), length);
  expect(copy).not.toHaveBeenCalled();
  await turn();
  for (let i = 0; i < 3; i++) read(new Float64Array(3), 3);
  expect(copy).toHaveBeenCalledTimes(2);
});

it('uses the ordinary copy for older adapters during a synchronous burst', () => {
  const input = Float64Array.of(-0, 3);
  const snapshot = withSnapshotCleanup(source => new Float64Array(source as Float64Array), 16, 32);
  const first = snapshot(input, input.length);
  const second = snapshot(input, input.length);
  first.fill(9);
  expect(second).toEqual(input);
  expect(second.buffer).not.toBe(input.buffer);
});

it.runIf(np.tier === 'wasm' && process.platform === 'linux' && process.arch === 'x64'
  && process.versions.node.startsWith('24.'))('can retry an invalid private destination without consuming the source', async () => {
  await turn();
  const length = 524288 * 8;
  const input = new Float64Array(length);
  input.set([NaN, -0, Number.MIN_VALUE, Number.MAX_VALUE]);
  input[length - 1] = 17;
  wasmDense!.snapshot(wasmDense!.source(input, [length / 8, 8]), length);
  const source = wasmDense!.source(input, [length / 8, 8]);
  const short = wasmDense!.source(input.subarray(8), [length / 8 - 1, 8]);
  expect(() => wasmDense!.snapshot(short, length)).toThrow(/invalid dense snapshot length/);
  const data = wasmDense!.snapshot(source, length);
  expect(Buffer.from(data.buffer).equals(Buffer.from(input.buffer))).toBe(true);
  expect(() => wasmDense!.snapshot(source, length)).toThrow(/empty dense source/);
  expect(wasmDense!.snapshot(short, length - 8).at(-1)).toBe(17);
});

it('reclaims only the notified private snapshot and returns its byte allowance', async () => {
  const { snapshot, entries, collect } = observeCleanup();
  const input = Float64Array.of(7, -0);
  const a = snapshot(input);
  await turn();
  const b = snapshot(input);
  await turn();
  expect(entries.get(a)?.buffer).toBe(a.buffer);
  expect(entries.get(b)?.buffer).toBe(b.buffer);
  expect(entries.has(input)).toBe(false);
  collect(a);
  expect(a.byteLength).toBe(0);
  expect(entries.has(snapshot(input))).toBe(true);
  expect(b).toEqual(Float64Array.of(7, -0));
  expect(input).toEqual(b);
});

it('releases holdings before a second synchronous allocation, even a small one', async () => {
  const counts: number[] = [];
  const { snapshot, entries } = observeCleanup(count => counts.push(count));
  const a = snapshot(Float64Array.of(1, -0));
  expect(entries.has(a)).toBe(true);
  snapshot(Float64Array.of(2));
  const b = snapshot(a);
  expect(counts).toEqual([0, 0, 0]);
  expect(entries.size).toBe(0);
  await turn();
  expect(entries.has(snapshot(b))).toBe(true);
  expect(a).toEqual(Float64Array.of(1, -0));
  expect(b).toEqual(a);
  expect(b.buffer).not.toBe(a.buffer);
});

it('drops registry holdings on overflow without detaching live copies, then resumes', async () => {
  const { snapshot, entries } = observeCleanup();
  const small = snapshot(Float64Array.of(1));
  const large = snapshot(new Float64Array(5));
  expect(entries.size).toBe(0);
  const first = snapshot(Float64Array.of(3, 5, 7, 9));
  expect(entries.size).toBe(1);
  await turn();
  const next = snapshot(Float64Array.of(11, 13));
  expect(entries.size).toBe(0);
  snapshot(Float64Array.of(15, 17));
  expect(entries.size).toBe(0);
  await turn();
  expect(entries.has(snapshot(next))).toBe(true);
  expect(first).toEqual(Float64Array.of(3, 5, 7, 9));
  expect(next).toEqual(Float64Array.of(11, 13));
  expect(small[0]).toBe(1);
  expect(large.length).toBe(5);
});

it.runIf(np.tier === 'wasm')('preserves large snapshot branches across a yield and later materialization', async () => {
  const rows = 524288;
  const input = new Float64Array(rows * 8).fill(7);
  const a = np.fromFloat64Array(input, [rows, 8]);
  input.fill(9);
  const bias = np.ones([8]), scale = np.full([8], 2);
  const shifted = np.subtract(a, bias);
  const transposed = shifted.T.copy();
  const scaled = np.divide(shifted, scale);
  for (const row of [bias, scale]) {
    (unwrapSupportedArray(row) as { setItemScalar(i: number[], v: number): void }).setItemScalar([7], 99);
  }
  // Start a second independent snapshot before the first turn can finish.
  const second = np.fromFloat64Array(input, [rows, 8]).copy();
  input.fill(11);
  await turn();
  const exported = np.toTypedArray(second);
  expect(exported.at(-1)).toBe(9);
  expect(Reflect.get(exported.buffer, 'resizable')).toBe(false);
  exported.fill(0);
  expect(second.item([0, 7])).toBe(9);
  expect(np.toTypedArray(np.mean(scaled, { axis: 0 }))).toEqual(new Float64Array(8).fill(3));
  expect(a.item([0, 0])).toBe(7);
  expect(transposed.item([7, rows - 1])).toBe(6);
  expect(scaled.item([rows - 1, 7])).toBe(3);
  expect(shifted.item([0, 0])).toBe(6);
  expect(input[0]).toBe(11);
});
