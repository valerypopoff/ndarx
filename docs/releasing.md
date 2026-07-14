# Packaging and releasing

This is the canonical distribution procedure for ndarx. Product readiness is governed by [`PRODUCT.md`](../PRODUCT.md) and the release gates in [`ROADMAP.md`](../ROADMAP.md). A working package assembly does not override those gates.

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
- compiled CommonJS runtime and declarations under `dist/`; and
- the Node.js Wasm fallback under `wasm-dist/`.

It must not contain native `.node` files, `js/*.ts`, tests, benchmarks, or stale compiler output. Each platform package contains exactly its one native binary, manifest, and license. Platform packages are optional dependencies of the same exact version as the root package.

The scalar Wasm module is mandatory. SIMD and relaxed-SIMD pairs may also ship; the runtime probes relaxed-SIMD, SIMD, then scalar. Wasm is a Node.js fallback, not a browser artifact. The scalar build clears every generated flavor before building through a temporary directory; optional flavor builds replace only their own completed file set. A failed or scalar-only build therefore cannot retain stale SIMD artifacts for packaging.

## Reproducible tools and versions

Release CI uses:

- Rust `1.95.0` from `rust-toolchain.toml` for native and Wasm builds;
- `Cargo.lock` with every Cargo command using `--locked`;
- Node.js 24 for every JavaScript-based build, assembly, and publication stage;
- the supported Node.js consumer matrix of 22 and 24; and
- `wasm-pack` `0.13.1` for release Wasm artifacts.

Linux build toolchains and target-runtime containers in the release workflow retain readable tags but are pinned by immutable registry digest. The Linux native-build containers invoke pinned Cargo directly and rename the resulting `cdylib`; they do not run the images' bundled Node/npm, so an older embedded Node binary cannot silently become release tooling below the supported floor. Host-side native builds and every other JavaScript-based release stage use Node 24. Release actions are likewise pinned to reviewed commit SHAs, except the explicit `dtolnay/rust-toolchain@1.95.0` toolchain selector. Refresh a digest or action SHA only as an explicit dependency update: inspect the candidate, review its architecture/toolchain or action changes, replace every matching reference, and rerun the complete release workflow. A moving tag alone is not a reproducible release input.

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

The check rejects any disagreement among root npm, Cargo, and platform-package versions. The release workflow also requires the git tag to be exactly `v<package version>`.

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

Assembly rejects missing, duplicate, empty, and unexpected native files. It copies each file only into its matching `npm/<target>/` directory and never copies native binaries into the root package. Full verification inspects the dry-run file list for the root and all seven platform packages.

`release:pack` is the only release archive-creation step. It safely recreates only the canonical ignored `release-packages/` directory, rejecting links or redirection before cleanup. It runs one real `npm pack` for each platform package and then the root and inspects the file inventory reported for each created archive. It rejects a missing or extra platform entry, a root native binary, leaked TypeScript source, and missing root runtime files. It writes `release-packages/manifest.json`, which records the name, version, filename, and SHA-256 digest of the root archive and all seven platform archives. Every later consumer requires the staging directory to contain exactly that manifest and those eight declared regular files; extra archives, directories, and links are rejected. Keep that directory intact: subsequent smokes and publication consume it and never repack the source directories.

On a host with a matching root-local native artifact, also verify the exact root-plus-platform tarball installation path:

```bash
npm run test:package:native -- --release-directory release-packages
```

This validates every checksum in the retained manifest, reopens every `.tgz`, checks its internal file inventory and `package.json` identity/selectors/guard, selects the current host's platform archive, and installs that archive plus the retained root archive into an empty consumer with optional dependency resolution disabled. Archive filenames must also be unique. The retained archives are outside the temporary consumer and are not modified or deleted. The installed package must execute a numerical operation through the native tier from both CommonJS and an ESM named import. Its declarations are also compiled strictly from an `.mts` consumer with the checkout's lockfile-installed TypeScript CLI, without adding TypeScript to the consumer or suppressing declaration errors.

Without `--release-directory`, the Wasm and native smoke commands still create temporary local tarballs for fast development checks. That mode is not release evidence. The release workflow and final local release review must always pass `--release-directory release-packages` so the exact retained bytes are exercised.

## CI release sequence

`.github/workflows/release.yml` has one distribution path:

