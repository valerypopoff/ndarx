import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';

import { checkCompatDrift } from '../../scripts/check-compat-drift.mjs';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function makeFixture(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'ndarx-compat-drift-'));
  tempDirs.push(root);

  for (const [rel, content] of Object.entries(files)) {
    const fullPath = join(root, rel);
    mkdirSync(join(fullPath, '..'), { recursive: true });
    writeFileSync(fullPath, content);
  }

  return {
    root,
    indexPath: join(root, 'js', 'index.ts'),
    compatScriptPath: join(root, 'scripts', 'generate-compat-matrix.mjs'),
    testsDir: join(root, 'tests'),
  };
}

describe('compat drift checker', () => {
  it('flags unsupported entries that are exported and tested', () => {
    const fixture = makeFixture({
      'js/index.ts': "export { outer } from './p2.js';\n",
      'scripts/generate-compat-matrix.mjs': "const COMPAT_ENTRIES = [{ numpy: 'np.outer', ndarx: '—', category: 'Linear Algebra', status: 'unsupported', notes: '' }];\n",
      'tests/spec/example.test.ts': 'it(\'uses outer\', () => { outer(1, 2); });\n',
    });

    const report = checkCompatDrift(fixture);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0].numpy).toBe('np.outer');
    expect(report.findings[0].symbol).toBe('outer');
  });

  it('ignores intentionally omitted unsupported entries', () => {
    const fixture = makeFixture({
      'js/index.ts': "export { show_config } from './p2.js';\n",
      'scripts/generate-compat-matrix.mjs': "const COMPAT_ENTRIES = [{ numpy: 'np.show_config', ndarx: 'show_config()', category: 'Miscellaneous', status: 'unsupported', notes: 'not applicable to JS runtime (intentional deviation)' }];\n",
      'tests/spec/example.test.ts': 'it(\'uses show_config\', () => { show_config(); });\n',
    });

    const report = checkCompatDrift(fixture);
    expect(report.findings).toHaveLength(0);
  });
});
