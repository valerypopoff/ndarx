import assert from 'node:assert/strict';
import { hash, names, origin, repository, version, workflow, slsa, validateApproval, verifyStatement } from './handoff.mjs';

export async function activeRun(a, fetchImpl = fetch) {
  validateApproval(a);
  const response = await fetchImpl('https://api.github.com/repos/' + repository + '/actions/runs/' + a.promotion,
    {redirect:'error', signal:AbortSignal.timeout(15000), headers:{'Cache-Control':'no-cache'}});
  assert.equal(response.status,200,'cannot establish approval status');
  const run = await response.json();
  assert.equal(run.repository.full_name,repository);
  assert.equal(run.path,workflow);
  assert.equal(run.event,'workflow_dispatch');
  assert.equal(run.head_sha,a.revision);
  assert.equal(String(run.id),a.promotion);
  assert.equal(String(run.run_attempt),a.promotionAttempt);
  assert.equal(run.head_branch,'v'+version);
  assert.equal(run.status,'in_progress','approval session no longer active');
  validateApproval(a);
}

// Require the identical signed release statement for a new upload. When
// resuming, only its original invocation ID may differ. The candidate,
// maintainer, tag, signer and both approved digests are still mandatory.
export async function inspectEntry(entry, a, client, verifier, prior = false) {
  const {name} = entry;
  const doc = await client.getPackageMetadata(name,{allowMissing:true});
  if (doc === undefined) return 'publish';
  assert.equal(doc.name,name);
  assert.ok(!doc.error && !doc.time?.unpublished && !Array.isArray(doc['dist-tags']));
  assert.deepEqual(Object.keys(doc.versions),[version],'unexpected registry version');
  assert.deepEqual(doc.maintainers.map(m=>m.name),[a.owner],'unexpected owner');
  const item = doc.versions[version];
  assert.equal(item.name,name);
  assert.equal(item.version,version);
  assert.ok(!item.deprecated,'withdrawn release');
  const tags = doc['dist-tags'];
  const tagged = Object.hasOwn(tags,'next');
  assert.deepEqual(tags,tagged ? {next:version} : {},'unexpected tag');
  const spec = name+'@'+version;
  const {dist} = item;
  assert.equal(dist.integrity,'sha512-'+Buffer.from(entry.sha512,'hex').toString('base64'));
  const bytes = await client.downloadTarball(dist.tarball,spec);
  assert.equal(hash(bytes),entry.sha256,'public bytes differ');
  assert.equal(hash(bytes,'sha512'),entry.sha512);
  assert.equal(dist.attestations.provenance.predicateType,slsa);
  const {attestations} = await client.getAttestations(dist.attestations.url,spec);
  assert.ok(attestations.some(t=>t.predicateType?.startsWith('https://github.com/npm/attestation/tree/main/specs/publish/')));
  const signed = attestations.filter(t=>t.predicateType===slsa);
  assert.equal(signed.length,1);
  const {bundle} = signed[0];
  let expected = a;
  if (prior && a.session==='resume') {
    const payload = JSON.parse(Buffer.from(bundle.dsseEnvelope.payload,'base64'));
    const id = payload.predicate.runDetails.metadata.invocationId;
    assert.ok(id.startsWith(origin+'/actions/runs/'));
    const match = /^([1-9]\d*)\/attempts\/([1-9]\d*)$/.exec(id.slice(origin.length+'/actions/runs/'.length));
    assert.ok(match,'invalid previous invocation');
    expected = {...a,promotion:match[1],promotionAttempt:match[2]};
  }
  verifyStatement(bundle,expected,entry,verifier);
  return tagged ? 'skip' : 'retag';
}

export async function snapshot(handoff, client, verifier) {
  const states = [];
  assert.deepEqual(handoff.entries.map(e=>e.name),names);
  for (const entry of handoff.entries) {
    states.push(await inspectEntry(entry,handoff.approval,client,verifier,true));
  }
  if (states.at(-1)!=='publish') {
    assert.ok(states.slice(0,-1).every(s=>s==='skip'),'root present with incomplete platform set');
  }
  return states;
}

export async function execute(handoff, {client,verifier,checkRun,confirm,write}) {
  const {approval:a, entries} = handoff;
  validateApproval(a);
  await checkRun(a);
  const states = await snapshot(handoff,client,verifier);
  assert.equal(states.every(s=>s==='publish'),a.session==='start','wrong start/resume mode');
  const receipt = [];
  for (const [i,entry] of entries.entries()) {
    const action = states[i];
    if (action==='skip') continue;
    await confirm(action,entry);
    if (entry.name==='ndarx') {
      assert.deepEqual(await snapshot(handoff,client,verifier), states,'platform drift before root');
    } else {
      assert.equal(await inspectEntry(entry,a,client,verifier,true),action,'registry drift');
    }
    await checkRun(a);
    validateApproval(a);
    await write(action,entry);
    // A failed read-back is ambiguous. Never retry a mutation.
    assert.equal(await inspectEntry(entry,a,client,verifier,action==='retag'),'skip','reconcile before retry');
    states[i]='skip';
    receipt.push({name:entry.name,action,sha256:entry.sha256});
  }
  assert.deepEqual(await snapshot(handoff,client,verifier),states);
  validateApproval(a);
  return receipt;
}
