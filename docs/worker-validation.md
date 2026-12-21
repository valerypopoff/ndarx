# Batch worker validation

Use this guide for [the persistent worker](../examples/batch-preprocessing/README.md).
[compute.mjs](../examples/batch-preprocessing/compute.mjs) owns the projection
strategy. [Memory measurements](native-memory-ownership.md#mixed-summaries-under-load)
record results for individual revisions. See [testing](testing.md#native-memory-controls)
for the separate native release limits.

## Batch memory and recovery

### Standalone application check on Windows x64

The 21 December development run used an installed native app with addon
SHA-256 prefix `f69e15eb4c81`. The extended schedule processed 300 jobs
per row below. All value checks passed on the first worker generation.
Reported growth is RSS at job 300 minus RSS at job 20.

| Node | Input | Peak RSS (MiB) | Growth (MiB) |
| --- | --- | ---: | ---: |
| 22.22.3 | Float32 | 350.7 | −57.6 |
| 22.22.3 | Float64 | 374.3 | 25.8 |
| 24.15.0 | Float32 | 365.6 | −57.0 |
| 24.15.0 | Float64 | 397.1 | 29.4 |

On the same installation, 100 wide Float64 summaries (250,000 × 8 to
32 outputs) reached process high-water marks of 355.7 and 319.2 MiB on
Node 22 and 24. RSS changed by −0.2 and −1.7 MiB from job 20 to 100.
The alternating `--load-control` schedule ran six processes per Node major,
four concurrently. Their largest individual peaks were 358.7 and 382.7 MiB.
All wide and mixed runs rejected both injected faults and recovered on
the original worker. The mixed digests matched across launch orders.
Raw local reports live in `target/check-28f/`. These are memory and
correctness checks. Other work ran on the host during the checks.

### Reproduce the extended schedule

After [building](development.md#building), run the client tests, then
the native soak on both Node majors. Each extended run mixes 300 jobs.
Omit `--extended` for the original 100-job schedule. Keep GC unexposed.

```sh
node --test examples/batch-preprocessing/client.test.mjs
node examples/batch-preprocessing/soak.mjs float64 --extended
node examples/batch-preprocessing/soak.mjs float32 --extended
```

Each job owns the worker until completion. Reject nonfinite results,
including late failures, then service the queued request on the same
generation. Verify caller input hashes, precision and exact output shapes.

### Block limits

Let `F` be features, `O` outputs and `B` the number of dtype elements
in 4 MiB. The limits below bound temporary payloads. They exclude other
live arrays, runtime memory and pending finalizers. Wasm uses whole
projections.

| Native projection | Row limit in `projectionBlockRows` |
| --- | --- |
| Wide summary (`O > F`) | All rows. Group output columns when eligible. |
| Other summary with `rows × (2F + O) ≤ B` | All rows. Reduce the product directly. |
| Linux summary normalizing streamed Float64 rows in place | `max(1, floor(B / max(2F, F + 2O)))` |
| Remaining jobs, including full responses | `max(1, floor(B / (2F + 2O)))` |

Treat the row count as a maximum. For blocked jobs, split the final
two blocks as evenly as possible if the remainder has one row or
fewer than `32 ** 3` multiply-add terms (`rows × features × outputs`
in the remainder). The pinned faer backend can switch to a vector or
small matrix kernel at those boundaries. This changes rounding even
for identical rows. Leave all earlier boundaries, block count, row
order and yields unchanged. Advance by the rows actually processed.
Keep the repeated-row tests for full scores and summary extrema when
upgrading faer. A one-row capacity or very few rows can still force
a small product. The API makes no bitwise portability guarantee.

### Input statistics

Compute global statistics before projecting. A group always spans
complete columns. Fall back to a whole import if one column cannot fit
or the two assembled statistic vectors would exceed 4 MiB.

| Dtype | When to group | Workspace and reduction |
| --- | --- | --- |
| Float32 | Summary with `O < F` and more than 4 MiB of input | Pack up to 4 MiB column-major, reduce on axis 1, then import the row-major input. |
| Float64 | At least 32 MiB of input for full jobs or summaries with `O ≤ F` | Pack up to 16 MiB row-major, reduce on axis 0 and stream the projection rows. |

Condition only the private snapshot. Tiled conditioning visits complete
rows in groups of at most 4,096 elements. After a column varies, later
tiles still update its absolute peak. Carry each column's compensated
sum across tiles in row order. Multiplying by the exact reciprocal of
the power-of-two unit preserves the scaling, including at `2 ** 1023`.
Subtract the residual mean before **dividing** by the measured standard
deviation. Keep Float32 sums, corrections and origins in binary64 through
the final write. Use the ordinary scan if a row exceeds a tile.

On Linux, `canReuseRows` requires a streamed Float64 summary whose scores
fit a single import. Advance two independent column sums together and
handle an odd column separately. Yield two event-loop turns before
allocating the statistics workspace and detach it after the last group.
For eight features and two columns per statistics group, yield and
allocate after computing the origins. The final conditioning pass fills the
first pair in that same workspace. Keep the snapshot in row order and
pack the other three pairs after each preceding import and reduction.
Normalize the current rows in place and import just that view once.
The feature import stays within 2 MiB. At one million rows with eight
features and two outputs this gives 31 blocks of at most 32,768 rows.

### Summary scores

For blocked summaries, assemble scores in the private snapshot. In
Float64, writing through `end × O` cannot overwrite unread values
starting at `end × F`. Float32 assembles contiguous columns and requires
an independent row-major input. Preserve row order for the final mean
and population standard deviation. Never merge block means or deviations.

- Float64 reuses the statistics workspace to pack score groups when
  outputs exceed its capacity. With streamed inputs, validate scores and
  update extrema together. Keep the last equal value, including signed
  zero, with `<=` and `>=`.
- Float32 imports contiguous groups of up to 16 MiB when one column
  fits and four result vectors fit in 4 MiB. Otherwise import all scores.
- Detach private buffers after the last owning import. Preserve full
  responses and the caller's original arrays.

For [wide native summaries](native-memory-ownership.md#wide-native-summaries),
`scoreBlockColumns` caps the product at `floor(16 MiB / (rows × itemSize))`
columns when outputs outnumber features and scores total at least
28 MiB. Project all columns together for smaller scores or when
fewer than two columns fit, features exceed rows or the four response
vectors together exceed 4 MiB. Limiting features to rows keeps a copied
weight slice no larger than the product. This policy leaves full jobs,
Wasm and the staged paths above unchanged.

For grouped projections, normally discard the private snapshot once the
native input import owns a copy. Condition inputs of at least 16 MiB
in tiles. Compute statistics and normalize once. Multiply by
contiguous copies of the matching weight columns and keep the complete
row order for every reduction. For Float32 compute `W.T @ Z.T` so the
result already has the layout for axis 1. Float64 uses `Z @ W` and axis 0.
If the last group would contain one column, include its predecessor
and overwrite that predecessor's result. A single-column multiplication
can take a vector kernel with different rounding.

For Linux Float64 wide summaries with less than 16 MiB of input and at
least four full output groups, use the same paired sums as narrow row
reuse, finish conditioning without packing and normalize in the snapshot.
Drop the native input reference after feature statistics, before the
normalized import. Yield twice
before normalization and before each multiplication, then once after
each product before reducing. Release the normalized input reference
and yield twice after the final group. Other grouped projections yield once
between groups. Grouped wide products need no score reimport. Verify
`projectionColumns`, zero `scoreImportMs` and zero `maxScoreImportBytes`.

## Installed checks

Use [ordinary local installations](../examples/preview-consumer/README.md)
in fresh directories. In the commands below, replace the consumer paths
with those installations. Keep their archives and receipts together.
Use the same Node executable and thread settings on both sides. Run
timing, memory and diagnostic schedules separately.

### Summary worker latency

The [timing diagnostic](../benchmarks/summary-worker-timing.mjs) checks
`local-consumer.json`, archives, native binary and worker files. Only the
computation module may differ among the live example modules. Use a new
output path for each Node version.

```sh
node benchmarks/summary-worker-timing.mjs target/before/consumer target/after/consumer target/worker-timing
node benchmarks/summary-worker-timing.mjs --thresholds target/before/consumer target/after/consumer target/switch-timing
node benchmarks/summary-worker-timing.mjs --float64-imports target/before/consumer target/after/consumer target/import-timing
node benchmarks/summary-worker-timing.mjs --wide target/before/consumer target/after/consumer target/wide-timing
```

`--thresholds` brackets the whole-projection cutoff. `--float64-imports`
brackets the 32 MiB input switch at 524,284 and 524,288 rows with eight
features. `--wide` tests the 28 MiB score switch and uneven groups.
Each timing process warms one native worker with three jobs, then submits one
request at a time. The caller's `endToEndMs` includes synchronous admission,
the private input copy and reply validation. It excludes fixture generation,
worker startup after warmup and the independent result checks. Worker
numerical time is `computeMs + exportMs`. Import and transpose times are already
included in compute. Keep the recorded warmups out of the six measured
rounds. Compare matching shapes, precisions and Node versions only.

Check rounding separately with the [irregular input probe](../tests/support/wide-summary-digests.mjs).
Use the same native build, Node executable and thread settings for both
workers. Compare the parsed JSON arrays exactly. Repeat the wide
comparison for `float32`. Select the actual implementation via the
consumer path.

```sh
node tests/support/wide-summary-digests.mjs target/before/consumer float64 whole
node tests/support/wide-summary-digests.mjs target/after/consumer float64 grouped
node tests/support/wide-summary-digests.mjs target/before/consumer float64 narrow
node tests/support/wide-summary-digests.mjs target/after/consumer float64 narrow
```

The probe hashes the inputs, full projection and four summary vectors
for 16 Float64 and 14 Float32 cases. It checks nonzero offsets into
typed arrays, large translations, tiny scales, uneven column groups
and fallback for tall matrices. The five additional Float64 cases cover
the four-group cutoff, the 16 MiB input limit and singleton tails.
Use `grouped` for both consumers when comparing two grouped workers.
The separate Float64 `narrow` mode checks 16 additional cases across
input streaming, workspace reuse and whole-column cutoffs. Compare
two workers with the same grouping policy for that mode. Generate
weights from seeded integers scaled by a power of two. Historical runs used `Math.sin`, which can
produce different input bytes across architectures. Match input digests
before comparing results. Different hosts can select different matrix
multiplication kernels.

### Recovery and wide-only timing

Run memory checks separately. The recovery script accepts `--narrow`
for one million rows and two outputs. `--boundary` and `--tail` retain
the former eight-output cutoff and four rows above it. Use `--shape`
with a multiple of four rows through one million, then 2, 8, 11, 16 or
32 outputs. Keep the projected matrix inside the 64 MiB request limit.
Append `--extended` to run twenty summaries instead of four. Compare
the process high-water mark, sampled peak and post-drain RSS before
failure injection. The process high-water mark includes startup and
fixture generation. See the [switch comparison](benchmarking.md#summary-block-activation).

```sh
node tests/support/worker-normalization-recovery.mjs target/after/consumer float64 --shape 21844 8 --extended
node tests/support/worker-normalization-recovery.mjs target/after/consumer float64 --shape 21848 8
node tests/support/worker-normalization-recovery.mjs target/after/consumer float64 --shape 250000 32 --sustained
```

The sustained report includes `latency.endToEndMs` in submission order
for all 100 summaries. For jobs 21–100 it reports the median, nearest-rank
95th percentile (76th of 80) and their difference in milliseconds.
Recovery jobs are excluded. Compare this gap as well as the absolute tail
time. A lower median alone can leave large spikes. Run the timing series
without competing benchmarks or a diagnostic subscriber.

For a second timing check, alternate the two implementations in one
process. Use consumers with the same client, contract and request
generator. Record the worker and native binary hashes for each.

```sh
node tests/support/paired-summary-latency.mjs target/before/consumer target/after/consumer
```

Each of two fresh processes keeps both native workers alive and sends
one request at a time. Each worker receives the same 100 Float64 wide
summaries (250,000 rows, eight features and 32 outputs). The first
worker changes each round and the second process reverses the starting
order. Check the per-worker median, p95 and gap for jobs 21–100. The
script verifies the input and output hashes and the worker generations.
Use separate processes for RSS because both workers share a process
high-water mark here. See the [tail latency measurements](native-memory-ownership.md#tail-latency-of-wide-summaries).

Repeat on both consumers and precisions. For sustained memory checks
require a process peak below 1 GiB and growth below 128 MiB from job
20 to 100. Compare `summaryHighWaterBytes`, sampled `summaryPeak` and
the final RSS separately. After sampling, the harness queues valid work
behind a constant column and a late overflow. Verify both rejections
and subsequent results on the same worker.

## Alternating narrow and wide summaries

One worker alternates Float64 summaries of eight features, one request
at a time. The narrow job uses one million rows and two outputs. The
wide job uses 250,000 rows and 32 outputs. The caller retains both fixtures.
Negating the narrow weights distinguishes its results from the first two
wide scores.
Each comparison runs all four combinations of starting shape and
implementation order in fresh processes. Check both the analytical
reference and exact per-shape digests across runs.

Use [the alternating driver](../tests/support/alternating-summaries.mjs)
with matching application files except for the computation under test.
Use a fresh report directory for each command. `--fixed-rows` sets both
shapes to 250,000 rows. `--bindings` compares distinct native binaries
with identical workers. Record both hashes separately for combined changes.

```sh
node tests/support/alternating-summaries.mjs target/before/consumer target/after/consumer memory target/mixed-memory
node tests/support/alternating-summaries.mjs target/before/consumer target/after/consumer timing target/mixed-timing
node tests/support/alternating-summaries.mjs target/before/consumer target/after/consumer memory target/fixed-memory --fixed-rows
node tests/support/alternating-summaries.mjs target/before/consumer target/after/consumer timing target/fixed-timing --fixed-rows
node tests/support/alternating-summaries.mjs target/before/consumer target/after/consumer memory target/native-memory --bindings
node tests/support/alternating-summaries.mjs target/before/consumer target/after/consumer memory target/native-load --concurrent-bindings
node tests/support/alternating-summaries.mjs target/before/consumer target/after/consumer memory target/mixed-load --concurrent
node tests/support/alternating-summaries.mjs target/before/consumer target/after/consumer memory target/contract-load --concurrent-contract
```

Memory mode keeps each request's `endToEndMs` and records RSS after
each response and one event-loop turn. It discards the first ten pairs
for timing and sums the two consecutive response times in each of the
remaining 40 pairs. It reports the per-process median, nearest-rank p95
(38th ordered pair), p95 minus median and maximum. Take medians of these
statistics independently across processes.
The peak is the process high-water mark through job 100, including both
fixtures. Compare jobs 20 and 100 within a process so the shape matches.
Check the last sample for each shape separately. A peak of 1 GiB or
growth of 128 MiB fails the run. After sampling, queue valid requests
behind a constant column and a final-column overflow, and verify the
same worker still returns both summaries.

Use `--concurrent` for a controlled load comparison of two workers with
the same native addon. Each of two rounds launches four fresh processes
together, one of each implementation for each starting shape. Each
process still owns one persistent worker, both fixtures and its own
memory counters. Reverse the consumer arguments and use a new directory
for the repeat. Map results by the recorded hashes in `setup.json`.
Concurrent reports also include wall-clock request start and finish
times to locate overlapping stalls across processes. They record the
same stage timings as `--load-control`. Sum `conditionMs` and
`columnPackMs` per job before comparing medians because the first
pair can be packed during conditioning. Use the client's
monotonic timer for durations. The four processes compete for resources
and finish independently.
Allow memory for all four. Keep this test separate from isolated timings.

Use `--concurrent-bindings` to compare distinct native builds under the
same load with identical workers and input checks.
Use `--concurrent-combined` only to measure the net effect of changing
both the native build and `compute.mjs` after testing them separately.
For a suspected starting-shape regression, replace that flag with
`--concurrent-crossover`. The two standard rounds launch the first
consumer in slots 1 and 4. The crossover adds two rounds with the
consumers reversed, so each build starts with each shape once per
launch slot. `launchSlot` records parent launch order, which may differ
from OS scheduling order. Each of the 16 processes runs 150 pairs,
discards ten for timing and compares RSS at jobs 20 and 300. The p95
is pair 133 in sorted order. Compare `byFirst.wide` and `byFirst.narrow`
in `summary.json` and inspect individual reports before attributing
a difference to the first job. The same memory and recovery checks apply.

Use `--concurrent-contract` to vary only `contract.mjs` with identical
compute, client, worker, shared conditioning and native binding. For
both consumers use the same instrumented controller and worker. The
`handoff` report compares all 40 warm pairs with the three slowest by
end-to-end time. Sum each interval across both jobs before taking
medians. `validationMs` combines both input checks. Subtract the worker
check from `workerMs` to get `workerAfterCheckMs`. Delivery timers include
scheduling. The separate diagnostic CPU interval begins inside compute.

For numerical profiling, use `--load-control` on one worker or
`--concurrent` on two workers with matching timers. The `handoff`
summary includes `featureReductionMs`, `normalizeMs`, `matmulMs` and
`scoreReductionMs` within `workerAfterCheckMs`. These measure elapsed
time around the arithmetic, including allocation inside the calls.
They exclude input conditioning, weight slicing, imports, exports and
explicit cleanup turns. The slowest three pairs are selected by total
latency, so each stage describes the same jobs. Check both p95 and
the within-process gap from median to p95. `narrowConditionMs` and
`wideConditionMs` separate input preparation by shape on those pairs.

The feature and score totals include individual mean and standard
deviation calls. Score totals also include separate minimum and maximum
calls when present. Compare matching reductions using per-pair sums
before computing medians. Summing the medians can give a different result.

Timing mode warms up three pairs and measures twelve pairs per process.
Each pair time sums two end-to-end request times. Take the median of
the process medians separately for narrow, wide and combined latency.
Keep the individual JSON reports alongside `summary.json` to inspect
run order and variability.

### Isolating contention and native cleanup

Use the same worker and native source for both runs. Build the normal
consumer first. For the Linux diagnostic run, make a separate copy and
replace its loaded addon with the result of
`cargo build --locked --release -p ndarx-node --features benchmark-diagnostics`.
The driver checks the loaded binary and records its hash. Use a Node build
with `process.threadCpuUsage` and readable `/proc/thread-self/schedstat`.

```sh
node tests/support/alternating-summaries.mjs --load-control target/ordinary/consumer target/load
node tests/support/alternating-summaries.mjs --diagnose target/diagnostic/consumer target/trace
```

Each run brackets four concurrent processes with two isolated ones,
balancing the starting shape. Each process runs the same 100 jobs and
recovery checks. Use `--load-control` for ordinary latency and RSS.
[Diagnostics](../tests/support/mixed-diagnostics.mjs) compare all 40 warm
pairs with the three slowest by end-to-end time. The worker samples
thread CPU, runnable wait and native counters from `received` to
`exported`. GC durations cover the union of observed event intervals
inside those windows. The native timer covers charged wrapper destruction
and ledger updates before the V8 adjustment. Inter-job cleanup is reported
separately. These times can overlap. Never add them to estimate latency.
See [the Linux measurements](native-memory-ownership.md#worker-time-under-contention).

### Checking long-run retention

Append `--retention` to either single-build command above to run one
isolated wide-first worker for 600 alternating pairs. Use a fresh output
directory for each run. The original memory limits still apply from
job 20 to job 1,200. Timing excludes the first ten pairs. The six
200-job windows in `summary.json` include startup so an early step
is visible. Each window reports minimum, median and maximum RSS in bytes
after each shape separately. In wide-first order the growth check
compares two narrow responses.

The diagnostic windows also record native live and pooled capacity,
live wrapper count, worker heap and ArrayBuffer bytes at compute entry.
The current snapshot is already present and cleanup from the previous
job may still be pending. Compare the same shape and phase across
windows. These counters overlap and do not sum to RSS. Check the raw
samples in `0.json` before attributing a rising endpoint to retention.

## Diagnostic builds

Use disposable copies only. A trace shows registered capacity and
process high-water marks at phase boundaries. A rise can occur anywhere
between samples. It cannot identify individual live allocations.
Keep diagnostic builds out of package checks and timings.

Append `--trace` to the extended recovery command against the native
diagnostic copy below. The [subscriber](../tests/support/trace-summary-worker.mjs)
observes `ndarx.batch.projection`. Inspect `columnGroup` after statistics
imports, `blockImported` within each projected block and `scoreGroup`
before reducing each group. `exported` marks the final export. Keep
`columnPackMs` and `transposeCopyMs` inside compute, `scoreImportMs`
inside import and extrema checks inside `finiteCheckMs`.

### Single-pass normalization experiment

The [single-result comparison](native-memory-ownership.md#single-pass-normalization-prototype)
uses a raw `__ndarxNormalizeColumns` binding available only with
`benchmark-diagnostics`. Both JS entry points omit it. Ordinary builds
omit the raw binding too. Run the following tests for edge values,
strides, shared owners, precision, allocation failure and recovery.

```sh
cargo test --locked -p ndarx-core --features benchmark-diagnostics normalization -- --nocapture
cargo test --locked -p ndarx-core --no-default-features normalization
```

For a Windows x64 comparison start with a freshly prepared ordinary
[local consumer](native-memory-ownership.md#installed-process-memory)
at `target/normalization/consumer` and an unused destination. Use a
disposable copy so its diagnostic binaries cannot be mistaken for the
archives recorded by the installer. These commands assume PowerShell,
the default Cargo target directory and a relaxed-SIMD-capable host.

```powershell
$d = 'target/normalization-test'
New-Item -ItemType Directory -Path $d
Copy-Item -LiteralPath target/normalization/consumer -Destination "$d/consumer" -Recurse
$p = "$d/consumer/node_modules/ndarx"
cargo build --locked --release -p ndarx-node --features benchmark-diagnostics
Copy-Item target/release/ndarx_node.dll "$p/ndarx.win32-x64-msvc.node"
$savedFlags = $env:RUSTFLAGS
try {
  $env:RUSTFLAGS = '-C target-feature=+simd128,+relaxed-simd'
  wasm-pack build crates/wasm --target nodejs --out-dir "../../$d/wasm" --out-name ndarx_wasm_relaxed_simd --locked --features benchmark-diagnostics
} finally {
  $env:RUSTFLAGS = $savedFlags
}
Copy-Item -LiteralPath "$d/wasm/ndarx_wasm_relaxed_simd.js","$d/wasm/ndarx_wasm_relaxed_simd_bg.wasm" -Destination "$p/wasm-dist"
node tests/support/compare-normalization-memory.mjs "$d/consumer"
```

Repeat the last command with each Node executable. It emits 48 records
per major and fails if intermediate or final digests disagree within a
case. Compare `peaks.export` in bytes for the same tier, dtype and layout.
The additional exports for verification occur after that reading.

### Persistent worker normalization comparison

The [three-variant comparison](native-memory-ownership.md#persistent-worker-normalization)
used an earlier worker. The [preparation script](../tests/support/prepare-normalization-workers.mjs)
matches a two-statement subtraction and division sequence ending in
`const z`. The current worker returns the division directly and also
supports in-place row normalization. The script rejects this source with
`worker normalization changed`. Reproduce the original comparison only
with the matching historical checkout and diagnostic binaries.

For current changes, use the [installed timing and digest checks](#summary-worker-latency)
and [mixed workload](#alternating-narrow-and-wide-summaries).
