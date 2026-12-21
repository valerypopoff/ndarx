import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateKeyPairSync, sign, verify } from 'node:crypto';
import * as tar from 'tar';
import { join } from 'node:path';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { DIRECT_PUBLISH_GUARD } from '../../scripts/package-contract.mjs';
import { getPhysicalTemporaryDirectory } from '../../scripts/physical-temporary-directory.mjs';
import { activeRun, execute, snapshot } from './registry.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { isolated } from './environment.mjs';
import { runSession, npmArgs, prepare, claim } from './operator.mjs';
import { names, version, workflow, ref, repository, policy, toolkit, encode, hash, openHandoff,
  describe, seal, validateApproval, verifyStatement, statementType, slsa } from './handoff.mjs';

const {privateKey,publicKey} = generateKeyPairSync('ed25519');
const signature = b => sign(null,b,privateKey).toString('base64');
// No online signing. The Ed25519 fixture exercises the complete signed data path
// while the separate public bundle control tests the pinned Sigstore verifier.
const signer = {
  sign: bytes => ({messageSignature:{signature:signature(bytes)}}),
  attest: (bytes,payloadType) => ({dsseEnvelope:{payloadType,payload:bytes.toString('base64'),
    signatures:[{sig:signature(bytes)}]}}),
};
const verifier = {
  verify(bundle,data) {
    const bytes = data ?? Buffer.from(bundle.dsseEnvelope.payload,'base64');
    const sig = data ? bundle.messageSignature.signature : bundle.dsseEnvelope.signatures[0].sig;
    assert.ok(verify(null,bytes,publicKey,Buffer.from(sig,'base64')),'signature failure');
  },
};
const issued=Date.now()-100;
const approval={operator:"f".repeat(64),repository,workflow,ref,version,issued,expires:issued+1_200_000,
  candidateExpires:new Date(issued+2_000_000).toISOString(),promotion:'23',promotionAttempt:'1',
  revision:'a'.repeat(40),run:'11',attempt:'1',application:'b'.repeat(64),manifest:'c'.repeat(64),
  blob:'e'.repeat(40),session:'start',owner:'tester'};
const base=await mkdtemp(join(getPhysicalTemporaryDirectory(),'assisted-test-'));
const dir=join(base,'handoff');
let original,archives;
const read = (digest,revision=approval.revision) => openHandoff(dir,digest,revision,opts=>{
  assert.deepEqual(opts,policy(approval.revision));
  return verifier;
});
async function archive(name,extra={}) {
  const file=join(base,name+'.tgz');
  const optionalDependencies=name==='ndarx'?Object.fromEntries(names.slice(0,-1).map(n=>[n,version])):undefined;
  await writeFile(join(base,'package/package.json'),encode({name,version,optionalDependencies,
    scripts:{prepublishOnly:DIRECT_PUBLISH_GUARD},...extra}));
  await tar.c({gzip:true,file,cwd:base},['package/package.json']);
  return {name,bytes:await readFile(file)};
}
before(async()=>{
  await mkdir(dir);
  await mkdir(join(base,'package'));
  archives=[];
  for(const n of names) archives.push(await archive(n));
  original=await read(await seal(dir,approval,archives,signer));
});
after(()=>rm(base,{recursive:true,force:true}));

