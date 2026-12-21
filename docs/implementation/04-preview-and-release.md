# P4 and P6 local handoff and deliberate distribution

Read [the common guide](README.md). This guide covers a reproducible local
package, optional field reports and the existing wider release route. The user's
current authorization governs execution. Preserve the prior cost and approval
boundaries for paid hosted work and publication.

The retained 2026-10-26 history includes F's full ordinary baseline and G's
additive Float32 root/Windows archives with installed native and root-only
fallback consumers on Node22/24. Both application suites run installed. G also
has the Float32 interop smoke and eight ordinary export controls in its own
receipt. The [H controls](../developer-preview.md#p52-float32-numerical-pipeline)
preceded [the qualified Windows handoff](../developer-preview.md#windows-qualification-6f8c108).
Keep its [worker limits](../runtime-support.md#node-targeted-wasm) for both modes.
P4.2 retains the kit for optional local use. Public alpha uses separate
full-matrix qualification on the existing protected channel.

Repeat the P4.0 checks at each source freeze. Local acceptance transfers
only when the required source, artifacts, controls and environment match.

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

**LOCAL HANDOFF READY at `6f8c108`.** See the [integrated results](../developer-preview.md#windows-qualification-6f8c108).
Keep these steps for a successor. Only the verified archive pair and its
matched consumer closure carry this local qualification. Speed is unknown.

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
tested. Publication, optional feedback and wider release qualification each
retain their own evidence requirements.

### Obtain external feedback from retained archives

This procedure is optional. Skip it when no outside users are available.
It has no role in A5 acceptance. The [tester instructions](../../scripts/preview-feedback/README.md) and
[feedback form](../../scripts/preview-feedback/FEEDBACK.md) accompany the
verified inner ZIP. These files and the runner are separate from the frozen
npm packages. Use the [recorded kit](../developer-preview.md#windows-feedback-kit-6f8c108)
for this revision. Keep the exact bytes, including the consumer lock.

1. Obtain authorization for the named recipients and a private return
   channel. Send the checked runner and its digest first. Have the tester
   run `node run.mjs preflight` without the ZIP. Check the Windows edition,
   architecture, CPU features, Node major and npm version. A feature check
   alone cannot prove compatibility. Record unsupported hosts separately.
2. Give eligible testers the verified kit and its digest via an agreed
   independent channel. A populated cache or registry access for the
   three pinned transitive dependencies is required. Mention that online
   npm can query metadata for other platform packages even when they are
   omitted. No source build, public npm release or policy change is involved.
3. Ask for the reviewed report and the tester's own application observations.
   Match the runner hash, revision, ZIP, manifest and tarballs against the
   retained records. Review actual tier, workload, independent reference,
   error, repeat behavior, time, sampled RSS and usability. Preserve failed
   stages even if the source could not be verified. A local JSON report is
   self-reported evidence. It cannot prove who executed the task.
4. Triage wrong results, crashes and supported install failures first.
   Request a small synthetic reproduction using the
   [bug-report fields](../../.github/ISSUE_TEMPLATE/bug-report.yml).
   Record the disposition and retest repairs against a successor. Keep the
   original observations. Apply the [A5 protocol](08-application-acceptance.md)
   separately to any release candidate.

#### Assemble and rehearse the kit

Run the portable tests with `node --test scripts/preview-feedback/run.test.mjs`.
The following PowerShell procedure assembles a new kit from already reviewed
inputs. It refuses to replace retained output. Change the output path for
a rehearsal. ZIP metadata and line endings can change the outer digest.
A new inner revision also needs updated pins, the matching lock from a
verified installation with relative `../archives/` paths, and fresh checks.

```powershell
$ErrorActionPreference='Stop'
$zip='target/p41-repair/ndarx-win32-x64-6f8c108.zip'
if ((Get-FileHash -LiteralPath $zip).Hash -ne 'e6296bdd1ca678bcbde7a078b28bbba4eb1cd269f65a19840a0f627fbc4bb428') { throw 'Wrong preview' }
$kit='target/p42/ndarx-feedback-win32-x64-6f8c108.zip'
$files=@($zip,'scripts/preview-feedback/README.md','scripts/preview-feedback/FEEDBACK.md',
  'scripts/preview-feedback/run.mjs','scripts/preview-feedback/consumer-lock.json')
if ((Test-Path $kit) -or (Test-Path "$kit.sha256")) { throw 'Use a fresh output path' }
New-Item -ItemType Directory -Force -Path (Split-Path $kit) | Out-Null
Compress-Archive -LiteralPath $files -DestinationPath $kit
$hash=(Get-FileHash -LiteralPath $kit).Hash.ToLowerInvariant()
"$hash  $(Split-Path $kit -Leaf)" | Out-File -FilePath "$kit.sha256" -Encoding ascii -NoClobber
Get-Content "$kit.sha256"
```

Extract the outer ZIP into a fresh short path outside the checkout. Check the
five members against their originals. In the extracted directory, run
`node run.mjs preflight` and `node run.mjs run trial22 --offline --soak`.
Repeat on Node 24 with `trial24` and a populated cache. Verify the contents
of both reports before recording the exercise. Keep private error logs local.
An ordinary tester may omit the heavy schedules.

## P4.2 Select the experimental npm route

**Decision, 2026-12-13.** Keep the local Windows handoff and use the existing
full-matrix protected alpha channel for public experimentation. The first
planned public version is `0.1.0-alpha.1` on `next`. No Windows-only npm
publisher, new package name or alternate channel is needed. Keep the
[worker checks](../developer-preview.md#float32-application-workloads-2026-12-12).
A policy decision does not authorize a publication.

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

### Ownership and release checks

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

The full alpha requires the complete set of seven `PLATFORM_PACKAGES`,
the root and exact release staging. Keep direct publication guards intact.
Use the [release procedure](../releasing.md) for channel, expiry, bootstrap,
OIDC, upgrade, rollback and post-publication proof. A Windows pair must
continue to fail candidate validation. Before an authorized campaign,
confirm the approved Wasm contract in PRODUCT, loader behavior and tests.
Retain wrong-channel, wrong-authority, wrong-target and identity rejection.

```powershell
node scripts/run-vitest.mjs tests/spec/package-contract.test.ts tests/spec/runtime-support.test.ts tests/spec/release-policy.test.ts tests/spec/release-archives.test.ts tests/spec/candidate-record.test.ts tests/spec/candidate-observations.test.ts tests/spec/release-workflow-policy.test.ts
```

## P4.3–4.5 Prepare application checks and promotion enforcement

Follow [08 Application acceptance](08-application-acceptance.md). The [local matrix](../testing.md#installed-application-matrix)
passed T/B/F using the pinned pair and supplemental financial files.
Keep the three original suites and 18 matched files for replay. A successor
must include the [full development suite](../development.md#installed-application-coverage). Repeat both
[blind tasks](../testing.md#blind-integration-evaluations) on the actual bundle.
Use the [A5 collection and promotion checks](../application-evidence.md). A4 still
produces an immutable schema-2 record. Only after A4 can the operator bind
the verified A5 digest to this specific promotion. Run the policy tests
above and add negative and positive cases for that binding.

## P6.1 Prepare one cost-reviewed wider-platform campaign

**2026-12-14.** The [A3 freeze](../alpha-candidate-evidence.md#a3-successor-483a86d)
at `483a86d` passed locally with a documented retry.
[Release #17](../alpha-candidate-evidence.md#a4-run-49222420026)
passed the native Linux ARM64 installations and all three macOS ARM64
Node 24 [memory cases](../testing.md#native-memory-controls) in both profiles.
[Release #19](../alpha-candidate-evidence.md#a4-run-49289608828) exceeded the
768 MiB limit on batch three in the debug serial-marking case. The
[successor at `c1c239d`](../alpha-candidate-evidence.md#a3-successor-c1c239d)
passed clean local A3. Verify all four memory controls in both macOS ARM64
Node 24 profiles, retaining the peak and growth limits.
Verify the separate Cargo setup and offline inventory test on hosted runners.
Retain both Release #11 repairs and the
[fixture](../testing.md#float32-fixture-reproducibility),
[worker](../testing.md#native-worker-teardown) and
[Docker source checks](../releasing.md#linux-release-builds). The
[campaign review](../qualification-campaign.md) covers all seven native
targets and the bounded Wasm policy. Large repeated workloads require
native. Verify the branch, spend, retention and fresh authorization for one
complete rehearsal before starting A4. Repeat preparation for
any change to the frozen source.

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

## P6.2 Verify A5, promote and monitor

**Open.** Use the [application matrix](08-application-acceptance.md#p45-verify-the-evidence-before-promotion)
on one authorized successful A4 campaign. No external adoption is required.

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
published bytes and separate authority. Before promotion verify A5 on
the same unexpired bundle, including both blind tasks. Confirm digest
binding and issue disposition before approval and before the registry write.

Validated alpha also requires protected publication, public-install checks,
bootstrap cleanup and [seven monitored days](08-application-acceptance.md#a6-and-m7-observe-real-releases).
Beta needs three validated alphas, the six-application matrix and 30 clean
monitored days plus the [remaining contract](../../PRODUCT.md#beta-exit-criteria).
Optional outside feedback cannot replace any of these checks.
