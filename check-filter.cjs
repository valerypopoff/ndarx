const assert=require('node:assert/strict');
for (const name of ['ndarx_wasm_relaxed_simd']) {
 const before=require('./filter-before/'+name+'.js'),after=require('./wasm-dist/'+name+'.js');
 const run=(m,x,g)=>{
 const a=m.fromFloat64Array(x,Float64Array.of(x.length)),b=m.fromFloat64Array(g,Float64Array.of(g.length));
 const [r,i]=m.realSpectrum(a);
 m.multiplyInto(r,b,r); m.multiplyInto(i,b,i);
 const result=m.inverseRealSpectrum(r,i,x.length);
 const out=result.toF64TypedArray();for(const t of [a,b,r,i,result]) t.free();
 return Buffer.from(out.buffer);
 };
 let total=0;
 for(const n of [1,2,7,127,128,129,4095,4096,4097,65536,65537]){
 const x=Float64Array.from({length:n},(_,k)=>Math.sin(k+1)+.125);
 for(const scale of [1,1e-200,1e200,0]){
 const g=Float64Array.from({length:1+(n>>1)},(_,k)=>scale*Math.cos(k));
 assert(run(before,x,g).equals(run(after,x,g)));total++;
 }}
 console.log(name,total,'byte-exact');
}
