/**
 * Shared stable-alpha fixture execution and observation.
 *
 * This module intentionally has no filesystem, environment, Vitest, or backend
 * imports. Callers inject the supported package root so the same operation,
 * serialization, tolerance, facade, aliasing, error, and diagnostics logic can
 * run in Vitest and in fresh native/Wasm processes.
 */

import type {
  SupportedConstructionDType,
  SupportedNdArray,
  SupportedRangeDType,
} from '../../js/index.js';

export type AlphaApi = typeof import('../../js/index.js');
export type EncodedNumber = number | 'NaN' | 'Infinity' | '-Infinity' | '-0';
export type FixtureNumber = EncodedNumber | 'Inf' | '-Inf';

export interface ExpectedArray {
  shape: number[];
  dtype: string;
  values: FixtureNumber[];
}

export interface ExpectedScalar {
  scalar: true;
  value: FixtureNumber;
}

export interface ExpectedNested {
  nested: unknown;
}

export type Expected = ExpectedArray | ExpectedScalar | ExpectedNested;

export interface FixtureCase {
  id: string;
  op: string;
  group: string;
  args: Record<string, unknown>;
  expected: Expected;
  api?: string;
  family?: string;
  scenario?: string;
  seed_id?: string;
  draw?: number;
  comparison?: AlphaComparisonPolicy;
}

export interface AlphaComparisonPolicy {
  rtol: number;
  atol: number;
  signedZeroExact: true;
  nanEqual: true;
}

export interface Fixtures {
  numpy_version: string;
  total_cases?: number;
  cases: FixtureCase[];
}

export interface CompatibilityOperation {
  status: string;
  evidence?: {
    numpyFixtures?: {
      ids?: string[];
    };
  };
}

export interface CompatibilityManifest {
  numpyReference?: {
    version?: string;
    fixtureFile?: string;
  };
  randomizedReference?: {
    fixtureFile?: string;
  };
  operations: CompatibilityOperation[];
}

export interface AlphaFixtureSelection {
  referencedIds: string[];
  uniqueReferencedIds: string[];
  selectedCases: FixtureCase[];
  errors: string[];
}

export interface AlphaArrayObservation {
  kind: 'array';
  dtype: string;
  shape: number[];
  strides: number[];
  size: number;
  nbytes: number;
  itemSize: number;
  isView: boolean;
  isCContiguous: boolean;
  isFContiguous: boolean;
  values: EncodedNumber[];
  facade: {
    isSupportedInstance: boolean;
    rawMutationMethodHidden: boolean;
    shapeFrozen: boolean;
    shapeReferentiallyStable: boolean;
    stridesFrozen: boolean;
    stridesReferentiallyStable: boolean;
  };
}

export interface AlphaScalarObservation {
  kind: 'scalar';
  value: EncodedNumber;
}

export interface AlphaNestedObservation {
  kind: 'nested';
  value: unknown;
}

export type AlphaFixtureObservation =
  | AlphaArrayObservation
  | AlphaScalarObservation
  | AlphaNestedObservation;

export interface AlphaErrorObservation {
  threw: boolean;
  name?: string;
  code?: string | null;
  category?: string;
}

export interface AlphaContractObservation {
  backend: {
    tier: 'native' | 'wasm';
    wasmFlavor: 'scalar' | 'simd' | 'relaxed-simd' | null;
    nativeFallbackReason: string | null;
  };
  aliasing: {
    transposeShares: boolean;
    reverseShares: boolean;
    copyShares: boolean;
    broadcastShares: boolean;
    transposeIsView: boolean;
    reverseIsView: boolean;
    copyIsView: boolean;
    broadcastIsView: boolean;
  };
  errors: {
    raggedArray: AlphaErrorObservation;
    invalidReshape: AlphaErrorObservation;
    invalidBroadcast: AlphaErrorObservation;
    mutateFacade: AlphaErrorObservation;
    fractionalIntegerRange: AlphaErrorObservation;
  };
  surface: {
    isSupportedInstance: boolean;
    rawMutationMethodHidden: boolean;
    shapeFrozen: boolean;
    shapeReferentiallyStable: boolean;
    stridesFrozen: boolean;
    stridesReferentiallyStable: boolean;
  };
  diagnostics: {
    packageName: boolean;
    packageVersion: boolean;
    backendMatchesExports: boolean;
    aliasesEqual: boolean;
    platformPackageConsistent: boolean;
    runtimeNodeMatches: boolean;
    currentDirectoryHidden: boolean;
    resultFrozen: boolean;
    backendFrozen: boolean;
  };
}

export interface AlphaRuntimeContext {
  nodeVersion: string;
  cwd: string;
}

type AlphaResult =
  | { result: SupportedNdArray }
  | { scalar: number }
  | { nested: unknown };

