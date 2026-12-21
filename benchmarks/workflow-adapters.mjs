/** Explicit adapters for the report-only peer/workflow diagnostic. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { assertRealPathBelow, resolveNdarxPackageRoot } from '../scripts/artifact-provenance.mjs';
import { currentPlatformTarget, nativeBinaryName } from '../scripts/package-contract.mjs';
import { snapshotLocalDiagnosticSource } from './local-diagnostic-runtime.mjs';
import { conditionColumns } from '../examples/condition-columns.mjs';

import {
  WORKFLOW_COLUMN_COUNT,
  WORKFLOW_PROJECTION_WIDTH,
  WORKFLOW_PROJECTION_WEIGHTS,
  flatFloat64,
} from './workflow-cases.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const WORKFLOW_DIAGNOSTIC_ROOT = resolve(HERE, '..');
export const WORKFLOW_DIAGNOSTIC_BENCHMARK_ROOT = HERE;
const benchmarkRequire = createRequire(join(WORKFLOW_DIAGNOSTIC_BENCHMARK_ROOT, 'package.json'));

/** Local installed source selection, never a retained-release receipt. */
export async function readLocalWorkflowContext(input) {
  assert(input.localPackageRoot !== '', 'local installed workflow requires a nonempty path');
  if (!input.localPackageRoot) {
    assert(!input.expectedLocalSource, 'local source identity requires --local-package-root');
    return null;
  }
  assert(!input.packageRoot && !input.releaseProvenance && !input.expectedReleaseSha256,
    'local installed workflow and retained provenance are mutually exclusive');
  if (Array.isArray(input.implementations)) {
    assert(input.implementations.includes('ndarx-stable'), 'local installed workflow must include ndarx-stable');
  }
  const packageSource = resolveNdarxPackageRoot(input.localPackageRoot, { requireWasm: false });
  assert(resolve(packageSource.root) !== WORKFLOW_DIAGNOSTIC_ROOT,
    'local installed workflow cannot select the checkout');
  const source = await snapshotLocalDiagnosticSource(packageSource,
    [join(packageSource.root, nativeBinaryName(currentPlatformTarget()))], null,
    [fileURLToPath(import.meta.url)]);
  if (input.expectedLocalSource) {
    assert(isDeepStrictEqual(source, input.expectedLocalSource),
      'local workflow installed source changed between processes or during execution');
  }
  return { localPackageRoot: packageSource.root, expectedLocalSource: source };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function pathIsBelow(root, candidate) {
  const normalizedRoot = resolve(root);
  const normalizedCandidate = resolve(candidate);
  const left = process.platform === 'win32' ? normalizedRoot.toLowerCase() : normalizedRoot;
  const right = process.platform === 'win32' ? normalizedCandidate.toLowerCase() : normalizedCandidate;
  return right === left || right.startsWith(`${left}${sep}`);
}

function findPackageRoot(resolvedEntry, expectedName) {
  let current = dirname(resolvedEntry);
  for (let depth = 0; depth < 12; depth += 1) {
    const manifest = join(current, 'package.json');
    if (existsSync(manifest)) {
      const parsed = JSON.parse(readFileSync(manifest, 'utf8'));
      if (parsed.name === expectedName) return { root: current, manifest, parsed };
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new Error(`could not find package metadata for ${expectedName}`);
}

function packageProvenance({ id, packageRoot, manifest, resolvedEntry, runtime = null }) {
  const parsed = JSON.parse(readFileSync(manifest, 'utf8'));
  return Object.freeze({
    id,
    package: { name: parsed.name, version: parsed.version, license: parsed.license ?? null },
    root: packageRoot,
    manifestSha256: sha256(manifest),
    resolvedEntry,
    resolvedEntrySha256: sha256(resolvedEntry),
    runtime,
  });
}

function assertFloat64Fixture(fixture) {
  assert(fixture?.case?.dtype === 'float64', 'workflow diagnostic only supports float64 cases');
  return fixture;
}

export function validatePreprocessInput(samples, rows, Type = Float64Array) {
  assert(Number.isSafeInteger(rows) && rows > 0, 'preprocess diagnostic requires a positive safe-integer row count');
  assert(samples instanceof Type, `preprocess diagnostic requires ${Type.name} input`);
  assert(samples.length === rows * WORKFLOW_COLUMN_COUNT,
    `preprocess diagnostic expected ${rows * WORKFLOW_COLUMN_COUNT} ${Type.name} values`);
  for (const value of samples) assert(Number.isFinite(value), 'preprocess diagnostic rejects NaN and infinite values');
  for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) {
    const first = samples[column];
    let differs = false;
    for (let row = 1; row < rows; row += 1) {
      if (samples[(row * WORKFLOW_COLUMN_COUNT) + column] !== first) {
        differs = true;
        break;
      }
    }
    assert(differs, `preprocess diagnostic rejects constant column ${column}`);
  }
}

function outputFromProjection(standardizedMeans, projected) {
  const means = flatFloat64(standardizedMeans);
  const projection = flatFloat64(projected);
  assert(means.length === WORKFLOW_COLUMN_COUNT, 'preprocess diagnostic expected eight standardized means');
  assert(projection.length >= WORKFLOW_PROJECTION_WIDTH, 'preprocess diagnostic expected projection values');
  const output = new Float64Array(WORKFLOW_COLUMN_COUNT + WORKFLOW_PROJECTION_WIDTH);
  output.set(means);
  output.set(projection.subarray(0, WORKFLOW_PROJECTION_WIDTH), WORKFLOW_COLUMN_COUNT);
  return output;
}

function concatenateSummary(vectors) {
  const output = new Float64Array(4 * WORKFLOW_PROJECTION_WIDTH);
  vectors.forEach((values, index) => output.set(values, index * WORKFLOW_PROJECTION_WIDTH));
  return output;
}

function typedBatchOutput(projected, rows, mode) {
  if (mode === 'full') return new Float64Array(projected);
  const means = new Float64Array(WORKFLOW_PROJECTION_WIDTH);
  const std = new Float64Array(WORKFLOW_PROJECTION_WIDTH);
  const min = new Float64Array(WORKFLOW_PROJECTION_WIDTH).fill(Infinity);
  const max = new Float64Array(WORKFLOW_PROJECTION_WIDTH).fill(-Infinity);
  for (let row = 0; row < rows; row++) for (let k = 0; k < WORKFLOW_PROJECTION_WIDTH; k++) {
    const value = projected[row * WORKFLOW_PROJECTION_WIDTH + k];
    means[k] += value / rows; min[k] = Math.min(min[k], value); max[k] = Math.max(max[k], value);
  }
  for (let row = 0; row < rows; row++) for (let k = 0; k < WORKFLOW_PROJECTION_WIDTH; k++) {
    std[k] += (projected[row * WORKFLOW_PROJECTION_WIDTH + k] - means[k]) ** 2 / rows;
  }
  return concatenateSummary([means, std.map(Math.sqrt), min, max]);
}

function typedOperationRunner(fixture) {
  const { operation, size } = fixture.case;
  const { inputs } = fixture;
  if (operation === 'roundtrip') return () => new Float64Array(inputs.source).slice();
  if (operation === 'add') return () => {
    const output = new Float64Array(inputs.left.length);
    for (let index = 0; index < output.length; index += 1) output[index] = inputs.left[index] + inputs.right[index];
    return output;
  };
  if (operation === 'sum') return () => {
    let total = 0;
    for (const value of inputs.source) total += value;
    return Float64Array.of(total);
  };
  if (operation === 'concatenate') return () => {
    const output = new Float64Array(inputs.left.length + inputs.right.length);
    output.set(inputs.left);
    output.set(inputs.right, inputs.left.length);
    return output;
  };
  if (operation === 'matmul') return () => {
    const output = new Float64Array(size * size);
    for (let row = 0; row < size; row += 1) {
      for (let column = 0; column < size; column += 1) {
        let total = 0;
        for (let inner = 0; inner < size; inner += 1) {
          total += inputs.left[(row * size) + inner] * inputs.right[(inner * size) + column];
        }
        output[(row * size) + column] = total;
      }
    }
    return output;
  }
  throw new Error(`TypedArray adapter does not support ${operation}`);
}

function conditionedSamples(fixture) {
  const { samples } = fixture.inputs;
  validatePreprocessInput(samples, fixture.case.rows);
  const snapshot = fixture.ownsSamples ? samples : new Float64Array(samples);
  conditionColumns(snapshot, WORKFLOW_COLUMN_COUNT, j => new Error('constant column ' + j));
  return snapshot;
}

function conditionedPackageRunner(fixture, ops) {
  const { rows, outputMode } = fixture.case;
  return () => {
    const handles = [];
    const keep = value => { handles.push(value); return value; };
    try {
      const x = keep(ops.load(conditionedSamples(fixture), [rows, WORKFLOW_COLUMN_COUNT]));
      const weights = keep(ops.load(Float64Array.from(WORKFLOW_PROJECTION_WEIGHTS),
        [WORKFLOW_COLUMN_COUNT, WORKFLOW_PROJECTION_WIDTH]));
      const mean = keep(ops.mean(x)), scale = keep(ops.std(x));
      const centered = keep(ops.subtract(x, mean));
      const standardized = keep(ops.divide(centered, scale));
      const scores = keep(ops.matmul(standardized, weights));
      if (outputMode === 'full') return ops.export(scores);
      if (outputMode === 'summary') {
        return concatenateSummary(['mean', 'std', 'min', 'max'].map(op => ops.export(keep(ops[op](scores)))));
      }
      return outputFromProjection(ops.export(keep(ops.mean(standardized))), ops.export(keep(ops.firstRow(scores))));
    } finally {
      for (let i = handles.length - 1; i >= 0; i--) ops.release(handles[i]);
    }
  };
}

function typedWorkflowRunner(fixture) {
  const { samples } = fixture.inputs;
  const { rows } = fixture.case;
  if (!fixture.case.conditioned) validatePreprocessInput(samples, rows);
  const collectMeans = !fixture.case.conditioned || !fixture.case.outputMode;
  return () => {
    // The workflow compares JavaScript-owned input conversion, not just work
    // on a retained array. Keep the reference's owned Float64 workspace in
    // the same timed boundary as the two package adapters.
    const observations = fixture.case.conditioned ? conditionedSamples(fixture) : new Float64Array(samples);
    const centers = new Float64Array(WORKFLOW_COLUMN_COUNT);
    const scales = new Float64Array(WORKFLOW_COLUMN_COUNT);
    const standardizedMeans = new Float64Array(WORKFLOW_COLUMN_COUNT);
    const projected = new Float64Array(rows * WORKFLOW_PROJECTION_WIDTH);
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) centers[column] += observations[(row * WORKFLOW_COLUMN_COUNT) + column];
    }
    for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) centers[column] /= rows;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) {
        const distance = observations[(row * WORKFLOW_COLUMN_COUNT) + column] - centers[column];
        scales[column] += distance * distance;
      }
    }
    for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) scales[column] = Math.sqrt(scales[column] / rows);
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) {
        const standardized = (observations[(row * WORKFLOW_COLUMN_COUNT) + column] - centers[column]) / scales[column];
        if (collectMeans) standardizedMeans[column] += standardized;
        for (let output = 0; output < WORKFLOW_PROJECTION_WIDTH; output += 1) {
          projected[(row * WORKFLOW_PROJECTION_WIDTH) + output] += standardized
            * WORKFLOW_PROJECTION_WEIGHTS[(column * WORKFLOW_PROJECTION_WIDTH) + output];
        }
      }
    }
    if (collectMeans) {
      for (let column = 0; column < WORKFLOW_COLUMN_COUNT; column += 1) standardizedMeans[column] /= rows;
    }
    if (fixture.case.task === 'batch-projection') {
      if (fixture.case.conditioned && fixture.case.outputMode === 'full') return projected;
      return typedBatchOutput(projected, rows, fixture.case.outputMode);
    }
    const result = fixture.case.conditioned ? projected.subarray(0, WORKFLOW_PROJECTION_WIDTH) : projected;
    return outputFromProjection(standardizedMeans, result);
  };
}

