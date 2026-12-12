import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, parentPort, workerData } from 'node:worker_threads';
import { collectCompiledJavaScriptArtifacts, javascriptClosureMetadata, sha256File } from '../../scripts/artifact-provenance.mjs';
import { currentPlatformTarget, nativeBinaryName } from '../../scripts/package-contract.mjs';

export const EXPORT_LENGTHS = Object.freeze(Array.from({ length: 100 }, (_, i) => i % 2 ? 1_000_000 : 100_000));
const valueAt = i => ((i % 257) - 128) / 8;
const turn = () => new Promise(fulfill => setImmediate(fulfill));

export function validateExportSamples(samples, reverse, dtype = 'float64') {
  assert.equal(typeof reverse, 'boolean');
  assert.ok(['float32', 'float64'].includes(dtype));
  assert.equal(samples.length, 100, 'export soak requires all 100 batches');
  for (const [i, sample] of samples.entries()) {
    assert.equal(sample.batch, i + 1);
    assert.equal(sample.elements, EXPORT_LENGTHS[i]);
    assert.equal(sample.checkedValues, sample.elements);
    assert.equal(sample.phase, 'afterAcknowledgementAndYield');
    assert.equal(sample.reverse, reverse);
    if (dtype === 'float32' || sample.dtype !== undefined) assert.equal(sample.dtype, dtype);
    assert.ok(Number.isSafeInteger(sample.rss) && sample.rss > 0 && sample.rss < 1024 ** 3, 'export soak exceeded 1 GiB RSS');
  }
  const growthBytes = samples[99].rss - samples[19].rss;
  assert.ok(growthBytes < 128 * 1024 ** 2, `export soak retained at least 128 MiB after warmup (${growthBytes} bytes)`);
  return { passes: true, growthBytes, warmupBatch: 20, finalBatch: 100 };
}

function sourceIdentity(packageRoot) {
  const target = currentPlatformTarget();
  const binary = nativeBinaryName(target);
  const colocated = join(packageRoot, binary);
  const nativePath = realpathSync(existsSync(colocated) ? colocated
    : join(dirname(packageRoot), `ndarx-${target}`, binary));
  return { packageRoot: realpathSync(packageRoot), nativePath, nativeSha256: sha256File(nativePath),
    javascript: javascriptClosureMetadata(join(packageRoot, 'dist'),
      collectCompiledJavaScriptArtifacts(join(packageRoot, 'dist'), { entries: ['index.js'] })) };
}

export function verifyValues(message, batch, reverse, smoke, dtype) {
  const length = smoke ? [16, 32, 16][batch - 1] : EXPORT_LENGTHS[batch - 1];
  assert.equal(message.batch, batch);
  assert.ok(message.values instanceof (dtype === 'float32' ? Float32Array : Float64Array));
  assert.equal(message.values.length, length);
  for (let i = 0; i < length; i++) {
    const actual = message.values[i];
    const expected = valueAt(reverse ? length - 1 - i : i);
    // Preserve strict numeric equality (including signed zero) without
    // formatting 55 million success messages on the receiving thread.
    if (!Object.is(actual, expected)) assert.equal(actual, expected, `export mismatch at ${batch}/${i}`);
  }
  return length;
}

export function finishExportReport(report) {
  try {
    report.acceptance = validateExportSamples(report.samples, report.reverse, report.dtype ?? 'float64');
    return report;
  } catch (error) {
    // Keep the original failure and its exact RSS observations together.
    error.exportReport = { ...report, acceptance: { passes: false, error: error.message } };
    throw error;
  }
}

