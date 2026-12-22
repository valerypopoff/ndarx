// Compare two local, built checkouts in separate Node processes. No downloads.
'use strict';
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { resolve } = require('node:path');

function measure(root, tier, label, mode) {
  const n = require(resolve(root, 'dist/index.js'));
  assert.equal(n.tier, tier);
  const data = Float64Array.from({length: 4096 * 8}, (_, i) => Math.sin(i * .017) + i % 29 * .17);
  const table = n.array(data, [4096, 8]);
  const mask = n.greater(table, 1.8);
  const list = Array.from(data), levels = [50, 99];
  const tests = {
    calibration: () => n.withFloat64Scope(s => s.read(s.nanpercentileAlong(s.from(data, [4096, 8]), levels, 0)))[0],
    stats: () => n.mean(n.std(table, {axis: 0})),
    mask: () => n.sum(table.booleanMask(mask)),
    rank: () => n.takeAlongAxis(table, n.argsort(table), 1).item([0, 0]),
    float32: label === 'before'
      ? () => n.array(list, [4096, 8]).astype('float32').item([0, 3])
      : () => n.array(list, [4096, 8], 'float32').item([0, 3]),
  };
  const names = mode === '--mask' ? ['mask'] : Object.keys(tests);
  const times = {}, answers = {};
  for (let i = -20; i < 120; i++) {
    const start = performance.now();
    for (let j = 0; j < names.length; j++) {
      const name = names[(i + j + 20) % names.length], task = tests[name];
      const t = performance.now(), answer = task(), ms = performance.now() - t;
      if (i >= 0) (times[name] ??= []).push(ms);
      if (name in answers) assert.equal(answer, answers[name]);
      else {
        assert.ok(Number.isFinite(answer));
        answers[name] = answer;
      }
    }
    if (i >= 0) (times.total ??= []).push(performance.now() - start);
  }
  return { times, answers, peakMiB: process.resourceUsage().maxRSS / 1024 };
}

function compare(before, mode) {
  assert.ok(before && (!mode || mode === '--mask'), 'Expected path to a baseline build and optional --mask');
  for (const tier of ['native', 'wasm']) {
    const samples = { before: [], after: [] };
    let reference;
    for (let i = 0; i < 11; i++) {
      for (const label of i % 2 ? ['after', 'before'] : ['before', 'after']) {
        const root = label === 'before' ? before : resolve(__dirname, '../..');
        const result = JSON.parse(execFileSync(process.execPath,
          [__filename, '--child', root, tier, label, mode || 'mixed'], {
            encoding: 'utf8', timeout: 60000,
            env: { ...process.env, NDARX_FORCE_WASM: tier === 'wasm' ? '1' : '0' },
          }));
        reference ??= result.answers;
        assert.deepEqual(result.answers, reference);
        samples[label].push(result);
      }
    }
    const report = {};
    for (const [label, runs] of Object.entries(samples)) {
      const peaks = runs.map(r => r.peakMiB).sort((a, b) => a - b);
      const entry = report[label] = { peakMiB: peaks[5].toFixed(1) };
      for (const name of Object.keys(runs[0].times)) {
        const values = runs.flatMap(run => run.times[name]).sort((a, b) => a - b);
        const mid = values.length / 2;
        const median = (values[mid - 1] + values[mid]) / 2;
        const p95 = values[Math.ceil(values.length * .95) - 1];
        entry[name] = [median, p95].map(ms => Math.round(ms * 1000)).join(' / ');
      }
    }
    console.log(process.version, tier, 'median / p95 µs');
    console.table(report);
  }
}

if (process.argv[2] === '--child') console.log(JSON.stringify(measure(...process.argv.slice(3))));
else compare(...process.argv.slice(2));
