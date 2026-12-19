const assert = require('node:assert/strict')
const old = require('./dist/projection-prior.js').projectionMeanSquareFloat64
const next = require('./dist/projection.js').projectionMeanSquareFloat64
let seed = 0
function rand(){ seed = (Math.imul(seed,1664525)+1013904223)>>>0; return seed / 4294967296 }
for(let n=0;n<300;n++){
 const f=5+Math.floor(rand()*25), o=4+Math.floor(rand()*30)
 const rows=n<32 ? 8192+n : 256+Math.floor(rand()*512)
 const x = Float64Array.from({length:f*rows}, (_,i)=>n%3 ? (rand()-.5)*Math.pow(2,(n%7-3)*100) : (i%2 ? 1:-1))
 const w = Float64Array.from({length:f*o}, ()=>rand()-.5)
 assert.deepStrictEqual(next(x,f,w),old(x,f,w))
}
console.log("300 exact comparisons passed")