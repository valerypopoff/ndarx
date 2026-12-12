# P2: make Float64 formulas compose

Read [the common guide](README.md). Prerequisite: P0/P1 control and ownership
regressions pass. Implement these slices separately, then close the integrated
workflow. Do not remove every `FLOAT64_ONLY` or contiguity guard in one pass.

P2.0–P2.2 retain their local status. P2.3 reductions and P2.4 application
checks passed the [December repair](../developer-preview.md#numerical-repair-2026-12-12)
locally. Preserve [the numerical controls](07-numerical-correctness.md). The
accepted CSV copy and the rejected optimization remain recorded below.
P2.5 is implemented. Preserve its coverage at P4.1.

## P2.0 Freeze the scope and repair fixture coverage first

**Status (2026-10-26): DONE locally — bounded contract and actual-view fixture construction in both runners.**

The implemented contract is deliberately bounded:

| Family | Add in P2 | Preserve or exclude |
| --- | --- | --- |
| Matmul | Rank-2 Float64 C/F-contiguous and transpose views, either operand | Existing vector/C rank-3 equal-batch cases stay supported; no new arbitrary-stride, mixed-rank or singleton-batch promotion |
| Broadcasting | Symmetric trailing-dimension broadcasting for array operands of ranks 0–3, five existing arithmetic functions and six comparisons | Preserve already accepted equal-shape higher ranks; no universal rank-3 guard. Arithmetic keeps existing view support; comparisons keep current C/recorded zero-stride layout limits. Preserve JS-scalar arithmetic rules; no two-scalar arithmetic or scalar comparisons |
| Reductions | Audited Float64 transpose/F, offset, stepped/reverse and zero-stride views for existing operations | Preserve current C-contiguous ranks; no new multi-axis, `where`, `out` or `initial` options |
| Shape | Contiguous Float64 array-method reshape through rank 3, one inferred `-1`, matching input/output rank limits | No new top-level reshape export. Preserve any accepted higher-rank case; non-contiguous reshape semantics are not widened |
| Options | `keepdims` for already axis-capable reductions and axis variance/std; `ddof: 0 \| 1` for variance/std | No axis means existing scalar result; all-axis `keepdims` stays rejected; argmin/argmax remain scalar-only |

Do not mistake the new-case rank bound for the global allocation rank bound of
64. Add a high-rank accepted equal-shape regression before changing binary shape
validation: construct a rank-64 singleton using
`fromFloat64Array(new Float64Array([1]), Array(64).fill(1))`, not the currently
rank-limited reshape method. A broader rank/layout policy requires an explicit follow-up, not
silent expansion during this packet.

Fixture owners:

- `tests/crossval/generate_crossval.py`: `gen_reshape`, `gen_binary_ufuncs`,
  `gen_comparison_ufuncs`, `gen_reductions`, `gen_matmul`, statistics/closure cases.
- `tests/crossval/randomized_alpha.py`: `_shape_layout`, `_binary_inputs`,
  `_elementwise`, `_reduction`, `_linalg`.
- `tests/crossval/alpha-fixture-runner.ts`: `runReshape`, `runBinary`,
  `runComparison`, `runReduction`, `runDotOrMatmul`, `runAlphaClosure`.
- Runner/corpus tests in `alpha-fixture-runner.test.ts` and
  `tests/spec/randomized-alpha-corpus.test.ts`; compatibility manifest/validator.

Original trap (resolved): reduction/matmul runners materialized contiguous inputs;
a fixture named "transpose" did not prove a view was used. Retain the validated operand
layout descriptor in the **existing** runner. Represent base data/shape and a
bounded transform (transpose, slice/reverse, broadcast), and construct that view
using the injected supported API. NumPy must apply the same transform to its
base. Reject malformed descriptors and transforms outside the fixture budget.
Do not build a parallel fixture engine or use experimental imports for parity.

Unit-test that the runner passes the intended shape/strides/values into the
operation, not a reconstructed contiguous copy. Forward approved `ddof` and
`keepdims` instead of hardcoding closure options. Keep existing fixture IDs and
unaffected randomized seeds; add scenarios/counts coherently in the owning
manifest. Rank-64 boundary cases belong in focused tests, not an unbounded
randomized corpus. Generate with the pinned 2.2.6 interpreter:

```powershell
python tests/crossval/generate_crossval.py
node scripts/run-vitest.mjs tests/crossval/alpha-fixture-runner.test.ts tests/spec/randomized-alpha-corpus.test.ts
npm run compat:validate
```

Exit: new layout/option fixtures actually invoke the intended supported path.
Generation failure or stale fixture metadata blocks promotion, not unrelated
existing tests. Test expected new cases as part of each slice; do not check in a
manifest declaring parity before its implementation passes.

## P2.1 Remove the mandatory transpose copy for matmul

**Status (2026-10-26): DONE locally for dense C/F API/kernel support. CSV application switch REJECTED on peak RSS; explicit copy retained there.**

Owners: `js/stable-api.ts::{matmul,requireSupportedMatmulShapes}`,
`crates/core/src/{blas,linalg}.rs`, existing native/Wasm binary adapter calls.
Read `tests/spec/linalg.test.ts` and stable direct/API tests before editing.

1. Replace only the relevant rank-2 C-only gate with the approved layout check.
   Retain dtype, contracted-axis, batch and byte-bound checks. Keep `dot`'s
   narrower contract unless separately covered and deliberately promoted.
2. Adapt existing backends rather than add a new one. Current `dgemm_backend`
   assumes row-major slices, and `matmul_2d_2d` materializes both inputs when
   its C-contiguous borrowing path fails. Add a checked C/F input-view descriptor
   carrying offset/leading strides, then adapt faer and portable GEMM inputs
   under held guards without full transpose copies. Preserve distinct-storage
   lock ordering and the shared-owner single-guard path. Audit `dgemm_auto`'s
   portable row splitting, which currently slices contiguous A rows. Optional
   OpenBLAS paths must still compile and handle the descriptor correctly or use
   an explicit correct fallback; do not claim their untested allocation benefit.
   Preserve alignment checks: unaligned byte storage needs the existing safe
   decoding/copy fallback, never an unchecked `&[f64]` reinterpretation.
3. Test C×T, T×C, T×T on non-square matrices, singleton axes, zero contraction,
   empty result, shared source owners, and unchanged input metadata/data.
   Only a pair of rank-2 operands gains C/F support; vector and rank-3 paths
   retain their original C rules. Reject rank-2 inputs that are neither C- nor
   F-contiguous, rather than rejecting by how a view was created (a degenerate
   slice can still be contiguous). Keep unsupported batch patterns rejected;
   low-level support alone does not widen the root.
4. Literal orientation check: for `x=[[1,2],[3,4],[5,6]]`, `x.T @ x` is
   `[[35,44],[44,56]]`. Also compare generated rectangular NumPy fixtures and
   `matmul(x.T.copy(), x)` as the old behavior control.
5. Use existing allocation instrumentation or a scoped allocation test to show
   whether full transpose materialization disappears. Document legitimate GEMM
   packing workspace separately. A removed facade copy is not proof if the
   backend allocates the same full copy internally.

Exit: root/native/Wasm values and ownership pass; exact layout promotion is
documented; no material regression of existing C/vector/batch cases.

## P2.2 Make binary shape validation symmetric

**Status (2026-10-26): DONE locally — five arithmetic/six comparison operations, rank-0–3 shapes; existing exclusions retained.**

Owners: `js/stable-api.ts::{requireRecordedBinaryShapes,makeBinaryUfunc}` and
comparison dispatch (the two old operand-order-specific broadcast helpers were removed);
`crates/core/src/broadcast.rs::{broadcast_shapes,broadcast_strides,broadcast_binary}`;
`crates/core/src/ufunc.rs`. Reuse core kernels and checked shape helpers.

1. Replace duplicated operand-order shape exceptions with one bounded rule for
   the newly supported cases, while retaining accepted higher-rank equal shapes.
   Ensure power and all six comparisons use it too. Comparisons produce Boolean
   arrays; do not accidentally run an arithmetic dtype result rule on them.
2. For each included operation, test `[2,3]` with `[3]`, `[3,1]` with `[1,4]`,
   and reverse operand order; `[2,1,3]` with `[1,4,1]` gives `[2,4,3]`.
   Test rank-zero array/matrix both ways, `[0,3]` with `[1,3]`, and `[2,0,3]`
   with `[3]`. Keep `[2,3]` with `[2]` and `[0,3]` with `[2,3]` invalid.
3. Use unequal values for subtraction/division/power. For example `[10,20,30]`
   minus `[[1,2,3],[4,5,6]]` must produce `[[9,18,27],[6,15,24]]`;
   reversing operands negates that result. Do not rely only on commutative Add.
4. Cover arithmetic's accepted transpose/reverse/offset/zero-stride inputs,
   shared owners, odd vector tails, special values and output-byte overflow.
   For comparisons this slice expands shapes, not layouts: preserve existing
   C/recorded zero-stride allowances and existing non-C rejections. Add direct
   rejection tests so the fixture runner cannot silently materialize excluded
   layouts. Broader comparison views require a later explicit promotion.
5. Keep row-broadcast allocation regressions and the global 1-GiB array guards.
   Remove obsolete tests only for the exact cells now supported; keep integer,
   unknown-option, excessive rank/size and unrelated API rejection tests.

Exit: stable-root fixture and direct tests establish the symmetric contract, not
just broad experimental broadcasting tests.

## P2.3 Reductions, sample statistics and reshape

**Focused statistics repair passed locally on 2026-12-12.** Preserve the
original view, keepdims, ddof and reshape checks. The
[repair guide](07-numerical-correctness.md) adds the large-input regressions.
Repeat at integrated qualification.

Owners: `js/stable-api.ts::{reduction,makeReduction,makeStatistic}` plus option
types/reshape validation (the separate keepdims wrapper was consolidated); `js/supported-array.ts`;
core `{reduce,stats,shape,ndarray}.rs`; native and Wasm stats adapter methods.
The raw adapters already accept axis/ddof/keepdims; verify their actual semantics
before widening the facade.

1. Remove only audited layout restrictions and pass approved options through.
   Snapshot options once; reject unknown keys/types, unsafe/fractional axes,
   unsupported corrections and all-axis keepdims with the established error
   categories. Update TypeScript overloads so return types follow runtime kinds.
2. Add keepdims to `min/max/prod/nansum/nanmean/nanmin/nanmax` axis forms beside
   existing sum/mean, plus axis variance/std. `[2,3,4]` reduced on axis1 must
   have `[2,1,4]` with keepdims; negative equivalent axes must agree.
3. Generate `ddof=0/1` expectations before coding degenerate cases. Existing
   empty-domain errors remain explicit deviations in this slice; nonempty
   insufficient-count results should follow pinned NumPy, including NaN versus
   infinity distinctions. Do not equate all `count <= ddof` results to NaN.
   If an existing `ddof=0` result conflicts with a new parity assertion, document
   and resolve the compatibility decision instead of silently changing it.
4. Test one-element/empty axes, all-NaN data, constants, infinities, high-offset
   low-variance values, transpose/reverse/offset/zero-stride inputs and unchanged
   source. For `[1,2,3]`, population variance is `2/3`, sample variance is `1`.
   Use oracle tolerances, not a large arbitrary epsilon that masks instability.
5. Extend the array method's input-rank check and `normalizeReshapeShape`'s
   output-rank check to the planned contiguous rank-3 cases. Do not add a free
   `reshape` export that the supported root does not currently have.
   Test scalar/vector roundtrip, `[24] -> [2,3,4]`, one inferred dimension,
   valid empty shapes, multiple `-1`, ambiguous zero inference and element-count
   mismatch. Preserve checked rank/size limits and existing sharing/copy rules.
6. Preserve the owning-copy axis reduction path and variance allocation tests.
   This is not permission to reintroduce the rejected borrowing optimization.

Exit: options/types/layouts agree, NumPy cases cover new semantics, intentional
deviations remain explicit, and normal native ownership remains healthy.

## P2.4 Integrate, regenerate and validate

**Focused application repair passed locally on 2026-12-12.** Preserve the
original types, fixtures, installed examples and ordinary native controls.
The reviewed source freeze remains open.

For each slice update `docs/{public-api-contract,tier1-compatibility,
adapter-capabilities}.json` where affected, `tests/types/public-api.ts`,
`docs/alpha-limitations.md`, generated API/compatibility docs and example docs.
The P2.1 direct-view replacement was implemented and tested, then rejected in
the CSV application on 2026-10-26 because ordinary sampled peak RSS rose as high
as 1,016 MiB. Keep `standardized.T.copy()` in that example as the accepted
production formula; the new transpose-aware matmul API remains supported.
Retain both experimental observations and this disposition in the preview
record. Reopen the example switch only with a concrete memory hypothesis and
the unchanged original gates; do not add dummy pressure to imitate the copy.

After sequential rebuilds, run these focused native tests and the same selection
with `--force-wasm`:

```powershell
node scripts/run-vitest.mjs tests/spec/alpha-public-api.test.ts tests/spec/alpha-direct-evidence.test.ts tests/spec/broadcasting.test.ts tests/spec/reductions.test.ts tests/spec/nan-reductions.test.ts tests/spec/linalg.test.ts tests/crossval/alpha-fixture-runner.test.ts tests/crossval/alpha-crossval.test.ts tests/crossval/alpha-randomized-crossval.test.ts
```

Run common contract/type/generated-document checks, core tests for changed
kernels, package smokes and the unchanged installed CSV/native memory controls
at packet completion. Measure composition/copy costs through [M2/M3](06-performance.md).
Wasm parity passing here does not close P3b. Mark only completed slices DONE;
the P2 row stays PARTIAL until installed centering/scaling/correlation/projection
works with the approved public contract.

## P2.5 Materialize supported views through the public API

**Implemented 2026-12-13.** See the [local evidence](../developer-preview.md#views-and-dependency-repair-2026-12-13).
Keep the following regression contract at freeze.

The audit found that `np.arange(10).getItem('::2')` exposes values
`[0, 2, 4, 6, 8]`, while its `.copy()`, `.flatten()` and
`np.ascontiguousarray(view)` calls rejected the view. Preserve these three
materialization entry points for already-supported Float64/Float32 view
layouts, using the existing core copy paths.

The owning code is in `js/stable-api.ts`, `js/supported-array.ts` and the
existing adapter calls into `crates/core/src/ndarray.rs`. Update the affected
public/Tier-1 contracts, direct fixtures, type tests and API documentation.
The scope is these three materialization operations.

1. Add failing supported-root tests for the stepped example and actual
   transpose/F, offset, stepped, reversed, zero-stride and empty views in both
   dtypes. Verify the view metadata before calling the operation.
2. Adjust only the relevant JS guards and declarations to reach the established
   core copy implementation. Confirm that checked shape, byte and allocation
   bounds apply to materialized outputs.
3. Compare values and C-order traversal with NumPy 2.2.6. `.copy()` retains the
   shape and dtype with independent storage. `.flatten()` returns an independent
   rank-1 array. `ascontiguousarray` follows its existing shape, dtype and
   contiguous-input identity/ownership rules, and materializes inputs that
   require a C-contiguous result. Assert source preservation and sharing behavior
   explicitly, including zero-stride views and empty arrays.
4. Run focused native/scalar-Wasm tests, existing copy/allocation controls
   and contract/type/generated-document checks. Show a concrete composition
   such as `np.ascontiguousarray(view).reshape([5,1])` on the ten-element
   stepped example. Verify that direct strided reshape still rejects and
   that conversion of an already contiguous array preserves its existing
   identity rule. Include the installed cases on Node 22/24 at
   [integrated qualification](../../plan.md#one-qualification-pass).

Close P2.5 when all three operations expose correct materialization for the
recorded layouts and dtypes, with matching contracts and installed evidence.
