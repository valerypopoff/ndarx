import { describe, expect, it } from 'vitest';

import {
  compareAlphaFixtureObservations,
  compareRandomizedAlphaFixtureObservations,
  serializedValueIncludesString,
  selectAlphaFixtureCases,
  validateAlphaFixture,
  type AlphaArrayObservation,
  type AlphaScalarObservation,
  type FixtureCase,
  type FixtureNumber,
} from './alpha-fixture-runner.js';

const scalarFixture = (value: FixtureNumber): FixtureCase => ({
  id: 'synthetic-scalar',
  group: 'synthetic',
  op: 'synthetic',
  args: {},
  expected: { scalar: true, value },
});

const scalarObservation = (value: AlphaScalarObservation['value']): AlphaScalarObservation => ({
  kind: 'scalar',
  value,
});

const arrayObservation = (overrides: Partial<AlphaArrayObservation> = {}): AlphaArrayObservation => ({
  kind: 'array',
  dtype: 'float64',
  shape: [1],
  strides: [1],
  size: 1,
  nbytes: 8,
  itemSize: 8,
  isView: false,
  isCContiguous: true,
  isFContiguous: true,
  values: [1],
  facade: {
    isSupportedInstance: true,
    rawMutationMethodHidden: true,
    shapeFrozen: true,
    shapeReferentiallyStable: true,
    stridesFrozen: true,
    stridesReferentiallyStable: true,
  },
  ...overrides,
});

describe('shared alpha fixture comparison policy', () => {
  it('fails closed when the manifest has no resolvable selected fixtures', () => {
    const selection = selectAlphaFixtureCases(
      { numpy_version: '2.2.6', cases: [] },
      { operations: [{ status: 'parity-tested', evidence: { numpyFixtures: { ids: ['missing'] } } }] },
    );
    expect(selection.errors).toEqual(['missing: expected exactly one fixture, found 0']);
    expect(selection.selectedCases).toEqual([]);
  });

  it('fails closed when a selected fixture ID is duplicated', () => {
    const selection = selectAlphaFixtureCases(
      {
        numpy_version: '2.2.6',
        cases: [
          { id: 'duplicate', group: 'synthetic', op: 'synthetic', args: {}, expected: { scalar: true, value: 1 } },
          { id: 'duplicate', group: 'synthetic', op: 'synthetic', args: {}, expected: { scalar: true, value: 1 } },
        ],
      },
      { operations: [{ status: 'parity-tested', evidence: { numpyFixtures: { ids: ['duplicate'] } } }] },
    );
    expect(selection.errors).toEqual(['duplicate: expected exactly one fixture, found 2']);
    expect(selection.selectedCases).toEqual([]);
  });

  it('fails closed when fixture count metadata is stale', () => {
    const selection = selectAlphaFixtureCases(
      {
        numpy_version: '2.2.6',
        total_cases: 2,
        cases: [scalarFixture(1)],
      },
      { operations: [] },
    );
    expect(selection.errors).toEqual([
      'fixture corpus count mismatch: metadata=2, loaded=1',
    ]);
  });

  it('fails closed when the declared fixture source drifts', () => {
    const selection = selectAlphaFixtureCases(
      { numpy_version: '2.2.6', cases: [] },
      {
        numpyReference: { fixtureFile: 'tests/crossval/other.json', version: '2.2.7' },
        operations: [],
      },
      'tests/crossval/fixtures.json',
    );
    expect(selection.errors).toEqual([
      'manifest fixture file "tests/crossval/other.json" does not match the checked-in stable path "tests/crossval/fixtures.json"',
      'fixture NumPy version "2.2.6" does not match manifest "2.2.7"',
    ]);
  });

  it('preserves signed zero and rejects non-finite mismatches', () => {
    expect(validateAlphaFixture(scalarFixture(-0), scalarObservation('-0'))).toEqual([]);
    expect(validateAlphaFixture(scalarFixture(-0), scalarObservation(0))).toContainEqual(
      expect.stringContaining('signed-zero mismatch'),
    );
    expect(validateAlphaFixture(scalarFixture('Inf'), scalarObservation(1))).toContainEqual(
      expect.stringContaining('non-finite mismatch'),
    );
    expect(validateAlphaFixture(scalarFixture('Inf'), scalarObservation('-Infinity')))
      .toContainEqual(expect.stringContaining('non-finite mismatch'));
    expect(validateAlphaFixture(scalarFixture('NaN'), scalarObservation('NaN'))).toEqual([]);
  });

  it('detects JSON-escaped Windows paths in diagnostics', () => {
    const cwd = 'F:\\Programming\\ndarx';
    expect(serializedValueIncludesString({ cwd }, cwd)).toBe(true);
    expect(serializedValueIncludesString({ cwd: '/tmp/ndarx' }, cwd)).toBe(false);
  });

  it('uses numeric tolerance while keeping metadata exact', () => {
    expect(compareAlphaFixtureObservations(
      scalarObservation(1),
      scalarObservation(1 + 5e-8),
    )).toEqual([]);
    expect(compareAlphaFixtureObservations(
      scalarObservation(1),
      scalarObservation(1 + 2e-7),
    )).not.toEqual([]);
    expect(compareAlphaFixtureObservations(
      arrayObservation(),
      arrayObservation({ dtype: 'float32' }),
    )).toContainEqual(expect.stringContaining('dtype mismatch'));
  });

  it('keeps randomized logical metadata exact without binding physical strides', () => {
    const fixture = {
      ...scalarFixture(1),
      expected: { shape: [1], dtype: 'float64', values: [1] },
      comparison: {
        rtol: 1e-7,
        atol: 1e-14,
        signedZeroExact: true as const,
        nanEqual: true as const,
      },
    };
    expect(compareRandomizedAlphaFixtureObservations(
      fixture,
      arrayObservation({ strides: [1] }),
      arrayObservation({ strides: [8] }),
    )).toEqual([]);
    expect(compareRandomizedAlphaFixtureObservations(
      fixture,
      arrayObservation(),
      arrayObservation({ shape: [2], size: 2 }),
    )).toContainEqual(expect.stringContaining('shape mismatch'));
  });
});
