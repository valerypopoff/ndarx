# Native and Wasm performance catch-up plan

This document turns the July 2026 benchmark evidence into an execution plan.
It supplements the product milestones in [`../ROADMAP.md`](../ROADMAP.md) and
uses the measurement rules in [`benchmarking.md`](benchmarking.md). It does not
replace the detailed status ledger in [`../plan.md`](../plan.md).

Status reconciled on 2026-09-06 through retained flavor collection, required-backend composition,
baseline-set preflight and wider executable layout/creation diagnostics:
R5.1-A's retained-artifact foundation is DONE locally. Phase 0 / R5.1-B is PARTIAL,
with source gaps as well as controlled-host evidence still needed. The percentages
below are dated diagnostic snapshots, not accepted baselines or release claims.
The focused local workflow, early Python discovery, selected Wasm fixtures and
offline before/after comparison are now implemented; see `bench:local` in
[`benchmarking.md`](benchmarking.md). Checkout regression evaluation now validates
each raw measurement and rejects instability without relaxing the throughput floor.
R2.1-B also completed atomic memory JSON output. Separate native comparison and native-memory
pure protected-envelope decisions, their scope-specific offline filesystem/CLI boundary,
matched JS/core add probes and explicit isolated Wasm-flavor diagnostics are implemented.
Native memory now binds loaded native bytes and the complete stable-JavaScript inventory;
its nine-observation policy checks absolute RSS budgets and exact 110% median growth after
5% group stability passes, without changing alpha health limits or selecting real budgets.
Nine-process retained native-memory collection and explicit combined timing+memory offline
enforcement are now implemented, including pre-cleanup installed-byte checks against retained
archive metadata. Schema-4 Wasm producer/alpha validation, three-report retained per-flavor
collection and explicit digest-bound required-backend offline composition are implemented.
The collector binds the complete selected runtime inventory to the original retained archive;
composition reevaluates original native timing/memory and every required flavor's evidence.
Native comparison now shares memory's pre-cleanup installed-byte/archive checks. A read-only
digest-pinned baseline-set preflight checks exact required scope/flavor inventory, whole-set
byte limits, scope health and prospective common conditions/observations before collection.
This closes local input-validation prerequisites, not the whole-attempt coordinator,
authenticated baseline/run authority or protected workflow integration.
The 90-case/16-default matched native layout catalog, standalone core counterpart, bounded
29-case creation/view runner and no-timing Rust/JavaScript catalog-parity CI wiring are DONE
locally. Causal component profiling, trusted host/review/workflow integration and accepted
budgets/baselines remain OPEN. Local source integration does not establish controlled
performance acceptance.
The narrow preallocated Add virtual-address probe and corrected direct-API/shared-fixture
layer diagnostic are DONE locally; their findings do not close performance acceptance.
The current pool and borrowed-metadata candidates are correctness-tested but not
performance-accepted. The local 1K preallocated gain does not close the full-order
100K warning or the pool's higher native idle RSS; see the assessments below.

The objective is not to manufacture one library-wide speed percentage. The
objective is to bring each important, operation-aligned case to its declared
floor while preserving correctness, memory safety, stable API semantics, and
the cases that are already competitive or faster than NumPy.

## Evidence status

### Local workflow check, 2026-09-05

The new focused runner completed allocating add at 1K/100K/1M with pinned
Python 3.12.10/NumPy 2.2.6 in 3.57 seconds. The selected native/Wasm add-100K smoke
(two pairs, 20 ms target) took about 1.35 seconds; the full 23-case Node-only quick
inventory completed in 23.96 seconds with all case checks passing. These are
workflow timings and quick diagnostics, not new product speed guarantees.

Two full-policy add-plus-canary observations used the same native binary, yet
showed large between-run changes and several within-run MAD values above 5%.
The offline verdict therefore contains unstable rows and cannot establish a
kernel improvement or regression. The retained local reports are under ignored
`benchmarks/reports/local/2026-09-05-*`; they are not accepted baselines.

Allocating add at 100K remains a useful profiling target. In the first full
observation, stable/experimental calls took about 207/195 microseconds versus
NumPy's 22.5 microseconds. The small facade difference cannot explain the full
gap. Source tracing finds direct uninitialized pooled output writes in the
contiguous Rust ufunc path; the next hypothesis to test is allocation/lifetime
reuse: native output storage returns to the pool at final array drop, while the
JavaScript timing round can create 167 100K outputs before its next explicit GC.
The core `add_lifetime` example provides immediate-drop versus bounded retained
result batches and separate preallocated timing; `bench:add:layers` now provides
matched stable/experimental/raw allocating contracts and separate preallocated output.
An exploratory 100K Rust run (12 rounds, 20 ms target, 32 MiB payload budget) observed
about 168.5 microseconds retained-batch versus 15.6 immediate-drop and 15.2 preallocated.
This points toward allocation/lifetime reuse, but the run was not retained as a report
and cannot establish a protected ratio. Earlier ignored JS probe reports used an
initial ordering/GC policy corrected during cleanup; preserve them as superseded
diagnostics, not before/after evidence for the current policy. Rerun matched sizes and
budgets before choosing a pool or lifecycle change. No product kernel changed in that slice.

### Commit-prep experiment assessment, 2026-09-05

A later full-policy v1 run exhausted memory because synchronous GC did not yield
to queued native finalizers. Comparison lifecycle v2 now awaits four GC/event-loop
turns before warmup, calibration and timed batches, and records a sampled 512 MiB
RSS-growth guard outside timing. Current candidate/protected boundaries require
v2; old reports remain historical and cannot be relabelled or compared across it.

An unchanged-product v2 baseline completed the 12 add/matmul/canary cases. A pool
experiment increasing explicit buckets to 64 entries under the original total
capacity ceiling improved allocating add at 100K by 32.53% (stable) / 34.18%
(experimental), but regressed 1M by 24.91% / 24.19%. These ndarx rows had MAD below
5%; several other rows were noisy. The experiment was rejected and removed, not
accepted as a speedup. Source inspection points to the fixed budget allowing
small allocations to displace large-buffer reuse; this mechanism is inferred,
not verified by allocation instrumentation. Correctness and an unchanged worst-case
capacity bound alone were insufficient protection. Original ignored reports and the offline verdict
retain the `2026-09-05-pool-` prefix.

The next pool proposal must test small-to-large and large-to-small transitions,
preserve the existing 1M canary and memory limits, and validate final-view and
arena reclamation before performance acceptance. The executable-only `pool_transitions`
System request counters and explicit JS add-layer size sequences are now implemented.
They preserve ordered, repeated-size observations; Rust allocation/release windows
exclude validation, while JS stages include fresh untimed calibration. These are not
pool-hit counters, live memory or cold-transition timing. Matched allocator-request
observations are now DONE locally below; matched JS transition timing and controlled
retained repetitions remain OPEN. The diagnostic-tool commit itself did not change
the pool or establish a numerical speed improvement.

After restoring the original product pool, another v2 run recovered stable 1M add
to about 819 ops/s (baseline 769; rejected candidate 578), and the alpha memory
contract passed with about 3.3 MiB post-GC growth. The complete local verdict is
still inconclusive: it includes noisy rows and an isolated 1K preallocated slowdown
despite no remaining numerical-source change. Preserve that result too; it is not
an all-canary pass or evidence for a new performance floor.

### Bounded-surplus candidate assessment, 2026-09-05

Subsequent unchanged-pool observations repeated both 100K/1M orders twice at 32 and
128 MiB, with identical allocator-request deltas in each pair. At 32 MiB, warm 100K
stages still requested 30,411,656 allocation bytes while warm 1M stages requested
288 metadata bytes. A 131073/1M/1M sequence also exposed the original large bucket's
inability to replace too-small retained buffers: every 1M stage allocated 32,000,288
bytes. The bounded-surplus/best-fit candidate in `pool.rs` addresses these distinct
causes while preserving eight baseline admissions per bucket and the original
per-pool capacity ceiling. Large takes use best-fit; full large buckets may upgrade
their smallest entry, reclaiming only explicit-class surplus when necessary.

Candidate request profiles repeated identically in both orders at both budgets.
At 32 MiB, warm mixed 100K requests fell to 2,952 metadata bytes; warm 1M remained
at 288. At 128 MiB, warm mixed 100K requests fell by 6.62%, while warm 1M requests
were unchanged. In the near-class-edge sequence, later 1M stages now request only
288 bytes after the first payload allocation. Cold payload requests are unchanged.
These are allocator-request reductions, not RSS savings or throughput percentages.

