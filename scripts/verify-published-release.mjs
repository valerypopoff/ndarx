#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import process from 'node:process';

import { alphaWorkflowSmokeSource } from './alpha-workflow-smoke.mjs';
import {
  PLATFORM_PACKAGES,
  currentPlatformTarget,
  platformPackageName,
  platformOptionalDependencies,
  platformOptionalDependenciesMatch,
} from './package-contract.mjs';
import { loadReleaseArchives } from './release-archives.mjs';
import {
  npmTagForReleaseVersion,
  withoutNpmWriteCredentials,
} from './release-policy.mjs';

const DEFAULT_REGISTRY_URL = 'https://registry.npmjs.org';
const PROVENANCE_PREDICATE = 'https://slsa.dev/provenance/v1';
const PUBLISH_ATTESTATION_PREFIX =
  'https://github.com/npm/attestation/tree/main/specs/publish/';

const isRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const packagePath = (nodeModulesDirectory, packageName) =>
  join(nodeModulesDirectory, ...packageName.split('/'));

const publicRegistryEnvironment = (
  environment,
  userConfigPath,
  globalConfigPath,
) => {
  const sanitized = withoutNpmWriteCredentials(environment);
  sanitized.NPM_CONFIG_USERCONFIG = userConfigPath;
  sanitized.NPM_CONFIG_GLOBALCONFIG = globalConfigPath;
  return sanitized;
};

export const sha512Integrity = (bytes) =>
  `sha512-${createHash('sha512').update(bytes).digest('base64')}`;

const sha1Digest = (bytes) =>
  createHash('sha1').update(bytes).digest('hex');

const normalizedRegistryUrl = (registryUrl) => {
  const url = new URL(registryUrl);
  const loopback = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new Error(
      `Registry URL must use HTTPS, except HTTP on localhost/127.0.0.1: ${registryUrl}`,
    );
  }
  url.pathname = url.pathname.replace(/\/+$/, '');
  url.search = '';
  url.hash = '';
  return url;
};

