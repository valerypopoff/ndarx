#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { checkoutGitEnvironment, readCheckoutGitState } from './artifact-provenance.mjs';
import { assertLockfileRootPlatformOptionals, platformOptionalDependencies } from './package-contract.mjs';

const ALLOWED_LICENSE_EXPRESSIONS = new Set([
  '(MIT OR Apache-2.0) AND Unicode-3.0',
  'Apache-2.0',
  'Apache-2.0 / MIT',
  'Apache-2.0 OR MIT',
  'Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT',
  'BSD-2-Clause OR Apache-2.0 OR MIT',
  'ISC',
  'MIT',
  'MIT OR Apache-2.0',
  'MIT OR Apache-2.0 OR LGPL-2.1-or-later',
  'MIT/Apache-2.0',
  'Unlicense OR MIT',
  'Unlicense/MIT',
  'Zlib',
  'Zlib OR Apache-2.0 OR MIT',
]);

const SELECTED_LICENSES = new Map([
  ['(MIT OR Apache-2.0) AND Unicode-3.0', ['MIT', 'Unicode-3.0']],
  ['Apache-2.0', ['Apache-2.0']],
  ['Apache-2.0 / MIT', ['MIT']],
  ['Apache-2.0 OR MIT', ['MIT']],
  ['Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT', ['MIT']],
  ['BSD-2-Clause OR Apache-2.0 OR MIT', ['MIT']],
  ['ISC', ['ISC']],
  ['MIT', ['MIT']],
  ['MIT OR Apache-2.0', ['MIT']],
  ['MIT OR Apache-2.0 OR LGPL-2.1-or-later', ['MIT']],
  ['MIT/Apache-2.0', ['MIT']],
  ['Unlicense OR MIT', ['MIT']],
  ['Unlicense/MIT', ['MIT']],
  ['Zlib', ['Zlib']],
  ['Zlib OR Apache-2.0 OR MIT', ['MIT']],
]);

// Some packages with the same declared expression bundle different license
// choices. Keep package-specific decisions explicit instead of weakening the
// reviewed-expression allowlist.
const COMPONENT_SELECTED_LICENSES = new Map([
  ['cargo:wide', ['Zlib']],
]);

const LICENSE_FILE = /^(?:license|copying|notice|copyright|unlicense)(?:[._-].*)?$/i;

const markdownCell = (value) => String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

const selectedLicenses = (licenseExpression, component) => {
  const componentSelection = component
    ? COMPONENT_SELECTED_LICENSES.get(`${component.ecosystem}:${component.name}`)
    : undefined;
  const selected = componentSelection ?? SELECTED_LICENSES.get(licenseExpression);
  if (!selected) throw new Error(`No reviewed license choice for ${licenseExpression}`);
  return selected;
};