function typedAdapter() {
  return Object.freeze({
    id: 'typedarray',
    label: 'TypedArray reference implementation',
    provenance: Object.freeze({ id: 'typedarray', package: null, runtime: { implementation: 'plain-javascript-float64' } }),
    supports: benchmarkCase => benchmarkCase.dtype === 'float64' ? null : 'only Float64 cases are matched',
    createRunner(fixture) {
      assertFloat64Fixture(fixture);
      return fixture.case.kind === 'operation' ? typedOperationRunner(fixture) : typedWorkflowRunner(fixture);
    },
  });
}

function ndarxAdapter(library, packageRoot, resolvedEntry, nativeArtifact = null) {
  const rootManifest = join(packageRoot, 'package.json');
  const runtime = {
    tier: library.tier ?? 'unavailable',
    wasmTierFlavor: library.wasmTierFlavor ?? null,
    version: library.version ?? null,
    nativeArtifact,
  };
  const importer = dtype => dtype === 'float32'
    ? (data, shape) => library.fromFloat32Array(data, shape)
    : (data, shape) => library.fromFloat64Array(data, shape);
  const operationRunner = (fixture) => {
    const { operation, size } = fixture.case;
    const { inputs } = fixture;
    const importArray = importer(fixture.case.dtype);
    if (operation === 'roundtrip') return () => library.toTypedArray(importArray(inputs.source, [size]));
    if (operation === 'add') {
      const left = importArray(inputs.left, [inputs.left.length]);
      const right = importArray(inputs.right, [inputs.right.length]);
      return () => library.toTypedArray(library.add(left, right));
    }
    if (operation === 'sum') {
      const source = importArray(inputs.source, [inputs.source.length]);
      return () => Float64Array.of(library.sum(source));
    }
    if (operation === 'concatenate') {
      const left = importArray(inputs.left, [1, inputs.left.length]);
      const right = importArray(inputs.right, [1, inputs.right.length]);
      return () => library.toTypedArray(library.concatenate([left, right], { axis: 0 }));
    }
    if (operation === 'matmul') {
      const left = importArray(inputs.left, [size, size]);
      const right = importArray(inputs.right, [size, size]);
      return () => library.toTypedArray(library.matmul(left, right));
    }
    throw new Error(`ndarx adapter does not support ${operation}`);
  };
  const workflowRunner = (fixture) => {
    const { samples } = fixture.inputs;
    const { rows } = fixture.case;
    const single = fixture.case.dtype === 'float32';
    const Type = single ? Float32Array : Float64Array;
    const importArray = importer(fixture.case.dtype);
    validatePreprocessInput(samples, rows, Type);
    return () => {
      // Match the documented recipe's JS-owned input/weight conversion on
      // every complete workflow invocation instead of retaining prebuilt
      // ndarx arrays outside the timed boundary.
      const observations = importArray(samples, [rows, WORKFLOW_COLUMN_COUNT]);
      const weights = importArray(Type.from(WORKFLOW_PROJECTION_WEIGHTS),
        [WORKFLOW_COLUMN_COUNT, WORKFLOW_PROJECTION_WIDTH]);
      const centers = library.mean(observations, { axis: 0 });
      const scales = library.std(observations, { axis: 0 });
      const standardized = library.divide(library.subtract(observations, centers), scales);
      const projected = library.matmul(standardized, weights);
      if (fixture.case.task === 'batch-projection') {
        if (fixture.case.outputMode === 'full') return library.toTypedArray(projected);
        return concatenateSummary(['mean', 'std', 'min', 'max'].map(operation =>
          library.toTypedArray(library[operation](projected, { axis: 0 }))));
      }
      // Keep the historical full-export boundary identical across peers.
      return outputFromProjection(
        library.toTypedArray(library.mean(standardized, { axis: 0 })),
        library.toTypedArray(projected),
      );
    };
  };
  return Object.freeze({
    id: 'ndarx-stable',
    label: 'ndarx stable facade',
    projectionOps: {
      load: importer('float64'),
      mean: value => library.mean(value, { axis: 0 }),
      std: value => library.std(value, { axis: 0 }),
      min: value => library.min(value, { axis: 0 }),
      max: value => library.max(value, { axis: 0 }),
      firstRow: value => value.getItem('0,:'),
      subtract: library.subtract, divide: library.divide, matmul: library.matmul,
      export: value => library.toTypedArray(value),
      release() {}, // Native handles are GC-managed.
    },
    provenance: packageProvenance({
      id: 'ndarx-stable', packageRoot, manifest: rootManifest,
      resolvedEntry, runtime,
    }),
    supports: () => null,
    createRunner(fixture) {
      if (fixture.case.conditioned) return conditionedPackageRunner(fixture, this.projectionOps);
      return fixture.case.kind === 'operation' ? operationRunner(fixture) : workflowRunner(fixture);
    },
  });
}

