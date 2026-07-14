#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { PLATFORM_PACKAGES } from './package-contract.mjs';
import { loadReleaseArchives } from './release-archives.mjs';
import {
  assertDistTagNotDowngraded,
  npmTagForReleaseVersion,
} from './release-policy.mjs';

const root = process.cwd();
const rootPackage = JSON.parse(
  await readFile(join(root, 'package.json'), 'utf8'),
);
const npmTag = npmTagForReleaseVersion(rootPackage.version);

if (process.env.NDARX_RELEASE_CONFIRMED !== '1') {
  throw new Error('Refusing to publish without NDARX_RELEASE_CONFIRMED=1');
}
if (!process.env.NODE_AUTH_TOKEN) {
  throw new Error('Refusing to publish without NODE_AUTH_TOKEN');
}

const releaseDirectory = process.argv[2];
if (!releaseDirectory) {
  throw new Error(
    'Refusing to repack during publication. Pass the retained release archive directory.',
  );
}

// This re-reads the retained manifest and re-hashes every archive before any
// registry request. Publication below receives only these validated paths.
const archives = await loadReleaseArchives(releaseDirectory, { root });

const expectedTag = `v${rootPackage.version}`;
if (process.env.GITHUB_REF_NAME !== expectedTag) {
  throw new Error(
    `GITHUB_REF_NAME must be ${expectedTag}, got ${process.env.GITHUB_REF_NAME ?? '(unset)'}`,
  );
}

const contractCheck = spawnSync(
  process.execPath,
  [join(root, 'scripts', 'check-release-tag.mjs'), process.env.GITHUB_REF_NAME],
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
const packages = [
  ...PLATFORM_PACKAGES.map(({ target }) => ({
    name: archives.manifest.platforms.find((entry) => entry.target === target)
      .name,
    tarball: archives.platformTarballs.get(target),
  })),
  { name: rootPackage.name, tarball: archives.rootTarball },
];

for (const entry of packages) {
  entry.integrity = `sha512-${createHash('sha512')
    .update(await readFile(entry.tarball))
    .digest('base64')}`;
}

const spawnNpm = (args, options = {}) => {
  const result = spawnSync(process.execPath, [npmCli, ...args], {
    cwd: root,
    env: process.env,
    encoding: 'utf8',
    stdio: options.capture ? 'pipe' : 'inherit',
  });
  if (result.error) throw result.error;
  return result;
};

const npmOutput = (result) => `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
const isNpmNotFound = (result) => /E404|404 Not Found/i.test(npmOutput(result));

// Publication jobs are serialized in the workflow, and this second guard
// handles out-of-order or resumed runs. Check every package because a previous
// partial release may have advanced a platform tag without publishing root.
for (const { name } of packages) {
  const result = spawnNpm(['view', name, 'dist-tags', '--json'], {
    capture: true,
  });
  if (result.status !== 0) {
    if (isNpmNotFound(result)) continue;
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
    reusedPackages.push(entry);
    continue;
  }
  if (!isNpmNotFound(result)) {
    process.stderr.write(npmOutput(result));
    throw new Error(`Could not confirm that ${spec} is unpublished`);
  }
  unpublishedPackages.push(entry);
}

for (const { name, tarball } of unpublishedPackages) {
  const result = spawnNpm([
    'publish',
    tarball,
    '--ignore-scripts',
    '--provenance',
    '--access',
    'public',
    '--tag',
    npmTag,
  ]);
  if (result.status !== 0) {
    throw new Error(`Publishing retained archive for ${name} failed`);
  }
}

// An exact archive may already exist from a resumed partial release while its
// shared dist-tag still points elsewhere. Publishing is immutable, but tags
// are not, so explicitly restore the intended tag for every reused archive.
for (const { name } of reusedPackages) {
  const spec = `${name}@${rootPackage.version}`;
  const result = spawnNpm(['dist-tag', 'add', spec, npmTag]);
  if (result.status !== 0) {
    throw new Error(`Restoring npm tag ${npmTag} for reused archive ${spec} failed`);
  }
}

console.log(
  `Release complete for ${PLATFORM_PACKAGES.length} platform archives and ${rootPackage.name}@${rootPackage.version} with npm tag ${npmTag}; published ${unpublishedPackages.length}, reused ${packages.length - unpublishedPackages.length} exact registry archives.`,
);
