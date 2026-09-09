# Alpha delivery: one candidate, two real users

Planned 2026-09-09. **Status: OPEN — A0 is partial and A1 is DONE locally; candidate
delivery has not started.**

## Outcome and authority

Deliver one immutable `0.1.0-alpha.1` candidate that two independent developers install
outside this checkout and use successfully in real Node.js numerical workflows. Both
reports must identify the same source SHA and archive-manifest digest. The milestone ends
with an evidence-backed publish/no-publish decision; actual publication and seven-day
validation are the separately authorized follow-through below.

This is the active delivery sequence under [plan.md](../plan.md). It composes existing
R1, R2 and R6 work; it does not replace [PRODUCT.md](../PRODUCT.md), the
[alpha release checklist](alpha-release-checklist.md), or the mechanics in
[releasing.md](releasing.md). The September performance queue remains the bounded local
optimization track, not a prerequisite to universal NumPy parity before alpha.

Planning does not authorize contacting testers, uploading private data, pushing commits,
creating tags, dispatching hosted jobs, provisioning credentials, changing repository
visibility, or publishing packages. The maintainer approves those external actions when
their exact scope is known. No credentials belong in reports or this plan.

### Completion gates

- [ ] One reviewed, clean, immutable candidate SHA and exact root plus seven native archives.
- [ ] The required hosted quality, detector, runtime, archive and registry-rehearsal jobs pass.
- [ ] All four existing alpha observations validate against that exact archive manifest.
- [ ] Both independent users complete the install, examples and an application-specific task.
- [ ] Natural native loading and Wasm fallback are exercised across different environments.
- [ ] No unresolved severity-0/1 issue; each lesser limitation has an explicit disposition.
- [ ] Both reports refer to the same unexpired candidate, with reviewer approval recorded.
- [ ] A publish/no-publish decision names the exact SHA, run/attempt, tag and manifest digest.

No implementation checkbox, automated fixture, employee/agent rerun, or version string can
substitute for independent user evidence. Public-alpha success additionally requires A6.

## Starting facts, not new completion claims

The current checkout is based on `0cb2091` and contains uncommitted reduction, pool-safety,
localized-benchmark and protected-coordinator work. Do not discard or automatically commit
that work. The alpha source version and R2.1 candidate/observation/promotion machinery are
already implemented. Reuse them rather than creating another release framework.

The September 9 A1 source packet regenerated 712 direct and 336 randomized NumPy fixtures,
passed 552 focused tests on each native and forced-Wasm backend, then passed the complete
native suite (71 files / 3,945 tests), forced-Wasm suite (70 passed files / 3,853 tests and
one native-only layout file skipped), 764 core Rust tests, public types/contracts/docs, and
empty-consumer native/Wasm package smokes. Those are provisional-checkout validations, not
a clean isolated-candidate validation or a frozen source SHA. Q0 runner health and the local
B2 coordinator/lease are DONE locally. Q1/Q2 performance dispositions, hosted candidate
evidence, canaries, authority and publication remain OPEN. The September 5 full NumPy report
is historical; no current-build competitiveness claim can be copied from it. Remote
publication/permission state still needs direct verification.

The September 10 A1.3 follow-up expands the same provisional checkout—not a
candidate—to documented Float64 scalar/strided arithmetic and n-ary joins, and
regenerates the direct NumPy corpus to 742 cases. It also adds a separate
current-NumPy scorecard manifest and a three-observation evaluator. These source
changes need the normal clean candidate validation; no current performance result
has been collected and the historical 2.2.6 fixture oracle remains unchanged.

## Scope to freeze

**Primary promise:** Float64 vectors/matrices for Node.js preprocessing, reductions,
broadcasting, joins and matrix projection, with documented copy-based JS interchange.
Keep role-specific bool/integer/Float32 support exactly as declared unless this milestone
changes a specific record with complete evidence. Keep existing Node 22/24 and seven-target
runtime floors; ask testers about their environments before promising broader support.

Required usability work is bounded to:

