"""Compare the built Node checkout with NumPy for grouped axes and paired reads."""
import json
import os
from pathlib import Path
import subprocess
import warnings

import numpy as np


ROOT = Path(__file__).resolve().parents[2]
NODE = """
const n = require('ndarx');
const assert = require('node:assert/strict');
assert.equal(n.tier, process.env.NDARX_EXPECT_TIER);
const results = [];
for (const { dtype, data, shape, view, tests } of JSON.parse(require('node:fs').readFileSync(0, 'utf8'))) {
  const Type = dtype === 'float32' ? Float32Array : Float64Array;
  const a = n.array(Type.from(data, x => x === null ? NaN : x), shape);
  const x = view === 'transpose' ? a.T : view === 'reverse' ? a.getItem('::-1,...') : a;
  for (const [op, options] of tests) {
    const y = op === 'getItem' ? x.getItem(options) : n[op](x, options);
    assert.equal(y.dtype, dtype);
    results.push([y.shape, y.tolist()]);
  }
}
console.log(JSON.stringify(results));
"""


def cases():
    rng = np.random.default_rng(8921)
    ops = dict(sum=np.sum, prod=np.prod, min=np.min, max=np.max, mean=np.mean,
               std=np.std, variance=np.var, nansum=np.nansum, nanmin=np.nanmin,
               nanmax=np.nanmax, nanmean=np.nanmean, nanvar=np.nanvar,
               nanstd=np.nanstd, norm=np.linalg.vector_norm,
               rms=lambda a, **kw: np.sqrt(np.mean(np.square(a), **kw)))
    inputs, expected = [], []
    for dtype in (np.float32, np.float64):
        for view in ('plain', 'reverse', 'transpose'):
            for shape in ((3, 4), (2, 3, 5)):
                data = rng.uniform(-2, 2, shape).astype(dtype)
                tests = []
                if data.ndim == 3:
                    data[0, 0, 1] = np.nan
                x = dict(plain=data, reverse=data[::-1], transpose=data.T)[view]
                inputs.append(dict(dtype=str(x.dtype), shape=shape, view=view, tests=tests,
                                   data=[None if np.isnan(v) else float(v) for v in data.flat]))
                if x.ndim == 2:
                    for rows, cols in (([1, -1, 0], [-1, 0, -1]), ([0], [1, -2]), ([-1, 0], [1])):
                        tests.append(('getItem', [rows, cols]))
                        expected.append(x[rows, cols])
                axes = [(0, 1)] if x.ndim == 2 else [(0, 1), (-1, 0), (1, 2), (2, 0, 1)]
                for axis in axes:
                    for keepdims in (True, False):
                        for name, fn in ops.items():
                            options = dict(axis=axis, keepdims=keepdims)
                            if name in ('std', 'variance', 'nanstd', 'nanvar'):
                                options['ddof'] = 1
                            tests.append((name, options))
                            expected.append(fn(x, **options))
    return inputs, expected


def main():
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', RuntimeWarning)
        inputs, expected = cases()
    for tier in ('native', 'wasm'):
        output = subprocess.check_output(
            ['node', '-e', NODE], cwd=ROOT, text=True, timeout=60,
            input=json.dumps(inputs, allow_nan=False),
            env=dict(os.environ, NDARX_EXPECT_TIER=tier, NDARX_FORCE_WASM='1' if tier == 'wasm' else '0'))
        actual = json.loads(output)
        assert len(actual) == len(expected)
        for index, ((shape, values), want) in enumerate(zip(actual, expected)):
            assert tuple(shape) == want.shape, (index, shape, want.shape)
            tol = 2e-6 if want.dtype == np.float32 else 1e-12
            np.testing.assert_allclose(np.asarray(values, dtype=float), want, rtol=tol, atol=tol,
                                       equal_nan=True, err_msg=f'{tier} case {index}')
        print(f'{tier} passed {len(actual)} NumPy {np.__version__} comparisons')


if __name__ == '__main__':
    main()
