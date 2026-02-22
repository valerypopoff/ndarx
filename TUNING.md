# ndarx Per-Op Tuning Protocol

## Workflow Checklist

1. Benchmark the target op before changes:
`npm run bench -- --filter <op>`
2. Implement one focused change in the operation file.
3. Benchmark again with the same filter and representative sizes.
4. Set or adjust thresholds in `js/dispatch-policy.ts` (or per-op override in the op factory).
5. Run full validation:
`npm run test:ci && npm run test:gold && npm run test:crossval`

## Choosing the Execution Path

Use this decision framework per op and size:

1. Measure JS-loop time and native (FFI + Rust kernel) time at sizes `8, 64, 512, 1K, 4K`.
2. Find the crossover size `N` where native consistently wins.
3. Set JS threshold to the largest size where JS is still faster or equal.
4. If no crossover favors JS, keep threshold at `0` (always native).

## Where to Change Things

- Dispatch defaults: `js/dispatch-policy.ts`
- Binary/unary ufunc dispatch and overrides: `js/ufunc.ts`
- Creation fast paths: `js/api.ts`, `js/loader.ts`
- Native kernel improvements: `crates/core/src/ufunc.rs`, `crates/core/src/reduce.rs`, `crates/core/src/linalg.rs`

## Adding a New Fast Path

1. Add the implementation (JS-lite loop, SIMD kernel, or parallel kernel).
2. Keep fallback path behavior identical.
3. Gate with a threshold/predicate in one place.
4. Add/extend tests for edge cases (NaN, zero-size, shape mismatch, dtype behavior).
5. Benchmark and record observed crossover rationale near threshold constants.

## Bench Regression Guard

- Save/refresh baselines in `benchmarks/baselines/`.
- CI warning check uses:
`npm run bench:regression:warn`
- Local strict regression check (fails on degradations):
`node benchmarks/regression.mjs --threshold 10 --baseline benchmarks/baselines/baseline.ci.native.linux-x64-node20.json`