1. A shape/layout support table with runnable examples and actionable unsupported-input errors.
2. Removal of the fixture-shaped batched-matmul exception through the small A1 contract change.
3. One realistic preprocessing/projection example and a worker-thread recipe using the same workflow.
4. Verified empty-consumer CJS, ESM, TypeScript, native and fallback behavior.
5. Float64 arithmetic with a JavaScript scalar on either side and C/F/strided
   inputs, plus n-ary Float64 joining with documented rank/axis/promotion rules.

Not required: all NumPy names, new dtypes, general arbitrary-rank broadcasting, zero-copy
interop, Arrow/NumPy file formats, browser/GPU support, a new BLAS dependency, cumsum/sort
promotion, beta performance enforcement, or a new generic benchmark/reporting framework.
Do not silently route users to `ndarx/experimental` to make the main example pass.

## Sequence, responsibilities and effort

The maintainer is accountable for scope, source freeze, release approval and incident
decisions. An implementer owns local code/tests/docs; a release operator owns authorized
hosted runs; two independent testers own their reports. One person may implement and
operate releases, but the two independent-user requirement must remain real.

| Packet | Deliverable and dependency | Planning allowance | Status |
| --- | --- | --- | --- |
| A0 | Candidate-readiness ledger, named operator/testers, actual environment/access gaps | 0.5–1 day | PARTIAL — local ledger/form/guide only; people and access are unassigned |
| A1 | Coherent bounded contract, realistic workflow, worker example, focused tests/docs | 2–4 engineering days | DONE locally — provisional checkout, not a frozen candidate |
| A2 | Explicit reduction/pool dispositions and truthful performance limitations | 1–3 engineering days plus a quiet window | BLOCKED before timing — pinned Python/BLAS preflight passes, but the current host is materially contended |
| A3 | Reviewed source freeze and complete clean local validation, after A1/A2 | 1–2 days | OPEN |
| A4 | Hosted exact-archive rehearsal and four observations, after A3 | 2–5 days including first-run repairs | OPEN |
| A5 | Two same-candidate independent integrations and release decision, after A4 | 3–7 calendar days, tester-dependent | OPEN |
| A6 | Authorized promotion, registry verification and seven-day clean validation | 1–2 operator days plus soak | OPEN; follow-through |

A0 tester/access preparation and A1 contract design can proceed while A2 waits. Never
build, run tests or hash large archives alongside measurements. Do not edit the product
owners behind a frozen A2 package pair while timing it; implement A1 after that packet or
deliberately replace/revalidate the matched pair. A necessary source change does not reset
the noise retry budget. A3 waits for both source work and candidate dispositions.

The public-alpha estimate remains 2–4 focused weeks if these gates run smoothly, not a
deadline or a guarantee. Seven-day validation may extend beyond publication. A new safety
finding, unavailable runner, missing tester or expired bundle changes the forecast openly.

## A0 — readiness and evidence ledger

**Files:** create `docs/alpha-candidate-evidence.md`; use `.github/ISSUE_TEMPLATE/alpha-canary.yml`,
`scripts/package-contract.mjs`, `docs/runtime-support.md`, `docs/releasing.md` and this plan.

- Inventory the current tracked/untracked changes by product, harness and release ownership.
  Record which source candidates remain provisional; do not treat a clean Git status alone
  as a passing candidate. Preserve all original noisy/failed reports.
- Record the intended operator, two tester slots, expected OS/CPU/libc/Node versions,
  native/fallback roles, availability, and application tasks. Names/contacts are private
  unless their owners consent; public evidence can use agreed handles and issue URLs.
- Read the actual hosted workflows/runs, runner availability, repository visibility and
  package-name/ownership state when access exists. Mark unknowns UNKNOWN, not DONE.
  Approval/reviewer and npm bootstrap/OIDC setup remain external tasks.
- Create one human-readable ledger, not a new machine authority schema: candidate SHA,
  scope revision, full validation logs, run/attempt URLs, archive/observation digests,
  creation/expiry times, two canary reports, issue dispositions and release decision.
- Put large raw evidence in existing CI artifacts/durable approved storage. Keep only
  sanitized references and results in docs. Preserve historical/expired candidates.

**Exit:** there is one executable next step, named dependencies and a canary schedule.
**Stop:** no external execution if access or approval is missing; finish independent local
work and request the exact missing action rather than inventing hosted evidence.

