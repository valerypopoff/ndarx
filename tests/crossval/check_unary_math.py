"""Compare built Node adapters to NumPy without rounding through JSON."""
import json
import os
from pathlib import Path
import subprocess

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OPS = "log2 log10 log1p expm1 sin cos tan floor ceil trunc round".split()
NODE = """
const fs = require('node:fs');
const np = require('./dist/index.js');
const bits = process.argv[1];
const bytes = fs.readFileSync(0);
const T = bits === '32' ? Float32Array : Float64Array;
const data = new T(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const assert = require('node:assert/strict');
for (const width of [1, 3, 8, data.length]) {
  const r = np.nanToNumWithCounts(data, width, {nan: -0, posinf: 0.1, neginf: -16});
  assert.deepEqual([r.nanCount, r.posinfCount, r.neginfCount, r.infiniteRows],
    JSON.parse(process.argv[2])[width]);
  process.stdout.write(Buffer.from(r.values.buffer));
}
const input = np['fromFloat' + bits + 'Array'](data, [data.length]);
for (const name of process.argv.slice(3)) {
  const result = np.toTypedArray(np[name](input));
  if (!(result instanceof T)) throw Error(name + ' widened');
  process.stdout.write(Buffer.from(result.buffer, result.byteOffset, result.byteLength));
}
for (const result of [np.nanToNum(input), np.nanToNum(input, {nan: -0, posinf: 0.1, neginf: -16})]) {
  const data = np.toTypedArray(result);
  if (!(data instanceof T)) throw Error('nanToNum widened');
  process.stdout.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
}
const ones = np.ones(input.shape, input.dtype);
for (const name of ['isinf', 'isposinf', 'isneginf']) {
  const data = np.toTypedArray(np.where(np[name](input), ones, 0));
  process.stdout.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
}
"""


def check(dtype, wasm):
    rng = np.random.default_rng(231)
    info = np.finfo(dtype)
    edges = [-np.inf, -info.max, -2.5, -1.5, -1, -.5, -info.smallest_subnormal,
             -0., 0., info.smallest_subnormal, info.tiny, .5, 1, 1.5, 2.5,
             np.pi / 2, np.pi, 90, 710, 8192, 8193, info.max, np.inf, np.nan]
    x = np.concatenate([edges, rng.uniform(-8192, 8192, 4096),
                        rng.uniform(-1, 1, 4096), np.exp2(rng.uniform(
                            info.minexp, info.maxexp - 1, 4096))]).astype(dtype)
    counts = {width: [int(np.isnan(x).sum()), int(np.isposinf(x).sum()),
                      int(np.isneginf(x).sum()), int(np.isinf(x.reshape(-1, width)).any(axis=1).sum())]
              for width in (1, 3, 8, len(x))}
    result = subprocess.run(
        ["node", "-e", NODE, str(info.bits), json.dumps(counts), *OPS], cwd=ROOT,
        input=x.tobytes(), stdout=subprocess.PIPE, check=True,
        env=dict(os.environ, NDARX_FORCE_WASM=str(wasm)))
    all_values = np.frombuffer(result.stdout, dtype).reshape(len(OPS) + 5 + len(counts), len(x))
    repaired = np.nan_to_num(x, nan=-0., posinf=0.1, neginf=-16)
    for values in all_values[:len(counts)]:
        np.testing.assert_array_equal(values.view(np.uint8), repaired.view(np.uint8))
    outputs = all_values[len(counts):]
    for name, actual in zip(OPS, outputs):
        with np.errstate(all="ignore"):
            ref = getattr(np, name)(x)
        exact = name in ("floor", "ceil", "trunc", "round")
        np.testing.assert_allclose(actual, ref, rtol=0 if exact else 8 * info.eps,
                                   atol=0, err_msg=name)
        zeros = ref == 0
        np.testing.assert_array_equal(np.signbit(actual[zeros]), np.signbit(ref[zeros]))
    references = [np.nan_to_num(x), np.nan_to_num(x, nan=-0., posinf=0.1, neginf=-16),
                  np.isinf(x), np.isposinf(x), np.isneginf(x)]
    for actual, ref in zip(outputs[len(OPS):], references):
        # Compare raw bits, including the sign of zeros and all subnormals.
        np.testing.assert_array_equal(actual.view(np.uint8), ref.astype(dtype).view(np.uint8))
    print("wasm" if wasm else "native", dtype.__name__, all_values.size, "values passed")


if __name__ == "__main__":
    print("NumPy", np.__version__)
    for backend in (0, 1):
        for precision in (np.float32, np.float64):
            check(precision, backend)
