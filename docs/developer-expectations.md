# What Node.js developers are likely to expect from ndarx

**23 December follow-up.** See the [qualified beta review](developer-fit-beta.md)
for the current ranking, public discovery check, deployment tests and
measurements on the installed archives. The sections below record the
earlier checkout and the work that led to qualification.

## Checkout follow-up

**The ten recommendations are implemented locally.** The ranked review
below records the earlier build. The [current checkout](getting-started.md#inspect-and-return-results)
now shows bounded previews, reads views and masks directly, exports
bounded JSON, reports offending shapes, accepts typed inputs and Float32
buffers, and explains precision near the first example. A [worker recipe](../examples/recipes/embeddings.ts),
matching-shape constructors, Float32 vector products and [numeric NPY](getting-started.md#exchange-numpy-files)
complete the implementation.

All 13 original task checks passed again on both Windows backends with
Node 22 and 24. The 2×3 example now displays its dtype, shape and six
values. JSON returns `{"dtype":"float64","shape":[2,3],"data":[1,2,3,4,5,6]}`.
The checkout has nine recipes and 133 exports. The [measurements](development.md#batch-embedding-queries)
support batching queries in a worker when responsiveness matters. The JS
loop still uses less process memory. This closes the inspection and common
interchange gaps in the tested scope. Multi-axis reductions, broad dtype
promotion, unrestricted Wasm use and general NumPy file loading remain outside it.

**Ready for local evaluation. Public release remains on hold.** Human
production use and qualification of a clean revision remain open. The
earlier kit still has seven recipes. Its evidence covers that kit only.

## Original review

**Decision · 22 December 2026 · Windows x64 checkout**

I would use ndarx today to evaluate a CPU data pipeline inside a Node service. I would wait before making it a production dependency. The strongest use cases are cleaning numeric packets, calibrating thresholds, fitting small models and filtering signals. A new test also found a promising use for batched Float32 vector search.

The biggest surprise comes after a successful calculation. A developer who logs an array, returns it from an HTTP handler or reads a column back as a list can reasonably think their data disappeared. Resolve that experience and show how to verify the numbers before spending another cycle on broad API coverage.

## Expectations ranked from most to least widespread

The target is a JavaScript or TypeScript developer adding dense numeric work to an existing Node service. I ranked expectations by how many of those workflows depend on them, how often they recur across independent sources and whether failure stops adoption. The tiers are more reliable than adjacent positions. **Strong** means usable today in the stated scope. **Partial** means a workaround or a significant limit. **Open** means evidence or distribution is missing. **Outside scope** means choose another tool for that requirement.

| Rank | What I expect as a developer | Current readiness | The test that matters |
|---:|---|---|---|
| 1 | I can verify the answer and understand the numerical limits | **Strong for tested operations, partial visibility** | Ordinary and extreme correlations, rank-deficient fits, reduced SVD and FFT reconstruction worked. A projection can still lose a half-tick mean or overflow unless I choose the right option. [Numerical checks](#numbers-a-developer-can-check) |
| 2 | I can install, import and deploy it on my Node version without building a toolchain | **Open for public use, strong local packaging** | Both offline installs worked. The project still has no published beta. The source route needs Rust. An older kit and the current checkout share a version. [Release evidence](#can-i-put-it-in-a-service) |
| 3 | I can create, reshape, slice, mask, broadcast and reduce arrays without rewriting the workflow | **Strong for dense float vectors and tables** | Row selection, column scaling, missing data, ranking and aligned selection worked. Multiple reduction axes, arbitrary ranks and general dtype promotion remain gaps. [API reference](api-reference.md) |
| 4 | I can find a working example and fix mistakes quickly | **Strong in the checkout, partial after installation** | Eight strict TS recipes, task search and standalone apps work. The distributed kit has seven. Some errors name the rule but omit the offending shapes or a remedy. |
| 5 | I can bring in real data and see or return the answer | **Partial, highest immediate usability payoff** | Good TypedArray isolation. Plain inspection and JSON obscure the values. Lists, masks and Float32 buffers need different paths. [Side-by-side check](#the-first-five-minutes) |
| 6 | The complete operation is worth replacing my loop | **Strong selectively** | Clear wins in calibration, regression and batched search. A short JS projection can still be faster and use less memory. [Timings](#when-is-it-worth-the-dependency) |
| 7 | TypeScript and both module styles work naturally | **Strong, with runtime limits** | Types reject some unsupported dtypes and infer result types. Strides and rank are checked at runtime. Both module entry points are declared. [Package](../package.json) |
| 8 | I can depend on consistent behavior and ongoing maintenance | **Open for production** | A changelog, MIT license, reporting procedure and release controls exist. No public upgrade history or independent production record. Some declarations still say alpha. This moves into the top three for a team approving dependencies. |
| 9 | Repeated work has predictable memory use and leaves the service responsive | **Partial** | Scopes, owned results, reusable destinations and worker examples are useful. Calls are synchronous. Large repeated jobs require native. Workers add memory. [Worker tests](worker-validation.md) |
| 10 | I can translate common NumPy code and move data between Python and Node | **Partial** | Familiar numerical operations and a [porting table](getting-started.md#port-a-numpy-workflow). Differences in construction, casts, axes and file interchange mean some ports still need adapters. |
| 11 | I get useful linear algebra, statistics and reproducible simulation | **Strong for small dense fits, partial breadth** | Solve, least squares with diagnostics, covariance, correlation, QR, Cholesky, reduced SVD and seeded uniform/normal draws. No supported general eigenvalue, determinant or inverse API. |
| 12 | I can solve a specialist task such as spectrum analysis, image preparation or vector ranking | **Strong building blocks, partial convenience** | Real 1-D filtering, depth selection and similarity search work. Float32 audio needs widening. No supported 2-D FFT or general convolution. |
| 13 | I get sparse computing, GPU acceleration, browser portability or a full Python stack | **Outside scope** | These can dominate an individual project. They have the lowest priority for the specified Node CPU audience. The Wasm fallback targets Node. |

## What developers actually said

- **Numerical trust.** The closest evidence I found was [stdlib’s 100 interviews about numerical JavaScript](https://blog.stdlib.io/lessons-learned-100-interviews-about-numerical-javascript/). A recurring concern among people coming from Python or R was how to tell if an implementation was sound. Test fixtures and independent references often existed out of sight. The group included maintainers and ecosystem stakeholders, 74 had never contributed to stdlib, and recruitment leaned on personal networks. This supports making numerical evidence visible. It cannot establish a percentage of Node users.
- **First use.** In [a study of 33 Node.js developers, figure 2](https://arxiv.org/pdf/2106.12239#page=6), all rated a README and a runnable example relevant to package quality, and 97% rated installability relevant. The small response pool limits generalization. One [NumJS user](https://stackoverflow.com/questions/62119181/how-to-install-numjs) spent hours stuck on an image dependency before any math ran. [TensorFlow.js users](https://github.com/tensorflow/tfjs/issues/8430) asked for a prebuilt binary so they could upgrade Node.
- **Approval at work.** In [16 industry interviews followed by a 115-person survey, table 2](https://arxiv.org/pdf/2005.12574#page=4), 62% rated maturity and stability highly influential, 55% usability, 51% documentation, 44% active maintenance and 32% performance. These are separate high-influence responses across software libraries. A [prospective numpy-ts integrator](https://www.reddit.com/r/typescript/comments/1rz5pj7/numpyts_is_now_810x_faster_with_wasm/) asked about future support before committing a pipeline. [State of JS 2024](https://2024.stateofjs.com/en-US/usage/) found 67% of respondents wrote more TypeScript than JavaScript. That is a useful reason to take declarations seriously.
- **Once a numerical library is in use.** The [NumPy survey of over 1,200 people, pp. 17–20](https://numpy.org/surveys/NumPy_usersurvey_2020_report.pdf#page=17) put performance, reliability and documentation ahead of new features. Regular use of random generation, linear algebra and Fourier transforms was 83%, 70% and 27% respectively. Among those who encountered a problem NumPy could not solve, 41% switched libraries and 5% filed an issue. These are Python signals. They show why an issue tracker alone is a weak demand estimate.

I did no recruitment. These are previously published interviews, surveys, reported problems and my own tests. No source measured ndarx adoption. The ranking is an inference for this audience. I have higher confidence in the first five themes than in the order of the specialist requests.

### A check against real issue lists

To check for themes I might miss by searching for specific problems, I also classified the first six unpinned open issue titles displayed per project, or all when fewer were visible. Each title has one primary category. These 27 titles include maintainers, repeated authors, older issues and browser questions. Titles describe needs or reports, without proving bugs. Some individual bodies were unavailable.

| Project | Capabilities or how to use them | Correctness, semantics or validation | Setup or runtime | Examples or readback | Performance or acceleration | Other or ambiguous |
|---|---|---|---|---|---|---|
| [NumJS](https://github.com/nicolaspanel/numjs/issues) | 148, 147 | — | — | 150, 145, 144 | — | 146 |
| [ndarray](https://github.com/scijs/ndarray/issues) | 47, 46 | 38, 37 | 48 | — | 39 | — |
| [ml-matrix](https://github.com/mljs/matrix/issues) | 202 | 222, 203 | 199, 174 | — | 186 | — |
| [mathjs](https://github.com/josdejong/mathjs/issues) | 3887 | 3890, 3888, 3883 | — | — | — | 3879, 3867 |
| [fft.js](https://github.com/indutny/fft.js/issues) | 23 | — | — | 27 | 2 | — |
| **Titles** | **7** | **7** | **3** | **4** | **3** | **3** |

The strongest theme here is ordinary use. Examples include [reshaping a matrix](https://github.com/scijs/ndarray/issues/46), [finding an extremum index](https://github.com/nicolaspanel/numjs/issues/147), [creating identity and matching arrays](https://github.com/nicolaspanel/numjs/issues/148) and [getting a spectrum from actual samples](https://github.com/indutny/fft.js/issues/27). The counts do not tell us that speed is unimportant. They leave out everyone who evaluated a package and quietly chose another.

## The first five minutes

A [TypeScript user extracting values](https://stackoverflow.com/questions/54201634/tensorflow-js-tensor2d-to-numerical-values-while-preserving-the-shape) wanted the shape preserved. A [Node developer working with Redis](https://stackoverflow.com/questions/76042821/how-to-create-a-blob-representation-of-a-vector-embedding-in-javascript-to-use-w) needed vector bytes. A useful array API has to complete the trip back to application data.

I constructed the same two-row matrix on Node 22.22.3 using the [locally pinned libraries](../benchmarks/package.json) and checked standard Node inspection and JSON serialization.

| Library | What I see when inspecting it | What JSON gives me |
|---|---|---|
| ndarx checkout | `[Object: null prototype] {}` | `{}` |
| ml-matrix 6.12.0 | Formatted values and dimensions | Nested numbers |
| mathjs 15.2.0 | Values, size and internal fields | A tagged matrix with data and size |
| ndarray 1.0.19 | Typed storage, shape, strides and offset | Object with storage and layout fields |
| numpy-ts 1.7.0 | Storage internals including data and shape | Circular-reference error. Explicit list export works on the transpose, indices and masks. |

This is the difference between getting the right answer internally and a useful response in a Node application. Here is a working route today.

```js
const np = require('ndarx')
const a = np.array([[1, 2, 3], [4, 5, 6]])
const column = a.getItem(':,1')
console.log(np.toTypedArray(column))           // Float64Array [2, 5]
console.log(a.T.copy().tolist())               // [[1,4], [2,5], [3,6]]
console.log(JSON.stringify({ rows: a.tolist() }))
```

Calling `a.T.tolist()`, `np.tolist(a.T)` or `column.tolist()` directly failed on all four configurations. The [implementation](../js/stable-api.ts) checks C-contiguity. The [reference summary](api-reference.md) does not spell out that limit on either list entry, though a [later example](getting-started.md) explains the copy. For an Int32 result use `toTypedArray`. For a Boolean mask, first cast to Int32. Index and Boolean arrays lack a direct supported list path. For large outputs preserve typed storage. JSON numbers also need an explicit policy for nonfinite values.

The strict TypeScript probe accepted a Float32 column-shaped query, rejected mixed floating dtypes and direct Boolean typed export, and inferred the expected result types. It also accepted calls that later failed on a strided column and a rank-one Float32 query. These constraints need to appear near the call in the editor.

**Porting cost.** `array(Float32Array.of(1,2))`, `zeros(3)`, 3-D nested input and `sum(x,{axis:[0,1]})` all failed. Use a typed constructor with a shape, `zeros([3])`, flat input plus reshape, and single-axis reductions where equivalent. Many operations require matching floats. `frombuffer` accepts Uint8 or Float64 and `toBuffer` takes Float64. [Python users moving arrays to JS](https://stackoverflow.com/questions/59050851/efficiently-save-numpy-array-and-load-in-javascript-as-a-typedarray) also need formats that preserve shape and dtype. The supported root lacks NPY/NPZ. The [experimental save format](../js/p2-io.ts) is specific to ndarx. The installed numpy-ts exposed NPY/NPZ helpers.

## Numbers a developer can check

The 13 local checks ran against the supported root on Windows x64 Node 22.22.3 and 24.15.0 with native and forced Wasm. The four reports matched on the checked values and observed restrictions. Some cases explicitly use the workaround. This establishes feasibility for the chosen examples. It gives no estimate of how many users would discover the workaround.

| Task or external motivation | Result |
|---|---|
| Reshape then reverse and slice, standardize columns, gather maxima with a tie | Correct element order, standardized rows of −1 and +1, first tied index selected |
| Clean aligned rows, skip NaNs for per-column p75, isolate a Buffer subview | Labels stayed aligned. Percentiles were 4 and 8. Changing the input and returned copy left stored values intact. |
| [Correlate Unix timestamps](https://github.com/josdejong/mathjs/issues/3883) | Three times starting at 1,700,000,000 against 10, 20, 30 gave 0.9999999999999999. Elapsed time and inputs scaled near 10^200 and 10^−200 also gave 1 within 10^−12. |
| [Dependent predictors](https://github.com/mljs/matrix/issues/125) and [wide SVD](https://github.com/mljs/matrix/issues/203) | Rank 1, minimum-norm weights approximately [0.6, 1.2]. The 2×4 matrix reconstructed within 9×10^−16. Reduced Vh has two rows and cannot supply the entire null space here. |
| [750 Hz audio](https://stackoverflow.com/questions/61547281/how-to-get-frequency-spectrum-from-an-audio-wav-file-using-fft-js-with-node-js) | A synthetic 2,048-sample Float32 tone at 48 kHz needed conversion to Float64. The correct peak was recovered and the inverse error was below 5×10^−16 against those widened samples. No WAV decoder was involved. |
| Unit-vector ranking, invalid input and recovery | The Float32 query needed a column shape. Norm, division, matrix multiply and stable ranking returned [2, 0, 1]. Bad dimensions and invalid axes raised errors. The next valid mean was 3.5. |
| Offset and overflow stress | For adjacent clock values, ordinary projected energy was twice the analytical value. Two opposite spikes of magnitude 2^513 among 4,096 samples gave infinity. `{ centering: 'relative' }` returned the correct 2^−46 and 2^1015. [Precision guide](getting-started.md#choosing-precision-for-sensor-data) |

[The compatibility contract](compatibility.md) distinguishes 67 operations tested against NumPy in a defined scope, 36 supported subsets and 22 intentional analogues. Its 125 records and the root’s 127 exports measure different things. Neither measures a percentage of NumPy coverage.

## When is it worth the dependency?

### New service example

[Embedding-utils](https://github.com/jparkerweb/embedding-utils) exemplifies a Node workflow using Float32 vectors and similarity search. [Developers also compare JS and Python outputs](https://github.com/huggingface/transformers.js/issues/36). I tested retrieval alone, with eight normalized queries against 8,192 resident 384-dimensional Float32 vectors. Each synthetic query was a slight perturbation of a known row. Every variant returned all expected top-one IDs. This test has large margins and says little about near ties, model parity or approximate search.

| Route for eight queries | Node 22 median / p95 ms | Node 24 median / p95 ms | Peak process MiB, 22 / 24 |
|---|---:|---:|---:|
| JS, eight scores accumulated per corpus row | 8.84 / 10.65 | 8.26 / 11.10 | 65 / 58 |
| Native, one matrix product per query | 2.69 / 3.78 | 2.68 / 3.26 | 88 / 82 |
| Native, one product for all eight | **0.58 / 0.84** | **0.66 / 0.81** | 98 / 93 |
| Wasm, one product per query | 12.04 / 15.64 | 13.43 / 15.78 | 97 / 90 |
| Wasm, one product for all eight | 2.34 / 2.80 | 2.45 / 3.83 | 98 / 94 |
| Native batch, warm worker | 0.80 / 1.04 | 0.79 / 1.08 | 110 / 109 |
| Wasm batch, warm worker | 2.77 / 3.88 | 2.74 / 4.42 | 109 / 110 |

The key choice was to make queries the rows and use `argmax(matmul(queries, corpus.T), { axis: 1 })`. In the measured batch the scores occupied 256 KiB. For substantially larger corpora or batches, check the matrix size before materializing it. JS streamed the maxima using less memory. Native batching saved about 75–78% of elapsed time versus eight separate native calls. On Wasm, batching changed which solution won against JS.

A [Node developer asked whether a native calculation leaves sockets responsive](https://stackoverflow.com/questions/66855844/is-it-necessary-to-place-tensorflow-js-computations-in-a-node-js-worker-thread). On Node 24 the median wait for a queued `setImmediate` callback fell from 2.47 ms during an inline Wasm batch to 0.05 ms with a warm worker. Peak process memory rose from 94 to 110 MiB. That is a scheduling probe, not a network latency guarantee. The [worker example](../examples/batch-preprocessing/README.md) already shows queuing and recovery.

**Method.** Three fresh processes per route and Node version, six warmups then 26 timed requests per process. Table entries are medians of process statistics. Query packing, import, calculation and returning IDs were timed. Workers include message round trips. Setup, corpus normalization, model inference and worker startup were excluded. Peaks include setup. The table uses the fastest of three JS loops tested. JS accumulated in Number precision and ndarx used Float32. Some comparisons were run in a second sequence. These are directional Windows measurements on synthetic data. Small tail differences are uncertain.

### Existing applications

Earlier [Windows Node 24 workflow measurements](workflow-comparison.md#application-results-after-the-fixes) give context. Native per-channel calibration took 126 µs against 933 for Pyodide and 1,272 for numpy-ts. Cleaning, fitting and forecasting took 288 µs against 560 for Pyodide and 905 for ml-matrix. A fixed four-channel projection took 18.7 µs against 17.4 for handwritten JS. For reusable cleaning, 17.8 versus 18.0 µs is effectively a tie. Those runs were not repeated for this review.

## Can I put it in a service?

**Evaluate locally today. Hold public release.** I reran `npm run beta:preflight` with an existing offline dependency cache on both Windows Node versions. Each backend on each version ran all eight installed recipes and passed 33 CSV, 68 batch, 73 array and five financial tests. All four recorded 2.421273 ms RMSE on 40 held-out predictions. This checks installation from local archives, relocation and locked reinstall. A developer starting with only the public package name still cannot reproduce it.

The [earlier beta rehearsal](../plan.md#p1-beta-preparation) covered 21 platform and Node pairs on one archive set at `6909566`. It had seven recipes and 173 tests per tier. The current build reports a null identity and the same version. This review supplies no new Linux, macOS or Node 26 qualification. The [beta criteria](beta.md#acceptance-before-launch) still require an identified revision, matched archives, full qualification and separate authorization. The earlier blind tasks were AI integrations. Human production use remains unverified.

Repeated workloads have more evidence than the first impression suggests. The [worker record](worker-validation.md) includes 300-job runs and fault recovery. Native Float64 process RSS rose about 26–29 MiB between jobs 20 and 300 in those runs. The [projector probe](benchmarking.md#projector-streams) separately recovered retained buffer storage after large bursts. Neither result promises a universal memory ceiling. [Wasm limits](runtime-support.md#node-targeted-wasm) apply to the examples and callers still need to set budgets.

| If I were building… | My choice today |
|---|---|
| A Node telemetry service, anomaly detector or small forecasting worker | Evaluate native ndarx and test one representative batch against an independent reference. |
| An embedding search demo with a modest resident matrix | Try the batched route. Test low-margin neighbors and peak memory on the real corpus. |
| One small fixed transformation | Keep the JS loop unless the array API improves correctness or removes substantial application code. |
| A large existing NumPy pipeline, especially with Python data files | Try numpy-ts for a wider JS port, or keep Python/NumPy through Pyodide when preserving Python behavior matters most. |
| A browser, GPU training pipeline or sparse solver | Choose a tool built for that runtime or representation. |

## Highest return on the next development cycle

These are recommendations. No publication, product code or roadmap changes were made.

1. **Make every result inspectable.** Start with a bounded Node preview showing dtype, shape and a few values. Show an explicit safe JSON response for small data. Make list export work directly on common strided views, masks and index arrays, or give a precise recovery hint. Check that inspecting a large view never creates a full-size copy. Keep implicit serialization of large data out of the hot path.
2. **Put trust evidence next to the first example.** Show the exact build, verified targets, a short input and reference answer, and a link to the tested scope. Include the projection precision choice, the meaning of reduced SVD and failure examples. Reconcile the alpha wording in the [entry point](../js/index.ts), [dtype declarations](../js/dtypes.ts) and [support policy](../SECURITY.md) with the beta contract. Make links resolve to the matching build.
3. **Make the common JS inputs natural.** Prioritize a clear TypedArray constructor path, Float32 Buffer exchange, and a vector-shaped Float32 query. Preserve input isolation, respect offsets and make copies explicit. Include actual shapes and a possible correction in failure messages.
4. **Ship one small service recipe.** Show a resident matrix, batched queries, ordinary JS IDs, worker placement, queue limits and recovery. Compare speed and memory with a plain JS loop. Use the current public API before designing new kernels.
5. **Close the most frequent porting gaps selectively.** Start with identity and matching-shape constructors and an NPY adapter example. Verify these on a real port before expanding scope to general indexing or dtype promotion. Defer GPU, browser and sparse work unless the chosen audience changes.

The first three address obstacles even a fast, accurate implementation can face. For a production decision, [qualifying a single clean build](beta.md) remains a separate requirement.
