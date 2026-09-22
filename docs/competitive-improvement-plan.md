# Competitive-improvement execution plan

Planned 2026-09-14. **Status: OPEN.**

This plan turns the competitiveness assessment into an executable program. It extends, rather than replaces, the [alpha execution plan](alpha-execution-plan.md), [alpha delivery plan](alpha-delivery-plan.md), [performance queue](performance-catch-up-plan.md), and [product contract](../PRODUCT.md). Those documents remain authoritative for existing commands, evidence schemas, release policy, and retry budgets.

## 1. Objective and boundaries

The near-term objective is a dependable, fast Node.js dense-Float64 numerical library for preprocessing, reductions, joins, and matrix projection. A developer must be able to install the exact package on a declared Node/platform target, use the documented workflow without an experimental escape hatch, understand the selected backend, and get predictable values, errors, memory behaviour, and performance evidence.

The near-term non-goal is whole-library NumPy parity or universal speed leadership. ndarx should first win by removing Python deployment from bounded Node workloads, not by matching familiar API names superficially.

Alpha success is observable only when all of the following are true:

1. One immutable source SHA produces a healthy root-plus-seven-native archive set.
2. The supported root covers the documented preprocessing-to-projection workflow on native and Node-targeted Wasm without semantic drift.
3. Two independent applications complete declared real tasks from the same retained package digest, with independent result checks.
4. The current eight-case NumPy scorecard and JavaScript-peer/workflow diagnostic state the actual performance position per case.
5. One measured supported bottleneck is improved with preservation evidence, or deliberately deferred with a documented reason.
6. The public alpha uses the existing no-rebuild promotion path and survives the required clean observation period.

## 2. Governing rules

- Freeze the supported root. New stable APIs, dtypes, runtimes, and broad NumPy analogues wait unless a real alpha task proves they are necessary. Correctness, safety, packaging, and observability repairs remain in scope.
- Separate source quality from release proof. A green mutable checkout is not an immutable candidate, a released package, a cross-platform result, or a real-user success.
- Use measurements to select work, not for marketing. Historical dirty-worktree reports are leads only. Never average disparate operations into a library-wide percentage.
- Change one performance mechanism at a time. A kernel, allocator, pool, or dispatch change produces a successor candidate; do not alter bytes under user or benchmark evaluation.
- Fail closed at boundaries. Missing package provenance, an unknown backend, an unsupported dtype/layout, or an absent independent oracle is invalid or inconclusive, never a pass.
- Let users choose beta scope. A repeated blocked real workflow outranks an unrequested compatibility name.

## 3. Workstream order

| Workstream | Result | Cannot be replaced by |
| --- | --- | --- |
| W0: candidate discipline | Clean SHA with source-specific local validation | Green tests in the dirty checkout |
| W1: package/safety proof | Hosted, digest-bound archives and observations | Workflow source or local binaries |
| W2: value evidence | Current performance and application results | Historical reports or synthetic paths |
| W3: focused performance work | One attributable supported-task improvement | A loop rewrite without profiling |
| W4: alpha operation | Verifiable public package and feedback loop | A private rehearsal |
| W5: beta hardening | Frozen, evidence-backed product contract | Experimental export count |

The dependency chain is W0 -> W1 -> W2 -> W3 -> W4 -> W5. Operator/tester preparation runs beside W0 and W1. The local peer/workflow diagnostic may run beside W1, but cannot become an alpha claim without retained-candidate provenance.

## 4. W0 — make the current work eligible for candidate validation

