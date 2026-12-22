// Run from the repository root. Each process measures exactly one implementation.
'use strict';
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');

const width = 8, levels = [50, 99], sizes = [32, 4096];
const milestones = [1, 8, 16, 32, 64, 128];

function input(n, phase) {
  return {
    n,
    x: Float64Array.from({ length: n * width }, (_, i) =>
      (phase && i % width === 7) || (Math.floor(i / width) + phase) % width === i % width
        ? NaN : Math.sin(i * .017 + phase) + i % 29 * .17),
    holdout: Float64Array.from({ length: Math.min(n, 256) * width }, (_, i) =>
      i % 29 === 0 ? NaN : Math.cos(i * .07) + i % 31 * .17),
  };
}

// Partition in place. The second quantile reuses the partition for the median.
function select(data, first, last, target) {
  while (first < last) {
    const pivot = data[(first + last) >>> 1];
    let i = first, j = last;
    while (i <= j) {
      while (data[i] < pivot) i++;
      while (data[j] > pivot) j--;
      if (i <= j) {
        const tmp = data[i];
        data[i++] = data[j];
        data[j--] = tmp;
      }
    }
    if (target <= j) last = j;
    else if (target >= i) first = i;
    else break;
  }
}

function jsControl(sort) {
  const scratch = new Float64Array(sizes[1]);
  return ({ x }) => {
    const result = new Float64Array(2 * width);
    for (let j = 0; j < width; j++) {
      let k = 0;
      for (let i = j; i < x.length; i += width) if (!Number.isNaN(x[i])) scratch[k++] = x[i];
      if (!k) {
        result[j] = result[j + width] = NaN;
        continue;
      }
      if (sort) scratch.subarray(0, k).sort();
      let base = 0;
      for (let p = 0; p < levels.length; p++) {
        const at = (k - 1) * levels[p] / 100, target = Math.floor(at);
        if (!sort) select(scratch, base, k - 1, target);
        const low = scratch[target];
        let high = scratch[Math.ceil(at)];
        if (!sort && at > target) {
          for (let h = target + 2; h < k; h++) if (scratch[h] < high) high = scratch[h];
        }
        result[j + p * width] = low + (high - low) * (at - target);
        base = target;
      }
    }
    return result;
  };
}

function reference({ x, holdout }) {
  return Array.from({ length: width }, (_, j) => {
    const a = Array.from(x).filter((v, i) => i % width === j && Number.isFinite(v)).sort((a, b) => a - b);
    if (!a.length) return null;
    const thresholds = levels.map(q => {
      const t = q / 100 * (a.length - 1), lo = Math.floor(t);
      return (1 - (t - lo)) * a[lo] + (t - lo) * a[Math.ceil(t)];
    });
    return [...thresholds, holdout.filter((v, i) => i % width === j && v > thresholds[1]).length];
  });
}

function check(json, expected) {
  const values = JSON.parse(json);
  assert.equal(values.length, width);
  expected.forEach((row, i) => {
    if (!row) return assert.equal(values[i], null);
    for (let j = 0; j < 2; j++) {
      assert.ok(Number.isFinite(values[i][j]) && Math.abs(values[i][j] - row[j]) < 1e-12);
    }
    assert.equal(values[i][2], row[2]);
  });
}