export const createRegistryClient = ({
  registryUrl = DEFAULT_REGISTRY_URL,
  fetchImpl = globalThis.fetch,
  requestTimeoutMs = 30_000,
} = {}) => {
  if (typeof fetchImpl !== 'function') {
    throw new Error('A Fetch-compatible implementation is required');
  }
  if (!Number.isSafeInteger(requestTimeoutMs) || requestTimeoutMs <= 0) {
    throw new Error('requestTimeoutMs must be a positive safe integer');
  }
  const registry = normalizedRegistryUrl(registryUrl);

  const assertRegistryResource = (resource, label) => {
    const url = new URL(resource);
    if (url.origin !== registry.origin) {
      throw new Error(
        `${label} URL must stay on registry origin ${registry.origin}, got ${url.origin}`,
      );
    }
    return url;
  };

  const request = async (url, label, accept, allowMissing = false) => {
    let response;
    try {
      response = await fetchImpl(url, {
        headers: {
          accept,
          'cache-control': 'no-cache',
        },
        redirect: allowMissing ? 'error' : 'follow',
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${label} request failed: ${message}`, { cause: error });
    }
    if (typeof response?.url === 'string' && response.url) {
      const finalOrigin = new URL(response.url).origin;
      if (finalOrigin !== registry.origin) {
        throw new Error(
          `${label} redirected outside registry origin ${registry.origin} to ${finalOrigin}`,
        );
      }
    }
    if (allowMissing && response?.status === 404) {
      const body = await response.json();
      const missing = body?.error === 'Not found' ||
        (registry.hostname === '127.0.0.1' && body?.error === 'no such package available');
      if (missing && Object.keys(body).length === 1) {
        return undefined;
      }
      throw new Error(`${label} returned an unexpected 404 response`);
    }
    if (!response?.ok) {
      throw new Error(
        `${label} request failed with HTTP ${response?.status ?? '(unknown)'}`,
      );
    }
    return response;
  };

  return Object.freeze({
    registryUrl: registry.href.replace(/\/$/, ''),

    async getPackageMetadata(packageName, { allowMissing = false } = {}) {
      const packageUrl = new URL(
        `${registry.pathname}/${encodeURIComponent(packageName)}`.replace(/\/{2,}/g, '/'),
        registry,
      );
      const response = await request(
        packageUrl,
        `npm metadata for ${packageName}`,
        'application/json',
        allowMissing,
      );
      return response?.json();
    },

    async downloadTarball(tarballUrl, packageSpec) {
      const url = assertRegistryResource(tarballUrl, `${packageSpec} tarball`);
      const response = await request(
        url,
        `npm tarball for ${packageSpec}`,
        'application/octet-stream',
      );
      return Buffer.from(await response.arrayBuffer());
    },

    async getAttestations(attestationsUrl, packageSpec) {
      const url = assertRegistryResource(
        attestationsUrl,
        `${packageSpec} attestations`,
      );
      const response = await request(
        url,
        `npm attestations for ${packageSpec}`,
        'application/json',
      );
      return response.json();
    },
  });
};

const resolveNpmCli = ({
  nodeExecutable = process.execPath,
  npmExecPath = process.env.npm_execpath,
} = {}) => {
  const executableDirectory = dirname(nodeExecutable);
  const candidates = [
    npmExecPath,
    join(executableDirectory, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    resolve(
      executableDirectory,
      '..',
      'lib',
      'node_modules',
      'npm',
      'bin',
      'npm-cli.js',
    ),
  ];
  const npmCli = candidates.find((candidate) => candidate && existsSync(candidate));
  if (!npmCli) {
    throw new Error(
      'Could not locate npm-cli.js. Run the verifier through npm or provide npm_execpath.',
    );
  }
  return npmCli;
};

export const createProcessRunner = ({ timeoutMs = 10 * 60_000 } = {}) => {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new Error('timeoutMs must be a positive safe integer');
  }
  return async (command, args, { cwd, env = process.env } = {}) => {
    const result = spawnSync(command, args, {
      cwd,
      env,
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: timeoutMs,
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim();
      throw new Error(
        `${command} ${args.join(' ')} exited with ${result.status}` +
          (output ? `\n${output}` : ''),
      );
    }
    return {
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
    };
  };
};

export const expectedPublishedPackages = (archives) => [
  {
    kind: 'root',
    name: archives.manifest.root.name,
    target: null,
    tarball: archives.rootTarball,
  },
  ...PLATFORM_PACKAGES.map(({ target }) => {
    const entry = archives.manifest.platforms.find(
      (platform) => platform.target === target,
    );
    if (!entry) throw new Error(`Retained manifest is missing platform ${target}`);
    const tarball = archives.platformTarballs.get(target);
    if (!tarball) throw new Error(`Retained archives are missing platform ${target}`);
    return {
      kind: 'platform',
      name: entry.name,
      target,
      tarball,
    };
  }),
];

const assertExactOptionalDependencies = ({
  metadata,
  rootPackageName,
  version,
}) => {
  const expected = platformOptionalDependencies(rootPackageName, version);
  const actual = metadata.optionalDependencies;
  if (!isRecord(actual)) {
    throw new Error(`${rootPackageName}@${version} is missing optionalDependencies`);
  }
  if (!platformOptionalDependenciesMatch(actual, expected)) {
    throw new Error(
      `${rootPackageName}@${version} registry optionalDependencies do not match all seven exact platform versions`,
    );
  }
};

const verifyProvenanceAvailability = async ({
  dist,
  packageSpec,
  provenanceMode,
  registryClient,
}) => {
  const declaration = dist.attestations;
  if (declaration === undefined) {
    if (provenanceMode === 'public') {
      throw new Error(`${packageSpec} is missing its public provenance declaration`);
    }
    return 'unavailable-private';
  }
  if (
    !isRecord(declaration) ||
    typeof declaration.url !== 'string' ||
    !isRecord(declaration.provenance) ||
    declaration.provenance.predicateType !== PROVENANCE_PREDICATE
  ) {
    throw new Error(`${packageSpec} has an invalid provenance declaration`);
  }

  const response = await registryClient.getAttestations(
    declaration.url,
    packageSpec,
  );
  if (!isRecord(response) || !Array.isArray(response.attestations)) {
    throw new Error(`${packageSpec} attestation endpoint returned an invalid body`);
  }
  const predicateTypes = response.attestations.map((entry) =>
    isRecord(entry) ? entry.predicateType : undefined,
  );
  if (!predicateTypes.includes(PROVENANCE_PREDICATE)) {
    throw new Error(`${packageSpec} attestation endpoint is missing SLSA provenance`);
  }
  if (
    !predicateTypes.some(
      (predicateType) =>
        typeof predicateType === 'string' &&
        predicateType.startsWith(PUBLISH_ATTESTATION_PREFIX),
    )
  ) {
    throw new Error(`${packageSpec} attestation endpoint is missing npm publish attestation`);
  }
  return 'available';
};

export const verifyRegistryRelease = async ({
  archives,
  npmTag,
  provenanceMode,
  registryClient,
  readFileImpl = readFile,
}) => {
  if (provenanceMode !== 'public' && provenanceMode !== 'private') {
    throw new Error('provenanceMode must be public or private');
  }
  const version = archives.manifest.packageVersion;
  const packages = expectedPublishedPackages(archives);
  if (packages.length !== 8) {
    throw new Error(`Expected eight published packages, found ${packages.length}`);
  }

  const results = [];
  for (const expected of packages) {
    const packageSpec = `${expected.name}@${version}`;
    const retainedBytes = await readFileImpl(expected.tarball);
    const retainedIntegrity = sha512Integrity(retainedBytes);
    const metadata = await registryClient.getPackageMetadata(expected.name);
    if (!isRecord(metadata) || metadata.name !== expected.name) {
      throw new Error(`Registry metadata identity mismatch for ${expected.name}`);
    }
    const distTags = metadata['dist-tags'];
    if (!isRecord(distTags) || distTags[npmTag] !== version) {
      throw new Error(
        `${expected.name}'s ${npmTag} tag must point to ${version}, got ${distTags?.[npmTag] ?? '(missing)'}`,
      );
    }
    if (npmTag !== 'latest' && distTags.latest === version) {
      throw new Error(`${expected.name}@${version} must not move the latest tag`);
    }
    const versionMetadata = isRecord(metadata.versions)
      ? metadata.versions[version]
      : undefined;
    if (
      !isRecord(versionMetadata) ||
      versionMetadata.name !== expected.name ||
      versionMetadata.version !== version
    ) {
      throw new Error(`Registry is missing exact version ${packageSpec}`);
    }
    const dist = versionMetadata.dist;
    if (
      !isRecord(dist) ||
      typeof dist.integrity !== 'string' ||
      typeof dist.shasum !== 'string' ||
      typeof dist.tarball !== 'string'
    ) {
      throw new Error(`${packageSpec} has incomplete registry dist metadata`);
    }
    if (dist.integrity !== retainedIntegrity) {
      throw new Error(
        `${packageSpec} registry integrity does not match the retained archive`,
      );
    }
    const downloadedBytes = await registryClient.downloadTarball(
      dist.tarball,
      packageSpec,
    );
    if (sha512Integrity(downloadedBytes) !== retainedIntegrity) {
      throw new Error(`${packageSpec} downloaded tarball integrity mismatch`);
    }
    if (sha1Digest(downloadedBytes) !== dist.shasum.toLowerCase()) {
      throw new Error(`${packageSpec} downloaded tarball shasum mismatch`);
    }
    if (expected.kind === 'root') {
      assertExactOptionalDependencies({
        metadata: versionMetadata,
        rootPackageName: expected.name,
        version,
      });
    }
    const provenance = await verifyProvenanceAvailability({
      dist,
      packageSpec,
      provenanceMode,
      registryClient,
    });
    results.push({
      name: expected.name,
      version,
      npmTag,
      integrity: retainedIntegrity,
      provenance,
    });
  }
  return results;
};

const isRetryableRegistryState = (error) => {
  const message = error instanceof Error ? error.message : String(error);
  return /request failed(?::| with HTTP (?:404|408|429|5\d\d))|'s \S+ tag must point|Registry is missing exact version|incomplete registry dist metadata|missing its public provenance declaration|attestation endpoint (?:returned an invalid body|is missing)/i.test(
    message,
  );
};

