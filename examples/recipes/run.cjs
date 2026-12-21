const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join } = require('node:path');

// The reference generator also reads this index. Discovery needs only Node.
const recipes = {
  repair: {
    task: 'Replace NaN and infinity, count faults and compute RMS on raw sensor channels',
    api: ['nanToNumWithCounts', 'rmsColumns'],
    terms: 'missing values clipping nan_to_num saturation saturated frames posinfCount neginfCount nanCount infiniteRows',
  },
  align: {
    task: 'Drop incomplete Float32 rows and keep features and labels aligned',
    api: ['withFloat32Scope', 'isfinite', 'all', 'logicalAnd', 'booleanMask'],
    terms: 'filter missing values NaN targets select columns mask',
  },
  clean: {
    task: 'Use backup readings and drop invalid targets in a resident Float64 table',
    api: ['withFloat64Scope', 'borrow', 'slice', 'readFiniteColumns'],
    terms: 'missing values NaN sensor IDs fallback filter rows reusable buffers aligned columns',
  },
  rank: {
    task: 'Sort alerts by severity with stable ties and aligned IDs',
    api: ['withFloat64Scope', 'argsort', 'readRows'],
    terms: 'ranking descending sort rows column gather',
  },
  project: {
    task: 'Compute sensor energy without storing a full score matrix',
    api: ['projectionMeanSquareFloat64'],
    terms: 'center matrix multiplication matmul mean square projection',
  },
  filter: {
    task: 'Filter real signal frames with reusable output',
    api: ['filterFloat64Frame'],
    terms: 'fft rfft irfft frequency spectrum offset gain',
  },
  fit: {
    task: 'Fit a linear regression with an intercept and predict batches',
    api: ['withFloat64Scope', 'lstsq', 'read'],
    terms: 'ordinary least squares condition number conditionNumber fullColumnRank diagnostics forecast model slope OLS',
  },
};

function show(names) {
  for (const name of names) {
    const { task, api } = recipes[name];
    console.log(`${task}\n  ${api.join(' → ')}\n  npm run recipes -- ${name}  (examples/recipes/${name}.ts)`);
  }
}

function main(args) {
  const names = Object.keys(recipes);
  const [name, ...rest] = args;
  if (name === '--list' && !rest.length) return show(names);
  if (name === '--find') {
    const words = rest.join(' ').toLowerCase().replace(/\b(?:numpy|np|linalg|s)\./g, '')
      .split(/[\s._-]+/).filter(Boolean);
    const matches = names.filter(key => {
      const { task, api, terms } = recipes[key];
      const text = [key, task, ...api, terms].join(' ').toLowerCase();
      return words.length && words.every(word => text.includes(word));
    });
    if (matches.length) return show(matches);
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
