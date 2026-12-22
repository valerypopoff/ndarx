import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
const readWorkflow = (name: string) => readFileSync(
  join(process.cwd(), '.github', 'workflows', name),
  'utf8',
).replace(/\r\n?/g, '\n');

describe('runtime support contract', () => {
  it('binds CI and retained release coverage to exact runtime tuples', () => {
    const packageJson = JSON.parse(
      readFileSync(join(process.cwd(), 'package.json'), 'utf8'),
    ) as { engines?: { node?: string } };
    const releaseWorkflow = readWorkflow('release.yml');
    const promotionWorkflow = readWorkflow('publish-candidate.yml');
    const ciWorkflow = readWorkflow('ci.yml');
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
    expect(rows).toHaveLength(12);

    const removedTuple = [
      '          - target: x86_64-unknown-linux-gnu',
      '            package_target: linux-x64-gnu',
      '            floor: glibc',
      '            node: 22',
      `            image: ${RUNTIME_FLOORS.glibc.images[22]}`,
      '            runtime_platform: linux/amd64',
      '            host: ubuntu-24.04',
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

  it('rejects omitted, reordered, conditional or non-blocking macOS legs', () => {
    const sources = {
      packageJson: readManifest('package.json'),
      releaseWorkflow: readWorkflow('release.yml'),
      promotionWorkflow: readWorkflow('publish-candidate.yml'),
      ciWorkflow: readWorkflow('ci.yml'),
    };
    for (const [key, profile] of [['ciWorkflow', 'debug'], ['releaseWorkflow', 'release']] as const) {
      const source = sources[key];
      const command = `bash .github/scripts/test-macos-arm64.sh ${profile}`;
      for (const [from, to] of [
        ['runs-on: macos-15\n', 'runs-on: macos-15-intel\n'],
        ['node-version: 24', 'node-version: 22'],
        [`${command} 22`, `${command} 24`],
        [`${command} 24`, `echo skipped # ${command} 24`],
        ['- name: Validate Node 22', '- name: Validate Node 22\n        continue-on-error: true'],
        ['- name: Validate Node 22', '- name: Validate Node 22\n        if: false'],
        ['!cancelled() && steps.ready', 'success() && steps.ready'],
        ['steps.node24.outcome', 'steps.ready.outcome'],
        ['steps.node26.outcome', 'steps.ready.outcome'],
        [`${command} 26`, `${command} 24`],
      ]) {
        const mutated = source.replaceAll(from, to);
        expect(mutated).not.toBe(source);
        expect(validateRuntimeSupportSources({ ...sources, [key]: mutated }), from)
          .toContainEqual(expect.stringContaining('mandatory sequential macOS ARM64'));
      }
    }
  });

  it('rejects bypasses of the debug-to-build and build-to-upload gates', () => {
    const ci = readWorkflow('ci.yml');
    for (const before of [
      "github.event_name == 'workflow_dispatch' && ",
      "inputs.release_revision != '' && steps.debug22.outcome == 'success' && ",
      " && steps.debug26.outcome == 'success'",
      " && steps.debug24.outcome == 'success'",
      " && steps.arm64_build.outcome == 'success'",
      'REVIEWED_SHA: ${{ inputs.release_revision }}',
      'bindings-aarch64-apple-darwin-${{ github.run_id }}-${{ github.run_attempt }}',
    ]) {
      expect(validateRuntimeSupportSources({
        packageJson: readManifest('package.json'),
        releaseWorkflow: readWorkflow('release.yml'),
        promotionWorkflow: readWorkflow('publish-candidate.yml'),
        ciWorkflow: ci.replace(before, ''),
      }), before).toContainEqual(expect.stringContaining('ARM64 binding must follow'));
    }
  });

  it.runIf(process.platform !== 'win32')('accepts only a fresh, identity-matched ARM64 release binary', () => {
    const script = readFileSync('.github/scripts/build-macos-arm64.sh', 'utf8');
    const beforeSetup = ['push', 'mode', 'revision', 'malformed'];
    // Exercise the real Bash guards. Simulate the macOS toolchain and load a
    // fixture module in place of the native addon for the final identity check.
    const harness = `
      git() {
        case "$1" in
          worktree)
            [[ "$2 $3" == "add --detach" && $4 == "$RUNNER_TEMP/ndarx-arm64-release" && $5 == "$GITHUB_SHA" ]] || exit 82
            echo setup
            mkdir "$4" ;;
          rev-parse) echo "$GITHUB_SHA" ;;
          status) if [[ $CASE == dirty ]]; then echo " M Cargo.lock"; fi ;;
          *) exit 81 ;;
        esac
      }
      node() {
        if [[ $1 == scripts/assert-runtime-environment.mjs ]]; then
          [[ "$2 $3" == "--target darwin-arm64" ]] || exit 82
        elif [[ $# == 2 ]]; then
          [[ $2 == *process.versions.node* && $2 == *24* ]] || exit 82
        else
          echo load
          command node -e "require.extensions['.node'] = require.extensions['.js']; $2" "$3"
        fi
      }
      rustc() { echo "release: 1.95.0"; }
      npm() {
        [[ $1 == ci && $CARGO_TARGET_DIR == "$PWD/target" ]] || exit 82
        if [[ $CASE == stale ]]; then echo stale > ndarx.darwin-arm64.node; fi
      }
      npx() {
        echo "$*"
        case "$CASE" in
          failed) return 42 ;;
          missing) return 0 ;;
          symlink)
            echo 'exports.__ndarxBuildIdentity = () => process.env.TEST_ID' > fixture.js
            ln -s fixture.js ndarx.darwin-arm64.node ;;
          empty) : > ndarx.darwin-arm64.node ;;
          *) echo 'exports.__ndarxBuildIdentity = () => process.env.TEST_ID' > ndarx.darwin-arm64.node ;;
        esac
      }
      ${script}
    `;
    const command = 'napi build --platform --release --target aarch64-apple-darwin --cargo-flags=--locked --js false';
    for (const scenario of [...beforeSetup, 'dirty', 'stale', 'failed', 'missing', 'empty', 'symlink', 'wrong-id', 'pass']) {
      const sha = scenario === 'malformed' ? 'short' : 'a'.repeat(40);
      const dir = mkdtempSync(join(tmpdir(), 'ndarx build-'));
      try {
        const result = spawnSync('/bin/bash', ['--noprofile', '--norc', '-c', harness], {
          cwd: dir, encoding: 'utf8', timeout: 5000,
          env: {
            PATH: process.env.PATH, CASE: scenario, RUNNER_TEMP: dir, GITHUB_SHA: sha,
            GITHUB_EVENT_NAME: scenario === 'push' ? 'push' : 'workflow_dispatch',
            DISPATCH_MODE: scenario === 'mode' ? 'publish' : 'rehearsal',
            REVIEWED_SHA: scenario === 'revision' ? 'b'.repeat(40) : sha,
            TEST_ID: scenario === 'wrong-id' ? 'b'.repeat(40) : sha,
          },
        });
        expect(result.status, scenario + result.stderr).toBe(scenario === 'pass' ? 0 : scenario === 'failed' ? 42 : 1);
        const skipSetup = beforeSetup.includes(scenario);
        const beforeBuild = skipSetup || ['dirty', 'stale'].includes(scenario);
        const output = [
          skipSetup ? '' : 'setup',
          skipSetup ? '' : 'release: 1.95.0',
          beforeBuild ? '' : command,
          ['wrong-id', 'pass'].includes(scenario) ? 'load' : '',
        ];
        expect(result.stdout.trim(), scenario).toBe(output.filter(Boolean).join('\n'));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  // Use native Unix Bash for the macOS driver, as for the Linux shell checks below.
  it.runIf(process.platform !== 'win32').each(['debug', 'release'])(
    'isolates all macOS %s legs and propagates suite failures', profile => {
    const script = readFileSync('.github/scripts/test-macos-arm64.sh', 'utf8');
    // Run the real shell control flow. Stand in for the runner, Git checkout and toolchain.
    const harness = `
      set -eu
      export RUNNER_TEMP="$PWD/runner temp" GITHUB_SHA=reviewed
      git() {
        if [[ $1 == rev-parse ]]; then echo reviewed; return; fi
        [[ "$1 $2 $3" == "worktree add --detach" && $4 == "$RUNNER_TEMP/ndarx-node-$MAJOR" && $5 == reviewed ]]
      }
      node() { if [[ $1 == -e ]]; then [[ $3 == "$MAJOR" ]]; else echo "node $*"; fi; }
      npx() { echo "npx $*"; }
      cargo() { echo "cargo $*"; }
      npm() {
        [[ $PWD == "$RUNNER_TEMP/ndarx-node-$MAJOR" ]]
        echo "npm $*"
        if [[ $* == "run test:ci" ]]; then
          [[ $NDARX_EXPECT_TIER == native ]]
          if [[ $PROFILE == release ]]; then
            [[ $CARGO_NET_OFFLINE == true && -f ndarx.darwin-arm64.node && -d wasm-dist && -d release-packages ]]
          fi
          if [[ $FAIL == yes ]]; then return 42; fi
        fi
      }
      set -- "$PROFILE" "$MAJOR"
      ${script}
    `;
    const expected = [
      'node scripts/assert-runtime-environment.mjs --target darwin-arm64', 'npm ci',
      ...(profile === 'debug' ? [
        'npx napi build --platform --cargo-flags=--locked', 'npm run build:ts', 'npm run api:check',
        'npm run typecheck:public', 'npm run typecheck:harness', 'npm run runtime:check',
        'npm run test:ci', 'node examples/preprocess.mjs', 'node examples/preprocess-worker.mjs',
        'node examples/interop.mjs', 'node examples/matrix.mjs',
        'npm run package:loader', 'npm run test:app',
      ] : [
        'npm run package:loader', 'npm run build:ts', 'npm run package:verify',
        'cargo --version', 'cargo fetch --locked', 'npm run test:ci',
        'npm run test:package:native -- --release-directory release-packages',
      ]),
    ];
    for (const fail of ['yes', 'no']) {
      const cwd = mkdtempSync(join(tmpdir(), 'ndarx-mac-'));
      try {
        const inputs = join(cwd, 'runner temp', 'inputs');
        for (const dir of ['bindings', 'wasm-dist', 'release-packages']) {
          mkdirSync(join(inputs, dir), { recursive: true });
        }
        writeFileSync(join(inputs, 'bindings', 'ndarx.darwin-arm64.node'), 'test');
        for (const major of ['22', '26', '24']) {
          mkdirSync(join(cwd, 'runner temp', `ndarx-node-${major}`));
          const result = spawnSync('/bin/bash', ['--noprofile', '--norc', '-c', harness], {
            cwd, encoding: 'utf8', timeout: 10000,
            env: { ...process.env, PROFILE: profile, MAJOR: major, FAIL: fail },
          });
          expect(result.status, result.error?.message ?? result.stderr).toBe(fail === 'yes' ? 42 : 0);
          expect(result.stdout.trim().split(/\r?\n/)).toEqual(fail === 'yes'
            ? expected.slice(0, expected.indexOf('npm run test:ci') + 1) : expected);
        }
      } finally {
        rmSync(cwd, { recursive: true, force: true });
      }
    }
  });

  it('rejects emulated or mismatched Linux runners in rehearsal and promotion', () => {
    const sources = {
      packageJson: readManifest('package.json'),
      releaseWorkflow: readWorkflow('release.yml'),
      promotionWorkflow: readWorkflow('publish-candidate.yml'),
      ciWorkflow: readWorkflow('ci.yml'),
    };
    for (const key of ['releaseWorkflow', 'promotionWorkflow'] as const) {
      const source = sources[key];
      for (const [before, after, error] of [
        ['host: ubuntu-24.04-arm', 'host: ubuntu-24.04', 'exact supported runtime tuples'],
        ['runs-on: ${{ matrix.settings.host }}', 'runs-on: ubuntu-24.04', 'native runner architecture'],
        ['ARM64:linux/arm64', 'X64:linux/arm64', 'native runner architecture'],
        ['--platform "$NDARX_RUNTIME_PLATFORM"', '--platform linux/amd64', 'native runner architecture'],
      ]) {
        const mutated = source.replaceAll(before, after);
        expect(mutated).not.toBe(source);
        expect(validateRuntimeSupportSources({ ...sources, [key]: mutated }))
          .toContainEqual(expect.stringContaining(error));
      }
    }
  });

  it.runIf(process.platform === 'linux')('reports the failing Linux phase and preserves its exit code', () => {
    for (const published of [false, true]) {
      const source = readWorkflow(published ? 'publish-candidate.yml' : 'release.yml');
      const body = source.split("<<'NDARX_RUNTIME'\n")[1].split('\n          NDARX_RUNTIME')[0];
      const phases = [
        'Checking linux-arm64-musl runtime',
        ...(published ? ['Installing verification CLI'] : []),
        'Installing dependencies',
        published ? 'Verifying public native install' : 'Testing installed native package',
      ];
      // Exercise the real POSIX shell body, including the report redirections.
      // Simulate a command dying after printing success, as in rehearsal 16.
      for (let fail = 0; fail <= phases.length; fail++) {
        const result = spawnSync('/bin/sh', ['-c', `
          count=0
          stub() {
            count=$((count + 1))
            echo "output-$count"
            if [ "$count" = "$FAIL" ]; then return 132; fi
          }
          node() { stub; }
          npm() { stub; }
          ${body}
        `], {
          env: { FAIL: String(fail), EXPECTED_TARGET: 'linux-arm64-musl',
            EXPECTED_FLOOR: 'musl', NDARX_PROVENANCE_MODE: 'required' },
          encoding: 'utf8', timeout: 5000,
        });
        const status = fail ? 132 : 0;
        expect(result.status, result.stderr).toBe(status);
        const markers = result.stderr.trim().split('\n').filter(line => !line.startsWith('output-'));
        expect(markers).toEqual([...phases.slice(0, fail || phases.length), `Linux runtime exit=${status}`]);
        if (published) expect(result.stdout).toBe(!fail || fail === phases.length ? 'output-4\n' : '');
      }
    }
  });

  it('accepts only the tested Node 22, 24 and 26 major lines', () => {
    for (const version of ['22.0.0', 'v22.99.1', '24.0.0', '24.99.1', '26.0.0', 'v26.15.1']) {
      expect(nodeVersionSatisfiesContract(version), version).toBe(true);
    }
    for (const version of [
      '21.99.0',
      '23.0.0',
      '25.0.0', '27.0.0', '26.0.0-rc.1',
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
    expect(NODE_ENGINE_RANGE).toBe('>=22 <23 || >=24 <25 || >=26 <27');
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