**Reason:** `b84eda5` committed the Node-CLI hashbang/Vite repair and peer/workflow diagnostic,
but its clean A3 checkout stopped at a false stale API-reference result caused solely by raw
CRLF/LF comparison. `9c604c8` made that checker line-ending-invariant, then its full native
suite found an LF-only release-workflow fixture mutation. `2050c9b` normalized that fixture,
but its full native suite then imported a benchmark worker CLI whose hashbang was outside the
prior `scripts/`-only transform. `cca93f7` widened that transform, passed both full backend
suites, then exposed a snapshot checkout-line-ending mutation before the SIMD identity build.
Its snapshot-LF successor `e9984d2` passed the full suites, all identity builds, package smokes
and diagnostics, then exposed generated fixture JSON normalization under `core.autocrlf`.
Its fixture-LF successor `a3be8bc` passed those local rows, but the full development audit
reported two high stale permitted transitive findings. All six are ineligible. The narrowly
scoped audit-lockfile repair must be validated from a new clean SHA; no earlier A3 row may be
spliced into that record.

### 4.1 Review and commit one coherent source disposition

Review the pending change set for one purpose per file and exclude generated binaries, reports, and host-specific artifacts.

| Scope | Files to review | Required decision |
| --- | --- | --- |
| Checkout-normalization repair | `.gitattributes`, `tests/spec/vitest-snapshot-eol-policy.test.ts` | Rewritten snapshot and exact generated fixture JSON remain LF-stable under `core.autocrlf` |
| Dependency-lock audit repair | `package-lock.json`, `scripts/package-contract.mjs`, `scripts/sync-platform-packages.mjs`, `tests/spec/package-contract.test.ts` | Root lockfile optional platform versions exactly match the manifest; only inspected non-breaking transitive advisory updates are accepted |
| Candidate documentation | docs/alpha-candidate-evidence.md, docs/alpha-candidate-preparation.md, docs/alpha-delivery-plan.md, docs/alpha-execution-plan.md, docs/development.md, ROADMAP.md, plan.md | No document attaches mutable evidence to an old SHA or reinterprets normalized contents as clean state |

The reviewed candidate-preparation packet is committed as
`b84eda531886d18fc14699c510cebc42bb3c21c4`; it does not by itself make an alpha candidate.
Its API-reference line-ending successor is
`9c604c88cfc4301cf6f9c4c2ec8d1651906489ce`; it too is ineligible after the workflow-
fixture failure. Its fixture-normalizing successor is
`2050c9b8429db7c2fc5a212f648b16ac715c88e3`; it is ineligible after the benchmark-worker
parser failure. Its repository-owned CLI-transform successor is
`cca93f7f8dacf2f516d6b9c91478f4f61c119fbd`; it is ineligible after the snapshot rewrite
made the later SIMD build identity null. Its snapshot-LF successor
`e9984d2e1236cf3f690d9ea6905adeab88069453` is ineligible after exact NumPy fixture output
made the checkout operationally dirty. Its fixture-LF successor
`a3be8bca6c8f8f9ef51f8c7aee0d60afe19ae281` is ineligible because full development audit
reported two high permitted-transitive findings. The audit-lockfile repair needs the same review
and a new full SHA before validation.

### 4.2 Run the existing A3 matrix from a clean isolated checkout

Follow [alpha-candidate-preparation.md](alpha-candidate-preparation.md) in its existing order. Use a fresh ignored checkout with independent dependencies and Cargo target paths. Do not copy dist output, native binaries, Wasm artifacts, or identities from the main checkout.

Required evidence:

1. Rust format, declared Clippy/workspace checks, core default/no-default tests, and allocation/placement diagnostics.
2. Native release, scalar Wasm, TypeScript, SIMD, and relaxed-SIMD builds with identities bound to the candidate SHA.
3. Full native and forced-Wasm suites, API/type/adapter/runtime checks, fixture checks, documentation checks, and direct/randomized compatibility coverage.
4. Actual native and Wasm package smokes, including intended optional Wasm flavor exercise.
5. Audit, alpha-memory, and candidate-policy results with actual tool/database dates.

Classify every failure as product, setup, or invalid evidence. A product repair gets a new commit and restarts source-specific validation. Preserve the first failure rather than repeatedly rebuilding until a pass.

**W0 exit:** the evidence index identifies one clean SHA, all required local checks, actual backend/build identities, known limitations, and no unexplained failure.

## 5. W1 — prove that the package works beyond this checkout

### 5.1 Prepare people and environments in parallel