**Implementation update (2026-09-09): PARTIAL locally.**
`docs/alpha-candidate-evidence.md` now holds the provisional-checkout state, candidate
entry template, explicit Q1 blocker and unchecked human/hosted prerequisites.
`docs/alpha-canary-guide.md` and the alpha-canary issue form define the future report
without assigning people, contacting testers, or claiming archive/registry authority.
The remaining A0 exit is external: record the operator/tester slots and directly inspect
the authorized hosted/registry prerequisites.

## A1 — a coherent workflow that developers can actually use

### A1.1 Shape/layout contract and batched matmul

**Owners:** `js/stable-api.ts`, `js/supported-array.ts`, `docs/tier1-compatibility.json`,
`docs/public-api-contract.json`, `docs/alpha-limitations.md`, `PRODUCT.md`, generated
`docs/api-reference.md`, and core `crates/core/src/blas.rs` only if a core defect is reproduced.

Recommended bounded change: retain current supported 1-D/2-D matmul behavior and replace
the literal `[2,2,3] @ [2,3,2]` exception with C-contiguous Float64
`[B,M,K] @ [B,K,N] -> [B,M,N]` for equal batch dimensions and valid checked shapes.
No unequal-batch broadcasting, mixed 2-D/3-D batching, or higher-rank promotion in this
packet. Keep current layout rejection and conversion ownership; do not silently copy
unsupported views or duplicate the Rust kernel in the facade.

Before implementation, record this choice in the contract ledger. If the general family
cannot be supported safely within this packet, obtain a deliberate contract decision to
defer it; do not silently remove the old case or claim general batching is already DONE.

**Tests/fixtures:** extend `tests/spec/alpha-public-api.test.ts`,
`tests/spec/public-array-contract.test.ts`, `tests/crossval/generate_crossval.py`,
`tests/crossval/randomized_alpha.py`, `tests/crossval/alpha-fixture-runner.ts`,
`tests/crossval/alpha-crossval.test.ts`, and their existing manifest/corpus checks as needed.
Regenerate `fixtures.json` and `randomized-alpha-fixtures.json` through their owning
generator with the pinned NumPy oracle; never hand-edit expected outputs or generated docs.
Update `tests/types/` and `docs/validation-dependency-map.md` for any type/coverage changes.

Cover the existing literal case and unrelated dimensions: B=1/3, rectangular M/K/N,
zero batch/output/contraction dimensions where valid, mismatched K/B, unsupported dtype,
strided views, negative/overflowing metadata, input immutability and error codes. Expected
results come from NumPy and independent small references, not the implementation under test.
If empty-dimension semantics expose a defect, fix it at its owning core/adapter seam and
test both native and Wasm. Contract counts and machine-checked claim markers update with
generated inventory; preserve all existing tests unless behavior was deliberately revised.

Document the still-narrow join, broadcast and contiguous-layout rules with positive and
negative examples. Explain when `.copy()` is necessary. Do not imply that one promoted
batch family makes all NumPy broadcasting or all strided operations supported.

**Implementation update (2026-09-09): DONE locally.** `js/stable-api.ts` now accepts
only the documented C-contiguous Float64 equal-batch rank-3 family alongside the existing
rank-1/rank-2 pairs, and rejects unequal batches, mixed rank-2/rank-3 calls, higher ranks,
unsupported dtypes and non-C views before the broader core implementation can widen the
contract. The direct NumPy generator added B=1/B=3 rectangular, empty-batch and empty-K
families atomically; manifests, public types, limitations, validation ownership and generated
API documentation agree. Native and forced-Wasm focused/full suites cover numerical results,
immutability and each stated rejection. The compiled layout diagnostic now treats its
equal-batch fixture as supported and retains its incompatible-batch rejection.

### A1.2 Realistic consumer and worker recipe

**Owners:** `examples/preprocess.mjs`, `examples/interop.mjs`, `examples/matrix.mjs`, new
`examples/preprocess-worker.mjs`, `scripts/alpha-workflow-smoke.mjs`,
`scripts/smoke-packed-native.mjs`, `scripts/smoke-packed-wasm.mjs`; add focused behavior
coverage in `tests/spec/alpha-consumer-workflow.test.ts` and the CI-owned test inventory.

