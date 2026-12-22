#!/usr/bin/env node

import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const REPOSITORY_ROOT = join(SCRIPT_DIR, '..');
export const CAPABILITY_CATEGORIES = Object.freeze([
  'required',
  'optional-accelerator',
  'wasm-simd-only',
  'native-only-diagnostic',
]);
const WASM_FILES = Object.freeze({
  'relaxed-simd': 'ndarx_wasm_relaxed_simd.js',
  simd: 'ndarx_wasm_simd.js',
  scalar: 'ndarx_wasm.js',
});
const builtFlavors = root => Object.keys(WASM_FILES)
  .filter(flavor => existsSync(join(root, 'wasm-dist', WASM_FILES[flavor])));
const BACKENDS = Object.freeze(['native', 'wasm']);
const SECTIONS = Object.freeze(['topLevelExports', 'ndArrayPrototype']);
const MANIFEST_PATH = join(REPOSITORY_ROOT, 'docs', 'adapter-capabilities.json');

export function canonicalCapabilityKey(key) {
  if (typeof key !== 'symbol') return String(key);
  return key === Symbol.dispose
    ? 'symbol:dispose'
    : 'symbol:' + String(key.description || '');
}

const RAW_SNAPSHOT_SOURCE = String.raw`
const canonicalKey = ${canonicalCapabilityKey.toString()};
const describeKey = (target, key) => {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  const kind = descriptor && ('get' in descriptor || 'set' in descriptor)
    ? 'accessor'
    : typeof descriptor?.value;
  return { name: canonicalKey(key), kind };
};
const describe = (target) => Reflect.ownKeys(target).map((key) => describeKey(target, key))
  .sort((left, right) => left.name.localeCompare(right.name));
const describePrototype = (target) => {
  const descriptors = new Map();
  for (let current = target; current && current !== Object.prototype;
    current = Object.getPrototypeOf(current)) {
    for (const key of Reflect.ownKeys(current)) {
      // Dedupe only the same property key shadowed on a parent prototype.
      // Distinct local Symbols can share a description; preserving both lets
      // the parent validator reject their ambiguous manifest names.
      if (descriptors.has(key)) continue;
      descriptors.set(key, describeKey(current, key));
    }
  }
  return [...descriptors.values()].sort((left, right) => left.name.localeCompare(right.name));
};
const forceWasm = process.argv[1] === 'wasm';
const binding = forceWasm ? require('./wasm-dist/' + process.argv[2]) : require('./index.js');
if (typeof binding?.NdArray !== 'function') {
  throw new Error('raw binding did not expose an NdArray constructor');
}
process.stdout.write(JSON.stringify({
  topLevelExports: describe(binding),
  ndArrayPrototype: describePrototype(binding.NdArray.prototype),
  safety: (() => {
    const probeToF64View = (value) => {
      if (value == null || !Reflect.has(Object(value), 'toF64View')) {
        return { present: false, returnsNull: true };
      }
      try {
        const member = value.toF64View;
        const result = typeof member === 'function' ? member.call(value) : member;
        return {
          present: true,
          returnsNull: result === null,
          valueType: result === null ? 'null' : typeof result,
        };
      } catch (error) {
        return {
          present: true,
          returnsNull: false,
          threw: true,
          error: String(error?.message || error).slice(0, 512),
        };
      }
    };
    const absent = { present: false, returnsNull: true };
    if (typeof binding.array !== 'function') return { toF64View: absent };
    const array = binding.array([1, 2], [2], 'float64');
    const baseProbe = probeToF64View(array);
    if (baseProbe.present && !baseProbe.returnsNull) return { toF64View: baseProbe };
    try {
      const view = array?.T;
      const viewProbe = probeToF64View(view);
      if (viewProbe.present && !viewProbe.returnsNull) return { toF64View: viewProbe };
      if (viewProbe.present) return { toF64View: viewProbe };
    } catch (error) {
      return {
        toF64View: {
          present: true,
          returnsNull: false,
          threw: true,
          error: String(error?.message || error).slice(0, 512),
        },
      };
    }
    return { toF64View: baseProbe.present ? baseProbe : absent };
  })(),
}) + '\n');
`;

const isRecord = (value) => value !== null
  && typeof value === 'object'
  && !Array.isArray(value);

const nonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;

const push = (errors, location, message) => {
  errors.push(`${location}: ${message}`);
};

const readNames = (value, location, errors) => {
  if (!Array.isArray(value)) {
    push(errors, location, 'must be an array of strings.');
    return [];
  }
  const names = [];
  for (let index = 0; index < value.length; index += 1) {
    const name = value[index];
    if (!nonEmptyString(name)) {
      push(errors, `${location}[${index}]`, 'must be a non-empty string.');
    } else {
      names.push(name.trim());
    }
  }
  if (new Set(names).size !== names.length) {
    push(errors, location, 'must not contain duplicate names.');
  }
  return names;
};

