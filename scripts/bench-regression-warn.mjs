#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

const preferredBaseline = join(root, 'benchmarks', 'baselines', 'baseline.ci.native.linux-x64-node20.json');
const fallbackBaseline = join(root, 'benchmarks', 'baseline.ci.native.linux-x64-node20.json');
const baseline = existsSync(preferredBaseline) ? preferredBaseline : fallbackBaseline;

const args = [
  join(root, 'benchmarks', 'regression.mjs'),
  '--threshold',
  '10',
  '--baseline',
  baseline,
];

const run = spawnSync(process.execPath, args, {
  cwd: root,
  stdio: 'inherit',
});

if (run.status !== 0) {
  console.warn('');
  console.warn('[bench:regression:warn] Regression guard reported degradations. This step is warning-only.');
  process.exit(0);
}
