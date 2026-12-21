// Operator-side local rehearsal. Never expose this directory or the checkout
// to an evaluator. Execute reviewed submissions only, via the text relay.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256File, snapshotRegularFiles } from '../../../scripts/artifact-provenance.mjs';
import { resolveNpmCli } from '../../../scripts/packed-consumer.mjs';
import { verifyArchives } from '../../../scripts/preview-feedback/run.mjs';
import { readInstalledRuntime, snapshotLoadedRuntime } from '../../../examples/preview-consumer/prepare-local.mjs';
import { parseInstall } from './install.mjs';
import { grade } from './grade.mjs';
import { digest } from '../application-cases.mjs';
import { installs, isBlindHost, packetFor, planFor, selectedArchives } from '../../../scripts/application-evidence.mjs';
import { holdout, instructions, profile, publicJobs } from './tasks.mjs';

const root = resolve(import.meta.dirname, '../../..');
const read = path => readFileSync(path, 'utf8');
const json = path => JSON.parse(read(path));
const save = (path, value) => writeFileSync(path,
  typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const native = 'ndarx-win32-x64-msvc';
const harness = ['tasks.mjs', 'install.mjs', 'grade.mjs', 'observe.cjs', 'run.mjs'].map(f => 'tests/support/blind/' + f);
const sources = [...harness, 'scripts/packed-consumer.mjs', 'scripts/preview-feedback/run.mjs',
  'scripts/artifact-provenance.mjs', 'examples/preview-consumer/prepare-local.mjs',
  'docs/getting-started.md', 'docs/api-reference.md'];
const snapshot = (base, files) => Object.fromEntries(snapshotRegularFiles(base, files));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(PATH|SYSTEMROOT|TEMP|TMP|COMSPEC|PATHEXT|USERPROFILE|LOCALAPPDATA|APPDATA)$/i.test(key)));
const filesFor = (archives, role) => Object.keys(archives).filter(f => role === 'native' || !f.startsWith(native));

async function freeze(role, archives, seed, planPath, betaManifest) {
  assert.ok(profile.roles.includes(role));
  if (betaManifest) {
    const { loadReleaseArchives } = await import('../../../scripts/release-archives.mjs');
    const { beta } = await import('../../../scripts/beta-lifecycle.mjs');
    const bundle = await loadReleaseArchives(archives, { root });
    assert.equal(bundle.manifestSha256, betaManifest);
    assert.equal(bundle.rootPackage.version, beta);
    assert.equal(process.platform, 'win32');
    assert.equal(process.arch, 'x64');
    const pair = [bundle.manifest.root, bundle.manifest.platforms.find(p => p.name === native)];
    const verified = { revision: bundle.rootBuildIdentity.sourceRevision, manifest: betaManifest,
      archives: Object.fromEntries(pair.map(p => [p.file, p.sha256])) };
    const data = localPacket(role, archives, seed, verified);
    data.private.betaManifest = betaManifest;
    data.private.profile = { ...profile, model: 'inherited', reasoning: 'inherited' };
    return data;
  }
  if (planPath) {
    const plan = json(planPath);
    assert.equal(plan.schema, 'ndarx-a5-v1');
    const spec = installs.find(s => isBlindHost(s) && s.tier === role);
    assert.equal(process.versions.node.split('.')[0], String(spec.major));
    assert.equal(process.platform, role === 'native' ? 'win32' : 'linux');
    assert.equal(process.arch, 'x64');
    const verified = { revision: plan.revision, archives: selectedArchives(plan, spec), binding: digest(plan) };
    for (const [name, hash] of Object.entries(verified.archives)) assert.equal(sha256File(join(archives, name)), hash);
    return { packet: packetFor(plan, spec, process.version), private: { profile, role, archives, verified,
      planPath, seed: plan.seeds[role], jobs: holdout(role, plan.seeds[role]), source: snapshot(root, sources),
      node: process.version, executable: process.execPath, nodeSha256: sha256File(process.execPath),
      npmSha256: sha256File(resolveNpmCli()) } };
  }
  return localPacket(role, archives, seed, verifyArchives(archives));
}

