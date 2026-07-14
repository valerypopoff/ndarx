import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  PLATFORM_PACKAGES,
  currentPlatformTarget,
  platformPackageName,
} from '../../scripts/package-contract.mjs';
import {
  createRegistryClient,
  parseVerifierArguments,
  postPublicationSmokeSource,
  sha512Integrity,
  verifyRegistryRelease,
  verifyRegistryReleaseEventually,
  verifyRootOnlyInstall,
} from '../../scripts/verify-published-release.mjs';

const VERSION = '0.1.0-alpha.3';
const ROOT_NAME = 'ndarx';
const REGISTRY = 'https://registry.npmjs.org';
const PROVENANCE = 'https://slsa.dev/provenance/v1';

const sha1 = (bytes: Buffer) =>
  createHash('sha1').update(bytes).digest('hex');

const makeRegistryFixture = ({ provenance = true } = {}) => {
  const platformEntries = PLATFORM_PACKAGES.map(({ target }) => ({
    target,
    name: platformPackageName(ROOT_NAME, target),
    file: `${target}.tgz`,
  }));
  const archives = {
    manifest: {
      packageVersion: VERSION,
      root: { name: ROOT_NAME, file: 'root.tgz' },
      platforms: platformEntries,
    },
    rootTarball: 'memory:root',
    platformTarballs: new Map(
      platformEntries.map(({ target }) => [target, `memory:${target}`]),
    ),
  };
  const bytes = new Map<string, Buffer>();
  const metadata = new Map<string, Record<string, unknown>>();
  const downloads = new Map<string, Buffer>();
  const attestationCalls: string[] = [];
  const metadataCalls: string[] = [];
  const downloadCalls: string[] = [];
  const packageNames = [ROOT_NAME, ...platformEntries.map(({ name }) => name)];

  for (const packageName of packageNames) {
    const retainedPath = packageName === ROOT_NAME
      ? archives.rootTarball
      : archives.platformTarballs.get(
        platformEntries.find(({ name }) => name === packageName)!.target,
      )!;
    const body = Buffer.from(`exact retained bytes for ${packageName}`);
    const tarball = `${REGISTRY}/${encodeURIComponent(packageName)}/-/${VERSION}.tgz`;
    const attestations = `${REGISTRY}/-/npm/v1/attestations/${packageName}@${VERSION}`;
    bytes.set(retainedPath, body);
    downloads.set(tarball, body);
    metadata.set(packageName, {
      name: packageName,
      'dist-tags': { next: VERSION, latest: '0.0.1' },
      versions: {
        [VERSION]: {
          name: packageName,
          version: VERSION,
          ...(packageName === ROOT_NAME
            ? {
              optionalDependencies: Object.fromEntries(
                platformEntries.map(({ name }) => [name, VERSION]),
              ),
            }
            : {}),
          dist: {
            integrity: sha512Integrity(body),
            shasum: sha1(body),
            tarball,
            ...(provenance
              ? {
                attestations: {
                  url: attestations,
                  provenance: { predicateType: PROVENANCE },
                },
              }
              : {}),
          },
        },
      },
    });
  }

  const registryClient = {
    registryUrl: REGISTRY,
    async getPackageMetadata(packageName: string) {
      metadataCalls.push(packageName);
      return metadata.get(packageName);
    },
    async downloadTarball(tarball: string) {
      downloadCalls.push(tarball);
      return downloads.get(tarball);
    },
    async getAttestations(url: string) {
      attestationCalls.push(url);
      return {
        attestations: [
          { predicateType: PROVENANCE },
          {
            predicateType:
              'https://github.com/npm/attestation/tree/main/specs/publish/v0.1',
          },
        ],
      };
    },
  };

  return {
    archives,
    attestationCalls,
    bytes,
    downloadCalls,
    metadata,
    metadataCalls,
    registryClient,
  };
};

