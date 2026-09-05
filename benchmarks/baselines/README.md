# Protected benchmark baselines

There is currently no protected ndarx performance baseline. The former files in
this directory were removed because their provenance and metadata were not
enough to compare them to current CI runs. In particular, a rounded Linux
snapshot was not evidence that the current code had been measured on that
runner.

A future protected baseline belongs here only after completing R5.1-B in
[`plan.md`](../../plan.md) and following
[`docs/benchmarking.md`](../../docs/benchmarking.md). It must bind the original
retained-package reports, source/archive/closure identities, exact workload and
measurement policy, controlled host profile and review decision. Review it
separately from the change it will assess. No accepted baseline is tracked here.

The current manual workflow consumes schema-2 checkout observations and checks
three distinct regular tracked paths, UUID observation IDs and matching build
identities. Its pure evaluator now rejects malformed/unstable individual measurements
and uses a fixed loss threshold. Independent candidate repetitions and retained-report
integration remain incomplete. A successful legacy run is not baseline acceptance, and schema-2
files must not be converted into approved evidence by adding metadata. The
proposed replacement enforces a 90% throughput floor after both sides meet the
5% MAD rule, with separate reviewed memory and Wasm-flavor budgets.

The new `../protected-baseline-schema.mjs` defines a pure native-comparison-only
envelope and byte verifier, with three observations per side and fixed MAD/throughput
decisions. It always reports `acceptanceEstablished: false`; it does not authenticate
review or replace the unfinished trusted collector, archive validation and gate.
No accepted baseline has been added by implementing or testing this schema.

Do not manufacture or translate a baseline between operating systems, CPU
models, Node versions, native and Wasm tiers, compiler builds, target features,
or measurement policies.
