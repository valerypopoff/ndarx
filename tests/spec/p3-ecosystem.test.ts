import { Readable, PassThrough } from 'stream';
import { describe, it, expect } from 'vitest';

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
} from '../../js/index.js';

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
  });

  it('fromInt32ArrayView works with ArrayBuffer', () => {
    const ab = new ArrayBuffer(4 * 3);
    const view = new Int32Array(ab);
    view.set([7, 8, 9]);

    const a = fromInt32ArrayView(ab, [3]);
    expect(a.dtype).toBe('int32');
    expect(a.toF64Array()).toEqual([7, 8, 9]);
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
