// Pin this parent to one logical CPU before launch. Child processes and
// the optional competing thread inherit that affinity. Emit one JSON row
// per independent process, including startup RSS but timing only selection.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';

if (!isMainThread) {
  parentPort.postMessage('ready');
  // Bounded CPU-only work. No shared memory with the measured process.
  let v = 1;
  const stop = performance.now() + 300_000;
  while (performance.now() < stop) {
    for (let i = 0; i < 65536; i++) v = Math.imul(v, 1664525) + 1013904223;
  }
  parentPort.postMessage(v);
} else {
  const [before, load, count = '512', ...patterns] = process.argv.slice(2);
  const current = process.env.NDARX_DEPTH_CURRENT ?? '.';
  const paired = patterns[0] === '--paired';
  if (paired) patterns.shift();
  assert(before && ['solo', 'contended'].includes(load) && patterns.length);
  const script = fileURLToPath(new URL('./depth.mjs', import.meta.url));
  const worker = load === 'contended' ? new Worker(new URL(import.meta.url)) : undefined;
  try {
    if (worker) await once(worker, 'message');
    const start = performance.now();
    for (let pass = 1; pass <= 4; pass++) {
      const order = paired ? ['paired'] : ['old', 'js', 'new'];
      if (!(pass & 1)) order.reverse();
      for (const pattern of patterns) {
        for (const variant of order) {
          const result = JSON.parse(execFileSync(process.execPath, [
            script, variant === 'old' ? before : current, variant === 'js' ? 'js-reuse' : 'reuse',
            '19200', count, pattern, ...(paired ? [before] : []),
          ], { encoding: 'utf8', env: { ...process.env, NDARX_FORCE_WASM: '1', RAYON_NUM_THREADS: '1' } }));
          assert.equal(result.tier, variant === 'js' ? 'js' : 'wasm');
          if (worker) assert(performance.now() - start < 295_000, 'load window ended');
          console.log(JSON.stringify({ load, pass, variant, ...result }));
        }
      }
    }
  } finally {
    await worker?.terminate();
  }
}
