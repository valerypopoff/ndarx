# Benchmarking and performance evidence

This document is the canonical performance-testing contract for ndarx. The
current repository has benchmark infrastructure, but it does **not** yet have a
protected performance baseline or a performance release gate. Historical
throughput numbers are observations from their original machines, not current
product guarantees.

[`performance-catch-up-plan.md`](performance-catch-up-plan.md) maps the current
operation-aligned gaps to staged optimization work and defines the canaries
that must remain protected while those gaps are closed.

## Current enforcement status

| Surface | Current behavior | Enforced claim |
| --- | --- | --- |
| Main CI (`ci.yml`) | Builds, tests, lints, checks compatibility evidence, and audits root dependencies | Correctness and engineering health only; no performance claim |
| Weekly snapshot (`bench-regression.yml`) | Installs the pinned Python oracle, runs the serialized Vitest inventory and canonical comparison once, saves an environment-stamped native snapshot, and generates a native/Wasm slowdown report | Report-only; command failures fail the workflow, but measured changes are not compared to a protected baseline |
| `benchmarks/comparison-report.mjs` | Runs the manifest-selected, operation-aligned ndarx/NumPy/JavaScript cases and emits validated pairwise ratios with artifact provenance | Diagnostic by default; only the retained-package runner can satisfy its source/artifact prerequisite |
| `benchmarks/regression.mjs` | Compares workload families with an explicitly selected schema-2 baseline | Enforced only when a reviewed, comparable baseline is supplied |
| `benchmarks/diagnostic-slices.mjs` | Generates a valid custom manifest with deterministic neighboring sizes and a provenance/layout sidecar | Report-only; custom manifests are never canonical or release evidence |
| `.github/workflows/benchmark-gate.yml` + `scripts/run-regression-gate.mjs` | Manually runs the strict multi-baseline gate on a runner labelled `ndarx-benchmark` | Dormant until reviewed baselines and a controlled host exist; never falls back to a hosted runner |
| `benchmarks/phase0-gate.mjs` | Preserved under `bench:legacy:phase0*` for investigation | Quarantined; it is not CI or release evidence |

The old Phase-0 CI jobs and warning-swallowing regression wrapper were removed.
Their Linux baseline files were missing measurement metadata or provenance and
could either skip comparison or give false confidence. No replacement baseline
has been invented from this Windows checkout.

The weekly workflow grants only read access to repository contents and pins
every third-party action to a reviewed commit. Updating an action is therefore
a dependency review, not an implicit move when a tag changes.

## Controlled gate and diagnostic slices

The controlled gate is intentionally a separate manual workflow. It requires a
runner with both `self-hosted` and `ndarx-benchmark` labels, because CPU model,
OS image, thread environment, and power policy are part of the schema-2
baseline identity. Dispatch it with a comma-separated list of at least three
reviewed baseline files, for example:

```text
benchmarks/baselines/protected.native.fixed-1.json,
benchmarks/baselines/protected.native.fixed-1-repeat-2.json,
benchmarks/baselines/protected.native.fixed-1-repeat-3.json
```

The paths must be distinct, regular tracked files (not symlinks) below
`benchmarks/baselines/`; each
file must be a separate `--save` observation with its own UUID `observationId`
and all three must come from the same clean source/native build. Repeating one
file three times, copying one observation under a new filename, or mixing build
identities does not count as three retained observations and is rejected before
timing. This keeps a workflow dispatch from reading arbitrary or unreviewed
evidence on a self-hosted machine.

The workflow does not pre-seed `OMP_NUM_THREADS` or the other numeric pool
variables. For a fixed run, `regression.mjs --threads <n>` sets every variable
before loading ndarx; for an inherited run, the runner preserves the host's
values exactly. This avoids exporting the literal word `inherited` to BLAS or
OpenMP libraries that expect an integer.

`.github/workflows/benchmark-gate.yml` builds the candidate on that runner,
generates the diagnostic slice artifact, and invokes
`scripts/run-regression-gate.mjs`. The launcher passes every path as an
opaque argument, so spaces in a path cannot change the command. The regression
runner exits 2 for missing, malformed, incomparable, incomplete, or unstable
baseline evidence, exits 1 for a measured regression, and exits 0 only when all
protected rows pass. The workflow has no `ubuntu-latest` fallback. Until a
controlled host and reviewed files exist, a gate dispatch is expected to fail
closed; the weekly hosted workflow remains report-only. The workflow hardcodes
three samples, a 10% noise-adjusted regression threshold, a 5% baseline-MAD
limit, and three required baseline files; changing those values is a reviewed
workflow/policy change, not a dispatch option.

