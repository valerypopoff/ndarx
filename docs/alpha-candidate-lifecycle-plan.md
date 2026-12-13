# Next implementation packet: alpha candidate lifecycle closure

Planned and implemented on 2026-09-05 against the reconciled working-tree
[`plan.md`](../plan.md). **Status: DONE locally; hosted rehearsal evidence remains OPEN.**
This is the detailed execution contract and completion record for R2.1-B/C; it does not
supersede the product scope or release authority in [`ROADMAP.md`](../ROADMAP.md) and
[`releasing.md`](releasing.md).

## Outcome and boundaries

An alpha candidate must carry the successful observations required by the roadmap,
bound to the same immutable archives that passed the package matrix. Creation and
every promotion verification must reject incomplete or inconsistent evidence.
The identical path must also support `alpha.2` and later recovery alphas without
relaxing bootstrap, OIDC, tag/SHA, run/attempt, archive integrity or expiry checks.

This closes two source blockers on the path to real alpha users. It also supplies
the memory-report and validation primitives needed by R5.1-B, without waiting for
a controlled performance host. It is one release-lifecycle feature, implemented
in the reviewable slices below rather than a broad release-tool rewrite.

Out of scope: numerical kernels, root API/dtype changes, experimental-module
cleanup, controlled baseline acceptance, all-flavor performance floors, new beta
channels, canary automation, registry writes, tag creation, hosted dispatch,
credential configuration and publication. No version bump is needed to implement
or test follow-up-alpha support. External release operations remain R1/R2.2–R2.4/R6.

## Decisions to implement

### 1. A small, fixed alpha observation profile

Define `alpha-observations-v1` in a new, import-safe
`scripts/candidate-observations.mjs`. This module owns the required report IDs,
relative filenames, suite policies and collection-manifest validation. Do not
duplicate the set in the collector, candidate record and workflow shell code.

Use one representative Linux x64 glibc job on `ubuntu-24.04`, with the existing
snapshot pins Node 24.18.0, Python 3.12.10 and the locked NumPy/JS benchmark
dependencies. Record actual runtime/host/backend identities rather than treating
these declarations as observations. This is not the seven-target correctness
matrix or a controlled beta host; both remain separate requirements.

| Required ID / JSON filename | Producer and policy | Hard acceptance |
|---|---|---|
| `comparison-fixed-1` / `comparison.fixed-1.json` | Retained comparison runner; full canonical manifest, NumPy included, fixed one thread; current full timing/lifecycle defaults | Exact canonical cases/surfaces, values, shapes, dtype, allocation/input-immutability proof, finite metrics and matching retained identities |
| `comparison-inherited` / `comparison.inherited.json` | Same complete comparison; inherited thread environment in a fresh child | Same validation; thread policy cannot be substituted with fixed-one-thread evidence |
| `native-wasm-fixed-1` / `native-wasm.fixed-1.json` | Retained Wasm report; four counterbalanced native/Wasm pairs, one thread, loader-selected Wasm flavor | Complete current worker case set, successful correctness, valid raw samples and derived summaries, one consistent recorded flavor and archive/source identity |
| `memory-native` / `memory.native.json` | Retained alpha memory workload; explicit native selection, exposed GC, fixed numeric thread environment | Existing 96 MiB post-GC and 256 MiB sampled-peak growth limits, workload assertions, recoverable allocation-limit rejection and successful subsequent allocation |

Memory's native observation complements the existing packed-Wasm memory smoke;
this packet does not claim a new all-flavor memory matrix. Slow or noisy *valid*
timings remain alpha observations, not failures of the 80% NumPy, 90% baseline or
5% MAD beta policy. Missing/invalid data, wrong results and exceeded alpha memory
limits are hard failures. Neither `--quick`, subset/custom manifests, nor
`--skip-numpy` may satisfy this profile.

### 2. A portable, immutable evidence bundle

Keep archives unchanged under `candidate-evidence/release-packages/`. Add sibling
`candidate-evidence/observations/`, containing the four original JSON reports and
`manifest.json`. Markdown and logs are optional diagnostics, never substitute
inputs. Do not put observation files into npm archives or rewrite old reports.

The observation manifest is schema 1. It binds the profile, repository, source SHA,
package version, rehearsal run ID/attempt, collection start/end and unique ID,
archive-manifest SHA-256, and exactly four entries with ID, relative filename,
report schema version, byte length and SHA-256. Derive identities from validated
archives and actual report bytes; do not accept caller-supplied report hashes.

