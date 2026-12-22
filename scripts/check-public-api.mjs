#!/usr/bin/env node

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve(import.meta.dirname, '..');
const DIST_INDEX = join(ROOT, 'dist', 'index.js');
const DIST_EXPERIMENTAL = join(ROOT, 'dist', 'experimental.js');
const DIST_DECLARATION = join(ROOT, 'dist', 'index.d.ts');
const CONTRACT_PATH = join(ROOT, 'docs', 'public-api-contract.json');
const COMPATIBILITY_PATH = join(ROOT, 'docs', 'tier1-compatibility.json');
const require = createRequire(import.meta.url);
const ts = require('typescript');

const contract = JSON.parse(readFileSync(CONTRACT_PATH, 'utf8'));
const compatibility = JSON.parse(readFileSync(COMPATIBILITY_PATH, 'utf8'));

const fail = (messages) => {
  for (const message of messages) console.error(`- ${message}`);
  process.exit(1);
};

const sortedUnique = (values, label) => {
  const sorted = [...values].sort((a, b) => a.localeCompare(b));
  const duplicates = sorted.filter((value, index) => index > 0 && value === sorted[index - 1]);
  if (duplicates.length > 0) fail([`${label} contains duplicates: ${[...new Set(duplicates)].join(', ')}`]);
  return sorted;
};

const compareSnapshot = (actual, expected, label) => {
  const actualSorted = sortedUnique(actual, `${label} actual inventory`);
  const expectedSorted = sortedUnique(expected, `${label} contract inventory`);
  const missing = expectedSorted.filter((name) => !actualSorted.includes(name));
  const unexpected = actualSorted.filter((name) => !expectedSorted.includes(name));
  if (missing.length > 0 || unexpected.length > 0) {
    fail([
      `${label} differs from docs/public-api-contract.json`,
      ...(missing.length > 0 ? [`missing: ${missing.join(', ')}`] : []),
      ...(unexpected.length > 0 ? [`unexpected: ${unexpected.join(', ')}`] : []),
    ]);
  }
};

const requireSortedContract = (values, label) => {
  sortedUnique(values, label);
  const sorted = [...values].sort();
  if (values.some((value, index) => value !== sorted[index])) {
    fail([`${label} must be sorted for reviewable snapshots`]);
  }
};

if (contract.schemaVersion !== 1) fail([`unsupported public API schemaVersion ${contract.schemaVersion}`]);
if (!existsSync(DIST_INDEX) || !existsSync(DIST_EXPERIMENTAL) || !existsSync(DIST_DECLARATION)) {
  fail(['generated declarations/runtime are missing; run npm run build:ts before npm run api:check']);
}

const runtimeRecords = contract.runtimeExports;
if (!Array.isArray(runtimeRecords) || runtimeRecords.length === 0) {
  fail(['runtimeExports must be a non-empty array']);
}
const supportedArrayMembers = contract.supportedArrayMembers;
if (!Array.isArray(supportedArrayMembers) || supportedArrayMembers.length === 0) {
  fail(['supportedArrayMembers must be a non-empty array']);
}

