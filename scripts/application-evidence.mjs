// A5 verifies data only. Never import or execute a submission from the report.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { javascriptClosureMetadata } from './artifact-provenance.mjs';
import { assertRuntimeEnvironment } from './assert-runtime-environment.mjs';
import { nativeBinaryName } from './package-contract.mjs';
import { consumerSources } from './packed-consumer.mjs';
import { ordinaryCases, replayOrdinary } from './application-controls.mjs';
import { digest, fixtures, key, profile } from '../tests/support/application-cases.mjs';
import { grade } from '../tests/support/application-reference.mjs';
import { grade as gradeBlind } from '../tests/support/blind/grade.mjs';
import { parseInstall } from '../tests/support/blind/install.mjs';
import { checkAccess } from '../tests/support/blind/review.mjs';
import { holdout, instructions, profile as blind, publicJobs } from '../tests/support/blind/tasks.mjs';

export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hash = value => assert.match(value, /^[0-9a-f]{64}$/);
const fields = (object, names) => assert.deepEqual(Object.keys(object).sort(), names.split(' ').sort());
const text = value => assert.ok(typeof value === 'string' && value.trim().length > 0);
const date = value => {
  assert.equal(new Date(value).toISOString(), value);
  return Date.parse(value);
};
const source = path => readFileSync(resolve(import.meta.dirname, '..', path), 'utf8').replaceAll('\r\n', '\n');
const entry = 'node_modules/ndarx/dist/index.js';
export const windows = 'win32-x64-msvc';
export const linux = 'linux-x64-gnu';
export const installs = [
  [windows, 22, 'native'], [windows, 22, 'wasm'], [windows, 24, 'native'],
  [linux, 24, 'native'], [linux, 24, 'wasm'],
].map(([target, major, tier]) => ({ target, major, tier, id: [target, major, tier].join('/') }));

export const examples = ['preprocess', 'preprocess-worker', 'interop', 'matrix'];
export const csvHash = '2113857c329ae4cd5cbad2781284f02d344ecf7c7d11af4b4bf121985adf638e';
export const isBlindHost = s => s.target === windows ? s.major === 22 && s.tier === 'native' : s.tier === 'wasm';
export const hasApps = s => s.target !== windows || s.major === 22;
export const hasControls = s => s.target === windows && s.tier === 'native';

export function planFor(candidate, frozenAt, seeds) {
  const { record } = candidate;
  assert.equal(record.schemaVersion, 2);
  assert.equal(record.archives.length, 8);
  const paths = [...Object.values(consumerSources), ...examples.concat('preprocess-contract').map(n => 'examples/' + n + '.mjs'),
    'docs/api-reference.md', 'docs/getting-started.md', 'package-lock.json', 'examples/preview-consumer/prepare-local.mjs',
    ...['application-cases', 'application-reference', 'application-process', 'application-exercise',
      'application-controls', 'native-memory-child', 'native-memory-soak', 'native-export-soak',
      'blind/run', 'blind/install', 'blind/observe', 'blind/grade', 'blind/tasks', 'blind/review']
      .map(n => 'tests/support/' + n + (n === 'blind/observe' ? '.cjs' : '.mjs')),
    ...['application-evidence', 'application-controls', 'collect-applications', 'packed-consumer',
      'application-promotion'].map(n => 'scripts/' + n + '.mjs')];
  fields(seeds, 'native wasm');
  for (const seed of Object.values(seeds)) assert.ok(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32);
  assert.notEqual(seeds.native, seeds.wasm);
  assert.ok(date(frozenAt) >= date(record.createdAt) && date(frozenAt) < date(record.expiresAt), 'freeze outside A4 lifetime');
  return {
    schema: 'ndarx-a5-v1', frozenAt, seeds, recordSha256: candidate.recordSha256,
    repository: record.repository, workflow: record.workflow, revision: record.sourceRevision,
    tag: 'v' + record.package.version, manifest: record.manifest.sha256, observations: record.observations.manifest.sha256,
    expiresAt: record.expiresAt, archives: record.archives, profile, blind, csvHash,
    source: Object.fromEntries(paths.map(p => [p, sha(source(p))])),
    inputs: Object.fromEntries(['T', 'B', 'F'].map(t => [t, digest(fixtures(t))])),
    hidden: Object.fromEntries(blind.roles.map(role => [role, digest(holdout(role, seeds[role]))])),
  };
}

