# ndarx product plan

Reconciled 2026-12-14. This is the **only current execution queue**.
[PRODUCT](PRODUCT.md) defines the release contract. The
[implementation guides](docs/implementation/README.md) give commands and test
cases, the [competitive plan](docs/competitive-improvement-plan.md) explains
scope, and the [preview record](docs/developer-preview.md#windows-qualification-6f8c108)
holds measurements. [Plan history](plan-history.md) and dated “next” steps
elsewhere do not schedule work.

## Goal

A Node.js developer can install ndarx without a Python runtime, use the typed
supported root to analyze telemetry and run repeated batch projections, trust
the answers, and recover from a bad request without losing work. Start on
Windows x64 with Node 22 and 24, Float64 by default and explicit Float32.
Prove numerical accuracy, bounded memory, installation and useful speed on
those tasks. Wider platforms, the final dtype contract and production readiness
have separate [release criteria](PRODUCT.md#alpha-exit-criteria).

**ndarx is still pre-alpha.** The supported API, Rust kernels, native
and Wasm adapters, both dual-precision examples and local install tooling exist.
There is no qualified current release. The [Windows preview](docs/developer-preview.md#windows-qualification-6f8c108)
is locally qualified at `6f8c108`. Use the retained files for that revision.
The [compiler probe repair](docs/alpha-candidate-evidence.md#a3-successor-b42992f)
passed clean A3 at `b42992f` on a separate repeat. [Release #16](docs/alpha-candidate-evidence.md#a4-run-49181733061)
passed the provenance fixture in all four previously affected jobs. The
ARM64 Alpine Node 22 job exited with an illegal instruction under QEMU.
The macOS ARM64 Node 24 job also logged a 790 MiB composition failure
before cancellation. No candidate was finalized. The [ARM64 repair](docs/alpha-candidate-evidence.md#a3-successor-dd583da)
passed clean A3 at `dd583da`. [Release #17](docs/alpha-candidate-evidence.md#a4-run-49222420026)
passed both ARM64 regressions but stopped on a supply-chain metadata timeout.
The [SPDX repair](docs/alpha-candidate-evidence.md#a3-successor-483a86d)
passed clean local A3 with a recorded Node 24 retry.
The [Node.js readiness assessment](docs/node-readiness-2026-12-14.md)
compares the later development build at `890b4d6` with numpy-ts.
Keep those changes outside the release freeze.

## What changes the order

| Evidence from the [December review](docs/developer-preview.md#code-and-plan-review-2026-12-12) | Consequence |
| --- | --- |
| The old global Float64 variance for 100,000 copies of `1e16` was 720815104. The fixed path gives zero. The eight-column axis-0 case still agrees with NumPy's inaccurate result. | Keep independent application checks and translate large offsets before normalization. Preserve both references. |
| Direct Float32 axis 0 gave 71.0413 instead of 70. A fast-axis copy alone still failed the CSV budget. | Preserve translation and contiguous statistics in both examples. The [measured runs](docs/developer-preview.md#float32-application-workloads-2026-12-12) passed ordinary memory. Keep [verification time](docs/developer-preview.md#batch-verification-cost) separate when repeating both schedules. |
| A request getter used to strand another job. The worker also accepted constant columns. | Keep the new atomic admission and represented-value checks in both modes. Test recovery without replacing the worker. |
| The first full npm and Rust audits failed and the safety filters omitted bindings. The repaired locks passed locally. | Keep the strict audits and test actual native and Wasm selection. Binding changes also trigger core safety jobs. |
| Forced Wasm selected scalar in the checkout and relaxed SIMD in the retained install. The two archives omit the example code. | Assert the loaded flavor and bind the exact consumer files to the archives. A package pair alone cannot reproduce the advertised tasks. |

## Execution queue

**First repair implemented and checked locally.** The
[December repair record](docs/developer-preview.md#numerical-repair-2026-12-12)
covers P2.3–2.4 and P5.2 numerical checks and P3a admission and recovery.
The [numerical suite](docs/implementation/07-numerical-correctness.md) and
[batch regressions](docs/implementation/03-workers-and-lifetime.md#reopened-batch-acceptance)
are now controls for the next change.

**P5.3 and the local P4.2 backend limits are implemented.** The
[application record](docs/developer-preview.md#float32-application-workloads-2026-12-12)
covers the independent million-row proof, both installed modes and ordinary
native runs. Keep Float64 as default and Float32 explicit. Requalify any successor.

**P2.5 and P4.0 are implemented locally.** The
[December 13 record](docs/developer-preview.md#views-and-dependency-repair-2026-12-13)
covers explicit materialization in both dtypes, dependencies, benchmark
discovery and workflow policy. These controls passed at the Windows freeze.

| When | Work and owner | Evidence that unlocks the next step |
| --- | --- | --- |
| 1. Complete | [P4.1 source and packaging](docs/implementation/04-preview-and-release.md#p41-assemble-the-local-windows-preview) | The verified candidate includes the reviewed source, locks and example closure. |
| 2. Local handoff ready | [Qualification record](docs/developer-preview.md#windows-qualification-6f8c108) | All required local product gates passed. Timing was inconclusive. Keep the speed claim open. |
| 3. Rehearsed | [P4.2 kit](docs/developer-preview.md#windows-feedback-kit-6f8c108) | Reuse the verified bytes and offline setup. Sending the kit and receiving outside reports are optional. |
| 4. Rehearsed | [P4.3 applications](docs/developer-preview.md#p43-installed-application-rehearsal) | T/B in both precisions and F in Float64 passed the 20-row installed matrix and negative controls. A3 rechecked all 18 example files. |
| 5. Rehearsed | [P4.4 blind AI evaluations](docs/developer-preview.md#p44-blind-integration-rehearsal) | Both Windows tasks passed unaided with fresh installs and hidden inputs. Repeat with fresh sessions and fixtures against A4. |
| 6. Rehearsed locally | [P4.5 application evidence](docs/developer-preview.md#p45-promotion-rehearsal) | Local gates reject incomplete or mismatched evidence. Use the [A5 runbook](docs/application-evidence.md) on a real A4 bundle. |
| 7. Passed P6.1 / A3 | [Frozen repair at `483a86d`](docs/alpha-candidate-evidence.md#a3-successor-483a86d) | Preserve the recorded failures and successful reruns. Repeat A3 for changed source. |
| 7b. **Next** A4 | [Release #17 timeout](docs/alpha-candidate-evidence.md#a4-run-49222420026) | Run one authorized [full rehearsal](docs/qualification-campaign.md) at the frozen SHA. Confirm setup timings and both independent generations within 30 seconds on the hosted runners. Require all gates and finalization in the same attempt. |
| 7c. P6.2 / A5–A6 | [Experimental npm alpha](docs/implementation/04-preview-and-release.md#p62-verify-a5-promote-and-monitor) | Rerun applications and blind tasks on the unexpired A4 bundle, review A5 and obtain separate protected approval to promote those bytes on `next`. Verify public installs and observe seven clean days. |
| 7d. Performance follow-up | [Retained-package comparison](docs/benchmarking.md#float32-and-retained-native-packages) | Keep development optimizations outside the frozen release. Measure import and export separately, axis-zero and inner-axis joins, and large sums against the unchanged build. Require owned results, unchanged numeric grouping and application memory checks. Repeat the Pyodide cases on the same finalized Windows, Linux and macOS archives. Run the native NumPy scorecard separately. |
| 8. M7–M8 | [Beta operations](docs/implementation/08-application-acceptance.md#a6-and-m7-observe-real-releases) | Add signal analysis, image processing and regression. Validate three public alphas, the six-application matrix, 30 monitored days and the full beta contract before beta promotion. |

Use the application matrix to decide where to extend the stable API.
Record a missing operation, an independent reference and a measurable
end-to-end benefit before widening the contract. In particular, existing
first-row projection consumers can already slice before export.

The maintainer can execute every application and monitor published builds.
Recruitment and adoption are outside the critical path. Run developer-owned
applications as real standalone clients. Keep optional outside reports
separate and turn reproducible issues into regression tests. Local rehearsals
cannot certify the later A4 artifacts.

**Repaired candidate qualified locally.** The [post-freeze review](docs/developer-preview.md#working-tree-review-after-1117f57)
found typed input, batch cancellation, CSV memory and build validation defects.
The repaired bundle passed three fresh million-row CSV processes per dtype
and Node major and three Node 24 Float64 contiguous exports. Preserve those
repetitions and the original limits on successors. Keep the `1117f57` ZIP
for rollback and retain adverse evidence.
Keep the verified kit separate from the inner ZIP. Retain both tarballs
and their 14 matching files together.
Revisit speed only under a separate controlled measurement plan. No public
release or hosted work is implied.

## One qualification pass

1. **During edits**, run the failing tests and adjacent ownership, allocation,
   error and type checks. Affected adapter, packaging and memory changes need
   targeted checks when introduced. Stop a failing design before expanding it.
   Coordinate edits to `client.test.mjs`, the fixture generator and manifests.
   Serialize builds, identity-writing tests and packing.
2. **Before freezing**, reconcile every intended tracked and untracked input,
   lockfile, toolchain, CPU flag, workflow and shipped document. Run cheap
   compatibility, type, audit and packaging checks first. Prepare the final
   source for review. Without an authorized clean revision, retain a local
   engineering result and keep immutable qualification open.
3. **At freeze**, run the [ordered local matrix](docs/alpha-candidate-preparation.md#52-ordered-verification-matrix)
   once on the selected source. Include full native and scalar-only Wasm suites
   on both Node majors before adding SIMD flavors. Then verify all flavors,
   install the retained pair and root-only fallback separately on both majors,
   and run direct numerical, materialization, consumer and recovery cases.
   Keep ordinary native CSV, original soak, 100-job batch and all export
   controls, plus the new Float32 application runs. No raised limits, forced
   collection, extra delays or worker recycling to pass ordinary memory.
4. **On those bytes**, run [one bounded measurement campaign](docs/implementation/06-performance.md).
   Separate the eight operation cases, comparable workflow diagnostics and
   actual installed application costs. Report per-case results, regressions,
   unavailability and noise. Investigate reproducible material losses before
   handoff. Inconclusive timing permits a preview with speed explicitly unknown.
   Correctness, safety, install and memory failures always block the affected scope.

Use one [receipt](docs/implementation/README.md#completion-and-handoff) per
source/artifact set. Reference a check across cards only when source, bytes,
inputs, environment, workload, limits and required repetitions match. Keep
failed results. Repair the owning case and rerun focused checks first. A changed
candidate needs its own complete freeze record. Reuse an eligible same-SHA
record for wider qualification only when every required condition still holds.
Never combine runs from different candidates into a pass.

## Task-card completion map

| Area | Current disposition |
| --- | --- |
| P0/P1, P2.0–2.2, P5.0–5.1 | Local control, direct native export, composition and Float32 interchange implemented. [P1.3 passed on the frozen candidate](docs/developer-preview.md#windows-qualification-6f8c108), including three Node 24 contiguous runs. Preserve the [native evidence](docs/developer-preview.md#native-owner-lifetime-diagnosis), explicit CSV transpose copy and owning axis copy. Axis borrowing remains deferred. |
| P2.3–2.4, P3a, P5.2 | Focused [repair and installed checks](docs/developer-preview.md#numerical-repair-2026-12-12) passed locally. Integrated Windows checks passed. Preserve [earlier composition](docs/developer-preview.md#p2p3-float64-composition-and-batch-workers) and [H controls](docs/developer-preview.md#p52-float32-numerical-pipeline). |
| P5.3 | [Both modes](docs/implementation/05-float32-and-interchange.md#p53-prove-useful-complete-workflows) passed focused checks. P4.1 installed and memory controls passed. |
| P2.5 | Float32 and Float64 view materialization implemented and tested locally. P5.4 NPY remains deferred until a real file boundary requires it. |
| P4.0–4.2 | Local audits and worker limits passed. Local handoff and kit ready. Hosted verification remains open. Outside feedback is optional. |
| P4.3 | [Local application matrix](docs/testing.md#installed-application-matrix) passed. Keep S/I/R and non-synthetic input coverage for beta. |
| P4.4 | [Both local blind tasks](docs/testing.md#blind-integration-evaluations) passed. Keep the public packets separate from grader inputs. |
| P4.5 | A5 replay and promotion gates implemented and tested locally. Real candidate evidence, approval and hosted verification remain open. |
| Performance M0–M3 | Current same-artifact timing inconclusive. No current accepted NumPy/peer ratio. Preserve Q1/Q2 decisions and retry budgets. The 80% NumPy throughput target needs comparable evidence before any claim. |
| P3b.1–2 | Design completed, repair on hold. The last repeated large Wasm workload exceeded the 1 GiB stop. Reopen only with a testable ownership hypothesis. |
| P6.1–2 | A3 passed at `483a86d`. Hosted validation of the SPDX fix, A5 evidence, protected publication and post-release validation remain open. |

## Scope and release decisions

The local **Windows engineering preview** uses retained archives with matched
examples. The [worker limits](docs/runtime-support.md#node-targeted-wasm)
require native for repeated large jobs. Promising
those jobs on Wasm makes [P3b acceptance](docs/implementation/03-workers-and-lifetime.md#p3b2-test-only-the-justified-prototype)
a prerequisite. A narrower preview leaves the general Wasm issue open.
The Windows preview remains local. Use the existing protected `next` path
for the first experimental npm release. No separate two-package publisher.

[P6](docs/implementation/04-preview-and-release.md#p61-prepare-one-cost-reviewed-wider-platform-campaign)
retains full scope and cost review, clean A3, hosted A4 with root plus seven
native archives and four observations, verified A5 application and blind
evaluation results, authorized promotion and registry validation.
[Beta](PRODUCT.md#beta-exit-criteria) also requires controlled performance
and memory, upgrade and operating policy, and completion or deliberate
narrowing of the nine-dtype target. [RC and stable](ROADMAP.md#after-beta) require their own
tested channel policies, exact-package reruns, approval and recovery.

Update developer docs and evidence with behavior. Keep the supported root
separate from experimental APIs. No new benchmark or release framework.
Commit, push, hosted spend, sharing and publication require authorization.
