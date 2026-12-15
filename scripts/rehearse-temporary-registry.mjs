#!/usr/bin/env node

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { alphaWorkflowSmokeSource } from './alpha-workflow-smoke.mjs';
import {
  currentPlatformTarget,
  PLATFORM_PACKAGES,
  platformPackageName,
  platformOptionalDependencies,
} from './package-contract.mjs';
import { planPublication } from './publication-plan.mjs';
import { createRegistryClient } from './verify-published-release.mjs';
import { loadReleaseArchives } from './release-archives.mjs';

const VERDACCIO_IMAGE =
  'verdaccio/verdaccio:6.8.0@sha256:bcd0dc5f10d0b9cca5a21b1f4fb3b08c6d90978bc87b8b46402abb271e0d573a';
const root = resolve(import.meta.dirname, '..');

export const COMMAND_TIMEOUT_MS = 180_000;
export const CLEANUP_TIMEOUT_MS = 30_000;
export const REGISTRY_READY_TIMEOUT_MS = 30_000;
export const REGISTRY_REQUEST_TIMEOUT_MS = 5_000;
export const FORWARD_FIX_STAGING_TAG = 'rehearsal-forward-fix';

const ANONYMOUS_PROBE_TAG = 'anonymous-mutation-probe';
const COMMAND_MAX_BUFFER = 8 * 1024 * 1024;

const isRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const packageDirectory = (nodeModulesDirectory, packageName) =>
  join(nodeModulesDirectory, ...packageName.split('/'));

const commandDisplay = (command, args) => `${command} ${args.join(' ')}`;

const spawnBounded = (command, args, options = {}) =>
  spawnSync(command, args, {
    cwd: options.cwd ?? root,
    env: options.env ?? process.env,
    encoding: 'utf8',
    stdio: options.capture ? 'pipe' : 'inherit',
    timeout: options.timeoutMs ?? COMMAND_TIMEOUT_MS,
    killSignal: 'SIGTERM',
    maxBuffer: COMMAND_MAX_BUFFER,
    windowsHide: true,
  });

const run = (command, args, options = {}) => {
  const result = spawnBounded(command, args, options);
  if (result.error) {
    throw new Error(
      `${commandDisplay(command, args)} failed: ${result.error.message}`,
      { cause: result.error },
    );
  }
  if (result.status !== 0) {
    if (options.capture) {
      process.stdout.write(result.stdout ?? '');
      process.stderr.write(result.stderr ?? '');
    }
    throw new Error(
      `${commandDisplay(command, args)} exited with ${result.status ?? `signal ${result.signal}`}`,
    );
  }
  return result.stdout?.trim() ?? '';
};

