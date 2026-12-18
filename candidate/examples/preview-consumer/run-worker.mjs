import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

// Shared by this application and the manual native-memory soak. Deadlines may
// be shortened for control-path tests, never widened to pass a workload.
export async function runBoundedWorker(url, { argv = [], timeoutMs = 300_000 } = {}) {
  assert.ok(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 300_000, 'invalid worker deadline');
  const started = performance.now();
  const intervalMs = 20;
  let lastTick = started;
  const delays = [];
  const rssBeforeWorker = process.memoryUsage().rss;
  let maximumSampledRss = rssBeforeWorker;
  const maximumAllowedRss = 1024 ** 3;
  assert.ok(rssBeforeWorker < maximumAllowedRss, 'Analysis cannot start above the 1 GiB process RSS safety limit');
  const phases = [];
  let worker;
  let timer;
  let deadline;
  let exited = false;
  let report;
  try {
    worker = new Worker(url, { argv });
    await new Promise((fulfill, reject) => {
      const sampleRss = () => {
        maximumSampledRss = Math.max(maximumSampledRss, process.memoryUsage().rss);
        if (maximumSampledRss >= maximumAllowedRss) {
          reject(new Error(`Analysis exceeded the 1 GiB process RSS safety limit (sampled ${maximumSampledRss} bytes)`));
        }
      };
      timer = setInterval(() => {
        const now = performance.now();
        delays.push(Math.max(0, now - lastTick - intervalMs));
        lastTick = now;
        sampleRss();
      }, intervalMs);
      deadline = setTimeout(() => reject(new Error('Analysis exceeded the worker deadline (at most five minutes)')), timeoutMs);
      worker.on('message', (message) => {
        if (message?.type === 'memory-phase') {
          const sample = message.sample;
          if (phases.length >= 128 || !sample || typeof sample.phase !== 'string'
              || sample.phase.length > 64 || Object.keys(sample).length > 24
              || Object.entries(sample).some(([key, value]) => key !== 'phase' && (typeof value !== 'number' || !Number.isFinite(value)))) {
            reject(new Error('Invalid or excessive worker memory trace'));
          } else {
            phases.push({ ...sample });
          }
        } else if (message?.type === 'result' && message.report && typeof message.report === 'object' && !report) {
          report = message.report;
        } else {
          reject(new Error('Invalid or duplicate worker result'));
        }
      });
      worker.once('error', reject);
      worker.once('exit', (code) => {
        exited = true;
        sampleRss();
        if (code !== 0) reject(new Error(`Analysis worker exited with code ${code}`));
        else if (!report) reject(new Error('Analysis worker exited without a report'));
        else fulfill();
      });
    });
  } catch (error) {
    // Numeric-only phase records survive a bounded stop. No partial result is
    // printed as success and no numerical arrays are kept by the parent.
    error.memoryTrace = phases;
    throw error;
  } finally {
    clearInterval(timer);
    clearTimeout(deadline);
    if (worker && !exited) await worker.terminate();
  }
  delays.sort((a, b) => a - b);
  return {
    ...report,
    mainThread: {
      elapsedMs: performance.now() - started,
      timerIntervalMs: intervalMs,
      timerTicks: delays.length,
      p99TimerDelayMs: delays.length ? delays[Math.ceil(delays.length * 0.99) - 1] : null,
      maxTimerDelayMs: delays.length ? delays.at(-1) : null,
      rssBeforeWorker,
      maximumSampledRss,
      maximumAllowedRss,
      rssAfterWorkerExit: process.memoryUsage().rss,
    },
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    // Keep CLI parsing and tier checks in the executing worker.
    const report = await runBoundedWorker(new URL('./analyze.mjs', import.meta.url), { argv: process.argv.slice(2) });
    assert.ok(['float64', 'float32'].includes(report.dtype), 'missing computation dtype');
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    console.error(JSON.stringify({ status: 'failed', error: error.message, memoryTrace: error.memoryTrace ?? [] }, null, 2));
    process.exitCode = 1;
  }
}