1. validate synchronized versions and, for tag runs, the exact git tag;
2. build seven native artifacts with Rust 1.95.0 and locked dependencies;
3. build scalar, SIMD, and relaxed-SIMD Node.js Wasm artifacts;
4. download those build artifacts into one assembly job, verify the source layouts, create the eight release archives once, write their checksum manifest, and upload the entire retained staging directory as one CI artifact;
5. run the full native JS suite on the four direct GitHub runners (Linux x64 glibc, Windows x64
   MSVC, macOS x64, and macOS arm64), then install the retained root-plus-platform archives for
   packed native runtime smokes on all seven declared targets, additionally covering Linux x64
   musl and Linux arm64 glibc/musl;
6. install the retained root archive on Node 22 and 24, then verify its CommonJS and ESM surface, declarations, raw missing-platform diagnostic, and natural and forced public Wasm fallback;
7. require every build, assembly, and runtime result to be `success` so an unavailable or skipped runtime cannot reach publication;
8. download the already-tested staging artifact into the publish job, re-read its manifest, and re-hash all eight archives; and
9. pass those exact `.tgz` paths to npm in platform-contract order, with the root archive last, then attach the same manifest and eight archives to the GitHub release.

The macOS matrix deliberately uses `macos-15-intel` for
`x86_64-apple-darwin` and `macos-15` for `aarch64-apple-darwin`. Do not restore
the retired `macos-13` label or the deprecating `macos-14` arm64 image; when
GitHub changes hosted-runner labels, update both the build and packed-native
test matrices together.

Manual workflow dispatch performs builds, assembly, and tests but does not publish, even when the
dispatch selects a tag ref. Both npm publication and GitHub release creation require a `push`
event for a `v*` tag whose version matches every manifest.

Workflow permissions default to `contents: read`; only the npm publish job receives `id-token: write`, and only the GitHub-release job receives `contents: write`. Validation and publication scripts use Node built-ins and retained archives, so those two jobs do not install the repository dependency tree.

The publish command requires the retained staging-directory argument, `NODE_AUTH_TOKEN`, and
`NDARX_RELEASE_CONFIRMED=1`. It refuses to pack directories, validates the manifest and SHA-256
digests, and reopens every archive to validate its internal package identity and inventory before
its first registry request. Publish jobs share one global concurrency group. After entering that
group, the npm preflight checks every root/platform dist-tag and refuses to move `next` or `latest`
to an older SemVer, so out-of-order tag workflows and resumed partial releases cannot move a
shared tag backward. It then compares the registry's SHA-512 integrity for every already-present
package version with the retained archive bytes. An exact match is safely reused so a partial
platform publication can resume, and the orchestrator explicitly restores the intended shared
dist-tag for every reused archive; a mismatch or unreadable registry response aborts before any new
package is published. npm publication is not transactional, so the root archive is deliberately
last: a platform failure cannot leave a newly published root version pointing at missing binaries.

Every root and platform manifest has a generated `prepublishOnly` guard that rejects ordinary direct `npm publish` with an exact-archive instruction. The supported orchestrator bypasses that lifecycle guard only after validation by publishing each `.tgz` path with `--ignore-scripts`. Because any caller can explicitly disable npm lifecycle scripts, the guard prevents accidents rather than replacing protected release-workflow access and narrowly held npm credentials. Do not remove or manually bypass it.

## Prerelease and stable-release gate

The recovery line accepts only `0.1.0-alpha.N` versions starting at `alpha.1`; the intended first publication is `0.1.0-alpha.1` with npm tag `next`. The repository stays at its current version until all alpha gates in [`PRODUCT.md`](../PRODUCT.md) and [`ROADMAP.md`](../ROADMAP.md) are satisfied and a release change deliberately synchronizes every version owner. In particular, the current stable-form `0.0.1` version is rejected before release builds and is not publishable through the normal workflow. `release:check-channel` and `release:publish` share the same strict policy implementation.

`release:publish` rejects every version without a SemVer prerelease suffix unless `NDARX_STABLE_RELEASE_CONFIRMED` exactly equals that package version. The release workflow does not set that variable. Enabling it for a future stable release requires a reviewed workflow change after the product posture and release gates explicitly permit stable publication; do not configure it as a persistent repository secret. Prereleases use npm tag `next`; a version-specific stable approval uses `latest`.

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
- `release:publish -- release-packages` only inside the authenticated tag workflow, after every retained-archive smoke succeeds.
