import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const MANIFEST_PATH = join(ROOT, 'docs', 'tier1-compatibility.json');
const CORPUS_PATH = join(ROOT, 'tests', 'crossval', 'randomized-alpha-fixtures.json');
const DIRECT_CORPUS_PATH = join(ROOT, 'tests', 'crossval', 'fixtures.json');
const TEST_PATH = join(ROOT, 'tests', 'crossval', 'alpha-randomized-crossval.test.ts');

type JsonRecord = Record<string, any>;
type ValidatorModule = typeof import(
  '../../scripts/validate-tier1-compatibility.mjs',
  { with: { 'resolution-mode': 'import' } }
);

let validator: ValidatorModule;

beforeAll(async () => {
  validator = await import('../../scripts/validate-tier1-compatibility.mjs');
});

function loadJson(path: string): JsonRecord {
  return JSON.parse(readFileSync(path, 'utf8')) as JsonRecord;
}

function errorsFor(
  mutator?: (manifest: JsonRecord, corpus: JsonRecord) => void,
  testSource = readFileSync(TEST_PATH, 'utf8'),
): string[] {
  const manifest = loadJson(MANIFEST_PATH);
  const corpus = loadJson(CORPUS_PATH);
  mutator?.(manifest, corpus);
  return validator.validateRandomizedAlphaContractData(
    manifest,
    corpus,
    { testSource, directCorpus: loadJson(DIRECT_CORPUS_PATH) },
  ).errors;
}

