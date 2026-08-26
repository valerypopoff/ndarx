import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  NODE_ENGINE_RANGE,
  PLATFORM_PACKAGES,
  RUNTIME_FLOORS,
  nodeVersionSatisfiesContract,
} from '../../scripts/package-contract.mjs';
import {
  assertRuntimeEnvironment,
  inspectRuntimeEnvironment,
  parseMuslVersion,
  parseOsRelease,
  parseRuntimeAssertionArguments,
  versionHasSegmentPrefix,
} from '../../scripts/assert-runtime-environment.mjs';
import {
  parseWorkflowRunCommands,
  parseWorkflowMatrixRows,
  validateRuntimeSupportSources,
} from '../../scripts/validate-runtime-support.mjs';

const readManifest = (path: string) =>
  JSON.parse(readFileSync(path, 'utf8')) as { engines?: { node?: string } };

describe('runtime support contract', () => {
  it('binds CI and retained release coverage to exact runtime tuples', () => {
    const packageJson = JSON.parse(
      readFileSync(join(process.cwd(), 'package.json'), 'utf8'),
    ) as { engines?: { node?: string } };
    const releaseWorkflow = readFileSync(
      join(process.cwd(), '.github', 'workflows', 'release.yml'),
      'utf8',
    );
    const promotionWorkflow = readFileSync(
      join(process.cwd(), '.github', 'workflows', 'publish-candidate.yml'),
      'utf8',
    );
    const ciWorkflow = readFileSync(
      join(process.cwd(), '.github', 'workflows', 'ci.yml'),
      'utf8',
    );
    expect(validateRuntimeSupportSources({
      packageJson,
      releaseWorkflow,
      promotionWorkflow,
      ciWorkflow,
    })).toEqual([]);

    const rows = parseWorkflowMatrixRows(
      releaseWorkflow,
      'test-native-linux-runtime',
      'settings',
    );
    expect(rows).toHaveLength(8);

    const removedTuple = [
      '          - target: x86_64-unknown-linux-gnu',
      '            package_target: linux-x64-gnu',
      '            floor: glibc',
      '            node: 22',
      `            image: ${RUNTIME_FLOORS.glibc.images[22]}`,
      '            runtime_platform: linux/amd64',
      '            qemu: false',
      '',
    ].join('\n');
    const incompleteReleaseWorkflow = releaseWorkflow.replace(removedTuple, '');
    expect(incompleteReleaseWorkflow).not.toBe(releaseWorkflow);
    expect(validateRuntimeSupportSources({
      packageJson,
      releaseWorkflow: incompleteReleaseWorkflow,
      promotionWorkflow,
      ciWorkflow,
    })).toContain(
      'release.yml test-native-linux-runtime matrix does not match the exact supported runtime tuples',
    );

    const commentedAssertions = releaseWorkflow.replaceAll(
      'node scripts/assert-runtime-environment.mjs',
      'echo assertion-removed # node scripts/assert-runtime-environment.mjs',
    );
    expect(commentedAssertions).not.toBe(releaseWorkflow);
    expect(validateRuntimeSupportSources({
      packageJson,
      releaseWorkflow: commentedAssertions,
      promotionWorkflow,
      ciWorkflow,
    })).toEqual(expect.arrayContaining([
      'release.yml test-native must execute exactly one reviewed runtime-environment assertion',
      'release.yml test-native-linux-runtime must execute exactly one reviewed runtime-environment assertion',
    ]));

    const commentedPromotionAssertions = promotionWorkflow.replaceAll(
      'node scripts/assert-runtime-environment.mjs',
      'echo assertion-removed # node scripts/assert-runtime-environment.mjs',
    );
    expect(validateRuntimeSupportSources({
      packageJson,
      releaseWorkflow,
      promotionWorkflow: commentedPromotionAssertions,
      ciWorkflow,
    })).toEqual(expect.arrayContaining([
      'publish-candidate.yml verify-published must execute exactly one reviewed runtime-environment assertion',
      'publish-candidate.yml verify-published-linux-runtime must execute exactly one reviewed runtime-environment assertion',
    ]));
  });

  it('accepts only the tested Node 22 and 24 major lines', () => {
    for (const version of ['22.0.0', 'v22.99.1', '24.0.0', '24.99.1']) {
      expect(nodeVersionSatisfiesContract(version), version).toBe(true);
    }
    for (const version of [
      '21.99.0',
      '23.0.0',
      '25.0.0',
      '22',
      '22.0',
      '22.0.0suffix',
      '22.0.0.1',
      'v24.1.0-beta.1',
      'not-a-version',
    ]) {
      expect(nodeVersionSatisfiesContract(version), version).toBe(false);
    }
  });

  it('does not mistake comments or folded command arguments for executable assertions', () => {
    const workflow = `jobs:
  runtime:
    strategy:
      matrix:
        node: [22]
    steps:
      - run: |
          # node scripts/assert-runtime-environment.mjs --target ignored
          echo node scripts/assert-runtime-environment.mjs --target ignored
      - run: >-
          echo assertion-removed
          node scripts/assert-runtime-environment.mjs --target ignored
`;
    expect(parseWorkflowRunCommands(workflow, 'runtime')).toEqual([
      'echo node scripts/assert-runtime-environment.mjs --target ignored',
      'echo assertion-removed node scripts/assert-runtime-environment.mjs --target ignored',
    ]);
  });

  it('keeps the disjoint engine range synchronized across every package', () => {
    expect(NODE_ENGINE_RANGE).toBe('>=22 <23 || >=24 <25');
    expect(readManifest(join(process.cwd(), 'package.json')).engines?.node)
      .toBe(NODE_ENGINE_RANGE);
    for (const { target } of PLATFORM_PACKAGES) {
      expect(
        readManifest(join(process.cwd(), 'npm', target, 'package.json')).engines?.node,
        target,
      ).toBe(NODE_ENGINE_RANGE);
    }
  });

  it('parses Linux distro and musl evidence without fuzzy version matches', () => {
    expect(parseOsRelease('ID=alpine\nVERSION_ID="3.24.1"\n')).toEqual({
      id: 'alpine',
      version: '3.24.1',
    });
    expect(parseMuslVersion(
      'musl libc (x86_64)\nVersion 1.2.6\nDynamic Program Loader',
    )).toBe('1.2.6');
    expect(parseMuslVersion('ldd (GNU libc) 2.36')).toBeNull();
    expect(versionHasSegmentPrefix('3.24', '3.24')).toBe(true);
    expect(versionHasSegmentPrefix('3.24.1', '3.24')).toBe(true);
    expect(versionHasSegmentPrefix('3.240', '3.24')).toBe(false);
    expect(versionHasSegmentPrefix('3.25', '3.24')).toBe(false);
  });

  it('measures glibc and musl from independent runtime evidence', () => {
    expect(inspectRuntimeEnvironment({
      platform: 'linux',
      target: 'linux-x64-gnu',
      readFile: () => 'ID=debian\nVERSION_ID="12"\n',
      report: { header: { glibcVersionRuntime: '2.36' } },
    })).toEqual({
      target: 'linux-x64-gnu',
      distro: { id: 'debian', version: '12' },
      libc: { family: 'glibc', version: '2.36' },
    });

    expect(inspectRuntimeEnvironment({
      platform: 'linux',
      target: 'linux-arm64-musl',
      readFile: () => 'ID=alpine\nVERSION_ID=3.24.1\n',
      report: { header: {} },
      spawn: () => ({
        status: 1,
        stdout: '',
        stderr: 'musl libc (aarch64)\nVersion 1.2.6\n',
      }),
    })).toEqual({
      target: 'linux-arm64-musl',
      distro: { id: 'alpine', version: '3.24.1' },
      libc: { family: 'musl', version: '1.2.6' },
    });
  });

  it('requires a complete, target-consistent Linux floor assertion', () => {
    expect(parseRuntimeAssertionArguments([
      '--target', 'darwin-arm64',
    ])).toEqual({ target: 'darwin-arm64', floor: null });
    expect(parseRuntimeAssertionArguments([
      '--target', 'linux-x64-musl',
      '--floor', 'musl',
    ])).toEqual({
      target: 'linux-x64-musl',
      floor: {
        distroId: 'alpine',
        distroVersionPrefix: '3.24',
        libcFamily: 'musl',
        libcVersionPrefix: '1.2.6',
      },
    });
    expect(() => parseRuntimeAssertionArguments([
      '--target', 'linux-x64-musl',
      '--floor', 'glibc',
    ])).toThrow(/inconsistent/);
    expect(() => parseRuntimeAssertionArguments([
      '--target', 'darwin-arm64',
      '--floor', 'musl',
    ])).toThrow(/only for Linux/);
    expect(() => parseRuntimeAssertionArguments([
      '--target', 'linux-x64-musl',
      '--floor', '',
    ])).toThrow(/non-empty/);
  });

  it('fails closed when a matrix target or measured Linux floor drifts', () => {
    const expected = parseRuntimeAssertionArguments([
      '--target', 'linux-arm64-gnu',
      '--floor', 'glibc',
    ]);
    const observed = {
      target: 'linux-arm64-gnu',
      distro: { id: 'debian', version: '12.11' },
      libc: { family: 'glibc', version: '2.36' },
    };
    expect(() => assertRuntimeEnvironment(observed, expected)).not.toThrow();
    expect(() => assertRuntimeEnvironment(
      { ...observed, target: 'linux-x64-gnu' },
      expected,
    )).toThrow(/matrix target/);
    expect(() => assertRuntimeEnvironment(
      { ...observed, distro: { id: 'debian', version: '13' } },
      expected,
    )).toThrow(/distro version/);
    expect(() => assertRuntimeEnvironment(
      { ...observed, libc: { family: 'glibc', version: '2.37' } },
      expected,
    )).toThrow(/libc version/);
  });
});
