import { createRequire } from 'node:module';

// This exact file is also executed from retained-package consumers.
const require = createRequire(import.meta.url);
const {
  array,
  matmul,
  mean,
  tolist,
} = require('ndarx');

const observations = array([
  [1, 2, 3],
  [4, 5, 6],
], 'float64');
const weights = array([
  [0.5, 1],
  [1.5, 0],
  [-1, 2],
], 'float64');

const projected = matmul(observations, weights);

console.log('projected:', tolist(projected));
console.log('column means:', tolist(mean(projected, { axis: 0 })));
// Transpose is a strided view; copy it before the alpha tolist conversion,
// whose recorded input layout is C-contiguous.
console.log('transposed:', tolist(projected.T.copy()));
