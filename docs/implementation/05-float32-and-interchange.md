# P5: complete a second dtype, then justify interchange

Read [the common guide](README.md). P5.0 froze precision rules and P5.1
delivered [owned interchange](../developer-preview.md#p50p51-float32-contract-and-owned-interchange).
P5.2 exists with [H receipts](../developer-preview.md#p52-float32-numerical-pipeline).
The [focused numerical repair](../developer-preview.md#numerical-repair-2026-12-12) passed locally. [P5.3](../developer-preview.md#float32-application-workloads-2026-12-12)
passed the local installed and ordinary native controls. Requalify both
modes together at source freeze. P5.4 remains
deferred until a real file boundary is needed.

## P5.0 Freeze a dtype contract before implementation

**Status (2026-10-26): DONE — design/decision only.** The
[frozen contract](../competitive-improvement-plan.md#frozen-float32-slice-contract--2026-10-26)
owns result/accumulator/scalar/mixing/layout/error rules. Its separate 110-case
NumPy2.2.6 reference is a frozen source oracle, not runtime evidence by itself.
Its promoted equivalents were executed as part of P5.2's 257 numerical cases.

The original design audit established these boundaries. P5.2 implemented the
bounded numerical kernels, and the 2026-11-15 audit reopened their large-input
acceptance. Application modes and their acceptance remain pending.

- P5.1 adds `SupportedTypedArray` Float32Array and the private adapter pair
  `fromFloat32Array`/`toF32TypedArray`, plus bounded supported views/export.
- P5.2 preserves Float32 reduction/statistics result and accumulator precision.
  Retain this implemented contract while repairing large-input accuracy.
- `blas.rs` now has genuine dense rank-2 SGEMM without f64 input/work arrays.
  Output retains an owned f32-to-byte copy. P5.3 halved transferred bytes
  in the local schedule. Peak RSS fell by less than half and batch time rose.

Owners: `js/{dtypes,supported-array,stable-api,interop,loader,index}.ts`,
`src/lib.rs`, `crates/wasm/src/lib.rs`, core `{ndarray,dtype,ufunc,reduce,stats,
blas}.rs`, public/adapter/Tier-1 contracts, fixture/type owners from P2.

Completed design/regression instructions: maintain the owning contract with one row
per import, export, arithmetic, unary, reduction, variance/std and matmul family:
input types, output dtype, accumulator dtype, weak JS scalar rule, mixing rule,
layout scope, error behavior and exact NumPy fixture IDs.

Frozen default: same-Float32 arithmetic/view/matmul/export stays Float32. NumPy
default Float32 accumulation is selected, not wider statistics with a final cast.
Mixed Float32/Float64 arrays reject consistently in runtime/types. A weak JS
scalar rounds to f32 first, including overflow/underflow; do not infer that rule
from the current f64 scalar kernels. Keep these choices recorded and tested.
Unexpected Float64 promotion of normalization violates the intended
vertical slice; an intentional alternative requires revising that product goal.

Generate cancellation-sensitive, badly scaled, overflow/underflow/subnormal,
NaN/Inf/signed-zero expectations with the pinned correctness oracle. Choose
operation-specific tolerance from the existing dtype-aware comparator plus
explicit error analysis; never loosen a global tolerance to make cases pass.

Exit: no unresolved result/accumulator/mixing rule for the slice. If choosing a
rule requires a new public compatibility trade-off, record the alternatives and
request a decision; do not proceed by deleting `FLOAT64_ONLY` everywhere.

## P5.1 Owned Float32 ingress, views and export

**Status (2026-10-26): DONE locally — exact G native/fallback installs on Node22/24, 12 direct NumPy cases and eight ordinary native export controls.**

Current owners: `NdArray::{copy_f32_into,to_f32_vec}` in core, adapter
`from_float32_array`/`to_f32_typed_array`, loader intrinsic input snapshot,
stable view guards and dtype-preserving declarations. Regression tests live in
`tests/spec/float32-interop.test.ts` (including all 12 direct NumPy view cases),
the shared runner, public type tests and core allocation instrumentation.
Native export fills JS-owned bytes directly; Wasm has a Float32 staging vector.

Completed checklist (retain as regression requirements):

- [x] Added Float32 import/export in both adapters and stable capability/type/
  export declarations matching P5.0. Raw methods remain private.
- [x] Checked byte length and owned copies; tested offset subarrays, scalar/empty
  shapes, detached input, hostile metadata/shape snapshots, oversized shapes,
  independent repeated exports and transfer of only the exported JS buffer.
- [x] Enabled audited Float32 reshape/transpose/slice/broadcast and copy/list
  capabilities; tested view/copy ownership and logical C-order export on both
  adapters. Arbitrary backend prototypes remain hidden.
- [x] Extended existing fixture construction to create real Float32 inputs and
  run 12 direct NumPy cases, rather than relying on a Float32 tolerance label.
- [x] Validated exact installed G packages on Node22/24 native/fallback and all
  eight native Float32/Float64 ordinary export controls. No whole-application
  Float32 or ordinary-Wasm lifetime claim follows.

Tests: `tests/spec/{dtypes,dtype-promotion,alpha-public-api,
alpha-direct-evidence,view-semantics}.test.ts`, shared crossval runner and
`tests/types/public-api.ts`. Use P1 allocation instrumentation where applicable;
don't claim native Float64 export work automatically optimizes Wasm/Float32.

Exit: honest owned import/view/export semantics on native and Wasm before kernels
are promoted. Preserve Float64/Int32 contracts and error codes.

## P5.2 Implement arithmetic, statistics and matmul vertically

**Focused numerical repair passed locally on 2026-12-12.** The earlier
10,000-element `1e8` case now returns zero variance in both engines. Keep
the [repair suite](07-numerical-correctness.md) and the 257 promoted cases.
P5.3 passed locally. Integrated qualification remains open.

Completed checklist (retain as regression requirements):

- [x] Implement same-Float32 binary/unary operations and P2 broadcast cases using
  existing kernels. Apply the frozen scalar/mixed rules at one owning boundary.
- [x] Implement all nine reductions and variance/std with the frozen f32
  accumulator/result precision, ddof and keepdims. Test constants, cancellation,
  nonfinite and degenerate counts; retain Float64/integer behavior.
- [x] Implement genuine Float32 rank-2 matmul with checked C/F/offset inputs and
  no full-sized f64 workspace. Preserve explicit unsupported-layout/dtype errors.
  A result cast cannot close this item.
- [x] Add an integrated root-imported test: Float32 typed input -> column means
  and std -> broadcasting normalization -> transposed correlation/projection
  -> Float32Array output. Check intermediate dtypes and all small outputs.
- [x] Promote passing NumPy fixtures and bounded randomized cases; preserve
  unaffected seeds. Add TypeScript positive/negative cases, update contracts,
  rebuild both adapters and validate source plus installed packages. Keep old
  Float64 checks passing.

The following owners and regression sequence describe the existing implementation.
Apply the repair guide's additional cases and closure requirements to numerical
acceptance.

- Read the frozen family table and
  `tests/crossval/float32-kernel-reference.json` first. Add actual Float32 input
  construction to the existing shared runner as each family is promoted; move
  only passing cases into the main generator/manifest. Never count the source-oracle
  reference file as runtime evidence or merely cast expected results.
- In core `ufunc.rs`, inspect scalar classification and all Float32 fast/generic
  paths. Round a weak JS scalar once to f32 before Float32 arithmetic, including
  overflow/underflow. In `js/stable-api.ts`, replace Float64-only guards for just
  the five selected binary/unary functions with one same-floating-dtype rule;
  preserve the mixed-array rejection and symmetric P2 shape rules. Update
  overloads without accepting a union that silently permits mixed arrays.
- In `reduce.rs`, change Float32 result/accumulator selection for the nine named
  reducers; retain integer behavior and all Float64 paths. All-axis JS numbers
  must contain an f32-rounded result. In `stats.rs`, use the frozen f32 two-pass
  mean/deviation/squared-sum path rather than the existing f64 path. Cover ddof,
  nonfinite/constant/high-offset/empty cases and actual reversed/zero-stride views.
  Do not reopen the rejected borrowed-owner optimization.
- In `blas.rs`, implement checked dense rank-2 f32 descriptors and true SGEMM
  (or the existing f32 GEMM dependency entry point). Reuse the C/F lock/lifetime
  discipline; disallow full-sized f64 input/work buffers. Preserve Float64
  vectors and equal-batch paths. Add allocation assertions for direct C/F/offset
  inputs and explicit errors for Float32 vector/batch/strided/mixed calls.
- Update both adapters only where dispatch requires it, then
  `js/{stable-api,supported-array}.ts`, public/Tier-1 contracts, positive/negative
  declarations, actual NumPy fixtures and the installed smoke together. Only
  after every intermediate dtype is checked should P5.3 examples begin.

Focused selection after sequential native/Wasm rebuilds:

```powershell
node scripts/run-vitest.mjs tests/spec/float32-interop.test.ts tests/spec/float32-kernels.test.ts tests/spec/dtypes.test.ts tests/spec/dtype-promotion.test.ts tests/spec/alpha-public-api.test.ts tests/spec/alpha-direct-evidence.test.ts tests/spec/reductions.test.ts tests/spec/linalg.test.ts tests/crossval/alpha-fixture-runner.test.ts tests/crossval/alpha-crossval.test.ts tests/crossval/alpha-randomized-crossval.test.ts
```

Repeat with `--force-wasm`; run core tests for changed kernels and common
contract/type/generated-document checks. Small fallback parity still does not
clear a long-run Wasm hold.

## P5.3 Prove useful complete workflows

**Implemented and checked locally on 2026-12-12.** See the
[measured application results](../developer-preview.md#float32-application-workloads-2026-12-12)
and [reproduction commands](../testing.md#application-precision-controls).
Float64 remains the default. The [current preprocessing step](../development.md#preprocessing-at-extreme-scales)
rescales and centers each column. Float32 computes statistics along axis 1 of `x.T.copy()` and
broadcasts on `x`. Summary statistics use `projected.T.copy()`. Both
examples enforce the [local worker limits](../runtime-support.md#node-targeted-wasm).
The cases below are regression requirements for changes and P4.1.

### Prove the formula first

1. Alongside the kernel regressions, select explicit tolerances for means,
   scales, standardized residuals, correlations, full projections and summary
   statistics. Base each on represented input, problem scale and error analysis.
   Check quantization separately. Enforce absolute bounds near zero. Cover
   constant-after-quantization columns, finite input becoming nonfinite after
   conversion, high offset, low spread, cancellation and the actual generators.
2. Use `generateRequest(1000000,8,8)` and the
   [four-pattern oracle](03-workers-and-lifetime.md#p3a3-validate-installed-behavior-and-uninterrupted-lifetime).
   The [December probe](../developer-preview.md#numerical-compatibility-and-usefulness)
   found a 71.0413 last mean instead of 70 on ordinary generated data with
   direct axis 0 reduction. Compare the repaired direct path with reducing
   `x.T.copy()` along axis 1, keeping `x` for standardization. Verify every
   output and all intermediate dtypes. Exercise the CSV data independently.
   The additional full copy is a candidate with an RSS cost. Retain it only
   with accuracy, allocation and ordinary-memory evidence. Keep the accepted
   Float64 CSV `standardized.T.copy()` unchanged.
3. Continue when the chosen formula and the focused P5.2 checks pass.
   Reject an approach outside budget. Keep the mode open if neither path
   works. A wider accumulator, narrower input contract or documented deviation
   requires explicit review and updated evidence. Do not hide an f64 conversion.

### Integrate and qualify

| Owner | Change and checks |
| --- | --- |
| `examples/preview-consumer/{analyze,run-worker}.mjs` and `analyze.test.mjs` | Carry explicit dtype through parser, options, CLI, worker and report. Check finiteness after conversion. Import as Float32, preserve dtype through centering, correlation and export. Keep the high-precision reference outside measured numerical work. Validate all eight columns and 64 correlation cells with named budgets. |
| `examples/batch-preprocessing/contract.mjs` and `client.mjs` | Merge [admission repair](03-workers-and-lifetime.md#reopened-batch-acceptance) first. Snapshot dtype once. Replace hard-coded eight-byte counts in `matrixBytes`, `generateRequest` and `validateResponse`. Select the matching constructor in inspection and cloning. Check all products before allocation, exact typed lengths, mismatched types, detached/shared inputs, 64 MiB limits and mixed-size queue accounting. |
| `compute.mjs`, `worker.mjs`, `client.test.mjs` and `soak.mjs` in that directory | Verify dtype, shape and finite values on full and four-vector summary responses. Transfer only owned buffers. Assert exact bytes, preserved caller ownership, same-generation recovery, cancellation and one active/one pending. Exercise the unchanged schedule with a separate Float32 budget. Report actual worker backend, dtype and GC mode. |
| Both example READMEs, `typecheck.mts`, `prepare-local.mjs`, `scripts/smoke-packed-{native,wasm}.mjs` and `scripts/alpha-workflow-smoke.mjs` | Carry the selected backend policy into executing workers. Update every explicit copy list for changed file dependencies. Exercise installed positive/negative cases on both majors and both backends within scope. |

At [integrated qualification](../../plan.md#one-qualification-pass), repeat
the existing native CSV and batch ordinary gates and their new explicit
Float32 counterparts. Compare matched application time, peak RSS, warm
growth and transfer bytes using actual installed applications. The current
[workflow diagnostics](06-performance.md) reject Float32. Keep unsupported
peer comparisons explicit. Noisy timing may remain inconclusive. Accuracy,
dtype, transfer and memory require passing observations. A smaller element
width is insufficient evidence of a speed or RSS improvement.

## P5.4 Optional real NumPy file interchange

**Status (2026-10-26): DEFERRED, not implemented — reopen only for a concrete Python-generated-file need. Experimental JSON I/O is not NPY.**

Start only if a concrete example needs a Python-generated file. Otherwise mark
DEFERRED with that condition; this does not block the Float32 slice or P4.

Read `js/p2-io.ts`: its `save/load` use `ndarx.save.v1` JSON and compressed
variants are not NumPy archives. Keep them experimental. The trusted-fixture
`tests/harness/npy-reader.ts` is not a safe public parser; do not export it.

First design a small byte-only API (proposed `decodeNpy(Uint8Array)` and
`encodeNpy(array)`) in a dedicated supported owner. No filesystem permissions or
path API in the parser. Planned bounded format: NPY1.0/2.0, Float64 and accepted
Float32 only, endian-aware reads and canonical little-endian C-order writes,
owned copies, exact one-array payload, no trailing bytes. Start by rejecting
F-order files explicitly; reordering is a separately tested extension. Set a
64-KiB header limit and retain global rank/size/overflow checks.

Reject object/pickle, structured/string/complex dtypes, NPZ, memory mapping,
unsupported versions, duplicate/missing keys and malformed headers. Never use
`eval`, dynamic code or an unrestricted Python-literal parser on the header.
Validate shape products/payload length before allocating, including enormous
dimensions combined with zero axes. Buffer slices may be unaligned.

Test scalar/empty/rank3, both byte orders, NaN/±0/±Inf, truncated/extra payload,
unsafe dimensions, bad magic/version/header lengths and input/output mutation
independence. Generate small checked-in files with pinned NumPy and test both
NumPy-write/ndarx-read and ndarx-write/NumPy-read; self-roundtrip alone is weak.
Reuse current fixture ownership, types/errors/docs and package checks.

Current Tier-1 validator caps operation records at 60; there are 58 after the
Float32 import. Audit new export/record mapping before adding aliases: two I/O
operations could consume the remaining records. Do not raise the cap merely to
silence a failing check; change inventory policy explicitly if genuinely needed.

Exit: the example demonstrates the boundary removed and malformed inputs fail
safely. A design or experimental JSON save passing is not supported NPY DONE.
