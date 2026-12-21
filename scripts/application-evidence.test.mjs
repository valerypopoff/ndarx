// Synthetic protocol fixtures. They carry neither release credentials nor a
// valid A4 archive set. The release gate always reads A4 again from disk.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expectedRuns, installs, isBlindHost, packetFor, planFor, replayGroup,
  runBinding, selectedArchives, sha, verifyApplications, windows, examples } from './application-evidence.mjs';
import { readApprovedBlob, assertUnexpired } from './application-promotion.mjs';
import { javascriptClosureMetadata } from './artifact-provenance.mjs';
import { nativeBinaryName, PLATFORM_PACKAGES } from './package-contract.mjs';
import { financial, projection, telemetry } from '../tests/support/application-answers.mjs';
import { digest, fixtures, key, profile } from '../tests/support/application-cases.mjs';
import { holdout, profile as blind } from '../tests/support/blind/tasks.mjs';
import { SOAK_ROWS } from '../tests/support/native-memory-soak.mjs';
import { EXPORT_LENGTHS } from '../tests/support/native-export-soak.mjs';

const at = i => new Date(1800000000000 + i).toISOString();
const now = Date.parse(at(2000));
const file = { sha256: sha('data'), sizeBytes: 4 };
const entry = 'node_modules/ndarx/dist/index.js';
const stable = javascriptClosureMetadata(null, [{ ...file, relativePath: 'index.js' }]);
const candidate = {
  recordSha256: sha('record'),
  record: { schemaVersion: 2, sourceRevision: 'a'.repeat(40), createdAt: at(0), expiresAt: at(3000),
    repository: 'test/fixture', workflow: { runId: 14, runAttempt: 2 }, manifest: { sha256: sha('a') },
    observations: { manifest: { sha256: sha('b') } }, package: { name: 'ndarx', version: '0.1.0-alpha.1' },
    archives: ['ndarx', ...PLATFORM_PACKAGES.map(p => 'ndarx-' + p.target)]
      .map(name => ({ name, file: name + '.tgz', sha256: sha(name) })),
    buildIdentity: { javascriptClosures: { stable } } },
  platformNativeArtifacts: new Map(PLATFORM_PACKAGES.map(p => [p.target, file])),
  rootRuntimeArtifacts: new Map(['index.js', 'package.json', 'dist/index.js', 'wasm-dist/ndarx_wasm.js',
    'wasm-dist/ndarx_wasm_bg.wasm'].map(name => [name, file])),
};
const plan = planFor(candidate, at(1), { native: 12, wasm: 37 });
const binding = digest(plan);
const review = { reviewer: 'operator', decidedAt: at(1500), issues: [], limitations: [], decision: 'approved' };