export function selectedArchives(plan, spec) {
  const names = ['ndarx', ...(spec.tier === 'native' ? ['ndarx-' + spec.target] : [])];
  const files = names.map(name => plan.archives.find(a => a.name === name));
  return Object.fromEntries(files.map(f => [f.file, f.sha256]));
}

export function packetFor(plan, spec, node) {
  const allowed = Object.fromEntries(Object.entries(selectedArchives(plan, spec)).map(([f, v]) => ['../archives/' + f, v]));
  const guide = source('docs/getting-started.md');
  const start = guide.indexOf('For a native exercise,');
  const end = guide.indexOf('When the maintainer provides', start);
  assert.ok(start > 0 && end > start);
  const os = spec.target === linux ? 'Linux' : 'Windows';
  return [instructions(spec.tier).replace('Windows x64', os + ' x64'), node, 'Allowed files and verified SHA-256',
    JSON.stringify(allowed), 'Public trial input', JSON.stringify(publicJobs(spec.tier)),
    'Getting started (archive installation excerpt)', guide.slice(start, end), source('docs/api-reference.md')].join('\n\n');
}

function checkInstallation(candidate, spec, installation) {
  const { target, major, tier } = spec;
  const { runtime, files, lock } = installation;
  hash(lock);
  const { record, rootRuntimeArtifacts, platformNativeArtifacts } = candidate;
  assert.deepEqual(runtime.package, { ...record.package, buildIdentity: record.sourceRevision });
  assert.equal(runtime.platform.target, target);
  assert.equal(runtime.platform.arch, 'x64');
  assert.equal(runtime.platform.os, target === windows ? 'win32' : 'linux');
  assert.match(runtime.runtime.node, /^v(22|24)\.\d+\.\d+$/);
  assert.equal(Number(runtime.runtime.node.split('.')[0].slice(1)), major);
  assert.equal(runtime.backend.tier, tier);
  const expected = ['package.json'];
  const flavor = runtime.backend.wasmFlavor;
  const binding = 'node_modules/ndarx-' + target + '/' + nativeBinaryName(target);
  if (tier === 'native') {
    assert.equal(flavor, null);
    assert.equal(runtime.backend.nativeFallbackReason, null);
    assert.equal(runtime.platform.package, 'ndarx-' + target);
    assert.deepEqual(files[binding], platformNativeArtifacts.get(target));
    expected.push('index.js');
  } else {
    assert.equal(runtime.platform.package, null);
    assert.equal(runtime.backend.nativeFallbackReason, 'native-package-missing');
    assert.ok(['scalar', 'simd', 'relaxed-simd'].includes(flavor));
    const base = 'wasm-dist/ndarx_wasm' + (flavor === 'scalar' ? '' : '_' + flavor.replace('-', '_'));
    expected.push(base + '.js', base + '_bg.wasm');
  }
  const js = [];
  for (const [path, artifact] of Object.entries(files)) {
    if (tier === 'native' && path === binding) continue;
    assert.ok(path.startsWith('node_modules/ndarx/'));
    const name = path.slice('node_modules/ndarx/'.length);
    assert.deepEqual(artifact, rootRuntimeArtifacts.get(name), 'file differs from retained archive: ' + name);
    if (name.startsWith('dist/') && name.endsWith('.js')) js.push({ ...artifact, relativePath: name.slice(5) });
    else assert.ok(expected.includes(name), 'unexpected runtime file');
  }
  for (const name of [...expected, 'dist/index.js']) assert.ok(files['node_modules/ndarx/' + name]);
  const closure = javascriptClosureMetadata(null, js.sort((a,b) => a.relativePath.localeCompare(b.relativePath)));
  assert.deepEqual(closure, record.buildIdentity.javascriptClosures.stable);
  return { runtime, closure, binding: files[binding]?.sha256 };
}

function checkHost(spec, host) {
  text(host.cpu);
  hash(host.executable);
  assert.match(host.npm, /^\d+\.\d+\.\d+$/);
  assert.equal(host.target, spec.target);
  assert.equal(host.arch, 'x64');
  if (spec.target === windows) {
    assert.equal(host.productType, 1, 'Windows client required');
    assert.ok(Number.isSafeInteger(host.build) && host.build >= 26100);
    assert.equal(host.libc, null);
  } else {
    assertRuntimeEnvironment(host, { target: linux, floor: { distroId: 'debian', distroVersionPrefix: '12',
      libcFamily: 'glibc', libcVersionPrefix: '2.36' } });
  }
}

export function expectedRuns(spec) {
  return ['cjs', 'esm', 'strict-types', ...examples, 'example-tests', 'batch-tests', 'financial-tests',
    ...(hasApps(spec) ? profile.tasks.map(key) : []),
    ...(hasControls(spec) ? ordinaryCases(spec.major) : [])];
}