Use one deterministic Float64 workflow: copy rows from JS, calculate column mean/std,
standardize, project through a matrix, and copy results back. Exercise practical shapes
such as 4,096x8 and 32,768x8 in bounded integration checks, plus the existing tiny oracle
fixture. The larger datasets must not be allocated on module import or inserted into every
unit-test case. Define nonconstant-column input and missing/nonfinite-value policy explicitly;
do not hide divide-by-zero or alter core NaN semantics to make the demonstration attractive.

Verify output shapes, selected independently computed values/statistics, input independence,
repeatability and failures. Separate construction/conversion, arithmetic and output costs in
optional diagnostic notes. Keep reporting outside timed regions and use existing lifecycle
helpers; no mandatory new canonical report schema or beta ratio follows from this example.

The worker recipe must load the installed package inside the worker, send plain data or
JS-owned typed arrays (never native array handles), report success/error, and terminate
owned workers on completion/cancellation. Explain that synchronous native calls block the
calling JS thread and Rust parallelism is not an asynchronous JavaScript API. Test failure
propagation and no lingering worker; do not introduce a new public async ndarray API.

Both packed-smoke owners must copy/run the new example from an empty consumer, using the
same retained packages, not checkout `dist`. Extend focused package/workflow tests and the
validation map. Update README getting-started guidance, limitations and developer docs
without activating `npm install ndarx@next` before verified publication.

**Exit:** supported-root workflow and worker recipe pass on native and fallback, contract
families are coherent and types/errors/docs agree. No raw-only or experimental workaround.

**Implementation update (2026-09-09): DONE locally.**
`examples/preprocess-worker.mjs` performs the deterministic copy → mean/std → standardize
→ project → copy-out workflow in an owned Node.js worker, never transfers native handles,
and terminates the worker on success, error or cancellation. Focused tests cover copied-input
ownership, independent projection checks at 4,096×8 and 32,768×8, nonfinite rejection and
abort propagation. Both native and Wasm packed empty-consumer smokes run all four examples,
including the worker, through CJS/ESM/declaration checks; the README, getting-started guide,
limitations, CI example steps and validation map describe the same bounded behavior.

### A1.3 Stable Float64 ergonomics and a current scorecard

**Owners:** `js/stable-api.ts`, `js/loader.ts`, `src/lib.rs`,
`crates/wasm/src/lib.rs`, `crates/core/src/{concat.rs,ndarray.rs}`,
`tests/crossval/{generate_crossval.py,alpha-fixture-runner.ts,fixtures.json}`,
`tests/spec/alpha-public-api.test.ts`, `tests/types/public-api.ts`,
`docs/tier1-compatibility.json`, `docs/alpha-limitations.md`, and the
benchmark/doc owners listed below.

Keep the expansion deliberately narrow. The five documented Float64 arithmetic
operations accept exactly one JavaScript number on either side, or the recorded
array/array shapes, without claiming arbitrary scalar coercion or general NumPy
broadcasting. C, F, and strided Float64 inputs are valid where the core kernel
already materializes the output correctly. Joins accept nonempty dense lists:
`concatenate` is rank 1–3 with a signed axis; `stack` is same-shape rank 0–2
with an insertion axis; `vstack`/`hstack` perform only the documented scalar/
vector promotion and reject incompatible mixed ranks. Bound JavaScript list
staging before allocation and preserve the stable rank-three ceiling.

The Rust `stack` implementation must reuse `concatenate` after inserting a
zero-copy singleton-axis view, so one dtype-promotion and strided-copy path owns
behavior without an intermediate C-order copy. Do not restore per-element Float64
staging or create an adapter-only numerical kernel. Add direct NumPy cases for
both scalar sides, transposes, signed axes, n-ary inputs, rank three and
scalar/vector promotion; run them through the stable root on native and forced
Wasm. The TypeScript declarations, capability requirements, generated API
reference, limitations, Tier-1 records and validation dependency map must name
the same subset.

