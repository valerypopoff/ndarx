#!/usr/bin/env node

import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');
const DEFAULT_MANIFEST_PATH = join(ROOT, 'docs', 'tier1-compatibility.json');
const PUBLIC_EXPORT_INVENTORY_PATH = 'js/index.ts';
const PUBLIC_API_CONTRACT_PATH = 'docs/public-api-contract.json';
const STABLE_PARITY_TEST_PATH = 'tests/crossval/alpha-crossval.test.ts';
const STABLE_ENTRYPOINT_SPECIFIER = '../../js/index.js';
const RANDOMIZED_SCHEMA_VERSION = 1;
const RANDOMIZED_ID_VERSION = 'rnd-v1';

export const ALLOWED_COMPATIBILITY_STATUSES = Object.freeze([
  'exists',
  'supported subset',
  'parity-tested',
  'intentional analogue',
  'stub',
  'unsupported',
]);

const REQUIRED_PARITY_BACKENDS = Object.freeze(['native', 'wasm']);
const ALPHA_SUPPORTED_STATUSES = new Set([
  'supported subset',
  'parity-tested',
  'intentional analogue',
]);
const MIN_TIER1_OPERATIONS = 40;
// Keep the reviewed inventory bounded, including the two raw channel reductions.
const MAX_TIER1_OPERATIONS = 120;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function pushError(errors, location, message) {
  errors.push(`${location}: ${message}`);
}

function validateStringArray(value, location, errors, { allowEmpty = false } = {}) {
  if (!Array.isArray(value)) {
    pushError(errors, location, 'must be an array of strings.');
    return [];
  }
  if (!allowEmpty && value.length === 0) {
    pushError(errors, location, 'must not be empty.');
  }
  const valid = [];
  for (let index = 0; index < value.length; index++) {
    if (!isNonEmptyString(value[index])) {
      pushError(errors, `${location}[${index}]`, 'must be a non-empty string.');
    } else {
      valid.push(value[index].trim());
    }
  }
  if (new Set(valid).size !== valid.length) {
    pushError(errors, location, 'must not contain duplicate values.');
  }
  return valid;
}

function resolveRepoFile(root, repoPath, location, errors) {
  if (!isNonEmptyString(repoPath)) {
    pushError(errors, location, 'must be a non-empty repository-relative path.');
    return null;
  }
  if (isAbsolute(repoPath)) {
    pushError(errors, location, 'must be repository-relative, not absolute.');
    return null;
  }

  const absolute = resolve(root, repoPath);
  const rel = relative(root, absolute);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    pushError(errors, location, 'must stay inside the repository root.');
    return null;
  }
  if (!existsSync(absolute)) {
    pushError(errors, location, `referenced file does not exist: ${repoPath}`);
    return null;
  }
  if (!statSync(absolute).isFile()) {
    pushError(errors, location, `referenced path is not a file: ${repoPath}`);
    return null;
  }
  return absolute;
}

function readCachedText(path, cache) {
  if (!cache.has(path)) cache.set(path, readFileSync(path, 'utf8'));
  return cache.get(path);
}

function readCachedJson(path, cache, errors, location) {
  if (cache.has(path)) return cache.get(path);
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    cache.set(path, parsed);
    return parsed;
  } catch (error) {
    pushError(errors, location, `could not parse JSON: ${error.message}`);
    return null;
  }
}

