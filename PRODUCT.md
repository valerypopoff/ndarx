# ndarx Product Contract

Last reviewed: 2026-07-14

## Product statement

ndarx provides dense CPU numerical arrays for Node.js, with familiar NumPy semantics and no Python runtime.

The primary user is a Node.js backend developer who needs array construction, transformation, indexing, aggregation, and linear algebra inside an existing JavaScript or TypeScript service. The initial product is for numerical and data-preprocessing workloads, not for reproducing the complete Python scientific ecosystem.

## Current release posture

ndarx is a pre-alpha source-checkout prototype. It has a substantial Rust core and native/Wasm test suite, but it is not ready for production use or npm publication.

Until the alpha gates below are satisfied:

- broad existing exports are experimental;
- generated compatibility totals describe an inventory of analogues, not NumPy parity;
- native packages and automatic Wasm fallback are development infrastructure, not a released distribution guarantee; and
- new public APIs and speculative performance work are frozen unless they are required to complete the Tier-1 contract.

Corrective API changes, including removing or relabelling misleading exports, are expected before `v0.1`.

## `v0.1` support contract

### Runtime and deployment

- Node.js 22 or newer is the target JavaScript runtime. CI and packed-consumer
  coverage exercise the supported Node 22 and 24 LTS lines.
- The napi-rs native addon is the primary execution backend.
- WebAssembly is a Node.js fallback built with `wasm-pack --target nodejs`.
- Windows, Linux, and macOS native packages are intended release targets, subject to clean-install testing on each published target.
- Browsers, Deno, Bun, edge workers, mobile environments, and GPU execution are not supported by `v0.1`.

### Tier-1 dtypes

- `bool`
- `int8`, `int16`, `int32`
- `uint8`, `uint16`, `uint32`
- `float32`, `float64`

The implementation contains additional dtype labels, but their presence is not a support guarantee:

- `float16` remains experimental until its operations, promotion, and round-tripping are evidence-backed.
- `int64` and `uint64` remain experimental until JavaScript `BigInt` versus lossy `number` behavior is explicit and tested.
- `complex64` and `complex128` are not Tier-1 arithmetic dtypes until scalar representation, promotion, ufunc, reduction, FFT, and linalg behavior are coherent.
- Structured, object, string, datetime, timedelta, and masked dtypes are out of scope for `v0.1`.

### Tier-1 operation families

The target is roughly 40-60 dependable operations across:

- array construction from nested values, TypedArrays, and Buffers;
- shape, strides, copy, reshape, transpose, flatten, and contiguous conversion;
- basic, boolean, and fancy indexing;
- broadcasting;
- arithmetic, comparison, and selected unary ufuncs;
- reductions and common descriptive statistics;
- concatenate and stack operations; and
- `dot` and `matmul`.

The exact list lives in the machine-validated
[`docs/tier1-compatibility.json`](docs/tier1-compatibility.json) manifest. An
exported function is not Tier-1 merely because it appears in the broad
generated inventory.

As a temporary pre-alpha safety boundary, one logical array or newly allocated
result is limited to 1 GiB. Checked shape, stride, offset, and byte-size
arithmetic rejects overflow and larger requests before allocation. This limit
is a product constraint for now, not a claim that allocating 1 GiB will succeed
on every host.

If migration from NumPy files is prioritized, real `.npy`/`.npz` interoperability takes precedence over adding shallow aliases for more NumPy names.

## Compatibility policy

NumPy 2.2.6 is the initial behavioral reference because the checked-in cross-validation fixture set was generated with that version. This pins the test oracle; it does not imply whole-library compatibility with NumPy 2.2.6.

Compatibility records distinguish:

| Status | Meaning |
|---|---|
| `exists` | A related ndarx export exists; no parity promise |
| `supported subset` | Documented arguments or behaviors are intentionally narrower |
| `parity-tested` | Supported behavior has direct NumPy and backend evidence |
| `intentional analogue` | Similar purpose with deliberately different semantics or format |
| `stub` | Placeholder or diagnostic surface; not an implementation |
| `unsupported` | Outside the current contract |

Only `parity-tested` behavior can be described as NumPy-compatible. Each such record must identify supported arguments, dtypes, layouts, errors, execution backends, known deviations, and direct tests or fixtures.

## Explicit non-goals for `v0.1`

- Complete NumPy namespace coverage
- Python object, subclass, or structured-array compatibility
- Masked arrays
- Browser portability
- GPU acceleration
- Memory mapping
- A DLPack-compatible interchange protocol without a real DLPack implementation
- Python Array API conformance without its conformance suite
- Introspection helpers such as NumPy's `info`, `source`, and `lookfor`
- Performance parity claims that are not backed by comparable, reproducible baselines

## Product principles

1. **Safety and correctness before speed.** Remove an optimization when its memory or aliasing model is uncertain.
2. **One observable array contract.** Native, Wasm, and internal JavaScript execution may differ in implementation, not semantics or public identity.
3. **Evidence before compatibility claims.** Names, global test counts, and benchmark presence do not prove an API.
4. **Narrow support beats broad ambiguity.** Experimental surfaces must be labelled or moved out of the stable entry point.
5. **Reproducible distribution is a feature.** A clean clone and a packed tarball are first-class test environments.
6. **Documentation changes with behavior.** Every implementation change updates its owning developer documentation and compatibility evidence.

## Alpha exit criteria

`0.1.0-alpha.1` requires all of the following:

- the Rust storage, allocation, view, and JavaScript aliasing model has documented soundness invariants and dedicated tests;
- toolchains and dependency resolution are reproducible, and required format, lint, Rust, native, Wasm, and TypeScript checks pass from a clean clone;
- the exact npm tarballs install and execute on the declared Node/platform matrix, with each runtime artifact included exactly once;
- every Tier-1 operation and dtype has direct compatibility and native/Wasm evidence;
- backend choice and small-array dispatch do not change public semantics or concrete array identity;
- current getting-started, architecture, compatibility, testing, benchmarking, and release documentation matches the checkout; and
- at least two canary users complete a realistic Node.js numerical-preprocessing workflow and report no release-blocking issue.

Passing the alpha gates establishes a testable product boundary. It does not imply a stable API or general NumPy replacement.
