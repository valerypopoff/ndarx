#!/usr/bin/env node

/**
 * Generate deterministic, report-only comparison cases around the sizes in
 * the canonical comparison manifest.
 *
 * The generated JSON is itself a valid comparison manifest, so it can be
 * passed to comparison-report.mjs with --manifest. It is intentionally a
 * custom manifest and therefore can never satisfy the canonical evidence
 * claim prerequisite. A metadata sidecar records the source digest, offset
 * policy, and layout probes that are not part of the strict comparison-case
 * schema.
 */

import { createHash, randomUUID } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  COMPARISON_MANIFEST_SCHEMA,
  validateComparisonManifest,
} from './comparison-schema.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_MANIFEST = resolve(HERE, 'comparison-cases.json');
const DEFAULT_OUTPUT = resolve(HERE, 'reports', 'diagnostic-slices.json');
const DEFAULT_OFFSETS = Object.freeze([-128, -16, -1, 1, 16, 128]);
const DIAGNOSTIC_SCHEMA = 1;
const GENERATOR_ID = 'ndarx-diagnostic-slices-v1';
const LAYOUT_PROBES = Object.freeze([
  Object.freeze({
    id: 'contiguous',
    status: 'runnable',
    description: 'Canonical contiguous fixture used by the generated comparison manifest.',
  }),
  Object.freeze({
    id: 'strided-positive',
    status: 'runnable',
    runner: 'benchmarks/layout-diagnostics.mjs',
    layout: 'stride2',
    operations: Object.freeze(['add', 'copy', 'matmul']),
    description: 'Dedicated layout catalog: identical logical values backed by last-axis +2 views; not generated comparison-manifest cases.',
  }),
  Object.freeze({
    id: 'strided-negative',
    status: 'runnable',
    runner: 'benchmarks/layout-diagnostics.mjs',
    layout: 'reverse2',
    operations: Object.freeze(['add', 'copy', 'matmul']),
    description: 'Dedicated layout catalog: identical logical values backed by last-axis -2 views; not generated comparison-manifest cases.',
  }),
]);

