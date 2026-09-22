# Alpha candidate evidence ledger

This is the human-readable index for the active alpha delivery milestone. It is
not a release authority, a substitute for `candidate-record.json`, or evidence
that a candidate exists. Machine-validated archive and observation records stay
owned by the release workflow described in [`releasing.md`](releasing.md).

Last updated: 2026-09-22. **Status: PARTIAL — product and scorecard tooling are locally
validated, source dispositions are recorded, and no immutable candidate archive has been
verified. A3's `b84eda5`, `9c604c8`, `2050c9b`, and `cca93f7` attempts exposed separate
CRLF/LF and test-transform defects. The snapshot-LF successor `e9984d2` exposed generated
fixture normalization under `autocrlf`; its fixture-LF successor `a3be8bc` passed the local
suite/build/package/harness and fixture-freshness rows, but the full development audit still
reported two high findings from stale permitted transitives. All six attempts are ineligible.
The inspected audit-lockfile repair was committed as `77deec0`, but no complete A3 index
exists for it. The subsequent package-contract cleanup changes the candidate input;
validate its own frozen SHA before declaring an eligible candidate.**

Commit reconciliation: the A1.4/A2 packet is committed as
`2bcb8f4a37d7a84fe9c92986270640bea2282610`, and its candidate-preparation successor is
`b84eda531886d18fc14699c510cebc42bb3c21c4`. `b84eda5` fixed the test-imported Node-CLI
hashbang transform and added the report-only peer/workflow diagnostic. Its isolated A3
checkout passed the Rust, artifact, API, adapter, runtime, type and compatibility rows before
`docs:api -- --check` compared a CRLF checkout file to LF generator output. Generating the
same reference produced no semantic Git diff. `9c604c88cfc4301cf6f9c4c2ec8d1651906489ce`
made that generator comparison line-ending-invariant and passed those same clean rows, but its
full native suite found that `runtime-support.test.ts` tried to remove an LF-only tuple from a
raw CRLF release workflow. The workflow validator itself passed; the test's negative control
did not mutate its fixture. `2050c9b8429db7c2fc5a212f648b16ac715c88e3` normalized that
fixture and passed all preceding source, build, API, adapter, runtime, type, compatibility, and
documentation rows. Its full native run reached 69 passing files and 3,916 passing assertions,
then failed three importing suites because `benchmarks/wasm-schema.mjs` imports the direct
Node CLI `wasm-report-worker.mjs`, whose hashbang lay outside the prior `scripts/*.mjs`
test transform. `cca93f7f8dacf2f516d6b9c91478f4f61c119fbd` made that scoped repair and
passed the full native suite (72 files / 4,014 assertions) and forced-scalar-Wasm suite
(71 files / 3,922 assertions; 92 native-only checks skipped). The Phase-A snapshot test then
rewrote its semantically unchanged snapshot with LF bytes in the Windows `core.autocrlf`
checkout, which made the worktree non-clean for the subsequent SIMD build. The build-identity
guard correctly reported the SIMD binding identity as null instead of claiming the candidate
SHA. `e9984d2e1236cf3f690d9ea6905adeab88069453` pinned that snapshot path to LF and its
new clean checkout passed full native (73 files / 4,015 assertions), forced-scalar-Wasm
(72 files / 3,923 assertions with 92 native-only skips), all three identity-bearing Wasm
builds, package smokes, and diagnostic harnesses. Its exact NumPy 2.2.6 fixture regeneration
then wrote LF bytes for `tests/crossval/fixtures.json` and
`tests/crossval/randomized-alpha-fixtures.json`; their raw Git blob hashes matched `HEAD`,
but absent path policy made `core.autocrlf` report both files as modified. That clean-state
failure is ineligible evidence. `a3be8bca6c8f8f9ef51f8c7aee0d60afe19ae281` pinned both
generated fixture paths to LF and passed the complete local Rust/build/static/full-suite/
package/harness/fixture rows in a new isolated checkout. Its full development
`npm audit --audit-level=high` then reported two high findings through stale allowed
`browserslist` and `nanoid` transitives, although production audit was clean. A separately
inspected non-breaking `npm audit fix --package-lock-only --ignore-scripts` refresh updates
only `package-lock.json`, synchronizes root optional platform selectors with the
`0.1.0-alpha.1` manifest, and leaves four moderate dev-only Vitest advisories whose published
fix is a separate Vitest 5 migration. `77deec0` contains the repair but has no complete
candidate-specific validation index. The subsequent package-contract cleanup changes source
again, so the next A3 attempt must use a new SHA. No failed SHA is an eligible candidate,
and no hosted candidate or current timed scorecard is implied.

## Current checkout and local blockers

