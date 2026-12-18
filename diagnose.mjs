import { readFileSync,writeFileSync,mkdirSync,cpSync,realpathSync,openSync,closeSync } from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {arch,platform,release} from 'node:os';
const major=process.argv[2];
assert.equal(process.versions.node.split('.')[0],major);
console.log(platform(), arch(), release(), process.version);
for(const [path,expected] of Object.entries(JSON.parse(readFileSync('hashes.json'))))
 assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),expected,path);
mkdirSync('reports',{recursive:true});
const change=(path,a,b)=>{
 const text=readFileSync(path,'utf8');assert.ok(text.includes(a),a);
 writeFileSync(path,text.replace(a,b));
};
const harness='tests/support/trace-'+major+'.mjs';
cpSync('tests/support/array-soak.mjs',harness);
change(harness,"['arrays', task]","['arrays']");
change(harness,'const samples = [];',`const samples = [], trace = [];
 const readLinear = require(resolve(root,'node_modules/ndarx/wasm-dist/ndarx_wasm_relaxed_simd.js')).linear;
 const record = i => {const {rss,heapUsed,external,arrayBuffers}=process.memoryUsage();
 trace.push({i,rss,heapUsed,external,arrayBuffers,linear:readLinear()});};
 record(0);`);
change(harness,'samples.push({ ms, rss, recovery });','samples.push({ ms, rss, recovery }); if (i%10===9) record(i+1);');
change(harness,'samples, recoveries, maxError','samples, trace, recoveries, maxError');
const rab=`function mapped(n){return new Float64Array(new ArrayBuffer(n*8,{maxByteLength:n*8}),0,n)}`;
for(const mode of ['current','js3','js1','js0','snapshot','outputs','all','residual','fixed','buffer']){
 const label=major+'-'+mode;
 const dir='probe-'+label;
 cpSync('after',dir,{recursive:true});
 const lib=dir+'/node_modules/ndarx/';
 const glue=lib+'wasm-dist/ndarx_wasm_relaxed_simd.js';
 const client=dir+'/array-apps/regression.mjs';
 const loader=lib+'dist/loader.js';
 writeFileSync(glue,'\nexports.linear=()=>wasm.memory.buffer.byteLength;\n'+rab+'\n',{flag:'a'});
 writeFileSync(loader,'\n'+rab+'\n',{flag:'a'});
 writeFileSync(client,'\n'+rab+'\n',{flag:'a'});
 if(mode.startsWith('js')){
 const n=Number(mode.at(-1));
 change(client,'function run(testX, testY) {',`const hold = Array.from({length:3},()=>new Float64Array(100000));
 function run(testX, testY) {`);
 const s=readFileSync(client,'utf8');
 writeFileSync(client,s.slice(0,s.indexOf('    const centered ='))+`
    const get = k=>k<${n}?new Float64Array(m):hold[k];
    const data=get(0),predictions=get(1),residuals=get(2);
    data.set(testX);
    for(let i=0;i<m;i++) predictions[i]=(((data[i]-x0)-mx)*slope+my)+y0;
    vector(predictions,m);
    io.counts.importBytes=io.counts.exportBytes=m*8;
`+s.slice(s.indexOf('    let sum =')));
 }
 if(['snapshot','all','fixed','buffer'].includes(mode)){
 const alloc=mode==='buffer'?'new Float64Array(Buffer.allocUnsafeSlow(length*8).buffer)':mode==='fixed'?'new Float64Array(mapped(length).buffer.transferToFixedLength())':'mapped(length)';
 change(loader,'return importArray(ownSnapshot ||',`if(ownSnapshot && Storage===Float64Array){const a=${alloc};a.set(view);return importArray(a,normalizedShape);}
 return importArray(ownSnapshot ||`);
 }
 if(['outputs','all','fixed','buffer'].includes(mode)){
 const alloc=mode==='buffer'?'new Float64Array(Buffer.allocUnsafeSlow(r1*8).buffer)':mode==='fixed'?'new Float64Array(mapped(r1).buffer.transferToFixedLength())':'mapped(r1)';
 const s=readFileSync(glue,'utf8'), start=s.indexOf('function scalarVector(');
 const needle='var v4 = getArrayF64FromWasm0(r0, r1).slice();';
 assert.ok(s.slice(start).includes(needle));
 writeFileSync(glue,s.slice(0,start)+s.slice(start).replace(needle,`var v4 = ${alloc}; v4.set(getArrayF64FromWasm0(r0,r1));`));
 }
 if(['outputs','all','residual','fixed','buffer'].includes(mode)){
 const alloc=mode==='buffer'?'new Float64Array(Buffer.allocUnsafeSlow(m*8).buffer)':mode==='fixed'?'new Float64Array(mapped(m).buffer.transferToFixedLength())':'mapped(m)';
 change(client,'const residuals = new Float64Array(m);','const residuals = '+alloc+';');
 }
 const file='reports/'+label+'.json';
 const fd=openSync(file,'w');
 const run=spawnSync(process.execPath,[harness,realpathSync(dir),'wasm','regression',...(process.argv[3] ? []:['--long'])],{stdio:['ignore',fd,'pipe'],encoding:'utf8',timeout:70000});
 closeSync(fd);
 try{
 const r=JSON.parse(readFileSync(file,'utf8'));
 assert.ok(!run.status||run.stderr.includes('RSS limit exceeded'));
 const t=r.trace;
 const mb=x=>Math.round(x/1048576);
 console.log(label,...['rss','linear','arrayBuffers','external','heapUsed'].map(k=>k+':'+[t[0][k],Math.max(...t.map(v=>v[k])),t.at(-1)[k]].map(mb).join('/')), 'growth',mb(r.summary.totalGrowth),mb(r.summary.growth),'median',r.summary.medianMs.toFixed(3),'p95',r.summary.p95Ms.toFixed(3));
 }catch(e){console.log(label,e.message,run.stderr.slice(-650));process.exitCode=1;}
}
