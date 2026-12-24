# ndarx

Analyze dense numerical data in Node.js with typed arrays, TypeScript
declarations and a Rust backend. Clean missing readings, filter live
signals or fit a least-squares model without running Python.

## Install and run

Use Node.js <!-- ndarx-claim: node-target-majors -->22.x or 24.x or 26.x<!-- /ndarx-claim -->.
Pin the beta in your project and commit the lockfile.

```sh
npm install --save-exact ndarx@0.1.0-beta.1
```

A sensor reported 18 and 22 degrees with one missing reading. Compute
the average without treating the missing reading as zero. Save this as
`readings.mjs` and run `node readings.mjs`.

```js
import { fromFloat64Array, nanmean, tier } from 'ndarx';

const readings = fromFloat64Array(Float64Array.of(18, NaN, 22), [3]);
console.log(tier, nanmean(readings));
```

Expect `native 20` or `wasm 20`. The example also works as a TypeScript
ES module. In CommonJS use `const n = require('ndarx')` and call
`n.nanmean(readings)` on an array created with `n.fromFloat64Array`.

## Status

<!-- ndarx-claim: planned-release-version -->`0.1.0-beta.1`<!-- /ndarx-claim -->
is for evaluation. Pin your version when comparing results. The
`ndarx/experimental` entry point can change without notice.

npm selects a native package for Windows x64, macOS Intel or Apple Silicon,
or Linux x64 or ARM64 with glibc or musl. Keep optional dependencies enabled
for native execution. With `--omit=optional` the root package uses Wasm.
Check the [supported runtime versions](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/docs/runtime-support.md)
and inspect the actual backend with this command.

```sh
node -p "require('ndarx').showRuntime()"
```

Use native for repeated large batches. Bound input sizes on Wasm and
check `tier === 'native'` at startup if your service requires the addon.
Keep `ndarx` external when bundling for Node.js and ship the installed
dependencies. See the [deployment guide](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/docs/deployment.md).

## Choose a TypeScript recipe

The [API reference](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/docs/api-reference.md) lists signatures, shapes
and dtype support. Each recipe below is a complete example with checks.

| I need to | Recipe | What saves work |
| --- | --- | --- |
| Repair a sensor stream and count faults | [`repair`](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/examples/recipes/repair.ts) | `nanToNumWithCounts` writes into reusable storage. `rmsColumns` reads that buffer directly. |
| Drop incomplete rows without shifting labels | [`align`](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/examples/recipes/align.ts) | Reuse one row mask and select the model columns while filtering Float32 data. |
| Substitute backup readings and keep targets and IDs aligned | [`clean`](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/examples/recipes/clean.ts) | `readFiniteColumns` reads a resident table into one reusable buffer per output column. |
| Rank alerts without separating IDs and scores | [`rank`](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/examples/recipes/rank.ts) | Scoped `argsort` chooses the key layout. `readRows` exports the ordered rows. |
| Summarize projected sensor energy | [`project`](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/examples/recipes/project.ts) | `projectionMeanSquareFloat64` avoids storing a full score matrix. |
| Filter successive real signal frames | [`filter`](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/examples/recipes/filter.ts) | Reuse the frequency response and output of `filterFloat64Frame`. |
| Fit a line with an intercept and predict batches | [`fit`](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/examples/recipes/fit.ts) | Check rank and conditioning, then read two coefficients once for raw predictions. |
| Select depth-camera samples | [`camera`](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/examples/recipes/camera.ts) | `selectFloat32Rows` keeps the selected rows in Float32. |
| Search embeddings in batches | [`embeddings`](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/examples/recipes/embeddings.ts) | Keep the matrix in a worker and send only the queries and matching IDs. |

## Working with arrays

- Use Float64 for timestamps, solvers and statistics. Float32 support
  varies by operation. Check [compatibility](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/docs/compatibility.md)
  before porting a NumPy pipeline. Reference fixtures use NumPy
  <!-- ndarx-claim: numpy-oracle-version -->2.2.6<!-- /ndarx-claim -->.
- Supply typed data in row-major order. Importing takes a snapshot.
  Use `toTypedArray` for an independent result or a caller-owned output
  where supported to reduce allocations in a loop.
- For `cov` and `corrcoef`, rows are observations. An axis reduction
  can return a rank-zero array. Read its value with `.tolist()`.

## Repeated Float64 workloads

To measure the energy of the difference between two sensors, center the
columns and project each row onto weights `[1, -1]`. This avoids keeping
a full score matrix.

```js
import { projectionMeanSquareFloat64 } from 'ndarx';

const samples = Float64Array.of(1, 2, 3, 6, 5, 4);
const weights = Float64Array.of(1, -1);
console.log(projectionMeanSquareFloat64(samples, 2, weights));
```

## Try it from this checkout

For contributors, install the [build prerequisites](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/docs/getting-started.md#prerequisites)
and run these commands in the repository root.

```sh
npm ci
npm run build:debug
npm run recipes -- rank
```

The alert ranking example prints sensor IDs **103, 101, 104, 102**.
Equal scores keep arrival order and missing scores come last.
Run `npm run recipes -- --list` for other examples.

## Start a standalone TypeScript app

After building from source, use `npm run create:app -- ../my-app rank`
to create a new sibling project and run its first check.

## Development

[Report a problem](https://github.com/valerypopoff/ndarx/issues) with a small
reproducer, input shape and dtype, Node version and `showRuntime()` output.
Leave out credentials and private data.

## License

[MIT](https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/LICENSE).
