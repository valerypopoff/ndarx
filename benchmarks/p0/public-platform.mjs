// Run from a built checkout. Keep timing separate from forced-GC checks.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../../', import.meta.url));
function measure(args, wasm) {
  const child = spawnSync(process.execPath, args, {
    cwd, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, NDARX_FORCE_WASM: wasm ? '1' : '0',
      RAYON_NUM_THREADS: '1', NDARX_APP_ROUNDS: '2048' },
  });
  if (child.error) throw child.error;
  assert.equal(child.status, 0, [args.join(' '), child.stderr.slice(-1500), child.stdout.slice(-500)].join(' '));
  return child.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line));
}

const version = createRequire(import.meta.url)('fft.js/package.json').version;
console.log(JSON.stringify({ platform: process.platform, arch: process.arch, node: process.version, fft: version }));
const cases = [
  ['add-prior', true, 'wasm-add', 'prior'],
  ['add-root', true, 'wasm-add', 'root'],
  ['extensions', true, 'applications', 'wasm', 'mixed', 'reuse'],
  ['root', true, 'applications', 'wasm', 'mixed', 'reuse'],
  ['owned', true, 'applications', 'wasm', 'mixed'],
  ['native', false, 'applications', 'native', 'signal', 'reuse'],
  ['wasm', true, 'applications', 'wasm', 'signal', 'reuse'],
  ['fft.js', false, 'applications', 'fft.js', 'signal', 'reuse'],
  ['js', false, 'applications', 'js', 'summary'],
  ['fused', false, 'applications', 'fused', 'summary'],
  ['chain', false, 'applications', 'native', 'summary'],
];
for (let round = 0; round < 4; round++) {
  for (const [label, wasm, file, ...args] of (round % 2 ? [...cases].reverse() : cases)) {
    const preload = label === 'extensions' ? ['-r', './dist/experimental.js'] : [];
    for (const result of measure([...preload, 'benchmarks/p0/' + file + '.mjs', ...args], wasm)) {
      if (file === 'applications') assert.equal(result.pass, true);
      console.log(JSON.stringify({ round, label, ...result }));
    }
  }
}
for (const [file, ...args] of [['notch', 'real', '4096', '1024', 'reuse'],
  ['sensor-lifetime', 'mixed', '-', '4096'], ['scope', 'scoped', '4096']]) {
  const [result] = measure(['--expose-gc', 'benchmarks/p0/' + file + '.mjs', ...args], true);
  const external = result.memory.slice(1).map(m => m.external);
  assert(external.length >= 8);
  const spread = Math.max(...external) - Math.min(...external);
  assert(spread < 1024 * 1024);
  console.log(JSON.stringify({ file, spread, peakMiB: result.peakMiB, error: result.error }));
}
