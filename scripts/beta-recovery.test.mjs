import assert from 'node:assert/strict';
import test from 'node:test';
import { candidate, expected, mockReviewer, names, reconcile } from './beta-recovery.mjs';
import { npmTagForReleaseVersion, publishAuthorityForVersion } from './release-policy.mjs';

const entries = names.map((name, i) => ({name, sha256:'hash-'+i, integrity:'sri-'+i}));
function fixture(count, pending = false) {
  const registry = Object.fromEntries(entries.map((e,i) => [e.name, i < count ? expected(e) : null]));
  const journal = { candidate, confirmed:names.slice(0,count), pending: pending
    ? { name:names[count], sha256:entries[count].sha256 } : null };
  return { registry, journal, inspect: () => reconcile(entries, registry, journal) };
}

test('beta is excluded from both live authority and channel decisions', () => {
  assert.equal(candidate.version, '0.1.0-beta.1');
  assert.throws(() => publishAuthorityForVersion(candidate.version), /No publication authority/);
  assert.throws(() => npmTagForReleaseVersion(candidate.version, candidate.version), /Refusing publication/);
});

test('start, interruption and resume at each boundary including the root', () => {
  for (const [i, entry] of entries.entries()) {
    const start = fixture(i).inspect();
    assert.equal(start.name, entry.name);
    assert.equal(start.action, 'upload');
    const { registry, inspect } = fixture(i,true);
    const reviewer = mockReviewer();
    assert.equal(inspect().action, 'resolve-absence');
    assert.throws(() => reviewer.review(inspect(), 0), /not writable/);
    registry[entry.name] = { ...expected(entry), tags:{} };
    assert.equal(inspect().action, 'resolve-tag');
    assert.throws(() => reviewer.review(inspect(), 0), /not writable/);
    registry[entry.name] = expected(entry);
    assert.equal(inspect().action, 'acknowledge');
    assert.throws(() => reviewer.review(inspect(), 0), /not writable/);
  }
  assert.equal(fixture(8).inspect().action, 'complete');
});

test('never skip ahead, adopt existing names or repair a withdrawn tag', () => {
  for (let i = 0; i < names.length; i++) {
    const collision = fixture(0);
    collision.registry[names[i]] = expected(entries[i]);
    assert.throws(collision.inspect);
    const missing = fixture(7);
    delete missing.registry[names[i]];
    assert.throws(missing.inspect);
    const withdrawn = fixture(8);
    withdrawn.registry[names[i]].tags = {};
    assert.throws(withdrawn.inspect);
  }
  const gap = fixture(3,true);
  gap.registry.ndarx = expected(entries.at(-1));
  assert.throws(gap.inspect);
  gap.journal.confirmed.reverse();
  assert.throws(gap.inspect);
});

test('stop on remote and journal drift, including after a lost response', () => {
  for (const change of [
    {owners:['another']}, {owners:[candidate.owner,'unexpected']}, {sha256:'altered'},
    {integrity:'different'}, {versions:[candidate.version,'0.2.0']}, {deprecated:true},
    {tags:{latest:candidate.version}}, {tags:{next:'0.2.0'}}, {provenance:null},
    {provenance:{...expected(entries[0]).provenance, source:'another'}},
  ]) {
    for (const n of [0,7]) {
      const f = fixture(n,true);
      f.registry[names[0]] = { ...expected(entries[0]), ...change };
      assert.throws(f.inspect);
    }
  }
  const f = fixture(3,true);
  f.journal.pending.sha256 = 'wrong';
  assert.throws(f.inspect);
  const stale = fixture(0);
  stale.journal.candidate = {...candidate,manifest:'stale'};
  assert.throws(stale.inspect);
});

test('fresh review is time-limited, one-use, and bound to the action and full snapshot', () => {
  const r = mockReviewer();
  const d = fixture(7).inspect();
  const a = r.review(d, 100);
  r.consume(a,d,101);
  assert.throws(() => r.consume(structuredClone(a), d, 101));
  for (const time of [99, 1200100]) assert.throws(() => r.consume(r.review(d,100), d, time));
  for (const key of [...Object.keys(candidate), 'state','action','name','expires','issued']) {
    const original = r.review(d,100);
    assert.throws(() => r.consume({...original,[key]:'changed'}, d, 101));
    assert.throws(() => r.consume(original, d, 101));
  }
  assert.throws(() => r.consume(r.review(d,100), fixture(6).inspect(), 101));
  assert.throws(() => mockReviewer().consume(r.review(d,100),d,101));
});