function makeBlind(spec, installation) {
  const { runtime } = installation;
  const role = spec.tier, native = role === 'native';
  const jobs = holdout(role, plan.seeds[role]);
  const events = [];
  const emit = (name, data) => events.push({ name, rss: 1024, threadId: native ? 0 : 1, ...data });
  emit('import', { path: entry, runtime });
  const answers = jobs.map(({ rows, cols, x, weights, bias }, i) => {
    emit('showRuntime', { value: runtime });
    if ([1,3,5,7].includes(i)) return { runtime, error: 'INVALID' };
    const data = Array.from({length: rows}, (_, j) => x.slice(j*cols, (j+1)*cols));
    if (native) {
      const product = data.flatMap(row => [0,1].map(k => row.reduce((s,n,j) => s + n * weights[2*j+k], 0)));
      emit('matmul', { changed: true, imported: true, x, weights, product });
      for (const copied of [false, true]) emit('toTypedArray', { copied, values: product });
      const points = product.map((n,j) => n + bias[j%2]);
      return { runtime, owned: true, points, energy: data.map((_,j) => points[j*2]**2 + points[j*2+1]**2) };
    }
    const means = data.map(row => row.reduce((s,n) => s+n, 0)/cols);
    emit('mean', { values: means });
    emit('min', { values: data.map(row => Math.min(...row)) });
    emit('max', { values: data.map(row => Math.max(...row)) });
    return { runtime, means, spans: data.map(row => Math.max(...row)-Math.min(...row)) };
  });
  const paths = Object.keys(selectedArchives(plan, spec)).map(f => '../archives/' + f);
  const lines = ['npm init -y', 'npm install --ignore-scripts --omit=optional ' + paths.join(' '), 'SUBMIT', '// fixture ' + role];
  const access = { id: role, model: blind.model, reasoning: blind.reasoning, context: 'fresh',
    interventions: [], exposures: [], turns: [{ status: 'completed', actions: [
      { type: 'commandExecution', exitCode: 0, command: 'Get-Content -Raw -LiteralPath "$env:TEMP/ndarx-p44-inbox-test/public.txt"' },
      { type: 'agentMessage', phase: 'final_answer', text: lines.join('\n') },
    ] }] };
  const plain = { answers, elapsedMs: 10, status: 0, signal: null };
  return { binding, trial: installation, fresh: installation, started: at(1), submitted: at(30), finished: at(80),
    access, submission: sha(lines.at(-1) + '\n'), packet: sha(packetFor(plan,spec,runtime.runtime.node)),
    actions: [{ at: Date.parse(at(30)), lines }], plain, observed: { ...plain, events } };
}

function ordinary(label, runtime, rss) {
  const dtype = label.includes('float32') ? 'float32' : 'float64', bytes = dtype === 'float32' ? 4 : 8;
  const node = runtime.runtime.node;
  const diagnostic = { node, tier: 'native', explicitGc: false, memoryDiagnostics: false, wasmFlavor: null,
    buildIdentity: plan.revision, packageEntry: label === 'retained-checkout-soak' ? 'dist/index.js' : entry };
  const mainThread = { maximumSampledRss: rss };
  const acceptance = { passes: true, growthBytes: 0, warmupBatch: 20, finalBatch: 100 };
  if (label.startsWith('csv')) return { dtype, rows: 1000000, inputBytes: 8000000*bytes, diagnosticWasm: false,
    runtime: diagnostic, mainThread, maximumBudgetFraction: 0,
    runs: Array.from({length: 10}, () => ({ maximumBudgetFraction: 0, stagesMs: {transposeCopy: 1}, memoryAfterYield: {rss} })) };
  if (label.startsWith('batch')) {
    const schedule = [[1024,8,4,'summary'], [4096,16,8,'full'], [16384,4,16,'summary'],
      [100000,8,8,'full'], [1000000,8,8,'full']];
    return { node, dtype, schedule, passed: true, backend: {tier: 'native', wasmFlavor: null}, workerGeneration: 1,
      forcedGc: false, fullJobs: 60, summaryJobs: 40, fullValueChecks: 176655360, summaryValueChecks: 1600,
      inputBytes: 178792320*bytes, transferBytes: 176656960*bytes, peakRss: rss, warmGrowth: 0,
      samples: [20,40,60,80,100].map(completedJobs => ({completedJobs, phase: 'afterDrainAndOneTurn', rss})),
      jobs: Array.from({length: 100}, (_, i) => {
        const [rows, features, outputs, mode] = schedule[i%5];
        return { rows, features, outputs, mode, computeMs: 1, exportMs: 1, generateMs: 1, submitMs: 1,
          verifyMs: 1, importMs: 1, transposeCopyMs: 0, endToEndMs: 2 };
      }) };
  }
  if (label.startsWith('export')) {
    const reverse = label.endsWith('reverse');
    return { mode:'native-export-soak', dtype, reverse, acceptance, runtime, identity: { nativeSha256: file.sha256, javascript: stable },
      explicitGc: false, maximumSampledRss: rss, samples: EXPORT_LENGTHS.map((elements,i) => ({ batch:i+1,
        elements, checkedValues: elements, phase: 'afterAcknowledgementAndYield', rss, reverse, dtype })) };
  }
  return { runtime: diagnostic, mainThread, acceptance, mode: 'native-memory-soak',
    samples: SOAK_ROWS.map((rows,i) => ({rows,phase:'afterYield',rss,batch:i+1,checkedValues:80,maximumError:0})) };
}

