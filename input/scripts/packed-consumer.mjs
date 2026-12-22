import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { constants, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export function resolveNpmCli() {
  const bin = dirname(process.execPath);
  const cli = [
    process.env.npm_execpath,
    join(bin, 'node_modules/npm/bin/npm-cli.js'),
    resolve(bin, '../lib/node_modules/npm/bin/npm-cli.js'),
  ].find(path => path && existsSync(path));
  assert.ok(cli, 'select a Node installation with npm-cli.js or set npm_execpath');
  return cli;
}

export function run(command, args, { cwd, env, capture = false, timeout = 300_000 } = {}) {
  const result = spawnSync(command, args, {
    cwd, env, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit',
    timeout, maxBuffer: 16 * 1024 ** 2, windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (capture) {
      process.stdout.write(result.stdout ?? '');
      process.stderr.write(result.stderr ?? '');
    }
    throw new Error(`${command} ${args.join(' ')} exited with ${result.status ?? result.signal}`);
  }
  return result.stdout;
}

// These files travel with the archives, outside the npm package.
const csvConsumerFiles = Object.freeze([
  'analyze.mjs', 'analyze.test.mjs', 'generate-csv.mjs', 'memory-trace.mjs',
  'run-worker.mjs', 'typecheck.mts', 'README.md',
]);
const batchConsumerFiles = Object.freeze([
  'contract.mjs', 'compute.mjs', 'worker.mjs', 'client.mjs', 'client.test.mjs', 'soak.mjs', 'README.md',
]);

const financialConsumerFiles = ['rolling.mjs', 'rolling.test.mjs', 'prices.csv', 'README.md'];

const arrayTests = ['telemetry', 'telemetry-frame', 'signal', 'prepare', 'forecast', 'influence', 'network', 'anomaly', 'populations',
  'alerts', 'energy', 'sensor-spread', 'depth', 'clean-sensors', 'repair-telemetry']
  .map(name => 'array-apps/' + name + '.test.mjs');
const arraySources = [
  ...arrayTests,
  ...arrayTests.map(test => test.replace('.test.mjs', '.mjs')),
  'array-apps/arrays.mjs',
  'array-apps/calibration.mjs',
  'array-apps/image.mjs',
  'array-apps/regression.mjs',
  'array-apps/samples.mjs',
  'array-apps/run.mjs',
];

export const consumerSources = Object.freeze(Object.fromEntries([
  ...arraySources.map(name => [name, 'examples/' + name]),
  ['array-apps/installed.test.mjs', 'tests/support/array-apps.test.mjs'],
  ['array-apps/array-reference.mjs', 'tests/support/array-reference.mjs'],
  ['condition-columns.mjs', 'examples/condition-columns.mjs'],
  ...csvConsumerFiles.map(name => [name, 'examples/preview-consumer/' + name]),
  ...financialConsumerFiles.map(name => ['financial-time-series/' + name, 'examples/financial-time-series/' + name]),
  ...batchConsumerFiles.map(name => ['batch-preprocessing/' + name, 'examples/batch-preprocessing/' + name]),
]));

export function copyConsumerExamples(root, consumer) {
  mkdirSync(join(consumer, 'array-apps'));
  mkdirSync(join(consumer, 'batch-preprocessing'));
  mkdirSync(join(consumer, 'financial-time-series'));
  for (const [name, source] of Object.entries(consumerSources)) {
    copyFileSync(join(root, source), join(consumer, name), constants.COPYFILE_EXCL);
  }
}

const baseSuites = [
  ['example-tests.log', 'analyze.test.mjs'],
  ['batch-tests.log', 'batch-preprocessing/client.test.mjs'],
];
const financeSuite = ['financial-tests.log', 'financial-time-series/rolling.test.mjs'];

export function runConsumerSuites(cwd, env, record = (_, output) => process.stdout.write(output)) {
  runSuites(cwd, env, record, [
    ...baseSuites,
    ['array-apps-tests.log', ...arrayTests, 'array-apps/installed.test.mjs'],
    financeSuite,
  ]);
}

// Only the historical 6f8c108 replay verifies the original 30/44/5 counts.
// Never infer the suite from missing files in a current installation.
export function runRetainedPreviewSuites(cwd, env, record) {
  runSuites(cwd, env, record, [...baseSuites, financeSuite]);
}

function runSuites(cwd, env, record, suites) {
  const childEnv = { ...env, NDARX_ARRAY_CONSUMER: resolve(cwd) };
  delete childEnv.NODE_TEST_CONTEXT;
  for (const [log, ...tests] of suites) {
    const output = run(process.execPath, ['--test', '--test-reporter=tap', ...tests], { cwd, env: childEnv, capture: true });
    record(log, output);
    assert.match(output, /^# pass [1-9]\d*$/m, log + ' must run installed tests');
    assert.match(output, /^# skipped 0$/m, log + ' must run without skips');
    assert.match(output, /^# todo 0$/m, log + ' must run without placeholders');
  }
}
