import assert from 'node:assert/strict';
export function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  // Avoid overflow when two individually finite throughputs are very large.
  return sorted.length % 2 ? sorted[mid] : sorted[mid - 1] / 2 + sorted[mid] / 2;
}
// Use call latencies here. The pooled throughput summary below answers a
// different question and can hide both outliers and process-to-process drift.
function latencySpread(samples) {
  const medianMs = median(samples);
  const madPercent = median(samples.map(ms => Math.abs(ms - medianMs))) / medianMs * 100;
  const rangePercent = (Math.max(...samples) - Math.min(...samples)) / medianMs * 100;
  assert(Number.isFinite(madPercent) && Number.isFinite(rangePercent), 'invalid warm latency spread');
  return { medianMs, madPercent, rangePercent, withinLimits: madPercent <= 5 && rangePercent <= 10 };
}

export function summarizeWarmStability(record, { processes, rounds }) {
  assert(Number.isSafeInteger(processes) && processes >= 3 && processes <= 32
    && Number.isSafeInteger(rounds) && rounds >= 1 && rounds <= 240
    && record?.status === 'pass' && Array.isArray(record.processes) && record.processes.length === processes
    && Array.isArray(record.rounds) && record.rounds.length === processes * rounds,
  'incomplete warm process or round set');
  // The collector emits a complete block per launch. Check its index as
  // well as the PID because the OS can reuse PIDs between launches.
  const perProcess = Array.from(record.processes, (process, index) => {
    assert(process?.processIndex === index && Number.isSafeInteger(process.pid) && process.pid > 0,
      'invalid warm process identity');
    const samples = Array.from({ length: rounds }, (_, offset) => {
      const sample = record.rounds[index * rounds + offset];
      assert(sample?.round === offset + 1 && sample.processPid === process.pid
        && sample.processIndex === index && Number.isFinite(sample.millisecondsPerCall)
        && sample.millisecondsPerCall > 0, 'invalid warm round identity or latency');
      return sample.millisecondsPerCall;
    });
    return { processIndex: index, pid: process.pid, ...latencySpread(samples) };
  });
  const acrossProcesses = latencySpread(perProcess.map(p => p.medianMs));
  const status = rounds < 3 ? 'insufficient'
    : acrossProcesses.withinLimits && perProcess.every(p => p.withinLimits) ? 'stable' : 'noisy';
  return { status, perProcess, acrossProcesses };
}
