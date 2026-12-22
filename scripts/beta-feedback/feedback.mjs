import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const manifestHash = 'a8136cd8571632e4763facc15e61e02e60bba29a775c43dea072597ae9fce5b5';
const revision = '690956664f38c9fe81a90d8aee1d7a212d612041';
const version = '0.1.0-beta.1';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export function verify(directory) {
  const read = name => {
    const path = join(directory, name);
    assert.ok(lstatSync(path).isFile(), 'Expected a regular file for ' + name);
    return readFileSync(path);
  };
  const raw = read('manifest.json');
  assert.equal(hash(raw), manifestHash, 'Unexpected release manifest');
  const { root, platforms } = JSON.parse(raw);
  return [root, ...platforms].map(item => {
    const bytes = read(item.file);
    assert.equal(hash(bytes), item.sha256, 'Checksum mismatch for ' + item.file);
    return { ...item, integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64') };
  });
}

export function select(files, tier, target) {
  assert.ok(['native', 'wasm'].includes(tier), 'Choose native or wasm');
  const platform = files.find(item => item.target === target);
  assert.ok(platform, 'Unsupported beta host ' + target);
  return tier === 'native' ? [platform, files[0]] : [files[0]];
}

export function checkLock(lock, selected) {
  for (const item of selected) {
    const entry = lock.packages?.['node_modules/' + item.name];
    assert.ok(entry && !entry.link && entry.version === version &&
      entry.integrity === item.integrity, 'Wrong or missing locked archive for ' + item.name);
  }
}

function main([mode, tier, ...extra]) {
  assert.ok(['verify', 'check'].includes(mode) && !extra.length && tier,
    'Run node ../ndarx-beta/feedback.mjs verify|check native|wasm');
  assert.match(process.version, /^v(22|24|26)\./, 'Use Node 22, 24 or 26');
  const files = verify(join(import.meta.dirname, 'archives'));
  const { platform, arch } = process;
  const libc = platform === 'linux' && (process.report.getReport().header.glibcVersionRuntime ? 'gnu' : 'musl');
  const target = [platform, arch, libc || (platform === 'win32' && 'msvc')].filter(Boolean).join('-');
  const selected = select(files, tier, target);
  const project = realpathSync('.');
  const pkg = join(project, 'package.json');
  assert.ok(existsSync(pkg), 'Run from the disposable project root');
  if (mode === 'verify') {
    assert.equal(realpathSync('../ndarx-beta'), realpathSync(import.meta.dirname),
      'Place the kit beside the disposable project as ndarx-beta');
    console.log('Verified all eight archives for', version, target);
    console.log('npm install --ignore-scripts --omit=optional --no-audit --no-fund',
      ...selected.map(f => '../ndarx-beta/archives/' + f.file));
    return;
  }
  checkLock(JSON.parse(readFileSync('package-lock.json')), selected);
  const require = createRequire(pkg);
  for (const { name } of selected) {
    const local = join(project, 'node_modules', name);
    assert.ok(realpathSync(local) === local && realpathSync(require.resolve(name)).startsWith(local + sep),
      'Expected a project-local installation of ' + name);
  }
  if (tier === 'wasm') {
    for (const f of files.slice(1)) assert.ok(!existsSync(join(project,'node_modules',f.name)),
      'Use a clean copy without native packages for Wasm');
  }
  const nd = require('ndarx');
  const runtime = nd.showRuntime();
  assert.equal(runtime.package.version, version);
  assert.equal(runtime.package.buildIdentity, revision);
  assert.equal(runtime.platform.target, target);
  assert.equal(runtime.backend.tier, tier);
  assert.equal(runtime.platform.package, tier === 'native' ? selected[0].name : null);
  if (tier === 'wasm') assert.equal(runtime.backend.nativeFallbackReason, 'native-package-missing');
  assert.equal(nd.nanmean(nd.fromFloat64Array(Float64Array.of(18, NaN, 22), [3])), 20);
  console.log(JSON.stringify({ version, revision, manifest: manifestHash, node: process.version,
    target, tier, wasmFlavor: runtime.backend.wasmFlavor, smokeMean: 20 }, null, 2));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error('Stopped.', error.message); process.exitCode = 1; }
}
