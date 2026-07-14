#!/usr/bin/env node

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { npmTagForReleaseVersion } from './release-policy.mjs';

const rootPackage = JSON.parse(
  await readFile(join(process.cwd(), 'package.json'), 'utf8'),
);
const npmTag = npmTagForReleaseVersion(rootPackage.version);
console.log(
  `Release channel verified: ${rootPackage.version} will use npm tag ${npmTag}.`,
);
