// Diagnostic preload for the real application worker. Send only numbers
// on a private port, never arrays or messages on the application channel.
import assert from 'node:assert/strict';
import { channel } from 'node:diagnostics_channel';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { PerformanceObserver } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { workerData } from 'node:worker_threads';
import { readNativeMemorySnapshot } from './native-memory-soak.mjs';

const { consumer, port, jobs } = workerData;
const entry = resolve(consumer, 'batch-preprocessing/worker.mjs');
const require = createRequire(entry);
const raw = require(resolve(consumer, 'node_modules/ndarx/index.js'));
assert.equal(require('ndarx').tier, 'native');
assert.equal(Object.keys(require.cache).filter(file => file.endsWith('.node')).length, 1);
readNativeMemorySnapshot(raw);

function snapshot() {
  const { liveBytes, liveWrappers, pooledBytes, finalizedWrappers, finalizerNanos } = readNativeMemorySnapshot(raw);
  const memory = workerData.retention && process.memoryUsage();
  const { user, system } = process.threadCpuUsage();
  const [, wait] = readFileSync('/proc/thread-self/schedstat', 'utf8').trim().split(/\s+/);
  const waitNs = Number(wait);
  assert.ok(Number.isSafeInteger(waitNs) && waitNs >= 0);
  return { at: performance.now(), cpuUs: user + system, waitNs,
    liveBytes, pooledBytes, finalizedWrappers, finalizerNanos,
    ...(memory && { liveWrappers, heapUsed: memory.heapUsed, arrayBuffers: memory.arrayBuffers }) };
}

const gc = [];
function collect(entries) {
  for (const { startTime, duration } of entries) gc.push([startTime, startTime + duration]);
}
const observer = new PerformanceObserver(list => collect(list.getEntries()));
observer.observe({ entryTypes: ['gc'] });
const phases = channel('ndarx.batch.projection');
const intervals = [];
let start;
function record(phase) {
  if (intervals.length === jobs) {
    // Wait through the first recovery request so the observer can deliver
    // late events from the last measured job. Exclude all recovery work.
    if (phase !== 'exported') return;
    phases.unsubscribe(record);
    collect(observer.takeRecords());
    observer.disconnect();
    port.postMessage({ intervals, gc });
    port.close();
  } else if (phase === 'received') {
    assert.equal(start, undefined);
    start = snapshot();
  } else if (phase === 'exported') {
    assert.ok(start);
    intervals.push([start, snapshot()]);
    start = undefined;
  }
}
phases.subscribe(record);
await import(pathToFileURL(entry));
