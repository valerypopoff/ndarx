import { defaultExclude, defineConfig } from 'vitest/config';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const normalizedProjectRoot = projectRoot.replaceAll('\\', '/').replace(/\/$/, '');

// Vite hoists imports when it transforms a test-loaded ESM module. Its normal
// transform leaves a Node CLI hashbang behind that prelude, which makes the
// transformed module invalid JavaScript. Several release validators are both
// direct `node` CLIs and testable modules, so remove the hashbang only from
// test-loaded, repository-owned `.mjs` modules. This covers both `scripts/`
// and benchmark worker CLIs without transforming a dependency. The source file
// keeps its direct-execution contract; this is a test-transform concern, not a
// package transform.
const nodeCliShebangPlugin = {
  name: 'ndarx:strip-node-cli-shebang',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    const normalizedId = id.split('?', 1)[0].replaceAll('\\', '/');
    const isProjectModule = normalizedId.startsWith(normalizedProjectRoot + '/');
    const isDependencyModule = normalizedId.split('/').includes('node_modules');
    const isProjectMjs = isProjectModule && !isDependencyModule && normalizedId.endsWith('.mjs');
    if (!isProjectMjs || !code.startsWith('#!')) {
      return null;
    }
    return {
      code: code.replace(/^#![^\r\n]*(?:\r\n|\r|\n)?/, ''),
      map: null,
    };
  },
};
// Archived source is evidence, never executable test or benchmark inventory.
// Copy public defaults so CLI exclusions cannot mutate Vitest's global defaults.
// Share this array: Vitest 4 appends CLI --exclude to test.exclude before using
// benchmark.exclude, so separate arrays would silently discard CLI exclusions.
const exclude = [...defaultExclude, '**/dist/**', '**/target/**', 'benchmarks/reports/**'];

export default defineConfig({
  // Public suites must exercise the TypeScript facade in every backend mode.
  // The facade loader still reaches the generated root loader internally when
  // selecting native, while NDARX_FORCE_WASM makes that same facade select Wasm.
  resolve: {
    alias: [
      {
        find: /^\.\.\/\.\.\/index\.js$/,
        replacement: resolve(projectRoot, 'js/index.ts'),
      },
    ],
  },
  plugins: [nodeCliShebangPlugin],
  test: {
    exclude,
    benchmark: { exclude },
    include: ['tests/spec/**/*.test.ts', 'tests/gold/**/*.test.ts', 'tests/crossval/**/*.test.ts'],
    globals: true,
  },
});
