// Run in a fresh process on an ordinary or instrumented native package.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate as turn } from 'node:timers/promises';
import { currentPlatformTarget, nativeBinaryName } from '../../scripts/package-contract.mjs';
import { readNativeMemorySnapshot } from './native-memory-soak.mjs';

const root = resolve(process.argv[2] ?? resolve(import.meta.dirname, '../..'));
const require = createRequire(import.meta.url);
const raw = require(resolve(root, nativeBinaryName(currentPlatformTarget())));
const ledger = typeof raw.__ndarxNativeMemorySnapshot === 'function';
assert.equal(typeof globalThis.gc, 'function', 'requires node --expose-gc');
const bytes = 9 * 1024 ** 2;
const count = bytes / 8;
let checks = 0;
function check(wrappers, backings, capacity = backings * bytes) {
  checks++;
  if (!ledger) return;
  const s = readNativeMemorySnapshot(raw);
  assert.equal(s.liveWrappers, wrappers);
  assert.equal(s.liveBackings, backings);
  assert.equal(s.liveBytes, capacity);
}
async function collect() {
  for (let i = 0; i < 3; i++) {
    globalThis.gc();
    await turn();
  }
}
async function clean() {
  await collect();
  check(0, 0);
}

async function viewLifetime(Type) {
  const size = bytes / Type.BYTES_PER_ELEMENT;
  const input = new Type(size).fill(2);
  const shape = [size / 8, 8];
  let base = raw['from' + Type.name](input, shape);
  input[0] = 99;
  const originalView = base.T;
  let copy = base.copy();
  const view = copy.T;
  const sibling = copy.copy();
  assert.equal(copy.isView, false);
  assert.notEqual(base.bufferPtr(), copy.bufferPtr());
  assert.equal(copy.bufferPtr(), view.bufferPtr());
  assert.ok(!copy.sharesMemory(base) && !base.mayShareMemory(copy));
  assert.ok(view.sharesMemory(copy));
  check(5, 1);
  assert.throws(() => copy.setItemScalar([shape[0], 0], 9));
  assert.throws(() => raw.addInto(base, base, view));
  check(5, 1);
  const exported = copy.toF64TypedArray();
  exported[0] = 18;
  assert.equal(base.item([0, 0]), 2);
  assert.equal(copy.item([0, 0]), 2);
  originalView.setItemScalar([1, 0], 11);
  assert.equal(base.item([0, 1]), 11);
  assert.equal(copy.item([0, 1]), 2);
  check(5, 2);
  const weakBase = new WeakRef(base);
  const weakCopy = new WeakRef(copy);
  base = copy = null;
  await turn();
  await collect();
  assert.equal(weakBase.deref(), undefined);
  assert.equal(weakCopy.deref(), undefined);
  check(3, 2);
  view.setItemPaired2d([0, 1], [0, 1], [5, 6]);
  assert.equal(view.item([1, 1]), 6);
  assert.equal(sibling.item([1, 1]), 2);
  check(3, 3);
  sibling.setItemScalar([0, 0], 19);
  assert.equal(view.item([0, 0]), 5);
  assert.equal(originalView.item([0, 0]), 2);
  assert.equal(exported[0], 18);
  check(3, 3);
}

function assignments() {
  const a = raw.full([count], 3);
  const b = a.copy();
  const c = a.copy();
  const d = a.copy();
  const mask = raw.full([count], 1, 'bool');
  const source = b.sliceAxis(0, 0, 3, 1);
  check(6, 2, bytes + count);
  a.setSliceScalar('1:4', 9);
  b.setSliceArray('1:4', a.sliceAxis(0, 0, 3, 1));
  assert.equal(source.item([2]), 9);
  b.setSliceArray('2:5', source);
  assert.deepEqual([1, 2, 3, 4].map(i => b.item([i])), [3, 3, 3, 9]);
  c.setBooleanMaskScalar(mask, 7);
  assert.equal(c.item([count - 1]), 7);
  assert.equal(d.item([count - 1]), 3);
  assert.equal(a.item([1]), 9);
  assert.equal(d.item([1]), 3);
  assert.equal(mask.item([0]), 1);
  if (ledger) assert.equal(readNativeMemorySnapshot(raw).liveBackings, 5);
}

