import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import { REGRESSION_CASES, summarizeRegressionRounds } from './regression-policy.mjs';

const RUNNER = fileURLToPath(new URL('./regression.mjs', import.meta.url));

function run(...args) {
  return spawnSync(process.execPath, [RUNNER, ...args], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    encoding: 'utf8',
    windowsHide: true,
  });
}

test('regression CLI help is available without a build or comparison dependencies', () => {
  const result = run('--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: node benchmarks\/regression\.mjs/);
});

test('regression CLI rejects save and gate mode before loading artifacts', () => {
  const result = run('--save', '--gate');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--save cannot be combined with --gate/);
});

test('regression CLI treats an explicit relative baseline as the save target', () => {
  const result = run('--help', '--save', '--baseline', 'benchmarks/baseline.json');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage: node benchmarks\/regression\.mjs/);
});

test('regression CLI rejects unsafe thread counts before loading artifacts', () => {
  const result = run('--threads', '9007199254740992');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /invalid --threads value/);
});

test('regression CLI rejects vacuous thresholds and insufficient samples', () => {
  for (const args of [['--threshold', '100'], ['--samples', '1'], ['--rsd-threshold', '-1'], ['--gate-baseline-count', '1']]) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Invalid benchmark arguments/);
  }
});

test('offline candidate comparison cannot be mistaken for a save or gate execution', () => {
  for (const mode of ['--save', '--gate']) {
    const result = run('--candidate', 'candidate.json', mode);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /offline diagnostic/);
  }
  for (const args of [['--samples', '3'], ['--threads', '2'], ['--gate-baseline-count', '3']]) {
    const result = run('--candidate', 'candidate.json', ...args);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /uses saved measurement settings/);
  }
});

test('real offline CLI returns pass, regression, and invalid/unstable exits without timing kernels', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-regression-cli-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const source = 'a'.repeat(40);
  const rounds = Array.from({ length: 3 }, () => ({ opsPerSec: 100, meanMs: 10 }));
  const saved = {
    schemaVersion: 2, observationId: randomUUID(), samples: 3,
    environment: {
      suite: 'ndarx-regression-v2', platform: 'linux', arch: 'x64', os: 'test',
      cpuModel: 'test CPU', node: 'v24', v8: 'test', napi: '10', tier: 'native',
      rustc: 'test', rustHost: 'test', rustFlags: 'none', targetFeatures: 'test',
      logicalCpuCount: 8, totalMemoryBytes: 1024,
      threadEnvironment: Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map((key) => [key, '1'])),
      policy: { samples: 3, rawRounds: true },
      sourceRevision: source, nativeBuildIdentity: source, javascriptBuildIdentity: source,
      worktreeDirty: false, sourceArtifactMatch: true, bindingMatchesJavaScript: true,
    },
    results: Object.fromEntries(Object.entries(REGRESSION_CASES).map(([name, family]) => [name, {
      family, ndarx: { ...summarizeRegressionRounds(rounds), rounds: structuredClone(rounds) },
    }])),
  };
  const baselinePath = join(directory, 'baseline.json');
  const candidatePath = join(directory, 'candidate.json');
  writeFileSync(baselinePath, JSON.stringify(saved));
  for (const [throughput, expected] of [[100, 0], [80, 1], [0, 2]]) {
    const candidate = structuredClone(saved);
    candidate.observationId = randomUUID();
    for (const { ndarx } of Object.values(candidate.results)) {
      ndarx.opsPerSec = throughput;
      ndarx.meanMs = throughput === 0 ? 10 : 1000 / throughput;
      ndarx.rounds = ndarx.rounds.map(() => ({ opsPerSec: throughput, meanMs: ndarx.meanMs }));
    }
    writeFileSync(candidatePath, JSON.stringify(candidate));
    const result = run('--candidate', candidatePath, '--baseline', baselinePath);
    assert.equal(result.status, expected, result.stdout + result.stderr);
    assert.doesNotMatch(result.stdout, /Running add_1M/);
  }
  const noisy = structuredClone(saved);
  noisy.observationId = randomUUID();
  const noisyRounds = [10, 100, 1000].map((opsPerSec) => ({ opsPerSec, meanMs: 1000 / opsPerSec }));
  noisy.results.add_1M.ndarx = { ...summarizeRegressionRounds(noisyRounds), rounds: noisyRounds };
  writeFileSync(candidatePath, JSON.stringify(noisy));
  const unstable = run('--candidate', candidatePath, '--baseline', baselinePath);
  assert.equal(unstable.status, 2, unstable.stdout + unstable.stderr);
  assert.match(unstable.stderr, /within-run RSD/);
});
