import { Readable, PassThrough } from 'stream';
import { runInNewContext } from 'node:vm';
import { describe, it, expect, vi } from 'vitest';
import { NdArrayLite } from '../../js/ndarray-lite.js';

import {
  Arena,
  currentArena,
  chunked,
  chunkedAsync,
  toTypedArray,
  fromTypedArray,
  fromFloat64ArrayView,
  fromInt32ArrayView,
  toBuffer,
  fromBuffer,
  frombuffer,
  fromStream,
  toStream,
  toArrowTable,
  fromArrowTable,
  array,
  zeros,
  ones,
  arange,
  add,
  multiplyScalar,
  where_,
} from '../../js/experimental.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NdArrayLike = any;

async function readAll(stream: PassThrough): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

// ---------------------------------------------------------------------------
// P3-B: Arena
// ---------------------------------------------------------------------------

describe('P3-B: Arena', () => {
  it('tracks arrays manually', () => {
    const arena = new Arena();
    arena.track(zeros([3]));
    arena.track(ones([4]));
    expect(arena.size).toBe(2);
  });

  it('run() manages the current arena stack correctly', () => {
    const outer = new Arena();
    const inner = new Arena();

    outer.run(() => {
      expect(currentArena()).toBe(outer);
      inner.run(() => {
        expect(currentArena()).toBe(inner);
      });
      expect(currentArena()).toBe(outer);
    });

    expect(currentArena()).toBeNull();
  });

  it('auto-tracks free-function results created inside run()', () => {
    const arena = new Arena();
    const a = array([1, 2, 3], [3]);
    const b = array([4, 5, 6], [3]);

    arena.run(() => {
      const c = add(a, b);
      const d = multiplyScalar(c, 2);
      expect(d.toF64Array()).toEqual([10, 14, 18]);
      expect(arena.size).toBeGreaterThanOrEqual(2);
    });
  });

  it('auto-tracks NdArray method results created inside run()', () => {
    const arena = new Arena();
    const a = arange(6, null, null, 'int32').reshape([2, 3]);

    arena.run(() => {
      const t = a.T;
      const f = t.flatten();
      expect(f.shape).toEqual([6]);
      expect(arena.size).toBeGreaterThanOrEqual(2);
    });
  });

  it('free() clears tracked arrays and prevents reuse', () => {
    const arena = new Arena();
    arena.track(zeros([3]));
    expect(arena.size).toBe(1);

    arena.free();
    expect(arena.size).toBe(0);
    expect(arena.isFreed).toBe(true);
    expect(() => arena.run(() => 1)).toThrow(/freed/i);
  });

  it('run() rejects async callbacks to avoid lost tracking', () => {
    const arena = new Arena();
    expect(() =>
      arena.run(async () => {
        await Promise.resolve();
        return 1;
      }),
    ).toThrow(/does not support async callbacks/i);
  });
});

// ---------------------------------------------------------------------------
// P3-C: Chunked operations
// ---------------------------------------------------------------------------

describe('P3-C: Chunked operations', () => {
  it('chunked processes 1-D input and preserves size', () => {
    const a = arange(10);
    const r = chunked(a, 3, (chunk: NdArrayLike) => multiplyScalar(chunk, 2));
    expect(r.shape).toEqual([10]);
    expect(r.toF64Array()).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
  });

  it('chunked enforces callback output size per chunk', () => {
    const a = arange(6);
    expect(() =>
      chunked(a, 3, () => zeros([2])),
    ).toThrow(/output size must match input chunk size/i);
  });

  it('chunked enforces callback output ndim = 1', () => {
    const a = arange(6);
    expect(() =>
      chunked(a, 3, () => zeros([1, 3])),
    ).toThrow(/must return a 1-D array/i);
  });

  it('chunked rejects non-1D input', () => {
    const a = zeros([2, 3]);
    expect(() => chunked(a, 2, (c: NdArrayLike) => c)).toThrow(/input must be 1-D/i);
  });

  it('chunkedAsync accepts async callback and yields correct output', async () => {
    const a = arange(8);
    const r = await chunkedAsync(a, 3, async (chunk: NdArrayLike) => {
      await new Promise<void>((resolve) => setImmediate(resolve));
      return multiplyScalar(chunk, 3);
    });
    expect(r.toF64Array()).toEqual([0, 3, 6, 9, 12, 15, 18, 21]);
  });

  it('chunked validates callback output even for empty inputs', () => {
    const a = zeros([0]);
    expect(() => chunked(a, 4, () => zeros([1]))).toThrow(/must match input chunk size/i);
  });
});

