import { execFileSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

const SNAPSHOT_PATH = 'tests/spec/__snapshots__/phase-a-error-snapshots.test.ts.snap';
const GENERATED_FIXTURE_PATHS = [
  'tests/crossval/fixtures.json',
  'tests/crossval/randomized-alpha-fixtures.json',
] as const;

function gitAttributes(path: string): Map<string, string> {
  const output = execFileSync('git', ['check-attr', 'text', 'eol', '--', path], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  const attributes = new Map<string, string>();
  for (const line of output.trim().split(/\r?\n/)) {
    const match = /: (text|eol): (.+)$/.exec(line);
    if (!match) throw new Error(`Unexpected Git attribute output: ${line}`);
    attributes.set(match[1]!, match[2]!);
  }
  return attributes;
}

function expectLfCheckoutPolicy(path: string): void {
  const attributes = gitAttributes(path);

  expect(attributes.get('text')).toBe('set');
  expect(attributes.get('eol')).toBe('lf');
}

describe('checkout byte stability', () => {
  it('keeps rewritten snapshots LF-stable under core.autocrlf', () => {
    expectLfCheckoutPolicy(SNAPSHOT_PATH);
  });

  it('keeps pinned generated fixture JSON LF-stable under core.autocrlf', () => {
    for (const path of GENERATED_FIXTURE_PATHS) expectLfCheckoutPolicy(path);
  });

  it('keeps both comparison manifest digests stable across checkout platforms', () => {
    expectLfCheckoutPolicy('benchmarks/comparison-cases.json');
    expectLfCheckoutPolicy('benchmarks/comparison-cases-current.json');
  });
});
