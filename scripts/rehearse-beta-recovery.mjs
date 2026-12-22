// All writes go to newly created local scratch directories. No registry URL,
// credentials, outside commands or publish mode are accepted.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { candidate, digest, expected, mockReviewer, names, qualify, reconcile } from './beta-recovery.mjs';

const [directory, reports, summary, output, ...extra] = process.argv.slice(2);
assert.ok(output && !extra.length, 'Expected archive directory, reports directory, P1 summary and new output path');
const root = resolve(import.meta.dirname, '..');
const entries = await qualify(root, resolve(directory), resolve(reports), resolve(summary));
const json = path => JSON.parse(readFileSync(path, 'utf8'));

// Stop the writer before it can acknowledge the operation. Exclusive files
// make an accidental duplicate upload or tag write a hard failure.
const writer = `
  const {readFileSync, writeFileSync} = require('node:fs');
  const [name, action, cut, metadata] = process.argv.slice(1);
  const save = (suffix, data) => writeFileSync(name + suffix, data, {flag:'wx'});
  if (cut === 'before') process.exit(73);
  if (action === 'upload') {
    save('.tgz', readFileSync(0));
    save('.json', metadata);
    if (cut === 'untagged') process.exit(73);
  }
  save('.next', JSON.parse(metadata).versions[0]);
  if (cut === 'lost-response') process.exit(73);
`;

function drill(cut) {
  const dir = mkdtempSync(join(tmpdir(), 'ndarx-beta-recovery-'));
  const journalPath = join(dir, 'journal.json');
  const persist = value => writeFileSync(journalPath, JSON.stringify(value));
  const events = [];
  function readRegistry() {
    return Object.fromEntries(names.map(name => {
      const path = join(dir, name);
      const tagged = existsSync(path + '.next');
      if (!existsSync(path + '.json')) {
        assert.ok(!tagged && !existsSync(path + '.tgz'), 'partial or unreadable state');
        return [name, null];
      }
      const item = json(path + '.json');
      const bytes = readFileSync(path + '.tgz');
      assert.equal(digest(bytes), item.sha256, 'downloaded bytes changed');
      assert.equal('sha512-' + createHash('sha512').update(bytes).digest('base64'), item.integrity);
      assert.deepEqual(item.tags, {});
      if (tagged) item.tags.next = readFileSync(path + '.next', 'utf8');
      return [name, item];
    }));
  }
  const inspect = () => reconcile(entries, readRegistry(), json(journalPath));
  try {
    persist({ candidate, confirmed: [], pending: null });
    for (const entry of entries) {
      const start = inspect();
      assert.equal(start.action, 'upload');
      assert.equal(start.name, entry.name);
      const journal = json(journalPath);
      journal.pending = { name: entry.name, sha256: entry.sha256 };
      const dispatch = (decision, fault) => {
        const reviewer = mockReviewer();
        const approval = reviewer.review(decision, Date.now());
        const fresh = inspect();
        // Only this simulation knows the writer stopped before setting next.
        // An absent tag without that evidence could be a withdrawal.
        if (decision.action === 'restore-next') {
          assert.equal(cut, 'untagged');
          assert.equal(fresh.action, 'resolve-tag');
          fresh.action = 'restore-next';
        }
        reviewer.consume(approval, fresh, Date.now());
        assert.ok(['upload','restore-next'].includes(decision.action));
        assert.equal(decision.name, entry.name);
        assert.equal(digest(entry.bytes), entry.sha256);
        persist(journal);
        const result = spawnSync(process.execPath, ['-e', writer, entry.name, decision.action,
          fault, JSON.stringify({ ...expected(entry), tags: {} })], {
          cwd: dir, input: fault === 'before' || decision.action !== 'upload' ? undefined : entry.bytes,
          env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {},
          windowsHide: true, timeout: 30000,
        });
        assert.ifError(result.error);
        assert.equal(result.status, fault === 'none' ? 0 : 73, result.stderr.toString());
        events.push({ name: entry.name, action: decision.action, cut: fault, exit: result.status });
      };
      dispatch(start, cut);
      // Reconstruct state from persisted observations, never the exit code.
      const decision = inspect();
      if (cut === 'before') {
        assert.equal(decision.action, 'resolve-absence');
        // The isolated writer has terminated before touching storage. Only
        // this fixture can prove no request was sent. A 404 alone cannot.
        assert.deepEqual(readRegistry()[entry.name], null);
        persist({ candidate, confirmed: journal.confirmed, pending: null });
        dispatch(inspect(), 'none');
      } else if (cut === 'untagged') {
        assert.equal(decision.action, 'resolve-tag');
        dispatch({ ...decision, action: 'restore-next' }, 'none');
      }
      assert.equal(inspect().action, 'acknowledge');
      persist({ candidate, confirmed: [...journal.confirmed, entry.name], pending: null });
    }
    assert.equal(inspect().action, 'complete');
    const final = readRegistry();
    assert.deepEqual(names.map(name => final[name]), entries.map(expected));
    const withdrawn = [];
    if (cut === 'none') {
      // Separate incident scenario. Withdraw root first and retain every version.
      for (const name of [...names].reverse()) {
        renameSync(join(dir, name + '.next'), join(dir, name + '.withdrawn'));
        withdrawn.push(name);
        assert.throws(inspect, /confirmed package changed/);
      }
      assert.deepEqual(Object.values(readRegistry()), entries.map(e => ({ ...expected(e), tags: {} })));
    }
    return { cut, events, confirmed: json(journalPath).confirmed, withdrawn, complete: true };
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

const drills = ['none','before','untagged','lost-response'].map(drill);
const result = { ...candidate, simulated: true, publicWrites: 0, node: process.version,
  files: entries.map(({ name, sha256 }) => ({ name, sha256 })), drills };
writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log('Offline only. Clean run and 24 interrupted writes recovered. No publication authority.');