const compatibilityRecords = new Map(
  compatibility.operations.map((record) => [record.api, record]),
);
for (const record of runtimeRecords) {
  if (typeof record.compatibilityRecord !== 'string') continue;
  const compatibilityRecord = compatibilityRecords.get(record.compatibilityRecord);
  if (!compatibilityRecord) {
    fail([
      `runtime export ${record.name} references missing compatibility record ${record.compatibilityRecord}`,
    ]);
  }
  if (['exists', 'stub', 'unsupported'].includes(compatibilityRecord.status)) {
    fail([
      `runtime export ${record.name} references unsupported status ${compatibilityRecord.status}`,
    ]);
  }
}
for (const [index, record] of supportedArrayMembers.entries()) {
  if (!record || typeof record.name !== 'string' || record.name.length === 0) {
    fail([`supportedArrayMembers[${index}] must have a non-empty name`]);
  }
  if (!['method', 'property'].includes(record.kind)) {
    fail([`supported array member ${record.name} has invalid kind ${String(record.kind)}`]);
  }
  if (!['conversion', 'diagnostic', 'metadata', 'observation', 'operation'].includes(record.category)) {
    fail([`supported array member ${record.name} has invalid category ${String(record.category)}`]);
  }
  const scope = compatibilityRecords.get(record.compatibilityRecord)?.scope ?? record.scope;
  if (typeof scope !== 'string' || scope.length === 0) {
    fail([`supported array member ${record.name} must declare a non-empty scope`]);
  }
  if (record.stability !== 'beta') {
    fail([`supported array member ${record.name} must declare beta stability`]);
  }
  if (record.category === 'operation' && typeof record.compatibilityRecord !== 'string') {
    fail([`supported array operation ${record.name} must reference a compatibility record`]);
  }
  if (typeof record.compatibilityRecord === 'string') {
    const compatibilityRecord = compatibilityRecords.get(record.compatibilityRecord);
    if (!compatibilityRecord) {
      fail([
        `supported array member ${record.name} references missing compatibility record ${record.compatibilityRecord}`,
      ]);
    }
    if (['exists', 'stub', 'unsupported'].includes(compatibilityRecord.status)) {
      fail([
        `supported array member ${record.name} references unsupported status ${compatibilityRecord.status}`,
      ]);
    }
  } else if (record.compatibilityRecord !== null) {
    fail([`supported array member ${record.name} compatibilityRecord must be a string or null`]);
  }
}
for (const [index, record] of runtimeRecords.entries()) {
  if (!record || typeof record.name !== 'string' || record.name.length === 0) {
    fail([`runtimeExports[${index}] must have a non-empty name`]);
  }
  if (!['conversion', 'diagnostic', 'error', 'instance-token', 'operation'].includes(record.category)) {
    fail([`runtime export ${record.name} has invalid category ${String(record.category)}`]);
  }
  const linkedScope = typeof record.compatibilityRecord === 'string'
    ? compatibilityRecords.get(record.compatibilityRecord)?.scope
    : undefined;
  if ((typeof record.scope !== 'string' || record.scope.length === 0)
      && (typeof linkedScope !== 'string' || linkedScope.length === 0)) {
    fail([`runtime export ${record.name} must declare a non-empty scope`]);
  }
  if (record.stability !== 'beta') {
    fail([`runtime export ${record.name} must declare beta stability`]);
  }
  if (['operation', 'conversion'].includes(record.category)
      && typeof record.compatibilityRecord !== 'string') {
    fail([`runtime export ${record.name} must reference a compatibility record`]);
  }
}

const expectedRuntime = runtimeRecords.map((record) => record.name);
requireSortedContract(expectedRuntime, 'runtime contract inventory');
requireSortedContract(contract.typeExports, 'type contract inventory');
requireSortedContract(
  supportedArrayMembers.map((record) => record.name),
  'supported array member inventory',
);

// Check CommonJS before loading the experimental module, which intentionally
// installs prototype compatibility methods on the shared backend constructor.
const cjs = require(DIST_INDEX);
compareSnapshot(Object.keys(cjs), expectedRuntime, 'CommonJS exports');

const array = cjs.array([1]);
const expectedArrayMembers = supportedArrayMembers.map((record) => record.name);
compareSnapshot(Reflect.ownKeys(array), expectedArrayMembers, 'supported runtime array members');
compareSnapshot(
  Reflect.ownKeys(Object.getPrototypeOf(array)),
  expectedArrayMembers,
  'supported runtime array prototype members',
);
if (Object.getPrototypeOf(Object.getPrototypeOf(array)) !== null) {
  fail(['supported runtime array prototype must be null-rooted']);
}
if (!(array instanceof cjs.NdArray)) {
  fail(['supported runtime array must satisfy the exported NdArray instance token']);
}
try {
  Reflect.construct(cjs.NdArray, []);
  fail(['NdArray instance token must not be directly constructible']);
} catch (error) {
  if (error?.code !== 'NDARX_E_TYPE') throw error;
}
for (const record of supportedArrayMembers) {
  const value = array[record.name];
  const actualKind = typeof value === 'function' ? 'method' : 'property';
  if (actualKind !== record.kind) {
    fail([`supported runtime array member ${record.name} is a ${actualKind}; contract records ${record.kind}`]);
  }
}
if (!Object.isFrozen(array.shape) || !Object.isFrozen(array.strides)) {
  fail(['supported shape and strides snapshots must be immutable']);
}
if (array.shape !== array.shape || array.strides !== array.strides) {
  fail(['supported shape and strides snapshots must be referentially stable']);
}
for (const member of contract.forbiddenStableRuntimeMembers) {
  if (member in array) fail([`supported root import eagerly installed forbidden member ${member}`]);
}

