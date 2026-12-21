import { parentPort, workerData } from 'node:worker_threads';
import { tier } from 'ndarx';
import { inspectRequest } from './contract.mjs';
import { compute } from './compute.mjs';

if (!parentPort || !Number.isSafeInteger(workerData?.generation)) throw new Error('owned worker required');
const generation = workerData.generation;
// Budget the executing generation, including attempts that fail numerically.
// A single million-row 8x8 job fits, repeated large workloads require native.
const remaining = { jobs: 100, rows: 1_000_000, inputs: 8_000_000, outputs: 8_000_000 };
function reserve(input) {
  if (workerData.expectedTier && workerData.expectedTier !== tier) {
    throw new Error('Batch worker loaded the wrong backend. Install the matching native archive or check the requested tier.');
  }
  if (tier !== 'wasm') return;
  const { rows, features, outputs } = input;
  const cost = { jobs: 1, rows, inputs: rows * features, outputs: rows * outputs };
  if (features > 16 || outputs > 16 || Object.keys(cost).some(key => cost[key] > remaining[key])) {
    throw new RangeError('Batch Wasm preview limit exceeded. Install the matching native archive for larger or repeated work.');
  }
  for (const key of Object.keys(cost)) remaining[key] -= cost[key];
}

let busy = false;
parentPort.on('message', async (message) => {
  const received = performance.now();
  if (busy || !message || message.generation !== generation || !Number.isSafeInteger(message.id)) {
    throw new Error('invalid request envelope');
  }
  busy = true;
  try {
    const input = inspectRequest(message.request);
    reserve(input);
    const workerInspectMs = performance.now() - received;
    const result = await compute(input);
    result.stages.workerInspectMs = workerInspectMs;
    const transfer = result.mode === 'full' ? [result.values.buffer]
      : ['mean', 'std', 'min', 'max'].map((key) => result[key].buffer);
    parentPort.postMessage({ id: message.id, generation, result, received, sent: performance.now() }, transfer);
  } catch (error) {
    parentPort.postMessage({ id: message.id, generation, error: {
      message: String(error?.message ?? error).slice(0, 1024), code: 'INVALID_JOB',
    } });
  } finally {
    busy = false;
  }
});