const resolveNpmCli = (environment = process.env) => {
  const executableDirectory = dirname(process.execPath);
  const candidates = [
    environment.npm_execpath,
    join(executableDirectory, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    resolve(executableDirectory, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  const cli = candidates.find((candidate) => candidate && existsSync(candidate));
  if (!cli) {
    throw new Error('Could not locate npm-cli.js; run through npm run registry:rehearse');
  }
  return cli;
};

const fetchWithTimeout = (url, options = {}, timeoutMs = REGISTRY_REQUEST_TIMEOUT_MS) =>
  fetch(url, {
    ...options,
    signal: AbortSignal.timeout(timeoutMs),
  });

const waitForRegistry = async (registry) => {
  const deadline = Date.now() + REGISTRY_READY_TIMEOUT_MS;
  let lastError;
  while (Date.now() < deadline) {
    const remainingMs = Math.max(1, deadline - Date.now());
    try {
      const response = await fetchWithTimeout(
        `${registry}/-/ping`,
        {},
        Math.min(1_000, remainingMs),
      );
      if (response.ok) return;
      lastError = new Error(`registry ping returned ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolveWait) =>
      setTimeout(resolveWait, Math.min(250, Math.max(1, deadline - Date.now()))),
    );
  }
  throw new Error(`temporary registry did not become ready: ${lastError?.message}`);
};

const createRegistryUser = async (registry) => {
  const username = `ndarx-rehearsal-${randomUUID().replaceAll('-', '')}`;
  const response = await fetchWithTimeout(
    `${registry}/-/user/org.couchdb.user:${encodeURIComponent(username)}`,
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        _id: `org.couchdb.user:${username}`,
        name: username,
        password: randomUUID(),
        email: 'release-rehearsal@invalid.example',
        type: 'user',
        roles: [],
        date: new Date().toISOString(),
      }),
    },
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result.token !== 'string' || result.token.length === 0) {
    throw new Error(
      `could not create temporary registry user (${response.status}): ${JSON.stringify(result)}`,
    );
  }
  return result.token;
};

export const assertAnonymousMutationRejected = async ({
  registry, packageName, version, request = fetchWithTimeout,
}) => {
  const url = `${registry}/-/package/${encodeURIComponent(packageName)}/dist-tags/${ANONYMOUS_PROBE_TAG}`;
  const options = {
    method: 'PUT',
    headers: { 'content-type': 'application/json', connection: 'close' },
    body: JSON.stringify(version),
  };
  let response;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await request(url, options);
      break;
    } catch (error) {
      // Node 24 can observe a closed keep-alive socket after npm's preceding
      // local-registry requests. Retry that transport failure once; never
      // interpret a lost response as proof that mutation was rejected.
      if (attempt !== 0 || !['UND_ERR_SOCKET', 'ECONNRESET'].includes(error?.cause?.code)) {
        throw error;
      }
    }
  }
  if (response.status !== 401 && response.status !== 403) {
    const body = (await response.text()).slice(0, 300);
    throw new Error(
      `anonymous dist-tag mutation returned ${response.status}, expected 401/403: ${body}`,
    );
  }
};

export const createIsolatedNpmEnvironment = ({
  environment,
  userConfigPath,
  globalConfigPath,
  cachePath,
}) => {
  const isolated = { ...environment };
  for (const key of Object.keys(isolated)) {
    const normalized = key.toLowerCase();
    if (
      normalized.startsWith('npm_config_') ||
      normalized === 'node_auth_token' ||
      normalized === 'npm_token' ||
      normalized === 'npm_auth_token' ||
      normalized === 'yarn_npm_auth_token'
    ) {
      delete isolated[key];
    }
  }
  isolated.NPM_CONFIG_USERCONFIG = userConfigPath;
  isolated.NPM_CONFIG_GLOBALCONFIG = globalConfigPath;
  isolated.NPM_CONFIG_CACHE = cachePath;
  isolated.NPM_CONFIG_UPDATE_NOTIFIER = 'false';
  return isolated;
};

export const selectorInstallArguments = ({ os, arch, libc }) => {
  if (typeof os !== 'string' || typeof arch !== 'string') {
    throw new Error('selector simulation requires os and arch');
  }
  return [
    `--os=${os}`,
    `--cpu=${arch}`,
    ...(libc ? [`--libc=${libc}`] : []),
  ];
};

export const syntheticRecoveryVersions = (candidateVersion) => {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.exec(
    candidateVersion,
  );
  if (!match) throw new Error(`cannot derive rehearsal versions from ${candidateVersion}`);
  const [, major, minor, patch] = match;
  const forwardPatch = (BigInt(patch) + 1n).toString();
  const baseline = `${major}.${minor}.${patch}-0.rehearsal.baseline`;
  const forwardFix = `${major}.${minor}.${forwardPatch}-0.rehearsal.forward-fix`;
  if (baseline === candidateVersion || forwardFix === candidateVersion) {
    throw new Error(`candidate ${candidateVersion} collides with synthetic recovery versions`);
  }
  return Object.freeze({ baseline, forwardFix });
};

export const assertDistTags = (packageName, tags, { expected = {}, absent = [] }) => {
  if (!isRecord(tags)) throw new Error(`${packageName} returned invalid dist-tags`);
  for (const [tag, version] of Object.entries(expected)) {
    if (tags[tag] !== version) {
      throw new Error(
        `${packageName}'s ${tag} tag is ${tags[tag] ?? '(missing)'}, expected ${version}`,
      );
    }
  }
  for (const tag of absent) {
    if (Object.hasOwn(tags, tag)) {
      throw new Error(`${packageName}'s ${tag} tag unexpectedly points to ${tags[tag]}`);
    }
  }
};

const writeJson = (path, value) =>
  writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');

const writeSyntheticPackage = async (directory, manifest, marker) => {
  await mkdir(directory, { recursive: true });
  await writeJson(join(directory, 'package.json'), manifest);
  await writeFile(join(directory, 'REHEARSAL.txt'), `${marker}\n`, 'utf8');
};

const createSyntheticPackageSet = async ({
  temporaryRoot,
  label,
  rootPackageName,
  version,
}) => {
  const packageRoot = join(temporaryRoot, 'synthetic-recovery', label);
  const platformEntries = [];
  for (const platform of PLATFORM_PACKAGES) {
    const name = platformPackageName(rootPackageName, platform.target);
    const directory = join(packageRoot, platform.target);
    await writeSyntheticPackage(
      directory,
      {
        name,
        version,
        description: `Temporary ${label} package for the ndarx release rehearsal`,
        license: 'MIT',
        files: ['REHEARSAL.txt'],
        os: [platform.os],
        cpu: [platform.arch],
        ...(platform.libc ? { libc: [platform.libc] } : {}),
      },
      `${label}:${platform.target}:${version}`,
    );
    platformEntries.push({ ...platform, name, directory });
  }

  const rootEntry = {
    name: rootPackageName,
    directory: join(packageRoot, 'root'),
  };
  await writeSyntheticPackage(
    rootEntry.directory,
    {
      name: rootPackageName,
      version,
      description: `Temporary ${label} root package for the ndarx release rehearsal`,
      license: 'MIT',
      files: ['REHEARSAL.txt'],
      optionalDependencies: platformOptionalDependencies(rootPackageName, version),
    },
    `${label}:root:${version}`,
  );

  return {
    version,
    root: rootEntry,
    platforms: platformEntries,
    publishOrder: [...platformEntries, rootEntry],
  };
};

const parseJsonOutput = (output, label) => {
  try {
    return JSON.parse(output);
  } catch (error) {
    throw new Error(`${label} returned invalid JSON: ${output}`, { cause: error });
  }
};

const readInstalledManifest = async (nodeModulesDirectory, packageName) => {
  const manifestPath = join(packageDirectory(nodeModulesDirectory, packageName), 'package.json');
  if (!existsSync(manifestPath)) throw new Error(`installed package ${packageName} is missing`);
  return parseJsonOutput(await readFile(manifestPath, 'utf8'), `${packageName} manifest`);
};

const assertInstalledSelection = async ({
  consumerDirectory,
  rootPackageName,
  expectedRootVersion,
  expectedTarget,
  expectedPlatformVersion = expectedRootVersion,
}) => {
  const nodeModulesDirectory = join(consumerDirectory, 'node_modules');
  const rootManifest = await readInstalledManifest(nodeModulesDirectory, rootPackageName);
  if (rootManifest.name !== rootPackageName || rootManifest.version !== expectedRootVersion) {
    throw new Error(
      `root-only install resolved ${rootManifest.name}@${rootManifest.version}, expected ${rootPackageName}@${expectedRootVersion}`,
    );
  }

  const expectedPlatformPackage = platformPackageName(rootPackageName, expectedTarget);
  const installedPlatformPackages = [];
  for (const { target } of PLATFORM_PACKAGES) {
    const name = platformPackageName(rootPackageName, target);
    if (existsSync(packageDirectory(nodeModulesDirectory, name))) installedPlatformPackages.push(name);
  }
  if (
    installedPlatformPackages.length !== 1 ||
    installedPlatformPackages[0] !== expectedPlatformPackage
  ) {
    throw new Error(
      `root-only install selected [${installedPlatformPackages.join(', ')}], expected only ${expectedPlatformPackage}`,
    );
  }
  const platformManifest = await readInstalledManifest(
    nodeModulesDirectory,
    expectedPlatformPackage,
  );
  if (platformManifest.version !== expectedPlatformVersion) {
    throw new Error(
      `${expectedPlatformPackage} resolved ${platformManifest.version}, expected ${expectedPlatformVersion}`,
    );
  }
};

const installRootOnly = async ({
  consumerDirectory,
  rootPackageName,
  npmTag,
  expectedRootVersion,
  expectedTarget,
  expectedPlatformVersion,
  registry,
  runNpm,
  environment,
  selector,
}) => {
  await mkdir(consumerDirectory, { recursive: true });
  await writeJson(join(consumerDirectory, 'package.json'), {
    private: true,
    type: 'commonjs',
  });
  runNpm(
    [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--no-package-lock',
      '--prefer-online',
      `--registry=${registry}`,
      ...(selector ? selectorInstallArguments(selector) : []),
      `${rootPackageName}@${npmTag}`,
    ],
    { cwd: consumerDirectory, env: environment },
  );
  await assertInstalledSelection({
    consumerDirectory,
    rootPackageName,
    expectedRootVersion,
    expectedTarget,
    expectedPlatformVersion,
  });
};

const cleanupContainer = (containerName, environment) => {
  const removal = spawnBounded('docker', ['rm', '--force', containerName], {
    capture: true,
    env: environment,
    timeoutMs: CLEANUP_TIMEOUT_MS,
  });
  const inspection = spawnBounded('docker', ['inspect', containerName], {
    capture: true,
    env: environment,
    timeoutMs: CLEANUP_TIMEOUT_MS,
  });
  const inspectionOutput = `${inspection.stdout ?? ''}\n${inspection.stderr ?? ''}`;
  const confirmedAbsent =
    !inspection.error &&
    inspection.status !== 0 &&
    /no such (?:object|container)/i.test(inspectionOutput);
  if (!confirmedAbsent) {
    const removalOutput = `${removal.stdout ?? ''}\n${removal.stderr ?? ''}`.trim();
    const inspectionFailure = inspection.error?.message ?? inspectionOutput.trim();
    throw new Error(
      `could not verify removal of Docker container ${containerName}; ` +
      `remove=${removal.status ?? removal.error?.message}, inspect=${inspection.status ?? inspectionFailure}: ` +
      removalOutput,
    );
  }
};

const emitContainerLogs = (containerName, environment) => {
  const logs = spawnBounded('docker', ['logs', containerName], {
    capture: true,
    env: environment,
    timeoutMs: CLEANUP_TIMEOUT_MS,
  });
  process.stderr.write(logs.stdout ?? '');
  process.stderr.write(logs.stderr ?? '');
  if (logs.error) process.stderr.write(`Could not read Verdaccio logs: ${logs.error.message}\n`);
};

const releaseDirectoryFromArgs = (argv) => {
  const flag = argv.indexOf('--release-directory');
  if (flag === -1 || !argv[flag + 1]) {
    throw new Error('--release-directory requires the retained release directory');
  }
  return argv[flag + 1];
};

// Exercise first publication separately from the stable-baseline containment
// checks. Only the local registry can serve these synthetic package names.
async function checkBootstrap({ temporaryRoot, client, registry, registryNpm, publish, publisherEnvironment }) {
  const pack = async version => {
    const { publishOrder } = await createSyntheticPackageSet({
      temporaryRoot, label: version, rootPackageName: 'ndarx-bootstrap-probe', version,
    });
    const packed = parseJsonOutput(registryNpm([
      'pack', ...publishOrder.map(p => p.directory), '--ignore-scripts', '--json', '--offline',
    ], { env: publisherEnvironment, capture: true }), 'bootstrap archives');
    return publishOrder.map(({ name }) => {
      const item = packed.find(p => p.name === name);
      assert.ok(item?.integrity && item.filename === `${name}-${version}.tgz`);
      return { name, integrity: item.integrity, tarball: join(temporaryRoot, item.filename) };
    });
  };
  const version = '0.1.0-alpha.1';
  const packages = await pack(version);
  const plan = bootstrapSession => planPublication(packages, {
    registry: client, version, npmTag: 'next', authorityMode: 'bootstrap', bootstrapSession,
  });
  // At each interruption the exact prefix must be reusable, with only the
  // remaining suffix eligible for publication. The root is always last.
  for (let i = 0; i <= packages.length; i++) {
    const steps = await plan(i === 0 ? 'start' : 'resume');
    assert.deepEqual(steps.map(s => s.action), packages.map((_, j) => j < i ? 'skip' : 'publish'));
    if (i < packages.length) publish(steps[i].entry.tarball, 'next');
  }
  // Verdaccio 6 normalizes a missing latest to the highest version. The
  // loopback metadata tests separately cover npm's next-only responses.
  for (const { name } of packages) {
    assertDistTags(name, (await client.getPackageMetadata(name))['dist-tags'], {
      expected: { next: version },
    });
  }
  const first = packages[0].name;
  const tag = (...args) => registryNpm(['dist-tag', ...args, `--registry=${registry}`], { env: publisherEnvironment });
  tag('rm', first, 'next');
  const recovery = await plan('resume');
  assert.deepEqual(recovery.map(s => s.action), packages.map((_, i) => i === 0 ? 'retag' : 'skip'));
  tag('add', `${first}@${version}`, 'next');
  assert.ok((await plan('resume')).every(s => s.action === 'skip'));
  // Plan a later release against existing names. Only exercise the registry
  // state transition here. Trusted publisher identity requires hosted approval.
  const later = '0.1.0-alpha.2';
  const laterPackages = await pack(later);
  const laterPlan = () => planPublication(laterPackages, {
    registry: client, version: later, npmTag: 'next', authorityMode: 'oidc',
  });
  const next = await laterPlan();
  assert.ok(next.every(s => s.action === 'publish'));
  for (const { entry } of next) publish(entry.tarball, 'next');
  assert.ok((await laterPlan()).every(s => s.action === 'skip'));
  await assert.rejects(plan('resume'), /backward/);
  console.log('First publication, every partial bootstrap, tag recovery and later alpha passed.');
}

async function withTemporaryRegistry(environment, exercise) {
  const npmCli = resolveNpmCli(environment);
  const runNpm = (args, options = {}) =>
    run(process.execPath, [npmCli, ...args], options);
  const temporaryRoot = await mkdtemp(join(tmpdir(), 'ndarx-registry-rehearsal-'));
  const containerName = `ndarx-alpha-registry-${randomUUID()}`;
  let containerMayExist = false;
  let failure;

  try {
    const configPath = resolve(root, 'scripts', 'verdaccio-alpha.yaml');
    containerMayExist = true;
    run('docker', [
      'run',
      '--detach',
      '--name', containerName,
      '--publish', '127.0.0.1::4873',
      '--mount', `type=bind,src=${configPath},dst=/verdaccio/conf/config.yaml,readonly`,
      VERDACCIO_IMAGE,
    ], { env: environment });
    const port = run('docker', ['port', containerName, '4873/tcp'], {
      capture: true,
      env: environment,
    });
    const match = port.match(/127\.0\.0\.1:(\d+)$/m);
    if (!match) throw new Error(`could not parse temporary registry port from ${port}`);
    const registry = `http://127.0.0.1:${match[1]}`;
    await waitForRegistry(registry);

    const registryToken = await createRegistryUser(registry);
    const registryHost = registry.replace(/^https?:/, '');
    const publisherConfigPath = join(temporaryRoot, 'publisher.npmrc');
    const anonymousConfigPath = join(temporaryRoot, 'anonymous.npmrc');
    const globalConfigPath = join(temporaryRoot, 'global.npmrc');
    const npmCachePath = join(temporaryRoot, 'npm-cache');
    await writeFile(
      publisherConfigPath,
      `registry=${registry}\n${registryHost}/:_authToken=${registryToken}\n`,
      { encoding: 'utf8', mode: 0o600 },
    );
    await writeFile(anonymousConfigPath, `registry=${registry}\n`, 'utf8');
    await writeFile(globalConfigPath, '', 'utf8');

    const publisherEnvironment = createIsolatedNpmEnvironment({
      environment,
      userConfigPath: publisherConfigPath,
      globalConfigPath,
      cachePath: npmCachePath,
    });
    const anonymousEnvironment = createIsolatedNpmEnvironment({
      environment,
      userConfigPath: anonymousConfigPath,
      globalConfigPath,
      cachePath: npmCachePath,
    });
    const registryNpm = (args, options = {}) => runNpm(args, {
      cwd: options.cwd ?? temporaryRoot,
      env: options.env,
      capture: options.capture,
      timeoutMs: options.timeoutMs,
    });
    const publish = (source, npmTag) => registryNpm(
      [
        'publish',
        source,
        `--registry=${registry}`,
        `--tag=${npmTag}`,
        '--ignore-scripts',
      ],
      { env: publisherEnvironment },
    );
    // Synchronous npm commands can outlast the local server's keep-alive
    // timeout while the event loop is blocked. Never reuse a stale socket.
    const client = createRegistryClient({
      registryUrl: registry,
      fetchImpl: (url, options) => fetch(url, {
        ...options, headers: { ...options.headers, connection: 'close' },
      }),
    });
    const context = { temporaryRoot, client, registry, registryNpm, publish, publisherEnvironment };
    await checkBootstrap(context);
    if (exercise) await exercise({ ...context, anonymousEnvironment, runNpm });
  } catch (error) {
    failure = error;
    if (containerMayExist) emitContainerLogs(containerName, environment);
  }

  const cleanupFailures = [];
  if (containerMayExist) {
    try {
      cleanupContainer(containerName, environment);
    } catch (error) {
      cleanupFailures.push(error);
    }
  }
  try {
    await rm(temporaryRoot, { recursive: true, force: true });
  } catch (error) {
    cleanupFailures.push(error);
  }
  if (cleanupFailures.length > 0) {
    failure = failure
      ? new AggregateError(
          [failure, ...cleanupFailures],
          'temporary registry rehearsal and cleanup both failed',
        )
      : new AggregateError(cleanupFailures, 'temporary registry cleanup failed');
  }
  if (failure) throw failure;
}

// A focused local check never substitutes for the full retained-archive job.
export const rehearseBootstrap = () => withTemporaryRegistry(process.env);

export const main = async ({ argv = process.argv, environment = process.env } = {}) => {
  const releaseDirectory = releaseDirectoryFromArgs(argv);
  const archives = await loadReleaseArchives(releaseDirectory, { root });
  const currentTarget = currentPlatformTarget();
  if (!archives.platformTarballs.has(currentTarget)) {
    throw new Error(`retained archives do not include current target ${currentTarget}`);
  }

  const rootPackageName = archives.rootPackage.name;
  const candidateVersion = archives.rootPackage.version;
  const { baseline: baselineVersion, forwardFix: forwardFixVersion } =
    syntheticRecoveryVersions(candidateVersion);
  const platformNames = PLATFORM_PACKAGES.map(({ target }) =>
    platformPackageName(rootPackageName, target));
  const allPackageNames = [rootPackageName, ...platformNames];
  const containmentOrder = [rootPackageName, ...platformNames];
  const activationOrder = [...platformNames, rootPackageName];
  await withTemporaryRegistry(environment, async ({
    temporaryRoot, client, registry, registryNpm, publish, publisherEnvironment, anonymousEnvironment, runNpm,
  }) => {
    const currentConsumerDirectory = join(temporaryRoot, 'consumer-current');
    const readDistTags = async name => (await client.getPackageMetadata(name))['dist-tags'];
    const assertAllTags = async (expected, absent) => {
      for (const name of allPackageNames) {
        assertDistTags(name, await readDistTags(name), { expected, absent });
      }
    };

    const baselinePackages = await createSyntheticPackageSet({
      temporaryRoot,
      label: 'baseline',
      rootPackageName,
      version: baselineVersion,
    });
    for (const entry of baselinePackages.publishOrder) publish(entry.directory, 'latest');
    await assertAllTags(
      { latest: baselineVersion },
      ['next', FORWARD_FIX_STAGING_TAG, ANONYMOUS_PROBE_TAG],
    );
    await assertAnonymousMutationRejected({
      registry,
      packageName: rootPackageName,
      version: baselineVersion,
    });
    assertDistTags(rootPackageName, await readDistTags(rootPackageName), {
      expected: { latest: baselineVersion },
      absent: [ANONYMOUS_PROBE_TAG],
    });
    console.log('Authenticated mutation and anonymous read boundaries passed.');

    for (const { target } of PLATFORM_PACKAGES) {
      publish(archives.platformTarballs.get(target), 'next');
    }
    publish(archives.rootTarball, 'next');
    await assertAllTags(
      { latest: baselineVersion, next: candidateVersion },
      [FORWARD_FIX_STAGING_TAG, ANONYMOUS_PROBE_TAG],
    );

    await installRootOnly({
      consumerDirectory: currentConsumerDirectory,
      rootPackageName,
      npmTag: 'next',
      expectedRootVersion: candidateVersion,
      expectedTarget: currentTarget,
      registry,
      runNpm,
      environment: anonymousEnvironment,
    });

    for (const platform of PLATFORM_PACKAGES) {
      await installRootOnly({
        consumerDirectory: join(temporaryRoot, 'selector-consumers', platform.target),
        rootPackageName,
        npmTag: 'next',
        expectedRootVersion: candidateVersion,
        expectedTarget: platform.target,
        registry,
        runNpm,
        environment: anonymousEnvironment,
        selector: platform,
      });
    }
    console.log(`All ${PLATFORM_PACKAGES.length} npm os/cpu/libc selector simulations passed.`);

    const smokePath = join(currentConsumerDirectory, 'registry-smoke.cjs');
    await writeFile(
      smokePath,
      `${alphaWorkflowSmokeSource({ expectedTier: 'native' })}
const runtime = np.showRuntime();
assert.equal(runtime.backend.tier, 'native');
assert.equal(runtime.platform.target, ${JSON.stringify(currentTarget)});
assert.equal(runtime.package.version, ${JSON.stringify(candidateVersion)});
console.log(JSON.stringify(runtime));
console.log('Temporary-registry anonymous root-only install passed.');
`,
      'utf8',
    );
    run(process.execPath, [smokePath], {
      cwd: currentConsumerDirectory,
      env: { ...anonymousEnvironment, NDARX_FORCE_WASM: '' },
      timeoutMs: 60_000,
    });

    const metadata = parseJsonOutput(
      registryNpm(
        ['view', `${rootPackageName}@${candidateVersion}`, `--registry=${registry}`, '--json'],
        { capture: true, env: anonymousEnvironment },
      ),
      `${rootPackageName}@${candidateVersion} metadata`,
    );
    if (metadata.version !== candidateVersion) {
      throw new Error(`temporary registry returned unexpected root version ${metadata.version}`);
    }

    const deprecation = '[release rehearsal] withdrawn; install the forward-fix prerelease';
    for (const name of containmentOrder) {
      const spec = `${name}@${candidateVersion}`;
      registryNpm(
        ['dist-tag', 'rm', name, 'next', `--registry=${registry}`],
        { env: publisherEnvironment },
      );
      registryNpm(
        ['deprecate', spec, deprecation, `--registry=${registry}`],
        { env: publisherEnvironment },
      );
      assertDistTags(name, await readDistTags(name), {
        expected: { latest: baselineVersion },
        absent: ['next', FORWARD_FIX_STAGING_TAG],
      });
      const observedDeprecation = parseJsonOutput(
        registryNpm(
          ['view', spec, 'deprecated', `--registry=${registry}`, '--json'],
          { capture: true, env: anonymousEnvironment },
        ),
        `${spec} deprecation`,
      );
      if (observedDeprecation !== deprecation) {
        throw new Error(`temporary containment did not deprecate ${spec}`);
      }
    }
    console.log('Root-first withdrawal and exact-version deprecation passed.');

    const forwardFixPackages = await createSyntheticPackageSet({
      temporaryRoot,
      label: 'forward-fix',
      rootPackageName,
      version: forwardFixVersion,
    });
    for (const entry of forwardFixPackages.publishOrder) {
      publish(entry.directory, FORWARD_FIX_STAGING_TAG);
    }
    await assertAllTags(
      { latest: baselineVersion, [FORWARD_FIX_STAGING_TAG]: forwardFixVersion },
      ['next'],
    );

    for (const name of activationOrder) {
      registryNpm(
        ['dist-tag', 'add', `${name}@${forwardFixVersion}`, 'next', `--registry=${registry}`],
        { env: publisherEnvironment },
      );
      registryNpm(
        ['dist-tag', 'rm', name, FORWARD_FIX_STAGING_TAG, `--registry=${registry}`],
        { env: publisherEnvironment },
      );
      assertDistTags(name, await readDistTags(name), {
        expected: { latest: baselineVersion, next: forwardFixVersion },
        absent: [FORWARD_FIX_STAGING_TAG],
      });
    }
    await assertAllTags(
      { latest: baselineVersion, next: forwardFixVersion },
      [FORWARD_FIX_STAGING_TAG, ANONYMOUS_PROBE_TAG],
    );

    await installRootOnly({
      consumerDirectory: join(temporaryRoot, 'consumer-forward-fix'),
      rootPackageName,
      npmTag: 'next',
      expectedRootVersion: forwardFixVersion,
      expectedTarget: currentTarget,
      registry,
      runNpm,
      environment: anonymousEnvironment,
    });
    console.log('Synthetic forward-fix publication and next retarget passed without moving latest.');
  });

  console.log(
    `Temporary registry rehearsal passed for ${currentTarget} via ${VERDACCIO_IMAGE}.`,
  );
};

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : null;
if (invokedPath === fileURLToPath(import.meta.url)) await main();