export async function runNativeExportSoak({ packageRoot, reverse = false, smoke = false, dtype = 'float64' }) {
  assert.equal(typeof globalThis.gc, 'undefined', 'ordinary export soak forbids explicit GC');
  assert.equal(typeof reverse, 'boolean'); assert.equal(typeof smoke, 'boolean');
  assert.ok(['float32', 'float64'].includes(dtype));
  const identity = sourceIdentity(resolve(packageRoot));
  const started = performance.now();
  let maximumSampledRss = process.memoryUsage().rss;
  assert.ok(maximumSampledRss < 1024 ** 3, 'export soak cannot start above 1 GiB RSS');
  const worker = new Worker(new URL(import.meta.url), { workerData: { kind: 'export-soak', identity, reverse, smoke, dtype } });
  let timer, deadline, exited = false, result;
  const samples = [];
  const total = smoke ? 3 : 100;
  let awaitingSample = false;
  try {
    await new Promise((fulfill, reject) => {
      const sampleRss = () => {
        maximumSampledRss = Math.max(maximumSampledRss, process.memoryUsage().rss);
        if (maximumSampledRss >= 1024 ** 3) reject(new Error('export soak exceeded 1 GiB sampled RSS'));
      };
      timer = setInterval(sampleRss, 20);
      deadline = setTimeout(() => reject(new Error('export soak exceeded five minutes')), 300_000);
      worker.on('message', message => {
        try {
          assert.ok(message && typeof message === 'object');
          if (message.type === 'values') {
            assert.equal(awaitingSample, false, 'more than one output in flight');
            assert.ok(samples.length < total);
            const checkedValues = verifyValues(message, samples.length + 1, reverse, smoke, dtype);
            message.values = null; // Receiver keeps no output reference when acknowledging.
            awaitingSample = true;
            worker.postMessage({ batch: samples.length + 1, checkedValues });
          } else if (message.type === 'sample') {
            assert.equal(awaitingSample, true);
            assert.equal(message.sample.batch, samples.length + 1);
            samples.push(message.sample); awaitingSample = false;
            sampleRss();
          } else {
            assert.equal(message.type, 'result');
            assert.equal(result, undefined, 'duplicate export result');
            assert.equal(awaitingSample, false);
            assert.equal(samples.length, total);
            result = message.report;
          }
        } catch (error) { reject(error); }
      });
      worker.once('error', reject);
      worker.once('exit', code => {
        exited = true; sampleRss();
        if (code !== 0 || !result) reject(new Error(`export worker exited ${code} without a complete result`));
        else fulfill();
      });
    });
  } catch (error) {
    error.exportReport = { mode: 'incomplete', reverse, dtype, identity, samples, maximumSampledRss,
      elapsedMs: performance.now() - started, acceptance: { passes: false, error: error.message } };
    throw error;
  } finally {
    clearInterval(timer); clearTimeout(deadline);
    if (!exited) await worker.terminate();
  }
  assert.deepEqual(sourceIdentity(identity.packageRoot), identity, 'export source changed during execution');
  assert.deepEqual(result.identity, identity);
  assert.equal(result.runtime.backend.tier, 'native');
  assert.equal(result.explicitGc, false);
  const report = { mode: smoke ? 'native-export-control-only' : 'native-export-soak', reverse,
    ...(dtype === 'float32' ? { dtype } : {}),
    identity, runtime: result.runtime, explicitGc: false, samples, elapsedMs: performance.now() - started,
    maximumSampledRss, maximumAllowedRss: 1024 ** 3 };
  return smoke ? report : finishExportReport(report);
}

if (workerData?.kind === 'export-soak') {
  assert.ok(parentPort);
  assert.equal(typeof globalThis.gc, 'undefined');
  const { identity, reverse, smoke, dtype } = workerData;
  assert.deepEqual(sourceIdentity(identity.packageRoot), identity);
  const require = createRequire(join(identity.packageRoot, 'package.json'));
  const np = require(join(identity.packageRoot, 'dist/index.js'));
  assert.equal(np.tier, 'native');
  assert.deepEqual(Object.keys(require.cache).filter(path => path.endsWith('.node')).map(path => realpathSync(path)), [identity.nativePath]);
  const exportBatch = length => {
    let input = (dtype === 'float32' ? Float32Array : Float64Array).from({ length }, (_, i) => valueAt(i));
    const owner = dtype === 'float32' ? np.fromFloat32Array(input, [length]) : np.fromFloat64Array(input, [length]);
    input = null;
    return np.toTypedArray(reverse ? owner.getItem('::-1') : owner);
  };
  for (const [i, elements] of (smoke ? [16, 32, 16] : EXPORT_LENGTHS).entries()) {
    let values = exportBatch(elements);
    const acknowledgement = once(parentPort, 'message');
    parentPort.postMessage({ type: 'values', batch: i + 1, values }, [values.buffer]);
    assert.equal(values.byteLength, 0, 'worker export did not detach');
    values = null;
    const [ack] = await acknowledgement;
    assert.deepEqual(ack, { batch: i + 1, checkedValues: elements });
    await turn();
    parentPort.postMessage({ type: 'sample', sample: { batch: i + 1, elements,
      ...(dtype === 'float32' ? { dtype } : {}),
      checkedValues: ack.checkedValues, reverse, phase: 'afterAcknowledgementAndYield', rss: process.memoryUsage().rss } });
  }
  parentPort.postMessage({ type: 'result', report: { identity, runtime: np.showRuntime(), explicitGc: false } });
  parentPort.close();
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [packageRoot, variant, ...extra] = process.argv.slice(2);
  assert.ok(packageRoot && ['c', 'reverse', 'smoke', 'smoke-reverse', 'float32-c', 'float32-reverse', 'float32-smoke', 'float32-smoke-reverse'].includes(variant) && extra.length === 0,
    'Usage: node tests/support/native-export-soak.mjs <package-root> <[float32-]c|[float32-]reverse|[float32-]smoke|[float32-]smoke-reverse>');
  runNativeExportSoak({ packageRoot, reverse: variant.includes('reverse'), smoke: variant.includes('smoke'),
    dtype: variant.startsWith('float32-') ? 'float32' : 'float64' })
    .then(report => console.log(JSON.stringify(report)))
    .catch(error => {
      if (error.exportReport) console.log(JSON.stringify(error.exportReport));
      console.error(error.stack ?? error);
      process.exitCode = 1;
    });
}
