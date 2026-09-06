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
5% MAD rule, with separate reviewed native-memory budgets and per-Wasm-flavor evidence.

Local original-byte contracts, offline evaluators and retained collectors now exist for
native comparison (three reports), native memory (nine reports) and explicit Wasm flavors
(three reports per flavor). Native comparison and memory inspect installed native/JavaScript/
release bytes before cleanup; the flavor collector also binds its complete runtime inventory
to retained archive metadata. Required-backend composition reevaluates all declared scopes.
Every result still records `acceptanceEstablished: false`; authenticated workflow/review
authority and actual controlled-host acceptance remain OPEN. No accepted baseline has been
added by implementing or testing these contracts.

## Baseline-set preflight contract

`scripts/protected-gate-inputs.mjs` (from the repository root) implements a read-only
`ndarx-protected-baseline-set-v1` index. `npm run bench:protected:preflight -- --help`
shows its three required options: index path, externally expected SHA-256 and repository.
Use a dedicated set subdirectory; this README or unrelated files cannot share its root.

| Index field | Exact contract |
| --- | --- |
| `schemaVersion` | `1` |
| `scope` | `ndarx-protected-baseline-set-v1` |
| `repository` | Exact expected `owner/name` |
| `backendPolicy` | Original required-backend policy reference: `file`, `sha256`, `sizeBytes` |
| `baselines` | Entries in order: native comparison, native memory, then exactly the required flavors in `scalar`, `simd`, `relaxed-simd` order |

Each native entry contains only `scope` and `envelope`; a Wasm entry additionally contains
`flavor`. Scopes are respectively `ndarx-protected-native-comparison-v1`,
`ndarx-protected-native-memory-v1` and `ndarx-protected-wasm-flavor-v1`. Each `envelope`
is a `file`/`sha256`/`sizeBytes` reference to original baseline-role bytes, not a saved verdict.
Paths are portable relative filenames and SHA-256 values are lowercase 64-character hex;
byte sizes are exact positive integers. Unknown fields are rejected. See the required-backend
policy schema in [`docs/benchmarking.md`](../../docs/benchmarking.md).

Each envelope lives in its own non-overlapping subdirectory, with the policy outside those
directories. The inventory is exact: index, policy, envelopes and all their referenced files,
with no extras, links or case collisions. Index/envelope limits are 1 MiB each; the entire
set, including metadata and all scopes, is capped at 256 MiB before report reads. Original
envelope pins are checked before payload loading and all bytes are revalidated before return.
Scope health, prospective common conditions and cross-scope observation uniqueness also pass
before a set is usable. Separately reviewed baseline builds/reviews may differ.

The digest must be supplied by a separate authorized review boundary; a self-declared digest,
reviewer name or tracked file is not approval. Do not embed a review commit identity that
purports to attest its own index digest. Preflight prints a diagnostic summary, creates no
files, runs no installer or timing, and leaves review/workflow/host authority false. A
whole-attempt coordinator, trusted baseline authorization and gate activation remain unfinished.

Do not manufacture or translate a baseline between operating systems, CPU
models, Node versions, native and Wasm tiers, compiler builds, target features,
or measurement policies.
