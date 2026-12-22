# Benchmarking and performance evidence

Use [dependency setup](#dependency-setup) and [focused local development](#focused-local-development)
to measure a change. For worker comparisons, follow [worker validation](worker-validation.md).
Check the [measurement rules](../plan.md#establish-where-ndarx-earns-a-place-in-node)
before repeating a run or publishing a ratio.

| Question | Reference |
| --- | --- |
| When does native beat a JS loop including startup? | [Small and large calibration, RSS and crossover](developer-fit-beta.md#reproduce-the-calibration-comparison) |
| Which package, backend and environment ran? | [Artifact provenance](#artifact-provenance-and-retained-package-execution) |
| How do I compare Node applications or Pyodide? | [Workflow diagnostics](#peer-and-application-workflow-diagnostic) |
| Which current local comparisons passed their own controls? | [Paired Node diagnostic](#paired-node-diagnostic) |
| Which NumPy comparison applies? | [Current-alpha scorecard](#current-alpha-scorecard) and [comparison contract](#operation-aligned-comparison-contract) |
| How do I check memory and timing separately? | [Process lifetime](#comparison-memory-and-process-lifetime) and [layout diagnostics](#local-layout-and-creationview-diagnostics) |
| Can a result support a speed claim? | [Enforcement status](#current-enforcement-status) and [interpretation](#interpreting-results) |

The [performance backlog](performance-catch-up-plan.md) and
[historical comparisons](speed-claim-plan.md) retain earlier decisions.
Dated measurements apply only to their recorded machines and revisions.

## Projector streams

Compile with `npm run recipes -- project`. Run each case in a fresh process
on Node 22 and 24, substituting `wasm` for `native` to check the fallback.

```sh
node --expose-gc benchmarks/p0/projector-retention.mjs native
node benchmarks/p0/projector-stream.mjs native recipe dense
node benchmarks/p0/projector-stream.mjs native grow dense
node benchmarks/p0/projector-stream.mjs native scoped dense
```

Use `dense` for the varying four-channel summary32 packet and `normal`
for the same 4,096 rows with three channels constant. The latter exercises
extra constant-energy checks. Compare the actual recipe, the previous
grow-only strategy and scoped Float32. Only the first two support the
stress cases here. Use `large` for 1,048,576 rows and `mixed` for a large
frame followed by three small ones. Each mixed timing covers four calls.
The timed jobs check results outside the timer. Peak RSS includes startup
and inputs. Forced collections belong only in the separate retention test.

[Windows x64 results](perf-artifacts/projector-stream-dec22.jsonl), Node
22.22.3 and 24.15.0, 22 December. All 72 recovery checkpoints across 24
processes returned within 1 KiB of baseline after eight small frames,
including after 16 consecutive large frames. At seven frames the extra
31.875 MiB was still available for reuse. A separate weak-reference check
of the previous projector on Node 22 found it collectible after ten event
loop turns with forced GC, with and without optimization. The earlier
scope-exit observation alone does not establish a leak.

Dense 4,096-row packet, median of three processes, 2,048 samples each.
Cells show median / p95 in microseconds.

| Node and backend | Grow only | Recipe | Scoped Float32 |
|---|---:|---:|---:|
| 22 native | 25.0 / 40.0 | 24.6 / 38.4 | 177.2 / 306.9 |
| 22 Wasm | 25.6 / 42.3 | 24.9 / 39.9 | 111.9 / 226.1 |
| 24 native | 20.7 / 29.5 | 21.5 / 32.5 | 150.5 / 249.0 |
| 24 Wasm | 22.1 / 34.1 | 22.3 / 34.3 | 104.2 / 207.5 |

With three constant channels, recipe medians were 86–92 µs. Across six
processes per strategy, large and mixed medians stayed within 3% of grow
only and p95 within 4%. Median peak RSS differed by less than 1 MiB.
The improvement is in retained storage after a burst. In a follow-up
alternating the actual old and new helpers in 64 blocks of 128 calls each,
dense medians differed by at most 0.2 µs and p95 changed by −1.1 to +2.0 µs.
Small changes in tail latency remain uncertain on this host.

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

## Transfer study preflight

Use a disposable installed native package with the matching binding beside
the JavaScript entry, as prepared for the local workflow diagnostic. Set
`$PackageA` to its absolute `node_modules/ndarx` directory. From the checkout
with locked root dependencies installed, run these PowerShell commands.

```powershell
npm run bench:install
npm run --silent bench:transfer:preflight -- --local-package-root $PackageA
```

Save stdout to a fresh private JSON file on success. It includes absolute
paths, source hashes and maximum absolute errors. The [study protocol](node-array-study.md)
defines the comparison. Use `npm run bench:workflow:test` after building the
checkout to exercise the historical diagnostics and the study tests.

The [study runner](../benchmarks/transfer-study.mjs) keeps projection weights
resident. The `resident` call also starts with resident observations.
`import` loads the request inside the call. Both return a runtime matrix
that the caller must release after inspection. `complete` also exports an
owned Float64Array before returning. Only the untimed preflight supplies
the extra inspection callback. Keep it out of timed calls. These results
do not count toward release observation or speed gates.

## Transfer lifetime experiment

Run this [memory diagnostic](../benchmarks/transfer-lifetime.mjs) separately
from any timing campaign. Use the installed native package described above
and a fresh private directory. Allow several GiB of free memory. The burst
intentionally accumulates 108 calls in one turn.

```powershell
npm run bench:transfer:lifetime -- --local-package-root $PackageA --output $FreshDirectory
```

The driver launches 30 sequential Node processes. It reverses the order
of the 15 boundary and scheduling combinations on the second pass. All
use the same 100K-row fixture, weights, 108 full projections, output
oracle and request-preservation checks. Each process runs one schedule.

| Policy | Between requests |
| --- | --- |
| `burst` | Stay in the same synchronous call stack |
| `microtask` | Await a resolved Promise after each request |
| `turn-36`, `turn-12`, `turn-1` | Await a Node immediate every 36, 12 or 1 requests |

A pending immediate must remain pending through both single-turn policies
and must run during each multiple-turn policy. The parent checks the
installed artifact, source identities and numerical hashes. The child
records memory before the workload and after every 12 calls, before any
scheduled yield. The main outcome is the process high-water RSS through
call 108, including setup. The final RSS sample follows three additional
turns after closing the projection runner. No collection is forced.

Review `plan.json`, `processes.jsonl` and `summary.json` together. Incomplete
runs are unusable. Report both peaks per cell and the endpoint RSS after
draining. These observations concern memory lifetime. They do not measure
latency or throughput, establish production limits, or use a timing retry.
See [the original investigation](transfer-variability.md) for the motivation.

## Scheduling throughput and memory

The [throughput protocol](transfer-throughput.md) pairs peak RSS with
processing rate for the complete 100K-row case. It uses the installed
native package path described above. Use separate fresh directories for
each command and keep the raw files private. Run the preflight first.

```powershell
npm run bench:transfer:throughput -- preflight --local-package-root $PackageA --output $PreflightDirectory
npm run bench:transfer:throughput -- campaign --local-package-root $PackageA --output $CampaignDirectory
```

Check that the first `report.json` says `checked` before proceeding. It
exercises all schedules without recording throughput. The campaign
monitors host load for up to three minutes per phase and requires three
consecutive five-second readings below 15%. Leave the machine idle. It
starts a 16-process control and, only on success and renewed quiet,
a 50-process exploratory pilot. Keep the older transfer run separate.

Read the status and phase list even after a successful command exit.
`host-busy` means a phase never launched. `inconclusive` means a completed
phase failed stability or matching checks. `invalid` records an error.
Compare `plan.json` identities across directories, including the input,
output, package, binding and source digests. Preserve all JSONL files.
Each measured record holds 108 processing durations in nanoseconds,
checked wall time, RSS in bytes, and host CPU utilization over the child
lifetime. Recompute a complete phase with `analyze(phase, rows)` from
[the driver](../benchmarks/transfer-throughput.mjs) in launch order.
Only the pilot may produce paired throughput and memory ratios.

The first Windows preflight on 15 December 2026 passed 600 checked
requests across five processes on Node 22.22.3 and the installed native
`493d30f` package. The subsequent readiness check recorded 36 busy
fractions ranging from 25.78% to 64.76%. Neither timing phase launched.
The private local bundle `target/transfer-throughput-01.zip` contains
the plans, source snapshot, tests, preflight and host readings. Run
`python -B verify.py` from its extracted root to recheck the receipts.

### Scheduling pilot on 15 December 2026

After two more busy readiness windows, campaign 4 qualified on the same
Windows installation. Control CPU readings were 14.60%, 13.57% and 14.15%.
All 16 control processes passed, including the paired ratio checks.
Pilot readiness readings were 13.42%, 13.60% and 13.14%. All 50 pilot
processes completed. The 5% relative MAD and 10% relative range limits
were unchanged.

| Schedule | Median process peak RSS (MiB) | Relative range of process medians | Timing |
| --- | ---: | ---: | --- |
| Synchronous burst | 2,239.0 | 12.57% | Noisy |
| Resolved Promise per request | 2,238.9 | 10.22% | Noisy |
| Immediate every 36 | 820.1 | 10.85% | Noisy |
| Immediate every 12 | 339.8 | 6.75% | Stable |
| Immediate every request | 316.1 | 10.76% | Noisy |

The burst reference failed, so the throughput trade-off is inconclusive.
Host CPU use during pilot processes reached 66.0%, including the child.
This observation cannot establish the cause of the variation. No samples
were dropped. The private archive `target/transfer-schedule-results.zip`
contains all three readiness attempts, raw durations, memory samples,
source snapshots and an independent `verify.py` for the extracted bundle.

## Isolated transfer timing

Follow the [frozen pilot protocol](node-array-study.md#timing-pilot-protocol).
Set `$PackageA` as in the preflight and choose a new private output directory
whose parent exists. The driver refuses to reuse a directory. The command
starts the peer pilot automatically only after a stable control and another
quiet window. Never run concurrent builds or tests during collection.

```powershell
npm run bench:transfer:timing -- --local-package-root $PackageA --output $FreshDirectory
```

Review `report.json` even after a zero exit. A completed diagnostic can be
`inconclusive` or `host-busy`. Check which phases ran. An invalid run records
an error and exits unsuccessfully. Each phase plan includes the schedule,
environment and idle readings. Each JSONL line records one checked process,
with raw warmup and measured durations in nanoseconds. The preflight fixes
the output hashes for the children. Keep the plans, report, raw lines,
preflight and matching runner sources together. Paths may be private.
Use `analyze(phase, records)` from [the driver](../benchmarks/transfer-timing.mjs)
to recalculate a complete phase from its JSONL in launch order.

### First transfer control, 15 December 2026

Windows x64, Node 22.22.3, installed native `493d30f`, same package for A
and B. The starting CPU readings were 24.6%, 30.3% and 37.8%. All 36
processes matched the installed binary and full projection hashes.
An independent calculation checked 432 warmups and 3,456 measured calls.

| Boundary | Processes outside limits, A / B (six each) | Range of process medians divided by median, A / B |
| --- | ---: | ---: |
| Resident | 4 / 2 | 18.22% / 15.01% |
| Import | 3 / 2 | 12.21% / 11.21% |
| Complete | 2 / 2 | 10.87% / 7.09% |

**Inconclusive.** The paired ratios stayed inside the control band, but
five of six groups exceeded the 10% range limit across processes. No peer
timings or empirical sample size were produced. Both later idle windows
exceeded 60% CPU throughout. This does not establish the cause of the
earlier variation. One retry remains after an observed change. For this
host look for three consecutive five-second readings below 15% to document
a substantially quieter window before invoking the unchanged driver.

The [precision calculation](node-array-study.md#planning-precision) would
require 12, 24, 48 or 84 independent blocks for hypothetical log contrast
SDs of 0.05, 0.10, 0.15 or 0.20 respectively. Each block costs six fresh
processes. These scenarios assume independent blocks. Do not infer peer
variability from the same-library control or treat rounds as replicates.

The [variability investigation](transfer-variability.md) separates the
three-call cycle, shared late slowdown and delayed memory reclamation.

## Peer and application-workflow diagnostic

The supported `toTypedArray` path now requests an owned `Float64Array` directly
from the backend. The native path copies decoded values once into a JS-owned,
transferable ArrayBuffer; Wasm copies them out of its growable memory. An
external Rust-owned ArrayBuffer was rejected because Node cannot transfer it
with `structuredClone` or a Worker transfer list. The older
`NdArray.toF64Array()` still returns its existing regular-array contract.
Supported Int32 readback now creates a separate transferable `Int32Array`
without Float64 staging. Detaching or mutating the returned buffer leaves
the source unchanged.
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
  Historical preprocessing exports the full projection before retaining
  its first row. The conditioned cases slice the first row before export.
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

The development CLI prints each completed case's warm time and a stability
label for each measured implementation. In the JSON, `warmSummary.medianNs`
is the reciprocal of median throughput, in ns per call. `madPercent` is the
median absolute deviation of throughput relative to its median.

Use `warmStability.perProcess` and `warmStability.acrossProcesses` to check
latency variation. The latter uses one median per launch. Both report
`medianMs`, `madPercent` and `rangePercent` from milliseconds per call.
Every launch and the set of medians must stay within 5% MAD and 10% range.
The status is `noisy` if any check fails and `insufficient` for fewer than
three rounds per launch. The latter takes precedence for short smoke runs.
Require `stable` on both sides of a matched comparison and inspect the raw
rounds. This checks repeatability only. It grants no release or speed claim.
Older reports lack this field. See the [replay procedure](implementation/06-performance.md#m3-interpret-decide-and-preserve-the-result).

Each `cold[]` entry comes
from a fresh single-peer Node process. `adapterLoadMs` includes package loading,
provenance and cached wheel verification before fixture setup. Subtract
`rssBeforeAdapterBytes` from `rssAfterAdapterBytes` for sampled RSS growth
during that interval. `processWallMs` also includes Node startup, fixture and
oracle creation, the first task, validation and exit. Warm RSS is shared across
all selected peers. None of these samples measures peak per-library memory.

## Installed preprocessing memory

On 16 December 2026, a local Windows x64 development install passed the
27 historical preflight combinations. The current workload adds column
conditioning to each implementation. Select it explicitly with
`conditioned-preprocess-{inline,worker}-100k` or
`conditioned-batch-{full,summary}-{inline,worker}-1k`, expanding each pair
of braces to a single choice. Historical profiles retain their original
cases. The new cases use Float64, eight features and two projected columns.
Float32 requires a separate contiguous statistics copy in the application.
These results do not measure that path.

Use the pinned benchmark dependencies and a fresh offline installation.
Run this separately from timing. Keep the normal service installation
separate from this diagnostic layout with its colocated native binary.

```powershell
$destination = "target/worker-memory-$([guid]::NewGuid())"
node examples/preview-consumer/prepare-local.mjs --pack --benchmark-layout --destination $destination
$package = (Resolve-Path "$destination/consumer/node_modules/ndarx").Path
foreach ($key in 'RAYON_NUM_THREADS','OMP_NUM_THREADS','MKL_NUM_THREADS','OPENBLAS_NUM_THREADS','NUMEXPR_NUM_THREADS','VECLIB_MAXIMUM_THREADS','BLIS_NUM_THREADS') {
  Set-Item -Path "Env:$key" -Value '1'
}
node benchmarks/workflow-memory.mjs $package > "$env:TEMP/ndarx-memory-$([guid]::NewGuid()).json"
```

Node 22.22.3, native ndarx, numpy-ts 1.7.0 and plain Float64Array loops.
The [collector](../benchmarks/workflow-memory.mjs) rotates peer order across
three fresh processes per cell, with one request per process and ordinary
GC. All 54 results passed the independent oracle and input checks.
Median peak process RSS in MiB, measured through result delivery and
worker shutdown, includes startup, adapter loading, source verification,
fixture setup and the reference calculation in the parent of each worker.
It excludes final output grading. It cannot isolate library allocations.

| Request | Execution | ndarx | numpy-ts | TypedArrays |
| --- | --- | ---: | ---: | ---: |
| 100K rows, means and first projected row | Inline | 85.2 | 97.2 | 56.9 |
| Same | Fresh worker | 109.1 | 145.2 | 82.0 |
| 1K rows, full projection | Inline | 49.5 | 64.8 | 43.5 |
| Same | Fresh worker | 72.3 | 104.9 | 64.5 |
| 1K rows, four summary vectors | Inline | 49.9 | 64.9 | 43.9 |
| Same | Fresh worker | 72.4 | 105.0 | 64.9 |

### Four-way memory comparison on 18 December

Append `--with-pyodide` to the memory command above after preparing the
cached wheel. The default schedule still uses three peers. The four-way
schedule rotates launch order over four rounds per case. Each observation
uses a fresh process and ordinary GC. All 96 observations passed the
independent output and input-integrity checks.

Windows x64, Node 22.22.3, native development binary `f655a949` in
the local diagnostic install, numpy-ts 1.7.0 and Pyodide 314.0.8 with
NumPy 2.4.6. Median peak process RSS in MiB includes setup and verification
of the installed sources. The fresh-worker cases load the adapter in
both the parent and worker. This is especially expensive for Pyodide.
These results do not measure a persistent worker or library-only memory.

| Float64 request | Execution | TypedArrays | ndarx | numpy-ts | Pyodide |
| --- | --- | ---: | ---: | ---: | ---: |
| 100K rows, means and first projected row | Inline | 56.4 | 85.5 | 96.1 | 205.5 |
| Same | Fresh worker | 82.0 | 112.2 | 146.6 | 316.0 |
| 1K rows, full projection | Inline | 42.1 | 49.1 | 64.4 | 188.5 |
| Same | Fresh worker | 64.4 | 73.2 | 105.5 | 291.4 |
| 1K rows, four summary vectors | Inline | 42.4 | 49.0 | 64.2 | 188.5 |
| Same | Fresh worker | 64.9 | 73.1 | 105.8 | 289.8 |

The Pyodide adapter conditions the private JS snapshot before import.
NumPy returns just the requested values in one Python call. Historical
cases retain their old export boundary. Raw results are in
`target/peer-1218/memory.json`.

### Where the copies occur

All four inline paths make one private input copy for in-place
conditioning. A fresh worker uses the structured clone instead. A
constructor probe on the installed one-shot ndarx recipe counted one
additional 6,400,000-byte Float64Array copy before the change and zero
afterward. The 100K-row result hashes matched. This measures the removed
copy directly. It does not predict an equivalent reduction in peak RSS.

The three package adapters additionally import the samples and 128 bytes of
weights on every call. The TypedArray loop reads the weights in JS.
For 100K rows the packages export 64 bytes of standardized means and
16 bytes of scores after slicing. The historical score export alone was
1,600,000 bytes. For 1K rows the packages export one 16,000-byte full
projection or four 16-byte summaries. All peers return owned buffers.
Fresh worker replies also clone the result. These are application-visible
transfers, excluding runtime scratch and any internal layout conversions.
The full projection is still computed in summary mode. The smaller result
did not produce a lower median process peak in this small workload.

The [persistent example](../examples/batch-preprocessing/README.md) uses
a different service boundary. On an ordinary install from the same local
archives it returned 16,000 bytes, rejected a constant input, then returned
64 and 16,000 bytes on generation one. Keep this recovery result separate
from fresh-worker memory.

### Timing control on 16 December

The [operation control](implementation/06-performance.md#m2-run-one-bounded-current-measurement-campaign)
ran twice on the same native installation after CPU samples of 19%, 33%
and 29%. Of 22 measurement series per run, 11 and 14 respectively met
both the 5% MAD and 10% range limits. The comparator exited zero, yet
unchanged ndarx Add100K throughput differed by 18.09%. The later readiness
window read 100% three times. No retry or comparative workflow timing ran.
End-to-end latency, startup costs and relative speed remain unresolved.

Local records in `target/useful-1216/` include `bench/local-consumer.json`,
`service/local-consumer.json`, `base.json`, `service-check.json`,
`copy-probe.mjs`, `copy-before.json`, `copy-after.json`, `memory.json`,
`aa-1.json`, `aa-2.json`, `aa-screen.json` and both readiness windows.
The installed native binary SHA-256 was
`1e1de70b0cfa97a093350683f4023f4c6b01c2f839bad06f0aeaf63dec9efe94`.
The checkout had local changes and no verified release identity.

### Operation timing retry on 18 December

Windows x64, Node 22.22.3. CPU busy percentages in three consecutive
five-second samples were 15.4, 39.4 and 37.5 in the first window and
11.9, 12.5 and 13.6 in the second. After the quieter window, repeat
the December 16 control on the same installed binary (`1e1de70b`).
Keep these two reports separate from the newer four-way memory build.

All numerical checks passed. Only 7 and 10 of 22 series met both the
5% MAD and 10% range limits, with six passing in both processes.
The ndarx 1M addition ranges were 23.7% and 20.0%. The comparator
exited 2. This exhausts the operation retry. Stop workflow timing
for this campaign. No speed ranking follows from these observations.
The separate transfer study ran only its untimed preflight.
Local files under `target/peer-1218/` include both windows,
`aa-1.json`, `aa-2.json`, `aa-screen.json`, `verdict.json` and
`transfer-preflight.json`.

## Paired Node diagnostic

The P0 study asks which implementation to investigate for **typical warm
request latency**. Keep the exhausted operation campaign above closed.
Its raw stability rules and the transfer, release and speed-claim gates
are unchanged. These local observations cannot certify any of them.

Use a release-mode native checkout with built JS and a fresh output
directory per run. The parent benchmark install supplies the verified
Pyodide loader and wheel. The private P0 lock isolates newer peer versions.

```powershell
npm run bench:install
npm run bench:install:pyodide
npm ci --prefix benchmarks/p0 --ignore-scripts
node --test benchmarks/p0/run.test.mjs
# In a dedicated Windows shell on the measured host, pin it and its children
# to logical CPU 4. Choose an available CPU on other hosts.
(Get-Process -Id $PID).ProcessorAffinity = 16
node benchmarks/p0/run.mjs target/paired-latency latency
node benchmarks/p0/report.mjs target/paired-latency
node benchmarks/p0/run.mjs target/paired-indexed latency indexed
node benchmarks/p0/report.mjs target/paired-indexed
node benchmarks/p0/run.mjs target/paired-throughput throughput
node benchmarks/p0/report.mjs target/paired-throughput
```

Each case starts with two fresh processes running the same native binary.
Each subsequent pair uses a fresh native process and a separate peer.
Reverse launch order on the second trial. Request one thread, keep ordinary
GC and only run one side at a time. After two 150 ms warmup slots per side,
alternate ABBA and BAAB for 16 blocks. Each slot lasts at least 60 ms.
Every call includes one event-loop turn for cleanup. Verify the first and
last result of each run sequence against the independent fixture and check
input fingerprints after each slot. Setup, checks and IPC are outside timing.

- **Throughput** uses elapsed time per completed request in each slot,
  including stalls. Use the third and fourteenth sorted block ratios.
- **Latency** takes the median of at least seven individual calls per slot.
  Use the fourth and thirteenth sorted block ratios. Keep every call and
  inspect pooled p50, p95, maximum and count per side and trial separately.
  The typical-call screen does not establish tail or throughput stability.
- For each block divide the geometric mean of the two peer slot times by
  that of the two native slots. A ratio above one favors ndarx. Require the
  control interval inside 0.90–1.10 on **both** launches or skip all peers
  for that case. Require both peer intervals wholly above 1.10 or wholly
  below 0.90 for a direction. Otherwise report inconclusive. These are
  descriptive repeatability screens, without an assumption of independent
  samples or a statistical confidence guarantee.

The runner writes one file per completed pair. A successful exit can include
blocked cases. The report recomputes decisions and checks metadata across
the files supplied. It rejects missing controls, missing peers after
a passing control and unexpected pairs. Raw files include setup and sampled RSS for diagnosis only.
Use dedicated processes for startup and peak memory comparisons.

### Local observations on 18 December

Windows x64, Core Ultra 5 245KF, Node 22.22.3, native binary `f07641b4`,
JS entry `8a9b504b`. The throughput pilot in `target/p0-pairs/` blocked
sum, matrix multiplication and preprocessing. For example, one sum slot
averaged 694 µs per call beside a 159 µs slot on the identical build.
Addition passed. For one million values the two median peer/native time
ratios were 0.60 and 0.62 for an indexed JS loop, 1.49 and 1.47 for
numpy-ts, 1.59 and 1.46 for Pyodide. These include JS output allocation
and readback. The pilot predates the explicit metric field.

The subsequent latency study in `target/p0-latency/` passed all four
same-build controls. The table shows both trial medians of the paired
peer/native latency ratios. Each operation used prepared Float64 inputs
and returned a new JS result. Preprocessing includes input validation,
private copy, conditioning, standardization, projection of eight features
to two scores, and delivery of eight means and the first score row.

| Peer | Sum 1M | Multiply 256² | Preprocess 100K | Add 1M |
| --- | ---: | ---: | ---: | ---: |
| numpy-ts 1.8.0 | 1.67 / 1.52 | 3.93 / 3.66 | 2.44 / 2.77 | 1.65 / 1.44 |
| Pyodide 314.0.8 + NumPy 2.4.6 | 2.18 / 2.10 | 11.40 / 11.27 | 1.35 / 1.34 | 1.04 / 1.07 inconclusive |
| TypedArrays (indexed sum follow-up) | 3.17 / 3.28 | 13.56 / 13.60 | 1.18 / 1.23 inconclusive | 0.80 / 0.79 |
| ml-matrix 6.15.1 | — | 10.11 / 10.12 | — | — |
| ndarray 1.1.1 + ndarray-gemm 1.0.0 | — | 16.12 / 16.13 | — | — |
| @stdlib/blas-ext-base-dsum 0.3.1 (JS) | 6.32 / 6.64 | — | — | — |

Treat preprocessing as provisional. One TypedArray interval reached 1.08.
As a sensitivity check, widening the latency screen to the third and
fourteenth ratios would also block this workload's second control at 1.13.
The other three controls still pass that wider check. The JS reference
uses a simple triple loop for matrix multiplication. Its original
`for…of` sum measured 43.95 / 43.22. A separate indexed loop with
fresh passing controls in `target/p0-indexed/` reduced that gap to the
values shown. Avoid generalizing from one JS implementation.

Addition illustrates why these metrics stay separate. In the Pyodide
pair the typical latency comparison was inconclusive even though the
throughput pilot favored ndarx. In the indexed JS pair ndarx p95 was
10.60 / 10.31 ms against 3.94 / 3.79 ms for JS. Investigate readback,
allocation and cleanup under sustained load before attributing the tail.
Repeat on Node 24 and a separate host before generalizing.

### Sustained throughput and contention

Use the same installation and a dedicated shell pinned as above. The
`controls` suite compares two independent copies of native ndarx for all
four cases. Run sequentially. The optional Windows `pinned` policy requires
one available logical CPU and sets **only the benchmark children** to
AboveNormal for their lifetimes. It measures a controlled scheduling
condition. Use the default policy for an ordinary service under load.

```powershell
(Get-Process -Id $PID).ProcessorAffinity = 16
node benchmarks/p0/run.mjs target/normal sustained controls
node benchmarks/p0/report.mjs target/normal
node benchmarks/p0/isolate.mjs target/isolation.json
node benchmarks/p0/run.mjs target/scheduled sustained controls pinned
node benchmarks/p0/report.mjs target/scheduled
```

Sustained mode raises both warmup and measurement slots to 300 ms.
It retains the 16 blocks, two launches, throughput order statistics and
10% margin. All requests, event-loop turns, GC and scheduler delays count.
The report records process CPU time per call and CPU share of wall time,
GC event count and wall fraction, and correlations of slot cost with those
shares. CPU counters have limited resolution. GC coverage uses the union
of recorded event intervals starting in each slot, clipped at its end.
It can include descheduling and incremental work. Never subtract GC
duration from CPU or wall time. Memory snapshots are endpoint readings.

The isolation script runs seven modes in forward and reverse order in
fresh processes. Each uses one warmup and six measured 400 ms windows.
It requires a Node build with `process.threadCpuUsage()`. The loaded sum
shares one logical CPU with a busy worker. The parent bounds each process
to 45 seconds. The JS loop either reuses storage or allocates a fresh
8 MB output. The native variants add without timed export, add and export,
or export a prepared result. All check results and unchanged inputs after
each window. Reuse and deferred export are diagnostic controls with
different ownership or delivery costs. They cannot substitute for peer runs.

Windows x64, Node 22.22.3, CPU 4, same native build as above. In
`target/p0-isolation.json`, both runs yielded the following milliseconds
per call and percentage of elapsed time covered by V8 GC events.

| Probe, 1M Float64 values | Wall ms | Main-thread CPU ms | GC % |
| --- | ---: | ---: | ---: |
| Sum | 0.175 / 0.178 | 0.165 / 0.167 | 0.38 / 0.39 |
| Sum with competing worker | 0.524 / 0.633 | 0.177 / 0.191 | 8.14 / 8.39 |
| JS add, reuse | 1.14 / 1.70 | 1.09 / 1.20 | 0.11 / 0.13 |
| JS add, allocate | 2.74 / 3.47 | 2.06 / 2.18 | 12.20 / 10.83 |
| Native add, deferred export | 1.87 / 2.52 | 1.09 / 1.31 | 36.42 / 30.75 |
| Native add and export | 3.21 / 5.80 | 2.35 / 2.91 | 36.04 / 29.50 |
| Export alone | 1.32 / 1.50 | 1.00 / 1.20 | 16.25 / 13.82 |

Contention roughly tripled sum wall time despite modest changes in CPU
work. Allocating JS output nearly doubled main-thread CPU time. Native
addition incurred substantial GC activity even before readback. These
observations do not establish that GC caused every slow call.

All four 300 ms controls failed at normal priority on the busy host
(`target/p0-sustained/`). With the same CPU affinity and AboveNormal
children (`target/p0-pinned/`), all four passed. Ranges below span the
two trials' third to fourteenth sorted same-build ratios. The acceptable
interval remains 0.90–1.10.

| Case | Normal | AboveNormal | AboveNormal GC coverage |
| --- | ---: | ---: | ---: |
| Sum 1M | 0.781–1.210 | 0.952–1.016 | 0.12% |
| Matmul 256² | 0.922–1.102 | 0.981–1.012 | 6.4–6.6% |
| Preprocess 100K | 0.957–1.307 | 0.964–1.021 | 12.4–12.8% |
| Add 1M | 0.946–1.125 | 0.941–1.076 | 33.8–35.1% |

Across the eight normal trials, slot cost correlated negatively with
process CPU share (−0.84 to −0.41). With AboveNormal scheduling, CPU
share averaged 98.5–99.8% per trial and correlations ranged from −0.21
to 0.05. The schedules ran sequentially under changing external load.
This demonstrates local repeatability under the controlled policy.
Run `sustained standard pinned` for peers under that policy with new
in-run controls. Keep service measurements and earlier comparisons separate.

### Node 24 and Linux validation

The December 18 follow-up used the same 300 ms slots, two launch orders
and unrounded 0.90–1.10 control limits. Each cell spans the two trials'
third to fourteenth same-build ratios. All eight harness tests passed on
each runtime. Only the Windows column passed the timing screen.

| Control | Windows 24.15.0 | Ubuntu WSL2 22.22.2 | Ubuntu WSL2 24.22.3 |
| --- | ---: | ---: | ---: |
| Sum 1M | 0.984–1.034 | 0.958–1.150 | 0.961–1.145 |
| Matmul 256² | 0.966–1.019 | 0.877–1.454 | 0.892–1.088 |
| Preprocess 100K | 0.970–1.029 | 0.914–1.172 | 0.860–1.273 |
| Add 1M | 0.957–1.026 | 0.920–1.162 | 0.892–1.183 |

Both environments used the same physical workstation and JS entry
`8a9b504b`. Windows used binary `f07641b4` with the pinned policy.
Ubuntu used a fresh offline locked release build `6be3ca08` with
`taskset -c 4 node benchmarks/p0/run.mjs controls sustained controls`
at normal guest priority. Guest affinity cannot establish physical
CPU isolation. On the second Linux Node 22 matrix trial, both processes
reported nearly one virtual CPU yet averaged 0.81 and 1.11 ms per call.
The measurements cannot explain that disparity. Withhold peer ratios on
both Linux runtimes and validate on a dedicated Linux host before making
cross-platform claims. Local evidence is in `target/p0-win24/` and
`target/p0-ubuntu/controls-{22,24}/`.

### Independent Linux controls on hosted runners

The [22.23.5](https://github.com/valerypopoff/ndarx/actions/runs/50841310081/job/156913933973)
and [24.22.3](https://github.com/valerypopoff/ndarx/actions/runs/50841310081/job/156913934272)
Ubuntu 24.04 jobs on `7216afb` each ran the sustained controls on one
allowed logical CPU. The Node 24 package reinstall failed independently
of the benchmark. The same-build control ranges below span both process
orders with the original 0.90–1.10 limits. Raw samples are in the run's
`linux-controls-22` and `linux-controls-24` artifacts.

| Control | Node 22 | Node 24 |
| --- | ---: | ---: |
| Sum 1M | 0.996–1.025 | 0.924–1.026 |
| Matmul 256² | 0.955–1.017 | 0.920–1.018 |
| Preprocess 100K | 0.981–1.025 | 0.962–1.083 |
| Add 1M | 0.608–2.131 | 0.926–1.177 |

Addition failed on both majors. Shared virtual CPUs do not establish
dedicated-host stability. Keep peer claims open and preserve the
separate frozen campaign's retry limits.

### Sustained comparison on Windows Node 24

The full Windows run on 24.15.0 passed fresh same-build checks on all
four cases. In a dedicated PowerShell session with affinity mask 16,
run the following after the installation steps above.

```powershell
node benchmarks/p0/run.mjs target/p0-peers24 sustained standard pinned
node benchmarks/p0/report.mjs target/p0-peers24
node benchmarks/p0/run.mjs target/p0-indexed24 sustained indexed pinned
node benchmarks/p0/report.mjs target/p0-indexed24
```

Each cell gives the two launch medians of **ndarx throughput divided by
peer throughput**. Values above one favor ndarx. The prepared operations
include JS result delivery. The 100K-row case includes all preprocessing
and returns only the means and first projected row. A dash means the
adapter did not implement that workload.

| Peer | Sum 1M | Matmul 256² | Preprocess 100K | Add 1M |
| --- | ---: | ---: | ---: | ---: |
| numpy-ts 1.8.0 | 1.57 / 1.54 | 2.84 / 2.55 | 2.57 / 2.60 | 1.37 / 1.42 |
| Pyodide 314.0.8 + NumPy 2.4.6 | 1.56 / 1.54 | 9.46 / 9.58 | 1.49 / 1.50 | 1.23 / 1.19 |
| TypedArrays (indexed sum) | 3.21 / 3.19 | 9.37 / 9.70 | 1.25 / 1.26 | 0.70 / 0.70 |
| ml-matrix 6.15.1 | — | 8.79 / 8.72 | — | — |
| ndarray 1.1.1 + ndarray-gemm 1.0.0 | — | 13.87 / 13.75 | — | — |
| @stdlib/blas-ext-base-dsum 0.3.1 (JS) | 6.23 / 6.32 | — | — | — |

The original `for…of` sum measured 25.31 / 34.60. The indexed sum above
passed its own fresh controls. The matrix reference is a triple
loop. The only loss in the standard suite was addition. In that pair,
ndarx averaged 3.17 / 3.23 ms per call versus 2.23 / 2.24 ms for JS.
V8 GC coverage was similar at roughly 34–35% for both sides. Check the
cost of creating and exporting the native result before assigning blame
to GC. These are local, single-CPU development measurements on warmed
processes. They establish neither deployment latency nor native NumPy parity.

### Repeated native Float64 addition

The follow-up isolates the one loss above. Use the same pinned shell,
one Rayon thread and a new directory per runtime. The memory probe
takes a checkout path with a compiled root and colocated native addon.
Run it once per fresh process in original, updated, updated, original
order. Its elapsed time includes verification and transfers. Use the
separate sustained test for throughput.

```powershell
$env:RAYON_NUM_THREADS = '1'
node benchmarks/p0/run.mjs target/add-direct sustained addition pinned
node benchmarks/p0/report.mjs target/add-direct
node benchmarks/p0/add-memory.mjs .
node benchmarks/p0/add-memory.mjs . history
```

Windows x64, 1,000,000 Float64 elements, original `f07641b4` and
updated `a0f57383`. Both updated same-build controls passed on each
runtime. Ratios are updated ndarx throughput divided by indexed JS
throughput. The memory probe ran 1,000 calls per process with periodic
full verification and transfer. A high peak on Node 24 prompted three
additional balanced groups on both runtimes. The results include all
eight launches per build. RSS in MiB is shown as original → updated.
Pooled p95 uses samples from every tenth call.

| Node | Ratio by trial | Median peak | Sampled p95 | Highest peak |
| --- | ---: | ---: | ---: | ---: |
| 22.22.3 | 1.063 / 1.054 | 182.2 → 176.5 | 174.2 → 153.5 | 189.2 → 203.5 |
| 24.15.0 | 1.020 / 1.020 | 201.3 → 182.1 | 189.7 → 166.7 | 201.5 → 264.9 |

The earlier Node 24 ratios were 0.697 / 0.699. The new comparisons
give no clear winner under the unchanged 10% rule. This is a local
result for repeated prepared inputs and owned exports. Keep the earlier
six-peer table tied to its original build. The highest peaks increased
despite lower typical memory. The Node 24 process sampled 257 MiB then
150 MiB ten calls later. Peak variability remains open. Raw data is in
`target/p0-add-final22/`, `target/p0-add-final24/`, `target/add-final.ndjson`
and `target/add-more.ndjson`.

For reused equal-length native Float64 vector owners larger than 1 MiB,
the supported facade can hold two independent copy-on-write snapshots
and fill a new JS buffer directly at each `toTypedArray` call. This
avoids allocating the intermediate native sum and reading it back.
Always consume the result when timing. Timing `add` alone can measure
only snapshot creation. First use, views, excess capacity and other
shapes stay eager. Other operations on the sum materialize it once.
The private snapshots share the existing physical allocation ledger.
The public copy threshold stays at 8 MiB.

An unmaterialized sum retains both snapshots. A later write can detach
the full backing. The history control warms the pair, saves 24 sums,
rewrites both operands between calls (one through a reshape view) and
checks all saved answers. On Node 22 the first prototype reached 637 MiB
versus 270 MiB originally. To bound this cost, skip deferred addition
when a logical owner has another live wrapper or has received a write
request, including through an alias. Over two final runs per build the
history peaks stayed within 1 MiB of the original on Node 22 and 2 MiB
on Node 24. See
`tests/spec/vector-add-lifetime.test.ts` for ownership and IEEE cases.

#### Controlling transient addition memory

Fresh exports must remain independently writable and transferable. Node
can keep several unreachable 8 MB outputs resident until collection.
An application that consumes each result synchronously can opt into
one caller-owned destination through the supported entry point.

```js
import { fromFloat64Array, addIntoFloat64Array } from 'ndarx';

const a = fromFloat64Array(left, [left.length]);
const b = fromFloat64Array(right, [right.length]);
const out = new Float64Array(left.length);
for (let i = 0; i < count; i++) {
  addIntoFloat64Array(a, b, out);
  consumeSynchronously(out);
}
```

The function returns the same view. Each call overwrites all of it.
Both inputs must be equal-length C-contiguous Float64 vectors. The output
must span its entire attached, non-shared buffer. Other views of that
buffer observe the writes. Use a separate destination for each outstanding
consumer and replace transferred buffers. Ordinary `add` and `toTypedArray`
retain their independent ownership contract. Experimental `addInto` with
an ndarx destination is unchanged. The native kernel borrows the destination
only for the call. Wasm and older native builds copy a computed result
into it. The Wasm path releases the private sum after readback.

Run each pair in fresh processes in owned, reuse, reuse, owned order.
Omit `no-transfer trace` on both sides to transfer eleven results during
the run. The trace records memory after each event-loop turn. Compare
`workloadPeakKiB` (process high water through the final iteration) separately
from `peakKiB`, which includes the two final input exports and addon hash.
The original verifier made an 8 MB copy at each checkpoint. The new probe
hashes the exact Float64 oracle, live result and original input spans
directly. Keep the earlier table tied to its original verifier.

```powershell
node benchmarks/p0/add-memory.mjs . owned no-transfer trace
node benchmarks/p0/add-memory.mjs . reuse no-transfer trace
```

Windows x64, native `bf424c7d`, six fresh processes per cell and 1,000
calls per process. Each pair shows independent exports → caller reuse.
RSS is in MiB. Time includes event-loop turns and verification. Only
the rows without transfers include per-call traces.

| Node | Transfers | Median workload peak | Highest workload peak | Median run, ms |
| --- | ---: | ---: | ---: | ---: |
| 22.22.3 | 0 | 161.1 → 92.1 | 175.1 → 92.4 | 1762 → 975 |
| 24.15.0 | 0 | 181.3 → 99.9 | 181.4 → 100.4 | 2391 → 934 |
| 22.22.3 | 11 | 137.5 → 122.9 | 167.9 → 123.1 | 2045 → 1204 |
| 24.15.0 | 11 | 174.2 → 138.1 | 174.4 → 160.2 | 2469 → 986 |

With one destination, sampled ArrayBuffer memory stayed at 30.5 MiB
on both versions. Fresh exports reached 99.2 MiB. Replacement buffers
after transfers still depend on collection. No automatic reuse or forced
GC occurs. The separate sustained comparison of ordinary owned exports
passed both controls per version. Ratios against indexed JS were
1.087 / 1.053 on Node 22 and 1.020 / 1.046 on Node 24, again inconclusive
under the 10% rule. Local evidence is in `target/add-fixed-*.ndjson`,
`target/peak-owned22/` and `target/peak-owned24/`.

### Sensor cleaning

[clean-sensors.mjs](../benchmarks/p0/clean-sensors.mjs) starts with a
resident 32,768 × 3 Float64 table. It replaces nonfinite primary readings
with backups, rejects unusable readings and missing demand targets, and
returns 28,938 aligned readings and targets. Every job checks both
outputs against an independent reference outside the timer. The harness
checks source isolation and either retained outputs or buffer identity.

Run `node benchmarks/p0/clean-sensors.mjs composed` from a release build.
Repeat with each mode below in a fresh process. Set `NDARX_FORCE_WASM=1`
to repeat on Wasm. Optional arguments after the mode are checkout root
and row count, for example `reuse . 91387`.

- `composed` runs the original scoped masks, selection and gathers.
- `direct` uses `readFiniteColumns` with fresh, exact-size results.
- `loop` exports once, loops in JavaScript and slices to exact size.
- `reuse` supplies two reusable destinations to `readFiniteColumns`.
- `loop-reuse` gives the JS loop two destinations and reusable input scratch.

Windows x64, Node 22.22.3 and 24.15.0, one logical processor, one Rayon
thread, 16 warmups and 128 timed jobs per process, yielding between jobs.
Cells are medians across four fresh processes per mode, alternating order.
Peak RSS includes runtime startup, scratch and reference data.

| Runtime | Mode | Median µs | p95 µs | Peak MiB |
| --- | --- | ---: | ---: | ---: |
| Native 22 | `composed` | 644.6 | 812.0 | 114.9 |
| Native 22 | `direct` | 290.6 | 332.7 | 80.7 |
| Native 22 | `loop` | 421.4 | 2605.7 | 80.8 |
| Native 22 | `reuse` | 119.1 | 141.6 | 49.7 |
| Native 22 | `loop-reuse` | 126.1 | 133.6 | 49.8 |
| Wasm 22 | `composed` | 733.4 | 1476.1 | 64.5 |
| Wasm 22 | `direct` | 288.7 | 343.6 | 82.6 |
| Wasm 22 | `loop` | 414.3 | 2506.8 | 83.0 |
| Wasm 22 | `reuse` | 129.8 | 138.8 | 51.4 |
| Wasm 22 | `loop-reuse` | 122.0 | 137.1 | 51.5 |
| Native 24 | `composed` | 646.3 | 1047.0 | 120.1 |
| Native 24 | `direct` | 327.7 | 503.9 | 103.0 |
| Native 24 | `loop` | 426.0 | 697.3 | 119.1 |
| Native 24 | `reuse` | 118.1 | 164.1 | 54.3 |
| Native 24 | `loop-reuse` | 95.5 | 109.1 | 54.0 |
| Wasm 24 | `composed` | 707.0 | 1526.9 | 69.4 |
| Wasm 24 | `direct` | 316.6 | 482.2 | 104.5 |
| Wasm 24 | `loop` | 434.5 | 616.6 | 120.0 |
| Wasm 24 | `reuse` | 114.0 | 173.7 | 55.6 |
| Wasm 24 | `loop-reuse` | 107.1 | 123.9 | 55.5 |

With independent outputs, direct readback beat the JS loop on median
and p95 in this pre-packing comparison. Wasm peak RSS was higher than
composition. For repeated jobs reuse cut median, p95 and peak RSS
against composition on all four configurations. The reusable JS loop
had a lower p95 and usually a lower median.

#### Fresh Wasm outputs

On Windows x64, Node 22.22.3 and 24.15.0, forced Wasm, repeat the
sensor benchmark with fresh processes in alternating order. Use the
previous build for the first command and the new build for the others.
The last two arguments are input rows and timed jobs. As above, each
process warms up 16 times and yields between jobs.

```sh
node benchmarks/p0/clean-sensors.mjs direct target/finite-base 32768 1024
node benchmarks/p0/clean-sensors.mjs direct . 32768 1024
node benchmarks/p0/clean-sensors.mjs composed . 32768 1024
node benchmarks/p0/clean-sensors.mjs application . 32768 1024
```

Each triple gives the median across runs for previous direct / packed
direct / scoped composition. The application chooses packed direct
in the table below. The timer excludes assertions and yields. No
forced collections were used for speed or peak RSS.

| Node | Rows | Jobs | Runs per mode | Median µs | p95 µs | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 22 | 32768 | 128 | 4 | 368 / 281 / 811 | 1161 / 423 / 2499 | 82.6 / 58.3 / 64.6 |
| 24 | 32768 | 128 | 4 | 386 / 291 / 848 | 1172 / 685 / 2074 | 101.2 / 62.5 / 69.4 |
| 24 | 32768 | 256 | 8 | 300 / 238 / 685 | 448 / 422 / 1444 | 111.0 / 62.2 / 69.7 |
| 22 | 32768 | 1024 | 2 | 357 / 284 / 765 | 993 / 584 / 1883 | 83.8 / 58.9 / 66.4 |
| 24 | 32768 | 1024 | 2 | 337 / 283 / 715 | 666 / 505 / 1504 | 120.4 / 63.9 / 71.3 |
| 22 | 91387 | 128 | 3 | 1231 / 961 / 1881 | 4173 / 1893 / 4997 | 92.9 / 77.0 / 93.3 |
| 24 | 91387 | 128 | 3 | 1314 / 960 / 1928 | 3380 / 1698 / 3190 | 126.4 / 80.5 / 116.3 |

In a separate four-run application check at 32,768 rows over 256 jobs,
Node 22 p95 fell from 1,782 µs with composition to 298 µs and Node 24
from 1,478 to 470 µs. The latter was above the previous direct helper's
434 µs. The eight-run comparison above uses identical direct callers.
The small Node 24 tail difference against that helper varies by run.

Separate `--trace-gc` runs showed fewer scavenges with the old direct
route than with composition. Shrinking the transfer block alone reduced
peak RSS but increased input reads and latency. The packed path scans
128-row tiles once and copies valid prefixes from a private workspace.
At 32,768 rows it retains 512 KiB of additional scratch. In separate
1,024-job runs with two collections every 128 jobs, ArrayBuffer bytes
were flat across all eight samples on both versions. Collection timing
and process peaks vary by host.

#### Smaller Wasm batches

The first 8,192-row trial used `Float64Array.slice` for every column
and increased p95. At 8,192–32,767 rows the packed route now copies
each accepted byte range with `ArrayBuffer.slice` and wraps the copy
in a Float64Array. This preserves exact lengths and independent ownership
even when later jobs overwrite the workspace. Two columns at 8,192 rows
add 128 KiB of reusable packing storage. Larger batches keep the existing
typed-array copy and the 2 MiB packing limit still applies.

Use the Windows setup above with the pre-change build under
`target/small-before`. For example, compare the following commands on
both Node versions with `NDARX_FORCE_WASM=1` and one logical processor.

```sh
node benchmarks/p0/clean-sensors.mjs direct target/small-before 8192 1024
node benchmarks/p0/clean-sensors.mjs direct . 8192 1024
node benchmarks/p0/clean-sensors.mjs composed . 8192 1024
```

Triples show previous direct / packed direct / previous application
(composed), with each measurement summarized across fresh processes.
All three routes export independent, exact-sized columns.

| Node | Rows | Jobs | Runs per mode | Median µs | p95 µs | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 22 | 8192 | 1024 | 4 | 93.5 / 81.4 / 255.9 | 117.9 / 106.3 / 421.7 | 63.4 / 52.7 / 54.2 |
| 24 | 8192 | 1024 | 4 | 93.1 / 82.5 / 234.4 | 134.8 / 113.0 / 549.3 | 69.5 / 57.5 / 57.6 |
| 22 | 16384 | 1024 | 4 | 165.7 / 137.8 / 414.7 | 212.7 / 192.8 / 741.3 | 80.4 / 55.1 / 58.8 |
| 24 | 16384 | 1024 | 4 | 163.0 / 138.5 / 385.4 | 220.6 / 182.8 / 784.8 | 87.5 / 59.5 / 62.6 |
| 22 | mixed | 768 | 4 | 98.8 / 86.6 / 271.9 | 265.5 / 256.9 / 854.0 | 60.8 / 57.2 / 60.7 |
| 24 | mixed | 768 | 4 | 96.8 / 88.8 / 250.1 | 286.6 / 271.7 / 793.0 | 66.1 / 62.1 / 62.8 |
The mixed check alternated 8,192, 4,096, 16,384, 1,024, 32,768 and
8,193 rows with different missing values. Its composition control
always used masks, including on the largest table. Recheck this case
after changing the cached workspace size.

##### Small pairs in Wasm

Extending JS packing to 4,096 rows previously raised Node 24 p95 from
71 to 86 µs. Instrumenting the tiled JS trial showed result copies
growing from about 20 µs in typical calls to 31 µs near p95. Removing
per-tile destination views alone barely changed overall p95. Gathering
inside Wasm with two full temporary columns improved latency but left
peak RSS around 60 MiB. Counting first and filling exact JS outputs via
two 128-value stack tiles also removes the input transfer buffer.

Windows x64, forced Wasm on one logical CPU, Node 22.22.3 and 24.15.0.
Each cell gives the median across fresh processes for **previous direct /
Wasm pair / composition**. Composition was the previous example below
8,192 rows. Alternate process order. Use the earlier commands with
`target/tiny-before` pointing to a build from before the pair accelerator.
For mixed runs use `node benchmarks/p0/clean-sensors-mixed.mjs direct .`
and repeat with the old build and with `composed`. Cycle through 256,
1,024, 2,048, 4,096, 8,191 and 8,192 rows after two warmup cycles.

| Node | Rows | Jobs | Runs | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | --- | --- | --- | --- | --- |
| 22 | 1024 | 1024 | 3 | 22 / 13 / 109 | 41 / 42 / 280 | 48.6 / 48.8 / 50.6 |
| 24 | 1024 | 1024 | 3 | 23 / 11 / 93 | 55 / 40 / 397 | 56.3 / 53.3 / 54.1 |
| 22 | 2048 | 1024 | 3 | 31 / 25 / 129 | 53 / 53 / 310 | 50.9 / 52.5 / 51.0 |
| 24 | 2048 | 1024 | 3 | 33 / 20 / 111 | 57 / 42 / 403 | 55.3 / 54.2 / 54.3 |
| 22 | 4096 | 1024 | 4 | 55 / 43 / 172 | 67 / 57 / 380 | 55.0 / 51.2 / 51.9 |
| 24 | 4096 | 1024 | 4 | 53 / 41 / 153 | 74 / 60 / 489 | 60.0 / 55.6 / 55.5 |
| 22 | 8191 | 1024 | 3 | 94 / 79 / 257 | 142 / 108 / 459 | 63.5 / 53.0 / 54.0 |
| 24 | 8191 | 1024 | 3 | 95 / 77 / 234 | 127 / 100 / 572 | 69.5 / 57.7 / 57.6 |
| 22 | 8192 | 1024 | 4 | 80 / 78 / 255 | 110 / 99 / 505 | 52.7 / 52.9 / 54.0 |
| 24 | 8192 | 1024 | 4 | 81 / 78 / 232 | 138 / 102 / 536 | 57.5 / 57.6 / 57.6 |
| 22 | mixed | 768 | 4 | 48 / 39 / 171 | 104 / 95 / 585 | 53.8 / 52.4 / 52.9 |
| 24 | mixed | 768 | 4 | 46 / 31 / 152 | 112 / 96 / 564 | 58.2 / 56.8 / 56.3 |

The first mixed trial left 8,192 rows on JS packing. Those calls drove
Node 24 mixed p95 to 149 µs. Including the boundary brought it to 96 µs.
At 4,096 rows, eight checks after forced GC every 128 jobs showed a
steady 96 KiB reduction in ArrayBuffer bytes on both versions. GC checks
ran separately. Peak RSS includes runtime and allocator noise. Node 22
at 1,024 and 2,048 rows showed no clear tail or memory benefit over
previous direct readback. Small pairs generally match composition's peak.
With example validation included (`application`), six additional mixed
Node 24 runs had median p95 of 104 µs (96–117) and median peak RSS of
57.1 MiB (56.9–62.2). Individual processes still vary.

The earlier [example](../examples/array-apps/clean-sensors.mjs) used
composition above 131,072 rows for fresh Wasm pairs. See the
[current selection rules](#automatic-workflow-selection) for large inputs.
Caller-supplied buffers bypass packing and keep the single-pass path.

Keep `benchmarks/p0/preparation.mjs threshold direct` as a separate
control for the Float64 comparison loop when changing boolean kernels.

### Automatic workflow selection

Both [alert ranking](../examples/array-apps/alerts.mjs) and
[sensor cleaning](../examples/array-apps/clean-sensors.mjs) use the same
source on native and Wasm. Windows x64, Node 22.22.3 and 24.15.0, one
Rayon thread. Values are medians across four fresh processes per mode in
balanced order. Each cell shows **previous manual / automatic**.

Run `node benchmarks/p0/alerts.mjs ndarx` and compare with
`node benchmarks/p0/alerts.mjs manual integer <previous-build>`.
The previous build directory contains its own dist and runtime binaries.
Omit that argument to isolate just the application branch on the same
build. Use `fractional` in place of `integer` to check the comparison
sort. The existing 8,192-row fixture checks every ranked byte after
each call. See [alert ranking](#alert-ranking) for the schedule.
The native control used the build immediately before counting sort.
The Wasm control used a saved earlier build with the same comparison sort.
The immediately preceding Wasm measurements were also 1,056-1,076 us.

| Node | Backend | Median us | p95 us | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22 | native | 884 / 205 | 1011 / 259 | 93.6 / 90.7 |
| 22 | Wasm | 1072 / 243 | 1240 / 411 | 66.3 / 64.9 |
| 24 | native | 873 / 204 | 947 / 298 | 91.0 / 95.2 |
| 24 | Wasm | 1069 / 248 | 1281 / 416 | 71.1 / 72.6 |

The gain applies to repeated integer severities. Fractional score medians
were within 2% of the controls. Fractional p95 ranged from 2% lower to
4.5% higher and peak RSS rose by up to 6.6 MiB on Node 24 native.

For fresh sensor pairs, run
`node benchmarks/p0/clean-sensors.mjs application . 131073 96` and
repeat with `manual` and 262144 rows. The manual control retains the
previous composition above the packing limit. Both run 16 warmups, yield
between jobs and check output alignment and ownership outside timing.
These checks preceded the independent sort change.

| Node | Wasm rows | Median us | p95 us | Peak RSS MiB |
| --- | ---: | ---: | ---: | ---: |
| 22 | 131073 | 2613 / 925 | 3465 / 2332 | 106.2 / 105.4 |
| 22 | 262144 | 5557 / 1485 | 6905 / 1921 | 127.0 / 124.4 |
| 24 | 131073 | 2567 / 905 | 3067 / 1871 | 108.1 / 85.2 |
| 24 | 262144 | 5184 / 1445 | 5971 / 1820 | 149.2 / 123.5 |

Native large-table medians remained within 4% of the control. At the
131,072-row boundary the existing packing path kept Wasm medians within
1%. A 1,024-value tile trial improved some medians but raised peak RSS
by up to 49 MiB on intermediate tables. Retain 128-value tiles and keep
medium batches on the existing packing path. The mixed small-job test
(`clean-sensors-mixed.mjs application` versus `manual`) showed more
variability, including a Node 24 Wasm p95 of 120 versus 104 us. Six
additional paired runs per mode on the final build gave 109 / 109 us
on Node 24 and 107 / 106 us on Node 22, with peak RSS within 0.1 MiB.
For alerts, the last seven external memory readings after forced GC
every 32 batches were flat in each of the four configurations. This
checks retention separately from peak RSS.

### Raw channel reductions

Windows x64, one Rayon thread. Each cell gives median / p95 in µs and
process peak RSS in MiB. Each number is the median across four fresh
processes, reversing comparison order on alternate runs. Time 512 calls,
yielding every eight. JS controls run once per comparison round.
The levels control scales every channel. Spread JS uses an ordinary
two-pass loop on balanced representable data and skips NaNs. It lacks
the extreme-scale safeguards. RSS includes the runtime and fixtures.

| Workflow | Node | Scoped | Raw | JS |
| --- | --- | --- | --- | --- |
| Levels native | 22.22.3 | 37.9/52.9/49.5 | 17.0/25.5/48.1 | 17.7/19.8/40.9 |
| Levels Wasm | 22.22.3 | 36.1/62.1/49.8 | 17.0/21.0/49.8 | 17.7/19.8/40.9 |
| Levels native | 24.15.0 | 35.4/59.7/53.7 | 16.1/42.3/50.6 | 17.1/19.4/45.2 |
| Levels Wasm | 24.15.0 | 31.8/62.4/55.4 | 16.4/42.8/52.3 | 17.1/19.4/45.2 |
| Spread native F64 | 22.22.3 | 213.4/279.8/86.5 | 46.8/61.9/48.8 | 89.5/114.2/50.0 |
| Spread native F32 | 22.22.3 | 257.7/311.1/117.6 | 50.5/59.3/47.2 | 70.7/79.9/48.6 |
| Spread Wasm F64 | 22.22.3 | 263.9/365.8/55.8 | 61.1/71.1/52.6 | 89.5/114.2/50.0 |
| Spread Wasm F32 | 22.22.3 | 298.8/380.3/68.1 | 75.0/85.3/51.0 | 70.7/79.9/48.6 |
| Spread native F64 | 24.15.0 | 218.0/300.8/83.9 | 46.2/60.2/52.9 | 98.4/129.2/53.8 |
| Spread native F32 | 24.15.0 | 256.0/347.4/120.9 | 50.9/65.0/51.6 | 76.5/110.2/52.2 |
| Spread Wasm F64 | 24.15.0 | 251.1/352.2/62.0 | 60.5/75.9/57.0 | 98.4/129.2/53.8 |
| Spread Wasm F32 | 24.15.0 | 290.6/402.1/76.6 | 74.7/93.4/55.5 | 76.5/110.2/52.2 |

Run `node benchmarks/p0/levels-comparison.mjs native` and repeat with
`wasm`, `native-scoped`, `wasm-scoped` and `js-scaled`. Includes the
resultant of 4,096 Float64 triples after 32 warmups. For spread, set
`NDARX_FORCE_WASM` to 0 or 1 and run
`node benchmarks/p0/raw-columns.mjs spread raw 64 regular` (8,192 × 8,
half missing, 64 warmups). Compare `scoped` and `js` at 64 and 32 bits.
Modes `import`, `reduce`, `mask` and `export` isolate individual stages.
On Node 24 native Float64, spread alone took about 160 µs versus 31
for import and 37 for the mask and count. The separate clocks include
scope setup. The raw path removes the mask and groups eight columns.

A separate Node 24 run with `NDARX_LEVEL_WARMUP=512` still showed
a gap. Median/p95 in µs were 20.0/35.1 native and 20.9/33.3 Wasm,
versus 17.6/25.5 scaled JS and 16.9/21.2 guarded JS. The scoped
controls also slowed to 53.2/139.7 and 39.7/81.6. Compare within
each run. Median parity with scaled JS depends on the workload.

With `mixed` (8,192/2,048/8,192/4,096 rows, regular then sparse NaNs),
spread medians improved 3.8–4.6× over scoped and every p95 fell. Node 22
Wasm Float32 still took 74.2 µs versus JS at 70.2. In separate
`node --expose-gc` runs for raw `spread` and `levels` (axes only),
external memory stayed flat across the last five samples in all 16
mixed configurations. This measures retained external bytes separately
from peak process memory.

### Missing sensor readings

Use a built checkout with one Rayon thread. Set `NDARX_FORCE_WASM` to
0 or 1. Run `node benchmarks/p0/sensor-spread.mjs direct 64 regular`
and repeat with `raw` (current example), `filter`, precision `32` and pattern `sparse`.
Windows x64, Node 22.22.3 and 24.15.0. Each metric is the median
of four fresh processes, alternating mode order. Each process warms
up for 32 calls and times 256, yielding every eight calls.

The historical scoped control imports 8,192 × 8
readings, reports the missing count and exports eight population
standard deviations. `filter` slices columns, counts self-equal values,
gathers them and uses ordinary standard deviation. `direct` uses
`countNonzero(isnan(table))` and `nanstdAlong(table, 0)`. Inputs
alternate between two known sets of balanced pairs. Every output is
checked exactly, including the first result after later calls. The
harness verifies input isolation and separate output buffers.

Cells show **filter → direct**. Regular dropout removes half the values
in a repeating pattern. Sparse dropout removes seeded pairs at about
one in sixteen. Peak RSS includes fixtures, runtime and collection.

| Pattern | Node | Backend | Bits | Median µs | p95 µs | Peak MiB |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| regular | 22 | native | 32 | 461.7 → 257.0 | 604.4 → 315.4 | 123.0 → 113.0 |
| regular | 22 | native | 64 | 534.7 → 326.0 | 728.1 → 386.5 | 134.5 → 184.3 |
| regular | 22 | wasm | 32 | 682.7 → 324.9 | 906.1 → 457.5 | 70.3 → 67.7 |
| regular | 22 | wasm | 64 | 559.9 → 262.3 | 734.0 → 330.0 | 57.2 → 55.1 |
| regular | 24 | native | 32 | 436.7 → 253.7 | 558.3 → 299.0 | 125.9 → 117.0 |
| regular | 24 | native | 64 | 509.3 → 325.7 | 665.0 → 388.4 | 137.6 → 186.3 |
| regular | 24 | wasm | 32 | 656.2 → 280.1 | 908.6 → 396.1 | 75.6 → 71.4 |
| regular | 24 | wasm | 64 | 524.7 → 248.3 | 728.3 → 314.5 | 60.9 → 57.6 |
| sparse | 22 | native | 32 | 591.0 → 352.1 | 786.4 → 425.0 | 131.3 → 113.3 |
| sparse | 22 | native | 64 | 657.9 → 419.6 | 866.6 → 490.9 | 134.2 → 182.8 |
| sparse | 22 | wasm | 32 | 865.9 → 402.8 | 1111.8 → 529.2 | 70.7 → 67.6 |
| sparse | 22 | wasm | 64 | 661.6 → 349.4 | 844.5 → 440.2 | 57.5 → 55.4 |
| sparse | 24 | native | 32 | 559.0 → 347.6 | 667.6 → 441.7 | 128.2 → 117.1 |
| sparse | 24 | native | 64 | 635.4 → 409.8 | 819.8 → 477.9 | 138.1 → 121.5 |
| sparse | 24 | wasm | 32 | 816.5 → 357.1 | 1023.1 → 472.7 | 75.9 → 71.7 |
| sparse | 24 | wasm | 64 | 626.6 → 318.0 | 775.6 → 383.7 | 61.1 → 57.6 |

The first implementation used general two-input indexing for the
self-comparison in `isnan`. A single contiguous scan brought the regular
Node 24 Wasm Float64 median from 910 to 248 µs. Keep strided views
and different slices sharing a buffer as separate correctness tests.

Native Float64 peak RSS rose by about 49–50 MiB on regular dropout.
With 2,048 timed batches (append `2048`), two direct runs per Node
version peaked at 123–188 MiB, versus 143–148 MiB for filtering.
Separate `node --expose-gc benchmarks/p0/sensor-spread.mjs direct 64 regular 1024`
runs sampled external memory every 128 batches after three collections
and event-loop turns. Direct and filter ended at about 4 MiB on each
version with no upward trend. These results predate [native scoped
import reuse](#native-scoped-float64-imports). Forced collection
measures retention separately from latency.

### Mixed vibration latency

Run `node benchmarks/p0/levels-mixed.mjs native . mixed` with a built
checkout. Substitute `wasm` or the independent `scaled` JavaScript loop.
Use a pre-change build in place of `.` for the baseline. The
[per-process data](perf-artifacts/rms-mixed.csv) covers Windows x64
and Ubuntu under WSL on CPU 4, one Rayon thread, default allocators.
Alternate forward and reverse order for six fresh processes per case.
Report medians of process medians, p95s and whole-process peak RSS.

- `short` alternates active and partially silent 4,096-row frames
  for 32 warmups and 512 measured calls.
- `mixed` uses 512 warmups and 8,192 measured calls, varying frame
  length from 2,048 to 8,192 triples with partial and total silence.
  Every 32nd frame includes both 1e200 and 1e-200 readings.
- `signals` uses the same lengths and duration with sinusoids, delayed
  starts and final or penultimate impulses. Every axis has nonzero energy.
- `profile` and `copy` separate reduction and norm timings on the mixed
  stream, twice per build and backend. Only `copy` clones each frame.
  The copy column in `profile` measures timer overhead. GC overlap
  counts observed events intersecting calls at or above p95. These
  instrumented runs retain timing records, so exclude them from RSS comparisons.

Check each result against analytic levels and verify retained output
and input ownership outside the timed region. A preliminary silence
scan penalized delayed signals, so the final implementation checks
for silence only after a zero sum of squares.

Mixed frame times in microseconds, median / p95, before → after.

| Host | Native | Wasm | Scaled JS |
|---|---|---|---|
| Windows 22 | 8.3 / 32.3 → 7.5 / 26.5 | 7.9 / 30.8 → 7.6 / 27.4 | 18.1 / 41.7 |
| Windows 24 | 7.6 / 27.9 → 6.9 / 24.9 | 7.6 / 27.4 → 6.9 / 22.8 | 17.1 / 38.1 |
| Linux 22 | 8.5 / 35.2 → 7.6 / 27.4 | 8.4 / 33.4 → 7.6 / 28.6 | 19.0 / 44.7 |
| Linux 24 | 9.0 / 26.5 → 6.4 / 20.3 | 9.0 / 26.6 → 6.4 / 20.3 | 15.4 / 33.7 |

Mixed peak RSS changed by roughly −1.9 to +0.3 MiB. The scaled loop
used less process memory in every case. In the no-copy profiles, the
median 4,096-row quiet reduction fell from 8.33 to 6.40 µs. Active
reduction stayed near 4.5 µs and the norm below 0.5 µs. No observed GC
intersected those tail calls. With deliberate input copies, 556 of
13,124 tail calls overlapped GC. Overlap alone cannot establish cause.

Active-only p95 changes ranged from a 4.3 µs improvement to a 1 µs
increase. Linux short p95 initially increased by 2.5–5.8 µs. An
[independent repeat](perf-artifacts/rms-short-linux.csv) with 16 processes
per case found decreases of 0.3–1.1 µs. Treat short-run latency as variable.

### Vector norms and RMS

The [vibration monitor](../examples/array-apps/signal.mjs) takes 4,096
interleaved acceleration triples. It reports each channel's RMS and the
Euclidean length of those three levels. The ordinary control squares
the table, averages down columns, square-roots the means and calls
`Math.hypot`. Its arithmetic is valid for these fixtures only. The
[application tests](../tests/support/array-apps.test.mjs) separately
check channels at opposite scales, subnormal inputs and invalid frames.

Run `node benchmarks/p0/magnitude.mjs . levels 2048` and repeat with
`composed`. For the original control replace `.` with a built pre-change
checkout containing the examples. Select each tier with
`NDARX_FORCE_WASM=0` or `1`. Use one Rayon thread and bind each process
to one logical CPU. Windows x64, Node 22.22.3 and 24.15.0. Each cell
is the median of four fresh processes with alternating build order,
64 warmups and a yield every eight frames. Values are **original
composition → current composition → stable levels**. RSS includes
runtime and validation. Each process checks every output and retains
the first through the end.

| Node | Tier | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22 | native | 69 → 39 → 49 | 97 → 51 → 68 | 124 → 62 → 62 |
| 24 | native | 70 → 39 → 52 | 102 → 51 → 67 | 128 → 65 → 65 |
| 22 | Wasm | 51 → 51 → 49 | 72 → 72 → 65 | 66 → 66 → 50 |
| 24 | Wasm | 48 → 47 → 45 | 67 → 65 → 60 | 66 → 66 → 53 |

The 96 KiB frame now qualifies for private native import reuse. This
accounts for the native memory saving and benefits both calculations.
Native composition remains faster at ordinary scales. It loses small
squares and can overflow for finite levels. Wasm avoids materializing
the squared frame. Timing depends on CPU scheduling. In three unpinned
Node 22 Wasm trials p95 was 115 µs for stable levels versus 105 µs for
the original composition.

Use `regression 256` and `mixed 384` as separate controls with
100,000 rows per batch. Mixed alternates ordinary errors, very large
errors, zeros and very small errors. A trial replacing the regression
fallback with `rms(residuals)` improved mixed medians but raised pinned
Node 22 native p95 from 5.1 to 9.2 ms and Node 24 native peak RSS from
167 to 196 MiB. The application retains its original fused scoring loop
and fallback. The benchmark checks the retained first batch against
the public reduction outside the timed region.

### Native scoped Float64 imports

The earlier sensor benchmark created a fresh native table for every
frame. An 8,192 × 8 Float64 table occupies 512 KiB before the mask and
output. Reusing private table storage avoids repeated allocations while
still copying every input value into an isolated snapshot.

Windows x64, Node 22.22.3 and 24.15.0, release addon, one Rayon thread.
Compare the previous checkout and current checkout using the same
[benchmark](../benchmarks/p0/sensor-spread.mjs) and example in each.
Run `node benchmarks/p0/sensor-spread.mjs direct 64 regular 1024`,
substituting `sparse` and `mixed`, then repeat `regular` with 256 and 2,048 jobs.
Mixed alternates 8,192 and 2,048 rows with regular dropout, followed
by 8,192 and 4,096 rows with sparse dropout. Each cell is the median
across four fresh processes per build, reversing order on alternate
passes. Times include import, missing count, per-sensor standard
deviation and independent readback. The harness verifies every
result, original inputs and the first retained output.

| Node | Pattern | Jobs | Median µs before → after | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: | ---: |
| 22 | regular | 256 | 325 → 230 | 392 → 261 | 182 → 68 |
| 24 | regular | 256 | 328 → 216 | 390 → 269 | 189 → 72 |
| 22 | regular | 1024 | 307 → 230 | 379 → 294 | 151 → 91 |
| 24 | regular | 1024 | 306 → 230 | 383 → 298 | 186 → 92 |
| 22 | sparse | 1024 | 409 → 328 | 499 → 410 | 183 → 91 |
| 24 | sparse | 1024 | 400 → 320 | 484 → 392 | 155 → 93 |
| 22 | mixed | 1024 | 232 → 198 | 434 → 321 | 122 → 82 |
| 24 | mixed | 1024 | 237 → 196 | 448 → 325 | 125 → 84 |
| 22 | regular | 2048 | 291 → 231 | 389 → 285 | 151 → 107 |
| 24 | regular | 2048 | 295 → 221 | 391 → 271 | 189 → 122 |

Old regular peaks varied from 122 to 189 MiB. Separate 2,048-job runs
with `--expose-gc` showed stable external bytes after the first two
checkpoints, within 4 KiB of the previous build for regular and mixed.
Peak RSS includes collection timing. It is not a fixed memory bound.

A single weak slot let alternating shapes displace each other. Node 22
mixed peak reached 166 MiB. Four weak slots brought it to 82 MiB.
An earlier trial pacing V8 adjustments for all medium allocations
increased wide projection p95 and was discarded. The final code keeps
existing charge totals and scheduling. Four paired control runs of
`wide-projection.mjs chain 16 32 4096 256` and `forecast-comparison.mjs native`
(1,024 jobs) stayed within 1.4% on median, 2.8% on p95 and 1.2 MiB on
peak RSS on both majors. These controls use the ordinary native path.

### Alert counting

Run `node benchmarks/p0/mask-alerts.mjs mask 65536 256` from a release
build. Repeat for each mode below, then reverse the order on alternate
passes. Set one Rayon thread and `NDARX_FORCE_WASM` to 0 or 1. Windows
x64, Node 22.22.3 and 24.15.0. Cells show median µs / p95 µs / peak RSS
MiB, each the median across four fresh processes after 32 warmups.

| Mode | 22 native | 22 Wasm | 24 native | 24 Wasm |
| --- | ---: | ---: | ---: | ---: |
| mask | 4.9 / 5.2 / 52.4 | 27.9 / 31.1 / 59.8 | 4.9 / 5.5 / 54.6 | 28.6 / 35.2 / 60.1 |
| gather | 101.6 / 178.7 / 113.8 | 132.3 / 260.1 / 87.9 | 93.0 / 191.7 / 116.5 | 133.9 / 257.9 / 106.7 |
| scores | 70.9 / 89.9 / 69.2 | 176.8 / 249.7 / 60.1 | 69.4 / 94.4 / 72.4 | 171.2 / 205.2 / 60.4 |
| import | 185.3 / 247.1 / 122.1 | 321.5 / 441.2 / 87.3 | 191.0 / 258.7 / 124.8 | 317.6 / 464.9 / 99.1 |
| reduce | 273.8 / 300.1 / 52.2 | 274.5 / 314.8 / 55.2 | 282.9 / 316.7 / 54.7 | 282.5 / 312.4 / 57.3 |
| loop | 35.6 / 41.0 / 52.1 | 62.3 / 69.0 / 54.8 | 41.6 / 46.6 / 55.0 | 42.4 / 48.6 / 57.3 |

- Given a mask, `mask` counts true entries. `gather` copies matching
  scores just to read their size. Counting reduced median latency by
  19–21× native and about 4.7× Wasm, with lower peak RSS.
- Given resident Float64 scores, `scores` builds a threshold mask and
  counts it in one scope. The mask creation cost matters.
- Given a Float64Array, `import` includes scoped import, comparison and
  counting. The previous JS `reduce` and current JS `loop` work directly
  on those scores. The loop led for raw inputs on both Node versions.
  Both JS controls run in the same initialized process setup as ndarx.

Each run alternates healthy and faulty windows of 65,536 observations.
Calibration, scoring and building resident fixtures are outside timing.
Every count matched the detector's fused `countAbove` result (553 and
56,726). Peak RSS includes fixtures and runtime. Avoid comparing modes
with different starting inputs as if they performed the same work.

### Float32 depth filtering

The [depth camera](../examples/array-apps/depth.mjs) produces an aligned
depth plane and a compact XYZ point cloud from 19,200 interleaved pixels.
Use `unscoped` for ordinary Float32 operations, `widen` for conversion to
Float64 and back, and `double` for a Float64 input and output control.
The original direct Float32 measurements below predate scoped cleanup.

Switching from widened to unscoped Float32 processing over 4,096 Wasm
frames reduced peak RSS from 380 to 288 MiB
on Node 22 and from 483 to 404 MiB on Node 24. Unscoped Wasm
intermediates still rely on finalizers.
At 16,384 unscoped frames the process peaks reached 373 and 566 MiB.
Do not extrapolate the short-run peaks to persistent workers.

For a separate retention check, force Wasm and run
`node --expose-gc benchmarks/p0/depth.mjs . unscoped 19200 4096`.
Three collections and event-loop turns every 128 frames let finalizers
run. Reported external memory rose during warmup, then varied by just
128 KiB around 111 MiB over the last 16 checkpoints on each Node major.
This does not bound RSS under ordinary GC.

### Compact XYZ gather

The camera selector checks four Float32 channels and returns an aligned
depth map plus exact-length XYZ triples. In a separate Windows profile
of the previous implementation, checking 19,200 pixels took about 36 µs
and allocating and gathering triples took 66 µs on Node 22 and 24.
Recording accepted row numbers avoids a second scan of rejected pixels.
The private Uint16 buffer costs 37.5 KiB at this size. At 65,537 rows
the original gather takes over. Small views cover roughly the accepted
rows per 64 pixels. Reading one large view instead increased Windows
peak RSS in the initial trials.

Run `node benchmarks/p0/depth.mjs . direct 19200 1024 standard` on the
previous and current builds with `NDARX_FORCE_WASM=0` and `1`, then use
`js` in place of `direct` for the standalone typed loop. Set
`RAYON_NUM_THREADS=1`. Repeat with `sparse` (confidence passes every
31st pixel), `dense` (only invalid XY rejected) and `mixed` (sparse,
dense, two standard frames). Each call returns two fresh buffers.
The benchmark checks every element outside timing and retains the first
frame to detect reuse. Linux runs used WSL pinned to CPU 4. Both tiers
execute the same JS kernel. RSS includes runtime and fixture setup.

The [1,024-frame comparison](perf-artifacts/depth-xyz.csv) uses four
fresh processes per case after 32 warmups with alternating launch order.
Cells show median **µs / p95 µs / peak process MiB** across processes
on standard frames.

| Platform | Previous native | New native | Previous Wasm | New Wasm | Handwritten JS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Windows Node 22 | 132 / 182 / 56 | 104 / 163 / 56 | 132 / 208 / 58 | 105 / 171 / 58 | 111 / 155 / 77 |
| Windows Node 24 | 136 / 213 / 61 | 103 / 158 / 61 | 131 / 187 / 62 | 106 / 193 / 64 | 112 / 153 / 116 |
| Linux Node 22 | 74 / 120 / 71 | 48 / 77 / 71 | 75 / 110 / 75 | 47 / 75 / 74 | 60 / 135 / 89 |
| Linux Node 24 | 74 / 130 / 76 | 49 / 112 / 77 | 75 / 107 / 78 | 46 / 106 / 78 | 64 / 133 / 126 |

Standard, mixed and sparse medians beat the typed loop in every
configuration. Dense frames still favored the loop in seven of eight.
Compared with the previous library, short-run p95 increased on Windows
Node 24 Wasm standard frames and Linux Node 24 native dense frames.
The largest short-run RSS increase was 4.3 MiB on Linux Node 22 native
dense frames.

#### Sustained frames and caller-owned buffers

The [initial 4,096-frame runs](perf-artifacts/depth-xyz-sustained.csv)
showed a Linux Node 24 exception. Standard fresh outputs took about
102–104 µs versus 65 µs for JS. Larger gather blocks sometimes regained
speed but raised RSS and gave inconsistent timings. The optional fifth
argument to `selectRows` instead packs survivors directly into caller
storage. It skips the index table, second pass and frame allocations.

The [final 4,096-frame comparison](perf-artifacts/depth-xyz-stream.csv)
adds `reuse` and `js-reuse` modes, both writing into two preallocated
buffers and returning the valid XYZ prefix. Each cell gives median µs /
p95 µs / peak process MiB across three fresh processes per variant.
The table shows standard frames. The CSV also covers mixed workloads.

| Platform | Tier | Previous fresh | Updated fresh | Reuse | JS fresh | JS reuse |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Windows 22 | native | 132 / 217 / 67 | 106 / 190 / 61 | 48 / 61 / 53 | 111 / 159 / 78 | 34 / 48 / 46 |
| Windows 22 | Wasm | 132 / 202 / 64 | 104 / 172 / 63 | 49 / 63 / 55 | 111 / 159 / 78 | 34 / 48 / 46 |
| Windows 24 | native | 132 / 199 / 61 | 105 / 160 / 63 | 36 / 44 / 55 | 112 / 160 / 120 | 28 / 44 / 50 |
| Windows 24 | Wasm | 134 / 195 / 63 | 102 / 180 / 64 | 36 / 51 / 57 | 112 / 160 / 120 | 28 / 44 / 50 |
| Linux 22 | native | 72 / 114 / 85 | 46 / 70 / 85 | 37 / 55 / 69 | 58 / 126 / 90 | 28 / 44 / 58 |
| Linux 22 | Wasm | 73 / 98 / 77 | 44 / 59 / 76 | 38 / 59 / 70 | 58 / 126 / 90 | 28 / 44 / 58 |
| Linux 24 | native | 119 / 167 / 77 | 95 / 132 / 76 | 36 / 55 / 72 | 60 / 123 / 128 | 28 / 44 / 62 |
| Linux 24 | Wasm | 125 / 165 / 80 | 97 / 133 / 78 | 36 / 55 / 71 | 60 / 123 / 128 | 28 / 44 / 62 |

Fresh results beat JS on all eight mixed medians. Reuse improved
median, p95 and peak over the previous library on every standard and
mixed run group. The specialized reusable JS loop still won on median.
It assumes valid dimensions, fixed bounds and separate buffers. In
separate Windows `--expose-gc` checks with 2,048 mixed frames, live
ArrayBuffer bytes stayed flat across 16 checkpoints per tier and Node
version. Collection was never forced in timed runs.

#### Reusable XYZ buffers

Run `node benchmarks/p0/depth.mjs . reuse 19200 4096 standard` on each
build and tier. Use `js-reuse` for the handwritten control. Repeat for
`mixed`, `sparse`, `dense` and `irregular`. The last uses two seeded
frames with independent depth and confidence draws to check sensitivity
to the repeating patterns above. All variants write the aligned plane
and packed XYZ prefix into reusable buffers. They return a view of the
accepted prefix. Checks outside timing compare every value and verify
buffer identity. JS assumes valid buffers and fixed thresholds.

The [400-process comparison](perf-artifacts/depth-xyz-reusable.csv)
uses 19,200 pixels, four fresh processes per case, alternating order
and one Rayon thread. Linux ran under WSL pinned to CPU 4, with default
allocator settings. The previous reusable selector checked one pixel
at a time. The new selector tests confidence first and handles eight
adjacent pixels per iteration. Clearing the whole plane in advance
helped sparse frames but added work on dense frames. The retained loop
writes each depth value once and leaves the unused XYZ suffix untouched.

Ranges below compare median timings within each of eight configurations
(Windows and Linux, Node 22 and 24, native and Wasm). Negative savings
mean the new version took longer. The JS control runs once per platform,
Node version, pattern and pass and is shared by the two tier comparisons.

| Input | New median µs | Time saved vs previous | Time saved vs JS | p95 time saved vs previous |
| --- | ---: | ---: | ---: | ---: |
| Standard | 26.7–30.9 | 22–41% | 3–14% | 8–31% |
| Mixed | 27.8–30.7 | 28–38% | 8–24% | 7–28% |
| Sparse | 18.0–25.2 | 31–47% | 10–25% | 12–50% |
| Dense | 46.5–57.1 | 2–14% | −16 to −7% | −0.1 to 28% |
| Irregular | 93.3–102.8 | 8–15% | −10 to 5% | −0.6 to 17% |

The library improved p95 in 38 of 40 cases. The two increases on Linux
Node 24 native disappeared in the [six-pass follow-up](perf-artifacts/depth-xyz-repeat.csv)
on dense and irregular frames. Handwritten JS still has lower p95 in
some cases. Median peak RSS change across cases was +0.75 MiB, ranging
from −1.7 to +4.4 MiB. Windows Node 24 Wasm dense frames still showed
+3.8 MiB on repeat. The kernel adds no frame-sized storage.
With `--expose-gc` in separate 2,048-frame Windows mixed runs, live
ArrayBuffer bytes were constant across all 16 checkpoints on each tier
and Node version. RSS includes the runtime and can vary independently.

#### Dense XYZ under CPU load

The reusable selector can process dense frames with Wasm SIMD. It checks
X, Y, depth and confidence together, then copies back aligned depth and
only the accepted XYZ values. Both transfers are timed. A flat numeric
loop, smaller unrolled groups and forcing the irregular bitwise loop
gave inconsistent dense latency or worse median time in local trials.
The SIMD path uses bounded tiles and no per-frame allocation proportional
to the point count beyond the caller's buffers.

For a local replay keep the previous built checkout in a separate
directory including its own example, JS and Wasm files. Pin the parent
to a single logical CPU before launch. Use Windows x64 Node 22.22.3
and 24.15.0 with relaxed SIMD and one Rayon thread. Substitute the
previous directory for `previous` and repeat with `contended` instead
of `solo`. The competing thread runs arithmetic on the same CPU.

```sh
node benchmarks/p0/depth-load.mjs previous solo 512 dense mixed irregular standard sparse
node benchmarks/p0/depth-load.mjs previous solo 4096 dense mixed
node benchmarks/p0/depth-load.mjs previous solo 2048 --paired dense mixed irregular
```

The initial SIMD trial used [separate processes](perf-artifacts/depth-load.csv) on CPU 4,
32 warmups and 19,200 pixels, reversing launch order across four
passes. RSS includes runtime and setup. The [paired control](perf-artifacts/depth-load-paired.csv)
uses CPU 8 and 512 warmups. Both builds process the same frame, swapping
order every four calls. Use it to compare warmed latency within a process,
not memory. The two CPU runs overlapped in part. Pinning limits where
the work runs but does not exclude other system activity. Every call
checks the plane and accepted triples against the scalar oracle outside
timing. Report medians of the four process results.

The initial trial selected SIMD immediately for a dense prefix. On
Node 24 under contention, mixed p95 over 512 calls rose from 141 to
401 µs. Requiring consecutive dense prefixes per reusable depth buffer
avoids dispatching isolated dense frames to SIMD. The [short rerun](perf-artifacts/depth-load-guard.csv)
measured 133 → 140 µs for mixed and 209 → 153 µs for dense. The fixed
JS loop still had lower short-run dense p95 at 81 µs. On Node 22 a
[12-process repeat per variant](perf-artifacts/depth-load-22-repeat.csv)
confirmed worse short-run dense p95 (71 → 92 µs) despite a better median.
On Windows x64 enable SIMD selection only on Node 24. The Windows
Node 22 candidate figures describe a rejected configuration.

The [guarded paired comparison](perf-artifacts/depth-load-final.csv)
repeats the paired command with 1,024 calls after 512 warmups.
These are Node 24 median / p95 µs for the original and guarded versions.

| Workload | Solo before | Solo after | Contended before | Contended after |
| --- | ---: | ---: | ---: | ---: |
| Dense | 56.3 / 80.0 | 41.8 / 48.2 | 55.7 / 81.2 | 41.8 / 55.6 |
| Mixed | 35.7 / 57.6 | 36.1 / 58.5 | 36.6 / 67.7 | 36.6 / 58.3 |
| Irregular | 58.3 / 65.0 | 58.4 / 64.8 | 58.4 / 67.5 | 58.4 / 68.5 |

The [final 4,096-call rerun](perf-artifacts/depth-load-sustained.csv)
used separate Node 24 processes on CPU 4 with the competing thread.
Each cell gives median µs / p95 µs / peak RSS MiB. The new dense
path uses fixed scratch space and showed about 1 MiB higher process
peak in this repeat. The JS control assumes fixed thresholds and
already validated output buffers.

| Frames | Previous Wasm | Updated Wasm | Handwritten JS |
| --- | ---: | ---: | ---: |
| Dense | 55.6 / 96.5 / 58.0 | 41.8 / 56.0 / 59.0 | 48.6 / 74.5 / 49.3 |
| Mixed | 35.7 / 69.7 / 58.6 | 35.4 / 66.7 / 58.5 | 33.2 / 55.6 / 50.1 |

Small timing differences vary with scheduling. In separate
[retention checks](perf-artifacts/depth-load-retention.csv), live
ArrayBuffer bytes were flat at all 16 checkpoints per case. Run
`node --expose-gc benchmarks/p0/depth.mjs . reuse 19200 2048 dense`
with Wasm forced and repeat for mixed. These checks perform explicit
collection and are excluded from timing and peak RSS comparisons.

#### Linux dense XYZ

Linux x64 under local Ubuntu WSL, Node 22.22.2 and 24.22.3, default
allocator. [Timing data](perf-artifacts/depth-linux.csv) covers 528
processes. Use the [Windows replay](#dense-xyz-under-cpu-load) with
`taskset -c 4` before `node`, 1,024 calls in paired mode, and the same
Wasm binaries in both checkouts. The baseline keeps the numeric loop
for dense frames. CPU 4 tests relaxed SIMD with and without a competing
thread. CPU 8 tests the final loader under contention with relaxed
SIMD and again with only the SIMD build available. Run 512 calls for
dense and mixed on CPU 8, then 4,096 for dense. Each cell below gives
median µs / p95 µs / peak RSS MiB across four separate processes.

| Contended dense, 4,096 calls | Numeric loop | SIMD selector | Handwritten JS |
| --- | ---: | ---: | ---: |
| 22, CPU 4 relaxed | 46.5 / 59.3 / 70.8 | 32.2 / 44.9 / 71.9 | 40.9 / 61.0 / 57.2 |
| 22, CPU 8 relaxed | 47.4 / 90.3 / 72.7 | 32.8 / 51.1 / 72.7 | 41.1 / 67.5 / 58.9 |
| 22, CPU 8 SIMD | 47.0 / 69.7 / 72.7 | 32.7 / 51.0 / 72.9 | 41.2 / 62.6 / 57.9 |
| 24, CPU 4 relaxed | 46.3 / 72.0 / 73.4 | 30.9 / 43.5 / 73.3 | 41.2 / 60.2 / 61.3 |
| 24, CPU 8 relaxed | 46.9 / 80.9 / 73.2 | 31.9 / 52.6 / 71.4 | 41.4 / 61.3 / 60.6 |
| 24, CPU 8 SIMD | 46.8 / 83.0 / 73.0 | 32.0 / 60.7 / 73.2 | 41.5 / 74.5 / 60.0 |

Dense median and p95 also improved for 512 calls, including Node 22
under contention. Short Node 24 p95 still trailed JS. Mixed frames
contain isolated dense frames so stay on the existing paths. Their
short Node 24 relaxed SIMD p95 on CPU 8 went from 104 to 122 µs, then
161 to 152 µs in a [12-pass repeat](perf-artifacts/depth-linux-mixed.csv).
Avoid ranking small mixed differences. The warmed paired check under
contention gave 48.4 µs for both on Node 24.

Median peak RSS changed by −1.8 to +1.1 MiB across sustained dense
comparisons. [Retention checks](perf-artifacts/depth-linux-retained.csv)
use the same 2,048-call forced-GC procedure as Windows on CPU 4.
ArrayBuffer bytes matched before and after at all 16 checkpoints per
case. Run `node --test benchmarks/p0/depth.test.mjs` with Wasm forced
for each flavor. Six tests passed per version and flavor, including
changed thresholds, partial tiles, signed zero and untouched capacity.

#### Direct Float32 selection

For a single operation, `depthFrame` calls `selectFloat32Rows` without
constructing a Float32 scope each frame. The scoped entry shares the
same validated implementation. The selector checks nonempty rectangles
without building general shape metadata, and the fresh-output and
irregular loops are separate functions. The Wasm binary, SIMD eligibility,
two-frame density guard and output capacities are unchanged.

Replay the [CPU load procedure](#dense-xyz-under-cpu-load) on CPU 4 with
the preceding scoped example and its built package as `previous`.
Use relaxed SIMD Wasm on Windows x64 Node 24.15.0 and Ubuntu WSL x64
Node 24.22.3. Run `dense` with 19,200 pixels, 32 warmups, then 512 or
4,096 calls. Each cell is the median of four fresh processes per metric,
in µs median / µs p95 / MiB peak RSS. [Individual runs](perf-artifacts/depth-short-direct.csv)
include the handwritten reusable JS control. Each frame checks both
outputs against a separate oracle and verifies buffer identity.

| Platform, load, calls | Previous | Direct | Fixed JS |
|---|---:|---:|---:|
| Windows solo 512 | 44.0 / 93.6 / 55.0 | 40.2 / 51.2 / 56.2 | 73.3 / 79.9 / 46.7 |
| Windows contended 512 | 44.2 / 151.7 / 57.5 | 40.2 / 71.4 / 58.2 | 71.8 / 78.0 / 49.3 |
| Windows solo 4,096 | 40.7 / 47.0 / 56.5 | 38.0 / 41.8 / 55.7 | 48.5 / 71.9 / 46.7 |
| Windows contended 4,096 | 41.4 / 63.0 / 58.8 | 38.5 / 47.2 / 58.4 | 48.6 / 72.6 / 49.4 |
| Linux solo 512 | 33.8 / 73.9 / 72.3 | 30.5 / 53.7 / 71.8 | 59.6 / 74.9 / 60.9 |
| Linux contended 512 | 33.7 / 86.9 / 72.2 | 30.5 / 50.2 / 71.7 | 59.4 / 67.8 / 61.3 |
| Linux solo 4,096 | 31.5 / 43.6 / 72.2 | 28.5 / 35.3 / 73.1 | 41.5 / 60.2 / 59.5 |
| Linux contended 4,096 | 37.7 / 85.2 / 73.7 | 33.2 / 60.3 / 72.2 | 45.6 / 74.1 / 61.3 |

Individual processes can still trail JS, especially under contention.
Windows short peak RSS rose by 0.7–1.2 MiB and Linux sustained solo
peak rose by 0.9 MiB. JS used less total process memory throughout.
In [separate retention runs](perf-artifacts/depth-short-retained.csv)
with `--expose-gc`, ArrayBuffer bytes matched the previous selector at
all 16 checkpoints over 2,048 calls on both systems and Linux Node
22.22.2. Final heap usage fell by 90–128 KiB. Preallocating the small
validation lists failed to lower Windows peak RSS and worsened short
p95 in a trial.

On Linux, `contended 1024 --paired mixed irregular` also lowered p95
on Node 22 and 24. Node 24 irregular median was effectively flat
(61.5 → 61.6 µs). Use `python tests/crossval/check_workflow_selection.py`
for NumPy checks including a dense prefix and an incomplete final tile.

#### Irregular XYZ selection

Use the reusable commands above. The [400-process rerun](perf-artifacts/depth-xyz-adaptive.csv)
compares the eight-pixel loop (`old`), adaptive selection (`new`) and
handwritten JS with reuse. These runs use a compact fixture builder
for every implementation. Compare peaks within this rerun.

| Input | Updated median µs | Handwritten median µs | Updated median time vs JS |
| --- | ---: | ---: | ---: |
| Standard | 26.6–28.9 | 27.4–28.9 | 0–5% lower |
| Mixed | 27.5–30.1 | 31.6–36.6 | 12–19% lower |
| Sparse | 17.6–19.9 | 22.5–24.1 | 13–26% lower |
| Dense | 45.7–47.6 | 40.9–43.9 | 8–14% higher |
| Irregular | 51.2–53.0 | 83.9–86.2 | 37–41% lower |

For irregular inputs, median time dropped 39–43% and p95 dropped
32–46% against the previous selector. The bitwise loop uses the
positive Float32 ordering and restores the first accepted triple after
using its location for rejected writes. It runs only for positive
lower bounds and at least 16 acceptance changes in a 64-pixel prefix
starting from rejected, on frames of at least 1,024 pixels. The prefix
can mispredict the remaining frame. Forcing this loop on predictable
inputs slowed them down.

Separate processes showed noisy p95 differences on predictable inputs.
For a [paired timing check](perf-artifacts/depth-xyz-paired.csv), run
`node benchmarks/p0/depth.mjs . reuse 19200 8192 irregular previous`
and repeat for the other patterns. Both builds process each frame in
the same process after 512 warmups. Reverse order every four frames.
Irregular p95 fell 42–67 µs. Other median changes ranged from −0.2
to +0.7 µs, with p95 changes from −2.1 to +3.1 µs. Do not use the
two-build process for RSS comparisons.

The [Windows Node 24 Wasm setup control](perf-artifacts/depth-xyz-setup.csv)
ran six passes of 4,096 dense frames per combination. The old fixture
created one subarray per pixel and grew a JS list of accepted values.
Peak RSS for the original scalar loop, eight-pixel loop and adaptive
selector was 62.5, 66.9 and 66.0 MiB. Building the expected results in
exact-sized typed arrays instead gave 56.7, 57.3 and 56.9 MiB. Setup
accounted for most of the earlier peak gap. The old harness still shows
it. In separate Windows mixed-runtime checks on irregular frames with
`--expose-gc`, live ArrayBuffer bytes stayed flat across 16 checkpoints
per tier and Node version. No frame-sized scratch buffer was added.

### Fused Float32 row selection

Run `node benchmarks/p0/depth.mjs . direct 19200 1024` on each tier
with one Rayon thread. Repeat with `js` and `composed`. The latter
replays the previous scope operations starting at import. The table
uses the saved pre-change application including validation as baseline.
Each cell shows previous → direct, medians of four fresh processes
alternating order on Windows x64. Both loaded tiers run the same JS
selector. Peak RSS includes the runtime and correctness checks.

| Node | Tier | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 | native | 538 → 139 | 814 → 196 | 134 → 56 |
| 22.22.3 | Wasm | 702 → 137 | 852 → 201 | 66 → 57 |
| 24.15.0 | native | 522 → 140 | 722 → 193 | 127 → 61 |
| 24.15.0 | Wasm | 672 → 141 | 810 → 193 | 68 → 62 |

Handwritten JS took 112/110 µs median and 159/153 µs p95 on Node
22/24. In a separate stage profile the old predicates and mask composition
took 236–357 µs, import 93–99 µs and export 69–73 µs. The new path
skips all three transfers of frame data across backend boundaries.

At 16,384 frames (one run each), Wasm peak RSS fell from 80 to 69 MiB
and 88 to 72 MiB. Native peaked at 68 and 71 MiB. Scanning the full
aligned output without small views reached 121 MiB on Node 24 Wasm.
Keep the 64-row gather blocks under test when changing Node versions.
In separate 4,096-frame `--expose-gc` runs, external and ArrayBuffer
bytes were flat over the last 16 checkpoints in all four configurations.
Run `node --test benchmarks/p0/depth.test.mjs` for the ordinary-mask
oracle, including partial blocks and resizable buffers.

### Scoped Float32 depth filtering

On a built checkout set `NDARX_FORCE_WASM=1` and `RAYON_NUM_THREADS=1`.
Run each mode in a fresh process, alternating order across four pairs.

```sh
node benchmarks/p0/depth.mjs . unscoped 19200 4096
node benchmarks/p0/depth.mjs . composed 19200 4096
```

These historical scoped results predate fusion. Use `composed` to replay the scope.
The unscoped control starts at import. Both use the same predicate,
32 warmup frames and an event-loop turn every eight frames. The harness
checks both outputs against an independent JS loop after each timed call,
retains the first pair and checks that subsequent outputs own fresh buffers.

Windows x64 Wasm. Each cell shows unscoped → scoped. The 4,096-frame
rows are medians of four process results. The longer rows are one pair
each. Peak RSS includes the runtime and the validation harness.

| Node | Frames | Median µs | p95 µs | Peak RSS MiB |
| --- | ---: | ---: | ---: | ---: |
| 22.22.3 | 4,096 | 719 → 683 | 1,511 → 825 | 296 → 71 |
| 24.15.0 | 4,096 | 704 → 658 | 1,410 → 773 | 391 → 74 |
| 22.22.3 | 16,384 | 691 → 648 | 828 → 759 | 379 → 79 |
| 24.15.0 | 16,384 | 683 → 630 | 829 → 745 | 529 → 83 |

Repeating both 4,096-frame commands with `node --expose-gc` gave
about 111 → 5.3 MiB of external memory after collection on each version.
Scoped external bytes were constant at the final 16 checkpoints.
This diagnostic measures retention separately from ordinary GC latency.
Longer runs still show some increase in peak RSS. These samples do not
establish a fixed process memory limit.

### Float64 preparation

Use a release build and a saved pre-change runtime with its matching
`dist`, addon, loader and Wasm files. Run each in a fresh process with
`RAYON_NUM_THREADS=1`, alternating order. For example, from the repo root
with the previous build under `target/adoption-baseline` use

```sh
node benchmarks/p0/preparation.mjs threshold previous target/adoption-baseline
node benchmarks/p0/preparation.mjs threshold direct
```

Repeat for `widen`, `clip` and `compare`, also with `NDARX_FORCE_WASM=1`.
The inputs already reside in ndarx. The threshold control copies one
column from a four-column table and boxes the cutoff. The widening
control exports Float32, converts in JS and reimports Float64. The clip
control bounds a JS copy in place and reimports it. The comparison
control uses the same contiguous array and one-element array cutoff
before and after. Each returns an independent ndarx result.

Windows x64, Node 22.22.3 and 24.15.0, native and relaxed-SIMD Wasm.
Each comparison uses medians over four fresh processes per route, 65,536 elements,
24 warmups and 192 timed calls per process. The ranges cover all four
Node/backend combinations. Positive memory savings refer to lower
peak process RSS, which includes setup and runtime storage.

| Operation | Median speedup | p95 speedup | Peak RSS saved |
| --- | ---: | ---: | ---: |
| Sliced column > scalar | 4.23–8.74× | 3.47–7.91× | 61.2–70.7 MiB |
| Float32 → Float64 | 1.88–5.59× | 2.34–3.18× | 9.2–21.4 MiB |
| Float64 clip | 1.10–2.33× | 1.04–2.33× | 6.6–46.8 MiB |
| Existing array comparison | 2.17–5.39× | 2.11–5.19× | Within 2.3 MiB either way |

The [combined benchmark](../benchmarks/p0/preparation-batch.mjs) imports
four Float32 sensors per row, widens, alternates thresholds, selects two
reordered columns and the corresponding labels, clips to [0, 4] and
exports independent Float64 buffers. The previous route clamps its JS
export in place. Both check every value, retained outputs and unchanged
inputs. Run `node benchmarks/p0/preparation-batch.mjs direct . 16384 192 4`
and replace `direct .` with `previous target/adoption-baseline` for the
control. The last argument sets jobs per event loop turn. The table
shows previous → direct, with yields and assertions outside the timer.
Use `--expose-gc` only for separate retention samples.

| Backend and Node | Rows | Jobs | Jobs per turn | Median µs | p95 µs | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Native 22 | 16384 | 192 | 4 | 737 → 379 | 1204 → 787 | 126 → 122 |
| Wasm 22 | 16384 | 192 | 4 | 1018 → 538 | 3344 → 1718 | 154 → 123 |
| Native 24 | 16384 | 192 | 4 | 786 → 392 | 1362 → 738 | 181 → 132 |
| Wasm 24 | 16384 | 192 | 4 | 921 → 550 | 2151 → 1298 | 162 → 139 |
| Native 22 | 16384 | 1024 | 4 | 718 → 357 | 1099 → 719 | 126 → 125 |
| Native 22 | 65536 | 192 | 4 | 2895 → 1356 | 4279 → 2242 | 187 → 245 |
| Native 22 | 65536 | 192 | 1 | 2680 → 1212 | 4053 → 1778 | 190 → 132 |
| Wasm 22 | 65536 | 192 | 1 | 3660 → 1946 | 7825 → 4796 | 244 → 208 |
| Native 24 | 65536 | 192 | 1 | 2704 → 1220 | 3574 → 1718 | 172 → 158 |
| Wasm 24 | 65536 | 192 | 1 | 3669 → 1963 | 6443 → 4424 | 278 → 236 |

For 65,536 rows use one job per turn in the worker. Four synchronous
jobs per turn on native Node 22 increased peak RSS by 58 MiB. A separate
repeat with the same schedule gave 187 → 245 MiB. If the final result
must be a JavaScript buffer, `direct-js . 65536 192 4` bounds the
independent export in place, avoiding the intermediate clipped array.
This took 1,370 µs median and 1,718 µs p95 at 155 MiB peak on native
Node 22. Use `np.clip` when subsequent operations consume an ndarx array.

In separate native Node 22 retention runs (1,024 jobs of 16,384 rows,
four per turn) both routes held 1,622,987 bytes of ArrayBuffers at all
seven post-collection samples per process. That observation covers JS
buffers only. It does not bound transient RSS or native storage.

### Forecast preparation

Run `node benchmarks/p0/forecast.mjs nested` after building the checkout.
Repeat with `packed` (copy the sensor window before splitting) and
`direct` (translate sensor indices to physical columns on the original
table). Set `NDARX_FORCE_WASM=1` for Wasm. Each process imports a
100,000 × 26 Float64 table per call, splits at row 80,000, selects four
of twelve readings, centers both partitions on the training means and
copies their labels. Nested slicing avoids a 9,600,000-byte intermediate
per call compared with packing. Direct indexing also avoids this copy.

Windows x64, one logical CPU, one Rayon thread. Rotate all three modes
through each position and repeat in reverse order. Six processes per
cell, three warmups then twelve timed calls per process. Values show
pooled median milliseconds / median process peak RSS in MiB. The peak
includes final output checks. Local raw runs are in
`target/slice-fast.ndjson` and `target/slice-reversed.ndjson`.

| Node | Backend | Packed | Nested | Direct |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 | Native | 18.04 / 256 | 10.56 / 197 | 13.76 / 348 |
| 22.22.3 | Wasm | 34.57 / 365 | 16.91 / 280 | 15.14 / 309 |
| 24.15.0 | Native | 18.26 / 251 | 12.63 / 192 | 12.20 / 339 |
| 24.15.0 | Wasm | 29.79 / 339 | 12.95 / 276 | 14.77 / 285 |

Nested slicing beat packing in both run orders. Direct indexing remains
competitive when physical columns are known. Node 22 Wasm favored direct
indexing in the pooled timing. Host load varied substantially between
runs, so use these as application diagnostics only. Peak RSS includes
allocator and collection effects beyond the avoided copy.

#### Alert ranking

Run `node benchmarks/p0/alerts.mjs ndarx` and repeat with `js`.
Set `NDARX_FORCE_WASM` to 0 or 1. The
[example](../examples/array-apps/alerts.mjs) ranks 8,192 four-field
alerts with repeated scores and missing values. The JS control sorts
positions with a stable comparator and gathers complete rows into an
independent Float64Array. Both processes load ndarx. Timing includes
import, ranking and output creation. Every field is checked byte for
byte after timing, including a retained first result.

Windows x64, 32 warmups and 256 calls alternating two batches with
a yield every eight calls. Each cell shows **ndarx / JS**, taking the
median over four fresh processes per mode in alternating order.

| Node | Backend | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 | native | 912 / 1,255 | 1,141 / 1,523 | 95.0 / 50.4 |
| 22.22.3 | Wasm | 1,115 / 1,239 | 1,333 / 1,436 | 66.8 / 52.1 |
| 24.15.0 | native | 906 / 1,227 | 1,097 / 1,423 | 99.4 / 54.0 |
| 24.15.0 | Wasm | 1,100 / 1,228 | 1,364 / 1,337 | 72.0 / 55.7 |

Median times improved on both tiers. Node 24 Wasm p95 was 2% higher
than JS in this run. All ndarx processes peaked above JS. In separate
`--expose-gc` runs the last seven external memory samples taken every
32 calls were constant for each ndarx configuration. This measures
retention separately from the process peak.

The initial native view plus `s.read(s.take(...))` path peaked at
144.9 / 123.8 MiB on Node 22 / 24. Direct row readback and packing
only the native score column allow private import reuse. With direct
readback, a separate four-run comparison showed native peaks of
95.0 / 99.1 MiB with packed scores vs 112.4 / 116.2 with views.
Wasm views saved 3–4 MiB over packing. Use `alternative` to reverse
the key layout choice on the active backend. Use `manual` for the previous
application branch and `ndarx` for [automatic selection](#automatic-workflow-selection).

Local NumPy 2.2.6 checks compared 336 permutations and gathered arrays
per runtime and backend, including all three Wasm builds. Permanent
[ranking tests](../tests/spec/ranking.test.ts) cover signed zero,
infinities, stable NaNs, reversed views, scoped ownership and transfers.

#### Interval energy costs

Run `node benchmarks/p0/energy.mjs diff`, then substitute `slices` and
`loop`. Use `NDARX_FORCE_WASM=1` for Wasm or 0 for native. The
[application](../examples/array-apps/energy.mjs) prices 4,096 intervals
for four meters. The slice control replaces the difference with a
subtraction of adjacent row views. Both ndarx paths use the same
broadcast multiplication and column prefix sums. The handwritten loop
combines all three operations. Timing includes validation, input import
where needed and returning independent Float64 buffers. Check every
value, input integrity and retained output ownership outside timing.

Windows x64, Node 22.22.3 and 24.15.0, one Rayon thread. Each cell gives
the median across six fresh processes in all three-mode orders. Each
process ran 32 warmups and 512 timed calls, alternating fixtures and
yielding every eight calls. Values are **slices / diff / JS loop**.

| Node | Backend | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22 | native | 315 / 252 / 88 | 493 / 369 / 124 | 176.4 / 127.7 / 79.5 |
| 22 | Wasm | 174 / 166 / 85 | 331 / 324 / 119 | 67.7 / 68.9 / 80.9 |
| 24 | native | 291 / 246 / 86 | 451 / 384 / 114 | 133.4 / 128.2 / 92.9 |
| 24 | Wasm | 161 / 159 / 87 | 326 / 322 / 104 | 67.5 / 67.6 / 94.3 |

Native medians improved 16–20%. Treat the small Node 24 Wasm difference
as inconclusive. Wasm peak RSS grew by up to 1.2 MiB. In separate
`--expose-gc` runs, the last seven external memory samples taken every
64 calls matched within each configuration for the diff path. RSS includes
runtime and allocator behavior. The loop remains fastest on this fixture.

A separate local check used 624 NumPy 2.2.6 cases per configuration
across both precisions, C-order, transposed and reversed inputs, empty
dimensions and multiple orders. All values and shapes matched. Run
`node --test examples/array-apps/energy.test.mjs` for the permanent
year-long reference calculation and recovery checks.

#### Close comparisons

Run `node benchmarks/p0/close.mjs allclose` and substitute `isclose`,
`mask` (all of isclose), `first` (first value differs) or `experimental`
(legacy allclose). Set `NDARX_FORCE_WASM` to 0 or 1. Windows x64, Node
22.22.3 and 24.15.0, 262,144 Float64 values imported before timing.
Alternate successful matches with last-element mismatches except for
`first`. Each cell is the median of three fresh processes with 16 warmups,
128 timed calls and a yield every four calls. Validate mask counts after
timing. RSS includes startup, input creation, validation and collection.

| Node | Backend | isclose µs | allclose µs (p95) | First mismatch µs | all(isclose) µs (p95) | Peak MiB, direct / mask |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 22 | native | 275 | 177 (189) | 1.2 | 306 (380) | 56.2 / 92.5 |
| 22 | Wasm | 514 | 280 (349) | 1.6 | 556 (653) | 65.5 / 90.4 |
| 24 | native | 275 | 180 (227) | 1.3 | 298 (337) | 59.1 / 95.5 |
| 24 | Wasm | 502 | 287 (308) | 1.7 | 553 (638) | 67.3 / 89.9 |

Legacy experimental allclose took 22.9–53.9 ms on this fixture. It uses
a separate entry point, array construction and JS conversion path.
Use the supported mask comparison above to isolate the benefit of direct
reduction. Results describe repeated comparisons of resident arrays.
A single mask here needs 256 KiB. Process peak differences across 144
calls include allocator and garbage collector behavior.

Separate local checks used 300 generated NumPy 2.2.6 cases per Node
version on native and all three Wasm flavors. Both the mask and verdict
matched across Float32 and Float64, including rank-three broadcasts.
In a 1,024-batch scope check, each batch compared a borrowed 65,536-value
Float64 vector against a fresh import with alternating final mismatches.
The last three post-GC external memory samples (every 256 calls) matched
within each Node/backend combination. These checks used temporary fixtures.
The [permanent tests](../tests/spec/close.test.ts) cover reference order,
tolerance boundaries, views, scoped handles and special values.

#### Projection square overflow

Run `node benchmarks/p0/workflow-offsets.mjs native` and repeat with
`wasm`. The last record checks two opposite 2⁵¹³ spikes in 4,096 samples.
Relative centering recovers 2¹⁰¹⁵ exactly. Default squaring overflows.
[Projection tests](../tests/spec/projection.test.ts) cover a non-power-of-two
row count, fractional centers, wide native and JS kernels, NaNs and actual
overflow. The retry uses scalar scratch and rereads only for failed outputs.

The [Windows x64 sweep](perf-artifacts/projection-overflow-windows.csv)
compared the previous and updated compiled projection modules with the
same loader. Use one Rayon thread and alternate order for four fresh
processes per build, tier and case. Run
`node benchmarks/p0/wide-projection.mjs fused 4 2 4096 1024`,
then substitute `clock 4 2 4096 512` and `fused 16 32 4096 96`.
These time the unaffected paths. The spike probe checks accuracy only.

Across Node 22.22.3 and 24.15.0, native and Wasm, ordinary 4×2 median
time changed by at most 0.2 µs. Wide medians were flat or lower.
Median peak process RSS changed by at most 0.2 MiB across all cases.
Native clock p95 rose in the first sweep. In [eight more pairs](perf-artifacts/projection-clock-repeat-windows.csv)
at 2,048 calls, Node 22 p95 moved from 100.3 to 99.8 µs and Node 24
from 97.0 to 98.8 µs. Median changes were within 0.3 µs.

#### Projection and forecast checks

Windows x64 Node 24.15.0, CPU 4, one Rayon thread. The
[156 fresh processes](perf-artifacts/relative-projection-windows.csv)
ran serially, reversing method order on alternating passes. Cells show
the median of six process medians in µs, p95 in µs and peak RSS in MiB.
The CPU pin also restricts background compilation and GC. Compare within
each row. The native and Wasm builds use the same relative centering loop.

| Workflow, control → candidate | Native | Wasm |
| --- | --- | --- |
| Ordinary 4×2, previous → current | 20.7 / 26.6 / 51.2 → 20.7 / 28.9 / 51.4 | 20.5 / 26.9 / 53.0 → 21.0 / 27.3 / 53.0 |
| Ordinary 16×32, previous → current | 235 / 319 / 51.0 → 234 / 275 / 51.1 | 877 / 1070 / 53.8 → 880 / 1024 / 54.1 |
| Clock 4×2, pre-shifted → precision option | 99 / 112 / 52.0 → 94 / 106 / 51.0 | 99 / 112 / 53.5 → 94 / 110 / 52.9 |
| Clock 16×32, pre-shifted → precision option | 3041 / 3814 / 52.2 → 1559 / 1957 / 51.2 | 2964 / 3409 / 54.0 → 1558 / 1971 / 53.0 |
| Float32 4×2, manual widening → recipe | 22.0 / 29.6 / 52.3 → 22.7 / 31.0 / 52.4 | 22.5 / 29.6 / 54.3 → 22.8 / 29.9 / 54.3 |
| Forecast, warning enabled → validated | 311 / 697 / 129.6 → 313 / 663 / 129.1 | 221 / 934 / 66.3 → 221 / 933 / 66.2 |

The exact clock controls subtract the epoch outside timing. The fixture
has constant projected energy and triggers a shifted-energy rescan on
the ordinary path. The precision option accumulates corrected scores
once. This speedup is specific to that fixture. Ordinary short p95 and
the generic packet wrapper showed small increases. Peak differences
below 1 MiB are inconclusive. The warning-free forecast control measured
312 / 711 / 129 native and 219 / 908 / 66 Wasm. Earlier unpinned runs had
variable tails, especially on wide Wasm projections and native forecasts.

To replay, build the previous checkout separately and set `NDARX_PRIOR`
to its absolute package directory. Compile `npm run recipes -- project`.
Use `NDARX_FORCE_WASM=0` or `1` and matching `NDARX_EXPECT_TIER`.

- Run `node benchmarks/p0/wide-projection.mjs prior 4 2 4096 2048`
  with modes `prior`, `fused`, `relative` (pre-shifted) and `clock`
  (absolute timestamps with the option). Repeat with `16 32 4096 256`.
  On 4×2 also run `recipe` and `packet` (manual scratch). Both load
  the same compiled demo and return owned Float64 outputs.
- Set `NDARX_APP_ROUNDS=1024` and run
  `node benchmarks/p0/forecast-comparison.mjs native-checked` with
  suffixes `checked`, `validated` and no suffix, then repeat for wasm.
  The first two request the same conditioning check. The latter of
  those two also enforces the warning and holdout limits.
- Run `node benchmarks/p0/projection-range.mjs native` and repeat for
  wasm. The clock checks require exact energy for both orders and all
  five shapes. The uncorrected default remains a compatibility control.

#### Automatic sensor projection

[Example and eligibility](development.md#scoped-float64-computation).
Windows x64, one Rayon thread, two alternating 4,096×4 inputs and 4×2
weights. Each cell is before → after, taking the median of four
fresh-process runs per build with alternating order. Each process warms
up 32 times, times 512 calls and yields every eight calls. Peak RSS
includes the runtime. The scoped and ordinary paths return owned arrays.

| Node | Backend | Path | Median µs | p95 µs | Peak MiB |
| --- | --- | --- | ---: | ---: | ---: |
| 22.22.3 | native | ordinary | 107.7 → 76.2 | 170.2 → 126.2 | 114.4 → 111.5 |
| 22.22.3 | native | scoped | 76.2 → 34.8 | 134.7 → 80.5 | 74.4 → 54.3 |
| 24.15.0 | native | ordinary | 111.1 → 72.3 | 196.5 → 138.1 | 126.4 → 91.7 |
| 24.15.0 | native | scoped | 73.5 → 31.5 | 138.3 → 61.0 | 75.9 → 60.1 |
| 22.22.3 | Wasm | ordinary | 112.0 → 69.2 | 544.2 → 172.6 | 119.8 → 87.2 |
| 22.22.3 | Wasm | scoped | 84.1 → 41.1 | 194.5 → 89.9 | 82.9 → 54.3 |
| 24.15.0 | Wasm | ordinary | 100.3 → 66.1 | 485.3 → 160.3 | 130.0 → 94.2 |
| 24.15.0 | Wasm | scoped | 75.2 → 37.4 | 224.7 → 91.3 | 81.3 → 62.0 |

The direct raw-buffer helper still led at 18.7–27.6 µs. In the mixed
Wasm fit, signal and summary run, summary medians fell from 88 to 48 µs
on Node 22 and 80 to 48 µs on Node 24. Shared peaks fell from 81.7 to
67.0 and 83.9 to 78.1 MiB respectively. Isolated fit medians stayed
within 2.7%. Node 24 native fit p95 increased from 293 to 341 µs.
Eight more alternating pairs at 1,024 rounds gave 244 vs 253 µs,
medians 171.6 vs 172.2 µs and peaks 124.9 vs 126.2 MiB. Tail parity
for unrelated work remains uncertain.

Run `node benchmarks/p0/composed-summary.mjs . chain`, then substitute
`scoped` and `fused`. Set `NDARX_FORCE_WASM=1` for Wasm and 0 for native.
Replace the dot with a saved prior build root for baseline timings.
Use that root with `verify` to compare centers, scores and energies
against the current build (2,090 cases per backend). For controls use
`NDARX_APP_ROUNDS=512` with `node benchmarks/p0/applications.mjs native fit`,
`native-scoped fit`, `wasm fit` and `wasm mixed` in each build.

#### Ordinary sensor composition

Historical baseline before automatic sensor projection.

Run `node benchmarks/p0/composed-summary.mjs . chain` with one Rayon thread.
Replace `.` with a saved build root for the control, or use `profile` to
time import, axis mean, subtraction, matmul, self-multiply, axis mean and
export separately. The `fused` mode runs the dedicated helper. This probe
uses the ordinary public API on **both** backends. The broader application
comparison uses a scope on Wasm.

Windows x64, 4,096 × 4 Float64 samples and a fixed 4 × 2 projection.
Each cell shows the previous build → updated build, aggregated as medians
of four fresh processes in alternating order. Each process alternated two
inputs for 32 warmups and 512 timed jobs, yielding every eight jobs.
Every output matched the fused reference exactly for these inputs.
Run `node benchmarks/p0/composed-summary.mjs target/chain-before verify`
with a saved baseline build at that path. On both Node versions all
2,090 native shapes matched that build byte for byte for the center,
scores and summary, including signed zeros and short final tiles.

| Backend | Median µs | p95 µs | Peak RSS MiB |
| --- | ---: | ---: | ---: |
| Native 22.22.3 | 191.9 → 106.6 | 264.4 → 143.8 | 122.8 → 114.0 |
| Native 24.15.0 | 195.5 → 112.4 | 262.6 → 144.6 | 128.6 → 122.8 |
| Wasm 22.22.3 | 108.7 → 96.2 | 501.1 → 444.6 | 119.2 → 118.7 |
| Wasm 24.15.0 | 97.6 → 94.2 | 467.9 → 437.4 | 135.4 → 130.0 |

The native chain skips a 128 KiB centered matrix and a 64 KiB square
matrix per job. It uses a 16 KiB stack tile and retains the 64 KiB
scores for independent readback. Peak RSS depends on collection timing.
Two Node 24 processes reached 136 MiB. In two 2,048-job repetitions of
`applications.mjs native summary`, Node 24 peaks were 128–133 MiB versus
129–130 MiB before. There is no consistent long-run RSS win on that host.

A prototype that staged every import in JS slowed regression training by
about 25%. Keeping native imports eager avoided that second copy. In
four alternating process pairs of `applications.mjs native fit` at 128 jobs,
median latency moved from 169 to 153 µs on Node 22 and 165 to 173 µs on
Node 24. A 512-job repeat put Node 24 fit within 1 µs of baseline
at the median. Recheck fit alongside the summary when changing import dispatch.

#### Raw packet cleaning

Run [clean-comparison.mjs](../benchmarks/p0/clean-comparison.mjs) from a
built checkout. Each job starts with raw Float64 readings and returns a
fresh flat Float64Array. The original scoped paths import the packet,
construct a finite mask, gather and read back. Both direct modes use
the same JS helper after loading the indicated backend. The handwritten
JS control counts and copies in two passes. The direct helper uses a
96-value scratch tile and copies accepted prefixes to an exact-sized
unpooled allocation. An earlier direct scatter matched JS median time
but peaked at 114 MiB with Node 24 Wasm over 512 requests.

```powershell
$env:RAYON_NUM_THREADS = '1'
foreach ($peer in 'js','native','native-direct','wasm','wasm-direct') {
  node benchmarks/p0/clean-comparison.mjs $peer 2048
  node benchmarks/p0/clean-comparison.mjs $peer 1536 mixed
}
```

Windows x64, Node 22.22.3 and 24.15.0. Median of three fresh processes
per case with alternating order and 32 warmups. Each cell reports
median µs / p95 µs / peak process RSS MiB. Validation after each job
checks every value and independent storage. Peak RSS includes fixtures,
runtime, validation and GC. Fixed packets contain 4,096 × 8 readings,
75% finite. Mixed packets cycle through 128, 4,096, 1,024, 8,192,
4,095 and 4,096 rows with approximately 100%, 75%, 0%, 90%, 10% and
50% finite readings respectively.

| Input | Mode | Node 22 | Node 24 |
| --- | --- | ---: | ---: |
| Fixed | js | 101/129/76 | 99/123/115 |
| Fixed | native | 253/326/126 | 258/327/177 |
| Fixed | native-direct | 76/126/59 | 75/106/73 |
| Fixed | wasm | 194/249/89 | 209/261/94 |
| Fixed | wasm-direct | 76/108/73 | 76/112/63 |
| Mixed | js | 73/205/79 | 70/198/121 |
| Mixed | native | 155/443/125 | 158/442/131 |
| Mixed | native-direct | 62/163/70 | 61/170/76 |
| Mixed | wasm | 177/391/81 | 171/418/71 |
| Mixed | wasm-direct | 61/161/71 | 60/168/73 |

Mixed Node 24 Wasm peaks varied. Six further alternating pairs gave
64 MiB direct versus 71 MiB scoped. Individual direct runs ranged
from 63 to 74 MiB. Treat small differences as inconclusive. The helper
discards row boundaries and cannot replace aligned feature filtering.

#### Reusable cleaning buffers

For independent readings, compare the one-argument owned path with the
two-argument borrowed prefix. Run `node benchmarks/p0/clean-comparison.mjs native-reuse 2048`
and repeat with `1536 mixed`. Substitute `native-direct`, `wasm-reuse`
and `wasm-direct` for the other cases. Each reuse process allocates
one destination before timing, sized for its largest packet. Every
call verifies the result against typed-array filtering outside timing.
The two tiers run the same JS loop. Inputs and warmups match the
[original cleaning comparison](#raw-packet-cleaning).

Windows x64, Node 22.22.3 and 24.15.0. Median of six fresh processes
per mode with rotating and reversed order. Cells give median µs / p95 µs
/ peak process MiB. The [144 process results](perf-artifacts/clean-reuse-windows.csv)
also include the previous compiled one-argument helper as `before`.

| Node and tier | Fixed owned | Fixed reuse | Mixed owned | Mixed reuse |
|---|---:|---:|---:|---:|
| 22 native | 79.6 / 123 / 84 | 19.0 / 32 / 61 | 63.8 / 172 / 84 | 16.5 / 41 / 65 |
| 22 Wasm | 79.7 / 152 / 85 | 19.1 / 26 / 63 | 64.8 / 179 / 83 | 16.6 / 44 / 66 |
| 24 native | 80.3 / 146 / 74 | 19.3 / 24 / 54 | 62.1 / 173 / 77 | 16.4 / 41 / 60 |
| 24 Wasm | 81.3 / 145 / 76 | 19.2 / 26 / 54 | 62.4 / 175 / 75 | 16.3 / 41 / 60 |

Owned median time increased at most 2% against the old helper. Peak RSS
varied between processes. For fixed Node 24 Wasm the median peak was
70 versus 77 MiB before in [12 alternating pairs](perf-artifacts/clean-owned-repeat-windows.csv)
and 70 versus 77 MiB in [eight longer pairs](perf-artifacts/clean-owned-sustained-windows.csv).
The shorter repeat had p95 of 145 versus 140 µs and the longer one
153 versus 155 µs. Avoid inferring consistent savings for owned output.
A discarded attempt to cache the previous tile view raised the fixed
Node 24 Wasm median peak to 129 MiB. Keep owned allocation separate
from caller-managed streaming storage.

#### Least-squares diagnostics

Use a saved pre-change build under `target/diag-before`. On each backend
run the following in separate processes, alternating forward and reverse
order with `RAYON_NUM_THREADS=1`. The design and targets are resident.
The [benchmark](../benchmarks/p0/lstsq-diagnostics.mjs) fits 4,096 rows
and four balanced orthogonal predictors. Checks and coefficient export
are outside timing. The diagnostic call includes exporting the spectrum.

```sh
node benchmarks/p0/lstsq-diagnostics.mjs plain target/diag-before
node benchmarks/p0/lstsq-diagnostics.mjs plain .
node benchmarks/p0/lstsq-diagnostics.mjs diagnostics .
```

Windows x64, normal scheduling, 32 warmups and 512 timed calls. Triples
are previous / current plain / current with diagnostics, taking the
median across four processes per case. Coefficients matched exactly.

| Backend | Node | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | --- | --- | --- |
| native | 22 | 74.0 / 73.5 / 74.8 | 85.5 / 80.4 / 85.2 | 45.2 / 45.2 / 45.8 |
| native | 24 | 73.5 / 73.4 / 75.5 | 103.1 / 103.0 / 113.6 | 48.6 / 48.6 / 47.9 |
| wasm | 22 | 67.4 / 66.2 / 68.8 | 85.5 / 79.1 / 84.3 | 52.8 / 53.2 / 53.6 |
| wasm | 24 | 49.6 / 49.7 / 52.2 | 83.9 / 67.4 / 75.8 | 54.2 / 57.4 / 57.6 |

Peak RSS includes runtime and GC. Short runs on one pinned CPU showed
Node 24 Wasm p95 of 86.8 / 93.6 / 164.1 µs. Repeating on that CPU with
4,096 calls (append `4096` to each command) across six fresh processes
gave medians of 67.1 / 67.4 / 70.4 µs, p95 of 73.3 / 72.9 / 76.7 µs
and peak RSS of 61.0 / 61.0 / 61.9 MiB. The opt-in report has a small
allocation and timing cost. Short-run tail latency remains variable.

#### Element filtering

Compare a saved build (dist, loader, native addon and wasm-dist) with the
current build. Run each combination in a fresh process on the same CPU.
Set `NDARX_FORCE_WASM=1` for Wasm or `0` for native and verify the tier.

```sh
node benchmarks/p0/boolean-filter.mjs mask target/mask-original 8192 75 1536
node benchmarks/p0/boolean-filter.mjs mask . 8192 75 1536
node benchmarks/p0/boolean-filter.mjs clean . 8192 75
node benchmarks/p0/boolean-filter.mjs sum . 8192 75
node benchmarks/p0/boolean-filter.mjs rows . 8192 75
```

The input is a resident 8,192 × 8 Float64 table with about 75% valid
values. `mask` times only the selection with an existing element mask.
`clean` includes scoped mask creation, selection, readback and release.
`sum` reduces the selection to a scalar using exactly representable inputs.
`rows` exercises the unchanged row kernel as a control. Check every result
after timing and retain the first across the run. Peak RSS includes those
checks, readbacks, allocator reuse and GC. The harness yields between
jobs without forcing collection.

Windows x64 Wasm on one logical CPU. Each pair is previous / current,
medians over three fresh processes per build with alternating order,
16 warmups per process. The long run checks for delayed finalization.

| Node | Mode | Jobs | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | --- | --- | --- | --- |
| v22.22.3 | mask | 192 | 954.1 / 131.2 | 1217.1 / 194.7 | 111.1 / 107.6 |
| v22.22.3 | sum | 192 | 992.0 / 163.7 | 1266.6 / 290.8 | 100.8 / 107.9 |
| v22.22.3 | clean | 192 | 1216.0 / 376.8 | 1921.5 / 609.7 | 105.8 / 82.1 |
| v24.15.0 | mask | 192 | 854.4 / 160.8 | 1053.1 / 374.3 | 123.3 / 115.1 |
| v24.15.0 | sum | 192 | 897.4 / 191.6 | 1244.2 / 437.5 | 110.9 / 96.5 |
| v24.15.0 | clean | 192 | 1100.0 / 390.5 | 1471.0 / 641.5 | 123.8 / 116.8 |
| v22.22.3 | mask | 1536 | 898.0 / 124.4 | 1063.9 / 204.0 | 151.0 / 114.6 |
| v24.15.0 | mask | 1536 | 797.4 / 150.8 | 955.8 / 244.6 | 157.1 / 121.0 |
| v22.22.3 | sum | 1536 | 922.7 / 156.6 | 1346.0 / 260.9 | 127.8 / 114.5 |

The dense kernel removes both input snapshots and reserves the output
once. For 65,536 Float64 elements that avoids 576 KiB of input copies
per call. Leaving the result in Wasm until GC raised Node 24 peak RSS
from 160 to 181 MiB in the first long trial. Moving large standalone
results to private JS storage costs a copy but lets Wasm reuse the
allocation immediately. Scoped outputs already have explicit cleanup.
Peak RSS varies between processes and the figures are local observations.
The Node 22 filter-then-sum case increased peak RSS by 7.1 MiB over
192 jobs and saved 13.3 MiB over 1,536 jobs. Recheck both durations
before changing the private vector allocation thresholds.

#### Quality filtering

Run `node benchmarks/p0/forecast.mjs` with `indices`, `mask` and `reuse`
as separate arguments in fresh processes on the same build and host.
The [forecast comparison](workflow-comparison.md#reusable-forecast-preparation)
covers importing, centering, fitting and scoring together.
Set `NDARX_FORCE_WASM=1` for Wasm. The same 100,000-row table now has
one invalid observation per five rows. All three modes check the selected
readings, flags and target, keep 64,000 training and 16,000 test rows,
and center using training data only. The final iteration checks every
label and centered feature against its original row number.

`reuse` writes valid readings and targets into bounded staging storage
before importing each partition. The earlier two controls remain available.
`indices` builds a JS index list per partition and calls `take` for
features and targets. `mask` creates one boolean vector per partition
and uses it for both. Gathering columns during filtering avoids the
3,200,000-byte intermediate of selecting four features on all rows.
The initial two-step mask experiment in `target/quality-rows.ndjson`
had higher median peaks on two configurations and was dropped.

Windows x64, one logical CPU and one Rayon thread. Each round runs
indices, mask, mask, indices, then the reverse ordering of the modes.
Repeat with the starting mode and runtime order reversed. Eight fresh
processes per cell, three warmups and twelve timed preparations per
process. Times are pooled medians. RSS includes final verification.
Each pair shows indices → mask. Raw data is in
`target/quality-fused.ndjson` and `target/quality-reverse.ndjson`.

| Node | Backend | Time, ms | Median peak, MiB | Highest peak, MiB |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 | Native | 37.51 → 8.93 | 204.5 → 178.9 | 325.2 → 271.8 |
| 22.22.3 | Wasm | 23.22 → 13.30 | 281.7 → 276.4 | 301.9 → 283.0 |
| 24.15.0 | Native | 37.95 → 11.51 | 247.3 → 190.0 | 332.2 → 279.3 |
| 24.15.0 | Wasm | 22.30 → 12.08 | 298.7 → 280.3 | 314.1 → 286.3 |

Timing favored the mask in both rounds. Native Node 22 peak RSS varied
enough that the median increased in the second round alone. Treat these
as local whole-request results for 80% retention. They do not establish
a memory bound or predict the best strategy for sparse masks.

#### Seeded sensor populations

Run `node examples/array-apps/populations.mjs` to replay the default 64
populations with seed 20261218. Each uses 4,096 training and 8,192
calibration rows, then 16,384 healthy rows and 4,096 readings per
positive load shift. Each split has its own stream. Temperature, load,
spread, noise and signed coupling vary between populations. Sensor
selection and the 1% target stay fixed. The workspace holds 16,384
five-column rows (640 KiB). Draw two normals per row and expand the
readings backwards in that storage. After calibration, count alerts
directly to avoid allocating 224 KiB of scores per population.

| Load shift in noise SD | Alerts in 64 populations | Pooled rate | Range across populations | 512-population rate |
| --- | ---: | ---: | ---: | ---: |
| Healthy | 10,844 / 1,048,576 | 1.034% | 0.745–1.422% | 1.012% |
| +2 | 53,700 / 262,144 | 20.48% | 16.50–23.29% | 20.47% |
| +4 | 227,608 / 262,144 | 86.83% | 83.52–89.31% | 86.65% |
| +6 | 261,872 / 262,144 | 99.90% | 99.78–100% | 99.89% |

The longer run includes the first 64 populations. All four runtime
configurations produced the same alert counts. With known population
moments the squared distance follows a noncentral chi-square law with
two degrees of freedom and noncentrality equal to the squared shift.
The independent mixture calculation in `populations.test.mjs` gives
1%, 20.39%, 86.66% and 99.90%. Fitting on finite samples adds variation.
This checks the simulation under its Gaussian assumptions. Field data
can have different noise, temporal dependence or drift.

Run `node benchmarks/p0/seeded.mjs public sustained` and substitute
`previous` for the original simulator's LCG and Box-Muller pair.
Both use identical population parameters, dimensions, storage and
detector operations. They generate different innovations. Each process
discards 12 warmups, measures 512 populations and yields between them.
The generation timer includes stream setup and 81,920 normal draws.
The full timer also includes feature expansion, screening, fitting,
calibration and scoring. Windows x64, one logical CPU and one Rayon
thread, two fresh processes per mode in balanced order. Values show
previous to public pooled median time and median process peak RSS.

| Runtime | Generation ms | Full population ms | Peak RSS MiB |
| --- | ---: | ---: | ---: |
| Node 22.22.3 native | 1.496 to 1.123 | 2.749 to 2.363 | 99.7 to 99.3 |
| Node 22.22.3 Wasm | 1.527 to 1.129 | 2.889 to 2.553 | 92.8 to 89.2 |
| Node 24.15.0 native | 1.732 to 1.069 | 2.986 to 2.363 | 101.2 to 99.4 |
| Node 24.15.0 Wasm | 1.743 to 1.077 | 3.113 to 2.440 | 97.4 to 96.2 |

Peak RSS includes startup, model allocations and garbage collection.
It varied between runs. An earlier 512-population run measured 4.2 MiB
higher peak RSS on Node 22 native and lower peaks elsewhere. Treat
small memory differences as inconclusive. The avoided score allocation
is a reduction in bytes allocated per iteration.

#### Sensor screening

Run `node benchmarks/p0/correlation.mjs public .` after building.
Copy the same `examples/array-apps/anomaly.mjs` and `calibration.mjs`
into the previous built checkout for
`node benchmarks/p0/correlation.mjs experimental <old-root>`.
The previous workflow uses experimental `corrcoef` on a transpose,
projects retained columns in JS and trains the covariance detector.
The public path screens columns directly, factors the retained correlation
matrix and scales the factor. It reads original batch columns in place.

Each cycle screens and fits 32,768 five-sensor rows and scores eight
alternating healthy and faulty batches of 4,096 observations. Check all
scores against the independently fitted two-sensor model outside the
timer. Windows x64, one logical CPU and one Rayon thread, four fresh
processes per mode in balanced order. Discard five warmups and measure
20 cycles each. Values show previous to public pooled median times and
median process peak RSS including startup and validation.

| Runtime | Screen and fit ms | Eight batches ms | Full cycle ms | Peak RSS MiB |
| --- | ---: | ---: | ---: | ---: |
| Node 22.22.3 native | 14.993 to 2.030 | 0.782 to 0.632 | 15.808 to 2.680 | 100.3 to 81.4 |
| Node 22.22.3 Wasm | 9.737 to 2.518 | 0.931 to 0.734 | 10.632 to 3.291 | 102.2 to 68.2 |
| Node 24.15.0 native | 15.067 to 2.101 | 0.789 to 0.707 | 15.855 to 2.839 | 92.3 to 83.5 |
| Node 24.15.0 Wasm | 9.450 to 2.321 | 0.941 to 0.810 | 10.395 to 3.191 | 110.2 to 86.5 |

Maximum absolute score difference was 2.78e-13 or less in all runs.

The seeded application in `node examples/array-apps/calibration.mjs`
kept columns 0 and 3. It rejected a temperature duplicate, a constant
and a reversed noisy load channel. Both models flagged 864 of 100,000
healthy readings and detected 8,642 of 10,000 injected load shifts.
The experiment covers this fault type on synthetic data. Performance
depends on feature count and the number of retained columns.

#### Missing channel calibration

Run `node benchmarks/p0/channel-calibration.mjs native . axis` and
substitute `packed` for the manual loop. Repeat with
`NDARX_FORCE_WASM=1` and `wasm`. Both modes check for saturation,
calibrate 4,096 × 8 readings and count alarms in 256 held-out frames.
The former loop uses one reusable JS column. The axis mode imports
the table in a Float64 scope and exports both levels together.
The diagnostic `unscoped` mode raised peak RSS in the initial trial.

Windows x64, one Rayon thread, 32 warmups then 128 timed jobs per
process. Cells show packed → scoped axis, median of four processes
with alternating order. All 48 processes matched the reference
thresholds, missing-channel markers and alarm counts. Peaks include startup.

| Node | Backend | Median µs | p95 µs | Peak MiB |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 | Native | 307.5 → 155.8 | 409.8 → 189.5 | 50.1 → 48.2 |
| 22.22.3 | Wasm | 354.3 → 192.1 | 545.5 → 268.9 | 52.6 → 51.5 |
| 24.15.0 | Native | 267.4 → 144.9 | 340.3 → 198.4 | 54.1 → 52.1 |
| 24.15.0 | Wasm | 308.2 → 185.3 | 444.9 → 265.6 | 58.0 → 55.6 |
| 26.15.1 | Native | 199.7 → 140.7 | 290.6 → 189.9 | 53.6 → 52.1 |
| 26.15.1 | Wasm | 250.9 → 172.9 | 371.0 → 245.8 | 58.3 → 56.4 |

##### Linux calibration controls

Append `median` to either command above to compare scoped
`nanmedianAlong` with per-column packing and scalar `median`. The
default `percentiles` case computes levels 50 and 99 together and counts
alarms above the 99th percentile. The median case counts above level 50.

Ubuntu 24.04 x64 under WSL, release native and relaxed SIMD Wasm,
one Rayon thread, eight alternating fresh-process pairs per cell
with normal scheduling and eight with the whole process pinned to CPU 4
(`taskset -c 4`). Same warmup and sample counts as Windows. The first
three measures show packed → scoped with normal scheduling. The last
three show pinned changes relative to packed, where negative means lower.
Each measure is the median of eight process observations.

| Node | Tier | Operation | Median µs | p95 µs | Peak MiB | Pinned median | Pinned p95 | Pinned peak Δ MiB |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 22.22.2 | native | nanmedian | 147.0 → 100.5 | 178.1 → 124.6 | 66.3 → 65.7 | -30.2% | -37.2% | -4.57 |
| 22.22.2 | native | nanpercentile | 193.7 → 121.2 | 288.2 → 146.9 | 67.8 → 63.4 | -37.2% | -40.0% | -3.29 |
| 22.22.2 | wasm | nanmedian | 169.1 → 124.8 | 215.0 → 199.0 | 67.2 → 68.2 | -26.1% | -17.3% | 0.16 |
| 22.22.2 | wasm | nanpercentile | 238.0 → 149.7 | 384.1 → 230.3 | 70.7 → 67.6 | -37.4% | -37.4% | -3.57 |
| 24.22.3 | native | nanmedian | 117.8 → 98.4 | 153.1 → 136.6 | 69.2 → 68.4 | -18.3% | -10.5% | -1.10 |
| 24.22.3 | native | nanpercentile | 161.1 → 118.2 | 225.9 → 153.2 | 70.1 → 68.2 | -26.8% | -37.1% | -2.75 |
| 24.22.3 | wasm | nanmedian | 135.2 → 129.2 | 196.6 → 194.1 | 72.9 → 71.3 | -2.4% | -0.9% | -1.67 |
| 24.22.3 | wasm | nanpercentile | 209.4 → 153.1 | 353.2 → 231.0 | 76.5 → 71.3 | -23.9% | -52.7% | -3.08 |
| 26.15.1 | native | nanmedian | 137.0 → 105.1 | 188.2 → 136.2 | 73.3 → 71.4 | -23.0% | -8.4% | -0.56 |
| 26.15.1 | native | nanpercentile | 177.4 → 126.0 | 267.5 → 165.8 | 75.0 → 71.6 | -27.1% | -40.0% | -0.08 |
| 26.15.1 | wasm | nanmedian | 142.8 → 121.6 | 215.9 → 199.2 | 76.3 → 75.3 | -14.6% | -4.2% | 1.35 |
| 26.15.1 | wasm | nanpercentile | 207.0 → 146.5 | 308.7 → 235.7 | 80.9 → 76.1 | -27.8% | -30.9% | -5.10 |

All 384 processes recorded zero threshold error, exact alarm counts and
missing-channel markers, unchanged inputs and stable retained results.
Each Node/backend combination also passed 1,937 percentile and NumPy
cross-validation tests, including singleton level axes and all-missing slices.

The two-level workflow improved all three aggregate measures across both
scheduling conditions. The smallest pinned RSS difference was under 0.1 MiB.
For median alone, Wasm peak RSS varied in both directions and Node 24 Wasm
p95 was effectively flat. Individual pairs varied. These process peaks include
startup and do not measure retained memory. Apple Silicon remains unverified.

##### Wasm median controls

The preceding Linux table predates the scope and readback changes.
For the follow-up, set `NDARX_FORCE_WASM=1` and `RAYON_NUM_THREADS=1`.
Run `node benchmarks/p0/channel-calibration.mjs wasm . axis median 128`
with the prior and current built roots, then use `packed` on the current
root. The packed control benefits from the scalar cleanup too. Supply
`4096` for sustained timing or replace `median` with `percentiles` for
the two-level control. Keep forced GC and allocation tracing separate.

Relaxed SIMD, 32 warmups, 12 fresh processes per variant for short runs
and six for sustained runs. Linux rotates through all six orders of the
three variants. Windows alternates prior and current axis modes. Values
are medians of process measurements, prior → current, normal scheduling.

| Host | Node | Jobs | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: | ---: |
| Windows | 22.22.3 | 128 | 140.3 → 123.9 | 257.4 → 143.4 | 51.5 → 51.3 |
| Windows | 24.15.0 | 128 | 131.2 → 121.8 | 179.4 → 152.1 | 55.5 → 55.4 |
| Windows | 26.15.1 | 128 | 117.0 → 108.1 | 169.3 → 128.1 | 56.3 → 56.0 |
| Linux WSL | 22.22.2 | 128 | 136.2 → 113.3 | 252.7 → 144.8 | 65.9 → 66.7 |
| Linux WSL | 24.22.3 | 128 | 126.1 → 113.3 | 180.2 → 144.4 | 71.9 → 71.5 |
| Linux WSL | 26.15.1 | 128 | 123.2 → 109.4 | 198.8 → 135.3 | 74.6 → 74.1 |
| Linux WSL | 22.22.2 | 4,096 | 118.6 → 111.1 | 164.6 → 143.4 | 74.3 → 74.4 |
| Linux WSL | 24.22.3 | 4,096 | 117.3 → 106.5 | 172.7 → 143.6 | 74.8 → 76.1 |
| Linux WSL | 26.15.1 | 4,096 | 110.3 → 104.0 | 146.3 → 143.5 | 78.5 → 80.0 |

In the 128-job Linux runs, manual packing took 178.9, 134.5 and
144.8 µs with p95 of 273.9, 196.4 and 205.3 µs respectively.
Its peaks were 68.0, 71.9 and 74.6 MiB. In the longer runs the
packed peaks were 71.2, 77.2 and 77.3 MiB. Peak RSS includes startup,
compiler activity and allocator behavior. The savings depend on duration.
The two-level control improved median and p95 on all six host/runtime pairs.
All cases matched the sorted reference exactly and passed ownership checks.

With `taskset -c 4` on Linux, median and p95 improved on all three
versions at both durations. Node 24 p95 fell from 397.6 to 274.1 µs
at 128 jobs and from 162.3 to 148.6 µs at 4,096 jobs. Pinned sustained
peak RSS changed by +2.52, +1.09 and −1.35 MiB on Node 22/24/26.
The production code makes no changes to CPU affinity or GC settings.

Separate Linux diagnostics summed V8 `--trace-gc-nvp` allocated bytes
through the last reported collection over 4,096 jobs, including startup.
Node 22/24/26 totals fell from 98.5/99.2/99.5 to 77.7/76.1/76.4 MiB.
Packed totals were 83.2/83.0/84.3 MiB. These are approximate allocation
volumes, not live bytes. At 512, 4,096 and 16,384 jobs in a separate
forced-GC probe, scoped linear memory stayed at 1,472 KiB across versions,
including the private 256 KiB input snapshot. Packed scalar cleanup
held at 1,216 KiB. Final post-GC heap usage fell by 73–110 KiB against
the prior scoped path. These diagnostics do not establish an RSS ceiling.

##### Sustained Wasm median

The Linux follow-up compared three builds in the same session. The
original build predates the latency work above. The next build includes
that work. The current build delays creation of public array wrappers
until a general operation needs one. The Wasm binary was identical.

Run `node benchmarks/p0/compare-nanmedian.mjs <original> <previous> .`
on each Node version and repeat with `taskset -c 4` on Linux. The
[driver](../benchmarks/p0/compare-nanmedian.mjs) uses separate processes
and rotates through all six orders twice. Each process runs 32 warmups
and 4,096 timed 4,096 × 8 calibrations, including held-out alarm counts.
The two-root form alternates before and after. For each subsequent root,
`pairedPeakVsFirst` compares each pass with the first root in that pass.
Negative median deltas mean lower peak RSS. Compare both the paired
figures and the group medians, especially for clustered Linux peaks.
The table reports medians
of 12 processes per build. The timing columns compare previous → current.
Peak RSS includes startup and shows original → previous → current.

| Node on Ubuntu x64 WSL | Scheduling | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22.22.2 | Normal | 113.17 → 110.25 | 167.56 → 156.74 | 75.01 → 73.94 → 74.10 |
| 24.22.3 | Normal | 112.15 → 110.23 | 189.51 → 182.16 | 76.56 → 76.15 → 76.11 |
| 26.15.1 | Normal | 108.14 → 104.72 | 168.85 → 146.10 | 80.00 → 79.32 → 78.85 |
| 22.22.2 | Pinned | 110.76 → 108.63 | 159.45 → 154.31 | 70.72 → 73.22 → 73.15 |
| 24.22.3 | Pinned | 110.07 → 108.62 | 183.08 → 159.72 | 73.38 → 73.57 → 72.59 |
| 26.15.1 | Pinned | 106.13 → 105.07 | 159.05 → 150.94 | 75.26 → 76.46 → 75.96 |

All 216 processes matched the sorted reference exactly. The earlier
normal-scheduling RSS increase did not reproduce consistently even
before the change. The largest residual against the original is pinned
Node 22 (+2.43 MiB). Treat sub-MiB differences as noise. Separate Node
24 diagnostics with one glibc arena or synchronous V8 recompilation
changed process peaks by several MiB. Neither setting ships in ndarx.

In separate 4,096-job GC traces, reported allocation volume decreased
from 77.7/76.0/78.0 to 69.3/67.3/68.1 MiB on Node 22/24/26. Forced-GC
checks at 512, 4,096 and 16,384 jobs found a constant 1,472 KiB of Wasm
linear memory. The final live JS heap fell by 35–64 KiB. A lower allocation
rate does not guarantee a lower process high-water mark.

**Pinned Node 22 control.** With glibc limited to one allocation arena
for the process, the original → previous → current peak was
67.02 → 68.26 → 66.98 MiB. Median latency was 121.14 → 112.11 → 109.80 µs
and p95 was 218.47 → 180.42 → 168.44 µs. Disabling concurrent V8
recompilation alone left a 0.96 MiB difference in a separate six-pair
probe. The peak is sensitive to allocator behavior even when the live
heap and Wasm memory are stable.

For a dedicated glibc worker, compare the following with the default
run before choosing a process limit. Use an available CPU in place of 4.

```sh
MALLOC_ARENA_MAX=1 taskset -c 4 node benchmarks/p0/compare-nanmedian.mjs original previous .
```

The current build used about 6 MiB less peak RSS in this control than
in the default pinned run, but p95 was about 14 µs higher. The setting
affects the entire process. Leave the default in place for latency-sensitive
or shared workers unless representative testing supports a change.

##### Pinned Node 22 worker

For a dedicated glibc Linux process running this Wasm workload, use
`MALLOC_ARENA_MAX=2 taskset -c 4 node worker.js` with an available CPU
and your entry point. Set the limit at launch. It affects the whole
process, including worker threads. ndarx leaves the host allocator alone.
The library now checks the buffer type without throwing an exception
on every ordinary typed-array import.

In an eight-process-per-variant CPU 4 comparison, the previous build,
updated import alone, updated import with one arena and updated import
with two arenas peaked at 73.63, 72.48, 66.97 and 69.31 MiB respectively.
Their p95 times were 160.09, 152.06, 154.36 and 145.83 µs. Two arenas
gave the lowest p95 while eliminating the observed RSS increase.
Changing scope construction alone produced inconsistent peaks.

For confirmation, run the balanced comparison on two available CPUs.
`--two-arenas` limits only the final root's child processes. The other
two use glibc defaults. Omit the flag for the original comparison.

```sh
taskset -c 4 node benchmarks/p0/compare-nanmedian.mjs --two-arenas original previous .
taskset -c 6 node benchmarks/p0/compare-nanmedian.mjs --two-arenas original previous .
```

Ubuntu x64 WSL, Node 22.22.2, relaxed SIMD, medians of 12 fresh
processes per cell, 4,096 timed batches per process. Each row shows
original → previous scoped implementation → updated two-arena worker.
Host load varied between experiments, so compare within rows.

| CPU | Median µs | p95 µs | Peak RSS MiB |
| --- | ---: | ---: | ---: |
| 4 | 134.87 → 122.66 → 112.73 | 364.28 → 309.37 → 278.69 | 72.76 → 73.48 → 69.99 |
| 6 | 131.97 → 114.01 → 111.72 | 343.72 → 263.35 → 254.66 | 71.70 → 73.38 → 69.31 |

All 72 processes matched the reference exactly. The two-arena results
apply to dedicated workers launched with that setting. The library change
alone does not guarantee lower RSS under default glibc settings.

##### Default allocator on pinned Node 22

Use the original build, the faster scoped build with the exception-free
import check, then the candidate. Repeat three times per CPU. First
isolate the reduction method factory by keeping the Wasm binary identical.

```sh
unset MALLOC_ARENA_MAX GLIBC_TUNABLES NODE_OPTIONS
for cpu in 4 6; do
  taskset -c "$cpu" node benchmarks/p0/compare-nanmedian.mjs original scoped .
done
```

Ubuntu x64 WSL, Node 22.22.2, relaxed SIMD. Each cell reports the median
of 36 fresh processes per build, rotating all six launch orders. Each
process timed 4,096 scoped 4,096 × 8 batches after 32 warmups. Peak RSS
includes startup. All 216 processes matched the reference exactly.

| CPU | Median µs | p95 µs | Peak RSS MiB |
| --- | ---: | ---: | ---: |
| 4 | 119.63 → 103.70 → 104.14 | 192.60 → 147.22 → 152.20 | 70.87 → 72.11 → 70.95 |
| 6 | 119.83 → 104.22 → 104.87 | 194.18 → 156.76 → 166.62 | 72.35 → 72.42 → 71.76 |

Compared with the immediately preceding scoped build, peak RSS fell
in 28/36 CPU 4 pairs and 25/36 CPU 6 pairs. Median paired savings were
1.52 and 0.62 MiB. The improvement is process-level. In separate CPU 4
diagnostics both Wasm memories stayed at 1,507,328 bytes and post-GC
JS heaps differed by less than 3 KiB after 16,384 jobs. The factory
does not change the selection algorithm or configure the allocator.
The factory alone increased CPU 4 p95 from 161.61 to 175.79 µs in a
separate 16,384-job control, so it was insufficient on its own.

**Combined change.** Keep the factory and rebuild Wasm with compact
gathering into a single initialized scratch slice. For sustained checks,
run `taskset -c 4 node benchmarks/p0/compare-nanmedian.mjs --long scoped .`
and repeat on CPU 6. The driver runs 12 pairs. The measurements below
used eight alternating pairs per CPU with the same 16,384-job workload.

| CPU | Median µs | p95 µs | Peak RSS MiB |
| --- | ---: | ---: | ---: |
| 4 | 102.74 → 96.95 | 146.44 → 138.94 | 74.88 → 74.51 |
| 6 | 102.83 → 96.68 | 142.29 → 136.39 | 74.40 → 73.66 |

All 32 sustained runs matched exactly. Median latency improved in all
16 pairs and p95 improved in 12. Peak RSS fell in 10 pairs. The peak
differences are small compared with process-to-process variation.

The 4,096-job comparison with the combined change used 36 processes
per build per CPU as above. The first round installed just the relaxed
SIMD variant for the candidate. The other two installed all flavors,
with equal-length root names in the last round. All used relaxed SIMD
and all 216 results were exact.

| CPU | Median µs | p95 µs | Peak RSS MiB |
| --- | ---: | ---: | ---: |
| 4 | 119.53 → 104.08 → 97.13 | 197.07 → 156.27 → 144.00 | 70.74 → 72.17 → 72.27 |
| 6 | 119.43 → 104.40 → 97.83 | 191.95 → 155.94 → 147.12 | 72.15 → 72.42 → 71.80 |

Relative to the scoped build, median paired peak savings were 1.49 MiB
on CPU 4 (25/36 lower) and 1.07 MiB on CPU 6 (27/36 lower). The median
of differences and the difference of medians disagree on CPU 4. The
follow-up below revisits the 0.11 MiB increase over the scoped build.

##### CPU 4 scope cleanup

Two byte-identical copies of the compact build in equal-length paths
differed in median peak RSS by 0.89 MiB in one 12-pass run and 0.02 MiB
in another. The earlier 0.11 MiB difference alone is weak evidence.
Separate GC traces showed a repeatable allocation cost. Dropping closed
scope maps instead of clearing them reduced the sum of V8's reported
`allocated` bytes across collections from 65.92 to 63.53 MB and reduced
collections from 35 to 34 in each of four runs. This excludes allocations
after the last collection. It is not a 2.39 MB reduction in peak RSS.
Replacing the staged release loop with a callback raised process peaks
in two trials and was discarded.

In a separate diagnostic, a second process sampled each worker's
`/proc/<pid>/status` every 5 ms (eight runs per build). At the largest
sampled RSS, file-backed pages varied by just 0.20 MiB, while anonymous
pages ranged from 23.55 to 27.39 MiB. Peaks occurred about three quarters
of the way through the process. These counters cannot distinguish V8
compiler allocations from allocator retention. Exclude these instrumented
runs from the timing comparison.

Use equal-length paths for the compact build, the preceding scoped
build and the cleanup build. All have the same installed flavors.
With allocator overrides and `NODE_OPTIONS` unset, run the first command
three times and repeat the second on CPU 6.

```sh
taskset -c 4 node benchmarks/p0/compare-nanmedian.mjs compact earlier cleanup
taskset -c 4 node benchmarks/p0/compare-nanmedian.mjs --long compact cleanup
```

Ubuntu WSL x64, Node 22.22.2, relaxed SIMD. Rows report process medians.
All 156 processes returned exact results. The compact and cleanup builds
used the same Wasm binary.

| Jobs | CPU | Build | Processes | Peak RSS MiB | Median µs | p95 µs |
| ---: | ---: | --- | ---: | ---: | ---: | ---: |
| 4,096 | 4 | Earlier scoped | 36 | 72.10 | 103.47 | 151.36 |
| 4,096 | 4 | Compact | 36 | 71.11 | 96.89 | 139.58 |
| 4,096 | 4 | Cleanup | 36 | 71.37 | 97.37 | 142.55 |
| 16,384 | 4 | Compact | 12 | 73.89 | 95.78 | 137.46 |
| 16,384 | 4 | Cleanup | 12 | 73.35 | 96.32 | 136.01 |
| 16,384 | 6 | Compact | 12 | 74.63 | 96.45 | 138.88 |
| 16,384 | 6 | Cleanup | 12 | 72.37 | 96.54 | 140.25 |

CPU 4 short peaks fell in 28/36 pairs against the earlier scoped build
(median paired saving 1.38 MiB). Against compact alone, 21/36 peaks fell
(0.13 MiB paired saving), but the group median rose 0.26 MiB. Both
sustained comparisons favored cleanup on memory. Timing moved in both
directions. The earlier speed and p95 gains remain, with no guarantee
of identical latency or lower peak RSS in every process.

Two additional direct comparisons (`compact cleanup`, CPU 4, 24 pairs)
gave 72.80 → 71.83 MiB, 97.44 → 97.42 µs median and 138.33 → 135.84 µs
p95, all exact. Pooling these with the 36 short pairs above gives
72.39 → 71.61 MiB, 97.00 → 97.38 µs median and 139.15 → 140.94 µs p95.
Only 33/60 pairs had lower peaks, with a median paired saving of 0.03 MiB.
Treat the group-level improvement as workload evidence, not a fixed saving.

#### Constant offset removal

The [filter recipe](../examples/recipes/filter.ts) uses compensated
mean subtraction when only DC should be removed. These are complete
alignment and centering times on Windows x64 in µs (median / p95)
followed by peak process MiB. Each number is the median across six
[fresh processes](perf-artifacts/offset-windows.csv).

| Node and backend | FFT | Stable recipe | Naive mean |
| --- | ---: | ---: | ---: |
| 22.22.3 native | 68.1 / 101.0 / 50.7 | 41.6 / 55.8 / 49.5 | 30.2 / 39.0 / 49.8 |
| 22.22.3 Wasm | 91.7 / 123.0 / 53.6 | 48.0 / 59.6 / 51.4 | 38.9 / 50.7 / 51.7 |
| 24.15.0 native | 68.1 / 95.7 / 54.9 | 41.7 / 52.5 / 53.5 | 28.9 / 38.0 / 53.7 |
| 24.15.0 Wasm | 87.6 / 138.4 / 58.0 | 46.0 / 68.0 / 55.7 | 32.3 / 50.6 / 55.6 |

Compile with `npm run recipes -- filter`. Set `RAYON_NUM_THREADS=1`.
Run `node benchmarks/p0/packet-filter.mjs native recipe-prepared-stable . 4096`
and repeat with wasm. Rotate through suffixes `into`, `stable`, `mean`
in alternating forward and reverse order. All load the compiled demo
before timing. Read the last line for JSON. After 64 warmups each process
cycles eight channels with one prepared grid and two reusable buffers.
Check all 8,192 samples after every call. Stable and naive subtraction
matched the analytic triangular wave exactly. The naive control can
overflow or lose small residuals on other inputs. See the separate
[numerical checks](../tests/spec/filter-recipe.test.ts). A tone notch
still needs frequency selection and is outside this comparison.

#### Packet filtering

The earlier FFT version of the [filter recipe](../examples/recipes/filter.ts) reuses one alignment
frame and a separate filtered output. At 8,192 ticks this removes one
64 KiB allocation per channel after setup. The FFT and interpolation
arithmetic stay the same. Both buffers belong to the caller.

Run `node benchmarks/p0/packet-filter.mjs wasm prepared-into . 4096`
with `RAYON_NUM_THREADS=1`. Use `prepared` against the previous and current
build roots for fresh alignment frames. Run six fresh processes per mode,
reversing order on alternate passes. The
[sustained Wasm runs](perf-artifacts/packet-filter-sustained.csv) report
median **µs / p95 µs / peak process MiB** across processes.

| Platform | Previous fresh | Current fresh | Current reuse |
| --- | ---: | ---: | ---: |
| Windows Node 22 | 112 / 161 / 84 | 114 / 161 / 84 | 86 / 123 / 53 |
| Windows Node 24 | 105 / 147 / 116 | 106 / 154 / 113 | 78 / 106 / 58 |
| Linux Node 22 | 87 / 129 / 102 | 88 / 135 / 103 | 85 / 113 / 70 |
| Linux Node 24 | 81 / 132 / 138 | 86 / 130 / 133 | 76 / 109 / 75 |

The savings require explicit reuse. Fresh-frame timings varied, including
a 6.6% higher median on Linux Node 24 and 4.7% higher p95 on Windows
Node 24. Keep the fresh path when retaining aligned frames.

The [same sustained native comparison](perf-artifacts/packet-filter-native.csv)
showed lower medians, p95s and peaks with reuse on all four systems.
Two short-run anomalies did not persist. On Linux Node 22 native the
prepared reuse p95 rose from 109 to 115 µs at 1,024 calls but fell
from 106 to 78 µs at 4,096. Windows Node 24 native fresh-frame peak
rose from 92 to 113 MiB in the short comparison and measured 121 vs
120 MiB in the longer one. Compare within a run length.

The [short comparison](perf-artifacts/packet-filter.csv) uses 1,024
calls, four processes, both tiers and the additional modes `raw` and
`raw-into` (validate and search each time), `resident` (existing ndarrays)
and `import` (new ndarrays per channel). The old build ran only `raw`
and `prepared`. All modes use the same prebuilt gain and reusable final
output. Grid preparation and resident input setup occur before warmup.
Linux ran under WSL on CPU 4 with default allocator settings.

After 64 warmups, each call aligns one of eight irregular triangle
signals, removes DC and reconstructs the frame. Every sample is checked
outside timing against the analytical signal. Process peaks include
setup and validation. Maximum absolute error across all runs was below
5.4e-15. These measurements cover fixed clocks and
synchronous consumers. Rebuilding grids has a separate cost below.

#### Ordered grid storage

The [previous grid experiment](#interpolation-grid-setup-and-reuse) left
inconsistent p95 on ordered clocks. Local instrumentation around each
clock snapshot, validation, index allocation and lookup isolated the slow
stage. Across six Windows native diagnostics (Node 22 and 24, three output
policies, 512 timed constructions each), the two snapshots together took
130–449 µs on average within the slowest 5% of each run. Interval lookup
took 13–15 µs there. These are conditional averages, separate from the
uninstrumented p95 results below.

The new path reserves one unpooled block for both Float64 clocks followed
by the integer indices. The constructor fills every byte before use.
Allocation is private to each grid. Shared inputs follow the separate
snapshot route, and individually valid arrays can still exceed the
per-array byte limit in aggregate. Interpolation arithmetic is unchanged.

Windows x64 Node 22.22.3 and 24.15.0, one Rayon thread. Replay the
`time` commands below with both package roots, alternating launch order.
The [208 process results](perf-artifacts/grid-ordered-runs.csv) use six
repetitions per build for each standard ordered scenario and four for
packets and the longer Node 22 Wasm check. Each setup cell shows the
median of per-process p95 times before → after in µs. Only construction
is timed, even with 72 fresh or reused outputs between measurements.

| Runtime | Setup alone | Fresh outputs | Reused output | Packet median, µs |
|---|---:|---:|---:|---:|
| 22 native | 108.3 → 88.5 | 110.4 → 98.7 | 100.4 → 93.7 | 30.0 → 29.7 |
| 22 Wasm | 117.4 → 99.8 | 116.0 → 106.1 | 111.9 → 103.5 | 35.4 → 35.4 |
| 24 native | 98.2 → 93.9 | 123.0 → 102.6 | 105.5 → 96.5 | 26.6 → 26.6 |
| 24 Wasm | 99.0 → 90.8 | 111.1 → 104.7 | 101.6 → 95.1 | 27.0 → 27.0 |

Across the 12 cases, median setup improved by 5.6% and p95 by 8.4%
typically. With 4,096 setup-only grids on Node 22 Wasm, p95 fell from
111.7 to 96.8 µs. With 1,024 grids and reused outputs it fell from
105.4 to 95.2 µs. [Retained storage](perf-artifacts/grid-ordered-memory.csv)
remained 114,696 and 360,448 bytes per grid for the two index widths.
Median process peak varied by −1.9 to +0.94 MiB across standard cases.
Packet p95 improved on Node 22 and rose by 0.5–0.7 µs on Node 24.
[Mixed layouts](perf-artifacts/grid-ordered-mixed.csv) kept steady medians
within 0.1 µs. Mixed setup p95 rose 3 µs on Node 22 Wasm and fell elsewhere.

#### Interpolation grid setup and reuse

This follow-up compares the [cached implementation](#cached-interpolation-fractions)
with checked interval estimates and a separate loop for repeating copy
patterns. Running the eight-wide loop on every grid slowed fully fractional
inputs and switching layouts. Eligibility is now checked as the cache fills,
using the existing interval indices. There is no global cache.

Keep the general and periodic evaluation functions separate. In the
Node 22 Wasm stress test (1,024 ordered grids, reused output), the first
candidate raised median process peak from 56 to 114 MiB. Disabling the
branch inside the shared function still produced intermittent spikes.
Only Node 24 uses the periodic function. All runtimes use the checked
search. The tests isolate a code change that triggered the peaks, but
do not establish a specific V8 garbage collection mechanism.

The earlier paired setup sample had only 96 grids per case. The new
`grid-setup.mjs` times construction in separate processes to avoid charging
one implementation for the other's discarded outputs. Each run discards
64 warmups and measures 2,048 constructions alone or 512 with 72 channel
evaluations between constructions. Fresh and reused destinations exercise
different allocation pressure. Only setup is timed. Replay on each built
package root with both `time` and `shuffled` orders, switching
`NDARX_FORCE_WASM` between 0 and 1. Run with one Rayon thread.

```sh
node benchmarks/p0/grid-setup.mjs . time setup 2048
node benchmarks/p0/grid-setup.mjs . time fresh 512
node benchmarks/p0/grid-setup.mjs . time reuse 512
node benchmarks/p0/grid-paired.mjs PREVIOUS mixed reuse
```

The paired mixed check cycles through ordered, shifted, shuffled and
copy-only ticks. It alternates build order within each layout and verifies
every channel against direct interpolation. Use the packet and storage
commands below for end-to-end timing and retained bytes.

Windows x64, Node 22.22.3 and 24.15.0. The [individual runs](perf-artifacts/grid-tail-runs.csv)
alternate launch order. Values below are medians across six fresh
processes for packets and four for setup. Compare within this run because
host load varied. Packet times include alignment and compensated centering
of 8,192 ticks, with 4,096 measured calls per process. All times are µs.

| Node and backend | Packet median / p95 before | After | Fixed JS | Ordered setup p95 before → after | Shuffled setup p95 before → after |
|---|---:|---:|---:|---:|---:|
| 24 native | 29.5 / 32.3 | 26.5 / 29.9 | 27.6 / 29.3 | 106.7 → 103.1 | 520.3 → 135.7 |
| 24 Wasm | 31.9 / 36.0 | 26.8 / 29.3 | 34.9 / 36.5 | 99.4 → 90.7 | 498.1 → 163.0 |
| 22 native | 29.8 / 34.4 | 29.8 / 32.7 | 30.6 / 34.4 | 99.8 → 102.7 | 559.0 → 149.0 |
| 22 Wasm | 35.2 / 41.3 | 35.1 / 41.4 | 36.5 / 38.8 | 103.5 → 99.7 | 547.0 → 150.7 |

Setup columns above exclude intervening channel work. Across all three
allocation scenarios, shuffled setup p95 fell 67–74%. Ordered medians
fell 2–6%, but p95 ranged from 9% lower to 10% higher. The largest
increase was Node 22 Wasm with fresh outputs (91.6 → 100.9 µs).
[Mixed layouts](perf-artifacts/grid-tail-switch.csv) cut setup p95
from 482–518 to 145–170 µs with steady p95 within 0.5 µs of baseline.
Packet maximum absolute error was zero for this fixture.

[Retained bytes](perf-artifacts/grid-tail-storage.csv) stayed at 114,696
and 360,448 per grid. All buffers were reclaimed. Across the 264 runs
the largest increase in median process peak was 0.6 MiB.
In [six longer Node 22 Wasm repetitions](perf-artifacts/grid-tail-long.csv)
with 1,024 ordered grids and reused output, median peak was 56.2 MiB
versus 56.1 before and setup p95 was 95.6 versus 95.5 µs.
With 4,096 setup-only grids, p95 rose from 103.7 to 110.8 µs.

#### Cached interpolation fractions

Windows x64, Node 22.22.3 and 24.15.0, default scheduling, one Rayon
thread. Each cell gives median / p95 µs per 8,192-tick packet, taking
the median across four fresh processes with alternating launch order.
Each process rotates eight channels for 64 warmups and 4,096 timed calls.
Grid setup is outside timing. JS uses fixed in-range weights and the
same compensated offset removal, omitting general grid validation.

| Node and backend | Previous | Cached | Fixed JS |
|---|---:|---:|---:|
| 22 native | 41.2 / 44.9 | 29.7 / 32.8 | 30.6 / 34.3 |
| 22 Wasm | 47.7 / 50.6 | 35.0 / 38.5 | 36.9 / 44.5 |
| 24 native | 41.5 / 47.0 | 29.5 / 34.1 | 27.8 / 31.6 |
| 24 Wasm | 45.5 / 57.0 | 31.9 / 35.2 | 35.0 / 36.1 |

The [packet runs](perf-artifacts/grid-packets.csv) also cover FFT offset
removal. Its median fell 6–10% and p95 was flat or lower. Maximum absolute
error across both workflows was below 4.6e-15. Median process peak RSS
changed by up to 1 MiB. [Retained ArrayBuffers](perf-artifacts/grid-retention.csv)
stayed at 114,696 or 360,448 bytes per grid for 4,097 or 32,768 sample
times. All 32 grids released their storage after two 64-call blocks and GC.

The [paired test](perf-artifacts/grid-stages.csv) alternates builds within
each call and checks every output against direct interpolation. Across
16 combinations of runtime, backend, tick order and destination reuse,
median and p95 improved throughout calls 9–40 and 41–72. The typical
steady reduction was 36% median and 37% p95. The first eight calls kept
their median speed. Setup alone was noisy across 96 grids per case,
with typical p95 up 15%. In [separate processes](perf-artifacts/grid-rebuilds.csv)
including setup, fresh outputs and RMS, mean time fell in all 24 cases
(1, 8 or 64 channels). Per-call p95 rose up to 3.4% in individual cases.
Keep the loops outside the grid closure. An earlier per-grid loop
version slowed repeated construction.

Replay with two local built package roots including the compiled filter
recipe. Replace PREVIOUS with the earlier root. Repeat with
`NDARX_FORCE_WASM=1` and `wasm` in place of `native`. For packet and
rebuild tests substitute PREVIOUS for the current root dot as well.
Repeat paired tests with shuffled ticks and fresh destinations.

```sh
node benchmarks/p0/packet-filter.mjs native recipe-prepared-stable . 4096
node benchmarks/p0/packet-filter.mjs js-stable recipe-prepared-stable . 4096
node benchmarks/p0/packet-filter.mjs native prepared-into . 4096
node benchmarks/p0/packet-filter.mjs fft.js prepared-into . 4096
node benchmarks/p0/resampling-reuse.mjs prepared time 8 .
node benchmarks/p0/grid-paired.mjs PREVIOUS time reuse
node --expose-gc benchmarks/p0/prepared-grid-memory.mjs .
```

#### Prepared interpolation grids

Run `node benchmarks/p0/resampling-reuse.mjs prepared shuffled 8` and
repeat with `direct`. Compare `time` and `shuffled` for 1, 8 and 64 channels.
Use `RAYON_NUM_THREADS=1` and set `NDARX_FORCE_WASM` to 0 or 1.
Both packet paths use JavaScript. The benchmark alternates two grids
of 4,097 sample times every group, including setup in the first call.
Each channel produces 8,192 fresh readings and RMS. It verifies each
sample and the held first output outside timing. After 64 warmups
measure 1,024 channels. Alternate launch order across four fresh processes.

[Windows x64 results](perf-artifacts/prepared-interp-windows.csv) show
median **mean µs per channel / p95 µs per group / peak process MiB**.
Group time sums the timed calls including grid preparation. At 64 channels
there are only 16 groups, so p95 is the largest observation per process.

| Shuffled queries | Direct × 8 | Prepared × 8 | Direct × 64 | Prepared × 64 |
| --- | ---: | ---: | ---: | ---: |
| Node 22 native | 554 / 4935 / 50.2 | 154 / 1643 / 52.0 | 560 / 39264 / 50.0 | 120 / 12193 / 51.6 |
| Node 22 Wasm | 562 / 5123 / 51.6 | 150 / 1543 / 53.0 | 559 / 38448 / 51.9 | 116 / 11816 / 53.1 |
| Node 24 native | 529 / 5298 / 53.9 | 156 / 1607 / 56.6 | 527 / 37627 / 54.3 | 102 / 9547 / 55.1 |
| Node 24 Wasm | 509 / 4701 / 55.8 | 151 / 1488 / 58.5 | 529 / 36788 / 55.7 | 92 / 8772 / 56.8 |

Use direct interpolation for one channel and prefer it for chronological
ticks. The cursor already avoids most searches there. Eight ordered
channels had up to 9% higher mean cost with preparation. On shuffled
groups the prepared path saved 70–83% of mean time at a peak RSS cost
of 0.8–2.7 MiB. A separate forced-GC probe rebuilt 2,048 grids on each
runtime. Dropping the final callable released 114,696 bytes of ArrayBuffer
storage in each case, matching the two snapshots and Int16 index.
This checks reachability separately from the timed process peak.

#### Linear resampling

Run [the packet benchmark](../benchmarks/p0/resampling.mjs) against
built roots with matching binaries. The original predates the range
repair. The previous build has the repair without workspace reuse.
Repeat with `wasm` and substitute `shuffled` for `time` to test random access.

```sh
node benchmarks/p0/resampling.mjs native original time array experimental
node benchmarks/p0/resampling.mjs native previous time array experimental
node benchmarks/p0/resampling.mjs native . time array experimental
node benchmarks/p0/resampling.mjs native . time array
node benchmarks/p0/resampling.mjs native . time resident
node benchmarks/p0/resampling.mjs native . time raw
```

Local Windows x64 and Ubuntu x64 WSL. Each cell shows median µs /
p95 µs / process peak MiB. Each figure is the median of three fresh
processes with rotated launch order and `RAYON_NUM_THREADS=1`.
Each process ran 32 warmups then 512 timed jobs, resampling 4,097
irregular readings onto 8,192 millisecond ticks and measuring RMS.
The first four columns of results include three imports and one export.
Resident inputs are imported once. Raw packets use the JS kernel directly
with the named backend loaded.

| Host and Node | Backend | Original experimental | Previous experimental | Current experimental | Supported fresh | Supported resident | Supported raw |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Windows 22.22.3 | native | 1308/1636/56.0 | 241/382/72.1 | 131/162/56.1 | 115/243/58.4 | 103/181/52.0 | 96/156/48.1 |
| Windows 22.22.3 | wasm | 748/1478/124.7 | 240/590/98.8 | 186/463/108.3 | 183/439/102.8 | 147/248/78.9 | 96/151/49.9 |
| Windows 24.15.0 | native | 1247/1734/100.9 | 245/402/74.9 | 132/174/60.5 | 122/237/79.0 | 104/208/57.6 | 96/174/52.3 |
| Windows 24.15.0 | wasm | 734/1440/184.4 | 228/462/98.3 | 128/291/101.9 | 230/411/121.0 | 142/223/90.5 | 94/155/54.2 |
| Windows 26.15.1 | native | 1109/1308/77.2 | 235/342/75.1 | 127/208/61.4 | 108/202/70.0 | 101/177/57.7 | 95/163/52.2 |
| Windows 26.15.1 | wasm | 615/951/105.8 | 207/362/77.9 | 120/225/73.7 | 121/232/69.3 | 109/183/62.5 | 94/141/54.6 |
| Linux 22.22.2 | native | 1158/1542/73.5 | 121/277/88.8 | 110/169/72.8 | 126/286/82.1 | 112/240/67.5 | 71/163/61.4 |
| Linux 22.22.2 | wasm | 719/1118/149.1 | 138/321/110.4 | 163/397/125.2 | 128/364/117.5 | 114/238/98.8 | 71/162/66.0 |
| Linux 24.22.3 | native | 1143/1393/90.2 | 112/279/92.4 | 107/150/75.2 | 140/287/96.2 | 104/229/74.7 | 71/120/69.0 |
| Linux 24.22.3 | wasm | 670/1271/193.2 | 127/293/117.0 | 104/234/116.4 | 163/292/136.8 | 109/216/107.2 | 74/164/69.2 |
| Linux 26.15.1 | native | 1138/1583/96.3 | 117/276/101.7 | 109/174/80.4 | 120/288/89.9 | 103/241/77.2 | 74/177/70.1 |
| Linux 26.15.1 | wasm | 641/1072/129.9 | 114/201/94.2 | 94/236/92.4 | 100/231/90.4 | 100/206/81.7 | 75/192/70.7 |

All 216 chronological runs and 36 additional shuffled checks matched
the analytical triangle and RMS exactly. Each preserved input and held
output data. Separately, 5,000 finite cases with Python Fraction
references (seed 122, binary exponents −1073 to 1023) gave identical
raw and ndarray outputs on all 12 combinations. Maximum observed
relative error was 2.22 × 10⁻¹⁶. Timings exclude this extreme-range probe.

On Windows Node 22 native the original → previous → current experimental
peak was 56.0 → 72.1 → 56.1 MiB. Reusing scratch recovered the increase.
The supported wrapper has separate overhead. Raw packets were the
lowest-peak supported route in all twelve cells. Fresh supported arrays
can exceed the previous experimental peak, particularly on Wasm 24.
Linux Wasm 22 also showed a higher peak and p95 in the revised experimental
array route. These short local runs do not establish uniform memory or
latency improvements. Recheck both paths before changing owner lifetimes.

#### Threshold calibration

Run `node benchmarks/p0/calibration.mjs public .` after building. Copy
`examples/array-apps/anomaly.mjs` and `calibration.mjs` into the previous
built checkout for `node benchmarks/p0/calibration.mjs experimental <old-root>`.
Both fit the same model once, then repeatedly score 32,768 healthy
observations and find the median and 99th percentile together. The old
path imports scores through the experimental facade. The public path
accepts the Float64 vector directly. Both return the two levels to JS.
Each iteration checks both levels against a separate numeric sort.

Windows x64, one logical CPU and one Rayon thread. Four fresh processes
per mode in balanced order with five warmups and 30 timed calibrations
each. Values show experimental to public pooled median time and median
process peak RSS including startup, training and validation.

| Runtime | Calibration ms | Peak RSS MiB |
| --- | ---: | ---: |
| Node 22.22.3 native | 4.108 to 0.482 | 54.3 to 52.2 |
| Node 22.22.3 Wasm | 17.712 to 0.574 | 86.4 to 54.4 |
| Node 24.15.0 native | 4.081 to 0.596 | 61.4 to 57.5 |
| Node 24.15.0 Wasm | 17.756 to 0.577 | 94.8 to 60.0 |

An earlier version imported each score vector into an intermediate
ndarx array and raised native peak RSS by 6 to 7 MiB. Keep the direct
vector case when changing selection scratch or input ownership.

Run `node examples/array-apps/calibration.mjs` for the separate accuracy
check. The synthetic model trains on 8,192 observations. A distinct
32,768-row healthy window gives a median of 1.41047 and a 99th percentile
of 9.53935. The fixed cutoff flagged 864 of 100,000 new healthy readings
and 8,642 of 10,000 injected four-standard-deviation load shifts. These
rates depend on the simulated distributions and fault magnitude.

#### Scoped Float64 computation

Set `NDARX_FORCE_WASM=1` and compare `node benchmarks/p0/scope.mjs ordinary`
with `node benchmarks/p0/scope.mjs scoped`. The [scope example](development.md#scoped-float64-computation)
alternates 1,024 and 4,096 rows, centers four features, projects onto
two scores with a borrowed matrix and exports mean squares. Every result
matched ordinary ndarx exactly. Timing excludes the reference check.

Windows x64, one logical CPU, four fresh processes per mode in ABBA then
BAAB order. Median of process statistics, 128 warmups and 1,024 timed
batches. Each cell shows ordinary → scoped.

| Node | Median µs | p95 µs | Peak RSS MiB |
| --- | ---: | ---: | ---: |
| 22.22.3 | 129.3 → 112.6 | 726.1 → 275.5 | 122.6 → 83.5 |
| 24.15.0 | 123.8 → 107.1 | 569.1 → 291.5 | 132.9 → 92.1 |

Run `node --expose-gc benchmarks/p0/scope.mjs scoped 32768` and repeat
with `ordinary` for retention. Both processes compute the unscoped
reference before warmup. Three GC and event-loop cycles precede each
checkpoint. The scoped run requires less than 1 MiB external memory
variation across post-warmup checkpoints. After 32,768 batches,
external memory was 138.6 → 19.6 MiB on Node 22 and 138.7 → 20.0 MiB
on Node 24. Final RSS was 215.4 → 88.3 MiB and 225.3 → 109.7 MiB
respectively. External memory includes reserved capacity. These numbers
describe this workload only. Local records are
`target/chains/scope-{final,long}.ndjson`.

#### Wasm sensor training

Set `NDARX_FORCE_WASM=1` and run
`node benchmarks/p0/sensor-lifetime.mjs mixed`. Substitute `direct` or
`screened` for the individual paths. A second argument can name a saved
pre-cleanup anomaly.mjs in the repository. Each fit uses 4,096 training
rows and scores 256 held-out rows. The screened case starts with five
channels and retains two. The reference uses those two directly.
Check every score outside the timer. Maximum difference was below 8e-14.

Windows x64, one logical CPU, four processes per version in ABBA then
BAAB order. Median process statistics across 256 calls after 32 warmups,
before → after. Timings include fitting and scoring.

| Node | Fit | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 | Direct | 160.0 → 135.7 | 406.5 → 310.1 | 68.7 → 55.5 |
| 22.22.3 | Screened | 346.9 → 307.9 | 755.4 → 763.4 | 77.4 → 56.7 |
| 22.22.3 | Mixed | 308.0 → 296.8 | 839.2 → 771.2 | 72.2 → 57.3 |
| 24.15.0 | Direct | 148.6 → 121.7 | 423.4 → 434.2 | 72.1 → 58.3 |
| 24.15.0 | Screened | 313.9 → 267.3 | 965.8 → 817.1 | 84.2 → 60.3 |
| 24.15.0 | Mixed | 270.0 → 257.9 | 760.7 → 641.7 | 76.6 → 59.5 |

Two short p95 increases warranted a longer comparison. Eight more
short processes per version gave 889 → 917 µs for Node 22 screened
and 602 → 581 µs for Node 24 direct. With 256 warmups and 2,048
timed calls in four fresh processes per version, those p95 values
were 1,361 → 786 µs and 367 → 300 µs respectively. Use arguments
`screened - 4096 sustained` or `direct - 4096 sustained`. The short
Node 22 screened tail remains variable. See `target/chains/sustained.ndjson`.

Use `node --expose-gc benchmarks/p0/sensor-lifetime.mjs mixed - 32768`
for large inputs. Repeat at 4096 rows. After 4,096 alternating fits at
the smaller size, final external memory fell from 47.3 to 3.5 MiB on
Node 22 and 59.6 to 3.5 MiB on Node 24. At 32,768 rows it stayed near
6.6 MiB after cleanup on both versions. The benchmark checks that
external memory varies by less than 1 MiB after the first checkpoint.
This is process external memory, not a count of live Wasm allocations.
Transfer tracing reports aggregate times for the two experimental helpers
on Wasm. Local records are in `target/chains/{final,repeat,retain,large}.ndjson`.

#### Sensor anomalies

Run `node benchmarks/p0/anomaly.mjs public .` after building. For the
baseline copy the same `examples/array-apps/anomaly.mjs` into the
previous built checkout and run
`node benchmarks/p0/anomaly.mjs experimental <old-root>`. The baseline
imports directly through the experimental entry point, uses
`cov(data, undefined, false)` and calls `linalg.cholesky`. Both versions
use the same center calculation and forward substitution in JavaScript.

Windows x64, one logical CPU and one Rayon thread. Four fresh processes
per mode in balanced order. Each process fits 32,768 synthetic rows of
eight correlated features and scores eight batches of 1,024 rows per fit.
Discard four warmups and measure 20 cycles. Then reuse the last factor
for 64 warmups and 256 timed batches. Every score matched the analytical
squared distance exactly on this binary-valued fixture. Validation runs
outside the timer. Values show experimental to public pooled medians
and median process peak RSS including validation and startup.

| Runtime | Fit ms | Fit + eight batches ms | Reused model per batch (microseconds) | Peak RSS MiB |
| --- | ---: | ---: | ---: | ---: |
| Node 22.22.3 native | 20.97 to 2.17 | 21.47 to 2.66 | 44.1 to 44.1 | 118.6 to 95.1 |
| Node 22.22.3 Wasm | 11.28 to 3.27 | 11.89 to 3.93 | 52.6 to 52.2 | 120.6 to 96.4 |
| Node 24.15.0 native | 20.73 to 2.12 | 21.19 to 2.56 | 52.5 to 44.1 | 119.9 to 102.3 |
| Node 24.15.0 Wasm | 12.18 to 2.60 | 12.66 to 3.09 | 57.7 to 57.0 | 159.3 to 102.9 |

The main gain comes from fitting. Scoring immediately after fitting
varied between runs, especially on Wasm. On Node 22 Wasm the median
eight batches took 0.618 to 0.637 ms in this run. The isolated inference
phase showed no median slowdown. These measurements cover a narrow
feature matrix and do not establish performance on wide matrices.

#### Resistor network

Run `node benchmarks/p0/linear-solve.mjs public .` after building.
For the previous build copy the same `examples/array-apps/network.mjs`
into that checkout and run `node benchmarks/p0/linear-solve.mjs bridge <old-root>`.
Both time matrix assembly and eight simultaneous load cases on a synthetic
14 by 14 resistor grid. The bridge also exports both supported arrays,
imports them through the experimental API and transfers the solution back.
Outside the timer every iteration checks all node balances from branch
currents. The largest absolute imbalance was 2.71e-16 A.

Windows x64, one logical CPU and one Rayon thread, four fresh processes per
mode in balanced order, ten warmups and fifty timed solves each. Values
show previous bridge to public solve. RSS includes startup and validation.

| Runtime | Pooled median ms | Median process peak RSS MiB |
| --- | ---: | ---: |
| Node 22.22.3 native | 0.81 to 0.67 | 84.1 to 64.6 |
| Node 22.22.3 Wasm | 1.24 to 0.98 | 84.8 to 64.6 |
| Node 24.15.0 native | 0.82 to 0.67 | 80.5 to 69.5 |
| Node 24.15.0 Wasm | 1.10 to 0.78 | 83.9 to 69.0 |

These timings include boundary copies in the previous workflow. They
do not isolate LU throughput or establish performance for other sizes.

#### Multi-batch joins and readback

Run `node benchmarks/p0/joins.mjs . pipeline 30` with a local build.
Replace `.` with a saved build directory for comparison. Run each
case in a fresh process with the same harness. Six warmups precede
the measured requests. Every result is checked byte for byte outside
the timer, then its first element is overwritten to check independence.

The workload replays the 400 recorded memory samples in `telemetry.csv`
as 16 chronological batches of 8,000 rows. Each starts at a different
position in the trace so reordering is observable. `pipeline` imports
two synchronized streams (three and two columns), joins columns per
batch, joins the batches by row and exports five columns. `cropped`
imports complete batches and returns the first three columns.
`mixed` alternates these jobs, checks error recovery after request 60
and samples RSS every ten requests. Repetition tests load, with no
claim of additional independent observations.

The stage controls use prepared inputs. `rows` appends 16 matrices,
`columns` joins two dense matrices, `views` joins two column ranges
of one matrix and `read` exports a prepared join. For joins the
verification export affects process memory but is outside the timer.
Use `held` to alternate the same two jobs as `mixed` with pre-imported
matrices. It still creates the column views and performs both join paths.
Use `read-pair` to alternate exports of the two prepared results. Both
controls verify the same bytes as `mixed`. The `reuse` control interleaves both streams into a reusable Float64Array
in JS. It took 0.52–0.55 ms per job (one process per configuration).
Prefer that approach for pure packing when the caller owns the output
and needs no ndarx computation or independent result lifetime.

Windows x64, Node 22.22.3 and 24.15.0, native and relaxed SIMD Wasm,
one logical CPU and one Rayon thread. Two processes per build in
balanced order. Median times in ms for 30 requests per process,
previous → updated, with 128,000 rows and a 5,120,000-byte full result.

| Node | Backend | Rows | Columns | Views | Read | Pipeline | Cropped |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 22 | Native | 0.46 → 0.45 | 0.64 → 0.66 | 7.09 → 0.65 | 0.59 → 0.59 | 2.88 → 2.86 | 7.58 → 1.67 |
| 24 | Native | 0.48 → 0.47 | 0.64 → 0.65 | 7.06 → 0.68 | 0.56 → 0.57 | 3.13 → 2.92 | 7.52 → 1.81 |
| 22 | Wasm | 0.92 → 0.48 | 1.59 → 1.22 | 3.80 → 1.32 | 0.77 → 0.57 | 4.90 → 4.25 | 3.14 → 2.68 |
| 24 | Wasm | 0.92 → 0.54 | 1.44 → 1.16 | 3.68 → 1.23 | 0.86 → 0.64 | 5.51 → 4.49 | 3.41 → 2.30 |

In `mixed 480`, each timed pair includes one full and one cropped job.
The p95 uses the nearest rank across 480 pairs per build. Peak RSS
is the mean of the two process peaks, including checks. Use pair times
because the distribution combines two distinct jobs.

| Node | Backend | Median pair, ms | p95 pair, ms | Peak RSS, MiB |
| --- | --- | ---: | ---: | ---: |
| 22 | Native | 10.49 → 4.68 | 15.60 → 10.13 | 202.3 → 211.7 |
| 24 | Native | 10.99 → 4.80 | 15.21 → 8.46 | 204.1 → 203.3 |
| 22 | Wasm | 8.11 → 5.84 | 23.13 → 24.32 | 486.8 → 466.3 |
| 24 | Wasm | 7.67 → 5.56 | 16.08 → 15.66 | 397.9 → 383.3 |

Reversing process order on Node 22 brought the native peak difference
down to 202.8 → 204.4 MiB. Wasm pair p95 still rose, 23.28 → 26.12 ms,
while median pair latency fell from 8.41 to 5.92 ms. A 600-request
follow-up compared the baseline, the previous loader with rebuilt Wasm
(still copying inputs), and the final build. Pair p95 was 22.33, 25.14
and 25.93 ms respectively. The tail change also occurs without handle
reuse. Mean pair times were 10.59, 10.80 and 9.01 ms. These runs
precede the Windows Node 22 readback change below.

Memory peaks and tails varied. At 140 requests Node 24 Wasm peak
RSS rose from 345 to 363 MiB. The longer run reversed that difference.
For an instrumented diagnosis use `mixed 1200 trace` in a fresh process.
Node 22 Wasm linear memory reached 474 MiB by request 900 and stayed
there through 1,200, versus 574 MiB at the end on the previous build.
A separate Node 24 trace reached 236 MiB versus 240 MiB at 480.
These high-water marks do not establish a bound for arbitrary schedules.
Keep traces separate from timing. Local records are
`target/join-{main,mix,long,repeat,isolate,trace,22-trace}.ndjson`.

##### Windows Node 22 Wasm follow-up

With fresh inputs, 252 of 253 instrumented Float64 transfers over
0.5 ms coincided with Wasm memory growth. Pre-importing batches or
timing readback alone removed the original pair p95 regression.
Collection events overlapped only part of the pauses. Reserving larger
Wasm spans cost too much memory. Changing the backing of the first
large row join export reduced pressure during later imports without
explicit cleanup. See [export ownership](storage-invariants.md#wasm-row-join-exports).

Same host and affinity, Node 22.22.3 relaxed SIMD, `mixed 480`, two
fresh processes per revision in forward then reverse order. Compare
against both the original and the faster join implementation.

| Build | Median pair, ms | p95 pair, ms | Mean pair, ms | Mean peak RSS, MiB |
| --- | ---: | ---: | ---: | ---: |
| Original | 7.97 | 22.79 | 10.62 | 469.5 |
| Faster joins | 5.93 | 25.66 | 9.22 | 475.8 |
| First export changed | 5.63 | 19.75 | 8.02 | 401.7 |

In a separate `mixed 1200` run per build, median pair time held at
5.48 ms, p95 fell from 22.47 to 13.14 ms and peak RSS fell from 646 to
409 MiB versus faster joins. In separate traces, Wasm linear memory
reached 268 MiB by request 170 and stayed there through request 1,200,
versus 476 MiB previously. These are observed peaks on one machine.

With 240 requests in each of two processes per build, median `rows`
was 0.468 → 0.467 ms and `read` was 0.609 → 0.571 ms. Reusing the
bounded allocation on every export increased read-only memory pressure,
so only the first export uses it. Repeated `read` varied across longer
comparisons with four processes per build. At 1,200 reads, median was
0.549 → 0.544 ms and p95 rose from 2.11 to 2.31 ms. At 3,000 reads,
median was 0.712 → 0.738 ms and p95 was 1.95 → 1.94 ms. Mean peak RSS
fell in both comparisons. There is no consistent read-only speedup.
Local logs are `target/tail-{scoped,scopedtrace,sustain,controls,readlong,readcheck}.ndjson`.

#### Dashboard frame reuse

Run `node benchmarks/p0/joins.mjs . slide 1200` from the built checkout.
The [dashboard](../examples/array-apps/README.md#live-telemetry-dashboard)
replays the same 16 synchronized batches as the join diagnostic. Each
update imports and combines one new pair of counter streams. Compare
three schedules in fresh processes. `slide-owned` joins all retained
batches and exports independent bytes. `slide-set` shifts the previous
frame and copies a fresh 320,000-byte batch export into its last slot.
`slide` shifts the same rows and writes the newest batch directly into
that slot. Only the first schedule supports retaining old frames. The
other two reuse a 5,120,000-byte frame. Compare those two to isolate
the benefit of direct export. Each update is checked against the
rotated trace byte for byte outside the timer.

Windows x64, Node 22.22.3 and 24.15.0, one logical CPU and one Rayon
thread, relaxed SIMD for Wasm. All modes start with 16 imported and
column-joined batches. Each cell lists owned / set / direct. Times
pool 1,200 updates per process across two fresh processes in balanced
order. RSS averages both process peaks including setup and verification.
Local log `target/frame-matched.ndjson`.

| Runtime | Median ms | p95 ms | Peak RSS MiB |
| --- | ---: | ---: | ---: |
| 22 native | 1.202 / 0.405 / 0.406 | 5.030 / 0.605 / 0.584 | 199.8 / 138.7 / 153.6 |
| 24 native | 1.200 / 0.401 / 0.390 | 4.561 / 0.588 / 0.568 | 160.5 / 134.4 / 139.4 |
| 22 Wasm | 1.292 / 0.464 / 0.421 | 5.167 / 1.349 / 1.060 | 236.1 / 167.2 / 139.8 |
| 24 Wasm | 1.262 / 0.461 / 0.423 | 4.622 / 0.958 / 0.882 | 235.2 / 172.7 / 142.1 |

Keeping the previous frame accounts for most of the improvement.
Direct export additionally reduced Wasm median and peak RSS versus
`set`. Native medians were close and direct export used 5–15 MiB more
peak RSS than `set` despite removing the temporary JS batch array.

For full replacement use `frame-owned` and `frame` at 360 requests.
On Windows x64, two processes per mode in reverse-balanced order, the
direct fill reduced native median from 3.02 to 2.82 ms on Node 22 and
2.92 to 2.71 ms on Node 24. Mean peak RSS fell from 216 to 151 MiB
and 213 to 174 MiB. Wasm medians fell too, but p95 rose from 14.0 to
21.3 ms and 12.8 to 22.4 ms respectively. Keep owned exports for
latency-sensitive Wasm full replacements. Local log `target/frame-ab.ndjson`.

##### Paired telemetry streams

Run `node benchmarks/p0/joins.mjs . frame-streams 360` for a complete
refresh and `node benchmarks/p0/joins.mjs . slide-streams 1200` for
one new batch. Both use the original pair of synchronized typed streams
for each batch. The previous `frame` and `slide` modes first import
the two matrices, join the columns and then write the batch. The
stream modes write directly into the existing dashboard slots in JS.
All four check the same bytes outside the timer. The comparison includes
preparation and delivery. It measures no change to the backend kernels.

The following results compare the matrix route with the stream route,
using the same Windows setup as above and two fresh processes per mode
in balanced order. Pooled request times in ms and mean peak RSS in MiB.

| Node and backend | Full median | Full p95 | Sliding median | Sliding p95 | Sliding peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: |
| 22 native | 2.573 → 0.969 | 7.795 → 1.381 | 0.386 → 0.309 | 0.503 → 0.338 | 134.8 → 66.8 |
| 24 native | 2.645 → 1.012 | 7.068 → 1.351 | 0.426 → 0.305 | 0.723 → 0.354 | 139.8 → 68.2 |
| 22 Wasm | 3.044 → 0.992 | 25.884 → 1.398 | 0.415 → 0.307 | 1.013 → 0.333 | 138.7 → 66.7 |
| 24 Wasm | 2.968 → 1.005 | 20.892 → 1.319 | 0.422 → 0.306 | 0.874 → 0.334 | 142.9 → 69.7 |

The native `slide-set` control peaked at 132 and 135 MiB. The Wasm
`frame-owned` p95 was 11.61 and 11.39 ms. For fixed three-plus-two
columns the hand-unrolled `reuse` loop initially led at 0.47–0.51 ms
median per full frame. It has no general width or destination checks.
The [follow-up](#fixed-width-interleaving) supersedes those timings.

To isolate preparation, use `frame-held` and `slide-held` with matrices
built once before warmup. At 600 requests, held Wasm full-frame p95
was 0.89–1.33 ms. Native held sliding peaks were 74–77 MiB. Separate
360-request `trace` runs counted 29,280 Wasm array handles including
warmups for `frame` versus zero for `frame-streams`. Wasm linear memory
reached 334 and 324 MiB versus 1.125 MiB on both versions. Local logs
are `target/streams-{full,slide,held,trace}.ndjson`.

##### Fixed-width interleaving

Run `node benchmarks/p0/joins.mjs . frame-streams 480`, repeat with
`reuse` for the handwritten loop and use `slide-streams 1200` for
dashboard updates. Same Windows x64 configuration as above. Two fresh
processes per case in forward then reverse order. Each frame contains
128,000 rows in 16 batches. Verify every byte outside the timer.
Previous measurements in this table use the earlier interleave function
in the same dashboard. Both backend selections use JavaScript.

| Node and backend | Full median, previous → current (ms) | Handwritten median (ms) | Full p95, previous → current (ms) | Sliding p95, previous → current (ms) |
| --- | ---: | ---: | ---: | ---: |
| 22 native | 0.967 → 0.369 | 0.511 | 1.221 → 0.455 | 0.343 → 0.293 |
| 22 Wasm | 0.958 → 0.382 | 0.502 | 1.397 → 0.474 | 0.350 → 0.286 |
| 24 native | 1.012 → 0.369 | 0.487 | 1.281 → 0.468 | 0.335 → 0.274 |
| 24 Wasm | 1.016 → 0.331 | 0.497 | 1.245 → 0.395 | 0.339 → 0.283 |

A generic 64-bit loop still took about 0.64 ms. Fixed-width indexing
with 32-bit words took about 0.61–0.66 ms. Combining fixed indexing
with 64-bit moves beat this particular handwritten loop. This measures
warmed calls with fixed backing stores and one specific column split.

Mean peak RSS for full frames changed from 67–70 to 68–71 MiB. The
handwritten control used 59–64 MiB and skips loading the dashboard.
Across full and sliding tests, changes versus the previous dashboard
ranged from −0.6 to +3.1 MiB. In separate 2,500-frame runs with forced
GC every 500 requests, ArrayBuffer bytes stayed constant at every
checkpoint and matched the previous implementation on each runtime.
Final JS heap usage differed by at most 0.01 MiB at displayed precision.
Local records are `target/il/{full,slide,retained,pilot,pilot2}.ndjson`.

##### Mixed-width interleaving

Run `node benchmarks/p0/interleave.mjs dist/interleave.js 480` after
building. Substitute a saved compiled module with its dependencies for
the baseline. Each round rotates through 18 column splits, from 1+1
to 128+128, with approximately 40,000 output elements each. After 24
warmups, time the validated call and verify all bytes outside the timer.
Two fresh processes per build in reverse-balanced order on Windows x64,
one logical CPU. Both backends run this same JS implementation.

The baseline already specialized 3+2. Among the 17 other splits the
median call time fell for every split. The middle reduction across
splits was 37.5% on Node 22.22.3 and 42.5% on Node 24.15.0. These
compare with ndarx's previous two-word loop. The handwritten dashboard
control covers only 3+2.

| Left + right | Node 22 median µs, before → after | Node 24 median µs, before → after |
| --- | ---: | ---: |
| 1 + 1 | 73.3 → 45.8 | 77.3 → 47.5 |
| 2 + 3 | 60.0 → 39.0 | 59.6 → 37.3 |
| 17 + 5 | 60.7 → 34.0 | 67.3 → 31.6 |
| 1 + 64 | 44.6 → 35.9 | 49.0 → 35.5 |
| 128 + 128 | 50.8 → 34.9 | 57.3 → 31.2 |

Mean peak RSS was 78.1 → 78.1 MiB on Node 22 and 71.4 → 69.2 MiB
on Node 24. Run `node --expose-gc benchmarks/p0/interleave.mjs dist/interleave.js 2500`
separately for retention. ArrayBuffer bytes matched the baseline at
every checkpoint. Final heap usage differed by under 0.02 MiB.

The original 3+2 dashboard still beat the handwritten control at the
median in all four configurations. Separate-process p95 varied, including
0.55 → 0.75 ms for a Node 24 Wasm full refresh. To reduce differences
in host load, alternate both versions on identical feeds in one process.
Two runs of 1,000 paired updates per mode with reversed starting order
gave full-frame median changes within 0.005 ms and sliding p95 changes
within 0.003 ms. Full-frame p95 changed by at most 0.028 ms, with
the largest increase on Node 24 native (0.907 → 0.935 ms). Treat small
tail differences as unresolved. Local records are
`target/il/{general,general-mem,dashfull,dashslide,paired}.ndjson`.

##### Resizable buffer interleaving

After building TypeScript, run
`node benchmarks/p0/interleave.mjs dist/interleave.js 210 resizable`.
Repeat with `--expose-gc` before the script and 1,000 rounds to check
retention separately. The seven masks select a resizable left input
(1), right input (2), destination (4) or combination. Each join is
followed by a fixed join of the same shape. Both are checked byte for
byte. The resizing itself is covered in tests and excluded from timing.

Windows x64, one logical processor, two fresh processes per version
in old/new/new/old order. Each of 18 layouts has about 40,000 values.
Compare the previous paired 32-bit moves with bounded staging and
direct bulk copies. The table gives the median of the new/old time
ratios by case (60 samples per resizable case, 420 per fixed layout).

| Node | Resizable median | Resizable p95 | Following fixed median | Following fixed p95 |
| --- | ---: | ---: | ---: | ---: |
| 22.22.3 | 0.463 | 0.461 | 1.011 | 1.000 |
| 24.15.0 | 0.448 | 0.477 | 0.969 | 0.991 |

All 126 resizable medians fell on both versions. One p95 rose on each
(128+128 on Node 22 and 1+2 on Node 24, right input resizable).
Neither reproduced with the original fixture setup. Fixed medians
varied by layout, up to 5% slower. There was no consistent slowdown
across runs.

With in-place fixture initialization, mean peak RSS fell from 72.7 to
71.1 MiB and 76.9 to 75.2 MiB respectively. With the earlier
`Float64Array.from` setup, process peaks **rose** by 9–12 MiB.
Peak RSS includes setup and depends on GC timing. At all three
post-GC checkpoints the extra retained ArrayBuffer storage was
exactly 16 KiB on each runtime.

On the 16-batch dashboard, alternate two resizable inputs and two
fixed inputs with a fixed frame. Two paired runs of 480 updates with
reversed starting order on each Node and backend gave resizable full
refresh medians of 0.955–0.985 ms (previously 1.855–2.066 ms) and
slide medians of 0.277–0.281 ms (previously 0.357–0.377 ms).
Following fixed refreshes took up to 0.015 ms longer at median and
0.032 ms longer at p95. In separate processes over 720 refreshes,
fixed median and p95 increases were at most 0.003 and 0.006 ms.
Dashboard peak RSS rose by 0.4–1.5 MiB. Local records are
`target/il/{rafinal,ramix,ramemfinal,rabdash,rasolo}.ndjson`.

#### Batch regression diagnostics

Run `node benchmarks/p0/influence.mjs check` to compare every coefficient,
leverage and deletion error with the [original diagnostic](#regression-diagnostics).
All matched exactly on Windows x64 Node 22.22.3 and 24.15.0, native and
forced Wasm. The largest error against 400 separate refits was 2.09e-12
MiB or less. Tests also exercise a borderline design that triggers the
SVD fallback, singular inputs, unstable deletions and repeated recovery.

Use `node benchmarks/p0/influence.mjs batch 160` and substitute `qr` for
the ordinary control. Both export coefficients to JS. The original
QR/SVD study below predates that extra coefficient export. Native batches
delegate to the existing QR diagnostic. Wasm batches scope both input
imports, QR, the optional SVD, projection and solve. The error vector
starts as a copy of the original target data. No backend target export
is needed. The 160 repetitions of the 400 observations are a load control.

Two processes per method in ABBA order on one logical CPU. Pooled
median and p95 in milliseconds across 50 measured batches per process
after ten warmups. The short case averages 50 fits per batch, the large
case uses one. Peak RSS is the mean of process peaks. Ordinary → batch.

| Wasm | Rows | Median ms | p95 ms | Peak RSS MiB |
| --- | ---: | ---: | ---: | ---: |
| Node 22 | 400 | 0.116 → 0.120 | 0.318 → 0.275 | 109.9 → 90.9 |
| Node 22 | 64,000 | 6.09 → 5.79 | 11.67 → 7.53 | 143.9 → 71.9 |
| Node 24 | 400 | 0.113 → 0.119 | 0.247 → 0.224 | 119.9 → 120.7 |
| Node 24 | 64,000 | 5.44 → 5.12 | 11.57 → 5.89 | 165.5 → 76.5 |

For small one-off fits the ordinary API remains a good choice. The
scope added 4–6 µs to the median for 400 rows, with no consistent memory
advantage at that size.

Append `soak` to run 300 large fits per process. One initial Node 22
comparison showed p95 rising from 11.71 to 21.46 ms. Two fresh processes
per method in reverse-balanced order gave the following pooled timings
and mean process peaks. Median changes were within 1.3% in these repeats.
Tail timing is variable. The clearest gain is memory.

| Wasm | Median ms | p95 ms | Peak RSS MiB |
| --- | ---: | ---: | ---: |
| Node 22 | 6.38 → 6.45 | 12.68 → 9.44 | 253.8 → 85.9 |
| Node 24 | 5.73 → 5.76 | 11.74 → 8.75 | 266.2 → 90.6 |

Local records are `target/chains/qfinal-{time,soak}.ndjson` and
`target/chains/qrepeat-soak.ndjson`.

#### Regression diagnostics

Run `node benchmarks/p0/influence.mjs check` from the root after
building. The [application](../examples/array-apps/README.md#regression-diagnostics)
estimates resident memory in MiB from heap capacity, used heap and
external memory with an intercept. All 400 observations come from
`benchmarks/p0/telemetry.csv`. On Windows x64, Node 22.22.3 and 24.15.0,
native and Wasm, all signed deletion errors matched individual
least-squares refits within 2.1e-12 MiB. Zero-based row 300 had the
highest leverage and row 202 the largest absolute deletion error.
NumPy 2.2.6 agreed on both rows and the 39.81 MiB leave-one-out RMSE.
That error measures model fit. The recorded sequence is time-dependent
and this exercise does not establish forecasting accuracy.

Compare `node benchmarks/p0/influence.mjs svd 1` with `qr 1`.
Use 160 for a 64,000-row load control repeating the trace. Time imports,
fitting, leverage and errors. Check leverage sum and NumPy RMSE outside
the timer. Both paths export one thin basis, compute fitted values and
leverage in one pass, and reuse the owned target export for errors.
This removes separate prediction and residual buffers. SVD uses U
for leverage and solves with the singular values. QR bounds the condition number on R by propagating absolute values
through back substitution. It uses a small SVD only if the bound cannot
establish that the design passes the condition limit. An earlier version
always decomposed R. On 400 rows, that version showed higher Node 24
native peak RSS and Wasm p95 in two comparisons with the SVD baseline.
The separate refit check includes row gathering and is excluded here.

One logical CPU and one Rayon thread. Four fresh processes per method
in balanced order (QR, SVD, SVD, QR then the reverse assignment).
Each ran ten warmup and fifty timed batches
of 50 small or one large fit. Times are pooled median and p95 per fit
in ms (batch averages for small fits). RSS is median process peak in MiB.
All pairs show SVD → QR.

| Node | Backend | Rows | Median | p95 | Peak RSS |
| --- | --- | ---: | ---: | ---: | ---: |
| 22 | Native | 400 | 0.112 → 0.099 | 0.254 → 0.250 | 130.3 → 137.2 |
| 22 | Native | 64,000 | 4.918 → 4.867 | 8.484 → 7.831 | 130.8 → 157.8 |
| 22 | Wasm | 400 | 0.137 → 0.117 | 0.330 → 0.256 | 106.3 → 112.5 |
| 22 | Wasm | 64,000 | 7.320 → 6.868 | 15.862 → 12.335 | 145.1 → 134.0 |
| 24 | Native | 400 | 0.127 → 0.108 | 0.253 → 0.199 | 149.4 → 132.7 |
| 24 | Native | 64,000 | 5.992 → 5.819 | 12.045 → 11.161 | 126.7 → 128.2 |
| 24 | Wasm | 400 | 0.147 → 0.126 | 0.328 → 0.241 | 118.2 → 114.2 |
| 24 | Wasm | 64,000 | 7.197 → 6.413 | 14.767 → 12.816 | 150.1 → 151.0 |

Median and p95 times favored QR on this run. Peak RSS varied. On
Node 22 native the 64,000-row QR run peaked 27 MiB higher than SVD.
Use `qr 160 soak` and `svd 160 soak` for 300 fits with memory samples
every 50 fits. Two runs per method on that configuration reached
145 and 192 MiB for QR, 142 and 144 MiB for SVD. The larger QR run
returned from 175 MiB at fit 50 to 113 MiB at fit 300. The two QR runs
both ended with 11 MiB of external memory. The spikes matter for tight
process budgets even though the samples show no continuing climb.

Isolate the kernel before attributing these results to QR speed.
On a pre-imported 64,000×4 sine matrix, two fresh processes per
version with 20 warmups and 60 timed experimental QR calls showed
similar or lower peak RSS than the previous unchecked implementation.
Validating and scaling columns has a cost. Mean process medians rose
from 1.62 to 1.87 ms on Node 22 native, 1.36 to 1.75 ms on Node 22
Wasm, 1.58 to 1.85 ms on Node 24 native and 1.32 to 1.35 ms on Node
24 Wasm. These local measurements do not establish a general speedup.
Raw application runs are in `target/qr-final-speed.ndjson` and
`target/qr-soak.ndjson`.

#### Scoped forecast training

Use `node benchmarks/p0/least-squares.mjs batch . sustained` and
replace `batch` with `public` for the ordinary control. Append `duplicate`
for the rank-deficient design. The [batch application](../examples/array-apps/README.md#train-and-predict)
uses a single Wasm scope to import 100,000 chronological observations,
reject bad readings, select features in model order, center with training
statistics, fit the model and score the holdout. Both modes include
exporting predictions. Every job checks the intercept, four coefficients,
mean absolute error and all 16,000 held-out predictions to 1e-9.
The duplicate design also checks minimum-norm weight sharing.

Windows x64 on one logical CPU. Two fresh processes per mode in ABBA
order, ten warmups and fifty timed jobs each. Ordinary → batch, pooled
timings and mean process peaks. The timings include model retention.

| Wasm | Features | Median ms | p95 ms | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 | Independent | 8.11 → 7.68 | 22.60 → 9.56 | 308.3 → 99.3 |
| 22.22.3 | Duplicate | 8.36 → 8.28 | 21.04 → 10.54 | 307.4 → 98.6 |
| 24.15.0 | Independent | 8.32 → 7.55 | 21.48 → 10.07 | 307.0 → 103.3 |
| 24.15.0 | Duplicate | 7.98 → 7.48 | 19.89 → 9.77 | 327.6 → 104.4 |

Repeat with `--expose-gc` before the script for 300 independent-design
jobs. After warmup and every 50 jobs, collect three times with event
loop turns for finalizers. Final external memory fell from 469.1 to
42.7 MiB on Node 22 and 528.8 to 42.7 MiB on Node 24. The Wasm batch
check rejects a spread of 1 MiB or more after the warmup checkpoint.
This measures process external memory, including reserved capacity.
Local records are `target/chains/mlfinal{,mem}.ndjson`.

Native batches delegate to ordinary training and export the predictions.
A pilot using the full scope on native increased Node 22 peak RSS on
the independent design from 183 to 251 MiB. Four fresh processes per
mode on the delegated path gave median changes within 4% and mean peak
changes between −19 and +11 MiB. Node 22 duplicate-feature p95 rose
from 12.03 to 25.87 ms in that repeat after falling from 12.78 to
10.95 ms initially. Native tail performance is inconclusive. See
`target/chains/mlrepeat.ndjson`.

#### Least-squares training and scoring

The historical measurements below excluded prediction export from the timer.
The current benchmark includes that export for all modes.

Run `node benchmarks/p0/least-squares.mjs public . sustained` after
building. For the baseline use `bridge` and the old compiled checkout
path containing the same `examples/array-apps/prepare.mjs`. It exports
the prepared design and centered targets, imports both through the
experimental API, solves and transfers the coefficients back to the root.
The public path removes those transfers. Both include quality filtering,
centering, fitting an intercept and scoring. Every iteration checks all
four weights, the intercept and 16,000 predictions outside the timer.
The synthetic 100,000-row workload has 64,000 retained training rows.

Windows x64, one logical CPU and one Rayon thread. Four fresh processes
per cell in balanced order, each with ten warmups and fifty measured
requests. Pairs show the old bridge → public solver. Time is the pooled
median. RSS is the median of process peaks including checks.

| Node | Backend | Time, ms | Peak RSS, MiB |
| --- | --- | ---: | ---: |
| 22.22.3 | Native | 11.94 → 7.98 | 179.3 → 154.2 |
| 22.22.3 | Wasm | 11.13 → 8.58 | 315.0 → 303.8 |
| 24.15.0 | Native | 11.97 → 8.31 | 191.2 → 163.4 |
| 24.15.0 | Wasm | 9.52 → 7.60 | 384.1 → 310.4 |

The short runs used three warmups and twelve samples in eight processes
per cell. Median time fell in three configurations but rose from 10.23
to 11.10 ms on Node 22 native. Median peak RSS fell in all four. Host
load varied, so these are local diagnostics for repeated fitting of a
tall, well-conditioned table. No speed conclusion for arbitrary designs.
Local records are `target/lsqr-long.ndjson`, `target/lsqr-forward.ndjson`
and `target/lsqr-reverse.ndjson`. The earlier full-design SVD trial is
in `target/ls-forward.ndjson` and `target/ls-reverse.ndjson`.

#### Regression after the solver correction

Use `node benchmarks/p0/least-squares.mjs public . sustained duplicate`
to repeat with the fourth sensor copying the first. Both coefficients
should be 3. Omit `duplicate` for independent sensors. Compare with
`public` on a saved pre-correction build, using the same harness and the
Windows schedule above. Entries are before → after, in milliseconds
for median and p95, MiB for median process peak RSS.

| Node | Backend | Design | Median | p95 | Peak RSS |
| --- | --- | --- | ---: | ---: | ---: |
| 22 | Native | Duplicate | 7.83 → 7.62 | 25.05 → 24.91 | 156.94 → 157.57 |
| 22 | Native | Independent | 7.85 → 8.07 | 25.59 → 24.96 | 157.09 → 157.46 |
| 22 | Wasm | Duplicate | 8.54 → 8.42 | 22.12 → 20.47 | 308.72 → 307.26 |
| 22 | Wasm | Independent | 8.36 → 8.08 | 23.97 → 26.14 | 308.98 → 308.11 |
| 24 | Native | Duplicate | 7.73 → 7.60 | 19.21 → 17.17 | 165.81 → 164.31 |
| 24 | Native | Independent | 7.84 → 7.85 | 17.39 → 22.07 | 166.31 → 162.80 |
| 24 | Wasm | Duplicate | 7.65 → 7.50 | 20.43 → 16.23 | 311.17 → 312.16 |
| 24 | Wasm | Independent | 7.66 → 7.89 | 19.48 → 20.30 | 304.60 → 311.39 |

Median changes stayed within 3.4%. Node 24 independent inputs showed
the largest native p95 and Wasm RSS increases. Reversing process order
for that design gave native p95 of 21.28 → 20.39 ms and Wasm peak RSS
of 311.53 → 310.39 MiB. The increases did not repeat. Treat the
whole-request differences as local variation pending further evidence.

Isolate scaling changes with pre-imported 64,000×4 designs. Alternating
the two Wasm builds in one process for 20 warmups and 200 measured fits
per build showed a repeatable Node 24 slowdown with integer bit maxima.
Restoring the finite check and floating-point maximum brought median
fit times to 1.25 versus 1.21 ms before the correction, and 1.28 versus
1.25 ms for duplicates. Node 22 changed by less than 1% on both designs.

A separate Node 22 diagnostic reused a 64,000×4 matrix with three
orthogonal ±1 columns and a copy of the first. Two fresh processes per
build and backend, five warmups and 25 timed calls per operation. Median
times for rank and pseudoinverse fell from 1.99 and 3.37 ms to 1.65
and 2.53 ms on native, and from 1.55 and 3.38 ms to 1.30 and 2.65 ms
on Wasm (averages of process medians). Peak RSS across both operations
fell from 108 to 106 MiB native and 96 to 84 MiB Wasm. The original
pseudoinverse failed the equal-weight check. Only the corrected build
is suitable for this example.

## Cost of the column correction

**Local diagnostic on Windows x64, Node 22.22.3, 16 December 2026.**
Keep the [numerical correction](implementation/07-numerical-correctness.md#column-statistics).
The [follow-up](#column-means-after-optimization) targets Float64 means
down row-major columns. In the original comparison the corrected Float64
build took longer in all three adjacent process pairs on the
million-row direct projection, conditioned summary worker and CSV calculation.
No before/after pair passed the timing screen on both sides. The observations
identify a risk. The size of the slowdown remains uncertain.

### Where the time went

Times below are medians of three process medians in milliseconds. Each
request has eight features. The direct projection imports arrays, normalizes
without conditioning, projects and exports four summary vectors. The worker
also copies the request, conditions its values and uses blocked projection.
The CSV row covers one numerical iteration on already conditioned telemetry.
Keep these boundaries separate. Peak RSS is the median process high-water
mark in MiB, including setup and warmups, before hashing the CSV file.

| Workload | Float64 before → after, ms | Float64 peak, MiB | Float32 before → after, ms | Float32 peak, MiB |
| --- | ---: | ---: | ---: | ---: |
| Direct 1M × 8 → 8 | 239.39 → 307.29 | 653 → 652 | 219.09* → 215.66 | 348 → 347 |
| Worker 100K × 8 → 2 | 19.45 → 20.28 | 197 → 197 | 17.25 → 16.96 | 216 → 228 |
| Worker 1M × 8 → 8 | 397.74 → 460.33 | 552 → 552 | 315.78 → 314.80 | 341 → 340 |
| CSV 1M × 8 | 130.81 → 163.87 | 626 → 626 | 137.81 → 139.35 | 414 → 414 |

An asterisk in either table marks an incorrect result. Exclude those
comparisons from performance decisions. Maximum absolute error in the
direct Float32 summary fell from 0.0250 to 6.82e-7. Both builds passed all
432 conditioned worker jobs and all 108 CSV iterations. The corrected
build passed every check across both profiles.

The Float64 CSV mean stage rose from 22.17 to 52.40 ms. Standard deviation
went from 30.46 to 31.48 ms. Measured together, these two operations went
from 52.41 to 83.89 ms. The rest of the iteration went from 79.29 to
79.57 ms. These are separate medians. Float32 already packs columns before
reducing them. Its two operations took 23.13 and 23.12 ms, with an
additional 42.82 and 42.64 ms for the statistics copy.

### Direct reductions and logical reads

These calls time `mean` and population `std` together, including typed
exports. Import and any `x.T.copy()` happen before timing. Strided reads
reduce axis 0 of the original matrix. Packed reads reduce axis 1 of the
transpose copy. The 100K fixtures repeat −3, −1, 1, 3 with phases and
scales per column. Offsets of 1e12 for Float64 and 1e6 for Float32 leave
the represented deviations unchanged. The 1M batch uses the example data.

| Resident input | Float64 strided, ms | Float64 packed, ms | Float32 strided, ms | Float32 packed, ms |
| --- | ---: | ---: | ---: | ---: |
| 100K centered | 3.03 → 5.33 | 1.05 → 1.16 | 1.95* → 1.71 | 1.44 → 1.40 |
| 100K large offset | 2.58* → 6.67 | 0.96 → 2.42 | 2.05* → 3.32 | 1.41 → 2.70 |
| 1M batch | 55.56 → 90.11 | 33.55 → 34.76 | 57.41* → 57.21 | 22.79 → 24.72 |

The unchanged centered `sum` control also failed the stability screen
(Float64 1.12 → 1.17 ms, Float32 0.89 → 0.90 ms). The new direct means
were exact on these balanced inputs. The old strided Float32 centered
case missed the standard deviation by up to 0.0101 even with exact means.

The [read-count test](../crates/core/src/reduce.rs) removes timing noise.
On a 100K line, each of the two center checks stops at the second reading
for centered data. The mean and variance then require **300,004** logical
reads in total. Eligible large-offset data required **500,000** in both
precisions. These counts measure calls to the value reader. Cache traffic
and the exceptional overflow fallback are outside the test. The centered
Float64 slowdown persisted even with early rejection, pointing to the
generic strided reader selected for pairwise means.

### Reproduction and limits

Follow the [developer commands](development.md#cost-of-column-statistics).
The two ordinary installs had matching runtime JavaScript, computation
and worker code. Native SHA-256 changed from
`4b58107d8e6fb2607f8eb900da5c3238a879db1a2e4b0711c3c0d375d6402078` to
`fb799761e47dbbc8039bb5527974f510be79a646c95acdcdf6559bdb2ff85898`.
The before consumer was `target/summary-1216/installed/consumer`. The
after consumer, raw `profile/` and `apps/` launches, receipts and host
readings are under `target/post-stats-1216/` in this working checkout.
The telemetry SHA-256 was
`2113857c329ae4cd5cbad2781284f02d344ecf7c7d11af4b4bf121985adf638e`.

For each case six fresh processes ran in A, B, B, A, A, B order, with
ordinary GC and seven thread settings at one. Each ran three warmups
and six rounds. A round averages eight calls for 100K resident data,
four for the 100K worker or one for 1M cases. Inputs matched across builds.
Check the independent answer and repeatability within each build because
corrected rounding can change the output hash. Only 5 of 44 timing series
met both 5% MAD and 10% range limits within and across launches. CPU
readings were 69%, 90%, 100% before the first profile and 44%, 42%, 37%
before the second. The [same-build control](#timing-control-on-16-december)
retry remains unused. These profiles support no peer speed ranking.

The separate [installed memory diagnostic](#installed-preprocessing-memory)
used the corrected binary in the benchmark layout. All 54 checks passed.
For 100K Float64 rows, median process peaks in MiB were 85.5 for ndarx,
96.1 for numpy-ts 1.7.0 and 56.3 for TypedArrays inline. In fresh workers
they were 110.4, 145.7 and 84.0 respectively. See `memory.json` under
the same local results directory. The three-way comparison excludes
persistent workers and Pyodide.

## Column means after optimization

**Windows x64, Node 22.22.3, 16 December 2026.** The [optimized reader](development.md#cost-of-column-statistics)
reduced the observed Float64 time in all nine paired million-row application
comparisons. All input and result hashes matched across the two builds
for all 22 cases and 3,924 calls, including warmups. This comparison uses
the **corrected** build as its baseline. Earlier timings above used a
different baseline and a different host load.

Each cell gives the before and after medians of three process medians.
The [same two commands](development.md#cost-of-column-statistics) and
[measurement boundaries](#where-the-time-went) apply. RSS is the median
peak for the entire process, rounded to the nearest MiB.

| Workload | Float64 ms | Float64 peak MiB | Float32 ms | Float32 peak MiB |
| --- | ---: | ---: | ---: | ---: |
| Direct 1M × 8 → 8 | 301.60 → 245.03 | 653 → 652 | 208.69 → 201.82 | 347 → 347 |
| Worker 100K × 8 → 2 | 20.07 → 19.08 | 197 → 197 | 16.49 → 16.77 | 227 → 227 |
| Worker 1M × 8 → 8 | 459.30 → 400.54 | 554 → 554 | 304.39 → 312.11 | 342 → 341 |
| CSV 1M × 8 | 161.18 → 133.28 | 626 → 626 | 137.98 → 135.94 | 414 → 414 |

The Float64 CSV mean stage fell from 52.19 to 24.52 ms. Standard deviation
went from 31.91 to 30.90 ms. Reading the input, transposing and multiplying
matrices remain separate costs. Float32 outcomes were mixed. Two of three
process pairs took longer for the large Float32 worker. Retain the
conditioning and transpose copy for now.

| Mean and population std on resident data | Float64 strided, ms | Float64 packed, ms | Float32 strided, ms | Float32 packed, ms |
| --- | ---: | ---: | ---: | ---: |
| 100K centered | 3.45 → 2.25 | 0.87 → 0.89 | 1.63 → 1.71 | 1.39 → 1.40 |
| 100K large offset | 5.37 → 3.93 | 2.02 → 2.01 | 3.29 → 2.88 | 2.67 → 2.54 |
| 1M batch | 85.84 → 59.32 | 35.05 → 31.98 | 51.41 → 50.66 | 24.71 → 24.30 |

Combining the translation check with residual accumulation reduced
logical reads for the 100K offset test from 500,000 to 300,016 in both
precisions. The early-rejection case remained at 300,004. A disqualifying
reading after the first eight can now cost the remainder of that block
before fallback. The [numerical tests](implementation/07-numerical-correctness.md#column-statistics)
exercise late rejection, residual overflow and missing values. The first
axis still uses an owning C-order copy.

**Limitations.** Only one of 44 timing series met the 5% MAD and 10%
range requirements. Even the unchanged strided sum control moved from
0.69 to 0.56 ms in Float64 and 0.86 to 0.73 ms in Float32. The direction
of the Float64 observations and the deterministic reduction in reads
support retaining the change. No precise speedup or peer ranking follows.
Host CPU samples were 26%, 24%, 19% before applications and 23%, 17%, 20%
before the column and worker profile. The separate A/A retry remains unused.

The ordinary local installs were `target/post-stats-1216/service/consumer`
and `target/column-1216/service/consumer`. The new native SHA-256 was
`4852277a89ffee8b18f95e57dac80afee38ad957eebeb27da434b1ac5fc4f741`.
The installed runtime JavaScript and application code matched. The local
`target/column-1216/` directory contains `apps/`, `profile/`, CPU samples,
the installation receipt, and a separate `sweep.cjs` check. That check
matched all 11,616 returned values using `Object.is` for means, NaN-skipping
means, variance and standard deviation on original, packed and reversed
inputs. The [million-row Float32 proofs](testing.md#application-precision-controls)
passed for direct projection, conditioned projection and conditioned CSV
on Node 22.22.3 and 24.15.0 with native and scalar Wasm. All four
backends passed the installed smoke on both Node versions. These are
development builds from a modified checkout.

## Persistent summary worker timing

**Local engineering profile, Windows x64, 16 December 2026.** No
repeatable speedup. All eight million-row comparisons had higher median
end-to-end latency with [blocked summaries](native-memory-ownership.md#blocked-native-summaries).
The blocked implementation took longer in 23 of the 24 adjacent pairs
of process medians at that size. Every series failed at least one
repeatability check. The unchanged projection path at the block boundary
also varied substantially. Treat the direction as a regression risk and
leave the magnitude open.

The [driver](../benchmarks/summary-worker-timing.mjs) compared ordinary
native consumers with identical package archives, native binaries and
worker dependencies. Only the computation module changed. The seven
benchmark thread settings were one. Three consecutive five-second host
CPU utilization readings before profiling were 61%, 68% and 73%. This
targeted worker profile is separate from the operation scorecard and
peer transfer study. Neither campaign was retried.

For each case, six fresh processes ran serially in previous, blocked,
blocked, previous, previous, blocked order. Each kept one worker, used
ordinary GC and submitted one job at a time. Three warmups preceded six
measured rounds. A round averaged twelve requests for boundary cases or
one for million-row cases. All 4,032 calls including warmups passed the
analytical check. Input and result hashes matched between versions.

Each cell lists **previous / blocked** milliseconds per request. Take the
median of the six round averages in each launch, then the median of three
launch medians. Require MAD at most 5% and range at most 10% of the
median inside each launch and across launch medians. All observations
were retained. The following numbers are descriptive only.

| Node and dtype | 1M × 8 to 8 | 1M × 8 to 2 | At boundary | Four rows over |
| --- | ---: | ---: | ---: | ---: |
| 22.22.3 Float32 | 345.14 / 400.76 | 228.26 / 250.40 | 17.75 / 13.09 | 15.51 / 14.37 |
| 24.15.0 Float32 | 316.12 / 356.51 | 220.39 / 236.24 | 12.00 / 10.89 | 11.33 / 12.82 |
| 22.22.3 Float64 | 448.31 / 467.68 | 398.37 / 413.02 | 5.21 / 5.35 | 5.76 / 7.65 |
| 24.15.0 Float64 | 364.07 / 438.50 | 289.66 / 339.21 | 4.91 / 4.86 | 5.21 / 6.21 |

The last two columns use eight inputs and eight outputs. Both workers
use whole-matrix projection at 32,768 rows for Float32 and 16,384 rows
for Float64. Four extra rows trigger a second block only in the new
worker. The four-row pattern preserves the same population statistics.

### Memory at the same sizes

Separate untimed checks ran four consecutive summaries per worker.
The table gives **previous / blocked** median sampled peak RSS in MiB
over three fresh processes per cell. The same Node versions, native
installs and fixture shapes were used. These memory checks used the
ordinary thread environment. All 72 processes matched the timed input
and summary hashes, passed the full-output checks and recovered from
two rejected requests on generation one.

| Node and dtype | 1M × 8 to 2 | At boundary | Four rows over |
| --- | ---: | ---: | ---: |
| 22.22.3 Float32 | 407.5 / 358.9 | 96.6 / 96.6 | 92.5 / 95.9 |
| 24.15.0 Float32 | 416.8 / 340.2 | 106.0 / 105.4 | 101.2 / 105.4 |
| 22.22.3 Float64 | 589.5 / 454.5 | 86.9 / 85.7 | 86.1 / 90.7 |
| 24.15.0 Float64 | 603.8 / 461.7 | 96.0 / 95.9 | 95.2 / 101.4 |

The narrower million-row jobs retained the memory benefit. With only
four extra rows, staging and reimporting all scores increased the
observed peak in every configuration. The [follow-up](#summary-block-activation)
tested a separate activation threshold with the same 4 MiB blocks.

### Score transfer cost

For one million rows and eight outputs, staging the scores crosses the
JS boundary twice, adding 64 MB of Float32 or 128 MB of Float64 payload
inside the worker. Only the four short summaries go to the caller. The
recorded export stage included typed export, finite checks and any
row-major block copy. Its observed medians went from 0.09–0.11 ms to
49–64 ms on these four cases. Float32 column assembly and the score
reimport are separate costs. These stages do not isolate the cost of
any single instruction. Preserve rejection of non-finite scores when
investigating the extra pass through the exported data.

See the [reproduction instructions](development.md#summary-worker-latency).
Raw observations and per-process stability records are in
`target/summary-timing-1216/`. The local consumers were
`target/normalize-1216/exports/consumer/` and
`target/summary-1216/installed/consumer/`.

## Summary block activation

**Windows x64, 16 December 2026.** Keep the 4 MiB target. A native
summary can now stay whole for longer because its projection needs no
typed export of all the scores. With eight features the new whole-matrix
limits are 21,845 rows for eight Float64 outputs or 29,127 for two.
Float32 fits 43,690 or 58,254 rows respectively. Above these limits the
block sizes are unchanged. The [memory experiment](native-memory-ownership.md#choosing-when-to-stage-summary-scores)
explains why simply doubling the threshold was rejected.

The [timing driver](development.md#summary-worker-latency) used two ordinary
local installs with the same native binary, JavaScript and live worker
dependencies. Only `compute.mjs` changed. The new version also replaces
the per-element callback in the finite-value check with an indexed loop.
This comparison measures both changes together. The million-row calls
remain blocked on both sides, so their differences cannot come from
the threshold.

### End-to-end timing

Each cell gives previous / new milliseconds per summary, using the median
of three process medians. The first three columns of measurements use
complete four-row patterns around the old and new cutoffs. The first
two now run whole. The last two still run in blocks.

| Node | Precision | Outputs | Just above old | Last whole cycle | First blocked cycle | 1M rows |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 22.22.3 | Float64 | 8 | 4.74 / 3.34 | 5.97 / 4.77 | 6.30 / 5.85 | 402.35 / 397.17 |
| 24.15.0 | Float64 | 8 | 4.77 / 3.41 | 5.93 / 4.68 | 5.88 / 5.70 | 399.21 / 378.60 |
| 22.22.3 | Float32 | 8 | 7.95 / 7.61 | 10.28 / 10.07 | 10.60 / 9.59 | 305.79 / 286.63 |
| 24.15.0 | Float32 | 8 | 7.74 / 8.11 | 11.27 / 10.89 | 11.65 / 9.87 | 304.37 / 276.64 |
| 22.22.3 | Float64 | 2 | 4.53 / 4.34 | 5.67 / 4.71 | 5.53 / 5.23 | 268.27 / 262.34 |
| 24.15.0 | Float64 | 2 | 4.70 / 4.59 | 5.01 / 5.03 | 5.17 / 5.08 | 269.70 / 261.74 |
| 22.22.3 | Float32 | 2 | 8.53 / 8.23 | 9.49 / 9.42 | 9.36 / 9.25 | 214.58 / 213.11 |
| 24.15.0 | Float32 | 2 | 9.28 / 9.55 | 10.39 / 9.84 | 10.14 / 9.86 | 209.93 / 204.15 |

The new worker had lower medians in 13 of the 16 cases that switched
paths and in 38 of their 48 adjacent launch pairs. Only three of 64
timing series met the 5% MAD and 10% range limits within and across
launches. No comparison passed on both sides. Treat these as local
observations. In particular the small Float32 differences are mixed.

### Cost of exporting scores

For a million rows and eight outputs, both versions still export each
score, check it for finiteness, assemble scores and import them once.
The four short result vectors are included in export time. The new
component medians are calculated separately and need not sum to the
aggregate median. Float32 column assembly is in `transposeCopyMs` and
score reimport is in `importMs`, both inside compute.

| Node | Precision | Previous / new export ms | New typed export ms | New finite check ms | New row copy ms |
| --- | --- | ---: | ---: | ---: | ---: |
| 22.22.3 | Float64 | 49.27 / 27.07 | 11.47 | 11.17 | 4.42 |
| 24.15.0 | Float64 | 50.25 / 22.52 | 10.84 | 7.03 | 4.57 |
| 22.22.3 | Float32 | 35.94 / 11.89 | 2.02 | 9.89 | 0 |
| 24.15.0 | Float32 | 37.89 / 8.52 | 2.40 | 6.20 | 0 |

All 6,048 requests, including warmups, matched the analytical reference
and the corresponding input and output hashes. Each case ran serially
in A, B, B, A, A, B order with seven thread settings at one, ordinary GC,
one worker per process, three warmups and six rounds. A round used six
jobs near the thresholds or one at a million rows. Host CPU readings
before each profile were 25%, 31%, 43% and 28%, 21%, 25%. No formal
operation or peer timing retry ran.

The previous consumer was `target/column-1216/service/consumer`. The
new consumer is under `target/switch-1216/service/consumer`. Both use
the [same optimized binary](#column-means-after-optimization). The
local `target/switch-1216/profile-{22,24}/` records contain the setup
hashes, each launch, all raw stage timings and the stability reports.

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

The [historical gate design](../plan-history.md) separates offline
validation from trusted collection and controlled-host acceptance.
The proposed policy requires at most 5% MAD before applying a 90%
throughput floor. The offline evaluators implement fixed floors.
Trusted execution and authorized review remain open. Schema-2 checkout
observations cannot serve as approved beta baselines.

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

## Array workflow comparison

On 23 December 2026, compare the local development build with the saved
checkout immediately before the ten workflow changes. Both used release
binaries. Each batch processes a 4,096 × 8 table. It rotates the order of
five tasks to reduce ordering effects. The comparison includes scoped
percentiles, standard deviation followed by a mean, mask and sum, stable
ranking and gather, and Float32 construction from a JS list. The baseline
constructs a Float64 array then casts it. The changed route directly
requests Float32. Results are specific to this mix.

| Windows x64 | Median µs before → after | p95 µs before → after | Peak RSS MiB before → after |
|---|---:|---:|---:|
| Node 22.22.3 native | 1,218 → 921 | 1,908 → 1,432 | 211.7 → 167.7 |
| Node 22.22.3 Wasm | 3,385 → 2,210 | 6,394 → 3,661 | 193.4 → 157.9 |
| Node 24.15.0 native | 1,252 → 930 | 1,923 → 1,456 | 205.6 → 161.9 |
| Node 24.15.0 Wasm | 2,678 → 1,544 | 4,113 → 2,895 | 188.7 → 153.8 |

Each cell uses 11 fresh processes per build, alternating launch order,
20 warmups and 120 timed batches per process. Timings pool 1,320 samples
per build using nearest-rank p95. Peak RSS is the median process high
water mark. Each task checks a scalar result for equality across runs.
Separate [NumPy checks](development.md#array-workflow-checks) compare full
outputs. The first shorter comparison found an 11% native ranking slowdown.
A contiguous gather with fixed-width copies brought the combined rank
and gather median below baseline on both tiers. In the longer mixed run
the native mask-and-sum median moved from 76 to 79 µs on Node 22
and 76 to 77 µs on Node 24. Its p95 went from 101 to 98 and 102 to
102 µs respectively. In a separate mask-and-sum comparison, all four
medians were within 1 µs of baseline. Node 24 Wasm p95 rose from 153 to
164 µs on that run. Three further pairs measured 160 → 147, 147 → 143
and 143 → 151 µs. The tail varied in both directions. Measure individual
jobs before extrapolating.

To compare builds, retain a separate copy of the previous built package
including its loader and binaries. From the updated checkout run the
[workflow driver](../benchmarks/p0/array-workflows.cjs), passing that
directory. The optional mask run isolates selection and summation.
The local comparison used the following paths.

```sh
node benchmarks/p0/array-workflows.cjs target/fit-review/before10
node benchmarks/p0/array-workflows.cjs target/fit-review/before10 --mask
```

### Reading ranked matches and alert coordinates

The [local application trials](../plan.md#local-application-trials-23-december)
exposed two workarounds. These Windows x64 diagnostics isolate readback
after sorting or locating matches. For each result take the median of four
fresh processes, alternating the workaround and new implementation, with
30 warmups. Process peak RSS includes setup and garbage collection.
These figures do not measure end-to-end search or alert detection.

- **Ranking** held 131,072 Float64 scores, Int32 IDs and their permutation.
  Over 200 calls, exporting the permutation and scores and selecting ten
  matches in JS took 0.382–0.425 ms at median across Node 22.22.3 and
  24.15.0 on native and Wasm. Slicing the first ten indices and gathering
  both outputs took 0.020–0.027 ms. p95 fell from 0.529–0.664 to
  0.037–0.070 ms. Peak RSS fell by 22–82 MiB. Reuse imported IDs.
- **Coordinates** held 65,536 pairs and exported nested lists 80 times.
  The old `tolist()` took 5.01–10.92 ms at median. The new one took
  1.06–1.36 ms. Peak RSS rose by 6–12 MiB on Node 22 and fell by
  19–75 MiB on Node 24. The evaluator's manual Int32 export and pairing
  loop took 1.05–1.17 ms. On Node 24 Wasm its p95 was 4.10 ms compared
  with 5.01 ms for the new method. Retain flat indices when the consumer
  accepts them. Preallocating the outer list was faster at median but
  intermittently raised Node 24 native peak RSS above 240 MiB.

## Dependency setup

Start with [the root setup](development.md#clean-setup). For cross-library
comparisons, standalone regressions or benchmark-enabled compatibility
generation, install the separate [benchmark dependencies](../benchmarks/package.json).

```sh
npm run bench:install
```

This uses the benchmark lockfile and disables legacy native install
hooks. The root audit excludes that dependency tree. Restrict it to
trusted local benchmark data. Use `benchmarks/numjs-numeric.cjs` to
avoid loading the unused image and sharp entry point. Keep Python
[comparison profiles](development.md#isolated-comparison-profiles)
separate from fixture generation.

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

For a local replay, install the Rust version in `rust-toolchain.toml` and
export `RUSTUP_TOOLCHAIN=1.95.0` before starting the collector. The release
job installs and checks this version. The checkout and temporary installed
package have different working directories, so relying on rustup directory
discovery can produce different host metadata. A native/Wasm mismatch
identifies the sample, tier and differing host keys. Keep both environments
under the same pin and rerun the complete profile in a fresh directory.
The host probe does not establish which compiler built an archive.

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

## Vibration monitor

From the repository root after building, run each method in a fresh
process. Set `NDARX_FORCE_WASM=1` for Wasm and `0` for native. Use the
pinned NumPy environment from `tests/crossval` for the oracle.

```powershell
node benchmarks/p0/fourier.mjs bank 64
node benchmarks/p0/fourier.mjs fft 64
node benchmarks/p0/fourier.mjs fft.js 64
node benchmarks/p0/fourier.mjs fft 2047
node benchmarks/p0/fourier.mjs fft.js 2047
node benchmarks/p0/fourier.mjs oracle | python benchmarks/p0/fourier_numpy.py
```

Windows x64, Node 22.22.3 and 24.15.0, one logical CPU, one Rayon thread.
Each row gives medians across three fresh processes with rotating method
order. Each process warms up for 32 frames and times 512 frames, yielding
every eight. Times include centering, transforms, conversions, owned
amplitudes and peak selection. Setup excludes module loading. First call
includes lazy planning. RSS is the whole process high-water mark.

| Node | Method | 64 bins setup / first ms | 64 bins median / p95 us | Peak MiB | 2,047 bins median / p95 us | Peak MiB |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 22 | Native projection | 7.82 / 2.07 | 216 / 338 | 89.4 | unavailable | |
| 22 | Native FFT | 0.13 / 4.84 | 143 / 214 | 87.1 | 231 / 571 | 92.1 |
| 22 | Wasm projection | 8.90 / 12.30 | 604 / 1278 | 85.3 | unavailable | |
| 22 | Wasm FFT | 0.13 / 9.73 | 161 / 500 | 82.5 | 273 / 920 | 88.0 |
| 22 | fft.js 4.0.4 | 0.68 / 1.93 | 29 / 32 | 40.7 | 73 / 146 | 40.8 |
| 24 | Native projection | 9.69 / 4.47 | 226 / 509 | 95.9 | unavailable | |
| 24 | Native FFT | 0.52 / 2.48 | 133 / 281 | 92.3 | 225 / 527 | 91.3 |
| 24 | Wasm projection | 10.78 / 19.72 | 580 / 1179 | 96.4 | unavailable | |
| 24 | Wasm FFT | 0.12 / 13.13 | 153 / 626 | 85.5 | 235 / 700 | 92.7 |
| 24 | fft.js 4.0.4 | 2.80 / 7.16 | 28 / 31 | 45.3 | 65 / 134 | 45.6 |

The 4,096-sample FFT eliminates a 4 MiB basis import at 64 bins and
keeps the same per-frame boundary traffic. The direct real FFT reuses
typed buffers and needs no ndarx transfers. It leads on these bounded
power-of-two signals. An exploratory one-bin run showed no consistent
win over projection, so retain the narrow path. See the [installed
worker results](testing.md#full-size-signal-and-regression-soaks) for
longer workloads. These local diagnostics establish no portable speed claim.

The oracle sends the same two-tone frame to fft.js and NumPy 2.2.6.
Both transforms and all positive amplitudes passed on both Node majors
and backends. The 3,188 Hz peak had amplitude 1.5. Maximum complex
error against NumPy was below 6.5e-13 forward and 7.2e-15 inverse.
Round-trip error was below 9e-15 and amplitude error below 4.5e-16.

### One-sided vibration monitor

The monitor now uses `rfft` in FFT mode. Compare
`node benchmarks/p0/fourier.mjs full 2047` with
`node benchmarks/p0/fourier.mjs fft 2047`. Repeat for 64 bins.
Both use the same real transform plan. The full control also mirrors
negative frequencies. At N = 4,096 the two output vectors together
shrink from 65,536 to 32,784 bytes. The requested amplitude exports and
frame import stay the same size. Narrow projection bands are unchanged.

Windows x64, one logical CPU, Node 22.22.3 and 24.15.0, native and
forced Wasm. Each comparison uses four fresh processes per method in
ABBA then BAAB order, with 32 warmup and 512 timed frames per process.
Each cell compares the median of the four process statistics, full FFT
first. Timings include centering, import, transform, band selection,
amplitude calculation and peak detection on synthetic two-tone frames.

| Node | Backend | Bins | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: | ---: |
| 22 | Native | 64 | 130.8 → 114.0 | 247.6 → 258.8 | 89.0 → 73.1 |
| 22 | Native | 2,047 | 178.7 → 165.7 | 574.0 → 414.1 | 80.9 → 75.1 |
| 22 | Wasm | 64 | 144.4 → 125.5 | 538.6 → 471.5 | 80.9 → 72.1 |
| 22 | Wasm | 2,047 | 209.4 → 182.1 | 715.3 → 649.7 | 81.8 → 74.3 |
| 24 | Native | 64 | 114.2 → 102.6 | 265.8 → 247.0 | 86.0 → 79.8 |
| 24 | Native | 2,047 | 166.7 → 153.8 | 500.9 → 444.6 | 85.7 → 82.0 |
| 24 | Wasm | 64 | 136.9 → 124.0 | 589.7 → 549.4 | 85.7 → 83.0 |
| 24 | Wasm | 2,047 | 186.3 → 164.7 | 622.5 → 618.7 | 89.9 → 83.0 |

The 64-bin Node 22 native p95 increase did not repeat. Eight more
fresh processes per method gave 204.7 → 142.3 µs at p95 and
118.4 → 105.5 µs at median (`target/rf-tail.ndjson`). Treat tail
latency as variable.

The oracle command above also checks the one-sided output against the
full prefix and NumPy 2.2.6 `rfft`. Maximum complex error was 5.09e-13
or less across all four configurations. Amplitudes agreed with fft.js
within 1e-12. NumPy can return negative zero in a constant signal's
imaginary bins. The fixture generator preserves ndarx's +0 convention
for those exact zeros. Local process summaries are in
`target/rf-clean.ndjson`.

### Channel and filter platform checks

The [comparison snapshot](https://github.com/valerypopoff/ndarx/tree/2a6b5e90d95498c973beda4d892df7268169caa7)
includes the Rust and JS sources, prior and current relaxed SIMD Wasm
artifacts and [check.sh](https://github.com/valerypopoff/ndarx/blob/2a6b5e90d95498c973beda4d892df7268169caa7/check.sh).
Run `bash check.sh /tmp/ndarx-results` from that snapshot after building
the native library and facade as in the test workflow. The earlier Wasm
artifact has an unused experimental export. Both sides use the same
facade. Compare within a host and Node version.

Four alternating fresh-process pairs, one Rayon thread. Compare
`rmsColumns` and `nanstdColumns` with the same build's scoped equivalents.
RMS includes the resultant and uses 512 warmups. Spread uses 64 warmups
and covers regular and mixed batches in both precisions. Both measure
512 calls. Each summary below uses the median of each process metric.
Speedups are ratios of medians. RSS savings refer to process peaks.
See [workload shapes](#raw-channel-reductions).

| Host and Node | RMS native / Wasm | Spread native | Spread Wasm | Spread p95 reduction | Spread RSS saved |
| --- | --- | --- | --- | --- | --- |
| Linux x64 22.22.2 | 2.42× / 2.33× | 4.14–4.86× | 4.04–4.34× | 75–81% | 0.9–71.6 MiB |
| Linux x64 24.22.3 | 2.46× / 1.79× | 4.02–4.85× | 3.94–4.18× | 68–83% | 4.2–71.0 MiB |
| Apple M1 22.24.0 | 2.24× / 2.57× | 3.30–3.79× | 3.00–3.60× | 63–80% | 4.9–96.6 MiB |
| Apple M1 24.24.0 | 2.24× / 2.56× | 3.27–3.52× | 2.69–3.36× | 64–80% | 6.3–83.3 MiB |

RMS p95 fell 60–81% and peak RSS fell 0.8–8.8 MiB. The raw RMS
calculation runs in JS on either backend. The comparison includes
the backend-specific scoped baseline.

For Wasm filtering, each cell gives median / p95 in µs and peak RSS in
MiB before → after. Standalone runs use 4,096 frames. Mixed runs use
2,048 jobs per workflow, including invalid imports, regression and
summaries. The mixed RSS covers all three jobs. The gain column isolates
the median time to apply the two quadrature gains in µs.

| Host and Node | Gain | Standalone | Mixed |
| --- | --- | --- | --- |
| Linux 22 | 1.80 → 1.20 | 68.6/113.6/78.9 → 63.9/114.5/80.8 | 71.7/115.7/116.6 → 71.4/123.8/122.4 |
| Linux 24 | 1.63 → 0.93 | 51.6/97.5/85.2 → 50.8/90.8/85.6 | 60.0/113.5/133.1 → 58.2/98.2/133.2 |
| Apple M1 22 | 2.48 → 1.79 | 98.8/299.3/76.9 → 99.1/346.6/76.1 | 110.2/374.3/113.2 → 104.1/350.3/118.6 |
| Apple M1 24 | 2.23 → 1.35 | 83.7/253.3/85.1 → 79.5/217.2/87.0 | 89.0/268.8/131.3 → 87.3/265.4/132.1 |

Linux ran on Ubuntu under WSL2 on a Core Ultra 5 245KF. To check timing
noise, repeat just the filter and stage commands with eight alternating
pairs under `taskset -c 4,5`. Gain time fell 32% and 44% on Node 22 and
24. Mixed filter medians improved 2–3% and peak RSS fell 1.3–1.4 MiB.
On Node 24 the standalone median moved from 52.36 to 52.52 µs and p95
from 93.89 to 96.15 µs. Only four of eight pairs improved standalone
p95. On Node 22 the mixed p95 and RSS increases in the table reversed
with CPU affinity. These results show no consistent full-workflow
latency or memory win for filtering.

The [first Mac run](https://github.com/valerypopoff/ndarx/actions/runs/50798219492)
found one-ULP differences in two of five mean-square outputs for
4,096 rows and 16 inputs. The [corrected run](https://github.com/valerypopoff/ndarx/actions/runs/50800047351)
kept the exact comparison, balanced ARM64 Faer blocks across the kernel
threshold and added adjacent-size cases. For 4,096 × 16 × 5 the largest
centered tile in this trial took 57 KiB instead of 16 KiB. This is separate from
the raw reductions. The [projection control](https://github.com/valerypopoff/ndarx/actions/runs/50801309617)
matched the whole product for 1,034 shapes per Node version. However,
the 4×2 case slowed from 64.7 to 81.6 µs on Node 22 and from 60.8 to
69.4 µs on Node 24.

The [ARM64 rounding fix](https://github.com/valerypopoff/ndarx/actions/runs/50802060417)
accumulates narrow projections in feature order with fused multiply-add
above the threshold. It passed all 1,034 shapes per Node version and
the native test suite without the larger tile. Compare the prior
and final implementations within this job. It used four alternating
pairs of 512 projections after 32 warmups, each with 4,096 rows.

| Apple M1 | Features × outputs | Median µs | p95 µs | Peak MiB |
| --- | --- | --- | --- | --- |
| Node 22 | 4 × 2 | 96.8 → 101.3 | 286.8 → 336.0 | 109.5 → 108.6 |
| Node 22 | 16 × 5 | 265.9 → 273.1 | 843.7 → 798.5 | 191.0 → 186.3 |
| Node 24 | 4 × 2 | 80.7 → 80.8 | 311.3 → 257.7 | 118.2 → 119.1 |
| Node 24 | 16 × 5 | 245.4 → 245.6 | 799.0 → 732.1 | 161.8 → 216.3 |

Node 24 peak RSS rose in all four 16 × 5 pairs. Node 22 p95 rose
for 4 × 2. See the [projection follow-up](#apple-silicon-projection-memory-and-latency).
The rounding change only affects native ARM64 Faer products, so it leaves
the raw channel and Wasm filter comparisons above applicable.

Across the four host/version combinations, 35 focused tests and nine
application tests passed per backend. All 176 before/after Wasm waveform
comparisons were byte-exact. Each 32,768-frame soak had maximum absolute
error below 6.3e-14 and at most 32 KiB of post-GC external memory
variation after warmup. The last five post-GC samples were flat in all
32 raw mixed-batch checks.

On the virtual M1, [ten fresh-process pairs](https://github.com/valerypopoff/ndarx/actions/runs/50801005661)
confirmed the Node 22 tail concern. Standalone p95 rose from 161 to
181 µs, mixed from 155 to 228 µs. Mixed fit and summary p95 also rose
36% each. Node 24 filter p95 changed by at most 1.2% in this repeat.
Peak RSS changed by −0.7 to +3.5 MiB across these four configurations.

The [interleaved control](https://github.com/valerypopoff/ndarx/actions/runs/50801577037)
loads two independent Wasm instances, swaps call order every two frames
and compares each output byte for byte. Run `bash paired.sh /tmp/results`
on the [control snapshot](https://github.com/valerypopoff/ndarx/tree/2ab6e0b56aa51bd1efc3dde96e885d4ce17ce3bd)
after building the facade. Six processes per case, 128 warmups, 4,096
standalone frames or 2,048 interleaved with a fit and summary. Values
are median within-process percentage changes. Negative means faster.
This controls host load better but shares a JS heap, so use the
separate processes for memory.

| Host and Node | Standalone median / p95 | Mixed median / p95 |
| --- | --- | --- |
| Linux 22 | −1.5% / −0.9% | −1.1% / −2.2% |
| Linux 24 | −1.2% / −2.3% | −1.3% / −1.0% |
| Apple M1 22 | −1.0% / +0.7% | −0.9% / −1.1% |
| Apple M1 24 | −1.7% / −2.6% | −1.3% / −1.4% |

All 147,456 timed output pairs matched. Median latency improved in 47
of 48 processes. The large separate-process Node 22 p95 increases did
not recur under shared load. This does not rule out GC or scheduling
costs in independent workers.

### Apple Silicon projection memory and latency

Compare against the byte-correct ARM64 revision `4b175c9` above.
For a centered 4 × 2 projection followed by mean squared scores,
ARM64 Faer now uses the existing pairwise reduction tree at 4,096 rows
and above. Each leaf squares at most 128 rows in 2 KiB of scratch.
The smaller-product path retains its original rounding. For other
eligible native ARM64 projections, the optional `centeredEnergy`
adapter reduces a private Rust score buffer and drops it on return.
Reading retained scores or squares can recompute the product from the
immutable snapshots. Older adapters keep the previous path.

In the [first eight pairs](https://github.com/valerypopoff/ndarx/actions/runs/50807190224),
Node 22 median 4 × 2 p95 fell from 149 to 122 µs. Node 24 median
16 × 5 peak RSS fell from 208 to 167 MiB. Each wide call previously
handed a 160 KiB temporary to V8. Separate traces sampled every eight
calls showed peak external memory falling from 36 to 3 MiB on Node 24
and 37 to 2 MiB on Node 22. After forced collection both builds had
the same external bytes per major. This points to temporary buffer
lifetime. RSS can remain high after the allocator frees those buffers.
Node 24 wide median time varied across pairs (210 to 215 µs across
process medians), motivating a larger repeat.

The [repeat](https://github.com/valerypopoff/ndarx/actions/runs/50808109473)
used Node 22.24.0 and 24.24.0, one Rayon thread, 16 alternating
fresh-process pairs per case, 32 warmups and 512 timed requests of
4,096 rows. Each request imports inputs and reads back energy. The
worker yields every eight calls. These are medians of the per-process
statistics under normal collection, before → after.

| Node | Features × outputs | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22 | 4 × 2 | 75.4 → 57.8 | 180.6 → 105.5 | 114.5 → 115.4 |
| 22 | 16 × 5 | 221.5 → 197.9 | 483.2 → 393.4 | 205.7 → 166.7 |
| 24 | 4 × 2 | 58.8 → 47.9 | 172.0 → 134.0 | 120.6 → 122.7 |
| 24 | 16 × 5 | 199.5 → 184.0 | 488.1 → 398.2 | 219.1 → 174.1 |

Node 22 narrow p95 and Node 24 wide peak each improved in 13/16
pairs. Median within-pair changes were −16.4% and −23.9% respectively.
Narrow RSS rose slightly. In eight additional pairs with forced GC
outside timing every 32 calls, wide peak fell in every pair on both
majors. Tails remained sensitive to collection and scheduling. Node 22
narrow p95 rose from 82 to 99 µs and Node 24 wide p95 from 373 to
513 µs under forced GC, despite the latter improving in six pairs.
Avoid inferring a universal p95 improvement or attributing all jitter
to GC. On each major all 1,034 shape comparisons matched eager scores
and energy byte for byte, and all 39 native tests passed including
retained intermediates and alias writes.

### Fresh Wasm filter results

Windows x64, Node 22.22.3 and 24.15.0, relaxed SIMD, one Rayon thread.
[132 timing processes](perf-artifacts/fft-owned.csv) report median µs /
p95 µs / peak RSS MiB. Each cell takes the median of each process
metric. Run serially in alternating forward and reverse order.

| 4,096 samples, 4,096 calls | Node 22 | Node 24 |
| --- | ---: | ---: |
| Earlier composed Wasm | 71.5 / 151.7 / 65.7 | 63.1 / 127.6 / 65.8 |
| Fused with flat scan | 46.3 / 74.1 / 83.4 | 60.6 / 176.5 / 66.0 |
| Fused with 32-sample views | 49.8 / 87.5 / 57.8 | 42.5 / 73.5 / 59.8 |
| Reuse caller output | 31.3 / 51.0 / 54.8 | 30.0 / 43.4 / 56.6 |
| fft.js fresh | 59.3 / 87.4 / 74.8 | 56.5 / 92.0 / 101.6 |

Set `NDARX_APP_ROUNDS=4096`. Run `node benchmarks/p0/applications.mjs wasm signal`
six times per build. Use a separate build with the flat branch of
`framePeak` unconditional for the control. Append `reuse` for caller
storage or replace wasm with fft.js for the standalone peer. The short
control repeats old and new four times at 512 calls. All check retained
results and input integrity. The two fresh paths have identical output
ownership. The short-lived views change allocation behavior. A flat scan
was faster on Node 22 but had larger memory peaks. Node 24 flat peaks
varied considerably across experiments. GC timing is runtime dependent.

Run `node benchmarks/p0/filter-stream.mjs . mixed 4096` four times per
build, substituting the previous build directory for `.`. Alternate
512, 4,095, 4,096, 8,192, 2,048 and 16,384 samples. Repeat old and new
with `512 4096` and `65536 384` in place of `mixed 4096`.
Mixed medians fell from 117.1 to 84.6 µs on Node 22 and 105.9 to
80.6 µs on Node 24. Mixed p95 fell from 274.1 to 208.0 and 236.1
to 187.8 µs. Peak RSS fell from 68.4 to 58.7 and 70.2 to 63.7 MiB.
The 512-sample control used about 1.4 MiB more sampled ArrayBuffer
storage on both versions despite lower process peaks. The buffer
measurement samples every 64 calls and can miss transient peaks.

Separate [stage and retention runs](perf-artifacts/fft-owned-profile.json)
use `node benchmarks/p0/filter-readback.mjs wasm-dist` for the previous
split operations. Export alone took 15.6 and 13.0 µs at the median.
Run `node --expose-gc benchmarks/p0/filter-stream.mjs . mixed 8192`
and repeat with `4096` instead of `mixed`. After collection, external
and ArrayBuffer byte counts stayed constant from call 1,024 through
8,192. Exclude forced collection from timing comparisons.

### Wasm filter copies

The composed one-sided fallback weights its two private contiguous
Float64 components in place under an exclusive write guard. The
inverse borrows aligned components under ordered read guards. With
ordinary scales and positive-zero imaginary endpoints this removes
three snapshots of 2,049 doubles per 4,096-sample frame (49,176 bytes).
Endpoint correction or rescaling still copies affected inputs. The final
32 KiB export remains necessary for an independently transferable result.
A full fusion trial cut median latency further but increased peak RSS
in some workloads. Keep `run(samples, destination)` for streaming when
the previous frame has already been consumed.

Windows x64, relaxed SIMD, one Rayon thread, CPU affinity mask 48.
Compare builds in six pairs of fresh processes per Node version,
alternating order. Each cell reports the median of the process medians
and p95s in µs, then peak RSS in MiB for the application. The control
used the prior kernels with the same public wrapper. An unused private
trial export was present in that control binary.

Run `node benchmarks/p0/filter-readback.mjs wasm-dist` for each build
directory. This isolates import plus forward FFT, gain application,
inverse FFT and owned export. Warm up 128 times, then measure 4,096
frames, yielding every eight. Total excludes handle cleanup, validation
and public wrappers. Separate stage percentiles do not sum to the total.

| Node | Gain before → after | Inverse before → after | Export before → after | Total before → after |
| --- | --- | --- | --- | --- |
| 22.22.3 | 2.45/3.1 → 1.3/2.2 | 25.15/28.1 → 25.1/29.35 | 11.7/21.9 → 12.05/24.35 | 68.35/89.2 → 67.9/103.6 |
| 24.15.0 | 2.2/3.0 → 1.2/1.6 | 19.7/22.6 → 19.0/21.65 | 11.7/24.15 → 11.4/23.05 | 58.25/89.1 → 56.55/79.35 |

Run `node benchmarks/p0/applications.mjs wasm signal` with
`NDARX_APP_ROUNDS=4096`, then `wasm mixed` with 2,048 jobs per workflow.
Both use 32 warmups. Mixed jobs alternate fits, filters and summaries,
inject invalid imports and check recovery, retained results and input
isolation. Time the complete filter call including fresh readback.

| Node | Standalone before → after | Mixed filter before → after |
| --- | --- | --- |
| 22.22.3 | 104.0/172.6/60.2 → 102.7/177.2/59.4 | 117.0/205.3/95.1 → 116.4/209.0/95.7 |
| 24.15.0 | 93.9/154.0/63.1 → 91.8/148.1/63.3 | 105.5/176.2/100.4 → 106.0/188.3/101.0 |

Only the gain stage shows a clear speedup. Mixed p95 rose in this
sweep and fell in an earlier four-pair sweep on both majors. Peak
RSS was within 1 MiB in the six-pair sweep. In separate forced-GC
checks of 32,768 frames per major, the post-warmup external memory
range was 32 KiB on Node 22 and zero on Node 24. Maximum absolute
waveform error was below 6.3e-14. Across scalar, SIMD and relaxed SIMD
on both majors, 264 comparisons against prior kernels were byte-exact
(11 frame lengths, four gain scales, including zero and 1e±200).

A same-process control alternated execution order every two frames,
using separate Wasm instances, 256 warmups and 8,192 frames in each of
four processes per major. Standalone p95 was 159.1 → 160.3 µs on Node
22 and 155.9 → 151.5 µs on Node 24. Treat small end-to-end differences
as inconclusive. Earlier results below used different CPU conditions.

### Wasm prediction and frame readback

Windows x64, relaxed SIMD, medians across four fresh processes per
configuration in alternating order. All times are microseconds. Peak
RSS is in MiB and includes GC timing. Use `NDARX_FORCE_WASM=1` and
run [prediction-readback.mjs](../benchmarks/p0/prediction-readback.mjs)
with a build root and either `fresh` or `reuse`. The 512 timed jobs after
32 warmups include importing 100,000 samples and applying five scalar
operations. The read column includes deferred arithmetic. Results below
show the previous build → updated build.

| Node | Output | Median | p95 | Read median | Peak RSS |
| --- | --- | ---: | ---: | ---: | ---: |
| 22.22.3 | Fresh | 415 → 351 | 1129 → 1203 | 228 → 161 | 127 → 127 |
| 22.22.3 | Reuse | 523 → 242 | 1327 → 496 | 329 → 58 | 184 → 125 |
| 24.15.0 | Fresh | 417 → 352 | 654 → 567 | 229 → 165 | 131 → 132 |
| 24.15.0 | Reuse | 514 → 240 | 865 → 309 | 323 → 57 | 172 → 127 |

Node 22 fresh p95 was 1,115 → 1,128 µs in an additional eight pairs.
The complete regression application, including residuals and RMSE,
took 686 → 608 µs on Node 22 and 678 → 580 µs on Node 24. Application
p95 improved from 1,970 to 1,899 µs and 910 to 877 µs respectively.
Reproduce with `node benchmarks/p0/transfers.mjs regression . plain`.
Use `trace` to separate import and readback, which include snapshotting
and deferred work.

For fresh 4,096-sample notch outputs, run `benchmarks/p0/applications.mjs`
with `wasm signal`, `fft.js signal` or `numpy-ts signal` and
`NDARX_APP_ROUNDS=4096`. Each cell shows **median / p95 / peak RSS**.

| Workflow | Node 22 | Node 24 |
| --- | ---: | ---: |
| Wasm previous | 86 / 117 / 61 | 79 / 114 / 63 |
| Wasm updated | 83 / 111 / 60 | 75 / 101 / 63 |
| fft.js | 58 / 68 / 74 | 55 / 63 / 110 |
| numpy-ts | 62 / 76 / 102 | 58 / 71 / 128 |
| Wasm caller destination (`wasm signal reuse`) | 43 / 48 / 53 | 39 / 48 / 56 |

A fully fused fresh-output trial took 49 / 46 µs on Node 22 / 24 but
raised peak RSS to 77 / 81 MiB. Retain the split spectrum for fresh
Wasm outputs and reuse its private components as multiply destinations.
The [newer core](#wasm-filter-copies) skips the ordinary gain snapshots. For sustained filtering
with a short-lived result, pass a reusable destination to enable fusion.

With `wasm mixed` at 2,048 jobs per workflow, filter p95 moved from
132 to 117 µs on Node 22 and 117 to 112 µs on Node 24. Peak RSS dropped
from 90 to 82 and 87 to 83 MiB. Fit p95 changed by less than 2 µs and
summary p95 rose by about 5 µs on both versions. Keep the mixed control
when changing intermediate lifetimes.

The local packaged-layout worker checks passed all 1,000- and 5,000-job
[schedules](testing.md#full-size-signal-and-regression-soaks) for signal,
spectrum and regression on both majors. Regression predictions and
residuals were exact. Both signal monitors stayed within 1.57e-13.
Separate `node --expose-gc benchmarks/p0/notch.mjs real 4096 4096`
runs with forced Wasm checked 32,768 fresh frames per major. External
memory varied by 32 KiB on Node 22 and zero on Node 24 over the 32
post-warmup collections. Keep forced GC out of timings.

### Vibration notch filter

Run `node benchmarks/p0/notch.mjs real 4096` and repeat with `full`.
The [filter](../examples/array-apps/README.md#vibration-notch-filter)
imports a periodic block sampled at 4,096 Hz, removes 49–51 Hz and
exports a reconstructed Float64 vector. The control uses a mirrored
mask with `fft` and `ifft`. The one-sided method uses `rfft` and
`irfft`. Its reusable mask takes 16,392 bytes versus 32,768. Both
keep intermediate arrays inside ndarx. Only the input and final output
cross the JS typed array boundary per call.

Windows x64, one logical processor, Node 22.22.3 and 24.15.0.
Four fresh processes per method in ABBA then BAAB order, 64 warmups
and 512 timed blocks per process. Each cell gives the median of the
four process statistics, full then one-sided. Times cover the complete
filter call. Verification runs outside the timer.

| Node | Backend | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22 | Native | 241.1 → 167.9 | 384.0 → 252.7 | 121.0 → 107.1 |
| 22 | Wasm | 179.4 → 143.3 | 986.8 → 774.6 | 101.9 → 92.6 |
| 24 | Native | 217.4 → 157.2 | 386.6 → 271.5 | 115.4 → 97.3 |
| 24 | Wasm | 154.0 → 128.6 | 642.8 → 556.0 | 104.2 → 96.6 |

Every sample was checked against the synthetic clean signal, including
DC and two retained tones. Eight interference phases gave maximum
absolute error below 6.3e-14 for the one-sided path. A separate
NumPy 2.2.6 check on lengths 255, 256, 1,023, 4,095 and 4,096
with off-bin components agreed within 2.85e-14 after masking bins
49–51 and applying the inverse with the original length.

For retention use `node --expose-gc benchmarks/p0/notch.mjs real 4096 4096`
and repeat with `full`. The last argument counts eight-frame batches.
Allow three GC and event-loop cycles per checkpoint. Native external
memory settled near 2.4 MiB in the 8,192-frame run. Wasm RSS continued
to grow in both pipelines through 32,768 frames. Final full → one-sided
RSS was 203.6 → 170.5 MiB on Node 22 and 323.8 → 294.8 MiB on Node 24.
JS ArrayBuffer bytes stayed flat. These readings do not distinguish live
allocations from retained Wasm capacity. Local records are
`target/ir-{times,long,32k}.ndjson`.

#### Wasm filter lifetime

The preceding growth measurements predate explicit cleanup. Each
one-sided call created six Wasm array handles and each full call seven.
A local probe counted wasm-bindgen finalizer registrations and explicit
unregistrations across 100 synchronous calls per mode per Node version.
The original path unregistered none before returning. The experimental
helper unregistered all 600 or 700, and all 500 when invalid gains
caused 100 inverse failures. It retains the caller's gain.

Repeat the retention commands above with forced Wasm. Over 32,768
frames on Windows x64 the range of external memory across 33 post-GC
checkpoints was under 36 KiB in each run. The benchmark checks for
less than 1 MiB variation after warmup. RSS includes Node heap growth
and is reported separately. Final RSS fell from 170.5 to 81.3 MiB
(one-sided) and 203.6 to 82.7 MiB (full) on Node 22. On Node 24 it
fell from 294.8 to 105.0 MiB and 323.8 to 104.8 MiB respectively.

An initial Node 22 full-spectrum timing was noisy (299 µs median).
Fresh comparisons alternated the previous application and the helper
in ABBA then BAAB order on one logical CPU. Same frames and sample
counts as above, no forced GC. Each cell shows old → new.

| Node | Spectrum | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 | One-sided | 133.5 → 132.7 | 594.1 → 334.6 | 91.1 → 67.3 |
| 22.22.3 | Full | 170.1 → 164.7 | 824.7 → 449.3 | 103.0 → 68.1 |
| 24.15.0 | One-sided | 123.8 → 113.7 | 552.4 → 420.1 | 95.8 → 69.8 |
| 24.15.0 | Full | 154.4 → 147.2 | 650.9 → 501.6 | 104.7 → 70.8 |

All sample errors stayed below 6.4e-14. These results apply to the
synchronous filter helper. Other compositions still rely on finalizers.
Local records are `target/flt-{old,new,32k}.ndjson`.

## Float64 workflow costs

Run from the repository root. Use an absolute or relative build directory
containing package.json, dist, the active backend and examples/array-apps.
Set `NDARX_FORCE_WASM` to 0 or 1 before each process. Run the two modes
separately and repeat for `regression` and `sensors`.

```powershell
node benchmarks/p0/transfers.mjs fft . trace
node benchmarks/p0/transfers.mjs fft . plain
node benchmarks/p0/transfers.mjs regression . copy
```

Trace wraps the process-local CommonJS exports before loading the real
application. Import and export times include validation. The transform
columns below sum the medians for FFT, five scalar calls, or correlation,
sample deviation and Cholesky respectively. Other time includes slicing,
metadata, centering, peak selection, residuals, model preparation and
scoring as applicable. Independent medians need not sum to the total.
The copy control imports and exports the same regression predictor
without scalar operations. Deferred Wasm vector arithmetic is charged
to readback. Never attribute that full time to copying.

### Stage profile before optimization

Single traced Windows x64 runs in microseconds on Node 24.15.0.
Node 22.22.3 showed the same dominant costs.

| Task | Backend | Import | Transform calls | Export | Other |
| --- | --- | ---: | ---: | ---: | ---: |
| FFT | Native | 20 | 77 | 9 | 123 |
| FFT | Wasm | 21 | 58 | 9 | 134 |
| Regression | Native | 102 | 754 | 63 | 148 |
| Regression | Wasm | 132 | 7 | 172 | 135 |
| Sensor fit and score | Native | 220 | 1,275 | 24 | 512 |
| Sensor fit and score | Wasm | 409 | 1,296 | 37 | 585 |

The FFT processes 4,096 samples and returns 2,047 amplitudes. The
regression predicts 100,000 values and computes residuals after fitting
once. Each sensor request screens five columns on 32,768 training rows,
fits on the retained pair and scores 4,096 held-out rows. The sensor
scoring loop itself stays in JS. The baseline spent 991 and 994 us
respectively in correlation alone.

On Node 24 the revised trace measured 59 / 47 us for the transform
alone (native / Wasm), 562 us for the native scalar chain and 654 /
752 us for correlation. Import and export measurements varied with
allocator and GC activity. The baseline Wasm copy-only control spent
131 / 138 us in export on Node 22 / 24. A control and a separately
timed request cannot be subtracted to recover exact kernel timings.

### Whole requests

Each cell compares the preceding Fourier build to the revised build.
For each Node, backend and task, alternate four fresh processes per
build in ABBA BAAB order on one logical CPU with one Rayon thread.
After 16 warm-ups, collect 512 FFT, 160 regression or 48 sensor calls
per process. Yield between calls with ordinary GC. Compare medians of
the four process summaries. Process peak RSS includes runtime overhead.
The short schedules characterize local latency and memory variability.

| Node | Backend | Task | Median us | p95 us | Peak MiB |
| --- | --- | --- | ---: | ---: | ---: |
| 22 | Native | FFT | 239.5 to 178.5 | 365 to 239 | 88 to 87 |
| 22 | Native | Regression | 1103.5 to 855.5 | 4719 to 4484 | 129 to 128.5 |
| 22 | Native | Sensors | 2096.5 to 1675 | 3840 to 2178 | 111 to 111 |
| 22 | Wasm | FFT | 245.5 to 212.5 | 893.5 to 657.5 | 79 to 83.5 |
| 22 | Wasm | Regression | 464 to 465 | 1068.5 to 1135 | 124 to 124.5 |
| 22 | Wasm | Sensors | 2555.5 to 2207 | 6751 to 6748.5 | 98 to 98 |
| 24 | Native | FFT | 227.5 to 173 | 420.5 to 421.5 | 90 to 84 |
| 24 | Native | Regression | 1108 to 871 | 4178.5 to 3964.5 | 132.5 to 132 |
| 24 | Native | Sensors | 2111.5 to 1714.5 | 2533.5 to 2040.5 | 115.5 to 115 |
| 24 | Wasm | FFT | 244.5 to 185.5 | 680 to 584.5 | 88 to 85.5 |
| 24 | Wasm | Regression | 516 to 535 | 3613.5 to 3646 | 127 to 127 |
| 24 | Wasm | Sensors | 2238.5 to 1934.5 | 3262.5 to 3214 | 117 to 117 |

The full-band monitor also finds the peak while converting complex
coefficients to amplitudes. This removes a spread of 2,047 arguments.
Keep the lower-bin tie rule and the power-of-two scaling checks. No
application changed its public transfer counts.

Retain the existing deferred Wasm regression path. A local experiment
evaluated the centered affine chain directly in JS over the immutable
snapshot. Its short-run advantage did not hold across both Node majors
in two 5,000-request trials each. On Node 22 it took 658 and 682 us
per median request against 631 and 647 us with the Wasm kernel. Node 24
showed a faster median but a higher p95 in both trials. This experiment
is excluded from the table.

### Installed worker follow-up

Use the [signal, spectrum and regression schedules](testing.md#full-size-signal-and-regression-soaks)
with ordinary GC. Both installed runtimes used the revised client to
isolate library costs. On Windows x64 the revised build passed 82,000
requests with 820 recoveries, including two long Wasm regression runs
per Node major. Every regression prediction and residual was exact.
The worst amplitude error was below 1.57e-13. Across these runs peak
RSS stayed below 171 MiB. Growth from request 1 was at most 88.9 MiB,
and growth from request 100 at most 75.8 MiB.

Native regression improved from 1.576 to 1.312 ms on Node 22 and
1.978 to 1.834 ms on Node 24 over 5,000 calls. Node 24 native p95
was effectively unchanged at 7 ms. Wasm regression medians ranged
from 0.631 to 0.647 ms on Node 22 and 0.832 to 0.833 ms on Node 24.
The corresponding controls ranged from 0.658 to 0.664 ms and 0.619
to 0.811 ms. The large Wasm path still uses the same vector kernel.
Do not claim a Wasm regression speedup or uniform p95 improvement.

Repeating full-spectrum comparisons in reverse order added 20,000
revised requests and 200 successful recoveries. The median improved
in all eight pairs. Peak RSS differences ranged from -3.6 to +7.2 MiB.
Node 24 Wasm changed from 154.0 to 161.2 MiB in the first pair and
158.1 to 154.5 MiB in reverse order. Native warm growth increased by
3 to 9 MiB in both orders, with peak differences under 2.2 MiB. These
measurements are within the existing memory budget. RSS savings varied
by run. The separate 100-batch mixed-size lifetime checks on both
Node majors and both backends passed with 3.0 to 26.1 MiB warm growth.

## Telemetry compression

`benchmarks/p0/telemetry.csv` records 400 real process measurements
from the previous [100-batch lifetime checks](testing.md#installed-wasm-lifetime).
The four blocks of 100 are Node 22 native, 22 Wasm, 24 native and 24 Wasm
from Windows x64. Only the five byte counters were retained. External
memory can include ArrayBuffers. These are correlated measurements,
not five disjoint contributions to total process memory.

```powershell
node benchmarks/p0/telemetry.mjs . oracle | python benchmarks/p0/telemetry_numpy.py
node benchmarks/p0/telemetry.mjs . bench
node benchmarks/p0/telemetry.mjs . long
```

The [client](../examples/array-apps/README.md#telemetry-compression)
centers each counter, computes reduced SVD and keeps enough axes for
99% of centered variation. Two axes retained 99.066662%. The archive
stores 800 scores, ten axis weights and five means instead of 2,000
readings. Float64 payload fell from 16,000 to 6,520 bytes (59.25%),
excluding dimensions and other metadata. Reconstruction is lossy.
RMS error across the original counters was 10,783,644 bytes. Against
NumPy 2.2.6's own rank-two reconstruction, the largest difference
across all 2,000 readings was below 0.000008 bytes on both backends.

### Solver comparison

Place the preceding development build's native binary and wasm-dist
under a separate root with the same new dist, package.json, index.js
and client. Substitute that root for the dot in the commands above.
This compares the previous experimental solver through the same facade.
Use a fresh process for each run, one logical CPU, one Rayon thread,
ordinary GC and `NDARX_FORCE_WASM` set to 0 or 1. The local Node
22.22.3 and 24.15.0 trials selected relaxed SIMD for Wasm.

Each call includes compression, conversion to owned typed arrays,
re-import and reconstruction. Check every output after timing.
After 50 warm-ups, time 500 requests with a yield every ten. Entries
compare the medians of four processes per build in ABBA BAAB order.
Peak RSS covers the entire process.

| Node | Tier | Median us | p95 us | Peak MiB |
| --- | --- | ---: | ---: | ---: |
| 22 | Native | 234.9 to 219.8 | 496.2 to 492.5 | 91.8 to 91.3 |
| 22 | Wasm | 254.2 to 246.6 | 1818.4 to 1830.9 | 86.6 to 86.0 |
| 24 | Native | 230.6 to 226.0 | 431.1 to 434.7 | 131.6 to 131.2 |
| 24 | Wasm | 245.5 to 244.5 | 1406.0 to 1522.2 | 91.5 to 91.7 |

An initial implementation transposed all inputs internally to avoid
repacking outputs. That made tall matrices slower. The revised kernel
reduces tall inputs with QR first. In a separate Node 22 check on
16,384 rows made by cycling the recorded readings, the solver alone
took 638-648 us native and 745-763 us Wasm, previously 872-878 and
990-996 us respectively. This well-conditioned workload does not
measure the cost of the rank-deficient Jacobi fallback.

Repeating with 2,500 timed requests per process gave the following
medians across four processes per build. This adds 40,000 measured
compress-and-restore calls per build. The higher Node 24 Wasm p95 in
the short run reversed. Native Node 24 p95 and peak RSS increased
slightly. These are local diagnostic measurements. Do not extrapolate
them to other machines or promise lower tails or memory use.

| Node | Tier | Median us | p95 us | Peak MiB |
| --- | --- | ---: | ---: | ---: |
| 22 | Native | 273.5 to 243.1 | 612.8 to 413.1 | 143.3 to 142.9 |
| 22 | Wasm | 279.4 to 273.8 | 1674.8 to 1662.0 | 126.5 to 123.5 |
| 24 | Native | 298.4 to 286.4 | 786.9 to 805.4 | 178.4 to 180.3 |
| 24 | Wasm | 261.5 to 254.1 | 1055.9 to 1004.5 | 163.9 to 163.3 |
