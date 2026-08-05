import { describe, it, expect, beforeEach } from 'vitest';
import { existsSync, unlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  array,
  arange,
  zeros,
  ones,
  // Phase H: Dtype utilities
  finfo,
  iinfo,
  can_cast,
  promote_types,
  result_type,
  intp,
  uintp,
  // Phase H: Reduction axis/keepdims
  anyWithAxis,
  allWithAxis,
  countNonzeroWithAxis,
  ptpWithAxis,
  nanargminWithAxis,
  nanargmaxWithAxis,
  averageWithAxis,
  // Phase H: Counting helpers
  bincount,
  digitize,
  histogram2d,
  histogramdd,
  // Phase I: Sorting
  sortComplex,
  // Phase I: Random
  Generator,
  default_rng,
  // Phase I: FFT long tail
  fftn,
  ifftn,
  fftfreq,
  rfftfreq,
  // Phase I: I/O long tail
  savez,
  loadz,
  savetxt,
  loadtxt,
  genfromtxt,
  memmap,
  // Phase J: Domain modules
  char,
  datetime_as_string,
  busday_offset,
  busday_count,
  is_busday,
  polynomial,
  bartlett,
  hanning,
  hamming,
  blackman,
  kaiser,
  emath,
  i0,
  setbufsize,
  getbufsize,
  show_runtime,
  seterr,
  geterr,
  errstate,
  packbits,
  unpackbits,
  testing,
  exceptions,
  array_api,
  // Phase J: Remaining partials
  unwrap,
  angle,
  real_if_close,
  meshgrid,
  fromfunction,
  fromiter,
  fromstring,
  apply_over_axes,
  frompyfunc,
  piecewise,
  info,
  source,
  lookfor,
  // Existing
  linalg,
  fft,
  ifft,
  save,
  load,
} from '../../js/experimental.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NdArrayLike = any;

function f64(a: NdArrayLike): number[] {
  return Array.from(a.toF64Array());
}

// ---------------------------------------------------------------------------
// Phase H: Dtype utilities
// ---------------------------------------------------------------------------

describe('Phase H: finfo', () => {
  it('returns metadata for float64', () => {
    const fi = finfo('float64');
    expect(fi.dtype).toBe('float64');
    expect(fi.bits).toBe(64);
    expect(fi.eps).toBeCloseTo(2.220446049250313e-16, 25);
    expect(fi.nmant).toBe(52);
    expect(fi.nexp).toBe(11);
  });

  it('returns metadata for float32', () => {
    const fi = finfo('float32');
    expect(fi.dtype).toBe('float32');
    expect(fi.bits).toBe(32);
    expect(fi.nmant).toBe(23);
  });

  it('returns metadata for float16', () => {
    const fi = finfo('float16');
    expect(fi.dtype).toBe('float16');
    expect(fi.bits).toBe(16);
  });

  it('throws for non-float dtype', () => {
    expect(() => finfo('int32')).toThrow();
  });
});

describe('Phase H: iinfo', () => {
  it('returns metadata for int32', () => {
    const ii = iinfo('int32');
    expect(ii.dtype).toBe('int32');
    expect(ii.bits).toBe(32);
    expect(ii.min).toBe(-2147483648);
    expect(ii.max).toBe(2147483647);
  });

  it('returns metadata for uint8', () => {
    const ii = iinfo('uint8');
    expect(ii.min).toBe(0);
    expect(ii.max).toBe(255);
  });

  it('returns metadata for bool', () => {
    const ii = iinfo('bool');
    expect(ii.min).toBe(0);
    expect(ii.max).toBe(1);
  });

  it('throws for float dtype', () => {
    expect(() => iinfo('float64')).toThrow();
  });
});

describe('Phase H: can_cast', () => {
  it('safe cast int32 → float64 succeeds', () => {
    expect(can_cast('int32', 'float64')).toBe(true);
  });

  it('safe cast float64 → int32 fails', () => {
    expect(can_cast('float64', 'int32')).toBe(false);
  });

  it('unsafe always succeeds', () => {
    expect(can_cast('float64', 'int8', 'unsafe')).toBe(true);
  });

  it('no casting only allows same type', () => {
    expect(can_cast('int32', 'int32', 'no')).toBe(true);
    expect(can_cast('int32', 'int64', 'no')).toBe(false);
  });

  it('same_kind allows within kind', () => {
    expect(can_cast('int32', 'int64', 'same_kind')).toBe(true);
    expect(can_cast('float32', 'float64', 'same_kind')).toBe(true);
  });
});

describe('Phase H: promote_types', () => {
  it('promotes int32 + float64 → float64', () => {
    expect(promote_types('int32', 'float64')).toBe('float64');
  });

  it('promotes int32 + float32 → float64 (NumPy NEP50)', () => {
    expect(promote_types('int32', 'float32')).toBe('float64');
  });

  it('promotes int32 + int64 → int64', () => {
    expect(promote_types('int32', 'int64')).toBe('int64');
  });

  it('promotes bool + int32 → int32', () => {
    expect(promote_types('bool', 'int32')).toBe('int32');
  });

  it('promotes uint8 + int8 → int16', () => {
    expect(promote_types('uint8', 'int8')).toBe('int16');
  });

  it('same type returns same', () => {
    expect(promote_types('float32', 'float32')).toBe('float32');
  });
});

describe('Phase H: result_type', () => {
  it('deduces from multiple dtypes', () => {
    expect(result_type('int32', 'float32')).toBe('float64');
  });

  it('deduces from arrays', () => {
    const a = array([1, 2], 'int32');
    const b = array([1.0, 2.0], 'float64');
    expect(result_type(a, b)).toBe('float64');
  });

  it('throws with no args', () => {
    expect(() => result_type()).toThrow();
  });
});

describe('Phase H: intp/uintp aliases', () => {
  it('intp is int32', () => { expect(intp).toBe('int32'); });
  it('uintp is uint32', () => { expect(uintp).toBe('uint32'); });
});

