import { defaultExclude, defineConfig } from 'vitest/config';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
// Archived source is evidence, never executable test or benchmark inventory.
// Copy public defaults so CLI exclusions cannot mutate Vitest's global defaults.
// Share this array: Vitest 3 appends CLI --exclude to test.exclude before using
// benchmark.exclude, so separate arrays would silently discard CLI exclusions.
const exclude = [...defaultExclude, 'benchmarks/reports/**'];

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
  test: {
    exclude,
    benchmark: { exclude },
    include: ['tests/spec/**/*.test.ts', 'tests/gold/**/*.test.ts', 'tests/crossval/**/*.test.ts'],
    globals: true,
  },
});