export function runBinding({ binding, id, host, installation, archives }) {
  return digest({ binding, id, host, installation, archives });
}

function execution(run, start, end, timeout, binding) {
  fields(run, 'label command started finished exit signal stderr stdout rawSha256 binding sha256');
  assert.equal(run.binding, binding, 'mixed application run');
  hash(run.rawSha256);
  text(run.command);
  assert.equal(run.exit, 0);
  assert.equal(run.signal, null);
  assert.equal(typeof run.stderr, 'string');
  const a = date(run.started), b = date(run.finished);
  assert.ok(start <= a && a <= b && b <= end && b - a < timeout, 'run outside permitted window');
  const { sha256, ...body } = run;
  assert.equal(sha256, digest(body), 'run digest');
}

function appReport(row, spec, task, runtime, revision) {
  const r = row.stdout;
  assert.equal(row.command, ['application-exercise.mjs', task.task, task.dtype, spec.tier].join(' '));
  const consumer = resolve('application-consumer');
  if (task.task === 'T') {
    for (const iteration of r.iterations) for (const part of ['small', 'series']) {
      const t = iteration.result[part].runtime;
      assert.equal(t.packageEntry, entry);
      assert.equal(t.platform, runtime.platform.os);
      assert.equal(t.architecture, 'x64');
      t.packageEntry = pathToFileURL(join(consumer, entry)).href;
    }
  }
  if (task.task === 'F') for (const iteration of r.iterations) for (const part of ['small', 'series', 'near']) {
    assert.deepEqual(iteration.result[part].runtime, runtime);
  }
  return grade(r, { ...task, tier: spec.tier, node: runtime.runtime.node, flavor: runtime.backend.wasmFlavor, revision, consumer });
}

function smoke({ label, stdout }, runtime) {
  if (label === 'cjs' || label === 'esm') return assert.deepEqual(stdout, runtime);
  if (label === 'strict-types') return assert.equal(stdout, '');
  const count = { 'example-tests': 30, 'batch-tests': 44, 'financial-tests': 5 }[label];
  if (count) {
    assert.deepEqual(stdout, { tests: count, pass: count, fail: 0, skipped: 0, cancelled: 0, todo: 0 });
    return;
  }
  const backend = runtime.backend.tier === 'native' ? 'native' : 'wasm (' + runtime.backend.wasmFlavor + ')';
  const results = {
    preprocess: ['backend: ' + backend, 'column centers: [ 142.5, 13.5, 0.275 ]',
      'column scales: [ 16.77051, 2.692582, 0.055902 ]', 'standardized column means: [ 0, 0, 0 ]'],
    'preprocess-worker': ['worker projection shape: [ 4096, 2 ]', 'first projected row: [ -5.411575, -5.410842 ]'],
    matrix: ['projected: [ [ 0.5, 7 ], [ 3.5, 16 ] ]', 'column means: [ 2, 11.5 ]'],
    interop: ['buffer bytes: 32', 'roundtrip: [ [ 1.5, 2.5 ], [ 3.5, 4.5 ] ]'],
  };
  const lines = stdout.replace(/-0(?=[, ])/g, '0').split(/\r?\n/);
  for (const line of results[label]) assert.ok(lines.includes(line), 'unexpected example output: ' + label);
}

function blindResult(b, spec, plan, candidate, runtime, end) {
  const role = spec.tier;
  fields(b, 'binding started submitted finished packet submission access actions trial fresh plain observed');
  assert.equal(b.binding, digest(plan));
  const start = date(b.started), submit = date(b.submitted);
  assert.ok(start >= date(plan.frozenAt) && submit > start && submit - start <= blind.minutes * 60000);
  assert.ok(date(b.finished) >= submit && date(b.finished) <= end);
  assert.deepEqual(b.fresh, b.trial);
  checkInstallation(candidate, spec, b.fresh);
  assert.deepEqual(b.fresh.runtime, runtime);
  assert.equal(b.packet, sha(packetFor(plan, spec, runtime.runtime.node)));
  checkAccess(b.access, b.actions);
  let code;
  for (const [i, action] of b.actions.entries()) {
    const lines = [...action.lines];
    assert.ok(Number.isSafeInteger(action.at) && action.at >= (b.actions[i-1]?.at ?? start) && action.at <= submit);
    if (i === 0) parseInstall(lines.splice(0, 2), Object.keys(selectedArchives(plan, spec)));
    assert.equal(lines.shift(), i === b.actions.length - 1 ? 'SUBMIT' : 'TRY');
    if (lines.length) code = lines.join('\n') + '\n';
  }
  assert.equal(b.actions.at(-1).at, submit);
  text(code);
  assert.equal(b.submission, sha(code));
  for (const run of [b.plain, b.observed]) {
    assert.equal(run.status, 0);
    assert.equal(run.signal, null);
    assert.equal(run.error, undefined);
    assert.ok(Number.isFinite(run.elapsedMs) && run.elapsedMs > 0 && run.elapsedMs < blind.deadlineMs);
  }
  assert.deepEqual(b.plain.answers, b.observed.answers);
  const result = gradeBlind({ role, jobs: holdout(role, plan.seeds[role]), answers: b.plain.answers,
    events: b.observed.events, runtime, entry });
  assert.equal(result.rejected, 4);
  return result;
}

