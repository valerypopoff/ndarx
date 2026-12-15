import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as sigstore from 'sigstore';
import { join } from 'node:path';
import { readdir, writeFile } from 'node:fs/promises';
import { readBoundedFile } from '../../scripts/bounded-evidence-file.mjs';
import { DIRECT_PUBLISH_GUARD, PLATFORM_PACKAGES, platformPackageName } from '../../scripts/package-contract.mjs';
import { inspectNpmArchiveBytes, MAX_COMPRESSED_ARCHIVE_BYTES } from '../../scripts/npm-archive.mjs';

export const repository = 'valerypopoff/ndarx';
export const version = '0.1.0-alpha.1';
export const ref = 'refs/tags/v' + version;
export const workflow = '.github/workflows/publish-candidate.yml';
export const origin = 'https://github.com/' + repository;
export const names = [...PLATFORM_PACKAGES.map(({target}) => platformPackageName('ndarx', target)), 'ndarx'];
export const hash = (data, algorithm = 'sha256', encoding = 'hex') =>
  createHash(algorithm).update(data).digest(encoding);
export const encode = value => Buffer.from(JSON.stringify(value));
export const statementType = 'application/vnd.in-toto+json';
export const slsa = 'https://slsa.dev/provenance/v1';
export const windowMs = 20 * 60_000;
const hex = /^[0-9a-f]{64}$/;
const commit = /^[0-9a-f]{40}$/;
export const toolkit = () => sigstore;

export function validateApproval(a, now = Date.now()) {
  for (const key of ['revision', 'blob']) assert.match(a[key], commit);
  for (const key of ['manifest', 'application', 'operator']) assert.match(a[key], hex);
  for (const key of ['run', 'attempt', 'promotion', 'promotionAttempt']) {
    assert.match(a[key], /^[1-9]\d*$/);
    assert.ok(Number.isSafeInteger(Number(a[key])));
  }
  assert.equal(a.promotionAttempt,'1');
  assert.notEqual(a.run, a.promotion);
  assert.equal(a.repository, repository);
  assert.equal(a.ref, ref);
  assert.equal(a.workflow, workflow);
  assert.equal(a.version, version);
  assert.match(a.session, /^(start|resume)$/);
  assert.match(a.owner, /^[a-z0-9][a-z0-9._-]{0,63}$/);
  assert.ok(Number.isSafeInteger(a.issued) && Number.isSafeInteger(a.expires));
  assert.ok(a.issued <= now && now < a.expires && a.expires <= a.issued + windowMs &&
    a.expires <= Date.parse(a.candidateExpires), 'invalid or expired approval');
}

export function policy(revision) {
  assert.match(revision, commit);
  const identity = origin + '/' + workflow + '@' + ref;
  return {
    certificateIssuer: 'https://token.actions.githubusercontent.com',
    certificateIdentityURI: '^' + identity.replaceAll('.', '\\.') + '$',
    certificateOIDs: { '1.3.6.1.4.1.57264.1.3': revision },
    tlogThreshold: 1, ctLogThreshold: 1, retry: 0, timeout: 15000,
  };
}

export function statement(a, entry) {
  return {
    _type: 'https://in-toto.io/Statement/v1',
    subject: [{ name: 'pkg:npm/' + entry.name + '@' + version, digest: { sha512: entry.sha512 } }],
    predicateType: slsa,
    predicate: {
      buildDefinition: {
        buildType: origin + '/verified-retained-release/v1',
        externalParameters: {
          workflow: { repository: origin, path: workflow, ref },
          candidate: origin + '/actions/runs/' + a.run + '/attempts/' + a.attempt,
          candidateSha256: hash(encode([a.revision,a.run,a.attempt,a.manifest,a.application,a.blob,a.owner])),
        },
        resolvedDependencies: [
          { uri: 'git+' + origin + '@' + ref, digest: { gitCommit: a.revision } },
          { uri: 'file:manifest.json', digest: { sha256: a.manifest } },
          { uri: 'file:application.json', digest: { sha256: a.application } },
        ],
      },
      runDetails: {
        builder: { id: 'https://github.com/actions/runner/github-hosted' },
        metadata: { invocationId: origin + '/actions/runs/' + a.promotion + '/attempts/' + a.promotionAttempt },
      },
    },
  };
}

