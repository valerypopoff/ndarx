import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  assertLockfileRootPlatformOptionals,
  platformOptionalDependencies,
  platformOptionalDependenciesMatch,
} from '../../scripts/package-contract.mjs';

describe('platform package contract', () => {
  const expected = platformOptionalDependencies('ndarx-test', '1.2.3');

  it('accepts an exact root lockfile copy of the platform optional contract', () => {
    expect(Object.keys(expected)).toHaveLength(7);
    expect(Object.values(expected)).toEqual(Array(7).fill('1.2.3'));
    expect(() => assertLockfileRootPlatformOptionals({
      packages: { '': { optionalDependencies: expected } },
    }, expected)).not.toThrow();
  });

  it('treats semantically identical manifests as equal regardless of key order', () => {
    const reordered = Object.fromEntries(Object.entries(expected).reverse());
    expect(platformOptionalDependenciesMatch(reordered, expected)).toBe(true);
  });

  it('rejects stale, missing, or widened root lockfile optional dependencies', () => {
    const stale = { ...expected, 'ndarx-win32-x64-msvc': '0.0.1' };
    expect(() => assertLockfileRootPlatformOptionals({
      packages: { '': { optionalDependencies: stale } },
    }, expected)).toThrow(/exactly match/);
    expect(() => assertLockfileRootPlatformOptionals({ packages: { '': {} } }, expected))
      .toThrow(/string-valued object/);
    expect(() => assertLockfileRootPlatformOptionals({
      packages: { '': { optionalDependencies: { ...expected, unrelated: '1.0.0' } } },
    }, expected)).toThrow(/exactly match/);
    expect(platformOptionalDependenciesMatch(
      { ...expected, 'ndarx-win32-x64-msvc': 123 },
      expected,
    )).toBe(false);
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
