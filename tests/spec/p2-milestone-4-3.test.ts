import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  array,
  copyto,
  savez,
  savez_compressed,
  loadz,
  npzfile,
  NpzFile,
  fromregex,
  to_dlpack,
  from_dlpack,
  array_api,
} from '../../js/experimental.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NdArrayLike = any;

function f64(a: NdArrayLike): number[] {
  return Array.from(a.toF64Array());
}

describe('Milestone 4.3: copyto', () => {
  it('copies with broadcasting into destination', () => {
    const dst = array([[0, 0, 0], [0, 0, 0]], 'int32');
    const src = array([1, 2, 3], 'int32');
    copyto(dst, src);
    expect(f64(dst)).toEqual([1, 2, 3, 1, 2, 3]);
  });

  it('applies where mask', () => {
    const dst = array([10, 20, 30, 40], 'int32');
    const src = array([1, 2, 3, 4], 'int32');
    const where = array([1, 0, 1, 0], 'bool');
    copyto(dst, src, { where });
    expect(f64(dst)).toEqual([1, 20, 3, 40]);
  });

  it('enforces casting policy before copy', () => {
    const dst = array([0, 0, 0], 'int32');
    const src = array([1.25, 2.5, 3.75], 'float64');
    expect(() => copyto(dst, src, { casting: 'no' })).toThrow(/Cannot cast/);
    expect(() => copyto(dst, src, { casting: 'safe' })).toThrow(/Cannot cast/);
    copyto(dst, src, { casting: 'unsafe' });
    expect(f64(dst)).toEqual([1, 2, 3]);
  });
});

describe('Milestone 4.3: NpzFile lazy archive', () => {
  it('opens archive lazily and materializes by key', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ndarx-p2-43-'));
    try {
      const file = join(dir, 'lazy.ndarx.npz');
      savez(file, {
        a: array([1, 2, 3], 'int32'),
        b: array([[4, 5], [6, 7]], 'float64'),
      });

      const z = npzfile(file);
      expect(z instanceof NpzFile).toBe(true);
      expect(z.keys().sort()).toEqual(['a', 'b']);
      expect(z.has('toString')).toBe(false);
      expect(() => z.get('toString')).toThrow(/does not exist/);

      const a1 = z.get('a');
      const a2 = z.get('a');
      expect(a1).toBe(a2);
      expect(f64(a1)).toEqual([1, 2, 3]);
      expect(f64(z.get('b'))).toEqual([4, 5, 6, 7]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('preserves archive keys that collide with object prototype names', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ndarx-p2-43-'));
    try {
      const file = join(dir, 'prototype-key.ndarx.npz');
      const arrays = Object.create(null) as Record<string, NdArrayLike>;
      arrays.__proto__ = array([8], 'int32');
      savez(file, arrays);

      const loaded = loadz(file);
      expect(Object.getPrototypeOf(loaded)).toBe(Object.prototype);
      expect(Object.keys(loaded)).toEqual(['__proto__']);
      expect(Object.prototype.hasOwnProperty.call(loaded, '__proto__')).toBe(true);
      expect(f64(loaded.__proto__)).toEqual([8]);

      const compressedFile = join(dir, 'prototype-key.ndarx.npz.gz');
      savez_compressed(compressedFile, arrays);
      const compressed = loadz(compressedFile);
      expect(Object.keys(compressed)).toEqual(['__proto__']);
      expect(f64(compressed.__proto__)).toEqual([8]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Milestone 4.3: fromregex', () => {
  it('parses regex capture groups into a numeric array', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ndarx-p2-43-'));
    try {
      const file = join(dir, 'data.txt');
      writeFileSync(file, 'x=1 y=2\nx=3 y=4\n');
      const out = fromregex(file, /x=(\d+)\s+y=(\d+)/g, 'int32');
      expect(Array.from(out.shape)).toEqual([2, 2]);
      expect(f64(out)).toEqual([1, 2, 3, 4]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Milestone 4.3: ndarray.tofile', () => {
  it('writes binary bytes in dtype representation for supported dtypes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ndarx-p2-43-'));
    try {
      const file = join(dir, 'arr.bin');
      const a = array([1, -2, 300], 'int16');
      a.tofile(file);
      const raw = readFileSync(file);
      expect(raw.byteLength).toBe(6);
      expect(raw.readInt16LE(0)).toBe(1);
      expect(raw.readInt16LE(2)).toBe(-2);
      expect(raw.readInt16LE(4)).toBe(300);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes text when sep is provided', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ndarx-p2-43-'));
    try {
      const file = join(dir, 'arr.txt');
      const a = array([1, 2, 3], 'int32');
      a.tofile(file, { sep: ',' });
      expect(readFileSync(file, 'utf8')).toBe('1,2,3');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('preserves uint8 values in binary mode', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ndarx-p2-43-'));
    try {
      const file = join(dir, 'arr-u8.bin');
      const a = array([0, 2, 127, 255], 'uint8');
      a.tofile(file);
      const raw = readFileSync(file);
      expect(Array.from(raw.values())).toEqual([0, 2, 127, 255]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Milestone 4.3: DLPack path', () => {
  it('roundtrips via to_dlpack/from_dlpack', () => {
    const a = array([[1, 2], [3, 4]], 'float64');
    const capsule = to_dlpack(a);
    const b = from_dlpack(capsule);
    expect(Array.from(b.shape)).toEqual([2, 2]);
    expect(f64(b)).toEqual([1, 2, 3, 4]);
  });

  it('supports __dlpack__ protocol through array_api.from_dlpack', () => {
    const a = array([7, 8, 9], 'int32');
    const b = array_api.from_dlpack(a);
    expect(f64(b)).toEqual([7, 8, 9]);
  });

  it('exposes __dlpack_device__ as cpu tuple', () => {
    const a = array([1, 2], 'float64');
    expect(a.__dlpack_device__()).toEqual([1, 0]);
  });
});
