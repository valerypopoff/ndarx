/** Allocating, logical-value-matched layout fixtures. No measurement or backend imports. */
import assert from 'node:assert/strict';

export const LAYOUT_FIXTURE_ID = 'ndarx-layout-fixtures-v1';
export const LAYOUT_CONTRACT_VERSION = 1;
export const LAYOUT_SENTINEL = -987654.25;
const layouts = ['contiguous', 'stride2', 'reverse2', 'transpose'];
const product = (shape) => shape.reduce((a, b) => a * b, 1);
const cStrides = (shape) => shape.map((_, index) => product(shape.slice(index + 1)));
const freezeShape = (shape) => shape === null ? null : Object.freeze([...shape]);
const cases = [];
function addCase(operation, aShape, bShape, outputShape, selectedLayouts) {
  for (const layout of selectedLayouts) {
    cases.push(Object.freeze({
      id: `${operation}-${aShape.join('x')}${bShape ? `-by-${bShape.join('x')}` : ''}-${layout}`,
      operation, layout, aShape: freezeShape(aShape), bShape: freezeShape(bShape),
      outputShape: freezeShape(outputShape), outputPayloadBytes: product(outputShape) * 8,
    }));
  }
}
for (const operation of ['add', 'copy']) {
  for (const size of [999, 1000, 1001, 99999, 100000, 100001, 999999, 1000000, 1000001]) {
    addCase(operation, [size], operation === 'add' ? [size] : null, [size], layouts.slice(0, 3));
  }
  addCase(operation, [64, 64], operation === 'add' ? [64, 64] : null, [64, 64], layouts);
}
for (const [a, b, out] of [
  ...[63, 64, 65].map((n) => [[n, n], [n, n], [n, n]]),
  [[128, 32], [32, 16], [128, 16]], [[16, 32], [32, 128], [16, 128]],
  [[2, 2, 3], [2, 3, 2], [2, 2, 2]], [[2, 16, 32], [2, 32, 24], [2, 16, 24]],
]) addCase('matmul', a, b, out, layouts);
export const LAYOUT_CASES = Object.freeze(cases);
const casesById = new Map(cases.map((entry) => [entry.id, entry]));
export const DEFAULT_LAYOUT_CASE_IDS = Object.freeze(cases.filter((entry) => {
  if (entry.operation !== 'matmul') return entry.aShape.length === 1
    ? entry.aShape[0] === 1000 : entry.layout === 'transpose';
  return entry.aShape[0] === 64 || (entry.layout === 'contiguous'
    && ![63, 65].includes(entry.aShape[0]));
}).map((entry) => entry.id));

/** Small dyadic values keep all catalog Add and matmul results exactly representable. */
export const layoutLogicalValue = (index, operand = 0) => operand === 0
  ? ((index * 17 + 3) % 257 - 128) / 16
  : ((index * 29 + 11) % 251 - 125) / 32;

function physicalLayout(shape, layout) {
  const physicalShape = [...shape];
  const last = shape.length - 1;
  if (layout === 'stride2' || layout === 'reverse2') physicalShape[last] = 2 * shape[last] + 1;
  if (layout === 'transpose') [physicalShape[last - 1], physicalShape[last]] = [shape[last], shape[last - 1]];
  const physicalIndex = (index) => {
    if (layout === 'contiguous') return index;
    if (layout === 'stride2' || layout === 'reverse2') {
      const column = index % shape[last];
      return Math.floor(index / shape[last]) * physicalShape[last]
        + (layout === 'stride2' ? 1 + 2 * column : 2 * shape[last] - 1 - 2 * column);
    }
    const rows = shape[last - 1], columns = shape[last];
    const matrix = rows * columns, within = index % matrix;
    return Math.floor(index / matrix) * matrix + (within % columns) * rows + Math.floor(within / columns);
  };
  return { physicalShape, physicalIndex };
}

const snapshotMetadata = (array) => ({
  shape: [...array.shape], strides: [...array.strides], dtype: array.dtype, size: array.size,
  isCContiguous: array.isCContiguous, isFContiguous: array.isFContiguous,
});
function checkValues(array, length, expected, label) {
  const values = array.toF64Array();
  assert.equal(values.length, length, `${label}: element count`);
  for (let i = 0; i < length; i += 1) {
    const value = expected(i);
    if (values[i] !== value) assert.equal(values[i], value, `${label}: value at ${i}`);
  }
}