function rejectedAndEmptyWrites() {
  const shape = [count / 8, 8];
  const a = raw.full(shape, 3);
  const b = a.copy();
  const empty = b.sliceAxis(0, 0, 0, 1);
  const mask = raw.full([16], 1, 'bool');
  mask.setSliceScalar('::2', 0);
  const none = mask.sliceAxis(0, 0, 16, 2);
  const before = ledger && readNativeMemorySnapshot(raw).backingRegistrations;
  assert.throws(() => b.setItemPaired2d([0, shape[0]], [0, 1], [11, 12]), /bounds/);
  assert.throws(() => b.setItemPaired2d([0, 1], [1, 1.5], [11, 12]));
  assert.equal(b.item([0, 0]), 3);
  assert.equal(b.item([0, 1]), 3);
  b.setSliceScalar('0:0,:', 5);
  b.setSliceArray('0:0,:', empty);
  b.setBooleanMaskScalar(none, 5);
  empty.addScalarInPlace(1);
  empty.addInPlace(empty);
  raw.negativeInto(empty, empty);
  raw.addInto(empty, empty, empty);
  assert.equal(b.item([0, 0]), 3);
  if (ledger) assert.equal(readNativeMemorySnapshot(raw).backingRegistrations, before);
  b.setItemPaired2d([-1, -1], [-1, -1], [6, 9]);
  assert.equal(b.item([shape[0] - 1, 7]), 9);
  assert.equal(a.item([shape[0] - 1, 7]), 3);
  if (ledger) assert.equal(readNativeMemorySnapshot(raw).backingRegistrations, before + 1);
}

function fftOffsets() {
  const base = raw.full([count], 7);
  const copy = base.copy();
  const real = copy.sliceAxis(0, 2, 6, 1);
  const imag = copy.sliceAxis(0, 6, 10, 1);
  const input = raw.full([4], 1);
  assert.throws(() => raw.kernelFftRealInto(input, real, real), /overlap/);
  raw.kernelFftRealInto(input, real, imag);
  assert.deepEqual(Array.from({ length: 11 }, (_, i) => copy.item([i])),
    [7, 7, 4, 0, 0, 0, 0, 0, 0, 0, 7]);
  assert.equal(base.item([2]), 7);
}

function mutations() {
  const operations = [];
  for (const [op, expected] of [['add', 8], ['subtract', 0], ['multiply', 16], ['divide', 1]]) {
    operations.push([(x, y) => y[op + 'InPlace'](x), expected]);
    operations.push([(_, y) => y[op + 'ScalarInPlace'](4), expected]);
    operations.push([(x, y) => raw[op + 'Into'](x, x, y), expected]);
  }
  for (const [op, expected] of [['negative', -4], ['abs', 4], ['sqrt', 2],
    ['exp', Math.exp(4)], ['log', Math.log(4)]]) {
    operations.push([(x, y) => raw[op + 'Into'](x, y), expected]);
  }
  operations.push([(x, y) => assert.equal(x.cumsumInto(y), true), 8]);
  operations.push([(x, y) => assert.equal(x.cumprodInto(y), true), 16]);
  operations.push([(x, y) => raw.addInto(x, y, y), 8]);
  for (const [apply, expected] of operations) {
    const x = raw.full([count], 4);
    const y = x.copy();
    const before = ledger && readNativeMemorySnapshot(raw).backingRegistrations;
    apply(x, y);
    assert.ok(Math.abs(y.item([1]) - expected) < 1e-10);
    assert.equal(x.item([1]), 4);
    if (ledger) assert.equal(readNativeMemorySnapshot(raw).backingRegistrations, before + 1);
  }
}

function fftPair() {
  // Two physically shared, logically disjoint outputs plus a retained sibling.
  const n = 2 ** 20 + 1;
  const x = raw.zeros([n]);
  const y = x.copy();
  const z = x.copy();
  const real = raw.zeros([2 ** 21]);
  real.setItemScalar([1], 1);
  raw.kernelRfftInto(real, x, y);
  assert.equal(x.item([0]), 1);
  assert.ok(Math.abs(y.item([2 ** 19]) + 1) < 1e-12);
  assert.equal(z.item([0]), 0);
  check(4, 4, 3 * n * 8 + 2 ** 21 * 8);
}

for (const Type of [Float64Array, Float32Array]) {
  await viewLifetime(Type);
  await clean();
}
for (const run of [assignments, rejectedAndEmptyWrites, mutations, fftPair, fftOffsets]) {
  run();
  await clean();
}
console.log(JSON.stringify({ node: process.version, ledger, checks, root }));
