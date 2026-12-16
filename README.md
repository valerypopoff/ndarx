# Wide summary diagnostic

This isolated source snapshot compares whole.mjs and the updated
example/batch-preprocessing/compute.mjs using a single native release
build on macOS ARM64. Only the native build inputs, public JavaScript
runtime, test and diagnostic dependencies are included. The unused
Wasm workspace member is a stub to preserve locked dependency resolution.
The timing helper includes just the median and warm spread functions
from the full diagnostics. There is no package installation or publication.

Run the build and node commands in .github/workflows/wide.yml, using a
fresh output path per Node version. Timing interleaves six processes,
three warmup calls and six measurements each. Separate processes check
peak RSS through job 100, the 28 MiB crossover, recovery and exact
digests on irregular matrices. Compare each pair within a single runtime
and host. Absolute speed varies by machine. This is development evidence
only and does not qualify a release.
