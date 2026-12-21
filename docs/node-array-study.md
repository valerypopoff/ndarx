# When does native array computation pay off in Node.js?

Proposed empirical study, 15 December 2026. The [product plan](../plan.md#establish-where-ndarx-earns-a-place-in-node)
owns scheduling. This protocol describes the question, evidence and limits
of a possible paper. No confirmatory experiment has been completed.

## Research question

How does moving data between JavaScript and an array runtime change the
relative latency of the same numerical job? A Node service can receive a
fresh array per request or reuse data already loaded in a runtime. A
developer choosing between implementations needs to know whether that
distinction changes the outcome.

The primary test is whether moving from resident inputs to a complete
JavaScript request reduces ndarx's advantage over numpy-ts. The prediction
can fail. A consistent advantage, a reversal and an inconclusive result
are all reportable. Compare Pyodide with NumPy and a direct TypedArray
implementation separately. Keep native Python NumPy as a separate
reference if measured. Never pool those comparisons into a ranking.

## Related work and scope

This is a targeted review of numerical kernels, Node interoperation and
benchmark methodology. It establishes precedents, leaving novelty open.

| Prior work | What it measured | Implication for this study |
| --- | --- | --- |
| [Herrera et al., Numerical Computing on the Web](https://www.sable.mcgill.ca/publications/papers/2018-2/herrera-18-wasm.pdf) | The Ostrich numerical suite across JavaScript engines, Node.js, WebAssembly and native C | Kernel performance across runtimes is already well studied. Hold one complete application graph fixed. |
| [Complementing JavaScript in High-Performance Node.js and Web Applications with Rust and WebAssembly](https://www.mdpi.com/2079-9292/11/19/3217) | Equivalent implementations in JavaScript and Rust, including Node add-ons and browser Wasm, with optimization and threading comparisons | A faster Rust implementation alone says little about the cost of a JavaScript request. Keep the implementation fixed within each boundary contrast. |
| [Zandaqo, iswasmfast](https://github.com/zandaqo/iswasmfast) | An engineering benchmark comparing Node add-ons, JavaScript and Wasm, including TypedArray variants | Representation is already a known variable. Specify separately who owns inputs, where results live and when conversion occurs. |
| [Kalibera and Jones, Rigorous Benchmarking in Reasonable Time](https://kar.kent.ac.uk/33611/45/p63-kaliber.pdf) | Variation at different levels of repetition and uncertainty in performance comparisons | Estimate variability between processes and blocks. Repeated calls inside a process cannot substitute for independent blocks. |

The specific question left open by this review is whether the **relative
latency of two installed Node array APIs** changes when the same full
projection crosses the JavaScript boundary. The design tests these package
versions and adapters. It cannot identify a language effect or establish
that data copying alone caused a difference. Extend the literature search
to competing array APIs and interoperation studies before claiming novelty.

## What the pilot supports

The three December 14 Pyodide reports contain 18 Float64 cases and 54
case–implementation combinations. Numerical checks passed. **Zero of 54**
met both existing stability thresholds across all groups. The separate
13-case [two-library pilot](node-readiness-2026-12-14.md#what-the-raw-rounds-show)
had zero qualifying pairs. Some workloads overlap between pilots.

Ranges below are the smallest and largest of three fresh-process medians
in milliseconds per warm call. They describe this Windows pilot only.

| Workload | ndarx | numpy-ts | Pyodide with NumPy |
| --- | ---: | ---: | ---: |
| Typed-array round trip, 100K elements | 0.241–0.373 | 0.134–0.208 | 0.179–0.262 |
| Standardize and project, 100K rows | 9.11–10.70 | 54.80–67.90 | 14.59–16.98 |
| Matrix multiply, 512 × 512 | 4.42–5.41 | 13.09–16.42 | 120.74–175.42 |

The direction changes across workloads. They differ in computation and
data size, so the table alone cannot attribute a difference to copying.
The [Release 23 replay](alpha-candidate-evidence.md#local-observation-repair-replay)
establishes that the collector ran successfully under a pinned toolchain.
It supplies no independent replication of these timings.

## First experiment

1. Freeze this protocol and code revision before collecting timings.
   Keep the exploratory pilot separate from the confirmatory dataset.
2. Use the same deterministic, nonconstant eight-column Float64 input,
   and fixed two-column projection weights for every implementation.
   Load the weights once in all variants. Compute the column means and
   population standard deviations inside each job.
   Start at 100K rows. Predeclare 1K and 10K as secondary size checks.
   Validate the full result against the independent reference and verify
   input preservation outside the timer. Record errors and failures.
3. Measure three variants in an already initialized process. In the first,
   start with resident input and finish with a materialized runtime result.
   In the second, include import of fresh JavaScript input. In the third,
   also deliver an independently owned Float64Array back to JavaScript.
   Force completion before stopping the clock, preclude cached answers,
   and document aliasing and copies. Mark unsupported contracts explicitly.
   Compare implementations only within the same variant.
4. Use the [measurement controls](implementation/06-performance.md#m2-run-one-bounded-current-measurement-campaign)
   on an idle host. Freeze installed package digests, adapter sources,
   runtime versions, thread settings, GC policy and machine configuration.
   Run the same artifact twice first. Respect the one-retry rule and stop
   on instability. Counterbalance library and variant order across blocks.
   Keep cold start, fresh Workers and persistent Workers separate.
5. Within each block use the median warm latency for each fresh process.
   Compute numpy-ts latency divided by ndarx latency for both resident
   and complete jobs. The primary contrast is the complete ratio divided
   by the resident ratio. Values below one indicate a reduced relative
   advantage. Report both absolute latencies too. The middle variant
   distinguishes import sensitivity from output delivery. Differences
   include allocation and runtime effects and cannot isolate raw copy cost.
6. Use the initial stable blocks to estimate variability. Fix a practically
   meaningful effect, independent block count and uncertainty method before
   collecting a separate confirmatory dataset. Resample whole paired blocks
   for intervals, never individual inner calls. Keep all attempts and
   report inconclusive cases. A single host limits conclusions to that host.
   Repeat on independent hardware before making broader platform claims.

## Untimed feasibility result

On 15 December 2026 the [preflight](../benchmarks/transfer-study.mjs)
ran on Windows x64, Node 22.22.3, using the installed native
[`493d30f` package](alpha-candidate-evidence.md#a3-successor-493d30f)
and numpy-ts 1.7.0. The native binary SHA-256 was
`d8f05333a6e7f3df85e715d1c43b3d19058bc5d2a291924e56c84ed3d4b88d24`.
All 18 combinations passed twice. Each library produced identical bytes
across its three variants at each size. Across libraries we compare to
the independent compensated reference with absolute tolerance 1e-9 plus
1e-10 times the absolute reference value.

| Rows | Values checked per call | Largest absolute error, ndarx | Largest absolute error, numpy-ts |
| ---: | ---: | ---: | ---: |
| 1,000 | 2,000 | 1.78e-15 | 1.78e-15 |
| 10,000 | 20,000 | 2.66e-15 | 2.66e-15 |
| 100,000 | 200,000 | 4.10e-13 | 8.19e-13 |

The old 100K preprocessing case returns ten summary values. This study
checks all 200,000 outputs. It explicitly releases numpy-ts temporaries
and relies on native handle collection for ndarx. Both adapters passed
small import and export alias probes. The preflight checks input integrity,
shape, dtype and independent output buffers. Its extra inspection exports
and shared process make its wall time unsuitable for the study.

## Timing pilot protocol

The [timing driver](../benchmarks/transfer-timing.mjs) targets the primary
100K-row case. Its unit of replication is one complete six-process block.
Run two labels of the same native installation first. Only a stable
control permits a separate pilot with numpy-ts in the second arm. The
secondary sizes and other peers remain outside this pilot.

Before each phase record three consecutive five-second CPU busy fractions.
All must be below 40%. Leave other workloads alone. Start six blocks in
Williams order, balancing position and immediate predecessor. Each cell
gets a fresh sequential Node process. Set the seven benchmark thread
environment variables to one and let the runtime collect garbage normally.
These declarations do not verify internal thread counts.

Each process warms up for 12 requests then records six rounds of 16.
Use the arithmetic mean of the 16 elapsed call times per round and median
of the six round means per process. Keep individual calls including stalls.
Request allocation, deferred result export, verification and final handle
release occur outside the clock. Complete calls include result export.
The [boundary tests](../benchmarks/transfer-study.test.mjs) check this
operation order. Verification between calls may affect cache and GC state.
This measures checked, sequential requests under that policy.

Apply the existing 5% relative MAD and 10% relative range screens within
each process and across each cell's six process medians. For A/A also
require every paired latency ratio and complete/resident ratio of ratios
to lie between 1/1.10 and 1.10. Preserve all attempts. On failure stop
before comparing peers. Allow one retry only after documenting an observed
change in conditions. A busy window before launch consumes no timed attempt.

### Planning precision

Use a stable peer pilot only. For each block take the natural log of the
primary contrast, then compute the sample standard deviation s across
blocks. The proposed target is a 95% interval within a factor of 1.05
of the geometric mean. For planning, round (2.201 × s / ln(1.05))² up
to a multiple of six, with at least 12 independent blocks. This uses the
[one-sample t interval](https://www.itl.nist.gov/div898/software/dataplot/refman1/auxillar/conflimi.htm)
on the log scale with the 11-degree-of-freedom multiplier at the minimum
sample size. Also compute the count for twice the pilot SD. Six consecutive
blocks give a preliminary estimate only. Investigate drift, dependence
and portability before freezing a confirmatory design. This targets
precision, not power to detect a particular effect. Use separate data
for confirmation and resample whole blocks for the final uncertainty check.

## Reproducibility checklist

The pilot JSON files are local and ignored by Git. Preserve the three
`benchmarks/reports/pyodide-2026-12-14-*.json` inputs with hashes. For each
case and implementation, group `rounds[].millisecondsPerCall` by
`processPid`. Check six rounds per process, then check the three process
medians as a fourth group. Each group must have median absolute deviation
at most 5% of its median and range at most 10% of its median. These are
project screening rules, not confidence intervals.

Before submission, provide a shareable archive with the frozen protocol,
source, lockfiles, exact package identities, input generator, independent
oracle, raw rounds, failures and one command to regenerate the tables.
Verify it from a clean checkout. Include results that favor alternatives,
deviations from the protocol and the authors' role in developing ndarx.