function localPacket(role, archives, seed, verified) {
  const files = filesFor(verified.archives, role);
  const allowed = Object.fromEntries(files.map(f => ['../archives/' + f, verified.archives[f]]));
  const guide = read(join(root, 'docs/getting-started.md'));
  const start = guide.indexOf('For a native exercise,');
  const end = guide.indexOf('When the maintainer provides', start);
  assert.ok(start > 0 && end > start);
  const packet = [instructions(role), process.version, 'Allowed files and verified SHA-256',
    JSON.stringify(allowed), 'Public trial input', JSON.stringify(publicJobs(role)),
    'Getting started (archive installation excerpt)', guide.slice(start, end),
    read(join(root, 'docs/api-reference.md'))].join('\n\n');
  return { packet, private: { profile, role, archives, verified, seed, jobs: holdout(role, seed),
    source: snapshot(root, sources), node: process.version, executable: process.execPath,
    nodeSha256: sha256File(process.execPath), npmSha256: sha256File(resolveNpmCli()) } };
}

export { parseInstall };

function install(dir, folder, frozen, commands) {
  const { archives, verified, role } = frozen;
  const path = join(dir, folder);
  const cwd = join(path, 'consumer');
  mkdirSync(path);
  mkdirSync(cwd);
  mkdirSync(join(path, 'archives'));
  for (const f of filesFor(verified.archives, role)) {
    const copy = join(path, 'archives', f);
    copyFileSync(join(archives, f), copy);
    assert.equal(sha256File(copy), verified.archives[f]);
  }
  const npm = resolveNpmCli();
  for (const args of [['--version'], ...commands]) {
    const child = spawnSync(process.execPath, [npm, ...args], { cwd, encoding: 'utf8', timeout: 90000,
      windowsHide: true, env: { ...env, npm_config_cache: join(root, 'target/npm-cache'),
        npm_config_offline: 'true', npm_config_audit: 'false', npm_config_fund: 'false',
        npm_config_ignore_scripts: 'true', npm_config_workspaces: 'false' } });
    save(join(path, args[0] + '.json'), { args, status: child.status, stdout: child.stdout,
      stderr: child.stderr, error: child.error?.message });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
  }
  const identity = inspect(cwd, role, verified.revision);
  save(join(path, 'identity.json'), identity);
  return identity;
}

function inspect(cwd, role, expected) {
  const { runtime, loaded } = readInstalledRuntime(cwd, env);
  assert.equal(runtime.package.buildIdentity, expected);
  assert.equal(runtime.backend.tier, role);
  assert.equal(runtime.runtime.node, process.version);
  assert.equal(existsSync(join(cwd, 'node_modules', native)), role === 'native');
  const path = join(cwd, 'node_modules', native, 'ndarx.win32-x64-msvc.node');
  return { runtime, lock: sha256File(join(cwd, 'package-lock.json')),
    files: snapshotLoadedRuntime(cwd, loaded, runtime, role === 'native' ? { path } : undefined) };
}

const launch = `const jobs = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const original = JSON.stringify(jobs);
Promise.resolve(require('./solution.cjs')(jobs)).then(results => {
  if (JSON.stringify(jobs) !== original) throw Error('mutated input');
  console.log(JSON.stringify(results));
});`;

function execute(cwd, path, jobs, observe) {
  const args = [...(observe ? ['--require', './observe.cjs'] : []), '-e', launch];
  const start = performance.now();
  const child = spawnSync(process.execPath, args, { cwd, env, timeout: profile.deadlineMs,
    input: JSON.stringify(jobs), encoding: 'utf8', windowsHide: true, maxBuffer: 2 ** 20 });
  const elapsedMs = performance.now() - start;
  const record = { elapsedMs, status: child.status, signal: child.signal,
    error: child.error?.message, stdout: child.stdout, stderr: child.stderr };
  save(path, record);
  return record;
}

