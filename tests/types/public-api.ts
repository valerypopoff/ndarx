import {
  squeeze, expandDims, transpose, swapaxes, sort, quantile, nanquantile, flatnonzero, nonzero, argwhere,
  eye, fullLike, zerosLike, onesLike, saveNpy, loadNpy,
  interp,
  prepareInterp,
  isinf, isposinf, isneginf, nanToNum, nanToNumWithCounts, type NanToNumOptions,
  NdarxError, log2, log10, log1p, expm1, sin, cos, tan, floor, ceil, trunc, round,
  any, all, countNonzero, isnan, nanvar, nanstd,
  diff, cumsum, type DiffOptions, type CumsumOptions, isclose, allclose, type CloseOptions, isfinite, logicalAnd, logicalNot, logicalOr, where,
  qr, svd, fft, rfft, ifft, irfft, type FourierSpectrum,
  add,
  argsort, takeAlongAxis, type ArgsortOptions, type ScopedIndices,
  rmsColumns, nanstdColumns,
  argmax,
  array,
  arrayFromFlat,
  ascontiguousarray,
  divide,
  fromFloat32Array,
  fromUint8Array,
  frombuffer,
  concatenate,
  hstack,
  linspace,
  lstsq,
  type LeastSquaresResult,
  solve,
  createRng,
  type SeededRng,
  corrcoef,
  cov,
  cholesky,
  clip,
  greater,
  median,
  percentile,
  matmul,
  mean,
  min,
  multiply,
  power,
  stack,
  std,
  subtract,
  sum,
  take,
  toBuffer,
  toTypedArray,
  toUint8ClampedArray,
  tolist,
  variance,
  vstack,
  zeros,
} from 'ndarx';
import type {
  INdArray,
  FromBufferOptions,
  NdarxErrorCode,
  ReduceOptions,
  StatsOptions,
  SupportedDType,
  SupportedNdArray,
  SupportedTypedArray,
} from 'ndarx';
import { array as experimentalArray } from 'ndarx/experimental';
import { norm, rms, withFloat32Scope, type Float32Scope, type ScopedFloat32, withFloat64Scope, filterFiniteFloat64, filterFloat64Frame, projectionMeanSquareFloat64,
  addIntoFloat64Array, copyToFloat64Array, interleaveFloat64Into, selectFloat32Rows,
  type ScopedSpectrum, type Float64Scope, type ScopedMask, type ScopedFloat64 } from 'ndarx';
import type { DTypeLike } from 'ndarx/experimental';

const arrayValue = array([[1, 2], [3, 4]], 'float64');
// @ts-expect-error computations must finish synchronously
withFloat64Scope(async s => s.mean(s.borrow(arrayValue)));
// @ts-expect-error a temporary cannot be returned directly
withFloat64Scope(s => s.borrow(arrayValue));
const changes: DiffOptions = { axis: 0, n: 2 };
const prefixes: CumsumOptions = { axis: -1 };
const totals: SupportedNdArray<'float64'> = cumsum(diff(arrayValue, changes), prefixes);
// @ts-expect-error no output argument on the supported surface
cumsum(arrayValue, { out: arrayValue });
// @ts-expect-error require a floating array
diff(isclose(arrayValue, 1));
const channelRms: Float32Array = rmsColumns(Float32Array.of(1, 2), 2);
const channelStats: { missing: number; std: Float64Array } = nanstdColumns(Float64Array.of(1, 2), 2);
// @ts-expect-error raw floating data only
rmsColumns(new Int32Array(4), 2);
// @ts-expect-error explicit channel count
nanstdColumns(new Float32Array(4));
const rawRms: number = rms(Float64Array.of(1, 2));
const rawLength: number = norm(Float32Array.of(3, 4));
// @ts-expect-error axis options require a shaped ndarx array
norm(Float64Array.of(1), { axis: 0 });
// @ts-expect-error floating vectors only
rms(new Uint8Array(5));
const gramSingle: Float32Array = withFloat32Scope(s =>
  s.standardizedGram(Float32Array.of(2), Float32Array.of(1), Float32Array.of(1)));
// @ts-expect-error Float32 channels only
withFloat32Scope(s => s.standardizedGram(Float64Array.of(2), gramSingle, gramSingle));
const selectedSingle: { aligned: Float32Array; selected: Float32Array } = withFloat32Scope(s =>
  s.selectRows(Float32Array.of(1, 2), [null, [1, 3]], [0], 1));
