import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { currentPlatformTarget, nativeBinaryName } from './package-contract.mjs';

const binary = nativeBinaryName(currentPlatformTarget());
const bytes = 900_000 * 8 * 8;
const env = { ...process.env };
delete env.NODE_OPTIONS;
delete env.NDARX_FORCE_WASM;
console.log(JSON.stringify({ sha: env.GITHUB_SHA, node: process.version, v8: process.versions.v8,
  target: currentPlatformTarget(), binarySha256: createHash('sha256').update(readFileSync(binary)).digest('hex') }));
for (let trial = 1; trial <= 12; trial++) {
  const child = spawnSync(process.execPath, ['--no-concurrent-marking',
    'tests/support/native-memory-child.mjs', 'copy-burst', '--trace-copies'],
  { env, encoding: 'utf8', timeout: 60_000 });
  const { status, stdout, stderr } = child;
  console.log(JSON.stringify({ trial, status }));
  if (status !== 0) process.exitCode = 1;
  const lines = (stdout + '\n' + stderr).split(/\r?\n/).filter(s => s.startsWith('{'));
  try {
    const [trace, result] = lines.map(s => JSON.parse(s));
    const events = trace.events.trim().split('\n').map(line => {
      const [phase, slot, size, rss] = line.split(' ');
      return [phase, +slot, +size, +rss];
    });
    for (let i = 0; i < events.length; i += 32) {
      console.log(JSON.stringify({ trial, offset: i, events: events.slice(i, i + 32) }));
    }
    console.log(JSON.stringify({ trial, result }));
    assert.equal(result.mode, 'copy-burst');
    const live = new Set();
    let boundaries = 0, filled = 0, charges = 0;
    for (const [phase, slot, size, rss] of events) {
      if (process.platform === 'darwin') assert(rss > 0);
      assert.equal(size, phase === 'boundary' ? 0 : bytes);
      if (phase === 'reserve') {
        assert(slot && !live.has(slot));
        live.add(slot);
      }
      if (phase === 'filled') { assert(live.has(slot)); filled++; }
      if (phase === 'charged') charges++;
      if (phase === 'freed') assert(live.delete(slot));
      if (phase === 'boundary') {
        boundaries++;
        assert.equal(filled, boundaries * 4);
        assert.equal(charges, filled);
      }
    }
    assert.equal(boundaries, result.samples.length);
    if (!status) assert.equal(boundaries, 10);
  } catch (error) {
    console.error(error, stderr, stdout);
    process.exitCode = 1;
  }
}
