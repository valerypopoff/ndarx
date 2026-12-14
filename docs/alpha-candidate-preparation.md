# A1.4/A2 completion record and A3 candidate-validation matrix

**2026-12-14.** The [ARM64 successor at `dd583da`](alpha-candidate-evidence.md#a3-successor-dd583da)
passed all 99 Windows commands, Linux gates and four pinned Linux builds
in a fresh repeat. Finish the heavy Linux builds before running timed tests.
Use dedicated temporary storage for the Debian suites and keep failed logs.
Keep `cargo test --locked -p ndarx-node external_memory --features benchmark-diagnostics`
and all three [composition cases](testing.md#native-memory-controls) in the matrix.
Verify the Linux phase failure controls in a real POSIX shell and inspect
the [native runner mapping](releasing.md#linux-release-builds) in both workflows.
Keep the bounded-command tests on both Linux Node majors, including timeout
and cancellation. Exercise the provenance fixture with a cold Rust
toolchain on both majors. Require no automatic download, the existing
10-second deadline and the full input digest. [Release #17](alpha-candidate-evidence.md#a4-run-49222420026) passed the
ARM64 installation and memory regressions. For downloaded bindings, activate
the pinned Rust toolchain, fetch the locked dependency sources, then run
the full suite with Cargo offline as described in [releasing](releasing.md#ci-release-sequence).
Record cold setup separately. On Debian, build the loader, TypeScript and
addon before the workflow diagnostics that resolve the local package.
Keep competing compiler workloads out of timed Git and metadata checks.

Commit reconciliation (updated 2026-09-23): A1.4/A2 is committed as
`2bcb8f4a37d7a84fe9c92986270640bea2282610`, and the Node-CLI transform and workflow-
diagnostic source packet is committed as `b84eda531886d18fc14699c510cebc42bb3c21c4`.
A3 passed historically on frozen `c641dcffbebee4750a731890abe424bf6374b7f2`, but
later review found that failed Git probes could look clean in diagnostics and ambient
`GIT_*` overrides could redirect build identities to another repository. The hardened
`6dc20553c09c66e5426789218c4761cb625ee300` successor passed its own complete
A3 matrix. The subsequent checkout-report attribution, shared Git/index-flag checks
and Cargo-watch repair are included in `afbda2d9b4be863cc85403823f0e73d8f41a051e`,
whose own complete A3 matrix is indexed in [the evidence ledger](alpha-candidate-evidence.md).
Subsequent release-pack checkout matching and SBOM/regression-gate Git-probe
repairs do not inherit that matrix. Their committed `b68396b` successor has
its own complete clean-SHA A3 run in the evidence ledger. The later
release-integrity hardening passed a separate clean-SHA run at `c247570`,
also indexed there. The later package/publication snapshot repair and retained-workflow
diagnostic changes passed their own clean-SHA A3 run at `8ab8eaa` on 2026-09-26.
Its first hosted A4 attempt exposed lockfile, audit-install and macOS test
portability failures. The corrective `ddac1b4` source passed a new complete
clean-SHA A3; its replacement A4 found further product and CI failures. The
`09e696e` successor passed another full clean-SHA A3, but its hosted A4 found
an adjacent slice defect and portability/resource failures. The repaired
`8139a61` source passed a separate 51-command clean-SHA A3 audit; its hosted
A4 found two test-harness faults and did not produce an eligible bundle. The
`ecc1fc5` repair passed a completely separate 51-command clean-SHA A3 retry;
the first same-SHA worker-IPC failure is preserved, not merged into that pass.
Its non-publishing A4 run `36242039532` found a real empty-view C-copy panic
in extended fuzz. The `01a3a61` empty-copy repair passed a new 51-command
clean-SHA A3 and 12-artifact audit. Its A4 run `36256516775` passed all three
extended fuzz targets and archive assembly, but failed downstream packed tests,
Linux archive identity, observations and Node 24 registry rehearsal. Those
archives are diagnostic only. The `f48e534` downstream-gate repair later
passed a separate 51/51-command clean A3 and 12-artifact audit, recorded under
`target/a3-f48e534-logs/`. No A4 was run for that SHA. The later
`5d1616b` source passed its own isolated 51-command local A3 and 12-artifact
audit, but its hosted A4 run `36344595275` exposed stale generated
compatibility-matrix counts and was canceled to limit paid minutes. That
same-SHA A3 was incomplete against CI's freshness gate; it cannot be reused
for a repaired source.
`e5c2af6` first exposed a
RustSec advisory; `c641dcf` fixed the lockfile and repeated every row with captured logs. The
[forward execution plan](alpha-execution-plan.md) connects this matrix to hosted archives,
real applications, current performance and the beta scope decision.

Planned and implemented locally 2026-09-14; `8ab8eaa` A3 run validated 2026-09-26.
**Historical status: `5d1616b` passed the previous local A3 matrix, but A4 run
`36344595275` found a missing compatibility-freshness gate. A4–A6 OPEN.** A1.4 and A2's
source dispositions are complete. `b84eda5` repaired the test-imported Node-CLI
transform failure, but its isolated A3 run found an API-reference CRLF/LF false
failure. `9c604c8` repaired that checker, then its full native suite exposed an
LF-only release-workflow fixture mutation in `runtime-support.test.ts`.
`2050c9b` normalized that fixture but then exposed a benchmark-worker hashbang
outside Vitest's prior `scripts/`-only transform. `cca93f7` widened that transform,
and its snapshot-LF successor `e9984d2` passed both full backend suites, all three
identity-bearing Wasm builds, package smokes and diagnostics. Its exact NumPy 2.2.6
fixture-freshness run then marked two semantically unchanged LF JSON fixtures dirty in a
Windows `core.autocrlf` checkout. `a3be8bc` pinned those paths and passed the local
suite/build/package/harness/fixture rows, but its full development audit exposed two high stale
transitive findings. All six immutable SHAs are ineligible. The inspected audit-lockfile
successor `77deec0` has no complete candidate-specific evidence index. The later
`e5c2af6` attempt is also ineligible as recorded above. None of their rows are spliced into
the historical `c641dcf` record, and that record cannot validate the hardened source.**

This is the implementation-level expansion of A1.4, A2's source review and A3 in
[the alpha delivery plan](alpha-delivery-plan.md). That document owns milestone status;
[plan.md](../plan.md) owns priority; this document owns this packet's execution details.
It adds no release framework, performance policy, public API or publishing authority.
After completion, retain it as the packet's acceptance record, not another active queue.

## 1. Outcome, boundaries and dependency order

Deliver a small, tested evaluator repair; explicit decisions about the three provisional
source changes already included in ndarx; and one clean, isolated, fully logged local
candidate validation suitable for the existing hosted rehearsal. If commit authority or a
required environment is unavailable, finish the independent work and hand off the exact
remaining action. Do not call an uncommitted tree an immutable candidate.

The product's Float64 contract, joins, equal-batch matmul and worker workflow remain DONE
locally. Do not expand them during this packet unless a reproduced contract defect demands
a bounded repair. No new Add loop, pool policy, BLAS backend, dtype, interchange format,
collector abstraction, trusted workflow or protected baseline is planned here.

Execution order:

1. Capture the actual starting state and add the failing scorecard regression.
2. Repair portable identity comparison and preserve per-run receipts.
3. Prove independent retained-install composition and CLI failure behavior.
4. Complete exact-source risk dispositions, using existing evidence honestly.
5. Review/commit when authorized, validate the exact SHA in an isolated checkout, then
   attach final local memory/package evidence to the dispositions.
6. Hand off that SHA and the remaining external prerequisites to the release operator.

In parallel, the maintainer prepares the A5 environments, tasks, references
and blind grading. A quiet benchmark host and NumPy 2.5.3 are unnecessary
for steps 1–4. Hosted A4 needs operator authority. A5 requires the healthy
A4 bundle and the [application protocol](implementation/08-application-acceptance.md).

### Planned completion checklist

- [x] Same-archive reports from independent installations pass portable identity checks.
- [x] Changed immutable bytes/conditions and malformed evidence continue to fail closed.
- [x] Each original report and per-install provenance receipt remains traceable.
- [x] Floor, instability and invalid-input CLI outcomes are covered and documented.
- [x] All three live provisional-source decisions are recorded, with safety fixes separate.
- [x] Reviewed release-integrity changes are committed at `c2475708b2276b88823b8c3927b7e233d12c6a64`; historical `b68396b` evidence remains separate.
- [x] Clean isolated source, local package and memory validation pass on historical `c247570` with 48 original command logs, 11 key artifact hashes and both memory tiers in `target/a3-c247570-logs/`.
- [x] The later package/publication snapshot repair and retained-workflow diagnostics passed the full clean-SHA A3 matrix at historical `8ab8eaa`.
- [x] The hosted-failure repair passed a new full clean-SHA A3 matrix at `ddac1b4`, including npm 11 and fuzz-lock preflights.
- [x] The empty-index repair passed a separate full 51-command clean-SHA A3 at `09e696e`; its hosted run found additional blockers, so this is historical health only.
- [x] The empty-slice and hosted-check repair passed a separate full 51-command clean-SHA A3 at `8139a61`; its hosted run found two harness faults, so no archive or timed result is accepted.
- [x] The harness repair at `ecc1fc5` passed a new complete 51-command A3 retry; its first failed same-SHA worker attempt remains separately retained.
- [x] The empty-copy repair found by `ecc1fc5`'s hosted bounded-array fuzzer was committed at `01a3a61` and passed its own 51-command clean-SHA A3 before A4 run `36256516775`; that run failed downstream, so this is historical health only.
- [x] The downstream-repair successor `5026f5a` passed clean A3. Its hosted attempt found Float32 fixture drift.
- [x] The fixture repair at `21b10aa` passed A3 including pinned Linux regeneration. A4 passed the fixture job and exposed a Linux native crash.
- [x] The worker repair at `521469b` passed A3 and all hosted quality and safety prerequisites. A4 stopped in Linux packaging.
- [x] The Docker repair at `d7d8929` passed clean A3 and all hosted builds. Release #11 stopped on comparison RSS and ARM64 trace checks.
- [x] The repaired successor `48c620e` cleared both regressions locally and passed fresh A3. Hosted verification is open.
- [x] The native memory repair `73aa805` passed clean A3 and 36 additional composition runs with the original limits. Its macOS memory checks passed in Release #15.
- [x] The process repair `24a09f1` passed clean A3 and all 570 Linux diagnostics. Release #15 stopped on the provenance fixture.
- [x] The probe repair `b42992f` passed a fresh A3 repeat. Release #16 passed the four affected fixture assertions and exposed two ARM64 blockers.
- [x] The inventory-corrected `dd583da` passed clean A3 and 63 extra composition checks. Both regressions passed in Release #17. The inventory timeout remains open.
- [x] The handoff names the remaining hosted, operator and application gates without claiming them DONE.

No real speed result, protected performance PASS, hosted archive or release is implied by
checking the first four boxes.

## 2. Starting-state capture and change boundary

Run `npm run compat:check` on the intended checkout before creating the
candidate commit. If test definitions changed, regenerate the inventory
with `npm run compat:matrix`, review both generated files and recheck.
Keep the post-build inventory gate. See the [stopped attempt](alpha-candidate-evidence.md#a3-stopped-at-2191fed).

**Owner:** implementer. **Expected duration:** 30–60 minutes including the failing test.

1. Recheck `git status --short`, `git diff --stat`, branch and full HEAD. The planning
   baseline is `940389e8b62430fd7891bb141b4e3b8f59fe3fa9` with documentation edits; do not
   assume that remains the execution baseline. Preserve existing changes and ignored
   diagnostic packages/reports. Never reset or replace the user's tree to simplify setup.
2. Read A1.4 and the three A2 ledger rows. Identify any intervening code changes and decide
   whether they affect this packet's assumptions before choosing a candidate SHA.
3. Search consumers of `evaluateCurrentAlphaPerformanceFloor` and the
   `ndarx-current-alpha-performance-floor` verdict. At planning time only the evaluator,
   CLI and focused tests consume it. Recheck before changing output shape.
4. Add a failing pure regression first: three valid current-policy reports, identical
   immutable archives/source/conditions, distinct completion times and distinct provenance
   receipt hashes. Assert each input passes the existing comparison schema before testing
   composition. The current code must reject this fixture for the documented identity
   mismatch, not because a field, dependency or measurement is missing.

### Expected file changes

| File | Intended change | Must remain unchanged |
| --- | --- | --- |
| `benchmarks/alpha-performance-floor.mjs` | Portable identity, per-observation receipt traceability, accurate CLI help/JSDoc | Eight-case selection, oracle, ratios, stability limits, raw-round recomputation, no-release-claim policy |
| `benchmarks/alpha-performance-floor.test.mjs` | Identity/condition mutation matrix, stability distinctions, CLI/output behavior | Existing negative assertions and fixture validity |
| `tests/spec/retained-benchmark-provenance.test.ts` | Three independent installed roots through the existing injected runner seam | Installation isolation, owned cleanup, archive immutability and cancellation tests |
| `tests/support/candidate-observation-fixture.mjs` | Only a small reusable fixture option if the tests genuinely need it | Existing alpha/protected/candidate fixtures and default semantics |
| `docs/benchmarking.md`, `docs/development.md` | Correct verdict/command contract and completed integration status | Distinction between historical, current-scorecard, alpha and beta evidence |
| `docs/alpha-candidate-evidence.md`, delivery plan, `plan.md`, `ROADMAP.md` | Actual source dispositions, validation references and synchronized statuses | Unexecuted hosted/application/publication boxes stay OPEN |

`scripts/artifact-provenance.mjs`, `scripts/benchmark-retained-package.mjs`, shared
comparison schemas, producer policies and Rust kernels are inspect/test dependencies,
not expected production edits. Change one only after reproducing a defect at that owner.

## 3. A1.4 implementation design

### 3.1 Portable artifact identity versus per-install receipt

`reportIdentity` currently includes `source.releaseProvenance.sha256`. That digest hashes
a real JSON file containing the randomly chosen installation path. It is useful evidence
of that installation, but it cannot be the equality key for three independent installs.

Use a small local portable-identity projection. Follow the existing principle in
`benchmarks/protected-baseline-schema.mjs::protectedComparisonBuild`, without importing its
protected acceptance policy or introducing a shared abstraction for one caller.

| Data | Cross-report rule | Traceability rule |
| --- | --- | --- |
| Source revision and package name/version | Exact equality | Preserve in the common verdict source |
| Native artifact SHA-256 and size | Exact equality | Preserve both, not merely package version |
| Emitted JavaScript closure and runtime identity | Exact equality of the current semantic fields | Preserve current fields; do not collapse away closure inventory/count/algorithm |
| Release manifest SHA-256 and archive name/file/digest records | Exact equality as an archive set | Sort a copied archive list deterministically after duplicate validation; never mutate caller reports |
| Temporary package root, provenance-file path and provenance-file SHA-256 | Not cross-install equality keys | Keep the original reports; include each receipt digest in its own verdict observation |
| Host/runtime/compiler/dependency/NumPy/thread/methodology conditions | Existing exact comparison remains | Do not normalize away a real configuration difference to make the fixture pass |
| Original completed report bytes | Distinct inputs at the CLI boundary | Keep `inputs[].path` and SHA-256 from `readReport`, in observation order |

Do not modify provenance generation or make temporary directory names deterministic. Do
not strip the receipt hash out of original reports or change the shared reader's validation.
Distinct receipt hashes are allowed, not required: separate observations from one retained
installation may legitimately share a receipt, while their completed report bytes/times differ.

Validate each report before projecting identity. Preserve clean-source, retained-package,
established artifact match, exact custom-manifest-only ineligibility, current lifecycle,
all eight cases, NumPy 2.5.3, fixed-one-thread conditions and required observed-pool checks.
Duplicate/missing archive records must not become valid because a normalization step hides them.

### 3.2 Verdict compatibility and CLI semantics

Keep the existing evaluator function signature and CLI arguments. The common `source`
object should contain portable identity only. Add the validated receipt hash beside each
`observations[].generatedAt`; CLI `inputs[]` already retains original report-file digests.
Keep observation ordering aligned with CLI input ordering. Avoid adding absolute temporary
paths to the aggregate verdict; those remain in the original evidence where necessary.

Because removing `source.releaseProvenance.sha256` changes the existing verdict shape,
version this **existing diagnostic verdict** explicitly (schema 2) and test that shape.
Do not change any comparison-report, candidate-record or protected-envelope schema.
There is no conversion job: historical verdict/report bytes remain untouched, and fresh
evaluation produces the new verdict. If the consumer search reveals another reader, update
that reader and its tests in this same bounded patch rather than silently breaking it.

Keep exits compatible:

- **0:** every required row meets throughput and stability limits.
- **1:** comparable evidence fails a floor or stability check; inspect `failures` per row.
- **2:** malformed, missing, duplicated or incomparable evidence, or failed CLI/output I/O.

Update `main` help and the evaluator JSDoc; both currently equate exit 1 with a below-floor
result. Within-run MAD, aggregate MAD and aggregate range mean **inconclusive performance**,
even if the same row also fails a ratio. Stable below-floor measurements demonstrate a
shortfall. Do not introduce another status vocabulary or silently alter the thresholds.
Keep `acceptanceEstablished: false` and the existing no-release-claim reasons.

### 3.3 Required regression matrix

Use named, table-driven mutations of valid fixtures. Each negative case should fail at
the intended boundary; validate or repair unrelated derived metadata in the fixture so
the test does not accidentally pass because some earlier unrelated field is malformed.

| Family | Cases | Expected outcome |
| --- | --- | --- |
| Portable positive | Different install paths and actual receipt hashes; same archives in different list order; repeated receipt with distinct genuine report inputs | Same portable identity, stable rows pass, receipts retained |
| Immutable identity | Change source SHA, package version, native digest/size, closure digest/metadata, runtime identity, manifest digest, archive name/file/digest | Reject; a common version or one unchanged hash cannot hide different bytes |
| Missing/ambiguous archive evidence | Missing root/platform record, duplicate name/file, missing/malformed receipt or manifest digest | Reject before identity projection |
| Conditions and policy | Changed Node/compiler/dependencies/backend, NumPy version/config/pool count, thread policy, or rounds/lifecycle; missing required field | Reject, without broadening the manifest or accepted environment |
| Input cardinality | Two/four reports, duplicate timestamps, duplicate paths or original bytes | Reject through the owning pure/CLI boundary |
| Numerical floor | Exactly 80%, stable just below 80%, one failing observation among otherwise passing observations | Boundary passes; either shortfall fails without averaging the failing run away |
| Stability | Within-run MAD, aggregate MAD, and aggregate range failures; mixed noise plus shortfall | Exit 1 with precise failure reasons, not a stable-slowdown conclusion |
| Non-mutation | Deep-freeze or snapshot input reports before evaluation, including archive arrays | Original report content/order remains unchanged |
| Output policy | Existing output/in-progress marker, fresh output, malformed input before publication | No overwritten evidence or false success; fresh schema-2 verdict preserves aligned receipts/input hashes |

Use current policy constants (80%, 5% MAD, 10% aggregate range). Prefer exact/easy-to-audit
round vectors; recompute summaries and pairwise rows with existing helpers. Do not inject
an inconsistent median and assume raw-round validation is being exercised.

### 3.4 Real retained-runner composition test, without real benchmarks

Extend the existing fixture in `tests/spec/retained-benchmark-provenance.test.ts` minimally:

1. Reuse one immutable fixture archive metadata set and source/package identity.
2. Create three physically distinct owned temporary installation roots with the required
   package/dist/Wasm inventory. Keep package bytes the same. Do not reuse one root or one
   provenance JSON file for all observations.
3. Invoke `runRetainedBenchmark` separately for each root through its existing injected
   archive/consumer/command boundary. Let the production runner write the provenance file.
4. In the injected producer callback, find the actual `--package-root` and
   `--release-provenance` arguments and use `readRetainedReleaseProvenance` while the
   owned installation still exists. Build the current-policy fixture report using its
   actual returned manifest/archive/receipt fields, not a manually equalized hash.
5. Preserve each completed report outside the temporary installation before cleanup.
   Assert three distinct roots and provenance-file digests, unchanged archive contents,
   and cleanup occurring after producer completion. A fixture may spy on cleanup; the
   existing afterEach must still remove every owned fixture root.
6. Validate all reports, compose them, and verify common portable identity plus three
   original receipt digests. Repeat with one changed immutable archive field and require
   rejection. Retain the pre-existing runner cancellation/ownership tests.

Only measurement values are synthetic. This test proves real runner/reader/evaluator
composition, not native execution, archive authenticity, timing, host control or release
acceptance. It needs neither Python, npm registry access nor a real native build.

### 3.5 Focused verification and completion

Run sequentially where an entrypoint writes build identity:

```bash
node --test benchmarks/alpha-performance-floor.test.mjs
npm run test:ci -- tests/spec/retained-benchmark-provenance.test.ts
npm run bench:comparisons:test
npm run typecheck:harness
npm run docs:claims
node scripts/check-doc-links.mjs
git diff --check
```

The CLI tests should invoke `main` or a fresh Node process against fixture reports, capture
exit/output, and verify atomic output behavior. No quiet-window measurement is involved.
Check the documented retained-runner argument routing without installing/timing anything.
If only evaluator/tests/docs changed, do not rebuild Rust or rerun the complete product
matrix here; A3 owns that once. If a shared provenance owner changes, also run its candidate/
observation/retained tests and reconsider whether the larger diff is actually necessary.

**A1.4 DONE locally:** the original failing regression, cross-install integration, negative
matrix, CLI and docs pass; verdict schema change is explicit; no evidence-policy weakening.
Remove the outstanding-gap warning only then. A1's tooling status may become DONE locally;
the actual three-report current scorecard remains OPEN until real collection/evaluation.

### 3.6 Implementation record — 2026-09-12

The bounded repair is in `benchmarks/alpha-performance-floor.mjs`. Its schema-2 diagnostic
verdict now compares only the portable source/package/native/JavaScript/runtime and retained
archive-set projection. `source.releaseProvenance.sha256` remains mandatory on every validated
report but is emitted as `observations[].releaseProvenanceReceiptSha256`, rather than being
mistaken for a shared archive identity. The common verdict intentionally contains no
installation path or receipt hash. The scorecard additionally requires the complete sanitized
`showRuntime()` identity (package, backend, platform and Node-runtime sections), so a partial
general comparison report cannot stand in for a retained current-alpha observation. It rejects
contradictory backend fields too: native reports have null Wasm/fallback fields and their target's
platform package, while Wasm reports identify a flavor and fallback with no native package.
After validation, its short verdict uses same-directory exclusive creation, so a pre-existing
verdict or unfinished attempt marker remains untouched rather than being replaced.

`benchmarks/alpha-performance-floor.test.mjs` covers three different installation roots and
receipt digests, reordered archives and non-mutation; source, package, native, closure,
native-size, runtime, manifest, archive-name/digest/filename differences; incomplete receipts/archive
records; stability versus stable below-floor outcomes; and CLI fresh-output/no-overwrite
behavior. Each identity mutation remains schema-valid so it proves the evaluator boundary,
rather than an earlier report-validator failure. `tests/spec/retained-benchmark-provenance.test.ts` drives three real temporary
retained-runner installations through the production provenance reader before cleanup, then
composes their reports. It also proves an archive change remains rejected. The focused
comparison harness (64 tests, one platform-specific skip) and retained-provenance suite
(44 tests) pass. No Python profile was installed and no timed scorecard was collected.

## 4. A2 exact-source decisions

**Owner:** implementer prepares the evidence; maintainer reviews candidate inclusion.
**Output:** complete the existing three rows in `alpha-candidate-evidence.md`, not a new
machine approval schema. The no-speed-claim scope is already selected and need not be asked again.

For each row record: full source SHA (or explicitly provisional working-tree identity
before commit), relevant symbols/file digests, hypothesis, original diagnostic references,
current correctness evidence, local memory/workflow evidence and its source coverage,
inclusion decision/reviewer, remaining performance uncertainty, and a reopening trigger.
After the final commit, replace provisional identity with the actual SHA without relabeling
older measurements as if they were collected from it.

### 4.1 Worker-aware full reductions

Inspect `crates/core/src/reduce.rs::should_use_parallel_reduce_all`,
`with_reduction_worker_counts` and the existing heuristic/semantic tests; check
`crates/core/examples/sum_dispatch.rs` and stable/native scalar dispatch only as needed.

- Preserve dtype/layout/size eligibility before querying the Rayon worker count. Small or
  unsupported reductions must not start a pool just to discover it has one worker.
- Confirm one-/two-worker behavior, threshold neighbors, sum/mean/prod/nansum and min/max/
  arg reductions, empty and special-value semantics, and the no-default-feature path.
- Reuse core tests and the direct/randomized root evidence. Do not modify thresholds or
  accumulation algorithms while reviewing the guard.
- Keep the historical anomaly explicitly UNKNOWN unless independently explained. Isolated
  repeat-stable gains do not close noisy competitor/preservation rows or prove its cause.
- Reopen on a correctness failure, repeatable material regression under Q1's existing
  protocol, or an installed application workload affected by dispatch. Q1 retains its one remaining
  changed-condition retry; this source review consumes none.

### 4.2 Quantized pool retention and independent safety repairs

Inspect `normalized_alloc_capacity`, `BufferPool::take`, `try_push_into_pool`,
`try_take_buffer`, `return_buffer`, arena merging and their existing tests in
`crates/core/src/pool.rs`. Record the current cap/quantum constants from source, not memory.

- Separate 16 KiB capacity quantization and surplus retention policy from TLS destruction/
  borrowed-cache safety. Review current 32 MiB surplus and overall retained bounds; they
  are per pool/arena, not a universal process RSS ceiling.
- Keep checked request sizes, smallest-fitting reuse, capacity accounting, allocation
  failure, zeroed logical bytes, nested-arena and last-view ownership regressions.
- Explicitly retain `thread_local_array_drop_survives_pool_teardown`,
  `borrowed_global_cache_does_not_block_allocation_or_drop` and the borrowed-arena fallback
  coverage. A policy rollback must not erase those safety changes.
- Record Q2's retained-batch/size-order latency and RSS warnings without inventing a
  keep/reject performance decision. Fresh local memory health is required in A3; exact
  retained archive memory health remains A4.
- Reopen on a failed health bound, crash/reentrancy/lifetime issue, sustained growth in a
  real task, or Q2's controlled latency/RSS decision. No increased cap or whole-file rollback
  is part of this packet.

### 4.3 Borrowed preallocated-output metadata

Inspect `crates/core/src/ufunc.rs::binary_ufunc_into`, its equal-shape borrowed broadcast
metadata path, alias snapshots/ordered locks, and the ndarray metadata/storage invariants.
This is distinct from the allocating `binary_ufunc` fast path.

- Preserve dtype/read-only/shape error order and failure-before-mutation behavior.
- Preserve strided/broadcast outputs, same-storage reads, partial overlap, empty/scalar
  arrays and integer semantics. Do not bypass layout/size validation to retain a fast path.
- Reuse the `test_binary_into_borrowed_metadata_*` tests, alias snapshot tests and
  `crates/core/tests/{preallocated_allocations,preallocated_add_placements}.rs` under both
  feature configurations. The allocation claim remains limited to its documented warmed,
  uncontended aligned Float64 case, not every operation/shape/thread.
- Keep the 100K ordering/placement warning separate from the proven local 1K result.
  Reopen on alias/output corruption, a checked-bound failure or controlled regression.

### 4.4 Decision rules and the A2/A3 boundary

| Finding | Source disposition | Next action |
| --- | --- | --- |
| Contract/safety tests pass; no reproduced blocking defect; speed evidence incomplete | INCLUDE FOR ALPHA, performance decision OPEN, final candidate health pending A3/A4/A5 | Explain rationale/limitation; proceed to A3 without a speed claim |
| Wrong values, crash, unsafe lifetime, invalid output mutation or failed reproducible memory health | REVISE; candidate blocked | Add owning regression and bounded repair, then refresh affected evidence before freeze |
| Missing local environment/evidence needed to judge safety/health | BLOCKED, exact missing check named | Complete independent work; do not sign off the missing check |
| Removal is proposed solely because timing is unavailable | No automatic rollback | Review an isolated change with equivalent safety/contract coverage before deciding |

Source-review completion may precede final clean-candidate health evidence: explicitly list
the pending A3 checks in the row. A3 must close them before the handoff. A4/A5 are later
archive/application acceptance, not prerequisites that circularly prevent the A2 review.
Do not mark measured Q1/Q2 performance decisions DONE when source inclusion is approved.

### 4.5 Implemented source dispositions — 2026-09-12

These decisions apply to the source owners at `940389e8b62430fd7891bb141b4e3b8f59fe3fa9`;
this packet changes only evaluator/tests/docs, so it does not alter the reviewed Rust owners.
They are alpha inclusion decisions, **not** performance acceptance.

| Owner and included behavior | Focused evidence refreshed | Alpha disposition, limitation and reopen trigger |
| --- | --- | --- |
| `crates/core/src/reduce.rs::should_use_parallel_reduce_all` | The parallel threshold/worker and dtype/layout/operation tests pass (2 tests). The guard requires contiguous Float64, an eligible reduction and at least two Rayon workers; it does not start a pool merely to discover one worker. | **INCLUDE FOR ALPHA; Q1 performance OPEN.** Keep the historical anomaly UNKNOWN and the existing retry unused. Reopen on a numerical/empty/special-value regression, a repeatable Q1 regression under its unchanged protocol, or an installed workload affected by dispatch. |
| `crates/core/src/pool.rs::{normalized_alloc_capacity,BufferPool::take,try_push_into_pool}` | Both feature configurations pass all 40 pool tests, including 16 KiB quantization, 32 MiB surplus accounting, checked requests, zeroing, arena merge, TLS teardown and borrowed cache fallbacks. | **INCLUDE FOR ALPHA; Q2 policy performance OPEN.** The policy is not a process-RSS ceiling, and its latency/RSS trade-off is unresolved. Preserve the independent TLS/cache safety fixes. Reopen on failed health evidence, crash/reentrancy/lifetime fault, sustained real-task growth, or Q2's controlled decision. |
| `crates/core/src/ufunc.rs::binary_ufunc_into` equal-shape borrowed metadata path | Default and no-default builds pass all three borrowed-metadata tests plus 2 allocation and 6 placement/alias integration tests per configuration. The checks cover scalar/empty, layouts, error order, shared reads, sentinel guards and the narrow no-heap Float64 case. | **INCLUDE FOR ALPHA; placement performance OPEN.** The allocation result is not a universal fast-path claim; the 100K ordering/placement warning remains open. Reopen on alias/output corruption, a bounds/error-order failure, or a controlled regression. |

The source review alone did not close A3 clean-memory checks; the separate
`b68396b` A3 record did so only for that source. The newer release-integrity
changes passed their own historical `c247570` A3 including clean-memory checks. The later
package/publication snapshot repair needs its own A3. A4 retained archive observations, A5 application checks,
Q1/Q2 timing decisions and beta protected acceptance remain OPEN.

## 5. A3 clean candidate validation

Use the [campaign procedure](qualification-campaign.md) for the current
scope, runner costs and dispatch checks. A3 uses a dedicated local checkout.
Keep the A4 request and evidence index outside the frozen tree.

**Owner:** implementer; commit/source selection reviewed by maintainer.
**Planning allowance:** 1–2 engineering days with dependencies available, excluding repairs.

### 5.1 Prepare, review, then select an immutable SHA

1. Finish A1.4 and source dispositions; review the complete intended diff, including
   existing documentation work. Ensure no reports, temporary packages, credentials or
   generated binaries are staged. Update shipped limitations/release notes if the behavior
   changed; do not gratuitously regenerate stable contracts or change the alpha version.
2. Run focused checks before committing. Commit only with authorization. If it is absent,
   deliver the reviewed diff and commit-ready check results; final A3 remains OPEN.
3. Record the full candidate SHA, scope, lockfiles and toolchain. Create a detached isolated
   checkout of that SHA in an approved path; do not copy ignored native/Wasm/dist artifacts
   from the working checkout. Do not reset the user's checkout or create a release tag.
4. Use a dedicated Cargo target and fresh project dependencies/build outputs. Retain full
   command stdout/stderr, exit status, timestamps, source SHA and environment for each
   validation step in an ignored log directory or approved durable storage.
5. Recheck clean tracked/untracked state before building. Nonzero Git/build-identity status
   is a blocker, not an invitation to manually populate a clean SHA in generated metadata.

### 5.2 Ordered verification matrix

[Development and CI](development.md#required-local-checks), `package.json`, and the actual
CI/safety workflows remain command authority. Use the rows below as sequencing/coverage,
not a second generated runner. Commands must retain their real exit status; a later passing
PowerShell command must not mask an earlier failure. Serialize builds and identity-writing
test launches against the same checkout; never overlap memory/timing with builds or tests.

| Order | Work and existing entrypoints | Evidence / failure boundary |
| --- | --- | --- |
| 1 | `npm ci`, an npm 11 clean-install check matching hosted Node 24, pinned Rust/Node/tool availability, `npm run package:check-platforms`, `cargo fetch --locked --manifest-path fuzz/Cargo.toml`, lockfile and runtime policy review | Record actual versions/flags; all seven root-lock platform entries, not only root declarations, must match the manifests; isolated fuzz lock must resolve without rewriting; no opportunistic toolchain/dependency upgrade |
| 2 | Rust fmt, production/diagnostic Clippy, workspace checks; core default and `--no-default-features` tests; all five diagnostic examples including `sum_dispatch` and both allocation integration targets | Follow `ci.yml`, including the full no-default core suite. Do not execute diagnostic benchmarks while testing their contracts |
| 3 | Fresh native release build, scalar Wasm build, TypeScript build through npm owners | Clean native/Wasm/JS source identities agree on the candidate SHA; no stale checkout artifacts |
| 4 | API/declarations/isolation, adapter/runtime/Tier-1 contracts, public/harness typechecks, generated reference, full native and forced-scalar-Wasm suites and process parity | Record skips and loaded backend/flavor. The forced-Wasm full suite runs while only freshly built scalar Wasm is present, matching the scalar CI path |
| 5 | Build SIMD then relaxed-SIMD via existing flavor scripts; finalize through the normal TS/build-identity owner as needed | Build scalar first: the default Wasm build clears flavor outputs. Do not run it again after adding the other flavors and accidentally erase them |
| 6 | `package:verify`, `test:package:native`, `test:package:wasm`; existing examples and CJS/ESM/TypeScript consumers | Verify current-platform native and all three required Wasm flavors. These are disposable local package smokes, not the hosted root-plus-seven archive bundle |
| 7 | Comparison/diagnostic harness tests, candidate-record/observation/release-policy tests, current-claim/link/reference checks, `npm run compat:check`, compatibility drift | The read-only matrix check must pass after all test additions, matching CI. Existing full source tests already cover applicable Vitest suites; avoid rerunning identical suites merely to produce another count. Include the separate Node harness scripts |
| 8 | Fixture freshness with the pinned NumPy 2.2.6 generator environment; `npm audit --omit=dev --audit-level=high`, `npm audit --audit-level=high`, and Rust advisories | Confirm generated fixtures leave the candidate unchanged; production and full npm audits must have no high finding, while any lower-severity advisory has an explicit disposition. Install cargo-audit 0.22.2 with `--locked` under Rust 1.95, then record audit database/time and reviewed findings; never use `--force` to suppress a major upgrade or substitute 2.5.3 for the fixture oracle |
| 9 | `memory:alpha -- --json <fresh-path>` in fresh native and forced-Wasm processes, after all builds/tests settle | Validate complete payload/health with existing limits and record artifact/backend identity; source-checkout health is not retained/protected evidence |
| 10 | Final clean-state, artifact-identity, log and A2-disposition review | All mandatory results, including same-SHA audit evidence, present; no unexplained failure; exact final SHA/artifact inventory recorded |

The build-identity inventory test performs three real `npm pack` subprocesses;
its 15-second case-local timeout tolerates contention in a broad suite without
relaxing the rest of Vitest or treating a timed-out package check as passing.

Use process-scoped `NDARX_FORCE_WASM=1` only for intended fallback checks and restore the
previous environment afterwards. Do not globally disable native loading. The existing packed
Wasm smoke isolates flavors in its owned temporary consumer; do not remove live project
artifacts by hand to manufacture a passing flavor result.
Verify the scalar, SIMD and relaxed-SIMD glue/binary pairs exist before the package smoke
and that each expected flavor is reported as exercised. The ordinary source smoke can skip absent optional
flavors. Retained release mode and every strict `prepare-local.mjs` installation
require all three. Keep both the natural fallback and isolated probe results.

For row 8, run the [fixture reproducibility checks](testing.md#float32-fixture-reproducibility)
on Windows and in the pinned Linux environment on the same source. Record
both interpreter versions, Linux wheel hash, test output and clean diffs.
A matching NumPy version alone missed the drift in run `49105615890`.

On the frozen source, add the [native worker checks](testing.md#native-worker-teardown)
in a clean Linux x64 glibc checkout with the locked dependencies. Record
the source, Node and toolchain versions, debug and release addon hashes,
ELF flags, test results and clean diffs. Run the full native `npm run test:ci`
on both Node majors in debug mode and the two affected suites in release
mode. The earlier Linux preflight exercised only the packed Wasm fallback
and fixtures. Keep the hosted matrix intact.

Exercise the [Linux release step](releasing.md#linux-release-builds)
from the reviewed workflow against a clean bundle clone before dispatch.
Verify the selected revision, the four target-to-filename mappings and
rejection of a wrong SHA, failed Git command and unexpected untracked
file. Keep the checkout untouched and save the diagnostics outside it.

The pinned fixture environment and audit tooling are setup dependencies, not performance
measurements. Install/select them deliberately if needed. If unavailable, state which check
did not run and keep its gate OPEN. Historical pass counts are not replacements.

The existing `.github/workflows/dependency-audit.yml` defines the production and full npm
high-severity audits plus RustSec. If local online audit access is unavailable, an approved
run of that workflow may supply row 8 only when its checked-out full SHA is the frozen A3
source and the original run/results and advisory dispositions are retained in the A3 index.
A source-only workflow inspection, an audit of a different revision, or the old `a3be8bc`
findings do not close the row. Continue other independent rows while audit access is arranged.

### 5.3 Local memory, failures and source changes

- Keep native/Wasm report files distinct and fresh. Record baseline, sampled peak, post-GC
  RSS, growth limits, allocation-limit rejection and actual loaded tier/flavor. A companion
  fresh-process `showRuntime()` diagnostic may identify the selected flavor, but do not
  present it as a field recorded by the memory-report process. Do not reinterpret growth
  limits as a protected absolute-RSS budget.
- A failed health report remains evidence. Investigate relevant contention or a product
  cause; a justified rerun gets a new path and a named changed condition. Do not retry
  until green, relax limits or consume/reset Q1's unrelated timing retry allowance.
- A safety/numerical/contract failure blocks the candidate. Reproduce it locally, add a
  regression at its owner, and revise source. Any committed source/shipped-input change
  means a new candidate SHA and a new candidate-specific validation record.
- Preserve failed logs and earlier identities. Do not splice results from different SHAs
  into one passing candidate. Once a blocker is diagnosed, perform the smallest repair
  before repeating the full freeze matrix; avoid full-suite loops on unchanged source.
- Administrative ledger updates after freeze refer to the original SHA; they do not
  rewrite the candidate. Changes to shipped docs belong to a new candidate like code.

### 5.4 A3 exit and external handoff

Complete the existing evidence ledger with the full SHA, validation command/log index,
toolchain/build flags, generated-identity and final artifact references, source dispositions,
local package/memory outcomes, unresolved nonblocking limitations and reviewer decision.
Use ordinary human-readable references; do not fabricate `candidate-record.json` or an
archive digest before A4 creates them.

**A3 source-validation exit criterion:** all required checkout checks pass on the isolated immutable
source, the same-SHA audit evidence passes, the three disposition rows link that candidate's
health evidence, and no unexplained blocker remains. Local inability to produce other
platforms is not a reason to fake them
or call the hosted gates DONE: those are explicitly handed to A4.

The release operator receives: exact candidate SHA, intended version, scope/limitations,
local evidence index, authorization needed to run the existing rehearsal, required hosted
jobs/targets, A5 environment plan and the four-observation requirement. All seven native
archives, temporary-registry matrix, hosted Miri/ASan/fuzz, source/run/attempt binding and
application-tested promotion remain in the existing A4–A6 workflow.

## 6. Parallel operator and application preparation

- Name the operator, reviewer and incident owner. Verify authorized access
  without recording private details. Preserve protected approval.
- Rehearse the T/B/F acceptance matrix, independent references and failure
  controls. Prepare Windows 11 x64 and Linux, both Node majors, bounded
  fallback, two blind sessions and hidden grading. Freeze budgets first.
- Before A4, test the evidence binding and rejection paths locally. Reserve
  the actual A5 run for the unexpired hosted candidate. Keep optional
  field reports separate. The operator can run every integration.
- Do not push, dispatch, provision credentials, tag or publish without
  applicable authority.

## 7. Timeboxes, status updates and completion report

Target the evaluator repair, integration tests and source-disposition draft within
0.5–1 focused engineering day; allow 1–2 more for clean A3 validation after dependencies
and commit authority are available. These are estimates, not a promise. Reforecast from
the first concrete failure rather than extending the packet silently.

If a future A1.4 regression appears, preserve its failing test and exact blocker. Because the
current scorecard is optional for a no-speed-claim alpha, A2/A3 preparation can continue;
do not retain the DONE-local status unless the repair is restored. A product
safety/correctness/health blocker cannot be deferred that way. Real Q1/Q2 or
current-scorecard measurements stay on their own reserved windows.

At each close, update the delivery plan, `plan.md` and evidence ledger once with exact
results. Keep ROADMAP status synchronized. Avoid copying full logs/test histories into
every document; keep one evidence index and link it.

The implementation handoff must state: files/behavior changed, source SHA or why uncommitted,
tests actually run, skipped/blocked checks, the three alpha source decisions, which performance
decisions remain OPEN, candidate validation status and the single next action/owner.
No statement of improved speed follows from this packet alone.
