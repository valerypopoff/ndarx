import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inventory, summarize, verdict } from './run.mjs';
import { resources } from './resources.mjs';
import { createWorkflowFixture, selectWorkflowCases } from '../workflow-cases.mjs';

const dir = process.argv[2];
const reports = readdirSync(dir).filter(f => f.endsWith('.json'))
  .map(f => JSON.parse(readFileSync(join(dir, f), 'utf8')));
assert(reports.length);
const native = 'ndarx-stable';
const first = reports[0];
const identities = new Map();
const results = [];
for (const report of reports) {
  const { host, id, peer, trials, status } = report;
  assert.deepEqual(host, first.host);
  // First throughput pilot predates the explicit metric field.
  const metric = report.metric ?? 'throughput';
  assert.equal(metric, first.metric ?? 'throughput');
  assert(['latency', 'throughput', 'sustained'].includes(metric));
  const latency = metric === 'latency';
  assert(['default', 'pinned'].includes(host.policy ?? 'default'));
  if (host.policy === 'pinned') assert(host.os === 'win32' && metric === 'sustained');
  const control = peer === native;
  const controls = reports.filter(r => r.id === id && r.peer === native);
  assert.equal(controls.length, 1);
  if (!control) assert.equal(controls[0].status, 'pass');
  assert.equal(reports.filter(r => r.id === id && r.peer === peer).length, 1);
  assert.equal(verdict(trials, control, latency), status);
  const fixture = createWorkflowFixture(selectWorkflowCases({ caseIds: [id] })[0]);
  const row = { id, peer, metric, status, rounds: [] };
  for (const { metadata, blocks, summary } of trials) {
    assert.deepEqual(summary, summarize(blocks, latency));
    assert.deepEqual(metadata.map(m => m.peer), [native, peer]);
    const round = { ...summary, sides: [] };
    for (const [side, { input, expected, setupMs, ...identity }] of metadata.entries()) {
      if (host.policy === 'pinned') assert.equal(identity.priority, -7);
      else assert.equal(identity.priority, undefined);
      assert.equal(input, fixture.inputHash);
      assert.equal(expected, fixture.expectedHash);
      if (identity.peer === native) {
        assert.equal(identity.source.runtime.tier, 'native');
        assert.match(identity.binary, /^[a-f0-9]{64}$/);
      }
      if (identities.has(identity.peer)) assert.deepEqual(identity, identities.get(identity.peer));
      identities.set(identity.peer, identity);
      const slots = blocks.flat().filter(s => s.side === side);
      const calls = slots.reduce((n, s) => n + s.count, 0);
      const values = slots.flatMap(s => s.samples ?? []).sort((a, b) => a - b);
      assert.equal(values.length, latency ? calls : 0);
      const percentile = p => values[Math.ceil(p * calls) - 1];
      round.sides.push({ calls, meanMs: slots.reduce((n, s) => n + s.elapsed, 0) / calls,
        resources: metric === 'sustained' ? resources(slots) : undefined,
        p50Ms: percentile(0.50), p95Ms: percentile(0.95), maxMs: values.at(-1) });
    }
    row.rounds.push(round);
  }
  results.push(row);
}
const expected = [];
for (const [id, peers] of Object.entries(inventory(first.host.suite))) {
  const control = results.find(r => r.id === id && r.peer === native);
  assert(control, 'missing control for ' + id);
  expected.push(id + '/' + native);
  if (control.status === 'pass') for (const peer of peers) expected.push(id + '/' + peer);
}
assert.deepEqual(results.map(r => r.id + '/' + r.peer).sort(), expected.sort(), 'incomplete or unexpected pairs');
console.log(JSON.stringify(results, null, 2));