Before hosted execution, name the release operator, protected-environment reviewer, incident owner, and two independent tester slots. Each tester predeclares:

- a real task and independent expected-result oracle;
- input sizes, dtype/layout, accepted task latency and memory limits;
- Node major, OS/architecture/libc, and CJS/ESM/TypeScript use;
- expected native or Wasm exercise; and
- a retained report location and escalation path.

Preparation does not prove that any external action occurred.

### 5.2 Run the retained release rehearsal

Dispatch the existing release workflow for the W0 SHA. Verify real logs and artifacts for:

- all seven native targets and supported Node 22/24 runtime checks;
- CJS, ESM, strict declarations, root-only optional selection, and natural native loading;
- scalar and selected SIMD/relaxed-SIMD Wasm packaging and smoke coverage;
- temporary-registry rehearsal, notices/SBOM, manifest hashes, candidate record, and source/build identity;
- detector outputs; and
- fixed-thread comparison, inherited-thread comparison, native/Wasm comparison, and native alpha-memory observations.

Modify release workflow, package scripts, or safety workflow only after a reproduced failure identifies ownership. Configuration text is not evidence of a real target.

**W1 exit:** one healthy, digest-bound, unexpired root-plus-seven-native bundle and candidate record are ready for users and retained measurements. No failed target may be silently omitted.

## 6. W2 — establish current value and current speed

W2 produces application evidence and performance evidence. They share archive identity, but preserve independent original reports.

### 6.1 Two independent real application integrations

Use the existing alpha canary guide and issue template. Each application must:

1. Install exact retained artifacts in a fresh project and prove the resolved package root.
2. Run the documented preprocessing, worker, interop, and matrix examples from that install, then its own declared task.
3. Check values independently and record shapes, dtypes, layouts, conversion costs, backend selection, cold startup, repeated-task time, post-GC RSS, and event-loop impact.
4. Record unsupported operations, experimental workarounds, setup friction, and the single improvement most likely to make the developer adopt ndarx.

Wrong supported results, crash, backend disagreement, declaration break, supported-platform installation failure, or a failed predeclared primary task blocks the release. Maintainer-only or agent-only trials do not qualify.

### 6.2 Current NumPy scorecard

After W1, create the separate CPython 3.12 profile from benchmarks/requirements-comparison-current.txt. Reserve a quiet host and record load, power/thermal state, Node/Rust/Python/dependency versions, compiler, and observed thread pools. Builds, installs, tests, and unrelated work must not overlap timing.

Collect three distinct retained-package observations for:

- allocating add at 100K and 1M;
- scalar sum at 100K, 1M, and 10M;
- concatenate at 2x100K; and
- matmul at 256 and 512.

Use the existing one-thread, 12-round, 150 ms, three-warmup policy and its evaluator. Every supported per-run and aggregate row must be at least 80% of NumPy 2.5.3, with MAD at most 5% and aggregate range at most 10%, to pass the local scorecard.

| Result | Meaning | Required response |
| --- | --- | --- |
| Comparable pass | Meets floor and stability rules | Describe only the exact scope |
| Stable below floor | Valid repeatable deficit | Feed the largest user-relevant row into W3 |
| Unstable | MAD/range fails | Repair host/protocol or report inconclusive |
| Invalid/unavailable | Provenance or task contract fails | Repair setup before comparison |

### 6.3 JavaScript-peer and workflow diagnostic

Run the pinned diagnostic for stable ndarx, numpy-ts, and TypedArray baselines. Use mathjs, ml-matrix, ndarray, and numjs only for operations with matching semantics and allocation contracts; report unavailable or incomparable peers instead of forcing a match.

Measure inline and worker preprocessing/projection workflows. Separate construction, conversion, worker-message, kernel, output-conversion, and cleanup time. Treat all peer performance headlines as hypotheses. Keep this diagnostic report-only unless it later enters the retained evidence process.

**W2 exit:** two accepted same-digest independent reports, three scorecard observations with explicit PASS/BELOW-FLOOR/INCONCLUSIVE disposition, and a reproducible peer/workflow report naming exclusions.

