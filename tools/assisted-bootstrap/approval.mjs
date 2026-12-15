import assert from 'node:assert/strict';
import { mkdir, appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { verifyPromotion, checkCandidateSource } from '../../scripts/application-promotion.mjs';
import { loadReleaseArchives } from '../../scripts/release-archives.mjs';
import { hasNpmWriteCredential } from '../../scripts/release-policy.mjs';
import { createRegistryClient, verifyRegistryRelease, expectedPublishedPackages } from '../../scripts/verify-published-release.mjs';
import { assertPublicationArchive } from '../../scripts/publish-archive-snapshot.mjs';
import { describe, repository, version, ref, workflow, policy, toolkit, validateApproval, seal, openHandoff, windowMs } from './handoff.mjs';
import { snapshot } from './registry.mjs';

// Keep evidence payloads, network errors and assertion details out of Actions logs.
let stage = 'workflow identity';
async function main() {
  const env = process.env;
  const [command] = process.argv.slice(2);
  assert.ok(command === 'issue' || command === 'finish');
  assert.equal(env.GITHUB_ACTIONS, 'true');
  assert.equal(env.GITHUB_REPOSITORY,repository);
  assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');
  assert.equal(env.GITHUB_REF,ref);
  assert.equal(env.GITHUB_WORKFLOW_REF,repository+'/'+workflow+'@'+ref);
  assert.equal(env.GITHUB_WORKFLOW_SHA,env.GITHUB_SHA);
  assert.equal(env.GITHUB_SHA,env.NDARX_CANDIDATE_REVISION);
  assert.equal(env.RUNNER_ENVIRONMENT,'github-hosted');
  assert.equal(env.NDARX_PROVENANCE_MODE,'public');
  stage = 'npm credential exclusion';
  assert.ok(!hasNpmWriteCredential(env),'unexpected npm credential');
  stage = 'fresh attempt';
  assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
  assert.match(env.NDARX_OPERATOR_SHA256,/^[a-f0-9]{64}$/);
  stage = 'separate protected approval';
  assert.equal(env.NDARX_ASSISTED_APPROVAL,[env.GITHUB_SHA,env.NDARX_CANDIDATE_RUN_ID,
    env.NDARX_CANDIDATE_RUN_ATTEMPT,env.NDARX_APPROVED_MANIFEST_SHA256,
    env.NDARX_APPROVED_A5_SHA256,env.NDARX_BOOTSTRAP_SESSION,env.NDARX_OPERATOR_SHA256].join('/'),
    'separate protected authorization required for this promotion attempt');
  const release = resolve('candidate-evidence/release-packages');
  const dir = resolve(env.RUNNER_TEMP,'assisted-bootstrap');
  stage = 'approved A5 Git blob and retained candidate';
  const candidateExpires = await verifyPromotion(release);
  checkCandidateSource(env.GITHUB_SHA);
  const archives = await loadReleaseArchives(release);
  assert.equal(archives.manifestSha256,env.NDARX_APPROVED_MANIFEST_SHA256);
  assert.equal(archives.manifest.packageVersion,version);
  const issued = Date.now();
  const a = {
    repository, workflow, ref, version, operator:env.NDARX_OPERATOR_SHA256, revision:env.GITHUB_SHA, owner:env.NDARX_NPM_OWNER,
    promotion:env.GITHUB_RUN_ID, promotionAttempt:env.GITHUB_RUN_ATTEMPT,
    run:env.NDARX_CANDIDATE_RUN_ID, attempt:env.NDARX_CANDIDATE_RUN_ATTEMPT,
    blob:env.NDARX_APPROVED_A5_BLOB, application:env.NDARX_APPROVED_A5_SHA256,
    manifest:archives.manifestSha256, session:env.NDARX_BOOTSTRAP_SESSION,
    issued, candidateExpires, expires:Math.min(issued+windowMs,Date.parse(candidateExpires)),
  };
  validateApproval(a);
  const client = createRegistryClient({fetchImpl:(url,opts)=>fetch(url,{...opts,redirect:'error'})});
  stage = 'trusted root';
  const verifier = await toolkit().createVerifier(policy(a.revision));
  if (command==='issue') {
    stage = 'archive and registry preflight';
    const [root,...platforms] = expectedPublishedPackages(archives);
    const entries = [];
    for (const {name,tarball} of [...platforms,root]) {
      const manifest = [archives.manifest.root,...archives.manifest.platforms].find(m=>m.name===name);
      const bytes = await assertPublicationArchive({name,tarball,sha256:manifest.sha256},archives.stagingDirectory);
      entries.push({name,bytes});
    }
    const before = await snapshot({approval:a,entries:entries.map(({name,bytes})=>describe(name,bytes))},client,verifier);
    assert.equal(before.every(s=>s==='publish'),a.session==='start','wrong start/resume mode');
    await mkdir(dir,{mode:0o700});
    stage = 'signing and read-back';
    const digest = await seal(dir,a,entries,toolkit());
    const handoff = await openHandoff(dir,digest,a.revision);
    const states = await snapshot(handoff,client,verifier);
    assert.deepEqual(states,before,'registry changed while signing');
    await appendFile(env.GITHUB_OUTPUT,'digest='+digest+'\n');
    console.log('Approved handoff SHA-256',digest,'revision',a.revision,'expires',new Date(a.expires).toISOString());
  } else {
    stage = 'handoff and public registry reconciliation';
    const handoff = await openHandoff(dir,env.NDARX_HANDOFF_DIGEST,a.revision);
    const signed = handoff.approval;
    assert.deepEqual(signed,{...a,issued:signed.issued,expires:signed.expires});
    // Poll public metadata only. The existing independent verification
    // matrix remains mandatory and cannot run until all eight are present.
    for (;;) {
      validateApproval(signed);
      const root = await client.getPackageMetadata('ndarx',{allowMissing:true});
      if (root?.['dist-tags']?.next===version) break;
      await delay(15000);
    }
    assert.ok((await snapshot(handoff,client,verifier)).every(s=>s==='skip'),'incomplete registry state');
    await verifyRegistryRelease({archives,npmTag:'next',provenanceMode:'public',registryClient:client});
    validateApproval(signed);
    console.log('Verified assisted publication',handoff.digest);
  }
}

main().catch(() => {
  console.error('Assisted bootstrap failed during', stage);
  process.exitCode = 1;
});
