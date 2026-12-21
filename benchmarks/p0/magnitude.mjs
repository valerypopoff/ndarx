import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate as turn } from 'node:timers/promises';

const [root = '.', mode = 'levels', count = '512'] = process.argv.slice(2);
const np = createRequire(resolve(root, 'package.json'))('ndarx');
const load = name => import(pathToFileURL(resolve(root, 'examples/array-apps', name + '.mjs')));
const rounds = Number(count);
assert(Number.isSafeInteger(rounds) && rounds >= 2);
let run, check;
if (mode === 'levels' || mode === 'composed') {
  const { vibrationLevels } = mode === 'levels' ? await load('signal') : {};
  const frames = [1, 2].map(scale => Float64Array.from({ length: 4096 * 3 },
    (_, i) => scale * [3, -4, 0, -3, 4, 0][i % 6]));
  run = i => mode === 'levels' ? vibrationLevels(frames[i]) : np.withFloat64Scope(s => {
    const frame = s.from(frames[i], [4096, 3]);
    const axes = s.read(s.meanAlong(s.multiply(frame, frame), 0));
    for (let j = 0; j < 3; j++) axes[j] = Math.sqrt(axes[j]);
    return { axes, resultant: Math.hypot(...axes) };
  });
  check = (out, i) => {
    assert.deepEqual(out.axes, Float64Array.of(3 * (i + 1), 4 * (i + 1), 0));
    assert.equal(out.resultant, 5 * (i + 1));
  };
} else {
  assert(['regression', 'mixed'].includes(mode));
  const { fitPowerModel } = await load('regression');
  const model = fitPowerModel(Float64Array.of(0, 1), Float64Array.of(0, 0));
  const x = new Float64Array(100000);
  const amplitudes = mode === 'mixed' ? [3, 2 ** 700, 0, 2 ** -700] : [3, 4];
  const targets = amplitudes.map(a => x.map((_, i) => i & 1 ? a : -a));
  run = (_, j) => model.run(x, targets[j % targets.length]);
  check = (out, _, j) => {
    const a = amplitudes[j % targets.length];
    assert.equal(out.rmse, a);
    assert.equal(out.residuals[99999], a);
    assert.equal(out.predictions[0], 0);
  };
}
const times = [];
let held;
for (let j = 0; j < rounds + 64; j++) {
  if (!(j % 8)) await turn();
  const start = performance.now();
  const out = run(j & 1, j);
  if (j >= 64) times.push(1000 * (performance.now() - start));
  check(out, j & 1, j);
  held ??= out;
}
check(held, 0, 0);
if (held.residuals && np.rms) assert.equal(np.rms(held.residuals), held.rmse);
times.sort((a, b) => a - b);
console.log(JSON.stringify({ node: process.version, tier: np.tier, root, mode, rounds,
  median: times[Math.ceil(rounds / 2) - 1], p95: times[Math.ceil(rounds * .95) - 1],
  peakMiB: process.resourceUsage().maxRSS / 1024 }));
