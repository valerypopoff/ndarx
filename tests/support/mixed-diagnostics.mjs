import assert from 'node:assert/strict';

// Keep both shapes separate. In a wide-first run the even-numbered
// endpoints used by the growth check are all narrow responses.
export function retentionWindows({ samples, trace, first }, width) {
  assert.ok(Number.isSafeInteger(width) && width > 0);
  assert.ok(samples.length && samples.length % (2 * width) === 0);
  if (trace) assert.equal(trace.intervals.length, samples.length);
  function range(values) {
    assert.ok(values.every(x => Number.isSafeInteger(x) && x >= 0));
    values.sort((a, b) => a - b);
    const mid = values.length / 2;
    return { min: values[0], median: (values[Math.ceil(mid) - 1] + values[Math.floor(mid)]) / 2,
      max: values.at(-1) };
  }
  const windows = [];
  for (let offset = 0; offset < samples.length; offset += 2 * width) {
    const window = { throughJob: offset + 2 * width };
    for (const shape of ['wide', 'narrow']) {
      const indices = Array.from({ length: width }, (_, i) => offset + 2 * i + Number(shape !== first));
      for (const j of indices) {
        assert.equal(samples[j].shape, shape);
        assert.equal(samples[j].pair, Math.floor(j / 2) + 1);
      }
      const stats = { rss: range(indices.map(j => samples[j].rss)) };
      if (trace) {
        // At entry the preceding job has replied. Its pending finalizers
        // can still run, so inspect the floor as well as the median.
        for (const key of ['liveBytes', 'pooledBytes', 'liveWrappers', 'heapUsed', 'arrayBuffers']) {
          stats[key] = range(indices.map(j => trace.intervals[j][0][key]));
        }
      }
      window[shape] = stats;
    }
    windows.push(window);
  }
  return windows;
}

// Intersect GC events with the worker's monotonic clock interval. A
// nested event must not count twice. Gaps between jobs belong to neither.
function gcTime(events, start, end) {
  let total = 0, cursor = start;
  for (const [from, to] of events) {
    if (from >= end) break;
    total += Math.max(0, Math.min(to, end) - Math.max(from, cursor));
    cursor = Math.max(cursor, to);
  }
  return total;
}

function delta(start, end, key) {
  assert.ok(Number.isSafeInteger(start[key]) && Number.isSafeInteger(end[key])
    && end[key] >= start[key] && start[key] >= 0, 'invalid counter ' + key);
  return end[key] - start[key];
}

export function diagnosticPairs({ samples, trace }, warmupPairs) {
  assert.equal(trace.intervals.length, samples.length);
  assert.equal(samples.length % 2, 0);
  const events = trace.gc.toSorted((a, b) => a[0] - b[0]);
  for (const [from, to] of events) assert.ok(Number.isFinite(to) && from >= 0 && from <= to);
  const pairs = [];
  for (let i = 0; i < samples.length; i += 2) {
    const pair = i / 2 + 1;
    const result = { wallMs: 0, workerMs: 0, cpuMs: 0, waitMs: 0, gcMs: 0,
      finalizerMs: 0, gapFinalizerMs: 0, finalized: 0 };
    assert.notEqual(samples[i].shape, samples[i + 1].shape);
    for (const j of [i, i + 1]) {
      const [start, end] = trace.intervals[j];
      const prev = j ? trace.intervals[j - 1][1] : start;
      assert.equal(samples[j].pair, pair);
      assert.ok(start.at >= prev.at && end.at > start.at);
      result.wallMs += samples[j].endToEndMs;
      result.workerMs += end.at - start.at;
      result.cpuMs += delta(start, end, 'cpuUs') / 1e3;
      result.waitMs += delta(start, end, 'waitNs') / 1e6;
      result.gcMs += gcTime(events, start.at, end.at);
      result.finalizerMs += delta(start, end, 'finalizerNanos') / 1e6;
      result.gapFinalizerMs += delta(prev, start, 'finalizerNanos') / 1e6;
      result.finalized += delta(start, end, 'finalizedWrappers');
    }
    if (pair > warmupPairs) pairs.push(result);
  }
  return pairs;
}

export function summarizeDiagnostics(report, warmupPairs) {
  const pairs = diagnosticPairs(report, warmupPairs);
  assert.ok(pairs.length >= 3);
  const median = rows => Object.fromEntries(Object.keys(rows[0]).map(key => {
    const sorted = rows.map(r => r[key]).sort((a, b) => a - b);
    const mid = sorted.length / 2;
    return [key, (sorted[Math.ceil(mid) - 1] + sorted[Math.floor(mid)]) / 2];
  }));
  const slow = pairs.toSorted((a, b) => b.wallMs - a.wallMs).slice(0, 3);
  const { liveBytes, pooledBytes } = report.trace.intervals.at(-1)[1];
  return { first: report.first, concurrent: report.concurrent, typical: median(pairs),
    slowestThree: median(slow), liveBytes, pooledBytes, rss: report.samples.at(-1).rss };
}
