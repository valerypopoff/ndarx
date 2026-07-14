import { describe, expect, it } from 'vitest';
import {
  assertDistTagNotDowngraded,
  compareSemver,
} from '../../scripts/release-policy.mjs';

describe('release dist-tag policy', () => {
  it('compares SemVer precedence rather than lexicographic version text', () => {
    expect(compareSemver('0.1.0-alpha.2', '0.1.0-alpha.1')).toBe(1);
    expect(compareSemver('0.1.0-alpha.10', '0.1.0-alpha.2')).toBe(1);
    expect(compareSemver('0.1.0-alpha', '0.1.0-alpha.1')).toBe(-1);
    expect(compareSemver('0.1.0', '0.1.0-alpha.99')).toBe(1);
    expect(compareSemver('1.2.3+build.2', '1.2.3+build.1')).toBe(0);
  });

  it('rejects invalid SemVer and a shared dist-tag downgrade', () => {
    expect(() => compareSemver('0.1.0-alpha.01', '0.1.0-alpha.1')).toThrow(
      /leading zeroes/,
    );
    expect(() =>
      assertDistTagNotDowngraded({
        candidateVersion: '0.1.0-alpha.1',
        currentVersion: '0.1.0-alpha.2',
        packageName: 'ndarx',
        npmTag: 'next',
      }),
    ).toThrow(/move ndarx's next tag backward/);
  });

  it('allows an equal or newer retained release to continue', () => {
    for (const candidateVersion of ['0.1.0-alpha.2', '0.1.0-alpha.3']) {
      expect(() =>
        assertDistTagNotDowngraded({
          candidateVersion,
          currentVersion: '0.1.0-alpha.2',
          packageName: 'ndarx-linux-x64-gnu',
          npmTag: 'next',
        }),
      ).not.toThrow();
    }
  });
});