Performance acceptance remains OPEN. The nine-case comparison had noisy rows and
a 14.0% preallocated-add/1K slowdown with both MAD values below 1%. A focused reverse-
build-order pair observed allocating add/100K +31.68% stable / +32.99% experimental,
but preallocated add/1K -36.26%; these rows had MAD below 5%. Another focused pair
was partly noisy. Preserve all verdicts under ignored `2026-09-05-surplus-*`, rather
than selecting only the positive rows. The slowdown's cause is not established.

Both native and auto-selected Wasm alpha memory checks passed their unchanged
coarse limits. Native absolute post-GC RSS nevertheless rose from 73,723,904 to
118,038,528 bytes (+42.26 MiB / +60.1%). Absolute sampled peak was essentially
unchanged (+0.09%); warmer pre-baseline retention explains much of the lower
reported peak growth. Wasm post-GC RSS was approximately unchanged. The workload
creates about fifty 1 MiB byte buffers between drains, consistent with the extra
retention, but this is source-derived reasoning rather than a measured pool census.

The implementation and correctness coverage are DONE locally; no-regression
acceptance is not. The metadata follow-up below investigates the preallocated
warning; choosing an idle-cache budget or separating the large-bucket repair from
surplus retention remains OPEN.
Do not relax benchmark floors or growth limits to accept the candidate. The exact
tests, observations and remaining gates are in the R5.1-B3 ledger in `plan.md`.

### Preallocated metadata cleanup assessment, 2026-09-06

**DONE locally:** equal-shaped binary output calls now borrow their shape and
strides instead of allocating three broadcast vectors. The aligned, warmed,
uncontended f64-add integration test observes zero heap requests at 1/1K/100K,
with a positive-controlled System recorder. Dtype/error ordering, view layouts,
alias snapshots and integer error atomicity remain covered. This narrow mechanism
proof is not a universal allocation-free API claim or proof of the old slowdown's cause.
`bench:local --package-root` now measures preserved packages without replacing
checkout artifacts; it preserves checkout-owned selection and producer validation.

The completed nine-case observation using native artifact `5e6d9e63` improved
preallocated 1K by 69.92% versus the pre-change pool candidate `81f66fcd`, but
preallocated 100K fell by 30.21% with low MAD and nearly unchanged peers. Against
the original `e4020f22` artifact, those changes were +46.12% and -26.68%.
Concatenate/sort also include unstable rows. Preserve this warning: a positive
small-array result is not all-canary acceptance. The reports retain their original
`2026-09-05-prealloc-borrowed-*` names; offline canary verdicts were created on September 6.

Two fresh same-pool 1K/100K pairs under ignored `2026-09-06-prealloc-cleanup-*`
used the same full 12-round, 150 ms, fixed-one-thread policy and reversed run
order for the second pair. At 100K, changes were +1.03% and +0.12%, with both
builds below 1.2% MAD. At 1K, the first baseline was noisy (6.45% MAD); the second
pair observed +44.90% with both MAD values below 0.7%. NumPy also shifted between
processes, so these are local diagnostics, not controlled competitive ratios.
The full-order 100K warning was not reproduced in the focused subset, but its
cause and acceptance remain OPEN; the complete-order follow-up is recorded below.
The previous pool idle-memory cost is not solved by
removing metadata allocations. No benchmark floors or memory limits were relaxed.
Fresh native and auto-selected Wasm alpha memory checks both pass the unchanged
coarse limits, with absolute post-GC RSS of 117,755,904 and 118,403,072 bytes
respectively. These local health observations do not establish memory-neutrality
against the original pool or satisfy the still-open protected memory budget.

The subsequent complete-order follow-up after `c21210c` repeats all nine cases in
both run orders. Preallocated 100K changes are +4.72% and -8.74% (below 5% MAD),
with comparable peer losses in the slower pair; preallocated 1K improves +50.52%
and +20.72%. Other unstable rows still prevent full acceptance. The old -30.21%
observation is preserved, not dismissed, but no repeatable numerical-loop defect
has been established. Reports use `2026-09-06-prealloc-full-order-*`.

### Quantized-capacity and surplus-budget candidate, 2026-09-06

Implementation and local correctness coverage are **DONE**; performance acceptance
remains **OPEN**. The current pool candidate combines
16 KiB medium-capacity quanta within the original coarse buckets with a separate
32 MiB surplus cap; the original total ceiling and eight protected positions stay.
This avoids reducing cache count alone, which would discard most of the measured
100K burst-reuse gain. The intended trade-off is fewer rounded allocation bytes
and lower typical idle retention, not a new process-wide memory guarantee.
Regression tests cover mixed-size takes, promotion accounting, strict protected
upgrades and bounded same-bucket surplus replacements. Preserved baseline binaries
and matched allocator-request reports
live under ignored `2026-09-06-quantized-before-*`. Acceptance requires fresh
correctness, ordered request, timing and absolute-memory evidence together.

The first candidate (`5015af2b` native artifact) passes 750 default / 747
no-default core unit tests plus 21 integration tests in each mode. At 32 MiB,
100K cold request bytes fall from 42,994,568 to 32,918,408 and warm mixed 100K/1M
requests remain metadata-only; at 128 MiB, warm 100K requests fall from 147,861,240
to 108,392,184. Each ordered profile repeats identically twice. Native post-GC RSS
falls from 117,755,904 to 107,503,616 bytes in the local alpha check; Wasm remains
around 120 MB. Both unchanged alpha health limits pass.

**Not accepted:** an added 100K/131072/100K probe exposes a same-coarse-class gap:
warm 131072-element requests rise from 2,304 to 18,876,672 bytes because smaller
surplus buffers block larger reuse. Reverse-order warm 100K requests also gain one
802,816-byte allocation under the tighter cap. These are allocator traffic, not
timing percentages. Preserve all first-candidate reports and binaries under
`2026-09-06-quantized-v1-*`. The verified repair permits strictly larger
same-bucket surplus replacements using at most two smaller victims, without
cross-bucket eviction or increasing either memory ceiling.

The repaired candidate (`a28b2f28` native artifact) passes 756 default / 753
no-default core unit tests and 21 integration tests per mode, including 37 pool
tests. Both rebuilt native and forced-Wasm suites pass 68 files / 3,738 tests;
all three Wasm flavors build. Clippy, formatting, public API/declaration/isolation,
adapter and public type checks pass, as do nine example tests in each core feature
mode, documentation claims and 409 local documentation links. Cleanup removes the now-redundant optional
class-capacity helper without changing normalization.

Seven allocator-request profiles per version (both 100K/1M orders at 32/128 MiB,
both same-class orders and a near-class-edge sequence) each repeat twice. All
126 stage request/release deltas match across the 21 before/v1/v2 profile pairs.
V2 preserves the main 100K/1M request-byte improvements and restores the warm
131072-element stage to 2,304 bytes. The tighter cap still costs one additional
802,816-byte payload request in warm 100K stages in both same-class orders
(805,768 total bytes versus 2,952 before quantization). Initial transitions from
smaller quanta to the class ceiling also need fresh larger buffers. This is an
explicit reuse/memory trade-off, not a zero-regression claim. V2 reports use
`2026-09-06-quantized-v2-*`; historical observations remain unchanged.
The final package, core diagnostic and pool source snapshot are preserved under
`benchmarks/reports/local/2026-09-06-quantized-v2-artifacts/` for subsequent comparisons.

Two nine-case full-policy timing pairs compare the preserved `5e6d9e63` package
with `a28b2f28` in opposite run orders. Allocating 100K medians rise 35–42%, but
candidate MAD is 11–18%, so those apparent gains are not accepted. Preallocated
100K changes are -26.72% and -8.07%; preallocated 1K changes are -8.67% and -16.03%,
all below 2% within-run MAD. Both verdicts retain a greater-than-10% regression
warning, and unstable rows also prevent acceptance. These observations do not
establish a core-loop, cache or hardware cause. Reports and verdicts use
`2026-09-06-quantized-v2-timing-*`; no benchmark thresholds or selections changed
between a pair's builds.

Repeated old/new alpha memory checks all pass unchanged limits. Native absolute
post-GC RSS is 118,521,856 / 118,394,880 bytes before and 107,872,256 / 107,610,112
after (roughly 10.2 MiB lower); sampled native peak is approximately unchanged.
Wasm post-GC RSS is 118,689,792 / 118,939,648 before and 120,049,664 / 119,992,320
after (roughly 1.1–1.3 MiB higher). The native improvement does not restore the
original eight-slot pool's roughly 74 MB idle observation, and none of these
dirty/snapshot diagnostics meet retained-package provenance requirements.
Keep the candidate performance-unaccepted. The focused isolation below advances the
investigation, but a policy decision still needs same-class misses, timing and memory
together; see the executable R5.1-B3 work in [`plan.md`](../plan.md).

