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
const MAX_TIER1_OPERATIONS = 60;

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
      for (const fixtureCase of declaredMatches) selectedOps.add(fixtureCase.op);
    }
  }

  for (const group of groups) {
    if (!fixtureData.cases.some((fixtureCase) => fixtureCase?.group === group)) {
      pushError(errors, `${location}.groups`, `fixture group not found: ${group}`);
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
  const linkedFromTest = testFiles.some(({ absolute }) => readFileSync(absolute, 'utf8').includes(fixtureBasename));
  if (!linkedFromTest) {
    pushError(
      errors,
      location,
      `fixture file ${fixtureEvidence.file} is not referenced by any declared test file.`,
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

export function validateTier1ManifestData(manifest, { root = ROOT } = {}) {
  const errors = [];
  const textCache = new Map();
  const jsonCache = new Map();

  if (!isRecord(manifest)) {
    return { errors: ['manifest: must be a JSON object.'], operationCount: 0, statusCounts: {} };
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

  return { errors, operationCount: operations.length, statusCounts };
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
  console.log(`Tier-1 compatibility manifest passed (${report.operationCount} APIs; ${counts}).`);
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  main();
}
