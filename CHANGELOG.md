# Changelog

Notable user-visible changes will be recorded in this file from the recovery milestone onward. The project has not made a supported release yet; the older chronological engineering log in [`changes.md`](changes.md) is historical context rather than release history.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and future released versions will follow semantic versioning once a public versioning policy is established.

## Unreleased

- Array inspection now shows bounded previews. Read strided views, masks
  and indices with `tolist()` or return small finite results with `toJSON()`.
- Added TypedArray construction, Float32 Buffer exchange, Float32 vector
  products, `eye`, `zerosLike`, `onesLike`, `fullLike` and numeric NPY exchange.
- Added shape and dtype hints and a [worker example](examples/recipes/embeddings.ts)
  for batched similarity search. These changes require the development build.

## [0.1.0-beta.1] - 2026-12-21

**Candidate review date. No npm release yet.** This first planned beta
combines typed Float32 and Float64 array operations, masks, stable ranking,
model diagnostics, signal filtering and scoped computations. It corrects
overflow in finite means and extreme sample grids and adds Node 26.

### Known limitations

The [beta support policy](docs/beta.md) restricts repeated large jobs to
native. The experimental entry point and unlisted dtype roles remain unstable.
There is no earlier supported npm version to roll back to.

- Native `copy()` can defer allocation for full, owned C-contiguous arrays
  larger than 8 MiB. Copies stay independent. The first mutation through
  an owner or its view can now require a full-buffer allocation and can
  fail if memory is unavailable. Empty writes leave the buffer shared.
  Native paired assignment checks every index before writing.

- Restricted the experimental alpha fallback scope to bounded Node workloads.
  The telemetry, batch and financial examples enforce their own limits.
  Repeated large jobs require native. See the [memory limits](docs/runtime-support.md#node-targeted-wasm).
- A rehearsal now requires the reviewed source revision and limits the
  duration of each runner job. Promotion separately verifies application evidence.

## [0.1.0-alpha.1] - 2026-08-26

### Added

- A source-controlled alpha candidate version across npm, Cargo, the lockfiles,
  and all generated platform package manifests.
- A non-publishing 30-day `candidate-evidence` artifact that binds the retained
  release archives, clean JavaScript build identity, SHA, workflow run/attempt,
  reviewed toolchain, and prerequisite results.
- A separate manually dispatched promotion workflow that validates the exact
  prior artifact, tag, run attempt, and manifest digest before protected npm
  publication, then never rebuilds or repacks the candidate.

### Known limitations

This source version has not completed hosted rehearsal, protected promotion,
application acceptance, publication or soak gates. See [alpha limitations](docs/alpha-limitations.md).

### Added

- A narrow pre-alpha product contract and recovery roadmap for a Node.js-first dense numerical-array library.
- Updated release criteria for installed reference applications, blind AI integration tasks and monitored alpha releases. Independent user feedback is optional. The A5 promotion check requires an independently approved evidence digest.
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
- A manifest-driven, operation-aligned ndarx/NumPy/JavaScript comparison
  report with exact dtype, fixture, allocation, thread, lifecycle, API-surface,
  backend, and source provenance. It emits per-case ratios without inventing a
  global performance score.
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
- Supported arrays now cache their complete immutable metadata from one
  captured native/Wasm call. Validated binary ufuncs, comparisons, `dot`, and
  `matmul` dispatch directly through captured trusted raw kernels, avoiding
  repeated metadata and generic promotion/wrapping crossings.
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
- Updated same-shape contiguous and general fresh binary-ufunc paths use
  ordered scoped input guards; the same-shape contiguous float kernels write
  final byte storage directly. Concatenate, cumulative, and contiguous
  `float64` matmul paths likewise avoid the copies removed in this tranche,
  while specialized broadcast/strided fallbacks may still snapshot or stage.
  Strided cumulative fallbacks keep `float64`, `float32`, `int32`, and `int64`
  on one guarded typed traversal; this retains Float32 step rounding and exact
  wrapping integer arithmetic instead of routing those values through a
  layout-dependent `float64` accumulator.
  Compatible experimental cumulative `out` calls write through native/Wasm
  `cumsumInto` and `cumprodInto`; aliases and unsupported layouts retain the
  compute-before-copy fallback.
- Completed `Vec<f64>` matmul outputs can remain typed final storage rather than
  being copied into `Vec<u8>`. The byte pool continues to accept
  byte-owned allocations only, and typed storage drops with its original
  allocation layout.
- Matmul backend diagnostics and dispatch now report the kernel actually used:
  OpenBLAS first, faer second, and portable `matrixmultiply` otherwise. The MKL
  feature alone no longer implies an MKL matmul path, and outer Rayon splitting
  is limited to the portable backend to avoid nested threading.
- Portable matmul task sizing now keeps at least 128 output rows per outer
  Rayon task, reducing tiny-task overhead for medium matrices while retaining
  parallelism for larger products.
- Compatibility benchmark summaries now compare only explicit
  operation-aligned groups. Historical unweighted win/loss tallies can no
  longer select an unrelated best ndarx row or masquerade as one speed score.
- Vitest benchmark inventories now run once, serially, with an explicit native
  or Wasm preflight and recorded thread policy. Comparison and diagnostic
  reports capture the loaded artifacts and are replaced atomically, preserving
  the previous report when an interrupted run cannot produce new evidence. The
  regression runner applies and records its thread policy before it loads the
  backend, so a fixed-thread snapshot can be compared back to the same mode.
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

- Replaced cross-type raw `Vec` ownership transfers with layout-preserving
  `Storage::Bytes`/`Storage::F64` ownership; only byte-created allocations enter
  the byte pool.
- Capped byte-pool retention at 8 MiB per buffer so completed large-array workloads cannot leave multi-gigabyte thread-local pools resident.
- Removed persistent external JavaScript buffer ownership from the native core boundary.
- Added deterministic snapshot semantics for aliased input/output and overlapping-view mutation paths.
- Added storage-ID lock ordering to the updated guarded multi-array paths,
  including binary `out=`. Those paths reuse one guard for shared read-only
  storage and limit source snapshots to output aliases; specialized
  broadcast/strided fresh-output paths retain their documented snapshots.
- Prevented forged or prototype-mutated backend objects from being promoted to
  trusted supported arrays, and hardened retained archives against manifest
  entry-point backdoors and install-time lifecycle execution.
- Buffer and Arrow adapters reject hostile allocations before alignment copies or callbacks, and
  stream input is incrementally byte-limited and coalesced so tiny yields cannot create unbounded
  retained bookkeeping.
- Updated locked `anyhow` and `rand` transitive dependencies to releases that resolve their current RustSec soundness advisories; two reviewed unmaintained compile/build-time transitive warnings remain documented.

### Release status

This section is an in-progress recovery milestone, not a published version. Publication remains blocked until the release gates in [`PRODUCT.md`](PRODUCT.md) and [`ROADMAP.md`](ROADMAP.md) pass.
