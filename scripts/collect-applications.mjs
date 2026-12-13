// Run outside promotion, against the already verified A4 directory. Never
// invoke consumer or submitted code in a credential-bearing publish job.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { cpus, release } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectRuntimeEnvironment } from './assert-runtime-environment.mjs';
import { assertCleanCompiledJavaScriptBuildIdentity, sha256File,
  snapshotRegularFiles } from './artifact-provenance.mjs';
import { currentPlatformTarget, nativeBinaryName } from './package-contract.mjs';
import { prepareLocalConsumer } from '../examples/preview-consumer/prepare-local.mjs';
import { resolveNpmCli, run } from './packed-consumer.mjs';
import { digest, fixtures, key, profile } from '../tests/support/application-cases.mjs';
import { checkRelay } from '../tests/support/blind/review.mjs';
import { ordinaryCases, replayOrdinary } from './application-controls.mjs';
import { csvHash, examples, hasApps, hasControls, installs, isBlindHost, planFor,
  runBinding, selectedArchives, sha, verifyRuns, windows } from './application-evidence.mjs';
import { checkCandidateSource, loadCandidate } from './application-promotion.mjs';

const root = process.cwd();
const support = join(root, 'tests/support');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const save = (path, value) => writeFileSync(path, JSON.stringify(value) + '\n', { flag: 'wx' });
const now = () => new Date().toISOString();
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
  !/^(NODE_PATH|NODE_OPTIONS|NDARX_FORCE_WASM|NODE_TEST_CONTEXT)$/i.test(k)));

function host() {
  const platform = inspectRuntimeEnvironment();
  const windowsInfo = platform.target === windows ? {
    build: Number(release().split('.')[2]),
    productType: Number(execFileSync('powershell.exe', ['-NoProfile', '-Command',
      '(Get-CimInstance Win32_OperatingSystem).ProductType'], { encoding: 'utf8', windowsHide: true })),
  } : {};
  return { ...platform, ...windowsInfo, arch: process.arch, cpu: cpus()[0].model,
    executable: sha256File(process.execPath),
    npm: run(process.execPath, [resolveNpmCli(), '--version'], { env, capture: true }).trim() };
}

function portable(r, cwd, label) {
  const entry = 'node_modules/ndarx/dist/index.js';
  const installed = join(cwd, entry);
  const fix = t => {
    assert.equal(fileURLToPath(t.packageEntry), installed);
    t.packageEntry = entry;
  };
  if (label.startsWith('T-')) {
    for (const { result } of r.iterations) for (const part of ['small', 'series']) fix(result[part].runtime);
  } else if (label.startsWith('csv-')) fix(r.runtime);
  else if (label.endsWith('-soak')) {
    assert.equal(r.runtime.packageEntry, label === 'installed-soak' ? installed : join(root, 'dist/index.js'));
    r.runtime.packageEntry = label === 'installed-soak' ? entry : 'dist/index.js';
  } else if (label.startsWith('export-')) {
    delete r.identity.packageRoot;
    delete r.identity.nativePath;
  }
  return r;
}

function record(label, command, started, finished, stdout, raw, stderr = '') {
  return { label, command, started, finished, stdout, rawSha256: sha(raw), stderr, exit: 0, signal: null };
}

