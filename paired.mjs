import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {setImmediate as turn} from 'node:timers/promises';
const require = createRequire(import.meta.url);
const order = process.argv[2] === 'old' ? ['old','new'] : ['new','old'];
const mixed = process.argv[3] === 'mixed';
const N = 4096;
const vec = (n,f)=>Float64Array.from({length:n},(_,i)=>f(i));
const samples = [0,1].map(k=>vec(N,i=>.25+Math.sin(i*Math.PI*240/N+k)+2*Math.sin(i*Math.PI*100/N+k)));
const x = vec(N*4,i=>i%4?Math.sin(i*(i%4)):1);
const y = vec(N,i=>3+2*x[i*4+1]-x[i*4+2]+x[i*4+3]);
const test = vec(128*4,i=>i%4?Math.cos(i):1);
const data = vec(N*4,i=>Math.sin(i*.03)+i%11);
function prepare(key) {
 const n=require(key==='old'?'./prior/dist':'./dist');
 assert.equal(n.tier,'wasm');
 const w=n.fromFloat64Array(Float64Array.of(1,2,-1,3,.5,-1,2,0),[4,2]);
 const gain=n.fromFloat64Array(new Float64Array(2049).fill(1).fill(0,49,52),[2049]);
 return {n,gain,w,t:[]};
}
const jobs=Object.fromEntries(order.map(k=>[k,prepare(k)]));
assert.notEqual(jobs.old.n,jobs.new.n);
assert.equal(typeof require('./prior/wasm-dist/ndarx_wasm_relaxed_simd.js').filterPrivateFrame,'function');
assert.equal(typeof require('./wasm-dist/ndarx_wasm_relaxed_simd.js').filterPrivateFrame,'undefined');
const count=mixed?2048:4096;
for(let i=-128;i<count;i++){
 if(i%8===0)await turn();
 if(i%2===0)order.reverse();
 let held;
 for(const key of order){
  const {n,gain,w,t}=jobs[key];
  if(mixed)n.withFloat64Scope(s=>s.read(s.matmul(s.from(test,[128,4]),s.lstsq(s.from(x,[N,4]),s.from(y,[N])))));
  const start=performance.now();
  const output=n.filterFloat64Frame(samples[i&1],gain);
  const elapsed=performance.now()-start;
  if(i>=0)t.push(elapsed*1000);
  if(held)assert(Buffer.from(held.buffer).equals(Buffer.from(output.buffer)));
  held=output;
  if(mixed)n.withFloat64Scope(s=>{
    const a=s.from(data,[N,4]);
    const z=s.matmul(s.subtract(a,s.meanAlong(a,0)),s.borrow(w));
    s.read(s.meanAlong(s.multiply(z,z),0));
  });
 }
}
function stats({t}){
 t.sort((a,b)=>a-b);
 return [t[count/2-1], t[Math.ceil(.95*count)-1]];
}
console.log(JSON.stringify({node:process.version,mixed,count,old:stats(jobs.old),new:stats(jobs.new)}));
