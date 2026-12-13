// Grading runs outside the installed applications and never imports ndarx.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { referenceStatistics } from '../../examples/preview-consumer/analyze.mjs';
import { channels, fixtures, profile } from './application-cases.mjs';

function timings(measures, fields) {
  for (const field of fields) assert.ok(Number.isFinite(measures[field]) && measures[field] >= 0, field);
}

function represented(numbers, single, stats) {
  return numbers.map(x => {
    const value = single ? Math.fround(x) : x;
    stats.maxInputRounding = Math.max(stats.maxInputRounding, Math.abs(x - value));
    return value;
  });
}

function telemetry(data, single, stats, check, context) {
  const expected = {};
  for (const name of ['small', 'series']) {
    const lines = data[name].trim().split('\n').slice(1);
    const rounding = { maxInputRounding: 0 };
    // Parse the original decimal tokens separately from the worker's byte parser.
    const values = represented(lines.flatMap(line => line.split(',').slice(1).map(Number)), single, rounding);
    stats.maxInputRounding = Math.max(stats.maxInputRounding, rounding.maxInputRounding);
    expected[name] = { ...referenceStatistics(values, lines.length), ...rounding, rows: lines.length };
  }
  return result => {
    for (const [name, ref] of Object.entries(expected)) {
      const r = result[name];
      assert.equal(r.runtime.node, context.node);
      assert.equal(r.runtime.buildIdentity, context.revision);
      assert.equal(fileURLToPath(r.runtime.packageEntry), join(context.consumer, 'node_modules/ndarx/dist/index.js'));
      assert.equal(r.runtime.tier, context.tier);
      assert.equal(r.runtime.wasmFlavor, context.flavor);
      assert.equal(r.runtime.explicitGc, false);
      assert.equal(r.dtype, context.dtype);
      assert.equal(r.rows, ref.rows);
      assert.equal(r.maxInputRounding, ref.maxInputRounding);
      assert.equal(r.runs.length, 1);
      timings(r.runs[0].stagesMs, ['inputCopy', 'mean', 'std', 'standardize', 'transposeCopy', 'correlationMatmul']);
      assert.ok(Number.isFinite(r.maximumBudgetFraction) && r.maximumBudgetFraction >= 0 && r.maximumBudgetFraction < 1);
      assert.deepEqual(r.columns, channels);
      assert.equal(r.statistics.length, 8);
      assert.equal(r.correlationMatrix.length, 8);
      const pairs = [];
      for (let i = 0; i < 8; i++) {
        const { column, mean, populationStd } = r.statistics[i];
        assert.equal(column, channels[i]);
        const scale = ref.deviations[i];
        check(mean, ref.means[i], single ? 1e-5 * scale + 2 ** -23 * Math.abs(ref.means[i]) + 1e-6 : 1e-6);
        check(populationStd, scale, single ? 1e-5 * scale : 1e-6);
        assert.equal(r.correlationMatrix[i].length, 8);
        for (let j = 0; j < 8; j++) {
          const target = ref.correlation[i * 8 + j];
          const correlation = r.correlationMatrix[i][j];
          check(correlation, target, single ? 1e-6 + 1e-5 * Math.abs(target) : 1e-6);
          if (j > i) pairs.push({ columns: [column, channels[j]], correlation });
        }
      }
      pairs.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));
      assert.deepEqual(r.strongestCorrelations, pairs.slice(0, 5));
    }
  };
}

const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const std = (a, center) => Math.sqrt(mean(a.map(x => (x - center) ** 2)));

function projections(input, single, stats) {
  const { rows, features, outputs } = input;
  const scores = Array(rows * outputs).fill(0);
  const weights = input.weights && represented(input.weights, single, stats);
  const values = input.values && represented(input.values, single, stats);
  for (let j = 0; j < features; j++) {
    // For the generated four-phase pattern the exact population variance is
    // 5*(j+1)^2. For the nonperiodic fixture use scalar two-pass statistics.
    const column = values && Array.from({ length: rows }, (_, i) => values[i * features + j] - values[j]);
    const center = column && mean(column);
    const scale = column && std(column, center);
    for (let i = 0; i < rows; i++) {
      const z = column ? (column[i] - center) / scale : (2 * ((i + j) % 4) - 3) / Math.sqrt(5);
      for (let k = 0; k < outputs; k++) {
        const weight = weights ? weights[j * outputs + k] : (((j + 1) * (k + 3)) % 7 - 3) / 8;
        scores[i * outputs + k] += z * weight;
      }
    }
  }
  const summary = { mean: [], std: [], min: [], max: [] };
  for (let k = 0; k < outputs; k++) {
    const a = scores.filter((_, i) => i % outputs === k);
    summary.mean.push(mean(a));
    summary.std.push(std(a, mean(a)));
    summary.min.push(Math.min(...a));
    summary.max.push(Math.max(...a));
  }
  return [{ values: scores }, summary];
}

