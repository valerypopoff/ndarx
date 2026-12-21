# Alpha release checklist

This checklist is the operational gate for `0.1.0-alpha.1`. [`ROADMAP.md`](../ROADMAP.md) owns milestone intent; this page records the evidence that must be attached to one immutable candidate.

The [alpha delivery plan](alpha-delivery-plan.md) sequences the local work, hosted bundle,
the installed application matrix, blind AI tasks and protected promotion. The existing
[evidence ledger](alpha-candidate-evidence.md) indexes this checklist's candidate-specific proof; it does not replace the
machine-validated candidate record or mark any box complete before execution.

Local implementation status is in `plan.md`; these boxes describe a particular candidate and
stay unchecked until its evidence is observed. The R2.1-B/C source contract is implemented:
schema-2 candidate records bind retained alpha observations and accept only recovery
`alpha.N` versions, while bootstrap remains exclusive to `alpha.1`.

## Candidate identity

- [ ] Package, Cargo, platform-package, changelog, and tag versions all equal `0.1.0-alpha.1`.
- [ ] The candidate commit is immutable and its full SHA is recorded.
- [ ] `release-packages/manifest.json` and its SHA-256 are recorded before publication approval.
- [ ] `candidate-evidence/candidate-record.json` binds the repository, full SHA, rehearsal run ID/attempt, reviewed toolchain, every required successful prerequisite, manifest SHA-256, all eight archive identities, root JavaScript build identity, and the `alpha-observations-v1` manifest digest.
- [ ] The candidate-evidence artifact and unchanged archive tree are retained for 30 days.
- [ ] The four required alpha reports are collected by the rehearsal from this exact archive manifest, and the schema-2 record is freshly verified before approval, publication, and GitHub prerelease creation.
- [ ] Any later alpha uses the retained-candidate path with OIDC-only authority, so a forward fix is not blocked by the `alpha.1` bootstrap restriction.
- [ ] Any change to candidate inputs invalidates the previous qualification for the new bytes. Preserve originals and repeat A3–A5.

## Contract and correctness

- [ ] The [one-run budget](qualification-campaign.md) is approved and the
  dispatch revision matches the reviewed local A3 SHA.

- [ ] `npm run api:check` passes after a clean build.
- [ ] Tier-1 compatibility validation and generated API-reference freshness pass.
- [ ] Native and forced-Wasm full suites pass from the same source revision.
- [ ] The process-isolated alpha backend snapshot matches for values, metadata, aliasing, and error codes.
- [ ] The pinned NumPy fixtures and exact preprocessing, interop, and matrix workflows pass.
- [ ] No open severity-0 or severity-1 defect remains.

## Safety and dependencies

- [ ] Pinned hosted Miri passes both focused contracts.
- [ ] The full scalar core suite passes under AddressSanitizer and rustc UB checks.
- [ ] Every fuzz target completes its pull-request smoke and the release rehearsal's 15-minute `extended` campaign without an unresolved finding.
- [ ] Production and development npm audits have no high-severity finding.
- [ ] RustSec has no vulnerability or unsoundness advisory; informational warnings are reviewed explicitly.
- [ ] The generated SPDX SBOM and third-party notices contain no missing or unreviewed license, and the reviewed pair is present in the root plus every independently downloadable native archive.

## Retained artifacts

- [ ] All seven native platform archives and the root archive were built once by the protected workflow.
- [ ] Archive identities, contents, links, checksums, declarations, native binaries, and Wasm pairs validate.
- [ ] Node 22.x, 24.x and 26.x retained-package tests pass where declared.
- [ ] Runtime support validation proves glibc 2.36/Debian 12, musl 1.2.6/Alpine 3.24, macOS 15, and Windows 11 24H2/Server 2025 boundaries without moving runner labels.
- [ ] Every declared native target runs the compact supported workflow, not only array construction.
- [ ] A root-only installation naturally selects the matching optional native package.
- [ ] Omitting optional packages naturally reaches the packaged Wasm fallback.
- [ ] CommonJS, ESM, TypeScript, diagnostics, the `ndarx/experimental` runtime/type entry point, and all four examples (preprocessing, interop, matrix and owned-worker preprocessing) pass from empty consumers.
- [ ] On Node 22, 24 and 26, the isolated Verdaccio rehearsal rejects anonymous mutation, permits anonymous root installs, selects exactly one native optional package for every declared `os`/`cpu`/`libc` tuple, and completes withdrawal plus synthetic forward-fix retargeting without moving the seeded `latest` tag.

## A5 application and developer experience evidence

Follow the [application acceptance protocol](implementation/08-application-acceptance.md).
These are required checks on this candidate. Outside feedback is optional.

