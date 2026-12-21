# Competitive product implementation plan

Release strategy reconciled 2026-12-14. The competitor review below remains dated
2026-10-23. [plan.md](../plan.md) is the sole execution queue. This document
supplies its implementation detail.
[The historical plan](../plan-history.md), [preview experiments](developer-preview.md)
and [candidate ledger](alpha-candidate-evidence.md) retain earlier evidence.
Product/release contracts still live in [PRODUCT.md](../PRODUCT.md) and their
machine-readable owners; this plan does not claim an unexecuted gate passed.

Use the [implementation task guides](implementation/README.md) to execute this
plan with limited context. They supply ordered cards, exact code owners,
test cases, commands and handoffs. Read this document for product decisions;
read one selected guide for implementation. Future API/CLI names are marked
proposed and design prerequisites are not represented as completed capabilities.

The [November audit](developer-preview.md#production-readiness-audit-2026-11-15)
reopened P2 and P5.2 numerical acceptance. The
[December probes](developer-preview.md#code-and-plan-review-2026-12-12)
confirm those failures, show where NumPy agreement masks inaccurate column
statistics, and reopen P3a admission and validation. Preserve the prior
[composition](developer-preview.md#p2p3-float64-composition-and-batch-workers)
and [Float32](developer-preview.md#p52-float32-numerical-pipeline) receipts.
Their test counts and memory observations describe their original artifacts.
The [December repair](developer-preview.md#numerical-repair-2026-12-12)
passed on the [frozen Windows preview](developer-preview.md#windows-qualification-6f8c108).
Installed applications and blind integrations passed local rehearsal.
The [December goal review](node-readiness-2026-12-14.md) covers the clean
successor, the separate development measurements and the remaining gaps.
Use the [current queue](../plan.md#execution-queue) for hosted qualification
and the separate installed comparison. Reserve application acceptance for
the finalized hosted bundle.

## 1. Product judgment

ndarx has a substantial Windows-first numerical implementation, a narrow
supported surface and useful installed examples. Production readiness remains
open because layout-sensitive rounding can still affect normalization,
[Float32 application evidence](developer-preview.md#float32-application-workloads-2026-12-12)
is local, large repeated Wasm workloads still exceed the memory limit, and
distribution and cross-platform workload behavior are unproven.

Its strengths are the Rust core, explicit storage/error contracts, root versus
experimental isolation, strict TypeScript and direct NumPy fixtures. Its latest
native ordinary-memory results are substantial product progress. Current gaps
include numerical robustness on large adversarial inputs, hosted safety
coverage, deployment friction, current
competitive measurements, Wasm lifetime and exact-bundle application evidence.

The differentiator to pursue is **dependable dense numerical work inside Node
services**, with Float64 accuracy, useful Float32, predictable worker behavior,
low copy overhead and NumPy-familiar formulas. Broad ecosystem replacement,
browser/GPU support and namespace coverage are not efficient near-term goals.

### Evidence checked for the 2026-10-23 assessment

| Finding | Repository owner and interpretation |
| --- | --- |
| 57 operation records, including 50 parity-tested bounded records | `docs/tier1-compatibility.json`; `compat:validate` passes with 336 randomized cases. A record covers declared roles/layouts, not every NumPy argument |
| 59 root runtime exports, 20 types, 23 supported array members | `docs/public-api-contract.json`, `js/index.ts`, `js/supported-array.ts`; broad prototype functions remain separate |
| Six native CSV runs and six ordinary worker soaks pass | `target/native-memory-ownership-20261015/final-evidence-audit.json`; installed CSV sampled RSS 694.7–771.4 MiB, soak warm growth below 4.3 MiB. Historical execution, inspected now rather than rerun |
| Latest full JS validation recorded as 4,051 native and 3,953 Wasm tests plus 98 expected Wasm skips per Node major | [ordinary confirmation](developer-preview.md#native-owner-lifetime-diagnosis); these totals include non-root tests and do not prove breadth or speed |
| Native lifetime diagnosis is complete; axis borrowing is not | `src/external_memory.rs`, `src/lib.rs`, `crates/core/src/reduce.rs`; original 185.2 MiB growth failure still controls reopening |
| Wasm dense Float64 lifetime passed locally | [Original installed workloads](testing.md#installed-wasm-lifetime) passed on both Node majors. Keep general preview limits in place. |
| Full-sized export scratch remains | `src/lib.rs::to_f64_typed_array` calls `inner.to_f64_vec()` before allocating/copying into a JS-owned ArrayBuffer; Wasm export also materializes a vector |
| Formulas need avoidable workarounds | `js/stable-api.ts` shape/layout guards; consumer `standardized.T.copy()` before matmul |
| Pool documentation understated the bound | `pool.rs`: 32 MiB surplus within 79.96875 MiB total retained capacity per thread-local pool/arena, excluding live arrays and other pools |
| Release proof remains incomplete | Dirty source based on `5d1616b`; last A4 failed freshness before archives; no current accepted hosted bundle |

The reassessment rechecked the five source/harness hashes listed in the final
native-memory audit; they still match. It does not extend that audit to unrelated
dirty files. Contract, inventory and document checks are appropriate for this
planning change; new implementation still needs its own validation.

### Competitive landscape and implications

These sources were consulted on 2026-10-23. They establish competitors' documented
capabilities and positioning, not ndarx-versus-peer performance results.

| Reference | What users already have | Implication for ndarx |
| --- | --- | --- |
| [NumPy broadcasting](https://numpy.org/doc/stable/user/basics.broadcasting.html) and [NumPy ufuncs](https://numpy.org/doc/stable/reference/ufuncs.html) | Consistent trailing-dimension broadcasting and output controls | Familiar formulas must compose; asymmetry and obligatory copies undermine the NumPy analogy |
| [numpy-ts](https://github.com/dupontcyborg/numpy-ts) | Broad TypeScript API, multiple JS runtimes and WASM kernels; its published speed averages are author claims | Primary JS peer. Compete on matched useful workloads, accuracy, memory and deployment; do not copy its global speed headline |
| [ml-matrix API](https://mljs.github.io/matrix/modules.html) and [changes](https://github.com/mljs/matrix/blob/main/CHANGELOG.md) | Matrix views, statistics/decompositions and specialized transpose/Gram operations | A transposed covariance workflow requiring a full ndarx copy is an actionable competitive gap |
| [mathjs matrices](https://mathjs.org/docs/datatypes/matrices.html) | Dense/sparse matrix choices and broad general mathematics | Preserve a focused dense numerical product; matching its symbolic/sparse breadth is a separate undertaking |
| [TensorFlow.js on Node](https://www.tensorflow.org/js/guide/nodejs) | Distinct native CPU/GPU and pure-JS packages; documented synchronous native execution | Compare the actual backend and dtype. The repository's `@tensorflow/tfjs` dependency is not `tfjs-node`, and Float32 tensor timing is not Float64 parity |
| A specialized TypedArray loop | Minimal setup and direct access to the actual task | Necessary baseline for Node value; framework-to-framework wins alone do not establish a useful advantage |

The September 27 `62b794f` checkout scorecard is historical: Add 100K was
15.4% of NumPy throughput, Add 1M 172.0%, sums 143.6–199.7%, concatenate
114.5%, matmul 256/512 70.4%/85.3%. Later faer measurements used different
source and NumPy versions. Neither table describes current artifacts.
See the [dated scorecard](speed-claim-plan.md#quiet-host-checkout-diagnostic-2026-09-27-not-s3-acceptance).
The useful conclusion is to investigate workload size, ownership and conversion
costs, not to assert that ndarx is globally faster or slower.

## 2. Order, scope and effort

Follow the [current queue](../plan.md#execution-queue). Preserve the repaired
Float64 application paths, including a rejected constant column and a
working request after it. Keep the [Float32 application controls](testing.md#application-precision-controls)
on those same inputs. The [numerical guide](implementation/07-numerical-correctness.md)
separates the root compatibility test from the application accuracy test.

[View materialization, both dependency graphs and CI coverage](developer-preview.md#views-and-dependency-repair-2026-12-13)
have local evidence. Preserve [local fallback limits](runtime-support.md#node-targeted-wasm)
when merging shared tests, contracts and workflow changes. The full package
matrix controls publication. A quiet host controls timing. Work on either
can continue while the other is blocked.

P4.1 and local P4.2–4.4 rehearsals passed. The [P4.5 promotion checks](application-evidence.md)
passed local tests. Hosted application acceptance remains open.
P3b blocks any claim including
ordinary large repeated Wasm work. P6 retains full platform qualification,
protected promotion and monitored registry checks.

Use the [campaign estimate](qualification-campaign.md#runner-inventory-and-budget)
for the hosted work. Track approvals, engineering time and monitored days
separately.

## P0 Establish one reproducible control

**Implemented locally.** [P0.1–P0.3](implementation/01-native-export.md#p01-inspect-and-identify-the-control)
preserve the original procedure. Reuse `examples/preview-consumer/prepare-local.mjs`
for explicit archives, fresh consumer installs and local receipts. Check source
applicability, build inputs, flags, actual backend and archive hashes before
reusing a control. See [P4.1](implementation/04-preview-and-release.md#p41-assemble-the-local-windows-preview)
for the clean successor. Keep the current dirty build's identity separate.

## P1 Remove the extra native export allocation

**Implemented locally.** [P1.1–P1.4](implementation/01-native-export.md#p11-add-the-core-destination-fill-primitive)
own the allocation, lifetime and transfer regressions. Native export fills
a fresh JS-owned destination under a read guard, eliminating an 8N-byte Rust
temporary for N Float64 elements. Preserve unaligned and strided traversal,
nonfinite values, signed zero, caller ownership and transfer behavior. The
destination still allocates. Wasm staging and performance are separate issues.

Repeat the [H control families](developer-preview.md#h-ordinary-native-controls)
on the successor. For the original soak, either verify the checkout binary
against the installed digest and label the run as checkout, or reproduce H's
byte-identical test-only harness placement in a fresh consumer and verify the
actual resolved install. The unmodified ordinary runner has no package-path
flag. Keep original CSV and soak limits, C and reverse exports, both dtypes
and both Node majors. Reject regressions in allocation, errors, ownership,
memory or protected performance. Keep axis borrowing deferred.

## P2 Make the Float64 workflow compose naturally

See [P2.0–P2.5](implementation/02-float64-composition.md). P2a–c describe
the implemented scope to preserve. P2.5 adds explicit strided materialization.

**Focused statistics repair passed locally on 2026-12-12.** Retain the
[large-input controls](implementation/07-numerical-correctness.md)
on both backends for final acceptance. The existing broadcasting, transpose matmul and shape
implementations retain their historical validation records.

**Problem:** the core can represent more than the supported facade permits.
Narrowing was valuable for recovery, but arbitrary composition limits now impose
copies and make familiar formulas fail. Each slice below needs direct evidence;
underlying implementation presence alone does not promote it.

### P2a Transposed matrix inputs

The supported `matmul(z.T, z)` path accepts audited Float64 rank-2 C/F
and transpose views. Preserve `js/stable-api.ts::matmul` and the checked
`crates/core/src/blas.rs` rank-2 descriptors and `dgemm_dense` path. Retain
orientation, lock ordering, offset, empty, alias and allocation regressions.
Backend workspace is separate from full input materialization. The CSV task
keeps `standardized.T.copy()` because removing it increased ordinary peak RSS
in that application. A passing kernel test cannot reverse that decision.

### P2b Symmetric bounded broadcasting

Support NumPy trailing-dimension broadcasting for Float64 ranks 0–3 across
the five existing binary arithmetic functions and contracted comparisons.
In particular, `[N] op [M,N]` and `[M,N] op [N]` must both work; subtract,
divide and power must preserve operand order. Cover singleton axes, scalar
arrays, empty dimensions, mismatches and output-size overflow.
This new-case rank bound must not reject already-supported higher-rank equal
shapes. Arithmetic retains its existing view support; comparisons expand shapes
while retaining current C/recorded zero-stride layout limits in this packet.

Owners: `js/stable-api.ts::requireRecordedBinaryShapes`,
`crates/core/src/{broadcast,ufunc}.rs`, adapter wiring. Remove redundant
operation-specific shape rules only after equivalent checked behavior is
owned in one place. Preserve row-broadcast allocation improvements, aliases,
NaNs, infinities and signed-zero behavior.

### P2c Views, rank and statistics

Accept audited F/transpose/sliced Float64 inputs for reductions/statistics;
make reshape rank handling consistent through rank 3; make `keepdims` work
in the resulting broadcast formulas; add sample statistics with `ddof=1`
beside the existing population case. Specify empty and insufficient-count
results/errors against the pinned oracle before implementing them.
Reshape means the existing array method's input/output checks, not a new free
function. `keepdims` expands existing axis-capable operations; no-axis calls
retain scalar results, and argmin/argmax remain scalar-only. Preserve current
empty-domain deviations explicitly rather than claiming full NumPy parity.

Owners: `js/stable-api.ts`, `js/supported-array.ts`,
`crates/core/src/{reduce,stats,shape,ndarray}.rs`.
Layout support must not smuggle the rejected first-input borrowing optimization
back into axis reductions. Reuse a correct copy path when needed and document
the cost; optimize it separately only after lifetime acceptance.

### P2.5 Bounded strided materialization

Implemented locally. Supported stepped and reversed Float32/Float64 views
can be copied, flattened and converted to C order. Direct strided reshape
keeps its original restrictions. See [the regression contract](testing.md#view-and-tooling-regressions).

The [composition guide](implementation/02-float64-composition.md) owns detailed
files and cases. Require direct stepped/reversed and empty-view fixtures,
native/scalar-Wasm and installed-package checks, and ownership regressions.
Integrate the change before freezing the source and close its installed checks at P4.1.

### Shared contract and exit requirements

Every slice updates `docs/public-api-contract.json`,
`docs/tier1-compatibility.json`, `docs/adapter-capabilities.json` when needed,
`tests/types/public-api.ts`, stable-root tests and the existing NumPy fixture
generator/runner. Add bounded randomized cases to the owning families; retain
the fixture oracle version independently of performance dependency versions.
Regenerate API/compatibility docs and update `docs/alpha-limitations.md`.

At P4.1 verify complete centering, population/sample scaling, correlation and
projection from installed packages on native and forced Wasm within the
selected scope. Preserve supported behavior outside the repairs. Require
direct alias, shape, dtype and error tests and passing native ordinary-memory
results. Wasm numerical parity leaves its long-running memory hold open.

## P3 Bound lifetime work and strengthen repeated jobs

See [batch acceptance](implementation/03-workers-and-lifetime.md#reopened-batch-acceptance)
for new regressions. The two examples exist. Preserve the 100-job ordinary
schedule and the new admission and constant rejection tests on the successor. P3b.1 has a recorded design hold. P3b.2 needs a new testable
hypothesis before implementation.

### P3a A second, materially different consumer

The batch example accepts caller-owned typed arrays of varying
`[rows,features]` and projection weights. It computes column means/scales,
normalizes and projects, then returns the complete projected matrix or a
small score summary. Treat
these as different task contracts and measure their conversion/transfer costs.
Use sizes around allocator/dispatch boundaries and multiple feature widths.
Unlike the CSV correlation task, test repeated requests to the same worker,
queue backpressure, cancellation, malformed input, timeout, recovery after a
failed request and worker shutdown.

Owners: `examples/preprocess-{worker,contract}.mjs` as preserved context,
`examples/batch-preprocessing/`,
`tests/spec/alpha-consumer-workflow.test.ts`, existing package smoke integration.
Keep worker ownership in the example, not an unrequested asynchronous ndarray API.

Use one in-flight job and a queue bounded by both count and total input bytes;
declare maximum job shape/elements/bytes and reject excess before cloning.
Define clone versus transfer ownership, including detachment on submission.
Queued cancellation removes that job. Active cancellation or timeout terminates
the owned worker because synchronous native work cannot service a cancellation
message; settle every affected promise and create a replacement for later jobs.
Do not promise immediate interruption of synchronous Rust work: wait for actual
termination before replacement and measure termination latency. Hard process
deadlines require a separate child-process design.
Ordinary malformed-input recovery may use the same still-healthy worker.
Verify every output element of the full-result task with an independent JS
loop/analytic oracle, plus caller ownership, transfer costs and heartbeat delay.
The existing projection recipe converts the full matrix but returns only its
first row. Keep that contract separate from the existing full-output
and summary batch cases. Report totals and per-stage costs.
Separate uninterrupted long-lived memory checks from termination/recovery tests;
worker replacement cannot establish a memory repair. Retain the original
CSV/100-batch acceptance unchanged.

Exit: two distinct installed examples work without experimental imports; errors
and cancellation do not strand jobs or resources. This remains maintainer
dogfooding, not two independent users.

### P3b Wasm design and one discriminating prototype

Start with the existing raw/facade traces and owners:
`crates/wasm/src/lib.rs`, `crates/core/src/ndarray.rs`, `js/loader.ts`,
`js/stable-api.ts`, generated-binding build scripts and existing memory tests.
Do not edit generated `wasm-dist` glue by hand.

The completed design examined array handles, shared
backings, views, JS exports, finalizers, linear-memory growth and worker teardown.
Distinguish live bytes, reusable allocator bytes and unreclaimable high-water
capacity. Existing `js/arena.ts::free()` drops references; it is not deterministic
native/Wasm disposal.

Retain the original limit of two evidence-backed approaches across this continuation.

- Prefer a narrow adapter/ownership repair if it preserves the automatic public
  lifetime contract and has a falsifiable ordinary-run memory prediction.
- If deterministic resource scopes or host-visible storage are required, document
  alias survival, escaping results, exceptions, double release, use after release,
  nested scopes, unsupported async callbacks and native parity before prototyping.
  A new manual-free API or storage redesign is a separate contract change, not
  permitted by the old MEM2 narrow-repair acceptance.

A prototype must prove view/export safety and repeated-job boundedness. Avoid
speculative WeakRefs, dummy pressure allocations, forced GC, arbitrary delays,
memory-limit increases and broad storage rewrites without this proof.

Exit is one of: **FIXED AND VALIDATED** on the original no-GC installed Wasm
acceptance; **REJECTED** with the control restored; or **DESIGN HOLD** with a
specific remaining cause and separate implementation scope. Linear memory need
not shrink to its initial size, but must satisfy the unchanged process-memory
and warm-growth limits. A changed API's resource-managed success cannot be
reported as the old automatic-lifetime contract passing.

If held, carry the limitation into P4's preview scope. Do not keep repeating
the same probes or block P1/P2 indefinitely. Axis borrowing remains deferred
until a concrete remedy passes its original ordinary acceptance.

## Performance answer and optimization rules

Execution: [M0–M3 runbook](implementation/06-performance.md). Current scorecard
commands use `comparison-report.mjs` with the current manifest; `bench:local`
is historical-profile only. M1's `--local-package-root` mode is implemented;
retained mode still requires its original provenance. Operation/report schemas
are not interchangeable.

### A useful local answer must not depend on hosted A4

Use `benchmarks/local-comparison.mjs`, `compare-local-reports.mjs`,
`workflow-diagnostics.mjs`, existing scorecard cases and package installers.
Bind every local result to exact archive/native/JS/input bytes, source state,
Node version, CPU, backend/flavor, thread configuration, NumPy/BLAS and peers.
If a runner cannot consume a local installed package, add the smallest explicit
diagnostic mode to its existing owner; never forge retained-A4 metadata or
relax the protected evaluator. No new report/evidence system.

Preserve the pinned correctness oracle. Performance currently pins NumPy 2.5.3
and numpy-ts 1.7.0; verify installable versions at execution and retain the exact
lock/environment. A newer peer is a separate refreshed comparison, not a silent
rewrite of an old baseline. The repository's ml-matrix 6.12.0 pin predates its
documented 6.15.x features; decide and label a current-peer profile explicitly.

### Measurement sequence

1. Untimed correctness and matching contracts first. Preinstall dependencies;
   keep builds/tests/installs off the timing host during measurement.
2. Try one same-artifact A/A control and, if invalid, one retry only after an
   observable condition changes. Repeated noise means INCONCLUSIVE and a written
   host limitation. Do not spend days waiting or stop user services.
3. Retain the existing eight NumPy cases: Add 100K/1M, sum 100K/1M/10M,
   concatenate 2x100K, matmul 256/512. Measure actual installed application
   stages separately. The existing workflow runner accepts Float64 only
   and its projection cases cannot stand in for end-to-end CSV analysis.
4. Compare current ndarx, numpy-ts and specialized TypedArray references on
   identical semantics. Include ml-matrix for matrix tasks; other peers only
   when dtype/layout/output contracts match. NumPy kernel timing and a complete
   Python/file/process workflow are different comparisons.
5. Use three fresh processes for a claimed local scorecard and counterbalanced
   A/B/B/A for a change. Preserve raw samples and individual failures; show
   median plus spread. Existing per-run MAD <=5% and aggregate range <=10%
   rules govern scorecard comparability. Existing stricter packet rules remain.
6. Report allocating, reused-output and conversion-inclusive paths separately.
   Keep fixed-one-thread and inherited-thread results separate. Benchmark GC
   lifecycle rules do not replace ordinary no-GC memory acceptance.
7. Publish a short per-case verdict: current faster/slower, below target,
   incomparable, unavailable or inconclusive. Throughput percent is
   `100 * ndarx_ops_per_second / reference_ops_per_second`; latency and throughput
   percentages are not interchangeable.

### Selection and preservation

The workflow goal is at least a 20% end-to-end numerical-task improvement when
a dominant cost justifies it, not a guaranteed result of P1. The existing 80%
NumPy scorecard is a directional competitiveness target; it is not a new blocker
for a clearly labelled no-speed-claim preview. Aim to match or beat numpy-ts
on the selected Node workflows and explain costs against the TypedArray baseline.

Reject a reproducible >10% loss in a protected important case, any wrong result,
memory failure or contract break; smaller regressions still need a documented
trade-off. Existing stricter retained policies apply when that evidence is used.
With noisy timing, retain only independently demonstrated benefits such as lower
allocation or removed usability workarounds, with speed explicitly unknown.

If a repeatable bottleneck remains, choose **one** measured owner among export/ingress, view materialization,
row/column broadcasting, reduction dispatch or matmul shape/thread choice.
No generic facade/SIMD rewrite or new backend without attribution. Preserve
current large Add, sums, joins and matmul as controls. Q1/Q2 history remains
available; a stale anomaly is not a mandatory dependency of a disjoint fix.
Do not reset their exhausted retry budgets or mark them DONE from this new queue.

## P4 Deliver a useful Windows preview

Use [P4.0–P4.2](implementation/04-preview-and-release.md) for local checks and
[P4.3–4.5](implementation/08-application-acceptance.md) for application evidence.
The [dependency repair](developer-preview.md#views-and-dependency-repair-2026-12-13)
passed locally. Repeat both audits on the frozen locks. Use the
existing binding CI jobs and verify that their intended checks actually run.

The local retained Windows handoff uses the [worker fallback limits](runtime-support.md#node-targeted-wasm).
Keep the limits enforced in both executing tasks. P4.1 requires integrated numerical and worker repairs, P2.5,
P4.0 and P5.3. Collect their overlapping final acceptance in that pass.
Retain the exact consumer files with the archives. Use the qualified bytes
for local rehearsals and optional feedback.

Local deliverables:

- One reviewed Windows x64 package pair, clear Node 22/24 install commands,
  CJS/ESM/strict-TypeScript consumers, actionable `showRuntime()` diagnostics
  and both examples installed outside the checkout.
- A short limitations page: dtype/layout scope, synchronous execution/worker
  guidance, copy semantics, process versus per-array memory, and Wasm hold.
- A source/artifact-bound current local results table, including losses and
  unknowns. No generic "NumPy compatible %" or "faster than NumPy" headline.
- Reuse the existing bug form for package/backend, minimal input, expected
  and actual result, runtime, worker/memory context. External reports can arrive
  later; no imaginary tester outcomes.

Owners: `README.md`, `docs/getting-started.md`, `docs/alpha-limitations.md`,
`docs/runtime-support.md`, example docs, existing package smoke scripts and
issue templates. Keep the introduction focused on installation and useful code;
put engineering history in its owning records.

**Distribution decision, 2026-12-13.** Retain Windows archives for local
work. Deliver the experimental public alpha through the existing protected
seven-target `next` route after A3–A5. Avoid a second publisher. External
testing is optional and never substitutes for evidence from the installed
application suite.

Preparing that change is product work; dispatching paid Actions, pushing,
uploading or publishing needs the applicable separate authorization.
A local preview does not complete A3/A4/A5. Keep the functioning native product
available while Wasm or cross-platform work remains open.

The [dense Float64 repair](testing.md#installed-wasm-lifetime) covers the
original local stress schedules. Keep the enforced preview boundary until
the broader fallback matrix and package checks pass. The full alpha and
production matrix stays a later, separately scoped delivery stage.

### P4.2 Public distribution decision

Use the [release procedure](releasing.md) for `0.1.0-alpha.1` on `next`.
Retain existing bootstrap, later OIDC, provenance, support, expiry and
recovery controls. The local Windows pair cannot enter that route.
[The release guide](implementation/04-preview-and-release.md)
records enforcement work that remains before promotion.

### P4.3–4.5 Applications and blind evaluation

Maintain the [application portfolio](implementation/08-application-acceptance.md).
Telemetry, ML preprocessing and rolling financial statistics passed the
[installed matrix](developer-preview.md#p43-installed-application-rehearsal).
Preserve [blind integration checks](developer-preview.md#p44-blind-integration-rehearsal)
and reject incomplete evidence before hosted
work. Extend to signal analysis, image transformation and regression by
beta. Use real application costs and failure cases to prioritize kernel,
memory and interchange investments.

## P5 Complete Float32 then address a real interchange need

Execution: [P5.0–P5.4](implementation/05-float32-and-interchange.md). Freeze dtype
rules before coding; optional NPY needs a demonstrated example boundary first.

**P5.2 focused numerical repair passed locally on 2026-12-12.** Preserve
the [numerical regressions](implementation/07-numerical-correctness.md).
The [application formulas](developer-preview.md#float32-application-workloads-2026-12-12)
also passed locally. Finish acceptance at P4.1.

### Float32 as one vertical slice

Support construction/typed import -> views/broadcast arithmetic -> mean/std ->
matmul -> Float32 typed export. Define every operation's output and accumulator
dtype, Float32/Float64 mixing, weak scalars and error behavior using NumPy fixtures.
Do not assume the current generic types or core labels establish this contract.

Owners: `js/{dtypes,supported-array,stable-api,interop}.ts`,
native/Wasm adapters, `crates/core/src/{dtype,ufunc,reduce,stats,blas}.rs`,
public/Tier-1 contracts and existing dtype/fixture/type tests.
Provide cancellation-sensitive and badly scaled data tests, not only random
well-conditioned arrays. Retain higher-precision reference calculations and
explicit tolerances. Compare actual end-to-end memory, conversion and speed;
half-width elements do not guarantee half RSS or double throughput.

Exit: both examples exercise a documented Float32 mode on both adapters with
direct oracle coverage, no silent Float64 detour or unexpected conversion, and
preserved Float64 acceptance. Do not promote all nine target dtypes at once.
Before beta, deliberately complete or narrow the final dtype target in PRODUCT.

### Frozen Float32 slice contract — 2026-10-26

P5.0 selected **NumPy2.2.6 default Float32 result/accumulator semantics**.
P5.1 implemented the ingress/view/export rows. The table preserves P5.2's
October implementation and validation record. The December repair adds the missing outer grouping and
large-input regressions. Validate the complete P5.3 application workflows
separately.

| Family | Input/output and accumulator rule | Shape/layout, scalar/mixing and errors | Oracle IDs / implementation state |
| --- | --- | --- | --- |
| Typed ingress | Attached `Float32Array` -> owned C-order Float32 storage; no arithmetic accumulation | Explicit checked shape through global rank64/1-GiB byte bound; genuine subarrays accepted. Detached (including zero-length) and wrong typed arrays reject with TYPE; length/shape mismatch and limits with VALUE. Shared input gets a non-transactional JS-owned snapshot before adapter access. | `float32_import_specials`, `float32_import_scalar`, `float32_import_empty`; P5.1 implementation |
| Views/copy/list | T, reshape, slice and broadcast share storage; copy/flatten/ascontiguous materialization preserve Float32; lists return JS numbers | Same audited C/F/rank/grammar limits as their Float64 counterparts, not arbitrary chained-stride promotion. T/reshape through rank3; broadcast read-only. Unchanged source and independent copied outputs. | `float32_{transpose,reshape_rank3,slice_reverse,slice_offset,broadcast,copy_transpose,flatten_transpose,ascontiguous_transpose,tolist}`; P5.1 implementation |
| Typed export | Float32 ndarray -> independent transferable C-traversal `Float32Array` | C/F, offset, reversed and zero-stride inputs; never expose Rust/Wasm backing. Native fills JS-owned bytes without input-sized Rust scratch. Wasm retains one Float32 staging vector plus independent JS output; no zero-allocation claim for it. | All implemented view fixtures plus bit/transfer tests; P5.1 implementation |
| Five binary arithmetic functions | Same-Float32 array operands -> Float32 result, with Float32 element semantics; no N-sized Float64 intermediates | P2 rank0–3 broadcasting and audited arithmetic views. One JS number is a weak scalar rounded to Float32 first; overflow/underflow/nonfinite values follow the oracle without warning-emission parity. Mixed Float32/Float64 and other ndarray dtypes reject DTYPE; two JS scalars remain TYPE. | `float32_kernel_{add,subtract,multiply,divide,power}_{trailing,weak_scalar,weak_overflow}`, underflow multiply/divide. Implemented with October local evidence retained. |
| Five unary functions | Float32 input/result, preserving Float32 element/result precision; scalar libm internals need not expose a storage dtype | Audited Float32 views; special values/domain results follow NumPy (no warning parity). No full-array Float64 conversion path. | `float32_kernel_{negative,absolute,sqrt,exp,log}` and `_signed_zero`. Implemented with October local evidence retained. |
| Nine reductions | Sum/mean/prod and NaN counterparts accumulate in Float32; min/max preserve Float32. Axis outputs Float32; all-axis returns the quantized scalar as a JS number | Existing single-axis/keepdims rules and empty-domain behavior; no all-axis keepdims, dtype/out/where override. Argmin/argmax Float32 promotion is outside this initial slice. | `float32_kernel_{sum,mean,min,max,prod,nansum,nanmean,nanmin,nanmax}_{finite,cancellation,bad_scale,overflow,subnormal,nonfinite}`. October implementation evidence retained. December accumulation and large-input checks passed locally. Repeat at freeze. |
| Variance/std | NumPy's default Float32 mean, deviations, sum-of-squares and result precision, not an f64 accumulator or array workspace; all-axis returns JS number, axis returns Float32 | ddof0/1 and axis keepdims; nonempty insufficient count follows oracle NaN/Inf behavior. Existing empty variance/std error remains an explicit deviation; no correction alias or warning parity. | `float32_kernel_{variance,std}_<sample>_ddof{0,1}`, `_axis_keepdims`. October implementation evidence retained. Added constant and high-offset regressions. Repeat integrated acceptance at freeze. |
| Matmul | Same-Float32 dense rank-2 pairs -> Float32 C-order result with genuine Float32 GEMM/accumulation | C/F and audited transpose/offset inputs; no f64 input/workspace staging. Scalar/vector/batched Float32 matmul and cross-dtype mixing remain excluded in this first slice. Preserve locks, byte checks and independent output. | `float32_kernel_matmul_transpose`, `float32_kernel_matmul_rectangular`. Implemented with October local evidence retained. |

The generator retains **110 frozen source-oracle expectations** in
`tests/crossval/float32-kernel-reference.json` using the pinned correctness
oracle. That source file alone is NOT runtime parity evidence. P5.2 promotes
their equivalents and additional controls as **257 numerical cases** in the
main corpus, selected by the supported manifest and executed through the existing
shared runner. These include 88 bounded PCG64 seed71009 cases without changing
the older 336-case randomized corpus. Their Float32
tolerance is the existing `rtol=1e-5`, `atol=1e-6`, with exact dtype/shape and
NaN/Inf/signed-zero-specific assertions; do not widen it after a failing kernel.
Cancellation and overflow intentionally distinguish Float32 from wider arithmetic.

The later [Float32 masking work](benchmarking.md#float32-depth-filtering)
adds comparisons and selection. Float32 joining, dot, in-place operations, Buffer ingress/export,
new casts and range factories are not implicitly promoted. P5.3 added explicit
Float32 modes to both installed applications with intermediate dtype checks
and independent validation. Float64 defaults and ordinary limits remain.
The local results support a narrower transfer size. Public release, speed
claims and Wasm lifetime remain separate.

### Conditional NumPy interchange

If the examples need files produced by Python, implement a bounded real `.npy`
reader/writer before `.npz`, Arrow or DLPack. Start with Float32/Float64, explicit
endianness, bounded shape/rank/header length, and documented C/F-order handling.
Reject object/pickle payloads and unsupported formats. Test actual NumPy
round-trips, malformed/truncated headers, overflow and oversized allocation.

Owners: `js/p2-io.ts` as audited existing context, a small dedicated supported
format owner if needed, core byte/shape helpers, fixtures/types/contracts and
a Python-to-Node example. Existing experimental names are not proof of the
NumPy binary format. Keep this optional until it removes a demonstrated
workflow boundary; no broad I/O framework.

## P6 Expand platforms and earn release maturity

Execution: [P6.1–P6.2](implementation/04-preview-and-release.md#p61-prepare-one-cost-reviewed-wider-platform-campaign).
External actions remain separately authorized, even when preparation is complete.

First finish the local preview's advertised contract. Then select Linux/macOS
targets based on deployment need, price the actual workflow matrix and run one
frozen-source rehearsal with existing cancel/fail-fast controls. Preserve full
detector coverage at the release boundary; don't rerun expensive hosted jobs on
every repair. The exact matrix and Node/OS floors must match published claims.

Require A3/A4 and verified A5 on the same candidate. Publish only after
authorization and verify public installs. Three validated alphas, six
applications across all three OS families and both majors, 30 monitored
days and the [beta criteria](../PRODUCT.md#beta-exit-criteria) replace
adoption-based scheduling. If field reports arrive, investigate them with
the same severity rules. Adoption remains an empirical question.

## 3. Validation and maintenance discipline

- **Edit loop:** selected core/TS/contract tests for the changed owner and adjacent
  alias/error/lifetime cases. Reuse checked-in NumPy fixtures; regenerate only
  for intentional contract changes.
- **Implementation:** run affected checks early, especially for memory or
  adapter changes. Use [integrated qualification](../plan.md#one-qualification-pass)
  to collect shared final native/Wasm, both-major, installed and ordinary
  results on one source. Keep separate datasets and required repetitions.
- **Source freeze:** one complete current inventory from
  [development](development.md#required-local-checks) and
  [candidate preparation](alpha-candidate-preparation.md#52-ordered-verification-matrix),
  with `compat:check` before spending hosted minutes. Do not hard-code an old
  48/51-command count as the future checklist.
- **Timing:** isolated from builds/tests, with artifact identities and explicit
  stability decisions. Run Vitest benchmarks only in one-shot mode.
- **Docs:** update the owning contract plus this packet's status. Put raw evidence,
  failures and hashes in the existing evidence record; do not append a new
  chronology to the active queue.

Only simplify code on the affected ownership path: remove duplicated guards or
traversal when their replacement has coverage; keep root/experimental isolation.
Do not attempt a wholesale rewrite of the five implementation paths or remove
safety tests for cosmetic line-count reduction. Benchmark/release infrastructure
is already extensive; a new helper must close a concrete missing seam.

## 4. Explicitly deferred

Full NumPy namespace coverage, GPU/browser/Bun/Deno support, complex/BigInt
arithmetic, sparse arrays, FFT breadth, new BLAS backends, general graph fusion,
broad `out=`/mutable-view APIs, generalized Arrow/DLPack and all-platform release
campaigns are outside the next packets. Public output reuse can be reconsidered
after P1/P2 with a coherent aliasing/error-atomicity contract.

Axis borrowing and old allocator/threshold experiments remain deferred unless
new causal evidence identifies a safe change. A product still needs independent
users before claiming validation or beta maturity. None are currently available;
the plan produces a useful preview and an honest route to finding them.
