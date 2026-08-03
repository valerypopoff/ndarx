#!/usr/bin/env node
/** Install comparison requirements into the exact interpreter the runner selects. */

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPORT = join(HERE, 'comparison-report.mjs');

function invoke(executable, args, options = {}) {
  return spawnSync(executable, args, {
    cwd: join(HERE, '..'),
    windowsHide: true,
    ...options,
  });
}

const selection = invoke(process.execPath, ['--expose-gc', REPORT, '--print-python-command'], {
  encoding: 'utf8',
});
if (selection.status !== 0) {
  process.stderr.write(selection.stderr || selection.stdout || 'unable to select a Python interpreter\n');
  process.exitCode = 1;
} else {
  let target;
  try {
    target = JSON.parse(selection.stdout);
  } catch (error) {
    process.stderr.write(`comparison Python selector returned invalid JSON: ${String(error)}\n`);
    process.exitCode = 1;
  }
  if (!process.exitCode) {
    process.stdout.write(
      `Installing comparison requirements into ${target.resolvedExecutable || target.executable} `
      + `(Python ${target.pythonVersion || 'unknown'})\n`,
    );
    const install = invoke(target.executable, target.installArguments, { stdio: 'inherit' });
    if (install.status !== 0) {
      process.exitCode = install.status || 1;
    } else {
      const preflight = invoke(process.execPath, ['--expose-gc', REPORT, '--preflight'], {
        stdio: 'inherit',
      });
      if (preflight.status !== 0) process.exitCode = preflight.status || 1;
    }
  }
}
