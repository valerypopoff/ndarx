# Historical recovery and execution ledger

Archived on 2026-10-23. The content below preserves the previous plan, including
its completed work, failed experiments, candidate identities and dated priorities.
It is historical evidence, not the current work queue. Words such as "current",
"next", "immediate" and "DONE" below belong to the date and scope of their entry.
Use [plan.md](plan.md) for execution order and
[the competitive product plan](docs/competitive-improvement-plan.md) for new work.
Existing numerical, safety and release contracts remain in force unless their
owning implementation and documentation are deliberately revised together.

## Active product milestone — reliable Windows-first developer preview

**Current product step (2026-10-15): Windows-first self-service preview.**
There are no independent testers, so A5 cannot be completed by more
maintainer-run checks. **DONE: the standalone stress-sized CSV application and
fresh local-archive exercise** in the [developer-preview packet](docs/developer-preview.md).
**DONE locally: native shared-backing pressure accounting, facade metadata
ownership, ordinary-run/view/worker regressions, a 1 GiB consumer safety stop,
and native full-workflow acceptance.** Keeping metadata in the facade's existing
private state instead of a separate raw-array weak cache let all six fresh installed
Node 22/24 native runs complete. A regression fails when the removed cache is
restored. The packet retains the baseline and first-fix failures separately.

