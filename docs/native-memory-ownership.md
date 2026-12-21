# Native copy lifetimes and the RSS limits

Use [worker validation](worker-validation.md) for current algorithms and
commands. This file records experiments on specific revisions. Read each
result with its platform, Node version, input shape and memory schedule.

| Investigation | Measurements |
| --- | --- |
| Current Linux worker | [Numerical stages](#numerical-stages-under-load), [handoff](#snapshot-and-handoff-costs), [contention](#worker-time-under-contention), [mixed load](#mixed-summaries-under-load), [wide latency](#tail-latency-of-wide-summaries), [cleanup](#cleanup-between-wide-projections) |
| Summary projection | [Row blocks](#blocked-native-summaries), [staged scores](#staged-score-imports), [wide products](#wide-native-summaries), [short tails](#short-final-projection-blocks) |
| Precision and platform | [Float32](#narrow-float32-summaries), [Float64 imports](#float64-input-imports), [Linux and macOS](#wide-summaries-on-linux-and-macos) |
| Normalization | [Private kernel](#single-pass-normalization-prototype), [worker comparison](#persistent-worker-normalization), [streamed rows](#normalizing-streamed-rows) |
| Copy lifetimes | [Eager baseline](#eager-baseline), [copy-on-write](#copy-on-write-prototype), [successor](#successor-review), [macOS pages](#macos-page-lifetime-after-copy-on-write) |

## What can be promised

| Property | Enforcing boundary | Verdict |
| --- | --- | --- |
| One logical array or new result fits the current 1 GiB limit | Shape and allocation checks | Enforceable per array. Several legal arrays can exceed this together. |
| Input isolation, independent copies, writes visible through views | Rust ownership and locks | Enforceable. A retained view can keep a much larger parent allocation alive. |
| Count exposed capacity once per backing per Node environment | Native wrapper ledger | Enforceable for registered live storage. This excludes inputs, temporary Rust allocations, allocator retention and other environments. |
| Each of ten samples below 768 MiB and growth from sample 3 to 10 below 128 MiB | [Native release controls](testing.md) after three event-loop turns per batch | Measurable and achievable on individual runs. The current model cannot guarantee the same lifetime schedule on every run. |
| Always keep the whole process under either budget | No process-wide admission or reclamation deadline | Impossible for arbitrary callers under this contract. Even one legal request can exceed 768 MiB. |

The separate worker soak samples process RSS against 1 GiB and checks
warm growth. Sampling can miss peaks between observations. A bounded
worker queue limits requests in flight, while completed requests may
still have pending native finalizers.

## Write-heavy batches and worker recovery

**Local development check, 16 December 2026.** Windows x64, Node 22.22.3
and 24.15.0. The synchronous stress test and the service example measure
different things. Both used fresh processes without exposed GC. The
numbers below are sampled RSS in MiB.

### Why the synchronous burst grows

Each of four batches imports a 900,000 × 8 Float64 matrix, chains three
copies and writes a different scalar into each owner. The diagnostic
binding recorded 4, 8, 12 and 16 live buffers without intermediate turns.
At the fourth sample those buffers alone held 921,600,000 bytes. The
unchanged read-only control needed just four buffers at that point.

The [additional schedule](testing.md#focused-macos-memory-investigation)
uses the same data, operations and assertions, with one `setImmediate`
between batches. Six pairs ran in fresh processes with concurrent marking
disabled, three per Node version. The middle pair reversed the order.

| Node | Synchronous peak | Yielding peak | After three final turns, both schedules |
| --- | ---: | ---: | ---: |
| 22 | 973.8–973.9 | 534.4–534.5 | 314.7–314.8 |
| 24 | 980.7–981.2 | 541.4–541.7 | 321.6–322.1 |

Yielding left 4, 8, 8 and 8 live buffers in these runs. Both schedules
ended with four. The original synchronous case still crosses 768 MiB.
Never assume a finalizer deadline or count the yielding schedule as
passing the synchronous test.

### Persistent preprocessing worker

The [worker example](../examples/batch-preprocessing/README.md) uses
global statistics and a **4 MiB** temporary payload target for each native
full-output projection block. It yields between blocks and reuses the
private transferred input for equal-width output. The original comparison
kept whole-matrix summaries. The later [summary change](#blocked-native-summaries)
uses the same public array API.

#### Full-output comparison

The comparison used the ordinary optimized binding
and three fresh processes per implementation per configuration. Each
process ran ten million-row 8 × 8 projections on one worker, queuing the
fifth behind a deliberately overflowing request. Every rejection left
the worker available. The caller's input stayed unchanged. All ten output
hashes in every process matched the previous implementation for that
Node version and precision. A 10 ms sampler and job boundaries recorded
peak RSS. The last sample followed three event-loop turns before close.

| Node and precision | Previous peak | 4 MiB blocks, peak | Previous last sample | 4 MiB blocks, last sample |
| --- | ---: | ---: | ---: | ---: |
| 22 Float64 | 735.5 | 520.5–546.6 | 246.9–247.5 | 319.1–319.4 |
| 24 Float64 | 747.0–807.1 | 503.6–611.9 | 380.9–381.4 | 328.7–331.0 |
| 22 Float32 | 491.8–492.3 | 366.4–390.5 | 216.8–217.7 | 239.6–240.0 |
| 24 Float32 | 532.8–533.1 | 430.6–434.3 | 197.8–198.4 | 219.3–221.1 |

Sampled peaks fell in all four cases. After the final turns the process
still held about 72 MiB more on Node 22 Float64 and 21–23 MiB more on
both Float32 configurations. Only Node 24 Float64 finished lower. These
results support a peak reduction on this fixture. They do not establish
lower steady-state memory, faster execution or a universal safe batch size.

#### Why the first block size was rejected

The first design targeted 16 MiB per block. The original 100-job schedule
passed, including Node 24 Float64 with 111.5 MiB growth. Extending that
case to 300 jobs revealed a failure. Each individual window passed, but
RSS rose from 262.1 MiB at job 20 to 398.3 MiB at job 300. Keep that
failure in `long-soak.json`. The following exploratory runs used the same
inputs and one worker per run, with no forced GC or restarts.

| Node 24 Float64, 300 jobs | Peak | Job 300 | Growth since job 20 |
| --- | ---: | ---: | ---: |
| Previous worker | 802.6 | 359.6 | −16.5 |
| 16 MiB | 550.6 | 398.3 | **136.2** |
| 40 MiB | 558.9 | 422.6 | 45.1 |
| 4 MiB | 531.9 | 385.6 | 35.5 |

Of the blocked variants, 4 MiB had the lowest peak and last sample on
this workload. That is a local implementation choice. RSS alone cannot
distinguish pool reuse, runtime collection and allocator retention.

#### Mixed workloads

The original 100-job mixed schedule ran once per configuration. Each run
verified 176,655,360 full values and 1,600 summary values on one worker.
The separate `--extended` runs used one worker for 300 jobs each. Both
checks enforce a 1 GiB sampled peak and less than 128 MiB growth from job
20 to the last job. The extended check also repeats the original growth
test within each of three windows. All twelve windows passed. The largest
window growth was 34.0 MiB. There was no forced collection or worker restart.

| Node and precision | 100 peak | Job 100 | Growth | 300 peak | Job 300 | Growth |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 22 Float64 | 495.8 | 369.9 | 29.8 | 488.9 | 373.2 | 30.9 |
| 24 Float64 | 520.9 | 374.4 | 24.3 | 519.5 | 391.8 | 41.2 |
| 22 Float32 | 359.7 | 254.7 | 16.2 | 386.1 | 274.1 | 35.4 |
| 24 Float32 | 364.9 | 265.8 | 15.5 | 399.8 | 290.1 | 39.8 |

Private local logs, the previous example, comparison runner and replay
checks are in `target/burst-local-1216/`. The initial 16 MiB reports are
in that directory and the final checks are under `final/`. Run
`node target/burst-local-1216/check-final.mjs --full` to replay the
final growth, counts and output digests with those local files present.
These findings apply only to this development checkout.

## In-place row normalization

**Windows x64 development checkout, 16 December 2026.** The supported
`subtract(x, means)` and `divide(centered, scales)` read their inputs
directly and each produce an independent result. With 100,000 rows and
eight columns, each result holds 6,400,000 bytes for Float64 or 3,200,000
for Float32. Reusing pooled storage can hide this payload from an allocator
trace. A slice retains the owner even when it selects very few rows.

The experimental in-place pair used to snapshot the entire backing
matrix twice, even for four selected rows. The [core path](../crates/core/src/ufunc.rs)
now reads a separate vector while updating a writable matrix under ordered
locks. Both operands must have the same floating dtype and dense columns.
Offset, stepped and reversed rows work when their spans do not overlap.
Aliases and overlapping rows keep the snapshot path. Writing a shared
copy may still detach the whole allocation before the first store.

The [allocation test](../crates/core/tests/preallocated_allocations.rs)
counts bytes requested on the calling thread for both in-place operations
together. For a private 100,000 × 8 owner, the old requests were 12,800,304
bytes for Float64 and 6,400,232 for Float32. The new pair requested 96
bytes for broadcast metadata in each case. This held for four contiguous
rows, ten stepped rows, ten reversed rows and a 99,950-row offset slice.
The test also checks values against fresh results and untouched gaps.

### Installed process memory

The [probe](../tests/support/normalization-memory.mjs) uses
`ndarx/experimental` for both modes. It imports a private matrix, computes
global column statistics, normalizes all rows or skips four at each end,
projects to two scores and exports a typed copy. Float32 statistics use
a contiguous transpose. Each process checks the input digest, slice
boundaries and every projected score against an analytical reference.
Within each Node version, backend, precision and layout, input and output
digests matched across builds and modes in 192 processes.

These are median process high-water marks through export in MiB, three
fresh native processes per case with ordinary GC, one million rows and
eight columns. Each cell gives **whole / sliced**. The first four columns
of measurements use in-place arithmetic. The last uses separate results
on the final build. The supported entry already has typed transfers.

| Node and dtype | Original | Core change | + typed import | + typed export | Final fresh results |
| --- | ---: | ---: | ---: | ---: | ---: |
| 22.22.3 Float32 | 446.1 / 446.0 | 446.1 / 446.1 | 272.3 / 255.6 | 170.6 / 170.7 | 216.8 / 216.8 |
| 24.15.0 Float32 | 538.4 / 538.6 | 538.3 / 553.7 | 264.3 / 263.6 | 176.6 / 176.2 | 222.7 / 222.9 |
| 22.22.3 Float64 | 301.3 / 301.3 | 301.2 / 301.3 | already typed | 231.6 / 231.7 | 323.7 / 323.6 |
| 24.15.0 Float64 | 308.5 / 308.6 | 307.8 / 309.1 | already typed | 236.1 / 236.3 | 328.1 / 327.9 |

Removing snapshots alone gave no consistent change in process peak.
The largest reductions came from avoiding JS number arrays on exact
Float32 import and on Float32 and Float64 export. The three updated
installs used the same native binary. Forced Wasm used relaxed SIMD with
100,000 rows and one process per case. Treat those runs as correctness
checks. This experiment establishes neither service capacity nor speed.

After building the adapters and JS, use an unused destination and run
each case in a fresh process. Set the benchmark thread limits to one.
Select `float32` or `float64`, `fresh` or `inplace`, and `whole` or
`slice`. For Wasm set `NDARX_FORCE_WASM=1` and pass `wasm` last.

```sh
node examples/preview-consumer/prepare-local.mjs --pack --destination target/normalization
node tests/support/normalization-memory.mjs target/normalization/consumer float32 inplace whole native
node tests/support/normalization-memory.mjs target/normalization/consumer float32 fresh whole native
```

Local receipts and observations are under `target/normalize-1216/`.
The original consumer is under `target/useful-1216/service/`. The core,
import and export installs are in `install/`, `typed/` and `exports/`
respectively. The commands above reproduce the current checkout only.

## Single-pass normalization prototype

**Local diagnostic builds, Windows x64, 16 December 2026.** The
[prototype](../crates/core/src/normalization.rs) computes
`(matrix - means) / scales` into one independent C-order result. The two
vectors supply one value per column. Subtraction rounds in the input
precision before division. For example, Float32 rounds `16777216 - (-1)`
to 16777216. Division by 5 then gives 3355443.25. Delaying rounding
until after division gives 3355443.5.

The kernel reads each distinct storage owner under one lock in storage
identity order. Views keep their own offsets and byte strides, even if
both vectors reference the matrix. No column statistics are computed
inside this operation. It follows floating-point division rules for zero
and non-finite scales. The applications still validate their own scales.

In the allocation test a 300,000 × 8 offset slice requested 9,600,088
bytes for Float32 and 19,200,088 for Float64. Both include 88 bytes
beyond the result payload on this machine. Both results exceed the
8 MiB pool limit. A four-row view of the same owner requested less than
4 KiB. Denying the result allocation returned an error and a retry on
the same inputs succeeded.

### Comparison with separate and in-place operations

The [comparison runner](../tests/support/compare-normalization-memory.mjs)
rotates the three modes in separate processes on the same diagnostic
build. The table shows median native peak RSS in MiB through projection
and export for three runs per mode. Each cell gives **whole / sliced**
for one million rows × eight columns or the same input with four rows
omitted at either end. Statistics always cover the full input.

| Node and dtype | Two fresh results | Single fresh result | In-place |
| --- | ---: | ---: | ---: |
| 22.22.3 Float32 | 218.2 / 218.2 | 187.3 / 187.5 | 171.9 / 172.0 |
| 24.15.0 Float32 | 223.7 / 223.7 | 193.1 / 193.2 | 177.3 / 177.5 |
| 22.22.3 Float64 | 329.8 / 324.7 | 263.8 / 263.8 | 237.8 / 232.8 |
| 24.15.0 Float64 | 329.3 / 330.3 | 268.5 / 268.7 | 237.1 / 237.1 |

The new path saved about one matrix compared with separate operations.
In-place arithmetic still used the least memory and changed its private
input. Fresh modes preserved the complete matrix. The process peak also
includes import and statistics. For example, Node 22's whole Float64
medians already differed by 5 MiB before normalization.

Across 72 native processes and 24 relaxed-SIMD Wasm controls at 100,000
rows, all three modes matched byte for byte on the statistics, normalized
matrix and projected scores within each configuration. The probe checked
148,799,232 scores against the independent reference and performed full
matrix verification after the measured interval. The Wasm controls ran
once per mode. These runs establish neither latency nor a service memory
limit. The [build instructions](development.md#single-pass-normalization-experiment)
keep this experiment separate from the supported API. Local records are
in `target/fused-1216/v22.22.3.json` and `target/fused-1216/v24.15.0.json`.

## Persistent worker normalization

**Windows x64 development checkout, 16 December 2026.** Compare three
disposable native consumers built from the same diagnostic binary. The
baseline worker computed separate subtraction and division results.
The reuse variant divides the new subtraction result in place. The
[single-pass kernel](#single-pass-normalization-prototype) reads the
three operands directly and writes one new result. All variants keep
the original 4 MiB block calculation, including its allowance for two
feature matrices. Increasing the rows per block would change the
comparison. The [preparation script](worker-validation.md#persistent-worker-normalization-comparison)
requires the historical worker and private test copies.

### Mixed requests

Each process runs the existing extended schedule on one worker. Each
300-job run includes 180 full projections and 120 summaries. The
controller checks 529,966,080 full scores and 4,800 summary values
against closed-form references. There are 15 post-drain samples and
a 20 ms RSS sampler. The growth limit is less than 128 MiB from job 20
to job 300 and within each of three 100-job windows. The sampled process
peak must stay below 1 GiB. No run forces garbage collection.

All 12 runs stayed on generation one and passed. The largest growth
within any window was 46.5 MiB. The table gives **peak / job 300 / growth
from job 20** in MiB for one process per configuration.

| Node and dtype | Current | Reuse | Single pass |
| --- | ---: | ---: | ---: |
| 22.22.3 Float32 | 386.1 / 273.6 / +34.6 | 398.4 / 257.0 / −35.0 | 393.8 / 253.3 / −38.2 |
| 24.15.0 Float32 | 398.6 / 287.2 / +39.2 | 416.3 / 267.1 / −33.8 | 408.3 / 265.5 / −36.0 |
| 22.22.3 Float64 | 514.5 / 375.5 / +34.6 | 505.0 / 381.7 / +11.9 | 505.1 / 370.5 / +2.6 |
| 24.15.0 Float64 | 524.1 / 393.7 / +42.3 | 521.5 / 379.6 / +35.9 | 522.5 / 382.0 / +36.6 |

The single-pass worker ended lower in all four cases, but the peak rose
for Float32 and fell for Float64. Starting levels also varied. On Node
22 Float32 the first post-drain reading was 239.1 MiB for the current
worker and 291.5 MiB for the single-pass worker. Negative growth reflects
the endpoints of that run. It cannot establish a lower steady state.

### Large summaries and queued recovery

The mixed schedule's largest summary has 16,384 rows. A separate test
submitted four consecutive million-row 8 × 8 summaries on one worker
before sampling the final point of the summary phase. The table gives
median sampled peak RSS in MiB across three fresh processes per cell.
The order of the three implementations rotated between repeats.

| Node and dtype | Current | Reuse | Single pass |
| --- | ---: | ---: | ---: |
| 22.22.3 Float32 | 490.0 | 428.6 | 426.4 |
| 24.15.0 Float32 | 496.3 | 436.3 | 435.5 |
| 22.22.3 Float64 | 733.4 | 611.4 | 611.5 |
| 24.15.0 Float64 | 740.4 | 619.0 | 618.7 |

Each of the 36 workers then rejected a constant-column summary and a
full projection that overflowed on the final row. All 72 requests queued
behind those failures succeeded on the same generation. Caller inputs
remained intact. Across five successful summaries and three successful
full requests per worker, all values passed the analytical check and
output digests matched within each Node version and precision. All 44
client tests also passed on each of the six Node and implementation pairs.

**Decision.** Keep the public surface and worker unchanged. Both variants
saved about 60–64 MiB for Float32 summaries and 121–122 MiB for Float64.
Their median peaks were within 2.2 MiB of one another. The experiment
supports reducing live matrices for large summaries. It gives no clear
memory reason to expose a dedicated fused operation. These are local
native measurements with diagnostic builds. Latency and sustained capacity
remain open. Raw reports are under `target/worker-normalization-1216/`.

## Blocked native summaries

**Windows x64, 16 December 2026.** The [worker](../examples/batch-preprocessing/compute.mjs)
now uses the existing public API to project large native summaries in
4 MiB blocks when the output width fits the input width. It computes
column statistics once and writes the scores into the worker's private
snapshot. The first version imported all scores together. The
[current worker](#staged-score-imports) can import groups of columns.
Float64 retains row-major
order. Float32 writes each column contiguously for the same fast-axis
reductions as the previous transpose copy. The caller receives four
vectors. The native score import and the snapshot both occupy memory.
At the time of this comparison small jobs, wider summaries and Wasm
kept whole-matrix projection. See the later [wide summary comparison](#wide-native-summaries).

### Repeated million-row summaries

Both workers used the same ordinary native and JS packages. Only the
worker computation differed. Each process used one worker with ordinary
GC, eight features and eight outputs. RSS measurements include typed
exports, assembly and reimport. The table gives **previous / blocked**
in MiB. Four-job figures are medians across three fresh processes per
implementation. The separate twenty-job run used one process per case.
The last reading follows the queue draining and one event-loop turn.

| Node and dtype | Four-job peak | After four | Twenty-job peak | After twenty |
| --- | ---: | ---: | ---: | ---: |
| 22.22.3 Float32 | 489.9 / 313.7 | 442.0 / 236.6 | 490.6 / 335.8 | 454.3 / 245.8 |
| 24.15.0 Float32 | 497.3 / 336.0 | 454.7 / 248.8 | 619.6 / 338.2 | 460.6 / 255.9 |
| 22.22.3 Float64 | 733.3 / 508.7 | 654.6 / 354.3 | 733.1 / 538.0 | 663.4 / 367.2 |
| 24.15.0 Float64 | 741.1 / 533.0 | 668.1 / 366.2 | 740.7 / 547.6 | 673.0 / 383.0 |

All 32 processes passed the analytical checks. Full and summary digests
matched the previous implementation for each Node version and precision.
All 64 deliberate failures left the same worker available for queued
work. Peak and post-drain RSS fell in each configuration. These are
sampled local results. The extra transfers inside the worker and event-loop
turns may affect latency. No speed or general memory limit follows.

All 44 batch client tests passed on both Node majors with native and
forced Wasm. The separate native 100-job mixed checks on the fresh
installation passed on one generation in all four configurations.
Their sampled peaks ranged from 356.2 to 500.8 MiB and their largest
job-20 to job-100 increase was 22.6 MiB. Those schedules exercise full
jobs and small or wide summaries. Use the million-row checks above
for the new summary path.

The [reproduction steps](development.md#batch-memory-and-recovery) use the
ordinary consumer. Local records are in `target/summary-1216/`, with the
previous worker under `target/normalize-1216/exports/consumer/`.

### Choosing when to stage summary scores

The [follow-up measurement](benchmarking.md#summary-block-activation)
keeps 4 MiB blocks for large jobs. It counts the typed score export only
when the worker actually stages scores. Previously even a single row past
the full-output cutoff caused every score to leave ndarx and come back
for the four reductions. See the [row formulas](development.md#batch-memory-and-recovery).
This changes the decision to block a native summary. It adds no buffers
or persistent worker state.

**Why not double the threshold?** On Node 22.22.3 with eight inputs and
eight outputs, projecting a whole matrix at the former 8 MiB estimate
looked favorable after four jobs. Twenty jobs reversed that result.
Each cell is the median process high-water RSS in MiB of three launches
with ordinary GC, measured before failure injection. Both versions used
the same installed binaries. The whole-matrix control disabled blocking
only for summaries. A third variant gave Node a turn after projection.

| Precision | Jobs | 4 MiB blocks | Whole | Whole with a turn |
| --- | ---: | ---: | ---: | ---: |
| Float64 | 4 | 129.8 | 112.7 | — |
| Float32 | 4 | 143.3 | 124.7 | — |
| Float64 | 20 | 156.6 | 196.8 | 214.9 |
| Float32 | 20 | 177.4 | 222.7 | 227.0 |

The extra turn did not solve the repeated-job peak. The selected rule
keeps these workloads blocked. At eight outputs it permits a whole
projection through roughly 5.33 MiB by the old estimate. At two outputs
it stops near 4.44 MiB because a smaller score matrix saves fewer bytes
when its export is avoided. The 4 MiB projection target excludes imports,
statistics, layout copies and delayed cleanup. Measure the entire process
to evaluate memory changes.

#### Installed switch checks

On Windows x64, the [same two installations](benchmarking.md#summary-block-activation)
ran the [recovery workload](development.md#batch-memory-and-recovery) on
Node 22.22.3 and 24.15.0 with ordinary GC. Peak here means the process
high-water RSS through the summary phase, including startup and fixture
creation. Drained RSS follows the last summary and one event-loop turn.
Both precede the two deliberate failures and the full-output checks.
All 240 launches preserved the inputs and matching result hashes, rejected
both invalid jobs and recovered on generation one.

For eight features, two or eight outputs and both precisions, compare
three fresh processes per side in previous, new, new, previous, previous,
new order. Take the median for each metric. After four jobs, both median
peak and drained RSS fell in all 16 comparisons that changed paths (first
four-row cycle above the old cutoff and last cycle at or below the new
one). Peak reductions ranged from 3.0 to 15.9 MiB. One cycle above the
new cutoff both workers still blocked, with lower peaks in three of eight.

After twenty jobs at the last whole cycle, seven of eight median peaks
fell. Node 22 Float32 with eight outputs rose from 147.8 to 150.7 MiB.
Drained RSS fell in only four of eight. For example, Node 22 Float64 with
eight outputs rose from 121.8 to 141.2 MiB after draining.

**Million-row summaries.** Each cell gives peak / drained RSS in MiB.
The whole control disables summary blocking in the previous worker. The
previous and new workers use the same block size at this scale. The eight-output
check used one process per side with twenty jobs. For two outputs use
the median of three launches per side with four jobs, rotating the start
order across launches.

| Node | Precision | Outputs | Whole control | Previous | New |
| --- | --- | ---: | ---: | ---: | ---: |
| 22 | Float64 | 8 | 733.2 / 661.9 | 569.8 / 385.2 | 565.4 / 386.0 |
| 24 | Float64 | 8 | 739.9 / 671.5 | 578.9 / 386.5 | 570.0 / 390.3 |
| 22 | Float32 | 8 | 489.5 / 448.4 | 355.6 / 263.8 | 354.7 / 256.1 |
| 24 | Float32 | 8 | 496.2 / 453.3 | 389.1 / 276.3 | 370.0 / 270.3 |
| 22 | Float64 | 2 | 595.3 / 564.0 | 421.8 / 327.4 | 467.5 / 316.2 |
| 24 | Float64 | 2 | 602.8 / 580.4 | 465.5 / 338.0 | 436.4 / 299.6 |
| 22 | Float32 | 2 | 413.2 / 356.7 | 357.1 / 256.5 | 358.3 / 257.6 |
| 24 | Float32 | 2 | 420.4 / 366.1 | 347.5 / 265.1 | 349.0 / 272.8 |

The first Node 24 Float32 two-output launch peaked at 461.9 MiB versus
420.8 MiB whole. That prompted the two additional launches for every
two-output case. The medians include the original observations. On Node
22 Float64, the new two-output median peak exceeded the previous one by
45.7 MiB, though it remained below the whole control. These are local
observations, with no guarantee on peak RSS for an individual request.

**Alternating across the cutoff.** Ten cycles used four retained inputs
in sequence, first the last whole four-row pattern and the first blocked
one at eight outputs, then the same pair at two outputs. All 960 requests
matched the timing fixtures' input and result hashes on generation one.
Each cell gives the previous / new median RSS in MiB over three launches
per side. All four final readings fell. The earlier checkpoints and peaks
show why a single drained reading can be misleading.

| Node | Precision | Peak | After job 20 | After job 40 |
| --- | --- | ---: | ---: | ---: |
| 22 | Float64 | 146.9 / 153.2 | 129.9 / 132.7 | 140.2 / 119.0 |
| 24 | Float64 | 159.5 / 158.6 | 139.1 / 147.9 | 153.6 / 128.9 |
| 22 | Float32 | 168.4 / 166.0 | 137.6 / 158.8 | 152.4 / 130.3 |
| 24 | Float32 | 172.8 / 170.3 | 163.2 / 148.8 | 171.5 / 164.1 |

The separate 100-job mixed soak passed on both Node versions and both
precisions with sampled peaks of 380–533 MiB and no replacement worker.
Local records under `target/switch-1216/` include `check-*` for recovery,
`mixed-*.json` for alternating requests and `soak-*.json` for the soak.

### Narrow Float32 summaries

**Windows x64, 16 December 2026.** The [extended and sustained checks](development.md#batch-memory-and-recovery)
used one generated matrix of one million rows, eight features and two
outputs. One caller submitted one job at a time to one native worker.
Both ordinary installs used the same archives, binary and 18 runtime
files. Only the example computation changed among the running modules.
No collection was forced. The high-water RSS includes fixture creation
and excludes the subsequent invalid requests and full responses.

#### Where memory overlapped

Three separate diagnostic processes per Node version and precision
sampled the previous worker at each stage. All six Float32 peaks first
appeared between import and completion of the input statistics. All
six Float64 peaks first appeared by the end of input import. Neither
peak required reaching the first projection block of that job.

The highest Float32 diagnostic run on Node 24 reached 484.9 MiB
during job 11. Job 10 exported its result with 191.6 MiB still
registered to live native arrays and 22.9 MiB in idle pool buffers.
Those counts were unchanged at job 11 entry. Import took live capacity
to 222.1 MiB and the statistics sample showed 252.6 MiB. The number
of finalized wrappers stayed at 820 from job 10 export through job
11's first block. Later in job 11 it reached 977 and the job ended
with 61.3 MiB live. These counters document overlapping lifetimes.
They cannot account for all RSS or predict when Node will finalize
an earlier job's wrappers.

The worker now packs complete columns of the conditioned private
snapshot into a reusable Float32 buffer of up to 4 MiB. Each group
uses the same contiguous axis-1 reductions as a full transpose.
The original input is imported for projection after the final group.
On this fixture the eight-column transpose becomes eight one-column
groups. In three diagnostic runs per Node version the largest sampled
live native capacity fell from 169.3 to 133.6 MiB on Node 22 and from
277.9 to 140.0 MiB on Node 24. Peak idle capacity stayed at 61.3 MiB
on each side. Pool policy and the projection block size are unchanged.

#### Ordinary installations

Five fresh processes per cell each ran twenty summaries. Peak columns
give minimum / median / maximum RSS in MiB. The last column compares
median drained RSS after job 20, previous / new. The two sets ran
separately on a shared host. Float64 retains its original statistics path.

| Node | Precision | Previous peak | New peak | Drained |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 | Float32 | 380.4 / 388.9 / 466.9 | 301.8 / 303.4 / 306.1 | 257.8 / 262.5 |
| 24.15.0 | Float32 | 392.6 / 399.3 / 482.4 | 312.8 / 315.9 / 321.0 | 271.9 / 274.4 |
| 22.22.3 | Float64 | 457.6 / 465.8 / 468.0 | 466.5 / 467.8 / 471.4 | 284.4 / 295.2 |
| 24.15.0 | Float64 | 423.9 / 428.7 / 484.9 | 423.5 / 428.3 / 475.1 | 300.0 / 299.6 |

The separate 100-job Float32 check ran once per side on each Node
version, reversing order on Node 24. Each entry gives previous / new
RSS in MiB. All four processes passed the warm growth and peak checks.

| Node | Peak through job 100 | Drained at job 20 | Drained at job 100 |
| --- | ---: | ---: | ---: |
| 22.22.3 | 467.5 / 317.6 | 272.3 / 270.1 | 261.8 / 272.5 |
| 24.15.0 | 482.0 / 315.3 | 296.3 / 259.6 | 282.4 / 268.1 |

Each ordinary process preserved the caller input and matching summary
and full-response hashes. Both deliberate failures left the same
generation available for queued work. Peak RSS fell for the narrow
Float32 jobs. Final RSS still varied. A separate pilot grouping the
eight-output case ended at 293–297 MiB on Node 22 and 314–320 MiB on
Node 24, above the earlier eight-output checks. Equal and wider outputs
keep the whole statistics input.

#### Smaller inputs and timing

Three fresh processes per side ran twenty Float32 summaries each,
using the same eight inputs and two outputs. Each cell gives median
peak / drained RSS in MiB. The first size still uses the whole transpose.
At the second size the first group holds seven columns and the last one
holds one. Processes ran in previous, new, new, previous, previous, new
order for each configuration.

| Rows | Node 22 previous | Node 22 new | Node 24 previous | Node 24 new |
| ---: | ---: | ---: | ---: | ---: |
| 131,072 | 188.4 / 176.4 | 185.7 / 176.1 | 204.1 / 193.1 | 200.1 / 193.1 |
| 131,076 | 164.8 / 130.8 | 163.4 / 143.6 | 174.0 / 155.7 | 176.4 / 153.9 |
| 262,144 | 284.4 / 182.4 | 205.8 / 152.1 | 236.2 / 193.2 | 254.8 / 167.8 |
| 524,288 | 278.4 / 212.2 | 222.5 / 170.4 | 286.8 / 219.8 | 240.5 / 207.2 |

The first two-group sizes have mixed results. At 262,144 rows the Node
24 median peak rose by 18.6 MiB, with overlapping ranges of 223.9–258.6
and 197.6–256.2 MiB. Drained RSS fell on both Node versions at that size.
Keep the 4 MiB workspace as a temporary allocation target. It does not
guarantee lower RSS on every shape.

The separate [worker timing driver](../benchmarks/summary-worker-timing.mjs)
ran its child workload in the same launch order with one request per
round, three warmups, six measured rounds and seven thread settings at
one. All 432 requests matched the analytical reference and corresponding
hashes. Entries are previous / new milliseconds per request, taking the
median of three process medians. This was a local diagnostic without a
quiet-host control or a formal stability pass.

| Rows | Outputs | Node 22 | Node 24 |
| ---: | ---: | ---: | ---: |
| 131,072 | 2 | 20.49 / 21.67 | 20.78 / 21.26 |
| 131,076 | 2 | 20.59 / 21.67 | 22.10 / 21.26 |
| 1,000,000 | 2 | 216.12 / 199.72 | 200.15 / 189.13 |
| 1,000,000 | 7 | 288.47 / 279.34 | 274.01 / 259.81 |

The previous ordinary consumer is under `target/switch-1216/service/`.
Local records in `target/narrow-1216/` include the new `service/`
receipt, `base-results/` and `candidate-results/`, `long-*.json`,
`threshold-results/`, `diagnostic-results/`, `diag-grouped-results/`
and `warm/`. The diagnostic baseline adds the same phase notifications
to the previous worker. Both diagnostic copies load the same private
binding. Their instrumentation can alter cleanup timing.

### Float64 input imports

**Windows x64, 16 December 2026.** One million rows with eight Float64
features occupy 64,000,000 bytes (61.04 MiB). The caller owns its input
throughout. The controller synchronously clones the requested views and
transfers only those private copies. Neither ownership rule changed.

In one earlier Node 24 trace, the first job finished with 152.5 MiB
still charged to native arrays. RSS rose from 350.5 to 411.6 MiB by
the time the next snapshot arrived. The next whole import raised live
native capacity to 213.5 MiB and process high-water RSS to 473.1 MiB.
No wrapper finalizations occurred between those three samples. Later
in the second job the live count fell. These transitions identify
overlap across jobs. The pool held zero idle bytes at all three samples.

#### What changed

The [worker](../examples/batch-preprocessing/compute.mjs) now packs
complete columns into a reusable row-major buffer for large native
Float64 requests. It computes global statistics with the same axis-0
operations and imports the projection input by row block. The
[activation and ownership rules](development.md#batch-memory-and-recovery)
retain whole imports for small jobs, very tall individual columns, large
statistics vectors, wider summaries and Wasm. The projection block
size, score layout, reduction order and public array API are unchanged.

On the million-row fixture a 16 MiB workspace fits two columns per
group. A pilot with a smaller 8 MiB workspace needed eight groups
and had higher peaks than 16 MiB on both Node versions with both two
and eight outputs. The pilot packed transposed columns. The final
implementation keeps the original row-major axis. A separate trial
also shrank projection blocks to include input import in their budget.
That produced mixed results, so the existing row boundaries remain.

The tradeoff is additional copying. Input values pass through native
imports twice, once for statistics and once for projection, plus the
JavaScript packing pass. Only the current group or row range is needed
for each import. Earlier allocations can outlive their use. A complete
score matrix still exists for global summary reductions.

#### Separate diagnostic runs

One twenty-job trace per version, width and implementation used the
same private binding with ordinary GC. The largest group registered
15.26 MiB, including its small statistic results. The largest projection
input registered 1.60 MiB for two outputs and 1.00 MiB for eight.
The old input and weight import registered 61.04 MiB. The score import
still registered 15.26 or 61.04 MiB respectively. The table gives
previous / new maximum sampled capacities in MiB. Columns can peak at
different times. Thread-local idle capacity is outside the live ledger.

| Node | Outputs | Live at job entry | Live across phases | Idle in pool |
| --- | ---: | ---: | ---: | ---: |
| 22.22.3 | 2 | 152.5 / 62.9 | 217.1 / 87.0 | 13.3 / 13.5 |
| 24.15.0 | 2 | 90.4 / 57.7 | 155.0 / 83.2 | 12.8 / 13.5 |
| 22.22.3 | 8 | 123.1 / 62.1 | 234.2 / 114.1 | 40.1 / 40.0 |
| 24.15.0 | 8 | 128.1 / 62.1 | 192.1 / 118.1 | 40.0 / 40.0 |

#### Repeated jobs in ordinary installs

Both offline installs used the same two tarballs and all 18 runtime
files matched, including the native binary. Only the example computation
changed among the live worker modules. No forced GC, retries or worker
replacement. The following local memory checks ran in separate processes
on a shared machine, with some schedules running concurrently. They
do not establish a process memory ceiling.

Each entry gives previous / new RSS in MiB. The 100-job schedule used
one million rows and two outputs on every request. Peak is process
high-water RSS before injecting failures. The mixed 300-job schedule
queued requests, including 60 million-row full responses. It sampled
RSS every 20 ms and at checkpoints, so short peaks can escape it.
Each schedule ran once per side per runtime, reversing order across
runtimes. Each drained reading follows one event-loop turn.

| Node | Workload | Peak | After job 20 | Final drained |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 | 100 narrow summaries | 466.4 / 352.0 | 283.0 / 247.8 | 293.9 / 249.9 |
| 24.15.0 | 100 narrow summaries | 472.7 / 357.9 | 304.8 / 256.8 | 307.0 / 260.7 |
| 22.22.3 | 300 mixed | 525.6 / 415.8 | 378.8 / 331.2 | 392.1 / 330.6 |
| 24.15.0 | 300 mixed | 541.5 / 424.4 | 386.8 / 333.1 | 402.7 / 336.1 |

All runs passed the existing peak and growth checks. Each mixed run
checked 529,966,080 full values and 4,800 summary values. Each recovery
process rejected a constant column and a final-row overflow and then
delivered queued work on generation one.

The twenty-job checks used three fresh launches per side in previous,
new, new, previous, previous, new order. The table gives previous / new
median high-water RSS through summaries and median RSS after one
event-loop turn, both in MiB. At eight features, 524,284 rows is the last
complete four-row pattern before activation. Both workers still use the
same import path there. The next complete pattern reaches 32 MiB.

| Rows | Outputs | Node 22 peak | Node 22 drained | Node 24 peak | Node 24 drained |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 524,284 | 2 | 349.8 / 341.0 | 258.7 / 268.4 | 360.4 / 362.4 | 277.4 / 251.1 |
| 524,288 | 2 | 354.3 / 327.5 | 257.4 / 236.3 | 373.0 / 336.3 | 268.3 / 236.7 |
| 1,000,000 | 2 | 420.0 / 346.8 | 293.7 / 249.7 | 428.3 / 380.2 | 301.7 / 260.3 |
| 1,000,000 | 8 | 560.0 / 437.8 | 374.7 / 319.1 | 574.2 / 431.3 | 392.4 / 341.5 |

Separately, nine irregular inputs per Node version covered nonzero
view offsets, large offsets with small signals, tiny and large scales,
partial groups, wide full outputs and the single-column size fallback.
The two installations produced identical input, full-result and summary
digests for each case, covering 29,706,030 projected values and eight
summary requests per side per runtime. The [client tests](../examples/batch-preprocessing/client.test.mjs)
also overwrite the caller's input and weights after submitting active
and queued requests, then check the results against an analytical
outlier pattern. The caller's writes remain intact.

#### Latency cost of grouping Float64 inputs

The [timing driver](../benchmarks/summary-worker-timing.mjs) ran its
native child workload separately, using the same launch order as the
twenty-job checks. Each fresh process had three warmups and six rounds
of one request each, with seven thread settings at one. All 432 calls
passed the analytical check and matched input and output hashes for
their case. Each cell gives previous / new end-to-end milliseconds,
using the median of three process medians. These local measurements
include outliers and had no formal stability pass.

| Rows | Outputs | Node 22.22.3 | Node 24.15.0 |
| ---: | ---: | ---: | ---: |
| 524,284 | 2 | 141.91 / 143.93 | 145.27 / 148.32 |
| 524,288 | 2 | 150.08 / 168.06 | 147.54 / 164.70 |
| 1,000,000 | 2 | 289.33 / 323.66 | 272.41 / 311.44 |
| 1,000,000 | 8 | 400.94 / 415.05 | 406.63 / 413.62 |

For the million-row cases, median packing time across the 18 measured
requests per configuration ranged from 24.05 to 27.96 ms. With two
outputs, median import time rose from 21.26 to 35.21 ms on Node 22
and from 19.23 to 32.14 ms on Node 24. Stage medians are independent.
Keep latency alongside the memory results when evaluating further changes.

The previous consumer is under `target/narrow-1216/service/`. Local
records in `target/import-1216/` include the new `service/` receipt,
`trace-*.json`, `compare/`, `threshold-results/`, `long-*.json`,
`mixed-*.json`, `edge-*.json` and the timing reports in `warm/`.

#### Float64 speed recovery

**Windows x64, 16 December 2026.** The original conditioning loop
traversed the entire matrix three times per column with strided reads.
The [worker](../examples/batch-preprocessing/compute.mjs) now prepares
grouped Float64 inputs in 32 KiB ranges of the private snapshot. The
three passes and the arithmetic within each column stay in order.
Only four small vectors carry state across ranges (200 bytes of numeric
storage for eight features). Two- and four-column packing loops write
adjacent values directly. Combining the final pass with packing was
slower in the pilot. The native imports, projection and reductions are
unchanged. See the [implementation rules](development.md#batch-memory-and-recovery).

The timing comparison used three offline installs with matching archives
and 18 identical runtime files. Each cell below shows the original whole
import, the grouped import above, then the optimized grouped import.
For each shape, the three implementations rotated through first, second
and third place in three successive launch groups. The reported time is
the median of three process medians in milliseconds from submission to
validated reply. Each fresh worker took three warmups and six measured
requests. All seven thread settings were one.

| Rows | Outputs | Node 22.22.3 | Node 24.15.0 |
| ---: | ---: | ---: | ---: |
| 524,284 | 2 | 147.65 / 167.97 / 166.99 | 144.94 / 157.84 / 144.65 |
| 524,288 | 2 | 140.77 / 160.41 / 122.66 | 133.38 / 145.44 / 126.60 |
| 1,000,000 | 2 | 340.29 / 357.68 / 273.43 | 267.93 / 305.91 / 256.23 |
| 1,000,000 | 8 | 399.95 / 447.33 / 367.47 | 393.87 / 402.98 / 359.34 |

All 648 requests matched the input and output hashes for their case.
Maximum absolute error against the analytical reference was below
`8e-16`. The six cases using grouped imports had lower medians than both
earlier implementations. The 524,284-row control exercises the unchanged
whole-import path. The [stability check](../benchmarks/workflow-diagnostics.mjs)
classified 23 of 24 sets as noisy, including all eight optimized sets.
Treat the measurements as local observations. On the million-row cases,
median packing time across the 18 measured requests per set fell from
26.71–28.59 ms to 19.30–22.67 ms. Preparing the snapshot took
34.41–38.47 ms on the optimized worker. Both times are inside compute.

An independent [`--float64-imports` run](development.md#batch-memory-and-recovery)
compared the two grouped implementations in the six-launch order used
for the twenty-job checks above. Median latency in milliseconds follows.

| Rows | Outputs | Node 22 before / after | Node 24 before / after |
| ---: | ---: | ---: | ---: |
| 524,284 | 2 | 168.26 / 170.85 | 141.05 / 141.24 |
| 524,288 | 2 | 158.05 / 124.60 | 159.62 / 124.03 |
| 1,000,000 | 2 | 303.66 / 244.75 | 315.11 / 252.28 |
| 1,000,000 | 8 | 445.70 / 381.12 | 412.91 / 357.06 |

All 432 additional requests matched the first comparison's hashes and
passed the analytical check. All optimized timings again classified as
noisy. On each runtime the nine irregular cases above also matched the
original and grouped workers byte for byte, including the caller's
input and the 29,706,030 full output values. The [regression tests](../examples/batch-preprocessing/client.test.mjs)
compare conditioned subviews and their padding against the ordinary
column scan. They also exercise a correction carried across a tile
boundary where resetting it would turn a nonzero origin into zero.
An additional local comparison of 264 generated matrices per runtime
matched the ordinary scan byte for byte across 3,160,811 finite doubles,
covering widths from one to 4,097.

#### Memory after the speed change

Repeating the [ordinary workloads](#repeated-jobs-in-ordinary-installs)
with both grouped workers gave these before / after readings in MiB.
Each long workload ran once per side and runtime on a shared machine.
Memory schedules ran concurrently, separately from timing. The mixed
peak is sampled, while the summary peak is the process high-water mark
before failure injection. Each worker stayed on generation one with
ordinary garbage collection and passed its peak and growth limits.

| Node | Workload | Peak | After job 20 | Final drained |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 | 100 narrow summaries | 352.3 / 349.3 | 246.0 / 255.5 | 237.1 / 251.0 |
| 24.15.0 | 100 narrow summaries | 354.8 / 355.7 | 261.9 / 260.9 | 259.7 / 256.6 |
| 22.22.3 | 300 mixed | 414.2 / 420.7 | 292.8 / 327.3 | 325.4 / 312.5 |
| 24.15.0 | 300 mixed | 424.3 / 422.8 | 324.6 / 340.2 | 342.2 / 315.7 |

Peaks were within 6.5 MiB of the previous grouped worker and at least
100 MiB below the corresponding earlier whole-import measurements.
Final drained RSS varied in both directions. The largest increase was
13.9 MiB for 100 narrow summaries on Node 22. Each mixed schedule
verified 529,966,080 full values and 4,800 summary values.

In the twenty-job ordinary checks, median million-row high-water RSS
for two outputs moved from 354.6 to 348.0 MiB on Node 22 and from
374.7 to 354.5 MiB on Node 24. For eight outputs it moved from 414.3
to 414.4 MiB and from 443.9 to 425.2 MiB respectively. Across 60
recovery processes, including boundary, sustained and diagnostic runs,
all 120 deliberate failures were rejected. All 1,580 summaries and 180
full responses matched their case digests on the original worker
generation.

In separate twenty-job diagnostic runs, native bytes and wrapper
registrations relative to job entry matched at every sampled phase
between the two grouped workers. Each million-row job still used four
statistics groups, then 39 or 62 projection blocks for two or eight
outputs. Median per-job maximum sampled live capacity changed by less
than 0.25 MiB in all four cases. Short peaks varied more. On Node 22
with two outputs, the largest live sample rose from 88.9 to 112.7 MiB
during the second optimized job. The complete score import still
registered 15.26 MiB or 61.04 MiB depending on output width.

Local records are under `target/speed-1216/`. The installed consumer
and receipt are in `service/`, three-way timings in `warm/`, and repeats
in `pair-22/` and `pair-24/`. The `long-*.json`, `mixed-*.json`,
`trace-*.json`, `edge-*.json`, `compare/` and `threshold-results/`
records use the same schedules as the preceding import checks.

### Staged score imports

**Windows x64, 16 December 2026.** An eight-output, million-row
Float64 summary previously imported 61.04 MiB at once, with the
worker's input snapshot still live. Each of the four reductions
then operated on the entire native score matrix. The [worker](../examples/batch-preprocessing/compute.mjs)
now uses four imports of 15.26 MiB on that case. Float32 uses two
imports of 15.26 MiB instead of one of 30.52 MiB. With two outputs,
the scores already fit in one group. Each value still crosses the
native import boundary once. The largest individual import and the
storage held during reduction are the targets here.

The [selection rules](development.md#batch-memory-and-recovery) keep
the complete row order of each reduction. Float64 packs into the
existing input statistics workspace. Its streamed summaries collect
extrema while checking the exported blocks, eliminating two native
passes over the imported scores. The last equal value wins, including
signed zero. Float32 takes subviews of contiguous columns and leaves
all four operations in ndarx. The worker discards its private score
storage once the final native import owns a copy. No buffer belonging
to the caller or needed for a full response is detached.

In exploratory runs, 8 MiB imports were often faster to copy but
increased process peaks on the million-row fixture. The 16 MiB target
also lets Float64 reuse its existing buffer. The first comparison
showed slower Float32 summaries on both runtimes. The final worker
also conditions large Float32 summaries in small tiles, using the same
double-precision sums and corrections as the original column scan.
Timing comparisons include that change. No public API, native package
or pool setting changed.

#### Timing the installed summary worker

The default [timing diagnostic](../benchmarks/summary-worker-timing.mjs)
compared the preceding worker with the final revision. The archives,
18 runtime files and live worker modules other than `compute.mjs` matched.
Each million-row case used eight features, three fresh processes per
side, three warmups and six measured jobs per process. These are median
end-to-end milliseconds across the three process medians. Memory
schedules ran separately.

| Precision | Outputs | Node 22.22.3 before / after | Node 24.15.0 before / after |
| --- | ---: | ---: | ---: |
| Float64 | 8 | 352.62 / 305.52 | 354.82 / 307.86 |
| Float64 | 2 | 248.83 / 234.68 | 240.72 / 233.63 |
| Float32 | 8 | 298.65 / 274.68 | 280.76 / 270.16 |
| Float32 | 2 | 211.63 / 190.18 | 197.58 / 173.12 |

The eight-output Float64 worker spent a median 17.70 / 17.95 ms in
score imports and 18.19 / 18.18 ms packing those scores on Node 22 / 24.
These stage medians cover the 18 measured requests per set. Packing
adds work, while tracking extrema during validation saves two native
reductions. The table measures the complete workflow. It does not
isolate the speed of a single import.

Including the smaller controls, all 4,032 requests preserved the input
and output hashes for each case. Maximum absolute errors against the
four-row analytical pattern were below `8e-16` for Float64 and `7e-7`
for Float32. The smaller controls (16,384 and 16,388 rows in Float64,
32,768 and 32,772 in Float32) moved in both directions by up to
0.35 ms. The stability diagnostic classified 29 of 32 sets as noisy.
The latency improvements are local observations.

#### Checking score import sizes and numerical results

Twenty-job traces used a separate diagnostic binding. With eight
outputs the first grouped import registered exactly 16,000,000 bytes
on both Node versions in both precisions. Later phase deltas include
the previous group's small result vectors (32 bytes for Float64 or
64 for Float32). The original imports registered 64,000,000 and
32,000,000 bytes respectively. The maximum sampled live native
capacity varied. In the Node 24 Float32 trace it rose from 152.6 to
194.7 MiB during projection, before any score import. Per-import
limits do not bound overlapping allocations or the whole process.

Separate checks against the previous ordinary install used offset
views, irregular sizes, partial groups, tiny and large scales, narrow
and wide results, and the complete-column size fallback. Per runtime
and worker, 14 Float64 inputs covered 56,856,583 full scores and 13
summaries. Another 17 Float32 inputs covered 89,891,402 full scores
and 16 summaries. Input, full-output and summary digests matched
between workers. The [worker tests](../examples/batch-preprocessing/client.test.mjs)
also compare both conditioning paths byte for byte, check signed zero
ties and compare partial-group summaries with reductions of the full
scores after a final-row failure.

#### Sustained score memory

Each ordinary install handled 100 consecutive one-million-row summaries
per case with eight features. Peak is the process high-water RSS before
failure injection. Drained RSS follows job 100 and one event-loop turn.
All numbers are MiB, previous / revised. Each schedule ran once per side
and runtime, reversing order across runtimes. Separate processes shared
the machine during memory checks.

| Precision | Outputs | Node 22 peak | Node 22 drained | Node 24 peak | Node 24 drained |
| --- | ---: | ---: | ---: | ---: | ---: |
| Float64 | 8 | 424.1 / 376.4 | 328.4 / 238.7 | 450.2 / 378.4 | 336.9 / 254.3 |
| Float64 | 2 | 343.9 / 309.1 | 250.7 / 183.1 | 363.8 / 320.8 | 259.9 / 193.5 |
| Float32 | 8 | 380.5 / 354.9 | 254.6 / 240.4 | 384.4 / 361.8 | 271.7 / 245.8 |
| Float32 | 2 | 306.4 / 292.1 | 264.2 / 245.2 | 317.0 / 307.0 | 268.2 / 231.9 |

All peak and growth checks passed. Across the 16 sustained and eight
diagnostic processes, 1,784 summaries and 72 full responses matched
their case digests. All 48 deliberate failures were rejected and later
work completed on generation one. The revised worker also passed the
300-job mixed schedule for each runtime and precision. No forced GC or
retries. One short timing comparison had a higher median peak on Node 22
for eight Float32 outputs (334.8 to 346.3 MiB). These observations do
not establish an RSS ceiling or a reduction on every run.

Local comparison records are in `target/scores-1216/`. See `service/`
for the offline install, `pair-22/` and `pair-24/` for timing,
`sustained-*/` and `trace-*/` for recovery processes, and `edge*.json`
and `mixed-*.json` for the additional checks. The previous worker is
under `target/speed-1216/service/`.

### Wide native summaries

**Windows x64, 16 December 2026.** When outputs outnumber features,
all scores cannot fit in the input snapshot. A pilot compared the
original whole projection with a separate score buffer filled in row
blocks and with direct projection of output columns. For 500,000 rows,
eight features and 16 Float64 outputs on Node 22, those three processes
peaked at 489.6, 367.8 and 337.1 MiB respectively. At 250,000 rows
and 32 outputs the separate buffer peaked lower than the initial
16 MiB column prototype (308.3 versus 352.7 MiB). These exploratory
runs used one process per case. The worker uses direct projection to
avoid exporting and reimporting the entire score payload.

The [worker](../examples/batch-preprocessing/compute.mjs) normalizes
the full input once. Each operation uses all features in their original
order and produces at most 16 MiB of scores on the grouped path. The
four reductions consume all rows of a column before the next group.
Float32 multiplies transposed operands in reverse order so that the
result is immediately ready for axis 1. See the [selection and storage
rules](development.md#batch-memory-and-recovery) for fallbacks. The
worker still holds the normalized features and can retain prior groups
until their native wrappers are finalized.

A one-column tail changed the output digest in the 750,000-row,
11-output pilot in both precisions, despite passing the numerical
tolerance. A separate matrix multiplication check found different
rounding with one output column. The final group therefore includes
the preceding column when necessary. The [worker tests](../examples/batch-preprocessing/client.test.mjs)
compare the resulting vectors exactly with a whole projection. They
also exercise overflow in the final output, queued recovery and
caller mutations after submission.

#### Choosing when to group wide projections

The group capacity and the activation point serve different purposes.
Starting as soon as a second group was needed raised Node 22 Float64
peak RSS from 215.0 to 379.9 MiB at 131,076 rows and 16 outputs.
This persisted in a separate twenty-job process even though drained
RSS fell. The table shows process high-water RSS in MiB for additional
twenty-job probes of the earlier activation rule, whole / grouped.
Each used eight features and 16 outputs. Score sizes here are the
logical product size before grouping.

| Score MiB | Float64 Node 22 | Float64 Node 24 | Float32 Node 22 | Float32 Node 24 |
| ---: | ---: | ---: | ---: | ---: |
| 20 | 253.0 / 278.4 | 262.4 / 386.1 | 272.8 / 278.3 | 280.4 / 294.8 |
| 24 | 242.8 / 260.9 | 252.3 / 258.3 | 374.5 / 225.0 | 381.1 / 235.6 |
| 24.5 | 246.7 / 265.2 | 255.5 / 273.6 | 381.4 / 228.3 | 389.1 / 236.2 |
| 28 | 244.9 / 220.2 | 254.8 / 236.7 | 438.1 / 332.7 | 448.3 / 256.8 |
| 32 | 301.2 / 236.8 | 312.4 / 233.1 | 364.4 / 255.5 | 372.1 / 280.8 |

28 MiB was the first size in this sweep where both precisions on both
runtimes showed lower peaks. The worker retains whole projection
below it. These probes used one process per side and shared the host
with other memory checks. Other shapes and platforms can have different
crossovers.

#### Wide summary latency

The [wide timing suite](../benchmarks/summary-worker-timing.mjs)
compared the previous whole projection with the final 28 MiB switch.
The offline installs used the same archives and 18 matching runtime
files. The only change among live worker modules was `compute.mjs`.
The table shows before / after median milliseconds from submission to
validated reply. Each shape used eight features and three fresh
processes per side, with three warmups and six measured jobs per
process. The reported statistic is the median of the process medians.

| Precision | Rows | Outputs | Node 22.22.3 | Node 24.15.0 |
| --- | ---: | ---: | ---: | ---: |
| Float64 | 229,372 | 16 | 117.42 / 118.49 | 115.70 / 115.58 |
| Float64 | 229,376 | 16 | 119.89 / 116.32 | 114.53 / 115.40 |
| Float64 | 500,000 | 16 | 277.22 / 245.84 | 285.17 / 249.28 |
| Float64 | 250,000 | 32 | 212.19 / 190.20 | 220.30 / 195.30 |
| Float64 | 750,000 | 11 | 314.34 / 288.63 | 329.60 / 288.99 |
| Float32 | 458,748 | 16 | 211.40 / 211.17 | 211.60 / 220.58 |
| Float32 | 458,752 | 16 | 213.86 / 172.86 | 217.68 / 182.69 |
| Float32 | 500,000 | 16 | 232.49 / 186.75 | 240.56 / 197.71 |
| Float32 | 250,000 | 32 | 185.57 / 120.36 | 215.90 / 130.97 |
| Float32 | 750,000 | 11 | 282.13 / 212.33 | 283.22 / 221.24 |

The first two rows of each precision bracket the switch. The cases
below it still use the whole projection. All 1,080 requests matched
their input and output hashes. Maximum absolute errors against the
analytical reference were below `9e-16` for Float64 and `4.5e-7` for
Float32. The [stability diagnostic](../benchmarks/workflow-diagnostics.mjs)
classified 35 of 40 sets as noisy. All 12 larger comparisons had lower
medians, but results close to the switch varied in both directions.

#### Wide summary memory and recovery

The [recovery harness](../tests/support/worker-normalization-recovery.mjs)
ran 100 consecutive summaries of 500,000 rows, eight features and 16
outputs in one persistent worker per install. Each cell gives whole /
grouped process RSS in MiB. Peak is the high-water mark before injecting
failures. The last sample follows one event-loop turn after job 100.
These runs shared the host with other memory checks and were separate
from timing.

| Precision | Node | Peak | After job 100 |
| --- | ---: | ---: | ---: |
| Float64 | 22 | 489.3 / 336.8 | 405.5 / 212.8 |
| Float64 | 24 | 498.4 / 348.7 | 428.6 / 224.6 |
| Float32 | 22 | 471.9 / 260.5 | 274.9 / 135.8 |
| Float32 | 24 | 482.5 / 270.0 | 326.3 / 146.1 |

In separate 20-job checks at the 28 MiB switch, Float64 peaks fell
from 243.9 to 223.4 MiB on Node 22 and from 254.7 to 227.8 on Node 24.
Float32 peaks fell from 437.3 to 252.4 and from 348.1 to 254.0 MiB,
respectively. Below the switch both installs used whole projections
and peaks varied in both directions. At 131,076 rows the Node 22
Float64 comparison was 214.3 / 216.0 MiB, while Node 24 measured
223.6 / 261.4 MiB. A single run cannot establish a memory bound.

Across the 32 processes including controls, the two installs matched
input and result digests for 1,312 summary and 96 full responses.
All 64 injected failures were rejected and every worker stayed on its
first generation. A separate comparison on each runtime matched the
whole projection exactly for 11 Float64 and 14 Float32 cases covering
irregular widths, offsets, scales and columns too large to group.

### Wide summaries on Linux and macOS

The [standalone comparison](https://github.com/valerypopoff/ndarx/tree/ee4c19bec76f2d492f1a17bcfc8b3bcfe1261f82)
uses the same two worker files as the Windows comparison, the JavaScript
runtime from the same local archive and one locked Rust 1.95.0 release
build per platform. Both workers load the same native binary on a given
host. These are source fixtures with a local binding. They exercise the
public API without testing package distribution. Compare within a host
and Node version. Absolute times across machines are not comparable.

Each timing cell shows whole / grouped median milliseconds with the
same three launches per implementation and nine requests per launch as
on Windows. Each side has its own process. Set all seven benchmark thread
variables to one. The first row of each precision is a control where
both workers still project the whole matrix. Memory probes run separately
and report peak process RSS through the final summary, before recovery.
See the [irregular input checks](development.md#summary-worker-latency)
for additional comparisons of input, full and summary digests.

#### Linux x64

Docker Desktop on WSL2, glibc, Intel Core Ultra 5 245KF. Node 22.23.5
and 24.22.3 ran sequentially in offline containers.

| Precision | Rows | Outputs | Node 22 | Node 24 |
| --- | ---: | ---: | ---: | ---: |
| Float64 | 229,372 | 16 | 80.14 / 80.77 | 82.98 / 85.51 |
| Float64 | 229,376 | 16 | 84.41 / 69.10 | 87.10 / 74.23 |
| Float64 | 500,000 | 16 | 204.21 / 140.54 | 316.88 / 219.30 |
| Float64 | 250,000 | 32 | 165.00 / 111.66 | 172.23 / 141.57 |
| Float64 | 750,000 | 11 | 269.43 / 201.24 | 283.64 / 238.36 |
| Float32 | 458,748 | 16 | 158.19 / 163.09 | 163.22 / 159.91 |
| Float32 | 458,752 | 16 | 163.21 / 108.52 | 162.47 / 114.00 |
| Float32 | 500,000 | 16 | 187.97 / 117.50 | 177.97 / 124.87 |
| Float32 | 250,000 | 32 | 173.98 / 85.99 | 157.13 / 89.95 |
| Float32 | 750,000 | 11 | 217.45 / 146.42 | 236.48 / 158.40 |

All 16 eligible comparisons had lower median latency. In 15 of those,
every grouped process median was lower than every whole process median.
The exception was Float64 at 500,000 rows on Node 24, where the whole
medians ranged from 204 to 384 ms and the grouped medians from 187 to
256 ms. All four control comparisons had overlapping ranges. All 40
timing sets were noisy under the existing stability check.

An isolated repeat of that Node 24 Float64 case used six fresh processes
per side, starting with the grouped worker and alternating the order of
each successive pair. The median fell from 209.87 to 164.60 ms. The
process medians spanned 206–229 and 154–176 ms respectively. All 108
additional calls matched the original timing digests. The observed
speedup varied between runs.

Process RSS in MiB for 500,000 rows and 16 outputs, whole / grouped.
The final column is a separate 20-job comparison exactly at 28 MiB.

| Precision | Node | Peak over 100 jobs | After job 100 | Peak at switch |
| --- | ---: | ---: | ---: | ---: |
| Float64 | 22 | 547.3 / 421.5 | 394.4 / 405.0 | 309.1 / 256.1 |
| Float64 | 24 | 701.5 / 427.8 | 429.7 / 412.5 | 316.0 / 263.5 |
| Float32 | 22 | 512.2 / 378.3 | 389.6 / 286.3 | 505.0 / 374.3 |
| Float32 | 24 | 533.9 / 324.2 | 368.0 / 308.9 | 415.9 / 358.2 |

The Linux workers passed 59 tests per runtime. All 1,080 timing calls
matched within each pair. Maximum absolute errors against the analytical
reference were below `9e-16` for Float64 and `4.5e-7` for Float32.
Both runtimes matched all 25 irregular cases, including full result
digests. In the primary recovery schedules 1,144 summaries and 72 full
responses matched across both workers. All 48 injected errors were
rejected without worker replacement. The irregular inputs, full outputs
and summaries also matched the saved Windows digests on both runtimes.

Additional Linux checks ran the two Node versions concurrently, with
each pair still sequential and the order reversed from the primary
memory runs. Each cell gives whole / grouped peak RSS in MiB.

| Precision | Rows | Outputs | Jobs | Node 22 | Node 24 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Float64 | 500,000 | 16 | 100 | 576.3 / 422.8 | 584.4 / 459.4 |
| Float64 | 250,000 | 32 | 100 | 392.5 / 391.5 | 383.1 / 398.9 |
| Float64 | 750,000 | 11 | 20 | 638.9 / 507.6 | 642.4 / 499.5 |
| Float32 | 500,000 | 16 | 100 | 514.2 / 411.9 | 548.7 / 325.5 |
| Float32 | 250,000 | 32 | 100 | 377.2 / 324.7 | 511.8 / 376.7 |
| Float32 | 750,000 | 11 | 20 | 487.4 / 447.7 | 463.6 / 465.5 |

The 16-output peak improvement repeated. At 32 Float64 outputs the
100-job peak was nearly unchanged on Node 22 and increased on Node 24.
RSS after job 100 rose from 255.4 to 347.2 MiB and from 245.6 to
308.3 MiB respectively. In the shorter timing processes the median
peak had increased on Node 22 and decreased on Node 24. At 11 Float32
outputs the final sample rose on both runtimes. Latency improved even
where memory did not. Keep the peak and final sample distinct when
evaluating more shapes or tuning group size.

#### macOS ARM64

[GitHub Actions run 49886838196](https://github.com/valerypopoff/ndarx/actions/runs/49886838196)
completed on macOS 15.8.3, virtual Apple M1, Node 22.24.0 then 24.24.0.
The downloaded `wide-macos` artifact matched SHA-256
`22f4f506390bb68f9e7524f234ce67a46dceae668df0281a55065be1a46f53ad`.
The medians below were recomputed from the individual calls.

| Precision | Rows | Outputs | Node 22 | Node 24 |
| --- | ---: | ---: | ---: | ---: |
| Float64 | 229,372 | 16 | 118.59 / 110.31 | 114.56 / 111.70 |
| Float64 | 229,376 | 16 | 124.42 / 100.00 | 113.40 / 105.36 |
| Float64 | 500,000 | 16 | 268.01 / 221.90 | 215.61 / 170.76 |
| Float64 | 250,000 | 32 | 240.02 / 172.52 | 177.79 / 149.38 |
| Float64 | 750,000 | 11 | 303.05 / 271.03 | 299.33 / 225.91 |
| Float32 | 458,748 | 16 | 310.79 / 285.51 | 256.99 / 288.68 |
| Float32 | 458,752 | 16 | 282.59 / 227.44 | 293.61 / 215.21 |
| Float32 | 500,000 | 16 | 344.13 / 289.17 | 276.83 / 240.10 |
| Float32 | 250,000 | 32 | 240.61 / 161.84 | 269.87 / 186.00 |
| Float32 | 750,000 | 11 | 331.40 / 278.99 | 412.86 / 291.35 |

All 16 eligible comparisons had lower median latency. In 12, every
grouped process median was lower than every whole process median.
All 40 timing sets were noisy, including the controls. The tables
support the direction of the improvement more strongly than its size.

Process RSS in MiB for 500,000 rows and 16 outputs, whole / grouped.
The last column again uses 20 jobs at the 28 MiB switch.

| Precision | Node | Peak over 100 jobs | After job 100 | Peak at switch |
| --- | ---: | ---: | ---: | ---: |
| Float64 | 22 | 561.1 / 347.5 | 529.6 / 314.8 | 255.6 / 246.7 |
| Float64 | 24 | 569.1 / 356.4 | 536.2 / 325.7 | 263.3 / 252.6 |
| Float32 | 22 | 485.9 / 272.4 | 469.8 / 256.2 | 451.3 / 346.8 |
| Float32 | 24 | 506.3 / 278.1 | 491.2 / 261.7 | 469.5 / 281.7 |

On the Mac, both runtimes passed 59 tests each. The primary recovery
runs matched all 1,144 summaries and 72 full responses. All 48 expected
rejections left the worker in its first generation. All 1,080 timing
calls matched the original worker with the same maximum absolute errors
as Linux. The 25 irregular cases matched exactly within each runtime.

**Cross-platform limits.** All ten timing fixtures had identical input
and output hashes on Linux and macOS. In the irregular probe, eight of
11 Float64 input hashes differed between the Mac and x64 hosts. The
probe generates weights with `Math.sin`. Of the 17 cases with matching
inputs, all summary digests matched, while one Float64 and four Float32
full projections differed across architectures. Both worker versions
showed the same differences. A digest cannot quantify their magnitude.
The [follow-up](#short-final-projection-blocks) isolates those differences.

### Short final projection blocks

**17 December 2026.** The historical wide probe generated some Float64
weights with different bytes on ARM64 and x64. Keep its results separate
from the [deterministic fixtures](../tests/support/wide-summary-digests.mjs),
which use an integer generator and an exact power-of-two scale.

The five original full projections with matching inputs and differing
outputs all ended in a short block. Replaying the original request on
x64 reproduced the complete Linux digest. Keeping the preceding output
bytes intact and evaluating just the last block with a separately rounded
multiply and add reproduced the complete Mac digest in every case.
For Float32 the replay rounded both operations to Float32 at each step.
Using a full-sized matrix multiplication for those rows reproduced x64.

| Precision | Rows | Features | Outputs | Final rows | Different scores | Largest absolute difference |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Float64 | 524,289 | 4 | 9 | 25 | 88 | 2.22e-16 |
| Float32 | 131,072 | 8 | 16 | 2 | 19 | 1.19e-7 |
| Float32 | 131,073 | 8 | 16 | 3 | 26 | 1.19e-7 |
| Float32 | 310,059 | 5 | 17 | 256 | 1,975 | 2.38e-7 |
| Float32 | 2,097,153 | 3 | 5 | 1 | 4 | 1.49e-8 |

For each of the 4,662 tail scores, convert the represented normalized
inputs and weights to exact rational numbers before multiplying and
summing. With `k` features, compare the absolute error to
`k*u/(1-k*u) * sum(abs(z[j]*w[j]))`, using `u = 2^-24` or `2^-53`.
Both reconstructions used less than 47% of this bound in all cases.
This isolates rounding in the dot product. It does not test the error
in the earlier column normalization.

The practical problem was reproducible within one x64 request. The
same four rows repeated at the end of the input could receive different
scores. The default faer backend can switch to a vector product at one
row or to a smaller kernel below 32,768 terms. The worker now splits
the last two blocks evenly in those cases, leaving earlier blocks and
global statistics unchanged. No row is repeated or skipped. No extra
matrix allocation, projection or event-loop turn is required. The
[regression tests](../examples/batch-preprocessing/client.test.mjs)
compare repeated rows exactly and check the computed values against an
independent reference, including summaries of the same data.

#### Projection rounding checks

On x64, compare the original and revised workers with an unblocked
projection using the same statistics, normalization and matrix operands.
Check both the old fixtures and the new deterministic set of 25 cases.
The original worker differed from a single multiplication for Float64
at 262,145 rows and Float32 at 262,145 and 524,289 rows. The revised
full results and summaries matched the unblocked digests in all cases.
These additional cases were shared by the x64 and Mac implementations,
so comparing hosts alone would have missed them.

For sustained latency on Windows and Linux x64, run two persistent workers
in a fresh process per case. Submit one job at a time, alternating which
worker goes first in each pair. Discard four warmup pairs and record 32
measured pairs. Use the five historical full shapes above, full and
summary jobs of four features and four outputs at 65,538 Float64 and
131,074 Float32 rows, and a 500,000-row Float64 full control with eight
features and 16 outputs. Compare the median of paired latency ratios
within each case. Positive changes mean higher latency.

| Host | Node | Range across five historical shapes | Median across ten cases |
| --- | ---: | ---: | ---: |
| Linux | 22 | −3.80% to +2.03% | +1.09% |
| Linux | 24 | −2.93% to +2.06% | −2.33% |
| Windows | 22 | −0.97% to +2.08% | +0.27% |
| Windows | 24 | −0.76% to +0.81% | −0.66% |

The median change over the 20 historical shape comparisons was +0.05%.
The smaller four-output Float64 full job initially took about 9% longer
on Node 22 on both systems. Repeat it with six fresh processes per host,
reversing worker order between processes, eight warmups and 160 measured
pairs each. Median latency across process medians was 5.72 / 5.66 ms
on Windows and 5.76 / 5.65 ms on Linux, original / revised. These
measurements do not establish a speedup or a worst-case guarantee.

#### Cross-platform replay

[Run 49894680305](https://github.com/valerypopoff/ndarx/actions/runs/49894680305)
used the [isolated comparison](https://github.com/valerypopoff/ndarx/tree/ac1b3ec0b6c927c5edc28ca6c467bc262f71964f)
on macOS 15.8.3, virtual Apple M1, Node 22.23.5 and 24.23.0. Artifact
`rounding-macos` matched SHA-256
`0c99f8461906e80253698d3259c478621b5554e0d46ab83ae781f87374601d90`.
The baseline reproduced the original digests on each platform. After
the change all 17 historical cases with identical input bytes matched
between Linux and macOS, up from 12. The eight other historical cases
still have different inputs.

With deterministic weights, eight of the 25 full projections differed
between Linux and macOS before the fix. Afterward **all 25 inputs,
full projections and summary vectors matched exactly** across Windows
x64, Linux x64 and macOS ARM64 on both Node majors. They also matched
the x64 unblocked reference. The native worker suite passed 61 tests
on all six combinations. These results cover the tested fixtures and
the default native backend.

The Mac comparison used three processes per side with three warmups
and six measured jobs each. The eight full shapes were the same as
the x64 sustained comparison. Each input repeated four distinct rows.
Counting the first request per shape on each Node version, 1,740
scores differed from their repeated-row counterparts before the fix
and zero afterward. Median latency change across the eight shapes was
−4.7% on Node 22 and −2.9% on Node 24. Individual changes ranged from
−19.2% to +7.4%. The largest increase was Float32 at 131,073 rows
on Node 22 (36.16 to 38.83 ms). Node 24 measured 38.42 to 37.85 ms
for that shape. No tested shape was slower on both Mac runtimes.

### Linux Float64 snapshot reuse

**17 December 2026.** At 250,000 rows, eight Float64 features and
32 outputs, each group of eight scores per row occupies 15.26 MiB.
The original grouped worker allocated a native centered matrix of the
same size before dividing by the column scales. In a 20-job diagnostic
run, both Node versions still had 167.9 MiB registered on arrival at
job 20's first score group. The native buffer pool held zero bytes.
Finalizers ran between the first and second groups. Registered bytes
fell to 76.3 MiB on Node 22 and 61.0 MiB on Node 24. Process RSS stayed
above 280 MiB. A separate allocator experiment with
`MALLOC_MMAP_THRESHOLD_=1048576` put ordinary job-20 RSS near 205 and
214 MiB. These observations implicate both finalizer timing and allocator
retention. RSS alone cannot identify live arrays.

The [worker](../examples/batch-preprocessing/compute.mjs) keeps the
native column statistics and reuses the already private input copy for
Float64 subtraction and division. The native centered matrix disappears.
Tiled conditioning and two event-loop turns precede projection. In the
same trace with reuse, job 20's first group had 45.8 MiB registered on
both runtimes. These samples can miss short-lived allocations.
The default allocator, native multiplication and public API are unchanged.
An experimental native mapping for large products slowed standalone
multiplication, so it was discarded.

Restrict reuse to native Linux Float64 wide summaries where input values
total less than 16 MiB and the outputs fill at least four complete groups.
In a broader pilot at 229,376 rows and 16 outputs, reusing the snapshot
increased 20-job peaks from 258 to 355 MiB on Node 22 and from 267 to
359 MiB on Node 24. At 187,500 rows and 32 outputs, three groups gave
mixed final RSS. A Windows pilot also gave mixed peak changes.

#### Repeated jobs

The [recovery workload](development.md#summary-worker-latency) ran
100 summaries per fresh process on the same Linux x64 WSL2 host,
Node 22.23.5 and 24.22.3, with the seven benchmark thread variables
set to one. Each Node version ran six pairs in alternating order.
The two versions ran concurrently. Both sides used the same ordinary
native binary, default allocator, no forced GC and one uninterrupted
worker per process. The baseline already grouped scores. This isolates
the worker change from the earlier whole-to-grouped comparison.

Each cell gives median process RSS in MiB before / after reuse for
250,000 rows, eight features and 32 outputs. Peak covers startup through
the last summary. Job 100 is a separate sample after one event-loop
turn with the queue drained.

| Node | Peak | Peak range | Job 100 | Job 100 range |
| --- | ---: | ---: | ---: | ---: |
| 22 | 407.2 / 282.6 | 299–408 / 277–284 | 255.5 / 240.9 | 223–347 / 237–249 |
| 24 | 323.0 / 277.6 | 307–399 / 250–340 | 292.5 / 242.7 | 291–309 / 233–250 |

Peaks fell in 11 of 12 pairs. The exception on Node 24 rose from 322
to 340 MiB. Final RSS fell in all six Node 24 pairs and three of six
Node 22 pairs. In the other three, the original worker finished at
223–225 MiB. Reuse narrowed the Node 22 range. In a pilot extending
reuse to exactly 16 MiB of input (262,144 rows), a separate 20-job
check showed a higher Node 22 peak (311 to 331 MiB) and a lower
Node 24 peak (427 to 255 MiB). The final policy excludes that size.
Keep memory claims specific to the workload and runtime.

All 2,400 summaries and 48 full recovery responses had matching
digests. All 48 injected errors were rejected with no worker replacement
or caller mutation. Each process passed the 1 GiB peak and 128 MiB
warm-growth checks. The expanded irregular probe matched all 16 Float64
and 14 Float32 inputs, full projections and summary vectors between
both workers and Node versions on Linux. The native worker suite passed
62 tests per runtime on Linux and Windows. Windows forced Wasm passed
57 with five native-only skips on each runtime.

#### Latency and input cutoff

The [timing workload](development.md#summary-worker-latency) ran
separately, one Node version at a time. The table reports median
end-to-end milliseconds before / after reuse at 250,000 rows.
The first comparison uses the median of three process medians per
side, three warmups and six measured jobs per process. A second
comparison alternated two persistent workers in one process with
different deterministic weights, four warmups and 32 measured jobs
per worker. Both comparisons used one request at a time.

| Node | Separate processes | Alternating workers | Conditioning in separate processes | Imports in separate processes |
| --- | ---: | ---: | ---: | ---: |
| 22 | 109.60 / 103.11 | 106.17 / 103.87 | 16.31 / 8.22 | 0.77 / 2.97 |
| 24 | 118.41 / 108.81 | 122.39 / 106.86 | 14.58 / 10.18 | 2.11 / 3.24 |

At this size the time saved by tiled conditioning exceeded the cost of
the extra feature import. At exactly 16 MiB, conditioning already used
tiles. Extending reuse there raised the separate-process medians from
107.24 to 111.07 ms on Node 22 and 114.66 to 117.84 ms on Node 24.
The alternating test gave mixed changes (115.33 to 108.86 ms and
111.72 to 116.43 ms). This informed the strict input cutoff. The
analytical timing reference had at most `2.23e-16` absolute error on
both sizes. All timing hashes matched within each comparison.
These are local observations and the size of the speedup varied.

After excluding exactly 16 MiB, an additional 100-job pair at 250,000
rows reproduced the peak reductions (407 to 285 MiB on Node 22 and
321 to 276 MiB on Node 24). Final RSS fell from 347 to 238 MiB and
244 to 232 MiB respectively. The separate-process timing repeat gave
114.53 / 106.02 ms on Node 22 and 120.70 / 106.74 ms on Node 24.
At the excluded 16 MiB boundary both workers use the original path.
That control measured 111.09 / 109.63 ms and 109.53 / 112.29 ms.
The repeat is separate from the six pairs per runtime above.

### Alternating narrow and wide summaries

**17 December 2026.** The [alternating test](development.md#alternating-narrow-and-wide-summaries)
compared the same two grouped workers on Linux x64 under WSL2,
Node 22.23.5 and 24.22.3. Both fixtures stayed in the caller throughout
each process. Wide requests always used 250,000 rows, eight Float64
features and 32 outputs. Narrow requests used eight features and two
outputs. The primary schedule switched between 61.0 MiB and 15.3 MiB
of input values. A control kept the narrow input at 15.3 MiB too.

Each cell gives median process RSS in MiB before / after snapshot reuse
across four fresh processes per side. Each worker served 50 alternating
pairs without forced GC. The four comparisons balanced both starting
shape and implementation order. Memory runs overlapped across Node
versions and schedules. The last two columns separate checkpoints
after jobs 99 and 100 by shape, regardless of starting order.

| Narrow rows | Node | Peak through job 100 | Job 100 | Last narrow | Last wide |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000,000 | 22 | 446.8 / 490.3 | 344.3 / 389.5 | 301.8 / 343.9 | 357.0 / 397.5 |
| 1,000,000 | 24 | 452.3 / 455.8 | 330.3 / 321.8 | 299.8 / 299.0 | 362.3 / 369.5 |
| 250,000 | 22 | 385.5 / 384.7 | 342.3 / 357.0 | 342.3 / 377.3 | 352.1 / 345.5 |
| 250,000 | 24 | 385.2 / 385.2 | 351.3 / 341.6 | 365.5 / 341.6 | 351.3 / 377.5 |

The wide-only peak reduction did **not** carry over. With a million-row
narrow request the peak increased in all eight comparisons, by 25–55 MiB
on Node 22 and 1–15 MiB on Node 24. Job-100 RSS increased in all four
Node 22 comparisons and varied on Node 24. All 16 processes in that
schedule first reached their maximum during a narrow request. With
fixed input size, peaks varied in both directions.

Separate 20-job traces started narrow. In all four traces the first
phase reporting the maximum was receipt of a narrow request or its
first statistics group. At job 19 on Node 22 both workers still had
76.3 MiB of registered native storage and 13.5 MiB in the pool when
the narrow request arrived. By the second statistics group the
registered count was down to 30.5 MiB. On Node 24 the corresponding
arrival samples were 76.3 and 91.6 MiB, again down to 30.5 MiB by the
second group. Pending releases overlap the new input snapshot. The
registered counts alone cannot explain the difference in process RSS.

All 3,200 measured memory jobs passed the numerical checks. The highest
process peak was 493.2 MiB and the largest increase between jobs 20 and
100 was 53.0 MiB. All 32 workers recovered after both injected errors
without restarts or changes to caller inputs. Passing those limits
still leaves a material Node 22 regression for alternating input sizes.

Timings ran separately and sequentially with the seven benchmark
thread variables set to one. Each cell gives median milliseconds before
/ after reuse. Each side used four fresh processes, three warmup pairs
and twelve measured pairs per process. The pair column uses the actual
sum of consecutive request times before taking medians.

| Narrow rows | Node | Narrow request | Wide request | Pair |
| ---: | ---: | ---: | ---: | ---: |
| 1,000,000 | 22 | 197.33 / 189.94 | 149.33 / 140.22 | 346.49 / 325.25 |
| 1,000,000 | 24 | 189.46 / 191.23 | 143.74 / 135.99 | 338.65 / 325.87 |
| 250,000 | 22 | 45.63 / 47.60 | 112.92 / 109.07 | 158.01 / 155.97 |
| 250,000 | 24 | 52.44 / 51.59 | 123.93 / 114.93 | 176.52 / 168.11 |

With changing input sizes the median pair latency fell 6.1% on Node 22
and 3.8% on Node 24. Seven of eight paired process comparisons were
faster. The fixed-row control saw smaller gains on Node 22 and a large
spread on Node 24. Treat the ratios as local observations. All 768
measured timing calls and the memory runs matched per-shape digests.
The largest absolute error against the analytical reference was below
`8e-16`. The [follow-up](#normalizing-streamed-rows) separates the two
wide changes and measures a change to the narrow path.

### Normalizing streamed rows

**17 December 2026.** The Linux x64 follow-up used the same local
native release build, Node 22.23.5 and 24.22.3 on WSL2. One persistent
worker alternated the million-row narrow and 250,000-row wide requests
from the [previous comparison](#alternating-narrow-and-wide-summaries).
Memory runs overlapped across Node versions and schedules. The timing
runs were separate and sequential. All seven thread settings were one.

#### Separating the changes

The first four variants used the original narrow path. On the wide
path, tiling changes only how the input is conditioned. Snapshot reuse
includes the two cleanup turns and the normalized input import. To
test tiling alone, use tiled conditioning at the same cutoff, detach
the snapshot after the first import and use native subtraction and
division. To test reuse alone, keep the previous conditioning cutoff
of 16 MiB. The last variant keeps both changes and also normalizes
streamed narrow rows in their private input buffer.

Each cell shows peak process RSS in MiB over 100 jobs starting narrow
/ starting wide. The second run reversed the implementation order.
All runs used the same native multiplication and reductions.

| Wide path | Narrow path | Node 22 | Node 24 |
| --- | --- | ---: | ---: |
| Neither change | Original | 473.5 / 441.8 | 445.7 / 464.5 |
| Tiling only | Original | 447.4 / 440.5 | 456.7 / 456.8 |
| Snapshot reuse only | Original | 493.3 / 479.1 | 453.5 / 479.5 |
| Both | Original | 471.1 / 486.0 | 460.0 / 441.0 |
| Both | Normalize streamed rows | 410.1 / 398.2 | 419.9 / 417.6 |

Removing wide snapshot reuse lowered both Node 22 peaks relative to
the combined wide changes, but gave mixed results on Node 24. Keeping
both changes and addressing narrow temporaries gave the lowest peak
in all four comparisons.

Timing probes with both starting orders also separated the two wide
changes. With the original narrow path, tiling alone lowered the wide
request median relative to neither change in all four runs. Reuse alone
raised it in all four. For example, starting narrow on Node 22 gave
125.04 ms with neither, 118.70 ms with tiling, 125.28 ms with reuse and
116.91 ms with both. The components interact. Measure their combination
on the intended schedule before choosing a policy.

The [worker](../examples/batch-preprocessing/compute.mjs) now releases
the packing buffer after feature statistics for Linux Float64 summaries
that stream rows and need only one score import. It normalizes the next
block in the private snapshot, preserving the order of subtraction and
division. The native import owns that block before any scores overwrite
it. Full jobs, grouped score imports, Float32 and Wasm keep their paths.

In separate 20-job traces, each million-row request had 39 blocks.
The number of new native backings registered during the request fell
from 174 to 96 on both runtimes. Removing the centered and normalized
temporaries in each block cut cumulative registered capacity from 274.7
to 152.6 MiB per request. This measures allocation traffic. Pending
finalizers can still overlap the next input and peak live storage can
vary independently.

#### Repeated comparison

The [alternating test](development.md#alternating-narrow-and-wide-summaries)
compared both wide changes before / after the narrow change across four
fresh processes per side per Node version. Each memory process ran 100
jobs. Median RSS in MiB includes both caller fixtures.

| Node | Peak | Job 100 | Last narrow | Last wide |
| --- | ---: | ---: | ---: | ---: |
| 22 | 484.0 / 413.2 | 368.2 / 316.3 | 337.8 / 291.9 | 394.9 / 337.5 |
| 24 | 455.2 / 437.2 | 335.2 / 303.0 | 310.6 / 287.9 | 363.3 / 325.8 |

Both peak and final RSS fell in seven of eight pairs. One Node 24
peak rose from 448 to 452 MiB and its final sample rose from 356 to
360 MiB. Every process passed the 1 GiB peak and 128 MiB growth checks.

Three separate wide-only runs of 100 jobs per side had median peaks
of 281.5 / 254.9 MiB on Node 22 and 267.8 / 279.2 MiB on Node 24.
Node 24 ranges overlapped (250–323 and 261–293 MiB). The wide path
keeps its previous allocation strategy. The narrow change does not
consistently reduce RSS for every schedule.

Each timing process used the same three warmup pairs and twelve
measured pairs as the preceding comparison. The cells show medians of
the four process medians in milliseconds. Each pair time sums the two
consecutive end-to-end times before taking medians.

| Node | Narrow request | Wide request | Pair |
| --- | ---: | ---: | ---: |
| 22 | 165.18 / 154.80 | 117.32 / 105.57 | 281.64 / 262.27 |
| 24 | 164.92 / 155.95 | 115.15 / 109.39 | 280.41 / 267.73 |

All eight paired process medians improved for the alternating workload.
Compare within this run. Absolute timings changed from the earlier
session, including on the unchanged worker.

Single-shape timing controls measured end-to-end milliseconds before /
after the narrow change. The first method used three processes per side
with three warmups and six measured calls each. The second alternated
two persistent workers in one process with four warmups and 32 measured
calls each and different deterministic weights.

| Node | Request | Separate processes | Alternating workers |
| --- | --- | ---: | ---: |
| 22 | Narrow | 162.92 / 163.45 | 169.27 / 155.29 |
| 24 | Narrow | 174.42 / 168.07 | 168.53 / 161.08 |
| 22 | Wide | 101.10 / 103.06 | 101.97 / 100.02 |
| 24 | Wide | 105.55 / 106.61 | 106.91 / 107.23 |

The largest median increase was 1.96 ms for the wide-only Node 22
control. Its direction reversed in the same-process test. The clearer
latency gains were in the mixed workload.

The 1,600 jobs in the repeated memory comparison and 384 measured
timing calls matched their reference and per-shape digests. All 32
injected errors recovered on the same worker. Full projections and
summaries matched the previous implementation exactly in 30 wide and
16 additional irregular narrow cases per Linux runtime. The narrow
cases included one to seven outputs, uneven groups, the 32 MiB input
cutoff, tiny scales and large offsets. The worker suite passed all 63
native tests on Linux and Windows on both Node versions. Windows forced
Wasm passed 57 with six native-only skips on each runtime.

### Cleanup between wide projections

**17 December 2026.** The preceding Node 24 wide-only comparison
showed a higher median peak after the narrow optimization. Repeating
that comparison in six pairs gave 280.3 / 315.1 MiB with overlapping
ranges. The wide jobs never enter the streamed narrow branch. The
amount of work waiting for native finalizers varied between processes.

In four pairs of 20-job Node 24 diagnostic traces, the previous worker
peaked at 122, 214, 214 and 214 MiB of registered live backings at
phase boundaries. In the three high runs, the fourth job finished
before earlier arrays had been released. The next input and first
product could then overlap those arrays. Reducing group width increased
RSS in trials. Discarding the input reference earlier was inconsistent.

The [worker](../examples/batch-preprocessing/compute.mjs) now allows
two consecutive event-loop turns before normalizing the private
snapshot and before each group multiplication. This applies only to
the existing Linux native Float64 snapshot path. The new traces peaked
at 107–122 MiB of registered live backings. The buffer pool held zero
bytes on both sides. These are samples from a diagnostic build. The
extra turns give Node an opportunity to finish cleanup, with no forced
GC, fixed delay or guarantee about finalizer timing.

#### Process memory

The [wide-only](development.md#summary-worker-latency) and
[alternating](development.md#alternating-narrow-and-wide-summaries)
tests used the same ordinary native binary on Linux x64 under WSL2,
Node 22.23.5 and 24.22.3, the default allocator and seven thread
settings of one. Each process ran 100 summaries on one worker. Wide
jobs used 250,000 rows, eight Float64 features and 32 outputs. Narrow
jobs used one million rows, eight features and two outputs. The wide
comparison used six process pairs in alternating order. The mixed
comparison used four pairs covering both starting shapes and worker
orders. The two runtimes and schedules ran concurrently.

Each cell gives median process RSS before / after the cleanup change
in MiB. Peak includes startup through the last summary. Job 100 is
the separate drained sample before failure injection.

| Node | Workload | Peak | Job 100 |
| --- | --- | ---: | ---: |
| 22 | Wide | 254.8 / 254.0 | 231.6 / 223.6 |
| 24 | Wide | 265.4 / 263.2 | 243.5 / 218.6 |
| 22 | Mixed | 421.4 / 410.7 | 314.3 / 313.1 |
| 24 | Mixed | 460.2 / 427.2 | 324.6 / 324.3 |

Node 24 wide peaks fell in four of six pairs and the last sample fell
in five. Mixed peaks fell in seven of eight pairs across the runtimes.
Sampling just the last wide job of the mixed runs gave 340.3 / 347.2
MiB on Node 24. The improvement depends on the measurement point.

With no other benchmarks running, six more Node 24 wide-only pairs
gave a median peak of **278.7 / 262.4 MiB**. All six peaks fell.
Ranges were 263–354 / 247–277 MiB. By job 8 the median high-water
marks were already 277.0 / 253.6 MiB. Job 100 RSS was 248.3 / 246.6
MiB, lower in four pairs. Most of the reproducible benefit here was
in avoiding an early spike.

#### End-to-end time and correctness

All timings below are in milliseconds, before / after the change.
Compare medians of per-process medians. Short wide tests used three
warmups and six measured requests per worker in four fresh process
pairs. Short mixed tests used three warmup pairs and twelve measured
pairs, alternating starting shape and implementation order.

| Node | Wide only | Mixed pair |
| --- | ---: | ---: |
| 22 | 103.04 / 102.82 | 276.79 / 276.28 |
| 24 | 107.82 / 111.66 | 269.16 / 280.00 |

The initial Node 24 slowdown also appeared with two persistent workers
alternating submissions in one process (104.78 / 110.91). Four repeats
of that test, reversing the starting implementation each time, gave
104.33 / 104.30. Each worker ran four warmups and 32 measured wide jobs
using different weights from the recovery test. Recording
`result.stages.endToEndMs` in the isolated 100-job memory runs gave
102.60 / 102.79 for jobs 21–100. The median of the per-process 95th
percentiles rose from 116.61 to 120.42. In the four alternating-worker
repeats it fell from 124.40 to 118.46. Allow for variation in tail
latency even when medians are close.

Reversing the two consumers in the short Node 24 mixed comparison
gave 275.70 / 271.00 per pair. Across the original and reversed runs
the medians were 272.20 / 279.66. To check sustained latency, repeat
the four mixed comparisons with `warmupPairs = 10` and
`measuredPairs = 40` in a local copy of the timing harness. This
gave 276.80 / 276.01 per pair. Two pairs of processes favored each
implementation. Neither the short-run slowdown nor a speedup was
consistent across schedules.

The wide and mixed runs checked input isolation and matching digests.
Every injected failure recovered on the original worker. The largest
absolute error against the mixed analytical reference was below
`8e-16`. Full projections and summaries matched byte for byte on the
30 irregular wide and 16 narrow cases per Linux runtime. The new
[scheduling regression test](../examples/batch-preprocessing/client.test.mjs)
failed on both previous Linux workers, which yielded once between
groups. All 64 native tests passed on both revised Linux workers.
On Windows, both runtimes passed 63 native tests with one Linux-only
skip and 57 forced-Wasm tests with seven skips.

### Tail latency of wide summaries

**17 December 2026.** The previous worker yielded twice before
normalization and each large product. On Linux x64 under WSL2, the
Rust 1.95.0 release rebuild of its binding matched the previous binary
byte for byte. Three separate Node 24.22.3 profiling runs each used 100
Float64 summaries of 250,000 rows, eight features and 32 outputs.
For attribution only, record elapsed time around each operation in
`compute.mjs`, summing across the four groups. Sort jobs 21–100 by
caller latency. Compare the middle 20 with the slowest eight.

| Stage | Middle 20, ms | Slowest eight, ms |
| --- | ---: | ---: |
| Event-loop cleanup turns | 1.2–1.3 | 1.3–1.5 |
| Matrix products | 11.5–11.9 | 13.6–14.3 |
| Score means | 8.4–8.8 | 9.3–9.9 |
| Score standard deviations | 23.2–23.4 | 25.9–26.5 |
| Score minima | 10.9–11.0 | 11.9–12.9 |
| Score maxima | 11.0–11.1 | 12.1–13.0 |

Each range spans the three run averages. Slow calls spent more time in
several stages. These elapsed times include any scheduling or collection
pauses inside a stage. They cannot identify every cause of variability.

For C-contiguous Float64 data, [variance](../crates/core/src/stats.rs)
now processes neighboring columns in the same 8,192-row blocks as
[mean](../crates/core/src/reduce.rs). The shared helper preserves both
parts of a translated center. Each column uses the original pairwise
tree for each block, including the tail. The extra state is bounded
by eight columns. Ordinary axis-0 minima and maxima use fixed-size
accumulators for two, four and eight columns and still take the last
equal value. No new matrix, thread or API is required.

An extrema-only profiling run gave a 102.7 ms 95th percentile compared
with 111.9–114.8 ms in the original traces. With both changes it was
87.7 ms. The middle 20 requests in that run spent 10.2 ms reducing
score standard deviations and 15.3 ms on the two extrema together.

#### First comparison with the original memory policy

The [worker](../examples/batch-preprocessing/compute.mjs) keeps the two
turns before large allocations. On the same Linux Float64 snapshot
path, it also yields once after each matrix product so Node can run
pending finalizers before the reductions. This first comparison kept
the 320 MiB reporting threshold for all large backings. In a separate
six-pair trial with just the native changes, the median p95 improved
from 111.7 to 83.9 ms, but the gap above the median barely changed
(10.8 to 10.5 ms) and job 100 RSS rose from 225.9 to 247.6 MiB.
Adding turns between every reduction also raised memory use.

The [sustained recovery test](development.md#summary-worker-latency)
compared the previous worker and binding with both changes together.
The SHA-256 prefixes for `compute.mjs` were `043a9bcd` and `5f4c1e49`,
and for the ordinary Linux x64 addons `3e5bb94a` and `c4201f2b`.
Seven thread settings were one. Each fresh process used a single
uninterrupted worker without forced GC, profiling or a trace subscriber.
For each process, discard the first 20 of 100 requests for timing and
take the median, 76th ordered observation (p95) and their difference.
Peak RSS includes startup through job 100. The last sample follows
job 100 and one event-loop turn, before the rejection tests.

The first six Node 24 pairs alternated implementation order. Each cell
gives the median across processes, followed by the range. All six pairs
improved on all three latency measures. Only two had lower peaks.

| Metric | Before | After |
| --- | ---: | ---: |
| Median, ms | 102.04 (99.46–103.91) | 77.66 (76.74–80.54) |
| p95, ms | 113.07 (108.88–116.36) | 86.95 (83.34–92.13) |
| p95 minus median, ms | 11.96 (9.22–13.20) | 9.26 (6.61–12.39) |
| Peak RSS, MiB | 264.07 (248.46–274.81) | 270.84 (262.16–292.12) |
| Job 100 RSS, MiB | 246.00 (216.42–249.10) | 246.93 (232.66–249.36) |

A second set of six pairs reversed the starting order. The medians
were 108.82 / 81.95 ms, p95 was 120.95 / 94.48 ms and the gap was
13.81 / 12.96 ms. Peak RSS was 265.1 / 291.8 MiB and job 100 RSS
was 240.1 / 239.8 MiB. Pooling the twelve processes per implementation
gave 103.44 / 79.40 ms at the median and 116.27 / 89.87 ms at p95.
The gap fell from 12.36 to 10.27 ms, lower in ten pairs. Median peak
RSS increased from 264.8 to 284.4 MiB despite job 100 measurements
of 245.6 / 246.5 MiB. Checking only the last sample misses this cost.

#### Timing controls and mixed workloads with the original policy

The [paired timing script](../tests/support/paired-summary-latency.mjs)
alternates which implementation runs first in each round. Each row is
a separate process with two persistent workers. Times in milliseconds
are before / after. CPU load varied across processes. Only compare
within a row.

| Node | First worker | Median | p95 | p95 minus median |
| --- | --- | ---: | ---: | ---: |
| 24.22.3 | Previous | 116.84 / 93.03 | 141.84 / 109.54 | 25.00 / 16.51 |
| 24.22.3 | Revised | 137.62 / 104.07 | 177.16 / 121.36 | 39.54 / 17.29 |
| 22.23.5 | Previous | 122.81 / 98.59 | 147.23 / 122.79 | 24.41 / 24.20 |
| 22.23.5 | Revised | 122.11 / 91.01 | 152.61 / 106.11 | 30.50 / 15.10 |

On Node 24, [alternating narrow and wide jobs](development.md#alternating-narrow-and-wide-summaries)
took 387.3 / 338.3 ms per pair in the short timing comparison. All four
orders improved. Four more process pairs ran 100 alternating jobs each
alongside other benchmarks. Over the last 40 narrow/wide pairs per
process, the median pair took 408.4 / 391.9 ms and p95 was 498.0 /
462.5 ms. Only two of four orders improved at p95. Median peak RSS
was 444.9 / 445.7 MiB, last wide RSS 350.3 / 343.6 MiB and job 100
RSS 327.4 / 343.5 MiB. The final shape varies across orders. Treat
the loaded runs as stress checks. All processes stayed below 1 GiB
peak and 128 MiB growth from job 20.

The recovery runs preserved input and result hashes and recovered
from both injected failures on the same worker. Maximum absolute
error against the analytical mixed reference was below `8e-16`.
On Linux x64, full outputs and summaries from the two builds matched
byte for byte on 30 irregular wide and 16 narrow cases per Node
version. Each runtime passed all 64 native worker tests on Linux
and 63 on Windows with one Linux-only skip. The new core tests cover
offset slabs, translated centers, partial blocks, degrees of freedom,
signed zeros and NaN payload selection.

On both Linux runtimes the ordinary 24-batch memory test, composition
and [three serial marking controls](testing.md#native-memory-controls)
passed. The highest sample in these controls was 502.3 MiB or less.
The first CSV test setup omitted the shared conditioning module.
After restoring the example directory layout, all 30 CSV tests passed
on each runtime. The installed local consumers then ran three fresh
processes per dtype and runtime with ten million-row iterations each.
All twelve reports resolved the native package from the consumer,
passed the numerical checks and stayed within the memory limits.
The largest 20 ms sample was 666.4 MiB. The largest increase between
iterations three and ten was 0.56 MiB.

#### Final Linux comparison

Each group of eight Float64 columns at 250,000 rows uses 15.26 MiB.
The earlier 320 MiB [reporting threshold](testing.md#native-external-memory-accounting)
can exceed the entire process high-water mark for this workload. A
trial with a 96 MiB threshold for all sizes changed the large copy
schedule as well. The [binding](../src/external_memory.rs) now uses
96 MiB only on Linux for backings larger than 8 MiB through 16 MiB.
That threshold is six full group budgets. It changes how often the
binding reports bytes to V8 as the counter crosses the threshold.
The total charge, 2 KiB step, rollback and release rules stay the same.
This affects other Linux operations in that size range. It cannot
guarantee collection or a particular RSS.

Compare the same original worker and addon with the revised worker
and Linux addon `b37ce1ac`. Each row summarizes six pairs of fresh
processes on Node 24.22.3 using the same 100-job wide workload. Values
are medians before / after. The first schedule overlapped with builds
and other controls. The isolated repeat reversed the starting order
and ran alone. Compare within a row because machine load varied.

| Schedule | Median, ms | p95, ms | Gap, ms | Peak, MiB | Job 100, MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Under load | 215.71 / 162.76 | 301.78 / 229.12 | 86.07 / 51.78 | 259.9 / 254.8 | 232.3 / 230.4 |
| Isolated | 122.58 / 91.76 | 152.73 / 106.00 | 27.13 / 15.50 | 262.6 / 260.9 | 240.4 / 232.5 |

In isolation all six medians improved. Five p95 values and five gaps
fell. The remaining p95 rose from 153.1 to 154.7 ms. Peaks fell in
three pairs. Ranges were 247.2–278.7 / 246.0–277.0 MiB. Across both
schedules peak RSS was essentially flat, with six lower peaks in
twelve pairs. This preserves the typical peak in this comparison.
There is no consistent additional memory saving per process.

The final Node 24 mixed runs used four process pairs per schedule
and 100 jobs per worker. Reverse the consumers for the isolated
repeat. The table always puts the original implementation first.
Pair latency sums one narrow and one wide job. Compute the gap
within each process before taking medians across processes.

| Schedule | Pair median, ms | Pair p95, ms | Gap, ms | Peak, MiB | Job 100, MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Under load | 315.62 / 289.88 | 362.36 / 344.94 | 45.60 / 49.12 | 433.3 / 442.8 | 319.2 / 324.0 |
| Isolated | 301.80 / 270.37 | 358.88 / 291.89 | 57.08 / 21.52 | 438.5 / 434.5 | 327.8 / 321.8 |

Pair median and p95 improved in all eight comparisons. In isolation
three of four peaks fell and all four gaps narrowed. Under load all
four peaks rose and three gaps widened. The loaded runs shared the
host with other checks. The improvement in absolute latency held
across schedules, while the memory and variability results depended
on load. All mixed runs passed the growth and peak limits, preserved
input and result hashes, stayed below `8e-16` maximum absolute error
and recovered from both failures without a worker restart.

The final Linux addon matched all 46 full and summary cases per runtime
byte for byte, passed all 64 worker tests, all five memory controls
and all 30 CSV tests on both Node versions. All ten accounting tests
passed on Linux and Windows, including both boundaries of the new size
range. The highest native memory sample was 450.9 MiB.
All twelve million-row CSV processes passed again. The largest sampled
peak was 666.7 MiB and maximum growth was 0.13 MiB or less. These
local results cover Linux x64 under WSL2 and the default allocator.

### Mixed summaries under load

The previous loaded run overlapped unrelated work on the host. To
repeat the comparison with a defined workload, use the
[alternating benchmark](../tests/support/alternating-summaries.mjs)
in memory mode with `--concurrent`. Each round runs four fresh processes
together. Each implementation starts once with the million-row 8 → 2
request and once with the 250,000-row 8 → 32 request. Each process keeps
one worker for 100 alternating Float64 jobs. Run two rounds per invocation
and reverse the consumer arguments for the next invocation. The processes
finish independently. Host scheduling and available CPU still vary.

Two separate 40-job diagnostic runs sampled the process high-water mark
at worker phase events, one run per starting shape. The last increase
in the original worker occurred at a narrow input statistics group in
both runs (446.5 and 473.3 MiB). The revised peaks occurred on receipt
of the narrow snapshot (403.8 and 414.7 MiB). These samples locate the
increase between events. They cannot identify individual live allocations.

On Linux, allow two event-loop turns before
allocating the statistics workspace when a Float64 summary normalizes
streamed rows in place. This gives pending native finalizers time to run.
Keep the import within 2 MiB and count the product and its export in the
4 MiB block budget. The narrow fixture now needs 31 blocks instead of 39.
Advance adjacent compensated sums independently on this path. Tiled
conditioning uses exact power-of-two reciprocals. Division by measured
scales, score reduction order and wide grouping stay unchanged.

The following comparison used Node 24.22.3 on Linux x64 under WSL2,
the same native binary in both consumers, one thread per configured
backend and no forced collection. Six invocations in forward, reverse,
reverse, forward, forward and reverse order produced 24 matched process pairs and 4,800
measured or warmup jobs. For timing, discard the first ten narrow/wide
pairs and sum both response times in each remaining pair. The p95 is
the 38th of 40 ordered times. Compute each statistic per process, then
take medians. The last column counts lower results within matched pairs.

| Metric | Previous | Revised | Lower out of 24 |
| --- | ---: | ---: | ---: |
| Peak RSS, MiB | 449.31 | 440.59 | 17 |
| RSS at job 100, MiB | 342.44 | 348.08 | 10 |
| RSS growth from job 20, MiB | 7.55 | 1.09 | 13 |
| Pair median, ms | 393.57 | 388.48 | 19 |
| Pair p95, ms | 462.05 | 455.44 | 14 |
| Pair p95 minus median, ms | 66.76 | 66.55 | 12 |
| Slowest pair, ms | 517.68 | 477.84 | 17 |

The median within-pair peak change was −9.42 MiB. The first eight peaks
all fell, followed by five of eight and four of eight in the repeats.
End-of-run RSS increased overall. Median within-pair latency changes were
−3.54 ms at the median, −2.65 ms at p95 and −21.77 ms for the slowest
pair. The gap narrowed in only half the comparisons. This leaves
variability near p95 unresolved.

The last two invocations recorded wall times around each submission.
For each process, select the three slowest measured pairs. Of those
48 intervals, 33 overlapped one of the other implementation's three
slowest pairs in either concurrent process by at least a quarter of
the selected interval. This is consistent with shared contention.
The timestamps cannot distinguish CPU scheduling, memory bandwidth
and collection pauses. Retain all observations in the latency results.

In isolated timing mode, four mixed comparisons in each argument order
measured twelve pairs per process after three warmups. Five of eight
process medians fell, but their aggregate median rose from 246.99 to
249.55 ms. The two schedules do not establish a uniform speedup.

Eight isolated wide-only process pairs ran 100 jobs each with launch
order balanced across the two sets of four. Median peaks were
269.45 / 265.72 MiB. Job 100 RSS was 247.19 / 248.68 MiB. The median
time moved from 95.00 to 92.01 ms and p95 from 116.21 to 117.70 ms.
The first set was slower at the median and the second was faster.
Four p95 values fell and four rose. Two more runs alternating wide
requests between implementations within a process also split on both
median and p95. These controls show similar wide-only performance with
some variation in both directions.

All 48 mixed processes passed the peak and growth limits, preserved input
and result hashes, stayed below `8e-16` maximum absolute error and
recovered from both injected failures on the original worker. On Linux
x64, Node 22 and 24 each passed 66 worker tests and matched the previous
outputs byte for byte across 46 full and summary comparisons. Windows
x64 passed 64 native and 58 forced Wasm tests per runtime, with two
and eight platform or backend skips respectively.

### Worker time under contention

On 17 December 2026 the [single-build controls](worker-validation.md#isolating-contention-and-native-cleanup)
ran on Linux x64 under WSL2. Each schedule used two isolated processes
bracketing four concurrent processes. Each process ran 100 alternating
jobs. One pair combines 1,000,000 rows × 8 → 2 with 250,000 rows × 8 → 32.
Keep the final 40 pairs for timing. Entries below are medians across
processes, isolated / concurrent. All times are milliseconds per pair.

| Ordinary build | Median | p95 | Conditioning | Column packing | Peak RSS, MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Node 22.23.5 | 231.48 / 315.71 | 254.84 / 337.55 | 32.63 / 42.78 | 18.02 / 30.68 | 417.79 / 422.21 |
| Node 24.22.3 | 237.88 / 321.20 | 264.02 / 342.63 | 30.38 / 39.91 | 19.90 / 29.56 | 439.54 / 430.35 |

Two diagnostic schedules per runtime sampled the worker from receipt
to export. Use the same within-process medians. The slowest-three rows
select each process's three slowest measured pairs by end-to-end time
before taking the median of each counter. The intervals can overlap.

| Diagnostic build | Worker elapsed | Thread CPU | Runnable wait | Observed GC | Native cleanup |
| --- | ---: | ---: | ---: | ---: | ---: |
| Node 22 | 207.47 / 274.42 | 205.69 / 272.37 | 0.00 / 0.01 | 4.09 / 4.70 | 0.84 / 0.99 |
| Node 22 slowest three | 225.78 / 305.75 | 219.85 / 299.72 | 0.00 / 0.04 | 4.28 / 5.67 | 1.00 / 0.92 |
| Node 24 | 198.75 / 278.18 | 194.47 / 275.33 | 0.00 / 0.01 | 4.79 / 5.59 | 0.48 / 1.52 |
| Node 24 slowest three | 217.93 / 308.42 | 214.19 / 302.15 | 0.00 / 0.04 | 4.96 / 7.56 | 0.54 / 2.54 |

Most of the extra worker time accrued while scheduled. Runnable wait
exceeded 10 ms in 11 of 320 loaded pairs on Node 22 and one on Node 24.
These counters cannot distinguish memory bandwidth, CPU frequency or
virtualization effects. At the last narrow export on Node 22, all six traces showed
64.05 MiB of charged storage and zero pooled bytes. RSS after the reply
ranged from 267.20 to 344.88 MiB. Endpoint RSS alone cannot identify
retained native arrays.

All 36 processes passed the memory limits, matched input and output
hashes, stayed below `8e-16` maximum absolute error and recovered twice
on the same worker. Local reports under `target/memory32/out/` use
`ordinaryLoad`, `sched` and `schedStages` with the Node major appended.
The first trace predates the extra stage fields. Worker hash prefix
`84d63c2a` was common to the ordinary (`b37ce1ac`) and diagnostic
(`049f901e`) bindings. No allocator or pool settings changed.

### Packing the first Float64 pair

On the Linux million-row narrow job, the worker fills the first two
columns of the existing statistics workspace as it writes the conditioned
snapshot. This removes two million Float64 reads (16 MB of values
strided over 64 MB). Hardware traffic was not measured. Allocating the
workspace before computing the origins raised median peak RSS by 29 MiB
in a Node 24 pilot. Keep both cleanup turns before allocation and defer
only the final write. [Worker rules](worker-validation.md#input-statistics)
describe the other layouts.

On 17 December 2026, two [concurrent comparisons](worker-validation.md#isolating-contention-and-native-cleanup)
per runtime reversed consumer order on the same Linux host. Each row
compares the original and revised workers across eight processes per
version. Prep sums conditioning and separate packing for each narrow job.
Pair times include both jobs. Times are medians of process statistics in ms.

| Node | Narrow prep | Narrow latency | Wide latency | Pair median | Pair p95 | Peak RSS, MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 22 | 66.41 → 58.97 | 212.79 → 208.05 | 116.80 → 121.02 | 331.95 → 329.83 | 361.86 → 362.26 | 417.99 → 414.46 |
| 24 | 61.48 → 58.99 | 212.33 → 210.56 | 119.63 → 120.54 | 332.31 → 332.84 | 365.09 → 371.25 | 436.91 → 434.23 |

Separate packing fell from 31.61 to 24.08 ms and 29.54 to 22.82 ms.
The combined preparation times above include the moved work. Wide
jobs took longer and mixed latency showed no consistent gain.
All 32 processes passed both memory limits, retained matching hashes,
stayed below `8e-16` maximum absolute error and recovered twice in place.
Local reports under `target/memory32/out/` use `fpBoth` and `fpBothRev`
with the Node major appended. Match worker hashes `84d63c2a` and `a59e9cb8`
with addon `b37ce1ac`.

Isolated controls (`bothSolo`, one process per starting shape and
revision) ran original then revised for narrow first and reversed
that order for wide first. Narrow medians fell from 159.29 to 153.33 ms
on Node 22 and 156.02 to 154.96 ms on Node 24. Peak RSS changed from
415.19 to 415.17 MiB and 435.33 to 432.49 MiB. Mixed p95 rose from
258.19 to 272.66 ms and 263.73 to 270.49 ms. Keep wide and tail
controls when comparing future packing changes.

### Snapshot and handoff costs

On 17 December 2026 the same Linux mixed workload compared scalar
validation with four independent finite checks per iteration. Both
threads still validate every element. Each submission still copies the
caller’s views once. Two [contract comparisons](worker-validation.md#isolating-contention-and-native-cleanup)
per Node version reversed launch order. Take medians across eight
processes per version and implementation, with 40 warm pairs per process.

| Node | Both input checks, ms | Snapshot, ms | Pair median, ms | Pair p95, ms | Peak RSS, MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| 22 | 27.16 → 22.32 | 19.55 → 20.85 | 324.86 → 322.29 | 356.99 → 360.57 | 420.55 → 414.78 |
| 24 | 32.54 → 26.67 | 22.38 → 23.76 | 337.23 → 331.94 | 366.81 → 358.79 | 434.24 → 432.81 |

For the revised worker, compare typical pairs with each process's
three slowest. Dispatch to receipt stayed below 0.8 ms in both sets
of medians. Copy time rose from 20.85 to 25.31 ms on Node 22 and
23.76 to 25.68 ms on Node 24. Worker time after input checks rose
from 279.92 to 320.15 ms and 280.30 to 313.20 ms respectively.
Separate medians need not add up. These jobs ran sequentially per
client, so the results do not measure a busy pending queue.

All 32 processes passed the memory gates, matched input and result
hashes, stayed below `8e-16` maximum absolute error and recovered twice
on one generation. Local reports use `validation` and `validationRev`
under `target/memory32/out/` with the Node major appended. Contract
hashes were `d663ad7e` and `cb4e0801`, compute `a59e9cb8` and addon
`b37ce1ac`.

### Numerical stages under load

On 17 December 2026, [concurrent comparisons](worker-validation.md#isolating-contention-and-native-cleanup)
on Linux x64 under WSL2 alternated the same million-row narrow and
quarter-million-row wide jobs. Each version ran eight processes per
runtime across both launch orders. Times are medians across processes
in ms per pair. For the original loop, compare the median of 40 warm
pairs with the median of the three slowest by end-to-end time.

| Node | Feature reductions | Normalization | Matrix multiplication | Score reductions |
| --- | ---: | ---: | ---: | ---: |
| 22 | 47.07 → 65.51 | 25.15 → 30.51 | 38.11 → 51.09 | 84.83 → 108.68 |
| 24 | 52.02 → 65.89 | 27.62 → 31.04 | 45.35 → 61.70 | 86.73 → 105.29 |

Score reductions had the largest increase among the four stages.
An initial eight-feature normalization loop using destructuring
reduced normalization time but raised Node 24 p95 against the original
worker in both launch orders. The retained loop reads the eight centers
and scales by index once per block. It keeps subtraction followed by
division, the same buffers, reduction order and products. Other widths
retain the column loop.

Compare the original worker without arithmetic timers to the final
worker including timers in a separate run. Compute the gap inside
each process before taking medians. Host load varied between runs.

| Node | Pair median | Pair p95 | p95 minus median | Peak RSS, MiB |
| --- | ---: | ---: | ---: | ---: |
| 22 | 382.73 → 367.14 | 433.69 → 429.56 | 63.72 → 55.98 | 454.03 → 456.84 |
| 24 | 341.42 → 335.04 | 382.21 → 374.51 | 34.96 → 36.09 | 446.55 → 431.80 |

P95 fell in 15 of 16 comparisons matched by round and starting shape.
Only Node 22 showed a narrower aggregate gap. All 32 processes passed
both memory limits, matched input and result hashes, stayed below
`8e-16` maximum absolute error and recovered twice on one generation.
Local reports under `target/memory32/out/` use `mathAB` and `mathRev`
for profiling, `mathDirect` and `mathDirectRev` for the final comparison
(`a59e9cb8` → `1ed09f02`, addon `b37ce1ac`), with Node major appended.

### Individual reductions

On 17 December 2026 the [concurrent binding comparison](worker-validation.md#alternating-narrow-and-wide-summaries)
ran the same mixed Linux x64 workload in both launch orders. Each cell
compares the original and revised native kernels with identical timers,
in ms per warm pair. Combine feature and score calls within a pair,
then take the median within each process and across eight processes.
Minimum and maximum cover native score calls only. Narrow summaries
still collect extrema during export.

| Node | Mean | Standard deviation | Minimum | Maximum |
| --- | ---: | ---: | ---: | ---: |
| 22 | 39.86 → 29.76 | 37.55 → 24.86 | 12.99 → 12.97 | 13.05 → 12.69 |
| 24 | 41.22 → 27.39 | 37.79 → 25.18 | 12.45 → 12.78 | 12.34 → 12.51 |

The [column traversal](../crates/core/src/accumulation.rs) uses fixed
stack storage. It adds no input-sized buffer. In this comparison peak
RSS still rose by 10.56 and 12.76 MiB respectively. With the new addon
held fixed, clearing the wide worker's native input reference after
statistics reduced median peaks by 9.20 and 2.79 MiB in a separate
four-process-per-version comparison. Collection timing varies.

The final comparison includes the new timers and earlier release of the
input reference. Use the original worker and addon as the baseline.

| Node | Pair median, ms | Pair p95, ms | p95 minus median, ms | Peak RSS, MiB | Job 100 RSS, MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| 22 | 295.38 → 271.56 | 329.69 → 296.66 | 33.99 → 25.88 | 413.74 → 415.73 | 307.34 → 336.81 |
| 24 | 302.19 → 279.55 | 331.36 → 312.77 | 26.46 → 31.32 | 436.63 → 434.44 | 345.51 → 344.13 |

Median, p95 and maximum fell in all 16 matched comparisons. Node 24's
gap widened and Node 22's final RSS increased. All 32 processes passed
the peak and growth gates, matched hashes, stayed below `8e-16` maximum
absolute error and recovered twice on the same generation. Local reports
in `target/memory32/out/` use `reductAB` and `reductRev` for native changes,
`releaseX` for input lifetime, and `redNet` and `redNetRev` for both,
with Node major appended. The final comparison uses compute hashes
`1ed09f02` → `127519f6` and bindings `b37ce1ac` → `7d41f8e3`.

One additional Node 22 round (`redLong22`) changed only the sustained
pair count from 50 to 150 in a temporary driver copy. All four processes
passed. The revised processes peaked at 419.83 and 440.56 MiB and
finished within 11 MiB of their own job 20 RSS. Job 300 RSS was below
both matched baselines. Median RSS across jobs 21–100 versus 221–300
rose about 4 MiB for each build and starting shape. The higher job 100
endpoint did not predict continued excess growth in this sample.

### Node 24 latency spread

On 17 December 2026 the prior [mixed workload](worker-validation.md#alternating-narrow-and-wide-summaries)
showed intermittent stalls in narrow input conditioning and wide score
reductions. Four simultaneous compensated sums slowed conditioning, so
retain two. After observing variation, check only the peak in later
tiles. Combine adjacent extrema in groups of four. Allow two cleanup
turns after dropping the normalized wide input before replying.

Compare the original and final workers on Linux x64 under WSL2.
Compute the gap within each process over the last 40 pairs of 100 jobs.
Report medians of process statistics across both launch orders.

| Node | Matched runs | Median, ms | p95, ms | Gap, ms | Peak RSS, MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| 24 | 16 | 304.74 → 299.67 | 331.65 → 322.40 | 28.09 → 25.82 | 430.78 → 431.77 |
| 22 | 8 | 307.85 → 300.90 | 346.14 → 338.68 | 37.83 → 39.12 | 412.90 → 409.14 |

Node 24 conditioning fell from 46.83 to 41.89 ms per pair. Score
minimum and maximum fell from 13.35 and 13.61 ms to 10.86 ms each.
P95 improved in 14 of 16 matched runs. The gap narrowed in only eight.
The median matched gap change was +0.61 ms. Treat the aggregate gap
improvement as provisional. All 48 processes passed both memory limits,
matched hashes, stayed below `8e-16` maximum absolute error and recovered
twice on the same worker. Reports under `target/memory32/out/` use
`gapPost` (24) and `gapConfirm` (both), with optional `Rev` before the
Node major. Compute hashes were `127519f6` → `3a8c29df`, bindings
`7d41f8e3` → `5c90fcf9`.

Two isolated Node 24 comparisons (`gapSolo24`) reduced median pair
time from 223.60 to 210.75 ms and the gap from 23.05 to 18.78 ms.
For a longer contention check (`gapLong24`), set `sustainedPairs` to
150 in a disposable copy of the harness and run `--concurrent-combined`.
Across four matched runs with 140 measured pairs each, the gap fell
from 30.37 to 22.80 ms, p95 from 327.24 to 322.53 ms and peak RSS from
450.18 to 447.87 MiB. All eight processes passed the same memory,
digest and recovery checks. Median time rose from 296.30 to 301.64 ms.
Both wide-first medians rose by 15–18 ms while both narrow-first
medians fell by 6–7 ms. The smaller gap partly reflects slower typical
requests. Eleven of the 28 slowest candidate pairs (seven per process)
overlapped a baseline pair in its slowest 5%, versus 73 of the remaining
532. Overlap alone cannot establish a shared cause.

### Wide-first launch order

The initial two-round comparison launched the baseline in slots 1 and 4
and the candidate in slots 2 and 3. The two wide-first losses occurred
in different stages. One had slower wide score reductions, the other
slower narrow feature reductions.

On Linux x64 under WSL2 with Node 24.22.3, repeat the 300-job schedule
with the consumers reversed. For diagnostics only, record the change
in `process.threadCpuUsage()` from compute entry through export in each
worker and sum both jobs before taking the median. In `firstRev24`
wide-first medians fell from 310 to 307 ms and 387 to 354 ms. Worker
CPU time fell from 249 to 245 ms and 306 to 278 ms respectively.

In `firstPin24`, bind each child process and its threads to one Linux
virtual CPU with `taskset`. Swap the builds on CPUs 0 and 1 for narrow
starts and 2 and 3 for wide starts between rounds. Both wide-first
comparisons improved. The slower narrow process followed CPU 0 across
the swap (552 vs 442 ms, then 465 vs 326 ms). Affinity also confines
runtime threads, so use these trials only to diagnose scheduling
sensitivity. Leave application scheduling unchanged.

The [crossover schedule](worker-validation.md#alternating-narrow-and-wide-summaries)
then ran the original uninstrumented builds under ordinary scheduling
(`firstBalanced24`, same hashes as `gapLong24`). Across four rounds,
every build and starting shape occupied every launch slot once.
Report medians of process statistics over 140 measured pairs each.

| First job | Median, ms | p95, ms | Gap, ms | Peak RSS, MiB | Final RSS, MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Wide | 320.47 → 311.57 | 366.04 → 352.73 | 44.34 → 40.63 | 455.16 → 450.25 | 337.75 → 346.81 |
| Narrow | 327.49 → 313.83 | 366.50 → 359.58 | 48.08 → 49.52 | 445.40 → 451.36 | 350.83 → 340.63 |

Every wide-first median and p95 improved. The earlier slowdown did
not repeat. Across both shapes median peak RSS rose 1.81 MiB. Wide-first
RSS growth from jobs 20 to 300 increased from 2.30 to 42.16 MiB.
All 32 processes across the three trials passed peak and
growth limits, preserved input and output hashes, stayed below `8e-16`
absolute error and recovered twice without replacing the worker.

### Wide-first memory over time

In the four optimized wide-first runs above, job 20 sampled a narrow
response before RSS settled in three processes. By job 30 all four
were within 3 MiB of their job 300 RSS. Keep the job 20 check and
also [compare windows](worker-validation.md#checking-long-run-retention).

On Linux x64 under WSL2 with Node 24.22.3, extend the same ordinary
builds to 600 alternating pairs each. Launch optimized wide-first,
prior narrow-first, prior wide-first and optimized narrow-first
together. The wide-first results below are one process per build.
Timing excludes ten warmup pairs. This single round checks for large
regressions and cannot determine a speedup across launch positions.

| Build | Median pair, ms | p95, ms | Peak RSS, MiB | Job 20 → 1,200 RSS, MiB |
| --- | ---: | ---: | ---: | ---: |
| Prior | 331.39 | 421.26 | 481.4 | 355.3 → 374.6 |
| Optimized | 323.19 | 404.83 | 489.4 | 346.6 → 366.5 |

The optimized narrow-response RSS medians in successive 200-job
windows were 347.5, 352.6, 355.3, 361.6, 364.7 and 366.4 MiB.
Both builds still showed some late drift under load.

In a separate isolated diagnostic run with the optimized worker,
the final 400 jobs began with 40.0 MiB of live native capacity for
wide requests and 45.8 MiB for narrow requests. Live wrapper counts
were 26 and 17–18 respectively. Pooled capacity stayed at or below
2 and 16 MiB. RSS medians after narrow replies were 374.4 and
374.5 MiB in the last two windows. The diagnostic worker retains its
observations until recovery, so use ordinary builds for RSS comparisons.

In the isolated ordinary run, median RSS in the last two windows fell
from 370.0 to 369.5 MiB after wide responses and from 354.5 to 354.2 MiB
after narrow responses. Peak RSS was 461.5 MiB. Median and p95 pair
times were 205.52 and 224.43 ms.

A disposable control kept only the latest 200 samples, saved each
window's statistics and polled worker heap statistics at each boundary.
Over 2,400 jobs on the ordinary build, peak RSS stayed at 447.16 MiB
from job 200 onward. The last six windows had median RSS of 348.10–348.78
MiB after wide responses and 317.79–318.50 MiB after narrow responses.
Worker heap use at these boundaries was 6.18–6.19 MiB.

The isolated runs leveled off within the observed period. No cumulative
native retention was evident. Keep the existing cleanup policy. All
seven processes (9,600 measured and warmup jobs) passed both memory
limits, matched input and output hashes, stayed below `8e-16` maximum
absolute error and recovered twice on the same worker. Local reports
in `target/memory32/out/` use `longWide24`, `liveRetention24`,
`ordinaryRetention24` and `bounded24`.

## Eager baseline

1. [The binding](../src/lib.rs) copies the supplied Float64Array into
   Rust-owned storage. Each call to [`try_copy`](../crates/core/src/ndarray.rs)
   allocates and fills independent contiguous storage synchronously.
   Views instead retain an `Arc<SharedBuffer>` with a common storage lock.
2. [`ArrayOutput`](../src/external_memory.rs) wraps a completed result,
   then accounts for its capacity using the environment and storage
   identity. The original 320 MiB pacing threshold and 2 KiB steps influence
   [external memory pressure](https://nodejs.org/api/n-api.html#napi_adjust_external_memory).
   See the [Linux exception for medium buffers](#final-linux-comparison).
   The bytes have already been allocated. No operation here reserves
   headroom or requires older wrappers to have finalized.
3. Losing a JS reference allows collection. On the stable Node-API path
   Node 24.15 [queues finalizers](https://github.com/nodejs/node/blob/v24.15.0/src/js_native_api_v8.cc#L65-L76)
   and [schedules a later drain](https://github.com/nodejs/node/blob/v24.15.0/src/node_api.cc#L90-L106).
   The ledger cannot distinguish an intentionally reachable wrapper
   from one awaiting collection or finalization.
4. The finalizer drops its Rust handle and removes its ledger reference.
   The last wrapper reverses the charge. Actual storage lives until its
   last Rust owner drops. These 57,600,000-byte buffers exceed the
   [8 MiB cache admission limit](storage-invariants.md#byte-pool-invariant).
   Reducing pool capacity cannot fix this case. The system allocator
   can retain resident pages beyond the end of ownership.

The earlier macOS trace reached 771.22 MiB **before the first free**.
After eight releases RSS was still 771.34 MiB. The separate mapped-copy
experiment returned about 54.93 MiB at each of 324 copy releases, yet
one ownership trial grew from 387.03 to 551.92 MiB with four then eight
live buffers. Three extra resident copies alone cost 164.79 MiB.
These observations explain why improving deallocation alone is inadequate.
They do not establish exactly when each JS reference became unreachable.

## Local reproduction

Follow the [build and run instructions](testing.md#reproducing-overlapping-native-copies).
The [reproducer](../scripts/reproduce-native-overlap.mjs) runs the four
original schedules plus a write-heavy control in separate processes.
The following expectations describe the **eager baseline**. Each imports 900,000 × 8 Float64 values and
makes three independent copies per batch. Each backing is 54.93 MiB.
Four are 219.73 MiB. Twelve are 659.18 MiB, leaving just 53.89 MiB
for everything else under 768 MiB if the JS input and all twelve
allocations are resident. Sixteen total 878.91 MiB before the input.

| Schedule | Deliberate change from the release control | Required observation |
| --- | --- | --- |
| `burst` | Four synchronous batches without intermediate turns, no forced GC, no array wrappers escape the batch | 4, 8, 12, 16 live backings |
| `burst-marking` | Three such batches with the separate marking control's 1.2 million reachable JS objects | 4, 8, 12 live backings |
| `steady` | Keep just the current batch reachable, request GC and wait three turns each time | Four at every sample, zero after cleanup |
| `delayed` | Same as steady, also keep batch nine reachable at sample ten | Four at sample three, eight at ten, zero after cleanup |

The burst cases record a separate observation after three turns without
requiring a particular collection outcome. The paired controls force
a known difference in reachability. They reproduce the outstanding
allocation counts seen on macOS without assuming its GC timing or
allocator behavior. A clean final ledger rules out a permanent wrapper
leak **in those controlled trials**. The tests say nothing about an
unrelated workload's ability to release memory.

### Windows x64 eager observations

Node 22.22.3 and 24.15.0, Cargo dev and release builds, three repetitions
per combination. All 48 diagnostic children matched the ownership
schedule. RSS is descriptive and varies by host.

| Schedule | Across 12 children |
| --- | --- |
| Synchronous burst | Peak sample 972.89–980.55 MiB. Four owners remained after three turns in each trial. |
| Burst with marking graph | Peak sample 836.64–840.14 MiB |
| Steady | Growth −0.86 to −0.48 MiB |
| Delayed | Growth 218.92–219.83 MiB |

For comparison, the unchanged `copy-burst` control with ordinary
bindings passed once in each combination. The highest sampled RSS was
322.04 MiB and the largest growth was 0.012 MiB. The existing ledger
test passed in all four diagnostic builds/runtimes, including views,
exports, failed operations and worker isolation. These local checks
do not establish macOS qualification or reproduce a failure of the
unchanged Windows gate.

## Copy-on-write prototype

Native `NdArray.copy()` now uses
[`try_copy_on_write`](../crates/core/src/ndarray.rs) for full, C-contiguous,
owned arrays over 8 MiB with zero offset and capacity equal to logical
bytes. A copy has a distinct owner and lock. All views follow their own
owner through first write. A partial array, a view, a strided layout or
a vector with excess capacity takes the eager path. The core's ordinary
`try_copy`, flatten, JS input and output copies, and Wasm retain their
previous behavior. The prototype is active in both ordinary and diagnostic
Node builds of this checkout.

The [storage rules](storage-invariants.md#shared-storage-and-mutation-invariant)
cover detachment and physical accounting. Mutating even one value can now
require a full-buffer allocation and fail at write time. The final owner
can reuse its storage. Copies remain logically independent for
`sharesMemory`, `mayShareMemory`, view mutation and lock ordering.

### Development checkout validation

Node 22.22.3 and 24.15.0, Windows x64, Cargo dev and release. The local
debug profile uses the repository's configured optimizations. All four
combinations used isolated native bindings built with locked dependencies.

| Control | Trials | Maximum sampled RSS | Maximum growth, batch 10 minus 3 |
| --- | ---: | ---: | ---: |
| Ordinary, all four workloads | 60/60 | 434.30 MiB | 55.59 MiB |
| Ordinary, rapid-copy subset | 24/24 | 432.44 MiB | 55.59 MiB |
| Instrumented, all four workloads | 60/60 | 439.82 MiB | 55.59 MiB |
| Instrumented, rapid-copy subset | 24/24 | 432.62 MiB | 55.59 MiB |

Each set uses six copy trials and three of each composition per combination.
All retain ten batches, three turns, no exposed GC and strict **RSS < 768 MiB**
and **growth < 128 MiB**. The ordinary copy maximum exceeded the earlier
four-run eager sample of 322.04 MiB. The pressure schedule now sees fewer
charged bytes and more batches can coexist. The results establish local
headroom and reduced physical capacity per read-only batch. They do not
establish lower RSS at every sample.

### Deliberate overlap and writes

Three repetitions per combination, 60 fresh instrumented processes.
Each schedule matched its exact physical allocation and logical wrapper
counts. The reproducible property is the ownership schedule. RSS is
host dependent.

| Schedule | Physical buffers at the relevant sample | Observed RSS metric |
| --- | --- | --- |
| Synchronous burst | 4 for 16 wrappers | Peak 313.51–320.76 MiB |
| Marking graph | 3 for 12 wrappers | Peak 332.67–344.19 MiB |
| Steady | 1, then 0 after cleanup | Growth 0.04–0.11 MiB |
| Delayed | 1 at batch three, 2 at ten, 0 after cleanup | Growth 54.97–55.04 MiB |
| Write every owner | 16 for 16 wrappers | **Peak 972.88–980.73 MiB** |

The last case mutates the import and all three copies through the native
binding in each of four synchronous batches. It deliberately exceeds the
768 MiB threshold with no intermediate turns. This remains a real limit
of the design. None of the five schedules substitutes for the release
controls.

The first-write cost was measured separately in ordinary bindings. Each
trial imported the same 900,000 × 8 Float64 input before timing, chained
three copies, then wrote one scalar into each copy. The import stayed live.
Two warmups preceded nine measured iterations with GC and three turns
between iterations. Across the four combinations the median time for the
copy chain was 0.009–0.011 ms versus 50.73–52.83 ms eager. Including all
three first writes the medians were 52.15–53.20 ms versus 50.76–52.85 ms
eager. These are local diagnostics. Small timing differences are inconclusive.

### Correctness and remaining limits

- In each profile, 793 core and 10 binding unit tests passed with diagnostics,
  along with 34 integration tests for allocation, storage, layout and shape.
  The allocation test denies a first write through a view, verifies original
  values and physical identity, retries and checks that a second write
  needs no full-size allocation. Other tests cover concurrent writers,
  typed storage, charge failure and sibling finalization during charging.
- The [native mutation suite](../tests/support/native-copy-on-write.mjs)
  passed on both runtimes and profiles, with and without diagnostics.
  It covers Float32 and Float64 parent collection, exports, masks,
  overlap, scalar and paired writes, in-place operations, cumulative and
  ufunc outputs, and two FFT outputs sharing the initial physical buffer.
  Nine focused Vitest suites passed 609 tests in each of the four Node
  and build combinations. Public and cross-validation type checks passed.
- Strict Clippy passed on the libraries, binding tests and allocation test.
  The broader test lint run flagged existing `expect` and `panic` uses in
  the build-identity tests and their included build helper.
- Local logs and JSON observations are under `target/cow-local/`. These
  are development results. No macOS execution, clean successor
  qualification or hosted release acceptance is implied.

A hard bound on library-owned bytes still requires reservations before
allocation, a defined rejection path and accounting for concurrent work
and temporaries. A hard process limit requires host isolation and a
recovery policy. Keep both safety limits and check both macOS profiles
before treating the historical failure as resolved.

## Successor review

The isolated successor starts at `c1c239d`. Its scope excludes the
diagnostic macOS workflow, mapped-copy experiment, Pyodide work and
separate reduction and concatenation optimizations. The development
measurements above belong to the earlier checkout.

Review reproduced a partial update when the second paired index was
invalid. The first value became 77 and the ledger registered an extra
backing. With the repair, validation fails before any value changes.
Empty slices, empty in-place operations and all-false masks also used
to allocate a complete private buffer. The native regression now checks
for zero new backings, including a strided mask with true values outside
the selection, and exactly one allocation on the following real write.

Overlapping assignments and ufunc writes use fallible snapshots. The
allocation test denies the snapshot and the first private allocation
separately, then checks that a retry through a view succeeds. FFT output
publication avoids the previous conversions and additional full-size
snapshots after detachment. The paired output check covers adjacent
destinations with nonzero offsets and rejected overlapping outputs.

### Windows successor checks on December 15

With Node 22.22.3 and 24.15.0, each in debug and optimized builds,
the isolated code passed all 60 ordinary trials and all 60 instrumented
trials. The original ten batches, three turns and both strict limits
remain in force. Sampled maxima were 434.08 MiB RSS and 55.64 MiB
growth for ordinary builds, 434.14 MiB and 55.66 MiB with the ledger.
Each read-only batch registered four wrappers and one physical backing.
All eight combinations also passed the separate mutation checks.

One replay of each of five diagnostic schedules per combination of
runtime and profile confirmed the expected counts. The read-only burst
peaked at 320.61 MiB. Writing every copy still reached **980.23 MiB**
without intermediate turns. These diagnostic schedules cannot establish
a process-wide bound or qualify macOS.

The diagnostic Rust suites passed 835 tests in each profile, including
the four selected integration targets. The no-default-features library
and allocation tests passed 796 tests. Formatting, workspace Clippy,
allocation and example Clippy, binding test Clippy, package platform,
type, API, documentation and compatibility checks passed. Local review
logs are stored outside the candidate under `target/cow-review/` in the
development checkout. The first temporary release test directories
omitted the public API fixture. Restoring it from the candidate resolved
the import failure. All 13 focused Vitest suites passed 924 tests in
each of the four ordinary build and runtime combinations.

These are focused pre-commit checks. Run the [clean A3 matrix](alpha-candidate-preparation.md#52-ordered-verification-matrix)
on the immutable successor before using it for release qualification.

## macOS page lifetime after copy-on-write

At `3707c4c`, [the macOS trials](https://github.com/valerypopoff/ndarx/actions/runs/49389101496)
registered one 57,600,000-byte backing per rapid-copy batch. All six optimized
ledger trials dropped from six live backings to one at batch seven. RSS
remained near 497 MiB through batch ten. The 8 MiB pool cutoff excludes
those buffers. Returning a vector to the allocator does not guarantee a
drop in resident pages.

On macOS the native binding copies Float32, Float64 and Int32 inputs above
8 MiB directly into private anonymous mappings. A write that separates a
large shared owner uses the same allocation policy. Views keep the logical
owner alive and unmodified copies keep the physical mapping alive. The
last release unmaps it. Existing owned vectors retain their allocator.
Mapping failure returns a value error before replacing any shared data.
Neither the reporting schedule nor the pressure limits change.

For the separate diagnostic build described in [testing](testing.md#focused-macos-memory-investigation),
run each control in a new process after the ordinary and ledger trials.

```sh
node --expose-gc scripts/diagnose-page-reuse.mjs heap
node --expose-gc scripts/diagnose-page-reuse.mjs import
```

Both retain six last copies twice. The heap case fills vectors with ones.
The import case copies the same values from a typed array. Compare RSS
after all backings have been finalized, then after allocating again.
Forced collection isolates page release from scheduling. It cannot qualify
the ordinary workload or bound memory while owners remain live.
