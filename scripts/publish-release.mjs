#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { PLATFORM_PACKAGES } from './package-contract.mjs';
import { getPhysicalTemporaryDirectory } from './physical-temporary-directory.mjs';
import { assertPublicationArchive, stagePublicationArchives } from './publish-archive-snapshot.mjs';
import { loadReleaseArchives } from './release-archives.mjs';
import { assertUnexpired, verifyPromotion } from './application-promotion.mjs';
import {
  assertBootstrapRegistryState,
  assertDistTagNotDowngraded,
  assertPublishAuthority,
  hasNpmWriteCredential,
  isolatedOidcNpmEnvironment,
  NPM_COMMAND_TIMEOUT_MS,
  npmTagForReleaseVersion,
} from './release-policy.mjs';

const root = process.cwd();
const rootPackage = JSON.parse(
  await readFile(join(root, 'package.json'), 'utf8'),
);
const npmTag = npmTagForReleaseVersion(rootPackage.version);
const expectedTag = `v${rootPackage.version}`;
const releaseTag = process.env.NDARX_RELEASE_TAG;

// A manually dispatched workflow retains its own dispatch ref in GITHUB_REF.
// The promotion workflow therefore passes the tag it checked out explicitly;
// never infer release authority from the workflow's ambient ref variables.
if (releaseTag !== expectedTag) {
  throw new Error(
    `NDARX_RELEASE_TAG must be ${expectedTag}, got ${releaseTag ?? '(unset)'}`,
  );
}

if (process.env.NDARX_RELEASE_CONFIRMED !== '1') {
  throw new Error('Refusing to publish without NDARX_RELEASE_CONFIRMED=1');
}

const authorityMode = process.env.NDARX_PUBLISH_AUTH_MODE;
const bootstrapSession = process.env.NDARX_BOOTSTRAP_SESSION || undefined;
assertPublishAuthority({
  version: rootPackage.version,
  mode: authorityMode,
  hasToken: hasNpmWriteCredential(process.env),
  bootstrapSession,
});

const provenanceMode = process.env.NDARX_PROVENANCE_MODE;
if (provenanceMode !== 'public' && provenanceMode !== 'private') {
  throw new Error('NDARX_PROVENANCE_MODE must be public or private');
}

const releaseDirectory = process.argv[2];
if (!releaseDirectory) {
  throw new Error(
    'Refusing to repack during publication. Pass the retained release archive directory.',
  );
}

// Require both gates even if called directly or resuming an interrupted upload.
const expiresAt = await verifyPromotion(releaseDirectory);

// Re-read the retained manifest and re-hash every archive before registry access.
// Later publication uses private copies, not these mutable retained paths.
const archives = await loadReleaseArchives(releaseDirectory, { root });
const retainedManifestPath = join(archives.stagingDirectory, 'manifest.json');
const retainedManifestSha256 = createHash('sha256')
  .update(await readFile(retainedManifestPath))
  .digest('hex');
const approvedManifestSha256 = process.env.NDARX_APPROVED_MANIFEST_SHA256;
if (!approvedManifestSha256 || approvedManifestSha256 !== retainedManifestSha256
    || archives.manifestSha256 !== approvedManifestSha256) {
  throw new Error(
    `Retained manifest approval mismatch: expected ${approvedManifestSha256 ?? '(unset)'}, `
      + `actual ${retainedManifestSha256}`,
  );
}

const contractCheck = spawnSync(
  process.execPath,
  [join(root, 'scripts', 'check-release-tag.mjs'), releaseTag],
  { cwd: root, env: process.env, stdio: 'inherit' },
);
if (contractCheck.error) throw contractCheck.error;
if (contractCheck.status !== 0) {
  throw new Error('Release version contract failed');
}

