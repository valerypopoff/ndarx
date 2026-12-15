import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { releaseCli } from './cli/path.mjs';
import { fileURLToPath } from 'node:url';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { assertDirectoryChain, readBoundedFile } from '../../scripts/bounded-evidence-file.mjs';
import { getPhysicalTemporaryDirectory } from '../../scripts/physical-temporary-directory.mjs';
import { createRegistryClient } from '../../scripts/verify-published-release.mjs';
import { hash, names, version, openHandoff, policy, toolkit, validateApproval } from './handoff.mjs';
import { activeRun, execute, snapshot } from './registry.mjs';

export function npmArgs(action, name, home) {
  assert.ok(names.includes(name),'unexpected package');
  if (action==='retag') return ['dist-tag','add',name+'@'+version,'next'];
  assert.equal(action,'publish');
  return ['publish',join(home,name+'.tgz'),'--access=public','--tag=next',
    '--provenance-file='+join(home,name+'.sigstore')];
}

export function isolated(home, env) {
  return {
    ...(process.platform==='win32' ? {SystemRoot:env.SystemRoot,USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home} : {}),
    HOME:home, TMP:home, TEMP:home, TMPDIR:home,
    PATH:process.platform==='win32' ? join(env.SystemRoot,'System32') : '/usr/bin:/bin',
    npm_config_userconfig:join(home,'user.ini'), npm_config_globalconfig:join(home,'global.ini'),
    npm_config_cache:join(home,'cache'), npm_config_logs_max:'0', npm_config_update_notifier:'false',
    npm_config_fetch_retries:'0', npm_config_ignore_scripts:'true', npm_config_registry:'https://registry.npmjs.org/',
  };
}

function storage() {
  return assertDirectoryChain(join(homedir(),'.ndarx-bootstrap'),{create:true});
}

// Only the hash leaves this workstation. A consumed challenge cannot be
// reopened by re-downloading a public handoff or rerunning the helper.
export async function prepare(directory = storage()) {
  const nonce = randomBytes(32);
  const digest = hash(nonce);
  await writeFile(join(directory,digest+'.nonce'),nonce,{flag:'wx',mode:0o600});
  return digest;
}

export async function claim(a, directory = storage()) {
  validateApproval(a);
  const path = join(directory,a.operator+'.nonce');
  const nonce = await readBoundedFile(directory,path,32,32);
  assert.equal(hash(nonce),a.operator,'different operator');
  const session = join(directory,a.promotion+'-'+a.promotionAttempt);
  await mkdir(session,{mode:0o700});
  await rm(path);
  return session;
}

async function operate(handoff, client, verifier) {
  assert.ok(process.stdin.isTTY && process.stdout.isTTY && !process.env.CI,'interactive maintainer only');
  const ask = async text => {
    const cli = createInterface({input:process.stdin,output:process.stdout});
    try { assert.equal(await cli.question('Type '+text+' to authorize this step > '),text,'aborted'); }
    finally { cli.close(); }
  };
  return runSession(handoff,{client,verifier,ask,checkRun:activeRun,launch:spawnSync,directory:storage()});
}

export async function runSession(handoff,{client,verifier,ask,checkRun,launch,directory}) {
  const {approval:a,digest} = handoff;
  await ask(a.session+' '+digest);
  await checkRun(a);
  const session = await claim(a,directory);
  const home = await mkdtemp(join(getPhysicalTemporaryDirectory(),'ndarx-maintainer-'));
  function run(args,capture=false,sha256) {
    const timeout = args[0]==='logout' ? 60000 : Math.min(300000,a.expires-Date.now());
    assert.ok(timeout>0,'expired handoff');
    const env = isolated(home,process.env);
    if (args[0] === 'publish') env.NDARX_ARCHIVE_SHA256 = sha256;
    const result = launch(process.execPath,[releaseCli,...args],{cwd:home,env,
      timeout,killSignal:'SIGTERM',stdio:capture?'pipe':'inherit',encoding:'utf8'});
    if (result.error || result.status!==0) throw new Error(args[0]+' failed. Check public state before recovery.');
    return result.stdout?.trim();
  }
  let attempted = false;
  try {
    for (const file of ['user.ini','global.ini']) await writeFile(join(home,file),'',{flag:'wx',mode:0o600});
    assert.equal(run(['--version'],true),'12.2.3');
    validateApproval(a);
    attempted = true;
    run(['login','--auth-type=web']);
    assert.equal(run(['whoami'],true),a.owner,'wrong npm account');
    const receipt = await execute(handoff,{
      client,verifier,checkRun,
      confirm:(action,entry)=>ask(action+' '+entry.name+'@'+version+' next'),
      async write(action,entry) {
        const {name,bytes,bundle}=entry;
        if (action==='publish') {
          for (const [suffix,data,expected] of [['.tgz',bytes,entry.sha256],['.sigstore',bundle,entry.provenance]]) {
            const file=join(home,name+suffix);
            await writeFile(file,data,{flag:'wx',mode:0o400});
            assert.equal(hash(await readBoundedFile(home,file,data.length)),expected);
          }
        }
        // Only data from the fixed package contract reaches the npm argument list.
        assert.equal(run(['whoami'],true),a.owner);
        await checkRun(a);
        validateApproval(a);
        run(npmArgs(action,name,home),false,entry.sha256);
      },
    });
    await writeFile(join(session,'receipt.json'),JSON.stringify({digest,receipt})+'\n',{flag:'wx',mode:0o600});
  } finally {
    try {
      if (attempted) run(['logout']);
    } catch {
      throw new Error('Could not confirm logout. Revoke the temporary npm session manually and reconcile the registry.');
    } finally {
      await rm(home,{recursive:true,force:true});
    }
  }
}

async function main([action,dir,digest,revision,...rest]) {
  if(action==='prepare' && !dir) {
    console.log('Operator challenge SHA-256',await prepare());
    return;
  }
  assert.ok(['inspect','execute'].includes(action) && revision && !rest.length,
    'expected inspect|execute <directory> <approved handoff sha256> <approved git sha>');
  const handoff=await openHandoff(resolve(dir),digest,revision);
  const client=createRegistryClient({fetchImpl:(url,opts)=>fetch(url,{...opts,redirect:'error'})});
  const verifier=await toolkit().createVerifier(policy(revision));
  await activeRun(handoff.approval);
  const states=await snapshot(handoff,client,verifier);
  console.log(handoff.approval);
  console.table(handoff.entries.map(({name,sha256},i)=>({name,sha256,action:states[i]})));
  assert.equal(states.every(s=>s==='publish'),handoff.approval.session==='start','wrong session');
  if (action==='execute') await operate(handoff,client,verifier);
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
