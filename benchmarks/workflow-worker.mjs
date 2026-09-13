/** One owned Worker-thread execution of a selected workflow adapter. */
import { parentPort } from 'node:worker_threads';

import { createWorkflowAdapters } from './workflow-adapters.mjs';
import { createWorkflowFixture } from './workflow-cases.mjs';

if (!parentPort) throw new Error('workflow worker must run in a Node.js Worker thread');

parentPort.once('message', async (message) => {
  try {
    const [adapter] = await createWorkflowAdapters({ include: [message?.implementationId] });
    const fixture = createWorkflowFixture(message?.benchmarkCase);
    // Preserve the parent-owned input contract: structured-clone the supplied
    // samples into the worker rather than reconstructing an unrelated fixture.
    fixture.inputs.samples.set(message?.samples);
    const result = adapter.createRunner(fixture)();
    parentPort.postMessage({ ok: true, result });
  } catch (error) {
    parentPort.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) });
  } finally {
    parentPort.close();
  }
});
