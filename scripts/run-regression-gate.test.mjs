import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';

import { parseGateEnvironment, runGate } from './run-regression-gate.mjs';

test('regression gate launcher parses explicit baseline paths without shell splitting', () => {
  const options = parseGateEnvironment({
    NDARX_BENCH_BASELINES: 'benchmarks/baselines/a.json, benchmarks/baselines/b.json,benchmarks/baselines/c.json',
    NDARX_BENCH_SAMPLES: '4',
    NDARX_BENCH_THRESHOLD: '10',
    NDARX_BENCH_MAD_THRESHOLD: '5',
    NDARX_BENCH_BASELINE_COUNT: '3',
    NDARX_BENCH_THREADS: 'inherited',
  });
  assert.deepEqual(options.baselines, [
    'benchmarks/baselines/a.json',
    'benchmarks/baselines/b.json',
    'benchmarks/baselines/c.json',
  ]);
  assert.equal(options.samples, '4');
  assert.equal(options.threads, 'inherited');
  assert.deepEqual(
    parseGateEnvironment({ NDARX_BENCH_BASELINES: 'benchmarks/baselines/README.md' }).baselines,
    ['benchmarks/baselines/README.md'],
  );
});

test('tracked baseline lookup ignores ambient Git repository and index overrides', () => {
  const names = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'];
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  try {
    process.env.GIT_DIR = join(tmpdir(), 'not-the-ndarx-git-directory');
    process.env.GIT_WORK_TREE = tmpdir();
    process.env.GIT_INDEX_FILE = join(tmpdir(), 'not-the-ndarx-index');
    assert.deepEqual(parseGateEnvironment({
      NDARX_BENCH_BASELINES: 'benchmarks/baselines/README.md',
    }).baselines, ['benchmarks/baselines/README.md']);
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('regression gate launcher fails closed when baseline count is insufficient', () => {
  assert.throws(
    () => runGate({
      NDARX_BENCH_BASELINES: 'benchmarks/baselines/one.json,benchmarks/baselines/two.json',
      NDARX_BENCH_BASELINE_COUNT: '3',
    }, () => ({ status: 0 })),
    /provides 2 path\(s\).*requires 3/,
  );
  assert.throws(
    () => parseGateEnvironment({
      NDARX_BENCH_BASELINES: 'benchmarks/baselines/one.json,benchmarks/baselines/./one.json,benchmarks/baselines/three.json',
    }),
    /distinct baseline paths/,
  );
  assert.throws(
    () => parseGateEnvironment({ NDARX_BENCH_BASELINES: '../outside.json,benchmarks/baselines/two.json,benchmarks/baselines/three.json' }),
    /remain below/,
  );
  assert.throws(
    () => parseGateEnvironment({
      NDARX_BENCH_BASELINES: 'benchmarks/baselines/one.json',
      NDARX_BENCH_SAMPLES: '9007199254740992',
    }),
    /NDARX_BENCH_SAMPLES must be a positive integer/,
  );
  assert.throws(
    () => parseGateEnvironment({
      NDARX_BENCH_BASELINES: 'benchmarks/baselines/one.json',
      NDARX_BENCH_THREADS: '9007199254740992',
    }),
    /NDARX_BENCH_THREADS must be inherited or a positive safe integer/,
  );
  assert.throws(
    () => parseGateEnvironment({
      NDARX_BENCH_BASELINES: 'benchmarks/baselines/one.json',
      NDARX_BENCH_THREADS: '0',
    }),
    /NDARX_BENCH_THREADS must be inherited or a positive safe integer/,
  );
  assert.throws(
    () => parseGateEnvironment({
      NDARX_BENCH_BASELINES: 'benchmarks/baselines',
    }),
    /NDARX_BENCH_BASELINES path must be a regular file/,
  );
});

test('regression gate launcher passes opaque arguments to its child process', () => {
  let observed;
  const status = runGate({
    NDARX_BENCH_BASELINES: 'benchmarks/baselines/folder with spaces/a.json,benchmarks/baselines/b.json,benchmarks/baselines/c.json',
    NDARX_BENCH_BASELINE_COUNT: '3',
  }, (command, args, options) => {
    observed = { command, args, options };
    return { status: 0 };
  });
  assert.equal(status, 0);
  assert.deepEqual(observed.args.slice(-6), [
    '--baseline', 'benchmarks/baselines/folder with spaces/a.json',
    '--baseline', 'benchmarks/baselines/b.json',
    '--baseline', 'benchmarks/baselines/c.json',
  ]);
  assert.equal(observed.options.windowsHide, true);
});
