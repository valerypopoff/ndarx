# Benchmarking and performance evidence

This document is the canonical performance-testing contract for ndarx. The
current repository has benchmark infrastructure, but it does **not** yet have a
protected performance baseline or a performance release gate. Historical
throughput numbers are observations from their original machines, not current
product guarantees.

[`performance-catch-up-plan.md`](performance-catch-up-plan.md) maps the current
operation-aligned gaps to staged optimization work and defines the canaries
that must remain protected while those gaps are closed.
The [current speed-answer packet](speed-claim-plan.md) links the retained NumPy
scorecard, exact-package peer/workflow diagnostic and one measured optimization
without turning report-only data into a release claim.

## Current enforcement status

| Surface | Current behavior | Enforced claim |
| --- | --- | --- |
| Main CI (`ci.yml`) | Builds, tests, lints, checks compatibility evidence, and audits root dependencies | Correctness and engineering health only; no performance claim |
| Weekly snapshot (`bench-regression.yml`) | Installs the pinned Python oracle, runs the serialized Vitest inventory and canonical comparison once, saves an environment-stamped native snapshot, and generates a native/Wasm slowdown report | Report-only; command failures fail the workflow, but measured changes are not compared to a protected baseline |
| `benchmarks/comparison-report.mjs` | Runs the manifest-selected, operation-aligned ndarx/NumPy/JavaScript cases and emits validated pairwise ratios with artifact provenance | Diagnostic by default; only the retained-package runner can satisfy its source/artifact prerequisite |
| `benchmarks/comparison-cases-current.json` + `benchmarks/alpha-performance-floor.mjs` | Defines and evaluates the eight-case stable-root current-NumPy scorecard: three retained-package, fixed-one-thread reports using NumPy 2.5.3 | Bounded local floor only; every run and aggregate must be at least 80% of NumPy with <=5% MAD. Missing host/runtime/compiler, dependency, Node-thread, observed NumPy pool, or retained-release provenance fails closed; a passing verdict still does not establish host control, protected acceptance, or a general performance guarantee |
| `benchmarks/regression.mjs` | Strictly validates raw diagnostic measurements and compares checkout workload families with schema-2 baselines | Diagnostic comparison; independent observations and retained-report enforcement remain under R5.1-B |
| `benchmarks/evaluate-protected-evidence.mjs` | Validates native comparison, native memory and per-flavor Wasm envelopes; writes fresh single-scope, combined-native or explicit required-backend offline verdicts | Original-byte diagnostics; archive/review authentication and controlled acceptance remain OPEN |
| `scripts/protected-gate-inputs.mjs` | Preflights one digest-pinned baseline set with exact native/flavor inventory, original bytes, scope health and shared conditions | Read-only input validation; does not authorize reviews, run measurements or activate a gate |
| `scripts/run-protected-gate.mjs` | Coordinates native comparison, native memory and exactly the required Wasm flavors under one owned measurement lease | Local source integration only; final pass still does not authenticate workflow, review or physical-host control |
| `scripts/collect-protected-native-evidence.mjs` | Collects three sequential exact-retained native reports and evaluates their original-byte envelope | Source integration only; workflow/review authority and physical-host acceptance remain OPEN |
| `scripts/collect-protected-wasm-evidence.mjs` | Collects three exact-retained reports for the reviewed explicit flavor, rebinding copied bytes to the installed source before cleanup | Source integration only; synthetic test intervals are not measured performance or trusted execution |
| `scripts/collect-protected-memory-evidence.mjs` | Collects nine sequential retained native memory reports and verifies installed artifact bytes before consumer cleanup | Source integration only; real reviewed budgets/baselines and controlled-host acceptance remain OPEN |
| `benchmarks/add-layers.mjs` + `crates/core/examples/add_lifetime.rs` | Decompose allocating add by facade and result-lifetime contract | Profiling only; different lifetimes are not interchangeable speed evidence |
| `crates/core/examples/preallocated_layout.rs` | Compare preallocated core Add across controlled logical-address residues | Virtual placement/lock-order diagnostics only; no allocator, RSS or hardware-cause proof |
| `crates/core/examples/pool_transitions.rs` | Count System allocation traffic across ordered add-size transitions | Untimed process-wide requests, not pool hits, live bytes, RSS or protected evidence |
| `benchmarks/diagnostic-slices.mjs` | Generates a valid custom manifest with deterministic neighboring sizes and a provenance/layout sidecar | Report-only; custom manifests are never canonical or release evidence |
| `benchmarks/workflow-diagnostics.mjs` | Float64 array operations, transfers and preprocessing for stable ndarx, pinned `numpy-ts`, a TypedArray reference and optional [Pyodide with NumPy](#pyodide-with-numpy). `bench:retained --suite workflow` supplies an installed archive root | Report-only local evidence, even when archive-bound; never a protected baseline, alpha observation, or whole-library speed claim |
| `benchmarks/layout-diagnostics.mjs` + `benchmarks/layout-cases.mjs` | Run matched contiguous, stepped, reversed and transposed Add/copy/matmul fixtures across actual native API layers | Local diagnostic only; unsupported stable cases and shared aliases are explicit, not extra coverage |
| `benchmarks/creation-views.microbench.mjs` | Selects the original creation/view cases with lazy fixtures and bounded fixed-call batches | Native experimental diagnostic only; no competitor or protected-baseline claim |
| `crates/core/examples/layout_matmul.rs` | Runs the matching layout catalog with core allocation and immediate destruction in each timing window | Core-only lifetime diagnosis; not interchangeable with JavaScript finalizer timing |
| `.github/workflows/benchmark-gate.yml` + `scripts/run-regression-gate.mjs` | Initial manual checkout gate on a runner labelled `ndarx-benchmark` | Incomplete for protected evidence; R5.1-B1–B3 source work and B4 accepted host/baselines are required |
| `benchmarks/phase0-gate.mjs` | Preserved under `bench:legacy:phase0*` for investigation | Quarantined; it is not CI or release evidence |

The old Phase-0 CI jobs and warning-swallowing regression wrapper were removed.
Their Linux baseline files were missing measurement metadata or provenance and
could either skip comparison or give false confidence. No replacement baseline
has been invented from this Windows checkout.

## Current-alpha scorecard

The Python runner accepts both the historical schema-1/NumPy 2.2.6 manifest
and the separate schema-2/NumPy 2.5.3 stable-root scorecard. The latter's
policy and operation/allocation contracts are validated by the Python side as
well as the JavaScript side, including safe-integer shape dimensions. The Python
runner also rejects non-object manifests/cases, non-finite timing arguments,
and allocation budgets outside 1 to 2^53-1 bytes before measurement. Use the
explicit `--manifest` and pinned `--python-bin` shown below. A checkout-only
timing run is useful for local diagnosis, but its `claimEligibility` remains
false. Do not feed it to the retained-package floor evaluator or describe it
as an accepted NumPy percentage.

For cost-conscious local development, finish source correctness, native and
forced-Wasm builds/tests, fixed-workload memory checks, and repeatable
checkout-only comparisons before paying for another hosted release rehearsal.
Clean-SHA A3 and hosted A4 are still required once a candidate is frozen; local
diagnostics do not substitute for its multi-platform archive and observation
evidence. Keep builds, tests and installers outside timed windows.

**A1.4 integration repair complete locally 2026-09-12:** the evaluator now compares a
portable source/artifact/archive-set identity and keeps each per-install provenance-file
digest as an observation receipt. The retained runner embeds a fresh temporary package path
in that file, so receipts may—and normally will—differ across otherwise identical archive
installs. The pure and retained-runner integration regressions prove that composition; they
are not a timed scorecard or an 80% result.

The historical canonical comparison and the current-alpha scorecard have
different purposes and pinned NumPy environments. The former remains the
2.2.6 broad diagnostic inventory. The latter is a narrow, current NumPy 2.5.3
decision packet for the supported root only: Float64 allocating `add` at 100K
and 1M; scalar `sum` at 100K, 1M and 10M; 2x100K `concatenate`; and 256/512
`matmul`. It must never be relabelled as fixture compatibility, a weighted
whole-library score, or a protected baseline.

The historical and current-alpha profiles pin different NumPy versions, so keep
them in separate virtual environments. Before reserving the quiet host, create
or select the current-alpha profile from
`benchmarks/requirements-comparison-current.txt` and prove that exact interpreter
with `--python-bin`; do not rely on whichever `python` happens to be on `PATH`:

```powershell
$python = (Resolve-Path '<current-alpha-venv>\Scripts\python.exe').Path
& $python -m pip install -r benchmarks/requirements-comparison-current.txt
node --expose-gc benchmarks/comparison-report.mjs --manifest benchmarks/comparison-cases-current.json --python-bin $python --threads 1 --preflight
```

Only after the A1.4 repair and that read-only preflight pass, a quiet host has been reserved, and a
clean retained archive set has been created, make three separate full reports without
concurrent builds, tests, installers, or unrelated workloads. Keep the same
`--python-bin $python` argument and unchanged archive directory on every report.
The retained runner owns installation and provenance; a bare `comparison-report.mjs`
timing command loads the checkout and cannot satisfy the evaluator. Use the existing
validated root-plus-seven archive set from [release preparation](releasing.md), not an
ad-hoc local package or fabricated provenance record:

```powershell
$archives = (Resolve-Path '<retained-release-directory>').Path
npm run bench:retained -- --release-directory $archives --suite comparison -- --manifest benchmarks/comparison-cases-current.json --python-bin $python --threads 1 --target-ms 150 --rounds 12 --warmup 3 --output "<fresh>/alpha-current-r1.json"
npm run bench:retained -- --release-directory $archives --suite comparison -- --manifest benchmarks/comparison-cases-current.json --python-bin $python --threads 1 --target-ms 150 --rounds 12 --warmup 3 --output "<fresh>/alpha-current-r2.json"
npm run bench:retained -- --release-directory $archives --suite comparison -- --manifest benchmarks/comparison-cases-current.json --python-bin $python --threads 1 --target-ms 150 --rounds 12 --warmup 3 --output "<fresh>/alpha-current-r3.json"
npm run bench:alpha:floor -- --report "<fresh>/alpha-current-r1.json" --report "<fresh>/alpha-current-r2.json" --report "<fresh>/alpha-current-r3.json" --output "<fresh>/alpha-current-verdict.json"
```

The runner selects `requirements-comparison-current.txt` automatically. The
evaluator requires the exact manifest digest, full selection, NumPy included,
fixed-one-thread conditions (including every observed NumPy pool), one clean retained
source/artifact identity, exact host/runtime/methodology agreement, unique completed reports,
all per-run ratios
at or above 80%, and per-run plus aggregate MAD at or below 5%. It also rejects
an aggregate range above 10%, closing the blind spot where a median-of-three MAD
can be zero despite one materially divergent observation. Exit 0 is a local
scorecard pass; exit 1 means at least one floor **or stability** check failed; exit 2 is
malformed or incomparable evidence. Inspect each row's `failures`: `*-within-run-mad`,
`aggregate-mad` or `aggregate-range` makes its speed decision inconclusive, even when a
`*-below-floor` reason is also present. Only stable below-floor rows demonstrate a
measured shortfall. It never creates a release or protected-performance claim.

For the experimental alpha, an absent scorecard, unstable/inconclusive evidence or a stable below-floor result
must be recorded as a limitation rather than converted into a speed claim. The absence does
not block the A3 source-correctness decision, but it does not waive A4's complete valid
archive-bound observations, alpha-memory limits, or A5 application and blind-task verification. Q1/Q2
and the beta performance gates remain open until a controlled measurement packet establishes
their separate evidence.

## Peer and application-workflow diagnostic

The supported `toTypedArray` path now requests an owned `Float64Array` directly
from the backend. The native path copies decoded values once into a JS-owned,
transferable ArrayBuffer; Wasm copies them out of its growable memory. An
external Rust-owned ArrayBuffer was rejected because Node cannot transfer it
with `structuredClone` or a Worker transfer list. The older
`NdArray.toF64Array()` still returns its existing regular-array contract.
For supported Int32 input, the facade creates a separate transferable
`Int32Array` from the owned Float64 backend result; detaching or mutating
either returned typed array does not alter the source NdArray.
Because output conversion is inside the peer operation timing boundary, compare
these results with a matching output-ownership contract. More calibrated calls
per batch can raise sampled RSS even when post-GC retained memory remains
bounded; do not interpret cross-version RSS samples as a fixed-call leak test.

`benchmarks/workflow-diagnostics.mjs` is deliberately separate from the canonical NumPy
report. By default it compares the supported Float64 facade with the exact benchmark-local `numpy-ts`
1.7.0 package and a simple TypedArray implementation for matched operations and the documented
eight-column preprocessing/projection recipe. `numpy-ts` is MIT licensed and has no declared
runtime dependencies; it is pinned only in `benchmarks/package.json` and its lockfile, never in
ndarx's shipped dependency graph. The existing benchmark tree retains advisories through the old
`numjs` comparison dependency; do not run `npm audit fix` as part of a measurement session.

Build and install outside the timing window, reserve the host, then use a fresh output path.
The default `smoke` profile is intentionally small. `full` adds 1M/10M reductions, 512-square
matrix multiplication, 10K/100K inline preprocessing, and the owned-worker recipe. Each inline
workflow call converts JavaScript-owned samples and projection weights before doing numerical
work; the TypedArray reference copies those samples into its owned workspace at the same boundary.
Every worker call includes creation, typed-array cloning, task execution, response, and
termination; it is not a persistent-worker comparison.
The diagnostic and documented worker share a side-effect-free recipe contract for the eight-column
fixture and projection weights, so importing the diagnostic cannot install a second worker-message
handler or silently measure a drifted recipe. The explicit runner-file digest list includes
that recipe contract; it is a provenance aid, not a complete imported-module closure.

```powershell
npm run build
npm run bench:install
npm run bench:workflow -- --output "benchmarks/reports/workflow-<fresh>.json"
npm run bench:workflow -- --profile full --output "benchmarks/reports/workflow-full-<fresh>.json"
```

For an archive-bound peer diagnostic, first validate the complete candidate archive set,
then run the existing retained installer in a separate quiet window from the NumPy scorecard:

```powershell
npm run bench:retained -- --release-directory release-packages --suite workflow -- --profile full --output "benchmarks/reports/workflow-retained-<fresh>.json"
```

For local product work, a complete hosted candidate is not required. Prepare a
separate installed diagnostic consumer using
`examples/preview-consumer/prepare-local.mjs --benchmark-layout` with explicit
root/native archives, then select it without supplying retained provenance:

```powershell
npm run bench:workflow -- --local-package-root <installed-ndarx-root> --case add-100k --case concatenate-2x100k --processes 3 --rounds 6 --output <fresh-report.json>
```

`--local-package-root` is mutually exclusive with the retained root/receipt pair,
requires ndarx-stable in the peer set, and rejects selecting this checkout. It
captures installed JS/native bytes before execution, propagates that identity to
every child and owned worker, and rechecks it after work. Missing, changed or
ambient fallback artifacts fail the attempt. `localInstalledSource` records the
snapshot; `candidateArchiveReference` stays null and claim eligibility stays
false. Local-mode cold/owned-worker wall times include identity checks and must
not be interpreted as the retained mode's differently bounded startup metric.
No thread CLI was added: set and record the same explicit thread environment
for A/B; do not silently inherit a different profile. Use singular `--warmup`
only in the operation runner, plural `--warmups` here.

The retained runner owns `--package-root` and `--release-provenance`; passthrough cannot
override them. For the workflow suite, it also rejects the diagnostic's internal
`--worker` mode. The direct workflow CLI accepts that mode only as a standalone
child-process request, and rejects duplicate singleton source/output options.
Its disposable consumer installs the root and selected platform archives,
and the workflow runner passes the installed root/receipt into every fresh process and
owned worker. Each ndarx adapter requires native tier, a colocated loaded native binary,
and an entry below the installed package root. Untimed fresh-process provenance includes
the entry, manifest, native bytes and an installed compiled-JavaScript inventory digest;
the final parent rechecks those bytes. Timed cold processes and owned workers verify
their installed selector, entry and native path against the parent without rehashing
the full package inside a reported cold/owned task. Warm-process wall time includes
source inspection and must not be interpreted as peer task latency. The report
records the archive manifest and selected archive hashes plus the per-install receipt hash.
Missing or changed receipts and package/backend drift fail the run. A report generated by
directly supplying these two internal paths is still a report-only diagnostic; the report
alone does not authenticate that a release operator retained or approved the archive set.

Each row records an independent Float64 oracle, input hash, original warm durations,
fresh-process cold first-task observations, package-resolution provenance, backend diagnostics,
host/runtime/thread declarations, and sampled RSS. Every warm and cold subprocess must resolve
the identical package/backend provenance or the report fails rather than silently combining rows.
Host load, power/thermal state, and concurrent work remain explicitly `not-observed`; record
those conditions separately before treating a report as a reproducible speed investigation.
At least three fresh Node processes run every peer/case; warmed rounds use a
Williams schedule and keep four-GC/event-loop drains outside timing. Unsupported, incorrect,
unavailable, crashed, early-exiting, nonresponsive, and unsuccessfully terminated workers fail the
run rather than becoming slow or missing rows. An owned worker has a 60-second failure-only guard
covering both its reply and termination; that guard is not a scored timing row. Cold process-wall
time and warmed task time are distinct.
RSS is sampled, not a true peak. Event-loop-delay and stage-attribution need a separately
instrumented diagnostic and must not be inferred from these totals.

Reports are permanently `reportOnly` and ineligible for protected, release, or alpha
observation evaluators, including when run on a retained package; optional report
metadata cannot override those fields. Run `npm run bench:workflow:test` for parser, oracle, worker-failure,
and failed-output lifecycle coverage.

The weekly workflow grants only read access to repository contents and pins
every third-party action to a reviewed commit. Updating an action is therefore
a dependency review, not an implicit move when a tag changes.

### Pyodide with NumPy

`bench:pyodide` selects `ndarx-stable`, `numpy-ts` and `pyodide-numpy` in the same
workflow runner. The [Pyodide distribution](https://pyodide.org/en/stable/) is pinned
in the benchmark dependency tree only. Version 314.0.8 runs CPython 3.14.2
and the real NumPy 2.4.6 wasm32 wheel. This comparison needs no system Python.
The separate native Python scorecard and the default workflow peers are unchanged.

From the repository root, prepare the release build and dependencies outside the
measurement window. Only the preparation step fetches the NumPy wheel from
jsDelivr. It verifies the Pyodide lockfile SHA-256 before writing to
`target/pyodide/`. Each runtime checks the cached bytes and loaded versions.
A missing or corrupt wheel stops the run. For a corrupt file, remove only the
affected cached wheel and repeat preparation.

```powershell
npm run build
npm run bench:install
npm run bench:install:pyodide
npm run bench:pyodide:test
npm run bench:workflow:test
```

Use a quiet host, fresh output names and the same thread settings for all peers.
The following PowerShell example requests one thread. The report records the
environment declarations. It does not measure actual thread counts.

```powershell
$env:RAYON_NUM_THREADS = $env:OMP_NUM_THREADS = $env:MKL_NUM_THREADS = '1'
$env:OPENBLAS_NUM_THREADS = $env:NUMEXPR_NUM_THREADS = '1'
$env:VECLIB_MAXIMUM_THREADS = $env:BLIS_NUM_THREADS = '1'
npm run bench:pyodide -- --warmups 3 --output benchmarks/reports/pyodide-smoke.json
npm run bench:pyodide -- --profile full --warmups 3 --output benchmarks/reports/pyodide-full.json
```

Repeat `--case` to restrict a run, e.g. `--case add-1k --case sum-10m --case preprocess-inline-100k`.
The default three processes each run six balanced rounds. The full profile
also starts a new Worker for *each* owned-worker call, including Pyodide startup
inside that Worker. Use inline cases for a reused runtime. Check
`cases[].peers["ndarx-stable"].runtime.tier` before describing a result as native.

- Add, sum, concatenate and matrix multiplication reuse prepared inputs.
  Each call includes exporting an owned flat typed array or wrapping a scalar.
  These timings include the cost of making the result usable from JS.
- `roundtrip-100k` and `roundtrip-1m` import one JS vector and export it on
  each call without arithmetic. They measure the combined cost of both copies.
- Inline workflows import the eight-column samples and two-column weights
  on every call, standardize columns, multiply and export the selected result.
  Preprocessing exports the full projection before retaining its first row.
  Batch cases return either the full projection or its column means, population
  standard deviations, minima and maxima.
- Pyodide runs one prepared Python callable per timed invocation. The
  [buffer conversions](https://pyodide.org/en/stable/usage/type-conversions.html#buffers)
  copy JS inputs into Wasm and return owned JS outputs. The runner destroys
  Python function proxies after use. For numpy-ts the adapter passes the
  bounded ArrayBuffer span to `frombuffer` and exports via `tobytes()`.
  Earlier reports using `array()` and `tolist()` include extra element conversion
  and cannot be compared directly with this adapter.

#### Float32 and retained native packages

The existing smoke and full profiles remain Float64. For the matched Float32
subset, select the following cases explicitly. Run from the same harness
revision on each target with a fresh output file, the verified root and
seven native archives from one run, the cached Pyodide wheel and the
thread settings above. Use the same command without the `-f32` suffixes
for the corresponding Float64 cases.

```sh
npm run bench:retained -- --release-directory release-packages --suite workflow -- --implementation ndarx-stable --implementation pyodide-numpy --case roundtrip-100k-f32 --case roundtrip-1m-f32 --case add-100k-f32 --case sum-1m-f32 --case sum-10m-f32 --case matmul-256-f32 --case batch-full-inline-1k-f32 --warmups 3 --output benchmarks/reports/retained-f32.json
```

Check the archive digest, target, loaded native binary and every case outcome
before interpreting times. Use separate reports for Windows, Linux and macOS.
These are local diagnostics. A failed rehearsal can supply historical bytes
but cannot establish release acceptance. Native Python runs separately using
the current eight-case Float64 manifest and its own allocation boundaries.

For a historical release, the verifier compares the root manifest with the
checkout. Work in a separate checkout with that exact `package.json`.
Apply only the benchmark harness and its benchmark dependency lock there.
Use `node benchmarks/pyodide-runtime.mjs --prepare` when the root predates
the Pyodide npm aliases. Retain the report's runner hashes and package
provenance. Keep the verifier and the archived manifests unchanged.

To repeat all 25 retained peer cases in one report, replace the case list
above with the following PowerShell argument array. Use a fresh output path.

```powershell
$paired = 'roundtrip-100k','roundtrip-1m','sum-1m','sum-10m','add-100k','matmul-256','batch-full-inline-1k'
$cases = $paired + @($paired | ForEach-Object { "$_-f32" }) + @(
  'concatenate-2x100k','matmul-512','preprocess-inline-100k','add-1k','add-1m',
  'sum-1k','sum-100k','preprocess-inline-1k','preprocess-inline-10k',
  'batch-summary-inline-1k','preprocess-worker-100k'
)
$selection = @($cases | ForEach-Object { '--case'; $_ })
node scripts/benchmark-retained-package.mjs --release-directory release-packages --suite workflow -- --implementation ndarx-stable --implementation pyodide-numpy --warmups 3 --target-ms 75 @selection --output benchmarks/reports/retained-peers.json
```

Float32 operation fixtures use multiples of one eighth and a Float64 reference.
Full projection checks all 2,000 outputs against a compensated reference on
rounded inputs with an absolute plus relative tolerance of 2e-5 each.
Array outputs must own their Float32 storage. Scalar sums cross into JS
as numbers. The stable join contract still accepts only Float64. Keep the
original preprocessing diagnostic's full export on every peer for historical
comparability, even though the worker example now exports only one row.

The CLI prints each completed case's warm time. In the JSON, `warmSummary.medianNs`
is the reciprocal of median throughput, in ns per call. `madPercent` is the
median absolute deviation of throughput relative to its median. Inspect the
raw rounds before interpreting small differences. Each `cold[]` entry comes
from a fresh single-peer Node process. `adapterLoadMs` includes package loading,
provenance and cached wheel verification before fixture setup. Subtract
`rssBeforeAdapterBytes` from `rssAfterAdapterBytes` for sampled RSS growth
during that interval. `processWallMs` also includes Node startup, fixture and
oracle creation, the first task, validation and exit. Warm RSS is shared across
all selected peers. None of these samples measures peak per-library memory.

## Controlled gate and diagnostic slices

The initial gate is a separate manual workflow requiring both `self-hosted` and
`ndarx-benchmark` labels. Schema 2 records CPU/OS/tool/thread declarations; an
actual reviewed power/thermal/background-load profile is still missing. Its
current interface takes at least three comma-separated baseline paths:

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
timing. These checks establish path and record identity; Git tracking and UUIDs
alone do not establish review or measurement independence.

The workflow does not pre-seed `OMP_NUM_THREADS` or the other numeric pool
variables. For a fixed run, `regression.mjs --threads <n>` sets every variable
before loading ndarx; for an inherited run, the runner preserves the host's
values exactly. This avoids exporting the literal word `inherited` to BLAS or
OpenMP libraries that expect an integer.

`.github/workflows/benchmark-gate.yml` builds the candidate on that runner,
generates the diagnostic slice artifact, and invokes
`scripts/run-regression-gate.mjs`. The launcher passes every path as an
opaque argument, so spaces in a path cannot change the command. The regression
runner uses exits 2 for detected evidence failures and 1 for a detected regression.
Its current exit 0 is not sufficient for protected evidence: the gaps below can
mask invalid or unstable measurements. The workflow has no `ubuntu-latest` fallback.
The weekly hosted workflow remains report-only. The initial workflow hardcodes
three samples, a fixed 10% regression threshold, a 5% baseline-MAD
limit, and three required baseline files; changing those values is a reviewed
workflow/policy change, not a dispatch option.

The 2026-09-05 source audit reopened gate completion. `regression.mjs` has no
retained-package mode or observed-closure check; its schema-2 input cannot consume
the retained comparison/Wasm/memory reports. The audit revision accepted negative
throughput and let candidate RSD relax the permitted loss. These numeric gaps are
now repaired by `regression-policy.mjs`: baseline preflight validates every case,
positive throughput/latency, sample count and explicit variability before timing;
new observations preserve raw rounds and distinct RSD/MAD. Within-run RSD and MAD
default to at most 5%, across-baseline MAD defaults to 5%, and the loss threshold
is fixed. The audit examples `[-1,100,100]` and a 99% slowdown with 200% candidate
RSD now fail. `--candidate <saved-report>` evaluates schema-2 diagnostics offline,
without loading numerical dependencies. It cannot be combined with `--gate` or
measurement overrides. Legacy reports without raw rounds cannot enter gate mode.

R5.1-B1–B3 in [`plan.md`](../plan.md) specify the remaining integration and tests:
trusted collection of independent candidate and baseline repetitions, shared
retained-report provenance, memory and per-flavor coverage, and atomic verdict
retention. B4 then accepts controlled-host evidence. The proposed protected policy
requires at most 5% MAD and a hard 90% throughput floor once stability passes;
the local diagnostic and protected offline evaluators implement fixed floors, but
trusted execution and authorized review remain OPEN; explicit required-backend offline
composition is implemented separately from activation.
Do not treat schema-2 checkout
observations as approved beta baselines.

The shared comparison schema now also verifies serialized median throughput,
latency and MAD against the original rounds, complete Williams cycles, and the
actual pinned NumPy runtime/configuration/thread-pool envelope. A valid-looking
summary or matching missing metadata cannot replace those inputs.

`protected-baseline-schema.mjs` now implements a pure, versioned **native-comparison-only**
envelope and evaluator. It verifies original report bytes and SHA-256 references,
the canonical manifest, exact policy and reviewed-host declarations, and at least
three distinct sequential observations per side. Each side must use one retained
build; candidate source/archive identities may differ from the baseline. Raw-round
and across-observation MAD must pass before the fixed 90% ndarx throughput floor
can pass. Reports, realized inputs and competitor versions must remain comparable.
The evaluator always records `acceptanceEstablished: false`: review declarations
are not authentication, and byte validation cannot prove host control, independent
process execution or archive authenticity. The gate still needs a trusted collector,
archive authentication, memory/flavor coverage and B4 baseline acceptance.
Schema-2 diagnostics cannot be converted into this format.

`protected-memory-schema.mjs` defines a separate
`ndarx-protected-native-memory-v1` scope. It consumes original schema-4 memory
reports with byte-bound native and stable-JavaScript identities. Historical reports
without those descriptors remain alpha/diagnostic evidence; never add identities
retroactively. The `workload` reference binds the unchanged complete alpha workload,
measurement policy and growth limits instead of a comparison-case manifest.

The memory policy requires exactly nine sequential observations per side, partitioned
in chronological order into three groups of three fresh processes. Group medians and
their medians define the aggregate; within-group and across-group MAD must each be
at most 5%. These are process-group statistics, not within-run samples: baseline,
sampled peak and final post-GC RSS are different phases of one workload. Reports must
declare distinct installed consumers, but pure validation cannot prove process independence.

There are two memory decision rows: absolute sampled `rssBytes.peak` and absolute
`rssBytes.afterGc`. Every observation must satisfy explicit positive-byte budgets
`maxSampledPeakRssBytes` and `maxAfterGcRssBytes` in the digest-bound policy. There are
no production budget defaults. A baseline over budget is invalid; a stable candidate
over budget or above 110% of its baseline aggregate is a regression. Boundary
decisions use integer arithmetic, not rounded percentage displays. Instability takes
exit-2 precedence. Keep baseline RSS and zero/negative growth as diagnostics, never
ratio denominators; post-GC RSS may exceed the separately sampled peak. Alpha growth
limits remain independently enforced. Retained memory collection is implemented below;
host/review authority remains OPEN and every memory verdict has `acceptanceEstablished: false`.

The shared offline filesystem boundary dispatches three explicit scopes: native
comparison, native memory and the per-flavor Wasm scope documented below.

```bash
npm run bench:protected:evaluate -- --baseline <baseline/envelope.json> --candidate <candidate/envelope.json> --output <fresh-verdict.json>
```

Both inputs must name the same scope and flavor. A pass covers that diagnostic scope
only, not combined performance/memory, other Wasm flavors or trusted acceptance. Failures before a
baseline scope is established carry `scope: null`, not an invented scope.
To explicitly require both native scopes, use:

```bash
npm run bench:protected:evaluate -- --required-native-scopes \
  --baseline-comparison <timing-baseline/envelope.json> \
  --candidate-comparison <timing-candidate/envelope.json> \
  --baseline-memory <memory-baseline/envelope.json> \
  --candidate-memory <memory-candidate/envelope.json> --output <fresh-verdict.json>
```

Combined mode reevaluates all four original evidence trees. Missing/duplicate/mislabelled
scopes fail; invalid evidence takes precedence over regression, which takes precedence
over pass. Candidate source/package/native/archive identities and shared host/thread
conditions must match. Whole JavaScript closures legitimately differ: memory loads the
stable entry point, while comparison also loads experimental exports. Shared file
descriptors and native byte sizes must nevertheless agree. Separately reviewed baseline
revisions and scope-specific review/profile IDs may differ. Declared measurement intervals
cannot overlap across scopes within either the baseline or candidate set, and observation
IDs cannot be reused. Separately reviewed baseline and candidate intervals are not globally ordered.
This is the `ndarx-protected-required-native-scopes-v1` diagnostic verdict, not workflow
authorization, Wasm coverage or release acceptance; it still records `acceptanceEstablished: false`.

To require native timing, native memory and explicit Wasm flavors, use `--required-backends`
with an original policy file and its expected SHA-256. Its exact schema is:

```json
{
  "schemaVersion": 1,
  "id": "native-and-explicit-wasm-v1",
  "scope": "ndarx-protected-required-backends-v1",
  "requiredNativeScopes": ["ndarx-protected-native-comparison-v1", "ndarx-protected-native-memory-v1"],
  "requiredWasmFlavors": ["scalar"]
}
```

The flavor list must be a nonempty subset in canonical `scalar`, `simd`, `relaxed-simd`
order; there are no implicit flavors or production defaults. For this scalar-only policy:

```bash
npm run bench:protected:evaluate -- --required-backends \
  --backend-policy <policy.json> --backend-policy-sha256 <expected-lowercase-sha256> \
  --baseline-comparison <timing-baseline/envelope.json> --candidate-comparison <timing-candidate/envelope.json> \
  --baseline-memory <memory-baseline/envelope.json> --candidate-memory <memory-candidate/envelope.json> \
  --baseline-wasm-scalar <scalar-baseline/envelope.json> --candidate-wasm-scalar <scalar-candidate/envelope.json> \
  --output <fresh-verdict.json>
```

Append matching `--baseline-wasm-simd`, `--candidate-wasm-simd`,
`--baseline-wasm-relaxed-simd` and `--candidate-wasm-relaxed-simd` inputs when those flavors
are required. Missing, extra, duplicate or mislabelled inputs fail. Every original scope
is reevaluated; invalidity overrides regression. Candidate source/package/native/archive,
reviewed host/thread and shared JavaScript bytes must agree. Memory/Wasm stable closures
must match while the comparison closure stays separate. Recorded Node ABI cannot disagree.
Original reports, observation IDs, worker executions and consumer roots cannot be reused
across required scopes; declared observation intervals must be disjoint. Unlike the older
native-only contract, this scope requires absolute comparison consumer/artifact paths.
Policy bytes are bounded, digest-checked and parsed as strict UTF-8 JSON without a BOM,
referenced in the verdict and reread before publication. Keep that file outside dedicated
evidence directories and output/marker/lock paths. A pass covers exactly the declared
flavors, not undeclared coverage or trusted acceptance.

Before collecting a complete required-backend attempt, validate its baseline inputs with:

```bash
npm run bench:protected:preflight -- \
  --baseline-set <dedicated-set/baseline-set.json> \
  --baseline-set-sha256 <expected-lowercase-sha256> --repository <owner/name>
```

The versioned index format is documented in
[`benchmarks/baselines/README.md`](../benchmarks/baselines/README.md). The index binds the
original required-backend policy and exactly one native-comparison, one native-memory and
each explicitly required Wasm-flavor envelope in canonical order. Each envelope owns a
distinct, non-overlapping subdirectory; the complete set directory contains only the
index, policy, envelopes and their referenced files. Links/junctions, extra files or
directories, case-colliding paths, stale markers and malformed UTF-8/BOM are rejected.
The index and each envelope are bounded to 1 MiB; the entire original-byte set, including
metadata and all scopes, is capped at 256 MiB. This is an input-byte budget, not a bound on
JavaScript object memory. All envelope headers and declared totals are checked before any
report payload is loaded. The shared reader checks each expected envelope size/digest on
the same snapshot it will parse, before loading references; later envelope replacement
cannot bypass that aggregate preflight. All original bytes and the inventory are rechecked
after asynchronous reads.

Preflight applies each scope's actual canonical workload, stability and budget rules,
then checks common host/runtime/thread conditions and cross-scope observation UUIDs,
report digests, non-overlapping intervals, installed consumers and worker executions.
It preserves independent baseline builds and review records; those are not candidate
artifact-equality requirements. A returned `revalidate()` rereads the privately pinned
inputs and returns a fresh snapshot: use that result after awaited work, not the older
mutable object. Mutating returned metadata cannot change the original digest pin.

Exit 0 prints `preflight-pass`; invalid input exits 2. No output file, installer, timing
process, lock lease or accepted baseline is created. The expected index digest and
repository must come from a separate authorized review boundary; taking them from the
same untrusted bundle proves only consistency. `acceptanceEstablished` and all review,
workflow and host authority flags remain false. The whole-attempt coordinator is implemented
in `scripts/run-protected-gate.mjs`; authenticated workflow integration remains OPEN. This
read-only preflight command does not replace the legacy gate.

Each envelope owns a dedicated directory containing exactly itself and its declared
references. The CLI rejects links/junctions, special files, missing/extra files,
unfinished markers, invalid UTF-8 and size/digest changes. Bounded descriptor reads
check file identity, and all input bytes are revalidated before publication. The
output must be outside every input evidence directory and fresh; an exclusive output
lock plus atomic non-overwriting publication preserves concurrent writers.
The attempt marker remains until owned staging cleanup succeeds; cleanup failure
retracts only the owned partial verdict and preserves unrelated files.
Exit 0 publishes a comparable pass; exit 1 publishes a stable regression; exit 2
preserves a structured failed-attempt marker for invalid/unstable evidence. Graceful
interruption preserves a failed marker; a hard kill can leave an in-progress marker
and lock. Choose a new output after either failure; do not rewrite the evidence.
`acceptanceEstablished` remains false on every path. This CLI runs no benchmarks
and does not authenticate archives/review or activate the protected workflow.

The native retained collector uses that envelope contract and the existing comparison
producer, rather than a second timing implementation:

```bash
npm run bench:protected:collect -- \
  --baseline-envelope <baseline/envelope.json> \
  --candidate-record <retained/candidate-record.json> \
  --release-directory release-packages \
  --observations-directory <retained/alpha-observations> \
  --output-directory benchmarks/reports/protected/<fresh-attempt> \
  --repository <owner/name> --source-revision <full-lowercase-sha> \
  --run-id <run-id> --run-attempt <attempt> \
  --manifest-sha256 <archive-manifest-sha256> \
  --observations-sha256 <alpha-observation-manifest-sha256>
```

This is a command template, not evidence that a reviewed baseline or hosted candidate
exists. All inputs must be inside the runner checkout, separate from the fresh output;
downloaded evidence should use ignored paths. The checkout must be clean at exactly
the candidate source SHA, and the output must be ignored so collection cannot dirty
that source identity. Run the collector from the checkout containing its implementation;
an absolute script path from another checkout is rejected before input reads or locking.
The retained archive validator also checks that checkout's package manifests.

All eleven options are singleton. Collection fixes three full native/NumPy comparisons
at one thread, 12 rounds, 150 ms and the canonical lifecycle policy. There is no quick,
subset, skip-Python, custom-policy, inherited-thread or Wasm mode. Each fresh consumer
must finish and be removed before the next starts. Original reports go in a dedicated
`candidate/` envelope directory; parent-observed child-process receipts live separately
in `processes/`. The retained runner bounds captured child output and preserves the
original failure if consumer cleanup also fails. A process receipt is not OS-level
start-time attestation or proof of physical-host independence.

The collection takes a shared lock before expensive preflight so cooperating collectors
on the runner account cannot hash archives while another collector is timing. It uses
identity-bound fresh outputs, a 90-minute cooperative cancellation deadline and input
revalidation; the deadline is not an OS-enforced hard wall-clock limit.
Unconfirmed process/consumer cleanup preserves the lock and evidence for inspection;
never remove that lock until the owning processes are verified terminal. A complete
`collection.json` without an in-progress/failed marker is required alongside the verdict.
Failure paths must not retain an owned passing verdict. Exit 0 means a comparable
diagnostic pass, 1 a stable regression, and 2 invalid/interrupted collection. Every
result still has `acceptanceEstablished: false`.

For native memory, use `npm run bench:protected:collect:memory --` with the same eleven
options, a native-memory baseline envelope and a fresh output directory. The memory
profile runs nine unchanged alpha workloads (`memory-check.mjs --json`), not three
snapshots relabelled as repetitions. A reviewed fixed-one-thread policy pins all thread
variables to `1`; inherited mode preserves inherited thread values exactly and rejects
any mismatch with the baseline policy before an installer or benchmark consumer starts.
Both profiles normalize owned Windows environment-key casing, reject conflicting aliases
and effective `NODE_OPTIONS`, and remove forced-Wasm overrides. The alpha candidate
observation profile itself remains fixed-one-thread and is not widened by this command.

`protected-measurement-lease.mjs` owns the identity-bound cooperating-runner lock;
`collect-protected-evidence.mjs` owns cancellation, receipts, input
revalidation and publication lifecycle; fixed policies live in `protected-collection-profiles.mjs`.
Native comparison and memory collectors share the same cooperating-runner lock and await
the retained runner's internal `afterProducer` hook while the installation still exists.
Their shared inspector reads native/JavaScript/provenance files through bounded snapshots,
compares native bytes to metadata from the original validated platform archive, and matches
the comparison or stable closure respectively to the retained candidate sidecar. Release
provenance must contain the exact original root/platform archive references, not merely
self-consistent report declarations. The hook must complete exactly once;
its producer identity and original report bytes must match the post-cleanup receipt/read.
Hook failure or cancellation cannot leave a successful collection. Archive member digests
are metadata only, captured in the same validated parse; no decompressed buffer is kept
through measurement. No hook is exposed as a CLI option.

### One complete required-backend attempt

`npm run bench:protected:attempt --` uses the same candidate identity/path options as
the standalone collector, replacing `--baseline-envelope` with `--baseline-set <path>`
and `--baseline-set-sha256 <digest>`. Its output directory must be fresh, separate
from all inputs, and ignored by the exact clean candidate checkout. The baseline-set
digest must ultimately come from the separate reviewed workflow boundary; accepting a
CLI digest does not authenticate its review.

The coordinator acquires the cooperating-runner lease before expensive preflight,
then collects `comparison`, `memory` and policy-ordered `wasm-<flavor>` directories
sequentially. A policy selecting only SIMD is valid; it never adds omitted flavors,
changes thread/round policies, rebuilds a package or falls back to schema-2 reports.
Nested collectors borrow the exact in-process lease capability; copied objects or a
boolean cannot bypass acquisition, and simultaneous borrowers are rejected.

The whole attempt has a 90-minute cooperative deadline, including preflight and
cleanup, while each child retains its own existing bounds. Output is checked after
each produced observation and before completion against a 256 MiB/1024-entry limit;
each file also retains its bounded producer/read policy. These are evidence limits,
not an OS process-memory quota or a claim that a child cannot temporarily exceed the
whole-attempt budget before its observation finishes.

Each completed scope's exact bytes and file identities are rechecked across later
scopes. Final evaluation rereads original envelopes/reports and uses the existing
required-backend evaluator, not saved per-scope verdicts. A stable regression remains
valid evidence and collection continues to the other required scopes; invalid/noisy
evidence, mutation or cancellation stops the attempt. Success requires `attempt.json`
and `verdict.json` without `attempt.in-progress.json` or `attempt.failed.json`.
Failure preserves original reports/process receipts and retracts only unchanged owned
summary files using the collector's private retraction handle. Replacements remain
untouched. Uncertain process, consumer or summary cleanup preserves the lease; never
remove it without establishing the owning work is terminal and reviewing its evidence.
Every terminal result retains `acceptanceEstablished: false` and false authority flags.
The authenticated workflow replacement and real controlled-host acceptance remain OPEN.

The integration tests exercise actual archive/candidate/alpha-bundle validation,
offline npm installation, installed JavaScript closures, child-process receipts and
consumer cleanup. Their positive full-profile rows and native bytes are explicitly
synthetic. A tiny run of the real comparison producer is also checked: its retained
artifact identity must validate, then the collector must reject its quick/subset/no-NumPy
profile. This verifies the plumbing without treating synthetic data as release timing.
Teardown also preserves dangling replacement lock entries and lock-inspection errors;
an unconfirmed cleanup must not disappear merely because `existsSync` follows a link.

Envelope, candidate-record, alpha-report/manifest and retained-archive reads share
`scripts/bounded-evidence-file.mjs`; selective archive metadata is captured in the
same bounded parse. This is not a claim that every upstream read is race-proof.
Workflow-run authentication, authorized baseline/host review, controlled-host execution,
trusted activation of Wasm collection and required-backend enforcement remain R5.1-B work. These commands
never dispatch a workflow, publish a package or activate the legacy protected workflow.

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

The sidecar points positive- and negative-stride probes to the executable
`layout-diagnostics.mjs` catalog (`stride2` and `reverse2`). These are separate
local Add/copy/matmul fixtures, not generated comparison-manifest cases; the
generated comparison manifest still measures the canonical contiguous fixture only.
Do not promote a neighbor or layout probe
into `comparison-cases.json` without a reviewed workload contract and stable
evidence. A generated slice is always a custom manifest, so its report remains
diagnostic even when the operation and source revision match the canonical
run.

The generator, regression CLI preflight, and cross-platform gate launcher have
focused Node tests:

```bash
npm run bench:diagnostic:test
```

## Local layout and creation/view diagnostics

After building native code and TypeScript, inspect the immutable catalogs before
selecting work. Listing/help load no ndarx runtime and write no reports:

```bash
npm run bench:layout -- --list --operation matmul
npm run bench:views -- --list
npm run bench:layout -- --case matmul-64x64-by-64x64-stride2 --rounds 6 --iterations 2
npm run bench:views -- --case "copy flatten() 100x100 T" --rounds 3 --iterations 10
```

Both npm entry points expose GC. `--package-root <path>` selects an already-built
native package with a colocated current-platform binary, not a sibling-package
fallback. Each measurement invocation must be a fresh process. Both accept a
fresh `--output <path>.json`; otherwise they choose a unique ignored report under
`benchmarks/reports/local/`. They do not require NumPy or competitor dependencies.
Both parsers accept only declared options and reject unknown names (including
inherited object keys), duplicate singleton options and conflicting selections
before runtime loading or output creation.

`layout-cases.mjs` owns the version-1, 90-case `ndarx-layout-fixtures-v1` catalog:
Add/copy at 999/1000/1001, 99999/100000/100001 and 999999/1000000/1000001 elements;
64×64 Add/copy; 63/64/65 square, two rectangular and two batched matmul shapes.
Contiguous, last-axis +2/-2 and last-two-axis transpose views preserve identical
dyadic logical values. Setup checks exact shape, dtype, strides, view ownership
and caller-buffer detachment; untimed pre/post checks compare every output value
and the complete persistent input backing, including unused sentinels. Independent
live allocating outputs must not alias inputs or each other.

The native layout runner defaults to 16 focused cases. `--all` selects all 90;
repeat `--case` for explicit order or filter by repeated `--operation`/`--layout`.
Repeat `--layer stable|experimental|raw` to narrow actual API layers. The supported Add and copy paths cover all catalog layouts.
Matmul accepts dense two-dimensional transpose inputs and both C-contiguous
batch sizes. Stepped products and non-C batches remain experimental/raw only.
Unsupported stable cases are recorded without materialization or fake timing.
Experimental/raw copy share the backend array method and produce one raw row with
an alias declaration; function-identical exports are likewise collapsed. This
does not invent a private raw copy export or broaden the supported API.
Each requested layer must be accounted for exactly once as measured, aliased or
unsupported, using operation-specific rules checked before timing and publication.

Layout timing uses common calls across layers and complete six-round Williams
cycles (`--rounds 6..60`, multiple of six; default six). By default a shared
reference layer calibrates toward `--target-ms 1..1000` (default 10);
`--iterations 1..256` instead fixes calls and excludes that flag. Each sample also fits an
output-payload budget (`--budget-mib 1..64`, default 32). Calibration is bounded
and target misses remain visible. Raw scheduled rounds and median/MAD summaries
are revalidated before publication. Case order itself is not counterbalanced.

The creation/view runner preserves all 29 original labels and numerical operations.
Repeat exact `--case` labels; selections execute in catalog order and prepare only
their selected fixtures. `--rounds` is 1..20, default one. `--iterations` may only
reduce every selected case's original per-round cap; omitting it retains those
caps. Each round is split into batches of at most 4096 calls and 32 MiB of numeric
output payload. The report keeps raw calls/times per batch, complete rounds and
their median/MAD summary. Pre/post checks cover shape, dtype, sampled values and
view/copy ownership; these are not the layout catalog's exhaustive value oracle.

Both JavaScript runners retain only the latest result and clear it before the
shared `comparison-lifecycle.mjs` four GC/event-loop turns. Setup, correctness
checks, source hashing and drains are outside timed intervals. The shared 512 MiB
observed RSS-growth guard covers checkpoints, not process peaks. Output-payload
caps exclude fixture storage, wrappers, pools and allocator overhead; four turns
do not prove native finalizer completion. Results always declare diagnostic-only,
ineligible status, regardless of low MAD or favorable throughput.

`local-diagnostic-runtime.mjs` pins numeric thread environment variables to one
before runtime loading and rejects observed cached package/native modules. It
ignores inherited `GIT_*` overrides when identifying the benchmark checkout. It
captures bounded physical bytes before importing the selected package, compares
them immediately after loading, and rechecks the same source/runtime snapshot
before measured work and after completion. Its inventory is all installed `dist`
JavaScript, the selected native binary, root loader/package and optional build
sidecar, plus explicit authored runner files. It is neither a loaded-only closure
nor a complete runner dependency closure, and cannot authenticate a build, archive,
review or physical host. Source changes fail the attempt rather than silently
relabeling old code with new bytes.

The same helper owns exclusive output staging/markers and hard-link no-overwrite
publication, with ownership rechecked after JSON serialization and before staging.
Successful completion removes owned staging and the in-progress marker.
Caught failures mark the still-owned marker failed and do not publish success;
interruption or unconfirmed cleanup can retain in-progress markers/staging instead.
Replaced or foreign paths are preserved. Use a new output path after failure, and
never treat an unfinished marker as success. These guarantees apply to the JavaScript
JSON runners, not shell redirection of core stdout.

For the matching core-only diagnostic and non-timing validation:

```bash
npm run bench:layout:test
npm run bench:layout:fixtures
npm run bench:layout:catalog
cargo test --locked -p ndarx-core --example layout_matmul
cargo test --locked -p ndarx-core --no-default-features --example layout_matmul
npm run bench:layout:core -- --case matmul-64x64-by-64x64-stride2 --rounds 6 --iterations 2
```

The Node suite uses synthetic clocks/APIs; the compiled-native fixture suite checks
all 90 catalog cases without measuring performance and is skipped under forced
Wasm. `check-layout-catalog.mjs` compiles/lists the core example and compares the
full versioned JSON catalog exactly with JavaScript; it runs no numerical timings.
Core example unit tests run with default and no-default features in CI, which also
runs the exact core/JavaScript catalog parity check.

Core measurement requires a release build and defaults to the same 16-case subset.
It accepts repeated exact `--case`, 1..60 rounds, a 1..1000 ms target or exclusive
fixed iterations up to one million. It caps aggregate requested windows at 120
seconds, fixed logical work at two billion elements/products, and declared
fixture/validation payload at 64 MiB. These are work/payload bounds, not a hard
wall-clock or process-memory guarantee. Every measured operation includes immediate
result destruction; JavaScript's deferred-finalizer lifetime is different, so do
not turn their timing ratio into an isolated FFI-cost claim. Correctness, setup
and warmup perturb shared pools/cache state; no cross-case order balancing or
allocator/RSS/hardware-counter observation is supplied. Rayon is fixed to one when
enabled; optional self-threading matmul backends are not controlled or observed.
No-default features disable Rayon, not CPU SIMD. Core JSON is printed only after
all cases validate; the caller owns safe capture and source/build provenance.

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
contains old native install hooks. Rechecked on 2026-09-23, the isolated tree
still reports 8 known vulnerabilities (5 high and 3 critical), primarily in the
unmaintained `numjs`/`sharp`/`cwise` chain. Treat its inputs as trusted local
benchmark data only; do not use that tree in production code or CI that handles
untrusted packages. Numeric comparisons go through `benchmarks/numjs-numeric.cjs`
so the unused image/sharp entrypoint is never loaded. The root dependency graph
has no high-severity npm finding and is the graph enforced by main CI; that
root audit does not cover this separate benchmark-only tree.

## Running benchmarks

### Focused local development

Use the same validated comparison producer with a smaller case selection:

```bash
npm run bench:local -- --list
npm run bench:local -- --operation add --allocation allocate --dry-run
npm run bench:local -- --operation add --allocation allocate --canaries
npm run bench:local -- --changed --since <commit> --canaries
npm run bench:local -- --operation matmul --mode full --output benchmarks/reports/local/matmul-before.json
npm run bench:local -- --case add/float64/allocate/100K --mode full --package-root "benchmarks/reports/local/baseline package" --python-bin py --python-arg -3.12 --output benchmarks/reports/local/add-100K-before.json
npm run bench:local:compare -- --before benchmarks/reports/local/matmul-before.json --after benchmarks/reports/local/matmul-after.json
```

The local offline comparator selects NumPy 2.5.3 only when the recorded
manifest SHA-256 matches the repository's `comparison-cases-current.json`
with LF or CRLF endings. Other manifests keep the historical 2.2.6 pin.
Reports in a comparison must still have the same exact digest. Never
select the expected version from a report's declared NumPy version or by
opening its recorded path. Both the local comparison and the current-alpha
floor verify the current manifest case count, selected rows in manifest
order, case fields and measured NumPy versions. The floor still requires
the exact checkout digest and all eight cases.
See the [P4.1 replay](developer-preview.md#windows-qualification-1117f57).

**Local matmul backend decision, September 27:** at clean source `5f015d0`,
three separate 12-round fixed-one-thread Windows/Node 22 comparisons used the
same NumPy 2.2.6 OpenBLAS interpreter and identical JavaScript package bytes.
The native addon built with optional `faer-backend` gave stable 256² throughput
of 83.4–84.1% of NumPy versus 69.3–70.5% for portable `matrixmultiply`; at
512² it gave 100.7–101.5% versus 84.5–85.5%. Within-run MAD was below 1% on
these ndarx rows. The full-faer native binary was 446,976 bytes larger; both
local alpha memory checks passed. A small contiguous 63/64/65 and
rectangular/batched screen found no clear regression, but some microsecond
rows had high MAD.
The product default now uses its narrower `faer-matmul` feature: the GEMM
implementation is the same, but decompositions remain on nalgebra. Its local
native binary is 300,544 bytes above the portable baseline. One full
12-round fixed-thread diagnostic of the exact narrowed default measured
83.3% of NumPy at 256² and 101.0% at 512² (stable API, 0.66% and 0.48% MAD).
That run was from a dirty checkout and is not retained-package acceptance.
One full inherited-thread pair favored faer strongly, yet is insufficient for
an across-process stability claim. Reports and package copies are local to this
host under `benchmarks/reports/local/2026-09-27-q4-matmul-v1/` (ignored, not
committed). The earlier matched reports and the later dirty-checkout run are
local diagnostics, not retained archives; NumPy 2.2.6 is not the retained
2.5.3 scorecard. Other-platform packaging, full preservation, and protected
performance acceptance remain open.

`bench:local` never builds implicitly. Build numerical and JS changes before
measuring. It supports exact case IDs, operation families, allocation contracts,
and conservative changed-file selection. Values within one selector are combined;
different selectors intersect. `--canaries` adds allocating add 1M, reduction 1M,
concatenate 2x100K and sort 1K. Unknown production code selects all canonical cases;
docs/tests alone select none. The manifest does not cover every operation, so this
mapping is an investigation aid and does not replace focused correctness tests.
Renames are treated as deletion plus addition so neither source owner is omitted.
Changed-file Git queries are anchored to this benchmark checkout and ignore inherited
`GIT_*` overrides, including directory/worktree/index redirection and Windows key-case
variants. Option parsing accepts only declared flags, not inherited object keys;
repeatable selectors and literal Python launcher arguments retain their order.
`--list` and `--dry-run` load no numerical or Python runtime and write no files.

Use `--package-root <path>` once to measure a complete, already-built ndarx package
snapshot without rebuilding or swapping the current checkout's artifacts. Relative
paths resolve from the caller's working directory and are forwarded as one absolute
argument, including paths with spaces. The manifest, changed-file selection and
benchmark producer remain anchored to this benchmark checkout. The producer still
validates the selected package and rejects a loaded native artifact outside that
root. Listing and dry-running do not load or validate the package, so they also work
with a not-yet-created snapshot path. A copied package is local diagnostic evidence,
not an accepted retained-release baseline; use a fresh output for each measurement.

Quick mode uses 15 ms and the minimum complete Williams counterbalance cycle for
the selected peers; full mode uses 150 ms and at least 12 balanced rounds. For
example, allocating add alone uses six quick rounds and 1.08 seconds of scheduled
timing versus the full canonical report's 149.4 seconds. Process startup, fixture
validation, calibration and GC add wall time; the runner prints actual completion
time. NumPy remains included unless `--skip-python` is explicit. Discovery stops
at the first interpreter that passes the unchanged NumPy/BLAS/thread checks.
`ndarray` and `ndarray-ops` are loaded only when selected cases use that baseline;
allocating-add diagnostics do not require these unused competitor dependencies.

Local and retained-package command launchers use `scripts/run-bounded-command.mjs`
to await completion and stop their owned process tree on timeout, cancellation or
captured-output overflow. On Windows this requires permission to use `taskkill`
against those spawned processes; POSIX commands use a separate process group.
If cleanup cannot be confirmed, retained consumers are preserved and named in
the error. Real child/grandchild cleanup tests are part of `bench:diagnostic:test`.

Default outputs have unique names under `benchmarks/reports/local/`; existing
reports and unfinished attempt markers cannot be overwritten. The offline
comparator requires matching case, host, dependency, thread and timing conditions,
recomputes median/MAD from raw rounds, and reports per-implementation percentage
changes. Exit 1 means a stable ndarx loss above 10%; exit 2 means invalid,
incomparable or unstable ndarx evidence (MAD above 5%). Even exit 0 is a local
single-observation diagnostic. Retained protected baseline acceptance remains R5.1-B.

For a repeated before/after packet, repeat each input flag with an equal group of
3..32 original reports in chronological order within its group. Pairing is by the
supplied index; keep the actual acquisition order visible and alternate fresh
before/after processes during collection when feasible. For example:

```bash
npm run bench:local:compare -- --before benchmarks/reports/local/sum-before-r1.json --after benchmarks/reports/local/sum-after-r1.json --before benchmarks/reports/local/sum-before-r2.json --after benchmarks/reports/local/sum-after-r2.json --before benchmarks/reports/local/sum-before-r3.json --after benchmarks/reports/local/sum-after-r3.json --output benchmarks/reports/local/sum-repeated-verdict.json
```

Repeated mode keeps every original pair verdict and input path/digest, recomputes
per-process medians, MAD and raw ranges, then reports the median of those medians,
within/across-process MAD and the range of process medians. All reports must retain
the same case/host/dependency/thread and complete declared methodology (including
case history, timed fixture/correctness work, and result retention); each side must
also retain one actual native, compiled-JavaScript, package and runtime identity.
An unavailable source revision remains unavailable. Identical report bytes and
duplicate or out-of-order completion timestamps are rejected. Timestamps cannot
prove independent or non-overlapping processes: this remains local, ineligible
diagnostic evidence, never a protected baseline or release acceptance.
The CLI limits each original report to 64 MiB and the complete input packet to
128 MiB, checking the remaining budget before each read. Reads are bounded on
the opened file descriptor, and changed/truncated/growing inputs are rejected;
the size check cannot be bypassed by growing a file after its initial stat.

Both within- and across-process MAD must be at most 5%, and the throughput floor
stays at 90%. An original stable pair loss cannot be averaged into a green packet:
paired stable verdicts disagreeing with the aggregate, or observation ranges
larger than a claimed improvement/regression, produce an inconclusive exit 2.
Stable aggregate losses below 90% produce exit 1; inspect the retained pairs and
ranges even when exit 0 reports no warning. The original single-pair CLI and
`compareLocalReports()` API remain unchanged; `compareLocalReportSets()` provides
the repeated evaluator without launching processes or rerunning measurements.

For a *prospectively named* dispatch stability repair, repeated mode also accepts
`--stability-repair-case <exact-case-id>` (repeat for each affected case). This
is diagnostic only and does not relax the default comparator or reclassify older
reports: every input must postdate the frozen `2026-09-27T08:09:54Z` policy.
Supply exactly three fresh pairs completed in before/after,
after/before, before/after order. Only a named ndarx row whose baseline exceeds
5% within/across-run MAD can receive `stability-repair-pass`: candidate MAD must
be at most 5% within/across runs, candidate-median range at most 10%, every
paired throughput gain strictly above 10%, and the smallest candidate median
at least 110% of the largest baseline median. All controls must be stable and
unchanged; unnamed ndarx rows retain the normal policy. Raw baseline warnings,
all original pair verdicts and a separate `stabilityRepairPolicy` result stay in
the output. Exit 0 from this mode is only a local diagnostic stage result:
correctness, all neighbor and preservation cases, absolute memory, independent
host/process control and retained-package evidence remain separate gates.

Wasm diagnostics also support `--list-cases`, repeatable `--case`, a bounded
`--target-ms` override and `--wasm-flavor scalar|simd|relaxed-simd`:

```bash
npm run bench:wasm:report -- --case add_100K --target-ms 20 --samples 2 --wasm-flavor scalar --out benchmarks/reports/local/add-scalar.md --json benchmarks/reports/local/add-scalar.json
```

Use `--list-cases` for the exact supported IDs. Only selected fixtures are allocated.
Explicit flavors run both native/Wasm workers from one disposable, byte-verified
package copy containing only that flavor; source files and archives are never
renamed or modified. Workers verify selected flavor and build identity before
timing, then capture the complete loaded closure after execution. Missing flavors
or fallback fail; null dirty-build identities remain diagnostic, not fabricated
clean identities. Copied artifacts are checked again and the temporary package is
removed before publishing success; unconfirmed child cleanup preserves it.
If either paired report write fails, both outputs are invalidated with failed markers.
Subsets, custom timing and explicit flavors use separate diagnostic outputs.
Subsets/custom timing cannot satisfy alpha or protected flavor profiles. Explicit
flavors with the default full workload, timing and fixed-one-thread policy can supply
their separate protected offline scope, but never alpha's automatic-flavor profile
or trusted baseline acceptance by themselves.
The default paired Wasm report keeps its full inventory and original timing policy.

### Core allocating-add lifetime diagnostic

```bash
cargo test --locked -p ndarx-core --example add_lifetime
cargo run --locked --release -p ndarx-core --example add_lifetime -- --size 100000 --rounds 6 --target-ms 10 --budget-mib 32
```

`crates/core/examples/add_lifetime.rs` uses the owning Rust add paths, without
the JavaScript facade or adapter. It reports immediate result destruction,
bounded retained-result batches with destruction timed separately, and caller-owned
output as distinct contracts. Defaults cover 1K/100K/1M, six counterbalanced rounds,
10 ms per mode/round and at most 32 MiB of retained result payload (also capped at
256 results). The target is checked between batches, not a process timeout.
Full value, storage-isolation and input-immutability checks precede timing.
JSON is emitted only after every selected size succeeds; debug-assertion builds
are rejected for timing. CI runs its functional tests, not performance measurements.

The pool is warmed and shared within the process. The payload bound excludes input
arrays, metadata, allocator overhead and retained pool capacity. This tool measures
elapsed time, not allocation counts or RSS, and has no protected provenance. The
matched stable/experimental/raw-adapter runner below complements it; do not infer
cross-layer speedups from different lifetime contracts.

For the unwarmed transition cost, opt into a separate bounded sequence:

```bash
cargo run --locked --release -p ndarx-core --example add_lifetime -- --cold-sequence 100000,131072,100000 --batch 41 --budget-mib 64
```

`--cold-sequence` keeps 1..16 ordered stages, including repeated sizes, and requires
`--batch 1..64`. It excludes `--size`, `--rounds` and `--target-ms`; `--batch` alone is
invalid. Cold mode permits `--budget-mib 1..64` (default: 32); each stage's retained
output payload must fit that configured budget. Aggregate distinct input-pair
payload has a separate 64 MiB cap. There is exactly one retained Add burst per stage, no
allocating-add preflight or calibration, and no preallocated output. Typed inputs
remain alive across the complete sequence. Holder allocation/destruction and full
value/shape/storage/input checks are outside both allocation and release windows;
input immutability is checked again after release. Zero-resolution timing windows
fail instead of producing valid-looking zero latency; use a larger batch in a new
process, never warm up or silently retry the same stage.

The separate `ndarx-core-add-cold-sequence` report records original stage order,
`allocationNs`, `releaseNs`, operation counts and payload contracts. Only the first
stage has no prior Add burst; subsequent stages share the resulting pool. Setup and
validation scratch still affect allocator/cache state. Repeat fresh processes in
opposite policy orders and examine each stage; these are not counterbalanced warm
rounds, pristine-cache measurements, allocator counts, RSS or protected evidence.

### Untimed core allocation transitions

```bash
cargo test --locked -p ndarx-core --example pool_transitions
cargo test --locked -p ndarx-core --no-default-features --example pool_transitions
cargo run --locked --release -p ndarx-core --example pool_transitions -- --size 100000 --size 1000000 --size 100000 --cycles 2 --budget-mib 128
cargo run --locked --release -p ndarx-core --example pool_transitions -- --size 1000000 --size 100000 --size 1000000 --cycles 2 --budget-mib 128
```

Run each order in a fresh process. This diagnostic executable alone wraps `System`
with allocation-free atomic counters; the probe itself does not replace production
allocators or modify the pool policy being observed.
It retains one validated input pair per distinct size, does no allocating-add warmup,
and never resets the pool or opens an arena. Each stage preallocates its holder,
counts core add while all outputs remain alive, validates full values, shape, layout,
input immutability and independent storage outside the counter windows, then counts
release separately. JSON appears on stdout only after the entire sequence succeeds.
`cycle` and `position` are zero-based; compare ordered stages, not pooled size averages.

Defaults are 100K/1M/100K, two cycles and 32 MiB output payload per stage (auto batches
41/4/41). Repeated `--size` accepts 1..16 ordered stages, `--cycles` 1..8,
`--budget-mib` 1..256, and optional `--batch` 1..256 must fit every stage exactly.
Automatic batches also stop at 256 outputs. Distinct input pairs have a separate
256 MiB aggregate payload cap. These are not process-memory caps: pool retention,
metadata, holder and full-value-validation scratch are excluded. Rayon is explicitly
initialized with one thread when enabled; no-default builds record zero Rayon threads.
Release builds are recommended; the report records feature/debug settings, not a
protected build identity. There are no elapsed-time or speedup fields.

Raw snapshots and checked deltas distinguish allocation, zeroed allocation,
reallocation, deallocation, successful bytes and failed requests. Requested bytes
include failures; successful reallocations also record the released old layout.
Deallocation/old-layout bytes can originate before the window, so subtracting them
does not establish live or retained memory. Counters cover the entire process and
atomic snapshots are not transactional across concurrent threads. They describe
allocator request-layout traffic, not physical allocation, RSS peaks or pool hits.
Input, holder and validation allocations are excluded from stage deltas but remain
visible in the cumulative snapshots. CI checks behavior, never performance floors.

### Matched native JavaScript add layers

```bash
npm run bench:add:layers -- --size 100000 --rounds 12 --target-ms 20 --budget-mib 32
npm run bench:add:layers -- --size 100000 --gc-mode sync --retention batch
npm run bench:add:layers -- --sequence 100000,1000000,100000 --rounds 12 --target-ms 20 --budget-mib 128
npm run bench:add:layers -- --sequence 1000000,100000,1000000 --rounds 12 --target-ms 20 --budget-mib 128
npm run bench:add:layers -- --allocation preallocate --size 100000 --rounds 12 --target-ms 150 --package-root <preserved-package>
npm run bench:add:layers -- --allocation allocate --retention batch --batch 41 --sequence 100000,131072,100000 --rounds 12 --budget-mib 64 --package-root <preserved-package>
```

`benchmarks/add-layers.mjs` compares stable, experimental and raw-adapter allocating
add, with experimental/raw caller-owned output in a separate group. Defaults are
1K/100K/1M, six rounds, 10 ms calibration target and a 32 MiB payload budget.
By default, allocating layers/retentions use the same raw-calibrated count, capped at 256
outputs and the payload budget. The cap can shorten a sample below its target;
raw iterations/elapsed time remain in the report. The Rust probe repeats complete
batches to its target, so its timing window and immediate-drop mode are not identical
to JavaScript's `latest` retention. Equal budgets do not imply equal retained counts
across sizes or separately calibrated packages.

`--batch 1..256` fixes the retained count across every stage, layer and round. It
requires explicit `--allocation allocate --retention batch`, excludes `--target-ms`,
and fails before runtime loading if any stage exceeds the selected payload budget.
There is no calibration on this path; correctness preflight/postchecks, balanced
round/layer order, GC boundaries and RSS guards still run. This is post-transition
timing, not an unwarmed burst or proof of prompt native release. The schema-2 report
uses a distinct `native-add-layers-fixed-batch-v1` measurement contract, records
`fixedAllocatingIterations` and `targetMs: null`, and describes calibration as absent.
Compare only matching count/contract policies; old automatic reports retain their
existing shape and `native-add-layers-v2` contract.

For Q2 placement diagnosis only, build a separate local native package with the
Cargo feature `benchmark-diagnostics`, then pass `--placement` to
`benchmarks/add-layers.mjs` with that package's `--package-root`. Ordinary
builds do not export the probe and the command fails closed if it is absent.
The report records each stable/experimental retained output's data-pointer
residue modulo 4 KiB and 2 MiB and unsigned pairwise byte distances to the
two inputs. It records no absolute addresses. The native probe locks distinct
backing stores in a consistent order and includes a view's byte offset;
the report policy states the `a,b,output` residue order and the `a-b`,
`a-output`, `b-output` distance order. The distances are exact decimal strings.
Empty arrays are rejected. `bufferPtr` is a *storage identity*, not a data
address, and must not be used as a placement measurement. The probe runs
after the timed interval while outputs are still live, before references are
cleared. All three layers are sampled: experimental and raw share inputs but
their allocated outputs can occupy different addresses. Do not treat a
feature-enabled binary as a release
artifact or these timings as protected speed evidence. Compare only matched
feature-enabled packages and report unfavorable as well as favorable layouts;
geometry is virtual-address association, not proof of cache mechanism.
The September 27 local cap32/cap34 placement screen retained all 18 reports
under `benchmarks/reports/local/2026-09-27-q2-node-placement-v1/`. Cap34
improved some batch-42 pairs but worsened batch-41 stable Add in every pair
and experimental/raw Add by over 10% in at least one; it was not promoted.
These are feature-enabled, local diagnostics, not a current NumPy scorecard.
Allocating correctness checks inspect two independently live results per layer before
and after measurement. Timed bursts retain the requested count, but do not materialize
and validate every timed result; do not claim full-burst JS/N-API validation from this.

`--sequence` accepts 2..16 comma-separated positive sizes, preserving repetitions;
it is mutually exclusive with repeatable, distinct `--size`. Each stage gets fresh
fixtures and validation (plus calibration unless `--batch` fixes the count), but
shares the process pool with earlier stages. Parsing collects at most 17 tokens
before rejecting sequences longer than 16 stages.
The report adds `policy.sizeSequence` (`ordered-size-stages-v1`) and a zero-based
`stageIndex` on each size result. Never merge repeated-size rows or treat their warmed
samples as cold transition latency. Normal `--size` runs retain their prior policy
and result shape. Failures stop the sequence without publishing partial success;
the same RSS-growth guard spans every stage. Use fresh processes for opposite orders.

Schema 2 (`native-add-layers-v2`) matches the canonical `arange` inputs and `zeros`
destination, calling direct `experimental.addInto(a,b,out)` rather than `add(a,b,{out})`.
Experimental and raw layers share the exact input/output objects to remove a physical
fixture confound; stable allocating inputs remain independent. Before every layer's
preallocated correctness check, the entire output is filled with NaN outside timing,
so an earlier layer's correct result cannot conceal a no-op or partial write. Full values,
float64 shape/contiguity, independently live output storage and input immutability are
checked before and after timing. Schema-1 observations used a different API and fixtures;
preserve them but do not treat them as matched schema-2 comparisons.
`--allocation preallocate` skips allocating-add construction, validation, calibration
and samples, and rejects `--retention`; `--allocation allocate` skips preallocated work.
`both` remains the default. Report metadata describes only selected fixtures, with null
preallocated API/validation fields in allocating-only mode. These selectors do not make
setup or validation allocation-free.
`--package-root <directory>` selects an already-built native package, resolved relative
to the caller. Package/loader/native files must stay within its real directory. Reports
fingerprint the native artifact, compiled closure and root loader/manifest, and
separate selected package/runtime/artifact identity from `source.benchmarkCheckout`;
they never attribute a snapshot's code to the runner checkout's revision.
`latest` keeps only the latest wrapper reachable; `batch` retains every output through
the timed batch. Neither implies prompt native destruction. Both contract and layer
orders use complete Williams cycles. GC, setup, holder cleanup and finalizer turns
are outside timing. `drain` performs four GC/event-loop turns between samples;
`sync` performs four synchronous GC calls there. Calibration, size and round boundaries
always drain to avoid accumulating deferred finalizers across an entire run.

RSS checkpoints abort above 512 MiB growth from pre-import RSS. This is a soft observed
guard, not a process peak or hard OS memory limit. GC turns do not prove finalizers
completed; payload bounds exclude input storage, pool capacity and allocator overhead.
Reports record this policy, raw rounds, memory snapshots, runtime/native artifact,
compiled JS closure and runner digest. Outputs are fresh atomic ignored local JSON;
failure markers remain. This native-only probe never grants protected or
NumPy-comparison eligibility and never changes the public API or builds implicitly.

For a core-only placement check:

```bash
cargo run --locked --release -p ndarx-core --example preallocated_layout -- --size 1000 --size 100000 --rounds 12 --target-ms 20
cargo run --locked --release -p ndarx-core --example preallocated_layout -- --layout-set offsets --size 999 --size 1000 --size 1001 --rounds 12 --target-ms 20
cargo run --locked --release -p ndarx-core --example preallocated_layout -- --prepare-size 1000 --size 100000 --rounds 12 --target-ms 20
```

The six fixed left/right/output residues modulo 4096 are `[0,0,0]`, `[0,0,8]`,
`[0,0,32]`, `[0,0,64]`, `[0,0,2048]`, and `[0,2048,0]` in the default `baseline` set.
`--layout-set offsets` selects `[0,0,16]`, `[0,0,24]`, `[8,16,0]`, `[24,8,0]`,
`[8,24,16]`, and `[16,8,24]`, adding shifted inputs and other output-alignment classes.
Both sets retain six cases and the same schedule; never compare unlike sets as if
they were the same workload. Reports include `layoutSet` and `runtimeAvx2Available`;
no-default features disable Rayon, not AVX2. Historical reports missing these fields
remain unchanged; rebuild both sides with the same diagnostic source for new comparisons.
Every logical span is f64-aligned inside a byte-owned allocation with initialized
guard padding. The
checked sole-owner constructor preserves the placement; setup metadata records
capacity, logical offset and address residues, while storage-lock order is a separate
relative permutation. No full pointers are emitted. All 18 arrays remain live for a
size; complete values, non-aliasing, contiguity and padding are checked before warmup,
after warmup and after timing. Setup, validation and destruction are excluded.

`--prepare-size N` optionally constructs all 18 fixtures of the selected layout set,
validates them, performs three Add warmups per layout, validates again and drops every
fixture before measured allocations begin. It does not time or format that size's
report and does not reset allocator/TLS state. `prepareSize: null` means no prelude;
compare matching prelude and measured-size order contracts. This separates setup/drop
history from a preceding timed size, not every possible allocator or CPU effect.
New placement fields retain virtual residues modulo 65536 and 2097152, data-pointer
order, and pairwise absolute byte distances encoded as decimal strings. Data-pointer
order is separate from storage-lock order; these remain virtual, not physical addresses.
Keep complete raw JSON for every fresh process, including unfavorable repetitions.
An interrupted or truncated capture is unusable evidence even if the child exits 0;
preserve that failure and rerun under a fresh observation name with sufficient capture
capacity. Within-run MAD does not replace checking variation across fresh processes.
For policy builds from separate archived source trees, use a distinct Cargo target
directory per tree (`--target-dir <fresh-directory>`). Archived source timestamps can
let a shared target cache reuse the preceding policy's executable even when source
bytes differ. Preserve source and executable hashes, inspect the build result, and
invalidate a reused artifact before measurement; never relabel it as the new policy.

The CLI permits up to four distinct sizes in `1..249999`, 6..60 rounds in multiples
of six, and 1..1000 ms targets. Complete Williams cycles balance positions and
within-round directed pairs. Samples expose operations, elapsed/wall time and
`targetReached` so bounded iteration/batch caps are visible. Build first and run the
resulting executable in fresh, otherwise quiet processes for repetitions. The JSON
is diagnostic-only and printed only after every size passes. Virtual address residues,
relative lock order and timings do not establish physical page placement, CPU affinity,
allocator traffic, RSS, a default-constructor problem, or the cause of a prior addon
regression. A new example executable is not the same artifact as a preserved Node addon.

The 2026-09-27 current-core 100K diagnostic illustrates why a low within-run
MAD alone is insufficient: in eight complete six-round reports (baseline and
offsets sets, with and without 100K preparation), seven case observations
with output/input *virtual* distance of an integer MiB plus 8/16/24 bytes
took 103–114 µs per Add, while the other 41 took 13–20 µs. Changing
preparation moved the same requested-residue case between timing groups by
changing relative distance. All passed correctness and had <=2.53% within-case
MAD. The complete reports are in the ignored local
`benchmarks/reports/local/2026-09-27-q2-placement-v1/` directory. This is
core-only placement association, not proof of a physical-cache mechanism,
Node addon buffer placement, or a pool-policy speedup. Do not filter slow
placements from a candidate comparison.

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

For a localized Vitest observation, select the owning file and one name regex:

```bash
npm run bench -- --filter benchmarks/reduction-parallel.bench.ts --name 'sumAll \(ones, current adaptive kernel\).* 1M elements$' --output benchmarks/reports/local/sum-1M-vitest.json
```

`--name` is a single nonempty JavaScript regular expression passed to Vitest's
`--testNamePattern`; it matches the full suite/benchmark name. An explicit
`--filter` is required so name selection does not load the entire inventory.
File filters remain repeatable. Name filtering does not suppress module-level
setup inside selected files; benchmark fixtures must be allocated lazily to
avoid unrelated work. The exact file/name selectors are recorded in both the
output-attempt metadata and report policy. Empty/all-skipped or non-measured
JSON results fail instead of publishing a successful report. Use a distinct
output path; a named subset is diagnostic evidence, not the complete inventory.
Archived source under `benchmarks/reports/**` is excluded even for a custom filter;
default first-party selection also excludes the legacy alternatives file, while
an explicit alternatives filter remains supported. Discovery tests use the installed
Vitest configuration and actual file globbing, not just CLI parsing.

The in-progress marker names the unique raw output path before the child starts.
On child failure, malformed/empty output, or report-wrapping failure, produced raw
bytes remain untouched and the failed marker retains selectors, exclusions, requested
tier and thread policy (with a null raw path if no raw output was produced). Temporary
raw output is removed only after successful wrapped publication. Cleanup errors after
publication warn and retain the extra raw file; they do not invalidate the completed
report. Before a reused output path begins another attempt, the wrapper copies the exact
previous marker bytes beside the new unique raw path as `.previous-attempt.json`,
without overwriting an existing history file. Thus retrying cannot erase the old failure's
selectors or raw-file location, even when the prior marker is malformed. Prefer fresh
paths for diagnostic attempts and preserve failed/noisy observations.
Parser, invocation, no-op import/help, report-shape and output-lifecycle tests are
included in `bench:diagnostic:test` without running numerical benchmarks.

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

For a release rehearsal, do not hand-select or rename those reports. The
alpha profile is collected atomically from the exact retained archive directory:

```bash
npm run release:observe -- \
  --release-directory release-packages \
  --output-directory candidate-observations \
  --repository owner/ndarx \
  --source-revision <full-lowercase-sha> \
  --run-id <run-id> \
  --run-attempt <attempt>
```

All six options are singleton `--key value` pairs. Repeating any option, with the
same value or a conflicting value, fails before archive access or collection begins.

It creates a fresh `alpha-observations-v1` directory containing a full canonical
NumPy comparison at fixed one thread, the same comparison with inherited thread
settings, four fixed-one-thread native/Wasm pairs, and the native alpha memory
contract. The collector sets every relevant numeric thread variable only for
the fixed children, preserves the original values for the inherited child, and
removes `NDARX_FORCE_WASM` from all four children. It validates each report
against the retained archive manifest before starting the next workload,
rechecks those archive hashes before sealing, and only then atomically seals
`manifest.json`; a failed run leaves a bounded failure marker rather than a
candidate-eligible manifest. The 90-minute workflow bound and the per-child
install/comparison/Wasm/memory limits are failure bounds, not performance
targets.

`memory-check.mjs` also accepts `--json <path>`. It retains the readable
terminal report, but its schema-4 JSON output is committed only after the
workload, allocation-limit recovery check, RSS limits, and provenance/health
envelope all pass. A failed or interrupted attempt cannot leave a current
successful JSON report at that path.
The import-safe `memory-schema.mjs` owns the exact workload, GC/sampling policy,
unchanged alpha limits, integer RSS arithmetic and derived health. Both the
producer and candidate collector use it; package/runtime/backend and the complete
thread-environment mirrors must agree. The final post-GC observation is outside
the sampled-peak window: it may exceed that peak or fall below the baseline.
This single-report validation does not supply protected memory budgets or noise estimates.
The producer also records the one loaded native binary's SHA-256/size using a bounded
physical-file snapshot, plus the loaded JavaScript descriptors used for its stable
closure. Native bytes are hashed before warmup/GC and the read Buffer is not retained
through RSS sampling; Wasm reports record `nativeArtifact: null`. These extra schema-4
fields support the separate protected native-memory scope above, without changing
the alpha workload or qualifying historical reports retroactively.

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

The schema-4 native/Wasm report defaults to four samples with alternating native-first
and Wasm-first worker order, fixed one-thread execution, pre-timing value and
shape checks, a retained result sink, median/MAD reporting, and full host and
artifact provenance. It is a tier diagnostic only. Use
`npm run bench:wasm:report -- --threads inherited --json <distinct-path>` for a
separately named whole-machine observation; do not compare it directly with the
fixed-one-thread report.

Every worker records its complete executed stable-JavaScript inventory, a native byte
descriptor (native only), selected Wasm module/binary descriptors (Wasm only), and its
runtime/environment. The parent adds the owned child-process receipt, validates raw
timing arithmetic and re-reads bounded installed bytes before accepting that worker.
Schema 3 lacks these mandatory fields and is historical evidence, not current input.
Workers honestly record `package-root` mode under a retained parent: only the parent
receives and validates the retained release-provenance record. Alpha still requires
four fixed-one-thread pairs, all default workloads and automatic Wasm selection.
For a localized harness check, `npm run bench:wasm:test` runs only the worker, isolation,
schema, parent and protected-flavor tests; the complete diagnostic suite includes them too.

`ndarx-protected-wasm-flavor-v1` evaluates one explicit scalar/SIMD/relaxed-SIMD flavor
from three original schema-4 reports per side. Each report has four alternating pairs.
Every native and selected-Wasm throughput row independently requires at least 90% of
baseline after 5% within-report and across-report MAD checks; native/Wasm slowdown is
diagnostic only. The original workload, flavor, thread policy, reviewed host and baseline
review and Node engine/ABI must match across reports and baseline/candidate. Byte-bearing native, JavaScript and selected-Wasm identities must be
consistent within each build. Use the offline evaluator's ordinary `--baseline`,
`--candidate`, `--output` interface with these envelopes. A per-flavor pass does not cover
another flavor, and `--required-native-scopes` does not include Wasm. Use the explicit
required-backend policy above to combine scopes. Trusted host/review activation remains
OPEN; synthetic fixtures and offline passes always retain `acceptanceEstablished: false`.

`npm run bench:protected:collect:wasm -- <candidate identity/path arguments>` uses the
same required arguments and shared lifecycle as the native collector above. It resolves
the flavor from the original baseline under the shared measurement lock, fixes three
reports with four alternating pairs, all default workloads/timing and one thread, and
forbids caller timing/flavor overrides. The producer tuple is `--samples 4 --threads 1
--wasm-flavor <reviewed-flavor> --json-only --json <owned-report>`; Wasm does not add
`--expose-gc`. JSON-only requires an explicit fresh destination and forbids `--out`;
no Markdown report or marker is created. Paired diagnostic output remains the default.

Before removing each installed consumer, the hook checks every copied runtime file
against metadata from the same bounded retained-archive parse. That inventory includes
the root loader/package metadata, complete `dist/` files, selected Wasm companions and
the selected platform native binary. Empty auxiliary files are retained; empty source
directories are not runtime artifacts. The already-removed isolated copy is not reopened:
its normalized relative descriptors are rebound to the still-owned retained source.
Source native/JS/Wasm/sidecar/provenance bytes, parent receipt, nested worker intervals and
original JSON must agree before another consumer starts. Every source and isolated root
must be fresh. The retained runner checks its outer temporary directory's original
physical identity across awaited phases and before cleanup; replacement directories
and links are preserved and cannot yield a successful cleanup receipt.
Failure/cancellation follows the shared preserved-marker/lock contract.

The full-profile collector fixtures exercise real files, isolation, offline npm installs,
owned reporting children and cleanup, but use explicitly synthetic raw measurements and
virtual receipt intervals. The test harness separately captures real reporting-child
lifetimes; it never presents them as full numerical execution. These checks do not prove
throughput, controlled-host independence or accepted baselines. `bench:protected:wasm:test` runs focused
collector/composition harness checks; `bench:protected:wasm:integration` runs the offline
installer fixtures separately. Both are included in `bench:diagnostic:test`.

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

Both `comparison-cases.json` and `comparison-cases-current.json` are pinned
to LF in [Git attributes](../.gitattributes). Reports hash the manifest
bytes that Node and Python actually consumed. Before replaying across
operating systems, check `git ls-files --eol -- benchmarks/comparison-cases*.json`
for LF in both the index and checkout. A CRLF archive can pass on its
producing host and fail verification on a clean LF checkout. Keep that
failure and recollect with the committed bytes. Never rewrite a report's
digest to compensate.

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

### Comparison memory and process lifetime

The current `bounded-output-<bytes>-bytes-v3` lifecycle keeps the 128 MiB
default output budget per allocating batch. A4 requires that budget, three
warmup calls, 12 rounds and a 150 ms target. Both languages use the same
iteration cap. The verifier derives each cap from the operation, shape and
allocation contract.

For a multi-case run the coordinator starts one fresh Node process at a
time in manifest order. A single-case invocation runs directly. All Node
peers of a case run together under the original Williams schedule. Each
peer has independent inputs. The coordinator checks each report against the
manifest, loaded native and JavaScript hashes, package provenance and
measurement policy before merging the separate NumPy pass. Only the
coordinator owns the requested output. A failed child leaves a failure
marker with the case ID.

Each process requires `--expose-gc`. It clears the sink and awaits four
GC and event-loop turns before warmup, calibration probes and timed
batches. It also drains between validation steps. For large vectors, input
validation reads native slices of at most one million elements and streams
the independent arange reference in the same order. SHA-256 still covers
every little-endian Float64 byte. Sample indices refer to the full vector.
Setup, validation, hashing, process startup, GC and RSS sampling are
outside the timed regions.

The **512 MiB observed growth limit** applies in each Node process and
to the combined run. RSS checkpoints include setup, input verification,
both sides of allocation batches and finalizer drains. For multiple cases
add the coordinator's largest sample to the largest **absolute** child
sample, then subtract only the coordinator's pre-import RSS. This
conservatively charges parent and child maxima even if they occurred at
different times. For a single case count the process once. Reports must
include the coordinator maximum and one consistent memory record per
selected case, in order. This sampled check can miss transient peaks.
The separate Python pass uses CPython reference deallocation.

The [Release #11 investigation](alpha-candidate-evidence.md#a4-run-49119329329)
records why v2 was replaced. Historical v1 and v2 reports remain readable
for diagnostics. Current candidate and protected gates require v3.
Remeasure both sides before making comparisons across the change.

The report records that lifecycle identifier, exact iteration
cap, thread settings, Node/CPU/runtime provenance, NumPy configuration, source
revision, manifest path/SHA-256 and exact case selection, and dirty-worktree
state. Their shared checkout probe ignores inherited `GIT_*` redirection, requires
Git's physical top level to equal the benchmark source root, and treats a failed
revision/status query as dirty. A successful empty porcelain result with a full
revision is the only checkout-clean result for memory, comparison, native/Wasm
slowdown, and Vitest inventory reports.
Checkout reports name the Git-observed revision, never a stale compiled sidecar's
revision; an unavailable Git revision remains `null` even if that sidecar has a SHA.
Retained-package reports use the artifact sidecar and their separate archive/identity
provenance instead.
The comparison report also records path, SHA-256, size, and modification time for the loaded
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
- the Rust compiler version and host target probed on the collector's `PATH`,
  not the compiler that produced the selected artifact; the single verbose probe
  has a 5-second execution timeout and 64 KiB output limit, with ordinary failures
  reported as unavailable after owned-process cleanup; cancellation or unconfirmed
  cleanup stops collection;
- raw collector-process Rust flag and target-feature declarations (unset is
  `null`, distinct from an empty declaration), explicitly scoped as
  `collector-process-v1`; these do not resolve Cargo configuration or establish
  artifact build flags/features. The legacy compared string fields carry that
  scope too, so old and new automatic reports cannot silently compare as the same
  compiler conditions. Artifact compiler facts require separate artifact-bound
  build evidence; historical reports are not rewritten;
- source revision and worktree state observed at measurement, loaded native and
  JavaScript build identities, and their identity comparison (these fields do
  not themselves recompute the loaded closure);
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

The current comparison exits 2 for missing/malformed files, older schemas,
environment/policy mismatches, missing cases, family mismatches, invalid numeric
values, inconsistent raw-round summaries and candidate instability. It exits 1
for a detected regression. These diagnostic checks do not establish retained-package
provenance, independent observations or authorized baseline/host review; those
protected-integration gaps remain OPEN under R5.1-B.

The proposed beta gate is a per-case 10% maximum regression after the candidate
and baseline pass stability, against separately reviewed controlled-host evidence.
It is a policy target until R5.1-B is implemented and real baselines are accepted.
Cross-library ratios have their own explicit case scope and do not substitute for
regression protection.

These strict comparisons intentionally reject a baseline when a hosted runner's
CPU or OS image changes. Hosted runners are suitable for report-only trend
collection; a protected gate needs a stable, dedicated runner or an equally
controlled benchmark host.

## Establishing or refreshing a baseline

Baseline refresh is a reviewed operation, not an automatic reaction to a red
performance check.

The commands below describe legacy schema-2 diagnostic capture only. Protected
baseline acceptance must follow R5.1-B4 using the completed retained-report gate;
do not approve these legacy snapshots as a shortcut.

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

   The save path excludes untracked `benchmarks/baselines/*.json` output from
   its checkout-status probe so its own report does not taint attribution.
   Other changes, including edits or staging of tracked baseline JSON and
   documentation, remain dirty. Both save and comparison reject redirected
   Git state and index flags that can conceal tracked edits; a source revision
   alone is not proof of clean-source measurements.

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

The report-only workflow inventory includes four `batch-{full,summary}-{inline,worker}-1k`
cases. They use the same eight-column normalization/projection input and weights
across ndarx, numpy-ts and TypedArray. Full returns every projected value; summary
returns four per-output statistics and the package adapters never export the
whole projected matrix for it. The owned-worker variants include fresh worker
startup, not the batch application's persistent queue/cancellation policy.
Correctness tests check every value from all three adapters. Timing these new
cases remains subject to the same A/A/noise/provenance rules; fixture support
alone is not a current speed result.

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