function batch(data, single, stats, check, context) {
  const expected = [data.small, data.series].flatMap(input => projections(input, single, stats)
    .map(vectors => ({ vectors, shape: [input.rows, input.outputs] })));
  return results => {
    assert.equal(results.length, expected.length);
    for (const [index, { vectors, shape }] of expected.entries()) {
      const r = results[index];
      assert.equal(r.dtype, context.dtype);
      assert.equal(r.backend.tier, context.tier);
      assert.equal(r.backend.wasmFlavor, context.flavor);
      assert.equal(r.explicitGc, false);
      assert.deepEqual(r.shape, shape);
      timings(r.stages, ['computeMs', 'exportMs', 'importMs', 'transposeCopyMs', 'endToEndMs']);
      assert.equal(r.mode, vectors.values ? 'full' : 'summary');
      let bytes = 0;
      for (const [name, targets] of Object.entries(vectors)) {
        assert.equal(r[name].length, targets.length);
        bytes += targets.length * (single ? 4 : 8);
        targets.forEach((target, i) => check(r[name][i], target, single
          ? 1e-6 + 1e-5 * Math.abs(target) : 1e-10 + 1e-10 * Math.abs(target)));
      }
      assert.equal(r.transferBytes, bytes);
    }
  };
}

// Two-pass scalar calculation on the parsed binary64 inputs. No window
// matrix, shifted-origin algorithm or shared rolling-client functions.
function financial(data, single, stats, check, context) {
  assert.equal(single, false);
  const expected = {};
  for (const name of ['small', 'series', 'near']) {
    const { csv, window } = data[name];
    const rows = csv.trim().split('\n').slice(1).map(line => line.split(','));
    const returns = rows.slice(1).map((row, i) => [1, 2].map(j => (row[j] - rows[i][j]) / rows[i][j]));
    expected[name] = rows.slice(window).map(([end], i) => {
      const pairs = returns.slice(i, i + window);
      const x = mean(pairs.map(pair => pair[0]));
      const y = mean(pairs.map(pair => pair[1]));
      let xx = 0, yy = 0, xy = 0;
      for (const [a, b] of pairs) {
        xx += (a - x) ** 2;
        yy += (b - y) ** 2;
        xy += (a - x) * (b - y);
      }
      return { end, volatilityA: Math.sqrt(xx / (window - 1)), volatilityB: Math.sqrt(yy / (window - 1)),
        covariance: xy / (window - 1) };
    });
  }
  return result => {
    for (const [name, windows] of Object.entries(expected)) {
      const r = result[name];
      assert.equal(r.dtype, 'float64');
      assert.equal(r.runtime.package.buildIdentity, context.revision);
      assert.equal(r.runtime.backend.tier, context.tier);
      assert.equal(r.runtime.backend.wasmFlavor, context.flavor);
      assert.equal(r.runtime.runtime.node, context.node);
      assert.equal(r.dates, 'daily');
      assert.equal(r.ddof, 1);
      assert.equal(r.window, data[name].window);
      assert.equal(r.observations, windows.length + r.window);
      assert.equal(r.windows.length, windows.length);
      assert.equal(r.runs.length, 1);
      timings(r.runs[0], ['computeMs', 'exportMs', 'importMs']);
      assert.equal(r.runs[0].importBytes, 16 * windows.length * r.window);
      assert.equal(r.runs[0].exportBytes, 24 * windows.length);
      windows.forEach((target, i) => {
        const actual = r.windows[i];
        assert.equal(actual.end, target.end);
        for (const field of ['volatilityA', 'volatilityB', 'covariance']) {
          const floor = field === 'covariance' ? 1e-21 : 1e-16;
          check(actual[field], target[field], floor + 1e-11 * Math.abs(target[field]));
        }
      });
    }
  };
}

const tasks = {
  F: [financial, ['missing-date', 'zero-price', 'recovered']],
  T: [telemetry, ['constant', 'malformed', 'recovered']],
  B: [batch, ['queue-full', 'queued-abort', 'invalid-job', 'recovered']],
};

export function grade(report, context) {
  const started = performance.now();
  for (const field of ['node', 'tier', 'task', 'dtype']) assert.equal(report[field], context[field], field);
  assert.equal(report.explicitGc, false);
  const [reference, controls] = tasks[context.task];
  assert.deepEqual(report.controls, controls);
  const stats = { checked: 0, maxError: 0, maxBudgetFraction: 0, maxInputRounding: 0 };
  function check(actual, target, limit) {
    const error = Math.abs(actual - target);
    assert.ok(Number.isFinite(actual) && Number.isFinite(target) && error < limit,
      'numerical mismatch at output ' + stats.checked + ': ' + actual + ' vs ' + target + ' (limit ' + limit + ')');
    stats.checked++;
    stats.maxError = Math.max(stats.maxError, error);
    stats.maxBudgetFraction = Math.max(stats.maxBudgetFraction, error / limit);
  }
  const verify = reference(fixtures(context.task), context.dtype === 'float32', stats, check, context);
  const { iterations, elapsedMs, peakRss } = report;
  assert.equal(iterations.length, profile.repeats);
  assert.ok(Number.isFinite(elapsedMs) && elapsedMs > 0 && elapsedMs < profile.deadlineMs);
  assert.ok(Number.isSafeInteger(peakRss) && peakRss < profile.peakBytes);
  for (const iteration of iterations) {
    assert.ok(Number.isSafeInteger(iteration.rss) && iteration.rss > 0 && iteration.rss <= peakRss);
    timings(iteration, ['elapsedMs']);
    verify(iteration.result);
  }
  const growth = iterations.at(-1).rss - iterations[0].rss;
  assert.ok(growth < profile.growthBytes);
  return { ...stats, elapsedMs, peakRss, growth, recoveryMs: iterations[0].elapsedMs, verificationMs: performance.now() - started };
}
