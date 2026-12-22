import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { c } from 'tar';
import { DIRECT_PUBLISH_GUARD } from '../../../scripts/package-contract.mjs';
import { getPhysicalTemporaryDirectory } from '../../../scripts/physical-temporary-directory.mjs';
import { verifySource, includeSource } from './install.mjs';
import { isolated } from '../environment.mjs';
import { releaseCli } from './path.mjs';

const require = createRequire(releaseCli);
const digest = (data, algorithm, encoding) => createHash(algorithm).update(data).digest(encoding);

test('pin source and exclude bundled dependencies and links', () => {
  assert.throws(() => verifySource(Buffer.from('different source')), /integrity/);
  const file = {type:'File'};
  assert.ok(includeSource('package/lib/commands/publish.js',file));
  for (const path of ['package/lib/commands/init.js','package/node_modules/tar/index.js','package/lib/node_modules/a.js',
    'package/lib/../a.js','package/lib/x/../../a.js','package/bin/npx-cli.js']) {
    assert.equal(includeSource(path,file),false);
  }
  assert.equal(includeSource('package/lib/commands/publish.js',{type:'SymbolicLink'}),false);
});

test('release commands load against the patched lock without bundled modules', async () => {
  const metadata = JSON.parse(await readFile(new URL('./package.json',import.meta.url)));
  const lock = JSON.parse(await readFile(new URL('./package-lock.json',import.meta.url)));
  const upstream = require('../package.json');
  assert.equal(upstream.version,'12.2.3');
  const { 'init-package-json': initializer, ...commands } = upstream.dependencies;
  assert.equal(initializer, '^9.0.0');
  assert.deepEqual(metadata.dependencies,{...commands,...metadata.overrides});
  assert.ok(!Object.keys(lock.packages).some(name => /\/(?:init-package-json|promzard)$/.test(name)));
  await assert.rejects(readFile(new URL('./node_modules/.ndarx-cli/lib/commands/init.js',import.meta.url)),{code:'ENOENT'});
  for (const [name,version] of Object.entries(metadata.overrides)) {
    assert.equal(require.resolve(name),createRequire(import.meta.url).resolve(name));
    assert.equal(lock.packages['node_modules/'+name].version,version);
    for (const [path,pkg] of Object.entries(lock.packages)) {
      if(path.endsWith('/'+name)) assert.equal(pkg.version,version);
      assert.ok(!pkg.inBundle);
    }
  }
  await assert.rejects(readFile(new URL('./node_modules/.ndarx-cli/node_modules/tar/package.json',import.meta.url)),{code:'ENOENT'});
  for(const command of ['login','logout','whoami','publish','dist-tag']) {
    assert.equal(require('../lib/commands/'+command+'.js').name,command);
  }
});

test('interactive web login prints the link and polls without a browser prompt',async t=>{
  const home=await mkdtemp(join(getPhysicalTemporaryDirectory(),'ndarx-login-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const loginUrl='https://example.invalid/login';
  const requests=[];
  const server=createServer((req,res)=>{
    req.resume();
    const request=req.method+' '+req.url;
    requests.push(request);
    res.setHeader('Content-Type','application/json');
    if(request==='POST /-/v1/login') return res.end(JSON.stringify({loginUrl,doneUrl:registry+'done'}));
    if(request==='GET /done') return res.end(JSON.stringify({token:'synthetic-login'}));
    res.writeHead(404).end('{}');
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const registry='http://127.0.0.1:'+server.address().port+'/';
  // Piped stdio alone skips npm's interactive opener even with the broken configuration.
  const tty=join(home,'tty.cjs');
  await writeFile(tty,"for (const stream of [process.stdin,process.stdout]) Object.defineProperty(stream,'isTTY',{value:true});");
  const env={...isolated(home,process.env),npm_config_registry:registry};
  const {stdout,stderr}=await promisify(execFile)(process.execPath,
    ['--require',tty,releaseCli,'login','--auth-type=web'],{cwd:home,env,timeout:20000});
  assert.ok(stdout.includes(loginUrl));
  assert.doesNotMatch(stdout+stderr,/Press ENTER/i);
  assert.deepEqual(requests,['POST /-/v1/login','GET /done']);
  assert.match(await readFile(env.npm_config_userconfig,'utf8'),/_authToken=synthetic-login/);
});

test('CLI dry-run preserves approved bytes and fails closed before transport',async t=>{
  const home = await mkdtemp(join(getPhysicalTemporaryDirectory(),'ndarx-release-cli-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  await mkdir(join(home,'package'));
  const name='ndarx-win32-x64-msvc';
  const manifest={name,version:'0.1.0-alpha.1',scripts:{prepublishOnly:DIRECT_PUBLISH_GUARD}};
  const file=join(home,'platform.tgz');
  await writeFile(join(home,'package/package.json'),JSON.stringify(manifest));
  await c({gzip:true,file,cwd:home},['package/package.json']);
  const bytes=await readFile(file);
  const env={
    ...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot,USERPROFILE:home}:{}),
    HOME:home,npm_config_cache:home,npm_config_userconfig:join(home,'user.ini'),
    npm_config_globalconfig:join(home,'global.ini'),npm_config_update_notifier:'false',
    npm_config_fetch_retries:'0',npm_config_logs_max:'0',NDARX_ARCHIVE_SHA256:digest(bytes,'sha256','hex'),
  };
  const options={cwd:home,encoding:'utf8',env,timeout:20000};
  assert.equal(execFileSync(process.execPath,[releaseCli,'--version'],options).trim(),'12.2.3');
  function dryRun(input,extra=[],overrides={}) {
    return spawnSync(process.execPath,[releaseCli,'publish',input,'--dry-run','--json',
      '--registry=http://127.0.0.1:1/','--access=public','--tag=next','--ignore-scripts',...extra],
    {...options,env:{...env,...overrides}});
  }
  const result=dryRun(file);
  assert.equal(result.status,0,result.stderr);
  const published=JSON.parse(result.stdout)[name];
  assert.equal(published.integrity,'sha512-'+digest(bytes,'sha512','base64'));
  assert.equal(published.size,bytes.length);
  assert.equal(published.entryCount,1);
  for(const [failed,message] of [
    [dryRun(file,[],{NDARX_ARCHIVE_SHA256:'0'.repeat(64)}),/archive changed/],
    [dryRun(file,[],{NDARX_ARCHIVE_SHA256:''}),/approved archive digest/],
    [dryRun(home),/retained .tgz/],
    [dryRun(file,['--ignore-scripts=false']),/lifecycle scripts/],
    [dryRun(file,['--tag=latest']),/next/],
  ]) {
    assert.equal(failed.status,1);
    assert.match(failed.stderr+failed.stdout,message);
  }
});
