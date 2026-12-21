import assert from 'node:assert/strict';
import { fromFloat64Array, withFloat64Scope } from 'ndarx';

// A resident table holds primary temperature, backup and demand.
const table = fromFloat64Array(Float64Array.of(
  20, 19, 100,
  NaN, 22, 110,
  23, 24, NaN,
  Infinity, NaN, 120,
), [4, 3]);
const buffers = [new Float64Array(4), new Float64Array(4)];

const [temperatures, demand] = withFloat64Scope(s =>
  s.readFiniteColumns(s.borrow(table), [[0, 1], 2], buffers));

// Only the returned prefixes are valid. Reusing buffers overwrites them.
assert.equal(temperatures.buffer, buffers[0].buffer);
assert.deepEqual(temperatures, Float64Array.of(20, 22));
assert.deepEqual(demand, Float64Array.of(100, 110));
console.log('clean | temperatures and demand', temperatures, demand);
