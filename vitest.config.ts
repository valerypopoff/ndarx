import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/spec/**/*.test.ts', 'tests/gold/**/*.test.ts'],
    globals: true,
  },
});