`npm run bench:diagnostic:slices` writes an ignored custom comparison manifest
to `benchmarks/reports/diagnostic-slices.json` and a sidecar with the source
manifest digest, selected cases, numeric offsets, skipped neighbors, and
layout probes. The default offsets are `-128,-16,-1,1,16,128`; use
`--case`, `--offsets`, or `--max-cases` to focus an investigation. All selected
base cases are retained first; a low case cap reduces neighbor coverage rather
than dropping a base case. Every generated case is validated against the
strict comparison schema. To measure a slice, pass its manifest and a distinct
output path:

```bash
npm run bench:diagnostic:slices -- --case matmul/float64/allocate/256
node --expose-gc benchmarks/comparison-report.mjs \
  --manifest benchmarks/reports/diagnostic-slices.json \
  --output benchmarks/reports/matmul-256-neighbors.json
```

The sidecar lists positive- and negative-stride layout probes as planned
follow-up work; the generated comparison manifest currently measures the
canonical contiguous fixture only. Do not promote a neighbor or layout probe
into `comparison-cases.json` without a reviewed workload contract and stable
evidence. A generated slice is always a custom manifest, so its report remains
diagnostic even when the operation and source revision match the canonical
run.

The generator, regression CLI preflight, and cross-platform gate launcher have
focused Node tests:

```bash
npm run bench:diagnostic:test
```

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

Install both the isolated JavaScript competitors and the exact Python
comparison dependencies, then run the canonical operation-aligned report.
`bench:install:python` first asks the comparison runner which interpreter it
will use, installs into that interpreter, and reruns its preflight. It does not
silently install into one Python executable and benchmark another.

```bash
npm run bench:install:python
npm run bench:install
npm run bench:comparisons:test
npm run bench:comparisons:quick
npm run bench:comparisons
```

`npm run bench` uses a serialized, one-worker native inventory with all
Rayon/BLAS thread variables fixed to one. It writes
`benchmarks/reports/current-vitest.json`, which wraps Vitest's timing JSON with
CPU, physical-memory capacity, OS, Node, Rust, runtime tier, thread policy,
Git state, and loaded-artifact fingerprints. Use the separately named
`npm run bench:parallel` for an inherited-thread observation; it writes
`current-vitest.inherited-threads.json` and must not be compared directly with
the fixed-one-thread report.

The full and quick scripts write
`benchmarks/reports/current-comparison.json` and
`benchmarks/reports/current-comparison.quick.json`. The quick command is a
smoke check, not evidence for a release or performance claim. Use
`npm run bench:comparisons:vitest` only for the retained legacy comparison
inventory; it is serialized and recorded separately, but is not the canonical
NumPy report.
Those two `current-comparison` paths are reserved for the full checked-in
manifest with NumPy included, fixed one-thread execution, the 128 MiB lifecycle
budget, and that filename's exact full or quick timing policy. A subset,
custom manifest, inherited-thread run, skipped-NumPy run, or timing override
must use a distinct output, for example:

```bash
node --expose-gc benchmarks/comparison-report.mjs --quick \
  --case sort/float64/allocate/1K \
  --output benchmarks/reports/sort-1K-investigation.json
```

The comparison runner defaults to one thread for ndarx, NumPy, and every
detected BLAS/OpenMP pool. A fixed policy fails if a loaded pool does not
report the requested count. Use `--threads inherited` only as a separately
named observation; it preserves and records every relevant environment value
instead of pretending that an unknown default is one policy:

```bash
npm run bench:comparisons -- --threads 1
npm run bench:comparisons -- --threads inherited --output benchmarks/reports/current-comparison.inherited-threads.json
```

`npm run bench:watch` is the explicit interactive exception. Do not use plain
`vitest bench ...` in CI or scripted agent work. A multi-file direct Vitest
run must add `--run --no-file-parallelism --maxWorkers=1`; otherwise large
fixtures and native worker pools compete for CPU and memory.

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

### Artifact provenance and retained-package execution

`build.rs` and `crates/wasm/build.rs` emit an internal identity only for a clean Git worktree:
the complete lower-case `HEAD` SHA. Dirty trees, source exports, absent Git metadata, and
untracked files emit no identity. `npm run build:ts` records the same clean revision (or `null`)
and three deterministic JavaScript closure digests in
`dist/release-metadata/build-identity.json`: stable root, experimental root, and their combined
comparison closure. Reports recompute the closure actually loaded before timing; a modified
compiled module or a forged/stale sidecar therefore fails closed.

