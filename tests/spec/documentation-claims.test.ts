import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { validateDocumentationClaims } from '../../scripts/check-documentation-claims.mjs';

const repositoryRoot = resolve(import.meta.dirname, '../..');
const fixturePaths = [
  'package.json',
  'rust-toolchain.toml',
  'docs/documentation-claims.json',
  'docs/public-api-contract.json',
  'docs/tier1-compatibility.json',
  'tests/crossval/fixtures.json',
  'tests/crossval/randomized-alpha-fixtures.json',
  'README.md',
  'PRODUCT.md',
  'ROADMAP.md',
  'docs/getting-started.md',
  'docs/compatibility.md',
  'docs/runtime-support.md',
  'docs/api-reference.md',
  'docs/alpha-limitations.md',
  'docs/releasing.md',
];
const fixtureRoots: string[] = [];

async function createFixture(): Promise<string> {
  const root = await mkdtemp(resolve(tmpdir(), 'ndarx-documentation-claims-'));
  fixtureRoots.push(root);
  await Promise.all(fixturePaths.map(async (relativePath) => {
    const destination = resolve(root, relativePath);
    await mkdir(dirname(destination), { recursive: true });
    await cp(resolve(repositoryRoot, relativePath), destination, { recursive: false });
  }));
  return root;
}

async function replaceInFile(path: string, before: string, after: string): Promise<void> {
  const source = await readFile(path, 'utf8');
  expect(source).toContain(before);
  await writeFile(path, source.replace(before, after), 'utf8');
}

afterEach(async () => {
  await Promise.all(fixtureRoots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
});

describe('documentation claim validation', () => {
  it('accepts the checked-in canonical documents', () => {
    expect(validateDocumentationClaims({ root: repositoryRoot })).toEqual({
      errors: [],
      documentCount: 9,
      markerCount: 35,
    });
  });

  it('rejects a stale marked value without treating surrounding prose as a claim', async () => {
    const root = await createFixture();
    await replaceInFile(
      resolve(root, 'README.md'),
      '<!-- ndarx-claim: numpy-oracle-version -->2.2.6<!-- /ndarx-claim -->',
      '<!-- ndarx-claim: numpy-oracle-version -->9.9.9<!-- /ndarx-claim -->',
    );

    expect(validateDocumentationClaims({ root }).errors).toContain(
      'README.md: marker numpy-oracle-version is "9.9.9", expected "2.2.6"',
    );
  });

  it('rejects malformed markers and an authority change that leaves prose stale', async () => {
    const root = await createFixture();
    await replaceInFile(
      resolve(root, 'docs/runtime-support.md'),
      '<!-- /ndarx-claim -->',
      '<!-- /ndarx-claim',
    );
    const contractPath = resolve(root, 'docs/public-api-contract.json');
    const contract = JSON.parse(await readFile(contractPath, 'utf8')) as Record<string, unknown>;
    contract.contractVersion = '0.1.0-alpha.2';
    await writeFile(contractPath, `${JSON.stringify(contract, null, 2)}\n`, 'utf8');

    const errors = validateDocumentationClaims({ root }).errors;
    expect(errors).toContain('docs/runtime-support.md: contains an unclosed or malformed ndarx-claim marker');
    expect(errors).toContain(
      'README.md: marker planned-release-version is "`0.1.0-beta.1`", expected "`0.1.0-alpha.2`"',
    );
  });
});
