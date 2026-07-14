# Changelog

Notable user-visible changes will be recorded in this file from the recovery milestone onward. The project has not made a supported release yet; the older chronological engineering log in [`changes.md`](changes.md) is historical context rather than release history.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and future released versions will follow semantic versioning once a public versioning policy is established.

## Unreleased

### Added

- A narrow pre-alpha product contract and recovery roadmap for a Node.js-first dense numerical-array library.
- A staged alpha-to-beta execution plan with an enforceable supported/experimental boundary, manifest-driven correctness gates, exact-artifact canaries, release-operations criteria, and separate alpha and beta exits.
- A machine-readable alpha public contract, generated API reference, runtime
  export/prototype verifier, strict public-declaration checks, and negative type
  tests.
- A separately exported `ndarx/experimental` entry point for the prototype long
  tail, leaving the package root for the supported alpha contract and runtime
  diagnostics.
- Stable `NdarxError` codes and sanitized native/Wasm runtime diagnostics for
  supported calls.
- Native and forced-Wasm conformance fixtures for the alpha workflow, with
  NumPy 2.2.6 pinned for reproducible fixture generation.
- Canonical development, getting-started, architecture, compatibility, testing, storage, benchmarking, and release documentation.
- A machine-validated Tier-1 compatibility manifest that separates export inventory from direct parity evidence.
- Reproducible Rust toolchain and dependency resolution files.
- Deterministic root/platform package assembly and clean-consumer smoke-check infrastructure.
- Focused Miri, Linux AddressSanitizer, and bounded cargo-fuzz safety jobs.
- Exact retained-archive assembly, license/SBOM metadata, temporary-registry
  selection and containment rehearsal, protected publication policy, and
  post-publication verification.
- Full retained-archive negative fixtures for unsafe paths, links, duplicates,
  extended-header size/sparse overrides, hidden trailing data, unexpected
  directories, checksum/identity/staging mutations, and pre-registry
  publication ordering.
- Weekly npm, Cargo/RustSec, and GitHub Actions dependency refresh automation,
  with exact reviewed informational-advisory IDs and a documented manual pin
  cadence.
- Alpha limitations, runtime-support and versioning references, release and
  issue checklists, and native/interop/matrix examples.

### Changed

- Product language now describes NumPy-inspired semantics and scoped, evidence-backed compatibility instead of whole-library parity.
- The supported Node.js contract is exactly `>=22 <23 || >=24 <25`; CI and
  packed-consumer coverage target the Node 22 and 24 LTS lines, while package
  metadata marks untested odd-numbered or future majors unsupported.
- Supported arrays are exposed through a narrow facade whose runtime prototype
  matches the recorded alpha member set; raw bindings and broader behavior are
  available only through the experimental entry point.
- The supported facade snapshots caller-owned data, shape, option, index, and
  join inputs exactly once; uses shared receiver-sensitive method wrappers; and
  accepts raw backend arrays only through loader-owned trusted identities.
  Hostile thrown values are normalized without invoking unsafe error accessors.
- Reduction and statistics option types now reject variables that may carry
  the other family's defined keys, matching the runtime allowlists; explicit
  `undefined` remains equivalent to omitting an optional key.
- Integer add, subtract, multiply, and power use dtype-width modular kernels for
  contiguous, strided, broadcast, scalar, `out=`, and in-place paths. Integer
  reductions use checked exact accumulation and reject unsafe JavaScript scalar
  results.
- Exact integer reductions preserve full, axis, and keepdims ndarray storage;
  floating outputs and mean/nanmean may round exact totals outside the
  JavaScript safe-integer interval, while integer scalar extraction still fails
  closed. Exact integer kernels use ordered scoped guards and atomic fresh-result
  copies instead of cloning complete inputs.
