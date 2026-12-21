// Run each build in its own process. Time one stage per case and the
// complete import -> sensor columns -> chronological batches -> export job.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { createMemoryTrace } from '../../examples/preview-consumer/memory-trace.mjs';

const [root = '.', mode = 'pipeline', count = '30'] = process.argv.slice(2);
const iterations = Number(count);
assert(Number.isSafeInteger(iterations) && iterations > 0, 'expected a positive iteration count');
assert(process.argv[5] === undefined || process.argv[5] === 'trace');
const traceMemory = process.argv[5] === 'trace' ? createMemoryTrace() : null;
if (traceMemory) assert(1 + Math.floor(iterations / 10) <= 128, 'memory trace would exceed its sample bound');
traceMemory?.install();
const np = createRequire(resolve(root, 'package.json'))('ndarx');
traceMemory?.restore();
const lines = readFileSync(new URL('./telemetry.csv', import.meta.url), 'utf8').trim().split(/\r?\n/);
assert.equal(lines.shift(), 'rss,heapTotal,heapUsed,external,arrayBuffers');
const trace = lines.map(line => line.split(',').map(Number));
const rows = 128000, width = 5, batches = 16, chunk = rows / batches;
const data = Float64Array.from({ length: rows * width }, (_, j) => trace[(Math.floor(j / width) + Math.floor(j / (chunk * width))) % trace.length][j % width]);
const split = (a, n, start, end) => Float64Array.from({ length: n * (end - start) },
  (_, j) => a[Math.floor(j / (end - start)) * width + start + j % (end - start)]);
const parts = Array.from({ length: batches }, (_, i) => data.subarray(i * chunk * width, (i + 1) * chunk * width));
const feeds = parts.map(a => [split(a, chunk, 0, 3), split(a, chunk, 3, 5)]);
const matrix = (a, n) => np.fromFloat64Array(a, [n, a.length / n]);
const columns = (left, right) => np.concatenate([left, right], { axis: 1 });
const crop = () => np.toTypedArray(np.concatenate(
  parts.map(a => matrix(a, chunk).getItem(':,:3'))));
const merge = () => np.concatenate(feeds.map(([l, r]) => columns(matrix(l, chunk), matrix(r, chunk))));
const mixed = ['mixed', 'held', 'read-pair'].includes(mode);
// Load the experimental entry point in both comparison arms. The example
// imports the workspace package, so do not mix it with a saved build.
const streams = mode === 'frame-streams' || mode === 'slide-streams';
const sliding = ['slide-held', 'slide-streams', 'slide', 'slide-owned', 'slide-set'].includes(mode);
const prepared = mode === 'frame-held' || mode === 'slide-held';
const frameMode = prepared || streams || sliding || mode === 'frame' || mode === 'frame-owned';
if (frameMode) assert.equal(resolve(root), resolve('.'));
const app = frameMode ? await import('../../examples/array-apps/telemetry-frame.mjs') : null;
const sink = prepared || streams || mode === 'frame' || mode === 'slide'
  ? app.telemetryFrame(chunk, width, batches, streams ? 3 : undefined) : null;
