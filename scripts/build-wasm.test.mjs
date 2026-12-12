import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = fileURLToPath(new URL('./build-wasm.mjs', import.meta.url));

test('a failed wasm-pack invocation preserves every previously generated flavor', () => {
  const root = mkdtempSync(join(tmpdir(), 'ndarx-wasm-build-failure-'));
  try {
    const bin = join(root, 'bin'); const dist = join(root, 'wasm-dist');
    mkdirSync(bin); mkdirSync(dist);
    const command = join(bin, process.platform === 'win32' ? 'wasm-pack.cmd' : 'wasm-pack');
    writeFileSync(command, process.platform === 'win32' ? '@exit /b 37\r\n' : '#!/bin/sh\nexit 37\n');
    if (process.platform !== 'win32') chmodSync(command, 0o755);
    const names = ['ndarx_wasm', 'ndarx_wasm_simd', 'ndarx_wasm_relaxed_simd']
      .flatMap(name => ['.js', '.d.ts', '_bg.wasm', '_bg.wasm.d.ts'].map(suffix => name + suffix));
    names.push('package.json', '.npmignore', '.gitignore');
    for (const name of names) writeFileSync(join(dist, name), `accepted:${name}`);
    const result = spawnSync(process.execPath, [script, '--no-install'], { cwd: root,
      env: { ...process.env, PATH: bin + (process.platform === 'win32' ? ';' : ':') + process.env.PATH },
      encoding: 'utf8', timeout: 10_000, windowsHide: true });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 37, result.stderr);
    for (const name of names) assert.equal(readFileSync(join(dist, name), 'utf8'), `accepted:${name}`);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a complete Wasm build with a mismatched identity leaves the previous files intact', t => {
  const root = mkdtempSync(join(tmpdir(), 'ndarx-wasm-mixed-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dist = join(root, 'wasm-dist');
  mkdirSync(dist);
  const accepted = 'exports.__ndarxBuildIdentity = "' + 'a'.repeat(40) + '";';
  for (const name of ['ndarx_wasm', 'ndarx_wasm_simd']) {
    writeFileSync(join(dist, name + '.js'), accepted);
    writeFileSync(join(dist, name + '_bg.wasm'), 'accepted');
  }
  const fixture = `#!/usr/bin/env node
    const fs = require('node:fs'), path = require('node:path');
    const dir = path.resolve('crates/wasm', process.argv[process.argv.indexOf('--out-dir') + 1]);
    fs.mkdirSync(dir, { recursive: true });
    for (const suffix of ['.js', '.d.ts', '_bg.wasm', '_bg.wasm.d.ts']) {
      fs.writeFileSync(path.join(dir, 'ndarx_wasm_simd' + suffix),
        suffix === '.js' ? 'exports.__ndarxBuildIdentity = "' + 'b'.repeat(40) + '";' : 'replacement');
    }`;
  if (process.platform === 'win32') {
    writeFileSync(join(root, 'emit.cjs'), fixture);
    writeFileSync(join(root, 'wasm-pack.cmd'), '@node "%~dp0emit.cjs" %*\r\n');
  } else {
    writeFileSync(join(root, 'wasm-pack'), fixture, { mode: 0o755 });
  }
  const result = spawnSync(process.execPath, [script, 'simd'], { cwd: root,
    env: { ...process.env, PATH: root + (process.platform === 'win32' ? ';' : ':') + process.env.PATH },
    encoding: 'utf8', timeout: 10_000, windowsHide: true });
  assert.match(result.stderr, /identities disagree/);
  assert.equal(result.status, 1);
  assert.equal(readFileSync(join(dist, 'ndarx_wasm_simd.js'), 'utf8'), accepted);
  assert.equal(readFileSync(join(dist, 'ndarx_wasm_simd_bg.wasm'), 'utf8'), 'accepted');
});

test('unknown and repeated Wasm build arguments fail before creating build output', () => {
  for (const args of [['--unknown'], ['simd', 'default'], ['--no-install', '--no-install']]) {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 2, result.stderr);
  }
});
