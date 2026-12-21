import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import * as np from 'ndarx';
assert.equal(np.tier,'native');
const [mode, width, columns] = process.argv.slice(2);
function fixture(m,k,n) {
 const x=Float64Array.from({length:m*k},(_,i)=>Math.sin(i*.73)+(i%3?0:1e12));
 const w=np.fromFloat64Array(Float64Array.from({length:k*n},(_,i)=>Math.cos(i)),[k,n]);
 return (eager,check)=>{
  const a=np.fromFloat64Array(x,[m,k]);
  const v=eager?a.copy():a;
  const z=np.matmul(np.subtract(v,np.mean(v,{axis:0})),w);
  const result=np.toTypedArray(np.mean(np.multiply(z,z),{axis:0}));
  return check ? [result,np.toTypedArray(z)] : result;
 };
}
if(mode==='check'){
 let count=0, bad=0;
 for(let k=3;k<=16;k++)for(const n of [1,2,3,4,5,7,8,12,16]){
  const q=Math.ceil(32768/(k*n));
  for(const m of new Set([256,q-1,q,q+1,2*q-1,2*q,2*q+1,4096,Math.floor(65536/k)])){
   if(m<256||m*k>65536)continue;
   const run=fixture(m,k,n),a=run(false,true),b=run(true,true);
   if(a.some((x,i)=>!Buffer.from(x.buffer).equals(Buffer.from(b[i].buffer)))){
    bad++;if(bad<=10)console.log('Mismatch',m,k,n);
   }
   if(++count%8===0)await turn();
  }
 }
 console.log({count,bad});
 assert.equal(bad,0);
}else{
 const run=fixture(4096,+width,+columns),ref=run(true,false), times=[];
 const controlled=process.argv[5]==='controlled', trace=process.argv[5]==='trace', samples=[];
 let err=0;
 for(let i=-32;i<512;i++){
  if(!(i%8))await turn();
  if(controlled && i%32===0){global.gc();await turn();}
  const t=performance.now(), result=run(false,false);
  if(trace && i>=0 && !(i%8)){
   const {rss,external,arrayBuffers,heapUsed}=process.memoryUsage();
   samples.push([rss,external,arrayBuffers,heapUsed].map(x=>Math.round(x/1048576)));
  }
  if(i>=0)times.push((performance.now()-t)*1000);
  for(let j=0;j<ref.length;j++)err=Math.max(err,Math.abs(result[j]-ref[j])/Math.max(1,Math.abs(ref[j])));
 }
 if(trace){
  global.gc();await turn();global.gc();await turn();
  console.log('trace',mode,width,JSON.stringify({max:samples[0].map((_,i)=>Math.max(...samples.map(s=>s[i]))),after:process.memoryUsage(),samples:samples.filter((_,i)=>i%8===0)}));
  process.exit(0);
 }
 times.sort((x,y)=>x-y);
 console.log(JSON.stringify({mode,controlled,node:process.version,width,columns,median:times[255],p95:times[486],peak:process.resourceUsage().maxRSS/1024,err}));
 assert.equal(err,0);
}