describe('randomized alpha corpus contract', () => {
  it('accepts the checked-in 336-case corpus', () => {
    const report = validator.validateRandomizedAlphaContractData(
      loadJson(MANIFEST_PATH),
      loadJson(CORPUS_PATH),
      {
        testSource: readFileSync(TEST_PATH, 'utf8'),
        directCorpus: loadJson(DIRECT_CORPUS_PATH),
      },
    );
    expect(report.errors).toEqual([]);
    expect(report.familyCount).toBe(8);
    expect(report.caseCount).toBe(336);
  });

  it('rejects a parity API omitted from the randomized family map', () => {
    const errors = errorsFor((manifest) => {
      manifest.randomizedReference.families[0].operations.shift();
    });
    expect(errors).toContainEqual(
      expect.stringContaining('parity-tested API has no randomized family mapping: array'),
    );
  });

  it('rejects duplicate family and API ownership', () => {
    const errors = errorsFor((manifest) => {
      manifest.randomizedReference.families[1].id = 'construction';
      manifest.randomizedReference.families[1].operations.push('array');
    });
    expect(errors).toContainEqual(expect.stringContaining('duplicate family ID'));
    expect(errors).toContainEqual(expect.stringContaining('array is already mapped'));
  });

  it('rejects stale metadata and case counts', () => {
    const errors = errorsFor((_manifest, corpus) => {
      corpus.numpy_version = '2.2.7';
      corpus.total_cases -= 1;
    });
    expect(errors).toContainEqual(expect.stringContaining('randomizedCorpus.numpy_version'));
    expect(errors).toContainEqual(expect.stringContaining('randomizedCorpus.total_cases'));
  });

  it('rejects duplicate IDs and draws', () => {
    const errors = errorsFor((_manifest, corpus) => {
      corpus.cases[1].id = corpus.cases[0].id;
      corpus.cases[1].draw = corpus.cases[0].draw;
    });
    expect(errors).toContainEqual(expect.stringContaining('duplicate case ID'));
    expect(errors).toContainEqual(expect.stringContaining('duplicate draw'));
  });

  it('rejects out-of-family APIs and undeclared runner operations', () => {
    const errors = errorsFor((_manifest, corpus) => {
      corpus.cases[0].api = 'sum';
      corpus.cases[1].group = 'experimental';
    });
    expect(errors).toContainEqual(expect.stringContaining('is not owned by family'));
    expect(errors).toContainEqual(
      expect.stringContaining('is not a selected direct-evidence runner pair'),
    );
  });

  it('rejects invalid seed metadata and undeclared scenarios', () => {
    const errors = errorsFor((_manifest, corpus) => {
      corpus.cases[0].seed_id = 'current-time';
      corpus.cases[1].scenario = 'anything-goes';
    });
    expect(errors).toContainEqual(expect.stringContaining('seed_id'));
    expect(errors).toContainEqual(expect.stringContaining('is not declared by family'));
  });

  it('rejects reused family seeds and ranks above the declared bound', () => {
    const errors = errorsFor((manifest, corpus) => {
      manifest.randomizedReference.families[1].seed =
        manifest.randomizedReference.families[0].seed;
      corpus.cases[0].args.shape = Array(
        manifest.randomizedReference.maxRank + 1,
      ).fill(1);
      corpus.cases.find((fixtureCase: JsonRecord) => fixtureCase.api === 'concatenate')
        .args.left = [[[[1]]]];
    });
    expect(errors).toContainEqual(expect.stringContaining('duplicates the seed owned'));
    expect(errors).toContainEqual(expect.stringContaining('rank exceeds'));
    expect(errors).toContainEqual(expect.stringContaining('nested array rank exceeds'));
  });

  it('reports malformed family and case fields without throwing', () => {
    expect(() => errorsFor((manifest, corpus) => {
      manifest.randomizedReference.families[0].operations = 'array';
      corpus.cases[0].scenario = null;
    })).not.toThrow();
    const errors = errorsFor((_manifest, corpus) => {
      corpus.cases[0].scenario = null;
      corpus.cases[0].id = null;
    });
    expect(errors).toContainEqual(expect.stringContaining('.scenario'));
    expect(errors).toContainEqual(expect.stringContaining('.id'));
  });

  it('rejects oversized shapes and records', () => {
    const errors = errorsFor((manifest, corpus) => {
      corpus.cases[0].args.shape = [manifest.randomizedReference.maxOperandElements + 1];
      corpus.cases[1].args.padding = 'x'.repeat(manifest.randomizedReference.maxRecordBytes);
    });
    expect(errors).toContainEqual(expect.stringContaining('shape exceeds'));
    expect(errors).toContainEqual(expect.stringContaining('serialized record exceeds'));
  });

  it('rejects malformed expected results and weakened comparison policy', () => {
    const errors = errorsFor((_manifest, corpus) => {
      corpus.cases[0].expected = {};
      corpus.cases.find((fixtureCase: JsonRecord) => fixtureCase.api === 'add')
        .comparison.rtol = 1;
    });
    expect(errors).toContainEqual(expect.stringContaining('must declare exactly one'));
    expect(errors).toContainEqual(expect.stringContaining('must equal 1e-7'));
  });

  it('requires the exact group and operation pair selected by direct evidence', () => {
    const errors = errorsFor((_manifest, corpus) => {
      const fixtureCase = corpus.cases.find(
        (candidate: JsonRecord) => candidate.api === 'array',
      );
      fixtureCase.group = 'alpha_workflow';
      fixtureCase.op = 'array';
    });
    expect(errors).toContainEqual(
      expect.stringContaining('is not a selected direct-evidence runner pair'),
    );
  });

  it('counts complete nested operands against the element budget', () => {
    const errors = errorsFor((manifest, corpus) => {
      manifest.randomizedReference.maxOperandElements = 8;
      corpus.cases.find((fixtureCase: JsonRecord) => fixtureCase.api === 'concatenate').args.left = [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 9],
      ];
    });
    expect(errors).toContainEqual(expect.stringContaining('contains an operand with 9 values'));
  });

  it('rejects deeply nested malformed operands without exhausting the validator stack', () => {
    let deeplyNested: unknown = 1;
    for (let depth = 0; depth < 5_000; depth += 1) deeplyNested = [deeplyNested];
    expect(() => errorsFor((_manifest, corpus) => {
      corpus.cases.find((fixtureCase: JsonRecord) => fixtureCase.api === 'concatenate')
        .args.left = deeplyNested;
    })).not.toThrow();
    const errors = errorsFor((_manifest, corpus) => {
      corpus.cases.find((fixtureCase: JsonRecord) => fixtureCase.api === 'concatenate')
        .args.left = deeplyNested;
    });
    expect(errors).toContainEqual(expect.stringContaining('nested array rank exceeds'));
    expect(errors).toContainEqual(expect.stringContaining('must be JSON-serializable'));
  });

  it('rejects cyclic injected operands without looping in the pure validator', () => {
    const cyclic: unknown[] = [];
    cyclic.push(cyclic);
    expect(() => errorsFor((_manifest, corpus) => {
      corpus.cases.find((fixtureCase: JsonRecord) => fixtureCase.api === 'concatenate')
        .args.left = cyclic;
    })).not.toThrow();
    const errors = errorsFor((_manifest, corpus) => {
      corpus.cases.find((fixtureCase: JsonRecord) => fixtureCase.api === 'concatenate')
        .args.left = cyclic;
    });
    expect(errors).toContainEqual(expect.stringContaining('nested array rank exceeds'));
    expect(errors).toContainEqual(expect.stringContaining('must be JSON-serializable'));
  });

  it('requires canonical ordering and a stable-root test reference', () => {
    const errors = errorsFor((_manifest, corpus) => {
      [corpus.cases[0], corpus.cases[1]] = [corpus.cases[1], corpus.cases[0]];
    }, 'import * as ndarx from "../../js/experimental.js";');
    expect(errors).toContainEqual(expect.stringContaining('canonical family/API/scenario/draw order'));
    expect(errors).toContainEqual(expect.stringContaining('must reference randomized-alpha-fixtures.json'));
    expect(errors).toContainEqual(expect.stringContaining('must import the supported entry point'));
    expect(errors).toContainEqual(expect.stringContaining('must not import an experimental entry point'));
  });
});