export function selectAlphaFixtureCases(
  fixtures: Fixtures,
  manifest: CompatibilityManifest,
  expectedFixtureFile?: string,
): AlphaFixtureSelection {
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
  const errors: string[] = [];
  if (expectedFixtureFile !== undefined) {
    const fixtureFile = manifest.numpyReference?.fixtureFile;
    const expectedNumpyVersion = manifest.numpyReference?.version;
    if (typeof fixtureFile !== 'string' || fixtureFile.trim() === '') {
      errors.push('manifest has no numpyReference.fixtureFile');
    } else if (fixtureFile !== expectedFixtureFile) {
      errors.push(
        `manifest fixture file ${JSON.stringify(fixtureFile)} does not match `
          + `the checked-in stable path ${JSON.stringify(expectedFixtureFile)}`,
      );
    }
    if (typeof expectedNumpyVersion !== 'string' || expectedNumpyVersion.trim() === '') {
      errors.push('manifest has no numpyReference.version');
    } else if (fixtures.numpy_version !== expectedNumpyVersion) {
      errors.push(
        `fixture NumPy version ${JSON.stringify(fixtures.numpy_version)} does not match `
          + `manifest ${JSON.stringify(expectedNumpyVersion)}`,
      );
    }
  }
  if (fixtures.total_cases !== undefined && fixtures.total_cases !== fixtures.cases.length) {
    errors.push(
      `fixture corpus count mismatch: metadata=${JSON.stringify(fixtures.total_cases)}, `
        + `loaded=${fixtures.cases.length}`,
    );
  }
  const selectedCases: FixtureCase[] = [];

  for (const id of uniqueReferencedIds) {
    const matches = fixtureCasesById.get(id) ?? [];
    if (matches.length !== 1) {
      errors.push(`${id}: expected exactly one fixture, found ${matches.length}`);
      continue;
    }
    selectedCases.push(matches[0]);
  }

  return { referencedIds, uniqueReferencedIds, selectedCases, errors };
}

export function encodeNumber(value: number): EncodedNumber {
  if (Number.isNaN(value)) return 'NaN';
  if (value === Number.POSITIVE_INFINITY) return 'Infinity';
  if (value === Number.NEGATIVE_INFINITY) return '-Infinity';
  if (Object.is(value, -0)) return '-0';
  return value;
}

function decodeNumber(value: number | string): number {
  if (typeof value === 'number') return value;
  if (value === 'NaN') return Number.NaN;
  if (value === 'Inf' || value === 'Infinity') return Number.POSITIVE_INFINITY;
  if (value === '-Inf' || value === '-Infinity') return Number.NEGATIVE_INFINITY;
  if (value === '-0') return -0;
  throw new Error(`Unknown numeric fixture marker: ${JSON.stringify(value)}`);
}

function decodeNumbers(values: Array<number | string>): number[] {
  return values.map(decodeNumber);
}

function encodeNested(value: unknown): unknown {
  if (typeof value === 'number') return encodeNumber(value);
  if (Array.isArray(value)) return value.map(encodeNested);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [key, encodeNested(nested)]),
    );
  }
  return value;
}

function makeFloatArray(
  api: AlphaApi,
  data: Array<number | string>,
  shape: number[],
): SupportedNdArray<'float64'> {
  return api.array(decodeNumbers(data), shape);
}

/** Bounded view construction: fixtures must exercise views, not copied values. */
export function makeAlphaOperand(
  api: AlphaApi,
  data: Array<number | string>,
  shape: number[],
  layout?: unknown,
): SupportedNdArray<'float64'> {
  return applyFixtureLayout(makeFloatArray(api, data, shape), layout, {
    transpose: array => array.T,
    slice: (array, index) => array.getItem(index),
    broadcast: (array, outputShape) => api.broadcastTo(array, outputShape),
  });
}

/** One descriptor interpreter for the supported and broad experimental suites. */
export function applyFixtureLayout<T>(array: T, layout: unknown, transforms: {
  transpose: (array: T) => T;
  slice: (array: T, index: string) => T;
  broadcast: (array: T, shape: number[]) => T;
}): T {
  if (layout === undefined) return array;
  const steps = layout === 'transpose' ? [{ kind: 'transpose' }] : layout;
  if (!Array.isArray(steps) || steps.length === 0 || steps.length > 3) {
    throw new Error('fixture layout requires one to three explicit view transforms');
  }
  for (const step of steps) {
    if (!step || typeof step !== 'object' || Array.isArray(step)) throw new Error('invalid fixture layout transform');
    const keys = Object.keys(step).sort().join(',');
    if (step.kind === 'transpose' && keys === 'kind') {
      array = transforms.transpose(array);
    } else if (step.kind === 'slice' && keys === 'index,kind'
      && typeof step.index === 'string' && step.index.length > 0 && step.index.length <= 256) {
      array = transforms.slice(array, step.index);
    } else if (step.kind === 'broadcast' && keys === 'kind,shape'
      && Array.isArray(step.shape) && step.shape.length <= 3
      && step.shape.every((dimension: unknown) => typeof dimension === 'number'
        && Number.isSafeInteger(dimension) && dimension >= 0 && dimension <= 256)
      && step.shape.reduce((size: number, dimension: number) => size * dimension, 1) <= 256) {
      array = transforms.broadcast(array, step.shape);
    } else {
      throw new Error('invalid or out-of-budget fixture layout transform');
    }
  }
  return array;
}

function runCreation(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const shape = args.shape as number[];
  const dtype = args.dtype as SupportedConstructionDType | undefined;

  switch (op) {
    case 'array':
      return {
        result: makeFloatArray(
          api,
          args.data as Array<number | string>,
          shape,
        ),
      };
    case 'zeros':
      return { result: dtype === undefined ? api.zeros(shape) : api.zeros(shape, dtype) };
    case 'ones':
      return { result: dtype === undefined ? api.ones(shape) : api.ones(shape, dtype) };
    case 'full':
      return {
        result: dtype === undefined
          ? api.full(shape, args.fill as number)
          : api.full(shape, args.fill as number, dtype),
      };
    case 'arange': {
      const start = args.start as number | undefined;
      const stop = args.stop as number;
      const step = args.step as number | undefined;
      const rangeDtype = args.dtype as SupportedRangeDType | undefined;
      if (rangeDtype !== undefined) {
        return { result: api.arange(start ?? 0, stop, step, rangeDtype) };
      }
      return {
        result: start === undefined
          ? api.arange(stop)
          : api.arange(start, stop, step),
      };
    }
    case 'linspace':
      return {
        result: api.linspace(
          args.start as number,
          args.stop as number,
          args.num as number,
        ),
      };
    default:
      throw new Error(`Unsupported stable creation fixture: ${op}`);
  }
}

