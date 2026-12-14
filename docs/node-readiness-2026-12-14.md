# How close is ndarx to being the best NumPy alternative for Node.js?

## Assessment on 2026-12-14

**A credible specialist for dense CPU batches, still pre-alpha.** For an
application that can build from source, keep arrays in ndarx and offload work
to a Worker, it is worth testing now. For a team choosing a default dependency,
the biggest risks are getting the right binary onto every machine and finding
that one required operation falls outside the supported contract.

Use three different checks when evaluating the library.

| Question | Evidence | Decision |
| --- | --- | --- |
| Can I trust the result? | The [local candidate](alpha-candidate-evidence.md#a3-successor-483a86d) passed 139,776 bounded Windows comparisons, native and Wasm parity, four Linux builds and 63 composition controls under the memory limits. One Windows Git timeout required a repeat. | Strong evidence for the tested shapes and precisions. Preserve independent application checks, especially for large offsets and Float32 statistics. |
| Can I deploy it? | [Release #17](alpha-candidate-evidence.md#a4-run-49222420026) cleared the preceding ARM64 failures but timed out generating supply-chain metadata on macOS ARM64 with Node 24. The fix passed locally at `483a86d`. | Keep the release frozen until the same commit passes a complete hosted rehearsal. Users still lack a qualified npm alpha. |
| Can I port my workload? | The [root contract](public-api-contract.json) contains 60 runtime exports including helpers and errors. The [compatibility records](tier1-compatibility.json) describe 58 operations in nine families. | Check each dtype, axis, layout and error case. The experimental inventory cannot predict how much of a NumPy program will port. |

The strongest fit is repeated preprocessing, projection and statistics on
dense floating-point data. The [application path](implementation/08-application-acceptance.md)
covers telemetry, ML preprocessing and financial time series. The local checks
cannot establish that these applications work on the eventual release packages.

## Direct Node comparison

On a clean native release-mode build of `890b4d6`, ndarx had lower median
times on 10 of 13 selected Float64 workloads against numpy-ts 1.7.0.
Both implementations passed numerical checks on every case. The large
differences in matrix multiplication and preprocessing are the clearest
reason to use ndarx. A 10-million-element sum was close enough to call
inconclusive. The two 1,000-row batches showed substantial variation.

| Workload | ndarx ms | numpy-ts ms | ndarx throughput relative to numpy-ts | MAD % ndarx / numpy-ts |
| --- | ---: | ---: | ---: | ---: |
| roundtrip-100k | 0.3775 | 0.2739 | 0.73× | 5.0 / 2.3 |
| roundtrip-1m | 3.0668 | 2.8988 | 0.95× | 3.5 / 2.2 |
| add-100k | 0.3569 | 0.4348 | 1.22× | 2.9 / 6.1 |
| add-1m | 3.4726 | 4.0083 | 1.15× | 3.9 / 11.8 |
| sum-100k | 0.0121 | 0.0225 | 1.86× | 1.4 / 2.1 |
| sum-1m | 0.2130 | 0.2647 | 1.24× | 3.1 / 3.8 |
| sum-10m | 3.2126 | 3.4233 | 1.07× | 3.7 / 6.2 |
| concatenate-2x100k | 0.9151 | 0.5763 | 0.63× | 2.5 / 2.6 |
| matmul-256 | 0.9297 | 2.0443 | 2.20× | 9.2 / 4.3 |
| matmul-512 | 5.6576 | 15.4768 | 2.74× | 5.9 / 6.3 |
| preprocess-inline-100k | 11.7303 | 46.8037 | 3.99× | 5.0 / 3.6 |
| batch-full-inline-1k | 0.3452 | 2.2822 | 6.61× | 21.0 / 6.0 |
| batch-summary-inline-1k | 0.4035 | 2.3068 | 5.72× | 20.5 / 10.3 |

Each row summarizes 18 warm samples per implementation across three
processes on one Windows x64 machine. MAD is relative median absolute
deviation. The thread environment variables requested one thread. Actual
thread counts and other host activity were uncontrolled. Timings exclude
startup. All results include owned JavaScript output. Round trips and
workflows include input conversion. Other operations use prepared inputs.
Both preprocessing adapters export the full projection before selecting
the first row. This isolates the library comparison from the optimized
example's smaller export. See the [benchmark guide](benchmarking.md).

The tested development source includes the later dense reduction and join
changes. It has no release qualification. The measurements cannot establish
what the frozen release candidate will deliver.

### Reproduce the comparison

Use a clean checkout of [the measured source](https://github.com/valerypopoff/ndarx/commit/890b4d6ffaf772feaaa70c49302a677340c9ef25)
on Windows x64 with Node 22.22.3. Run from the repository root in PowerShell.
Set the output outside the checkout. The benchmark tools are isolated from
library dependencies. The root npm audit reported zero findings on this date.
The separate benchmark audit reported five high and three critical findings
in legacy comparison dependencies. Keep installation scripts disabled.

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm run bench:install
npm run build
$env:RAYON_NUM_THREADS = $env:OMP_NUM_THREADS = $env:MKL_NUM_THREADS = '1'
$env:OPENBLAS_NUM_THREADS = $env:NUMEXPR_NUM_THREADS = '1'; $env:VECLIB_MAXIMUM_THREADS = $env:BLIS_NUM_THREADS = '1'
node --expose-gc benchmarks/workflow-diagnostics.mjs --implementation ndarx-stable --implementation numpy-ts `
  --warmups 3 --rounds 6 --processes 3 --target-ms 75 `
  --case roundtrip-100k --case roundtrip-1m --case add-100k --case add-1m `
  --case sum-100k --case sum-1m --case sum-10m `
  --case concatenate-2x100k --case matmul-256 --case matmul-512 `
  --case preprocess-inline-100k --case batch-full-inline-1k --case batch-summary-inline-1k `
  --output "$env:TEMP/ndarx-peer.json"
```

## What changes when Python is available?

The following [retained-package diagnostics](benchmarking.md#float32-and-retained-native-packages)
used earlier Release #17 native packages at `dd583da`. They predate the new
kernels. The Windows host also ran the Linux x64 container. No macOS comparison
was available.

| Historical workload | Windows | Linux container |
| --- | ---: | ---: |
| Adapter load, ndarx / Pyodide | 15 / 1,667 ms | 22 / 3,091 ms |
| 512 × 512 matrix throughput relative to Pyodide | 22.15× | 17.66× |
| 100,000-row inline preprocessing | 1.08× | 2.37× |
| Two 100,000-element rows joined on axis 0 | 0.61× | 0.61× |

These Float64 rows used Pyodide 314.0.8 with NumPy 2.4.6. Each warm case
used three processes, six rounds each and an owned JavaScript result. Small
differences warrant a repeat. [Pyodide](https://pyodide.org/en/stable/) is
the stronger fit when the requirement is to run existing Python and NumPy
code or use the wider scientific Python ecosystem.

Native Python is a separate baseline. One Windows allocation benchmark
against NumPy 2.5.3 put ndarx at 0.156× for 100,000-element addition, 1.59×
for one million elements, 0.77× for 256-square matrix multiplication and
1.00× for 512-square. This measures the operation without a JavaScript readback.
The results miss the project's 0.80× target on two cases and need three
independent reports for a formal assessment.

## What would change the verdict?

1. **Make installation reliable.** Complete [hosted qualification](qualification-campaign.md)
   on `483a86d`, check the resulting packages in all three applications and two
   blind integration tasks, then follow the [release criteria](../PRODUCT.md#alpha-exit-criteria)
   for protected promotion, public installation checks and observation.
   Any source change needs a fresh freeze.
2. **Measure the cost of moving data.** Separate import, allocation, computation
   and readback. Test axis-zero joins, small and large additions and sums, and
   compare keeping results in the library with returning full arrays. Repeat
   on finalized Windows, Linux and macOS packages with both precisions where
   peers support them. Keep the current numerical and memory limits.
3. **Close application gaps.** [numpy-ts](https://github.com/dupontcyborg/numpy-ts)
   offers a wider set of NumPy functions. In ndarx the [supported entry point](alpha-limitations.md)
   still restricts joining and comparisons to Float64, limits broadcasting and
   lacks general mixed-dtype promotion, `out=`, sorting, linear solves and FFT.
   Test those needs in the planned signal, imaging and regression clients before
   promoting experimental operations. Keep long synchronous calls off the event
   loop and account for owned copies across the JavaScript boundary.

The [execution queue](../plan.md) owns the order of work. This assessment
does not establish a ranking across untested packages or platforms.
