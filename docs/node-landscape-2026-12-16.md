# Where ndarx stands among Node.js numerical libraries

16 December 2026 • Local pre-alpha assessment • Windows x64

**The strongest reason to try ndarx is a Node service that does several dense Float64 operations per request.** Think of a worker that standardizes eight sensor readings, projects them into scores and returns a summary. Native ndarx can do that in TypeScript with no Python installation. It showed promising matrix and preprocessing times and modest startup memory. On simple array transfers and joins, other choices did better.

For a general NumPy port to TypeScript I would start with **numpy-ts**. For running existing Python code I would start with **NumPy** itself. For one fixed transformation I would first measure a **TypedArray loop**. For a matrix solver I would start with **ml-matrix**. ndarx has a credible reason to compete in the space between these choices, but its current [distribution and support limits](../README.md#status) rule it out as a general production recommendation.

This review covers the supported root API. The criteria are numerical fidelity, work per request, peak memory, startup, data movement, installability and how much application code the developer must own. I selected alternatives by workload and used local measurements for performance comparisons.

## What developers can choose

| Need | Shortlist | How ndarx compares |
| --- | --- | --- |
| Port a NumPy-style algorithm to TypeScript | [numpy-ts](https://github.com/dupontcyborg/numpy-ts) | The closest direct rival. It documents broad NumPy coverage, TypeScript types, Wasm SIMD and Node, browser, Deno and Bun support. Its own count of 476 of 507 functions measures a different thing from ndarx's scoped behavior tests. ndarx's case rests on native CPU performance, startup and memory in Node. |
| Keep existing Python and NumPy source | [Pyodide + NumPy](https://github.com/pyodide/pyodide) | Runs Python compiled to Wasm inside Node or a browser. Best match here for reusing Python in-process without a system Python install, provided the needed packages are available. Budget for interpreter and package loading, data conversion and [proxy lifetimes](https://pyodide.org/en/stable/usage/type-conversions.html). ndarx requires a TypeScript or JavaScript port. |
| Use the native scientific Python stack | [Native NumPy](https://numpy.org/doc/stable/reference/index.html) via a Python worker, service or [pymport](https://github.com/mmomtchev/pymport) | Retains native Python packages and the machine's numerical backend. Adds Python environment management and either a binding or an interprocess boundary. Native NumPy needs a separate performance comparison from Pyodide. |
| Run one hot, stable transform | [Float64Array or Float32Array](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Typed_arrays) | A loop can combine several steps in one pass with reusable buffers. It used the least memory in the two local comparisons below. The developer owns shape checks, precision, corner cases and maintenance. |
| Build from numerical primitives | [stdlib arrays](https://github.com/stdlib-js/ndarray-array), [BLAS](https://github.com/stdlib-js/blas) and [statistics](https://github.com/stdlib-js/stats-base) | A strong modular alternative with explicit dtypes, casting and copying options. Choose the routines you need. ndarx offers a smaller unified array API and runtime selection. No head-to-head timing here. |
| Operate on existing JS buffers and unconventional strides | [SciJS ndarray](https://github.com/scijs/ndarray), [ndarray-ops](https://github.com/scijs/ndarray-ops) and [ndarray-gemm](https://github.com/scijs/ndarray-gemm) | Views can wrap JS storage with shape, strides and offset, and operations can write directly to a chosen output. This can avoid copies. ndarx keeps JS-owned data independent of its backend, with a cost at each crossing. |
| Matrix algebra, fitting and covariance | [ml-matrix](https://mljs.github.io/matrix/modules.html) | Matrix views, LU, QR, SVD, eigen and Cholesky decompositions make it a better fit for solvers. It was close in memory and caught a precision case below. ndarx adds multidimensional workflows and native dense products. |
| Expressions, units, symbolic or sparse mathematics | [math.js](https://mathjs.org/) and its [matrix types](https://mathjs.org/docs/datatypes/matrices.html) | A much broader mathematical environment. Its full entry point used more memory in this test. A customized build is a separate comparison. |
| Maintain a NumJS-style application | [NumJS](https://github.com/nicolaspanel/numjs) and [@d4c/numjs](https://github.com/grimmerk/numjs) | Familiar array idioms. Original NumJS brought in a native image dependency even for numeric calls here. The TypeScript fork is a distinct Node/browser option and was not measured. |
| Evaluate other array and linear algebra packages | [ND4JS](https://github.com/DirkToewe/nd4js), [Vectorious](https://github.com/mateogianolio/vectorious), [Numeric.js](https://github.com/sloisel/numeric) | ND4JS combines arrays and optimization. Vectorious documents TypeScript and native BLAS/LAPACK acceleration. Numeric.js is an established JavaScript numerical toolkit. Check the target runtime and binding availability before committing to a port. |
| Train models, differentiate or run tensor workloads | [TensorFlow.js](https://www.tensorflow.org/js/guide/nodejs) and [jax-js](https://github.com/ekzhang/jax-js) | TensorFlow.js offers distinct JS, native CPU and GPU packages. [Its tensor types](https://www.tensorflow.org/js/guide/tensors_operations) favor Float32. jax-js offers differentiation and kernel fusion, with Wasm listed for Node. ndarx has no supported training or GPU stack. |
| Vector similarity and embeddings | [NumKong](https://github.com/ashvardanian/NumKong/blob/main/javascript/README.md) | Direct TypedArray dot products and distances with specialized precision choices. A strong candidate when the task is scoring vectors. Test the actual vector length and dtype before choosing a full array framework. |

**Other common substitutes depend on the surrounding job.** For statistical functions alone, consider [simple-statistics](https://github.com/simple-statistics/simple-statistics), [jStat](https://jstat.github.io/overview.html) or [numbers.js](https://github.com/numbers/numbers.js). For a table pipeline, consider [nodejs-polars](https://github.com/pola-rs/nodejs-polars), [Danfo.js](https://github.com/javascriptdata/danfojs) or [DuckDB](https://duckdb.org/docs/stable/clients/node_neo/overview). [Arrow JS](https://arrow.apache.org/docs/js/) addresses columnar interchange. For model inference, graphics transforms, FFTs or custom GPU kernels, respectively, consider [ONNX Runtime Node](https://onnxruntime.ai/docs/get-started/with-javascript/node.html), [gl-matrix](https://github.com/toji/gl-matrix), [fft.js](https://github.com/indutny/fft.js) or [GPU.js](https://gpu.rocks/). A faster dense matrix multiply alone tells us little about these tasks.

**Version warning.** The [installed comparisons](../benchmarks/package.json) used numpy-ts 1.7.0 and ml-matrix 6.12.0. [numpy-ts 1.8.0](https://github.com/dupontcyborg/numpy-ts/releases/tag/v1.8.0) includes additional Wasm, complex and correctness work. [Newer ml-matrix releases](https://github.com/mljs/matrix/blob/main/CHANGELOG.md) add specialized Gram and transpose products. Rerun those versions separately before making a current recommendation based on speed.

## Speed depends on the work between copies

The following is one **historical** three-way comparison on 14 December. All 18 workloads passed the numerical checks. **Zero of 18 met the project's timing stability rule** when I rechecked the raw rounds. Read the table as a guide to promising and weak workloads. A precise speed ratio for today's build remains open.

All values are milliseconds per call, lower is better. Each warm cell is the reciprocal of median throughput. Each load cell is a median across 54 fresh Node processes. Pyodide's NumPy wheel was already cached.

| Work | Native ndarx | numpy-ts 1.7.0 | Pyodide 314.0.8 + NumPy 2.4.6 |
| --- | ---: | ---: | ---: |
| Load adapter, including runtime setup | 17.4 | 222.8 | 2,166 |
| Multiply two 256 × 256 matrices | 0.919 | 2.178 | 13.38 |
| Multiply two 512 × 512 matrices | 4.44 | 13.37 | 126.51 |
| Standardize and project 1,000 rows | 0.463 | 3.166 | 0.584 |
| Standardize and project 100,000 rows | 9.36 | 58.56 | 15.69 |
| Same 100,000 rows in a new worker each call | 100.24 | 302.25 | 1,597.76 |
| Add 1,000 values | 0.0122 | 0.0062 | 0.0128 |
| Add 1 million values | 2.53 | 3.81 | 2.69 |
| Sum 1 million values | 0.468 | 0.318 | 0.451 |
| Sum 10 million values | 7.80 | 4.76 | 6.96 |
| Join two 100,000-value rows | 0.624 | 0.441 | 0.386 |
| Import and export 100,000 values | 0.2485 | 0.1425 | 0.1923 |
| Import and export 1 million values | 2.31 | 2.22 | 2.06 |

**The cost of the job matters more than the biggest ratio.** At 512 × 512 the three ndarx process medians spanned 4.42–5.41 ms, numpy-ts 13.09–16.42 ms and Pyodide 120.74–175.42 ms. In contrast, a join took 0.596–0.628 ms with ndarx and 0.368–0.398 ms with Pyodide. The preprocessing gap with Pyodide narrowed greatly when both runtimes stayed loaded. Reusing a worker is a separate design choice from choosing a library.

- **Timing boundary.** Windows x64, Core Ultra 5 245KF, Node 22.22.3, local release-mode Rust binary `88fe6576…`. Three processes, three warmups and six measured rounds per process. Thread settings requested one thread. Operation inputs were prepared in advance. The output had to be usable in JS. Workflows include input conversion, eight features, two scores per row and full projection export before selecting the first row. The new-worker case includes cloning, messaging and termination. The [runner](benchmarking.md#pyodide-with-numpy) loaded CPython 3.14.2 in Wasm. Load measurements include verification and adapter setup, and exclude downloads.
- **Reliability.** The [stability rule](node-readiness-2026-12-14.md#what-the-raw-rounds-show) limits relative median absolute deviation to 5% and relative range to 10% within processes and across their medians. The [December 16 control](benchmarking.md#timing-control-on-16-december) saw an 18.09% throughput difference for the very same ndarx installation on one addition case. That precludes a fresh performance verdict. No new comparative timings were taken for this review.
- **How well does the pattern hold up?** A [different development build](node-readiness-2026-12-14.md#direct-node-comparison) also showed lower times than numpy-ts for matrices and preprocessing and higher times for joins and transfers. The ordering for large sums reversed. Again, 0 of 13 pairs passed the stability rule. The builds cannot be combined into a league table.

### Two important baselines

**Handwritten JavaScript.** A separate September diagnostic at `62b794f` had a specialized TypedArray loop at 11.49 ms versus ndarx at 21.08 ms for 100,000-row inline preprocessing. For 512 × 512 multiplication, that particular loop took 118.24 ms versus 7.08 ms for ndarx. This older code and workload predate the current numerical conditioning and memory changes. Comparing the 11.49 ms from September directly with the 9.36 ms above would give an invalid conclusion about today's winner.

**Native Python.** In a [separate Windows operation-only test](node-readiness-2026-12-14.md#what-changes-when-python-is-available), historical ndarx throughput relative to installed NumPy 2.5.3 was 0.16× for adding 100,000 values, 1.59× for adding a million, 0.77× for 256-square multiplication and 1.00× at 512. That test omitted JS readback. Native BLAS performance, Python integration overhead and the cost of a long-lived Python service are distinct questions. The large Pyodide gap does not establish a lead over native NumPy.

There is no defensible current speed ranking here for ml-matrix, stdlib, SciJS, math.js, NumJS, TensorFlow.js, GPU or native BLAS bindings. The memory test below is independent of timing.

## Memory and efficiency

### Fresh processes, one 256 × 256 product

I ran ten configurations three times each on December 16. **All 30 passed.** Each process started around 40.3 MiB. The table shows the median peak resident memory of the whole process through each milestone, in MiB. Both measurement columns include loading. These are high-water marks, so subtracting one from the other would not isolate a routine's allocations.

| Configuration | Through load | Through first JS result | Range of final peaks |
| --- | ---: | ---: | ---: |
| Handwritten TypedArray loop | 40.3 | 44.0 | 43.9–44.0 |
| ndarray 1.0.19 + ndarray-gemm 1.0.0 | 40.7 | 45.6 | 45.6–45.7 |
| ml-matrix 6.12.0 | 42.2 | 49.0 | 49.0–49.1 |
| **ndarx native** | **44.2** | **49.6** | **49.5–49.7** |
| ndarx forced Wasm, relaxed SIMD | 45.8 | 55.2 | 55.2–55.4 |
| numpy-ts 1.7.0 | 61.7 | 65.3 | 65.2–65.5 |
| NumJS 0.16.1 numeric class only | 54.3 | 69.0 | 68.9–69.2 |
| @tensorflow/tfjs 4.22.0 JS CPU, Float32 | 60.7 | 76.7 | 76.7–76.7 |
| math.js 15.2.0 full package | 104.2 | 111.9 | 109.1–112.5 |
| Pyodide 314.0.8 + NumPy 2.4.6 | 187.7 | 187.7 | 186.8–191.3 |

The useful finding is that native ndarx's overall footprint here was near a dedicated JS matrix library and below the broader Wasm environments. Small differences such as 0.6 MiB carry little weight. Loading dominates this small job. The same ordering need not hold for a long-lived service or a larger matrix.

**Method.** Windows x64, Node 22.22.3. Each fresh process loaded one implementation, built two deterministic dense typed arrays, multiplied them and produced an independent flat typed result. Inputs used small binary fractions so all products and sums could be represented exactly even in Float32. I verified all 65,536 results against a direct calculation and checked both inputs for mutation after reading `process.resourceUsage().maxRSS`. Configuration order rotated across three passes. Normal garbage collection, no forced collections. Measurements include each adapter's conversions, any nested arrays and, for Pyodide, local wheel verification. Memory during grading is excluded.

All paths used Float64 except TensorFlow.js. Its result describes the JS CPU backend only. NumJS's normal entry failed to load `sharp.node` in this scripts-disabled dependency tree. The [numeric adapter](../benchmarks/numjs-numeric.cjs) bypassed that image stack. The result says nothing about the fork's memory or a normal NumJS installation.

### Preprocessing and repeated requests

An independent [installed workflow comparison](benchmarking.md#installed-preprocessing-memory) used the same numerical safeguards across three implementations. Each request standardized eight Float64 features and projected two scores per row. All 54 fresh processes passed the value and input checks. Median peak process RSS includes startup, fixture generation, source verification and the reference computation.

| Work | TypedArrays | Native ndarx | numpy-ts 1.7.0 |
| --- | ---: | ---: | ---: |
| 100,000 rows, inline, means and first projected row | 56.9 MiB | 85.2 MiB | 97.2 MiB |
| Same work, new worker | 82.0 MiB | 109.1 MiB | 145.2 MiB |
| 1,000 rows, full projection, inline | 43.5 MiB | 49.5 MiB | 64.8 MiB |
| 1,000 rows, summary only, inline | 43.9 MiB | 49.9 MiB | 64.9 MiB |

A smaller response does not guarantee a smaller peak. At 1,000 rows a summary returns 64 bytes instead of 16,000, yet both paths still compute the projection. With a **persistent native worker** and four million-row jobs with eight features and eight outputs, [blocked summaries](native-memory-ownership.md#blocked-native-summaries) lowered median peak RSS on Node 22 from 733.3 to 508.7 MiB for Float64 and from 489.9 to 313.7 MiB for Float32. All 64 injected failures across the wider checks allowed queued work to continue. This compared two versions of our example. Other libraries did not run that soak.

The [latency follow-up](benchmarking.md#persistent-summary-worker-timing) found the blocked path took longer in 23 of 24 paired million-row observations. The measurements were noisy. Treat this as a possible cost of the memory saving. Data still travels through an exported block and an assembled score import.

## Accuracy can change the choice

A fresh test exposed a case where NumPy compatibility gives the wrong mathematical answer. I computed **population standard deviation down each column** of a 100,000 × 8 row-major Float64 matrix. Every column was identical to the others. The values 10¹⁶ − 2 and 10¹⁶ + 2 are exactly representable as Float64.

| Values in each column | Exact | Native ndarx | numpy-ts 1.7.0 | NumPy 2.4.6 via Pyodide | ml-matrix 6.12.0 |
| --- | ---: | ---: | ---: | ---: | ---: |
| All zero | 0 | 0 | 0 | 0 | 0 |
| Alternating −2 and +2 | 2 | 2 | 2 | 2 | 2 |
| All 10¹⁶ | 0 | 26,848 | 26,848 | 26,848 | 0 |
| Alternating 10¹⁶ − 2 and 10¹⁶ + 2 | 2 | 2 | 2 | 2 | 2 |

Rounding when estimating a large mean can create a fictitious spread. The result depends on layout and reduction order. The table records the original installation. The [subsequent column correction](implementation/07-numerical-correctness.md#column-statistics) returned zero on the constant case in local native and scalar Wasm builds. The [batch example](../examples/batch-preprocessing/README.md) still checks represented variation independently, rejects constant features and shifts the data before normalizing. This one counterexample cannot establish a general accuracy ranking.

## What would block a port to ndarx?

| Decision | Current root behavior | Effect on an application |
| --- | --- | --- |
| How much NumPy can I reuse? | The [public reference](api-reference.md) has 60 runtime exports including helpers and errors, plus 23 supported array members. The [compatibility manifest](tier1-compatibility.json) has 58 records, 50 parity-tested within scope, three subsets and five intentional analogues. Its validator reports 336 randomized cases. | Check the actual arguments, layouts, dtypes and error behavior of every needed operation. Neither the count nor the experimental namespace measures percentage compatibility with NumPy. |
| Will my shapes work? | Same-dtype floating arithmetic supports [trailing-axis broadcasting](https://numpy.org/doc/stable/user/basics.broadcasting.html) through rank three. Dense rank-two products accept supported C and Fortran layouts and transposes. Float64 also covers vector pairs and equal rank-three batches. | General batch broadcasting, arbitrary fancy indexing and mixed-rank matrix products require a rewrite. |
| Can I lower precision? | Float64 is the default. Float32 supports explicit typed import/export, arithmetic, reductions and rank-two products. Its accumulators also use Float32. | Check the [operation-specific limits](alpha-limitations.md). The [later Float32 update](benchmarking.md#float32-depth-filtering) adds comparisons and masking. Mixed array promotion, Float32 joins and dot are missing. Boolean and integer roles are limited. General complex, sparse and arbitrary-precision workflows need a different library. |
| Can I keep my buffers? | Views can share backend storage. Public TypedArray and Buffer transfers copy. JS outputs are independent. | Good isolation for callers. Repeated readback, copying, and importing can dominate. No supported DLPack, Arrow, memory-mapped or NumPy file interchange contract. |
| Can I run it in my deployment? | TypeScript definitions, CommonJS and import entry points, native Rust via Node-API and a Node-targeted Wasm fallback. [Target runtimes](runtime-support.md) are Node 22 and 24, seven OS/architecture combinations with explicit platform floors. | Source and local archives only during pre-alpha. Browser, Bun and Deno are outside the target. Check `showRuntime()` for the loaded backend. |
| Can I keep serving requests? | Heavy calls execute synchronously. The [bounded worker example](../examples/batch-preprocessing/README.md) moves computation off the request thread and handles rejected jobs. | Treat the worker and its limits as application code. Repeated large requests need native. Wasm exceeded the 1 GiB stop in the million-row stress test. A 1 GiB per-array limit cannot cap total process memory. |

## What would change the recommendation?

1. **Make the direct statistics API trustworthy on difficult data.** Resolve the constant-column case explicitly, including the tradeoff with NumPy parity. Keep ordinary, large-offset and small-spread reference tests across layouts and precisions. Users should not have to study the worker example to discover a numerical pitfall.
2. **Prove the service workload.** On a host where the same build gives repeatable times, compare the current installed native worker with current numpy-ts, a specialized TypedArray loop and Pyodide. Add ml-matrix for matrix tasks and stdlib for reductions. Keep historical pins as a separate baseline. Measure fresh inputs and reused arrays, median and tail latency, peak and post-drain memory, event-loop delay and failed-job recovery with identical results.
3. **Cut avoidable data movement.** Profile import, output copies, finite checks and joins separately. Validate the summary block threshold. Preserve input ownership, failure behavior and accuracy. Prioritize the whole request over a peak matrix throughput headline.
4. **Expand only where ports get stuck.** Start with Float32 consistency, shape and dtype coverage, output reuse and common matrix operations. Collect examples of blocked ports before investing in GPU training, symbolic mathematics or a new data-frame API.

These are recommendations from the comparison. The [project plan](../plan.md) owns execution order. This review changes no runtime behavior or release status.

### Evidence trail

The new memory and standard-deviation probes used the ordinary local installation under `target/summary-1216/installed/consumer`. The native binary SHA-256 was `4b58107d8e6fb2607f8eb900da5c3238a879db1a2e4b0711c3c0d375d6402078`. The forced relaxed-SIMD Wasm SHA-256 was `68e6034e644a699b00a512210d7218a43fa9032299453a13a5b3f8f2546f37e4`. The installed preprocessing comparison used an [earlier binary](benchmarking.md#timing-control-on-16-december).

Local records are ignored by Git. The fresh probes and their results are `target/node-landscape-1216/{probe,spread}.{mjs,json}`. The three-way timings are `benchmarks/reports/pyodide-2026-12-14-{operations,inline,worker}.json`. The older loop reference is `benchmarks/reports/workflow-full-62b794f-local-quiet.json`, described in the [September measurements](speed-claim-plan.md). None of these is a published package benchmark.
