import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createLayoutCaseLayers, DEFAULT_LAYOUT_CASE_IDS, LAYOUT_CASES,
  LAYOUT_CONTRACT_VERSION, LAYOUT_FIXTURE_ID, layoutLogicalValue,
} from './layout-cases.mjs';

const product = (shape) => shape.reduce((a, b) => a * b, 1);
const stridesFor = (shape) => shape.map((_, index) => product(shape.slice(index + 1)));
class FakeArray {
  constructor(data, shape, strides = stridesFor(shape), offset = 0) {
    this.data = data; this.shape = [...shape]; this.strides = [...strides]; this.offset = offset;
    this.dtype = 'float64'; this.size = product(shape);
  }
  get isCContiguous() { return this.strides.every((stride, index) => stride === stridesFor(this.shape)[index]); }
  get isFContiguous() { return this.strides.every((stride, index) => stride === product(this.shape.slice(0, index))); }
  item(indices) { return this.data[this.offset + indices.reduce((sum, index, axis) => sum + index * this.strides[axis], 0)]; }
  toF64Array() {
    return Float64Array.from({ length: this.size }, (_, index) => {
      const coordinates = this.shape.map((dimension, axis) => Math.floor(index / product(this.shape.slice(axis + 1))) % dimension);
      return this.item(coordinates);
    });
  }
  sharesMemory(other) { return this.data.buffer === other.data.buffer; }
  copy() { return new FakeArray(this.toF64Array(), this.shape); }
  getItem(index) {
    const axes = index.split(',');
    const [start, stop, step] = axes.pop().split(':').map(Number);
    assert.deepEqual(axes, Array(this.shape.length - 1).fill(':'));
    return this.sliceAxis(axes.length, start, stop, step);
  }
  sliceAxis(axis, start, stop, step) {
    const shape = [...this.shape], strides = [...this.strides];
    shape[axis] = Math.ceil((stop - start) / step); strides[axis] *= step;
    return new FakeArray(this.data, shape, strides, this.offset + start * this.strides[axis]);
  }
  transposeAxes(axes) { return new FakeArray(this.data, axes.map((axis) => this.shape[axis]), axes.map((axis) => this.strides[axis]), this.offset); }
  get T() { return this.transposeAxes(this.shape.map((_, i) => this.shape.length - 1 - i)); }
}

function runtime() {
  const backing = [];
  const fromFloat64Array = (data, shape) => {
    const array = new FakeArray(data.slice(), shape); backing.push(array); return array;
  };
  const add = (a, b) => {
    const left = a.toF64Array(), right = b.toF64Array();
    return new FakeArray(left.map((value, index) => value + right[index]), a.shape);
  };
  const matmul = (a, b) => {
    const m = a.shape.at(-2), k = a.shape.at(-1), n = b.shape.at(-1);
    const batches = a.shape.length === 3 ? a.shape[0] : 1;
    const shape = [...a.shape.slice(0, -2), m, n], data = new Float64Array(product(shape));
    for (let batch = 0; batch < batches; batch += 1) for (let row = 0; row < m; row += 1) {
      for (let col = 0; col < n; col += 1) for (let inner = 0; inner < k; inner += 1) {
        const prefix = a.shape.length === 3 ? [batch] : [];
        data[(batch * m + row) * n + col] += a.item([...prefix, row, inner]) * b.item([...prefix, inner, col]);
      }
    }
    return new FakeArray(data, shape);
  };
  return {
    backing,
    stable: { fromFloat64Array, add: (a, b) => add(a, b), matmul: (a, b) => matmul(a, b) },
    experimental: { fromFloat64Array, add: (a, b) => add(a, b), matmul: (a, b) => matmul(a, b) },
    raw: { add, matmul },
  };
}
const find = (operation, shape, layout) => LAYOUT_CASES.find((entry) => entry.operation === operation
  && entry.aShape.join('x') === shape && entry.layout === layout);

