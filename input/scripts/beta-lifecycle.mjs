// A read-only, loopback-only npm registry. No external proxy, credentials or write route.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { inspectNpmArchiveBytes } from './npm-archive.mjs';
import { currentPlatformTarget, platformPackageName } from './package-contract.mjs';
import { resolveNpmCli, run } from './packed-consumer.mjs';

export const beta = '0.1.0-beta.1';
const previous = '0.1.0-beta.0';
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const save = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
const sha = (bytes, algorithm = 'sha256') => createHash(algorithm).update(bytes);
const digest = bytes => sha(bytes).digest('hex');
const sri = bytes => 'sha512-' + sha(bytes, 'sha512').digest('base64');
const binaryPackage = platformPackageName('ndarx', currentPlatformTarget());

// npm 10 drops libc from its lockfile. Only a restore of such a lock can
// install the other libc on the same architecture. Never accept it as loaded.
export function alternateLibcPackage(target, npmVersion) {
  const match = /^linux-(x64|arm64)-(gnu|musl)$/.exec(target);
  if (!match || !npmVersion.startsWith('10.')) return null;
  return 'ndarx-linux-' + match[1] + (match[2] === 'gnu' ? '-musl' : '-gnu');
}

export function snapshot(file, entry) {
  const bytes = readFileSync(file);
  assert.equal(digest(bytes), entry.sha256, 'changed archive ' + entry.name);
  const { packageManifest: manifest } = inspectNpmArchiveBytes(bytes);
  assert.equal(manifest.name, entry.name);
  assert.equal(manifest.version, entry.version);
  return { manifest, bytes, integrity: sri(bytes) };
}

// No predecessor was released. Exercise replacement of the entire dependency graph
// with real npm tarballs that identify themselves as fixtures in every consumer.
async function predecessor(dir, packages, npm) {
  const locations = [];
  for (const { manifest } of packages) {
    const { name, os, cpu, libc, optionalDependencies } = manifest;
    const path = join(dir, name);
    mkdirSync(path);
    save(join(path, 'package.json'), { name, version: previous, private: true, os, cpu, libc,
      optionalDependencies: optionalDependencies &&
        Object.fromEntries(Object.keys(optionalDependencies).map(k => [k, previous])) });
    writeFileSync(join(path, 'index.js'), "module.exports = 'synthetic predecessor';\n");
    locations.push('./' + name);
  }
  const reports = JSON.parse(await npm(dir, ['pack', '--offline', '--json', ...locations]));
  return reports.map(({ name, filename }) => {
    const path = join(dir, filename);
    return snapshot(path, { name, version: previous, sha256: digest(readFileSync(path)) });
  });
}

// npm ci populates its content cache before the isolated test. Use the lock
// as the allowlist and verify every byte before serving the three public inputs.
function dependencies() {
  const cache = process.env.npm_config_cache || process.env.NPM_CONFIG_CACHE ||
    (process.platform === 'win32' ? join(process.env.LOCALAPPDATA, 'npm-cache') : join(process.env.HOME, '.npm'));
  const lock = read(resolve(import.meta.dirname, '../package-lock.json'));
  return Object.entries(lock.packages).filter(([path, p]) => path && !p.dev && !p.optional).map(([path, p]) => {
    assert.match(p.integrity, /^sha512-/);
    const hex = Buffer.from(p.integrity.slice(7), 'base64').toString('hex');
    const bytes = readFileSync(join(cache, '_cacache/content-v2/sha512', hex.slice(0,2), hex.slice(2,4), hex.slice(4)));
    assert.equal(sri(bytes), p.integrity, 'dependency integrity ' + path);
    const manifest = read(resolve(import.meta.dirname, '..', path, 'package.json'));
    assert.equal('node_modules/' + manifest.name, path);
    assert.equal(manifest.version, p.version);
    return { manifest, bytes, integrity: p.integrity };
  });
}

