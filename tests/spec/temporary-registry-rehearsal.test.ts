import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PLATFORM_PACKAGES } from '../../scripts/package-contract.mjs';
import {
  assertAnonymousMutationRejected,
  assertDistTags,
  CLEANUP_TIMEOUT_MS,
  COMMAND_TIMEOUT_MS,
  createIsolatedNpmEnvironment,
  FORWARD_FIX_STAGING_TAG,
  REGISTRY_READY_TIMEOUT_MS,
  REGISTRY_REQUEST_TIMEOUT_MS,
  selectorInstallArguments,
  syntheticRecoveryVersions,
} from '../../scripts/rehearse-temporary-registry.mjs';

const repositoryRoot = resolve(import.meta.dirname, '..', '..');

describe('temporary registry auth isolation', () => {
  it('retries one closed socket but still requires an explicit auth rejection', async () => {
    const requests: Array<{ url: string; options: RequestInit }> = [];
    const request = async (url: string, options: RequestInit) => {
      requests.push({ url, options });
      if (requests.length === 1) {
        throw new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET' } });
      }
      return { status: 403 };
    };
    await expect(assertAnonymousMutationRejected({
      registry: 'http://127.0.0.1:4873',
      packageName: 'ndarx',
      version: '0.1.0-alpha.1',
      request,
    })).resolves.toBeUndefined();
    expect(requests).toHaveLength(2);
    expect(requests[0]?.options.headers).toMatchObject({ connection: 'close' });

    await expect(assertAnonymousMutationRejected({
      registry: 'http://127.0.0.1:4873',
      packageName: 'ndarx',
      version: '0.1.0-alpha.1',
      request: async () => ({ status: 200, text: async () => 'accepted' }),
    })).rejects.toThrow(/expected 401\/403/);
    await expect(assertAnonymousMutationRejected({
      registry: 'http://127.0.0.1:4873',
      packageName: 'ndarx',
      version: '0.1.0-alpha.1',
      request: async () => { throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }); },
    })).rejects.toThrow(/fetch failed/);

    let repeatedFailures = 0;
    await expect(assertAnonymousMutationRejected({
      registry: 'http://127.0.0.1:4873',
      packageName: 'ndarx',
      version: '0.1.0-alpha.1',
      request: async () => {
        repeatedFailures++;
        throw new TypeError('fetch failed', { cause: { code: 'UND_ERR_SOCKET' } });
      },
    })).rejects.toThrow(/fetch failed/);
    expect(repeatedFailures).toBe(2);
  });

  it('removes inherited npm credentials and configuration', () => {
    const isolated = createIsolatedNpmEnvironment({
      environment: {
        CI: 'true',
        NODE_AUTH_TOKEN: 'node-secret',
        NPM_TOKEN: 'npm-secret',
        npm_config_registry: 'https://unexpected.invalid',
        NPM_CONFIG_PROVENANCE: 'true',
        npm_execpath: '/opt/npm/npm-cli.js',
      },
      userConfigPath: '/tmp/anonymous.npmrc',
      globalConfigPath: '/tmp/global.npmrc',
      cachePath: '/tmp/npm-cache',
    });

    expect(isolated).toMatchObject({
      CI: 'true',
      npm_execpath: '/opt/npm/npm-cli.js',
      NPM_CONFIG_USERCONFIG: '/tmp/anonymous.npmrc',
      NPM_CONFIG_GLOBALCONFIG: '/tmp/global.npmrc',
      NPM_CONFIG_CACHE: '/tmp/npm-cache',
      NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    });
    expect(isolated).not.toHaveProperty('NODE_AUTH_TOKEN');
    expect(isolated).not.toHaveProperty('NPM_TOKEN');
    expect(isolated).not.toHaveProperty('npm_config_registry');
    expect(isolated).not.toHaveProperty('NPM_CONFIG_PROVENANCE');
  });

  it('requires authentication for both package globs', () => {
    const config = readFileSync(
      resolve(repositoryRoot, 'scripts', 'verdaccio-alpha.yaml'),
      'utf8',
    );
    expect(config.match(/^\s+publish: \$authenticated$/gm)).toHaveLength(3);
    expect(config.match(/^\s+unpublish: \$authenticated$/gm)).toHaveLength(3);
    expect(config).not.toMatch(/^\s+publish: \$all$/m);
    expect(config).not.toMatch(/^\s+unpublish: \$all$/m);
  });
});

