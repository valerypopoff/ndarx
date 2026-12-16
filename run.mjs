import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
import { release, cpus } from 'node:os';
import { BENCHMARK_THREAD_ENV_KEYS } from './benchmarks/environment.mjs';

const [, , binding, destination, smoke] = process.argv;
const out = resolve(destination);
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const save = (name, data) => writeFileSync(join(out,name+'.json'), JSON.stringify(data,null,2)+'\n',{flag:'wx'});
mkdirSync(out, {recursive:true});
const host = {platform:process.platform, arch:process.arch, os:release(), node:process.version,
  cpu:cpus()[0].model, native:hash(binding)};
console.log(host);
save('host',host);
const env = {...process.env, NDARX_FORCE_WASM:''};
for(const k of BENCHMARK_THREAD_ENV_KEYS) env[k]='1';
const run = (...args) => execFileSync(process.execPath,args,{env,encoding:'utf8',timeout:900000,maxBuffer:8*1024**2});
const sides = ['whole','grouped'];
const dirs = sides.map(side => {
  const root = resolve('target',basename(out),side), consumer = join(root,'consumer');
  mkdirSync(root,{recursive:true});
  cpSync('example',consumer,{recursive:true});
  if(side==='whole') cpSync('whole.mjs',join(consumer,'batch-preprocessing/compute.mjs'));
  const runtime=join(consumer,'node_modules/ndarx');
  cpSync('runtime',runtime,{recursive:true});
  const path=join(runtime,basename(binding));
  cpSync(binding,path);
  const consumerFiles=readdirSync('example',{recursive:true}).filter(f=>f.endsWith('.mjs'))
    .map(name=>({name,sha256:hash(join(consumer,name))}));
  const manifest={consumer,layout:'native-source-probe',consumerFiles,native:{path,sha256:host.native},archives:[]};
  writeFileSync(join(root,'local-consumer.json'),JSON.stringify(manifest));
  save(side,manifest);
  return consumer;
});
let failed = false;
function check(label, fn) {
  try { fn(); console.log('PASS',label); }
  catch(error) { failed=true; console.error('FAIL',label,String(error).slice(0,1800)); }
}
check('worker tests',()=>{
  const log=run('--test','--test-reporter=tap',join(dirs[1],'batch-preprocessing/client.test.mjs'));
  writeFileSync(join(out,'worker.txt'),log);
  console.log(log.trim().split('\n').slice(-8).join('\n'));
  assert.match(log,/# skipped 0/);
});
if(!smoke) check('timing',()=>{
  execFileSync(process.execPath,['benchmarks/summary-worker-timing.mjs','--wide',...dirs,join(out,'timing')],
    {env,stdio:'inherit',timeout:900000});
});
for(const dtype of ['float64','float32']){
  const at=dtype==='float64'?229376:458752;
  for(const [name,rows] of smoke?[['smoke',at]]:[['sustained',500000],['at',at],['below',at-4]]){
    const data=[];
    for(const i of (dtype==='float64'?[0,1]:[1,0])){
      const label=dtype+'-'+name+'-'+sides[i];
      check(label,()=>{
        const duration=smoke?[]:[name==='sustained'?'--sustained':'--extended'];
        const r=JSON.parse(run('scripts/worker-normalization-recovery.mjs',dirs[i],dtype,'--shape',String(rows),'16',...duration));
        save(label,r);
        data[i]=r;
        console.log(label, 'peak/last MiB', ...[r.summaryHighWaterBytes,r.summarySamples.at(-1).rss].map(n=>(n/2**20).toFixed(1)));
        assert.equal(r.generation,1);
        assert.equal(r.rejections,2);
      });
    }
    check(dtype+' '+name+' parity',()=>{
      assert.equal(data[0].original,data[1].original);
      assert.deepEqual(data[0].digests,data[1].digests);
    });
  }
  if(!smoke) check(dtype+' irregular',()=>{
    const data=dirs.map((dir,i)=>{
      const result=JSON.parse(run('scripts/wide-summary-digests.mjs',dir,dtype,sides[i]));
      save(dtype+'-irregular-'+sides[i],result);
      return result;
    });
    assert.deepEqual(...data);
    console.log(dtype,data[0].length,'exact irregular cases');
  });
}
if(failed) process.exitCode=1;