const resolveNpmCli = () => {
  const executableDirectory = dirname(process.execPath);
  const candidates = [
    process.env.npm_execpath,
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
  const npmCli = candidates.find(
    (candidate) => candidate && existsSync(candidate),
  );
  if (!npmCli) {
    throw new Error(
      'Could not locate npm-cli.js. Run this command through npm run release:publish.',
    );
  }
  return npmCli;
};

const npmCli = resolveNpmCli();

let npmEnvironment = process.env;
let npmWorkingDirectory = root;
let npmIsolationDirectory;
let publishArchiveDirectory;
if (authorityMode === 'oidc') {
  npmIsolationDirectory = await mkdtemp(join(getPhysicalTemporaryDirectory(), 'ndarx-publish-npm-'));
  const userConfigPath = join(npmIsolationDirectory, 'oidc-user.npmrc');
  const globalConfigPath = join(npmIsolationDirectory, 'oidc-global.npmrc');
  const cacheDirectory = join(npmIsolationDirectory, 'cache');
  await Promise.all([
    writeFile(userConfigPath, 'registry=https://registry.npmjs.org/\n', 'utf8'),
    writeFile(globalConfigPath, '\n', 'utf8'),
  ]);
  npmEnvironment = isolatedOidcNpmEnvironment(process.env, {
    homeDirectory: npmIsolationDirectory,
    userConfigPath,
    globalConfigPath,
    cacheDirectory,
  });
  npmWorkingDirectory = npmIsolationDirectory;
}

// Top-level failures still run this synchronous exit cleanup. The successful
// path also removes the directory asynchronously before reporting completion.
process.once('exit', () => {
  if (publishArchiveDirectory) {
    rmSync(publishArchiveDirectory, { recursive: true, force: true });
  }
  if (npmIsolationDirectory) {
    rmSync(npmIsolationDirectory, { recursive: true, force: true });
  }
});

const spawnNpm = (args, options = {}) => {
  const result = spawnSync(process.execPath, [npmCli, ...args], {
    cwd: npmWorkingDirectory,
    env: npmEnvironment,
    encoding: 'utf8',
    stdio: options.capture ? 'pipe' : 'inherit',
    timeout: NPM_COMMAND_TIMEOUT_MS,
    killSignal: 'SIGTERM',
  });
  if (result.error) {
    if (result.error.code === 'ETIMEDOUT') {
      throw new Error(
        `npm command timed out after ${NPM_COMMAND_TIMEOUT_MS}ms: ${args[0] ?? '(unknown)'}`,
        { cause: result.error },
      );
    }
    throw result.error;
  }
  return result;
};

const npmVersionResult = spawnNpm(['--version'], { capture: true });
if (npmVersionResult.status !== 0) {
  throw new Error('Could not determine the npm CLI version used for publication');
}
const npmVersion = npmVersionResult.stdout.trim();
const npmVersionMatch = /^(\d+)\.(\d+)\.(\d+)/.exec(npmVersion);
if (
  !npmVersionMatch ||
  Number(npmVersionMatch[1]) < 11 ||
  (Number(npmVersionMatch[1]) === 11 && Number(npmVersionMatch[2]) < 15)
) {
  throw new Error(`Publication requires npm 11.15.0 or newer, got ${npmVersion}`);
}
const retainedPackages = [
  ...PLATFORM_PACKAGES.map(({ target }) => {
    const entry = archives.manifest.platforms.find((platform) => platform.target === target);
    return { name: entry.name, tarball: archives.platformTarballs.get(target), sha256: entry.sha256 };
  }),
  { name: rootPackage.name, tarball: archives.rootTarball, sha256: archives.manifest.root.sha256 },
];
publishArchiveDirectory = await mkdtemp(join(getPhysicalTemporaryDirectory(), 'ndarx-publish-archives-'));
const packages = await stagePublicationArchives(
  retainedPackages, archives.stagingDirectory, publishArchiveDirectory,
);

const npmOutput = (result) => `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
const isNpmNotFound = (result) => /E404|404 Not Found/i.test(npmOutput(result));

// Publication jobs are serialized in the workflow, and this second guard
// handles out-of-order or resumed runs. Check every package because a previous
// partial release may have advanced a platform tag without publishing root.
const existingPackageNames = [];
for (const { name } of packages) {
  const result = spawnNpm(['view', name, 'dist-tags', '--json'], {
    capture: true,
  });
  if (result.status !== 0) {
    if (isNpmNotFound(result)) {
      if (authorityMode === 'oidc') {
        throw new Error(
          `OIDC publication requires the trusted publisher to be configured on existing package ${name}`,
        );
      }
      continue;
    }
    process.stderr.write(npmOutput(result));
    throw new Error(`Could not read npm dist-tags for ${name}`);
  }
  let distTags;
  try {
    distTags = JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`Could not parse npm dist-tags for ${name}: ${error.message}`);
  }
  if (distTags === null || typeof distTags !== 'object' || Array.isArray(distTags)) {
    throw new Error(`npm returned invalid dist-tags for ${name}`);
  }
  existingPackageNames.push(name);
  const currentVersion = distTags[npmTag];
  if (currentVersion === undefined) continue;
  if (typeof currentVersion !== 'string') {
    throw new Error(`npm returned a non-string ${npmTag} tag for ${name}`);
  }
  assertDistTagNotDowngraded({
    candidateVersion: rootPackage.version,
    currentVersion,
    packageName: name,
    npmTag,
  });
}

const unpublishedPackages = [];
const reusedPackages = [];
const candidateStates = new Map();
for (const entry of packages) {
  const { name, integrity } = entry;
  const spec = `${name}@${rootPackage.version}`;
  const result = spawnNpm(['view', spec, 'dist.integrity', '--json'], {
    capture: true,
  });
  if (result.status === 0) {
    let publishedIntegrity;
    try {
      publishedIntegrity = JSON.parse(result.stdout);
    } catch (error) {
      throw new Error(`Could not parse npm integrity for ${spec}: ${error.message}`);
    }
    if (publishedIntegrity !== integrity) {
      throw new Error(
        `Refusing to overwrite ${spec}: registry integrity ${publishedIntegrity ?? '(missing)'} does not match the retained archive`,
      );
    }
    console.log(`Registry already contains the exact retained archive for ${spec}; skipping it.`);
    candidateStates.set(name, 'matching');
    reusedPackages.push(entry);
    continue;
  }
  if (!isNpmNotFound(result)) {
    process.stderr.write(npmOutput(result));
    throw new Error(`Could not confirm that ${spec} is unpublished`);
  }
  candidateStates.set(name, 'absent');
  unpublishedPackages.push(entry);
}

if (authorityMode === 'bootstrap') {
  const existingNames = new Set(existingPackageNames);
  assertBootstrapRegistryState({
    session: bootstrapSession,
    packages: packages.map(({ name }) => ({
      name,
      nameExists: existingNames.has(name),
      candidateState: candidateStates.get(name),
    })),
  });
}

for (const entry of unpublishedPackages) {
  await assertPublicationArchive(entry, publishArchiveDirectory);
  const { name, tarball } = entry;
  const publishArguments = [
    'publish',
    tarball,
    '--ignore-scripts',
    '--access',
    'public',
    '--tag',
    npmTag,
  ];
  // Trusted publishing supplies provenance automatically for eligible public
  // repositories. The bootstrap token path must request it explicitly.
  if (authorityMode === 'bootstrap' && provenanceMode === 'public') {
    publishArguments.push('--provenance');
  }
  assertUnexpired(expiresAt);
  const result = spawnNpm(publishArguments);
  if (result.status !== 0) {
    throw new Error(`Publishing retained archive for ${name} failed`);
  }
}

// An exact archive may already exist from a resumed partial release while its
// shared dist-tag still points elsewhere. Publishing is immutable, but tags
// are not, so explicitly restore the intended tag for every reused archive.
for (const { name } of reusedPackages) {
  const spec = `${name}@${rootPackage.version}`;
  assertUnexpired(expiresAt);
  const result = spawnNpm(['dist-tag', 'add', spec, npmTag]);
  if (result.status !== 0) {
    throw new Error(`Restoring npm tag ${npmTag} for reused archive ${spec} failed`);
  }
}

if (npmIsolationDirectory) {
  await rm(npmIsolationDirectory, { recursive: true, force: true });
  npmIsolationDirectory = undefined;
}
await rm(publishArchiveDirectory, { recursive: true, force: true });
publishArchiveDirectory = undefined;

console.log(
  `Release complete for ${PLATFORM_PACKAGES.length} platform archives and ${rootPackage.name}@${rootPackage.version} with npm tag ${npmTag}; published ${unpublishedPackages.length}, reused ${packages.length - unpublishedPackages.length} exact registry archives.`,
);
