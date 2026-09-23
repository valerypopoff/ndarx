# Alpha candidate evidence ledger

This is the human-readable index for the active alpha delivery milestone. It is
not a release authority, a substitute for `candidate-record.json`, or evidence
that a candidate exists. Machine-validated archive and observation records stay
owned by the release workflow described in [`releasing.md`](releasing.md).

Last updated: 2026-09-23. **Status: PARTIAL — committed source
`c2475708b2276b88823b8c3927b7e233d12c6a64` passed its complete
clean-checkout A3 matrix. A later package/publication snapshot repair
reopens A3 for the changed source. Operator authorization and hosted A4 remain OPEN.
No hosted root-plus-seven archive bundle, archive-bound observations, two
independent application reports or public release has been verified.**
The six earlier failed clean-checkout attempts and `e5c2af6` remain ineligible. The latter
passed its product/build/package/fixture rows but revealed a new RustSec advisory for locked
`rustls` 0.23.36; its transcript logs also did not capture native-tool output. `c641dcf`
updates the lockfile, passes the same-SHA strict RustSec check and has complete captured
command output. Later review found that failed Git status could be reported as clean in
checkout diagnostics and inherited `GIT_*` overrides could redirect build identity to a
different clean repository. Those fixes postdate `c641dcf`; the independent
`6dc2055` A3 run below validated them without merging the historical logs.
The later checkout-report, index-flag and Cargo-watch repairs are validated
separately by `afbda2d`; neither historical run is promoted by that result.

Commit reconciliation: the A1.4/A2 packet is committed as
`2bcb8f4a37d7a84fe9c92986270640bea2282610`, and its candidate-preparation successor is
`b84eda531886d18fc14699c510cebc42bb3c21c4`. `b84eda5` fixed the test-imported Node-CLI
hashbang transform and added the report-only peer/workflow diagnostic. Its isolated A3
checkout passed the Rust, artifact, API, adapter, runtime, type and compatibility rows before
`docs:api -- --check` compared a CRLF checkout file to LF generator output. Generating the
same reference produced no semantic Git diff. `9c604c88cfc4301cf6f9c4c2ec8d1651906489ce`
made that generator comparison line-ending-invariant and passed those same clean rows, but its
full native suite found that `runtime-support.test.ts` tried to remove an LF-only tuple from a
raw CRLF release workflow. The workflow validator itself passed; the test's negative control
did not mutate its fixture. `2050c9b8429db7c2fc5a212f648b16ac715c88e3` normalized that
fixture and passed all preceding source, build, API, adapter, runtime, type, compatibility, and
documentation rows. Its full native run reached 69 passing files and 3,916 passing assertions,
then failed three importing suites because `benchmarks/wasm-schema.mjs` imports the direct
Node CLI `wasm-report-worker.mjs`, whose hashbang lay outside the prior `scripts/*.mjs`
test transform. `cca93f7f8dacf2f516d6b9c91478f4f61c119fbd` made that scoped repair and
passed the full native suite (72 files / 4,014 assertions) and forced-scalar-Wasm suite
(71 files / 3,922 assertions; 92 native-only checks skipped). The Phase-A snapshot test then
rewrote its semantically unchanged snapshot with LF bytes in the Windows `core.autocrlf`
checkout, which made the worktree non-clean for the subsequent SIMD build. The build-identity
guard correctly reported the SIMD binding identity as null instead of claiming the candidate
SHA. `e9984d2e1236cf3f690d9ea6905adeab88069453` pinned that snapshot path to LF and its
new clean checkout passed full native (73 files / 4,015 assertions), forced-scalar-Wasm
(72 files / 3,923 assertions with 92 native-only skips), all three identity-bearing Wasm
builds, package smokes, and diagnostic harnesses. Its exact NumPy 2.2.6 fixture regeneration
then wrote LF bytes for `tests/crossval/fixtures.json` and
`tests/crossval/randomized-alpha-fixtures.json`; their raw Git blob hashes matched `HEAD`,
but absent path policy made `core.autocrlf` report both files as modified. That clean-state
failure is ineligible evidence. `a3be8bca6c8f8f9ef51f8c7aee0d60afe19ae281` pinned both
generated fixture paths to LF and passed the complete local Rust/build/static/full-suite/
package/harness/fixture rows in a new isolated checkout. Its full development
`npm audit --audit-level=high` then reported two high findings through stale allowed
`browserslist` and `nanoid` transitives, although production audit was clean. A separately
inspected non-breaking `npm audit fix --package-lock-only --ignore-scripts` refresh updates
only `package-lock.json`, synchronizes root optional platform selectors with the
`0.1.0-alpha.1` manifest, and leaves four moderate dev-only Vitest advisories whose published
fix is a separate Vitest 5 migration. `77deec0` contains the repair but has no complete
candidate-specific validation index. The package-contract successor `e5c2af6` then found
the new RustSec `rustls` advisory; `c641dcf` fixed it and completed its own clean A3 matrix.
No failed SHA is an eligible candidate, and no hosted candidate or current timed scorecard
is implied.

## Candidate lineage and remaining gates

