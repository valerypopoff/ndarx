# Node application comparison

This comparison records the build before the inspection and data exchange
changes. See the [updated evaluation](developer-expectations.md#checkout-follow-up)
for the nine-recipe build and [embedding measurements](development.md#batch-embedding-queries).

## Current workflow assessment

**22 December 2026, after the five local improvements.** Ready to evaluate
locally on Windows. Hold npm publication. The strongest reasons to try
ndarx are missing-data calibration, small regression pipelines and repeated
real filtering. The [five follow-ups](../plan.md#execution-queue) now pass local
checks. The frozen release evidence still covers only the earlier kit.

### What would ship

The [previous qualification](../plan.md#p1-beta-preparation) belongs to
the seven-recipe, 122-export kit at `6909566`. The current build has
eight recipes and 127 exports, reports a null build identity and still
uses the same version. The new checkout cannot inherit the kit's 21
platform and Node results, blind integrations or recovery evidence.

On Windows x64 Node 24.15.0, both [standalone tests](../scripts/create-app.test.mjs)
passed creation, relocation, offline locked reinstall, tier selection,
eight TypeScript recipes and all four installed suites. Both scored
2.421273 ms RMSE on 40 held-out worker observations. The initial offline
install needed cached TypeScript, Node types and runtime dependencies.
The successful run used the machine's existing npm cache entries. This
exercise does not establish a zero-cache offline install.

**Local follow-up on Node 22.22.3 and 24.15.0.** `npm run beta:preflight`
passed on Windows x64. Both backends passed all eight installed recipes
and 33 CSV, 68 batch, 73 array and 5 finance tests per Node version.
The runner and validator now distinguish these from the seven recipes
and 67 array tests at `6909566`. Tests reject swapped counts. The archive
check passes after replacing three unshipped README links. Refreshing
the inventory changed only dates and test totals. Historical timings
are unchanged.

A fresh release still requires one identified build,
the [beta criteria](beta.md), and separate authorization. External feedback
remains optional. This evaluation makes no adoption claim.

### Application results after the fixes

Windows x64 Node 24.15.0. Each cell reports **median µs / p95 µs / peak
process MiB**, taking the median of four fresh processes per metric. RSS
includes runtime, setup and validation. These warm runs exclude startup,
GPU execution and contention. Small differences can reverse.

| Complete job | Native | Wasm | Selected controls |
|---|---:|---:|---|
| Clean variable packets, owned | 70.9 / 200 / 77 | 71.4 / 198 / 75 | JS 74.5 / 211 / 105, numpy-ts 135 / 374 / 124, Pyodide 146 / 327 / 192 |
| Same cleaning, reusable prefix | 17.8 / 47 / 60 | 16.9 / 46 / 60 | JS 18.0 / 43 / 52 |
| Clean, fit, forecast and score | 287.5 / 559 / 117 | 194.5 / 442 / 75 | Pyodide 560 / 945 / 175, ml-matrix 905 / 1,283 / 143 |
| Same forecast, relative centering | 274.7 / 525 / 115 | 180.6 / 454 / 74 | Same ordinary data as above |
| Per-channel median, p99 and holdout alarm counts | 126.4 / 189 / 53 | 133.7 / 163 / 56 | Pyodide 933 / 1,748 / 181, numpy-ts 1,272 / 1,537 / 123, JS sort 1,472 / 1,700 / 47 |
| Remove a tone from 4,096 samples, reused output | 23.0 / 36 / 54 | 29.4 / 45 / 57 | fft.js 40.9 / 60 / 49 |
| Align 8,192 ticks and remove DC by FFT | 53.6 / 70 / 54 | 69.2 / 121 / 57 | JS + fft.js 110 / 165 / 49, Pyodide 138 / 233 / 172 |
| Float64 sensor energy, four inputs and two outputs | 18.7 / 36 / 52 | 18.8 / 35 / 54 | JS 17.4 / 39 / 46, stdlib + JS 21.2 / 31 / 49 |
| Float32 packet, scoped Float32 projection | 148 / 238 / 111 | 106 / 210 / 75 | TensorFlow.js CPU 1,020 / 1,294 / 83, Pyodide 149 / 243 / 172 |
| Same packet, widen before projection and narrow result | 21.4 / 39 / 52 | 21.2 / 38 / 54 | Fixed JS 18.4 / 42 / 46 |
| Top 32 of 8,192 fractional alerts | 18.3 / 26 / 53 | 20.4 / 26 / 55 | Bounded JS 18 / 42 / 49, Pyodide partition 122 / 273 / 177 |
| Mixed depth frames, reusable XYZ buffers | 27.6 / 51 / 56 | 35 / 62 / 58 | JS 36 / 55 / 48 |

**Where to choose each option.** Calibration was 7.0–7.4× faster than
Pyodide with much lower process memory. Forecasting also beat both
general solvers in this batch. Pyodide makes sense for existing Python
pipelines and numpy-ts for broader ports. These comparisons include
boundary conversions. The alarm-count loop is shared. Only DC removal
can use the simpler [compensated mean](#complete-jobs) here.

Specialized JS used less process memory for several fixed jobs and won
the projection median. Cleaning and shortlisting already use JS on both
tiers. A borrowed prefix changes lifetime. Only compare matching lifetimes.
The Float32 widening route changes intermediate precision and cut median
time by 5–7×. The [project recipe](../examples/recipes/project.ts) keeps the
answer in Float64. For the small Float64 projection, numpy-ts, Pyodide,
NumJS, ndarray-gemm, ml-matrix and mathjs took approximately 141, 149,
239, 247, 359 and 1,557 µs. Several use JS for surrounding steps. These
are packet timings, not general matrix-library rankings.

**Accuracy.** Relative forecasts recovered both clock cases within
1e-12 tick on both tiers and relative projection recovered the sparse
spike exactly. Default projection still doubles the adjacent-clock
energy and returns infinity for the spike. For the noisy 36-bit design,
ndarx fit error below 6e-7 coexisted with shifted error of 78,508.
ml-matrix and Pyodide reached 76,461 and 59,586. Keep rank, conditioning
and independent holdout checks together. The fastest route alone cannot
protect a model from a change in predictor relationships.

**One large frame in a small stream.** The original
[recipe](../examples/recipes/project.ts) kept its largest Float64 workspace.
After 128 frames of 4,096 × 4,
one frame of 1,048,576 × 4 and another 128 small frames, live JS buffer
bytes rose by 31.875 MiB. This matches the change from 128 KiB to 32 MiB.
The [12 Windows probes](perf-artifacts/readiness-dec22-retention.jsonl)
covered Node 22 and 24 on both tiers. In the final harness Node 24
reclaimed the workspace after the function returned. Node 22 still
reported it at the last checkpoint. That result varied with probe layout.

The [updated probes](benchmarking.md#projector-streams) check reclamation
while the projector is still in use. The eighth consecutive small frame
now replaces the large buffer. A paused stream can still hold it.

**Replay.** With the [local comparison dependencies](benchmarking.md#dependency-setup)
and cached NumPy wheel, run `node benchmarks/p0/workflow-review.mjs --readiness`.
The [204 timed processes](perf-artifacts/readiness-dec22-windows.csv)
cover 100,992 calls, 51 combinations, one Rayon thread and alternating
order. The [121 numerical records](perf-artifacts/readiness-dec22-accuracy.json)
come from 11 separate processes. See [versions and timing conventions](#current-replay).
For the installed checks use `npm run test:app` with npm and Cargo
offline, first native then with `NDARX_FORCE_WASM=1` and cached dependencies.

## Earlier workflow assessment before the five improvements

**22 December 2026 · Windows x64 · development checkout after the grid changes.**
Use ndarx for sensor calibration with gaps, end-to-end forecasts, repeated
filtering and full alert ranking. Fixed JavaScript formulas remain competitive
on small projections. Selecting only a few alerts changes the ranking
completely. The [execution queue](../plan.md#execution-queue) records
[recipe compatibility](#developer-experience-and-build-boundaries), the [forecast fix](#relative-forecast-follow-up),
[limited alert dispatch](#limited-alert-dispatch),
[reusable cleaning](benchmarking.md#reusable-cleaning-buffers) and
[projection fix](benchmarking.md#projection-square-overflow). No npm publication
or beta requalification took place.

### Complete jobs

Node 24.15.0. Cells show **median µs / p95 µs / peak process MiB**.
Each number is the median of four fresh processes. Time covers warm jobs
from input through the requested result. RSS includes runtime, setup,
fixtures and validation. Small timing differences can reverse. Compare
within a row. The [556 timing runs](perf-artifacts/workflows-postgrid-windows.csv)
cover 488,016 calls across both Node versions. See also the
[numerical diagnostics](perf-artifacts/workflows-postgrid-accuracy.json).

| Job | ndarx native | ndarx Wasm | Selected alternatives |
|---|---:|---:|---|
| Compact 4,096 × 8 readings, owned result | 80.0 / 118 / 74 | 79.5 / 115 / 70 | JS 100.7 / 122 / 108, numpy-ts 166.4 / 208 / 129, Pyodide 165.1 / 286 / 192 |
| Same job, varying sizes and missingness | 62.3 / 174 / 77 | 63.1 / 184 / 76 | JS 63.3 / 200 / 105, numpy-ts 134.0 / 370 / 125, Pyodide 140.4 / 306 / 193 |
| Fit and predict, including duplicated columns | 112.0 / 180 / 73 | 74.8 / 126 / 62 | Pyodide 116.5 / 251 / 177, ml-matrix 1,087 / 1,871 / 213 |
| Clean, fit, forecast and score | 253.4 / 402 / 115 | 176.4 / 367 / 75 | Pyodide 546.9 / 682 / 175, ml-matrix 834.4 / 1,148 / 145 |
| Per-channel median, p99 and holdout alarm counts | 120.9 / 147 / 53 | 131.5 / 165 / 56 | Pyodide 870.2 / 1,187 / 181, numpy-ts 1,257 / 1,466 / 123, JS sort 1,458 / 1,536 / 48 |
| Remove a tone, fresh 4,096-sample output | 35.9 / 51 / 63 | 43.9 / 74 / 59 | fft.js 55.4 / 68 / 58, numpy-ts 60.2 / 88 / 88, Pyodide 89.2 / 169 / 176 |
| Same filter, reuse destination | 23.0 / 33 / 54 | 28.9 / 44 / 57 | fft.js 40.6 / 46 / 49 |
| Align 8,192 ticks and remove DC by FFT, reuse | 52.1 / 58 / 55 | 67.3 / 77 / 57 | JS + fft.js 101.0 / 106 / 49, Pyodide 135.7 / 167 / 173 |
| Align and subtract compensated mean, reuse | 26.5 / 28 / 54 | 26.8 / 28 / 56 | Fixed JS grid with native demo 30.4 / 31 / 53, Wasm demo 24.7 / 27 / 55 |
| Four Float64 sensors to two energies | 18.8 / 34 / 52 | 18.4 / 34 / 54 | JS 17.4 / 39 / 46, stdlib + JS 18.9 / 35 / 49 |
| Same projection with Float32 arrays in a scope | 137.4 / 197 / 121 | 102.2 / 174 / 75 | Pyodide 147.0 / 213 / 172, numpy-ts 256.0 / 419 / 142, TensorFlow.js CPU 917.3 / 1,112 / 83 |
| Float32 input, widen then return Float32 | 21.1 / 36 / 52 | 21.0 / 35 / 54 | JS 18.2 / 41 / 46 |
| Reuse depth and XYZ buffers, mixed | 27.1 / 49 / 56 | 26.4 / 46 / 58 | JS 42.5 / 60 / 48 |
| Same camera, irregular | 54.0 / 67 / 53 | 53.0 / 68 / 55 | JS 104.1 / 112 / 47 |
| Same camera, dense | 45.0 / 55 / 56 | 29.8 / 40 / 57 | JS 60.6 / 67 / 47 |
| Three-axis RMS and resultant, mixed | 6.5 / 21 / 55 | 6.5 / 21 / 57 | Scaled JS 16.3 / 35 / 48 |
| Rank 8,192 alerts, tied integer scores | 197.0 / 263 / 94 | 237.3 / 380 / 74 | JS sort 1,217 / 1,355 / 54 |
| Same queue, fractional scores | 878.7 / 1,067 / 94 | 1,057.7 / 1,219 / 72 | JS sort 1,404 / 1,599 / 66 |

**Reading the results.** On calibration all peers include the same JS holdout
count. The forecast job includes a chronological split, quality checks,
training-only means, coefficients, intercept, predictions and MAE. ndarx
also creates a reusable model. Adding the condition and holdout checks on
a passing batch took 260.1 / 394 / 116 native and 181.3 / 381 / 75 Wasm.
Rejection is exercised separately. Wasm did well at this size. Keep the
[large native workload guidance](../README.md#install-and-run).

The [stable filter](../examples/recipes/filter.ts) subtracts a compensated
mean only for DC removal. Frequency-selective filtering still needs a
frequency response. Grid setup is outside these timings. Both JS controls
load the same compiled filter demo as their corresponding ndarx run.
Neither fixed grid handles the general validation and extreme-value
fallback. See [setup results](benchmarking.md#ordered-grid-storage).
The [earlier sweep](perf-artifacts/workflows-dec22-windows.csv) had worse
native dense camera p95 than JS. This reversal without a camera change
is a reason to use [controlled load tests](benchmarking.md#dense-xyz-under-cpu-load)
for dispatch decisions.

For the 4 × 2 Float64 projection, other medians were 141.5 µs for numpy-ts,
143.1 for Pyodide, 204.7 for ndarray-gemm, 231.9 for NumJS, 353.0 for
ml-matrix and 1,571.6 for mathjs. The JS formula hardcodes weights.
The stdlib control uses strided sums and JS projection. ndarray-gemm,
NumJS and mathjs use JS centering and reduction. This small shape says
little about general matrix multiplication. TensorFlow.js uses CPU
Float32 only. Pyodide includes conversion to and from NumPy in Wasm.
For broader ports see [functionality and boundaries](#functionality-and-boundaries).

### Which numerical checks change the decision?

- **Forecast timestamps.** The [offset probe](../benchmarks/p0/workflow-offsets.mjs)
  fits 64 alternating adjacent timestamps at 1,700,000,000 seconds and
  predicts the next two ticks. The midpoint rounds to one endpoint.
  Before the fix, with time as the feature both ndarx tiers predicted about [1.5, 2]
  instead of [2, 3] despite full rank and condition number 1. With time as
  the target the result was [2, 2]. The 0.3-tick holdout limit correctly
  rejected both. Centering around the first training observation before
  fitting recovered both forecasts within 1e-12 tick in both row orders,
  including ml-matrix and Pyodide. This isolates preprocessing. It does
  not implicate the least-squares solver.
- **Independent shifts.** On the [noisy 36-bit design](../benchmarks/p0/workflow-accuracy.mjs)
  ndarx reported full rank and condition number 1.37e11. Maximum in-range
  fit error was below 6e-7 but shifted prediction error reached 78,508.
  ml-matrix and Pyodide reached 76,461 and 59,586. Keep both checks.
  For 3,000- and 4,095-sample notch tests all three FFT paths stayed below
  1.4e-13 absolute error.
- **Projection.** The opt-in [relative center](development.md#relative-projection-centering)
  recovered exact energy in all 20 clock cases. Ordinary composed rounding
  doubled it. The Float32 offset fixture returned [2, 8] on scoped ndarx,
  TensorFlow.js, numpy-ts and Pyodide. Widening before projection gave
  [1, 4] and cut median time by 4.9–6.5× versus scoped Float32. The
  benchmark includes narrowing the answer. The [recipe](../examples/recipes/project.ts)
  leaves it in Float64.
- **Sparse spikes.** Two opposite readings of magnitude 2^513 among
  4,096 otherwise zero samples have mean square 2^1015. At review time both ndarx
  projection modes and direct NumPy squaring returned infinity because
  each square overflowed. Dividing inputs by 8 and multiplying energy by
  64 recovered the exact finite answer. ndarx RMS squared agreed within
  rounding for this zero-mean case. This differs from the existing
  [range test](../benchmarks/p0/projection-range.mjs), where only the sum
  overflows and ndarx already recovers. The [updated relative mode](benchmarking.md#projection-square-overflow)
  now recovers the spike energy exactly without manual scaling.

### Relative forecast follow-up

The [forecast example](../examples/array-apps/README.md#forecast-safeguards)
now offers relative centering. The offset probe enables it internally on
both ndarx tiers. Its `shifted` flag describes extra external preprocessing.
With raw input the feature error fell from 0.75 to 4.45e-16 tick or less
and the target error fell from 0.5 tick to zero. The saved assessment
JSON above predates this change. Ordinary centering is still the default.

On Windows x64, each cell shows median µs / p95 µs / peak process MiB,
using the median of [six fresh processes](perf-artifacts/forecast-relative-windows.csv)
in balanced order. Each process timed 512 complete 4,096-row batches
with one Rayon thread. The timing fixture uses ordinary readings so all
three variants must produce the same coefficients, intercept and forecasts
within 1e-9. Timestamp accuracy is tested separately.

| Node and tier | Before | Current default | Relative |
|---|---:|---:|---:|
| 22.22.3 native | 283 / 461 / 111 | 286 / 446 / 116 | 265 / 387 / 111 |
| 22.22.3 Wasm | 211 / 422 / 73 | 220 / 425 / 73 | 203 / 389 / 74 |
| 24.15.0 native | 277 / 477 / 163 | 279 / 453 / 117 | 246 / 369 / 118 |
| 24.15.0 Wasm | 185 / 392 / 75 | 194 / 375 / 74 | 177 / 388 / 73 |

The packed relative path translates while filtering, keeps a private JS
copy of held-out labels and scores the owned predictions in place. An
earlier version importing and reading back those labels reached 490 µs
p95 on Node 22 Wasm. Timing varies between runs. Default Wasm medians
were about 4–5% higher here. The old Node 24 native peak ranged from
114 to 166 MiB, so avoid inferring a repeatable memory saving.

Run `node benchmarks/p0/forecast-comparison.mjs native-relative` and
`node benchmarks/p0/workflow-offsets.mjs native`. Substitute `wasm` for
`native` for the second tier. Omit `-relative` for the default timing.

### Limited alert dispatch

The [four-field example](../examples/array-apps/alerts.mjs) now accepts
`rankAlerts(rows, 32)`. The small-limit algorithm is JavaScript on both
tiers. The full control uses scoped ndarx ranking then copies the prefix.
Each returns an exact, independent buffer with 32 of 8,192 incoming alerts.
The [128 Windows x64 runs](perf-artifacts/alerts-top32-windows.csv) include
stable ties, NaNs and input isolation checks. Each cell shows median µs
for full sort → limited dispatch across four fresh processes, with
256 timed calls per process and alternating order.

| Node and backend | Integer | Fractional | Rising | Falling |
|---|---:|---:|---:|---:|
| 22.22.3 native | 201 → 17 | 881 → 18 | 482 → 237 | 438 → 14 |
| 22.22.3 Wasm | 231 → 22 | 1,067 → 24 | 623 → 298 | 572 → 19 |
| 24.15.0 native | 197 → 17 | 878 → 18 | 471 → 233 | 422 → 15 |
| 24.15.0 Wasm | 233 → 19 | 1,048 → 22 | 600 → 237 | 562 → 17 |

P95 improved in every pair. Peak process RSS fell from 91–96 to 49–53 MiB
with native loaded and from 66–74 to 50–55 MiB with Wasm loaded.
These measurements use private typed arrays. Shared input requires a copy.

Rising scores force the most shifts. Before setting the cutoff, a Node 22
sweep measured 235 µs at 32 and 500 µs at 64 on rising scores against
472 µs for native full ranking. Random scores still favored selection at
larger limits. The example conservatively falls back above 32.

Replay with `node benchmarks/p0/alert-shortlist.mjs native-auto integer 32 8192`.
Use `native-full` as the control and substitute `wasm` for `native` on
the other tier. Also try `fractional`, `rising` and `falling`. Use one
Rayon thread. The earlier trial below predates automatic selection.

### Initial shortlist and cleaning trials

**Only dispatch the first 32 alerts.** The [new job](../benchmarks/p0/alert-shortlist.mjs)
returns 32 owned four-field rows with stable ties and NaNs last.
The full path sorts and exports every row before slicing. The prefix
path sorts indices, gathers the first 32 indices with `take` and exports
only the matching rows. Int32 indices lack the floating array's
`getItem`. The JS trial keeps just 32 indices. Pyodide uses a partition,
sorts better scores and resolves ties at the cutoff by arrival order.

| Node 24 scores | Native full / prefix | Wasm full / prefix | JS full sort / bounded | Pyodide partition |
|---|---:|---:|---:|---:|
| Tied integers | 201.7 / 152.6 | 238.8 / 223.6 | 1,116.5 / 16.9 | 136.0 |
| Fractional | 872.4 / 828.2 | 1,048.6 / 1,022.5 | 1,312.2 / 17.7 | 112.9 |
| Rising | 466.1 / — | 611.2 / — | 282.1 / 183.0 | 174.7 |
| Falling | 424.5 / — | 552.1 / — | 265.0 / 15.0 | 251.9 |

All figures in this table are medians in µs. On Node 22, bounded JS took
16.9 and 17.7 µs on the two random cases. Native prefix took 157.6 and
833.5 µs. Prefix gathering kept a full sort and raised peak RSS on both
tiers. On Node 24 fractional data native prefix peaked at 118 MiB versus
107 for full export and 49 for standalone bounded JS. Rising scores
force repeated insertions, so keep this approach limited to small queues
and measure the crossover. The shortlist JS controls run standalone.
The full-ranking JS control in the first table loads ndarx at startup,
so its peak RSS includes that cost.

**Consume a cleaned packet before the next call.** Over 2,048 fixed
and 1,536 mixed packets, the [JS destination trial](../benchmarks/p0/clean-comparison.mjs)
returned a borrowed prefix in 17.6–19.0 µs median on Node 22 and 24.
The existing owned helper took 61–79 µs. On mixed Node 24 input, p95
was 39.6 µs borrowed versus 170–175 owned. Copying the scratch prefix
to a fresh result instead took 55.5 µs median and 122 MiB peak versus
76–77 MiB for ndarx. This control assumes known maximum capacity and
disjoint buffers. Keep owned output for retained data and aligned masks
for features with labels. The [checkout helper](getting-started.md#clean-sensor-readings)
now accepts a destination. The frozen kit retains the original signature.

### Developer experience and build boundaries

The local root has 127 runtime exports. The frozen kit at `6909566` has
122, with the same beta version string. The five additions are
`selectFloat32Rows`, `interp`, `prepareInterp`, `nanmedian` and
`nanpercentile`. Signature changes also matter. The current clean and
project recipes use new arguments on existing exports.

The [strict TypeScript check](development.md#check-recipe-compatibility-offline)
verified eight checkout examples and seven frozen originals against their
own declarations. Current align, fit and rank also compile against the
kit. All three sets ran on Windows Node 22 and 24, native and Wasm.
The [task index](api-reference.md#find-a-working-example) links the
matching files. Search now finds `conditioning`, `filterFiniteFloat64`,
`argsort`, `prepareInterp` and `np.linalg.lstsq`. No external users participated.

### Current replay

Run [workflow-review.mjs](../benchmarks/p0/workflow-review.mjs) from a
built checkout with [local dependencies](benchmarking.md#dependency-setup)
and a cached NumPy wheel. The runner launches one process per case,
sets one Rayon thread and reverses order on alternate passes. It emits
JSON lines with per-process µs and MiB, plus separate accuracy records.
A blank error field means the harness checked output without reporting a
maximum. Use the middle two of four sorted values per metric, averaged.
These are warm Windows x64 results on an Intel Core Ultra 5 245KF.
They exclude startup time, GPU execution, sustained service load and
cross-platform or adoption claims.

```sh
node examples/recipes/run.cjs filter
# Node 24.15.0, full suite
node benchmarks/p0/workflow-review.mjs
# Node 22.22.3, focused repeats
node benchmarks/p0/workflow-review.mjs storage storage-mixed shortlist-integer shortlist-fractional offsets
```

The saved runs used separate groups for the main jobs, shortlist,
arrival trends and storage. Compare peers within the same group.
Versions were Pyodide 314.0.8 with NumPy 2.4.6, numpy-ts 1.8.0,
ml-matrix 6.15.1, fft.js 4.0.4, TensorFlow.js 4.22.0, ndarray 1.1.1
with ndarray-gemm 1.0.0, stdlib dsum 0.3.1, NumJS 0.16.1 via its
[numeric adapter](../benchmarks/numjs-numeric.cjs) and mathjs 15.2.0.
Wasm loaded relaxed SIMD. The previous [timing](perf-artifacts/workflows-dec22-windows.csv)
and [accuracy](perf-artifacts/workflows-dec22-accuracy.json) files predate
the grid work. The [frozen beta](#frozen-beta-assessment-21-december-2026)
remains a separate reference.

### Earlier replay before the grid changes

Use the [local dependencies and harness settings](#reproduction) on
Node 24.15.0. Run the modes in the [earlier CSV](perf-artifacts/workflows-dec22-windows.csv)
serially, reversing order on alternate passes. The main sweep covers
63 combinations, followed by
three separate groups (stable, forecast-options and stable-grid).
Each group ran four passes. Time 512 jobs per process unless specified below.

- Run `clean-comparison`, `forecast-comparison`, `channel-calibration`
  (128 jobs), and `applications` for fit, signal, summary and summary32
  with the listed peers. Use `fused` with Wasm forced for fused-wasm.
- Run `node benchmarks/p0/depth.mjs . reuse 19200 512 mixed` on both
  tiers and `js-reuse` for JS. Repeat with dense and irregular.
- Run [mixed vibration](benchmarking.md#mixed-vibration-latency) with
  native, wasm and scaled for 8,192 calls.
- Run `node benchmarks/p0/packet-filter.mjs native prepared-into` and
  repeat with wasm, fft.js, pyodide and js-mean. Use `prepared-mean` on
  native and wasm for the hybrid controls. Each process checks all 8,192
  samples after each of 64 warmups and 1,024 timed calls against the
  analytic waveform at absolute tolerance 1e-12.
- Run `node benchmarks/p0/workflow-accuracy.mjs <native|wasm|ml-matrix|pyodide>`
  once per peer. Empty error fields in the timing CSV indicate that
  the harness checks results without reporting a numerical maximum.
- For stable, compile with `npm run recipes -- filter` and run
  `node benchmarks/p0/packet-filter.mjs native recipe-prepared-into . 4096`
  for native and wasm, repeating with suffixes `stable` and `mean`.
  For stable-grid repeat the stable suffix with native, wasm and js-stable.
  Use the final JSON line. The JS grid control shares the compiled demo
  and its startup RSS with ndarx.
- For forecast-options use `forecast-comparison.mjs` with native,
  native-guard, native-diagnostics and the same wasm variants.
- Run `node benchmarks/p0/projection-range.mjs native` and repeat for
  wasm and pyodide. Ratios compare std, nanstd and both energies with
  analytic values. Clock rows compare absolute and relative timestamps.
  For the discovery check run `node examples/recipes/run.cjs --find depth camera`
  and repeat with `selectFloat32Rows`. Both searches now find the
  [camera recipe](../examples/recipes/camera.ts). Discovery tests measure
  search coverage. Independent adoption remains unmeasured.

### Earlier single-channel interpolation

The preceding development sweep measured raw ordered resampling and RMS
at 94 µs on either tier versus 83 µs in JS. Shuffled ticks took 546–549 µs
versus 409 µs in JS and 415 µs in Pyodide. Only ndarx passed both
extreme interpolation midpoint probes (±1e308 on either axis). For
shared grids see [prepared interpolation](benchmarking.md#prepared-interpolation-grids).

### Reusing interpolation searches

A [benchmark-only control](../benchmarks/p0/resampling-reuse.mjs)
alternates two irregular grids every 1, 8 or 64 channels. Each channel
gets fresh output and RMS. The finite loop assumes valid in-range data.
The indexed variant stores one Uint32 left endpoint per tick (32 KiB).
Storing Float64 fractions as well costs 96 KiB total. Both reuse
preallocated storage and charge each rebuild to the first channel.

| Grid and channels | Public interp | Finite loop | Indexed | Indexed with fractions |
| --- | ---: | ---: | ---: | ---: |
| Ordered × 8 | 103 / 1,066 | 92 / 963 | 82 / 839 | 82 / 899 |
| Shuffled × 1 | 567 / 666 | 414 / 499 | 403 / 457 | 414 / 484 |
| Shuffled × 8 | 565 / 5,137 | 418 / 3,827 | 115 / 1,127 | 118 / 1,229 |
| Shuffled × 64 | 569 / 40,357 | 415 / 28,899 | 92 / 7,549 | 83 / 6,916 |

Cells show **mean µs per channel / p95 µs per group**. Group time sums
timed calls including rebuilds. The 64-channel p95 is the maximum of
only 16 groups per process. Median peak RSS stayed within 53–55 MiB.
The clearest gain is sharing searches across shuffled channels. Indexing
alone cut the eight-channel finite loop's mean by 73%. One-off grids
show little benefit. The prototype checks every triangle sample exactly
but omits general validation, coordinate snapshots and extreme arithmetic.
See [all 96 control processes](perf-artifacts/resampling-reuse-windows.csv)
and the [subsequent public API measurements](benchmarking.md#prepared-interpolation-grids)
including validation and snapshots.

### Earlier development replay

Use the local development build and the [commands below](#reproduction)
with Node 24.15.0, omitting the extra RMS warmup and beta scope pilot.
Use default calibration (128 jobs). Run serially in alternating order.
Two overlapping batches were replaced with serial runs for cleaning
pass three and resampling pass four. Add these commands from the root,
choosing one argument per position.

- `node benchmarks/p0/resampling.mjs <native|wasm|js|numpy-ts|pyodide> . <time|shuffled> raw`.
  Repeat ordered native and Wasm with `resident` and `array`. Each
  job includes fresh JS output and RMS after 32 warmups, with 512 timed
  calls. Pyodide includes conversion in both directions.
- `node benchmarks/p0/resampling-reuse.mjs <direct|finite|indexed|weighted> <time|shuffled> <1|8|64>`.
  Use native, rotating mode order over four processes per case, 64
  warmups and 1,024 measured channels each.
- `node benchmarks/p0/workflow-accuracy.mjs <native|wasm|ml-matrix|pyodide>`
  for separate numerical probes.

## Frozen beta assessment (21 December 2026)

The following recommendations and measurements refer to the
[earlier beta comparison](perf-artifacts/workflows-beta-windows.csv)
across Node 22, 24 and 26. Later experiments are dated separately.

### What to use

- **Cleaning and projection.** `filterFiniteFloat64` and the 4×2
  `projectionMeanSquareFloat64` use shared JS paths on both tiers.
  Scoped general formulas took 212 / 246 µs for cleaning and 34 / 39 µs
  for projection on native / Wasm. Preserve the mask if labels must
  stay aligned. Fixed JS hardcodes the projection weights. The helper
  accepts them at runtime.
- **Regression.** The small fit uses scopes on both tiers. The complete
  [forecast](#historical-preparation-controls) also creates a reusable
  model on ndarx. Peers return the flat coefficients, predictions and error.
  The model-free ndarx controls took 353 / 231 µs on native / Wasm.
  Across Node versions the ordinary Wasm forecast took 199–253 µs and
  72–75 MiB against Pyodide's 561–581 µs and 174–186 MiB. Always test
  [shifted predictors](#numerical-and-comparison-limits) before trusting a fit.
- **Streaming.** Use a [separate reusable output](../examples/recipes/filter.ts)
  when the caller can consume each frame immediately. In one mixed Wasm
  run per Node version with intermittent bad imports, reuse cut median
  filtering from 91 / 87 / 71 to 48 / 43 / 33 µs. All retained outputs
  and recovery checks passed. Node 22 fit p95 rose from 205 to 290 µs
  in that same control. Measure the entire mix.
- **Depth and RMS.** JS beat the depth selector on median and p95 while
  ndarx used less peak memory on each major. The RMS helper is close to
  scaled JS on Node 22 and 24. Node 26 behaved differently even after
  4,096 warmups, with 10 µs for ndarx versus 57 µs for scaled JS.
  The faster unscaled formula on older Node versions failed every
  [extreme-value check](#numerical-and-comparison-limits).

### Float32 sensor packets

The largest easy gain was changing how an application computes with a
Float32 input. For a fixed 4,096 × 4 feed, keep 128 KiB of private scratch
per synchronous processor, then round the two energies at the boundary.
This uses the [existing helper](../js/projection.ts). Weights have shape
4 × 2 in row-major order. The caller receives fresh storage.

```js
import { projectionMeanSquareFloat64 } from 'ndarx';

const work = new Float64Array(4096 * 4);
const weights = Float64Array.of(1, 2, -1, 3, .5, -1, 2, 0);
function energy(frame) {
  if (!(frame instanceof Float32Array) || frame.length !== work.length) {
    throw new RangeError('Expected 4096 four-channel readings');
  }
  work.set(frame);
  return new Float32Array(projectionMeanSquareFloat64(work, 4, weights));
}
```

On both tiers across all three majors the median fell from 92–158 to
21–32 µs, a **3.7–6.6×** speedup comparing medians within each tier
and Node version. P95 fell from
161–262 to 36–45 µs and peak RSS from 73–116 to 48–54 MiB. This combines
wider arithmetic with the fused algorithm and scratch reuse. It does
not isolate a benefit from widening alone.

Precision is a choice. With only the first channel active and alternating
16,777,216 and 16,777,218, the mean lies halfway between Float32 values.
The exact energies are `[1, 4]`. The ndarx Float32 scope on both tiers, numpy-ts,
TensorFlow.js CPU and Pyodide NumPy returned `[2, 8]`. The widened helper
and the JS loop returned `[1, 4]` on all three majors. Preserve existing
Float32 semantics. Keep the Float64 result when narrowing could overflow.

### Missing channels

This section records the frozen beta. The [development version](benchmarking.md#missing-channel-calibration)
now supports NaN-aware percentiles and corrects the singleton list shape.

Every training row in [the calibration case](../benchmarks/p0/channel-calibration.mjs)
lacks at least one sensor. Dropping incomplete rows leaves zero observations.
We keep each sensor's usable values, compute its median and 99th percentile
and count strict exceedances in 256 held-out frames. An entirely absent
channel has NaN thresholds and zero alarms. JS counts alarms for all peers.
The stable ndarx workaround packs each column into one reused 32 KiB buffer
and calls `percentile` once per available channel. JS sorts the packed
columns. numpy-ts and [NumPy via Pyodide](https://numpy.org/doc/stable/reference/generated/numpy.nanpercentile.html)
can omit NaNs by axis directly. The measured gap for ndarx is the need for
manual packing, especially when callers already have a table.

Keep `ndarx/experimental` separate. On both installed backends
`nanpercentile(a, [50], 0)` returned shape `[2]` for a 3 × 2 table.
A one-item list should retain the leading dimension `[1, 2]`. The current
[implementation](../js/p2-stats.ts) handles a scalar and a one-element list
alike in this case. Fix this before exposing a supported equivalent.

### Functionality and boundaries

- For broad NumPy ports, check [numpy-ts](https://numpyts.dev/) first.
  For existing Python logic, [Pyodide](https://pyodide.org/en/stable/usage/type-conversions.html)
  keeps NumPy available at the cost of a runtime and conversions. The
  numbers here include typed packet transfer and readback, exclude loading
  and say nothing about native Python. [ml-matrix](https://github.com/mljs/matrix)
  remains a useful focused JS matrix option. ndarx solvers require Float64.
  Its least-squares cutoff is fixed. [NumPy](https://numpy.org/doc/stable/reference/generated/numpy.linalg.lstsq.html)
  lets callers vary it.
- [ndarray](https://github.com/scijs/ndarray) supports strided views,
  [math.js](https://mathjs.org/docs/datatypes/matrices.html) supports sparse
  data and [TensorFlow.js](https://www.tensorflow.org/js/guide/platform_environment)
  offers other backends. The dense Float64 summary took 228 / 337 / 47
  with ndarray-gemm, 237 / 495 / 106 with NumJS and 1,579 / 2,470 / 220
  with math.js, with JS centering and reduction. The CPU tensor test
  excludes native TensorFlow and GPU execution. [fft.js](https://github.com/indutny/fft.js)
  requires power-of-two lengths.
- The frozen beta [supported API](api-reference.md) omits `sort`, `unique`, `interp`,
  `convolve` and NaN-aware percentiles. Treat experimental functions as
  leads to test. For example, experimental `interp` gave infinity at zero
  between `(-1, -1e308)` and `(1, 1e308)`, and −1 with the two axes exchanged.
  The analytical answer is zero in both cases on both tiers. The local
  [supported interpolation API](development.md#linear-resampling)
  now returns zero and accepts raw Float64 packets. The development
  root also gained NaN-aware percentiles after the beta.
- The [installed checks](../plan.md#p1-beta-preparation) cover more hosts
  than these measurements. The [older Windows sweep](perf-artifacts/workflows-windows.csv)
  and implementation studies below describe earlier builds unless marked
  as a beta replay. Neither benchmarks nor blind AI sessions establish
  demand, operational reliability or adoption by independent developers.

### Native forecast scope pilot

In a disposable copy of [the forecast example](../examples/array-apps/forecast.mjs),
skip only the early native return in `trainAndScoreBatch`. This sends
native through the same scope as Wasm, keeping the fitted model and
exporting predictions. Compare against the unmodified example on the same
installed beta. Alternate the two versions within each of four passes.

- For `pilot-small` use `forecast-comparison.mjs native`. On Node 22 / 24 / 26
  the median changed from 348 / 336 / 264 to 339 / 346 / 282 µs. Small
  batches showed no consistent gain.
- For `pilot-independent` and `pilot-duplicate` run
  `node benchmarks/p0/least-squares.mjs batch . sustained independent`
  and substitute `duplicate`. Each process ran 10 warmups and 50 timed
  100,000-row jobs, checking coefficients, intercept, MAE and 16,000
  predictions. Across six comparisons p95 fell from 8.5–9.7 to
  6.8–7.8 ms, but peak RSS rose from 134–138 to 157–183 MiB.
  Keep the existing native route. This reproduces the
  [earlier memory trade-off](benchmarking.md#scoped-forecast-training).

### Historical preparation controls

The [forecast harness](../benchmarks/p0/forecast-comparison.mjs) splits
4,096 rows at 3,072 before filtering, drops flagged and nonfinite rows,
reorders three sensors, centers on training data, fits coefficients and
an intercept, and exports predictions and mean absolute error. A 0.25
shift in held-out labels tests leakage and alignment. The analytical
reference checks every returned value. The standard ndarx example also
returns a model with its center. The following controls instead export
only the common flat result. Compare preparation within each pair.

| Scoped preparation | Node 22 | Node 24 |
| --- | ---: | ---: |
| Native, table then masks | 549 / 946 / 140 | 544 / 1030 / 145 |
| Native, pack valid rows first | 406 / 716 / 126 | 401 / 692 / 133 |
| Wasm, table then masks | 447 / 803 / 67 | 395 / 689 / 67 |
| Wasm, pack valid rows first | 304 / 538 / 72 | 272 / 459 / 71 |

Packing before import reduced median time by 26-32% with identical
downstream operations. It saved 12-14 MiB native but cost 4-5 MiB Wasm.
The control specializes a fixed schema and assumes valid nonempty
partitions. It is not a replacement for the general example. Separate
1,024-job forecast runs sampled memory after forced GC every 128 jobs.
From jobs 128 through 896, external memory varied by under 4 KiB in
each mode. That short check cannot establish long-term retention.

### Reusable forecast preparation

Historical before-and-after measurements follow. See the current table above for cross-library results.

The [example](../examples/array-apps/prepare.mjs) now packs quality-checked
rows into a private buffer before import. For each partition, it commits
a row only when its target and all selected sensors pass. The label and
features are imported separately and own their data before the buffer
is reused. Capacity starts at the larger partition's row count times
(selected columns + 1) doubles. It grows geometrically up to 4 MiB per
module. Requests above that budget use the table and mask implementation.
Unfiltered data keeps the original slice and gather path.

Complete `trainAndScoreBatch` comparison, Windows x64, one Rayon thread,
4,096 rows, 32 warmups and 512 measured jobs. Cells are **previous /
reusable** medians across four fresh processes in alternating order.
These runs return a model as well as predictions and MAE.

| Backend and Node | Median us | p95 us | Peak RSS MiB |
| --- | ---: | ---: | ---: |
| Native 22.22.3 | 721 / 456 | 1168 / 705 | 152.5 / 117.4 |
| Native 24.15.0 | 574 / 410 | 995 / 705 | 142.2 / 125.1 |
| Wasm 22.22.3 | 614 / 346 | 1027 / 608 | 67.8 / 69.0 |
| Wasm 24.15.0 | 481 / 277 | 885 / 515 | 71.2 / 69.7 |

Wasm peak RSS varied. At 4,096 **jobs**, Node 22 went from 98.6 to
97.0 MiB and Node 24 from 93.9 to 94.7 MiB. The model-free scoped
control also saw higher Wasm peaks with reuse than masks (72 vs 67
and 71 vs 68 MiB). The 96 KiB cached buffer stays live. Avoid promising
lower peak memory for small Wasm requests.

For 100,000 rows, `node benchmarks/p0/least-squares.mjs batch . sustained independent`
and the `duplicate` variant measured 50 jobs after 10 warmups on both
backends and Node versions. Median time fell from 7.46-10.39 to
4.09-5.91 ms and p95 fell in all eight comparisons. Native peaks fell
by 22-28 MiB and Wasm by 6-9 MiB. In separate 300-job independent
runs with `--expose-gc`, external bytes were flat after the first sample.
The [preparation-only control](benchmarking.md#quality-filtering) checks
all 80,000 surviving labels and every centered value.

For a same-build comparison use `native-scoped` (masks), `native-packed`
(fresh fixed-schema buffers) and `native-reuse` (the general reusable
path) or their Wasm equivalents. These share the same scope and solver.
Set `NDARX_APP_ROUNDS=4096` for the longer timed run. The current
cross-library table includes this change.

### Forecast conditioning

The [forecast example](../examples/array-apps/forecast.mjs) accepts
`{ requireQuality: true, diagnostics: true }` for filtered batches. The
report is optional and independent of quality filtering. Inspect
`model.diagnostics.fullColumnRank` and `conditionNumber` together. The
report does not change the solution or reject a prediction.

The [shift test](../examples/array-apps/forecast.test.mjs) trains on
4,096 balanced rows with features a and z = a + b × step for independent
signs a and b. The target is 1 + 2a − z with orthogonal ±1/32 noise.
Two noise-free holdouts retain the training relationship or vary a and z
independently across all four sign combinations. Both fits have rank 2.
Results matched on Windows x64 native and Wasm, Node 22.22.3 and 24.15.0.

| Step | Condition | Max error, ordinary | Max error, shifted |
| --- | ---: | ---: | ---: |
| 2⁻⁴ | 32.03 | 2.89e-14 | 2.75e-14 |
| 2⁻²⁸ | 5.37e8 | 1.28e-9 | 0.688 |

The forecast centers features and fits the intercept separately. The
[solver probe](#numerical-and-comparison-limits) includes a column of ones,
so the two ill-conditioned fits accumulate different rounding errors.
The tests check the analytical condition, agreement with default forecasts
and accuracy on well-conditioned inputs. They allow future improvements
to reduce the shifted error. A high ratio alone cannot predict its size.

Use `node benchmarks/p0/forecast-comparison.mjs wasm-diagnostics` or
`native-diagnostics` and compare with the bare tier. For the baseline,
use the same harness importing saved pre-change copies of `forecast.mjs`
and `prepare.mjs` against the same runtime. Set one Rayon thread and
`NDARX_APP_ROUNDS=2048`. Run all six orders of the three modes in fresh
processes, 32 warmups per process. Use separate `--expose-gc` runs for
retention. Each timed diagnostic job includes a report sanity check.

Cells show **previous default / current default / diagnostics**. Each
metric is the median of six processes on the standard 4,096-row workload.

| Node | Backend | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22 | native | 332.2 / 335.8 / 336.7 | 452.1 / 453.2 / 454.7 | 133.8 / 133.4 / 134.0 |
| 22 | wasm | 211.4 / 213.5 / 213.5 | 349.0 / 350.9 / 347.5 | 74.2 / 74.8 / 75.3 |
| 24 | native | 332.0 / 335.2 / 335.9 | 445.6 / 431.8 / 456.5 | 139.5 / 139.8 / 139.8 |
| 24 | wasm | 204.8 / 200.5 / 205.3 | 340.3 / 324.0 / 330.2 | 79.9 / 80.2 / 80.0 |

Default median changes ranged from −2.1% to +1.1% versus the saved
version. The report added at most 2.4% to current median latency.
Node 24 native p95 was 5.7% higher with diagnostics than without them
and 2.4% above the previous default. Peak RSS was within 1.1 MiB of
the previous default. All 72 timed processes stayed below 9e-14
maximum absolute error. In separate 1,024-job runs the last five
post-GC external memory samples matched across modes to the nearest
KiB for each configuration. Retaining multiple models still retains
one spectrum per diagnostic model.

### Forecast safeguards

The [forecast example](../examples/array-apps/README.md#forecast-safeguards)
returns a structured warning when a caller supplies a conditioning limit
and the training design exceeds it or lacks full column rank. With a
limit of 1e6, both noisy 2⁻²⁸ designs above (alternating signs or grouped
in blocks of 512) warned before seeing the holdout. Maximum shifted errors
were 0.688 and 0.750 respectively. Both 2⁻⁴ controls stayed quiet and
below 4.1e-14 shifted error. Warning-only predictions and MAE matched
ordinary results exactly. The limit is application-specific.

Windows x64, same workflow and procedure as [forecast conditioning](#forecast-conditioning).
Use `native-guard` or `wasm-guard` in place of diagnostics. A limit of 2
deliberately exercises the warning on every benchmark batch. Each cell
shows previous default / current default / warning enabled. All 72
processes stayed below 9e-14 maximum absolute error.

| Node | Backend | Median µs | p95 µs | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| 22 | native | 344.3 / 347.0 / 352.6 | 487.2 / 497.8 / 500.3 | 134.0 / 133.8 / 134.1 |
| 22 | Wasm | 220.7 / 220.4 / 224.8 | 392.5 / 403.1 / 399.9 | 78.0 / 77.3 / 74.6 |
| 24 | native | 342.1 / 344.6 / 347.3 | 491.4 / 487.1 / 497.7 | 139.6 / 139.8 / 148.8 |
| 24 | Wasm | 213.6 / 212.9 / 215.2 | 348.2 / 349.6 / 356.0 | 80.7 / 81.5 / 80.7 |

Node 24 native peak RSS varied. Repeating all six orders with current
default, warning and full diagnostics gave median peaks of 150.4, 151.7
and 154.0 MiB. Individual warning and diagnostic runs reached 223 and
222 MiB. Peak parity remains uncertain. Separate 1,024-job runs ended
with equal post-GC external memory to the nearest KiB across the three
original modes on each runtime and backend.

### Numerical and comparison limits

The beta replay passed the ordinary fixtures in all nine jobs. In the
established cleaning, fit, filter, forecast and summary cases the largest
absolute error was 3.70e-13 or less under a 1e-9 limit. All 36 depth
processes produced both expected arrays exactly. Calibration alarm counts
matched exactly and threshold errors stayed below 1.8e-15. The ordinary
Float32 comparison checked Float32 input and owned Float32 output against
a double-precision reference on the rounded input, with a fixture-specific
1e-3 absolute limit. Maximum error was 1.36e-4 or less. The independent
[offset case](#float32-sensor-packets) exposes a much larger relative error.
The TensorFlow.js CPU Float32 probe missed the strict Float64 target by
returning errors up to 2.75e-6. We scored it only on the Float32 task.

All 120 ordinary RMS processes passed a 1e-12 relative check. Three
additional frames tested simultaneous 1e200 and 1e-200 channels, the
smallest subnormal and the largest finite Float64. Both ndarx paths,
scaled JS and scaled Pyodide NumPy passed all three. Direct squaring
in JS, numpy-ts, ml-matrix and Pyodide missed all three. This applies
only to the tested formulas.

Separate 1,024-job forecast runs with forced collection showed unchanged
external and ArrayBuffer byte counts at checkpoints 128–896 on both
tiers and all three runtimes. That short check cannot rule out leaks.

The [accuracy probes](../benchmarks/p0/workflow-accuracy.mjs) are separate.
Both ndarx backends and Pyodide reconstructed 3,000- and 4,095-sample
notch-filtered signals within 1.40e-13. For regression, 4,096 rows repeat
all balanced signs of a, b and c. Predictors are [1, a, a + b × 2⁻²⁸].
Coefficients [1, 2, −1] are exact even with added c/32 noise because it
is orthogonal to every predictor. Grouping identical rows changes only
their order. The design condition number is approximately 5.4 × 10⁸.

| Solver | Max coefficient error, clean | Noisy | Noisy, grouped | Max fitted error, noisy |
| --- | ---: | ---: | ---: | ---: |
| ndarx native and Wasm | 2.05e-7 | 0.470 | 0.524 | 1.75e-9 |
| ml-matrix SVD | 1.92e-7 | 0.257 | 0.051 | 1.59e-8 |
| Pyodide NumPy | 1.85e-7 | 0.031 | 2.156 | 1.16e-10 |

To test deployment shift, predict all four combinations of independent
±1 sensor values. The known clean targets are 2, 4, −2 and 0. Maximum
absolute errors for noisy / grouped training at 2⁻²⁸ were **0.940 / 1.047**
for ndarx, **0.513 / 0.101** for ml-matrix and **0.062 / 4.313** for
NumPy through Pyodide. ndarx reported full rank and condition 5.37 × 10⁸.
This adversarial case tests sensitivity to extrapolation. It does not
estimate typical forecast error or justify a universal rejection cutoff.

All three Node versions gave identical probe results for each peer.
At separation 2⁻³⁶ the noisy coefficient errors exceeded 29,000 across
all three implementations. Small in-sample prediction error can hide
unstable coefficients. No solver consistently won. Test independent
predictor changes before deploying a model outside its training range.

## What each job proves

- **Depth** takes 19,200 interleaved Float32 pixels and returns a depth
  map and compact XYZ cloud. The JS control assumes a valid shape and
  fixed thresholds. ndarx also validates arguments. The JS process runs
  without loading ndarx.
- **Fit** trains on 4,096 rows with four predictors including an intercept,
  then predicts 128 independent rows. Alternating full rank and duplicate
  columns tests minimum-norm behavior because the prediction columns vary
  independently. ml-matrix uses its SVD solve. NumPy uses least squares.
  An earlier full-size numpy-ts probe stopped after 94 CPU seconds.
  The beta replay used only the two 256-row cases, which passed on all
  three runtimes. Exclude this probe from timing and memory rankings.
- **Signal** removes bins 49 through 51 from a 4,096-sample periodic
  vibration frame and reconstructs the waveform. Two phases exercise both
  quadratures. The reference retains DC and the 120 Hz tone. fft.js reuses
  a plan and scratch space, completes the spectrum and exports real samples.
- **Summary** centers four sensors over 4,096 observations, projects to two
  channels with fixed weights and returns mean squared scores. Handwritten
  JS hardcodes the weights and fuses projection and reduction. The stdlib
  variant replaces just the means with strided sums. ndarray uses GEMM
  with JS centering and reduction. These are application alternatives with
  different flexibility. The JS reference is shared with the hybrid paths.

## Fused sensor summary

For raw row-major Float64 frames, opt into the projection helper when
only the final channel energies are needed.

```js
import { projectionMeanSquareFloat64 } from 'ndarx';

const weights = Float64Array.of(1, 2, -1, 3, 0.5, -1, 2, 0);
const energies = projectionMeanSquareFloat64(frame, 4, weights);
```

The helper infers rows and output count from the two nonempty, non-shared
spans. It reads both synchronously, never retains them and returns a new
Float64Array. It computes the mean of squared centered projections without
materializing centered rows, projected scores or a full squared matrix.
The four-feature, two-output path reads both channels together and uses
at most 2 KiB of square buffers plus feature means and output. Other shapes
process one output at a time. Keep general matrix multiplication for dense
wide jobs until measured. This JS helper does not change ordinary calls.

Two opposite-order Windows x64 sweeps per Node version used 32 warmups
and 1,024 timed 4,096-row jobs per fresh process. Set
`NDARX_APP_ROUNDS=1024` and run the harness with each of `native`, `wasm`,
`fused` and `js` followed by `summary`. The JS baseline hardcodes weights.
Peak RSS includes loading ndarx for the fused case.

| Node | Path | Median us | p95 us | Peak MiB |
| --- | --- | ---: | ---: | ---: |
| 22 | native | 207-209 | 289-295 | 126 |
| 22 | scoped Wasm | 125-127 | 410-422 | 78 |
| 22 | fused | 21.6-22.5 | 28-32 | 53 |
| 22 | JS | 19.4 | 20-26 | 40 |
| 24 | native | 202-205 | 271-303 | 130 |
| 24 | scoped Wasm | 114-115 | 434-439 | 84 |
| 24 | fused | 20.2-20.7 | 25-29 | 55-56 |
| 24 | JS | 19.3-19.4 | 20-22 | 44 |

Keep the 8-lane, 128-row leaf and 8,192-row buffer order aligned with
the core. Tightly clustered columns require shifted means, including the
scaled retry for overflowing residual sums. A changing-weight check on
4-to-2, 3-to-8 and 8-to-3 projections differed from native and Wasm by
at most 3.6e-15. Dot product rounding can differ by backend.

## Wasm workflow latency

Wasm now uses known layout metadata for validated scoped matrix imports,
selected fresh Float64 results and compatible elementwise operations.
Only immutable shape and stride information is reused. Fresh arrays still
own their data. After freeing a private temporary, remove both facade
lookup entries immediately. Keep borrowed arrays, pending computations and
exported copies outside that cleanup. The numerical kernels are unchanged.

The first diagnostic pinned Node 24 to one logical CPU. Only one of 477
calls over 300 us overlapped a reported GC event. Removing affinity reduced
the number of slow calls to 25. This implicates scheduling pressure but does
not identify an individual V8 task. The library never changes CPU affinity.
Reusing metadata alone improved medians but raised Node 22 signal peak RSS
from 109-110 to 114-120 MiB at 4,096 calls. Immediate private cleanup
brought that peak to 70 MiB in the final comparison.

### Alternating regression, signal and summary

Run `node benchmarks/p0/applications.mjs wasm mixed` from a built checkout.
One persistent process alternates 2,048 jobs of each type after 32 warmups
per type. It retains earlier outputs, checks inputs and every result, and
injects an invalid import every 256 cycles outside timing to test recovery.
The summary uses the composed scope, not the fused helper. Windows x64,
Node 22.22.3 and 24.15.0, relaxed SIMD, one Rayon thread, fresh processes
in baseline / candidate / candidate / baseline order. Baseline used the
same built runtime with the prior stable facade. Ranges span both runs.
Median and p95 are microseconds per job. Peak RSS is shared across jobs.

| Node | Job | Median before | Median after | p95 before | p95 after |
| --- | --- | ---: | ---: | ---: | ---: |
| 22 | Fit | 138-139 | 122-124 | 199-200 | 182-197 |
| 22 | Filter | 110-111 | 100-101 | 156-157 | 147-161 |
| 22 | Summary | 100-101 | 76-77 | 150-151 | 118-132 |
| 24 | Fit | 129-130 | 112-113 | 174-175 | 149-159 |
| 24 | Filter | 97-98 | 91 | 131-138 | 117-125 |
| 24 | Summary | 96-97 | 72 | 129-140 | 100-102 |

With normal scheduling, peak RSS fell from 121-122 to 98 MiB on Node 22
and from 156-159 to 100-101 MiB on Node 24. The Node 22 mixed filter p95
ranges overlap. A one-logical-CPU control improved all six p95 ranges.
Its peak RSS fell from 123 to 84 MiB and 153 to 85-86 MiB respectively.
Maximum absolute error across the mixed runs stayed below 3.70e-13.

### Isolated sustained jobs

Set `NDARX_APP_ROUNDS=4096` and replace `mixed` with `fit`, `signal` or
`summary`. With normal scheduling and the same run order, all six isolated
medians and peak RSS ranges improved. Compare these figures only within
each pair. The earlier 128-job comparison is a separate startup-sensitive
measurement.

| Node | Job | p95 before (us) | p95 after (us) | Peak before (MiB) | Peak after (MiB) |
| --- | --- | ---: | ---: | ---: | ---: |
| 22 | Fit | 190-191 | 156-176 | 91-92 | 63 |
| 22 | Filter | 136-151 | 117-123 | 110-111 | 70 |
| 22 | Summary | 141-164 | 110-118 | 108-109 | 86-88 |
| 24 | Fit | 146-152 | 130-133 | 112-113 | 64-66 |
| 24 | Filter | 122-136 | 106-111 | 126 | 72 |
| 24 | Summary | 118-119 | 89-102 | 135-140 | 87 |

## Reusable real FFT filter

The real FFT plans were already cached. The one-sided filter now keeps
the spectrum in the thread-local complex buffer between transforms and
applies gains there. The two passes share the larger scratch requirement.
Native reuses the private real workspace. Wasm uses its imported frame
as the inverse destination. Neither exposes scratch to the caller.

Use [vibrationNotch](../examples/array-apps/README.md#vibration-notch-filter)
with `filter.run(samples, destination)` when each frame is consumed before
the next. This is also available as the fourth argument of the supported
`filterFloat64Frame`. Use a separate, non-shared Float64Array with exactly
the input length. A failed transform leaves the destination unchanged.

The fused path covers ordinary-scale frames through 65,536 samples and
contiguous one-sided gains. Extreme inputs, full spectra, strided gains
and older bindings retain the composed path. Both tiers now fuse fresh
outputs. In the historical comparison below, Wasm kept the composed
fresh path because the first fusion trial raised Node 24 peak RSS from
about 72 to 126 MiB. The [new comparison](benchmarking.md#fresh-wasm-filter-results)
includes the revised input scan.

Windows x64, Node 22.22.3 and 24.15.0, relaxed SIMD Wasm, fft.js 4.0.4.
Each cell is the median of four fresh-process measurements of 4,096
frames after 32 warmups, alternating two phases. Time includes conversion,
notch and reconstruction. Peak RSS includes the runtime. The control
disabled the new binding with the same kernels. Two sweeps used opposite
mode order within each sweep. The second included a stricter native
destination overlap check. Compare like output policies.

| Node | Path | Median us | p95 us | Peak MiB |
| --- | --- | ---: | ---: | ---: |
| 22 | Native previous, fresh | 145.5 | 220.0 | 158 |
| 22 | Native fresh | 43.3 | 62.3 | 87 |
| 22 | Wasm fresh | 93.4 | 152.9 | 71 |
| 22 | fft.js fresh | 59.3 | 81.6 | 74 |
| 22 | Native reuse | 37.0 | 50.6 | 55 |
| 22 | Wasm reuse | 45.9 | 62.5 | 58 |
| 22 | fft.js reuse | 42.9 | 47.5 | 43 |
| 24 | Native previous, fresh | 149.0 | 240.1 | 174 |
| 24 | Native fresh | 43.0 | 61.6 | 120 |
| 24 | Wasm fresh | 84.3 | 123.8 | 71 |
| 24 | fft.js fresh | 56.6 | 70.5 | 113 |
| 24 | Native reuse | 35.5 | 43.5 | 59 |
| 24 | Wasm reuse | 43.7 | 74.1 | 61 |
| 24 | fft.js reuse | 40.8 | 50.3 | 47 |

Individual p95s varied. Node 24 Wasm reuse spanned 53-92 us and fft.js
46-85 us. In the mixed worker, changing only the filter to reuse reduced
filter p95 from 237 to 103 us on Node 22 and 198 to 93 us on Node 24.
Median peak RSS fell from 99 to 89 MiB and 99 to 93 MiB respectively.
Regression and summary median and p95 aggregates stayed flat or improved.
The mixed comparison ran four processes per mode with 2,048 jobs per
workflow. Over 32,768 frames per Node version, reusable Wasm output had
zero variation in post-warmup external bytes at 32 forced-GC checkpoints.
Maximum clean signal error was below 1.1e-13 in the timed workloads.

```powershell
$env:NDARX_APP_ROUNDS = '4096'
node benchmarks/p0/applications.mjs native signal reuse
node benchmarks/p0/applications.mjs wasm signal reuse
node benchmarks/p0/applications.mjs fft.js signal reuse
$env:NDARX_APP_ROUNDS = '2048'
node benchmarks/p0/applications.mjs wasm mixed reuse
$env:NDARX_FORCE_WASM = '1'
node --expose-gc benchmarks/p0/notch.mjs real 4096 4096 reuse
```

Omit `reuse` for fresh outputs. Keep forced GC separate from timings.

## Supported Float64 workflows

The [root API](development.md#float64-workflows) exposes the same functions
as their legacy experimental imports. Production examples can now use
the root alone. The anomaly example also replaced its specialized helpers
with scoped covariance, Cholesky, correlation and standard deviation.

Windows x64, Node 22.22.3 and 24.15.0, relaxed SIMD, one Rayon thread.
For the entry-point control preload `./dist/experimental.js` with Node
`-r` before running the same application harness. This isolates loading
the compatibility extensions on the current build. It does not compare
different binaries. Use fresh processes in both orders.

| 2,048 jobs per workflow | Node 22 preloaded / root | Node 24 preloaded / root |
| --- | ---: | ---: |
| Mixed Wasm fit median us | 124.5 / 125.0 | 116.9 / 116.8 |
| Mixed Wasm filter median us | 49.9 / 50.0 | 49.2 / 49.0 |
| Mixed Wasm summary median us | 78.5 / 78.2 | 75.6 / 75.4 |
| Mixed Wasm peak RSS MiB | 88.7 / 83.3 | 92.4 / 84.0 |
| Native reusable filter median us | 35.7 / 36.6 | 37.8 / 36.5 |
| Fused projection median us | 19.0 / 18.6 | 18.2 / 17.9 |

Cells are medians over four processes per mode. The Node 22 native
filter p95 rose from 41 to 49 us, then fell from 54 to 42 us in a
4,096-job repeat. Mixed Wasm p95 differences also varied across runs.
The 4,096-job repeat put Node 22 mixed fit, filter and summary p95
medians at 172, 63 and 106 us with extensions loaded, and 172, 62
and 105 us with the root alone. Node 24 measured 190, 75 and 132 us
versus 186, 74 and 130 us.
Avoid inferring a general latency improvement from import choice.
For the sensor migration, four 2,048-fit runs per path alternated direct
and screened fits on 4,096 rows. The prior helpers and scoped version
measured 222 and 221 us on Node 22 and 199 and 195 us on Node 24.
Peak RSS fell from 60 to 53 MiB and 62 to 56 MiB respectively. Separate
forced-GC runs found no variation in external bytes after warmup.

```powershell
$env:NDARX_APP_ROUNDS = '2048'
node benchmarks/p0/applications.mjs wasm mixed reuse
node benchmarks/p0/applications.mjs native signal reuse
node benchmarks/p0/applications.mjs fused summary
$env:NDARX_FORCE_WASM = '1'
node benchmarks/p0/sensor-lifetime.mjs mixed - 4096 sustained
node --expose-gc benchmarks/p0/sensor-lifetime.mjs mixed - 4096
```

### Wasm addition with a reusable destination

The prior implementation exported a private sum to a second JS vector
and copied it to the destination. The supported path copies directly into
the supplied view and releases the private Wasm sum before returning.
Set `NDARX_FORCE_WASM=1` and run `node benchmarks/p0/wasm-add.mjs prior`
and `node benchmarks/p0/wasm-add.mjs root` in prior/root/root/prior order.
Each process reuses two 32,768-element inputs and one destination over
64 warmups and 1,024 timed additions. Input checks and verification
are outside timing. Windows x64, Node 22.22.3 and 24.15.0.

| Node | Median us before / after | p95 us before / after | Peak MiB before / after |
| --- | --- | --- | --- |
| 22 | 100-109 / 30-35 | 301-398 / 42-109 | 142-144 / 55-58 |
| 24 | 96-99 / 35-43 | 268-277 / 54-150 | 180 / 62 |

### Linux and Apple Silicon validation

Run `node benchmarks/p0/public-platform.mjs` from a release build with
native and Wasm available. The [Mac job](https://github.com/valerypopoff/ndarx/actions/runs/50478143060)
and Ubuntu under WSL2 used the same source and Wasm files. Each platform
built its own native addon. These are within-host comparisons on shared
machines without CPU pinning. They do not establish cross-OS rankings.

Each cell reports the median of four fresh processes, reversing order
every round with one Rayon thread. Times are microseconds per operation
(median unless marked p95). Peak RSS includes the runtime. Addition uses
the sizes above. Applications use 32 warmups and 2,048 measured jobs per
workflow. The mixed workload alternates regression, filtering and sensor
summaries. Only the filter changes its output policy in the reuse control.

| Operation | Linux 22 | Linux 24 | Mac 22 | Mac 24 |
| --- | ---: | ---: | ---: | ---: |
| Wasm add, prior / direct | 145.2 / 25.0 | 94.0 / 21.6 | 59.8 / 35.4 | 60.0 / 31.6 |
| Wasm add p95 | 301.5 / 40.0 | 230.1 / 37.3 | 259.5 / 61.7 | 167.4 / 80.0 |
| Wasm add peak MiB | 160.1 / 75.6 | 199.3 / 79.4 | 210.8 / 69.3 | 245.0 / 78.6 |
| Mixed Wasm peak MiB, extensions / root | 103.2 / 98.6 | 107.0 / 100.8 | 111.4 / 107.7 | 124.1 / 116.1 |
| Mixed filter, owned / reused | 70.8 / 37.8 | 56.0 / 32.3 | 86.7 / 49.6 | 84.4 / 48.0 |
| Mixed filter p95, owned / reused | 104.0 / 51.3 | 89.4 / 54.0 | 112.1 / 56.8 | 171.6 / 64.4 |
| Filter, native / Wasm / fft.js | 27.1 / 35.6 / 42.3 | 24.5 / 30.3 / 40.5 | 30.7 / 49.0 / 85.5 | 30.6 / 46.6 / 80.9 |
| Filter p95 | 40.3 / 48.8 / 54.0 | 40.1 / 50.5 / 48.6 | 36.0 / 56.8 / 94.1 | 55.5 / 83.8 / 102.0 |
| Filter peak MiB | 68.0 / 71.2 / 58.6 | 71.5 / 74.3 / 62.7 | 58.0 / 62.0 / 51.9 | 63.3 / 68.6 / 57.6 |
| Summary, chain / fused / JS | 90.4 / 18.3 / 17.2 | 84.7 / 17.7 / 17.4 | 99.9 / 28.8 / 45.8 | 112.6 / 28.3 / 47.8 |
| Summary p95 | 247.6 / 24.8 / 18.2 | 228.5 / 28.7 / 19.5 | 195.2 / 34.9 / 50.8 | 224.2 / 37.3 / 58.5 |
| Summary peak MiB | 143.5 / 66.0 / 55.4 | 150.1 / 66.7 / 60.9 | 249.8 / 57.7 / 47.6 | 266.9 / 60.7 / 54.1 |

Ubuntu 24.04 x64 used Node 22.22.2 and 24.22.3. macOS 15.8.3 arm64
used 22.24.0 and 24.24.0. Both backends passed clean package installs
and TypeScript checks on each combination. The six focused suites passed
38 native tests and 36 Wasm tests per combination. Only native boundary
checks for addition and readback skipped on Wasm.

Maximum reported absolute error was 3.70e-13 or less against a 1e-9
application tolerance. Mixed jobs checked input isolation, retained
outputs and recovery after invalid imports. Separate forced-GC tests for
filtering, sensor fits and scoped computation showed zero spread in
post-warmup external bytes on all four combinations. This does not
bound transient allocation or total RSS.

Both reusable filters beat fft.js 4.0.4 on median time while using more
peak RSS. Linux Node 24 Wasm narrowly trailed fft.js at p95. Fusion beat
the native chain on both systems and the handwritten loop only on Mac.
The loop used less peak RSS throughout.

The Linux Node 24 mixed p95 rose with the root alone in the first run
(fit, filter and summary went from 112/47/88 to 132/54/103 us).
Repeating with 4,096 jobs per workflow and four processes per mode in
balanced order gave 110/45/86 versus 110/44/81 us. Peak RSS still fell
from 106.8 to 98.9 MiB. Treat the latency difference as inconclusive.

### Wider sensor projections

For at least 256 rows and five features, `projectionMeanSquareFloat64`
processes eight adjacent outputs together, then four where possible and
any remaining columns individually. It shares centered samples across
outputs while preserving feature order and the eight-lane reduction tree.
The 128-double scratch buffer also holds partial lanes and tails. No
row-by-output matrix or cached weights are needed. Four-feature inputs
retain the existing specialized paths.

Windows x64, Node 22.22.3 and 24.15.0, one Rayon thread, 4,096 rows.
Each cell is Node 22 / Node 24. Times are median microseconds per frame.
Peak RSS includes the runtime and loaded library.

| Features x outputs | Previous fused | New fused | Native chain | JS loop | New peak MiB | Chain peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 x 4 | 108 / 108 | 49 / 50 | 311 / 291 | 110 / 90 | 46 / 50 | 139 / 143 |
| 8 x 4 | 155 / 151 | 74 / 73 | 324 / 290 | 187 / 123 | 46 / 50 | 115 / 119 |
| 8 x 9 | 318 / 318 | 140 / 138 | 356 / 344 | 274 / 203 | 47 / 51 | 138 / 143 |
| 8 x 12 | 419 / 420 | 164 / 165 | 410 / 410 | 326 / 239 | 47 / 50 | 200 / 185 |
| 16 x 8 | 511 / 507 | 207 / 208 | 415 / 373 | 390 / 488 | 47 / 50 | 141 / 146 |
| 16 x 32 | 1897 / 1880 | 680 / 682 | 882 / 865 | 1058 / 1279 | 47 / 51 | 231 / 236 |
| 32 x 16 | 1842 / 1854 | 704 / 699 | 761 / 723 | 1099 / 1442 | 48 / 51 | 155 / 161 |
| 64 x 8 | 2163 / 2218 | 881 / 877 | 1468 / 1426 | 1342 / 1640 | 50 / 53 | 192 / 165 |

Wide p95 fell versus both prior fusion and the native chain on every
tested shape. At 32 x 16, the closest median comparison, fused p95
was 809 / 764 us versus 1172 / 1110 us for the chain. Peak RSS saved
58-80% versus the chain but rose 0.4-1.9 MiB versus prior fusion.
The standalone JS loop used less RSS. At 256 rows, 5 x 4, 8 x 8,
8 x 12 and 16 x 32 also improved over prior fusion. A longer 4 x 2
control (six processes, 2,048 frames) measured 18.3 / 17.6 us before
and 18.8 / 17.4 after. Node 22 p95 moved from 24.7 to 28.0 us.

Run `node benchmarks/p0/wide-projection.mjs fused 16 32 4096 128`
from a built checkout. Repeat with `prior`, `js` and `chain` in separate
processes. For `prior`, set `NDARX_PRIOR` to the absolute path of the
previous build's projection.js with its dependencies alongside it.
The original helper is in [the validation snapshot](https://github.com/valerypopoff/ndarx/blob/0a5d215fb0675e2b20c7424d1045dcf9b84ad5c1/js/projection.ts).
Use four passes reversing order each time, then take medians of each
metric. Each process warms up 32 times. The chain retains imported
weights. The JS control uses a generic row loop with reusable scores
within each call. Verification against that loop runs outside timing.

### Wider projections on Linux and Apple Silicon

These measurements cover the tiled JS implementation before the
[native specialization](#native-projection-sums).
The [Mac job](https://github.com/valerypopoff/ndarx/actions/runs/50479821124)
and Ubuntu 24.04 under WSL2 ran the same wider helper and controls.
The helper is shared JS. The native chain uses the host release build.
Ranges cover the eight wide shapes above, calculated per shape from four
process medians. Speedup compares the old helper to the new one. Memory
savings compare process peak RSS against the native chain.

| Host and Node | Median speedup | Peak RSS saved | Median wins vs chain |
| --- | ---: | ---: | ---: |
| Linux x64 22.22.2 | 2.05-2.77x | 51-74% | 6/8 |
| Linux x64 24.22.3 | 1.89-2.75x | 52-72% | 6/8 |
| macOS 15.8.3 arm64 22.24.0 | 2.18-3.17x | 57-82% | 5/8 |
| macOS 15.8.3 arm64 24.24.0 | 1.22-3.42x | 57-80% | 4/8 |

The new helper lowered p95 versus prior fusion in all 32 comparisons.
Peak RSS relative to prior fusion ranged from 1.4 MiB lower to 3.8 MiB
higher. The standalone JS loop used less RSS but had higher aggregate
median times. The four 256-row cutoff cases also beat prior fusion on
median time. The 2,048-frame 4 x 2 controls stayed within 2 us of the
previous median on each host and Node version.

The Linux median favored the native chain at 16 x 32 and 32 x 16.
A repeat with 512 measured frames per process and four processes per
mode in balanced order confirmed both cases. Across the two Node
versions, fusion took 678-711 us versus 551-558 us for the chain,
but p95 was 816-946 versus 1,444-1,503 us and peak RSS was 66-68
versus 183-252 MiB. At 64 x 8, fusion still won on median time
(843-857 versus 924-940 us). Shape matters even at fixed arithmetic cost.

On Apple Silicon the chain won on median time at 16 x 32, 32 x 16 and
64 x 8 on both versions. At 32 x 16 it also won at p95 (2,176 / 2,071 us
versus 3,752 / 3,291 us for fusion), using 250 / 255 MiB versus 57 / 62
MiB. Treat close timings cautiously. On Mac Node 24 the 5 x 4 fused
median varied from 88 to 256 us across processes and beat the previous
helper in three of four passes. Keep dispatch independent of host timing.

Each host and Node combination passed 300 seeded exact comparisons
against the old helper and 13 focused tests per backend, including
shifted inputs, nonfinite values and partial blocks. The maximum
absolute error divided by max(1, absolute JS reference) across the
benchmark matrix was below 4.8e-15. See the [comparison script](https://github.com/valerypopoff/ndarx/blob/c84c56da42dee4f3eb304d4dc7e6bd4d004639a6/check.sh).

### Native projection sums

A Linux Node 22 CPU profile attributed 85% of samples at 16 x 32 and
81% at 32 x 16 to the JS tile loop. Reproduce with `node --cpu-prof
--cpu-prof-interval=100 benchmarks/p0/wide-projection.mjs prior 16 32 4096 2048`
and `NDARX_PRIOR` pointing to the [tiled helper](https://github.com/valerypopoff/ndarx/blob/c84c56da42dee4f3eb304d4dc7e6bd4d004639a6/js/projection.ts)
compiled in its original checkout.

At 256 or more rows, the native addon computes fixed shapes with
stack-resident scores and eight reduction lanes. It reads the input
views synchronously and returns one sum per output. JS still computes
the means and shifted corrections. Keep the feature order, the 8,192-row
blocks, the recursive splits and the sequential tails identical. Wasm
and older addons continue to use the tiled helper.

The [comparison](https://github.com/valerypopoff/ndarx/actions/runs/50480714066)
uses 4,096 rows, one Rayon thread, 32 warmups and 512 measured frames in
each of four fresh processes per mode. Each cell shows the median of
the process metrics in **new native / tiled JS / composed native** order.
The chain includes importing data, centering, matrix multiplication,
squaring, reduction and export. It reuses imported weights.

| Host and Node | Features x outputs | Median us | p95 us | Peak RSS MiB |
| --- | --- | ---: | ---: | ---: |
| Windows 22.22.3 | 16 x 32 | 158 / 680 / 855 | 186 / 796 / 1146 | 45 / 48 / 231 |
| Windows 22.22.3 | 32 x 16 | 210 / 703 / 812 | 254 / 827 / 1238 | 48 / 49 / 239 |
| Windows 24.15.0 | 16 x 32 | 155 / 684 / 858 | 222 / 821 / 1217 | 50 / 51 / 235 |
| Windows 24.15.0 | 32 x 16 | 216 / 711 / 800 | 257 / 995 / 1294 | 50 / 51 / 165 |
| Linux 22.22.2 | 16 x 32 | 160 / 691 / 579 | 222 / 795 / 1507 | 64 / 68 / 250 |
| Linux 22.22.2 | 32 x 16 | 226 / 721 / 583 | 318 / 881 / 1370 | 66 / 66 / 184 |
| Linux 24.22.3 | 16 x 32 | 151 / 690 / 574 | 192 / 823 / 1552 | 68 / 67 / 252 |
| Linux 24.22.3 | 32 x 16 | 215 / 707 / 570 | 282 / 829 / 1510 | 68 / 69 / 213 |
| macOS 22.24.0 | 16 x 32 | 379 / 1300 / 711 | 815 / 2190 / 1096 | 54 / 60 / 333 |
| macOS 22.24.0 | 32 x 16 | 330 / 1264 / 688 | 599 / 1809 / 1379 | 57 / 60 / 288 |
| macOS 24.24.0 | 16 x 32 | 350 / 1225 / 658 | 419 / 1423 / 1013 | 60 / 62 / 330 |
| macOS 24.24.0 | 32 x 16 | 317 / 1241 / 625 | 352 / 1611 / 1170 | 61 / 63 / 412 |

Both shapes beat the composed native chain on median and p95 in every
host/version combination. Against the tiled helper, peak RSS ranged
from 5.2 MiB lower to 0.8 MiB higher. At 256 rows, four processes of
1,024 frames also improved median and p95 over the tiled control.
Windows and Linux (Ubuntu under WSL2) used x64. The Mac used a shared
Apple Silicon runner. Compare modes within each host.

Each host/version passed 300 seeded exact comparisons against the tiled
helper and 15 focused tests per backend. Checks cover overlapping views,
partial blocks, shifted channels, extreme scales and nonfinite outputs.
The maximum scaled error against the independent JS loop was below
4.8e-15. The [test driver](https://github.com/valerypopoff/ndarx/blob/17139c75ff52532833cbc86d99aa4c1f9a5c9838/check.sh)
records the mode order and backend checks.

### 64-feature sensor projections

The [64 x 8 comparison](https://github.com/valerypopoff/ndarx/actions/runs/50481427476)
uses the same four-process protocol and column order as the table above.
Times are microseconds per 4,096-row frame. Each cell shows **new native /
previous tiled JS / composed native**. To reproduce, use the [test driver](https://github.com/valerypopoff/ndarx/blob/23d88c5e77f26c7cb9c226c1848859f5e4f7d282/check.sh)
with the [previous helper](https://github.com/valerypopoff/ndarx/blob/17139c75ff52532833cbc86d99aa4c1f9a5c9838/js/projection.ts)
compiled as `dist/projection-prior.js`.

| Host and Node | Median us | p95 us | Peak RSS MiB |
| --- | ---: | ---: | ---: |
| Windows 22.22.3 | 385.0 / 832.9 / 1497.4 | 502.9 / 989.7 / 2070.7 | 49.0 / 50.0 / 191.4 |
| Windows 24.15.0 | 361.7 / 822.9 / 1487.8 | 427.8 / 929.1 / 2086.5 | 51.2 / 52.7 / 165.3 |
| Linux 22.22.2 | 417.7 / 875.5 / 1032.6 | 627.4 / 1164.8 / 2243.0 | 67.5 / 69.9 / 209.4 |
| Linux 24.22.3 | 408.8 / 858.0 / 1072.2 | 652.5 / 1113.3 / 2506.0 | 68.2 / 70.0 / 188.7 |
| macOS 22.24.0 | 553.5 / 1552.3 / 1193.2 | 1806.6 / 4422.1 / 4669.4 | 57.9 / 61.5 / 388.6 |
| macOS 24.24.0 | 484.7 / 1302.8 / 861.0 | 563.8 / 2057.5 / 1591.5 | 61.5 / 64.1 / 507.0 |

The 64 x 8 path beat both controls on median and p95 on every host.
Apple Silicon peak RSS fell by 85-88% versus the native chain and by
2.6-3.6 MiB versus tiled JS. Mac Node 22 had high p95 across all modes
on the shared runner. Compare within each run. The 256-row control
(1,024 frames per process) also improved median and p95 everywhere.
Its largest RSS increase versus tiled JS was 0.3 MiB on Linux Node 22.

All six host/version combinations passed 300 seeded exact comparisons
each against the previous 64 x 8 path and 15 focused tests per backend.
The maximum scaled error versus the independent loop was below 4e-15.
The separate native capability keeps older 16/32-only addons on the JS
fallback for 64 features. The previous Windows binary passed that check.

## Priorities

Use the [current development queue](../plan.md#execution-queue). The
previous cycle delivered [automatic composition](benchmarking.md#automatic-sensor-projection),
[forecast safeguards](#forecast-safeguards), [ranking](benchmarking.md#alert-ranking),
[raw channel reductions](benchmarking.md#raw-channel-reductions)
and [Wasm filter changes](benchmarking.md#wasm-filter-copies).

## Reproduction

Windows x64, Intel Core Ultra 5 245KF, Node 22.22.3, 24.15.0 and
26.15.1. The [root and Windows archives](../plan.md#p1-beta-preparation) for source
`6909566` were verified against the manifest, then extracted under
`node_modules` of a private consumer. Check `showRuntime()` for
that full identity, native or forced relaxed SIMD Wasm. Copy the matching
`examples/array-apps` directory and the comparison scripts below into
the consumer with their relative paths intact. Run ndarx cases there.
Run peer cases from the source checkout with the [comparison dependencies](benchmarking.md#dependency-setup),
the locked `benchmarks/p0` dependencies and the cached Pyodide wheel.
Use the updated `applications.mjs` for `summary32` and the new
`channel-calibration.mjs`. Those two diagnostics postdate the archives.

For each Node version set `RAYON_NUM_THREADS=1` and `NDARX_APP_ROUNDS=512`.
Run each row and mode in a fresh process four times, alternating forward
and reverse order. Clear `NDARX_WASM_TIER`. Set `NDARX_FORCE_WASM` to
`1` for Wasm and `0` otherwise. Use `node benchmarks/p0/<script>.mjs`
with one choice per invocation. The CSV labels identify the script inputs.

| Script | Arguments |
| --- | --- |
| `clean-comparison` | `native-direct`, `wasm-direct`, `js`, `numpy-ts`, `pyodide`, `native`, `wasm` |
| `applications` | `<peer> fit` for native, wasm, native-scoped, ml-matrix, pyodide |
| `applications` | `<peer> signal` for native, wasm, numpy-ts, fft.js, pyodide. Append `reuse` separately for native, wasm and fft.js. |
| `forecast-comparison` | native, wasm, ml-matrix, pyodide, native-guard, wasm-guard, native-reuse, wasm-reuse |
| `applications` | `<peer> summary` for fused on both tiers, native, native-scoped, wasm, numpy-ts, ml-matrix, pyodide, js, stdlib, ndarray, numjs, mathjs. `fused-wasm` is `fused` with Wasm forced. |
| `depth` | `. direct 19200 512` on each tier or `. js 19200 512` |
| `levels-comparison` | native, wasm, native-scoped, wasm-scoped, js, js-scaled, numpy-ts, ml-matrix, pyodide, pyodide-scaled. Repeat native, wasm, js and js-scaled with `NDARX_LEVEL_WARMUP=4096` for `levels-warm`. |
| `applications` | `<peer> summary32` for native, wasm, native-wide, wasm-wide, tfjs, js, pyodide, numpy-ts. Check `offset` separately from `pass`. |
| `channel-calibration` | native, wasm, js, numpy-ts, pyodide. For the beta use the original harness or select `<tier> . packed` with the newer harness, which also checks for saturation. |

The CSV contains 648 processes in the seven established jobs, 96 in the
matched Float32 projection, 60 in calibration, 48 extra RMS warmup
controls and 72 in the [scope pilot](#native-forecast-scope-pilot).
Each process uses 32 warmups and 512 timed requests unless noted.
Calibration uses 128 timed requests. The scripts time conversion through
result delivery. Setup and reference checks are outside timing. Peak RSS
includes the runtime, fixtures, collection and validation. CSV errors
are blank where the harness only asserts a tolerance or checks exact
counts. These are local diagnostics with uncontrolled background load.
For example, Node 24 Wasm forecast p95 ranged from 436 to 837 µs.
Do not infer a public speed claim, cold start, retention or a win from
a small timing difference.

Once per Node version run `applications.mjs tfjs summary` (expected
exit 1 for the strict Float64 test), `applications.mjs numpy-ts fit`
(256-row probe), `applications.mjs wasm mixed` with and without `reuse`,
and `workflow-accuracy.mjs` for native, wasm, ml-matrix and pyodide.
For the separate collection check use `node --expose-gc` on
`forecast-comparison.mjs` for native and wasm.

Pinned versions were numpy-ts 1.8.0, ml-matrix 6.15.1, fft.js 4.0.4,
ndarray 1.1.1 with ndarray-gemm 1.0.0, @stdlib/blas-ext-base-dsum 0.3.1,
Pyodide 314.0.8 with NumPy 2.4.6, NumJS 0.16.1 via the numeric adapter,
math.js 15.2.0 and TensorFlow.js 4.22.0 on the JS CPU backend.
