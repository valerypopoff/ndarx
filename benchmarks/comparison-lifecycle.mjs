import { setImmediate as immediate } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';

export const COMPARISON_NODE_GC_POLICY = 'four-gc-and-event-loop-turns-outside-timed-regions-v2';
export const COMPARISON_MAX_RSS_GROWTH_BYTES = 512 * 1024 * 1024;
export const COMPARISON_RSS_OBSERVATION_POLICY = 'before-and-after-each-allocation-batch-and-after-finalizer-drain-v1';
export const COMPARISON_CASE_RSS_POLICY = 'setup-checks-batches-drains-and-coordinator-plus-case-rss-v3';
export const COMPARISON_DEFAULT_BUDGET_MIB = 128;
export const COMPARISON_DEFAULT_BUDGET_BYTES = COMPARISON_DEFAULT_BUDGET_MIB * 1024 * 1024;
export const comparisonLifecycleId = (bytes) => `bounded-output-${bytes}-bytes-v3`;

export function outputBytesPerCall({ shape, operation }) {
  const n = shape.at(-1);
  if (operation === 'matmul') return n * n * 8;
  if (operation === 'concatenate') return n * 2 * 8;
  if (operation === 'sum') return 8;
  return n * 8;
}

export function iterationCapFor(benchmarkCase, budgetBytes) {
  const cap = 5_000_000;
  if (benchmarkCase.allocation !== 'allocate') return cap;
  return Math.max(1, Math.min(cap, Math.floor(budgetBytes / outputBytesPerCall(benchmarkCase))));
}

// The coordinator waits synchronously. Conservatively charge its maximum
// plus the largest child RSS to the original pre-import baseline. A single
// case runs directly in the fresh CLI process, so count that process once.
export function comparisonMemory(coordinator, cases, isolated = cases.length > 1) {
  let maximumObservedRssBytes = coordinator.maximumObservedRssBytes;
  for (const entry of cases) {
    const combined = (isolated ? coordinator.maximumObservedRssBytes : 0) + entry.maximumObservedRssBytes;
    const growth = combined - coordinator.initialRssBytes;
    if (growth > COMPARISON_MAX_RSS_GROWTH_BYTES) {
      throw new Error(`${entry.id}: combined comparison RSS growth ${growth} bytes exceeded the ${COMPARISON_MAX_RSS_GROWTH_BYTES}-byte limit`);
    }
    maximumObservedRssBytes = Math.max(maximumObservedRssBytes, combined);
  }
  return {
    initialRssBytes: coordinator.initialRssBytes,
    coordinatorMaximumRssBytes: coordinator.maximumObservedRssBytes,
    maximumObservedRssBytes,
    maximumObservedRssGrowthBytes: maximumObservedRssBytes - coordinator.initialRssBytes,
    cases,
  };
}

/** Bound observed RSS growth while allowing queued native finalizers to run. */
export function createComparisonLifecycle({
  clearSink,
  gc = globalThis.gc,
  turn = immediate,
  rss = () => process.memoryUsage().rss,
  now = performance.now.bind(performance),
  maximumRssGrowthBytes = COMPARISON_MAX_RSS_GROWTH_BYTES,
} = {}) {
  for (const [name, value] of Object.entries({ clearSink, gc, turn, rss, now })) {
    if (typeof value !== 'function') throw new Error(`comparison lifecycle ${name} must be a function`);
  }
  if (!Number.isSafeInteger(maximumRssGrowthBytes) || maximumRssGrowthBytes <= 0) {
    throw new Error('maximum RSS growth must be a positive safe integer');
  }
  const readRss = () => {
    const value = rss();
    if (!Number.isSafeInteger(value) || value <= 0) throw new Error('RSS observation must be a positive safe integer');
    return value;
  };
  const initialRssBytes = readRss();
  let maximumObservedRssBytes = initialRssBytes;
  const observe = () => {
    maximumObservedRssBytes = Math.max(maximumObservedRssBytes, readRss());
    const maximumObservedRssGrowthBytes = maximumObservedRssBytes - initialRssBytes;
    if (maximumObservedRssGrowthBytes > maximumRssGrowthBytes) {
      throw new Error(`observed comparison RSS growth ${maximumObservedRssGrowthBytes} bytes exceeded the ${maximumRssGrowthBytes}-byte limit`);
    }
    return { initialRssBytes, maximumObservedRssBytes, maximumObservedRssGrowthBytes };
  };
  const drain = async () => {
    clearSink();
    for (let index = 0; index < 4; index += 1) {
      gc();
      await turn();
    }
    observe();
  };
  const batch = async (run, timed) => {
    await drain();
    observe();
    const started = timed ? now() : null;
    run();
    const elapsed = timed ? now() - started : null;
    observe();
    if (timed && (!Number.isFinite(elapsed) || elapsed < 0)) throw new Error('comparison timing must be finite and non-negative');
    return timed ? Math.max(0.000001, elapsed) : null;
  };
  return Object.freeze({
    drain,
    warmup: (run) => batch(run, false),
    measure: (run) => batch(run, true),
    snapshot: observe,
  });
}

/** Every geometric calibration probe is a separate drained allocation batch. */
export async function calibrateComparisonIterations(runIterations, targetMs, iterationCap, lifecycle) {
  if (!Number.isFinite(targetMs) || targetMs <= 0 || !Number.isSafeInteger(iterationCap) || iterationCap <= 0) {
    throw new Error('calibration target and iteration cap must be positive');
  }
  let probeCalls = 1;
  const minimumProbeMs = Math.min(10, targetMs / 5);
  while (true) {
    const elapsed = Math.max(0.001, await lifecycle.measure(() => runIterations(probeCalls)));
    if (elapsed >= minimumProbeMs || probeCalls >= iterationCap) {
      return Math.max(1, Math.min(iterationCap, Math.floor(targetMs / (elapsed / probeCalls))));
    }
    probeCalls = Math.min(iterationCap, probeCalls * 4);
  }
}
