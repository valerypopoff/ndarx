import { parentPort, Worker, isMainThread } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { conditionColumns } from './condition-columns.mjs';
import {
  createPreprocessDemoSamples,
  PREPROCESS_COLUMN_COUNT as COLUMN_COUNT,
  PREPROCESS_PROJECTION_WEIGHTS as PROJECTION_WEIGHTS,
  PREPROCESS_PROJECTION_WIDTH as PROJECTION_WIDTH,
  requirePreprocessRowCount,
} from './preprocess-contract.mjs';

const require = createRequire(import.meta.url);

const errorMessage = (error) => error instanceof Error ? error.message : String(error);

const requireInput = (samples, rowCount) => {
  requirePreprocessRowCount(rowCount);
  if (!(samples instanceof Float64Array)) {
    throw new Error('preprocess worker requires Float64Array sample data');
  }
  if (samples.length !== rowCount * COLUMN_COUNT) {
    throw new Error(`preprocess worker expected ${rowCount * COLUMN_COUNT} sample values`);
  }
  for (const value of samples) {
    if (!Number.isFinite(value)) {
      throw new Error('preprocess worker rejects missing, NaN, and infinite sample values');
    }
  }
};

/** Create deterministic, non-constant, non-collinear Float64 rows without allocating at module import. */
export const createDemoSamples = createPreprocessDemoSamples;

/**
 * Execute the documented stable-root workflow. This copies JavaScript-owned input
 * into ndarx, standardizes columns, projects through a Float64 matrix, then copies
 * small results back to JavaScript. It deliberately rejects non-finite input and
 * constant columns instead of silently changing ndarx's NaN/division semantics.
 */
export const runPreprocessProjection = (samples, rowCount) => {
  requireInput(samples, rowCount);
  return projectSnapshot(new Float64Array(samples), rowCount);
};

function projectSnapshot(snapshot, rowCount) {
  const np = require('ndarx');
  conditionColumns(snapshot, COLUMN_COUNT, c => new Error(`preprocess worker rejects constant column ${c}`));
  const observations = np.fromFloat64Array(snapshot, [rowCount, COLUMN_COUNT]);
  const centers = np.mean(observations, { axis: 0 });
  const scales = np.std(observations, { axis: 0 });
  const scaleValues = np.toTypedArray(scales);
  for (const [column, scale] of scaleValues.entries()) {
    if (!Number.isFinite(scale) || scale === 0) {
      throw new Error(`preprocess worker rejects constant column ${column}`);
    }
  }
  const standardized = np.divide(np.subtract(observations, centers), scales);
  const weights = np.array(PROJECTION_WEIGHTS, [COLUMN_COUNT, PROJECTION_WIDTH], 'float64');
  const projected = np.matmul(standardized, weights);
  const standardizedMeans = np.toTypedArray(np.mean(standardized, { axis: 0 }));
  // Export only the returned row, regardless of the batch size.
  const firstProjection = np.toTypedArray(projected.getItem('0,:'));

  return {
    standardizedMeans: Array.from(standardizedMeans),
    projectionShape: [...projected.shape],
    firstProjection: Array.from(firstProjection),
  };
}

/**
 * Run the same workflow in an owned Node.js worker. Plain typed-array data is cloned
 * across the thread boundary; no native/Wasm ndarray handle is transferred. The caller
 * may abort while work is pending, and this helper always terminates the worker it creates.
 */
export const runPreprocessInWorker = (samples, rowCount, { signal } = {}) => {
  if (signal?.aborted) return Promise.reject(new Error('preprocess worker aborted before start'));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url));
    let settled = false;
    const finish = (callback) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', abort);
      worker.removeAllListeners();
      void worker.terminate().then(callback, callback);
    };
    function abort() {
      finish(() => reject(new Error('preprocess worker aborted')));
    }

    signal?.addEventListener('abort', abort, { once: true });
    worker.once('message', (message) => {
      if (message?.ok) finish(() => resolve(message.result));
      else finish(() => reject(new Error(message?.error ?? 'preprocess worker failed')));
    });
    worker.once('error', (error) => finish(() => reject(error)));
    worker.once('exit', (code) => {
      if (code !== 0) finish(() => reject(new Error(`preprocess worker exited with code ${code}`)));
    });
    // Do not pass a transfer list: the source remains a caller-owned JavaScript value.
    try {
      worker.postMessage({ samples, rowCount });
    } catch (error) {
      // Cloning can fail synchronously (for example, on a function). The worker
      // is already alive, so route this through finish to preserve ownership.
      finish(() => reject(error));
    }
  });
};

if (!isMainThread) {
  parentPort?.once('message', (message) => {
    try {
      const { samples, rowCount } = message ?? {};
      requireInput(samples, rowCount);
      // postMessage already cloned ordinary backing storage. Shared memory
      // still belongs to the sender, so never condition it in place.
      const snapshot = samples.buffer instanceof ArrayBuffer ? samples : new Float64Array(samples);
      const result = projectSnapshot(snapshot, rowCount);
      parentPort.postMessage({ ok: true, result });
    } catch (error) {
      parentPort.postMessage({ ok: false, error: errorMessage(error) });
    } finally {
      parentPort.close();
    }
  });
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rows = 4_096;
  const result = await runPreprocessInWorker(createDemoSamples(rows), rows);
  if (result.projectionShape[0] !== rows || result.projectionShape[1] !== PROJECTION_WIDTH) {
    throw new Error('preprocess worker returned an unexpected projection shape');
  }
  if (result.standardizedMeans.some((value) => Math.abs(value) > 1e-12)) {
    throw new Error('preprocess worker did not center every standardized column');
  }
  console.log('worker projection shape:', result.projectionShape);
  console.log('first projected row:', result.firstProjection.map((value) => Math.round(value * 1e6) / 1e6));
}