| Item | State | Evidence or next action |
| --- | --- | --- |
| A3 candidate predecessor | `2bcb8f4a37d7a84fe9c92986270640bea2282610` | Its isolated full native and forced-Wasm suites exposed the test-imported Node-CLI hashbang transform defect. It is ineligible; `b84eda5` is its committed repair. `940389e8b62430fd7891bb141b4e3b8f59fe3fa9` remains the earlier A1/A1.3 source baseline. |
| A3 first failed clean candidate | `b84eda531886d18fc14699c510cebc42bb3c21c4` | The clean checkout reached the API/documentation row after passing Rust, build, API, adapter, runtime, type and compatibility checks. `docs:api -- --check` failed only because Git materialized `docs/api-reference.md` with CRLF while the generator compared raw LF. Preserve this failure; do not splice b84 rows into a successor record. |
| A3 second failed clean candidate | `9c604c88cfc4301cf6f9c4c2ec8d1651906489ce` | The line-ending-invariant generator passed in a fresh CRLF checkout, as did the Rust/build/API/adapter/runtime/type/compatibility rows. The full native suite stopped when `runtime-support.test.ts` attempted an LF-only release-workflow fixture mutation. The runtime validator passed; normalize the fixture before mutation and restart A3 rather than treating the failed negative control as a workflow failure. |
| A3 third failed clean candidate | `2050c9b8429db7c2fc5a212f648b16ac715c88e3` | The normalized workflow fixture passed, along with every preceding source/build/API/adapter/runtime/type/compatibility/documentation row. The full native run reached 69 passing files and 3,916 passing assertions, then three suites failed to parse the hashbang in `benchmarks/wasm-report-worker.mjs` through `wasm-schema.mjs`. The direct Node CLI remains correct; Vitest's scoped transform had covered only `scripts/*.mjs`. Preserve this parser failure, extend the transform only to repository-owned non-dependency `.mjs` modules, and restart A3 from a new SHA. |
| A3 fourth failed clean candidate | `cca93f7f8dacf2f516d6b9c91478f4f61c119fbd` | The repository-owned CLI transform passed; every preceding source/build/API/adapter/runtime/type/compatibility/documentation row passed, as did full native (72 files / 4,014 assertions) and forced-scalar-Wasm (71 files / 3,922 assertions; 92 native-only skips) suites. The native snapshot test rewrote its unchanged snapshot using LF in the `core.autocrlf` checkout, so the subsequent SIMD Wasm build correctly produced no identity and the flavor verifier rejected it. Pin the rewritten snapshot path to LF in `.gitattributes`, test the Git attribute contract, and restart A3 from a new SHA; do not treat an identity-less SIMD artifact as valid. |
| A3 fifth failed clean candidate | `e9984d2e1236cf3f690d9ea6905adeab88069453` | The snapshot-LF policy held through full native (73 files / 4,015 assertions), forced-scalar-Wasm (72 files / 3,923 assertions; 92 native-only skips), scalar/SIMD/relaxed-SIMD identity builds, package smokes and diagnostic harnesses. `npm run fixtures:generate` used NumPy 2.2.6 and produced raw bytes whose Git blob hashes matched `HEAD`, but its LF output left the two generated cross-validation JSON files operationally dirty under `core.autocrlf`. That fails A3 clean-state proof. Pin those exact fixture paths to LF in `.gitattributes`, test the attributes, and restart A3 from a new SHA; do not reinterpret matching normalized contents as a clean candidate. |
| A3 sixth failed clean candidate | `a3be8bca6c8f8f9ef51f8c7aee0d60afe19ae281` | The fixture-LF policy held through full native (73 files / 4,016 assertions), forced-scalar-Wasm (72 files / 3,924 assertions; 92 native-only skips), scalar/SIMD/relaxed-SIMD identity builds, package smokes, diagnostic harnesses, and exact NumPy 2.2.6 fixture freshness without a worktree diff. It is still ineligible because full development `npm audit --audit-level=high` reported two high findings through stale semver-permitted `browserslist` and `nanoid` transitives. Production audit was clean. The reviewed lockfile-only audit refresh removes those high findings, aligns the root optional platform versions to the manifest, and retains four moderate dev-only Vitest advisories that need a separately reviewed Vitest 5 migration. That repair was committed as `77deec0`; do not waive the audit row or splice a3be evidence into a successor. |
| A3 audit-repair baseline, not accepted | `77deec09b0ac0f29068de2513f6d7e604384b735` | The lockfile repair is committed and a clean detached `target/a3-77deec0` checkout exists. No complete command/log index, online npm audit verdict, or final A3 handoff is recorded for this SHA. The newer package-contract cleanup cannot be validated by its old checkout. Collect every A3 row on the resulting new SHA. |
| A3 seventh failed clean candidate | `e5c2af6676e18d44c5b5de67319f429345e594b8` | The committed seven-platform package-contract cleanup passed the Rust, native and forced-Wasm suites, all three Wasm builds, package consumers, harnesses and NumPy 2.2.6 fixture freshness in a clean detached checkout. Online production npm audit found zero vulnerabilities; the full audit found only four moderate dev-only Vitest advisories. The refreshed RustSec database found `RUSTSEC-2026-0285` in locked `rustls` 0.23.36, reached through optional MKL build tooling. This blocks A3. Preserve the failed audit and the attempt; its PowerShell transcript files did not retain native command output, so its passing rows cannot be promoted to a complete log index. |
| A3 historical validation, now superseded | `c641dcffbebee4750a731890abe424bf6374b7f2` | The narrow `rustls` 0.23.45 / `rustls-webpki` 0.103.15 lock refresh passed every then-required A3 row in clean detached `target/a3-c641dcf`. The exact 48-command index, artifact hashes, audits and memory reports remain below. Reproduced post-freeze provenance defects block promotion of this SHA; the hardened successor has its own independent record. |
| A3 historical validation, now superseded for changed source | `6dc20553c09c66e5426789218c4761cb625ee300` | Clean detached `target/a3-6dc2055` completed all 48 ordered A3 commands with current audits, native/Wasm memory, three Wasm flavors and exact-source build identities. The local evidence index and artifact hashes are below. Later checkout-report, Git/index-flag and Cargo-watch fixes do not inherit this proof; a new committed SHA needs a complete A3 rerun. |
| A3 historical validation, now superseded for changed source | `afbda2d9b4be863cc85403823f0e73d8f41a051e` | Clean detached `target/a3-afbda2d` passed all 48 ordered same-SHA commands, fresh online audits, native/Wasm memory, three Wasm flavors, package consumers and final artifact/log verification. Later release-pack and Git-probe source changes cannot inherit this proof; it is not a hosted archive, current speed result or release approval. |
| Post-`afbda2d` source hardening | A3 DONE locally at `b68396b74c15922e4ad2fc7c0ab16637a42c5851` | `release:pack` checks the live clean checkout against its compiled sidecar before replacing staging and before sealing the manifest; SBOM timestamp and tracked-baseline Git probes ignore ambient repository/index overrides. The clean detached checkout passed the independent 48-command A3 matrix below. This is source proof, not hosted archive or publication approval. |
| Post-`b68396b` release-integrity hardening | A3 DONE locally at `c2475708b2276b88823b8c3927b7e233d12c6a64` | The release pack checks the archived compiled-JavaScript closure and sidecar against its pre-pack snapshot; retained validation compares platform legal bytes to the root; installed retained native/Wasm smokes check binding identity. The isolated checkout passed its own 48-command A3 matrix below. No hosted archive exists for this source. |
| Post-`c247570` full-package and publication snapshot repair | A3 OPEN for changed source | Packing now snapshots every dry-run root file and all seven contracted platform payloads before replacing staging; archived bytes must match. This covers Wasm, declarations, generated legal metadata and native binaries, not just the compiled JavaScript closure. Publication snapshots validated tarballs into a private directory and rechecks each copy just before npm uses it. Focused archive/identity tests and package layout pass. Native validation is split by this host's permissions: 74 files/4,027 tests pass in the sandbox with `supply-chain.test.ts` excluded; its five Git-provenance tests pass separately under the repository owner. This source has no new clean-SHA A3 matrix; the `c247570` evidence cannot transfer to it. Record the exact successor SHA with its own run/index after that matrix completes. |
| Candidate version policy | Implemented source policy | `0.1.0-alpha.1` in manifests is an intended version, not registry or archive proof. |
| A1 contract/workflow source work | DONE locally, committed baseline | Equal-batch rank-3 matmul, the owned worker recipe, generated fixtures, native/Wasm full suites, core tests, public contract/docs gates, and empty-consumer native/Wasm smokes passed for the committed source content. The isolated `6dc2055` A3 validation is indexed below as history. |
| A1.3 Float64 ergonomics | DONE locally, committed baseline | Scalar-left/right and strided Float64 arithmetic, n-ary signed-axis joins and 742-case direct corpus are implemented. Fresh focused native/Wasm tests and the 204-case contract selection pass; this is not A3 evidence. |
| A1.3/A1.4 current-scorecard integration | DONE locally | Schema-2 evaluation compares portable source/artifact identity while preserving every per-install provenance digest in the observation record. The pure and retained-runner integration regressions pass; no real 2.5.3 scorecard has been timed. |
| A2 no-speed-claim scope | DONE decision and source review | The three exact-source rows below approve alpha inclusion without a speed claim; `c247570` A3 core, package and memory health passed for that source. A4 archive-bound observations and A5 user-task acceptance remain mandatory. |
| Q1/Q2 historical comparison | OPEN, non-blocking for invited alpha | On 2026-09-23 a fresh eight-second sample showed 34.26–45.57% total CPU, so Q1 timing did not start. The default selector found no usable BLAS pool under sandbox, but explicit owner-context CPython 3.12.10 / NumPy 2.2.6 / threadpoolctl 3.6.0 / scipy-openblas passed the untimed preflight. The September matched pair still matches `reduce.rs`, `pool.rs`, `ufunc.rs` and `tuning.rs`, but `js/stable-api.ts`, `js/loader.ts` and `src/lib.rs` have drifted; that pair isolates its historical guard but cannot certify the current public path without refreshed matched packages. Reserve the unchanged retry for a named quiet window. |
| Current-alpha scorecard Python preflight | DONE locally 2026-09-23; timing OPEN | A separate ignored `target/scorecard-py312` environment contains Python 3.12.10, NumPy 2.5.3, threadpoolctl 3.6.0 and scipy-openblas. The exact `comparison-cases-current.json` / fixed-one-thread `--preflight` passed again under owner context on 2026-09-23; the earlier `c641dcf` output remains in `target/current-scorecard-preflight-c641dcf-escalated.txt`. The eight timed retained-package cases still require A4's exact archive bundle and a quiet host. |
| Q2 pool decision | OPEN | It depends on the Q1 disposition and its separate matched-pair latency/RSS protocol. |
| Hosted rehearsal, detector evidence, archives | UNKNOWN / not run | `c247570` passed historical local A3. Freeze and validate the later repair at a new clean SHA before requesting operator authorization and repository access to make that exact successor available remotely and dispatch the non-publishing rehearsal. Retain its original hosted run/attempt and archive identity. On 2026-09-23, read-only `ls-remote` still found remote `main` at `c77b570d3e9693fbab670eb5f3fa7660aa22aa71`; no push or dispatch was performed, and this shell had no GitHub CLI or GitHub token. |
| Package name, registry, OIDC/bootstrap authority | UNKNOWN / not checked | Read actual npm/repository state only when the release operator has approved access. |
| Independent canary reports | OPEN | User and friend volunteered as the proposed pair, but their actual OS/Node environments, real application tasks and reports are unconfirmed. |

