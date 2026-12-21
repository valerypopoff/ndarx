#!/usr/bin/env node

/**
 * Verify only explicitly marked, current documentation facts. This is not a
 * prose linter: historical reports and unmarked narrative stay outside scope.
 */

import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const CLAIMS_FILE = 'docs/documentation-claims.json';
const CANONICAL_DOCUMENTS = Object.freeze([
  'README.md',
  'PRODUCT.md',
  'ROADMAP.md',
  'docs/getting-started.md',
  'docs/compatibility.md',
  'docs/runtime-support.md',
  'docs/api-reference.md',
  'docs/alpha-limitations.md',
  'docs/releasing.md',
]);
const MARKER = /<!--\s*ndarx-claim:\s*([a-z0-9-]+)\s*-->([\s\S]*?)<!--\s*\/ndarx-claim\s*-->/g;
const MARKER_TOKEN = /<!--\s*\/?ndarx-claim(?::|\s)/;

function readJson(path, label, errors) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    errors.push(`${label}: could not read valid JSON (${error instanceof Error ? error.message : String(error)})`);
    return null;
  }
}

function requireString(value, label, errors) {
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`${label}: must be a non-empty string`);
    return null;
  }
  return value;
}

function requireArray(value, label, errors) {
  if (!Array.isArray(value)) {
    errors.push(`${label}: must be an array`);
    return [];
  }
  return value;
}

function countByStatus(operations, status) {
  return operations.filter((operation) => operation?.status === status).length;
}

function selectedDirectFixtureCount(manifest) {
  const ids = manifest.operations
    .filter((operation) => operation?.status === 'parity-tested')
    .flatMap((operation) => operation?.evidence?.numpyFixtures?.ids ?? []);
  return new Set(ids).size;
}

function nodeMajorLines(engine, errors) {
  const terms = engine.split('||').map((term) => term.trim()).filter(Boolean);
  const majors = [];
  for (const term of terms) {
    const match = /^>=([0-9]+)\s+<([0-9]+)$/.exec(term);
    if (!match || Number(match[2]) !== Number(match[1]) + 1) {
      errors.push(`package.json.engines.node: unsupported target-major expression ${JSON.stringify(term)}`);
      return null;
    }
    majors.push(`${match[1]}.x`);
  }
  if (majors.length === 0 || new Set(majors).size !== majors.length) {
    errors.push('package.json.engines.node: must declare distinct complete major ranges');
    return null;
  }
  return majors.join(' or ');
}

function rustToolchainVersion(source, errors) {
  const match = /^channel\s*=\s*"([^"]+)"\s*$/m.exec(source);
  if (!match) {
    errors.push('rust-toolchain.toml: missing toolchain.channel');
    return null;
  }
  return match[1];
}

function renderClaim(id, value) {
  const inlineCode = new Set([
    'checkout-package-version',
    'planned-release-version',
    'node-engine-range',
    'rust-toolchain-version',
  ]);
  return inlineCode.has(id) ? `\`${value}\`` : value;
}

export function deriveDocumentationClaims({ root = process.cwd() } = {}) {
  const errors = [];
  const packageJson = readJson(resolve(root, 'package.json'), 'package.json', errors);
  const contract = readJson(resolve(root, 'docs/public-api-contract.json'), 'docs/public-api-contract.json', errors);
  const tier1 = readJson(resolve(root, 'docs/tier1-compatibility.json'), 'docs/tier1-compatibility.json', errors);
  const toolchain = (() => {
    try {
      return readFileSync(resolve(root, 'rust-toolchain.toml'), 'utf8');
    } catch (error) {
      errors.push(`rust-toolchain.toml: could not read (${error instanceof Error ? error.message : String(error)})`);
      return null;
    }
  })();
  if (!packageJson || !contract || !tier1 || toolchain === null) return { claims: new Map(), errors };

  const packageVersion = requireString(packageJson.version, 'package.json.version', errors);
  const engine = requireString(packageJson.engines?.node, 'package.json.engines.node', errors);
  const contractVersion = requireString(contract.contractVersion, 'docs/public-api-contract.json.contractVersion', errors);
  const numpyVersion = requireString(tier1.numpyReference?.version, 'docs/tier1-compatibility.json.numpyReference.version', errors);
  const directFixtureFile = requireString(tier1.numpyReference?.fixtureFile, 'docs/tier1-compatibility.json.numpyReference.fixtureFile', errors);
  const randomizedFixtureFile = requireString(tier1.randomizedReference?.fixtureFile, 'docs/tier1-compatibility.json.randomizedReference.fixtureFile', errors);
  const operations = requireArray(tier1.operations, 'docs/tier1-compatibility.json.operations', errors);
  const runtimeExports = requireArray(contract.runtimeExports, 'docs/public-api-contract.json.runtimeExports', errors);
  const typeExports = requireArray(contract.typeExports, 'docs/public-api-contract.json.typeExports', errors);
  const members = requireArray(contract.supportedArrayMembers, 'docs/public-api-contract.json.supportedArrayMembers', errors);
  const families = requireArray(tier1.randomizedReference?.families, 'docs/tier1-compatibility.json.randomizedReference.families', errors);
  const directCorpus = directFixtureFile
    ? readJson(resolve(root, directFixtureFile), directFixtureFile, errors)
    : null;
  const randomizedCorpus = randomizedFixtureFile
    ? readJson(resolve(root, randomizedFixtureFile), randomizedFixtureFile, errors)
    : null;
  if (!directCorpus || !randomizedCorpus) return { claims: new Map(), errors };

  if (directCorpus.numpy_version !== numpyVersion || randomizedCorpus.numpy_version !== numpyVersion) {
    errors.push('fixture corpora: NumPy versions must match docs/tier1-compatibility.json.numpyReference.version');
  }
  const directCases = directCorpus.total_cases;
  const randomizedCases = randomizedCorpus.total_cases;
  if (!Number.isSafeInteger(directCases) || directCases !== directCorpus.cases?.length) {
    errors.push('direct fixture corpus: total_cases must equal the loaded case count');
  }
  if (!Number.isSafeInteger(randomizedCases) || randomizedCases !== randomizedCorpus.cases?.length) {
    errors.push('randomized fixture corpus: total_cases must equal the loaded case count');
  }
  if (tier1.randomizedReference?.totalCases !== randomizedCases) {
    errors.push('randomized fixture corpus: total_cases must match randomizedReference.totalCases');
  }

  const claims = new Map();
  const add = (id, value) => {
    if (value !== null && value !== undefined) claims.set(id, renderClaim(id, String(value)));
  };
  add('checkout-package-version', packageVersion);
  add('planned-release-version', contractVersion);
  add('node-engine-range', engine);
  add('node-target-majors', engine ? nodeMajorLines(engine, errors) : null);
  add('rust-toolchain-version', rustToolchainVersion(toolchain, errors));
  add('numpy-oracle-version', numpyVersion);
  add('tier1-operation-count', operations.length);
  add('parity-tested-count', countByStatus(operations, 'parity-tested'));
  add('supported-subset-count', countByStatus(operations, 'supported subset'));
  add('intentional-analogue-count', countByStatus(operations, 'intentional analogue'));
  add('runtime-export-count', runtimeExports.length);
  add('type-export-count', typeExports.length);
  add('supported-array-member-count', members.length);
  add('direct-alpha-selection-count', selectedDirectFixtureCount(tier1));
  add('direct-fixture-case-count', directCases);
  add('randomized-case-count', randomizedCases);
  add('randomized-family-count', families.length);
  return { claims, errors };
}

