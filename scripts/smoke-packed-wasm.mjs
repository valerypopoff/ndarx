#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  access,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import {
  currentPlatformTarget,
  nativeBinaryName,
  platformPackageName,
} from './package-contract.mjs';
import { loadReleaseArchives } from './release-archives.mjs';
import { alphaWorkflowSmokeSource } from './alpha-workflow-smoke.mjs';

const root = process.cwd();
const releaseDirectoryFlag = process.argv.indexOf('--release-directory');
if (releaseDirectoryFlag !== -1 && !process.argv[releaseDirectoryFlag + 1]) {
  throw new Error('--release-directory requires a directory path');
}
const releaseDirectory =
  releaseDirectoryFlag === -1
    ? null
    : process.argv[releaseDirectoryFlag + 1];
const target = currentPlatformTarget();
const binary = nativeBinaryName(target);
const rootPackage = JSON.parse(
  await readFile(join(root, 'package.json'), 'utf8'),
);
const platformPackage = platformPackageName(rootPackage.name, target);
const typescriptCli = join(root, 'node_modules', 'typescript', 'bin', 'tsc');

const resolveNpmCli = () => {
  const executableDirectory = dirname(process.execPath);
  const candidates = [
    process.env.npm_execpath,
    join(executableDirectory, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    resolve(
      executableDirectory,
      '..',
      'lib',
      'node_modules',
      'npm',
      'bin',
      'npm-cli.js',
    ),
  ];
  const npmCli = candidates.find(
    (candidate) => candidate && existsSync(candidate),
  );
  if (!npmCli) {
    throw new Error(
      'Could not locate npm-cli.js. Run this smoke through npm run test:package:wasm.',
    );
  }
  return npmCli;
};

const npmCli = resolveNpmCli();

const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    env: options.env ?? process.env,
    encoding: 'utf8',
    stdio: options.capture ? 'pipe' : 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (options.capture) {
      process.stdout.write(result.stdout ?? '');
      process.stderr.write(result.stderr ?? '');
    }
    throw new Error(`${command} ${args.join(' ')} exited with ${result.status}`);
  }
  return result.stdout;
};

const runNpm = (args, options = {}) =>
  run(process.execPath, [npmCli, ...args], options);

const naturalFallbackEnvironment = {
  ...process.env,
  NDARX_FORCE_WASM: '',
};
const forcedFallbackEnvironment = {
  ...process.env,
  NDARX_FORCE_WASM: '1',
};
let temporaryRoot;
let expectedBuildIdentity = null;