function runReshape(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args } = fixtureCase;
  const source = makeFloatArray(
    api,
    args.data as Array<number | string>,
    args.shape as number[],
  );
  return { result: source.reshape(args.new_shape as number[]) };
}

function runTranspose(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const source = makeFloatArray(
    api,
    args.data as Array<number | string>,
    args.shape as number[],
  );
  return { result: op === 'transpose_double' ? source.T.T : source.T };
}

function runFlatten(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const source = makeFloatArray(
    api,
    args.data as Array<number | string>,
    args.shape as number[],
  );
  return { result: op === 'flatten_transposed' ? source.T.flatten() : source.flatten() };
}

function runBinary(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const left = makeAlphaOperand(api, args.a as Array<number | string>, args.a_shape as number[], args.a_layout);
  const scalar = args.scalar as number | undefined;
  const scalarOnLeft = args.scalar_position === 'left';
  if (scalar !== undefined) {
    switch (op) {
      case 'add': return { result: scalarOnLeft ? api.add(scalar, left) : api.add(left, scalar) };
      case 'subtract': return { result: scalarOnLeft ? api.subtract(scalar, left) : api.subtract(left, scalar) };
      case 'multiply': return { result: scalarOnLeft ? api.multiply(scalar, left) : api.multiply(left, scalar) };
      case 'divide': return { result: scalarOnLeft ? api.divide(scalar, left) : api.divide(left, scalar) };
      case 'power': return { result: scalarOnLeft ? api.power(scalar, left) : api.power(left, scalar) };
      default: throw new Error(`Unsupported stable scalar binary fixture: ${op}`);
    }
  }
  const right = makeAlphaOperand(api, args.b as Array<number | string>, args.b_shape as number[], args.b_layout);

  switch (op) {
    case 'add': return { result: api.add(left, right) };
    case 'subtract': return { result: api.subtract(left, right) };
    case 'multiply': return { result: api.multiply(left, right) };
    case 'divide': return { result: api.divide(left, right) };
    case 'power': return { result: api.power(left, right) };
    default: throw new Error(`Unsupported stable binary fixture: ${op}`);
  }
}

function runUnary(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const base = makeFloatArray(api, args.a as Array<number | string>, args.a_shape as number[]);
  const source = args.a_layout === 'transpose' ? base.T : base;

  switch (op) {
    case 'negative': return { result: api.negative(source) };
    case 'abs': return { result: api.abs(source) };
    case 'sqrt': return { result: api.sqrt(source) };
    case 'exp': return { result: api.exp(source) };
    case 'log': return { result: api.log(source) };
    default: throw new Error(`Unsupported stable unary fixture: ${op}`);
  }
}

function runComparison(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const left = makeFloatArray(api, args.a as Array<number | string>, args.a_shape as number[]);
  const right = makeFloatArray(api, args.b as Array<number | string>, args.b_shape as number[]);

  switch (op) {
    case 'equal': return { result: api.equal(left, right) };
    case 'notEqual': return { result: api.notEqual(left, right) };
    case 'less': return { result: api.less(left, right) };
    case 'lessEqual': return { result: api.lessEqual(left, right) };
    case 'greater': return { result: api.greater(left, right) };
    case 'greaterEqual': return { result: api.greaterEqual(left, right) };
    default: throw new Error(`Unsupported stable comparison fixture: ${op}`);
  }
}

function runReduction(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const source = makeAlphaOperand(api, args.a as Array<number | string>, args.a_shape as number[], args.a_layout);
  const axis = args.axis as number;
  const keepdims = args.keepdims as boolean | undefined;

  switch (op) {
    case 'nanmedian':
    case 'nanpercentile':
    case 'median':
    case 'percentile': {
      const options = axis === undefined ? undefined : { axis, keepdims };
      const value = op === 'median' || op === 'nanmedian' ? api[op](source, options)
        : api[op](source, args.q as number | number[], options);
      return typeof value === 'number' ? { scalar: value } : { result: value };
    }
    case 'sumAll': return { scalar: api.sum(source) };
    case 'meanAll': return { scalar: api.mean(source) };
    case 'minAll': return { scalar: api.min(source) };
    case 'maxAll': return { scalar: api.max(source) };
    case 'prodAll': return { scalar: api.prod(source) };
    case 'argminAll': return { scalar: api.argmin(source) };
    case 'argmaxAll': return { scalar: api.argmax(source) };
    case 'nansumAll': return { scalar: api.nansum(source) };
    case 'nanmeanAll': return { scalar: api.nanmean(source) };
    case 'nanminAll': return { scalar: api.nanmin(source) };
    case 'nanmaxAll': return { scalar: api.nanmax(source) };
    case 'sumAxis':
      return {
        result: keepdims === undefined
          ? api.sum(source, { axis })
          : api.sum(source, { axis, keepdims }),
      };
    case 'meanAxis':
      return {
        result: keepdims === undefined
          ? api.mean(source, { axis })
          : api.mean(source, { axis, keepdims }),
      };
    case 'minAxis': return { result: api.min(source, { axis, keepdims }) };
    case 'maxAxis': return { result: api.max(source, { axis, keepdims }) };
    case 'prodAxis': return { result: api.prod(source, { axis, keepdims }) };
    case 'nansumAxis': return { result: api.nansum(source, { axis, keepdims }) };
    case 'nanmeanAxis': return { result: api.nanmean(source, { axis, keepdims }) };
    case 'nanminAxis': return { result: api.nanmin(source, { axis, keepdims }) };
    case 'nanmaxAxis': return { result: api.nanmax(source, { axis, keepdims }) };
    default: throw new Error(`Unsupported stable reduction fixture: ${op}`);
  }
}

