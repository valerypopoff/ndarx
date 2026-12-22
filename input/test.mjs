import {alphaWorkflowSmokeSource,probePackedWasmFlavors} from './scripts/alpha-workflow-smoke.mjs'
import {readFileSync as bytes,writeFileSync,mkdtempSync,existsSync,mkdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {promisify} from 'node:util'
import {once} from 'node:events'
import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {currentPlatformTarget} from './scripts/package-contract.mjs'
import {registry,dependencies,snapshot,lifecycle} from './scripts/beta-lifecycle.mjs'
const [target,major,method]=process.argv.slice(2)
const home=import.meta.dirname,dir=join(home,'packages'),raw=bytes(join(dir,'inventory.json'))
process.env.npm_config_cache=home
const hash=x=>createHash('sha256').update(x).digest('hex')
const {source,entries}=JSON.parse(raw)
assert.equal(hash(raw),process.env.INVENTORY)
assert.equal(source,'98e155de038467042e622eec94e54812ebf5a9b6')
assert.equal(process.versions.node.split('.')[0],major)
assert.equal(entries.length,8)
const packages=entries.map(e=>snapshot(join(dir,e.file),e))
const run=promisify(execFile),cli=process.env.npm_execpath
const version=(await run(process.execPath,[cli,'--version'])).stdout.trim()
assert.match(version,/^11\.19\./)
const report={target,node:process.version,npm:version,method,source,inventory:hash(raw),actual:currentPlatformTarget(),checks:[]}
const probe=async(cwd,env,tier)=>{
 const code=`const a=require('ndarx'),assert=require('node:assert/strict'),r=a.showRuntime()
 assert.equal(r.package.buildIdentity,'${source}');assert.equal(r.backend.tier,'${tier}')
 assert.equal(a.nanmean(a.fromFloat64Array(Float64Array.of(3,NaN,5),[3])),4)
 console.log(JSON.stringify({tier:a.tier,target:r.platform.target,loaded:r.platform.package}))`
 const observed=JSON.parse((await run(process.execPath,['-e',code],{cwd,env})).stdout)
 assert.equal(observed.target,target)
 assert.equal(observed.loaded,tier==='native'?'ndarx-'+target:null)
 const smoke=async flavor=>run(process.execPath,['-e',alphaWorkflowSmokeSource({expectedTier:tier,expectedBuildIdentity:source,expectedWasmFlavor:flavor})],{cwd,env})
 await smoke(null)
 if(tier==='wasm'){
  observed.flavors=await probePackedWasmFlavors(join(cwd,'node_modules/ndarx'),smoke,{requireAll:true})
  assert.deepEqual(observed.flavors,['relaxed-simd','simd','scalar'])
 }
 report.checks.push(observed)
}
assert.equal(method,'lifecycle')
{
 assert.equal(report.actual,target)
 Object.assign(report,await lifecycle(packages,source,probe))
 assert.equal(report.steps.length,7);assert.equal(report.registryWrites,0)
}
console.log(JSON.stringify(report))