// ---------------------------------------------------------------------------
// Phase H: Reduction axis/keepdims
// ---------------------------------------------------------------------------

describe('Phase H: anyWithAxis', () => {
  it('reduces without axis', () => {
    expect(anyWithAxis(array([0, 0, 1]))).toBe(true);
    expect(anyWithAxis(array([0, 0, 0]))).toBe(false);
  });

  it('reduces along axis', () => {
    const a = array([[0, 1], [0, 0]]);
    const r = anyWithAxis(a, { axis: 1 });
    expect(f64(r)).toEqual([1, 0]);
  });

  it('keepdims preserves rank', () => {
    const a = array([[0, 1], [0, 0]]);
    const r = anyWithAxis(a, { axis: 1, keepdims: true }) as NdArrayLike;
    expect(Array.from(r.shape)).toEqual([2, 1]);
  });
});

describe('Phase H: allWithAxis', () => {
  it('reduces without axis', () => {
    expect(allWithAxis(array([1, 1, 1]))).toBe(true);
    expect(allWithAxis(array([1, 0, 1]))).toBe(false);
  });

  it('reduces along axis', () => {
    const a = array([[1, 1], [1, 0]]);
    const r = allWithAxis(a, { axis: 1 });
    expect(f64(r)).toEqual([1, 0]);
  });
});

describe('Phase H: countNonzeroWithAxis', () => {
  it('counts globally', () => {
    expect(countNonzeroWithAxis(array([0, 1, 2, 0]))).toBe(2);
  });

  it('counts along axis', () => {
    const a = array([[0, 1, 2], [3, 0, 0]]);
    const r = countNonzeroWithAxis(a, { axis: 1 });
    expect(f64(r)).toEqual([2, 1]);
  });
});

describe('Phase H: ptpWithAxis', () => {
  it('global ptp', () => {
    expect(ptpWithAxis(array([3, 1, 7, 2]))).toBe(6);
  });

  it('ptp along axis', () => {
    const a = array([[1, 5], [3, 2]]);
    const r = ptpWithAxis(a, { axis: 1 });
    expect(f64(r)).toEqual([4, 1]);
  });
});

describe('Phase H: nanargminWithAxis / nanargmaxWithAxis', () => {
  it('nanargmin along axis', () => {
    const a = array([[NaN, 2, 1], [3, NaN, 5]]);
    const r = nanargminWithAxis(a, { axis: 1 });
    expect(f64(r)).toEqual([2, 0]);
  });

  it('nanargmax along axis', () => {
    const a = array([[NaN, 2, 1], [3, NaN, 5]]);
    const r = nanargmaxWithAxis(a, { axis: 1 });
    expect(f64(r)).toEqual([1, 2]);
  });
});

describe('Phase H: averageWithAxis', () => {
  it('weighted average without axis', () => {
    const a = array([1, 2, 3, 4]);
    const w = array([1, 1, 1, 1]);
    expect(averageWithAxis(a, w)).toBe(2.5);
  });

  it('average along axis', () => {
    const a = array([[1, 2], [3, 4]]);
    const r = averageWithAxis(a, undefined, 0);
    expect(f64(r)).toEqual([2, 3]);
  });
});

// ---------------------------------------------------------------------------
// Phase H: Counting helpers
// ---------------------------------------------------------------------------

describe('Phase H: bincount', () => {
  it('basic bincount', () => {
    const x = array([0, 1, 1, 2, 2, 2], 'int32');
    expect(f64(bincount(x))).toEqual([1, 2, 3]);
  });

  it('bincount with weights', () => {
    const x = array([0, 1, 1, 2], 'int32');
    const w = array([0.5, 1.0, 1.5, 2.0]);
    const r = bincount(x, w);
    expect(f64(r)[0]).toBeCloseTo(0.5);
    expect(f64(r)[1]).toBeCloseTo(2.5);
    expect(f64(r)[2]).toBeCloseTo(2.0);
  });

  it('bincount with minlength', () => {
    const x = array([0, 1], 'int32');
    expect(f64(bincount(x, undefined, 5)).length).toBe(5);
  });

  it('throws on negative values', () => {
    expect(() => bincount(array([-1, 0], 'int32'))).toThrow();
  });
});

describe('Phase H: digitize', () => {
  it('places values in bins (increasing)', () => {
    const x = array([0.2, 6.4, 3.0, 1.6]);
    const bins = array([0, 1, 2.5, 4, 10]);
    const r = digitize(x, bins);
    expect(f64(r)).toEqual([1, 4, 3, 2]);
  });

  it('right=true changes boundary', () => {
    const x = array([1.0, 2.5]);
    const bins = array([1, 2.5, 5]);
    const r = digitize(x, bins, true);
    expect(f64(r)[0]).toBe(0);
    expect(f64(r)[1]).toBe(1);
  });
});

describe('Phase H: histogram2d', () => {
  it('basic 2d histogram', () => {
    const x = array([0.5, 1.5, 2.5, 3.5]);
    const y = array([0.5, 1.5, 2.5, 3.5]);
    const { hist, xedges, yedges } = histogram2d(x, y, 4, [[0, 4], [0, 4]]);
    expect(Array.from(hist.shape)).toEqual([4, 4]);
    expect(f64(xedges).length).toBe(5);
    expect(f64(yedges).length).toBe(5);
    // Diagonal should have the counts
    const hdata = f64(hist);
    expect(hdata[0 * 4 + 0]).toBe(1); // (0.5, 0.5)
    expect(hdata[1 * 4 + 1]).toBe(1); // (1.5, 1.5)
  });

  it('filters non-finite x/y values as paired samples', () => {
    const x = array([0.5, Number.NaN, 2.5, 3.5]);
    const y = array([0.5, 1.5, Number.POSITIVE_INFINITY, 3.5]);
    const { hist } = histogram2d(x, y, 4, [[0, 4], [0, 4]]);
    const hdata = f64(hist);
    expect(hdata[0 * 4 + 0]).toBe(1); // (0.5, 0.5)
    expect(hdata[3 * 4 + 3]).toBe(1); // (3.5, 3.5)
    expect(hdata.reduce((s, v) => s + v, 0)).toBe(2);
  });
});