async function measure(route, mode, directory) {
  const inputs = sizes.map(n => [input(n, 0), input(n, 1)]);
  const saved = structuredClone(inputs);
  const start = performance.now();
  let calc, identity;
  if (route === 'sort' || route === 'quickselect') {
    calc = jsControl(route === 'sort');
  } else if (route === 'numpy-ts') {
    const np = await import(pathToFileURL(require.resolve('numpy-ts')).href);
    const q = np.array(levels);
    calc = ({ x, n }) => {
      const data = np.frombuffer(x.buffer, 'float64'), table = data.reshape([n, width]);
      const z = np.nanpercentile(table, q, 0);
      try { return new Float64Array(z.tobytes()); }
      finally { z.dispose(); table.dispose(); data.dispose(); }
    };
  } else {
    const load = createRequire(resolve(directory || resolve(__dirname, '../..'), 'package.json'));
    const n = load('ndarx');
    assert.equal(n.tier, route);
    identity = n.showRuntime().package.buildIdentity;
    if (directory) assert.equal(identity, '1074a92a415c58ad56cc55f4303846663829f334');
    calc = ({ x, n: rows }) => n.withFloat64Scope(s =>
      s.read(s.nanpercentileAlong(s.from(x, [rows, width]), levels, 0)));
  }
  const loaded = performance.now();
  function request(packet) {
    const q = calc(packet), counts = new Int32Array(width);
    for (let i = 0; i < packet.holdout.length; i++) {
      if (packet.holdout[i] > q[width + i % width]) counts[i % width]++;
    }
    return JSON.stringify(Array.from(counts, (count, j) =>
      Number.isNaN(q[j]) ? null : [q[j], q[width + j], count]));
  }

  const result = { route, identity, loadMs: loaded - start };
  if (mode === 'burst') {
    const answers = [];
    result.bursts = {};
    for (let i = 0; i < 128; i++) {
      answers.push(request(inputs[1][i & 1]));
      if (milestones.includes(i + 1)) result.bursts[i + 1] = performance.now() - start;
    }
    const oracle = inputs[1].map(reference);
    answers.forEach((json, i) => check(json, oracle[i & 1]));
  } else {
    const first = request(inputs[1][0]);
    result.firstMs = performance.now() - start;
    result.rssMiB = process.memoryUsage().rss / 1048576;
    const oracle = inputs.map(pair => pair.map(reference));
    check(first, oracle[1][0]);
    result.warm = [[], []];
    for (let i = -4; i < 18; i++) for (const t of [0, 1]) {
      const packet = inputs[t][i & 1], begin = performance.now();
      const json = request(packet), elapsed = performance.now() - begin;
      if (i >= 0) result.warm[t].push(elapsed * 1000);
      check(json, oracle[t][i & 1]);
    }
  }
  assert.deepEqual(inputs, saved);
  console.log(JSON.stringify(result));
}

function compare(args) {
  const full = args[0] === '--full';
  if (full) args.shift();
  assert.ok(args.length <= 1, 'usage: calibration.cjs [--full] [directory-containing-native-and-wasm-apps]');
  const rounds = full ? 8 : 3;
  const groups = full
    ? [['warm', 'sort', 'native', 'wasm', 'numpy-ts'], ['warm', 'quickselect', 'native']]
    : [['warm', 'quickselect', 'native', 'wasm']];
  groups.push(['burst', 'quickselect', 'native']);
  const median = values => {
    values.sort((a, b) => a - b);
    const i = Math.floor(values.length / 2);
    return (values[i] + values[values.length - 1 - i]) / 2;
  };
  console.log(process.platform, process.arch, process.version, rounds, 'fresh processes per row');
  for (const [mode, ...routes] of groups) {
    const samples = Object.fromEntries(routes.map(route => [route, []]));
    for (let i = 0; i < rounds; i++) for (let j = 0; j < routes.length; j++) {
      const route = routes[(i + j) % routes.length];
      const directory = args.length ? resolve(args[0], route) : '';
      const output = execFileSync(process.execPath, [__filename, '--child', route, mode, directory], {
        env: { ...process.env, NDARX_FORCE_WASM: route === 'wasm' ? '1' : '0' },
        encoding: 'utf8', timeout: 60000,
      });
      samples[route].push(JSON.parse(output));
    }
    console.table(routes.map(route => {
      const rows = samples[route];
      const summary = { route, revision: rows[0].identity?.slice(0, 7) ?? (rows[0].identity === null ? 'local' : '') };
      if (mode === 'burst') {
        for (const k of milestones) summary[k + ' replies (ms)'] = median(rows.map(r => r.bursts[k])).toFixed(2);
      } else {
        for (const metric of ['loadMs', 'firstMs', 'rssMiB']) {
          summary[metric] = median(rows.map(r => r[metric])).toFixed(2);
        }
        sizes.forEach((size, t) => {
          const times = rows.flatMap(r => r.warm[t]);
          const mid = median(times), tail = times[Math.ceil(.95 * times.length) - 1];
          summary[size + ' p50 / p95 (µs)'] = mid.toFixed(1) + ' / ' + tail.toFixed(1);
        });
      }
      return summary;
    }));
  }
}

if (process.argv[2] === '--child') {
  measure(...process.argv.slice(3)).catch(error => { console.error(error); process.exitCode = 1; });
} else compare(process.argv.slice(2));
