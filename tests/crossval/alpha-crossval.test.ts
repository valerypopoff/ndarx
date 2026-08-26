/**
 * Stable alpha cross-validation vs NumPy.
 *
 * This suite is the executable evidence behind every `parity-tested` record in
 * docs/tier1-compatibility.json. It deliberately imports the supported package
 * root only: fixture coverage here must never depend on `ndarx/experimental`.
 */

import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import * as ndarx from '../../js/index.js';
import {
  captureAlphaContract,
  observeAlphaFixture,
  selectAlphaFixtureCases,
  validateAlphaContract,
  validateAlphaFixture,
  type CompatibilityManifest,
  type Fixtures,
} from './alpha-fixture-runner.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');
const MANIFEST_FILE = join(ROOT, 'docs', 'tier1-compatibility.json');

const manifest = JSON.parse(
  readFileSync(MANIFEST_FILE, 'utf8'),
) as CompatibilityManifest;
const expectedFixtureFile = manifest.numpyReference?.fixtureFile;
if (typeof expectedFixtureFile !== 'string' || expectedFixtureFile.trim() === '') {
  throw new Error('Stable alpha cross-validation requires numpyReference.fixtureFile.');
}
const expectedFixturePath = resolve(ROOT, expectedFixtureFile);
const expectedFixtureRelativePath = relative(ROOT, expectedFixturePath);
if (expectedFixtureRelativePath.startsWith('..') || isAbsolute(expectedFixtureRelativePath)) {
  throw new Error('Stable alpha cross-validation requires a fixture path inside the repository.');
}
const fixtures = JSON.parse(
  readFileSync(expectedFixturePath, 'utf8'),
) as Fixtures;
const selection = selectAlphaFixtureCases(fixtures, manifest, expectedFixtureFile);
if (selection.errors.length > 0
    || selection.referencedIds.length === 0
    || selection.selectedCases.length !== selection.uniqueReferencedIds.length) {
  const details = selection.errors.length > 0
    ? selection.errors.join('\n')
    : 'manifest did not resolve every parity-tested fixture ID exactly once';
  throw new Error(`Stable alpha fixture selection failed before case definition:\n${details}`);
}

describe(
  `Stable alpha cross-validation vs NumPy ${fixtures.numpy_version}`,
  () => {
    it('resolves every parity-tested fixture ID exactly once', () => {
      expect(selection.referencedIds.length).toBeGreaterThan(0);
      expect(selection.selectedCases).toHaveLength(selection.uniqueReferencedIds.length);
    });

    for (const fixtureCase of selection.selectedCases) {
      it(`${fixtureCase.id} (${fixtureCase.group}/${fixtureCase.op})`, () => {
        const observation = observeAlphaFixture(ndarx, fixtureCase);
        expect(validateAlphaFixture(fixtureCase, observation)).toEqual([]);
      });
    }

    it('observes the contracted facade, ownership, errors, and diagnostics', () => {
      const contract = captureAlphaContract(ndarx, {
        nodeVersion: process.version,
        cwd: process.cwd(),
      });
      expect(contract.backend.tier).toBe(ndarx.tier);
      expect(contract.backend.wasmFlavor).toBe(ndarx.wasmTierFlavor);
      expect(validateAlphaContract(contract)).toEqual([]);
    });
  },
);