function pathKey(value) {
  const normalized = resolve(value);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function assertOutputPaths(manifest, output, metadataOutput) {
  if (pathKey(output) === pathKey(DEFAULT_MANIFEST)) {
    throw new Error('--output cannot replace the canonical comparison manifest; choose a diagnostic path');
  }
  if (pathKey(metadataOutput) === pathKey(DEFAULT_MANIFEST)) {
    throw new Error('--metadata-output cannot replace the canonical comparison manifest; choose a diagnostic path');
  }
  if (pathKey(output) === pathKey(manifest)) {
    throw new Error('--output must differ from --manifest');
  }
  if (pathKey(metadataOutput) === pathKey(manifest)) {
    throw new Error('--metadata-output must differ from --manifest');
  }
  if (pathKey(output) === pathKey(metadataOutput)) {
    throw new Error('--metadata-output must differ from --output');
  }
}

function usage() {
  return `Usage: node benchmarks/diagnostic-slices.mjs [options]

Generate a custom, report-only comparison manifest containing each selected
case and deterministic size neighbors around its last dimension.

Options:
  --manifest <path>       Source comparison manifest (default: canonical manifest).
  --output <path>         Generated manifest (default: benchmarks/reports/diagnostic-slices.json).
  --metadata-output <path>  Provenance/layout sidecar (default: <output>.metadata.json).
  --case <id>             Select one source case; repeat to select several.
  --offsets <list>        Comma-separated non-zero integer offsets (default: -128,-16,-1,1,16,128).
  --max-cases <n>         Maximum generated case count, including source cases (default: 256).
  --help                  Show this message.
`;
}

function takeValue(args, index, flag) {
  const value = args[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error(`${flag} requires a value`);
  }
  return value;
}

function parsePositiveInteger(raw, flag) {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${flag} expects a positive safe integer`);
  }
  return value;
}

function normalizeOffsets(values) {
  if (!Array.isArray(values)) throw new Error('diagnostic offsets must be an array');
  for (const value of values) {
    if (!Number.isSafeInteger(value) || value === 0) {
      throw new Error(`diagnostic offsets must be non-zero safe integers: ${value}`);
    }
  }
  if (new Set(values).size !== values.length) {
    throw new Error('diagnostic offsets must not contain duplicates');
  }
  return values.slice().sort((left, right) => left - right);
}

export function parseOffsets(raw) {
  const text = raw === undefined ? DEFAULT_OFFSETS.join(',') : String(raw);
  const values = text.split(',').map((token) => token.trim()).filter(Boolean).map((token) => {
    if (!/^-?\d+$/.test(token)) throw new Error(`invalid diagnostic offset: ${token}`);
    const value = Number(token);
    if (!Number.isSafeInteger(value) || value === 0) {
      throw new Error(`diagnostic offsets must be non-zero safe integers: ${token}`);
    }
    return value;
  });
  if (values.length === 0) throw new Error('at least one diagnostic offset is required');
  return normalizeOffsets(values);
}

export function parseArgs(args) {
  const options = {
    manifest: DEFAULT_MANIFEST,
    output: DEFAULT_OUTPUT,
    metadataOutput: null,
    caseIds: [],
    offsets: [...DEFAULT_OFFSETS],
    maxCases: 256,
    help: false,
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--manifest') {
      options.manifest = takeValue(args, index, arg);
      index += 1;
    } else if (arg === '--output') {
      options.output = takeValue(args, index, arg);
      index += 1;
    } else if (arg === '--metadata-output') {
      options.metadataOutput = takeValue(args, index, arg);
      index += 1;
    } else if (arg === '--case') {
      options.caseIds.push(takeValue(args, index, arg));
      index += 1;
    } else if (arg === '--offsets') {
      options.offsets = parseOffsets(takeValue(args, index, arg));
      index += 1;
    } else if (arg === '--max-cases') {
      options.maxCases = parsePositiveInteger(takeValue(args, index, arg), arg);
      index += 1;
    } else {
      throw new Error(`unknown option ${arg}`);
    }
  }
  options.manifest = resolve(options.manifest);
  options.output = resolve(options.output);
  options.metadataOutput = resolve(options.metadataOutput ?? `${options.output}.metadata.json`);
  assertOutputPaths(options.manifest, options.output, options.metadataOutput);
  return options;
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function offsetToken(offset) {
  return offset < 0 ? `m${Math.abs(offset)}` : `p${offset}`;
}

function sizeLabel(size, rank) {
  if (rank === 2) return `${size}x${size}`;
  if (size >= 1_000_000 && size % 1_000_000 === 0) return `${size / 1_000_000}M`;
  if (size >= 1_000 && size % 1_000 === 0) return `${size / 1_000}K`;
  return String(size);
}

export function neighborShape(benchmarkCase, offset) {
  const shape = [...benchmarkCase.shape];
  const last = shape.length - 1;
  const next = shape[last] + offset;
  if (!Number.isSafeInteger(next) || next <= 0) return null;
  shape[last] = next;
  if (benchmarkCase.operation === 'matmul') shape[0] = next;
  return shape;
}

function caseSizeLabel(benchmarkCase, shape) {
  if (shape.length === 2 && benchmarkCase.operation === 'concatenate') {
    return `1x${shape.at(-1)}`;
  }
  return sizeLabel(shape.at(-1), shape.length);
}

function generatedCase(base, offset) {
  const shape = neighborShape(base, offset);
  if (!shape) return null;
  return {
    ...base,
    id: `${base.id}/neighbor-${offsetToken(offset)}`,
    label: `${caseSizeLabel(base, shape)} (offset ${offset >= 0 ? '+' : ''}${offset})`,
    shape,
  };
}

function selectCases(manifest, caseIds) {
  if (caseIds.length === 0) return manifest.cases;
  const known = new Set(manifest.cases.map((benchmarkCase) => benchmarkCase.id));
  const unknown = caseIds.filter((id) => !known.has(id));
  if (unknown.length > 0) throw new Error(`unknown --case values: ${unknown.join(', ')}`);
  const selected = new Set(caseIds);
  return manifest.cases.filter((benchmarkCase) => selected.has(benchmarkCase.id));
}

export function generateDiagnosticManifest(manifest, {
  caseIds = [],
  offsets = [...DEFAULT_OFFSETS],
  maxCases = 256,
} = {}) {
  const selected = selectCases(manifest, caseIds);
  const orderedOffsets = normalizeOffsets(offsets);
  if (!Number.isSafeInteger(maxCases) || maxCases < selected.length) {
    throw new Error(`--max-cases must be at least the selected source case count (${selected.length})`);
  }
  const cases = [];
  const generatedCaseIds = [];
  const skipped = [];
  const seen = new Set();

  // Reserve space for every selected base case. A low --max-cases value may
  // reduce neighbor coverage, but it must never silently drop the source
  // cases that make the diagnostic interpretable.
  for (const base of selected) {
    cases.push(base);
    seen.add(base.id);
  }
  for (const base of selected) {
    for (const offset of orderedOffsets) {
      if (cases.length >= maxCases) {
        skipped.push({ baseCaseId: base.id, offset, reason: 'max-cases' });
        continue;
      }
      const generated = generatedCase(base, offset);
      if (!generated) {
        skipped.push({ baseCaseId: base.id, offset, reason: 'non-positive-size' });
        continue;
      }
      if (seen.has(generated.id)) {
        skipped.push({ baseCaseId: base.id, offset, reason: 'duplicate-case' });
        continue;
      }
      cases.push(generated);
      generatedCaseIds.push(generated.id);
      seen.add(generated.id);
    }
  }

  if (cases.length === 0) throw new Error('no diagnostic cases selected');
  return {
    manifest: {
      schemaVersion: COMPARISON_MANIFEST_SCHEMA,
      numpyVersion: manifest.numpyVersion,
      fixture: manifest.fixture,
      cases,
    },
    generatedCaseIds,
    skipped,
    selectedCaseIds: selected.map((benchmarkCase) => benchmarkCase.id),
  };
}

function writeAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}-${randomUUID()}`;
  try {
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    renameSync(temporary, path);
  } finally {
    try {
      unlinkSync(temporary);
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }
}

export function buildMetadata({
  sourcePath,
  sourceSha256,
  outputPath,
  outputSha256,
  selectedCaseIds,
  generatedCaseIds,
  skipped,
  offsets,
  maxCases,
}) {
  const portablePath = (value) => {
    const path = resolve(value);
    const fromRepository = relative(HERE, path).replaceAll('\\', '/');
    return fromRepository === '' ? '.' : fromRepository;
  };
  return {
    schemaVersion: DIAGNOSTIC_SCHEMA,
    generator: GENERATOR_ID,
    reportOnly: true,
    sourceManifest: {
      path: portablePath(sourcePath),
      sha256: sourceSha256,
      schemaVersion: COMPARISON_MANIFEST_SCHEMA,
    },
    generatedManifest: {
      path: portablePath(outputPath),
      sha256: outputSha256,
      schemaVersion: COMPARISON_MANIFEST_SCHEMA,
    },
    selection: {
      selectedCaseIds,
      offsets: normalizeOffsets(offsets),
      maxCases,
      ordering: 'source manifest order for base cases, then source order with ascending numeric offset',
    },
    generatedCaseIds,
    skipped,
    layoutProbes: LAYOUT_PROBES,
    claimEligibility: {
      eligible: false,
      reasons: ['custom-manifest', 'diagnostic-slice'],
    },
  };
}

export function generateFiles(options) {
  const manifestPath = resolve(options.manifest);
  const outputPath = resolve(options.output);
  const metadataOutput = resolve(options.metadataOutput ?? `${outputPath}.metadata.json`);
  assertOutputPaths(manifestPath, outputPath, metadataOutput);
  const sourceBytes = readFileSync(manifestPath);
  let source;
  try {
    source = JSON.parse(sourceBytes.toString('utf8'));
  } catch (error) {
    throw new Error(`cannot parse comparison manifest ${manifestPath}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const sourceErrors = validateComparisonManifest(source);
  if (sourceErrors.length > 0) {
    throw new Error(`invalid comparison manifest:\n- ${sourceErrors.join('\n- ')}`);
  }
  const offsets = options.offsets ?? [...DEFAULT_OFFSETS];
  const maxCases = options.maxCases ?? 256;
  const generated = generateDiagnosticManifest(source, {
    ...options,
    offsets,
    maxCases,
  });
  const manifestErrors = validateComparisonManifest(generated.manifest);
  if (manifestErrors.length > 0) {
    throw new Error(`generated diagnostic manifest is invalid:\n- ${manifestErrors.join('\n- ')}`);
  }
  const encodedManifest = `${JSON.stringify(generated.manifest, null, 2)}\n`;
  const outputSha256 = sha256(Buffer.from(encodedManifest, 'utf8'));
  const metadata = buildMetadata({
    sourcePath: manifestPath,
    sourceSha256: sha256(sourceBytes),
    outputPath,
    outputSha256,
    selectedCaseIds: generated.selectedCaseIds,
    generatedCaseIds: generated.generatedCaseIds,
    skipped: generated.skipped,
    offsets,
    maxCases,
  });
  writeAtomic(outputPath, generated.manifest);
  writeAtomic(metadataOutput, metadata);
  return { manifest: generated.manifest, metadata };
}

export async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args);
  if (options.help) {
    process.stdout.write(usage());
    return;
  }
  const result = generateFiles(options);
  console.log(`Generated ${result.manifest.cases.length} diagnostic cases (${result.metadata.generatedCaseIds.length} neighbors).`);
  console.log(`Manifest: ${options.output}`);
  console.log(`Metadata: ${options.metadataOutput}`);
  console.log('Report-only: custom diagnostic manifests are never eligible as canonical release evidence.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Diagnostic slice generation failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
