// One local process per mode. Run after building both release runtimes.
// node benchmarks/embedding-search.mjs js|column|vector|batch|worker|scoped|scoped-worker
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const mode = isMainThread ? process.argv[2] : workerData.mode;
assert.ok(['js', 'column', 'vector', 'batch', 'worker', 'scoped', 'scoped-worker'].includes(mode));
const rows = 8192, width = 384, batch = 8;
const warmups = 12, samples = 64;
const expected = i => Array.from({ length: batch }, (_, j) => (i * 853 + j * 701) % rows);

function unit(vector) {
  let sum = 0;
  for (const x of vector) sum += x * x;
  const length = Math.sqrt(sum);
  for (let j = 0; j < vector.length; j++) vector[j] /= length;
}

function inputs() {
  let state = 42;
  const data = new Float32Array(rows * width);
  for (let i = 0; i < data.length; i += width) {
    for (let j = i; j < i + width; j++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      data[j] = state / 2147483648 - 1;
    }
    unit(data.subarray(i, i + width));
  }
  const queries = Array.from({ length: warmups + samples }, (_, i) => {
    const q = new Float32Array(batch * width);
    expected(i).forEach((row, j) => {
      const vector = q.subarray(j * width, (j + 1) * width);
      vector.set(data.subarray(row * width, (row + 1) * width));
      vector[j] += 0.01;
      unit(vector);
    });
    return q;
  });
  return { data, queries };
}

// Stream eight dot products per corpus row with Number accumulators.
// Keep only the winning index, avoiding an intermediate score matrix.
function baseline(data) {
  return batchData => {
    const [a,b,c,d,e,f,g,h] = Array.from({ length: batch }, (_, i) =>
      batchData.subarray(i * width, (i + 1) * width));
    const ids = Array(batch).fill(-1);
    const scores = new Float64Array(batch);
    const best = new Float64Array(batch).fill(-Infinity);
    for (let row = 0; row < rows; row++) {
      let s0=0, s1=0, s2=0, s3=0, s4=0, s5=0, s6=0, s7=0;
      for (let j = 0; j < width; j++) {
        const x = data[row * width + j];
        s0 += x*a[j]; s1 += x*b[j]; s2 += x*c[j]; s3 += x*d[j];
        s4 += x*e[j]; s5 += x*f[j]; s6 += x*g[j]; s7 += x*h[j];
      }
      scores[0]=s0; scores[1]=s1; scores[2]=s2; scores[3]=s3;
      scores[4]=s4; scores[5]=s5; scores[6]=s6; scores[7]=s7;
      for (let j = 0; j < batch; j++) {
        if (scores[j] > best[j]) { best[j] = scores[j]; ids[j] = row; }
      }
    }
    return ids;
  };
}

async function setup(data) {
  if (mode === 'js') return { search: baseline(data), tier: 'js' };
  const np = await import('../dist/index.js');
  const corpus = np.array(data, [rows, width]);
  const index = corpus.T;
  function search(q) {
    if (mode === 'scoped') {
      return np.withFloat32Scope(s => {
        const scores = s.matmul(s.from(q, [batch, width]), s.borrow(index));
        return Array.from(s.readIndices(s.argmax(scores, { axis: 1 })));
      });
    }
    if (mode === 'batch') {
      const scores = np.matmul(np.array(q, [batch, width]), index);
      return np.argmax(scores, { axis: 1 }).tolist();
    }
    return Array.from({ length: batch }, (_, j) => {
      const view = q.subarray(j * width, (j + 1) * width);
      const query = mode === 'column' ? np.fromFloat32Array(view, [width, 1]) : np.array(view);
      return np.argmax(np.matmul(corpus, query));
    });
  }
  return { search, tier: np.tier };
}

function percentiles(values) {
  values.sort((a, b) => a - b);
  return [0.5, 0.95].map(p => +values[Math.ceil(values.length * p) - 1].toFixed(3));
}

if (!isMainThread) {
  const { search, tier } = await setup(workerData.data);
  workerData.data = null;
  parentPort.on('message', q => parentPort.postMessage(search(q)));
  parentPort.postMessage(tier);
} else {
  const { data, queries } = inputs();
  const worker = mode.endsWith('worker') ? new Worker(new URL(import.meta.url), {
    workerData: { data, mode: mode === 'worker' ? 'batch' : 'scoped' },
    transferList: [data.buffer],
  }) : null;
  try {
    const { search, tier } = worker ? {
      tier: (await once(worker, 'message'))[0],
      async search(q) {
        const reply = once(worker, 'message');
        worker.postMessage(q);
        return (await reply)[0];
      },
    } : await setup(data);
    const latency = [], callback = [];
    for (const [i, q] of queries.entries()) {
      const start = performance.now();
      const pending = new Promise(resolve => setImmediate(() => resolve(performance.now() - start)));
      const ids = await search(q);
      const elapsed = performance.now() - start;
      const delay = await pending;
      assert.deepEqual(ids, expected(i));
      if (i >= warmups) { latency.push(elapsed); callback.push(delay); }
    }
    console.log(JSON.stringify({ node: process.version, tier, mode, samples,
      ms: percentiles(latency), callbackMs: percentiles(callback),
      peakMiB: +(process.resourceUsage().maxRSS / 1024).toFixed(1) }));
  } finally {
    await worker?.terminate();
  }
}
