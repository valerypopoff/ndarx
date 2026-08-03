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

const root = process.cwd();
const expectedFixtureFile = 'tests/crossval/fixtures.json';
const require = createRequire(import.meta.url);
const np = require(join(root, 'dist', 'index.js'));
const manifest = JSON.parse(
  readFileSync(join(root, 'docs', 'tier1-compatibility.json'), 'utf8'),
);
const fixtures = JSON.parse(readFileSync(join(root, expectedFixtureFile), 'utf8'));
const selection = selectAlphaFixtureCases(fixtures, manifest, expectedFixtureFile);

if (selection.errors.length > 0
    || selection.referencedIds.length === 0
    || selection.selectedCases.length !== selection.uniqueReferencedIds.length) {
  const details = selection.errors.length > 0
    ? selection.errors.join('\n')
    : 'manifest did not resolve any parity-tested fixture IDs';
  throw new Error(`Alpha fixture selection failed:\n${details}`);
}

const cases = Object.create(null);
for (const fixtureCase of selection.selectedCases) {
  const observation = observeAlphaFixture(np, fixtureCase);
  const errors = validateAlphaFixture(fixtureCase, observation);
  if (errors.length > 0) {
    throw new Error(`${fixtureCase.id}: ${errors.join('; ')}`);
  }
  cases[fixtureCase.id] = observation;
}

process.stdout.write(`${JSON.stringify({
  fixtures: {
    numpyVersion: fixtures.numpy_version,
    ids: selection.uniqueReferencedIds,
    cases,
  },
  contract: captureAlphaContract(np, {
    nodeVersion: process.version,
    cwd: process.cwd(),
  }),
})}\n`);