try {
  await access(typescriptCli);

  temporaryRoot = await mkdtemp(join(tmpdir(), 'ndarx-packed-wasm-'));
  const packDirectory = join(temporaryRoot, 'pack');
  const consumerDirectory = join(temporaryRoot, 'consumer');
  await mkdir(packDirectory);
  await mkdir(consumerDirectory);

  let tarball;
  let tarballName;
  if (releaseDirectory) {
    const archives = await loadReleaseArchives(releaseDirectory, { root });
    expectedBuildIdentity = archives.rootBuildIdentity?.sourceRevision;
    if (typeof expectedBuildIdentity !== 'string' || !/^[a-f0-9]{40}$/.test(expectedBuildIdentity)) {
      throw new Error('Retained root archive must name a full source build identity');
    }
    tarball = archives.rootTarball;
    tarballName = archives.manifest.root.file;
  } else {
    const packOutput = runNpm(
      ['pack', '--json', '--ignore-scripts', '--pack-destination', packDirectory],
      { capture: true },
    );
    const report = JSON.parse(packOutput)[0];
    tarball = join(packDirectory, report.filename);
    tarballName = report.filename;
  }

  await writeFile(
    join(consumerDirectory, 'package.json'),
    `${JSON.stringify({ private: true, type: 'commonjs' }, null, 2)}\n`,
    'utf8',
  );
  runNpm(
    [
      'install',
      '--ignore-scripts',
      '--omit=optional',
      '--no-audit',
      '--no-fund',
      '--no-package-lock',
      tarball,
    ],
    { cwd: consumerDirectory },
  );

  const rawLoaderSmokePath = join(consumerDirectory, 'raw-loader-smoke.cjs');
  const expectedRawLoaderError =
    `Failed to load native ndarx binding for ${target}. ` +
    `Expected ${platformPackage} or ${binary}.`;
  await writeFile(
    rawLoaderSmokePath,
    `'use strict';
const assert = require('node:assert/strict');
const { dirname, join } = require('node:path');

const packageDirectory = dirname(require.resolve('ndarx/package.json'));
assert.throws(
  () => require(join(packageDirectory, 'index.js')),
  (error) => {
    assert.equal(error.message, ${JSON.stringify(expectedRawLoaderError)});
    assert.ok(error.cause, 'raw loader error should preserve its cause');
    return true;
  },
);
console.log('Packed ndarx raw-loader missing-platform error smoke passed.');
`,
    'utf8',
  );
  run(process.execPath, [rawLoaderSmokePath], {
    cwd: consumerDirectory,
    env: naturalFallbackEnvironment,
  });

  const cjsSmokePath = join(consumerDirectory, 'smoke.cjs');
  await writeFile(
    cjsSmokePath,
    `${alphaWorkflowSmokeSource({ expectedTier: 'wasm', expectedBuildIdentity })}
const mode = process.env.NDARX_FORCE_WASM === '1' ? 'forced' : 'natural';
console.log(\`Packed ndarx Wasm CommonJS smoke passed (\${mode} fallback).\`);
`,
    'utf8',
  );
  run(process.execPath, [cjsSmokePath], {
    cwd: consumerDirectory,
    // No optional native package is present, so this proves that the public
    // entry point catches the raw-loader failure and reaches packaged Wasm.
    env: naturalFallbackEnvironment,
  });

  const installedWasmDirectory = join(
    consumerDirectory,
    'node_modules',
    'ndarx',
    'wasm-dist',
  );
  const suffixes = ['.js', '.d.ts', '_bg.wasm', '_bg.wasm.d.ts'];
  const flavorBaseNames = {
    'relaxed-simd': 'ndarx_wasm_relaxed_simd',
    simd: 'ndarx_wasm_simd',
    scalar: 'ndarx_wasm',
  };
  const hasFlavor = (flavor) => existsSync(
    join(installedWasmDirectory, `${flavorBaseNames[flavor]}.js`),
  );
  const disableFlavor = async (flavor) => {
    const renamed = [];
    for (const suffix of suffixes) {
      const source = join(installedWasmDirectory, `${flavorBaseNames[flavor]}${suffix}`);
      if (!existsSync(source)) continue;
      const destination = `${source}.disabled`;
      await rename(source, destination);
      renamed.push([destination, source]);
    }
    return renamed;
  };
  const restore = async (renamed) => {
    for (const [source, destination] of renamed.reverse()) await rename(source, destination);
  };
  const runFlavor = async (flavor, disabledFlavors) => {
    if (!hasFlavor(flavor)) return;
    const renamed = [];
    try {
      for (const disabled of disabledFlavors) renamed.push(...await disableFlavor(disabled));
      const flavorSmoke = join(consumerDirectory, `smoke-${flavor}.cjs`);
      await writeFile(
        flavorSmoke,
        `${alphaWorkflowSmokeSource({ expectedTier: 'wasm', expectedWasmFlavor: flavor, expectedBuildIdentity })}
console.log(${JSON.stringify('Packed ndarx compact workflow passed through the selected Wasm flavor.')} + ' ' + np.wasmTierFlavor);
`,
        'utf8',
      );
      run(process.execPath, [flavorSmoke], {
        cwd: consumerDirectory,
        env: forcedFallbackEnvironment,
      });
    } finally {
      await restore(renamed);
    }
  };

  await runFlavor('relaxed-simd', []);
  await runFlavor('simd', ['relaxed-simd']);
  await runFlavor('scalar', ['relaxed-simd', 'simd']);

  const esmSmokePath = join(consumerDirectory, 'smoke.mjs');
  await writeFile(
    esmSmokePath,
    `import assert from 'node:assert/strict';
import { tier, wasmTierFlavor, zeros } from 'ndarx';

assert.equal(tier, 'wasm');
assert.ok(['relaxed-simd', 'simd', 'scalar'].includes(wasmTierFlavor));
const value = zeros([2, 3]);
assert.deepEqual(value.shape, [2, 3]);
assert.deepEqual(Array.from(value.toF64Array()), [0, 0, 0, 0, 0, 0]);
console.log('Packed ndarx Wasm ESM named-import smoke passed.');
`,
    'utf8',
  );
  run(process.execPath, [esmSmokePath], {
    cwd: consumerDirectory,
    env: naturalFallbackEnvironment,
  });

  const installedPackageRoot = join(consumerDirectory, 'node_modules', 'ndarx');
  run(process.execPath, [
    '--expose-gc',
    join(root, 'benchmarks', 'memory-check.mjs'),
    '--package-root', installedPackageRoot,
  ], {
    cwd: consumerDirectory,
    env: forcedFallbackEnvironment,
  });
  console.log('Packed ndarx Wasm package-root memory smoke passed.');

  // The worker recipe has a relative side-effect-free contract module. Copy
  // it before executing entry points so this is an installed-consumer check,
  // not an accidental checkout-relative import.
  await copyFile(
    join(root, 'examples', 'preprocess-contract.mjs'),
    join(consumerDirectory, 'preprocess-contract.mjs'),
  );
  for (const example of ['preprocess.mjs', 'preprocess-worker.mjs', 'interop.mjs', 'matrix.mjs']) {
    const installedExample = join(consumerDirectory, example);
    await copyFile(join(root, 'examples', example), installedExample);
    run(process.execPath, [installedExample], {
      cwd: consumerDirectory,
      env: forcedFallbackEnvironment,
    });
  }
  console.log('All retained-package Wasm examples passed.');

  const typeSmokePath = join(consumerDirectory, 'types-smoke.mts');
  await writeFile(
    typeSmokePath,
    `import { tier, zeros, type INdArray } from 'ndarx';
import {
  array as experimentalArray,
  type DTypeLike,
  type ExperimentalNdArray,
  type INdArray as ExperimentalCompatibilityNdArray,
  type NDArray,
  type RawNdArray,
} from 'ndarx/experimental';

const selectedTier: 'native' | 'wasm' = tier;
const value: INdArray = zeros([2, 3]);
const shape: readonly number[] = value.shape;
const experimentalDtype: DTypeLike = 'int64';
const experimentalValue: ExperimentalNdArray = experimentalArray([1, 2, 3], [3], 'float64');
const rawValue: RawNdArray = experimentalValue;
const numpyValue: NDArray = rawValue;
const compatibilityValue: ExperimentalCompatibilityNdArray = rawValue;
experimentalValue.addInPlace(experimentalValue);
experimentalValue.divideScalarInPlace(2);
const rawToken: number = numpyValue.bufferPtr();
const compatibilityToken: number = compatibilityValue.bufferPtr();
// @ts-expect-error supported-root aliases must not expose raw storage
value.bufferPtr();
void selectedTier;
void shape;
void experimentalDtype;
void rawToken;
void compatibilityToken;
`,
    'utf8',
  );
  run(
    process.execPath,
    [
      typescriptCli,
      '--noEmit',
      '--strict',
      '--target',
      'ES2022',
      '--module',
      'NodeNext',
      '--moduleResolution',
      'NodeNext',
      '--pretty',
      'false',
      typeSmokePath,
    ],
    { cwd: consumerDirectory },
  );
  console.log('Packed ndarx TypeScript declaration smoke passed.');

  const installedPackage = JSON.parse(
    await readFile(
      join(consumerDirectory, 'node_modules', 'ndarx', 'package.json'),
      'utf8',
    ),
  );
  console.log(
    `Installed ndarx ${installedPackage.version} from ${tarballName}${releaseDirectory ? ' in the retained release archives' : ''} in an empty consumer.`,
  );
} finally {
  if (temporaryRoot) {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}
