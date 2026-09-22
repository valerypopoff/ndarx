#!/usr/bin/env node
/** Focused checkout diagnostics using the canonical comparison producer. */
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requiredWilliamsRounds, validateComparisonManifest } from './comparison-schema.mjs';
import { checkoutGitEnvironment } from '../scripts/artifact-provenance.mjs';
import { runBoundedCommand } from '../scripts/run-bounded-command.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const MANIFEST_PATH = join(HERE, 'comparison-cases.json');
const CANARIES = new Set([
  'add/float64/allocate/1M', 'sum/float64/scalar-result/1M',
  'concatenate/float64/allocate/2x100K', 'sort/float64/allocate/1K',
]);

const HELP = `Usage: npm run bench:local -- [selection] [options]

Selection (values within a selector are combined; different selectors intersect):
  --operation <name>    Select a family, e.g. add, sum, matmul, concatenate, cumsum, sort; repeatable
  --case <id>           Select an exact case ID; repeatable
  --allocation <mode>   allocate, preallocate, or scalar-result; repeatable
  --changed            Select families affected by staged, unstaged and untracked code
  --since <git-ref>     Include committed changes since this revision (implies --changed)
  --canaries           Add the four preservation cases to any selection
  --all                Select all cases
  --list               List the selected cases without loading runtimes (no selection lists all)

Options:
  --mode <quick|full>   Quick: 15 ms and one complete counterbalanced cycle (default)
                       Full: 150 ms and at least 12 counterbalanced rounds
  --threads <n|inherited>  Thread policy (default: 1)
  --skip-python        Omit NumPy for a Node-only investigation
  --python-bin <path>   Explicit Python interpreter or launcher
  --python-arg <value>  Launcher argument; repeatable
  --package-root <path> Load an already-built ndarx package instead of this checkout
  --output <path>       Report path (default: a new file under benchmarks/reports/local/)
  --dry-run            Print selection, timing budget and argv without timing or writing
  --help               Show this message

Reports are local diagnostics. Build changed numerical/JS code before measuring.
An unknown production code path conservatively selects all cases. Case selection
does not establish coverage for operations absent from the canonical manifest.
`;

