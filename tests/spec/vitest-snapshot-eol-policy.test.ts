import { execFileSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

const SNAPSHOT_PATH = 'tests/spec/__snapshots__/phase-a-error-snapshots.test.ts.snap';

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

describe('Vitest snapshot checkout policy', () => {
  it('keeps rewritten snapshots LF-stable under core.autocrlf', () => {
    const attributes = gitAttributes(SNAPSHOT_PATH);

    expect(attributes.get('text')).toBe('set');
    expect(attributes.get('eol')).toBe('lf');
  });
});
