/** One owned Worker-thread execution of a selected workflow adapter. */
import { parentPort } from 'node:worker_threads';
import { isDeepStrictEqual } from 'node:util';

import { readRetainedReleaseProvenance } from '../scripts/artifact-provenance.mjs';
import { createWorkflowAdapters, peerWithoutInstalledSourceHashes, portablePeerProvenance, readLocalWorkflowContext } from './workflow-adapters.mjs';
import { createWorkflowFixture } from './workflow-cases.mjs';

if (!parentPort) throw new Error('workflow worker must run in a Node.js Worker thread');

parentPort.once('message', async (message) => {
  try {
    const retained = message?.retained;
    const local = await readLocalWorkflowContext(message?.local ?? {});
    if (local && retained) throw new Error('owned workflow cannot mix local and retained selection');
    if (retained) {
      const release = readRetainedReleaseProvenance(retained.packageRoot, retained.releaseProvenance);
      if (release.sha256 !== retained.expectedReleaseSha256) {
        throw new Error('owned workflow worker changed release provenance');
      }
    }
    const [adapter] = await createWorkflowAdapters({
      include: [message?.implementationId], packageRoot: retained?.packageRoot ?? local?.localPackageRoot,
      verifyInstalledSource: !retained,
    });
    const observedPeer = portablePeerProvenance(adapter);
    const expectedPeer = retained
      ? peerWithoutInstalledSourceHashes(message?.expectedPeer) : message?.expectedPeer;
    if (expectedPeer && !isDeepStrictEqual(observedPeer, expectedPeer)) {
      throw new Error('owned workflow worker changed package or backend provenance');
    }
    // The parent already has an independent oracle. For current recipes use
    // the one-shot worker's private clone directly, as the example does.
    const fixture = message.benchmarkCase.conditioned
      ? { case: message.benchmarkCase, inputs: { samples: message.samples },
        ownsSamples: message.samples.buffer instanceof ArrayBuffer }
      : createWorkflowFixture(message.benchmarkCase);
    if (!message.benchmarkCase.conditioned) fixture.inputs.samples.set(message.samples);
    const run = adapter.createRunner(fixture);
    let result;
    try {
      result = run();
    } finally {
      run.dispose?.();
    }
    if (local) await readLocalWorkflowContext(local);
    parentPort.postMessage({ ok: true, result });
  } catch (error) {
    parentPort.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) });
  } finally {
    parentPort.close();
  }
});