function readPublicExportInventory(root, errors, textCache) {
  const contractPath = join(root, PUBLIC_API_CONTRACT_PATH);
  if (existsSync(contractPath)) {
    const contract = readCachedJson(
      contractPath,
      new Map(),
      errors,
      'exportInventory.contract',
    );
    if (isRecord(contract) && Array.isArray(contract.runtimeExports)) {
      const names = contract.runtimeExports
        .map((record) => isRecord(record) ? record.name : null)
        .filter(isNonEmptyString);
      if (names.length > 0) return new Set(names);
    }
    pushError(
      errors,
      'exportInventory.contract',
      `${PUBLIC_API_CONTRACT_PATH} must contain runtimeExports with non-empty names.`,
    );
    return new Set();
  }

  const inventoryPath = resolveRepoFile(
    root,
    PUBLIC_EXPORT_INVENTORY_PATH,
    'exportInventory',
    errors,
  );
  if (!inventoryPath) return new Set();

  const source = readCachedText(inventoryPath, textCache)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  const exports = new Set();
  const exportBlock = /\bexport\s+(type\s+)?\{([\s\S]*?)\}\s+from\s+['"][^'"]+['"]/g;
  for (const match of source.matchAll(exportBlock)) {
    if (match[1]) continue;
    for (const rawEntry of match[2].split(',')) {
      const entry = rawEntry.trim();
      if (!entry || entry.startsWith('type ')) continue;
      const parsed = entry.match(
        /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/,
      );
      if (parsed) exports.add(parsed[2] ?? parsed[1]);
    }
  }
  for (const match of source.matchAll(
    /\bexport\s+(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g,
  )) {
    exports.add(match[1]);
  }
  if (exports.size === 0) {
    pushError(
      errors,
      'exportInventory',
      `could not find public value exports in ${PUBLIC_EXPORT_INVENTORY_PATH}.`,
    );
  }
  return exports;
}

function commandForcesWasm(command, scriptSource) {
  const directEnvironment =
    /(?:^|[\s;&])(?:\$env:)?NDARX_FORCE_WASM\s*=\s*['"]?1['"]?(?=$|[\s;&])/i.test(
      command,
    );
  const forceFlag = /(?:^|\s)--force-wasm(?=$|\s)/.test(command);
  const scriptHandlesForceFlag =
    scriptSource.includes('--force-wasm') &&
    scriptSource.includes('NDARX_FORCE_WASM');
  return directEnvironment || (forceFlag && scriptHandlesForceFlag);
}

function validateBackendRunners(manifest, root, errors, textCache) {
  const runners = manifest.backendRunners;
  if (!isRecord(runners)) {
    pushError(errors, 'backendRunners', 'must be an object keyed by backend name.');
    return new Set();
  }

  const names = new Set();
  for (const [name, runner] of Object.entries(runners)) {
    const location = `backendRunners.${name}`;
    names.add(name);
    if (!isRecord(runner)) {
      pushError(errors, location, 'must be an object.');
      continue;
    }
    if (!isNonEmptyString(runner.command)) {
      pushError(errors, `${location}.command`, 'must be a non-empty command string.');
    }
    const script = resolveRepoFile(root, runner.script, `${location}.script`, errors);
    if (script && isNonEmptyString(runner.command)) {
      const normalizedScript = runner.script.replaceAll('\\', '/');
      if (!runner.command.replaceAll('\\', '/').includes(normalizedScript)) {
        pushError(errors, `${location}.command`, `must invoke ${runner.script}.`);
      }
      if (
        name === 'wasm' &&
        !commandForcesWasm(runner.command, readCachedText(script, textCache))
      ) {
        pushError(
          errors,
          `${location}.command`,
          'must actually force Wasm with --force-wasm or NDARX_FORCE_WASM=1.',
        );
      }
    }
  }

  for (const required of REQUIRED_PARITY_BACKENDS) {
    if (!names.has(required)) {
      pushError(errors, 'backendRunners', `missing required parity backend "${required}".`);
    }
  }
  return names;
}

function validateTestEvidence(tests, location, root, errors, textCache) {
  if (!Array.isArray(tests) || tests.length === 0) {
    pushError(errors, location, 'must contain at least one concrete test-file reference.');
    return [];
  }

  const files = [];
  for (let index = 0; index < tests.length; index++) {
    const test = tests[index];
    const at = `${location}[${index}]`;
    if (!isRecord(test)) {
      pushError(errors, at, 'must be an object.');
      continue;
    }
    const absolute = resolveRepoFile(root, test.file, `${at}.file`, errors);
    const contains = validateStringArray(test.contains, `${at}.contains`, errors);
    if (!absolute) continue;
    files.push({ repoPath: test.file, absolute });
    const source = readCachedText(absolute, textCache);
    for (const marker of contains) {
      if (!source.includes(marker)) {
        pushError(errors, `${at}.contains`, `test marker not found in ${test.file}: ${JSON.stringify(marker)}`);
      }
    }
  }
  return files;
}

function importedModuleSpecifiers(source) {
  return [...source.matchAll(
    /\b(?:from\s*|import\s*(?:\(\s*)?)['"]([^'"]+)['"]/g,
  )].map((match) => match[1]);
}

function isStableRootEvidenceFile(absolute, textCache) {
  const moduleSpecifiers = importedModuleSpecifiers(readCachedText(absolute, textCache));
  return moduleSpecifiers.includes(STABLE_ENTRYPOINT_SPECIFIER)
    && !moduleSpecifiers.some((specifier) => specifier.includes('experimental'));
}

function validateStableParityRunner(root, errors, textCache) {
  const runner = resolveRepoFile(
    root,
    STABLE_PARITY_TEST_PATH,
    'stableParityRunner',
    errors,
  );
  if (!runner) return;

  const source = readCachedText(runner, textCache);
  const moduleSpecifiers = importedModuleSpecifiers(source);

  if (!moduleSpecifiers.includes(STABLE_ENTRYPOINT_SPECIFIER)) {
    pushError(
      errors,
      'stableParityRunner',
      `must import the supported entry point ${JSON.stringify(STABLE_ENTRYPOINT_SPECIFIER)}.`,
    );
  }
  const experimentalImports = moduleSpecifiers.filter((specifier) =>
    specifier.includes('experimental'));
  if (experimentalImports.length > 0) {
    pushError(
      errors,
      'stableParityRunner',
      `must not import an experimental entry point: ${experimentalImports.join(', ')}.`,
    );
  }
}

function validateNumpyFixtures({
  fixtureEvidence,
  location,
  root,
  errors,
  jsonCache,
  testFiles,
  numpyReferenceFixtureFile,
  numpyReferenceVersion,
}) {
  if (!isRecord(fixtureEvidence)) {
    pushError(errors, location, 'is required for parity-tested operations.');
    return;
  }

  const fixturePath = resolveRepoFile(root, fixtureEvidence.file, `${location}.file`, errors);
  const ids = validateStringArray(fixtureEvidence.ids, `${location}.ids`, errors);
  const groups = validateStringArray(fixtureEvidence.groups, `${location}.groups`, errors);
  const ops = validateStringArray(fixtureEvidence.ops, `${location}.ops`, errors);
  if (typeof numpyReferenceFixtureFile === 'string'
      && isNonEmptyString(fixtureEvidence.file)
      && fixtureEvidence.file !== numpyReferenceFixtureFile) {
    pushError(
      errors,
      `${location}.file`,
      `must match numpyReference.fixtureFile ${JSON.stringify(numpyReferenceFixtureFile)}.`,
    );
  }
  if (!fixturePath) return;

  const fixtureData = readCachedJson(fixturePath, jsonCache, errors, `${location}.file`);
  if (!isRecord(fixtureData)) return;
  if (fixtureData.numpy_version !== numpyReferenceVersion) {
    pushError(
      errors,
      `${location}.file`,
      `NumPy version ${JSON.stringify(fixtureData.numpy_version)} does not match manifest reference ${JSON.stringify(numpyReferenceVersion)}.`,
    );
  }
  if (!Array.isArray(fixtureData.cases)) {
    pushError(errors, `${location}.file`, 'fixture JSON must contain a cases array.');
    return;
  }

  const casesById = new Map();
  for (const fixtureCase of fixtureData.cases) {
    if (!isRecord(fixtureCase) || !isNonEmptyString(fixtureCase.id)) continue;
    const matches = casesById.get(fixtureCase.id) ?? [];
    matches.push(fixtureCase);
    casesById.set(fixtureCase.id, matches);
  }

  const selectedGroups = new Set();
  const selectedOps = new Set();
  for (const id of ids) {
    const matches = casesById.get(id) ?? [];
    if (matches.length === 0) {
      pushError(errors, `${location}.ids`, `fixture id not found in ${fixtureEvidence.file}: ${id}`);
      continue;
    }
    if (matches.length > 1) {
      pushError(
        errors,
        `${location}.ids`,
        `fixture id occurs more than once in ${fixtureEvidence.file}: ${id}`,
      );
      continue;
    }
    const declaredMatches = matches.filter(
      (fixtureCase) =>
        groups.includes(fixtureCase.group) && ops.includes(fixtureCase.op),
    );
    if (declaredMatches.length === 0) {
      const actual = matches.map((fixtureCase) => `${fixtureCase.group}/${fixtureCase.op}`).join(', ');
      pushError(
        errors,
        `${location}.ids`,
        `fixture ${id} has ${actual}; expected a declared group and op.`,
      );
    } else {
      for (const fixtureCase of declaredMatches) {
        selectedGroups.add(fixtureCase.group);
        selectedOps.add(fixtureCase.op);
      }
    }
  }

  for (const group of groups) {
    if (!fixtureData.cases.some((fixtureCase) => fixtureCase?.group === group)) {
      pushError(errors, `${location}.groups`, `fixture group not found: ${group}`);
    }
    if (!selectedGroups.has(group)) {
      pushError(
        errors,
        `${location}.groups`,
        `declared fixture group is not covered by selected fixture ids: ${group}`,
      );
    }
  }
  for (const op of ops) {
    if (!fixtureData.cases.some((fixtureCase) => fixtureCase?.op === op)) {
      pushError(errors, `${location}.ops`, `fixture op not found: ${op}`);
    }
    if (!selectedOps.has(op)) {
      pushError(
        errors,
        `${location}.ops`,
        `declared fixture op is not covered by selected fixture ids: ${op}`,
      );
    }
  }

  const fixtureBasename = basename(fixtureEvidence.file);
  const linkedFromTest = testFiles.some(({ absolute }) => {
    const source = readFileSync(absolute, 'utf8');
    return source.includes(fixtureBasename)
      || (fixtureEvidence.file === numpyReferenceFixtureFile
        && /\bmanifest\.numpyReference\?\.fixtureFile\b/.test(source));
  });
  if (!linkedFromTest) {
    pushError(
      errors,
      location,
      `fixture file ${fixtureEvidence.file} is not referenced or manifest-derived by any declared test file.`,
    );
  }
}

function validateNumpyReference(manifest, root, errors, jsonCache) {
  if (!isRecord(manifest.numpyReference)) {
    pushError(errors, 'numpyReference.version', 'must be a non-empty string.');
    pushError(
      errors,
      'numpyReference.fixtureFile',
      'must be a non-empty repository-relative path.',
    );
    return null;
  }

  const { version, fixtureFile } = manifest.numpyReference;
  if (!isNonEmptyString(version)) {
    pushError(errors, 'numpyReference.version', 'must be a non-empty string.');
  }
  const fixturePath = resolveRepoFile(
    root,
    fixtureFile,
    'numpyReference.fixtureFile',
    errors,
  );
  if (!fixturePath) return null;

  const fixtureData = readCachedJson(
    fixturePath,
    jsonCache,
    errors,
    'numpyReference.fixtureFile',
  );
  if (!isRecord(fixtureData)) return null;
  if (fixtureData.numpy_version !== version) {
    pushError(
      errors,
      'numpyReference.fixtureFile',
      `NumPy version ${JSON.stringify(fixtureData.numpy_version)} does not match reference ${JSON.stringify(version)}.`,
    );
  }
  if (!Array.isArray(fixtureData.cases)) {
    pushError(errors, 'numpyReference.fixtureFile', 'fixture JSON must contain a cases array.');
  } else if (!Number.isSafeInteger(fixtureData.total_cases)
      || fixtureData.total_cases !== fixtureData.cases.length) {
    pushError(
      errors,
      'numpyReference.fixtureFile',
      `total_cases must equal the loaded case count (metadata=${JSON.stringify(fixtureData.total_cases)}, loaded=${fixtureData.cases.length}).`,
    );
  }

  return isNonEmptyString(fixtureFile) ? fixtureFile : null;
}

function slugifyRandomizedId(value) {
  return String(value)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
}

function numericLeafCount(value) {
  let total = 0;
  const pending = [value];
  const seenContainers = new WeakSet();
  while (pending.length > 0) {
    const candidate = pending.pop();
    if (Array.isArray(candidate)) {
      if (seenContainers.has(candidate)) continue;
      seenContainers.add(candidate);
      for (const entry of candidate) pending.push(entry);
    } else if (isRecord(candidate)) {
      if (seenContainers.has(candidate)) continue;
      seenContainers.add(candidate);
      for (const entry of Object.values(candidate)) pending.push(entry);
    } else if (typeof candidate === 'number' || typeof candidate === 'string') {
      total += 1;
    }
  }
  return total;
}

function maxOperandLeaves(args) {
  let maximum = 0;
  for (const value of Object.values(args)) {
    maximum = Math.max(maximum, numericLeafCount(value));
  }
  return maximum;
}

function validateShape(shape, location, maxElements, maxRank, errors) {
  if (!Array.isArray(shape)
      || !shape.every((extent) => Number.isSafeInteger(extent) && extent >= 0)) {
    pushError(errors, location, 'must contain only non-negative safe-integer extents.');
    return null;
  }
  if (shape.length > maxRank) {
    pushError(errors, location, `rank exceeds randomizedReference.maxRank (${maxRank}).`);
  }
  let elements = 1;
  for (const extent of shape) {
    elements *= extent;
    if (!Number.isSafeInteger(elements) || elements > maxElements) break;
  }
  if (!Number.isSafeInteger(elements) || elements > maxElements) {
    pushError(
      errors,
      location,
      `shape exceeds randomizedReference.maxOperandElements (${maxElements}).`,
    );
  }
  return elements;
}

function arrayRankExceeds(value, maxRank) {
  const pending = [[value, 1]];
  const seenArrays = new WeakSet();
  while (pending.length > 0) {
    const [candidate, rank] = pending.pop();
    if (rank > maxRank) return true;
    if (seenArrays.has(candidate)) return true;
    seenArrays.add(candidate);
    for (const entry of candidate) {
      if (Array.isArray(entry)) pending.push([entry, rank + 1]);
    }
  }
  return false;
}

function validateRandomizedShapes(value, location, maxElements, maxRank, errors) {
  const pending = [[value, location]];
  const seenContainers = new WeakSet();
  while (pending.length > 0) {
    const [candidate, candidateLocation] = pending.pop();
    if ((Array.isArray(candidate) || isRecord(candidate)) && seenContainers.has(candidate)) {
      pushError(errors, candidateLocation, 'must not contain cyclic or shared container references.');
      continue;
    }
    if (Array.isArray(candidate) || isRecord(candidate)) seenContainers.add(candidate);
    if (Array.isArray(candidate)) {
      if (arrayRankExceeds(candidate, maxRank)) {
        pushError(
          errors,
          candidateLocation,
          `nested array rank exceeds randomizedReference.maxRank (${maxRank}).`,
        );
        continue;
      }
      for (let index = 0; index < candidate.length; index += 1) {
        pending.push([candidate[index], `${candidateLocation}[${index}]`]);
      }
      continue;
    }
    if (!isRecord(candidate)) continue;
    for (const [key, child] of Object.entries(candidate)) {
      if (key === 'shape' || key.endsWith('_shape')) {
        validateShape(child, `${candidateLocation}.${key}`, maxElements, maxRank, errors);
      } else {
        pending.push([child, `${candidateLocation}.${key}`]);
      }
    }
  }
}

const RANDOMIZED_NUMBER_TOKENS = new Set([
  'NaN',
  'Inf',
  '-Inf',
  'Infinity',
  '-Infinity',
  '-0',
]);

function isFixtureNumber(value) {
  return (typeof value === 'number' && Number.isFinite(value))
    || (typeof value === 'string' && RANDOMIZED_NUMBER_TOKENS.has(value));
}

function validateRandomizedExpected(expected, location, maxElements, maxRank, errors) {
  if (!isRecord(expected)) {
    pushError(errors, location, 'must be an object.');
    return;
  }

  const hasScalar = Object.hasOwn(expected, 'scalar');
  const hasNested = Object.hasOwn(expected, 'nested');
  const hasArrayField = ['shape', 'dtype', 'values'].some((field) => Object.hasOwn(expected, field));
  const kindCount = Number(hasScalar) + Number(hasNested) + Number(hasArrayField);
  if (kindCount !== 1) {
    pushError(errors, location, 'must declare exactly one scalar, nested, or array result shape.');
    return;
  }

  if (hasScalar) {
    if (expected.scalar !== true) {
      pushError(errors, `${location}.scalar`, 'must equal true.');
    }
    if (!isFixtureNumber(expected.value)) {
      pushError(errors, `${location}.value`, 'must be a finite number or supported number token.');
    }
    return;
  }
  if (hasNested) {
    validateRandomizedShapes(expected.nested, `${location}.nested`, maxElements, maxRank, errors);
    return;
  }

  const elements = validateShape(
    expected.shape,
    `${location}.shape`,
    maxElements,
    maxRank,
    errors,
  );
  if (!isNonEmptyString(expected.dtype)) {
    pushError(errors, `${location}.dtype`, 'must be a non-empty string.');
  }
  if (!Array.isArray(expected.values)) {
    pushError(errors, `${location}.values`, 'must be an array.');
  } else {
    for (let index = 0; index < expected.values.length; index += 1) {
      if (!isFixtureNumber(expected.values[index])) {
        pushError(
          errors,
          `${location}.values[${index}]`,
          'must be a finite number or supported number token.',
        );
      }
    }
    if (elements !== null && elements !== expected.values.length) {
      pushError(
        errors,
        `${location}.values`,
        `length must match shape product ${elements} (found ${expected.values.length}).`,
      );
    }
  }
}

function expectedRandomizedComparison(api, expected) {
  if (api === 'argmin' || api === 'argmax') return { rtol: 0, atol: 0 };
  if (isRecord(expected) && expected.dtype === 'float32') return { rtol: 1e-5, atol: 1e-6 };
  if (isRecord(expected)
      && (expected.dtype === 'float64'
        || expected.dtype === 'float16'
        || expected.scalar === true)) {
    return { rtol: 1e-7, atol: 1e-14 };
  }
  return { rtol: 0, atol: 0 };
}

function serializedByteLength(value) {
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === 'string' ? Buffer.byteLength(serialized, 'utf8') : null;
  } catch {
    return null;
  }
}

/**
 * Validate the manifest-bounded randomized oracle without reading or writing files.
 * Tests inject mutated manifest/corpus values through this boundary; the repository
 * wrapper below owns path containment and source-import checks.
 */
export function validateRandomizedAlphaContractData(
  manifest,
  corpus,
  { testSource = null, directCorpus = null } = {},
) {
  const errors = [];
  const reference = isRecord(manifest) ? manifest.randomizedReference : null;
  if (!isRecord(reference)) {
    return {
      errors: ['randomizedReference: must be an object.'],
      caseCount: 0,
      familyCount: 0,
    };
  }

  if (reference.schemaVersion !== RANDOMIZED_SCHEMA_VERSION) {
    pushError(errors, 'randomizedReference.schemaVersion', `must equal ${RANDOMIZED_SCHEMA_VERSION}.`);
  }
  if (!isNonEmptyString(reference.numpyVersion)
      || reference.numpyVersion !== manifest.numpyReference?.version) {
    pushError(
      errors,
      'randomizedReference.numpyVersion',
      'must match numpyReference.version.',
    );
  }
  for (const field of ['fixtureFile', 'generator', 'testFile', 'rng', 'seedSet']) {
    if (!isNonEmptyString(reference[field])) {
      pushError(errors, `randomizedReference.${field}`, 'must be a non-empty string.');
    }
  }
  if (reference.rng !== 'PCG64') {
    pushError(errors, 'randomizedReference.rng', 'must equal "PCG64".');
  }
  for (const field of ['totalCases', 'maxOperandElements', 'maxRank', 'maxRecordBytes']) {
    if (!Number.isSafeInteger(reference[field]) || reference[field] <= 0) {
      pushError(errors, `randomizedReference.${field}`, 'must be a positive safe integer.');
    }
  }

  const manifestFamilies = new Set(Array.isArray(manifest.families) ? manifest.families : []);
  const parityOperations = Array.isArray(manifest.operations)
    ? manifest.operations.filter((operation) => operation?.status === 'parity-tested')
    : [];
  const parityByApi = new Map(parityOperations.map((operation) => [operation.api, operation]));
  const families = Array.isArray(reference.families) ? reference.families : [];
  if (!Array.isArray(reference.families) || families.length === 0) {
    pushError(errors, 'randomizedReference.families', 'must contain at least one family.');
  }

  const familyById = new Map();
  const familyByApi = new Map();
  const familyBySeed = new Map();
  let declaredTotal = 0;
  for (let familyIndex = 0; familyIndex < families.length; familyIndex += 1) {
    const family = families[familyIndex];
    const location = `randomizedReference.families[${familyIndex}]`;
    if (!isRecord(family)) {
      pushError(errors, location, 'must be an object.');
      continue;
    }
    let ownsFamilyId = false;
    if (!isNonEmptyString(family.id)) {
      pushError(errors, `${location}.id`, 'must be a non-empty string.');
    } else if (familyById.has(family.id)) {
      pushError(errors, `${location}.id`, `duplicate family ID ${JSON.stringify(family.id)}.`);
    } else {
      ownsFamilyId = true;
    }
    if (!isNonEmptyString(family.manifestFamily)
        || !manifestFamilies.has(family.manifestFamily)) {
      pushError(errors, `${location}.manifestFamily`, 'must name a declared Tier-1 family.');
    }
    if (!Number.isSafeInteger(family.seed) || family.seed < 0) {
      pushError(errors, `${location}.seed`, 'must be a non-negative safe integer.');
    } else if (familyBySeed.has(family.seed)) {
      pushError(
        errors,
        `${location}.seed`,
        `duplicates the seed owned by randomized family ${JSON.stringify(familyBySeed.get(family.seed))}.`,
      );
    } else {
      familyBySeed.set(family.seed, family.id);
    }
    if (!Number.isSafeInteger(family.casesPerApi) || family.casesPerApi <= 0) {
      pushError(errors, `${location}.casesPerApi`, 'must be a positive safe integer.');
    }
    const scenarios = validateStringArray(family.scenarios, `${location}.scenarios`, errors);
    const operations = validateStringArray(family.operations, `${location}.operations`, errors);
    if (ownsFamilyId) {
      familyById.set(family.id, {
        ...family,
        index: familyIndex,
        scenarios,
        operations,
      });
    }
    if (Number.isSafeInteger(family.casesPerApi) && family.casesPerApi > 0) {
      declaredTotal += family.casesPerApi * operations.length;
    }
    for (const api of operations) {
      const operation = parityByApi.get(api);
      if (!operation) {
        pushError(errors, `${location}.operations`, `API is not parity-tested: ${api}`);
        continue;
      }
      if (operation.family !== family.manifestFamily) {
        pushError(
          errors,
          `${location}.operations`,
          `${api} belongs to manifest family ${JSON.stringify(operation.family)}, not ${JSON.stringify(family.manifestFamily)}.`,
        );
      }
      if (familyByApi.has(api)) {
        pushError(
          errors,
          `${location}.operations`,
          `${api} is already mapped by randomized family ${JSON.stringify(familyByApi.get(api).id)}.`,
        );
      } else {
        familyByApi.set(api, { ...family, index: familyIndex, scenarios, operations });
      }
    }
  }

  for (const operation of parityOperations) {
    if (!familyByApi.has(operation.api)) {
      pushError(
        errors,
        'randomizedReference.families',
        `parity-tested API has no randomized family mapping: ${operation.api}`,
      );
    }
  }
  if (declaredTotal !== reference.totalCases) {
    pushError(
      errors,
      'randomizedReference.totalCases',
      `family budgets total ${declaredTotal}, expected ${JSON.stringify(reference.totalCases)}.`,
    );
  }

  const directCases = isRecord(directCorpus) && Array.isArray(directCorpus.cases)
    ? directCorpus.cases
    : [];
  if (!isRecord(directCorpus) || !Array.isArray(directCorpus.cases)) {
    pushError(
      errors,
      'randomizedDirectCorpus',
      'must provide the authoritative direct fixture cases used by the manifest.',
    );
  }
  const directCasesById = new Map();
  for (const fixtureCase of directCases) {
    if (!isRecord(fixtureCase) || !isNonEmptyString(fixtureCase.id)) continue;
    const matches = directCasesById.get(fixtureCase.id) ?? [];
    matches.push(fixtureCase);
    directCasesById.set(fixtureCase.id, matches);
  }
  const directPairsByApi = new Map();
  for (const operation of parityOperations) {
    const pairs = new Set();
    const ids = operation.evidence?.numpyFixtures?.ids;
    if (Array.isArray(ids)) {
      for (const id of ids) {
        const matches = directCasesById.get(id) ?? [];
        if (matches.length === 1) {
          pairs.add(`${matches[0].group}\u0000${matches[0].op}`);
        }
      }
    }
    directPairsByApi.set(operation.api, pairs);
  }

  if (!isRecord(corpus)) {
    pushError(errors, 'randomizedCorpus', 'must be an object.');
    return { errors, caseCount: 0, familyCount: familyById.size };
  }
  const metadataChecks = [
    ['schema_version', reference.schemaVersion],
    ['numpy_version', reference.numpyVersion],
    ['generator', reference.generator],
    ['rng', reference.rng],
    ['seed_set', reference.seedSet],
    ['total_cases', reference.totalCases],
  ];
  for (const [field, expected] of metadataChecks) {
    if (corpus[field] !== expected) {
      pushError(
        errors,
        `randomizedCorpus.${field}`,
        `must equal ${JSON.stringify(expected)} (got ${JSON.stringify(corpus[field])}).`,
      );
    }
  }
  const cases = Array.isArray(corpus.cases) ? corpus.cases : [];
  if (!Array.isArray(corpus.cases)) {
    pushError(errors, 'randomizedCorpus.cases', 'must be an array.');
  }
  if (cases.length !== reference.totalCases) {
    pushError(
      errors,
      'randomizedCorpus.cases',
      `must contain ${JSON.stringify(reference.totalCases)} cases (found ${cases.length}).`,
    );
  }

  const seenIds = new Set();
  const countsByApi = new Map();
  const usedScenariosByFamily = new Map();
  let previousOrderKey = null;
  for (let caseIndex = 0; caseIndex < cases.length; caseIndex += 1) {
    const fixtureCase = cases[caseIndex];
    const location = `randomizedCorpus.cases[${caseIndex}]`;
    if (!isRecord(fixtureCase)) {
      pushError(errors, location, 'must be an object.');
      continue;
    }
    const family = familyById.get(fixtureCase.family);
    if (!family) {
      pushError(errors, `${location}.family`, `unknown family ${JSON.stringify(fixtureCase.family)}.`);
      continue;
    }
    const operation = parityByApi.get(fixtureCase.api);
    const apiIndex = family.operations.indexOf(fixtureCase.api);
    if (!operation || apiIndex < 0) {
      pushError(
        errors,
        `${location}.api`,
        `${JSON.stringify(fixtureCase.api)} is not owned by family ${JSON.stringify(family.id)}.`,
      );
      continue;
    }
    if (!isNonEmptyString(fixtureCase.scenario)
        || !family.scenarios.includes(fixtureCase.scenario)) {
      pushError(
        errors,
        `${location}.scenario`,
        `${JSON.stringify(fixtureCase.scenario)} is not declared by family ${JSON.stringify(family.id)}.`,
      );
    } else {
      const used = usedScenariosByFamily.get(family.id) ?? new Set();
      used.add(fixtureCase.scenario);
      usedScenariosByFamily.set(family.id, used);
    }
    if (!Number.isSafeInteger(fixtureCase.draw)
        || fixtureCase.draw < 0
        || fixtureCase.draw >= family.casesPerApi) {
      pushError(errors, `${location}.draw`, `must be in [0, ${family.casesPerApi}).`);
    }
    const expectedSeedId = `${reference.seedSet}:${family.id}:${apiIndex}`;
    if (fixtureCase.seed_id !== expectedSeedId) {
      pushError(
        errors,
        `${location}.seed_id`,
        `must equal ${JSON.stringify(expectedSeedId)}.`,
      );
    }
    const expectedId = `${RANDOMIZED_ID_VERSION}-${slugifyRandomizedId(fixtureCase.api)}-${slugifyRandomizedId(fixtureCase.scenario)}-${String(fixtureCase.draw).padStart(2, '0')}`;
    if (fixtureCase.id !== expectedId) {
      pushError(errors, `${location}.id`, `must equal ${JSON.stringify(expectedId)}.`);
    }
    if (seenIds.has(fixtureCase.id)) {
      pushError(errors, `${location}.id`, `duplicate case ID ${JSON.stringify(fixtureCase.id)}.`);
    }
    seenIds.add(fixtureCase.id);

    const directPair = `${fixtureCase.group}\u0000${fixtureCase.op}`;
    if (!directPairsByApi.get(fixtureCase.api)?.has(directPair)) {
      pushError(
        errors,
        location,
        `${fixtureCase.group}/${fixtureCase.op} is not a selected direct-evidence runner pair for ${fixtureCase.api}.`,
      );
    }
    if (!isRecord(fixtureCase.args)) {
      pushError(errors, `${location}.args`, 'must be an object.');
    } else {
      validateRandomizedShapes(
        fixtureCase.args,
        `${location}.args`,
        reference.maxOperandElements,
        reference.maxRank,
        errors,
      );
      const leaves = maxOperandLeaves(fixtureCase.args);
      if (leaves > reference.maxOperandElements) {
        pushError(
          errors,
          `${location}.args`,
          `contains an operand with ${leaves} values; maximum is ${reference.maxOperandElements}.`,
        );
      }
    }
    validateRandomizedExpected(
      fixtureCase.expected,
      `${location}.expected`,
      reference.maxOperandElements,
      reference.maxRank,
      errors,
    );
    const comparison = fixtureCase.comparison;
    if (!isRecord(comparison)) {
      pushError(errors, `${location}.comparison`, 'must be an object.');
    } else {
      for (const field of ['rtol', 'atol']) {
        if (typeof comparison[field] !== 'number'
            || !Number.isFinite(comparison[field])
            || comparison[field] < 0) {
          pushError(errors, `${location}.comparison.${field}`, 'must be a finite non-negative number.');
        }
      }
      const expectedComparison = expectedRandomizedComparison(
        fixtureCase.api,
        fixtureCase.expected,
      );
      for (const field of ['rtol', 'atol']) {
        if (comparison[field] !== expectedComparison[field]) {
          pushError(
            errors,
            `${location}.comparison.${field}`,
            `must equal ${expectedComparison[field]} for this result policy.`,
          );
        }
      }
      if (comparison.signedZeroExact !== true) {
        pushError(errors, `${location}.comparison.signedZeroExact`, 'must equal true.');
      }
      if (comparison.nanEqual !== true) {
        pushError(errors, `${location}.comparison.nanEqual`, 'must equal true.');
      }
    }
    const recordBytes = serializedByteLength(fixtureCase);
    if (recordBytes === null) {
      pushError(errors, location, 'must be JSON-serializable.');
    } else if (recordBytes > reference.maxRecordBytes) {
      pushError(
        errors,
        location,
        `serialized record exceeds randomizedReference.maxRecordBytes (${reference.maxRecordBytes}).`,
      );
    }

    const orderKey = [family.index, apiIndex, fixtureCase.scenario, fixtureCase.draw]
      .map((part, index) => index < 2 ? String(part).padStart(3, '0') : String(part))
      .join('\u0000');
    if (previousOrderKey !== null && orderKey < previousOrderKey) {
      pushError(errors, location, 'cases must be in canonical family/API/scenario/draw order.');
    }
    previousOrderKey = orderKey;
    const apiDraws = countsByApi.get(fixtureCase.api) ?? new Set();
    if (apiDraws.has(fixtureCase.draw)) {
      pushError(errors, `${location}.draw`, `duplicate draw ${fixtureCase.draw} for ${fixtureCase.api}.`);
    }
    apiDraws.add(fixtureCase.draw);
    countsByApi.set(fixtureCase.api, apiDraws);
  }

  for (const [api, family] of familyByApi) {
    const count = countsByApi.get(api)?.size ?? 0;
    if (count !== family.casesPerApi) {
      pushError(
        errors,
        'randomizedCorpus.cases',
        `${api} has ${count} cases; expected ${family.casesPerApi}.`,
      );
    }
  }
  for (const family of familyById.values()) {
    const used = usedScenariosByFamily.get(family.id) ?? new Set();
    for (const scenario of family.scenarios) {
      if (!used.has(scenario)) {
        pushError(
          errors,
          `randomizedReference.families[${family.index}].scenarios`,
          `declared scenario is unused: ${scenario}`,
        );
      }
    }
  }
  if (typeof testSource === 'string') {
    const fixtureBasename = isNonEmptyString(reference.fixtureFile)
      ? basename(reference.fixtureFile)
      : null;
    const usesManifestFixtureFile = /\bmanifest\.randomizedReference\?\.fixtureFile\b/.test(testSource);
    if (fixtureBasename !== null && !testSource.includes(fixtureBasename) && !usesManifestFixtureFile) {
      pushError(
        errors,
        'randomizedReference.testFile',
        `must reference ${fixtureBasename} or derive it from randomizedReference.fixtureFile.`,
      );
    }
    const moduleSpecifiers = importedModuleSpecifiers(testSource);
    if (!moduleSpecifiers.includes(STABLE_ENTRYPOINT_SPECIFIER)) {
      pushError(
        errors,
        'randomizedReference.testFile',
        `must import the supported entry point ${JSON.stringify(STABLE_ENTRYPOINT_SPECIFIER)}.`,
      );
    }
    if (moduleSpecifiers.some((specifier) => specifier.includes('experimental'))) {
      pushError(errors, 'randomizedReference.testFile', 'must not import an experimental entry point.');
    }
  }

  return { errors, caseCount: cases.length, familyCount: familyById.size };
}

function validateRandomizedReference(
  manifest,
  root,
  errors,
  jsonCache,
  textCache,
  directCorpus,
) {
  const reference = manifest.randomizedReference;
  if (!isRecord(reference)) {
    errors.push(...validateRandomizedAlphaContractData(manifest, null).errors);
    return { caseCount: 0, familyCount: 0 };
  }
  const fixturePath = resolveRepoFile(
    root,
    reference.fixtureFile,
    'randomizedReference.fixtureFile',
    errors,
  );
  resolveRepoFile(root, reference.generator, 'randomizedReference.generator', errors);
  const testPath = resolveRepoFile(
    root,
    reference.testFile,
    'randomizedReference.testFile',
    errors,
  );
  const corpus = fixturePath
    ? readCachedJson(fixturePath, jsonCache, errors, 'randomizedReference.fixtureFile')
    : null;
  const report = validateRandomizedAlphaContractData(manifest, corpus, {
    testSource: testPath ? readCachedText(testPath, textCache) : null,
    directCorpus,
  });
  errors.push(...report.errors);
  return report;
}

export function validateTier1ManifestData(manifest, { root = ROOT } = {}) {
  const errors = [];
  const textCache = new Map();
  const jsonCache = new Map();

  if (!isRecord(manifest)) {
    return {
      errors: ['manifest: must be a JSON object.'],
      operationCount: 0,
      statusCounts: {},
      randomizedCaseCount: 0,
    };
  }
  if (manifest.schemaVersion !== 1) {
    pushError(errors, 'schemaVersion', 'must equal 1.');
  }
  if (!isNonEmptyString(manifest.contract) || manifest.contract !== 'PRODUCT.md#tier-1-operation-families') {
    pushError(errors, 'contract', 'must point to PRODUCT.md#tier-1-operation-families.');
  }
  const numpyReferenceFixtureFile = validateNumpyReference(
    manifest,
    root,
    errors,
    jsonCache,
  );
  const numpyReferenceVersion = isRecord(manifest.numpyReference)
    ? manifest.numpyReference.version
    : undefined;
  const directCorpus = numpyReferenceFixtureFile
    ? jsonCache.get(resolve(root, numpyReferenceFixtureFile)) ?? null
    : null;

  const publicExports = readPublicExportInventory(root, errors, textCache);
  const backendNames = validateBackendRunners(manifest, root, errors, textCache);
  validateStableParityRunner(root, errors, textCache);
  const families = validateStringArray(manifest.families, 'families', errors);
  const familySet = new Set(families);
  const operations = Array.isArray(manifest.operations) ? manifest.operations : [];
  if (!Array.isArray(manifest.operations)) {
    pushError(errors, 'operations', 'must be an array.');
  }
  if (operations.length < MIN_TIER1_OPERATIONS || operations.length > MAX_TIER1_OPERATIONS) {
    pushError(
      errors,
      'operations',
      `must contain ${MIN_TIER1_OPERATIONS}-${MAX_TIER1_OPERATIONS} records for the initial Tier-1 milestone (found ${operations.length}).`,
    );
  }

  const seenApis = new Map();
  const statusCounts = Object.fromEntries(ALLOWED_COMPATIBILITY_STATUSES.map((status) => [status, 0]));

  for (let index = 0; index < operations.length; index++) {
    const operation = operations[index];
    const location = `operations[${index}]`;
    if (!isRecord(operation)) {
      pushError(errors, location, 'must be an object.');
      continue;
    }

    if (!isNonEmptyString(operation.api)) {
      pushError(errors, `${location}.api`, 'must be a non-empty string.');
    } else {
      const api = operation.api.trim();
      if (seenApis.has(api)) {
        pushError(errors, `${location}.api`, `duplicate API ${JSON.stringify(api)}; first declared at operations[${seenApis.get(api)}].`);
      } else {
        seenApis.set(api, index);
      }
      const exportedRoot = api.split('.')[0];
      if (!publicExports.has(exportedRoot)) {
        pushError(
          errors,
          `${location}.api`,
          `API ${JSON.stringify(api)} is absent from public export inventory ${PUBLIC_EXPORT_INVENTORY_PATH}.`,
        );
      }
    }
    if (!isNonEmptyString(operation.numpy)) {
      pushError(errors, `${location}.numpy`, 'must identify the NumPy surface or analogue.');
    }
    if (!isNonEmptyString(operation.family) || !familySet.has(operation.family)) {
      pushError(errors, `${location}.family`, `must be one of the declared families: ${families.join(', ')}.`);
    }
    if (!ALLOWED_COMPATIBILITY_STATUSES.includes(operation.status)) {
      pushError(
        errors,
        `${location}.status`,
        `invalid status ${JSON.stringify(operation.status)}; expected one of: ${ALLOWED_COMPATIBILITY_STATUSES.join(', ')}.`,
      );
    } else {
      statusCounts[operation.status]++;
    }
    if (!isNonEmptyString(operation.scope)) {
      pushError(errors, `${location}.scope`, 'must describe the supported behavior.');
    }

    const support = operation.support;
    if (!isRecord(support)) {
      pushError(errors, `${location}.support`, 'must be an object.');
    } else {
      validateStringArray(support.arguments, `${location}.support.arguments`, errors);
      validateStringArray(support.dtypes, `${location}.support.dtypes`, errors);
      validateStringArray(support.layouts, `${location}.support.layouts`, errors);
      validateStringArray(support.errors, `${location}.support.errors`, errors);
      const supportedBackends = validateStringArray(support.backends, `${location}.support.backends`, errors);
      for (const backend of supportedBackends) {
        if (!backendNames.has(backend)) {
          pushError(errors, `${location}.support.backends`, `unknown backend ${JSON.stringify(backend)}.`);
        }
      }
    }
    validateStringArray(operation.deviations, `${location}.deviations`, errors, { allowEmpty: true });

    const evidence = operation.evidence;
    if (!isRecord(evidence)) {
      pushError(errors, `${location}.evidence`, 'must be an object.');
      continue;
    }
    const testFiles = validateTestEvidence(evidence.tests, `${location}.evidence.tests`, root, errors, textCache);
    if (ALPHA_SUPPORTED_STATUSES.has(operation.status)
        && !testFiles.some(({ absolute }) => isStableRootEvidenceFile(absolute, textCache))) {
      pushError(
        errors,
        `${location}.evidence.tests`,
        'alpha-supported operation must cite a test that imports the supported root without importing experimental.',
      );
    }
    const evidenceBackends = validateStringArray(
      evidence.backends,
      `${location}.evidence.backends`,
      errors,
      { allowEmpty: operation.status !== 'parity-tested' },
    );
    for (const backend of evidenceBackends) {
      if (!backendNames.has(backend)) {
        pushError(errors, `${location}.evidence.backends`, `unknown backend evidence ${JSON.stringify(backend)}.`);
      }
    }

    if (operation.status === 'parity-tested') {
      const citesStableRunner = testFiles.some(({ repoPath }) =>
        repoPath.replaceAll('\\', '/') === STABLE_PARITY_TEST_PATH);
      if (!citesStableRunner) {
        pushError(
          errors,
          `${location}.evidence.tests`,
          `parity-tested operation must cite ${STABLE_PARITY_TEST_PATH}.`,
        );
      }
      for (const backend of REQUIRED_PARITY_BACKENDS) {
        if (!evidenceBackends.includes(backend)) {
          pushError(errors, `${location}.evidence.backends`, `parity-tested operation is missing ${backend} backend evidence.`);
        }
      }
      validateNumpyFixtures({
        fixtureEvidence: evidence.numpyFixtures,
        location: `${location}.evidence.numpyFixtures`,
        root,
        errors,
        jsonCache,
        testFiles,
        numpyReferenceFixtureFile,
        numpyReferenceVersion,
      });
    }
  }

  const randomizedReport = validateRandomizedReference(
    manifest,
    root,
    errors,
    jsonCache,
    textCache,
    directCorpus,
  );

  return {
    errors,
    operationCount: operations.length,
    statusCounts,
    randomizedCaseCount: randomizedReport.caseCount,
  };
}

export function validateTier1Manifest({ root = ROOT, manifestPath = DEFAULT_MANIFEST_PATH } = {}) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    return {
      errors: [`manifest: could not read or parse ${relative(root, manifestPath)}: ${error.message}`],
      operationCount: 0,
      statusCounts: {},
      randomizedCaseCount: 0,
    };
  }
  return validateTier1ManifestData(manifest, { root });
}

function main() {
  const report = validateTier1Manifest();
  if (report.errors.length > 0) {
    console.error('Tier-1 compatibility manifest validation failed:');
    for (const error of report.errors) console.error(`- ${error}`);
    process.exitCode = 1;
    return;
  }

  const counts = ALLOWED_COMPATIBILITY_STATUSES
    .filter((status) => report.statusCounts[status] > 0)
    .map((status) => `${status}=${report.statusCounts[status]}`)
    .join(', ');
  console.log(
    `Tier-1 compatibility manifest passed (${report.operationCount} APIs; ${counts}; `
      + `${report.randomizedCaseCount} randomized cases).`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  main();
}