### Preallocated call-seam and placement isolation — 2026-09-06

Two focused canonical pairs reuse `5e6d9e63` and `a28b2f28`, selecting only preallocated
Add at 1K/100K with 12 rounds, 150 ms targets, fixed-one-thread policy and opposite
process orders. Each report takes about 17–18 seconds instead of roughly 49 seconds
for the nine-case selection; this reduces the selected work, not its timing policy.
At 100K the first pair reproduces -25.20% without the full allocating prefix, while
the second is +0.38%; 1K is +22.94% / -8.32%. All four ndarx comparisons have MAD below
1.5%. Thus low within-run MAD is not proof of a process-independent result. Preserve
`2026-09-06-quantized-isolation-*`, including the regression verdict.

The add-layer diagnostic previously used `add(a,b,{out})` and separate fixtures,
unlike the canonical direct `experimental.addInto` call. Schema 2 corrects both:
experimental/raw share canonical `arange` inputs and `zeros` output, and
`--allocation preallocate` omits allocating-add validation/calibration/samples.
Per-layer full-output NaN poisoning prevents a previous correct writer from masking
a no-op or partial write. Preserved-package selection records native/compiled/root-loader
identities separately from the runner checkout. Historical schema-1 observations stay
unchanged and cannot be treated as matched schema-2 measurements.

Two corrected layer pairs (`2026-09-06-layer-isolation-*`) show 100K improvements of
2.85–5.32% across experimental and raw seams. At 1K both seams move together: about
+21–25% in the first pair and -4% in the second. The observed experimental-minus-raw
cost at 1K is about 57–64 ns. These are separate diagnostic observations, not a
decomposition of the canonical slow process or an explanation of its 25.20% loss.

The new core `preallocated_layout` example retains byte ownership and forces six
logical address-residue triplets while recording storage-lock order separately.
Three runs of executable `814e3644` (12 rounds, 50 ms, 1K/100K) all pass full correctness
and reach their targets. At 1K, `[0,0,8]` takes 126.7–128.0 ns against 72.4–77.1 ns for
the other five placements, with every row below 0.8% MAD despite changing lock orders.
At 100K the medians span 13.6–28.4 microseconds; two rows exceed 5% MAD (6.10% and 7.51%).
Raw reports are `2026-09-06-preallocated-layout-r1/r2/r3.json` under ignored local reports.
Virtual placement is not physical-page, hardware-cause, default-constructor, or addon
regression evidence, and this core executable is not the preserved Node artifact.

### Output-peeling experiments rejected — 2026-09-06

The first Add-only AVX2 scalar-prefix candidate improved `[0,0,8]` but regressed the
five fast 1K placements by roughly 26–31% throughput in opposite-order pairs. A suffix-
reset form remained slower; an endpoint-only loop change showed no clear improvement.
The sources/executables and their raw reports are preserved under ignored
`2026-09-06-add-align-*` and `2026-09-06-add-vector-end-*` names. Compiler-emitted
pre-LTO assembly was inspected to guide the endpoint experiment, not treated as proof
of the final executable's instruction schedule or a hardware cause.

The expanded placement runner keeps the original `baseline` set and adds an `offsets`
set with independently shifted inputs and output residues 16/24. Reports now identify
the set and runtime AVX2 availability. Original kernel executable `323114c3` and a
prefix-plus-endpoint candidate `1877c1e6` share this runner source and both report AVX2
available. Two baseline-set pairs use 1K/100K, 12 rounds, 50 ms targets and opposite
process orders. Shifted-output 1K throughput improves +31.12% / +30.47%, but the other
five placements fall 11.04–13.79% with every 1K row below 0.7% MAD. The 100K medians
remain placement/process-sensitive, including a sign-changing result at `[0,0,64]`;
do not use a favorable process to dismiss the repeated 1K preservation failure.

One separate offsets-set pair (7/31/999/1001, 12 rounds, 20 ms) shows about 28–37%
improvements in shifted-output neighboring-1K cases, but approximately 11% losses
at sizes 7/31 for `[8,16,0]`. This is a diagnostic trade-off, not acceptance. These
reports and snapshots use `2026-09-06-add-offset-before-*` and `2026-09-06-add-align-end-*`.
These in-callee variants were rejected and the original `ufunc.rs` restored. None was
rebuilt into the Node/Wasm packages, and no new cross-library speedup is claimed.

Six public-core regression tests now cover independent residues, empty/short/vector-tail
sizes, special values, immutable input/guard storage, shared reads and output-alias
snapshot semantics. Both feature configurations pass the complete core and integration
suites, and the expanded example has eight functional tests. No-default features do
not disable AVX2.

### Safe-wrapper-only follow-up — promising, acceptance OPEN

The follow-up leaves the original AVX2 callee unchanged and prepares a bounded prefix
in the safe Add wrapper. Preserved candidate executable `5cda93c2` and baseline
`323114c3` share diagnostic source `9cdb5b59`. Two opposite-order baseline-set pairs
(1K/100K, 12 rounds, 50 ms) show shifted 1K throughput +30.43% / +31.75%; the other
1K placements range from -3.55% to +6.05%. The 100K `[0,0,32]` placement loses 48.30%
with 9.49% candidate MAD in one pair, then is nearly unchanged (-0.54%) in the other.
That unstable observation is retained, not waived or called an accepted regression.
One offsets-set pair (7/31/999/1001, 12 rounds, 20 ms) has no short-case loss over
1.65%, with shifted neighboring-1K gains of about 30–35%.

Source/executable snapshots are under `2026-09-06-add-wrapper-align-artifacts`;
six raw reports are `2026-09-06-add-wrapper-align-{before,candidate}-{main-r1,main-r2,offsets-r1}.json`
under ignored local reports. Correctness and zero-allocation tests passed the candidate,
but offsets still need an opposite-order repeat and the unstable 100K case needs resolution.
No candidate addon/backend/memory acceptance checks ran. The production `ufunc.rs` is
restored byte-for-byte before committing diagnostics and tests; this candidate remains
available for bounded follow-up, not rejected or performance-accepted. R5.1-B3 records
the remaining gates before any kernel change may be retained.

The post-`db4fa49` repeat retains ten additional reports with the same preserved
executables: offsets r2, sequence main r3/r4, and separately labeled 100K-only r3/r4,
each with before/candidate sides. The opposite-order offsets repeat confirms shifted
999/1001 gains around 31–34%, with a worst short-case loss of 3.63%. Sequence r3/r4
again improve shifted 1K about 32% and shifted 100K about 25%, but r4 loses 17.09%
at aligned 100K `[0,0,64]` with 0.73% candidate MAD. The isolated 100K pairs have no
loss above 4.41%, but their shifted case is near-neutral and much slower on both
builds. Size order is therefore part of the diagnostic contract; do not mix these
profiles or infer a hardware cause from virtual address residues. The stable 100K
loss leaves preservation unresolved, so the production kernel remains unchanged.

The post-`43564c2` affinity check uses the same two preserved executables, with the
owned parent pinned before launching each child and the child's actual affinity
mask verified as `1` (logical CPU 0). Eight fresh observations retain forward/reverse
before/candidate pairs for both size-order profiles. Shifted 100K remains about
19.41/20.82 microseconds before and 15.60/15.66 after in the 1K-then-100K sequence,
versus 108.59–121.15 before and 116.79–117.47 after when isolated. CPU migration is
therefore not the sole explanation. No P/E-core identity or physical-host isolation
is inferred. The wrapped original stdout, executable/source digests, actual child
PID/affinity and process bounds are preserved in
`2026-09-06-add-fixed-cpu0-{before,candidate}-{sequence-r1,sequence-r2,isolated-r1,isolated-r2}.json`.
The original low-noise 100K loss is not waived by these differently controlled runs.

