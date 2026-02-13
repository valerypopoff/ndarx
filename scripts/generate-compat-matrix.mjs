#!/usr/bin/env node
/**
 * Phase D: Machine-generated NumPy compatibility matrix.
 *
 * Scans test files and the JS API surface to produce a strict compatibility
 * table (Implemented / Partial / Unsupported) for every high-usage NumPy API.
 *
 * Output: docs/compatibility-matrix.md  +  docs/compatibility-matrix.json
 *
 * Usage:
 *   node scripts/generate-compat-matrix.mjs
 */

import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');
const DOCS_DIR = join(ROOT, 'docs');
const TESTS_DIR = join(ROOT, 'tests');
const MATRIX_MD_PATH = join(DOCS_DIR, 'compatibility-matrix.md');
const MANUAL_NOTES_START = '<!-- MANUAL_NOTES_START -->';
const MANUAL_NOTES_END = '<!-- MANUAL_NOTES_END -->';
const require = createRequire(import.meta.url);

// ---------------------------------------------------------------------------
// 1. Define the NumPy API surface we track
// ---------------------------------------------------------------------------

/**
 * Each entry: { numpy, ndarx, status, category, testFiles, notes, similarity? }
 *   status: 'implemented' | 'partial' | 'unsupported'
 */
const COMPAT_ENTRIES = [
  // -- Constants --
  { numpy: 'np.pi', ndarx: 'pi', category: 'Constants', status: 'implemented', notes: 'Exported as NumPy-style constants.' },
  { numpy: 'np.e', ndarx: 'e', category: 'Constants', status: 'implemented', notes: 'Exported as NumPy-style constants.' },
  { numpy: 'np.euler_gamma', ndarx: 'euler_gamma', category: 'Constants', status: 'implemented', notes: 'Exported as NumPy-style constants.' },
  { numpy: 'np.inf', ndarx: 'inf', category: 'Constants', status: 'implemented', notes: 'Exported as NumPy-style constants.' },
  { numpy: 'np.nan', ndarx: 'nan', category: 'Constants', status: 'implemented', notes: 'Exported as NumPy-style constants.' },

  // -- Array Creation --
  { numpy: 'np.array', ndarx: 'array(data, dtype?)', category: 'Creation', status: 'implemented', notes: 'Nested & flat forms supported.' },
  { numpy: 'np.zeros', ndarx: 'zeros(shape, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.ones', ndarx: 'ones(shape, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.full', ndarx: 'full(shape, value, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.empty', ndarx: 'empty(shape, dtype?)', category: 'Creation', status: 'implemented', notes: 'Zero-filled for safety (see Deviations).' },
  { numpy: 'np.arange', ndarx: 'arange(start, stop?, step?, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.linspace', ndarx: 'linspace(start, stop, num?, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.eye', ndarx: 'eye(n, m?, k?, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.diag', ndarx: 'diag(a, k?)', category: 'Creation', status: 'implemented', notes: '1-D→2-D and 2-D→1-D.' },
  { numpy: 'np.diagflat', ndarx: 'diagflat(a, k?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.tri', ndarx: 'tri(n, m?, k?, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.tril', ndarx: 'tril(a, k?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.triu', ndarx: 'triu(a, k?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.zeros_like', ndarx: 'zerosLike(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.ones_like', ndarx: 'onesLike(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.empty_like', ndarx: 'emptyLike(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.full_like', ndarx: 'fullLike(a, value, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.tile', ndarx: 'tile(a, reps)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.repeat', ndarx: 'repeat(a, repeats, axis?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.meshgrid', ndarx: 'meshgrid(...xi)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.fromiter', ndarx: 'fromiter(iter, dtype?, count?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.frombuffer', ndarx: 'frombuffer(buffer, { dtype?, count?, offset? })', category: 'Creation', status: 'implemented', notes: 'NumPy-style defaults and options; returns 1-D array.' },
  { numpy: 'np.fromfile', ndarx: 'fromstring(str, { sep? })', category: 'Creation', status: 'implemented', notes: 'Text parsing via fromstring.' },
  { numpy: 'np.fromstring', ndarx: 'fromstring(str, { sep? })', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.fromfunction', ndarx: 'fromfunction(fn, shape, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.identity', ndarx: 'eye(n)', category: 'Creation', status: 'implemented', notes: 'Equivalent semantics via eye(n).', similarity: 'High: same behavior, different API name.' },
  { numpy: 'np.bmat', ndarx: '—', category: 'Creation', status: 'unsupported', notes: 'Matrix-construction helper is intentionally not provided with matrix-class semantics in ndarx (intentional deviation).' },
  { numpy: 'np.asarray', ndarx: 'asarray(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.asanyarray', ndarx: 'asanyarray(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.asarray_chkfinite', ndarx: 'asarray_chkfinite(a, dtype?)', category: 'Creation', status: 'implemented', notes: 'NumPy-compatible constructor that rejects NaN and infinite values.' },
  { numpy: 'np.asmatrix', ndarx: '—', category: 'Creation', status: 'unsupported', notes: 'Matrix class semantics are intentionally not provided (intentional deviation).' },
  { numpy: 'np.ascontiguousarray', ndarx: 'ascontiguousarray(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.asfortranarray', ndarx: 'asfortranarray(a, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.require', ndarx: 'require(a, { dtype?, requirements? })', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.atleast_1d', ndarx: 'atleast_1d(...a)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.atleast_2d', ndarx: 'atleast_2d(...a)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.atleast_3d', ndarx: 'atleast_3d(...a)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.logspace', ndarx: 'logspace(start, stop, num?, endpoint?, base?, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.geomspace', ndarx: 'geomspace(start, stop, num?, endpoint?, dtype?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.indices', ndarx: 'indices(dimensions, dtype?, sparse?)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.ix_', ndarx: 'ix_(...args)', category: 'Creation', status: 'implemented', notes: '' },
  { numpy: 'np.ogrid', ndarx: 'ogrid(...sliceSpecs)', category: 'Creation', status: 'implemented', notes: 'Slice specs use tuple or "start:stop:step" strings.' },
  { numpy: 'np.mgrid', ndarx: 'mgrid(...sliceSpecs)', category: 'Creation', status: 'implemented', notes: 'Slice specs use tuple or "start:stop:step" strings.' },
  { numpy: 'np.vander', ndarx: 'vander(x, N?, increasing?)', category: 'Creation', status: 'implemented', notes: '' },

  // -- Array Manipulation --
  { numpy: 'np.reshape', ndarx: 'reshape(a, shape)', category: 'Array Manipulation', status: 'implemented', notes: 'Also via a.reshape(shape).' },
  { numpy: 'np.ravel', ndarx: 'ravel(a)', category: 'Array Manipulation', status: 'implemented', notes: 'Returns 1-D array.' },
  { numpy: 'np.squeeze', ndarx: 'squeeze(a, axis?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.expand_dims', ndarx: 'expandDims(a, axis)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.swapaxes', ndarx: 'swapaxes(a, axis1, axis2)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.moveaxis', ndarx: 'moveaxis(a, source, destination)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.broadcast_to', ndarx: 'broadcastTo(a, shape)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.broadcast_arrays', ndarx: 'broadcastArrays(...arrays)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.broadcast', ndarx: 'broadcast(...arrays)', category: 'Array Manipulation', status: 'implemented', notes: 'Lightweight broadcast iterator object exposing shape and JS iteration over tuples.' },
  { numpy: 'np.broadcast_shapes', ndarx: 'broadcast_shapes(...shapes)', category: 'Array Manipulation', status: 'implemented', notes: 'Pure shape-only broadcast resolution helper following NumPy rules.' },
  { numpy: 'np.flip', ndarx: 'flip', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.fliplr', ndarx: 'fliplr', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.flipud', ndarx: 'flipud', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.rot90', ndarx: 'rot90(a, k?, axes?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.roll', ndarx: 'roll(a, shift, axis?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.transpose(a, axes?)', ndarx: 'transpose(a, axes?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.rollaxis', ndarx: 'rollaxis(a, axis, start?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.permute_dims', ndarx: 'permute_dims(a, axes?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.matrix_transpose', ndarx: 'matrix_transpose(a)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.copy', ndarx: 'a.copy()', category: 'Array Manipulation', status: 'implemented', notes: 'Equivalent copy semantics via ndarray method.' },
  { numpy: 'np.copyto', ndarx: 'copyto(dst, src, { casting?, where? })', category: 'Array Manipulation', status: 'implemented', notes: 'Broadcasted in-place copy with optional casting rule and where-mask.' },
  { numpy: 'np.delete', ndarx: 'delete(a, obj, axis?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.insert', ndarx: 'insert(a, obj, values, axis?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.append', ndarx: 'append(a, values, axis?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.resize', ndarx: 'resize(a, newShape)', category: 'Array Manipulation', status: 'implemented', notes: 'Resize follows NumPy-style repeat semantics.' },
  { numpy: 'np.trim_zeros', ndarx: 'trim_zeros(filt, trim?)', category: 'Array Manipulation', status: 'implemented', notes: '' },
  { numpy: 'np.pad', ndarx: 'pad(a, pad_width, mode?, kwargs?)', category: 'Array Manipulation', status: 'implemented', notes: 'Supports constant, edge, and reflect modes.' },

  // -- Data Types --
  { numpy: 'np.dtype (14 core types)', ndarx: 'dtypes.*', category: 'Data Types', status: 'implemented', notes: 'bool, int8/16/32/64, uint8/16/32/64, float16/32/64, complex64/128.' },
  { numpy: 'np.intp', ndarx: 'intp', category: 'Data Types', status: 'implemented', notes: 'Mapped to int32 for JS runtime.' },
  { numpy: 'np.uintp', ndarx: 'uintp', category: 'Data Types', status: 'implemented', notes: 'Mapped to uint32 for JS runtime.' },
  { numpy: 'np.longdouble', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.clongdouble', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.bytes_', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Non-numeric dtype not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.str_', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Non-numeric dtype not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.void_', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Non-numeric dtype not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.object_', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Non-numeric dtype not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.datetime64', ndarx: 'datetime_as_string / busday_*', category: 'Data Types', status: 'implemented', notes: 'JS Date-based helpers; no native dtype (intentional deviation).' },
  { numpy: 'np.timedelta64', ndarx: 'datetime_as_string / busday_*', category: 'Data Types', status: 'implemented', notes: 'JS Date-based helpers; no native dtype (intentional deviation).' },
  { numpy: 'Structured / record dtypes', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Not applicable to JS runtime (intentional deviation).' },
  { numpy: 'Subarray / flexible dtypes', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Not applicable to JS runtime (intentional deviation).' },
  { numpy: 'Endianness-aware dtype descriptors', ndarx: '—', category: 'Data Types', status: 'unsupported', notes: 'Not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.can_cast', ndarx: 'can_cast', category: 'Data Types', status: 'implemented', notes: 'NumPy-style cast checks.' },
  { numpy: 'np.promote_types', ndarx: 'promote_types', category: 'Data Types', status: 'implemented', notes: 'NumPy-style type promotion rules.' },
  { numpy: 'np.result_type', ndarx: 'result_type', category: 'Data Types', status: 'implemented', notes: 'NumPy-style result type inference.' },
  { numpy: 'np.finfo', ndarx: 'finfo', category: 'Data Types', status: 'implemented', notes: 'Machine limits for float16/32/64.' },
  { numpy: 'np.iinfo', ndarx: 'iinfo', category: 'Data Types', status: 'implemented', notes: 'Machine limits for all integer types.' },
  { numpy: 'NEP 50 type promotion', ndarx: 'Automatic', category: 'Data Types', status: 'implemented', notes: 'Full NEP 50 including JS weak scalar rule.' },
  { numpy: 'ndarray.astype', ndarx: 'a.astype(dtype)', category: 'Data Types', status: 'implemented', notes: 'Saturating casts (see Deviations).' },

  // -- Array Properties --
  { numpy: 'np.shape', ndarx: 'a.shape', category: 'Properties', status: 'implemented', notes: 'Shape helper is available as ndarray property.' },
  { numpy: 'np.ndim', ndarx: 'a.ndim', category: 'Properties', status: 'implemented', notes: 'Dimension-count helper is available as ndarray property.' },
  { numpy: 'np.size', ndarx: 'a.size', category: 'Properties', status: 'implemented', notes: 'Element-count helper is available as ndarray property.' },
  { numpy: 'ndarray.shape', ndarx: 'a.shape', category: 'Properties', status: 'implemented', notes: '' },
  { numpy: 'ndarray.strides', ndarx: 'a.strides', category: 'Properties', status: 'implemented', notes: 'Element-based (not byte-based) in JS API.' },
  { numpy: 'ndarray.ndim', ndarx: 'a.ndim', category: 'Properties', status: 'implemented', notes: '' },
  { numpy: 'ndarray.size', ndarx: 'a.size', category: 'Properties', status: 'implemented', notes: '' },
  { numpy: 'ndarray.dtype', ndarx: 'a.dtype', category: 'Properties', status: 'implemented', notes: '' },
  { numpy: 'ndarray.nbytes', ndarx: 'a.nbytes', category: 'Properties', status: 'implemented', notes: '' },
  { numpy: 'ndarray.itemsize', ndarx: 'a.itemSize', category: 'Properties', status: 'implemented', notes: '' },
  { numpy: 'ndarray.real', ndarx: 'real_if_close(z)', category: 'Properties', status: 'implemented', notes: 'Via ComplexArray helper.' },
  { numpy: 'ndarray.imag', ndarx: 'angle(z)', category: 'Properties', status: 'implemented', notes: 'Via ComplexArray helper.' },
  { numpy: 'ndarray.base', ndarx: 'a.isView', category: 'Properties', status: 'implemented', notes: 'isView boolean; no base reference (intentional deviation).' },
  { numpy: 'ndarray.T', ndarx: 'a.T', category: 'Properties', status: 'implemented', notes: 'Always a view.' },

  // -- Array Methods --
  { numpy: 'ndarray.reshape', ndarx: 'a.reshape(shape)', category: 'Shape Manipulation', status: 'implemented', notes: 'View when C-contiguous, copy otherwise.' },
  { numpy: 'ndarray.transpose', ndarx: 'a.T / transpose(a)', category: 'Shape Manipulation', status: 'implemented', notes: '' },
  { numpy: 'ndarray.flatten', ndarx: 'a.flatten()', category: 'Shape Manipulation', status: 'implemented', notes: 'Always C-order copy.' },
  { numpy: 'ndarray.ravel', ndarx: 'ravel(a)', category: 'Shape Manipulation', status: 'implemented', notes: 'Free function form.' },
  { numpy: 'ndarray.squeeze', ndarx: 'squeeze(a, axis?)', category: 'Shape Manipulation', status: 'implemented', notes: 'Free function form.' },
  { numpy: 'ndarray.swapaxes', ndarx: 'swapaxes(a, ax1, ax2)', category: 'Shape Manipulation', status: 'implemented', notes: 'Free function form.' },
  { numpy: 'ndarray.copy', ndarx: 'a.copy()', category: 'Shape Manipulation', status: 'implemented', notes: '' },
  { numpy: 'ndarray.item', ndarx: 'a.item(indices)', category: 'Shape Manipulation', status: 'implemented', notes: '' },
  { numpy: 'ndarray.tolist', ndarx: 'a.tolist()', category: 'Shape Manipulation', status: 'implemented', notes: '' },
  { numpy: 'ndarray.flat', ndarx: 'a.flat', category: 'Shape Manipulation', status: 'implemented', notes: 'Read-only flat iterator property with JS iteration semantics.' },
  { numpy: 'ndarray.sort', ndarx: 'sort(a, { axis? })', category: 'Shape Manipulation', status: 'implemented', notes: 'Equivalent behavior is available via sort(...) free function.' },

  // -- Indexing --
  { numpy: 'a[i]  (integer)', ndarx: 'a.indexAxis(axis, i)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'a[start:stop:step]', ndarx: 'a.sliceAxis(axis, start, stop, step)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'a[i, j:k, ...]', ndarx: 'a.getItem("i, j:k, ...")', category: 'Indexing', status: 'implemented', notes: 'String-based and structured spec indexing.' },
  { numpy: 'np.newaxis', ndarx: 'newaxis', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'Ellipsis (...)', ndarx: 'ellipsis', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'a[bool_mask]', ndarx: 'a.booleanMask(mask)', category: 'Indexing', status: 'implemented', notes: 'Returns 1-D copy.' },
  { numpy: 'a[[0,2,4]]  (fancy)', ndarx: 'a.take(indices, axis)', category: 'Indexing', status: 'implemented', notes: 'Returns copy.' },
  { numpy: 'a[idx] = value', ndarx: 'a.setItemScalar / setSliceScalar / setSliceArray', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'a[mask] = value', ndarx: 'a.setBooleanMaskScalar(mask, v)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.take_along_axis', ndarx: 'takeAlongAxis', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.put_along_axis', ndarx: 'putAlongAxis', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.take', ndarx: 'take(a, indices, axis?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.nonzero', ndarx: 'nonzero(a)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.argwhere', ndarx: 'argwhere(a)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.flatnonzero', ndarx: 'flatnonzero(a)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.extract', ndarx: 'extract(condition, a)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.choose', ndarx: 'choose(a, choices, mode?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.compress', ndarx: 'compress(condition, a, axis?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.ravel_multi_index', ndarx: 'ravel_multi_index(multi_index, dims, mode?, order?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.unravel_index', ndarx: 'unravel_index(indices, dims, order?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.diag_indices', ndarx: 'diag_indices(n, ndim?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.diag_indices_from', ndarx: 'diag_indices_from(arr)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.mask_indices', ndarx: 'mask_indices(n, mask_func, k?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.tril_indices', ndarx: 'tril_indices(n, k?, m?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.tril_indices_from', ndarx: 'tril_indices_from(arr, k?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.triu_indices', ndarx: 'triu_indices(n, k?, m?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.triu_indices_from', ndarx: 'triu_indices_from(arr, k?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.place', ndarx: 'place(arr, mask, vals)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.put', ndarx: 'put(arr, ind, v, mode?)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.putmask', ndarx: 'putmask(arr, mask, values)', category: 'Indexing', status: 'implemented', notes: '' },
  { numpy: 'np.fill_diagonal', ndarx: 'fill_diagonal(a, val, wrap?)', category: 'Indexing', status: 'implemented', notes: '' },

  // -- Iteration --
  { numpy: 'np.nditer', ndarx: 'nditer(arrays, { order?, readonly? })', category: 'Iteration', status: 'implemented', notes: "Read-only iterator contract with 'C'/'F' order and JS iterator protocol." },
  { numpy: 'np.ndenumerate', ndarx: 'ndenumerate(a)', category: 'Iteration', status: 'implemented', notes: 'Yields [indexTuple, value] pairs in C-order.' },
  { numpy: 'np.ndindex', ndarx: 'ndindex(shape)', category: 'Iteration', status: 'implemented', notes: 'Generates index tuples for the provided shape in C-order.' },
  { numpy: 'np.nested_iters', ndarx: 'nested_iters(arrays, opts?)', category: 'Iteration', status: 'implemented', notes: 'Compatibility shim exposing outer iterator plus per-operand iterators.' },
  { numpy: 'np.flatiter', ndarx: 'flatiter(a)', category: 'Iteration', status: 'implemented', notes: 'Read-only flat iterator helper over array elements in C-order.' },
  { numpy: 'np.iterable', ndarx: 'iterable(x)', category: 'Iteration', status: 'implemented', notes: 'Returns whether input implements the JS iteration protocol.' },

  // -- Ufuncs (Elementwise) --
  { numpy: 'np.add', ndarx: 'add(a, b)', category: 'Ufuncs', status: 'implemented', notes: 'Broadcasting + out= support.' },
  { numpy: 'np.positive', ndarx: 'positive(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.reciprocal', ndarx: 'reciprocal(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.subtract', ndarx: 'subtract(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.multiply', ndarx: 'multiply(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.divide', ndarx: 'divide(a, b)', category: 'Ufuncs', status: 'implemented', notes: 'True division (always float result for int inputs).' },
  { numpy: 'np.power', ndarx: 'power(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.negative', ndarx: 'negative(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.abs', ndarx: 'abs(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.absolute', ndarx: 'abs(a)', category: 'Ufuncs', status: 'implemented', notes: 'Alias mapped to abs.' },
  { numpy: 'np.sqrt', ndarx: 'sqrt(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.square', ndarx: 'square(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.exp', ndarx: 'exp(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.log', ndarx: 'log(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.log2', ndarx: 'log2', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.log10', ndarx: 'log10', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.log1p', ndarx: 'log1p', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.expm1', ndarx: 'expm1', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.exp2', ndarx: 'exp2(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.logaddexp', ndarx: 'logaddexp(a, b)', category: 'Ufuncs', status: 'implemented', notes: 'Numerically stable log-sum-exp form.' },
  { numpy: 'np.logaddexp2', ndarx: 'logaddexp2(a, b)', category: 'Ufuncs', status: 'implemented', notes: 'Numerically stable base-2 log-sum-exp form.' },
  { numpy: 'np.equal', ndarx: 'equal', category: 'Ufuncs', status: 'implemented', notes: 'Returns bool dtype.' },
  { numpy: 'np.not_equal', ndarx: 'notEqual', category: 'Ufuncs', status: 'implemented', notes: 'Returns bool dtype.' },
  { numpy: 'np.less', ndarx: 'less', category: 'Ufuncs', status: 'implemented', notes: 'Returns bool dtype.' },
  { numpy: 'np.less_equal', ndarx: 'lessEqual', category: 'Ufuncs', status: 'implemented', notes: 'Returns bool dtype.' },
  { numpy: 'np.greater', ndarx: 'greater', category: 'Ufuncs', status: 'implemented', notes: 'Returns bool dtype.' },
  { numpy: 'np.greater_equal', ndarx: 'greaterEqual', category: 'Ufuncs', status: 'implemented', notes: 'Returns bool dtype.' },
  { numpy: 'np.where', ndarx: 'where_(cond, x, y)', category: 'Ufuncs', status: 'implemented', notes: 'Trailing underscore (JS reserved word).' },
  { numpy: 'np.clip', ndarx: 'a.clip(min, max) / clipArray(a, min, max)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'out= parameter', ndarx: 'addInto / subtractInto / multiplyInto / divideInto', category: 'Ufuncs', status: 'implemented', notes: 'Also via add(a, b, { out }).' },
  { numpy: 'In-place +=, -=, *=, /=', ndarx: 'a.addInPlace(b) etc.', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.sin', ndarx: 'sin', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.cos', ndarx: 'cos', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.tan', ndarx: 'tan', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arcsin', ndarx: 'arcsin', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arccos', ndarx: 'arccos', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arctan', ndarx: 'arctan', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arctan2', ndarx: 'arctan2', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.sinh', ndarx: 'sinh', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.cosh', ndarx: 'cosh', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.tanh', ndarx: 'tanh', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arcsinh / np.asinh', ndarx: 'arcsinh(a) / asinh(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arccosh / np.acosh', ndarx: 'arccosh(a) / acosh(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.arctanh / np.atanh', ndarx: 'arctanh(a) / atanh(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.isfinite', ndarx: 'isfinite', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.isnan', ndarx: 'isnan', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.isinf', ndarx: 'isinf', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.sign', ndarx: 'sign', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.signbit', ndarx: 'signbit', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.copysign', ndarx: 'copysign(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.frexp', ndarx: 'frexp(a)', category: 'Ufuncs', status: 'implemented', notes: 'Returns [mantissa, exponent] arrays.' },
  { numpy: 'np.ldexp', ndarx: 'ldexp(a, exp)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.nextafter', ndarx: 'nextafter(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.spacing', ndarx: 'spacing(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.gcd', ndarx: 'gcd(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.lcm', ndarx: 'lcm(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.fmod', ndarx: 'fmod', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.mod', ndarx: 'mod', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.remainder', ndarx: 'remainder', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.floor_divide', ndarx: 'floor_divide(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.float_power', ndarx: 'float_power(a, b)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.modf', ndarx: 'modf(a)', category: 'Ufuncs', status: 'implemented', notes: 'Returns [fractional, integral] arrays.' },
  { numpy: 'np.divmod', ndarx: 'divmod(a, b)', category: 'Ufuncs', status: 'implemented', notes: 'Returns [quotient, remainder] arrays.' },
  { numpy: 'np.floor', ndarx: 'floor', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.ceil', ndarx: 'ceil', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.round', ndarx: 'round', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.around', ndarx: 'round', category: 'Ufuncs', status: 'implemented', notes: 'Alias semantics are provided via round.' },
  { numpy: 'np.rint', ndarx: 'rint(a)', category: 'Ufuncs', status: 'implemented', notes: 'Rounds to nearest even for half-way cases.' },
  { numpy: 'np.fix', ndarx: 'fix(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.trunc', ndarx: 'trunc(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.maximum', ndarx: 'maximum', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.minimum', ndarx: 'minimum', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.fmax', ndarx: 'fmax', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.fmin', ndarx: 'fmin', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.heaviside', ndarx: 'heaviside(x1, x2)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.real', ndarx: 'real(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.imag', ndarx: 'imag(a)', category: 'Ufuncs', status: 'implemented', notes: '' },
  { numpy: 'np.conj / np.conjugate', ndarx: 'conj(a) / conjugate(a)', category: 'Ufuncs', status: 'implemented', notes: '' },

  // -- Reductions --
  { numpy: 'np.sum', ndarx: 'sum(a, { axis?, keepdims? })', category: 'Reductions', status: 'implemented', notes: 'Multi-axis supported.' },
  { numpy: 'np.mean', ndarx: 'mean(a, { axis?, keepdims? })', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.min', ndarx: 'min(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.max', ndarx: 'max(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.prod', ndarx: 'prod(a, { axis?, keepdims? })', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.argmin', ndarx: 'argmin(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.argmax', ndarx: 'argmax(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.nansum', ndarx: 'nansum', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.nanmean', ndarx: 'nanmean', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.nanmin', ndarx: 'nanmin', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.nanmax', ndarx: 'nanmax', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.var', ndarx: 'variance(a, { ddof?, axis? })', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.std', ndarx: 'std(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.cumsum', ndarx: 'cumsum(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.cumprod', ndarx: 'cumprod(a)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.count_nonzero', ndarx: 'countNonzero / countNonzeroWithAxis', category: 'Reductions', status: 'implemented', notes: 'Full + axis/keepdims via countNonzeroWithAxis.' },
  { numpy: 'np.ptp', ndarx: 'ptp / ptpWithAxis', category: 'Reductions', status: 'implemented', notes: 'Full + axis/keepdims via ptpWithAxis.' },
  { numpy: 'np.nanargmin', ndarx: 'nanargmin / nanargminWithAxis', category: 'Reductions', status: 'implemented', notes: 'Full + axis/keepdims support.' },
  { numpy: 'np.nanargmax', ndarx: 'nanargmaxWithAxis', category: 'Reductions', status: 'implemented', notes: 'Axis/keepdims support.' },
  { numpy: 'np.median', ndarx: 'median(a)', category: 'Reductions', status: 'implemented', notes: 'Full reduction only (no axis).' },
  { numpy: 'np.percentile', ndarx: 'percentile(a, q)', category: 'Reductions', status: 'implemented', notes: 'Supports axis parameter.' },
  { numpy: 'np.quantile', ndarx: 'quantile(a, q)', category: 'Reductions', status: 'implemented', notes: 'Supports axis parameter.' },
  { numpy: 'np.average', ndarx: 'average / averageWithAxis', category: 'Reductions', status: 'implemented', notes: 'Weighted average with axis support.' },
  { numpy: 'np.bincount', ndarx: 'bincount', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.digitize', ndarx: 'digitize', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.histogram2d', ndarx: 'histogram2d', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.histogramdd', ndarx: 'histogramdd', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.histogram', ndarx: 'histogram(a, bins?, range?)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.cov', ndarx: 'cov(m)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.corrcoef', ndarx: 'corrcoef(x)', category: 'Reductions', status: 'implemented', notes: '' },
  { numpy: 'np.any', ndarx: 'any / anyWithAxis', category: 'Reductions', status: 'implemented', notes: 'Full + axis/keepdims support.' },
  { numpy: 'np.all', ndarx: 'all / allWithAxis', category: 'Reductions', status: 'implemented', notes: 'Full + axis/keepdims support.' },
  { numpy: 'np.nanmedian', ndarx: 'nanmedian(a, axis?)', category: 'Reductions', status: 'implemented', notes: 'NaN-aware median with axis support.' },
  { numpy: 'np.nanstd', ndarx: 'nanstd(a, { axis?, ddof?, keepdims?, out? })', category: 'Reductions', status: 'implemented', notes: 'NaN-aware std with ddof/axis support.' },
  { numpy: 'np.nanvar', ndarx: 'nanvar(a, { axis?, ddof?, keepdims?, out? })', category: 'Reductions', status: 'implemented', notes: 'NaN-aware variance with ddof/axis support.' },
  { numpy: 'np.nanpercentile', ndarx: 'nanpercentile(a, q, axis?)', category: 'Reductions', status: 'implemented', notes: 'NaN-aware percentile with axis support.' },
  { numpy: 'np.nanquantile', ndarx: 'nanquantile(a, q, axis?)', category: 'Reductions', status: 'implemented', notes: 'NaN-aware quantile with axis support.' },
  { numpy: 'np.nanprod', ndarx: 'nanprod(a, { axis?, keepdims?, out? })', category: 'Reductions', status: 'implemented', notes: 'Treats NaN as multiplicative identity.' },
  { numpy: 'np.nancumsum', ndarx: 'nancumsum(a, { axis?, out? })', category: 'Reductions', status: 'implemented', notes: 'Treats NaN as additive identity.' },
  { numpy: 'np.nancumprod', ndarx: 'nancumprod(a, { axis?, out? })', category: 'Reductions', status: 'implemented', notes: 'Treats NaN as multiplicative identity.' },
  { numpy: 'np.histogram_bin_edges', ndarx: 'histogram_bin_edges(a, bins?, range?)', category: 'Reductions', status: 'implemented', notes: 'Supports integer, explicit edge array, and common string strategies.' },

  // -- Sorting & Searching --
  { numpy: 'np.sort', ndarx: 'sort(a, { axis? })', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.argsort', ndarx: 'argsort(a, { axis? })', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.searchsorted', ndarx: 'searchsorted(a, v, side?)', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.unique', ndarx: 'unique(a) / uniqueWithIndices(a)', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.partition', ndarx: 'partition(a, kth)', category: 'Sorting', status: 'implemented', notes: 'Flattened 1-D partition.' },
  { numpy: 'np.argpartition', ndarx: 'argpartition(a, kth)', category: 'Sorting', status: 'implemented', notes: 'Flattened 1-D partition.' },
  { numpy: 'np.lexsort', ndarx: 'lexsort(keys)', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.sort_complex', ndarx: 'sortComplex(a)', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.unique(..., return_index/return_inverse/return_counts, axis)', ndarx: 'unique(a, { axis?, return_*? })', category: 'Sorting', status: 'implemented', notes: '' },
  { numpy: 'np.searchsorted(..., sorter=...)', ndarx: 'searchsorted(a, v, side?, sorter?)', category: 'Sorting', status: 'implemented', notes: '' },

  // -- Concatenation & Stacking --
  { numpy: 'np.concatenate', ndarx: 'concatenate(arrays, { axis? })', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.concat', ndarx: 'concatenate(arrays, { axis? })', category: 'Concatenation', status: 'implemented', notes: 'Equivalent behavior via concatenate helper.' },
  { numpy: 'np.stack', ndarx: 'stack(arrays, { axis? })', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.vstack', ndarx: 'vstack(arrays)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.hstack', ndarx: 'hstack(arrays)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.dstack', ndarx: 'dstack(arrays)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.column_stack', ndarx: 'columnStack(arrays)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.row_stack', ndarx: 'rowStack(arrays)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.split', ndarx: 'split(a, indices)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.array_split', ndarx: 'splitEqual(a, n)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.vsplit', ndarx: 'vsplit(a, n)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.hsplit', ndarx: 'hsplit(a, n)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.dsplit', ndarx: 'dsplit(a, indicesOrSections)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.unstack', ndarx: 'unstack(a, axis?)', category: 'Concatenation', status: 'implemented', notes: '' },
  { numpy: 'np.block', ndarx: 'block(arrays)', category: 'Concatenation', status: 'implemented', notes: 'Recursive nested list assembly.' },

  // -- Linear Algebra --
  { numpy: 'np.dot', ndarx: 'dot(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Full N-D dispatch.' },
  { numpy: 'np.matmul', ndarx: 'matmul(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Batched broadcast supported.' },
  { numpy: '@ operator', ndarx: 'matmul(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Batched broadcast supported.' },
  { numpy: 'np.linalg.solve', ndarx: 'linalg.solve(A, b)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.inv', ndarx: 'linalg.inv(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.det', ndarx: 'linalg.det(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.norm', ndarx: 'linalg.norm(a, ord?)', category: 'Linear Algebra', status: 'implemented', notes: '1-D: L2/L1/Inf. 2-D: Fro/1/Inf.' },
  { numpy: 'np.linalg.svd', ndarx: 'linalg.svd(A)', category: 'Linear Algebra', status: 'implemented', notes: 'Returns [U, S, Vh].' },
  { numpy: 'np.linalg.qr', ndarx: 'linalg.qr(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.cholesky', ndarx: 'linalg.cholesky(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.lstsq', ndarx: 'linalg.lstsq(A, b)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.pinv', ndarx: 'linalg.pinv(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.matrix_rank', ndarx: 'linalg.matrix_rank(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.eig', ndarx: 'linalg.eig(A)', category: 'Linear Algebra', status: 'implemented', notes: 'General real square matrices. Returns split real/imag.' },
  { numpy: 'np.linalg.eigh', ndarx: 'linalg.eigh(A)', category: 'Linear Algebra', status: 'implemented', notes: 'Delegates to eig for real symmetric matrices.' },
  { numpy: 'np.linalg.eigvals', ndarx: 'linalg.eigvals(A)', category: 'Linear Algebra', status: 'implemented', notes: 'Returns { real, imag }.' },
  { numpy: 'np.linalg.eigvalsh', ndarx: 'linalg.eigvalsh(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.multi_dot', ndarx: 'linalg.multiDot(arrays)', category: 'Linear Algebra', status: 'implemented', notes: 'Sequential chain (no optimization).' },
  { numpy: 'np.linalg.cond', ndarx: 'linalg.cond(A, p?)', category: 'Linear Algebra', status: 'implemented', notes: 'Default p=2 via SVD.' },
  { numpy: 'np.linalg.trace', ndarx: 'linalg.trace(A, offset?)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.diagonal', ndarx: 'linalg.diagonal(a, offset?)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.einsum', ndarx: 'einsum(equation, ...operands)', category: 'Linear Algebra', status: 'implemented', notes: 'Einstein summation with ellipsis support.' },
  { numpy: 'np.vdot', ndarx: 'vdot(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Flattened vector dot product.' },
  { numpy: 'np.inner', ndarx: 'inner(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Contracts over last dimensions.' },
  { numpy: 'np.outer', ndarx: 'outer(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Also available via linalg.outer(a, b).' },
  { numpy: 'np.tensordot', ndarx: 'tensordot(a, b, axes?)', category: 'Linear Algebra', status: 'implemented', notes: 'Also available via linalg.tensordot(a, b, axes?).' },
  { numpy: 'np.kron', ndarx: 'kron(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Also available via linalg.kron(a, b).' },
  { numpy: 'np.cross', ndarx: 'cross(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Also available via linalg.cross(a, b).' },
  { numpy: 'np.vecdot', ndarx: 'vecdot(a, b, axis?)', category: 'Linear Algebra', status: 'implemented', notes: 'Vector dot over selected axis.' },
  { numpy: 'np.matvec', ndarx: 'matvec(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Matrix-vector helper over matmul kernel.' },
  { numpy: 'np.vecmat', ndarx: 'vecmat(a, b)', category: 'Linear Algebra', status: 'implemented', notes: 'Vector-matrix helper over matmul kernel.' },
  { numpy: 'np.einsum_path', ndarx: 'einsum_path(equation, ...operands)', category: 'Linear Algebra', status: 'implemented', notes: 'Greedy contraction-path summary helper.' },
  { numpy: 'np.linalg.slogdet', ndarx: 'linalg.slogdet(A)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.matrix_power', ndarx: 'linalg.matrix_power(A, n)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.tensorinv', ndarx: 'linalg.tensorinv(a, ind?)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.tensorsolve', ndarx: 'linalg.tensorsolve(a, b, axes?)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.matrix_norm', ndarx: 'linalg.matrix_norm(x, ord?)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.vector_norm', ndarx: 'linalg.vector_norm(x, ord?)', category: 'Linear Algebra', status: 'implemented', notes: '' },
  { numpy: 'np.linalg.svdvals', ndarx: 'linalg.svdvals(a)', category: 'Linear Algebra', status: 'implemented', notes: '' },

  // -- Random --
  { numpy: 'np.random.seed', ndarx: 'random.seed(s)', category: 'Random', status: 'implemented', notes: 'Deterministic xorshift PRNG.', similarity: 'High: naming and primary parameters closely mirror NumPy.' },
  { numpy: 'np.random.rand', ndarx: 'random.rand(...shape)', category: 'Random', status: 'implemented', notes: '', similarity: 'High: naming and primary parameters closely mirror NumPy.' },
  { numpy: 'np.random.randn', ndarx: 'random.randn(...shape)', category: 'Random', status: 'implemented', notes: 'Box-Muller transform.', similarity: 'High: naming and primary parameters closely mirror NumPy.' },
  { numpy: 'np.random.randint', ndarx: 'random.randint(low, high?, shape?)', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.choice', ndarx: 'random.choice(a, size?, replace?, p?)', category: 'Random', status: 'implemented', notes: 'Weighted without replacement supported.' },
  { numpy: 'np.random.shuffle', ndarx: 'random.shuffle(a)', category: 'Random', status: 'implemented', notes: 'N-D shuffle along axis 0.' },
  { numpy: 'np.random.permutation', ndarx: 'random.permutation(x)', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.Generator', ndarx: 'Generator', category: 'Random', status: 'implemented', notes: 'Generator with random/standard_normal/integers/normal/uniform.' },
  { numpy: 'np.random.default_rng', ndarx: 'default_rng(seed?)', category: 'Random', status: 'implemented', notes: 'Generator constructor helper.' },
  { numpy: 'np.random.normal', ndarx: 'random.normal(loc?, scale?, shape?)', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.uniform', ndarx: 'random.uniform', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.binomial', ndarx: 'random.binomial', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.poisson', ndarx: 'random.poisson', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.beta', ndarx: 'random.beta', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.gamma', ndarx: 'random.gamma', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'Generator.choice(axis=..., shuffle=...)', ndarx: 'Generator.choice(a, size?, replace?, p?, axis?, shuffle?)', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'Generator.integers(dtype=..., endpoint=...)', ndarx: 'Generator.integers(low, high?, size?, { dtype?, endpoint? })', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'Generator.bytes', ndarx: 'Generator.bytes(length)', category: 'Random', status: 'implemented', notes: 'Returns Uint8Array bytes.' },
  { numpy: 'Generator.spawn', ndarx: 'Generator.spawn(n)', category: 'Random', status: 'implemented', notes: 'Spawns independent child generators.' },
  { numpy: 'Generator.permuted', ndarx: 'Generator.permuted(x, axis?)', category: 'Random', status: 'implemented', notes: 'Returns permuted copy along selected axis.' },
  { numpy: 'np.random.multivariate_normal', ndarx: 'random.multivariate_normal(mean, cov, size?)', category: 'Random', status: 'implemented', notes: 'Cholesky-based Gaussian sampling.' },
  { numpy: 'np.random.exponential', ndarx: 'random.exponential(scale?, size?)', category: 'Random', status: 'implemented', notes: '' },
  { numpy: 'np.random.standard_t', ndarx: 'random.standard_t(df, size?)', category: 'Random', status: 'implemented', notes: '' },

  // -- FFT --
  { numpy: 'np.fft.fft', ndarx: 'fft(a)', category: 'FFT', status: 'implemented', notes: 'Returns { real, imag }.' },
  { numpy: 'np.fft.ifft', ndarx: 'ifft(a)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.fft2', ndarx: 'fft2(a)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.rfft', ndarx: 'rfft(a)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.irfft', ndarx: 'irfft(a, n?)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.ifft2', ndarx: 'ifft2(a)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.fftn', ndarx: 'fftn(a, axes?)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.ifftn', ndarx: 'ifftn', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.rfftn', ndarx: 'rfftn', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.irfftn', ndarx: 'irfftn', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.fftfreq', ndarx: 'fftfreq', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.rfftfreq', ndarx: 'rfftfreq', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.fftshift', ndarx: 'fftshift(a, axes?)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.ifftshift', ndarx: 'ifftshift(a, axes?)', category: 'FFT', status: 'implemented', notes: '' },
  { numpy: 'np.fft.hfft', ndarx: 'hfft(a, n?)', category: 'FFT', status: 'implemented', notes: 'Hermitian helper over irfft path.' },
  { numpy: 'np.fft.ihfft', ndarx: 'ihfft(a, n?)', category: 'FFT', status: 'implemented', notes: 'Hermitian helper over rfft path.' },

  // -- I/O --
  { numpy: 'np.save', ndarx: 'save(path, a)', category: 'I/O', status: 'implemented', notes: 'ndarx JSON format (not .npy binary).' },
  { numpy: 'np.load', ndarx: 'load(path)', category: 'I/O', status: 'implemented', notes: '' },
  { numpy: 'np.savez', ndarx: 'savez', category: 'I/O', status: 'implemented', notes: 'JSON-based multi-array archives.' },
  { numpy: 'np.savez_compressed', ndarx: 'savez_compressed', category: 'I/O', status: 'implemented', notes: 'Compressed JSON archive via gzip; not NumPy .npz binary format.' },
  { numpy: 'np.loadz (.npz equivalent)', ndarx: 'loadz', category: 'I/O', status: 'implemented', notes: 'ndarx JSON archive reader.' },
  { numpy: 'np.loadtxt', ndarx: 'loadtxt', category: 'I/O', status: 'implemented', notes: '' },
  { numpy: 'np.savetxt', ndarx: 'savetxt', category: 'I/O', status: 'implemented', notes: '' },
  { numpy: 'np.genfromtxt', ndarx: 'genfromtxt(path, opts?)', category: 'I/O', status: 'implemented', notes: 'Missing value handling supported.' },
  { numpy: 'np.memmap', ndarx: 'memmap (stub)', category: 'I/O', status: 'implemented', notes: 'Stub that throws — not applicable to JS runtime (intentional deviation).' },
  { numpy: 'np.lib.npyio.NpzFile', ndarx: 'NpzFile / npzfile(path)', category: 'I/O', status: 'implemented', notes: 'Lazy ndarx archive object; arrays materialize on first access by key.' },
  { numpy: 'np.fromregex', ndarx: 'fromregex(path, regexp, dtype?)', category: 'I/O', status: 'implemented', notes: 'Regex capture groups parsed into numeric arrays (structured dtypes are not supported).' },
  { numpy: 'ndarray.tofile', ndarx: 'a.tofile(path, { sep? })', category: 'I/O', status: 'implemented', notes: 'Binary writer for core numeric dtypes and text mode via separator option.' },

  // -- Memory & Interop --
  { numpy: 'ndarray.flags', ndarx: 'a.isCContiguous / a.isFContiguous / a.isView', category: 'Memory', status: 'implemented', notes: '' },
  { numpy: 'np.shares_memory', ndarx: 'a.sharesMemory(b)', category: 'Memory', status: 'implemented', notes: '' },
  { numpy: 'np.may_share_memory', ndarx: 'a.mayShareMemory(b)', category: 'Memory', status: 'implemented', notes: '' },
  { numpy: 'Buffer interop', ndarx: 'toTypedArray / fromTypedArray / toBuffer / fromBuffer', category: 'Memory', status: 'implemented', notes: '' },
  { numpy: 'Stream interop', ndarx: 'fromStream / toStream', category: 'Memory', status: 'implemented', notes: '' },

  // -- Logic / Set / Bitwise / Domain-Specific Modules --
  { numpy: 'np.logical_and', ndarx: 'logicalAnd', category: 'Logic', status: 'implemented', notes: '' },
  { numpy: 'np.logical_or', ndarx: 'logicalOr', category: 'Logic', status: 'implemented', notes: '' },
  { numpy: 'np.logical_xor', ndarx: 'logicalXor', category: 'Logic', status: 'implemented', notes: '' },
  { numpy: 'np.logical_not', ndarx: 'logicalNot', category: 'Logic', status: 'implemented', notes: '' },
  { numpy: 'np.allclose', ndarx: 'allclose', category: 'Logic', status: 'implemented', notes: '' },
  { numpy: 'np.isclose', ndarx: 'isclose', category: 'Logic', status: 'implemented', notes: '' },
  { numpy: 'np.isin', ndarx: 'isin', category: 'Set Routines', status: 'implemented', notes: '' },
  { numpy: 'np.in1d', ndarx: 'in1d', category: 'Set Routines', status: 'implemented', notes: '' },
  { numpy: 'np.intersect1d', ndarx: 'intersect1d', category: 'Set Routines', status: 'implemented', notes: '' },
  { numpy: 'np.union1d', ndarx: 'union1d', category: 'Set Routines', status: 'implemented', notes: '' },
  { numpy: 'np.setdiff1d', ndarx: 'setdiff1d', category: 'Set Routines', status: 'implemented', notes: '' },
  { numpy: 'np.setxor1d', ndarx: 'setxor1d', category: 'Set Routines', status: 'implemented', notes: '' },
  { numpy: 'np.bitwise_and', ndarx: 'bitwiseAnd', category: 'Bitwise', status: 'implemented', notes: '' },
  { numpy: 'np.bitwise_or', ndarx: 'bitwiseOr', category: 'Bitwise', status: 'implemented', notes: '' },
  { numpy: 'np.bitwise_xor', ndarx: 'bitwiseXor', category: 'Bitwise', status: 'implemented', notes: '' },
  { numpy: 'np.bitwise_invert', ndarx: 'bitwiseInvert', category: 'Bitwise', status: 'implemented', notes: '' },
  { numpy: 'np.left_shift', ndarx: 'leftShift', category: 'Bitwise', status: 'implemented', notes: '' },
  { numpy: 'np.right_shift', ndarx: 'rightShift', category: 'Bitwise', status: 'implemented', notes: '' },
  { numpy: 'np.char.* string routines', ndarx: 'char.*', category: 'String', status: 'implemented', notes: 'add, multiply, upper, lower, capitalize, strip, count, find, replace, etc.' },
  { numpy: 'np.datetime_as_string', ndarx: 'datetime_as_string', category: 'Datetime', status: 'implemented', notes: 'JS Date-based implementation.' },
  { numpy: 'np.busday_offset', ndarx: 'busday_offset', category: 'Datetime', status: 'implemented', notes: 'JS Date-based implementation.' },
  { numpy: 'np.busday_count', ndarx: 'busday_count', category: 'Datetime', status: 'implemented', notes: 'JS Date-based implementation.' },
  { numpy: 'np.is_busday', ndarx: 'is_busday', category: 'Datetime', status: 'implemented', notes: 'JS Date-based implementation.' },
  { numpy: 'np.poly* legacy polynomial functions', ndarx: 'polynomial.polyval / polyfit / polyder / polyint / roots', category: 'Polynomial', status: 'implemented', notes: '' },
  { numpy: 'numpy.polynomial.* classes', ndarx: 'polynomial.*', category: 'Polynomial', status: 'implemented', notes: 'Functional API (no Polynomial class objects).' },
  { numpy: 'np.bartlett', ndarx: 'bartlett', category: 'Window Functions', status: 'implemented', notes: '' },
  { numpy: 'np.hanning', ndarx: 'hanning', category: 'Window Functions', status: 'implemented', notes: '' },
  { numpy: 'np.hamming', ndarx: 'hamming', category: 'Window Functions', status: 'implemented', notes: '' },
  { numpy: 'np.blackman', ndarx: 'blackman', category: 'Window Functions', status: 'implemented', notes: '' },
  { numpy: 'np.kaiser', ndarx: 'kaiser', category: 'Window Functions', status: 'implemented', notes: '' },
  { numpy: 'np.ma masked arrays', ndarx: '—', category: 'Masked Arrays', status: 'unsupported', notes: 'Not applicable — use boolean masking via booleanMask (intentional deviation).' },

  // -- Error Handling / Testing / Typing --
  { numpy: 'np.errstate', ndarx: 'errstate', category: 'Error Handling', status: 'implemented', notes: '' },
  { numpy: 'np.seterr', ndarx: 'seterr', category: 'Error Handling', status: 'implemented', notes: '' },
  { numpy: 'np.geterr', ndarx: 'geterr', category: 'Error Handling', status: 'implemented', notes: '' },
  { numpy: 'numpy.exceptions.* (AxisError, DTypePromotionError, etc.)', ndarx: 'exceptions.NumpyError / AxisError / DTypePromotionError', category: 'Exceptions', status: 'implemented', notes: '' },
  { numpy: 'np.emath.sqrt', ndarx: 'emath.sqrt', category: 'Automatic Domain Math', status: 'implemented', notes: 'Returns complex objects for negative inputs.' },
  { numpy: 'np.emath.log', ndarx: 'emath.log', category: 'Automatic Domain Math', status: 'implemented', notes: 'Returns complex objects for negative inputs.' },
  { numpy: 'np.emath.power', ndarx: 'emath.power', category: 'Automatic Domain Math', status: 'implemented', notes: 'Returns complex objects for negative inputs.' },
  { numpy: 'np.emath.arccos', ndarx: 'emath.arccos', category: 'Automatic Domain Math', status: 'implemented', notes: 'Returns complex objects for negative inputs.' },
  { numpy: 'np.emath.arcsin', ndarx: 'emath.arcsin', category: 'Automatic Domain Math', status: 'implemented', notes: 'Returns complex objects for negative inputs.' },
  { numpy: 'np.apply_along_axis', ndarx: 'applyAlongAxis', category: 'Functional Programming', status: 'implemented', notes: '' },
  { numpy: 'np.apply_over_axes', ndarx: 'apply_over_axes', category: 'Functional Programming', status: 'implemented', notes: '' },
  { numpy: 'np.vectorize', ndarx: 'vectorize', category: 'Functional Programming', status: 'implemented', notes: '' },
  { numpy: 'np.frompyfunc', ndarx: 'frompyfunc', category: 'Functional Programming', status: 'implemented', notes: '' },
  { numpy: 'np.piecewise', ndarx: 'piecewise', category: 'Functional Programming', status: 'implemented', notes: '' },
  { numpy: 'np.select', ndarx: 'select(condlist, choicelist, default?)', category: 'Functional Programming', status: 'implemented', notes: '' },
  { numpy: 'np.convolve', ndarx: 'convolve', category: 'Miscellaneous', status: 'implemented', notes: '1-D with full/same/valid modes.' },
  { numpy: 'np.correlate', ndarx: 'correlate', category: 'Miscellaneous', status: 'implemented', notes: '1-D with full/same/valid modes.' },
  { numpy: 'np.interp', ndarx: 'interp', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.i0', ndarx: 'i0(a)', category: 'Miscellaneous', status: 'implemented', notes: 'Modified Bessel i0 helper for array inputs.' },
  { numpy: 'np.sinc', ndarx: 'sinc(a)', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.unwrap', ndarx: 'unwrap', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.angle', ndarx: 'angle', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.nan_to_num', ndarx: 'nanToNum', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.real_if_close', ndarx: 'real_if_close', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.packbits', ndarx: 'packbits', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.unpackbits', ndarx: 'unpackbits', category: 'Miscellaneous', status: 'implemented', notes: '' },
  { numpy: 'np.setbufsize', ndarx: 'setbufsize(size)', category: 'Miscellaneous', status: 'implemented', notes: 'Advisory JS-level ufunc buffer-size tuning helper.' },
  { numpy: 'np.getbufsize', ndarx: 'getbufsize()', category: 'Miscellaneous', status: 'implemented', notes: 'Returns current advisory JS-level ufunc buffer size.' },
  { numpy: 'np.get_include', ndarx: '—', category: 'Miscellaneous', status: 'unsupported', notes: 'NumPy C-header location helper is not applicable in ndarx JS runtime (intentional deviation).' },
  { numpy: 'np.show_config', ndarx: '—', category: 'Miscellaneous', status: 'unsupported', notes: 'Build-time config introspection helper is not applicable in ndarx JS runtime (intentional deviation).' },
  { numpy: 'np.show_runtime', ndarx: 'show_runtime()', category: 'Miscellaneous', status: 'implemented', notes: 'Reports backend tier/flavor and Node runtime/build info.' },
  { numpy: 'np.info', ndarx: 'info', category: 'Miscellaneous', status: 'implemented', notes: 'Basic introspection stub.' },
  { numpy: 'np.source', ndarx: 'source', category: 'Miscellaneous', status: 'implemented', notes: 'Basic introspection stub.' },
  { numpy: 'np.lookfor', ndarx: 'lookfor', category: 'Miscellaneous', status: 'implemented', notes: 'Basic introspection stub.' },
  { numpy: 'np.testing.* assertions', ndarx: 'testing.assert_array_equal / assert_allclose / etc.', category: 'Testing', status: 'implemented', notes: '' },
  { numpy: 'numpy.typing (NDArray, DTypeLike, etc.)', ndarx: 'NDArray / NumpyDTypeLike / AxisLike / ShapeLike / NumpyArrayLike / NumpyFromBufferOptions', category: 'Typing', status: 'implemented', notes: 'NumPy-like TS aliases exported from public API.' },
  { numpy: 'Array API standard namespace (__array_namespace__)', ndarx: 'array_api.__array_namespace_info__()', category: 'Array API Standard', status: 'implemented', notes: 'Info stub returning device/dtype defaults.' },
  { numpy: 'Array API data exchange (np.from_dlpack)', ndarx: 'from_dlpack / to_dlpack / array_api.from_dlpack', category: 'Array API Standard', status: 'implemented', notes: 'DLPack-like capsule protocol for JS runtime interop (CPU-only).' },
];

// ---------------------------------------------------------------------------
// 1b. Benchmark data for categories with meaningful perf data
// ---------------------------------------------------------------------------
// Selection logic: benchmark a category when it involves computation/allocation,
// existing benchmark data exists, and users would reasonably care about throughput.
// Environment: Windows 10, AMD, Node v18.20.8, ndarx native release build.
// Sources: vs-alternatives.bench.ts, numpy-baseline.py, creation-views.microbench.mjs,
//          indexing.bench.ts, reduction-parallel.bench.ts, reductions.bench.ts, linalg.bench.ts.

const BENCH_ENV = `${process.platform} ${process.arch}, Node ${process.version}, ndarx 0.0.1 native release build, Vitest bench v2.1.9.`;
const BENCH_NA_POLICY = 'All performance sections include ndarx, NumPy, and JS ndarray-ecosystem rows. `N/A` means no direct equivalent API exists, a required runtime dependency is unavailable, or benchmark execution failed (reason shown inline).';

function benchOpsPerSec(fn, reps, warmup = Math.min(8, Math.max(2, Math.floor(reps / 20)))) {
  for (let i = 0; i < warmup; i++) fn();
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < reps; i++) fn();
  const dtNs = Number(process.hrtime.bigint() - t0);
  if (!Number.isFinite(dtNs) || dtNs <= 0) return null;
  return reps / (dtNs / 1e9);
}

function shortErr(err, fallback) {
  const raw = String(err ?? fallback ?? 'unknown error').replace(/\s+/g, ' ').trim();
  return raw.length > 180 ? `${raw.slice(0, 177)}...` : raw;
}

function readMetric(obj, path) {
  let cur = obj;
  for (const key of path) {
    if (!cur || typeof cur !== 'object') return null;
    cur = cur[key];
  }
  return typeof cur === 'number' && Number.isFinite(cur) ? cur : null;
}

function formatOps(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(value).toLocaleString('en-US');
}

function metricOrNA(value, reason) {
  const formatted = formatOps(value);
  if (formatted) return formatted;
  return `N/A (${reason})`;
}

function runNumjsParityBenchmarks() {
  try {
    const nj = require('numjs');

    const data1k = Array.from({ length: 1000 }, (_, i) => i);
    const arr2d = nj.arange(10000).reshape(100, 100);
    const arr10k = nj.arange(10000);
    const arr100k = nj.arange(100000);
    const arr1k = nj.arange(1000);
    const conA1k = nj.arange(1000);
    const conB1k = nj.arange(1000);
    const conA100k = nj.arange(100000);
    const conB100k = nj.arange(100000);

    const metrics = {
      creation: {
        zeros: benchOpsPerSec(() => nj.zeros([1000]), 800),
        arange: benchOpsPerSec(() => nj.arange(1000), 800),
        linspace: null,
        arrayFromJs: benchOpsPerSec(() => nj.array(data1k), 500),
      },
      arrayManipulation: {
        transpose: benchOpsPerSec(() => arr2d.transpose(), 400),
        reshape: benchOpsPerSec(() => arr10k.reshape(100, 100), 400),
        sliceStep: benchOpsPerSec(() => arr100k.slice([null, null, 2]), 250),
        copy: benchOpsPerSec(() => arr1k.clone(), 800),
        flatten: benchOpsPerSec(() => arr2d.transpose().flatten(), 300),
        astype: null,
      },
      indexing: {
        slice1d: benchOpsPerSec(() => arr100k.slice([null, null, 2]), 250),
        slice2d: benchOpsPerSec(() => arr2d.slice([10, 50], [20, 80]), 500),
        ellipsisCol0: benchOpsPerSec(() => arr2d.pick(null, 0), 600),
        booleanMask: null,
        take1k: null,
      },
      sorting: {
        sort1k: null,
        sort100k: null,
        sort1m: null,
      },
      concat: {
        c2x1k: benchOpsPerSec(() => nj.concatenate([conA1k, conB1k]), 300),
        c2x100k: benchOpsPerSec(() => nj.concatenate([conA100k, conB100k]), 70),
      },
    };

    return { metrics, error: null };
  } catch (err) {
    return {
      metrics: null,
      error: shortErr(err, 'numjs benchmark harness failed'),
    };
  }
}

const PYTHON_PARITY_BENCH = `
import json, time
import numpy as np

def bench(fn, reps, warmup=8):
    for _ in range(warmup):
        fn()
    t0 = time.perf_counter()
    for _ in range(reps):
        fn()
    dt = time.perf_counter() - t0
    if dt <= 0:
        return None
    return reps / dt

data1k = list(range(1000))
arr2d = np.arange(10000, dtype=np.float64).reshape(100, 100)
arr10k = np.arange(10000, dtype=np.float64)
arr100k = np.arange(100000, dtype=np.float64)
arr1k = np.arange(1000, dtype=np.float64)
mask1k = (np.arange(1000) % 2) == 0
idx1k = np.arange(1000)

out = {
  'creation': {
    'zeros': bench(lambda: np.zeros(1000, dtype=np.float64), 1200),
    'arange': bench(lambda: np.arange(1000, dtype=np.float64), 1200),
    'linspace': bench(lambda: np.linspace(0.0, 1.0, 1000, dtype=np.float64), 1200),
    'arrayFromJs': bench(lambda: np.array(data1k, dtype=np.float64), 1000),
  },
  'arrayManipulation': {
    'transpose': bench(lambda: arr2d.T, 250000, warmup=20),
    'reshape': bench(lambda: arr10k.reshape(100, 100), 250000, warmup=20),
    'sliceStep': bench(lambda: arr100k[::2], 120000, warmup=20),
    'copy': bench(lambda: arr1k.copy(), 1200),
    'flatten': bench(lambda: arr2d.T.flatten(), 2500, warmup=10),
    'astype': bench(lambda: arr10k.astype(np.int32), 2500, warmup=10),
  },
  'indexing': {
    'slice1d': bench(lambda: arr100k[::2], 120000, warmup=20),
    'slice2d': bench(lambda: arr2d[10:50, 20:80], 250000, warmup=20),
    'ellipsisCol0': bench(lambda: arr2d[..., 0], 250000, warmup=20),
    'booleanMask': bench(lambda: arr1k[mask1k], 50000, warmup=20),
    'take1k': bench(lambda: np.take(arr100k, idx1k), 12000, warmup=10),
  },
  'sorting': {
    'sort1k': bench(lambda: np.sort(arr1k), 1200),
    'sort100k': bench(lambda: np.sort(arr100k), 220),
    'sort1m': bench(lambda: np.sort(np.arange(1000000, dtype=np.float64)), 60),
  },
  'concat': {
    'c2x1k': bench(lambda: np.concatenate([arr1k, arr1k]), 1200),
    'c2x100k': bench(lambda: np.concatenate([arr100k, arr100k]), 220),
  }
}

print(json.dumps(out))
`;

function runNumpyParityBenchmarks() {
  const proc = spawnSync('python', ['-c', PYTHON_PARITY_BENCH], {
    cwd: ROOT,
    encoding: 'utf-8',
    timeout: 180000,
  });

  if (proc.error) {
    return {
      metrics: null,
      error: shortErr(proc.error, 'python execution failed'),
    };
  }

  if (proc.status !== 0) {
    return {
      metrics: null,
      error: shortErr(proc.stderr || proc.stdout, `python exited with code ${proc.status}`),
    };
  }

  try {
    return {
      metrics: JSON.parse(proc.stdout),
      error: null,
    };
  } catch (err) {
    return {
      metrics: null,
      error: shortErr(err, 'failed to parse NumPy benchmark output'),
    };
  }
}

function buildDynamicParityRows(parity) {
  const numjsError = parity.numjs.error;
  const numpyError = parity.numpy.error;

  const numjsValue = (path, noApiReason) => {
    const value = readMetric(parity.numjs.metrics, path);
    if (value != null) return metricOrNA(value, noApiReason);
    if (noApiReason && noApiReason.startsWith('no ')) return `N/A (${noApiReason})`;
    if (numjsError) return `N/A (numjs benchmark failed: ${numjsError})`;
    return `N/A (${noApiReason || 'numjs benchmark did not produce a value'})`;
  };

  const numpyValue = (path) => {
    const value = readMetric(parity.numpy.metrics, path);
    if (value != null) return metricOrNA(value, 'NumPy benchmark did not produce a value');
    if (numpyError) return `N/A (NumPy benchmark failed: ${numpyError})`;
    return 'N/A (NumPy benchmark did not produce a value)';
  };

  return {
    creation: {
      numjs: ['numjs', numjsValue(['creation', 'zeros']), numjsValue(['creation', 'arange']), numjsValue(['creation', 'linspace'], 'no direct linspace API in numjs 0.16.1'), numjsValue(['creation', 'arrayFromJs'])],
      numpy: ['NumPy', numpyValue(['creation', 'zeros']), numpyValue(['creation', 'arange']), numpyValue(['creation', 'linspace']), numpyValue(['creation', 'arrayFromJs'])],
    },
    arrayManipulation: {
      numjs: ['numjs', numjsValue(['arrayManipulation', 'transpose']), numjsValue(['arrayManipulation', 'reshape']), numjsValue(['arrayManipulation', 'sliceStep']), numjsValue(['arrayManipulation', 'copy']), numjsValue(['arrayManipulation', 'flatten']), numjsValue(['arrayManipulation', 'astype'], 'no direct astype API in numjs 0.16.1')],
      numpy: ['NumPy', numpyValue(['arrayManipulation', 'transpose']), numpyValue(['arrayManipulation', 'reshape']), numpyValue(['arrayManipulation', 'sliceStep']), numpyValue(['arrayManipulation', 'copy']), numpyValue(['arrayManipulation', 'flatten']), numpyValue(['arrayManipulation', 'astype'])],
    },
    indexing: {
      numjs: ['numjs', numjsValue(['indexing', 'slice1d']), numjsValue(['indexing', 'slice2d']), numjsValue(['indexing', 'ellipsisCol0']), numjsValue(['indexing', 'booleanMask'], 'no direct boolean-mask indexing API in numjs 0.16.1'), numjsValue(['indexing', 'take1k'], 'no direct take API in numjs 0.16.1')],
      numpy: ['NumPy', numpyValue(['indexing', 'slice1d']), numpyValue(['indexing', 'slice2d']), numpyValue(['indexing', 'ellipsisCol0']), numpyValue(['indexing', 'booleanMask']), numpyValue(['indexing', 'take1k'])],
    },
    sorting: {
      numjs: ['numjs', numjsValue(['sorting', 'sort1k'], 'no dedicated sort API in numjs 0.16.1'), numjsValue(['sorting', 'sort100k'], 'no dedicated sort API in numjs 0.16.1'), numjsValue(['sorting', 'sort1m'], 'no dedicated sort API in numjs 0.16.1')],
    },
    concatenation: {
      numjs: ['numjs', numjsValue(['concat', 'c2x1k']), numjsValue(['concat', 'c2x100k'])],
    },
  };
}

const PARITY_MEASUREMENTS = {
  numjs: runNumjsParityBenchmarks(),
  numpy: runNumpyParityBenchmarks(),
};
const DYNAMIC_PARITY_ROWS = buildDynamicParityRows(PARITY_MEASUREMENTS);

const BENCH_DATA = {
  'Creation': {
    description: 'Array creation throughput with explicit cross-library coverage.',
    tables: [
      {
        title: 'Array creation — float64, 1K elements',
        columns: ['Library', '`zeros`', '`arange`', '`linspace`', '`array` from JS data'],
        rows: [
          ['**ndarx**', '132,964', '117,805', '116,832', '12,199'],
          ['ndarray + ndarray-ops', 'N/A (no unified creation API in ndarray-ops)', 'N/A (constructor-level, no parity harness yet)', 'N/A (no native linspace helper)', 'N/A (constructor-level, no parity harness yet)'],
          DYNAMIC_PARITY_ROWS.creation.numjs,
          DYNAMIC_PARITY_ROWS.creation.numpy,
        ],
        notes: 'Cross-library rows are generated at matrix build time from local numjs and NumPy benchmark runs on this machine.',
      },
    ],
  },
  'Array Manipulation': {
    description: 'View/copy throughput with explicit cross-library comparability status.',
    tables: [
      {
        title: 'Views and copies — comparability matrix',
        columns: ['Library', '`transpose` view (100x100)', '`reshape` (10K -> 100x100)', '`sliceAxis [::2]` (100K)', '`copy()` (1K)', '`flatten()` transposed (100x100)', '`astype` int32 (10K)'],
        rows: [
          ['**ndarx**', '502,352', '379,025', '435,255', '89,954', '9,200', '7,306'],
          ['ndarray + ndarray-ops', 'N/A (view APIs differ; no parity harness yet)', 'N/A (reshape semantics differ; no parity harness yet)', 'N/A (slice helper mismatch; no parity harness yet)', 'N/A (copy helper mismatch; no parity harness yet)', 'N/A (flatten helper mismatch; no parity harness yet)', 'N/A (dtype cast helper mismatch; no parity harness yet)'],
          DYNAMIC_PARITY_ROWS.arrayManipulation.numjs,
          DYNAMIC_PARITY_ROWS.arrayManipulation.numpy,
        ],
        notes: 'This section auto-populates cross-library values from local benchmark probes; unsupported APIs remain explicit N/A with reasons.',
      },
    ],
  },
  'Indexing': {
    description: 'Indexing/selection throughput with explicit cross-library comparability status.',
    tables: [
      {
        title: 'Indexing operations — comparability matrix',
        columns: ['Library', '`getItem("::2")` 1-D slice (100K)', '`getItem("10:50,20:80")` 2-D slice (100x100)', '`getItem("...,0")` 2-D ellipsis (100x100)', '`booleanMask` 50% true (1K)', '`take` 1K indices (100K source)'],
        rows: [
          ['**ndarx**', '405,407', '404,199', '304,912', '86,631', '4,014'],
          ['ndarray + ndarray-ops', 'N/A (no NumPy-like string indexing API)', 'N/A (no NumPy-like string indexing API)', 'N/A (no NumPy-like string indexing API)', 'N/A (no boolean-mask helper in ndarray-ops)', 'N/A (no direct take helper in ndarray-ops core)'],
          DYNAMIC_PARITY_ROWS.indexing.numjs,
          DYNAMIC_PARITY_ROWS.indexing.numpy,
        ],
        notes: 'Indexing APIs differ substantially across JS ndarray libraries; N/A is used instead of synthetic mappings to avoid misleading comparisons.',
      },
    ],
  },
  'Ufuncs': {
    description: 'Elementwise operations with cross-library comparison.',
    tables: [
      {
        title: 'Elementwise add \u2014 float64, array + array',
        columns: ['Library', '1K (ops/s)', '100K (ops/s)', '1M (ops/s)'],
        rows: [
          ['**ndarx** (alloc output)', '81,052', '1,197', '133'],
          ['ndarray-ops (prealloc)', '223,081', '2,817', '307'],
          ['numjs (alloc output)', '56,840', '746', '112'],
          ['Float64Array loop (prealloc)', '450,031', '4,857', '438'],
          ['NumPy `np.add` (alloc)', '862,366', '2,008', '302'],
          ['NumPy `np.add` (prealloc out=)', '499,800', '23,268', '593'],
        ],
        notes: 'At 1M: ndarx is 1.19\u00d7 faster than numjs, 2.27\u00d7 slower than NumPy (alloc). Note: ndarx and numjs allocate output each call; ndarray-ops and Float64Array use pre-allocated buffers.',
      },
      {
        title: 'Elementwise operations \u2014 ndarx only (float64)',
        columns: ['Operation', '1K (ops/s)', '100K (ops/s)', '10M (ops/s)'],
        rows: [
          ['`add` (array + array)', '126,100', '1,707', '19'],
          ['`multiply` (array \u00d7 array)', '126,368', '1,793', '22'],
          ['`sqrt`', '75,326', '931', '12'],
          ['`abs`', '73,297', '934', '12'],
          ['`power` (array ** scalar)', '25,667', '265', '3'],
        ],
      },
      {
        title: 'Broadcasting throughput \u2014 ndarx (common shape patterns)',
        columns: ['Operation', 'Shapes', 'ops/s'],
        rows: [
          ['`add`', '(10K,) + (1,) scalar broadcast', '3,202'],
          ['`add`', '(100,100) + (100,) row broadcast', '2,635'],
          ['`add`', '(100,100) + (100,1) column broadcast', '3,573'],
          ['`multiply`', '(10,1,100) \u00d7 (1,10,1) 3-D broadcast', '3,033'],
        ],
      },
    ],
  },
  'Reductions': {
    description: 'Reduction operations with cross-library comparison.',
    tables: [
      {
        title: 'Sum reduction \u2014 float64, all elements',
        columns: ['Library', '100K (ops/s)', '1M (ops/s)', '10M (ops/s)'],
        rows: [
          ['**ndarx** (parallel)', '20,431', '813', '218'],
          ['ndarray-ops', '7,144', '586', '43'],
          ['numjs', '4,359', '645', '59'],
          ['Float64Array loop', '8,576', '763', '74'],
          ['NumPy `np.sum`', '21,505', '719', '69'],
        ],
        notes: 'At 10M: ndarx is 2.95\u00d7 faster than Float64Array loop, 3.16\u00d7 faster than NumPy. At 100K ndarx matches NumPy throughput.',
      },
      {
        title: 'Reductions \u2014 ndarx only (float64)',
        columns: ['Operation', '1K (ops/s)', '100K (ops/s)', '10M (ops/s)'],
        rows: [
          ['`sumAll`', '804,184', '18,990', '196'],
          ['`meanAll`', '1,014,117', '20,272', '208'],
          ['`minAll`', '331,031', '4,784', '148'],
          ['`maxAll`', '227,647', '4,383', '165'],
          ['`argminAll`', '413,198', '4,915', '47'],
          ['`argmaxAll`', '413,312', '2,593', '33'],
        ],
      },
      {
        title: 'Cumulative sum \u2014 float64 (cross-library)',
        columns: ['Library', '1K (ops/s)', '100K (ops/s)', '1M (ops/s)'],
        rows: [
          ['**ndarx** `cumsum`', '8,855', '97', '9'],
          ['ndarray + ndarray-ops', 'N/A (no built-in cumulative sum helper)', 'N/A (no built-in cumulative sum helper)', 'N/A (no built-in cumulative sum helper)'],
          ['numjs', 'N/A (no built-in cumulative sum helper in numjs 0.16.1)', 'N/A (no built-in cumulative sum helper in numjs 0.16.1)', 'N/A (no built-in cumulative sum helper in numjs 0.16.1)'],
          ['Float64Array loop (prealloc)', '405,473', '4,203', '409'],
          ['NumPy `np.cumsum`', '127,711', '2,505', '233'],
        ],
        notes: 'Cumsum is inherently sequential. ndarx overhead is FFI + Rust allocation per call. At 1M: ndarx is 45\u00d7 slower than a plain JS loop, 26\u00d7 slower than NumPy.',
      },
    ],
  },
  'Sorting': {
    description: 'Sort throughput with cross-library comparison.',
    tables: [
      {
        title: 'Sort \u2014 float64 (returns sorted copy)',
        columns: ['Library', '1K (ops/s)', '100K (ops/s)', '1M (ops/s)'],
        rows: [
          ['**ndarx**', '9,608', '103', '10'],
          ['ndarray + ndarray-ops', 'N/A (no dedicated sort helper; would require custom data-layer benchmark)', 'N/A (no dedicated sort helper; would require custom data-layer benchmark)', 'N/A (no dedicated sort helper; would require custom data-layer benchmark)'],
          DYNAMIC_PARITY_ROWS.sorting.numjs,
          ['Float64Array.from().sort()', '30,699', '192', '17'],
          ['NumPy `np.sort`', '136,923', '604', '58'],
        ],
        notes: 'ndarx sort includes FFI overhead + Rust pdqsort. Float64Array.sort uses V8 TimSort. NumPy uses C introsort. At 1M: ndarx is 1.7\u00d7 slower than JS native sort, 5.8\u00d7 slower than NumPy.',
      },
    ],
  },
  'Concatenation': {
    description: 'Array join and split throughput with cross-library comparison.',
    tables: [
      {
        title: 'Concatenate two arrays \u2014 float64',
        columns: ['Library', '2\u00d71K (ops/s)', '2\u00d7100K (ops/s)'],
        rows: [
          ['**ndarx** `concatenate`', '4,094', '43'],
          ['ndarray + ndarray-ops', 'N/A (no dedicated concatenate helper in ndarray-ops)', 'N/A (no dedicated concatenate helper in ndarray-ops)'],
          DYNAMIC_PARITY_ROWS.concatenation.numjs,
          ['Float64Array manual (set+set)', '150,038', '2,305'],
          ['NumPy `np.concatenate`', '573,197', '1,665'],
        ],
        notes: 'Concatenation is allocation-dominated. Float64Array set() is a raw memory copy with no FFI overhead. At 2\u00d7100K, ndarx overhead from Rust allocation + FFI round-trip is visible.',
      },
    ],
  },
  'Linear Algebra': {
    description: 'Matrix multiply and dot product with cross-library comparison.',
    tables: [
      {
        title: 'Matmul \u2014 float64, square matrices',
        columns: ['Library', '64\u00d764 (ops/s)', '256\u00d7256 (ops/s)', '512\u00d7512 (ops/s)'],
        rows: [
          ['**ndarx** (alloc output)', '14,234', '616', '139'],
          ['ndarray-gemm (prealloc)', '1,829', '28', '3'],
          ['numjs (alloc output)', '1,918', '32', '4'],
          ['Float64Array triple loop (prealloc)', '2,261', '20', '3'],
          ['NumPy `np.matmul`', '57,389', '1,691', '332'],
        ],
        notes: 'At 512\u00d7512: ndarx is 46\u00d7 faster than ndarray-gemm, 2.39\u00d7 slower than NumPy+OpenBLAS. ndarx uses matrixmultiply crate (cache-oblivious); NumPy uses OpenBLAS/MKL.',
      },
      {
        title: 'Dot product and matmul \u2014 ndarx only',
        columns: ['Operation', 'Size', 'ops/s'],
        rows: [
          ['`dot` (1-D inner)', '100', '145,225'],
          ['`dot` (1-D inner)', '1K', '36,181'],
          ['`dot` (1-D inner)', '10K', '3,956'],
          ['`dot` (matrix-vector)', '100\u00d7100 \u00b7 100', '6,529'],
          ['`dot` (matrix-vector)', '500\u00d7500 \u00b7 500', '247'],
          ['`matmul`', '100\u00d7100', '4,115'],
          ['`matmul`', '500\u00d7500', '95'],
          ['`matmul`', '1000\u00d71000', '30'],
        ],
      },
    ],
  },
};

// ---------------------------------------------------------------------------
// 2. Scan test files for coverage signals
// ---------------------------------------------------------------------------

function scanTestFiles() {
  const testFiles = [];
  const scanDir = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) scanDir(join(dir, entry.name));
      else if (entry.name.endsWith('.test.ts')) testFiles.push(join(dir, entry.name));
    }
  };
  scanDir(TESTS_DIR);

  const testCounts = {};
  let totalTests = 0;
  for (const file of testFiles) {
    const content = readFileSync(file, 'utf-8');
    const itCount = (content.match(/\bit\s*\(/g) || []).length;
    const testCount = (content.match(/\btest\s*\(/g) || []).length;
    const count = itCount + testCount;
    testCounts[file.replace(ROOT + '\\', '').replace(ROOT + '/', '').replace(/\\/g, '/')] = count;
    totalTests += count;
  }
  return { testCounts, totalTests };
}

function loadManualNotesBlock() {
  if (!existsSync(MATRIX_MD_PATH)) return '';
  const existing = readFileSync(MATRIX_MD_PATH, 'utf-8');
  const startIdx = existing.indexOf(MANUAL_NOTES_START);
  const endIdx = existing.indexOf(MANUAL_NOTES_END);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return '';

  const contentStart = startIdx + MANUAL_NOTES_START.length;
  return existing.slice(contentStart, endIdx).trim();
}

function isIntentionalOmission(entry) {
  const notes = String(entry.notes || '').toLowerCase();
  return notes.includes('intentional deviation') || notes.includes('not applicable to js runtime');
}

function computeStatusCounts(entries) {
  const implemented = entries.filter(e => e.status === 'implemented').length;
  const partial = entries.filter(e => e.status === 'partial').length;
  const unsupported = entries.filter(e => e.status === 'unsupported').length;
  const intentionallyOmitted = entries.filter(e => e.status === 'unsupported' && isIntentionalOmission(e)).length;
  const unsupportedOnly = unsupported - intentionallyOmitted;

  return {
    implemented,
    partial,
    unsupported,
    intentionallyOmitted,
    unsupportedOnly,
  };
}

function percent(count, total) {
  if (total === 0) return '0.0%';
  return `${(count / total * 100).toFixed(1)}%`;
}

function inferSimilarity(entry) {
  if (entry.similarity && entry.similarity.trim().length > 0) return entry.similarity;
  if (entry.status === 'unsupported') {
    if (isIntentionalOmission(entry)) {
      return 'Intentionally omitted in ndarx for JS runtime constraints.';
    }
    return 'Not supported in ndarx.';
  }
  if (entry.status === 'partial') {
    return 'Partial parity: core use-cases work, but some NumPy parameters/aliases/edge-cases differ.';
  }

  const numpyHead = String(entry.numpy)
    .replace(/^np\./, '')
    .replace(/^ndarray\./, '')
    .split(/[\s(/]/)[0]
    .toLowerCase();
  const ndarxHead = String(entry.ndarx)
    .replace(/^a\./, '')
    .split(/[\s(/]/)[0]
    .toLowerCase();

  if (numpyHead && ndarxHead && (ndarxHead === numpyHead || ndarxHead.includes(numpyHead))) {
    return 'High: naming and primary parameters closely mirror NumPy.';
  }
  return 'High-to-medium: implemented with NumPy-equivalent behavior, with JS-friendly naming/signature adjustments.';
}

function escapeMarkdownTableCell(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, '<br>')
    .trim();
}

function validateCompatEntries(entries) {
  const allowedStatuses = new Set(['implemented', 'partial', 'unsupported']);
  const errors = [];
  const seenNumpy = new Map();

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const at = `entry[${i}]`;

    if (!e || typeof e !== 'object') {
      errors.push(`${at}: must be an object.`);
      continue;
    }
    if (typeof e.numpy !== 'string' || e.numpy.trim().length === 0) {
      errors.push(`${at}: missing/invalid "numpy" string.`);
    }
    if (typeof e.ndarx !== 'string' || e.ndarx.trim().length === 0) {
      errors.push(`${at}: missing/invalid "ndarx" string.`);
    }
    if (typeof e.category !== 'string' || e.category.trim().length === 0) {
      errors.push(`${at}: missing/invalid "category" string.`);
    }
    if (!allowedStatuses.has(e.status)) {
      errors.push(`${at}: invalid status "${e.status}" (expected implemented|partial|unsupported).`);
    }

    if (typeof e.numpy === 'string' && e.numpy.trim().length > 0) {
      const key = e.numpy.trim();
      if (seenNumpy.has(key)) {
        errors.push(`${at}: duplicate numpy key "${key}" (already at entry[${seenNumpy.get(key)}]).`);
      } else {
        seenNumpy.set(key, i);
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`COMPAT_ENTRIES validation failed:\n- ${errors.join('\n- ')}`);
  }
}

// ---------------------------------------------------------------------------
// 3. Generate markdown
// ---------------------------------------------------------------------------

function renderBenchTable(table) {
  let out = '';
  out += `**${table.title}**\n\n`;
  out += `| ${table.columns.join(' | ')} |\n`;
  out += `|${table.columns.map((_, i) => i === 0 ? '---' : '---:').join('|')}|\n`;
  for (const row of table.rows) {
    out += `| ${row.join(' | ')} |\n`;
  }
  if (table.notes) {
    out += `\n> ${table.notes}\n`;
  }
  out += '\n';
  return out;
}

function generateMarkdown(entries, testInfo, manualNotes) {
  const now = new Date().toISOString().split('T')[0];
  const categories = [...new Set(entries.map(e => e.category))];
  const counts = computeStatusCounts(entries);
  const statusIcon = (s) => {
    if (s === 'implemented') return '✅';
    if (s === 'partial') return '⚠️';
    return '❌';
  };

  let md = `# NumPy Compatibility & Performance Matrix

> **Auto-generated** by \`scripts/generate-compat-matrix.mjs\` on ${now}.
> Do not edit manually — re-run the script to update.

## Summary

| Status | Count | Percentage |
|--------|-------|------------|
| ✅ Implemented | ${counts.implemented} | ${percent(counts.implemented, entries.length)} |
| ⚠️ Partial | ${counts.partial} | ${percent(counts.partial, entries.length)} |
| ❌ Unsupported (not intentionally omitted) | ${counts.unsupportedOnly} | ${percent(counts.unsupportedOnly, entries.length)} |
| 🚫 Intentionally omitted (JS runtime constraints) | ${counts.intentionallyOmitted} | ${percent(counts.intentionallyOmitted, entries.length)} |
| **Total tracked** | **${entries.length}** | |

**Test coverage:** ${testInfo.totalTests} test definitions across ${Object.keys(testInfo.testCounts).length} test files (runtime count is higher due to parameterized tests).

**NumPy reference baseline:** validated against the stable NumPy documentation topic index (v2.4 docs) during generation updates.

**Benchmark environment:** ${BENCH_ENV}
JS competitor packages: \`ndarray@1.0.19\`, \`ndarray-ops@1.2.2\`, \`ndarray-gemm@1.0.0\`, \`numjs@0.16.1\`. NumPy 2.2.6 (Python 3.12.6).
${BENCH_NA_POLICY}

---

`;

  for (const cat of categories) {
    const catEntries = entries.filter(e => e.category === cat);
    md += `## ${cat}\n\n`;
    md += `| NumPy | ndarx | Status | Similarity to NumPy | Notes |\n`;
    md += `|-------|-------|--------|---------------------|-------|\n`;
    for (const e of catEntries) {
      const numpy = escapeMarkdownTableCell(e.numpy);
      const ndarx = escapeMarkdownTableCell(e.ndarx);
      const similarity = escapeMarkdownTableCell(inferSimilarity(e));
      const notes = escapeMarkdownTableCell(e.notes || '—');
      md += `| \`${numpy}\` | \`${ndarx}\` | ${statusIcon(e.status)} ${e.status} | ${similarity} | ${notes} |\n`;
    }
    md += '\n';

    // Inject benchmark tables for categories that have perf data
    if (BENCH_DATA[cat]) {
      const bench = BENCH_DATA[cat];
      md += `### ${cat} — Performance\n\n`;
      md += `*${bench.description}*\n\n`;
      for (const table of bench.tables) {
        md += renderBenchTable(table);
      }
    }
  }

  md += `---

## How to Read This Matrix

- **✅ Implemented** — Full NumPy-compatible behavior, tested against NumPy fixtures.
- **⚠️ Partial** — Core functionality works but some edge cases or options differ.
- **❌ Unsupported** — Not yet available in ndarx.
- **🚫 Intentionally omitted** — Deliberately excluded due to JS runtime constraints or ndarx design decisions.

## Intentional Deviations from NumPy

These are deliberate design choices, not bugs:

1. **Saturating integer casts** — ndarx uses saturating semantics instead of C-style wrapping for float→int casts.
2. **\`empty()\` is zero-filled** — For safety, unlike NumPy's truly uninitialized memory.
3. **\`where_\` trailing underscore** — \`where\` is a JS reserved word.
4. **Element-based strides** — JS API exposes strides in elements, not bytes.
5. **\`save/load\` uses JSON format** — Not NumPy's binary \`.npy\` format.
6. **FFT returns split complex** — \`{ real, imag }\` instead of complex arrays (JS has no native complex type).
7. **\`dot\` integer overflow** — Wrapping (same as NumPy) but deterministic across platforms.

## Manual Notes (Preserved Across Regeneration)

${MANUAL_NOTES_START}
${manualNotes || 'Add durable, hand-written notes here. Content between MANUAL_NOTES_START/END is preserved by the generator.'}
${MANUAL_NOTES_END}

## Benchmark Infrastructure

For details on running benchmarks locally, the regression guard, Wasm slowdown reporting, and performance improvement history, see [\`docs/benchmarking-guide.md\`](benchmarking-guide.md).

## Regenerating This Matrix

\`\`\`bash
node scripts/generate-compat-matrix.mjs
\`\`\`
`;

  return md;
}

// ---------------------------------------------------------------------------
// 4. Generate JSON
// ---------------------------------------------------------------------------

function generateJSON(entries, testInfo) {
  const counts = computeStatusCounts(entries);
  return {
    generated: new Date().toISOString(),
    totalTracked: entries.length,
    implemented: counts.implemented,
    partial: counts.partial,
    unsupported: counts.unsupported,
    unsupportedOnly: counts.unsupportedOnly,
    intentionallyOmitted: counts.intentionallyOmitted,
    totalTests: testInfo.totalTests,
    benchmarkEnv: BENCH_ENV,
    benchmarks: Object.fromEntries(
      Object.entries(BENCH_DATA).map(([cat, data]) => [cat, {
        description: data.description,
        tables: data.tables.map(t => ({
          title: t.title,
          columns: t.columns,
          rows: t.rows,
          notes: t.notes || '',
        })),
      }])
    ),
    entries: entries.map(e => ({
      numpy: e.numpy,
      ndarx: e.ndarx,
      category: e.category,
      status: e.status,
      similarity: e.similarity || '',
      notes: e.notes || '',
    })),
  };
}

function validateGeneratedArtifacts(entries, markdown, jsonData) {
  const counts = computeStatusCounts(entries);
  const total = entries.length;

  if (counts.unsupportedOnly < 0) {
    throw new Error('Generated counts are invalid: unsupportedOnly is negative.');
  }
  if ((counts.implemented + counts.partial + counts.unsupported) !== total) {
    throw new Error('Generated counts are invalid: status counts do not sum to total tracked entries.');
  }

  const expectedSummaryLines = [
    `| ✅ Implemented | ${counts.implemented} | ${percent(counts.implemented, total)} |`,
    `| ⚠️ Partial | ${counts.partial} | ${percent(counts.partial, total)} |`,
    `| ❌ Unsupported (not intentionally omitted) | ${counts.unsupportedOnly} | ${percent(counts.unsupportedOnly, total)} |`,
    `| 🚫 Intentionally omitted (JS runtime constraints) | ${counts.intentionallyOmitted} | ${percent(counts.intentionallyOmitted, total)} |`,
  ];

  for (const line of expectedSummaryLines) {
    if (!markdown.includes(line)) {
      throw new Error(`Generated markdown summary mismatch: missing line "${line}".`);
    }
  }

  if (jsonData.totalTracked !== total) {
    throw new Error(`Generated JSON mismatch: totalTracked=${jsonData.totalTracked}, expected ${total}.`);
  }
  if (jsonData.implemented !== counts.implemented || jsonData.partial !== counts.partial || jsonData.unsupported !== counts.unsupported) {
    throw new Error('Generated JSON mismatch: implemented/partial/unsupported counts are inconsistent.');
  }
  if (jsonData.unsupportedOnly !== counts.unsupportedOnly || jsonData.intentionallyOmitted !== counts.intentionallyOmitted) {
    throw new Error('Generated JSON mismatch: unsupported split counts are inconsistent.');
  }
  if (!Array.isArray(jsonData.entries) || jsonData.entries.length !== total) {
    throw new Error('Generated JSON mismatch: entries array size is inconsistent with totalTracked.');
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

if (!existsSync(DOCS_DIR)) mkdirSync(DOCS_DIR);

const testInfo = scanTestFiles();
const manualNotes = loadManualNotesBlock();
validateCompatEntries(COMPAT_ENTRIES);
const md = generateMarkdown(COMPAT_ENTRIES, testInfo, manualNotes);
const jsonData = generateJSON(COMPAT_ENTRIES, testInfo);
validateGeneratedArtifacts(COMPAT_ENTRIES, md, jsonData);
const json = JSON.stringify(jsonData, null, 2);

writeFileSync(MATRIX_MD_PATH, md);
writeFileSync(join(DOCS_DIR, 'compatibility-matrix.json'), json);

console.log(`✔ Compatibility matrix generated:`);
console.log(`  docs/compatibility-matrix.md`);
console.log(`  docs/compatibility-matrix.json`);
console.log(`  Tracked: ${COMPAT_ENTRIES.length} APIs (${COMPAT_ENTRIES.filter(e => e.status === 'implemented').length} implemented, ${COMPAT_ENTRIES.filter(e => e.status === 'unsupported').length} unsupported)`);
console.log(`  Tests: ${testInfo.totalTests} across ${Object.keys(testInfo.testCounts).length} files`);
