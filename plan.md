# ndarx product plan

Reconciled 2026-12-21. This is the **only current execution queue**.
[PRODUCT](PRODUCT.md) defines the release contract. The
[implementation guides](docs/implementation/README.md) give commands and test
cases, the [competitive plan](docs/competitive-improvement-plan.md) explains
scope, and the [preview record](docs/developer-preview.md#windows-qualification-6f8c108)
holds measurements. [Plan history](plan-history.md) and dated “next” steps
elsewhere do not schedule work.

## Goal

Make ndarx the first choice for dense CPU array work in Node.js services.
A developer should be able to install it without Python, port a numerical
workflow using the typed public API, trust the answers, keep memory bounded
and recover from a bad request. Show when the whole job is easier or faster
than the alternatives. The [December assessment](docs/node-readiness-2026-12-14.md)
compares current evidence with the four original goals.

**Preparing 0.1.0-beta.1. No npm publication.** Free public GitHub
test workflows on separate branches and local registry simulations are
permitted. No release dispatch, real registry writes, signing or tag
changes. Earlier approval applies only to the original attempt.

The [source comparison](docs/node-readiness-2026-12-14.md#which-build-are-we-evaluating)
separates the qualified candidate from the development optimizations.
Development checks do not transfer candidate qualification. Keep
Float64 as default, Float32 explicit and repeated large workloads native.

## Execution queue

**Decision on 21 December 2026.** The [first beta](docs/beta.md)
replaces the public-alpha prerequisite. Require one verified bundle,
a separate launch decision and real monitoring only after publication.

| Priority | Work | Exit evidence |
| --- | --- | --- |
| P0 | Consolidate the development API, publication recovery, signed handoff and operator repair | Clean, reproducible revision with offline release tests, application checks and current generated inventories |
| P0 | Fix finite mean and sample-grid overflow and underflow | Independent scalar, axis, projection and grid checks on native and Wasm. Preserve ordinary rounding and monitor speed and memory. |
| P0 | Qualify Node 26 alongside 22 and 24 | Exact engine ranges, executable workflow checks and installed application results on each of the seven native targets with Wasm fallback |
| P1 | Agree the first public version, support boundaries and publishing policy | Decide the beta criteria, tested dtype roles, upgrade and rollback rules, protected authority and post-launch monitoring. Keep private rehearsals distinct from real registry history. |
| P1 | Prepare npm onboarding | Start the README with a working installed-package example. Align GitHub, docs, types and the release source. |
| P1 | Qualify the exact release bundle | Verify default and root-only resolution, upgrade, failure, recovery and uninstall on every advertised target. Repeat application and blind checks on the same artifacts. |
| P2 | Independent developer feedback | Record real integration friction and fixes separately from AI exercises. |
| P3 | Demand-led features | Require a concrete blocked workflow before expanding the API or tuning a kernel. |

### P0 implementation and acceptance

`codex/ship-p0` brings the development API at `bea7dae` and the publisher
at `a023622` into one history. Use the [readiness checks](docs/development.md#readiness-checks-before-beta)
on a clean checkout. Require a matching source identity in native, Wasm and
TypeScript builds. The archived #32 approval grants no authority here.

- **Integration.** Both release-tool locks passed their audits. All 16 offline
  handoff, interruption and CLI tests passed on Windows on each of Node 22,
  24 and 26. The refreshed inventory counts 2,263 test declarations in 121
  files. API drift checks cover all 122 runtime exports. Packaging now checks
  [README destinations](docs/development.md#packaged-readme-links) without
  shipping example sources. Verify live links when the release source is public.
- **Numerics.** [Regression tests](tests/spec/finite-means.test.ts) cover
  saturated inputs, missing data, views, parallel reductions, projection
  energy, opposite endpoints and subnormal ties. On Windows Node 26.15.1,
  both native and scalar Wasm matched 2,208 signed extreme-mean cases and
  435,240 grid points against integer references. The initial scaled grid
  missed 36 ties on each backend. Exact interpolation fixed all 36.
- **Node 26.** Use the [seven-target run](https://github.com/valerypopoff/ndarx/actions/runs/50859886637)
  at `ce3f855` as the acceptance record for the source and installed examples.
  Require the Wasm build and every platform job to pass. Each job checks
  native and scalar Wasm separately with seven TypeScript recipes, 173
  application tests and 40 held-out predictions. The [first run](https://github.com/valerypopoff/ndarx/actions/runs/50856566401)
  exposed a Windows short-path mismatch. The [corrected Windows run](https://github.com/valerypopoff/ndarx/actions/runs/50858251559/job/156974257594)
  confirmed the installation in the relocated directory. Neither run
  substitutes for the final source check or P1 archive qualification.

### P1 beta preparation

- [Policy](docs/beta.md) selects `0.1.0-beta.1` on `next`. Keep `latest`,
  the historical operator and any public release authority out of rehearsal.
- [Installed quickstart](README.md#install-and-run) covers ESM, CommonJS,
  strict TypeScript and backend selection. The candidate is unpublished.
- [Rehearsal](docs/development.md#beta-rehearsal) requires one SHA and
  eight archives across 21 runtime pairs. Use the [workflow results](https://github.com/valerypopoff/ndarx/actions?query=branch%3Acodex%2Fbeta1-rehearsal)
  and two independent blind results bound to that same manifest. Failed
  or missing rows stay open. A fresh build invalidates prior results.
- After P1, resolve any launch blockers and obtain separate authorization.
  P2 is independent developer feedback. P3 requires a concrete use case.

### Performance evidence

Two paired Windows Node 26.15.1 runs per backend compared ordinary global
and column means, 8,192 × 8 to two-output projection and a 16,385-point grid.
Across 32 alternating pairs per run the median timing changes ranged from
−2.1% to +2.7%. These are local observations with collection between pairs.
Separate mixed runs with event-loop yields peaked at 174–212 MiB on native
and 372–410 MiB on scalar Wasm across both builds. Repeated large jobs still
require native. The numerical repair adds no full-size temporary array.

Keep the [current measurements](docs/workflow-comparison.md) scoped to
their hosts. The release controls for sustained throughput still require
a controlled machine. This is independent of functional readiness.

## Completed application cycle

The [Node.js comparison](docs/node-landscape-2026-12-16.md) and application
tests motivate this order. Numerical accuracy, input isolation, memory
limits, installation and recovery checks apply at every step.

0. **P0 · Trustworthy comparisons (ongoing validation).** Establish repeatable local
   controls before comparing the public API with TypedArrays, numpy-ts,
   Pyodide + NumPy, ml-matrix, stdlib and ndarray. Separate typical latency,
   tails, throughput, startup, memory and copies. Include complete requests
   and persistent workers. Record versions, raw samples and inconclusive
   cases. See the [paired diagnostic](docs/benchmarking.md#paired-node-diagnostic)
   and [remaining comparisons](#establish-where-ndarx-earns-a-place-in-node).
1. **P1 · Essential functionality (implemented for this cycle).** Keep clean installation
   checks current. The [vibration monitor](docs/benchmarking.md#vibration-monitor) now uses the public Fourier API.
   Reduced SVD supports [telemetry compression](docs/benchmarking.md#telemetry-compression).
   Reduced QR now supports [regression diagnostics](docs/benchmarking.md#regression-diagnostics)
   with one fit for every leave-one-out error.
2. **P2 · Memory efficiency.** Measure owned imports, joins and readback
   against reusable TypedArray buffers. Specify allocation, aliasing and
   output reuse before adding chaining or selective operation fusion.
   Keep copies observable and check peak and retained memory under load.
3. **P3 · Expand numerical assurance.** Extend randomized NumPy differential
   tests, independent analytical references and mathematical identities
   across layouts, extreme scales, both precisions and every backend.
   Preserve minimal regressions for disagreements, including NumPy errors.

### Application priorities

**Developer experience comes first in this cycle.** The API reference
has been refreshed. [Row and column mask reductions](docs/getting-started.md#clean-sensor-readings)
now keep labels aligned across both precisions and scopes. [Channel selection](docs/getting-started.md#pick-the-strongest-sensor-in-each-frame)
supports Float32 clipping, list-based take and axis argmin/argmax
with Int32 positions usable by takeAlongAxis. [Float32 joins](docs/development.md#float32-batch-joins) now preserve
precision through batch assembly, clipping and export. The Windows
sensor workflow took 47–52% less median time than explicit widening.
[Eleven unary functions](docs/development.md#floating-unary-math) now
preserve Float32 and Float64 on both backends. [Nonfinite telemetry repair](docs/development.md#nonfinite-telemetry-repair)
now covers signed infinity masks and same-dtype replacement in both scopes.
For interleaved typed arrays, `nanToNumWithCounts` now repairs values
and counts faults in one pass. Reuse a destination for sustained processing,
especially on Wasm where fresh outputs sometimes raised peak RSS.
[Automatic workflow selection](docs/benchmarking.md#automatic-workflow-selection)
now keeps backend choices out of alert ranking and sensor cleaning.
[Runnable TypeScript recipes](README.md#choose-a-typescript-recipe) now
cover seven tasks, with [storage guidance](docs/getting-started.md#choose-an-execution-path)
for raw buffers, repeated queries, scoped jobs and output reuse.
The [API reference](docs/api-reference.md#find-a-working-example) links
directly to these examples. Search by task or NumPy name before building
with `npm run recipes -- --find np.linalg.lstsq`.
After building, [create a standalone TypeScript project](docs/getting-started.md#run-outside-the-checkout)
with `npm run create:app -- ../my-app rank`. It retains the local archives
needed to reinstall away from the checkout.
Keep distribution local.

The [current comparison](docs/workflow-comparison.md) covers seven
workflows and 52 cases per runtime on Windows Node 22 and 24.
On Node 24 the Wasm forecast took 228 µs versus 564 µs for Pyodide.
Native led notch filtering at 42 µs. Both tiers handled all three
extreme vibration frames, though scaled JS still led on speed.

**Automatic composition now covers the 4×2 sensor summary.** Scoped
medians fell from 74–84 to 32–41 µs on Windows across both backends
and Node versions. See [controls and limits](docs/benchmarking.md#automatic-sensor-projection).

**Forecast safeguards are available** in the [forecast example](docs/workflow-comparison.md#forecast-safeguards).

**Prediction comparisons are available.** See [isclose and allclose](docs/development.md#comparing-predictions) and [measurements](docs/benchmarking.md#close-comparisons).

**Time-series operations are available.** See the [meter workflow](examples/array-apps/README.md#interval-energy-costs)
and [performance comparison](docs/benchmarking.md#interval-energy-costs).

**Stable ranking and aligned selection are available.** See the [alert example](examples/array-apps/README.md#alert-ranking)
and [performance comparison](docs/benchmarking.md#alert-ranking).

**Raw channel reductions are available.** [Windows comparisons](docs/benchmarking.md#raw-channel-reductions)
show roughly 2× faster vibration levels and 3.8–4.6× faster mixed sensor
spread versus scoped inputs. Node 24 RMS still trails scaled JS after longer warmup.

**Wasm filter readback profiled.** [Filter measurements](docs/benchmarking.md#wasm-filter-copies)
cover the copies removed during weighting and inverse reconstruction.
Gain time nearly halved. Complete-frame changes were small and mixed
p95 varied across runs. Keep destination reuse for streams.

**Linux and Apple Silicon validation.** [Node 22 and 24 results](docs/benchmarking.md#channel-and-filter-platform-checks)
show 1.79–2.57× faster RMS and 2.69–4.86× faster sensor spread, with
lower p95 and peak memory. Wasm filtering improved by about 1–2% in
interleaved comparisons. Independent-worker p95 remains variable.
The ARM64 rounding fix matched 1,034 projection shapes on both majors.

**Apple Silicon projections.** [Paired validation](docs/benchmarking.md#apple-silicon-projection-memory-and-latency)
reduced Node 24 wide peak RSS and Node 22 narrow p95 in 13/16 pairs
each under normal collection. Both majors matched eager results across
1,034 shapes. Narrow RSS rose slightly and forced-GC tails varied.
See [priorities and acceptance checks](docs/workflow-comparison.md#priorities).
Preserve the [forecast preparation](docs/workflow-comparison.md#reusable-forecast-preparation),
[shift](docs/workflow-comparison.md#forecast-conditioning), mixed-size
memory, numerical and ownership controls.

Items 1–7 are implemented in the checkout and tested locally. The
[preparation measurements](docs/benchmarking.md#float64-preparation)
support one large batch per event loop turn. Keep the higher native
Node 22 peak with four 65,536-row jobs per turn as a regression case
when profiling temporary arrays.

1. [First run](README.md#try-it-from-this-checkout) and a
   [NumPy porting guide](docs/getting-started.md#port-a-numpy-workflow).
2. [Scalar comparisons on sliced Float64 columns](docs/getting-started.md#prepare-a-table)
   with a shared mask for features and targets.
3. Explicit widening of contiguous Float32 arrays into owned Float64 storage.
4. [Optional NumPy file exchange](examples/numpy-files.mjs) for both precisions.
5. Float64 `clip` with scalar bounds and independent output.
6. [Extreme-scale standard deviation](docs/development.md#standard-deviation-at-extreme-scales)
   implemented for Float32 and Float64, globally and by axis with both
   ddof values. Experimental Euclidean norms remain a separate check.
7. [Sensor cleaning](docs/getting-started.md#clean-sensor-readings) with
   `isfinite`, boolean mask composition and `where` in ordinary and scoped calls.

For independent raw readings, [finite filtering](docs/benchmarking.md#raw-packet-cleaning)
now returns an owned Float64Array without importing the packet or building
a mask. Use the aligned workflow below for features and labels.

[Finite column readback](docs/benchmarking.md#sensor-cleaning) now skips
temporary masks and gathers for aligned JS outputs. Reuse buffers for
repeated batches. [Fresh Wasm outputs](docs/benchmarking.md#fresh-wasm-outputs)
now use bounded packing for up to 262,144 candidate elements on tables
with at least 8,192 rows. [Smaller Wasm batches](docs/benchmarking.md#smaller-wasm-batches)
can gather two columns directly from contiguous unshared storage with
2 KiB of stack scratch and independent outputs.
[Element filtering](docs/benchmarking.md#element-filtering) now gathers
matching contiguous masks without copying either input. Large standalone
Float64 Wasm selections release their temporary backend storage immediately.
Scalar reductions release transient imports. Keep row filtering separate
unless application measurements justify changing its storage.

[Float32 masking and filtering](docs/benchmarking.md#float32-depth-filtering)
now supports comparisons, `where`, flat selection and filtered row gathers
with optional column selection. Keep the depth-camera and Float64 controls
when changing mask kernels. Widen selected rows explicitly for solvers.
The [scoped depth workflow](docs/benchmarking.md#scoped-float32-depth-filtering)
now uses one `withFloat32Scope` callback per frame. At 16,384 frames
Wasm peak RSS fell from 379 to 79 MiB on Node 22 and from 529 to 83 MiB
on Node 24 on Windows, with lower median and p95 latency.

The [least-squares diagnostics](docs/development.md#least-squares-diagnostics)
are now opt-in on both backends and in scopes. The noisy regression
probe checks the condition number against the analytical design.
See [timings](docs/benchmarking.md#least-squares-diagnostics) for the
cost of requesting a report.

## What changes the order

| Evidence from the [December review](docs/developer-preview.md#code-and-plan-review-2026-12-12) | Consequence |
| --- | --- |
| The [column statistics correction](docs/implementation/07-numerical-correctness.md#column-statistics) gives zero variance and standard deviation for 100,000 copies of `1e16`, globally and down each of eight columns. NumPy 2.2.6 reports a column standard deviation of 26,848. | Keep the analytical and NumPy references. Test adjacent inputs to catch false zeros, too. |
| Direct Float32 axis 0 now gives 70 on the million-row generated batch, previously 71.0413. The CSV formula still needs to account for rounding the public mean. | Preserve conditioning and contiguous statistics in both examples. Keep [verification time](docs/developer-preview.md#batch-verification-cost) separate when repeating both schedules. |
| A request getter used to strand another job. The worker also accepted constant columns. | Keep the new atomic admission and represented-value checks in both modes. Test recovery without replacing the worker. |
| The first full npm and Rust audits failed and the safety filters omitted bindings. The repaired locks passed locally. | Keep the strict audits and test actual native and Wasm selection. Binding changes also trigger core safety jobs. |
| Forced Wasm selected scalar in the checkout and relaxed SIMD in the retained install. The two archives omit the example code. | Assert the loaded flavor and bind the exact consumer files to the archives. A package pair alone cannot reproduce the advertised tasks. |

### Prior cycle disposition

The seven application priorities are implemented. The follow-up checks
now cover [relocated standalone apps](#installed-application-coverage),
[1,200 installed worker jobs plus wide and mixed recovery](docs/worker-validation.md#standalone-application-check-on-windows-x64)
and [seeded NumPy comparisons](docs/testing.md#numeric-semantics-regressions)
for the latest selection workflows. Preserve these controls with changes.

The remaining performance decision needs a dedicated Linux host.
[Hosted controls](docs/benchmarking.md#independent-linux-controls-on-hosted-runners)
passed for sum, matrix multiplication and preprocessing. Addition failed
the unchanged stability screen on both Node majors. Do not infer a
cross-platform speed ratio or restart the archived campaign.
Keep the [first public version decision](#scope-and-release-decisions)
with the maintainer.

### Earlier application work

The [fused sensor summary](docs/workflow-comparison.md#fused-sensor-summary)
now approaches handwritten JS for 4-to-2 projections with bounded scratch.
The scoped 4×2 case now selects fusion automatically. Use the explicit
helper for raw inputs. [Wasm workflow latency](docs/workflow-comparison.md#wasm-workflow-latency)
improved with validated layout reuse and immediate private facade cleanup.
The [real FFT filter](docs/workflow-comparison.md#reusable-real-fft-filter)
now reuses plans and scratch across both passes. Native beats fft.js on
median time. Wasm approaches it with explicit output reuse. Keep the
owned Wasm control and the mixed latency checks.

Six [Float64 workflows](docs/development.md#float64-workflows) are now
supported through the root, with legacy aliases. The application examples
no longer require prototype extensions. Preserve the [entry-point checks](docs/workflow-comparison.md#supported-float64-workflows)
and scope lifetime tests. Local Windows packed consumers passed for
native and Wasm on Node 22 and 24. [Wasm vector addition](docs/workflow-comparison.md#wasm-addition-with-a-reusable-destination)
now avoids the extra JS export and frees its private sum. [Linux and Mac checks](docs/workflow-comparison.md#linux-and-apple-silicon-validation)
passed on Node 22 and 24 across both backends. Direct addition, reusable
filters and fused summaries retained their median speed advantage over
their previous paths. [Wider sensor projections](docs/workflow-comparison.md#wider-sensor-projections)
now share centered samples across four or eight outputs. Windows Node 22
and 24 showed 2.1-2.8x faster wide medians versus prior fusion and lower
peak RSS versus the native chain. [Linux and Apple Silicon validation](docs/workflow-comparison.md#wider-projections-on-linux-and-apple-silicon)
confirmed faster wide medians than prior fusion and 51-82% lower peak
RSS than the native chain. The chain initially won at 16 x 32 and 32 x 16.
[Native projection sums](docs/workflow-comparison.md#native-projection-sums)
now beat the chain on median and p95 on all three hosts and both Node
versions, using 64-85% less peak RSS. The [64 x 8 follow-up](docs/workflow-comparison.md#64-feature-sensor-projections)
also beat the native chain on median and p95 across all six configurations.
Apple Silicon used 85-88% less peak RSS than the chain at 4,096 rows.
Keep the tiled fallback for Wasm, older addons and other layouts.

The [regression diagnostic](examples/array-apps/README.md#regression-diagnostics)
uses Q for leverage and R for the fit. All 400 deletion errors matched
independent refits. Keep the chronological forecast holdout separate.
[Batch diagnostics](docs/benchmarking.md#batch-regression-diagnostics)
now use scoped QR, SVD and solve on Wasm. Scoped least squares also
supports matrix targets. Repeated 64,000-row fits cut peak RSS by
about two thirds. Keep ordinary calls for small latency-sensitive fits.

The [multi-batch comparison](docs/benchmarking.md#multi-batch-joins-and-readback)
covers both join axes, cropped views, owned exports and reusable JS
buffers. Keep direct row copies and Wasm handle reuse. On Windows x64
Node 22 Wasm, changing the first large row join export reduced mixed
pair p95 from 25.66 to 19.75 ms and mean peak RSS from 476 to 402 MiB.
Preserve the held-input and repeated-read controls. Track native RSS
separately and remeasure on other runtimes before widening the policy.

The [live dashboard](examples/array-apps/README.md#live-telemetry-dashboard)
uses `interleaveFloat64Into` for paired typed streams and
`copyToFloat64Array` for existing matrices. [Direct stream ingestion](docs/benchmarking.md#paired-telemetry-streams)
reduced Wasm full refresh p95 to 1.32–1.40 ms and native sliding peaks
to 67–68 MiB. [Fixed-width interleaving](docs/benchmarking.md#fixed-width-interleaving)
then brought full-frame medians to 0.33–0.38 ms versus 0.49–0.51 ms for
the handwritten loop. [Mixed-width tests](docs/benchmarking.md#mixed-width-interleaving)
now cover 18 splits. The 17 newly optimized splits all had lower median
times on Node 22 and 24 with unchanged retained ArrayBuffer bytes.
[Resizable interleaving](docs/benchmarking.md#resizable-buffer-interleaving)
now isolates variable storage from the fixed loops with at most 16 KiB
of reusable scratch space. Keep alternating both buffer types in tests.
Rebuilding matrices on every update still carries the earlier overhead.
Preserve owned readback when consumers retain prior frames.
[Wasm prediction and signal readback](docs/benchmarking.md#wasm-prediction-and-frame-readback)
now avoids materializing deferred predictions for caller-owned buffers
and reuses private spectrum components. Keep tracking fresh Node 22
prediction p95 and the remaining filter gap to fft.js.

The [PCA application](examples/array-apps/README.md#telemetry-compression)
uses the new reduced SVD to compress measured memory counters. Keep
reconstruction and orthogonality checks alongside NumPy singular values.
The [solver review](docs/development.md#rank-deficient-solvers) reproduced
wrong predictions and pseudoinverses for dependent inputs. Keep the
minimum-norm and projection tests alongside reconstruction. Repeat both
forecast schedules when changing the solver or its storage layout.

Supported [scoped computation](docs/development.md#scoped-float64-computation)
now covers user-composed synchronous Float64 chains. In the [alternating
projection test](docs/benchmarking.md#scoped-float64-computation), Wasm
external memory stayed near 20 MiB through 32,768 batches on both Node
majors. Preserve nested scope isolation, borrowed views and recovery
before adding operations or widening the supported API.

[Sensor training](docs/benchmarking.md#wasm-sensor-training) now shares
private Wasm cleanup with the notch filter. Keep both direct and screened
fits, alternating workloads, failed factorizations and retained outputs
in the regression checks. Cleanup only applies inside these helpers.

The [vibration notch filter](docs/benchmarking.md#vibration-notch-filter)
uses public `irfft` to reconstruct odd and even frames. It reduced median
time by 16–30% and peak RSS in all four Windows comparisons. [Per-frame Wasm cleanup](docs/benchmarking.md#wasm-filter-lifetime)
stabilized external memory near 4 MiB across 32,768 frames on Node 22
and 24. Keep both spectrum modes and the failed-inverse recovery test.

The [one-sided monitor](docs/benchmarking.md#one-sided-vibration-monitor)
uses supported `rfft` to drop mirrored output bins. Keep the full FFT
control for comparison and reconstruction. On Windows x64 the 4,096-sample
monitor used less peak RSS and took 7–13% less median time across both
bands, Node versions and backends.

The [vibration comparison](docs/benchmarking.md#vibration-monitor)
supports full-spectrum monitoring and removes a 4 MiB table from the
4,096-sample, 64-bin workload. Keep the projection for narrow bands.
Both [installed worker schedules](docs/testing.md#full-size-signal-and-regression-soaks)
passed. Direct `fft.js` still leads on the tested power-of-two frames.

The [workflow profiles](docs/benchmarking.md#float64-workflow-costs)
found redundant result copies and repeated metadata queries. Keep
owned exports and the existing public API. For future transfer work,
separate deferred arithmetic from the cost of returning the result.
Prioritize a repeatable whole-request improvement over isolated timings.

Defer rolling detection. The small-shift experiment measured isolated
readings and matched the expected Gaussian response. It supplies no
evidence about persistent faults. Revisit rolling statistics when a
second workflow needs them or labeled time series justify the work.
Fix correctness and installation failures before new features. Reopen
performance tuning for a measured application bottleneck.

### P0 comparison progress

The [paired Windows Node 22 study](docs/benchmarking.md#paired-node-diagnostic)
passed all four typical-latency controls and compared six alternatives.
Matrix multiplication showed the clearest advantage. Use the indexed JS
sum control. Treat preprocessing as provisional under the wider screen.
Only addition passed the original short throughput control. The
[sustained checks](docs/benchmarking.md#sustained-throughput-and-contention)
isolated CPU contention, output allocation and readback. All four controls
passed with one CPU and AboveNormal benchmark children on Windows Node 22
and [Node 24](docs/benchmarking.md#node-24-and-linux-validation). Ubuntu
under WSL2 blocked all four on both majors. Keep the same wall-time limits
and seek a dedicated Linux host for independent validation.
The [Windows Node 24 sustained comparison](docs/benchmarking.md#sustained-comparison-on-windows-node-24)
favored ndarx in 14 of 15 pairs across six alternatives. Addition reached
70% of indexed JS throughput. [Direct owned export](docs/benchmarking.md#repeated-native-float64-addition)
removed the intermediate sum for reused vector inputs. Fresh comparisons
on Windows Node 22 and 24 found no clear winner. A guard for writes and
live views brought retained histories back near the original footprint.
Fresh exports still produce transient peaks as Node collects old outputs.
The [caller-owned output API](docs/benchmarking.md#controlling-transient-addition-memory)
removes per-call result allocation for native Float64 vectors. The memory
probe now avoids a verifier copy and separates final input checks from
workload peaks. Defer worker buffer
recycling until a real application profile identifies transfers as a
material cost. P0 stays open for independent Linux and end-to-end evidence.

### P1 application progress

The [forecast preparation port](examples/array-apps/README.md#forecast-preparation)
splits a strided sensor window by time and gathers selected columns in
model order. Existing `getItem` now composes on Float32 and Float64 views.
Float64 `take` reads those strided inputs directly. The
[whole-request comparison](docs/benchmarking.md#forecast-preparation)
includes both packing the window and addressing the original columns.
The [quality filter](docs/benchmarking.md#quality-filtering) applies one
boolean mask per chronological partition to both selected features and
targets. It gathers only retained columns and rows, then centers both
partitions with retained training statistics.

[Scoped forecast training](docs/benchmarking.md#scoped-forecast-training)
uses one mask per partition and keeps only the fitted model and owned
predictions. Wasm external memory stayed near 43 MiB over 300 jobs on
both Node versions. Preserve the unfiltered gather path, reordered and
duplicate columns, rejected partitions and out-of-scope predictions.

The [forecast model](examples/array-apps/README.md#train-and-predict)
now uses supported Float64 `lstsq` for training, held-out scoring and
new predictions without exporting and reimporting the training arrays.
NumPy checks caught and verified a fix for a nearly collinear design.
The [whole-workflow comparison](docs/benchmarking.md#least-squares-training-and-scoring)
shows lower sustained median time and peak RSS in four local configurations.
Short Node 22 native timings remain mixed.

Supported Float64 `solve` now handles one or multiple right-hand sides.
The [resistor network](examples/array-apps/README.md#resistor-network)
checks node balance independently. Extreme equation scaling fixes two
incorrect results. The [Windows comparison](docs/benchmarking.md#resistor-network)
showed lower median time and peak RSS on Node 22 and 24, native and Wasm.

Supported Float64 `cov` and `cholesky` now power a [sensor anomaly
detector](examples/array-apps/README.md#sensor-anomalies). It fits once
and reuses the lower factor. The [Windows comparison](docs/benchmarking.md#sensor-anomalies)
showed lower fit time and peak RSS on Node 22 and 24 with both backends.

Supported Float64 `median` and `percentile` now calibrate and evaluate
the detector. The [synthetic holdout](docs/benchmarking.md#threshold-calibration)
gave 0.864% false alarms at a 1% target and detected 86.42% of injected
faults. Direct score vectors reduced calibration time and peak RSS on
both Node majors and backends.

Supported Float64 `corrcoef` now screens sensor columns before fitting.
The [five-channel example](docs/benchmarking.md#sensor-screening) kept
temperature and load and matched the original two-sensor holdout counts.
The 0.999 cutoff is a tunable example. Review discarded channels for
faults that may affect only one sensor.

Supported `createRng(seed, stream)` now provides reproducible unit uniform
and standard normal draws. The [seeded stress test](docs/benchmarking.md#seeded-sensor-populations)
across 512 synthetic populations measured 1.012% false alarms and 20.47%,
86.65% and 99.89% detection for load shifts of two, four and six noise
standard deviations. The held-out measurements agree with the analytical
response for single readings under the simulated noise model.

### Installed application coverage

The starter now checks 173 installed tests and all seven TypeScript
recipes per relocated application. See the [suite inventory](docs/development.md#installed-application-coverage).
The [initial Ubuntu Node 24 run](https://github.com/valerypopoff/ndarx/actions/runs/50841310081/job/156913934272)
exposed missing optional platform records during offline reinstall on
npm 11.19.1. After the lockfile fix, both native and root-only Wasm passed
on Windows x64 (22.22.3 and 24.15.0), Ubuntu 24.04 x64
([22.23.5](https://github.com/valerypopoff/ndarx/actions/runs/50842778911/job/156919043828)
and [24.22.3](https://github.com/valerypopoff/ndarx/actions/runs/50842778911/job/156919044401))
and Apple Silicon ([22.24.0](https://github.com/valerypopoff/ndarx/actions/runs/50842778911/job/156929958424)
and [24.24.0](https://github.com/valerypopoff/ndarx/actions/runs/50842778911/job/156919044265)).
The additional [observed runtime replay](docs/testing.md#measured-regression-input)
passed on both Windows majors and backends after the hosted snapshot.
These tests used local archives, a populated npm cache and an isolated
consumer. The earlier 143-test Windows runs remain under `target/chains/`.

### Installed package checks on 18 December

Each native and root-only Wasm install passed 33 CSV, 68 batch and 5
financial tests on each Node major. All 12 combinations passed with zero
skips or failures. Both majors also exercised scalar, SIMD and relaxed
SIMD in separate compact probes.

| Host | Node versions | Evidence |
| --- | --- | --- |
| Windows x64 | 22.22.3, 24.15.0 | Local `target/smoke-*.log` |
| Ubuntu 24.04 x64 under WSL | 22.22.2, 24.22.3 | Local `target/linux-smoke/`, including native row reuse and cleanup |
| macOS 15.8.3 ARM64 | 22.24.0, 24.24.0 | [Mac run on 8252a19](https://github.com/valerypopoff/ndarx/actions/runs/50183559552) |

These development builds used different Node patches and local archives.
Exact-bundle qualification and repeated-workload memory checks stay separate.

### Make the library dependable in a Node service

Use dense preprocessing and projection as the first end-to-end workload.
Keep a small reproducible example for each defect, exercise the supported
TypeScript API and check both native and Wasm results.

1. **Protect numerical results.** The direct mean and spread correction
   passed the [column regressions](docs/implementation/07-numerical-correctness.md#column-statistics)
   and the million-row Float32 batch proof on native and scalar Wasm.
   The [preprocessing checks](docs/development.md#preprocessing-at-extreme-scales)
   cover constant columns, adjacent readings at extreme scales and outliers
   in both row orders and precisions. Keep the independent references,
   the example conditioning and the contiguous Float32 transpose layout.
   Large Float64 CSV reports now round exact moments and check both
   floating-point estimates. Keep the original correlation limits.
   The [application controls](docs/testing.md#signal-image-and-regression-controls)
   now cover extreme predictor spreads, residuals and known single-bin
   amplitudes. [Full-size soaks](docs/testing.md#full-size-signal-and-regression-soaks)
   passed accuracy, transfer and recovery checks. Signal and native regression
   met memory limits. The [Wasm scalar vector fix](docs/testing.md#wasm-scalar-vector-follow-up)
   brought repeated prediction below both growth limits on Windows and
   Linux Node 22 and 24. The [Apple Silicon follow-up](docs/testing.md#macos-wasm-vector-buffer-lifetime)
   isolated host buffer churn and brought both schedules under the
   same limits on both Node majors. [Windows and Linux validation](docs/testing.md#windows-and-linux-checks-after-the-macos-buffer-fix)
   found lower median and p95 latency with slightly higher peak RSS.
   All three Wasm flavors passed the short schedule. Preserve the exact predictions,
   recovery, independent outputs and larger matrix and signal controls.
   Keep each result tied to its build and Node patch.
2. **Protect column performance.** The [follow-up profile](docs/benchmarking.md#column-means-after-optimization)
   tested a typed Float64 reader, grouping neighboring columns and
   checking translation while summing residuals in both precisions.
   Local Float64 application medians fell. Timing remains too noisy for
   a speed claim. Keep the [read budgets and application checks](docs/development.md#cost-of-column-statistics),
   the existing axis input copy and the [quiet-host control and retry budget](#establish-where-ndarx-earns-a-place-in-node).
   The [summary threshold comparison](docs/benchmarking.md#summary-block-activation)
   covers the installed worker after this change.
3. **Bound temporary memory.** Global Float64 variance and standard
   deviation now read views directly in the development checkout. Preserve
   the [allocation and numerical checks](docs/development.md#float64-view-statistics).
   For the persistent worker, keep global statistics, input isolation,
   block limits and queued recovery intact. Run the
   [worker checks](docs/worker-validation.md) on both Node majors, including
   mixed and wide-only controls. [Linux diagnostics](docs/native-memory-ownership.md#worker-time-under-contention)
   found that most of the slowdown under load accrued on the worker CPU.
   Final RSS varied at equal live native capacity. Keep the allocator
   and pool unchanged. [Individual reduction measurements](docs/native-memory-ownership.md#individual-reductions)
   show faster means and standard deviations for tall two- and eight-column
   Float64 inputs. [Node 24 tail checks](docs/native-memory-ownership.md#node-24-latency-spread)
   lowered p95 more consistently than the gap from the median. The
   [wide-first crossover](docs/native-memory-ownership.md#wide-first-launch-order)
   found no repeatable slowdown. Use balanced launch slots for mixed
   comparisons. [Longer wide-first runs](docs/native-memory-ownership.md#wide-first-memory-over-time)
   showed stable native capacity and some RSS drift under load.
   Check same-shape windows alongside the endpoint limits before
   changing cleanup or allocation policy. Preserve reduction order,
   signed zeros and single-copy isolation.
   Keep the [single-pass prototype](docs/native-memory-ownership.md#single-pass-normalization-prototype)
   private. Retain the [synchronous stress case](docs/native-memory-ownership.md#write-heavy-batches-and-worker-recovery)
   and [installed controls](docs/benchmarking.md#installed-preprocessing-memory).

Review the results and remaining limitations with the maintainer before
choosing a public version. A local pass never triggers publication. The
[old lifecycle](PRODUCT.md#beta-exit-criteria) assumes public alpha releases.
Resolve the first-release policy and how to validate upgrades and recovery
before choosing a replacement. Keep the existing protections intact.

## Archived alpha campaign

The following records the previous campaign and its outstanding gates.
It does not schedule work. [Release progress](docs/development.md#release-progress)
links to the frozen evidence.

1. **P6.1 complete.** Preserve #30 as platform evidence. The recovery
   repair in #31 and the assisted successor in #32 passed independently
   under the [campaign rules](docs/qualification-campaign.md).
   Retain the [copy-on-write regressions](docs/native-memory-ownership.md#successor-review).
   Four synchronous batches that write every copy can still exceed 768 MiB.
   Verify the [shared ARM64 build](docs/releasing.md#macos-arm64-runner-allocation),
   debug and optimized controls, pinned Cargo setup and both independent
   SPDX generations at the original deadline. Require all jobs, eight
   archives, four observations and finalization in the same attempt.
2. **If blocked**, preserve the first failure and check for concurrent
   failures. A runner that never started leaves the source untested there.
   For a recurring defect, prioritize a focused reproduction on the affected
   platform with the same runtime, profile and workload. Record what has
   changed and any evidence still missing. A source change requires its
   own A3. Follow the [retry guidance](docs/qualification-campaign.md#before-another-full-attempt)
   and [stop rules](docs/qualification-campaign.md#authorized-execution-only).
   The [local A5 rehearsal and npm audit](docs/a5-local-rehearsal-2026-12-15.md)
   found a reproducible failure in next-only bootstrap recovery. The
   successor fixed it and both hosted registry rehearsals passed.
3. **P6.2 / A5 complete.** [Five installs on #32](docs/alpha-candidate-evidence.md#a5-on-run-49750877257)
   passed all 20 application cases and 30 native controls. Both
   [blind integrations](docs/alpha-candidate-evidence.md#blind-results-for-release-32)
   passed. The [sealed report](docs/alpha-candidate-evidence.md#a5-decision-for-release-32)
   passed local promotion verification against #32 attempt 1. This approval
   expires with A4 at `2027-01-15T08:51:54.145Z`.
4. **A6 closed without publication.** [Promotion #4](docs/alpha-candidate-evidence.md#a6-on-run-49798421414)
   passed live signature verification. The [operator fix and local simulation](docs/alpha-candidate-evidence.md#a3-successor-a023622)
   cover the browser prompt. Account cleanup remains separate from release
   work. Keep the protected tag on #32. Public registry acceptance, trusted
   publishing, upgrade, rollback and post-release monitoring remain unverified.

## Establish where ndarx earns a place in Node

**Use local packages while public distribution is on hold.** The
[Windows memory experiment](docs/transfer-variability.md#does-a-promise-boundary-suffice)
showed that large synchronous bursts can retain native allocations.
A resolved Promise alone did not relieve that pressure. Check the shipped
examples for bounded batches and opportunities for Node to run cleanup.
Test the documented service pattern on installed packages before promising
a memory bound or recommending a particular batch size.

The [scheduling pilot](docs/benchmarking.md#scheduling-pilot-on-15-december-2026)
gave no defensible throughput comparison. Preserve the raw results and
the [frozen study design](docs/node-array-study.md). The new P0 diagnostic
is a separate local study. Its results cannot reopen the exhausted campaign
or qualify a public claim. Resume optional timing in the frozen study
only for a concrete performance decision or claim. Use the one remaining
transfer retry only after documenting a quieter host. Keep comparative
timings and sample-size selection blocked until the control and peer pilot
pass their respective screens. A4 success cannot establish a speedup.

1. **Separate product scorecard.** The [installed preflight](docs/node-readiness-2026-12-14.md#installed-comparison-preflight)
   passed on the unchanged A3 pair. The December 16 development install
   failed the [timing stability screen](docs/benchmarking.md#timing-control-on-16-december).
   The [December 18 retry](docs/benchmarking.md#operation-timing-retry-on-18-december)
   failed on a quieter host window. Preserve both pairs. This operation
   campaign is inconclusive and has no retries left. Keep the transfer study separate.
2. **Measure two user decisions.** Compare Float64 preprocessing at 100K
   rows and the full and summary projection cases with numpy-ts and plain
   TypedArrays. Check the installed persistent worker separately from
   inline and new-worker calls. The [four-way memory comparison](docs/benchmarking.md#four-way-memory-comparison-on-18-december)
   includes Pyodide for inline and fresh workers. Report startup, conversion, calculation,
   result delivery, memory and recovery where measured. Use identical
   inputs, output shapes and ownership. Record gaps explicitly. Apply
   [per-process stability checks](docs/node-readiness-2026-12-14.md#what-the-raw-rounds-show).
3. **Choose one bottleneck from the results.** Investigate owned input,
   readback and concatenation first. Separate axis-zero and inner-axis
   joins. Keep large reductions and matrix multiplication as controls.
   Evaluate the existing `890b4d6` changes against the repaired baseline
   in a separate development revision. Preserve numerical grouping, copy
   ownership and ordinary memory limits. Compare whole jobs before keeping
   a change for speed. Do not attribute a combined improvement to one kernel.
4. **Repeat on the actual packages.** Use the same finalized archives on
   Windows, Linux and macOS for [peer and Pyodide comparisons](docs/benchmarking.md#float32-and-retained-native-packages),
   with Float32 when equivalent. Keep the native NumPy eight-case Float64
   scorecard separate. The 80% target and any parity claim require the
   [specified evidence](docs/speed-claim-plan.md#ordered-work-and-exit-evidence).
   A successor combining accepted optimizations with fixes needs fresh
   qualification before release.
5. **M7–M8.** The [signal, image and regression clients](docs/testing.md#signal-image-and-regression-controls)
   passed local development checks on both Node majors and tiers.
   Direct Uint8 import and clamped export now cover Float32 and Float64.
   The camera uses Float32 with exact channel-pair checks. The
   [repeated Wasm Float64 byte projection](docs/testing.md#repeated-wasm-byte-projections)
   passed 1,000 frames on both Node majors. Keep the general Wasm
   lifetime gate separate. Preserve the existing
   six-application target. Revisit the [registry milestones](PRODUCT.md#beta-exit-criteria)
   before any public release.
   General Array API conformance, broad namespace coverage and speculative
   interchange stay deferred.

## One qualification pass

1. **During edits**, run the failing tests and adjacent ownership, allocation,
   error and type checks. Affected adapter, packaging and memory changes need
   targeted checks when introduced. Stop a failing design before expanding it.
   Coordinate edits to `client.test.mjs`, the fixture generator and manifests.
   Serialize builds, identity-writing tests and packing.
2. **Before freezing**, reconcile every intended tracked and untracked input,
   lockfile, toolchain, CPU flag, workflow and shipped document. Run cheap
   compatibility, type, audit and packaging checks first. Prepare the final
   source for review. Without an authorized clean revision, retain a local
   engineering result and keep immutable qualification open.
3. **At freeze**, run the [ordered local matrix](docs/alpha-candidate-preparation.md#52-ordered-verification-matrix)
   once on the selected source. Include full native and scalar-only Wasm suites
   on both Node majors before adding SIMD flavors. Then verify all flavors,
   install the retained pair and root-only fallback separately on both majors,
   and run direct numerical, materialization, consumer and recovery cases.
   Keep ordinary native CSV, original soak, 100-job batch and all export
   controls, plus the new Float32 application runs. No raised limits, forced
   collection, extra delays or worker recycling to pass ordinary memory.
4. **For comparative measurements**, use the qualified bytes and the
   separate [bounded campaign](docs/implementation/06-performance.md).
   Report per-case results, regressions, unavailability and noise. Keep
   required A4 observations in the release workflow. Inconclusive local
   timing leaves speed unknown. Correctness, safety, install and memory
   failures always block the affected scope.

Use one [receipt](docs/implementation/README.md#completion-and-handoff) per
source/artifact set. Reference a check across cards only when source, bytes,
inputs, environment, workload, limits and required repetitions match. Keep
failed results. Repair the owning case and rerun focused checks first. A changed
candidate needs its own complete freeze record. Reuse an eligible same-SHA
record for wider qualification only when every required condition still holds.
Never combine runs from different candidates into a pass.

## Task-card completion map

| Area | Current disposition |
| --- | --- |
| P0/P1, P2.0–2.2, P5.0–5.1 | Local control, direct native export, composition and Float32 interchange implemented. [P1.3 passed on the frozen candidate](docs/developer-preview.md#windows-qualification-6f8c108), including three Node 24 contiguous runs. Preserve the [native evidence](docs/developer-preview.md#native-owner-lifetime-diagnosis), explicit CSV transpose copy and owning axis copy. Axis borrowing remains deferred. |
| P2.3–2.4, P3a, P5.2 | Focused [repair and installed checks](docs/developer-preview.md#numerical-repair-2026-12-12) passed locally. Integrated Windows checks passed. Preserve [earlier composition](docs/developer-preview.md#p2p3-float64-composition-and-batch-workers) and [H controls](docs/developer-preview.md#p52-float32-numerical-pipeline). |
| P5.3 | [Both modes](docs/implementation/05-float32-and-interchange.md#p53-prove-useful-complete-workflows) passed focused checks. P4.1 installed and memory controls passed. |
| P2.5 | Float32 and Float64 view materialization implemented and tested locally. P5.4 NPY remains deferred until a real file boundary requires it. |
| P4.0–4.2 | [Local audits and worker limits](docs/developer-preview.md#views-and-dependency-repair-2026-12-13) passed. Keep the [verified kit](docs/developer-preview.md#windows-feedback-kit-6f8c108), both tarballs and matching example closure together. Retain the prior `1117f57` rollback ZIP. Outside feedback is optional. |
| P4.3 | [Installed application rehearsal](docs/developer-preview.md#p43-installed-application-rehearsal) passed 20 Windows cases. The development suite now includes all six application areas and [measured regression data](docs/testing.md#measured-regression-input). Beta still requires the formal acceptance matrix on qualified packages. |
| P4.4 | [Both local blind tasks](docs/developer-preview.md#p44-blind-integration-rehearsal) passed. Keep public packets separate from grader inputs. |
| P4.5 | [A5 replay and promotion gates](docs/developer-preview.md#p45-promotion-rehearsal) passed locally and before and after protected approval on #32. Repeat for each new dispatch. |
| Performance M0–M3 | Same-artifact timing inconclusive. The [separate development results](docs/node-readiness-2026-12-14.md#direct-node-comparison) identify useful experiments. No accepted current NumPy or peer ratio. Preserve Q1/Q2 decisions and retry budgets. |
| P3b.1–2 | [Dense Float64 Wasm lifetime](docs/testing.md#installed-wasm-lifetime) passed the original local CSV and soak schedules. Keep preview admission unchanged. [Package checks](#installed-package-checks-on-18-december) passed on all three hosts. |
| P6.1–2 | [Candidate status](docs/development.md#candidate-status) tracks A3 and A4 by revision. #32 passed A5. Protected publication and post-release validation remain open. |

## Scope and release decisions

The local **Windows engineering preview** uses retained archives with matched
examples. The [worker limits](docs/runtime-support.md#node-targeted-wasm)
require native for repeated large jobs. Promising
those jobs on Wasm makes [P3b acceptance](docs/implementation/03-workers-and-lifetime.md#p3b2-test-only-the-justified-prototype)
a prerequisite. A narrower preview leaves the general Wasm issue open.
The Windows preview remains local. Keep the protected release machinery
inactive. A later public version requires a separate decision.

[P6](docs/implementation/04-preview-and-release.md#p61-prepare-one-cost-reviewed-wider-platform-campaign)
retains full scope and cost review, clean A3, hosted A4 with root plus seven
native archives and four observations, verified A5 application and blind
evaluation results, authorized promotion and registry validation.
[Beta](PRODUCT.md#beta-exit-criteria) also requires controlled performance
and memory, upgrade and operating policy, and completion or deliberate
narrowing of the nine-dtype target. [RC and stable](ROADMAP.md#after-beta) require their own
tested channel policies, exact-package reruns, approval and recovery.

Update developer docs and evidence with behavior. Keep the supported root
separate from experimental APIs. No new benchmark or release framework.
Commit, push, hosted spend, sharing and publication require authorization.