The diagnostic-only setup prelude then separates prior setup from a long timed size.
One new matched executable (`30c22e19`, unchanged production kernel) runs isolated,
`--prepare-size 1000`, and timed 1K-then-100K profiles twice on logical CPU 0. Prepared
shifted 100K is 19.87/19.59 microseconds, close to the sequence's 20.14/19.70; the long
preceding timed loop is therefore unnecessary to reproduce the faster behavior.
Isolated observations are 35.55/116.57 microseconds despite only 1.10/0.67% within-run
MAD. Both isolated instances record the same left/output distance of 2097160 bytes,
versus 1605640 in prepared/sequence instances. Relative placement is informative but
does not by itself explain the isolated run-to-run difference. No hardware cause or
product speedup is established. Preserve the new source/executable snapshot in
`2026-09-06-layout-prelude-artifacts` and six wrapped raw reports
`2026-09-06-layout-prelude-{isolated,prepared,sequence}-{r1,r2}.json`.

The subsequent unconditional 16-element Add block experiment is **DONE locally —
rejected**, not a product improvement. The same diagnostic source (`0880b962`) compares
baseline executable `30c22e19` with candidate `87ff9504`, both pinned to logical CPU 0
before launch. Three fresh before/candidate pairs for each isolated, prepared and
sequence profile plus two offsets pairs give 22 complete reports. Isolated shifted
100K throughput improves 2.74–2.80x, but aligned `[0,0,0]` loses 2.73–4.77% across all
nine profile pairs. One isolated aligned `[0,0,64]` candidate takes 31.98 microseconds
versus 14.18 before (55.7% throughput loss), with only 0.62/0.29% within-run MAD.
Sequence/prepared shifted results do not reproduce the isolated gain consistently.
The production kernel is restored byte-for-byte; expanded boundary/alias tests stay.
Preserve `2026-09-06-add-block16-artifacts` and
`2026-09-06-add-block16-{before,candidate}-{sequence-r1,sequence-r2,sequence-r3,isolated-r1,isolated-r2,isolated-r3,prepared-r1,prepared-r2,prepared-r3,offsets-r2,offsets-r3}.json`.
The earlier `offsets-r1-candidate.capture-failed.json` is explicitly unusable because
stdout was truncated despite child exit 0; it is not one of the 22 complete reports.
A shifted-output-only block dispatch was then rebuilt as `b8d21328` (source
`c9013f17`, diagnostic `0880b962`) and **rejected** after eight fresh fixed-CPU reports.
Both forward/reverse execution orders repeat aligned 1K losses of 24.78–30.37% with low
MAD; some 100K cases also lose more than 10%. The one isolated shifted 100K gain of
2.78x cannot compensate. This decisive screen stopped before the remaining acceptance
matrix or addon rebuilds. The production kernel is again restored byte-for-byte.
Preserve `2026-09-06-add-shifted-block16-artifacts` and
`2026-09-06-add-shifted-block16-{before,candidate}-{sequence-r1,sequence-r2,isolated-r1,prepared-r1}.json`.
Source-level retention of the old loop did not establish performance preservation;
do not repeat this dispatch unchanged or infer a hardware cause from its source.

The subsequent fixed-cardinality pool diagnosis is **DONE locally**: 48 fresh
untimed reports compare e12e2a5 sources with only the before-side pool replaced by
7d6b253. Batches 8/32/40/41/42 run in both size orders, twice per side, with two
isolated batch-41 controls per side. All 24 repeated report pairs have identical
allocation/release deltas. After the first capacity transition, warm payload requests
per burst (excluding the common 72 metadata bytes per output) are:

| Retained outputs | Before policy | V2 at 100000 elements | V2 at 131072 elements |
| --- | --- | --- | --- |
| 8, 32 or 40 | 0 | 0 | 0 |
| 41 | 0 | 802816 bytes | 1048576 bytes |
| 42 | 0 | 1605632 bytes | 2097152 bytes |

The isolated 100K batch-41 control has no warm payload request; the isolated 131072
control does. This is the forty-1-MiB-buffer retention boundary, not an unexplained
miss or proof the policy is fast. The first small-to-large transition additionally
allocates every larger output under v2 because 802816-byte buffers cannot fit 1 MiB.
Preserve `2026-09-06-pool-cardinality-{before,v2}-artifacts`, the local runner, and all
`2026-09-06-pool-cardinality-{before,v2}-{forward-bN,reverse-bN,isolated-S-b41}-r{1,2}.json`
reports. Only the `pool_transitions-isolated.exe` artifacts (`17fd7955` / `ff68a1c6`)
were executed. Shared-target archive builds reused one executable across policies;
those unselected artifacts and the invalid-cache marker remain preserved.
The explicit cold mode in `add_lifetime.rs` now has **DONE local capture**, not policy
acceptance: 48 fresh-process observations (three per side/profile) cover batches
40/41/42 in both six-stage orders and isolated batch-41 two-stage controls. Matching
diagnostic `82b27d07` was built with each pool in separate fresh targets; executable
identities are `5f7ed1f1` / `8b581c04`. All runs passed complete correctness, used one
Rayon thread and inherited an observed CPU0 affinity mask before measurement on
the Intel Core Ultra 5 245KF. Affinity alone does not establish an idle controlled host.

The median of each process's allocation-plus-release windows gives these forward
sequence observations (milliseconds per retained burst; validation/setup excluded):

| Batch | First 100K, before / v2 | First 131072 transition, before / v2 |
| --- | --- | --- |
| 40 | 7.387 / 6.009 | 4.126 / 12.454 |
| 41 | 7.580 / 5.985 | 4.252 / 12.662 |
| 42 | 9.094 / 6.375 | 4.350 / 13.210 |

V2's first larger transition also spends 2.36–3.04 ms returning/freeing output
buffers, versus 6.2–7.2 microseconds before. Batch-42 later-stage median combined
windows are 16.9–26.4% higher in forward order and 8.6–20.4% higher in reverse order.
These are latency changes, not throughput changes or accepted product regressions.
Across-process noise remains significant: preserve the v2 141.223 ms reverse-b42
second-stage observation and the 10.415 ms forward-b41 third-stage observation,
as well as baseline outliers. Three-point medians/MAD must not hide their ranges.
Preserve `2026-09-06-pool-cold-{before,v2}-artifacts`, all
`2026-09-06-pool-cold-{before,v2}-*-r{1,2,3}.json` and
`2026-09-06-pool-cold-summary.json` (original values, medians, MAD and ranges).
Requested-byte savings alone cannot accept the 16 KiB quantum or 32 MiB surplus.

**DONE locally — exact retained-count JS control:** `add-layers.mjs --batch 1..256`
requires explicit allocating-only batch retention, enforces each stage's budget,
rejects unused target flags and skips calibration. Twenty-six focused tests cover
count/contract/parser boundaries, repeated-stage/layer call counts, unchanged defaults
and failure short-circuiting. A distinct fixed-count report policy prevents silent
comparison with historical calibrated runs. This enables the matched native
investigation; it does not establish full-burst JS validation.

**DONE locally — matched native builds, fixed-count capture and memory capture:**
the `2026-09-06-pool-fixed-native-*` evidence uses b2af5aa sources on both sides,
with only baseline `pool.rs` replaced by 7d6b253. Separate fresh build targets produced
native SHA-256 prefixes `2e7e6245` (before) and `3ab1870c` (v2); non-native package
bytes match. Build records capture inherited `target-cpu=native`, which the runtime
environment's `rustFlags: "none"` field does not describe. The identical unused Wasm
fixture is not a source-matched build and supplies no Wasm validation.

All 48 layer reports and six memory reports have matching original-byte receipts,
helper/host/package identities and successful, non-overlapping child executions.
Three fresh processes per side cover batches 40/41/42 in both six-stage orders and
isolated batch-41 controls; repeat two reverses the package execution order. Offline
recomputation verifies all 720 layer summaries from 8,640 raw samples across 240
stages, including exact retained counts and balanced layer positions.

At reverse-b42 stage 3 (131072 elements), raw Add's median-of-process-median throughput
is 16090.46 ops/s before versus 13756.51 ops/s for v2: **14.51% lower throughput**.
All six within-process MAD values are 0.56–3.53%; across-process MAD is 0.40% before
and 0.17% for v2. This is a diagnostic preservation failure, not a protected verdict.
Only 58 of 120 paired stage/layer groups have every within-process MAD at most 5%;
12 of those lose more than 10%. Keep the noisy groups and ranges: maximum within-run
MAD is 18.02%, and one case's largest process-median latency is 19.05% above its smallest.

The six full alpha memory observations pass the shared validator and unchanged
budgets. Median after-GC RSS is 106627072 bytes before versus 96264192 bytes for v2
(**9.883 MiB lower**); sampled-peak medians are 106659840 versus 106778624 bytes.
Lower idle RSS is not lower peak RSS, and reverting the policy would surrender that
observed idle-memory saving. The 32 MiB surplus limit is experimental; the established
83,853,312-byte bound is per thread-local pool, not process-wide.