## 7. W3 — improve one measured bottleneck

Historical small-allocation, reduction, concatenate, and matmul gaps are leads, not a queue to implement wholesale. Select one target only after W2 attribution.

### 7.1 Attribute before editing

Profile the complete affected workflow and label time in:

- API validation and JavaScript-to-native marshalling;
- allocation, storage wrapping, finalization, and pool behavior;
- broadcast/layout materialization;
- core numeric loop or linear-algebra backend; and
- output conversion, worker transfer, and user-visible synchronization.

A Rust loop change is not justified if conversion or worker startup is the actual user-visible cost.

### 7.2 Follow the source owner selected by evidence

| Demonstrated cost | Primary owners | Required preservation |
| --- | --- | --- |
| Small allocating add/materialization | js/stable-api.ts, src/lib.rs, crates/core/src/ndarray.rs, ufunc.rs, pool.rs | Aliasing, striding/broadcasting, out/in-place, native/Wasm, memory limits |
| Reduction dispatch/finalization | js/stable-api.ts, src/lib.rs, crates/core/src/reduce.rs | Axis/keepdims/empty/NaN/dtype behavior and post-Add runs |
| Pool retention | crates/core/src/pool.rs, ndarray.rs, ufunc.rs, memory diagnostics | Fixed-count boundaries, cold/repeated RSS, no unexplained canary loss |
| Matmul crossover/backend | crates/core/src/blas.rs, tuning.rs, linalg benches | 64/128/256/512/1024, tall/wide/batched correctness, packaging/license/thread policy |
| Concatenate marshalling | js/stable-api.ts, src/lib.rs, crates/core/src/concat.rs | Axis, promotion, empties, views, multi-input ownership |

Before the first edit, write the baseline, mechanism, predicted affected cases, and preservation matrix. Do not introduce a self-threading backend, broad pool policy, or large dependency without an explicit mechanism plus packaging, licensing, and memory analysis.

### 7.3 Decision rule

Run focused tests during iteration. Before retaining a candidate, run selected scorecard rows, affected native/Wasm suites, package smokes, and memory checks. Accept only a repeatable, attributable gain with no semantic, identity, or memory regression. A stable improvement below the 80% floor is progress, not a scorecard pass. A noisy result is inconclusive. Timebox the work and record ACCEPT, REVISE, REJECT, or DEFER.

An accepted shipping change restarts W0. It must not mutate the W1/W2 artifact bundle being reviewed.

## 8. W4 — publish and operate a narrow alpha

After W0-W2 satisfy their gates, use the existing no-rebuild promotion flow. Configure the narrow first-release authority, record the reviewer/run/attempt/tag/manifest tuple, then move to OIDC-only authority for the next alpha. Never move latest during alpha.

The public alpha message must state:

- supported Node/platform floors and native-first/Wasm-fallback model;
- narrow Float64 workflow and exact supported/experimental boundaries;
- per-case performance facts or an explicit no-speed-claim statement; and
- install, diagnostics, issue reporting, containment, rollback, and forward-fix paths.

During the required seven-day observation period, track severity-0/1 issues, installation failures, wrong results, backend drift, memory regressions, actual workarounds, and support response time.

**W4 exit:** public verification succeeds, authority records are correct, the bootstrap credential is revoked as required, and seven days pass without an unresolved severity-0/1 blocker.

## 9. W5 — earn beta scope through alpha adoption

Beta is not a feature-count milestone. It requires three successful alpha releases, five external applications across supported operating-system families and both supported Node majors, a 30-day window with no unresolved memory-safety/data-corruption/install/Tier-1 correctness blocker, and an explicit SemVer/deprecation policy.

Run an evidence review after each alpha and rank requests by blocked workflow, frequency, conversion cost, implementation risk, maintenance cost, and cross-backend impact.

