import assert from 'node:assert/strict';
import test from 'node:test';

import { discoverPythonCommand } from './python-discovery.mjs';

const commands = [
  { executable: 'python', args: [] },
  { executable: 'py', args: ['-3.12'] },
  { executable: 'python3', args: [] },
];

function discover(results, platform = 'win32') {
  const calls = [];
  const discovery = discoverPythonCommand(commands, {
    platform,
    probe(executable, args) {
      calls.push([executable, args]);
      assert.ok(calls.length <= results.length, 'probed an unnecessary interpreter');
      return results[calls.length - 1];
    },
    preflightProblems: (probe) => probe?.problems ?? ['interpreter could not be executed'],
  });
  return { ...discovery, calls };
}

test('a ready first interpreter stops discovery immediately', () => {
  const result = discover([{ executable: 'C:\\Python314\\python.exe', python: '3.14.0', problems: [] }]);
  assert.deepEqual(result.calls, [['python', []]]);
  assert.equal(result.ready, result.installTarget);
  assert.equal(result.ready.executable, 'python');
});

test('failed preflight falls through, retaining diagnostics until a ready runtime is found', () => {
  const result = discover([
    { executable: 'C:\\Python314\\python.exe', python: '3.14.0', problems: ['tuned BLAS required'] },
    { executable: 'C:\\Python312\\python.exe', python: '3.12.10', problems: [] },
  ]);
  assert.deepEqual(result.calls, [['python', []], ['py', ['-3.12']]]);
  assert.equal(result.ready.executable, 'py');
  assert.deepEqual(result.candidates[0].problems, ['tuned BLAS required']);
});

test('unavailable commands retain errors and a usable fallback is selected', () => {
  const result = discover([
    null,
    null,
    { executable: 'C:\\Python312\\python.exe', python: '3.12.10', problems: [] },
  ]);
  assert.equal(result.calls.length, 3);
  assert.equal(result.ready.executable, 'python3');
  assert.deepEqual(result.candidates.slice(0, 2).map(({ problems }) => problems), [
    ['interpreter could not be executed'], ['interpreter could not be executed'],
  ]);
});

test('no ready runtime prefers Python 3.12 as the dependency installation target', () => {
  const result = discover([
    { executable: 'C:\\Python314\\python.exe', python: '3.14.0', problems: ['NumPy required'] },
    { executable: 'C:\\Python312\\python.exe', python: '3.12.10', problems: ['NumPy required'] },
    null,
  ]);
  assert.equal(result.ready, null);
  assert.equal(result.installTarget.executable, 'py');
  assert.deepEqual(result.installTarget.args, ['-3.12']);
});

test('installation fallback uses the first executable interpreter if Python 3.12 is absent', () => {
  const result = discover([
    null,
    { executable: 'C:\\Python313\\python.exe', python: '3.13.7', problems: ['NumPy required'] },
    { executable: 'C:\\Python314\\python.exe', python: '3.14.0', problems: ['NumPy required'] },
  ]);
  assert.equal(result.ready, null);
  assert.equal(result.installTarget.executable, 'py');
});

test('no executable interpreter produces no installation target', () => {
  const result = discover([null, null, null]);
  assert.equal(result.ready, null);
  assert.equal(result.installTarget, null);
  assert.equal(result.candidates.length, 3);
});

test('Windows aliases of one resolved executable are deduplicated without losing a later fallback', () => {
  const result = discover([
    { executable: 'C:\\Python314\\python.exe', python: '3.14.0', problems: ['NumPy required'] },
    { executable: 'c:\\python314\\PYTHON.EXE', python: '3.14.0', problems: ['NumPy required'] },
    { executable: 'C:\\Python312\\python.exe', python: '3.12.10', problems: [] },
  ]);
  assert.equal(result.calls.length, 3);
  assert.equal(result.candidates.length, 2);
  assert.equal(result.ready.executable, 'python3');
});

test('case-distinct resolved executable paths stay distinct on case-sensitive platforms', () => {
  const result = discover([
    { executable: '/opt/Python/bin/python', python: '3.14.0', problems: ['NumPy required'] },
    { executable: '/opt/python/bin/python', python: '3.12.10', problems: [] },
  ], 'linux');
  assert.equal(result.candidates.length, 2);
  assert.equal(result.ready.executable, 'py');
});