- JavaScript typed-array construction at the native boundary copies into Rust-owned storage rather than retaining external backing memory.
- Build and CI commands use the committed Rust and Cargo dependency resolution.
- Every third-party workflow action, including the report-only benchmark job,
  is commit-pinned and runs with an explicit least-privilege permission set.
- Release builds use current GitHub-hosted macOS 15 Intel and arm64 runner labels instead of retired/deprecating images.
- Public array-producing calls now return the active native or Wasm array class regardless of dispatch size; `NdArrayLite` is quarantined from the public facade.
- Shape, stride, byte-size, and offset arithmetic is checked, with a temporary 1 GiB per-array safety limit and hostile-shape tests.
- Random-output, inverse-FFT reconstruction, FFT frequency, explicit FFT resize, and Rust FFT scratch allocations now enforce that limit before JS staging or fallible reserve, including the Wasm fallback path.
- Manual release dispatches are hard-blocked from npm publication and GitHub release creation even when run against a tag ref.
- Release publication is globally serialized and rejects SemVer dist-tag downgrades for the root and every platform package.
- OIDC publication rejects inherited npm write credentials, while the one-time
  `alpha.1` bootstrap path is version-, manifest-, and integrity-bound. OIDC npm
  commands now run with isolated home/config/cache/cwd state and bounded command
  and job timeouts.
- Root README links and all package identities, selectors, declarations, and
  optional dependencies are validated from the packed archive rather than the
  source checkout.
- Supply-chain output now emits correct scoped npm purls, distinct declared and
  concluded SPDX license expressions, attribution, and deduplicated full
  license/NOTICE texts instead of a license-expression table labelled as
  notices. Every independently published native archive carries the complete
  reviewed notice and SBOM pair. Cargo components now follow only resolved
  non-development edges, and package-specific license conclusions remain
  explicit.
- Runtime workflow validation checks exact matrix tuple sets, and retained
  archive validation requires exact checkout manifests, rejects install hooks,
  and fails on stacked, interrupted, or dangling tar extension state.
- NumPy cross-validation JSON is flushed through an atomic same-directory
  replacement, while gold fixtures are generated into a complete staging
  directory and swapped into place only on success. Both preserve the prior
  corpus on failure, and gold regeneration removes stale fixture directories.
- Raw-parts and indexed-view contiguity flags are derived from shape and strides, preventing non-contiguous copies from taking memcpy fast paths.
- Caller-provided shapes, axes, typed arrays, stream options, and Arrow options are bounded and
  snapshotted before native calls, allocation, asynchronous input, or user callbacks.
- Packed native and Wasm consumer smokes now type-check the complete public declaration graph
  strictly; Node declaration types are installed as a runtime package dependency rather than
  assumed from the source checkout. The smokes also execute the experimental
  entry point, and the native consumer requires its platform package legal
  bundle.

### Security

- Replaced cross-type raw `Vec` ownership transfers in pooled core allocations with layout-preserving byte ownership and typed copies.
- Capped byte-pool retention at 8 MiB per buffer so completed large-array workloads cannot leave multi-gigabyte thread-local pools resident.
- Removed persistent external JavaScript buffer ownership from the native core boundary.
- Added deterministic snapshot semantics for aliased input/output and overlapping-view mutation paths.
- Prevented forged or prototype-mutated backend objects from being promoted to
  trusted supported arrays, and hardened retained archives against manifest
  entry-point backdoors and install-time lifecycle execution.
- Buffer and Arrow adapters reject hostile allocations before alignment copies or callbacks, and
  stream input is incrementally byte-limited and coalesced so tiny yields cannot create unbounded
  retained bookkeeping.
- Updated locked `anyhow` and `rand` transitive dependencies to releases that resolve their current RustSec soundness advisories; two reviewed unmaintained compile/build-time transitive warnings remain documented.

### Release status

This section is an in-progress recovery milestone, not a published version. Publication remains blocked until the release gates in [`PRODUCT.md`](PRODUCT.md) and [`ROADMAP.md`](ROADMAP.md) pass.
