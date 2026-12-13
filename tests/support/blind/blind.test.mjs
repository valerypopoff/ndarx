import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAccess } from './review.mjs';
import { parseInstall } from './run.mjs';
import { grade } from './grade.mjs';
import { holdout, profile, publicJobs } from './tasks.mjs';

test('offline relay admits only the selected archive set and documented install flags', () => {
  const files = ['root.tgz', 'native.tgz'];
  const init = 'npm init -y';
  const install = 'npm install --ignore-scripts --omit=optional ../archives/native.tgz ../archives/root.tgz';
  assert.equal(parseInstall([init, install], files).length, 2);
  for (const line of [install.replace('--ignore-scripts', ''), install.replace('--omit=optional', ''),
    install.replace('root.tgz', 'unknown.tgz'), install + ' other', install + ' --prefix=..']) {
    assert.throws(() => parseInstall([init, line], files));
  }
  assert.throws(() => parseInstall([init, install], ['root.tgz']));
});

test('an intervention, extra tool access or edited message invalidates the session', () => {
  const log = { id: 'session', model: profile.model, reasoning: profile.reasoning, context: 'fresh',
    exposures: [], interventions: [], turns: [{ status: 'completed', actions: [
      { type: 'commandExecution', exitCode: 0, command: 'Get-Content -Raw -LiteralPath "$env:TEMP/ndarx-p44-inbox-test/public.txt"' },
      { type: 'agentMessage', phase: 'final_answer', text: 'SUBMIT\nsource' },
    ] }] };
  const actions = [{ lines: ['SUBMIT', 'source'] }];
  assert.equal(checkAccess(log, actions), 'ndarx-p44-inbox-test');
  const linux = structuredClone(log);
  linux.turns[0].actions[0].command = 'cat -- /tmp/ndarx-p44-inbox-test-wasm/public.txt';
  assert.equal(checkAccess(linux, actions), 'ndarx-p44-inbox-test-wasm');
  for (const mutate of [
    r => r.interventions.push('hint'), r => r.exposures.push('source'), r => { r.context = 'fork'; },
    r => { r.model = 'other'; }, r => { r.turns[0].actions[0].command += ' -Other'; },
    r => { r.turns[0].actions[0].exitCode = 1; }, r => r.turns[0].actions.push({ type: 'other' }),
    r => { r.turns[0].actions[1].text += 'edit'; },
  ]) {
    const changed = structuredClone(log);
    mutate(changed);
    assert.throws(() => checkAccess(changed, actions));
  }
});

for (const role of profile.roles) {
  test(role + ' uses fresh reproducible hidden values and repeats after invalid input', () => {
    const jobs = holdout(role, 42);
    assert.deepEqual(jobs, holdout(role, 42));
    assert.notDeepEqual(jobs[0], holdout(role, 43)[0]);
    assert.deepEqual(jobs.at(-1), jobs[0]);
    assert.ok(jobs.every(job => !publicJobs(role).some(sample => sample.x.join() === job.x.join())));
  });

  test(role + ' requires observed execution, numerical outputs and rejection before recovery', () => {
    const native = role === 'native';
    const runtime = { backend: { tier: role } };
    const jobs = publicJobs(role);
    const answer = native ? { runtime, points: [6, 0, -1, 3], energy: [36, 10], owned: true }
      : { runtime, means: [3, 2], spans: [4, 0] };
    const values = [5, -2, -2, 1];
    const ops = native ? [
      { name: 'matmul', changed: true, imported: true, x: jobs[0].x, weights: jobs[0].weights, product: values },
      { name: 'toTypedArray', copied: false, values }, { name: 'toTypedArray', copied: true, values },
    ] : [{ name: 'min', values: [1, 2] }, { name: 'max', values: [5, 2] }, { name: 'mean', values: [3, 2] }];
    const start = { name: 'showRuntime', value: runtime };
    const entry = 'installed';
    const events = [{ name: 'import', path: entry, runtime }, start, ...ops, start, start, ...ops]
      .map(e => ({ ...e, threadId: native ? 0 : 1, rss: 1024 }));
    const evidence = { role, jobs, runtime, entry, events, answers: [answer, { runtime, error: 'INVALID' }, answer] };
    assert.equal(grade(evidence).rejected, 1);
    for (const change of [
      r => { r.events.at(-1).threadId++; }, r => r.events.splice(2, 3),
      r => { r.answers[1].error = 'unknown'; }, r => r.answers.pop(),
      r => { r.answers[2][native ? 'points' : 'means'][0] = NaN; },
      r => { r.events[2][native ? 'changed' : 'values'] = false; },
      r => { r.events[4][native ? 'copied' : 'values'] = false; },
    ]) {
      const changed = structuredClone(evidence);
      change(changed);
      assert.throws(() => grade(changed));
    }
  });
}
