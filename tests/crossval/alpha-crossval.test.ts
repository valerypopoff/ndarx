/**
 * Stable alpha cross-validation vs NumPy.
 *
 * This suite is the executable evidence behind every `parity-tested` record in
 * docs/tier1-compatibility.json. It deliberately imports the supported package
 * root only: fixture coverage here must never depend on `ndarx/experimental`.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
const EXPECTED_FIXTURE_FILE = 'tests/crossval/fixtures.json';

const manifest = JSON.parse(
  readFileSync(MANIFEST_FILE, 'utf8'),
) as CompatibilityManifest;
const fixtures = JSON.parse(
  readFileSync(join(ROOT, EXPECTED_FIXTURE_FILE), 'utf8'),
) as Fixtures;
const selection = selectAlphaFixtureCases(fixtures, manifest, EXPECTED_FIXTURE_FILE);

describe(
  `Stable alpha cross-validation vs NumPy ${fixtures.numpy_version}`,
  () => {
    it('resolves every parity-tested fixture ID exactly once', () => {
      expect(selection.referencedIds.length).toBeGreaterThan(0);
      expect(selection.errors).toEqual([]);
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
