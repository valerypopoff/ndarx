import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const MANIFEST_PATH = join(ROOT, 'docs', 'tier1-compatibility.json');

type Manifest = Record<string, any>;
type ValidatorModule = typeof import(
  '../../scripts/validate-tier1-compatibility.mjs',
  { with: { 'resolution-mode': 'import' } }
);

let validator: ValidatorModule;

beforeAll(async () => {
  validator = await import('../../scripts/validate-tier1-compatibility.mjs');
});

function loadManifest(): Manifest {
  return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Manifest;
}

function errorsFor(mutator?: (manifest: Manifest) => void): string[] {
  const manifest = loadManifest();
  mutator?.(manifest);
  return validator.validateTier1ManifestData(manifest, { root: ROOT }).errors;
}

describe('Tier-1 compatibility manifest validator', () => {
  it('accepts the checked-in manifest', () => {
    expect(errorsFor()).toEqual([]);
  });

  it('defines exactly the six product-contract statuses', () => {
    expect(validator.ALLOWED_COMPATIBILITY_STATUSES).toEqual([
      'exists',
      'supported subset',
      'parity-tested',
      'intentional analogue',
      'stub',
      'unsupported',
    ]);
  });

  it('rejects an invalid status', () => {
    const errors = errorsFor((manifest) => {
      manifest.operations[0].status = 'implemented';
    });
    expect(errors.some((error) => error.includes('invalid status "implemented"'))).toBe(true);
  });

  it('rejects duplicate API records', () => {
    const errors = errorsFor((manifest) => {
      manifest.operations[1].api = manifest.operations[0].api;
    });
    expect(errors.some((error) => error.includes('duplicate API "array"'))).toBe(true);
  });

  it('rejects API names absent from the public export inventory', () => {
    const errors = errorsFor((manifest) => {
      manifest.operations[0].api = 'notActuallyExported';
    });
    expect(
      errors.some((error) =>
        error.includes(
          'API "notActuallyExported" is absent from public export inventory js/index.ts',
        ),
      ),
    ).toBe(true);
  });

  it('rejects a Wasm runner command that does not force Wasm', () => {
    const errors = errorsFor((manifest) => {
      manifest.backendRunners.wasm.command = 'node scripts/run-vitest.mjs';
    });
    expect(
      errors.some((error) =>
        error.includes(
          'must actually force Wasm with --force-wasm or NDARX_FORCE_WASM=1',
        ),
      ),
    ).toBe(true);
  });

  it('rejects missing evidence files and test markers', () => {
    const missingFileErrors = errorsFor((manifest) => {
      manifest.operations[0].evidence.tests[0].file = 'tests/spec/does-not-exist.test.ts';
    });
    expect(missingFileErrors.some((error) => error.includes('referenced file does not exist'))).toBe(true);

    const missingMarkerErrors = errorsFor((manifest) => {
      manifest.operations[0].evidence.tests[0].contains = ['not a real test marker'];
    });
    expect(missingMarkerErrors.some((error) => error.includes('test marker not found'))).toBe(true);
  });

  it('rejects parity-tested records without NumPy fixture evidence', () => {
    const errors = errorsFor((manifest) => {
      delete manifest.operations[0].evidence.numpyFixtures;
    });
    expect(errors.some((error) => error.includes('is required for parity-tested operations'))).toBe(true);
  });

  it('requires a valid authoritative NumPy fixture source', () => {
    const missingSourceErrors = errorsFor((manifest) => {
      delete manifest.numpyReference.fixtureFile;
    });
    expect(
      missingSourceErrors.some((error) => error.includes('numpyReference.fixtureFile: must be a non-empty repository-relative path')),
    ).toBe(true);

    const driftErrors = errorsFor((manifest) => {
      manifest.operations[0].evidence.numpyFixtures.file = 'tests/crossval/phase_b_fixtures.json';
    });
    expect(
      driftErrors.some((error) => error.includes('must match numpyReference.fixtureFile')),
    ).toBe(true);
  });

  it('requires parity-tested records to cite the stable-root fixture runner', () => {
    const errors = errorsFor((manifest) => {
      manifest.operations[0].evidence.tests = [{
        file: 'tests/crossval/crossval.test.ts',
        contains: ['Cross-validation vs NumPy'],
      }];
    });
    expect(
      errors.some((error) =>
        error.includes(
          'parity-tested operation must cite tests/crossval/alpha-crossval.test.ts',
        ),
      ),
    ).toBe(true);
  });

  it('requires every alpha-supported record to cite direct stable-root evidence', () => {
    const errors = errorsFor((manifest) => {
      const operation = manifest.operations.find(
        (candidate: Manifest) => candidate.api === 'frombuffer',
      );
      operation.evidence.tests = [{
        file: 'tests/spec/p3-ecosystem.test.ts',
        contains: ['frombuffer supports dtype/count/offset NumPy-style options'],
      }];
    });
    expect(
      errors.some((error) => error.includes('alpha-supported operation must cite a test')),
    ).toBe(true);
  });

  it('rejects parity-tested records without native and Wasm evidence', () => {
    const errors = errorsFor((manifest) => {
      manifest.operations[0].evidence.backends = ['native'];
    });
    expect(errors.some((error) => error.includes('missing wasm backend evidence'))).toBe(true);
  });

  it('rejects fixture identifiers that do not exist', () => {
    const errors = errorsFor((manifest) => {
      manifest.operations[0].evidence.numpyFixtures.ids = ['not_a_fixture_id'];
    });
    expect(errors.some((error) => error.includes('fixture id not found'))).toBe(true);
  });

  it('rejects a selected fixture identifier that is duplicated in the fixture file', () => {
    const errors = errorsFor((manifest) => {
      const operation = manifest.operations.find(
        (candidate: Manifest) => candidate.api === 'negative',
      );
      operation.evidence.numpyFixtures.ids = ['negative_nan'];
      operation.evidence.numpyFixtures.groups = ['unary_ufuncs'];
      operation.evidence.numpyFixtures.ops = ['negative'];
    });
    expect(
      errors.some((error) =>
        error.includes(
          'fixture id occurs more than once in tests/crossval/fixtures.json: negative_nan',
        ),
      ),
    ).toBe(true);
  });

  it('requires selected fixture IDs to cover every declared fixture operation', () => {
    const errors = errorsFor((manifest) => {
      const operation = manifest.operations.find(
        (candidate: Manifest) => candidate.api === 'NdArray.transpose',
      );
      operation.evidence.numpyFixtures.ids = ['transpose_0d'];
    });
    expect(
      errors.some((error) =>
        error.includes(
          'declared fixture op is not covered by selected fixture ids: transpose_double',
        ),
      ),
    ).toBe(true);
  });

  it('requires selected fixture IDs to cover every declared fixture group', () => {
    const errors = errorsFor((manifest) => {
      const operation = manifest.operations.find(
        (candidate: Manifest) => candidate.api === 'zeros',
      );
      operation.evidence.numpyFixtures.groups.push('all_dtypes_creation');
    });
    expect(
      errors.some((error) =>
        error.includes(
          'declared fixture group is not covered by selected fixture ids: all_dtypes_creation',
        ),
      ),
    ).toBe(true);
  });
});
