// Node-only search data. The generator renders these exact expressions.
// The relocated consumer tests execute them on both backends.
const checkoutOnly = new Set(['np.transpose', 'np.mean', 'x[rows, cols]', 'x.astype', 'np.squeeze',
  'np.expand_dims', 'np.swapaxes', 'np.nonzero', 'np.flatnonzero', 'np.argwhere', 'np.sort',
  'np.quantile', 'np.nanquantile', 'x.item', 'JSON']);
const examples = [
  ['np.std', 'std(x, { axis, ddof, keepdims })', n => n.std(n.array([1, 3]), { axis: 0 }).tolist(), 1,
    'ddof defaults to 0. An explicit axis returns an array even at rank zero.'],
  ['np.corrcoef', 'corrcoef(x)', n => n.corrcoef(n.array([[1, 2, 3], [3, 1, 8], [4, 5, 1]])).item([0, 1]).toFixed(6), '0.576557',
    'Rows are observations. Use rowvar=False in NumPy. Its default gives 0.693375 here.'],
  ['np.cov', 'cov(x)', n => n.cov(n.array([[1, 2], [3, 6]])).tolist(), [[2, 4], [4, 8]],
    'Columns are variables. Uses the sample denominator.'],
  ['np.load', 'loadNpy(bytes)', n => n.loadNpy(n.saveNpy(n.array([1, 2]))).tolist(), [1, 2],
    'Pass numeric NPY bytes from readFileSync. Paths, NPZ and pickle are unsupported.'],
  ['np.save', 'saveNpy(x)', n => Buffer.isBuffer(n.saveNpy(n.array([2]))), true,
    'Write the returned Buffer with writeFileSync.'],
  ['np.transpose', 'transpose(x, axes?)', n => n.transpose(n.array([[1, 2], [3, 4]])).tolist(), [[1, 3], [2, 4]],
    'Omit axes for x.T or pass an explicit permutation. Both share storage.'],
  ['np.dot', 'dot(a, b)', n => n.dot(n.array([1, 2]), n.array([2, 3])).tolist(), 8,
    'Use Float64. For Float32 vectors use matmul.'],
  ['np.eye', 'eye(rows, columns?, k?, dtype?)', n => n.eye(2, 3, 1).tolist(), [[0, 1, 0], [0, 0, 1]],
    'Positive k moves the diagonal up.'],
  ['np.matmul', 'matmul(a, b)', n => n.matmul(n.array(Float32Array.of(1, 2, 3, 4, 5, 6), [2, 3]), n.array(Float32Array.of(1, -1, 2))).tolist(), [5, 11],
    'Match floating dtypes. Two vectors yield a rank-zero array.'],
  ['np.nanpercentile', 'nanpercentile(x, q, { axis })', n => n.nanpercentile(n.array([[1, NaN], [3, NaN]]), 50, { axis: 0 }).tolist().map(x => Number.isFinite(x) ? x : null), [2, null],
    'Use an explicit JSON policy for all-missing channels.'],
  ['np.mean', 'mean(x, { axis, keepdims })', n => n.mean(n.array([1, 2, 3, 4], [2, 1, 2]), { axis: [0, 2] }).tolist(), [2.5],
    'Negative axes are allowed. Repeated axes are rejected.'],
  ['x[rows, cols]', 'x.getItem([rows, cols])', n => n.array([[1, 2], [3, 4]]).getItem([[1, 0], [0, 1]]).tolist(), [3, 2],
    'Coordinates are paired. Use take twice for a rectangular selection.'],
  ['x.astype', 'x.astype(dtype)', n => n.array(new Int16Array([-2, 7])).astype('float32').tolist(), [-2, 7],
    'Int16 widens to Float64. Explicit Float32 conversion may round or overflow.'],
  ['np.squeeze', 'squeeze(x, axis?)', n => n.squeeze(n.array([[1], [2]]), 1).tolist(), [1, 2],
    'Only removes axes of length one.'],
  ['np.expand_dims', 'expandDims(x, axis)', n => n.expandDims(n.array([1, 2]), 1).tolist(), [[1], [2]],
    'Positions refer to the output shape.'],
  ['np.swapaxes', 'swapaxes(x, a, b)', n => n.swapaxes(n.array([[1, 2]]), 0, 1).tolist(), [[1], [2]],
    'The result shares storage.'],
  ['np.nonzero', 'nonzero(x)', n => n.nonzero(n.array([[0, 1], [2, 0]])).map(a => a.tolist()), [[0, 1], [1, 0]],
    'One Int32 index vector per dimension.'],
  ['np.flatnonzero', 'flatnonzero(x)', n => n.flatnonzero(n.isfinite(n.array([1, NaN, 2]))).tolist(), [0, 2],
    'Feed the result directly to take on aligned labels.'],
  ['np.argwhere', 'argwhere(x)', n => n.argwhere(n.isnan(n.array([[1, NaN]]))).tolist(), [[0, 1]],
    'One row of coordinates per match.'],
  ['np.sort', 'sort(x, options?)', n => n.sort(n.array([3, 1, 2])).tolist(), [1, 2, 3],
    'Stable. Defaults to the last axis. Use argsort to reorder aligned fields.'],
  ['np.quantile', 'quantile(x, q, options?)', n => n.quantile(n.array([0, 8]), .25), 2,
    'Use a fraction between zero and one.'],
  ['np.nanquantile', 'nanquantile(x, q, options?)', n => n.nanquantile(n.array([0, NaN, 8]), .75), 6,
    'All-missing slices return NaN.'],
  ['x.item', 'x.item()', n => n.array([[2]]).item(), 2,
    'Exactly one element, or pass an index list.'],
  ['JSON', 'x.toJSON(options?)', n => n.array([0, NaN]).toJSON({ nonFinite: 'null' }).data, [0, null],
    'Explicit only. JSON.stringify still rejects nonfinite values.'],
].map(([numpy, signature, run, expected, note]) => ({
  numpy, signature, run, expected, note: checkoutOnly.has(numpy) ? 'Checkout extension. ' + note : note, expression: run.toString().split(/^n => /)[1],
}));

function lookup(query) {
  const key = query.trim().toLowerCase().replace(/\(\)$/, '').replace(/^(?:ndarx|numpy|np|x)\./, '');
  if (!key) return;
  const equivalent = key === 'expanddims' ? 'expand_dims' : key;
  const example = examples.find(({ numpy, signature }) =>
    [numpy, signature.split('(')[0]].some(word => word.toLowerCase().replace(/^(?:np|x)\./, '') === equivalent));
  if (example) {
    const { numpy, signature, expression, expected, note } = example;
    console.log(`${numpy} → ${signature}\n  const n = require('ndarx')\n  ${expression}  // ${JSON.stringify(expected)}\n  ${note}`);
    return true;
  }
  const contract = require('../../docs/public-api-contract.json');
  const records = require('../../docs/tier1-compatibility.json').operations;
  const normalize = word => word?.toLowerCase().replace(/^np\./, '').replaceAll('_', '');
  for (const item of [...contract.runtimeExports, ...contract.supportedArrayMembers]) {
    const record = records.find(r => r.api === item.compatibilityRecord);
    if (normalize(item.name) === normalize(key) || normalize(record?.numpy) === normalize(key)) {
      console.log(`${record?.numpy ?? 'ndarx'} → ${item.name}\n  ${item.scope ?? record.scope}\n  docs/api-reference.md`);
      return true;
    }
  }
}
module.exports = { examples, lookup };
