# ndarx developer documentation

Start with [Getting started](getting-started.md) for a runnable example
or [Development and CI](development.md) for a change to the library.
The [product contract](../PRODUCT.md) defines supported behavior.
The [execution queue](../plan.md#execution-queue) sets priorities.

## Find the right reference

| Task | Guide | Source of truth |
| --- | --- | --- |
| Port a numerical workflow | [API reference](api-reference.md), [limitations](alpha-limitations.md) | [Supported exports](../js/index.ts) and [public contract](public-api-contract.json) |
| Check NumPy semantics | [Compatibility policy](compatibility.md) | [Tier-1 evidence](tier1-compatibility.json) and [fixture runner](../tests/crossval/alpha-fixture-runner.ts) |
| Trace a call from JS to Rust | [Architecture](architecture.md#request-flow) | [Ownership map](architecture.md#ownership-map) |
| Check a backend or deployment target | [Runtime support](runtime-support.md) | [Loader](../js/loader.ts) and [adapter capabilities](adapter-capabilities.json) |
| Change a kernel, dtype or view | [Implementation guides](implementation/README.md), [storage invariants](storage-invariants.md) | [Core](../crates/core/src/) and [safety tests](testing.md) |
| Test repeated work and failure recovery | [Worker validation](worker-validation.md) | [Batch example](../examples/batch-preprocessing/README.md) and [client tests](../examples/batch-preprocessing/client.test.mjs) |
| Regenerate fixtures, contracts or reports | [Validation dependencies](validation-dependency-map.md) | [Update sequence](validation-dependency-map.md#required-update-sequence) |
| Compare implementations | [Benchmarking](benchmarking.md) | [Measurement rules](../plan.md#establish-where-ndarx-earns-a-place-in-node) |
| Check local tarballs | [Package checks](development.md#package-checks) | [Standalone consumer](../examples/preview-consumer/README.md) |

## Porting from NumPy

Start with the supported `ndarx` root. Check the argument, dtype, layout
and error behavior for each operation. The [generated inventory](compatibility-matrix.md)
also includes experimental analogues. A matching name alone cannot establish parity.

| Common task | What to check |
| --- | --- |
| Bring in typed data | Choose `fromFloat64Array`, `fromFloat32Array` or `fromInt32Array` and supply the shape. Use `fromUint8Array(bytes, shape)` for Float64 or pass `'float32'` as the third argument. Both preserve 0–255 exactly. Imports own a snapshot. Synchronize shared writers before importing. |
| Slice, transpose or broadcast | Views can keep the full parent allocation alive. Check the consumer's layout requirements before materializing a copy. |
| Compute a projection | Check both input dtypes and shapes. Use the [batch example](../examples/batch-preprocessing/README.md) for conditioning and summary statistics. |
| Compare statistics | Check the axis, population or sample convention and precision. Use independent analytical checks for [extreme scales](development.md#preprocessing-at-extreme-scales). |
| Return results to JavaScript | `toTypedArray` returns an owned copy in logical order. For Float32 or Float64 pixels, `toUint8ClampedArray(array)` exports directly to owned bytes, rounds ties to even, maps NaN to zero and saturates to 0–255. |

When timing a large Wasm `fromUint8Array` → `matmul` pipeline, include
the first use of the result. Wasm can defer the Float64 multiplication
until export. If you need both floating values and pixels, read the
floating values first to [avoid a second multiplication](storage-invariants.md).

Large Wasm Float64 matrices can also defer row subtraction, division
and transpose copies. Time the complete calculation. See
[matrix ownership](storage-invariants.md#large-wasm-float64-matrices)
for when copies share immutable inputs and when work can repeat.

The [experimental entry point](../js/experimental.ts) installs prototype
extensions and exposes wider signatures. Keep experiments isolated from
supported-root tests. Its private persistence formats and DLPack analogues
do not establish NumPy file or DLPack interoperability.

## Interpreting past results

- [Preview evidence](developer-preview.md) covers specific local artifacts.
  [Native memory experiments](native-memory-ownership.md) record workload,
  platform, peak RSS and lifetime tradeoffs.
- [Release progress](development.md#release-progress) identifies the
  revisions in the [candidate ledger](alpha-candidate-evidence.md).
  Public distribution remains on hold.
- [Roadmap](../ROADMAP.md) describes release criteria.
  [Plan history](../plan-history.md) retains earlier decisions.

## Where to document a change

Update the guide that owns the behavior in the same change as the code.
Put reproduction commands beside the relevant checks and measurements
beside their revision and environment. Link to those sections from the
queue. Keep the [generated API](api-reference.md) and inventory under
their generators. Run the [documentation checks](development.md#required-local-checks)
after changing headings, examples or contract data.
