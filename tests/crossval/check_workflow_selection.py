"""Check complete application outputs, including signed zeros and stable ties."""
import os
from pathlib import Path
import subprocess

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
NODE = """
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as np from 'ndarx';
import { rankAlerts } from './examples/array-apps/alerts.mjs';
import { depthFrame } from './examples/array-apps/depth.mjs';
import { repairTelemetry } from './examples/array-apps/repair-telemetry.mjs';
assert.equal(np.tier, process.env.NDARX_FORCE_WASM === '1' ? 'wasm' : 'native');
const T = process.argv[1] === '32' ? Float32Array : Float64Array;
const bytes = readFileSync(0);
const raw = new T(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const n = raw.length / 4;
function write(values) {
  assert.ok(values instanceof T);
  process.stdout.write(Buffer.from(values.buffer, values.byteOffset, values.byteLength));
}
if (T === Float32Array) {
  const { depth, xyz } = depthFrame(raw);
  write(depth);
  write(xyz);
  const buffers = { aligned: new T(n), selected: new T(3 * n) };
  for (let i = 0; i < 2; i++) {
    const frame = depthFrame(raw, 0.8, 8, buffers);
    assert.deepEqual(frame.depth, depth);
    assert.deepEqual(frame.xyz, xyz);
  }
} else {
  write(rankAlerts(raw));
  const a = np.fromFloat64Array(raw, [n, 4]);
  const out = [new T(n), new T(n)];
  for (const reverse of [false, true]) {
    np.withFloat64Scope(s => {
      const source = s.borrow(a);
      const x = reverse ? s.slice(source, '::-1,:') : source;
      for (const dest of [undefined, out]) {
        const pair = s.readFiniteColumns(x, [[0, 1], -1], dest);
        pair.forEach(write);
      }
    });
  }
}
const repaired = repairTelemetry(np, raw, 4, new T(raw.length));
write(repaired.samples);
assert.deepEqual(Buffer.from(raw.buffer), bytes);
"""


def check(dtype, wasm):
    rng = np.random.default_rng(491)
    info = np.finfo(dtype)
    edges = np.array([-np.inf, -info.max, -info.smallest_subnormal, -0., 0.,
                      info.smallest_subnormal, .8, 1., 8., info.max, np.inf, np.nan], dtype=dtype)
    for n in (1, 127, 128, 129, 8191, 8192, 8193, 131073):
        x = rng.choice(edges, (n, 4))
        x[:, 1] = np.arange(n)
        if dtype == np.float32:
            # Trigger consecutive dense dispatch while keeping edge cases
            # on both sides of the last tile boundary.
            if n == 8193:
                x[:64] = [-0., 1., info.smallest_subnormal, .8]
                x[-1] = [info.max, -0., 8., 1.]
            keep = (np.isfinite(x).all(axis=1) & (x[:, 2] > 0) & (x[:, 2] <= 8)
                    & (x[:, 3] >= dtype(.8)) & (x[:, 3] <= 1))
            expected = [np.where(keep, x[:, 2], dtype(0)), x[keep, :3].ravel()]
        else:
            x[:, 2] = np.arange(n)  # unique timestamps make every tie observable
            x[::7, 1] = np.nan
            expected = [x[np.argsort(-x[:, 0], kind="stable")].ravel()]
            for a in (x, x[::-1]):
                first = np.where(np.isfinite(a[:, 0]), a[:, 0], a[:, 1])
                keep = np.isfinite(first) & np.isfinite(a[:, -1])
                expected.extend([first[keep], a[keep, -1]] * 2)
        expected.append(np.nan_to_num(x, posinf=16, neginf=-16).ravel())
        result = subprocess.run(
            ["node", "--input-type=module", "-e", NODE, str(info.bits)], cwd=ROOT,
            input=x.tobytes(), stdout=subprocess.PIPE, check=True,
            env=dict(os.environ, NDARX_FORCE_WASM=str(wasm)))
        actual = np.frombuffer(result.stdout, dtype)
        reference = np.concatenate(expected)
        label = f"{dtype.__name__} rows={n} wasm={wasm}"
        np.testing.assert_array_equal(actual, reference, err_msg=label)
        zeros = reference == 0
        np.testing.assert_array_equal(np.signbit(actual[zeros]), np.signbit(reference[zeros]), err_msg=label)
    print("wasm" if wasm else "native", dtype.__name__, "8 shapes passed")


if __name__ == "__main__":
    print("NumPy", np.__version__)
    for backend in (0, 1):
        for precision in (np.float32, np.float64):
            check(precision, backend)