const readSnapshotNames = (snapshot, section, location, errors) => {
  const values = snapshot?.[section];
  if (!Array.isArray(values)) {
    push(errors, location, 'must be an array of raw capability descriptors.');
    return new Map();
  }
  const entries = new Map();
  for (let index = 0; index < values.length; index += 1) {
    const descriptor = values[index];
    if (!isRecord(descriptor) || !nonEmptyString(descriptor.name)) {
      push(errors, `${location}[${index}]`, 'must contain a non-empty name.');
      continue;
    }
    if (!nonEmptyString(descriptor.kind)) {
      push(errors, `${location}[${index}].kind`, 'must be a non-empty descriptor kind.');
    }
    const name = descriptor.name.trim();
    if (entries.has(name)) {
      push(errors, location, `duplicate observed name ${JSON.stringify(name)}.`);
    } else {
      entries.set(name, descriptor);
    }
  }
  return entries;
};

const classifySection = (manifestSection, snapshots, section, errors) => {
  if (!isRecord(manifestSection)) {
    push(errors, section, 'must be an object containing all capability categories.');
    return { categories: new Map(), observed: new Map() };
  }

  for (const key of Object.keys(manifestSection)) {
    if (!CAPABILITY_CATEGORIES.includes(key)) {
      push(errors, `${section}.${key}`, 'is not a recognized capability category.');
    }
  }

  const categories = new Map();
  for (const category of CAPABILITY_CATEGORIES) {
    const names = readNames(
      manifestSection[category],
      `${section}.${category}`,
      errors,
    );
    for (const name of names) {
      if (categories.has(name)) {
        push(errors, section, `${JSON.stringify(name)} is classified more than once.`);
      } else {
        categories.set(name, category);
      }
    }
  }

  const observed = new Map();
  for (const backend of BACKENDS) {
    observed.set(
      backend,
      readSnapshotNames(
        snapshots?.[backend],
        section,
        `${section}.${backend}`,
        errors,
      ),
    );
  }

  const union = new Set();
  for (const values of observed.values()) {
    for (const name of values.keys()) union.add(name);
  }
  for (const name of union) {
    if (!categories.has(name)) {
      push(errors, section, `${JSON.stringify(name)} is observed but unclassified.`);
    }
  }
  for (const [name, category] of categories) {
    if (category === 'wasm-simd-only') {
      const descriptor = observed.get('wasm').get(name);
      if (observed.get('native').has(name)) {
        push(errors, section, `SIMD-only capability "${name}" is present on native.`);
      }
      if (snapshots?.wasm?.flavor === 'scalar') {
        if (descriptor) push(errors, section, `SIMD-only capability "${name}" is present on scalar Wasm.`);
      } else if (descriptor?.kind !== 'function') {
        push(errors, section, `SIMD-only capability "${name}" must be a function on SIMD Wasm.`);
      }
      continue;
    }
    if (!union.has(name)) {
      push(errors, section, `${JSON.stringify(name)} is classified but absent from both raw bindings.`);
    }
  }

  const allowedRequiredKinds = section === 'topLevelExports'
    ? new Set(['function'])
    : new Set(['function', 'accessor']);
  for (const [name, category] of categories) {
    if (category !== 'required') continue;
    const nativeDescriptor = observed.get('native').get(name);
    const wasmDescriptor = observed.get('wasm').get(name);
    for (const backend of BACKENDS) {
      const descriptor = observed.get(backend).get(name);
      if (descriptor === undefined) {
        push(
          errors,
          section,
          `required capability ${JSON.stringify(name)} is missing from ${backend}.`,
        );
      } else if (!allowedRequiredKinds.has(descriptor.kind)) {
        push(
          errors,
          section,
          `required capability ${JSON.stringify(name)} has unsupported descriptor kind `
            + `${JSON.stringify(descriptor.kind)} on ${backend}.`,
        );
      }
    }
    if (nativeDescriptor !== undefined
        && wasmDescriptor !== undefined
        && nativeDescriptor.kind !== wasmDescriptor.kind) {
      push(
        errors,
        section,
        `required capability ${JSON.stringify(name)} has descriptor kind `
          + `${JSON.stringify(nativeDescriptor.kind)} on native but `
          + `${JSON.stringify(wasmDescriptor.kind)} on wasm.`,
      );
    }
  }

  return { categories, observed };
};

/**
 * Validate the reviewed raw-capability manifest against fresh binding snapshots.
 * This is intentionally pure so tests can exercise fail-closed cases without loading
 * native code in the Vitest process.
 */
