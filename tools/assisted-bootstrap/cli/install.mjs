import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, rename, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { x } from 'tar';

const root = fileURLToPath(new URL('.', import.meta.url));
const version = '12.2.3';
// npm-12.2.3.tgz integrity from the original registry lock. The bundled
// node_modules must never be installed, even transitively.
const integrity = 'ovmNRRe76Jvcp1E6iOePQ6H9Zr4XMOrqgfaeGNhtRvP3XSl2Lo/a9C1N5/jRlLLrsqCem/omgGdZHpZ5a6yn1Q==';

export function verifySource(bytes) {
  assert.equal(createHash('sha512').update(bytes).digest('base64'), integrity, 'npm source integrity mismatch');
}

export function includeSource(path, entry) {
  return entry.type === 'File' && path !== 'package/lib/commands/init.js' &&
    /^package\/(?:LICENSE|package\.json|bin\/npm-cli\.js|lib\/(?:[\w-]+\/)*[\w.-]+\.js)$/.test(path) &&
    !path.split('/').includes('node_modules');
}

// tar 8 takes input bytes directly. npm 12.2.3 and pacote still expect
// writable tar 7 streams. Replace only the local file preparation and listing.
// Registry lookup, OTP, OIDC, provenance and transport remain upstream.
async function adaptArchiveInput(dir) {
  const publish = join(dir, 'lib/commands/publish.js');
  const listing = join(dir, 'lib/utils/tar.js');
  const source = await readFile(publish, 'utf8');
  const start = source.indexOf('    let manifest = await this.#getManifest(spec, opts)');
  const end = source.indexOf('    // re-check the authoritative manifest', start);
  assert.ok(start > 0 && end > start, 'unexpected npm publish source');
  const replacement = [
    "    const { retained } = await import('../../../../retained.mjs')",
    "    const { manifest, tarballData } = await retained(spec, ignoreScripts, defaultTag)",
    "    const pkgContents = await getContents(manifest, tarballData)",
    "    const logPkg = () => logTar(pkgContents, { unicode, json, key: pkgContents.name })",
    "",
  ].join('\n');
  await writeFile(publish, source.slice(0,start) + replacement + source.slice(end));
  const tar = await readFile(listing, 'utf8');
  assert.ok(tar.includes('const stream = tar.t({') && tar.includes('stream.end(tarball)'));
  await writeFile(listing, tar.replace('const stream = tar.t({','await tar.t({ input: tarball,')
    .replace('stream.end(tarball)', ''));
}

async function install() {
  const response = await fetch('https://registry.npmjs.org/npm/-/npm-' + version + '.tgz', {
    redirect: 'error', signal: AbortSignal.timeout(60000),
  });
  assert.equal(response.status, 200);
  const bytes = Buffer.from(await response.arrayBuffer());
  verifySource(bytes);
  const modules = join(root, 'node_modules');
  const dir = await mkdtemp(join(modules, '.assemble-'));
  try {
    await x({input: bytes, cwd: dir, strip: 1, strict: true, filter: includeSource, preserveOwner: false});
    await adaptArchiveInput(dir);
    const manifest = JSON.parse(await readFile(join(dir, 'package.json')));
    const { dependencies, overrides } = JSON.parse(await readFile(join(root, 'package.json')));
    assert.equal(manifest.name, 'npm');
    assert.equal(manifest.version, version);
    // npm init is the only command that uses init-package-json and promzard.
    const { 'init-package-json': initializer, ...commands } = manifest.dependencies;
    assert.equal(initializer, '^9.0.0');
    assert.deepEqual(dependencies, { ...commands, ...overrides });
    await readFile(join(dir, 'bin/npm-cli.js'));
    await rename(dir, join(modules, '.ndarx-cli'));
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await install();