const delay = (milliseconds) =>
  new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));

export const verifyRegistryReleaseEventually = async (
  options,
  {
    attempts = 6,
    delayMs = 5_000,
    sleepImpl = delay,
    onRetry = () => {},
  } = {},
) => {
  if (!Number.isSafeInteger(attempts) || attempts <= 0) {
    throw new Error('registry verification attempts must be a positive safe integer');
  }
  if (!Number.isSafeInteger(delayMs) || delayMs < 0) {
    throw new Error('registry verification delay must be a non-negative safe integer');
  }
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await verifyRegistryRelease(options);
    } catch (error) {
      if (attempt === attempts || !isRetryableRegistryState(error)) throw error;
      onRetry({ attempt, attempts, delayMs, error });
      await sleepImpl(delayMs);
    }
  }
  throw new Error('Registry verification exhausted without a result');
};

export const postPublicationSmokeSource = ({
  expectedTier,
  expectedVersion,
  expectedTarget,
  expectedPlatformPackage,
  expectedFallbackReason,
}) => `${alphaWorkflowSmokeSource({ expectedTier })}
const diagnostics = np.showRuntime();
assert.deepEqual(np.show_runtime(), diagnostics);
assert.equal(diagnostics.package.name, 'ndarx');
assert.equal(diagnostics.package.version, ${JSON.stringify(expectedVersion)});
assert.equal(diagnostics.backend.tier, ${JSON.stringify(expectedTier)});
assert.equal(diagnostics.platform.target, ${JSON.stringify(expectedTarget)});
assert.equal(diagnostics.platform.package, ${JSON.stringify(expectedPlatformPackage)});
assert.equal(diagnostics.platform.os, process.platform);
assert.equal(diagnostics.platform.arch, process.arch);
assert.equal(diagnostics.runtime.engine, 'node');
assert.equal(diagnostics.runtime.node, process.version);
assert.equal(typeof diagnostics.runtime.v8, 'string');
if (diagnostics.backend.tier === 'native') {
  assert.equal(diagnostics.backend.wasmFlavor, null);
} else {
  assert.ok(['relaxed-simd', 'simd', 'scalar'].includes(diagnostics.backend.wasmFlavor));
}
assert.equal(diagnostics.backend.nativeFallbackReason, ${JSON.stringify(expectedFallbackReason)});
console.log('NDARX_POST_PUBLISH_DIAGNOSTICS=' + JSON.stringify(diagnostics));
`;