### Most recent complete A3 record — `c247570`, 2026-09-23

The detached `target/a3-c247570` checkout remained clean at full SHA
`c2475708b2276b88823b8c3927b7e233d12c6a64` under its Git owner.
`target/a3-c247570-logs/10-command-index.csv` binds 48 original successful
same-SHA command logs to timestamps, exit codes, sizes and SHA-256 digests.
`10-evidence-audit.json` checks those logs, 11 key artifact hashes, exact
compiled-JavaScript identity, native/Wasm memory reports and final clean state.
The ignored local handoff archive `target/a3-c247570-evidence.zip` is 104,360
bytes, SHA-256 `102CF31F2F841F3150DBE550DFF7CBFD1A25AB0B9B64D7F225E902ED3CAC4563`.
The original evidence and the two excluded wrapper-failure logs remain local;
copy them to operator-approved durable storage before handoff. This is not a
hosted candidate record, retained release archive or publication approval.

| Matrix rows | Exact local outcome |
| --- | --- |
| 1–2: prerequisites/Rust | Node 22.22.3, Rust/Cargo 1.95.0, wasm-pack 0.13.1, locked `npm ci`, platform contract, format/Clippy/workspace/feature checks, core default/no-default suites, five diagnostic examples and allocation integrations pass in the isolated checkout. |
| 3–5: builds/product | Fresh native, scalar/SIMD/relaxed-SIMD Wasm and TypeScript builds name the full candidate SHA. API, adapter, runtime, compatibility, declarations, generated reference, docs and backend parity pass. Native Vitest passes 75 files/4,029 tests; forced scalar Wasm passes 74 files/3,937 tests with 92 expected native-only skips. |
| 6–7: package/harness | Package verification, empty-consumer native/all-three-flavor Wasm smokes and separate comparison, workflow, reference, link and diagnostic harnesses pass. These disposable local smokes are not the hosted root-plus-seven bundle. |
| 8: fixtures/security | NumPy 2.2.6 fixture regeneration leaves source clean. Fresh production npm audit has zero findings; the full high-severity audit exits 0 with four moderate development-only Vitest-chain findings whose available fix requires a separate breaking Vitest 5 review. Fresh strict RustSec audit exits 0 with only the two existing informational unmaintained IDs ignored. |
| 9–10: memory/identity | Native and forced-Wasm memory health pass at unchanged limits. Native baseline/peak/post-GC RSS: 86,032,384 / 106,348,544 / 95,846,400 bytes; Wasm: 86,749,184 / 117,989,376 / 109,006,848 bytes. Both reports bind the clean full SHA and remain ineligible as retained-package performance evidence. The first Python `-c` probe and first memory command failed only through PowerShell argument forwarding before their intended workloads; their original logs are preserved outside the passing index, and corrected independent commands passed. |

