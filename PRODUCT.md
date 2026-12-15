# ndarx Product Contract

Last reviewed 2026-12-12

## Product statement

ndarx provides dense CPU numerical arrays for Node.js, with familiar NumPy semantics and no Python runtime.

The primary user is a Node.js backend developer who needs array construction, transformation, indexing, aggregation, and linear algebra inside an existing JavaScript or TypeScript service. The initial product is for numerical and data-preprocessing workloads, not for reproducing the complete Python scientific ecosystem.

## Current release posture

ndarx contains the alpha-candidate source implementation. It has a narrow contract-checked root, a substantial Rust core, native/Wasm conformance evidence, safety detectors, and deterministic release machinery, but the working tree is not an immutable release candidate and is not ready for production use or npm publication until local verification, hosted, application, authority, and publication gates pass.

Until the alpha gates below are satisfied:

- broad existing exports are experimental;
- generated compatibility totals describe an inventory of analogues, not NumPy parity;
- native packages and automatic Wasm fallback are development infrastructure, not a released distribution guarantee; and
- broad API expansion and speculative performance work are deferred. The named
  Float64 composition, memory/interop and Float32 vertical slices in
  [the current plan](plan.md) may proceed before external release gates close,
  provided each change updates its supported contract, types, direct NumPy
  evidence, both adapters and developer documentation together.

Corrective API changes, including removing or relabelling misleading exports, are expected before `v0.1`.

