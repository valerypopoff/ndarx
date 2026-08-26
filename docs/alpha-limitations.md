# Alpha limitations

This page is the concise boundary for the planned `0.1.0-alpha.N` line. Until an alpha is actually published, the repository remains a source-checkout candidate and `npm install ndarx@next` is not an active installation promise.

## Supported entry point

`ndarx` exposes only the machine-checked API in [`api-reference.md`](api-reference.md). `ndarx/experimental` contains the broad prototype and can change or disappear without the supported deprecation process.

An implementation existing under the experimental entry point does not establish NumPy parity. The exact supported arguments, dtypes, layouts, errors, and backends are recorded in [`tier1-compatibility.json`](tier1-compatibility.json).

## Dtypes

Alpha dtype support is role- and operation-specific:

- `float64` owns the complete preprocessing, joining, reduction, and matrix workflow;
- `bool` is supported for construction, masks, predicates, and comparison results where recorded;
- `int32`, `uint8`, `uint32`, and `float32` have only the explicitly recorded construction, conversion, or numeric roles; and
- `int8`, `int16`, `int64`, `uint16`, `uint64`, `float16`, `complex64`, and `complex128` remain experimental.

The Rust core and `ndarx/experimental` integer arithmetic paths use fixed-width modular semantics, classify only safe JavaScript integers as weak integer scalars, and reject integer-valued reduction scalars that cannot be represented exactly as JavaScript numbers. Typed ndarray reductions preserve their declared integer storage; explicitly floating results and mean/nanmean use normal `float64` conversion after checked exact accumulation. Those rules prevent silent wrong results in the implementation, but they are not a stable-root arithmetic or reduction promise: the alpha root rejects integer dtype roles that its operation record does not explicitly support. BigInt-backed 64-bit scalar and round-trip semantics are deferred.

## Runtime and platform

- Node.js <!-- ndarx-claim: node-target-majors -->22.x or 24.x<!-- /ndarx-claim --> are the only alpha runtime majors. The `engines` range marks Node 23, Node 25, and later majors unsupported; npm warns by default and rejects them only when `engine-strict` is enabled.
- Native napi-rs packages are primary; Node-targeted Wasm is the fallback.
- Browsers, Deno, Bun, edge workers, GPU runtimes, Windows arm64, and mobile platforms are unsupported.
- The candidate floors are glibc 2.36 (Debian 12), musl 1.2.6 (Alpine 3.24), macOS 15, and Windows 11 24H2/Windows Server 2025, as owned by [`runtime-support.md`](runtime-support.md). They become release claims only after the retained archive and canary gates pass.

Use `showRuntime()` in a bug report. It reports the package version, backend, Wasm flavor, platform target, build identity, and a sanitized fallback category without exposing native loader paths.

## Memory and interop

- TypedArray and Buffer interchange is copy-based. It does not expose or alias Rust or Wasm storage.
- The temporary per-array limit is 1 GiB. A multi-array operation can require several inputs, snapshots, output buffers, and dependency workspaces; the per-array limit is not a process-memory guarantee.
- Views can share storage. Broadcast views are read-only. Use `sharesMemory()` when aliasing affects correctness.
- Raw storage addresses, memory mapping, genuine DLPack, the Python Array API protocol, Arrow, and `.npy`/`.npz` are not supported alpha interchange contracts.

## Numerical and compatibility limits

- Floating-point results use documented tolerances; bit-for-bit equality across native, Wasm flavors, BLAS implementations, and parallel reductions is not promised.
- Complete NumPy coverage is not an alpha goal. Only the manifest-backed surface is supported.
- Complex arithmetic, FFT breadth, broad statistics, random generators, file formats, and domain-specific helpers remain experimental.
- Performance evidence is intended to catch catastrophic regressions. Alpha does not promise that ndarx is faster than NumPy or another JavaScript library.

## Release maturity

Alpha publication remains blocked until hosted CI and detector evidence, exact retained-archive installation, two independent canary reports, npm authority configuration, and the release checklist are complete. A local green test run must not be described as satisfying those external gates.
