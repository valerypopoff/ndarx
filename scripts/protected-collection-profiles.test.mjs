import test from 'node:test';
import assert from 'node:assert/strict';
import { BENCHMARK_THREAD_ENV_KEYS, captureBenchmarkThreadEnvironment } from '../benchmarks/environment.mjs';
import {
  NATIVE_COMPARISON_COLLECTION, NATIVE_MEMORY_COLLECTION, normalizeProtectedCollectionEnvironment,
} from './protected-collection-profiles.mjs';

const oneThread = Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((name) => [name, '1']));
const baseline = (threadMode, threadEnvironment) => ({ policy: { measurement: { threadMode, threadEnvironment } } });

test('Windows coalesces matching owned variants without mutating source or unrelated variables', () => {
  const source = { Path: 'fixture-path', Custom: 'one', CUSTOM: 'two', node_options: '', NODE_OPTIONS: '',
    ndarx_force_wasm: '1', NDARX_FORCE_WASM: '1', rayon_num_threads: '8', RAYON_NUM_THREADS: '8',
    Omp_Num_Threads: '', OPENBLAS_NUM_THREADS: ' ', MKL_NUM_THREADS: undefined };
  const original = structuredClone(source);
  assert.deepEqual(normalizeProtectedCollectionEnvironment(source, 'win32'), {
    Path: 'fixture-path', Custom: 'one', CUSTOM: 'two', NODE_OPTIONS: '', RAYON_NUM_THREADS: '8',
    OMP_NUM_THREADS: '', OPENBLAS_NUM_THREADS: ' ', MKL_NUM_THREADS: undefined,
  });
  assert.deepEqual(source, original);
});

test('Windows rejects conflicting variants of every owned key before overriding or deleting them', () => {
  for (const name of ['NODE_OPTIONS', 'NDARX_FORCE_WASM', ...BENCHMARK_THREAD_ENV_KEYS]) {
    const source = { [name]: '1', [name.toLowerCase()]: '2' };
    assert.throws(() => normalizeProtectedCollectionEnvironment(source, 'win32'),
      new RegExp(`conflicting environment variants for ${name}`));
    assert.deepEqual(source, { [name]: '1', [name.toLowerCase()]: '2' });
  }
  assert.deepEqual(normalizeProtectedCollectionEnvironment({ node_options: undefined, NODE_OPTIONS: undefined }, 'win32'),
    { NODE_OPTIONS: undefined });
});

test('effective nonempty Node options are rejected, including whitespace and coercible non-string values', () => {
  for (const platform of ['win32', 'linux']) for (const value of ['--require fixture.cjs', ' ', '\t', 0, false, null]) {
    const name = platform === 'win32' ? 'Node_Options' : 'NODE_OPTIONS';
    assert.throws(() => normalizeProtectedCollectionEnvironment({ [name]: value }, platform), /NODE_OPTIONS must be empty/);
  }
  for (const value of ['', undefined]) {
    assert.deepEqual(normalizeProtectedCollectionEnvironment({ NODE_OPTIONS: value }, 'linux'), { NODE_OPTIONS: value });
  }
});

test('POSIX treats noncanonical casing as unrelated variables and removes only the actual forced-Wasm key', () => {
  const source = { NODE_OPTIONS: '', node_options: '--require not-an-owned-variable.cjs',
    NDARX_FORCE_WASM: '1', ndarx_force_wasm: 'lowercase-unrelated',
    RAYON_NUM_THREADS: '1', rayon_num_threads: '8', Path: 'preserved' };
  assert.deepEqual(normalizeProtectedCollectionEnvironment(source, 'linux'), {
    NODE_OPTIONS: '', node_options: '--require not-an-owned-variable.cjs', ndarx_force_wasm: 'lowercase-unrelated',
    RAYON_NUM_THREADS: '1', rayon_num_threads: '8', Path: 'preserved',
  });
  const platformDefault = { NdArX_Force_Wasm: '1', Custom: 'preserved' };
  assert.deepEqual(normalizeProtectedCollectionEnvironment(platformDefault),
    normalizeProtectedCollectionEnvironment(platformDefault, process.platform));
});

test('both fixed profiles normalize before forcing all owned thread values to one', () => {
  const variant = (name) => process.platform === 'win32' ? name.toLowerCase() : name;
  const source = { Custom: 'preserved', [variant('NDARX_FORCE_WASM')]: '1', [variant('NODE_OPTIONS')]: '',
    ...Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((name) => [variant(name), '8'])) };
  const original = structuredClone(source);
  for (const profile of [NATIVE_COMPARISON_COLLECTION, NATIVE_MEMORY_COLLECTION]) {
    const child = profile.environment(baseline('1', oneThread), source);
    assert.deepEqual(captureBenchmarkThreadEnvironment(child), oneThread);
    assert.equal(child.Custom, 'preserved');
    assert.equal(child.NODE_OPTIONS, '');
    assert.equal(Object.keys(child).some((name) => name.toUpperCase() === 'NDARX_FORCE_WASM'), false);
    assert.deepEqual(source, original);
    assert.throws(() => profile.environment(baseline('1', oneThread), { [variant('NODE_OPTIONS')]: '--require fixture.cjs' }),
      /NODE_OPTIONS must be empty/);
  }
});

test('inherited memory policy preserves empty, whitespace, unset and explicit thread values exactly', () => {
  const variant = (name) => process.platform === 'win32' ? name.toLowerCase() : name;
  const source = { Custom: 'preserved', [variant('NDARX_FORCE_WASM')]: '1',
    [variant('RAYON_NUM_THREADS')]: '', [variant('OMP_NUM_THREADS')]: ' ',
    [variant('MKL_NUM_THREADS')]: undefined, [variant('OPENBLAS_NUM_THREADS')]: '8' };
  const original = structuredClone(source);
  const expected = { ...Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((name) => [name, 'unset'])),
    RAYON_NUM_THREADS: '', OMP_NUM_THREADS: ' ', OPENBLAS_NUM_THREADS: '8' };
  const child = NATIVE_MEMORY_COLLECTION.environment(baseline('inherited', expected), source);
  assert.deepEqual(captureBenchmarkThreadEnvironment(child), expected);
  assert.equal(child.MKL_NUM_THREADS, undefined);
  assert.equal(Object.hasOwn(child, 'NUMEXPR_NUM_THREADS'), false);
  assert.equal(child.Custom, 'preserved');
  assert.deepEqual(source, original);
  assert.throws(() => NATIVE_MEMORY_COLLECTION.environment(baseline('inherited', oneThread), source),
    /reviewed memory thread environment mismatch/);
});
