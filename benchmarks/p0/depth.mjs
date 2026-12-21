import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate as turn } from 'node:timers/promises';
import { createRequire } from 'node:module';

const [root = '.', mode = 'direct', size = '19200', count = '256'] = process.argv.slice(2);
const rows = Number(size), rounds = Number(count);
assert(Number.isSafeInteger(rows) && rows > 0 && Number.isSafeInteger(rounds) && rounds >= 2);
assert(['direct', 'composed', 'unscoped', 'widen', 'double', 'js'].includes(mode));
const np = mode === 'js' ? null : createRequire(resolve(root, 'package.json'))('ndarx');
const { depthFrame, selectDepth, depthMask } = mode === 'js' ? {}
  : await import(pathToFileURL(resolve(root, 'examples/array-apps/depth.mjs')));
// Two passes give the client exactly sized owned buffers. Positive
// depth is also the selection flag, so no separate mask is needed.
function depthLoop(input) {
  const depth = new Float32Array(rows);
  let count = 0;
  for (let i = 0, k = 0; i < rows; i++, k += 4) {
    const z = input[k + 2], q = input[k + 3];
    if (z > 0 && z <= 8 && q >= threshold && q <= 1 &&
        Number.isFinite(input[k]) && Number.isFinite(input[k + 1])) {
      depth[i] = z;
      count++;
    }
  }
  const xyz = new Float32Array(3 * count);
  for (let i = 0, j = 0; i < rows; i++) {
    if (depth[i] === 0) continue;
    xyz[j++] = input[4 * i];
    xyz[j++] = input[4 * i + 1];
    xyz[j++] = depth[i];
  }
  return { depth, xyz };
}
function run(input) {
  if (mode === 'js') return depthLoop(input);
  if (mode === 'direct') return depthFrame(input, threshold, 8);
  if (mode === 'composed') return np.withFloat32Scope(s => {
    const table = s.from(input, [rows, 4]);
    const z = s.slice(table, ':,2');
    const keep = depthMask(s, s.slice(table, ':,0'), s.slice(table, ':,1'), z, s.slice(table, ':,3'),
      threshold, 8);
    return {
      depth: s.read(s.where(keep, z, 0)),
      xyz: s.read(s.booleanMask(table, keep, [0, 1, 2])),
    };
  });
  if (mode === 'unscoped') return selectDepth(np, np.fromFloat32Array(input, [rows, 4]), threshold, 8);
  const table = mode === 'double' ? np.fromFloat64Array(input, [rows, 4])
    : np.fromFloat32Array(input, [rows, 4]).astype('float64');
  const result = selectDepth(np, table, threshold, 8);
  if (mode === 'double') return result;
  return { depth: new Float32Array(result.depth), xyz: new Float32Array(result.xyz) };
}
const threshold = Math.fround(0.8);
function fixture(phase) {
  const input = new Float32Array(rows * 4);
  const depth = new Float32Array(rows), points = [];
  for (let i = 0; i < rows; i++) {
    const j = i + phase;
    input[4*i] = j % 113 === 0 ? NaN : (i % 160 - 80) / 80;
    input[4*i+1] = j % 197 === 0 ? Infinity : (Math.floor(i / 160) - 60) / 60;
    input[4*i+2] = j % 73 === 0 ? NaN : (j % 91) / 10;
    input[4*i+3] = j % 251 === 0 ? Infinity : (j % 51 + 50) / 100;
    const [x, y, z, q] = input.subarray(i * 4, i * 4 + 4);
    if (Number.isFinite(x) && Number.isFinite(y) && z > 0 && z <= 8 && q >= threshold && q <= 1) {
      depth[i] = z;
      points.push(x, y, z);
    }
  }
  return { input: mode === 'double' ? new Float64Array(input) : input,
    expected: { depth, xyz: new Float32Array(points) } };
}
const cases = [fixture(0), fixture(11)];
// Exposed GC selects a separate lifetime diagnostic. Do not use its
// sample times as performance data. Wasm linear memory keeps its high water.
const samples = [], checkpoints = [];
let held;
for (let i = -32; i < rounds; i++) {
  if (i % 8 === 0) await turn();
  const {input, expected} = cases[i & 1];
  const start = performance.now();
  const out = run(input);
  if (i >= 0) samples.push((performance.now() - start) * 1000);
  for (const name of ['xyz', 'depth']) {
    const values = out[name];
    assert.equal(values.length, expected[name].length);
    if (mode === 'double') {
      for (let j = 0; j < values.length; j++) assert(Object.is(values[j], expected[name][j]));
    } else assert.deepEqual(values, expected[name]);
    if (held) assert.notEqual(values.buffer, held[name].buffer);
  }
  held ??= out;
  if (global.gc && i >= 0 && ((i + 1) % 128 === 0 || i === rounds - 1)) {
    for (let j = 0; j < 3; j++) {
      global.gc();
      await turn();
    }
    const { external, arrayBuffers, heapUsed } = process.memoryUsage();
    checkpoints.push({ completed: i + 1, external, arrayBuffers, heapUsed });
  }
}
if (mode !== 'double') assert.deepEqual(held, cases[0].expected);
samples.sort((a,b) => a-b);
console.log(JSON.stringify({node:process.version, tier:np?.tier ?? 'js', mode, root, rows, rounds,
  ...(global.gc ? { checkpoints } : {
    median:samples[Math.ceil(rounds/2)-1], p95:samples[Math.ceil(rounds*.95)-1],
  }),
  peak:process.resourceUsage().maxRSS/1024}));
