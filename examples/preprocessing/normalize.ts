// Run with npm run example:normalize. Each row is an observation.
import assert from 'node:assert/strict';
import * as n from 'ndarx';

type Table = n.SupportedNdArray<'float64'>;
const rows = { axis: 1, keepdims: true } as const;
const columns = { axis: 0, keepdims: true } as const;

function check(table: Table) {
  if (table.ndim !== 2 || !table.size || !n.all(n.isfinite(table))) {
    throw Error('Expected a nonempty, finite matrix');
  }
}

function divisor(scale: Table) {
  return n.where(n.equal(scale, 0), 1, scale);
}

// Scale before the norm so two very large coordinates still give a unit
// vector and subnormal inputs retain their direction. Zero rows stay zero.
export function normalizeRows(x: Table) {
  check(x);
  const bounded = n.divide(x, divisor(n.max(n.abs(x), rows)));
  return n.divide(bounded, divisor(n.norm(bounded, rows)));
}

// Fit only on training observations. A constant training column is centered
// but left in its original units. Use Float64 and population deviation.
export function fitStandardizer(train: Table) {
  check(train);
  const width = train.shape[1];
  const center = n.mean(train, columns);
  const spread = divisor(n.std(train, columns));
  check(center);
  check(spread);
  return (x: Table) => {
    check(x);
    if (x.shape[1] !== width) throw Error('Match the training feature count');
    const result = n.divide(n.subtract(x, center), spread);
    check(result);
    return result;
  };
}

// A square matrix would silently broadcast an unshaped vector across columns.
const unit = normalizeRows(n.array([[3, 4], [0, 5]]));
assert.ok(n.allclose(unit, n.array([[.6, .8], [0, 1]])));
const extreme = normalizeRows(n.array([[0, 0], [Number.MAX_VALUE, Number.MAX_VALUE],
  [Number.MIN_VALUE, Number.MIN_VALUE]]));
assert.ok(n.allclose(n.norm(extreme, { axis: 1 }), n.array([0, 1, 1])));
const train = n.array([[10, 7], [14, 7]]);
const standardize = fitStandardizer(train);
assert.deepEqual(standardize(train).tolist(), [[-1, 0], [1, 0]]);
assert.deepEqual(standardize(n.array([[16, 9]])).tolist(), [[2, 2]]);
assert.throws(() => standardize(n.array([[1]])), /feature count/);
assert.throws(() => normalizeRows(n.array([[NaN]])), /finite/);
console.log('normalize |', n.tier, unit.tolist(), standardize(train).tolist());