function checkRun(record) {
  assert.equal(record.status, 0, 'nonzero exit');
  assert.equal(record.signal, null);
  assert.equal(record.error, undefined);
  assert.ok(record.elapsedMs > 0 && record.elapsedMs < profile.deadlineMs);
  return JSON.parse(record.stdout);
}

function replay(dir, frozen) {
  const { role, jobs } = frozen;
  const submission = json(join(dir, 'submission.json'));
  const session = json(join(dir, 'session.json'));
  const durationMs = submission.at - session.started;
  assert.ok(durationMs >= 0 && durationMs <= profile.minutes * 60000, 'timeout');
  const files = filesFor(frozen.verified.archives, role);
  const count = readdirSync(dir).filter(f => f.startsWith('action-')).length;
  let last = session.started, submitted;
  for (let i = 1; i <= count; i++) {
    const { at, lines } = json(join(dir, 'action-' + i + '.json'));
    assert.ok(at >= last && at <= submission.at);
    last = at;
    if (i === 1) assert.deepEqual(parseInstall(lines.splice(0, 2), files), json(join(dir, 'commands.json')));
    assert.equal(lines.shift(), i === count ? 'SUBMIT' : 'TRY');
    if (i !== count) assert.ok(existsSync(join(dir, 'trial-' + i + '.json')));
    if (lines.length) submitted = lines.join('\n') + '\n';
  }
  assert.equal(last, submission.at);
  assert.equal(submitted, read(join(dir, 'trial/consumer/solution.cjs')));
  const installation = json(join(dir, 'trial/identity.json'));
  const fresh = join(dir, 'fresh/consumer');
  for (const folder of ['trial', 'fresh']) {
    const cwd = join(dir, folder, 'consumer');
    for (const f of files) assert.equal(sha256File(join(dir, folder, 'archives', f)), frozen.verified.archives[f]);
    for (const args of json(join(dir, 'commands.json'))) {
      const step = json(join(dir, folder, args[0] + '.json'));
      assert.equal(step.status, 0);
      assert.deepEqual(step.args, args);
    }
    assert.deepEqual(inspect(cwd, role, frozen.verified.revision), installation);
    assert.equal(sha256File(join(cwd, 'solution.cjs')), submission.sha256);
  }
  assert.equal(sha256File(join(fresh, 'observe.cjs')), frozen.source['tests/support/blind/observe.cjs'].sha256);
  const plain = json(join(dir, 'plain.json'));
  const observed = json(join(dir, 'observed.json'));
  const answers = checkRun(plain);
  assert.deepEqual(checkRun(observed), answers, 'instrumentation changed answers');
  const events = observed.stderr.trim().split('\n').map(line => JSON.parse(line));
  const result = grade({ role, jobs, answers, events, runtime: installation.runtime,
    entry: join(fresh, 'node_modules/ndarx/dist/index.js') });
  const logs = readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'result.json');
  return { scope: 'local rehearsal only', role, session, durationMs, submission, ...result,
    runtime: installation.runtime.backend, records: snapshot(dir, [...logs, 'public.txt', 'trial/identity.json',
      'fresh/identity.json', 'trial/install.json', 'fresh/install.json']) };
}