describe('temporary registry selector matrix', () => {
  it('maps every retained target to explicit npm os/cpu/libc flags', () => {
    const selectors = Object.fromEntries(
      PLATFORM_PACKAGES.map((platform) => [
        platform.target,
        selectorInstallArguments(platform),
      ]),
    );

    expect(selectors).toEqual({
      'darwin-arm64': ['--os=darwin', '--cpu=arm64'],
      'darwin-x64': ['--os=darwin', '--cpu=x64'],
      'linux-arm64-gnu': ['--os=linux', '--cpu=arm64', '--libc=glibc'],
      'linux-arm64-musl': ['--os=linux', '--cpu=arm64', '--libc=musl'],
      'linux-x64-gnu': ['--os=linux', '--cpu=x64', '--libc=glibc'],
      'linux-x64-musl': ['--os=linux', '--cpu=x64', '--libc=musl'],
      'win32-x64-msvc': ['--os=win32', '--cpu=x64'],
    });
  });

  it('runs the release-blocking job on both Node majors with a hard timeout', () => {
    const workflow = readFileSync(
      resolve(repositoryRoot, '.github', 'workflows', 'release.yml'),
      'utf8',
    );
    const start = workflow.indexOf('  test-temporary-registry:');
    const end = workflow.indexOf('\n  candidate-evidence:', start);
    const job = workflow.slice(start, end);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(job).toContain('node: [22, 24, 26]');
    expect(job).toContain('timeout-minutes: 30');
    expect(job).toContain('npm install --global npm@11.15.0');
  });

  it('grants checks write only to the reusable quality job and bounds promotion authority', () => {
    const releaseWorkflow = readFileSync(
      resolve(repositoryRoot, '.github', 'workflows', 'release.yml'),
      'utf8',
    ).replace(/\r\n/g, '\n');
    const releaseHeader = releaseWorkflow.slice(0, releaseWorkflow.indexOf('\njobs:'));
    const qualityStart = releaseWorkflow.indexOf('  quality:');
    const qualityEnd = releaseWorkflow.indexOf('\n  safety:', qualityStart);
    const qualityJob = releaseWorkflow.slice(qualityStart, qualityEnd);

    expect(releaseHeader).toContain('permissions:\n  contents: read');
    expect(releaseHeader).not.toContain('checks: write');
    expect(qualityJob).toContain('checks: write');
    expect(releaseWorkflow).not.toContain('environment: npm-publication');

    const promotionWorkflow = readFileSync(
      resolve(repositoryRoot, '.github', 'workflows', 'publish-candidate.yml'),
      'utf8',
    ).replace(/\r\n/g, '\n');
    const publishStart = promotionWorkflow.indexOf('  publish:');
    const publishEnd = promotionWorkflow.indexOf('\n  verify-published:', publishStart);
    const publishJob = promotionWorkflow.slice(publishStart, publishEnd);
    expect(publishJob).toContain('timeout-minutes: 30');
    expect(publishJob).toContain('environment: npm-publication');
    expect(publishJob).toContain('id-token: write');

    const ciWorkflow = readFileSync(
      resolve(repositoryRoot, '.github', 'workflows', 'ci.yml'),
      'utf8',
    ).replace(/\r\n/g, '\n');
    const ciHeader = ciWorkflow.slice(0, ciWorkflow.indexOf('\njobs:'));
    expect(ciHeader).toContain('permissions:\n  contents: read');
    expect(ciHeader).not.toContain('checks: write');
  });
});

describe('temporary registry recovery state', () => {
  it('derives distinct baseline and forward-fix versions', () => {
    expect(syntheticRecoveryVersions('0.1.0-alpha.3')).toEqual({
      baseline: '0.1.0-0.rehearsal.baseline',
      forwardFix: '0.1.1-0.rehearsal.forward-fix',
    });
  });

  it('fails closed when latest moves or a removed tag remains', () => {
    expect(() => assertDistTags(
      'ndarx',
      { latest: '0.1.0-0.rehearsal.baseline', next: '0.1.1-0.rehearsal.forward-fix' },
      {
        expected: {
          latest: '0.1.0-0.rehearsal.baseline',
          next: '0.1.1-0.rehearsal.forward-fix',
        },
        absent: [FORWARD_FIX_STAGING_TAG],
      },
    )).not.toThrow();
    expect(() => assertDistTags(
      'ndarx',
      { latest: '0.1.0-alpha.3' },
      { expected: { latest: '0.1.0-0.rehearsal.baseline' } },
    )).toThrow(/latest tag/);
    expect(() => assertDistTags(
      'ndarx',
      { latest: '0.1.0-0.rehearsal.baseline', next: '0.1.0-alpha.3' },
      { absent: ['next'] },
    )).toThrow(/next tag unexpectedly points/);
  });

  it('keeps every external wait bounded', () => {
    expect(COMMAND_TIMEOUT_MS).toBeGreaterThan(0);
    expect(CLEANUP_TIMEOUT_MS).toBeGreaterThan(0);
    expect(REGISTRY_READY_TIMEOUT_MS).toBeGreaterThan(0);
    expect(REGISTRY_REQUEST_TIMEOUT_MS).toBeGreaterThan(0);
    expect(REGISTRY_REQUEST_TIMEOUT_MS).toBeLessThan(REGISTRY_READY_TIMEOUT_MS);
  });
});