export function numpyTsAdapter(library, provenance) {
  // Pass the bounded ArrayBuffer span. In 1.7.0 array(typed) and even
  // frombuffer(typed) materialize JS numbers before entering Wasm.
  const fromTyped = values => library.frombuffer(values.buffer, 'float64', values.length, values.byteOffset);
  // Avoid boxing every element through tolist(). tobytes() copies the logical
  // result into an independent ArrayBuffer, including for matrix outputs.
  const convert = (value) => {
    try {
      assert(value.dtype === 'float64', 'numpy-ts expected a Float64 result');
      return new Float64Array(value.tobytes());
    } finally {
      value.dispose();
    }
  };
  const operationRunner = (fixture) => {
    const { operation, size } = fixture.case;
    const { inputs } = fixture;
    if (operation === 'roundtrip') return () => convert(fromTyped(inputs.source));
    if (operation === 'add') {
      const left = fromTyped(inputs.left);
      const right = fromTyped(inputs.right);
      return () => convert(library.add(left, right));
    }
    if (operation === 'sum') {
      const source = fromTyped(inputs.source);
      return () => Float64Array.of(library.sum(source));
    }
    if (operation === 'concatenate') {
      const left = library.reshape(fromTyped(inputs.left), [1, inputs.left.length]);
      const right = library.reshape(fromTyped(inputs.right), [1, inputs.right.length]);
      return () => convert(library.concatenate([left, right], 0));
    }
    if (operation === 'matmul') {
      const left = library.reshape(fromTyped(inputs.left), [size, size]);
      const right = library.reshape(fromTyped(inputs.right), [size, size]);
      return () => convert(library.matmul(left, right));
    }
    throw new Error(`numpy-ts adapter does not support ${operation}`);
  };
  const workflowRunner = (fixture) => {
    const { samples } = fixture.inputs;
    const { rows } = fixture.case;
    validatePreprocessInput(samples, rows);
    return () => {
      // Retain the same complete JS-input conversion boundary as ndarx and
      // the TypedArray reference; only package-specific work may differ.
      const observations = library.reshape(fromTyped(samples), [rows, WORKFLOW_COLUMN_COUNT]);
      const weights = library.reshape(fromTyped(Float64Array.from(WORKFLOW_PROJECTION_WEIGHTS)),
        [WORKFLOW_COLUMN_COUNT, WORKFLOW_PROJECTION_WIDTH]);
      const centers = library.mean(observations, 0);
      const scales = library.std(observations, 0);
      const standardized = library.divide(library.subtract(observations, centers), scales);
      const projected = library.matmul(standardized, weights);
      if (fixture.case.task === 'batch-projection') {
        if (fixture.case.outputMode === 'full') return convert(projected);
        return concatenateSummary(['mean', 'std', 'min', 'max'].map(operation =>
          convert(library[operation](projected, 0))));
      }
      return outputFromProjection(convert(library.mean(standardized, 0)), convert(projected));
    };
  };
  return Object.freeze({
    id: 'numpy-ts',
    label: `numpy-ts ${provenance.package.version}`,
    projectionOps: {
      load(data, shape) {
        const flat = fromTyped(data);
        try { return library.reshape(flat, shape); } finally { flat.dispose(); }
      },
      mean: value => library.mean(value, 0),
      std: value => library.std(value, 0),
      min: value => library.min(value, 0),
      max: value => library.max(value, 0),
      firstRow: value => value.slice('0', ':'),
      subtract: library.subtract, divide: library.divide, matmul: library.matmul,
      export: value => new Float64Array(value.tobytes()),
      release: value => value.dispose(),
    },
    provenance,
    supports: (benchmarkCase) => benchmarkCase.dtype === 'float64' ? null : 'only Float64 cases are matched',
    createRunner(fixture) {
      assertFloat64Fixture(fixture);
      if (fixture.case.conditioned) return conditionedPackageRunner(fixture, this.projectionOps);
      return fixture.case.kind === 'operation' ? operationRunner(fixture) : workflowRunner(fixture);
    },
  });
}