For performance decisions, add—not replace—the custom
`comparison-cases-current.json` policy. It has eight stable-root workloads and
pins NumPy 2.5.3. `comparison-report.mjs` must choose its separate requirements
file and validate against the manifest's oracle version; canonical historical
reports remain pinned to 2.2.6. `alpha-performance-floor.mjs` accepts exactly
three complete clean retained-package reports with one artifact/condition identity,
recomputes raw rounds, requires each per-run and aggregate ratio to be >=80% of
NumPy and MAD <=5%, and fails a material aggregate range. A passing local verdict
does not certify host control, a protected baseline, release eligibility, or a
global performance claim.

**Implementation update (2026-09-10): DONE locally, pending clean candidate
validation.** The stable facade and both backends expose scalar-left/right
operations; direct fixtures now contain 742 records; native and Wasm source
builds plus the complete native and forced-Wasm suites, contract, fixture,
manifest, evaluator, API, type, and documentation checks pass. The scorecard
tools are implemented but no timing has started on this contended host. The 80%
floor therefore remains OPEN evidence, not a completed alpha or beta gate.

## A2 — finish current performance decisions without making alpha equal beta

**Owners:** Q1/Q2 in `plan.md`; `crates/core/src/{reduce,pool}.rs`, their existing tests,
`benchmarks/local-comparison.mjs`, `compare-local-reports.mjs`, `memory-check.mjs`, and
`docs/performance-catch-up-plan.md`. Reuse the prepared TLS-safe Q1 pair while valid.

- Use the existing staged Q1 packet and its one remaining changed-condition retry. Keep
  fixed policies, all required preservation rows, early stops, original reports and explicit
  candidate identities. No automatic rerun because the calendar or output path changed.
- Resolve the pool's measured retained-batch latency/RSS trade-off under the Q2 protocol.
  Preserve TLS teardown/cache-borrow safety in every policy variant. Do not replace the
  entire pool with an old file or increase its caps to manufacture a win.
- Record RETAIN/REVISE/REJECT/BLOCKED for each hypothesis. A source freeze cannot silently
  turn a provisional optimization into a performance-accepted one. If timing stays blocked,
  escalate the explicit choice: defer freeze, or obtain a documented alpha-only risk
  decision after correctness/memory/workflow review. Removing an isolated optimization
  also needs scoped validation; it is not an automatic safe rollback.
- Alpha-only risk acceptance is not a local/protected performance PASS, does not relax Q1/Q2
  or beta floors, and permits no speed claim. A reproduced wrong result, crash, memory-safety
  defect, unbounded growth or unacceptable canary latency cannot be waived this way.
- Prefer one supported gain if evidence makes it inexpensive. New Add loops, BLAS migrations,
  sort tuning and B2 authenticated beta enforcement are not required A3 dependencies.

**Exit:** every included candidate has an explicit rationale, no unresolved blocking product
defect, and documented limitations. The final archive receives fresh A4 alpha observations
regardless of earlier local results. A new facade/core/build change invalidates old combined-
candidate performance claims; reusing a local source experiment is not release certification.

**Current state (2026-09-09): BLOCKED before timing.** The required read-only Q1 preflight
now passes through pinned Python 3.12 with NumPy 2.2.6, threadpoolctl 3.6.0 and scipy-openblas.
It did not authorize timing: a fresh ten-second host sample recorded 52.29–72.42% total CPU
usage, including two unrelated `node` workers at 16.59 and 10.14 CPU-seconds. Their command
lines were unavailable and they were not stopped. No timing began, no retry was consumed, and
no Q1/Q2 disposition or speed claim follows. Obtain a named quiet window and a fresh passing
host sample, then run the existing staged packet exactly once under its remaining retry rule.
Q2 remains open behind that disposition.

## A3 — freeze and verify the actual source

**Owners:** `.github/workflows/ci.yml`, `.github/workflows/safety.yml`, `package.json`, Cargo
manifests/lockfiles, `scripts/package-contract.mjs`, `CHANGELOG.md`, `README.md`,
`docs/development.md`, and `docs/alpha-candidate-evidence.md`.

Review the complete diff, including existing untracked files. Separate known safety repairs
from provisional optimizations and confirm intended files are tracked. Commit only when
requested/authorized; never commit secrets, generated benchmark dumps or temporary packages.
Do not update the version gratuitously: recheck registry state and current `alpha.1` policy.

