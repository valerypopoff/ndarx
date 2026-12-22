// Local warm application comparison. Run from the checkout after compiling the recipes.
// Each job owns its process. Write JSON lines to stdout so partial runs remain inspectable.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const jobs = [];
function add(job, harness, peers, args = peer => [peer]) {
  for (const peer of peers.split(' ')) jobs.push({ job, harness, peer, args: args(peer) });
}
const filters = process.argv.slice(2);
const readiness = filters[0] === '--readiness';
if (readiness) {
  filters.shift();
  add('clean-mixed', 'clean-comparison',
    'native-direct wasm-direct native-reuse wasm-reuse js js-reuse numpy-ts pyodide', p => [p, '516', 'mixed']);
  add('forecast', 'forecast-comparison', 'native wasm native-relative wasm-relative ml-matrix pyodide');
} else {
  add('clean', 'clean-comparison', 'native-direct wasm-direct js numpy-ts pyodide');
  add('clean-mixed', 'clean-comparison', 'native-direct wasm-direct js numpy-ts pyodide', p => [p, '516', 'mixed']);
  add('storage', 'clean-comparison', 'native-direct wasm-direct js js-copy js-reuse', p => [p, '2048']);
  add('storage-mixed', 'clean-comparison', 'native-direct wasm-direct js js-copy js-reuse', p => [p, '1536', 'mixed']);
  add('forecast', 'forecast-comparison', 'native wasm ml-matrix pyodide native-validated wasm-validated');
}
add('calibrate', 'channel-calibration', 'native wasm js numpy-ts pyodide');
if (!readiness) add('fit', 'applications', 'native-scoped wasm ml-matrix pyodide', p => [p, 'fit']);
add('filter', 'applications', 'native wasm fft.js', p => [p, 'signal', 'reuse']);
if (!readiness) add('filter-fresh', 'applications', 'native wasm fft.js numpy-ts pyodide', p => [p, 'signal']);
add('projection', 'applications', 'fused fused-wasm js stdlib ndarray numjs mathjs ml-matrix numpy-ts pyodide',
  p => [p.replace('-wasm', ''), 'summary']);
add('projection32', 'applications', 'native wasm native-wide wasm-wide tfjs js numpy-ts pyodide', p => [p, 'summary32']);
if (readiness) {
  add('shortlist', 'alert-shortlist', 'native-auto wasm-auto js-shortlist pyodide-partition', p => [p, 'fractional']);
  add('depth', 'depth', 'native wasm js', p => ['.', p === 'js' ? 'js-reuse' : 'reuse', '19200', '512', 'mixed']);
} else {
  for (const pattern of ['mixed', 'dense', 'irregular']) {
    add('depth-' + pattern, 'depth', 'native wasm js', p => ['.', p === 'js' ? 'js-reuse' : 'reuse', '19200', '512', pattern]);
  }
  for (const kind of ['integer', 'fractional']) {
    add('alerts-' + kind, 'alerts', 'native wasm js', p => [p === 'js' ? 'js' : 'ndarx', kind]);
    add('shortlist-' + kind, 'alert-shortlist',
      'native-full wasm-full native-prefix wasm-prefix js-sort js-shortlist pyodide pyodide-partition', p => [p, kind]);
  }
  for (const trend of ['rising', 'falling']) {
    add('shortlist-' + trend, 'alert-shortlist',
      'native-full wasm-full js-sort js-shortlist pyodide-partition', p => [p, trend]);
  }
  add('rms', 'levels-mixed', 'native wasm scaled', p => [p, '.', 'mixed']);
}
add('packet', 'packet-filter', 'native wasm fft.js pyodide', p => [p, 'prepared-into']);
if (!readiness) add('stable-grid', 'packet-filter', 'native wasm js-stable js-stable-wasm',
  p => [p.startsWith('js-') ? 'js-stable' : p, 'recipe-prepared-stable', '.', '4096']);
add('accuracy', 'workflow-accuracy', 'native wasm ml-matrix pyodide');
add('range', 'projection-range', 'native wasm pyodide');
add('offsets', 'workflow-offsets', 'native wasm ml-matrix pyodide');

for (const name of filters) assert(jobs.some(j => j.job === name), 'Unknown job ' + name);
for (let pass = 1; pass <= 4; pass++) {
  for (const { job, harness, peer, args } of jobs) {
    if (filters.length && !filters.includes(job)) continue;
    const diagnostic = job === 'accuracy' || job === 'range' || job === 'offsets';
    if (diagnostic && pass > 1) continue;
    const script = fileURLToPath(new URL('./' + harness + '.mjs', import.meta.url));
    const env = { ...process.env, NDARX_APP_ROUNDS: '512', RAYON_NUM_THREADS: '1',
      NDARX_FORCE_WASM: peer.includes('wasm') ? '1' : '0' };
    const lines = execFileSync(process.execPath, [script, ...args], { env, encoding: 'utf8', timeout: 180000 })
      .trim().split(/\r?\n/).filter(line => line.startsWith('{')).map(JSON.parse);
    assert(lines.length > 0);
    if (diagnostic) {
      console.log(JSON.stringify({ job, peer, node: process.version, results: lines }));
      continue;
    }
    assert.equal(lines.length, 1);
    const [r] = lines;
    assert.equal(r.node, process.version);
    assert.notEqual(r.pass, false);
    if (r.tier && ['native', 'wasm'].includes(peer)) assert.equal(r.tier, peer);
    const scale = ['applications', 'forecast-comparison', 'clean-comparison'].includes(harness) ? 1000 : 1;
    const medianUs = r.medianUs ?? r.median * scale, p95Us = r.p95Us ?? r.p95 * scale;
    const peakMiB = r.peakMiB ?? r.peak;
    const rounds = harness === 'alerts' ? 256 : r.rounds ?? r.count;
    assert([medianUs, p95Us, peakMiB, rounds].every(x => x > 0 && Number.isFinite(x)));
    assert(medianUs <= p95Us);
    console.log(JSON.stringify({ job, peer, pass, node: r.node, rounds, medianUs, p95Us, peakMiB,
      error: r.errors ? Math.max(...r.errors) : r.error, offset: r.offset?.observed }));
  }
  jobs.reverse();
}