| Item | State | Evidence or next action |
| --- | --- | --- |
| A3 candidate predecessor | `2bcb8f4a37d7a84fe9c92986270640bea2282610` | Its isolated full native and forced-Wasm suites exposed the test-imported Node-CLI hashbang transform defect. It is ineligible; `b84eda5` is its committed repair. `940389e8b62430fd7891bb141b4e3b8f59fe3fa9` remains the earlier A1/A1.3 source baseline. |
| A3 first failed clean candidate | `b84eda531886d18fc14699c510cebc42bb3c21c4` | The clean checkout reached the API/documentation row after passing Rust, build, API, adapter, runtime, type and compatibility checks. `docs:api -- --check` failed only because Git materialized `docs/api-reference.md` with CRLF while the generator compared raw LF. Preserve this failure; do not splice b84 rows into a successor record. |
| A3 second failed clean candidate | `9c604c88cfc4301cf6f9c4c2ec8d1651906489ce` | The line-ending-invariant generator passed in a fresh CRLF checkout, as did the Rust/build/API/adapter/runtime/type/compatibility rows. The full native suite stopped when `runtime-support.test.ts` attempted an LF-only release-workflow fixture mutation. The runtime validator passed; normalize the fixture before mutation and restart A3 rather than treating the failed negative control as a workflow failure. |
| A3 third failed clean candidate | `2050c9b8429db7c2fc5a212f648b16ac715c88e3` | The normalized workflow fixture passed, along with every preceding source/build/API/adapter/runtime/type/compatibility/documentation row. The full native run reached 69 passing files and 3,916 passing assertions, then three suites failed to parse the hashbang in `benchmarks/wasm-report-worker.mjs` through `wasm-schema.mjs`. The direct Node CLI remains correct; Vitest's scoped transform had covered only `scripts/*.mjs`. Preserve this parser failure, extend the transform only to repository-owned non-dependency `.mjs` modules, and restart A3 from a new SHA. |
| A3 fourth failed clean candidate | `cca93f7f8dacf2f516d6b9c91478f4f61c119fbd` | The repository-owned CLI transform passed; every preceding source/build/API/adapter/runtime/type/compatibility/documentation row passed, as did full native (72 files / 4,014 assertions) and forced-scalar-Wasm (71 files / 3,922 assertions; 92 native-only skips) suites. The native snapshot test rewrote its unchanged snapshot using LF in the `core.autocrlf` checkout, so the subsequent SIMD Wasm build correctly produced no identity and the flavor verifier rejected it. Pin the rewritten snapshot path to LF in `.gitattributes`, test the Git attribute contract, and restart A3 from a new SHA; do not treat an identity-less SIMD artifact as valid. |
| A3 fifth failed clean candidate | `e9984d2e1236cf3f690d9ea6905adeab88069453` | The snapshot-LF policy held through full native (73 files / 4,015 assertions), forced-scalar-Wasm (72 files / 3,923 assertions; 92 native-only skips), scalar/SIMD/relaxed-SIMD identity builds, package smokes and diagnostic harnesses. `npm run fixtures:generate` used NumPy 2.2.6 and produced raw bytes whose Git blob hashes matched `HEAD`, but its LF output left the two generated cross-validation JSON files operationally dirty under `core.autocrlf`. That fails A3 clean-state proof. Pin those exact fixture paths to LF in `.gitattributes`, test the attributes, and restart A3 from a new SHA; do not reinterpret matching normalized contents as a clean candidate. |
| A3 sixth failed clean candidate | `a3be8bca6c8f8f9ef51f8c7aee0d60afe19ae281` | The fixture-LF policy held through full native (73 files / 4,016 assertions), forced-scalar-Wasm (72 files / 3,924 assertions; 92 native-only skips), scalar/SIMD/relaxed-SIMD identity builds, package smokes, diagnostic harnesses, and exact NumPy 2.2.6 fixture freshness without a worktree diff. It is still ineligible because full development `npm audit --audit-level=high` reported two high findings through stale semver-permitted `browserslist` and `nanoid` transitives. Production audit was clean. The reviewed lockfile-only audit refresh removes those high findings, aligns the root optional platform versions to the manifest, and retains four moderate dev-only Vitest advisories that need a separately reviewed Vitest 5 migration. That repair was committed as `77deec0`; do not waive the audit row or splice a3be evidence into a successor. |
| A3 audit-repair baseline, not accepted | `77deec09b0ac0f29068de2513f6d7e604384b735` | The lockfile repair is committed and a clean detached `target/a3-77deec0` checkout exists. No complete command/log index, online npm audit verdict, or final A3 handoff is recorded for this SHA. The newer package-contract cleanup cannot be validated by its old checkout. Collect every A3 row on the resulting new SHA. |
| Candidate version policy | Implemented source policy | `0.1.0-alpha.1` in manifests is an intended version, not registry or archive proof. |
| A1 contract/workflow source work | DONE locally, committed baseline | Equal-batch rank-3 matmul, the owned worker recipe, generated fixtures, native/Wasm full suites, core tests, public contract/docs gates, and empty-consumer native/Wasm smokes passed for the committed source content. The required isolated candidate SHA/log bundle is still A3 evidence. |
| A1.3 Float64 ergonomics | DONE locally, committed baseline | Scalar-left/right and strided Float64 arithmetic, n-ary signed-axis joins and 742-case direct corpus are implemented. Fresh focused native/Wasm tests and the 204-case contract selection pass; this is not A3 evidence. |
| A1.3/A1.4 current-scorecard integration | DONE locally | Schema-2 evaluation compares portable source/artifact identity while preserving every per-install provenance digest in the observation record. The pure and retained-runner integration regressions pass; no real 2.5.3 scorecard has been timed. |
| A2 no-speed-claim scope | DONE decision and source review | The three exact-source rows below approve alpha inclusion without a speed claim. A3 clean memory/archive source validation, A4 observations and A5 user-task acceptance remain mandatory. |
| Q1/Q2 historical comparison | OPEN, non-blocking for invited alpha | The 2026-09-09 pinned Python 3.12 preflight passed with NumPy 2.2.6, threadpoolctl 3.6.0 and scipy-openblas. Timing did not begin because a ten-second host sample recorded 52.29–72.42% total CPU usage, including two unrelated `node` workers at 16.59 and 10.14 CPU-seconds. The remaining retry is reserved for a named quiet window. |
| Current-alpha scorecard preflight | Last check BLOCKED (September 10); not rechecked September 12 | Its separate manifest requires NumPy 2.5.3. The read-only preflight found 2.2.6 in the usable Python 3.12 profile, 2.2.6 in `python`, and 2.4.3 without the required pool metadata in `python3`; no interpreter passed. Select a separate profile from `benchmarks/requirements-comparison-current.txt` with `--python-bin` and preflight it before timing. A1.4 also must pass. Neither optional speed-evidence blocker prevents no-speed-claim alpha source preparation. |
| Q2 pool decision | OPEN | It depends on the Q1 disposition and its separate matched-pair latency/RSS protocol. |
| Hosted rehearsal, detector evidence, archives | UNKNOWN / not run | Requires a reviewed frozen SHA and authorized hosted execution. |
| Package name, registry, OIDC/bootstrap authority | UNKNOWN / not checked | Read actual npm/repository state only when the release operator has approved access. |
| Independent canary reports | OPEN | No tester slot, report, or approval has been fabricated. |

