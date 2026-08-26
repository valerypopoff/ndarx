#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import {
  PLATFORM_LEGAL_FILES,
  PLATFORM_PACKAGES,
  nativeBinaryName,
  platformPackageName,
} from './package-contract.mjs';

const npm = 'npm';
const verifyPlatforms = process.argv.includes('--with-platforms');
const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const matchesSingleSelector = (actual, expected) =>
  Array.isArray(actual) && actual.length === 1 && actual[0] === expected;

const packReport = (cwd = process.cwd()) => {
  const result = spawnSync(
    npm,
    ['pack', '--dry-run', '--json', '--ignore-scripts'],
    { cwd, encoding: 'utf8', shell: process.platform === 'win32' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.stderr.write(result.stderr);
    process.exit(result.status ?? 1);
  }
  try {
    return JSON.parse(result.stdout)[0];
  } catch (error) {
    throw new Error(`npm pack did not return valid JSON: ${error.message}`);
  }
};

const rootPackage = JSON.parse(
  await readFile(join(process.cwd(), 'package.json'), 'utf8'),
);
const report = packReport();

const files = new Set(report.files.map(({ path }) => path.replaceAll('\\', '/')));
const readme = await readFile(join(process.cwd(), 'README.md'), 'utf8');
const required = [
  'LICENSE',
  'README.md',
  'package.json',
  'index.js',
  'dist/index.js',
  'dist/index.d.ts',
  'dist/experimental.js',
  'dist/experimental.d.ts',
  'dist/release-metadata/build-identity.json',
  'wasm-dist/ndarx_wasm.js',
  'wasm-dist/ndarx_wasm_bg.wasm',
  'wasm-dist/ndarx_wasm.d.ts',
];
const forbiddenPrefixes = [
  'dist/tests/',
  'dist/benchmarks/',
  'dist/js/',
  'js/',
  'tests/',
  'benchmarks/',
];
const allowedTopLevel = new Set([
  'LICENSE',
  'README.md',
  'package.json',
  'index.js',
  'dist',
  'wasm-dist',
]);

const errors = [];

// npm renders this README outside the repository checkout. Relative links are
// valid only when their target is present in the packed archive; repository
// documentation must use an absolute source link instead of becoming a broken
// npm landing-page link.
for (const match of readme.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
  const destination = match[1].trim().replace(/^<|>$/g, '');
  if (/^(?:https?:|mailto:|#)/i.test(destination)) continue;
  const packedPath = destination.split(/[?#]/, 1)[0].replace(/^\.\//, '');
  if (packedPath && !files.has(packedPath)) {
    errors.push(
      `README link target is not packed; use an absolute repository link or include it: ${destination}`,
    );
  }
}

for (const path of required) {
  if (!files.has(path)) errors.push(`missing required file: ${path}`);
}
for (const path of files) {
  const topLevel = path.split('/')[0];
  if (!allowedTopLevel.has(topLevel)) {
    errors.push(`unexpected root package entry: ${path}`);
  }
  if (path.endsWith('.node')) {
    errors.push(`native binary must live in a platform package: ${path}`);
  }
  if (path.endsWith('.ts') && !path.endsWith('.d.ts')) {
    errors.push(`TypeScript source leaked into package: ${path}`);
  }
  if (forbiddenPrefixes.some((prefix) => path.startsWith(prefix))) {
    errors.push(`development artifact leaked into package: ${path}`);
  }
}

for (const flavor of ['simd', 'relaxed_simd']) {
  const module = `wasm-dist/ndarx_wasm_${flavor}.js`;
  const binary = `wasm-dist/ndarx_wasm_${flavor}_bg.wasm`;
  if (files.has(module) !== files.has(binary)) {
    errors.push(`Wasm ${flavor} module and binary must be shipped together`);
  }
}

// Platform selectors affect whether npm installs an optional native package,
// so validate them even when release binaries have not been assembled yet.
for (const { target, os, arch, libc } of PLATFORM_PACKAGES) {
  const platformManifest = JSON.parse(
    await readFile(
      join(process.cwd(), 'npm', target, 'package.json'),
      'utf8',
    ),
  );
  if (!matchesSingleSelector(platformManifest.os, os)) {
    errors.push(
      `${target} package os selector ${JSON.stringify(platformManifest.os)} must be [${JSON.stringify(os)}]`,
    );
  }
  if (!matchesSingleSelector(platformManifest.cpu, arch)) {
    errors.push(
      `${target} package cpu selector ${JSON.stringify(platformManifest.cpu)} must be [${JSON.stringify(arch)}]`,
    );
  }
  if (os === 'linux') {
    if (!libc) {
      errors.push(`${target} package contract must define a Linux libc`);
    } else if (!matchesSingleSelector(platformManifest.libc, libc)) {
      errors.push(
        `${target} package libc selector ${JSON.stringify(platformManifest.libc)} must be [${JSON.stringify(libc)}]`,
      );
    }
  } else {
    if (libc !== undefined) {
      errors.push(`${target} package contract must not define libc outside Linux`);
    }
    if (hasOwn(platformManifest, 'libc')) {
      errors.push(`${target} non-Linux package must not define a libc selector`);
    }
  }
}

if (verifyPlatforms) {
  for (const { target } of PLATFORM_PACKAGES) {
    const platformDirectory = join(process.cwd(), 'npm', target);
    const platformReport = packReport(platformDirectory);
    const platformFiles = new Set(
      platformReport.files.map(({ path }) => path.replaceAll('\\', '/')),
    );
    const binary = nativeBinaryName(target);
    const expected = new Set([
      'LICENSE',
      'package.json',
      binary,
      ...PLATFORM_LEGAL_FILES,
    ]);
    for (const path of expected) {
      if (!platformFiles.has(path)) {
        errors.push(`${target} package is missing ${path}`);
      }
    }
    for (const path of platformFiles) {
      if (!expected.has(path)) {
        errors.push(`${target} package contains unexpected file ${path}`);
      }
    }
    if (platformReport.name !== platformPackageName(rootPackage.name, target)) {
      errors.push(
        `${target} packed name ${platformReport.name} does not match the package contract`,
      );
    }
    if (platformReport.version !== rootPackage.version) {
      errors.push(
        `${target} packed version ${platformReport.version} does not match ${rootPackage.version}`,
      );
    }
  }
}

if (errors.length > 0) {
  console.error('Package layout verification failed:');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(
  `Package layout verified: ${report.entryCount} files, ${report.size} packed bytes, ${report.unpackedSize} unpacked bytes.`,
);
if (verifyPlatforms) {
  console.log(`Verified ${PLATFORM_PACKAGES.length} platform package tarballs.`);
}