Preserve `2026-09-06-pool-fixed-native-{before,v2}-artifacts`, the host record and
runner, all `2026-09-06-pool-fixed-native-layers-{before,v2}-*-r{1,2,3}.json`, all
`2026-09-06-pool-fixed-native-memory-{before,v2}-alpha-r{1,2,3}.json`, and their receipts.
The host record explicitly records other active applications: CPU0 affinity and
one-thread environment settings do not establish a quiet host or observed Rayon
pool size. All observations remain local warmed diagnostics.

**DONE locally — matched native canary capture, not acceptance:** six fresh processes
under `2026-09-06-pool-fixed-native-canaries-{before,v2}-add-canaries-r{1,2,3}.json`
complete the nine-case full-round Add/1M/sum/concat/sort selection. Original reports,
receipts and three pairwise comparison verdicts are preserved. All six pass the
current lifecycle/schema validator; 162 measurements contain 1,944 timing rounds.
`2026-09-06-pool-fixed-native-canaries-summary.json` and its adjacent helper retain
all 27 implementation rows, original-byte identities, every process median/MAD and
range, and the historical producer hashes verified before subsequent tooling edits.
The supplemental `2026-09-06-pool-fixed-native-canaries-preflight.json` again records
active unrelated applications. No builds/tests overlapped the serialized observations.

Only one of 14 ndarx case/surface rows passes all six within-process and both
across-process 5% MAD checks: preallocated 1K Add is 7.89% faster for v2 by the
median-of-process-medians. Even there, baseline process medians span 3.350–4.025
million ops/s (20.14% max/min spread), so this is not controlled preservation proof.
Preallocated 100K Add is 21.76% slower in the aggregate, but v2's within-process MAD
reaches 5.55%, across-process MAD is 5.52%, and process medians span 47929.27–68435.49
ops/s. Its pairwise throughput changes are -20.63%, -29.40% and +5.54%: retain the
warning and every observation, not a single accepted-regression claim. Apparent
allocating 100K gains are also unstable, including the Float64Array control; do not
attribute them to the pool policy. Neither retaining v2 nor reverting the complete
pool bundle has earned acceptance from these runs.

Quiet-host confirmation, repeated stable canaries and the pool-policy decision are
OPEN. The deterministic 40-buffer boundary and cold capacity-transition cost remain
valid diagnoses, but these noisy canaries cannot validate a production replacement.
Subsequent tooling now bounds the compiler probe and scopes its fields as collector
declarations, not artifact build facts. The preserved canaries keep their original
metadata; fresh comparisons must capture both sides under the new scope, never
rewrite the old reports or combine interpretations. A native 17-element smoke checks
the new asynchronous path only and contributes no performance acceptance evidence.
Wider executable layout coverage is now DONE locally, as recorded below. Causal analysis,
pool trade-offs and protected acceptance stay OPEN; this does not change the preserved results.

### Wider executable diagnostic packet — DONE locally, numerical acceptance OPEN

`benchmarks/layout-cases.mjs` defines a versioned 90-case Float64 add/copy/matmul catalog;
`bench:layout` runs a 16-case default overview or explicit bounded selections. Allocating
add/copy cover 1K/100K/1M and each +/-1 neighbor with contiguous and genuine last-axis
+2/-2 views, plus 64x64 transpose coverage. Matmul covers 63/64/65 squares, tall/wide
rectangles, the recorded stable batch and a broader batch across all four layouts.
Stable, experimental and raw APIs share logical values and per-case work counts where
supported. Unsupported stable contracts are explicit, identical aliases are measured once,
and full numerical/backing/ownership checks stay outside timed regions. Complete Williams
cycles, payload/call bounds, raw rounds and the shared finalizer-aware RSS checkpoints
prevent this from becoming an unbounded bulk microbenchmark. Local package/native/source
fingerprints and fresh owned output handling are shared with the creation/view runner;
they are not authenticated retained evidence or complete executed-module coverage.

The dependency-free `crates/core/examples/layout_matmul.rs` uses the same logical cases
but drops each output inside its timed operation. It records that distinct lifetime,
layout/stride metadata and bounded raw rounds, with full correctness and unchanged-backing
checks. It does not identify core-only allocation cost, RSS or JavaScript finalizer behavior.
Its four functional tests pass with default and no-default features, formatting passes,
and a compiled no-timing `--list` comparison matched all 90 ordered JS case objects.
`bench:layout:catalog` and CI now enforce that parity; wiring does not imply a completed
hosted run. Canonical comparison cases and the existing supported-root linalg inventory
are unchanged; the diagnostic sidecar now points to runnable stepped-view probes.

`bench:views` preserves all 29 original native experimental creation/view labels and work
caps, adds lazy exact-case selection and import-safe help/list, and splits fixed rounds
into at most 4096 calls / 32 MiB of output payload per batch. Untimed settlement, observed
RSS guards, sampled shape/dtype/value checks and view/copy ownership checks bound and
characterize this diagnostic; the samples are not a full numerical oracle or a matched
stable/raw/core decomposition. It now writes fresh source-bound JSON. Payload ceilings
exclude wrappers/allocator overhead, RSS checkpoints are not peaks, and GC settlement
does not prove finalizer completion.

**Next executable evidence packet remains OPEN:** establish quiet-host conditions and
repeat the matched native Add/canary and memory packet specified in R5.1-B3 of `plan.md`,
using three fresh processes per side and new report paths. Once a gap is reproducible,
use the new explicit layout selections and adjacent shapes to narrow it, then add only
the bounded component instrumentation needed in the facade/adapter/core owners to explain
it. Whole-operation timing differences do not by themselves isolate wrapping, allocation
or kernel cost. This tooling slice supplies no accepted throughput gain or new NumPy ratio.

### Historical baseline context

The directional baseline was captured on 2026-07-14 with:

- Intel Core Ultra 5 245KF, 14 logical CPUs, and 63.5 GiB RAM;
- Node.js 22.22.3 and Rust 1.95.0;
- CPython 3.12.10, NumPy 2.2.6, and scipy-openblas 0.3.29; and
- separate fixed-one-thread and inherited-thread policies.

All 23 comparison cases passed dtype, shape, value, allocation, and input
immutability validation. The report was produced from a dirty checkout and the
complete source/artifact match was not established, so the numbers below are
diagnostic priorities, not publishable release claims. Phase 0 replaces them
with an immutable controlled-host baseline before performance gates are
enabled.

R5.1-A now provides the artifact boundary required for that replacement: clean native/Wasm
identities, generated JavaScript closure identities, a shared fail-closed eligibility policy for
comparison/Wasm/memory reports, and an injected installed-package runner. All three retained
report paths bind their loaded package to the retained archive record; the focused tests also
cover runner arguments, archive immutability, and realpath escape rejection. This does not
validate the historical numbers retroactively or create a protected baseline. The next evidence
capture must use the retained archive runner on the controlled host; checkout reports remain
diagnostic even when their timings are useful.

### Historical deficits (July 2026; remeasure before prioritizing kernels)

Percentages are throughput relative to NumPy in the fixed-one-thread report
unless the row says otherwise. Stable and experimental surfaces remain
separate.

The causes in the next table are leading hypotheses derived from the size and
surface ratios. Phase 0 must confirm them with layer-level measurements before
implementation begins.