const diagnosticsFromOutput = (stdout) => {
  const prefix = 'NDARX_POST_PUBLISH_DIAGNOSTICS=';
  const line = stdout
    .split(/\r?\n/)
    .find((candidate) => candidate.startsWith(prefix));
  if (!line) throw new Error('Installed workflow smoke did not emit runtime diagnostics');
  try {
    return JSON.parse(line.slice(prefix.length));
  } catch (error) {
    throw new Error(`Installed workflow smoke emitted invalid diagnostics: ${error.message}`);
  }
};

export const verifyRootOnlyInstall = async ({
  rootPackageName,
  version,
  npmTag,
  registryUrl = DEFAULT_REGISTRY_URL,
  runProcess = createProcessRunner(),
  nodeExecutable = process.execPath,
  npmCli = resolveNpmCli({ nodeExecutable }),
  keepTemporaryDirectory = false,
  environment = process.env,
  forceWasm = false,
  typescriptCli = join(process.cwd(), 'node_modules', 'typescript', 'bin', 'tsc'),
}) => {
  const target = currentPlatformTarget();
  const supportedNativeTarget = PLATFORM_PACKAGES.some(
    (platform) => platform.target === target,
  );
  const expectedTier = supportedNativeTarget && !forceWasm ? 'native' : 'wasm';
  const expectedPlatformPackage = supportedNativeTarget
    ? platformPackageName(rootPackageName, target)
    : null;
  const expectedFallbackReason = forceWasm
    ? 'forced-wasm'
    : supportedNativeTarget
      ? null
      : 'native-package-missing';
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'ndarx-post-publication-'),
  );
  const consumerDirectory = join(temporaryDirectory, 'consumer');
  const normalizedRegistry = normalizedRegistryUrl(registryUrl).href.replace(/\/$/, '');
  const publicNpmConfig = join(temporaryDirectory, 'public.npmrc');
  const publicGlobalNpmConfig = join(temporaryDirectory, 'public-global.npmrc');
  const publicEnvironment = publicRegistryEnvironment(
    environment,
    publicNpmConfig,
    publicGlobalNpmConfig,
  );

  try {
    await mkdir(consumerDirectory);
    await writeFile(
      publicNpmConfig,
      `registry=${normalizedRegistry}\n`,
      'utf8',
    );
    await writeFile(publicGlobalNpmConfig, '', 'utf8');
    await writeFile(
      join(consumerDirectory, 'package.json'),
      `${JSON.stringify({ private: true }, null, 2)}\n`,
      'utf8',
    );
    if (!existsSync(typescriptCli)) {
      throw new Error(`TypeScript CLI is required for post-publication declarations: ${typescriptCli}`);
    }
    const installArguments = [
      npmCli,
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--save-exact',
      '--prefer-online',
      `--registry=${normalizedRegistry}`,
      ...(forceWasm ? ['--omit=optional'] : []),
      `${rootPackageName}@${npmTag}`,
    ];
    await runProcess(
      nodeExecutable,
      installArguments,
      { cwd: consumerDirectory, env: publicEnvironment },
    );

    const nodeModulesDirectory = join(consumerDirectory, 'node_modules');
    const installedRoot = JSON.parse(
      await readFile(
        join(packagePath(nodeModulesDirectory, rootPackageName), 'package.json'),
        'utf8',
      ),
    );
    if (installedRoot.name !== rootPackageName || installedRoot.version !== version) {
      throw new Error(
        `Root-only ${rootPackageName}@${npmTag} install resolved ${installedRoot.name}@${installedRoot.version}, expected ${rootPackageName}@${version}`,
      );
    }

    if (expectedPlatformPackage && !forceWasm) {
      const installedPlatform = JSON.parse(
        await readFile(
          join(
            packagePath(nodeModulesDirectory, expectedPlatformPackage),
            'package.json',
          ),
          'utf8',
        ),
      );
      if (
        installedPlatform.name !== expectedPlatformPackage ||
        installedPlatform.version !== version
      ) {
        throw new Error(
          `Root-only install selected ${installedPlatform.name}@${installedPlatform.version}, expected ${expectedPlatformPackage}@${version}`,
        );
      }
    }
    const installedPlatformPackages = PLATFORM_PACKAGES
      .map(({ target: packageTarget }) => platformPackageName(rootPackageName, packageTarget))
      .filter((name) => existsSync(packagePath(nodeModulesDirectory, name)));
    const expectedInstalledPlatforms = expectedPlatformPackage && !forceWasm
      ? [expectedPlatformPackage]
      : [];
    if (
      JSON.stringify(installedPlatformPackages)
      !== JSON.stringify(expectedInstalledPlatforms)
    ) {
      throw new Error(
        `Root-only install selected [${installedPlatformPackages.join(', ')}], expected [${expectedInstalledPlatforms.join(', ')}]`,
      );
    }

    await runProcess(
      nodeExecutable,
      [
        npmCli,
        'audit',
        'signatures',
        '--json',
        `--registry=${normalizedRegistry}`,
      ],
      { cwd: consumerDirectory, env: publicEnvironment },
    );

    const smokePath = join(consumerDirectory, 'post-publication-smoke.cjs');
    await writeFile(
      smokePath,
      postPublicationSmokeSource({
        expectedTier,
        expectedVersion: version,
        expectedTarget: target,
        expectedPlatformPackage: expectedTier === 'native' ? expectedPlatformPackage : null,
        expectedFallbackReason,
      }),
      'utf8',
    );
    const smoke = await runProcess(nodeExecutable, [smokePath], {
      cwd: consumerDirectory,
      env: { ...publicEnvironment, NDARX_FORCE_WASM: forceWasm ? '1' : '' },
    });
    const diagnostics = diagnosticsFromOutput(smoke.stdout);

    const esmPath = join(consumerDirectory, 'post-publication-smoke.mjs');
    await writeFile(
      esmPath,
      `import assert from 'node:assert/strict';
import { array, mean, showRuntime, tier, tolist } from 'ndarx';

assert.equal(tier, ${JSON.stringify(expectedTier)});
assert.equal(showRuntime().package.version, ${JSON.stringify(version)});
assert.equal(mean(array([1, 2, 3], 'float64')), 2);
assert.deepEqual(tolist(array([[1, 2]], 'float64')), [[1, 2]]);
console.log('Post-publication ESM smoke passed.');
`,
      'utf8',
    );
    await runProcess(nodeExecutable, [esmPath], {
      cwd: consumerDirectory,
      env: { ...publicEnvironment, NDARX_FORCE_WASM: forceWasm ? '1' : '' },
    });

    const typesPath = join(consumerDirectory, 'post-publication-types.mts');
    await writeFile(
      typesPath,
      `import {
  array,
  mean,
  showRuntime,
  type ScalarReduceOptions,
  type SupportedNdArray,
} from 'ndarx';

const input: SupportedNdArray = array([[1, 2]], 'float64');
const options: ScalarReduceOptions = {};
const scalar: number = mean(input, options);
const version: string = showRuntime().package.version;
void scalar;
void version;
`,
      'utf8',
    );
    await runProcess(
      nodeExecutable,
      [
        typescriptCli,
        '--noEmit',
        '--strict',
        '--target', 'ES2022',
        '--module', 'NodeNext',
        '--moduleResolution', 'NodeNext',
        '--pretty', 'false',
        typesPath,
      ],
      { cwd: consumerDirectory, env: publicEnvironment },
    );
    return {
      installed: `${rootPackageName}@${version}`,
      installedFrom: `${rootPackageName}@${npmTag}`,
      expectedTier,
      expectedPlatformPackage,
      forceWasm,
      esm: 'passed',
      declarations: 'passed',
      diagnostics,
      temporaryDirectory: keepTemporaryDirectory ? temporaryDirectory : null,
    };
  } finally {
    if (!keepTemporaryDirectory) {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  }
};