function runLinearAlgebra(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  const left = makeAlphaOperand(api, args.a as Array<number | string>, args.a_shape as number[], args.a_layout);
  if (op === 'irfft') {
    const imag = makeAlphaOperand(api, args.imag as number[], args.a_shape as number[], undefined);
    return { result: api.irfft({ real: left, imag }, args.n as number) };
  }
  if (op === 'fft' || op === 'ifft' || op === 'rfft') {
    const input = args.imag === undefined ? left : {
      real: left, imag: makeAlphaOperand(api, args.imag as number[], args.a_shape as number[], undefined),
    };
    const z = op === 'rfft' ? api.rfft(left) : api[op](input);
    return { result: api.stack([z.real, z.imag]) };
  }
  if (op === 'qr') return { result: api.abs(api.qr(left)[1]) };
  if (op === 'svd') return { result: api.svd(left)[1] };
  if (op === 'corrcoef') return { result: api.corrcoef(left) };
  if (op === 'cov') return { result: api.cov(left) };
  if (op === 'cholesky') return { result: api.cholesky(left) };
  const right = makeAlphaOperand(api, args.b as Array<number | string>, args.b_shape as number[], args.b_layout);
  if (op === 'solve') return { result: api.solve(left, right) };
  if (op === 'lstsq') return { result: api.lstsq(left, right) };
  return { result: op === 'dot' ? api.dot(left, right) : api.matmul(left, right) };
}

function runGetItem(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args } = fixtureCase;
  const source = makeAlphaOperand(
    api,
    args.data as Array<number | string>,
    args.shape as number[],
    args.layout,
  );
  return { result: source.getItem(args.index as number | string) };
}

function runTake(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args } = fixtureCase;
  const source = makeAlphaOperand(
    api,
    args.data as Array<number | string>,
    args.shape as number[],
    args.layout,
  );
  return { result: api.take(source, args.indices as number[], args.axis as number) };
}

function runBooleanMask(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args } = fixtureCase;
  const source = makeAlphaOperand(
    api,
    args.data as Array<number | string>,
    args.shape as number[],
    args.layout,
  );
  const maskShape = args.mask_shape as number[];
  const mask = api.equal(
    api.array(args.mask as number[], maskShape),
    api.ones(maskShape),
  );
  return { result: args.columns === undefined ? source.booleanMask(mask)
    : source.booleanMask(mask, args.columns as number[]) };
}

function runAstype(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args } = fixtureCase;
  const values = decodeNumbers(args.data as Array<number | string>);
  const shape = args.shape as number[];
  const from = args.from_dtype as string;
  const target = args.dtype as string;

  if (from === 'bool' && target === 'int32') {
    const source = api.equal(api.array(values, shape), api.ones(shape));
    return { result: source.astype('int32') };
  }
  if (from === 'int32' && target === 'float64') {
    const source = api.fromInt32Array(new Int32Array(values), shape);
    return { result: source.astype('float64') };
  }
  if (from === 'float32' && target === 'float64') {
    return { result: api.fromFloat32Array(new Float32Array(values), shape).astype('float64') };
  }
  if (from === 'uint32' && target === 'float32') {
    if (!values.every((value, index) => value === index)) {
      throw new Error('Stable uint32 astype evidence expects a 0..n range source');
    }
    return { result: api.arange(0, values.length, 1, 'uint32').astype('float32') };
  }
  if (from === 'float64' && target === 'int32') {
    return { result: api.array(values, shape).astype('int32') };
  }
  throw new Error(`Unsupported stable astype fixture: ${from} -> ${target}`);
}

function runTolist(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args } = fixtureCase;
  return {
    nested: api.tolist(makeFloatArray(
      api,
      args.data as Array<number | string>,
      args.shape as number[],
    )),
  };
}