Bump the promotion candidate record from schema 1 to schema 2. Add an
`observations` reference binding the profile and observation-manifest digest;
that manifest owns the report entries, avoiding two independently maintained
copies. Reject schema-1 promotion records with an actionable fresh-rehearsal
message; do not migrate or augment historical records in place.

Use one explicit observations-directory input in the record create/verify APIs
and CLI, wired through all callers. References inside the manifest remain
relative to that directory. Reject traversal, absolute paths, symlinks/junction
escapes, aliases, duplicate IDs, wrong filenames, missing/extra required entries,
oversized files and non-regular files before parsing. Initial limits: 1 MiB for
the observation manifest, 32 MiB per report and 128 MiB total report bytes.
Preserve diagnostics outside the allowlisted evidence inputs.

Temporary installed-package roots differ between suites and are deleted after
collection. Their absolute paths are historical provenance, not paths to reopen
during promotion. Verify portable source/archive/closure digests and report
contents against the retained bundle. Do not require identical temporary roots
across reports, use checkout `dist` as a fallback, or import the numerical runtime
while validating records. Reports are observations from the authenticated
rehearsal, not independently cryptographic proof that an arbitrary JSON author
executed a benchmark; retain the existing workflow-run attestation boundary.

### 3. Alpha-only version validation without authority widening

Export an environment-independent recovery-alpha validator from
`scripts/release-policy.mjs` and its `.d.mts`, reusing the existing recovery-alpha
rule. Use it in `scripts/candidate-record.mjs` instead of
`CANDIDATE_PACKAGE_VERSION = BOOTSTRAP_ALPHA_VERSION`. The archive set remains the
source of the exact candidate version; tag and source manifests must still agree.

Do not merely call `npmTagForReleaseVersion(version)` and accept success: its
stable-release confirmation environment override must not make a stable version
a valid recovery candidate. Keep `alpha.1` bootstrap-only and all later alphas
OIDC-only through the existing authority function. Preserve strict prerelease
syntax and reject beta, stable, `alpha.0`, leading-zero and metadata variants.

## Implementation slices and owners

### Slice 1 — Pure report contracts and atomic memory output

Files: `scripts/candidate-observations.mjs` and
`tests/spec/candidate-observations.test.ts`; existing `benchmarks/memory-check.mjs`,
`benchmarks/wasm-report.mjs`, `benchmarks/wasm-report-worker.mjs`,
`benchmarks/comparison-schema.mjs`, `benchmarks/comparison-output.mjs`,
`benchmarks/environment.mjs` and `scripts/artifact-provenance.mjs`.

- Reuse the comparison validator. The implemented candidate-observation validator
  adds narrowly scoped Wasm/memory checks, sharing provenance checks rather than
  creating a generic validation framework.
- For Wasm, validate every raw pair, loaded tier/flavor, correctness record, exact
  case/size set and positive finite iteration/timing values. Recompute medians,
  MAD and ratios from raw samples with a declared numeric tolerance. Summary-only
  validation must not hide a malformed later pair or changed worker case set.
  Extract the small case descriptor contract if needed so producer and validator
  cannot independently drift; do not move numerical kernels into the schema.
