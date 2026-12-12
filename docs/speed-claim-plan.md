# Speed evidence and historical execution packets

**Reconciled 2026-10-23:** current source has no accepted competitive speed
percentage. [plan.md](../plan.md) and the [current performance plan](competitive-improvement-plan.md#performance-answer-and-optimization-rules)
own execution. The historical packets below retain protocols and results;
local installed-package decisions can proceed without a seven-platform A4 bundle,
while protected/public release evidence still requires its original provenance.

## Historical status at the September update

**Updated 2026-09-27; S0 DONE, S1 source complete but artifact smoke OPEN,
S2 `f48e534` clean-SHA A3 complete but no A4 for it, S3–S6 OPEN.
The current local-first output-copy experiment is report-only and reopens A3
for any eventual candidate. No new hosted run is scheduled during this
optimization window.** This packet answers how the *supported Node.js
Float64 product* performs against matched NumPy, `numpy-ts`, and a TypedArray
reference. It does not attempt to calculate a percentage of all NumPy APIs,
turn an experimental export into a supported operation, or make speed a new
prerequisite for the already-scoped no-speed-claim alpha. The historical
September 5 NumPy report and September 14 checkout peer smoke remain diagnostic
history, not current-source verdicts.

The execution owners and existing gates are [candidate delivery](alpha-delivery-plan.md),
[benchmarking](benchmarking.md), and the [Q1–Q5 performance queue](../plan-history.md#immediate-execution-queue).
This page owns the *missing connection* between them: obtain a current,
artifact-bound answer first, then decide whether a narrowly advertised speed
claim or an optimization is justified. Record every artifact SHA, attempted
run, failed preflight and inconclusive result; never splice observations from
different source revisions or package sets.

## Local-first cost gate (2026-09-26)

The maintainer has paused repeated GitHub Actions rehearsals because they
consume paid minutes. Develop and diagnose on Windows x64/Node 22 native and
forced-Wasm first; use the pinned local NumPy environment and isolated
benchmark-local peers for report-only comparisons. Do not dispatch A4 on every
source repair. After correctness, memory and the selected local workflow are
stable, freeze one exact SHA, repeat A3, and request a separate decision before
one non-publishing A4 run. This changes execution order, not A4's release gate
or the absence of independent A5 testers.

The first measured local workflow bottleneck is owned output conversion, not
the stable Add facade. Previously `toTypedArray` boxed the native decoded
vector into JS numbers and then copied it into a typed array. The first
optimization wrapped a Rust-owned external ArrayBuffer and gave large speed
gains, but Node rejected transferring that buffer with `structuredClone`.
That prototype is **rejected**: its two-pair 14-case A/B/B/A profile under
`target/local-first-full-*.json` is historical diagnostic data, not the
performance of the current implementation or an accepted S5 result.

The corrected native path copies decoded values once into a JS-owned buffer;
Wasm copies out of growable Wasm memory. Native and forced-Wasm tests now
verify Float64 type, copy ownership, C-order traversal, special values and
transfer/detachment. A fresh checkout-only A/B/B/A five-case smoke (A = exact
clean `f48e534`, B = current dirty transferable build) found the following
warm-median gains:

| Case | A/B pair 1 | A/B pair 2 | Scope |
| --- | ---: | ---: | --- |
| Add 100K | 4.57× | 4.56× | Repeatable owned-output workflow gain |
| concatenate 2x100K | 4.04× | 4.38× | Repeatable owned-output workflow gain |
| matmul 256 | 2.93× | 3.05× | Directional; candidate rounds exceed 5% MAD |
| scalar sum 100K | 0.98× | 0.98× | No intended change; all rows noisy |
| inline preprocess 1K | 1.32× | 1.54× | Inconclusive; all rows noisy |

The current transferable build also completed one report-only full 14-case
profile with all correctness oracles passing; this is not a paired full-profile
speed verdict. Its maximum sampled RSS growth was 407 MiB (the 10M-sum case),
below the diagnostic 512 MiB bound. The faster calibrated 100K output batches
can sample more RSS than the old build because they execute more calls per
fixed-duration batch; this is not a fixed-call leak comparison. Native and
forced-Wasm alpha memory checks also passed on the corrected build; their
local reports are `target/local-first-transferable-{native,wasm}-memory.json`.
Current original timing reports are
`target/local-first-transferable-abba-{a1-f48e534,b1,b2,a2-f48e534}.json`
and `target/local-first-transferable-full-r1.json`.

The earlier eight-case checkout NumPy canary is from the rejected prototype
and ran with elevated host load; it cannot settle the current 100K Add kernel.
Idle CPU later rose to 33–51%, so the quiet-host old/new NumPy packet remains
unrun. All checkout peer reports are `reportOnly` and not retained archives.
Do not promote S3/S5 to DONE until source freeze, retained-package/absolute-
memory checks and quiet-host NumPy preservation evidence exist.

### Quiet-host checkout diagnostic (2026-09-27; not S3 acceptance)

The maintainer authorized a temporary WSL/Docker shutdown. `docker desktop
stop` stopped three running Rivet development containers; `wsl --shutdown`
then stopped Ubuntu and docker-desktop. Total CPU utilization while the host
was otherwise idle sampled 24–35% before shutdown, 0–11% in 12 samples
afterward, and 0–2% in eight post-run samples. No builds, tests, installers,
other benchmarks or GitHub Actions ran concurrently with timing. Docker/WSL
were left stopped. These external pre/post samples do not establish continuous
host-load or power/thermal control; the workflow report itself records those
controls as `not-observed`.

On a clean source checkout at `62b794f7c53937b199de5a56840ff8bfc3e38a51`,
three independent 12-round eight-case comparison processes passed the pinned
Python preflight and correctness checks. Host: Windows x64, Intel Core Ultra 5
245KF, Node 22.22.3, native binding; Python 3.12.10, NumPy 2.5.3,
scipy-openblas 0.3.34.106.0. Both sides used fixed-one-thread policy, and
NumPy's observed OpenBLAS pool had one thread. Percentages below are ndarx
throughput as a percentage of NumPy throughput: median of the three report
ratios, with their min–max range. These are **checkout-only diagnostics**, not
retained-release evidence or public performance claims.

| Allocating/scalar-result case | Local percentage of NumPy | Interpretation |
| --- | ---: | --- |
| Add 100K | 15.4% (14.4–15.7%) | Clear small bulk-Add deficit |
| Add 1M | 172.0% (171.9–173.7%) | Large-size advantage under this lifecycle |
| sum 100K | 181.3% (178.4–185.4%) | Advantage |
| sum 1M | 143.6% (141.1–144.7%) | Advantage |
| sum 10M | 199.7% (196.7–199.9%) | Advantage |
| concatenate 2×100K | 114.5% (110.7–117.7%) | Modest advantage |
| matmul 256² | 70.4% (70.3–70.7%) | Below the intended 80% local target |
| matmul 512² | 85.3% (84.9–85.5%) | Above 80%, below parity |

Original reports: `benchmarks/reports/current-numpy-62b794f-local-{1,2,3}.json`
(ignored local files). All record `claimEligibility.eligible: false` because
they are checkout runs with a custom current-alpha manifest and no established
complete source/artifact match, not validated retained archives. The scorecard
excludes output conversion; it cannot by
itself prove a `toTypedArray` speed gain or rule out its lifecycle costs.

One sequential, full 14-case peer/workflow diagnostic on the same quiet host
passed all correctness oracles with three fresh processes per peer/case. Its
original report is `benchmarks/reports/workflow-full-62b794f-local-quiet.json`
(ignored local file, `reportOnly: true`). For warm complete tasks, ndarx was
104% of `numpy-ts` on Add 100K, 122% on concatenate 2×100K, 189% on
matmul 256², and 312% on inline 100K-row preprocessing. Against the plain
TypedArray reference, it was 14%, 10%, and 55% respectively on Add 100K,
concatenate 2×100K, and inline 100K-row preprocessing; the reference is a
handwritten operation/workflow, not a drop-in ndarray library. The inline
1K/10K workflow rows had 20.5%/11.9% ndarx MAD and are not stable speed
decisions. Worker timings include worker creation, clone and termination;
they must not be substituted for inline operation ratios.

**Local disposition:** retain the transferable JS-owned typed-output path
provisionally. Its preceding two-pair A/B/B/A smoke showed a repeatable
4.56–4.57× complete Add 100K output-task gain and 4.04–4.38× concatenate
gain over `f48e534`, and native/forced-Wasm copy, ownership and detachment
checks passed. The newly clean source's complete peer profile passes all
oracles; the operation-only NumPy result still exposes a separate 100K Add
deficit. This is not S5 acceptance: there is no matched old/new NumPy
operation-only pair or exact-archive/absolute-memory acceptance packet.
Investigate the 100K allocating Add boundary and complete output-copy cost
before selecting a one-owner optimization; preserve the strong large Add,
reduction and concatenate rows. S3 remains OPEN until the exact archive set,
three retained reports and evaluator exist, and S5 remains OPEN.

## Next local packet: isolate and improve 100K Add

Historical next packet, now deferred behind the current artifact baseline.
Reopen only with new causal evidence; this heading is retained for old links.

**Status: PARTIAL read-only diagnosis; timing decision OPEN.** This is a bounded local Q3/S5 experiment,
not permission to mark S3/S5 DONE or to run paid A4. The measured target is
stable Float64 allocating Add on 100K contiguous elements: 14.4–15.7% of
NumPy 2.5.3 throughput (three fixed-one-thread checkout processes). The
separate complete-output workflow is 14% of a handwritten TypedArray loop;
that task includes `toTypedArray` and cannot be subtracted from the operation
scorecard. Add 1M (171.9–173.7% of NumPy), all three sum sizes, concatenate
2×100K, and current matmul are explicit preservation rows. The existing
transferable typed-output implementation stays in place unless matched
evidence identifies a better *JS-owned, independently copied* replacement.

1. **Freeze the local control before another source edit.** Preserve the three
   original NumPy reports and full workflow report above, manifest bytes,
   `62b794f` source and native/JS/Wasm artifact identities, compiler/Node,
   observed one-thread OpenBLAS pool, and pre/post idle CPU. Save any new
   output under a fresh ignored path; do not overwrite or splice old runs.
   Build isolated, complete baseline and candidate package roots before timing
   so the benchmark checkout is never rebuilt between A/B measurements. An
   A/A comparison of identical package bytes in separate fresh processes must
   establish the noise floor. If provenance, correctness, host quiet, or the
   A/A control fails, stop the timing decision and retain the failed attempt.
2. **Locate the 100K crossover without changing production code.** Use the
   current scorecard's allocating Add 100K and 1M plus a report-only
   `benchmarks/diagnostic-slices.mjs` neighborhood around 100K/131072 and
   250K; keep fixtures, output lifetime, byte cap and thread policy matched.
   Run `bench:add:layers` at 1K/100K/1M for stable, experimental and raw
   allocating Add under both `latest` and fixed `batch` retention, then its
   separate preallocated group. Use complete 12-round balanced schedules,
   both 100K→1M→100K and reverse size order, and the documented batch-40/41/42
   controls only if a transition/pool effect appears. Record per-layer ns/call,
   raw rounds, MAD, allocation cap/count, sampled absolute RSS and setup/GC
   policy. Do not compare a preallocated/raw result directly with NumPy's
   allocating public result or interpret sampled RSS as peak memory.
3. **Choose one owner from a falsifiable decision tree.** A stable-only gap
   points to `js/stable-api.ts` metadata/validation; a shared stable and
   experimental gap above raw points to the JS adapter/N-API boundary in
   `js/loader.ts` and `src/lib.rs`; a raw allocating gap that disappears with
   preallocation points to result allocation/finalization in
   `crates/core/src/ndarray.rs` or `pool.rs`; a gap remaining in the core
   operation points to the contiguous path in `crates/core/src/ufunc.rs`.
   Only then use the existing `add_lifetime`, `pool_transitions`, or
   `preallocated_layout` Rust probes needed to discriminate the two surviving
   hypotheses. If operation-only Add is healthy but the complete task is
   slow, profile `toTypedArray`/copy separately; keep transfer/detachment
   semantics. Record one predicted effect and one result that would falsify
   it before editing. If the owner is `pool.rs`, fold the change into Q2's
   already-open matched policy/RSS decision rather than launching a second
   pool experiment. Do not bypass Q1's prerequisite for Q2.
4. **Make at most one production-path change per candidate.** Reuse the
   existing kernel/adapter API and preserve output ownership, aliases,
   strided/broadcast behavior, dtype promotion and error contracts. Do not
   promote experimental `out=`, add an unproven size special-case, transfer
   a Rust allocation to JS ownership, or combine a pool-policy change with a
   loop/facade rewrite. Add focused tests at the owning layer plus public
   native and forced-Wasm Add/output-copy, special-value, independent-live-
   output and worker-transfer checks. Update the owning developer docs with
   the actual decision. A failed semantic or memory check rejects the patch
   before timing.
5. **Measure against the frozen baseline, not the previous wall clock.** On
   the same newly checked quiet host run counterbalanced A/B/B/A local package
   comparisons (at least two pairs) for 100K Add, its neighboring sizes and
   1M Add, followed by the full eight-case NumPy and 14-case workflow
   preservation selections in fresh processes. Use the existing comparison
   producer/comparator and fixed-one-thread pinned NumPy; record observed
   thread pools, native/JS identity, correctness and raw rounds. Compare only
   matching allocation/conversion/retention contracts. A candidate is kept
   locally only if the 100K improvement clears the A/A drift and process
   spread, no preservation row loses more than 10%, every correctness oracle
   passes, and absolute memory stays within the existing native/Wasm gates.
   Reaching at least 80% of NumPy at 100K is the milestone target, then 100%;
   a real but smaller gain is **partial**, not a completed Q3/S5 claim. If
   the host becomes noisy or the result is inconclusive after one named
   condition retry, stop and report UNKNOWN rather than tuning to noise.
6. **Close and hand off.** State keep/revise/reject with the exact measured
   cost and remaining gap. Close Q1 and Q2 on their own evidence before final
   candidate freeze; the Add packet cannot silently mark either DONE. If a
   source change is kept, rerun focused and full native/forced-Wasm tests,
   package smokes, exact workflow and memory checks, synchronize this page,
   `docs/performance-catch-up-plan.md` and `plan.md`, then make one reviewed
   local commit. Only that clean SHA can enter a fresh full A3. Ask separately
   before any paid non-publishing A4; no public speed percentage follows from
   local package reports alone.

**Packet exit:** a reproducible layer/cost diagnosis and a keep/revise/reject
decision with raw report paths, or a specific invalid/inconclusive blocker.
Do not expand the experiment into a general NumPy implementation or another
benchmark framework if the first hypothesis fails.

### 2026-09-27 current-HEAD retry — timing UNKNOWN, no candidate

The clean `2357363` checkout built locally and passed the NumPy 2.5.3 / one-thread
preflight. Three fresh 12-round, two-case scorecard processes gave stable
100K Add 7,938–8,612 ops/s and NumPy 29,015–45,892 ops/s. The identical-source
NumPy control moved by about 58% across processes, so the resulting 18–29%
ratios are *not* an accepted current speed percentage. Add 1M stayed at
807–851 ndarx ops/s, but it cannot validate the noisy 100K comparison.
External total-CPU samples ranged about 9–23%; no Docker/WSL service was
stopped. The direct current-manifest producer was used because the historical
`bench:local` wrapper correctly requires NumPy 2.2.6, not the installed
scorecard's 2.5.3. These checkout reports explicitly lack retained-package
provenance and cover only two of eight cases.

Forward and reverse 12-round `bench:add:layers` runs passed their correctness
checks. At 100K, stable/experimental/raw allocating paths tracked each other
(roughly 47–78 µs/call), while separately preallocated raw Add was about
14–29 µs/call. The repeated 100K stage itself shifted from about 52 to
78 µs stable, and the contracts differ in output lifetime; these observations
do not isolate a safe JS facade, N-API, kernel or pool-policy edit. The existing
single-buffer core path and previously rejected cap34 policy remain unchanged.
The A/A gate failed, so the planned B package, A/B/B/A, preservation timing
and 80% milestone are **not** reached. Keep Q3/S5 OPEN; do not spend another
timing retry without a new host-stability control or a disjoint owning-cost
reproducer. Continue independent correctness and product work meanwhile.
Raw ignored reports are under
`benchmarks/reports/local/2026-09-27-q3-add-2357363/`.

**2026-09-27 current-core owner disposition (diagnosis DONE; product gain
OPEN):** after committing the Q1/Q2 diagnostic packet at `14b46fc`, source
inspection confirmed that supported stable Add validates cached metadata,
calls the captured N-API binary kernel, and the equal-shape contiguous core
path writes directly into one pooled result buffer, without another full
result copy. Seven fresh untimed `pool_transitions` reports then held exact
100K output batches of 1, 8, 40, 41, 49, 50 and 64 across repeated 100K
stages. Every stage passed correctness. After the first stage, all three
subsequent stages requested only 72 bytes per output through batch 49;
batch 50 repeatedly requested one additional 802,816-byte buffer and batch
64 fifteen. This is the current pool retention boundary, not a measurement
of N-API finalizer lag or Node throughput. Five example tests pass with and
without default core features. Complete reports are in the ignored local
`benchmarks/reports/local/2026-09-27-q3-core-allocation-v1/` directory.
The same-binary Node A/A and core placement evidence in `../plan.md` still
make a performance decision inconclusive. No safe disjoint facade, adapter,
conversion or kernel fix was isolated; do not invent one to bypass Q2's
latency/RSS gate. The 32 MiB production surplus allowance (within the separate total per-pool
retention ceiling) and public API remain unchanged.
Q3/S5 performance acceptance remains OPEN, and neither current NumPy nor
workflow percentages may be inferred from these counter reports.

### 2026-09-27 execution and stop record

The proposed quiet-window timing gate could not be met: total CPU utilization
sampled 22–37% before timing. The maintainer explicitly chose to keep Docker Desktop
and WSL running and to mark timing inconclusive. No Docker/WSL process was
stopped, no hosted Action ran, and no production source was changed.

Read-only inspection confirms the equal-shape Float64 path in
`crates/core/src/ufunc.rs` writes directly into pooled byte storage; this
path does not copy a typed result into a second byte buffer. The existing
`bench:add:layers` three-size/12-round diagnostic passed all layer correctness
checks and wrote
`benchmarks/reports/local/add-layer-62b794f-busy-20260927.json`.
At 100K its *busy-host* warm medians were 148 µs stable, 130 µs experimental,
131 µs raw allocating/latest, versus 14.2–14.4 µs experimental/raw
preallocated. These values are **inconclusive timings**, not an accepted
facade, pool or kernel attribution; contracts also differ in output lifetime.

The untimed `pool_transitions` core probe, fixed at 16 retained outputs per
stage in 100K→1M→100K order, passed correctness. Its first 100K stage made
64 process-wide System allocation requests totaling 12,846,208 bytes;
the later 100K stage made 48 requests totaling only 1,152 bytes after prior
outputs were dropped. This shows core byte-buffer reuse in that sequence,
not prompt N-API finalization, a physical-memory bound, or a latency win.
The read-only record leaves output lifetime/allocation as a hypothesis, but
does **not** identify a safe one-owner production edit. In particular, do
not change `pool.rs` before Q1/Q2's matched policy and absolute-RSS gate.
Resume at packet steps 1–3 when a naturally quiet host is available; then
choose a candidate or report UNKNOWN. Steps 4–6 remain OPEN.

### 2026-09-27 offline preparation while timing is paused

The `62b794f` native, JS and Wasm runtime files were copied into two
ignored local package roots, `target/local-package-62b794f-baseline/` and
`target/local-package-62b794f-aa/`. Each contains 205 files; every copied
file's SHA-256 matched its source at preparation, and the two per-file
inventories matched each other. This is an A/A byte check, not a retained
package provenance attestation.
The native binding digest is
`abbed0a6625d51c08493a54d7ebb77392a9f4151c19a937037688b6402fe6e49`.
The compiled JS closure/sidecar check passed for both roots, with full
`62b794f7c53937b199de5a56840ff8bfc3e38a51` build identity. Separate
processes loaded each root natively and passed an Add/sum/owned-output smoke;
the baseline also passed forced-Wasm Add/owned-output smoke.
Both native roots additionally passed fixed-one-worker public `sum(ones)` and
`sum(arange)` at 0/1/99,999/100,000/100,001/1,000,000, two independently
live 100K Add outputs, input immutability and copied-output
`structuredClone` transfer/detachment. These are untimed contract checks.
These copies are local A/A controls, **not** retained npm archives, immutable
external artifacts, or the as-yet-undefined changed candidate. They contain
runtime files but no isolated dependency installation; Node can resolve
dependencies from the parent checkout. Thus the smokes establish local runtime
behavior, not a standalone consumer install. Rehash them immediately before
any eventual timing. Do not relabel the second identical copy as B.

Current-source Q1/Q2 applicability was audited against the preserved September
packages. The Q1 before/after pair differs only by the one-worker reduction
guard in `crates/core/src/reduce.rs`; the current reduction source matches its
historical *after* file. But current `js/stable-api.ts`, `js/loader.ts`,
`src/lib.rs`, `crates/core/src/ndarray.rs`, manifest and lockfile differ, so
that pair cannot certify current public throughput. The Q2 package's old
`pool.rs` lacks the later TLS teardown/reentrant-cache safety fix; its
facade/native boundary and reduction source also differ. Do not adopt that
old pool file as a rollback or mix its timed reports with a current package.
At that source-applicability audit Q1 was PARTIAL and Q2 OPEN; a changed Q3 Add B package cannot be prepared
until its one-owner candidate is explicitly selected.
Q1's separate worker-guard pair was subsequently prepared from current
source; see [its offline receipt and unresolved timing gate](../plan-history.md#q1--remaining-decision-and-packet-protocol).
The first current-source quiet-window packet stopped during the reversed sum
pair: the before package's experimental 10M row had 5.41% within-run MAD
against the predeclared 5% limit. One before/after and one after/before pair showed
large provisional guard gains and passed correctness, but the missing third
pair, neighbors, preservation and memory prohibit a keep/speed decision.
The second before report's 10M NumPy and JS controls also declined, suggesting
time/order sensitivity without proving its cause. Current-source core, full
native JS and full forced-Wasm JS checks passed after using owner-context
access for the packaging/provenance checks. Comparison-harness tests passed
63/64 (one skip) and diagnostic-harness tests passed 550/552 (two skips) with
owner/cache access; no benchmark runner defect was found. Q1 remains OPEN; do not quote
these local diagnostic ratios as a current NumPy or release claim.
The first time-separated retry preflight then saw 0–16.75% CPU over 30
one-second samples (mean 4.34%). No new timing started or retry was consumed;
the two original pairs were instead recorded as separate comparator
diagnostics, with the second still unstable. Further local timing needs an
observed sustained change in host conditions, not Docker restoration or a
short selectively quiet sample.
With maintainer approval, a host-uncontrolled current-source sum packet was
collected anyway. Its three-pair local comparator finds stable ndarx guard
gains at all three sum sizes, but NumPy's 10M control is unstable and no
cross-library speed claim follows. The first neighbor report then failed
collection because explicitly selecting all custom-manifest cases was
incorrectly recorded as `subset`. The failed marker is retained; the
selection-classification bug is fixed and covered by a focused test plus a
quick package-root smoke. Q1 remains OPEN until a complete valid packet and
the required preservation/memory decision exist.
A fresh full-policy sum stage after that repair again found stable current
guard gains with all controls unchanged, but its first neighbor baseline had
10.10% within-run MAD for stable 100,001-element sum. The packet stopped at
that gate. A separate candidate-side diagnostic showed 0.37% MAD and about
2x that noisy baseline median at the threshold, with the 99,999-element row
roughly unchanged. This is mechanism evidence, not an accepted pair. The
predeclared baseline-MAD rule is too blunt for a candidate whose purpose is
to remove that instability; any alternative stability-repair rule must be
frozen **before fresh measurements** and keep the existing correctness,
control, preservation and memory requirements. See the prospective Q1
policy work in `../plan.md`; no v1–v3 report is grandfathered into acceptance.
The prospective rule is now implemented and tested, but the first fresh
before/after sum pair also stopped: its 1M candidate stable row had 7.87%
within-run MAD. The single-pair comparator is inconclusive. No later stages
were run; the immutable v4 originals are listed in `../plan.md`. That pair
also predates the final frozen rule timestamp and cannot be reused for a
stability-repair acceptance decision. Q1 measured acceptance is now BLOCKED
under the bounded-retry rule, with the guard retained provisionally and no
accepted speedup; Q2 remains OPEN.

Untimed checks on the current source passed: default-feature core pool 40 and
reduction 115 tests; no-default-feature pool 40 and reduction 113 tests; seven
focused public/ufunc/reduction spec files, 286 tests on native and 286 on
forced-Wasm; 52 existing Add-layer/local-runner/comparator tests; package
layout (204 packed files); and both local package-root JS closure checks.
The pinned Python 3.12.10 / NumPy 2.5.3 preflight passed. `bench:local`
dry-runs selected Q1's three sum cases (27.0 scheduled seconds/report) and
Q2's nine Add-plus-canary cases (48.6 seconds/report) without loading a
benchmark runtime or writing reports. The legacy canonical Q1 NumPy and
post-Q2 inventory manifest requests NumPy 2.2.6. It was unavailable to the
earlier default Python selection, but a separately pinned Python 3.12.10
environment now passes that preflight with NumPy 2.2.6, threadpoolctl 3.6.0
and one-thread scipy-openblas. Q2's initial `--skip-python` screen does not
need it. Do not silently substitute the separate 2.5.3 scorecard.
The first `package:verify` attempt failed because this sandbox could not write
the default user npm cache; rerunning with `npm_config_cache` under `target/`
passed. No new speed observation or Q1/Q2 performance decision was made.

After the documentation/test cleanup was committed as `28980f6`, the maintainer
reported that the PC was unused. Two further 12-sample idle checks still
showed 19.2–25.1% and 18.6–26.8% total CPU utilization; WSL and a Windows
COM host were the largest sampled consumers. Docker/WSL were not stopped.
The two 205-file local A/A roots were rehashed against each other and their
source files with zero mismatches. No timed A/A, layer attribution or candidate
edit was attempted under this load. A later, separately authorized temporary
shutdown enabled the controlled diagnostic below.

### 2026-09-27 owner-context quiet-window Add diagnosis

With new authorization, Docker Desktop (including three running Rivet development
containers) and WSL were temporarily stopped. Pre-run idle CPU sampled 0–3.4%
over 12 seconds; post-run idle CPU sampled 0–7.5% over eight seconds. Power and
thermal state were not continuously observed. No build, test or other benchmark
ran during these timed processes. The two 205-file `62b794f` runtime copies
still matched each other and their source files before timing.

The first four layer reports, `add-layer-aa-20260927-{a1,b1,b2,a2}.json`,
passed correctness but are **invalid for provenance-based decisions**: sandbox
Git ownership rejected the runner's deliberately sanitized Git probe, leaving
`benchmarkCheckout.revision: null` and `dirty: true`. They are retained as
failed attempts, not silently replaced. The owner-context reruns
`add-layer-aa-20260927-owner-{a1,b1,b2,a2}.json` record clean benchmark checkout
`14825f1` and loaded native runtime identity `62b794f`, with matching native
hash `abbed0a66...`. They compare identical A/A bytes in A/B/B/A process order,
using 12-round 100K→1M→100K and reverse size sequences, fixed one Rayon worker,
both allocating retention modes and a separate preallocated group. All stages
passed correctness and the sampled RSS guard. These remain local layer
diagnostics, not an operation-aligned NumPy or retained-package speed claim.

In the forward pair, raw allocating/latest 100K took 45.7–46.1 µs in the first
stage and 73.4–75.6 µs after the 1M stage. Stable and experimental allocating
results moved in the same direction; the stable/raw first-stage difference was
roughly 3–4 µs. In the reverse pair, the middle 100K raw stage was 42.7–45.7 µs.
Preallocated raw 100K varied from 14.5 to 21.7 µs across these processes and
does not share the allocating output-lifetime contract. A/A spread itself
reached about 7% for the reverse middle 100K raw row, so smaller changes would
not be credible wins under this setup.

Two fixed-eight-output reports, `add-layer-fixed8-20260927-{forward,reverse}.json`,
passed correctness and did not reproduce the large forward post-1M 100K raw
slowdown (34.8–36.0 µs in the forward 100K stages). Some stable/experimental
100K rows exceeded 9% within-run MAD, so these are attribution controls only.
Six more owner-context controls, `add-layer-b{40,41,42}-20260927-{forward,reverse}.json`,
held the count fixed within each report around the documented pool boundary.
At 131072, raw allocating/batch medians rose from 56.3→61.7→67.8 µs in forward
order and 56.2→60.6→65.9 µs in reverse order as count rose 40→41→42; 100K raw
after 131072 also rose 41.4→45.5→49.5 µs forward and 40.8→44.3→49.4 µs reverse.
These one-process-per-order controls support an allocation/lifetime or pool
capacity hypothesis, not a policy acceptance decision. A retained-output
count change is not a kernel-speed comparison.

**Disposition:** no production edit selected. Stable and raw allocating paths
move together; the measured gap is not isolated to `js/stable-api.ts`. The
current pool boundary is a plausible owner, but changing `pool.rs` before the
current-source Q1 reduction decision and Q2 matched latency/absolute-RSS
packet would repeat the historical 100K-win/1M-loss trade-off. Q1 remains
PARTIAL, Q2 and Q3/S5 remain OPEN. Preserve every original report and resume
with Q1's current-source preparation rather than tuning to these diagnostics.
After timing, Docker Desktop and Ubuntu were restarted; the three previously
running Rivet containers returned to healthy status.

## Questions and claim boundaries

1. For each of the eight stable-root cases in
   [`comparison-cases-current.json`](../benchmarks/comparison-cases-current.json),
   what is ndarx's fixed-one-thread throughput relative to pinned NumPy 2.5.3
   on the same quiet host? Report each case, not a whole-library mean.
2. For all 14 existing full-profile cases in `benchmarks/workflow-cases.mjs`
   (eight operation sizes and six inline/owned-worker workflows), compare
   matched supported Float64 operations and the complete eight-column
   preprocessing/projection recipe. Record the warm-task, cold-first-task,
   full conversion/copy, owned-worker and sampled-RSS trade-offs versus the
   exact benchmark-local `numpy-ts` package and a clearly labelled TypedArray
   implementation? Do not equate a worker's end-to-end task with an inline
   kernel call.
3. Which repeat-stable deficit is actually in the supported path, and does one
   source-backed change improve it without sacrificing correctness, native/Wasm
   behavior, memory health or existing strong cases?

The eight-case **80%** floor means a bounded local "within 1.25x NumPy latency"
decision, not "as fast as NumPy". A case-specific "at least NumPy throughput"
statement requires that case to reach **100% in each of the three valid reports**
with the existing <=5% within/across-run MAD and <=10% aggregate range, with
the exact operation, allocation, dtype, host and threading stated. Even that
is not a general NumPy claim or a protected multi-host guarantee. A peer ratio
requires equal numerical work, output ownership and conversion boundary;
unsupported or non-equivalent cases are gaps, not zero-speed results.

## Ordered work and exit evidence

### Frozen case and claim contract (S0)

The two checked-in inventories are the measurement authority; this table records the
contract rather than adding another mutable manifest. Any case/recipe change requires a
new reviewed source SHA and cannot be silently mixed with historical reports.

| Inventory | Cases and shapes | Timed boundary and output lifetime | Oracle/thread interpretation |
| --- | --- | --- | --- |
| NumPy scorecard: Add | Float64 100K, 1M vectors | Prebuilt inputs; allocate a new vector result per call | Independent result check; fixed one-thread process; 100% means only the specified case/host |
| NumPy scorecard: sum | Float64 100K, 1M, 10M vectors | Prebuilt input; return scalar per call | Independent scalar oracle; no allocation claim for a materialized array |
| NumPy scorecard: concatenate | Two Float64 rank-2 `[1,100000]` inputs along axis 0 | Allocate `[2,100000]` result | Independent shape/value oracle; copied output |
| NumPy scorecard: matmul | Float64 256² and 512² inputs | Allocate square result | Independent matrix oracle; record actual BLAS thread pools |
| Peer operation diagnostic | Add 100K/1M, sum 100K/1M/10M, concatenate 2×100K, matmul 256²/512² | Prebuild each package's inputs; time operation plus conversion of the output to owned JS Float64 where applicable | Independent Float64 oracle; pinned `numpy-ts` and labelled TypedArray reference; not a NumPy substitute |
| Peer full workflow: inline | 1K, 10K, 100K rows × 8 columns, 8×4 projection | Copy/convert JS-owned samples and weights within every call; center, scale, standardize, project; return means and first projected row after full output copy | Shared recipe fixture and independent oracle; report warm/cold separately |
| Peer full workflow: owned worker | Same three row counts | Every call includes new Worker, structured-clone input, complete task, reply and termination; no persistent worker | Same output oracle, but compare whole tasks only to whole tasks |

All peer cases are Float64. Set and record numeric-thread environment before the
peer run; the retained installer inherits it rather than forcing a count. Report
actual runtime/backend, Node and host conditions.
The NumPy scorecard's 2.5.3 pool observation is separate from `numpy-ts`'s JS
execution. Sampled RSS is not peak; a lower memory sample never establishes a
latency win. See [the benchmark methodology](benchmarking.md) for lifecycle and
calibration details.

| Packet | Work and owning files | Exit; status |
| --- | --- | --- |
| S0 — register scope | Freeze the eight NumPy cases and all 14 existing full-profile workflow cases in `benchmarks/comparison-cases-current.json` and `benchmarks/workflow-cases.mjs`; record expected dtype, shape, allocation, conversion, output lifetime, thread policy and numerical oracle. Use `docs/benchmarking.md` for the existing lifecycle. | Combined reviewed case/claim table above. **DONE locally**; not a timed result. |
| S1 — make the peer run artifact-bound | Add a report-only `workflow` mode to `scripts/benchmark-retained-package.mjs`, reusing its validated archive installer. Pass the installed root explicitly through `benchmarks/workflow-diagnostics.mjs` into every fresh child and owned worker; `benchmarks/workflow-adapters.mjs` must resolve `ndarx-stable` only below that root and reject fallback to checkout `dist/`. Bind report provenance to the same root-plus-seven manifest, installed entry bytes, selected backend and per-run receipt; retain `reportOnly`/`claimEligibility: false`. Cover CLI injection, path escape, missing install, backend drift, worker propagation and cleanup in the existing runner/workflow tests. No second installer or new canonical benchmark schema. | Source and focused fixture tests **DONE locally**. Full-profile exact-archive smoke **OPEN** until A4 archives exist. Any source edit here creates a new candidate SHA and reopens A3. |
| S2 — freeze and assemble | Commit S1 plus its developer docs; run [A3's full ordered matrix](alpha-candidate-preparation.md#52-ordered-verification-matrix) on that exact clean SHA. With the user's separate operator authorization, run hosted non-publishing A4 and retain its root plus seven native archives, four required observations, run/attempt identity and manifest digest. Verify the archive set before any timing. | **PARTIAL:** `ddac1b4`, `09e696e`, `8139a61`, `ecc1fc5` and `01a3a61` passed clean A3 but their authorized A4 runs failed. `f48e534` passed a new 51/51-command clean A3 and 12-artifact audit; no A4 has run for it. The newer output change requires its own A3/A4 if kept. No exact hosted archive/observation is accepted; no tag or publication was authorized. |
| S3 — answer before optimizing | On a reserved quiet host, repeat the current NumPy 2.5.3 preflight and run three independent `bench:retained --suite comparison` reports plus `bench:alpha:floor` exactly as in [the current scorecard](benchmarking.md#current-alpha-scorecard). In a *separate* quiet window, run the S1 retained workflow full profile in at least three fresh processes per peer/case. Record idle/load, power/thermal and concurrent-work checks, CPU/OS/Node, compiler, BLAS identity and observed NumPy pool counts, ndarx/peer backend, raw rounds, setup/conversion, warm and cold task, RSS and failure receipts. Do not run builds, installs, tests or another benchmark during timed regions. | Per-case PASS/BELOW-FLOOR/INCONCLUSIVE/INVALID NumPy table; separate descriptive JS-peer and workflow table with provenance, correctness and process variation. **OPEN:** the 2026-09-27 externally idle-checked three-run NumPy scorecard and full three-process peer/workflow profile are checkout diagnostics only; their result table is above. Quiet-host *retained* NumPy and exact-archive peer packets, plus the retained floor evaluation, are still missing. A busy host or invalid provenance is not a slowdown. |
| S4 — settle existing source decisions | Use the current-source applicability check and bounded Q1 reduction A/A + matched guard packet, then Q2 pool-policy latency/absolute-RSS packet in `../plan.md`; the old September matched pair cannot certify changed `js/stable-api.ts`, `js/loader.ts` or `src/lib.rs`. Do not reset the recorded retry budget. Keep safety fixes on both sides and choose keep/revise/reject/blocked with exact target and preservation cases. Run this in its own quiet window; it may finish before S2, but an accepted shipped-source edit then requires a fresh A3/A4 before S3 can describe that new source. | Explicit Q1 and Q2 decisions, not just new runner outputs. **OPEN**. Their historical 2.2.6 23-case comparison stays separate from S3's current 2.5.3 scorecard. S3's initial current-source answer does not mark Q1/Q2 or the post-Q2 scorecard DONE. |
| S5 — one measured product improvement | Select the largest repeat-stable, user-relevant supported deficit from S3/S4. Before editing, state its owning cost (facade, conversion, allocation/finalization, reduction, GEMM or copy), baseline, falsifiable hypothesis and preservation rows. Inspect `js/stable-api.ts`, `src/lib.rs`, `crates/core/src/{ufunc,reduce,pool,linalg,blas}.rs` only as indicated by layer probes; change one owner at a time. Run focused semantic/alias/lifetime tests, native and forced-Wasm checks, exact workflow, retained memory and matched before/after timings. | Keep a change only with repeat-stable target improvement, no >10% preservation loss, passing correctness and acceptable *absolute* memory. Rebuild/re-freeze/repeat A3/A4 and S3 for any changed shipped source before a release-candidate claim. **OPEN**; optimization is not required to report an honest S3 result. |
| S6 — publish the answer | Add a dated evidence table to `docs/performance-catch-up-plan.md` and the candidate evidence ledger: source/archive hashes, report paths, raw and accepted ratios, numerical/copy contract, host/thread/backend, variability, limitations, Q1/Q2 dispositions and next bottleneck. Update `../plan.md` and `../ROADMAP.md` statuses. For a public speed claim or beta performance gate, complete the separately reviewed controlled-host baseline, required native/Wasm and memory scopes, authenticated workflow and independent repetition under R5.1-B4. | A narrow, reproducible per-case answer or explicit UNKNOWN; no averaged "faster than NumPy" slogan from report-only/local evidence. **OPEN**. |

## Measurement and stop rules

- **Preflight first:** `npm run compat:validate`, `npm run api:check`,
  `npm run runtime:check`, package archive validation, fixture/oracle checks,
  and the exact Python/NumPy/threadpool preflight must pass. Run these *before*
  the quiet timing window. NumPy's BLAS may use its own threads, so an environment
  variable alone is insufficient; inspect the observed pool counts. Keep fixed
  one-thread and inherited-thread runs separate.
- **A/A and host stability:** before accepting an optimization delta, repeat
  unchanged-package controls with counterbalanced order and fresh processes.
  Shared host drift, a reference-specific noisy row or between-process spread
  larger than the claimed gain is inconclusive. Use the existing one named
  changed-condition retry where Q1/Q2 specifies it; do not invent retries until
  a favorable result appears.
- **Metric:** throughput percentage is `100 * reference latency / ndarx latency`
  for matched work. State medians and raw-round spread alongside it. A native
  comparison does not transfer to scalar/SIMD Wasm. Sampled RSS is not a peak,
  and lower idle RSS cannot excuse a latency or correctness regression.
- **Failure:** wrong result, crash, bad archive identity, mismatched backend,
  unsupported peer substitution, unobserved NumPy thread pool or inconsistent
  report identity invalidates that row or packet. Preserve the failure record.
  An unstable result is INCONCLUSIVE, not proof that either implementation is
  slower. Do not weaken the current evaluator to get a green verdict.
- **Release independence:** the already-selected alpha may proceed *without a
  speed claim* once A3–A5 correctness, archive, memory and independent-use gates
  pass. S3 is needed to answer the user's speed question; S5/S6 protected speed
  acceptance is not permission to stall a healthy narrow alpha indefinitely.

The first handoff should be an S0/S1 review with the exact runner tests and
retained-install smoke. Q1/Q2 can use a separate quiet window before the final
freeze; do not let that delay an otherwise healthy no-speed-claim alpha. Run
S2 on the source actually selected for the speed answer, reserve S3's quiet
windows, and write the initial verdict *before* choosing another kernel change.
Allow roughly 1–2 engineering days for S0/S1, the already-planned 1–3 days for
A3, and 2–5 days for hosted A4 if access and runners are ready; S3 needs two
separate quiet windows and roughly a day for collection/review, not a promise
that the host will be available. Q1/Q2 and an optional one-owner optimization
are separately bounded by their existing experiment budgets. Stop and report
the precise external or stability blocker if those conditions are unavailable.

### 2026-09-26 local execution record

The retained workflow suite and process/owned-worker provenance checks are in
source. Its reassessment closed internal-worker passthrough, duplicate source
arguments, report metadata overrides and the recipe-contract runner digest.
The exact `8ab8eaa` clean checkout passed the full A3 matrix; see the
[candidate evidence ledger](alpha-candidate-evidence.md). Authorized A4 run
`36233525958` attempt 1 failed hosted prerequisites: npm 11 optional-platform
lock metadata, stale fuzz lock, unlocked cargo-audit install and two macOS
test expectations. The repair passed a new A3 at `ddac1b4`, but replacement A4
run `36235951260` attempt 1 found further blockers; `09e696e` passed A3 but
run `36237563777` also failed; `8139a61` passed A3 and run `36239892847`
found two test-harness failures. The next repair at `ecc1fc5` passed its own full A3 retry, while the
first same-SHA Windows worker-IPC attempt remains retained as a failed attempt.
Run `36242039532` found a real empty-view C-copy panic in its bounded-array
fuzzer. The local regression and repair require a new clean SHA and A3/A4.
That repair was committed as `01a3a61`, passed 51/51 clean-source A3 commands,
and was rehearsed in run `36256516775`. All extended fuzz targets and archive
assembly passed, but packed tests, Linux binding identity, observation dependencies
and Node 24 temporary-registry rehearsal failed. The produced archives are
diagnostic only; the subsequent corrective source requires another A3/A4.
No validated `release-packages/` bundle
has been downloaded, so exact-archive full-profile smoke, quiet-host scorecards,
Q1/Q2 dispositions, measured optimization and the final speed answer remain OPEN.
The same-SHA NumPy 2.5.3 preflight passed, but an eight-second local host sample
was 28.29–42.81% CPU; timed local runs were correctly not started.
