import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';

import {
  assertReviewedLicense,
  checkoutCommitTimestamp,
  generateSupplyChainArtifacts,
  nonDevCargoDependencyIds,
  npmPurl,
} from '../../scripts/generate-supply-chain.mjs';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })),
  );
});

describe('release supply-chain metadata', () => {
  it('derives the SBOM timestamp from its physical checkout despite ambient Git overrides', () => {
    const root = process.cwd();
    const expected = checkoutCommitTimestamp(root);
    const saved = Object.fromEntries(['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']
      .map((name) => [name, process.env[name]]));
    try {
      process.env.GIT_DIR = join(tmpdir(), 'not-the-ndarx-git-directory');
      process.env.GIT_WORK_TREE = tmpdir();
      process.env.GIT_INDEX_FILE = join(tmpdir(), 'not-the-ndarx-index');
      expect(checkoutCommitTimestamp(root)).toBe(expected);
      expect(() => checkoutCommitTimestamp(join(root, 'scripts')))
        .toThrow(/identify the supply-chain checkout/);
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });

  it('fails closed on a dependency license that has not been reviewed', () => {
    expect(() => assertReviewedLicense({
      ecosystem: 'test',
      name: 'unknown-license-package',
      version: '1.0.0',
      license: 'LicenseRef-Unreviewed',
    })).toThrow(/unreviewed license/);
  });

  it('serializes scoped npm purls with a namespace separator', () => {
    expect(npmPurl('@types/node', '22.20.1'))
      .toBe('pkg:npm/%40types/node@22.20.1');
    expect(npmPurl('fft.js', '4.0.4')).toBe('pkg:npm/fft.js@4.0.4');
    expect(() => npmPurl('@invalid', '1.0.0')).toThrow(/Invalid scoped/);
  });

  it('walks normal and build Cargo edges without pulling in dev-only packages', () => {
    const metadata = {
      workspace_members: ['workspace 0.0.1'],
      resolve: {
        nodes: [
          {
            id: 'workspace 0.0.1',
            deps: [
              { pkg: 'runtime 1.0.0', dep_kinds: [{ kind: null }] },
              { pkg: 'builder 1.0.0', dep_kinds: [{ kind: 'build' }] },
              { pkg: 'test-only 1.0.0', dep_kinds: [{ kind: 'dev' }] },
            ],
          },
          {
            id: 'runtime 1.0.0',
            deps: [{ pkg: 'transitive 1.0.0', dep_kinds: [{ kind: null }] }],
          },
          { id: 'builder 1.0.0', deps: [] },
          { id: 'transitive 1.0.0', deps: [] },
          {
            id: 'test-only 1.0.0',
            deps: [{ pkg: 'test-transitive 1.0.0', dep_kinds: [{ kind: null }] }],
          },
          { id: 'test-transitive 1.0.0', deps: [] },
        ],
      },
    };
    expect([...nonDevCargoDependencyIds(metadata)].sort()).toEqual([
      'builder 1.0.0',
      'runtime 1.0.0',
      'transitive 1.0.0',
    ]);
  });

  // This is an artifact-generation integration test: each invocation runs
  // cargo metadata and scans dependency license files. Under the full suite
  // those child processes can be scheduled behind other workers, so the test
  // owns an explicit budget instead of relying on Vitest's 5-second default.
  it('generates deterministic SPDX and notice inventories from locked metadata', async () => {
    const firstRoot = await mkdtemp(join(tmpdir(), 'ndarx-sbom-first-'));
    temporaryDirectories.push(firstRoot);
    const secondRoot = await mkdtemp(join(tmpdir(), 'ndarx-sbom-second-'));
    temporaryDirectories.push(secondRoot);

    const first = await generateSupplyChainArtifacts({
      root: process.cwd(),
      outputDirectory: firstRoot,
    });
    const second = await generateSupplyChainArtifacts({
      root: process.cwd(),
      outputDirectory: secondRoot,
    });
    expect(first.componentCount).toBeGreaterThan(50);
    expect(second.componentCount).toBe(first.componentCount);

    const firstSbomText = await readFile(join(firstRoot, 'sbom.spdx.json'), 'utf8');
    const secondSbomText = await readFile(join(secondRoot, 'sbom.spdx.json'), 'utf8');
    const firstNotices = await readFile(join(firstRoot, 'THIRD_PARTY_NOTICES.md'), 'utf8');
    const secondNotices = await readFile(join(secondRoot, 'THIRD_PARTY_NOTICES.md'), 'utf8');
    expect(secondSbomText).toBe(firstSbomText);
    expect(secondNotices).toBe(firstNotices);

    const sbom = JSON.parse(firstSbomText) as {
      spdxVersion: string;
      packages: Array<{
        name: string;
        SPDXID: string;
        licenseConcluded: string;
        licenseDeclared: string;
        versionInfo: string;
        externalRefs: Array<{ referenceLocator: string }>;
      }>;
    };
    expect(sbom.spdxVersion).toBe('SPDX-2.3');
    expect(new Set(sbom.packages.map((entry) => entry.SPDXID)).size)
      .toBe(sbom.packages.length);
    expect(sbom.packages.every((entry) => entry.licenseDeclared !== 'NOASSERTION'))
      .toBe(true);
    expect(sbom.packages.some((entry) => entry.name === 'proptest')).toBe(false);
    const bytemuck = sbom.packages.find((entry) => entry.name === 'bytemuck')!;
    expect(bytemuck.licenseDeclared).toMatch(/MIT.*OR.*Apache-2\.0|Apache-2\.0.*OR.*MIT/);
    expect(bytemuck.licenseConcluded).toBe('MIT');
    const unicode = sbom.packages.find((entry) =>
      entry.licenseDeclared.includes('Unicode-3.0'))!;
    expect(unicode.licenseConcluded).toBe('MIT AND Unicode-3.0');
    const wide = sbom.packages.find((entry) => entry.name === 'wide')!;
    expect(wide.licenseDeclared).toBe('Zlib OR Apache-2.0 OR MIT');
    expect(wide.licenseConcluded).toBe('Zlib');
    const sameFile = sbom.packages.find((entry) => entry.name === 'same-file')!;
    expect(sameFile.licenseDeclared).toBe('Unlicense OR MIT');
    expect(sameFile.licenseConcluded).toBe('MIT');
    expect(sbom.packages.find((entry) => entry.name === '@types/node')
      ?.externalRefs[0].referenceLocator).toBe('pkg:npm/%40types/node@22.20.1');
    expect(sbom.packages.filter((entry) => entry.name === 'ndarx-darwin-arm64'))
      .toHaveLength(1);
    expect(sbom.packages.find((entry) => entry.name === 'ndarx-darwin-arm64')?.licenseDeclared)
      .toBe('MIT');

    for (const component of ['fft.js', 'bytemuck', 'nalgebra']) {
      const entry = sbom.packages.find((candidate) => candidate.name === component);
      expect(entry, component).toBeDefined();
      expect(firstNotices, component)
        .toContain(`:${component}@${entry!.versionInfo}:`);
    }
    expect(firstNotices).toContain('## Bundled license and notice texts');
    expect(firstNotices).toContain('GENERATED-MIT-NOTICE');
    expect(firstNotices).toContain('Permission is hereby granted, free of charge');
    expect(firstNotices).toContain('Apache License');
    expect(firstNotices).toContain('UNICODE LICENSE V3');
    expect(firstNotices).toContain(`cargo:wide@${wide.versionInfo}:LICENSE-ZLIB`);
    expect(firstNotices).toContain(`cargo:same-file@${sameFile.versionInfo}:LICENSE-MIT`);
  }, 30_000);
});
