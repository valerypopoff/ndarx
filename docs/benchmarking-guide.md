# Historical benchmarking guide

This filename is retained for old links. The canonical and current benchmark
contract is [`benchmarking.md`](benchmarking.md).

Earlier revisions of this document mixed setup instructions, environment-bound
snapshots, and optimization notes. Those numbers were removed from the active
guide because they were not reproducible release guarantees. Historical
performance artifacts remain under `docs/perf-artifacts/` and Git history; use
them only with their recorded environment and code revision.

Current cross-library work uses the manifest-driven
`npm run bench:comparisons` report described by the canonical guide. Do not use
the broad compatibility matrix's historical unweighted win/loss tally as a
current speed percentage or substitute experimental results for the supported
surface.

## Measurement hygiene in specialized benchmarks

The repaired operation-throughput cases keep reusable fixture creation outside
timed callbacks. In particular, matrix-vector and `Generator.permuted` inputs
are prebuilt, and axis-sort fixtures are deterministic but unsorted along every
measured axis. Dtype-overhead cases describe the current direct typed kernels
instead of assuming integer-to-float conversion, while reduction-throughput
labels describe adaptive current-kernel measurements rather than an
uncontrolled parallel-versus-scalar comparison.

`creation-views.microbench.mjs` requires `node --expose-gc` and exits before
running if explicit GC is unavailable. This is intentional: without forced GC
between cases, lazy native finalization can contaminate both timings and memory
pressure.
