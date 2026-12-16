// End-to-end latency on repeating rows. Check every score in the first call
// including the final block, then compare exact output digests for later jobs.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const [, , dir, dtype, rowArg, kArg, nArg, version] = process.argv;
const [rows,features,outputs] = [rowArg,kArg,nArg].map(Number);
const app = name => pathToFileURL(resolve(dir,'batch-preprocessing',name+'.mjs'));
const { BatchClient } = await import(app('client'));
const { generateRequest } = await import(app('contract'));
const client = new BatchClient({expectedTier:'native'});
const req = generateRequest(rows,features,outputs,'full',dtype);
for(let i=0;i<req.weights.length;i++) req.weights[i]=((i*7343+23)%173-85)/256;
const hash = (...arrays) => arrays.reduce((h,a)=>h.update(a),createHash('sha256')).digest('hex');
const input=hash(req.values,req.weights);
const samples=[];
let output,pattern,different=0,max=0;
try {
  for(let j=0;j<9;j++){
    const {values,stages}=await client.submit(req);
    samples.push(stages.endToEndMs);
    const h=hash(values);
    output??=h;
    assert.equal(h,output);
    if(j)continue;
    pattern=Array.from(values.slice(0,4*outputs));
    for(let i=0;i<values.length;i++){
      const ref=pattern[i%pattern.length];
      if(!Object.is(values[i],ref))different++;
      max=Math.max(max,Math.abs(values[i]-ref));
    }
    assert.ok(max <= (dtype==='float32'?1e-5:1e-12));
    if(version==='after')assert.equal(different,0);
    assert.equal(client.status.generation,1);
  }
  assert.equal(hash(req.values,req.weights),input);
  assert.equal(client.status.generation,1);
  console.log(JSON.stringify({input,output,pattern,different,max,samples,peakKiB:process.resourceUsage().maxRSS}));
}finally{await client.close()}
