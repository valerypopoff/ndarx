# ndarx Product Contract

Last reviewed 2026-12-21

## Product statement

ndarx provides dense CPU numerical arrays for Node.js, with familiar NumPy semantics and no Python runtime.

The primary user is a Node.js backend developer who needs array construction, transformation, indexing, aggregation, and linear algebra inside an existing JavaScript or TypeScript service. The initial product is for numerical and data-preprocessing workloads, not for reproducing the complete Python scientific ecosystem.

Judge the product by whether a developer can install it, express a useful
workload through the supported API, trust the result and see a repeatable
benefit over the alternatives for that workload. The [goal review](docs/node-readiness-2026-12-14.md)
tracks the original objectives. The release criteria below determine
whether a version can ship.

## Current release posture

**0.1.0-beta.1 is the intended first public release. It is unpublished.**
Use the [beta criteria and recovery procedure](docs/beta.md) and
[execution queue](plan.md#execution-queue). Public alpha releases are
out of scope. Prior rehearsals and approvals are historical. They grant
no authority over the beta. The supported root is for evaluation and
`ndarx/experimental` carries no stability promise.

### Evidence for a solo maintainer

Release readiness depends on reproducible engineering evidence. The
[application protocol](docs/implementation/08-application-acceptance.md)
replaces tester recruitment and application adoption quotas at every stage.
One maintainer may build the applications and run the evaluation. Require
independent numerical references and blind AI integrations. Monitor
actual releases after publication. Preserve protected approvals and triage every reported
defect. External feedback is optional. Make no claim of independent human
validation, adoption or production experience from these results.

## `v0.1` support contract

### Runtime and deployment

- Node.js <!-- ndarx-claim: node-target-majors -->22.x or 24.x or 26.x<!-- /ndarx-claim --> are the only target JavaScript runtime majors for the
  initial contract. `engines` is exactly <!-- ndarx-claim: node-engine-range -->`>=22 <23 || >=24 <25 || >=26 <27`<!-- /ndarx-claim -->, and source plus retained
  native/Wasm coverage exercise all three LTS lines.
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
<!-- ndarx-claim: planned-release-version -->`0.1.0-beta.1`<!-- /ndarx-claim -->. The first beta supports these roles.

- `float64` is the primary arithmetic, reduction, joining, and linear-algebra
  dtype;
- `float32` has bounded typed interchange, view, arithmetic, reduction and
  rank-2 matrix roles in the Tier-1 manifest. [Local application checks](docs/developer-preview.md#float32-application-workloads-2026-12-12)
  passed for telemetry and preprocessing. Both default to Float64. Repeat
  both precisions on the hosted packages.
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

The [compatibility manifest](docs/tier1-compatibility.json) defines the supported operations across these families.

- array construction from nested values, TypedArrays, and Buffers;
- shape, strides, copy, reshape, transpose, flatten, and contiguous conversion;
- basic, boolean, and fancy indexing;
- broadcasting;
- synchronous Float64 scopes, reusable destinations and fused signal and sensor processing;
- arithmetic, scalar and array comparisons, Float64 clipping and selected unary ufuncs;
- reductions and common descriptive statistics;
- concatenate and stack operations; and
- `dot` and `matmul`.

The exact list lives in the machine-validated
[`docs/tier1-compatibility.json`](docs/tier1-compatibility.json) manifest. An
exported function is not Tier-1 merely because it appears in the broad
generated inventory.

The beta package root must contain only this supported contract,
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

The [alpha campaign](plan.md#archived-alpha-campaign) is closed without
publication. Its rules remain available for the original candidate records.
No number of published alphas is required for the first beta.

## Beta exit criteria

[First beta criteria](docs/beta.md#acceptance-before-launch) govern
`0.1.0-beta.1`. Freeze the recorded dtype roles and API, verify the
same eight archives on all supported targets and Node versions, require
two fresh blind integrations and close all blocking issues. Release
approval is a separate decision bound to the reviewed artifact identities.
Require post-launch monitoring before promotion. Any rebuilt archive
requires a new rehearsal.

## Release candidate and stable exit criteria

Freeze the contract before RC. Require the full beta checks on the actual
RC and again on the final package set, documented upgrade and rollback
drills, tested version and publishing rules, explicit approval, registry
verification and no open severity-0/1 issue. Follow [the post-beta
procedure](ROADMAP.md#after-beta). A prerelease cannot authorize `latest`.
Keep quantitative claims limited to measured configurations.

[The product plan](plan.md) owns execution order. [The roadmap](ROADMAP.md)
retains milestone evidence and release criteria.