| Family | July 2026 diagnostic evidence | Leading hypothesis | Beta relevance |
|---|---:|---|---|
| Allocating add, 1K | stable 7.9%; experimental 12.9% | Fixed call, validation, wrapping, and allocation costs dominate | Diagnostic boundary case; protect it, but do not make it a NumPy floor |
| Allocating add, 100K | stable 16.6%; experimental 17.3% | Stable overhead is small here; the remaining deficit is below the facade | Supported bulk case and the largest add blocker in that snapshot |
| Allocating add, 1M | stable 204.8%; experimental 212.0% | Bulk kernel is already strong | Must not regress |
| Concatenate, 2x1K | stable 11.2%; experimental 15.1% | Pair validation, JS-to-native list marshalling, allocation, and two small copies dominate | Diagnostic boundary case |
| Concatenate, 2x100K | stable 92.0%; experimental 93.1% | The contiguous core path is close to NumPy | Supported bulk case; close the remaining gap without harming small or strided paths |
| Matmul, 64x64 | stable 45.8%; experimental 48.0% | Small GEMM/backend overhead | Diagnostic size, but useful for backend crossover tuning |
| Matmul, 256x256 | stable 71.7%; experimental 72.3% | Portable GEMM misses the proposed 80% bulk floor | Beta blocker if used for a performance claim |
| Matmul, 512x512 | stable 78.2%; experimental 79.3% | Just below the proposed floor | Beta blocker if used for a performance claim |
| Inherited matmul, 256x256 | stable 16.4%; experimental 16.2%; MAD about 18% | The then-current outer-Rayon/backend policy was unstable and likely partitioned this size badly | Must be diagnosed before inherited-thread results can guide a release |
| Sort, 100K and 1M | experimental 55.3% and 53.5% | Comparator, scan, copy, and algorithm costs remain | Experimental optimization; becomes a gate only if sort enters the beta contract |
| Wasm add, 100K and 1M | 8.6x and 3.6x slower than native | Scalar Wasm and boundary/storage costs dominate | Fallback-quality work, separate from native-vs-NumPy claims |
| Wasm matmul, 128 and 256 | 26.1x and 7.8x slower than native | Scalar portable GEMM is not competitive | Fallback-quality work; selected Wasm flavor needs its own target |
| Wasm sum, 1M and 10M | about 1.1x slower than native | Large contiguous reduction is already healthy | Must not regress |

The standalone regression suite also shows that `shape` access and `take` are
far behind direct JavaScript property/loop baselines. Those rows are not yet
operation-aligned: direct JavaScript reuses output storage while ndarx returns
a validated array result. They are profiling signals, not proof that the core
gather kernel is equally far behind. Workstream 5 adds fair cases before
changing the indexing API or implementation.

### 2026-07-15 execution result

The first Workstream 1 candidate was rebuilt and rerun from the then-current dirty
checkout. The portable GEMM outer-task minimum was raised from 16 to 128 output
rows. This is a general task-granularity change, not a shape-specific branch.
Those reports were diagnostic and remain ineligible historical evidence. A clean
checkout alone does not now establish eligibility: R5.1-A requires the retained
archive runner and matching source, package and emitted-closure identities.

- Focused inherited-thread 256x256 matmul improved from the pre-change
  17.8%-of-NumPy run to 34.4%, while MAD fell from about 22-23% to 2.1-5.0%.
  The complete inherited comparison measured 26.4% with MAD below 5%.
- The complete fixed-thread comparison measured 39.8%, 68.5%, and 81.1% of
  NumPy at 64x64, 256x256, and 512x512. The 512x512 fixed case exceeded
  80% in that diagnostic run; neither case has an accepted controlled baseline.
