# Current speed-answer packet

**Updated 2026-09-26; S0 DONE, S1 source complete but artifact smoke OPEN,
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
[benchmarking](benchmarking.md), and the [Q1–Q5 performance queue](../plan.md#immediate-execution-queue).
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
| S3 — answer before optimizing | On a reserved quiet host, repeat the current NumPy 2.5.3 preflight and run three independent `bench:retained --suite comparison` reports plus `bench:alpha:floor` exactly as in [the current scorecard](benchmarking.md#current-alpha-scorecard). In a *separate* quiet window, run the S1 retained workflow full profile in at least three fresh processes per peer/case. Record idle/load, power/thermal and concurrent-work checks, CPU/OS/Node, compiler, BLAS identity and observed NumPy pool counts, ndarx/peer backend, raw rounds, setup/conversion, warm and cold task, RSS and failure receipts. Do not run builds, installs, tests or another benchmark during timed regions. | Per-case PASS/BELOW-FLOOR/INCONCLUSIVE/INVALID NumPy table; separate descriptive JS-peer and workflow table with provenance, correctness and process variation. **OPEN:** only a current five-case checkout A/B/B/A smoke and single full-profile correctness run exist; the older full A/B/B/A used a rejected buffer implementation. Quiet-host retained NumPy and exact-archive peer packets are still missing. A busy host or invalid provenance is not a slowdown. |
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