| Observed need | One possible beta investment | Principal owners |
| --- | --- | --- |
| Repeated Float32 pipelines | Full Float32 promotion contract, not a shallow cast | dtype.rs, codecs, ufunc/reduce/linalg, adapters, js/dtypes.ts, fixtures |
| Python file interchange dominates | Genuine npy/npz parser/writer with limits | checked core module, adapters, js/interop.ts, malformed-input tests |
| Node columnar pipeline dominates | One Arrow interchange contract | js/interop.ts, dtype/copy/error policy, integration tests |
| Real supported workflow misses performance | Evidence-selected kernel/facade work | W3 owner plus preservation/memory suites |
| Platform installation friction | Expand only observed target | release matrix, platform packages, runtime docs, package tests |

Do not choose both interchange formats, all dtypes, browser/GPU support, and complete NumPy indexing at once. The beta goal is a frozen dependable contract.

## 10. Calendar and honest forecast

| Period | Work | Condition |
| --- | --- | --- |
| Days 0-3 | W0 review, coherent commit, clean A3 validation | No substantial repair found |
| Week 1 | W1 hosted rehearsal and package/safety diagnosis | Required access/runners available |
| Weeks 2-3 | W2 canaries, scorecard, peer/workflow diagnostic | Testers and quiet host available |
| Weeks 3-5 | W3 one improvement or documented deferral | Evidence identifies an attributable target |
| Weeks 4-8 | W4 promotion and seven-day observation | Same-digest canaries and authority review pass |
| Months 2-6 | W5 alpha releases, feedback-led beta scope, soak | External applications adopt and report results |

Two to four weeks remains a best-case invited-alpha path. Four to eight weeks is the realistic alpha target because hosted packaging, real users, and one repair cycle are likely. A credible beta should be forecast at three to six months: a six-to-twelve-week engineering allowance cannot by itself satisfy three alpha releases, five external applications, and a 30-day clean window.

## 11. Risks and controls

| Risk | Early signal | Control |
| --- | --- | --- |
| Mutable evidence presented as release evidence | Dirty checkout or identity mismatch | W0 clean checkout and full-SHA index |
| Cross-platform packaging failure | Missing target or unexpected fallback | W1 retained package matrix and root-only installs |
| Noise mistaken for a win/loss | High MAD/range or contended host | Preserve raw rounds; classify inconclusive |
| Kernel work misses product cost | Workflow slow despite fast microbenchmark | Attribute facade/transfer/allocation before editing |
| API/dtype creep | Experimental convenience leaks into root | Root freeze and manifest enforcement |
| Real user needs unsupported capability | Same workaround in both canaries | Record and rank it for W5 |
| Release authority gap | Exact artifact/reviewer tuple cannot be named | Rehearse no-rebuild promotion and retain receipts |

## 12. Status ledger and next action

| Item | Current state | Evidence needed to mark done |
| --- | --- | --- |
| Local native/Wasm, public-type, API, claim checks | DONE historically on clean `6dc2055` A3 checkout; changed source needs a new run | New-SHA A3, then hosted A4 exact-archive evidence |
| Transform repair and peer/workflow harness | DONE locally and included in historical `6dc2055` A3 | New-SHA A3 and full quiet-host peer/workflow result remain separate |
| Current NumPy 2.5.3 scorecard | OPEN | Three retained quiet-host reports and evaluator disposition |
| Peer/workflow comparison | Smoke lifecycle done locally; assessment open | Complete reproducible report |
| Hosted release bundle | OPEN | One digest-bound all-target rehearsal |
| Independent integrations | OPEN | Two same-digest real application reports |
| Focused performance improvement | OPEN | Attribution and decision packet |
| Public alpha | OPEN | Authorized promotion and seven-day observation |
| Beta readiness | OPEN | Alpha releases, adoption, frozen contract, and 30-day evidence |

**Next executable action:** rerun A3 on this repair's clean committed SHA before
the non-publishing hosted A4 rehearsal. In parallel, confirm the release
operator and two independent canary task/environment slots. Do not start a new kernel optimization
before W2 identifies the current user-visible bottleneck.