function runAlphaWorkflow(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  const { args, op } = fixtureCase;
  if (op === 'materialize') {
    const data = decodeNumbers(args.a as FixtureNumber[]);
    const shape = args.a_shape as number[];
    if (args.dtype !== 'float32' && args.dtype !== 'float64') throw new Error('Invalid view dtype');
    const source = args.dtype === 'float32'
      ? api.fromFloat32Array(Float32Array.from(data), shape)
      : api.fromFloat64Array(Float64Array.from(data), shape);
    const view = applyFixtureLayout<SupportedNdArray<'float32' | 'float64'>>(source, args.layout, {
      transpose: x => x.T,
      slice: (x, index) => x.getItem(index),
      broadcast: (x, outputShape) => api.broadcastTo(x, outputShape),
    });
    switch (args.method) {
      case 'copy': return { result: view.copy() };
      case 'flatten': return { result: view.flatten() };
      case 'ascontiguousarray': return { result: api.ascontiguousarray(view) };
      default: throw new Error('Invalid materialization method');
    }
  }
  if (op.startsWith('float32')) {
    const source = api.fromFloat32Array(Float32Array.from(decodeNumbers(args.a as Array<number | string>)), args.a_shape as number[]);
    switch (op) {
      case 'float32Import': return { result: source };
      case 'float32Copy': return { result: source.T.copy() };
      case 'float32Transpose': return { result: source.T };
      case 'float32Reshape': return { result: source.reshape(args.shape as number[]) };
      case 'float32Flatten': return { result: source.T.flatten() };
      case 'float32GetItem': return { result: source.getItem(args.index as string) };
      case 'float32Broadcast': return { result: api.broadcastTo(source, args.shape as number[]) };
      case 'float32Ascontiguous': return { result: api.ascontiguousarray(source.T) };
      case 'float32Tolist': return { nested: api.tolist(source) };
      case 'float32Kernel': {
        const left = args.a_layout === 'transpose' ? source.T
          : args.index !== undefined ? source.getItem(args.index as string) : source;
        const kernel = args.kernel as string;
        switch (kernel) {
          case 'add': case 'subtract': case 'multiply': case 'divide': case 'power': {
            if (args.scalar !== undefined) return { result: args.scalar_left
              ? api[kernel](args.scalar as number, left) : api[kernel](left, args.scalar as number) };
            const right = api.fromFloat32Array(Float32Array.from(decodeNumbers(args.b as Array<number | string>)), args.b_shape as number[]);
            return { result: api[kernel](left, right) };
          }
          case 'negative': case 'abs': case 'sqrt': case 'exp': case 'log': return { result: api[kernel](left) };
          case 'sum': case 'mean': case 'min': case 'max': case 'prod': case 'nansum': case 'nanmean': case 'nanmin': case 'nanmax':
            return args.axis === undefined ? { scalar: api[kernel](left) }
              : { result: api[kernel](left, { axis: args.axis as number, keepdims: args.keepdims as boolean | undefined }) };
          case 'variance': case 'std':
            return args.axis === undefined ? { scalar: api[kernel](left, { ddof: args.ddof as 0 | 1 | undefined }) }
              : { result: api[kernel](left, { axis: args.axis as number, ddof: args.ddof as 0 | 1 | undefined, keepdims: args.keepdims as boolean | undefined }) };
          case 'matmul': {
            const right = api.fromFloat32Array(Float32Array.from(decodeNumbers(args.b as Array<number | string>)), args.b_shape as number[]);
            return { result: api.matmul(left, right) };
          }
          case 'pipeline': {
            const normalized = api.divide(api.subtract(left, api.mean(left, { axis: 0 })), api.std(left, { axis: 0 }));
            return { result: api.matmul(normalized.T, normalized) };
          }
          default: throw new Error(`Unknown Float32 kernel: ${kernel}`);
        }
      }
      default: throw new Error(`Unsupported Float32 interchange fixture: ${op}`);
    }
  }
  const nested = args.nested as number[][] | undefined;
  const statisticSource = () => args.a === undefined ? api.array(nested!, 'float64')
    : makeAlphaOperand(api, args.a as Array<number | string>, args.a_shape as number[], args.a_layout);
  const ddof = args.ddof as 0 | 1 | undefined;
  const leftValues = args.left as number[][] | undefined;
  const rightValues = args.right as number[][] | undefined;
  const left = leftValues === undefined ? undefined : api.array(leftValues, 'float64');
  const right = rightValues === undefined ? undefined : api.array(rightValues, 'float64');
  const joinInputs = (args.arrays as Array<{
    data: Array<number | string>;
    shape: number[];
    layout?: string;
  }> | undefined)?.map((input) => {
    const base = makeFloatArray(api, input.data, input.shape);
    return input.layout === 'transpose' ? base.T : base;
  });

  switch (op) {
    case 'arrayNested': return { result: api.array(nested!, 'float64') };
    case 'varianceAll': return { scalar: api.variance(statisticSource(), { ddof }) };
    case 'varianceAxis':
      return { result: api.variance(statisticSource(), { axis: args.axis as number, ddof, keepdims: args.keepdims as boolean | undefined }) };
    case 'stdAll': return { scalar: api.std(statisticSource(), { ddof }) };
    case 'stdAxis':
      return { result: api.std(statisticSource(), { axis: args.axis as number, ddof, keepdims: args.keepdims as boolean | undefined }) };
    case 'copyTransposed': return { result: api.array(nested!, 'float64').T.copy() };
    case 'concatenateAxis0': return { result: api.concatenate([left!, right!], { axis: 0 }) };
    case 'stackAxis0': return { result: api.stack([left!, right!], { axis: 0 }) };
    case 'stackAxis1': return { result: api.stack([left!, right!], { axis: 1 }) };
    case 'vstack': return { result: api.vstack([left!, right!]) };
    case 'hstack': return { result: api.hstack([left!, right!]) };
    case 'concatenateJoin': return { result: api.concatenate(joinInputs!, { axis: args.axis as number }) };
    case 'stackJoin': return { result: api.stack(joinInputs!, { axis: args.axis as number }) };
    case 'vstackJoin': return { result: api.vstack(joinInputs!) };
    case 'hstackJoin': return { result: api.hstack(joinInputs!) };
    default: throw new Error(`Unsupported stable alpha workflow fixture: ${op}`);
  }
}

