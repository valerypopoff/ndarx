/**
 * Audit test: verifies every item claimed in improvements.md is actually exported and callable.
 */
import { describe, it, expect } from 'vitest';
import * as ndarx from '../../js/experimental.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ns = ndarx as any;

// ---- Section: Partial items (constants, frombuffer, typing) ----
describe('Audit: Partial items', () => {
  it('constants exported', () => {
    expect(ns.pi).toBeCloseTo(Math.PI);
    expect(ns.e).toBeCloseTo(Math.E);
    expect(typeof ns.euler_gamma).toBe('number');
    expect(ns.inf).toBe(Infinity);
    expect(Number.isNaN(ns.nan)).toBe(true);
  });
});

// ---- Section: Core array manipulation/indexing gaps ----
describe('Audit: Core array manipulation/indexing', () => {
  const fns = [
    'ravel', 'squeeze', 'expandDims', 'swapaxes', 'moveaxis',
    'broadcastTo', 'broadcastArrays',
    'flip', 'fliplr', 'flipud', 'rot90', 'roll',
    'takeAlongAxis', 'putAlongAxis',
  ];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

// ---- Section: Math/ufunc expansion ----
describe('Audit: Math/ufunc expansion', () => {
  const fns = [
    'sin', 'cos', 'tan', 'arcsin', 'arccos', 'arctan', 'arctan2',
    'sinh', 'cosh', 'tanh',
    'isfinite', 'isnan', 'isinf', 'sign', 'signbit',
    'square', 'log2', 'log10', 'log1p', 'expm1',
    'mod', 'remainder', 'fmod', 'floor', 'ceil', 'round',
    'maximum', 'minimum', 'fmax', 'fmin', 'heaviside',
  ];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

// ---- Section: Logic + reduction completeness ----
describe('Audit: Logic + reduction completeness', () => {
  const fns = [
    'logicalAnd', 'logicalOr', 'logicalXor', 'logicalNot',
    'isclose', 'allclose',
    'any', 'all', 'countNonzero', 'ptp', 'nanargmin', 'nanargmax',
  ];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

// ---- Section: Set routines + bitwise + sorting gaps ----
describe('Audit: Set routines + bitwise + sorting gaps', () => {
  const fns = [
    'isin', 'in1d', 'intersect1d', 'union1d', 'setdiff1d', 'setxor1d',
    'bitwiseAnd', 'bitwiseOr', 'bitwiseXor', 'bitwiseInvert', 'leftShift', 'rightShift',
    'partition', 'argpartition', 'lexsort',
  ];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

// ---- Section: Linalg extensions ----
describe('Audit: Linalg extensions', () => {
  const methods = [
    'trace', 'outer', 'cross', 'kron', 'tensordot', 'multiDot', 'cond',
    'eigh', 'eigvals', 'eigvalsh',
    'slogdet', 'matrix_power', 'tensorinv', 'tensorsolve',
    'matrix_norm', 'vector_norm', 'svdvals',
  ];
  it('linalg namespace exported', () => { expect(typeof ns.linalg).toBe('object'); });
  for (const m of methods) {
    it(`linalg.${m} is a function`, () => { expect(typeof ns.linalg[m]).toBe('function'); });
  }
});

describe('Audit: top-level linalg helpers', () => {
  const fns = ['vdot', 'inner', 'vecdot', 'matvec', 'vecmat', 'einsum_path'];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

// ---- Section: Random extensions ----
describe('Audit: Random extensions', () => {
  const methods = ['permutation', 'normal', 'uniform', 'binomial', 'poisson', 'beta', 'gamma', 'multivariate_normal', 'exponential', 'standard_t'];
  it('random namespace exported', () => { expect(typeof ns.random).toBe('object'); });
  for (const m of methods) {
    it(`random.${m} is a function`, () => { expect(typeof ns.random[m]).toBe('function'); });
  }
});

// ---- Section: FFT extensions ----
describe('Audit: FFT extensions', () => {
  const fns = ['fft', 'ifft', 'fft2', 'rfft', 'irfft', 'ifft2', 'fftshift', 'ifftshift', 'hfft', 'ihfft'];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

// ---- Section: Miscellaneous helpers ----
describe('Audit: Miscellaneous helpers', () => {
  const fns = [
    'nanToNum', 'average', 'applyAlongAxis', 'vectorize', 'select',
    'convolve', 'correlate', 'interp', 'block',
  ];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

// ============================================================================
// Previously unsupported items (44 APIs)
// ============================================================================

// ---- 1. Dtype ecosystem parity ----
describe('Audit: Dtype ecosystem parity', () => {
  it('intp alias', () => { expect(ns.intp).toBe('int32'); });
  it('uintp alias', () => { expect(ns.uintp).toBe('uint32'); });
  const fns = ['can_cast', 'promote_types', 'result_type', 'finfo', 'iinfo'];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

// ---- 2. Reductions gaps ----
describe('Audit: Reductions gaps', () => {
  const fns = [
    'averageWithAxis', 'bincount', 'digitize', 'histogram2d', 'histogramdd',
    'anyWithAxis', 'allWithAxis', 'countNonzeroWithAxis', 'ptpWithAxis',
    'nanargminWithAxis', 'nanargmaxWithAxis',
    'nanmedian', 'nanstd', 'nanvar', 'nanpercentile', 'nanquantile',
    'nanprod', 'nancumsum', 'nancumprod', 'histogram_bin_edges',
  ];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

// ---- 3. Sorting ----
describe('Audit: Sorting', () => {
  it('sortComplex is exported', () => { expect(typeof ns.sortComplex).toBe('function'); });
});

// ---- 4. Linalg ----
describe('Audit: linalg.diagonal', () => {
  it('linalg.diagonal is a function', () => { expect(typeof ns.linalg.diagonal).toBe('function'); });
});

// ---- 5. Random ----
describe('Audit: Generator / default_rng', () => {
  it('Generator is exported', () => { expect(typeof ns.Generator).toBe('function'); });
  it('default_rng is exported', () => { expect(typeof ns.default_rng).toBe('function'); });
  it('Generator has expected methods', () => {
    const rng = ns.default_rng(42);
    expect(typeof rng.random).toBe('function');
    expect(typeof rng.standard_normal).toBe('function');
    expect(typeof rng.integers).toBe('function');
    expect(typeof rng.normal).toBe('function');
    expect(typeof rng.uniform).toBe('function');
    expect(typeof rng.bytes).toBe('function');
    expect(typeof rng.spawn).toBe('function');
    expect(typeof rng.permuted).toBe('function');
  });
});

// ---- 6. FFT long tail ----
describe('Audit: FFT long tail', () => {
  const fns = ['fftn', 'ifftn', 'rfftn', 'irfftn', 'fftfreq', 'rfftfreq'];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

// ---- 7. I/O long tail ----
describe('Audit: I/O long tail', () => {
  const fns = ['savez', 'loadz', 'NpzFile', 'npzfile', 'fromregex', 'savetxt', 'loadtxt', 'genfromtxt', 'memmap'];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

// ---- 8. Domain-specific modules ----
describe('Audit: char module', () => {
  it('char is an object', () => { expect(typeof ns.char).toBe('object'); });
  const methods = [
    'add', 'multiply', 'upper', 'lower', 'capitalize', 'strip',
    'count', 'startswith', 'endswith', 'find', 'replace',
    'isalpha', 'isdigit', 'equal',
  ];
  for (const m of methods) {
    it(`char.${m} is a function`, () => { expect(typeof ns.char[m]).toBe('function'); });
  }
});

describe('Audit: datetime helpers', () => {
  const fns = ['datetime_as_string', 'busday_offset', 'busday_count', 'is_busday'];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

describe('Audit: polynomial module', () => {
  it('polynomial is an object', () => { expect(typeof ns.polynomial).toBe('object'); });
  const methods = ['polyval', 'polyfit', 'polyder', 'polyint', 'roots'];
  for (const m of methods) {
    it(`polynomial.${m} is a function`, () => { expect(typeof ns.polynomial[m]).toBe('function'); });
  }
});

describe('Audit: window functions', () => {
  const fns = ['bartlett', 'hanning', 'hamming', 'blackman', 'kaiser'];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

describe('Audit: emath module', () => {
  it('emath is an object', () => { expect(typeof ns.emath).toBe('object'); });
  const methods = ['sqrt', 'log', 'power', 'arccos', 'arcsin'];
  for (const m of methods) {
    it(`emath.${m} is a function`, () => { expect(typeof ns.emath[m]).toBe('function'); });
  }
});

describe('Audit: errstate/seterr/geterr', () => {
  it('seterr is exported', () => { expect(typeof ns.seterr).toBe('function'); });
  it('geterr is exported', () => { expect(typeof ns.geterr).toBe('function'); });
  it('errstate is exported', () => { expect(typeof ns.errstate).toBe('function'); });
});

describe('Audit: packbits/unpackbits', () => {
  it('packbits is exported', () => { expect(typeof ns.packbits).toBe('function'); });
  it('unpackbits is exported', () => { expect(typeof ns.unpackbits).toBe('function'); });
});

describe('Audit: info/source/lookfor', () => {
  it('info is exported', () => { expect(typeof ns.info).toBe('function'); });
  it('source is exported', () => { expect(typeof ns.source).toBe('function'); });
  it('lookfor is exported', () => { expect(typeof ns.lookfor).toBe('function'); });
});

describe('Audit: testing module', () => {
  it('testing is an object', () => { expect(typeof ns.testing).toBe('object'); });
  const methods = ['assert_array_equal', 'assert_array_almost_equal', 'assert_allclose', 'assert_equal'];
  for (const m of methods) {
    it(`testing.${m} is a function`, () => { expect(typeof ns.testing[m]).toBe('function'); });
  }
});

describe('Audit: exceptions module', () => {
  it('exceptions is an object', () => { expect(typeof ns.exceptions).toBe('object'); });
  it('NumpyError is a constructor', () => { expect(typeof ns.exceptions.NumpyError).toBe('function'); });
  it('AxisError is a constructor', () => { expect(typeof ns.exceptions.AxisError).toBe('function'); });
  it('DTypePromotionError is a constructor', () => { expect(typeof ns.exceptions.DTypePromotionError).toBe('function'); });
});

describe('Audit: array_api module', () => {
  it('array_api is an object', () => { expect(typeof ns.array_api).toBe('object'); });
  it('__array_namespace_info__ is a function', () => {
    expect(typeof ns.array_api.__array_namespace_info__).toBe('function');
  });
  it('array_api.from_dlpack is a function', () => {
    expect(typeof ns.array_api.from_dlpack).toBe('function');
  });
});

describe('Audit: additional helpers', () => {
  const fns = [
    'unwrap', 'angle', 'real_if_close',
    'meshgrid', 'fromfunction', 'fromiter', 'fromstring',
    'apply_over_axes', 'frompyfunc', 'piecewise',
    'copyto', 'to_dlpack', 'from_dlpack',
  ];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(typeof ns[name]).toBe('function'); });
  }
});

// ---- Cross-check: einsum + save/load also present ----
describe('Audit: Other key exports', () => {
  const fns = ['einsum', 'save', 'load', 'sort', 'argsort', 'searchsorted',
    'unique', 'uniqueWithIndices', 'histogram', 'cov', 'corrcoef',
    'diagflat', 'tri', 'tile', 'repeat', 'variance', 'std',
    'cumsum', 'cumprod', 'median', 'percentile', 'quantile',
    'sum', 'mean', 'min', 'max', 'prod', 'argmin', 'argmax',
    'nansum', 'nanmean', 'nanmin', 'nanmax',
    'concatenate', 'stack', 'vstack', 'hstack', 'split',
    'dstack', 'columnStack', 'rowStack', 'vsplit', 'hsplit',
    'eye', 'zerosLike', 'onesLike', 'emptyLike', 'fullLike',
    'reshape', 'transpose', 'flatten', 'tolist',
    'array', 'zeros', 'ones', 'arange', 'linspace', 'full', 'empty',
    'dot', 'matmul', 'where_', 'clip',
  ];
  for (const name of fns) {
    it(`${name} is exported`, () => { expect(ns[name]).toBeDefined(); });
  }
});
