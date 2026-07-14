'use strict';

// numjs eagerly imports its image stack, including an obsolete sharp native
// addon, even when a benchmark only uses numeric arrays. This deliberately
// small adapter loads the numeric class directly so `npm run bench:install`
// can keep lifecycle scripts disabled. It exposes only operations used by the
// ndarx benchmark inventory.

const NdArray = require('numjs/src/ndarray');

function array(value, dtype) {
  return NdArray.new(value, dtype);
}

function arange(start, stop, step, dtype) {
  if (arguments.length === 1) return arange(0, start, 1);
  if (arguments.length === 2 && typeof stop === 'number') return arange(start, stop, 1);
  if (arguments.length === 2) return arange(0, start, 1, stop);
  if (arguments.length === 3 && typeof step !== 'number') return arange(start, stop, 1, step);

  const values = [];
  for (let value = start; value < stop; value += step) values.push(value);
  return NdArray.new(values, dtype);
}

function filled(shape, value, dtype) {
  const dimensions = typeof shape === 'number' ? [shape] : shape;
  const size = dimensions.reduce((product, dimension) => product * dimension, 1);
  return NdArray.new(new Array(size).fill(value), dtype).reshape(dimensions);
}

function concatenate(arrays) {
  const normalized = arrays.map((value) => NdArray.new(value));
  if (normalized.some((value) => value.shape.length !== 1)) {
    throw new Error('numjs benchmark adapter only supports 1-D concatenate');
  }
  return NdArray.new(normalized.flatMap((value) => value.tolist()));
}

module.exports = {
  NdArray,
  array,
  arange,
  zeros: (shape, dtype) => filled(shape, 0, dtype),
  ones: (shape, dtype) => filled(shape, 1, dtype),
  add: (left, right) => NdArray.new(left).add(right),
  sum: (value) => NdArray.new(value).sum(),
  dot: (left, right) => NdArray.new(left).dot(right),
  concatenate,
};
