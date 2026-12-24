# Development and CI

Run commands from the repository root. Start with [setup](#clean-setup),
then [build](#building) the backends your change affects. Use the
[local checks](#required-local-checks) before review.

| If you need to… | Start here |
| --- | --- |
| Choose work or check its status | [Execution queue](../plan.md#execution-queue) and [task guides](implementation/README.md) |
| Find the code responsible for a behavior | [Architecture and ownership](architecture.md#ownership-map) |
| Change the supported API | [Product contract](../PRODUCT.md), [API reference](api-reference.md) and [compatibility policy](compatibility.md) |
| Verify memory, safety or recovery | [Testing](testing.md), [storage invariants](storage-invariants.md) and [worker checks](worker-validation.md) |
| Compare complete jobs with other Node libraries | [Startup and crossover](developer-fit-beta.md#reproduce-the-calibration-comparison), [application results](workflow-comparison.md) and [reproduction commands](workflow-comparison.md#reproduction) |
| Measure individual operations or workers | [Benchmarking](benchmarking.md) and [worker timing](worker-validation.md#summary-worker-latency) |
| Check a package or a historical candidate | [Package checks](#package-checks) and [release progress](#release-progress) |

## Supported development toolchain

- Node.js 22.x, 24.x or 26.x and npm. Build release artifacts with Node 24. Use the committed `package-lock.json`.
  See the [runtime matrix](runtime-support.md) for supported targets.
- Rust via rustup and the platform's native build tools. The
  [toolchain file](../rust-toolchain.toml) pins Rust 1.95.0, Clippy and
  rustfmt. Use `--locked` with the committed Cargo locks.
- Wasm builds require `wasm-pack`. RustSec checks require `cargo-audit`.
  The install commands below match [CI](../.github/workflows/ci.yml).
- Python is optional except for [fixture regeneration](#compatibility-matrix)
  and Python comparisons. Use separate environments for the different NumPy pins.

## Clean setup

```sh
npm ci
rustc --version
cargo --version
npm run build:debug
npm run test:ci -- tests/spec/alpha-public-api.test.ts
```

The debug build compiles the native addon and TypeScript. The focused
test checks the root API. For an end-to-end example follow
[Getting started](getting-started.md). Install the additional tools
once when running the full checks.

```sh
cargo install wasm-pack --locked --version 0.13.1
cargo install cargo-audit --locked --version 0.22.2
```

## Building

| Target | Commands, in order |
| --- | --- |
| TypeScript only | `npm run build:ts` |
| Debug native plus TypeScript | `npm run build:debug` |
| Release native plus TypeScript | `npm run build` |
| Release native, scalar Wasm and TypeScript | `npm run build:all` |
| Both adapters for local checks | `npm run build:rs:debug`, `npm run build:wasm`, `npm run build:ts` |

Run scalar checks before adding optional Wasm flavors. A successful scalar
build replaces the generated set. For all flavors, build scalar, then
`npm run build:wasm:simd`, then `npm run build:wasm:relaxed-simd`,
then rebuild TypeScript. With a matching local `wasm-bindgen`, append
`-- --no-install` to each Wasm build for offline work. This also skips
downloadable wasm-opt and changes the optimization conditions.

Use the package scripts. `build:ts` clears `dist/`, generates the source
identity, compiles and writes `dist/release-metadata/build-identity.json`.
Bare `tsc` bypasses that process. The native scripts regenerate the loader.
Keep generated loaders, declarations, native binaries, `dist/` and
`wasm-dist/` out of commits.

Builds and tests that write identity files must run sequentially in a
checkout. A verifiable build requires the physical Git root, a full HEAD
revision, clean tracked and untracked status and no hidden index entries
(`assume-unchanged` or `skip-worktree`). A dirty development build can
have a null identity. Rebuild after any source or documentation change
before collecting revision-bound evidence. Keep timing runs isolated.

## Deployment and lookup checks

After a build, run the following from the root. Allow npm to read the
cached TypeScript and Node declarations for offline standalone installs.

```sh
npm run test:app
NDARX_FORCE_WASM=1 npm run test:app
npm run docs:api:test
node scripts/generate-api-reference.mjs --check
```

In PowerShell use `$env:NDARX_FORCE_WASM='1'` for the second command and
restore the previous value afterward. `npm run beta:preflight` runs both
tiers automatically. It checks the relocated app, executable lookup
examples and externalized ESM and CommonJS bundles. See the
[deployment guide](deployment.md) for the separate local container matrix.

Maintain short examples in [api-help.cjs](../examples/recipes/api-help.cjs).
Lookup and the generated reference use the same expressions. Search
also matches names and NumPy aliases in the manifests. Edit behavior
in [the compatibility record](tier1-compatibility.json) and regenerate
with `npm run docs:api`. The reference rejects duplicate scope overrides
except for the narrower `arrayFromFlat` alias. Add allocation and error
tests when changing [grouped reductions or paired coordinates](getting-started.md#group-sensor-batches-in-the-development-checkout).

Run `python tests/crossval/check_developer_fit.py` with NumPy 2.2.6 and a
built checkout for 918 comparisons per backend. Covers Float32 and
Float64, all 15 grouped reducers, paired selections, arbitrary order,
missing readings, transposed and reversed inputs and retained dimensions.
The existing fixture-backed parity inventory remains separate.

On contiguous input, adjacent grouped axes use a reshape view and a
single backend reduction. A gap requires an axis permutation. Noncontiguous
input can require a full logical-order copy. Always release private Wasm
temporaries without releasing the caller's array or result. Pair selection
uses a flat gather on C layouts and reads requested elements on other
layouts. Widening new integer spans has a temporary Float64 vector.
None of these changes alter the qualified archive bytes.

### Array workflow checks

Build the native addon and every Wasm flavor before building TypeScript.
Run `npm run adapter:check` after each Wasm build. Both adapters must
provide `linearQuantileWithPolicy` and `quantileVectorWithPolicy` for
fractional selection, along with byte export for boolean masks. A stale
binary can load while missing a new method.

```sh
npm run typecheck:public
npm run api:check
npm run example:normalize
python tests/crossval/check_array_workflows.py
```

Use NumPy 2.2.6 for the last command. Its 24 seeded inputs give 576
comparisons per tier, with exact checks for Float32, indices and masks,
and 1e-13 relative and absolute tolerances for Float64. The
[behavior tests](../tests/spec/ergonomics.test.ts) also cover empty
views, ranked Int32 slices, coordinate list ownership, invalid options,
singleton reads, signed zero and a discontinuity at one third between
widely separated values.

- Use the captured permutation and basic index kernels for singleton
  views and transposes. Reshaping a noncontiguous view can copy data.
- The selection kernel accepts fractions directly. Converting one third
  to a percent and back gives a position just below 1 on four samples.
  Preserve that case when changing either adapter.
- Contiguous final-axis gathers copy four or eight bytes per value after
  validating each index. Keep strided and non-final-axis fallback tests.
  Stable sorting uses a temporary Int32 permutation. A flattened strided
  sort can also need an input copy.
- Position helpers snapshot the input and stage Int32 coordinates in JS.
  For direct filtering use `booleanMask` to avoid those temporaries.
  Read-only TypeScript arguments still require runtime snapshot validation.
- Run `npm run beta:preflight` to check the installed declarations,
  lookup examples, [normalization app](../examples/preprocessing/normalize.ts)
  and original nine recipes. The new app travels separately from the
  immutable release recipe inventory.

## Check the TypeScript recipes

The development checkout has nine self-contained recipes. Search with
`npm run recipes -- --find depth camera` or `--find selectFloat32Rows`
for [camera](../examples/recipes/camera.ts). It checks owned results and
reads only the returned XYZ prefix on a reusable frame. Search for
`relative centering` or `Float32 projection` for [project](../examples/recipes/project.ts).
Its typed `makeProjector(features, weights)` snapshots the weight matrix,
widens incoming Float32 rows into private Float64 scratch and returns
independent Float64 energies. Scratch above 1 MiB shrinks on the eighth
consecutive valid packet using at most a quarter of its capacity. This
keeps storage reusable through short gaps and sustained large frames.
Idle streams retain their workspace until resumed or discarded.
The helper is example code. Copy it into the application.

Search for `shifted holdout` to run [fit](../examples/recipes/fit.ts).
For flagged sensor batches see [trainValidatedBatch](../examples/array-apps/README.md#forecast-safeguards).
It requires caller-selected condition and holdout MAE limits. Prepare
independent sensor changes after the split. A warning blocks use of the
new candidate even if its holdout error is small. The ordinary batch
function retains its reporting-only behavior.

The seven-recipe record below belongs to the frozen beta. Its archived
checks retain the original count. New local rehearsals require nine.

On Windows x64 all seven compiled recipes ran against the unchanged
[beta archives](../plan.md#p1-beta-preparation) on native and relaxed
SIMD Wasm with Node 22.22.3, 24.15.0 and 26.15.1. A single local timing
pass per tier and major used the [comparison fixtures](workflow-comparison.md#reproduction)
with the compiled recipe functions. Including conversion back to Float32
for comparison, 512 projection jobs after 32 warmups gave medians of
21–33 µs, p95 of 37–72 µs and peak RSS of 47–54 MiB. Calibration with
128 jobs after 32 warmups gave 157–254 µs, 224–469 µs and 50–59 MiB.
These are spot checks. Tail times varied and the calibration recipe also
validates saturation and exports separate arrays. Keep the four-process
baseline for performance decisions.

Separate Windows Node 22 standalone tests passed after relocation and
offline reinstall on each tier, including all seven recipes, 173 application
checks and 40 held-out predictions per tier.

Before installing dependencies, try `npm run recipes -- --find fft`.
Discovery reads the local catalog without loading ndarx or TypeScript.
After building, use `npm run recipes` to compile and run the
[task index](api-reference.md#find-a-working-example) examples. For a
single example use `npm run recipes -- align`. The [recipe project](../examples/recipes/tsconfig.json)
uses strict Node16 resolution against the built package declarations.
It deliberately omits the repository source aliases. Output goes to
`target/recipes`, outside the package. The native and Wasm example jobs
in CI set `NDARX_EXPECT_TIER` to catch unexpected fallback.

Keep each file self-contained, with deterministic input, an assertion
on the result and an import from `ndarx`. Add its name to
[`run.cjs`](../examples/recipes/run.cjs) with the task, APIs and search
terms a caller might know. Set `kit` to the original example's task or
`null` if none exists. Supply `checkoutOnly` with the missing feature when
the current file requires newer declarations. Update the README task index, then run
`npm run docs:api` and `npm run docs:api:test` to refresh and check the
[reference links](api-reference.md#find-a-working-example).
Run both [native and forced Wasm](getting-started.md#exercise-the-nodejs-wasm-fallback)
before changing the guidance. Use the workflow benchmarks for performance
claims. Recipe fixtures are intentionally small.

### Check inspection and data exchange

Run `npm run test:ci -- tests/spec/developer-experience.test.ts tests/spec/npy.test.ts`
and repeat with `npm run test:ci:wasm:all --` followed by the same files.
The [inspection tests](../tests/spec/developer-experience.test.ts) include a
100-million-element broadcast view. Logging must sample at most eight values
or identify pending work without evaluating it. Keep the JSON size checks
ahead of data access. Preserve logical traversal for strided inputs and
reject nonfinite JSON values by default. Only an explicit
`toJSON({ nonFinite: 'null' })` maps them to null. The property key
supplied by JSON.stringify must always take the strict path.

The [NPY tests](../tests/spec/npy.test.ts) include NumPy 2.2.6 bytes and a
column projection. The [porting example](getting-started.md#exchange-numpy-files)
runs in both directions. For the local Windows Node 22 check, Python
generated 216 files from the Cartesian product of three dtypes (`f4`, `f8`,
`i4`), two byte orders, C and Fortran allocation, format versions 1–3 and
shapes `()`, `(7,)`, `(2,0)`, `(3,5)`, `(2,3,4)` and `(2,2,2,3)`. Inputs
included signed zero, NaN and infinities. Both runtimes loaded and saved
all 216. NumPy verified shape, native-endian dtype and C-order bytes after
conversion to the output byte order, with `allow_pickle=False`.

An additional Windows Node 22 and 24 spot check used NumPy 2.2.6
`default_rng(7181)` Float32 normal draws. For each row count in
`[0,1,2,7,25,96]` and inner width `k` in `[0,1,2,3,13,64,97,384]`,
draw a matrix `A` then a vector `q`. Compare `A @ q`, `q @ A.T` and
`q @ q` against NumPy. All 144 products per configuration met
`abs(error) <= 2e-6 * (max(1, sqrt(k)) + abs(reference))`. The maximum
absolute differences were 0.000153 on native and 0.000275 on Wasm.
These observations describe that sample. They do not guarantee identical
rounding or an error bound for arbitrary data.

### Batch embedding queries

Use `npm run recipes -- embeddings` for the [standalone service example](../examples/recipes/embeddings.ts).
Transfer the dedicated corpus once. The worker owns a normalized snapshot.
Clone the small request so the caller can reuse it. Bound requests before
posting. The recipe tests tied matches, overload, invalid inputs and recovery.
It does not implement service-level timeouts, worker replacement or an index.

To measure the search itself, run `node benchmarks/embedding-search.mjs batch`
in the built checkout. The [one-shot comparison](../benchmarks/embedding-search.mjs)
also accepts `js`, `column`, `vector`, `worker`, `scoped` and `scoped-worker`.
Repeat with `NDARX_FORCE_WASM=1`. Each fresh process searches 8,192 unit
vectors with 384 Float32 features for eight pre-normalized queries per request.
It checks all eight IDs, warms up 12 requests and measures 64. Worker time
includes messaging. Startup, data generation and normalization are outside
the timer. Peak RSS covers the whole process. JS streams eight Number
accumulators per row. The array paths use Float32 and the batch creates
256 KiB of scores. The corpus has clear winners, so test small margins
against an independent higher-precision reference before deployment.

Windows x64, Node 22.22.3 and 24.15.0. Each entry is the median of three
fresh processes, reversing order between passes. Times are median / p95
milliseconds per eight queries. RSS and callback columns show Node 22 / 24.

| Path | Node 22 ms | Node 24 ms | Peak MiB | Queued callback p95 ms |
| --- | ---: | ---: | ---: | ---: |
| JS loop | 8.00 / 9.05 | 8.19 / 15.84 | 66 / 59 | 9.09 / 15.90 |
| Native vectors | 2.46 / 4.81 | 2.59 / 6.51 | 104 / 96 | 4.84 / 6.72 |
| Native batch | 0.49 / 0.58 | 0.58 / 0.73 | 123 / 116 | 0.59 / 0.74 |
| Native worker | 0.66 / 0.84 | 0.77 / 1.01 | 133 / 112 | 0.05 / 0.06 |
| Wasm vectors | 11.81 / 16.39 | 12.47 / 19.63 | 106 / 99 | 16.45 / 19.71 |
| Wasm batch | 2.33 / 3.24 | 2.50 / 3.73 | 116 / 108 | 3.39 / 3.76 |
| Wasm worker | 2.47 / 3.88 | 2.38 / 3.50 | 106 / 107 | 0.08 / 0.06 |

For synchronous Wasm batches `withFloat32Scope` reduced peak RSS to
101 / 95 MiB and medians to 2.02 / 2.08 ms. In the worker the same
change saved under 2 MiB while Node 24 p95 rose to 6.19 ms. Keep the
simple worker path. Vector inputs simplify one query. The older column
shape took 2.34 / 2.28 ms for eight native calls and 11.69 / 13.61 ms
on Wasm. For throughput, batch. Treat p95 as directional on this host.
The queued `setImmediate` measures event-loop delay during a request.
It cannot predict network latency or replace a service load test.

### Check recipe compatibility offline

From the built repository root, point the checker at an already verified,
extracted root package. For a local consumer, for example, run
`node scripts/check-recipe-builds.mjs ../my-app/node_modules/ndarx`.
The checker requires the frozen commit `6909566` in local Git history.
It reads the seven original files from Git without fetching or switching
branches. It checks their pinned links and uses strict TypeScript against
the kit declarations, then checks current files against both builds.
The expected results are nine current examples on the checkout, seven
originals on the kit, and three current files on the kit. Any change to
the set of incompatible files fails the check. It does not install or
execute the supplied package. For runtime checks run each matching set
with its own package and verify the selected tier with `showRuntime()`.

The [cross-platform recipe run](https://github.com/valerypopoff/ndarx/actions/runs/50834804545)
checked the seven recipes from `b644379` on Ubuntu 24.04 x64 (Node 22.23.5
and 24.22.3) and macOS 15 arm64 (Node 22.24.0 and 24.24.0). Each runner
built a debug native addon and also ran the same portable Wasm build.
All 56 recipe executions passed with identical printed results. This
checks the examples and backend selection. It does not measure speed.

### Blind onboarding checks

Seven independent AI sessions started at the README in an already built
checkout. Each had access to public docs, examples, declarations and the
CLI. Task prompts gave inputs and expected behavior without naming APIs.
The first three sessions and three fresh repeats completed the same tasks.

| Task | What needed clarification |
| --- | --- |
| Repair two interleaved batches, count faults and retain the first RMS | Signed infinity counts are per sample. Saturated frames count once per row. |
| Select fallback readings, demand and IDs twice with fewer valid rows | Every selector requires a finite result. Consume returned prefixes before reuse. The fallback tooltip belonged on `readFiniteColumns`. |
| Fit a line, reject a constant predictor and flag large offsets | Search for `intercept`, pack the design once and read two coefficients for raw prediction batches. |

A seventh session ranked three-column alerts twice and verified independent
results. All sessions completed their tasks. The repeated tasks checked
whether the examples could be adapted after editing. They cannot establish
faster onboarding, human usability or clean-install readiness.

## Installed application coverage

The [standalone starter](getting-started.md#run-outside-the-checkout) creates a
private, editable project from one recipe. After `npm run build:debug`, run
`npm run test:app` for native. For Wasm, build the fallback and set
`NDARX_FORCE_WASM=1` before the same test. It checks destination collisions,
copies only the project inputs and local archives to another directory,
reinstalls offline with the populated npm cache and checks local resolution,
backend selection and execution. This is a development check. Release archive
validation and the retained preview workflow remain separate.

Windows x64 checkout trials reproduced a root-only install that passed
strict TypeScript compilation and failed at runtime after a native-only
build. The starter passed creation, relocation and restart checks on Node
22.22.3 and 24.15.0 with native ranking and Wasm-only sensor cleaning.
The latter build had no native addon. The root lockfile now pins the
coverage toolchain's transitive `semver` to 7.8.6.

The native and Wasm smoke checks and `npm run test:app` share
`scripts/packed-consumer.mjs`. Each install exercises 33 CSV, 68 batch,
73 array workflow and 5 financial tests. The array suite includes the
camera and regression controls from `tests/support`, plus ranking, meter
costs, channel spread, depth selection, fallback readings and fault repair.
Update the explicit file list when adding an application. The preview test
compares it with every application module on disk. The historical 6f8c108
replay keeps its original three suites and exact counts.

The starter also compiles the checkout's recipes in the relocated ESM project.
On npm 11.19.1 a newly generated lock could omit unavailable platform
packages and then fail `npm ci` even with optional installs disabled.
The starter records missing optional entries under ndarx and preserves
the installed archive paths and integrity hashes. Test with a new folder
and a populated cache. See [standalone installation](getting-started.md#run-outside-the-checkout).

## Required local checks

Run `npm run adapter:check` on freshly built bindings and
`node scripts/check-alpha-backend-parity.mjs` with both runtimes present.
Both backends must expose the percentile functions that accept a missing-data
policy. The adapter check loads each built Wasm variant directly and requires
`selectDenseXYZ` only on SIMD and relaxed SIMD. A scalar-only CI build must
also pass. Keep the randomized
fixture limit at 16 KiB per record so the complete corpus and the 4 MiB
allowance for direct cases and metadata fit the 16 MiB process output cap.
Regenerate fixtures in a separate clean checkout when checking identity.

After building both backends, run `npm run beta:preflight` from the checkout
with npm dependencies cached, including TypeScript, Node types and fft.js.
It runs offline and checks policy, inventory, API reference, docs and archive
layout before relocating a standalone app on native and Wasm. Repeat after
README edits. Both installs must run nine recipes and pass 33/68/73/5
tests. Only the exact frozen kit revision uses seven recipes and 33/68/67/5
in [report validation](../scripts/beta-policy.mjs). This local check cannot
qualify a release across platforms or authorize publication.

During development, run focused tests with `npm run test:ci -- <file>`
or `npm run test:ci -- --force-wasm <file>`. For a full review build
both adapters as above, then run these commands in order. Inspect failures
before proceeding. Update the owning documentation alongside code, tests,
contracts and generated evidence.

```bash
cargo fmt --all -- --check
cargo clippy --locked --workspace -- -D warnings
cargo clippy --locked -p ndarx-core --examples --test preallocated_allocations --test preallocated_add_placements -- -D warnings
cargo test --locked -p ndarx-core
cargo test --locked -p ndarx-core --no-default-features
cargo test --locked -p ndarx-core --example add_lifetime --example pool_transitions --example preallocated_layout --example layout_matmul --example sum_dispatch
cargo test --locked -p ndarx-core --no-default-features --example add_lifetime --example pool_transitions --example preallocated_layout --example layout_matmul --example sum_dispatch
cargo test --locked -p ndarx-core --no-default-features --test preallocated_allocations --test preallocated_add_placements
cargo check --locked --workspace --all-targets
cargo check --locked -p ndarx-core --no-default-features
cargo check --locked -p ndarx-core --no-default-features --features faer-backend
npm run build:ts
npm run api:check
npm run adapter:check
node scripts/check-alpha-backend-parity.mjs
npm run typecheck:public
npm run typecheck:harness
npm run runtime:check
npm run compat:validate
npm run docs:api:test
npm run docs:api -- --check
npm run docs:claims
node --test scripts/check-doc-links.test.mjs
node scripts/check-doc-links.mjs
npm run test:ci
npm run compat:drift
npm audit --audit-level=high
npm audit --omit=dev --audit-level=high
cargo audit --deny warnings --ignore RUSTSEC-2024-0436 --ignore RUSTSEC-2026-0173
```

### Checks by change

For [table preparation](getting-started.md#prepare-a-table), run
`npm run test:ci -- tests/spec/float-preparation.test.ts tests/crossval/alpha-crossval.test.ts tests/crossval/alpha-randomized-crossval.test.ts`
and repeat with `--force-wasm`. Rebuild both adapters after changing
the shared comparison and clipping kernels. Use the [preparation
benchmark](benchmarking.md#float64-preparation) to check speed and memory.

For the optional [NumPy file adapter](../examples/numpy-files.mjs),
install the pinned comparison peers with `npm ci --prefix benchmarks/p0 --ignore-scripts`
and use Python with the fixture NumPy version. Run
`node --test benchmarks/p0/numpy-files.test.mjs` normally and with
`NDARX_FORCE_WASM=1`. Python creates C-order files and verifies the
transposed results. The tests also cover offset buffers, invalid layouts,
unsupported dtypes and truncated files. Keep the codec out of the package
dependencies and the supported entry point.

For byte conversions, run `npm run test:ci -- tests/spec/uint8-import.test.ts tests/spec/uint8-export.test.ts`
and repeat with `--force-wasm` after the file names. Use the
[camera control](testing.md#signal-image-and-regression-controls) to verify
both payload sizes and exact RGB output against fresh packages. For
Wasm byte projections, include `tests/spec/wasm-byte-projection.test.ts`
and run the [repeated Float64 control](testing.md#repeated-wasm-byte-projections).

For large Float64 or scoped view changes, run `tests/spec/dense-lifetime.test.ts`,
`tests/spec/dense-snapshot.test.ts` and `tests/spec/scoped-transpose.test.ts`
on both backends.
Then run the [installed Wasm lifetime checks](testing.md#installed-wasm-lifetime)
without exposed GC. On Linux x64 Node 24 run the [mixed batches](testing.md#linux-node-24-dense-snapshots)
both normally and with `--synchronous`. Include a CPU-pinned repeat and the
two [fixed-size runs](testing.md#installed-wasm-lifetime). Compare process
peaks across fresh workers and warmed RSS growth within each worker.
Include the first use of each result in timings. The core allocation test
`private_dense_mean_avoids_a_full_input_copy` protects the private Wasm
column mean path. Ordinary reductions retain their layout normalization.
For [scalar vector operations](storage-invariants.md#large-wasm-float64-vectors),
also run both [full-size application schedules](testing.md#full-size-signal-and-regression-soaks).

| Change | Additional checks |
| --- | --- |
| Core, public API or adapters | `npm run test:ci:wasm:all` after the scalar build. Follow [contract tests](testing.md#supported-alpha-contract-gates) and [evidence update order](validation-dependency-map.md#required-update-sequence). |
| Storage, indexing or unsafe code | [Storage and view tests](testing.md#focused-storage-and-view-contract), Miri, AddressSanitizer and [bounded fuzzing](testing.md#bounded-cargo-fuzz-targets) |
| Array lifetime | [Native memory controls](testing.md#native-memory-controls), [teardown](testing.md#native-worker-teardown) and `npm run memory:soak:native` on each supported Node major without exposed GC |
| Numerical behavior | [Numerical checks](implementation/07-numerical-correctness.md#focused-implementation-gate) and [application precision](testing.md#application-precision-controls) |
| Examples | `npm run test:preview-consumer`, [batch checks](worker-validation.md) and [installed applications](testing.md#installed-application-matrix) |
| Signal, image and regression | [Standalone recipes](../examples/array-apps/README.md) and [installed copy checks](testing.md#signal-image-and-regression-controls) |
| Wasm build tooling | `node --test scripts/build-wasm.test.mjs`, scalar suite, each shipped flavor and [package checks](#package-checks) |
| Benchmarks | [Dependency setup](benchmarking.md#dependency-setup), `npm run bench:comparisons:test` and `npm run bench:diagnostic:test`. Always run Vitest benchmarks in one-shot mode with `vitest bench --run`. |
| Documentation | For prose alone run `npm run docs:claims`, `node scripts/check-doc-links.mjs` and `git diff --check`. Also check the generated API for contract changes and refresh the [compatibility inventory](#compatibility-matrix) when tests change. |

### Build identity and provenance

For a build or benchmark change affecting provenance, run the identity
and report checks on both backends. Then build every shipped Wasm flavor.

```bash
npm run test:ci -- tests/spec/build-identity.test.ts tests/spec/wasm-build-identity.test.ts tests/spec/retained-benchmark-provenance.test.ts tests/spec/benchmark-comparison-schema.test.ts
npm run test:ci -- --force-wasm tests/spec/build-identity.test.ts tests/spec/wasm-build-identity.test.ts tests/spec/retained-benchmark-provenance.test.ts tests/spec/benchmark-comparison-schema.test.ts
cargo test --locked -p ndarx-core --test build_identity
npm run bench:comparisons:test
npm run build:wasm
npm run build:wasm:simd
npm run build:wasm:relaxed-simd
npm run build:ts
```

## Compatibility matrix

The [Tier-1 manifest](tier1-compatibility.json) records supported behavior.
The generated matrix inventories a broader surface. After changing tests
or inventory inputs, refresh both generated files, review the diff and
check freshness separately from drift. The default command preserves
the historical benchmark tables.

```bash
npm run compat:matrix
npm run compat:check
npm run compat:drift
```

For changes to NumPy evidence, use a dedicated fixture environment.
[CI](../.github/workflows/ci.yml) uses CPython 3.12.10 and the
[hash-locked wheel](../requirements-fixtures-ci.txt). Review every changed
fixture and preserve the [Float32 reproducibility checks](testing.md#float32-fixture-reproducibility).

```bash
python -m pip install -r requirements-fixtures.txt
python tests/crossval/test_float32_references.py
npm run fixtures:generate
git diff -- tests/crossval/fixtures.json tests/crossval/randomized-alpha-fixtures.json tests/crossval/float32-kernel-reference.json tests/crossval/reduction-recipes.json tests/gold/fixtures
```

### Isolated comparison profiles

The fixtures and historical comparison use NumPy 2.2.6. The
[current scorecard](benchmarking.md#current-alpha-scorecard) uses 2.5.3.
Select its interpreter explicitly. On Windows, use PowerShell.

```powershell
py -3.12 -m venv .venv\comparison-current
$python = '.venv\comparison-current\Scripts\python.exe'
& $python -m pip install -r benchmarks/requirements-comparison-current.txt
node --expose-gc benchmarks/comparison-report.mjs --manifest benchmarks/comparison-cases-current.json --python-bin $python --threads 1 --preflight
```

## Dependency updates

Regenerate locks with the package manager. Review the full diff and repeat
the affected tests and audits. Verify all seven optional platform entries
with `npm run package:check-platforms` and a clean npm 11 install, even
when npm omits unavailable packages. Check the fuzz lock separately with
`cargo fetch --locked --manifest-path fuzz/Cargo.toml`.

- Preview npm repairs with `npm audit fix --dry-run`. Check the actual
  severity after a lock-only repair. Avoid forcing major upgrades.
- Use `cargo update -p <crate> --precise <version>` for targeted Rust
  repairs. Check cross-target dependencies with
  `cargo tree --locked --workspace --all-features --target all`. Review
  both audited exceptions on upgrades, including the absent MKL path.
- Keep Vitest and its coverage providers aligned. Verify Vite transforms
  of CLI hashbangs on all three Node majors.

## Dependency and toolchain refresh cadence

[Dependabot](../.github/dependabot.yml) and the [weekly audit](../.github/workflows/dependency-audit.yml)
cover the dependency locks and pinned actions. Address security alerts as
they arrive. Review toolchains, nightly safety tools, Python and NumPy,
npm, image digests and action runtimes monthly and before a release.
Review Node support and deployment targets quarterly and at beta freeze.
Synchronize release images across rehearsal and promotion workflows.

## CI coverage

[Main CI](../.github/workflows/ci.yml) runs native tests on Linux, Windows
and macOS on all three Node majors. It also checks the Rust feature matrix,
Wasm, packaged consumers, compatibility, generated documentation, fixtures,
benchmark tooling and dependency audits. [Safety CI](../.github/workflows/safety.yml)
owns sanitizer and fuzz schedules. See [test ownership](testing.md#ci-ownership)
and the [validation map](validation-dependency-map.md) for individual checks.
Performance observations are report-only. See [benchmark enforcement](benchmarking.md#current-enforcement-status).

## Package checks

Build the current native binary first. When changing platform metadata,
run `npm run package:sync-platforms` and review the generated manifests.
For loader, package and Wasm changes run the following checks.

```sh
npm run package:check-platforms
npm run package:loader
npm run build:wasm
npm run build:ts
npm run package:verify
npm run test:package:wasm
npm run test:package:native
```

Both package smokes require every installed consumer suite to run with
zero skips. Keep native block sizes and Linux cleanup assertions in the
[batch tests](../examples/batch-preprocessing/client.test.mjs). On Wasm,
check whole-matrix projection, overflow recovery and numerical agreement
within the worker's cumulative budget. Failed numerical jobs also consume
that budget. Check oversized requests separately for rejection.

Use a fresh [standalone consumer](../examples/preview-consumer/README.md)
to check local tarballs. Preserve the receipt, archives and hashes together.
Keep any diagnostic copies separate. For full multi-platform assembly
see [release verification](releasing.md#local-package-verification).
Do not run `napi prepublish`. It can publish platform packages.

## Implementation notes

### Preprocessing at extreme scales

The [shared helper](../examples/condition-columns.mjs) checks represented
values before modifying a private snapshot. It divides by a power of two
near the column maximum magnitude before subtracting anything, so even
opposite finite extrema can be differenced. It estimates the center with
a compensated JavaScript sum. ndarx reduces the remaining differences in
the requested dtype. For Float32 keep the contiguous statistics copy.
This adds two passes over the input compared with first-row translation.
Include them in end-to-end comparisons. Public reduction grouping and
NumPy fixtures are unchanged.

Check each sparse column against `sqrt(n - 1)` for the outlier and
`-1 / sqrt(n - 1)` elsewhere. For four consecutive equally spaced inputs
use `[-3, -1, 1, 3] / sqrt(5)`. These checks avoid reproducing the worker's
arithmetic. The separate CSV reference centers on the represented value
closest to zero or on zero for mixed signs. Check original-unit statistics
and correlations independently. One `1e16` reading and 99,990 zeros
give a mean of `100009000810.0729` and population scale of
`31624041587066.098` rounded to Float64. A single mean rounding step
here exceeds the CSV absolute budget. The compensated reference can
also differ from the correctly rounded statistic.

When either absolute reference mean or scale reaches `2^29`, compute
the Float64 report from exact signed integer sums S and squared sums Q
before conditioning. Use a common binary exponent and round S/n and
sqrt(nQ − S²)/n by exact midpoint comparisons with ties to even.
Both the restored ndarx estimate and compensated estimate must differ
from the rounded answer by less than `Number.EPSILON × (|answer| + 8 × scale)`.
This guard applies only to estimates. The reported fields use the
rounded result directly. Check `maximumRoundingCorrection` alongside
`maximumError`. Never apply this allowance to correlations or use the
corrected fields to standardize the array. The exact pass adds CPU
cost to `oracleMs` and needs no second input matrix.

Keep `condition-columns.mjs` beside the worker recipe and above the batch
directory. The CSV checkout re-exports it from its own directory.
`copyConsumerExamples` puts the implementation at the standalone consumer
root so both installed applications use the same file.

### Cost of column statistics

Use two ordinary [offline consumers](../examples/preview-consumer/README.md)
with matching installed JavaScript and application code, separate native
binaries and their original archives and receipts. Keep the same Node
executable. Use fresh destinations and run one diagnostic at a time.

```powershell
cargo test --locked -p ndarx-core --lib column_statistics_read_budget -- --nocapture
node benchmarks/summary-worker-timing.mjs --statistics target/before/consumer target/after/consumer target/stats-profile
node benchmarks/summary-worker-timing.mjs --applications target/before/consumer target/after/consumer target/app-profile target/product-20261026-input-1m.csv
```

The Rust test counts logical reads for a mean followed by the squared
deviations for population variance. For C-order Float64 inputs with
more than 8,192 readings per column and multiple inner columns, both
operations use [the same center calculation](../crates/core/src/accumulation.rs).
For two or eight inner columns, `sum_columns` reads adjacent values
together for unshifted centers and squared deviations. Each complete
8,192-row block has 64 leaves of 128 rows with eight independent sums
per column. Keep the existing addition tree within each column and
use `pair` for the last partial block. If any column needs a shifted
center, keep the original center calculation for that tile. Other
widths use the original tiled traversal. Variance keeps the origin and residual mean
separate through subtraction. The axis-0 minimum and maximum loops for
matrices with two, four or eight columns combine four consecutive rows
at a time, then handle the tail in order. Always compare the later
range against the earlier one. Keep the last equal extremum, including
its zero sign, and propagate the last NaN payload.

The two Node modes retain each launch,
warmup, measured call and process peak. The first covers resident reductions
and the conditioned persistent worker. The second runs complete synchronous
projections and the installed CSV analysis. Supply the same one-million-row
[telemetry fixture](testing.md#application-precision-controls) to both builds.
The CSV time covers the numerical iteration, including result checks.
Parsing, loading, the reference, initial conditioning and settling are separate.

Check `accuracy.pass` on **both** builds before interpreting latency.
Direct cases preserve historical errors and require the newer build to
pass. An invalid worker or CSV result aborts the comparison. Preserve the
three process medians and their six rounds per side, including outliers.
The [December profile](benchmarking.md#cost-of-the-column-correction) shows
how to interpret the control, different output hashes and noisy series.

For a performance-only change, also require the input and output hashes
to match across builds in **every** launch. The [optimized column profile](benchmarking.md#column-means-after-optimization)
compares with the corrected baseline. Use the per-iteration CSV stages
to distinguish changes in `mean` from changes in `std`, matrix products
and copying. Check both arrays with a common offset and centered arrays
that reject translation early.

### Standard deviation at extreme scales

`std` can be finite even when `variance` rounds to zero or infinity.
In `crates/core/src/stats.rs`, ordinary reductions keep their original
precision and grouping. For zero, subnormal or nonfinite variance with a
valid divisor, revisit just the affected line under a fresh read guard.
Reject nonfinite observations with a NaN result. Return zero for finite
constants. Otherwise divide by a power of two near the largest magnitude,
compute translated deviations in Float64, and restore the scale after
the square root. Round Float32 results once on return. A true sample
spread outside the output range can still round to infinity.

The axis path replaces each variance in its fresh result buffer.
The scalar fallback uses constant space. Test with
`tests/spec/extreme-std.test.ts` on both backends and
`cargo test -p ndarx-core --test preallocated_allocations scaled_std`.
Use analytical spreads for these cases. Squaring first can lose the
reference value even in NumPy.

Local Windows x64 check on Node 22.22.3 and 24.15.0, native and Wasm,
with one logical processor and one Rayon thread. Compare six alternating
process pairs per configuration. For each precision fill an 8192 × 8
matrix with `(i % 137) / 9`, then measure global, column and row `std`
separately with 12 warmups and 64 timed calls each. Median axis times
were within 3% of the preceding build. Global medians ranged from 21%
lower to 3% higher. Peak process RSS stayed within 0.3 MiB. Unpinned
timings varied substantially between processes. These measurements
cover ordinary inputs. Exceptional lines require extra reads.

### Float64 view statistics

`stats.rs::with_typed_contiguous_span` confines a typed slice to a callback while
holding the source guard and validating dtype, layout, logical offset and byte
span. Variance/std read that slice without an input-sized scratch vector.
The common-offset check, center and squared deviations use the same
guard and the existing ddof rules. Strided Float64 axis statistics and
global Float64 statistics keep that guard for the variance calculation.
Unaligned dense spans keep physical order. General
views use logical C order, including negative and zero strides, with the
same pairwise grouping as the former dense copy. No full input scratch
buffer is needed. Broadcast views still take time proportional to their
logical length. Median explicitly copies into its sortable vector.
The allocation tests measure warmed, uncontended calls. Scalar statistics
make no heap requests on the tested aligned types or on the reversed,
stepped-transposed and broadcast Float64 cases. The eight-column axis
variance/std cases allocate only small outputs and metadata.
In the local reversed 8,192 × 8 Float64 variance case, the observed
temporary allocation fell from 524,288 bytes to zero. This measures core
heap requests on the test thread. It does not measure process RSS or JS
allocations. Run `cargo test --locked -p ndarx-core --test preallocated_allocations`
and `tests/spec/reductions.test.ts` on both backends. The public test checks
reversed steps and broadcasting separately. `broadcastTo` still requires a
contiguous input. A broadcast result can now be sliced with `getItem`.

### Joining batches and reading results

For many batches, call `concatenate` once with the list. A growing
accumulator copies the previous rows on every append. For cropped
columns use `getItem` directly. Equal-dtype matrices with consecutive
elements within a row and a positive non-overlapping row stride can
copy whole row segments on either axis. The core locks each distinct
storage once, validates the last byte of every span and skips gaps.
Dense inputs retain the bulk path. Reversed or interleaved columns and
dtype promotion still use their general paths.

Wasm list bindings consume their argument wrappers. The loader captures
`joinInput` before wrapping and passes disposable handles to synchronous
read-only joins. Dense inputs share storage for the call. So do supported
row slices when no stack axis is inserted. Other layouts retain packing,
and older adapters retain the copy fallback. The result always owns its
storage. Never pass a caller's original Wasm wrapper to a consuming list.

For Float64 readback Wasm copies directly from a uniquely owned,
aligned, C-contiguous region into a fresh JS array. Check the offset
and length even on byte-backed join outputs. With aliases, striding
or conversion, stage a snapshot before copying into JS. Do not hold a
storage lock across a host allocation. Native readback already fills
the JS destination directly.

On Windows x64 with Node 22 Wasm, the first `toTypedArray` of a rank-2
axis-zero `concatenate` of multiple inputs uses a bounded resizable
ArrayBuffer for results of at least 1 MiB. This reduced pauses during
subsequent imports. The view has fixed length and its backing starts at
maximum capacity. Later exports use ordinary buffers because repeated
reads of a held matrix performed better that way. Older adapters fall
back to `toF64TypedArray`. Run `tests/spec/batch-joins.test.ts` on both
backends and the
[multi-batch diagnostic](benchmarking.md#multi-batch-joins-and-readback).

### Float64 workflows

Import these supported beta operations from `ndarx`. The legacy
`ndarx/experimental` exports remain aliases. Importing the root alone
does not install the experimental prototype extensions.

| Need | Operation | Ownership |
| --- | --- | --- |
| Compose a synchronous batch | `withFloat64Scope(compute)` | Export with `read` or `keep` before leaving the scope |
| Read an array in logical order | `copyToFloat64Array(array, output)` | Fills and returns the supplied view |
| Add two contiguous vectors | `addIntoFloat64Array(a, b, output)` | Fills and returns a full-buffer vector |
| Join two column blocks | `interleaveFloat64Into(left, right, rows, output)` | Fills and returns a disjoint view |
| Extract finite readings from a raw packet | `filterFiniteFloat64(input)` | Independent exact-length Float64Array |
| Process a stream of independent readings | `filterFiniteFloat64(input, destination)` | Borrowed finite prefix valid until reuse |
| Filter a real frame | `filterFloat64Frame(samples, gain, oneSided?, destination?)` | Fresh by default, supplied view on reuse |
| Summarize projected channels | `projectionMeanSquareFloat64(data, features, weights)` | Fresh vector of mean squared scores |

For ordinary native sensor chains, import a Float64 matrix, subtract
`mean(x, { axis: 0 })`, project with `matmul`, then reduce
`multiply(scores, scores)` along axis zero. The import still owns its
data immediately. For at least 256 rows, 1–16 columns and at most 65,536
input elements, the adapter can square values during reduction. For
3–16 input columns and 1–16 output columns, it can also center tiles
during a C-order projection. Keep narrower contractions on the whole-matrix
path and avoid tiny final tiles. On ARM64, Faer 0.19.4 switches from
nano-gemm to gemm at rows × features × outputs = 32,768. For 3–16 inputs
and 2–16 outputs at or above this threshold, `centered_product` uses
fused multiply-add in feature order. This preserves the full product's
rounding without materializing a larger centered tile. See the
[platform checks](benchmarking.md#channel-and-filter-platform-checks).
Recheck the dispatch threshold and exact intermediate tests in
`tests/spec/public-workflows.test.ts` when upgrading Faer.

The projection uses the supplied mean vector, even when computed
from another matrix. Reading a retained
intermediate or exposing a mutable alias materializes independent storage
as needed. Other operations and older bindings can use ordinary kernels.
Keep [the comparison](benchmarking.md#ordinary-sensor-composition) and
the alias tests in `tests/spec/dense-lifetime.test.ts` together.

Use `filterFiniteFloat64(packet)` for independent readings in a non-shared
Float64Array up to 1 GiB. The shared JS implementation counts finite values
and fills an exact-sized unpooled buffer in 96-value tiles. No backend
import, full mask or persistent scratch buffer is needed. Only initialized
values reach the caller. Keep the final count check and transfer tests
when changing allocation. Fully finite inputs are copied, including
subviews. Empty and all-invalid packets return independent empty arrays.
For immediate consumption, supply a separate non-shared Float64Array with
capacity for the full packet. The single-pass path writes only finite
values and returns a fixed-length view at the destination's byte offset.
Even empty results borrow that storage. Its unused suffix stays untouched.
Reject invalid views and any common backing buffer before the first write.
The [reuse measurements](benchmarking.md#reusable-cleaning-buffers)
compare both lifetimes on each backend.
Use a row mask or `readFiniteColumns` for aligned features and labels.
See the [raw cleaning comparison](benchmarking.md#raw-packet-cleaning).

For large deferred Wasm vectors, `copyToFloat64Array` can finish scalar
operations directly into a caller-owned view. Use it for predictions that
are consumed before the next batch. Use `toTypedArray` to retain independent
predictions. See [prediction and frame readback](benchmarking.md#wasm-prediction-and-frame-readback).

Destinations must be attached, non-shared Float64Array views of the exact
output length. Consume them before reuse. Use independent destinations for
concurrent consumers. Addition needs equal-length rank-one Float64 arrays
and a destination spanning its whole buffer. Wasm releases the temporary
sum after copying directly to the destination. Ordinary `add` and
`toTypedArray` keep their existing ownership guarantees.

The projection helper reads two nonempty non-shared row-major Float64Array
spans as [rows, features] and [features, outputs]. It infers both outer
dimensions, centers each input column, projects each row and returns one
mean squared score per output. It never materializes the full score matrix.
At 256 or more rows, native builds can use [fixed-width projection sums](workflow-comparison.md#native-projection-sums)
for 16 features and 32 outputs, the reverse, or
[64 features and 8 outputs](workflow-comparison.md#64-feature-sensor-projections).
The loader checks 64-feature support separately so older addons can
still accelerate the first two shapes. Wasm uses the JS implementation. Both paths retain the same summation order.
See the [fused summary comparison](workflow-comparison.md#fused-sensor-summary)
for rounding, scratch limits and the four-to-two fast path.

### Relative projection centering

For tightly clustered timestamps or counters use
`projectionMeanSquareFloat64(data, features, weights, { centering: 'relative' })`.
The ordinary three-argument call keeps the rounding of the composed
operations. A midpoint between adjacent Float64 values can round to one
endpoint and double the measured energy. When a column stays within half
the magnitude of its first finite, nonzero value, the precision option
keeps the low part of the mean from the shifted sum. If any such part
is nonzero, the selector uses a shared JS loop on both tiers. It subtracts
the high and low parts in sequence, reuses the 128-element reduction
scratch for scores and compensated sums, and retries overflowing sums.
Extra storage is one Float64 per feature. This path does not require a
copy of the input matrix or support from a native addon.

Relative mode also retries nonfinite energy totals when all centers fit
in one Float64. Only the affected output is recomputed. Before squaring,
divide each score by a power of two at least as large as the row count.
Restore the scale after averaging. Two opposite spikes of magnitude
2⁵¹³ and 4,094 zeros
give a finite mean square of 2¹⁰¹⁵. Default mode preserves the composed
result of infinity. This retry cannot repair a score that already
overflowed during the dot product. See the [overflow measurements](benchmarking.md#projection-square-overflow).

For a new stream, storing timestamps relative to a nearby epoch before
conversion to Float64 can preserve more precision. No centering method
can recover differences already lost on import. See the
[precision checks](benchmarking.md#projection-and-forecast-checks).

### Reusing a Float64 destination

`copyToFloat64Array(array, output)` in `ndarx` synchronously
fills and returns the caller's exact-length Float64Array in logical C
order. The destination may be an offset view. Use the intrinsic length,
offset and backing store. Reject shared, detached and out-of-bounds
views, even for an empty source. The operation never retains a destination
or hands out a storage view. It can materialize deferred inputs.

Native `copyF64Into` checks the aligned byte range before passing only
that slice to the existing core kernel. Wasm uses a plain view with the
captured `toF64TypedArrayInto` method. Strided or aliased Wasm inputs may
require a temporary snapshot. Older adapters copy an owned export.
See [the dashboard](../examples/array-apps/README.md#live-telemetry-dashboard)
and [comparison](benchmarking.md#dashboard-frame-reuse). Keep the root
`toTypedArray` ownership guarantee independent of destination reuse.

For synchronized row-major Float64 streams going straight to a JS
destination, use `interleaveFloat64Into(left, right, rows, output)`.
Both nonempty streams must contain the same positive number of complete
rows. Their widths can differ. The output must have their combined
length and cannot overlap either input. Inputs may overlap each other.
All three views must be attached and unshared. Validation precedes
writing. The synchronous operation returns the supplied view.

For fixed buffers, `js/interleave.ts` copies raw 64-bit words through
BigUint64Array views of the validated ranges. The dashboard's three-plus-two
split keeps its five assignments per row. Other single-row joins use
two bulk copies. For other widths each side copies its first column
unconditionally, then any remaining columns. Keep the nonempty input
and complete-row checks ahead of this loop.

With any resizable buffer, keep indexed access out of the fixed loops.
Passing a resizable view to them also slowed subsequent fixed batches
on Node 22 and 24. Below 64 output elements, copy two 32-bit words per
element. For larger transfers, copy a single row or rows at least 128
columns wide directly with two bulk copies per row. Otherwise stage up
to 1,024 elements at a time in a lazy 16 KiB workspace per module
instance. The first half holds complete input rows and the second holds
their interleaved result. Keep this section synchronous and free of
user callbacks. No caller views are cached across calls. All paths
preserve signaling NaN bits. Both tiers execute the same JS.
Use the matrix path when the data already lives in ndarx. Run
`tests/spec/interleave.test.ts` and the [resizable controls](benchmarking.md#resizable-buffer-interleaving).

### Row and column selection

All six comparisons accept matching Float32 or Float64 arrays, or an
array and a number in either order. A number becomes a private rank-zero
operand of the array dtype, so `equal(x, 0.1)` compares Float32 values to
`Math.fround(0.1)` when `x` is Float32.
The comparison kernel reads strided views under ordered locks and allocates
the mask without taking a snapshot of the parent table. Equal shapes
and numeric thresholds work at any supported rank. Unequal array shapes
use the existing rank-three broadcasting limit. The public `where` applies the
same scalar rule to the two choices. With only numbers it returns Float64.
Widen explicitly with `.astype('float64')` before mixing precisions or
passing selected data to a Float64 solver. The [depth-camera example](../examples/array-apps/README.md#depth-camera)
keeps both outputs in Float32.

Float32 and Float64 `getItem` compose on strided views. Each slice keeps
its parent's storage alive and uses logical coordinates. Use `.copy()`
to release that dependency or feed a contiguous-only operation. Both
Float32 and Float64 `take` forms gather from strided inputs into independent C-order
storage, preserving negative indices, duplicates and requested order.
See the [forecast preparation example](../examples/array-apps/README.md#forecast-preparation)
and `tests/spec/strided-selection.test.ts`. The NumPy fixtures
`getitem_nested` and `take_feature_window` exercise the public root.

Use a contiguous Bool vector of length `rows` with Int32, Float32 or Float64
`matrix.booleanMask(mask)` to keep whole rows, including on strided
inputs. The output has shape `[kept, columns]`. Apply the same mask
to a target vector to get `[kept]`. For reordered or repeated columns,
`matrix.booleanMask(mask, indices)` implements NumPy `a[mask][:, indices]`
in one output allocation. A same-shape 2-D mask on a contiguous matrix
still gives a flat selection. Both paths produce independent outputs.
For matching C-contiguous shapes, the element filter counts and gathers
under the same ordered read locks, using each view's byte offset. It
reserves space for the selected values and copies their original bytes.
For standalone Float64 element selections of at least 256 KiB on Wasm with
vector support, export the fresh result to a private Float64Array and
release the Wasm handle immediately. At 512 KiB and above (256 KiB on
Windows x64 Node 22), the private buffer uses a resizable backing store
capped at the exact result size.
Public reads copy that vector. Full scalar reductions release their
temporary import immediately. Other backend calls materialize the
vector once. Scoped filters retain their
backend handle until scope exit to avoid that round trip.
Keep the no-snapshot assertion in `test_boolean_mask_2d` and compare
[standalone and scoped filters](benchmarking.md#element-filtering).
The row kernel counts retained rows under ordered read locks, validates
indices even when no rows survive, and copies selected bytes without
converting through JS numbers. Keep the experimental broadcast behavior
separate. Rebuild native and Wasm together when changing the private
`filterRows` method. See the [quality benchmark](benchmarking.md#quality-filtering).

### Float64 result ownership

The [stage profile](benchmarking.md#float64-workflow-costs) separates
imports, numerical operations and export calls. Always include the first
result read. In particular, a large Wasm vector can defer arithmetic
until export. Keep timing wrappers out of the full-request comparison.

- Contiguous Float64 scalar kernels in either order write to initialized pooled
  bytes when aligned. A checked cast protects the typed kernel. An
  unaligned destination uses an owned typed allocation instead.
- FFT, covariance and correlation move the completed Float64 vectors
  directly into array storage. The input remains isolated and every
  public typed export is independent. Small covariance and correlation
  matrices use fixed inner bounds for two through five features while
  retaining the general kernel's compensated summation order.
- Only fresh, validated rank-one Float64 imports and owned Fourier
  results get precomputed immutable metadata. A slice still obtains
  its actual layout and view flags from the backend.

Use `dense-lifetime.test.ts`, `fft.test.ts` and `correlation.test.ts`
for offset, branch, rounding and width checks. Follow with the
[installed worker schedules](testing.md#full-size-signal-and-regression-soaks).

### One-dimensional Fourier transforms

```js
import { array, fft, ifft } from 'ndarx';
const spectrum = fft(array([0, 1, 0, -1]));
const restored = ifft(spectrum);
console.log(restored.real.tolist()); // [0, 1, 0, -1]
```

`fft` and `ifft` accept one nonempty, finite, C-contiguous Float64 vector
or a `{ real, imag }` pair of equal-length vectors. Both return a
`FourierSpectrum` with two owned vectors. The forward transform uses
the negative exponential with DC at index zero. The inverse divides
by N and retains both components. Odd and non-power-of-two lengths
work. There are no axis, padding or normalization options.

For a real signal, `rfft(input)` accepts a single vector under the same
constraints and returns owned `real` and `imag` vectors of length
`Math.floor(N / 2) + 1`. Bin k represents k × sampleRate / N. For a
one-sided amplitude spectrum divide the magnitude by N and double
only interior frequencies. Keep DC and the even-length Nyquist bin
undoubled. For odd lengths the last bin is interior. Use `fft` for
a full spectrum when reconstructing with `ifft`. Passing the shortened
spectrum directly to `ifft` changes the transform length.

For repeated real frames, use one `withFloat64Scope` per frame.
`s.rfft(x)` produces the independent bins and `s.fft(x)` produces all N
bins for a real vector. For a complex input use the root `fft` function.
Read each band inside the scope so the import, both components and their
views can be released together even if the frame is rejected.

```ts
import { withFloat64Scope } from 'ndarx';

function first64Bins(frame: Float64Array) {
  if (frame.length < 129) throw new RangeError('need 64 positive frequencies');
  return withFloat64Scope(s => {
    const z = s.rfft(s.from(frame, [frame.length]));
    return { real: s.read(s.slice(z.real, '1:65')), imag: s.read(s.slice(z.imag, '1:65')) };
  });
}
```

These are independent, unnormalized coefficients. The
[vibration monitor](../examples/array-apps/signal.mjs) also centers and
scales samples, calculates amplitudes and rejects a flat signal.
See the [lifetime and latency checks](testing.md#full-size-signal-and-regression-soaks).

Use `irfft(spectrum, length)` to reconstruct a real frame from one-sided
bins. Both components must be finite C-contiguous Float64 vectors with
exactly `Math.floor(length / 2) + 1` entries. Supply the original positive
integer length even for even frames. The same three bins can represent
four or five samples. No padding or cropping is performed.

```ts
import { array, rfft, irfft } from 'ndarx';
const samples = array([0, 1, 0, -1, 0]);
const restored = irfft(rfft(samples), samples.size);
```

The result is an owned real vector normalized by the frame length.
Ignore imaginary DC and, for even frames only, imaginary Nyquist after
checking finiteness and before choosing the scale. The odd final bin
retains its phase. Snapshot the imaginary input before borrowing the
real one because their storage may overlap. The inverse plan writes
directly into the result. See the [notch filter](benchmarking.md#vibration-notch-filter).

For repeated filtering, `filterFloat64Frame(samples, gain,
oneSided = true, destination?)` imports a non-shared Float64Array, applies a real
Float64 gain vector to both quadratures and returns an independent
Float64Array by default. A supplied destination must have a separate
backing buffer from the input. It is written only on success. See the
[reusable filter](workflow-comparison.md#reusable-real-fft-filter). Supply one gain per independent bin or, with `false`,
one per full-spectrum bin. Use a symmetric full response for real
reconstruction. The full path returns only the real component.

On either backend the fused kernel handles contiguous one-sided gains
and ordinary-scale frames up to 65,536 samples. Wasm imports a private
frame and copies the inverse directly into the final JS destination.
Fresh results own exact-length transferable storage. For fresh Wasm
frames the peak scan reads 32-sample views over the original span using
intrinsic buffer and offset accessors. This adds temporary view objects
but no sample copies. Check [sustained peaks](benchmarking.md#fresh-wasm-filter-results)
before flattening this loop or changing block size. The effect depends
on runtime memory management. Caller-supplied outputs keep the flat scan.

For extreme scaling, longer frames, strided responses or older bindings,
one-sided Wasm filtering still applies the gain in place to private
spectrum components. See the [locking rules](storage-invariants.md) and
[filter measurements](benchmarking.md#wasm-filter-copies).
The composed helper owns all intermediate arrays and releases their Wasm
handles in `finally` after copying the output, including the unused
inverse imaginary vector. Never add the caller's gain, a borrowed
array or a public result to the cleanup list. Ordinary public FFT
results remain valid until collected. The [filter retention check](benchmarking.md#wasm-filter-lifetime)
covers both modes.

### Nonfinite telemetry repair

The supported root and both synchronous scopes provide `isinf`,
`isposinf`, `isneginf` and `nanToNum` for Float32 and Float64. The first
three produce independent one-byte boolean masks. Replacement writes one
owned output directly from the source, preserving finite values and signed
zeros. Defaults use the input dtype's finite limits. The supported API
takes a named options object and rejects nonfinite replacements after
conversion. Experimental `nanToNum` keeps its positional arguments.

[Repair telemetry](../examples/array-apps/repair-telemetry.mjs) uses
`nanToNumWithCounts(data, width, options?, out?)` on interleaved typed
arrays. The shared JavaScript loop reads each original sample once, writes
one same-precision value and updates three sample counts. Only the first
infinity in each affected row computes a row boundary. NaN alone never
increments `infiniteRows`. Ordinary inputs require no import, masks or
block copies. Shared inputs use the existing importer snapshot rules.
Use the separate array operations when downstream consumers need masks.

Run `node benchmarks/p0/repair-telemetry.mjs 32 direct 65536`, then repeat
with `fused` and `reuse`, precision 64 and `NDARX_FORCE_WASM=1`. The
`direct` control preserves the previous scoped 32,768-sample blocks.
`fused` allocates a fresh result. `reuse` writes into a separate destination
allocated before timing. Tests check counts, input integrity and output
ownership outside timing. Each cell shows **direct / fused / reuse**,
averaging two fresh Windows x64 processes per mode in mirrored order.
Each process ran 32 warmups and 48 measured batches of 65,536 eight-channel
frames, yielding every eight batches. RSS includes V8 and backend startup.

| Node | Backend | Bits | Median us | p95 us | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: | ---: |
| 22 | native | 32 | 9781 / 709 / 525 | 12105 / 925 / 620 | 201 / 86 / 54 |
| 22 | native | 64 | 11167 / 919 / 524 | 13531 / 1353 / 603 | 230 / 94 / 62 |
| 22 | Wasm | 32 | 9906 / 714 / 1122 | 12106 / 1048 / 1176 | 88 / 92 / 57 |
| 22 | Wasm | 64 | 11000 / 1104 / 1074 | 13981 / 1612 / 1189 | 109 / 104 / 64 |
| 24 | native | 32 | 9910 / 709 / 541 | 11168 / 880 / 583 | 169 / 135 / 59 |
| 24 | native | 64 | 11231 / 943 / 513 | 14153 / 1221 / 602 | 240 / 191 / 66 |
| 24 | Wasm | 32 | 9919 / 720 / 543 | 11147 / 951 / 654 | 93 / 135 / 60 |
| 24 | Wasm | 64 | 10466 / 994 / 547 | 11804 / 1260 / 692 | 113 / 178 / 68 |

At 4,096 rows (384 timed batches), fresh outputs reduced median time by
5.2-7.1x and reusable outputs by 7.1-13.9x. Reuse reduced peak RSS across
both sizes. Fresh outputs sometimes increased Wasm RSS despite eliminating
all intermediate masks. A resizable backing trial also increased peak RSS.
On Node 22 Wasm large Float32, fresh was faster than reuse in these runs.
These observations cover this workflow on Node 22.22.3 and 24.15.0.

Run `python tests/crossval/check_unary_math.py` for bitwise NumPy checks of
default and custom replacement, masks and single-pass counts at four widths.

### Floating unary math

The supported root now accepts one Float32 or Float64 array for
`log2`, `log10`, `log1p`, `expm1`, `sin`, `cos`, `tan`, `floor`, `ceil`,
`trunc` and `round`. Results own their storage. Experimental `round`
changed from ties toward positive infinity to nearest even, including
negative zero. Experimental `nanToNum` now defaults to finite Float32
limits for Float32. Other experimental helpers retain their status.

Both adapters require the same eleven Rust kernels. Dense Float32
dispatches once per frame, evaluates in Float64 like the strided path
and casts once at the output. Wasm previously built JavaScript arrays
and widened results. Dense Float64 trig now checks the angle before
vector range reduction. Base-two and base-ten logs use a normalized
mantissa and scalar handling for exceptional inputs. The old SIMD
logs returned positive infinity at zero and lost accuracy at powers of two.

After building both adapters, run `python tests/crossval/check_unary_math.py`
with NumPy 2.2.6. Each backend and dtype checks 12,312 inputs per function
including subnormals, signed zeros, domain boundaries and extreme angles.
Rounding is exact. Other functions allow eight machine epsilons relative
error with zero absolute tolerance. The supported subset also has direct
view, ownership, arity and dtype tests in `tests/spec/unary-math.test.ts`.

To reproduce the sensor benchmark, save the previous build's `dist`,
`wasm-dist`, native binary, `index.js` and `package.json` in
`target/math-before` before rebuilding. Run
`node benchmarks/p0/unary-float32.mjs before` and repeat with `after`
for each backend. This compares the old experimental entry point to
the supported root over import, log compression, reconstruction and
owned Float32 readback of 4,096 by 8 samples.

Windows x64, four fresh processes per mode in balanced order, 32 warmups,
384 frames per process, yielding every eight. Medians of process metrics
compare the previous local snapshot (`77dd6468`) with the supported path.
Peak RSS includes the runtime and GC variation.

| Node | Backend | Median us before / after | p95 us before / after | Peak RSS MiB before / after |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 | native | 391 / 375 | 503 / 494 | 127 / 126 |
| 22.22.3 | Wasm | 4324 / 599 | 8810 / 1050 | 179 / 120 |
| 24.15.0 | native | 388 / 364 | 485 / 466 | 171 / 125 |
| 24.15.0 | Wasm | 4293 / 610 | 8386 / 995 | 339 / 129 |

The large Wasm gain is specific to this Float32 chain. For a separate
kernel check, run `node --expose-gc benchmarks/p0/unary-kernels.mjs`.
On 32,768 pre-imported positive values all eleven native Float32
medians fell on both Node versions. Native Float64 log2/log10 took
57-58 us versus 51-53 us previously, and tan took 84-89 us versus
77-78 us. These are isolated timings with cleanup between groups.
The previous fast path misclassified logarithm boundaries and failed
on very large angles. Keep those cases in any future speed comparison.

### Float32 batch joins

`concatenate`, `stack`, `vstack` and `hstack` accept matching Float32
or Float64 inputs. They return independent C-order storage and reject
implicit promotion. See [the sensor example](getting-started.md#combine-float32-batches).
Only Float64 matrices use the first-read Wasm Float64 destination.
Contiguous Float32 clipping traverses the storage once, preserving
the strided kernel's comparisons and final rounding. Check
`tests/spec/batch-joins.test.ts` for empty and reversed views, scalar
promotion, signed zero, NaN payloads and repeated transfers.

Run `node benchmarks/p0/join-float32.mjs single` and repeat with `wide`
in separate processes. Set `NDARX_FORCE_WASM=1` for Wasm. Both paths
import four 1,024 × 8 Float32 batches, concatenate, clip to [0, 1] and
return a fresh Float32Array. The wide control explicitly widens each
array and converts the final result back. A first trial found the
generic Float32 clipping loop made the Wasm workflow slower than widening.

Windows x64, one Rayon thread, four processes per mode in alternating
pair order, 32 warmups, 384 jobs, yielding every eight. Each cell gives
the median of the process metrics, **wide → single**.

| Node | Backend | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 | Native | 490 → 234 | 689 → 329 | 135 → 118 |
| 22.22.3 | Wasm | 424 → 209 | 1882 → 587 | 151 → 118 |
| 24.15.0 | Native | 498 → 245 | 710 → 323 | 139 → 125 |
| 24.15.0 | Wasm | 437 → 234 | 1376 → 595 | 180 → 129 |

Every output and the retained first result matched the independent JS
reference. RSS includes runtime and validation. This measures the entire
workflow and says nothing about long-term retention or isolated join speed.

### Stable ranking and aligned selection

For one winning position per lane, use `argmax` or `argmin` on Float32
or Float64 data. Omit options for a global logical C-order index.
Specify one axis to get Int32 positions. Use `keepdims: true` to feed
the result to `takeAlongAxis`. The first tied value wins and the first
NaN takes precedence. Filter invalid rows first for finite-only scoring.
The backend returns Int64 indices. The facade converts them to Int32
under the public array byte limit and frees the private Wasm temporary.
Both scopes return index handles for axis calls and numbers globally.

`clip` preserves the floating dtype, rounds bounds to the input precision
and returns independent storage. Test both tiers with
`tests/spec/channel-selection.test.ts`.

`argsort(a, { axis: -1, descending: false })` returns a new contiguous
Int32 array of positions for Float32, Float64 or Int32 keys. Omit options
for those defaults. Use `axis: null` to rank a logical C-order flattening.
The default for scalar input returns the vector [0]. Ties retain input
order, including signed zeros. NaNs always come last, also in descending
order. Reversing an ascending result would reverse ties and move NaNs
to the front. Use `descending: true` for highest scores first.

- Use `take(data, order, axis)` to apply one Int32 vector to every
  row or column. The list overload and `data.take(order, axis)` also
  support Int32, Float32 and Float64. Read-only index lists are valid.
- Use `takeAlongAxis(data, order, axis)` for different positions per
  row or column. The ranks and all dimensions except the selected
  one must match. Both gathers accept repeated and negative indices,
  validate bounds and produce independent arrays of the input dtype.
- In both floating scopes, `s.argsort` returns a private `ScopedIndices`.
  Use `s.argsort(table, { column: 0, descending: true })` for a single
  stable row permutation. Columns can count from the right. The scoped
  `column` option requires a matrix and excludes `axis`. Native packs
  just the keys so the reusable Float64 table keeps a unique owner.
  Wasm sorts the strided column directly. Both preserve input row order
  for ties and put NaNs last. Root `argsort` retains its axis interface.
  Reuse the permutation with `s.take` and `s.takeAlongAxis` or call `s.readIndices`
  to export an independent Int32Array. Float64 scopes also provide
  `s.readRows(matrix, order)` for a flat, owned Float64Array. Native
  readback gathers directly into the JS result. Wasm retires the
  intermediate array at scope exit.

The supported entry point always uses stable ordering. The experimental
entry point retains its previous sorting and indexing signatures.
In `crates/core/src/sort.rs`, lanes of at least 1,024 values with integer
keys from 0 through 255 or NaNs use stable counting sort. The 257 counters
live on the stack. Descending order reverses the finite buckets and leaves
NaNs last. A fractional, infinite or out-of-range key selects the general
comparison sort even at the end of the lane. The original position breaks
ties in that path. Sorting
writes positions into the output for aligned contiguous result lanes.
Other lanes reuse one scratch vector. The gather reads both owners in
lock order and copies selected bytes. Never expose a Rust allocation
as a transferable Node buffer. See the [tests](../tests/spec/ranking.test.ts),
[alert example](../examples/array-apps/README.md#alert-ranking) and
[measurements](benchmarking.md#alert-ranking).

### Raw channel reductions

Use `rmsColumns(samples, width)` or `nanstdColumns(samples, width)` for
interleaved Float32 or Float64 readings. Width is a positive integer and
rows must be complete. Results own a transferable typed array of the
input precision. Empty channels produce NaN. RMS propagates NaN.
Spread returns `{ std, missing }` with population standard deviations
and a total NaN count. An all-missing channel or an infinity gives NaN
in that column. For sample spread or another axis use shaped `nanstd`.

`js/raw-columns.ts` validates views and snapshots shared inputs. RMS
uses the shaped kernel's pairwise order in JS, rescaling exceptional
channels independently. When the sum of squares is zero, inspect the
original samples for silence. Tiny readings can square to zero. Skip
confirmed zeros only in the peak search. The scaled reduction still
uses the entire frame to preserve pairwise rounding and the divisor.
See [mixed vibration latency](benchmarking.md#mixed-vibration-latency).

Rust `channel_spread` in `crates/core/src/stats.rs`
uses shifted Float64 moments and falls back to the scaled line reduction
when necessary. Eight-channel batches from 128 rows use row-major passes.
The native path borrows ordinary input. Wasm copies spread input across
the boundary once. Neither needs a shaped table or a full missing mask.

Keep `tests/spec/raw-columns.test.ts` in sync with the shaped reducers.
See [timings and memory checks](benchmarking.md#raw-channel-reductions).

### Time-series operations

Both operations accept Float32 and Float64 arrays, including transposes
and reversed views. Negative axes count from the end. The same calls
work inside `withFloat32Scope` and `withFloat64Scope` with scoped handles.

- `diff(a, { n: 1, axis: -1 })` computes next minus previous. These are
  the defaults. The selected axis shrinks by `n`, stopping at zero.
  Order zero returns the original array or handle. Positive orders need
  a nonscalar input. Prepend and append are outside this subset.
- `cumsum(a)` returns a vector in logical C order. An omitted or null
  axis flattens. `cumsum(a, { axis: 0 })` scans each column independently.
  A scalar becomes a one-element vector. The supported API has no
  output or dtype override. Experimental `cumsum` retains its own options.

The result owns its storage except at order zero. Each step rounds in
the input dtype. Cast to Float64 **before** differencing or accumulating
if Float32 cannot resolve increments at the expected scale. Prefix sums
are sequential. Their final value can differ from a pairwise reduction.
NaNs propagate through subsequent sums in their lane. A missing sample
can affect both adjacent differences.

In `crates/core/src/stats.rs`, the first difference borrows the source
and writes C-order bytes. Later passes compact that buffer front to back.
A high order can take many passes and retain capacity for the first
difference. An exhausted axis skips all passes. Floating cumulative
kernels start at negative zero to preserve a leading negative zero,
including strided and experimental direct-output paths.

See the [meter application](../examples/array-apps/README.md#interval-energy-costs),
[tests](../tests/spec/time-series.test.ts) and [timings](benchmarking.md#interval-energy-costs).

### Comparing predictions

`isclose(a, b, options?)` returns an independent boolean mask. Use
`allclose(a, b, options?)` when only the verdict matters. It exits at
the first mismatch and returns true for empty comparisons. Both are
available in Float32 and Float64 scopes. The root and scoped APIs take
`CloseOptions`, with defaults `{ rtol: 1e-5, atol: 1e-8, equalNan: false }`.
The experimental entry point retains its older positional arguments.

Use the **reference as b**. For finite values the test is
`abs(a - b) <= atol + rtol * abs(b)`. The order matters. Use a meaningful
absolute tolerance near zero or zero for a strictly relative check.
Tolerances must be finite nonnegative numbers. Signed zeros match.
Infinities match only with the same sign. NaNs match each other only
when requested. Arithmetic uses the input precision, including rounding
of numeric scalar operands and tolerances. Use Float64 if Float32
rounding or overflow would obscure the differences of interest.

Supply two same-dtype floating arrays or one array and a number on
either side. Unequal array shapes broadcast through rank three. Check
shapes separately if a broadcast would hide a prediction layout error.
Both backends borrow input buffers in lock order, scan contiguous inputs
directly and walk strided views without copying their owners. The
[forecast test](../examples/array-apps/forecast.test.mjs) checks the same
accuracy limit with a mask and a scalar verdict.
See [comparison measurements](benchmarking.md#close-comparisons).

### Statistics with missing readings

`isnan` uses IEEE self-inequality and returns a boolean mask. It
distinguishes missing readings from infinities. Only identical C-contiguous
views with aligned storage use a single typed scan in `compare_ufunc`.
Sharing an allocation alone does not qualify. `nanvar` and `nanstd`
accept Float32 and Float64 arrays and the statistics options used by
`variance` and `std`. Omit the axis for a number, or pass one axis
or a list of distinct axes (negative indices allowed) for an independent array of the input dtype.
`keepdims` requires an axis. Each slice uses its own non-NaN count.
A slice with infinity or at most `ddof` observations returns NaN without
a warning. Empty slices follow that rule. The default is population
spread (`ddof: 0`), with `ddof: 1` for sample spread.

Both floating scopes expose `isnan(a)`, `nanvar(a, ddof?)`,
`nanstd(a, ddof?)`, `nanvarAlong(a, axis, ddof?)` and
`nanstdAlong(a, axis, ddof?)`. The axis methods return local handles.
Read or keep the result before exiting the scope.

The kernel in `crates/core/src/stats.rs` skips NaNs during all passes.
A power-of-two scale protects subtraction and squared deviations.
Keep the first observed value separate from the translated mean.
Rescale standard deviation after taking the square root so overflowing
or underflowing variance cannot erase a representable result. Float32
uses Float64 accumulators and rounds the output once. Each line reads
the input directly, including strided views, without compacting it.
Rebuild native and all Wasm variants after changing the two internal
adapter methods. Run `cargo test -p ndarx-core --test nan_spread`,
the [API cases](../tests/spec/nan-spread.test.ts) and the
[sensor benchmark](benchmarking.md#missing-sensor-readings).

### Boolean mask reductions

Without options, `any(mask)`, `all(mask)` and `countNonzero(mask)` return
JS scalars. Pass `{ axis: 1 }` for rows or `{ axis: 0 }` for columns.
Negative axes count from the end. Set `keepdims: true` to retain a
unit dimension. Empty lanes return false, true and zero respectively.
Axis results are boolean masks or Int32 counts, including rank-zero
arrays when reducing a vector. Both scopes return private mask or
index handles. Use `s.readIndices(counts)` before leaving the scope.
The count path casts the backend Int64 sum to Int32 and releases the
Wasm temporary immediately. The array byte limit bounds every count.

The supported facade uses backend maximum, minimum and exact sum. Resolve
empty extrema in JS. In `crates/core/src/reduce.rs`, contiguous boolean
masks use one byte per element and treat every nonzero byte as true.
Minimum and maximum can stop early. Strided views use the general integer
reducer. Preserve offsets and avoid exporting a vector or gathering rows.
Run `cargo test -p ndarx-core --test mask_reductions`, the
[public tests](../tests/spec/mask-reductions.test.ts) and the
[alert comparison](benchmarking.md#alert-counting) when changing this path.

### Vector norms and root mean square

`norm(a)` returns the Euclidean length of all values, including all
entries of a matrix. `rms(a)` returns the square root of their mean
square. Both accept a Float32Array or Float64Array directly. Only
ndarx arrays take `{ axis, keepdims? }`. Negative axes work. Scopes
offer `norm`, `rms`, `normAlong` and `rmsAlong`. For example,
`rms(samples, { axis: 0 })` gives one RMS per channel of a
samples-by-channels array. See [vibration levels](../examples/array-apps/signal.mjs).

Accumulate squares in Float64 with pairwise blocks. If the sum overflows
or the average square falls below the normal Float64 range, recompute
relative to the largest absolute input on that line. Divide by the peak
directly so even the smallest subnormal is usable. No squared input
array is required. Shared raw buffers are copied once. The JS raw path
and Rust array path can differ in the last bits. Results round once to
the input dtype. A true out-of-range norm can still become infinity.
NaN propagates even alongside infinity. Otherwise either infinity gives
positive infinity. Empty vectors have norm zero and RMS NaN.

Keep `cargo test -p ndarx-core --test magnitude`, the
[public tests](../tests/spec/magnitude.test.ts) and the
[application comparison](benchmarking.md#vector-norms-and-rms) together.
Check dense and strided inputs, independent channel scales and
partial blocks when changing the shared pairwise kernel.

### Scoped Float32 computation

Use one synchronous `withFloat32Scope` callback per frame or batch when
combining operations. For selection alone, use `selectFloat32Rows`
directly as in the [depth camera](../examples/array-apps/depth.mjs).
It shares the scoped method's arguments and kernel and avoids creating
a scope and its methods per frame. Both paths validate the intrinsic
view length, type, offset and storage after reading caller options.
For a nonempty rectangular view, checking its element count against
the byte cap also bounds both dimensions. Shared input, empty views
and invalid shapes go through the general importer.

- `standardizedGram(data, means, scales)` accepts three Float32Arrays.
  Supply nonempty interleaved rows and one mean and scale per channel
  (1–64 channels). It returns an independent row-major Float32Array
  containing `Z.T @ Z`, where `Z = (data - means) / scales`. For population
  correlation, supply population standard deviations and divide once by
  the row count. Check for zero or nonfinite scales first if you need
  finite results. The operation preserves ordinary Float32 division.
  Native code reuses one block of at most 16,384 rows within the call.
  Wasm and older native adapters use scoped operations per block.
  See the [CSV comparison](testing.md#bounded-correlation-scratch).

- `selectRows(data, ranges, columns, alignedColumn)` reads interleaved
  Float32 rows synchronously. Supply one inclusive finite [min, max]
  pair per column or `null` for finiteness alone. Bounds round to Float32.
  All columns must pass. By default both results own fresh storage.
  The `aligned` plane keeps the requested
  value or zero for rejected rows. The `selected` array packs
  survivors in input order using the specified zero-based columns,
  including repeats. Shared input is copied once. Ordinary input stays
  local to the call. Both tiers use the same JS implementation.
  The four-channel fast path requires two leading finite-only channels,
  three output columns and an aligned range excluding zero. Other layouts
  mark rejects internally with NaN to preserve valid signed zeros.
  For XYZ output `[0, 1, 2]` aligned on column 2, up to 65,536 rows,
  the fast path records accepted row numbers in one private Uint16
  buffer. It grows to at most 128 KiB per module and never holds frame
  data. Only the current accepted prefix is read. Larger frames retain
  the aligned-plane scan. See the [depth comparison](benchmarking.md#compact-xyz-gather).

For synchronous consumers, pass a fifth argument to `selectFloat32Rows` or `scope.selectRows` to
write both outputs in one pass. Allocate these buffers once per frame
size. The [depth example](../examples/array-apps/depth.mjs) accepts
the same object as its fourth argument.

```ts
const destination = {
  aligned: new Float32Array(pixels),
  selected: new Float32Array(pixels * 3),
};
const filter = (points: Float32Array) =>
  selectFloat32Rows(points, [null, null, [2 ** -149, 8], [0.8, 1]],
    [0, 1, 2], 2, destination);
```

Use attached, non-shared Float32Arrays on separate buffers from each
other and the input. Lengths must equal the row count and row count
times the number of requested columns. The returned `aligned` is the
supplied plane. Read only the returned `selected` view, which covers the
accepted prefix. Unused capacity may still contain prior values.
Consume both before the next call. Omit the destination to retain
independent frames or transfer exact-sized buffers.

Reusable XYZ selection applies to four columns with finite-only X and
Y, alignment on column 2 and output columns `[0, 1, 2]`. It writes
accepted triples into the supplied view and sets rejected
depth values to zero without a row index buffer. The usual loop checks
eight pixels per iteration and handles any remainder in order.

For at least 1,024 rows and strictly positive lower bounds on depth and
confidence, the selector samples the first 64 rows. Frequent changes
between accepted and rejected rows trigger a bitwise loop. Float32
bit patterns are ordered for these positive intervals. The loop masks
rejected depths to zero and directs rejected triples to the first
accepted slot, which it restores before returning. It never touches
the unused suffix. See the [measurements](benchmarking.md#irregular-xyz-selection).

On Linux x64 Node 22 and 24 and Windows x64 Node 24 with SIMD Wasm,
two consecutive eligible calls
using the same depth buffer can trigger a dense path. Both must have
at least 4,096 rows, fewer than 16 changes and at least 56 accepted
pixels in the prefix. A weak map remembers just the last density flag
per backing buffer. This avoids switching kernels on isolated dense
frames. Sampling and history only affect dispatch. Every pixel is
checked against the current bounds, even if density changes mid-frame.
The optional `selectDenseXYZ` binding in `crates/wasm/src/lib.rs`
checks all four fields of a pixel together and
uses 4,096-row tiles. One vector store writes XYZ plus confidence to a
private tile. The next triple overwrites the confidence lane. Copy only
the accepted XYZ prefix and the full depth plane back to the caller.
Temporary arrays total 128 KiB plus one Float32 regardless of frame size.
Other configurations retain the numeric loop for dense frames. Windows
Node 22 regressed on short runs under contention. Check the
[Windows](benchmarking.md#dense-xyz-under-cpu-load) and
[Linux](benchmarking.md#linux-dense-xyz) comparisons
before changing thresholds. The [short-run comparison](benchmarking.md#direct-float32-selection)
isolates the effect of removing per-frame scope creation and simplifying
validation and dispatch. Keep the input and both destinations on
separate backing buffers and test a change in density after the prefix.

- `from` copies a Float32Array. `borrow` accepts an existing Float32
  array and leaves its lifetime with the caller. `read` returns a fresh
  Float32Array and `keep` returns an independent ndarx array.
- `slice`, `reshape`, `transpose`, `copy`, arithmetic, dense matrix and vector matmul, mean,
  standard deviation and their axis reductions follow ordinary Float32
  rules. Comparisons, finiteness checks, byte flags equal to one and
  logical operations produce local masks. Use `booleanMask` for gathers
  and `where` for replacement. At least one choice must be a scoped
  Float32 array so scalar-only calls cannot silently produce Float64.
- Values and masks belong to the creating callback. Returning a handle
  directly or returning a thenable throws. Even captured handles expire
  on exit. The shared scope implementation clears its maps and releases
  owned Wasm temporaries in reverse order on success or failure. Native
  relies on GC. Keep long-running loops outside the scope.
- Run `tests/spec/float32-scope.test.ts` on both tiers and repeat the
  [sustained depth comparison](benchmarking.md#scoped-float32-depth-filtering)
  after changing ownership or cleanup.

### Scoped Float64 computation

Use `withFloat64Scope` for a synchronous batch with many
temporary arrays. This example centers four sensor channels, projects
them onto two outputs and returns the mean square for each output.

```ts
import { array, withFloat64Scope } from 'ndarx';

const weights = array([[1, 2], [-1, 3], [0.5, -1], [2, 0]]);
function summarize(data: Float64Array) {
  return withFloat64Scope(s => {
    const x = s.from(data, [data.length / 4, 4]);
    const centered = s.subtract(x, s.meanAlong(x, 0));
    const scores = s.matmul(centered, s.borrow(weights));
    return s.read(s.meanAlong(s.multiply(scores, scores), 0));
  });
}
```

The same optimization applies outside a scope with `fromFloat64Array`
and `mean(..., { axis: 0 })`. It targets 256–16,384 rows, four Float64
channels, a four-element center, contiguous 4×2 weights and a product
of the scores with themselves. Reduce along axis 0 (or -2) without
keeping dimensions. Reading intermediate arrays can force materialization.
They remain usable under the usual lifetime rules.

The runtime snapshots coefficients and preserves the backend's arithmetic
order. Native x64 with AVX2 and FMA and the Wasm builds can compute scores
in small blocks without allocating full score and square matrices. Other
native targets can use the existing matrix product for rounding compatibility.
Older backends without the optional methods still support ordinary operations.
See [measurements](benchmarking.md#automatic-sensor-projection) and
[alias and arithmetic tests](../tests/spec/automatic-projection.test.ts).

- `from` takes an isolated Float64Array snapshot. `borrow` accepts an
  existing supported Float64 array and leaves its lifetime with the caller.
- Use `slice`, `reshape` and `transpose` for views. Arithmetic accepts a handle on the
  left and a handle or scalar on the right. Other operations include
  `matmul`, `cov`, `corrcoef`, `cholesky`, `fft` (real input), `rfft` and `irfft`.
- In either floating-point scope, `s.transpose(x)` reverses all axes like
  `x.T`. For a dense matrix, `s.matmul(s.transpose(x), x)` computes its
  Gram matrix without a separate packed transpose. Use
  `s.copy(s.transpose(x))` when the next operation needs contiguous rows.
  The [CSV worker](../examples/preview-consumer/analyze.mjs) uses both
  forms for Float32, with one Wasm scope per iteration. Only independent
  results leave the scope. See the [measurements](testing.md#node-26-csv-memory).
- `take(a, indices, axis)` gathers rows or columns in caller order.
  `booleanMask(a, mask, columns?)` accepts the same selectors as the
  supported array method. Use one row mask for features and targets.
  The optional columns argument selects columns while gathering rows.
  Negative indices and repeats retain their usual meaning. `copy` packs
  a strided view into an owned temporary.
- `rowMask(flags)` selects bytes equal to 1 from a Uint8Array snapshot.
  Alternatively compare two numeric handles or a handle and a number
  in either order with `equal`, `notEqual`, `less`, `lessEqual`, `greater`
  or `greaterEqual`. The result is a
  `ScopedMask`, valid only in its creating scope. A same-shape matrix mask
  selects individual elements. A vector mask selects rows. See the
  [forecast workflow](benchmarking.md#scoped-forecast-training).
- `clip(a, min, max)` takes numeric bounds with `null` for one open end.
  Bounds may be infinite. NaN bounds are invalid. Input NaNs pass through.
  Strict comparisons preserve signed zero at a matching bound and the
  upper bound wins when bounds are reversed.
- `isfinite(a)` produces a mask. Combine boolean masks with `logicalAnd`,
  `logicalOr` and `logicalNot`. Binary masks support equal shapes and
  trailing broadcasting through rank three. `where(mask, x, y)` broadcasts
  all three inputs, choosing between Float64 handles or numbers. It reads
  only the chosen element, preserving signed zero and avoiding contamination
  by unselected NaNs. All handles must come from the current scope.
- `readFiniteColumns(table, columns, destinations?)` combines selection,
  finite checks, row filtering and JS readback. Each selector is a column
  index or a nonempty list of alternatives in priority order. Negative
  indices count from the right. Skip rows missing any requested value.
  With destinations the scan writes once and returns prefix views. Supply a
  separate non-shared Float64Array backing buffer per output, each with
  capacity for all input rows. Reuse overwrites earlier views. The tail
  stays untouched. Selector and output checks precede writes.
  Through 8,192 rows, fresh pairs with at most one fallback per column can
  run directly on unique contiguous Wasm Float64 storage. Count valid
  pairs, allocate two independent exact-sized JS buffers and fill them
  through two 128-value stack tiles (2 KiB total). Above 131,072 rows,
  fresh pairs with one direct column and one two-column fallback list
  also use this path. If the reader declines a large pair (for example,
  a reversed view), scoped masks select and filter both columns in Wasm.
  The [benchmark](benchmarking.md#automatic-workflow-selection) compares
  these choices against the old application branches. Caller destinations
  bypass both fresh-output paths.
  The general transfer block holds up to 1 MiB per runtime. Wider individual
  rows use uncached space. For fresh Wasm outputs with at least 8,192 rows
  and at most 262,144 candidate output elements (rows × groups), pack
  accepted rows once in 128-row tiles. Reuse up to 2 MiB of private
  packing storage per runtime and copy each valid prefix into a distinct
  exact-sized buffer. At 8,192–32,767 rows copy the accepted bytes from
  each column's own offset with `ArrayBuffer.slice`. Keep the typed-array
  copy for larger batches. Never return a view of this workspace. Other fresh
  outputs count first and write on a second pass, rereading tables that
  span multiple transfer blocks. Use ordinary masks
  when intermediate arrays are needed or only a few columns of a very
  wide table matter. Test with `tests/spec/finite-columns.test.ts`.
  Run `node --test benchmarks/p0/clean-sensors.test.mjs` and
  `tests/spec/cleaning.test.ts` on both backends. See the
  [workflow benchmark](benchmarking.md#sensor-cleaning).
- `abs` and `dot` return temporary numeric handles. Read the first element
  of a scalar dot product with `s.read(product)[0]`.
- `qr(a)` returns reduced `[q, r]` and `svd(a)` returns reduced
  `[u, singularValues, vh]`. Each factor is a separate temporary handle.
  Use `solve(a, b)` for square systems and `lstsq(a, b)` for minimum-norm
  least squares. Both accept vector and matrix right-hand sides and
  follow the supported Float64 solver contracts. For example,
  `s.read(s.lstsq(s.borrow(design), s.borrow(targets)))` exports only
  the coefficients. The [regression diagnostic](benchmarking.md#batch-regression-diagnostics)
  uses QR, condition checks and a solve in the same scope.
- `mean` and `std` return numbers. `meanAlong` and `stdAlong` take an axis
  and return handles. The optional third argument to `stdAlong` is 0 or 1.
- `read` exports an owned Float64Array. `keep` copies into an independent
  ndarx array, including for slices. Return these values or scalar results.
  Each opaque handle belongs to one invocation. Handles saved in containers
  also expire at exit. A nested scope needs its own imports or borrows.
- Limit a scope to one batch. Every registered intermediate lives until
  the synchronous callback returns or throws. Async callbacks and promise
  results are rejected. Ordinary ndarx calls inside the callback remain
  outside the scope. Native uses the same interface with normal GC.
  See [measurements](benchmarking.md#scoped-float64-computation).

#### Native scoped Float64 imports

The first eligible `s.from` matrix in a Float64 scope can reuse storage.
The native loader validates inputs, including offset, attachment and
shared-buffer isolation, on every use. The cache holds four weak
references for alternating shapes between 64 KiB and 2 MiB. A scope
checks out an exact shape before refilling. Only after handles expire,
including on exceptions, can its private import be offered again.
Each call still copies the caller's data. Borrowed values, kept arrays
and exports never enter the cache. Arena imports, older addons without
`refillF64`, ordinary imports and Wasm retain their previous paths.

The native ownership ledger must show one wrapper and, for shared
storage, one logical owner before a refill. A live view or copy-on-write
snapshot forces a fresh import. Do not issue an external memory charge
for an in-place refill or invoke JS between the ownership check and write.
Keep [lifetime tests](../tests/spec/scoped-native-import.test.ts) and
[alternating sensor batches](benchmarking.md#native-scoped-float64-imports)
when changing these conditions.

#### Private Wasm intermediates

`withPrivateArrays` in `js/stable-api.ts` is a synchronous internal
scope shared by the supported scoped API, filtering and [sensor training](benchmarking.md#wasm-sensor-training).
Register each fresh array once, immediately after creation. Return only
owned typed arrays. Cleanup runs in reverse order even when a kernel
throws. Skip deferred results so cleanup cannot trigger computation.
Never register a borrowed input or an array returned to the caller.
This scope does not change garbage collection for ordinary public chains.

The sensor example now uses supported scopes. The legacy experimental sensor helpers use the checked direct matrix import.
A deferred source would be materialized immediately by these operations.
`correlationStatsFloat64(data, columns)` returns the correlation matrix
and sample deviations. `choleskyFloat64(data, columns, source)` accepts
`'samples'` for sample covariance followed by factorization, or
`'matrix'` for direct factorization. Outputs are owned row-major Float64Arrays.

#### Linear resampling

Run `npm run recipes -- filter` to resample an irregular accelerometer
packet, reject gaps and remove a DC offset. The recipe's local
`removeOffset` takes a nonempty finite frame and a separate same-length
private output. It uses a nearby reference for clustered readings,
power-of-two scaling at extreme magnitudes and compensated summation.
It checks the output range before writing. Consume the result before
reusing the buffer. This removes the mean of each frame, including any
physical DC component. For a specific tone, the separate FFT example
rejects 250 Hz at a 1 kHz sample rate while retaining 125 Hz and DC.
Its single-bin notch assumes the tone lies exactly on a frequency bin.
See [constant offset removal](benchmarking.md#constant-offset-removal).

Use `interp` from `ndarx`.
Three Float64Array vectors give a
fresh Float64 vector without backend imports. Shared storage is
snapshotted. Three Float64 ndarrays return a Float64 ndarray with
the query shape. Pass incoming packets directly and use array inputs
for already resident data. See the [resampling measurements](benchmarking.md#linear-resampling).

```ts
import { interp, prepareInterp } from 'ndarx';

const clock = Float64Array.of(0, 2, 4, 6);
const times = Float64Array.of(0, 3, 6);
const vibration = Float64Array.of(0, 6, 3);
const aligned = interp(clock, times, vibration); // [0, 4, 5, 3]

// When several channels share both clocks, prepare once per grid.
const align = prepareInterp(clock, times);
const horizontal = align(vibration);
const vertical = align(Float64Array.of(2, 5, 8)); // [2, 4, 6, 8]
```

`prepareInterp` takes raw Float64Array packets. It copies the visible
coordinates and records one interval index per query. Retained data costs
10 bytes per query (12 above 32,767 sample times) plus 8 per sample time.
For ordinary clocks, the two snapshots and indices occupy separate spans
of [one private allocation](benchmarking.md#ordered-grid-storage). Shared
clocks and grids exceeding the combined allocation limit keep separate
storage. Each individual array still has to fit the allocation limit.
Each call reads one channel and returns a fresh Float64Array by default.
Changing the original clocks leaves
the prepared grid unchanged. Prepare again when timestamps change.
Drop the function to release its grid. Prefer plain `interp` for a single
channel. Both routes share the rules below.

Reuse the same function across frames when the clocks are fixed. After
eight evaluations it gradually replaces private query coordinates with
fractions measured from the nearer endpoint, finishing by call 40.
This [speeds up repeated alignment](benchmarking.md#cached-interpolation-fractions)
without a second weight array. The grid keeps the original tick if reconstruction
would lose precision. Cancellation, tiny results and nonfinite arithmetic
still use the ordinary segment checks and exact fallback where needed.

During setup, ordered ticks reuse interval bounds. For jumps, a clock-wide
spacing estimate can skip a search only after both actual bounds confirm
the interval. On Node 24, once the cache is complete, grids with a repeating mix of
knots and interior points can copy exact samples directly in groups of
eight. A broken pattern, NaN tick or unreconstructable coordinate keeps
the general loop. Other Node versions retain the general loop throughout.
Both paths read each channel anew. See the
[setup and packet measurements](benchmarking.md#interpolation-grid-setup-and-reuse).

For [streaming filters](benchmarking.md#packet-filtering), allocate two
Float64Arrays of query length outside the loop. Call `align(readings, frame)`
for a fixed grid or `interp(clock, times, readings, frame)` for changing
timestamps, then `filterFloat64Frame(frame, gain, true, out)`. Consume
`out` before the next call. Each function returns its destination by
identity. The interpolation destination must be attached, non-shared and
on a different buffer from every input to that call. Invalid grids,
channels and destinations fail before writing. The ndarray overload
always returns a fresh array.

Sample times must be finite, strictly increasing and nonempty with
one reading per time. Sort and resolve duplicates before calling.
Queries can be unordered. Values outside the grid use constant endpoints.
An exact knot returns its reading even beside a missing value. NaN
queries and intervals touching NaN give NaN. Infinite readings propagate
their sign unless the endpoints have opposite infinities, which give NaN.

The shared JS kernel reuses the current interval and checks the next
before binary search. It interpolates from the nearer endpoint.
When a span overflows, the fraction underflows, or cancellation threatens
precision, the fallback uses exact integer multiples of the smallest
binary64 subnormal and rounds the quotient to nearest, ties to even.
This slower path is for exceptional samples. This is linear interpolation
without an anti-aliasing filter. The frozen beta predates this API.

`js/interpolation.ts` shares the numerical kernel with the broader
experimental overload. On both backends the array path leases one
workspace of at most 131,072 doubles (1 MiB) per module instance.
The query copy becomes the result in place, then the backend takes
an independent copy. Larger calls use separate snapshots. The lease
is unavailable to nested calls and restored on error. For fresh vectors
the supported facade delays the reverse owner lookup until a general
operation or property access needs it. Check empty shapes, views,
retained outputs and both import and resident benchmarks when changing it.

#### Fourier implementation

Both bindings call `real_spectrum` for `rfft`. It shares finite checks,
scaling and output validation with `fft` and writes only the independent
bins through `rfft_1d_into`. See the [monitor comparison](benchmarking.md#one-sided-vibration-monitor).

The supported facade calls the shared Rust kernel in `crates/core/src/fft.rs`.
Full transforms of real inputs use the real plan and mirror the spectrum. Complex inputs may
share backing storage, so snapshot the imaginary vector before borrowing
the real one. Scale extreme inputs by powers of two before the butterflies,
restore units after normalization and reject nonfinite output. Exact
zeros are canonicalized to +0. See the [vibration comparison](benchmarking.md#vibration-monitor)
and [installed worker checks](testing.md#full-size-signal-and-regression-soaks).

### Seeded simulation

`createRng(seed, stream = 0)` in `js/seeded-rng.ts` requires unsigned
32-bit identifiers. The key puts the seed in the high 32 bits and stream
in the low 32 bits. SplitMix64 expands it to two words, each consumed
low half first to initialize xoshiro128**. A uniform combines the high
27 and 26 bits of two successive outputs to produce a Float64 in [0, 1).
The Marsaglia polar transform rejects radii squared outside (0, 1)
and retains the second normal across calls, even across uniform draws.
Each instance has private state. No global seed changes.

Scalar, shaped and in-place draws share the JS implementation across
native and Wasm. Keep `tests/spec/seeded-rng.test.ts` and the independent
integer reference vectors when optimizing. Test normal values with a
tolerance because math library rounding can vary. The experimental
`default_rng` retains its own sequence. This is a simulation API with
no promise of matching NumPy bit streams or cryptographic suitability.

Run `node examples/array-apps/populations.mjs` for the [sensor stress
test](benchmarking.md#seeded-sensor-populations). Replay a single case
with `simulatePopulation(seed, id)`. Each population reserves eight stream
IDs. Offset zero controls population parameters, one and two cover training
and calibration, and three through six cover healthy and shifted evaluation
windows. Preserve those offsets when adding scenarios.

### Median and percentiles

`nanmedian` and `nanpercentile` take the same options as the ordinary
functions. They skip only NaN within each slice. All-missing slices
yield NaN. Opposite infinities interpolate to NaN. A one-item list
keeps its leading dimension, including in the experimental axis API.
The Rust selector compacts a private vector or gathers valid values
into one reusable slice buffer. Rebuild both bindings and TypeScript
together. The private binding names changed so old binaries cannot
silently ignore the new policy. For repeated imports use
`s.nanmedianAlong(a, axis)` or `s.nanpercentileAlong(a, q, axis)` inside
`withFloat64Scope`. See [calibration](benchmarking.md#missing-channel-calibration).

On Wasm, the Float64 scope keeps fresh nonempty matrix imports and
their median vectors behind opaque handles. Direct reads copy into
independent storage. The first general operation on a handle creates
the usual array wrapper and transfers cleanup to the scope's ownership
list. On exit, release all remaining raw owners, including on exceptions.
Borrowed values, deferred sensor sources, empty dimensions and other
input ranks follow the ordinary path. Never stage a borrowed owner.
Both paths use the same Rust selection and interpolation. For Wasm
NaN-skipping reductions with multiple slices, initialize one scratch
slice once. Write each sample at the current cursor, advance only for
non-NaNs and pass just the populated prefix to selection. A fully
missing slice must never reuse the previous slice's values. Native
and single-slice reductions keep the existing push loop. For fresh matrix
reductions without `keepdims`, a scalar level produces a vector and a list
produces a matrix, even for one level. Reads still return independent storage.
An unscoped scalar reduction frees its private Wasm result after reading
the number. Never free an array result that escapes to the caller.

The scope creates its handle maps on demand. On exit, mark it closed
before dropping all four map references. Keep the staged map locally
just long enough to release its remaining Wasm owners. A captured method
must reject calls even if the callback or a result getter threw.
Keep the reduction method
table in its own factory inside `scopeHandles`. It runs once per scope
and captures that scope's handles. Moving the literal back into the
outer function increased typical process peaks in the
[default allocator comparison](benchmarking.md#default-allocator-on-pinned-node-22).
Check the
[Linux controls](benchmarking.md#sustained-wasm-median)
when changing scope construction, metadata or scalar lifetimes.
Use the captured Node buffer brand check in `js/allocation-guards.ts`
for cross-realm typed arrays. Shared matrix imports still take a private
snapshot and raw median vectors still reject shared storage. See the
[pinned Node 22 worker](benchmarking.md#pinned-node-22-worker) for the
opt-in glibc launch setting and reproduction commands.

`median(a)` and `percentile(a, 99)` return numbers. A list such as
`percentile(a, [50, 99])` adds a leading level dimension, preserving
order and duplicates. An explicit `{ axis, keepdims }` returns an array.
Negative axes work. Empty reduction domains are errors and a NaN affects
only its own slice. Percentiles interpolate linearly at
`(length - 1) * (q / 100)`.

Use a C-contiguous Float64 array or pass a non-shared `Float64Array`
directly. The vector path uses one private snapshot as scratch. Matrix
reductions reuse one slice buffer across groups. Up to four levels use
partial selection. Larger lists sort once per slice. The experimental
entry point keeps its existing signatures.

Run `tests/spec/percentile.test.ts` and the NumPy comparisons on both
backends. The [sensor detector](../examples/array-apps/README.md#sensor-anomalies)
separates training, threshold calibration and labeled evaluation. See
[calibration measurements](benchmarking.md#threshold-calibration).

### Covariance, correlation and Cholesky

The supported `cov(X)` expects a finite C-contiguous Float64 matrix with
observations in rows and features in columns. It divides by `rows - 1`,
requires at least two rows and one feature, and returns a square matrix
even for one feature. The experimental `cov` still defaults to variables
in rows and accepts additional arguments.

The core reads aligned input directly, rescales extreme feature ranges
by powers of two and centers relative to the first observation. It uses
the upper triangle for compensation before mirroring the result. This
keeps working memory proportional to the square of the feature count.
Keep the large-offset and extreme-scale cases in `tests/spec/covariance.test.ts`.

`corrcoef(X)` uses the same layout and returns a Pearson correlation
matrix. A constant column has a NaN row and column, including its
diagonal. All other diagonal values are one. The experimental API
still treats rows as variables by default.

Correlation shares the centered cross-products with the covariance
implementation. Normalize before restoring the original units to avoid
overflow and underflow. Reuse the row scratch for column norms. Keep
`tests/spec/correlation.test.ts` and the NumPy checks on both backends.
The [sensor screening benchmark](benchmarking.md#sensor-screening)
covers the full selection, training and inference workflow.

`cholesky(C)` takes a finite C-contiguous symmetric positive-definite
Float64 matrix. Like NumPy's lower factorization, it uses the lower
triangle without checking symmetry. A failed factorization raises
`NDARX_E_VALUE`. Constant or redundant features can make covariance
singular. The [anomaly detector](../examples/array-apps/README.md#sensor-anomalies)
reuses one lower factor across batches. See the [benchmark](benchmarking.md#sensor-anomalies).

### Square linear systems

Use `solve(A, b)` for a nonsingular square system. A finite C-contiguous
Float64 matrix `[n,n]` and right-hand side `[n]` or `[n,k]` produce an
owned Float64 array matching the right-hand side. Each column is a
separate load case. Empty results skip factorization. There is no batch
broadcasting. Use `lstsq` for rectangular or rank-deficient designs.

The root calls the captured `linalgSolve` binding directly. Both Rust
paths factor once with pivoted LU and overwrite private RHS storage.
For extreme coefficient magnitudes the core scales individual equations
and the corresponding target rows by the same power of two. Detected
zero pivots, nonfinite inputs, unrepresentable scaling and nonfinite
solutions raise `NDARX_E_VALUE` on nonempty solves. Ill-conditioned
systems can still have large solution errors even with small residuals.

Run `tests/spec/solve.test.ts` and the NumPy comparisons on native and
forced Wasm. Keep the [network example](../examples/array-apps/README.md#resistor-network)
and its [independent balance check](benchmarking.md#resistor-network)
when changing working storage or pivot handling.

### Reduced QR decomposition

Use `const [q, r] = qr(a)` on a finite C-contiguous Float64 matrix
with shape `[m,n]`. For `k = min(m,n)`, the owned outputs have shapes
`[m,k]` and `[k,n]` even when k is zero. Q has orthonormal columns,
R is upper trapezoidal and `matmul(q, r)` reconstructs the input.
Signs can differ from NumPy. With dependent columns the basis need
not be unique. QR is unpivoted. Use `lstsq` for a minimum-norm fit.

The captured `linalgQr` binding uses Householder reflectors on a private
matrix. Scale extreme columns separately by powers of two, restore R
in the original units and transfer the transposed buffers into row-major
outputs. Reject a scale that erases a nonzero input and reject overflow.
No full square Q is required for a tall input. Run `tests/spec/qr.test.ts`
and the fixed and randomized NumPy fixtures on both backends. Compare
absolute R entries on the fixtures and check both matrix identities
independently, including mixed scales and dependent columns.

The [regression diagnostics](../examples/array-apps/README.md#regression-diagnostics)
use Q for leverage and R for the fit and a small conditioning check.
See the [recorded telemetry comparison](benchmarking.md#regression-diagnostics).

### Reduced singular value decomposition

```js
import { array, svd, multiply, matmul } from 'ndarx';
const [u, s, vh] = svd(array([[1, 2], [3, 4], [5, 6]]));
const restored = matmul(multiply(u, s), vh);
```

Use a finite C-contiguous Float64 matrix with shape [m, n]. For
k = min(m, n), the owned outputs have shapes [m, k], [k] and [k, n].
Singular values are nonnegative and descending. The last factor already
has the orientation needed to reconstruct the input. Empty axes give
k = 0. There is no full-matrix, batched or values-only option.

Use the captured `linalgSvd` binding on both backends. Check numerical
equivalence by comparing singular values, reconstruction and orthogonality.
Signs are arbitrary and repeated singular values permit different bases.
Keep the dependent-row and dependent-column regressions in
`crates/core/src/linalg.rs`. The original bidiagonal solver could return
incorrect leading factors near a null space even when it converged.

The solver scales extreme inputs by powers of two and uses the taller
orientation internally. At aspect ratios of four or greater, reduce to R
first and form thin Q only after the small solve succeeds. When the
smallest singular value is at most 1e-5 times the largest or iteration
fails, discard provisional factors and retry from the original input
with at most 64 one-sided Jacobi sweeps. This threshold only selects the solver.
Small independent singular values remain in the output. Exact zero columns receive an orthonormal
completion. Reject nonfinite input, unrepresentable rescaling, overflow
or nonconvergence. The fallback trades extra computation for stability.

See the [telemetry application](../examples/array-apps/README.md#telemetry-compression)
and [measured comparison](benchmarking.md#telemetry-compression).

### Least squares

Use `lstsq(A, b)` from the supported root for finite C-contiguous Float64
arrays. With `A` shaped `[m,n]`, targets `[m]` yield coefficients `[n]`.
Targets `[m,k]` yield `[n,k]`, including a singleton target column.
This corresponds to `np.linalg.lstsq(A, b, rcond=None)[0]`. The caller
supplies the intercept column or centers both training operands. See the
[train and predict example](../examples/array-apps/README.md#train-and-predict).

The facade checks ranks, row counts and coefficient bytes before calling
the captured `linalgLstsq` binding. The core converts the input to
column-major solver storage. No JavaScript export or experimental import
is needed. A matrix with no rows yields zero coefficients. Empty feature
or target axes retain the corresponding empty output dimension.

The solver uses an SVD cutoff of `max(m,n) * Number.EPSILON * largestSingularValue`.
It rescales extreme magnitudes by powers of two and bounds SVD iterations.
For at least four rows per feature, Householder QR reduces the system
before the SVD without forming a full Q. Full-rank triangular systems use
back substitution. The cutoff still uses the original dimensions.
If the smallest retained singular value is below one thousandth of the
largest, a QR fit avoids amplifying errors in the small left singular
vectors. For deficient rank this fit uses the retained right singular
subspace to preserve the minimum-norm solution. Numerical rank near the
cutoff can differ across solvers. Keep `lstsq_conditioned` in the NumPy
suite and run `tests/spec/least-squares.test.ts` on both backends.

#### Least-squares diagnostics

Pass `{ diagnostics: true }` to `lstsq` or `s.lstsq` for a
`LeastSquaresResult`. Its `coefficients` use the usual shape and lifetime.
In a scope, read or keep that handle before returning. The other fields
are numbers, a boolean and an owned Float64Array that survives scope exit.

- `singularValues` contains all `min(m,n)` values in descending order in
  the original design units, including modes discarded by the solver.
- `rank` counts values strictly above `cutoff` in scaled solver units.
  The returned cutoff uses original units and may round to zero.
  `fullColumnRank` means `rank === n`.
- `conditionNumber` is the largest divided by the smallest singular
  value before rescaling. Empty spectra and rank below `min(m,n)` give
  Infinity. Wide full-row-rank systems can have a finite ratio even
  though their coefficients are nonunique.

Both adapters write three scalars and the spectrum into one private
buffer during the existing solve. No repeated SVD or residual pass is
needed. A zero-column target still requests a design factorization in
diagnostic mode. If a singular value exceeds Float64 range the diagnostic
call throws. The coefficient-only call can still succeed. No custom
cutoff, automatic rejection or regularization is applied.

The [forecast model](../examples/array-apps/forecast.mjs) requests the
same report with `diagnostics: true` on either path. It describes the
filtered, centered training matrix in selected column order, excluding
the separately fitted intercept. Keep the scoped coefficients exactly
once and export just the five diagnostic fields alongside them. The
spectrum already owns its bytes. The default model omits the report.

The forecast example accepts an independent `maxConditionNumber` option.
With either option enabled, request diagnostics in the same solve. A
warning alone retains only scalar metadata and text. Check column rank
before comparing the ratio and use only filtered training rows. Never
adjust the solver cutoff or recompute coefficients to issue a warning.
The diagnostic range restriction above applies even in warning-only mode.
See the [forecast recipe](../examples/array-apps/README.md#forecast-safeguards)
for logging and [guard measurements](workflow-comparison.md#forecast-safeguards).

Run `node --test examples/array-apps/forecast.test.mjs` on both tiers
to check filtering, ownership, rank deficiency and [predictor shift](workflow-comparison.md#forecast-conditioning).

#### Rank-deficient solvers

A converged bidiagonal decomposition can lose a leading direction near
a null space. This affected both regression and the experimental
pseudoinverse. For example, with three rows, eleven columns and entries
`(i + j) % 2`, fitting `[1, 2, 3]` should give 1/3 at even indices and
2/5 at odd indices. The predicted values are all 2.

Least squares, `experimental.linalg.pinv` and `matrix_rank` share the
reduced SVD conditioning check. Retry on the small R when QR was used.
Rank needs no singular vectors. The pseudoinverse discards singular
values at or below `max(1e-15, max(m,n) * Number.EPSILON) * largestSingularValue`,
then reuses the column-major product as row-major output. This can
truncate more than NumPy's default `pinv`. With 64,000 rows, inverting
a duplicate sensor's QR residue produced weights above 1e10 instead
of 1/128000 in magnitude. Default rank uses the same relative rule as
least squares. An explicit rank tolerance is absolute
in the input units. Scaling before decomposition prevents overflow in
rank comparisons such as `diag(1e308, 1e308)`.

Run `cargo test -p ndarx-core svd_and_solvers_reconstruct` for the
reconstruction grid, the four Moore-Penrose identities and regression
against an identity target. See the [forecast comparison](benchmarking.md#least-squares-training-and-scoring)
for the independent and duplicate sensor schedules.

The local NumPy 2.2.6 comparison used the Rust grid's ten matrix
families, 1–18 rows and 1–24 columns. The targets were `i + 1` and
`cos(i)` for zero-based row i. Seven families (3,024 matrices) had
well-separated retained directions. At 1e-9 relative Frobenius error
with a denominator floor of 1, the previous native build missed 286
coefficient, 281 prediction and 966 pseudoinverse checks. The corrected
native and Wasm builds passed all three checks and reconstruction on every one.

Compare rank separately across all 4,320 matrices. Three cases differed
from NumPy. Counting positive pivots of the shifted Gram matrix at 60
and 100 decimal digits supported rank 1 for the near-constant 4×8
matrix and its transpose. For the 10×13 square-root sequence it
supported NumPy's 8 versus ndarx's 9. The ninth singular value falls
within 0.1% of the threshold. Treat such rank decisions as sensitive to
rounding. The three sensitive families remain in reconstruction tests.

For a local sensitivity check, 70 additional NumPy 2.2.6 systems used
seven matrix shapes, one or three targets and varying amounts of noise
added to a duplicate column. On native and Wasm, exact duplicates gave
coefficient errors below 2e-15. Nearly identical columns with noise
scaled by 1e-10 gave errors up to 2.78e-5 for coefficients and 2.08e-5
for predictions, measured as the
Euclidean error divided by the larger of 1 and the NumPy reference norm.
The local inputs are in `target/lstsq-independent.json`. Check model
sensitivity before interpreting weights of strongly correlated features.

### Native backing-memory ownership

Use the [accounting rules](testing.md#native-external-memory-accounting),
[worker teardown checks](testing.md#native-worker-teardown) and
[ownership limits](native-memory-ownership.md#what-can-be-promised).
Charge backing capacity once per environment, including shared views.
Never hold the registry borrow across a call that can trigger collection.
Keep the diagnostic counters out of ordinary builds.

### Batch memory and recovery

See [block sizes, row reuse and score grouping](worker-validation.md#batch-memory-and-recovery)
and the [installed recovery checks](worker-validation.md#recovery-and-wide-only-timing).

### Summary worker latency

Use [the timing and digest commands](worker-validation.md#summary-worker-latency)
to compare matching builds and check irregular inputs before interpreting speed.

### Alternating narrow and wide summaries

[Compare mixed workloads](worker-validation.md#alternating-narrow-and-wide-summaries)
in separate processes. Keep concurrent load tests separate from isolated timing.
Use the crossover schedule to check whether a slowdown follows the
starting shape when both the native addon and worker have changed.
For rising RSS, [compare long-run memory windows](worker-validation.md#checking-long-run-retention)
for the same shape and inspect live capacity separately.

### Single-pass normalization experiment

[Build a disposable diagnostic consumer](worker-validation.md#single-pass-normalization-experiment)
to study the private normalization kernel.

### Persistent worker normalization comparison

The [three-variant experiment](worker-validation.md#persistent-worker-normalization-comparison)
requires the original worker source. Use the installed checks above for current code.

## Beta publication recovery

Run from the repository root with the retained [P1 files](../plan.md#p1-beta-preparation).
Keep the exact local P1 summary bytes. The report directory contains the
21 extracted JSON results. Use a fresh output path for each run.

```sh
node --test scripts/beta-policy.test.mjs scripts/beta-recovery.test.mjs scripts/application-evidence.test.mjs
node scripts/rehearse-beta-recovery.mjs target/beta-bundle/release-packages target/p1-reports target/p1-rehearsal-summary.json target/recovery-check.json
```

The [policy](../scripts/beta-recovery.mjs) checks the pinned P1 receipt,
runtime reports, build revision, manifest and all eight tarballs.
The [runner](../scripts/rehearse-beta-recovery.mjs) uses a disposable
filesystem registry and a separate Node writer process. No npm client,
network, credentials or GitHub approval is needed. The result file is
created exclusively. Preserve it alongside the input evidence.

Each run includes one clean sequence and three interrupted sequences.
For each of the eight packages the writer exits before storing bytes,
after storing the version but before tagging, or after tagging without
returning success. The harness rereads the registry and intent journal.
It can prove the simulated stop point. In a real incident a missing
version or tag requires investigation. The clean sequence also withdraws
the root tag first, checks that recovery stops and retains every version.

Only the writer exits. The reviewer, registry metadata and provenance
are simulated. This tests ordering and recovery decisions. It cannot
establish real account access, signing, network propagation, crash
durability of an operator workstation or a protected approval.
Follow the [first publication rules](beta.md#first-publication-and-interruption-rules)
before any future launch. Keep the live channel blocked.

## Beta project feedback

Outside feedback is optional. Use the [solo evaluation](../plan.md#p2-developer-feedback)
while recruitment is deferred. Preserve the original application, memory
and blind reports and distinguish them from any future human observations.

If a developer volunteers, use the [participant guide](../scripts/beta-feedback/README.md).
The maintainer handles outreach. Share the ZIP privately and send the
outer SHA-256 separately. The checker prints local results only.
Keep the earlier Windows preview kit separate.

Build from the extracted [P1 run](https://github.com/valerypopoff/ndarx/actions/runs/50868785577)
artifact `beta-archives`. Place its nine files under `release-packages/`.
Use a new output filename if the ZIP already exists.

```sh
node --test scripts/beta-feedback/feedback.test.mjs
python scripts/beta-feedback/pack.py release-packages ndarx-beta.zip
```

The packer pins the P1 manifest and verifies all eight archive hashes.
Only those files, the manifest, checker and two participant documents
belong in the ZIP. The initial ZIP SHA-256 is
`b5bb9e0b206f5f10ffabf07b0ff8427ce4366c3be98a9b4975f1d43b23cc5d1a`.
For a changed kit distribute the new digest. For changed npm archives
repeat [qualification](#beta-rehearsal) before updating the pins.

Test a fresh extraction with both tiers, including lockfile reinstall.
On Windows x64 Node 22 both passed offline with cached dependencies.
The checker rejected an altered archive and a modified lock integrity.
The local check covers package identity and a smoke calculation. Only
the developer can assess the actual task and confirm which code ran.

Keep returned forms private. Review the manifest, revision, tier and
the developer's independent reference. Record setup failures even if
the checker never ran. Summarize anonymized findings in the
[plan](../plan.md#p2-developer-feedback) with impact, reproduction,
decision and retest status. Prioritize wrong answers, crashes and failed
supported installations. Request a synthetic reproduction when needed.

## Local package qualification

For an offline Windows x64 and Linux x64 glibc check, start with a clean
commit and verify a second checkout from its Git bundle. Build the root
with all three Wasm flavors and build each native addon from that commit.
Use Debian 12 for the Linux build and check the imported glibc versions.
Keep the exact archives and their SHA-256 checksums together. Label the
three-package inventory as partial and keep it separate from a release
manifest. Never fill absent targets with other revisions or dummy packages.

For each OS on Node 22, 24 and 26, record the actual Node and npm versions,
installed paths, backend and build identity. Run the source suites, parity
and [installed application checks](testing.md#installed-application-matrix)
on native and Wasm. Include [long signal runs](testing.md#node-26-wasm-monitor-lifetime),
[CSV diagnostics](testing.md#node-26-csv-memory) and the Linux Node 24
[affinity and fixed-size controls](testing.md#cpu-affinity-and-fixed-sizes).
For revisions with the expanded array API, run both
`python tests/crossval/check_array_workflows.py` and
`python tests/crossval/check_developer_fit.py` with NumPy 2.2.6.
Verify the installed runtime's build identity against the bundle commit
in every cell. The version alone cannot distinguish these builds.
Retain failed restores separately when testing another npm version. Only
the full eight-package rehearsal can qualify the supported platform set.

## Beta rehearsal

Use the [first beta criteria](beta.md) for `0.1.0-beta.1`. This is a
read-only test of one source commit and eight packages. Public distribution
remains on hold. Run `npm ci`, `npm run beta:check` and
`npm run release:check-tag -- v0.1.0-beta.1` on the clean candidate.
The last command checks a proposed name without creating a tag.
`release:check-channel` and the assisted operator remain closed to beta.
Keep the synthetic retained archives in `tests/support/retained-archive-fixture.mjs`
on an explicit alpha version. Run `npm run bench:diagnostic:test` for the
three collector integrations and keep the beta rejection checks in
`tests/spec/candidate-record.test.ts`. On Linux, run the runtime support
tests with Bash to exercise the macOS runner script through the final
loader and standalone application checks. This tests the script only.

1. The [beta workflow](../.github/workflows/beta.yml) runs on a push to
   `codex/beta1-rehearsal`. Retain the run URL, source SHA, `beta-archives`
   artifact and the SHA-256 of `manifest.json` from assembly. Never mix
   outputs from different builds or derive the expected digest from an
   untrusted download.
2. All seven targets on Node 22, 24 and 26 install those packages. To
   reproduce one cell, check out the same commit, run `npm ci` and unpack
   the nine files under `release-packages/`. Run
   `npm run beta:rehearse -- release-packages <digest> <new-report.json>`.
   Use the same npm cache as the initial install. The isolated loopback
   registry serves only verified archives, lockfile dependencies and a
   synthetic `0.1.0-beta.0` fixture. Each npm invocation has a cold cache.
3. Require default and omitted-optional clean installs, all eight
   lockfile entries with the expected integrity, lockfile restore,
   README examples, nine recipes, the installed suites and held-out
   regression on each backend. Verify upgrade, withdrawal of `next`,
   rollback, damaged downloads, missing native packages, repair and
   removal. Check the loaded native binary path and a numerical result
   after every recovery. Only the original `6909566` rehearsal expects
   seven recipes and the earlier application counts.
   The only allowed extra package is the other
   [Linux libc variant](runtime-support.md#native-targets-and-floors)
   on an npm 10 restore with a missing libc selector. Omitted-optional
   installs must have no platform packages.
   Extract the 21 JSON files from `beta-reports` into `results/`.
   Run `node scripts/check-beta.mjs results <source-sha> <digest>`.
4. On Windows x64, warm `target/npm-cache` with the runtime dependencies.
   Rehearse both installs in disposable consumers with the relay's npm
   and offline settings before starting the clocks. A fresh consumer can
   resolve newer versions within a range than the checkout lock pins.
   Confirm both installations succeed without network access,
   then run `node tests/support/blind/run.mjs prepare-beta <new-dir> <tier> <digest>`
   separately for `native` and `wasm` against the same extracted bundle.
   Use distinct fresh sessions and directories outside the checkout.
   Start each with `node tests/support/blind/run.mjs start <dir> <session-id>`
   and provide only its `public.txt`. Review each response before piping it
   to `node tests/support/blind/run.mjs action <dir> --reviewed`. Return
   only public trial output. After submission, require
   `node tests/support/blind/run.mjs verify <dir>` and retain private
   inputs, transcripts and results locally. Record failures and never
   reuse a session or transfer a passing result to new bytes.

## Release progress

**npm publication is on hold.** Follow the [product queue](../plan.md#execution-queue).
The [beta rehearsal](https://github.com/valerypopoff/ndarx/actions/runs/51168406361)
qualified `1074a92a415c58ad56cc55f4303846663829f334` on 23 December
2026 local time. Attempts 1 and 2 lacked Apple Silicon capacity. Attempt
3 assembled all eight unsigned archives. Attempt 4 completed the queued
Apple Silicon Node 22 install and verified all 21 reports on those bytes.
From `target/qship/audited` recheck the retained reports with

```sh
node scripts/check-beta.mjs ../results 1074a92a415c58ad56cc55f4303846663829f334 be6d6c38af0743f205b2a9a0a34f2ca626d7fbb1db1c062a9975793dc778777d
```

Keep `target/qship/QUALIFICATION.md`, the Git bundle, ZIP files and
`evidence/final` together. Preserve the original native cache failure
and both private evaluator records locally. npm resolved
`@types/node@22.20.8` before running the native trial. After caching
it, the same packet, submission and clock passed in `blind-native-replay`.
Both that directory and `blind-wasm` passed the relay verifier. Benchmark
diagnostics passed after installing the separate benchmarks lock.
The [safety run](https://github.com/valerypopoff/ndarx/actions/runs/51168442176)
covers the same commit. These results grant no signing or write access.

### Earlier checks

The `6909566` kit and `98e155d` memory and installation checks remain
historical. For the latter run `python target/qmem/qualify.py --check`
and `python target/qmatrix/verify.py` where those kits are retained.
The latter covers Mac package selection only. Check the six macOS 15
runtime results in `target/qmatrix/mac-receipts.json` against the same
inventory digest. For the two additional macOS 26 cases, use the logged
OS version because their artifact names retained the macOS 15 label.
Recheck every platform package before the root. With npm 11.19 a single
missing sibling during lock generation broke later clean restores even
on an unrelated platform.

The [archived alpha campaign](../plan.md#archived-alpha-campaign)
records unresolved operator questions. Past approvals apply only to
the original attempts.

### Packaged README links

Use repository URLs for examples and documentation outside the package.
`node scripts/check-doc-links.mjs` resolves root README links under
`codex/beta1-rehearsal` and the pinned `ade0652` candidate and `6909566` kit revisions against the
local source and checks case and headings. This does not verify live
content. Update the checker's repository link list when repinning the
README to the shipping documentation. Run `npm run package:verify` after the
native, Wasm and TypeScript builds to catch unpacked relative links.
Before public distribution, verify the links on GitHub after the source
and generated documentation are available on the beta test branch.

### Readiness checks before beta

The [execution queue](../plan.md#execution-queue) separates development
checks from qualification of a specific package set. The integration line
combines the public API at `bea7dae` with the recovery and assisted operator
at `a023622`. Verify the latter offline with the
[handoff tests](assisted-bootstrap.md) and keep its two dependency locks
independent of the consumer installation. The old A5 protocol still names
its original two Node versions. It cannot certify a three-version beta.

When changing reduction or construction code, run
`tests/spec/finite-means.test.ts`, `tests/spec/extreme-std.test.ts` and
`tests/spec/projection.test.ts` on native and forced Wasm. The
[numerical notes](implementation/07-numerical-correctness.md#exceptional-means-and-sample-grids)
explain the exceptional path. Refresh the generated inventory with
`npm run compat:matrix` and rerun `npm run compat:check`, `npm run compat:drift`
and `npm run compat:validate`. Update the supported manifest before running
`npm run docs:api` when the numerical contract changes.

The [Node 26 workflow](../.github/workflows/node26-apps.yml) builds scalar
Wasm once and native bindings on each target. Its
[checks](../.github/scripts/node26-apps.sh) assert runtime identity and run
the same numerical tests and standalone application installation on both
backends. Resolve the installed entry and the relocated app directory to
canonical paths. Windows can give the child process a short path for the
same temporary directory. Keep the full in-app path and tier assertions. The test branch cannot sign or publish packages. Recheck the
[release matrix](runtime-support.md) separately with `npm run runtime:check`
and the runtime and release workflow policy tests.

### Candidate status

| Release and frozen branch | Clean local qualification (A3) | Hosted rehearsal (A4) | What this revision can prove |
| --- | --- | --- | --- |
| #30 · `codex/p61-mac-guards` | [Passed · c3ed81b](alpha-candidate-evidence.md#a3-successor-c3ed81b) | [Passed · 47/47 jobs](alpha-candidate-evidence.md#a4-run-49722861977) | Platform and package verification before the publication repairs |
| #31 · `codex/next-only-recovery` | [Passed · bc3f008](alpha-candidate-evidence.md#a3-successor-bc3f008) | [Passed · 47/47 jobs](alpha-candidate-evidence.md#a4-run-49745626665) | Recovery repair, without the assisted publisher |
| #32 · `codex/assisted-identity-a4` | [Passed · e518d17](alpha-candidate-evidence.md#a3-successor-e518d17) | [Passed · 47/47 jobs](alpha-candidate-evidence.md#a4-run-49750877257) | Recovery, assisted handoff and corrected build identity. Unpublished. |
| Local · `codex/operator-browser` | [Passed · a023622](alpha-candidate-evidence.md#a3-successor-a023622) | No dispatch | Prints npm web links without a shell. Requires its own release identity. |

For historical runs, verify the actual run number against GitHub.
Before recording a result, enter the SHA, run ID, attempt,
conclusion and evidence location in the [ledger](alpha-candidate-evidence.md).
Keep failures visible. Never transfer a pass across revisions or attempts.

[Release #32 passed A5](alpha-candidate-evidence.md#a5-decision-for-release-32).
[The A6 attempt](alpha-candidate-evidence.md#a6-on-run-49798421414) stopped
during Windows npm login before publication. The browser repair has only
local qualification. The working checkout has no inherited qualification.

### Remaining steps

Keep the protected tag on #32 and verify temporary npm session revocation
separately. Before any future release, revisit the version policy,
upgrade testing and bootstrap with the maintainer. The
[ordered qualification matrix](alpha-candidate-preparation.md#52-ordered-verification-matrix)
and [campaign controls](qualification-campaign.md) apply to a specific
reviewed revision. Workflow changes affecting runner counts or time limits
require updated cost estimates and workflow policy tests.

## Protected build attestation rehearsal

On `codex/beta-attest`, review the exact source and manifest in the run summary
after all 21 installation checks. Only the owner may approve the dedicated
`beta-attestation-rehearsal` environment. Limit it to this branch and disable
administrator bypass. The signing job checks the eight retained tarballs
without running them. A separate read-only job verifies each subject against
the signed bundle, workflow, source revision and ref on GitHub-hosted runners.
Retain beta-archives, beta-reports, beta-provenance and beta-attestation-checks.
This exercise grants no npm approval. Never reuse an older candidate receipt.
Run `npm run beta:check` before dispatch. Review every privileged step before updating the signing job digest pinned in the policy test.

### Final beta archive signing

The protected job signs the archive set and one SHA-512 statement per
package, using the exact package URL and prerelease version required by
the npm CLI. Keep beta-package-checks alongside the other four artifacts.
The read-only verifier checks both formats against the same commit.
The owner approval covers signing only. The release operator must obtain
a separate, fresh approval before staging. No registry credential belongs
in this workflow. The npm README links to the matching API and recipe
sources in the immutable parent revision. Run the policy and link checks
before changing the package and retest the installed examples afterwards.

The separate beta-approval workflow records a decision only for a new
`codex/beta-approval/<request-sha256>` branch at the exact signed commit.
It never checks out code or receives publishing permissions. Require
the owner on the `beta-publication-review` environment, disable bypass
and allow only that branch pattern. Compare the request digest with
the private operator record before approval. A missing or unprotected
environment, replay, rerun or changed commit invalidates the request.
Do not create a request branch during qualification or a publication hold.

GitHub CLI requires a JSON filename for each npm bundle. Verify byte-identical copies with the .json suffix. The retained verification workflow checks the original two ZIP hashes and the original signed source without rebuilding or signing.