test('all archives verified before returning a handoff',()=>{
  assert.equal(typeof toolkit().createVerifier,'function');
  assert.equal(typeof toolkit().sign,'function');
  assert.deepEqual(original.entries.map(e=>e.name),names);
  assert.equal(original.entries.at(-1).name,'ndarx');
  assert.equal(names.length,8);
  const re=new RegExp(policy(approval.revision).certificateIdentityURI);
  const identity='https://github.com/'+repository+'/'+workflow+'@'+ref;
  assert.ok(re.test(identity));
  for(const s of [identity+'2',identity.replace('.yml','xyml'),identity.replace('tags','heads')])assert.ok(!re.test(s));
});
test('reject wrong approval, signer, altered files and extra entries',async()=>{
  await assert.rejects(read('d'.repeat(64)),/digest/);
  await assert.rejects(openHandoff(dir,original.digest,'d'.repeat(40),()=>verifier));
  await assert.rejects(openHandoff(dir,original.digest,approval.revision,
    ()=>({verify(){throw Error('wrong signer')}})),/wrong signer/);
  for(const file of ['handoff.json','handoff.sigstore','ndarx.tgz',names[0]+'.sigstore']){
    const p=join(dir,file),data=await readFile(p);
    try{
      await writeFile(p,Buffer.from('null'));
      await assert.rejects(read(original.digest));
    }finally{await writeFile(p,data)}
  }
  const other=join(dir,'extra');
  await writeFile(other,'extra');
  await assert.rejects(read(original.digest),/unexpected handoff/);
  await rm(other);
});
test('reject unsafe tarball policy before login',async()=>{
  for(const extra of [{publishConfig:{registry:'https://example.org'}},{scripts:{}},
    {name:'other'},{version:'0.1.0-alpha.2'},{optionalDependencies:{}},{private:true}]){
    const e=await archive('ndarx',extra);
    assert.throws(()=>describe(e.name,e.bytes));
  }
});
test('reject stale, reordered, mismatched and cross-run evidence',async()=>{
  for(const extra of [{issued:Date.now()+5000},{expires:issued},{expires:issued+1_200_001},
    {candidateExpires:'invalid'},{session:'force'},{ref:'refs/heads/main'},{owner:''},{run:'0'},{promotionAttempt:'2'}]){
    assert.throws(()=>validateApproval({...approval,...extra}));
  }
  await assert.rejects(seal(dir,approval,archives.slice().reverse(),signer));
  const entry=original.entries[0];
  const b=JSON.parse(entry.bundle);
  assert.equal(b.dsseEnvelope.payloadType,statementType);
  for(const key of ['run','attempt','revision','manifest','application','promotion','promotionAttempt','blob','owner']){
    assert.throws(()=>verifyStatement(b,{...approval,[key]:'other'},entry,verifier));
  }
  b.dsseEnvelope.signatures[0].sig='AA==';
  assert.throws(()=>verifyStatement(b,approval,entry,verifier),/signature failure/);
});
test('active approval must still be the same run and attempt',async()=>{
  const run={id:23,run_attempt:1,event:'workflow_dispatch',head_sha:approval.revision,
    path:workflow,head_branch:'v'+version,repository:{full_name:repository},status:'in_progress'};
  const check=patch=>activeRun(approval,async()=>({status:200,json:()=>({...run,...patch})}));
  await check({});
  for(const delta of [{status:'completed'},{run_attempt:2},{head_branch:'main'},{head_sha:'bad'},
    {event:'push'},{path:'other'},{id:24}])await assert.rejects(check(delta));
});
function registry(){
  const docs=new Map(),blobs=new Map(),writes=[];
  function put(entry){
    const {name,bytes,bundle}=entry;
    const dist={integrity:'sha512-'+hash(bytes,'sha512','base64'),tarball:name,
      attestations:{url:name,provenance:{predicateType:slsa}}};
    blobs.set(name,{bytes,bundle:JSON.parse(bundle)});
    docs.set(name,{name,maintainers:[{name:approval.owner}],versions:{[version]:{name,version,dist}},
      'dist-tags':{next:version}});
  }
  const client={getPackageMetadata:n=>docs.get(n),downloadTarball:n=>blobs.get(n).bytes,
    getAttestations:n=>({attestations:[{predicateType:slsa,bundle:blobs.get(n).bundle},
      {predicateType:'https://github.com/npm/attestation/tree/main/specs/publish/v0.1'}]})};
  const opts={client,verifier,checkRun:async()=>{},confirm:async()=>{},
    write(action,e){
      writes.push([action,e.name]);
      if(action==='publish'){assert.ok(!docs.has(e.name));put(e)}
      else docs.get(e.name)['dist-tags'].next=version;
    }};
  return {opts,client,docs,blobs,writes,put};
}
test('all interruption boundaries and previous signed invocation on resume',async()=>{
  const newDir=join(base,'resume');
  await mkdir(newDir);
  const digest=await seal(newDir,{...approval,promotion:'24',session:'resume'},archives,signer);
  const resume=await openHandoff(newDir,digest,approval.revision,()=>verifier);
  for(let i=0;i<=8;i++){
    const {opts,put,writes}=registry();
    original.entries.slice(0,i).forEach(put);
    await assert.rejects(execute(i?original:resume,opts),/wrong start/);
    await execute(i?resume:original,opts);
    assert.deepEqual(writes,names.slice(i).map(n=>['publish',n]));
  }
  const {opts,put,docs,writes}=registry();
  put(original.entries[0]);
  docs.get(names[0])['dist-tags']={};
  await execute(resume,opts);
  assert.deepEqual(writes[0],['retag',names[0]]);
  assert.deepEqual(writes.at(-1),['publish','ndarx']);
});
test('no writes on conflict, invalid metadata or wrong invocation',async()=>{
  for(const change of [
    d=>d.maintainers=[],d=>d['dist-tags'].latest=version,d=>d['dist-tags'].next='0.1.0-alpha.2',
    d=>d.versions[version].deprecated='withdrawn',d=>d.versions[version].dist.integrity='bad',
    d=>d.versions[version].dist.attestations={},d=>d.versions[version].dist.tarball=names[0],
    d=>d.versions[version].dist.attestations.url=names[0],d=>d.versions.bad={},d=>d.time={unpublished:{}},
  ]){
    const {opts,writes,docs,put}=registry();
    original.entries.forEach(put);
    change(docs.get('ndarx'));
    await assert.rejects(snapshot(original,opts.client,verifier));
    assert.deepEqual(writes,[]);
  }
});
test('cancellation, ambiguous write and platform drift block further writes',async()=>{
  for(const mode of ['cancel','timeout','drift','refusal']){
    const {opts,docs,writes}=registry();
    const write=opts.write;
    if(mode==='cancel')opts.checkRun=()=>{throw Error(mode)};
    if(mode==='refusal')opts.confirm=()=>{throw Error(mode)};
    opts.write=(op,e)=>{
      write(op,e);
      if(mode==='timeout')throw Error(mode);
      if(mode==='drift' && writes.length===7)docs.delete(names[0]);
    };
    await assert.rejects(execute(original,opts));
    assert.equal(writes.length,mode==='timeout'?1:mode==='drift'?7:0);
  }
});
test('npm login isolation, detached provenance and restricted commands',()=>{
  const env=isolated(base,{...process.env,NODE_AUTH_TOKEN:'secret',NPM_CONFIG_PASSWORD:'secret',NODE_OPTIONS:'secret',
    ComSpec:'secret',BROWSER:'secret',NPM_CONFIG_BROWSER:'secret'});
  assert.ok(!Object.values(env).includes('secret'));
  assert.equal(env.npm_config_browser,'false');
  assert.equal(env.npm_config_ignore_scripts,'true');
  assert.equal(env.npm_config_fetch_retries,'0');
  const args=npmArgs('publish','ndarx',base);
  assert.ok(args.includes('--provenance-file='+join(base,'ndarx.sigstore')));
  assert.ok(args.includes('--tag=next'));
  assert.deepEqual(npmArgs('retag','ndarx',base),['dist-tag','add','ndarx@'+version,'next']);
  assert.throws(()=>npmArgs('other','ndarx',base));
});

