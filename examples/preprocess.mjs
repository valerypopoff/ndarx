import { createRequire } from 'node:module';

// This is a source-checkout example. `npm run build:debug` (or a Wasm build
// plus `npm run build:ts`) creates the compiled facade imported here.
const require = createRequire(import.meta.url);
const {
  array,
  divide,
  mean,
  std,
  subtract,
  tier,
  tolist,
  wasmTierFlavor,
} = require('../dist/index.js');

// Rows are observations; columns are latency (ms), payload (KiB), and error rate.
const samples = array([
  [120, 10, 0.20],
  [135, 12, 0.25],
  [150, 15, 0.30],
  [165, 17, 0.35],
], 'float64');

// Axis reductions produce one value per column. A [3] result broadcasts over
// the [4, 3] sample matrix during subtraction and division.
const centers = mean(samples, { axis: 0 });
const scales = std(samples, { axis: 0 });
const standardized = divide(subtract(samples, centers), scales);

const roundNested = (value) => (
  Array.isArray(value)
    ? value.map(roundNested)
    : Math.round(value * 1e6) / 1e6
);

const backend = tier === 'wasm' ? `wasm (${wasmTierFlavor})` : 'native';
console.log('backend:', backend);
console.log('shape:', samples.shape);
console.log('column centers:', roundNested(tolist(centers)));
console.log('column scales:', roundNested(tolist(scales)));
console.log('standardized rows:', roundNested(tolist(standardized)));
console.log(
  'standardized column means:',
  roundNested(tolist(mean(standardized, { axis: 0 }))),
);