function registry() {
  const documents = new Map(), files = new Map();
  const state = { fault: null, reads: 0, writes: 0 };
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') {
      state.writes++;
      res.writeHead(405).end();
      return;
    }
    const path = req.url.split('?')[0].replace(/%2f/gi, '/');
    const file = files.get(path);
    if (file && !(state.fault === 'missing' && file.manifest.name === binaryPackage)) {
      state.reads++;
      const corrupt = state.fault === 'damage' && file.manifest.name === 'ndarx';
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      res.end(corrupt ? Buffer.concat([file.bytes, Buffer.from([1])]) : file.bytes);
      return;
    }
    const doc = documents.get(path);
    if (!doc) res.writeHead(404, { 'Content-Type': 'application/json' }).end('{"error":"missing"}');
    else res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(doc));
  });
  return { server, state,
    add(base, item) {
      const { manifest, integrity } = item;
      const { name, version } = manifest;
      const path = '/'+name+'/-/'+name.split('/').at(-1)+'-'+version+'.tgz';
      const doc = documents.get('/'+name) ?? { name, versions: {}, 'dist-tags': {} };
      assert.ok(!files.has(path));
      files.set(path, item);
      doc.versions[version] = { ...manifest, dist: { tarball: base + path, integrity } };
      documents.set('/'+name, doc);
    },
    next(version) {
      for (const doc of documents.values()) {
        if (!doc.name.startsWith('ndarx')) continue;
        assert.ok(!Object.hasOwn(doc['dist-tags'], 'latest'));
        if (version) doc['dist-tags'].next = version;
        else delete doc['dist-tags'].next;
      }
    },
  };
}

