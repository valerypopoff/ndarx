import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { requiredBackendsFixture, rewriteBackendWasm } from '../tests/support/protected-required-backends-fixture.mjs';
import { rewriteComparison } from '../tests/support/protected-required-scopes-fixture.mjs';
import { bindMemoryReview, mutateMemoryJson } from '../tests/support/protected-memory-fixture.mjs';
import { hash, protectedEvidenceDigest } from '../benchmarks/protected-evidence-common.mjs';
import { PROTECTED_BASELINE_SET_SCOPE, MAX_BASELINE_SET_TOTAL_BYTES, main,
  parseProtectedBaselineSetArgs, readProtectedBaselineSet, validateProtectedBaselineSet } from './protected-gate-inputs.mjs';

const bytesFor = (value) => Buffer.from(`${JSON.stringify(value)}\n`);
const descriptor = (file, bytes) => ({ file, sha256: hash(bytes), sizeBytes: bytes.length });
const repository = 'fixture-owner/ndarx';
const cli = fileURLToPath(new URL('./protected-gate-inputs.mjs', import.meta.url));

async function setup(t, { flavors = ['scalar'], changeInput, changeRecord } = {}) {
  const input = requiredBackendsFixture({ flavors });
  changeInput?.(input);
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'ndarx-baseline-set-')));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const root = join(temporary, 'evidence');
  await mkdir(root);
  const record = { schemaVersion: 1, scope: PROTECTED_BASELINE_SET_SCOPE, repository,
    backendPolicy: descriptor('required-backends.json', input.policyBytes), baselines: [] };
  await writeFile(join(root, record.backendPolicy.file), input.policyBytes);
  for (const [index, entry] of input.entries.entries()) {
    const directory = `scope-${index + 1}`;
    const baseline = entry.baseline;
    for (const [file, bytes] of baseline.files) {
      await mkdir(dirname(join(root, directory, file)), { recursive: true });
      await writeFile(join(root, directory, file), bytes);
    }
    const envelope = bytesFor(baseline.envelope);
    const file = `${directory}/envelope.json`;
    await writeFile(join(root, file), envelope);
    record.baselines.push({ scope: entry.scope, ...(entry.flavor ? { flavor: entry.flavor } : {}), envelope: descriptor(file, envelope) });
  }
  changeRecord?.(record);
  const path = join(root, 'baseline-set.json');
  const save = async () => {
    const bytes = bytesFor(record); await writeFile(path, bytes);
    return { path, sha256: hash(bytes), repository };
  };
  return { root, temporary, input, record, save, options: await save() };
}

test('full original baseline inventory passes without granting review or performance authority', async (t) => {
  for (const flavors of [['simd'], ['scalar', 'simd', 'relaxed-simd']]) {
    const fixture = await setup(t, { flavors });
    const input = await readProtectedBaselineSet(fixture.options);
    assert.equal(input.baselines.length, 2 + flavors.length);
    assert.equal(input.document.sha256, fixture.options.sha256);
    assert.equal(input.acceptanceEstablished, false);
    assert.deepEqual(input.authority, { baselineReviewAuthorized: false, workflowAuthenticated: false, physicalHostControlEstablished: false });
    assert.deepEqual(input.policy.requiredWasmFlavors, flavors);
    assert.ok(input.totalBytes > 0 && input.totalBytes < MAX_BASELINE_SET_TOTAL_BYTES);
    assert.ok(input.baselines.every((entry) => entry.input.envelope.role === 'baseline' && entry.verified.reports.length >= 3));
    const fresh = await input.revalidate();
    assert.notEqual(fresh, input);
    assert.deepEqual(fresh.document, input.document);
  }
});