Do not erase, overwrite, or relabel historical local reports. A source change may
invalidate a release candidate, but the preserved Q1 matched packages remain
useful only for their isolated worker-guard comparison; they are not evidence for
the changed checkout.

### Exact-source disposition — complete local A2 review

Follow the [detailed source-review and candidate-validation packet](alpha-candidate-preparation.md).
Its three source reviews define the symbols, refreshed regressions, inclusion decisions,
reopening triggers and later clean-candidate evidence.

These rows inventory live provisional owners, not performance acceptance. They apply to
the unchanged Rust owners at `940389e8b62430fd7891bb141b4e3b8f59fe3fa9`; the current
packet committed as `2bcb8f4` changes evaluator/tests/docs only. Do not copy one historical experiment's
outcome onto a later combined candidate.

| Included alpha owner | Refreshed boundary | Disposition and remaining uncertainty |
| --- | --- | --- |
| Worker-aware reduction guard, `crates/core/src/reduce.rs::should_use_parallel_reduce_all` | Default core check passes the two threshold/worker and dtype/layout/operation tests. It retains contiguous-Float64/eligible-op/threshold guards before checking Rayon worker count. | **INCLUDE FOR ALPHA; Q1 speed decision OPEN.** The historical anomaly stays UNKNOWN and the reserved retry is untouched. Reopen on a numerical/special-value regression, a repeatable Q1 regression under its unchanged protocol, or a canary dispatch issue. |
| Quantized retention policy, `crates/core/src/pool.rs::{normalized_alloc_capacity,BufferPool::take,try_push_into_pool}` | Both feature configurations pass 40 pool tests: 16 KiB quantization, 32 MiB surplus accounting, zeroing, checked allocation, arena merge, TLS teardown and borrowed-cache fallback. | **INCLUDE FOR ALPHA; Q2 speed decision OPEN.** The policy is not a process-RSS ceiling and its latency/RSS trade-off remains unresolved. Preserve TLS/cache safety fixes; reopen on a health failure, lifetime/reentrancy fault, sustained real-task growth or Q2's controlled decision. |
| Borrowed preallocated-output metadata, `crates/core/src/ufunc.rs::binary_ufunc_into` | Default and no-default checks pass 3 borrowed-metadata tests plus 2 allocation and 6 placement/alias tests per mode, covering scalar/empty, layouts, error order, shared reads and guarded storage. | **INCLUDE FOR ALPHA; placement speed decision OPEN.** The no-allocation result is limited to its documented warmed Float64 case, and the 100K placement warning remains open. Reopen on alias/output corruption, a bounds/error-order failure or controlled regression. |

