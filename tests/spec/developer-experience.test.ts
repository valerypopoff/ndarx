import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import * as np from '../../js/index.js';

describe('Supported array inspection and interchange', () => {
  it('bounds previews without materializing large broadcast views', () => {
    const a = np.array([[1, 2, 3], [4, 5, 6]]);
    expect(inspect(a.T)).toBe('NdArray<float64> shape=[3, 2] [1, 4, 2, 5, 3, 6]');
    expect(inspect(a, { maxArrayLength: 2 })).toContain('[1, 2, … 4 more]');
    expect(inspect(np.array(Float32Array.of(-0, Infinity, NaN)))).toContain('[-0, Infinity, NaN]');
    expect(inspect(np.isfinite(a))).toContain('[true, true');
    expect(inspect(np.zeros([0, 2]))).toContain('shape=[0, 2] []');
    const huge = np.broadcastTo(np.array([42]), [100000000]);
    expect(inspect(huge)).toContain('[42, 42, 42, 42, 42, 42, 42, 42, … 99999992 more]');
    expect(() => huge.toJSON()).toThrow(/binary/);
    expect(() => JSON.stringify(huge)).toThrow(/binary/);
  });

  it('reads views masks and indices in logical order', () => {
    const a = np.array([[1, 2, 3], [4, 5, 6]]);
    expect(np.tolist(a.T)).toEqual([[1, 4], [2, 5], [3, 6]]);
    expect(a.getItem('::-1,1').tolist()).toEqual([5, 2]);
    expect(np.broadcastTo(np.array([1, 2]), [2, 2]).tolist()).toEqual([[1, 2], [1, 2]]);
    expect(np.argmax(a, { axis: 1 }).tolist()).toEqual([2, 2]);
    expect(np.greater(a, 2).tolist()).toEqual([[false, false, true], [true, true, true]]);
    expect(np.zeros([], 'bool').tolist()).toBe(false);
    expect(np.frombuffer(Buffer.from([255, 0]), { dtype: 'uint8' }).tolist()).toEqual([255, 0]);
    expect(np.zeros([2, 0, 3]).tolist()).toEqual([[], []]);
    expect(() => np.zeros([100000000, 0]).tolist()).toThrow(/limit/);
    expect(() => np.array(Float32Array.of(1), [1, 1, 1, 1]).tolist()).toThrow(/rank/);
  });

  it('exports bounded JSON with shape dtype and owned flat values', () => {
    const a = np.array(Float32Array.of(1, 2, 3, 4), [2, 2]).T;
    const result = a.toJSON();
    expect(result).toEqual({ dtype: 'float32', shape: [2, 2], data: [1, 3, 2, 4] });
    expect(JSON.parse(JSON.stringify({ a }))).toEqual({ a: result });
    result.shape[0] = 8;
    result.data.fill(-1);
    expect(a.tolist()).toEqual([[1, 3], [2, 4]]);
    expect(np.isfinite(np.array([NaN, 1])).toJSON().data).toEqual([false, true]);
    expect(np.zeros([0, 2]).toJSON()).toEqual({ dtype: 'float64', shape: [0, 2], data: [] });
    expect(np.ones([]).toJSON().data).toEqual([1]);
    for (const v of [NaN, Infinity, -Infinity]) {
      expect(() => JSON.stringify(np.array([1, v]))).toThrow(/index 1/);
      expect(() => np.array([v]).toJSON()).toThrow(/index 0/);
    }
    expect(JSON.parse(JSON.stringify(np.zeros(4096))).data).toHaveLength(4096);
    const batch = np.zeros(4097);
    expect(() => JSON.stringify(batch)).toThrow(/explicit/);
    expect(batch.toJSON().data).toHaveLength(4097);
    expect(() => (a.toJSON as Function)(1)).toThrow(np.NdarxError);
  });

  it('snapshots typed inputs and preserves Float32 Buffer ranges', () => {
    const input = Float32Array.of(99, 1, 2, 3, 4, 99);
    const a = np.array(input.subarray(1, 5), [2, 2]);
    input.fill(0);
    expect(a.dtype).toBe('float32');
    expect(a.tolist()).toEqual([[1, 2], [3, 4]]);
    expect(np.array(Float64Array.of(2)).dtype).toBe('float64');
    expect(np.array(Int32Array.of(-2)).dtype).toBe('int32');
    expect(np.array(Buffer.from([255])).tolist()).toEqual([255]);
    const buf = np.toBuffer(a.T);
    expect(buf).toEqual(Buffer.from(Float32Array.of(1, 3, 2, 4).buffer));
    const packet = Buffer.concat([Buffer.alloc(3), buf, Buffer.alloc(1)]);
    const restored = np.frombuffer(packet.subarray(1), { dtype: 'float32', offset: 2, count: 4 });
    buf.fill(0);
    packet.fill(0);
    expect(restored.dtype).toBe('float32');
    expect(restored.tolist()).toEqual([1, 3, 2, 4]);
    expect(a.item([0, 0])).toBe(1);
    expect(() => np.frombuffer(packet, { dtype: 'float32', offset: 1 })).toThrow(np.NdarxError);
    expect(() => np.frombuffer(packet, { dtype: 'float32', count: 6 })).toThrow(np.NdarxError);
    expect(() => np.array(new Float32Array(3), [2, 2])).toThrow(np.NdarxError);
    expect(() => (np.array as Function)(new BigUint64Array(2))).toThrow(np.NdarxError);
  });

  it('creates rectangular identities and shape matching arrays', () => {
    expect(np.eye(2).tolist()).toEqual([[1, 0], [0, 1]]);
    expect(np.eye(2, 3, 1, 'float32').tolist()).toEqual([[0, 1, 0], [0, 0, 1]]);
    expect(np.eye(3, 2, -1).tolist()).toEqual([[0, 0], [1, 0], [0, 1]]);
    expect(np.eye(2, 2, 4).tolist()).toEqual([[0, 0], [0, 0]]);
    expect(np.eye(2, 0).shape).toEqual([2, 0]);
    expect(() => np.eye(2, 2, 0.5)).toThrow(np.NdarxError);
    expect(() => np.eye(-1)).toThrow(np.NdarxError);
    expect(() => np.eye(99999)).toThrow(np.NdarxError);
    expect(np.full(2, -1).tolist()).toEqual([-1, -1]);
    const source = np.ones([1, 2, 3], 'float32').T;
    const like = np.zerosLike(source);
    expect(like.shape).toEqual([3, 2, 1]);
    expect(like.dtype).toBe('float32');
    expect(like.sharesMemory(source)).toBe(false);
    expect(np.onesLike(np.zeros([], 'bool')).tolist()).toBe(true);
    expect(np.fullLike(np.zeros(2, 'int32'), -7).tolist()).toEqual([-7, -7]);
    expect(() => np.fullLike(np.zeros(1, 'int32'), 0.5)).toThrow(np.NdarxError);
    expect(() => np.fullLike(np.zeros(1, 'bool'), 2)).toThrow(np.NdarxError);
    expect(() => (np.onesLike as Function)({ dtype: 'float32', shape: [1] })).toThrow(np.NdarxError);
  });

  it('multiplies Float32 vectors and matrices without promotion', () => {
    const matrix = np.array(Float32Array.of(1, 2, 3, 4, 5, 6), [2, 3]);
    const q = np.array(Float32Array.of(1, -1, 2));
    const scores = np.matmul(matrix, q);
    expect(scores.dtype).toBe('float32');
    expect(scores.tolist()).toEqual([5, 11]);
    expect(np.matmul(q, matrix.T).tolist()).toEqual([5, 11]);
    expect(np.matmul(matrix.T, np.ones(2, 'float32')).tolist()).toEqual([5, 7, 9]);
    expect(np.matmul(q, q).shape).toEqual([]);
    expect(np.matmul(q, q).tolist()).toBe(6);
    expect(np.matmul(np.zeros([2, 0], 'float32'), np.zeros(0, 'float32')).tolist()).toEqual([0, 0]);
    expect(np.matmul(np.zeros(0, 'float32'), np.zeros(0, 'float32')).tolist()).toBe(0);
    expect(() => np.matmul(matrix, q.getItem('::-1'))).toThrow(/contiguous/);
    expect(() => np.matmul(matrix, np.ones(2, 'float32'))).toThrow(/\[2,3\].*\[2\]/);
    expect(() => (np.matmul as Function)(matrix, np.ones(3))).toThrow(/astype/);
    expect(scores.tolist()).toEqual([5, 11]);
  });

  it('shows received shapes and corrections after invalid operations', () => {
    const a = np.ones([2, 3]);
    expect(() => np.add(a, np.ones(4))).toThrow(/\[2,3\].*\[4\].*trailing/);
    expect(() => np.mean(a, { axis: 3 })).toThrow(/axis 3.*\[2,3\].*-2 to 1/);
    expect(() => a.reshape([3, 3])).toThrow(/\[2,3\].*\[3,3\].*-1/);
    expect(np.mean(a)).toBe(1);
  });
});