test('catalog and localized defaults are immutable, complete, bounded and deterministic', () => {
  assert.equal(LAYOUT_FIXTURE_ID, 'ndarx-layout-fixtures-v1');
  assert.equal(LAYOUT_CONTRACT_VERSION, 1);
  assert.equal(LAYOUT_CASES.length, 90);
  assert.equal(new Set(LAYOUT_CASES.map((entry) => entry.id)).size, 90);
  assert.equal(DEFAULT_LAYOUT_CASE_IDS.length, 16);
  assert.equal(new Set(DEFAULT_LAYOUT_CASE_IDS).size, 16);
  assert.ok(DEFAULT_LAYOUT_CASE_IDS.every((id) => LAYOUT_CASES.some((entry) => entry.id === id)));
  assert.ok(Object.isFrozen(LAYOUT_CASES) && Object.isFrozen(DEFAULT_LAYOUT_CASE_IDS));
  for (const entry of LAYOUT_CASES) {
    assert.ok(Object.isFrozen(entry) && Object.isFrozen(entry.aShape) && Object.isFrozen(entry.outputShape));
    assert.equal(entry.outputPayloadBytes, product(entry.outputShape) * 8);
    assert.ok(entry.outputPayloadBytes <= 1000001 * 8);
  }
  for (const operation of ['add', 'copy']) for (const size of [999, 1000, 1001, 99999, 100000, 100001, 999999, 1000000, 1000001]) {
    assert.deepEqual(LAYOUT_CASES.filter((entry) => entry.operation === operation && entry.aShape.join('x') === `${size}`)
      .map((entry) => entry.layout), ['contiguous', 'stride2', 'reverse2']);
  }
  const api = runtime();
  assert.throws(() => createLayoutCaseLayers({ ...LAYOUT_CASES[0], aShape: [Number.MAX_SAFE_INTEGER] }, api), /immutable catalog/);
  assert.throws(() => createLayoutCaseLayers({ id: 'unknown' }, api), /unknown layout case/);
  assert.equal(api.backing.length, 0);
});

test('every layout preserves exact logical values, stride geometry, sentinels and independent outputs', () => {
  const selected = LAYOUT_CASES.filter((entry) => (entry.operation !== 'matmul'
    && (entry.aShape.join('x') === '999' || entry.aShape.join('x') === '64x64'))
    || (entry.operation === 'matmul' && entry.aShape.join('x') === '2x2x3'));
  for (const spec of selected) {
    const fixture = createLayoutCaseLayers(spec, runtime());
    assert.equal(fixture.metadata.outputPayloadBytes, spec.outputPayloadBytes);
    assert.ok(fixture.metadata.fixturePayloadBytes >= product(spec.aShape) * 16);
    for (const layer of fixture.layers) layer.validatePair(layer.run(), layer.run());
    fixture.validateInputs();
  }
});

test('stable support is explicit and identical copy/function seams are not measured twice', () => {
  for (const operation of ['add', 'copy', 'matmul']) for (const layout of ['contiguous', 'stride2', 'reverse2', 'transpose']) {
    const spec = find(operation, operation === 'matmul' ? '2x2x3' : '64x64', layout);
    const fixture = createLayoutCaseLayers(spec, runtime());
    const supported = operation !== 'matmul' || layout === 'contiguous';
    assert.equal(fixture.layers.some((layer) => layer.name === 'stable'), supported);
    assert.equal(fixture.unsupported.length, supported ? 0 : 1);
    assert.equal(fixture.aliases.length, operation === 'copy' ? 1 : 0);
    if (operation === 'copy') assert.deepEqual(fixture.aliases[0], {
      name: 'experimental', target: 'raw', reason: 'identical shared backend array.copy method',
    });
  }
  const generic = createLayoutCaseLayers(find('matmul', '2x16x32', 'contiguous'), runtime());
  assert.deepEqual(generic.unsupported, []);
  assert.deepEqual(createLayoutCaseLayers(find('matmul', '64x64', 'transpose'), runtime()).unsupported, []);
  const api = runtime(); api.experimental.add = api.raw.add;
  const same = createLayoutCaseLayers(find('add', '999', 'contiguous'), api);
  assert.deepEqual(same.layers.map((layer) => layer.name), ['stable', 'raw']);
  assert.equal(same.aliases[0].target, 'raw');
});

test('nonuniform dyadic data distinguishes operand, row, column and batch order', () => {
  assert.equal(layoutLogicalValue(0), -125 / 16);
  assert.equal(layoutLogicalValue(0, 1), -114 / 32);
  assert.notEqual(layoutLogicalValue(0), layoutLogicalValue(1));
  const fixture = createLayoutCaseLayers(find('matmul', '2x2x3', 'transpose'), runtime());
  const output = fixture.layers[0].run();
  assert.deepEqual(Array.from(output.toF64Array()), [
    ( -125 * -114 - 108 * -56 - 91 * 2) / 512,
    ( -125 * -85 - 108 * -27 - 91 * 31) / 512,
    ( -74 * -114 - 57 * -56 - 40 * 2) / 512,
    ( -74 * -85 - 57 * -27 - 40 * 31) / 512,
    ( -23 * 60 - 6 * 118 + 11 * -75) / 512,
    ( -23 * 89 - 6 * -104 + 11 * -46) / 512,
    (28 * 60 + 45 * 118 + 62 * -75) / 512,
    (28 * 89 + 45 * -104 + 62 * -46) / 512,
  ]);
});