This ledger update postdates the frozen source; it does not
rewrite `c247570` or transfer A3 proof to the later source repair. Hosted
detectors/runtime/archive evidence, four retained observations, independent
canaries, current speed timing, publication and seven-day validation remain OPEN.

### Historical A3 record — `b68396b`, 2026-09-23

The detached `target/a3-b68396b` checkout remained clean at full SHA
`b68396b74c15922e4ad2fc7c0ab16637a42c5851` under its Git owner.
`target/a3-b68396b-logs/10-command-index.csv` hashes 48 unique original,
successful same-SHA command logs. `10-evidence-audit.json` independently
rechecks every log hash, 11 key artifact hashes, exact JavaScript identity,
native/Wasm memory health and final clean state. The ignored local handoff
archive `target/a3-b68396b-evidence.zip` is 110,271 bytes, SHA-256
`76FCCE9AC7E2D2ADB499296845C227C600702444CF22DA9B69A7CB2FF3F6E1BD`.
Copy original evidence to operator-approved durable storage before handoff; this
zip is not a hosted candidate record or a retained release archive.

| Matrix rows | Exact local outcome |
| --- | --- |
| 1–2: prerequisites/Rust | Node 22.22.3, Rust/Cargo 1.95.0 and wasm-pack 0.13.1; locked `npm ci`, platform contract, formatting, Clippy, workspace/feature checks, core default/no-default suites, five diagnostic examples and allocation integrations pass. The sandboxed first `npm ci` stalled before creating `node_modules`; an owner-context locked install succeeded. A sandboxed build-identity test was rejected by Git's dubious-ownership guard; the owner-context core suite passed. Both failed/aborted original logs remain outside the passing index. |
| 3–5: builds/product | Fresh native, scalar/SIMD/relaxed-SIMD Wasm and TypeScript builds pass with exact full-SHA JavaScript identity. API, adapter, runtime, compatibility, declarations, generated reference, docs and backend parity pass. Native Vitest passes 74 files/4,026 tests; forced scalar Wasm passes 73 files/3,934 tests with 92 native-only skips. |
| 6–7: package/harness | Package verification, empty-consumer native/all-flavor Wasm smokes and separate comparison, workflow, reference, link and diagnostic harnesses pass. These local smokes do not create the hosted root-plus-seven bundle. |
| 8: fixtures/security | NumPy 2.2.6 fixture regeneration leaves source clean. Fresh online production npm audit finds zero vulnerabilities; the full high-severity audit exits 0 with four moderate dev-only Vitest-chain findings, dispositioned separately from the breaking Vitest 5 upgrade. Fresh strict RustSec audit exits 0 with only the two existing informational unmaintained IDs ignored; no vulnerability is waived. |
| 9–10: memory/identity | Fresh native and forced-Wasm memory health pass at unchanged limits. Native baseline/peak/post-GC RSS: 93,696,000 / 114,028,544 / 103,473,152 bytes; Wasm: 93,835,264 / 124,698,624 / 116,154,368 bytes. Both reports bind the clean full SHA, but correctly remain ineligible as retained-package performance evidence. The final log/artifact audit passes. |

