# How close is ndarx to being the best NumPy alternative for Node.js?

## Assessment on 2026-12-14

**Keep the release work. Change how we decide whether ndarx is winning.**
The strongest reason to choose ndarx today is a Node service that keeps dense
floating-point arrays in a Worker for several operations before reading results
back. A short conversion-heavy operation can lose even when the kernel is fast.
Teams that require a validated npm release should wait. The project is pre-alpha.

## The original goal

The [first plan](https://github.com/valerypopoff/ndarx/blob/836173ef83f85bbb8fa6168d5483e3984a05ffd2/plan.md#north-star-definition)
and [first README](https://github.com/valerypopoff/ndarx/blob/836173ef83f85bbb8fa6168d5483e3984a05ffd2/README.md#goals)
set four objectives. The [current product contract](../PRODUCT.md) stages
them for Node services. The Windows preview was a way to test that choice.

| Original objective | What we can demonstrate | What is still missing |
| --- | --- | --- |
| NumPy 2.x behavior | The [manifest](tier1-compatibility.json) has 58 records in nine families. 50 are parity-tested within their declared scope, three support subsets and five are intentional analogues. The [typed root](public-api-contract.json) has 60 runtime exports, including helpers and errors. | General promotion, broadcasting and indexing remain narrower. Float32 joins, comparisons and vector matmul are examples of [porting limits](alpha-limitations.md). Layout and input scale still affect numerical accuracy. |
| CPU performance on arithmetic, reductions and matrix multiplication | Three-way comparisons and a separate native NumPy scorecard exist. Matrix multiplication and preprocessing show the clearest potential. | No stable comparison on the current candidate. Import, readback, joining and small allocations can dominate. See the [timing review](#what-the-raw-rounds-show). |
| Python-free Node distribution | Local tarballs install in empty projects, load native or bounded Wasm and pass upgrade and rollback tests. Rust builds cover four Linux targets. | A single finalized hosted package set, protected publication and observed registry installs remain open. Repeated large jobs require native. |
| Python Array API 2024.12 alignment | The [compatibility policy](compatibility.md#explicitly-non-compatible-broad-surfaces) identifies the metadata placeholder. | Conformance is unproven. Keep an explicit deferred goal. Require a user-facing interoperability need and a scoped conformance suite before making a claim. |

## What local qualification proves

- [Telemetry, batch preprocessing and financial statistics](implementation/08-application-acceptance.md)
  run through the supported entry point with independent references. Telemetry
  and preprocessing support Float64 and opt-in Float32. Rolling covariance
  uses Float64. The [accuracy repairs](developer-preview.md#numerical-repair-2026-12-12)
  matter because matching NumPy alone could reproduce an inaccurate variance.
  Two [blind integrations](developer-preview.md#p44-blind-integration-rehearsal)
  passed locally. They establish no external adoption or production experience.
- [Clean local A3 at `c1c239d`](alpha-candidate-evidence.md#a3-successor-c1c239d)
  passed 99 Windows commands, 139,776 Windows and 34,944 Debian numerical
  comparisons, four Linux builds, 30 ordinary application controls and 96
  native memory runs. The four native regression cases peaked at 542.07 MiB
  with maximum warm growth of 9.26 MiB under the original 768/128 MiB limits.
  The matched Node 24.23.0 checks ran on Debian x64. macOS ARM64 remains open.
- The release, application verification and promotion checks exist. No
  finalized hosted bundle has passed through them. A3 proves local behavior.
  A4 verifies the hosted archives, A5 tests those bytes in applications and
  A6 covers authorized publication and registry checks.

## Which build are we evaluating?

| Source on December 14 | What belongs to it |
| --- | --- |
| GitHub `main` at [`5d1616b`](https://github.com/valerypopoff/ndarx/commit/5d1616bc035dfc9f47e62094cb157bf16747aa08) | Public default branch, 17 commits behind the local A3 candidate. A fresh clone of this branch misses the latest fixes. |
| [`dd583da`](alpha-candidate-evidence.md#a4-run-49222420026) | Release #17 historical packages used for the Pyodide and native Python observations below. The rehearsal stopped before finalization. |
| [`483a86d`](alpha-candidate-evidence.md#a4-run-49289608828) | Parent of both lines of work. Release #19 failed the macOS Node 24 debug memory check on this source. |
| [`codex/p61-native-reclaim` at `c1c239d`](https://github.com/valerypopoff/ndarx/commit/c1c239d27ad8425c88c7e17ff11ef127bc743119) | Local A3 passed. Release #21 failed on rapid copies on macOS ARM64 Node 24. This revision excludes the later reduction, join and projection changes. |
| [`890b4d6`](https://github.com/valerypopoff/ndarx/commit/890b4d6ffaf772feaaa70c49302a677340c9ef25) on `codex/peer-improvements` | The Windows numpy-ts measurement used this development build. The branch tip `9b9f9d0` added documentation. Neither includes the successor memory repair. |

The working checkout contains both sets of changes. No integrated revision
has passed A3. Preserve the candidate while testing the changes together in
development. Reconcile the public default branch and its documentation with
the selected release source through a reviewed change. Keep subsequent
improvements identifiable separately so a user can reproduce the shipped code.

## Is the plan still working?

**For reaching alpha, mostly. For establishing a competitive lead, only
partly.** From [#8](alpha-candidate-evidence.md#a4-run-49105615890) through
[#21](alpha-candidate-evidence.md#a4-run-49313036898), 14 rehearsals started
and none reached finalization. Three stopped for runner capacity
([#12](alpha-candidate-evidence.md#a4-run-49147587016),
[#18](alpha-candidate-evidence.md#a4-run-49284618898) and
[#20](alpha-candidate-evidence.md#a4-run-49304969146)).
Others exposed real defects in fixtures, teardown,
memory behavior, builds and verification. [#17](alpha-candidate-evidence.md#a4-run-49222420026)
assembled all eight packages, then hit a supply-chain timeout.
[#19](alpha-candidate-evidence.md#a4-run-49289608828) showed why one previous
macOS pass could not close an intermittent memory risk.

In [#21](alpha-candidate-evidence.md#a4-run-49313036898) the original
composition passed but rapid copies reached 772.72 MiB on batch three.
Isolate this workload on macOS ARM64 Node 24.23.0 in both
build profiles before another full attempt. Preserve the original workload
and limits. The [campaign](qualification-campaign.md) remains the only route
to an accepted package set. In parallel, use a quiet measurement window to
test whether the **installed** library earns its place in a Node service.
This can start while release work is blocked. Avoid running timed tests
alongside builds, qualification or installation.

## Direct Node comparison

On a clean native release-mode build of `890b4d6`, ndarx had higher reported
median throughput on 10 of 13 selected Float64 workloads against numpy-ts 1.7.0.
Both implementations passed numerical checks on every case. The large
differences in matrix multiplication and preprocessing warrant a controlled
repeat. **None of the 13 comparisons cleared the timing stability checks.**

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
processes on one Windows x64 machine. Times are reciprocals of median
throughput. MAD is relative median absolute deviation of pooled throughput.
The thread environment variables requested one thread. Actual
thread counts and other host activity were uncontrolled. Timings exclude
startup. All results include owned JavaScript output. Round trips and
workflows include input conversion. Other operations use prepared inputs.
Both preprocessing adapters export the full projection before selecting
the first row. This isolates the library comparison from the optimized
example's smaller export. See the [benchmark guide](benchmarking.md).

The tested development source includes the later dense reduction and join
changes. It has no release qualification. The measurements cannot establish
what the frozen release candidate will deliver.

### Installed comparison preflight

**December 14, 2026. Correctness passed. Timing has not started.** Windows
11 x64, Core Ultra 5 245KF, Node 22.22.3, native Float64, all seven
[thread settings](../benchmarks/environment.mjs) set to one. The current
operation runner passed its Python 3.14.3, NumPy 2.5.3 and threadpoolctl
3.6.0 preflight. The package and runner have separate identities.

- The [A3 pair](alpha-candidate-evidence.md#a3-successor-c1c239d) provided
  the disposable diagnostic install with a colocated Windows binding.
  The installed native SHA-256 was
  `ea721144417eae878f8977b5a2ec5f4023a7cd5ca9892581dcf85f585e2f2716`.
  Both clean checkouts and the original A3 consumer identities were
  rechecked after the probes.
- The [workflow harness](https://github.com/valerypopoff/ndarx/tree/9b9f9d030ce4078efec0db57f4e27146b7815884/benchmarks)
  adds the round-trip cases missing from the frozen runner. It loaded
  the installed A3 package, numpy-ts 1.7.0 and plain TypedArrays.
  The large-offset oracle test passed before checking the standard fixtures.

All three implementations passed each of the nine cases below. Each check
ran twice on identical inputs. Overwriting the first output left the second
correct with a distinct buffer. Inputs remained unchanged.

| Work | Execution | Checked Float64 output per call |
| --- | --- | --- |
| Typed-array round trip, 100K and 1M | Inline | Every value, exact checksum |
| Join two 100K rows | Inline | All 200,000 values, exact checksum |
| Preprocess 100K rows | Inline and fresh worker | Eight standardized means and the first projected row |
| Project 1K rows, full and summary | Inline and fresh worker | 2,000 scores or eight statistics |

Separately, the normally installed native `BatchClient` returned the full
projection, rejected constant columns and delivered summary then full
results on the same worker generation. On this fixture the result buffers
held 16,000 bytes for full and 64 bytes for summary. Both modes compute the
projection. Payload size alone gives no latency or memory verdict.

The local receipts are in `target/c1c239d-comparison/`. The first six
Windows CPU samples read 100%. Later samples read 73%, 54%, 42%, then
100%, 100%, 99%. None of the four windows met this host's preflight
criterion of three readings below 40%. Leave the host's other work alone.
Resume with the [same-artifact control](implementation/06-performance.md#m2-run-one-bounded-current-measurement-campaign)
after observing a quiet window. No A/A attempt or retry has been consumed.
The new development stability calculation independently reproduced the
historical 0/13 result below using the retained raw observations.

### What the raw rounds show

I rechecked the existing `target/peer-reassessment/peer.json` report
(SHA-256 `2037620569e61c69fa7f014b68cdaa152b705f86249af3d7e46eb6c8b541e056`).
For each case and implementation, group the 18 `millisecondsPerCall` values
by `processPid`. Apply [M3](implementation/06-performance.md#m3-interpret-decide-and-preserve-the-result)
to each group of six and again to the three process medians. The median
absolute deviation divided by the median must be at most 5%. The difference
between the largest and smallest values divided by the median must be at
most 10%. Four pairs met the deviation limit throughout. Zero met the range
limit throughout. Pooling the samples conceals this variation.

| Float64 case | ndarx process medians, ms | numpy-ts process medians, ms | Largest relative range, ndarx / numpy-ts |
| --- | ---: | ---: | ---: |
| Preprocess 100K | 11.6–12.0 | 44.9–47.1 | 15.4% / 20.2% |
| Matrix multiply 512² | 5.45–5.84 | 14.6–39.4 | 65.8% / 160.1% |
| Join 2 × 100K | 0.912–0.942 | 0.571–0.589 | 19.4% / 26.9% |
| Typed-array round trip 100K | 0.359–0.410 | 0.268–0.276 | 24.4% / 17.5% |

The middle columns show the minimum and maximum of three medians. The last
column takes the worst of the four range checks for each implementation.
Across eight cases every ndarx process median was faster than every peer
median. The opposite held for both round trips and the join. The two adds
overlapped. This prioritizes transfer and joining for investigation. The
10M sum is a useful regression check until a reproducible loss appears.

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

An installable alpha answers whether a team can try ndarx. To recommend it
over a specific alternative for a given workload, show all three results
on the named packages and platform.

1. **Deployment works.** A fresh project installs from npm without Python,
   selects the expected backend, reports its identity and survives a bad
   request and a subsequent good one. Monitor real installs and upgrades.
2. **A useful workload fits the supported root.** Report the operations
   used, unsupported steps, JS workarounds, materialized copies, independent
   error checks and memory behavior. Keep the [six planned applications](implementation/08-application-acceptance.md)
   as porting tests. Select the next API from a measured obstacle.
3. **There is a repeatable advantage for that workload.** Compare identical
   outputs against numpy-ts and plain TypedArrays. Include conversion,
   ownership, worker lifecycle and result delivery. Separate startup from
   repeated requests. Show where the alternative is faster or easier, too.
   Native NumPy tests kernel competitiveness. Pyodide answers the separate
   question of bringing Python into Node.

The [execution queue](../plan.md) owns the work order. These are criteria
for a recommendation. The [alpha requirements](../PRODUCT.md#alpha-exit-criteria)
stand on their own. A general ranking would require broader evidence.