- [ ] Approved task, reference, budget and fixture hashes were recorded before execution. Negative controls detect wrong answers, skips, missing rows, stale identity and weak limits.
- [ ] T, B and F pass in fresh Windows 11 x64 and supported Linux environments with complementary Node 22 and 24. All 12 task/environment/backend combinations cover natural native and bounded root-only Wasm. The executing jobs report the expected tiers and flavors.
- [ ] The documented preprocessing, examples, CJS, ESM, strict types, recovery and native Windows ordinary schedules pass with their original limits and repetitions.
- [ ] Two fresh blind AI sessions solve different unrevealed-input tasks using public materials only. Both submissions pass the hidden grader unaided. Retain failures, attempt history, environment, corrections and grader outputs.
- [ ] Verify the A5 report and original artifacts against the A4 SHA, tag, run, attempt, unexpired archive and observation digests. Record reviewer, time, limitations and decision.
- [ ] Every severity-0/1 problem is resolved and verified. A corrected candidate repeats the entire sequence. Triage optional outside reports under the same severity rules.

## Candidate observations

- [ ] The representative alpha native/Wasm snapshot, full canonical fixed-one-thread and inherited-thread comparisons, and alpha memory result were collected from this retained bundle.
- [ ] Required cases, values, report schemas, source/closure/archive identities and the existing alpha memory limits validate; missing or failed collection blocks the candidate.
- [ ] The reviewer records the actual host, thread policy, selected Wasm flavor, variance and limitations. Absent optional timings, unstable/inconclusive ratios and stable below-floor results are distinguished and disclosed without a speed claim. The optional eight-case NumPy 2.5.3 floor is not the mandatory canonical A4 observation profile or a beta gate. Missing or invalid retained observations still block the candidate.

## Authority and publication

- [ ] The [next-only and partial recovery checks](releasing.md#publishing-and-resuming-without-a-latest-tag) pass on the reviewed source.
- [ ] Rehearse a protected [emergency withdrawal](npm-bootstrap.md#emergency-withdrawal) without public writes. Verify the forward-fix path separately.

- [ ] Confirm the dispatch ref contains the reviewed A5 gates and the protected environment restricts deployment to reviewed refs.
- [ ] All eight npm names are rechecked immediately before bootstrap.
- [ ] Recheck the [first-alpha protections](releasing.md#first-alpha-publication-protection), including owner approval, disabled admin bypass, the exact tag-only policy and rules against moving or deleting the tag. Verify the manual gate without credentials.
- [ ] Promotion dispatch names the exact candidate run ID, run attempt, tag, manifest SHA-256 and application SHA-256. It validates the tuple before approval and never builds or packs replacement bytes.
- [ ] Before protected approval and again before publication, verify the [approved A5 blob and digest](application-evidence.md#review-seal-and-approve) and all required results against this candidate before its 30-day expiry. Schema 2 alone is insufficient.
- [ ] `NDARX_PROVENANCE_MODE` truthfully reflects repository visibility.
- [ ] The [assisted procedure](assisted-bootstrap.md) binds a fresh challenge and protected approval to this run. Verify all detached signatures before interactive login and confirm each action.
- [ ] A fresh bootstrap starts only while all eight names are absent; a resumed bootstrap uses the same version and retained manifest and verifies every existing integrity.
- [ ] Platform packages publish first and root publishes last under dist-tag `next`.
- [ ] The GitHub release is a prerelease, is not `latest`, and includes archives, manifest, notices, SBOM, and checksums.
- [ ] Trusted publishing is configured and listed for all eight packages immediately after bootstrap. Record [validation and expiry](npm-bootstrap.md#time-sensitive-gates) per package. Recheck before each OIDC start or resume.
- [ ] Confirm logout, clear assisted approval state, and verify no npm bootstrap credential exists in GitHub.
- [ ] Before the second alpha, qualify OIDC dist-tag repair with a supported npm CLI and separately reviewed tag permissions for all eight packages.
- [ ] `0.1.0-alpha.2` and every later publication reject token authentication and use OIDC only.

## Post-publication

- [ ] All eight versions, integrity values, and expected dist-tags match the retained manifest.
- [ ] Public credential-free root-only installs pass on Node 22, 24 and 26 across every declared OS/architecture/libc class, with retained JSON diagnostics.
- [ ] The public forced-Wasm install omits native optionals and passes CommonJS, ESM, strict declarations, signature audit, and diagnostics on all three Node majors.
- [ ] Public-mode releases expose valid SLSA provenance and npm publish attestations for all eight packages; private mode records the truthful limitation.
- [ ] `npm install ndarx@next` documentation is activated only after those checks pass.
- [ ] Withdrawal, deprecation, dist-tag retarget, and forward-fix commands have named owners and were rehearsed without moving `latest`.
- [ ] Seven consecutive days of [registry and application checks](implementation/08-application-acceptance.md#a6-and-m7-observe-real-releases) pass without an open severity-0/1 issue. A missed day breaks the window.

Keep publication, application, blind-task and incident receipts for the
M7 matrix and 30-day review. Expired records remain historical. Promotion requires a
fresh validated candidate, never edited expiry timestamps.
