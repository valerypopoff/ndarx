// Untimed counterpart to workflow-diagnostics. A process high-water mark
// cannot be reset between calls, so isolate every observation.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import { createWorkflowAdapters, portablePeerProvenance, readLocalWorkflowContext } from './workflow-adapters.mjs';
import { CONDITIONED_WORKFLOW_CASES, createWorkflowFixture, verifyWorkflowOutput } from './workflow-cases.mjs';
import { scenarioRunner } from './workflow-diagnostics.mjs';

const defaultPeers = ['ndarx-stable', 'numpy-ts', 'typedarray'];
const allPeers = [...defaultPeers, 'pyodide-numpy'];
const peak = () => process.resourceUsage().maxRSS * 1024;

async function observe({ id, implementation, local }) {
  const item = CONDITIONED_WORKFLOW_CASES.find(c => c.id === id);
  assert.ok(item && allPeers.includes(implementation));
  assert.equal(globalThis.gc, undefined, 'use ordinary GC for the memory diagnostic');
  const [adapter] = await createWorkflowAdapters({ include: [implementation], packageRoot: local.localPackageRoot });
  assert.equal(adapter.supports(item), null);
  const fixture = createWorkflowFixture(item);
  const run = scenarioRunner(adapter, item, fixture, null, local);
  const beforeBytes = process.memoryUsage.rss();
  const beforePeakBytes = peak();
  let output;
  try {
    output = await run();
  } finally {
    run.dispose?.();
  }
  const peakBytes = peak();
  const correctness = verifyWorkflowOutput(fixture, output);
  return { id, implementation, pid: process.pid, peer: portablePeerProvenance(adapter),
    input: fixture.inputHash, expected: fixture.expectedHash, correctness,
    inputBytes: fixture.inputs.samples.byteLength, outputBytes: output.byteLength,
    beforeBytes, beforePeakBytes, peakBytes };
}

async function collect(localPackageRoot, option, ...extra) {
  assert.ok(localPackageRoot && (option === undefined || option === '--with-pyodide') && !extra.length,
    'Usage: node benchmarks/workflow-memory.mjs <installed ndarx root> [--with-pyodide]');
  const peers = option ? allPeers : defaultPeers;
  const local = await readLocalWorkflowContext({ localPackageRoot });
  const threads = Object.fromEntries(BENCHMARK_THREAD_ENV_KEYS.map(key => [key, process.env[key] ?? null]));
  const observations = [];
  const identities = new Map();
  for (const { id } of CONDITIONED_WORKFLOW_CASES) {
    const fixtures = new Set();
    for (let round = 0; round < peers.length; round++) {
      for (let j = 0; j < peers.length; j++) {
        const implementation = peers[(round + j) % peers.length];
        const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--observe'], {
          input: JSON.stringify({ id, implementation, local }), encoding: 'utf8', timeout: 60_000, windowsHide: true,
        });
        if (child.error) throw child.error;
        assert.equal(child.status, 0, child.stderr);
        const result = JSON.parse(child.stdout);
        assert.equal(result.id, id);
        assert.equal(result.implementation, implementation);
        if (identities.has(implementation)) assert.deepEqual(result.peer, identities.get(implementation));
        identities.set(implementation, result.peer);
        fixtures.add(result.input + result.expected);
        observations.push({ round, ...result });
      }
    }
    assert.equal(fixtures.size, 1, 'mismatched inputs or oracles');
  }
  await readLocalWorkflowContext(local);
  return { diagnostic: 'local untimed process peak RSS', node: process.version,
    platform: process.platform, arch: process.arch, threads, local, observations };
}

const result = process.argv[2] === '--observe'
  ? await observe(JSON.parse(readFileSync(0, 'utf8')))
  : await collect(...process.argv.slice(2));
console.log(JSON.stringify(result));
