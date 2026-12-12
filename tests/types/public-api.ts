import {
  NdarxError,
  add,
  argmax,
  array,
  arrayFromFlat,
  ascontiguousarray,
  divide,
  fromFloat32Array,
  frombuffer,
  concatenate,
  hstack,
  linspace,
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
import type { DTypeLike } from 'ndarx/experimental';

const arrayValue = array([[1, 2], [3, 4]], 'float64');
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
// @ts-expect-error alpha reductions accept one axis, not a multi-axis list
sum(arrayValue, { axis: [0, 1] });
// @ts-expect-error axis must be numeric
sum(arrayValue, { axis: '0' });
// Every already axis-capable reduction supports keepdims.
min(arrayValue, { axis: 0, keepdims: true });
const sampleAxisStd: INdArray = std(arrayValue, { axis: 1, ddof: 1, keepdims: true });
void sampleAxisStd;
// @ts-expect-error index reductions are scalar-only in the alpha contract
argmax(arrayValue, { axis: 0 });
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
// @ts-expect-error floating view capabilities are excluded on int32 arrays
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
// @ts-expect-error Float32 index reductions are outside this slice
argmax(zeros([2], 'float32'));
// @ts-expect-error Buffer export is float64-only
toBuffer(zeros([2], 'int32'));
const float32Export: Float32Array = toTypedArray(zeros([2], 'float32'));
const float32View: SupportedNdArray<'float32'> = zeros([2, 3], 'float32').T;
const typedFloat32: SupportedNdArray<'float32'> = fromFloat32Array(new Float32Array(6), [2, 3]);
float32View.copy().reshape([6]).getItem('::-1').flatten();
const materialized32: SupportedNdArray<'float32'> = ascontiguousarray(typedFloat32.getItem(':,::2'));
const materialized64: SupportedNdArray<'float64'> = ascontiguousarray(arrayValue.getItem('::-1')).copy().flatten();
// @ts-expect-error Materialization does not introduce integer support.
ascontiguousarray(zeros([2], 'int32'));
// @ts-expect-error Float32 export is not a Float64Array
const wrongFloatExport: Float64Array = toTypedArray(zeros([2], 'float32'));
// @ts-expect-error free take is float64-only
take(zeros([2], 'int32'), [0], 0);
// @ts-expect-error joining is float64-only
concatenate([zeros([2, 2], 'int32'), zeros([2, 2], 'int32')]);
// @ts-expect-error free tolist is limited to supported floating dtypes
tolist(zeros([2], 'int32'));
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
