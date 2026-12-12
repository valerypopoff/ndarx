# Execute the alpha candidate and establish competitive value

**Execution superseded on 2026-10-23:** use [plan.md](../plan.md) and
[the competitive product plan](competitive-improvement-plan.md) for current work.
This document preserves the historical candidate sequence and future release
requirements. Its old SHA-specific priorities, command counts and effort ranges
are not current instructions. A3/A4/A5 remain OPEN for the current source.

Planned 2026-09-12. **Status: OPEN.** This is the detailed forward execution plan for
the five priorities selected after the competitiveness assessment. It extends the existing
[alpha delivery plan](alpha-delivery-plan.md) and [performance queue](performance-catch-up-plan.md).
It does not reset their acceptance thresholds, observation requirements or retry budgets.

**2026-10-11 execution order:** No independent testers are currently
available. The immediate product step is the separate
[Windows-first developer-preview packet](developer-preview.md): fresh local
archive installs and the standalone stress-sized application exercise are DONE.
Its numerical checks passed. Native ordinary lifetime acceptance is now DONE
locally after backing-pressure and facade-metadata repairs; Wasm ordinary
memory growth remains OPEN. The
[bounded memory-reliability packet](developer-preview.md#next-implementation-packet-predictable-memory-for-real-jobs)
has implemented phase/finalizer attribution, direct-output row broadcasting and
the 100-batch native worker soak. Six installed native CSV runs now sample
697–772 MiB; six soaks pass at 430–475 MiB. Wasm still exceeds the unchanged
1 GiB limit on both Node majors, so its bounded fix-or-hold decision is DONE
as a storage/lifetime design hold, not a memory repair. MEM4 final local
validation is DONE: both Node majors' full suites/package/memory checks and
Rust/developer contracts pass. The host is too busy for controlled speed acceptance.
The subsequent [statistics packet](developer-preview.md#next-packet-read-only-statistics-without-input-sized-scratch)
reproduced input-copy costs, but its combined mean/std prototype failed native
soak preservation. Axis borrowing is deferred; the narrower variance/std change
is DONE locally on its own source and archives: six native installed CSV runs
at 686.0–771.5 MiB and six native soaks at 414.8–479.8 MiB pass, with final
Node/Rust/package/developer checks. Wasm ordinary lifetime remains OPEN. Retain the failure,
attribute ownership before retrying axis borrowing, and use existing paired
controls when timing is suitable.
The subsequent [native owner-diagnostics packet](developer-preview.md#native-owner-lifetime-diagnosis)
is DONE locally. It identifies pending finalization, rejects an ineffective
weak-cache repair, and validates the retained ordinary runtime again. The next
implementation at that observation was Wasm backing lifetime under MEM2; the
current plan bounds it alongside native product work. Native axis borrowing stays
deferred until a safe ownership fix passes its acceptance.
The hold does not waive the fallback contract or indefinitely block native
engineering. Keep hosted-release work paused. This is a maintainer-run product/usability
exercise; it does not complete E3/A4, E4/A5, publication, or the retained
performance scorecard below. The two-user gate remains the definition of a
validated alpha. A separately approved public experimental preview could
recruit those users, but is not authorized by this plan.

## 1. Starting point and intended outcome

The A1.4/A2 implementation baseline was **`2bcb8f4a37d7a84fe9c92986270640bea2282610`**
on `main`; its candidate-preparation successor is
**`b84eda531886d18fc14699c510cebc42bb3c21c4`**. A1 product work, A1.4 evaluator repair
and A2 source dispositions are DONE locally. The later planning documentation is
administrative; it does not retroactively become part of either source revision. A3's
isolated `b84eda5` run found a necessary documentation-check repair: raw CRLF checkout
content compared unequal to LF generator output despite no semantic API-reference drift.
Its `9c604c8` line-ending-invariant successor passed that gate, but its full native suite
exposed an LF-only workflow-fixture mutation in `runtime-support.test.ts`. Its `2050c9b`
fixture-normalizing successor passed that repair but exposed a benchmark-worker CLI hashbang
outside Vitest's `scripts/`-only transform. The scoped repository-owned CLI-transform
successor `cca93f7` passed both full backend suites but then
exposed an `autocrlf` snapshot rewrite before the SIMD identity build. Its snapshot-LF
successor `e9984d2` passed the full suites, identity builds, package smokes and diagnostics,
but generated fixture JSON became operationally dirty under `core.autocrlf`. Its fixture-LF
successor `a3be8bc` passed those local rows, but the full development audit exposed two high
stale permitted transitive findings. All six attempts are ineligible. The inspected audit-lockfile
successor is committed as `77deec0`, but it has no complete A3 evidence index. The
subsequent package-contract candidate `e5c2af6` found a new `rustls` RustSec advisory.
The narrow lockfile repair `c641dcffbebee4750a731890abe424bf6374b7f2` passed the
complete then-required clean-checkout A3 matrix, indexed in the evidence ledger. Later
review reproduced a Git-provenance contract defect; the hardened `6dc2055` successor
passed its own clean A3 matrix. Subsequent checkout-report attribution, shared
Git/index-flag checks and Cargo-watch repairs are now included in `afbda2d`,
which passed its own 48-command clean A3 matrix. Later release-pack checkout
matching and SBOM/regression-gate Git-probe repairs are committed in `b68396b`,
which passed its own complete 48-command clean A3 matrix. The later
release-integrity hardening passed its separate clean A3 matrix at `c247570`.
The later package/publication snapshot repair needs a new clean-source A3.
`c641dcf`, `6dc2055`, `afbda2d`, `b68396b` and `c247570` remain exact-source historical
validation; none of these local runs is a hosted archive or current scorecard result.

Deliver an installable, independently exercised Float64 numerical library for Node.js.
The first useful promise is preprocessing, reductions, joins and matrix projection with
clear TypeScript contracts and predictable memory/latency. Broad NumPy parity and universal
speed leadership are not prerequisites for publishing this bounded alpha.

Success has four observable results:

1. A clean source revision passes A3 and produces A4's single healthy retained archive set.
2. Two independent developers use those same archives successfully in real applications.
3. Current performance is reported per case, with explicit comparable, slow, unstable and
   unsupported outcomes; at least one complete application workflow is characterized.
4. Publication follows the existing approval/promotion process, and beta scope is selected
   from real user evidence rather than the experimental export inventory.

The no-speed-claim alpha can proceed with optional performance questions open. A wrong
result, crash, supported-install failure, failed memory health or unacceptable primary-task
behavior blocks it. A current scorecard pass alone does not close release or adoption gates.

## 2. Dependency order, ownership and effort

| Work packet | Starts after | Owner | Planning allowance | Exit |
| --- | --- | --- | --- | --- |
| E1 / A3: clean candidate | Package/publication snapshot repair reviewed and frozen at a new SHA | Implementer | OPEN; `c247570` validated historically | New source-specific index from the current ordered matrix, including compatibility freshness |
| E2 / A0: people and access preparation | Immediately | Maintainer / release operator | 0.5–1 operator day plus scheduling | Named operator/reviewer and two actual task/environment slots |
| E3 / A4: hosted bundle | E1 plus applicable execution access | Release operator | 2–5 engineering days including first-run repairs | One valid root-plus-seven bundle and four observations |
| E4 / A5: real integrations | E3; task definitions prepared in E2 | Two independent developers | 3–7 calendar days | Two approved reports on the same unexpired bundle |
| P1: current eight-case scorecard | E3 plus separate Python profile and quiet host | Performance implementer | 0.5–1 engineering day plus host wait | Three retained observations and exact evaluator verdict |
| P2: Q1 then Q2 decisions | Existing matched inputs and a quiet window | Performance implementer | 1–3 engineering days plus host wait | Existing bounded decisions, no reset retry budget |
| P3: numpy-ts and application diagnostics | Correctness fixtures and dependency setup; E3 for candidate claims | Implementer | 2–4 engineering days | Comparable workflow results and disclosed unsupported cases |
| P4: one supported bottleneck improvement | P2 decision and measured attribution | Implementer | 2–5 engineering days per selected hypothesis | Accepted gain plus preservation/memory evidence, or explicit rejection |
| E5 / A6: publish and observe | E4 decision and healthy candidate | Release operator | 1–2 operator days plus seven days | Public verification and clean observation window |
| B1: beta scope decision | Independent integrations and initial alpha use | Maintainer | 0.5–1 engineering day per review | Ranked user needs and a bounded beta contract |

The release critical path is E1 → E3 → E4 → E5. E2 proceeds alongside E1. P1 and P3
may use E3's archives while users integrate them, but they share the reserved measurement
host with P2 and must be scheduled serially. Prepare dependencies and correctness tests
outside measurement windows. A performance change in P4 creates a successor candidate;
it must not replace bytes already being tested by users.

Historical, withdrawn scheduling assumption: roughly 2–4 calendar weeks with prompt access/testers
and no major defect. Reforecast after E1 and E3. A narrow beta may take 6–12 weeks, but
its scope and acceptance must be reviewed after real use. Calendar estimates do not mark
any gate complete or predict widespread adoption.

## 3. E1 — validate the selected source thoroughly

Use [A3's existing ordered matrix](alpha-candidate-preparation.md#52-ordered-verification-matrix)
and [developer commands](development.md#required-local-checks) as execution authority.
Do not generate a second framework for running or certifying them.

### Preparation and evidence

- Read `AGENTS.md`, `package.json`, `rust-toolchain.toml`, `Cargo.lock`, `package-lock.json`,
  `.github/workflows/{ci,safety,dependency-audit}.yml`, and the package/runtime contracts.
- Verify the full baseline SHA and clean state. Create an isolated detached checkout under
  a verified workspace-owned, ignored directory or another approved workspace. Keep its
  dependencies and Cargo target separate from the main checkout and retained Q1/Q2 inputs.
- Preserve one log index with command, working directory, start/end, real exit code,
  source revision, toolchain and artifact identity. Check each PowerShell `$LASTEXITCODE`
  immediately; a later successful command cannot mask an earlier failure.
- Install locked dependencies and pinned tools before starting validation. No ignored
  native binary, `dist`, Wasm artifact or generated identity may be copied from `main`.
- Retain logs under an ignored path outside the candidate source inventory. Keep generated
  reports and packages out of the Git commit. Never manually inject a clean build identity.

### Ordered checks

1. Run Rust format, declared Clippy/workspace checks, default/no-default core tests, all five
   diagnostic example tests, and allocation/placement integration targets specified by A3.
2. Build native release, scalar Wasm and TypeScript through existing npm scripts. Confirm
   native/Wasm/JS identities point to the selected SHA and the intended backend is loaded.
3. Run full native and forced-scalar-Wasm suites, API/type/adapter/runtime checks, generated
   contract/reference checks and direct/randomized compatibility coverage. Explain expected
   native-only skips; an unexpected skip is not a passing flavor test.
4. Build SIMD and relaxed-SIMD after scalar validation. Confirm all three glue/binary pairs
   exist, then run `package:verify`, `test:package:native` and `test:package:wasm` with actual
   flavor exercise. A scalar rebuild clears optional flavors and must not accidentally
   turn their required verification into skips.
5. Run the separate comparison/diagnostic Node harnesses, package/candidate policy checks,
   documentation/reference checks and pinned fixture freshness. Full suites already run
   in step 3 do not need repetition unless source, artifacts or a concern changed.
6. Review npm production/development and Cargo advisories through the existing audit path.
   Record database date, actual findings and disposition; unavailable data leaves this
   check open. Keep the fixture NumPy 2.2.6 environment separate from performance 2.5.3.
7. Once builds/tests settle, run fresh native and forced-Wasm `memory:alpha` reports.
   Record sampled peak, post-GC RSS, limits, actual tier and allocation-limit rejection.
   Existing growth caps remain unchanged; do not describe them as total process budgets.
8. Verify final source cleanliness, source/build identity and the evidence index. Link the
   three A2 disposition rows to this candidate's actual results.

On failure, classify product defect, environment/setup issue, or invalid evidence. Retain
the first failing log, reproduce at the owning boundary, fix and add a focused regression
where warranted. A product repair gets a reviewed successor SHA and a new full candidate
validation. Diagnose locally before repeatedly rebuilding the complete matrix.

**Files to update:** `docs/alpha-candidate-evidence.md` for results; the actual failing
owner and its tests if necessary; `docs/development.md` for changed contributor behavior;
`CHANGELOG.md` and `docs/alpha-limitations.md` for shipped behavior changes. Change no
numeric kernel merely because its historical benchmark is unfavorable.

**DONE only when:** every required local check has source-specific evidence, no unexplained
failure remains, and the candidate handoff identifies the exact SHA and limitations.

## 4. E2/E3 — prepare people and produce the real archive bundle

Preparation can begin before archives exist. Use the existing canary guide/form and evidence
ledger. Record an actual operator, reviewer, incident owner, environment/access gaps and two
independent tester slots. Contacting people and hosted/publication mutations follow the
applicable user authorization; read-only preparation and local work continue independently.

Each tester defines a real task, expected input sizes/layouts, independent correctness oracle,
acceptable task latency/memory, target OS/libc/architecture/Node, and report location. Prefer
natural native use on Windows plus a different environment/Node major exercising fallback.
If neither covers the existing Windows real-user gate, schedule its required additional check.

After E1, the operator follows `.github/workflows/release.yml` and `docs/releasing.md` to
dispatch the existing rehearsal for the selected revision. Verify prerequisites, all seven
native targets, Node 22/24, supported ABI floors, hosted detectors, package notices/SBOM,
CJS/ESM/types, natural native loading and packaged Wasm. Use the actual run's logs and
artifacts; workflow source wiring alone does not establish a pass.

The existing `scripts/{pack-release,collect-candidate-observations,candidate-observations,
candidate-record}.mjs` own archive and observation contracts. Retain the root plus seven
native archives, manifest digest, schema-2 candidate record, run/attempt and expiry. Require
the four `alpha-observations-v1` reports: full fixed-thread comparison, full inherited-thread
comparison, selected native/Wasm comparison and native alpha memory.

Investigate invalid observations, incorrect values or memory-health failure before handing
off. A valid slow/noisy observation is disclosed under the existing alpha policy. A repaired
source creates a new run and bundle; never combine archives or reports from different attempts.

**Files to update:** `docs/alpha-candidate-evidence.md`, `docs/alpha-release-checklist.md`;
workflow/script/test owners only for reproduced failures. **DONE:** one healthy, digest-bound,
unexpired bundle ready for users. P1 starts only after this bundle exists.

## 5. E4 — make independent application success measurable

Use `.github/ISSUE_TEMPLATE/alpha-canary.yml` and `docs/alpha-canary-guide.md`. Extend their
existing fields only if the following information has no place; avoid a second form.

For each independent application, collect:

- Fresh-project installation outcome, elapsed setup time, manual steps, native/fallback
  selection, CJS/ESM and strict TypeScript results. Native archive installation explicitly
  uses matching root/platform archives; root-only selection is a separate registry check.
- Completion of `examples/{preprocess,preprocess-worker,interop,matrix}.mjs`, followed by
  the developer's own task. Examples must resolve `ndarx` from that installed candidate,
  not a repository self-reference. Verify module resolution when preparing the bundle.
- Independent expected results, tolerance, shapes/dtypes/layouts, unsupported operations
  encountered, and whether any workaround requires experimental APIs.
- Cold startup separately from repeated-task latency; input/output conversion costs,
  worker startup/message costs, repeated RSS behavior and impact on the service event loop.
- Whether the task meets thresholds declared before running; whether the developer would
  use ndarx again; the largest adoption blocker and one improvement they actually need.

Define failures concretely: wrong results, supported-target installation failure, crash,
backend disagreement and declaration breaks block release. A primary task that misses its
agreed latency/memory requirement must be resolved or the candidate deferred; a fast isolated
kernel cannot override that outcome. Review lower-severity limitations with the tester.

Both accepted reports must identify the same SHA, manifest digest and unexpired candidate.
Any shipped-input repair requires a new candidate and both integrations repeated. Administrative
report/ledger updates can refer to the original candidate without rewriting it.

**DONE:** two real tasks pass and reviewer records a publish/defer decision with exact evidence.
Two agent runs or the maintainer's two machines do not satisfy independent-user acceptance.

## 6. P1/P2 — obtain a current speed answer and close existing decisions

### P1: retained eight-case current scorecard

Prepare a separate CPython 3.12 environment from `benchmarks/requirements-comparison-current.txt`.
Pass its explicit `--python-bin` through the preflight and all retained calls. Use the exact
commands in [current-alpha scorecard](benchmarking.md#current-alpha-scorecard): three distinct
`bench:retained --suite comparison` invocations with `comparison-cases-current.json`, fixed
one thread, 12 rounds, 150 ms target and three warmups; then `bench:alpha:floor`.

The separate Python 3.12.10 / NumPy 2.5.3 / threadpoolctl 3.6.0 profile and exact
`c641dcf` read-only preflight passed locally on 2026-09-23. This clears setup only; the
retained-report collection and verdict remain OPEN until A4's validated bundle and a quiet
host are available.

Reserve a quiet host, inspect its current load and record the existing thread/power/runtime
conditions. Do not stop unrelated processes implicitly. No builds, installs, tests, other
benchmark workers or concurrent measurements may overlap the timed workload. Respect the
retained runner's existing installation and provenance lifecycle; do not bypass it for speed.

All three observations must measure the same E3 archives. Preserve distinct receipt hashes,
original bytes and failed attempts. Every per-run and aggregate supported row must reach
80% of NumPy, with at most 5% MAD and 10% aggregate range, to pass the optional scorecard.
Separate stable below-floor, unstable and invalid results in the published table. Exit 1
can mean instability; it must not automatically become a slowdown claim.

Present each case's sizes, dtype, allocation semantics, backend, NumPy version, thread policy,
throughput ratio and stability. Never average these eight cases into a whole-library claim.
P1 can finish with a truthful failing/inconclusive result; that is not a speed PASS.

### P2: reduction and pool decisions

Follow Q1 → Q2 in `plan.md` without rebuilding or modifying the preserved matched pair until
its identities and applicability are rechecked. Q1's remaining changed-condition retry stays
bounded. Historical anomalous behavior may remain UNKNOWN with a reopening trigger, but
current target/preservation/memory evidence is still required to accept the optimization.

For Q2, compare only the intended pool policy difference with TLS/cache safety fixes present
on both sides. Exercise retained batches 40/41/42, 100K placement, both size-transition orders,
1M preservation and absolute RSS. A lower idle RSS cannot silently compensate for a task's
latency failure. Keep, revise, reject or record the exact blocker using the existing rules.

**Files:** existing Q1/Q2 owners and diagnostics listed in `plan.md`; results belong in its
decision rows and `docs/performance-catch-up-plan.md`. Neither P1 nor P2 changes A4's schema.

## 7. P3 — compare numpy-ts and the actual application workflow

This is a separate local diagnostic because the protected/canonical report contracts have
fixed library and workload inventories. Do not insert an extra competitor into them or weaken
their validation. Reuse existing lifecycle, statistics, source capture and output ownership
helpers where their assumptions fit; do not force a native-only helper to describe Wasm peers.

### Implementation files and boundaries

| File | Planned responsibility |
| --- | --- |
| `benchmarks/package.json`, `benchmarks/package-lock.json` | Pin a reviewed exact numpy-ts version and integrity; benchmark-only dependency, never root runtime dependency |
| `benchmarks/workflow-cases.mjs` (new) | Bounded operation/workflow cases, deterministic inputs, allocation/output contracts and tolerances |
| `benchmarks/workflow-adapters.mjs` (new) | Explicit stable-ndarx, numpy-ts and TypedArray implementations; capability checks and package-resolution provenance |
| `benchmarks/workflow-diagnostics.mjs` (new) | Parent/worker process execution, independent repeats, original timings, environment, source identity and report-only output |
| `benchmarks/workflow-diagnostics.test.mjs` (new) | Meaningful policy/failure tests: unsupported dtype, wrong results, unavailable dependency, output cleanup and worker failure |
| `tests/spec/alpha-consumer-workflow.test.ts` | Extend only when a product/example boundary is changed; preserve native/Wasm/cancellation contracts |
| `package.json` | One-shot diagnostic/test entrypoints using the existing benchmark conventions |
| `docs/benchmarking.md`, `docs/development.md` | Exact invocation, report interpretation, installed-package resolution and measurement limitations |

Review numpy-ts's installed API/license/version and selected backend at implementation time.
Its advertised aggregate speed is a hypothesis to investigate, not input data or a target we
must reproduce. Resolve peer dependencies from the benchmark package explicitly. Do not allow
an ambient root dependency or a missing backend to trigger an unnoticed substitute.

### Initial bounded case set

1. Matched Float64 add at 100K/1M, sum at 100K/1M/10M, concatenate 2×100K and matmul 256/512.
   Reuse the current scorecard's input/shape semantics. Only report a matched peer row when
   dtype, allocation, output ownership and numerical work actually agree.
2. Complete preprocessing/projection using the existing example's eight columns and two
   projection outputs at 1K, 10K and 100K rows. Include JavaScript input conversion, means,
   standard deviations, normalization, matmul and the same returned output copies.
3. Inline repeated execution and the existing owned-worker recipe as separately labelled
   scenarios. Include worker startup/message/termination in its end-to-end timing. Do not
   substitute a persistent-worker design and compare it as though it were the same recipe.
4. Cold import/first task in fresh processes, separately from warm repeated tasks. Retain
   at least three independent processes per comparison; choose round count/target and memory
   cap before collection, record them, and use counterbalanced implementation order.

Expected results must come from an independent simple Float64 oracle or checked fixture,
not agreement between two candidate implementations. Validate every output element outside
timing; explicitly test a nontrivial non-collinear fixture, constant/non-finite rejection,
shape errors and non-mutated input. Keep the recipe's exact standard-deviation convention.

Measure total elapsed time first. Use separate diagnostic runs for stage attribution, RSS
sampling and event-loop delay so instrumentation does not distort the primary ratio. A timer
callback scheduled only after a blocking call cannot measure the stall: arm the observer
before work and allow an event-loop turn afterwards. Report sampled RSS as sampled, not a
true peak; compare repeats with the same output lifetime and cleanup policy.

Use the existing four-turn GC lifecycle outside warm timed batches when applicable; do not
charge explicit GC to one peer only. Record peer-specific explicit disposal if required.
Do not assume identical JS object lifetimes imply identical native/Wasm reclamation.

Store every raw duration, runtime/backend/version, input/case hash, runner revision, package
identity and candidate archive reference. The report must declare diagnostic status and cannot
be consumed as alpha observations or protected evidence. An unsupported peer case is a gap,
not zero throughput; separate it from failed correctness or failed process execution.

**DONE:** correctness passes for every measured row, reports are reproducible from pinned
inputs, and an assessment states where ndarx wins/loses in complete workflows and why the
remaining uncertain cases are uncertain. No requirement to beat every peer before E5.

## 8. P4 — ship one supported performance improvement

Select the largest repeated, user-relevant cost after P2/P3 attribution. Keep only one active
optimization hypothesis. Write the baseline, proposed mechanism, expected benefit and required
preservation cases before editing. Start with an existing supported operation.

| Evidence points to | First owners to inspect | Required preservation |
| --- | --- | --- |
| Output allocation/finalizer retention | `crates/core/src/{pool,ndarray,ufunc}.rs`, `src/lib.rs`, existing add-layer/lifetime/transition probes | 1M Add, preallocated Add, both size orders, final views, teardown and RSS |
| Reduction dispatch | `crates/core/src/reduce.rs`, `js/stable-api.ts`, existing `sum_dispatch` probe | Threshold neighbors, empty/special values, axes/strides, worker counts and other eligible reductions |
| Copies or facade validation | `js/{stable-api,supported-array,loader}.ts`, `src/lib.rs`, workflow stage probes | Error order, dtype/layout rejection, aliasing, output ownership and both backends |
| Matrix dispatch/task granularity | `crates/core/src/{blas,tuning,linalg}.rs`, existing layout diagnostics | Rectangular/equal-batch/empty contractions, small matrices, fixed/inherited threading |

Use focused correctness tests during implementation. For a retained candidate, require the
existing stable repeated before/after policy, all selected preservation rows and memory checks.
Aim for the 80% NumPy floor and then parity, while measuring an actual gain over the current
baseline. A statistically stable improvement that still misses 80% is progress, not a passed
floor. A noisy result remains inconclusive. A repeatable preservation loss blocks acceptance.

At the timebox, record ACCEPT/REVISE/REJECT/INCONCLUSIVE with evidence and the next action.
Do not add a backend dependency or expand pooling limits without a demonstrated mechanism and
the resulting packaging/license/memory validation. Carry any accepted product change through
fresh candidate validation before making it a release or current performance claim.

## 9. E5/B1 — publish, observe use, and select beta scope

Follow A6 in `alpha-delivery-plan.md` and the existing promotion workflow. Prepare the exact
SHA/run/attempt/tag/manifest and two canary reports for the maintainer's publication decision.
Promote the retained archives, verify public installs and registry integrity, activate accurate
getting-started instructions, assign support/incident ownership and complete seven clean days.

Collect user outcomes for the following beta review, not a feature wishlist:

| Possible investment | Evidence required before prioritizing | Owning files |
| --- | --- | --- |
| Wider deployment support | Actual users blocked by existing OS/libc/Node floors | `scripts/package-contract.mjs`, `docs/runtime-support.md`, CI/release matrices |
| Float32 or broader real dtypes | Real tasks need memory/throughput/interop benefits and exact semantics | `docs/tier1-compatibility.json`, `js/{dtypes,stable-api}.ts`, core kernels and fixtures |
| Broadcasting/matmul shape expansion | Repeated real workaround with specific shapes | Stable contract, `crates/core/src/{broadcast,linalg}.rs` where applicable, facade and oracle fixtures |
| Interchange format | Real pipeline spends material time translating an identified format | `PRODUCT.md`, existing interop owners; choose one format with a full ownership contract |
| More performance | Repeated supported-task deficit under comparable conditions | Selected P4 owner plus regression/memory evidence |

Rank requests by blocked real workflows, frequency, user impact, implementation/maintenance
cost and compatibility risk. Choose at most two substantial beta investments at a review.
Support expansion requires contract, code, tests, docs and package evidence together.

The existing beta requirements remain: decide the final real-dtype contract explicitly,
complete required protected regression/memory/backend evidence and adoption/soak gates in
`ROADMAP.md`. Reconcile the provisional 6–12-week estimate with those requirements; narrow
scope deliberately if necessary. Two successful alpha testers establish a useful start,
not widespread adoption or beta readiness.

## 10. Status maintenance and next executable action

Keep one current evidence index in `docs/alpha-candidate-evidence.md`; link original logs and
reports instead of copying pass counts everywhere. At each packet exit, update `plan.md`,
the owning delivery/performance section and ROADMAP status once. Preserve historical dates.
Mark source implementation DONE separately from measurements, independent use and publication.

- [x] A1/A1.4/A2 source work committed at `2bcb8f4`; the focused transform/workflow packet
  is committed at `b84eda5`.
- [ ] E1: `c247570` passed all 48 same-SHA original commands, fresh online audits,
  three-flavor package smokes, native/Wasm memory and final artifact/log checks.
  The later package/publication snapshot repair needs its own new clean-SHA A3; `c247570`,
  `b68396b` and earlier records remain historical. Hosted archives remain E3.
- [ ] E2: actual operator/access/tester readiness complete.
- [ ] E3: hosted archive bundle and observations complete.
- [ ] E4: two same-candidate applications accepted.
- [ ] P1: current scorecard collected and assessed; record PASS/FAIL/INCONCLUSIVE explicitly.
- [ ] P2: Q1/Q2 decisions completed under existing budgets.
- [x] P3 implementation: the exact `numpy-ts` peer, workflow diagnostic and tests exist;
  one report-only smoke lifecycle run passed locally.
- [x] P3 retained provenance source: the peer diagnostic has an explicit installed-root
  mode and retained-runner suite, with focused fixture tests. See [the speed-answer packet](speed-claim-plan.md).
- [ ] P3 exact-archive full-profile smoke: run the retained mode on the new candidate's
  actual A4 archive bundle before claiming a candidate-specific peer comparison.
- [ ] P3 result: full quiet-host collection and written workflow assessment remain open.
- [ ] P4: one selected bottleneck experiment decided; an accepted gain is a separate result.
- [ ] E5: authorized public alpha and seven-day validation complete.
- [ ] B1: evidence-backed beta scope and forecast approved.

**Next action:** freeze and validate the package/publication snapshot repair on its exact new
SHA, then obtain operator review and authorization to make it available remotely and start the
non-publishing A4 hosted rehearsal with archive/observation retention.
E2 preparation of the user-plus-friend
canary pair proceeds alongside it, but actual OS/Node/application tasks and access remain
unconfirmed. Keep current scorecard and Q1/Q2 timing in a separate quiet-host window.
