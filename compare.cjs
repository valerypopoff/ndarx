const Module=require('node:module'),path=require('node:path');
const orig=Module._load;
let seen=false;
Module._load=function(f,...args){
 if(f.includes('wasm-dist')&&f.endsWith('.js')){
 seen=true;
 if(process.env.TRIAL==='old') f=path.join(__dirname,'filter-before',path.basename(f));
 }
 return orig.call(this,f,...args);
}
process.on('exit',()=>{if(!seen) throw Error('no Wasm module')});
