# Agent Instructions

## Non-interactive benchmark commands

- Always run Vitest benchmarks in one-shot mode: use `vitest bench --run ...`.
- Do not run plain `vitest bench ...` unless explicitly asked for watch mode.
- Prefer npm scripts that are already non-interactive (`npm run bench`, `npm run bench:elementwise`).
