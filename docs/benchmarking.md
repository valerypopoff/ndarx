# Benchmarking and performance evidence

This document is the canonical performance-testing contract for ndarx. The
current repository has benchmark infrastructure, but it does **not** yet have a
protected performance baseline or a performance release gate. Historical
throughput numbers are observations from their original machines, not current
product guarantees.

## Current enforcement status

| Surface | Current behavior | Enforced claim |
| --- | --- | --- |
| Main CI (`ci.yml`) | Builds, tests, lints, checks compatibility evidence, and audits root dependencies | Correctness and engineering health only; no performance claim |
| Weekly snapshot (`bench-regression.yml`) | Runs the Vitest benchmark inventory once, saves an environment-stamped native snapshot, and generates a native/Wasm slowdown report | Report-only; command failures fail the workflow, but measured changes are not compared to a protected baseline |
| `benchmarks/regression.mjs` | Compares workload families with an explicitly selected schema-2 baseline | Enforced only when a reviewed, comparable baseline is supplied |
| `benchmarks/phase0-gate.mjs` | Preserved under `bench:legacy:phase0*` for investigation | Quarantined; it is not CI or release evidence |

The old Phase-0 CI jobs and warning-swallowing regression wrapper were removed.
Their Linux baseline files were missing measurement metadata or provenance and
could either skip comparison or give false confidence. No replacement baseline
has been invented from this Windows checkout.

The weekly workflow grants only read access to repository contents and pins
every third-party action to a reviewed commit. Updating an action is therefore
a dependency review, not an implicit move when a tag changes.

## Dependency setup

Install the supported build and test graph from the root lockfile:

```bash
npm ci
```

Third-party comparison libraries are deliberately isolated in
`benchmarks/package.json` and `benchmarks/package-lock.json`. They are not
installed for a normal build, test, consumer install, or root audit. Install
them only when running `bench:comparisons`, the standalone regression scripts,
or the benchmark-enabled compatibility generator:

```bash
npm run bench:install
```

That command uses `--ignore-scripts` because the legacy `numjs` dependency tree
contains old native install hooks. As reviewed on 2026-07-14, the isolated tree
still reports 8 known vulnerabilities (5 high and 3 critical), primarily in the
unmaintained `numjs`/`sharp`/`cwise` chain. Treat its inputs as trusted local
benchmark data only; do not use that tree in production code or CI that handles
untrusted packages. Numeric comparisons go through `benchmarks/numjs-numeric.cjs`
so the unused image/sharp entrypoint is never loaded. The root dependency graph
audits cleanly and is the graph enforced by main CI.

## Running benchmarks

Build release artifacts before measuring:

```bash
npm run build:rs
npm run build:ts
```

Vitest benchmarks must always run in one-shot mode in automation:

```bash
npm run bench
npm run bench:elementwise
npx vitest bench --run benchmarks/reductions.bench.ts
```

After `npm run bench:install`, run the isolated competitor suite with:

```bash
npm run bench:comparisons
```

`npm run bench:watch` is the explicit interactive exception. Do not use plain
`vitest bench ...` in CI or scripted agent work.

Benchmark imports must respect the product boundary they measure. Workloads
that use long-tail operations such as sorting or extended constructors import
`js/experimental` explicitly; supported-root workloads import `js/index`.
Do not broaden the supported root merely to keep an old benchmark import
working. Built standalone tools follow the same rule with `dist/index.js` and
`dist/experimental.js`; the compatibility generator, FFT tools, legacy Phase-0
gate, and controlled creation/view microbenchmark intentionally use the
experimental entry point, while the regression and native/Wasm report workers
exercise supported-root operations.

Other report-only tools are:

```bash
node --expose-gc benchmarks/memory-check.mjs
npm run bench:wasm:report
```

The Wasm report requires current native, scalar Wasm, and TypeScript builds. It
compares both tiers in the same process environment; it is not a cross-machine
release gate.

## Protected regression semantics

`benchmarks/regression.mjs` groups its current KPIs into creation, elementwise
allocation, reduction, matrix multiplication, metadata access, and indexing
families. A schema-2 baseline records:

- exact operating system release, architecture, CPU model, and logical CPU count;
- exact Node.js, V8, and N-API versions;
- native or Wasm backend tier;
- exact Rust compiler and host target;
- declared Rust flags and target-feature policy;
- sample count, warmup/timing policy, aggregation rule, and workload-family set;
- per-case family, throughput, latency, and observed relative standard deviation.

A comparison exits with status 2 instead of passing when the baseline file is
missing, malformed, uses an older schema, has different environment or policy
metadata, omits a current case, changes a case's family, or contains an invalid
measurement. A comparable run exits with status 1 for a measured regression and
0 only when every protected result is present and within the configured
noise-adjusted threshold.

These strict comparisons intentionally reject a baseline when a hosted runner's
CPU or OS image changes. Hosted runners are suitable for report-only trend
collection; a protected gate needs a stable, dedicated runner or an equally
controlled benchmark host.

## Establishing or refreshing a baseline

Baseline refresh is a reviewed operation, not an automatic reaction to a red
performance check.

1. Choose a stable benchmark host and pin Node, Rust, compiler flags, thread
   counts, native/Wasm tier, and power/performance policy.
2. Set `NDARX_BENCH_TARGET_FEATURES` to a truthful description of the actual
   build target features. Keep `RUSTFLAGS` or `CARGO_ENCODED_RUSTFLAGS` set to
   the values used for the build.
3. Install both lockfiles and produce a clean release build.
4. Save a candidate without comparing it:

   ```bash
   node benchmarks/regression.mjs --save --samples 3 --baseline benchmarks/baselines/candidate.native.json
   ```

5. Inspect the complete JSON: provenance, environment, policy, workload
   families, noise, and surprising results. Repeat on the same host to establish
   stability; do not edit measurements by hand.
6. Review and commit the accepted baseline in a change separate from the code it
   will later judge. Rename it for the exact controlled environment.
7. Wire a protected CI job only after that same environment can reproduce the
   baseline. Invoke the comparison with the same sample count and explicit path:

   ```bash
   node benchmarks/regression.mjs --samples 3 --threshold 10 --baseline benchmarks/baselines/protected.native.json
   ```

Never copy, scale, round, or translate results between Windows and Linux, CPU
models, Node releases, compiler versions, target-feature sets, native and Wasm
tiers, or measurement policies. Never let a comparison job create its own
missing baseline; that compares the candidate to itself.

## Interpreting results

- Use workload-family trends to decide where to investigate; do not optimize a
  single literal benchmark at the expense of the family.
- Check relative standard deviation before attributing a small delta to code.
- Compare native and Wasm only when both artifacts were built from the same
  source and measured in the same job.
- Treat competitor results as contextual because libraries may use different
  dtypes, allocation contracts, threading, and native backends.
- Re-run correctness, storage-safety, and memory checks before accepting a
  performance optimization.

The roadmap keeps performance report-only until comparable native and Wasm
baselines exist on controlled hosts and real Node.js preprocessing canaries
validate installation, behavior, memory, and throughput. Its performance
policy and M7-M8 gates define when those observations become protected release
evidence.