function createInput(api, shape, layout, operand, label) {
  const { physicalShape, physicalIndex } = physicalLayout(shape, layout);
  const backingValues = new Float64Array(product(physicalShape)).fill(LAYOUT_SENTINEL);
  for (let i = 0; i < product(shape); i += 1) backingValues[physicalIndex(i)] = layoutLogicalValue(i, operand);
  const backing = api.fromFloat64Array(backingValues, physicalShape);
  assert.deepEqual([...backing.shape], physicalShape, `${label}: physical shape`);
  assert.deepEqual([...backing.strides], cStrides(physicalShape), `${label}: physical element strides`);
  assert.equal(backing.dtype, 'float64', `${label}: physical dtype`);
  assert.equal(backing.size, backingValues.length, `${label}: physical size`);
  assert.equal(backing.isCContiguous, true, `${label}: physical C layout`);
  // Constructors must detach from caller-owned JS bytes. This probe is untimed.
  const saved = backingValues[0];
  backingValues[0] = saved + 1;
  assert.equal(backing.item(physicalShape.map(() => 0)), saved, `${label}: constructor aliases JS storage`);
  backingValues[0] = saved;
  let view = backing;
  const last = shape.length - 1;
  if (layout === 'stride2') view = backing.sliceAxis(last, 1, 2 * shape[last], 2);
  if (layout === 'reverse2') view = backing.sliceAxis(last, 2 * shape[last] - 1, 0, -2);
  if (layout === 'transpose') {
    if (shape.length === 2) view = backing.T;
    else {
      const axes = shape.map((_, index) => index);
      [axes[last - 1], axes[last]] = [last, last - 1];
      view = backing.transposeAxes(axes);
    }
  }
  assert.deepEqual([...view.shape], shape, `${label}: logical shape`);
  assert.equal(view.dtype, 'float64', `${label}: dtype`);
  assert.equal(view.size, product(shape), `${label}: size`);
  assert.equal(view.sharesMemory(backing), true, `${label}: layout must be a view, not materialized`);
  const expectedStrides = cStrides(physicalShape);
  if (layout === 'stride2' || layout === 'reverse2') expectedStrides[last] *= layout === 'stride2' ? 2 : -2;
  if (layout === 'transpose') [expectedStrides[last - 1], expectedStrides[last]] = [expectedStrides[last], expectedStrides[last - 1]];
  assert.deepEqual([...view.strides], expectedStrides, `${label}: exact element strides`);
  assert.equal(view.isCContiguous, layout === 'contiguous', `${label}: logical C layout`);
  assert.equal(view.isFContiguous, (layout === 'contiguous' && shape.length === 1)
    || (layout === 'transpose' && shape.length === 2), `${label}: logical F layout`);
  const viewMetadata = snapshotMetadata(view), backingMetadata = snapshotMetadata(backing);
  return {
    view, backing, payloadBytes: backingValues.byteLength * 2,
    metadata: { ...viewMetadata, physicalShape, physicalPayloadBytes: backingValues.byteLength },
    validate() {
      assert.deepEqual(snapshotMetadata(view), viewMetadata, `${label}: view metadata changed`);
      assert.deepEqual(snapshotMetadata(backing), backingMetadata, `${label}: backing metadata changed`);
      // A contiguous root is the backing itself; its full backing comparison
      // already checks every logical value without taking a duplicate snapshot.
      if (view !== backing) checkValues(view, product(shape), (i) => layoutLogicalValue(i, operand), `${label}: logical input`);
      checkValues(backing, backingValues.length, (i) => backingValues[i], `${label}: backing/sentinel`);
    },
  };
}

export function stableLayoutUnsupportedReason(spec) {
  if (spec.layout !== 'contiguous' && !(spec.operation === 'copy' && spec.layout === 'transpose')) {
    return spec.operation === 'copy' ? 'stable copy accepts C/F contiguous arrays, not stepped views'
      : `stable ${spec.operation} accepts C-contiguous inputs, not this layout`;
  }
  if (spec.operation === 'matmul' && spec.aShape.length > 2
      && JSON.stringify(spec.aShape) !== '[2,2,3]') {
    return 'stable matmul only records the [2,2,3] @ [2,3,2] batched shape';
  }
  return null;
}

function expectedOutput(spec) {
  if (spec.operation !== 'matmul') return (index) => layoutLogicalValue(index)
    + (spec.operation === 'add' ? layoutLogicalValue(index, 1) : 0);
  const k = spec.aShape.at(-1), m = spec.aShape.at(-2), n = spec.bShape.at(-1);
  const output = new Float64Array(product(spec.outputShape));
  for (let index = 0; index < output.length; index += 1) {
    const batch = Math.floor(index / (m * n)), row = Math.floor((index % (m * n)) / n), column = index % n;
    let value = 0;
    for (let inner = 0; inner < k; inner += 1) {
      value += layoutLogicalValue(batch * m * k + row * k + inner)
        * layoutLogicalValue(batch * k * n + inner * n + column, 1);
    }
    output[index] = value;
  }
  return (index) => output[index];
}

