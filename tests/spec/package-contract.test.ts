import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PLATFORM_PACKAGES,
  assertLockfileRootPlatformOptionals,
  platformOptionalDependencies,
  platformOptionalDependenciesMatch,
} from '../../scripts/package-contract.mjs';

describe('platform package contract', () => {
  const expected = platformOptionalDependencies('ndarx-test', '1.2.3');
  const platformEntries = Object.fromEntries(PLATFORM_PACKAGES.map(({ target, os, arch, libc }) => [
    `node_modules/ndarx-test-${target}`,
    { version: '1.2.3', optional: true, os: [os], cpu: [arch], ...(libc ? { libc: [libc] } : {}) },
  ]));
  const lock = (optionals = expected, entries = platformEntries) => ({
    packages: { '': { name: 'ndarx-test', optionalDependencies: optionals }, ...entries },
  });

  it('accepts an exact root lockfile copy of the platform optional contract', () => {
    expect(Object.keys(expected)).toHaveLength(7);
    expect(Object.values(expected)).toEqual(Array(7).fill('1.2.3'));
    expect(() => assertLockfileRootPlatformOptionals(lock(), expected)).not.toThrow();
  });

  it('treats semantically identical manifests as equal regardless of key order', () => {
    const reordered = Object.fromEntries(Object.entries(expected).reverse());
    expect(platformOptionalDependenciesMatch(reordered, expected)).toBe(true);
  });

  it('rejects stale, missing, or widened root lockfile optional dependencies', () => {
    const stale = { ...expected, 'ndarx-win32-x64-msvc': '0.0.1' };
    expect(() => assertLockfileRootPlatformOptionals(lock(stale), expected)).toThrow(/exactly match/);
    expect(() => assertLockfileRootPlatformOptionals({ packages: { '': {} } }, expected))
      .toThrow(/string-valued object/);
    expect(() => assertLockfileRootPlatformOptionals(lock({ ...expected, unrelated: '1.0.0' }), expected))
      .toThrow(/exactly match/);
    expect(platformOptionalDependenciesMatch(
      { ...expected, 'ndarx-win32-x64-msvc': 123 },
      expected,
    )).toBe(false);
  });

  it('rejects missing and stale platform package lock entries before npm 11 clean installs', () => {
    const missing = { ...platformEntries };
    delete missing['node_modules/ndarx-test-darwin-arm64'];
    expect(() => assertLockfileRootPlatformOptionals(lock(expected, missing), expected))
      .toThrow(/ndarx-test-darwin-arm64/);
    const wrong = { ...platformEntries,
      'node_modules/ndarx-test-linux-x64-gnu': {
        ...platformEntries['node_modules/ndarx-test-linux-x64-gnu'], libc: ['musl'],
      },
    };
    expect(() => assertLockfileRootPlatformOptionals(lock(expected, wrong), expected))
      .toThrow(/ndarx-test-linux-x64-gnu/);
  });

  it('keeps the checkout manifest and lockfile on the same exact contract', () => {
    const rootPackage = JSON.parse(
      readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    );
    const packageLock = JSON.parse(
      readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8'),
    );
    const checkoutExpected = platformOptionalDependencies(rootPackage.name, rootPackage.version);

    expect(rootPackage.optionalDependencies).toEqual(checkoutExpected);
    expect(() => assertLockfileRootPlatformOptionals(packageLock, checkoutExpected)).not.toThrow();
  });
});