function validateConfiguration(config, errors) {
  if (!config || config.schemaVersion !== 1 || !Array.isArray(config.documents)) {
    errors.push('documentation claims configuration: schemaVersion must equal 1 and documents must be an array');
    return [];
  }
  const seenDocuments = new Set();
  const declared = [];
  for (const [index, entry] of config.documents.entries()) {
    const location = `documentation claims configuration documents[${index}]`;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`${location}: must be an object`);
      continue;
    }
    if (!CANONICAL_DOCUMENTS.includes(entry.path)) {
      errors.push(`${location}.path: must be one of the canonical documentation paths`);
      continue;
    }
    if (seenDocuments.has(entry.path)) {
      errors.push(`${location}.path: duplicate document ${entry.path}`);
      continue;
    }
    seenDocuments.add(entry.path);
    if (!Array.isArray(entry.claims) || entry.claims.length === 0
        || entry.claims.some((claim) => typeof claim !== 'string' || claim.length === 0)) {
      errors.push(`${location}.claims: must be a non-empty array of claim IDs`);
      continue;
    }
    if (new Set(entry.claims).size !== entry.claims.length) {
      errors.push(`${location}.claims: must not contain duplicate claim IDs`);
      continue;
    }
    declared.push(entry);
  }
  for (const path of CANONICAL_DOCUMENTS) {
    if (!seenDocuments.has(path)) errors.push(`documentation claims configuration: missing canonical document ${path}`);
  }
  return declared;
}

export function validateDocumentationClaims({ root = process.cwd() } = {}) {
  const errors = [];
  const config = readJson(resolve(root, CLAIMS_FILE), CLAIMS_FILE, errors);
  const documents = validateConfiguration(config, errors);
  const { claims, errors: derivationErrors } = deriveDocumentationClaims({ root });
  errors.push(...derivationErrors);

  let markerCount = 0;
  for (const document of documents) {
    const path = resolve(root, document.path);
    if (relative(root, path).startsWith('..')) {
      errors.push(`${document.path}: resolved outside the repository`);
      continue;
    }
    let source;
    try {
      source = readFileSync(path, 'utf8');
    } catch (error) {
      errors.push(`${document.path}: could not read (${error instanceof Error ? error.message : String(error)})`);
      continue;
    }
    const markers = new Map();
    let match;
    MARKER.lastIndex = 0;
    while ((match = MARKER.exec(source)) !== null) {
      const [, id, value] = match;
      const values = markers.get(id) ?? [];
      values.push(value);
      markers.set(id, values);
      markerCount += 1;
    }
    const stripped = source.replace(MARKER, '');
    if (MARKER_TOKEN.test(stripped)) {
      errors.push(`${document.path}: contains an unclosed or malformed ndarx-claim marker`);
    }
    for (const [id, values] of markers) {
      if (!document.claims.includes(id)) {
        errors.push(`${document.path}: marker ${id} is not declared in ${CLAIMS_FILE}`);
      }
      if (values.length !== 1) errors.push(`${document.path}: marker ${id} must occur exactly once`);
    }
    for (const id of document.claims) {
      const expected = claims.get(id);
      if (expected === undefined) {
        errors.push(`${document.path}: claim ${id} is unknown or could not be derived`);
        continue;
      }
      const values = markers.get(id) ?? [];
      if (values.length !== 1) {
        errors.push(`${document.path}: required marker ${id} must occur exactly once`);
      } else if (values[0] !== expected) {
        errors.push(`${document.path}: marker ${id} is ${JSON.stringify(values[0])}, expected ${JSON.stringify(expected)}`);
      }
    }
  }
  return { errors, documentCount: documents.length, markerCount };
}

function main() {
  const report = validateDocumentationClaims();
  if (report.errors.length > 0) {
    throw new Error(`Documentation claim validation failed:\n- ${report.errors.join('\n- ')}`);
  }
  console.log(`Documentation claims passed (${report.documentCount} canonical documents, ${report.markerCount} markers).`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