function group(spec) {
  const { target, major, tier, id } = spec;
  const win = target === windows, native = tier === 'native', node = 'v' + major + '.1.0';
  const host = { target, cpu: 'test', executable: sha(node), npm: '11.0.0', arch: 'x64', ...(win ?
    { productType: 1, build: 26100, libc: null } : { distro: { id:'debian', version:'12' }, libc:{ family:'glibc',version:'2.36' } }) };
  const backend = { tier, wasmFlavor: native ? null : 'scalar', nativeFallbackReason: native ? null : 'native-package-missing' };
  const runtime = { package:{...candidate.record.package,buildIdentity:plan.revision}, backend,
    platform:{target,arch:'x64',os:win?'win32':'linux',package:native?'ndarx-'+target:null},runtime:{node} };
  const paths = [entry, 'node_modules/ndarx/package.json', ...(native ? ['node_modules/ndarx/index.js',
    'node_modules/ndarx-'+target+'/'+nativeBinaryName(target)] : ['node_modules/ndarx/wasm-dist/ndarx_wasm.js',
    'node_modules/ndarx/wasm-dist/ndarx_wasm_bg.wasm'])];
  const installation = {runtime, files: Object.fromEntries(paths.map(p=>[p,file])),lock:sha('lock')};
  const outputs = { cjs:runtime, esm:runtime, 'strict-types':'',
    preprocess:'backend: '+(native?'native':'wasm (scalar)')+'\ncolumn centers: [ 142.5, 13.5, 0.275 ]\ncolumn scales: [ 16.77051, 2.692582, 0.055902 ]\nstandardized column means: [ 0, 0, 0 ]',
    'preprocess-worker':'worker projection shape: [ 4096, 2 ]\nfirst projected row: [ -5.411575, -5.410842 ]',
    matrix:'projected: [ [ 0.5, 7 ], [ 3.5, 16 ] ]\ncolumn means: [ 2, 11.5 ]',
    interop:'buffer bytes: 32\nroundtrip: [ [ 1.5, 2.5 ], [ 3.5, 4.5 ] ]' };
  const runs = expectedRuns(spec).map((label,i)=>{
    const task = profile.tasks.find(t=>key(t)===label);
    const count = {'example-tests':30,'batch-tests':44,'financial-tests':5}[label];
    let stdout = outputs[label], command=label;
    if (task) {
      command = ['application-exercise.mjs',task.task,task.dtype,tier].join(' ');
      const context = { node, tier, flavor: backend.wasmFlavor, revision: plan.revision, ...task };
      const {small, series} = fixtures('T');
      const telemetryJob = csv => {
        const answer = telemetry(csv,context,entry);
        Object.assign(answer.runtime,{platform: runtime.platform.os,architecture:'x64'});
        return answer;
      };
      const result = task.task === 'F' ? financial(runtime) : task.task === 'B' ? projection(backend, task.dtype) :
        {small: telemetryJob(small), series: telemetryJob(series)};
      const controls = { T:['constant','malformed','recovered'], B:['queue-full','queued-abort','invalid-job','recovered'],
        F:['missing-date','zero-price','recovered'] }[task.task];
      stdout = { ...task, node, tier, explicitGc:false, controls, elapsedMs:10, peakRss:100,
        iterations:Array.from({length:3},()=>({result,rss:100,elapsedMs:1})) };
    } else if(count) stdout={tests:count,pass:count,fail:0,cancelled:0,skipped:0,todo:0};
    else if(stdout===undefined) stdout=ordinary(label,runtime,100+i);
    if (examples.includes(label)) command=label+'.mjs';
    if (label==='strict-types') command='tsc --strict --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext typecheck.mts';
    const body={label,command,started:at(100+i*20),finished:at(115+i*20),exit:0,signal:null,stderr:'',stdout,
      rawSha256:digest(stdout),binding:runBinding({id,host,installation,binding,archives:selectedArchives(plan,spec)})};
    return {...body,sha256:digest(body)};
  });
  return { id, binding, host, installation, archives:selectedArchives(plan,spec),runs,
    ...(isBlindHost(spec)?{blind:makeBlind(spec,installation)}:{}) };
}