async function pyodideAdapter() {
  const { loadBenchmarkNumpy } = await import('./pyodide-runtime.mjs');
  const { py, source } = await loadBenchmarkNumpy();
  py.runPython(readFileSync(join(HERE, 'pyodide-workflow.py'), 'utf8'));
  const id = 'pyodide-numpy';
  return Object.freeze({
    id,
    label: `Pyodide / NumPy ${source.runtime.numpyVersion}`,
    provenance: packageProvenance({ id, ...source }),
    supports: () => null,
    createRunner(fixture) {
      const { inputs, case: { kind, operation, size, rows, outputMode, dtype } } = fixture;
      const Type = dtype === 'float32' ? Float32Array : Float64Array;
      let callable, run;
      if (kind === 'workflow') {
        const { conditioned } = fixture.case;
        if (!conditioned) validatePreprocessInput(inputs.samples, rows, Type);
        const mode = conditioned && !outputMode ? 'first' : outputMode;
        callable = py.globals.get('preprocess');
        run = () => {
          const samples = conditioned ? conditionedSamples(fixture) : inputs.samples;
          const result = callable(samples, Type.from(WORKFLOW_PROJECTION_WEIGHTS), rows, mode);
          if (outputMode === 'full') return result;
          if (outputMode === 'summary') return concatenateSummary(result);
          return outputFromProjection(...result);
        };
      } else if (operation === 'roundtrip') {
        callable = py.globals.get('roundtrip');
        run = () => callable(inputs.source);
      } else {
        const prepare = py.globals.get('prepare_operation');
        try {
          callable = prepare(operation, size, inputs.source ?? inputs.left, inputs.right);
        } finally {
          prepare.destroy();
        }
        run = operation === 'sum' ? () => Float64Array.of(callable()) : () => callable();
      }
      // All per-call results are JS-owned. Only the prepared function is a PyProxy.
      run.dispose = () => callable.destroy();
      return run;
    },
  });
}

