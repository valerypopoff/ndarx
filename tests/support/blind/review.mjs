// Local operator review. A raw run result alone cannot attest blind access.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256File } from '../../../scripts/artifact-provenance.mjs';
import { run } from '../../../scripts/packed-consumer.mjs';
import { profile } from './tasks.mjs';
import { grade } from './grade.mjs';

const read = path => JSON.parse(readFileSync(path, 'utf8'));

export function checkAccess(log, actions) {
  assert.ok(typeof log.id === 'string' && log.id.trim() && log.context === 'fresh');
  assert.equal(log.model, profile.model);
  assert.equal(log.reasoning, profile.reasoning);
  assert.deepEqual(log.interventions, []);
  assert.deepEqual(log.exposures, []);
  assert.ok(actions.length > 0 && log.turns.length === actions.length);
  const [command, ...messages] = log.turns.flatMap((turn, index) => {
    assert.equal(turn.status, 'completed');
    assert.equal(turn.actions.length, index === 0 ? 2 : 1, 'unexpected action count');
    return turn.actions;
  });
  assert.equal(command.type, 'commandExecution');
  assert.equal(command.exitCode, 0);
  const match = /^Get-Content -Raw -LiteralPath "\$env:TEMP\/(ndarx-p44-inbox-[a-z0-9-]+)\/public\.txt"$/.exec(command.command)
    ?? /^cat -- \/tmp\/(ndarx-p44-inbox-[a-z0-9-]+)\/public\.txt$/.exec(command.command);
  assert.ok(match, 'unexpected tool access');
  assert.equal(messages.length, actions.length);
  for (const [i, item] of messages.entries()) {
    assert.equal(item.type, 'agentMessage');
    assert.equal(item.phase, 'final_answer');
    assert.deepEqual(item.text.trim().split(/\r?\n/), actions[i].lines, 'relay changed the answer');
  }
  return match[1];
}

export function checkRelay(log, actions, expected) {
  const inbox = checkAccess(log, actions);
  const base = log.turns[0].actions[0].command.startsWith('cat -- ') ? '/tmp' : tmpdir();
  assert.equal(sha256File(join(base, inbox, 'public.txt')), expected, 'relayed packet changed');
}

function review(dir, role, node, audit) {
  run(node, [join(import.meta.dirname, 'run.mjs'), 'verify', dir], { capture: true });
  const result = read(join(dir, 'result.json'));
  const log = read(audit);
  const count = readdirSync(dir).filter(f => f.startsWith('action-')).length;
  const actions = Array.from({ length: count }, (_, i) => read(join(dir, 'action-' + (i + 1) + '.json')));
  checkRelay(log, actions, result.session.public);
  assert.equal(result.role, role);
  const frozen = read(join(dir, 'private.json'));
  const runtime = read(join(dir, 'fresh/identity.json')).runtime;
  const npm = read(join(dir, 'trial/--version.json')).stdout.trim();
  assert.equal(read(join(dir, 'fresh/--version.json')).stdout.trim(), npm);
  const record = read(join(dir, 'observed.json'));
  const events = record.stderr.trim().split('\n').map(line => JSON.parse(line));
  const input = { role, jobs: frozen.jobs, answers: JSON.parse(record.stdout), events, runtime,
    entry: join(dir, 'fresh/consumer/node_modules/ndarx/dist/index.js') };
  assert.equal(grade(input).rejected, 4);
  // Change a single fact in an otherwise passing observed execution.
  const changes = [
    r => r.answers.pop(),
    r => { r.answers[1].error = 'OK'; },
    r => { r.answers.at(-1).runtime.backend.tier = 'unknown'; },
    r => { r.events[0].path = 'checkout'; },
    r => { r.events.at(-1).threadId++; },
    r => { r.events[1].rss = profile.peakBytes; },
    r => r.events.splice(2, 1),
    role === 'native' ? r => { r.answers[0].energy[0]++; } : r => { r.answers[0].spans[0]++; },
    role === 'native' ? r => { r.events.find(e => e.name === 'matmul').changed = false; }
      : r => { for (const e of r.events) e.threadId = 0; },
    role === 'native' ? r => { for (const e of r.events) e.copied = false; }
      : r => { r.events.find(e => e.name === 'mean').values.reverse(); },
  ];
  for (const change of changes) {
    const altered = structuredClone(input);
    change(altered);
    assert.throws(() => grade(altered), 'grader accepted changed evidence');
  }
  return { role, thread: log.id, model: log.model, access: sha256File(audit),
    revision: frozen.verified.revision, freeze: result.session.freeze, packet: result.session.public,
    submission: result.submission.sha256, result: sha256File(join(dir, 'result.json')),
    node: runtime.runtime.node, npm, durationMs: result.durationMs, backend: runtime.backend, checked: result.checked,
    rejected: result.rejected, negativeControls: changes.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [logs, native, wasm, other, ...extra] = process.argv.slice(2);
  assert.ok(other && !extra.length, 'review.mjs <logs> <native-dir> <wasm-dir> <wasm-node>');
  const a = review(resolve(native), 'native', process.execPath, join(logs, 'native/access.json'));
  const b = review(resolve(wasm), 'wasm', resolve(other), join(logs, 'wasm/access.json'));
  assert.notEqual(a.thread, b.thread);
  assert.notEqual(a.packet, b.packet);
  assert.notEqual(a.submission, b.submission);
  assert.equal(a.revision, b.revision);
  console.log(JSON.stringify({ scope: 'local rehearsal only', results: [a, b] }, null, 2));
}