**DONE locally: memory attribution, the bounded Wasm decision, native headroom
improvement and the long-lived-worker soak.** The
[bounded memory-reliability packet](docs/developer-preview.md#next-implementation-packet-predictable-memory-for-real-jobs)
now records these implemented results:

1. Opt-in bounded phase traces distinguish JS heap, wrapper finalization and
   linear-memory capacity. Raw and facade Wasm both fail the million-row limit;
   forced-GC controls and reuse observations support delayed finalization, not
   a demonstrated permanent leak. Native later high-water is not parsing alone.
2. One evidence-led owner change in `crates/core/src/ufunc.rs` removes input
   snapshots and the second output-sized temporary from row broadcasting.
   New alias/offset/IEEE/tail tests prove the unchanged result contract and
   zero snapshots. No public API, thread threshold or pool policy changed.
3. Six new installed native CSV runs pass at 697–772 MiB with negative warm
   growth; the prior worst observation was 986.4 MiB. Six new 100-batch native
   worker soaks pass at 430–475 MiB with less than 5 MiB same-shape warm growth.
   The manual command is `npm run memory:soak:native`; it supplements, not
   replaces, the installed ten-iteration acceptance.
4. **Wasm acceptance remains OPEN: explicit storage/lifetime design hold.**
   The copy reduction did not fix its ordinary collection behavior; new exact
   archives still hit 1 GiB on both Node majors. The decision is DONE, the fix
   is not. Preserve the fallback contract and original acceptance target.

**DONE locally: MEM4 final validation for the row-broadcast candidate.** Both Node majors pass 4,047 native tests
and 3,950 Wasm tests with 97 expected skips each, packed native/all-flavor Wasm
smokes, post-GC memory checks and public/developer contracts. Core Rust passes
805 default and 802 portable tests; compatibility freshness passes at 1,966
definitions in 76 files. Exact local archive identities and failed attempts
remain in the canonical packet; this does not complete A3/A4.

**DONE locally: variance/std input-copy removal and its final validation.** Allocation
regressions reproduced a full input copy in each of mean and std. The combined
borrowing prototype passed numerical/installed CSV checks but failed one native
100-batch soak with 185.2 MiB warm-to-final growth; later passing controls do not
erase that failure. **Axis-reduction borrowing is REJECTED for this packet and
remains OPEN.** Its old implementation is restored. The narrower variance/std
change preserves arithmetic, layouts and ownership and removes a 64,000,000-byte
input copy per std call in the million-row workflow. Its final exact archives
pass all six installed native CSV runs at 686.0–771.5 MiB; six exact-binary
100-batch native soaks pass at 414.8–479.8 MiB with under 4 MiB warm growth.
Both Node majors pass 4,049 native tests and 3,952 Wasm tests plus 97 skips;
core Rust passes 812 default/809 portable tests and compatibility freshness
passes at 1,968 definitions/76 files. Package, post-GC and developer contracts
pass. The first Node 24 IPC-runner failure and unchanged successful retry are
retained separately. Wasm still fails the 1 GiB ordinary-run limit on both
majors; neither its lifetime gate nor axis borrowing is DONE. The detailed
[statistics packet](docs/developer-preview.md#next-packet-read-only-statistics-without-input-sized-scratch)
owns acceptance and remaining work. The row-copy
optimization is kept for verified allocation/memory benefit; controlled speed
acceptance is **INCONCLUSIVE** with 43–77% observed idle CPU load. Its observed
30–35 ms standardization versus the earlier roughly 110 ms is diagnostic only.
Use existing paired measurement/preservation rules when timing is suitable;
do not manufacture a current NumPy percentage. Wasm's ownership design can
proceed separately without blocking disjoint native work indefinitely. Defer
API expansion and another benchmark framework.
**DONE locally: native owner-lifetime diagnosis and bounded defer decision.** The
[OWN1–OWN4 packet](docs/developer-preview.md#native-owner-lifetime-diagnosis)
adds private diagnostic-build ledger counters and reuses the unchanged worker
soak to compare registered backing storage with RSS. Matched probes show pending
native finalization; all 900 wrappers/800 backing registrations release in final
GC controls. A weak-cache repair trial did not help and was reverted. The old
185.2 MiB failure is retained; it was not reproduced in the instrumented runs.
The retained ordinary build passes both Node majors' 4,051 native/3,953 Wasm
tests (98 Wasm skips), package/contracts and six installed native CSV runs plus
six native soaks with under 4.3 MiB warm growth. Inventory freshness passes at
1,970 definitions/76 files. **Next: implement the Wasm storage/lifetime design
under MEM2.** Axis borrowing remains deferred until a safe ownership fix passes
its original acceptance; no timing or release gate is completed by this packet.
This is local product dogfooding, not a validated alpha, beta, publication, cross-platform
claim, or replacement for A3/A4. Do not start another paid hosted rehearsal
until the cheap local/CI gate matches, the source is frozen, and a separate
run decision is made. If the maintainer later chooses a public experimental
preview to recruit users, make that a separate publication-policy decision;
do not silently waive the existing independent-user alpha gate.

**Historical local-first execution override (2026-09-26; execution priority
superseded by the October 11 product packet above):** The maintainer has paused
repeated paid GitHub Actions rehearsals. Finish Windows x64/Node 22 native and
forced-Wasm correctness, bounded memory, pinned-NumPy/peer diagnostics and one
measured supported-path improvement locally before freezing a new candidate.
The typed-output change remains a report-only experiment;
neither it nor its checkout benchmarks completes S3/S5 or A3/A4. A
2026-09-27 externally idle-checked, clean-source-`62b794f` three-run checkout scorecard
found 100K allocating Add at 14.4–15.7% of NumPy, 256² matmul at
70.3–70.7%, and the other six cases at 84.9–199.9%; one full 14-case
three-process peer/workflow diagnostic passed every oracle. This supports
provisionally keeping the transferable output path but identifies 100K Add
and output-heavy tasks as the next measured bottlenecks; all reports remain
local-only and ignored, not retained-archive or public-claim evidence. See
[the exact table and limitations](docs/speed-claim-plan.md#quiet-host-checkout-diagnostic-2026-09-27-not-s3-acceptance).
Once stable, do one clean exact-SHA A3 and decide separately whether to spend minutes on
one non-publishing A4. The alpha release and independent A5 gates are unchanged.
That decision was made for `5d1616b`: its isolated 51-command A3 and
12-artifact audit passed, but [A4 run `36344595275`](https://github.com/valerypopoff/ndarx/actions/runs/36344595275)
failed compatibility-matrix freshness (1,955 committed versus 1,959 current
static tests). The run was canceled before archive assembly to limit paid
minutes. The repaired local/CI gate and regenerated docs need a new clean-SHA
A3; no further paid rehearsal is authorized by this record.
See [the cost-gated speed packet](docs/speed-claim-plan.md#local-first-cost-gate-2026-09-26).
The September 27 bounded local packet was [100K Add diagnosis and one-owner
improvement](docs/speed-claim-plan.md#next-local-packet-isolate-and-improve-100k-add):
freeze exact controls, localize operation versus output-copy and pool costs,
make at most one justified change, run counterbalanced package A/B/B/A with
preservation and memory checks, and give a keep/revise/reject decision. Its
read-only diagnosis may start before Q1/Q2 finish; a pool-owner edit must be
folded into Q2 after Q1, and neither decision gate is silently completed.
No new hosted run is authorized by this local plan.

**2026-09-27 execution status:** read-only source and untimed allocation
checks completed; the layer runner passed correctness but its timing is
inconclusive with 22–37% total CPU utilization before timing. The maintainer
chose to keep Docker/WSL running. No Add source change or Q1/Q2 decision was made; continue the
packet's quiet-host control and layer attribution before selecting an edit.
The two identical `62b794f` local runtime copies passed smoke checks but are
not isolated installs or a changed B candidate. Historical Q1/Q2 package
timings are source-stale. See [the offline preparation receipt](docs/speed-claim-plan.md#2026-09-27-offline-preparation-while-timing-is-paused)
for identities, test counts, dry-run selections and the TLS safety caveat.
After commit `28980f6`, a fresh 24-sample idle check still ranged 18.6–26.8%
CPU; the A/A copies rehashed cleanly. That attempt ended without timing.
With separate authorization, a later Docker/WSL-off window passed external
idle checks and produced owner-context A/A and fixed-count Add controls. They
point toward output lifetime/pool capacity, not an isolated facade cost; no
production edit or Q1/Q2 performance disposition follows. See the
[quiet-window diagnosis](docs/speed-claim-plan.md#2026-09-27-owner-context-quiet-window-add-diagnosis).
The first 14-case local A/B/B/A full peer/workflow diagnostic was for a
non-transferable external-buffer prototype and is rejected as current evidence.
The repaired JS-owned buffer passed a fresh five-case A/B/B/A smoke and two
complete 14-case correctness/workflow profiles, including the new quiet-host
run. Quiet-host **checkout** NumPy timing is now collected, but none is
accepted archive evidence.

The later clean-`2357363` current-manifest Add retry failed its A/A timing
gate: the same-source NumPy 100K control ranged 29,015–45,892 ops/s across
three processes. Forward/reverse layer checks passed correctness and again
implicated allocating output lifetime, but found no independent one-owner
edit. No B package, A/B/B/A, or Q3/S5 acceptance resulted. Keep shipped pool
policy and Q1/Q2 dispositions unchanged; move to independent correctness and
product work until a new host-stability control or disjoint cost reproducer
justifies another speed packet. See the
[current-HEAD retry](docs/speed-claim-plan.md#2026-09-27-current-head-retry--timing-unknown-no-candidate).
The subsequent clean `e026eae` local A3 stopped at `adapter:check` after
prerequisites, Rust checks and native/scalar-Wasm/TypeScript builds passed:
`toF64TypedArray` was missing from the raw capability manifest. The method
backs supported owned-copy conversion on both adapters. Classify it as
required and restart A3 on a new clean SHA; do not splice the partial attempt
into a passing record. The [A3 ledger](docs/alpha-candidate-evidence.md)
retains this failure.

**Reviewed 2026-09-26. Status: OPEN — A1/A2 source work is DONE locally.
The last A3-proven exact source, `f48e534ab9ecd40335a6c13e043e135fa6d1b226`,
passed a separate 51/51-command clean-checkout A3 matrix and 12-artifact
identity audit; no A4 was run for it. The previous `01a3a61` source's authorized non-publishing A4 run
[`36256516775`](https://github.com/valerypopoff/ndarx/actions/runs/36256516775)
passed quality, Miri, sanitizer, all three extended fuzz targets, seven native
builds, Wasm build and archive assembly, but failed downstream. Packed test
jobs assumed an absent generated root `index.d.ts`; Linux Docker-built
bindings lacked an attested source identity; observations omitted the isolated
JavaScript comparison install; and the Node 24 temporary-registry probe lost
its response on a closed socket. Its archives are diagnostic only. The
newer source changes need a new clean-SHA A3 and eventual A4;
no accepted speed result exists.

Historical sequence:
Corrective `ddac1b4` passed its own 51-log clean-source A3 matrix after hosted
A4 run `36233525958` failed prerequisite lockfile, audit-tool and macOS test
checks for historical `8ab8eaa`. Replacement non-publishing A4 run
`36235951260` exposed empty-view indexing, Node 24 export-check and stale
compatibility-inventory failures. Its `09e696e` successor passed a new 51-command
clean-source A3, but hosted run `36237563777` found a second empty-view slice
case, Node 24 symbol-description drift and Windows test-runner instability.
The `8139a61` repair passed its own clean 51-command A3 matrix and 12-artifact
audit, but its A4 run `36239892847` failed. The subsequent `ecc1fc5` harness
repair passed a separate complete clean-SHA A3 retry (51/51); its first local
attempt and the Windows worker-channel failure are retained separately. A4 for
`ecc1fc5` ran as `36242039532` and its extended bounded-array fuzzer found
a product panic while copying a zero-element view. A deterministic local
regression reproduces it and a small source repair is under validation;
archives/observations, two independent real-user trials, publication and
seven-day validation remain OPEN.**
Produce one immutable, installable alpha candidate that two independent developers
successfully use in real Node.js numerical workflows, then record an evidence-backed
publish/no-publish decision. Authorized public promotion and seven-day validation are the
follow-through, not implied by this plan.

The detailed implementation owners, dependencies, tests, stop conditions and acceptance
criteria are in [`docs/alpha-delivery-plan.md`](docs/alpha-delivery-plan.md).
The forward execution packet is [candidate delivery and competitive value](docs/alpha-execution-plan.md):
clean candidate validation, two real applications, current retained scorecard, a bounded
numpy-ts/workflow comparison, one measured bottleneck improvement and user-led beta scope.
The [current speed-answer packet](docs/speed-claim-plan.md) specifies the missing
retained peer provenance, ordered measurement, per-case claim thresholds and
source-change revalidation. S0's contract table and S1's retained-workflow
runner are DONE locally as source/fixture work; S1's exact-archive full-profile
smoke and S2–S6 evidence remain OPEN. The committed `01a3a61` source has its
own historical A3 pass; the current downstream repair cannot inherit that pass.
This section supersedes older delivery-priority/"next" wording. The Q1/Q2 queue below
remains the bounded performance-decision track; its retry budgets, preservation rules and
acceptance floors are unchanged. Universal NumPy parity and a new optimization win are
not prerequisites for a narrow alpha. No candidate-specific external gate becomes DONE
because its supporting source code exists.

| Packet | Required outcome | Status |
| --- | --- | --- |
| A0 | Readiness/evidence ledger, operator and independent tester dependencies | PARTIAL — user is the operator; the proposed live tester pair was withdrawn. Maintainer-run application exercises cannot meet A5's independent-user gate. |
| A1 | Coherent bounded contract/workflow, Float64 ergonomics, and usable current-scorecard tooling | DONE locally — schema-2 portable identity preserves distinct retained-install receipts; no current scorecard timing result exists |
| A2 | Explicit reduction/pool candidate dispositions; preserve safety fixes and disclose unaccepted performance | DONE locally — three included-source dispositions are explicit; Q1/Q2 speed acceptance remains OPEN and separate |
| A3 | Reviewed source freeze and complete source-specific validation after A1 product work and A2 source disposition | `5d1616b` passed the previous 51-command local matrix and 12-artifact audit, but A4 exposed a missing generated-matrix freshness gate. The repaired source needs a new complete exact-SHA A3 including `compat:check`. |
| A4 | One hosted, validated archive bundle with all four required alpha observations | FAILED for `5d1616b`: run `36344595275` failed compatibility-matrix freshness and was canceled. No bundle or four observations were produced. |
| A5 | Two independent application integrations on that same unexpired bundle; reviewed release decision | OPEN |
| A6 | Separately authorized promotion, public-install verification and seven clean days | OPEN — follow-through |

**Next executable packet after the local-first optimization window:** validate the downstream
repairs and the selected supported-path change, commit a new exact SHA, repeat the full
clean-source A3 matrix, then obtain separate approval for any non-force
push and non-publishing A4 rehearsal. Retain its original
archive and observations only if that whole run passes.
The [evidence ledger](docs/alpha-candidate-evidence.md) retains the new A3
record separately from `c247570` and `b68396b`. A4 must retain the
root plus seven native archives and four archive-bound observations; local package
smokes do not substitute. Confirm two independent real application tasks and
OS/Node environments only if independent testers later become available. For
now, self-run application checks are supplementary and A5 remains OPEN.
The historical exact `01a3a61` candidate was non-force pushed; no tag or npm publication occurred.
Do not infer a current speed result from source health. A 2026-09-26 local host
sample was busy (28.29–42.81% total CPU), so no timing was started and the existing
Q1/Q2 retry budget is unchanged.
Explicit owner-context NumPy 2.2.6/BLAS and separate NumPy 2.5.3/BLAS untimed
preflights pass. The preserved September Q1 pair still matches its numerical core,
but the current facade/loader/N-API source has drifted; refresh matched packages
before claiming current public-path performance.
Owners, checks, exit and timebox are in [`docs/alpha-candidate-preparation.md`](docs/alpha-candidate-preparation.md).
The [detailed execution packet](docs/alpha-candidate-preparation.md) specifies portable
identity versus per-install receipts, the existing verdict's schema-2 output, the mutation/
integration test matrix, each source-risk decision and the ordered clean-candidate checks.
It records completed local work and the A3 matrix; it is not authorization to commit/publish.
Do not reopen the completed product API or build another evidence framework. The maintainer
can arrange A0 operator/access and two tester slots in parallel; missing people do not block
local source preparation. Commit/freeze and external execution still require their stated
authority. A reproduced safety/correctness defect takes priority over timing or this sequence.

**A1.3/A1.4 follow-up — product slice and scorecard tooling DONE locally at
`940389e` plus the evaluator/test/doc packet committed as `2bcb8f4` (2026-09-12).** The
stable Float64 facade now covers JavaScript scalar arithmetic on either side,
C/F/strided arithmetic, and nonempty n-ary joining within the stated rank/axis
limits. The core `stack` path inserts zero-copy singleton-axis views, then
delegates dtype promotion and strided copying to `concatenate`; fixture generation
raised the direct NumPy corpus to 742 cases. Complete native and forced-Wasm
suite validation passed; this is a committed source baseline rather than an
immutable archive candidate.
`benchmarks/comparison-cases-current.json` and
`benchmarks/alpha-performance-floor.mjs` define a separate current NumPy 2.5.3,
fixed-one-thread, three-retained-report 80% local scorecard. It checks raw-round
MAD/range and exact source/release plus complete host/runtime/compiler/dependency/thread
conditions, including observed NumPy pool counts, but has no reports yet. The September 10
preflight found no usable 2.5.3 profile (the historical 2.2.6 profile cannot certify it), so it
cannot establish a protected baseline, host control, or alpha-release performance claim.
The pre-commit cleanup review also made caller-owned join list length snapshots
single-read before staging allocation and makes scorecard evidence fail closed on
incomplete retained-release archive identities; no scope or performance status changed.
The historical 2.2.6 fixture oracle and Q1/Q2 experiment/retry rules are unchanged.
The September 12 audit found that `alpha-performance-floor.mjs` compared a provenance-file
hash across reports even though `benchmark-retained-package.mjs` writes each temporary
installation path into that file. The repair keeps that digest as a per-report receipt and
compares portable archive identity. A three-install retained-runner integration regression
now closes the synthetic-fixture gap; no timing result is implied.

### Separate evidence tracks — no substitute gates

| Track | Required evidence and purpose | Alpha dependency |
| --- | --- | --- |
| Q1/Q2 and post-Q2 historical scorecard | Matched source experiments with unchanged retries/preservation rules; the full 23-case comparison uses NumPy 2.2.6 | Exact included-source risk disposition before A3; measured optimization acceptance may remain OPEN |
| Current-alpha scorecard | Eight stable-root cases, NumPy 2.5.3, three independent clean retained-package reports, >=80% per-run/aggregate throughput and documented stability limits | Optional speed evidence; A1.4 and the separate Python 3.12/NumPy 2.5.3 preflight passed on 2026-09-23. The exact A4 retained bundle, quiet-host runs and verdict remain OPEN. |
| A4 candidate observations | The existing four archive-bound reports: canonical fixed/inherited comparisons, selected native/Wasm comparison, and alpha memory | Mandatory valid reports/values/provenance and passing alpha memory; no added 80% speed floor |
| Beta protected performance | Reviewed host, immutable baselines, all required scopes/flavors and accepted memory/regression budgets under R5 | Mandatory beta acceptance; supporting local collectors being DONE does not pass it |

The maintainer-selected no-speed-claim policy is already decided. Missing optional local
timings, unstable ratios, or stable below-floor ratios are distinct disclosed limitations,
not speed acceptance. A stability failure is **inconclusive**, not proof of a slowdown.
Missing/invalid A4 evidence, safety/correctness failures and failed canary tasks still block.
September 9 host contention and September 10 Python checks are dated observations, not live
September 12 state. Recheck conditions before timing; no retry budget resets with the date.

**Remaining planning allowance:** A3 passed locally on `c247570`, but the later
source repair cannot inherit those rows. Repeat the full matrix on a new clean SHA;
A4 hosted repair/collection and A0 scheduling/access follow.
Tester availability and promotion also dominate the remaining calendar
time (roughly 1–3 further weeks if available promptly), followed by the seven-day public
validation. Reforecast after A4 from actual blockers; these are estimates, not a
deadline, beta promise, or prediction of adoption.

### Current completion reconciliation — 2026-09-23

The A2 Rust owners in `reduce.rs`, `pool.rs` and `ufunc.rs` remain unchanged.
The clean detached `c247570` checkout passed all 48 A3 commands for that SHA: native
Vitest 75 files/4,029 tests, forced-scalar-Wasm 74 files/3,937 tests plus 92
expected native-only skips, core default/no-default suites, all three Wasm
flavors, package smokes, fixture freshness, current online audits and native/Wasm
memory health. The indexed original logs, key artifact hashes, exact JavaScript
identity and final clean state pass a separate audit. See the
[evidence ledger](docs/alpha-candidate-evidence.md) for ignored local paths,
limits and the retained environment-only failed attempts. This is not hosted
archive, real-user, current speed or publication evidence.

| Scope | Current status | Remaining proof or decision |
| --- | --- | --- |
| A1 product and A1.4 scorecard implementation | DONE locally | No NumPy 2.5.3 three-install timing verdict exists; keep performance result OPEN. |
| A2 exact-source safety/inclusion disposition | DONE locally for unchanged Rust owners | Q1 reduction and Q2 pool speed decisions remain OPEN; any future owner change needs a new review. |
| Seven-platform optional-dependency contract cleanup | DONE locally in `e5c2af6` | The structural map owner and verifier tests are committed and included in `c247570`'s passing A3 matrix. |
| P3 numpy-ts/workflow diagnostic implementation | DONE locally for runner, pinned peer and tests | Quiet-host matched collection and a written complete-workflow assessment remain OPEN. |
| A3 candidate validation | DONE historically at `01a3a61` (51/51 and 12 artifacts); OPEN for the current downstream repair | Hosted A4 and real canaries are separate gates; do not transfer old A3 health into a new source candidate. |
| A0 people/access, A4–A6, protected beta gate | OPEN / PARTIAL | User is the operator; the tester pair was withdrawn. Hosted repair, archive/observations, independent same-bundle reports, publication/soak and protected evidence remain unverified. |

The online local audits passed on `c247570`; the dependency-audit workflow's presence does
not prove that a hosted run passed. `afbda2d`, `6dc2055`, `c641dcf`, `e5c2af6`
and the earlier failed attempts remain historical, never a composite candidate.
A4 follows only a same-SHA A3 pass for the source actually dispatched.
Q1/Q2 and optional competitor timing may proceed on their own quiet-host track without
changing A3's no-speed-claim alpha policy.

### Historical completion reconciliation — 2026-09-12

This audit checked live source ownership, contract manifests, workflow wiring and focused
behavior at `940389e` plus the existing documentation-only changes. It did not rebuild every
artifact or rerun the entire Rust/JS matrix, inspect hosted/registry state, or collect timings.
The September 6 ledger below is historical evidence, not the current command queue.

| Scope | Reconciled status | Evidence/boundary |
| --- | --- | --- |
| A0 ledger, guide and canary form | DONE locally | Existing `docs/alpha-candidate-evidence.md`, `docs/alpha-canary-guide.md`, issue form; operator/access/users still OPEN |
| A1.1/A1.2 and A1.3 product contract | DONE locally | Stable/core/adapter owners and fixtures exist; 42 workflow/public/domain tests pass on each native and forced-Wasm backend |
| A1.3/A1.4 current scorecard | DONE locally | Schema-valid same-archive reports from three physical retained installs compose with distinct receipt digests; real current-alpha timing remains OPEN |
| R2.1 candidate machinery and R5.1-A retained foundation | DONE locally | 109 candidate-record/observation/release-policy/retained-provenance tests pass; real hosted execution remains OPEN |
| R3.2 accepted adapter waves; R4.1–R4.3 contract/conformance/docs tooling | DONE locally | API/types/isolation, native 130 / Wasm 74 raw-export classification, runtime contract and 57 Tier-1 records validate; 204 direct + 336 randomized cases agree across backends |
| R3.1/R3.3/R3.4 remaining architecture | PARTIAL, demand-driven | Extracted domain slices remain DONE; remaining experimental owners/casts are not an alpha gate or a mandate for wholesale cleanup |
| Q0 and R5.1-B local coordinator/collector slices | DONE locally as recorded | Owning source/tests remain; this audit does not repeat their earlier full diagnostic evidence or close performance/workflow authority |
| A2 no-speed-claim policy and exact-source disposition | DONE locally | Inclusion is not performance acceptance; do not reopen the user-selected policy merely because timing is unavailable |
| A3–A6, Q1/Q2 decisions, current scorecard result and protected beta acceptance | OPEN at the 2026-09-12 audit (historical) | No clean isolated candidate existed then. The later `c641dcf` A3 run and its subsequent reopening are recorded in the current table above; A4–A6 and measured decisions remain OPEN. |

The benchmark/schema suite passes 59 tests with one expected skip. One concurrently started
test launcher hit a build-identity file rename error; serial native/Wasm reruns passed.
Serialize identity-generating validation commands against one checkout. Passing focused
checks does not retroactively prove that every historical DONE claim covers every new input.
The generated API reference, harness typecheck, documentation claims (35 markers across
nine canonical documents), 451 local links and the documented retained-runner argument
routing also pass. The routing check performs no installation or timing.

# Local performance execution plan — reliability and speed, quickly (2026-09-07)

**Objective:** produce a reproducible current-build scorecard, resolve the reduction and
pool warnings, then deliver measured improvements to supported bulk workloads without
losing correctness, memory discipline or existing wins. More infrastructure is not itself
a performance result. Within the performance track, this section supersedes older
priority/"next" statements below; the September 9 delivery milestone above governs release sequencing.
historical evidence, completed source work and release-acceptance requirements remain intact.

**September 7 historical starting point:** the last committed cleanup was `0cb2091`; the
worker-aware reduction, pool-teardown safety, localized-runner and required-backend
coordinator/lease changes described below were then uncommitted. They are now part of the
later committed `940389e` source baseline. The retained diagnostic test log cited here has
538 passes, two skips and no failures; that validates its original source slice, not
numerical performance. Implementation, local correctness, measured speedup and release
acceptance are separate statuses. A passing test suite does not finish a performance decision.
**Shortest path:** finish the reduction decision using the already-built matched packages,
settle the pool trade-off, then deliver one supported Add or matmul improvement. Fix a
reproduced wrong-result, crash, memory-safety or data-lifetime defect immediately in its
owning path, even while timing is waiting. Do not make experimental API breadth, a new
benchmark framework or general architecture cleanup prerequisites for that first gain.
The latest complete 23-case NumPy report is the September 5 local
`2026-09-05-borrowed-pool-before-full-r1.json`, using native artifact `9402d606...`,
not the later `a28b2f28...` addon. It is a dirty, non-retained, diagnostic snapshot.
September 6 canaries omit NumPy and only 1/14 ndarx rows passes all variability checks.
Therefore, neither July headline wins nor that September report is a current-build scorecard.
The latest comparative interpretation is in
[`docs/performance-catch-up-plan.md`](docs/performance-catch-up-plan.md#september-7-reprioritization--current-evidence-first).

## Immediate execution queue

Q0 is **DONE locally**; Q1 is **BLOCKED for measured acceptance** after the
bounded v4 retry. Q2's cap34 decision is **DONE locally: keep32**, while its
broader Add-speed target and Q3–Q5 remain **OPEN**. Do not rerun Q1 or Q0's completed
tooling without the explicit reopening evidence below. One product-performance
hypothesis is active at a time; independent correctness review and release preparation may
proceed in parallel, but never builds/tests/installers alongside benchmark measurements.
**2026-09-27 sequencing clarification:** the new quiet-host 100K Add deficit
allows the read-only Q3 layer diagnosis linked above to run next, ahead of a
source edit. This does not reorder Q1→Q2 decisions or spend their retries. If
the measured owner is the pool, finish Q1 and run its Q2 policy/RSS packet
before touching that owner; if it is disjoint facade/adapter/ufunc work, one
bounded local Q3 candidate may proceed, but no A3 freeze or S5 completion
precedes Q1/Q2 disposition and the preserved full scorecard. Suspend Q3 if
the first controls show host drift or a contract mismatch.

| Order | Outcome, not just tooling | Primary files and acceptance boundary |
| --- | --- | --- |
| Q0 — DONE locally | Make localized benchmark execution safe and genuinely bounded | `vitest.config.ts`, `benchmarks/run-vitest-benches.mjs`, their Node/discovery tests, and the lazy reduction inventory. Real archive-safe discovery, lossless failure/retry evidence and native/Wasm one-case smokes pass. This is runner/reliability work, not a numerical speedup. |
| Q1 — BLOCKED for measured acceptance | Establish reliable current-build reductions and decide the worker-aware candidate | The current-source guard stays provisionally included with no accepted gain. The v4 candidate 1M row failed stability, so no further timing retry is authorized without new discriminating evidence and an explicit reopening decision. `benchmarks/local-comparison.mjs`, `comparison-report.mjs`, `comparison-lifecycle.mjs`, `compare-local-reports.mjs`; `js/stable-api.ts`, `js/api.ts`, `js/loader.ts`, `src/lib.rs`, `crates/core/src/reduce.rs` own any future reopening. |
| Q2 — cap34 rejected locally; broader Add speed OPEN, P0 | Keep the shipped 32 MiB pool policy; seek a new owner-specific Add hypothesis | `crates/core/src/pool.rs`, `ndarray.rs`, `ufunc.rs`; `benchmarks/add-layers.mjs`, `crates/core/examples/{pool_transitions,add_lifetime,preallocated_layout}.rs`, `benchmarks/memory-check.mjs`. The matched diagnostic-feature 40/41/42 screen exposed repeatable batch-41 losses, so do not spend the extended size-order/memory packet on cap34. The virtual-placement capture is available for the next bounded hypothesis; acceptance still needs default-build preservation and absolute RSS. |
| Q3 — read-only owner diagnosis DONE; candidate OPEN, P1 | Fix the largest measured supported bulk bottleneck, normally allocating Add 100K | The current contiguous path writes into one pooled output; stable/experimental/raw results do not justify a facade-only rewrite. Current-core counters put the 100K retained-output boundary at batch 49/50. No disjoint one-owner product fix is established; any new pool edit needs a new bounded preservation packet rather than reusing rejected cap34 evidence. If new evidence identifies a separate adapter/copy cost, change only that owner, then preserve 1M Add, preallocated Add, reductions, joins and memory. The 80% then 100% NumPy and matched-JS targets remain OPEN. |
| Q4 — native default candidate DONE locally; acceptance OPEN, P1 | Select faer GEMM for native matmul without changing decomposition semantics, then validate the new default | Three matched 12-round fixed-thread Windows processes using the full faer candidate passed the 80%-of-local-NumPy floor at 256/512, with 512 around parity and stable within 95% of experimental. Root native default now selects only `faer-matmul`, preserving nalgebra decomposition; core/Wasm remain portable. A single full exact-default dirty-checkout run gave 83.3%/101.0% of local NumPy at 256/512, a diagnostic confirmation rather than retained acceptance. `crates/core/src/{blas,tuning,linalg}.rs` and `benchmarks/{linalg.bench.ts,layout-diagnostics.mjs}` still own future tuning. Before a release claim: rebuild/test the exact default on each native platform, repeat inherited-thread and full preservation controls, and compare the retained candidate to pinned NumPy 2.5.3. |
| Q5 — P2 | Improve experimental sort or Wasm only after supported native blockers, unless a real user workload changes priority | `crates/core/src/sort.rs`, `crates/wasm/src/lib.rs`, `scripts/build-wasm.mjs`, `benchmarks/{sorting.bench.ts,wasm-report.mjs,wasm-report-worker.mjs}`. Sort 100K/1M first target 80%, then 100% of NumPy with exact special-value semantics. Measure scalar/SIMD/relaxed-SIMD separately; prefer shared-core wins and preserve fallback correctness/memory. Do not silently promote experimental APIs. |
| Preservation, every retained candidate | Keep demonstrated strengths and characterize the uncertain ones | Large concatenate and allocating/preallocated cumsum are preservation targets, not automatic rewrite targets. Sum remains a protected investigation target, not a currently proven win. Use explicit extended case selections alongside the existing four fast canaries; do not silently make every `--canaries` invocation a full-suite run. |

**2026-09-27 Q2 cap-boundary diagnostic — cap34 rejected, no product edit.** An isolated
copy of the current Q1 after-package changed only `pool.rs`'s
`MAX_SURPLUS_BYTES` from 32 to 34 MiB (plus the rebuilt native binary); all
other copied package files remained byte-identical. Current-source core pool
tests passed in default and no-default builds. Untimed `pool_transitions`
showed recurring ~0.8/1.0 MiB payload requests at retained batch 41 and
~1.6/2.0 MiB at batch 42 for the 32 MiB policy, in both size orders; the 34
MiB variant reused those warm buffers. Three counterbalanced, fixed-count
reverse-b42 Add pairs favored 34 MiB by median paired throughput of 13.1%
stable, 18.1% experimental and 17.4% raw, with each measured layer below 3%
within-run MAD. The alpha memory contract passed three times per side:
after-GC RSS was 93.76–93.78 MiB at 32 MiB versus 95.53–95.73 MiB at 34
MiB; sampled peaks were 103.54–103.82 MiB across both sides. This is a
measured latency/idle-memory trade-off, not an accepted speedup. The initial
nine-case preservation screen and its reversed-order repeat completed, but
the packet stopped before a third pair:
the 100K allocating-Add `Float64Array` control had 13.1–22.5% within-run
MAD, and the ndarx 100K preallocated difference reversed from +33.9% to
−33.6%. Do not select a favorable screen or ship the cap increase. Keep
Q2 OPEN. A subsequent three-process, two-case same-package A/A (the *same*
32 MiB native binary each time) reproduced the problem: stable allocating
100K Add ranged 6,992–8,562 ops/s; experimental preallocated 100K ranged
36,337–48,237 ops/s; its `Float64Array` control ranged 26,482–32,362
ops/s. Thus the screen swings cannot be attributed to the cap difference.
**Placement/host follow-up DONE diagnostically, not Q2 acceptance:** the
unchanged current-core `preallocated_layout` release executable (`0c0d6f44…`)
ran eight retained, complete six-round 100K reports: two fresh processes for
each baseline/offsets set, with and without a 100K preparation history.
All 48 case observations passed full correctness; maximum within-case MAD
was 2.53%. Seven observations had an output/input *virtual* pointer distance
of an integer MiB plus 8, 16 or 24 bytes, and took 103–114 µs per core Add;
the other 41 took 13–20 µs. Preparation sometimes changed that distance
and moved the *same requested residue case* between fast and slow timings.
Eight-second total-CPU samples before and after collection had medians of
1.1% and 1.9%, respectively, on the High performance plan; they are not a
continuous host-load or frequency trace. This is a strong placement
association in a core-only diagnostic, not proof of a physical-cache mechanism
or a direct mapping to the Node Add fixture. The Node same-package A/A also
varied in its JavaScript baseline, so do not attribute every Node swing to
core placement. No product or comparison-runner defect was established.

Do not spend more full-policy Q2 runs hoping for a favorable placement.
Before reopening acceptance, devise a bounded, auditable matched measurement
that identifies or controls the *actual Node* buffer geometry across both
packages without excluding slow placements or changing the public operation.
**Node geometry instrumentation DONE locally; cap decision was pending at this checkpoint.** The
feature-gated native `__ndarxBenchmarkDataPlacement` probe snapshots the
three live arrays' relative data-address geometry, including view offsets,
without exposing absolute pointers or changing the default addon. The
`add-layers.mjs --placement` opt-in observes every retained result after its
timed batch and records source/binary identity. A local 100K, batch-42,
six-round diagnostic-build smoke recorded all 18 samples × 42 output
placements and passed correctness; this is a harness smoke, not matched
32/34-MiB acceptance or a current speed claim. Build separate *matched*
feature-enabled 32/34-MiB packages, run the predetermined batches and both
size orders, retain all favorable and unfavorable virtual layouts, then
apply the original preservation and RSS gates. Do not promote a
feature-enabled timing to protected release evidence.
**Follow-up DONE locally — cap34 rejected at the bounded first gate:** two
matched Windows diagnostic packages with identical JavaScript and different
native SHA-256s were compared in three fresh-process pairs at each retained
batch 40/41/42, reversing package order in the middle pair. All 18 reports,
324 timed samples and every per-output placement were complete and correct.
Within-run MAD for these layers was at most 3.42%. Relative to cap32, cap34
at batch 41 made stable Add 5.6–7.4% slower in all three pairs, experimental
Add up to 16.4% slower, and raw Add 3.7–13.1% slower; batch 42 sometimes
improved, while batch 40 mixed signs. The instrumented binary can affect
codegen, host frequency is not continuously traced, and no same-layout
stratification establishes a causal mechanism. Nevertheless this candidate
does not satisfy the no-unexplained-large-loss preservation gate, so retain
the shipped 32-MiB policy and stop its extended size-order/memory acceptance
run. The 18 ignored reports and both local packages are under
`benchmarks/reports/local/2026-09-27-q2-node-placement-v1/`. Q2's *cap
decision* is keep32; Q2's broader Add speed opportunity remains OPEN. A new
optimization hypothesis needs a new bounded packet, not a favorable subset
of this one.
If that is disproportionate, explicitly keep 32 MiB and move to independent
correctness/product work while recording Q2 speed as unresolved. Once a valid
control exists, run the specified three-process screen, extended preservation,
both size orders and absolute memory before a keep/revise decision. The cap
diagnostic JSON is under
`benchmarks/reports/local/2026-09-27-q2-cap34-v1/` (ignored, local);
the eight complete core placement reports are under
`benchmarks/reports/local/2026-09-27-q2-placement-v1/` (ignored, local);
neither package is a retained release archive. Q1's blocked acceptance is
unchanged.

**2026-09-27 Q3 deterministic 100K Add attribution — read-only diagnosis
DONE, optimization OPEN.** At `14b46fc`, stable `add` validates cached
metadata and invokes the captured native binary kernel; the raw N-API entry
calls `binary_ufunc`, whose same-shape Float64 contiguous path writes directly
into its one pooled output buffer. There is no second full-result copy on
this path. The unchanged `pool_transitions` release executable
(`efca26ba…`) counted process-wide System requests in seven fresh, untimed
100K→100K, two-cycle runs with exact retained batches 1/8/40/41/49/50/64.
All 28 stages passed output/input/ownership correctness with one Rayon
worker. In each of the three warmed stages, batches through 49 requested
only 72 bytes per output (small metadata); batch 50 additionally requested
one 802,816-byte buffer and batch 64 requested fifteen such buffers. This
matches eight protected 100K buffers plus the shared 32 MiB surplus limit:
41 additional 802,816-byte buffers fit, 42 do not. Complete diagnostic JSON
is under `benchmarks/reports/local/2026-09-27-q3-core-allocation-v1/`
(ignored, local). The example's five tests pass with default and
no-default core features. These are core requests and explicit release
windows, **not** observations of Node finalizer timing, RSS or end-to-end
speed; the Node `Float64Array` control and placement instability remain
unexplained. Thus no independent facade/N-API/kernel edit or public speed
claim is justified. Keep 32 MiB; the later cap34 screen rejected that specific
revision. Reopen a Q3 product candidate only on a new disjoint owning-cost
reproducer or a newly bounded pool hypothesis. Continue independent
correctness/product work meanwhile.

### Q0 — finish fast, reliable local feedback before more timing

**Status: DONE locally (2026-09-07).** Real discovery, failure/retry evidence and native/
Wasm one-case execution are verified. The requirements below document the completed
packet; they are not instructions to rebuild the runner. No numerical speedup is claimed.

- **DONE locally — product safety:** `crates/core/src/pool.rs` tolerates unavailable or
  borrowed optional TLS caches during final array destruction, with real teardown-order
  and cache-borrow regressions. Keep this correctness fix in every later policy experiment.
- **DONE locally — allocation-bounded selection:** the reduction inventory registers
  twelve cases without numeric allocation; untimed setup creates only selected fixtures,
  with kind/size reuse across warmup, run and operations. Seventeen lifecycle tests pass.
  Selecting 1M no longer allocates the unused 800 MB 100M fixture. An explicitly selected
  100M case still needs that storage; no immediate RSS-release claim follows.
- **DONE locally — named selection primitives:** `--name` requires an explicit file
  filter, is passed as one literal argument, and is recorded with file selectors; empty
  measurements fail closed. The complete selection/output tests and separate installed-
  Vitest discovery checks below now verify both parsing and actual selection behavior.
- **DONE locally — archive-safe discovery:** the initial 1M smoke discovered six archived
  source copies and failed. `vitest.config.ts` now copies Vitest's public exclusions and
  shares one per-config test/benchmark array, preserving CLI exclusions without mutating
  global defaults. The wrapper also always excludes `benchmarks/reports/**`. Default
  first-party runs exclude `vs-alternatives.bench.ts`, while explicit competitor selection
  still works. Nine tests use installed Vitest's real loaded configuration and globbing:
  direct/default/custom/competitor selections, direct and wrapper archive filters, and
  dependency/build exclusions. They execute no benchmark modules or numerical timings.
- **DONE locally — lossless failure and retry evidence:** the tested output lifecycle
  keeps produced raw bytes and file/name/exclusion/backend/thread metadata on failure.
  Raw cleanup happens only after successful wrapped publication; cleanup errors warn
  without invalidating a committed report. Before retry recovery, an exclusive
  `.previous-attempt.json` copy preserves the original marker bytes, including malformed
  ones. History collisions fail before launching a child. The shared output schema is
  unchanged; failed-child, malformed/empty output, wrapping and retry paths are covered.

**DONE local verification:** 21 wrapper/output tests plus nine discovery tests pass;
all 17 reduction lifecycle tests pass in both normal and forced-Wasm invocations.
The new discovery test is wired into `bench:diagnostic:test`; developer documentation
and validation ownership are synchronized. The log-retaining full diagnostic run passes
491 tests with two skips in `2026-09-07-q0-diagnostic-tests-r2.tap`.
**OPEN validation observation:** the preceding full run reported 490 passes, one failure
and two skips, but its tool output truncated the failure block. The unchanged logged
repeat did not reproduce it. Do not invent a cause or hide the failed run; retain complete
test logs on future full runs and isolate the named test if the failure recurs. Q0's
focused checks and actual positive/negative CLI behavior are independently verified.

**DONE real execution:** with all owned builds/tests stopped, native and scalar Wasm
each measured exactly one live-file `sumAll (ones, current adaptive kernel)` 1M case.
Reports `2026-09-07-q1-localized-vitest-{native,wasm}-smoke-v2.json` retain selectors,
fixed-one-thread policy and the correct loaded tier; success markers were removed.
Native artifact `9c60abe2...` and scalar Wasm `03c0d586...` match the rebuilt TLS-safe
product. A real all-skipped selection failed and retained its raw JSON and selectors in
`2026-09-07-q0-vitest-empty-selection.json.in-progress.json`. All artifacts are under
ignored `benchmarks/reports/local/`. These are runner-health checks, not speedup evidence.
The original failed `...native-smoke.json.in-progress.json` remains preserved; its
previously deleted raw data cannot be reconstructed.

### Delivery checkpoints — finish decisions, not an expanding investigation

1. **Usable local loop — DONE locally:** Q0 is verified. Tests and discovery checks do not require a certified
   quiet host. Do not wait for performance conditions to repair reproduced correctness or
   runner failures.
2. **Reduction decision:** the preserved matched packages are **DONE locally** for the
   isolated worker-guard experiment, including metadata and public scalar-sum smoke checks,
   with the TLS safety fix on both sides and only the guard changed. Revalidate their
   applicability to the selected release source; they alone are not current-candidate
   throughput evidence. Complete Q1's bounded
   target/preservation packet in a named quiet window; retain, revise or reject the guard
   from evidence. A rejection removes only the unhelpful optimization, not safety fixes.
3. **Pool decision and honest scorecard:** finish Q2's batch-40/41/42, placement/order,
   latency and absolute-memory trade-off. Then collect the current complete 23-case
   fixed-thread scorecard once as three fresh-process observations, not after every edit.
4. **First substantial supported gain:** choose Q3 or Q4 from that scorecard using
   repeat-stable time lost, supported workload relevance and likely cost to fix. Unstable
   7.6%-of-NumPy Add and 0.42%-of-NumPy sum warnings are not confirmed deficit rankings.
   Prefer a small owning-path change that clears the target and preservation gates over
   several speculative optimizations. Sort/Wasm tuning and long-tail refactors remain later.

For every checkpoint record the exact source/package, tests, report paths, per-case result,
decision and one next action. If a timing packet remains inconclusive after the one allowed
named-condition retry, leave its acceptance OPEN and stop that experiment. Continue only
one bounded independent correctness, documentation or release-preparation packet; do not queue more
unvalidated kernel changes or treat a quiet host observed earlier as permanently quiet.

### Delivery control — fewer detours, completed product decisions

**This revision changes execution order and stop rules, not numerical or release floors.**
Work in three product decision packets: Q1 reduction, Q2 pool, then the highest-value
supported Q3/Q4 bottleneck. Do not turn each review into a new architecture or benchmark
project. The existing local runner, comparison evaluator and protected coordinator are
implemented; reopen an owner only for a reproduced defect or a specific missing measurement
that prevents the current decision.

| Packet | Concrete handoff | Work excluded from its critical path |
| --- | --- | --- |
| Q1 | Reuse the TLS-safe pair; record retain/revise/reject or an explicitly blocked decision, exact evidence and historical-warning disposition. A blocked decision is not DONE performance. | Rebuilding unchanged packages, another full scorecard, renewed core profiling without a discriminator, workflow authentication. |
| Q2 | Isolate only pool policy on the chosen Q1 state; resolve the batch/order latency loss and absolute RSS together; retain the safety fixes. Capture the three-report current scorecard only after this decision. | Another Add-loop candidate, raising memory caps, adopting an old entire source file as a rollback. |
| First supported win | One source-backed Add or matmul improvement, ideally >=10% throughput, with required preservation, correctness, memory and user-workflow checks. A smaller gain is worthwhile only if repeatable and it reduces complexity. | Experimental breadth, a second optimizer, mandatory backend migration, or an all-platform performance campaign before local evidence is viable. |

**Benchmark-window dependency:** use one read-only current preflight, not repeated idle
polling. If contention remains, record the specific external condition and requested quiet
window; never stop unrelated processes without permission. While waiting, finish at most
one explicitly named independent deliverable and report its outcome. B2's authenticated
workflow is eligible only as that bounded release deliverable with its existing item-4 exit;
it is not permission to expand the DONE lease/collector/evaluator framework. If no useful
independent work remains, ask for the missing window and leave timing OPEN. A fresh date,
new report directory, metadata-only correction or continuation is not a changed condition.

**Non-resetting experiment record:** for each source hypothesis keep one compact entry here
with exact pair/contract identity, initial packet, permitted changed-condition retry (used
or unused), all stop reasons, disposition and reopening evidence. Historical failed/noisy
packets remain linked even when a necessary product fix requires a new matched pair.
The prepared TLS-safe pair has not had a timing packet; it needs a genuinely changed host
condition from the already noisy historical runs, not an automatic new run budget.
After its allowed retry is exhausted, record `BLOCKED — no retry authorized by this plan`
until new evidence supports an explicitly reviewed experiment. Do not reset the allowance
by renaming the candidate or asking another reviewer.

**Current Q1 experiment record:** the historical
`2026-09-07-q1-{before,after}-{sum,neighbors,preservation}-r{1,2,3}.json` packet and its
verdicts are the initial noisy observation set for the worker-count hypothesis. The next
named quiet-window packet uses the TLS-safe `2026-09-07-q1-tls-matched-v1` pair as the
necessary current-source replacement and consumes the **one remaining changed-condition
retry**, not a new initial allowance. Remaining timing attempts: **1 before that packet,
0 once it starts**. Untimed preflight failure does not consume a timing attempt. Reaching
an early stop preserves the incomplete packet and leaves performance OPEN; reopening after
that requires new discriminating evidence and an explicit plan decision. No current-pair
timing or accepted improvement is being asserted by this record.

**Keep the plan usable:** update the active queue and its decision entry in place; put raw
logs and detailed per-run measurements in the existing report namespace. Preserve the
historical ledger, but do not keep appending another competing "next step". DONE must name
which of source, correctness, local performance decision or protected acceptance it means.

### Q1 execution update — 2026-09-07

- **DONE locally — bounded repeated-report comparison:** `compare-local-reports.mjs`
  accepts three or more observations per package, retains each paired verdict and original
  input digest, and checks within/across MAD, ranges, chronological metadata and unchanged
  per-side artifacts and the complete measurement methodology. Inputs are capped at
  64 MiB each / 128 MiB combined. Fourteen focused tests pass; the complete diagnostic
  suite passes 461 tests with two skips. Existing localized selection needs only 27 seconds
  of scheduled timing for the three sums versus 149.4 seconds for the full inventory;
  setup/GC are additional.
- **DONE locally — worker-aware reduction candidate and correctness:** parallel full
  reductions now require more than one actual Rayon worker after size/dtype/layout
  eligibility. Thresholds and numerical kernels are unchanged. Explicit one-/two-worker
  core tests pass with default and no-default features (115/113); native public suites
  pass 3,914 tests and rebuilt scalar Wasm passes 3,822 with 92 native-only skips.
  This is a tested source candidate, not completed performance acceptance.
- **DONE locally — localized core probe:** `sum_dispatch.rs` / `bench:sum:core` selects
  affected operations, sizes and actual worker profiles with sequential bounded fixtures,
  raw calibration/rounds and exact scalar guards. Both feature-profile example test suites
  pass four tests. CI owns those tests; it does not enforce machine-speed assertions.
- **DONE diagnostic capture — three matched native pairs:** immutable local package/native
  snapshots `2026-09-07-q1-before-package` (`57c0ecdd...`) and `...after-package`
  (`fb9c56e1...`) have identical compiled JavaScript and differ in the worker-aware core
  dispatch. Original `2026-09-07-q1-{before,after}-sum-r{1,2,3}.json` reports and
  final strict `2026-09-07-q1-sum-verdict-v2.json` remain under ignored
  `benchmarks/reports/local/`; the earlier verdict is preserved too.
  Experimental 100K sum improves **105.47%** and supported 1M sum **65.28%**, passing
  ndarx-to-ndarx local repeated-row checks. The 100K experimental row also has stable
  JS/NumPy controls; the 1M competitor controls are noisy, so its ndarx-row gain is not
  complete matched-workload acceptance. Other measured ndarx gains remain inconclusive
  because baseline rows are noisy; do not convert the complete packet's exit 2 into acceptance.
- **DONE diagnostic capture — affected-operation/core-worker matrix:**
  `2026-09-07-q1-core-worker-matrix.json` preserves 15 fresh-process observations:
  three before/after pairs for each one-/two-worker default-feature profile, plus three
  separately labelled no-default serial controls. All eight affected operations have
  1M-element `ones` and `mixed-safe` fixtures; all 240 row observations pass scalar guards.
  Of 32 before/after rows, 18 are stable unchanged and 14 noisy, with no repeat-stable
  regression. This probe times execution inside a local Rayon worker, not the native
  caller's handoff to the global pool; its results do not establish that a numerical
  kernel explains the native sum gain.
- **DONE diagnostic capture — threshold neighbors:** three before/after pairs at
  99,999 / 100,000 / 100,001 elements use the existing `diagnostic-slices.mjs` selector,
  without NumPy. `2026-09-07-q1-sum-neighbors-verdict.json` finds experimental 99,999
  unchanged (**+0.21%**); the other five ndarx rows are inconclusive, with baseline
  within-run MAD reaching **18.82%**. The threshold-region median pattern is consistent
  with the dispatch hypothesis, but this packet adds no accepted performance gain.
- **DONE diagnostic capture — matched preservation packet:** three before/after pairs
  cover nine selected Add, concatenate, cumsum and sort cases without NumPy.
  `2026-09-07-q1-preservation-verdict.json` finds only 2/11 ndarx rows stable unchanged
  (preallocated Add 1M and sort 1K); the other nine remain inconclusive. Preallocated
  cumsum 100K loses **11.53%** in the first stable pair, while the next two pairs are
  unchanged. Its aggregate **-0.15%** must not average away that failed pair: preservation
  acceptance is OPEN, not passed and not a demonstrated repeat-stable regression.
- **DONE diagnostic capture — absolute memory:** all six
  `2026-09-07-q1-{before,after}-memory-r{1,2,3}.json` reports pass schema and alpha-health
  checks. Median absolute sampled peak RSS is 108,892,160 before / 108,662,784 bytes after
  (**-0.21%**); after-GC RSS is 98,328,576 / 98,172,928 bytes (**-0.16%**), essentially flat.
  These three-process-per-build diagnostics do not satisfy protected nine-observation
  grouping or establish accepted absolute budgets.
- **Historical anomaly remains unexplained:** the unchanged freshly built baseline gives
  roughly 23 microseconds at 100K, both alone and after the selected allocating-Add history;
  it does not reproduce September 5's roughly 4.4 milliseconds. The worker guard's measured
  improvement is not an explanation for that much larger historical warning. The host has
  a busy unrelated app worker and is not certified quiet; it was not terminated.
- **OPEN — before retaining the candidate:** explain the preservation disagreement and
  resolve the noisy required sum/neighbor/preservation rows under a named, controlled
  host/harness condition. The source candidate remains
  provisional despite its correctness coverage and two repeat-stable local sum gains.
  Keep source snapshots and all failed/noisy observations; do not repeat the same noisy
  native packet without a named condition change. Quiet-host/local performance acceptance,
  protected acceptance, the historical cause and the full post-Q2 scorecard remain OPEN.

### Q1 — remaining decision and packet protocol

**Reliability/localization follow-up:** a separate correctness audit reproduced a TLS
teardown panic in `pool.rs`: a final `NdArray` could outlive the pool's thread-local key.
The source fix skips destroyed/borrowed optional caches without changing retention policy;
all 40 pool tests pass with default features and all 40 with no-default features. The
reduction Vitest inventory's eager 800 MB fixture gap is also fixed: all twelve cases are
registered allocation-free and only the selected case is constructed outside timing.
Executable lifecycle tests also check reuse across warmup/run and operations, preserving
the original full inventory's five shared fixtures. These source changes are newer than the frozen
Q1 native snapshots above; those reports do not establish performance for the combined
current source. Rebuilt product validation and final performance acceptance remain distinct.

**DONE locally — current matched-package preparation (2026-09-07):**
`benchmarks/reports/local/2026-09-07-q1-tls-matched-v1/` contains the before/after packages,
separate build targets, source inventories and original compiler logs. Both include the
current TLS safety fix; only the copied reduction worker-count guard differs. Native hashes
are `3b415604...` before and `d8facc19...` after; the 43-file compiled-JavaScript closure
is identical. Locked/offline builds use identical recorded flags and prevent ignored source
exports from inheriting the parent checkout's Git identity. These dirty local exports
correctly retain null clean-build identities; they are not retained release candidates.
The authoritative `receipt-metadata-recovery-v1.json` records successful metadata verification.
The initial verifier's wrong native export name and its `failure.json` remain preserved;
correcting the verifier required no rebuild.

**DONE locally — untimed public-API smoke:** fresh before/after native processes each pass
12 scalar-sum assertions using `sum(ones([n]))` and `sum(arange(n))` at
0 / 1 / 99,999 / 100,000 / 100,001 / 1,000,000 elements, with one Rayon worker and unchanged
native hashes. The first ad-hoc probes had an incorrect public method name and then a
signed-zero error in the empty-range expected-value formula; neither was a product defect.
The corrected check is narrow arithmetic evidence, not full-package conformance or timing.
The metadata receipt predates this smoke and truthfully records no arithmetic run at its
own verification time. No current-pair performance packet has been collected.

**Current execution condition (2026-09-09):** the pinned Python 3.12 preflight passes with
NumPy 2.2.6, threadpoolctl 3.6.0 and scipy-openblas, so the former dependency blocker is
resolved. A new ten-second host sample instead showed 52.29–72.42% total CPU usage; two
unrelated `node` workers consumed 16.59 and 10.14 CPU-seconds. Their command lines were not
available to this session, so neither was terminated. This is current evidence of contention,
not a quiet-host certification: Q1 timing did not start and its remaining retry is unspent.
This paragraph is the historical September 9 condition, not today's host or package status.
Obtain a named quiet benchmark window, resample, then run the prepared packet below.
Q0's discovery, output lifecycle and native/Wasm health checks are DONE. Revalidate the
prepared package snapshots and record the named condition change, then run one bounded three-process-per-build
packet for the unresolved sum/neighbor and preservation selections, with the existing stable
controls retained. Old snapshots remain useful for isolating the worker guard, but current
source acceptance uses the new TLS-safe pair above, not the historical pair. Rebuild only
if the intended product source/build contract changes; never build alongside timing. No new kernel
experiment or full inventory is needed for this decision. If the changed-condition packet is still inconclusive, freeze the
candidate and record the missing control rather than spending further identical runs.

**Quiet-window preflight / stop rule:** first verify package/native/JavaScript identities,
exact case IDs and the existing full-policy scheduled budget with `--dry-run`; prepare
dependencies and untimed guards before measuring. Ensure owned builds/tests/hash jobs are
terminal and record current host/thread conditions. Stop before timing if any preflight
fails. If quiet conditions are unavailable, leave Q1 performance acceptance OPEN and
follow the bounded independent-work rule above. The B2 coordinator/lease source packet is
DONE; only its separately scoped authenticated workflow remains eligible release work.
Do not start another numerical candidate or repeat the same noisy measurements. This
dependency pauses timing, not a reproduced independent correctness fix.

**2026-09-27 current-source Q1 offline preparation (DONE; timing INCONCLUSIVE):** the
September 7 pair is source-stale after later public/native boundary changes.
Fresh local diagnostic exports from clean source commit `45539e4` are under
`benchmarks/reports/local/2026-09-27-q1-current-matched-v1/`. The preparer
records 288 source/payload files and changes only the `reduce.rs` one-worker
guard expression in `before-package`; both sides retain current TLS pool
safety. Separate offline Rust 1.95.0 release builds used identical
`target-cpu=native` flags and targets. Native SHA-256 values are `7c630b2e...`
before and `8a33cfc3...` after; both load the same 43-file compiled JS
closure `4ded6810...`. Diagnostic exports truthfully report null clean-build
identity, not release provenance. The copied preparer's first metadata probe
used the obsolete `ndarxBuildIdentity` export name and failed *after both
successful builds*; its logs/failure remain. The corrected verifier's
`receipt-metadata-recovery-v1.json` checks exact source/payload inventories,
the sole guard difference, compiler records, loaded addon bytes and JS
closure without rebuilding. Each native package then passed 12 public
`sum(ones)`/`sum(arange)` checks at 0/1/99,999/100,000/100,001/1,000,000
on one worker. Owner-context Python 3.12.10 / NumPy 2.2.6 /
threadpoolctl 3.6.0 / scipy-openblas preflight passed; the canonical and
sum-neighbor manifest parent hashes match, and full-policy dry-runs selected
three sum cases (27.0 scheduled seconds/report) and nine preservation cases
(41.4 seconds/report). The checkout's original compiled `dist/` inventory
was restored with 187/187 byte-identical files. No memory packet or candidate
acceptance followed. Use this fresh pair, not the September 7 packages, for
the next separately authorized quiet window.

**2026-09-27 quiet-window Q1 attempt (stopped at stage 1):** with maintainer
authorization, Docker Desktop and WSL were temporarily stopped; a 12-sample
pre-run idle check ranged 0–2.6% CPU. Fresh owner-context full-policy reports
in `benchmarks/reports/local/2026-09-27-q1-current-decision-v1/` cover the
first before/after sum pair and the reversed after/before pair. All recorded
correctness checks passed. Pair 1's ndarx within-run MADs were below 5%, and
the after guard showed 27–75% higher median throughput across stable and
experimental sum sizes. Those provisional gains are **not acceptance**: the
second baseline's experimental 10M sum row had 5.41% within-run MAD, over
the predeclared 5% limit. Following the early-stop rule, no third pair,
neighbor/preservation timing, memory packet or repeated-comparator verdict was
collected. Q1 remains OPEN; do not substitute the partial packet for three
passing pairs or a current NumPy speed claim. Retain all four raw reports and
inspect host/order and 10M variability before deciding whether a fresh,
separately authorized retry is justified. The source and package bytes are
unchanged. Host restoration needs attention: Ubuntu accepted a launch command,
but Docker Desktop did not restart. Its 4.74.0 backend log reports an
inaccessible stale `AppData/Local/Docker/run/dockerInference` socket; targeted
Windows removal also returned error 1920. The three previously healthy Rivet
containers could not be verified afterward. This external service issue does
not gate ndarx source validation or a later independently controlled local
timing window; do not assume those workloads were restored. No Docker reset
or volume operation was attempted.

**Follow-up without a new timing retry:** the second before report's 10M
median fell 5.0% (stable) and 7.3% (experimental) from the first before
report; its NumPy 10M median fell 3.3% and its JS controls also declined.
This is consistent with shared time/order disturbance, but there was no
continuous host telemetry during the four reports, so it does not establish
a cause or waive the 5% stop rule. A later 30-second idle sample still peaked
at 8.69% CPU (mean 1.65%); do not spend the bounded retry merely because one
shorter sample or one pair looks clean. Deterministic current-source checks
passed: the full `ndarx-core` test suite, the native `test:ci` suite (3,946
tests plus 92 native layout fixtures), and the full forced-Wasm suite (3,946
tests; the native-only layout fixtures are skipped). The initial sandboxed
forced-Wasm run had three npm-cache/Git-access failures; the same full suite
passed with repository-owner access and `npm_config_cache` under `target/`.
The comparison harness passed 63/64 tests (one skip); the broader diagnostic
harness passed 550/552 (two skips) with the same owner/cache conditions after
seven sandbox-only Git/cache failures. Report selection, identity and policy
tests therefore found no runner defect that explains the unstable 10M row.
These checks support correctness, not Q1 performance acceptance. Keep the
existing worker-aware guard provisionally; Q1 speed, neighbors, preservation
and memory remain OPEN. The next timing attempt needs a named, observed host
condition change and the full unchanged stage protocol, not replacement rows
for this stopped packet.

**Subsequent retry preflight (no timing or retry spent):** after a time-separated
host check, 30 one-second CPU samples ranged 0–16.75% (mean 4.34%), worse
than both the previous 0–2.6% pre-run window and the later 0–8.69% follow-up.
A 20-second process-CPU sample found no persistent dominant workload and
cannot exclude short-lived bursts. No unrelated applications or services
were stopped. The existing comparator was run on the two original pairs,
producing fresh `sum-pair-r{1,2}-diagnostic-verdict.json` files alongside the
four raw reports: pair 1 reports six ndarx improvements and unchanged
controls; pair 2 marks experimental 10M unstable at 5.41% before MAD.
These are single-pair diagnostics, not a repeated verdict. The changed-host
precondition for the sole bounded retry was not met, so no new Q1 timing,
neighbor, preservation or memory process was launched. Continue only after
an observed, sustained host-condition change; Docker restoration is not an
ndarx prerequisite.

**Host-uncontrolled Q1 run with maintainer approval (stopped at neighbor
collection):** `benchmarks/reports/local/2026-09-27-q1-current-decision-v2/`
retains six full-policy sum reports and their three-pair repeated verdict.
Every ndarx sum row passed correctness and the 5% within/across-run stability
policy; the stable after guard improved median throughput by 73.5% at 100K,
25.4% at 1M and 32.6% at 10M, with all three original pairs agreeing and
matched JS controls unchanged. Independently measured NumPy 10M was unstable
(5.20% within-run MAD in the first before report; 8.70% across-run range on
the after side), so no current NumPy percentage or controlled-host claim is
accepted. The first neighbor collection failed after timing, leaving its
`before-neighbors-r1.json.in-progress.json` failure marker: explicit `--case`
selection of every case in the three-case custom manifest was mislabeled
`subset`, contradicting the report schema. The packet stopped on that
collection failure; the failed path was not overwritten. The producer now
derives `caseSet` from selected versus manifest case counts, with a focused
regression test and a separate quick custom-manifest smoke confirming `full`.
This changes selection metadata, not the measured operation or package bytes.
Q1 still lacks a complete valid neighbor/preservation/memory packet.

**Fresh v3 after the metadata repair (stopped at neighbor stability):** all six
sum reports and `sum-repeated-verdict.json` under
`benchmarks/reports/local/2026-09-27-q1-current-decision-v3/` satisfy the
predeclared sum-stage gates. Stable sum throughput improved 72.0% at 100K,
29.0% at 1M and 28.2% at 10M; experimental rows also improved, each original
pair agrees, every ndarx row is stable, and all matched JS/NumPy controls are
unchanged. The first full-policy neighbor baseline then reported 10.10%
within-run MAD for stable 100,001-element sum (experimental 4.58%), while
both JS controls at that size stayed below 1% MAD. The valid report records
`caseSet: full`. Following the original rule, v3 stopped before its matching
neighbor candidate, preservation and memory reports; it is **not** a completed
Q1 decision. A separately named, report-only candidate-side neighbor
diagnostic in `2026-09-27-q1-threshold-variability-diagnostic-v1/` found the
100,001-element stable candidate at 0.37% MAD and about 100% higher median
throughput than that noisy baseline, while the 99,999-element ndarx rows were
roughly unchanged. Its single-pair comparator still marks the stable
100,001-element row unstable because of the baseline. This supports the
one-worker dispatch hypothesis but cannot substitute for a complete packet.

**Q1 prospective evidence-policy repair (DONE locally; subsequent timing inconclusive; do not grandfather v1–v4):** the current
baseline-MAD early stop protects against noise, but it also prevents a
candidate that *removes baseline instability* from ever clearing the same
gate. A separately opt-in, prospective stability-repair decision rule is now
implemented in `benchmarks/compare-local-reports.mjs` and its tests. It
retains every raw baseline observation, flags baseline instability, and requires
three fresh counterbalanced pairs, candidate within/across-run MAD <=5%,
candidate-median range <=10%, unchanged stable controls, every paired target improvement >10%, and a
conservative lower bound (smallest candidate observation median at least 110%
of the largest baseline observation median) for any baseline-unstable target.
The normal comparator remains unchanged. Name affected case IDs explicitly with
`--stability-repair-case`; a named case without an unstable ndarx baseline
fails closed. Every input must postdate the frozen 2026-09-27T08:09:54Z rule;
v1–v4 cannot be reclassified. Original pair verdicts and baseline warnings
are still retained.
Unchanged/preservation rows use the original no-regression and stability
rules; the full neighbor, preservation, correctness and absolute-memory gates
remain mandatory. Reject if fresh reports cannot distinguish a repaired
dispatch from host/order effects. Neither v1–v3 nor the single candidate-side
diagnostic is acceptance. This is a local keep/discard path, not a NumPy or
public performance claim. The new rule's offline tests passed; Q1 timing,
preservation and memory remain OPEN.

**First post-policy Q1 attempt (v4; stopped at stage 1):** the two original
full-policy sum reports and their immutable single-pair comparator result are
under `benchmarks/reports/local/2026-09-27-q1-current-decision-v4/`. The
current-source before/after pair used the pinned Python 3.12.10 / NumPy 2.2.6
preflight and the verified matched packages. All reported controls were
unchanged. Stable ndarx medians rose 75.33% at 100K and 30.27% at 10M;
the 1M median rose 31.62%, but its candidate stable row had 7.87% within-run
MAD and the comparator exited inconclusive. This is **candidate** instability,
so the prospective baseline-repair rule cannot waive it. No reversed/third
sum pair, neighbor, preservation or memory report was collected. Do not
retry merely to replace this row or infer Q1 acceptance from the two stable
sizes. v4 predates the final frozen rule timestamp and cannot be reclassified;
Q1 speed disposition remains OPEN. Under the existing bounded-retry rule, this
worker-guard speed experiment is now **BLOCKED — no further retry is authorized
by this plan** without genuinely new discriminating evidence and a reviewed
decision to reopen it. Keep the already-included guard as an unaccepted local
source choice, not a proved speedup; Q2 may inspect the current source without
assuming Q1 performance acceptance. The local policy and diagnostic suites
pass; sandboxed Git/cache-only failures were separately reproduced as a
passing owner-context diagnostic suite (553 passed, two skipped).

**Local package smoke after the Q1 stop:** `package:verify` passed with an
in-repository npm cache (204 packed files). Empty-consumer native CJS, ESM,
TypeScript and documented workflow smokes passed; forced-Wasm CJS/ESM, all
three flavors, memory health and the same examples passed. The default
sandbox attempt could not write the user npm cache or read the Git checkout
identity; owner-context reruns passed. These are self-run, current compiled
package diagnostics, not a clean-SHA A3 matrix, seven-platform A4 archive
bundle or independent A5 application reports. The Wasm memory report itself
marks release claim eligibility false because source/artifact provenance is
not established for this mutable local package.

Use `node benchmarks/comparison-report.mjs --preflight --threads 1` for untimed
Python/NumPy/BLAS dependency checks, adding the recorded `--python-bin`/`--python-arg`
selection when needed. Do not invoke preflight through `bench:comparisons`: that npm
script supplies `--output`, which preflight intentionally rejects. The local runner's
`--dry-run` validates selection/budget but does not replace this dependency check.

**Predeclared current-pair packet (OPEN; use existing runners):** use a fresh unoccupied
`benchmarks/reports/local/<date>-q1-tls-decision-<attempt>/` directory. Preserve the run
order and use `{before,after}-{sum,neighbors,preservation,memory}-r{1,2,3}.json` names;
never overwrite prior attempts. For each packet collect before/after, then after/before,
then before/after, using separate fresh processes and fixed-one-thread policy. Required
collection rows are every declared ndarx surface and matched control for these selections;
the local candidate decision and cross-library claim rules below have distinct scopes:

- **Sum:** `--operation sum`, full policy, with NumPy: canonical
  `sum/float64/scalar-result/{100K,1M,10M}` (three cases).
- **Neighbors:** reuse the existing custom sum-neighbor manifest only after verifying its
  canonical parent/fixture contract; otherwise regenerate with `diagnostic-slices.mjs`.
  Select `sum/float64/scalar-result/100K` and its `/neighbor-m1` / `/neighbor-p1` cases,
  full policy without NumPy. Do not mix this diagnostic manifest with canonical ratios.
  `bench:local` has no `--manifest` option. If regeneration is necessary, request exactly
  two offsets rather than the generator's six-offset default:

  ```powershell
  npm run bench:diagnostic:slices -- --case sum/float64/scalar-result/100K --offsets "-1,1" --output "<fresh-neighbors.json>"
  node --expose-gc benchmarks/comparison-report.mjs --manifest "<neighbors.json>" --case sum/float64/scalar-result/100K --case sum/float64/scalar-result/100K/neighbor-m1 --case sum/float64/scalar-result/100K/neighbor-p1 --rounds 12 --target-ms 150 --warmup 3 --threads 1 --skip-python --package-root "<snapshot>" --output "<fresh-neighbors-r1.json>"
  ```

  Preserve and verify the generated metadata sidecar. Expand placeholders to actual fresh
  paths and repeat the timing command only as prescribed by the three-pair stage below.
- **Preservation:** full policy without NumPy, explicit canonical case IDs:
  `add/float64/allocate/1M`, `add/float64/preallocate/{1K,100K,1M}`,
  `concatenate/float64/allocate/2x100K`, `cumsum/float64/allocate/1M`,
  `cumsum/float64/preallocate/{100K,1M}`, `sort/float64/allocate/1K` (nine cases).
  Braces here enumerate separate IDs, not a CLI glob. Pass one `--case` per ID.
- **Memory:** run the unchanged `memory-check.mjs` workflow separately after timing,
  three fresh observations per package. Require all alpha-health checks and <=5%
  across-process MAD for sampled peak and after-GC RSS. For this local dispatch-only
  decision, candidate medians must be <=110% of the matched-before absolute medians
  for both metrics; report all absolute byte values and investigate any disagreeing
  pair instead of averaging it away. This is a predeclared local diagnostic growth guard,
  not an approved absolute release budget or protected nine-observation acceptance.
  Use `npm run memory:alpha -- --package-root "<snapshot>" --json "<fresh-memory-r1.json>"`.
  This producer accepts neither `--threads` nor `--output` and does not pin thread counts.
  Launch each fresh memory child with the seven `BENCHMARK_THREAD_ENV_KEYS` from
  `benchmarks/environment.mjs` set to `1` (Rayon, OMP, MKL, OpenBLAS, NumExpr, vecLib, BLIS),
  no forced-Wasm/preload override, and identical captured environment on both sides.
  Confine those changes to the benchmark children or a dedicated benchmark shell, not
  unrelated processes. Verify native tier and recorded policy in every resulting report.

The three timing selections contain 15 / 12 / 23 implementation measurements. At the
unchanged 12 rounds x 150 ms policy they schedule 27 / 21.6 / 41.4 seconds per report,
or 540 seconds across all 18 timing reports. Calibration, setup, GC and memory
checks are additional, so this is not a nine-minute wall-clock promise. Recheck the
inventory and budget with the existing selectors before launch; fail on unexpected
rows rather than silently widening the packet. Run the existing repeated comparator
separately for each selection and preserve its individual pair verdicts. No new runner,
schema, full canonical inventory or additional A/A packet is needed.

**Execute this packet in stages, with early rejection rather than early acceptance:**

| Stage | Full-policy scheduled timing | Continue only when |
| --- | --- | --- |
| 1. Three before/after sum pairs | 162 seconds | The repeated comparator has no required ndarx instability/regression, and control review finds no unresolved common-host/order explanation. An unchanged but otherwise valid result may continue for a simplification decision; it is not a speedup. |
| 2. Three before/after neighbor pairs | 129.6 seconds | Every required ndarx neighbor row passes the same stability/preservation policy. |
| 3. Three before/after preservation pairs | 248.4 seconds | Every required ndarx preservation row passes, including the previously disagreeing cumsum 100K case. |
| 4. Six memory observations and final decision | Separate measured wall time | Alpha health, absolute-memory guards and all required correctness/integration evidence pass. |

Evaluate each completed stage immediately with the existing comparator; do not run later
stages if the candidate cannot currently be retained. A collection/identity/correctness
failure stops immediately. Also inspect each original pair as it arrives: a required
ndarx row already above 5% within-run MAD cannot become a passing repeated packet by
adding more observations, so stop and retain it. A single clean pair never permits
acceptance; all three pairs and all later required stages remain mandatory.
Preserve a stopped packet as incomplete, never as a reduced
passing matrix; a later changed-condition attempt follows the retry rule, not a search
for replacement observations that turn the old packet green. At worst the viable packet
keeps the same 540 scheduled seconds; an inconclusive sum stage avoids 378 seconds of
later scheduled timing plus memory work. Setup and calibration still cost wall time.

The protocol below is a reference for that decision, not an instruction to redo the tooling,
correctness suites or captures marked DONE above.

1. **Pin the actual package and establish an A/A control.** Reuse the prepared local pair
   above while its product-source/build contract remains current. Preserve the exact source
   inventory (including dirty changes) and immutable package bytes; record actual build flags, backend,
   native/JavaScript hashes, Node/Python/NumPy versions and host/thread conditions. Do not
   require or fabricate a clean identity for a diagnostic export; clean retained artifacts
   belong to the separate release gate. Reuse the completed fixture smoke unless its owning
   bytes change, and verify selection and dependencies without timing.
   Collect three fresh-process full-policy sum observations of that identical package
   at 100K/1M/10M, with NumPy and matching JS controls. Use the existing runner:

   ```bash
   npm run bench:local -- --operation sum --mode full --threads 1 --dry-run
   npm run bench:local -- --operation sum --mode full --threads 1 --package-root <snapshot> --output <fresh-sum-r1.json>
   ```

   Repeat the second command for fresh `r2`/`r3` paths. Those same baseline observations
   supply the same-package repeatability control and the baseline half of the matched
   packet when identity, timing policy and the collection window remain valid; do not
   collect a redundant second baseline inventory or present reused observations as new
   independent evidence. No timing while builds/tests, archive
   hashing or other owned heavy work runs. Record background/power/thermal conditions; obtain
   permission before closing unrelated applications. Affinity or `RAYON_NUM_THREADS=1`
   alone does not establish quiet-host control. Do not spend a full-suite run on a failed
   dependency, source identity, correctness, memory or focused stability preflight.
2. **Separate invocation, history and kernel cost.** On the same package compare sum alone
   with sum after the documented allocating-Add history, keeping the measured sum fixture,
   scalar-return contract and timing policy identical. Compare stable, experimental and raw
   native calls: public stable `sum(array)` invokes the private backend instance `sumAll`;
   experimental `sum(array)` uses the free `sumAllScalar` for a raw native input (Lite
   dispatch has its own path). Both raw native entries ultimately share `reduce_to_scalar`,
   but traverse different JS/N-API seams. Check both raw entries; do not expose private
   methods on the supported array facade merely to make a probe work.
   Check scalar dispatch, input materialization/copies, cached metadata,
   compiler/features, thread behavior and finalizer/GC settlement. Add only the missing
   history/layer control to `comparison-report.mjs` with explicit diagnostic metadata and
   focused tests if the existing selection cannot express it. Do not change canonical case
   order or conflate a different lifecycle with an A/B comparison. Escalate to a small core
   reduction probe only if the adapter/core split is still necessary to distinguish causes.
   **Baseline hypothesis, now implemented as a provisional candidate:** the old
   `reduce.rs::should_use_parallel_reduce_all` checked dtype/contiguity/size but not worker
   count. At `tuning.rs`'s 100K threshold it could select
   Rayon chunks even with one worker; that path uses `sum_f64_unrolled`, while the serial
   path can use vectorized `sum_f64`. This is a dispatch distinction, not an established
   cause. Check 99,999/100,000/100,001 and 1M/10M with actual one/multiple workers and
   separately labelled default/no-default core profiles before changing a threshold.
   If needed, the bounded new owners are `benchmarks/sum-layers.mjs` plus its Node test and
   `crates/core/examples/sum_dispatch.rs` plus functional tests; reuse existing runtime,
   lifecycle, counterbalancing and output helpers, and wire new checks in `package.json`
   and `.github/workflows/ci.yml`. **DONE — localized legacy inventory:**
   `reduction-parallel.bench.ts` now creates only selected fixtures in untimed
   setup, preserves kind/size sharing and correctly describes worker-aware dispatch. Its one-shot named-case smoke
   is runner verification, not a substitute for the canonical matched Sum/NumPy packet.
   Backend/thread/feature experiments are a diagnostic matrix; the local A/B comparator
   correctly rejects changed conditions and must not be weakened to merge these profiles.
3. **Fix a reproduced cause, not a guessed algorithm.** Production owners are the files in
   Q1; keep scalar and axis/keepdims paths distinct. Add targeted coverage in
   `tests/spec/{reductions,nan-reductions,numeric-contract,public-array-contract}.test.ts` and the core
   reduction tests for any affected dtype, empty domain, axis, strided view, NaN/infinity,
   accumulation or error behavior. If only the harness is wrong, repair its owning test
   and rerun unchanged product bytes. If the cause is host contention, report the specific
   condition and pause timing rather than changing kernels or dismissing the anomaly.
4. **Close the packet with a result.** Retain all original reports, run order, byte identities
   and failure reasons. Use `compare-local-reports.mjs` for paired diagnostics and reuse the
   shared statistics/validators for a bounded three-process summary; extend that owner/test
   only if a new failing case demonstrates a missing requirement; repeated-report
   aggregation is already DONE. Never infer repetition from one report.
   Then run matched before/after sum plus preservation cases and absolute memory checks.
   Q1 closes on focused evidence; do not duplicate a full-suite run before the pool decision.
   At the Q2 milestone, once the focused results are plausible and stable, capture three
   complete 23-case fixed-one-thread reports including NumPy from the current snapshot. Report per-case
   percentages, variability and stable/experimental scope; retain inconclusive rows visibly.
   Hosted/trusted claims still require B2/B4, not this local scorecard.
5. **Give the historical warning an explicit disposition.** If the September 5 anomaly
   cannot be reproduced after the bounded current-build and history controls, retain its
   original report and mark the historical cause **UNKNOWN / archived for reproduction**.
   Name the missing original artifact/host/lifecycle information and reopen only on a new
   reproducer or recovered evidence. This is not a fix claim and does not waive current-build
   correctness, stable preservation or the candidate decision. Once those current gates
   pass, an unrecoverable historical host condition must not indefinitely block Q2.

### Fast feedback and keep/reject rules

- **Use the narrowest existing tool:** `bench:local -- --list` / `--dry-run` for selection
  and budget; `--operation` / repeated `--case` for matched NumPy/JS comparisons; the named
  Vitest wrapper for isolated inventory health only; existing Add/core/layout probes for
  one unresolved layer or threshold. Reuse unchanged built packages and completed test
  evidence only when their exact owning source/artifact identity remains valid. Do not
  replace the canonical runner, reduce full-policy rounds to save time, or repeatedly
  run the full suite to answer a one-case question.
- **Do not let the dirty tree widen the inner loop accidentally:** `--changed` is a
  conservative discovery aid, not a small-packet guarantee. Shared pool/adapter/script
  edits currently select all families. Inspect its dry-run, then use explicit operation
  or case IDs for the hypothesis and list required preservation separately. Quick mode
  checks execution and gross behavior only; it cannot admit or reject a numerical
  optimization. Q1's already-DONE smokes need no new quick run unless their owning bytes
  change. After a docs-only edit run documentation checks, not builds or benchmarks.
- **Bound each experiment:** one declared hypothesis, one owning change and a predeclared
  three-process packet per package, with package order alternated for A/B. Allow one new
  packet only after identifying and changing a named host/harness condition. If still noisy,
  stop that timing investigation and record the missing condition; do not rerun until green.
- **Escalate verification with risk:** focused correctness tests and quick diagnostic checks
  during investigation; full-policy selected family plus explicit preservation cases for a
  candidate; complete native/Wasm correctness, core default/no-default tests where affected,
  public API/types and full relevant comparison/memory checks before retaining it. Full
  benchmark inventories are milestone checks, not the inner edit loop. Quick mode never
  establishes a speedup. Always use one-shot Vitest benchmark commands.
- **Local decision:** recompute raw rounds and three-process aggregates. Require <=5% MAD
  within and across observations, comparable per-side artifacts/conditions, and the existing >=90%
  preservation floor for every required canary; inspect ranges and package-order reversals
  too. Unexplained order reversals or between-process ranges larger than the claimed gain
  remain inconclusive even if MAD passes. A reproducible >10% loss rejects the candidate;
  no failed case can be averaged away. Prefer >=10% gains on the target; smaller wins need
  repeatable evidence and less complexity, not a new special-case branch.
- **Separate a local gain from a competitor claim:** the existing comparator's exit
  code is based on ndarx rows; it still reports all competitor rows and warnings. Review
  those controls for common-host/order drift before retaining a local result. Noisy
  competitors cannot establish a NumPy/JS percentage and an unresolved shared-condition
  explanation still blocks retention; neither may be silently ignored. If a warning is
  demonstrably reference-specific, retain the supporting diagnosis and label that ratio
  inconclusive while keeping separately valid ndarx-to-ndarx evidence. Do not rewrite the
  evaluator or weaken protected requirements to produce a green whole-library claim.
- **Memory is independent:** compare absolute sampled peak and after-GC RSS, not just growth
  after a warmed baseline. Alpha health limits are necessary but not memory-neutrality.
  Use an explicit diagnostic budget before an experiment; no production budget is invented
  here. Lower idle RSS cannot excuse an unexplained throughput regression.
- **Reliability travels with the owning change:** cover final-owner release, TLS teardown
  and cache reuse for pool edits; aliases/overlap, views, dtypes and empty/special values for
  array/kernel edits; requested versus loaded backend and setup/teardown/failure paths for
  runner edits. Follow the existing validation dependency map, including native/Wasm and
  default/no-default profiles where affected. One reproduced bug gets a focused regression
  test and adjacent boundary checks, not an unrelated architecture rewrite.
- **Preserve the right cases:** 1M allocating Add; preallocated Add 1K/100K/1M; sum
  100K/1M/10M; concatenate 2x100K; allocating cumsum 1M and preallocated cumsum 100K/1M;
  sort 1K plus affected large sizes. Add neighboring sizes/layouts and alias/dtype cases
  for the owner being changed. Keep experimental results labelled experimental.
- **No speculative breadth:** do not reopen completed provenance/schema work without a
  failing test; do not grow a general profiler, add broad dependencies, change public APIs,
  or tune literal benchmark sizes to manufacture a win. Remove disproven experimental
  complexity and preserve its reports. Do not silently revert user changes.

**Candidate disposition must be actionable:** retain only after the target, correctness,
preservation and diagnostic-memory gates pass; record no speed claim if the result is
merely unchanged. Reject a repeat-stable regression or a disproven optimization and
remove only that candidate's added complexity, preserving independent safety fixes.
For inconclusive evidence, freeze the candidate without promoting it, name the missing
condition and the retry allowance remaining in the non-resetting experiment record. If
none remains, name the evidence required to reopen it, not another automatically permitted
packet. A rejected candidate is a completed decision,
not a failed project milestone; an indefinitely provisional stack is not progress.

### Product reliability and user-workflow check

The first Q3/Q4 handoff must work through the supported root, not only a raw or experimental
entry point. Reuse `scripts/alpha-workflow-smoke.mjs`, the packed native/Wasm smoke owners,
and `examples/{preprocess,interop,matrix}.mjs`: construction, axis mean/std, broadcasting,
matmul and copy-safe TypedArray/Buffer round trips already have a composed workflow.
Run it against the exact final package, with requested/loaded backend verified, alongside
the affected spec/core suites in `docs/validation-dependency-map.md`. If a new interaction
fails, add the regression at its semantic owner and adjacent lifetime/layout boundaries;
do not duplicate the entire example suite or add performance assertions to unit tests.

Keep end-to-end and kernel conclusions separate. If profiling a composed workload is
needed to choose or explain the first supported gain, use a bounded diagnostic fixture
derived from these examples, deterministic data and the existing timing/lifecycle helpers.
Declare construction/conversion, computation and output-materialization boundaries before
timing; retain total latency and peak/after-GC RSS as well as the affected operation.
Match those boundaries in any reference implementation. No new general runner or canonical
manifest expansion is prerequisite to Q1/Q2. A raw-only improvement is not a supported
product win; a microbenchmark ratio is not an end-to-end service-latency claim.

Reproduced wrong results, crashes, invalid lifetime/storage ownership or supported-backend
divergence remain immediate blockers. Fix them even if an optimization becomes smaller or
must be rejected. Simplification means deleting disproven optimization complexity while
preserving the supported contract, general fallback and independent safety fixes.

### Scorecard and completion contract

At the Q2 milestone, update `docs/performance-catch-up-plan.md` from the actual current
reports and synchronize this plan and `ROADMAP.md`. Each case must name size, dtype,
layout, allocation/result contract, stable or experimental surface, actual backend/thread
policy, ndarx latency, reference latency, throughput ratio and within/across-process MAD.
Separate **ahead**, **behind** and **inconclusive**; do not produce one library-wide average.

- Throughput relative to a reference is `100 * reference latency / ndarx latency` for
  the same work: 80% means ndarx takes 1.25x as long; 200% means twice the throughput.
  A before/after improvement is `100 * (before latency / after latency - 1)` and is not
  the percentage of NumPy. Report the two separately.
- Apply the existing beta destinations, without relaxing them: supported bulk >=100%
  of each applicable matched JS baseline; >=80% of NumPy first, then target >=100%;
  stable >=95% of experimental only where both call the same supported raw kernel;
  every required preservation row >=90% of its accepted baseline after stability passes.
  Absolute-memory acceptance still needs reviewed budgets, not just alpha health.
- Name each competitor actually measured. Plain-JS/typed-array baselines are not proof
  against every third-party library. Use the existing operation-equivalent alternatives
  inventory when making a named-library claim; a faster algorithm with different dtype,
  allocation, output or backend semantics is not an equivalent result.
- Reaching a floor is not itself a new speedup. Distinguish **DONE implementation**,
  **DONE local correctness**, **DONE local performance decision** and **OPEN protected
  acceptance**. Existing historical DONE entries remain evidence of their stated slice,
  not blanket proof for a changed combined candidate.

### Parallel release track and definition of success

R5.1-B2's owned required-backend attempt and measurement lease are **DONE locally**;
the authenticated workflow is the **next beta performance-integration packet**, not the
alpha delivery critical path or next product-speed packet. Reuse the DONE coordinator, baseline preflight, collectors and
evaluators; do not expand them into another framework.
External host/review authority and R1/R2/R6 hosted/canary/publication gates remain OPEN.
They may proceed independently of local Q1–Q4 source work. Their absence blocks protected
performance acceptance/public claims, not a reproduced correctness fix or an explicitly
diagnostic candidate experiment. Work that changes the frozen candidate requires fresh
candidate artifacts and repeated release evidence.

**Near-term success:** Q0 passes its real execution and failure-path checks; Q1 has a
source-backed current-candidate decision, regression protection and an explicit historical
warning disposition (explained or UNKNOWN with a reopening condition); Q2 has
an evidence-backed keep/simplify/revise decision; at least one supported bulk bottleneck
improves without failing the preservation/memory matrix; a current-build scorecard states
all remaining deficits honestly and the exact package passes the composed user workflow.
Do not delay an otherwise eligible narrow alpha for universal NumPy parity: the existing
alpha install/correctness/canary/release gates remain mandatory, while competitive beta
floors belong to beta. **Beta success:** the unchanged quantitative gates in
`ROADMAP.md`, exact retained/native/flavor/memory evidence, trusted protection and external
reliability/adoption gates all pass. Neither more tests alone nor a historical best ratio
counts as completion. Update DONE/OPEN status only against these deliverables.

# Critical findings (pre-recovery snapshot)

> **Execution status (2026-07-14):** This document preserves the audit that initiated the
> recovery work. The findings below describe the checkout before that work and are not current
> release blockers. The implemented product contract and remaining gates now live in
> [`PRODUCT.md`](PRODUCT.md), [`ROADMAP.md`](ROADMAP.md), and the canonical documents under
> [`docs/`](docs/).

> **Status reconciliation (2026-08-03):** `DONE` means the recovery work is implemented in
> this checkout and has its documented local evidence; `DONE locally` explicitly excludes hosted,
> registry, and external-user proof. `PARTIAL` means a meaningful subset exists but local
> acceptance work or external evidence remains. `OPEN` is deliberately not completed. `BLOCKED`
> applies only to the specific execution or acceptance step whose named dependency is unavailable;
> independent source implementation may proceed. `DEFERRED` means outside the current release scope,
> with an explicit trigger for reconsideration. The current
> detailed source of truth for remaining implementation work is the
> [remaining-work map](#remaining-work-implementation-map); [`ROADMAP.md`](ROADMAP.md) is the
> synchronized milestone/release summary. The findings and phase estimates before that map are
> historical.

> **Local reassessment (2026-08-05):** completed local claims were rechecked against their
> source seams, generated package declarations, native and forced-Wasm suites, retained-package
> consumers, manifests, and current dependency audits. The remaining `PARTIAL`/`OPEN` statuses
> continue to require the external evidence named in their exit criteria.

> **Latest verified completion (2026-08-06):** **DONE** for the current cleanup slice:
> the loader capability projection and optional-capability behavior, intrinsic Arrow callback
> binding, `searchsorted` forwarding, optional FFT/fallback guards, indexing-domain extraction,
> construction/grid `p2-array` extraction, elementwise/logical/bitwise `p2-ufunc` extraction,
> statistics/reduction `p2-stats` extraction, FFT-domain extraction, linalg/einsum-domain extraction,
> I/O-domain extraction, random-domain extraction, compatibility namespace preservation, generated
> package freshness verification, and cross-backend coordinate mode/order validation are
> implemented and covered by native and forced-Wasm validation. The remaining raw per-export casts and broader
> `p2-core.ts` ownership split remain intentionally open under R3.3/R3.4.

> **Fresh reassessment (2026-08-06):** **DONE locally** for the linalg/einsum and I/O extraction
> follow-up:
> the `p2Linalg` entrypoint identity, compatibility-barrel identity, private eigenvalue-fallback
> isolation, the `p2Io` entrypoint identity, generated declarations, documentation links, and
> native/forced-Wasm behavior were rechecked. A follow-up audit also tightened I/O archive
> own-key handling and malformed-envelope rejection without changing the ordinary result shape;
> the remaining `PARTIAL`/`OPEN` items below are unchanged and still require their stated external
> evidence.

> **Fresh reassessment (2026-08-06):** **DONE locally** for the first miscellaneous domain-owner
> slice: `p2-misc.ts` now owns flat iteration, `nditer`/`ndindex`/`ndenumerate`/`nested_iters`,
> broadcast shape/iterator helpers, `i0`, buffer-size controls, and `show_runtime`; `p2-core.ts`
> re-exports the moved identities and `p2-misc-compat.ts` preserves the complete experimental
> namespace for deferred helpers. The shared `i0Scalar` approximation is private to
> `p2-misc-internal.ts`. Direct-domain, barrel-identity, experimental-entrypoint,
> native, forced-Wasm, TypeScript, and documentation-link validation passed. Remaining array,
> miscellaneous, and long-tail helpers stay OPEN until separately characterized.

> **Latest verified completion (2026-08-26):** **DONE locally** for the next R3.3 sorting and
> stacking/composition sub-slices. `p2-stats.ts` owns the existing experimental flattened
> `partition`, `argpartition`, and `lexsort` helpers alongside `sortComplex`; `p2-stack.ts` owns
> `block`, `dstack`, `columnStack`, `rowStack`, `vsplit`, `hsplit`, `dsplit`, and `unstack`.
> `p2-core.ts` preserves every deep-import identity, while `p2Misc` re-exports those functions
> directly from their focused owners without gaining a new namespace or member. Direct-domain
> behavior, p2Stats/p2Misc identity, generated ESM/CommonJS package loading, native and
> forced-Wasm suites, API/type/adapter checks, and documentation-link validation passed. The
> unrelated miscellaneous and long-tail helpers remain OPEN.
> A final cleanup review centralized the stacking owner's active-backend casts, removed duplicated
> split dispatch, and hardened flattened sorting `kth` and special-number handling without widening
> the experimental namespace.

> **Plan integrity reassessment (2026-08-26):** completed recovery, contract, storage,
> packaging, adapter, and characterized domain-owner claims were traced to their current source
> owners and validation seams. R4.1 remains **DONE locally** with 170 manifest-selected fixtures.
> R5.1-A was **PARTIAL** at that reassessment. It is now **DONE locally**: Wasm and memory consume
> the same retained archive record as comparison, all three use the shared fail-closed eligibility
> policy, and focused retained-runner boundary tests cover argument ownership, realpath isolation,
> dispatch, and immutable archives. At that audit, R5.1-B was considered blocked only by controlled-host
> and reviewed-baseline evidence; the 2026-09-05 audit below corrects that classification. R1/R2 are also explicitly coupled below: the
> `0.1.0-alpha.1` candidate commit must exist before final hosted proof, and the exact
> canary-tested archive manifest must be promoted to publication without a second build.

> **Current plan audit (2026-09-05, source `c763e61`):** the reconciliation and execution order
> in the remaining-work map supersede older "next" statements and historical test counts.
> R4.1–R4.3, the alpha version/promotion implementation, and R2.1-B/C are DONE locally.
> R5.1-B remains **PARTIAL**, with runnable source work as well as external evidence dependencies:
> the current checkout regression gate does not yet enforce the retained-report contract.
> This audit checked local source and tests; hosted runs, configured runners, registry state,
> canaries, and approvals were not inspected and remain unverified here.

### Critical-findings reconciliation

1. **DONE locally:** storage now uses layout-preserving owned storage plus guarded shared views;
   the soundness model and focused tests are documented in
   [`docs/storage-invariants.md`](docs/storage-invariants.md) and
   [`docs/testing.md`](docs/testing.md). Hosted detector acceptance remains an alpha gate.
2. **DONE as a product decision:** complex and 64-bit scalar arithmetic are explicitly outside
   the Tier-1 alpha contract rather than being presented as complete support.
3. **DONE:** the old percentage claim is replaced by the evidence-backed Tier-1 manifest and
   compatibility statuses.
4. **PARTIAL:** the supported root has one facade and an experimental boundary, but the large
   experimental `p2-core.ts` and some ownership consolidation are intentionally deferred.
5. **PARTIAL:** toolchain, locks, CI, format, lint, audit, and feature checks are implemented;
   a clean immutable hosted candidate is still required.
6. **PARTIAL:** deterministic package/release machinery and clean-consumer smoke tests are
   implemented, but public alpha publication has not been verified by this local audit.
7. **PARTIAL:** fail-closed functional regression tooling and operation-aligned reports exist;
   controlled, immutable-candidate performance baselines and the selected production matmul
   backend remain open.
8. **DONE locally:** canonical focused documentation, generated reference, examples, and link
   checks replaced the former historical-documentation ownership model.

## 1. Rust storage has genuine undefined-behavior risk

This is the first release blocker.

In [pool.rs](crates/core/src/pool.rs), pooled allocations repeatedly transfer ownership between `Vec<u8>` and `Vec<T>` using `Vec::from_raw_parts`.

A `Vec<u8>` allocation uses alignment 1, while `Vec<f64>` expects alignment 8. Even when the returned pointer happens to be suitably aligned, deallocating it through a `Vec` with a different allocation layout violates the allocator contract. Reverse conversions have the same problem. Capacity calculations can also change the expected allocation size.

Separately, [ndarray.rs](crates/core/src/ndarray.rs) stores owned data as `Arc<Vec<u8>>`, casts shared storage into mutable bytes, and exposes a public immutable buffer handle alongside safe mutation methods. Safe code can hold an immutable slice from `buffer()` and then call `set_item_scalar()`, producing overlapping immutable and mutable Rust references. Shared views make that easier to trigger.

“Node is single-threaded” does not make violated Rust aliasing rules sound.

Required remediation:

- Remove all cross-type `Vec::from_raw_parts` ownership transfers.
- Use typed storage or an aligned allocation abstraction that records and reuses its original `Layout`.
- Stop producing `&mut [u8]` from shared `Arc<Vec<u8>>`.
- Introduce guarded shared storage or an audited raw-pointer model that never manufactures conflicting Rust references.
- Temporarily copy across JS zero-copy boundaries if necessary.
- Document whether arrays are `Send`/`Sync`, how views share mutations, and how JS typed-array aliases behave.
- Add Miri-compatible core tests, Linux sanitizer jobs, fuzz targets and shape-overflow tests.

Exit criterion: no raw allocation-layout mismatches, no safe API capable of creating overlapping Rust references, and a written soundness invariant reviewed alongside tests.

## 2. Complex dtype support is largely storage-only

The public story advertises all 14 dtypes, but complex arithmetic currently loses the imaginary component.

[codec.rs](crates/core/src/codec.rs) decodes complex values through their real lane and writes an imaginary lane of zero. Corresponding ufunc and item paths follow the same real-only representation.

For `v0.1`, choose one of two honest options:

- Fully design complex scalars, promotion, ufuncs, reductions, FFT/linalg output and JS representation; or
- Mark complex dtypes experimental/storage-only and exclude them from Tier-1 compatibility.

I recommend the second until the real-number core is stable. Similarly, `int64`/`uint64` need an explicit BigInt or loss-of-precision contract because JavaScript `Number` cannot exactly represent the full range.

## 3. “97% NumPy compatible” is not supported by the evidence

The generated matrix reports 453 of 467 APIs as implemented in [compatibility-matrix.md](docs/compatibility-matrix.md). But:

- Statuses are manually assigned.
- “Test coverage” is a global regex count of `it(`/`test(`, not a per-API evidence mapping, in [generate-compat-matrix.mjs](scripts/generate-compat-matrix.mjs).
- Similarity scores are heavily name-based.
- The drift checker detects structural changes and some unsupported tested symbols, but cannot detect falsely labelled implementations: [check-compat-drift.mjs](scripts/check-compat-drift.mjs).

Examples of inflated entries include:

- `fromfile` mapped to `fromstring`.
- `datetime64` mapped to Date/string helpers without a datetime dtype.
- `ndarray.real` mapped to `real_if_close`.
- `memmap` marked implemented even though it always throws.
- `info`, `source`, `lookfor` and Array API namespace stubs marked implemented.
- “DLPack” represented as a copied `{shape, dtype, data}` JS object.
- `save`/`load` and `savez` using private JSON/gzip formats rather than `.npy`/`.npz`.

These implementations are visible in [p2-core.ts](js/p2-core.ts).

The defensible current claim is: “453 entries in a hand-curated NumPy inventory have some ndarx analogue.” It is not 97% semantic compatibility.

## 4. The architecture has too many semantic owners

The same operation may be implemented or dispatched through Rust, N-API, Wasm, `NdArrayLite`, or the JS long-tail layer.

Consequences include:

- Size-dependent runtime array types.
- Native/Wasm/Lite parity risk.
- Backend-specific edge cases hidden behind loose TypeScript types.
- Multiple representations of complex values.
- Unclear view and ownership semantics.
- High maintenance cost for every additional API.

Several public seams use `any`, including `NdArrayLike`, while the loader destructures a very large untyped binding surface. The types therefore do not describe the actual backend or array representation.

The preferred architecture is one stable public JS facade. `NdArrayLite` may remain an internal optimization, but it should not alter public identity or semantics. The Rust core should own Tier-1 numerical semantics; JS-only long-tail functionality should be explicitly modular and experimental.

## 5. CI is not currently reproducible or green

Current stable Rust exposes two problems:

- `cargo fmt --check` fails in `fft.rs`, `ufunc.rs`, and `src/lib.rs`.
- Clippy with denied warnings fails on two Rust 1.95 `manual_is_multiple_of` lints.

There is no pinned Rust toolchain, and `Cargo.lock` is ignored. A stale local lock and a newly resolved lock produce materially different audit results, demonstrating dependency drift.

The compatibility CI job also invokes the generator without first producing `dist/index.js`; the generator explicitly fails when that file is absent. See [ci.yml](.github/workflows/ci.yml).

At the time of this audit, Node `>=18` was promised while CI tested only Node 20.

## 6. npm distribution is presently broken

Package assembly has several independent blockers:

- The generated loader requires unscoped platform packages such as `ndarx-win32-x64-msvc`.
- Root optional dependencies and platform manifests use scoped names such as `@ndarx/win32-x64-msvc`.
- A clean TypeScript build does not generate the native loader required by `dist/index.js`.
- The Wasm directory is ignored, so the advertised fallback is absent from the tarball.
- `napi artifacts` copies binaries into platform directories and the root, while root `files` includes `*.node`, defeating platform splitting.
- Stale `dist/tests`, `dist/benchmarks`, generated declarations and local binaries can enter the package because builds do not clean `dist`.

A clean built tarball was small but unusable because the loader and runtime artifacts were absent. The artifact-heavy checkout produced a 13.56 MB compressed/67.14 MB unpacked tarball containing stale output and multiple native binaries.

The release workflow compounds this:

- It invokes a prepublish path before authenticated publication.
- It attempts platform publication more than once.
- The second platform loop hides failures with `|| true`.
- There is no tag/package/Cargo version consistency check.

See [release.yml](.github/workflows/release.yml) and [package.json](package.json).

## 7. Performance governance gives false confidence

The performance infrastructure is impressive, but its current gates are not dependable:

- `bench:phase0:native` and `bench:phase0:wasm` reference nonexistent baselines.
- Missing or incomparable baselines do not reliably fail protected rows.
- At the time of this audit, the weekly Linux/Node 20 job defaulted to a Windows/Node 18 baseline, skipped comparison, and then recorded the current result.
- Another wrapper reduces regression failures to warnings.
- Documentation claims a strict failing 10% guard that CI does not actually enforce.

Some recorded fast paths also target exact benchmark slice strings such as `"::2"` instead of improving the general indexing engine.

I did not treat the historical performance numbers as current measurements. When baselines are reconstructed, benchmark commands should follow the repository instruction: existing noninteractive npm scripts or explicit `vitest bench --run`, never plain watch-mode `vitest bench`.

## 8. Documentation is extensive but no longer canonical

[documentation.md](docs/documentation.md) is approximately 100 KB of API notes, phase histories, migration advice, architecture and release material accumulated chronologically.

It currently contains:

- Stale test counts.
- Conflicting NumPy target versions.
- Missing document references.
- Incorrect architecture ownership.
- Obsolete release instructions.
- Broken relative links.
- Outdated performance-gate claims.
- A claim that `where` is a reserved JavaScript word, which it is not.

The README says Wasm is portable to any environment, while the loader and `node:fs`/`node:zlib` imports make the current fallback Node-specific. There is also no LICENSE file despite MIT package metadata, no current roadmap, examples, contributing guide, security policy or generated API reference.

# Recommended product direction

For `v0.1`, position ndarx as:

> Dense CPU numerical arrays for Node.js, with familiar NumPy semantics and no Python runtime.

Recommended primary workload: numerical and data preprocessing in Node backends.

Recommended Tier-1 dtypes:

- Boolean.
- 8/16/32-bit signed and unsigned integers.
- `float32` and `float64`.

Initially experimental or unsupported:

- `int64`/`uint64` public scalar round-tripping until the BigInt contract is settled.
- Complex arithmetic.
- Structured/object/string/datetime dtypes.
- Masked arrays.
- Browser support.
- GPU execution.
- Memory mapping.
- DLPack and Array API claims.
- NumPy introspection and long-tail convenience functions.

Prioritize about 40–60 dependable operations covering:

- Construction and TypedArray/Buffer input.
- Shape, strides, views, reshape, transpose and copying.
- Basic, boolean and fancy indexing.
- Arithmetic and comparison ufuncs.
- Reductions and common statistics.
- Concatenate and stack.
- Dot and matmul.
- Explicit dtype promotion and casting.

If NumPy migration remains central, real `.npy`/`.npz` interoperability is more valuable than dozens of shallow compatibility aliases.

# Thorough recovery plan

## Phase 0 — Product truth reset

Estimated: 2–3 days.

- **DONE:** Freeze speculative public-API work; exceptions must complete the alpha contract or a measured performance plan.
- **DONE:** Create [`PRODUCT.md`](PRODUCT.md) with the user, workload, Tier-1 API, supported dtypes, non-goals, and alpha exit criteria.
- **DONE:** Define Wasm as a Node.js fallback, not a browser product.
- **DONE:** Pin NumPy 2.2.6 as the reference-fixture oracle.
- **DONE:** Replace the “97% compatible” positioning with the prototype and direct-evidence status model.
- **DONE:** Confirm the `TUNING.md` and `refactor.md` removals were intentional; the completed structural refactor was retired in commit `c44b333` rather than restored as a current plan.
- **DONE:** Create [`ROADMAP.md`](ROADMAP.md) as the current execution plan instead of embedding phase history in the manual.

Exit: **DONE locally.** The product contract states both the supported direction and what not to build; external approval is a release gate.

## Phase 1 — Sound storage and scalar semantics

Estimated: 1–3 weeks; this has the most uncertainty.

- **DONE — local evidence:** Replace the pool’s cross-type `Vec` ownership conversions with layout-preserving storage ownership.
- **DONE — local evidence:** Redesign shared storage and view mutation around the documented guard/snapshot soundness model.
- **DONE — local evidence:** Copy external JavaScript typed-array input into Rust-owned storage at the native boundary.
- **DONE — local evidence:** Add checked shape, stride, offset, byte-size, and allocation-limit arithmetic.
- **DONE — harnesses and seed corpora:** Add bounded fuzz targets for construction, views, metadata, and numeric-layout operations.
- **DONE — local workflow:** Add Miri-compatible storage/metadata targets plus the pinned Linux AddressSanitizer and rustc UB-check workflow. **OPEN:** immutable-SHA hosted detector results.
- **DONE:** Defer complex and 64-bit scalar arithmetic from Tier-1, with the decision recorded in the product and dtype contracts.
- **DONE — local evidence:** Add aliasing, overlapping-view, immutable-exposure, `out=`, reshape, and external-buffer-lifetime coverage.

Exit: **DONE — local implementation and invariant documentation. OPEN:** a clean hosted Miri/ASan/fuzz campaign remains an alpha release gate.

## Phase 2 — Reproducible green engineering baseline

Estimated: 3–5 days.

- **DONE:** Pin Rust with [`rust-toolchain.toml`](rust-toolchain.toml).
- **DONE:** Track a reviewed `Cargo.lock` for reproducible npm/native builds.
- **DONE — local evidence:** Apply formatting and resolve the then-current Clippy failures; format and denied-warning checks are CI gates.
- **DONE:** Clean generated output before TypeScript and Wasm compilation.
- **DONE:** Keep generated artifacts and local-only configuration out of the tracked source contract.
- **DONE:** Make compatibility CI build the required artifacts before generating or checking the matrix.
- **DONE:** Raise and test the declared Node support policy at Node 22 and 24.
- **DONE:** Add default, scalar, native, Wasm, and optional-feature checks across CI workflows.
- **DONE:** Pin the current Vitest/coverage tooling and isolate benchmark dependencies from production dependency checks.
- **DONE:** Add production npm and RustSec audit workflows.

Exit: **OPEN:** the local reproducible baseline and automation are DONE, but one clean immutable hosted candidate SHA must still provide final evidence.

## Phase 3 — Make package assembly boring and deterministic

Estimated: 4–7 days.

- **DONE:** Choose one platform-package naming convention and generate loader, optional dependencies, and manifests from the same contract.
- **DONE:** Keep target binaries only in their platform packages.
- **DONE:** Explicitly build, package, and verify the Node.js Wasm fallback.
- **DONE:** Define and validate a minimal root-package `files` contract.
- **DONE:** Add `exports`, types, repository/homepage/bugs metadata, and [`LICENSE`](LICENSE).
- **DONE:** Replace implicit prepublish behavior with explicit build, assemble, verify, pack, and publish steps.
- **DONE:** Remove swallowed publication failures and duplicate publishing paths.
- **DONE:** Enforce tag, npm package, Cargo, and platform-package version equality.
- **DONE — local retained-archive/consumer automation:** Add clean tarball tests that install into an empty project and verify:
  - **DONE:** CommonJS import.
  - **DONE:** Named exports and type declarations.
  - **DONE:** Native execution.
  - **DONE:** Forced-Wasm fallback.
  - **DONE:** Missing-platform-package errors.
  - **DONE:** Node 22/24 behavior.

Exit: **OPEN:** retained-artifact machinery is implemented, but no exact alpha tarball has been published.

## Phase 4 — Build an evidence-backed compatibility contract

Estimated: 1–2 weeks for the Tier-1 surface.

Replace the binary matrix status with:

- **DONE:** `exists`
- **DONE:** `supported subset`
- **DONE:** `parity-tested`
- **DONE:** `intentional analogue`
- **DONE:** `stub`
- **DONE:** `unsupported`

For every Tier-1 operation, store:

- **DONE:** Supported arguments.
- **DONE:** Dtypes.
- **DONE:** Shapes and layouts.
- **DONE:** Native/Wasm support; Lite is intentionally quarantined from Tier-1 rather than presented as a peer public backend.
- **DONE:** Known deviations.
- **DONE:** Direct test and NumPy-fixture identifiers.

**DONE:** CI rejects every `parity-tested` entry without mapped evidence. **DONE:** `memmap`, fake DLPack, datetime aliases, `fromfile`, Array API, and introspection stubs are downgraded or kept outside the supported root.

Exit: **DONE — local alpha contract evidence. OPEN:** hosted exact-candidate confirmation remains a release gate.

## Phase 5 — Consolidate the architecture and public types

Estimated: 2–4 weeks, potentially incremental.

- **DONE:** Define one public `NDArray` facade/interface with stable identity at the supported root.
- **DONE:** Quarantine `NdArrayLite` from supported public results; it remains an internal/experimental optimization.
- **PARTIAL:** Centralize promotion and dispatch rules for the supported facade. Remaining experimental-path duplication is a later architecture task.
- **DONE:** Treat Rust as the Tier-1 semantic owner.
- **PARTIAL:** Split `p2-core.ts` into characterized domain owners incrementally. The construction/grid, indexing, ufunc, statistics, FFT, linalg, I/O, random, and lower-level internal seams are **DONE locally**; the remaining array helpers, miscellaneous, and long-tail compatibility ownership split stays OPEN until each seam is characterized.
- **DONE — current alpha scope:** Generate and contract-test the native/Wasm adapter capability boundary. Full adapter parity beyond the alpha scope remains open.
- **DONE — supported public boundary:** Replace `NdArrayLike = any` with precise input, dtype, shape, and result types. Long-tail experimental types remain out of the stable contract.
- **DONE:** Define a stable error taxonomy.
- **DONE:** Add backend diagnostics without exposing backend-dependent semantics.
- **DONE:** Keep long-tail JS compatibility functions behind an explicit experimental entry point.

Exit: **PARTIAL.** The supported root has the intended boundary; broader ownership consolidation and the `p2-core.ts` split remain open.

## Phase 6 — Conformance, memory and documentation

Estimated: 2–3 weeks.

Expand tests around risk rather than raw count:

- **DONE — local evidence:** Dtype × layout × axis × broadcasting matrices.
- **DONE — local evidence:** Empty and zero-dimensional arrays.
- **DONE — local evidence:** Non-contiguous and negative-stride views.
- **DONE — local evidence:** Overlapping mutation and `out=`.
- **DONE — local evidence:** NaN, infinity, signed zero, and overflow.
- **DONE — local evidence:** Shape arithmetic and hostile allocation sizes.
- **DONE locally — alpha scope:** Native/Wasm differential evidence covers the selected contract;
  Lite parity is **DEFERRED**, contingent on a separately approved public-dispatch proposal.
- **DONE locally:** Broad randomized NumPy differential tests now add 336 deterministic, manifest-bounded cases across all 50 `parity-tested` APIs without replacing the 708 direct fixtures or 170-case alpha selection.
- **DONE — local evidence:** Bounded-memory loops and temporary-heavy pipelines.
- **DONE — local retained-archive automation:** Tarball-level consumer tests.

Rewrite the docs into canonical, smaller documents:

- **DONE:** `README.md`: two-minute quick start, status, and limitations.
- **DONE:** `docs/getting-started.md`
- **DONE:** `docs/architecture.md`
- **DONE:** `docs/development.md`
- **DONE:** `docs/testing.md`
- **DONE:** `docs/compatibility.md`
- **DONE:** `docs/benchmarking.md`
- **DONE:** `docs/releasing.md`
- **DONE:** Generated API reference.
- **DONE:** `examples/`
- **DONE:** `CHANGELOG.md`, `CONTRIBUTING.md`, and `SECURITY.md`.

**DONE locally:** Add link checks, executable examples, generated-matrix drift, generated-reference
freshness, and R4.3's bounded checker for declared current version/count claims. A generic prose
staleness detector is outside this contract. Every code change affecting behavior or ownership
updates the relevant developer documentation in the same change.

Exit: **PARTIAL.** The local documentation and workflow material is complete; retained-package and independent-canary confirmation remain open.

## Phase 7 — Honest performance work and alpha release

Estimated: ongoing after correctness gates hold.

- **DONE — diagnostic evidence:** Rebuild separate, environment-matched native and Wasm reports.
- **DONE:** Fail the functional regression harness when a required baseline is missing or incomparable.
- **DONE:** Record compiler, target features, hardware, Node, backend, artifact, thread, and lifecycle provenance.
- **DONE — local evidence:** Add a manifest-driven, operation-aligned cross-library comparison
  runner with strict schema validation, atomic in-progress/success/failure output lifecycle,
  recovery of interrupted reports, and retained diagnostics for unexpected top-level failures.
- **DONE — current benchmark policy:** Benchmark operation-aligned workload families rather than exact literal-only claims. **OPEN:** randomized benchmark slices remain future work.
- **PARTIAL:** Prioritize the broad performance gaps. The general portable-matmul task-granularity fix is complete; allocating ufuncs, sorting, non-contiguous materialization, `astype`, and temporary-memory work remain open.
- **DONE:** Protect correctness and bounded memory before accepting a runtime optimization.
- **OPEN:** Publish `0.1.0-alpha.1`, not a stable release.
- **OPEN:** Recruit 2–3 canary users doing actual Node preprocessing.
- **OPEN:** Expand the API only from observed workload demand.

Exit: **OPEN.** Reproducible public installation and successful independent real use require the alpha release and canaries.

## Suggested first four work packets

1. **DONE — local implementation:** **Baseline/truth:** product charter, supported versions, pinned toolchain, lockfile, green format/Clippy/CI, and matching docs. **OPEN:** immutable hosted candidate evidence.
2. **DONE — local implementation:** **Storage safety:** pool allocation replacement, shared-view mutation model, overflow checks, Miri/fuzz coverage. **OPEN:** hosted detector campaigns.
3. **DONE — local implementation:** **Compatibility reset:** Tier-1 manifest, honest statuses, complex/int64 decisions, and removal of false claims.
4. **DONE — local implementation:** **Distribution:** loader/package naming, clean tarball, native/Wasm install smoke, and deterministic release workflow. **OPEN:** real alpha publication.

## Remaining-work implementation map

The phase notes above preserve the recovery history. This section is the executable map for
every item still marked **PARTIAL**, **OPEN**, or **BLOCKED**. It names the owner that should change, the
evidence that must be produced, and the companion documentation that must change with a
behavioral or release-policy change. A local green run is not a substitute for an item whose
exit calls for an immutable candidate, a hosted workflow, a registry operation, or independent
users.

`plan.md` is the detailed status ledger; [`ROADMAP.md`](ROADMAP.md) is the concise milestone and
release-gate view. A status change is valid only when both documents agree. `DONE locally` never
means hosted, published, or externally exercised. Historical test counts record a past run and do
not become current acceptance facts.

### Verified status ledger — 2026-09-06

Historical checkpoint: the September 12 reconciliation at the top owns current statuses
and counts. Keep this evidence dated rather than reopening completed work from its old queue.

| Work | Reconciled status | Owning evidence and remaining boundary |
|---|---|---|
| Recovery storage, numeric scope, public facade | DONE locally for the alpha contract | `crates/core/src/{pool,ndarray,shape,dtype,ufunc}.rs`, `js/stable-api.ts`, public/Tier-1 manifests, numeric/storage/view regressions. Hosted detectors remain R1. |
| R2.1-A/B/C candidate machinery and observation closure | DONE locally | Schema-2 record, fixed retained observation profile, rehearsal/promotion workflows, follow-up-alpha policy, archive/record/workflow-policy tests; the first hosted evidence bundle remains R2.2. |
| R3.1 supported dispatch ownership | PARTIAL | Experimental promotion matrix and its exhaustive tests exist; the supported operation inventory/consolidation is still open. |
| R3.2 adapter contract and promoted writers | DONE locally for the accepted waves | `adapter-capabilities.json`, checker, native/Wasm writers and tests. Optional unpromoted accelerators are DEFERRED until a workload requires them. |
| R3.3/R3.4 long-tail and types | PARTIAL | Extracted owners and boundary tests remain implemented; `p2-core.ts` still contains array/miscellaneous implementations and specialized raw type boundaries remain. |
| R4.1/R4.2 conformance | DONE locally | Shared runner, 170 direct and 336 randomized fixture selections, validation and reproducibility CI. Exact-candidate hosted proof remains R1/R2. |
| R4.3 current-document claims | DONE locally | `documentation-claims.json`, checker, negative fixtures, 35 markers across nine documents, CI. |
| R5.1-A retained provenance | DONE locally for comparison/Wasm/memory | Shared archive/closure policy and injected runner tests exist. Running the complete hosted archive bundle is still external evidence; legacy regression is not integrated with this path. |
| R5.1-B gate and diagnostics | PARTIAL | Focused v2 comparisons, shared alpha memory validation, retained native comparison/memory/per-flavor collection, required-backend offline composition, native comparison pre-cleanup artifact binding, digest-pinned whole-baseline-set preflight, owned whole-attempt coordination/measurement leases, matched JS/core add probes, preallocated Add diagnostics, the 90-case/16-default layout catalog with core parity, and bounded 29-case creation/view diagnostics are DONE locally. Causal profiling, performance acceptance, full canonical compiled retained collection, trusted workflow enforcement and real memory budget/baseline approval remain OPEN. |
| R1, R2.2–R2.4, R6 release operations | OPEN / dependent on the specified evidence | No hosted candidate, authority, publication, canary or soak completion was verified in this audit. |

The preceding audit passed full native and forced-Wasm suites (67 files / 3,717 tests each),
process parity (170 direct + 336 randomized cases, eight ownership observations, five error
cases; selected Wasm flavor `relaxed-simd`), Rust core (723 unit + 19 integration tests), public
API/declarations, adapter and runtime/platform contracts, benchmark diagnostic/comparison tests,
generated reference, current-document claims, and local documentation links. These checks cover implemented source seams;
they do not establish hosted detector results, all-flavor performance, or a retained release.

The 2026-09-05 commit-prep rerun passed 68 files / 3,737 tests on each backend,
public API/declaration checks, focused benchmark tests and the new Rust diagnostic's
four functional tests with default and no-default features. The newer checks supersede
the preceding counts only for these rerun seams; no new hosted or controlled evidence
was produced during cleanup. A parallel forced-Wasm run hit seven existing
Git/archive-fixture timeouts; the full serial rerun passed without changing limits.

The subsequent diagnostic cleanup after `4bbc4a5` again passed both complete suites
(68 files / 3,737 tests per backend), 87 diagnostic and 20 comparison Node tests,
public API/declaration checks and documentation claims/links. Real-runtime smoke
checks exercised corrected add-layer drain/sync policies and isolated scalar,
SIMD and relaxed-SIMD execution. These short smoke runs verify harness behavior,
not performance floors; no numerical kernel or protected acceptance state changed.

The subsequent lifecycle/memory cleanup after `7e63f1c` passed both complete suites
(68 files / 3,738 tests per backend), 745 default and 742 no-default-feature Rust
core tests, workspace Clippy/formatting, public API/declarations, benchmark tests
and documentation claims/links. **DONE locally:** comparison v2 finalizer settlement
and sampled RSS validation, shared schema-4 memory payload validation, and three
pool ownership/admission regressions. The numerical pool implementation is unchanged:
its larger-bucket experiment was rejected after a 1M add regression. The full-policy
local before/experiment/restored runs and alpha memory checks are diagnostics only;
the restored verdict is not an all-canary acceptance pass. Protected host/review,
memory/flavor integration and performance acceptance remain OPEN as specified below.

**DONE locally — ordered allocation diagnostics after `ac93780`:** the standalone
`pool_transitions` Rust example counts allocation/reallocation/deallocation requests
across repeated-size stages without warming allocating add; release is observed
separately after full held-output validation. Its five functional tests cover CLI
bounds, System forwarding, counter wrap rejection and pooled/non-pooled sequences.
Both core diagnostic examples are wired into default/no-default-feature CI and
example Clippy. The JS add-layer runner accepts explicit ordered sequences with
separate stage identity, unchanged legacy output and whole-run RSS protection.
These are diagnostic tools, not a product pool change or accepted performance gain.
Cleanup verification passed 3,738 native tests, 92 diagnostic and 44 comparison-tooling
tests, nine example tests under each feature configuration, workspace/example Clippy,
formatting, documentation claims and 407 local links. Release-mode counter CLI output
was checked with and without default features; real JS sequence smokes completed both
100K/1M workload orders with all three stages preserved. These smokes establish output
and correctness contracts only, not matched feature-policy comparisons or speed floors.

**DONE locally — preallocated metadata and snapshot-runner cleanup after `7d6b253`:**
equal-shaped binary output calls borrow validated shape/stride metadata without
duplicating kernel dispatch, alias snapshots or ordered locking. A dedicated core
integration test checks zero heap requests for warmed, uncontended, aligned f64 add
at 1/1K/100K elements, with a positive-tested allocator recorder. This is not a
universal no-allocation contract. The focused runner now forwards a single caller-
relative `--package-root` as an absolute argument; selection remains checkout-owned
and dry-run/list remain non-writing. The detailed local timing assessment and still-
OPEN performance/memory acceptance are recorded under R5.1-B3 below.
Cleanup verification passed 740 core unit + 21 integration tests with default
features and 737 + 21 without defaults; 68 files / 3,738 tests on each native and
forced-Wasm backend; 95 diagnostic + 44 comparison-harness tests; workspace and
allocation-diagnostic Clippy, formatting, API/declaration/isolation checks, public
typechecking, documentation claims and 408 local links. Fresh native and auto-
selected Wasm memory checks pass the unchanged alpha limits, not a protected
absolute-RSS budget. Generated binaries, snapshots and raw diagnostics remain ignored.

**DONE locally — preallocated layer/layout isolation after `9124523` (2026-09-06):**
the native add-layer runner selects preserved packages and allocation contracts,
uses canonical direct `addInto` with shared experimental/raw fixtures, poisons
outputs independently for correctness, and fingerprints root loader/manifest bytes.
Schema-2 metadata describes only selected work. The new `preallocated_layout`
core example covers six guarded virtual-address residue triplets, records relative
lock order, validates all live storage and emits bounded, counterbalanced raw timings.
Its six tests join the default/no-default example CI checks. These changes do not
modify product kernels or accept a speedup. Focused canonical pairs, corrected
layer pairs and three core-layout observations are preserved under ignored local
report names; the findings and remaining acceptance work are in R5.1-B3 below.
Cleanup verification passes 103 diagnostic and 44 comparison-tooling tests, all
15 core-example tests in each default/no-default configuration, example Clippy,
formatting, and 68 files / 3,738 tests on each native and forced-Wasm backend.
Documentation claims and 409 local links pass. Fresh real-package CLI smokes cover
all three allocation selections; these 17-element, 1 ms smokes prove correctness
and report contracts only. The Windows process-tree tests pass with the required
process-cleanup access. Generated artifacts and raw reports remain ignored.

**DONE locally — native retained collector and commit-prep after `db4fa49`:**
three sequential observations now bind the original reports to exact retained candidate
inputs, an owning clean checkout and parent-observed process receipts. Ambiguous CLI
arguments fail before artifact access; cancellation and cleanup failures cannot leave
owned success receipts. The R5.1-B2 entry below separates this source integration from
real retained-archive execution and external acceptance. Cleanup verification passes
131 diagnostic tests (including 27 collector cases), 44 comparison-tooling tests and
39 focused candidate-record/retained-runner tests. Both complete backend suites passed
68 files / 3,759 tests during this implementation pass; final documentation claims,
411 local links and diff checks pass. No product kernel changed. The ten additional
preserved core reports and unresolved 100K loss are recorded under R5.1-B3.

**DONE locally — setup-history diagnosis and retained integration after `43564c2`:**
the new untimed preparation and relative data-placement fields separate benchmark
history without changing kernels. Fourteen fixed-CPU observations preserve the
size-order warning and show that low within-run MAD does not guarantee repeatability.
Actual archive/candidate/alpha validation, offline installation and process receipts
now compose in four integration tests; synthetic native bytes/positive measurement
rows remain explicitly non-acceptance fixtures. At that checkpoint, 135 diagnostic
tests passed, as did all 20 Rust diagnostic-example tests with and without default features,
both example Clippy configurations, formatting, documentation claims and 411 local
links. The release diagnostic build and every numerical observation completed
successfully; product kernels and release/host acceptance state remain unchanged.

**DONE locally — bounded block16 experiment and cleanup (not accepted):**
22 complete matched fixed-CPU reports expose isolated shifted gains and aligned losses;
the unconditional experiment is rejected. The conditional follow-up has focused
correctness coverage but no timing evidence and is preserved as local source only.
The production Add kernel is restored byte-for-byte. Expanded 9/17/33 special-value
and alias tests remain; R5.1-B3 retains the measured failures and the conditional
experiment as OPEN work, not a completed optimization.
The final integration audit also fixed teardown's dangling-lock gap with `lstat` and
a fifth test. Final cleanup verification passes 136 diagnostic tests (Windows tree
cleanup requires process-cleanup permission), 44 comparison-tooling tests, complete
core tests and all 20 examples in both feature configurations, required workspace and
focused example/placement Clippy, formatting, and 68 files / 3,759 tests on each native
and forced-Wasm backend. Documentation claims (35 markers) and all 411 local links pass.
CI now includes placement-test Clippy alongside the allocation
diagnostic target. Broad all-test Clippy still reports pre-existing warnings in
untouched tests; that separate cleanup is not claimed DONE or hidden by lint allowances.

### Release completion order and parallel product work

The [active product milestone](#active-product-milestone--reliable-windows-first-developer-preview)
sets the current product-work priority; the A0–A5 readiness and candidate gates
remain separate release requirements. The
[local performance queue](#local-performance-execution-plan--reliability-and-speed-quickly-2026-09-07)
still owns Q1/Q2 dispositions and subsequent measured optimization. The sequence below
summarizes external release dependencies; A1/A2 and source freeze precede hosted execution,
without requiring external approval before investigating current performance defects.

1. **After A3: R2.2 hosted archive bundle.** The completed candidate lifecycle closure
   collects four retained alpha reports, seals schema-2 evidence, revalidates it at every
   promotion boundary, and supports alpha.N without widening alpha.1 bootstrap authority.
   Freeze this source and do not substitute a checkout benchmark or rebuilt archive for its
   retained evidence.
2. Review the candidate and freeze its full SHA. Run R1 with R2.2/R2.3 to produce and validate
   one root plus seven platform archives.
   If the hosted environment is unavailable, complete the source work and record the exact
   external prerequisite; do not substitute endless R3 cleanup for candidate execution.
3. Give the retained bundle to the two R6.1 canaries and collect their manifest-bound reports.
   R2.4 promotion follows their success. A changed candidate input requires a new SHA, new
   archives and repeated evidence; preserve superseded evidence with its original identity.
4. Tag and promote the approved bundle through `publish-candidate.yml`, verify public installs,
   then activate public-install documentation and complete the seven-day alpha validation.
   Documentation activation after verified publication does not rewrite the published artifact
   or retroactively invalidate its record; it belongs to a later source commit.
5. **Performance track — execute Q1/Q2 first:** focused local tooling and strict checkout diagnostic evaluation are
   implemented. Use `bench:local -- --operation <family> --canaries` and the offline comparator
   for bounded before/after investigations. Separate native comparison/memory offline evidence evaluation,
   native comparison/memory collector source integration and matched JS/core lifetime and narrow
   preallocated Add layout probes are implemented.
   Under R5.1-B3, the shifted-loop follow-up is rejected and fixed-cardinality/cold
   pool diagnostics and matched native canary/memory capture are complete locally.
   The host was busy and the canaries unstable: next establish quiet-host conditions
   and repeat matched evidence before deciding the quantized pool trade-off. Keep unresolved
   Add layout/addon warnings open. Protected memory collection and explicit combined-scope
   offline enforcement are implemented under B3 item 1. Protected per-flavor collection,
   JSON-only output and explicit required-backend offline composition are DONE locally
   under B3 item 2. B3 item 3's wider matched stride/layout/matmul and bounded creation/view
   diagnostics are also DONE locally. Their presence does not resolve causal component costs:
   immediate evidence work starts with Q1's current-build sum A/A/history investigation,
   followed by Q2's quiet-host matched canary/memory packet detailed under B3. Trusted
   host/review enforcement and accepted baselines remain unfinished. Allocating add at 100K
   remains a profiling priority after those reliability warnings are resolved.
   R5.1-B4 accepts protected evidence on that host. R5.2 protected performance/release acceptance
   requires those baselines; local fixes and diagnostic candidate evaluation may proceed earlier.
   Controlled competitive ratios and beta
   floors are not prerequisites for a narrow alpha without performance claims, but the alpha
   observation/health checks in R2.1-B remain required.
6. Use the alpha releases and adoption/soak evidence in R6.2 to choose beta scope. Complete the
   outcome-based R3, R5 and R6.3 gates before beta approval. Deferred experimental breadth does
   not become mandatory merely because it appears in the historical audit.

### R1 — Prove one clean hosted candidate (P0; Phases 1, 2, and 4)

**Status: OPEN.** This is evidence work, not a reason to rewrite already-passing code. Start
from a clean, reviewed commit, record its full SHA, and invalidate the evidence if any source,
lockfile, generated contract, or release input changes.

1. Finish and review every required workflow change before freezing the candidate, then run the
   exact SHA through the existing cross-platform matrix:
   [`ci.yml`](.github/workflows/ci.yml) must cover its Node 22/24 native matrix, fixture
   freshness, supported-root API/declaration checks, native tests, forced-Wasm tests, examples,
   package checks, documentation links, and production audits.
2. **DONE locally — workflow implementation; OPEN — execution:** Trigger the non-publishing `rehearsal` path in
   [`.github/workflows/release.yml`](.github/workflows/release.yml) against that exact ref. It
   composes the CI/safety/package matrix and produces the retained-artifact evidence without
   reaching npm. The reusable safety workflow now accepts `fuzz_campaign: smoke|extended`, and
   the release rehearsal passes `extended` for the 900-second campaign; a moving branch name or a
   local output directory is still not candidate evidence. **OPEN:** the exact immutable-SHA run.
3. Run [`safety.yml`](.github/workflows/safety.yml) on the same SHA. Retain the Miri result,
   the full scalar `ndarx-core --no-default-features` ASan/UB-check result, and a clean bounded
   campaign for every target in [`fuzz/fuzz_targets/`](fuzz/fuzz_targets/). **DONE locally:** the
   reusable workflow accepts `smoke|extended` and the release rehearsal selects the 900-second
   `extended` campaign for all three targets. **OPEN:** retain a successful exact-SHA run. If a
   detector fails, fix the owning core/fuzz target and add a minimized deterministic regression
   before rerunning a new candidate; do not waive it as runner noise.
4. Preserve the exact toolchain and dependency inputs used by those jobs:
   [`rust-toolchain.toml`](rust-toolchain.toml), [`Cargo.lock`](Cargo.lock),
   [`package-lock.json`](package-lock.json), [`requirements-fixtures-ci.txt`](requirements-fixtures-ci.txt),
   and the pinned action/container references in the workflows. Candidate audit proof comes from
   the CI audit job; keep [`.github/workflows/dependency-audit.yml`](.github/workflows/dependency-audit.yml)
   for scheduled advisory surveillance. A required matrix or audit gap belongs in the relevant
   workflow, not in an ad-hoc release shell command.
5. Put the full SHA, workflow URLs, tool versions, audit reports, fuzz duration/corpus revision,
   and any reviewed informational warning in the candidate record referenced by
   [`docs/alpha-release-checklist.md`](docs/alpha-release-checklist.md). Keep the operational
   policy synchronized with [`docs/testing.md`](docs/testing.md),
   [`docs/development.md`](docs/development.md), and [`ROADMAP.md`](ROADMAP.md).

**Done when:** all CI and safety jobs are green on the frozen `0.1.0-alpha.1` candidate SHA; npm
and RustSec audits have no unreviewed high-severity/security finding; the policy tests still
prove that `0.0.1` and invalid channels cannot publish; and the candidate record binds the SHA,
workflow run IDs, tool versions, detector/audit results, and retained manifest digest. Only then
may the corresponding Phase 1/2/4 hosted evidence be marked `DONE`.

### R2 — Produce exact release archives and exercise release authority (P0; Phases 3 and 6)

**Status: PARTIAL.** R2.1-A/B/C are implemented locally. R2.2/R2.3 and R1 produce the frozen
candidate for canaries; R2.4 promotes that same bundle only after canary completion. Actual
release execution remains OPEN.

#### R2.1 — Complete and freeze the candidate source

The `alpha.1` package/Cargo/platform versions, dated changelog, limitations, candidate record,
and initial promotion workflow are **DONE locally** in `4109848`. Review the final source after
R2.1-B/C, then freeze the new full SHA; version synchronization does not have to be reimplemented.

#### R2.1-A — Candidate-evidence chain and promotion firewall (source implementation DONE; hosted evidence OPEN)

**Completed purpose.** This packet converted the rehearsal into one immutable candidate bundle
that protected promotion consumes without rebuilding. `release.yml` now only rehearses;
`publish-candidate.yml` owns publication. The detailed implementation history below remains the
acceptance record for the initial `alpha.1` path, not a fresh task list.

**Completion status.** The source-owned producer, candidate-record contract, promotion firewall,
policy tests, alpha-version synchronization, and developer documentation are **DONE locally**.
The retained seven-platform candidate artifact, its hosted rehearsal, protected-environment
approval, real publication, public verification, canaries, and soak observations remain **OPEN**
external evidence. This status does not claim that `ndarx@next` has been published.

**Outcome contract.** One reviewed source commit at `0.1.0-alpha.1` produces exactly one
30-day retained candidate artifact containing a versioned record plus the unchanged root and
seven platform archives. The record binds the repository, full candidate SHA, package version,
release-workflow run ID and attempt, reviewed toolchain inputs, every required job's successful
result and URL, manifest SHA-256, archive identities, and the root archive's clean JavaScript
build identity. A separate manually dispatched, protected workflow may publish only that artifact
after an exact tag/SHA/digest/age match; it has no source-build, assembly, pack, or current-run
fallback path. A reproducible rebuild is deliberately rejected as a different candidate.

**Not in this packet.** Do not publish to npm, create/tag a GitHub release, configure the
protected `npm-publication` environment or npm trusted publishers, contact canaries, activate
public-install wording, generate controlled-host performance baselines, or mark any external
R1/R2/R5.1-B/R6 evidence complete. Those require the named authority or observed external state
after this source-owned packet is reviewed and committed.

**Implementation map.**

| Boundary | Primary files | Required result |
|---|---|---|
| Candidate-record contract | New `scripts/candidate-record.mjs`; extend `scripts/npm-archive.mjs` only with a bounded root-archive metadata reader; reuse `scripts/release-archives.mjs` | Parse/create/verify schema v1 with no unchecked paths, no abbreviated SHA, no ambiguous package set, and no identity detached from the retained root archive. |
| Non-publishing evidence producer | `.github/workflows/release.yml` | Manual rehearsal only; after every quality, safety, archive, native, Wasm, Linux-runtime, and temporary-registry job succeeds, produce `candidate-evidence` containing `candidate-record.json` and `release-packages/`, each retained for 30 days. |
| Promotion consumer | New `.github/workflows/publish-candidate.yml`; `scripts/publish-release.mjs`; `scripts/verify-published-release.mjs` | Manual dispatch with candidate run ID, run attempt, tag, and manifest digest; download/revalidate the named prior-run artifact, publish platform-first/root-last, then run the current public-install and GitHub-prerelease sequence without compiling or repacking. |
| Version and user-facing candidate source | `package.json`, `package-lock.json`, `Cargo.toml`, `crates/core/Cargo.toml`, `crates/wasm/Cargo.toml`, generated `npm/*/package.json`, `CHANGELOG.md`, `README.md`, `PRODUCT.md`, `ROADMAP.md`, `docs/alpha-limitations.md`, `docs/alpha-release-checklist.md`, `docs/releasing.md`, `docs/development.md`, `docs/runtime-support.md` | Move every source-controlled version owner to `0.1.0-alpha.1`, add a dated factual changelog section and limitations link, keep every external checklist item unchecked, and keep `npm install ndarx@next` labelled inactive until post-publication verification. |
| Validation and policy tests | New `tests/spec/candidate-record.test.ts` and `tests/spec/release-workflow-policy.test.ts`; extend `tests/spec/release-policy.test.ts`, `tests/spec/temporary-registry-rehearsal.test.ts`, `tests/spec/runtime-support.test.ts`, and `scripts/validate-runtime-support.mjs` | Prove the record and workflow policies fail closed, and move the public runtime-matrix owner from the rehearsal workflow to the promotion workflow without weakening the exact tuple validation. |

**Detailed implementation order.**

1. Define `CANDIDATE_RECORD_SCHEMA = 1` in `scripts/candidate-record.mjs` with a library API and
   CLI subcommands for `create` and `verify`. Require canonical lower-case 40-character Git SHAs,
   a repository `owner/name`, positive safe run/attempt numbers, the exact `release.yml` workflow
   identity, a 30-day `createdAt`/`expiresAt` window, exact `0.1.0-alpha.1` package identity,
   sorted unique eight-archive entries, lowercase SHA-256 values, and an explicit required-job
   list. Treat unknown fields, duplicate job names, missing URLs, non-success conclusions, future
   timestamps, expired evidence, and cross-repository/run references as errors.
2. Make record creation call `loadReleaseArchives` rather than duplicate archive checks. Extend
   the bounded npm-archive reader only enough to read
   `dist/release-metadata/build-identity.json` from the retained root tarball; verify schema,
   complete clean source revision, and all recorded JavaScript closures before recording that its
   source revision equals the candidate SHA. Never extract an archive to the checkout or trust a
   caller-supplied sidecar path.
3. Create fixture-backed `candidate-record` tests before wiring CI. Cover the valid exact record;
   changed root/platform archive bytes; manifest/package/version mismatch; missing/extra archive;
   stale/invalid root build identity; dirty/null identity; abbreviated SHA; duplicate/failed/missing
   required job; wrong repository/workflow/run/attempt; stale/future record; traversal or link
   attempts; and a record whose valid JSON names a different retained artifact. Reuse the existing
   release-archive fixtures instead of manufacturing a second tar parser.
4. Refactor `release.yml` into a non-publishing rehearsal. Remove `push`/tag invocation and all
   npm-publication, public-registry verification, and GitHub-release jobs. Keep its existing
   quality/safety/native/Wasm/temporary-registry matrix unchanged, add explicit `retention-days: 30`
   to the retained release artifact, and add a final `candidate-evidence` job that needs every
   required aggregate job. Grant that job only the read permission required to retrieve the current
   run's completed-job metadata, serialize the exact successful job URLs/results into the record,
   download only the current-attempt `release-packages-<run-id>-<run-attempt>` artifact, verify it,
   and upload one `candidate-evidence-<run-id>-<run-attempt>` artifact containing both record and
   unchanged archive tree. Give every intermediate native/Wasm/release artifact the same
   run/attempt suffix so a retry fails instead of selecting prior-attempt bytes.
5. Add `publish-candidate.yml` as the sole promotion authority. It accepts only `candidate_run_id`,
   `candidate_run_attempt`, `tag`, and `manifest_sha256`; validates each before the protected
   environment is entered; checks out the exact tag with full history; proves the tag commit and
   package version equal the record; reads GitHub's run metadata to prove that the cited run is the
   completed manual `release.yml` rehearsal at that SHA and attempt; downloads the attempt-qualified
   `candidate-evidence` from that specified repository run; and invokes `candidate-record verify`
   with all dispatch expectations. The promotion job
   must not contain `napi`, `cargo build`, `wasm-pack`, `tsc`, `package:assemble-native`,
   `release:pack`, `npm pack`, or a fallback to artifacts from its own run.
6. Move the existing publish, credential-free native/Wasm/Linux registry verification, and GitHub
   prerelease steps from `release.yml` into the new promotion workflow. Preserve their Node 22/24
   and platform matrices, timeout limits, credential stripping, runtime-floor assertions, and
   platform-first/root-last release order. Update `scripts/validate-runtime-support.mjs` and its
   tests to validate post-publication jobs in `publish-candidate.yml`, while rehearsal checks stay
   attached to `release.yml`.
7. Synchronize `0.1.0-alpha.1` only after the producer/consumer contract and its tests pass:
   update the root npm/Cargo manifests and lockfile, the core/Wasm Cargo manifests, and regenerate
   platform manifests through `npm run package:sync-platforms`. Add the dated alpha section to
   `CHANGELOG.md`, make source-controlled checklist/version wording factual, and update every
   marked current-document value until `npm run docs:claims` passes. Do not tick hosted, canary,
   registry, publication, or soak checkboxes merely because the source change exists.
8. Add workflow-policy tests that inspect both workflow scopes rather than relying on comments:
   rehearsal must be dispatch-only and incapable of publishing; promotion must be dispatch-only,
   protected, exact-artifact-only, and build-free; every required prerequisite must be recorded;
   artifact retention must be 30 days; and tag/SHA/run/attempt/digest mismatches must stop before
   npm receives credentials. Update release documentation to describe the two workflows and the
   one-way artifact handoff, replacing the current single-distribution-path wording.

**Source-implementation evidence (DONE).** The record/workflow-policy tests, full native and
forced-Wasm suites, `cargo test --locked -p ndarx-core`,
`cargo clippy --locked --workspace -- -D warnings`, all three Wasm builds, `npm run build:rs`,
`npm run build:ts`, `npm run api:check`, `npm run typecheck:public`, `npm run adapter:check`,
`npm run runtime:check`, local package verification, `npm run docs:api -- --check`,
`npm run docs:claims`, local-link validation, and `git diff --check` have passed for this packet.

**Hosted-evidence gate (OPEN).** `npm run package:verify:release`, packed native/Wasm smokes
against the retained seven-platform candidate, and
`npm run registry:rehearse -- --release-directory release-packages` require the first hosted
`release-packages` artifact; they must run before promotion. The hosted rehearsal, protected
promotion, canaries, real npm verification, and soak remain later R1/R2.2-R2.4/R6 evidence and
are not implied by the source implementation.

#### R2.1-B — Retain the required alpha observations with the candidate (DONE locally; hosted evidence OPEN)

**Completed packet:** [`docs/alpha-candidate-lifecycle-plan.md`](docs/alpha-candidate-lifecycle-plan.md)
records the implemented four-report profile, bounded retained collection, portable schema-2
record binding, promotion revalidation and follow-up-alpha policy. A first hosted collection is
still required external evidence; no local report is presented as a candidate.

**Completed behavior.** The rehearsal job downloads only its own retained archive attempt,
collects fixed/inherited full comparisons, four native/Wasm pairs and native memory, and uploads
diagnostics. Candidate creation and all three promotion checkpoints rehash/revalidate the
complete bundle against the archive/source/closure/run context. The collector validates each
completed report before starting the next workload, including timestamps, closure, archive
identity, exact fixed-thread proof, Wasm pair order, and installed-package root; it then
revalidates the retained archives before sealing the manifest.

**DONE locally — collector argument hardening:** all six `release:observe` options
reject duplicate flags before archive access, including identical and conflicting
values in either argument order. `tests/spec/candidate-observations.test.ts` covers
the valid tuple and all 24 duplicate cases. This repairs the existing alpha collector;
it does not complete R5.1-B2's protected evidence collector or hosted acceptance.

**DONE locally — adjacent candidate-record parser hardening:** `create` and `verify`
now check normalized option ownership before accepting any duplicate. All nine options
per command cover same/conflicting values in both orders (72 rejection cases), plus
valid tuples and bounded real-CLI checks before file reads. Exhaustive cases run
in-process instead of launching 72 Node children.

The shared async command runner now stops the owned process tree before consumer cleanup
on timeout/cancellation; real Windows child/grandchild tests pass, and unconfirmed cleanup
preserves the consumer. Actual POSIX execution remains part of hosted validation. The
Wasm producer's sorted row order is accepted while exact inventory and full/default
report/worker policy remain mandatory; fixture rows now use the actual producer summarizer.

1. **DONE:** Added one bounded report job after `assemble-packages` in
   [`.github/workflows/release.yml`](.github/workflows/release.yml). Download only that run and
   attempt's archives; use `scripts/benchmark-retained-package.mjs` to collect the full canonical
   comparison under fixed-one-thread and inherited-thread policies, the existing native/Wasm
   report, and the alpha memory contract. Install pinned Python/isolated JS dependencies using
   the existing setup commands. Record the actual target, backend/flavor and host; define the
   representative alpha observation profile explicitly, without implying beta's all-flavor gate.
   Before wiring the job, add atomic `--json <path>` output to `benchmarks/memory-check.mjs`
   using `benchmarks/comparison-output.mjs`'s attempt lifecycle. Its current stdout mixes JSON
   with prose and is not a report-file interface. Record suite, timestamp, environment, lifecycle,
   provenance and explicit health outcome; keep existing alpha limits. A failed/interrupted check
   must not leave a successful report. This is the shared producer prerequisite for R5.1-B3,
   not a requirement to implement beta memory-budget comparison before alpha.
2. **DONE:** Extended `scripts/candidate-record.mjs` and the final candidate job to bind every required
   report's relative path, schema, SHA-256, suite/policy, candidate source and archive-manifest
   identity. Validate report contents with the owning schema/provenance helpers; a file existing
   or a successful producer exit alone is insufficient. Include the unchanged reports in the
   attempt-qualified 30-day candidate artifact and preserve failed-run diagnostics separately.
   Reuse `benchmarks/comparison-schema.mjs` for comparisons and add a focused
   `scripts/candidate-observations.mjs` for the Wasm/memory report envelopes. Recompute
   eligibility rather than trusting serialized eligibility booleans.
   The installed-package runner's archive provenance record is distinct from the final promotion
   candidate record: collect reports from assembled archives first, then seal the candidate;
   do not introduce a candidate-record/report dependency cycle.
3. **DONE:** Candidate creation fails on absent, failed, truncated, stale or mismatched reports, wrong
   source/archive identities, missing canonical cases, wrong values, or alpha memory-limit
   failures. Hosted timing ratios and variability are review observations; neither a NumPy floor
   nor the controlled-host 5%/10% beta policy gates this alpha job. This defines what "report-only"
   means while still enforcing successful collection and the alpha health contract.
4. **DONE:** Extended `tests/spec/candidate-record.test.ts`, `tests/spec/release-workflow-policy.test.ts`,
   `tests/spec/retained-benchmark-provenance.test.ts`, and
   `tests/spec/candidate-observations.test.ts`. They cover the report/profile contract,
   artifact retry identity, unchanged archive bytes, report-job dependency ordering, atomic
   memory failure recovery, and a successful fixture-backed candidate. Update `docs/releasing.md`,
   `docs/alpha-release-checklist.md`, `docs/benchmarking.md`, and `docs/development.md` together.
   Add `benchmarks/memory-check.test.mjs` to `bench:comparisons:test`; include atomic
   memory failure recovery, real CLI option acceptance, and pure validator tests for wrong
   schema, forged health/provenance, invalid metrics and changed report bytes.

**Done when:** local contract tests prove that candidate creation requires the declared reports
from its exact archive set and the hosted rehearsal later retains a valid complete set. Mark the
source portion DONE independently of the hosted observation; no controlled host is needed to
implement this packet. A schema change must reject or explicitly version older records rather
than silently adding evidence to an existing immutable candidate.

#### R2.1-C — Make retained promotion usable for follow-up alphas (DONE locally; hosted evidence OPEN)

**Completed behavior.** Candidate version validation derives the archive version and accepts
only shared recovery `0.1.0-alpha.N`; alpha.1 remains bootstrap-only and later alphas remain
OIDC-only. Schema-1 records are rejected with a fresh-rehearsal message rather than migrated.

1. **DONE:** Made the record's allowed version use the shared recovery-channel policy in
   `scripts/release-policy.mjs`. Derive its exact version from validated archives and bind it to
   the tag and source-controlled versions during verification. Accept `0.1.0-alpha.N` as allowed
   by policy, while keeping bootstrap authority exclusive to `alpha.1` and OIDC mandatory later.
2. **DONE:** Updated `tests/spec/candidate-record.test.ts`, `tests/spec/release-policy.test.ts` and
   `tests/spec/release-workflow-policy.test.ts` with valid `alpha.1`/`alpha.2`/later-alpha records,
   version/tag/archive mismatch, unsupported beta/stable versions, and token rejection after
   bootstrap. Reuse real archive fixtures and test create-to-verify behavior, not only regexes.
3. **DONE:** Checked `.github/workflows/publish-candidate.yml`, `scripts/check-release-channel.mjs`, and
   `scripts/verify-published-release.mjs` for consistent version/authority handling. Keep every
   tag/SHA/run/attempt/digest/expiry check. Update the release docs with this prerequisite for
   R6.2; enabling beta remains a later, separate contract change under R6.3.

**Done when:** the same retained-candidate workflow accepts a fixture-backed follow-up alpha
with OIDC-only authority, and the initial bootstrap and invalid-channel tests remain green.

#### R2.2 — Produce the hosted archive bundle (OPEN; after R2.1 source freeze)

Build the native, scalar-Wasm, SIMD-Wasm, relaxed-SIMD-Wasm, TypeScript, loader, root archive,
   and all seven platform archives once from that SHA through the hosted matrix. The
   orchestration/validation owners are
   [`scripts/assemble-native-packages.mjs`](scripts/assemble-native-packages.mjs),
   [`scripts/build-wasm.mjs`](scripts/build-wasm.mjs),
   [`scripts/generate-native-loader.mjs`](scripts/generate-native-loader.mjs),
   [`scripts/verify-package-layout.mjs`](scripts/verify-package-layout.mjs), and
   [`scripts/pack-release.mjs`](scripts/pack-release.mjs). Retain `release-packages/manifest.json`
   and the archive hashes; never rebuild after a canary has started. **DONE in R2.1-A source:**
   [`release.yml`](.github/workflows/release.yml) retains the rehearsal package artifact for 30
   days and emits a final `candidate-evidence` artifact after every required rehearsal job.
   [`scripts/candidate-record.mjs`](scripts/candidate-record.mjs) binds the candidate SHA,
   release workflow/run/attempt, manifest SHA-256, archive identities, required job results/URLs,
   reviewed toolchain inputs, and root-archive build identity; fail-closed record tests cover the
   retained-artifact contract. Producing the first hosted artifact is still open.
#### R2.3 — Validate the exact bundle (OPEN; after R2.2)

Run the exact-archive matrix: package-platform validation,
   [`scripts/smoke-packed-native.mjs`](scripts/smoke-packed-native.mjs),
   [`scripts/smoke-packed-wasm.mjs`](scripts/smoke-packed-wasm.mjs), and the temporary-registry
   rehearsal in [`scripts/rehearse-temporary-registry.mjs`](scripts/rehearse-temporary-registry.mjs).
   Exercise CommonJS, ESM named imports, strict declarations, natural native selection,
   forced-Wasm selection, missing optionals, every declared OS/CPU/libc class, and Node 22/24.
Retain the R2.1-B observations and validate the candidate record. Source-tree suites complement
the archive consumers; both have to refer to the same frozen SHA. This is the input to R6.1
canaries, before any publication.

#### R2.4 — Approve and promote the canary-tested bundle (OPEN; after R2.3 and R6.1 canaries)

Keep authority checks in [`scripts/release-policy.mjs`](scripts/release-policy.mjs),
   [`scripts/release-archives.mjs`](scripts/release-archives.mjs),
   [`scripts/publish-release.mjs`](scripts/publish-release.mjs),
   [`scripts/verify-published-release.mjs`](scripts/verify-published-release.mjs), and
   [`.github/workflows/publish-candidate.yml`](.github/workflows/publish-candidate.yml). Configure the protected
   GitHub `npm-publication` environment, npm package ownership, bootstrap credential, and later
   trusted publishers outside the repository; document the resulting authority and any
   provenance limitation in [`docs/releasing.md`](docs/releasing.md) and the release checklist.
   The protected approval must display and bind the same manifest digest recorded by the canaries;
   a deterministic rebuild is still a different artifact and must be rejected.
   **DONE locally for alpha.1:** publication is in `.github/workflows/publish-candidate.yml`, manually
   dispatched with the approved rehearsal run ID, attempt, tag, and manifest digest. It checks out the
   tag, proves the tag commit equals the candidate record SHA, downloads the named artifact from
   that run, revalidates the record/manifest/archives, and calls the existing retained publisher.
   The workflow contains no native/Wasm/TypeScript build, assembly, `npm pack`, or fallback-to-current-run
   path; `release.yml` has no publication trigger. Record and workflow-policy tests cover the
   initial firewall. Before approval, reviewers must attach both independent canary reports and
   confirm the same manifest digest: the current record does not mechanically verify canary
   completion. Plan for approval inside the 30-day evidence window. If evidence expires, preserve
   it and produce/review a new bundle; never change old timestamps to extend its life.

**Done when:** one candidate record and manifest describe the bytes that passed the hosted matrix,
temporary-registry rehearsal, and two R6.1 retained-archive canaries; the protected workflow can
publish only those bytes without rebuilding; and post-publication verification can install
root-only packages without credentials. Do not call the tarball/publishing phase complete merely
because a local `npm pack` succeeds.

### R3 — Finish the supported ownership seams without broad rewrites (P1; Phase 5)

**Status: PARTIAL.** The supported root is already isolated. Preserve that result while making
the remaining duplication explicit. Architectural cleanup may run in small independent changes;
it must not delay R1/R2 or change the supported contract accidentally.

#### R3.1 — Centralize supported promotion and dispatch

**Status: PARTIAL.** The experimental promotion matrix extraction is **DONE locally**. The
operation-by-operation supported dispatch inventory and removal of proven duplicate route rules
remain bounded cleanup work; they are not an alpha release blocker unless an audit finds a
contract ambiguity.

1. Inventory one supported operation at a time across
   [`js/stable-api.ts`](js/stable-api.ts), [`js/ufunc.ts`](js/ufunc.ts),
   [`js/dtypes.ts`](js/dtypes.ts), [`js/dispatch-policy.ts`](js/dispatch-policy.ts), and
   [`js/loader.ts`](js/loader.ts). Match that inventory against the core semantic owner
   (normally [`crates/core/src/dtype.rs`](crates/core/src/dtype.rs),
   [`crates/core/src/ufunc.rs`](crates/core/src/ufunc.rs), or the operation module) and the thin
   adapters ([`src/lib.rs`](src/lib.rs) and [`crates/wasm/src/lib.rs`](crates/wasm/src/lib.rs)).
2. Keep root validation, argument snapshots, public type narrowing, and error normalization in
   `stable-api.ts` / [`js/errors.ts`](js/errors.ts). `crates/core/src/dtype.rs` is already the
   authoritative NEP-50 promotion/weak-scalar owner; retain it as the sole semantic matrix.
   **DONE locally:** the complete experimental 14×14 promotion registry now lives in the
   experimental-only [`js/experimental-dtype-policy.ts`](js/experimental-dtype-policy.ts),
   while `js/p2-core.ts` retains only a thin `promote_types` compatibility delegate and the
   supported root does not initialize the matrix. Native and forced-Wasm CI both run the
   root-first/experimental-first isolation probe; focused tests cover every matrix cell and the
   unknown-label errors. Keep Lite conversion to the active backend separate from dtype
   promotion, and route any future Lite selection only through `dispatch-policy.ts`.
3. Do not create a third hand-maintained registry: root membership remains in
   [`docs/public-api-contract.json`](docs/public-api-contract.json) and operation scope/evidence
   remains in [`docs/tier1-compatibility.json`](docs/tier1-compatibility.json). Delete a duplicate
   supported-route rule only after the root/native/forced-Wasm tests prove it unused. Experimental
   JavaScript fallbacks may remain experimental, but must not become an implicit root fallback.
   Update [`docs/architecture.md`](docs/architecture.md) whenever the semantic owner moves.

**Required evidence:** add characterization cases before each move in
[`tests/spec/alpha-public-api.test.ts`](tests/spec/alpha-public-api.test.ts),
[`tests/spec/numeric-contract.test.ts`](tests/spec/numeric-contract.test.ts),
[`tests/spec/alpha-direct-evidence.test.ts`](tests/spec/alpha-direct-evidence.test.ts), and
[`tests/types/`](tests/types/); run the public API/isolation checks and
[`scripts/check-alpha-backend-parity.mjs`](scripts/check-alpha-backend-parity.mjs). A supported
operation is complete only when it has one documented semantic owner and identical contracted
native/Wasm dtype, shape, values, aliasing/mutability, and error-code behavior. **DONE locally:**
[`tests/spec/dtype-promotion.test.ts`](tests/spec/dtype-promotion.test.ts) covers the complete
experimental 14x14 promotion matrix and scalar boundaries. Reuse that evidence; future moves
must extend it only for newly affected behavior.

#### R3.2 — Make adapter differences intentional and testable

**Status: DONE locally for the accepted contract and writer waves.** Items 1–3 and the binary-writer, in-place arithmetic, and unary `*Into` waves
in item 4 are **DONE locally**. The final reassessment, cross-layer validation, and documentation
sync for those waves are also **DONE locally**. Remaining optional raw methods are **DEFERRED**
until a supported workload requires them; matching raw export counts is not a completion target.

1. **DONE locally:** Keep the generated alpha capability boundary as the source of truth for root behavior:
   [`scripts/alpha-backend-snapshot.mjs`](scripts/alpha-backend-snapshot.mjs),
   [`scripts/check-alpha-backend-parity.mjs`](scripts/check-alpha-backend-parity.mjs), and the
   public contract tests must fail if a contracted root method is missing or behaves differently
   under forced Wasm. Extract the shared fixture operation/serialization path into a pure new
   `tests/crossval/alpha-fixture-runner.ts` so the Vitest oracle and process-isolated snapshot
   cannot drift in what they compare: dtype, shape, logical values/tolerance, read-only/view/alias
   behavior, normalized error code, facade invariants, and diagnostics. **DONE locally:** the
   injected-API runner now owns manifest selection (204 referenced fixture IDs at the September 12 audit),
   special-number serialization, NumPy/backend tolerance checks, exact metadata/facade checks,
   and the supplemental ownership, error, and diagnostics observations. The root-only Vitest
   suite and fresh native/Wasm processes both use that runner; the old nine-case snapshot copy is
   gone. The shared selector also rejects stale corpus counts and mismatched manifest fixture
   source/version metadata, so the parity boundary cannot silently move underneath the evidence.
2. **DONE locally:** Add `docs/adapter-capabilities.json` and
   `scripts/check-adapter-capabilities.mjs`. Load raw
   bindings in fresh native and forced-Wasm processes using the approach in
   [`scripts/check-entrypoint-isolation.mjs`](scripts/check-entrypoint-isolation.mjs), then
   classify every raw export/raw `NdArray` method as `required`, `optional-accelerator`, or
   `native-only-diagnostic`. Make CI run this checker after both artifacts build, and document the
   raw-versus-supported distinction in [`docs/architecture.md`](docs/architecture.md),
   [`docs/development.md`](docs/development.md), and [`docs/testing.md`](docs/testing.md). **DONE
   locally:** the checker validates the checked-in category descriptions, rejects stale or
   ambiguous names, and verifies that the snapshot process loads the direct raw surfaces.
3. **DONE locally:** Do **not** require raw export counts to match merely to make a count look tidy. The current
   September 12 capability check reports 130 native raw exports versus Wasm's 74; remaining native-only
   top-level `*Into`,
   in-place, paired-index, raw-view, arena, and `kernel*` paths need an explicit classification,
   not automatic promotion. `toF64View` must remain an internal observation (or return `null` on
   both tiers), never a live Rust-storage exposure. The checker fails on an unclassified
   discrepancy or a missing required capability; focused tests cover both fail-closed cases. **DONE
   locally:** required descriptor kinds must be callable/accessor-compatible and match across
   adapters; the raw prototype walk preserves property-key identity; and `toF64View` is probed on
   base and transposed arrays, including non-function properties, with non-null results rejected.
4. **DONE locally — binary-writer, in-place arithmetic, and unary `*Into` waves:** Promote optional raw writers only after
   the same thin core delegation exists in `src/lib.rs` and `crates/wasm/src/lib.rs`, the stable
   facade/type wiring and manifest records exist, and native/Wasm tests pass. `addInto`,
   `subtractInto`, `multiplyInto`, and `divideInto` now have Wasm delegations to the shared
   `binary_ufunc_into` owner; [`js/loader.ts`](js/loader.ts) retains typed capability checks and
   snapshot-safe fallback behavior. Existing aliases, broadcasts, views, dtype errors, and
   non-contiguous output coverage in [`tests/spec/ufuncs.test.ts`](tests/spec/ufuncs.test.ts)
   protects the shared semantics. The eight in-place arithmetic methods now have matching Wasm
   delegations to `binary_ufunc_inplace` and `binary_ufunc_scalar_inplace`, with broadcast,
   scalar, dtype-rejection, and no-mutation-on-error coverage in the same focused suite. The
   packed native/Wasm runtime smokes and declaration-consumer checks also exercise the promoted
   experimental methods after packaging. The focused unary coverage now checks both the raw
   adapter writers and the facade `out=` dispatch for all five operations. **DONE locally:** the
   binary-writer and in-place arithmetic waves are complete, including the five unary writers
   (`negativeInto`, `absInto`, `sqrtInto`, `expInto`, and `logInto`); the shared core now guards
   native SIMD/scalar `exp`/`log` semantics and uses a Wasm `libm` target-safe path instead of
   trapping or mis-handling transcendental edge values. Native `sumAllScalar`, `meanAllScalar`,
   `minAllScalar` and `maxAllScalar` accelerators plus the guarded loader/array-method fallbacks
   are also **DONE locally**; they are classified optional accelerators, not required matching
   Wasm exports. Further paired-index, Wasm raw scalar-reduction, arena and backend-control
   promotion stays deferred until a workload justifies it.

#### R3.3 — Split the long tail only after it is characterized

**Status: PARTIAL.** The lower-level internal seam and the characterized construction/grid,
indexing, ufunc, statistics, FFT, linalg, I/O, random, stacking/composition, and first miscellaneous iteration/runtime
domain-owner slices are **DONE locally**; the broader
`p2-core.ts` ownership split and remaining miscellaneous/long-tail domains stay OPEN.

1. First pin the current experimental behavior with focused tests in
   [`tests/spec/public-array-contract.test.ts`](tests/spec/public-array-contract.test.ts),
   [`tests/spec/experimental-entrypoint.test.ts`](tests/spec/experimental-entrypoint.test.ts),
   [`tests/spec/p2-completeness.test.ts`](tests/spec/p2-completeness.test.ts),
   [`tests/spec/numpy-compat-partials.test.ts`](tests/spec/numpy-compat-partials.test.ts),
   [`tests/spec/phase-b-parity.test.ts`](tests/spec/phase-b-parity.test.ts),
   [`tests/spec/phase-h-j-parity.test.ts`](tests/spec/phase-h-j-parity.test.ts), and the existing
   broad cross-validation suites. Add a regression before moving any discovered behavior. The
   original pre-extraction baseline recorded after the set-operation and indexing slices had
   `js/p2-core.ts` at about 7,500 lines while several `p2-*` files remained re-export veneers;
   subsequent domain moves must continue to reduce ownership rather than merely rename files.
 2. **DONE:** Add a lower-level internal seam (new `js/p2-internal.ts`, and `js/p2-types.ts` only if
   necessary). It owns experimental raw-array types, checked shape/axis helpers, `makeArray`,
   `asNdArray`, flat-data access, conversion to the active backend, and shared checked broadcast,
   integer, and dtype-casting helpers. Rename misleading
   `ensureNative` helpers to `toActiveBackend` so forced Wasm never appears to be native. This
   internal module imports low-level loader/core utilities plus the experimental dtype-policy
   table; it must not import a domain module.
   **DONE:** `js/p2-internal.ts` now owns those shared seams, including checked shape
   products and C-stride arithmetic, and shares checked nested-number normalization through the
   low-level `js/nested-array.ts` utility rather than importing the broad API; `p2-core.ts`
   consumes them through a compatibility import,
   and the focused experimental suites plus entrypoint isolation remain green without widening
   the supported root.
3. Turn the current veneer files into real domain owners, one namespace per change:
   [`js/p2-array.ts`](js/p2-array.ts) (construction/array helpers),
   [`js/p2-indexing.ts`](js/p2-indexing.ts), [`js/p2-ufunc.ts`](js/p2-ufunc.ts),
   [`js/p2-stats.ts`](js/p2-stats.ts), [`js/p2-linalg.ts`](js/p2-linalg.ts),
   [`js/p2-io.ts`](js/p2-io.ts), [`js/p2-fft.ts`](js/p2-fft.ts),
   [`js/p2-random.ts`](js/p2-random.ts), [`js/p2-setops.ts`](js/p2-setops.ts), and
   [`js/p2-misc.ts`](js/p2-misc.ts). Reduce [`js/p2-core.ts`](js/p2-core.ts) to a temporary
   compatibility/re-export layer, then remove it only after all experimental imports migrate.
   Preserve `p2-core.ts` as a deep-import compatibility barrel while it remains supported; move
   one domain with no semantic or performance change in the same commit.
   **DONE:** `js/p2-setops.ts` now owns the six membership and
   one-dimensional set operations; `p2-core.ts` only re-exports them for deep-import compatibility.
   **DONE:** `js/p2-indexing.ts` now owns axis transforms,
   broadcasting, copy/fill indexing, coordinate conversion, and index-selection helpers;
   `p2-core.ts` re-exports those functions for deep-import compatibility and may consume them from
   remaining domains, but does not implement them. Its coordinate helpers validate mode/order before
   optional kernel dispatch, so native and forced-Wasm calls reject malformed requests identically.
   The moved module depends on the low-level seam and loader kernels directly, with no domain cycle.
  **DONE (construction/grid slice):** `js/p2-array.ts` now owns array conversion and layout
  helpers, dimensionality promotion, spacing, index/grid creation, and Vandermonde construction.
  `p2-core.ts` only re-exports these functions for deep-import compatibility; the remaining
  array helpers stay deferred until their own coherent slice is characterized. Direct-domain
  execution, no-`p2-core` dependency, and barrel-identity checks run in native and forced-Wasm
  processes without widening the supported root.
  **DONE (elementwise/logical/bitwise ufunc slice):** `js/p2-ufunc.ts` now owns the characterized
  unary, binary, logical, comparison, and bitwise helpers. Its private broadcast-map helpers live
  in `js/p2-ufunc-internal.ts`; `p2-core.ts` re-exports the moved functions and shared
  `ComplexArray` type for deep-import compatibility. Direct-domain execution, no-`p2-core`
  dependency, and barrel-identity checks preserve the existing experimental namespace under
  native and forced-Wasm validation. The remaining sorting and miscellaneous helpers remain
  deferred until their own coherent slices are characterized.
  **DONE (statistics/reduction and sorting slice):** `js/p2-stats.ts` now owns unique,
  quantile/NaN-reduction, histogram, covariance/correlation, axis-reduction, counting,
  `sortComplex`, and the experimental flattened `partition`/`argpartition`/`lexsort` helpers.
  `p2-stats-internal.ts` keeps the private range helper used by still-unmoved compatibility code;
  `p2-core.ts` re-exports the moved statistics surface for deep-import compatibility. Direct-domain
  execution, no-`p2-core` dependency, private-helper isolation, and barrel-identity checks pass
  under native and forced-Wasm validation. Remaining miscellaneous helpers remain deferred
  until separately characterized. **Follow-up hardening:** a private shared pivot helper now
  rejects non-safe-integer `kth` values before partitioning, and partition/argpartition/lexsort
  reuse the domain's total numeric comparator so NaN and signed-zero ordering cannot drift from
  `sortComplex`.
  **DONE (FFT slice):** `js/p2-fft.ts` now owns one-dimensional, two-dimensional, N-dimensional,
  real/Hermitian, frequency, and shift helpers, including the JS fast paths and optional native
  kernels. `p2-core.ts` re-exports the moved surface for deep-import compatibility. Direct-domain
  execution, no-`p2-core` dependency, and barrel-identity checks pass under native and forced-Wasm
  validation; remaining miscellaneous helpers remain deferred.
  **DONE (random-generation slice):** `js/p2-random.ts` now owns the experimental `random`
  module and `Generator`/`default_rng` adapter, including seeded state, distribution fallbacks,
  optional native kernels, axis-aware sampling, and shared categorical/weighted-selection helpers
  used by both module-level and per-instance choice APIs. `p2-core.ts` only re-exports this
  surface for deep-import compatibility. Direct-domain execution, no-`p2-core` dependency, and
  barrel-identity checks pass under native and forced-Wasm validation; remaining miscellaneous helpers remain
  deferred.
  **DONE (linear-algebra/einsum slice):** `js/p2-linalg.ts` now owns the experimental LU/eigen,
  contraction, norm, matrix/tensor, `einsum`, and diagonal helpers, including their optional
  native kernels and JS fallbacks. `p2-core.ts` only re-exports this surface for deep-import
  compatibility; the extracted owner keeps dtype-result/casting helpers local, while the private
  `js/p2-linalg-internal.ts` seam preserves the deterministic eigenvalue fallback for polynomial
  roots without exporting a new experimental helper. Direct-domain, no-`p2-core` dependency,
  barrel-identity, native, forced-Wasm, and linalg/einsum parity checks pass; remaining miscellaneous helpers
  remain deferred.
  **DONE (I/O slice):** `js/p2-io.ts` now owns the experimental persistence, text/regex, iterator/
  function/string construction, archive, and intentional `memmap` stub helpers. `p2-core.ts` only
  re-exports this surface for deep-import compatibility; private JSON/gzip formats, checked staging,
  no-`p2-core` dependency, direct-domain behavior, barrel identity, and native/forced-Wasm checks
  are preserved. Remaining miscellaneous helpers stay deferred.
  **DONE (miscellaneous iteration/runtime slice):** `js/p2-misc.ts` now owns `FlatIter`/`flatiter`,
  `nditer`/`ndindex`/`ndenumerate`/`nested_iters`, broadcast shape and iterator helpers, `i0`,
  buffer-size controls, and `show_runtime`. `p2-core.ts` only re-exports this characterized
  surface; `p2-misc-internal.ts` keeps the shared scalar approximation private, while
  `p2-misc-compat.ts` re-exports the statistics-owned partition helpers and combines it with
  deferred datetime, polynomial, window, error-state, and testing helpers. Direct-domain, no-`p2-core`,
  barrel-identity, experimental-entrypoint, native, and forced-Wasm checks pass. Remaining
  miscellaneous and long-tail helpers stay OPEN for later characterization.
  **DONE (stacking/composition slice — 8 APIs):** `js/p2-stack.ts` now owns `block`, `dstack`,
  `columnStack`, `rowStack`, `vsplit`, `hsplit`, `dsplit`, and `unstack` as one coherent
  array-composition wave. It imports only `p2-internal.ts` for active-backend conversion, shape/
  axis normalization, and raw-array identification; `loader.ts` for concatenate/stack/split
  kernels; and `p2-indexing.ts` for the `unstack` fallback squeeze. It imports neither
  `p2-core.ts` nor `p2-misc-compat.ts`.
  `p2-core.ts` is a re-export-only compatibility barrel for all eight functions, and
  `p2-misc-compat.ts` forwards them directly from `p2-stack.ts`. The exact 76-member `p2Misc`
  namespace, root identities, and experimental-only status remain intact: no `p2Stack` namespace
  was added, and `append`/`insert`/`resize` plus supported `concatenate`/`stack` retain their
  existing ownership. The historical recursive `block` depth-to-axis rule, scalar/1-D/2-D stack
  normalization, rank guards, numeric versus explicit-index split paths, and the
  `indexAxis`/`take` plus `squeeze` `unstack` fallback are preserved.
  The three public split entrypoints now share one private dispatch helper, removing duplicated
  active-backend conversion without changing rank or split-index behavior.
  Direct-domain tests now cover nested assembly, normal and error paths, scalar/1-D/2-D stack
  preparation, both split forms, and both unstack paths; entrypoint and fresh ESM/CommonJS probes
  prove the compatibility identities. `npm run build:ts`, focused native and forced-Wasm tests,
  complete native and forced-Wasm suites (3,334 tests each), `api:check`, `typecheck:public`,
  `adapter:check`, documentation-link validation, and `git diff --check` all passed.
4. Update [`js/p2.ts`](js/p2.ts) and [`js/experimental.ts`](js/experimental.ts) for each move,
    then run [`scripts/check-entrypoint-isolation.mjs`](scripts/check-entrypoint-isolation.mjs) to
    prove a root import still does not load or patch the experimental graph. Keep every moved API
    explicitly experimental in [`docs/architecture.md`](docs/architecture.md) and
    [`docs/compatibility.md`](docs/compatibility.md).
    **DONE:** existing `p2.ts` and `experimental.ts` routing
    already reaches the compatibility re-exports and the `p2Setops` namespace, so no entrypoint
    source change was required; isolation and experimental-boundary checks passed.
    **DONE:** existing entrypoint routing continues through the
    compatibility barrel and `p2Indexing` namespace; native and forced-Wasm focused suites plus
    entrypoint isolation passed without widening the supported root.
    **DONE (construction/grid slice):** `p2.ts` now routes its `p2Array` namespace through the
    thin `p2-array-compat.ts` adapter. The adapter preserves deferred array helpers from the
    compatibility barrel while the moved construction/grid functions come directly from
    `p2-array.ts`; the direct-domain boundary and experimental-entrypoint tests confirm the
    moved functions remain experimental without reintroducing a domain-to-barrel dependency or
    dropping a historical `p2Array` member.
    **DONE (elementwise/logical/bitwise ufunc slice):** the existing `p2Ufunc` namespace already
    routes directly through `p2-ufunc.ts`; `p2-core.ts` remains its deep-import compatibility
    barrel. The direct-domain boundary and barrel-identity checks confirm that every moved ufunc
    remains experimental and no root entrypoint is widened.
    **DONE (statistics/reduction and sorting slice):** the existing `p2Stats` namespace now routes
    directly through `p2-stats.ts`, including the flattened partition/argpartition/lexsort
    identities; `p2-core.ts` remains the deep-import compatibility barrel. Boundary, identity,
    and entrypoint-isolation checks preserve the experimental-only status.
    **DONE (FFT slice):** the existing `p2Fft` namespace now routes directly through `p2-fft.ts`;
    `p2-core.ts` remains the deep-import compatibility barrel. Boundary, identity, and
    entrypoint-isolation checks preserve the experimental-only status.
    **DONE (linear-algebra/einsum slice):** the existing `p2Linalg` namespace routes directly
    through `p2-linalg.ts`; `p2-core.ts` remains its deep-import compatibility barrel. Boundary,
    identity, and native/forced-Wasm linalg checks preserve the experimental-only status.
    **DONE (I/O slice):** the existing `p2Io` namespace now routes directly through `p2-io.ts`;
    `p2-core.ts` remains its deep-import compatibility barrel. Boundary, identity, file-roundtrip,
    and native/forced-Wasm checks preserve the experimental-only status.
    **DONE (miscellaneous iteration/runtime slice):** `p2.ts` now routes `p2Misc` through the
    `p2-misc-compat.ts` adapter. The adapter exposes the extracted owner identities alongside
    statistics-owned partition helpers, stacking-owner composition helpers, and deferred
    miscellaneous names without reintroducing a
    domain-to-barrel dependency; boundary,
    identity, experimental-entrypoint, native, and forced-Wasm checks preserve the complete
    experimental namespace.
    **DONE (stacking/composition slice):** existing `p2.ts` and `experimental.ts` routing through
    `p2-misc-compat.ts` required no entrypoint source change. The adapter now forwards the eight
    composition functions directly from `p2-stack.ts`; boundary, identity, generated-package,
    native, forced-Wasm, and entrypoint-isolation checks preserve the experimental-only status and
    exact 76-member `p2Misc` namespace.
    **DONE (generated package verification):** `tests/spec/phase-a-api-contract.test.ts` now
    watches every TypeScript source for stale generated output and probes the compiled
    `dist/experimental.js` namespace, so a package smoke cannot pass against an outdated
    experimental-domain build.

**Remaining bounded waves (OPEN; beta maintainability work).** Inventory actual implementations
in `p2-core.ts` before each move; the extracted re-exports above are already DONE.

| Wave | Implementations still in `js/p2-core.ts` | Destination and acceptance |
|---|---|---|
| Array construction/editing | `diagflat`, `tri`, `tile`, `repeat`, `append`, `delete_`, `insert`, `resize`, `trim_zeros`, `pad` | Extend `js/p2-array.ts` and its compatibility adapter. Preserve scalar/rank/axis validation, dtype/copy rules, negative indices and bounded allocation. |
| Selection and mutation | `choose`, `place`, `put`, `putmask`, `fill_diagonal`, `mask_indices` | Extend `js/p2-indexing.ts`; characterize overlap, read-only views, cycling values, empty cases and failure-before-mutation. |
| Numeric composition | `nanToNum`, `applyAlongAxis`, `vectorize`, `select`, `convolve`, `correlate`, `interp`, `meshgrid`, `apply_over_axes`, `frompyfunc`, `piecewise`, angle/unwrap helpers | Select a focused existing owner or introduce one small domain module after mapping dependencies. Preserve callback invocation/receiver/error behavior and declared experimental limitations. |
| Remaining compatibility | dtype-info aliases, char/datetime/business-day helpers, polynomial/window/emath helpers, error state, bit packing, testing, copied DLPack and introspection stubs | Extract by domain only when it removes a demonstrated dependency or ambiguity; keep private binary-writer/prototype wiring with its semantic owner. Preserve stubs as explicitly experimental. |

For every wave extend `tests/spec/p2-internal-boundary.test.ts`,
`tests/spec/experimental-entrypoint.test.ts`, and the relevant existing domain tests; run native
and forced-Wasm coverage, generated-package identity checks, public declarations and entrypoint
isolation. Update `docs/architecture.md` with the owner that actually changed. The beta exit is
the documented supported-operation ownership contract; migrating every unrelated experimental
helper or deleting the compatibility barrel is not an additional release gate.

#### R3.4 — Finish raw/experimental type ownership without widening the root

**Status: PARTIAL.** The named experimental interfaces, loader capability projection, Arrow
boundary, Lite/ufunc narrowing, and public type tests are **DONE locally**. Per-export raw casts
and the remaining `p2-*` dynamic boundaries stay OPEN only where the selected beta contract
needs them; unrelated experimental cleanup is DEFERRED, not a release gate.

1. Rename or clearly alias the broad raw interface in [`js/ndarray.ts`](js/ndarray.ts) as
   `ExperimentalNdArray`/`RawNdArray`; it is not the stable public `INdArray`. Export explicit
   experimental names from [`js/typing.ts`](js/typing.ts) and [`js/experimental.ts`](js/experimental.ts),
   retaining old aliases only as documented experimental compatibility aliases.
   **DONE locally:** `ExperimentalNdArray` is now the named raw interface, `RawNdArray` is its
   explicit alias, and `INdArray`/`NDArray` remain documented compatibility aliases under the
   experimental entrypoint. Dedicated experimental type cases compile alongside the supported
   consumer cases.
2. Replace `_wrappedBinding as any` in [`js/loader.ts`](js/loader.ts) with the typed raw-binding
   capability interface from R3.2. At dynamic boundaries in [`js/ndarray-lite.ts`](js/ndarray-lite.ts),
   [`js/ufunc.ts`](js/ufunc.ts), [`js/interop.ts`](js/interop.ts), and the `p2-*` modules, use
   `unknown` plus guards rather than `any`; keep Arrow's optional dynamic integration isolated
   from shared supported-array helpers.
   **DONE locally for the loader capability slice:** `js/loader.ts` now projects its wrapped
   native/Wasm exports through the local `WrappedBindingCapabilities` interface via `unknown`,
   with optional accelerator kernels represented explicitly. Raw unary/binary calls now share
   one `promoteBindingArg` adapter boundary. Optional direct exports in that projection have
   unavailable-capability wrappers, while the diagnostic export remains feature-detectable when
   absent. The generated backend declarations remain intentionally separate from the experimental
   `INdArray` contract; specialized per-export raw extraction casts, including their own fallback
   or ownership rules, and broader `p2-*` dynamic-boundary cleanup stay open.
3. Add `tests/types/experimental-api.ts` and extend
   [`tests/types/tsconfig.json`](tests/types/tsconfig.json) to compile it beside the existing
   supported-root positives/negatives. Prove experimental dtype/array types cannot widen root
   signatures, then run `npm run typecheck:public` and `npm run api:check`. Update
   [`docs/development.md`](docs/development.md) and generated API reference only if exported
   names change; pure internal moves do not need a user-facing changelog entry.
   **DONE:** The optional Arrow interop portion is complete: `js/interop.ts` now keeps optional Arrow
   modules and tables as `unknown`, resolves methods through a guarded receiver-preserving
   capability helper backed by captured intrinsic binding, and reads fallback methods only when
   needed. Native and forced-Wasm
   ecosystem cases cover malformed and hostile accessors. Remaining per-export raw extraction
   casts and `p2-*` dynamic-boundary cleanup stay open; the Lite/ufunc consumer slice is complete
   below.
   **DONE:** The Lite/ufunc, loader `*Into`, and Phase 2 consumer slice is complete:
   `js/ndarray-lite.ts` and `js/ufunc.ts` now use `isNdArrayLite` with module-private identity
   plus an `unknown`-narrowed record for brand and fast-factory boundaries; loader `*Into` and
   Phase 2 consumers use its narrowing, and dead Lite pooled-output state was removed. Native
   and forced-Wasm ufunc/public-contract cases cover the preserved fast paths and reject forged
   marker-only values; remaining per-export raw extraction casts and `p2-*` boundary cleanup stay
   open.
   **DONE locally:** `experimental-api.ts` now compiles with the supported consumer cases,
   rejects the raw names from the supported root, exercises the broad experimental `NDArray`
   alias, and the requested type/API checks pass against regenerated declarations.

**Done when:** beta work can add a Tier-1 operation by touching its contract, facade, one core
owner, thin adapters, and focused evidence without editing an unrelated monolith. Enumerate
the affected supported/beta-contract seams before a cleanup wave and stop when those seams
are coherent. Eliminating every experimental cast or emptying `p2-core.ts` is not a beta
requirement, a reason to re-enable `NdArrayLite`, or permission to expand alpha scope.

### R4 — Close conformance and documentation evidence gaps (P0/P1; Phase 6)

**Status: DONE locally for R4.1–R4.3.** Direct and bounded randomized evidence plus the declared
documentation-claim checks are implemented. Final hosted confirmation belongs to R1/R2 and
retained-package canary usability to R6.1; these are not unfinished local R4 implementation.

#### R4.1 — Deepen contract-selected native/Wasm evidence

  **Status: DONE locally.** The direct alpha evidence, shared runner, process-isolated native/Wasm
  comparison, and associated manifest/fixture integrity checks are implemented and locally verified.

  1. Extract the operation dispatch and result serialization currently embedded in
   [`tests/crossval/alpha-crossval.test.ts`](tests/crossval/alpha-crossval.test.ts) into a pure
   new `tests/crossval/alpha-fixture-runner.ts`. It receives a selected fixture and returns only
   contracted observations: dtype, shape, logical values with documented tolerance, read-only/
   view/alias behavior, normalized error code, facade invariants, and diagnostics. **DONE
   locally:** the injected-API runner owns this operation and observation policy and is compiled
   by `npm run typecheck:harness` in CI.
2. Reuse that helper from the Vitest oracle and
   [`scripts/alpha-backend-snapshot.mjs`](scripts/alpha-backend-snapshot.mjs). Extend
   [`scripts/check-alpha-backend-parity.mjs`](scripts/check-alpha-backend-parity.mjs) from its
   compact hand-picked snapshot to contract-selected fixture families plus direct evidence; it
   must fail if either fresh native or forced-Wasm process cannot execute a selected case.
   **DONE locally:** both fresh processes execute and validate all 204 manifest-selected fixture
   IDs, compare exact metadata/facade/ownership/error/diagnostic observations, and use the shared
   dtype-aware numeric tolerance.
3. Keep the direct alpha evidence in [`docs/public-api-contract.json`](docs/public-api-contract.json),
   [`docs/tier1-compatibility.json`](docs/tier1-compatibility.json),
   [`tests/spec/alpha-public-api.test.ts`](tests/spec/alpha-public-api.test.ts),
   [`tests/spec/alpha-direct-evidence.test.ts`](tests/spec/alpha-direct-evidence.test.ts), and
   [`tests/spec/numeric-contract.test.ts`](tests/spec/numeric-contract.test.ts). Run the shared
   suite through native and forced Wasm in [`.github/workflows/ci.yml`](.github/workflows/ci.yml)
   from the same candidate artifacts. **DONE locally:** the existing native matrix and full-Wasm
   jobs build their candidate artifacts before the root suite, and the Wasm job runs the
     process-isolated comparison after both artifacts exist. The diagnostics probe compares
     JSON-escaped values so Windows path separators cannot hide a leaked working directory.

     The worker is bounded by a two-minute timeout and 16 MiB output limit, rejects
     missing/unexpected fixture keys, and validates the authoritative manifest fixture path,
     NumPy version, and corpus count. The manifest validator and legacy cross-validation suite
     also enforce fixture-source and `total_cases` integrity.

#### R4.2 — Add deterministic, manifest-bounded randomized NumPy differential coverage

**Status: DONE locally (2026-08-26).** The checked-in NumPy 2.2.6 corpus contains exactly 336
deterministic cases across all 50 `parity-tested` operations and eight non-empty families, while
the then-current 708 direct fixtures and 170-case alpha selection were preserved by that
packet. A1 later expanded them to 742 and 204 respectively. At the August checkpoint the
native and forced-Wasm root suites both passed 3,693 tests;
fresh process parity passes 170 direct plus 336 randomized observations using relaxed-SIMD Wasm
locally. These are historical source-checkout results, not hosted candidate proof. R4.3 has
since completed locally; no local R4 packet remains on that basis.

**Scope and non-goals**

- Exercise only the supported package root and only combinations owned by a `parity-tested`
  record in [`docs/tier1-compatibility.json`](docs/tier1-compatibility.json). Do not infer a test
  matrix from the manifest's prose: add a small structured randomized contract and generate from
  that contract. A dtype, rank, layout, axis, special value, or error class is eligible only when
  the owning operation explicitly allows it.
- Preserve [`tests/crossval/fixtures.json`](tests/crossval/fixtures.json) and its current
  manifest-selected direct evidence when adding randomized cases. Intentional contract
  expansion regenerates the corpus and manifest together; historical counts are not a cap. The randomized
  corpus is additional discovery evidence, not a replacement for named direct evidence.
- Use checked-in NumPy 2.2.6 results. Ordinary tests must not invoke Python, install NumPy, or
  generate inputs at runtime. `Math.random`, Python's salted `hash()`, current time, platform
  ordering, and unseeded NumPy state are forbidden.
- Do not add `NdArrayLite`, experimental exports, unsupported dtypes/layouts, a generic arbitrary
  operation graph, exact NumPy error prose, or allocator-specific stride equality. Invalid inputs
  are eligible only for an already documented normalized error category; otherwise keep them in
  the existing direct contract.
- Keep the workload reviewable and CI-safe: exactly 336 initial cases, no operand above 256
  logical elements, no rank above three, no unbounded shape/product construction, and no corpus
  record above a validator-enforced serialized-size limit. Change those budgets only through a
  reviewed manifest edit, never as an incidental generator change.

**1. DONE locally — Declare and validate the randomized contract before generating cases**

1. Extend [`docs/tier1-compatibility.json`](docs/tier1-compatibility.json) with a top-level
   `randomizedReference` containing the schema version, NumPy version, corpus path, generator path,
   RNG algorithm, fixed seed-set ID, total case budget, operand-size bound, and family budgets.
   Start with 36 construction (6 per API), 36 shape/layout (9 per API), 30 indexing (10 per API),
   112 elementwise (7 per API), 78 reduction (6 per API), 16 joining (4 per API),
   16 linear-algebra (8 per API), and 12 conversion cases (6 per API): 336 total across all 50
   current `parity-tested` operations. Broadcasting cases remain attached to the elementwise
   operations that own them; the empty top-level `broadcasting` family is not evidence by itself.
2. Map each `parity-tested` operation exactly once through the top-level
   `randomizedReference.families` records. Centralizing the API lists avoids duplicating the same
   family policy across 50 evidence objects while the validator still rejects missing, duplicate,
   non-parity, or wrong-family ownership. None of the current 50 operations has an exemption. The
   structured family definition owns API names, per-API budget, permitted scenario classes, and
   explicit seeds and may narrow the existing support contract, never expand it.
3. Extend [`scripts/validate-tier1-compatibility.mjs`](scripts/validate-tier1-compatibility.mjs)
   to reject unknown or duplicate family IDs, missing operation mappings, unused declarations,
   mismatched API/family ownership, duplicate case IDs, wrong NumPy/schema/seed metadata,
   reused family seeds, undeclared scenario classes, malformed expected results, widened
   tolerances, ranks above three, over-budget operands or records, family/count drift, and a corpus
   not referenced by the randomized test. The validator must not accept an inapplicability reason
   that is empty or combined with family evidence, and completion must reject any such exemption
   for the current 50-operation manifest.
4. Add focused malformed-data coverage in a new
   `tests/spec/randomized-alpha-corpus.test.ts`.
   Test missing mappings, duplicate IDs, stale counts, out-of-scope API/family pairs, bad seed
   metadata, oversized shapes/records, and the valid checked-in manifest/corpus. Keep the core
   validator callable with injected data so these tests do not rewrite repository files.

**2. DONE locally — Generate a deterministic, reviewable NumPy corpus**

1. Extend [`tests/crossval/generate_crossval.py`](tests/crossval/generate_crossval.py) to write a
   separate new `tests/crossval/randomized-alpha-fixtures.json`
   atomically while leaving the existing direct output unchanged. The cohesive scenario builders
   live in new `tests/crossval/randomized_alpha.py`; the owning generator computes both documents
   before replacing either target and uses one temporary-file/flush/replace writer for both.
2. Use an explicit family seed table and derive one
   `numpy.random.Generator(numpy.random.PCG64(SeedSequence([family seed, API index])))` substream
   per API. Independent substreams prevent a new draw in one operation from cascading through the
   rest of its family. Do not derive seeds with Python `hash()`. Emit cases in a canonical
   `(family ID, API, scenario class, ordinal)` order with IDs such as
   `rnd-v1-<api>-<scenario>-<ordinal>`. Each record includes its family, API, seed ID, draw ordinal,
   scenario class, closed runner-operation ID, normalized input recipe(s), normalized invocation
   arguments/options, expected result or normalized error, and explicit comparison policy. The
   validator maps the public API to the allowed runner-operation IDs (for example, `sum` to
   `sumAll`/`sumAxis`) rather than trusting arbitrary executable names. The top level records the
   generator/schema/NumPy/RNG versions and exact counts.
3. Draw small values from reviewed domains rather than unrestricted floats: finite small integers
   and fractions for ordinary arithmetic; nonzero divisors where divide-by-zero is not the named
   class; safe exponents for `power`; representable values for casts/ranges; and separately named
   signed-zero, NaN, and infinity scenarios only where the manifest permits them. Shape generation
   must use a bounded catalog covering scalar, empty, rank-1, rank-2, and the specifically supported
   higher ranks, with compatible inner dimensions for `dot`/`matmul` and valid axes/indices.
4. Reuse the existing closed `group`/`op`/`args` fixture vocabulary instead of adding a second
   generic recipe interpreter. Reviewed operation IDs represent the supported transforms
   (`transpose`, `flatten_transposed`, reverse `getItem`, and declared broadcast cases), and the
   validator cross-checks every generated group/operation pair against the owning operation's
   selected direct fixture IDs rather than accepting the Cartesian product of separately declared
   groups and operations. This keeps rank/layout limits enforced by the stable facade and manifest.
5. Run the generator twice and require identical bytes and hashes. Also require that the direct
   `fixtures.json` hash is unchanged by this work. NumPy remains pinned by the existing
   requirements files; do not add another oracle dependency unless the generator demonstrably
   needs one.

**3. DONE locally — Reuse the stable runner without creating a second semantics layer**

1. Extend [`tests/crossval/alpha-fixture-runner.ts`](tests/crossval/alpha-fixture-runner.ts) with
   optional randomized provenance and explicit comparison policy on the existing fixture record.
   The existing operation dispatch already accepts the emitted closed arguments, so no second
   materializer or duplicate 50-API switch is needed. Number encoding, facade checks, and
   dtype-aware comparison remain shared.
2. Add root-only
   `tests/crossval/alpha-randomized-crossval.test.ts`.
   It loads the checked-in corpus, validates it against the manifest during module collection
   before defining cases, imports only `../../js/index.js`, and runs every case through `observeAlphaFixture`/
   `validateAlphaFixture`. A failure must print the stable case ID, family, API, seed/draw,
   scenario, normalized inputs, expected observation, and actual observation.
   Apply the same collection-time selection failure rule to the existing
   `tests/crossval/alpha-crossval.test.ts` and derive its direct fixture path
   from the manifest after rejecting paths outside the repository.
3. Make comparison policy explicit per case. Compare result kind, dtype, shape, logical C-order
   values, signed zero, NaN/infinity semantics, and documented facade/layout invariants. Use the
   existing float32 versus float64 tolerances unless a reviewed operation-specific rule is stored
   in the corpus. Do not compare NumPy's physical strides or prose messages, and do not silently
   widen a tolerance after a failure.
4. Expose focused package commands through [`package.json`](package.json) using
   [`scripts/run-vitest.mjs`](scripts/run-vitest.mjs), including native and forced-Wasm randomized
   runs. The normal full native and full forced-Wasm suites must continue to discover the new test
   automatically; focused commands are for diagnosis, not a weaker CI substitute.

**4. DONE locally — Bind the same corpus to fresh native and Wasm processes**

1. Extend [`scripts/alpha-backend-snapshot.mjs`](scripts/alpha-backend-snapshot.mjs) to load and
   validate both direct and randomized corpora and emit separately named observations. Preserve
   the current two-minute child timeout and 16 MiB output ceiling; fail before execution if the
   declared budget could exceed either bound.
2. Extend [`scripts/check-alpha-backend-parity.mjs`](scripts/check-alpha-backend-parity.mjs) so
   fresh native and forced-Wasm processes must select the same randomized IDs and produce the same
   contracted logical observations. Keep the stricter existing direct-fixture comparison intact;
   use the randomized comparison projection to exclude allocator-specific physical strides. Add a
   `--case <stable-id>` diagnostic path that still launches both fresh processes and rejects an ID
   absent from the checked-in corpus.
3. Treat backend unavailability, selection drift, missing/extra observations, invalid provenance,
   timeout, output overflow, or a family with zero executed cases as a hard failure. Do not mark a
   case skipped based on the active backend.

**5. DONE locally — Wire reproducibility, execution, and documentation into CI**

1. Update [`.github/workflows/ci.yml`](.github/workflows/ci.yml) so the pinned-Python fixture job
   regenerates and byte-compares the new corpus as well as the existing fixtures. The normal JS
   matrix executes the root-only randomized test against native builds, the full Wasm job executes
   it with forced Wasm, and the process-isolated parity step compares both built backends.
2. Document the corpus schema, seed/budget policy, regeneration command, single-case reproduction,
   minimization workflow, and CI ownership in [`docs/testing.md`](docs/testing.md),
   [`docs/compatibility.md`](docs/compatibility.md),
   [`docs/development.md`](docs/development.md), and
   [`docs/validation-dependency-map.md`](docs/validation-dependency-map.md). State clearly that
   randomized evidence is bounded breadth within the declared alpha subset, not full NumPy
   compatibility.
3. When a case finds a product defect, first preserve its case ID and minimize it into a named
   deterministic fixture or direct regression, then fix the owning `js/` or `src/` path and rerun
   both backends. Do not make the corpus pass by deleting the family, changing its seed, weakening
   comparison, or broadening tolerance. If the behavior is intentionally unsupported, narrow the
   manifest and user-facing compatibility text explicitly instead.

**Completed implementation order:** manifest schema and negative validator tests → deterministic generator
and checked-in corpus → shared runner/input recipe and root-only suite → process-isolated backend
comparison → CI/package commands → developer documentation → full validation. Keep each boundary
green before adding the next layer so a generator defect cannot masquerade as a runtime defect.

**Acceptance gates — DONE locally**

- All 50 current `parity-tested` operations have a valid randomized mapping with no exemptions;
  all eight non-empty operation families and every API meet their declared budgets; the corpus
  contains exactly 336 unique, canonically ordered, reachable cases and no out-of-scope scenario.
- Two consecutive pinned generations are byte-identical, the legacy direct fixture is unchanged,
  and CI's fixture-freshness diff covers both corpora.
- `npm run typecheck:harness`, the manifest/corpus validator tests, the full native suite, the full
  forced-Wasm suite, and `node scripts/check-alpha-backend-parity.mjs` all pass. The parity report
  names the direct and randomized counts separately and proves the expected native and Wasm tiers.
- The existing documentation link/generated-reference checks and `git diff --check` pass; the
  four developer documents name the same source-of-truth files and commands. R4.3's bounded claim
  checker is also DONE locally and remains a separate validation owner.
- Any discovered discrepancy has a minimized deterministic regression and a product fix or an
  explicit compatibility-scope correction. R4.2 is not `DONE` while a failure is merely hidden by
  seed, budget, tolerance, skip, or evidence changes.

`NdArrayLite` is intentionally not a third Tier-1 backend. Do not spend alpha time making a
Native/Lite/Wasm matrix equal. If Lite is ever proposed for public dispatch, first add its exact
capability/identity/mutation cases to the public suite and make it meet the same adapter evidence
as native and Wasm; otherwise retain its isolated regression coverage only.

#### R4.3 — Replace vague stale-doc checks with bounded contract-claim checks

**Status: DONE locally.** The declaration, narrow checker, focused negative fixtures, package
command, compatibility-freshness CI gate, and canonical-document markers below are implemented.
The checker reports 35 declared current claims across all nine canonical documents without
interpreting unmarked historical narrative as a contract.

1. Keep [`scripts/check-doc-links.mjs`](scripts/check-doc-links.mjs) for links and
   [`scripts/generate-api-reference.mjs`](scripts/generate-api-reference.mjs) for generated API
   freshness. Do not add a repository-wide regex that guesses whether prose is stale.
   **DONE locally — snapshot scope correction:** the link scanner excludes only the
   repository-relative `benchmarks/reports/local/` historical snapshot tree in addition
   to existing generated/dependency exclusions. Current docs, other report docs and
   unrelated `local` directories remain checked; incoming links still require valid
   targets. Three real-child scope tests in `scripts/check-doc-links.test.mjs` run in
   CI before the repository check. Historical evidence remains untouched.
2. Instead add a narrow claim checker (new `scripts/check-documentation-claims.mjs`) and a
   reviewed declaration (new `docs/documentation-claims.json`). Derive only volatile claims from
   [`package.json`](package.json), [`rust-toolchain.toml`](rust-toolchain.toml),
   [`docs/public-api-contract.json`](docs/public-api-contract.json),
   [`docs/tier1-compatibility.json`](docs/tier1-compatibility.json), and the fixture pins; make
   a marked version/count/contract claim in canonical docs fail when it disagrees.
3. Scope the checker to canonical user/developer documents: `README.md`, `PRODUCT.md`,
   `ROADMAP.md`, `docs/getting-started.md`, `docs/compatibility.md`, `docs/runtime-support.md`,
   `docs/api-reference.md`, `docs/alpha-limitations.md`, and `docs/releasing.md`. Exclude
   historical material (`CHANGELOG.md`, `docs/documentation.md`, old compatibility matrices, and
   `docs/perf-artifacts/**`) and represent current package version versus planned release version
   as separate typed claims rather than a false equality check.
4. Add a focused script test (new `tests/spec/documentation-claims.test.ts`), expose the check in
   `package.json`, run it in the documentation job in
   [`.github/workflows/ci.yml`](.github/workflows/ci.yml), and document the allowed claim markers
   in [`docs/development.md`](docs/development.md), [`docs/testing.md`](docs/testing.md), and
   [`docs/validation-dependency-map.md`](docs/validation-dependency-map.md). Migrate existing
   dynamic counts/versions only where they are user-facing or release-relevant; narrative
   historical text remains historical.

**Done when:** every declared marked current fact in the canonical documents is derived from its
named source, stale/malformed markers fail a focused test and CI, and historical narrative stays
outside the checker. **DONE locally**; immutable-candidate evidence remains owned by R1/R2/R4.2,
not by this documentation guard.

### R5 — Turn performance diagnostics into protected, operation-specific evidence (P1; Phase 7)

**Status: PARTIAL.** The current reports are useful diagnosis, not release claims. First make
the measurement artifact trustworthy, then optimize one dominant layer at a time. All benchmark
commands remain non-interactive: use existing `npm run bench...` scripts or `vitest bench --run`.

#### R5.1 — Establish a clean controlled benchmark baseline

**Status: PARTIAL.** Native and Wasm bindings now expose a clean full-SHA-or-null raw
identity; generated TypeScript records stable, experimental, and combined emitted-closure
identities; and the comparison report fails closed on stale/missing/mismatched provenance.
Comparison, Wasm, and memory scripts accept an installed package root and the retained-package
runner validates the immutable archive manifest before installing a disposable consumer.
Package-root resolution rejects linked runtime artifacts, `release:pack` verifies the clean
sidecar against all emitted closures, and the Wasm report records the actual selected flavor
files. All three report families now consume one versioned retained-manifest record and the same
fail-closed eligibility components; the runner has an injected no-npm boundary test. This closes
the R5.1-A artifact/provenance packet. [`benchmarks/baselines/README.md`](benchmarks/baselines/README.md)
remains correct: there is no protected controlled-host baseline.

**DONE locally (R5.1-A — artifact provenance and retained-package benchmark execution):** all
three workstreams and their focused report/runner tests below are complete. R5.2 local
diagnosis and bounded matched-candidate work may proceed before protected baselines under
Q1–Q5's condition/preservation rules. Protected performance acceptance still requires
R5.1-B's controlled repetitions, independent review and accepted baselines.

**Outcome contract.** Any comparison, Wasm, or memory report used for a baseline or release
decision may claim an established source/artifact match only when all three loaded layers—the
selected native or Wasm binding, the compiled JavaScript closure, and the package/archive
metadata—prove the same full, clean Git revision.
Any unavailable Git metadata, dirty source, stale generated identity, mismatched binding, modified
compiled file, custom/subset run, or checkout-mode report must fail closed with a specific
machine-readable reason. A retained-package run must never silently fall back to checkout `dist/`.

**Workstream A — build identities at the Rust boundary (DONE locally).** The shared Rust emitter
and both adapter exports are implemented. `crates/core/tests/build_identity.rs` now covers clean,
dirty/staged, no-Git, detached-HEAD, linked-worktree `.git`, ref/index mutation, and unchanged
second-observation behavior; `tests/spec/wasm-build-identity.test.ts` covers invalid and mixed
shipped flavor diagnostics.

1. Replace root [`build.rs`](build.rs)'s setup-only body with a small, testable provenance emitter.
   It may emit `NDARX_BUILD_IDENTITY=<full SHA>` only when Git resolves `HEAD` and reports a clean
   tracked/untracked worktree; detached heads are valid, absent Git/worktrees are not. Resolve a
   worktree `.git` file as well as a `.git` directory, use an explicit source-input watch set (or
   a similarly non-self-invalidating conservative rerun policy) that excludes generated build
   outputs, and never reuse a prior identity after a dirty rebuild. An
   unavailable or dirty source must compile with an explicit no-identity value, not a branch name,
   timestamp, abbreviated SHA, environment override, or best-effort guess.
2. Export that value from [`src/lib.rs`](src/lib.rs) as the raw
   `__ndarxBuildIdentity` property expected by [`js/loader.ts`](js/loader.ts). Extend the local
   raw-binding capability type with an optional, `unknown`-narrowed member before sanitizing it to
   `string | null`; do not widen the stable root API merely for diagnostics.
3. Add `crates/wasm/build.rs` with the same clean-SHA/no-identity contract,
   expose the same name from [`crates/wasm/src/lib.rs`](crates/wasm/src/lib.rs), and make
   [`scripts/build-wasm.mjs`](scripts/build-wasm.mjs) retain/verify it for scalar, SIMD, and
   relaxed-SIMD outputs. Native and every shipped Wasm flavor must report either the identical
   full SHA or no identity; a flavor-specific fallback is an error, not a separate provenance.

**Workstream B — compiled JavaScript closure identity (DONE locally).**

4. Add `scripts/write-build-identity.mjs` plus an ignored,
   atomically written `js/build-identity.ts` input. Before every `tsc`, the
   script must overwrite—not preserve—the current clean full SHA or `null`; it must run after
   `clean:ts` and before `tsc` from [`package.json`](package.json), and be invoked by
   [`scripts/run-vitest.mjs`](scripts/run-vitest.mjs) so source-mode tests never import a stale or
   missing module. Keep the generated source ignored, remove it on a clean failure path, and
   document that direct bare `tsc` is not a supported build entrypoint.
5. After TypeScript emits `dist/`, have the writer/finalizer record a versioned identity sidecar
   for the loaded JavaScript closure: full source SHA plus a deterministic SHA-256 over the
   relevant emitted `dist/**/*.js` graph, excluding the sidecar itself to avoid a self-reference.
   [`js/loader.ts`](js/loader.ts) must consume the generated identity through a narrow internal
   record and expose the binding/JavaScript comparison only to diagnostics and benchmark tooling.
   The report must recompute the closure digest from the actual files it imports; it must never
   trust timestamps, `process.cwd()`, or the sidecar alone. Preserve `showRuntime()`'s existing
   supported diagnostic shape unless an additive, documented field is necessary.

**Workstream C — fail-closed reports and exact-package execution (DONE locally).**

6. Replace the hard-coded JavaScript verdict in
   [`benchmarks/comparison-report.mjs`](benchmarks/comparison-report.mjs),
   [`benchmarks/wasm-report.mjs`](benchmarks/wasm-report.mjs), and
   [`benchmarks/wasm-report-worker.mjs`](benchmarks/wasm-report-worker.mjs). Extend
   [`benchmarks/comparison-schema.mjs`](benchmarks/comparison-schema.mjs) with explicit recorded
   components for native/Wasm identity, JavaScript identity, observed closure digest, package
   metadata/manifest digest, and report mode. Permit `javascriptSourceMatch: established` only
   when every recorded value derives from the loaded artifact and agrees with the clean revision.
   Retain a canonical ordered reasons list so missing identity, stale JS, dirty source, custom
   manifest, subset, skipped NumPy, and quick mode remain independently visible. Update
   [`benchmarks/environment.mjs`](benchmarks/environment.mjs) and the memory path to propagate the
   same provenance rather than inventing a parallel policy.
   **DONE locally:** comparison, Wasm, and memory use
   `scripts/artifact-provenance.mjs` for the retained-record parser and the ordered shared
   source/artifact eligibility prerequisite. Wasm adds both selected binding identities; memory
   adds its loaded native identity. Report-specific selection reasons remain comparison-owned.
7. Give comparison, Wasm-worker, and memory entrypoints an explicit `--package-root <path>` mode.
   Resolve package metadata, JavaScript closure, optional native package, and Wasm artifacts below
   that root only; reject traversal, incomplete package roots, and any checkout fallback. Add
   `scripts/benchmark-retained-package.mjs` that reads
   the immutable `release-packages/manifest.json` through the
   existing release-archive validator, installs the exact root/platform archives into a fresh
   temporary consumer, and launches the reports there. It must record every archive SHA-256 and
   leave retained archives untouched; this becomes the only mode eligible for a release decision.

   **DONE locally:** all three entrypoints load below an explicit installed package root, reject
   the checkout as that root, validate the same retained-manifest record, and retain the same
   package/archive/loaded-artifact eligibility boundary. A plain installed directory remains
   diagnostic.

**Tests, documentation, and acceptance (DONE locally).**

8. Add focused build-identity and report tests (new
   `tests/spec/build-identity.test.ts` plus extensions to
   [`tests/spec/loader-strategy.test.ts`](tests/spec/loader-strategy.test.ts),
   [`tests/spec/runtime-support.test.ts`](tests/spec/runtime-support.test.ts),
   [`benchmarks/comparison-schema.test.mjs`](benchmarks/comparison-schema.test.mjs), and
   [`tests/spec/benchmark-comparison-schema.test.ts`](tests/spec/benchmark-comparison-schema.test.ts)).
   Cover clean match; dirty/no-Git identity; stale generated JS; one mismatched native/Wasm flavor;
   changed emitted closure; forged sidecar; malformed package root; and a retained package run
   that proves its child process did not load checkout files. Use fixture directories and injected
   child-process/file-system seams—never mutate the real checkout or retained artifacts during a
   unit test.
   **DONE locally:** JavaScript clean/dirty/no-Git identity, stale closure, forged sidecar,
   incomplete and linked package roots, comparison-schema mismatch, selected/mismatched Wasm
   flavors, Rust dirty/index/ref/detached/linked-worktree identity, and the injected retained
   runner boundary all have focused tests. The runner test proves each launched suite receives
   only its installed package root and validated release record, leaves the archive bytes
   unchanged, rejects passthrough overrides of those runner-owned arguments, and never receives a
   checkout runtime argument; package-root resolver tests cover link escapes independently. The
   shared policy is unit-tested directly rather than copied into schema tests.
9. **DONE locally.** Updated [`docs/benchmarking.md`](docs/benchmarking.md),
   [`docs/performance-catch-up-plan.md`](docs/performance-catch-up-plan.md),
   [`docs/development.md`](docs/development.md), [`docs/releasing.md`](docs/releasing.md), and
   [`docs/validation-dependency-map.md`](docs/validation-dependency-map.md) to distinguish local
   diagnostics from eligible retained-package evidence. Add the source files and CI hooks to the
   source inventory and validation map. Required verification is native plus forced-Wasm focused
   identity/report tests, the benchmark schema suite, `npm run build:rs`, all three Wasm builds,
   `npm run build:ts`, package smoke in package-root mode, `npm run api:check`,
   `npm run typecheck:public`, `npm run adapter:check`, documentation links, and `git diff --check`.
   The focused command list now includes the Rust emitter, Wasm identity, retained-runner, and
   claim-checker tests.

**Non-goals for R5.1-A.** Do not tune kernels, publish a benchmark floor, auto-refresh any
baseline, alter the stable public facade, make Lite a third production backend, or treat a clean
checkout-mode report as retained-package evidence. Controlled-host repetitions, MAD gating, and
accepted baselines remain R5.1-B; only after those gates are real should R5.2 optimize a measured
hot path.

#### R5.1-B — Controlled baseline and enforcement (PARTIAL; source gaps OPEN)

**DONE locally:** deterministic contiguous neighbor manifests and sidecars, CLI argument guards,
baseline path containment/tracking checks, UUID duplicate detection, the initial multi-file
comparison, and manual `self-hosted, ndarx-benchmark` workflow exist. Positive/negative-stride
sidecar entries now point to the executable layout catalog (B3 item 3); their causal profiling
and numerical acceptance remain OPEN. These are useful components, not a completed beta gate.

**DONE locally — focused development workflow (2026-09-05):**
`benchmarks/local-comparison.mjs` selects canonical families, exact cases, allocation modes,
changed source owners and preservation canaries. Listing/dry-run load no runtimes; quick mode
uses the minimum complete counterbalanced cycle; full mode preserves at least twelve rounds.
Outputs are fresh immutable local reports. `compare-local-reports.mjs` validates matching
conditions and recomputes per-row throughput changes/MAD from original rounds, rejecting
incomparable or unstable observations. Python discovery stops at its first valid interpreter.
Selected cases avoid unused competitor imports. Real producer tests bind ndarx row
versions to the installed package and run independently of the benchmark-only install.
Missing/invalid JS sidecars preserve diagnostic closure labels without granting eligibility;
local/protected percentage evaluation rejects numeric overflow.
Wasm reporting supports selected existing cases and timing windows and allocates only their
fixtures; custom runs cannot qualify for the full candidate profile. Node CLI tests exercise
the real selectors and fake-package worker execution. These are diagnostic tools, not B4 proof.

**DONE locally — preserved-package comparison (2026-09-06):** `bench:local` accepts
one non-empty `--package-root`, resolves it against the caller's working directory,
and forwards it without shell splitting to the existing producer. Package validation
and artifact containment remain producer-owned; manifests and changed-file selection
remain checkout-owned. Tests cover duplicate/empty values, paths with spaces and
real CLI dry-run/list from another directory without loading runtimes or writing files.

**Audit findings at `c763e61`:**

- `benchmark-gate.yml` rebuilds checkout artifacts and calls `regression.mjs`. That runner has
  no `--package-root`/retained-record mode, does not recompute the emitted JavaScript closure,
  and consumes schema-2 results rather than the retained comparison/Wasm/memory report schemas.
  Its boolean `sourceArtifactMatch` is weaker than R5.1-A's shared provenance assessment.
- **Historical, repaired for checkout diagnostics:** the runner validated baseline environment/identity before timing, but case values/families
  only afterward. It accepted each finite throughput even if negative, substituted zero for
  missing/non-finite noise, and did not validate each latency. In a read-only execution of its
  comparison code, baseline throughputs `[-1, 100, 100]` produced an unchanged/pass result.
- **Historical, repaired for checkout diagnostics:** only MAD across baseline medians was checked. Candidate noise increased the permitted loss
  without a limit: candidate throughput `1`, baseline `100`, and candidate RSD `200%` produced
  "UNCHANGED" for a 99% slowdown. UUIDs distinguish saved records but do not prove independent
  measurements or reviewed acceptance. The audit revision's tests covered CLI/generator/launcher
  boundaries, not numeric decisions. Numeric decisions are now covered; a complete protected
  gate execution remains unfinished.
- **Atomic memory output DONE under R2.1-B:** `memory-check.mjs` enforces fixed alpha growth
  limits and supports schema-4 atomic `--json` output/failure markers. Separate native-memory
  pure/offline decisions and collector-side baseline comparison are DONE locally under B3;
  real accepted budgets/baselines and trusted collection authority remain OPEN.
  **Historical selector gap, now repaired for diagnostics:**
  Wasm reporting originally recorded only the automatically selected flavor. Explicit
  disposable scalar/SIMD/relaxed-SIMD selection is now implemented under B3.
- `environment.mjs` captures compiler/environment declarations and machine characteristics,
  but not a reviewed power/thermal/background-load profile or a complete production-backend
  identity. The current workflow retains a neighbor manifest, not a machine-readable verdict
  and its candidate measurements.

These findings reopen gate completion. They do not reopen the retained-report provenance code
already verified under R5.1-A. B1–B3 are implementable without an external host; B4 requires
controlled execution and reviewed baseline acceptance.

##### R5.1-B1 — Validate and evaluate measurements before enforcement (PARTIAL)

**DONE locally — checkout diagnostic correction:** `regression-policy.mjs` is the pure owner
of exact case/family, individual numeric, sample/round, identity and stability validation.
`regression.mjs` completes baseline preflight before timing/importing numerical dependencies,
preserves distinct raw-round RSD and MAD, and enforces the fixed loss floor. Offline
`--candidate <report>` comparison and real CLI exit 0/1/2 tests are implemented. The two audit
exploits are regression tests. Saved noisy observations remain diagnostics and fail evaluation.
**DONE locally — native-only pure evidence contract:** `protected-baseline-schema.mjs`
verifies original report bytes/digests, exact manifest/policy/host/review references,
matched realized inputs and competitor versions, and at least three sequential distinct
observations per single build on each side. It computes within/across-observation MAD and
the fixed 90% throughput decision while allowing a changed candidate build. Every verdict
retains `acceptanceEstablished: false`; declarations do not authenticate review or prove
physical independence. Tests cover malformed bytes, numeric tampering and identity drift.
**DONE locally — separate native-memory pure/offline scope (2026-09-06):**
`protected-memory-schema.mjs` validates original schema-4 reports, byte-bearing artifact
descriptors and nine sequential observations per side. It evaluates explicit policy-bound
absolute RSS budgets, exact 110% median growth and 5% within/across-group MAD, without
changing alpha limits. The offline CLI dispatches by explicit scope and rejects mixed
inputs; shared envelope mechanics live in `protected-evidence-common.mjs`. See B3 item 1
for the exact decision contract and collection/combined-gate integration.
**DONE locally — separate per-flavor Wasm pure/offline scope (2026-09-06):**
`protected-wasm-schema.mjs` validates three original schema-4 reports per side, each with
four alternating pairs and complete native/JS/selected-Wasm descriptors. The shared offline
boundary evaluates all seven native and seven selected-Wasm throughput rows with exact
90% floors and 5% within/across-report MAD. B3 item 2 also completes retained flavor
collection and explicit required-backend offline composition locally; a single-flavor
pass is not all-backend acceptance.
**OPEN:** trusted retained producer/collector integration, observation independence and
accepted host/review authority and trusted activation of memory/flavor/required-backend
enforcement. B1 is not complete merely because local evaluators pass synthetic evidence.

1. **DONE for checkout diagnostic data; extend to protected reports in item 2.** Extracted one pure evaluator into `benchmarks/regression-policy.mjs`, called by
   `benchmarks/regression.mjs`. Keep parsing, file I/O, timing and publication outside it.
   Validate every required case/family, positive finite throughput and latency, finite
   non-negative variability, sample counts and repeated observation identity before aggregation.
   Missing, malformed, extra policy-owned cases, wrong families, and invalid individual values
   must fail even if the median would look valid. Baseline preflight must finish before timing.
2. **DONE for separate native-comparison, native-memory and per-flavor Wasm pure scopes.**
   Defined the versioned protected-evidence envelope in
   `benchmarks/protected-baseline-schema.mjs`, referencing original report bytes and their
   digests, exact case manifest, measurement policy, host profile, suite/flavor and baseline
   review identity. Reuse the existing report validators; do not translate legacy schema-2
   diagnostics into accepted evidence. Match measurement conditions across baseline/candidate,
   while allowing their source SHAs and archive digests to differ. Each side must be internally
   consistent and its repetitions must all refer to its own single build.
3. **DONE for pure native and per-flavor multi-observation decisions; trusted independent collection OPEN.**
   Require stability for each decision measurement and across at least three independent
   observations on both sides. Preserve raw rounds and distinguish within-run from across-run
   variability; RSD must never be relabelled MAD. Candidate or baseline instability exits 2.
   Proposed beta policy: once stability is at most 5% MAD, enforce the 90% throughput floor
   directly; uncertainty may require more observations but may not relax the floor. Review this
   explicit replacement of the legacy unbounded RSD adjustment before accepting real baselines.
4. **DONE for checkout diagnostic cases/CLI exits, native comparison/memory and per-flavor unit decisions and
   scope-specific offline filesystem/CLI integration; trusted collector integration OPEN under B2/B3.** Added
   `benchmarks/regression-policy.test.mjs`, `protected-baseline-schema.test.mjs`, `protected-memory-schema.test.mjs`
   and `protected-wasm-schema.test.mjs`
   to `bench:diagnostic:test`.
   Cover valid pass/improvement/regression, exact threshold boundaries, the two audit examples,
   zero/negative/non-finite/string/null metrics, absent noise/latency, incomplete cases,
   unstable candidate/baseline, duplicate observations, mixed builds, mismatched host/policy,
   and a changed candidate SHA that remains otherwise comparable. Exercise the real CLI's exit
   0/1/2 paths through injected fixture data without timing real kernels in unit tests.

##### R5.1-B2 — Consume and retain exact-package evidence (PARTIAL; trusted integration OPEN)

**DONE locally — offline native evidence boundary:** `evaluate-protected-evidence.mjs`
consumes dedicated envelope directories with exact inventories, bounded original-byte reads,
regular-file/literal-path/realpath checks, input revalidation and original envelope digests.
Fresh output locks are bound to filesystem identity; non-overwriting atomic verdicts and
structured failure/interruption markers preserve prior evidence and concurrent writers.
Publication retains its marker through owned staging cleanup; cleanup failure retracts
only the owned partial verdict and preserves unrelated lock contents.
Real CLI tests cover exit 0/1/2, stale/tampered inputs, symlinks/junctions, replaced locks,
interruption and output collisions; shared fixtures live in
`tests/support/protected-evidence-fixture.mjs`. `bench:protected:evaluate` runs no timing.
Every verdict keeps `acceptanceEstablished: false`. This completes the offline native
portion of items 2–4, not archive authentication, authorized review or workflow integration.

**DONE locally — native retained collection source integration:**
`scripts/collect-protected-native-evidence.mjs` connects the existing retained runner,
candidate/archive/alpha-observation validators, native envelope verifier and evaluator.
It fixes three sequential full native/NumPy observations at one thread, binds the exact
clean candidate checkout, checks actual report artifact paths against parent-observed
process receipts and revalidates inputs before sealing. Original bytes and process
receipt/verdict digests stay separate from the exact candidate envelope inventory.
`bench:protected:collect` owns the command; its Node tests join `bench:diagnostic:test`.
The shared measurement lock covers expensive preflight as well as timing. Fresh output
identities, a cooperative 90-minute deadline and late-failure rollback prevent owned
passing receipts/verdicts from surviving cancellation, input mutation or cleanup failure.
Unconfirmed cleanup preserves the consumer and measurement lock. The retained runner
now bounds installer/producer capture, preserves primary errors, rejects ambiguous CLI
options and keeps standalone cancellation active between child-process phases.

This completes the local native collector portion of items 1, 3 and 4, not their
trusted workflow/host scope. **OPEN:** actual exact-package collection on the controlled
host; authenticated workflow/run/attempt and baseline-review authority; full canonical
producer-to-collector execution with a compiled-native retained candidate; trusted memory
activation; and trusted required-backend enforcement. Memory collection source integration
is DONE under B3 item 1; flavor collection and required-backend offline composition are
DONE locally under B3 item 2. Functional fixtures and actual CLI argument checks are
not a hosted collection.
Every result still has `acceptanceEstablished: false`; the legacy protected workflow
has not been activated or replaced.

**DONE locally — shared bounded archive/alpha evidence snapshots:**
`scripts/bounded-evidence-file.mjs` centralizes the offline evaluator's physical-file
checks and extends them to candidate records, alpha manifests/reports and retained
archive metadata/tarballs. Expected sizes are checked before allocation; reads use
one descriptor with an initial-size-plus-one bound, exact BigInt identity/timestamps
and post-read marker/path checks. Actual report bytes count toward existing bundle
limits. JSON rejects malformed UTF-8/BOM. Compressed/unpacked archives each have a
512 MiB cap, package/release metadata a 1 MiB cap, and build identity a 64 KiB cap.
`release-archives.mjs` hashes and parses the same compressed snapshot and supplies
the exact manifest digest/root build identity to candidate and retained benchmark
owners, eliminating redundant path reopens. Deterministic shared-reader tests cover
growth, truncation, same-size changes, path replacement, late markers and descriptor
cleanup; POSIX nonblocking open prevents a replacement FIFO from hanging before
validation (the real FIFO subprocess test is Unix-only). Archive/alpha/retained tests
cover caps, physical paths, strict JSON and snapshot provenance. Temporary fixture
roots resolve physical paths so macOS `/var` aliases do not invalidate positive
tests; intentional link rejection remains intact. This closes the named upstream
stat/read hardening gap, not later npm path races, installed-artifact provenance
reads or trusted-host authority.
Keep final collection revalidation and `acceptanceEstablished: false` unchanged.
Cleanup verification on Windows passed 3,787 tests across 68 Vitest files, 172
diagnostic tests (one Unix-only FIFO test skipped), 44 comparison tests, documentation
claims/link checks and diff checks. macOS/Unix execution is still a CI requirement,
not something established by Windows fixture coverage.

**DONE locally — real archive/installer/process integration coverage:**
`scripts/collect-protected-native-evidence.integration.test.mjs` composes the actual
candidate-record/alpha/archive validators, offline npm installation, installed JS
closure checks, real child receipts and collector/evaluator. Three sequential positive
observations use explicitly synthetic native bytes and full-profile measurements.
A tiny actual comparison-producer run must establish retained artifact identity and
then be rejected specifically for quick/subset/no-NumPy policy. Archive corruption
before installation and archive/alpha mutation after the first child also fail closed.
The test is in `bench:diagnostic:test`; helpers live in
`tests/support/retained-{archive,collector-producer}-fixture.mjs`. This closes the
archive/installer/process composition gap, not compiled-native full-canonical timing,
workflow authentication, review authority or physical-host control.
The integration file also covers pre-cleanup native artifact tampering and a cleanup
regression: dangling replacement lock entries and inspection failures preserve the fixture
root for diagnosis.

**DONE locally — baseline-set and native artifact prerequisites (2026-09-06):**

- `scripts/protected-gate-inputs.mjs` and `bench:protected:preflight` read an externally
  digest-pinned `ndarx-protected-baseline-set-v1` index with exact repository, native scopes
  and explicit canonical-order Wasm flavors. Dedicated non-overlapping evidence inventories,
  strict JSON/physical paths and original index/policy/envelope/report hashes are enforced.
  All bounded headers and the 256 MiB whole-set original-byte budget are checked before
  report reads; `readProtectedEvidence` pins expected envelope size/digest before parsing
  or loading references, so replacement cannot bypass that aggregate preflight. Final
  byte/inventory checks and fresh `revalidate()` preserve the original private pin.
- Existing scope validators enforce canonical workloads, stability and explicit memory
  budgets. Shared condition/observation helpers in `protected-required-scopes.mjs` and
  `protected-required-backends.mjs` reject incompatible host/runtime/thread conditions,
  duplicate observations, overlapping intervals and consumer/worker reuse. Independent
  baseline builds and reviews remain separate; candidate artifact equality is unchanged.
- `protected-collection-profiles.mjs` now shares a bounded native/JS/release inspector
  between comparison and memory. The native artifact, appropriate comparison/stable closure
  and exact root/platform archive references are bound while the consumer exists. Missing,
  duplicate or failed hooks, coherently tampered bytes and cancellation cannot seal success.
  Unit and real offline installer/process integrations cover those boundaries.
- `local-comparison.mjs` rejects inherited-property CLI flags and removes case-insensitive
  `GIT_*` overrides from selection subprocesses without changing the caller environment.
  Real temporary-repository coverage preserves rename selection and literal Python args.
- The new preflight and regression tests are in `bench:diagnostic:test`. Input validation
  runs no installer/timing and creates no output files or accepted baselines. All acceptance
  and authority flags remain false; the legacy protected workflow is unchanged.

Commit-prep verification (2026-09-06) passed 3,908 native tests across 69 files and 3,816
forced-Wasm tests (92 native-fixture skips; 68 files passed, one skipped), 452 diagnostic
tests (two platform skips), 54 comparison tests (one platform skip), all 35 documentation
claim markers and 416 local links. A reproducible five-second fixture timeout was fixed
by splitting `candidate-record.test.ts`'s seven-version archive loop into independent
awaited cases, preserving every assertion and the existing timeout. No numerical kernels,
accepted baselines or performance results changed.

**Local required-backend attempt — DONE locally (2026-09-07); authenticated workflow OPEN.**

This runs alongside the active Q1–Q4 product queue; it is not a prerequisite to bounded
local diagnosis or correctness fixes. It remains mandatory before protected gate activation.

1. **DONE locally — coordinator/source composition:** `scripts/run-protected-gate.mjs`
   and `bench:protected:attempt` consume the pinned baseline set and exact candidate
   record/archive/alpha inputs, then call the existing native comparison, memory and
   policy-ordered Wasm collection profiles sequentially. Final original-byte evaluation
   uses `evaluateProtectedRequiredBackends`, the same owner as the offline CLI's
   `--required-backends` mode. A stable regression continues through the other required
   scopes; invalid/noisy evidence stops. No new timing loop, per-scope verdict trust,
   rebuild, implicit extra flavor or schema-2 fallback is introduced.
2. **DONE locally — owned attempt lease:** `protected-measurement-lease.mjs` extracts
   the existing collector lock into private in-process owner/borrow capabilities.
   Acquisition precedes expensive preflight; exactly one nested collector may borrow
   it, and cannot release its parent. Standalone collectors retain their own lifecycle.
   Owner/path/directory replacement and unconfirmed process/consumer cleanup preserve
   the lease. The whole attempt has a cooperative 90-minute deadline, remaining-time
   child bounds, and a checked 256 MiB/1024-entry evidence budget. Budget checks occur
   after observations and at finalization; they are not an OS memory/disk quota.
3. **DONE locally — publication/rollback and functional boundary tests:** one fresh,
   identity-bound directory holds exactly the selected scopes and original evidence.
   Collector-returned original summary descriptors and process-receipt references pin
   the first snapshot; later reads cannot adopt modified bytes. Completed scopes are
   revalidated across later phases and immediately before completion, including exact
   nested directory membership. Parent failures use each collector's original-identity
   `retractSummary()` capability to remove unchanged summary claims while retaining
   original reports/process receipts and preserving replacements. Failure markers record
   the settled lease disposition; completion timestamps cover all completed scopes.
   Fifteen focused coordinator tests and seventeen lease tests pass (32 direct
   `bench:protected:attempt:test` tests), including `main` exit 0/1/2 through synthetic
   collection fixtures, actual CLI help/argument rejection, exact scopes/flavors, late
   mutation, cancellation, concurrency, retry isolation, bounds and publication rollback.
   Both new test files join `bench:diagnostic:test`; the wider collector contracts remain
   covered by that separate inventory. These fixtures execute real filesystem/schema/
   evaluator owners, not numerical workloads. Full compiled-native retained CLI execution
   and controlled-host proof remain OPEN; function/fixture coverage does not stand in for them.

   **Hardening update (2026-09-09):** the deadline/budget regression exposed a fall-through
   from an overdue `verifyCandidate` call into `verifyCheckout`. The coordinator now checks
   cancellation and lease/output ownership after every awaited candidate/check-out verifier
   and before continuing from baseline revalidation. The exact deadline test and the direct
   32-test attempt suite pass after the fix. This is coordinator reliability work only: it
   changes no numerical kernel, Q1 package or timing result. Q1's one quiet-window retry
   remains unspent and Q2 remains gated by Q1's documented disposition.
4. **OPEN — authenticated protected workflow:** replace the protected execution path in `.github/workflows/benchmark-gate.yml`; retire
   `scripts/run-regression-gate.mjs` from protected authority while preserving explicitly
   diagnostic compatibility. Follow `publish-candidate.yml` and
   `candidate-record.mjs::validateCandidateWorkflowRun` for exact named run/attempt artifact
   download and source/manifest/observation identity checks. Establish baseline digest and
   review-revision authorization outside the candidate-controlled bundle; Git tracking and
   self-declared reviewers do not authenticate approval. Keep the dedicated host labels and
   weekly report-only workflow. Align workflow timeout with the bounded whole packet, retain
   success/failure artifacts under unique attempts, and extend workflow-policy/installer/CLI
   tests for dependency failure, exact producer arguments and no-build/no-fallback behavior.

**DONE local verification:** the complete diagnostic inventory passes 538 tests with
two platform skips (540 total) in the retained
`benchmarks/reports/local/2026-09-07-b2-attempt-diagnostic-tests-r1.tap` log; no failure
blocks were found. Syntax, actual coordinator CLI help, 35 documentation-claim markers,
424 local documentation links and `git diff --check` also pass. Numerical product code
was unchanged in this B2 packet; no performance-acceptance measurements were collected.
The earlier Q0 unlocated one-failure observation remains preserved in its own ledger;
this later passing suite does not retroactively explain it.

**Current execution condition:** Q1 timing was not rerun while this independent source
packet was implemented. The 2026-09-07 04:49 UTC sample still found the same unrelated
PID 317540 consuming 2.4375 CPU-seconds over 2.0132 wall-seconds; it was not terminated.
The new collector/coordinator code changes no numerical kernels or the frozen Q1 pair.
Revalidate current conditions before timing; this observation is not permanent host state.

**Acceptance remains OPEN under B2/B4:** run the full canonical compiled-native retained
candidate and all reviewed required scopes on the controlled host, independently approve
baseline budgets/review records, and authenticate workflow/run authority. Synthetic fixtures,
local preflight and composition passes cannot mark these items DONE.

##### R5.1-B3 — Complete memory, flavor and profiling coverage (PARTIAL)

1. **Shared producer contract and native-memory pure/offline decisions DONE locally:** `memory-schema.mjs` shares R2.1-B's exact
   schema-4 workload, GC/sampling policy, package/runtime/thread mirrors, RSS arithmetic,
   derived health and unchanged alpha limits between the atomic `--json <path>` producer
   and candidate collector. `memory-check.mjs` now records a bounded native byte digest/size
   and the complete loaded stable-JavaScript artifact inventory before warmup/GC, through
   `memory-provenance.mjs`; no hashing buffer remains intentionally retained during RSS sampling.
   The schema-4 workload, GC policy and alpha health limits are unchanged.

   **DONE locally — protected decision contract:** `protected-memory-schema.mjs` owns
   `ndarx-protected-native-memory-v1` and `native-memory-110pct-mad5-v1`. Each side requires
   exactly nine sequential distinct observations in three chronological groups of three,
   with matching host, workload, policy, single-build identities and distinct declared
   installed consumers. The native descriptor is bounded to the producer's 512 MiB limit;
   repetitions also match size-bearing native/JavaScript details, not digests alone.
   Fixed-one-thread and inherited intent are explicit policy fields; inherited values
   preserve the producer's strings, including empty and `unset`, without claiming observed pools.
   Both sampled peak RSS and after-GC RSS must meet 5% within-group and across-group MAD.
   These are fresh-process group statistics, not within-process variability. Each candidate
   median of group medians must be at most 110% of baseline, using exact integer comparisons.
   Explicit positive-byte `maxSampledPeakRssBytes`/`maxAfterGcRssBytes` budgets check every
   original observation, so a median cannot hide a budget excursion. An over-budget baseline
   or unstable evidence exits 2; a stable candidate budget/growth regression exits 1.
   Zero/negative growth is retained diagnostically, never used as a ratio denominator;
   after-GC RSS may exceed the sampled peak. No production budget values are selected here.

   **DONE locally — scope-specific offline boundary:** `evaluate-protected-evidence.mjs`
   reuses bounded original-byte reads, exact inventories, revalidation and atomic publication
   for this scope. Mixed or unknown scopes fail; a passing timing scope never silently
   covers memory. Tests in `protected-memory-schema.test.mjs`, `memory-provenance.test.mjs`
   and `evaluate-protected-evidence.test.mjs` cover thresholds, raw outliers, instability,
   identity/path drift, Windows ordering, stale input, and CLI exits. All verdicts retain
   `acceptanceEstablished: false`; self-declared reviews/process identities are not authority.

   **Verification (2026-09-06):** 22 memory-scope tests pass within the complete diagnostic
   suite (200 passed, one platform skip); comparison tests pass (53, one platform skip),
   as do 68 product test files / 3,787 tests, documentation claims and 412 local links.
   A fresh `2026-09-06-protected-memory-identity-smoke.json` under the ignored local report
   directory passes alpha health; its native and 15 JavaScript file digests/sizes were
   checked against the preserved package. This is a functional package-root smoke with
   `claimEligibility.eligible: false`, not a retained baseline or comparative memory claim.

   **DONE locally — memory collection and combined required-scope source integration (2026-09-06):**
   - `scripts/collect-protected-evidence.mjs` owns the existing lock/cancellation/receipt/
     cleanup/revalidation lifecycle. Native and memory wrappers select fixed profiles in
     `scripts/protected-collection-profiles.mjs`; memory runs nine sequential fresh consumers
     through `benchmark-retained-package.mjs`, with separate fixed/inherited policy intent.
     Baseline budgets/stability and exact inherited thread values are checked before consumers.
   - The retained runner's awaited internal `afterProducer` hook allows physical native/JS/
     provenance checks before cleanup. Observed native bytes match the original platform
     archive digest/size captured by `npm-archive.mjs` and `release-archives.mjs`; stable
     closure metadata matches the candidate sidecar. The hook must run exactly once and
     its producer/root/target and original report bytes must match post-cleanup evidence.
     Unit/integration tests cover nine consumers, physical mutations, forged matching reports,
     duplicate/missing hooks, cancellation, stale inputs and failed cleanup/publication.
   - `benchmarks/protected-required-scopes.mjs` reevaluates original timing+memory evidence;
     `evaluate-protected-evidence.mjs --required-native-scopes` requires all four envelopes
     and revalidates every input tree before atomic publication. Candidate source/package/
     native/archive identities, native size, shared JS descriptors, host/compiler/thread
     conditions must agree; observations must have distinct IDs and non-overlapping intervals
     across scopes within each baseline/candidate set. Whole closures and
     separately reviewed baseline revisions may differ. Invalid evidence exits 2 before
     stable regression exits 1; no passing saved verdict can replace original inputs.
   - Developer docs and validation ownership are synchronized. Synthetic archive/process
     fixtures prove source integration, not controlled memory/performance acceptance.
     Shared filesystem ownership uses exact BigInt identities/timestamps; Windows launch
     environment aliases are normalized or rejected. Trusted OS temp parents are resolved
     before creating owned leaves, without relaxing evidence-path link rejection.

   **Verification (2026-09-06):** the final native product suite passes 68 files / 3,797
   tests; `bench:diagnostic:test` passes 257 tests with one platform-specific skip, and
   `bench:comparisons:test` passes 54 with one platform-specific skip. Syntax checks pass
   for all 26 changed JavaScript modules; documentation claims (35 markers / nine canonical
   documents), 412 local links and whitespace checks pass. The offline memory integration
   exercises nine fresh installed consumers and real owned child receipts with synthetic
   native bytes/RSS, including mutation and cleanup rejection. No new comparative timing
   or memory-acceptance result is claimed by this verification.

   **OPEN — trusted activation:** route `scripts/run-regression-gate.mjs` retained mode and
   its protected workflow through the required-scope evaluator only after candidate receipts,
   authenticated workflow/host identity, approved memory budgets and accepted baselines are
   bound at B2/B4. The existing checkout gate is not silently replaced or activated here.
2. **DONE locally — explicit diagnostic selection:** `wasm-report.mjs`, its worker and
   `wasm-flavor-package.mjs` provide scalar/SIMD/relaxed-SIMD selection from a disposable
   byte-verified package copy, reusing the packaged flavor smoke's isolation approach.
   Do not mutate archives or invent a public runtime option. Verify the selected flavor and
   identity in every worker, fail if unavailable, and keep flavor/thread baselines separate.
   Loaded closure capture includes lazy workload imports; temporary consumers are removed
   before success publication. All three flavors and failure paths have functional tests.
   Explicit selections stay diagnostic-only and cannot replace the fixed alpha auto profile.
   **DONE locally — schema-4 producer/alpha repair and protected per-flavor offline decisions:**
   - `benchmarks/wasm-schema.mjs` replaces the duplicate Wasm checks in
     `scripts/candidate-observations.mjs`. It validates original raw pairs, reciprocal
     timing arithmetic/window duration, canonical order, owned worker receipt declarations,
     runtime/environment mirrors and complete size-bearing native/JS/Wasm inventories.
     Alpha still fixes four pairs, one thread, full default workloads and automatic selection.
     Workers truthfully declare `package-root` beneath a retained parent; the old validator
     incorrectly demanded worker-level archive authority. Old schema-3 reports lack required
     identities/receipts and remain historical; they are not rewritten or silently upgraded.
   - `wasm-provenance.mjs` captures bounded file snapshots; the parent checks every worker's
     original installed bytes before the next worker. Flavor isolation uses physical OS temp
     parents, size-bounded same-snapshot copies, complete inventories and identity-bound cleanup.
     Native and selected-Wasm artifacts, stable closure and owned receipts survive in schema 4.
   - `protected-wasm-schema.mjs` owns `ndarx-protected-wasm-flavor-v1` with exactly three
     reports per side and four alternating pairs per report. Each of seven workloads has
     separate native and Wasm decisions: at least 90% baseline throughput after 5% within-
     and across-report MAD. Exact raw decimal values determine thresholds; rounded summaries
     and slowdown ratios cannot hide a regression. Fixed-one-thread policies, original bytes,
     workload/flavor/host/review identity and per-build artifact details are mandatory.
     Node engine/ABI must match across all reports and baseline/candidate without preventing
     genuine candidate package/build changes.
   - `evaluate-protected-evidence.mjs` dispatches the original per-flavor scope with fresh
     output, input revalidation and existing invalid-before-regression semantics. Mixed
     flavors/scopes cannot pass. `bench:wasm:test` provides localized harness verification;
     the full diagnostic suite includes the same tests. Offline passes remain diagnostic.

   **Verification / cleanup DONE (2026-09-06):** full native and forced-Wasm product suites
   each passed 68 files / 3,798 tests; benchmark diagnostics 326 passed / two platform skips; comparison
   tests 54 passed / one platform skip; all 18 changed JavaScript modules passed syntax
   checks. Documentation claims (35 markers / nine documents), 412 local links and
   `git diff --check` passed. Shared retained-collector alpha fixtures now bind their full
   inventories and runtime mirrors to actual packaged fixture bytes; the native/memory
   real offline installer suites passed all eight integrations. The final audit added
   cross-report and baseline/candidate Node-ABI regression tests.
   A serialized compiled-backend functional smoke passed scalar, SIMD and relaxed-SIMD:
   two alternating pairs, `add_100K`, 2 ms windows, four owned receipts and all 15 loaded JS
   descriptors per report, removed isolated consumers and no unfinished output markers.
   Fresh ignored outputs are under
   `benchmarks/reports/local/2026-09-06-wasm-schema4-smoke-20260906T102426528Z/`.
   These dirty-checkout, unknown-build-identity smoke reports remain ineligible diagnostics,
   not performance improvements, protected baselines or controlled-host acceptance.

   **DONE locally — protected flavor collection and explicit required-backend composition (2026-09-06):**
   - `scripts/collect-protected-wasm-evidence.mjs` selects the fixed profile in
     `protected-wasm-collection-profile.mjs` through the shared collector lifecycle.
     It resolves the reviewed flavor under the host lock, owns three full/default reports
     with four alternating pairs and one thread, and forbids caller flavor/timing overrides.
     `wasm-report.mjs --json-only --json <fresh-path>` emits no Markdown or companion marker;
     paired diagnostic output remains the default. Cleanup precedes successful publication.
   - `npm-archive.mjs`/`release-archives.mjs` capture metadata-only `rootWasmArtifacts`
     and complete `rootRuntimeArtifacts` in the same bounded archive parse. The pre-cleanup
     hook binds every selected copied file to original archive digests, including package
     metadata, root loader, all dist files, selected Wasm companions and platform native bytes.
     It physically reopens the still-owned installed source, not the disposed isolated copy,
     and checks sidecar/provenance, nested worker-to-parent receipts and original report bytes.
     Coherently changing installed files and report hashes cannot replace archive identity.
     Empty auxiliary files are retained; empty source directories need not be copied.
     The outer retained temporary root now has physical identity checks across awaited
     installation/producer/hook phases and before removal. Replacements remain untouched,
     cleanup is reported incomplete and primary failures survive; seven regressions cover
     directory/link substitution and failure preservation.
   - `benchmarks/protected-required-backends.mjs` and the offline evaluator's
     `--required-backends` mode reevaluate all original timing, memory and explicitly required
     flavor evidence under a bounded digest-bound policy. They bind shared candidate
     source/package/native/archive identities, stable-JS descriptors and selected Wasm bytes,
     require absolute comparison consumer paths, and reject reused observations/consumers
     or overlapping intervals across all scopes. Separate baseline builds/reviews remain valid.
     Missing flavors, changed policy/input bytes and runtime/host disagreement fail closed;
     invalid evidence precedes regression. Existing `--required-native-scopes` stays native-only.
   - Unit and offline installer/child-process fixtures cover all three flavors, physical
     archive/source/copy mutation, coherently forged inventories, receipts, cancellation,
     cleanup and publication. Full-policy measurements and positive worker/parent intervals
     are explicitly synthetic; actual reporting-child PID/exit/lifetime checks are separate.
     New focused scripts are `bench:protected:wasm:test` and `bench:protected:wasm:integration`;
     both are also included in `bench:diagnostic:test`.

   **Verification / cleanup DONE (2026-09-06):** final native and forced-Wasm suites each
   pass 68 files / 3,810 tests. Benchmark diagnostics pass 379 tests with two platform skips;
   comparison tests pass 54 with one platform skip. The focused collector/backend command
   passes 42 tests; the full diagnostic run includes all 12 native/memory/Wasm real offline
   installer integrations. Retained ownership tests pass 43 cases and archive tests pass 20.
   Syntax checks pass for all 22 changed JavaScript modules; public API/declaration/entrypoint
   isolation, adapter checks, documentation claims (35 markers / nine canonical documents),
   412 local links and whitespace checks pass. Strict backend-policy decoding also rejects BOMs.
   After all test processes stopped, a serialized compiled scalar/SIMD/relaxed-SIMD smoke
   passed with two pairs, `add_100K` and 2 ms windows. Each schema-4 report has four owned
   successful worker receipts and 15 loaded JS descriptors; isolated temporary roots are
   removed and the fresh directory contains only the three JSON outputs, without markers
   or Markdown. Outputs are ignored under
   `benchmarks/reports/local/2026-09-06-wasm-json-only-smoke-20260906T110541080Z/`.
   These dirty-checkout, unknown-build-identity diagnostics are explicitly ineligible;
   they verify JSON-only runtime behavior, not throughput gains or retained acceptance.

   **OPEN — acceptance, not missing local collector code:** real approved per-flavor
   baselines, full canonical compiled retained collection, authenticated workflow/host/review
   authority and required-backend activation remain B2/B4. Inherited flavor policy is
   separately reviewed future scope. Every local verdict retains `acceptanceEstablished: false`.
   Item 3's wider executable stride/layout/matmul coverage is now DONE locally;
   its causal profiling and performance-acceptance work remains separate.
3. **DONE locally — executable layout/layer and creation/view diagnostics;
   OPEN — causal component profiling and numerical acceptance.** The focused add and narrow
   preallocated Add probes remain implemented. The wider diagnostic packet now lives in
   `benchmarks/layout-cases.mjs`, `benchmarks/layout-diagnostics.mjs`,
   `benchmarks/local-diagnostic-runtime.mjs`, `benchmarks/creation-views.microbench.mjs`, and
   `crates/core/examples/layout_matmul.rs`. These are report-only tools, not additions to
   canonical comparison cases, protected floors, or accepted speed claims.

   **DONE locally — versioned 90-case catalog and 16-case default overview:** Float64 allocating
   add/copy cover 1K/100K/1M and each immediate +/-1 neighbor, with contiguous and genuine
   last-axis +2/-2 views; 64x64 adds transpose coverage. Matmul covers 63/64/65 squares,
   128x32 @ 32x16 tall and 16x32 @ 32x128 wide shapes, the recorded
   [2,2,3] @ [2,3,2] batch and the broader [2,16,32] @ [2,32,24] batch in all four layouts.
   Logical dyadic values match across layouts and languages. Full outputs, shape/dtype/strides,
   independently live allocating outputs, and unchanged complete input/backing sentinels are
   checked outside timed windows. Unsupported stable views/batches are recorded explicitly;
   identical experimental/raw aliases are measured once. No hidden materialization or extra
   stable API support is claimed.

   **DONE locally — bounded native layer runner:** `bench:layout` supports exact case order,
   operation/layout/layer filters and import-safe `--list`/`--help`. Each measured layer uses
   the same per-case call count and complete six-round Williams cycles. Calibration or fixed
   counts, output payload and observed RSS growth are bounded. JavaScript retains only the
   latest result per sample and uses the existing untimed GC/event-loop settlement contract;
   this is not a hard RSS bound or proof of finalizer completion. Shared local runtime/output
   mechanics capture bounded package/native/installed-JavaScript and explicit runner-file
   inventories, recheck sources, and publish only to a fresh owned report path. These local
   inventories are not authenticated retained evidence or a complete executed-module closure.
   `diagnostic-slices.mjs` now points its positive/negative-stride sidecar entries to this
   runnable catalog; `linalg.bench.ts` retains its existing supported-root timing inventory.

   **DONE locally — separate core lifetime and catalog-parity contract:** `layout_matmul.rs`
   implements the same 90 logical cases and 16 defaults with allocating output dropped inside
   every timed call. It bounds fixture/output payload, rounds, target/fixed work and emits raw
   rounds plus physical layout metadata. It does not measure the JavaScript lifetime, RSS,
   allocation counts or an isolated allocator; its warmed pool is shared. Four functional
   tests pass with default and no-default features, and formatting passes. A no-timing
   compiled `--list` comparison matched all 90 ordered case objects. The permanent
   `bench:layout:catalog` checker and `.github/workflows/ci.yml` now enforce that parity;
   CI also includes the example's default/no-default functional tests. CI wiring is DONE,
   not a claim that a new hosted run has completed.

   **DONE locally — bounded creation/view diagnostic modernization:** the original 29 labels
   and per-case work ceilings remain in `creation-views.microbench.mjs`. Exact selection
   constructs only selected fixtures; `--help`/`--list` load no package. Fixed rounds split
   allocating work into 32 MiB-payload/4096-call maximum batches, with untimed settlement and
   the shared observed RSS guard. Metadata calls also have a call cap. Shape/dtype, sampled
   values, view/copy sharing and independent allocating outputs are checked; these sampled
   checks are not the layout catalog's full numerical oracle. Fresh source-bound JSON replaces
   console-only reporting. This is the native experimental surface, not a fabricated
   stable/raw/core creation comparison or proof that wrapper overhead has been isolated.

   **DONE locally — cleanup and verification, 2026-09-06:** strict own-key option parsing
   rejects inherited object-property names. A shared operation-specific layer partition
   check rejects fabricated stable support, incorrect aliases and duplicate measurements
   both before timing and before publication. Source snapshots bracket module loading,
   reject cached/replaced package code and isolate checkout identity from inherited Git
   overrides. Output publication rechecks ownership after serialization, rejects non-JSON
   results and retains replacement-safe failure cleanup. Regression tests cover these paths.
   Final focused Node tests pass 43/43; the full diagnostic suite passes 422 with two skips,
   and comparison tests pass 54 with one skip. Full native correctness passes 69 files / 3,902
   tests; forced Wasm passes 68 files / 3,810 tests and deliberately skips the 92 native-only
   fixture tests. Core default/no-default example tests, Clippy, formatting, public API,
   adapter contracts, JavaScript syntax, 35 documentation markers and 413 local links pass.
   Serialized smoke runs validate 22 native layout cases / 46 measured layer rows, all 29
   creation/view cases and the 16 default core cases. Original JSON is preserved under ignored
   `benchmarks/reports/local/2026-09-06-layout-cleanup-smoke-1788695775753/`. Native smoke uses
   the unchanged compiled binary `a28b2f28...`; the release core example was freshly built.
   These are harness checks with short fixed counts, not accepted performance measurements
   or proof of a clean retained candidate build. No production numerical kernel changed.

   **OPEN — finish the causal decomposition:** use the next quiet-host evidence packet below
   before choosing an optimization. For a reproducible gap, select its exact matched
   `bench:layout` cases and adjacent shapes/layouts, retain at least three fresh-process raw
   reports, and keep unsupported/alias rows and lifetime distinctions. Trace the measured
   call through `js/stable-api.ts`, the experimental owner, `src/lib.rs`, and the applicable
   `crates/core/src/{ufunc,ndarray,blas,pool}.rs` owners. Add only the bounded untimed counters
   or dedicated component probe needed to separate facade validation, adapter conversion,
   core work, allocation and result wrapping; test its inclusion/exclusion boundaries before
   interpreting it. End-to-end subtraction alone is not causal allocation or wrapper evidence.
   Accept a production change only after matched canaries, memory checks, full backend
   correctness and the B4 controlled gates pass. No performance gain is established by this
   tooling slice, and existing pool/Add warnings and original reports remain unchanged.

   **Matched add-layer diagnostic packet (DONE locally):** the dependency-free
   `crates/core/examples/add_lifetime.rs` is **DONE locally** with immediate-drop,
   bounded retained-batch (separate release time) and preallocated contracts, full value
   and ownership checks, raw timing JSON and four functional tests wired into CI.
   Default/no-default-feature tests, example Clippy and formatting pass. Its pool is
   warmed/shared; its payload cap excludes allocator overhead and pool retention.
   It is neither RSS/allocation-count instrumentation nor protected evidence.
   `benchmarks/add-layers.mjs` now captures source/build/runtime identities in fresh atomic
   diagnostic output. At 1K/100K/1M it compares stable, experimental and raw allocating
   add with identical inputs/counts, explicit latest/batch retention, 256-output/payload
   caps and Williams-balanced contract/layer order. Preallocated output is separate.
   Tests cover values, dtype/shape/contiguity, ownership, supplied output identity,
   CLI bounds, scheduling and the 512 MiB observed RSS-growth guard. Calibration
   and round boundaries always drain GC/event-loop turns; sync mode only changes between-sample
   settlement. Checkpoints are not peaks, and GC turns do not prove finalizer completion.
   The Rust probe repeats retained batches to its target and also measures immediate-drop;
   it is not an identical JavaScript lifetime/window. `js/stable-api.ts`, `src/lib.rs`,
   `crates/core/src/ufunc.rs`, `ndarray.rs` and `pool.rs` own the traced path.
   **DONE locally — lifecycle repair and pool experiment assessment (2026-09-05):**
   a full-policy synchronous-GC v1 attempt exhausted memory. The comparison producer now
   drains four GC/event-loop turns before each warmup/probe/timed batch and at case boundaries,
   with untimed RSS checkpoints and a sampled 512 MiB growth guard. The lifecycle is v2;
   current candidate/protected boundaries reject v1, and cross-version comparisons fail.
   A fresh unchanged-binary v2 baseline completed all 12 add/matmul/canary cases. A 64-entry
   explicit-class pool experiment kept the old 79.96875 MiB per-pool capacity ceiling;
   source inspection suggests competition with large-buffer retention. The matched local run improved 100K allocating add
   by 32.53% stable / 34.18% experimental while regressing 1M by 24.91% / 24.19%.
   Both add comparisons had within-run MAD below 5%; other noisy rows remain inconclusive.
   **REJECTED:** that pool optimization is not included in the product. Original reports and
   the verdict remain under ignored `benchmarks/reports/local/2026-09-05-pool-*`; this is
   diagnostic rejection evidence, not protected acceptance or a new NumPy speed claim.
   Restoring the original pool recovered the 1M add case; the final local verdict still
   contains noisy rows and a 1K preallocated slowdown despite unchanged numerical source.
   It is not an all-canary acceptance pass. Three focused core regressions now protect
   final-view reclamation, ordinary arena-overflow fallback and independent large-buffer
   admission with full small classes. These historical reports did not instrument
   allocation/admission causality.
   **DONE locally — ordered allocator-traffic and JS transition probes:**
   `crates/core/examples/pool_transitions.rs` uses an executable-only System wrapper,
   raw atomic snapshots and checked allocation/release deltas. Repeated-size inputs
   stay alive for the full sequence; there is no add warmup or pool reset. Full values,
   layout, independent held results and unchanged inputs are checked outside observation
   windows. Output and distinct-input payloads are bounded separately. Five tests cover
   CLI limits, allocator forwarding, counter wrap rejection and pooled/non-pooled stages;
   both core examples run under default/no-default CI and example Clippy.
   `benchmarks/add-layers.mjs --sequence` preserves 2..16 ordered stages, repeated sizes,
   fresh fixtures/calibration, explicit zero-based stage identity and the existing
   whole-process RSS guard. Its parser/order/failure tests preserve legacy `--size`
   behavior. JS timings are post-transition, not cold allocation latency; Rust counts
   are process-wide request traffic, not pool hits, live bytes, RSS or protected proof.
   **Transition capture and admission regression coverage DONE locally:** the next
   observations and candidate implementation are recorded below. Broader layout probes were
   still missing at that observation; their executable coverage is now DONE above. Matched
   JS transition timings and an accepted product optimization remained OPEN at that point.
   Do not confuse allocator-request traffic with direct pool instrumentation, or tune
   a kernel from lifetime timings. Require 1K/100K/1M and existing canaries under the
   same lifecycle; reject regressions instead of weakening limits. Earlier noisy
   same-binary repeats are not acceptance evidence and cannot choose a crossover.

   **DONE locally — unchanged-pool request observations after `ca954d3`:** two
   fresh-process repetitions of both 100K/1M orders at 32 and 128 MiB produced
   identical per-stage allocation/release deltas. At 32 MiB, warm 100K stages still
   requested 30,411,656 allocation bytes while warm 1M stages needed only 288
   metadata bytes. A separate 131073/1M/1M sequence reproduced large-bucket pollution:
   every 1M stage requested 32,000,288 bytes because smaller large entries blocked
   return admission. Original reports and exact baseline binaries are preserved under
   ignored `benchmarks/reports/local/2026-09-05-surplus-*`, not protected baselines.
   The focused full-policy nine-case baseline and 12-round layer transitions completed,
   but noisy rows prevent all-canary acceptance.
   **DONE locally — historical bounded-surplus candidate (`7d6b253`) implementation and correctness coverage:** `pool.rs`
   preserves eight baseline slots per bucket, lends unused capacity to at most 64
   entries per explicit class, reclaims only above-eight surplus for protected admissions,
   and keeps the original 83,853,312-byte per-pool bound. Large takes use best-fit;
   full large buckets can upgrade their smallest eligible entry. Regression coverage
   checks exact accounting, count/byte limits, protected admissions in both orders,
   large-bucket pollution and mixed-size best-fit, nested merges, final-view return
   on another thread, and impossible requests with/without an active arena. Optional
   metadata growth is fallible before eviction; allocation-failure injection is not tested.
   Verification: 737 core unit tests plus 19 integration tests with default features;
   734 plus 19 without defaults; nine example tests in each mode; complete native and
   forced-Wasm suites each pass 68 files / 3,738 tests after rebuilding the candidate
   native addon and all three Wasm flavors. Workspace/example Clippy and formatting pass.
   Cleanup verification also passes 92 diagnostic and 44 comparison-harness tests,
   public API/declaration/isolation checks, public typechecking, documentation claims
   and 408 local documentation links. Generated artifacts and diagnostic reports stay ignored.

   **DONE locally — historical `7d6b253` allocator-request comparison:** both workload orders at
   32/128 MiB repeated twice with identical request/release deltas. At 32 MiB, warm
   mixed 100K allocation bytes fell from 30,411,656 to 2,952 (metadata only); warm 1M
   remained at 288. At 128 MiB, warm mixed 100K fell from 158,347,000 to 147,861,240
   bytes (6.62%); warm 1M remained at 64,001,152. In the near-class-edge pollution
   sequence, the first 1M stage still allocates 32,000,288 bytes, but subsequent stages
   now require 288 rather than repeated payload allocations. Cold payload requests are
   unchanged. These are request-byte reductions, not throughput or RSS savings.

   **Acceptance OPEN — performance warning and idle-memory trade-off:** the nine-case
   local verdict has unstable rows and a 14.0% preallocated-add/1K slowdown with both
   MAD values below 1%. Fresh two-case pairs preserve the warning: one is noisy; the
   reverse-build-order pair shows 100K allocating add +31.68% stable / +32.99%
   experimental, but 1K preallocated add -36.26%, all with within-run MAD below 5%.
   These are diagnostic observations, not an accepted speedup or an established cause.
   Both native and auto-selected Wasm alpha memory checks pass unchanged coarse limits.
   Native absolute post-GC RSS nevertheless rises from 73,723,904 to 118,038,528 bytes
   (+42.26 MiB / +60.1%); absolute sampled peak changes by only +0.09%. Warmer baseline
   retention masks part of this cost in growth-only reporting. Wasm post-GC RSS is
   approximately unchanged. The candidate is committed for further evaluation, not
   approved as a no-regression optimization; R5.1-B remains PARTIAL.

   **DONE locally — preallocated call trace and metadata optimization (2026-09-06):**
   the 1K warning also reproduced without a preceding 100K case. The measured
   `experimental.addInto` path crosses `js/loader.ts`, `src/lib.rs` and
   `crates/core/src/ufunc.rs`; distinct preallocated inputs/output do not take or
   return pool buffers during timing. Equal-shaped calls previously built three
   metadata vectors. They now borrow existing metadata, retaining checked shape
   arithmetic, error precedence, shared-output snapshots and integer atomicity.
   New core tests cover float32/float64/mixed dtypes, all five binary operators,
   offset/reversed output and input views, sentinels, scalar/empty/multidimensional
   shapes, shared reads and unchanged output on validation errors. The separate
   `preallocated_allocations.rs` executable observes zero heap requests at 1/1K/100K
   for the explicitly aligned, warmed, uncontended f64 path; its recorder is
   positive-controlled and tested/linted in CI with default/no-default coverage.
   Removing the allocations does not establish the cause of every earlier timing warning.

   **DONE locally — focused follow-up; full-order acceptance OPEN:** the completed
   nine-case borrowed-metadata report (`2026-09-05-prealloc-borrowed-*`) shows 1K
   preallocated add +69.92% versus the pre-change pool candidate but 100K -30.21%,
   with low MAD and nearly unchanged peers. Preserve the regression signal and
   unstable canaries. September 6 pairs using that same pre-change package snapshot
   (`81f66fcd`) versus the borrowed-metadata artifact (`5e6d9e63`) repeat only 1K/100K with
   reversed run order. At 100K the deltas are +1.03% and +0.12%, both builds below
   1.2% MAD. The first 1K baseline is noisy; the second pair observes +44.90% with
   MAD below 0.7%. Original inputs and verdicts remain ignored under
   `benchmarks/reports/local/2026-09-06-prealloc-cleanup-*`. These diagnostics do
   not dismiss the full-order warning, explain cross-process variation, establish
   protected speed floors or remove the earlier pool idle-RSS cost.

   **DONE locally — complete-order follow-up after `c21210c`:** two fresh full
   add-plus-canary pairs compare the same `81f66fcd`/`5e6d9e63` binaries in both
   run orders. Preallocated 100K changes are +4.72% and -8.74%, both within the
   unchanged local 10% floor and below 5% MAD; peers also fall about 8–9% in the
   slower second pair. Preallocated 1K improves +50.52% and +20.72%. Other rows
   remain unstable, so this is neither an all-canary pass nor proof of a hardware
   cause. Preserve the earlier -30.21% report and new
   `2026-09-06-prealloc-full-order-*` inputs/verdicts. No numerical-loop change is
   justified by a slowdown that these repeated orderings did not reproduce.

   **DONE locally — quantized capacity and bounded idle-surplus implementation/coverage:**
   `pool.rs` retains the original coarse buckets and eight protected positions, but rounds fresh
   medium capacities in 16 KiB steps and caps explicit surplus at 32 MiB within the
   original total ceiling. It uses capacity-checked best-fit, retains an
   exact-normalized LIFO fast path, accounts for swap-remove promotion using the
   promoted buffer's actual capacity, and allows strict protected-slot upgrades
   when a larger return cannot append. Protected positions are not necessarily
   the largest eight capacities; tests characterize that transition explicitly.
   The v1 same-class failure is repaired by strictly larger same-bucket surplus
   replacements using one or two smaller victims. Both caps, metadata-reserve
   rejection, final-view and arena behavior remain covered. Verification passes
   756/753 default/no-default core unit tests plus 21 integration tests per mode,
   including 37 pool tests; rebuilt native and forced-Wasm suites each pass
   68 files / 3,738 tests. All three Wasm flavors build; Clippy, formatting,
   API/declaration/isolation, adapter and public type checks pass.

   **DONE locally — request-counter reassessment; acceptance OPEN:** seven profiles
   per version repeat twice with identical request/release deltas. V2 preserves
   the main 100K/1M improvements (warm 100K at 128 MiB: 147,861,240 to 108,392,184
   requested bytes) and fixes the v1 warm 131072-element deficit (18,876,672 to
   2,304 bytes). Both same-class orders still incur one extra 802,816-byte warm
   100K payload request under the tighter cap. Preserve this trade-off and all
   `2026-09-06-quantized-before-*`, `-v1-*` and `-v2-*` observations; do not mark
   the policy accepted from allocation reductions alone.

   **DONE locally — matched timing and memory observations; acceptance OPEN:** two
   nine-case full-policy pairs compare `5e6d9e63` against `a28b2f28` in opposite
   run orders. Allocating 100K medians improve 35–42%, but candidate MAD is 11–18%,
   so no speedup is accepted. Preallocated 100K is -26.72% / -8.07%, and 1K is
   -8.67% / -16.03%, with low within-run MAD. Both verdicts preserve regression
   warnings; no all-canary pass is claimed. Two native memory observations reduce
   absolute post-GC RSS from 118.39–118.52 MB to 107.61–107.87 MB. Wasm rises from
   118.69–118.94 MB to 119.99–120.05 MB. All eight old/new alpha health checks pass
   unchanged limits, but these are local diagnostics, not protected acceptance.

   **DONE locally — focused warning and call-seam isolation:** two canonical 1K/100K
   pairs compare the same `5e6d9e63` / `a28b2f28` packages with 12 rounds, 150 ms
   targets and opposite run orders. The 100K warning reproduces without the full
   allocating prefix (-25.20%), but the reverse-order pair is +0.38%; 1K is +22.94%
   / -8.32%, with all these rows below 1.5% MAD. Preserve
   `2026-09-06-quantized-isolation-*`; low within-run noise does not establish
   repeatability across processes. Corrected schema-2 add-layer pairs use direct
   `experimental.addInto`, canonical fixtures shared with raw, no allocating-add work,
   full-output poisoning and selected-package fingerprints. At 100K both seams improve
   2.85–5.32% in these separate observations; 1K shifts in the same direction at both
   seams (+21–25% then about -4%). These `2026-09-06-layer-isolation-*` reports do not
   explain or invalidate the canonical loss. Historical schema-1 probes are not matched.

   **DONE locally — bounded core placement probe and repeated observations:**
   `crates/core/examples/preallocated_layout.rs` varies six logical residue triplets
   using 18 simultaneously live byte-owned arrays, not changed allocator ownership.
   Full values/padding and distinct storage are checked before/after timing; relative
   lock order is recorded independently. Three release-executable runs (`814e3644`,
   12 rounds, 50 ms, 1K/100K) all pass correctness and reach their targets. At 1K,
   `[0,0,8]` takes about 127–128 ns versus 72–77 ns for the other placements, despite
   changing lock orders. At 100K, medians span 13.6–28.4 microseconds and two rows
   exceed 5% MAD. Preserve `2026-09-06-preallocated-layout-r1/r2/r3.json`. This identifies
   a repeatable narrow diagnostic case, not a physical-page/hardware cause or proof
   that the Node addon regression has the same origin. Broader executable coverage is now
   DONE above; analysis of that coverage and product performance acceptance remain OPEN.

   **DONE locally — output-peeling experiment assessed and rejected after `756b97e`:**
   original executable/source snapshots were retained before edits. A scalar prefix
   inside the AVX2 function improved the shifted 1K placement but lost 26–31% throughput
   on the other five placements in opposite-order pairs. Resetting the suffix loop
   did not remove that loss; a vector-endpoint-only change showed no clear gain.
   Combining peeling with an explicit endpoint reduced, but did not eliminate, the
   penalty. With the same expanded runner on both sides (`323114c3` original versus
   `1877c1e6` candidate), two pairs show shifted 1K +30.47% / +31.12% but the other
   five placements -11.04% to -13.79%, all below 0.7% MAD. The 100K placement results
   also vary substantially between processes; they are not causal hardware evidence.
   A separate offsets profile at 7/31/999/1001 elements finds shifted-output gains
   around 28–37%, but an already aligned short-output case loses about 11%.
   None of these in-callee variants passes preservation, so `ufunc.rs` is byte-restored.
   No candidate native/Wasm rebuild or cross-library speedup is claimed. Preserve all ignored
   `2026-09-06-add-align-*`, `-add-vector-end-*` and `-add-offset-before-*` artifacts
   and reports; do not select only favorable placements or relax the loss floor.

   **DONE locally — broader placement and ownership regression coverage:**
   `preallocated_layout.rs --layout-set offsets` adds six shifted-input/output triplets
   while `baseline` preserves the original six. Reports identify the set and runtime
   AVX2 availability; both matched expanded-runner artifacts report AVX2 available.
   `crates/core/tests/preallocated_add_placements.rs` covers pairwise-independent
   mod32 residues, empty/short/vector-tail/neighboring-1K sizes, 25 special-number cases,
   sentinel storage, shared reads and exact/overlapping/disjoint output views.
   Alias expectations are captured before writes; output validation decodes the exact
   backing span instead of relying on a potentially truncated converter zip.
   All 756/753 default/no-default core unit tests plus 27 integration tests per mode
   pass, as do 17 example tests per mode, workspace/example/test Clippy and formatting.
   Cleanup verification also passes 68 files / 3,739 tests in each of the native and
   forced-Wasm suites, 103 diagnostic and 44 comparison tooling tests, documentation
   claims, all 410 checked local links and diff hygiene. These backend tests use the
   unchanged product artifacts, not an accepted alignment candidate.
   No-default features disable Rayon, not AVX2. Broader stride/matmul performance
   coverage analysis and controlled acceptance remain OPEN; the wider executable catalog is
   now DONE above.

   **DONE locally — initial safe-wrapper-only follow-up measured; acceptance OPEN:**
   candidate `5cda93c2` leaves `binary_f64_add_into_avx2` unchanged and peels only in
   `binary_f64_add_into`. With baseline `323114c3` and the same diagnostic source,
   opposite-order 1K/100K pairs show shifted 1K +30.43% / +31.75%, while the other
   1K placements range from -3.55% to +6.05%. One 100K `[0,0,32]` result is -48.30%
   with 9.49% candidate MAD, then -0.54% in the other pair; keep the unstable result.
   One offsets-set pair at 7/31/999/1001 has no short-case loss above 1.65% and shifted
   neighboring-1K gains around 30–35%. Correctness and zero-allocation tests pass.
   Preserve the source/executable in `2026-09-06-add-wrapper-align-artifacts` and all
   six `2026-09-06-add-wrapper-align-{before,candidate}-{main-r1,main-r2,offsets-r1}.json`
   reports under ignored local reports. The production kernel is restored byte-for-byte
   for the diagnostic/test commit. This candidate is promising, not rejected or accepted;
   no candidate addon/backend/memory acceptance checks have run.

   **DONE locally — opposite-order offsets repeat and additional 100K checks:** ten
   further reports after `db4fa49` retain the unchanged `323114c3` / `5cda93c2` pair.
   Offsets r2 confirms about 31–34% shifted neighboring-1K gains; the worst short-case
   loss is 3.63%. Two new 1K/100K sequence pairs retain shifted 1K gains of 31.78–32.87%
   and shifted 100K gains around 25%, but sequence r4 loses 17.09% at aligned 100K
   `[0,0,64]` with 0.73% candidate MAD. Two separately labeled 100K-only pairs show no
   loss over 4.41%; their shifted case is near-neutral and far slower in absolute time
   on both builds. Do not mix these size-order profiles or infer a hardware cause.
   Reports use `2026-09-06-add-wrapper-align-{before,candidate}-{offsets-r2,main-r3,main-r4,100k-r3,100k-r4}.json`.
   The candidate still fails to establish preservation; the production kernel remains
   unchanged and no candidate addon/backend/memory acceptance run is justified yet.

   **DONE locally — fixed-CPU separation of the size-order warning after `43564c2`:**
   eight fresh observations use unchanged executable identities with parent affinity
   established before child launch and observed child mask `1`. Forward/reverse pairs
   preserve the 100K `[0,0,8]` split: about 19.41/20.82 microseconds before and
   15.60/15.66 after in the 1K-then-100K sequence, versus 108.59–121.15 before and
   116.79–117.47 after in isolated runs. This rules out CPU migration as the sole
   explanation, not a hardware cause or the earlier stable loss. Preserve
   `2026-09-06-add-fixed-cpu0-{before,candidate}-{sequence-r1,sequence-r2,isolated-r1,isolated-r2}.json`;
   each wrapper retains original JSON stdout and executable/source/process/affinity
   metadata. Fixture setup/drop, temporary snapshots and retained report formatting
   also differ between size orders; separate those before another kernel hypothesis.

   **DONE locally — untimed setup/placement separation:** `preallocated_layout.rs`
   now accepts singleton `--prepare-size N` and reports its contract, higher virtual
   residues, data-pointer ordering and exact string-encoded pairwise byte distances.
   Its 11 functional tests pass with default/no-default features, including release of
   all 18 preparation fixtures before measured setup. Six fixed-CPU observations from
   the new `30c22e19` executable retain the unchanged production kernel. Prepared
   shifted 100K is 19.87/19.59 microseconds versus 20.14/19.70 after a timed 1K stage;
   a long prior timed loop is not required. Isolated runs are 35.55/116.57 despite low
   within-run MAD and equal relative left/output distance (2097160 bytes). Prepared
   and sequence instances use distance 1605640. Neither a single virtual distance nor
   low within-run noise establishes the cause or repeatability. Preserve
   `2026-09-06-layout-prelude-artifacts` and `2026-09-06-layout-prelude-{isolated,prepared,sequence}-{r1,r2}.json`.

   **DONE locally — unconditional 16-element blocked Add experiment rejected:**
   candidate `87ff9504` (kernel `2f39db74`) and baseline `30c22e19` (kernel `afe6a187`)
   use the same `0880b962` diagnostic source. There are three fresh before/candidate
   pairs for each isolated, prepared and sequence profile (12 rounds, 50 ms), plus
   two offsets pairs at lengths 7/31/999/1001 (12 rounds, 20 ms). All 22 complete
   fixed-CPU reports pass full guards and reach their targets. Isolated shifted 100K
   gains 2.74–2.80x throughput, but aligned `[0,0,0]` loses 2.73–4.77% in every main
   profile pair. One isolated `[0,0,64]` case loses 55.7% (31.98 versus 14.18
   microseconds, MAD 0.62/0.29%); low within-run noise does not excuse that unfavorable
   process. Sequence/prepared shifted results do not consistently gain. Preserve
   `2026-09-06-add-block16-artifacts` and the 22
   `2026-09-06-add-block16-{before,candidate}-{sequence-r1,sequence-r2,sequence-r3,isolated-r1,isolated-r2,isolated-r3,prepared-r1,prepared-r2,prepared-r3,offsets-r2,offsets-r3}.json` reports.
   Preserve the separate truncated `offsets-r1-candidate.capture-failed.json` as
   unusable, not a valid timing report. Expanded special-value/shared-read/alias
   tests at 9/17/33 pass with default/no-default features and remain in source.

   **DONE locally — shifted-output-only block16 follow-up rejected after `e12e2a5`:**
   source `c9013f17` rebuilds to executable `b8d21328` with the unchanged `0880b962`
   diagnostic. Eight fixed-CPU reports comprise two opposite-order sequence pairs and
   one pair each for isolated and prepared 100K. Aligned 1K loses 24.78–30.37% in both
   sequence pairs (all these rows below 1.3% within-run MAD); 100K also has losses over
   10%. The isolated shifted case gains 2.78x, not preservation. This decisive screen
   justifies stopping before additional placement/profile repetitions or addon builds.
   Preserve `2026-09-06-add-shifted-block16-artifacts` and
   `2026-09-06-add-shifted-block16-{before,candidate}-{sequence-r1,sequence-r2,isolated-r1,prepared-r1}.json`.
   The original production kernel is restored exactly. Reusing its loop in a modified
   function did not preserve its throughput; do not repeat this dispatch unchanged.

   **DONE locally — fixed-cardinality pool diagnosis; policy acceptance OPEN.** The old
   32 MiB auto-budget same-class profile retains 41 outputs at 100000 elements but only
   32 at 131072, mixing capacity rounding with live-result count. In
   `crates/core/examples/pool_transitions.rs`, fixed batches 8/32/40/41/42 were run with
   `--budget-mib 64 --cycles 2`, both `100000,131072,100000` and the reverse sequence,
   two fresh processes per side/profile, plus isolated 100000 and 131072 controls
   at batch 41. Both sides use matching `e12e2a5` sources: baseline overrides
   only `crates/core/src/pool.rs` with `7d6b253`, while v2 retains the current policy.
   All 48 reports pass, with identical allocation/release deltas in all 24 repeat pairs.
   After both capacities have appeared, batches through 40 need only metadata; at
   41/42, v2 needs one/two 802816-byte warm small payloads and one/two 1-MiB large
   payloads, while before needs none. Isolated 100K at batch 41 has no warm payload
   miss, but isolated 131072 does. The first small-to-large transition also allocates
   every larger v2 output. This explains the remaining counter trade-off without
   establishing its latency or memory acceptability. Eight protected
   1 MiB slots plus 32 MiB surplus can retain forty such buffers; misses above that
   count are not automatically defects. Do not enlarge either cap to hide the boundary.
   Use distinct Cargo target directories for the two archived source trees: a shared
   target reused the before executable for v2 during this preparation, before any run.
   Preserve that invalid artifact; only isolated-target executables `17fd7955` and
   `ff68a1c6` were run. Source snapshots, identities, local runner and raw reports remain
   under `2026-09-06-pool-cardinality-*` in the ignored local report directory.
   If needed after locating the count transition, test 100352/100353 at the 16 KiB
   quantum and 131071/131072/131073 at the explicit/large bucket boundary.

   **DONE locally — unwarmed retained-burst diagnostic implementation/coverage:**
   `crates/core/examples/add_lifetime.rs` now accepts `--cold-sequence ... --batch N`:
   explicit ordered sizes and batch, persistent
   validated inputs, no allocating-add preflight, separate allocation/destruction
   windows, complete output validation outside both windows, and fresh-process repeats.
   Existing warm modes remain unchanged. Setup still affects process state; only the
   first measured stage lacks an earlier Add burst, not a pristine allocator or cache.
   Bounds are 16 stages, 64 results and 64 MiB each for output and distinct input-pair
   payload; incompatible warm flags and zero-duration windows fail closed. All seven
   example tests pass with default/no-default features, including exact Add call counts,
   weak-owner lifetime checks, post-release input validation and bounded parsing.
   Both focused Clippy modes pass; all 23 diagnostic-example tests pass in both modes.

   **DONE locally — cold allocation/release capture; policy acceptance OPEN:** 48
   reports cover batches 40/41/42 in both six-stage orders plus isolated batch-41
   controls, three fresh processes per side/profile. Separate fresh target builds
   use identical diagnostic `82b27d07` and pool-only before/v2 differences; executables
   are `5f7ed1f1` / `8b581c04`. All reports pass correctness on one Rayon thread with
   CPU0 affinity established before launch. In forward order, median combined
   allocation/release improves 18.7–29.9% for first 100K but costs 197.8–203.7% more
   on the first 131072 transition; later batch-42 stages also have higher medians.
   Significant fresh-process outliers remain (including v2 141.223 ms reverse-b42
   stage 1 and 10.415 ms forward-b41 stage 2; indexes are zero-based). Keep every
   original window and range; these observations do not establish accepted speed
   floors or causality for noise. Local `2026-09-06-pool-cold-*` artifacts/reports
   and summary preserve raw values, median/MAD/ranges and source/executable identity.

   **DONE locally — exact retained-count JS control:** `benchmarks/add-layers.mjs`
   accepts `--batch 1..256` only with explicit `--allocation allocate --retention batch`.
   Every ordered stage must fit its payload budget, and unused `--target-ms` fails.
   The opt-in path skips calibration but preserves two-output pre/post correctness
   checks, ordered stages, balanced layer/round schedule, GC and RSS guards. Its
   `native-add-layers-fixed-batch-v1` policy records exact count and null target;
   automatic mode keeps the prior `native-add-layers-v2` behavior/report shape.
   All 26 `benchmarks/add-layers.test.mjs` tests pass, including real timed-helper
   call counts across repeated stages/layers, no fixed-path calibration, unchanged
   defaults, budget/parser/contract boundaries and validation/GC/RSS failures.
   The sequence parser stops at the first overflow token. Developer docs and
   validation ownership are synchronized. This is post-transition timing, not the
   core cold contract or full-burst JS/N-API value/independence proof.

   **DONE locally — matched native builds and capture:** separate fresh build targets
   use b2af5aa sources on both sides, replacing only baseline `pool.rs` with 7d6b253.
   The `2026-09-06-pool-fixed-native-*` packages, host record, runner, 48 fixed-count
   layer reports, six full alpha memory reports and all receipts are preserved.
   Original-byte identity checks and recomputation of all 720 layer summaries pass.
   Three processes per side/profile cover batches 40/41/42 in both orders and isolated
   batch-41 controls. A low-MAD reverse-b42 raw Add case loses 14.51% throughput;
   median after-GC RSS saves 9.883 MiB while sampled peak is essentially unchanged.
   See `docs/performance-catch-up-plan.md` for identities, exact values and noise
   limits. All memory reports pass unchanged alpha budgets, but the host was not
   quiet and the unused Wasm fixture is not source-matched backend evidence.

   **DONE locally — matched native canary capture:** all six full-round, nine-case
   reports and receipts in `2026-09-06-pool-fixed-native-canaries-*` pass original-byte
   identity and lifecycle/schema checks. The three pairwise verdicts and repeated
   statistics preserve 162 measurements / 1,944 rounds. Only one of 14 ndarx rows
   passes all within/across-process MAD checks; even that row has a 20.14% baseline
   max/min spread. Preallocated 100K warns at -21.76% aggregate throughput but is not
   repeat-stable. The live preflight again records a busy host. This completes capture,
   not preservation or a safe rollback decision; no production pool change follows
   from the unstable canaries. `docs/performance-catch-up-plan.md` records the details.

   **DONE locally — bounded, truthful collector metadata:** `benchmarks/environment.mjs`
   now performs one awaited PATH compiler probe with a 5-second execution timeout and
   64 KiB output cap. Ordinary confirmed failures remain unavailable; cancellation or
   unconfirmed cleanup stops collection. All eight callers await it. Raw declarations
   preserve unset/empty/encoded values, and compared flag/feature strings carry the
   explicit `collector-process-v1` scope. They do not infer artifact build flags from
   the collector environment or current Cargo configuration. Existing regression,
   local and protected condition owners reject legacy/new scope mismatches without
   changing the protected envelope schema or rewriting original reports. Eight focused
   tests, the 150-test diagnostic suite, 44 comparison tests, three link tests and a
   real native metadata smoke pass. Developer documentation and validation ownership
   record the boundary; smoke timings are not performance evidence.

   **Q2 evidence packet (conditional template for a future candidate; cap34
   stopped at its preliminary screen):**
   establish and record quiet-host conditions, then
   repeat `bench:local -- --operation add --canaries --mode full --skip-python
   --threads 1 --package-root <preserved-package>` for both matched native packages,
   with three fresh processes per side, alternating package order and a fresh evidence
   namespace. This selects allocating/preallocated Add at 1K/100K/1M plus sum/concat/
   sort and supplies no new NumPy claim. This is the **initial screen, not the complete
   preservation matrix**: the four default canaries do not cover every active requirement.
   If the screen passes, collect three matched pairs for the five missing cases separately:

   ```powershell
   npm run bench:local -- --case sum/float64/scalar-result/100K --case sum/float64/scalar-result/10M --case cumsum/float64/allocate/1M --case cumsum/float64/preallocate/100K --case cumsum/float64/preallocate/1M --mode full --skip-python --threads 1 --package-root "<snapshot>" --output "<fresh-q2-extended-r1.json>"
   ```

   Do not add `--operation add` to this follow-up: different selectors intersect.
   Both selections must pass the repeated comparator and control review; no Q1 report
   certifies preservation for a package whose pool policy has since changed. Keep the
   additional fixed-count/placement profiles and memory checks below; do not widen the
   global `--canaries` set or rerun already-covered cases as a second full inventory.
   Both packages must come from the current Q1
   source state with only the declared pool-policy difference, identical build features
   and the same runner/metadata contract. Reuse immutable packages only when those
   source/build conditions and their native/JS bytes are verified; byte identity alone
   does not make a historical package current. A Q1 product fix requires rebuilding
   both sides. Do not reuse occupied report paths. Repeat
   affected fixed-count profiles under the active plan's bounded retry rule, without
   discarding earlier reports or repeating indefinitely to obtain a pass. Do not
   combine reports across a collector-metadata contract change. Inspect ranges as well
   as the 5% within/across-process MAD gates and keep the 90% throughput floor.
   Keep JS post-transition latency distinct from core cold windows and compare
   absolute sampled peak/after-GC memory as well as unchanged alpha growth limits.

   Reject acceptance on unresolved preservation/memory failures. Use the complete
   evidence to retain or revise `pool.rs`; do not raise the established per-pool
   83,853,312-byte ceiling or hide the batch-41/42 boundary with changed workloads.
   The 16 KiB quantum and 32 MiB surplus limit are still experimental. Reconstructing
   the `7d6b253` retention policy on current source is a possible rejection of v2,
   not automatic acceptance of the older policy, and costs the measured idle-memory
   saving. Do not replace the whole `pool.rs` with that historical file: preserve
   subsequent TLS-teardown/cache-borrow safety fixes on both sides. Any production
   revision requires fresh native and Wasm builds, pool tests, both complete backend
   suites, repeated counter/cold profiles, matched canaries and memory observations.

   Future Add hypotheses must pass guards/aliases and both placement sets, then at
   least three fresh processes for isolated/prepared/sequence profiles and short/tail
   canaries before addon acceptance. Inspect across-run variation, not only each MAD;
   do not alter fixtures to remove unfavorable instances or claim a hardware cause
   from virtual addresses. Keep the rejected wrappers/in-callee loops out of production.
   Only after preservation should a candidate advance to native focused/full-order
   canaries, both backend suites and memory checks. Keep scalar fallback and ownership
   semantics unchanged; avoid duplicated vector kernels.
   Rebuild both original-kernel baseline and candidate before addon comparisons: the
   old quantized-v2 native snapshot matches the current addon bytes but lacks a retained
   `ufunc.rs` source snapshot and cannot establish that source comparison by itself.
   Keep the existing floors/caps and historical reports. Controlled retained evidence
   and reviewed memory budgets remain OPEN.

##### R5.1-B4 — Accept controlled evidence and activate protection (external execution OPEN)

1. Select and record the host, CPU topology, OS, power/thermal/background-load procedure,
   exact Node/Rust/Python/dependency versions, compiled backend/features and observed thread
   pools. Configuration is not proven by a runner label or an environment declaration. No
   accepted host/baseline record is tracked at this audit; external setup was not inspected.
2. Capture at least three full fixed-one-thread and three inherited-thread observations for
   native, each claimed Wasm flavor and repeat-memory workloads from one retained baseline
   build. Preserve each run's measurements, UUID, timestamps and digests. Reject decision rows
   above 5% MAD at either level, investigate the cause and repeat under the same declared policy.
3. Review the original reports and explicit policy/budgets in a change separate from the code
   they will assess. Store the accepted manifest and immutable evidence under
   `benchmarks/baselines/` (or digest-bound durable artifact storage). Future candidate reports
   must be separate outputs; do not require freshly captured evidence to appear committed before
   it can be reviewed. Keep baseline inputs immutable during a comparison.
4. Run B2 against a later retained candidate, prove pass and intentional-regression fixtures,
   then activate the reviewed beta gate. Record the host, review, source/archive/report
   identities and workflow run in `docs/benchmarking.md`, `docs/performance-catch-up-plan.md`,
   `docs/releasing.md`, `ROADMAP.md` and the baseline README. Product backend changes also update
   `docs/architecture.md` and runtime diagnostics. Alpha snapshot completion alone is insufficient.

**Done when:** validated retained candidate and baseline reports are comparable, all required
native/flavor/memory decisions pass the reviewed stability and regression policy, and CI retains
the exact verdict and inputs. A green legacy schema-2 checkout gate cannot satisfy this exit.

#### R5.2 — Work through the measured kernel backlog

**Status: local diagnosis/fixes/candidate evaluation OPEN; protected performance acceptance
requires R5.1-B4.** Follow Q1–Q5 at the top of this plan, not the historical table order.
Use stable matched local evidence and correctness/memory preservation to keep or reject a
diagnostic candidate; record performance acceptance OPEN until the exact retained build passes
B2/B4. Noisy experiments cannot justify a new kernel, crossover, dependency or thread policy.
Do not wait for external release authority to fix a reproduced product or harness defect.

| Priority target | Change only after layer profiling | Primary source owners | Required preservation evidence |
|---|---|---|---|
| Reduction reliability — first | Explain current sum 100K/1M/10M behavior in isolated versus post-Add runs; separate scalar dispatch, validation/materialization, finalizer/history, threading and the core loop before changing algorithms. | `benchmarks/comparison-report.mjs`, `comparison-lifecycle.mjs`, `js/stable-api.ts`, `js/api.ts`, `js/loader.ts`, `src/lib.rs`, [`crates/core/src/reduce.rs`](crates/core/src/reduce.rs). | Raw/experimental/stable scalar agreement, axis/keepdims/empty/NaN/dtype/layout correctness; three-process stable sum/control observations and unchanged Add/join/cumsum/memory canaries. |
| Pool trade-off — second | Resolve the measured retained-batch loss and absolute idle/peak RSS together, using current matched builds with only pool policy changed. Do not add another loop/placement experiment first. | `crates/core/src/pool.rs`, `ndarray.rs`, `ufunc.rs`, `benchmarks/add-layers.mjs`, existing core examples and `benchmarks/memory-check.mjs`. | Batches 40/41/42, reverse-b42/131072, both size orders and extended canaries; keep/simplify/revise decision with no unexplained >10% loss. |
| Matmul | The local native default now selects only faer GEMM; retain nalgebra decompositions and the portable GEMM/128-row policy for standalone core/Wasm and as a comparison control. Validate 64/128/256/512/1024, tall/wide/batched shapes and inherited threading before a broader backend claim; never wrap a self-threading backend in outer Rayon. | [`crates/core/src/blas.rs`](crates/core/src/blas.rs), [`crates/core/src/tuning.rs`](crates/core/src/tuning.rs), [`benchmarks/linalg.bench.ts`](benchmarks/linalg.bench.ts), root/core Cargo manifests, `src/lib.rs`, `crates/wasm/src/lib.rs`, `js/loader.ts`, and `js/diagnostics.ts`. | Native/Wasm correctness and supply-chain/package smokes. Full-faer candidate's fixed 256/512 local >=80% of NumPy and stable >=95% of experimental DONE; one exact narrowed-default diagnostic confirms the local floor. Multi-process confirmation, inherited MAD <=5%, other-platform archives, pinned retained NumPy comparison, and protected add/reduction/join/memory preservation remain OPEN. |
| Allocating add / `astype` / materialization | Separate facade, adapter, allocation, core kernel, and result-wrap time; remove a copy only with preserved storage layout ownership and general fallback behavior. | [`js/stable-api.ts`](js/stable-api.ts), `src/lib.rs`, [`crates/core/src/ufunc.rs`](crates/core/src/ufunc.rs), [`crates/core/src/ndarray.rs`](crates/core/src/ndarray.rs), [`crates/core/src/pool.rs`](crates/core/src/pool.rs), and dtype/cast core owners. | Same-shape/broadcast/strided/aliasing/integer/Wasm tests; protect the strong 1M add canary and the bounded-memory check. |
| Concatenate | Measure pair snapshot, list marshalling, allocation, lock order, and copies; consider an internal two-source adapter only if marshalling dominates, always delegating to the same core operation. | `js/stable-api.ts`, `src/lib.rs`, `crates/wasm/src/lib.rs`, [`crates/core/src/concat.rs`](crates/core/src/concat.rs). | Axis/promotion/strided/empty/aliasing/multi-input tests; stable bulk >= matched JavaScript baseline and >=95% of experimental. |
| Sort | Separate finite scan, copy, comparator, parallel sort, storage construction, and wrapping; retain NaN-last/signed-zero semantics before a finite fast path or dependency. | [`crates/core/src/sort.rs`](crates/core/src/sort.rs), `ndarray.rs`, `pool.rs`. | Exact ordering/membership/axis/dtype/allocation tests; 1K canary and memory remain protected. Keep it experimental until it earns a contract decision. |
| Indexing | First build fair `take` cases with the same source/index/allocation contract; only consider a typed-index binding when marshalling demonstrably dominates. | `js/stable-api.ts`, `src/lib.rs`, `crates/wasm/src/lib.rs`, and the relevant core indexing path. | Negative-index/bounds/axis/snapshot tests; no public `Int32Array`/`BigInt64Array` shortcut solely for a benchmark. |
| Wasm fallback | Measure each scalar/SIMD/relaxed-SIMD flavor separately and separate conversion/wrapping from core execution; prefer shared-core or SIMD compilation before a Wasm-only kernel. | `crates/wasm/src/lib.rs`, shared core kernels, [`scripts/build-wasm.mjs`](scripts/build-wasm.mjs), `js/loader.ts`, [`benchmarks/wasm-report.mjs`](benchmarks/wasm-report.mjs), [`benchmarks/wasm-report-worker.mjs`](benchmarks/wasm-report-worker.mjs). | All shipped flavors pass the full root contract and package smoke; improve add/take/matmul without hurting reductions, memory, scalar fallback, or loading. |

For the indexing row, first add the matched `take` workload to
[`benchmarks/comparison-cases.json`](benchmarks/comparison-cases.json),
[`benchmarks/comparison-schema.mjs`](benchmarks/comparison-schema.mjs),
[`benchmarks/comparison-report.mjs`](benchmarks/comparison-report.mjs), and
[`benchmarks/numpy-baseline.py`](benchmarks/numpy-baseline.py), with schema failures in both
benchmark schema tests. Preserve public behavior with
[`tests/spec/advanced-indexing.test.ts`](tests/spec/advanced-indexing.test.ts),
[`tests/spec/public-array-contract.test.ts`](tests/spec/public-array-contract.test.ts), and
cross-validation before profiling the gather/output core path. Local work follows the active
plan's graduated validation: focused owner tests during iteration; full-policy target and
required preservation/memory evidence plus affected complete correctness suites before
retaining a candidate; the full canonical scorecard at the stated milestone, not every edit.
Protected release acceptance additionally requires the same retained candidate's canonical
comparison, required native/Wasm scopes and reviewed memory/regression gate. External B2/B4
authority is not a prerequisite to a local candidate decision. A fast benchmark alone is
not acceptance evidence at either boundary.

**Done when:** the exact release artifact has repeatable, source-matched, operation-aligned
native and per-flavor Wasm reports; protected baselines fail closed on regression; and only
measured general policies, never literal benchmark tricks, enter the codebase. The complete
matmul performance/preservation outcome is a beta gate; a backend migration or exhaustive
library comparison is required only if current-backend evidence justifies it, not merely
because the backlog names alternatives.

### R6 — Operate an alpha, then earn beta scope from evidence (P0/P1; Phase 7 and M6–M8)

**Status: OPEN.** These are operational milestones, so some owners are external systems rather
than source files. Repository changes must not pretend that a protected environment, npm
publisher, archive installation, or external user report has happened.

#### R6.1 — `0.1.0-alpha.1`

**Status: OPEN.** R3's remaining broad architecture cleanup is not an alpha prerequisite.
Local R4 is DONE. R2.1 source closure, the frozen candidate, and R1/R2.2/R2.3 exact-bundle evidence
precede the canaries; R2.4 promotion follows their success. There is no canary/publication cycle.

1. Review the already synchronized versions, changelog and limitations after R2.1-B/C. Freeze
   the full candidate SHA and complete R1/R2.2/R2.3 on that commit. Fill only evidenced items in
   [`docs/alpha-release-checklist.md`](docs/alpha-release-checklist.md); the remaining boxes stay
   open until observed. Candidate source/release-input changes require a new candidate.
   R2.1-B's report collection and alpha health checks are required; R5.1-B's controlled
   comparative performance gate is additional only if `alpha.1` makes a performance claim.
2. Give the single manifest-bound retained bundle to two independent users on different
   environments. Their reports
   use [`.github/ISSUE_TEMPLATE/alpha-canary.yml`](.github/ISSUE_TEMPLATE/alpha-canary.yml) and
   must cite the archive-manifest digest, empty-project install, documented preprocessing example,
   diagnostics, backend, Node/OS/libc, and whether they used natural native or Wasm fallback.
3. Resolve every severity-0/1 report on a new SHA and newly retained archives. Only then tag the
   candidate and manually dispatch `publish-candidate.yml` for protected `next` promotion. That path must
   download and verify the approved candidate bundle and must not rebuild or repack it. After publication,
   run [`scripts/verify-published-release.mjs`](scripts/verify-published-release.mjs) and activate
   the public install wording in [`README.md`](README.md) and
   [`docs/getting-started.md`](docs/getting-started.md).
4. Treat the protected GitHub `npm-publication` environment, all eight npm package names, the one
   approved `alpha.1` bootstrap credential, `NDARX_PROVENANCE_MODE`, and trusted-publisher/OIDC
   configuration as external-only evidence. After the first publication, configure the publisher
   for every package, revoke the bootstrap credential, and retain the post-publish JSON report;
   `latest` must never move during alpha.

#### R6.2 — Alpha operation (M7)

**Status: OPEN; starts only after the verified `alpha.1` publication.**

After R2.1-C is complete, ship at least `alpha.2` and later focused corrections through the trusted publisher only. Track
reports by contract cell/backend/platform/severity in the issue tracker; keep the user-facing
process in [`CONTRIBUTING.md`](CONTRIBUTING.md), [`SECURITY.md`](SECURITY.md),
[`docs/releasing.md`](docs/releasing.md), and the checklist. Re-run the controlled comparison and
memory report from the exact published artifact, conduct one withdrawal/forward-fix drill with
the release scripts, and use real canary workload/interchange requests to decide beta work. Do
not expand the root merely because an experimental analogue has a familiar NumPy name.

Retain an operational evidence ledger linked from `docs/alpha-release-checklist.md`: release
version/SHA, manifest digest, publication/verifier run, authentication mode, canary/application
identifier and consented environment, incident severity/resolution, and soak start/end. Keep
durable receipts beyond the candidate artifact's 30-day promotion lifetime; never extend an
expired candidate record. No secrets or personal user data belong in the ledger.

**Exit:** at least three verified alpha releases (two using OIDC, including `alpha.2`), five
external applications across three OS families and both supported Node majors, a structurally
stable supported API/error contract, and a continuous 30-day window with no open severity-0/1
issue. A new such issue restarts the window after resolution and verification. Declare actual
owner, date and evidence for each requirement; elapsed calendar time alone does not pass it.

#### R6.3 — Beta hardening (M8; acceptance after the M7 exit)

**Status: OPEN; beta acceptance is blocked by the M7 adoption and soak exit.** Evidence-driven
design, tests and implementation may proceed during alpha operation once their contract is
chosen. Do not postpone all beta engineering until the soak ends.

1. Freeze the supported-root, dtype, error, Node/OS, and SemVer/deprecation policy in
   [`PRODUCT.md`](PRODUCT.md), [`ROADMAP.md`](ROADMAP.md),
   [`docs/public-api-contract.json`](docs/public-api-contract.json),
   [`docs/tier1-compatibility.json`](docs/tier1-compatibility.json),
   [`docs/versioning.md`](docs/versioning.md), and [`docs/releasing.md`](docs/releasing.md).
   Update [`scripts/release-policy.mjs`](scripts/release-policy.mjs),
   `scripts/candidate-record.mjs`, `.github/workflows/publish-candidate.yml`, the release-channel
   checker and their tests together so beta prereleases are accepted only after that reviewed
   policy change. `release.yml` remains the non-publishing producer.
2. Complete or deliberately narrow the final nine-real-dtype matrix at its true owners:
   `crates/core/src/dtype.rs`, `crates/core/src/codec.rs`, `ufunc.rs`, `reduce.rs`, indexing and
   linalg modules, both adapters, `js/dtypes.ts`, stable declarations, and the manifest/fixture
   suites. Every promoted dtype needs exact scalar, cast/promotion, overflow, reduction,
   indexing, and round-trip behavior on all claimed backends.
3. Choose exactly one real interoperability path from alpha evidence. For `.npy`/`.npz`, create a
   dedicated checked core parser/writer module (new `crates/core/src/npy.rs` or `npz.rs`) with
   registration in the core/adapters and stable `js/interop.ts` wiring; for Arrow, promote the
   currently optional [`js/interop.ts`](js/interop.ts) path with explicit dtype/copy/error rules.
   In either case add malformed-input, size-limit, security, round-trip, native/Wasm policy, and
   NumPy/Arrow fixture tests before adding it to the root contract. Do not ship both shallowly.
4. Complete the outcome-based R3 architecture exit and R5 controlled performance/memory gates.
   Reuse the implemented notices/SBOM machinery; attach fresh candidate-specific outputs and
   available attestations, exact-package conformance on every declared platform, and the public
   withdrawal/forward-fix rehearsal. Beta requires at least three alpha releases, five external
   applications across three OS families and both Node majors, and a 30-day window with no open
   severity-0/1 issue.

**Done when:** alpha and beta are earned by retained evidence and external use, not by a version
string. `0.1.0-beta.1` remains blocked until every M8 exit in [`ROADMAP.md`](ROADMAP.md) is
attached to the exact candidate.

The key strategic change is to stop asking “How much of NumPy has a matching name?” and start asking “Which numerical Node workflows can users depend on without knowing which backend executed them?”

No repository files were changed during the original audit that produced this plan. The recovery
history was status-reconciled on 2026-08-03, and the active remaining-work map was audited again
on 2026-09-05 against `c763e61`. Implementation history belongs in [`CHANGELOG.md`](CHANGELOG.md); milestone status
must stay synchronized with [`ROADMAP.md`](ROADMAP.md) and behavior with the canonical developer
docs.