test('externally pinned digest/repository and strict UTF-8/schema are mandatory', async (t) => {
  const fixture = await setup(t);
  for (const changes of [{ sha256: 'f'.repeat(64) }, { sha256: 'F'.repeat(64) }, { repository: 'other/repository' },
    { repository: '' }, { trusted: true }, { path: `${fixture.options.path}\0` }]) {
    await assert.rejects(readProtectedBaselineSet({ ...fixture.options, ...changes }));
  }
  for (const content of [Buffer.from([0xff]), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytesFor(fixture.record)]),
    bytesFor({ ...fixture.record, schemaVersion: 2 }), bytesFor({ ...fixture.record, authorized: true })]) {
    await writeFile(fixture.options.path, content);
    await assert.rejects(readProtectedBaselineSet({ ...fixture.options, sha256: hash(content) }));
  }
});

test('baseline-set selectors require exact ordered scopes/flavors and portable non-overlapping paths', async (t) => {
  const fixture = await setup(t, { flavors: ['scalar', 'simd'] });
  for (const change of [
    (r) => r.baselines.pop(), (r) => r.baselines.push(r.baselines[0]), (r) => r.baselines.reverse(),
    (r) => { r.baselines[3].flavor = 'relaxed-simd'; }, (r) => { r.baselines[0].flavor = 'native'; },
    (r) => { r.baselines[1].scope = r.baselines[0].scope; },
    (r) => { r.baselines[0].envelope.file = '../outside.json'; },
    (r) => { r.baselines[0].envelope.file = 'scope-1/[glob].json'; },
    (r) => { r.baselines[0].envelope.file = 'scope-1\\envelope.json'; },
    (r) => { r.baselines[0].envelope.file = 'NUL/envelope.json'; },
    (r) => { r.baselines[0].envelope.file = 'envelope.json'; },
    (r) => { r.baselines[1].envelope.file = 'SCOPE-1/other.json'; },
    (r) => { r.baselines[1].envelope.file = 'scope-1/nested/envelope.json'; },
    (r) => { r.backendPolicy.file = 'scope-1/policy.json'; },
  ]) {
    const record = structuredClone(fixture.record); change(record);
    assert.throws(() => validateProtectedBaselineSet(record, fixture.input.policy, repository));
  }
});

test('coherently indexed candidate envelopes, wrong flavors and modified policy cannot be baselines', async (t) => {
  for (const [index, change] of [
    [0, (envelope) => { envelope.role = 'candidate'; }],
    [2, (envelope) => { envelope.flavor = 'simd'; }],
  ]) {
    const fixture = await setup(t);
    change(fixture.input.entries[index].baseline.envelope);
    const envelope = bytesFor(fixture.input.entries[index].baseline.envelope);
    const ref = fixture.record.baselines[index].envelope;
    await writeFile(join(fixture.root, ref.file), envelope);
    fixture.record.baselines[index].envelope = descriptor(ref.file, envelope);
    await assert.rejects(readProtectedBaselineSet(await fixture.save()), /role|flavor|Wasm build files/);
  }
  const fixture = await setup(t);
  await writeFile(join(fixture.root, fixture.record.backendPolicy.file), bytesFor({ ...fixture.input.policy, requiredWasmFlavors: [] }));
  await assert.rejects(readProtectedBaselineSet(fixture.options), /size|digest/);
});

test('aggregate declared budget is rejected before absent report payloads are opened', async (t) => {
  const fixture = await setup(t);
  const entry = fixture.input.entries[1].baseline;
  // This envelope declares just under its own cap; comparison/policy/index bytes
  // make the complete set exceed the distinct aggregate cap before report reads.
  for (const observation of entry.envelope.observations.slice(0, 7)) observation.report.sizeBytes = 32 * 1024 * 1024;
  const metadata = ['workload', 'policy', 'hostProfile', 'baselineReview'].reduce((sum, key) => sum + entry.envelope[key].sizeBytes, 0);
  const remaining = 32 * 1024 * 1024 - metadata - 4096;
  entry.envelope.observations[7].report.sizeBytes = Math.floor(remaining / 2);
  entry.envelope.observations[8].report.sizeBytes = remaining - Math.floor(remaining / 2);
  const envelopeBytes = bytesFor(entry.envelope);
  const ref = fixture.record.baselines[1].envelope;
  await writeFile(join(fixture.root, ref.file), envelopeBytes);
  fixture.record.baselines[1].envelope = descriptor(ref.file, envelopeBytes);
  await rm(join(fixture.root, 'scope-1', 'reports'), { recursive: true });
  await assert.rejects(readProtectedBaselineSet(await fixture.save()), /total evidence exceeds 256 MiB/);
});

