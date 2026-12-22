import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

// Python NumPy 2.2.6, np.save(BytesIO(), a, allow_pickle=False).
// asfortranarray(arange(6, dtype='>f4').reshape(2,3)), array(-0.), empty((2,0),'i4').
const matrix = 'k05VTVBZAQB2AHsnZGVzY3InOiAnPmY0JywgJ2ZvcnRyYW5fb3JkZXInOiBUcnVlLCAnc2hhcGUnOiAoMiwgMyksIH0gICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAoAAAAAQEAAAD+AAABAgAAAQAAAAECgAAA=';
const scalar = 'k05VTVBZAQB2AHsnZGVzY3InOiAnPGY4JywgJ2ZvcnRyYW5fb3JkZXInOiBGYWxzZSwgJ3NoYXBlJzogKCksIH0gICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAoAAAAAAAAAgA==';
const empty = 'k05VTVBZAQB2AHsnZGVzY3InOiAnPGk0JywgJ2ZvcnRyYW5fb3JkZXInOiBGYWxzZSwgJ3NoYXBlJzogKDIsIDApLCB9ICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAo=';

describe('Plain numeric NumPy files', () => {
  it('loads NumPy fixtures and scores a column projection', () => {
    const source = Buffer.concat([Buffer.alloc(3), Buffer.from(matrix, 'base64')]).subarray(3);
    const x = np.loadNpy(source);
    expect(source.toString('base64')).toEqual(matrix);
    source.fill(0);
    if (x.dtype !== 'float32') throw Error('expected Float32');
    expect(x.tolist()).toEqual([[0, 1, 2], [3, 4, 5]]);
    const weights = np.eye(3, 2, -1, 'float32');
    const projection = np.matmul(x, weights);
    expect(projection.tolist()).toEqual([[1, 2], [4, 5]]);
    expect(np.add(projection, np.zerosLike(projection)).tolist()).toEqual(projection.tolist());
    const value = np.loadNpy(Buffer.from(scalar, 'base64'));
    expect(value.shape).toEqual([]);
    expect(value.item([])).toBe(-0);
    const zero = np.loadNpy(Buffer.from(empty, 'base64'));
    expect(zero.dtype).toBe('int32');
    expect(zero.shape).toEqual([2, 0]);
  });

  it('writes independent C order NPY files for views scalars and empty arrays', () => {
    const original = np.array(Float32Array.of(NaN, -0, Infinity, -Infinity, 2, 3), [2, 3]).T;
    for (const a of [original, np.array(Int32Array.of(-2147483648, 2147483647)), np.zeros([]),
      np.zeros([0, 2]), np.ones([1, 1, 3], 'float32'), np.array([1, 2, 3]).getItem('::-1')]) {
      const file = np.saveNpy(a);
      const start = 10 + file.readUInt16LE(8);
      expect(start % 64).toBe(0);
      expect(file.toString('ascii', 10, start)).toContain("'fortran_order': False");
      const copy = np.loadNpy(new Uint8Array(file.buffer, file.byteOffset, file.length));
      file.fill(0);
      expect(copy.dtype).toBe(a.dtype);
      expect(copy.shape).toEqual(a.shape);
      expect(copy.tolist()).toEqual(a.tolist());
    }
    expect(original.item([1, 0])).toBe(-0);
  });

  it('handles v2 and v3 numeric headers with misaligned input', () => {
    const v1 = np.saveNpy(np.array([1.25, -2]));
    for (const version of [2, 3]) {
      const file = Buffer.alloc(v1.length + 1).subarray(1);
      v1.copy(file);
      file[6] = version;
      const n = file.readUInt16LE(8);
      file.copyWithin(12, 10, 10 + n - 3);
      file.writeUInt32LE(n - 2, 8);
      expect(np.loadNpy(file).tolist()).toEqual([1.25, -2]);
    }
  });

  it('rejects objects and malformed metadata before reading payload values', () => {
    const v1 = Buffer.from(matrix, 'base64');
    const replace = (from: string, to: string) => Buffer.from(v1.toString('latin1').replace(from, to), 'latin1');
    for (const file of [Buffer.alloc(0), v1.subarray(1), v1.subarray(0, -1),
      Buffer.concat([v1, Buffer.alloc(1)]), replace('>f4', '|O8'), replace('>f4', '<f2'),
      replace('shape', 'descr'), replace('shape', 'other'), replace('2, 3', '   6'),
      replace('2, 3', '-2,3'), replace('2, 3', '1, 1'), replace('2, 3', '0,,1'),
      replace('True', 'None'), replace('\n', ' ')]) {
      expect(() => np.loadNpy(file)).toThrow(np.NdarxError);
    }
    expect(() => np.loadNpy(new Uint8Array(new SharedArrayBuffer(12)))).toThrow(np.NdarxError);
    expect(() => (np.saveNpy as Function)(np.ones(1, 'bool'))).toThrow(np.NdarxError);
    expect(() => (np.saveNpy as Function)({dtype: 'float32'})).toThrow(np.NdarxError);
    expect(np.loadNpy(v1).shape).toEqual([2, 3]);
  });
});