The native/Wasm slowdown worker also records the exact Wasm module and `.wasm` binary selected by
the loader (scalar, SIMD, or relaxed SIMD), rather than assuming the scalar fallback. Its report
can reach the common provenance prerequisite only when its parent receives the same retained-package
record as comparison and memory and every loaded identity matches; otherwise it remains diagnostic.

Direct checkout reports remain useful local diagnostics, but always record
`not-retained-package` among their eligibility reasons. To benchmark the exact immutable archive
set, build and retain the release archives, then use the dedicated runner:

```bash
npm run bench:retained -- --release-directory release-packages --suite comparison
npm run bench:retained -- --release-directory release-packages --suite wasm
npm run bench:retained -- --release-directory release-packages --suite memory
```

The runner validates `release-packages/manifest.json` before it invokes npm, installs the root
and current-platform archives into a disposable consumer, places a byte-identical native binary
under the temporary root package, and removes the sibling optional package so every loaded native,
Wasm, and `dist/` artifact is below `--package-root`. It writes the validated manifest and archive
digests to a temporary release-provenance record. Every report entrypoint consumes and validates
that record below the installed package root, then uses the shared artifact-provenance policy:
native (and, for the Wasm report, selected Wasm) binding identity, observed JavaScript closure,
package identity, and retained archive record must agree on one clean full SHA. A plain installed
directory and every checkout report remain diagnostic. The runner never falls back to checkout
`dist/` or mutates retained archives, and rejects passthrough attempts to replace its
`--package-root` or `--release-provenance` arguments. An established `sourceArtifactMatch` is still only a
provenance prerequisite, not a controlled-host performance or release claim.

The native/Wasm report defaults to four samples with alternating native-first
and Wasm-first worker order, fixed one-thread execution, pre-timing value and
shape checks, a retained result sink, median/MAD reporting, and full host and
artifact provenance. It is a tier diagnostic only. Use
`npm run bench:wasm:report -- --threads inherited --json <distinct-path>` for a
separately named whole-machine observation; do not compare it directly with the
fixed-one-thread report.

The Wasm report requires current native, scalar Wasm, and TypeScript builds. It
compares both tiers in the same process environment; it is not a cross-machine
release gate.

## Operation-aligned comparison contract

[`../benchmarks/comparison-cases.json`](../benchmarks/comparison-cases.json) is
the exact cross-library case manifest. A case fixes the operation, shape,
`float64` dtype, input fixture, allocation contract, ndarx API surface, and
eligible JavaScript baselines. The report adds the selected thread and output
lifecycle policies to that identity before comparing any rows. Two results
with different identities are never combined merely because their labels or
array sizes look similar.

The current manifest deliberately distinguishes:

- `stable`, the supported `ndarx` entry point whose overhead users actually
  observe;
- `experimental`, the broader unstable entry point, including preallocated
  `out` cases and operations that are not in the supported alpha contract; and
- matched JavaScript baselines only where dtype, fixture, allocation, and
  result semantics agree. A fast experimental row is not a stable product
  claim.

`bench:install` installs only the isolated JavaScript packages; it does not
modify a Python environment. `bench:install:python` is the explicit pinned
Python setup.

NumPy comparison requires exactly NumPy 2.2.6 plus threadpoolctl 3.6.0 and, for
matrix multiplication, an identified OpenBLAS, MKL, BLIS, or Accelerate
backend. The preflight verifies those requirements and actual fixed-thread
pool counts before any Node timing. The Python runner applies the thread policy
before importing NumPy. Both processes validate every declared output dtype,
shape, and length; prove the allocation contract (fresh non-shared output or
the supplied destination); prove every input fixture stayed unchanged; hash
every complete float64 output in canonical little-endian form; and retain timed
results through their declared lifecycle. Sort additionally checks exact
fixture membership and order. Every exact-case Node row is compared with every
peer even when Python is skipped; NumPy is merged only after the manifest
digest, selected cases, timing/lifecycle/thread policy, input hash, and every
output hash agree.

Both full and quick policies use 12 rounds because that is the least common
multiple of the selected two-, three-, and four-implementation Williams
counterbalanced Node-peer schedules. Custom round counts must cover whole
Node schedule cycles. When included, NumPy uses the same round count
independently in its own process; it is not interleaved with Node peers. The report uses median
throughput and median absolute deviation across rounds. Validation, fixture
construction, hashing, and garbage collection are outside timed regions.