describe('Phase H: histogramdd', () => {
  it('basic nd histogram', () => {
    const sample = array([[0.5, 0.5], [1.5, 1.5], [2.5, 2.5]]);
    const { hist, edges } = histogramdd(sample, [3, 3], [[0, 3], [0, 3]]);
    expect(Array.from(hist.shape)).toEqual([3, 3]);
    expect(edges.length).toBe(2);
    const hdata = f64(hist);
    expect(hdata[0 * 3 + 0]).toBe(1);
    expect(hdata[1 * 3 + 1]).toBe(1);
    expect(hdata[2 * 3 + 2]).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Phase I: Sorting
// ---------------------------------------------------------------------------

describe('Phase I: sortComplex', () => {
  it('sorts real values', () => {
    const a = array([3, 1, 2]);
    expect(f64(sortComplex(a))).toEqual([1, 2, 3]);
  });
});

// ---------------------------------------------------------------------------
// Phase I: Linalg — diagonal
// ---------------------------------------------------------------------------

describe('Phase I: linalg.diagonal', () => {
  it('extracts main diagonal', () => {
    const a = array([[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
    expect(f64((linalg as any).diagonal(a))).toEqual([1, 5, 9]);
  });

  it('extracts with positive offset', () => {
    const a = array([[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
    expect(f64((linalg as any).diagonal(a, 1))).toEqual([2, 6]);
  });

  it('extracts with negative offset', () => {
    const a = array([[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
    expect(f64((linalg as any).diagonal(a, -1))).toEqual([4, 8]);
  });
});

// ---------------------------------------------------------------------------
// Phase I: Random — Generator / default_rng
// ---------------------------------------------------------------------------

describe('Phase I: Generator / default_rng', () => {
  it('default_rng creates a Generator', () => {
    const rng = default_rng(42);
    expect(rng).toBeInstanceOf(Generator);
  });

  it('random() produces values in [0, 1)', () => {
    const rng = default_rng(123);
    const r = rng.random(100);
    const data = f64(r);
    expect(data.length).toBe(100);
    expect(data.every((v) => v >= 0 && v < 1)).toBe(true);
  });

  it('standard_normal() produces values', () => {
    const rng = default_rng(42);
    const r = rng.standard_normal(1000);
    const data = f64(r);
    const mean = data.reduce((s, v) => s + v, 0) / data.length;
    expect(Math.abs(mean)).toBeLessThan(0.5);
  });

  it('integers() produces integers in range', () => {
    const rng = default_rng(42);
    const r = rng.integers(0, 10, 50);
    const data = f64(r);
    expect(data.every((v) => v >= 0 && v < 10 && Number.isInteger(v))).toBe(true);
  });

  it('normal() with loc and scale', () => {
    const rng = default_rng(42);
    const r = rng.normal(5, 0.1, 500);
    const data = f64(r);
    const mean = data.reduce((s, v) => s + v, 0) / data.length;
    expect(Math.abs(mean - 5)).toBeLessThan(0.5);
  });

  it('uniform() with range', () => {
    const rng = default_rng(42);
    const r = rng.uniform(2, 5, 100);
    const data = f64(r);
    expect(data.every((v) => v >= 2 && v <= 5)).toBe(true);
  });

  it('seed determinism', () => {
    const r1 = default_rng(42).random(5);
    const r2 = default_rng(42).random(5);
    expect(f64(r1)).toEqual(f64(r2));
  });

  it('validates shape and scale arguments', () => {
    const rng = default_rng(42);
    expect(() => rng.random(-1)).toThrow('invalid shape dimension');
    expect(() => rng.integers(0.5, 10, 3)).toThrow('low must be a safe integer');
    expect(() => rng.normal(0, -1, 3)).toThrow('scale must be non-negative');
  });
});

// ---------------------------------------------------------------------------
// Phase I: FFT long tail
// ---------------------------------------------------------------------------

describe('Phase I: fftn / ifftn', () => {
  it('fftn ↔ ifftn roundtrip', () => {
    const a = array([[1, 2], [3, 4]]);
    const f = fftn(a);
    const r = ifftn(f);
    const data = f64(r.real);
    expect(data[0]).toBeCloseTo(1, 10);
    expect(data[1]).toBeCloseTo(2, 10);
    expect(data[2]).toBeCloseTo(3, 10);
    expect(data[3]).toBeCloseTo(4, 10);
  });
});

describe('Phase I: fftfreq', () => {
  it('produces correct frequencies for n=8', () => {
    const freq = fftfreq(8);
    const data = f64(freq);
    expect(data.length).toBe(8);
    expect(data[0]).toBeCloseTo(0);
    expect(data[1]).toBeCloseTo(0.125);
    expect(data[4]).toBeCloseTo(0.5);
    expect(data[5]).toBeCloseTo(-0.375);
  });

  it('rejects invalid sample spacing', () => {
    expect(() => fftfreq(8, 0)).toThrow(/finite non-zero/);
    expect(() => fftfreq(8, Number.POSITIVE_INFINITY)).toThrow(/finite non-zero/);
  });
});

describe('Phase I: rfftfreq', () => {
  it('produces correct frequencies for n=8', () => {
    const freq = rfftfreq(8);
    const data = f64(freq);
    expect(data.length).toBe(5);
    expect(data[0]).toBeCloseTo(0);
    expect(data[4]).toBeCloseTo(0.5);
  });

  it('rejects invalid sample spacing', () => {
    expect(() => rfftfreq(8, 0)).toThrow(/finite non-zero/);
    expect(() => rfftfreq(8, Number.NaN)).toThrow(/finite non-zero/);
  });
});

// ---------------------------------------------------------------------------
// Phase I: I/O long tail
// ---------------------------------------------------------------------------

describe('Phase I: savez / loadz', () => {
  const tmpPath = join(tmpdir(), `ndarx_test_savez_${Date.now()}.json`);

  it('roundtrips multiple arrays', () => {
    const a = array([1, 2, 3]);
    const b = array([[4, 5], [6, 7]]);
    savez(tmpPath, { a, b });
    const loaded = loadz(tmpPath);
    expect(f64(loaded.a)).toEqual([1, 2, 3]);
    expect(f64(loaded.b)).toEqual([4, 5, 6, 7]);
    expect(Array.from(loaded.b.shape)).toEqual([2, 2]);
    if (existsSync(tmpPath)) unlinkSync(tmpPath);
  });

  it('validates malformed entry shape/data size', () => {
    const badPath = join(tmpdir(), `ndarx_test_savez_bad_${Date.now()}.json`);
    writeFileSync(badPath, JSON.stringify({
      format: 'ndarx.savez.v1',
      arrays: {
        a: { format: 'ndarx.save.v1', shape: [2, -1], dtype: 'float64', data: [1, 2] },
      },
    }));
    expect(() => loadz(badPath)).toThrow(/shape must be an array of non-negative integers/);

    writeFileSync(badPath, JSON.stringify({
      format: 'ndarx.savez.v1',
      arrays: {
        a: { format: 'ndarx.save.v1', shape: [2, 2], dtype: 'float64', data: [1, 2, 3] },
      },
    }));
    expect(() => loadz(badPath)).toThrow(/does not match shape/);
    if (existsSync(badPath)) unlinkSync(badPath);
  });

  it('rejects null and array archive envelopes before iterating entries', () => {
    const badPath = join(tmpdir(), `ndarx_test_savez_envelope_${Date.now()}.json`);
    writeFileSync(badPath, 'null');
    expect(() => loadz(badPath)).toThrow(/expected ndarx.savez.v1 file/);

    writeFileSync(badPath, JSON.stringify({ format: 'ndarx.savez.v1', arrays: [] }));
    expect(() => loadz(badPath)).toThrow(/expected ndarx.savez.v1 file/);
    if (existsSync(badPath)) unlinkSync(badPath);
  });

  it('validates entry format and staging bounds before materializing an archive', () => {
    const badPath = join(tmpdir(), `ndarx_test_savez_entry_${Date.now()}.json`);
    writeFileSync(badPath, JSON.stringify({
      format: 'ndarx.savez.v1',
      arrays: {
        wrongVersion: { format: 'ndarx.save.v2', shape: [1], dtype: 'float64', data: [1] },
      },
    }));
    expect(() => loadz(badPath)).toThrow(/expected ndarx.save.v1 entry/);

    writeFileSync(badPath, JSON.stringify({
      format: 'ndarx.savez.v1',
      arrays: {
        oversized: { format: 'ndarx.save.v1', shape: [134_217_729], dtype: 'float64', data: [] },
      },
    }));
    expect(() => loadz(badPath)).toThrow(/temporary per-array limit/);
    if (existsSync(badPath)) unlinkSync(badPath);
  });
});

describe('Phase I: savetxt / loadtxt', () => {
  const tmpPath = join(tmpdir(), `ndarx_test_txt_${Date.now()}.txt`);

  it('roundtrips 2-D array', () => {
    const a = array([[1, 2, 3], [4, 5, 6]]);
    savetxt(tmpPath, a);
    const loaded = loadtxt(tmpPath);
    expect(f64(loaded)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(Array.from(loaded.shape)).toEqual([2, 3]);
    if (existsSync(tmpPath)) unlinkSync(tmpPath);
  });

  it('handles delimiter and skiprows', () => {
    const csvPath = join(tmpdir(), `ndarx_test_csv_${Date.now()}.csv`);
    writeFileSync(csvPath, '# header\n1,2,3\n4,5,6\n');
    const loaded = loadtxt(csvPath, { delimiter: ',', skiprows: 0, comments: '#' });
    expect(f64(loaded)).toEqual([1, 2, 3, 4, 5, 6]);
    if (existsSync(csvPath)) unlinkSync(csvPath);
  });

  it('throws on missing field for string delimiter', () => {
    const csvPath = join(tmpdir(), `ndarx_test_csv_missing_${Date.now()}.csv`);
    writeFileSync(csvPath, '1,2,3\n4,,6\n');
    expect(() => loadtxt(csvPath, { delimiter: ',' })).toThrow(/non-numeric data/);
    if (existsSync(csvPath)) unlinkSync(csvPath);
  });
});

describe('Phase I: genfromtxt', () => {
  it('fills missing values with NaN', () => {
    const tmpPath = join(tmpdir(), `ndarx_test_genfrom_${Date.now()}.txt`);
    writeFileSync(tmpPath, '1 2 3\n4 nan 6\n');
    const loaded = genfromtxt(tmpPath);
    const data = f64(loaded);
    expect(data[0]).toBe(1);
    expect(data[3]).toBe(4);
    expect(Number.isNaN(data[4])).toBe(true);
    expect(data[5]).toBe(6);
    if (existsSync(tmpPath)) unlinkSync(tmpPath);
  });

  it('preserves empty fields for string delimiter and fills them', () => {
    const tmpPath = join(tmpdir(), `ndarx_test_genfrom_csv_${Date.now()}.txt`);
    writeFileSync(tmpPath, '1,,3\n4,5,\n');
    const loaded = genfromtxt(tmpPath, { delimiter: ',' });
    const data = f64(loaded);
    expect(Array.from(loaded.shape)).toEqual([2, 3]);
    expect(data[0]).toBe(1);
    expect(Number.isNaN(data[1])).toBe(true);
    expect(data[2]).toBe(3);
    expect(data[3]).toBe(4);
    expect(data[4]).toBe(5);
    expect(Number.isNaN(data[5])).toBe(true);
    if (existsSync(tmpPath)) unlinkSync(tmpPath);
  });
});

describe('Phase I: memmap', () => {
  it('throws with informative message', () => {
    expect(() => memmap('/tmp/test.npy')).toThrow(/not supported/);
  });
});

// ---------------------------------------------------------------------------
// Phase J: char
// ---------------------------------------------------------------------------

describe('Phase J: char', () => {
  it('add concatenates strings', () => {
    expect(char.add(['a', 'b'], ['c', 'd'])).toEqual(['ac', 'bd']);
  });
  it('multiply repeats strings', () => {
    expect(char.multiply(['ab', 'c'], 3)).toEqual(['ababab', 'ccc']);
  });
  it('upper/lower', () => {
    expect(char.upper(['hello'])).toEqual(['HELLO']);
    expect(char.lower(['HELLO'])).toEqual(['hello']);
  });
  it('capitalize', () => {
    expect(char.capitalize(['hello world'])).toEqual(['Hello world']);
  });
  it('strip', () => {
    expect(char.strip(['  hello  '])).toEqual(['hello']);
  });
  it('count', () => {
    expect(char.count(['banana', 'apple'], 'a')).toEqual([3, 1]);
  });
  it('startswith / endswith', () => {
    expect(char.startswith(['abc', 'def'], 'ab')).toEqual([true, false]);
    expect(char.endswith(['abc', 'def'], 'ef')).toEqual([false, true]);
  });
  it('find', () => {
    expect(char.find(['hello', 'world'], 'lo')).toEqual([3, -1]);
  });
  it('replace', () => {
    expect(char.replace(['hello world'], 'world', 'there')).toEqual(['hello there']);
  });
  it('isalpha / isdigit', () => {
    expect(char.isalpha(['abc', '123'])).toEqual([true, false]);
    expect(char.isdigit(['abc', '123'])).toEqual([false, true]);
  });
  it('equal', () => {
    expect(char.equal(['a', 'b'], ['a', 'c'])).toEqual([true, false]);
  });
});

// ---------------------------------------------------------------------------
// Phase J: Datetime
// ---------------------------------------------------------------------------

describe('Phase J: datetime', () => {
  it('datetime_as_string converts Date', () => {
    const d = new Date('2024-01-15T00:00:00Z');
    expect(datetime_as_string(d)).toBe(d.toISOString());
  });
  it('datetime_as_string passes string through', () => {
    expect(datetime_as_string('2024-01-15')).toBe('2024-01-15');
  });
  it('busday_offset advances business days', () => {
    // 2024-01-15 is Monday, +1 → Tuesday
    const result = busday_offset('2024-01-15', 1);
    expect(result).toBe('2024-01-16');
  });
  it('busday_offset skips weekends', () => {
    // 2024-01-19 is Friday, +1 → Monday
    const result = busday_offset('2024-01-19', 1);
    expect(result).toBe('2024-01-22');
  });
  it('is_busday checks weekday', () => {
    expect(is_busday('2024-01-15')).toBe(true);  // Monday
    expect(is_busday('2024-01-20')).toBe(false); // Saturday
  });
  it('busday_count counts business days', () => {
    const count = busday_count('2024-01-15', '2024-01-19');
    expect(count).toBe(4); // Mon-Thu
  });

  it('busday_count excludes end date and handles weekend starts', () => {
    expect(busday_count('2024-01-20', '2024-01-22')).toBe(0); // Sat->Mon includes Sat/Sun only
    expect(busday_count('2024-01-22', '2024-01-20')).toBe(-1); // NumPy parity for reverse direction
  });

  it('busday APIs validate date format and invalid dates', () => {
    expect(() => busday_offset('2024/01/15', 1)).toThrow(/YYYY-MM-DD/);
    expect(() => busday_count('2024-02-30', '2024-03-01')).toThrow(/invalid calendar date/);
    expect(() => is_busday('not-a-date')).toThrow(/YYYY-MM-DD/);
  });
});

// ---------------------------------------------------------------------------
// Phase J: Polynomial
// ---------------------------------------------------------------------------

describe('Phase J: polynomial', () => {
  it('polyval evaluates polynomial', () => {
    // p(x) = 2x^2 + 3x + 1 → coeffs [2, 3, 1]
    const x = array([0, 1, 2]);
    const r = polynomial.polyval([2, 3, 1], x);
    expect(f64(r)).toEqual([1, 6, 15]);
  });

  it('polyfit fits a line', () => {
    const x = array([0, 1, 2, 3]);
    const y = array([1, 3, 5, 7]); // y = 2x + 1
    const coeffs = polynomial.polyfit(x, y, 1);
    expect(coeffs[0]).toBeCloseTo(2, 5);
    expect(coeffs[1]).toBeCloseTo(1, 5);
  });

  it('polyder differentiates', () => {
    // d/dx (3x^2 + 2x + 1) = 6x + 2 → [6, 2]
    expect(polynomial.polyder([3, 2, 1])).toEqual([6, 2]);
  });

  it('polyint integrates', () => {
    // ∫(6x + 2)dx = 3x^2 + 2x + 0 → [3, 2, 0]
    const result = polynomial.polyint([6, 2]);
    expect(result[0]).toBeCloseTo(3);
    expect(result[1]).toBeCloseTo(2);
    expect(result[2]).toBe(0);
  });

  it('roots finds roots of quadratic', () => {
    // x^2 - 3x + 2 = 0 → roots at x=2, x=1
    const r = polynomial.roots([1, -3, 2]);
    expect(r.length).toBe(2);
    expect(r[0]).toBeCloseTo(2, 5);
    expect(r[1]).toBeCloseTo(1, 5);
  });

  it('roots ignores leading zero coefficients', () => {
    const r = polynomial.roots([0, 1, -3, 2]);
    expect(r.length).toBe(2);
    expect(r[0]).toBeCloseTo(2, 5);
    expect(r[1]).toBeCloseTo(1, 5);
  });

  it('polyfit validates degree', () => {
    const x = array([0, 1, 2]);
    const y = array([1, 3, 5]);
    expect(() => polynomial.polyfit(x, y, -1)).toThrow(/non-negative integer/);
    expect(() => polynomial.polyfit(x, y, 1.5)).toThrow(/non-negative integer/);
  });
});

// ---------------------------------------------------------------------------
// Phase J: Window functions
// ---------------------------------------------------------------------------

describe('Phase J: window functions', () => {
  it('bartlett(5) produces triangular window', () => {
    const w = bartlett(5);
    const data = f64(w);
    expect(data.length).toBe(5);
    expect(data[0]).toBeCloseTo(0);
    expect(data[2]).toBeCloseTo(1);
    expect(data[4]).toBeCloseTo(0);
  });

  it('hanning(5)', () => {
    const w = hanning(5);
    const data = f64(w);
    expect(data.length).toBe(5);
    expect(data[0]).toBeCloseTo(0);
    expect(data[2]).toBeCloseTo(1);
  });

  it('hamming(5)', () => {
    const w = hamming(5);
    expect(f64(w).length).toBe(5);
    expect(f64(w)[2]).toBeCloseTo(1);
  });

  it('blackman(5)', () => {
    const w = blackman(5);
    const data = f64(w);
    expect(data.length).toBe(5);
    expect(data[0]).toBeCloseTo(0, 5);
  });

  it('kaiser(5, 14)', () => {
    const w = kaiser(5, 14);
    expect(f64(w).length).toBe(5);
    expect(f64(w)[2]).toBeCloseTo(1); // Center of window
  });

  it('empty window for M <= 0', () => {
    expect(f64(bartlett(0)).length).toBe(0);
    expect(f64(hanning(0)).length).toBe(0);
  });

  it('single-element window', () => {
    expect(f64(bartlett(1))).toEqual([1]);
    expect(f64(hanning(1))).toEqual([1]);
  });

  it('validates window sizes and beta', () => {
    expect(() => bartlett(2.5 as unknown as number)).toThrow(/finite integer/);
    expect(() => kaiser(4, Number.NaN)).toThrow(/beta must be finite/);
  });
});

// ---------------------------------------------------------------------------
// Phase J: emath
// ---------------------------------------------------------------------------

describe('Phase J: emath', () => {
  it('sqrt of positive number', () => {
    expect(emath.sqrt(4)).toBe(2);
  });
  it('sqrt of negative number returns complex', () => {
    const r = emath.sqrt(-4);
    expect(typeof r).toBe('object');
    expect((r as any).re).toBe(0);
    expect((r as any).im).toBeCloseTo(2);
  });
  it('log of positive number', () => {
    expect(emath.log(Math.E)).toBeCloseTo(1);
  });
  it('log of negative number returns complex', () => {
    const r = emath.log(-1);
    expect(typeof r).toBe('object');
    expect((r as any).im).toBeCloseTo(Math.PI);
  });

  it('power of negative base with fractional exponent returns complex', () => {
    const r = emath.power(-4, 0.5);
    expect(typeof r).toBe('object');
    expect(Math.abs((r as any).re)).toBeLessThan(1e-8);
    expect(Math.abs((r as any).im)).toBeCloseTo(2, 6);
  });

  it('arccos/arcsin outside [-1, 1] return complex', () => {
    const c1 = emath.arccos(2);
    const c2 = emath.arcsin(-2);
    expect(typeof c1).toBe('object');
    expect(typeof c2).toBe('object');
    expect(Number.isFinite((c1 as any).im)).toBe(true);
    expect(Number.isFinite((c2 as any).im)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Phase 5: Misc runtime/introspection
// ---------------------------------------------------------------------------

describe('Phase 5: i0 / setbufsize / getbufsize / show_runtime', () => {
  let baselineBufsize = 0;

  beforeEach(() => {
    baselineBufsize = getbufsize();
    setbufsize(baselineBufsize);
  });

  it('i0 matches known values and is even', () => {
    const values = i0(array([0, 1, -1, 2]));
    const data = f64(values);
    expect(data[0]).toBeCloseTo(1, 12);
    expect(data[1]).toBeCloseTo(1.2660658777520082, 12);
    expect(data[2]).toBeCloseTo(data[1], 12);
    expect(data[3]).toBeCloseTo(2.2795853023360673, 12);
  });

  it('i0 propagates NaN and Infinity inputs', () => {
    const values = i0(array([Number.NaN, Number.POSITIVE_INFINITY]));
    const data = f64(values);
    expect(Number.isNaN(data[0])).toBe(true);
    expect(data[1]).toBe(Number.POSITIVE_INFINITY);
  });

  it('setbufsize/getbufsize roundtrip and return previous value', () => {
    const previous = setbufsize(4096);
    expect(previous).toBe(baselineBufsize);
    expect(getbufsize()).toBe(4096);
    setbufsize(baselineBufsize);
    expect(getbufsize()).toBe(baselineBufsize);
  });

  it('setbufsize validates input', () => {
    expect(() => setbufsize(0)).toThrow(/positive finite integer/);
    expect(() => setbufsize(-1)).toThrow(/positive finite integer/);
    expect(() => setbufsize(1.5)).toThrow(/positive finite integer/);
    expect(() => setbufsize(Number.NaN)).toThrow(/positive finite integer/);
  });

  it('show_runtime reports backend tier/flavor and node runtime info', () => {
    const runtimeInfo = show_runtime();
    expect(['native', 'wasm']).toContain(runtimeInfo.backend.tier);
    if (runtimeInfo.backend.tier === 'native') {
      expect(runtimeInfo.backend.wasmFlavor).toBeNull();
      expect(runtimeInfo.backend.binding).toBe('napi-rs-native');
    } else {
      expect(['relaxed-simd', 'simd', 'scalar']).toContain(runtimeInfo.backend.wasmFlavor);
      expect(runtimeInfo.backend.binding).toContain('wasm-');
    }

    expect(runtimeInfo.runtime.engine).toBe('node');
    expect(runtimeInfo.runtime.node).toBe(process.version);
    expect(runtimeInfo.runtime.platform).toBe(process.platform);
    expect(runtimeInfo.runtime.arch).toBe(process.arch);
    expect(typeof runtimeInfo.runtime.v8).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// Phase J: errstate / seterr / geterr
// ---------------------------------------------------------------------------

describe('Phase J: seterr / geterr / errstate', () => {
  it('geterr returns default settings', () => {
    const s = geterr();
    expect(s.divide).toBeDefined();
  });

  it('seterr changes and returns old settings', () => {
    const old = seterr({ divide: 'raise' });
    expect(old.divide).toBeDefined();
    const cur = geterr();
    expect(cur.divide).toBe('raise');
    seterr(old); // restore
  });

  it('errstate enter/exit pattern', () => {
    const old = geterr();
    const ctx = new errstate({ divide: 'ignore' });
    ctx.enter();
    expect(geterr().divide).toBe('ignore');
    ctx.exit();
    expect(geterr().divide).toBe(old.divide);
  });

  it('seterr validates keys and modes', () => {
    expect(() => seterr({ nope: 'warn' } as unknown as Record<string, string>)).toThrow(/unknown key/);
    expect(() => seterr({ divide: 'nope' } as unknown as Record<string, string>)).toThrow(/invalid mode/);
  });

  it('errstate exit without enter is a no-op', () => {
    const old = geterr();
    const ctx = new errstate({ divide: 'ignore' });
    ctx.exit();
    expect(geterr()).toEqual(old);
  });
});

// ---------------------------------------------------------------------------
// Phase J: packbits / unpackbits
// ---------------------------------------------------------------------------

describe('Phase J: packbits / unpackbits', () => {
  it('packbits packs bits', () => {
    const a = array([1, 0, 1, 0, 0, 0, 0, 1], 'uint8');
    const packed = packbits(a);
    expect(f64(packed)).toEqual([0b10100001]);
  });

  it('unpackbits unpacks', () => {
    const a = array([0b10100001], 'uint8');
    const unpacked = unpackbits(a);
    expect(f64(unpacked)).toEqual([1, 0, 1, 0, 0, 0, 0, 1]);
  });

  it('unpackbits masks to low 8 bits', () => {
    const unpacked = unpackbits(array([257], 'int32'));
    expect(f64(unpacked)).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
  });

  it('roundtrip packbits ↔ unpackbits', () => {
    const original = array([1, 0, 0, 1, 1, 0, 1, 0], 'uint8');
    const packed = packbits(original);
    const unpacked = unpackbits(packed);
    expect(f64(unpacked)).toEqual(f64(original));
  });
});

// ---------------------------------------------------------------------------
// Phase J: testing
// ---------------------------------------------------------------------------

describe('Phase J: testing', () => {
  it('assert_array_equal passes for identical arrays', () => {
    const a = array([1, 2, 3]);
    const b = array([1, 2, 3]);
    expect(() => testing.assert_array_equal(a, b)).not.toThrow();
  });

  it('assert_array_equal throws for different arrays', () => {
    const a = array([1, 2, 3]);
    const b = array([1, 2, 4]);
    expect(() => testing.assert_array_equal(a, b)).toThrow();
  });

  it('assert_array_almost_equal with tolerance', () => {
    const a = array([1.0, 2.0]);
    const b = array([1.0000001, 2.0000001]);
    expect(() => testing.assert_array_almost_equal(a, b)).not.toThrow();
  });

  it('assert_array_almost_equal validates shape', () => {
    const a = array([[1, 2], [3, 4]]);
    const b = array([1, 2, 3, 4]);
    expect(() => testing.assert_array_almost_equal(a, b)).toThrow(/Shapes differ/);
  });

  it('assert_allclose', () => {
    const a = array([1.0, 2.0]);
    const b = array([1.0001, 2.0001]);
    expect(() => testing.assert_allclose(a, b, 1e-3, 0)).not.toThrow();
    expect(() => testing.assert_allclose(a, b, 1e-8, 0)).toThrow();
  });

  it('assert_equal', () => {
    expect(() => testing.assert_equal(1, 1)).not.toThrow();
    expect(() => testing.assert_equal(1, 2)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Phase J: exceptions
// ---------------------------------------------------------------------------

describe('Phase J: exceptions', () => {
  it('NumpyError is an Error', () => {
    const err = new exceptions.NumpyError('test');
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('NumpyError');
  });

  it('AxisError includes axis info', () => {
    const err = new exceptions.AxisError(3, 2);
    expect(err.message).toContain('axis 3');
    expect(err).toBeInstanceOf(exceptions.NumpyError);
  });

  it('DTypePromotionError', () => {
    const err = new exceptions.DTypePromotionError('cannot promote');
    expect(err.name).toBe('DTypePromotionError');
  });
});

// ---------------------------------------------------------------------------
// Phase J: array_api
// ---------------------------------------------------------------------------

describe('Phase J: array_api', () => {
  it('__array_namespace_info__ returns info', () => {
    const info = array_api.__array_namespace_info__();
    expect(info.default_device).toBe('cpu');
    expect(info.devices).toContain('cpu');
    expect(info.default_dtypes).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Phase J: Remaining partials
// ---------------------------------------------------------------------------

describe('Phase J: unwrap', () => {
  it('unwraps phase angles', () => {
    const p = array([0, 0.5, 1, 1.5 + 2 * Math.PI]);
    const r = unwrap(p);
    const data = f64(r);
    expect(data[0]).toBeCloseTo(0);
    expect(data[3]).toBeCloseTo(1.5);
  });
});

describe('Phase J: angle', () => {
  it('computes angle of complex numbers', () => {
    const z = {
      real: array([1, 0, -1, 0]),
      imag: array([0, 1, 0, -1]),
    };
    const a = angle(z);
    const data = f64(a);
    expect(data[0]).toBeCloseTo(0);
    expect(data[1]).toBeCloseTo(Math.PI / 2);
    expect(data[2]).toBeCloseTo(Math.PI);
    expect(data[3]).toBeCloseTo(-Math.PI / 2);
  });
});

describe('Phase J: real_if_close', () => {
  it('returns real if imag is near zero', () => {
    const a = { real: array([1, 2, 3]), imag: array([0, 0, 0]) };
    const r = real_if_close(a);
    expect(f64(r)).toEqual([1, 2, 3]);
  });

  it('returns complex if imag is significant', () => {
    const a = { real: array([1, 2]), imag: array([1, 2]) };
    const r = real_if_close(a);
    expect((r as any).real).toBeDefined();
    expect((r as any).imag).toBeDefined();
  });
});

describe('Phase J: meshgrid', () => {
  it('creates 2-D grid', () => {
    const x = array([1, 2, 3]);
    const y = array([4, 5]);
    const [X, Y] = meshgrid(x, y);
    expect(Array.from(X.shape)).toEqual([2, 3]);
    expect(Array.from(Y.shape)).toEqual([2, 3]);
    // NumPy default indexing='xy': X varies along columns, Y along rows.
    expect(f64(X)).toEqual([1, 2, 3, 1, 2, 3]);
    expect(f64(Y)).toEqual([4, 4, 4, 5, 5, 5]);
  });
});

describe('Phase J: fromfunction', () => {
  it('creates array from function', () => {
    const a = fromfunction((i, j) => i + j, [2, 3]);
    expect(Array.from(a.shape)).toEqual([2, 3]);
    expect(f64(a)).toEqual([0, 1, 2, 1, 2, 3]);
  });

  it('rejects invalid shape dimensions', () => {
    expect(() => fromfunction((i) => i, [2, -1])).toThrow(/non-negative integers/i);
    expect(() => fromfunction((i) => i, [2.5 as unknown as number])).toThrow(/non-negative integers/i);
  });
});

describe('Phase J: fromiter', () => {
  it('creates array from iterable', () => {
    function* gen() { yield 1; yield 2; yield 3; }
    const a = fromiter(gen());
    expect(f64(a)).toEqual([1, 2, 3]);
  });

  it('respects count limit', () => {
    function* gen() { yield 1; yield 2; yield 3; yield 4; }
    const a = fromiter(gen(), 'float64', 2);
    expect(f64(a)).toEqual([1, 2]);
  });

  it('rejects invalid count', () => {
    function* gen() { yield 1; yield 2; }
    expect(() => fromiter(gen(), 'float64', -2)).toThrow(/count must be -1 or a non-negative integer/i);
    expect(() => fromiter(gen(), 'float64', 1.5 as unknown as number)).toThrow(/count must be -1 or a non-negative integer/i);
  });

  it('rejects non-numeric iterable values', () => {
    function* genBad() {
      yield 1;
      yield 'x' as unknown as number;
    }
    expect(() => fromiter(genBad())).toThrow(/expected numeric values/i);
  });
});

describe('Phase J: fromstring', () => {
  it('parses space-separated numbers', () => {
    const a = fromstring('1 2 3 4');
    expect(f64(a)).toEqual([1, 2, 3, 4]);
  });

  it('handles custom separator', () => {
    const a = fromstring('1,2,3', { sep: ',' });
    expect(f64(a)).toEqual([1, 2, 3]);
  });
});

describe('Phase J: frompyfunc', () => {
  it('creates vectorized function', () => {
    const vfunc = frompyfunc((x: number) => x * 2, 1, 1);
    const a = array([1, 2, 3]);
    const r = vfunc(a);
    expect(f64(r)).toEqual([2, 4, 6]);
  });

  it('validates nin/nout and call arity', () => {
    expect(() => frompyfunc((x: number) => x, -1, 1)).toThrow(/nin must be a non-negative integer/);
    expect(() => frompyfunc((x: number) => x, 1, 2)).toThrow(/only nout=1 is supported/);
    const vfunc = frompyfunc((x: number) => x * 2, 1, 1);
    expect(() => vfunc(array([1]), array([2]))).toThrow(/expected 1 arguments/);
  });
});

describe('Phase J: piecewise', () => {
  it('applies different functions based on conditions', () => {
    const x = array([-2, -1, 0, 1, 2]);
    const cond1 = array([1, 1, 0, 0, 0], 'bool');
    const cond2 = array([0, 0, 0, 1, 1], 'bool');
    const r = piecewise(x, [cond1, cond2], [(v) => -v, (v) => v * v], 0);
    expect(f64(r)).toEqual([2, 1, 0, 1, 4]);
  });

  it('validates condition and function list lengths', () => {
    const x = array([1, 2, 3]);
    const cond = array([1, 0], 'bool');
    expect(() => piecewise(x, [], [], 0)).toThrow(/condlist must be non-empty/);
    expect(() => piecewise(x, [array([1, 0, 1], 'bool')], [], 0)).toThrow(/must have the same length/);
    expect(() => piecewise(x, [cond], [(v) => v], 0)).toThrow(/condition at index 0 has size 2/);
  });
});

describe('Phase J: apply_over_axes', () => {
  it('preserves reduced axes as singleton dimensions across multiple axes', () => {
    const a = array([[1, 2, 3], [4, 5, 6]]);
    const r = apply_over_axes((x, axis) => x.sumAxis(axis), a, [0, 1]);
    expect(Array.from(r.shape)).toEqual([1, 1]);
    expect(f64(r)).toEqual([21]);
  });
});

describe('Phase J: info / source / lookfor', () => {
  it('info returns string', () => {
    expect(typeof info()).toBe('string');
  });
  it('source returns function source', () => {
    expect(typeof source(() => 42)).toBe('string');
  });
  it('lookfor returns string', () => {
    expect(typeof lookfor('array')).toBe('string');
    expect(lookfor('array')).toContain('array');
  });
});