// ---------------------------------------------------------------------------
// P3-D: TypedArray / Buffer interop
// ---------------------------------------------------------------------------

describe('P3-D: TypedArray and Buffer interop', () => {
  it('toTypedArray chooses dtype-matching TypedArray when possible', () => {
    const a = array([10, 20, 30], [3], 'int32');
    const ta = toTypedArray(a);
    expect(ta).toBeInstanceOf(Int32Array);
    expect(Array.from(ta)).toEqual([10, 20, 30]);
  });

  it('keeps JS-lite storage private when exporting a contiguous array', () => {
    const data = Float64Array.of(1, 2, 3);
    const lite = new NdArrayLite(data, [3]);
    const output = toTypedArray(lite);
    expect(output).toEqual(data);
    output[0] = 99;
    expect(lite.item([0])).toBe(1);
  });

  it.each([Float32Array, Float64Array])('exports an independent typed copy of a transposed %s view', (Typed) => {
    const view = fromTypedArray(new Typed([1, -0, 3, 4, 5, 6]), [2, 3]).T;
    Object.defineProperty(view, 'toF64Array', { value() { throw new Error('boxed conversion'); } });
    const output = toTypedArray(view);
    expect(output).toBeInstanceOf(Typed);
    expect(Array.from(output)).toEqual([1, 4, -0, 5, 3, 6]);
    output[0] = 99;
    structuredClone(output, { transfer: [output.buffer] });
    expect(Array.from(toTypedArray(view))).toEqual([1, 4, -0, 5, 3, 6]);
  });

  it('fromTypedArray validates shape exactly (including scalar shape)', () => {
    const data = new Float64Array([1, 2]);
    expect(() => fromTypedArray(data, [])).toThrow(/requires 1 elements/i);
  });

  it('fromTypedArray respects dtype override', () => {
    const data = new Float64Array([1, 2, 3]);
    const a = fromTypedArray(data, [3], 'int32');
    expect(a.dtype).toBe('int32');
    expect(a.toF64Array()).toEqual([1, 2, 3]);
  });

  it('imports the exact Float32 span without trusting shadow properties or retaining shared storage', () => {
    const storage = new SharedArrayBuffer(6 * Float32Array.BYTES_PER_ELEMENT);
    const data = new Float32Array(storage, 4, 4);
    data.set([-0, 2 ** -149, 1.25, -Infinity]);
    Object.defineProperties(data, {
      byteOffset: { get() { throw new Error('shadow offset'); } },
      buffer: { get() { throw new Error('shadow buffer'); } },
      length: { get() { throw new Error('shadow length'); } },
    });
    const inferred = fromTypedArray(data, [2, 2]);
    const explicit = fromTypedArray(data, [4], 'float32');
    const binary = fromBuffer(Buffer.from(storage, 4, 16), 'float32', [4]);
    data.fill(99);
    for (const result of [inferred, explicit, binary]) {
      expect(result.dtype).toBe('float32');
      expect(Array.from(result.toF64Array())).toEqual([-0, 2 ** -149, 1.25, -Infinity]);
    }
    const detached = new Float32Array(1);
    structuredClone(detached, { transfer: [detached.buffer] });
    expect(() => fromTypedArray(detached, [0], 'float32')).toThrow();
    const narrowed = fromTypedArray(Float64Array.of(1.1), [1], 'float32');
    expect(narrowed.item([0])).toBe(Math.fround(1.1));
  });

  it('toBuffer/fromBuffer roundtrip in binary mode', () => {
    const a = array([1, 2, 3, 4], [2, 2], 'float64');
    const buf = toBuffer(a);
    const b = fromBuffer(buf, 'float64', [2, 2]);
    expect(b.shape).toEqual([2, 2]);
    expect(b.toF64Array()).toEqual([1, 2, 3, 4]);
  });

  it('fromFloat64ArrayView works with SharedArrayBuffer', () => {
    const sab = new SharedArrayBuffer(8 * 4);
    const view = new Float64Array(sab);
    view.set([1.5, 2.5, 3.5, 4.5]);

    const a = fromFloat64ArrayView(sab, [2, 2]);
    expect(a.shape).toEqual([2, 2]);
    expect(a.toF64Array()).toEqual([1.5, 2.5, 3.5, 4.5]);
    view.fill(99);
    expect(a.toF64Array()).toEqual([1.5, 2.5, 3.5, 4.5]);
  });

  it('fromInt32ArrayView works with ArrayBuffer', () => {
    const ab = new ArrayBuffer(4 * 3);
    const view = new Int32Array(ab);
    view.set([7, 8, 9]);

    const a = fromInt32ArrayView(ab, [3]);
    expect(a.dtype).toBe('int32');
    expect(a.toF64Array()).toEqual([7, 8, 9]);
  });

  it('preflights typed-array conversion and view allocations', () => {
    const firstJsNumberBeyondLimit = 1024 * 1024 * 1024 / 8 + 1;
    let iterated = false;
    const fakeUint8 = {
      length: firstJsNumberBeyondLimit,
      [Symbol.iterator]() {
        iterated = true;
        return [][Symbol.iterator]();
      },
    } as unknown as Uint8Array;

    expect(() => fromTypedArray(fakeUint8, [firstJsNumberBeyondLimit], 'uint8')).toThrow(
      /temporary per-array limit/,
    );
    expect(iterated).toBe(false);
    expect(() => fromFloat64ArrayView(new ArrayBuffer(8), [firstJsNumberBeyondLimit])).toThrow(
      /temporary per-array limit/,
    );
    expect(() => fromInt32ArrayView(new ArrayBuffer(4), [268_435_457])).toThrow(
      /temporary per-array limit/,
    );
  });

  it('uses intrinsic typed-array metadata and indexed snapshots', () => {
    const crossRealm = runInNewContext('new Uint8Array([3, 4])') as Uint8Array;
    const crossRealmArray = fromTypedArray(crossRealm, [2]);
    expect(crossRealmArray.dtype).toBe('uint8');
    expect(crossRealmArray.toF64Array()).toEqual([3, 4]);

    const misleadingLength = new Uint8Array([5]);
    Object.defineProperty(misleadingLength, 'length', { get: () => 2 });
    expect(() => fromTypedArray(misleadingLength, [2], 'uint8')).toThrow(/got 1/);

    const customIterator = new Uint8Array([6, 7]);
    customIterator[Symbol.iterator] = function* () {
      while (true) yield 99;
    };
    expect(fromTypedArray(customIterator, [2], 'uint8').toF64Array()).toEqual([6, 7]);

    const sharedCrossRealm = runInNewContext(`
      (() => {
        const buffer = new SharedArrayBuffer(8);
        const view = new Float64Array(buffer);
        view[0] = 1.5;
        return view;
      })()
    `) as Float64Array;
    const sharedSnapshot = fromTypedArray(sharedCrossRealm, [1]);
    sharedCrossRealm[0] = 9;
    expect(sharedSnapshot.toF64Array()).toEqual([1.5]);
  });

  it('fromBuffer handles misaligned buffer slices', () => {
    const raw = Buffer.alloc(1 + (8 * 2));
    raw.writeDoubleLE(1.25, 1);
    raw.writeDoubleLE(2.5, 9);
    const sliced = raw.subarray(1);

    const a = fromBuffer(sliced, 'float64', [2]);
    expect(a.toF64Array()).toEqual([1.25, 2.5]);
  });

  it('frombuffer supports dtype/count/offset NumPy-style options', () => {
    const raw = Buffer.alloc(8 * 4);
    raw.writeDoubleLE(10, 0);
    raw.writeDoubleLE(20, 8);
    raw.writeDoubleLE(30, 16);
    raw.writeDoubleLE(40, 24);

    const a = frombuffer(raw, { dtype: 'float64', count: 2, offset: 8 });
    expect(a.shape).toEqual([2]);
    expect(a.dtype).toBe('float64');
    expect(a.toF64Array()).toEqual([20, 30]);
  });

  it('frombuffer infers full element count when count is omitted', () => {
    const raw = Buffer.from(new Uint8Array([4, 3, 2, 1]).buffer);
    const a = frombuffer(raw, { dtype: 'uint8' });
    expect(a.shape).toEqual([4]);
    expect(a.dtype).toBe('uint8');
    expect(a.toF64Array()).toEqual([4, 3, 2, 1]);
  });

  it('frombuffer throws when offset and dtype itemsize are incompatible', () => {
    const raw = Buffer.alloc(10);
    expect(() => frombuffer(raw, { dtype: 'float64', offset: 1 })).toThrow(/divisible by itemsize/i);
  });

  it('frombuffer throws when requested count exceeds available elements', () => {
    const raw = Buffer.alloc(8);
    expect(() => frombuffer(raw, { dtype: 'float64', count: 2 })).toThrow(/exceeds available/i);
  });

  it('rejects oversized misaligned buffers before copying them', () => {
    const fake = new Proxy(Buffer.alloc(8), {
      get(target, property) {
        if (property === 'byteLength') return 200_000_000 * 8;
        if (property === 'byteOffset') return 1;
        return Reflect.get(target, property, target);
      },
    });

    expect(() => fromBuffer(fake, 'float64', [200_000_000]))
      .toThrow(/temporary per-array limit/i);
  });
});