const esm = await import(`${pathToFileURL(DIST_INDEX).href}?api-check=${Date.now()}`);
// Node 24 adds this synthetic CommonJS namespace marker. It is not an ndarx
// export, but require it to alias the checked CommonJS object before ignoring it.
if (Object.hasOwn(esm, 'module.exports') && esm['module.exports'] !== cjs) {
  fail(['ESM module.exports interop marker does not match CommonJS exports']);
}
const esmNames = Object.keys(esm).filter((name) =>
  name !== 'default' && name !== '__esModule' && name !== 'module.exports');
compareSnapshot(esmNames, expectedRuntime, 'ESM exports');

const experimental = require(DIST_EXPERIMENTAL);
const experimentalNames = Object.keys(experimental);
const missingFromExperimental = expectedRuntime.filter((name) => !(name in experimental));
if (missingFromExperimental.length > 0) {
  fail([`experimental entry point is missing stable exports: ${missingFromExperimental.join(', ')}`]);
}
if (experimentalNames.length <= expectedRuntime.length) {
  fail(['experimental entry point does not contain a broader compatibility surface']);
}
const experimentalArray = experimental.array([1]);
if (typeof experimentalArray.bufferPtr !== 'function'
    || typeof experimentalArray.tofile !== 'function') {
  fail(['experimental entry point did not install its broad raw-array surface']);
}
for (const member of contract.forbiddenStableRuntimeMembers) {
  if (member in array) {
    fail([`experimental import leaked forbidden member ${member} onto a supported facade`]);
  }
}

// The supported entrypoint must not statically reach a long-tail module. This
// catches accidental side-effect imports even if a runtime export snapshot is
// unchanged.
const forbiddenModules = new Set(contract.forbiddenStableModules);
const visited = new Set();
const visitSource = (sourcePath) => {
  const normalized = resolve(sourcePath);
  if (visited.has(normalized)) return;
  visited.add(normalized);
  const source = readFileSync(normalized, 'utf8');
  const imports = ts.preProcessFile(source, true, true).importedFiles;
  for (const imported of imports) {
    if (!imported.fileName.startsWith('.')) continue;
    const moduleName = basename(imported.fileName).replace(/\.(?:js|ts)$/, '');
    if (forbiddenModules.has(moduleName)) {
      fail([`supported import graph reaches forbidden module ${moduleName} from ${normalized}`]);
    }
    const target = resolve(dirname(normalized), imported.fileName.replace(/\.js$/, '.ts'));
    if (existsSync(target)) visitSource(target);
  }
};
visitSource(join(ROOT, 'js', 'index.ts'));