function runAlphaFixture(api: AlphaApi, fixtureCase: FixtureCase): AlphaResult {
  switch (fixtureCase.group) {
    case 'creation':
    case 'all_dtypes_creation':
      return runCreation(api, fixtureCase);
    case 'reshape': return runReshape(api, fixtureCase);
    case 'transpose': return runTranspose(api, fixtureCase);
    case 'flatten': return runFlatten(api, fixtureCase);
    case 'binary_ufuncs': return runBinary(api, fixtureCase);
    case 'unary_ufuncs': return runUnary(api, fixtureCase);
    case 'comparison_ufuncs': return runComparison(api, fixtureCase);
    case 'where': {
      const { cond, cond_shape, x, x_shape, y, y_shape } = fixtureCase.args;
      const mask = api.equal(makeFloatArray(api, cond as FixtureNumber[], cond_shape as number[]), 1);
      return { result: api.where(mask, makeFloatArray(api, x as FixtureNumber[], x_shape as number[]),
        makeFloatArray(api, y as FixtureNumber[], y_shape as number[])) };
    }
    case 'clip': {
      const { data, shape, min, max } = fixtureCase.args;
      const source = makeFloatArray(api, data as FixtureNumber[], shape as number[]);
      return { result: api.clip(source, (min ?? null) as number | null, (max ?? null) as number | null) };
    }
    case 'reductions':
    case 'nanmedian':
    case 'nanpercentile':
    case 'median':
    case 'percentile':
    case 'reduction_keepdims_3d':
    case 'nan_reductions':
    case 'empty_arrays':
      return runReduction(api, fixtureCase);
    case 'dot':
    case 'matmul':
    case 'fft':
    case 'irfft':
    case 'rfft':
    case 'ifft':
    case 'qr':
    case 'svd':
    case 'corrcoef':
    case 'cov':
    case 'cholesky':
    case 'solve':
    case 'lstsq':
      return runLinearAlgebra(api, fixtureCase);
    case 'indexing': return runGetItem(api, fixtureCase);
    case 'take': return runTake(api, fixtureCase);
    case 'boolean_mask': return runBooleanMask(api, fixtureCase);
    case 'astype': return runAstype(api, fixtureCase);
    case 'tolist': return runTolist(api, fixtureCase);
    case 'alpha_workflow': return runAlphaWorkflow(api, fixtureCase);
    default:
      throw new Error(
        `Fixture group is not implemented by the stable alpha runner: ${fixtureCase.group}`,
      );
  }
}

function observeArray(api: AlphaApi, result: SupportedNdArray): AlphaArrayObservation {
  const shape = result.shape;
  const strides = result.strides;
  return {
    kind: 'array',
    dtype: result.dtype,
    shape: [...shape],
    strides: [...strides],
    size: result.size,
    nbytes: result.nbytes,
    itemSize: result.itemSize,
    isView: result.isView,
    isCContiguous: result.isCContiguous,
    isFContiguous: result.isFContiguous,
    values: Array.from(result.toF64Array(), encodeNumber),
    facade: {
      isSupportedInstance: result instanceof api.NdArray,
      rawMutationMethodHidden:
        typeof (result as unknown as Record<string, unknown>).setItemScalar === 'undefined',
      shapeFrozen: Object.isFrozen(shape),
      shapeReferentiallyStable: shape === result.shape,
      stridesFrozen: Object.isFrozen(strides),
      stridesReferentiallyStable: strides === result.strides,
    },
  };
}

export function observeAlphaFixture(
  api: AlphaApi,
  fixtureCase: FixtureCase,
): AlphaFixtureObservation {
  const actual = runAlphaFixture(api, fixtureCase);
  if ('result' in actual) return observeArray(api, actual.result);
  if ('scalar' in actual) return { kind: 'scalar', value: encodeNumber(actual.scalar) };
  return { kind: 'nested', value: encodeNested(actual.nested) };
}

function valuesClose(
  actual: Array<number | string>,
  expected: Array<number | string>,
  rtol: number,
  atol: number,
): string | null {
  if (actual.length !== expected.length) {
    return `length mismatch: actual=${actual.length}, expected=${expected.length}`;
  }
  for (let index = 0; index < actual.length; index += 1) {
    const actualValue = decodeNumber(actual[index]);
    const expectedValue = decodeNumber(expected[index]);
    if (Number.isNaN(actualValue) && Number.isNaN(expectedValue)) continue;
    if (Number.isNaN(actualValue) || Number.isNaN(expectedValue)) {
      return `index ${index}: actual=${actualValue}, expected=${expectedValue} (NaN mismatch)`;
    }
    if (Object.is(actualValue, expectedValue)) continue;
    if (actualValue === expectedValue) {
      return `index ${index}: actual=${String(actual[index])}, expected=${String(expected[index])} (signed-zero mismatch)`;
    }
    if (!Number.isFinite(actualValue) || !Number.isFinite(expectedValue)) {
      return `index ${index}: actual=${actualValue}, expected=${expectedValue} (non-finite mismatch)`;
    }
    const difference = Math.abs(actualValue - expectedValue);
    const threshold = atol + rtol * Math.abs(expectedValue);
    if (difference > threshold) {
      return `index ${index}: actual=${actualValue}, expected=${expectedValue}, difference=${difference}, threshold=${threshold}`;
    }
  }
  return null;
}

function comparisonPolicy(fixtureCase: FixtureCase): Pick<AlphaComparisonPolicy, 'rtol' | 'atol'> {
  if (fixtureCase.comparison !== undefined) {
    return fixtureCase.comparison;
  }
  if ('shape' in fixtureCase.expected && fixtureCase.expected.dtype === 'float32') {
    return { rtol: 1e-5, atol: 1e-6 };
  }
  return { rtol: 1e-7, atol: 1e-14 };
}

function nestedEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length
      && left.every((value, index) => nestedEqual(value, right[index]));
  }
  if (left !== null && right !== null
      && typeof left === 'object' && typeof right === 'object') {
    const leftEntries = Object.entries(left);
    const rightRecord = right as Record<string, unknown>;
    return leftEntries.length === Object.keys(rightRecord).length
      && leftEntries.every(([key, value]) => Object.hasOwn(rightRecord, key)
        && nestedEqual(value, rightRecord[key]));
  }
  return false;
}

/** Checks a JSON-serializable value without losing Windows path escapes. */
export function serializedValueIncludesString(value: unknown, target: string): boolean {
  const escapedTarget = JSON.stringify(target).slice(1, -1);
  const serializedValue = JSON.stringify(value);
  return typeof serializedValue === 'string' && serializedValue.includes(escapedTarget);
}

