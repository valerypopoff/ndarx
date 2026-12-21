// Start the real installed worker with a local diagnostic subscriber.
// Its private channel is independent of the application's reply protocol.
import assert from 'node:assert/strict';
import { channel } from 'node:diagnostics_channel';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { workerData } from 'node:worker_threads';
import { readNativeMemorySnapshot } from './native-memory-soak.mjs';

const { consumer, port, summaries } = workerData;
const entry = resolve(consumer, 'batch-preprocessing/worker.mjs');
const require = createRequire(entry);
const raw = require(resolve(consumer, 'node_modules/ndarx/index.js'));
readNativeMemorySnapshot(raw);
assert.equal(require('ndarx').tier, 'native');
assert.equal(Object.keys(require.cache).filter(file => file.endsWith('.node')).length, 1);

let job = 1;
const phases = channel('ndarx.batch.projection');
const samples = [];
function record(phase) {
  const { rss, external, arrayBuffers, heapUsed } = process.memoryUsage();
  samples.push({ phase, rss, highWaterBytes: process.resourceUsage().maxRSS * 1024,
    external, arrayBuffers, heapUsed, ...readNativeMemorySnapshot(raw) });
  if (phase !== 'exported') return;
  port.postMessage({ job, samples });
  samples.length = 0;
  if (job++ === summaries) {
    phases.unsubscribe(record);
    port.close();
  }
}
phases.subscribe(record);
await import(pathToFileURL(entry));