const program = ts.createProgram([DIST_DECLARATION], {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.Node16,
  moduleResolution: ts.ModuleResolutionKind.Node16,
  skipLibCheck: false,
  strict: true,
});
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length > 0) {
  fail(diagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')));
}

const checker = program.getTypeChecker();
const declaration = program.getSourceFile(DIST_DECLARATION);
const moduleSymbol = declaration && checker.getSymbolAtLocation(declaration);
if (!declaration || !moduleSymbol) fail(['could not inspect generated index.d.ts module exports']);

const declarationRuntime = [];
const declarationTypes = [];
for (const symbol of checker.getExportsOfModule(moduleSymbol)) {
  const resolvedSymbol = symbol.flags & ts.SymbolFlags.Alias
    ? checker.getAliasedSymbol(symbol)
    : symbol;
  if (resolvedSymbol.flags & ts.SymbolFlags.Value) declarationRuntime.push(symbol.name);
  else declarationTypes.push(symbol.name);

  const location = resolvedSymbol.valueDeclaration ?? resolvedSymbol.declarations?.[0] ?? declaration;
  const exportedType = resolvedSymbol.flags & ts.SymbolFlags.Value
    ? checker.getTypeOfSymbolAtLocation(resolvedSymbol, location)
    : checker.getDeclaredTypeOfSymbol(resolvedSymbol);
  const rendered = checker.typeToString(
    exportedType,
    location,
    ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseFullyQualifiedType,
  );
  if (/\bany\b/.test(rendered)) {
    fail([`generated declaration export ${symbol.name} contains inferred any: ${rendered}`]);
  }
}
compareSnapshot(declarationRuntime, expectedRuntime, 'declaration value exports');
compareSnapshot(declarationTypes, contract.typeExports, 'declaration type exports');

const supportedArraySymbol = checker.getExportsOfModule(moduleSymbol)
  .find((symbol) => symbol.name === 'SupportedNdArray');
if (!supportedArraySymbol) fail(['generated index.d.ts does not export SupportedNdArray']);
const resolvedSupportedArraySymbol = supportedArraySymbol.flags & ts.SymbolFlags.Alias
  ? checker.getAliasedSymbol(supportedArraySymbol)
  : supportedArraySymbol;
const arrayFactorySymbol = checker.getExportsOfModule(moduleSymbol)
  .find((symbol) => symbol.name === 'array');
if (!arrayFactorySymbol) fail(['generated index.d.ts does not export array']);
const resolvedArrayFactorySymbol = arrayFactorySymbol.flags & ts.SymbolFlags.Alias
  ? checker.getAliasedSymbol(arrayFactorySymbol)
  : arrayFactorySymbol;
const arrayFactoryDeclaration = resolvedArrayFactorySymbol.valueDeclaration
  ?? resolvedArrayFactorySymbol.declarations?.[0]
  ?? declaration;
const arrayFactoryType = checker.getTypeOfSymbolAtLocation(
  resolvedArrayFactorySymbol,
  arrayFactoryDeclaration,
);
const arrayFactorySignature = arrayFactoryType.getCallSignatures()[0];
if (!arrayFactorySignature) fail(['generated array export has no call signature']);
const supportedArrayType = checker.getReturnTypeOfSignature(arrayFactorySignature);
const actualSupportedArrayMembers = checker.getPropertiesOfType(supportedArrayType).map((symbol) => {
  const memberDeclaration = symbol.valueDeclaration ?? symbol.declarations?.[0] ?? declaration;
  const memberType = checker.getTypeOfSymbolAtLocation(symbol, memberDeclaration);
  return {
    name: symbol.name,
    kind: memberType.getCallSignatures().length > 0 ? 'method' : 'property',
  };
});
compareSnapshot(
  actualSupportedArrayMembers.map((record) => record.name),
  supportedArrayMembers.map((record) => record.name),
  'SupportedNdArray declaration members',
);
const expectedMemberKinds = new Map(
  supportedArrayMembers.map((record) => [record.name, record.kind]),
);
for (const member of actualSupportedArrayMembers) {
  if (expectedMemberKinds.get(member.name) !== member.kind) {
    fail([
      `SupportedNdArray member ${member.name} is a ${member.kind}; contract records ${expectedMemberKinds.get(member.name)}`,
    ]);
  }
}

const publicDeclarationFiles = [
  'index.d.ts',
  'stable-api.d.ts',
  'supported-array.d.ts',
  'diagnostics.d.ts',
  'dtypes.d.ts',
  'errors.d.ts',
];
for (const file of publicDeclarationFiles) {
  const fullPath = join(ROOT, 'dist', file);
  const source = ts.createSourceFile(
    fullPath,
    readFileSync(fullPath, 'utf8'),
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TS,
  );
  const walk = (node) => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      fail([`generated supported declaration contains explicit any: ${file}`]);
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  const text = source.getFullText();
  for (const member of contract.forbiddenStableTypeMembers) {
    if (new RegExp(`\\b${member.replaceAll('$', '\\$&')}\\b`).test(text)) {
      fail([`generated supported declaration ${file} advertises forbidden member ${member}`]);
    }
  }
}

console.log(
  `Public API contract OK: ${expectedRuntime.length} runtime exports, `
  + `${contract.typeExports.length} type-only exports, `
  + `${supportedArrayMembers.length} supported array members, `
  + `${experimentalNames.length} experimental exports.`,
);
