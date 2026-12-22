# Compatibility contract

Development inventory updated 2026-12-23. The [unsigned 1074a92 archives](development.md#release-progress)
passed the 21-pair matrix. This checkout adds [grouped axes, paired reads
and integer inputs](getting-started.md#group-sensor-batches-in-the-development-checkout).
The [normalization and selection workflows](getting-started.md#normalize-rows-and-standardize-features)
add view operations, coordinates, stable sorting, quantiles, integer
filtering and explicit nullable JSON. Run the [workflow differential check](../tests/crossval/check_array_workflows.py)
alongside the original suite. These extensions need fresh package qualification. The separate
[NumPy comparison](../tests/crossval/check_developer_fit.py) covers
grouped reductions and coordinate lists without changing fixture counts.

For features shared with 1074a92 see [array inspection and interchange](getting-started.md#inspect-and-return-results)
and [numeric NPY files](getting-started.md#exchange-numpy-files). Typed
construction, matching-shape constructors, strided lists, Float32 vectors
and Buffer exchange have direct backend tests. Only the mapped fixture cases
inside each record carry a NumPy parity claim.

ndarx has three contract views with different purposes:

1. [`public-api-contract.json`](public-api-contract.json) is the exact supported-root export and declaration inventory. It also records members and source dependencies that are forbidden from the stable entry.
2. [`tier1-compatibility.json`](tier1-compatibility.json) is the release-facing, evidence-backed behavioral contract for the narrow operation families defined in [`PRODUCT.md`](../PRODUCT.md). Only a `parity-tested` record in this manifest may be described as NumPy-compatible, and only within its declared arguments, dtypes, layouts, errors, backends, and deviations.
3. [`compatibility-matrix.md`](compatibility-matrix.md) is a generated broad inventory of NumPy names and related ndarx exports. Its `analogue exists` count is a namespace inventory, not a compatibility percentage.

The Tier-1 contract takes precedence whenever the two views appear to disagree.

## Current Tier-1 milestone

The current manifest contains <!-- ndarx-claim: tier1-operation-count -->142<!-- /ndarx-claim --> operation records.

| Status | Count | What the count establishes |
|---|---:|---|
| `parity-tested` | <!-- ndarx-claim: parity-tested-count -->67<!-- /ndarx-claim --> | The record's narrow scope is backed by checked-in NumPy <!-- ndarx-claim: numpy-oracle-version -->2.2.6<!-- /ndarx-claim --> fixtures and both native and forced-Wasm test paths. |
| `supported subset` | <!-- ndarx-claim: supported-subset-count -->50<!-- /ndarx-claim --> | Direct ndarx behavior tests exist, but mapped NumPy fixture evidence or full option coverage is incomplete. |
| `intentional analogue` | <!-- ndarx-claim: intentional-analogue-count -->25<!-- /ndarx-claim --> | A JavaScript/Node-specific API serves a similar purpose with deliberately different semantics. |
| `exists` | 0 | No root operation relies on export presence alone. |
| `stub` | 0 | No Tier-1 operation is currently represented only by a placeholder. |
| `unsupported` | 0 | Out-of-scope broad APIs are documented below rather than counted as Tier-1 operations. |

These counts describe the declared scope. The
[December repair](developer-preview.md#numerical-repair-2026-12-12)
adds 17 compact, large-input cases without expanding the supported API.
Some sequential column statistics agree with NumPy while showing a false
spread on constant data. The [numerical guide](implementation/07-numerical-correctness.md)
requires both layout-specific NumPy comparisons and separate application
accuracy checks. The final `v0.1` dtype and option matrix is still open.

The supported `ndarx` root is now a separate enforcement boundary. Its <!-- ndarx-claim: runtime-export-count -->143<!-- /ndarx-claim -->
runtime exports and <!-- ndarx-claim: type-export-count -->35<!-- /ndarx-claim --> type-only exports are snapshot-checked across CommonJS,
ESM, and generated declarations. The same contract records all <!-- ndarx-claim: supported-array-member-count -->24<!-- /ndarx-claim --> supported
array properties and methods with their kind, scope, and compatibility link.
Every operation maps to a compatibility record; the remaining values and
members are explicit metadata, observations, types, errors, or diagnostics.
Presence-only, placeholder, private-protocol, and broad analogue exports are
available only from `ndarx/experimental` unless promoted with exact evidence.
The supported workflow includes nested `array(...)`, axis `std(...)`,
broadcasting arithmetic, and copy-based TypedArray/Buffer interchange.

The six [Float64 workflows](development.md#float64-workflows) are supported
Node-specific operations. Import them from `ndarx`. Existing experimental
imports resolve to the same functions. Scoped methods retain the limits
of the underlying kernels.

The supported `createRng` factory uses its own reproducible simulation
sequence and accepts explicit unsigned 32-bit identifiers. The experimental
`default_rng` and `random` keep their existing separate behavior. See
[seeded simulation](development.md#seeded-simulation) for the algorithm.

TypeScript signatures are not the only guard. `js/stable-api.ts` enforces the
manifest's operation-specific dtype, value, shape, layout, option, and arity
roles for plain JavaScript consumers before delegating to the broad
implementation. Arrays returned by the supported root are exact facade proxies
with blank null-prototype targets, one shared receiver-sensitive 23-member
prototype, frozen/cached metadata snapshots, and a non-constructible `NdArray`
instance token. The root does not patch the raw backend prototype. Raw arrays
from `ndarx/experimental` are accepted only when the loader has recorded their
identity in a private `WeakSet`; stable backend access uses captured original
getters and methods on those trusted receivers rather than mutable prototype
lookups or forgeable `instanceof` checks. A private unwrapping handshake still
permits deliberate mixed-entry calls. Unsupported dtype roles fail as
`NdarxError` with code `NDARX_E_DTYPE`.

Nested input data, shapes, index lists, option objects, and two-array join
containers are detached into plain snapshots and each accepted value is read
once before validation and dispatch. Native and Wasm therefore consume the same
already-validated values even when a caller supplies changing accessors.
Backend, JavaScript, and validation failures are normalized to `NdarxError`;
normalization guards reads of hostile `message` and `code` accessors so a
secondary thrown value cannot escape instead.

Reduction and statistics options are separate closed structural types as well
as separate runtime key allowlists. Reduction options explicitly forbid a
defined `ddof`; statistics accept only `ddof: 0 | 1`. Both support `keepdims`
only with an axis; all-axis forms retain number return kinds and reject it.
Explicit `undefined` is treated as omission in both layers. This keeps
variables typed as `ReduceOptions` or `StatsOptions` from crossing into the
other family when they may carry a value that the runtime rejects.

[`norm` and `rms`](development.md#vector-norms-and-root-mean-square) accept
the reduction options on floating ndarx arrays. Raw floating typed
vectors support only the single-argument scalar form. The norm is
Euclidean, with all entries flattened when no axis is specified.

The final `v0.1` dtype list is not an implied Cartesian promise for the first
beta. Each operation records the exact dtype roles it supports. Unsupported
integer arithmetic must be rejected until typed, layout-independent overflow
and reduction semantics are proven; it must not silently fall back through a
lossy floating-point traversal. [Beta criteria](beta.md) define the evidence gates.

## Numeric execution contract

This section describes the shared Rust-core behavior exercised through the
experimental surface. Integer arithmetic remains outside the supported root
until individual dtype/layout cells are promoted into the Tier-1 manifest.

Integer arithmetic has one Rust-core semantic owner. When a binary ufunc's
promoted result is an integer dtype, `add`, `subtract`, `multiply`, and `power`
operate on exact integer values and wrap modulo the result dtype width. The
same kernel is used for C-contiguous arrays, transposes, negative-stride views,
broadcast operands, JavaScript-number scalars, `out=`, and in-place calls.
Concretely, an N-bit result retains the low N bits modulo `2^N`; unsigned
results expose that bit pattern directly and signed results interpret it as
two's-complement. Promotion chooses N before arithmetic, so changing layout or
selecting `out=` cannot change the overflow result. Integer exponentiation uses
modular exponentiation (`x**0`, including `0**0`, produces the dtype's encoding
of one).
Integer true division continues to produce `float64`. Integer power rejects a
negative exponent before exposing or copying a partial result, with stable core
code `NDARX_E_INTEGER_NEGATIVE_POWER`.

A JavaScript `number` is a weak integer only when
`Number.isSafeInteger(value)` is true. Fractional values, unsafe integral
values, NaN, and infinities are weak floating scalars; an integer array is
therefore promoted deliberately instead of silently absorbing an inexact
integer. Native and Wasm adapters call the same core classifier.

Integer reductions do not accumulate through `f64`:

- sum, nansum, mean, and nanmean use checked exact integer sums;
- product uses a checked exact integer product;
- min, max, nanmin, nanmax, argmin, and argmax compare exact integer values;
- axis reductions encode an exact result directly into the declared result
  dtype and reject an out-of-range result instead of wrapping it implicitly;
  and
- a full reduction returned as a JavaScript `number` is rejected when its
  integer result lies outside the safe-integer interval.

Without an explicit dtype override, sum, nansum, and product widen bool and
signed 8/16/32-bit inputs to `int64`, widen unsigned 8/16/32-bit inputs to
`uint64`, and retain 64-bit input dtypes. Mean and nanmean produce `float64`;
min/max retain the input dtype; argmin/argmax produce `int64`. Checked
accumulator overflow and failure to fit that selected output dtype are errors,
not modular reduction. Empty-input identities retain the existing reduction
contract. Integer mean/nanmean also require the checked sum to enter the safe
JavaScript-integer interval before division; a future rational-to-f64 path may
accept additional cases whose quotient is representable. The beta rejects
these cases deterministically.

The stable core code for an unsafe scalar result, accumulator overflow, or
result-dtype range failure is `NDARX_E_INTEGER_REDUCTION_RANGE`. The native and
Wasm adapters preserve the bracketed code in the error message, and the
supported facade exposes it through `NdarxError.code` while retaining the
backend error as `cause`.
`int64` and `uint64` array extraction remains experimental, so an exact 64-bit
axis result is not a promise that conversion through `toF64Array()` is lossless.
Unsupported integer cells must remain outside the supported manifest until their
full dtype/layout/error evidence is recorded.

## Status vocabulary

The validator accepts exactly the six statuses from the product contract:

| Status | Meaning |
|---|---|
| `exists` | A related ndarx export exists; no parity promise. |
| `supported subset` | Documented arguments or behaviors are intentionally narrower. |
| `parity-tested` | The declared scope has direct NumPy fixture and backend evidence. |
| `intentional analogue` | Similar purpose with deliberately different semantics or format. |
| `stub` | Placeholder or diagnostic surface; not an implementation. |
| `unsupported` | Outside the current contract. |

Do not use `implemented` as a Tier-1 status. It does not say which arguments, dtypes, layouts, errors, or backends were tested.

## Evidence model

Every manifest record identifies:

- its public ndarx API and corresponding NumPy surface;
- the supported scope, arguments, dtypes, layouts, errors, and execution backends;
- known deviations;
- concrete test files plus source markers that prove the referenced tests still exist; and
- the backends on which that evidence is expected to run.

Every `parity-tested` record additionally maps to:

- concrete IDs in [`tests/crossval/fixtures.json`](../tests/crossval/fixtures.json);
- the fixture groups and operation dispatch keys those IDs must belong to;
- the supported-root fixture runner in [`tests/crossval/alpha-crossval.test.ts`](../tests/crossval/alpha-crossval.test.ts), which imports only `js/index.ts`; and
- both the native and forced-Wasm runners declared at the top of the manifest.

The manifest's `randomizedReference` additionally maps every current
`parity-tested` API exactly once into one of eight bounded randomized families.
It owns the PCG64 seeds, <!-- ndarx-claim: randomized-case-count -->462<!-- /ndarx-claim -->-case total, per-API budgets, allowed scenarios,
rank-three and operand/record limits, generator, checked-in corpus, and stable-root test. The
randomized cases reuse the same closed fixture group/operation vocabulary as
the direct evidence. Each pair must occur on one of that API's selected direct
fixture IDs; declaring a group and operation separately does not authorize
their Cartesian product. Fixed comparison policies reject tolerance widening,
with nested, integer, and index results remaining exact. The cases broaden inputs inside the declared subset; they do
not replace the named fixture IDs or expand an operation's dtype, rank, layout,
option, or error contract.

The fixture metadata pins NumPy 2.2.6 as the current oracle. That version applies to the checked scope only; it is not a claim of whole-library NumPy 2.2.6 compatibility.

## Validation

Run the manifest validator directly:

```bash
npm run compat:validate
```

Check the supported export/declaration graph and public type cases:

```bash
npm run build:ts
npm run api:check
npm run typecheck:public
```

Run its negative-path tests in one-shot mode:

```bash
npm run test:ci -- tests/spec/tier1-compatibility-manifest.test.ts tests/spec/randomized-alpha-corpus.test.ts
npm run test:crossval:randomized
npm run test:crossval:randomized:wasm
node scripts/check-alpha-backend-parity.mjs
```

CI runs the validator in the compatibility job before checking the generated broad inventory and compatibility drift.

When only broad-inventory statuses or notes change, regenerate without remeasuring benchmarks:

```bash
node scripts/generate-compat-matrix.mjs --inventory-only
```

Run the generator without `--inventory-only` only when intentionally refreshing the benchmark snapshot. Benchmark commands must remain non-interactive as required by the repository agent instructions.

Validation fails when:

- an operation uses a status outside the six-value vocabulary;
- an API is declared more than once;
- the manifest leaves the 40–87 operation range, including raw finite filtering;
- a referenced evidence file or test marker does not exist;
- a fixture ID, group, or operation key is missing or mismatched;
- a fixture file uses a different NumPy version from the manifest;
- a `parity-tested` record lacks NumPy fixtures or native/Wasm backend evidence;
- a parity API is missing or duplicated in the randomized family map;
- randomized schema/seed/count/order/scenario or budget metadata drifts;
- a family seed is reused, an expected-result record is malformed, a rank exceeds three,
  a group/operation pair lacks selected direct evidence, or a comparison tolerance is widened;
- either fresh backend omits or changes a randomized logical observation.

Validation proves that evidence links are structurally live. It does not infer semantic parity from test names, global test counts, or export presence; reviewers must still judge whether the declared scope matches the assertions and fixtures.

## Updating compatibility evidence

When behavior changes:

1. Update or add the relevant native/Wasm behavior test.
2. Install `requirements-fixtures.txt`, then generate or review NumPy fixtures when making a parity claim. `npm run fixtures:generate` emits the unchanged direct corpus and the manifest-bounded randomized corpus with exactly NumPy 2.2.6; CI regenerates both with the hash-locked CPython 3.12 Linux environment in `requirements-fixtures-ci.txt` before accepting them.
3. Narrowly update the corresponding manifest record, including deviations and supported errors.
4. Run the validator and focused tests.
5. Run the full native and forced-Wasm suites when the change affects shared semantics.
6. Update this document and other owning developer documentation in the same change.

Promote a record to `parity-tested` only when its fixture IDs exercise the exact scope stated in the record. Conversely, downgrade a record immediately when an implementation, backend, or fixture no longer establishes that scope.

## Explicitly non-compatible broad surfaces

The generated broad inventory now records the following honestly:

- `fromfile` is unsupported; `fromstring` is not file I/O.
- `datetime64` and `timedelta64` are unsupported dtypes. JS Date helpers are separate analogues.
- `save`, `load`, `savez*`, `loadz`, and `NpzFile` use private ndarx JSON/gzip formats and are not `.npy`/`.npz` interchange.
- `memmap` is a throwing stub and memory mapping is outside `v0.1`.
- `to_dlpack` and `from_dlpack` copy through a private JavaScript object and are not DLPack.
- `array_api` is a metadata placeholder; ndarx has not established Array API conformance.
- `info`, `source`, and `lookfor` are placeholders rather than NumPy introspection implementations.

These names are experimental-only. Their presence under
`ndarx/experimental` must not be converted into a compatibility claim.

The experimental indexing helpers are implemented in `js/p2-indexing.ts`; the historical
`js/p2-core.ts` path is retained only as a deep-import compatibility barrel. This ownership split
does not promote any indexing helper into the supported root or change its compatibility status.

The first experimental construction/grid slice is implemented in `js/p2-array.ts`; `p2-core.ts`
retains the deep-import compatibility barrel for those names. This ownership split covers
conversion/layout, dimensionality, spacing, index/grid, and Vandermonde helpers only. It does
not promote them into the supported root or change their compatibility status; the remaining
array helpers stay in `p2-core.ts` until separately characterized and extracted.
The experimental `p2Array` namespace routes through `p2-array-compat.ts` so those deferred
names remain available without adding a `p2-core.ts` dependency to the extracted domain.

The characterized experimental elementwise, logical, comparison, and bitwise helpers now live
in `js/p2-ufunc.ts`; `p2-core.ts` retains only the deep-import compatibility re-exports and the
shared `ComplexArray` type. Their domain-local map helpers are private to
`p2-ufunc-internal.ts`. This extraction does not promote any ufunc into the supported root or
change its compatibility status; the remaining sorting and miscellaneous long-tail helpers remain
in the compatibility barrel until separately characterized.

The characterized statistics surface now lives in `js/p2-stats.ts`; `p2-core.ts` keeps only the
deep-import compatibility re-exports. This covers unique, quantiles and NaN reductions,
histograms, covariance/correlation, axis reductions, counting helpers, `sortComplex`, and the
experimental flattened `partition`/`argpartition`/`lexsort` helpers without promoting any of them
into the supported root. The private range helper in
`p2-stats-internal.ts` is not an experimental namespace export. The flattened partition helpers
reject non-safe-integer `kth` values and use the same total order as the domain's other numerical
sorting helpers: finite values first, `-0` before `+0`, and NaN last.

The root exposes [one-dimensional fft, ifft, rfft and irfft](development.md#one-dimensional-fourier-transforms)
for contiguous Float64 vectors. `fft` and `ifft` also accept full split complex pairs.
`irfft` requires a split one-sided spectrum and the original sample count. The experimental
entry point keeps broader implementations in `js/p2-fft.ts`, including
multidimensional transforms, real/Hermitian helpers, frequencies and
shifts. Deep imports from `p2-core.ts` retain their compatibility exports.

The public [reduced QR](development.md#reduced-qr-decomposition)
returns two Float64 factors. The experimental `linalg.qr` entry point
shares its core implementation and finite-input checks.

The public [reduced SVD](development.md#reduced-singular-value-decomposition)
returns three Float64 arrays. Check the spectrum against NumPy and use
matrix identities for the factors. The experimental `linalg.svd`
entry point remains available.

The characterized experimental linear-algebra and `einsum` surface now lives in
`js/p2-linalg.ts`; `p2-core.ts` retains only the deep-import compatibility re-exports. This
extraction covers LU/eigen, contractions, norms, matrix/tensor helpers, `einsum`, and the linalg
diagonal helper without promoting them into the supported root or changing their compatibility
status. The owner keeps optional eig/vdot/vecdot kernels and deterministic JavaScript fallbacks
behind the same experimental boundary; the fallback shared with polynomial roots is private to
`p2-linalg-internal.ts`.

The characterized experimental persistence and text-I/O surface now lives in `js/p2-io.ts`;
`p2-core.ts` retains only the deep-import compatibility re-exports. This extraction covers the
private JSON/gzip save/load analogues, text/regex readers and writers, iterator/function/string
construction helpers, lazy archive wrapper, and intentional `memmap` stub without promoting them
into the supported root or changing their compatibility status. These formats remain ndarx-owned
analogues and are not NumPy `.npy`/`.npz` interchange.

The first characterized miscellaneous iteration/runtime surface now lives in `js/p2-misc.ts`;
`p2-core.ts` retains only deep-import compatibility re-exports for `FlatIter`, `nditer`,
`ndindex`, broadcast iterators, `i0`, buffer-size controls, and `show_runtime`. The experimental
`p2Misc` namespace routes through `js/p2-misc-compat.ts`, preserving the remaining long-tail
helpers and re-exporting the sorting-owner partition helpers and stacking-owner composition
helpers while this incremental extraction continues. This ownership split does not promote any
miscellaneous helper into the supported root or change its experimental compatibility status.

The experimental `block`, `dstack`, `columnStack`, `rowStack`, `vsplit`, `hsplit`, `dsplit`, and
`unstack` helpers are owned by `js/p2-stack.ts`. The compatibility barrel and `p2Misc` preserve
their historical function identities, including recursive `block` assembly, dimensional stack
normalization, split rank guards, and `unstack`'s index-axis fallback. They do not imply a new
supported API or a public `p2Stack` namespace; supported `concatenate` and `stack` keep their
existing ownership.