This `b68396b` record does not validate the later release-integrity
changes. The current NumPy 2.5.3 eight-case timed scorecard, Q1/Q2 timing, hosted
detectors/runtime/archive evidence, four retained observations, independent
canaries, publication and seven-day validation remain OPEN. Do not infer any
speed or release approval from local A3 health.

### Historical A3 record — `afbda2d`, 2026-09-23

The detached `target/a3-afbda2d` checkout remained clean at full SHA
`afbda2d9b4be863cc85403823f0e73d8f41a051e` under the checkout owner's Git
identity. `target/a3-afbda2d-logs/10-command-index.csv` records 48 unique original
commands with timestamps, exact SHA, exit code, byte count and SHA-256.
`10-evidence-audit.json` rechecks every entry, the clean checkout, the emitted
JavaScript closure identities, both memory reports and 11 key artifact hashes.
The ignored local handoff archive `target/a3-afbda2d-evidence.zip` is 101,197
bytes, SHA-256 `AA3835A5CDCB88B58714C7806E48F487A13D545AFA81E769D490A2B50B9C7FA4`.
Copy the original evidence to operator-approved durable storage before external
handoff; this local archive is not a hosted candidate record.

| Matrix rows | Exact local outcome |
| --- | --- |
| 1–2: prerequisites/Rust | Node 22.22.3, npm 10.9.8 and Rust/Cargo 1.95.0; clean `npm ci`, platform contract, format, workspace/diagnostic Clippy, all-target and feature checks, core default/no-default suites, five diagnostic examples and allocation integrations pass with a dedicated Cargo target. |
| 3–5: builds/product | Fresh release native, scalar/SIMD/relaxed-SIMD Wasm and TypeScript builds pass with emitted JavaScript identities naming the full SHA. API, adapter, runtime, compatibility, declarations, docs and parity pass. Native Vitest passes 74 files/4,024 tests; forced scalar Wasm passes 73 files/3,932 tests with 92 native-only skips. |
| 6–7: package/harness | Package verification, empty-consumer native and all-flavor Wasm smokes, CJS/ESM/examples/strict TypeScript and separate comparison/workflow/reference/link/diagnostic tests pass. The diagnostic sweep records 546 passes and two expected skips. Local package smokes are not the hosted root-plus-seven bundle. |
| 8: fixtures/security | NumPy 2.2.6 regenerates 742 direct and 336 randomized fixtures without dirtying source. Production npm audit finds zero vulnerabilities; full high-severity audit exits 0 with four moderate development-only Vitest-chain findings, dispositioned separately from a breaking Vitest 5 migration. Fresh RustSec audit exits 0 with only the two already-dispositioned unmaintained IDs ignored; no vulnerability is waived. |
| 9–10: memory/identity | Fresh native and forced-Wasm processes pass allocation rejection and alpha growth limits. Native baseline/peak/post-GC RSS: 98,332,672 / 118,738,944 / 108,240,896 bytes; Wasm: 97,746,944 / 128,573,440 / 120,000,512 bytes. Reports bind the clean full SHA; separate runtime diagnostics identify native and relaxed-SIMD Wasm. Checkout reports correctly remain ineligible as retained-package release evidence. Final 48-log and 11-artifact audit passes. |

Follow-on review on the same detached SHA also passed CI's untimed 90-case
Rust/JavaScript layout-catalog parity check. After `npm run bench:install`, the
comparison, workflow and diagnostic harnesses passed again (63 passes/one skip,
8 passes, and 546 passes/two skips respectively). A direct, untimed correctness
smoke passed both `add-100k` and `preprocess-inline-1k` on the actual pinned
`numpy-ts`, ndarx and TypedArray adapters. These are supplemental review checks,
not entries in the original 48-command audit index or the archived A3 evidence.
The isolated benchmark-only install's online audit reported 8 findings (5 high,
3 critical) through the documented legacy `numjs` tree; the root production
and development audit results above do not claim to cover that separate tree.

Q1/Q2 timing, the current NumPy 2.5.3 scorecard, hosted detectors/runtime/archive
evidence, operator review, two independent canaries and publication remain OPEN.

### Historical A3 clean-source validation record — `6dc2055`, 2026-09-23

The detached `target/a3-6dc2055` checkout remained clean at full SHA
`6dc20553c09c66e5426789218c4761cb625ee300` under the checkout owner's Git
identity. The ignored `target/a3-6dc2055-logs/10-command-index.csv` names 48 unique
original command logs with timestamps, exact SHA, zero exit code, byte count and SHA-256;
`10-evidence-audit.json` rechecks every log hash and name against the ordered matrix.
`10-artifact-inventory.txt` hashes both lockfiles, the Windows native addon, the
JavaScript identity files and all scalar/SIMD/relaxed-SIMD Wasm glue/binary pairs.
The local handoff archive `target/a3-6dc2055-evidence.zip` is 103,361 bytes,
SHA-256 `CD47ED5D5E037C44A34ACE7DF2C13E314696F21EE258FD204C00C2ED77CFFEA3`.
These paths are ignored local evidence, not durable hosted candidate records; copy the
original logs to operator-approved storage before external handoff. A sandboxed Git
probe could not read the gold-fixture directory and falsely displayed deletions, while
owner-context Git saw all 46 fixture directories and a clean checkout. Build identities
were checked only under that owning context and match the exact full SHA.