const report = JSON.parse(JSON.stringify({plan,groups:installs.map(group),review}));
const fresh = () => structuredClone(report);
test('complete portable matrix replays every task, both blind graders and 30 ordinary controls', () => {
  const results = verifyApplications(report,candidate,now);
  assert.deepEqual(results.map(r=>r.controls),[14,0,16,0,0]);
  assert.equal(results.reduce((n,r)=>n+r.checked,0),139776);
  assert.equal(results.filter(r=>r.blind).length,2);
  assert.equal(report.groups.flatMap(g=>g.runs).length,100);
});

test('reject local records, self-attestation, mixed attempts, stale budgets and review defects', () => {
  assert.throws(()=>verifyApplications({passed:true},candidate,now));
  assert.throws(()=>verifyApplications(report,candidate,Date.parse(plan.expiresAt)));
  assert.throws(()=>verifyApplications(report,candidate,Date.parse(review.decidedAt)-1));
  for(const mutate of [
    r=>{r.plan.schema='local'}, r=>{r.plan.workflow.runAttempt++}, r=>{r.plan.recordSha256=sha('another')},
    r=>{r.plan.observations=sha('changed')}, r=>{r.plan.tag='v0.1.0-alpha.2'}, r=>{r.plan.profile.growthBytes++},
    r=>{r.plan.blind.absolute=1},r=>{r.plan.source['tests/support/blind/grade.mjs']=sha('other')},
    r=>r.groups.pop(),r=>{r.groups[2]=r.groups[1]},r=>r.groups.push(r.groups[0]),
    r=>{r.review.decision='pending'},r=>r.review.issues.push({id:'one',severity:1,status:'deferred',disposition:'wait',evidence:sha('test')}),
  ]) {
    const r=fresh(); mutate(r);
    assert.throws(()=>verifyApplications(r,candidate,now));
  }
});

test('detect missing runs, forged results, wrong OS or tier and changed process evidence',()=>{
  const original=report.groups[0];
  const check = g=>replayGroup(g,installs[0],plan,candidate,now);
  for(const change of [
    g=>g.runs.pop(),g=>g.runs.push(g.runs[0]),g=>{g.runs[0]=g.runs[1]},
    g=>{g.runs[0].exit=1},g=>{g.runs[1].stdout=null},g=>{g.runs[0].started=at(0)},
    g=>{g.host.productType=3},g=>{g.host.build=26000},g=>{g.installation.runtime.backend.tier='wasm'},
    g=>{g.binding=sha('other')},g=>{delete g.installation.files[entry]},g=>{g.archives.ndarx='other'},
    g=>{g.blind.access.interventions=['hint']},g=>{g.blind.observed.events[2].changed=false},
    g=>{g.blind.access.id='   '},g=>{g.blind.access.id={}},
    g=>{g.blind.submission=sha('other')},g=>{g.blind.plain.status=1},
  ]) {
    const g=structuredClone(original); change(g);
    assert.throws(()=>check(g));
  }
  for(const [label,change] of [
    ['T-float32',r=>{r.iterations[1].result.small.statistics[0].mean+=100}],
    ['F-float64',r=>{r.iterations[0].result.series.windows.pop()}],
    ['B-float64',r=>{r.iterations[1].result[0].values[1]++}],
    ['batch-float64',r=>{r.jobs.pop()}], ['csv-float32-3',r=>{r.runs[9].memoryAfterYield.rss+=128*1024**2}],
    ['export-c',r=>{r.samples[99].rss+=128*1024**2}], ['installed-soak',r=>{r.samples.pop()}],
    ['example-tests',r=>{r.skipped=1}],
  ]){
    const g=structuredClone(original),row=g.runs.find(r=>r.label===label);
    change(row.stdout);
    delete row.sha256; row.sha256=digest(row);
    assert.throws(()=>check(g),label);
  }
});