- The inherited 1000x1000 linalg canary still uses useful parallelism, but it
  is not yet a release decision row: isolated post-change runs ranged from
  79.9 to 104.8 ops/s for 7-14 workers (each run's MAD was at most 3.3%).
  That cross-run spread is larger than the permitted change, so the accepted
  controlled baseline must be repeated before declaring a large-matrix win or
  regression.
- `cargo test --locked -p ndarx-core` passed (722 unit, 10 checked-shape, and
  7 storage-safety tests); `npm run test:ci` passed all 3,058 tests; public API,
  typecheck, comparison-schema, memory-alpha, and native regression checks also
  passed. The refreshed Wasm report preserved near-parity reductions but still
  shows the known add/take/matmul fallback gaps.

Historical decision: retain the general 128-row policy, which remains implemented
in `crates/core/src/tuning.rs`. The sampled medium-size behavior improved, but
the historical runs do not establish a protected-canary pass or rule out a
large-matrix regression. Current next step: complete R5.1-B's causal profiling and trusted
enforcement, then accept fresh controlled evidence before further
kernel selection. Profile backend/core/task layers and evaluate a packageable
backend or calibrated crossover; do not add thresholds from the July runs alone.
Reprioritize Workstreams 1–6 from that evidence while preserving all canaries.

### Performance that must be preserved

The proposed protected canary set starts with the following July diagnostic wins;
all percentages must be remeasured before baseline acceptance:

- fixed-thread stable allocating add at 1M, historically about 205% of NumPy;
- stable sum at 1M and 10M, historically about 150% and 322% of NumPy;
- experimental preallocated add at 100K and 1M, historically about 102% and 107%;
- experimental cumsum at 100K and 1M, including the much faster preallocated path;
- stable concatenate at 2x100K, historically about 92%;
- experimental sort at 1K, historically about 121%;
- native/Wasm large-reduction parity; and
- the current memory contract, correctness matrix, aliasing behavior, dtype
  rules, and stable-facade identity.

An optimization does not pass merely because its target case improves. It must
also keep this canary set, the relevant layout/dtype siblings, and the memory
contract inside their declared gates.

## Quantitative destination

The canonical beta policy remains the policy in the roadmap:

| Gate | Required result |
|---|---:|
| Controlled-baseline regression | Proposed R5.1-B policy: every protected case at least 90% of its accepted baseline after stability passes; noise cannot relax the floor |
| Stable-facade overhead | Stable at least 95% of experimental for exact shared-kernel cases |
| Matched JavaScript bulk baseline | Stable at least 100% for supported matched cases at 100K elements or larger |
| NumPy bulk floor | Stable at least 80%; 100% is the optimization target |
| Measurement stability | MAD at most 5% for every result used in a beta decision |
| Repeat-workload memory | No more than 10% above the accepted steady-state and peak-RSS budgets |

The NumPy bulk floor applies to supported add, reduction, join, and matmul
cases at 100K elements or 256x256 and larger under fixed-one-thread execution.
Small boundary cases remain protected against regression but are not required
to match NumPy. Experimental sort and cumsum ratios are not product gates until
those operations are deliberately promoted.

Wasm needs a separately reviewed target after scalar, SIMD, and relaxed-SIMD
release artifacts are measured on the same host. Until then, the plan uses
native/Wasm ratios only to prioritize work and protects the already-good large
reduction cases.

## Non-negotiable operating rules

1. Optimize an operation family, not a benchmark literal. No size, slice, or
   shape special case is accepted unless it represents a documented general
   dispatch class with neighboring-size and neighboring-layout evidence.
2. Keep fixed-one-thread and inherited-thread reports separate. A win in one
   policy cannot compensate for a regression in the other.
3. Profile before changing architecture. First separate facade, adapter,
   allocation, core-kernel, and result-wrapping time.
4. Change one semantic owner at a time. Core kernel work belongs in
   `crates/core`; adapters translate; the stable facade validates and
   normalizes public inputs.
5. Preserve exact allocation contracts. An allocating operation cannot be
   compared with or silently converted into an `out=` operation.
6. Preserve dtype, layout, aliasing, NaN, signed-zero, overflow, and error
   semantics. Fast paths must fall back to the characterized general path.
7. Run correctness, safety, memory, and benchmark canaries from the same built
   candidate. Do not accept checkout-only binaries or stale ignored artifacts.
8. Reject unstable evidence. Rerun MAD-over-5% cases; do not average them into
   a pass or tune thresholds from a noisy result.
9. Keep dependency and binary-size costs visible. A tuned BLAS or sorting
   dependency must be licensed, packaged, and tested on every claimed target.
10. Document every accepted threshold and backend decision in the owning
    developer documentation and runtime diagnostics.

## Phase 0 - Establish trustworthy before/after evidence

Priority: P0. Status: PARTIAL. Source work and external evidence are separate;
see R5.1-B1–B4 in [`../plan.md`](../plan.md) for file-level tasks and acceptance.

### Work

- Finish and commit the current candidate, then build native, scalar Wasm,
  SIMD Wasm, relaxed-SIMD Wasm, and TypeScript artifacts from that exact clean
  revision.
- **DONE locally (R5.1-A):** complete native/Wasm and emitted-JavaScript identities,
  retained-package isolation and shared report eligibility. Preserve their tests;
  do not rebuild this foundation or treat clean checkout reports as retained proof.
- **PARTIAL source (R5.1-B1/B2):** the pure checkout diagnostic evaluator and its
  real CLI decision tests, separate native comparison/memory original-byte evaluators and offline
  filesystem/atomic-verdict CLI are DONE. Integrate trusted collection and authenticated
  original retained reports. Reject invalid metrics before aggregation, enforce
  candidate as well as baseline stability, and test numeric decisions and actual
  CLI exit paths. The checkout evaluator's former unbounded RSD allowance is removed.
  **DONE locally:** native comparison pre-cleanup artifact/archive binding and digest-pinned
  baseline-set preflight (`scripts/protected-gate-inputs.mjs`), including early envelope pinning
  before payload reads and shared baseline condition/observation checks. **Next source step:**
  a sequential retained required-backend attempt under one owned measurement lease, followed
  by exact-run artifact download and separately authorized baseline review in the protected
  workflow. Preserve the B2/B4 distinction; no successful preflight grants execution authority.
- **PARTIAL source (R5.1-B3):** matched JS/core add probes, narrow preallocated Add
  virtual-address diagnostics and explicit diagnostic
  per-flavor execution in disposable consumers are DONE. Native-memory pure/offline
  decisions, native-byte/stable-closure producer descriptors, nine-process retained memory
  collection and explicit required timing+memory offline aggregation are also DONE, reusing
  the unchanged alpha memory JSON/validator contract. Schema-4 Wasm producer/alpha repair
  and protected per-flavor decisions/collection plus explicit required-backend offline
  composition are DONE locally under B3 item 2. B3 item 3's versioned 90-case/16-default
  stride/layout/matmul catalog, matched supported native layers, separate core immediate-drop
  runner, bounded 29-case creation/view CLI and catalog-parity CI wiring are also DONE locally.
  Causal component profiling, trusted workflow/host activation and reviewed budgets/baselines
  remain OPEN. Do not promote diagnostic cases into the protected canonical contract.
  Keep custom cases report-only; no scope-only pass establishes combined acceptance.
- Select a controlled host profile: performance power mode, stable background
  load, fixed Node/Rust/Python versions, compiler flags, CPU topology, and
  thermal procedure.
- Capture three complete fixed-one-thread reports and three inherited-thread
  reports. Require every decision case to meet the 5% MAD rule.
- Accept the first protected native and memory baselines in a separate reviewed
  change. Keep Wasm baselines per flavor rather than merging them.
- **DONE for elapsed add timing:** diagnostic harnesses cover stable facade,
  experimental entry point, raw native adapter and Rust core with explicit
  allocation/lifetime differences. **DONE locally:** ordered Rust System-request
  counters, repeated-size JS stages, fixed-cardinality pool request diagnosis and
  cold allocation/release observations and exact retained-count JS control.
  **OPEN:** pool latency/memory acceptance,
  causal analysis for other operations, direct pool-hit instrumentation if needed,
  isolating wrapping costs and performance analysis of the new operation/layout coverage.
- **DONE locally:** deterministic contiguous neighboring sizes in
  `benchmarks/diagnostic-slices.mjs`. Positive/negative-stride, transpose and non-square/batched
  probes now have executable coverage in `layout-cases.mjs`, `layout-diagnostics.mjs` and
  the standalone core example; the sidecar names their owning runner. Their causal analysis
  and numerical acceptance remain OPEN. Do not add diagnostics to canonical cases without review.

Implementation status (local): the manual workflow, shell-safe launcher, clean
identity checks and contiguous generator exist. However, `regression.mjs` still
benchmarks a checkout using schema-2 baselines; it does not consume the retained
comparison/Wasm/memory reports or recompute their loaded emitted closure.
The 2026-09-05 source audit reproduced invalid baseline and high-candidate-noise
cases; the checkout evaluator now rejects both. Unique observation IDs
also do not prove independent collection or review. Thus, this is initial tooling,
not a complete fail-closed protected gate. B1–B3 can proceed without a host;
B4 must then accept real repeated evidence and reviewed baselines on the declared
host. No existing local report or workflow exit establishes that acceptance.

### Exit

- The source/artifact prerequisite is true for every retained report.
- Repeated results are stable enough to distinguish a 5-10% change.
- Every priority gap has an attributed dominant layer rather than a guess.
- The protected canary and memory baselines are reviewable and reproducible.

## Workstream 1 - Matmul backend and thread policy

Priority: P1. Estimated size: large. July diagnostics showed a 256x256 deficit
and mixed 512x512 floor results; inherited-thread behavior varied substantially.
Fresh controlled measurements must establish the current deficit and priority.

Owning seams:

- `crates/core/src/blas.rs` for GEMM dispatch and data flow;
- `crates/core/src/tuning.rs` for portable-backend crossover thresholds;
- Cargo feature/package assembly for the selected production backend; and
- runtime diagnostics for reporting the backend actually used.

### Investigation matrix

- Backends: portable `matrixmultiply`, faer, and the packageable tuned BLAS
  candidate.
- Thread counts: 1, 2, 4, physical-core count, and inherited environment.
- Shapes: square 64/128/256/512/1024 plus representative tall, wide, and
  batched shapes.
- Inputs: C-contiguous first, followed by characterized copy/conversion cases.
- Measurements: complete call, core GEMM only, output allocation, input
  conversion/copy, task count, chunk rows, and variability.

### Changes to evaluate

- Disable outer Rayon splitting for sizes where repeated small GEMM calls lose
  to one serial portable GEMM. The current 4,000,000-work threshold and
  128-rows-per-task rule are hypotheses, not permanent constants.
- Calibrate portable crossover from a grid, then encode one general policy with
  boundary tests. Do not tune only 256x256.
- **DONE locally:** the portable GEMM minimum task size was raised from 16 to
  128 output rows. This general policy still needs controlled 256/512/1000 and
  neighboring-shape evidence; its implementation is complete, its performance
  acceptance is not.
- Prefer a tuned backend that owns its own threading for release matmul, and
  never wrap it in outer Rayon. Enabling the existing `mkl` feature alone does
  not satisfy this because it does not currently own matmul.
- Remove any remaining avoidable input or output conversion after core-only
  profiling proves it is material.
- Package and smoke-test the chosen backend on every native target included in
  a performance claim. Record license, binary-size, load, and ABI effects.

### Acceptance

- Fixed-thread stable matmul reaches at least 80% of NumPy at 256x256 and
  512x512; 100% remains the target.
- Inherited 256x256 and 512x512 have MAD at most 5% and no unexplained collapse
  relative to the selected backend's thread policy.
- Stable remains at least 95% of experimental.
- No protected add, reduction, join, memory, or correctness canary regresses.

## Workstream 2 - Allocating add and stable-boundary overhead

Priority: P1 for the 100K bulk case; P2 for 1K. Estimated size: medium.

Owning seams:

- `js/stable-api.ts` for stable validation and result wrapping;
- `src/lib.rs` for N-API translation;
- `crates/core/src/ufunc.rs` for same-shape contiguous output; and
- `crates/core/src/ndarray.rs` and `pool.rs` for final storage allocation.

### Work

- Decompose stable, experimental, raw-adapter, and core throughput at 1K,
  100K, and 1M. The stable/experimental ratio is already about 96% at 100K and
  1M, so do not attribute the 100K deficit to the facade without evidence.
- Count stable metadata-cache lookups, proxy crossings, raw receiver lookups,
  N-API object construction, storage allocations, and full-buffer writes per
  call.
- If stable validation is material, obtain each operand's cached metadata once
  and pass it through validation rather than repeating WeakMap/proxy work.
- If output construction is material, add a sound typed-final-storage path or
  direct initialized byte-storage path that avoids a second full copy. Keep
  allocation layout ownership explicit; never reintroduce cross-layout `Vec`
  ownership transfers.
- Recheck the ufunc parallel crossover around 100K-1M. Preserve the strong 1M
  result and avoid spawning work below the measured crossover.
- Keep `out=` experimental unless the product contract deliberately promotes
  it. Do not claim an allocating improvement from a preallocated result.

### Acceptance

- Stable allocating add at 100K reaches the 80% NumPy floor first, then the
  100% target, without reducing the current 1M canary below its protected
  baseline.
- Stable is at least 95% of experimental for 100K and 1M.
- The 1K case improves only through a general reduction in fixed overhead; it
  is not blocked on NumPy parity.
- Same-shape, broadcast, strided, aliasing, integer, and Wasm correctness cases
  remain unchanged.

## Workstream 3 - Concatenate copies and pair marshalling

Priority: P1 for closing the 2x100K bulk gap; P2 for the 2x1K boundary case.
Estimated size: medium.

Owning seams:

- `js/stable-api.ts` for pair snapshot and shape validation;
- `src/lib.rs` and `crates/wasm/src/lib.rs` for list translation; and
- `crates/core/src/concat.rs` for ordered source guards and contiguous copies.

### Work

- Measure stable pair validation, JS array creation (`pair.map`), adapter list
  conversion, core lock acquisition, output allocation, and memcpy separately.
- Preserve the current general contiguous implementation first. For axis 0,
  same dtype, and C-contiguous inputs, verify that exactly one output
  allocation and one copy per source occur.
- If adapter list marshalling dominates two-input joins, consider an internal
  two-source binding used by the stable pair contract. It must delegate to the
  same core semantic owner and must not add a new public API.
- Reuse one captured metadata record per input in the stable facade if repeated
  shape/dtype/layout queries are measurable.
- Keep the ordered distinct-storage guard model and all alias/overlapping-view
  tests. A faster lock order that can deadlock or observe mutation is rejected.
- Add neighboring two-source and multi-source diagnostics so a pair fast path
  cannot regress general concatenate.

### Acceptance

- Stable 2x100K concatenate reaches at least 100% of its matched JavaScript
  bulk baseline and targets 100% of NumPy.
- Stable remains at least 95% of experimental at bulk size.
- The 2x1K case improves through general fixed-cost removal, with no special
  NumPy parity requirement.
- Axis, promotion, strided, empty, aliasing, and multi-input behavior passes.

## Workstream 4 - Sorting algorithm and output storage

Priority: P2 while sort remains experimental. Estimated size: medium to large.

Owning seam: `crates/core/src/sort.rs`, with storage construction in
`crates/core/src/ndarray.rs` and pool behavior in `crates/core/src/pool.rs`.

### Work

- Split the measurement into finite-value scan, input copy, comparator sort,
  parallel sort, output-storage construction, and result wrapping.
- Benchmark candidate algorithms on deterministic finite, duplicate-heavy,
  already-sorted, reverse-sorted, signed-zero, infinity, and NaN fixtures.
- Preserve NumPy-compatible NaN-last and signed-zero behavior explicitly. A
  finite fast path may use a cheaper comparator only after characterization
  proves equivalent ordering for the contracted cases.
- Avoid converting a completed `Vec<f64>` into byte storage through another
  full copy if a sound typed final-storage constructor can own it directly.
  The constructor must retain the original allocation layout.
- Calibrate serial/parallel crossover across neighboring sizes. Keep the 1K
  canary and do not let a 500K threshold become an unreviewed magic number.
- Add a dependency only if it wins across fixtures and its maintenance,
  licensing, binary-size, and Wasm implications are acceptable.

### Acceptance

- Experimental 100K and 1M sort target 100% of NumPy and must first cross 80%
  before promotion is considered.
- MAD is at most 5%, and 1K sort stays inside its protected baseline.
- Exact membership, NaN placement, signed-zero policy, axis sorting, dtype,
  and allocation tests pass.

## Workstream 5 - Fair indexing and metadata evidence

Priority: P2. Estimated size: medium. Do not optimize from the current
unmatched direct-JS ratios.

Owning seams:

- `js/stable-api.ts` for index snapshot and public contract;
- `src/lib.rs` and `crates/wasm/src/lib.rs` for number-to-index conversion; and
- core indexing for the gather loop and output construction.

### Work

- Add operation-aligned `take` cases: same input/index fixture, dtype, axis,
  allocation contract, and result shape for ndarx, NumPy, and JavaScript.
- Add a separate preallocated JavaScript diagnostic rather than mixing it with
  allocating ndarx results.
- Measure JS index snapshot, `Vec<f64>` N-API marshalling, validation and
  conversion to `isize`, core address calculation, gather copy, and output
  wrapping.
- Evaluate a typed-index adapter path only if marshalling dominates. Any public
  `Int32Array`/`BigInt64Array` support is a contract decision, not a hidden
  benchmark shortcut.
- Measure cached metadata access against an ordinary non-Proxy object and the
  experimental/raw layers. Treat shape access as fixed API overhead, not a
  bulk-kernel target.

### Acceptance

- A fair report identifies the real take bottleneck and becomes the only basis
  for an indexing speed claim.
- Stable facade semantics, index bounds/errors, negative indices, axis rules,
  and caller-input snapshotting remain intact.
- No public API expansion occurs solely to win a microbenchmark.

## Workstream 6 - Wasm fallback performance

Priority: P2 after native semantic and storage paths stabilize. Estimated size:
large.

Owning seams:

- `crates/wasm/src/lib.rs` for translation;
- shared core kernels for algorithmic work;
- Wasm build/loader selection for scalar, SIMD, and relaxed-SIMD flavors; and
- the native/Wasm diagnostic worker for matched evidence.

### Work

- Run the same four-sample alternating-order diagnostic for every shipped Wasm
  flavor. Record actual selected flavor and artifact digest.
- Separate boundary conversion and result wrapping from core Wasm execution.
- Confirm whether add/indexing gaps come from memory copies, scalar codegen,
  allocator behavior, or adapter conversion before adding Wasm-specific code.
- Prefer shared core improvements and SIMD-enabled compilation. Add a
  Wasm-specific kernel only where target constraints genuinely differ and it
  remains covered by shared semantic tests.
- Evaluate a tiled Wasm GEMM suited to available SIMD rather than assuming the
  native portable backend is optimal under `wasm32`.
- Protect large reductions, which are already within about 14% of native, and
  keep scalar Wasm as a correctness fallback even if SIMD becomes the normal
  performance flavor.
- After flavor baselines are stable, propose per-family Wasm floors for add,
  reduction, indexing, and matmul in a reviewed roadmap change.

### Acceptance

- Every Wasm flavor passes the complete supported contract and reports its
  identity truthfully.
- Selected-flavor add, take, and matmul improve materially without regressing
  large reductions, memory, scalar fallback correctness, or package loading.
- No native-vs-NumPy release claim includes Wasm results.

## Phase 7 - Convert accepted gains into protected product evidence

Priority: P0 before beta. Estimated size: medium.

### Work

- Build the exact packed release artifact with the selected native backend and
  Wasm flavors, then run all performance and correctness checks through a clean
  consumer installation.
- Run at least three fixed-thread and inherited-thread repetitions on the
  controlled host. Reject or investigate every decision row above 5% MAD.
- Compare against the reviewed protected native, memory, and per-flavor Wasm
  baselines. Missing or incomparable evidence fails closed.
- Promote only stable supported cases into beta gates. Keep experimental
  results visible without treating them as product guarantees.
- Record compiler flags, target features, backend, package digest, source/build
  identity, CPU/OS/power profile, thread pools, and memory lifecycle.
- Update runtime, benchmarking, architecture, release, and changelog documents
  with the actual selected policies and remaining limitations.

### Exit

- All current supported bulk cases meet the 80% NumPy floor and target 100%.
- Matched stable JavaScript bulk cases meet or exceed 100%.
- Stable facade throughput is at least 95% of experimental on shared kernels.
- Every protected case remains at least 90% of its accepted baseline, all
  decision rows meet the 5% MAD requirement, and memory stays within budget.
- The exact package—not a checkout-only build—reproduces the evidence.

## Execution order and review gates

| Order | Deliverable | Review gate before continuing |
|---:|---|---|
| 1 | R5.1-B1–B3 evaluator/report/coverage implementation, then B4 controlled baseline | Numeric/provenance rejection tests pass; original retained reports match exact archives; independent repetitions are stable and reviewed |
| 2 | Matmul backend/thread decision | 256/512 floors met; inherited variance understood; packaging cost accepted |
| 3 | Allocating add 100K | Bulk floor met; 1M add and reductions protected |
| 4 | Concatenate 2x100K | Matched-JS gate met; alias/general paths protected |
| 5 | Fair take/metadata evidence | Operation-aligned bottleneck established before API changes |
| 6 | Sort work, if beta scope warrants it | 100K/1M cross 80%; semantic fixtures green |
| 7 | Wasm flavor and kernel work | Selected flavor improves; scalar correctness and reductions protected |
| 8 | Exact-package controlled gate | All beta performance, stability, memory, and provenance gates pass |

Each optimization change should contain one hypothesis, one owning seam, one
focused benchmark report, and the full relevant canary result. If a hypothesis
is disproved, revert the experimental complexity rather than retaining a new
abstraction with no measured benefit.

## Standard verification for every accepted optimization

Use the exact commands and controlled variants documented in
[`benchmarking.md`](benchmarking.md). At minimum:

```bash
cargo fmt --all -- --check
cargo clippy --locked --workspace -- -D warnings
cargo test --locked -p ndarx-core
npm run test:ci
npm run typecheck:public
npm run api:check
npm run memory:alpha
npm run bench:comparisons:test
npm run bench
npm run bench:comparisons
npm run bench:wasm:report
```

Use `npm run bench:parallel` and a separately named inherited-thread comparison
for threading work. All Vitest benchmarks remain one-shot; never use plain
watch-mode `vitest bench` in automation.