The [Windows x64 preview](docs/developer-preview.md#windows-qualification-6f8c108)
is locally qualified at `6f8c108` for the retained pair and matching examples.
Both examples default to Float64 and accept explicit Float32. Repeated
large work requires native. Keep [bounded Wasm fallback](docs/runtime-support.md#node-targeted-wasm).
The first planned experimental npm release uses the full declared package
matrix and protected alpha path on `next`. The local pair is ineligible.

### Evidence for a solo maintainer

Release readiness depends on reproducible engineering evidence. The
[application protocol](docs/implementation/08-application-acceptance.md)
replaces tester recruitment and application adoption quotas at every stage.
One maintainer may build the applications and run the evaluation. Require
independent numerical references, blind AI integrations and monitored
published releases. Preserve protected approvals and triage every reported
defect. External feedback is optional. Make no claim of independent human
validation, adoption or production experience from these results.

## `v0.1` support contract

### Runtime and deployment

- Node.js <!-- ndarx-claim: node-target-majors -->22.x or 24.x<!-- /ndarx-claim --> are the only target JavaScript runtime majors for the
  initial contract. `engines` is exactly <!-- ndarx-claim: node-engine-range -->`>=22 <23 || >=24 <25`<!-- /ndarx-claim -->, and source plus retained
  native/Wasm coverage exercise both LTS lines.
- The napi-rs native addon is the primary execution backend.
- WebAssembly is a Node.js fallback built with `wasm-pack --target nodejs`.
- Windows, Linux, and macOS native packages are intended release targets under the exact architecture and OS/libc floors in [`docs/runtime-support.md`](docs/runtime-support.md), subject to the retained clean-install and application gates.
- Browsers, Deno, Bun, edge workers, mobile environments, and GPU execution are not supported by `v0.1`.

### Final `v0.1` target dtypes

- `bool`
- `int8`, `int16`, `int32`
- `uint8`, `uint16`, `uint32`
- `float32`, `float64`

The implementation contains additional dtype labels, but their presence is not a support guarantee:

- `float16` remains experimental until its operations, promotion, and round-tripping are evidence-backed.
- `int64` and `uint64` remain experimental until JavaScript `BigInt` versus lossy `number` behavior is explicit and tested.
- `complex64` and `complex128` are not Tier-1 arithmetic dtypes until scalar representation, promotion, ufunc, reduction, FFT, and linalg behavior are coherent.
- Structured, object, string, datetime, timedelta, and masked dtypes are out of scope for `v0.1`.

The list above is the final `v0.1` target, not a blanket promise for
<!-- ndarx-claim: planned-alpha-version -->`0.1.0-alpha.1`<!-- /ndarx-claim -->. The first alpha deliberately stages dtype support:

- `float64` is the primary arithmetic, reduction, joining, and linear-algebra
  dtype;
- `float32` has bounded typed interchange, view, arithmetic, reduction and
  rank-2 matrix roles in the Tier-1 manifest. Numerical acceptance remains
  open and both application defaults are still Float64.
- `bool` is supported only for the explicitly recorded construction, mask,
  predicate, and comparison-result roles;
- integer index and shape results are supported only where their exact scalar
  representation and overflow behavior are recorded; and
- every other real dtype remains experimental until its declared
  operation-by-layout matrix has direct evidence.

An alpha operation must reject a dtype combination that is outside its
contract. Routing unsupported integers through lossy floating-point traversal
is not an acceptable experimental fallback. Beta must either complete the nine
real-dtype target above or deliberately narrow the final `v0.1` contract before
the beta API freeze.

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

Before alpha, the package root must contain only this supported contract,
product diagnostics, and the types required to use them. Broad prototype APIs,
private analogues, and placeholders belong behind an explicit
`ndarx/experimental` entry point and must not patch supported array prototypes
as a side effect of importing `ndarx`.

As a temporary pre-alpha safety boundary, one logical array or newly allocated
result is limited to 1 GiB. Checked shape, stride, offset, and byte-size
arithmetic rejects overflow and larger requests before allocation. This limit
is a product constraint for now, not a claim that allocating 1 GiB will succeed
on every host.

If migration from NumPy files is prioritized, real `.npy`/`.npz` interoperability takes precedence over adding shallow aliases for more NumPy names.

## Compatibility policy

NumPy <!-- ndarx-claim: numpy-oracle-version -->2.2.6<!-- /ndarx-claim --> is the initial behavioral reference because the checked-in cross-validation fixture set was generated with that version. This pins the test oracle; it does not imply whole-library compatibility with NumPy 2.2.6.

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
- pinned hosted Miri, AddressSanitizer, fuzz, format, lint, Rust, native, Wasm, TypeScript, compatibility, documentation, and audit checks pass on the exact candidate SHA;
- the supported root and `ndarx/experimental` surfaces are mechanically separated, and every supported runtime export, method, and type maps to the public contract;
- the exact documented preprocessing workflow, including nested construction and axis statistics, is composed entirely of contracted records;
- known integer layout, overflow, weak-scalar, and reduction-exactness failures are fixed or the unsupported combinations are rejected explicitly;
- every alpha operation/dtype/layout/axis/error cell has direct compatibility and native/Wasm evidence, rather than inferring support from one passing C-contiguous `float64` case;
- supported TypeScript declarations contain no `any` at the public boundary and describe scalar-versus-array results accurately;
- the exact npm tarballs install and execute on the declared Node/platform matrix, with each runtime artifact included exactly once;
- backend choice and small-array dispatch do not change public semantics or concrete array identity;
- release authority is bound to the validated candidate; the one-time `alpha.1` package-bootstrap mode is protected, [maintainer-assisted](docs/assisted-bootstrap.md), and cannot authorize any later version; the ordinary post-bootstrap path requires OIDC; and npm prerelease and withdrawal/forward-fix behavior is rehearsed;
- current getting-started, architecture, compatibility, testing, benchmarking, and release documentation matches the checkout; and
- [A5](docs/implementation/08-application-acceptance.md#p45-verify-the-evidence-before-promotion)
  passes telemetry, ML preprocessing and financial time-series applications
  on the unexpired A4 bundle across Windows 11 and Linux, both Node majors,
  native and bounded Wasm. Two isolated AI sessions complete different
  blind tasks against hidden reference checks. The promotion path verifies
  the approved evidence digest. No severity-0/1 issue remains open.

After publication, alpha is considered validated only after registry installs
pass, trusted-publisher records exist for all eight packages, the maintainer
has logged out and cleared assisted approval state, and [seven consecutive days of
recorded checks](docs/implementation/08-application-acceptance.md#a6-and-m7-observe-real-releases)
pass without an open severity-0/1 issue. `0.1.0-alpha.2` is the first
required OIDC-only release. Passing the alpha gates establishes a testable product boundary. It does not imply a stable
API or general NumPy replacement.

## Beta exit criteria

`0.1.0-beta.1` freezes the `v0.1` feature contract. It additionally requires:

- at least three validated alpha releases through the production pipeline,
  including two OIDC-only releases starting with alpha.2,
- the [six-application matrix](docs/implementation/08-application-acceptance.md#p45-verify-the-evidence-before-promotion)
  on one published alpha and again on the beta candidate, across Windows,
  Linux and macOS on Node 22 and 24, bounded fallback on both majors and
  fresh blind tasks on the beta candidate,
- 30 consecutive days of recorded registry and application checks without
  an open severity-0/1 issue on the selected published alpha,
- the final dtype, promotion, casting, scalar, reduction, error, platform, and
  interchange contracts represented by machine-readable evidence;
- a written SemVer and deprecation policy, with upgrade tests from the supported
  alpha surface;
- trusted short-lived publication authority for every package, automated
  post-publish health checks, third-party notices, and an exercised
  withdrawal/forward-fix procedure; and
- protected, comparable performance and bounded-memory baselines on a
  controlled host.

## Release candidate and stable exit criteria

Freeze the contract before RC. Require the full beta checks on the actual
RC and again on the final package set, documented upgrade and rollback
drills, tested version and publishing rules, explicit approval, registry
verification and no open severity-0/1 issue. Follow [the post-beta
procedure](ROADMAP.md#after-beta). A prerelease cannot authorize `latest`.
Keep quantitative claims limited to measured configurations.

[The product plan](plan.md) owns execution order. [The roadmap](ROADMAP.md)
retains milestone evidence and release criteria.
