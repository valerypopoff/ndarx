import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const readWorkflow = (name: string) => readFileSync(
  join(process.cwd(), '.github', 'workflows', name),
  'utf8',
).replace(/\r\n/g, '\n');

const job = (workflow: string, name: string, nextName?: string) => {
  const start = workflow.indexOf(`  ${name}:`);
  const end = nextName === undefined
    ? workflow.length
    : workflow.indexOf(`\n  ${nextName}:`, start);
  expect(start, `${name} job`).toBeGreaterThanOrEqual(0);
  expect(end, `${name} job end`).toBeGreaterThan(start);
  return workflow.slice(start, end);
};

describe('binding changes and dependency safety', () => {
  const safety = readWorkflow('safety.yml');
  const ci = readWorkflow('ci.yml');
  const scripts = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')).scripts;
  const commands = (yaml: string) => [...yaml.matchAll(/^        run: (?:[|>]-?\n((?:          .*\n?)+)|(.+))$/gm)]
    .flatMap(match => (match[1] ?? match[2]).trim().split('\n').map(line => line.trim()))
    .filter(line => line && !line.startsWith('#'));

  for (const event of ['push', 'pull_request']) {
    it('covers binding-only changes on ' + event, () => {
      const trigger = (yaml: string) => yaml.split('\n  ' + event + ':\n')[1].split(/\n(?=  \w|[a-z])/)[0];
      expect(trigger(ci).trim()).toBe('branches: [main]');
      const policy = trigger(safety);
      expect(policy).toContain('branches: [main]');
      expect(policy).not.toMatch(/paths-ignore|!src|!crates/);
      const paths = policy.split('    paths:\n')[1].split('\n');
      for (const path of ['src/lib.rs', 'crates/wasm/src/lib.rs', 'crates/core/src/ndarray.rs']) {
        expect(paths.some(line => {
          const prefix = line.match(/^      - "([^"*]+\/)\*\*"$/)?.[1];
          return prefix && path.startsWith(prefix);
        }), path).toBe(true);
      }
    });
  }

  it('runs the core detectors and both complete adapter suites', () => {
    const miri = commands(job(safety, 'miri', 'address-sanitizer'));
    expect(miri).toContain('cargo "+$NIGHTLY_TOOLCHAIN" miri test \\');
    expect(miri).toContain('--test storage_safety \\');
    expect(miri).toContain('--test checked_shape_arithmetic \\');
    const asan = job(safety, 'address-sanitizer', 'fuzz');
    expect(asan).toContain('RUSTFLAGS: -Zsanitizer=address -Zub-checks=yes');
    expect(commands(asan)).toEqual(expect.arrayContaining([
      'cargo "+$NIGHTLY_TOOLCHAIN" test', '-p ndarx-core', '--no-default-features',
    ]));
    const native = job(ci, 'js-test', 'wasm-test');
    const wasm = job(ci, 'wasm-test', 'compat-matrix');
    expect(commands(native)).toEqual(expect.arrayContaining([
      'npx napi build --platform --cargo-flags="--locked"', 'npm run build:ts', 'npm run test:ci',
    ]));
    expect(commands(wasm)).toEqual(expect.arrayContaining([
      'npm run build:rs:debug', 'npm run build:wasm', 'npm run build:ts', 'npm run test:ci:wasm:all',
      'node scripts/check-alpha-backend-parity.mjs', 'npm run test:package:wasm',
    ]));
    expect(native).toContain('NDARX_EXPECT_TIER: native\n        run: npm run test:ci\n');
    expect(wasm).toContain('NDARX_EXPECT_TIER: wasm\n        run: npm run test:ci:wasm:all\n');
    expect(scripts['test:ci']).toBe('node scripts/run-vitest.mjs');
    expect(scripts['test:ci:wasm:all']).toBe('node scripts/run-vitest.mjs --force-wasm');
  });

  it('keeps the full npm and strict RustSec gates in both audit paths', () => {
    for (const file of [job(ci, 'dependency-audit'), readWorkflow('dependency-audit.yml')]) {
      expect(commands(file)).toEqual(expect.arrayContaining([
        'npm audit --omit=dev --audit-level=high', 'npm audit --audit-level=high',
        'cargo audit --deny warnings --ignore RUSTSEC-2024-0436 --ignore RUSTSEC-2026-0173',
      ]));
    }
  });
});

