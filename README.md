# ndarx

Dense numerical arrays for Node.js with TypeScript declarations, a Rust
addon and a WebAssembly fallback. No Python runtime is required.
Use it to clean sensor tables, score Float32 vectors, filter signals or
fit small dense models in a long-lived Node service. For a short script
or a handful of small arrays, try a TypedArray loop first.

## Status

**Unpublished beta candidate.** Use
<!-- ndarx-claim: planned-release-version -->`0.1.0-beta.1`<!-- /ndarx-claim -->
for local evaluation. Publication remains on hold.

**First evaluation from source** · [Build and rank four alerts](#try-it-from-this-checkout)
on Node 22, 24 or 26. The first two results should be 103 and 101.

- **Have the verified evaluation kit?** No compiler is needed. Follow
  `ndarx-beta/README.md` in the extracted kit. In a disposable project copy,
  run `node ../ndarx-beta/feedback.mjs verify native`, follow the printed
  install command, then run `node ../ndarx-beta/feedback.mjs check native`.
  Expect a mean of 20. For Wasm use `wasm` in both commands in a clean copy.
- **Working from source?** Run the checkout example below. The
  [future npm install](#install-and-run) is unavailable today.

Run `node -p "require('ndarx').showRuntime().package"` after setup.
Check `buildIdentity`, since these builds share the version string.

- [`1074a92`](https://github.com/valerypopoff/ndarx/commit/1074a92a415c58ad56cc55f4303846663829f334)
  identifies the unsigned archives tested on [all 21 platform and Node pairs](https://github.com/valerypopoff/ndarx/actions/runs/51168406361).
  The linked guides and all nine recipes refer to this revision.
- This **development checkout** adds grouped reductions, paired indexing,
  axis views, Int32 filtering, Float32 lists, sorting, fractional quantiles
  and explicit nullable JSON. A modified local build may report `null`.
  Use the local `docs/api-reference.md`. The 21 results apply only to the archives above.
- `6909566` identifies the earlier evaluation kit. Use its
[original guide](https://github.com/valerypopoff/ndarx/blob/690956664f38c9fe81a90d8aee1d7a212d612041/docs/getting-started.md#install-the-beta)
and the frozen kit column in the API reference for that build.

## Try it from this checkout

**Explore before installing.** With Node.js and npm, search by task or
API name from the repository root. Recipe matches include a command.
The development checkout also looks up signatures and NumPy porting notes.

```sh
npm run recipes -- --find np.corrcoef
npm run recipes -- --find Float32 projection
npm run recipes -- --find np.nanpercentile
npm run recipes -- --find np.linalg.lstsq
```

**Run your first example.**
With Node.js 22, 24 or 26, npm, rustup and a [native build toolchain](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/docs/getting-started.md#prerequisites),
run these commands in the repository root.

```sh
npm ci
npm run build:debug
npm run recipes -- rank
```

The ranking recipe sorts four alerts by severity.
Look for sensor IDs **103, 101, 104, 102**. Equal scores keep arrival order
and the missing score comes last. Every recipe checks its own answer.

**Working with features or embeddings?** In this development checkout
run `npm run example:normalize` to normalize rows and standardize new
observations with training statistics. Keep reduced dimensions when
broadcasting. For example, `n.sum(x, { axis: 1, keepdims: true })` returns
one column of row totals. See `docs/getting-started.md` for missing
readings, integer IDs and the supported NumPy equivalents.

### Is a dependency worth it?

For eight-channel alarm calibration on Windows x64 Node 24, the qualified
native build took 104 µs per warm 4,096-row request versus 463 µs for JS
quickselect. At 32 rows JS won, 8.0 vs 19.6 µs. Loading through the first
large reply took 2.33 vs 24.61 ms (JS vs native). Process RSS at that point
was 45.0 vs 48.4 MiB. The cumulative lead changed between 32 and 64 large
requests on this machine. These timings exclude process startup and I/O.
See the method and p95 results in `docs/developer-fit-beta.md`.
Run `node benchmarks/p0/calibration.cjs` after building to measure locally.

### Check a result before porting

Run `node` in the built checkout and paste these lines. Expect a
Float32 vector with shape `[2]` and scores `[5, 11]`. Its first
dot product is `1 - 2 + 6`.

```javascript
const n = require('ndarx')
const a = n.array(Float32Array.of(1, 2, 3, 4, 5, 6), [2, 3])
const q = n.array(Float32Array.of(1, -1, 2))
console.log(n.matmul(a, q))
```

Start with Float64 for time, statistics and solvers. For small clock changes
near a large origin, use `{ centering: 'relative' }` with
`projectionMeanSquareFloat64`. `npm run recipes -- project` checks the
answer against a known clock interval. A reduced SVD keeps only
`min(rows, columns)` singular directions. A small training error alone
cannot establish a reliable forecast. Check rank, conditioning and
holdout error as in `npm run recipes -- fit`.

If a query has two entries, the error identifies `[2,3]` and `[2]`.
Match the query length to the three features in each row.
For correlation and covariance, **rows are observations**, equivalent
to NumPy's `rowvar=False`. An axis reduction may return a rank-zero
array. Use `.tolist()` for its value. See the porting examples in
`docs/getting-started.md` and the tested scope in `docs/compatibility.md`.

**Bundling for Node?** Keep `ndarx` external (esbuild `--external:ndarx`).
Ship the installed packages with the application. Verify the selected
backend at startup. See `docs/deployment.md` for both module formats
and local container checks.

## Install and run

Use Node.js <!-- ndarx-claim: node-target-majors -->22.x or 24.x or 26.x<!-- /ndarx-claim -->.
**Only after publication**, install the exact beta and commit your lockfile. npm selects the native dependency for your host.

```sh
npm install --save-exact ndarx@0.1.0-beta.1
```

Save this as `readings.mjs` and run `node readings.mjs`. The same code
works as a TypeScript ES module.

```js
import { fromFloat64Array, nanmean, tier } from 'ndarx';

const readings = fromFloat64Array(Float64Array.of(18, NaN, 22), [3]);
console.log(tier, nanmean(readings));
```

Expect `native 20` or `wasm 20`. CommonJS users can call `require('ndarx')`.
Use `showRuntime()` to inspect the selected backend, version and fallback
reason. For repeated large workloads, require `tier === 'native'` at startup.
For bounded fallback, install with `--omit=optional` in a fresh project.

The [installation guide](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/docs/getting-started.md#install-the-beta) covers
failure recovery and local archives. For the qualified package, use the
[compatibility records](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/docs/tier1-compatibility.json).
The archived reference incorrectly excludes Float32 vectors from
`matmul`. The tested example above works on both backends. `ndarx/experimental` can change without notice.
Float64 is the default. Float32 support depends on the operation. Numerical
checks include fixtures generated with NumPy <!-- ndarx-claim: numpy-oracle-version -->2.2.6<!-- /ndarx-claim -->.
See [support and limitations](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/docs/beta.md) before deploying.

## Start a standalone TypeScript app

After the build above, choose a **new** sibling directory and a recipe.
The first command creates, installs and runs a private project.

```sh
npm run create:app -- ../my-app rank
cd ../my-app
npm start
```

Edit `main.ts` and rerun `npm start`. The app uses its own compiler,
lockfile and local package archives in `vendor/`. Keep those archives
when moving it to another folder on the same platform. A native build
needs both the library and its platform package. Packing only the root
after `build:debug` leaves the app without a runtime.
See [Wasm and reinstall instructions](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/docs/getting-started.md#run-outside-the-checkout).

## Choose a TypeScript recipe

**In the checkout**, browse the recipe and build index in `docs/api-reference.md`
or run `npm run recipes -- --find conditioning` before building. Replace
`conditioning` with an API name such as `filterFiniteFloat64`, or use
`npm run recipes -- --list`. After building, run `npm run recipes -- fit`
for one example or `npm run recipes` for all nine.

**With the candidate archives**, use the nine TypeScript files below.
They support native and Wasm. The earlier kit runs the current `align`,
`rank` and `fit` examples. Use the original files for its other four recipes.

Compared with the older kit, both the candidate and the checkout add depth selection with `selectFloat32Rows`, reusable
`filterFiniteFloat64` output, relative projection centering and per-channel
`nanpercentile` calibration. For irregular signals use `interp` once or
`prepareInterp` for multiple channels on the same clocks. In the checkout,
`npm run recipes -- filter` shows separate reusable buffers for
alignment and `filterFloat64Frame`. Prepare again when either clock changes.

| I need to | Recipe | What saves work |
| --- | --- | --- |
| Repair a sensor stream and count faults | [`repair`](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/examples/recipes/repair.ts) | `nanToNumWithCounts` writes into reusable storage. `rmsColumns` reads that buffer directly. |
| Drop incomplete rows without shifting labels | [`align`](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/examples/recipes/align.ts) | Reuse one row mask and select the model columns while filtering Float32 data. |
| Substitute backup readings and keep targets and IDs aligned | [`clean`](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/examples/recipes/clean.ts) | `readFiniteColumns` reads a resident table into one reusable buffer per output column. |
| Rank alerts without separating IDs and scores | [`rank`](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/examples/recipes/rank.ts) | Scoped `argsort` chooses the key layout. `readRows` exports the ordered rows. |
| Summarize projected sensor energy | [`project`](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/examples/recipes/project.ts) | `projectionMeanSquareFloat64` avoids storing a full score matrix. |
| Filter successive real signal frames | [`filter`](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/examples/recipes/filter.ts) | Reuse the frequency response and output of `filterFloat64Frame`. |
| Fit a line with an intercept and predict batches | [`fit`](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/examples/recipes/fit.ts) | Check rank and conditioning, then read two coefficients once for raw predictions. |
| Select depth-camera samples | [`camera`](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/examples/recipes/camera.ts) | `selectFloat32Rows` keeps the selected rows in Float32. |
| Search embeddings in batches | [`embeddings`](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/examples/recipes/embeddings.ts) | Keep the matrix in a worker and send only the queries and matching IDs. |

See [how to choose storage](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/docs/getting-started.md#choose-an-execution-path),
[NumPy equivalents](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/docs/getting-started.md#port-a-numpy-workflow) and
the [API reference](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/docs/api-reference.md). For a larger application,
run `node examples/array-apps/run.mjs signal 1` to find a 60 Hz vibration.
Use `npm run build` for performance measurements.

## Repeated Float64 workloads

Use the main entry point for reusable output buffers and scoped calculations.
This example centers two sensors, projects each row onto their difference
and returns the mean squared score.

```js
import { projectionMeanSquareFloat64 } from 'ndarx';

const samples = Float64Array.of(1, 2, 3, 6, 5, 4);
const weights = Float64Array.of(1, -1);
const energy = projectionMeanSquareFloat64(samples, 2, weights);
```

See [Float64 workflows](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/docs/development.md#float64-workflows)
for filtering, caller-owned output and temporary array lifetimes.

## Development

See the [build and test guide](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/docs/development.md#clean-setup) and
[the development plan](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/plan.md#execution-queue). Report a small reproducer
with the backend, Node version, input dtype and shape.

## License

ndarx is available under the [MIT License](LICENSE). Package verification checks that the license is present in distributable artifacts.
