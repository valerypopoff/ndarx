# Numerical correctness repair

**Focused repair passed locally on 2026-12-12.** P2.3, P2.4, P3a and P5.2
still require integrated qualification. See the [results and limits](../developer-preview.md#numerical-repair-2026-12-12)
and [original failures](../developer-preview.md#code-and-plan-review-2026-12-12).
The steps below are regression requirements. Reproduce the old failures with
the earlier archives, never by overwriting a retained installation.

- `crates/core/src/accumulation.rs` owns grouping and traversal for both
  precisions. The December 16 correction below supersedes the original
  column rounding policy. Preserve the example-level safeguards.
- `gen_reduction_recipes` in `tests/crossval/generate_crossval.py` emits
  `reduction-recipes.json`. Its 17 cases run through the supported root in
  `tests/spec/reductions.test.ts`, independently of the 257 promoted cases.
- Keep the analytic application checks, the source and installed test split
  and the [ordinary controls](../developer-preview.md#numerical-repair-2026-12-12).
  Reuse the cases for P5.3. A passing translated Float32 signal test does
  not qualify a Float32 CSV or batch worker.

## Column statistics

On 16 December 2026 the [Node comparison](../node-landscape-2026-12-16.md#accuracy-can-change-the-choice)
exposed a case where reproducing NumPy's answer gave constant columns a
nonzero scale. The supported root now prioritizes the represented inputs
for `mean`, `nanmean`, `variance` and `std`. These are deliberate, documented
exceptions to the NumPy reference in [Tier 1](../tier1-compatibility.json).

| Input to a direct column reduction | Before | Corrected |
| --- | ---: | ---: |
| Population std, 100,000 copies of Float64 `1e16` | 26,848 | 0 |
| Population std, 10,000 copies of Float32 `1e8` | 6,807.609375 | 0 |
| Population std, Float64 `[1e16, 1e16 + 2]` | 1.41421356 | 1 |
| Population std, Float32 `[1e8, 1e8 + 8]` | 5.65685415 | 4 |
| Population std, 100,000 Float32 values of `1e6 + (i % 7) / 8` | 442.69019 | 0.24999844 |
| Mean, 250,000 cycles of Float32 `[94, 46, 62, 78]` | 71.04130554 | 70 |

Every axis uses the pairwise tree for these four statistics. Let `a` be
the first reading. If `a` is nonzero, all readings are finite and every
`abs(x - a) <= abs(a) / 2`, `shifted_center` sums the small differences
and divides by the count.
`nanmean` skips NaNs, including leading NaNs, and divides by the valid
count. If the shifted sum overflows, the helper divides each difference
before summing. Variance keeps the origin and mean difference separate
while squaring deviations. This preserves midpoints that would round
away in the public mean. This shifted path keeps the input precision.
The [optimized reader](../benchmarking.md#column-means-after-optimization)
checks up to eight positions starting at the first usable reading. This
lets common mixed-scale inputs reject translation immediately. Otherwise
each pairwise block checks eligibility while adding the differences.
Count missing entries only during this traversal. If a later value fails,
finish its block, discard the translated result and use the original
unshifted reduction over the entire line. A finite line whose residual
sum overflows still gets the separate divide-before-add pass.

The [Rust tests](../../crates/core/src/accumulation.rs) include an outlier
on the final reading, missing entries spanning block boundaries and an
overflowing shifted sum with a finite mean. Keep the [read budgets](../../crates/core/src/reduce.rs)
for both precisions. The 100K offset case now allows three full traversals
and sixteen initial reads for a mean and population variance together.
This bound applies to the specified fixture. Leading NaNs, late rejection
and residual overflow have different costs.

### Exceptional means and sample grids

Other inputs first use unshifted arithmetic with pairwise grouping.
When the sum is nonfinite, [finish_mean](../../crates/core/src/accumulation.rs)
rereads that line once. Divide each value by the next power of two at
least as large as the valid count, accumulate with a compensated Float64
sum and rescale before rounding to the input dtype. This bounds partial
sums without allocating a second array. It recovers zero after cleaning
two positive and two negative infinities to the largest finite values.
Real infinities still propagate, opposing infinities yield NaN, and only
`nanmean` skips NaNs. Apply the same rule to column centers and projected
energies. A projected value whose square itself overflows can still yield
infinite energy.

For `linspace` keep both finite endpoints exact when there are at least
two samples. If the span overflows, weight both endpoints independently.
When both endpoints are within twice the smallest positive normal Float64
of zero, compute integer weights in units of the smallest subnormal and
round exact halfway results to the even index. For tiny steps farther from
zero, rescale the span to avoid rounding the step prematurely. The [regression cases](../../tests/spec/finite-means.test.ts)
cover both directions and an off-center zero crossing.

Sums
and NaN-skipping sums keep their own layout-specific order. Consequently
`mean(x)` can differ from `sum(x) / x.size`. Extremely small or large
squared deviations can still underflow or overflow. The public mean
still rounds to the input dtype, so normalization should keep the
[application conditioning](../development.md#preprocessing-at-extreme-scales).

Keep the 17 NumPy recipes, including the original slow-axis values.
The independent center and spread use Python `math.fsum` on differences
between the represented readings. For two identical maximum finite
Float32 inputs the six affected mean and spread fixtures retain NumPy's
infinity under `numpyExpected` and require the finite constant or zero.
The unmodified NumPy reference remains in `float32-kernel-reference.json`.
Exercise the [focused commands](#focused-implementation-gate) and the
[precision controls](../testing.md#application-precision-controls).
Also run the batch proof with `direct` in place of `conditioned` to test
the original slow axis without the application's transpose or translation.

**Windows checks on December 16.** Node 22.22.3 and 24.15.0 each passed
the direct batch, conditioned batch and conditioned CSV controls with one
million rows on native and scalar Wasm. In a separate Node 22 native
diagnostic, subtracting the unconditioned Float32 CSV mean still missed
61,501 checks. The maximum standardized-value error was about 2.42e-6,
versus 3.45e-7 with conditioning. Keep the conditioned workflow.
The probes use fresh processes and provide no repeated Wasm memory guarantee.

The [installed smoke](../../scripts/alpha-workflow-smoke.mjs) checks a
constant column next to one alternating between adjacent represented
values. The expected population scales are zero and half the step. For
100,000 values of `1e12 + i % 7`, compute the variance from 14,285 full
cycles of offsets 0 through 6 and a tail of 0 through 4. The old fixture
used deviations from a rounded absolute mean. The independent result is
3.9999499975 with the same absolute tolerance of 1e-12. The corrected smoke
passed on the local Windows packages under Node 22.22.3 and 24.15.0 with
native, scalar Wasm, SIMD and relaxed SIMD. Preserve these cases when
[reducing the cost of the extra scans](../development.md#cost-of-column-statistics).

## Decide what each test measures

Establish two expected results before changing a kernel.

1. **Library compatibility** uses NumPy 2.2.6 on identical represented values,
   shape, strides, dtype, axis and ddof. Record actual NumPy rounding, including
   layout differences. Keep the existing tolerances, signed zero, nonfinite,
   dtype and error rules. The frozen Float32 pipeline uses f32 accumulators.
2. **Preprocessing accuracy** uses exact counts, four-row analytic projections
   or independently centered high-precision arithmetic. For finite input use
   a small residual `d[i] = x[i] - origin`, then compute the reference mean of
   `d` and the sum of squared residuals about that mean with accurate summation.
   Evaluate normalization in centered coordinates. Quantize the input to its
   requested dtype first. Check the effect of input quantization separately.
   Compare spreads, standardized values and outputs directly. Relative
   tolerance on a large mean can conceal an error larger than the spread.

**When they disagree**, retain both values. The applications must reject
constants and deliver accurate supported tasks. They may choose a better
supported formula or layout independently of the library's NumPy result.
For a kernel that cannot meet both goals, keep the existing parity tests,
demonstrate the specific conflict and record a proposed bounded deviation
or support limit for review. Resolve it in the Tier-1 manifest, direct tests
and user docs before claiming the affected behavior. Never silently change
the public precision contract, widen a tolerance or treat an inaccurate
reference as proof of usable normalization.

## Reproduce the three audit cases

The oracle used `C:\Python314\python.exe` with NumPy 2.2.6. Verify the interpreter
and NumPy version before regenerating expectations. All three inputs fit the
current supported dtype, shape and layout contracts.

Run this JavaScript against the current built root. Installed-package checks
use `require('ndarx')` in the installed consumer.

```js
const np = require('./dist/index.js');
const constant64 = np.fromFloat64Array(
  new Float64Array(100000).fill(1e16), [100000]);
const spread64 = np.fromFloat64Array(
  Float64Array.from({ length: 100000 }, (_, i) => 1e12 + (i % 7)), [100000]);
const constant32 = np.fromFloat32Array(
  new Float32Array(10000).fill(1e8), [10000]);
for (const input of [constant64, spread64, constant32]) {
  console.log(input.dtype, np.variance(input), np.std(input));
}
```

| Case | Observed variance | NumPy 2.2.6 variance | Acceptance implication |
| --- | --- | --- | --- |
| 100,000 Float64 values of 1e16 | 720815104 | 0 | Artificial standard deviation of 26848 for constant input |
| 100,000 Float64 values of `1e12 + (i % 7)` | 5.530145090579986 | 3.99995000269413 | Approximately 38.26% variance error |
| 10,000 Float32 values of 1e8 | 64 | 0 | Exceeds the existing Float32 absolute tolerance of 1e-6 |

The pre-repair audit also observed 11.55% Float64 variance error for 100,000 values of
`1e9 + (i % 7) * .001`. At one million elements, this case and the 1e12 case
exceeded 190% error. Retain these larger cases in renewed acceptance.

`runPreprocessProjection(new Float64Array(100000 * 8).fill(1e16), 100000)`
accepted constant columns and returned eight standardized means of 1. The
preview consumer's `referenceStatistics` also accepted that input and reported
standard deviation 26848. Both observations require application regressions.

## Add failing regressions before changing kernels

Use `tests/spec/{reductions,nan-reductions,float32-kernels}.test.ts` and
`tests/crossval/{generate_crossval.py,alpha-fixture-runner.ts,alpha-crossval.test.ts}`.
Represent large inputs by a short deterministic recipe and compact expected
results with generation provenance. Extend the existing fixture reader only
where required. Prove selected IDs execute through the supported root. Update
the exact-count assertions, including the current 257-case Float32 check,
when adding promoted records. Correct the Float64-only layout text on
`variance` and `std` in `docs/tier1-compatibility.json` against direct evidence.

Start with this small set. Add one discriminating case per additional dispatch
path instead of a full cross-product of sizes, views and options.

| Failure or boundary | Required check |
| --- | --- |
| Three global cases above | Reproduce with native and scalar Wasm, then compare to the pinned values. Add `[1,n]` axis 1 with and without keepdims. |
| Actual column reduction | Repeat each row across eight C-order columns. Test axis 0 and a corresponding fast axis. NumPy itself returns 720815104 and 46343544 for the Float64 and Float32 constant columns here. Record both references. Verify application rejection without depending on returned std. |
| Cancellation | Tile `[1e16,1,-1e16,2,3,4,5,6]` 32 times as Float64. Local sum/mean 448/1.75, NumPy 640/2.5, exact 672/2.625. Compare `nansum` and `nanmean` on the same data and with NaNs. Include reverse and an axis case. |
| Zero ties | Compare Float64 `min` and `max` on `[+0,-0]` and reverse with `Object.is`. Check NaN variants against their own oracle. Preserve first-index semantics for arg reductions. |
| Grouping | Include 8191/8192/8193 and a non-power-of-two length for Float32. Exercise Float64 lengths around the 65,536 chunk and 100,000 dispatch thresholds in `crates/core/src/tuning.rs`, default/no-default core and single/multiple workers. Existing exactly summable patterns alone cannot expose order sensitivity. |
| Layout and domain | Cover transpose/F, offset, stepped, reversed and zero-stride sources. Assert actual strides and source preservation. Include ddof 0/1, singleton, empty, NaN, infinity and signed zero. Keep existing error deviations. |
| Workflow | Include the million-row generated batch and the varying columns in the [December review](../developer-preview.md#numerical-compatibility-and-usefulness). Require valid low-spread signals to survive. |

Keep the existing Float32 `rtol=1e-5` and `atol=1e-6` for the active numerical
fixtures. Supply the explicit comparison policy for scalar cases, whose results
carry no array dtype. Preserve Float64's existing fixture policy. Application
budgets belong to their own tests.

## Repair the owning numerical paths

Work in `crates/core/src/{reduce,stats,float32}.rs` and their existing tests.
Inspect every affected path before choosing the smallest shared correction.

- Start with `reduce.rs` global sum/mean, NaN variants and zero ties. Trace
  `sum_f64`, the typed-slice macro, parallel chunks, generic views,
  `reduce_axis0_2d_f64` and strided lines. Different orders explain why a
  correct scalar mean does not guarantee correct column centering. Test before
  sharing helpers. Preserve NaN handling, identities and index tie rules.
- Repair the Float64 internal mean and squared-deviation sum in `stats.rs`
  across `variance_f64_slice`, `var_axis` and `var_axis_contiguous`. Check
  normalization with the public mean and std together. Avoid a global
  `E[x²] - E[x]²` shortcut. Keep the existing strided and allocation tests.
- Audit Float32 accumulation at the full reduction level, including iteration
  boundaries around 8192 elements. The current helper matches an inner pairwise
  pattern but its large-array result can differ materially from the reference.
  Correct sum/mean and derived variance/std as needed to meet the promised
  tolerance. Preserve f32 accumulators, rounding, results and every intermediate
  in normalization. Keep the frozen weak-scalar and mixed-dtype behavior.
- Reuse existing core helpers where they satisfy the required precision. Retain
  checked shape arithmetic, ordered storage locks, alias semantics and bounded
  allocation behavior. Run existing allocation regressions for affected paths
  and retain the current axis ownership strategy and native memory limits.

## Repair and validate the application boundary

Use `examples/preview-consumer/{analyze.mjs,analyze.test.mjs}`,
`examples/preprocess-worker.mjs`, its existing workflow tests and
`examples/batch-preprocessing/{compute.mjs,client.test.mjs}`.

1. First add the [100,000-row CSV regression](../developer-preview.md#application-and-delivery-checks)
   in `analyze.test.mjs`. Use a fresh consumer with those updated tests and
   the retained pair to capture the initial failure. Leave historical installs
   intact. Require the real bounded worker to reject the constant column for
   the right reason. A timeout or install error fails this test. Include a
   valid large-offset, low-spread control that must succeed. Check rejection
   in the preview consumer, preprocessing recipe and persistent batch worker.
   Include a constant column among otherwise varying columns.
2. Repair `referenceStatistics` and the batch test oracle. Check both against
   independent results, retaining NumPy disagreements. Apply the same challenge
   to `benchmarks/workflow-cases.mjs::preprocessOracle` before using its
   results for performance comparisons. Keep the oracle independent of ndarx.
3. Verify the constant-column guard from the represented source values as well
   as the finite-scale checks. Test valid low-spread data to preserve legitimate
   normalization. Check standardized means, scales, projected values and summary
   statistics in both full and summary batch modes.
4. Exercise a valid request after a rejected batch and retain queue, copying,
   transfer, cancellation and worker-lifetime regressions. Preserve the current
   Float64 application defaults. Preserve the P5.3 opt-in Float32 modes.

## Focused implementation gate

Capture the failure before editing and the result after the smallest repair.
Run the corresponding core and allocation tests in both configurations.
Serialize native, scalar Wasm and TypeScript builds. With only scalar Wasm
present, run these selections on the affected source.

```powershell
node scripts/run-vitest.mjs tests/spec/reductions.test.ts tests/spec/nan-reductions.test.ts tests/spec/float32-kernels.test.ts tests/crossval/alpha-crossval.test.ts tests/spec/alpha-consumer-workflow.test.ts
node scripts/run-vitest.mjs --force-wasm tests/spec/reductions.test.ts tests/spec/nan-reductions.test.ts tests/spec/float32-kernels.test.ts tests/crossval/alpha-crossval.test.ts tests/spec/alpha-consumer-workflow.test.ts
npm run test:preview-consumer
npm run compat:validate
```

Exercise the example tests with the intended backend in isolated processes
as well. Verify the actual tier/flavor. Include formatting, configured Clippy,
fixture freshness, types, generated docs and affected ownership checks. A
material allocation change needs its affected ordinary control immediately.

Repeat the [P5.3 application checks](05-float32-and-interchange.md#p53-prove-useful-complete-workflows)
after numerical changes. An unresolved failure blocks the affected path.
Keep the worker admission regressions when changing request sizes.
P2.5 and P4.0 are independent.

## Close with fresh implementation evidence

At [integrated qualification](../../plan.md#one-qualification-pass), collect
the full suites on Node 22/24 native and scalar Wasm, process parity and
fresh packed tests. Repeat the global, axis, cancellation and application
regressions in installed consumers, including constant rejection and recovery.
Run the original ordinary native memory, export and repeated-application
controls on the same bytes. Record commands, source, hashes, backend/flavor
and limitations in the existing preview record. Close each affected card
only after these results pass. Keep Wasm long-running acceptance separate.