export function validateAlphaFixture(
  fixtureCase: FixtureCase,
  actual: AlphaFixtureObservation,
): string[] {
  const errors: string[] = [];
  const { expected } = fixtureCase;
  const policy = comparisonPolicy(fixtureCase);
  if ('scalar' in expected) {
    if (actual.kind !== 'scalar') return [`expected scalar, observed ${actual.kind}`];
    const mismatch = valuesClose([actual.value], [expected.value], policy.rtol, policy.atol);
    if (mismatch !== null) errors.push(mismatch);
    return errors;
  }
  if ('nested' in expected) {
    if (actual.kind !== 'nested') return [`expected nested result, observed ${actual.kind}`];
    if (!nestedEqual(actual.value, encodeNested(expected.nested))) {
      errors.push('nested value mismatch');
    }
    return errors;
  }
  if (actual.kind !== 'array') return [`expected array, observed ${actual.kind}`];

  if (!nestedEqual(actual.shape, expected.shape)) {
    errors.push(`shape mismatch: actual=${JSON.stringify(actual.shape)}, expected=${JSON.stringify(expected.shape)}`);
  }
  const expectedDtype = fixtureCase.group === 'comparison_ufuncs' ? 'bool' : expected.dtype;
  if (actual.dtype !== expectedDtype) {
    errors.push(`dtype mismatch: actual=${actual.dtype}, expected=${expectedDtype}`);
  }
  const valueMismatch = valuesClose(
    actual.values,
    expected.values,
    policy.rtol,
    policy.atol,
  );
  if (valueMismatch !== null) errors.push(valueMismatch);
  for (const [name, pass] of Object.entries(actual.facade)) {
    if (!pass) errors.push(`facade invariant failed: ${name}`);
  }
  return errors;
}

export function compareAlphaFixtureObservations(
  expected: AlphaFixtureObservation,
  actual: AlphaFixtureObservation,
): string[] {
  if (actual.kind !== expected.kind) {
    return [`result kind mismatch: actual=${actual.kind}, expected=${expected.kind}`];
  }
  if (expected.kind === 'scalar' && actual.kind === 'scalar') {
    const mismatch = valuesClose([actual.value], [expected.value], 1e-7, 1e-14);
    return mismatch === null ? [] : [mismatch];
  }
  if (expected.kind === 'nested' && actual.kind === 'nested') {
    return nestedEqual(actual.value, expected.value) ? [] : ['nested value mismatch'];
  }
  if (expected.kind !== 'array' || actual.kind !== 'array') {
    return ['unreachable result kind mismatch'];
  }

  const errors: string[] = [];
  const exactFields: Array<keyof Omit<AlphaArrayObservation, 'values'>> = [
    'kind',
    'dtype',
    'shape',
    'strides',
    'size',
    'nbytes',
    'itemSize',
    'isView',
    'isCContiguous',
    'isFContiguous',
    'facade',
  ];
  for (const field of exactFields) {
    if (!nestedEqual(actual[field], expected[field])) {
      errors.push(
        `${field} mismatch: actual=${JSON.stringify(actual[field])}, expected=${JSON.stringify(expected[field])}`,
      );
    }
  }
  const valueMismatch = valuesClose(
    actual.values,
    expected.values,
    expected.dtype === 'float32' ? 1e-5 : 1e-7,
    expected.dtype === 'float32' ? 1e-6 : 1e-14,
  );
  if (valueMismatch !== null) errors.push(valueMismatch);
  return errors;
}

/**
 * Compare the logical randomized contract across backends. Exact physical
 * stride values are intentionally excluded: NumPy oracle evidence owns
 * logical values while the direct alpha contract owns reviewed layout facts.
 */
export function compareRandomizedAlphaFixtureObservations(
  fixtureCase: FixtureCase,
  expected: AlphaFixtureObservation,
  actual: AlphaFixtureObservation,
): string[] {
  if (actual.kind !== expected.kind) {
    return [`result kind mismatch: actual=${actual.kind}, expected=${expected.kind}`];
  }
  const policy = comparisonPolicy(fixtureCase);
  if (expected.kind === 'scalar' && actual.kind === 'scalar') {
    const mismatch = valuesClose(
      [actual.value],
      [expected.value],
      policy.rtol,
      policy.atol,
    );
    return mismatch === null ? [] : [mismatch];
  }
  if (expected.kind === 'nested' && actual.kind === 'nested') {
    return nestedEqual(actual.value, expected.value) ? [] : ['nested value mismatch'];
  }
  if (expected.kind !== 'array' || actual.kind !== 'array') {
    return ['unreachable result kind mismatch'];
  }

  const errors: string[] = [];
  const exactFields: Array<keyof Omit<AlphaArrayObservation, 'values' | 'strides'>> = [
    'kind',
    'dtype',
    'shape',
    'size',
    'nbytes',
    'itemSize',
    'isView',
    'isCContiguous',
    'isFContiguous',
    'facade',
  ];
  for (const field of exactFields) {
    if (!nestedEqual(actual[field], expected[field])) {
      errors.push(
        `${field} mismatch: actual=${JSON.stringify(actual[field])}, expected=${JSON.stringify(expected[field])}`,
      );
    }
  }
  const valueMismatch = valuesClose(
    actual.values,
    expected.values,
    policy.rtol,
    policy.atol,
  );
  if (valueMismatch !== null) errors.push(valueMismatch);
  return errors;
}

export function captureAlphaError(operation: () => unknown): AlphaErrorObservation {
  try {
    operation();
    return { threw: false };
  } catch (error) {
    const value = error instanceof Error ? error : new Error(String(error));
    const code = typeof (value as Error & { code?: unknown }).code === 'string'
      ? (value as Error & { code: string }).code
      : null;
    const bracketCategory = /^\[([^\]]+)\]/.exec(value.message)?.[1];
    return {
      threw: true,
      name: value.name,
      code,
      category: bracketCategory ?? value.message.split(':', 1)[0],
    };
  }
}

