# Projection rounding comparison

This isolated development benchmark compares the original blocked worker
in whole.mjs with the update in example/batch-preprocessing/compute.mjs.
Both use the same JavaScript runtime and one locked native release build.
The unused Wasm workspace member is a stub for Cargo resolution.

Run the commands in .github/workflows/wide.yml on macOS ARM64.
Use an empty results directory for each Node version. Node 22 and 24
run sequentially. Each timing case uses three fresh processes per side,
with three warmup and six measured full requests in each. The four-row
input pattern detects mismatched scores in the final partial block.
The old and deterministic fixtures record separate full and summary
digests. Verify identical input hashes before comparing hosts.

Only the native build inputs, runtime and diagnostics are included.
This test branch does not install or publish packages.
