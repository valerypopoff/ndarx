// Fresh process: the addon must be loaded ONLY in the worker, not its parent.
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { Worker } from 'node:worker_threads';

const root = resolve(process.argv[2] ?? process.cwd());
const kind = process.argv[3] ?? 'sum';
assert.ok(['load', 'sum', 'matmul'].includes(kind));
const worker = new Worker(`
  const assert=require('node:assert/strict');
  const {parentPort,workerData}=require('node:worker_threads');
  const np=require(workerData.entry);
  assert.equal(np.tier,'native');
  let value=1;
  if(workerData.kind==='sum') value=np.sum(np.ones([1000000]));
  if(workerData.kind==='matmul') { const x=np.ones([256,256]); value=np.matmul(x,x).item([0,0]); }
  parentPort.postMessage(value);
  parentPort.close();
`, { eval: true, execArgv: [], workerData: { entry: join(root, 'dist/index.js'), kind } });
let result, count = 0;
worker.on('message', value => { result = value; count++; });
await new Promise((fulfill, reject) => {
  worker.once('error', reject);
  worker.once('exit', code => code === 0 ? fulfill() : reject(new Error(`worker exited ${code}`)));
});
assert.equal(count, 1);
assert.equal(result, kind === 'sum' ? 1000000 : kind === 'matmul' ? 256 : 1);
let moduleRetained = null;
if (process.platform === 'linux' || (process.platform === 'win32' && kind !== 'load')) {
  const { header, sharedObjects } = process.report.getReport();
  if (process.platform === 'win32' || header.glibcVersionRuntime) {
    const target = process.platform === 'win32' ? 'win32-x64-msvc' : `linux-${process.arch}-gnu`;
    moduleRetained = sharedObjects.some(path => path.toLowerCase().endsWith(`ndarx.${target}.node`));
    assert.equal(moduleRetained, true, `${target} addon was unmapped after worker-only ${kind}`);
  }
}
console.log(JSON.stringify({ kind, workerExit: 0, value: result, node: process.version, moduleRetained }));
