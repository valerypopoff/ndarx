// Offline archive install and local container checks only. No credentials or cloud deploy.
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bundle } from './check-bundles.mjs';
import { loadReleaseArchives } from './release-archives.mjs';
import { resolveNpmCli, run } from './packed-consumer.mjs';

const [dir, digest, source, ...extra] = process.argv.slice(2);
assert.ok(dir && /^[0-9a-f]{64}$/.test(digest) && source && !extra.length,
  'Expected archive folder, approved manifest SHA-256 and matching source directory');
const files = await loadReleaseArchives(resolve(dir), {root:resolve(source)});
assert.equal(files.manifestSha256, digest);
const revision = files.rootBuildIdentity.sourceRevision;
assert.match(revision, /^[0-9a-f]{40}$/);
const images = {
  lambda: {
    22: '9c4b27da4ec69ca7e22d2cc85b977c548b5ceaf5e6b553914a1af419e401f8e6',
    24: '4beece48100cec054ed2894c202b97f0eb8a18144497bff59f09c537dd420839',
    26: '27f89d2ceba7a9c77f2753a89861ee4cdc1b534e51dea8493b95ad230401f2f2',
  },
  debian: {
    22: 'c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e',
    24: '57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202',
    26: '91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214',
  },
};
const parent = resolve(import.meta.dirname, '../target');
mkdirSync(parent, { recursive:true });
const scratch = mkdtempSync(join(parent, 'serverless-'));
const failures = [];
try {
  for (const tier of ['native','wasm']) {
    const app = join(scratch, tier);
    mkdirSync(app);
    writeFileSync(join(app,'package.json'), '{"name":"probe","version":"1.0.0","private":true}');
    run(process.execPath, [resolveNpmCli(), 'install', '--offline', '--omit=optional',
      '--ignore-scripts','--no-fund','--no-audit', files.rootTarball], {cwd:app});
    // This checks the deployed layout, not npm platform selection. npm on
    // Windows rejects direct installs of the Linux optional dependency.
    if (tier === 'native') {
      const dest = join(app,'node_modules','ndarx-linux-x64-gnu');
      mkdirSync(dest);
      run('tar', ['-xzf', files.platformTarballs.get('linux-x64-gnu'), '-C', dest,
        '--strip-components=1'], {cwd:app});
    }
    bundle(app, 'esm');
    copyFileSync(join(import.meta.dirname,'serverless-probe.mjs'), join(app,'probe.mjs'));
    for (const [platform, versions] of Object.entries(images)) {
      const repo = platform === 'lambda' ? 'public.ecr.aws/lambda/nodejs' : 'node';
      for (const [major, hash] of Object.entries(versions)) {
        const image = repo + '@sha256:' + hash;
        try {
          run('docker', ['run','--rm','--platform','linux/amd64','--network','none',
            '--read-only','--tmpfs','/tmp:rw,size=64m','--cap-drop=ALL','--security-opt=no-new-privileges',
            '--mount','type=bind,src=' + app + ',dst=/var/task,readonly','-w','/var/task',
            '--env','PORT=8080','--entrypoint','node',image,'probe.mjs',platform,tier,major,revision],
          { timeout:60000 });
        } catch (error) {
          failures.push([platform,major,tier,error.message]);
        }
      }
    }
  }
  assert.deepEqual(failures, []);
} finally {
  rmSync(scratch, {recursive:true,force:true});
}
