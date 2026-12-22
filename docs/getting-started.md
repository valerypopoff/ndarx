# Getting started

## Install the beta

If you already have the verified local kit, follow the extracted
`ndarx-beta/README.md` in a disposable project copy. Run the verification
before installing and the backend check afterward. A mean of 20 confirms
the example. Without a kit, [work from source](#work-from-source).

**0.1.0-beta.1 has not been published.** The [qualified revision](development.md#release-progress)
passed its retained installation checks. New development changes need separate checks. The npm commands
in this section describe the intended public install. Use the
[checkout](#prerequisites) or [local archives](#run-outside-the-checkout) today.

After publication, start in a new Node.js project with `npm init -y`.
Run `npm install --save-exact ndarx@0.1.0-beta.1` and commit both
`package.json` and `package-lock.json`. Use `npm ci` to restore them.
No Rust, Python or external declaration package is needed by consumers.

```js
const { fromFloat64Array, nanmean, showRuntime } = require('ndarx');
const a = fromFloat64Array(Float64Array.of(18, NaN, 22), [3]);
console.log(nanmean(a)); // 20
console.log(showRuntime().backend.tier); // native or wasm
```

For ESM and strict TypeScript use the [first example](../README.md#install-and-run).
Run `node -p "require('ndarx').showRuntime()"` to inspect the installed version,
target, build identity and fallback reason. If native was expected, check
[the supported host and libc](runtime-support.md), clear `NDARX_FORCE_WASM`
and run `npm ci --include=optional` on the deployment host. Avoid copying
`node_modules` across machines. A fresh `npm ci --omit=optional` deliberately
uses the root Wasm runtime. Reject fallback for sustained large workloads.

On an integrity error stop, preserve the log and restore a trusted lockfile.
Use [recovery instructions](beta.md#rollback-and-recovery) before retrying.
An unavailable version before launch is expected. Never substitute an
unreviewed package or silently switch to a moving tag.

## Work from source

From the repository root, try `npm run recipes -- --find conditioning`,
`npm run recipes -- --find filterFiniteFloat64` or
`npm run recipes -- --list` with Node and npm alone. Each result identifies
compatible builds and links the original kit example when available.
Run `npm run recipes -- fit` after building to try the conditioning check.

### Match the recipe to your build

The development checkout, qualified archives and frozen kit share a version string.
From your app directory, inspect the installed package with
`node -p "require('ndarx').showRuntime().package.buildIdentity"`.
A revision starting with `1074a92` identifies the qualified source. All
nine recipes work there. A revision starting with `6909566` identifies
the earlier frozen kit. A null identity can occur on a modified checkout.
Use that checkout's own files. See the [bundling and deployment guide](deployment.md)
before packaging a service.

The [recipe index](api-reference.md#find-a-working-example) links both sets.
With the kit you can use today's `align`, `fit` and `rank` files directly.
For `repair`, `project`, `clean` and `filter`, copy the **frozen example**
into your TypeScript project. The kit has no camera or embedding recipe. The commands
under `npm run recipes` run in the source repository.

## Prerequisites

- Node.js <!-- ndarx-claim: node-target-majors -->22.x or 24.x or 26.x<!-- /ndarx-claim --> and npm.
- rustup. The committed `rust-toolchain.toml` selects Rust <!-- ndarx-claim: rust-toolchain-version -->`1.95.0`<!-- /ndarx-claim -->, including the required formatter and linter components.
- A native build toolchain for your platform. napi-rs documents the platform prerequisites when a compiler or linker is missing.
- `wasm-pack` only if you want to build and exercise the Node.js Wasm fallback.

Python is not required for ordinary TypeScript/Rust development. It is used
when regenerating the checked-in NumPy <!-- ndarx-claim: numpy-oracle-version -->2.2.6<!-- /ndarx-claim --> reference fixtures and when
running the canonical NumPy comparison report. Fixture work uses
`requirements-fixtures.txt`; comparison work uses the separate pinned
`benchmarks/requirements-comparison.txt` (NumPy plus threadpoolctl). See
[`benchmarking.md`](benchmarking.md) before interpreting comparison output.

## Build the native development runtime

From a checkout containing the examples, build the native addon and
TypeScript facade together. Use `npm run build` for release-speed measurements.

```sh
npm ci
npm run build:debug
node examples/array-apps/run.mjs signal 1
```

The generated signal has a 60 Hz peak. Expect `"tier": "native"` and
`"hz": 60` in the report. You can also run `node -p "require('ndarx').tier"`.

## Run outside the checkout

From the built repository, choose a new directory whose parent already
exists. Replace `rank` with any [recipe name](api-reference.md#find-a-working-example).

```sh
npm run create:app -- ../my-app rank
cd ../my-app
npm start
```

Expect `ndarx backend: native` during creation and a ranked array beginning
with `9, 103`. The project is private and uses strict TypeScript and Node ESM.
Edit `main.ts` and run `npm start` to recompile and run it. The recipe
asserts the sample answer, so update the assertions when changing the data.

The starter packs the built checkout and the current platform addon as
separate local archives. It installs them without publishing or linking
to the checkout. npm may fetch dependencies such as TypeScript. An ordinary
`npm install ndarx` cannot install this development revision.

To move the app locally, copy `vendor/`, `main.ts`, `tsconfig.json`,
`package.json` and `package-lock.json`. The archives are ignored by Git.
Run `npm ci --ignore-scripts --omit=optional` and `npm start` in the copy.
If an older starter fails with `Missing: ndarx-...@ from lock file`,
generate a new project from the updated checkout and copy your edited
source into it. Keep the new lockfile and its matching archives together.
Native archives require the same OS, architecture and Linux libc where
applicable. Recreate the app on another target or use Wasm.

For a Wasm-only app, install `wasm-pack` and run these commands in the
checkout after `npm ci`. This route skips the native addon build.

```sh
npm run package:loader
npm run build:wasm
npm run build:ts
npm run create:app -- ../my-wasm-app clean --wasm
```

Expect `ndarx backend: wasm` and two batches of cleaned readings.
If a build is missing, run the build commands in the **source checkout**.
For a failed installation, keep any edits and choose a fresh destination
when retrying. The starter refuses to overwrite existing directories.

## Choose an execution path

After building, pick a recipe from the
[task index](../README.md#choose-a-typescript-recipe). For example,
`npm run recipes -- repair` checks a two-channel sensor stream. Expect
two saturated frames and RMS values near 2.5 and 11.31 g.

In the development checkout, `npm run recipes -- camera` prints two
visible points then one. `npm run recipes -- project` shows a reusable
Float32 processor and relative Float64 centering. `npm run recipes -- fit`
tests conditioning and an independent holdout before predicting.

Choose based on where the data lives and what you need to keep.

| Starting point | Use | Ownership |
| --- | --- | --- |
| Flat interleaved samples already in JavaScript | Pass a typed array and the number of channels to [`rmsColumns`](#reduce-interleaved-sensor-samples) or [`nanToNumWithCounts`](../examples/recipes/repair.ts). | No matrix import. Shared input may require a snapshot. |
| A table you query repeatedly | Import once with `fromFloat32Array` or `fromFloat64Array`. [Borrow it](../examples/recipes/clean.ts) inside each job. | The import isolates the table from later input changes. Borrowing leaves it usable after the scope closes. |
| Several operations in one synchronous job | Use [`withFloat32Scope`](../examples/recipes/align.ts) or [`withFloat64Scope`](../examples/recipes/fit.ts) to manage temporaries. | Return `s.read(x)` for owned JS values or `s.keep(x)` for an independent ndarx array. Private handles expire on return. |
| A result consumed before the next job | Supply a separate output buffer where supported, as in [frame filtering](../examples/recipes/filter.ts). | The next write changes earlier views. Omit the destination if callers need independent results. |

For row-major input, four readings from two channels form two rows,
for example `[a0, b0, a1, b1]` with width 2 or shape `[2, 2]`.
Use Float32 when its precision is sufficient. The least-squares and
frame-filter recipes require Float64. Once values have been rounded to
Float32, widening cannot recover lost precision.

## Inspect and return results

The following examples use the **development checkout**. Import the
supported root with `import * as np from 'ndarx'`.

```ts
const x = np.array(Float32Array.of(1, 2, 3, 4, 5, 6), [2, 3]);
console.log(x);                      // NdArray<float32> shape=[2, 3] [1, 2, 3, 4, 5, 6]
console.log(x.T.tolist());           // [[1, 4], [2, 5], [3, 6]]
console.log(np.argmax(x, { axis: 1 }).tolist()); // [2, 2]
const scores = np.matmul(x, np.array(Float32Array.of(1, -1, 2)));
console.log(scores.toJSON());        // { dtype: 'float32', shape: [2], data: [5, 11] }
```

Node previews at most eight values and may label deferred computations.
`tolist()` reads up to three axes in logical order, including strided
columns and Boolean masks. The JS result is independent. JSON keeps the
shape even for empty arrays. `JSON.stringify(x)` accepts up to 4,096
values. Use `x.toJSON()` explicitly for up to 1,048,576 values. Both
reject NaN and infinities by default. In the development checkout,
`x.toJSON({ nonFinite: 'null' })` returns an independent snapshot with
each NaN and infinity mapped to null. If null means a missing reading in
your API, validate numeric inputs and check for overflow before mapping
results. Preserve the original missing-data mask so overflow in a measured
cell can be reported separately. JSON also turns negative zero into zero. Use
[NPY](#exchange-numpy-files) to keep special floating values or larger arrays.

`array(view, shape?)` snapshots a typed view. Float32, Float64 and Int32
preserve their type. A Uint8Array or Buffer supplies byte values widened
to Float64. For **encoded** floating data use native-endian Buffer exchange.

```ts
const bytes = np.toBuffer(x.T); // independent Float32 values in logical C order
const firstPair = np.frombuffer(bytes, { dtype: 'float32', offset: 0, count: 2 });
console.log(firstPair.tolist()); // [1, 4]
```

Offset counts bytes. Count selects elements. Both directions copy. A
request to add shapes `[2,3]` and `[4]` fails because the last dimensions
differ. Use three column offsets or two row offsets shaped `[2,1]`.
For mixed floating inputs, widen contiguous Float32 with `.astype('float64')`.
For a strided input copy it first. Widening cannot restore lost digits.

### Search embeddings off the event loop

Run `npm run recipes -- embeddings` or create an isolated project with
`npm run create:app -- ../my-search embeddings`. The [worker example](../examples/recipes/embeddings.ts)
normalizes a resident matrix and accepts up to eight queries per request.
Each query becomes a row. `np.argmax(np.matmul(queries, corpus.T), { axis: 1 })`
selects the first best match per row. Keep IDs in JS. Reject busy requests
before copying another batch. A zero vector fails and the next valid batch
still returns `up`. For large corpora allow four bytes per query per row
for the Float32 scores, plus inputs and runtime overhead. Compare close
matches with a Float64 reference when small margins matter.

## Prepare a table

This Node.js example keeps the target aligned with the selected rows.
The features remain in single precision throughout.

```js
const np = require('ndarx');
const raw = Float32Array.of(1, 2, 3, 4, 5, 3);
const x = np.fromFloat32Array(raw, [3, 2]);
const y = np.array([10, 20, 30]);
const keep = np.greater(x.getItem(':,1'), 2);
const features = np.clip(x.booleanMask(keep), 0, 4);
console.log(features.tolist());           // [[3, 4], [4, 3]]
console.log(y.booleanMask(keep).tolist()); // [20, 30]
```

For [large repeated batches](benchmarking.md#float64-preparation), let the
event loop run between jobs with `await setImmediate()` from
`node:timers/promises` in the outer async loop. Keep `np.clip` for a
result you will use in ndarx. If the last step is a JavaScript export,
you can instead bound the owned copy without a second result array.

```js
const out = np.toTypedArray(x.booleanMask(keep));
for (let i = 0; i < out.length; i++) {
  if (out[i] < 0) out[i] = 0;
  else if (out[i] > 4) out[i] = 4;
}
```

## Compress a sensor frame

Use `log1p` for small readings that could disappear when added to one.
Use `expm1` to reverse the transform within floating-point precision.

```js
import { fromFloat32Array, log1p, expm1, toTypedArray } from 'ndarx'

const frame = fromFloat32Array(Float32Array.of(0, 1e-12, 1, 500), [2, 2])
const compressed = log1p(frame)
const restored = toTypedArray(expm1(compressed)) // independent Float32Array
```

These functions also accept Float64. Each operation rounds its result
to the input dtype. Trigonometric functions use radians. `round` takes
one array and breaks ties toward the even integer, so 2.5 becomes 2
and -0.5 becomes -0. This also changes the old experimental behavior.

## Combine Float32 batches

Join consecutive frames along the first axis. Keep values in single
precision through clipping and export.

```js
const np = require('ndarx');
const frames = [Float32Array.of(1, 2, -1, 4), Float32Array.of(5, 6, 7, 8)];
const batches = frames.map(data => np.fromFloat32Array(data, [2, 2]));
const table = np.concatenate(batches);
const readings = np.toTypedArray(np.clip(table, 0, 7));
// Float32Array [1, 2, 0, 4, 5, 6, 7, 7]
```

Use `np.stack(batches)` to retain the batch dimension, or
`np.hstack(batches)` for additional channels from aligned rows.
All four joins, including `vstack`, require matching floating dtypes.
Widen explicitly with `.astype('float64')` if needed for a solver.

## Pick the strongest sensor in each frame

Reorder the channels, cap their readings and gather one winner per row.
Positions refer to the reordered columns. Ties favor the first column.
Filter missing rows first if a NaN should disqualify a frame.

```js
const np = require('ndarx');
const frames = np.fromFloat32Array(Float32Array.of(8, 0, 9, 1, 6, 2), [2, 3]);
const scores = np.clip(np.take(frames, [2, 0, 1], 1), 0, 7);
const best = np.argmax(scores, { axis: 1, keepdims: true });
console.log(np.toTypedArray(best)); // Int32Array [0, 2]
console.log(np.toTypedArray(np.takeAlongAxis(scores, best, 1))); // Float32Array [7, 6]
```

## Repair missing and saturated samples

When a sensor uses NaN for missing values and signed infinity for saturation,
preserve its sample positions and count each fault before replacing it.

```js
import * as np from 'ndarx'

const x = np.fromFloat32Array(Float32Array.of(NaN, 1, Infinity, -Infinity), [2, 2])
const high = np.countNonzero(np.isposinf(x)) // 1
const low = np.countNonzero(np.isneginf(x)) // 1
const affected = np.countNonzero(np.any(np.isinf(x), { axis: 1 })) // 1 frame
const repaired = np.nanToNum(x, { nan: 0, posinf: 16, neginf: -16 })
const samples = np.toTypedArray(repaired) // Float32Array [0, 1, 16, -16]
```

`nanToNum(x)` uses zero and the signed finite limits of the input dtype.
Choose physical limits explicitly before summing or squaring large values.
Finite samples, including negative zero, are unchanged. The result owns its
storage. For interleaved typed arrays, the [telemetry example](../examples/array-apps/repair-telemetry.mjs)
counts faults and repairs readings in one pass without building masks.

```js
const raw = Float32Array.of(NaN, 1, Infinity, -Infinity)
const out = new Float32Array(raw.length)
const report = np.nanToNumWithCounts(raw, 2, { posinf: 16, neginf: -16 }, out)
// report.values === out. nanCount, posinfCount, neginfCount and infiniteRows are all 1.
```

Omit `out` for a fresh array. Reuse it only after consumers finish with
the previous result. Supply a separate, non-shared buffer with matching
precision and element count. Each row must contain exactly `width`
samples. Rows with NaN alone do not count as infinite.

## Clean sensor readings

Start with what should happen to a missing value. Search all three
examples with `npm run recipes -- --find missing values`.

| Desired result | Start here |
| --- | --- |
| Keep every sample position and count replacements | [repair](../examples/recipes/repair.ts) writes a raw stream into a reusable destination. |
| Drop incomplete observations and keep labels aligned | [align](../examples/recipes/align.ts) uses one Float32 row mask for both arrays. |
| Prefer a backup column and drop rows that still lack a reading or target | [clean](../examples/recipes/clean.ts) reads a Float64 table directly. Only the returned prefixes contain valid rows. |

Use one mask for both arrays when an invalid feature disqualifies a row.
This works with Float32 or Float64 tables.

```js
const np = require('ndarx');
const x = np.array([[1, 2], [3, NaN], [4, 5]]);
const y = np.array([10, 20, 30]);
const valid = np.isfinite(x);
const keep = np.all(valid, { axis: 1 });
console.log(x.booleanMask(keep).tolist()); // [[1, 2], [4, 5]]
console.log(y.booleanMask(keep).tolist()); // [10, 30]
console.log(np.toTypedArray(np.countNonzero(valid, { axis: 0 }))); // Int32Array [3, 2]
```

For a raw Float64 packet where each reading stands alone, keep finite
values in order. The result owns its storage and can be transferred.

```js
const { filterFiniteFloat64 } = require('ndarx');
const readings = filterFiniteFloat64(Float64Array.of(20, NaN, -0, Infinity, 23));
// Float64Array [20, -0, 23]
```

For streams on the development checkout, allocate once for the largest
packet. The [cleaning recipe](../examples/recipes/clean.ts) uses this
two-argument form, which is unavailable in the frozen beta kit.

```js
const scratch = new Float64Array(4096);
const packet = Float64Array.of(20, NaN, -0, Infinity, 23);
const valid = filterFiniteFloat64(packet, scratch);
console.log(valid); // Float64Array [20, -0, 23]
```

Use only the returned prefix. The rest of the destination can contain
older readings. Consume the view before reusing the buffer. For a queue
or worker transfer, omit the destination to get independent storage.
Both views must be non-shared and use separate backing buffers. The
destination must fit every input element even if some values are missing.

When features and labels must stay aligned, select whole rows together.

Use a backup when a primary reading is missing. Drop rows with no
usable reading or a missing target. Keep the order and reuse one mask.

```js
const np = require('ndarx');
const primary = np.array([20, NaN, Infinity, 24]);
const backup = np.array([19, 22, NaN, 23]);
const demand = np.array([100, 110, 120, NaN]);
const valid = np.isfinite(primary);
const available = np.logicalOr(valid, np.isfinite(backup));
const keep = np.logicalAnd(available, np.isfinite(demand));
const temperature = np.where(valid, primary, backup);
console.log(temperature.booleanMask(keep).tolist()); // [20, 22]
console.log(demand.booleanMask(keep).tolist());      // [100, 110]
console.log(np.any(keep), np.all(keep)); // true false
console.log(np.countNonzero(keep));      // 2 usable rows
```

To keep valid readings from other columns in a partially missing row,
use [NaN-aware statistics](development.md#statistics-with-missing-readings).

```js
const readings = np.array([[1, 8], [NaN, 8], [5, NaN]]);
np.countNonzero(np.isnan(readings));              // 2
np.nanstd(readings, { axis: 0 }).tolist();         // [2, 0]
np.nanvar(readings, { axis: 0, ddof: 1 }).tolist(); // [8, 0]
```

For [stable lengths and signal levels](development.md#vector-norms-and-root-mean-square),
use `np.norm(Float64Array.of(3, 4))` for a Euclidean length of 5 or
`np.rms(samples, { axis: 0 })` for one level per column of an ndarx matrix.
Both handle finite magnitudes whose squares overflow or underflow.

Use [mask reductions](development.md#boolean-mask-reductions) for scalar
checks without copying the selected values.
The [scoped version](../examples/array-apps/clean-sensors.mjs) accepts
`cleanSensors(np, table)` with these three columns in a Float64 matrix.
It returns separate owned temperature and target buffers. The same
call works on native and Wasm at every batch size. For repeated work,
pass two separate Float64Array destinations sized for all rows as the
third argument. Consume the returned prefixes before reusing them.

`isfinite`
also accepts Float32. For repeated Float32 frames use [`withFloat32Scope`](development.md#scoped-float32-computation)
to release Wasm intermediates after each frame. `where` and
`booleanMask` preserve Float32 or Float64 input precision. Use matching
array dtypes. Numbers in comparisons and `where` round to the array
dtype. See the [Float32 depth camera](../examples/array-apps/README.md#depth-camera). A row mask of shape [n] selects rows with
`booleanMask`. Use [n, 1] to broadcast down a matrix in `where`.

For repeated batches allocate two buffers once, each large enough for
every row. This example uses the backup column when column 0 is missing.
It drops rows with no reading or an invalid target in column 2.

```js
const buffers = [new Float64Array(32768), new Float64Array(32768)];
function prepare(table) {
  return np.withFloat64Scope(s =>
    s.readFiniteColumns(s.borrow(table), [[0, 1], 2], buffers));
}
```

Consume both returned views before the next call overwrites them.
Each selector produces one output. To include a finite sensor ID, use
`[[0, 1], 2, 3]` with a fourth input column and three separate backing
buffers. Any selector without a finite value drops the whole row, including
a missing ID. The [clean recipe](../examples/recipes/clean.ts) uses
`s.slice(source, '0:3,:')` to query just the first three rows on its
second pass. Read the returned lengths because unused tails can contain old values.
Omit `buffers` for independent, exact-sized results you can keep across
calls. See the [fresh-output Wasm measurements](benchmarking.md#fresh-wasm-outputs)
for timing and memory use.

## Fit once and predict batches

The [fit recipe](../examples/recipes/fit.ts) also tests a pair of sensors
that move together during training. A full-rank fit can still fail when
they move independently. Check the condition number against a limit chosen
for your application before prediction. Evaluate rejected fits offline.

For a single predictor in a raw Float64Array, run `npm run recipes -- fit`.
The [recipe](../examples/recipes/fit.ts) adds a column of ones for the
intercept, rejects dependent columns and flags a poorly conditioned fit.
It reads the intercept and slope once so new batches need no matrix import.
For a design with shape `[rows, columns]`, a target vector `[rows]`
gives a coefficient vector `[columns]`. Use `[rows, 1]` to retain a
column matrix `[columns, 1]` for later matrix multiplication.

For multiple features, keep the coefficients as an ndarx matrix and
borrow them for later batches. Here the flat inputs already include
any intercept column. Keep the column order the same at prediction time.

```js
const np = require('ndarx');
function trainModel(train, targets, columns) {
  return np.withFloat64Scope(s => {
    const x = s.from(train, [targets.length, columns]);
    const y = s.from(targets, [targets.length, 1]);
    const fit = s.lstsq(x, y, { diagnostics: true });
    if (!fit.fullColumnRank) throw new Error('Dependent columns');
    return { weights: s.keep(fit.coefficients), columns, conditionNumber: fit.conditionNumber };
  });
}
function predict({ weights, columns }, test) {
  return np.withFloat64Scope(s => {
    const inputs = s.from(test, [test.length / columns, columns]);
    return s.read(s.matmul(inputs, s.borrow(weights)));
  });
}
```

## Summarize sensor energy

For Float32 packets with a large baseline, run `npm run recipes -- project`.
The [example](../examples/recipes/project.ts) reuses 128 KiB of private
storage for 4,096 × 4 readings. It centers in Float64 and returns two
independent energies. Keep the result in Float64 for large dynamic ranges.

For four sensor channels and two outputs, the
[scoped summary](development.md#scoped-float64-computation) automatically
combines projection, squaring and averaging. For final values from raw
buffers, use `np.projectionMeanSquareFloat64(data, 4, weights)`
with eight row-major Float64 weights to avoid importing a matrix.

### Choosing precision for sensor data

| Input or goal | What to do | Checkout recipe |
|---|---|---|
| Ordinary readings with representable means and squares | Keep default centering for speed and agreement with the composed calculation. | `npm run recipes -- project` |
| Float32 readings near a large offset | Widen before computing means. Widening cannot recover bits lost during capture. | `makeProjector` in [project](../examples/recipes/project.ts) |
| Absolute Float64 clocks or sparse spikes whose squares overflow | Pass `{ centering: 'relative' }` to `projectionMeanSquareFloat64`. The recipe checks a half-tick mean and finite energy of 2^1015. | `npm run recipes -- project` |
| Forecasting one clock from another | Subtract training origins and scale to ticks. Reuse both origins on later batches. Check conditioning and shifted holdout error in ticks before restoring the target origin. | `npm run recipes -- fit` |

## Reduce interleaved sensor samples

For per-channel alarm thresholds run `npm run recipes -- repair`.
The [development recipe](../examples/recipes/repair.ts) uses the original
readings before replacement. It rejects saturation and returns a NaN
threshold for each offline channel. Check that flag before interpreting
an alarm count of zero.

```js
import { array, nanmedian, nanpercentile } from 'ndarx';

const samples = array([[1, NaN, NaN], [NaN, 4, NaN], [3, 8, NaN]]);
console.log(nanmedian(samples, { axis: 0 }).tolist()); // [2, 6, NaN]
const limits = nanpercentile(samples, [50, 99], { axis: 0 });
console.log(limits.shape); // [2, 3], one row per percentile
```

For repeated frames use `s.nanpercentileAlong(table, [50, 99], 0)`
inside `withFloat64Scope`. These APIs require the updated checkout.
The frozen evaluation kit predates them.

Pass the number of channels per row. Each output keeps the input precision.

```js
import * as np from 'ndarx';
const readings = Float32Array.of(3, 8, -3, NaN);
np.rmsColumns(readings, 2);    // Float32Array [3, NaN]
np.nanstdColumns(readings, 2); // { std: Float32Array [3, 0], missing: 1 }
```

RMS propagates missing readings per channel. Population standard deviation
skips them and reports the total number skipped.

## Rank alerts without losing row alignment

Run `npm run recipes -- rank` for the [TypeScript example](../examples/recipes/rank.ts).
Use its local `rankAlerts(samples, 2)` helper for the two highest severity
pairs. It selects up to 32 winners without sorting the entire queue.
See the [four-field example](../examples/array-apps/README.md#alert-ranking)
for timestamps and readings. For a full ranking, pass the severity column to
scoped `argsort`. The scope chooses how to read it on each backend.

```js
const np = require('ndarx');
const samples = Float64Array.of(8, 101, 9, 102, 8, 103, NaN, 104);
const queue = np.withFloat64Scope(s => {
  const table = s.from(samples, [4, 2]);
  const order = s.argsort(table, { column: 0, descending: true });
  return s.readRows(table, order);
});
console.log(queue); // Float64Array [9, 102, 8, 101, 8, 103, NaN, 104]
```

If the table is already an ndarx Float64 matrix, use `s.borrow(rows)`
in place of `s.from(...)`. If you need the indices or a matrix for
further operations, keep them as ndarx arrays.

```js
const np = require('ndarx');
const rows = np.array([[8, 101], [9, 102], [8, 103], [NaN, 104]]);
const order = np.argsort(rows.getItem(':,0'), { descending: true });
const ranked = np.take(rows, order, 0);
np.toTypedArray(order); // Int32Array [1, 0, 2, 3]
ranked.getItem(':,1').tolist(); // [102, 101, 103, 104]
```

Apply the same vector to timestamps or other aligned data. When each row
has its own ordering, use `np.takeAlongAxis(x, np.argsort(x), -1)`.
See [stable ranking](development.md#stable-ranking-and-aligned-selection)
for supported dtypes, dimensions and scope lifetimes.

## Compare predictions

Use the expected values as the second argument. Pick `atol` in the
units of the predictions, particularly when the reference can be zero.

```js
const actual = np.array([0.00000001, 100.0001, 3.2]);
const expected = np.array([0, 100, 3]);
const limits = { atol: 1e-7, rtol: 1e-5 };
np.allclose(actual, expected, limits);             // false
np.countNonzero(np.isclose(actual, expected, limits)); // 2
```

Use `equalNan: true` to accept paired NaNs, as in NumPy's
[`isclose`](https://numpy.org/doc/stable/reference/generated/numpy.isclose.html) and
[`allclose`](https://numpy.org/doc/stable/reference/generated/numpy.allclose.html) with `equal_nan=True`. See
[comparison rules](development.md#comparing-predictions) for broadcasting,
Float32 rounding and scopes.

## Port a NumPy workflow

**Check orientation and return types first.** A square table hides a
correlation error because both orientations have the same shape. This
example works on the qualified archives and the development checkout.

```js
const n = require('ndarx')
const x = n.array([[1, 2, 3], [3, 1, 8], [4, 5, 1]])
console.log(n.corrcoef(x).item([0, 1])) // 0.576557 rounded, NumPy rowvar=False
console.log(n.corrcoef(x.T.copy()).item([0, 1])) // 0.693375 rounded, NumPy default
const v = n.array([1, 3])
console.log(n.std(v), n.std(v, { axis: 0 }).tolist()) // 1, 1
const q = n.nanpercentile(n.array([[1, NaN], [3, NaN]]), 50, { axis: 0 })
console.log(Array.from(n.toTypedArray(q), v => Number.isFinite(v) ? v : null)) // [2, null]
```

Both `cov` and `corrcoef` use **observations in rows**. With no axis,
`std` returns a number. With an axis it returns an array, even at rank
zero. The default divisor uses `ddof: 0`. Use `ddof: 1` for sample spread.
An offline channel has no percentile. The guarded `toJSON()` rejects
nonfinite results, so choose a missing-data policy before serialization.
Use matching floating dtypes. Mixed arrays do not promote automatically.
See [lookup examples](api-reference.md#numpy-lookup-and-examples).

| NumPy | ndarx |
| --- | --- |
| `np.eye(3, 2, k=-1)` | `np.eye(3, 2, -1)`. Pass `'float32'` fourth for Float32. |
| `np.zeros(3)`, `np.ones(3)`, `np.full(3, 2)` | Same length or shape forms, up to rank 3. |
| `np.zeros_like(x)`, `np.ones_like(x)`, `np.full_like(x, 2)` | `np.zerosLike(x)`, `np.onesLike(x)`, `np.fullLike(x, 2)` preserve shape and dtype for floating, Int32 or bool through rank 3. |
| `x @ q` | `np.matmul(x, q)` accepts a same-precision float vector. Two vectors produce a scalar array. Read it with `.item([])`. |
| `np.diff(x, n=2, axis=0)` | `np.diff(x, { n: 2, axis: 0 })` computes second differences down rows |
| `np.cumsum(x, axis=0)` | `np.cumsum(x, { axis: 0 })` accumulates each column. Omit the axis to flatten. See [time-series operations](development.md#time-series-operations). |
| `np.isclose(a, b, equal_nan=True)` | `np.isclose(a, b, { equalNan: true })` returns a mask |
| `np.allclose(a, b, rtol=0, atol=1e-6)` | `np.allclose(a, b, { rtol: 0, atol: 1e-6 })` returns a boolean |
| `x[:, 1] > 2` | `np.greater(x.getItem(':,1'), 2)` or `np.less(2, x.getItem(':,1'))` |
| `x[keep][:, [1, 0]]` | `x.booleanMask(keep, [1, 0])` gathers the columns in one copy |
| `np.clip(x, 0, None)` | `np.clip(x, 0, null)` returns an independent array |
| `x.astype('float64')` | Same for contiguous Float32 input. For a strided view use `x.copy().astype('float64')`. |
| `np.std(x, axis=0, ddof=1)` | `np.std(x, { axis: 0, ddof: 1 })` |
| `np.cov(x, rowvar=False)` | `np.cov(x)` with observations in rows |
| `np.linalg.lstsq(x, y, rcond=None)[0]` | `np.lstsq(x, y)` returns the coefficients |
| `np.linalg.lstsq(x, y, rcond=None)` | `np.lstsq(x, y, { diagnostics: true })` includes rank and singular values, omitting residuals |

Use diagnostics when interpreting coefficients from related sensors.

```ts
const fit = np.lstsq(x, y, { diagnostics: true });
const predictions = np.matmul(x, fit.coefficients);
console.log(fit.rank, fit.fullColumnRank, fit.conditionNumber, fit.singularValues);
```

If `fullColumnRank` is false, the coefficients are not uniquely identified
at the solver's cutoff. Even at full rank, a large condition number
can signal unstable weights. Check predictions on independent data.
See [diagnostic conventions](development.md#least-squares-diagnostics).

See the [supported reference](api-reference.md) for dtypes and layouts.
The [Float64 workflow guide](development.md#float64-workflows) covers
reusable buffers, scoped calculations and when to retain an output.

### Group sensor batches in the development checkout

These additions require a build newer than the qualified archives. The
following port takes two frames of two stereo samples, calculates each
channel's energy scale, then retrieves the samples at two coordinates.

```js
const n = require('ndarx')
const frames = n.array(Int16Array.of(3, 0, -3, 16, 3, 0, -3, 0), [2, 2, 2])
console.log(n.rms(frames, { axis: [0, 1] }).tolist()) // [3, 8]
const samples = frames.reshape([4, 2])
console.log(samples.getItem([[1, 3], [1, 0]]).astype('float32').tolist()) // [16, -3]
```

| NumPy | Development checkout |
| --- | --- |
| `np.nanmean(a, axis=(0, 2), keepdims=True)` | `n.nanmean(a, { axis: [0, 2], keepdims: true })` groups every valid reading once. |
| `x[[1, -1, 1]]` | `x.getItem([1, -1, 1])` copies rows in order, retaining duplicates. |
| `x[rows, cols]` | `x.getItem([rows, cols])` pairs two matrix index lists of equal length or expands a singleton. |
| `x[np.ix_(rows, cols)]` | `x.take(rows, 0).take(cols, 1)` selects a rectangle. |

Use a nonempty list of distinct positive or negative axes (including
zero) with `sum`, `prod`, `min`, `max`, `mean`, `variance`, `std`,
`nansum`, `nanmin`, `nanmax`, `nanmean`, `nanvar`, `nanstd`, `norm`
or `rms`. Boolean, arg, percentile and scoped axis methods keep their
single-axis contracts. For Euclidean length, the group is treated as a
single vector. Matrix norm orders are outside this API.

`array` copies the supplied span. Int8, Uint8, Uint8Clamped, Int16,
Uint16, Uint32 and Buffer inputs widen exactly to Float64. Int32,
Float32 and Float64 retain their dtype. Contiguous Float64 arrays
can narrow explicitly via `.astype('float32')`. Expect rounding,
underflow to zero or overflow to infinity just as with Float32Array.
Use Float64 for large counters, coordinates or timestamps.

### Normalize rows and standardize features

From the built development checkout run `npm run example:normalize`.
The [TypeScript example](../examples/preprocessing/normalize.ts) shows two
different computations. Row normalization gives each nonzero observation
unit length. Standardization fits a mean and standard deviation per feature
on training data and reuses them on validation data.

**Keep the axis you reduced when broadcasting back.** On a square matrix
the wrong orientation can produce a plausible answer with the correct shape.

```ts
import * as n from 'ndarx'
const x = n.array([[1, 2], [3, 4]])
const totals = n.sum(x, { axis: 1, keepdims: true }) // shape [2, 1]
const fractions = n.divide(x, totals)
console.log(n.sum(fractions, { axis: 1 }).tolist()) // [1, 1]
```

Omitting `keepdims` gives totals shaped `[2]`. The columns would be divided
by 3 and 7. The runnable example also handles zero rows, extremes of
floating-point range and constant training columns. It rejects missing
or nonfinite values. Apply your cleaning policy before fitting.

### Work with masks and labels

These examples use the local development API. The 1074a92 archives
retain the earlier interface.

```ts
import * as n from 'ndarx'
const x = n.array([[1, 2], [3, NaN], [4, 5]], 'float32')
const ids = n.array(Int32Array.of(101, 102, 103))
const keep = n.all(n.isfinite(x), { axis: 1 })
const cols = [1, 0] as const
const features = x.booleanMask(keep, cols)
console.log(ids.booleanMask(keep).tolist())               // [101, 103]
console.log(n.toTypedArray(keep))                         // Uint8Array [1, 0, 1]
const missing: number[][] = n.argwhere(n.isnan(x)).tolist() // [[1, 1]]
console.log(n.take(ids, n.flatnonzero(keep), 0).tolist()) // [101, 103]
console.log(features.reshape(features.shape).item([0, 0])) // 2
```

- Use `flatnonzero` for flat positions, `nonzero` for one index vector per
  axis and `argwhere` for one coordinate row per match. These return
  Int32 positions in logical C order. NaN counts as nonzero. Use
  `isfinite` or `isnan` first for missing-data work.
- Prefer `booleanMask` when you only need selected data. It avoids
  exporting and reimporting coordinates. For a vector use `toTypedArray`
  for a precisely typed independent snapshot. For coordinate results,
  `argwhere(mask).tolist()` returns `number[][]` directly. Each vector
  from `nonzero` and the result of `flatnonzero` give `number[]` with
  `tolist()`. General arrays have a wider return type.
- `transpose(x, [1, 0])`, `swapaxes(x, 0, 1)`, `expandDims(x, 0)` and
  `squeeze(x)` share floating storage, including sliced inputs. An explicit
  squeeze axis must have size one. Use `ascontiguousarray` before a
  reshape when needed.
- `sort(x)` creates a stable, independent result along the last axis,
  placing NaNs last. Use `{ axis: null }` to flatten. For aligned IDs
  use `argsort` and gather by the same permutation.
- `quantile` and `nanquantile` accept fractions in [0, 1] on contiguous
  Float64 data. Use `percentile` for percentages. A single fraction
  without an axis returns a number. An explicit axis returns an array.
  Use `.item()` whenever the result has exactly one element.

### Return the top matches with their IDs

In the development checkout, slice the Int32 permutation before gathering.
For a catalog held in memory, import IDs once. Only the winners need to
cross back into JavaScript. The sort still ranks the entire vector.

```ts
import * as n from 'ndarx'
const ids = n.array(Int32Array.of(9, 2, 1, 7))
const scores = n.array([1, NaN, 1, 0]) // NaN marks an ineligible match
const k = 3
const count = Math.min(k, n.countNonzero(n.isfinite(scores)))
const best = n.argsort(scores, { descending: true }).getItem(':' + count)
const matches = n.toTypedArray(n.take(ids, best, 0))    // [9, 1, 7]
const values = n.toTypedArray(n.take(scores, best, 0))  // [1, 1, 0]
```

Here scores are finite or NaN. Equal scores retain input order and NaNs
sort last. For unbounded scores, filter infinities first. For cosine
similarity, skip zero vectors and widen before squaring tiny Float32
values. Equal directions can round differently. Scaling each nonzero
vector by its largest absolute component before computing its norm
can help with proportional vectors.

Contiguous Int32 slices share storage. Negative steps or columns that
yield a noncontiguous Int32 slice are packed into independent storage
for `take` and `toTypedArray`. Floating slices keep their strides.

### Exchange NumPy files

In Python, save a numeric matrix with
`np.save("input.npy", np.arange(6, dtype=">f4").reshape(2, 3), allow_pickle=False)`.
The checkout reads the bytes directly. A rectangular identity selects
the last two columns.

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { loadNpy, saveNpy, matmul, eye } from 'ndarx';

const matrix = loadNpy(readFileSync('input.npy'));
if (matrix.dtype !== 'float32') throw Error('Expected Float32');
const projected = matmul(matrix, eye(3, 2, -1, 'float32'));
writeFileSync('output.npy', saveNpy(projected), { flag: 'wx' });
```

In Python, `np.load("output.npy", allow_pickle=False).tolist()` gives
`[[1.0, 2.0], [4.0, 5.0]]`. The reader accepts one Float32, Float64
or Int32 array in C or Fortran order, either endianness, numeric ASCII
headers up to 10,000 bytes and NPY versions 1.0, 2.0 or 3.0. The writer
returns a C-order NPY 1.0 Buffer. Neither handles pickle, object arrays
or NPZ. Allow space for the entire file, any reordering and the array.
The frozen kit can use the [older adapter](../examples/numpy-files.mjs)
with `numpy-ts` 1.8.0 and little-endian C-order Float32 or Float64 files.

## Local Windows engineering preview

From a built checkout, retain exact archives and prepare an independent installed
consumer without publishing or paying for hosted jobs:

```powershell
npm run build:rs
npm run build:wasm
npm run build:ts
node examples/preview-consumer/prepare-local.mjs --pack --destination target/my-preview
```

Use a new destination. The helper defaults to cached offline installation,
checks CJS/ESM, strict TypeScript and all four application suites, and records hashes
in `local-consumer.json`. Its normal native layout uses a sibling platform
package. Root-only installation is a separate Wasm correctness consumer, not
large-job memory acceptance. Read [CSV analysis](../examples/preview-consumer/README.md),
[batch preprocessing](../examples/batch-preprocessing/README.md) and
[rolling financial statistics](../examples/financial-time-series/README.md) for complete
inputs, commands, output contracts and safety bounds. The supplied
`archives/examples` directory contains the matched examples. Keep its
structure when copying it to a separate project. All examples use the
supported root only. Before installation, compare the two archives and
every example file against a trusted copy of `archives/local-preview.json`.
Current development packs have 57 example and test files including
`condition-columns.mjs` and the array workflow controls.
The retained 6f8c108 pack contains
the original 14 and omits the financial application.
From the archives directory run

```powershell
$manifest = Get-Content -Raw local-preview.json | ConvertFrom-Json
foreach ($file in $manifest.files.PSObject.Properties) {
  if ((Get-FileHash -LiteralPath $file.Name -Algorithm SHA256).Hash -ne $file.Value) {
    throw "Preview file mismatch $($file.Name)"
  }
}
```

A null `verifiedRevision` means an engineering pack without a verified source
revision. For a qualified pair, also compare the full expected SHA with
`verifiedRevision` and `showRuntime().package.buildIdentity`.

Both default to Float64. To try Float32 on the installed Windows pair

```powershell
Set-Location target/my-preview/consumer
node generate-csv.mjs telemetry.csv 250000
node run-worker.mjs telemetry.csv 3 native --dtype float32
```

For batch requests set `dtype: 'float32'` and pass two Float32Array inputs.
Results use the requested precision in both full and summary mode.
If the input spread disappears on conversion the examples reject the column.
Use Float64 for finer distinctions. Repeated large work requires native.
See [fallback bounds](runtime-support.md#node-targeted-wasm) and the
[observed tradeoffs](developer-preview.md#float32-application-workloads-2026-12-12).

These local tarballs carry the current source package version but are not a
published release or protected candidate. Keep them in a separate project,
verify `showRuntime().backend.tier === 'native'` for repeated large jobs, and do
not infer safety from a successful silent fallback. Upgrade by installing a new
verified archive pair; rollback by reinstalling the saved prior pair. Removing
both installed packages or deleting only that disposable consumer removes it.

## Candidate archive installation

Use the exact archived beta files and the independently recorded `release-packages/manifest.json` digest from the [rehearsal](development.md#beta-rehearsal).

For a native exercise, create an empty project and install the matching platform archive plus the root archive. `--omit=optional` omits optional installations. npm may still query registry metadata. The explicitly installed matching package remains available to the loader.

```bash
npm init -y
npm install --ignore-scripts --omit=optional \
  /path/to/ndarx-<platform>-<version>.tgz \
  /path/to/ndarx-<version>.tgz
```

For a Wasm exercise, install only the root archive with optional dependencies omitted:

```bash
npm init -y
npm install --ignore-scripts --omit=optional /path/to/ndarx-<version>.tgz
```

The manifest maps exact filenames to package names, targets, versions, and SHA-256 digests. Choose only a target listed in [`runtime-support.md`](runtime-support.md), verify the digest before installing, and run `showRuntime()` afterward. The optional field report form requests that diagnostic report and manifest digest.

When the maintainer provides an isolated temporary-registry URL containing the same retained bytes, exercise real optional-dependency selection by installing only the root name:

```bash
npm init -y
npm install --ignore-scripts --registry <temporary-registry-url> ndarx@<version>
```

After publication, prefer the pinned install over a moving tag.

```bash
npm install --save-exact ndarx@0.1.0-beta.1
```

The checked-in `examples/preprocess.mjs`, `examples/preprocess-worker.mjs`,
`examples/interop.mjs`, and `examples/matrix.mjs` import the package name
directly. Before running all four with Node, copy them into the empty consumer
along with `examples/preprocess-contract.mjs` and `examples/condition-columns.mjs`.
The worker imports both by relative path. The checkout matrix example
reads the transposed view directly with `tolist`.

For a larger standalone application, see the
[telemetry consumer](../examples/preview-consumer/README.md). It exercises CSV
ingestion, column statistics, broadcasting and correlation in a worker, validates
results independently, and records memory with and without forced collection.
Its local archive exercise is separate from the retained beta rehearsal.
The latest local native archives passed its fixed million-row workload on
Node 22/24 at 694.7–771.4 MiB sampled RSS, with no forced GC or positive warm growth.
A separate 100-batch native soak also passes; neither gives a universal process
memory guarantee. The corresponding Wasm attempts failed the 1 GiB stop and
have an explicit storage/lifetime design hold; passing numerical or forced-GC
tests does not establish safe ordinary memory behavior. Use the example's
explicit `native` expected-tier argument for heavy native experiments, and keep
jobs bounded. See the [current limits and next work](developer-preview.md#native-owner-lifetime-diagnosis);
this is not a production-server recipe.

## Run a Tier-1 preprocessing workflow

The repository includes a small column-standardization example using array construction, axis reductions, broadcasting, elementwise arithmetic, and conversion back to ordinary JavaScript values:

```bash
node examples/preprocess.mjs
```

The same workflow, reduced to its core, is:

```javascript
const { array, mean, std, subtract, divide, tolist } = require('./dist/index.js');

const samples = array([
  [120, 10, 0.20],
  [135, 12, 0.25],
  [150, 15, 0.30],
  [165, 17, 0.35],
], 'float64');

const centers = mean(samples, { axis: 0 });
const scales = std(samples, { axis: 0 });
const standardized = divide(subtract(samples, centers), scales);

console.log(tolist(standardized));
```

These operations are inside the intended Tier-1 families, but only the precise cases marked `parity-tested` in [`compatibility.md`](compatibility.md) carry an evidence-backed NumPy compatibility claim. An exported name by itself is not a support guarantee.

## Move the workflow to a Node.js worker

Native ndarx calls are synchronous JavaScript calls. If preprocessing should not
block the calling Node.js thread, copy `preprocess-worker.mjs` and its adjacent
`preprocess-contract.mjs` and `condition-columns.mjs` helpers into the same directory.
Run the worker recipe with Node.

```bash
node examples/preprocess-worker.mjs
```

It builds a bounded 4,096 x 8 JavaScript-owned `Float64Array` with varied,
non-collinear columns. The worker conditions Node's private clone in place,
imports it into ndarx, standardizes columns and applies a matrix projection.
The synchronous function and worker inputs backed by shared memory need a
private copy. Coordinate concurrent writers before submitting shared data.
It slices the first row with `projected.getItem('0,:')` before calling
`toTypedArray`. The two returned Float64 projection values require a 16-byte
export regardless of the number of input rows. The recipe rejects missing,
non-finite, and constant-column input explicitly; it does not transfer native
array handles or turn Rust parallelism into a public asynchronous ndarray API.
For the precise accepted matmul/broadcast/layout combinations, see
[`alpha-limitations.md`](alpha-limitations.md#shapes-layouts-and-the-primary-workflow).

## Exercise the Node.js Wasm fallback

The Wasm adapter is a Node.js fallback, not a browser bundle. Build it alongside the TypeScript facade:

```bash
npm run build:wasm
npm run build:ts
```

Then force the loader to skip the native addon.

PowerShell:

```powershell
$env:NDARX_FORCE_WASM = '1'
npm run recipes
Remove-Item Env:NDARX_FORCE_WASM
```

POSIX shells:

```bash
NDARX_FORCE_WASM=1 npm run recipes
```

Look for `ndarx backend: wasm` followed by the recipe results. Browsers, Deno, Bun, edge workers, GPU runtimes, and other non-Node environments are outside the `v0.1` contract.

## Verify the checkout

Use the clean, pinned command set in [`development.md`](development.md). The shortest useful local pass after the build is:

```bash
cargo fmt --all -- --check
cargo clippy --locked --workspace -- -D warnings
cargo test --locked -p ndarx-core
npm run test:ci
```

Use [`testing.md`](testing.md) for safety and fuzz checks, [`compatibility.md`](compatibility.md) for claim evidence, and [`architecture.md`](architecture.md) when deciding which implementation owns a behavior.

## Current limitations

- Public factories and array-producing operations return an exact supported proxy recognized by the non-constructible `NdArray` instance token. The native/Wasm receiver and its broad prototype remain private; `NdArrayLite` is quarantined to internal/legacy deep imports.
- Check dtypes per operation. Both floating precisions support comparisons,
  masking and the listed arithmetic and statistics. Float32 `matmul`
  accepts dense matrices and contiguous vectors of the same dtype.
  Joining requires matching Float32 or Float64 inputs. Dot remains
  Float64-only. See the reference for Boolean and integer roles.
- One logical array or newly allocated result is temporarily limited to 1 GiB. Shape-derived public allocations and JavaScript-number staging reject overflow and larger requests before reserving storage, but one operation may hold several bounded arrays at once.
- The broad generated compatibility matrix is an inventory, not a percentage of NumPy implemented.
- Package publication and production use remain blocked by the gates in [`ROADMAP.md`](../ROADMAP.md).
