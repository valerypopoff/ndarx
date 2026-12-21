#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import process from 'node:process';

import {
  PLATFORM_PACKAGES,
  RUNTIME_FLOORS,
  currentPlatformTarget,
} from './package-contract.mjs';

export const versionHasSegmentPrefix = (actual, expectedPrefix) =>
  actual === expectedPrefix || actual.startsWith(`${expectedPrefix}.`);

export const parseOsRelease = (source) => {
  const values = new Map();
  for (const line of String(source).split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!match) continue;
    let value = match[2];
    if (
      value.length >= 2
      && ((value.startsWith('"') && value.endsWith('"'))
        || (value.startsWith("'") && value.endsWith("'")))
    ) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') value = value.replace(/\\(["\\$`])/g, '$1');
    }
    values.set(match[1], value);
  }
  return {
    id: values.get('ID')?.toLowerCase() ?? null,
    version: values.get('VERSION_ID') ?? null,
  };
};

export const parseMuslVersion = (output) => {
  const text = String(output);
  if (!/\bmusl\b/i.test(text)) return null;
  return /(?:^|\n)Version\s+([0-9]+\.[0-9]+(?:\.[0-9]+)?)/i.exec(text)?.[1]
    ?? null;
};

const readLinuxRelease = (readFile = readFileSync) => {
  for (const path of ['/etc/os-release', '/usr/lib/os-release']) {
    try {
      return parseOsRelease(readFile(path, 'utf8'));
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
  throw new Error('Linux runtime is missing /etc/os-release and /usr/lib/os-release');
};

const readMuslVersion = (spawn = spawnSync) => {
  const result = spawn('ldd', ['--version'], {
    encoding: 'utf8',
    stdio: 'pipe',
  });
  if (result.error) throw result.error;
  const version = parseMuslVersion(`${result.stdout ?? ''}\n${result.stderr ?? ''}`);
  if (!version) throw new Error('Could not determine musl version from ldd --version');
  return version;
};

export const inspectRuntimeEnvironment = ({
  platform = process.platform,
  target = currentPlatformTarget(),
  readFile = readFileSync,
  spawn = spawnSync,
  report = process.report?.getReport?.(),
} = {}) => {
  if (platform !== 'linux') {
    return { target, distro: null, libc: null };
  }

  const distro = readLinuxRelease(readFile);
  const glibcVersion = report?.header?.glibcVersionRuntime;
  let libc;
  if (target.endsWith('-gnu')) {
    libc = {
      family: 'glibc',
      version: typeof glibcVersion === 'string' ? glibcVersion : null,
    };
  } else if (target.endsWith('-musl')) {
    libc = { family: 'musl', version: readMuslVersion(spawn) };
  } else {
    throw new Error(`Linux runtime target ${target} has no supported libc selector`);
  }
  return { target, distro, libc };
};

export const assertRuntimeEnvironment = (observed, expected) => {
  if (observed.target !== expected.target) {
    throw new Error(
      `Runtime target ${observed.target} does not match matrix target ${expected.target}`,
    );
  }
  if (!expected.floor) return;
  if (!observed.distro?.id || !observed.distro.version) {
    throw new Error('Runtime floor assertion requires Linux distro metadata');
  }
  if (observed.distro.id !== expected.floor.distroId) {
    throw new Error(
      `Runtime distro ${observed.distro.id} does not match ${expected.floor.distroId}`,
    );
  }
  if (!versionHasSegmentPrefix(
    observed.distro.version,
    expected.floor.distroVersionPrefix,
  )) {
    throw new Error(
      `Runtime distro version ${observed.distro.version} does not match segment prefix `
        + expected.floor.distroVersionPrefix,
    );
  }
  if (observed.libc?.family !== expected.floor.libcFamily) {
    throw new Error(
      `Runtime libc ${observed.libc?.family ?? '(missing)'} does not match `
        + expected.floor.libcFamily,
    );
  }
  if (
    !observed.libc.version
    || !versionHasSegmentPrefix(
      observed.libc.version,
      expected.floor.libcVersionPrefix,
    )
  ) {
    throw new Error(
      `Runtime libc version ${observed.libc?.version ?? '(missing)'} does not match `
        + `segment prefix ${expected.floor.libcVersionPrefix}`,
    );
  }
};

export const parseRuntimeAssertionArguments = (argv) => {
  const values = new Map();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!flag?.startsWith('--') || value === undefined) {
      throw new Error(`Expected --flag value pairs, got ${flag ?? '(missing)'}`);
    }
    const key = flag.slice(2);
    if (key !== 'target' && key !== 'floor') {
      throw new Error(`Unknown runtime assertion flag ${flag}`);
    }
    if (values.has(key)) throw new Error(`Duplicate runtime assertion flag ${flag}`);
    values.set(key, value);
  }

  const target = values.get('target');
  if (!target) throw new Error('--target is required');
  if (!PLATFORM_PACKAGES.some((entry) => entry.target === target)) {
    throw new Error(`Unknown package target ${target}`);
  }
  if (!values.has('floor')) return { target, floor: null };
  const floorName = values.get('floor');
  if (!floorName) {
    throw new Error('--floor requires a non-empty glibc or musl value');
  }
  if (!target.startsWith('linux-')) {
    throw new Error('Distro/libc floor assertions are valid only for Linux targets');
  }

  const floor = RUNTIME_FLOORS[floorName];
  if (!floor?.family || !floor?.versionPrefix || !floor?.distro) {
    throw new Error('--floor must name the glibc or musl runtime floor');
  }
  if (
    (target.endsWith('-gnu') && floor.family !== 'glibc')
    || (target.endsWith('-musl') && floor.family !== 'musl')
  ) {
    throw new Error(`Target ${target} is inconsistent with runtime floor ${floorName}`);
  }
  return {
    target,
    floor: {
      distroId: floor.distro.id,
      distroVersionPrefix: floor.distro.versionPrefix,
      libcFamily: floor.family,
      libcVersionPrefix: floor.versionPrefix,
    },
  };
};

const main = () => {
  const expected = parseRuntimeAssertionArguments(process.argv.slice(2));
  const observed = inspectRuntimeEnvironment();
  assertRuntimeEnvironment(observed, expected);
  const details = observed.distro
    ? `; ${observed.distro.id} ${observed.distro.version}; `
      + `${observed.libc.family} ${observed.libc.version}`
    : '';
  console.log(`Runtime environment contract OK: ${observed.target}${details}.`);
};

const invokedAsScript = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedAsScript) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
