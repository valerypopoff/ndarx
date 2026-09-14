import { describe, expect, it } from 'vitest';
import {
  assertLockfileRootPlatformOptionals,
  platformOptionalDependencies,
} from '../../scripts/package-contract.mjs';

describe('platform package contract', () => {
  const expected = platformOptionalDependencies('ndarx', '0.1.0-alpha.1');

  it('accepts an exact root lockfile copy of the platform optional contract', () => {
    expect(Object.keys(expected)).toHaveLength(7);
    expect(Object.values(expected)).toEqual(Array(7).fill('0.1.0-alpha.1'));
    expect(() => assertLockfileRootPlatformOptionals({
      packages: { '': { optionalDependencies: expected } },
    }, expected)).not.toThrow();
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
  });
});