export function verifyRuns(group, spec, plan, candidate, end) {
  assert.equal(group.id, spec.id);
  assert.equal(group.binding, digest(plan), 'different application freeze');
  assert.deepEqual(group.archives, selectedArchives(plan, spec));
  checkHost(spec, group.host);
  const identity = checkInstallation(candidate, spec, group.installation);
  const { runtime } = identity;
  const required = expectedRuns(spec);
  assert.deepEqual(group.runs.map(r => r.label).sort(), required.sort(), 'incomplete, unexpected or duplicate runs');
  let checked = 0;
  let start = date(plan.frozenAt);
  const reports = new Set();
  const controls = [];
  const binding = runBinding(group);
  for (const row of group.runs) {
    const task = profile.tasks.find(t => key(t) === row.label);
    const ordinary = ordinaryCases(spec.major).includes(row.label);
    execution(row, start, end, ordinary ? 320000 : profile.deadlineMs, binding);
    start = date(row.finished);
    if (task) {
      const stats = appReport(structuredClone(row), spec, task, runtime, plan.revision);
      checked += stats.checked;
    } else if (ordinary) {
      assert.equal(row.command, row.label);
      const id = digest(row.stdout);
      assert.ok(!reports.has(id), 'reused ordinary run');
      reports.add(id);
      controls.push(replayOrdinary(row.label, row.stdout, identity));
    } else {
      if (row.label === 'strict-types') assert.equal(row.command,
        'tsc --strict --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext typecheck.mts');
      if (examples.includes(row.label)) assert.equal(row.command, row.label + '.mjs');
      smoke(row, runtime);
    }
  }
  return { checked, controls: controls.length };
}

export function replayGroup(group, spec, plan, candidate, end) {
  fields(group, 'id binding host installation archives runs' + (isBlindHost(spec) ? ' blind' : ''));
  const result = verifyRuns(group, spec, plan, candidate, end);
  if (isBlindHost(spec)) result.blind = blindResult(group.blind, spec, plan, candidate, group.installation.runtime, end);
  return result;
}

export function verifyApplications(report, candidate, now = Date.now()) {
  fields(report, 'plan groups review');
  const { plan, groups, review } = report;
  hash(candidate.recordSha256);
  assert.deepEqual(plan, planFor(candidate, plan.frozenAt, plan.seeds), 'A5 plan differs from approved profile or A4');
  fields(review, 'reviewer decidedAt decision issues limitations');
  text(review.reviewer);
  assert.equal(review.decision, 'approved');
  const end = date(review.decidedAt);
  assert.ok(date(plan.frozenAt) < end && end <= now && now < date(plan.expiresAt), 'expired or future A5');
  assert.ok(Array.isArray(review.issues) && Array.isArray(review.limitations));
  review.limitations.forEach(text);
  for (const issue of review.issues) {
    fields(issue, 'id severity status disposition evidence');
    text(issue.id);
    text(issue.disposition);
    hash(issue.evidence);
    assert.ok([0,1,2,3].includes(issue.severity));
    assert.ok(issue.status === 'verified' || (issue.severity > 1 && issue.status === 'deferred'), 'unresolved issue');
  }
  assert.deepEqual(groups.map(g => g.id), installs.map(s => s.id), 'expected exact A5 installation matrix');
  const results = groups.map((g, i) => replayGroup(g, installs[i], plan, candidate, end));
  const sessions = groups.filter(g => g.blind).map(g => g.blind);
  assert.notEqual(sessions[0].access.id, sessions[1].access.id);
  assert.notEqual(sessions[0].submission, sessions[1].submission);
  return results;
}
