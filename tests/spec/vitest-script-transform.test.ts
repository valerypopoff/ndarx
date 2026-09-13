import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';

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

const repositoryModule = (...segments: string[]) => resolve(process.cwd(), ...segments)
  .replaceAll('\\', '/');

describe('Vitest Node CLI script transform', () => {
  it('strips imported repository CLI hashbangs before Vite hoists imports', () => {
    const plugin = cliShebangPlugin();
    for (const id of [
      repositoryModule('scripts', 'check-release.mjs'),
      repositoryModule('benchmarks', 'wasm-report-worker.mjs'),
    ]) {
      expect(transformedCode(plugin.transform!(
        '#!/usr/bin/env node\nexport const cliModule = true;\n',
        id,
      ))).toBe('export const cliModule = true;\n');
    }
  });

  it('leaves dependency modules and ordinary repository source unchanged', () => {
    const plugin = cliShebangPlugin();
    for (const id of [
      repositoryModule('node_modules', 'example', 'cli.mjs'),
      repositoryModule('packages', 'demo', 'node_modules', 'example', 'cli.mjs'),
    ]) {
      expect(plugin.transform!('#!/usr/bin/env node\nexport {}\n', id)).toBeNull();
    }
    expect(plugin.transform!('export {}\n', repositoryModule('scripts', 'check-release.mjs'))).toBeNull();
  });

  it('loads a benchmark schema whose worker CLI keeps a direct Node hashbang', async () => {
    const schema = await import('../../benchmarks/wasm-schema.mjs');
    expect(schema.WASM_REPORT_SCHEMA).toBe(4);
  });
});
