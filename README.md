# ndarx

Dense numerical arrays for Node.js with TypeScript declarations, a Rust
addon and a WebAssembly fallback. No Python runtime is required.

## Status

**Unpublished beta candidate.** The command below is for use **after**
<!-- ndarx-claim: planned-release-version -->`0.1.0-beta.1`<!-- /ndarx-claim -->
is released. Today you can [try the checkout](#try-it-from-this-checkout).
The beta is for evaluation. Pin the exact version and commit your lockfile.

## Install and run

Use Node.js <!-- ndarx-claim: node-target-majors -->22.x or 24.x or 26.x<!-- /ndarx-claim -->.
Install the root package. npm selects the native dependency for your host.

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

The [installation guide](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/docs/getting-started.md#install-the-beta) covers
failure recovery and local archives. The [API reference](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/docs/api-reference.md)
lists supported operations. `ndarx/experimental` can change without notice.
Float64 is the default. Float32 support depends on the operation. Numerical
checks include fixtures generated with NumPy <!-- ndarx-claim: numpy-oracle-version -->2.2.6<!-- /ndarx-claim -->.
See [support and limitations](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/docs/beta.md) before deploying.

## Try it from this checkout

**Explore before installing.** With Node.js and npm, search by task or
API name from the repository root. Each match shows the source file,
the APIs it uses and the command to run after setup.

```sh
npm run recipes -- --find missing values
npm run recipes -- --find np.linalg.lstsq
```

**Run your first example.**
With Node.js 22, 24 or 26, npm, rustup and a [native build toolchain](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/docs/getting-started.md#prerequisites),
run these commands in the repository root.

```sh
npm ci
npm run build:debug
npm run recipes -- rank
```

The [ranking recipe](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/examples/recipes/rank.ts) sorts four alerts by severity.
Look for sensor IDs **103, 101, 104, 102**. Equal scores keep arrival order
and the missing score comes last. Every recipe checks its own answer.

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
See [Wasm and reinstall instructions](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/docs/getting-started.md#run-outside-the-checkout).

## Choose a TypeScript recipe

Use `npm run recipes -- --list` to browse. After building, run
`npm run recipes` for all seven or replace `rank` in the command above.
Each file imports the supported package and runs on either backend.

| I need to | Recipe | What saves work |
| --- | --- | --- |
| Repair a sensor stream and count faults | [`repair`](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/examples/recipes/repair.ts) | `nanToNumWithCounts` writes into reusable storage. `rmsColumns` reads that buffer directly. |
| Drop incomplete rows without shifting labels | [`align`](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/examples/recipes/align.ts) | Reuse one row mask and select the model columns while filtering Float32 data. |
| Substitute backup readings and keep targets and IDs aligned | [`clean`](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/examples/recipes/clean.ts) | `readFiniteColumns` reads a resident table into one reusable buffer per output column. |
| Rank alerts without separating IDs and scores | [`rank`](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/examples/recipes/rank.ts) | Scoped `argsort` chooses the key layout. `readRows` exports the ordered rows. |
| Summarize projected sensor energy | [`project`](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/examples/recipes/project.ts) | `projectionMeanSquareFloat64` avoids storing a full score matrix. |
| Filter successive real signal frames | [`filter`](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/examples/recipes/filter.ts) | Reuse the frequency response and output of `filterFloat64Frame`. |
| Fit a line with an intercept and predict batches | [`fit`](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/examples/recipes/fit.ts) | Check rank and conditioning, then read two coefficients once for raw predictions. |

See [how to choose storage](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/docs/getting-started.md#choose-an-execution-path),
[NumPy equivalents](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/docs/getting-started.md#port-a-numpy-workflow) and
the [API reference](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/docs/api-reference.md). For a larger application,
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

See [Float64 workflows](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/docs/development.md#float64-workflows)
for filtering, caller-owned output and temporary array lifetimes.

## Development

See the [build and test guide](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/docs/development.md#clean-setup) and
[the development plan](https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/plan.md#execution-queue). Report a small reproducer
with the backend, Node version, input dtype and shape.

## License

ndarx is available under the [MIT License](LICENSE). Package verification checks that the license is present in distributable artifacts.
