# Packaging and releasing

**Beta preparation, 21 December 2026.** See [the release criteria](beta.md)
and [read-only rehearsal](development.md#beta-rehearsal) for `0.1.0-beta.1`.
The alpha procedures below are historical. They cannot publish the beta.
Use local build, pack and consumer checks for [product development](../plan.md#execution-queue).
The distribution procedures below remain for reference. Previous approvals
do not authorize any new dispatch or registry write.

This is the canonical distribution procedure for ndarx. Product readiness is governed by [`PRODUCT.md`](../PRODUCT.md) and the release gates in [`ROADMAP.md`](../ROADMAP.md). A working package assembly does not override those gates.

Schema-2 candidate records bind the required retained alpha observations.
The [lifecycle design](alpha-candidate-lifecycle-plan.md) separates
`alpha.1` bootstrap from later `alpha.N` OIDC authority. Hosted rehearsal,
A5 evaluation and publication approvals are independent.

### macOS ARM64 runner allocation

The reusable CI job `js-test-macos-arm64` runs Node 22, 26 then 24 on one
standard `macos-15` runner. Pushes and pull requests stop after the debug
checks. Only the manual rehearsal passes the validated `release_revision`.
After all three debug checks succeed, the [ARM64 build](../.github/scripts/build-macos-arm64.sh)
uses Node 24, pinned Rust, a new detached worktree, a fresh target directory
and locked dependencies. It checks the dispatch mode, SHA, runtime, clean
source and embedded binding identity. The upload contains only
`ndarx.darwin-arm64.node` under the existing run and attempt name.

Keep explicit failure exits on the event, revision and output checks.
Bash 3.2 can continue past a false standalone `[[ ... ]]` with `set -e`.
Run the ARM64 build harness in `tests/spec/runtime-support.test.ts` with
`/bin/bash` at both 3.2 and 5.x. It simulates the toolchain and verifies
that invalid requests stop before setup and missing, empty and symlinked outputs never load.
Hosted verification still requires the real binding on macOS.

This intermediate can exist while other CI and safety checks are pending.
Assembly requires successful quality, safety, the six remaining native
builds and Wasm. A missing binding fails assembly. Never reuse intermediate
artifacts across attempts. After assembly, the required
`test-native-macos-arm64` job downloads the binding, Wasm output and release
archives for that attempt. It runs all three majors on a separate ARM64 runner.
Intel and publication jobs remain independent.

Each setup selects the requested Node version. The [per-version script](../.github/scripts/test-macos-arm64.sh)
checks Node, platform, architecture and revision, then uses a fresh detached
worktree and `npm ci`. The release checks copy the inputs into each worktree,
fetch locked license sources and run the native suite offline. Inspect all three
validation steps and each native memory control at the original strict
768 MiB RSS and 128 MiB growth limits. Application limits also stay unchanged.
A failed leg leaves the job failed. Later legs still run after successful
shared setup. Cancellation stops the remaining legs. A failed Node setup cannot
fall back to the previous executable.

The candidate record requires the ARM64 release job alongside the remaining
native matrix. Records missing this result cannot pass the current verifier.
Run `npm run runtime:check` and the runtime-support, release-workflow-policy
and candidate-record tests after changing either workflow.

### Application acceptance before publication

**Historical alpha protocol.** [Release #31](alpha-candidate-evidence.md#a4-run-49745626665)
tested the next-only recovery fix. [Release #32](development.md#candidate-status)
did not complete publication. The local [assisted operator](assisted-bootstrap.md)
includes the Windows login repair. Neither the old evidence nor local tests
authorize a new release.

The archived protocol targeted `0.1.0-alpha.1` on `next`.
The local Windows ZIP stays outside the publishing path. No recruitment,
external application quota or adoption is required. Follow the
[checklist](alpha-release-checklist.md#a5-application-and-developer-experience-evidence).

**Promotion requires approved application evidence.** Follow the
[A5 runbook](application-evidence.md). Keep A4's schema-2 record and
four observations immutable. The repository variable `NDARX_APPROVED_A5_BLOB`
selects the reviewed report independently of the dispatch. The required
`application_sha256` input pins its bytes. The verifier binds them to the
source, version, tag, run, attempt, manifest and observations. Verification
runs before protected approval and before publication, including recovery.
Reject missing, stale, forged, partial or mismatched evidence. A dashboard
status or issue link alone is insufficient. Retain approval and failure logs.
In the publisher, a missing A5 approval stops even a bootstrap request before
opening the staging directory. With the approved blob loaded, A4 validation
checks the retained manifest and archives before observation and A5 replay.
All these checks precede registry access.
After publication run the [monitored checks](implementation/08-application-acceptance.md#a6-and-m7-observe-real-releases)
before recording validation.

## Artifact contract

ndarx uses one unscoped naming convention derived from the root package name:

| Runtime target | npm package | Native file |
|---|---|---|
| macOS arm64 | `ndarx-darwin-arm64` | `ndarx.darwin-arm64.node` |
| macOS x64 | `ndarx-darwin-x64` | `ndarx.darwin-x64.node` |
| Linux arm64 glibc | `ndarx-linux-arm64-gnu` | `ndarx.linux-arm64-gnu.node` |
| Linux arm64 musl | `ndarx-linux-arm64-musl` | `ndarx.linux-arm64-musl.node` |
| Linux x64 glibc | `ndarx-linux-x64-gnu` | `ndarx.linux-x64-gnu.node` |
| Linux x64 musl | `ndarx-linux-x64-musl` | `ndarx.linux-x64-musl.node` |
| Windows x64 MSVC | `ndarx-win32-x64-msvc` | `ndarx.win32-x64-msvc.node` |

[`scripts/package-contract.mjs`](../scripts/package-contract.mjs) is the owning target list. It feeds manifest synchronization, loader generation, native assembly, platform verification, and publication order. Do not add a target independently in `package.json`, the loader, or a workflow matrix.

The root `ndarx` tarball contains only:

- `package.json`, `README.md`, and `LICENSE`;
- the generated native loader `index.js`;
- compiled CommonJS runtime and declarations for both `ndarx` and
  `ndarx/experimental` under `dist/`; and
- the Node.js Wasm fallback under `wasm-dist/`.

It must not contain native `.node` files, `js/*.ts`, tests, benchmarks, or stale compiler output. Each independently downloadable platform package contains exactly its one native binary, manifest, project license, the reviewed third-party notice bundle, and the release SPDX SBOM. The full legal bundle is deliberately duplicated because the compiled native archive contains statically linked Rust dependencies and must remain compliant when fetched without the root package. Retained-archive validation compares the archived license, notices and SBOM digest/size to the root archive, even if each archive's own manifest hash is valid. Platform packages are optional dependencies of the same exact version as the root package.

The scalar Wasm module is mandatory. SIMD and relaxed-SIMD pairs may also ship; the runtime probes relaxed-SIMD, SIMD, then scalar. Wasm is a Node.js fallback, not a browser artifact. The scalar build clears every generated flavor before building through a temporary directory; optional flavor builds replace only their own completed file set. A failed or scalar-only build therefore cannot retain stale SIMD artifacts for packaging.

## Reproducible tools and versions

Release CI uses:

- Rust <!-- ndarx-claim: rust-toolchain-version -->`1.95.0`<!-- /ndarx-claim --> from `rust-toolchain.toml` for native and Wasm builds;
- `Cargo.lock` with every Cargo command using `--locked`;
- Node.js 24 for every JavaScript-based build, assembly, and publication stage;
- the supported Node.js consumer matrix of 22, 24 and 26; and
- `wasm-pack` `0.13.1` for release Wasm artifacts.

Linux build toolchains and target-runtime containers in the release workflow retain readable tags but are pinned by immutable registry digest. The Linux native-build containers invoke pinned Cargo directly and rename the resulting `cdylib`; they do not run the images' bundled Node/npm, so an older embedded Node binary cannot silently become release tooling below the supported floor. Host-side native builds and every other JavaScript-based release stage use Node 24. Every release action, including the Rust toolchain selector, is pinned to a reviewed commit SHA. Refresh a digest or action SHA only as an explicit dependency update: inspect the candidate, review its architecture/toolchain or action changes, replace every matching reference, and rerun the complete release workflow. A moving tag alone is not a reproducible release input.

Before creating a tag, update the version in all of these files:

- root `package.json`;
- root `Cargo.toml`;
- `crates/core/Cargo.toml`; and
- `crates/wasm/Cargo.toml`.

Then synchronize generated manifest fields and the npm lockfile:

```bash
npm run package:sync-platforms
npm install --package-lock-only --ignore-scripts
npm run package:check-platforms
node scripts/check-release-tag.mjs v<version>
```

The check rejects any disagreement among root npm, Cargo, platform-package versions, and the root lockfile's exact seven optional platform-package versions. The release workflow also requires the git tag to be exactly `v<package version>`.

Tag validation also fails unless `CHANGELOG.md` has a dated `## [<version>] - YYYY-MM-DD` section with a `### Known limitations` subsection linking to [`alpha-limitations.md`](alpha-limitations.md). The limitations page must retain its dtype and runtime sections. `Unreleased` notes alone are never tag approval.

## Local package verification

The root tarball and Node.js Wasm fallback can be verified without native artifacts for every platform:

```bash
npm ci
npm run package:loader
npm run build:wasm
npm run build:ts
npm run package:verify
npm run test:package:wasm
```

The smoke test packs the real root package and installs that tarball into an empty temporary project with optional native dependencies omitted. It first loads the packaged raw `index.js` by absolute path and checks that the missing current-platform package produces the exact actionable native-loader error while preserving its cause. It then loads the public `ndarx` entry point in separate processes and verifies both natural native-to-Wasm fallback and explicit `NDARX_FORCE_WASM=1` fallback through CommonJS numerical execution. The same installed tarball must also support an ESM named import and numerical execution. Finally, an `.mts` consumer imports ndarx values and a public type and is compiled with the checkout's lockfile-installed TypeScript CLI under strict checking without `skipLibCheck`; TypeScript is not installed as a consumer dependency and no package is fetched for that declaration check. ndarx ships `@types/node` because its public declarations expose Node streams, `Buffer`, and the `NodeJS` namespace. No runtime or declaration import resolves back to the checkout.

For a full release assembly, place all seven exactly named `.node` files anywhere beneath one artifact directory, then run:

```bash
npm run package:assemble-native -- <artifact-directory>
npm run package:loader
npm run build:ts
npm run package:verify:release
npm run release:pack -- release-packages
npm run test:package:wasm -- --release-directory release-packages
```

Assembly rejects missing, duplicate, empty, and unexpected native files. It generates the reviewed supply-chain metadata, copies each binary only into its matching `npm/<target>/` directory, and copies the same notice/SBOM pair into every platform package; it never copies native binaries into the root package. `release:pack` regenerates that metadata and refreshes the platform copies immediately before archive creation so stale legal material cannot survive an assembly rerun. Full verification inspects the dry-run file list for the root and all seven platform packages.

`release:pack` is the only release archive-creation step. It first verifies that `dist/release-metadata/build-identity.json` is valid, names a clean full source revision, and matches each stable, experimental, and combined emitted-JavaScript closure. It also requires the current physical Git checkout to be clean at that same revision; a valid but stale `dist/` cannot authorize packing changed source. Links or redirection are rejected before cleanup. After generating legal metadata, it takes a root `npm pack --dry-run` inventory and snapshots the bytes of every selected root file, plus the exact contracted files of all seven platform packages. Missing binaries or invalid source paths therefore fail before the previous staging directory is replaced. It runs one real `npm pack` for each platform package and then the root; before sealing the manifest, it compares every archived root and platform file's digest/size with its pre-pack snapshot, then rechecks the emitted closure and physical checkout. A concurrent rebuild of ignored outputs, declaration drift, Wasm replacement, platform-binary replacement or transient root-loader/legal edit must not silently become a release archive. It rejects a missing or extra platform entry, a root native binary, leaked TypeScript source, missing root runtime files, and a missing build-identity sidecar. It writes `release-packages/manifest.json`, which records the name, version, filename, and SHA-256 digest of the root archive and all seven platform archives, then reloads the complete archive tree through the downstream verifier before reporting success. Every later consumer requires the staging directory to contain exactly that manifest and those eight declared regular files; extra archives, directories, and links are rejected. Archive validation compares each archived `package.json` with its checkout manifest exactly, rejects `preinstall`, `install`, and `postinstall` hooks, rejects a regular-file path that is also used as a descendant's parent directory, and treats local tar extensions as one-entry state: stacked, interrupted, or dangling PAX/GNU headers fail closed. Keep that directory intact: subsequent smokes, retained-package benchmarks, and publication consume it and never repack the source directories.

Retained archive validation uses `scripts/bounded-evidence-file.mjs`: one bounded
regular-file descriptor snapshot, no linked ancestors or unfinished-attempt markers,
and file identity/size/timestamp checks across the read. Compressed and unpacked
archives are each limited to 512 MiB. Checkout and archived package manifests and
the release manifest are limited to 1 MiB; archived build identity remains limited
to 64 KiB. JSON must be strict UTF-8 without a BOM. The compressed archive digest
and tar inspection consume the same buffer. `loadReleaseArchives` returns the
release manifest digest and root build identity from those exact validated
snapshots; downstream candidate/benchmark code must not reopen paths to derive
replacement provenance. These are read-time guarantees, not a freeze on files
later reopened by npm. Preserve immutable staging and final input revalidation.

The pack also generates a deterministic SPDX 2.3 inventory and
`THIRD_PARTY_NOTICES.md`. Unknown license expressions, missing reviewed license
choices, and missing license/NOTICE text fail closed. The notice bundle records
the selected branch of every `OR` expression, preserves conjunctive licenses,
includes package license/NOTICE/copyright files, and deduplicates identical
texts by SHA-256. When an MIT package archive omits its license file, the
generator emits the standard MIT terms with package-metadata author/contributor
attribution. The Cargo inventory traverses only resolved non-development edges
from workspace members, so test-only crates are not described as shipped code.
The SPDX creation timestamp is read from the same physical checkout's HEAD
commit, with inherited `GIT_*` overrides removed; an unrelated shell-selected
repository cannot stamp the retained SBOM.
In the SBOM, `licenseDeclared` preserves the upstream expression and
`licenseConcluded` records the reviewed branch (plus every conjunctive
obligation); package-specific conclusions remain explicit where packages with
the same expression bundle different choices. Review both files in
`dist/release-metadata/`, in the retained
root archive, and in each retained native archive; the release manifest binds
all copies through the eight archive hashes.

On a host with a matching root-local native artifact, also verify the exact root-plus-platform tarball installation path:

```bash
npm run test:package:native -- --release-directory release-packages
```

This validates every checksum in the retained manifest, reopens every `.tgz`, checks its internal file inventory and `package.json` identity/selectors/guard, selects the current host's platform archive, and installs that archive plus the retained root archive into an empty consumer with optional dependency resolution disabled. Archive filenames must also be unique. The retained archives are outside the temporary consumer and are not modified or deleted. The installed package must execute a numerical operation through the native tier from both CommonJS and an ESM named import. Its declarations are also compiled strictly from an `.mts` consumer with the checkout's lockfile-installed TypeScript CLI, without adding TypeScript to the consumer or suppressing declaration errors.

For performance evidence, use `npm run bench:retained -- --release-directory release-packages --suite comparison`, `--suite wasm`, or `--suite memory` as appropriate. The runner validates the same immutable archive set before npm runs and gives every report an installed package root plus one in-package root/platform archive-digest record. Each report applies the same fail-closed source/artifact eligibility policy; a checkout report or a plain installed directory cannot substitute for this release-decision prerequisite.

Without `--release-directory`, the Wasm and native smoke commands still create temporary local tarballs for fast development checks. That mode is not release evidence. The release workflow and final local release review must always pass `--release-directory release-packages` so the exact retained bytes are exercised.

## Temporary-registry and containment rehearsal

With all eight retained archives present and Docker running, execute:

```bash
npm run registry:rehearse -- --release-directory release-packages
```

The command validates every retained archive, starts digest-pinned Verdaccio 6.8.0 on a random loopback port, and creates one ephemeral publisher identity. Package reads remain public, but publish and metadata mutation require that identity. The rehearsal verifies this boundary with an anonymous dist-tag mutation that must be rejected, then uses a separate tokenless npm configuration for every metadata read and consumer install.

Before publishing the retained candidate, the command seeds lightweight synthetic baseline versions for all eight package names under `latest`. It then publishes the retained platform archives first and root last under `next`, installs `ndarx@next` anonymously on the real host, runs the compact alpha workflow and diagnostics, and performs metadata-only root installs with explicit npm `os`, `cpu`, and `libc` overrides for all seven retained selector tuples. Every install must contain the requested root version and exactly one matching platform version.

The same ephemeral registry rehearses recovery without altering retained archives. It removes the retained root's `next` tag first, removes all platform `next` tags, deprecates all eight retained versions, publishes synthetic forward-fix versions platform-first and root-last under a holding tag, then retargets `next` to the forward fix and removes the holding tag. Every state read is anonymous, and every step asserts that `latest` still points to the original baseline. Registry requests, child commands, log collection, and cleanup are bounded; Docker removal is checked before the temporary directory is deleted. Release CI runs this drill separately on Node 22, 24 and 26 with a 30-minute job limit. This proves command shape and ordering without mutating npm; it does not replace a protected-environment review or a real post-publication check.

## Linux release builds

Run the packed and public-install checks on machines matching the
container architecture. Both workflows select `ubuntu-24.04` for x64
and [`ubuntu-24.04-arm` for ARM64](https://docs.github.com/en/actions/reference/runners/github-hosted-runners#standard-github-hosted-runners-for-public-repositories).
Reject a runner mismatch before starting Docker. Preserve the pinned
Debian and Alpine images, all three Node majors and all twelve runtime rows.
If a runner is unavailable, keep the gate open. Emulated runs are diagnostic.

Use the last phase marker and the shell exit status to distinguish a
runtime check that printed success before crashing from a failed install
or native test. Markers go to stderr so the public verification report
contains only JSON. The packed test also marks the clean consumer install
and the first native load. Preserve the entire failed log.

The four Linux targets share one `build-native` step in `release.yml`.
Use the digest-pinned matrix image and stream the quoted script to
`docker run --rm -i` on standard input. The runner owns the checkout.
The container trusts only the mount at `/build`. Keep checkout credentials
out of the container and leave the Docker socket on the runner.

Before installing Rust, compare HEAD with `GITHUB_SHA` and capture the
full porcelain status, including untracked files. Both Git commands
must succeed. Refuse mismatches and print the changed paths. A wrapper
that creates even one untracked script in the mounted checkout invalidates
the [source check](alpha-candidate-evidence.md#a4-run-49113249557).
Keep temporary files outside the checkout. Never ignore, delete or stage
unexpected files to satisfy the gate.

Use the requested Rust toolchain and locked Cargo graph. Preserve the
arm64 musl cross-linker and verify the binding filename against the
requested architecture and ABI. The Linux build produces a native
addon only. The later package and runtime jobs verify installed identity
and behavior on each supported Node version.

## CI release sequence

The native and packed Wasm jobs download compiled bindings. They still
need Rust sources for the deterministic SPDX and notice test. Run
`cargo --version` in the checkout to activate the pinned toolchain, then
`cargo fetch --locked` without a target filter so licenses for every
platform are available. These separate, required steps expose cold setup
timings in the job log. Set `CARGO_NET_OFFLINE=true` only for the full
JavaScript suite. Each generation still resolves locked metadata and
reads licenses independently within the same 30-second test. A missing
source must fail the job. Do not reuse an SBOM from assembly.

Release evidence is deliberately split into two workflows. The dispatch-only
producer, `.github/workflows/release.yml`, cannot publish. The separately
dispatched promotion authority, `.github/workflows/publish-candidate.yml`, can
only consume the exact candidate artifact produced by a prior rehearsal.

1. `release.yml` validates synchronized versions and runs the complete quality,
   safety, build, archive, and retained-package rehearsal matrix;
2. require the complete main-CI and safety workflows before assembly;
3. build seven native artifacts with Rust 1.95.0 and locked dependencies, including the ARM64 macOS binding produced by the reusable CI job, and build scalar, SIMD, and relaxed-SIMD Node.js Wasm artifacts;
4. download those build artifacts into one assembly job, verify the source layouts, generate the license allowlist report, SPDX SBOM, and notices, create the eight release archives once, write their checksum manifest, and upload the entire retained staging directory as one CI artifact;
5. run the full native JS suite and retained native workflow on Node 22, 24 and 26 across Linux x64 glibc, Windows x64 MSVC, macOS x64, and macOS arm64; the installed native smoke checks its binding build identity against the retained root sidecar;
6. measure and assert the exact runtime target, distro identity, and libc family, plus dot-segment version prefixes, then run retained native smokes for all three Node majors in digest-pinned Debian 12/glibc 2.36 and Alpine 3.24/musl 1.2.6 containers on Linux x64 and arm64;
7. install the retained root archive on Node 22, 24 and 26, run the complete forced-Wasm suite, then execute the compact alpha workflow through every shipped relaxed-SIMD, SIMD, and scalar flavor, checking each loaded binding's build identity against the retained root sidecar;
8. on Node 22, 24 and 26, publish the eight retained archives to authenticated digest-pinned Verdaccio, prove anonymous `ndarx@next` installs select each declared optional native package, run current-host diagnostics, and rehearse root-first withdrawal, deprecation, a synthetic forward fix, and `next` retargeting without moving a seeded `latest`;
9. `candidate-observations` downloads only the current attempt's retained archives and seals the fixed `alpha-observations-v1` profile: full canonical NumPy comparisons at fixed and inherited thread policies, four native/Wasm pairs, and the native alpha memory report. After every prerequisite succeeds, `release.yml` creates a `candidate-evidence-<run-id>-<run-attempt>` artifact containing the unchanged eight-archive tree, `observations/`, and `candidate-record.json`, all retained for 30 days. Schema-2 record binds the repository, full SHA, workflow run ID/attempt, reviewed toolchain inputs, required success results, manifest digest, every archive identity, root archive JavaScript build identity, and observation-manifest digest. The attempt-qualified name prevents a retry from selecting an older artifact with the same display name;
10. `publish-candidate.yml` validates the prior run ID, attempt, tag and both manifest and application digests. It derives the SHA from the checked-out tag, checks GitHub's run metadata for a successful manual `release.yml` rehearsal and revalidates the attempt-qualified artifact. It replays the approved A5 report before the protected environment and again after approval.
11. only then does the [assisted maintainer](assisted-bootstrap.md) for alpha.1 or the protected OIDC job for later alphas publish those exact `.tgz` paths in platform-contract order with the root archive last. The workflow runs public registry verification and attaches the retained archives, manifest, checksums, notices, and SBOM to a GitHub prerelease that is never `latest`. The prerelease job rechecks the currently resolved tag against the retained record immediately before it creates that external release.

The macOS matrix deliberately uses `macos-15-intel` for
`x86_64-apple-darwin` and `macos-15` for `aarch64-apple-darwin`. Do not restore
the retired `macos-13` label or the deprecating `macos-14` arm64 image; when
GitHub changes hosted-runner labels, update both the build and packed-native
test matrices together.

The [campaign procedure](qualification-campaign.md) requires the reviewed
40-character A3 commit in the `source_revision` input. Validation stops
before the matrix if the dispatched ref resolved to another SHA.
The rehearsal accepts only its explicit `rehearsal` dispatch mode and has no
publication environment, npm credentials, public-registry verification, or
GitHub-release step. Promotion accepts no current-run archive, rebuild, pack,
or source-artifact fallback. A reproducible rebuild is still a different
candidate and must start a new rehearsal; it cannot replace the retained bytes
named by an existing record. A rehearsal cannot prove public delivery of <!-- ndarx-claim: planned-release-version -->`0.1.0-beta.1`<!-- /ndarx-claim -->.

Every direct-host native job calls `scripts/assert-runtime-environment.mjs` with the package target before exercising an archive. Linux container jobs also name a structured floor from `scripts/package-contract.mjs`; the assertion reads `/etc/os-release` (falling back to `/usr/lib/os-release`), glibc from Node's runtime report, and musl from `ldd --version`. Target, distro ID, and libc family match exactly. Version claims use dot-segment prefixes, so `12.1` satisfies Debian `12`, while `120` and Debian `13` do not; the same boundary rule applies to glibc `2.36` and musl `1.2.6`. An empty or target-inconsistent matrix floor fails before package installation. The assertion is repeated in post-publication host and Linux jobs so labels cannot drift between retained-archive and registry evidence.

The release, reusable main-CI, and reusable safety workflows use distinct concurrency prefixes. Do not collapse them to the same `${{ github.workflow }}-${{ github.ref }}` value: reusable workflows inherit caller context, and a called workflow with `cancel-in-progress` could otherwise cancel its own release run.

Workflow permissions default to read-only repository access. The reusable main-CI quality job alone receives `checks: write`; the producer's finalizer has only `actions: read` in addition to repository read access; the protected promotion publish job alone receives `id-token: write`; and the GitHub-prerelease job alone receives `contents: write`. Candidate validation occurs before the protected environment and revalidates again after approval, so neither state transition can turn a rebuilt archive into a promotion input.

### First alpha publication protection

Publication remains on hold. The archived alpha route uses the signed handoff.
No GitHub bootstrap token is accepted. See [operator recovery](assisted-bootstrap.md).

**15 December 2026. Configured, no publication authority provisioned.**
The [GitHub environment](https://github.com/valerypopoff/ndarx/settings/environments)
`npm-publication` (30893389114) requires approval by `valerypopoff`.
Administrator bypass is disabled. The sole maintainer may approve their own
run. This provides a manual pause without independent review. The only
deployment policy is a **tag** named exactly `v0.1.0-alpha.1`.
[Ruleset 29612342](https://github.com/valerypopoff/ndarx/rules/29612342)
blocks updates and deletion of that exact tag with no bypass list. It allows
initial creation. The tag was absent at setup.

Before adding any credentials or dispatching promotion:

1. Recheck the environment, tag rules and who has write access. Stop on
   drift. Require the repaired source's complete, unexpired A4 and accepted
   A5, plus separate authorization. Never promote the earlier #30 source.
2. Verify the intended tag target against the accepted commit **before**
   creating it. Review the promotion workflow and all code it will execute.
   Use the exact tag as both workflow dispatch ref and tag input. GitHub
   [matches the workflow ref](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments),
   independently of checkout. The audited main at `5d1616b` lacks
   `application_sha256`. Stop if the selected workflow cannot accept all
   five inputs. Never relax the environment to permit a branch.
3. Review the immutable run ID, attempt, tag, manifest SHA-256 and application
   SHA-256 against the actual candidate. Set the approved blob and provenance
   only after acceptance. Test the approval boundary without credentials
   before relying on it. A static workflow check cannot prove hosted behavior.
4. Check account recovery, 2FA, the authorized owner and the status of the previous
   temporary session. Require a fresh challenge and verified handoff.
   Never move the existing protected tag. A future first version needs a new policy.

### Publication and recovery

For alpha.1 follow the [maintainer procedure](assisted-bootstrap.md). Direct
`release:publish` rejects bootstrap credentials.

The later OIDC publish command requires the retained staging directory,
`NDARX_RELEASE_CONFIRMED=1`, an explicit authority mode, and the exact approved
manifest SHA-256. It requires the [adapted npm 12.2.3 CLI](assisted-bootstrap.md#release-cli-and-dependency-review), refuses to repack, validates
the manifest and every archive before its first registry request, and shares a
global publication concurrency group. It copies all eight revalidated tarballs
to a private temporary directory, records their SHA-512 integrities from those
bytes, and rechecks each private copy immediately before `npm publish`. The
retained evidence directory is never a late npm path read after registry
preflight.

### Publishing and resuming without a latest tag

For later releases the [publication planner](../scripts/publication-plan.mjs) reads one public
registry document per package before any writes. It checks the package name,
the selected tag and the exact version's SHA-512 integrity together.
An unversioned `npm view` can return success with empty output when only
`next` exists. A query for a specific version can miss an existing name.
Neither result proves a name is available.

| Registry state | Publisher action |
| --- | --- |
| All names absent | Allow an authorized alpha.1 bootstrap start. |
| Some names absent, all present names match the approved archive | Allow an authorized bootstrap resume. Publish only missing archives. |
| Exact archive and correct tag | Skip the write. |
| Exact archive with a missing tag or (OIDC only) older tag | Repair the tag without republishing. |
| Existing package, new version | Allow a later authorized OIDC release. Reject this state for bootstrap. |
| Conflicting integrity, newer selected tag, invalid data or failed lookup | Stop before writing. |

Only an explicit registry package-not-found response counts as absence.
Complete platform changes before activating the root. The approval expiry
is checked immediately before each write. After interruption, recheck
the same approved manifest and all eight names. Never move `latest` to
work around an alpha lookup failure.

The temporary registry job now exercises synthetic first publication
before seeding its separate containment baseline. To run just the local
bootstrap checks with Docker and the release npm CLI available, use

```sh
node --input-type=module -e "import { rehearseBootstrap } from './scripts/rehearse-temporary-registry.mjs'; await rehearseBootstrap()"
```

The check plans recovery after each platform upload and after the root,
removes and restores a synthetic platform tag, publishes a second synthetic
alpha and verifies downgrade rejection. Verdaccio supplies a default
`latest` on reads, so [the loopback tests](../tests/spec/publication-plan.test.ts)
cover actual next-only and missing-tag documents separately. Local registry
credentials cannot validate hosted OIDC. Full retained-artifact qualification
and protected approval are still required.

npm's [`npm trust` requirements](https://docs.npmjs.com/cli/v11/commands/npm-trust/)
require a package to exist before its trusted publisher can be configured.
For `0.1.0-alpha.1` use the [assisted bootstrap](assisted-bootstrap.md)
with a protected signed handoff, separate interactive login and no workflow
npm secret. The [assisted planner](../tools/assisted-bootstrap/registry.mjs)
also requires the expected sole owner, version, public bytes and signed
provenance. Any other tag or deprecated version stops the session.

Trusted-publisher configuration is a separate interactive action.
Use the reviewed CLI in a separate private session while logged into an npm account with account-level 2FA. Granular access
tokens that bypass 2FA and legacy basic authentication are not supported by
`npm trust`. Configure the exact workflow identity and publish permission for
all eight packages:

```bash
packages=(
  ndarx
  ndarx-darwin-arm64
  ndarx-darwin-x64
  ndarx-linux-arm64-gnu
  ndarx-linux-arm64-musl
  ndarx-linux-x64-gnu
  ndarx-linux-x64-musl
  ndarx-win32-x64-msvc
)

for package in "${packages[@]}"; do
  node tools/assisted-bootstrap/cli/node_modules/.ndarx-cli/bin/npm-cli.js trust github "$package" \
    --file publish-candidate.yml \
    --repo valerypopoff/ndarx \
    --environment npm-publication \
    --allow-publish \
    --yes
  sleep 2
done

for package in "${packages[@]}"; do
  node tools/assisted-bootstrap/cli/node_modules/.ndarx-cli/bin/npm-cli.js trust list "$package" --json
done
```

The first trust request opens the browser/2FA flow. npm can grant a five-minute
2FA skip window for the remaining bulk commands; do not assume that window is
active, and keep the two-second spacing to avoid rate limits. Review every
`npm trust list` result for GitHub repository `valerypopoff/ndarx`, workflow
`publish-candidate.yml`, environment `npm-publication`, and publish permission. Verify dist-tag permissions separately.
Confirm logout and clear all assisted approval state after bootstrap.

`0.1.0-alpha.2` and every later release must use only OIDC. After `alpha.1`,
the ordinary publisher rejects bootstrap-session state plus every supported
credential-bearing environment form: `NODE_AUTH_TOKEN`, `NPM_TOKEN`,
`NPM_AUTH_TOKEN`, Yarn auth/token/password/identity variables, and any
`npm_config_*` key whose name contains `auth`, `token`, or `password`. The same
shared classifier strips those forms from post-publication consumer installs;
tests keep authority detection and consumer sanitization in lockstep. OIDC mode
also replaces the inherited home, npm user/global configuration, cache, registry,
and working directory with a temporary isolated environment before invoking npm.
Each npm command has a five-minute timeout and the protected publish job has a
30-minute timeout. OIDC mode requires every package name to exist
already so trusted-publisher setup cannot be bypassed by silently bootstrapping
another name.

`NDARX_PROVENANCE_MODE` must be `public` or `private` and must describe the
repository truthfully. Assisted bootstrap requires public mode and verified detached
provenance. Eligible OIDC trusted publication supplies provenance through npm;
private mode makes no public-attestation claim. See the official npm documentation for
[trusted publishing](https://docs.npmjs.com/trusted-publishers/) and
[provenance](https://docs.npmjs.com/generating-provenance-statements/). The
protected-environment and real trusted-publisher configuration remain external
release gates tracked in [`ROADMAP.md`](../ROADMAP.md) M4.

Every root and platform manifest has a generated `prepublishOnly` guard that rejects ordinary direct `npm publish` with an exact-archive instruction. The supported orchestrator bypasses that lifecycle guard only after validation by publishing each `.tgz` path with `--ignore-scripts`. Because any caller can explicitly disable npm lifecycle scripts, the guard prevents accidents rather than replacing protected release-workflow access and narrowly held npm credentials. Do not remove or manually bypass it.

## Post-publication verification

Run this read-only verifier against the same retained directory after npm publication:

```bash
npm run release:verify-published -- \
  --release-directory release-packages \
  --provenance public
```

Use `--provenance private` only when repository visibility truthfully prevents public provenance. Public mode requires the registry provenance declaration, SLSA predicate, and npm publish attestation for every package; private mode records the unavailable-attestation limitation instead of pretending it exists.

The verifier first revalidates the retained archives. It then checks all eight exact versions, the shared `next` tag, proves that `latest` does not point at the prerelease candidate, compares registry SHA-512/SHA-1 metadata and downloaded tarball bytes, verifies all seven exact optional dependencies, and checks available attestations. The temporary-registry rehearsal separately snapshots a seeded `latest` value and proves it remains byte-for-byte unchanged through publish and containment. The verifier removes auth-related environment and npm configuration before installing only `ndarx@next` in a new project, runs `npm audit signatures`, the CommonJS alpha workflow, an ESM named-import smoke, a strict TypeScript consumer, and `showRuntime()`/`show_runtime()` assertions. `--force-wasm` omits optional dependencies and verifies the public Wasm fallback.

Release CI retains JSON reports for Node 22, 24 and 26 on every declared native OS/architecture/libc class plus forced Wasm. A GitHub release cannot be created unless those public registry checks pass. Registry propagation gaps retry for about two minutes; integrity, identity, tag-downgrade, and cross-origin failures fail immediately.

The alpha report collection required by R2.1-B must bind observations to the
candidate archives and enforce report validity and the existing alpha memory
limits; hosted timing ratios remain observations. The manual
`.github/workflows/benchmark-gate.yml` is an initial checkout/schema-2 tool with
known numeric, stability and retained-report gaps. R5.1-B must complete those
source boundaries and accept controlled-host baselines before any protected beta
or competitive performance claim. Its neighboring-size manifest remains an
ignored diagnostic and is never promoted into canonical evidence automatically.

## Withdrawal and forward-fix procedure

npm package versions are immutable and a published release is not treated as transactional. Do not overwrite archives and do not normally unpublish. For a confirmed broken prerelease:

1. name one incident owner and record the candidate version, retained manifest digest, affected contract cell, severity, and public diagnostic report;
2. stop discovery by removing or retargeting the root `next` tag first, then do the same for all seven platform packages;
3. deprecate every exact package version with one concise message pointing to the issue and intended forward fix;
4. edit the GitHub prerelease title and notes to begin with `WITHDRAWN`, retain its archives and checksums for auditability, and link the incident;
5. qualify a new version for all eight packages. Follow the [emergency procedure](npm-bootstrap.md#emergency-withdrawal) for a holding tag and isolated verification before exposing the fix. The frozen publisher writes directly to `next` and does not provide that sequence.

Use anonymous package metadata, including the full dist-tags object. A default-version lookup can be empty for a next-only package. Never infer absence from it. The [interruption table](npm-bootstrap.md#interrupted-bootstrap) separates a safe resume from containment. The local rehearsal exercises registry operations without authorizing live writes. Keep all mutations behind a reviewed protected path.

## Prerelease and stable-release gate

The recovery line accepts only `0.1.0-alpha.N` versions starting at `alpha.1`; the checked-out source is synchronized at <!-- ndarx-claim: checkout-package-version -->`0.1.0-beta.1`<!-- /ndarx-claim -->, but that source version is not proof of a hosted candidate, a protected promotion, or a published package. Only a tag at the exact recorded SHA and all alpha gates in [`PRODUCT.md`](../PRODUCT.md) and [`ROADMAP.md`](../ROADMAP.md) may enter `publish-candidate.yml`. `release:check-channel` and `release:publish` share the same strict policy implementation.

Candidate-record validation accepts the same narrow `0.1.0-alpha.N` recovery
line as the shared channel policy, while retaining exact tag/archive equality
and bootstrap-only-first-release authority. Schema-1 records predate retained
observations and are deliberately rejected with a fresh-rehearsal requirement;
they are not migrated in place. Beta enablement must update the candidate record,
shared channel policy, promotion input checks and associated tests together.

`0.1.0-beta.N` is intentionally rejected by the current policy. Enabling beta
is a reviewed product and release-policy change after the alpha operation gates
in `ROADMAP.md` M7 pass; it is not an alternate tag that can bypass them.

`release:publish` requires `NDARX_RELEASE_TAG` to equal the checked-out package version's exact tag; the promotion workflow supplies that dispatch input after it has checked out and resolved the tag. It rejects every version without a SemVer prerelease suffix unless `NDARX_STABLE_RELEASE_CONFIRMED` exactly equals that package version. The release workflow does not set that variable. Enabling it for a future stable release requires a reviewed workflow change after the product posture and release gates explicitly permit stable publication; do not configure it as a persistent repository secret. Prereleases use npm tag `next`; a version-specific stable approval uses `latest`.

## Commands not used for releases

Do not use `napi prepublish`. In the pinned napi CLI it mutates manifests and publishes platform packages as a side effect. Do not use `napi artifacts` for assembly either; it copies every native artifact into both its platform directory and the root, which violates the package contract.

The supported explicit stages are:

- `package:sync-platforms` for manifest synchronization;
- `package:assemble-native` for copying native release artifacts;
- `package:loader` for deterministic loader generation;
- `build:ts` for a clean compiled runtime;
- `package:verify` or `package:verify:release` for tarball inspection;
- `release:pack` for creating and checksumming the one retained set of release archives;
- `test:package:wasm` for clean-consumer CommonJS, ESM, declaration, raw-loader diagnostic, and natural/forced fallback verification;
- `test:package:native` for clean current-platform CommonJS, ESM, and declaration consumers; and
- `node scripts/publish-release.mjs candidate-evidence/release-packages` only inside the authenticated
  `publish-candidate.yml` workflow, after its exact tag/run/attempt/digest record verification succeeds.