Run a clean candidate build/validation in an isolated checkout using the pinned toolchain
and lockfiles. Required evidence includes Rust default/no-default tests, workspace format/
production Clippy and declared diagnostic targets, complete native/forced-Wasm suites,
public API/types/entrypoint isolation, Tier-1 direct/randomized cross-validation and backend
snapshots, package/runtime contracts, documentation claims/links, and relevant release/harness
tests. Follow `docs/development.md` and the CI workflow instead of inventing a second command
manifest. Capture full logs; the old unidentified diagnostic failure is not retroactively
explained by a passing rerun. Isolate any recurrence before freezing.

Recheck npm production/development and Rust dependency advisories using the existing audit
workflow. Local success cannot replace hosted Miri, scalar ASan/UB checks or extended fuzz.
Record exact toolchain/build flags and source SHA. Dirty diagnostic exports cannot become
retained artifacts by changing their metadata. Any subsequent source change restarts freeze.

**Exit:** reviewed source SHA, passing local evidence, release notes/limitations and no
unexplained blocker. Final authority, detector and all-platform proof still belong to A4.

## A4 — produce and validate one hosted bundle

**Owners:** `.github/workflows/release.yml`, `.github/workflows/safety.yml`,
`scripts/{assemble-native-packages,pack-release,verify-package-layout}.mjs`,
`scripts/{smoke-packed-native,smoke-packed-wasm,rehearse-temporary-registry}.mjs`,
`scripts/{collect-candidate-observations,candidate-observations,candidate-record}.mjs`.

After authorization, dispatch the existing rehearsal for the frozen revision. Require all
declared Node/OS/architecture/libc rows, detector jobs, notices/SBOM checks and compact actual
numerical workflows. A green Linux build cannot stand in for Windows, macOS, musl or arm64.
Exercise CJS, ESM, strict declarations, root-only optional selection and packaged fallback.

Retain the root plus seven native archives, manifest, original logs and schema-2 candidate
record. Collect exactly the existing `alpha-observations-v1` profile from those archives:
full canonical fixed-one-thread comparison, full inherited-thread comparison, selected
native/Wasm comparison, and native alpha memory. Invalid/missing observations, wrong results
or failed alpha memory health block the bundle. Slow/noisy valid ratios are disclosed;
they do not inherit beta speed floors or become advertising claims.

Verify record/source/run/attempt/archive/observation binding and expiry through the existing
validators. Rehearsal has no publishing authority. Fix real failures in their owners with
focused regressions; avoid adding a new attestation/collector abstraction without a failing
requirement. Repairs require a new SHA/run/bundle. Do not splice artifacts from attempts,
repack after canaries begin or amend expiry timestamps. Schedule canaries only when the full
bundle is ready so the 30-day promotion lifetime is not spent waiting on known failures.

**Exit:** one healthy, immutable, downloadable candidate with explicit environment and
performance limitations. This is the only package input to A5, not a local ad-hoc rebuild.

## A5 — two independent integrations and publish decision

**Owners:** `.github/ISSUE_TEMPLATE/alpha-canary.yml`, new `docs/alpha-canary-guide.md`,
`docs/alpha-candidate-evidence.md`, `docs/alpha-release-checklist.md`, `docs/releasing.md`.

Prepare the guide/form before A4 finishes. Add application task, input sizes/layouts,
expected-results source, observed latency/memory, install friction, issues/workarounds and
final would-use-again decision. Keep report URLs and reviewed outcomes in the ledger;
the form is human evidence, not a new trusted machine schema.

| Tester | Minimum environment/result | Application task |
| --- | --- | --- |
| A | Natural native loading; preferably Windows 11 to satisfy its real-user floor gate | Integrate preprocessing/projection into a real script or service with independently checked output |
| B | Different environment, complementary Node major where possible; natural or forced Wasm | Integrate another actual numerical use case within the declared contract and verify output and repeat-workload behavior |

Both must also pass empty-project install, preprocessing, interop, matrix, CJS/ESM and
TypeScript checks. Each developer must also complete an application-specific use rather
than running only repository-authored fixtures. Do not count the maintainer's two machines or automated
agents as two independent developers. If tester A is not on Windows, obtain the separate
Windows canary required by the existing runtime checklist rather than waiving it.