test('header-to-payload envelope replacement cannot bypass the preflight aggregate byte budget', async (t) => {
  for (const replacement of ['same-size', 'larger']) {
    const fixture = await setup(t);
    let hookCalls = 0;
    await assert.rejects(readProtectedBaselineSet(fixture.options, { async beforeEvidenceRead() {
      hookCalls += 1;
      const path = join(fixture.root, fixture.record.baselines[0].envelope.file);
      const original = await readFile(path, 'utf8');
      const changed = replacement === 'same-size'
        ? original.replace('"role":"baseline"', '"role":"replaced"') : `${original} `;
      assert.notEqual(changed, original);
      await writeFile(path, changed);
      // The final expected-envelope check must happen before even an inventory
      // walk could notice this missing report, not after allocating report bytes.
      await rm(join(fixture.root, 'scope-1', 'reports', '1.json'));
    } }), replacement === 'same-size' ? /expected envelope digest mismatch/ : /evidence byte size mismatch/);
    assert.equal(hookCalls, 1);
  }
});

test('dedicated set inventory rejects extra files, directories, missing inputs and junctions', async (t) => {
  for (const kind of ['file', 'directory', 'missing', 'junction']) {
    const fixture = await setup(t);
    if (kind === 'file') await writeFile(join(fixture.root, 'old-pass.json'), '{}');
    if (kind === 'directory') await mkdir(join(fixture.root, 'unlisted-flavor'));
    if (kind === 'missing') await rm(join(fixture.root, 'scope-1', 'reports', '1.json'));
    if (kind === 'junction') {
      const target = join(fixture.temporary, 'foreign'); await mkdir(target);
      await symlink(target, join(fixture.root, 'foreign-link'), process.platform === 'win32' ? 'junction' : 'dir');
    }
    await assert.rejects(readProtectedBaselineSet(fixture.options), /unexpected|inventory|links|missing/);
  }
});

test('revalidation pins original bytes despite caller mutation and rejects late evidence/marker changes', async (t) => {
  for (const kind of ['record', 'policy', 'report', 'marker', 'extra']) {
    const fixture = await setup(t);
    const input = await readProtectedBaselineSet(fixture.options);
    input.record.repository = 'forged/repository'; input.policy.requiredWasmFlavors.length = 0;
    const intact = await input.revalidate();
    assert.equal(intact.record.repository, repository);
    assert.deepEqual(intact.policy.requiredWasmFlavors, ['scalar']);
    const report = join(fixture.root, 'scope-1', 'reports', '1.json');
    if (kind === 'record') await writeFile(fixture.options.path, bytesFor({ ...fixture.record, repository: 'changed/repository' }));
    if (kind === 'policy') await writeFile(join(fixture.root, fixture.record.backendPolicy.file), '{}');
    if (kind === 'report') await writeFile(report, '{}');
    if (kind === 'marker') await writeFile(`${report}.in-progress.json`, '{}');
    if (kind === 'extra') await writeFile(join(fixture.root, 'new-file.json'), '{}');
    await assert.rejects(input.revalidate());
  }
});