export function verifyStatement(bundle, a, entry, verifier) {
  // Check exactly what npm will receive, including byte encoding and a single subject.
  assert.equal(bundle.dsseEnvelope.payloadType, statementType);
  assert.equal(bundle.dsseEnvelope.payload, encode(statement(a, entry)).toString('base64'),
    'unexpected provenance statement');
  verifier.verify(bundle);
}

export function describe(name, bytes) {
  const {packageManifest: pkg} = inspectNpmArchiveBytes(bytes);
  assert.equal(pkg.name, name);
  assert.equal(pkg.version, version);
  assert.ok(!pkg.private && !pkg.publishConfig && !pkg.packageExtensions, 'unsafe publish configuration');
  assert.equal(pkg.scripts?.prepublishOnly, DIRECT_PUBLISH_GUARD);
  for (const key of ['preinstall','install','postinstall','prepare','publish','postpublish']) {
    assert.ok(!pkg.scripts?.[key], 'unexpected lifecycle script');
  }
  if (name === 'ndarx') assert.deepEqual(pkg.optionalDependencies,
    Object.fromEntries(names.slice(0,-1).map(n => [n,version])));
  return { name, sha256: hash(bytes), sha512: hash(bytes, 'sha512') };
}

export async function seal(directory, approval, entries, signer) {
  validateApproval(approval);
  assert.deepEqual(entries.map(e => e.name), names);
  const packages = [];
  for (const {name, bytes} of entries) {
    const entry = describe(name, bytes);
    const bundle = encode(await signer.attest(encode(statement(approval, entry)), statementType));
    await writeFile(join(directory, name + '.tgz'), bytes, {flag:'wx'});
    await writeFile(join(directory, name + '.sigstore'), bundle, {flag:'wx'});
    packages.push({...entry, provenance: hash(bundle)});
  }
  validateApproval(approval);
  const data = encode({approval, packages});
  const signature = encode(await signer.sign(data));
  await writeFile(join(directory,'handoff.json'),data,{flag:'wx'});
  await writeFile(join(directory,'handoff.sigstore'),signature,{flag:'wx'});
  return hash(data);
}

export async function openHandoff(directory, digest, revision, makeVerifier = opts => toolkit().createVerifier(opts)) {
  assert.match(digest, hex);
  const read = (file, limit = 1024 ** 2) => readBoundedFile(directory, join(directory,file),limit);
  const files = ['handoff.json','handoff.sigstore', ...names.flatMap(n => [n+'.tgz',n+'.sigstore'])];
  assert.deepEqual((await readdir(directory)).sort(), files.sort(), 'unexpected handoff files');
  const data = await read('handoff.json');
  assert.equal(hash(data), digest, 'approval digest mismatch');
  const verifier = await makeVerifier(policy(revision));
  const signature = JSON.parse(await read('handoff.sigstore'));
  assert.ok(signature.messageSignature && !signature.dsseEnvelope, 'expected a detached signature');
  verifier.verify(signature, data);
  const {approval, packages} = JSON.parse(data);
  validateApproval(approval);
  assert.equal(approval.revision, revision);
  assert.deepEqual(packages.map(e=>e.name), names);
  const entries = [];
  for (const entry of packages) {
    const bytes = await read(entry.name+'.tgz', MAX_COMPRESSED_ARCHIVE_BYTES);
    const bundle = await read(entry.name+'.sigstore');
    assert.deepEqual(entry,{...describe(entry.name, bytes),provenance:hash(bundle)});
    verifyStatement(JSON.parse(bundle), approval, entry, verifier);
    entries.push({...entry, bytes, bundle});
  }
  validateApproval(approval);
  return {approval, entries, digest};
}