test('challenge is private to one workstation and consumed exactly once',async()=>{
  const operator=await prepare(base);
  await assert.rejects(claim({...approval,operator},dir));
  const attempts=await Promise.allSettled([claim({...approval,operator},base),claim({...approval,operator},base)]);
  assert.equal(attempts.filter(t=>t.status==='fulfilled').length,1);
  await assert.rejects(claim({...approval,operator},base));
  await assert.rejects(claim({...approval,operator,promotion:'42'},base));
});

test('approval requires protected tag, fresh attempt and A5 before signing or registry reads',()=>{
  const a=approval;
  const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repository,GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:ref,
    GITHUB_WORKFLOW_REF:repository+'/'+workflow+'@'+ref,GITHUB_WORKFLOW_SHA:a.revision,GITHUB_SHA:a.revision,
    NDARX_CANDIDATE_REVISION:a.revision,RUNNER_ENVIRONMENT:'github-hosted',GITHUB_RUN_ATTEMPT:'1',
    NDARX_NPM_OWNER:a.owner,NDARX_CANDIDATE_RUN_ID:a.run,NDARX_CANDIDATE_RUN_ATTEMPT:a.attempt,
    NDARX_BOOTSTRAP_SESSION:a.session,NDARX_OPERATOR_SHA256:a.operator,NDARX_PROVENANCE_MODE:'public',
    NDARX_APPROVED_MANIFEST_SHA256:a.manifest,NDARX_APPROVED_A5_SHA256:a.application,RUNNER_TEMP:base,
    NDARX_ASSISTED_APPROVAL:[a.revision,a.run,a.attempt,a.manifest,a.application,a.session,a.operator].join('/')};
  const script=fileURLToPath(new URL('./approval.mjs',import.meta.url));
  for(const [patch,pattern] of [
    [{},/approved A5 Git blob/],[{NDARX_OPERATOR_SHA256:'b'.repeat(64)},/separate protected/],
    [{NODE_AUTH_TOKEN:'dummy'},/npm credential exclusion/],
    [{GITHUB_ACTIONS:'false'},/workflow identity/],[{GITHUB_RUN_ATTEMPT:'2'},/fresh attempt/],[{GITHUB_REF:'refs\/heads\/main'},/workflow identity/],
    [{NDARX_BOOTSTRAP_SESSION:'resume'},/separate protected/],
  ]){
    const r=spawnSync(process.execPath,[script,'issue'],{env:{...env,...patch},encoding:'utf8',timeout:15000});
    assert.equal(r.status,1);
    assert.match(r.stderr,pattern);
    assert.ok(!r.stderr.includes('dummy') && !r.stderr.includes(a.operator));
  }
});

