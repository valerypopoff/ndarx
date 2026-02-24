#!/usr/bin/env node

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const args = process.argv.slice(2);

function getArg(name, fallback = null) {
  const idx = args.indexOf(name);
  if (idx < 0) return fallback;
  return args[idx + 1] ?? fallback;
}

const phase = String(getArg('--phase', 'final')).toLowerCase();
const file = getArg('--file', null);
const baselineFile = getArg('--baseline', null);
const prevFile = getArg('--prev', null);
const diffOut = getArg('--diff-out', null);
const rsdMax = Number(getArg('--rsd-max', '8'));
const regressTolPct = Number(getArg('--regress-tol-pct', '2'));

if (!file || !baselineFile) {
  console.error('Usage: node scripts/check-fft-targets.mjs --phase phase1|phase2|final --file <candidate.json> --baseline <baseline.json> [--prev <phase1.json>] [--diff-out <diff.json>]');
  process.exit(2);
}

if (!['phase1', 'phase2', 'final'].includes(phase)) {
  console.error(`Invalid --phase: ${phase}`);
  process.exit(2);
}
if (phase === 'phase2' && !prevFile) {
  console.error('Phase2 requires --prev <phase1.json> to enforce the no-regression-vs-phase1 gate');
  process.exit(2);
}
if (!Number.isFinite(rsdMax) || rsdMax <= 0) {
  console.error(`Invalid --rsd-max: ${rsdMax}`);
  process.exit(2);
}
if (!Number.isFinite(regressTolPct) || regressTolPct < 0) {
  console.error(`Invalid --regress-tol-pct: ${regressTolPct}`);
  process.exit(2);
}

const FINAL_TARGETS = {
  'fft-256': 280_000,
  'fft-1024': 70_000,
  'fft-4096': 15_000,
  'rfft-256': 320_000,
  'rfft-1024': 95_000,
  'rfft-4096': 20_000,
};

const PHASE1_FLOORS = {
  'fft-256': 140_000,
  'fft-1024': 30_000,
  'fft-4096': 7_500,
  'rfft-256': 130_000,
  'rfft-1024': 28_000,
  'rfft-4096': 7_000,
};

const PHASE2_FLOORS = {
  'fft-256': 220_000,
  'fft-1024': 55_000,
  'fft-4096': 12_000,
  'rfft-256': 240_000,
  'rfft-1024': 65_000,
  'rfft-4096': 14_000,
};

function load(path) {
  return JSON.parse(readFileSync(resolve(path), 'utf8'));
}

function assertRunMode(payload, expectedMode, label) {
  const mode = String(payload?.mode ?? '').toLowerCase();
  if (mode !== expectedMode) {
    console.error(`${label} must be captured with --mode ${expectedMode} (found: ${payload?.mode ?? 'missing'})`);
    process.exit(2);
  }
}

function toMap(payload) {
  const m = new Map();
  for (const row of payload.results ?? []) {
    const id = row.id ?? `${row.transform}-${row.size}`;
    const ops = Number(row.ops_per_sec ?? row.median_ops_per_sec ?? NaN);
    const rsd = Number(row.rsd_pct ?? NaN);
    m.set(id, { ...row, id, ops, rsd });
  }
  return m;
}

function pct(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  return ((a - b) / b) * 100;
}

const candidate = load(file);
const baseline = load(baselineFile);
const prev = prevFile ? load(prevFile) : null;

assertRunMode(candidate, 'candidate', '--file');
assertRunMode(baseline, 'baseline', '--baseline');
if (prev) {
  assertRunMode(prev, 'candidate', '--prev');
}

const cMap = toMap(candidate);
const bMap = toMap(baseline);
const pMap = prev ? toMap(prev) : null;

const failures = [];
const rows = [];

for (const [id, finalTarget] of Object.entries(FINAL_TARGETS)) {
  const c = cMap.get(id);
  const b = bMap.get(id);

  if (!c || !b) {
    failures.push(`${id}: missing in candidate or baseline`);
    continue;
  }

  let threshold;
  if (phase === 'phase1') {
    threshold = Math.max(PHASE1_FLOORS[id], b.ops * 1.45);
  } else if (phase === 'phase2') {
    threshold = Math.max(PHASE2_FLOORS[id], b.ops * 2.4);
  } else {
    threshold = finalTarget;
  }

  const baselineRegressLimit = b.ops * (1 - regressTolPct / 100);
  const baselineGuardPass = c.ops >= baselineRegressLimit;
  const thresholdPass = c.ops >= threshold;
  const rsdPass = Number.isFinite(c.rsd) && c.rsd <= rsdMax;

  let prevPass = true;
  let prevDelta = null;
  if (phase === 'phase2' && pMap) {
    const p = pMap.get(id);
    if (!p) {
      prevPass = false;
    } else {
      prevDelta = pct(c.ops, p.ops);
      prevPass = c.ops >= p.ops;
    }
  }

  rows.push({
    id,
    candidate_ops: c.ops,
    baseline_ops: b.ops,
    prev_ops: phase === 'phase2' ? (pMap?.get(id)?.ops ?? null) : null,
    threshold,
    final_target: finalTarget,
    rsd_pct: c.rsd,
    baseline_delta_pct: pct(c.ops, b.ops),
    prev_delta_pct: prevDelta,
    checks: {
      threshold: thresholdPass,
      baseline_guard: baselineGuardPass,
      rsd: rsdPass,
      no_regress_vs_prev: prevPass,
    },
  });

  if (!thresholdPass) failures.push(`${id}: below threshold (${c.ops.toFixed(1)} < ${threshold.toFixed(1)})`);
  if (!baselineGuardPass) failures.push(`${id}: regressed vs baseline beyond ${regressTolPct}% (${c.ops.toFixed(1)} < ${baselineRegressLimit.toFixed(1)})`);
  if (!rsdPass) failures.push(`${id}: rsd too high (${c.rsd.toFixed(2)}% > ${rsdMax.toFixed(2)}%)`);
  if (!prevPass) failures.push(`${id}: regressed vs previous phase`);
}

const summary = {
  phase,
  pass: failures.length === 0,
  rsd_max_pct: rsdMax,
  regress_tolerance_pct: regressTolPct,
  file: resolve(file),
  baseline: resolve(baselineFile),
  prev: prevFile ? resolve(prevFile) : null,
  failures,
  rows,
};

if (diffOut) {
  const outPath = resolve(diffOut);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`wrote ${outPath}`);
}

for (const row of rows) {
  const d = row.baseline_delta_pct;
  const dTxt = d == null ? 'n/a' : `${d >= 0 ? '+' : ''}${d.toFixed(1)}%`;
  console.log(`${row.id.padEnd(10)} ops=${row.candidate_ops.toFixed(1)} threshold=${row.threshold.toFixed(1)} baselineΔ=${dTxt} rsd=${row.rsd_pct.toFixed(2)}%`);
}

if (failures.length > 0) {
  console.error('\nFFT target gate failed:');
  for (const f of failures) console.error(`- ${f}`);
  process.exit(1);
}

console.log(`\nFFT target gate passed for ${phase}`);