test('approved blob is exact bounded canonical data, with no missing digest or expiry fallback',()=>{
  const oid='1'.repeat(40);
  const read = (bytes,type='blob') => (_,op)=>op==='-t'?type:op==='-s'?String(bytes.length):bytes;
  const bytes=Buffer.from('{"a":1}\n');
  assert.deepEqual(readApprovedBlob(oid,sha(bytes),read(bytes)),{a:1});
  assert.throws(()=>readApprovedBlob(undefined,sha(bytes),read(bytes)));
  assert.throws(()=>readApprovedBlob(oid,undefined,read(bytes)));
  assert.throws(()=>readApprovedBlob(oid,sha('different'),read(bytes)));
  assert.throws(()=>readApprovedBlob(oid,sha(bytes),read(bytes,'commit')));
  for(const bad of [Buffer.from('{"a":1,"a":1}\n'),Buffer.from('PK zip'),Buffer.from([255])]){
    assert.throws(()=>readApprovedBlob(oid,sha(bad),read(bad)));
  }
  assert.throws(()=>assertUnexpired(at(1),Date.parse(at(1))));
});

for (const version of ['0.1.0-alpha.1','0.1.0-alpha.2','0.1.0-beta.1']) {
  test('direct publication stops before registry or archive access for ' + version, t => {
    const cwd = mkdtempSync(join(tmpdir(), 'ndarx-denied-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version }));
    const bootstrap = version === '0.1.0-alpha.1';
    for (const session of bootstrap ? ['start','resume'] : ['']) {
      // No real credentials, archives or npm CLI in this negative case.
      const env = {
        NDARX_RELEASE_TAG: 'v' + version, NDARX_RELEASE_CONFIRMED: '1',
        NDARX_PUBLISH_AUTH_MODE: bootstrap ? 'bootstrap' : 'oidc', NDARX_PROVENANCE_MODE: 'private',
        NODE_AUTH_TOKEN: bootstrap ? 'unusable-test-placeholder' : '', NDARX_BOOTSTRAP_SESSION: session,
      };
      const result = spawnSync(process.execPath, [resolve('scripts/publish-release.mjs'), 'nonexistent-test-archives'],
        { cwd, env, encoding: 'utf8', timeout: 10000, windowsHide: true });
      assert.equal(result.status, 1);
      if (version === '0.1.0-beta.1') assert.match(result.stderr, /Refusing publication of 0\.1\.0-beta\.1/);
      else assert.match(result.stderr, bootstrap ? /protected maintainer handoff/ : /approved A5 Git blob/);
    }
  });
}

test('replay the exact reviewed bytes from a real Git object without a checked-out evidence file', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'ndarx-approval-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)));
  const options = { cwd, env, windowsHide: true, timeout: 15000, encoding: 'utf8' };
  execFileSync('git', ['init', '--quiet', '--object-format=sha1'], options);
  const input = JSON.stringify(report) + '\n';
  const oid = execFileSync('git', ['hash-object', '-w', '--stdin'], { ...options, input }).trim();
  const url = pathToFileURL(resolve('scripts/application-promotion.mjs')).href;
  const code = `import { readApprovedBlob } from ${JSON.stringify(url)};
    const data = readApprovedBlob(process.argv[1], process.argv[2]);
    process.stdout.write(JSON.stringify(data) + '\\n');`;
  const bytes = execFileSync(process.execPath, ['--input-type=module', '-e', code, oid, sha(input)],
    { ...options, maxBuffer: 32 * 1024 ** 2 });
  assert.equal(sha(bytes), sha(input));
  assert.equal(verifyApplications(JSON.parse(bytes), candidate, now).length, 5);
});
