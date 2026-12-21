import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parseWorkflowMatrixRows, parseWorkflowMatrixValues } from '../../scripts/validate-runtime-support.mjs';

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
    const native = job(ci, 'js-test', 'js-test-macos-arm64');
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

  it('bounds one rehearsal including reusable workflows and every matrix child', () => {
    // Reopen the campaign estimate whenever the runner inventory or time limits change.
    const totals = { ubuntu: [0, 0], windows: [0, 0], macos: [0, 0] };
    const calls: string[] = [];
    for (const yaml of [rehearsal, readWorkflow('ci.yml'), readWorkflow('safety.yml')]) {
      const jobs = yaml.split('\njobs:\n')[1].trimEnd().split(/\n(?=  [\w-]+:)/);
      for (const body of jobs) {
        const id = body.split(':')[0].trim();
        const call = body.match(/^    uses: (.+)$/m);
        if (call) {
          expect(body).not.toContain('strategy:');
          calls.push(call[1]);
          continue;
        }
        const timeout = body.match(/^    timeout-minutes: (.+)$/m)?.[1];
        if (id === 'js-test-macos-arm64') {
          expect(timeout).toBe("${{ inputs.release_revision != '' && 100 || 75 }}");
        }
        const minutes = id === 'js-test-macos-arm64' ? 100 : Number(timeout);
        expect(minutes, id).toBeGreaterThan(0);
        const host = body.match(/^    runs-on: (.+)$/m)![1];
        // Only the matrix portion can expand the runner count.
        const matrix = body.split('\n      matrix:\n')[1]?.split(/\n {0,6}\S/)[0] ?? '';
        const keys = [...matrix.matchAll(/^        (\w+):/gm)].map(m => m[1]);
        expect(body.includes('strategy:')).toBe(keys.length > 0);
        for (const key of keys) expect(['node', 'settings', 'include']).toContain(key);
        const copies = keys.includes('node') ? parseWorkflowMatrixValues(yaml, id, 'node').length : 1;
        const field = keys.find(k => k !== 'node');
        const rows = field ? parseWorkflowMatrixRows(yaml, id, field) : [{}];
        for (const row of rows) {
          const runner = host === '${{ matrix.os }}' ? row.os
            : host === '${{ matrix.settings.host }}' ? row.host : host;
          if (runner === 'ubuntu-24.04-arm') {
            expect(id).toBe('test-native-linux-runtime');
            expect(row.runtime_platform).toBe('linux/arm64');
          } else {
            expect(runner).toMatch(/^(ubuntu-(latest|24\.04)|windows-2025|macos-15(-intel)?)$/);
          }
          const total = totals[runner.split('-')[0] as keyof typeof totals];
          total[0] += copies;
          total[1] += copies * minutes;
        }
      }
    }
    expect(calls.sort()).toEqual(['./.github/workflows/ci.yml', './.github/workflows/safety.yml']);
    expect(totals).toEqual({ ubuntu: [45, 1104], windows: [7, 160], macos: [6, 245] });
  });

  it('keeps the macOS time budgets and binds the three Node runs to this attempt', () => {
    const debug = job(readWorkflow('ci.yml'), 'js-test-macos-arm64', 'wasm-test');
    const release = job(rehearsal, 'test-native-macos-arm64', 'test-native-linux-runtime');
    expect(debug.split('\n        timeout-minutes: 25\n')).toHaveLength(5);
    expect(release).toContain('\n    timeout-minutes: 60\n');
    expect(release.split('\n        timeout-minutes: 20\n')).toHaveLength(4);
    expect(release).toContain('needs: assemble-packages');
    for (const [name, path] of [
      ['bindings-aarch64-apple-darwin', 'bindings'],
      ['wasm-binding', 'wasm-dist'],
      ['release-packages', 'release-packages'],
    ]) {
      expect(release).toContain(
        `name: ${name}-` + '${{ github.run_id }}-${{ github.run_attempt }}\n'
        + '          path: ${{ runner.temp }}/inputs/' + path + '\n',
      );
    }
    expect(release).not.toMatch(/^ +(?:run-id|repository|github-token):/m);
  });

  it('only builds the ARM64 binding in the reviewed rehearsal and gates assembly on both contracts', () => {
    const ci = readWorkflow('ci.yml');
    const debug = job(ci, 'js-test-macos-arm64', 'wasm-test');
    expect(ci).toMatch(/workflow_call:\s+inputs:\s+release_revision:\s+description: [^\n]+\s+type: string\s+default: ''/);
    const quality = job(rehearsal, 'quality', 'safety');
    expect(quality).toContain('needs: validate');
    expect(quality).toContain('uses: ./.github/workflows/ci.yml\n    with:\n      release_revision: ${{ inputs.source_revision }}');
    expect(debug).toContain('persist-credentials: false');
    expect(debug).toContain('DISPATCH_MODE: ${{ github.event.inputs.mode }}');
    expect(debug).toContain('uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02');
    expect(debug).toContain('path: ${{ runner.temp }}/ndarx-arm64-release/ndarx.darwin-arm64.node\n          if-no-files-found: error');
    const builds = job(rehearsal, 'build-native', 'build-wasm');
    expect(builds).not.toContain('aarch64-apple-darwin');
    expect(builds).toContain('needs: [validate, quality, safety]');
    const assembly = job(rehearsal, 'assemble-packages', 'test-native');
    expect(assembly).toContain('needs: [quality, safety, build-native, build-wasm]');
    expect(assembly).not.toMatch(/^    if:|continue-on-error:/m);
    expect(assembly).toContain('pattern: bindings-*-${{ github.run_id }}-${{ github.run_attempt }}');
    expect(assembly).toContain('npm run package:assemble-native -- native-artifacts');
  });

  it('prepares all locked license sources before the downloaded-binding suites run offline', () => {
    for (const [id, next, tier, command] of [
      ['test-native', 'test-native-macos-arm64', 'native', 'test:ci'],
      ['test-packed-wasm', 'test-temporary-registry', 'wasm', 'test:ci:wasm:all'],
    ]) {
      const steps = job(rehearsal, id, next).split('\n      - ').map(step => step.trimEnd());
      const suite = steps.findIndex(step => step.endsWith(`\n        run: npm run ${command}`));
      expect(suite, id).toBeGreaterThan(2);
      expect(steps[suite - 2]).toMatch(/^name: [^\n]+\n        run: cargo --version$/);
      expect(steps[suite - 1]).toMatch(/^name: [^\n]+\n        run: cargo fetch --locked$/);
      expect(steps[suite]).toContain(
        `env:\n          CARGO_NET_OFFLINE: 'true'\n          NDARX_EXPECT_TIER: ${tier}\n`,
      );
    }
  });

  it('makes the release workflow a dispatch-only, non-publishing evidence producer', () => {
    const header = rehearsal.slice(0, rehearsal.indexOf('\nconcurrency:'));
    const observations = job(rehearsal, 'candidate-observations', 'candidate-evidence');
    const candidate = job(rehearsal, 'candidate-evidence');

    expect(header).toContain('workflow_dispatch:');
    expect(header).toMatch(/source_revision:\s+description: [^\n]+\s+required: true\s+type: string/);
    const validate = job(rehearsal, 'validate', 'quality');
    expect(validate).toContain('REVIEWED_SHA: ${{ inputs.source_revision }}');
    expect(validate).toContain('[[ "$REVIEWED_SHA" =~ ^[0-9a-f]{40}$ ]]');
    expect(validate).toContain('test "$REVIEWED_SHA" = "$GITHUB_SHA"');
    expect(validate.indexOf('test "$REVIEWED_SHA"')).toBeLessThan(validate.indexOf('actions/checkout@'));
    expect(rehearsal).toContain('NDARX_EXPECT_TIER: native\n        run: npm run test:ci\n');
    expect(rehearsal).toContain('NDARX_EXPECT_TIER: wasm\n        run: npm run test:ci:wasm:all\n');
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
      'test-native-macos-arm64',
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
    const steps = observations.split('\n      - ');
    const collection = steps.findIndex((step) => step.includes('npm run release:observe'));
    expect(collection).toBeGreaterThan(0);
    expect(steps.slice(0, collection).join('\n')).toContain('rustup toolchain install "$RUST_VERSION" --profile minimal');
    expect(steps[collection]).toContain('RUSTUP_TOOLCHAIN: ${{ env.RUST_VERSION }}');
    expect(steps[collection]).toContain("RUSTUP_AUTO_INSTALL: '0'");
    expect(steps[collection]).toContain('rustc --version --verbose | grep -Fx "release: $RUST_VERSION"\n          npm run release:observe');
    expect(observations).not.toContain('\n    env:\n');
    expect(observations).toContain('name: candidate-observations-${{ github.run_id }}-${{ github.run_attempt }}');
    expect(observations).toContain('if: always()');
    expect(observations).toContain('retention-days: 30');
  });

  it('streams the Linux build without writing a helper into the checkout', () => {
    const native = job(rehearsal, 'build-native', 'build-wasm');
    expect(native).not.toMatch(/addnab\/docker-run-action|docker\.sock/);
    expect(native).toContain('persist-credentials: false');
    const linux = native.slice(native.indexOf('      - name: Build Linux addon'));
    expect(linux).toContain('if: ${{ matrix.settings.docker }}');
    expect(linux).toContain('BUILD_IMAGE: ${{ matrix.settings.docker }}');
    expect(linux).toContain('TARGET: ${{ matrix.settings.target }}');
    expect(linux).toContain('docker run --rm -i --user 0:0 --volume "$GITHUB_WORKSPACE:/build" --workdir /build');
    expect(linux).toContain(`--env GITHUB_SHA --env RUST_VERSION --env TARGET --entrypoint sh "$BUILD_IMAGE" -eu <<'BUILD'`);
    expect(linux).toContain('git config --global --add safe.directory /build');
    const guard = linux.split('rustup toolchain install')[0];
    expect(guard).toContain('head=$(git rev-parse --verify HEAD)');
    expect(guard).toContain('if [ "$head" != "$GITHUB_SHA" ]');
    expect(guard).toContain('status=$(git status --porcelain=v1 --untracked-files=all)');
    expect(guard).toContain('if [ -n "$status" ]');
    expect(linux).toContain('cargo build --release --locked --target "$TARGET"');
    expect(linux).toContain('cp "target/$TARGET/release/libndarx_node.so" "ndarx.$binding.node"');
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
    expect(publish).toContain('node scripts/publish-release.mjs candidate-evidence/release-packages');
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

  it('requires independent A5 approval before the environment, after approval and at both write boundaries', () => {
    const validation = job(promotion, 'validate-candidate', 'publish');
    const publish = job(promotion, 'publish', 'verify-published');
    const release = job(promotion, 'github-release');
    expect(promotion).toMatch(/application_sha256:\s+description: [^\n]+\s+required: true\s+type: string/);
    expect(promotion).toContain('NDARX_APPROVED_A5_SHA256: ${{ inputs.application_sha256 }}');
    expect(promotion).toContain('NDARX_APPROVED_A5_BLOB: ${{ vars.NDARX_APPROVED_A5_BLOB }}');
    expect(rehearsal).not.toContain('application-promotion.mjs');
    expect(publish).toContain('needs: validate-candidate');
    const gate = 'node scripts/application-promotion.mjs verify';
    for (const body of [validation, publish, release]) {
      expect(body).toContain('fetch-depth: 0');
      expect(body).toContain('node-version: 24');
      expect(body.indexOf('candidate-record.mjs verify')).toBeGreaterThan(body.indexOf('node-version: 24'));
      expect(body.indexOf(gate)).toBeGreaterThan(body.indexOf('candidate-record.mjs verify'));
      expect(body).not.toContain('continue-on-error: true');
      expect(body).toContain('NDARX_CANDIDATE_REVISION:');
    }
    expect(publish.indexOf(gate)).toBeLessThan(publish.indexOf('node scripts/publish-release.mjs'));
    expect(release.indexOf(gate)).toBeLessThan(release.indexOf('softprops/action-gh-release'));
    const publisher = readFileSync('scripts/publish-release.mjs', 'utf8');
    expect(publisher).toContain('await verifyPromotion(releaseDirectory)');
    expect(publisher.indexOf('await verifyPromotion(')).toBeLessThan(publisher.indexOf('spawnNpm(['));
    expect(publisher).not.toContain("spawnNpm(['view'");
    expect(publisher.indexOf('await planPublication(')).toBeGreaterThan(publisher.indexOf('await verifyPromotion('));
    expect(publisher.indexOf('await planPublication(')).toBeLessThan(publisher.indexOf('for (const { entry, action } of plan)'));
    expect(publisher).toMatch(/assertUnexpired\(expiresAt\);\s+const result = spawnNpm\(publishArguments, \{ sha256: entry.sha256 \}\)/);
    expect(publisher).toMatch(/assertUnexpired\(expiresAt\);\s+const result = spawnNpm\(\['dist-tag'/);
  });

  it('separates assisted alpha.1 from unattended OIDC and keeps rehearsals read-only', () => {
    const body = job(promotion, 'publish', 'verify-published');
    expect(promotion).not.toContain('NPM_BOOTSTRAP_TOKEN');
    expect(promotion).toContain("process.env.GITHUB_REF !== 'refs/tags/' + process.env.CANDIDATE_TAG");
    expect(body).toContain('NDARX_OPERATOR_SHA256:');
    expect(body).toContain('test "$MODE" = bootstrap');
    expect(body).not.toContain('npm install --global');
    expect(body).toContain('node install.mjs');
    expect(body).toContain('node --test cli.test.mjs');
    expect(body).toContain('npm audit');
    expect(body).toContain('test "$MODE" = oidc');
    expect(body).toContain('test -z "$NDARX_ASSISTED_APPROVAL$NDARX_OPERATOR_SHA256$NDARX_BOOTSTRAP_SESSION"');
    expect(body).toContain('npm ci --omit=dev --ignore-scripts');
    expect(body).toContain('NDARX_ASSISTED_APPROVAL:');
    const gate = body.indexOf('node scripts/application-promotion.mjs verify');
    const issue = body.indexOf('approval.mjs issue');
    const deliver = body.indexOf('uses: actions/upload-artifact@');
    const finish = body.indexOf('approval.mjs finish');
    expect(gate).toBeGreaterThan(0);
    expect(issue).toBeGreaterThan(gate);
    expect(deliver).toBeGreaterThan(issue);
    expect(finish).toBeGreaterThan(deliver);
    for (const step of body.split('      - name: ')) {
      if (/approval\.mjs|uses: actions\/upload-artifact@/.test(step)) {
        expect(step).toContain("if: needs.validate-candidate.outputs.auth_mode == 'bootstrap'");
      }
      if (step.includes('node scripts/publish-release.mjs')) {
        expect(step).toContain("if: needs.validate-candidate.outputs.auth_mode == 'oidc'");
        expect(step).toContain('NDARX_PUBLISH_AUTH_MODE: oidc');
      }
    }
    expect(readFileSync('.github/workflows/release.yml', 'utf8')).not.toContain('approval.mjs');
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
