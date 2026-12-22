// Offline check against an already extracted beta package. Never load its JS.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import recipes from '../examples/recipes/run.cjs';

const root = resolve(import.meta.dirname, '..');
const revision = '690956664f38c9fe81a90d8aee1d7a212d612041';
if (process.argv.length !== 3) throw Error('Usage: node scripts/check-recipe-builds.mjs <extracted-ndarx-directory>');
const kit = resolve(process.argv[2]);
const read = file => readFileSync(file, 'utf8');
assert.ok(read(join(kit, 'dist/build-identity.js')).includes(`sourceRevision: "${revision}"`),
  'Expected the verified beta package from ' + revision);
const git = (...args) => execFileSync('git', ['--no-lazy-fetch', ...args], { cwd: root, encoding: 'utf8' });
const dir = join(root, 'examples/recipes');
const files = git('ls-tree', '--name-only', revision + ':examples/recipes').trim().split(/\r?\n/)
  .filter(file => file.endsWith('.ts'));
const frozen = new Map(files.map(file => [file, git('show', revision + ':examples/recipes/' + file)]));
const names = Object.keys(recipes);
assert.deepEqual(files, names.filter(name => recipes[name].kitUrl).map(name => name + '.ts').sort());
for (const file of files) {
  assert.ok(recipes[basename(file, '.ts')].kitUrl.endsWith(`/${revision}/examples/recipes/${file}`));
}

function check(label, build, originals, expectedFailures = []) {
  const types = join(build, 'dist/index.d.ts');
  const options = {
    strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.Node16,
    types: ['node'], paths: { ndarx: [types] },
  };
  const host = ts.createCompilerHost(options);
  // Substitute the pinned source in memory, leaving both trees untouched.
  const load = host.readFile;
  if (originals) host.readFile = path => dirname(resolve(path)) === dir
    ? frozen.get(basename(path)) ?? load(path) : load(path);
  const inputs = originals ? files : names.map(name => name + '.ts');
  const program = ts.createProgram(inputs.map(file => join(dir, file)), options, host);
  assert.ok(program.getSourceFile(types), 'Failed to resolve ' + types);
  if (originals) for (const [file, source] of frozen) {
    assert.equal(program.getSourceFile(join(dir, file))?.text, source);
  }
  const errors = ts.getPreEmitDiagnostics(program);
  const failed = new Set(errors.map(d => d.file && basename(d.file.fileName, '.ts')));
  assert.deepEqual(failed, new Set(expectedFailures), ts.formatDiagnostics(errors, host) || label);
  console.log(`${label} · ${inputs.length - failed.size}/${inputs.length} compatible`);
}

check('Checkout examples on checkout', root, false);
check('Frozen examples on kit', kit, true);
check('Checkout examples on kit', kit, false, names.filter(name => recipes[name].checkoutOnly));