export async function createWorkflowAdapters({
  include = ['ndarx-stable', 'numpy-ts', 'typedarray'], packageRoot = null, verifyInstalledSource = true,
} = {}) {
  assert(Array.isArray(include) && include.length > 0, 'workflow diagnostic requires at least one implementation');
  assert(new Set(include).size === include.length, 'workflow diagnostic implementation selection has duplicates');
  const all = new Map();
  if (include.includes('ndarx-stable')) {
    const packageSource = packageRoot === null ? null
      : resolveNdarxPackageRoot(packageRoot, { requireWasm: false });
    const root = packageSource?.root ?? WORKFLOW_DIAGNOSTIC_ROOT;
    const require = createRequire(join(root, 'package.json'));
    const entry = assertRealPathBelow(root, require.resolve('ndarx'), 'workflow ndarx entry');
    const library = require(entry);
    let nativeArtifact = null;
    if (packageRoot !== null) {
      assert(library.tier === 'native', 'retained workflow diagnostic requires the native backend');
      const binary = assertRealPathBelow(root, join(root, nativeBinaryName(currentPlatformTarget())),
        'workflow native artifact');
      const loadedNative = Object.keys(require.cache).filter((path) => path.endsWith('.node'));
      assert(loadedNative.length === 1 && resolve(loadedNative[0]) === resolve(binary),
        'retained workflow diagnostic loaded a different native artifact');
      // Owned workflow tasks include Worker startup in their timed boundary.
      // They verify the installed selector/path but leave full-byte hashing to
      // the untimed warm/cold parent and final process check.
      nativeArtifact = { path: binary };
      if (verifyInstalledSource) {
        const source = await snapshotLocalDiagnosticSource(
          packageSource, [binary], { tier: library.tier },
          [fileURLToPath(import.meta.url)],
        );
        nativeArtifact.sha256 = source.nativeArtifact.sha256;
        nativeArtifact.installedSourceSha256 = createHash('sha256').update(JSON.stringify({
          javascriptArtifacts: source.javascriptArtifacts,
          packageArtifacts: source.packageArtifacts,
          nativeArtifact: source.nativeArtifact,
        })).digest('hex');
      }
    }
    all.set('ndarx-stable', ndarxAdapter(library, root, entry, nativeArtifact));
  }
  if (include.includes('numpy-ts')) {
    const numpyEntry = benchmarkRequire.resolve('numpy-ts');
    const numpyPackage = findPackageRoot(numpyEntry, 'numpy-ts');
    assert(pathIsBelow(join(WORKFLOW_DIAGNOSTIC_BENCHMARK_ROOT, 'node_modules'), numpyPackage.root),
      'numpy-ts must resolve from benchmarks/node_modules, never an ambient dependency');
    assert(numpyPackage.parsed.version === JSON.parse(readFileSync(join(HERE, 'package.json'), 'utf8')).dependencies['numpy-ts'],
      'numpy-ts version mismatch. Run npm run bench:install');
    const numpy = await import(pathToFileURL(numpyEntry).href);
    all.set('numpy-ts', numpyTsAdapter(numpy, packageProvenance({
      id: 'numpy-ts', packageRoot: numpyPackage.root, manifest: numpyPackage.manifest,
      resolvedEntry: numpyEntry, runtime: { backend: 'package-selected', version: numpy.__version__ ?? null,
        input: 'frombuffer-arraybuffer-span', output: 'owned-float64-tobytes' },
    })));
  }
  if (include.includes('pyodide-numpy')) all.set('pyodide-numpy', await pyodideAdapter());
  if (include.includes('typedarray')) all.set('typedarray', typedAdapter());
  return include.map((id) => {
    const adapter = all.get(id);
    if (!adapter) throw new Error(`unknown workflow diagnostic implementation ${id}`);
    return adapter;
  });
}

export function portablePeerProvenance(adapter) {
  const provenance = adapter.provenance;
  if (!provenance?.package) return provenance;
  return {
    ...provenance,
    root: relative(WORKFLOW_DIAGNOSTIC_ROOT, provenance.root).split(sep).join('/'),
    resolvedEntry: relative(WORKFLOW_DIAGNOSTIC_ROOT, provenance.resolvedEntry).split(sep).join('/'),
  };
}

/** Selector identity for a timed cold/owned worker; full bytes are checked outside timing. */
export function peerWithoutInstalledSourceHashes(peer) {
  if (peer?.id !== 'ndarx-stable' || !peer.runtime?.nativeArtifact) return peer;
  return { ...peer, runtime: { ...peer.runtime,
    nativeArtifact: { path: peer.runtime.nativeArtifact.path } } };
}
