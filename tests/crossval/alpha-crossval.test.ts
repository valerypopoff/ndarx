/**
 * Stable alpha cross-validation vs NumPy.
 *
 * This suite is the executable evidence behind every `parity-tested` record in
 * docs/tier1-compatibility.json. It deliberately imports the supported package
 * root only: fixture coverage here must never depend on `ndarx/experimental`.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  NdArray,
  abs,
  add,
  arange,
  array,
  argmax,
  argmin,
  concatenate,
  divide,
  dot,
  equal,
  exp,
  fromInt32Array,
  full,
  greater,
  greaterEqual,
  hstack,
  less,
  lessEqual,
  linspace,
  log,
  matmul,
  max,
  mean,
  min,
  multiply,
  nanmax,
  nanmean,
  nanmin,
  nansum,
  negative,
  notEqual,
  ones,
  power,
  prod,
  sqrt,
  stack,
  std,
  subtract,
  sum,
  take,
  tolist,
  variance,
  vstack,
  zeros,
  type SupportedConstructionDType,
  type SupportedNdArray,
  type SupportedRangeDType,
} from '../../js/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');
const FIXTURES_FILE = join(__dirname, 'fixtures.json');
const MANIFEST_FILE = join(ROOT, 'docs', 'tier1-compatibility.json');

interface ExpectedArray {
  shape: number[];
  dtype: string;
  values: Array<number | string>;
}

interface ExpectedScalar {
  scalar: true;
  value: number | string;
}

interface ExpectedNested {
  nested: unknown;
}

type Expected = ExpectedArray | ExpectedScalar | ExpectedNested;

interface FixtureCase {
  id: string;
  op: string;
  group: string;
  args: Record<string, unknown>;
  expected: Expected;
}

interface Fixtures {
  numpy_version: string;
  cases: FixtureCase[];
}

interface CompatibilityOperation {
  status: string;
  evidence?: {
    numpyFixtures?: {
      ids?: string[];
    };
  };
}

interface CompatibilityManifest {
  operations: CompatibilityOperation[];
}

type AlphaResult =
  | { result: SupportedNdArray }
  | { scalar: number }
  | { nested: unknown };

const fixtures = JSON.parse(readFileSync(FIXTURES_FILE, 'utf8')) as Fixtures;
const manifest = JSON.parse(
  readFileSync(MANIFEST_FILE, 'utf8'),
) as CompatibilityManifest;

const fixtureCasesById = new Map<string, FixtureCase[]>();
for (const fixtureCase of fixtures.cases) {
  const matches = fixtureCasesById.get(fixtureCase.id) ?? [];
  matches.push(fixtureCase);
  fixtureCasesById.set(fixtureCase.id, matches);
}

const referencedIds = manifest.operations
  .filter((operation) => operation.status === 'parity-tested')
  .flatMap((operation) => operation.evidence?.numpyFixtures?.ids ?? []);
const uniqueReferencedIds = [...new Set(referencedIds)];
const selectionErrors: string[] = [];
const selectedCases: FixtureCase[] = [];

for (const id of uniqueReferencedIds) {
  const matches = fixtureCasesById.get(id) ?? [];
  if (matches.length !== 1) {
    selectionErrors.push(
      `${id}: expected exactly one fixture, found ${matches.length}`,
    );
    continue;
  }
  selectedCases.push(matches[0]);
}

function parseValue(value: number | string): number {
  if (typeof value === 'number') return value;
  if (value === 'NaN') return Number.NaN;
  if (value === 'Inf') return Number.POSITIVE_INFINITY;
  if (value === '-Inf') return Number.NEGATIVE_INFINITY;
  throw new Error(`Unknown numeric fixture marker: ${JSON.stringify(value)}`);
}

function parseValues(values: Array<number | string>): number[] {
  return values.map(parseValue);
}

function makeFloatArray(
  data: Array<number | string>,
  shape: number[],
): SupportedNdArray<'float64'> {
  return array(parseValues(data), shape);
}

function runCreation(fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const shape = args.shape as number[];
  const dtype = args.dtype as SupportedConstructionDType | undefined;

  switch (op) {
    case 'array':
      return {
        result: makeFloatArray(
          args.data as Array<number | string>,
          shape,
        ),
      };
    case 'zeros':
      return { result: dtype === undefined ? zeros(shape) : zeros(shape, dtype) };
    case 'ones':
      return { result: dtype === undefined ? ones(shape) : ones(shape, dtype) };
    case 'full':
      return {
        result: dtype === undefined
          ? full(shape, args.fill as number)
          : full(shape, args.fill as number, dtype),
      };
    case 'arange': {
      const start = args.start as number | undefined;
      const stop = args.stop as number;
      const step = args.step as number | undefined;
      const rangeDtype = args.dtype as SupportedRangeDType | undefined;
      if (rangeDtype !== undefined) {
        return {
          result: arange(start ?? 0, stop, step, rangeDtype),
        };
      }
      return {
        result: start === undefined
          ? arange(stop)
          : arange(start, stop, step),
      };
    }
    case 'linspace':
      return {
        result: linspace(
          args.start as number,
          args.stop as number,
          args.num as number,
        ),
      };
    default:
      throw new Error(`Unsupported stable creation fixture: ${op}`);
  }
}

function runReshape(fixtureCase: FixtureCase): AlphaResult {
  const { args } = fixtureCase;
  const source = makeFloatArray(
    args.data as Array<number | string>,
    args.shape as number[],
  );
  return { result: source.reshape(args.new_shape as number[]) };
}

function runTranspose(fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const source = makeFloatArray(
    args.data as Array<number | string>,
    args.shape as number[],
  );
  return { result: op === 'transpose_double' ? source.T.T : source.T };
}

function runFlatten(fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const source = makeFloatArray(
    args.data as Array<number | string>,
    args.shape as number[],
  );
  return {
    result: op === 'flatten_transposed'
      ? source.T.flatten()
      : source.flatten(),
  };
}

function runBinary(fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const left = makeFloatArray(
    args.a as Array<number | string>,
    args.a_shape as number[],
  );
  const right = makeFloatArray(
    args.b as Array<number | string>,
    args.b_shape as number[],
  );

  switch (op) {
    case 'add': return { result: add(left, right) };
    case 'subtract': return { result: subtract(left, right) };
    case 'multiply': return { result: multiply(left, right) };
    case 'divide': return { result: divide(left, right) };
    case 'power': return { result: power(left, right) };
    default: throw new Error(`Unsupported stable binary fixture: ${op}`);
  }
}

function runUnary(fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const source = makeFloatArray(
    args.a as Array<number | string>,
    args.a_shape as number[],
  );

  switch (op) {
    case 'negative': return { result: negative(source) };
    case 'abs': return { result: abs(source) };
    case 'sqrt': return { result: sqrt(source) };
    case 'exp': return { result: exp(source) };
    case 'log': return { result: log(source) };
    default: throw new Error(`Unsupported stable unary fixture: ${op}`);
  }
}

function runComparison(fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const left = makeFloatArray(
    args.a as Array<number | string>,
    args.a_shape as number[],
  );
  const right = makeFloatArray(
    args.b as Array<number | string>,
    args.b_shape as number[],
  );

  switch (op) {
    case 'equal': return { result: equal(left, right) };
    case 'notEqual': return { result: notEqual(left, right) };
    case 'less': return { result: less(left, right) };
    case 'lessEqual': return { result: lessEqual(left, right) };
    case 'greater': return { result: greater(left, right) };
    case 'greaterEqual': return { result: greaterEqual(left, right) };
    default: throw new Error(`Unsupported stable comparison fixture: ${op}`);
  }
}

function runReduction(fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const source = makeFloatArray(
    args.a as Array<number | string>,
    args.a_shape as number[],
  );
  const axis = args.axis as number;
  const keepdims = args.keepdims as boolean | undefined;

  switch (op) {
    case 'sumAll': return { scalar: sum(source) };
    case 'meanAll': return { scalar: mean(source) };
    case 'minAll': return { scalar: min(source) };
    case 'maxAll': return { scalar: max(source) };
    case 'prodAll': return { scalar: prod(source) };
    case 'argminAll': return { scalar: argmin(source) };
    case 'argmaxAll': return { scalar: argmax(source) };
    case 'nansumAll': return { scalar: nansum(source) };
    case 'nanmeanAll': return { scalar: nanmean(source) };
    case 'nanminAll': return { scalar: nanmin(source) };
    case 'nanmaxAll': return { scalar: nanmax(source) };
    case 'sumAxis':
      return {
        result: keepdims === undefined
          ? sum(source, { axis })
          : sum(source, { axis, keepdims }),
      };
    case 'meanAxis':
      return {
        result: keepdims === undefined
          ? mean(source, { axis })
          : mean(source, { axis, keepdims }),
      };
    case 'minAxis': return { result: min(source, { axis }) };
    case 'maxAxis': return { result: max(source, { axis }) };
    case 'prodAxis': return { result: prod(source, { axis }) };
    case 'nansumAxis': return { result: nansum(source, { axis }) };
    case 'nanmeanAxis': return { result: nanmean(source, { axis }) };
    case 'nanminAxis': return { result: nanmin(source, { axis }) };
    case 'nanmaxAxis': return { result: nanmax(source, { axis }) };
    default: throw new Error(`Unsupported stable reduction fixture: ${op}`);
  }
}

function runDotOrMatmul(fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const left = makeFloatArray(
    args.a as Array<number | string>,
    args.a_shape as number[],
  );
  const right = makeFloatArray(
    args.b as Array<number | string>,
    args.b_shape as number[],
  );
  return { result: op === 'dot' ? dot(left, right) : matmul(left, right) };
}

function runGetItem(fixtureCase: FixtureCase): AlphaResult {
  const { args } = fixtureCase;
  const source = makeFloatArray(
    args.data as Array<number | string>,
    args.shape as number[],
  );
  return { result: source.getItem(args.index as number | string) };
}

function runTake(fixtureCase: FixtureCase): AlphaResult {
  const { args } = fixtureCase;
  const source = makeFloatArray(
    args.data as Array<number | string>,
    args.shape as number[],
  );
  return {
    result: take(
      source,
      args.indices as number[],
      args.axis as number,
    ),
  };
}

function runBooleanMask(fixtureCase: FixtureCase): AlphaResult {
  const { args } = fixtureCase;
  const source = makeFloatArray(
    args.data as Array<number | string>,
    args.shape as number[],
  );
  const maskValues = args.mask as number[];
  const maskShape = args.mask_shape as number[];
  const mask = equal(
    array(maskValues, maskShape),
    ones(maskShape),
  );
  return { result: source.booleanMask(mask) };
}

function runAstype(fixtureCase: FixtureCase): AlphaResult {
  const { args } = fixtureCase;
  const values = parseValues(args.data as Array<number | string>);
  const shape = args.shape as number[];
  const from = args.from_dtype as string;
  const target = args.dtype as string;

  if (from === 'bool' && target === 'int32') {
    const source = equal(array(values, shape), ones(shape));
    return { result: source.astype('int32') };
  }
  if (from === 'int32' && target === 'float64') {
    const source = fromInt32Array(new Int32Array(values), shape);
    return { result: source.astype('float64') };
  }
  if (from === 'uint32' && target === 'float32') {
    const isSequence = values.every((value, index) => value === index);
    if (!isSequence) {
      throw new Error('Stable uint32 astype evidence expects a 0..n range source');
    }
    const source = arange(0, values.length, 1, 'uint32');
    return { result: source.astype('float32') };
  }
  if (from === 'float64' && target === 'int32') {
    return { result: array(values, shape).astype('int32') };
  }
  throw new Error(`Unsupported stable astype fixture: ${from} -> ${target}`);
}

function runTolist(fixtureCase: FixtureCase): AlphaResult {
  const { args } = fixtureCase;
  return {
    nested: tolist(makeFloatArray(
      args.data as Array<number | string>,
      args.shape as number[],
    )),
  };
}

function runAlphaWorkflow(fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const nested = args.nested as number[][] | undefined;
  const leftValues = args.left as number[][] | undefined;
  const rightValues = args.right as number[][] | undefined;
  const left = leftValues === undefined ? undefined : array(leftValues, 'float64');
  const right = rightValues === undefined ? undefined : array(rightValues, 'float64');

  switch (op) {
    case 'arrayNested': return { result: array(nested!, 'float64') };
    case 'varianceAll': return { scalar: variance(array(nested!, 'float64')) };
    case 'varianceAxis':
      return {
        result: variance(array(nested!, 'float64'), {
          axis: args.axis as number,
        }),
      };
    case 'stdAll': return { scalar: std(array(nested!, 'float64')) };
    case 'stdAxis':
      return {
        result: std(array(nested!, 'float64'), {
          axis: args.axis as number,
        }),
      };
    case 'copyTransposed':
      return { result: array(nested!, 'float64').T.copy() };
    case 'concatenateAxis0':
      return { result: concatenate([left!, right!], { axis: 0 }) };
    case 'stackAxis0':
      return { result: stack([left!, right!], { axis: 0 }) };
    case 'stackAxis1':
      return { result: stack([left!, right!], { axis: 1 }) };
    case 'vstack': return { result: vstack([left!, right!]) };
    case 'hstack': return { result: hstack([left!, right!]) };
    default: throw new Error(`Unsupported stable alpha workflow fixture: ${op}`);
  }
}

function runCase(fixtureCase: FixtureCase): AlphaResult {
  switch (fixtureCase.group) {
    case 'creation':
    case 'all_dtypes_creation':
      return runCreation(fixtureCase);
    case 'reshape': return runReshape(fixtureCase);
    case 'transpose': return runTranspose(fixtureCase);
    case 'flatten': return runFlatten(fixtureCase);
    case 'binary_ufuncs': return runBinary(fixtureCase);
    case 'unary_ufuncs': return runUnary(fixtureCase);
    case 'comparison_ufuncs': return runComparison(fixtureCase);
    case 'reductions':
    case 'nan_reductions':
    case 'empty_arrays':
      return runReduction(fixtureCase);
    case 'dot':
    case 'matmul':
      return runDotOrMatmul(fixtureCase);
    case 'indexing': return runGetItem(fixtureCase);
    case 'take': return runTake(fixtureCase);
    case 'boolean_mask': return runBooleanMask(fixtureCase);
    case 'astype': return runAstype(fixtureCase);
    case 'tolist': return runTolist(fixtureCase);
    case 'alpha_workflow': return runAlphaWorkflow(fixtureCase);
    default:
      throw new Error(
        `Fixture group is not implemented by the stable alpha runner: ${fixtureCase.group}`,
      );
  }
}

function valuesClose(
  actual: number[],
  expected: number[],
  rtol: number,
  atol: number,
): { pass: boolean; message: string } {
  if (actual.length !== expected.length) {
    return {
      pass: false,
      message: `length mismatch: actual=${actual.length}, expected=${expected.length}`,
    };
  }
  for (let index = 0; index < actual.length; index++) {
    const actualValue = actual[index];
    const expectedValue = expected[index];
    if (Number.isNaN(actualValue) && Number.isNaN(expectedValue)) continue;
    if (Number.isNaN(actualValue) || Number.isNaN(expectedValue)) {
      return {
        pass: false,
        message: `index ${index}: actual=${actualValue}, expected=${expectedValue} (NaN mismatch)`,
      };
    }
    if (actualValue === expectedValue) continue;
    const difference = Math.abs(actualValue - expectedValue);
    const threshold = atol + rtol * Math.abs(expectedValue);
    if (difference > threshold) {
      return {
        pass: false,
        message: `index ${index}: actual=${actualValue}, expected=${expectedValue}, difference=${difference}, threshold=${threshold}`,
      };
    }
  }
  return { pass: true, message: 'values match' };
}

function verifyCase(fixtureCase: FixtureCase, actual: AlphaResult): void {
  const { expected } = fixtureCase;
  if ('scalar' in expected) {
    expect(actual).toHaveProperty('scalar');
    const comparison = valuesClose(
      [(actual as { scalar: number }).scalar],
      [parseValue(expected.value)],
      1e-7,
      1e-14,
    );
    expect(comparison.pass, comparison.message).toBe(true);
    return;
  }
  if ('nested' in expected) {
    expect(actual).toEqual({ nested: expected.nested });
    return;
  }

  expect(actual).toHaveProperty('result');
  const result = (actual as { result: SupportedNdArray }).result;
  expect(result).toBeInstanceOf(NdArray);
  expect([...result.shape]).toEqual(expected.shape);
  // The shared comparison fixtures store 0/1 values as float64 because the
  // legacy broad runner casts comparison outputs before checking them. The
  // supported facade's contracted output is bool, so assert that runtime dtype
  // while reusing the fixture's numeric values.
  const runtimeDtype = fixtureCase.group === 'comparison_ufuncs'
    ? 'bool'
    : expected.dtype;
  expect(result.dtype).toBe(runtimeDtype);

  const comparison = valuesClose(
    Array.from(result.toF64Array()),
    parseValues(expected.values),
    expected.dtype === 'float32' ? 1e-5 : 1e-7,
    expected.dtype === 'float32' ? 1e-6 : 1e-14,
  );
  expect(comparison.pass, comparison.message).toBe(true);
}

describe(
  `Stable alpha cross-validation vs NumPy ${fixtures.numpy_version}`,
  () => {
    it('resolves every parity-tested fixture ID exactly once', () => {
      expect(referencedIds.length).toBeGreaterThan(0);
      expect(selectionErrors).toEqual([]);
      expect(selectedCases).toHaveLength(uniqueReferencedIds.length);
    });

    for (const fixtureCase of selectedCases) {
      it(`${fixtureCase.id} (${fixtureCase.group}/${fixtureCase.op})`, () => {
        verifyCase(fixtureCase, runCase(fixtureCase));
      });
    }
  },
);