function setup() {
  switch (mode) {
    case 'rows': {
      const inputs = parts.map(a => matrix(a, chunk));
      return () => np.concatenate(inputs);
    }
    case 'columns': {
      const l = matrix(split(data, rows, 0, 3), rows), r = matrix(split(data, rows, 3, 5), rows);
      return () => columns(l, r);
    }
    case 'views': {
      const a = matrix(data, rows), l = a.getItem(':,:3'), r = a.getItem(':,3:');
      return () => columns(l, r);
    }
    case 'read': {
      const a = merge();
      return () => np.toTypedArray(a);
    }
    case 'frame-held':
    case 'slide-held': {
      const blocks = feeds.map(([l, r]) => columns(matrix(l, chunk), matrix(r, chunk)));
      if (mode === 'frame-held') return () => sink.reset(blocks);
      sink.reset(blocks);
      let next = 0;
      return () => sink.append(blocks[next++ % batches]);
    }
    case 'frame-streams': return () => sink.reset(feeds);
    case 'slide-streams': {
      sink.reset(feeds);
      let next = 0;
      return () => sink.append(feeds[next++ % batches]);
    }
    case 'slide':
    case 'slide-owned':
    case 'slide-set': {
      const block = ([l, r]) => columns(matrix(l, chunk), matrix(r, chunk));
      const history = mode === 'slide-owned' ? feeds.map(block) : null;
      let next = 0;
      if (mode === 'slide-owned') return () => {
        history.shift();
        history.push(block(feeds[next++ % batches]));
        return np.toTypedArray(np.concatenate(history));
      };
      if (mode === 'slide-set') {
        const frame = new Float64Array(data.length);
        feeds.map(block).forEach((batch, index) => frame.set(np.toTypedArray(batch), index * chunk * width));
        return () => {
          const newest = np.toTypedArray(block(feeds[next++ % batches]));
          frame.copyWithin(0, chunk * width);
          frame.set(newest, frame.length - newest.length);
          return frame;
        };
      }
      sink.reset(feeds.map(block));
      return () => sink.append(block(feeds[next++ % batches]));
    }
    case 'frame':
    case 'frame-owned': return () => {
      const blocks = feeds.map(([l, r]) => columns(matrix(l, chunk), matrix(r, chunk)));
      return mode === 'frame' ? sink.reset(blocks) : np.toTypedArray(np.concatenate(blocks));
    };
    case 'pipeline': return () => np.toTypedArray(merge());
    // Deliver RSS and heap fields only from the chronological batches.
    case 'cropped': return crop;
    case 'mixed': return i => i % 2 ? crop() : np.toTypedArray(merge());
    case 'held':
    case 'read-pair': {
      const streams = feeds.map(([l, r]) => [matrix(l, chunk), matrix(r, chunk)]);
      const complete = parts.map(a => matrix(a, chunk));
      const join = i => i % 2
        ? np.concatenate(complete.map(a => a.getItem(':,:3')))
        : np.concatenate(streams.map(([l, r]) => columns(l, r)));
      if (mode === 'held') return i => np.toTypedArray(join(i));
      const results = [join(0), join(1)];
      return i => np.toTypedArray(results[i & 1]);
    }
    case 'reuse': {
      const out = new Float64Array(data.length);
      return () => {
        let j = 0;
        for (const [l, r] of feeds) {
          for (let i = 0; i < chunk; i++) {
            out[j++] = l[i * 3]; out[j++] = l[i * 3 + 1]; out[j++] = l[i * 3 + 2];
            out[j++] = r[i * 2]; out[j++] = r[i * 2 + 1];
          }
        }
        return out;
      };
    }
    default: throw new RangeError('unknown workload');
  }
}
const run = setup(), samples = [], checkpoints = [];
const full = Buffer.from(data.buffer);
const subset = mode === 'cropped' || mixed ? Buffer.from(split(data, rows, 0, 3).buffer) : null;
for (let i = -6; i < iterations; i++) {
  const start = performance.now();
  const result = run(i);
  if (i >= 0) samples.push(performance.now() - start);
  const out = result instanceof Float64Array ? result : np.toTypedArray(result);
  const expected = mode === 'cropped' || (mixed && i % 2) ? subset : full;
  const bytes = Buffer.from(out.buffer, out.byteOffset, out.byteLength);
  if (sliding) {
    const offset = ((i + 7) % batches) * chunk * width * 8;
    assert.equal(bytes.length, full.length);
    assert(bytes.subarray(0, full.length - offset).equals(full.subarray(offset)));
    assert(bytes.subarray(full.length - offset).equals(full.subarray(0, offset)));
  } else assert(expected.equals(bytes));
  out[0] = NaN;
  await turn();
  if (i === -1 || (i + 1) % 10 === 0) {
    checkpoints.push(traceMemory ? traceMemory.capture(String(i + 1)) : process.memoryUsage.rss());
    if (mode === 'mixed' && i === 59) {
      const a = matrix(parts[0], chunk);
      assert.throws(() => np.concatenate([a, a.getItem(':,:2')]), np.NdarxError);
      assert.equal(a.item([0, 0]), data[0]);
    }
  }
}
console.log(JSON.stringify({ node: process.version, tier: np.tier, flavor: np.wasmTierFlavor, root, mode,
  samples: traceMemory ? undefined : samples, checkpoints, peakKiB: process.resourceUsage().maxRSS }));