describe('candidate rehearsal and promotion firewall', () => {
  const rehearsal = readWorkflow('release.yml');
  const promotion = readWorkflow('publish-candidate.yml');

  it('makes the release workflow a dispatch-only, non-publishing evidence producer', () => {
    const header = rehearsal.slice(0, rehearsal.indexOf('\nconcurrency:'));
    const observations = job(rehearsal, 'candidate-observations', 'candidate-evidence');
    const candidate = job(rehearsal, 'candidate-evidence');

    expect(header).toContain('workflow_dispatch:');
    expect(header).not.toMatch(/^  push:/m);
    expect(rehearsal).not.toContain('environment: npm-publication');
    expect(rehearsal).not.toContain('release:publish');
    expect(rehearsal).not.toContain('verify-published-release.mjs');
    expect(rehearsal).not.toContain('softprops/action-gh-release');
    expect(candidate).toContain('needs:');
    for (const prerequisite of [
      'validate',
      'quality',
      'safety',
      'build-native',
      'build-wasm',
      'assemble-packages',
      'test-native',
      'test-native-linux-runtime',
      'test-packed-wasm',
      'test-temporary-registry',
      'candidate-observations',
    ]) {
      expect(candidate).toContain(`- ${prerequisite}`);
    }
    expect(candidate).toContain('candidate-record.mjs create');
    expect(candidate).toContain('candidate-record.mjs verify');
    expect(candidate).toContain('--observations-directory candidate-evidence/observations');
    expect(candidate).toContain('CANDIDATE_REQUIRED_JOBS');
    expect(candidate).toContain(
      'name: candidate-evidence-${{ github.run_id }}-${{ github.run_attempt }}',
    );
    expect(candidate).toContain('retention-days: 30');
    expect(candidate).toContain('actions: read');
    expect(candidate).not.toContain('id-token: write');
    expect(rehearsal).toContain(
      'name: release-packages-${{ github.run_id }}-${{ github.run_attempt }}',
    );
    expect(rehearsal).toContain(
      'pattern: bindings-*-${{ github.run_id }}-${{ github.run_attempt }}',
    );
    expect(rehearsal).toMatch(
      /name: release-packages-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}[\s\S]*?retention-days: 30/,
    );
    expect(observations).toContain('runs-on: ubuntu-24.04');
    expect(observations).toContain('timeout-minutes: 90');
    expect(observations).toContain('node-version: 24.18.0');
    expect(observations).toContain("python-version: '3.12.10'");
    expect(observations).toContain('npm ci --ignore-scripts');
    expect(observations).toContain('npm run bench:install');
    expect(observations).toContain('npm run bench:install:python');
    expect(observations).toContain('npm run release:observe');
    expect(observations).not.toContain('\n    env:\n');
    expect(observations).toContain('name: candidate-observations-${{ github.run_id }}-${{ github.run_attempt }}');
    expect(observations).toContain('if: always()');
    expect(observations).toContain('retention-days: 30');
  });

  it('checks the exact clean checkout inside both root-owned Linux build containers', () => {
    const nativeBuild = job(rehearsal, 'build-native', 'build-wasm');
    expect(nativeBuild.match(/git config --global --add safe\.directory \/build/g)).toHaveLength(2);
    expect(nativeBuild.match(/test "\$\(git rev-parse --verify HEAD\)" = "\$\{\{ github\.sha \}\}"/g)).toHaveLength(2);
    expect(nativeBuild.match(/test -z "\$\(git status --porcelain=v1 --untracked-files=all\)"/g)).toHaveLength(2);
    expect(nativeBuild.match(/set -eu/g)).toHaveLength(2);
  });

  it('requires an exact earlier candidate and has no source-build or artifact fallback in promotion', () => {
    const header = promotion.slice(0, promotion.indexOf('\nconcurrency:'));
    const validation = job(promotion, 'validate-candidate', 'publish');
    const publish = job(promotion, 'publish', 'verify-published');

    expect(header).toContain('workflow_dispatch:');
    for (const input of [
      'candidate_run_id:',
      'candidate_run_attempt:',
      'tag:',
      'manifest_sha256:',
    ]) expect(header).toContain(input);
    expect(validation).not.toContain('environment: npm-publication');
    expect(validation).toContain('ref: refs/tags/${{ inputs.tag }}');
    expect(validation).toContain('run-id: ${{ inputs.candidate_run_id }}');
    expect(validation).toContain('repository: ${{ github.repository }}');
    expect(validation).toContain('github-token: ${{ github.token }}');
    expect(validation).toContain("Attest the cited artifact's rehearsal workflow run");
    expect(validation).toContain('actions/runs/${runId}');
    expect(validation).toContain('validateCandidateWorkflowRun');
    expect(validation).toContain(
      'CANDIDATE_SOURCE_REVISION: ${{ steps.candidate.outputs.source_revision }}',
    );
    expect(validation).toContain('--source-revision "$CANDIDATE_SOURCE_REVISION"');
    expect(validation).toContain('--run-attempt "$CANDIDATE_RUN_ATTEMPT"');
    expect(validation).toContain('--manifest-sha256 "$CANDIDATE_MANIFEST_SHA256"');
    expect(validation).toContain('--observations-directory candidate-evidence/observations');
    expect(validation).toContain(
      'name: candidate-evidence-${{ inputs.candidate_run_id }}-${{ inputs.candidate_run_attempt }}',
    );
    expect(promotion.match(
      /name: candidate-evidence-\$\{\{ inputs\.candidate_run_id \}\}-\$\{\{ inputs\.candidate_run_attempt \}\}/g,
    )).toHaveLength(6);

    expect(publish).toContain('environment: npm-publication');
    expect(publish).toContain('timeout-minutes: 30');
    expect(publish).toContain('id-token: write');
    expect(publish).toContain('run-id: ${{ inputs.candidate_run_id }}');
    expect(publish).toContain(
      'CANDIDATE_SOURCE_REVISION: ${{ needs.validate-candidate.outputs.source_revision }}',
    );
    expect(publish).toContain('test "$(git rev-parse HEAD)" = "$CANDIDATE_SOURCE_REVISION"');
    expect(publish).toContain('candidate-record.mjs verify');
    expect(publish).toContain('--source-revision "$CANDIDATE_SOURCE_REVISION"');
    expect(publish).toContain('--observations-directory candidate-evidence/observations');
    expect(publish).toContain('release:publish -- candidate-evidence/release-packages');
    expect(publish).toContain('NDARX_RELEASE_TAG: ${{ inputs.tag }}');
    expect(publish).not.toContain('release:pack');
    expect(publish).not.toMatch(/\bnapi\b/);
    expect(publish).not.toMatch(/\bcargo\s+build\b/);
    expect(publish).not.toMatch(/\bwasm-pack\b/);
    expect(publish).not.toMatch(/\btsc\b/);
    expect(publish).not.toContain('package:assemble-native');
    expect(publish).not.toContain('npm pack');
    expect(promotion).not.toContain('name: release-packages');
    expect(promotion).not.toContain('path: release-packages');
    expect(promotion).not.toContain('--source-revision "$GITHUB_SHA"');
    expect(promotion).not.toMatch(/^\s+name: candidate-evidence\s*$/m);
  });

  it('keeps post-publication verification and GitHub prerelease creation in promotion only', () => {
    for (const name of [
      'verify-published',
      'verify-published-wasm',
      'verify-published-linux-runtime',
      'github-release',
    ]) expect(promotion).toContain(`  ${name}:`);
    const githubRelease = job(promotion, 'github-release');
    expect(githubRelease).toContain('candidate-record.mjs verify');
    expect(githubRelease).toContain('--observations-directory candidate-evidence/observations');
    expect(githubRelease).toContain('source_revision="$(git rev-parse HEAD)"');
    expect(promotion).toContain('softprops/action-gh-release');
    expect(promotion).toContain('make_latest: false');
    expect(promotion).toContain('prerelease: true');
    expect(rehearsal).not.toContain('  github-release:');
  });
});