describe('post-publication registry verification', () => {
  it('permits only HTTPS registries or HTTP loopback rehearsals', () => {
    expect(() => createRegistryClient({
      registryUrl: 'http://registry.example.test',
    })).toThrow(/must use HTTPS/);
    expect(() => createRegistryClient({
      registryUrl: 'ftp://localhost:4873',
    })).toThrow(/must use HTTPS/);
    expect(() => createRegistryClient({
      registryUrl: 'http://127.0.0.1:4873',
      fetchImpl: async () => new Response('{}'),
    })).not.toThrow();
  });

  it('verifies all eight exact versions, tags, bytes, and public attestations', async () => {
    const fixture = makeRegistryFixture();
    const results = await verifyRegistryRelease({
      archives: fixture.archives,
      npmTag: 'next',
      provenanceMode: 'public',
      registryClient: fixture.registryClient,
      readFileImpl: async (path: string) => fixture.bytes.get(path),
    });

    expect(results).toHaveLength(8);
    expect(new Set(results.map(({ name }: { name: string }) => name)).size).toBe(8);
    expect(results.every(({ version }: { version: string }) => version === VERSION)).toBe(true);
    expect(results.every(({ provenance }: { provenance: string }) => provenance === 'available')).toBe(true);
    expect(fixture.metadataCalls).toHaveLength(8);
    expect(fixture.downloadCalls).toHaveLength(8);
    expect(fixture.attestationCalls).toHaveLength(8);
  });

  it('fails closed on partial publication, tag drift, or retained-integrity drift', async () => {
    const cases = [
      {
        label: 'missing exact version',
        mutate(fixture: ReturnType<typeof makeRegistryFixture>) {
          (fixture.metadata.get(ROOT_NAME)!.versions as Record<string, unknown>)[VERSION] = undefined;
        },
        error: /missing exact version/,
      },
      {
        label: 'wrong next tag',
        mutate(fixture: ReturnType<typeof makeRegistryFixture>) {
          (fixture.metadata.get(ROOT_NAME)!['dist-tags'] as Record<string, string>).next =
            '0.1.0-alpha.2';
        },
        error: /next tag must point/,
      },
      {
        label: 'wrong registry integrity',
        mutate(fixture: ReturnType<typeof makeRegistryFixture>) {
          const version = (fixture.metadata.get(ROOT_NAME)!.versions as Record<string, any>)[VERSION];
          version.dist.integrity = 'sha512-not-the-retained-archive';
        },
        error: /integrity does not match/,
      },
      {
        label: 'prerelease moved latest',
        mutate(fixture: ReturnType<typeof makeRegistryFixture>) {
          (fixture.metadata.get(ROOT_NAME)!['dist-tags'] as Record<string, string>).latest = VERSION;
        },
        error: /must not move the latest tag/,
      },
    ];

    for (const testCase of cases) {
      const fixture = makeRegistryFixture();
      testCase.mutate(fixture);
      await expect(
        verifyRegistryRelease({
          archives: fixture.archives,
          npmTag: 'next',
          provenanceMode: 'public',
          registryClient: fixture.registryClient,
          readFileImpl: async (path: string) => fixture.bytes.get(path),
        }),
        testCase.label,
      ).rejects.toThrow(testCase.error);
    }
  });

  it('requires public provenance but records the private-repository limitation', async () => {
    const publicFixture = makeRegistryFixture({ provenance: false });
    await expect(
      verifyRegistryRelease({
        archives: publicFixture.archives,
        npmTag: 'next',
        provenanceMode: 'public',
        registryClient: publicFixture.registryClient,
        readFileImpl: async (path: string) => publicFixture.bytes.get(path),
      }),
    ).rejects.toThrow(/missing its public provenance declaration/);

    const privateFixture = makeRegistryFixture({ provenance: false });
    const results = await verifyRegistryRelease({
      archives: privateFixture.archives,
      npmTag: 'next',
      provenanceMode: 'private',
      registryClient: privateFixture.registryClient,
      readFileImpl: async (path: string) => privateFixture.bytes.get(path),
    });
    expect(results.every(({ provenance }: { provenance: string }) =>
      provenance === 'unavailable-private')).toBe(true);
    expect(privateFixture.attestationCalls).toHaveLength(0);
  });

  it('retries only incomplete registry propagation and not integrity failures', async () => {
    const fixture = makeRegistryFixture();
    const rootMetadata = fixture.metadata.get(ROOT_NAME)!;
    const tags = rootMetadata['dist-tags'] as Record<string, string>;
    tags.next = '0.1.0-alpha.2';
    let sleeps = 0;
    const registryClient = {
      ...fixture.registryClient,
      async getPackageMetadata(packageName: string) {
        if (packageName === ROOT_NAME && sleeps > 0) tags.next = VERSION;
        return fixture.registryClient.getPackageMetadata(packageName);
      },
    };
    const results = await verifyRegistryReleaseEventually(
      {
        archives: fixture.archives,
        npmTag: 'next',
        provenanceMode: 'public',
        registryClient,
        readFileImpl: async (path: string) => fixture.bytes.get(path),
      },
      {
        attempts: 2,
        delayMs: 1,
        sleepImpl: async () => { sleeps += 1; },
      },
    );
    expect(results).toHaveLength(8);
    expect(sleeps).toBe(1);

    const corrupt = makeRegistryFixture();
    const version = (corrupt.metadata.get(ROOT_NAME)!.versions as Record<string, any>)[VERSION];
    version.dist.integrity = 'sha512-corrupt';
    const noSleep = vi.fn();
    await expect(
      verifyRegistryReleaseEventually(
        {
          archives: corrupt.archives,
          npmTag: 'next',
          provenanceMode: 'public',
          registryClient: corrupt.registryClient,
          readFileImpl: async (path: string) => corrupt.bytes.get(path),
        },
        { attempts: 3, delayMs: 1, sleepImpl: noSleep },
      ),
    ).rejects.toThrow(/integrity does not match/);
    expect(noSleep).not.toHaveBeenCalled();
  });

  it('keeps tarball and attestation requests on the configured registry origin', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      async json() { return { name: ROOT_NAME }; },
      async arrayBuffer() { return new ArrayBuffer(0); },
    }));
    const client = createRegistryClient({
      registryUrl: 'https://registry.example.test/npm',
      fetchImpl,
    });
    await client.getPackageMetadata(ROOT_NAME);
    expect(String(fetchImpl.mock.calls[0][0])).toBe(
      'https://registry.example.test/npm/ndarx',
    );
    await expect(
      client.downloadTarball('https://evil.example/ndarx.tgz', `${ROOT_NAME}@${VERSION}`),
    ).rejects.toThrow(/must stay on registry origin/);
  });
});
describe('post-publication root-only install verification', () => {
  it('installs only the root spec, audits signatures, and runs workflow diagnostics', async () => {
    const calls: Array<{
      command: string;
      args: string[];
      cwd?: string;
      env?: NodeJS.ProcessEnv;
    }> = [];
    const target = currentPlatformTarget();
    const native = PLATFORM_PACKAGES.some((entry) => entry.target === target);
    const platformPackage = native
      ? platformPackageName(ROOT_NAME, target)
      : null;
    const diagnostics = {
      package: { name: ROOT_NAME, version: VERSION, buildIdentity: 'test-build' },
      backend: {
        tier: native ? 'native' : 'wasm',
        wasmFlavor: native ? null : 'scalar',
        nativeFallbackReason: native ? null : 'native-package-missing',
      },
      platform: {
        target,
        package: platformPackage,
        os: process.platform,
        arch: process.arch,
      },
      runtime: {
        engine: 'node',
        node: process.version,
        v8: process.versions.v8,
        napi: process.versions.napi ?? null,
        modules: process.versions.modules ?? null,
      },
    };

    const runProcess = async (
      command: string,
      args: string[],
      options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
    ) => {
      calls.push({ command, args, cwd: options.cwd, env: options.env });
      if (args.includes('install')) {
        const nodeModules = join(options.cwd!, 'node_modules');
        await mkdir(join(nodeModules, ROOT_NAME), { recursive: true });
        await writeFile(
          join(nodeModules, ROOT_NAME, 'package.json'),
          JSON.stringify({ name: ROOT_NAME, version: VERSION }),
        );
        if (platformPackage) {
          await mkdir(join(nodeModules, platformPackage), { recursive: true });
          await writeFile(
            join(nodeModules, platformPackage, 'package.json'),
            JSON.stringify({ name: platformPackage, version: VERSION }),
          );
        }
      }
      if (args.some((argument) => argument.endsWith('post-publication-smoke.cjs'))) {
        return {
          stdout: `NDARX_POST_PUBLISH_DIAGNOSTICS=${JSON.stringify(diagnostics)}\n`,
          stderr: '',
        };
      }
      return { stdout: '', stderr: '' };
    };

    const result = await verifyRootOnlyInstall({
      rootPackageName: ROOT_NAME,
      version: VERSION,
      npmTag: 'next',
      registryUrl: REGISTRY,
      runProcess,
      nodeExecutable: 'node-test',
      npmCli: 'npm-cli-test.js',
      environment: {
        NODE_AUTH_TOKEN: 'must-not-reach-public-install',
        NPM_AUTH_TOKEN: 'must-not-reach-public-install',
        npm_config_example_auth: 'must-also-be-removed',
        npm_config_password: 'must-also-be-removed',
        npm_config_token: 'must-also-be-removed',
        'npm_config_//registry.npmjs.org/:_authtoken': 'must-also-be-removed',
        YARN_NPM_AUTH_TOKEN: 'must-also-be-removed',
        YARN_NPM_AUTH_IDENT: 'must-also-be-removed',
        SAFE_VALUE: 'retained',
      },
    });

    expect(result.installed).toBe(`${ROOT_NAME}@${VERSION}`);
    expect(result.diagnostics).toEqual(diagnostics);
    const install = calls.find(({ args }) => args.includes('install'))!;
    expect(install.args).toContain(`${ROOT_NAME}@next`);
    expect(install.args.some((argument) =>
      argument.startsWith(`${ROOT_NAME}-`) && argument.includes('@'))).toBe(false);
    expect(install.env?.NODE_AUTH_TOKEN).toBeUndefined();
    expect(install.env?.NPM_AUTH_TOKEN).toBeUndefined();
    expect(install.env?.npm_config_example_auth).toBeUndefined();
    expect(install.env?.npm_config_password).toBeUndefined();
    expect(install.env?.npm_config_token).toBeUndefined();
    expect(install.env?.['npm_config_//registry.npmjs.org/:_authtoken']).toBeUndefined();
    expect(install.env?.YARN_NPM_AUTH_TOKEN).toBeUndefined();
    expect(install.env?.YARN_NPM_AUTH_IDENT).toBeUndefined();
    expect(install.env?.SAFE_VALUE).toBe('retained');
    expect(install.env?.NPM_CONFIG_USERCONFIG).toMatch(/public\.npmrc$/);
    expect(install.env?.NPM_CONFIG_GLOBALCONFIG).toMatch(/public-global\.npmrc$/);
    expect(calls.some(({ args }) =>
      args.includes('audit') && args.includes('signatures'))).toBe(true);
    expect(calls.some(({ args }) =>
      args.some((argument) => argument.endsWith('post-publication-smoke.cjs')))).toBe(true);
    expect(calls.some(({ args }) =>
      args.includes('publish') || args.includes('dist-tag'))).toBe(false);
  });

  it('embeds exact workflow and runtime diagnostic assertions in the consumer smoke', () => {
    const source = postPublicationSmokeSource({
      expectedTier: 'native',
      expectedVersion: VERSION,
      expectedTarget: 'linux-x64-gnu',
      expectedPlatformPackage: 'ndarx-linux-x64-gnu',
      expectedFallbackReason: null,
    });
    expect(source).toContain('const standardized =');
    expect(source).toContain('np.showRuntime()');
    expect(source).toContain(`assert.equal(diagnostics.package.version, "${VERSION}")`);
    expect(source).toContain('NDARX_POST_PUBLISH_DIAGNOSTICS=');
  });
});

describe('post-publication verifier CLI', () => {
  it('requires an explicit retained directory and truthful provenance mode', () => {
    expect(parseVerifierArguments(
      ['--release-directory', 'release-packages', '--provenance', 'public'],
      {},
    )).toMatchObject({
      releaseDirectory: 'release-packages',
      provenanceMode: 'public',
      registryUrl: REGISTRY,
    });
    expect(() => parseVerifierArguments(['release-packages'], {})).toThrow(
      /provenance public\|private/,
    );
    expect(() => parseVerifierArguments(['--provenance', 'public'], {})).toThrow(
      /release directory/,
    );
  });
});