test('complete validation rejects partial/no-op writes and corruption outside the logical view', () => {
  const api = runtime(), fixture = createLayoutCaseLayers(find('add', '999', 'stride2'), api);
  const layer = fixture.layers.find((entry) => entry.name === 'raw');
  const out = layer.run(); out.data[out.data.length - 1] += 1;
  assert.throws(() => layer.validate(out), /output: value at 998/);
  api.raw.add = (a) => a;
  assert.throws(() => layer.validate(layer.run()), /output must be C contiguous|output aliases/);
  api.backing[0].data[0] = 0;
  assert.throws(() => fixture.validateInputs(), /backing\/sentinel/);
});

test('unchanged metadata and independently live output ownership are required', () => {
  const api = runtime(), fixture = createLayoutCaseLayers(find('copy', '999', 'contiguous'), api);
  const layer = fixture.layers.find((entry) => entry.name === 'raw');
  const first = layer.run();
  assert.throws(() => layer.validatePair(first, first), /reuse object/);
  const aliased = new FakeArray(first.data, first.shape);
  assert.throws(() => layer.validatePair(first, aliased), /independently live outputs alias/);
  api.backing.at(-1).strides[0] = 2;
  assert.throws(() => fixture.validateInputs(), /metadata changed/);
});

test('input constructors cannot conceal caller-owned JS aliases or materialize requested views', () => {
  const api = runtime();
  api.experimental.fromFloat64Array = (data, shape) => new FakeArray(data, shape);
  assert.throws(() => createLayoutCaseLayers(find('add', '999', 'stride2'), api), /constructor aliases JS storage/);
  const materialized = runtime();
  materialized.experimental.fromFloat64Array = (data, shape) => {
    const array = new FakeArray(data.slice(), shape);
    array.sliceAxis = (...args) => FakeArray.prototype.sliceAxis.apply(array, args).copy();
    return array;
  };
  assert.throws(() => createLayoutCaseLayers(find('copy', '999', 'reverse2'), materialized), /must be a view/);
  const wrongOuterStride = runtime();
  wrongOuterStride.experimental.fromFloat64Array = (data, shape) => {
    const array = new FakeArray(data.slice(), shape);
    array.sliceAxis = (...args) => {
      const view = FakeArray.prototype.sliceAxis.apply(array, args);
      view.strides[0] += 2;
      return view;
    };
    return array;
  };
  assert.throws(() => createLayoutCaseLayers(find('copy', '64x64', 'stride2'), wrongOuterStride), /exact element strides/);
});

test('requested layers omit unused construction and work but resolve copy aliases to one canonical seam', () => {
  const unused = new Proxy({}, { get() { throw new Error('unused API accessed'); } });
  const api = runtime();
  for (const requestedLayers of [['raw'], ['experimental'], ['experimental', 'raw']]) {
    const fixture = createLayoutCaseLayers(find('copy', '999', 'contiguous'), { ...api, stable: unused, requestedLayers });
    assert.deepEqual(fixture.layers.map((entry) => entry.name), ['raw']);
    assert.equal(fixture.aliases.length, requestedLayers.includes('experimental') ? 1 : 0);
    assert.deepEqual(fixture.metadata.inputs.map((entry) => entry.owner), ['experimental/raw']);
    fixture.layers[0].validatePair(fixture.layers[0].run(), fixture.layers[0].run());
  }
  const stableOnly = createLayoutCaseLayers(find('copy', '999', 'contiguous'), {
    ...api, experimental: unused, raw: unused, requestedLayers: ['stable'],
  });
  assert.deepEqual(stableOnly.layers.map((entry) => entry.name), ['stable']);
  assert.deepEqual(stableOnly.metadata.inputs.map((entry) => entry.owner), ['stable']);
  stableOnly.layers[0].validatePair(stableOnly.layers[0].run(), stableOnly.layers[0].run());
  const unsupported = createLayoutCaseLayers(find('matmul', '64x64', 'reverse2'), {
    stable: unused, experimental: unused, raw: unused, requestedLayers: ['stable'],
  });
  assert.equal(unsupported.layers.length, 0);
  assert.equal(unsupported.unsupported.length, 1);
  assert.equal(unsupported.metadata.fixturePayloadBytes, 0);
  for (const requestedLayers of [[], ['invalid'], ['raw', 'raw'], 'raw']) {
    assert.throws(() => createLayoutCaseLayers(LAYOUT_CASES[0], { ...api, requestedLayers }), /invalid requested layers/);
  }
});
