/** One fresh process per case. Compare independent exports and explicit reuse. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import { createWorkflowFixture, selectWorkflowCases, verifyWorkflowOutput } from '../workflow-cases.mjs';

const root = resolve(process.argv[2]);
const require = createRequire(resolve(root, 'package.json'));
const np = require('ndarx');
assert.equal(np.tier, 'native');
const binary = Object.keys(require.cache).filter(f => f.endsWith('.node'));
assert.equal(binary.length, 1);
const digest = x => createHash('sha256').update(x).digest('hex');
const fixture = createWorkflowFixture(selectWorkflowCases({ caseIds: ['add-1m'] })[0]);
const { left, right } = fixture.inputs;
// The general workflow verifier flattens each output into another full vector.
// This fixture has an exact Float64 oracle. Hash the live spans without copying.
const expected = digest(fixture.expected.values);
const leftHash = digest(left), rightHash = digest(right);
const a = np.fromFloat64Array(left, [left.length]);
const b = np.fromFloat64Array(right, [right.length]);
const mode = process.argv[3] ?? 'owned';
assert(['history', 'owned', 'reuse', 'trace'].includes(mode));
const history = mode === 'history';
const transfer = !history && !process.argv.slice(3).includes('no-transfer');
const trace = process.argv.slice(3).includes('trace') ? [] : undefined;
const reuse = mode === 'reuse';
const addInto = reuse && require('ndarx').addIntoFloat64Array;
let destination;
const saved = [];
const unwrap = history && require('./dist/supported-facade-internal.js').unwrapSupportedArray;
const alias = history && a.reshape([left.length]);
const rss = [];
const start = performance.now();
if (history) {
  verifyWorkflowOutput(fixture, np.toTypedArray(np.add(a, b)));
  for (let i = 0; i < 24; i++) {
    saved.push(np.add(a, b));
    unwrap(alias).setItemScalar([0], i);
    unwrap(b).setItemScalar([0], 2 * i);
    await turn();
    rss.push(process.memoryUsage.rss());
  }
  assert.equal(a.item([0]), 23);
  assert.equal(b.item([0]), 46);
  saved.forEach((sum, i) => assert.equal(sum.item([0]), i ? 3 * (i - 1) : left[0] + right[0]));
} else for (let i = 0; i < 1000; i++) {
  if (reuse && !destination?.byteLength) destination = new Float64Array(left.length);
  const values = reuse ? addInto(a, b, destination) : np.toTypedArray(np.add(a, b));
  if (reuse) assert.equal(values, destination);
  assert.equal(values.buffer.byteLength, left.byteLength);
  if (i % 100 === 0 || i === 999) {
    assert(values instanceof Float64Array);
    assert.equal(digest(values), expected);
    assert.equal(digest(left), leftHash);
    assert.equal(digest(right), rightHash);
    if (transfer) {
      structuredClone(values, { transfer: [values.buffer] });
      assert.equal(values.byteLength, 0);
    }
  } else {
    assert.equal(values[i], left[i] + right[i]);
    values[0] = NaN;
  }
  await turn();
  if (trace) trace.push(process.memoryUsage());
  if (i % 10 === 9) rss.push(process.memoryUsage.rss());
}
const elapsed = performance.now() - start;
const workloadPeakKiB = process.resourceUsage().maxRSS;
if (!history) {
  assert.equal(digest(np.toTypedArray(a)), leftHash);
  assert.equal(digest(np.toTypedArray(b)), rightHash);
}
console.log(JSON.stringify({ node: process.version, history, reuse, transfer, binary: digest(readFileSync(binary[0])),
  elapsed, workloadPeakKiB, peakKiB: process.resourceUsage().maxRSS, rss, trace }));
