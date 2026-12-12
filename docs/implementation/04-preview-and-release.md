# P4 and P6 local handoff and deliberate distribution

Read [the common guide](README.md). This guide covers a reproducible local
package, external feedback and the existing wider release route. The user's
current authorization governs execution. Preserve the prior cost and approval
boundaries for paid hosted work and publication.

The retained 2026-10-26 history includes F's full ordinary baseline and G's
additive Float32 root/Windows archives with installed native and root-only
fallback consumers on Node22/24. Both application suites run installed. G also
has the Float32 interop smoke and eight ordinary export controls in its own
receipt. H is the latest retained local numerical artifact, with installed
checks and 14 ordinary controls
in the [P5.2 receipt](../developer-preview.md#p52-float32-numerical-pipeline).
Limitations/results are documented separately. P4.1 remains PARTIAL
until the complete immutable source-freeze inventory closes. P4.2's decision
table is written in the competitive plan. The local retained route enforces
[worker limits](../runtime-support.md#node-targeted-wasm) for both modes.
A public channel, version, authority, expiry and policy remain open.

Repeat the P4.0 checks at source freeze. P4.1 collects final
acceptance for the combined product. P4.2 delivery uses those bytes only.

## P4.0 Repair dependency health and safety coverage

**Repaired locally 2026-12-13.** See [dependency paths, versions and tests](../developer-preview.md#views-and-dependency-repair-2026-12-13).
Retain the following investigation and regression procedure.

The [2026-12-12 checks](../developer-preview.md#application-and-delivery-checks)
found zero production npm entries, 12 full npm entries (3 critical, 3 high,
6 moderate), and 20 RustSec vulnerability findings plus three denied warnings
under the existing strict local policy. Both full audits failed on that earlier lock pair. Keep
runtime, development and optional build dependencies distinct.

Owners include `Cargo.toml`, `crates/core/Cargo.toml`, `Cargo.lock`, `package.json`, `package-lock.json`, `vitest.config.ts`,
`scripts/run-vitest.mjs`, benchmark launch/discovery tests, affected test
helpers, and `.github/workflows/{ci,safety,dependency-audit}.yml`. Review
`docs/development.md` and `docs/testing.md` with the implementation.

1. Inspect the current audit paths and fixed-version ranges. Determine the
   smallest supported upgrade set, including the needed Vitest and related
   Vite/tooling migration. Regenerate the lockfile through the package manager.
   Inspect a dry run and the resulting diff before accepting transitive changes.
   Avoid blind major-version `npm audit fix --force` remediation.
2. Preserve source aliases, CLI-module transforms, native/Wasm selection,
   bounded worker behavior, snapshots and declaration consumers through the
   migration. Run the affected script and benchmark-runner regressions as well
   as the application suites. Benchmark checks remain one-shot through the
   existing scripts or `vitest bench --run`. Performance claims require their
   separate matched measurement protocol.
3. Review existing coverage before adding jobs. `ci.yml` already runs on
   main pushes and PRs without a binding path filter. Its native matrix
   runs `test:ci`, including `tests/spec/native-memory.test.ts` with lifetime,
   ordinary and worker-exit checks. Its Ubuntu Node 24 Wasm job runs the full
   forced suite, process parity and packed fallback smoke. Verify the actual
   selected tier, test inclusion and build steps. A skipped native suite or
   a protocol-only smoke cannot establish the long-running gates.
4. Cover `src/**` and `crates/wasm/**` in the push/PR triggers of `safety.yml`.
   Test the path filters and executable job commands against binding-only
   changes in the existing workflow tests. Reuse CI for binding execution.
   Miri and scalar ASan exercise the core. Merely widening a trigger adds
   no binding-specific detector coverage. Keep the extended release campaign.
5. Trace each Rust finding with `cargo tree --locked` for the relevant
   package, features and targets. For example, `cargo tree --frozen -p ndarx-core
   --all-features -i ocipkg` showed the unused MKL build chain on the previous lock. It should now be absent.
   Inspect the OpenBLAS build chain and dev dependencies too. Use targeted
   Cargo updates and inspect both manifests and lock diff. Address the three
   denied warnings (`chrono`, `ocipkg`, `rustix`). Keep the two reviewed
   informational exceptions unless a policy review changes them. Verify
   affected features, default/no-default core and locked builds. A default
   feature graph alone cannot clear the workspace lock.
6. Update the owning developer documentation with actual dependency versions,
   workflow coverage, command results and remaining findings. Re-run affected
   source/API/package checks after the migration, then include these repairs in
   the final current-source freeze inventory.

The existing audit commands remain the acceptance gates.

```powershell
npm audit --omit=dev --audit-level=high
npm audit --audit-level=high
cargo audit --deny warnings --ignore RUSTSEC-2024-0436 --ignore RUSTSEC-2026-0173
```

P4.0 closes when both npm gates pass, current RustSec passes the reviewed
policy, migration regressions pass and the workflow coverage checks exercise
the intended binding owners. Moderate findings receive explicit dispositions.
An unavailable advisory service leaves its fresh-audit result open. A passing
production-only audit cannot close the failing full dependency gate.

## P4.1 Assemble the local Windows preview

**PARTIAL.** [Preparation checks](../developer-preview.md#p41-preparation-2026-12-13)
cover engineering builds. Select an authorized clean revision for qualification. The
[focused numerical checks](07-numerical-correctness.md#focused-implementation-gate),
batch admission fix, P2.5, P5.3, P4.0 and the selected early P4.2 changes
have local evidence. This pass supplies their shared final results. Do not require
a separate all-platform rehearsal or public channel to build a local preview.

1. Review pending tracked and untracked inputs, including new Rust modules,
   examples and tests. Finalize shipped README, runtime, limitations, examples
   and install/recovery text before packing. Reuse the existing
   `.github/ISSUE_TEMPLATE/bug-report.yml`. Record observations outside the
   frozen source. A change to shipped inputs needs successor artifacts.
2. Use [candidate preparation](../alpha-candidate-preparation.md#51-prepare-review-then-select-an-immutable-sha)
   for clean isolation, dedicated Cargo target and the full ordered matrix.
   The local helper includes `build-support/build_identity.rs` but excludes
   ignored configuration. The development checkout's `.cargo/config.toml`
   sets `target-cpu=native`. Inspect
   actual build inputs, toolchains, CPU flags and inherited configuration.
   Build on the intended portable Windows baseline without importing the
   checkout's host tuning. Verify the intended CPU floor before sharing.
   Do not delete the local configuration or infer portability from Git hashes.
3. Run full native and scalar-only Wasm suites on both Node majors before
   adding SIMD and relaxed SIMD, then finalize TypeScript and verify each
   packaged flavor. `NDARX_FORCE_WASM=1` skips native loading. The loader
   tries relaxed SIMD, SIMD and scalar in order. Assert `wasmTierFlavor`.
   Use the existing disposable packed flavor isolation for targeted probes,
   never alter retained files. Verify compact numerical regression cases on
   each flavor as well as the natural root-only fallback.
4. Prepare one root and Windows archive pair with
   `node examples/preview-consumer/prepare-local.mjs --pack --destination <fresh>`
   using the selected Node executable. Add `--expected-revision <full-SHA>`
   to this and every reuse command. Reuse `--root-archive` with and without
   `--native-archive` in **separate** fresh destinations on both majors.
   Avoid repacking between runtimes. Retain hashes, actual loaded JS/binary,
   build identity, target, flags and consumer receipts. Keep disposable
   `test:package:*` checks distinct from the retained installations.
5. The root files list includes `index.js`, `dist` and `wasm-dist`. The examples
   travel separately. Supply the exact hashed `consumerFiles` closure,
   including the CSV and batch entry points, dependencies, tests, type sample
   and instructions from the selected revision. Ensure the helper and both
   smoke scripts copy all dependencies. Verify CJS/ESM, strict TypeScript,
   both dtype modes, numerical regressions, view composition, worker failure
   and recovery in fresh projects outside the checkout. Verify install,
   upgrade, rollback and uninstall with known pairs. A skipped checkout test
   cannot stand in for an installed example.
6. Run the [original H control families](../developer-preview.md#h-ordinary-native-controls)
   on ordinary installed native builds under both majors. Retain CSV, original
   soak, persistent batch and each dtype/layout export control plus P5.3's
   new Float32 application runs. Use `application-controls.mjs` with
   `--include-native-controls` on dedicated fresh installs to reproduce H's
   byte-identical test-only harness placement in a fresh install. Its relative
   `dist/index.js` lookup must resolve to that package. Keep the unmodified
   checkout run separately labeled. Preserve required repetitions and limits.
   Keep `memory:alpha` and forced-GC diagnostics separate. Verify the actual
   backend and GC mode in the worker. Preserve the controller's explicit
   GC rejection and each response's native tier and GC checks in
   `soak.mjs`. See [application controls](../testing.md#application-precision-controls).
7. Apply [the bounded performance protocol](06-performance.md) once to the
   selected artifacts. Record per-case costs, limitations and unresolved
   observations in the existing preview record, including failed or
   incomparable cases. Never edit a tested tarball to insert its results.

The following existing checks contribute to the handoff. The full current
freeze inventory supplies the remaining required checks. Prose-only edits use
documentation checks.

```powershell
npm run package:check-platforms
npm run package:verify
npm run runtime:check
npm run api:check
npm run adapter:check
npm run typecheck:public
npm run compat:validate
npm run compat:check
npm run docs:claims
node scripts/check-doc-links.mjs
npm run test:package:native
npm run test:package:wasm
```

P4.1 closes as LOCAL HANDOFF READY when someone with the immutable archives
and documentation can install and reproduce both tasks without the source
checkout, with the chosen backend policy enforced and its failure behavior
tested. Publication, external acceptance and wider release qualification each
retain their own evidence requirements.

### Obtain external feedback from retained archives

After authorization, give testers the exact retained pair, matched example
files, installation instructions, expected outputs and bug-report fields. Public npm availability is optional
for this feedback stage. Capture the source/archive identities, actual
environment, backend, independent task, numerical results, memory observations
and actionable failures. Maintainer-run scenarios retain their own provenance.

Use the feedback to repair integration gaps and prepare a successor local
handoff with affected checks repeated. The existing alpha canary rules can be
met through retained candidate archives once that candidate exists. Local
Windows-preview feedback closes its own acceptance scope. Qualification of
the existing seven-target alpha still needs that alpha's complete evidence.

## P4.2 Specify a public preview route before changing release policy

**Local policy implemented. Public route remains design only.** Keep the
retained pair and matched examples together. The [December observations](../developer-preview.md#float32-application-workloads-2026-12-12)
cover both missing native and forced fallback. A public choice requires
its own policy and implementation before freezing its bytes. Neither route
is authorized for external delivery by this document.

Recheck these contracts at P4.1.

- In `examples/preview-consumer/analyze.mjs` and `run-worker.mjs` check
  the actual tier before numerical work even when no tier is requested.
  Exercise the [documented limits](../runtime-support.md#node-targeted-wasm).
- In `examples/batch-preprocessing/{worker,compute,client,soak}.mjs` check the
  executing worker's runtime, enforce the approved job and repetition limits,
  and return verifiable tier/flavor metadata. Keep generation and timeout
  behavior. A parent import alone cannot establish worker backend selection.
- Exercise missing native and forced fallback, omitted and mismatched expected
  tier, allowed small inputs and the first disallowed input in fresh installs.
  Fail clearly before the unsupported workload, with installation instructions
  and no fallback retry. Preserve separate controlled P3b diagnostic access.
- Update PRODUCT, runtime and example docs with the chosen boundary. A general
  loader or platform change needs the coordinated runtime policy and validator
  changes too. If the preview promises repeated large Wasm jobs, first pass
  [P3b](03-workers-and-lifetime.md#p3b2-test-only-the-justified-prototype)
  on the original ordinary workload. Small fallback passes cannot close it.

### Additional work only for a public route

Read and record the current enforced behavior.

| Owner | Existing responsibility to preserve |
| --- | --- |
| `scripts/package-contract.mjs` | Seven native targets and direct-publish guard |
| `scripts/release-policy.mjs` | Version/tag mapping and publication authority |
| `scripts/release-archives.mjs` | Complete archive-set validation |
| `scripts/candidate-record.mjs` | Exact candidate jobs, schema and expiry |
| `scripts/candidate-observations.mjs` | Required four observation reports |
| `.github/workflows/{release,publish-candidate}.yml` | Build/rehearsal versus protected promotion |
| `scripts/publish-release.mjs` | Exact staged immutable archives, authority and native-first/root-last order |
| `scripts/verify-published-release.mjs` | Actual post-publication installation verification |

This card has a decision-ready design. Complete the current plan's P4 decision
table before implementing a public route.

1. Intended audience and name of the explicitly experimental Windows preview.
2. Exact version/channel and who may publish it. Do not guess npm credentials,
   dist-tags or bootstrap authority. Record unresolved choices explicitly.
3. Supported OS/architecture/Node set, missing-native behavior and the chosen
   small-workload fallback scope. Enforce and test the selected boundary.
4. Required tests, source cleanliness, archive-set identity and expiry policy.
5. Separation from existing validated-alpha/beta criteria and validators.
6. Install/upgrade/uninstall/rollback instructions and expected failure states.
7. Exact local tests, any hosted jobs/cost, and the authorization boundary.

The existing alpha path owns all seven `PLATFORM_PACKAGES`. Its `release:pack`
command requires that complete set and exact release staging. Use the local
archive helper for the two-package handoff. A selected public preview route
needs an explicit policy name and validators for its stated scope.

If the decisions are made and implementation is authorized, change PRODUCT,
policy/validator/workflow owners together. Add negative tests proving a local
pair cannot satisfy full alpha, a full candidate cannot be mislabeled preview,
wrong channel/authority/target/identity fails closed, and missing-native behavior
matches the documented contract. Keep direct publication guards intact.

The relevant regression owners are exercised with the following command.

```powershell
node scripts/run-vitest.mjs tests/spec/package-contract.test.ts tests/spec/runtime-support.test.ts tests/spec/release-policy.test.ts tests/spec/release-archives.test.ts tests/spec/candidate-record.test.ts tests/spec/candidate-observations.test.ts tests/spec/release-workflow-policy.test.ts
```

P4.2 closes its implementation stage with a decided policy and tested route.
A complete decision table with unresolved choices remains design work.
Publication is a subsequent authorized operation with its own install checks.

## P6.1 Prepare one cost-reviewed wider-platform campaign

**Status 2026-11-15 — NOT STARTED / DEFERRED.** The prior local-freeze and
cost/scope authorization requirements govern the wider campaign.

Prerequisites include the ready local product, reviewed source freeze and the
decision to resume paid work under the existing cost boundary. Record actual
external feedback when available. The current validated-alpha scope also
requires closure of its advertised Wasm behavior or an explicit, implemented
and tested support-policy decision before claiming that scope ready.

1. Select exact targets from `package-contract.mjs` and describe any intended
   support-policy change. Inspect `.github/workflows/{ci,safety,release,
   publish-candidate}.yml`, including duplicate push-triggered work.
2. List job OS, matrix multiplicity, expected duration based on retained runs,
   paid-minute exposure, cancellation/fail-fast behavior and one total budget.
   If current pricing is needed, verify official provider prices at execution.
3. Compare P4.1 with the full current A3 inventory. Reuse only evidence
   satisfying the identical immutable SHA, toolchain, configuration, inputs,
   artifact, freshness and scope requirements. Complete missing rows. A new
   candidate SHA requires its own complete validation record.
4. Prepare the exact SHA/ref and non-publishing rehearsal request. Stop before
   push/dispatch unless explicitly authorized for that candidate/campaign.

P6.1 closes with one bounded executable campaign request.

## P6.2 Consume actual retained evidence and adoption

**Status 2026-11-15 — NOT EXECUTED / DEFERRED.** Completion requires the
authorized successful campaign, actual retained bytes and real external evidence.

After an authorized rehearsal succeeds, require every current
`CANDIDATE_REQUIRED_JOBS`, eight archives (root + seven native) and four
observations from the same run/attempt. Current observation IDs are
`comparison-fixed-1`, `comparison-inherited`, `native-wasm-fixed-1`,
`memory-native`. Re-read the policy when executing this step.

The following commands check the complete retained bundle.

```powershell
npm run test:package:native -- --release-directory release-packages
npm run test:package:wasm -- --release-directory release-packages
```

Preserve failures and fix their concrete owners. Promotion consumes the tested
archives without rebuilding. Post-publication install checks require actual
published bytes and separate authority. Validated-alpha/beta usage requirements
remain open until their real evidence exists. If policy is later changed, modify
both PRODUCT and enforced validators with an explicit justification.

P6.2 closes validated alpha only after the existing exact-bundle, canary,
publication, public-install and observation criteria pass. Beta additionally
requires the product's real adoption and soak evidence, accepted current
performance results and its remaining capability criteria. Record those
milestones against their own acceptance definitions in PRODUCT and ROADMAP.
