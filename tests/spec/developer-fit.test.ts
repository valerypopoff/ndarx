import { describe, expect, it } from 'vitest';
import * as n from '../../js/index.js';

describe('Grouped reductions and coordinate selection', () => {
  for (const Type of [Float32Array, Float64Array]) {
    it(`reduces logical groups once on ${Type.name} including transposed and reversed views`, () => {
      const a = n.array(Type.from({length: 24}, (_, i) => i), [2,3,4]);
      const opts = {axis: [-1,0] as const};
      expect(n.sum(a, opts).tolist()).toEqual([60,92,124]);
      expect(n.mean(a, {axis: [0,1]}).tolist()).toEqual([10,11,12,13]);
      expect(n.mean(a.T, opts).tolist()).toEqual([7.5,11.5,15.5]);
      expect(n.mean(a.getItem('::-1,::-1,:'), opts).tolist()).toEqual([15.5,11.5,7.5]);
      expect(n.max(a, {axis:[2,0],keepdims:true}).tolist()).toEqual([[[15],[19],[23]]]);
      expect(n.min(a, {axis:[1,2]}).tolist()).toEqual([0,12]);
      expect(n.prod(a, {axis:[0,1,2]}).tolist()).toBe(0);
      expect(n.mean(a, {axis:[2,1,0],keepdims:true}).tolist()).toEqual([[[11.5]]]);
      expect(n.mean(a, {axis:[1]}).tolist()).toEqual(n.mean(a,{axis:1}).tolist());
      expect(n.std(a, opts).dtype).toBe(a.dtype);
      expect(n.variance(a, opts).tolist()).toEqual([37.25,37.25,37.25]);
      expect(n.std(a, {axis:[0,2],ddof:1}).item([0])).toBeCloseTo(Math.sqrt(298/7),5);
      const repeated = n.broadcastTo(n.array(Type.of(3,4)), [2,3,2]);
      expect(n.norm(repeated, opts).item([1])).toBeCloseTo(Math.sqrt(50),5);
      expect(n.rms(repeated, opts).item([1])).toBeCloseTo(Math.sqrt(12.5),5);
      expect(n.mean(a)).toBe(11.5);
    });

    it(`weights finite readings, not means of means in ${Type.name}`, () => {
      const x = n.array(Type.of(2,NaN,NaN,NaN,4,NaN,6,NaN), [2,2,2]);
      const opts = {axis:[0,1]};
      expect(n.nanmean(x,opts).tolist()).toEqual([4,NaN]);
      expect(n.nansum(x,opts).tolist()).toEqual([12,0]);
      expect(n.nanmin(x,opts).tolist()).toEqual([2,NaN]);
      expect(n.nanmax(x,opts).tolist()).toEqual([6,NaN]);
      expect(n.nanvar(x,{...opts,ddof:1}).tolist()).toEqual([4,NaN]);
      expect(n.nanstd(x,{...opts,ddof:1,keepdims:true}).tolist()).toEqual([[[2,NaN]]]);
    });

    it(`pairs coordinates and gathers complete rows in ${Type.name}`, () => {
      const x = n.array(Type.of(0,1,2,3,4,5),[2,3]);
      const y = x.getItem([[1,0,-1],[-1,1,2]]);
      expect(y.tolist()).toEqual([5,1,5]);
      expect(y.dtype).toBe(x.dtype);
      expect(y.sharesMemory(x)).toBe(false);
      expect(x.getItem([1,-2,1]).tolist()).toEqual([[3,4,5],[0,1,2],[3,4,5]]);
      expect(x.getItem([[1],[2,1,0]]).tolist()).toEqual([5,4,3]);
      expect(x.getItem([[1,0],[2]]).tolist()).toEqual([5,2]);
      expect(x.T.getItem([[2,0],[1]]).tolist()).toEqual([5,3]);
      expect(x.getItem('::-1,::-1').getItem([[1],[0,2]]).tolist()).toEqual([2,0]);
      expect(x.getItem([[1],[]]).shape).toEqual([0]);
      expect(x.getItem([]).shape).toEqual([0,3]);
      expect(x.getItem('1:,:').getItem([[0],[2]]).tolist()).toEqual([5]);
    });
  }

  it('calibrates stereo PCM batches and retrieves the original clipped readings', () => {
    // Two frames of two stereo samples each. Retain exact integers until export.
    const pcm = new Int16Array([3, 0, -3, 16, 3, 0, -3, 0]);
    const frames = n.array(pcm, [2, 2, 2]);
    pcm.fill(0);
    expect(n.rms(frames, { axis: [0, 1] }).tolist()).toEqual([3, 8]);
    const samples = frames.reshape([4, 2]);
    expect(samples.getItem([[1, 3], [1, 0]]).astype('float32').tolist()).toEqual([16, -3]);
  });

  it('validates all axes and index vectors before use and recovers', () => {
    const x = n.array([[1,2],[3,4]]);
    for (const axis of [[],[1,-1],[2],[-3],[0,0],[0.1],[NaN],new Array(2)]) {
      for (const op of [n.mean,n.std]) expect(() => op(x,{axis})).toThrow(expect.objectContaining({code:'NDARX_E_AXIS'}));
    }
    for (const index of [[[0,1],[0,1,1]], [[-3],[0]], [[0],[2]], [[1],[0.4]], [0,,1], [[0],1]]) {
      expect(() => (x.getItem as Function)(index)).toThrow(expect.objectContaining({code:'NDARX_E_INDEX'}));
    }
    expect(() => (n.argmax as Function)(x,{axis:[0,1]})).toThrow(expect.objectContaining({code:'NDARX_E_AXIS'}));
    expect(() => (n.mean as Function)(x,{axis:[0,1],keepdims:1})).toThrow(expect.objectContaining({code:'NDARX_E_TYPE'}));
    expect(() => n.min(n.zeros([2,0,3]),{axis:[1,2]})).toThrow(expect.objectContaining({code:'NDARX_E_VALUE'}));
    expect(n.sum(n.zeros([2,0,3]),{axis:[1,2]}).tolist()).toEqual([0,0]);
    expect(n.mean(x,{axis:[0,1]}).tolist()).toBe(2.5);
    const large = n.array([1e300,-1e300], [1,2]);
    expect(n.std(large,{axis:[0,1]}).tolist()).toBe(1e300);
  });

  it('widens bounded sensor spans exactly and only narrows explicitly', () => {
    for (const data of [Int8Array.of(-128,127), Uint8ClampedArray.of(0,255),
      Int16Array.of(-32768,32767), Uint16Array.of(0,65535), Uint32Array.of(0,4294967295)]) {
      const before = Array.from(data);
      const x = n.array(data);
      data.fill(1);
      expect(x.dtype).toBe('float64');
      expect(x.tolist()).toEqual(before);
      expect(x.astype('float32').tolist()).toEqual(before.map(Math.fround));
    }
    const pcm = Int16Array.of(9,-1,1,9).subarray(1,3);
    Object.defineProperty(pcm,'length',{value:999});
    expect(n.array(pcm).tolist()).toEqual([-1,1]);
    expect(() => n.array(pcm,[3])).toThrow(n.NdarxError);
    const buf = new ArrayBuffer(4);
    const pixels = new Uint16Array(buf);
    structuredClone(buf,{transfer:[buf]});
    expect(() => n.array(pixels)).toThrow(n.NdarxError);
    expect(n.array([0.1,NaN,Infinity]).astype('float32').tolist()).toEqual([Math.fround(.1),NaN,Infinity]);
  });
});
