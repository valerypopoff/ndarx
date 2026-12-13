# One wider qualification campaign

This is the P6.1 operating plan for a **single non-publishing A4 rehearsal**
of `0.1.0-alpha.1`. The [evidence ledger](alpha-candidate-evidence.md)
identifies the immutable local A3 result and any stop conditions. This plan
does not authorize a transfer, a charge, a tag or a registry operation.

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
  On 2026-12-13 the repository was private, admin access available, Actions
  enabled, `release.yml` active and the main branch unprotected. Recheck
  before execution. Review the exact remote commit even on a new branch.
- All eight public npm package lookups returned 404 on that date. Names
  are unreserved. Recheck before any separately approved bootstrap.
  The protected `npm-publication` environment lookup returned 404. Verify
  actual reviewer protection and credential isolation **before A6**.
  Never assume an environment name provides protection. No npm credentials
  or changes to repository settings are needed for A4.

## Runner inventory and budget

Use the [last run reaching assembly](https://github.com/valerypopoff/ndarx/actions/runs/36256516775)
as a timing reference only. The 28 successful jobs through assembly took
about 26 minutes of wall time. The history column uses the span from first
to last timestamp in each job log rounded up per job. Later jobs failed
or were skipped, so their estimates are planning allowances. The
[next attempt](https://github.com/valerypopoff/ndarx/actions/runs/36344595275)
failed compatibility freshness. Require both inventory and drift checks at A3.

L denotes Ubuntu x64, W Windows 2025 x64 and M macOS 15 arm64 or Intel.
Times with a multiplier are **per job**. Other times are sums for the
listed group. Job limits apply separately to each matrix child.

| Jobs | Runners | Historical minutes | Planned minutes | Limit per job |
| --- | --- | --- | --- | --- |
| Validate dispatched revision and metadata | L | 1 | 2 | 5 |
| CI lint, Rust tests, features, fixtures | 4 L | 1, 4, 1, 1 | 3, 7, 3, 2 | 12, 20, 12, 10 |
| CI JS on both majors | 2 L, 2 W, 2 M arm64 | 10 L, 14 W, 4 M | 16 L, 20 W, 10 M | 25 |
| CI Wasm, compatibility, audit | 3 L | 3, 2, 6 | 10, 5, 10 | 30, 15, 25 |
| Miri, ASan with UB checks, extended fuzz | 5 L | 1, 4, 53 | 5, 8, 3 × 22 | 30, 45, 45 |
| Native builds | 4 L, W, 2 M | 16 L, 4 W, 7 M | 32 L, 8 W, 12 M | 25 |
| Wasm build, assembly | 2 L | 5, 1 | 12, 3 | 30, 10 |
| Direct native tests, both majors | 2 L, 2 W, 4 M | Incomplete | 14 L, 20 W, 24 M | 20 |
| Debian 12 and Alpine 3.24, x64 and arm64, both majors | 8 L including QEMU | Incomplete | 8 × 8 | 20 |
| Packed Wasm, temporary registry | 4 L | Incomplete | 2 × 7, 2 × 10 | 20, 30 |
| Four observations, final evidence | 2 L | Incomplete | 60, 4 | 90, 10 |

The [workflow regression](../tests/spec/release-workflow-policy.test.ts)
checks the 50 jobs, runner classes and aggregate limits. At
[standard private runner rates](https://docs.github.com/en/billing/reference/actions-runner-pricing)
reviewed 2026-12-13, ignoring included minutes, discounts and taxes:

| OS | Jobs | USD/min | Planned runner minutes | Sum of timeout minutes |
| --- | ---: | ---: | ---: | ---: |
| Linux | 37 | 0.006 | 360 | 929 |
| Windows | 5 | 0.010 | 48 | 115 |
| macOS | 8 | 0.062 | 46 | 180 |
| Total | 50 | | 454 ($5.49) | 1,224 ($17.88) |

**Proposed A4 spending ceiling of US$20** covers one attempt, including
rounding, cancellation overhead and storage reserve. Allow roughly 1–2
hours elapsed plus queue time. The timeout sum is a compute model.
It cannot guarantee an invoice cap. Check account budgets and any
[storage charges](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
before dispatch. Allow up to 1 GiB-month for artifacts ($0.25 at list
price), keep caches within the included allocation and stop if the reserve
or the approved limit would be exceeded. No reruns under this request.

Reserve existing Windows 11 x64 and local Debian 12 x64 Docker capacity for
[A5](application-evidence.md). Allow half a day including two fresh
30-minute blind sessions. Check available local inference or separately
approved model capacity first. The local Debian 12 Node 24 image passed
the glibc 2.36 floor probe. A4 must still use its own pinned images.
Budget zero additional paid infrastructure for A5 and seven daily local
install checks assuming existing resources. If unavailable, reprice first.
A6 needs a separate decision. Allow 21 hosted jobs (15 L, 2 W, 4 M),
roughly 10 minutes each plus 20 more for publication, about $3.70
compute before storage. This estimate excludes recovery and human time.

## Authorized execution only

1. Confirm a passing [A3 matrix](alpha-candidate-preparation.md#52-ordered-verification-matrix)
   and explicit approval for the ledger SHA, branch and budget. Check for
   running or queued duplicates. Push only the approved local SHA to a
   **new** candidate branch. Do not push main, open a PR, move an existing
   ref or create a tag. A main push or PR would trigger 13 more CI jobs and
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
4. On success require the eleven prerequisites in `CANDIDATE_REQUIRED_JOBS`
   plus finalization. Preserve the run log, source, attempt, manifest,
   root plus seven archives, schema-2 record and four observations
   (`comparison-fixed-1`, `comparison-inherited`, `native-wasm-fixed-1`,
   `memory-native`). Download the exact attempt-specific candidate artifact
   to private storage, check hashes and verify the original expiry. Retain
   a second verified copy. Complete A5 within the original 30 days.
   A local ZIP or a repaired source cannot inherit this approval.
