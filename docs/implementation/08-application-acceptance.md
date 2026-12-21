# 08 Application acceptance for a solo maintainer

[PRODUCT](../../PRODUCT.md#alpha-exit-criteria) owns the thresholds.
[plan.md](../../plan.md#execution-queue) owns ordering. This is the procedure
for P4.3–4.5, A5 and the application portion of M7. **P4.3 and P4.4 rehearsed locally, 2026-12-13.**
[Installed T/B/F](../developer-preview.md#p43-installed-application-rehearsal)
passed on both majors and tiers. [Both blind tasks](../developer-preview.md#p44-blind-integration-rehearsal)
passed locally. P4.5 is implemented and tested locally. No hosted A5 or beta result exists.

One maintainer can author the applications, run the checks and assess the
results. Independence means a separately derived answer, isolated install
and blind task evaluation. These establish technical behavior and give
evidence about the instructions. They cannot establish adoption, ease of use
for humans or reliability in someone else's production environment. Outside
reports are welcome at any stage. Reproduce and triage defects regardless
of their source. No recruitment, user count, downloads or survey is required.

## P4.3 Build the installed applications

Start from the retained Windows pair and its exact examples. Use a new
consumer directory outside the checkout for each installation. The pinned
feedback kit stays unchanged. First prove one passing and one deliberately
wrong result through the same verifier. Extend the existing application
controls incrementally. Avoid creating another publisher or benchmark suite.

| ID and decision | Installed application and independent reference | Required edge case |
| --- | --- | --- |
| T · telemetry statistics | Existing CSV worker. Rank correlated channels from eight columns. Compare all means, population deviations and 64 correlations with the existing translated, compensated reference. | High offset, constant column, malformed file and recovery. |
| B · ML preprocessing and inference | Existing persistent batch client. Normalize features and apply fixed weights. Check full projections and summaries against the analytic pattern and an independently evaluated small nonperiodic input. | Cancellation, invalid input, queue pressure and a succeeding next job. |
| F · financial time series | Compute rolling return variability and a two-series covariance from a dated price file. Compare every window with a small two-pass scalar implementation on the represented inputs. | Missing date policy, zero denominator and nearly constant returns. |
| S · signal analysis | Identify the dominant bin of short sampled signals by projecting onto a fixed sine/cosine basis with supported matrix operations. Compare with analytic tones and a direct scalar DFT. | DC offset, tied bins and non-power-of-two lengths. |
| I · image processing | Apply a color transform to flattened RGB pixels and restore image geometry. Compare with scalar per-pixel arithmetic and hand-checked patches. | Non-square image, offset input, channel order and explicit copy cost. |
| R · statistical modeling | Fit a simple least-squares line and assess residuals on held-out rows. Compare with exact small rational fixtures and an independently generated reference for noisy data. | Large intercept, degenerate predictor and outlier. |

T and B must retain both precisions. Start F, S, I and R on the supported
Float64 surface. Test any additional advertised mode separately. S makes
no FFT API or complexity claim. A future public FFT requires its own
contract, adapter parity and direct DFT checks. Keep unsupported operations
out of the root. A JS-only answer with an incidental ndarx import does not
count. Each application must exercise a material numerical step via ndarx,
consume a documented input and produce a useful output beyond a pass flag.

1. Use `examples/preview-consumer/` and `examples/batch-preprocessing/` as
   the first two clients. Add new standalone examples only as their rows
   are implemented. Provide a short command, realistic input, expected
   result, failure behavior and a repeat mode. No repository imports, local
   bindings, build tools or Python at runtime. Offline fixture generation
   may use pinned Python. Record input generator, license, seed and hashes.
2. Freeze each task's input dimensions, dtype, layout, units, repetition
   count, execution deadline, elapsed-time and RSS limits **before** testing.
   Include a small analytic case, a realistic deterministic workload and
   a failure followed by recovery. Exercise at least one non-synthetic
   input with redistributable or locally owned data in the six-application
   portfolio before beta. Retain reproducible provenance and a public
   substitute for any private input. Keep the reference outside the client.
3. Define per-output absolute and relative tolerances with a numerical
   justification. Compare every required result, shape, dtype and error.
   Check finite values and explicit NaN/Inf policy. Measure input rounding
   separately. Preserve [numerical controls](07-numerical-correctness.md)
   and the current T/B budgets. Challenge each reference with a wrong
   output, swapped axes or wrong dtype. It must fail even if the application
   exits zero. Shared ndarx kernels cannot be their own reference.
4. Extend `tests/support/application-controls.mjs` and reuse
   `scripts/packed-consumer.mjs` and `scripts/artifact-provenance.mjs` for
   isolation and identity. Define case metadata and expected rows once.
   Keep references, private holdouts and the verifier outside the installed
   client. Bind all application and harness files to reviewed hashes.
   Copy candidate examples from the matching SHA if absent from npm.
   A new consumer closure requires a successor freeze.
5. Add fast positive and negative tests to the standalone CI checks.
   Full schedules run on the selected bytes, serialized with other memory
   and timing work. Preserve the [application controls](../testing.md#application-precision-controls),
   three fresh million-row processes per major and dtype, the original
   100-job schedules, native export repetitions and original soaks.
   Ordinary runs retain the strict 1 GiB peak and 128 MiB warm-growth
   limits, measurement points and no explicit GC, sleeps or worker recycling.
   For smaller new tasks declare sampling points and minimum repeats in the
   task record. Measure wall time, compute, verification, copies, bytes
   transferred and worker recovery separately where applicable.

**First implementation exit.** Add a machine-checked expected-versus-actual
matrix for T/B with bounded native and fallback inputs on both Node majors.
Rehearse on the verified local pair. Demonstrate rejection of incomplete,
wrong-answer, wrong-tier and mixed-identity runs before extending the set.
Add F next. S, I and R may follow alpha but all six must pass before beta.

**Local implementation.** Follow the [matrix instructions](../testing.md#installed-application-matrix).
`application-matrix.mjs` shares child recording with `application-controls.mjs`.
It checks installed results and adversarial changes locally. Keep the original
14-file kit pinned. Freeze the [entire current consumer set](../development.md#installed-application-coverage) together before claiming qualification
for the expanded set. P4.5 binds the verifier to the selected successor.

## P4.4 Evaluate the public instructions blind

Repeat the [local protocol](../testing.md#blind-integration-evaluations)
with fresh sessions and hidden inputs. The local runner pins the Windows
preview. Use the [A5 procedure](../application-evidence.md#blind-evaluation)
to bind fresh receipts to A4. Never reuse local solutions or scores to qualify A4.

Use two fresh, isolated AI coding sessions per release candidate. Plan the
roles locally, then repeat against the actual A4 bundle. No human tester,
repository access, paid service or third-party upload is inherently needed.
Use an approved local or otherwise authorized environment. Never send
private artifacts to an unapproved service.

- Give each session a clean project, public-facing installation and API
  docs, allowed archives and verified digests, the task brief and public
  input/output examples. Exclude prior chat, maintainer hints, checkout,
  package implementation inspection, worked task solutions, reference
  code, answer keys and grading fixtures. Restrict access to the published
  interface. Record any access leak as an invalid attempt.
- Use different briefs. One must install the native pair, implement a new
  feature projection and verify copy ownership. The other must install
  root-only, handle a bounded statistics task in a worker and recover from
  an invalid input. Require a materially different data shape and output
  from worked examples. Require actual backend reporting and a repeat.
- Freeze the brief, allowed inputs, hidden fixtures, grader, model/version,
  tool access and budget before starting. Default to 30 minutes and one
  submission per brief, with ordinary self-directed debugging allowed inside
  the budget. Record actions, duration, attempts, interventions and errors.
  The maintainer runs the saved solution on unseen inputs in a fresh
  installation. Verify actual imports, numerical results, failure behavior,
  tier and limits mechanically. A model's own pass statement carries no weight.
- Both briefs must pass unaided. A timeout, hint, wrong answer, bypass,
  missing result or wrong backend fails the attempt. Preserve failures and
  classify environment, evaluator, documentation, API and model causes.
  Retry only after a documented correction, with fresh contexts and unseen
  fixtures. No cherry-picking or averaging away failures. If the candidate
  changed, repeat the complete candidate sequence. For an infrastructure
  or grader correction retain both records and rerun the affected matrix
  on the same unexpired bytes. Unavailable evaluation stays open.

## P4.5 Verify the evidence before promotion

The [A5 runbook](../application-evidence.md) covers collection, independent
replay and promotion. Schema 2 validates the hosted record and observations.
Keep those checks intact. Use a
separate, digest-bound A5 result produced **after** A4. Do not mutate the
retained archive tree or make A4 depend on its own downstream result.

| Phase | Minimum execution on one identity |
| --- | --- |
| Local preparation | Run T/B and then F on Windows x64, Node 22 and 24, paired native and root-only bounded fallback. Rehearse both blind tasks and negative controls. Label all results local. |
| A4 | Existing complete root plus seven native matrix, platform floors, both majors, detectors, temporary registry and all four archive-bound observations. |
| A5 | Run T/B/F on the same unexpired A4 bundle. Use two distinct environments, Windows 11 x64 at the supported floor or newer and a supported Linux target. Cover Node 22 on one and 24 on the other. On each, run the three tasks in native and root-only Wasm installations, plus the documented preprocessing, CommonJS, ESM and strict TypeScript checks. Complete both blind briefs across these environments and the full native Windows controls on both majors. |
| M7 and beta | On one verified published alpha, run T/B/F/S/I/R in fresh native registry installs across Windows, Linux and macOS, each on Node 22 and 24. Require all 36 application/environment rows. Exercise bounded root-only fallback for all six on both majors. Repeat the matrix and blind checks on the beta candidate before promotion. |

A VM or CI runner can supply an environment. A second process on the same
OS does not add an OS. Use bounded fallback variants within the [worker
limits](../runtime-support.md#node-targeted-wasm). Verify actual worker
tier and selected flavor, first disallowed size and missing-native behavior.
Never run the large native schedule on Wasm to fill a cell. Keep the
separate installed scalar/SIMD/relaxed-SIMD checks. A4 still owns every
advertised platform and ABI, including Windows Server. Explicit native
installation cannot demonstrate registry optional-dependency selection.

For each matrix row retain the following in the [candidate ledger](../alpha-candidate-evidence.md)
or its approved artifact store.

- Source SHA, tag, run and attempt, manifest and observation digests, expiry,
  package and executable hashes, application and harness revisions, lock
  and fixture hashes, task ID, profile, reference and budget version.
- OS/build, CPU/architecture, libc when applicable, Node/npm, install mode,
  loaded JS/binding identity, backend and flavor in the actual job, commands,
  start/end, exit, output comparison, maximum errors, RSS and elapsed times.
- Original output and log digests, blind brief and submission hashes, grader
  outcomes, failures, fixes, unresolved limitations and reviewer disposition.
  Keep secrets, private data and raw machine paths out of shared reports.

The expected-row verifier runs beside the existing candidate checks.
Reject missing, duplicate, unexpected, skipped, stale,
expired, tampered and cross-bundle rows, weak budgets and mismatched
environments. Recompute outcomes from retained evidence. Bind the approved
A5 digest to the exact promotion inputs, verify before protected approval
and again before publishing, and fail closed if unavailable. Test that
a local ZIP, self-attestation, invalid grader, failed control or different
attempt cannot pass. Preserve current authorization boundaries. The
[local rehearsal](../developer-preview.md#p45-promotion-rehearsal) exercises
the controls. The hosted evidence and approval remain outstanding.

## A6 and M7 Observe real releases

Use the existing protected [release procedure](../releasing.md). The first
experimental npm release is the full `0.1.0-alpha.1` on `next`. Keep
`latest` untouched. Obtain separate approval for hosted cost and publication.
Bootstrap only alpha.1. Use OIDC for every later version. Never relabel the
Windows pair or publish to collect evidence required before promotion.

- **Seven days per alpha.** Start after verified registry installation and
  bootstrap cleanup where applicable. Each UTC day record a clean public
  install by exact version, integrity and runtime checks, bounded T/B/F,
  issue review and incident disposition. Alternate Node majors and exercise
  both native and bounded fallback during the window. Run the full declared
  public matrix at publication. Keep dated receipts even when there are
  no issue reports.
- **Beta operations.** Require three distinct successfully validated alpha
  releases through the production pipeline, including OIDC-only alpha.2
  and at least one later OIDC release. Exercise upgrade from the previous
  alpha, rollback in a separate project, deprecation and forward fix.
  Start 30 consecutive clean days on the selected published alpha after its
  six-application matrix passes and three releases qualify. Run daily
  install and T/B/F checks and at least weekly all six on a rotating
  OS/Node combination. Check for contract and dependency drift. Record
  performance and memory separately on the controlled host.
- Missing days break the continuous window. Severity 0/1, silent fallback,
  numerical failure, broken installs or unbounded growth stop acceptance.
  Preserve failures and restart after verified resolution. A change to the
  monitored release starts a new window. Give lesser issues a documented
  disposition. Keep protected beta performance, dtype, support, upgrade,
  interoperability and operating-policy criteria in force.

The release record should say which artifacts, applications and environments
passed and which remain unproven. Report adoption only if actually observed.