async function main([mode, destination, arg, source, ...extra]) {
  assert.ok(destination && !extra.length);
  const dir = resolve(destination);
  const file = name => join(dir, name);
  if (mode === 'prepare' || mode === 'prepare-a5' || mode === 'prepare-beta') {
    if (mode === 'prepare-a5') {
      const { checkCandidateSource, loadCandidate } = await import('../../../scripts/application-promotion.mjs');
      const plan = json(source);
      checkCandidateSource(plan.revision);
      assert.deepEqual(plan, planFor(await loadCandidate(), plan.frozenAt, plan.seeds));
    }
    const rel = relative(realpathSync(root), realpathSync(dirname(dir)));
    assert.ok(isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep), 'prepare outside checkout');
    if (mode === 'prepare-beta') assert.match(source, /^[0-9a-f]{64}$/);
    const data = mode === 'prepare-a5'
      ? await freeze(arg, realpathSync('candidate-evidence/release-packages'), null, realpathSync(source))
      : await freeze(arg, realpathSync(mode === 'prepare-beta' ? 'release-packages' : source),
        randomBytes(4).readUInt32LE(), undefined, mode === 'prepare-beta' ? source : undefined);
    mkdirSync(dir);
    save(file('private.json'), data.private);
    save(file('public.txt'), data.packet);
    console.log('Freeze SHA256', sha256File(file('private.json')), sha256File(file('public.txt')));
    return;
  }
  const frozen = json(file('private.json'));
  const { role, archives, seed, verified } = frozen;
  const current = await freeze(role, archives, seed, frozen.planPath, frozen.betaManifest);
  assert.deepEqual(frozen, current.private, 'changed inputs');
  assert.equal(read(file('public.txt')), current.packet);
  const session = file('session.json');
  if (mode === 'start') {
    assert.ok(arg && !source);
    save(session, { id: arg, started: Date.now(), freeze: sha256File(file('private.json')),
      public: sha256File(file('public.txt')) });
    return;
  }
  const start = json(session);
  assert.equal(start.freeze, sha256File(file('private.json')));
  assert.equal(start.public, sha256File(file('public.txt')));
  if (mode === 'invalidate') {
    assert.ok(arg);
    save(file('invalid.json'), { at: Date.now(), reason: arg });
    return;
  }
  assert.ok(!existsSync(file('invalid.json')), 'invalid attempt');
  if (mode === 'verify') {
    assert.deepEqual(replay(dir, frozen), json(file('result.json')));
    console.log(role, 'verified');
    return;
  }
  assert.ok(mode === 'action' && arg === '--reviewed' && !source, 'review code before executing');
  assert.ok(!existsSync(file('submission.json')), 'already submitted');
  const at = Date.now();
  const lines = readFileSync(0, 'utf8').trim().split(/\r?\n/);
  const index = readdirSync(dir).filter(f => f.startsWith('action-')).length + 1;
  save(file('action-' + index + '.json'), { at, lines });
  assert.ok(at >= start.started && at - start.started <= profile.minutes * 60000, 'timeout');
  const cwd = file('trial/consumer');
  if (!existsSync(file('commands.json'))) {
    const commands = parseInstall(lines.splice(0, 2), filesFor(verified.archives, role));
    save(file('commands.json'), commands);
    install(dir, 'trial', frozen, commands);
  }
  const command = lines.shift();
  assert.ok(['TRY', 'SUBMIT'].includes(command));
  const solution = join(cwd, 'solution.cjs');
  if (lines.length) writeFileSync(solution, lines.join('\n') + '\n');
  assert.ok(existsSync(solution));
  assert.deepEqual(inspect(cwd, role, verified.revision), json(file('trial/identity.json')));
  if (command === 'TRY') {
    const record = execute(cwd, file('trial-' + index + '.json'), publicJobs(role), false);
    console.log(JSON.stringify({ status: record.status, stdout: record.stdout, stderr: record.stderr,
      error: record.error }).replaceAll(JSON.stringify(cwd).slice(1, -1), '<project>'));
    return;
  }
  save(file('submission.json'), { at, sha256: sha256File(solution) });
  const identity = install(dir, 'fresh', frozen, json(file('commands.json')));
  assert.deepEqual(identity, json(file('trial/identity.json')));
  const fresh = file('fresh/consumer');
  copyFileSync(solution, join(fresh, 'solution.cjs'));
  execute(fresh, file('plain.json'), frozen.jobs, false);
  copyFileSync(join(import.meta.dirname, 'observe.cjs'), join(fresh, 'observe.cjs'));
  execute(fresh, file('observed.json'), frozen.jobs, true);
  const result = replay(dir, frozen);
  save(file('result.json'), result);
  console.log(role, result.checked, 'comparisons,', result.rejected, 'rejected jobs');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