const mitLicenseText = (component) => {
  const holders = component.authors?.length > 0
    ? component.authors.join(', ')
    : `${component.name} contributors`;
  return `MIT License

Copyright (c) ${holders}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;
};

const readPackageAuthors = async (directory) => {
  try {
    const manifest = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
    const authors = [];
    if (typeof manifest.author === 'string') authors.push(manifest.author);
    else if (manifest.author && typeof manifest.author.name === 'string') {
      authors.push(manifest.author.name);
    }
    if (Array.isArray(manifest.contributors)) {
      for (const contributor of manifest.contributors) {
        if (typeof contributor === 'string') authors.push(contributor);
        else if (contributor && typeof contributor.name === 'string') authors.push(contributor.name);
      }
    }
    return authors;
  } catch {
    return [];
  }
};

const discoverLicenseArtifacts = async (component) => {
  const entries = await readdir(component.directory, { withFileTypes: true });
  const paths = entries
    .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name))
    .map((entry) => join(component.directory, entry.name));
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^licenses?$/i.test(entry.name)) continue;
    const nestedDirectory = join(component.directory, entry.name);
    const nested = await readdir(nestedDirectory, { withFileTypes: true });
    paths.push(...nested
      .filter((candidate) => candidate.isFile())
      .map((candidate) => join(nestedDirectory, candidate.name)));
  }
  paths.sort((left, right) => left.localeCompare(right));
  const artifacts = [];
  for (const path of paths) {
    const text = (await readFile(path, 'utf8')).trim();
    if (text.length > 0) {
      artifacts.push({
        name: relative(component.directory, path).replaceAll('\\', '/'),
        text,
      });
    }
  }
  if (
    artifacts.length === 0
    && selectedLicenses(component.license, component).includes('MIT')
  ) {
    const authors = component.authors?.length > 0
      ? component.authors
      : await readPackageAuthors(component.directory);
    artifacts.push({
      name: 'GENERATED-MIT-NOTICE',
      text: mitLicenseText({ ...component, authors }),
    });
  }
  if (artifacts.length === 0) {
    throw new Error(
      `${component.ecosystem} dependency ${component.name}@${component.version} has no bundled license or notice text`,
    );
  }
  return artifacts;
};

export const npmPurl = (name, version) => {
  if (name.startsWith('@')) {
    const separator = name.indexOf('/');
    if (separator <= 1 || separator === name.length - 1) {
      throw new Error(`Invalid scoped npm package name ${name}`);
    }
    return `pkg:npm/${encodeURIComponent(name.slice(0, separator))}/${encodeURIComponent(name.slice(separator + 1))}@${version}`;
  }
  return `pkg:npm/${encodeURIComponent(name)}@${version}`;
};

const runJson = (command, args, label, cwd) => {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.stdout.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    throw new Error(`${label} exited with ${result.status}`);
  }
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`${label} did not return JSON: ${error.message}`, { cause: error });
  }
};

export const assertReviewedLicense = (component) => {
  if (!component.license || !ALLOWED_LICENSE_EXPRESSIONS.has(component.license)) {
    throw new Error(
      `${component.ecosystem} dependency ${component.name}@${component.version} has `
        + `unreviewed license ${JSON.stringify(component.license ?? null)}`,
    );
  }
};

/**
 * Return the package IDs reachable from workspace packages without traversing
 * dev-only Cargo edges. `cargo metadata` includes dev dependencies in its
 * resolved graph, so filtering `packages` alone overstates shipped code.
 */
export const nonDevCargoDependencyIds = (cargoMetadata) => {
  const nodes = cargoMetadata?.resolve?.nodes;
  const workspaceMembers = cargoMetadata?.workspace_members;
  if (!Array.isArray(nodes) || !Array.isArray(workspaceMembers)) {
    throw new Error('cargo metadata is missing its resolved dependency graph');
  }

  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const visited = new Set(workspaceMembers);
  const pending = [...workspaceMembers];
  while (pending.length > 0) {
    const packageId = pending.pop();
    const node = nodesById.get(packageId);
    if (!node || !Array.isArray(node.deps)) {
      throw new Error(`cargo metadata is missing dependency details for ${packageId}`);
    }
    for (const dependency of node.deps) {
      const isNonDev = Array.isArray(dependency.dep_kinds)
        && dependency.dep_kinds.some((kind) => kind?.kind !== 'dev');
      if (!isNonDev || visited.has(dependency.pkg)) continue;
      visited.add(dependency.pkg);
      pending.push(dependency.pkg);
    }
  }

  for (const packageId of workspaceMembers) visited.delete(packageId);
  return visited;
};

const componentId = (component) => {
  const digest = createHash('sha256')
    .update(`${component.ecosystem}:${component.name}:${component.version}`)
    .digest('hex')
    .slice(0, 16);
  return `SPDXRef-Package-${digest}`;
};

const spdxLicenseExpression = (license) => {
  if (license === 'Apache-2.0 / MIT') return 'Apache-2.0 OR MIT';
  if (license === 'MIT/Apache-2.0') return 'MIT OR Apache-2.0';
  if (license === 'Unlicense/MIT') return 'Unlicense OR MIT';
  return license;
};

const concludedLicenseExpression = (component) =>
  selectedLicenses(component.license, component).join(' AND ');

export const checkoutCommitTimestamp = (root) => {
  const revision = readCheckoutGitState(root).gitRevision;
  if (!revision) throw new Error('Could not identify the supply-chain checkout');
  const result = spawnSync('git', ['show', '-s', '--format=%cI', revision], {
    cwd: root,
    env: checkoutGitEnvironment(),
    encoding: 'utf8',
    stdio: 'pipe',
    windowsHide: true,
    timeout: 30_000,
  });
  if (result.error || result.status !== 0 || !result.stdout?.trim()) {
    throw new Error('Could not derive deterministic SBOM creation time from HEAD');
  }
  return new Date(result.stdout.trim()).toISOString();
};

export const generateSupplyChainArtifacts = async ({
  root = process.cwd(),
  outputDirectory = join(root, 'dist', 'release-metadata'),
} = {}) => {
  const packageManifest = JSON.parse(
    await readFile(join(root, 'package.json'), 'utf8'),
  );
  const packageLockText = await readFile(join(root, 'package-lock.json'), 'utf8');
  const packageLock = JSON.parse(packageLockText);
  const platformOptionals = platformOptionalDependencies(packageManifest.name, packageManifest.version);
  assertLockfileRootPlatformOptionals(packageLock, platformOptionals);
  const platformLockPaths = new Set(Object.keys(platformOptionals)
    .map((name) => `node_modules/${name}`));
  const cargoMetadata = runJson(
    'cargo',
    ['metadata', '--locked', '--format-version', '1'],
    'cargo metadata',
    root,
  );

  const npmComponents = Object.entries(packageLock.packages)
    // Platform placeholders make npm 11's checkout install reproducible, but
    // the packaged optionals are represented once from the root manifest below.
    .filter(([path, entry]) => path && !entry.dev && !platformLockPaths.has(path))
    .map(([path, entry]) => ({
      ecosystem: 'npm',
      name: path.split('node_modules/').at(-1),
      version: entry.version,
      license: entry.license,
      source: entry.resolved ?? 'NOASSERTION',
      directory: join(root, ...path.split('/')),
    }));

  const cargoDependencyIds = nonDevCargoDependencyIds(cargoMetadata);
  const cargoComponents = cargoMetadata.packages
    .filter((entry) => cargoDependencyIds.has(entry.id))
    .map((entry) => ({
      ecosystem: 'cargo',
      name: entry.name,
      version: entry.version,
      license: entry.license,
      source: entry.repository ?? entry.source ?? 'NOASSERTION',
      directory: dirname(entry.manifest_path),
      authors: entry.authors,
    }));

  const optionalPlatformComponents = Object.entries(
    packageManifest.optionalDependencies ?? {},
  ).map(([name, version]) => ({
    ecosystem: 'npm-optional',
    name,
    version,
    license: packageManifest.license,
    source: packageManifest.repository?.url ?? 'NOASSERTION',
    directory: root,
    authors: typeof packageManifest.author === 'string' ? [packageManifest.author] : [],
  }));

  const components = [
    ...npmComponents,
    ...optionalPlatformComponents,
    ...cargoComponents,
  ].sort((left, right) =>
    `${left.ecosystem}:${left.name}:${left.version}`.localeCompare(
      `${right.ecosystem}:${right.name}:${right.version}`,
    ));
  for (const component of components) assertReviewedLicense(component);

  const rootComponent = {
    ecosystem: 'npm',
    name: packageManifest.name,
    version: packageManifest.version,
    license: packageManifest.license,
    source: packageManifest.repository?.url ?? 'NOASSERTION',
  };
  assertReviewedLicense(rootComponent);
  const rootId = componentId(rootComponent);
  const componentInventory = components.map(({
    ecosystem,
    name,
    version,
    license,
    source,
  }) => ({ ecosystem, name, version, license, source }));
  const namespaceDigest = createHash('sha256')
    .update(packageLockText)
    // Never include checkout-local Cargo/npm source paths in a release ID.
    .update(JSON.stringify(componentInventory))
    .digest('hex');

  const packages = [rootComponent, ...components].map((component) => ({
    name: component.name,
    SPDXID: componentId(component),
    versionInfo: component.version,
    downloadLocation: component.source,
    filesAnalyzed: false,
    licenseConcluded: concludedLicenseExpression(component),
    licenseDeclared: spdxLicenseExpression(component.license),
    supplier: 'NOASSERTION',
    externalRefs: [{
      referenceCategory: 'PACKAGE-MANAGER',
      referenceType: 'purl',
      referenceLocator:
        component.ecosystem === 'cargo'
          ? `pkg:cargo/${encodeURIComponent(component.name)}@${component.version}`
          : npmPurl(component.name, component.version),
    }],
  }));
  const sbom = {
    spdxVersion: 'SPDX-2.3',
    dataLicense: 'CC0-1.0',
    SPDXID: 'SPDXRef-DOCUMENT',
    name: `${packageManifest.name}-${packageManifest.version}`,
    documentNamespace:
      `https://github.com/valerypopoff/ndarx/sbom/${packageManifest.version}/${namespaceDigest}`,
    creationInfo: {
      created: checkoutCommitTimestamp(root),
      creators: ['Tool: ndarx/scripts/generate-supply-chain.mjs'],
    },
    packages,
    relationships: [
      {
        spdxElementId: 'SPDXRef-DOCUMENT',
        relationshipType: 'DESCRIBES',
        relatedSpdxElement: rootId,
      },
      ...components.map((component) => ({
        spdxElementId: rootId,
        relationshipType: 'DEPENDS_ON',
        relatedSpdxElement: componentId(component),
      })),
    ],
  };

  const componentArtifacts = await Promise.all(components.map(async (component) => ({
    component,
    artifacts: await discoverLicenseArtifacts(component),
  })));
  const bundlesByDigest = new Map();
  for (const { component, artifacts } of componentArtifacts) {
    for (const artifact of artifacts) {
      const digest = createHash('sha256').update(artifact.text).digest('hex');
      const existing = bundlesByDigest.get(digest) ?? {
        digest,
        text: artifact.text,
        sources: [],
      };
      existing.sources.push(`${component.ecosystem}:${component.name}@${component.version}:${artifact.name}`);
      bundlesByDigest.set(digest, existing);
    }
  }
  const bundles = [...bundlesByDigest.values()].sort((left, right) =>
    left.digest.localeCompare(right.digest));

  const notices = [
    '# Third-party notices',
    '',
    `Generated for ${packageManifest.name} ${packageManifest.version}.`,
    '',
    'The following runtime, optional-platform, Rust, and build-linked dependencies are included in the release SBOM. Declared expressions come from locked package metadata. The selected column records the license path ndarx relies on when an expression offers a choice; conjunctive obligations remain conjunctive.',
    '',
    '| Ecosystem | Package | Version | Declared | Selected | Source |',
    '|---|---|---:|---|---|---|',
    ...components.map((component) =>
      `| ${markdownCell(component.ecosystem)} | ${markdownCell(component.name)} | ${markdownCell(component.version)} | ${markdownCell(component.license)} | ${selectedLicenses(component.license, component).join(' AND ')} | ${markdownCell(component.source)} |`,
    ),
    '',
    '## Bundled license and notice texts',
    '',
    'Identical texts are deduplicated by SHA-256. A `GENERATED-MIT-NOTICE` entry is used only when an upstream package declares MIT but omits a license file; it preserves the standard MIT terms and attributes package metadata authors/contributors.',
    '',
    ...bundles.flatMap((bundle) => [
      `### SHA-256 ${bundle.digest}`,
      '',
      ...bundle.sources.sort().map((source) => `- ${source}`),
      '',
      '```text',
      bundle.text.replace(/```/g, '``` '),
      '```',
      '',
    ]),
  ].join('\n');

  const resolvedOutput = resolve(outputDirectory);
  await mkdir(resolvedOutput, { recursive: true });
  await writeFile(
    join(resolvedOutput, 'sbom.spdx.json'),
    `${JSON.stringify(sbom, null, 2)}\n`,
    'utf8',
  );
  await writeFile(
    join(resolvedOutput, 'THIRD_PARTY_NOTICES.md'),
    notices,
    'utf8',
  );

  return {
    componentCount: components.length,
    outputDirectory: resolvedOutput,
  };
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await generateSupplyChainArtifacts();
  console.log(
    `Generated reviewed supply-chain metadata for ${result.componentCount} dependencies in ${result.outputDirectory}.`,
  );
}
