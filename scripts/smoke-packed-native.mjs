#!/usr/bin/env node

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
import { join } from 'node:path';
import process from 'node:process';
import {
  PLATFORM_LEGAL_FILES,
  currentPlatformTarget,
  nativeBinaryName,
  platformPackageName,
} from './package-contract.mjs';
import { generateSupplyChainArtifacts } from './generate-supply-chain.mjs';
import { loadReleaseArchives } from './release-archives.mjs';
import { copyConsumerExamples, resolveNpmCli, run, runConsumerSuites } from './packed-consumer.mjs';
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
const sourceBinary = join(root, binary);
const sourceManifest = join(root, 'npm', target, 'package.json');
const typescriptCli = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const rootPackage = JSON.parse(
  await readFile(join(root, 'package.json'), 'utf8'),
);
const platformPackage = platformPackageName(rootPackage.name, target);

const npmCli = resolveNpmCli();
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
  console.error(`Installing packed ndarx and ${platformPackage} in a clean consumer`);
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

  console.error('Packed install and legal files verified. Starting native CommonJS smoke.');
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

  copyConsumerExamples(root, consumerDirectory);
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
  runConsumerSuites(consumerDirectory, nativeEnvironment);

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