| Matrix rows | Exact local outcome |
| --- | --- |
| 1–2: prerequisites/Rust | Node 22.22.3, npm 10.9.8, Rust/Cargo 1.95.0 and wasm-pack 0.13.1; exact-lock install, platform contract, formatting, workspace/diagnostic Clippy, all-target/feature checks, 766 default and 763 no-default core unit tests, examples and allocation integrations pass. Dedicated Cargo output stayed outside the candidate checkout. |
| 3–5: builds/product | Release native, scalar/SIMD/relaxed-SIMD Wasm and TypeScript builds pass. Stable/experimental JavaScript closure identities and both runtime tiers name the full SHA. API, adapter, runtime, compatibility, declarations, documentation and process parity pass. Native Vitest passes 74 files/4,021 tests; forced scalar Wasm passes 73 files/3,929 tests with 92 expected native-only skips. |
| 6–7: package/harness | Package verification, empty-consumer native and all-flavor Wasm installations, CJS/ESM/examples/strict TypeScript, comparison/workflow/reference/link harnesses and the diagnostic sweep pass; the latter has 546 passes and two expected skips. Local package smokes do not supply seven hosted native targets. |
| 8: fixtures/security | NumPy 2.2.6 regenerates 742 direct and 336 randomized fixtures without a source diff. Production npm audit finds zero vulnerabilities; full high-severity audit exits 0 with four moderate development-only Vitest-chain advisories requiring separately reviewed major migration. Fresh RustSec audit exits 0, ignoring only the two already-dispositioned unmaintained IDs (`RUSTSEC-2024-0436`, `RUSTSEC-2026-0173`); no vulnerability is waived. |
| 9–10: memory/final identity | Fresh native and forced-Wasm processes pass allocation rejection and 256/96 MiB growth limits. Native baseline/peak/post-GC RSS: 97,099,776 / 117,669,888 / 107,155,456 bytes; Wasm: 97,337,344 / 127,975,424 / 119,017,472 bytes. Reports name the clean full SHA; companion runtime processes report native and relaxed-SIMD Wasm. Checkout-mode claim eligibility remains false as expected; A4 retained-package memory is separate. Final 48-log and 11-artifact audit passes. |

The unchanged A2 reduction, pool and borrowed-output owners remain included for alpha
without a speed claim. Q1/Q2 timing, the current NumPy 2.5.3 scorecard, operator review,
hosted detector/runtime/archive evidence, real canaries and publication remain OPEN.
The later benchmark-report revision repair, shared checkout/index-flag checks and Cargo
provenance-watch additions are not part of this SHA. The separate `afbda2d` record
above validates their committed successor without inheriting this historical run.

Post-freeze review on the mutable main checkout: the checkout-versus-sidecar regression,
retained-provenance suite, both backend-focused suites, core build-identity tests,
documented Rust Clippy/type checks and docs checks pass after the repair. The 73
non-gold native Vitest files pass together (3,948 tests), and all 74 gold tests pass
standalone. The npm-wrapped combined 74-file invocation repeatedly fails only on
`EPERM` opening gold `.npy` fixtures in this primary checkout, including an
owner-context retry. A direct one-worker invocation of the same native Vitest
suite passed all 74 files and 4,024 tests on this mutable checkout, separating
the nested-launch fixture-read failure from a product assertion. Additional
review then hardened Git index-flag detection and shared the physical-checkout
probe across regression and local diagnostic reports. None of these mutable
checkout passes counted as a new A3 matrix. The later `afbda2d` candidate has
its own fresh detached validation record above.

### Historical A3 clean-source validation record — `c641dcf`, 2026-09-23

The detached `target/a3-c641dcf` checkout is clean at full SHA
`c641dcffbebee4750a731890abe424bf6374b7f2`. Its ignored local evidence directory is
`target/a3-c641dcf-logs/`: `10-command-index.csv` lists 45 original command logs and
three supplemental same-SHA checks, with start/end timestamps, SHA-256 and exit codes;
all 48 bind that full source SHA and exit 0. The supplemental checks closed a missing
full no-default core-suite log and recorded native/forced-Wasm runtime flavor separately
from the memory-report processes.
`10-artifact-inventory.txt` lists the exact native, JavaScript-identity, scalar/SIMD/
relaxed-SIMD glue and binary hashes plus lockfile hashes. The two original JSON memory
reports are `09-memory-native.json` and `09-memory-wasm.json`. Keep this directory intact
and copy it to operator-approved durable storage before a hosted handoff. The private local
handoff archive `target/a3-c641dcf-evidence.zip` is 97,436 bytes with SHA-256
`016637f364613218cc0c3009f66ebb12ccc8b9e8147e12fca722605416517d9b`.
Both the directory and archive are ignored by Git and are not hosted candidate records.
The earlier `e5c2af6` attempt's metadata-only
PowerShell transcripts are not substituted for these captured logs.

