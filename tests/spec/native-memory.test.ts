import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tier } from '../../js/index.js';
import {
  compositionGrowth, NATIVE_MEMORY_FIELDS, readNativeMemorySnapshot, SOAK_ROWS, validateSoak, validateSynchronousSoak,
} from '../support/native-memory-soak.mjs';
import { diagnosticPairs, retentionWindows, summarizeDiagnostics } from '../support/mixed-diagnostics.mjs';
import { EXPORT_LENGTHS, finishExportReport, validateExportSamples, verifyValues } from '../support/native-export-soak.mjs';

const child = fileURLToPath(new URL('../support/native-memory-child.mjs', import.meta.url));
const run = (mode: string, flag?: '--expose-gc' | '--no-concurrent-marking') => {
  const env: NodeJS.ProcessEnv = { ...process.env, NDARX_FORCE_WASM: '' };
  // A caller's NODE_OPTIONS must not silently expose GC in the ordinary test.
  delete env.NODE_OPTIONS;
  const result = spawnSync(process.execPath, [
    ...(flag ? [flag] : []), child, mode,
  ], { env, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  expect(result.error, result.error?.message).toBeUndefined();
  expect(result.status, result.stderr || result.stdout).toBe(0);
  return JSON.parse(result.stdout.trim());
};

// CI must never turn a missing native binary into a successful skipped suite.
it('loads the backend selected by the integration job', () => {
  const expected = process.env.NDARX_EXPECT_TIER;
  if (expected) expect(tier).toBe(expected);
  if (process.env.NDARX_FORCE_WASM === '1') expect(tier).toBe('wasm');
  expect(['native', 'wasm']).toContain(tier);
});

describe('mixed worker attribution', () => {
  function fixture() {
    const samples = [100, 100, 20, 30, 35, 40, 20, 20, 25, 35].map((endToEndMs, i) => ({
      pair: Math.floor(i / 2) + 1, shape: i % 2 ? 'narrow' : 'wide', endToEndMs, rss: 100 + i,
    }));
    const snapshot = (at: number) => ({ at, cpuUs: at * 500, waitNs: at * 1000,
      finalizerNanos: at * 100, finalizedWrappers: at, liveBytes: at * 2, pooledBytes: 16 });
    const intervals = samples.map((_, i) => [snapshot(i * 20), snapshot(i * 20 + 10)]);
    const gc = [[48, 63], [41, 42], [35, 45], [53, 54]];
    return { first: 'wide', concurrent: true, samples, trace: { intervals, gc } };
  }

  it('clips overlapping GC to each job and separates inter-job finalization from the measured work', () => {
    const report = fixture();
    const pairs = diagnosticPairs(report, 1);
    expect(pairs).toHaveLength(4);
    // [40,45], [48,50] and [60,63]. Ignore nested events and the gap.
    expect(pairs[0]).toEqual({ wallMs: 50, workerMs: 20, cpuMs: 10, waitMs: 0.02,
      gcMs: 10, finalizerMs: 0.002, gapFinalizerMs: 0.002, finalized: 20 });
    const summary = summarizeDiagnostics(report, 1);
    expect(summary.typical.wallMs).toBe(55);
    expect(summary.slowestThree.wallMs).toBe(60);
    expect(summary).toMatchObject({ liveBytes: 380, pooledBytes: 16, rss: 109 });
  });

  it('rejects missing intervals, reordered jobs and counter resets', () => {
    const missing = fixture();
    missing.trace.intervals.pop();
    expect(() => diagnosticPairs(missing, 1)).toThrow();
    const order = fixture();
    order.trace.intervals.reverse();
    expect(() => diagnosticPairs(order, 1)).toThrow();
    const reset = fixture();
    reset.trace.intervals[3][1].finalizerNanos = 0;
    expect(() => diagnosticPairs(reset, 1)).toThrow(/finalizerNanos/);
  });

  it('tracks post-response RSS and worker entry capacity by shape across complete windows', () => {
    const report = fixture();
    report.samples.splice(8);
    report.trace.intervals.splice(8);
    for (const [start] of report.trace.intervals) {
      Object.assign(start, { liveWrappers: 2, heapUsed: 300, arrayBuffers: 400 });
    }
    const windows = retentionWindows(report, 2);
    expect(windows.map(w => w.throughJob)).toEqual([4, 8]);
    expect(windows[0].wide.rss).toEqual({ min: 100, median: 101, max: 102 });
    expect(windows[1].narrow.liveBytes).toEqual({ min: 200, median: 240, max: 280 });
    const reversed = report.samples.map(s => ({ ...s, shape: s.shape === 'wide' ? 'narrow' : 'wide' }));
    expect(retentionWindows({ samples: reversed, first: 'narrow' }, 2)[1].wide)
      .toEqual({ rss: { min: 105, median: 106, max: 107 } });
    expect(() => retentionWindows(report, 3)).toThrow();
    report.trace.intervals[1][0].liveBytes = -1;
    expect(() => retentionWindows(report, 2)).toThrow();
  });
});

describe.skipIf(tier !== 'native')('native backing lifetime and GC pressure', () => {
  it.each(['load', 'sum', 'matmul'])('exits cleanly after worker-only %s in fresh processes', (kind) => {
    const script = fileURLToPath(new URL('../support/native-worker-teardown.mjs', import.meta.url));
    const env = { ...process.env, NDARX_FORCE_WASM: '' }; delete env.NODE_OPTIONS;
    for (let repetition = 0; repetition < 12; repetition++) {
      const result = spawnSync(process.execPath, [script, process.cwd(), kind],
        { env, encoding: 'utf8', windowsHide: true, timeout: 10_000 });
      expect(result.error).toBeUndefined();
      // Checking JSON alone misses a native crash after the success report.
      expect(result.signal, result.stderr || result.stdout).toBeNull();
      expect(result.status, result.stderr || result.stdout).toBe(0);
      expect(JSON.parse(result.stdout).workerExit).toBe(0);
    }
  }, 45_000);

  it.each(['smoke', 'smoke-reverse', 'float32-smoke', 'float32-smoke-reverse'])('checks the ordinary large-export protocol (%s), not full acceptance', (variant) => {
    const env = { ...process.env, NDARX_FORCE_WASM: '' };
    delete env.NODE_OPTIONS;
    const script = fileURLToPath(new URL('../support/native-export-soak.mjs', import.meta.url));
    const result = spawnSync(process.execPath, [script, process.cwd(), variant],
      { env, encoding: 'utf8', windowsHide: true, timeout: 30_000 });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr || result.stdout).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.mode).toBe('native-export-control-only');
    if (variant.startsWith('float32-')) expect(report.dtype).toBe('float32');
    expect(report.samples.map((sample: { checkedValues: number }) => sample.checkedValues)).toEqual([16, 32, 16]);
    expect(report.explicitGc).toBe(false);
    expect(report.acceptance).toBeUndefined();
  }, 35_000);

  it('preserves view, copy and exported-buffer lifetimes across collection and errors', () => {
    expect(run('lifetime', '--expose-gc').mode).toBe('lifetime');
  }, 65_000);

  it('keeps large native copies independent through writes and parent collection', () => {
    const script = fileURLToPath(new URL('../support/native-copy-on-write.mjs', import.meta.url));
    const result = spawnSync(process.execPath, ['--expose-gc', script, process.cwd()],
      { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr || result.stdout).toBe(0);
    expect(JSON.parse(result.stdout).checks).toBeGreaterThan(0);
  }, 65_000);

  it('bounds repeated allocations without explicit garbage collection', () => {
    expect(run('ordinary').samples).toHaveLength(24);
  }, 65_000);

  it('reclaims composed reduction, broadcast, view and small-matrix results without explicit GC', () => {
    expect(run('composition').samples).toHaveLength(10);
  }, 65_000);

  it('bounds the same composition when V8 cannot mark on background threads', () => {
    const report = run('composition', '--no-concurrent-marking');
    expect(report.samples).toHaveLength(10);
    if (process.platform === 'win32' && process.arch === 'x64' && /^(24|26)\./.test(process.versions.node)) {
      expect(report.growth).toEqual(compositionGrowth(report.samples));
      expect(report.growth.passes).toBe(true);
    }
  }, 65_000);

  it('reclaims old native batches during serial marking of a live JS object graph', () => {
    expect(run('composition-marking', '--no-concurrent-marking').samples).toHaveLength(10);
  }, 65_000);

  it('reclaims rapid copies between batches under serial marking', () => {
    expect(run('copy-burst', '--no-concurrent-marking').samples).toHaveLength(10);
  }, 65_000);

  it('isolates concurrent environments and finalizes live arrays on worker teardown', () => {
    expect(run('workers', '--expose-gc').workers).toBe(6);
  }, 65_000);

  it('runs the manual soak control path in one worker without claiming full acceptance', () => {
    const report = run('soak-smoke');
    expect(report.mode).toBe('native-memory-soak-control-only');
    expect(report.samples).toHaveLength(3);
    expect(report.samples.every((sample: { checkedValues: number }) => sample.checkedValues === 80)).toBe(true);
    expect(report.acceptance).toBeUndefined();
    expect(report.mainThread.maximumAllowedRss).toBe(1024 ** 3);
  }, 65_000);

  it('refuses owner tracing on an ordinary build before running the workload', () => {
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    delete env.NDARX_FORCE_WASM;
    const result = spawnSync(process.execPath, [child, 'soak-trace-smoke', process.cwd()],
      { env, encoding: 'utf8', windowsHide: true, timeout: 10_000 });
    expect(result.error).toBeUndefined();
    expect(result.signal, result.stderr || result.stdout).toBeNull();
    expect(result.status, result.stderr || result.stdout).toBe(1);
    const report = JSON.parse(result.stderr);
    expect(report.error).toMatch(/benchmark-diagnostics build/);
    expect(report.samples).toEqual([]);
  }, 15_000);
});

describe('manual native soak contract', () => {
  it('requires the fixed large-export schedule, complete checks and unchanged memory limits', () => {
    const samples = EXPORT_LENGTHS.map((elements: number, i: number) => ({ batch: i + 1, elements,
      checkedValues: elements, reverse: false, phase: 'afterAcknowledgementAndYield', rss: 256 * 1024 ** 2 }));
    expect(EXPORT_LENGTHS[19]).toBe(1_000_000);
    expect(EXPORT_LENGTHS[99]).toBe(1_000_000);
    expect(validateExportSamples(samples, false).passes).toBe(true);
    const f32Samples = samples.map((sample: typeof samples[number]) => ({ ...sample, dtype: 'float32' }));
    expect(validateExportSamples(f32Samples, false, 'float32').passes).toBe(true);
    expect(() => validateExportSamples(samples, false, 'float32')).toThrow();
    expect(() => validateExportSamples(f32Samples, false, 'float64')).toThrow();
    expect(() => validateExportSamples(samples.slice(1), false)).toThrow();
    for (const change of [{ elements: 1 }, { checkedValues: 1 }, { batch: 1 },
      { reverse: true }, { phase: 'beforeYield' }, { rss: NaN }, { rss: 1024 ** 3 }]) {
      const changed = samples.map((sample: typeof samples[number]) => ({ ...sample }));
      Object.assign(changed[99], change);
      expect(() => validateExportSamples(changed, false)).toThrow();
    }
    samples[99].rss += 128 * 1024 ** 2;
    expect(() => validateExportSamples(samples, false)).toThrow(/128 MiB/);
    let failed: unknown;
    try {
      finishExportReport({ samples, reverse: false });
    } catch (error) {
      failed = error;
    }
    expect(failed).toMatchObject({ exportReport: { samples, acceptance: { passes: false } } });
  });

  it('checks every transferred value and reports the exact failing element', () => {
    for (const reverse of [false, true]) {
      const values = Float64Array.from({ length: 16 }, (_, i) => ((reverse ? 15 - i : i) - 128) / 8);
      const message = { batch: 1, values };
      expect(verifyValues(message, 1, reverse, true, 'float64')).toBe(16);
      values[15] = NaN;
      expect(() => verifyValues(message, 1, reverse, true, 'float64')).toThrow(/export mismatch at 1\/15/);
    }
  });

  it('requires private numeric snapshots with conserved wrapper and backing counts', () => {
    const valid = Object.fromEntries(NATIVE_MEMORY_FIELDS.map(field => [field, 0]));
    Object.assign(valid, { liveWrappers: 2, liveBackings: 1, liveBytes: 64, pooledBytes: 4096,
      wrapperRegistrations: 3, wrapperReleases: 1, backingRegistrations: 1,
      bytesRegistered: 64, finalizedWrappers: 1 });
    const raw = (snapshot: Record<string, number>) => ({ __ndarxNativeMemorySnapshot: () => snapshot });
    expect(readNativeMemorySnapshot(raw(valid))).toEqual(valid);
    expect(() => readNativeMemorySnapshot({})).toThrow(/diagnostics build/);
    for (const change of [{ liveBytes: -1 }, { liveWrappers: NaN }, { pooledBytes: -1 },
      { wrapperReleases: 0 }, { backingReleases: 1 }, { bytesReleased: 64 },
      { finalizedWrappers: 2 }, { finalizerNanos: -1 }, { extra: 1 }]) {
      expect(() => readNativeMemorySnapshot(raw({ ...valid, ...change }))).toThrow();
    }
    expect(() => readNativeMemorySnapshot(raw({ ...valid, liveBytes: 2 ** 53 }))).toThrow();
  });

  it('distinguishes a single finalizer dip from retained batches at either boundary', () => {
    const mb = 1024 ** 2;
    const samples = Array.from({ length: 10 }, () => ({ rss: 358 * mb, computeRss: 602 * mb }));
    samples[2].rss = 114 * mb;
    expect(compositionGrowth(samples)).toMatchObject({
      passes: true, dip: true, afterYield: 244 * mb, afterCompute: 0, retained: 0,
    });
    samples[5].computeRss += 128 * mb;
    expect(compositionGrowth(samples).passes).toBe(false);
    samples[5].computeRss -= 128 * mb;
    samples[6].rss += 128 * mb;
    expect(compositionGrowth(samples).passes).toBe(false);
    samples[6].rss -= 128 * mb;
    samples[1].rss = samples[2].rss;
    expect(compositionGrowth(samples)).toMatchObject({ passes: false, dip: false });
    samples[2].rss = 358 * mb;
    samples[9].rss += 128 * mb;
    expect(compositionGrowth(samples).passes).toBe(false);
    samples[9].computeRss = 768 * mb;
    expect(() => compositionGrowth(samples)).toThrow();
    expect(() => compositionGrowth(samples.slice(1))).toThrow();
  });

  const validSamples = () => SOAK_ROWS.map((rows: number, i: number) => ({
    phase: 'afterYield', batch: i + 1, rows, checkedValues: 80, maximumError: 0, rss: 256 * 1024 ** 2,
  }));

  it('requires 100 varied batches with matching million-row warmed endpoints', () => {
    expect(SOAK_ROWS).toHaveLength(100);
    expect(new Set(SOAK_ROWS)).toEqual(new Set([1024, 250_000, 1_000_000]));
    expect(SOAK_ROWS[19]).toBe(1_000_000);
    expect(SOAK_ROWS[99]).toBe(1_000_000);
    expect(validateSoak(validSamples()).growthBytes).toBe(0);
    expect(() => validateSoak(validSamples().slice(1))).toThrow(/100 batches/);
  });

  it('rejects reduced work, invalid outputs, memory excess and changed phases', () => {
    for (const change of [
      { rows: 1024 }, { phase: 'beforeYield' }, { checkedValues: 79 },
      { maximumError: NaN }, { maximumError: 1e-6 }, { rss: 1024 ** 3 }, { batch: 99 },
    ]) {
      const samples = validSamples();
      Object.assign(samples[99], change);
      expect(() => validateSoak(samples)).toThrow();
    }
    const samples = validSamples();
    samples[99].rss += 128 * 1024 ** 2;
    expect(() => validateSoak(samples)).toThrow(/128 MiB/);
    samples[99].rss = samples[19].rss - 1;
    expect(validateSoak(samples).growthBytes).toBe(-1);
  });

  it('keeps synchronous runs distinct and enforces the same warm growth bound', () => {
    const samples = validSamples().map(sample => ({ ...sample, phase: 'afterCompute' }));
    expect(validateSynchronousSoak(samples).growthBytes).toBe(0);
    expect(() => validateSoak(samples)).toThrow();
    expect(() => validateSynchronousSoak(validSamples())).toThrow();
    samples[99].rss += 128 * 1024 ** 2;
    expect(() => validateSynchronousSoak(samples)).toThrow(/128 MiB/);
  });

  it.each([250_000, 1_000_000])('checks every fixed-size batch at %i rows', rows => {
    const samples = validSamples().map(sample => ({ ...sample, phase: 'afterCompute', rows }));
    expect(validateSynchronousSoak(samples, rows).growthBytes).toBe(0);
    expect(() => validateSynchronousSoak(samples)).toThrow(/schedule/);
    expect(() => validateSynchronousSoak(samples, 1024)).toThrow(/fixed row count/);
    samples[2].rows = 1024;
    expect(() => validateSynchronousSoak(samples, rows)).toThrow(/schedule/);
    samples[2].rows = rows;
    samples[99].rss += 128 * 1024 ** 2;
    expect(() => validateSynchronousSoak(samples, rows)).toThrow(/128 MiB/);
  });
});