test('interactive session preserves bytes, stops on uncertainty and always attempts logout',async()=>{
  for (const mode of ['complete','login','owner','timeout','logout']) {
    const directory = await mkdtemp(join(base,'operator-'));
    const operator = await prepare(directory);
    const handoff = {...original,approval:{...approval,operator}};
    const {client,put} = registry();
    const commands = [], confirmations = [];
    let home, count = 0;
    const result = runSession(handoff,{
      directory,client,verifier,checkRun:async()=>{},ask:text=>confirmations.push(text),
      launch(executable,[cli,...args],options) {
        assert.equal(executable,process.execPath);
        assert.ok(cli.endsWith(join('cli','node_modules','.ndarx-cli','bin','npm-cli.js')));
        home ??= options.cwd;
        assert.equal(home,options.cwd);
        assert.equal(options.env.HOME,home);
        assert.equal(options.env.npm_config_fetch_retries,'0');
        assert.equal(options.env.npm_config_browser,'false');
        const command=args[0];
        if(command==='login') assert.deepEqual(args,['login','--auth-type=web']);
        commands.push(command);
        if(command==='publish') {
          const entry=handoff.entries[count++];
          assert.equal(options.env.NDARX_ARCHIVE_SHA256,entry.sha256);
          assert.deepEqual(args,npmArgs('publish',entry.name,home));
          assert.deepEqual(readFileSync(args[1]),entry.bytes);
          assert.deepEqual(readFileSync(join(home,entry.name+'.sigstore')),entry.bundle);
          put(entry);
          if(mode==='timeout') return {error:new Error('timeout')};
        }
        return {status:command===mode?1:0,stdout:command==='--version'?'12.2.3':
          command==='whoami'?(mode==='owner'?'other':approval.owner):''};
      },
    });
    if(mode==='complete') await result;
    else await assert.rejects(result,/login failed|wrong npm account|publish failed|confirm logout/);
    assert.equal(commands.at(-1),'logout');
    assert.equal(count,mode==='timeout'?1:['complete','logout'].includes(mode)?8:0);
    assert.equal(confirmations.length,count+1);
    assert.equal(existsSync(home),false);
    const receipt=join(directory,approval.promotion+'-1','receipt.json');
    if(count===8) assert.deepEqual(JSON.parse(await readFile(receipt)).receipt.map(e=>e.name),names);
    else assert.equal(existsSync(receipt),false);
  }
});
