import assert from 'node:assert/strict';
import { once } from 'node:events';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

// Run as the entry point. Keep the IDs in JS and the normalized corpus in one
// long-lived worker. Bound both the message size and the score matrix.
const width = 3;
const maxQueries = 8;
const ids = ['north', 'east', 'up', 'east duplicate'];

function normalize(rows: Float32Array) {
  if (!rows.length || rows.length % width) throw Error('Expected whole vectors');
  // These are private worker copies. Accumulate in JS doubles so even the
  // largest and smallest nonzero Float32 inputs have representable lengths.
  for (let i = 0; i < rows.length; i += width) {
    let squared = 0;
    for (let j = i; j < i + width; j++) squared += rows[j] * rows[j];
    if (!squared || !Number.isFinite(squared)) throw Error('Expected finite nonzero vectors');
    const length = Math.sqrt(squared);
    for (let j = i; j < i + width; j++) rows[j] /= length;
  }
  return rows;
}

async function serve() {
  const np = await import('ndarx');
  const corpus = np.array(normalize(workerData.rows), [ids.length, width]).T;
  workerData.rows = null; // The import owns a snapshot.
  parentPort!.on('message', (batch: Float32Array) => {
    try {
      const queries = np.array(normalize(batch), [batch.length / width, width]);
      const scores = np.matmul(queries, corpus);
      const indices = np.toTypedArray(np.argmax(scores, { axis: 1 }));
      parentPort!.postMessage({ matches: Array.from(indices, i => ids[i]) });
    } catch (e) {
      parentPort!.postMessage({ error: (e as Error).message });
    }
  });
}

async function run() {
  const entry = typeof __filename === 'string' ? __filename : process.argv[1];
  // This dedicated input can be transferred once. Requests below are cloned
  // instead, so callers can reuse their query buffers.
  const rows = Float32Array.of(0, 2, 0, 3, 0, 0, 0, 0, 4, 1, 0, 0);
  const worker = new Worker(entry, {
    workerData: { rows }, transferList: [rows.buffer],
  });
  // Reject overload immediately. A caller can retry later or return HTTP 429.
  let busy = false;
  async function search(batch: Float32Array): Promise<string[]> {
    if (busy) throw Error('Worker busy');
    if (batch.length > maxQueries * width) throw Error('Batch too large');
    busy = true;
    try {
      worker.postMessage(batch);
      const [reply] = await once(worker, 'message');
      if (reply.error) throw Error(reply.error);
      return reply.matches;
    } finally {
      busy = false;
    }
  }
  try {
    const batch = Float32Array.of(3, 0, 0, 0, 1, 0.1);
    const first = search(batch);
    await assert.rejects(search(batch), /busy/);
    assert.deepEqual(await first, ['east', 'north']); // First row wins ties.
    await assert.rejects(search(new Float32Array(3)), /nonzero/);
    await assert.rejects(search(Float32Array.of(NaN, 0, 1)), /nonzero/);
    await assert.rejects(search(new Float32Array((maxQueries + 1) * width)), /too large/);
    const recovered = await search(Float32Array.of(0, 0, 2));
    assert.deepEqual(recovered, ['up']);
    console.log('embeddings | nearest IDs', await first, recovered);
  } finally {
    await worker.terminate();
  }
}

if (isMainThread) {
  run().catch(e => { console.error(e); process.exitCode = 1; });
} else {
  // A startup failure must reject the parent's pending request.
  serve().catch(e => { setImmediate(() => { throw e; }); });
}
