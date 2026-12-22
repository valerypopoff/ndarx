"""Seeded NumPy differential check for the supported array workflows."""
import json
import os
from pathlib import Path
import subprocess
import warnings

import numpy as np


NODE = """
const n = require('ndarx');
require('node:assert/strict').equal(n.tier, process.env.NDARX_EXPECT_TIER);
const out = [];
function emit(a) {
  out.push(typeof a === 'number' ? [[], [a]] : [a.shape, Array.from(n.toTypedArray(a))]);
}
for (const {rows, ids, q} of JSON.parse(require('node:fs').readFileSync(0,'utf8'))) {
  const matrix = rows.map(row => row.map(x => x === null ? NaN : x));
  const x = n.array(matrix);
  const f = n.array(matrix, 'float32');
  const labels = n.array(Int32Array.from(ids));
  const mask = n.isfinite(x);
  emit(f);
  emit(mask);
  emit(labels.booleanMask(n.all(mask, {axis:1})));
  const where = n.argwhere(mask);
  emit(where);
  emit(where.getItem('::-1,1'));
  emit(where.getItem([[0,-1],[1,0]]));
  emit(labels.getItem('1::2'));
  const order = n.argsort(labels).getItem(':3');
  emit(n.take(labels, order, 0));
  emit(n.flatnonzero(mask));
  n.nonzero(mask).forEach(emit);
  emit(n.transpose(n.expandDims(f, 1), [2,0,1]));
  emit(n.squeeze(n.expandDims(f.T, [0,-1])));
  emit(n.swapaxes(x, -1, 0));
  for (const axis of [0, 1]) {
    emit(n.sort(f, {axis}));
    emit(n.sort(x.T, {axis}));
    emit(n.nanquantile(x, q, {axis, keepdims:true}));
    emit(n.quantile(x, q, {axis}));
  }
  emit(n.sort(labels, {descending:true}));
  emit(n.nanquantile(x, q[1]));
}
console.log(JSON.stringify(out));
"""


def generate():
    rng = np.random.default_rng(78543)
    packets, results = [], []

    def emit(values):
        a = np.asarray(values)
        results.append((list(a.shape), a.ravel()))

    for i in range(24):
        shape = (int(rng.integers(2, 21)), int(rng.integers(2, 12)))
        x = rng.normal(size=shape)
        x[rng.random(shape) < .2] = np.nan
        if i % 3 == 0:
            x[:, -1] = np.nan
        ids = rng.integers(-(2**31), 2**31, size=shape[0], dtype=np.int32)
        q = [0., float(rng.random()), 1/3, .5, .99, 1.]
        packets.append(dict(rows=[[None if np.isnan(v) else v for v in row] for row in x],
                            ids=ids.tolist(), q=q))
        f = x.astype(np.float32)
        mask = np.isfinite(x)
        emit(f)
        emit(mask)
        emit(ids[mask.all(axis=1)])
        coords = np.argwhere(mask)
        emit(coords)
        emit(coords[::-1, 1])
        emit(coords[[0, -1], [1, 0]])
        emit(ids[1::2])
        emit(ids[np.argsort(ids, stable=True)[:3]])
        emit(np.flatnonzero(mask))
        for v in np.nonzero(mask):
            emit(v)
        emit(np.transpose(np.expand_dims(f, 1), [2, 0, 1]))
        emit(np.squeeze(np.expand_dims(f.T, (0, -1))))
        emit(np.swapaxes(x, -1, 0))
        for axis in [0, 1]:
            emit(np.sort(f, axis=axis, stable=True))
            emit(np.sort(x.T, axis=axis, stable=True))
            emit(np.nanquantile(x, q, axis=axis, keepdims=True))
            emit(np.quantile(x, q, axis=axis))
        emit(np.sort(ids)[::-1])
        emit(np.nanquantile(x, q[1]))
    return packets, results


if __name__ == '__main__':
    with warnings.catch_warnings():
        warnings.filterwarnings('ignore', message='All-NaN slice encountered')
        inputs, expected = generate()
    for backend in ['native', 'wasm']:
        results = json.loads(subprocess.check_output(
            ['node', '-e', NODE], input=json.dumps(inputs, allow_nan=False), text=True,
            cwd=Path(__file__).resolve().parents[2], timeout=60,
            env=dict(os.environ, NDARX_EXPECT_TIER=backend, NDARX_FORCE_WASM=str(int(backend == 'wasm')))))
        assert len(results) == len(expected)
        for idx, ((shape, values), (dims, reference)) in enumerate(zip(results, expected)):
            assert shape == dims, (idx, shape, dims)
            tol = 1e-13 if reference.dtype == np.float64 else 0
            np.testing.assert_allclose(np.asarray(values, dtype=float), reference,
                                       rtol=tol, atol=tol, equal_nan=True, err_msg=f'case {idx}')
        print(f'{backend} passed {len(results)} comparisons against NumPy {np.__version__}')