export function captureAlphaContract(
  api: AlphaApi,
  runtimeContext: AlphaRuntimeContext,
): AlphaContractObservation {
  const base = api.array([[1, 2, 3], [4, 5, 6]], 'float64');
  const transpose = base.T;
  const reverse = base.getItem('::-1, ::-1');
  const copy = base.copy();
  const broadcastSource = api.array([10, 20, 30], 'float64');
  const broadcast = api.broadcastTo(broadcastSource, [2, 3]);
  const shape = base.shape;
  const strides = base.strides;
  const runtime = api.showRuntime();
  const runtimeAlias = api.show_runtime();

  return {
    backend: {
      tier: api.tier,
      wasmFlavor: api.wasmTierFlavor,
      nativeFallbackReason: runtime.backend.nativeFallbackReason,
    },
    aliasing: {
      transposeShares: transpose.sharesMemory(base),
      reverseShares: reverse.sharesMemory(base),
      copyShares: copy.sharesMemory(base),
      broadcastShares: broadcast.sharesMemory(broadcastSource),
      transposeIsView: transpose.isView,
      reverseIsView: reverse.isView,
      copyIsView: copy.isView,
      broadcastIsView: broadcast.isView,
    },
    errors: {
      raggedArray: captureAlphaError(() => api.array([[1], [2, 3]], 'float64')),
      invalidReshape: captureAlphaError(() => base.reshape([5])),
      invalidBroadcast: captureAlphaError(() => api.broadcastTo(base, [4, 4])),
      mutateFacade: captureAlphaError(() => {
        (broadcast as unknown as { shape: number[] }).shape = [1, 6];
      }),
      fractionalIntegerRange: captureAlphaError(
        () => api.arange(0, 3, 0.5, 'int32'),
      ),
    },
    surface: {
      isSupportedInstance: base instanceof api.NdArray,
      rawMutationMethodHidden:
        typeof (base as unknown as Record<string, unknown>).setItemScalar === 'undefined',
      shapeFrozen: Object.isFrozen(shape),
      shapeReferentiallyStable: shape === base.shape,
      stridesFrozen: Object.isFrozen(strides),
      stridesReferentiallyStable: strides === base.strides,
    },
    diagnostics: {
      packageName: runtime.package.name === 'ndarx',
      packageVersion: /^\d+\.\d+\.\d+/.test(runtime.package.version),
      backendMatchesExports:
        runtime.backend.tier === api.tier
        && runtime.backend.wasmFlavor === api.wasmTierFlavor,
      aliasesEqual: nestedEqual(runtime, runtimeAlias),
      platformPackageConsistent: runtime.platform.package === (
        runtime.backend.tier === 'native' ? `ndarx-${runtime.platform.target}` : null
      ),
      runtimeNodeMatches: runtime.runtime.node === runtimeContext.nodeVersion,
      currentDirectoryHidden: !serializedValueIncludesString(runtime, runtimeContext.cwd),
      resultFrozen: Object.isFrozen(runtime),
      backendFrozen: Object.isFrozen(runtime.backend),
    },
  };
}

export function validateAlphaContract(
  observation: AlphaContractObservation,
): string[] {
  const errors: string[] = [];
  if (observation.backend.tier === 'native') {
    if (observation.backend.wasmFlavor !== null) {
      errors.push('backend invariant failed: native tier must not report a Wasm flavor');
    }
    if (observation.backend.nativeFallbackReason !== null) {
      errors.push('backend invariant failed: native tier must not report a fallback reason');
    }
  } else if (observation.backend.tier === 'wasm') {
    if (!['relaxed-simd', 'simd', 'scalar'].includes(observation.backend.wasmFlavor ?? '')) {
      errors.push('backend invariant failed: Wasm tier must report a supported flavor');
    }
    if (typeof observation.backend.nativeFallbackReason !== 'string') {
      errors.push('backend invariant failed: Wasm tier must report a fallback reason');
    }
  } else {
    errors.push(`backend invariant failed: unknown tier ${JSON.stringify(observation.backend.tier)}`);
  }
  const expectedAliasing: AlphaContractObservation['aliasing'] = {
    transposeShares: true,
    reverseShares: true,
    copyShares: false,
    broadcastShares: true,
    transposeIsView: true,
    reverseIsView: true,
    copyIsView: false,
    broadcastIsView: true,
  };
  if (!nestedEqual(observation.aliasing, expectedAliasing)) {
    errors.push(
      `ownership observation mismatch: actual=${JSON.stringify(observation.aliasing)}, expected=${JSON.stringify(expectedAliasing)}`,
    );
  }
  for (const [name, error] of Object.entries(observation.errors)) {
    if (!error.threw) {
      errors.push(`${name}: expected an error`);
      continue;
    }
    if (name === 'mutateFacade') {
      if (error.name !== 'TypeError' || error.code !== null) {
        errors.push(`${name}: expected a code-free TypeError`);
      }
    } else if (typeof error.code !== 'string' || !error.code.startsWith('NDARX_E_')) {
      errors.push(`${name}: expected a normalized NDARX_E_* code`);
    }
  }
  for (const [name, pass] of Object.entries(observation.surface)) {
    if (!pass) errors.push(`surface invariant failed: ${name}`);
  }
  for (const [name, pass] of Object.entries(observation.diagnostics)) {
    if (!pass) errors.push(`diagnostic invariant failed: ${name}`);
  }
  return errors;
}