// ---------------------------------------------------------------------------
// P3-D: Stream interop
// ---------------------------------------------------------------------------

describe('P3-D: Stream interop', () => {
  it('fromStream parses text mode', async () => {
    const readable = Readable.from(['1 2 3 4']);
    const a = await fromStream(readable, 'float64', [2, 2], { mode: 'text' });
    expect(a.shape).toEqual([2, 2]);
    expect(a.toF64Array()).toEqual([1, 2, 3, 4]);
  });

  it('fromStream parses binary mode', async () => {
    const values = new Float64Array([5, 6, 7, 8]);
    const readable = Readable.from([
      Buffer.from(values.buffer, values.byteOffset, values.byteLength),
    ]);
    const a = await fromStream(readable, 'float64', [2, 2], { mode: 'binary' });
    expect(a.toF64Array()).toEqual([5, 6, 7, 8]);
  });

  it('validates explicit stream shape before consuming input', async () => {
    let pulls = 0;
    const readable = Readable.from((async function* () {
      pulls++;
      yield Buffer.from('1');
    })());

    await expect(
      fromStream(readable, 'float64', new Array<number>(65).fill(1), { mode: 'text' }),
    ).rejects.toThrow(/metadata length|rank/);
    expect(pulls).toBe(0);

    const hugeGenericReadable = Readable.from((async function* () {
      pulls++;
      yield Buffer.alloc(0);
    })());
    await expect(
      fromStream(hugeGenericReadable, 'uint8', [200_000_000], { mode: 'binary' }),
    ).rejects.toThrow(/temporary per-array limit/);
    expect(pulls).toBe(0);

    const unsupportedReadable = Readable.from((async function* () {
      pulls++;
      yield Buffer.alloc(0);
    })());
    await expect(
      fromStream(unsupportedReadable, 'float16', [0], { mode: 'binary' }),
    ).rejects.toThrow(/not supported/);
    expect(pulls).toBe(0);
  });

  it('snapshots stream shape before awaiting input', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const mutableShape = [1];
    const readable = Readable.from((async function* () {
      await gate;
      yield Buffer.from(new Float64Array([7]).buffer);
    })());

    const pending = fromStream(readable, 'float64', mutableShape, { mode: 'binary' });
    mutableShape[0] = 2;
    release();
    const result = await pending;
    expect(result.shape).toEqual([1]);
    expect(result.toF64Array()).toEqual([7]);
  });

  it('coalesces highly fragmented stream input before concatenation', async () => {
    const chunkCount = 5_000;
    const concat = vi.spyOn(Buffer, 'concat');
    try {
      const readable = Readable.from((function* () {
        for (let i = 0; i < chunkCount; i++) {
          yield Buffer.alloc(0);
          yield Buffer.from([i & 0xff]);
        }
      })());
      const result = await fromStream(readable, 'uint8', [chunkCount], { mode: 'binary' });

      expect(result.shape).toEqual([chunkCount]);
      const inputConcat = concat.mock.calls.find(([, total]) => total === chunkCount);
      expect(inputConcat?.[0].length).toBe(1);
    } finally {
      concat.mockRestore();
    }
  });

  it('toStream writes text mode', async () => {
    const out = new PassThrough();
    const readPromise = readAll(out);

    const a = array([1, 2, 3], [3]);
    await toStream(a, out, { mode: 'text', separator: ',' });

    const content = (await readPromise).toString('utf-8').trim();
    expect(content).toBe('1,2,3');
  });

  it('toStream text mode preserves separators across chunk boundaries', async () => {
    const out = new PassThrough();
    const readPromise = readAll(out);

    const a = array([1, 2, 3, 4], [4]);
    await toStream(a, out, { mode: 'text', separator: ',', chunkElements: 2, trailingNewline: false });

    const content = (await readPromise).toString('utf-8');
    expect(content).toBe('1,2,3,4');
  });

  it('toStream writes binary mode', async () => {
    const out = new PassThrough();
    const readPromise = readAll(out);

    const a = array([1, 2, 3], [3]);
    await toStream(a, out, { mode: 'binary' });

    const buf = await readPromise;
    const raw = new Float64Array(buf.buffer, buf.byteOffset, buf.byteLength / 8);
    expect(Array.from(raw)).toEqual([1, 2, 3]);
  });

  it('fromStream rejects invalid numeric tokens in text mode', async () => {
    const readable = Readable.from(['1,foo,3']);
    await expect(fromStream(readable, 'float64', undefined, { mode: 'text', separator: ',' }))
      .rejects
      .toThrow(/invalid numeric token/i);
  });

  it('toStream rejects non-positive chunkElements', async () => {
    const out = new PassThrough();
    const a = array([1, 2], [2]);
    await expect(
      toStream(a, out, { mode: 'text', chunkElements: 0 }),
    ).rejects.toThrow(/chunkElements must be a positive integer/i);
    out.destroy();
  });

  it('fromStream validates mode values', async () => {
    const readable = Readable.from(['1 2']);
    await expect(
      fromStream(readable, 'float64', [2], { mode: 'csv' as any }),
    ).rejects.toThrow(/invalid stream mode/i);
  });
});

