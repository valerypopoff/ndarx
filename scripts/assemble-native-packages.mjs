#!/usr/bin/env node

import {
  copyFile,
  mkdir,
  readdir,
  rm,
  stat,
} from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import process from 'node:process';
import {
  PLATFORM_LEGAL_FILES,
  PLATFORM_PACKAGES,
  nativeBinaryName,
} from './package-contract.mjs';
import { generateSupplyChainArtifacts } from './generate-supply-chain.mjs';

const root = process.cwd();
const sourceRoot = resolve(root, process.argv[2] ?? 'artifacts');

const walk = async (directory) => {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    else files.push(path);
  }
  return files;
};

const sourceStats = await stat(sourceRoot).catch(() => null);
if (!sourceStats?.isDirectory()) {
  throw new Error(`Native artifact directory does not exist: ${sourceRoot}`);
}

const expected = new Map(
  PLATFORM_PACKAGES.map(({ target }) => [nativeBinaryName(target), target]),
);
const found = new Map();

for (const path of await walk(sourceRoot)) {
  if (!path.endsWith('.node')) continue;
  const file = basename(path);
  if (!expected.has(file)) {
    throw new Error(`Unexpected native artifact: ${path}`);
  }
  if (found.has(file)) {
    throw new Error(`Duplicate native artifact ${file}: ${found.get(file)} and ${path}`);
  }
  if ((await stat(path)).size === 0) {
    throw new Error(`Native artifact is empty: ${path}`);
  }
  found.set(file, path);
}

const missing = [...expected.keys()].filter((file) => !found.has(file));
if (missing.length > 0) {
  throw new Error(`Missing native artifacts:\n  - ${missing.join('\n  - ')}`);
}

const supplyChain = await generateSupplyChainArtifacts({ root });

for (const { target } of PLATFORM_PACKAGES) {
  const packageDirectory = join(root, 'npm', target);
  await mkdir(packageDirectory, { recursive: true });
  for (const entry of await readdir(packageDirectory, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.node')) {
      await rm(join(packageDirectory, entry.name));
    }
  }
  const binary = nativeBinaryName(target);
  await copyFile(found.get(binary), join(packageDirectory, binary));
  await copyFile(join(root, 'LICENSE'), join(packageDirectory, 'LICENSE'));
  for (const file of PLATFORM_LEGAL_FILES) {
    await copyFile(
      join(supplyChain.outputDirectory, file),
      join(packageDirectory, file),
    );
  }
}

console.log(`Assembled ${PLATFORM_PACKAGES.length} native platform packages.`);
