import { describe, expect, it } from 'vitest';
import {
  assertBootstrapRegistryState,
  assertPublishAuthority,
  assertReleaseDocumentation,
  assertDistTagNotDowngraded,
  compareSemver,
  hasNpmWriteCredential,
  isolatedOidcNpmEnvironment,
  isRecoveryAlphaVersion,
  NPM_COMMAND_TIMEOUT_MS,
  publishAuthorityForVersion,
  withoutNpmWriteCredentials,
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

describe('release publication authority', () => {
  it('keeps candidate-record alpha validation narrower than the stable release override', () => {
    expect(isRecoveryAlphaVersion('0.1.0-alpha.1')).toBe(true);
    expect(isRecoveryAlphaVersion('0.1.0-alpha.17')).toBe(true);
    for (const version of ['0.1.0-alpha.0', '0.1.0-alpha.02', '0.1.0-beta.1', '0.1.0', '0.1.0-alpha.2+build']) {
      expect(isRecoveryAlphaVersion(version)).toBe(false);
    }
  });

  it('allows exactly one token-authenticated alpha.1 bootstrap line', () => {
    expect(publishAuthorityForVersion('0.1.0-alpha.1')).toBe('bootstrap');
    expect(() => assertPublishAuthority({
      version: '0.1.0-alpha.1',
      mode: 'bootstrap',
      hasToken: true,
      bootstrapSession: 'start',
    })).not.toThrow();
    expect(() => assertPublishAuthority({
      version: '0.1.0-alpha.1',
      mode: 'bootstrap',
      hasToken: true,
      bootstrapSession: 'resume',
    })).not.toThrow();
  });

  it('rejects missing bootstrap state or credentials', () => {
    expect(() => assertPublishAuthority({
      version: '0.1.0-alpha.1',
      mode: 'bootstrap',
      hasToken: false,
      bootstrapSession: 'start',
    })).toThrow(/credential/);
    expect(() => assertPublishAuthority({
      version: '0.1.0-alpha.1',
      mode: 'bootstrap',
      hasToken: true,
      bootstrapSession: undefined,
    })).toThrow(/start or resume/);
  });

  it('requires tokenless OIDC from alpha.2 onward', () => {
    expect(publishAuthorityForVersion('0.1.0-alpha.2')).toBe('oidc');
    expect(() => assertPublishAuthority({
      version: '0.1.0-alpha.2',
      mode: 'oidc',
      hasToken: false,
      bootstrapSession: undefined,
    })).not.toThrow();
    expect(() => assertPublishAuthority({
      version: '0.1.0-alpha.2',
      mode: 'oidc',
      hasToken: true,
      bootstrapSession: undefined,
    })).toThrow(/rejects long-lived npm credentials/);
    expect(() => assertPublishAuthority({
      version: '0.1.0-alpha.2',
      mode: 'bootstrap',
      hasToken: true,
      bootstrapSession: 'resume',
    })).toThrow(/requires oidc/);
  });

  it('allows bootstrap resume only when every existing name is the approved archive', () => {
    expect(() => assertBootstrapRegistryState({
      session: 'start',
      packages: [{ name: 'ndarx', nameExists: true, candidateState: 'matching' }],
    })).toThrow(/all package names to be absent/);
    expect(() => assertBootstrapRegistryState({
      session: 'resume',
      packages: [
        { name: 'ndarx-linux-x64-gnu', nameExists: true, candidateState: 'matching' },
        { name: 'ndarx', nameExists: false, candidateState: 'absent' },
      ],
    })).not.toThrow();
    expect(() => assertBootstrapRegistryState({
      session: 'resume',
      packages: [
        { name: 'ndarx-linux-x64-gnu', nameExists: true, candidateState: 'absent' },
        { name: 'ndarx', nameExists: false, candidateState: 'absent' },
      ],
    })).toThrow(/do not contain the approved candidate/);
  });

  it('detects alternate npm credential environment shapes without flagging auth policy', () => {
    for (const environment of [
      { NODE_AUTH_TOKEN: 'secret' },
      { NPM_TOKEN: 'secret' },
      { NPM_AUTH_TOKEN: 'secret' },
      { npm_config__auth: 'secret' },
      { 'npm_config_//registry.npmjs.org/:_authtoken': 'secret' },
      { npm_config_password: 'secret' },
      { npm_config_token: 'secret' },
      { npm_config_otp: '123456' },
      { YARN_NPM_AUTH_TOKEN: 'secret' },
      { yarn_npm_auth_ident: 'secret' },
    ]) {
      expect(hasNpmWriteCredential(environment)).toBe(true);
    }
    expect(hasNpmWriteCredential({ NODE_AUTH_TOKEN: '', npm_config_always_auth: 'true' }))
      .toBe(false);
  });

  it('removes every detected write credential from consumer environments', () => {
    const sanitized = withoutNpmWriteCredentials({
      NODE_AUTH_TOKEN: 'secret',
      NPM_AUTH_TOKEN: 'secret',
      npm_config_password: 'secret',
      npm_config_token: 'secret',
      'npm_config_//registry.npmjs.org/:_authtoken': 'secret',
      YARN_NPM_AUTH_TOKEN: 'secret',
      YARN_NPM_AUTH_IDENT: 'secret',
      npm_config_always_auth: 'true',
      SAFE_VALUE: 'retained',
    });
    expect(hasNpmWriteCredential(sanitized)).toBe(false);
    expect(sanitized).toEqual({
      npm_config_always_auth: 'true',
      SAFE_VALUE: 'retained',
    });
  });

  it('isolates OIDC publication from inherited npm and home configuration', () => {
    const isolated = isolatedOidcNpmEnvironment({
      HOME: '/home/inherited',
      USERPROFILE: 'C:\\Users\\inherited',
      NPM_CONFIG_USERCONFIG: '/tmp/inherited-user.npmrc',
      npm_config_globalconfig: '/tmp/inherited-global.npmrc',
      npm_config_registry: 'https://registry.example.test/',
      npm_config_cache: '/tmp/inherited-cache',
      npm_config_otp: '123456',
      npm_config_dry_run: 'true',
      NPM_CONFIG_OFFLINE: 'true',
      npm_config_https_proxy: 'https://proxy.example.test/',
      ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.example.test/',
      SAFE_VALUE: 'retained',
    }, {
      homeDirectory: '/tmp/isolated-home',
      userConfigPath: '/tmp/isolated-home/user.npmrc',
      globalConfigPath: '/tmp/isolated-home/global.npmrc',
      cacheDirectory: '/tmp/isolated-home/cache',
    });

    expect(hasNpmWriteCredential(isolated)).toBe(false);
    expect(isolated).toMatchObject({
      HOME: '/tmp/isolated-home',
      USERPROFILE: '/tmp/isolated-home',
      NPM_CONFIG_USERCONFIG: '/tmp/isolated-home/user.npmrc',
      NPM_CONFIG_GLOBALCONFIG: '/tmp/isolated-home/global.npmrc',
      NPM_CONFIG_CACHE: '/tmp/isolated-home/cache',
      NPM_CONFIG_REGISTRY: 'https://registry.npmjs.org/',
      ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.example.test/',
      SAFE_VALUE: 'retained',
    });
    expect(isolated).not.toHaveProperty('npm_config_userconfig');
    expect(isolated).not.toHaveProperty('npm_config_globalconfig');
    expect(isolated).not.toHaveProperty('npm_config_registry');
    expect(isolated).not.toHaveProperty('npm_config_cache');
    expect(isolated).not.toHaveProperty('npm_config_dry_run');
    expect(isolated).not.toHaveProperty('npm_config_https_proxy');
    expect(isolated).not.toHaveProperty('NPM_CONFIG_OFFLINE');
    expect(NPM_COMMAND_TIMEOUT_MS).toBe(300_000);
  });
});

describe('release documentation gate', () => {
  const limitations = `# Alpha limitations\n\n## Dtypes\n\n${'dtype '.repeat(60)}\n\n## Runtime and platform\n\n${'runtime '.repeat(60)}`;

  it('requires a dated version section with explicit linked limitations', () => {
    expect(() => assertReleaseDocumentation({
      version: '0.1.0-alpha.1',
      changelog: `# Changelog\n\n## [0.1.0-alpha.1] - 2026-07-14\n\n### Known limitations\n\nSee [alpha limitations](docs/alpha-limitations.md).\n`,
      limitations,
    })).not.toThrow();
  });

  it('rejects an Unreleased-only changelog and incomplete limitations page', () => {
    expect(() => assertReleaseDocumentation({
      version: '0.1.0-alpha.1',
      changelog: '# Changelog\n\n## Unreleased\n',
      limitations,
    })).toThrow(/dated/);
    expect(() => assertReleaseDocumentation({
      version: '0.1.0-alpha.1',
      changelog: `## [0.1.0-alpha.1] - 2026-07-14\n\n### Known limitations\n\nSee docs/alpha-limitations.md.\n`,
      limitations: '# Alpha limitations\n',
    })).toThrow(/dtype\/runtime/);
  });
});
