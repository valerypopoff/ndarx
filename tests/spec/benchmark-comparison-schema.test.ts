import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

import {
  buildOperationAlignedWinLossSummary,
  validateComparisonEvidenceReport,
  validateComparisonManifest,
} from '../../benchmarks/comparison-schema.mjs';

describe('operation-aligned benchmark evidence schema', () => {
  test('generated tally wording does not claim a hidden size exclusion', () => {
    const generator = readFileSync(
      new URL('../../scripts/generate-compat-matrix.mjs', import.meta.url),
      'utf8',
    );
    expect(generator).not.toContain('excludes 1K microbenchmark columns');
  });

  test('checked-in cases are explicit and valid', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../../benchmarks/comparison-cases.json', import.meta.url), 'utf8'),
    );
    expect(validateComparisonManifest(manifest)).toEqual([]);
  });

  test('never compares the best unrelated ndarx row to a competitor', () => {
    const summary = buildOperationAlignedWinLossSummary({
      Ufuncs: {
        tables: [{
          title: 'add',
          columns: ['Library', '100K'],
          rows: [
            ['ndarx allocate', 10],
            ['ndarx preallocate', 1_000],
            ['NumPy allocate', 100],
          ],
          comparisonGroups: [
            { id: 'add/allocate', candidateRow: 0, competitorRows: [2] },
          ],
        }],
      },
    });
    expect(summary).toMatchObject({ wins: 0, losses: 1, comparable: 1 });
  });

  test('rejects evidence without bounded allocation and GC provenance', () => {
    const errors = validateComparisonEvidenceReport({
      schemaVersion: 1,
      source: { gitRevision: 'abc123', worktreeDirty: true },
      environment: {
        threadPolicy: '1',
        garbageCollectionExposed: false,
        node: 'v22.0.0',
        cpuModel: 'test cpu',
        ndarxLinalgBackends: { matmul: 'unknown', decomposition: 'nalgebra' },
      },
      methodology: {
        lifecycle: {
          id: 'unbounded',
          allocationIterationBudgetBytes: 0,
          nodeGarbageCollection: 'unknown',
        },
      },
      cases: [{
        operation: 'matmul',
        threadPolicy: '1',
        lifecyclePolicy: 'unbounded',
        iterationCap: 1,
        measurements: [{ statistics: { iterationsPerRound: 2 } }],
      }],
    });
    expect(errors).toEqual(expect.arrayContaining([
      expect.stringContaining('garbageCollectionExposed'),
      expect.stringContaining('allocationIterationBudgetBytes'),
      expect.stringContaining('nodeGarbageCollection'),
      expect.stringContaining('ndarxLinalgBackends.matmul'),
      expect.stringContaining('exceeds the case iteration cap'),
    ]));
  });
});
