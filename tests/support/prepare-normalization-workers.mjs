// Local experiment only. Change disposable copies of a diagnostic consumer,
// leaving the package entry points, sources and installed baseline untouched.
import assert from 'node:assert/strict';
import { appendFileSync, cpSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , source, destination] = process.argv;
assert.ok(source && destination, 'Usage: node prepare-normalization-workers.mjs <diagnostic-consumer> <output>');
const require = createRequire(resolve(source, 'package.json'));
const raw = require(resolve(source, 'node_modules/ndarx/index.js'));
assert.equal(typeof raw.__ndarxNormalizeColumns, 'function', 'native benchmark-diagnostics build required');
assert.equal(require('ndarx').tier, 'native');
const app = 'batch-preprocessing';
const examples = fileURLToPath(new URL('../../examples/', import.meta.url));
const files = ['condition-columns.mjs', ...['client', 'compute', 'contract', 'soak', 'worker'].map(f => join(app, f + '.mjs'))];
for (const file of files) {
  assert.deepEqual(readFileSync(join(source, file)), readFileSync(join(examples, file)), 'stale consumer ' + file);
}
const compute = readFileSync(join(source, app, 'compute.mjs'), 'utf8');
const pair = /    const centered = typed\(ndarx\.subtract\(block, means\)\);\r?\n    const z = typed\(ndarx\.divide\(centered, scales\)\);/g;
assert.equal([...compute.matchAll(pair)].length, 1, 'worker normalization changed');

for (const mode of ['reuse', 'fused']) {
  const dir = resolve(destination, mode);
  mkdirSync(dir); // Require an empty new destination for each variant.
  cpSync(source, dir, { recursive: true, errorOnExist: true, force: false,
    filter(path) {
      assert.ok(!lstatSync(path).isSymbolicLink(), 'expected a standalone consumer');
      return true;
    } });
  const dist = join(dir, 'node_modules', 'ndarx', 'dist');
  // Bridge the private kernel through the same receiver branding and proxy
  // construction as other results. Keep the public matmul and export calls.
  if (mode === 'fused') {
    appendFileSync(join(dist, 'loader.js'), '\nexports.workerKernel = _wrappedBinding.__ndarxNormalizeColumns;\n');
  }
  const kernel = mode === 'fused'
    ? 'return toSupported(require("./loader.js").workerKernel(toInternal(x), toInternal(m), toInternal(s)));'
    : 'const result = exports.subtract(x, m); toInternal(result).divideInPlace(toInternal(s)); return result;';
  appendFileSync(join(dist, 'stable-api.js'), '\nexports.workerNormalize = (x, m, s) => { ' + kernel + ' };\n');
  const worker = "import diagnostic from '../node_modules/ndarx/dist/stable-api.js';\n" +
    compute.replace(pair, '    const z = typed(diagnostic.workerNormalize(block, means, scales));');
  writeFileSync(join(dir, app, 'compute.mjs'), worker);
}
