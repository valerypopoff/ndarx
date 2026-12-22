const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join } = require('node:path');

// The reference generator also reads this index. Discovery needs only Node.
const revision = '690956664f38c9fe81a90d8aee1d7a212d612041';
const recipes = {
  repair: {
    checkoutOnly: 'per-channel nanpercentileAlong',
    kit: 'Fault counts and RMS',
    task: 'Repair faults, compute RMS and calibrate alarms with per-channel nanpercentile',
    api: ['nanToNumWithCounts', 'rmsColumns', 'withFloat64Scope', 'nanpercentileAlong'],
    terms: 'missing values clipping nan_to_num saturation saturated frames posinfCount neginfCount nanCount infiniteRows calibration nanmedian threshold infinity',
  },
  align: {
    kit: 'Aligned Float32 rows',
    task: 'Drop incomplete Float32 rows and keep features and labels aligned',
    api: ['withFloat32Scope', 'isfinite', 'all', 'logicalAnd', 'booleanMask'],
    terms: 'filter missing values NaN targets select columns mask',
  },
  camera: {
    checkoutOnly: 'selectFloat32Rows',
    kit: null,
    task: 'Filter a Float32 depth camera frame into a depth map and packed XYZ points',
    api: ['selectFloat32Rows'],
    terms: 'point cloud confidence raster reusable buffers pixel selection interleaved',
  },
  clean: {
    checkoutOnly: 'filterFiniteFloat64 with a destination',
    kit: 'Backup readings and aligned targets',
    task: 'Reuse a finite-reading buffer or clean a table with backup readings',
    api: ['filterFiniteFloat64', 'withFloat64Scope', 'borrow', 'slice', 'readFiniteColumns'],
    terms: 'missing values NaN sensor IDs fallback filter rows reusable buffers aligned columns raw finite packet',
  },
  rank: {
    kit: 'Full ranking',
    task: 'Shortlist or sort alerts by severity with stable ties and aligned IDs',
    api: ['withFloat64Scope', 'argsort', 'readRows'],
    terms: 'ranking descending sort rows column gather top k topk shortlist limit dispatch',
  },
  project: {
    checkoutOnly: 'relative centering',
    kit: 'Float64 projection',
    task: 'Compute sensor energy from Float32 or Float64 packets with Float64 projection',
    api: ['projectionMeanSquareFloat64'],
    terms: 'center matrix multiplication matmul mean square projection timestamps counters relative centering precision reusable scratch sparse spike overflow',
  },
  filter: {
    checkoutOnly: 'interp and prepareInterp',
    kit: 'Filter regular frames',
    task: 'Resample irregular time series and filter real signal frames with reusable output',
    api: ['interp', 'prepareInterp', 'filterFloat64Frame'],
    terms: 'fft rfft irfft frequency spectrum remove DC offset demean subtract mean notch tone gain interpolation resampling accelerometer',
  },
  embeddings: {
    checkoutOnly: 'typed array construction and vector matmul',
    kit: null,
    task: 'Search a resident Float32 embedding matrix by cosine similarity in a worker',
    api: ['array', 'matmul', 'argmax', 'toTypedArray'],
    terms: 'batched vector retrieval nearest neighbors worker_threads queue requests',
  },
  fit: {
    kit: 'Linear fit and condition number',
    task: 'Fit a regression with an intercept, check conditioning and guard forecasts against shifted sensors',
    api: ['withFloat64Scope', 'lstsq', 'read'],
    terms: 'linear ordinary least squares condition number conditionNumber fullColumnRank diagnostics clock forecast timestamps model slope OLS warning shifted holdout error',
  },
};

for (const [name, recipe] of Object.entries(recipes)) {
  recipe.kitUrl = recipe.kit && `https://github.com/valerypopoff/ndarx/blob/${revision}/examples/recipes/${name}.ts`;
  recipe.builds = recipe.checkoutOnly
    ? `Checkout + 1074a92 (kit lacks ${recipe.checkoutOnly})`
    : 'Checkout + 1074a92 + frozen kit';
}

function show(names) {
  console.log(`All nine recipes run on the checkout and the qualified 1074a92 archives. Frozen kit links point to ${revision.slice(0, 7)}.`);
  for (const name of names) {
    const { task, api, builds, kit, kitUrl } = recipes[name];
    console.log(`${task}\n  ${builds}\n  ${api.join(', ')}\n  npm run recipes -- ${name}  (examples/recipes/${name}.ts)`);
    console.log(kitUrl ? `  Frozen example · ${kit} · ${kitUrl}` : '  No frozen example');
  }
}

function main(args) {
  const names = Object.keys(recipes);
  const [name, ...rest] = args;
  if (name === '--list' && !rest.length) return show(names);
  if (name === '--find') {
    const words = rest.join(' ').toLowerCase().replace(/\b(?:ndarx|numpy|np|linalg|s)\./g, '')
      .split(/[\s._()-]+/).filter(Boolean);
    if (words.some(word => /^(?:normali[sz](?:e|ation)|standardi[sz](?:e|ation)|zscore)$/.test(word))) {
      console.log('Normalize rows or fit column statistics on training data\n  examples/preprocessing/normalize.ts\n  npm run example:normalize');
      return;
    }
    const matches = names.filter(key => {
      const { task, api, terms } = recipes[key];
      const text = [key, task, ...api, terms].join(' ').toLowerCase();
      return words.length && words.every(word => text.includes(word));
    });
    const found = require('./api-help.cjs').lookup(rest.join(' '));
    if (matches.length) return show(matches);
    if (found) return;
    console.error('No matching recipe. Try npm run recipes -- --list');
    return 1;
  }
  if (args.length && (rest.length || !Object.hasOwn(recipes, name))) {
    console.error('Choose one recipe name or search with npm run recipes -- --find <words>');
    show(names);
    return 1;
  }

  const root = join(__dirname, '../..');
  const compiler = join(root, 'node_modules/typescript/bin/tsc');
  if (![compiler, join(root, 'dist/index.d.ts'), join(root, 'dist/index.js')].every(p => existsSync(p))) {
    console.error('Build the checkout first. Run npm ci and then npm run build:debug in the repository root.');
    return 1;
  }
  const result = spawnSync(process.execPath, [compiler, '-p', __dirname], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) return result.status ?? 1;

  const { tier } = require('ndarx');
  if (process.env.NDARX_EXPECT_TIER) assert.equal(tier, process.env.NDARX_EXPECT_TIER);
  console.log('ndarx backend:', tier);
  for (const key of name ? [name] : names) require(join(root, 'target/recipes', key + '.js'));
}

module.exports = recipes;
if (require.main === module) process.exitCode = main(process.argv.slice(2)) ?? 0;