/** raw is the selected package's direct native binding, not the stable facade. */
export function createLayoutCaseLayers(caseSpec, {
  stable, experimental, raw, requestedLayers = ['stable', 'experimental', 'raw'],
}) {
  const spec = casesById.get(caseSpec?.id);
  assert.ok(spec, 'unknown layout case');
  assert.deepEqual(caseSpec, spec, 'layout case must match the immutable catalog');
  assert.ok(Array.isArray(requestedLayers) && requestedLayers.length > 0 && requestedLayers.length <= 3
    && new Set(requestedLayers).size === requestedLayers.length
    && requestedLayers.every((name) => ['stable', 'experimental', 'raw'].includes(name)), 'invalid requested layers');
  const unsupported = [], aliases = [], layers = [], inputGroups = [];
  const reason = stableLayoutUnsupportedReason(spec);
  const useStable = requestedLayers.includes('stable') && reason === null;
  const useShared = requestedLayers.includes('experimental') || requestedLayers.includes('raw');
  const expected = useStable || useShared ? expectedOutput(spec) : null;
  const makeInputs = (api, name) => {
    const result = [createInput(api, spec.aShape, spec.layout, 0, `${name} left`)];
    if (spec.bShape) result.push(createInput(api, spec.bShape, spec.layout, 1, `${name} right`));
    if (result.length === 2) assert.equal(result[0].view.sharesMemory(result[1].view), false, `${name}: operands alias`);
    inputGroups.push(result);
    return result;
  };
  const validateInputs = () => { for (const group of inputGroups) for (const input of group) input.validate(); };
  function layer(name, inputs, run) {
    const validateLayerInputs = () => { for (const input of inputs) input.validate(); };
    const validateOutput = (output) => {
      assert.ok(output && output.dtype === 'float64', `${name}: output dtype`);
      assert.deepEqual([...output.shape], spec.outputShape, `${name}: output shape`);
      assert.equal(output.size, product(spec.outputShape), `${name}: output size`);
      assert.equal(output.isCContiguous, true, `${name}: output must be C contiguous`);
      for (const input of inputs) {
        assert.equal(output.sharesMemory(input.view), false, `${name}: output aliases input`);
        assert.equal(output.sharesMemory(input.backing), false, `${name}: output aliases backing`);
      }
      checkValues(output, product(spec.outputShape), expected, `${name}: output`);
    };
    layers.push({ name, run, validate(output) { validateOutput(output); validateLayerInputs(); }, validatePair(first, second) {
      validateOutput(first); validateOutput(second);
      assert.notEqual(first, second, `${name}: outputs reuse object`);
      assert.equal(first.sharesMemory(second), false, `${name}: independently live outputs alias`);
      validateLayerInputs();
    } });
  }
  if (requestedLayers.includes('stable') && reason) unsupported.push({ name: 'stable', reason });
  if (useStable) {
    const inputs = makeInputs(stable, 'stable');
    layer('stable', inputs, spec.operation === 'copy' ? () => inputs[0].view.copy()
      : () => stable[spec.operation](inputs[0].view, inputs[1].view));
  }
  if (useShared) {
    const shared = makeInputs(experimental, 'experimental/raw');
    const experimentalAliasesRaw = spec.operation === 'copy' || experimental[spec.operation] === raw[spec.operation];
    const useExperimental = requestedLayers.includes('experimental');
    if (useExperimental && experimentalAliasesRaw) {
      aliases.push({ name: 'experimental', target: 'raw', reason: spec.operation === 'copy'
        ? 'identical shared backend array.copy method' : 'identical exported function and shared inputs' });
    } else if (useExperimental) layer('experimental', shared, () => experimental[spec.operation](shared[0].view, shared[1].view));
    if (requestedLayers.includes('raw') || (useExperimental && experimentalAliasesRaw)) {
      layer('raw', shared, spec.operation === 'copy' ? () => shared[0].view.copy()
        : () => raw[spec.operation](shared[0].view, shared[1].view));
    }
  }
  validateInputs();
  return {
    layers, unsupported, aliases, validateInputs,
    metadata: {
      fixtureId: LAYOUT_FIXTURE_ID, contractVersion: LAYOUT_CONTRACT_VERSION,
      ...spec, outputPayloadBytes: spec.outputPayloadBytes,
      fixturePayloadBytes: inputGroups.flat().reduce((sum, input) => sum + input.payloadBytes, 0)
        + (expected && spec.operation === 'matmul' ? spec.outputPayloadBytes : 0),
      inputs: inputGroups.map((group, index) => ({ owner: useStable && index === 0 ? 'stable' : 'experimental/raw',
        arrays: group.map((input) => input.metadata) })),
      copySeam: spec.operation === 'copy' ? 'shared backend array.copy method after loader prototype installation; no distinct raw copy export' : null,
      allocationContract: 'independent C-contiguous result per call; input conversion and validation excluded',
      valueContract: 'dyadic-logical-flat-v1; all layouts preserve identical logical values',
    },
  };
}
