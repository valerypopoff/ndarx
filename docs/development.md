# Development and CI

This document is the canonical setup and verification guide for ndarx contributors. Product scope and compatibility claims live in [`PRODUCT.md`](../PRODUCT.md); this guide covers reproducible builds and checks.

## Supported development toolchain

- Rust `1.95.0`, selected by the committed `rust-toolchain.toml`.
- Node.js `22.x` or `24.x`. Both are supported LTS lines and the package engine floor is Node 22. CI tests both majors on Linux and Node 24 on Windows and macOS; retained-package Wasm smokes also run on both majors.
- npm with the committed `package-lock.json`.
- Python is optional. It is only needed to regenerate NumPy reference fixtures.

The support floor follows the [official Node.js release status](https://nodejs.org/en/about/previous-releases): Node 22 and 24 are LTS, while the former Node 18 and 20 lines are end-of-life. Do not restore an EOL runtime merely because N-API remains binary-compatible.

The root test stack pins Vitest and both coverage providers together at `3.2.6`, with Vite pinned at `6.4.3`, so the test runner and coverage plugins resolve reproducibly. Update those coupled packages deliberately and verify both supported Node majors.

Release Linux build and runtime images are pinned by digest in `.github/workflows/release.yml`. Treat their refresh like a toolchain dependency update: inspect the tagged candidate, review architecture/compiler/libc changes, update every matching digest, and rerun the full release matrix.

Run Rust commands from the repository root so rustup sees `rust-toolchain.toml`. Do not override the pinned toolchain in routine development or CI. `Cargo.lock` is committed because the native addon and Wasm bundle are shipped applications; builds and checks use `--locked` so dependency resolution cannot drift silently.

## Clean setup

```bash
npm ci
rustc --version
cargo --version
```

Both Rust version commands should report `1.95.0`. If rustup has not installed the pinned toolchain yet, running either command from the repository root installs the minimal toolchain and its `clippy` and `rustfmt` components.

## Building

For a native debug build equivalent to the JS test jobs:

```bash
npm run build:rs:debug
npm run build:ts
```

`npm run build:ts` removes `dist/` before invoking TypeScript. This prevents stale test, benchmark, declaration, or source-map output from leaking into later builds and package inspection.

For a native release build:

```bash
npm run build:rs
npm run build:ts
```

The Node-targeted Wasm fallback has a separate build:

```bash
npm run build:wasm
npm run build:ts
```

The scalar Wasm build first removes every generated scalar/SIMD flavor and package-control file, builds into a temporary directory, verifies the expected files, and then installs only the completed scalar artifacts. It recreates the intentionally empty `wasm-dist/.npmignore` so wasm-pack's generated `.gitignore` cannot hide the selected `wasm-dist/` files from the root npm package. SIMD and relaxed-SIMD commands replace only their own flavor through the same temporary-directory boundary. The Wasm package manifest enables Binaryen validation for every instruction family that these three Rust targets may emit; those validator flags do not add SIMD instructions to the scalar module. This prevents a failed or scalar-only build from packaging stale optional flavors, makes clean-checkout packing independent of ignored local files, and prevents optional flavor builds from failing only at the optimizer step.

`dist/`, `wasm-dist/`, generated napi loader files, and native `.node` binaries are build artifacts and remain ignored. Do not commit them. `Cargo.lock` is the deliberate exception: review and commit lockfile changes whenever dependency resolution changes.

The native build scripts regenerate `index.js` from the same seven-platform contract that owns optional dependency names and `npm/*/package.json` manifests. Linux release containers compile the `cdylib` with pinned Cargo directly, so their cross-toolchain images' bundled Node versions are not used; all JavaScript-based release stages run on Node 24. Do not run `napi prepublish`: in the pinned CLI it publishes platform packages as a side effect. Release assembly and publication are separate, explicit commands documented in [`releasing.md`](releasing.md).

## Required local checks

Run these before submitting a change:

```bash
cargo fmt --all -- --check
cargo clippy --locked --workspace -- -D warnings
cargo test --locked -p ndarx-core
cargo check --locked --workspace --all-targets
cargo check --locked -p ndarx-core --no-default-features
cargo check --locked -p ndarx-core --no-default-features --features faer-backend
npm run build:ts
npm run test:ci
npm run compat:drift
npm audit --audit-level=high
npm audit --omit=dev --audit-level=high
cargo audit
```

The default Rust feature set includes `parallel`. CI also compiles the scalar core without default features and the optional pure-Rust `faer-backend`. The `openblas` and `mkl` features require provisioned native toolchains and are not part of the standard CI contract yet; do not present them as supported release backends until dedicated jobs and runtime tests exist.

To run a specific JavaScript test file:

```bash
npm run test:ci -- tests/spec/creation.test.ts
```

Benchmarks must be non-interactive in automation. Prefer the existing `npm run bench` or focused benchmark scripts. When invoking Vitest directly, always use `vitest bench --run ...`; plain `vitest bench ...` starts watch mode.

Legacy comparison libraries are not part of the root install. Before running cross-library benchmarks, install their separate lockfile with `npm run bench:install`. This isolated tree intentionally keeps unmaintained competitors such as numjs out of normal builds, tests, audits, and consumer packages. See [`benchmarking.md`](benchmarking.md) for its known audit risk and the current report-only performance policy.

## Compatibility matrix

The default matrix command updates the broad name-and-analogue inventory while preserving the committed historical benchmark snapshot. It does not import a backend or require legacy benchmark packages:

```bash
npm run compat:matrix
npm run compat:drift
```

Generated benchmark environment labels derive the ndarx version from the root lockfile; do not hard-code a release version in the generator.

The evidence-backed Tier-1 manifest is validated separately. To deliberately replace the historical benchmark tables, install the isolated competitors, build a release backend, and run the long `npm run compat:matrix:bench` command under the controlled procedure in [`benchmarking.md`](benchmarking.md). Main CI does not execute that long benchmark path or depend on ignored local artifacts.

## Dependency updates

Do not edit `Cargo.lock` or `package-lock.json` by hand. Make the smallest intentional manifest change, regenerate the relevant lockfile, then inspect its diff and rerun the audit and test commands above.

For a targeted Rust transitive update prompted by an advisory, use a precise update where possible:

```bash
cargo update -p <crate> --precise <version>
cargo audit
cargo test --locked -p ndarx-core
```

The reviewed lock currently has two informational `unmaintained` warnings and
no RustSec vulnerability or unsoundness warning: `paste` is a compile-time
transitive dependency in the nalgebra/faer graph, and `proc-macro-error2` is in
the optional MKL build-tool graph. The recovery update moved `anyhow` and both
locked `rand` lines to the patch releases that fix their 2026 soundness
advisories. Re-check the two remaining warnings when upgrading those upstream
dependency families; do not hide new vulnerability or unsoundness findings.
The CI audit fails on RustSec vulnerabilities.

## CI coverage

The main workflow enforces:

- Rust formatting and warning-free Clippy on the pinned toolchain.
- Rust core tests using the committed lockfile.
- Default, scalar-only, and optional faer feature compilation.
- Native JS tests on Linux with Node 22 and 24, and on Windows/macOS with Node 24.
- A fresh Node-targeted Wasm build followed by the complete public-facade suite, documented example, package-layout verification, and clean packed-consumer smoke under forced-Wasm selection.
- A from-scratch native and TypeScript build before compatibility generation.
- Full generated JSON and Markdown inventory freshness (apart from their timestamps), Tier-1 evidence validation, and compatibility drift checks. The Tier-1 validator rejects non-exported API roots, duplicate selected fixture IDs, fixture-operation gaps, and Wasm evidence commands that do not actually force Wasm.
- Local documentation-link validation and execution of the documented preprocessing example.
- Root production/development npm dependency and RustSec audits.

Performance is not currently a main-CI release gate. The weekly workflow uses pinned tools and one-shot benchmark commands to produce environment-stamped native and Wasm observations, but it is explicitly report-only until a controlled host and reviewed matching baselines exist. Missing or incomparable baselines are hard failures whenever the regression scripts are used as gates. The exact contract is in [`benchmarking.md`](benchmarking.md).

An ignored local artifact is never evidence that CI or a consumer package can build. When diagnosing failures, reproduce from a clean checkout or remove ignored outputs first.

## Package checks

After changing package metadata, the native target set, the generated loader, or Wasm loading, run:

```bash
npm run package:sync-platforms
npm run package:check-platforms
npm run package:loader
npm run build:wasm
npm run build:ts
npm run package:verify
npm run test:package:wasm
```

`package:verify` inspects the `npm pack --dry-run` file list. It rejects root native binaries, TypeScript sources, test and benchmark output, and missing scalar Wasm runtime files. `test:package:wasm` creates a temporary tarball, installs it without optional native packages into an empty temporary consumer, and verifies that a native-loader failure falls through to the packaged Node.js Wasm implementation. Both packed-consumer smokes compile public declarations with strict checking and without `skipLibCheck`; because those declarations expose `Buffer`, streams, and `NodeJS` types, `@types/node` is a shipped dependency rather than a development-only assumption.

When a current-platform native binary is present, `test:package:native` packs both the root and matching platform package, installs both tarballs into an empty temporary consumer, and verifies that a numerical operation executes through the native tier and that the installed declaration graph resolves without checkout-local type packages.

```bash
npm run test:package:native
```

Temporary tarball smokes are useful during development, but release evidence uses one retained archive set. After assembling all seven native packages, run:

```bash
npm run package:verify:release
npm run release:pack -- release-packages
npm run test:package:wasm -- --release-directory release-packages
npm run test:package:native -- --release-directory release-packages
```

`release:pack` inspects the file inventory from each real pack, writes SHA-256 digests for the root plus seven platform `.tgz` files to `release-packages/manifest.json`, and leaves that ignored directory intact. Exact-archive smokes revalidate all digests, reopen the tarballs to verify their internal manifests and file inventories, and install directly from those retained paths; they never delete or repack them. CI runs the native command on every declared architecture/libc runtime and publication repeats the same archive-content validation before sending only those `.tgz` paths to npm. A retry skips an already-published archive only when npm's SHA-512 integrity exactly matches the retained bytes; it fails closed on any mismatch.

Ordinary direct `npm publish` is intentionally denied by `prepublishOnly` in the root and every generated platform manifest. This is an accidental-use guardrail—npm lifecycle scripts can be explicitly disabled—so actual authority remains restricted to the protected workflow and its npm credentials. The supported `release:publish -- release-packages` orchestrator disables lifecycle scripts only after validating the retained archives.

Tagged recovery releases must also pass `npm run release:check-channel`. The shared policy accepts only `0.1.0-alpha.N` (starting at `alpha.1`) until the documented, version-specific stable gate is deliberately enabled.

See [`releasing.md`](releasing.md) for multi-platform artifact assembly, the prerelease-only policy, tag/version checks, and the authenticated release workflow.
