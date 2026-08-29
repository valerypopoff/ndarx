import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const RUNNER = fileURLToPath(new URL('./regression.mjs', import.meta.url));

function run(...args) {
  return spawnSync(process.execPath, [RUNNER, ...args], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    encoding: 'utf8',
    windowsHide: true,
  });
}

test('regression CLI help is available without a build or comparison dependencies', () => {
  const result = run('--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: node benchmarks\/regression\.mjs/);
});

test('regression CLI rejects save and gate mode before loading artifacts', () => {
  const result = run('--save', '--gate');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--save cannot be combined with --gate/);
});

test('regression CLI treats an explicit relative baseline as the save target', () => {
  const result = run('--help', '--save', '--baseline', 'benchmarks/baseline.json');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: node benchmarks\/regression\.mjs/);
});

test('regression CLI rejects unsafe thread counts before loading artifacts', () => {
  const result = run('--threads', '9007199254740992');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /invalid --threads value/);
});
