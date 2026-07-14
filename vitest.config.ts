import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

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
    include: ['tests/spec/**/*.test.ts', 'tests/gold/**/*.test.ts', 'tests/crossval/**/*.test.ts'],
    globals: true,
  },
});