// ---------------------------------------------------------------------------
// P3-D: Optional Arrow adapters
// ---------------------------------------------------------------------------

describe('P3-D: Arrow adapter exports', () => {
  it('exports Arrow adapter functions', () => {
    expect(typeof toArrowTable).toBe('function');
    expect(typeof fromArrowTable).toBe('function');
  });

  it('throws a clear error when apache-arrow is not installed', async () => {
    const a = array([1, 2, 3], [3]);
    try {
      const table = await toArrowTable(a);
      expect(table).toBeDefined();
    } catch (err) {
      expect(String(err)).toMatch(/apache-arrow/i);
    }
  });

  it('validates Arrow options before invoking table callbacks', async () => {
    let called = false;
    const table = {
      getChildAt() {
        called = true;
        return new Uint8Array([1]);
      },
    };
    await expect(
      fromArrowTable(table, { shape: new Array<number>(65).fill(1) }),
    ).rejects.toThrow(/metadata length|rank/);
    expect(called).toBe(false);

    await expect(
      fromArrowTable(table, { shape: [200_000_000], dtype: 'uint8' }),
    ).rejects.toThrow(/temporary per-array limit/);
    expect(called).toBe(false);
  });

  it('preserves table callback receivers while accepting an opaque Arrow-shaped value', async () => {
    let receivedExpectedThis = false;
    let fallbackGetterRead = false;
    const table = {
      getChildAt() {
        receivedExpectedThis = this === table;
        return {
          toArray() {
            return new Int32Array([4, 5, 6]);
          },
        };
      },
      get getColumnAt() {
        fallbackGetterRead = true;
        throw new Error('unused fallback getter must not run');
      },
    };

    const value = await fromArrowTable(table);

    expect(receivedExpectedThis).toBe(true);
    expect(fallbackGetterRead).toBe(false);
    expect(value.dtype).toBe('int32');
    expect(value.shape).toEqual([3]);
    expect(Array.from(value.toF64Array())).toEqual([4, 5, 6]);
  });

  it('uses the intrinsic bind when an opaque callback shadows Function.bind', async () => {
    let receivedExpectedThis = false;
    let expectedTable: unknown;
    const getChildAt = function (this: unknown) {
      receivedExpectedThis = this === expectedTable;
      return { toArray: () => new Int32Array([7, 8]) };
    };
    Object.defineProperty(getChildAt, 'bind', {
      value: () => () => undefined,
    });
    const table = { getChildAt };
    expectedTable = table;

    const value = await fromArrowTable(table);

    expect(receivedExpectedThis).toBe(true);
    expect(Array.from(value.toF64Array())).toEqual([7, 8]);
  });

  it('rejects malformed Arrow-shaped values without invoking hostile getters', async () => {
    const malformedTable = { getChildAt: 42 };
    await expect(fromArrowTable(malformedTable)).rejects.toThrow(
      /could not resolve Arrow column/i,
    );

    const hostileTable = {
      get getChildAt() {
        throw new Error('hostile table getter');
      },
    };
    await expect(fromArrowTable(hostileTable)).rejects.toThrow(
      /could not resolve Arrow column/i,
    );

    const tableWithHostileColumn = {
      getChildAt: () => ({
        get toArray() {
          throw new Error('hostile column getter');
        },
      }),
    };
    await expect(fromArrowTable(tableWithHostileColumn)).rejects.toThrow(
      /unsupported Arrow column representation/i,
    );
  });
});

// ---------------------------------------------------------------------------
// P3-E: Error message quality
// ---------------------------------------------------------------------------

describe('P3-E: Better error messages', () => {
  it('broadcast errors include shape and dtype context', () => {
    const a = array([1, 2, 3, 4, 5, 6], [2, 3], 'float64');
    const b = array([1, 2, 3, 4, 5, 6, 7, 8], [2, 4], 'int32');

    try {
      add(a, b);
      throw new Error('expected add() to throw');
    } catch (err) {
      const msg = String(err);
      expect(msg).toMatch(/broadcast together/i);
      expect(msg).toMatch(/shape/i);
      expect(msg).toMatch(/dtype/i);
    }
  });

  it('where() condition dtype error reports actual dtype and shape', () => {
    const cond = array([1, 0, 1], [3], 'int32');
    const x = array([1, 2, 3], [3], 'float64');
    const y = array([9, 9, 9], [3], 'float64');

    try {
      where_(cond, x, y);
      throw new Error('expected where_() to throw');
    } catch (err) {
      const msg = String(err);
      expect(msg).toMatch(/condition/i);
      expect(msg).toMatch(/dtype/i);
      expect(msg).toMatch(/shape/i);
      expect(msg).toMatch(/int32/i);
    }
  });
});
