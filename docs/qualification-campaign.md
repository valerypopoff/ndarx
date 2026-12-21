# One wider qualification campaign

This is the P6.1 operating plan for a **single non-publishing A4 rehearsal**
of `0.1.0-alpha.1`. The [evidence ledger](alpha-candidate-evidence.md)
identifies the immutable local A3 result and any stop conditions. This plan
does not authorize a transfer, a charge, a tag or a registry operation.

**Current matrix, 21 December 2026.** The three-major workflow has
[58 jobs](../tests/spec/release-workflow-policy.test.ts) with a combined
timeout of 1,509 runner minutes. Linux has 45 jobs and 1,104 minutes,
Windows 7 and 160, macOS 6 and 245. These are ceilings. The 47-job
estimates below describe the completed two-major alpha campaign.
Use the [current queue](../plan.md#execution-queue) for beta preparation.

**16 December 2026.** [Release #30](alpha-candidate-evidence.md#a4-run-49722861977)
verified the macOS guards after the capacity stops in #28 and #29.
[Release #31](alpha-candidate-evidence.md#a4-run-49745626665) and
[Release #32](alpha-candidate-evidence.md#a4-run-49750877257) each passed
all 47 jobs on their first attempt. Each required the immediately preceding
completed Release and its matching launch record. Both one-time dispatches
are complete. Use only #32 for A5. For future campaigns confirm no active
Release, no duplicate dispatch and the expected remote SHA before launch.
Stop on a shared technical blocker, identity change, uncertain dispatch
or cost risk. Do not retry automatically.
The earlier post-push inventory recorded 95 cache entries
totaling 11,959,403,403 bytes with the cap still at 10 GB. Recheck before
dispatch. Keep the cap unchanged and standard public runners at $0.
No tags or publication. Never combine results across these revisions.
Verify the [shared build](releasing.md#macos-arm64-runner-allocation)
and the optimized pair on the resulting archives.
[Release #26](alpha-candidate-evidence.md#a4-run-49535941461) had passed
debug checks but could not acquire a separate ARM64 build runner.

The [previous A3](alpha-candidate-evidence.md#a3-successor-6c78e53)
at `6c78e53` stalled on Node 24 allocation in [Release #24](alpha-candidate-evidence.md#a4-run-49504274709)
and [#25](alpha-candidate-evidence.md#a4-run-49522269795).
The parent `493d30f` passed [local A3](alpha-candidate-evidence.md#a3-successor-493d30f).
The [mapped import repair](alpha-candidate-evidence.md#macos-verification-of-493d30f)
also passed both focused macOS profiles on this SHA. [Release #22](alpha-candidate-evidence.md#a4-run-49412522746)
stopped before macOS Node 24 acquired a runner.
[Release #23](alpha-candidate-evidence.md#a4-run-49415735562) passed all
prerequisites and stopped on a native/Wasm benchmark host mismatch.
Preserve the remote branch. The [local profile replay](alpha-candidate-evidence.md#local-observation-repair-replay)
passed with Rust 1.95.0 pinned across both working directories. The repair
retains strict host equality and records the differing keys on failure.
Qualify any changed source through fresh A3 before a separately approved
complete A4 attempt.

The [previous A3 freeze](alpha-candidate-evidence.md#a3-successor-c1c239d)
on `codex/p61-native-reclaim` was `c1c239d27ad8425c88c7e17ff11ef127bc743119`.
[Release #17](alpha-candidate-evidence.md#a4-run-49222420026) passed both preceding ARM64 regressions
but stopped on the macOS ARM64 Node 24 SPDX and notices timeout.
[Release #18](alpha-candidate-evidence.md#a4-run-49284618898) stopped
before packaging because GitHub could not allocate a macOS ARM64 runner.
[Release #19](alpha-candidate-evidence.md#a4-run-49289608828) reached both
macOS runners and failed the Node 24 debug composition at 792.03 MiB.
The successor passed all four [native memory controls](testing.md#native-memory-controls)
locally. [Release #20](alpha-candidate-evidence.md#a4-run-49304969146)
stopped when both macOS jobs failed to acquire runners.
[Release #21](alpha-candidate-evidence.md#a4-run-49313036898) obtained both
runners and failed the rapid-copy control at 772.72 MiB. Preserve the
[existing branch](https://github.com/valerypopoff/ndarx/tree/codex/p61-native-reclaim)
for diagnosis. Verify the original serial composition and the ordinary, live-graph
and rapid-copy controls on macOS ARM64 Node 24 in both debug and optimized
builds. Keep peak RSS below 768 MiB and growth below 128 MiB for each.
Check the separate pinned Cargo activation and locked fetch steps, then the
offline native and Wasm suites with the unchanged SPDX deadline.
Obtain fresh authorization before another attempt. Require all
runtime jobs, observations and finalization together.

## Scope and access

- Keep all [seven native packages](releasing.md#artifact-contract) on Node
  22 and 24. Require native for repeated large jobs. Retain the existing
  [bounded Wasm application limits](runtime-support.md#node-targeted-wasm)
  and all three packaged flavors. Preserve the known stress failures.
  General Wasm memory reliability and comparative speed remain open.
- The repository owner operates and reviews the run, preserves evidence
  and owns incident response. Before spending, confirm the operator, current
  [runner availability](https://docs.github.com/en/actions/reference/runners/github-hosted-runners),
  remaining plan allowance, spending controls, retention and role access.
  On 2026-12-13 the repository was public at dispatch with admin access,
  Actions enabled and `release.yml` active. Recheck before execution.
  Review all outgoing commits, logs and artifact inputs for public exposure.
- All eight public npm package lookups returned 404 on that date. Names
  are unreserved. Recheck before any separately approved bootstrap.
  The earlier environment lookup returned 404. The [first-alpha protections](releasing.md#first-alpha-publication-protection)
  were subsequently configured. Recheck them **before A6**.
  Never assume an environment name provides protection. No npm credentials
  or changes to repository settings are needed for A4.

## Runner inventory and budget

Release #11 reached assembly in 24 minutes 23 seconds. The table uses an
[earlier run through assembly](https://github.com/valerypopoff/ndarx/actions/runs/36256516775)
as a timing reference only. The 28 successful jobs through assembly took
about 26 minutes of wall time. The history column uses the span from first
to last timestamp in each job log rounded up per job. Later jobs failed
or were skipped, so their estimates are planning allowances. The
[next attempt](https://github.com/valerypopoff/ndarx/actions/runs/36344595275)
failed compatibility freshness. Require both inventory and drift checks at A3.

L denotes Ubuntu x64, W Windows 2025 x64 and M macOS 15 arm64 or Intel.
Times with a multiplier are **per job**. Other times are sums for the
listed group. Job limits apply separately to each matrix child.
[Both ARM64 pairs](releasing.md#macos-arm64-runner-allocation) run Node 22
then 24. Count two ARM64 allocations. The first runs both debug suites and
builds the release binding. The second validates the assembled packages.
In the rehearsal, count 75 minutes for the first job (25 per debug suite
and 25 for the build). For ordinary CI the job limit stays at 50 minutes.
The estimates allow the same total minutes until hosted results are available.

| Jobs | Runners | Historical minutes | Planned minutes | Limit per job |
| --- | --- | --- | --- | --- |
| Validate dispatched revision and metadata | L | 1 | 2 | 5 |
| CI lint, Rust tests, features, fixtures | 4 L | 1, 4, 1, 1 | 3, 7, 3, 2 | 12, 20, 12, 10 |
| CI JS on both majors and ARM64 binding | 2 L, 2 W, 1 M arm64 | 10 L, 14 W, 4 M tests | 16 L, 20 W, 16 M | 25 L/W, 75 M |
| CI Wasm, compatibility, audit | 3 L | 3, 2, 6 | 10, 5, 10 | 30, 15, 25 |
| Miri, ASan with UB checks, extended fuzz | 5 L | 1, 4, 53 | 5, 8, 3 × 22 | 30, 45, 45 |
| Remaining native builds | 4 L, W, 1 M Intel | 16 L, 4 W, 7 M both builds | 32 L, 8 W, 6 M | 25 |
| Wasm build, assembly | 2 L | 5, 1 | 12, 3 | 30, 10 |
| Direct native tests, both majors | 2 L, 2 W, 2 M Intel, 1 M arm64 | Incomplete | 14 L, 20 W, 24 M | 20 each, 40 arm64 |
| Debian 12 and Alpine 3.24, x64 and arm64, both majors | 4 L x64 + 4 L ARM64, native | Incomplete | 8 × 8 | 20 |
| Packed Wasm, temporary registry | 4 L | Incomplete | 2 × 7, 2 × 10 | 20, 30 |
| Four observations, final evidence | 2 L | Incomplete | 60, 4 | 90, 10 |

The historical workflow regression
checked the 47 jobs, runner classes and aggregate limits. All labels are
[standard GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners#standard-github-hosted-runners-for-public-repositories).
**Runner compute costs US$0 while the repository is public and these
standard labels are used.** Check visibility, runner classes, cache and
[storage settings](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
at each review. Reprice any change before committing to paid resources.

| OS | Jobs | Planned runner minutes | Sum of timeout minutes |
| --- | ---: | ---: | ---: |
| Linux | 37 | 360 | 929 |
| Windows | 5 | 48 | 115 |
| macOS | 5 | 46 | 180 |
| Total | 47 | 454 | 1,224 |

Allow roughly 1–2 hours elapsed plus queue time. The earlier US$20
proposal assumed a private repository. Keep caches within the included
allocation and stop on any unexpected paid dependency. One approval
covers exactly one attempt.

Reserve existing Windows 11 x64 and local Debian 12 x64 Docker capacity for
[A5](application-evidence.md). Allow half a day including two fresh
30-minute blind sessions. Check available local inference or separately
approved model capacity first. The local Debian 12 Node 24 image passed
the glibc 2.36 floor probe. A4 must still use its own pinned images.
Budget zero additional paid infrastructure for A5 and seven daily local
install checks assuming existing resources. If unavailable, reprice first.
A6 needs a separate decision. Allow 21 hosted jobs (15 L, 2 W, 4 M),
roughly 10 minutes each plus 20 more for publication. This estimate
excludes recovery and human time.

## Local observation replay

To check a change to the runner against a failed attempt, use a disposable
checkout with the pinned Linux Node, Rust and Python versions from
[`release.yml`](../.github/workflows/release.yml). Install the locked
benchmark dependencies as in the observations job. Validate the original
archive ZIP digest before extracting it into `release-packages/`. Match
the full source revision to the retained **package** build identity.
Record the runner changes separately. Use a fresh output path and an
explicitly local repository and run identity. Export the same Rust pin
for the checkout and temporary package workers.

```sh
export RUSTUP_TOOLCHAIN=1.95.0 RUSTUP_AUTO_INSTALL=0
npm run release:observe -- \
  --release-directory release-packages \
  --output-directory local-observations \
  --repository local/ndarx-replay \
  --source-revision "$ARCHIVE_SOURCE_REVISION" --run-id 1 --run-attempt 1
```

Use the [committed case manifests](benchmarking.md#operation-aligned-comparison-contract)
on both producer and verifier hosts. Keep failed markers alongside earlier
attempts. Check all four reports with `verifyCandidateObservationBundle`
against the local identity and original archives, then check that the
hosted identity is rejected. Only a new hosted run can supply A4 evidence.

## Before another full attempt

Use the [failure history](alpha-candidate-evidence.md) to identify the
next unanswered question. The frozen workflow offers a full rehearsal only.
The [macOS 15 comparison](alpha-candidate-evidence.md#macos-15-baseline-and-repair-comparison)
reproduced [#21](alpha-candidate-evidence.md#a4-run-49313036898).
The earlier pressure schedule at `f8f13a3` failed verification. Keep
that branch isolated. GitHub's initial runner capacity failures and the
executed copy failures require different responses.

1. Keep the [within-batch evidence](alpha-candidate-evidence.md#within-batch-allocation-and-mapped-copies).
   Mappings at `a649ad3` returned pages after release. The optimized
   ownership trial still grew 164.89 MiB with eight live backings.
   Preserve this failure even if debug passes. The [local prototype](native-memory-ownership.md#development-checkout-validation)
   reduces physical overlap before finalization. Retain its eager comparison,
   mutation and parent-lifetime tests. Windows and Linux results leave macOS open.
2. Recheck all four controls on
   macOS 15 ARM64 Node 24.23.0 in debug and optimized builds. Preserve
   the input, three copies, three turns per batch and both strict limits.
   Keep instrumented diagnostic results separate from ordinary acceptance.
3. Verify the repair without instrumentation, forced GC or extra waits.
   Requalify changed source through A3. Require a fresh complete A4
   including offline SPDX generation on the downloaded package.

- Check that the [A5 hosts, five installations and two fresh sessions](application-evidence.md#what-promotion-consumes)
  can be arranged within the 30-day candidate lifetime. Identify outstanding
  publication setup early. Keep credentials and changes to publisher
  settings outside this non-publishing rehearsal.
- After a capacity stop, confirm that the affected job never started.
  Preserve the same source if its qualification still holds.
- After a test failure, capture the first failing stage and any independent
  failures. For a recurrence, prefer a focused replay on the affected runner
  before another full attempt. If that requires separate hosted diagnostics,
  scope and authorize them separately. When direct replay is unavailable,
  record the missing evidence, the closest local reproduction and what has
  changed before proposing another campaign. A diagnostic result cannot
  replace any hosted job. Requalify changed source.

## Authorized execution only

1. Confirm a passing [A3 matrix](alpha-candidate-preparation.md#52-ordered-verification-matrix)
   and explicit approval for the ledger SHA, branch and budget. Check for
   running or queued duplicates. The [previous branch](https://github.com/valerypopoff/ndarx/tree/codex/p61-spdx-repair)
   belongs to the Release #19 investigation at `483a86d`.
   Keep the later peer and optimization work separate. For a new source, push only the approved
   local SHA to a **new** candidate branch. After a runner-capacity stop,
   verify the unchanged frozen branch against the A3 ledger before any
   approved fresh dispatch. Do not push main, open a PR, move an existing
   ref or create a tag. A main push or PR would trigger 12 more CI jobs and
   up to five safety jobs in addition to the reusable workflows.
2. Compare the remote branch SHA with the ledger. Dispatch
   `.github/workflows/release.yml` on that ref with both `mode=rehearsal`
   and `source_revision=<full A3 SHA>`. Capture the run ID and attempt.
   The validation job compares the SHA with GitHub's resolved revision.
   Stop on mismatch. On uncertain delivery inspect existing runs before
   taking another action. Never automatically repeat a push or dispatch.
3. Monitor the exact run through completion. Matrices use
   `fail-fast: false`. Release concurrency queues by ref. CI and safety
   have separate cancel-in-progress groups. Cancel the campaign on the
   first definitive blocking failure or budget risk, preserve original logs
   and verify cancellation. Do not assemble evidence across attempts.
4. On success require the twelve prerequisites in `CANDIDATE_REQUIRED_JOBS`
   plus finalization. Preserve the run log, source, attempt, manifest,
   root plus seven archives, schema-2 record and four observations
   (`comparison-fixed-1`, `comparison-inherited`, `native-wasm-fixed-1`,
   `memory-native`). Download the exact attempt-specific candidate artifact
   to private storage, check hashes and verify the original expiry. Retain
   a second verified copy. Complete A5 within the original 30 days.
   A local ZIP or a repaired source cannot inherit this approval.
