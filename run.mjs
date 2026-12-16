import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
import { release, cpus } from 'node:os';
import { BENCHMARK_THREAD_ENV_KEYS } from './benchmarks/environment.mjs';

const [, , binding, destination] = process.argv;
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
const sides = ['before','after'];
const dirs = sides.map(side => {
  const root = resolve('target',basename(out),side), consumer = join(root,'consumer');
  mkdirSync(root,{recursive:true});
  cpSync('example',consumer,{recursive:true});
  if(side==='before') cpSync('whole.mjs',join(consumer,'batch-preprocessing/compute.mjs'));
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
const mid=a=>{const s=a.toSorted((x,y)=>x-y);return (s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2};
const test=run('--test','--test-reporter=tap',join(dirs[1],'batch-preprocessing/client.test.mjs'));
writeFileSync(join(out,'worker.txt'),test);
assert.match(test,/# skipped 0/);
console.log(test.trim().split('\n').slice(-8).join('\n'));
for(const [dtype,rows,k,n] of [
  ['float64',524289,4,9],['float32',131072,8,16],['float32',131073,8,16],
  ['float32',310059,5,17],['float32',2097153,3,5],['float64',65538,4,4],
  ['float32',131074,4,4],['float64',500000,8,16]
]){
  const label=[dtype,rows,k,n].join('-');
  const data=[[],[]];
  for(const i of [0,1,1,0,0,1]){
    const r=JSON.parse(run('timing.mjs',dirs[i],dtype,String(rows),String(k),String(n),i?'after':'before'));
    if(data[i].length)assert.equal(data[i][0].output,r.output);
    data[i].push(r);
  }
  const [a,b]=data.map(r=>r[0]);
  assert.equal(a.input,b.input);
  assert.deepEqual(a.pattern,b.pattern);
  save(label,data);
  console.log(label,...data.map(r=>mid(r.map(x=>mid(x.samples.slice(3)))).toFixed(2)),a.different,b.different);
}
for(const dtype of ['float64','float32']){
  for(const script of ['legacy','wide-summary-digests']){
    const pair=dirs.map((dir,i)=>{
      const r=JSON.parse(run('scripts/'+script+'.mjs',dir,dtype,'grouped'));
      save([script,dtype,i?'after':'before'].join('-'),r);
      return r;
    });
    const changed=[];
    for(const [i,b] of pair[1].entries()){
      const a=pair[0][i];
      assert.equal(a.input,b.input);
      assert.equal(a.summary,b.summary);
      if(a.full!==b.full)changed.push(a.rows);
    }
    console.log(dtype,script,'full changes',changed);
  }
}
