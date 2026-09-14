#!/usr/bin/env node

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import {
  DIRECT_PUBLISH_GUARD,
  NATIVE_BINARY_NAME,
  PLATFORM_LEGAL_FILES,
  PLATFORM_PACKAGES,
  assertNoInstallLifecycleScripts,
  assertLockfileRootPlatformOptionals,
  nativeBinaryName,
  platformPackageName,
  platformOptionalDependencies,
} from './package-contract.mjs';

const ROOT = process.cwd();
const CHECK_ONLY = process.argv.includes('--check');

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const renderJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

const rootPackagePath = join(ROOT, 'package.json');
const rootPackage = await readJson(rootPackagePath);
const packageLockPath = join(ROOT, 'package-lock.json');
const packageLock = await readJson(packageLockPath);

if (typeof rootPackage.name !== 'string' || rootPackage.name.length === 0) {
  throw new Error('package.json must define a non-empty package name');
}
if (typeof rootPackage.version !== 'string' || rootPackage.version.length === 0) {
  throw new Error('package.json must define a non-empty version');
}
if (rootPackage.napi?.name !== NATIVE_BINARY_NAME) {
  throw new Error(
    `package.json napi.name must be ${JSON.stringify(NATIVE_BINARY_NAME)}`,
  );
}
if (rootPackage.scripts?.prepublishOnly !== DIRECT_PUBLISH_GUARD) {
  throw new Error(
    'package.json prepublishOnly must refuse direct publication; use the guard from package-contract.mjs',
  );
}
assertNoInstallLifecycleScripts(rootPackage, 'package.json');

for (const relativePath of [
  'Cargo.toml',
  join('crates', 'core', 'Cargo.toml'),
  join('crates', 'wasm', 'Cargo.toml'),
]) {
  const cargoText = await readFile(join(ROOT, relativePath), 'utf8');
  const version = cargoText.match(
    /\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m,
  )?.[1];
  if (!version) {
    throw new Error(`Could not read [package].version from ${relativePath}`);
  }
  if (version !== rootPackage.version) {
    throw new Error(
      `${relativePath} version ${version} does not match npm version ${rootPackage.version}`,
    );
  }
}

const expectedOptionals = platformOptionalDependencies(rootPackage.name, rootPackage.version);

const mismatches = [];
const writes = [];

const compareOrQueue = (path, current, expected) => {
  const currentText = renderJson(current);
  const expectedText = renderJson(expected);
  if (currentText === expectedText) return;
  mismatches.push(path);
  writes.push({ path, expectedText });
};

compareOrQueue(rootPackagePath, rootPackage, {
  ...rootPackage,
  optionalDependencies: expectedOptionals,
});

let lockfileOptionalMismatch;
try {
  assertLockfileRootPlatformOptionals(packageLock, expectedOptionals);
} catch (error) {
  lockfileOptionalMismatch = error instanceof Error ? error.message : String(error);
}

for (const { target, os, arch, libc } of PLATFORM_PACKAGES) {
  if (os === 'linux' && !libc) {
    throw new Error(`${target} must define a Linux libc in package-contract.mjs`);
  }
  if (os !== 'linux' && libc !== undefined) {
    throw new Error(`${target} must not define libc outside Linux`);
  }

  const path = join(ROOT, 'npm', target, 'package.json');
  const manifest = await readJson(path);
  const binary = nativeBinaryName(target);
  compareOrQueue(path, manifest, {
    ...manifest,
    name: platformPackageName(rootPackage.name, target),
    version: rootPackage.version,
    os: [os],
    cpu: [arch],
    // JSON.stringify omits undefined, removing a stale libc selector from
    // non-Linux manifests while preserving it as a generated Linux field.
    libc: os === 'linux' ? [libc] : undefined,
    main: binary,
    files: [binary, 'LICENSE', ...PLATFORM_LEGAL_FILES],
    license: rootPackage.license,
    engines: rootPackage.engines,
    repository: rootPackage.repository,
    homepage: rootPackage.homepage,
    bugs: rootPackage.bugs,
    scripts: { prepublishOnly: DIRECT_PUBLISH_GUARD },
  });
}

if (mismatches.length === 0 && !lockfileOptionalMismatch) {
  console.log('Platform package manifests and root lockfile optional dependencies match the root package contract.');
  process.exit(0);
}

if (CHECK_ONLY) {
  console.error('Platform package contract is out of sync:');
  for (const path of mismatches) console.error(`  - ${path}`);
  if (lockfileOptionalMismatch) {
    console.error(`  - ${packageLockPath}: ${lockfileOptionalMismatch}`);
  }
  if (mismatches.length > 0) {
    console.error('Run `npm run package:sync-platforms` to update generated platform manifests.');
  }
  if (lockfileOptionalMismatch) {
    console.error('Run `npm install --package-lock-only --ignore-scripts` to regenerate the lockfile, then recheck.');
  }
  process.exit(1);
}

await Promise.all(
  writes.map(({ path, expectedText }) => writeFile(path, expectedText, 'utf8')),
);
if (lockfileOptionalMismatch) {
  console.error('Root lockfile optional dependencies remain out of sync after manifest generation.');
  console.error('Run `npm install --package-lock-only --ignore-scripts`, then rerun `npm run package:check-platforms`.');
  process.exit(1);
}
console.log(`Updated ${mismatches.length} package manifest(s).`);
