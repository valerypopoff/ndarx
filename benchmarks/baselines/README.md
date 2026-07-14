# Protected benchmark baselines

There is currently no protected ndarx performance baseline. The former files in
this directory were removed because their provenance and metadata were not
enough to compare them to current CI runs. In particular, a rounded Linux
snapshot was not evidence that the current code had been measured on that
runner.

A future protected baseline belongs here only after following
[`docs/benchmarking.md`](../../docs/benchmarking.md). It must use baseline schema
2, come from the same dedicated environment as its gate, include every protected
workload family, and be reviewed separately from the change it will assess.

Do not manufacture or translate a baseline between operating systems, CPU
models, Node versions, native and Wasm tiers, compiler builds, target features,
or measurement policies.
