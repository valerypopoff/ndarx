#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { assertReleaseDocumentation } from './release-policy.mjs';

const rootPackage = JSON.parse(
  await readFile(join(process.cwd(), 'package.json'), 'utf8'),
);
const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME;

if (!tag) {
  throw new Error(
    'Release tag is required: node scripts/check-release-tag.mjs v<version>',
  );
}

const expected = `v${rootPackage.version}`;
if (tag !== expected) {
  throw new Error(
    `Release tag ${JSON.stringify(tag)} does not match package version ${JSON.stringify(expected)}`,
  );
}

const contractCheck = spawnSync(
  process.execPath,
  [join(process.cwd(), 'scripts', 'sync-platform-packages.mjs'), '--check'],
  { stdio: 'inherit' },
);
if (contractCheck.error) throw contractCheck.error;
if (contractCheck.status !== 0) {
  throw new Error('npm, Cargo, and platform package versions are not synchronized');
}

assertReleaseDocumentation({
  version: rootPackage.version,
  changelog: await readFile(join(process.cwd(), 'CHANGELOG.md'), 'utf8'),
  limitations: await readFile(join(process.cwd(), 'docs', rootPackage.version === '0.1.0-beta.1' ? 'beta.md' : 'alpha-limitations.md'), 'utf8'),
});

console.log(`Release tag ${tag} matches npm and Cargo version ${rootPackage.version}.`);
