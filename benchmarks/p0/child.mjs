import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setImmediate as turn } from 'node:timers/promises';
import { monitor } from './monitor.mjs';
import { availableParallelism, constants, getPriority, setPriority } from 'node:os';
import { createWorkflowAdapters, numpyTsAdapter } from '../workflow-adapters.mjs';
import { createWorkflowFixture, selectWorkflowCases, verifyWorkflowOutput } from '../workflow-cases.mjs';

const [id, peer] = process.argv.slice(2);
const require = createRequire(import.meta.url);
const { dependencies } = require('./package.json');
const hash = data => createHash('sha256').update(data).digest('hex');
const fixture = createWorkflowFixture(selectWorkflowCases({ caseIds: [id] })[0]);
const { inputs, case: { size, operation } } = fixture;
const fingerprint = () => Object.values(inputs).map(x => hash(x));
const original = fingerprint();
const metadata = { peer, input: fixture.inputHash, expected: fixture.expectedHash };
if (process.argv[4] === 'pinned') {
  assert(process.platform === 'win32' && availableParallelism() === 1);
  setPriority(0, constants.priority.PRIORITY_ABOVE_NORMAL);
  metadata.priority = getPriority();
  assert.equal(metadata.priority, constants.priority.PRIORITY_ABOVE_NORMAL);
}

function version(name) {
  const installed = require('./node_modules/' + name + '/package.json').version;
  assert.equal(installed, dependencies[name]);
  return installed;
}

async function prepare() {
  if (peer === 'typedarray-indexed') {
    assert.equal(operation, 'sum');
    const { source } = inputs;
    return () => {
      let total = 0;
      for (let i = 0; i < source.length; i++) total += source[i];
      return Float64Array.of(total);
    };
  }
  if (peer === 'stdlib') {
    assert.equal(operation, 'sum');
    metadata.version = version('@stdlib/blas-ext-base-dsum');
    const sum = require('@stdlib/blas-ext-base-dsum');
    metadata.backend = Object.keys(require.cache).some(path => path.endsWith('.node')) ? 'native' : 'js';
    return () => Float64Array.of(sum(size, inputs.source, 1));
  }
  if (peer === 'ml-matrix') {
    assert.equal(operation, 'matmul');
    metadata.version = version(peer);
    const { Matrix } = require(peer);
    const left = Matrix.from1DArray(size, size, inputs.left);
    const right = Matrix.from1DArray(size, size, inputs.right);
    return () => {
      const product = left.mmul(right);
      const out = new Float64Array(size * size);
      for (let i = 0; i < size; i++) out.set(product.data[i], i * size);
      return out;
    };
  }
  if (peer === 'ndarray') {
    assert.equal(operation, 'matmul');
    metadata.version = [version(peer), version('ndarray-gemm')];
    const array = require(peer);
    const gemm = require('ndarray-gemm');
    const shape = [size, size];
    const a = array(inputs.left, shape), b = array(inputs.right, shape);
    return () => {
      const out = array(new Float64Array(size * size), shape);
      gemm(out, a, b);
      return out.data;
    };
  }
  const adapter = peer === 'numpy-ts'
    ? numpyTsAdapter(await import('numpy-ts'), { package: { version: version(peer) } })
    : (await createWorkflowAdapters({ include: [peer] }))[0];
  metadata.source = adapter.provenance;
  if (peer === 'ndarx-stable') {
    assert.equal(metadata.source.runtime.tier, 'native');
    const binaries = Object.keys(require.cache).filter(path => path.endsWith('.node'));
    assert.equal(binaries.length, 1);
    metadata.binary = hash(readFileSync(binaries[0]));
  }
  if (peer === 'pyodide-numpy') assert.equal(metadata.source.package.version, dependencies.pyodide);
  return adapter.createRunner(fixture);
}

const start = performance.now();
const run = await prepare();
metadata.setupMs = performance.now() - start;
function check(result) {
  assert(result instanceof Float64Array && result.byteLength === result.buffer.byteLength);
  assert(Object.values(inputs).every(x => x.buffer !== result.buffer));
  verifyWorkflowOutput(fixture, result, peer);
  assert.deepEqual(fingerprint(), original);
}
const first = run();
check(first);
assert.notEqual(run().buffer, first.buffer);
check(first);
process.on('message', async ({ ms, latency, sustained }) => {
  let count = 0, result, elapsed;
  const samples = [];
  const finish = sustained && monitor();
  const begin = performance.now();
  do {
    const start = latency ? performance.now() : 0;
    result = run();
    count++;
    await turn(); // permit native finalizers between requests
    elapsed = performance.now() - begin;
    if (latency) samples.push(begin + elapsed - start);
  } while (elapsed < ms || (latency && count < 7));
  const profile = sustained ? await finish(begin, elapsed) : undefined;
  check(result);
  process.send({ count, elapsed, samples, profile, rss: process.memoryUsage.rss() });
});
process.on('disconnect', () => { run.dispose?.(); process.exit(0); });
process.send(metadata);