test('scope-owned stability/budgets and prospective host compatibility fail before collection', async (t) => {
  const unstable = await setup(t, { changeInput(input) {
    rewriteComparison(input.comparison, ['baseline'], (report, _role, index) => {
      for (const row of report.cases) for (const measurement of row.measurements) if (measurement.library === 'ndarx') {
        const hz = [80, 100, 120][index];
        measurement.statistics = { ...measurement.statistics, roundHz: Array(12).fill(hz), medianHz: hz, medianNs: 1e9 / hz, madPercent: 0 };
      }
    });
  } });
  await assert.rejects(readProtectedBaselineSet(unstable.options), /MAD/);
  const overBudget = await setup(t, { changeInput(input) {
    mutateMemoryJson(input.memory, 'baseline', 'policy', (policy) => { policy.budgets.maxSampledPeakRssBytes = 99; });
  } });
  await assert.rejects(readProtectedBaselineSet(overBudget.options), /budget/);
  const incompatible = await setup(t, { changeInput(input) {
    rewriteBackendWasm(input.wasm.get('scalar'), ['baseline'], (report) => {
      report.environment.cpuModel = 'different baseline CPU';
      for (const sample of report.samples) for (const tier of ['native', 'wasm']) sample[tier].environment.cpuModel = report.environment.cpuModel;
    });
  } });
  await assert.rejects(readProtectedBaselineSet(incompatible.options), /host environment cpuModel/);
});

test('cross-scope observation reuse rejects a set whose scopes separately validate', async (t) => {
  const fixture = await setup(t, { changeInput(input) {
    input.memory.baseline.envelope.observations[0].id = input.comparison.baseline.envelope.observations[0].id;
    bindMemoryReview(input.memory);
  } });
  await assert.rejects(readProtectedBaselineSet(fixture.options), /distinct observation UUIDs/);
});

test('independent scope review identities do not become an authorization shortcut', async (t) => {
  const fixture = await setup(t, { changeInput(input) {
    for (const [index, entry] of input.entries.entries()) {
      const baseline = entry.baseline, ref = baseline.envelope.baselineReview;
      const review = JSON.parse(baseline.files.get(ref.file));
      review.id = `separate-review-${index}`; review.reviewer = `separate-reviewer-${index}`;
      review.evidenceSha256 = protectedEvidenceDigest(baseline.envelope);
      const bytes = bytesFor(review); baseline.files.set(ref.file, bytes);
      baseline.envelope.baselineReview = descriptor(ref.file, bytes);
    }
  } });
  const input = await readProtectedBaselineSet(fixture.options);
  assert.equal(new Set(input.baselines.map((entry) => entry.verified.review.id)).size, 3);
  assert.equal(input.authority.baselineReviewAuthorized, false);
});

test('CLI is read-only, exposes no bypass, and uses the same preflight as its module API', async (t) => {
  const forbidden = () => assert.fail('help loaded evidence');
  await main(['--help'], { read: forbidden, log() {} });
  for (const args of [[], ['constructor', 'x'], ['--help', '--repository', repository], ['--baseline-set'],
    ['--baseline-set', 'a', '--baseline-set', 'b'], ['--baseline-set', 'a', '--baseline-set-sha256', 'b', '--repository', repository, '--accept']]) {
    assert.throws(() => parseProtectedBaselineSetArgs(args));
  }
  const fixture = await setup(t);
  const before = await readdir(fixture.root, { recursive: true });
  const args = ['--baseline-set', fixture.options.path, '--baseline-set-sha256', fixture.options.sha256, '--repository', repository];
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', windowsHide: true, timeout: 30_000, maxBuffer: 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, 'preflight-pass'); assert.equal(report.acceptanceEstablished, false);
  assert.equal(report.baselines.length, 3);
  const rejectedArgs = [...args]; rejectedArgs[3] = 'f'.repeat(64);
  const rejected = spawnSync(process.execPath, [cli, ...rejectedArgs], { encoding: 'utf8', windowsHide: true, timeout: 30_000, maxBuffer: 1024 * 1024 });
  assert.equal(rejected.status, 2, rejected.stderr);
  assert.match(rejected.stderr, /original baseline-set digest/);
  assert.equal(rejected.stdout, '');
  assert.deepEqual(await readdir(fixture.root, { recursive: true }), before);
  assert.equal(hash(await readFile(fixture.options.path)), fixture.options.sha256);
});
