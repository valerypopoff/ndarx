# Alpha release checklist

This checklist is the operational gate for `0.1.0-alpha.1`. [`ROADMAP.md`](../ROADMAP.md) owns milestone intent; this page records the evidence that must be attached to one immutable candidate.

## Candidate identity

- [ ] Package, Cargo, platform-package, changelog, and tag versions all equal `0.1.0-alpha.1`.
- [ ] The candidate commit is immutable and its full SHA is recorded.
- [ ] `release-packages/manifest.json` and its SHA-256 are recorded before publication approval.
- [ ] `candidate-evidence/candidate-record.json` binds the repository, full SHA, rehearsal run ID/attempt, reviewed toolchain, every required successful prerequisite, manifest SHA-256, all eight archive identities, and the root JavaScript build identity.
- [ ] The candidate-evidence artifact and unchanged archive tree are retained for 30 days.
- [ ] Any code change after artifact creation invalidates the archives and all prior canary results.

## Contract and correctness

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
- [ ] Node 22.x and 24.x retained-package tests pass where declared.
- [ ] Runtime support validation proves glibc 2.36/Debian 12, musl 1.2.6/Alpine 3.24, macOS 15, and Windows 11 24H2/Server 2025 boundaries without moving runner labels.
- [ ] Every declared native target runs the compact supported workflow, not only array construction.
- [ ] A root-only installation naturally selects the matching optional native package.
- [ ] Omitting optional packages naturally reaches the packaged Wasm fallback.
- [ ] CommonJS, ESM, TypeScript, diagnostics, the `ndarx/experimental` runtime/type entry point, and all three examples pass from empty consumers.
- [ ] On Node 22 and 24, the isolated Verdaccio rehearsal rejects anonymous mutation, permits anonymous root installs, selects exactly one native optional package for every declared `os`/`cpu`/`libc` tuple, and completes withdrawal plus synthetic forward-fix retargeting without moving the seeded `latest` tag.

## Canary evidence

- [ ] Two independent testers submit the alpha-canary issue form against the exact manifest digest.
- [ ] The canaries use different environments.
- [ ] At least one uses natural native loading.
- [ ] At least one uses natural or forced Wasm fallback.
- [ ] Every severity-0/1 finding is fixed in new archives and both canaries repeat against the new digest.

## Authority and publication

- [ ] All eight npm names are rechecked immediately before bootstrap.
- [ ] The protected `npm-publication` environment has explicit reviewers.
- [ ] Promotion dispatch names the exact candidate run ID, run attempt, tag, and manifest SHA-256; it validates the tuple before approval and never builds or packs replacement bytes.
- [ ] `NDARX_PROVENANCE_MODE` truthfully reflects repository visibility.
- [ ] The granular bootstrap credential is time-limited and scoped only to the eight packages.
- [ ] A fresh bootstrap starts only while all eight names are absent; a resumed bootstrap uses the same version and retained manifest and verifies every existing integrity.
- [ ] Platform packages publish first and root publishes last under dist-tag `next`.
- [ ] The GitHub release is a prerelease, is not `latest`, and includes archives, manifest, notices, SBOM, and checksums.
- [ ] Trusted publishing is configured and listed for all eight packages immediately after bootstrap.
- [ ] The bootstrap secret is removed from the workflow environment and the credential is revoked.
- [ ] `0.1.0-alpha.2` and every later publication reject token authentication and use OIDC only.

## Post-publication

- [ ] All eight versions, integrity values, and expected dist-tags match the retained manifest.
- [ ] Public credential-free root-only installs pass on Node 22 and 24 across every declared OS/architecture/libc class, with retained JSON diagnostics.
- [ ] The public forced-Wasm install omits native optionals and passes CommonJS, ESM, strict declarations, signature audit, and diagnostics on both Node majors.
- [ ] Public-mode releases expose valid SLSA provenance and npm publish attestations for all eight packages; private mode records the truthful limitation.
- [ ] `npm install ndarx@next` documentation is activated only after those checks pass.
- [ ] Withdrawal, deprecation, dist-tag retarget, and forward-fix commands have named owners and were rehearsed without moving `latest`.
- [ ] Seven days pass without an unresolved severity-0/1 issue before the alpha is called validated.
