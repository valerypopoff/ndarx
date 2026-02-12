#!/usr/bin/env node
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { spawnSync } from 'child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const workerPath = join(__dirname, 'wasm-report-worker.mjs');
const defaultOutPath = join(__dirname, 'reports', 'wasm-slowdown.md');
const defaultJsonPath = join(__dirname, 'reports', 'wasm-slowdown.json');

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const jsonIdx = args.indexOf('--json');
const outPath = outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : defaultOutPath;
const jsonPath = jsonIdx >= 0 && args[jsonIdx + 1] ? args[jsonIdx + 1] : defaultJsonPath;

function runTier(tier) {
  const proc = spawnSync(process.execPath, [workerPath, tier], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (proc.status !== 0) {
    const err = (proc.stderr || proc.stdout || '').trim();
    throw new Error(`Failed ${tier} worker:\n${err}`);
  }
  try {
    return JSON.parse(proc.stdout.trim());
  } catch (error) {
    throw new Error(`Failed to parse ${tier} worker JSON: ${String(error)}`);
  }
}

function safeRatio(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return Number.NaN;
  }
  return numerator / denominator;
}

if (!existsSync(workerPath)) {
  console.error(`Missing worker script: ${workerPath}`);
  process.exit(2);
}

const nativeRun = runTier('native');
const wasmRun = runTier('wasm');

const nativeNames = Object.keys(nativeRun.results).sort();
const wasmNames = Object.keys(wasmRun.results).sort();
if (nativeNames.length !== wasmNames.length || nativeNames.some((name, i) => name !== wasmNames[i])) {
  throw new Error(
    `Mismatched result keys between native and wasm workers.\n` +
    `native: ${nativeNames.join(', ')}\n` +
    `wasm: ${wasmNames.join(', ')}`,
  );
}

const names = nativeNames;
const rows = names.map((name) => {
  const n = nativeRun.results[name];
  const w = wasmRun.results[name];
  const slowdown = safeRatio(w.meanMs, n.meanMs);
  const opsRatio = safeRatio(n.opsPerSec, w.opsPerSec);
  return {
    name,
    size: n.size,
    nativeOps: n.opsPerSec,
    wasmOps: w.opsPerSec,
    nativeMean: n.meanMs,
    wasmMean: w.meanMs,
    slowdown,
    opsRatio,
  };
});

const report = {
  generatedAt: new Date().toISOString(),
  env: {
    node: nativeRun.node,
    platform: nativeRun.platform,
    arch: nativeRun.arch,
  },
  native: nativeRun,
  wasm: wasmRun,
  rows,
};

const markdown = [
  '# Wasm Slowdown Report',
  '',
  `Generated: ${report.generatedAt}`,
  `Node: ${report.env.node}`,
  `Platform: ${report.env.platform}/${report.env.arch}`,
  '',
  '| Operation | Size | Native ops/s | Wasm ops/s | Slowdown (mean) | Slowdown (ops) |',
  '|---|---:|---:|---:|---:|---:|',
  ...rows.map((r) => (
    `| ${r.name} | ${r.size} | ${r.nativeOps.toFixed(2)} | ${r.wasmOps.toFixed(2)} | ` +
    `${r.slowdown.toFixed(2)}x | ${r.opsRatio.toFixed(2)}x |`
  )),
  '',
  'Notes:',
  '- `Slowdown (mean)` is `wasm_mean_ms / native_mean_ms`.',
  '- `Slowdown (ops)` is `native_ops_per_sec / wasm_ops_per_sec`.',
  '- Re-run with `npm run bench:wasm:report` after rebuilding native/wasm artifacts.',
  '',
].join('\n');

mkdirSync(dirname(outPath), { recursive: true });
mkdirSync(dirname(jsonPath), { recursive: true });
writeFileSync(outPath, `${markdown}`);
writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);

console.log(`Wasm slowdown report written to ${outPath}`);
console.log(`Raw JSON written to ${jsonPath}`);