| Matrix rows | Exact log group and outcome |
| --- | --- |
| 1–2: prerequisites/Rust | `01-*`, `02-*`: Node 22.22.3, npm 10.9.8, rustc/Cargo 1.95.0, wasm-pack 0.13.1, Python 3.14.3, NumPy 2.2.6; exact-lock `npm ci`, platform contract, fmt, production/diagnostic Clippy, workspace/all-target, core default/no-default/faer checks, five examples in both modes and allocation integrations all pass. The default core unit suite reports 766 passes; the supplemental full no-default suite reports 763. A dedicated `target/a3-c641dcf-cargo` output kept this checkout isolated. |
| 3–5: builds/product | `03-*`, `04-*`, `05-*`: fresh release native, scalar Wasm, TypeScript, SIMD and relaxed-SIMD builds pass; API/adapter/runtime/declaration/compatibility/reference/claim/link checks pass. Native Vitest: 74 files/4,020 tests passed. Forced scalar-Wasm: 73 files passed, one skipped; 3,928 tests passed, 92 expected native-only skips. Process parity: 204 direct and 336 randomized NumPy fixtures, eight ownership and five error cases. |
| 6–7: package/harness | `06-*`, `07-*`: 202-file package layout, native and three-flavor Wasm empty-consumer CJS/ESM/examples/TypeScript smokes pass; the Wasm smoke explicitly exercises relaxed-SIMD, SIMD and scalar. Comparison, workflow, link/reference and diagnostic harnesses pass; the diagnostic sweep records 546 passes and two expected skips. |
| 8: freshness/security | `08-*`: regenerating 742 direct and 336 randomized fixtures with NumPy 2.2.6 leaves the checkout clean. Production npm audit finds zero vulnerabilities; full `--audit-level=high` exits 0 with four moderate advisories in the dev-only Vitest mocker/coverage chain. `cargo audit --deny warnings` exits 0 after ignoring only the two previously reviewed unmaintained IDs, `RUSTSEC-2024-0436` and `RUSTSEC-2026-0173`; the newly found `rustls` vulnerability is fixed, not ignored. Do not use `npm audit fix --force`; review Vitest 5 migration separately before broad external contributions. |
| 9–10: memory/identity | `09-*`, `10-*`: fresh checkout-native and forced-Wasm processes both pass allocation-limit rejection (`NDARX_E_VALUE`) and peak/steady growth limits (256/96 MiB). Native baseline/peak/post-GC RSS: 97,382,400 / 117,850,112 / 107,364,352 bytes; Wasm: 97,345,536 / 128,352,256 / 119,500,800 bytes. Both memory reports bind the clean full SHA; companion fresh-process `showRuntime()` diagnostics record native and relaxed-SIMD Wasm respectively, but the memory reports themselves do not record a Wasm flavor. Final Git state is clean; the 2,922,496-byte local Windows native binding and all three Wasm glue/binary pairs are hashed in the inventory. Checkout-mode `claimEligibility.eligible=false` is expected and does not stand in for A4 retained-package memory. |

The A2 reduction guard, quantized pool and borrowed-output metadata dispositions remain
**include for alpha without a speed claim**. Their unchanged owners passed the candidate's
core/default/no-default and memory gates; Q1/Q2 controlled latency decisions and the 100K
placement warning remain OPEN. This historical source-validation handoff is preserved for
review, not release approval. No root-plus-seven hosted archive hashes, workflow run,
manifest digest, current 2.5.3 scorecard, independent application result, registry state
or publication approval has been recorded. The post-freeze CI no-default suite step,
benchmark Git-status guard and Rust/JavaScript build-identity repairs are not part of
`c641dcf`. Its committed successors `6dc2055` and then `afbda2d` each have
their own A3 record above. A later commit cannot inherit an old A3 record merely
because package bytes appear unchanged.

Do not erase, overwrite, or relabel historical local reports. A source change may
invalidate a release candidate, but the preserved Q1 matched packages remain
useful only for their isolated worker-guard comparison; they are not evidence for
the changed checkout.

### Exact-source disposition — complete local A2 review

Follow the [detailed source-review and candidate-validation packet](alpha-candidate-preparation.md).
Its three source reviews define the symbols, refreshed regressions, inclusion decisions,
reopening triggers and later clean-candidate evidence.

These rows inventory live provisional owners, not performance acceptance. The
reviewed Rust owners are unchanged from `940389e8b62430fd7891bb141b4e3b8f59fe3fa9`
through `afbda2d` (verified by exact file diff). The focused review was committed
as `2bcb8f4`; the later clean `afbda2d` core, package and memory evidence is
linked above. Do not copy one historical experiment's outcome onto a later
combined candidate.

| Included alpha owner | Refreshed boundary | Disposition and remaining uncertainty |
| --- | --- | --- |
| Worker-aware reduction guard, `crates/core/src/reduce.rs::should_use_parallel_reduce_all` | Default core check passes the two threshold/worker and dtype/layout/operation tests. It retains contiguous-Float64/eligible-op/threshold guards before checking Rayon worker count. | **INCLUDE FOR ALPHA; Q1 speed decision OPEN.** The historical anomaly stays UNKNOWN and the reserved retry is untouched. Reopen on a numerical/special-value regression, a repeatable Q1 regression under its unchanged protocol, or a canary dispatch issue. |
| Quantized retention policy, `crates/core/src/pool.rs::{normalized_alloc_capacity,BufferPool::take,try_push_into_pool}` | Both feature configurations pass 40 pool tests: 16 KiB quantization, 32 MiB surplus accounting, zeroing, checked allocation, arena merge, TLS teardown and borrowed-cache fallback. | **INCLUDE FOR ALPHA; Q2 speed decision OPEN.** The policy is not a process-RSS ceiling and its latency/RSS trade-off remains unresolved. Preserve TLS/cache safety fixes; reopen on a health failure, lifetime/reentrancy fault, sustained real-task growth or Q2's controlled decision. |
| Borrowed preallocated-output metadata, `crates/core/src/ufunc.rs::binary_ufunc_into` | Default and no-default checks pass 3 borrowed-metadata tests plus 2 allocation and 6 placement/alias tests per mode, covering scalar/empty, layouts, error order, shared reads and guarded storage. | **INCLUDE FOR ALPHA; placement speed decision OPEN.** The no-allocation result is limited to its documented warmed Float64 case, and the 100K placement warning remains open. Reopen on alias/output corruption, a bounds/error-order failure or controlled regression. |

