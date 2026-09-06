import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  generateDiagnosticManifest,
  generateFiles,
  neighborShape,
  parseArgs,
  parseOffsets,
} from './diagnostic-slices.mjs';
import { validateComparisonManifest } from './comparison-schema.mjs';

const manifest = JSON.parse(readFileSync(
  fileURLToPath(new URL('./comparison-cases.json', import.meta.url)),
  'utf8',
));

test('diagnostic offsets are normalized, bounded, and deterministic', () => {
  assert.deepEqual(parseOffsets('128,-1,16,-128,1,-16'), [-128, -16, -1, 1, 16, 128]);
  assert.throws(() => parseOffsets('0,1'), /non-zero/);
  assert.throws(() => parseOffsets('1,1'), /duplicates/);
  assert.throws(() => parseOffsets('not-a-number'), /invalid diagnostic offset/);
});

test('neighbor shapes preserve operation-specific rank and constraints', () => {
  const vector = manifest.cases.find((entry) => entry.operation === 'add');
  const matrix = manifest.cases.find((entry) => entry.operation === 'matmul');
  const joined = manifest.cases.find((entry) => entry.operation === 'concatenate');
  assert.deepEqual(neighborShape(vector, -1), [999]);
  assert.deepEqual(neighborShape(matrix, 1), [65, 65]);
  assert.deepEqual(neighborShape(joined, 16), [1, 1016]);
  assert.equal(neighborShape(vector, -1000), null);
});

test('generated slices remain valid custom comparison manifests', () => {
  const selected = manifest.cases.filter((entry) => entry.id.startsWith('matmul/'));
  const first = generateDiagnosticManifest(manifest, {
    caseIds: selected.map((entry) => entry.id),
    offsets: [16, -1, 1],
    maxCases: 20,
  });
  const second = generateDiagnosticManifest(manifest, {
    caseIds: selected.map((entry) => entry.id),
    offsets: [-1, 1, 16],
    maxCases: 20,
  });
  assert.deepEqual(first.manifest, second.manifest);
  assert.deepEqual(first.generatedCaseIds, second.generatedCaseIds);
  assert.deepEqual(validateComparisonManifest(first.manifest), []);
  assert.equal(first.manifest.cases.length, 12);
  assert.ok(first.manifest.cases.every((entry) => entry.shape[0] === entry.shape[1]));
});

test('case selection and max-cases fail closed instead of dropping source cases', () => {
  const source = manifest.cases.slice(0, 2);
  assert.throws(
    () => generateDiagnosticManifest(manifest, {
      caseIds: source.map((entry) => entry.id),
      maxCases: 1,
    }),
    /at least the selected source case count/,
  );
  assert.throws(
    () => generateDiagnosticManifest(manifest, { caseIds: ['missing-case'] }),
    /unknown --case values/,
  );
  const capped = generateDiagnosticManifest(manifest, {
    caseIds: source.map((entry) => entry.id),
    offsets: [-1, 1, 16],
    maxCases: 3,
  });
  assert.deepEqual(capped.manifest.cases.map((entry) => entry.id), source.map((entry) => entry.id).concat(
    `${source[0].id}/neighbor-m1`,
  ));
  assert.equal(capped.skipped.length, 5);
});

test('CLI defaults keep generated diagnostics separate from canonical evidence', () => {
  const options = parseArgs([]);
  assert.match(options.output.replaceAll('\\', '/'), /benchmarks\/reports\/diagnostic-slices\.json$/);
  assert.match(options.metadataOutput.replaceAll('\\', '/'), /diagnostic-slices\.json\.metadata\.json$/);
  assert.deepEqual(options.offsets, [-128, -16, -1, 1, 16, 128]);
  assert.throws(
    () => parseArgs(['--output', 'benchmarks/comparison-cases.json']),
    /cannot replace the canonical comparison manifest/,
  );
  assert.throws(
    () => parseArgs([
      '--metadata-output',
      'benchmarks/comparison-cases.json',
    ]),
    /metadata-output cannot replace the canonical comparison manifest/,
  );
  assert.throws(
    () => parseArgs(['--manifest', 'source.json', '--output', 'source.json']),
    /must differ from --manifest/,
  );
  assert.throws(
    () => parseArgs(['--manifest', 'source.json', '--metadata-output', 'source.json']),
    /metadata-output must differ from --manifest/,
  );
});

test('file generation atomically binds the sidecar to the emitted manifest bytes', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ndarx-diagnostic-slices-'));
  try {
    const output = join(directory, 'slice.json');
    const metadataOutput = join(directory, 'slice.metadata.json');
    const result = generateFiles(parseArgs([
      '--case', 'add/float64/allocate/1K',
      '--offsets', '-1,1',
      '--output', output,
      '--metadata-output', metadataOutput,
    ]));
    const outputBytes = readFileSync(output);
    const metadata = JSON.parse(readFileSync(metadataOutput, 'utf8'));
    const digest = createHash('sha256').update(outputBytes).digest('hex');
    assert.equal(metadata.generatedManifest.sha256, digest);
    assert.equal(metadata.generatedManifest.schemaVersion, 1);
    assert.deepEqual(metadata.generatedCaseIds, [
      'add/float64/allocate/1K/neighbor-m1',
      'add/float64/allocate/1K/neighbor-p1',
    ]);
    assert.equal(result.manifest.cases.length, 3);
    assert.equal(metadata.reportOnly, true);
    for (const [id, layout] of [['strided-positive', 'stride2'], ['strided-negative', 'reverse2']]) {
      const probe = metadata.layoutProbes.find((entry) => entry.id === id);
      assert.equal(probe.status, 'runnable');
      assert.equal(probe.runner, 'benchmarks/layout-diagnostics.mjs');
      assert.equal(probe.layout, layout);
      assert.deepEqual(probe.operations, ['add', 'copy', 'matmul']);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