export function collectExamples(cwd, output) {
  const rows = [];
  function execute(label, args, parse = s => s, command = args.join(' ')) {
    const started = now();
    const stdout = run(process.execPath, args, { cwd, env, capture: true, timeout: profile.deadlineMs });
    writeFileSync(join(output, label + '.log'), stdout, { flag: 'wx' });
    rows.push(record(label, command, started, now(), parse(stdout), stdout));
  }
  execute('cjs', ['-e', "console.log(JSON.stringify(require('ndarx').showRuntime()))"], JSON.parse);
  execute('esm', ['--input-type=module', '-e', "import * as n from 'ndarx';console.log(JSON.stringify(n.showRuntime()))"], JSON.parse);
  const types = ['--strict', '--noEmit', '--target', 'ES2022', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', 'typecheck.mts'];
  execute('strict-types', [join(root, 'node_modules/typescript/bin/tsc'), ...types], undefined, 'tsc ' + types.join(' '));
  for (const name of [...examples, 'preprocess-contract']) copyFileSync(join(root, 'examples', name + '.mjs'), join(cwd, name + '.mjs'));
  for (const name of examples) execute(name, [name + '.mjs']);
  for (const [name, path] of [['example-tests', 'analyze.test.mjs'], ['batch-tests', 'batch-preprocessing/client.test.mjs'],
    ['financial-tests', 'financial-time-series/rolling.test.mjs']]) {
    execute(name, ['--test', '--test-reporter=tap', path], s =>
      Object.fromEntries([...s.matchAll(/^# (tests|pass|fail|skipped|cancelled|todo) (\d+)$/gm)].map(m => [m[1], Number(m[2])])));
  }
  return rows;
}

export function collectApps(cwd, output, tier) {
  return profile.tasks.map(task => {
    const label = key(task);
    const path = join(output, label + '.input.json');
    save(path, fixtures(task.task));
    const args = [join(support, 'application-exercise.mjs'), task.task, task.dtype, tier, path];
    const started = now();
    const stdout = run(process.execPath, args, { cwd, env, capture: true, timeout: profile.deadlineMs });
    writeFileSync(join(output, label + '.log'), stdout, { flag: 'wx' });
    return record(label, ['application-exercise.mjs', ...args.slice(1,4)].join(' '),
      started, now(), portable(JSON.parse(stdout), cwd, label), stdout);
  });
}

function controls(spec, base, receipt, csv, candidate) {
  assert.equal(sha256File(csv), csvHash);
  const cwd = receipt.consumer;
  const output = join(base, 'ordinary');
  run(process.execPath, [join(support, 'application-controls.mjs'), base, csv, output, '--include-native-controls'], { env, timeout: 1800000 });
  const closure = candidate.record.buildIdentity.javascriptClosures.stable;
  const binding = candidate.platformNativeArtifacts.get(windows).sha256;
  const identity = { closure, binding, runtime: receipt.runtime };
  return ordinaryCases(spec.major).map(label => {
    let row;
    if (label === 'retained-checkout-soak' || /-[23]$/.test(label)) {
      const checkout = label === 'retained-checkout-soak';
      if (checkout) {
        assert.equal(sha256File(join(root, nativeBinaryName(windows))), binding);
        const clean = assertCleanCompiledJavaScriptBuildIdentity(root);
        assert.equal(clean.sourceRevision, candidate.record.sourceRevision);
        assert.deepEqual(json(clean.path), candidate.record.buildIdentity);
      }
      const args = checkout ? [join(support, 'native-memory-child.mjs'), 'soak'] :
        label.startsWith('csv-') ? ['run-worker.mjs', csv, '10', 'native', '--dtype', label.split('-')[1]] :
        [join(support, 'native-export-soak.mjs'), receipt.packageRoot, 'c'];
      const started = now();
      const stdout = run(process.execPath, args, { cwd: checkout ? root : cwd, env, capture: true, timeout: 320000 });
      writeFileSync(join(output, label + '.log'), stdout, { flag: 'wx' });
      row = record(label, label, started, now(), portable(JSON.parse(stdout), cwd, label), stdout);
    } else {
      const path = join(output, label);
      const exit = json(path + '.exit.json');
      assert.equal(exit.exit, 0);
      assert.equal(exit.signal, null);
      assert.equal(exit.error, undefined);
      row = record(label, label, exit.started, exit.finished, portable(json(path + '.json'), cwd, label),
        readFileSync(path + '.json'), readFileSync(path + '.stderr', 'utf8'));
    }
    replayOrdinary(label, row.stdout, identity);
    return row;
  }).sort((a,b) => a.started.localeCompare(b.started));
}

function blindBundle(directory, log, spec, plan) {
  const get = name => json(join(directory, name + '.json'));
  run(process.execPath, [join(support, 'blind/run.mjs'), 'verify', directory], { env });
  const result = get('result');
  assert.equal(result.role, spec.tier);
  const { verified, node, nodeSha256 } = get('private');
  assert.equal(node, process.version);
  assert.equal(nodeSha256, sha256File(process.execPath));
  assert.equal(verified.binding, digest(plan));
  const { status, signal, elapsedMs, stdout, stderr } = get('observed');
  const plain = get('plain');
  const events = stderr.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(events[0].path, join(resolve(directory), 'fresh/consumer/node_modules/ndarx/dist/index.js'));
  events[0].path = 'node_modules/ndarx/dist/index.js';
  const count = readdirSync(directory).filter(f => f.startsWith('action-')).length;
  const access = json(log);
  const actions = Array.from({ length: count }, (_, i) => get('action-' + (i + 1)));
  checkRelay(access, actions, result.session.public);
  return { binding: verified.binding, started: new Date(result.session.started).toISOString(),
    submitted: new Date(result.submission.at).toISOString(), finished: now(), packet: result.session.public,
    submission: result.submission.sha256, access, actions,
    trial: get('trial/identity'), fresh: get('fresh/identity'),
    plain: { status: plain.status, signal: plain.signal, elapsedMs: plain.elapsedMs, answers: JSON.parse(plain.stdout) },
    observed: { status, signal, elapsedMs, answers: JSON.parse(stdout), events } };
}

async function main([mode, dir, workspace, input, ...extra]) {
  assert.ok(!extra.length && dir && workspace && ['collect','blind'].includes(mode));
  const candidate = await loadCandidate();
  const plan = json(join(dir, 'plan.json'));
  const check = () => {
    checkCandidateSource(plan.revision);
    assert.deepEqual(plan, planFor(candidate, plan.frozenAt, plan.seeds));
  };
  check();
  const specs = installs.filter(s => s.target === currentPlatformTarget() && s.major === Number(process.versions.node.split('.')[0]));
  assert.ok(specs.length, 'unsupported A5 host');
  if (mode === 'blind') {
    const spec = specs.find(isBlindHost);
    assert.ok(spec && input, 'expected matching blind session and access log');
    const report = blindBundle(workspace, input, spec, plan);
    save(join(dir, 'blind-' + spec.tier + '.json'), report);
    return;
  }
  mkdirSync(workspace);
  for (const spec of specs) {
    const name = spec.id.replaceAll('/', '-');
    const base = resolve(workspace, name);
    const archives = selectedArchives(plan, spec);
    const [main, native] = Object.keys(archives).map(f => join(candidate.stagingDirectory, f));
    const receipt = await prepareLocalConsumer({ destination: base, 'root-archive': main, 'native-archive': native });
    assert.equal(receipt.runtime.package.buildIdentity, plan.revision);
    for (const a of receipt.archives) assert.equal(a.sha256, archives[a.path.split(/[\\/]/).at(-1)]);
    const cwd = receipt.consumer;
    const output = join(base, 'runs');
    mkdirSync(output);
    const installation = { runtime: receipt.runtime, files: receipt.runtimeFiles, lock: sha256File(join(cwd, 'package-lock.json')) };
    const group = { id: spec.id, binding: digest(plan), host: host(), installation, archives,
      runs: collectExamples(cwd, output) };
    if (hasApps(spec)) group.runs.push(...collectApps(cwd, output, spec.tier));
    if (hasControls(spec)) group.runs.push(...controls(spec, base, receipt, resolve(input), candidate));
    const binding = runBinding(group);
    for (const run of group.runs) {
      run.binding = binding;
      run.sha256 = digest(run);
    }
    assert.deepEqual(Object.fromEntries(snapshotRegularFiles(cwd, Object.keys(receipt.runtimeFiles))), receipt.runtimeFiles);
    check();
    verifyRuns(group, spec, plan, candidate, Date.now());
    save(join(dir, name + '.json'), group);
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
