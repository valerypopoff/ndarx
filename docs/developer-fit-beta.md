# Would a Node.js developer choose ndarx?

**23 December 2026 · [0.1.0-beta.1 at 1074a92](https://github.com/valerypopoff/ndarx/commit/1074a92a415c58ad56cc55f4303846663829f334) · Unpublished**

**Scope of the review.** The findings below describe the unchanged
archives and public repository at review time. For the implementation
since then, see the [checkout follow-up](../plan.md#developer-fit-follow-up-23-december)
and [deployment checks](deployment.md). No source or package was published
by that follow-up.

**I would shortlist ndarx for repeated dense numerical work in a Node
service.** For example, a telemetry team can ignore missing readings,
calibrate each sensor, score new frames and return a small JSON response
without deploying Python. The strongest reason to switch is a complete
job that gets simpler and measurably faster. A developer doing one small
calculation has a good reason to stay with JavaScript.

The [earlier review](developer-expectations.md#original-review) highlighted
unreadable results, awkward data exchange and incomplete qualification.
Those have improved substantially. The biggest remaining obstacles are
finding the right build, trusting its documented behavior and deploying it
the way a team actually ships Node applications.

## Ranked expectations

The audience is a JS or TS developer adding dense CPU computation to an
existing Node application. Rank reflects how broadly a need applies, whether
failure ends evaluation and strength of evidence. These are judgment calls,
not population percentages. The first four are frequent reasons to stop.
Maintenance moves up for production approval, portability for a shared web
application and performance for a team replacing an existing bottleneck.

| Rank | Question a developer asks | Assessment of this beta |
|---:|---|---|
| 1 | Does this solve my task, and can I see a working example quickly? | **Weak public introduction, strong examples.** The default branch describes an alpha. The beta has nine tested recipes with expected results. Search finds forecasting, percentiles and cosine similarity, but several common terms lead nowhere. |
| 2 | Can I install it in my project and ship it on my platform? | **Strong archive installs, incomplete distribution.** All 21 combinations passed. Public npm installation is unavailable. Bundling needs explicit configuration. |
| 3 | Can I trust the answer, including unusual data? | **Strong in the stated scope.** Independent fixtures, numerical diagnostics and backend tests are credible. One API reference entry contradicts the code. Familiar NumPy names can have different defaults. |
| 4 | Can I finish the workflow without escaping into custom loops everywhere? | **Strong for dense floating-point tables and vectors.** Slicing, masks, aligned selection, broadcasting, missing data, reductions, ranking and fitting work together. Multi-axis reductions, automatic dtype promotion and general indexing remain limited. |
| 5 | Will our team be able to support this dependency? | **Open for production.** MIT, notices, SBOMs, audits, [safety tests](https://github.com/valerypopoff/ndarx/actions/runs/51168442176) and a [reporting policy](../SECURITY.md) help. No established public release history, independently demonstrated production use or signed beta. |
| 6 | Does this fit JS and TypeScript data I already have? | **Strong.** Typed arrays, Buffer spans, logical views, ownership checks, inspection and bounded JSON worked. ESM, CommonJS and strict TypeScript passed. Missing sensor values require an explicit JSON policy. |
| 7 | Is it worth replacing my loop or existing dependency? | **Strong selectively.** Repeated large calibration beat two JS baselines and numpy-ts. The small and one-off cases favored JS. A benchmark for one kernel cannot answer this. |
| 8 | Will the service stay responsive and within memory limits? | **Conditional.** Synchronous calls, worker placement, queue limits, buffer reuse and the actual backend matter. Keep large repeated jobs native. A successful fallback import alone gives no throughput guarantee. |
| 9 | Can I port NumPy code and transfer existing data? | **Partial.** Numeric NPY worked both ways. Axis conventions, rank, return types, casts and file formats need attention. No general NPZ or object array support. |
| 10 | Does it cover the specialist operation I need? | **Depends on the job.** Least squares with rank diagnostics, reduced SVD, covariance, Cholesky and 1-D real filtering are useful. General eigendecomposition, 2-D FFT and convolution are missing from the supported root. |
| 11 | Does it cover browser, GPU, sparse or Python-specific work? | **Outside the target.** A hard requirement here rules out this beta. This is low priority for the chosen audience only. |

## Why these priorities

- In a [survey of 118 JavaScript developers, table 3](https://arxiv.org/pdf/2204.04562#page=6),
  documentation ranked highest among the package selection signals studied.
  Downloads and stars also mattered. A new library has little social proof,
  so make it cheap to evaluate on its merits. A [separate Node study, figure 2](https://arxiv.org/pdf/2106.12239#page=6)
  found all 33 respondents considered a runnable example relevant to quality
  and 97% considered installation relevant. Neither study measured ndarx.
- The [2025 Stack Overflow survey](https://survey.stackoverflow.co/2025/work)
  ranked API completeness, reputation for quality and ease of use ahead of
  reliability and latency for work projects. Security and privacy were
  prominent reasons for rejection. A [115-person cross-language survey, table 2](https://arxiv.org/pdf/2005.12574#page=4)
  found 62% rated maturity and stability highly influential. Shipping
  frequently alone was far less persuasive.
- The [stdlib team's 100 interviews](https://blog.stdlib.io/lessons-learned-100-interviews-about-numerical-javascript/)
  are especially relevant to scientific JS. People crossing over from
  Python or R struggled to establish whether the math was sound.
  Interviewees included maintainers and ecosystem participants. This was
  a qualitative sample, not a representative poll.

### What people actually asked about

I reviewed the ten newest issues by creation date returned for each of six
libraries, including closed issues and excluding pull requests. I assigned
one primary topic per issue. A question about a confusing result counts as
behavior even when the implementation may be correct. A broken example
counts as guidance. Explicit requests for additions count as capability.

| Repository and issue numbers | Behavior or validation | Examples or how to use it | Capability | Setup or types | Speed or acceleration | Other |
|---|---|---|---|---|---|---|
| [numpy-ts](https://github.com/dupontcyborg/numpy-ts/issues) | 185, 161, 82 | 172, 51 | 105, 86 | 140 | — | 127, 45 |
| [ml-matrix](https://github.com/mljs/matrix/issues) | 222, 203, 196, 195, 187 | 202 | — | 199 | 186 | 206, 200 |
| [ndarray](https://github.com/scijs/ndarray/issues) | 44, 38, 37 | 47, 46, 36 | 40 | 48 | 42, 39 | — |
| [mathjs](https://github.com/josdejong/mathjs/issues) | 3890, 3888, 3883, 3865, 3862, 3855 | — | 3887, 3875 | — | — | 3879, 3867 |
| [fft.js](https://github.com/indutny/fft.js/issues) | 26, 25, 21 | 27, 22, 10, 7 | 23, 12 | 6 | — | — |
| [NumJS](https://github.com/nicolaspanel/numjs/issues) | 139 | 150, 145, 144, 135 | 148, 147, 142 | 133 | — | 146 |
| **60 total** | **21** | **14** | **10** | **5** | **3** | **7** |
| **35 absent from the earlier sample** | **14** | **7** | **6** | **3** | **1** | **4** |

For example, developers asked about [matrix-vector behavior contradicting
documentation](https://github.com/dupontcyborg/numpy-ts/issues/51),
[wide-matrix SVD](https://github.com/mljs/matrix/issues/203),
[real Float32 audio](https://github.com/indutny/fft.js/issues/27) and
[trust in production](https://github.com/nicolaspanel/numjs/issues/146).
The first example has a direct parallel in this beta.

The sample includes 27 closed reports and dates from 2017 to 2026.
Only 22 were opened in 2026. Equal project weighting, repeated reporters,
maintainer work, browser questions and subjective classification limit the
inference. These are reports, not confirmed current defects or votes.
People who silently rejected a library are absent. In particular, three
speed or acceleration issues do not establish low demand for performance.

## What changed when I tried the qualified packages

### Public discovery and installation

At review time the [default branch](https://github.com/valerypopoff/ndarx/blob/5d1616bc035dfc9f47e62094cb157bf16747aa08/README.md)
showed an alpha and listed outstanding gates. There were no public
[GitHub releases](https://github.com/valerypopoff/ndarx/releases).
An anonymous GET for the exact beta version on the npm registry returned
404. The [candidate README](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/README.md)
distinguishes an older kit, a source checkout, archives and a future npm
install. Both kits carry the same version. Use the build identity to
distinguish them.

I revalidated the [21 retained reports](https://github.com/valerypopoff/ndarx/actions/runs/51168406361)
against source `1074a92a415c58ad56cc55f4303846663829f334` and manifest
`be6d6c38af0743f205b2a9a0a34f2ca626d7fbb1db1c062a9975793dc778777d`.
All seven platforms on Node 22, 24 and 26 passed both backends, nine
recipes, 179 application tests per tier, held-out forecasts and the
installation and recovery sequence. The two prior independent blind
sessions tested AI onboarding. No outside developers were recruited.

For this review I installed the archives into two fresh Windows x64
consumers offline with cached dependencies, one with the matching addon
and one with only the root. All 13 [earlier tasks](developer-expectations.md#numbers-a-developer-can-check)
passed in all four Node 22.22.3 and 24.15.0 combinations. Strict TS 5.9.3
passed with NodeNext and bundler resolution, exact optional properties,
unchecked index protection and library checks enabled. The native
consumer's dependency tree occupied 14.8 MiB of file contents versus
10.0 MiB for Wasm alone, including types and dependencies.

### Deployment surprise

I bundled the README matrix-vector example with esbuild 0.25.12 for Node.
Both module formats built without an error. Ordinary inlining then failed
on **8 of 8** launches across both tiers and Node versions. CommonJS lost
the binding path. ESM failed on `__dirname`. All **8 of 8** externalized
launches returned `[5,11]` and reported the intended backend and revision.

```sh
esbuild consumer.ts --bundle --platform=node --target=node22 --external:ndarx --format=esm --outfile=app.mjs
node app.mjs
```

Ship the installed package alongside the bundle, including the optional
addon for the deployment target if native execution is required.
[Sharp gives similar guidance](https://sharp.pixelplumbing.com/install/#esbuild).
Check the [runtime floors](runtime-support.md#native-targets-and-floors)
separately. For example, [managed Lambda Node 22 and 24](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html)
use [Amazon Linux 2023 with glibc 2.34](https://docs.aws.amazon.com/linux/al2023/ug/core-glibc.html),
below the declared 2.36 floor. The subsequent [local runtime emulator
checks](deployment.md#local-container-checks) leave that support limit in place.

### Numerical trust and migration

- **Contradictory guidance.** The [archived reference](https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/docs/api-reference.md#runtime-exports)
  incorrectly excluded Float32 vectors from `matmul`. The [current reference](api-reference.md#runtime-exports) fixes this. The [behavioral contract](tier1-compatibility.json),
  [guide](getting-started.md#inspect-and-return-results) and observed runtime
  support them. Both backends also read a big-endian, Fortran-order Float32
  NPY from NumPy 2.2.6, multiplied it by a vector and wrote results that
  Python read back exactly as Float32 `[3.5,9]`.
- **A plausible wrong port.** For `[[1,2,3],[3,1,8],[4,5,1]]`, the
  correlation at position `[0,1]` was 0.576557 in ndarx and 0.693375 with
  [NumPy defaults](https://numpy.org/doc/stable/reference/generated/numpy.corrcoef.html).
  Both outputs are 3×3. ndarx matched NumPy with `rowvar=False` to within
  1e-12 throughout. The default orientation changes the question.
- **Boundary behavior.** Inspired by [reported dtype and reduction surprises](https://github.com/dupontcyborg/numpy-ts/issues/185),
  I checked that Float32 infinity replacement stays finite, mixed floating
  `where` fails explicitly and `std([7,9,255], axis=0)` gives 116.439779
  as a rank-zero array. Use `.tolist()` for the number. Reducing a 2×3×4
  contiguous tensor over the first two dimensions needed a reshape to 6×4.
- **Missing data.** A completely offline channel yielded NaN at p99.
  The guarded JSON export rejected it. Mapping the small result to explicit
  nulls preserved the distinction between missing data and a zero threshold.
  Buffer subviews respected their byte ranges and remained isolated.

The [compatibility inventory](compatibility.md#current-tier-1-milestone)
has 67 narrowly fixture-tested records, 40 supported subsets and 25
intentional analogues. Those numbers do not estimate NumPy coverage.

## When would I replace handwritten JS?

I tested one complete service calculation on the installed beta. Each
request received eight interleaved Float64 channels, skipped missing
values, calculated the median and p99, counted alarms in a separate
packet and serialized a JSON response. One of two alternating inputs had
a completely offline channel. Here the [scoped operation](../examples/recipes/repair.ts)
replaces manual column packing and selection.

**Windows x64, Node 24.15.0.** First request includes module loading
and a 4,096-row request. Warm columns give median / p95 in microseconds.
RSS is the whole process immediately after the first response.

| Route | First request, ms | Warm 32 rows, µs | Warm 4,096 rows, µs | RSS, MiB |
|---|---:|---:|---:|---:|
| JS with reusable scratch and full sort | 2.88 | 8.3 / 15 | 1,596 / 1,711 | 45.6 |
| JS with reusable scratch and quickselect | 2.33 | 8.0 / 22 | 463 / 611 | 45.0 |
| ndarx native | 24.61 | 19.6 / 84 | 104 / 153 | 48.4 |
| ndarx Wasm | 30.53 | 22.3 / 86 | 128 / 220 | 50.6 |
| numpy-ts 1.8.0 | 250.13 | 43.4 / 96 | 1,362 / 1,601 | 69.3 |

On Node 22.22.3, corresponding large warm medians were 1,591, 569,
108, 125 and 1,471 µs. JS again won small requests and first use.
In a second paired series with the faster JS control, native medians were
103.5 µs on Node 24 and 106.6 µs on Node 22, a 4.5× and 5.3× advantage.
The larger advantage over JS sorting partly reflects the algorithm choice.

**How long must a process live?** I measured cumulative wall time from
before loading through consecutive large requests, without warmup.

| Requests | Node 22 JS / native, ms | Node 24 JS / native, ms |
|---:|---:|---:|
| 1 | 2.85 / 29.07 | 2.27 / 25.49 |
| 8 | 11.76 / 31.21 | 11.10 / 26.81 |
| 32 | 25.02 / 34.19 | 22.61 / 29.64 |
| 64 | 43.26 / 37.52 | 37.21 / 32.91 |
| 128 | 78.94 / 44.33 | 65.32 / 39.76 |

At 32 requests JS quickselect won every pair. At 64, native won 15 of
16 pairs. This brackets the crossover for this machine and input only.
Use a [long-lived worker](https://nodejs.org/api/worker_threads.html)
for CPU-intensive service work and measure actual queue latency. These
times exclude worker hops, process startup, network and file I/O.

**Method and limits.** Eight fresh processes per route and Node version
in each series, 128 total. The first series rotated four routes. The
second paired native against quickselect in alternating order. Both
used four warmups per size then 18 timed requests per size per process.
Warm figures pool 144 observations per cell with nearest-rank p95.
The final series paired cumulative runs through 128 large requests.
First-use, RSS and cumulative results use process medians. All inputs
were generated before timing. Every response was checked against an
independently sorted JS reference, including exact alarm counts and
thresholds within 1e-12. Inputs were checked for mutation.
These are synthetic, single-machine results. Repeated data, JIT warmup,
file caching and module import style all matter. The earlier
[full application comparisons](workflow-comparison.md#application-results-after-the-fixes)
cover other tasks on older builds. Do not attribute their timings to this beta.

### Reproduce the calibration comparison

Run [the calibration driver](../benchmarks/p0/calibration.cjs) on a
quiet machine. Build the checkout first. For the optional full comparison
install the separate locked benchmark dependencies.

```sh
node benchmarks/p0/calibration.cjs
npm ci --prefix benchmarks/p0
node benchmarks/p0/calibration.cjs --full
```

The quick run uses three processes per route in each series. Full mode
uses eight, rotates route order, includes sorting and numpy-ts, and runs
the separate native versus quickselect pair. The final table is cumulative
time in independent processes. Use the Node executable you want to test.
The driver checks every result against an independent sort and checks
that neither input changed. RSS is sampled after the first reply, so
it cannot establish peak use or long-run retention.

To measure the exact archived build, install the verified packages in two
standalone apps under one directory, named `native` and `wasm` with the
matching addon and root only respectively. Pass their parent directory
after `--full`. The driver verifies both identities against the full
1074a92 revision. In the local review layout the command was
`node benchmarks/p0/calibration.cjs --full target/fit-review`.

The follow-up rerun on the same Windows Node 24 archive pair measured
112 µs native and 465 µs quickselect at 4,096 rows, versus 24 and 8 µs
at 32 rows. The lead again changed between 32 and 64 requests. The
reusable driver shares control setup and checks finite outputs explicitly,
so expect individual numbers to move.

## When another choice makes sense

| Need | What I would try first |
|---|---|
| Repeated cleaning, sensor calibration, small dense models or filtering inside Node | Pilot ndarx native. Compare one full batch to a reference and enforce backend and worker limits. |
| One small fixed loop, short CLI or very tight memory budget | TypedArrays and JS. Measure total job time including imports before adding a dependency. |
| Broad NumPy-style port across Node and browsers | Compare [numpy-ts](https://github.com/dupontcyborg/numpy-ts). For existing Python logic, check package support in [Pyodide](https://pyodide.org/en/stable/usage/quickstart.html) or keep a Python service. |
| A single specialized need | Compare [ml-matrix](https://github.com/mljs/matrix) for matrix methods, [fft.js](https://github.com/indutny/fft.js) for FFTs or [mathjs](https://mathjs.org/docs/index.html) for expressions and units. |
| GPU model execution or training | Start with a model runtime or [TensorFlow.js](https://www.tensorflow.org/js/guide/nodejs). Evaluate ndarx separately for CPU preprocessing. |

## Highest return for the next round

These were the recommendations at review time. The [implementation record](../plan.md#developer-fit-follow-up-23-december)
tracks what landed in the local development tree.

1. **Give a new visitor one route to the right build.** On the public
   landing page, show intended workloads, supported runtimes, an exact
   evaluation path, expected answer, build identity and qualification link.
   Distinguish the old kit by revision. Test from a blank project with no
   repository scripts and no prior instructions. Keep npm on hold.
2. **Resolve the Float32 contradiction and make ports checkable.**
   Align the source of the [generated scopes](public-api-contract.json)
   with the tested behavior. Add an example that runs against installed
   packages and a regression check for stale exclusions. Show the square
   correlation case, explicit-axis scalar return and missing-channel JSON
   policy beside the relevant signatures.
3. **Test how teams deploy.** Document the externalization example above
   and smoke-test the output in a relocated directory. Check both tiers
   and fail at startup if a native-only workload falls back. Verify any new
   deployment target before extending the support table.
4. **Help people find existing operations.** The recipe search found
   `np.nanpercentile`, `np.linalg.lstsq`, `np.fft.rfft` and `cosine`.
   It returned no recipe for `np.std`, `np.corrcoef`, `np.load`,
   `transpose`, `dot` and `np.eye`. On a miss, link to the relevant
   API signature or porting example and explain unsupported cases.
5. **Show where the dependency pays for itself.** Put a short, reproducible
   small-versus-large example next to the first recipe. Keep a JS control
   that uses a competitive algorithm. If a feature is next, test multi-axis
   reductions and indexing on an actual port before expanding the dtype
   system or adding more specialized kernels.

The first three reduce adoption risk without changing the numerical
engine. Public launch still needs the [remaining release safeguards](../plan.md#execution-queue).
Any replacement archive needs fresh qualification. This review made no
changes to the retained packages or publication settings.