The historical A1.4/A2 packet rechecked the scorecard harness (64 tests, one platform-specific skip), its
three-install retained-runner integration (44 tests), public/harness typechecks, documentation
claims/links, the reduction guard, 40 pool tests in each feature configuration, and the
borrowed-output unit/allocation/placement checks in each configuration. It did not run a full
candidate build matrix, real timings, memory collection, hosted jobs or consumer canaries;
the separate `afbda2d` A3 record above supplies historical exact-source local build
and memory rows, while real timings, hosted jobs and consumer canaries remain OPEN.

## Candidate record template

Create one filled entry per hosted candidate in the approved durable evidence
location. Values marked `UNASSIGNED` are intentionally not assumptions.

| Field | Required value |
| --- | --- |
| Candidate source SHA | `UNASSIGNED` full immutable Git SHA |
| Scope revision | Delivery-plan revision and explicit supported contract version |
| Release rehearsal | Workflow URL, run ID, attempt, reviewer, exact toolchain/image inputs |
| Archive identity | Root plus seven native archive names, sizes and SHA-256; root manifest digest |
| Observation identity | `alpha-observations-v1` manifest digest and four original reports |
| Lifetime | Creation time, expiry time, and retained-artifact URL/reference |
| Local validation | Full command/log references, not a summarized pass count alone |
| Issues and limitations | Severity, owner, disposition, and any reviewer-approved non-blocking limitation |
| Canary A / B | Independent report URL or approved private reference, actual environment, loaded tier/flavor, task outcome |
| Release decision | Publish/no-publish/defer, approver, timestamp, SHA, tag, run/attempt, and manifest digest |

The final candidate entry must preserve original identities even when a later
candidate supersedes it. Never splice archives, observations, or user reports
between candidates.

## Readiness checklist

- [ ] A release operator and the authorized hosted workflow/repository access are recorded.
- [ ] Two independent tester slots are recorded privately, with expected environment and application task.
- [ ] Tester A is a natural-native environment, preferably Windows 11; if not, a separate Windows canary is scheduled.
- [ ] Tester B is a different environment and, where possible, the complementary Node major and fallback path.
- [ ] The repository/package ownership, visibility, protected-reviewer and credential prerequisites are directly checked.
- [x] A2 records the exact included-source dispositions and explicit limitations; no focused blocking product defect was reproduced. A3 still owns clean-candidate health validation.
- [x] The `c641dcf` source SHA has a complete historical local validation and same-SHA audit index, now superseded by a reproduced provenance defect; it is not a releasable A3 exit.
- [x] The hardened `6dc2055` source has a complete historical A3 matrix and clean-source evidence index.
- [x] The post-`6dc2055` provenance repair is committed as `afbda2d` and passes its own complete A3 matrix; exact logs and artifacts are indexed above.
- [x] The release-pack/Git-probe hardening committed as `b68396b` passed its own complete clean-SHA A3 matrix; that record applies only to that historical source.
- [x] The release-integrity hardening at `c247570` passes its own complete clean-SHA A3 matrix; its original logs and artifacts are indexed above.
- [ ] The later package/publication snapshot repair is committed and passes a new complete clean-SHA A3 matrix.
- [ ] The operator has reviewed the new candidate's exact limitations and authorized hosted A4 execution.
- [ ] The hosted archive bundle and four observations are retained and validate together.

Only the checked items above can advance after direct evidence. Unknown access,
missing people, unavailable runners, or an expired bundle are blockers to
record—not reasons to infer success.

Separate optional performance readiness (not additional A3 gates):

- [ ] Q1/Q2 has a named quiet window and a fresh host/Python preflight; the September 9 check is historical, and the existing retry budget is unchanged.
- [x] A1.4's independent retained-install regression and negative identity tests pass; the resulting diagnostic verdict is schema 2 and has no timed scorecard result.
- [x] The separate NumPy 2.5.3/threadpoolctl 3.6.0 profile passes through explicit `--python-bin`; no eight-case timing or verdict has been collected.
- [ ] Three independent clean retained-package reports produce a stable scorecard with per-case pass/below-floor/inconclusive outcomes. A4's four canonical observations cannot be replaced by it.

## Evidence handling rules

- Keep raw logs and archives in approved durable storage; place only sanitized
  references and conclusions here.
- Do not put credentials, private datasets, absolute native-loader paths, or
  personal contact information in a repository issue or document.
- Candidate reports must distinguish explicit native archive installation from
  root-only optional-dependency selection. The temporary-registry rehearsal
  proves the latter before publication.
- A severity-0/1 problem, wrong numerical output, crash, promised-target install
  failure, declaration break, backend divergence, unbounded memory growth, or
  unacceptable canary workload latency produces a new candidate and repeats
  the required matching evidence.

See [`alpha-delivery-plan.md`](alpha-delivery-plan.md) for the packet sequence,
[`alpha-release-checklist.md`](alpha-release-checklist.md) for candidate gates,
and [`alpha-canary-guide.md`](alpha-canary-guide.md) for the future independent
tester protocol.
