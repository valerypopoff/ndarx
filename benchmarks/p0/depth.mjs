import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate as turn } from 'node:timers/promises';
import { createRequire } from 'node:module';

const [root = '.', mode = 'direct', size = '19200', count = '256', pattern = 'standard'] = process.argv.slice(2);
assert(['standard', 'mixed', 'dense', 'sparse', 'irregular'].includes(pattern));
const rows = Number(size), rounds = Number(count);
assert(Number.isSafeInteger(rows) && rows > 0 && Number.isSafeInteger(rounds) && rounds >= 2);
assert(['direct', 'reuse', 'composed', 'unscoped', 'widen', 'double', 'js', 'js-reuse'].includes(mode));
const scratch = mode.endsWith('reuse') ? { aligned: new Float32Array(rows), selected: new Float32Array(rows * 3) } : undefined;
const np = mode.startsWith('js') ? null : createRequire(resolve(root, 'package.json'))('ndarx');
const { depthFrame, selectDepth, depthMask } = !np ? {}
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
  if (mode === 'js-reuse') {
    const { aligned: depth, selected } = scratch;
    let j = 0;
    for (let i = 0, k = 0; i < rows; i++, k += 4) {
      const z = input[k + 2], q = input[k + 3];
      if (z > 0 && z <= 8 && q >= threshold && q <= 1 &&
          Number.isFinite(input[k]) && Number.isFinite(input[k + 1])) {
        depth[i] = z;
        selected[j++] = input[k];
        selected[j++] = input[k + 1];
        selected[j++] = z;
      } else depth[i] = 0;
    }
    return { depth, xyz: selected.subarray(0, j) };
  }
  if (mode === 'reuse') return depthFrame(input, threshold, 8, scratch);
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
function fixture(phase, density) {
  let seed = phase + 1;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  const input = new Float32Array(rows * 4);
  const depth = new Float32Array(rows);
  let kept = 0;
  for (let i = 0; i < rows; i++) {
    const j = i + phase;
    input[4*i] = j % 113 === 0 ? NaN : (i % 160 - 80) / 80;
    input[4*i+1] = j % 197 === 0 ? Infinity : (Math.floor(i / 160) - 60) / 60;
    input[4*i+2] = j % 73 === 0 ? NaN : (j % 91) / 10;
    input[4*i+3] = j % 251 === 0 ? Infinity : (j % 51 + 50) / 100;
    if (density === 'irregular') {
      input[4*i+2] = random() * 9;
      input[4*i+3] = 0.5 + random() * 0.5;
    } else if (density === 'dense') {
      input[4*i+2] = 1 + (j % 70) / 10;
      input[4*i+3] = 1;
    } else if (density === 'sparse') input[4*i+3] = j % 31 ? 0 : 1;
    const x = input[4*i], y = input[4*i+1], z = input[4*i+2], q = input[4*i+3];
    if (Number.isFinite(x) && Number.isFinite(y) && z > 0 && z <= 8 && q >= threshold && q <= 1) {
      depth[i] = z;
      kept++;
    }
  }
  // Build the oracle without a growing JS list or a subarray per pixel.
  // Setup contributes to process peak RSS even though it is outside timing.
  const xyz = new Float32Array(kept * 3);
  for (let i = 0, p = 0; i < rows; i++) {
    if (!depth[i]) continue;
    for (let j = 0; j < 3; j++) xyz[p++] = input[4*i+j];
  }
  return { input: mode === 'double' ? new Float64Array(input) : input, expected: { depth, xyz } };
}
const cases = pattern === 'mixed'
  ? [fixture(0, 'sparse'), fixture(11, 'dense'), fixture(3), fixture(7)]
  : [fixture(0, pattern), fixture(11, pattern)];
// Optional control for host load. Alternate which build sees a frame
// first every four calls so all mixed phases see both orders.
if (process.argv[7]) {
  assert.equal(mode, 'reuse');
  const before = await import(pathToFileURL(resolve(process.argv[7], 'examples/array-apps/depth.mjs')));
  const samples = [[], []];
  for (let i = -512; i < rounds; i++) {
    if (i % 8 === 0) await turn();
    const { input, expected } = cases[i & (cases.length - 1)];
    for (let j = 0; j < 2; j++) {
      const version = j ^ ((i >> 2) & 1);
      const fn = version ? depthFrame : before.depthFrame;
      const start = performance.now();
      const out = fn(input, threshold, 8, scratch);
      if (i >= 0) samples[version].push((performance.now() - start) * 1000);
      assert.deepEqual(out.depth, expected.depth);
      assert.deepEqual(out.xyz, expected.xyz);
    }
  }
  const [previous, current] = samples.map(values => {
    values.sort((a, b) => a - b);
    return { median: values[Math.ceil(rounds / 2) - 1], p95: values[Math.ceil(rounds * .95) - 1] };
  });
  console.log(JSON.stringify({ node: process.version, tier: np.tier, pattern, rows, rounds, previous, current }));
} else {
  await measure();
}

async function measure() {
  // Exposed GC selects a separate lifetime diagnostic. Do not use its
  // sample times as performance data. Wasm linear memory keeps its high water.
  const samples = [], checkpoints = [];
  let held;
  for (let i = -32; i < rounds; i++) {
    if (i % 8 === 0) await turn();
    const {input, expected} = cases[i & (cases.length - 1)];
    const start = performance.now();
    const out = run(input);
    if (i >= 0) samples.push((performance.now() - start) * 1000);
    for (const name of ['xyz', 'depth']) {
      const values = out[name];
      assert.equal(values.length, expected[name].length);
      if (mode === 'double') {
        for (let j = 0; j < values.length; j++) assert(Object.is(values[j], expected[name][j]));
      } else assert.deepEqual(values, expected[name]);
      if (scratch) assert.equal(values.buffer, (name === 'depth' ? scratch.aligned : scratch.selected).buffer);
      else if (held) assert.notEqual(values.buffer, held[name].buffer);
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
  if (!scratch && mode !== 'double') assert.deepEqual(held, cases[0].expected);
  samples.sort((a,b) => a-b);
  console.log(JSON.stringify({node:process.version, tier:np?.tier ?? 'js', mode, root, rows, rounds, pattern,
    ...(global.gc ? { checkpoints } : {
      median:samples[Math.ceil(rounds/2)-1], p95:samples[Math.ceil(rounds*.95)-1],
    }),
    peak:process.resourceUsage().maxRSS/1024}));
}