export const verifyPublishedRelease = async ({
  releaseDirectory,
  root = process.cwd(),
  registryUrl = DEFAULT_REGISTRY_URL,
  provenanceMode,
  registryClient = createRegistryClient({ registryUrl }),
  runProcess = createProcessRunner(),
  keepTemporaryDirectory = false,
  registryAttempts = 12,
  registryDelayMs = 10_000,
  sleepImpl = delay,
  forceWasm = false,
}) => {
  if (!releaseDirectory) {
    throw new Error('A retained --release-directory is required');
  }
  const archives = await loadReleaseArchives(releaseDirectory, { root });
  const version = archives.manifest.packageVersion;
  const npmTag = npmTagForReleaseVersion(version);
  const packages = await verifyRegistryReleaseEventually(
    {
      archives,
      npmTag,
      provenanceMode,
      registryClient,
    },
    {
      attempts: registryAttempts,
      delayMs: registryDelayMs,
      sleepImpl,
      onRetry: ({ attempt, attempts, delayMs, error }) => {
        const message = error instanceof Error ? error.message : String(error);
        console.error(
          `Registry state is not complete yet (attempt ${attempt}/${attempts}): ${message}. Retrying in ${delayMs} ms.`,
        );
      },
    },
  );
  const install = await verifyRootOnlyInstall({
    rootPackageName: archives.manifest.root.name,
    version,
    npmTag,
    registryUrl,
    runProcess,
    keepTemporaryDirectory,
    forceWasm,
    typescriptCli: join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
  });
  return {
    schemaVersion: 1,
    verifiedAt: new Date().toISOString(),
    registry: registryClient.registryUrl ?? registryUrl,
    version,
    npmTag,
    packages,
    install,
  };
};