This packet rechecked the scorecard harness (64 tests, one platform-specific skip), its
three-install retained-runner integration (44 tests), public/harness typechecks, documentation
claims/links, the reduction guard, 40 pool tests in each feature configuration, and the
borrowed-output unit/allocation/placement checks in each configuration. It did not run a full
candidate build matrix, real timings, memory collection, hosted jobs or consumer canaries;
those gates remain A3–A5 evidence.

## Candidate record template

Create one filled entry per hosted candidate in the approved durable evidence
location. Values marked `UNASSIGNED` are intentionally not assumptions.

| Field | Required value |
| --- | --- |
| Candidate source SHA | `UNASSIGNED` full immutable Git SHA |
| Scope revision | Delivery-plan revision and explicit supported contract version |
| Release rehearsal | Workflow URL, run ID, attempt, reviewer, exact toolchain/image inputs |
| Archive identity | Root plus seven native archive names, sizes and SHA-256; root manifest digest |
| Observation identity | `alpha-observations-v1` manifest digest and four original reports |
| Lifetime | Creation time, expiry time, and retained-artifact URL/reference |
| Local validation | Full command/log references, not a summarized pass count alone |
| Issues and limitations | Severity, owner, disposition, and any reviewer-approved non-blocking limitation |
| Canary A / B | Independent report URL or approved private reference, actual environment, loaded tier/flavor, task outcome |
| Release decision | Publish/no-publish/defer, approver, timestamp, SHA, tag, run/attempt, and manifest digest |

The final candidate entry must preserve original identities even when a later
candidate supersedes it. Never splice archives, observations, or user reports
between candidates.

## Readiness checklist

- [ ] A release operator and the authorized hosted workflow/repository access are recorded.
- [ ] Two independent tester slots are recorded privately, with expected environment and application task.
- [ ] Tester A is a natural-native environment, preferably Windows 11; if not, a separate Windows canary is scheduled.
- [ ] Tester B is a different environment and, where possible, the complementary Node major and fallback path.
- [ ] The repository/package ownership, visibility, protected-reviewer and credential prerequisites are directly checked.
- [x] A2 records the exact included-source dispositions and explicit limitations; no focused blocking product defect was reproduced. A3 still owns clean-candidate health validation.
- [ ] A candidate SHA has complete source-specific validation, same-SHA audit evidence, and release notes/limitations.
- [ ] The hosted archive bundle and four observations are retained and validate together.

Only the checked items above can advance after direct evidence. Unknown access,
missing people, unavailable runners, or an expired bundle are blockers to
record—not reasons to infer success.

Separate optional performance readiness (not additional A3 gates):

- [ ] Q1/Q2 has a named quiet window and a fresh host/Python preflight; the September 9 check is historical, and the existing retry budget is unchanged.
- [x] A1.4's independent retained-install regression and negative identity tests pass; the resulting diagnostic verdict is schema 2 and has no timed scorecard result.
- [ ] The separate NumPy 2.5.3/threadpoolctl 3.6.0 profile passes through explicit `--python-bin` before the eight-case scorecard is timed.
- [ ] Three independent clean retained-package reports produce a stable scorecard with per-case pass/below-floor/inconclusive outcomes. A4's four canonical observations cannot be replaced by it.

## Evidence handling rules

- Keep raw logs and archives in approved durable storage; place only sanitized
  references and conclusions here.
- Do not put credentials, private datasets, absolute native-loader paths, or
  personal contact information in a repository issue or document.
- Candidate reports must distinguish explicit native archive installation from
  root-only optional-dependency selection. The temporary-registry rehearsal
  proves the latter before publication.
- A severity-0/1 problem, wrong numerical output, crash, promised-target install
  failure, declaration break, backend divergence, unbounded memory growth, or
  unacceptable canary workload latency produces a new candidate and repeats
  the required matching evidence.

See [`alpha-delivery-plan.md`](alpha-delivery-plan.md) for the packet sequence,
[`alpha-release-checklist.md`](alpha-release-checklist.md) for candidate gates,
and [`alpha-canary-guide.md`](alpha-canary-guide.md) for the future independent
tester protocol.
