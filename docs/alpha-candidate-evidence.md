# Alpha candidate evidence ledger

This is the human-readable index for the active alpha delivery milestone. It is
not a release authority, a substitute for `candidate-record.json`, or evidence
that a candidate exists. Machine-validated archive and observation records stay
owned by the release workflow described in [`releasing.md`](releasing.md).

Last updated: 2026-09-10. **Status: PARTIAL — local ledger and source-work records exist; no candidate is frozen.**

## Current checkout and local blockers

| Item | State | Evidence or next action |
| --- | --- | --- |
| Base revision | `0cb20912dfe4f41b6e9954870619726d38648c10` | The checkout has additional uncommitted product, benchmark, and documentation work. It is not a candidate SHA. |
| Candidate version policy | Implemented source policy | `0.1.0-alpha.1` in manifests is an intended version, not registry or archive proof. |
| A1 contract/workflow source work | DONE locally, provisional checkout | Equal-batch rank-3 matmul, the owned worker recipe, generated fixtures, native/Wasm full suites, core tests, public contract/docs gates, and empty-consumer native/Wasm smokes passed on 2026-09-09. The worktree is still dirty and no isolated candidate SHA/log bundle exists, so this is not A3/freeze evidence. |
| A1.3 Float64 ergonomics and scorecard source work | DONE locally, provisional checkout | Scalar-left/right and strided Float64 arithmetic, n-ary signed-axis joins, regenerated 742-case direct fixtures, and the current-NumPy scorecard/evaluator are implemented and focused-tested. No current timing was run and no clean candidate package exists; this is neither an 80% performance result nor A3 evidence. |
| Q1 local comparison preflight | BLOCKED on this host | The 2026-09-09 pinned Python 3.12 preflight passed with NumPy 2.2.6, threadpoolctl 3.6.0 and scipy-openblas. Timing did not begin: a ten-second host sample recorded 52.29–72.42% total CPU usage, including two unrelated `node` workers at 16.59 and 10.14 CPU-seconds. The retry remains unspent; obtain a named quiet window and a fresh passing host sample before timing. |
| Q2 pool decision | OPEN | It depends on the Q1 disposition and its separate matched-pair latency/RSS protocol. |
| Hosted rehearsal, detector evidence, archives | UNKNOWN / not run | Requires a reviewed frozen SHA and authorized hosted execution. |
| Package name, registry, OIDC/bootstrap authority | UNKNOWN / not checked | Read actual npm/repository state only when the release operator has approved access. |
| Independent canary reports | OPEN | No tester slot, report, or approval has been fabricated. |

Do not erase, overwrite, or relabel historical local reports. A source change may
invalidate a release candidate, but the preserved Q1 matched packages remain
useful only for their isolated worker-guard comparison; they are not evidence for
the changed checkout.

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
- [ ] A named quiet measurement window is available for Q1/Q2; the pinned Python/BLAS comparison preflight is already verified locally.
- [ ] A candidate SHA has complete clean local validation and release notes/limitations.
- [ ] The hosted archive bundle and four observations are retained and validate together.

Only the checked items above can advance after direct evidence. Unknown access,
missing people, unavailable runners, or an expired bundle are blockers to
record—not reasons to infer success.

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