selectFloat32Rows(Float32Array.of(2), [null], [0], 0, selectedSingle);
// @ts-expect-error requires Float32 data
selectFloat32Rows(Float64Array.of(2), [null], [0], 0);
withFloat32Scope(s => s.selectRows(Float32Array.of(2), [null], [0], 0, selectedSingle));
// @ts-expect-error both caller-owned outputs are required
withFloat32Scope(s => s.selectRows(Float32Array.of(1), [null], [0], 0, { aligned: new Float32Array(1) }));
// @ts-expect-error ranges must have two endpoints
withFloat32Scope(s => s.selectRows(Float32Array.of(1), [[1]], [0], 0));
const scopedSingle: Float32Array = withFloat32Scope((s: Float32Scope) => {
  const x: ScopedFloat32 = s.from(Float32Array.of(1, 2), [2]);
  const reversed: ScopedFloat32 = s.transpose(x);
  s.read(reversed);
  // @ts-expect-error transpose reverses all axes, with no axes argument
  s.transpose(x, [0]);
  const series: ScopedFloat32 = s.cumsum(s.diff(x), prefixes);
  s.allclose(x, 1, { atol: 0 });
  s.all(s.isclose(0, x));
  const mask = s.greater(x, 0);
  const kept: SupportedNdArray<'float32'> = s.keep(s.booleanMask(x, mask));
  // @ts-expect-error scoped Float32 operations cannot borrow Float64 data
  s.borrow(arrayValue);
  // @ts-expect-error two scalars would return Float64
  s.where(mask, 0, 1);
  // @ts-expect-error handles from a different precision are invalid
  withFloat64Scope(d => d.read(x));
  return s.read(s.where(mask, 0, s.borrow(kept)));
});
void scopedSingle;
// @ts-expect-error a temporary cannot be returned directly
withFloat32Scope(s => s.from(Float32Array.of(1), [1]));
// @ts-expect-error masks expire too
withFloat32Scope(s => s.rowMask(Uint8Array.of(1)));
// @ts-expect-error async work cannot own scoped handles
withFloat32Scope(async () => 1);
const scopedResult: Float64Array = withFloat64Scope(s => {
  const x = s.borrow(arrayValue);
  const reversed: ScopedFloat64 = s.transpose(x);
  s.read(s.matmul(reversed, x));
  // @ts-expect-error transpose needs a handle in this scope
  s.transpose(arrayValue);
  const mask = s.rowMask(Uint8Array.of(1, 0));
  s.read(s.booleanMask(x, mask, [1, 0]));
  s.read(s.booleanMask(x, s.greater(x, x)));
  s.read(s.clip(s.booleanMask(x, s.greater(x, 0)), 0, null));
  s.read(s.booleanMask(x, s.less(0, x)));
  // @ts-expect-error A comparison requires an array handle.
  s.greater(1, 2);
  s.keep(s.take(x, [1, 0], 1));
  // @ts-expect-error masks cannot be used as Float64 operands
  s.add(x, mask);
  // @ts-expect-error a Float64 array is not a selection mask
  s.booleanMask(x, x);
  const [q, r] = s.qr(x);
  const [u, singular, vh] = s.svd(x);
  s.read(s.matmul(s.multiply(u, singular), vh));
  s.read(s.solve(r, q));
  s.keep(s.lstsq(x, q));
  s.read(s.lstsq(x, q, { diagnostics: true }).coefficients);
  // @ts-expect-error scoped handles are not supported arrays
  add(x, x);
  // @ts-expect-error regular arrays require explicit borrowing
  s.read(arrayValue);
  return s.read(s.meanAlong(s.multiply(x, x), 0));
});
const batchedLeft = arrayFromFlat([1, 2, 3, 4, 5, 6], [1, 2, 3]);
const batchedRight = arrayFromFlat([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [1, 3, 4]);
const batchedProduct: INdArray = matmul(batchedLeft, batchedRight);
const supportedDtype: SupportedDType = arrayValue.dtype;
const scalarSum: number = sum(arrayValue);
const axisSum: INdArray = sum(arrayValue, { axis: 0, keepdims: true });
const scalarStd: number = std(arrayValue, { ddof: 0 });
const scalarArgmax: number = argmax(arrayValue);
const axisStd: INdArray = std(arrayValue, { axis: 1, ddof: 0 });
const typed: SupportedTypedArray = toTypedArray(arrayValue);
const coordinates = Float64Array.of(0, 2);
const alignedPacket: Float64Array = interp(coordinates, coordinates, coordinates);
const resample = prepareInterp(coordinates, coordinates);
const nextPacket: Float64Array = resample(coordinates);
const reusedPacket: Float64Array = resample(coordinates, nextPacket);
interp(coordinates, coordinates, coordinates, nextPacket);
// @ts-expect-error destination must have Float64 storage
resample(coordinates, new Float32Array(2));
// @ts-expect-error destinations are only supported for raw packets
interp(zeros([2], 'float64'), zeros([2], 'float64'), zeros([2], 'float64'), nextPacket);
// @ts-expect-error prepared channels require Float64 packets
resample(new Float32Array(2));
// @ts-expect-error only raw coordinates can be prepared
prepareInterp(coordinates, zeros([2], 'float64'));
const alignedTable: Float64Array = toTypedArray(interp(
  zeros([1, 2], 'float64'), array([0, 2], 'float64'), zeros([2], 'float64'),
));
// @ts-expect-error mixed packet and ndarray inputs
interp(coordinates, coordinates, zeros([2], 'float64'));
// @ts-expect-error supported interpolation requires Float64
interp(zeros([2], 'float32'), zeros([2], 'float32'), zeros([2], 'float32'));
const experimentalDtype: DTypeLike = 'complex128';
const experimentalValue = experimentalArray([1], [1], 'int64');
const code: NdarxErrorCode = new NdarxError('NDARX_E_VALUE', 'example').code;
const castInteger = arrayValue.astype('int32');
const castBack = castInteger.astype('float64');
const bools = zeros([2], 'bool');
const boolIntegers = bools.astype('int32');
const widenedInteger: INdArray = zeros([2], 'int32');
const samples = linspace(0, 1, 5);
const gathered = take(arrayValue, [0], 0);
const rankOptions: ArgsortOptions = { descending: true };
const order: SupportedNdArray<'int32'> = argsort(arrayValue.getItem(':,0'), rankOptions);
const ordered: SupportedNdArray<'float64'> = take(arrayValue, order, 0);
const byLane: SupportedNdArray<'float64'> = takeAlongAxis(arrayValue, argsort(arrayValue), -1);
withFloat64Scope(s => {
  const table = s.borrow(arrayValue);
  const p: ScopedIndices = s.argsort(table, { column: 0, descending: true });
  // @ts-expect-error a key column and axis are mutually exclusive
  s.argsort(table, { column: 0, axis: 1 });
  return s.readRows(table, p);
});
// @ts-expect-error floating scores are not indices
takeAlongAxis(arrayValue, arrayValue, 1);
// @ts-expect-error a scope cannot return a private permutation
withFloat64Scope(s => s.argsort(s.borrow(arrayValue)));
const centerValue: number = median(arrayValue);
const threshold: number = percentile(arrayValue, 99);
const cutoffs: SupportedNdArray<'float64'> = percentile(arrayValue, [50, 99] as const);
const rowCenters: SupportedNdArray<'float64'> = median(arrayValue, { axis: 1 });
void [centerValue, threshold, cutoffs, rowCenters];
// @ts-expect-error Percentile levels must be numeric.
percentile(arrayValue, '99');
// @ts-expect-error Float32 order statistics are unsupported.
median(zeros([2], 'float32'));
const rng: SeededRng = createRng(0, 3);
const scalarDraw: number = rng.uniform();
const normalDraws: SupportedNdArray<'float64'> = rng.normal([2, 3]);
const bufferDraw: Float64Array = rng.fillNormal(new Float64Array(4));
void [scalarDraw, normalDraws, bufferDraw];
// @ts-expect-error A seed is required.
createRng();
// @ts-expect-error The target must hold doubles.
rng.fillUniform(new Float32Array(2));
const correlations: SupportedNdArray<'float64'> = corrcoef(arrayValue);
void correlations;
// @ts-expect-error Only Float64 observations are supported.
corrcoef(zeros([3, 2], 'float32'));
const lower: SupportedNdArray<'float64'> = cholesky(cov(arrayValue));
void lower;
// @ts-expect-error Only Float64 observations are supported.
cov(zeros([3, 2], 'float32'));
// @ts-expect-error Only Float64 matrices are supported.
cholesky(zeros([2, 2], 'float32'));
const solution: SupportedNdArray<'float64'> = solve(arrayValue, zeros([2], 'float64'));
void solution;
// @ts-expect-error Float32 right-hand sides are unsupported.
solve(arrayValue, zeros([2], 'float32'));
const coefficients: SupportedNdArray<'float64'> = lstsq(arrayValue, zeros([2], 'float64'));
const fitReport: LeastSquaresResult = lstsq(arrayValue, zeros([2], 'float64'), { diagnostics: true });
const fitSpectrum: Float64Array = fitReport.singularValues;
// @ts-expect-error diagnostics are opt-in and require a boolean literal
lstsq(arrayValue, zeros([2], 'float64'), { diagnostics: 1 });
// @ts-expect-error least squares requires Float64 inputs
lstsq(arrayValue, zeros([2], 'float32'));
const selectedRows: SupportedNdArray<'float64'> = arrayValue.booleanMask(bools);
const selectedFeatures: SupportedNdArray<'float64'> = arrayValue.booleanMask(bools, [-1, 0]);
// @ts-expect-error selection requires a boolean mask
arrayValue.booleanMask(arrayValue, [0]);
// @ts-expect-error feature indices are numeric
arrayValue.booleanMask(bools, ['0']);
const joined = concatenate([arrayValue, arrayValue, arrayValue], { axis: -1 });
const stacked = stack([arrayValue, arrayValue, arrayValue], { axis: -1 });
const verticallyJoined = vstack([arrayValue, arrayValue, arrayValue]);
const horizontallyJoined = hstack([arrayValue, arrayValue, arrayValue]);
const arrayScalarSum: INdArray = add(arrayValue, 2);
const scalarArrayDifference: INdArray = subtract(10, arrayValue);
const scalarArrayProduct: INdArray = multiply(2, arrayValue);
const arrayScalarQuotient: INdArray = divide(arrayValue, 2);
const scalarArrayPower: INdArray = power(2, arrayValue);
const reduceOptions: ReduceOptions = Math.random() > 0.5
  ? {}
  : { axis: 0, keepdims: true };
const statsOptions: StatsOptions = Math.random() > 0.5 ? { ddof: 0 } : { axis: 0, ddof: 0 };
const bufferOptions: FromBufferOptions = { dtype: 'uint8', count: -1, offset: 0 };
const variableReduction: number | INdArray = sum(arrayValue, reduceOptions);
const variableStatistic: number | INdArray = std(arrayValue, statsOptions);
const variableBufferArray: INdArray = frombuffer(Buffer.alloc(1), bufferOptions);
const stableAlias: INdArray = arrayValue;

void supportedDtype;
void scalarSum;
void axisSum;
void scalarStd;
void scalarArgmax;
void axisStd;
void typed;
void experimentalDtype;
void experimentalValue;
void code;
void castBack;
void boolIntegers;
void samples;
void gathered;
void joined;
void stacked;
void verticallyJoined;
void horizontallyJoined;
void arrayScalarSum;
void scalarArrayDifference;
void scalarArrayProduct;
void arrayScalarQuotient;
void scalarArrayPower;
void variableReduction;
void variableStatistic;
void variableBufferArray;
void stableAlias;
void batchedProduct;

// @ts-expect-error axis reductions return an array, not a scalar
const invalidAxisResult: number = sum(arrayValue, { axis: 0 });
// @ts-expect-error keepdims is supported only together with an axis
sum(arrayValue, { keepdims: true });
// @ts-expect-error stable construction does not advertise experimental dtypes
array([1], [1], 'int64');
// @ts-expect-error the supported-root array alias must not expose raw storage
stableAlias.bufferPtr();
// @ts-expect-error array() is the float64 construction role; use another contracted constructor for other dtypes
array([1], [1], 'int32');
// @ts-expect-error ufunc options are experimental-only
add(arrayValue, arrayValue, { dtype: 'float32' });
// @ts-expect-error uint8 has a frombuffer role, but is not an alpha astype target
arrayValue.astype('uint8');
// @ts-expect-error the supported frombuffer contract accepts Node.js Buffer, not arbitrary views
frombuffer(new Uint8Array(8));
// Sample statistics are a supported scalar result.
std(arrayValue, { ddof: 1 });
// @ts-expect-error corrections other than 0 or 1 remain outside the contract
std(arrayValue, { ddof: 2 });
// Explicit undefined is treated as an omitted optional key by both types and runtime.
std(arrayValue, { keepdims: undefined });
sum(arrayValue, { ddof: undefined });
// @ts-expect-error a statistics-options variable may contain ddof, which reductions reject
mean(arrayValue, statsOptions);
// Reduction options now form a compatible subset of statistics options.
variance(arrayValue, reduceOptions);
const grouped: INdArray<'float64'> = sum(arrayValue, { axis: [0, 1] as const });
std(arrayValue, { axis: [0, -1], ddof: 1 });
arrayValue.getItem([[1, 0], [0, 1]] as const);
arrayValue.getItem([1, 0] as const);
void grouped;
// @ts-expect-error axis must be numeric
sum(arrayValue, { axis: '0' });
// Every already axis-capable reduction supports keepdims.
min(arrayValue, { axis: 0, keepdims: true });
const sampleAxisStd: INdArray = std(arrayValue, { axis: 1, ddof: 1, keepdims: true });
void sampleAxisStd;
const winners: SupportedNdArray<'int32'> = argmax(arrayValue, { axis: 0 });
void winners;
// @ts-expect-error take requires an explicit axis in the alpha contract
take(arrayValue, [0]);
// @ts-expect-error stable binary ufuncs do not accept two JavaScript scalars
add(1, 2);
// @ts-expect-error linspace requires an explicit sample count
linspace(0, 1);
// @ts-expect-error linspace has exactly three positional arguments
linspace(0, 1, 5, undefined);
// @ts-expect-error supported array construction is at most rank 2
array([[[1]]]);
// @ts-expect-error float64 has only the recorded float64-to-int32 cast
arrayValue.astype('uint32');
// @ts-expect-error floating view capabilities are excluded on int32 arrays
zeros([2], 'int32').copy();
// @ts-expect-error floating view capabilities are excluded on int32 arrays
zeros([2], 'int32').reshape([1, 2]);
zeros([2], 'int32').tolist();
// @ts-expect-error reductions are float64-only in the alpha contract
sum(zeros([2], 'int32'));
const float32Statistic: SupportedNdArray<'float32'> = std(zeros([2, 3], 'float32'), { axis: 0 });
const float32Sum: number = sum(zeros([2], 'float32'));
const float32Arithmetic: SupportedNdArray<'float32'> = subtract(2, zeros([2], 'float32'));
const float32Product: SupportedNdArray<'float32'> = matmul(zeros([2, 3], 'float32'), zeros([3, 2], 'float32'));
// @ts-expect-error mixed floating array arithmetic is not a supported promotion
add(zeros([2], 'float32'), arrayValue);
// @ts-expect-error mixed floating matmul is rejected too
matmul(zeros([2, 2], 'float32'), arrayValue);
// @ts-expect-error Integer index reductions are outside this slice
argmax(zeros([2], 'int32'));
// @ts-expect-error Buffer export is float64-only
toBuffer(zeros([2], 'int32'));
const float32Export: Float32Array = toTypedArray(zeros([2], 'float32'));
const float32View: SupportedNdArray<'float32'> = zeros([2, 3], 'float32').T;
const typedFloat32: SupportedNdArray<'float32'> = fromFloat32Array(new Float32Array(6), [2, 3]);
const byteDouble: SupportedNdArray<'float64'> = fromUint8Array(Buffer.alloc(6), [2, 3]);
const byteSingle: SupportedNdArray<'float32'> = fromUint8Array(new Uint8Array(6), [2, 3], 'float32');
const widened: SupportedNdArray<'float64'> = byteSingle.astype('float64');
const clipped: SupportedNdArray<'float64'> = clip(widened, null, 2);
const comparison: SupportedNdArray<'bool'> = greater(clipped.getItem(':,1'), 0);
const reversedComparison: SupportedNdArray<'bool'> = greater(0, clipped);
// @ts-expect-error A comparison requires an array.
greater(0, 1);
const singleClipped: SupportedNdArray<'float32'> = clip(byteSingle, 0, 1);
const reordered: SupportedNdArray<'float32'> = take(singleClipped, [0], 0);
void reordered;
const singleMask = greater(byteSingle, 2);
const singleSelected: SupportedNdArray<'float32'> = byteSingle.booleanMask(singleMask);
const singleRows: SupportedNdArray<'float32'> = byteSingle.booleanMask(singleMask, [0]);
const singleClean: SupportedNdArray<'float32'> = where(singleMask, 0, byteSingle);
const singleChoice: SupportedNdArray<'float32'> = where(singleMask, byteSingle, byteSingle);
const scalarChoice: SupportedNdArray<'float64'> = where(singleMask, 1, -1);
void [singleSelected, singleRows, singleClean, singleChoice, scalarChoice];
// @ts-expect-error Mixed array precision requires explicit widening.
greater(byteSingle, widened);
// @ts-expect-error Mixed array precision requires explicit widening.
where(singleMask, widened, byteSingle);
// @ts-expect-error Only scalar bounds are supported.
clip(widened, 0, clipped);
void [byteDouble, byteSingle];
const pixels: Uint8ClampedArray = toUint8ClampedArray(byteDouble);
toUint8ClampedArray(byteSingle);
void pixels;
// @ts-expect-error clamped export accepts floating storage only
toUint8ClampedArray(zeros([1], 'int32'));
// @ts-expect-error only floating output is supported
fromUint8Array(new Uint8Array(1), [], 'uint8');
// @ts-expect-error input elements must be unsigned bytes
fromUint8Array(new Uint16Array(1), []);
float32View.copy().reshape([6]).getItem('::-1').flatten();
const materialized32: SupportedNdArray<'float32'> = ascontiguousarray(typedFloat32.getItem(':,::2'));
const materialized64: SupportedNdArray<'float64'> = ascontiguousarray(arrayValue.getItem('::-1')).copy().flatten();
// @ts-expect-error Materialization does not introduce integer support.
ascontiguousarray(zeros([2], 'int32'));
// @ts-expect-error Float32 export is not a Float64Array
const wrongFloatExport: Float64Array = toTypedArray(zeros([2], 'float32'));
const ids32 = array(Int32Array.of(1, 2));
const chosen = [1, 0] as const;
const labels: SupportedNdArray<'int32'> = take(ids32, chosen, 0);
const features32 = array([[1, 2], [3, 4]], 'float32');
const featureOrder = features32.reshape(features32.shape).take(chosen, 1);
const mask32 = all(isfinite(featureOrder), { axis: 1 });
const snapshotMask: Uint8Array = toTypedArray(mask32);
const positions: Int32Array = toTypedArray(flatnonzero(mask32));
const precision: number = featureOrder.item(chosen);
const singleValue: number = array([1], [1], 'float32').item();
const nullable: (number | null)[] = features32.toJSON({ nonFinite: 'null' }).data;
const matrix32: SupportedNdArray<'float32'> = transpose(squeeze(expandDims(features32, -1)), chosen);
const selected32 = ids32.booleanMask(mask32);
const positions32 = argwhere(mask32);
const axes32 = nonzero(mask32);
const alertRows: number[][] = positions32.tolist();
const alertRowsFn: number[][] = tolist(positions32);
const rowPositions: number[] = axes32[0].tolist();
const linearPositions: number[] = tolist(flatnonzero(mask32));
const best = argsort(array([0.4, 0.8]), { descending: true }).getItem(':1');
const bestIds: Int32Array = toTypedArray(take(ids32, best, 0));
const idPairs: Int32Array = toTypedArray(positions32.getItem([[0], [0]]));
void [alertRows, alertRowsFn, rowPositions, linearPositions, bestIds, idPairs];
// @ts-expect-error A coordinate table always has two axes
const wrongRank: number[] = positions32.tolist();
// @ts-expect-error A general Int32 array need not be a coordinate table
const unknownRank: number[][] = tolist(ids32);
const sorted32: SupportedNdArray<'int32'> = sort(selected32);
const q1: number = quantile(new Float64Array(4), 0.25);
const q2: SupportedNdArray<'float64'> = nanquantile(array([4]), [.25,.75] as const);
void [labels, snapshotMask, positions, precision, singleValue, nullable, swapaxes(matrix32,0,1), positions32, axes32, sorted32, q1, q2];
features32.booleanMask(mask32, chosen);
// @ts-expect-error explicit JSON policy must map missing values to null
features32.toJSON({ nonFinite: 'zero' });
// @ts-expect-error quantile requires Float64
quantile(features32, 0.5);
// @ts-expect-error table columns are integer positions
ids32.take(['bad'], 0);
const joinedSingle: SupportedNdArray<'float32'> = concatenate([byteSingle, byteSingle]);
const stackedSingle: SupportedNdArray<'float32'> = stack([byteSingle, byteSingle]);
const horizontalSingle: SupportedNdArray<'float32'> = hstack([byteSingle, byteSingle]);
const verticalSingle: SupportedNdArray<'float32'> = vstack([byteSingle, byteSingle]);
void [joinedSingle, stackedSingle, horizontalSingle, verticalSingle];
// @ts-expect-error joining requires a single floating dtype
concatenate([byteSingle, widened]);
// @ts-expect-error integer joining is unsupported
concatenate([zeros([2, 2], 'int32'), zeros([2, 2], 'int32')]);
tolist(zeros([2], 'int32'));
const typedQuery = array(Float32Array.of(1, 2));
const floatMatch: Float32Array = toTypedArray(matmul(eye(2, 2, 0, 'float32'), typedQuery));
const floatBuffer: Buffer = toBuffer(onesLike(typedQuery));
const restoredVector: Float32Array = toTypedArray(frombuffer(floatBuffer, {dtype: 'float32'}));
const floatZero: 'float32' = zerosLike(typedQuery).dtype;
const intFill: 'int32' = fullLike(array(Int32Array.of(1)), 2).dtype;
const maskData: boolean[] = isfinite(array(new Uint8Array(4), [2, 2])).toJSON().data;
const numericFile = loadNpy(saveNpy(array(new Float64Array(1))));
if (numericFile.dtype === 'float32') toBuffer(numericFile);
zeros(4);
const pixels16: INdArray<'float64'> = array(new Uint16Array(2));
const samples16: INdArray<'float32'> = array(new Int16Array(2)).astype('float32');
void pixels16; void samples16;
// @ts-expect-error No implicit narrowing of 64-bit integers.
array(new BigUint64Array(2));
// @ts-expect-error Only plain floating point and signed int32 files.
saveNpy(isfinite(typedQuery));
// @ts-expect-error No integer toBuffer conversion.
toBuffer(zeros(3, 'int32'));
// @ts-expect-error integer arrays do not expose the transpose capability
zeros([2], 'int32').T;
// @ts-expect-error widening an integer array must not restore float64-only capabilities
widenedInteger.copy();
// @ts-expect-error widening loses the exact source dtype needed to choose a safe cast target
widenedInteger.astype('int32');
// @ts-expect-error private non-DLPack analogue is experimental-only
arrayValue.__dlpack__();
// @ts-expect-error backend storage tokens are not part of the supported facade
arrayValue.bufferPtr();

void invalidAxisResult;

const spectrum: FourierSpectrum = fft(array([1, 0, -1, 0]));
const positive: FourierSpectrum = rfft(spectrum.real);
// @ts-expect-error one-sided transform requires real input
rfft(spectrum);
const reconstructed: typeof spectrum.real = irfft(positive, 4);
// @ts-expect-error a one-sided spectrum does not specify the original length
irfft(positive);
// @ts-expect-error split real and imaginary components are required
irfft(positive.real, 4);
ifft(spectrum);
fft(spectrum);
// @ts-expect-error Both components are required for split input.
ifft({ real: spectrum.real });

const [basis, singular, right] = svd(array([[1, 2], [3, 4]]));
fft(singular);
const [orthogonal, upper] = qr(basis);
qr(orthogonal);
qr(upper);
// @ts-expect-error Reduced QR takes no mode argument.
qr(basis, 'complete');
svd(basis);
svd(right);
// @ts-expect-error Only reduced SVD is supported.
svd(basis, { fullMatrices: true });

const frame = new Float64Array(4);
const response = array([1, 1, 1], 'float64');
const finiteReadings: Float64Array = filterFiniteFloat64(frame);
const finitePrefix: Float64Array = filterFiniteFloat64(frame, new Float64Array(frame.length));
// @ts-expect-error the reusable destination must be Float64
filterFiniteFloat64(frame, new Float32Array(4));
// @ts-expect-error the raw filter requires Float64 input
filterFiniteFloat64(new Float32Array(4));
const filtered: Float64Array = filterFloat64Frame(frame, response, true, new Float64Array(4));
const energies: Float64Array = projectionMeanSquareFloat64(filtered, 2, Float64Array.of(1, 0));
projectionMeanSquareFloat64(filtered, 2, Float64Array.of(1, 0), { centering: 'relative' });
// @ts-expect-error unknown precision policy
projectionMeanSquareFloat64(filtered, 2, Float64Array.of(1, 0), { centering: 'fast' });
interleaveFloat64Into(energies, energies, 1, new Float64Array(2));
copyToFloat64Array(response, new Float64Array(3));
addIntoFloat64Array(response, response, new Float64Array(3));
withFloat64Scope((s: Float64Scope) => {
  const samples: ScopedFloat64 = s.from(frame, [4]);
  const full: ScopedSpectrum = s.fft(samples);
  s.read(full.imag);
  // @ts-expect-error the scoped full transform takes one real vector
  s.fft(full);
  const spectrum: ScopedSpectrum = s.rfft(samples);
  const mask: ScopedMask = s.rowMask(new Uint8Array(4));
  return s.read(s.booleanMask(s.irfft(spectrum, 4), mask));
});
// @ts-expect-error output precision must match
filterFloat64Frame(frame, response, true, new Float32Array(4));
// @ts-expect-error projection requires Float64 weights
projectionMeanSquareFloat64(frame, 2, new Float32Array(2));
// @ts-expect-error a mask cannot escape its computation
withFloat64Scope(s => s.rowMask(new Uint8Array(2)));

const tolerance: CloseOptions = { rtol: 1e-6, atol: 0, equalNan: true };
const matches: SupportedNdArray<'bool'> = isclose(response, 0, tolerance);
const agrees: boolean = allclose(response, response, tolerance);
// @ts-expect-error an array operand is required
allclose(1, 2);
// @ts-expect-error mixed precision needs an explicit cast
isclose(response, fromFloat32Array(Float32Array.of(1), [1]));
const missing: SupportedNdArray<'bool'> = isnan(response);
const varianceIgnoringMissing: number = nanvar(response, { ddof: 1 });
const sensorSpread: SupportedNdArray<'float32'> = nanstd(fromFloat32Array(Float32Array.of(1, 2), [1, 2]), { axis: 0 });
void [missing, varianceIgnoringMissing, sensorSpread];
// @ts-expect-error nonfloating masks cannot be aggregated as readings
nanstd(missing);
// @ts-expect-error only population and sample variance are supported
nanvar(response, { ddof: 2 });
const finite = isfinite(response);
const complete: boolean = all(finite);
const present: boolean = any(finite);
const validCount: number = countNonzero(finite);
void [complete, present, validCount];
// @ts-expect-error numeric inputs require an explicit comparison
countNonzero(response);
const validRows: typeof finite = all(finite, { axis: 0 });
const rowCounts: Int32Array = toTypedArray(countNonzero(finite, { axis: -1, keepdims: true }));
void [validRows, rowCounts];
// @ts-expect-error only one axis is supported
any(finite, { axis: [0] });
const usable = logicalOr(finite, logicalNot(finite));
where(logicalAnd(usable, finite), response, 0);
where(finite, 1, 0);
// @ts-expect-error Conditions must be boolean masks.
where(response, 1, 0);
// @ts-expect-error Truthiness of floating-point data is not implicit.
logicalAnd(finite, response);
// @ts-expect-error Boolean masks are not numeric choices.
where(finite, finite, 0);

withFloat64Scope(s => {
  const matrix = s.from(new Float64Array(6), [2, 3]);
  const columns = [[0, 1], -1] as const;
  const outputs: Float64Array[] = s.readFiniteColumns(matrix, columns);
  s.readFiniteColumns(matrix, columns, outputs);
  // @ts-expect-error Only Float64 output buffers are supported.
  s.readFiniteColumns(matrix, [0], [new Float32Array(2)]);
  return outputs;
});

const logs = log1p(log10(log2(zeros([2], 'float32'))));
const angles = tan(cos(sin(expm1(logs))));
const singleMath: SupportedNdArray<'float32'> = round(trunc(ceil(floor(angles))));
void singleMath;
// @ts-expect-error unary math requires a floating array
sin(zeros([2], 'int32'));
// @ts-expect-error round has no decimals parameter
round(zeros([2]), 2);

const replacements: NanToNumOptions = { nan: -1, posinf: 16, neginf: -16 };
const repaired: SupportedNdArray<'float32'> = nanToNum(singleMath, replacements);
const clippedFrame: SupportedNdArray<'bool'> = isinf(repaired);
isposinf(repaired);
isneginf(repaired);
void clippedFrame;
// @ts-expect-error nonfinite replacement requires a floating array
nanToNum(zeros([1], 'int32'));
// @ts-expect-error the supported API always returns a new array
nanToNum(singleMath, { copy: false });

const repairedFrame = nanToNumWithCounts(new Float32Array(8), 2, replacements, new Float32Array(8));
const samples32: Float32Array = repairedFrame.values;
const samples64: Float64Array = nanToNumWithCounts(new Float64Array(8), 2).values;
void [samples32, samples64];
// @ts-expect-error repair precision must match the source
nanToNumWithCounts(samples32, 2, undefined, samples64);
// @ts-expect-error repair accepts floating buffers only
nanToNumWithCounts(new Int32Array(8), 2);