- **DONE locally:** expose the import-safe memory payload contract in
  `benchmarks/memory-schema.mjs`; keep `memory-check.mjs` as the workload CLI with
  optional `--json <path>`, preserving the existing `npm run memory:alpha`
  human-readable behavior and workload/limits. Producer and collector share it.
  Version the newly required memory envelope as schema 4; include suite/time,
  environment, GC/sampling lifecycle, provenance and explicit health outcome.
  Check integer RSS observations and recompute growth/health from observations
  and policy constants. Negative post-GC growth is valid; negative sampled-peak
  growth, forged limits and inconsistent derived values are not.
  Current candidate comparisons require [v3 case isolation and combined
  RSS accounting](benchmarking.md#comparison-memory-and-process-lifetime).
  Recollect historical v1 and v2 reports with the current runner.
- Begin the atomic output attempt before workload execution; commit JSON only
  after all assertions and validation pass. Preserve prior success under its
  historical filename. Failure, cancellation or interruption leaves no current
  successful report; reuse the existing marker/recovery lifecycle.
- Re-derive report-visible eligibility and compare recorded closure digests to
  the root archive build identity. Explicitly distinguish load-time filesystem
  verification from later portable evidence validation.

### Slice 2 — Bounded retained-archive collection

Files: new `scripts/candidate-observations.mjs`,
`scripts/collect-candidate-observations.mjs` and
`tests/spec/candidate-observations.test.ts`; existing
`scripts/benchmark-retained-package.mjs`, `scripts/release-archives.mjs` and
`tests/spec/retained-benchmark-provenance.test.ts`.

- The collector accepts the retained archive directory, a fresh output directory
  and exact rehearsal identity. It invokes the existing installed-package runner
  for the fixed four-suite profile, sequentially. It must not build, pack, edit
  archives or let callers override package roots, provenance or profile policy.
- Use fresh child environments from the original snapshot. Fixed runs set numeric
  thread variables only in their children; inherited runs preserve the original
  host values, never mutations left by earlier suites. Explicitly prevent an
  inherited `NDARX_FORCE_WASM` from silently changing native observations.
- Add explicit subprocess bounds to the retained runner's currently unbounded
  npm/suite launcher. Initial ceilings: five minutes per npm install, twenty per
  full comparison, ten for the paired Wasm report and five for memory; the whole
  workflow job has a 90-minute ceiling. These are failure bounds, not estimates.
  **DONE — implementation and Windows verification:** the shared async
  `scripts/run-bounded-command.mjs` awaits command completion and terminates the
  owned child/grandchild tree on timeout, abort, parent interrupt or output overflow
  before consumer cleanup. Unconfirmed termination preserves the consumer directory.
  Real timeout/abort tests pass on Windows; the POSIX process-group path is implemented
  and covered by the same portable tests, with actual POSIX execution remaining hosted evidence.
- The implemented collector validates each completed report and its archive identity before
  continuing, then revalidates the archive hashes before it seals the observation manifest.
  It seals atomically only after all four succeed. A stale successful manifest must not survive a
  new failed attempt. Reject nonempty success destinations or require a new
  attempt directory; do not overwrite an already sealed bundle.
- Preserve bounded failure logs/markers and completed diagnostic reports, but
  never produce an eligible manifest for a partial run. Scope cleanup only to
  the collector's temporary consumers; output evidence survives cleanup.

### Slice 3 — Candidate schema 2 and follow-up-alpha support

The final local reassessment corrected the Wasm producer/validator ordering mismatch:
full candidate reports validate the exact case inventory independent of row order.
Fixtures use the producer's actual row summarizer. Selected-case/custom-timing
diagnostics are rejected at both report and worker boundaries.

Files: `scripts/candidate-record.mjs`, `scripts/release-policy.mjs`,
`scripts/release-policy.d.mts`, `tests/spec/candidate-record.test.ts`,
`tests/spec/release-policy.test.ts`; inspect `scripts/check-release-tag.mjs`,
`scripts/check-release-channel.mjs` and `scripts/verify-published-release.mjs`
for compatibility without weakening their independent checks.

- Implement the schema/version decisions above. Creation reads validated report
  bytes; verification rehashes and revalidates the manifest and all reports,
  including when invoked after approval. Keep exact archive equality and expiry.
- Match collection context to the candidate repository/run/attempt/source/version
  and manifest digest. Validate timestamp ordering: collection starts before its
  reports, finishes after them and no later than candidate creation. Require
  source/toolchain/host-policy consistency where the profile promises it; do not
  equate a declared build toolchain with the measured runtime patch version.
- Parameterize real archive fixtures by version, including optional-dependency
  ranges, filenames and all manifest copies. Test `alpha.1`, `alpha.2` and a later
  alpha through create-to-verify without changing the real checkout version.
- Remove the obsolete version constant and its fixture coupling. Use one shared
  required-jobs list, adding `candidate-observations`; import it in the workflow's
  outcome serializer instead of keeping another manually copied list.

### Slice 4 — Wire evidence through rehearsal and every promotion boundary

Files: `.github/workflows/release.yml`, `.github/workflows/publish-candidate.yml`,
`tests/spec/release-workflow-policy.test.ts` and `package.json`.

- Add `candidate-observations` after `assemble-packages`. Download only
  `release-packages-${run_id}-${run_attempt}`; install pinned tooling/locked
  dependencies without native/Wasm/TypeScript build or package lifecycle scripts.
  Run the collector through a new `release:observe` npm script.
- Upload attempt-qualified observation diagnostics with `if: always()`, 30-day
  retention and no upload step that masks producer failure. Candidate finalization
  requires this job's success, downloads the exact observation artifact, validates
  it and includes `observations/` in the existing candidate-evidence artifact.
- Extend the rehearsal verifier and all three promotion verification sites:
  pre-approval `validate-candidate`, post-approval `publish`, and `github-release`.
  Each must validate the retained observation directory with schema 2. Never
  recollect observations or rebuild an archive during promotion.
- Preserve read-only rehearsal permissions, protected publication approval,
  bootstrap/OIDC separation, root-last publication and post-publish checks.
  Schema 2 covers A4. The [A5 promotion check](implementation/08-application-acceptance.md#p45-verify-the-evidence-before-promotion)
  is a separate planned requirement. Keep this record immutable.
- Add the pure report tests to `bench:comparisons:test`. Keep the new collector
  tests in the existing full Vitest suites. Avoid adding a new test framework.

### Slice 5 — Prove the complete path and synchronize documentation

Use fixture-backed archive -> report collection -> observation manifest ->
candidate create -> relocated bundle -> candidate verify tests. The verifier
must succeed after consumer temporary directories have been removed and the
bundle has moved. Unit tests must not measure real kernels or access the registry;
at least one bounded integration test must launch real child CLIs, not only
assert mocked argument arrays.

Required negative matrix:

- one missing/extra/duplicated report; malformed JSON/schema; oversized or escaped
  file; modified bytes even with a still-successful job; no eligible manifest;
- wrong canonical selection, policy, raw sample, value/health result, flavor,
  source/closure/archive identity, package version, run attempt or time ordering;
- interrupted/failed rerun after prior success; child timeout/nonzero exit and
  cleanup; fixed-thread state leaking into inherited measurement;
- schema-1 candidate, expired record, changed tag/SHA/digest, and evidence altered
  between the pre-approval and post-approval verification calls;
- stable-confirmation environment set with a stable candidate; invalid prerelease
  syntax; bootstrap/token authority attempted for `alpha.2`; unchanged successful
  bootstrap/OIDC policy tests for their respective channels.

Update [`releasing.md`](releasing.md), [`alpha-release-checklist.md`](alpha-release-checklist.md),
[`benchmarking.md`](benchmarking.md), [`development.md`](development.md),
[`validation-dependency-map.md`](validation-dependency-map.md),
[`performance-catch-up-plan.md`](performance-catch-up-plan.md), `ROADMAP.md` and
`plan.md`. Document schema rejection, exact report policy, artifact layout, CLI
arguments, failure recovery and what observations do **not** prove. Mark the shared
memory producer subtask DONE in R5.1-B3 only when implemented. The memory budget
comparator/retained collection, explicit per-flavor selection/evaluation/collection and
required-backend offline composition are now DONE locally. Keep real approved budgets/
baselines, authenticated workflow/host/review activation and controlled evidence OPEN;
local implementation and synthetic integration fixtures are not acceptance.

## Validation and completion gates

Run focused record/policy/workflow/retained-runner/collector tests first, then
`npm run bench:comparisons:test`, `npm run bench:diagnostic:test`, full native and
forced-Wasm suites, public/API/type/adapter checks, documentation freshness/claims,
local links and `git diff --check`. Run the real alpha memory workload after its
producer changes. All benchmark commands remain one-shot.

For a real local collection smoke, use only an already validated archive set from
one clean source revision; record its actual origin. Do not label a synthetic
fixture or a locally incomplete platform bundle a release rehearsal. If a suitable
bundle is unavailable, fixture validation can complete locally, while real
retained-package/hosted execution stays explicitly OPEN.

**Source DONE:** all slices are implemented, positive and negative local tests
pass, all verification callers require schema-2 observations, and follow-up-alpha
authority works without relaxing existing firewalls. Update R2.1-B's source portion
and R2.1-C; do not mark hosted candidate production DONE.

**Hosted evidence DONE later:** one authorized rehearsal retains all four valid
reports and the complete exact archive set under its run/attempt, with every
required job successful. Only then proceed to A5 application verification and
protected promotion. This planning/implementation packet does not authorize those
external operations by itself.