export async function lifecycle(packages, revision, checkApplication) {
  const root = mkdtempSync(join(tmpdir(), 'ndarx-beta-'));
  const { server, add, next, state } = registry();
  try {
    const home = join(root, 'home');
    mkdirSync(home);
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
      /^(path|systemroot|comspec|pathext|temp|tmp|tmpdir|localappdata|appdata|windir|lang)$/i.test(k)));
    Object.assign(env, { HOME: home, USERPROFILE: home, NODE_PATH: '',
      npm_config_userconfig: join(home, 'user'), npm_config_globalconfig: join(home, 'global'),
      npm_config_ignore_scripts: 'true', npm_config_audit: 'false', npm_config_fund: 'false',
      npm_config_update_notifier: 'false', npm_config_fetch_retries: '0',
      npm_config_logs_max: '0', npm_config_engine_strict: 'true' });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    let seq = 0;
    const cli = resolveNpmCli();
    const npm = async (cwd, args) => {
      const { stdout } = await promisify(execFile)(process.execPath,
        [cli, ...args, '--registry='+base+'/', '--cache='+join(home,'cache-'+seq++)],
        { cwd, env, windowsHide: true, timeout: 90000, maxBuffer: 4 * 1024 ** 2 });
      return stdout;
    };
    const project = name => {
      const cwd = join(root, name);
      mkdirSync(cwd);
      save(join(cwd, 'package.json'), { name: 'beta-consumer', version: '1.0.0', private: true, type: 'module' });
      return cwd;
    };
    const old = await predecessor(project('fixtures'), packages, npm);
    for (const item of [...dependencies(), ...old, ...packages]) add(base, item);
    const cliVersion = (await npm(home, ['--version'])).trim();
    const alternate = alternateLibcPackage(currentPlatformTarget(), cliVersion);
    let extraOnRestore = null;
    const steps = [];
    const capture = cwd => ['package.json', 'package-lock.json'].map(f => [f, readFileSync(join(cwd, f))]);
    const restore = async (cwd, files, ...args) => {
      for (const [name, bytes] of files) writeFileSync(join(cwd,name), bytes);
      await npm(cwd, ['ci', ...args]);
      assert.deepEqual(capture(cwd), files);
    };
    function verify(cwd, version, tier, restored = false) {
      const installed = join(cwd, 'node_modules');
      const lock = read(join(cwd, 'package-lock.json')).packages;
      assert.equal(read(join(cwd, 'package.json')).dependencies.ndarx, version);
      const chosen = version === beta ? packages : old;
      for (const { manifest, integrity } of chosen) {
        const name = manifest.name;
        const present = name === 'ndarx' || (name === binaryPackage && tier === 'native');
        const found = existsSync(join(installed, name, 'package.json'));
        // A portable lock must retain the other platforms even when omitted.
        const entry = lock['node_modules/' + name];
        assert.ok(entry, 'missing lock entry for ' + name);
        assert.equal(entry.version, version);
        assert.equal(entry.integrity, integrity);
        assert.ok(entry.resolved.startsWith(base + '/'));
        if (found && name === alternate && restored && (tier === 'native' || state.fault === 'missing')) {
          assert.equal(entry.libc, undefined, 'unexpected alternate with libc-aware lock');
          extraOnRestore = name;
        } else {
          assert.equal(found, present, name);
        }
        if (!found) continue;
        assert.equal(read(join(installed, name, 'package.json')).version, version);
      }
      const code = version === beta ? `(() => {
        const nd = require("ndarx");
        const readings = nd.fromFloat64Array(Float64Array.of(18, NaN, 22), [3]);
        if (nd.nanmean(readings) !== 20) throw Error("installed computation failed");
        const bindings = Object.keys(require.cache).filter(p => p.endsWith('.node'));
        require('node:assert/strict').deepEqual(bindings,
          nd.tier === 'native' ? [require.resolve(${JSON.stringify(binaryPackage)})] : []);
        return nd.showRuntime();
      })()` : 'require("ndarx")';
      const runtime = JSON.parse(run(process.execPath, ['-p', 'JSON.stringify(' + code + ')'], {cwd, env, capture:true}));
      if (version === previous) return assert.equal(runtime, 'synthetic predecessor');
      assert.equal(runtime.package.version, beta);
      assert.equal(runtime.package.buildIdentity, revision);
      assert.equal(runtime.backend.tier, tier);
      assert.equal(runtime.platform.target, currentPlatformTarget());
      assert.equal(runtime.platform.package, tier === 'native' ? binaryPackage : null);
    }
    const install = (cwd, spec, ...args) => npm(cwd, ['install', '--save-exact', 'ndarx@'+spec, ...args]);
    const uninstall = async cwd => {
      await npm(cwd, ['uninstall', 'ndarx']);
      assert.equal(read(join(cwd, 'package.json')).dependencies?.ndarx, undefined);
      const lock = read(join(cwd, 'package-lock.json')).packages;
      for (const { manifest: { name } } of packages) {
        assert.ok(!existsSync(join(cwd, 'node_modules', name)));
        assert.equal(lock['node_modules/' + name], undefined);
      }
    };
    // Only a prerelease tag exists, including on a cold install.
    next(beta);
    for (const tier of ['native','wasm']) {
      const flags = tier === 'wasm' ? ['--omit=optional'] : [];
      const cwd = project('clean-' + tier);
      await install(cwd, beta, ...flags);
      verify(cwd, beta, tier);
      await restore(cwd, capture(cwd), ...flags);
      verify(cwd, beta, tier, true);
      await checkApplication(cwd, env, tier);
      await uninstall(cwd);
      steps.push(tier + '-clean-ci-app-uninstall');
    }
    const app = project('upgrade');
    await install(app, previous);
    verify(app, previous, 'native');
    const baseline = capture(app);
    await install(app, 'next');
    verify(app, beta, 'native');
    const candidate = capture(app);
    steps.push('upgrade-via-next');
    next(null);
    await assert.rejects(install(project('withdrawn'), 'next'), /ETARGET|No matching version/i);
    await restore(app, baseline);
    verify(app, previous, 'native', true);
    steps.push('withdraw-next-and-restore-prior-lock');
    state.fault = 'damage';
    await assert.rejects(restore(app, candidate), /EINTEGRITY|integrity checksum failed/i);
    assert.ok(!existsSync(join(app,'node_modules','ndarx','package.json')));
    state.fault = null;
    await restore(app, candidate);
    verify(app, beta, 'native', true);
    steps.push('reject-damaged-root-and-recover');
    state.fault = 'missing';
    await restore(app, candidate);
    verify(app, beta, 'wasm', true);
    state.fault = null;
    await restore(app, candidate, '--include=optional');
    verify(app, beta, 'native', true);
    steps.push('missing-native-fallback-and-recovery');
    next(beta);
    await uninstall(app);
    await install(app, 'next');
    verify(app, beta, 'native');
    await uninstall(app);
    steps.push('restore-next-reinstall-uninstall');
    assert.equal(state.writes, 0);
    assert.ok(state.reads > 0);
    return { npm: cliVersion, steps, registryWrites: state.writes, extraOnRestore };
  } finally {
    server.closeAllConnections();
    server.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}

export {dependencies,registry}