export function validateAdapterCapabilitiesData(manifest, snapshots) {
  const errors = [];
  if (!isRecord(manifest)) {
    return { errors: ['manifest: must be an object.'] };
  }
  if (manifest.schemaVersion !== 1) {
    push(errors, 'manifest.schemaVersion', 'must equal 1.');
  }
  if (!isRecord(manifest.categories)) {
    push(errors, 'manifest.categories', 'must describe every capability category.');
  } else {
    for (const key of Object.keys(manifest.categories)) {
      if (!CAPABILITY_CATEGORIES.includes(key)) {
        push(errors, `manifest.categories.${key}`, 'is not a recognized capability category.');
      }
    }
    for (const category of CAPABILITY_CATEGORIES) {
      if (!nonEmptyString(manifest.categories[category])) {
        push(
          errors,
          `manifest.categories.${category}`,
          'must have a non-empty description.',
        );
      }
    }
  }
  if (!isRecord(snapshots)) {
    push(errors, 'snapshots', 'must be an object containing native and wasm snapshots.');
  }
  if (!Object.hasOwn(WASM_FILES, snapshots?.wasm?.flavor)) {
    push(errors, 'snapshots.wasm.flavor', 'must identify a supported Wasm build.');
  }
  for (const backend of BACKENDS) {
    if (!isRecord(snapshots?.[backend])) {
      push(errors, `snapshots.${backend}`, 'must be an object.');
    }
  }

  const sections = {};
  for (const section of SECTIONS) {
    sections[section] = classifySection(
      manifest[section],
      snapshots,
      section,
      errors,
    );
  }

  for (const backend of BACKENDS) {
    const probe = snapshots?.[backend]?.safety?.toF64View;
    if (!isRecord(probe)) {
      push(errors, `snapshots.${backend}.safety.toF64View`, 'must be a probe result.');
    } else if (typeof probe.present !== 'boolean'
        || typeof probe.returnsNull !== 'boolean') {
      push(
        errors,
        `snapshots.${backend}.safety.toF64View`,
        'must contain boolean present and returnsNull fields.',
      );
    } else if (probe.present === false && probe.returnsNull !== true) {
      push(
        errors,
        `snapshots.${backend}.safety.toF64View`,
        'must report returnsNull=true when the raw method is absent.',
      );
    } else if (probe.present === true && probe.returnsNull !== true) {
      push(
        errors,
        `snapshots.${backend}.safety.toF64View`,
        'must return null whenever the raw method is present; live storage views are forbidden.',
      );
    }
  }

  return {
    errors,
    sections,
  };
}

function readManifest(path = MANIFEST_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function captureAdapterSnapshot(root, backend, flavor) {
  if (!BACKENDS.includes(backend)) {
    throw new Error(`unknown backend ${backend}`);
  }
  const environment = { ...process.env };
  const args = ['-e', RAW_SNAPSHOT_SOURCE, backend];
  if (backend === 'wasm') {
    flavor ??= builtFlavors(root)[0];
    if (!Object.hasOwn(WASM_FILES, flavor)) throw new Error('Expected a built Node-targeted Wasm flavor.');
    args.push(WASM_FILES[flavor]);
    environment.NDARX_FORCE_WASM = '1';
  } else delete environment.NDARX_FORCE_WASM;

  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env: environment,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    stdio: 'pipe',
    timeout: 120_000,
  });
  if (result.error) {
    throw new Error(`${backend} raw capability snapshot failed: ${result.error.message}`, {
      cause: result.error,
    });
  }
  if (result.status !== 0) {
    throw new Error(
      `${backend} raw capability snapshot exited with ${result.status}.\n`
        + `${result.stdout ?? ''}${result.stderr ?? ''}`,
    );
  }
  let snapshot;
  try {
    snapshot = JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`could not parse ${backend} raw capability snapshot`, { cause: error });
  }
  if (backend === 'wasm') snapshot.flavor = flavor;
  return snapshot;
}

export function runAdapterCapabilityCheck({
  root = REPOSITORY_ROOT,
  manifestPath = join(root, 'docs', 'adapter-capabilities.json'),
} = {}) {
  const manifest = readManifest(manifestPath);
  const native = captureAdapterSnapshot(root, 'native');
  const flavors = builtFlavors(root);
  if (!flavors.length) throw new Error('Expected a built Node-targeted Wasm flavor.');
  const checks = flavors.map(flavor => {
    const snapshots = { native, wasm: captureAdapterSnapshot(root, 'wasm', flavor) };
    const report = validateAdapterCapabilitiesData(manifest, snapshots);
    if (report.errors.length > 0) {
      throw new Error(`Adapter capability validation failed for ${flavor}:\n${report.errors.join('\n')}`);
    }
    return { snapshots, report };
  });
  return { manifest, ...checks[0], checks };
}

function isMainModule() {
  return process.argv[1] !== undefined
    && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
}

if (isMainModule()) {
  const result = runAdapterCapabilityCheck();
  const nativeTop = result.snapshots.native.topLevelExports.length;
  const nativeMethods = result.snapshots.native.ndArrayPrototype.length;
  const wasm = result.checks.map(({ snapshots: { wasm } }) =>
    `${wasm.flavor} ${wasm.topLevelExports.length} exports/${wasm.ndArrayPrototype.length} NdArray members`);
  console.log(
    `Adapter capability contract passed: native ${nativeTop} exports/${nativeMethods} `
      + `NdArray members, Wasm ${wasm.join(', ')}.`,
  );
}