Allocating cases cap each timed round by a declared output-byte budget (128 MiB
by default). Node requires `--expose-gc` and collects between implementations;
Python relies on CPython reference deallocation under the same per-round
iteration cap. The report records that lifecycle identifier, exact iteration
cap, thread settings, Node/CPU/runtime provenance, NumPy configuration, source
revision, manifest path/SHA-256 and exact case selection, and dirty-worktree
state. It also records path, SHA-256, size, and modification time for the loaded
native artifact and every module in the loaded `dist/` JavaScript closure, plus
a deterministic closure digest. Canonical output replacement is atomic: a
previous `current-comparison` report is archived before a new attempt. A
non-zero exit finalizes the marker as `failed`; an externally interrupted
termination that bypasses the exit handler leaves `in-progress` for the next
run to recover. When an otherwise unhandled top-level runner error is
available, its message is retained in the `failed` marker without suppressing
the original non-zero exit. In both cases a failed rerun cannot masquerade as a
new current report. A clean Git status does not bind
those ignored build outputs to the source: the report
sets `source.sourceArtifactMatch` to `not-established` unless a retained package has matching
native, JavaScript, closure, and archive identities for one clean revision. Missing source
metadata, dirty local source, a changed closure, a custom manifest, a subset, skipped NumPy, or
quick mode remain separate ordered eligibility reasons. When the complete match is not
established, the report forces `claimEligibility.eligible` to `false`. This field is only a
source/artifact/report provenance prerequisite. Controlled or release evidence
must require it to be true *and* independently satisfy the controlled-host,
tuned-backend, paired-thread-policy, and stability gates; it is never sufficient
by itself. Schema tests and final report validation fail closed when this
provenance is absent or inconsistent.

The output contains pairwise ratios for each exact case. It intentionally has
no global speed percentage: weighting unrelated operations and sizes is a
product-workload decision, not a property of the libraries. The compatibility
matrix's legacy win/loss headline is likewise an unweighted historical tally;
its generator now counts only explicit operation-aligned groups and never
selects the best unrelated ndarx row as a substitute.

## Protected regression semantics

`benchmarks/regression.mjs` groups its current KPIs into creation, elementwise
allocation, reduction, matrix multiplication, metadata access, and indexing
families. A schema-2 baseline records:

- exact operating system release, architecture, CPU model, logical CPU count, physical-memory capacity, and every relevant thread environment variable;
- exact Node.js, V8, and N-API versions;
- native or Wasm backend tier;
- exact Rust compiler and host target;
- declared Rust flags and target-feature policy;
- the clean source revision, loaded native and JavaScript build identities, the
  native/JavaScript identity comparison, and whether the worktree was clean
  when the artifacts were built;
- a UUID `observationId` that identifies this retained measurement (gate mode
  requires distinct IDs and one shared source/native build across its files);
- sample count, warmup/timing policy, fixed or inherited thread policy, aggregation rule, and workload-family set;
- per-case family, throughput, latency, and observed relative standard deviation.

A fixed thread policy is exported before the ndarx backend loads, then captured
in both the snapshot and comparison environment. Consequently, saving and
comparing with the same command line has the same policy identity; use a
separately named snapshot for an inherited-thread observation.

When creating several reviewed baselines sequentially, `--save` treats
`benchmarks/baselines/` as an evidence output directory for the clean-source
check. Changes anywhere else in the worktree still mark the observation dirty;
the controlled gate itself always checks the complete worktree.

A comparison exits with status 2 instead of passing when the baseline file is
missing, malformed, uses an older schema, has different environment or policy
metadata, omits a current case, changes a case's family, or contains an invalid
measurement. A comparable run exits with status 1 for a measured regression and
0 only when every protected result is present and within the configured
noise-adjusted threshold.

The initial beta gate candidate is a per-case 10% maximum regression against
the separately reviewed controlled-host baseline (`--threshold 10`), not a
cross-library score. That number is a policy target until the first controlled
baseline establishes normal variance; accepting or changing it requires a
reviewed policy change, never an automatic baseline rewrite. Cross-library
ratios remain diagnostic even after regression gating is enabled.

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
- Use only the operation-aligned report for competitor ratios. Even there,
  record the selected native backends: an equal case contract does not make a
  portable kernel and a tuned BLAS implementation equivalent products.
- Re-run correctness, storage-safety, and memory checks before accepting a
  performance optimization.

The roadmap keeps performance report-only until comparable native and Wasm
baselines exist on controlled hosts and real Node.js preprocessing canaries
validate installation, behavior, memory, and throughput. Its performance
policy and M7-M8 gates define when those observations become protected release
evidence.
