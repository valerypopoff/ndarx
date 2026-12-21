# Node application comparison

## Current workflow assessment

The strongest case for ndarx is a Node service that keeps Float64 data
in typed arrays and repeatedly cleans, fits, predicts or filters it.
Wasm was the best ndarx tier for complete forecasts. Native was best
for notch filtering. For short fixed calculations, specialized JavaScript
still leads. The [next priorities](#priorities) target common operations
where users currently write loops or need to know a special fast path.

Windows x64, Node 22.22.3 and 24.15.0, local development build.
Each cell gives **median µs / p95 µs / peak process MiB**. Lower is
better. Each metric is the median of four fresh processes, rounded half up, with alternating
peer order, one Rayon thread, 32 warmups and 512 timed jobs. All 52
combinations per runtime passed their ordinary fixtures, 416 processes
in total. [Process measurements](perf-artifacts/workflows-windows.csv)
include the separate extreme-value verdicts for vibration levels.
The TensorFlow.js precision check and small numpy-ts fit are separate.

Jobs include input conversion and result export. Loading, one-time setup
and reference checks are outside timing. Reuse modes have different
ownership or return contracts. Peak RSS includes startup, fixtures,
validation and GC. It cannot establish retention. These are warm local
measurements. Treat small differences as ties. For example, the four
Node 24 Wasm forecast medians spanned 216–244 µs and p95 spanned
419–615 µs. No cold-start or cross-platform conclusions follow.

| Workflow | Implementation | Node 22 | Node 24 |
| --- | --- | ---: | ---: |
| Clean | native-direct | 77/134/71 | 75/111/62 |
| Clean | wasm-direct | 77/144/71 | 76/145/63 |
| Clean | js | 104/154/76 | 101/138/110 |
| Clean | numpy-ts | 161/261/96 | 163/224/127 |
| Clean | pyodide | 164/308/211 | 166/364/191 |
| Clean | native | 203/314/127 | 194/287/157 |
| Clean | wasm | 207/330/67 | 250/445/92 |
| Fit | native | 174/288/116 | 170/250/122 |
| Fit | wasm | 116/231/60 | 100/200/61 |
| Fit | ml-matrix | 1070/1634/86 | 1089/1822/212 |
| Fit | pyodide | 112/236/188 | 119/265/176 |
| Fit | native-scoped | 143/225/74 | 134/230/69 |
| Filter | native | 41/62/58 | 42/82/63 |
| Filter | wasm | 90/173/59 | 78/176/63 |
| Filter | numpy-ts | 64/90/85 | 60/105/88 |
| Filter | fft.js | 58/81/53 | 55/72/58 |
| Filter | pyodide | 98/224/188 | 86/197/177 |
| Filter, reuse | native | 36/55/51 | 36/65/55 |
| Filter, reuse | wasm | 43/56/53 | 41/92/57 |
| Filter, reuse | fft.js | 43/66/44 | 41/59/49 |
| Forecast | native | 357/690/116 | 324/516/120 |
| Forecast | wasm | 248/485/71 | 228/498/72 |
| Forecast | ml-matrix | 848/1416/91 | 825/1240/146 |
| Forecast | pyodide | 557/853/180 | 564/841/174 |
| Forecast | native-reuse | 341/552/123 | 337/544/120 |
| Forecast | wasm-reuse | 233/413/71 | 211/436/72 |
| Forecast | native-diagnostics | 346/516/115 | 340/517/136 |
| Forecast | wasm-diagnostics | 246/451/71 | 225/433/71 |
| Summary | fused | 19/27/48 | 19/36/52 |
| Summary | native | 115/172/137 | 111/165/141 |
| Summary | wasm | 81/186/83 | 72/187/81 |
| Summary | numpy-ts | 146/240/104 | 148/270/121 |
| Summary | ml-matrix | 240/373/60 | 360/743/113 |
| Summary | pyodide | 148/224/187 | 145/216/173 |
| Summary | js | 17/19/42 | 17/37/46 |
| Summary | stdlib | 21/23/45 | 19/35/49 |
| Summary | ndarray | 230/327/44 | 234/322/48 |
| Summary | numjs | 229/478/99 | 227/427/105 |
| Summary | mathjs | 1628/2558/189 | 1555/2395/219 |
| Summary | native-scoped | 75/122/74 | 72/122/96 |
| Depth | native | 136/201/56 | 141/224/60 |
| Depth | wasm | 139/211/58 | 144/239/62 |
| Depth | js | 111/153/77 | 113/161/111 |
| Levels | native | 36/48/50 | 35/61/53 |
| Levels | wasm | 35/61/50 | 31/79/55 |
| Levels | js | 3/4/41 | 3/22/45 |
| Levels | js-scaled | 18/21/41 | 17/19/45 |
| Levels | numpy-ts | 25/37/63 | 21/37/72 |
| Levels | ml-matrix | 113/213/58 | 153/391/78 |
| Levels | pyodide | 62/114/179 | 63/117/172 |
| Levels | pyodide-scaled | 155/209/179 | 158/220/172 |
| Levels | js-guarded | 10/19/41 | 17/19/46 |

### What to use

- **Cleaning.** `filterFiniteFloat64` leads for a flat owned vector
  of finite readings. The same JS helper runs on both tiers. The
  general scoped mask chain costs 2.6–3.3× as much on Node 24 and
  is useful when other operations need the mask. All paths preserve
  order and signed zero on alternating 4,096 × 8 packets.
- **Fit and forecast.** Wasm fit is close to Pyodide at about a third
  of its peak RSS. Scoping native fit on Node 24 cut peak RSS from
  122 to 69 MiB. The complete [forecast](#historical-preparation-controls)
  cleans, centers, fits, predicts and scores. Wasm returned a reusable
  model in 228 µs against 564 µs for Pyodide and 825 µs for ml-matrix
  returning flat results. The ndarx `-reuse` controls omit the model.
  `-diagnostics` includes the model and checks its conditioning report.
  The Node 24 Wasm medians with and without it were within 3 µs.
- **Filter.** Native led on median with fresh and reused outputs.
  fft.js used less memory and had lower Node 24 p95. Wasm fresh
  outputs trailed fft.js and numpy-ts. Reuse matched fft.js median
  on Node 24 with p95 of 92 versus 59 µs. In a separate single-process
  check alternating fit, filtering and summary with failed imports,
  Node 24 Wasm filtering improved from 89/201 to 45/79 µs with reuse.
  All retained outputs and recovery checks passed.
- **Summary.** The table predates [automatic 4x2 composition](benchmarking.md#automatic-sensor-projection). The fused helper accepts arbitrary weights. It is close
  to fixed-weight JS and stdlib-assisted JS. Using a native scope
  reduced Node 24 median from 111 to 72 µs, still 3.8× the fused 19 µs.
  stdlib supplies strided sums. ndarray, NumJS and math.js use JS
  centering and reduction. See [other widths](#native-projection-sums)
  before extrapolating.
- **Depth.** The [Float32 selector](benchmarking.md#fused-float32-row-selection)
  trails fixed JS by 22–29% on median, down from a roughly fivefold gap.
  Both tiers use less peak RSS. The largest remaining difference is
  Node 24 p95 at 224–239 µs versus 161 µs.
- **Levels.** These results use the scoped path. See the [raw update](benchmarking.md#raw-channel-reductions).
  The [three-axis monitor](../benchmarks/p0/levels-comparison.mjs)
  takes 4,096 interleaved triples and exports three RMS values and
  their Euclidean norm. On Node 24, scaled JS took 17 µs and 45 MiB,
  ndarx Wasm 31 µs and 55 MiB, scaled Pyodide 158 µs and 172 MiB.
  The benchmark alternates nonzero channels and a silent channel.
  Guarded JS rescales the latter frame, making its median sensitive
  to the 50/50 split. Its Node 24 process medians ranged from 9 to
  17 µs. Use always-scaled JS as the more repeatable control.

### Functionality and boundaries

The [supported root](../js/index.ts) now includes `diff`, `cumsum`,
`argsort`, `takeAlongAxis`, `isclose`, `allclose` and axis-aware
Boolean reductions. See the [generated API reference](api-reference.md)
for dtype and layout limits. Model training requires Float64. Installation
is local while publication is deferred.

Other operations found in [numpy-ts](https://www.npmjs.com/package/numpy-ts)
1.8.0 include `sort`, `unique`, `nanmedian`, `nanpercentile`, `convolve`,
`interp` and `linalg.eigh`. These remain outside the supported ndarx root.
Several exist under ndarx experimental. Presence alone says nothing
about precision or large-input cost. For broad ports, compare the
required operations with numpy-ts and NumPy through Pyodide. NumPy
supports [least-squares residuals and cutoff control](https://numpy.org/doc/stable/reference/generated/numpy.linalg.lstsq.html).
ndarx exposes [rank and conditioning](development.md#least-squares-diagnostics)
with a fixed cutoff. [math.js](https://mathjs.org/docs/datatypes/matrices.html)
covers sparse matrices. [TensorFlow.js](https://www.tensorflow.org/js/guide/platform_environment)
offers other backends. These runs do not measure sparse or GPU work.
[fft.js](https://github.com/indutny/fft.js) requires power-of-two lengths.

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

All 320 full-size cleaning, fit, filter, forecast and summary runs passed the 1e-9 absolute tolerance
with maximum observed error 3.70e-13 or less. JS summary hybrids share
reference code. The TensorFlow.js CPU Float32 probe reached 2.75e-6
on both runtimes, so it is excluded from Float64 rankings. numpy-ts
passed the two 256-row fit cases on each runtime. No full-size
numpy-ts regression timing is inferred.

The 72 levels runs passed the ordinary 1e-12 relative check. Three
additional frames outside timing tested simultaneous 1e200 and 1e-200
channels, the smallest subnormal and the largest finite Float64. ndarx,
scaled JS, guarded JS and scaled NumPy through Pyodide passed all three.
Direct square-then-mean implementations in JS, numpy-ts, ml-matrix and
Pyodide missed all three. The result applies to the tested formulas only.

Separate 1,024-job forecast runs with and without diagnostics sampled
memory after forced collection. Across checkpoints 128–896, external
and ArrayBuffer byte counts each varied by at most 7 KiB on both
backends and Node versions. This short control cannot rule out leaks.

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

Both Node versions gave identical probe results. At separation 2⁻³⁶ the
noisy coefficient errors exceeded 29,000 across all three implementations.
Small in-sample prediction error can hide unstable coefficients. There
is no consistent solver winner here. Test out-of-distribution predictions
before using the coefficients where the predictors vary independently.

## What each job proves

- **Depth** takes 19,200 interleaved Float32 pixels and returns a depth
  map and a compact XYZ cloud. All 24 processes matched both reference
  arrays exactly on every frame. The JS control assumes a valid shape
  and fixed thresholds. ndarx also validates arguments. JS runs without
  loading ndarx.
- **Fit** trains on 4,096 rows with four predictors including an intercept,
  then predicts 128 independent rows. Alternating full rank and duplicate
  columns tests minimum-norm behavior because the prediction columns vary
  independently. ml-matrix uses its SVD solve. NumPy uses least squares.
  The numpy-ts two-case probe was stopped after 94 CPU seconds at full size.
  Both 256-row cases passed. No comparable latency or memory claim follows.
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
and older bindings retain the composed path. Native also fuses fresh
outputs. Wasm keeps its previous fresh-output path because a fused version
allocating one new JS array per call raised Node 24 peak RSS from about
72 to 126 MiB. Select reuse explicitly for sustained Wasm filtering.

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

The previous cycle delivered forecast diagnostics, Boolean reductions,
missing-data statistics, Float32 selection and stable norms. Prioritize
the following by measured user cost, reuse across workflows and effort.
These are proposals.

| Order | Change | Evidence and acceptance check |
| --- | --- | --- |
| 1 | Automatic composition (4×2 implemented) | Scoped fit and summary recipes are in the getting started guide. [Paired trials](benchmarking.md#automatic-sensor-projection) cut scoped summary time roughly in half. Require application evidence before extending to other shapes. |
| 2 | Forecast safeguards (implemented) | [Opt-in warnings](#forecast-safeguards) cover rank and conditioning without changing predictions. Evaluate configurable solver cutoffs separately. |
| 3 | Close frequent porting gaps (small to medium) | [isclose/allclose](benchmarking.md#close-comparisons) are available for comparing predictions. [diff/cumsum](benchmarking.md#interval-energy-costs) cover time series. [Stable argsort and aligned gathers](benchmarking.md#alert-ranking) now rank alerts with ties and missing scores. |
| 4 | [Raw channel reductions](benchmarking.md#raw-channel-reductions) implemented | RMS approached scaled JS. Track Node 24 sustained latency and Wasm Float32 sensor spread separately. |
| 5 | [Fresh Wasm filter copies](benchmarking.md#wasm-filter-copies) reduced | Gain application and inverse reconstruction borrow ordinary inputs. Fresh outputs still trail fft.js. Use a destination for streaming when ownership permits. |

Defer further depth-specific tuning and new solver families until a
second application demonstrates demand. The [Linux and Apple Silicon
comparisons](benchmarking.md#channel-and-filter-platform-checks) confirm
the raw channel gains. Wasm filter latency varied across independent
processes, especially on Apple Silicon with Node 22.

## Reproduction

Use a built checkout with the P0 and benchmarks dependencies and cached
Pyodide wheel. Run each Node version four times, reversing peer order
on alternate passes. Set one Rayon thread and 512 measured jobs.
The commands below show one forward pass. Repeat the accuracy,
TensorFlow.js and small numpy-ts fit probes only once per Node version. Run the preparation controls
and supplemental peers as separate groups. Add `--expose-gc` before
the forecast script for the separate memory check.

```powershell
$env:RAYON_NUM_THREADS = '1'
$env:NDARX_APP_ROUNDS = '512'
$savedTier = $env:NDARX_FORCE_WASM
node benchmarks/p0/depth.mjs . js 19200 512
foreach ($flag in '0','1') {
  $env:NDARX_FORCE_WASM = $flag
  node benchmarks/p0/depth.mjs . direct 19200 512
}
$env:NDARX_FORCE_WASM = $savedTier
node benchmarks/p0/applications.mjs all
foreach ($peer in 'native','wasm','js','js-scaled','js-guarded',
  'numpy-ts','ml-matrix','pyodide','pyodide-scaled') {
  node benchmarks/p0/levels-comparison.mjs $peer
}
foreach ($task in 'fit','summary') {
  node benchmarks/p0/applications.mjs native-scoped $task
}
foreach ($peer in 'native-diagnostics','wasm-diagnostics') {
  node benchmarks/p0/forecast-comparison.mjs $peer
}
# Supplemental mixed-job checks, once per runtime
node benchmarks/p0/applications.mjs wasm mixed
node benchmarks/p0/applications.mjs wasm mixed reuse
foreach ($peer in 'native-direct','wasm-direct','js','numpy-ts','pyodide','native','wasm') {
  node benchmarks/p0/clean-comparison.mjs $peer
}
foreach ($peer in 'native','wasm','ml-matrix','pyodide') {
  node benchmarks/p0/workflow-accuracy.mjs $peer
}
foreach ($peer in 'native','wasm','fft.js') {
  node benchmarks/p0/applications.mjs $peer signal reuse
}
foreach ($peer in 'native','wasm','ml-matrix','pyodide',
  'native-reuse','wasm-reuse') {
  node benchmarks/p0/forecast-comparison.mjs $peer
}
foreach ($peer in 'numjs','mathjs') {
  node benchmarks/p0/applications.mjs $peer summary
}
```

Use `all reverse` for the reverse sweep. Run `node benchmarks/p0/applications.mjs tfjs summary`
separately to check the strict Float64 limit. Expect a nonzero exit on
the tested CPU backend. Supplemental versions were NumJS 0.16.1 via
the numeric adapter, math.js 15.2.0 and TensorFlow.js 4.22.0.

The [harness](../benchmarks/p0/applications.mjs) also accepts a peer and
job individually. The optional `full` flag in `numpy-ts fit full`
selects the slow 4,096-row probe. The comparison used numpy-ts 1.8.0,
ml-matrix 6.15.1, fft.js 4.0.4, ndarray 1.1.1 with ndarray-gemm 1.0.0,
@stdlib/blas-ext-base-dsum 0.3.1 and Pyodide 314.0.8 with NumPy 2.4.6.