export const parseVerifierArguments = (
  argv,
  env = process.env,
) => {
  const options = {
    releaseDirectory: null,
    registryUrl: env.npm_config_registry || DEFAULT_REGISTRY_URL,
    provenanceMode: env.NDARX_PROVENANCE_MODE || null,
    keepTemporaryDirectory: false,
    forceWasm: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (argument === '--release-directory') {
      options.releaseDirectory = argv[++index] ?? null;
    } else if (argument === '--registry-url') {
      options.registryUrl = argv[++index] ?? null;
    } else if (argument === '--provenance') {
      options.provenanceMode = argv[++index] ?? null;
    } else if (argument === '--keep-temp') {
      options.keepTemporaryDirectory = true;
    } else if (argument === '--force-wasm') {
      options.forceWasm = true;
    } else if (argument === '--help') {
      return { help: true };
    } else if (!argument.startsWith('-') && options.releaseDirectory === null) {
      options.releaseDirectory = argument;
    } else {
      throw new Error(`Unknown verifier argument ${argument}`);
    }
  }
  if (!options.releaseDirectory) {
    throw new Error('Pass the retained release directory with --release-directory');
  }
  if (!options.registryUrl) throw new Error('--registry-url requires a URL');
  if (options.provenanceMode !== 'public' && options.provenanceMode !== 'private') {
    throw new Error(
      'Set --provenance public|private (or NDARX_PROVENANCE_MODE) truthfully',
    );
  }
  return options;
};

const usage = `Usage: node scripts/verify-published-release.mjs --release-directory <dir> --provenance <public|private> [--registry-url <url>] [--force-wasm] [--keep-temp]`;

const main = async () => {
  const options = parseVerifierArguments(process.argv.slice(2));
  if (options.help) {
    console.log(usage);
    return;
  }
  const report = await verifyPublishedRelease(options);
  console.log(JSON.stringify(report, null, 2));
};

const invokedAsScript =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedAsScript) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
