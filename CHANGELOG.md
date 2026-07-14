# Changelog

Notable user-visible changes will be recorded in this file from the recovery milestone onward. The project has not made a supported release yet; the older chronological engineering log in [`changes.md`](changes.md) is historical context rather than release history.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and future released versions will follow semantic versioning once a public versioning policy is established.

## Unreleased

### Added

- A narrow pre-alpha product contract and recovery roadmap for a Node.js-first dense numerical-array library.
- Canonical development, getting-started, architecture, compatibility, testing, storage, benchmarking, and release documentation.
- A machine-validated Tier-1 compatibility manifest that separates export inventory from direct parity evidence.
- Reproducible Rust toolchain and dependency resolution files.
- Deterministic root/platform package assembly and clean-consumer smoke-check infrastructure.
- Focused Miri, Linux AddressSanitizer, and bounded cargo-fuzz safety jobs.

### Changed

- Product language now describes NumPy-inspired semantics and scoped, evidence-backed compatibility instead of whole-library parity.
- The supported Node.js floor is 22; CI and packed-consumer coverage target the Node 22 and 24 LTS lines instead of end-of-life Node releases.
- JavaScript typed-array construction at the native boundary copies into Rust-owned storage rather than retaining external backing memory.
- Build and CI commands use the committed Rust and Cargo dependency resolution.
- Release builds use current GitHub-hosted macOS 15 Intel and arm64 runner labels instead of retired/deprecating images.
- Public array-producing calls now return the active native or Wasm array class regardless of dispatch size; `NdArrayLite` is quarantined from the public facade.
- Shape, stride, byte-size, and offset arithmetic is checked, with a temporary 1 GiB per-array safety limit and hostile-shape tests.
- Random-output, inverse-FFT reconstruction, FFT frequency, explicit FFT resize, and Rust FFT scratch allocations now enforce that limit before JS staging or fallible reserve, including the Wasm fallback path.
- Manual release dispatches are hard-blocked from npm publication and GitHub release creation even when run against a tag ref.
- Release publication is globally serialized and rejects SemVer dist-tag downgrades for the root and every platform package.
- Raw-parts and indexed-view contiguity flags are derived from shape and strides, preventing non-contiguous copies from taking memcpy fast paths.
- Caller-provided shapes, axes, typed arrays, stream options, and Arrow options are bounded and
  snapshotted before native calls, allocation, asynchronous input, or user callbacks.
- Packed native and Wasm consumer smokes now type-check the complete public declaration graph
  strictly; Node declaration types are installed as a runtime package dependency rather than
  assumed from the source checkout.

### Security

- Replaced cross-type raw `Vec` ownership transfers in pooled core allocations with layout-preserving byte ownership and typed copies.
- Capped byte-pool retention at 8 MiB per buffer so completed large-array workloads cannot leave multi-gigabyte thread-local pools resident.
- Removed persistent external JavaScript buffer ownership from the native core boundary.
- Added deterministic snapshot semantics for aliased input/output and overlapping-view mutation paths.
- Buffer and Arrow adapters reject hostile allocations before alignment copies or callbacks, and
  stream input is incrementally byte-limited and coalesced so tiny yields cannot create unbounded
  retained bookkeeping.
- Updated locked `anyhow` and `rand` transitive dependencies to releases that resolve their current RustSec soundness advisories; two reviewed unmaintained compile/build-time transitive warnings remain documented.

### Release status

This section is an in-progress recovery milestone, not a published version. Publication remains blocked until the release gates in [`PRODUCT.md`](PRODUCT.md) and [`ROADMAP.md`](ROADMAP.md) pass.
