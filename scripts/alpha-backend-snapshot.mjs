#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import {
  captureAlphaContract,
  observeAlphaFixture,
  selectAlphaFixtureCases,
  validateAlphaFixture,
} from '../tests/crossval/alpha-fixture-runner.ts';
import { validateTier1ManifestData } from './validate-tier1-compatibility.mjs';

const root = process.cwd();
const maxSnapshotBytes = 16 * 1024 * 1024;
const args = process.argv.slice(2);
let requestedCaseId = null;
if (args.length > 0) {
  if (args.length !== 2 || args[0] !== '--case' || args[1].trim() === '') {
    throw new Error('Usage: node scripts/alpha-backend-snapshot.mjs [--case <randomized-id>]');
  }
  requestedCaseId = args[1];
}
const manifestPath = join(root, 'docs', 'tier1-compatibility.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const manifestReport = validateTier1ManifestData(manifest, { root });
if (manifestReport.errors.length > 0) {
  throw new Error(
    `Tier-1 compatibility manifest validation failed:\n${manifestReport.errors.join('\n')}`,
  );
}
const expectedFixtureFile = manifest.numpyReference.fixtureFile;
const randomizedFixtureFile = manifest.randomizedReference.fixtureFile;
const fixtures = JSON.parse(readFileSync(join(root, expectedFixtureFile), 'utf8'));
const randomizedFixtures = JSON.parse(
  readFileSync(join(root, randomizedFixtureFile), 'utf8'),
);
const randomizedBudgetBytes = (
  manifest.randomizedReference.totalCases * manifest.randomizedReference.maxRecordBytes
) + (4 * 1024 * 1024);
if (randomizedBudgetBytes > maxSnapshotBytes) {
  throw new Error(
    `Randomized alpha budget could exceed the ${maxSnapshotBytes}-byte snapshot ceiling`,
  );
}
const selection = selectAlphaFixtureCases(fixtures, manifest, expectedFixtureFile);

if (selection.errors.length > 0
    || selection.referencedIds.length === 0
    || selection.selectedCases.length !== selection.uniqueReferencedIds.length) {
  const details = selection.errors.length > 0
    ? selection.errors.join('\n')
    : 'manifest did not resolve any parity-tested fixture IDs';
  throw new Error(`Alpha fixture selection failed:\n${details}`);
}
const require = createRequire(import.meta.url);
const np = require(join(root, 'dist', 'index.js'));

const directCases = Object.create(null);
for (const fixtureCase of selection.selectedCases) {
  const observation = observeAlphaFixture(np, fixtureCase);
  const errors = validateAlphaFixture(fixtureCase, observation);
  if (errors.length > 0) {
    throw new Error(`${fixtureCase.id}: ${errors.join('; ')}`);
  }
  directCases[fixtureCase.id] = observation;
}

const randomizedSelection = requestedCaseId === null
  ? randomizedFixtures.cases
  : randomizedFixtures.cases.filter((fixtureCase) => fixtureCase.id === requestedCaseId);
if (requestedCaseId !== null && randomizedSelection.length !== 1) {
  throw new Error(`Unknown randomized alpha fixture ID: ${requestedCaseId}`);
}
const randomizedCases = Object.create(null);
const randomizedFamilyCounts = Object.create(null);
for (const fixtureCase of randomizedSelection) {
  const observation = observeAlphaFixture(np, fixtureCase);
  const errors = validateAlphaFixture(fixtureCase, observation);
  if (errors.length > 0) {
    throw new Error(`${fixtureCase.id}: ${errors.join('; ')}`);
  }
  randomizedCases[fixtureCase.id] = observation;
  randomizedFamilyCounts[fixtureCase.family] = (
    randomizedFamilyCounts[fixtureCase.family] ?? 0
  ) + 1;
}

const snapshot = JSON.stringify({
  directFixtures: {
    numpyVersion: fixtures.numpy_version,
    ids: selection.uniqueReferencedIds,
    cases: directCases,
  },
  randomizedFixtures: {
    schemaVersion: randomizedFixtures.schema_version,
    numpyVersion: randomizedFixtures.numpy_version,
    seedSet: randomizedFixtures.seed_set,
    ids: randomizedSelection.map((fixtureCase) => fixtureCase.id),
    cases: randomizedCases,
    familyCounts: randomizedFamilyCounts,
  },
  contract: captureAlphaContract(np, {
    nodeVersion: process.version,
    cwd: process.cwd(),
  }),
});
if (Buffer.byteLength(snapshot, 'utf8') > maxSnapshotBytes) {
  throw new Error(`Alpha snapshot exceeded the ${maxSnapshotBytes}-byte output ceiling`);
}
process.stdout.write(`${snapshot}\n`);
