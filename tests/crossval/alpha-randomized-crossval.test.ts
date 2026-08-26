/**
 * Deterministic randomized stable-alpha cross-validation vs NumPy.
 *
 * Inputs and NumPy 2.2.6 observations are checked in. This suite performs no
 * runtime generation and imports only the supported package root.
 */

import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import * as ndarx from '../../js/index.js';
import { validateRandomizedAlphaContractData } from '../../scripts/validate-tier1-compatibility.mjs';
import {
  observeAlphaFixture,
  validateAlphaFixture,
  type CompatibilityManifest,
  type FixtureCase,
  type Fixtures,
} from './alpha-fixture-runner.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');
const MANIFEST_FILE = join(ROOT, 'docs', 'tier1-compatibility.json');

const manifest = JSON.parse(readFileSync(MANIFEST_FILE, 'utf8')) as CompatibilityManifest;

function manifestFixturePath(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Randomized alpha cross-validation requires ${name}.`);
  }
  const path = resolve(ROOT, value);
  const relativePath = relative(ROOT, path);
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new Error(`Randomized alpha cross-validation requires ${name} inside the repository.`);
  }
  return path;
}

const randomizedFixturePath = manifestFixturePath(
  manifest.randomizedReference?.fixtureFile,
  'randomizedReference.fixtureFile',
);
const directFixturePath = manifestFixturePath(
  manifest.numpyReference?.fixtureFile,
  'numpyReference.fixtureFile',
);
const fixtures = JSON.parse(readFileSync(randomizedFixturePath, 'utf8')) as Fixtures;
const directFixtures = JSON.parse(readFileSync(directFixturePath, 'utf8')) as Fixtures;
const source = readFileSync(fileURLToPath(import.meta.url), 'utf8');
const validationReport = validateRandomizedAlphaContractData(
  manifest,
  fixtures,
  { testSource: source, directCorpus: directFixtures },
);
if (validationReport.errors.length > 0) {
  throw new Error(
    `Randomized alpha corpus validation failed before case definition:\n${validationReport.errors.join('\n')}`,
  );
}

function failureContext(fixtureCase: FixtureCase, observation: unknown): string {
  return JSON.stringify({
    id: fixtureCase.id,
    family: fixtureCase.family,
    api: fixtureCase.api,
    scenario: fixtureCase.scenario,
    seedId: fixtureCase.seed_id,
    draw: fixtureCase.draw,
    group: fixtureCase.group,
    op: fixtureCase.op,
    args: fixtureCase.args,
    expected: fixtureCase.expected,
    actual: observation,
  }, null, 2);
}

describe(
  `Deterministic randomized alpha cross-validation vs NumPy ${fixtures.numpy_version}`,
  () => {
    it('validates the manifest-bounded corpus before accepting its evidence', () => {
      expect(validationReport.familyCount).toBe(8);
      expect(validationReport.caseCount).toBe(336);
    });

    for (const fixtureCase of fixtures.cases) {
      it(`${fixtureCase.id} (${fixtureCase.api}/${fixtureCase.group}/${fixtureCase.op})`, () => {
        const observation = observeAlphaFixture(ndarx, fixtureCase);
        expect(
          validateAlphaFixture(fixtureCase, observation),
          failureContext(fixtureCase, observation),
        ).toEqual([]);
      });
    }
  },
);