Distribute the exact retained archives and digest-verification instructions. Before public
publication, native archive installation may explicitly install the matching platform
archive plus root archive, as the existing packed smoke does. Describe this truthfully as
explicit archive installation plus natural runtime loading, not root-only registry selection.
The latter is separately proved by the temporary-registry rehearsal and A6 public checks.
Fallback installs use the retained root without native optionals; record requested/loaded
tier and flavor. No tester should need Rust, a source checkout or recompilation. Python is
optional for independent result checking, never an ndarx runtime dependency.

Ask each tester to declare acceptable latency/memory for their task before judging the
results; do not invent a universal performance SLO or ignore a failed task because a
microbenchmark is fast. Record dataset descriptions rather than private payloads. Runtime
diagnostics, sample outputs and logs must be sanitized before uploading.

Triage failures by severity. Wrong values, crashes, install failure on a promised target,
declaration break or backend divergence are severity-0/1 blockers. Repair in a new candidate
and repeat both canaries on its digest. Any correction to candidate inputs, including
shipped documentation, produces a new candidate and fresh matching reports; never mix a
passing old report with new bytes. Administrative evidence-ledger updates and post-publication
website/install guidance may advance separately without rebuilding or relabeling the frozen
candidate. They must continue to name its original SHA and digest.
Lesser issues may be accepted only with a documented limitation/workaround and tester/reviewer
acknowledgement; a workaround using experimental APIs does not pass the primary workflow.

**Milestone exit:** two approved same-candidate reports, no blocking issue, healthy unexpired
bundle and a maintainer decision with exact identities. A defer decision preserves evidence
and names one blocking action; it is not a completed publish-ready milestone.

## A6 — authorized public alpha and operational handoff

**Owners:** `.github/workflows/publish-candidate.yml`,
`scripts/{release-policy,publish-release,verify-published-release}.mjs`, `SECURITY.md`,
`README.md`, `docs/{releasing,alpha-release-checklist,alpha-candidate-evidence}.md`.

Recheck all eight npm names, actual repository visibility, protected reviewers, run/attempt,
tag/SHA and manifest digest immediately before approval. If the record expired, rerun the
candidate process; if the version/names are occupied, follow the existing identity-bound
resume or later-alpha policy, never overwrite or silently change package names. Configure
time-limited alpha.1 bootstrap and subsequent OIDC only through authorized release operations.

Reviewers explicitly verify both canary reports: candidate-record validation does not prove
their completion. Promote the retained archives without a build or pack step, platforms
first and root last under `next`. Leave `latest` unchanged. Verify public credential-free
root-only installs, every declared environment, fallback, integrity/dist-tags and truthful
attestations. Create only a prerelease through the established workflow.

Activate public install instructions only after verification. Configure trusted publishing
for all packages and revoke/remove bootstrap authority. Name the incident owner and support
channel; rehearse the existing root-first discovery containment and validated forward-fix
path. Never edit published bytes. Start the seven-day clean window only after public checks
pass; a severity-0/1 recurrence restarts it after verified repair. Subsequent alpha releases
use OIDC and feed the existing M7 adoption/30-day beta ledger.

**Exit:** verified public alpha, operational ownership and seven clean days before calling
it validated. This is not beta approval, a production SLA or evidence of widespread adoption.

## Review discipline and next action

At each packet close, update its status, exact evidence, unresolved risks and one next
action in the ledger and `plan.md`; synchronize `ROADMAP.md` milestone state. Keep existing
DONE source slices DONE and every unexecuted external gate OPEN. Review a reproduced defect
and adjacent boundaries once, then run the relevant checks; do not repeatedly reopen whole
frameworks without a new finding. Full inventories are freeze/release gates, not the edit loop.

**Next executable local packet:** A0 readiness ledger plus A1 contract/test design, then
the bounded A1 workflow/shape implementation after preserving or disposing of the active
A2 timing pair. Obtain the quiet window and tester/operator availability early. No benchmark,
code implementation, contact, hosted dispatch or publication is claimed by this plan.
