import { describe, expect, it } from 'vitest';

import config from '../../vitest.config';

type ScriptTransformPlugin = {
  name: string;
  transform?: (code: string, id: string) => string | { code: string } | null | undefined;
};

function cliShebangPlugin(): ScriptTransformPlugin {
  const candidates = (Array.isArray(config.plugins) ? config.plugins : [config.plugins])
    .filter((candidate): candidate is ScriptTransformPlugin =>
      Boolean(candidate)
      && typeof candidate !== 'function'
      && typeof (candidate as { name?: unknown }).name === 'string');
  const plugin = candidates.find((candidate) => candidate.name === 'ndarx:strip-node-cli-shebang');
  if (!plugin?.transform) throw new Error('Missing ndarx Node CLI shebang transform');
  return plugin;
}

function transformedCode(result: ReturnType<NonNullable<ScriptTransformPlugin['transform']>>): string | null {
  if (typeof result === 'string') return result;
  return result?.code ?? null;
}

describe('Vitest Node CLI script transform', () => {
  it('strips an imported script hashbang before Vite hoists imports', () => {
    const result = cliShebangPlugin().transform!(
      '#!/usr/bin/env node\nexport const releaseCheck = true;\n',
      'F:/repo/scripts/check-release.mjs',
    );

    expect(transformedCode(result)).toBe('export const releaseCheck = true;\n');
  });

  it('leaves non-script modules and ordinary script source unchanged', () => {
    const plugin = cliShebangPlugin();
    expect(plugin.transform!('#!/usr/bin/env node\nexport {}\n', 'F:/repo/benchmarks/report.mjs'))
      .toBeNull();
    expect(plugin.transform!('export {}\n', 'F:/repo/scripts/check-release.mjs')).toBeNull();
  });
});
