#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  access,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import {
  PLATFORM_LEGAL_FILES,
  currentPlatformTarget,
  nativeBinaryName,
  platformPackageName,
} from './package-contract.mjs';
import { generateSupplyChainArtifacts } from './generate-supply-chain.mjs';
import { loadReleaseArchives } from './release-archives.mjs';
import { batchConsumerFiles, csvConsumerFiles, alphaWorkflowSmokeSource } from './alpha-workflow-smoke.mjs';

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
const sourceBinary = join(root, binary);
const sourceManifest = join(root, 'npm', target, 'package.json');
const typescriptCli = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const rootPackage = JSON.parse(
  await readFile(join(root, 'package.json'), 'utf8'),
);
const platformPackage = platformPackageName(rootPackage.name, target);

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
      'Could not locate npm-cli.js. Run this smoke through npm run test:package:native.',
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
    timeout: options.timeout ?? 300_000,
    windowsHide: true,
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

const nativeEnvironment = { ...process.env, NDARX_FORCE_WASM: '' };
let temporaryRoot;
let expectedBuildIdentity = null;

try {
  await access(typescriptCli);

  temporaryRoot = await mkdtemp(join(tmpdir(), 'ndarx-packed-native-'));
  const packDirectory = join(temporaryRoot, 'pack');
  const consumerDirectory = join(temporaryRoot, 'consumer');
  await mkdir(packDirectory);
  await mkdir(consumerDirectory);

  const pack = (cwd) => {
    const output = runNpm(
      ['pack', '--json', '--ignore-scripts', '--pack-destination', packDirectory],
      { cwd, capture: true },
    );
    return join(packDirectory, JSON.parse(output)[0].filename);
  };

  let platformTarball;
  let rootTarball;
  if (releaseDirectory) {
    const archives = await loadReleaseArchives(releaseDirectory, { root });
    expectedBuildIdentity = archives.rootBuildIdentity?.sourceRevision;
    if (typeof expectedBuildIdentity !== 'string' || !/^[a-f0-9]{40}$/.test(expectedBuildIdentity)) {
      throw new Error('Retained root archive must name a full source build identity');
    }
    platformTarball = archives.platformTarballs.get(target);
    if (!platformTarball) {
      throw new Error(`Release archives do not contain ${target}`);
    }
    rootTarball = archives.rootTarball;
  } else {
    await access(sourceBinary);
    await access(sourceManifest);
    const platformDirectory = join(temporaryRoot, 'platform');
    await mkdir(platformDirectory);
    await copyFile(sourceManifest, join(platformDirectory, 'package.json'));
    await copyFile(sourceBinary, join(platformDirectory, binary));
    await copyFile(join(root, 'LICENSE'), join(platformDirectory, 'LICENSE'));
    const supplyChain = await generateSupplyChainArtifacts({ root });
    for (const file of PLATFORM_LEGAL_FILES) {
      await copyFile(
        join(supplyChain.outputDirectory, file),
        join(platformDirectory, file),
      );
    }
    platformTarball = pack(platformDirectory);
    rootTarball = pack(root);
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
      platformTarball,
      rootTarball,
    ],
    { cwd: consumerDirectory },
  );
  for (const file of PLATFORM_LEGAL_FILES) {
    await access(join(
      consumerDirectory,
      'node_modules',
      platformPackage,
      file,
    ));
  }

  const cjsSmokePath = join(consumerDirectory, 'smoke.cjs');
  await writeFile(
    cjsSmokePath,
    `${alphaWorkflowSmokeSource({ expectedTier: 'native', expectedBuildIdentity })}
console.log('Packed ndarx native CommonJS smoke passed.');
`,
    'utf8',
  );
  run(process.execPath, [cjsSmokePath], {
    cwd: consumerDirectory,
    env: nativeEnvironment,
  });

  const esmSmokePath = join(consumerDirectory, 'smoke.mjs');
  await writeFile(
    esmSmokePath,
    `import assert from 'node:assert/strict';
import { tier, zeros } from 'ndarx';

assert.equal(tier, 'native');
const value = zeros([2, 3]);
assert.deepEqual(value.shape, [2, 3]);
assert.deepEqual(Array.from(value.toF64Array()), [0, 0, 0, 0, 0, 0]);
console.log('Packed ndarx native ESM named-import smoke passed.');
`,
    'utf8',
  );
  run(process.execPath, [esmSmokePath], {
    cwd: consumerDirectory,
    env: nativeEnvironment,
  });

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
      env: nativeEnvironment,
    });
  }
  console.log('All retained-package native examples passed.');
  const csvDirectory = join(consumerDirectory, 'preview-consumer');
  await mkdir(csvDirectory);
  for (const name of csvConsumerFiles) {
    await copyFile(join(root, 'examples', 'preview-consumer', name), join(csvDirectory, name));
  }
  run(process.execPath, ['--test', join(csvDirectory, 'analyze.test.mjs')], {
    cwd: consumerDirectory, env: nativeEnvironment,
  });
  const batchDirectory = join(consumerDirectory, 'batch-preprocessing');
  await mkdir(batchDirectory);
  for (const name of batchConsumerFiles) {
    await copyFile(join(root, 'examples', 'batch-preprocessing', name), join(batchDirectory, name));
  }
  run(process.execPath, ['--test', join(batchDirectory, 'client.test.mjs')], {
    cwd: consumerDirectory, env: nativeEnvironment,
  });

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
    `Installed ndarx ${installedPackage.version} with ${target} platform tarball${releaseDirectory ? ' from the retained release archives' : ''} in an empty consumer.`,
  );
} finally {
  if (temporaryRoot) {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}
