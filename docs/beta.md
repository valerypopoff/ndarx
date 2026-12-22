# First beta criteria

**0.1.0-beta.1 is an unpublished candidate.** Its intended prerelease tag
is `next`. The first release is for evaluation. Selecting a version,
building archives and passing a rehearsal grant no publication authority.
There is no public alpha requirement and no prior supported npm version.

The [qualified 1074a92 revision](development.md#release-progress) is the
reference for the unsigned beta. The older kit is `6909566`. Grouped
reductions, coordinate lists, additional integer inputs and the
[developer experience improvements](../plan.md#array-workflows-23-december)
in this working tree require fresh qualification before release.

## Supported scope

- Use the [supported root](api-reference.md) in Node.js 22, 24 or 26.
  ESM, CommonJS and strict TypeScript consumers use the same package.
  Seven native targets and their exact [runtime floors](runtime-support.md)
  cover macOS 15 Intel and Apple Silicon, Windows x64 and Linux x64 or
  ARM64 on glibc 2.36 or musl 1.2.6. Verify the backend with `showRuntime()`.
  Budget for an extra, inactive Linux package on [npm 10 lockfile
  restores](runtime-support.md#native-targets-and-floors).
- Float64 is the default. Use Float32 only for recorded roles, including
  typed exchange, selection, same-dtype arithmetic, statistics and dense
  matrix and vector multiplication in 1074a92 and the checkout. The frozen kit
  requires rank-2 Float32 pairs. Use Float64 for solvers, signal processing and
  mixed-scale calculations. Boolean masks, Int32 indices and byte image
  conversions have the [listed scopes](tier1-compatibility.json). The
  final v0.1 dtype ambitions do not extend the beta contract.
- Keep repeated large jobs on native. The Wasm fallback supports bounded
  inputs within the [application limits](runtime-support.md#node-targeted-wasm).
  Reject unexpected fallback at service startup. Use scoped computation
  and caller-owned outputs where documented. No unrestricted Wasm memory,
  browser, cross-backend bit identity or universal speed claim applies.
- Freeze the supported signatures, documented behavior and errors for this
  candidate. An incompatible beta change requires a new prerelease, a
  migration note and repeated qualification. `ndarx/experimental` remains
  unstable. Pin the exact version in applications.

## Acceptance before launch

1. Start from one clean commit. Require matching versions and build identities,
   public API and type checks, generated inventories and fixtures, Rust,
   native and Wasm suites, security audits and the existing safety and
   memory controls. Investigate any new correctness, ownership, recovery
   or repeatable performance regression. Record limitations and exceptions.
2. Build seven native archives and the root once. Retain the manifest
   SHA-256, all eight checksums, licenses, notices, SBOM and source commit.
   Pin the same digest for all 21 target and Node pairs. Replacing any
   archive starts a new qualification. A report from another commit,
   digest or runtime cannot fill a missing result.
3. Require clean exact and locked installs with normal selection and
   omitted optionals, README examples, all nine checkout recipes, all four
   application suites, held-out regression, upgrade, withdrawal, rollback,
   integrity failure, fallback, recovery and uninstall. Verify each
   installed tier and the exact runtime revision. The synthetic prior
   version exists only in a loopback fixture. Preserve any failed run.
   Require 33 CSV, 68 batch, 73 array and 5 finance tests on each tier.
   Only reports for frozen revision `6909566` use its original seven
   recipes and 67 array tests. The other three counts stay the same.
4. Two independent fresh sessions receive only their public task packets.
   Require a valid install from these archives, held-out numerical checks,
   unchanged inputs, failure recovery and agreement on a fresh replay.
   Record results separately from feedback by external developers.
5. Resolve every release-blocking defect. Check live documentation paths,
   prior temporary-session revocation, all eight names and owner access,
   and the proposed protected publication process. Obtain explicit
   release approval for this commit, digest, version and tag. The
   [development procedure](development.md#beta-rehearsal) stops before this step.

## Authority and monitoring

**Publication remains disabled.** The [offline rehearsal](development.md#beta-publication-recovery)
uses the exact P1 files. Its simulated approvals and registry records carry
no release authority. Leave the alpha tag, handoff and publisher unchanged.

Use a protected, version-specific approval with an independent review of
the exact manifest and current registry state. Keep ordinary CI read-only.
The historical alpha operator and candidate records cannot authorize beta.
Before any write, qualify the beta-specific first-package authority, provenance
and interruption recovery. Confirm verified ownership, 2FA and recovery access.
Use [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for
subsequent releases. Never substitute a long-lived write token.

### First publication and interruption rules

1. Confirm the earlier temporary npm session is revoked. Check the account
   and all eight names against fresh registry reads. A new launch requires
   eight available names. Treat access errors, timeouts, name collisions
   and ambiguous responses as stops. Preserve the reviewed registry snapshot.
2. Before enabling a live path, require a protected review bound to the
   owner, source, eight digests, P1 evidence, version, tag, run and attempt.
   Require a fresh single-use challenge with a maximum 20-minute lifetime.
   Verify the active run, approval and current state again after confirmation
   and before each write. Record intent durably, excluding credentials.
3. Follow the platform order in the retained manifest, then the root.
   After each action, independently read back the owner, version, exact
   tags, integrity and downloaded bytes. Require valid registry signatures
   and verified provenance for the approved source, workflow and artifact.
   Record confirmation only after verification. Recheck all seven before
   the root and all eight after it. Never overwrite a version.
4. On interruption, end the session, verify logout or revoke it, preserve
   receipts and stop writes. Reconcile all names against the last confirmed
   prefix and the one pending intent. A matching committed upload needs
   only a receipt. Any mismatch, gap, unverified provenance, premature
   root or withdrawn package blocks recovery.
5. A missing version after a timeout may still appear. Require independent
   confirmation of non-commit before a fresh upload decision. A missing
   tag may be an intentional withdrawal. Require evidence of interrupted
   tagging and a separate approval to restore only `next`. Never infer
   permission to retry from an absent version or tag. Any further write
   requires a new protected review against the reconciled state.

### After publication

For a separately approved launch, verify all seven matching platform
versions and integrities before exposing the root. Keep `latest` untouched.
Stop on uncertain results and reconcile remote bytes before resuming.
Verify public installs, signatures, provenance, tag and build identity
immediately on all targets. Record daily independent registry and application
checks for seven days. Stop promotion on corruption, silent wrong answers,
crashes, data loss, unavailable installs or a sustained memory regression.
Require 30 clean days, supported upgrades between real releases and the
[stable exit criteria](../PRODUCT.md#release-candidate-and-stable-exit-criteria)
before considering stability. Local testing contributes zero public days.

## Rollback and recovery

- Save `package.json`, `package-lock.json` and the known-good application
  build together before upgrading. Use `npm install --save-exact ndarx@0.1.0-beta.1`
  after launch. Compare version, backend and reference outputs before rollout.
- To roll back, restore both prior manifests and run
  [`npm ci`](https://docs.npmjs.com/cli/v11/commands/npm-ci/) with the original
  install flags. If this was the first installation, redeploy the prior app
  without ndarx. `npm uninstall ndarx` removes the direct dependency.
  Do not install the synthetic predecessor.
- If native is missing, stop large jobs, verify the host and libc and run
  `npm ci --include=optional` with the verified lock. If integrity fails,
  isolate the download, compare trusted digests and use a fresh cache only
  after reconciliation. Never disable verification.
- For maintainers, freeze rollout, preserve evidence and inspect every name.
  A separately authorized incident response may remove the root `next` tag
  first, then the platform tags, and deprecate affected versions. Removing a
  [dist-tag](https://docs.npmjs.com/cli/v11/commands/npm-dist-tag/) does not
  repair pinned installs. Qualify a fresh forward fix before retargeting.
  Never overwrite an existing version or promote the test fixture.