export function parseLocalArgs(args) {
  const options = { operations: [], caseIds: [], allocations: [], mode: 'quick', threads: '1', pythonArgs: [] };
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    const switches = { '--changed': 'changed', '--canaries': 'canaries', '--all': 'all', '--list': 'list', '--dry-run': 'dryRun', '--skip-python': 'skipPython', '--help': 'help', '-h': 'help' };
    if (Object.hasOwn(switches, flag)) { options[switches[flag]] = true; continue; }
    const arrays = { '--operation': 'operations', '--case': 'caseIds', '--allocation': 'allocations', '--python-arg': 'pythonArgs' };
    const singles = { '--mode': 'mode', '--threads': 'threads', '--output': 'output', '--since': 'since', '--python-bin': 'pythonBin', '--package-root': 'packageRoot' };
    if (!Object.hasOwn(arrays, flag) && !Object.hasOwn(singles, flag)) throw new Error(`unknown option ${flag}`);
    const value = args[++i];
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} requires a value`);
    if (flag === '--package-root') {
      if (options.packageRoot !== undefined) throw new Error('--package-root may be specified only once');
      if (!value.trim()) throw new Error('--package-root requires a non-empty path');
    }
    if (Object.hasOwn(arrays, flag)) options[arrays[flag]].push(value);
    else options[singles[flag]] = value;
  }
  if (!['quick', 'full'].includes(options.mode)) throw new Error('--mode must be quick or full');
  if (options.threads !== 'inherited'
      && (!/^[1-9]\d*$/.test(options.threads) || !Number.isSafeInteger(Number(options.threads)))) {
    throw new Error('--threads must be a positive safe integer or inherited');
  }
  if (options.since) options.changed = true;
  if (options.all && (options.changed || options.operations.length || options.caseIds.length || options.allocations.length)) {
    throw new Error('--all cannot be combined with narrowing selectors');
  }
  return options;
}

/** Conservative source ownership map; unknown production code selects every family. */
export function affectedOperations(paths, allOperations) {
  const selected = new Set();
  const reasons = [];
  for (const raw of paths) {
    const path = raw.replaceAll('\\', '/');
    if (/^(?:docs|tests)\//.test(path) || /\.(?:md|txt)$/.test(path)) continue;
    let operations;
    if (/^crates\/core\/src\/(?:blas|linalg)(?:\/|\.rs$)/.test(path) || path === 'js/p2-linalg.ts') operations = ['matmul'];
    else if (/^crates\/core\/src\/sort(?:\/|\.rs$)/.test(path)) operations = ['sort'];
    else if (/^crates\/core\/src\/concat(?:\/|\.rs$)/.test(path)) operations = ['concatenate'];
    else if (/^crates\/core\/src\/(?:reduce|reduction|scan)(?:\/|\.rs$)/.test(path)) operations = ['sum', 'cumsum'];
    else if (/^crates\/core\/src\/ufunc(?:\/|\.rs$)/.test(path) || path === 'js/p2-ufunc.ts') operations = ['add'];
    else if (/^(?:js|src|crates|benchmarks|scripts)\//.test(path)
      || /^\.cargo\//.test(path)
      || /^(?:Cargo\.(?:toml|lock)|package(?:-lock)?\.json|rust-toolchain\.toml|build\.rs|index\.js|tsconfig(?:\.[^/]+)?\.json)$/.test(path)) operations = allOperations;
    else continue;
    operations.forEach((operation) => selected.add(operation));
    reasons.push({ path, operations });
  }
  return { operations: [...selected], reasons };
}

export function selectLocalCases(manifest, options, changedPaths = []) {
  const errors = validateComparisonManifest(manifest);
  if (errors.length) throw new Error(`invalid comparison manifest: ${errors.join('; ')}`);
  const operations = [...new Set(manifest.cases.map((entry) => entry.operation))];
  for (const [values, known, flag] of [
    [options.operations, operations, '--operation'],
    [options.caseIds, manifest.cases.map((entry) => entry.id), '--case'],
    [options.allocations, [...new Set(manifest.cases.map((entry) => entry.allocation))], '--allocation'],
  ]) {
    const unknown = values.filter((value) => !known.includes(value));
    if (unknown.length) throw new Error(`unknown ${flag}: ${unknown.join(', ')}`);
  }
  const hasSelection = options.all || options.changed || options.operations.length || options.caseIds.length || options.allocations.length;
  if (!hasSelection && !options.canaries && !options.list) throw new Error('choose --operation, --case, --changed, --canaries, or --all; use --list to discover cases');
  const affected = affectedOperations(changedPaths, operations);
  const selected = manifest.cases.filter((entry) => (
    ((!options.canaries || hasSelection)
      && (!options.operations.length || options.operations.includes(entry.operation))
      && (!options.caseIds.length || options.caseIds.includes(entry.id))
      && (!options.allocations.length || options.allocations.includes(entry.allocation))
      && (!options.changed || affected.operations.includes(entry.operation)))
    || (options.canaries && CANARIES.has(entry.id))
  ));
  if (!selected.length) throw new Error('selection contains no benchmark cases; choose an explicit family or --all');
  return { cases: selected, reasons: affected.reasons };
}

export function runLocalSelectionGit(args, { root = ROOT, environment = process.env } = {}) {
  // Source selection belongs to this benchmark checkout, not a shell-selected
  // Git directory, worktree or index (including Windows key-case variants).
  const env = checkoutGitEnvironment(environment);
  const child = spawnSync('git', args, { cwd: root, env, encoding: 'utf8', windowsHide: true, timeout: 15_000, maxBuffer: 4 * 1024 * 1024 });
  if (child.error || child.status !== 0) throw new Error(`git selection failed: ${child.error?.message || child.stderr || child.signal}`);
  return child.stdout;
}

export function collectChangedPaths(options, runGit = runLocalSelectionGit) {
  if (!options.changed) return [];
  const revision = runGit(['rev-parse', '--verify', '--end-of-options', `${options.since || 'HEAD'}^{commit}`]).trim();
  return [...new Set([
    // A rename affects both owners. Name-only rename detection reports only the
    // destination, which can hide a removed kernel behind an ignored test path.
    ...runGit(['diff', '--no-renames', '--name-only', '-z', revision, '--']).split('\0'),
    ...runGit(['ls-files', '--others', '--exclude-standard', '-z']).split('\0'),
  ].filter(Boolean))];
}

export function localRunPlan(manifest, options, paths = []) {
  const selection = selectLocalCases(manifest, options, paths);
  const cycle = requiredWilliamsRounds(selection.cases.map((entry) => entry.ndarxSurfaces.length + entry.jsBaselines.length));
  const rounds = options.mode === 'quick' ? cycle : Math.ceil(12 / cycle) * cycle;
  const targetMs = options.mode === 'quick' ? 15 : 150;
  const warmup = options.mode === 'quick' ? 1 : 3;
  const implementations = selection.cases.reduce((sum, entry) => sum + entry.ndarxSurfaces.length + entry.jsBaselines.length + (options.skipPython ? 0 : 1), 0);
  const output = resolve(options.output || join(HERE, 'reports', 'local', `${new Date().toISOString().replaceAll(':', '-')}-${randomUUID()}.json`));
  const args = ['--expose-gc', join(HERE, 'comparison-report.mjs'), '--rounds', String(rounds), '--target-ms', String(targetMs), '--warmup', String(warmup), '--threads', options.threads, '--output', output];
  if (options.mode === 'quick') args.push('--quick');
  if (options.skipPython) args.push('--skip-python');
  if (options.pythonBin) args.push('--python-bin', options.pythonBin);
  for (const arg of options.pythonArgs) args.push('--python-arg', arg);
  if (options.packageRoot !== undefined) args.push('--package-root', resolve(options.packageRoot));
  if (selection.cases.length !== manifest.cases.length) {
    for (const entry of selection.cases) args.push('--case', entry.id);
  }
  return {
    ...selection, rounds, targetMs, warmup, output, args,
    scheduledTimingSeconds: implementations * rounds * targetMs / 1000,
    fullCanonicalTimingSeconds: manifest.cases.reduce((sum, entry) => sum + entry.ndarxSurfaces.length + entry.jsBaselines.length + 1, 0) * 12 * 150 / 1000,
  };
}

export async function main(args = process.argv.slice(2)) {
  const options = parseLocalArgs(args);
  if (options.help) { console.log(HELP); return; }
  const bytes = readFileSync(MANIFEST_PATH);
  const manifest = JSON.parse(bytes);
  const plan = localRunPlan(manifest, options, collectChangedPaths(options));
  console.log(`${plan.cases.length}/${manifest.cases.length} cases; ${plan.rounds} rounds; ${plan.targetMs} ms per implementation/round`);
  for (const entry of plan.cases) console.log(`  ${entry.id}`);
  if (options.list) return;
  console.log(`Scheduled timing: ${plan.scheduledTimingSeconds.toFixed(2)} s (full canonical: ${plan.fullCanonicalTimingSeconds.toFixed(2)} s); setup, GC and validation are additional.`);
  if (plan.reasons.length) console.log(`Changed-code selection: ${JSON.stringify(plan.reasons)}`);
  console.log(`Output: ${plan.output}`);
  if (options.dryRun) {
    console.log(JSON.stringify({ command: process.execPath, args: plan.args, manifestSha256: createHash('sha256').update(bytes).digest('hex') }, null, 2));
    return;
  }
  if (existsSync(plan.output) || existsSync(`${plan.output}.in-progress.json`)) throw new Error('local reports are immutable; choose a new --output path');
  const started = performance.now();
  await runBoundedCommand(process.execPath, plan.args, {
    cwd: ROOT, env: process.env, stdio: 'inherit',
    // Diagnostic bound only, allowing at least five minutes for process setup/GC.
    timeout: Math.max(300_000, Math.ceil(plan.scheduledTimingSeconds * 1000 * 4)),
  });
  console.log(`Local comparison completed in ${((performance.now() - started) / 1000).toFixed(2)} s.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
