// Uses the optional peers installed in this directory and the fixture Python.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { createRequire } from 'node:module';
import * as codec from 'numpy-ts';
import { numpyFiles } from '../../examples/numpy-files.mjs';

const np = createRequire(new URL('../../package.json', import.meta.url))('ndarx');
const { read, write } = numpyFiles(codec);
function save(expression) {
  return execFileSync('python', ['-c',
    'import numpy as np, sys, io\nb=io.BytesIO()\nnp.save(b, ' + expression +
    ', allow_pickle=False)\nsys.stdout.buffer.write(b.getvalue())']);
}

for (const dtype of ['float32', 'float64']) {
  test(dtype + ' preserves input isolation, shape, dtype and signed zero through Python', () => {
    const bytes = save(`np.array([[1/3, -0., np.inf], [np.nan, -3.5, -np.inf]], dtype="${dtype}")`);
    const offset = Buffer.alloc(bytes.length + 2);
    bytes.copy(offset, 1);
    const a = read(bytes);
    const b = read(offset.subarray(1, -1));
    bytes.fill(0);
    offset.fill(0);
    assert.equal(a.dtype, dtype);
    assert.deepEqual(np.toTypedArray(a), np.toTypedArray(b));
    const exported = write(b.T);
    execFileSync('python', ['-c', `
import numpy as np, sys, io
a = np.load(io.BytesIO(sys.stdin.buffer.read()), allow_pickle=False)
expected = np.array([[1/3, -0., np.inf], [np.nan, -3.5, -np.inf]], dtype="${dtype}").T
assert a.dtype == expected.dtype and a.shape == (3, 2)
assert np.array_equal(a, expected, equal_nan=True) and np.signbit(a[1, 0])
`], { input: exported });
    exported.fill(0);
    assert.equal(b.item([0, 1]), -0);
    for (const shape of [[], [0, 3], [1], [2, 3, 4]]) {
      const count = shape.reduce((n, d) => n * d, 1);
      const original = dtype === 'float32'
        ? np.fromFloat32Array(new Float32Array(count).fill(1), shape)
        : np.fromFloat64Array(new Float64Array(count).fill(1), shape);
      const result = read(write(original));
      assert.deepEqual(result.shape, shape);
      assert.equal(result.dtype, dtype);
      assert.ok(np.toTypedArray(result).every(x => x === 1));
    }
  });
}

test('reject unsupported formats, sizes, partial and extra data', () => {
  const valid = write(np.array([1, 2]));
  assert.throws(() => read(valid.subarray(0, -1)), /payload/);
  assert.throws(() => read(Buffer.concat([valid, Buffer.of(0)])), /payload/);
  assert.throws(() => read(valid.subarray(0, 10)));
  assert.throws(() => read(save('np.asfortranarray(np.eye(3))')), /C-order/);
  assert.throws(() => read(save('np.arange(2, dtype=">f8")')), /little-endian/);
  assert.throws(() => read(save('np.arange(2, dtype="int32")')), /Float32 or Float64/);
  assert.throws(() => write(np.zeros([2], 'int32')), /Float32 or Float64/);
  assert.throws(() => read(new Uint8Array(new SharedArrayBuffer(1))), /non-shared/);
  assert.deepEqual(read(valid).tolist(), [1, 2]);
});
