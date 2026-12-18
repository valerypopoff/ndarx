import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {openSync,closeSync,mkdirSync,readFileSync,writeFileSync,realpathSync} from 'node:fs';
import {arch,platform,release} from 'node:os';
const major=process.argv[2];
assert.equal(process.versions.node.split('.')[0],major);
console.log(platform(), arch(), release(), process.version);
for(const [path,expected] of Object.entries(JSON.parse(readFileSync('candidate-hashes.json'))))
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),expected,path);
mkdirSync('reports',{recursive:true});
const results=[];
const sequence=['after','candidate','after','candidate','candidate','after'];
for(const [i,build] of sequence.entries()){
 const count=i<2?1000:5000;
 const name=major+'-'+i+'-'+build;
 const file='reports/'+name+'.json';
 const fd=openSync(file,'w');
 const run=spawnSync(process.execPath,[build==='candidate'?'candidate/tests/support/array-soak.mjs':'tests/support/array-soak.mjs',realpathSync(build),'wasm','regression',...(i<2?[]:['--long'])],{stdio:['ignore',fd,'pipe'],encoding:'utf8',timeout:75000,maxBuffer:4*1024**2});
 closeSync(fd);
 writeFileSync('reports/'+name+'.log',run.stderr||'');
 try {
   const r=JSON.parse(readFileSync(file,'utf8'));
   assert.equal(r.tier,'wasm');assert.equal(r.flavor,'relaxed-simd');
   assert.equal(r.node,process.version);
   assert.equal(r.samples.length,count);assert.equal(r.maxError,0);
   assert.equal(r.recoveries,count/100);assert.deepEqual(r.bytes,[1600000,800000,800000]);
   const {peak,growth,totalGrowth,medianMs,p95Ms}=r.summary;
   const limit=peak>=1024**3||Math.max(growth,totalGrowth)>=128*1024**2;
   console.log('CHECK',name,JSON.stringify(r.summary));if(run.status!==0)assert.ok(build==='after'&&limit&&run.stderr.includes('RSS limit exceeded'));
   else assert.ok(!limit);
   const row={name,node:r.node,count,recoveries:r.recoveries,limit,peak,growth,totalGrowth,medianMs,p95Ms};
   console.log(JSON.stringify(row));results.push(row);
 }catch(e){console.error(name,run.error||run.stderr.slice(-650),e.message);process.exitCode=1;}
}
writeFileSync('reports/'+major+'-summary.json',JSON.stringify(results,null,2));
