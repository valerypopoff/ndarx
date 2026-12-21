# Windows-first developer-preview packet

This record covers local preview artifacts. Follow [plan.md](../plan.md)
for current work, the [application protocol](implementation/08-application-acceptance.md)
for acceptance and [release progress](development.md#release-progress)
for hosted qualification. Historical proposals and tester requirements
below apply to their original experiments.

The [Windows preview](#windows-qualification-6f8c108) includes the
[numerical repair](#numerical-repair-2026-12-12),
[Float32 controls](#float32-application-workloads-2026-12-12) and
[view and dependency repair](#views-and-dependency-repair-2026-12-13).
Keep the [earlier failures](#code-and-plan-review-2026-12-12) as a
regression baseline. Repeated large Wasm workloads remain unresolved.

## P4.5 promotion rehearsal

**Local engineering checks, 2026-12-13.** The [A5 verifier](application-evidence.md)
accepted a synthetic five-installation profile with 100 run records and two
blind evaluations. It regraded 139,776 numerical comparisons in the T/B/F
cases and checked the complete 30-run Windows schedule. Tests rejected
missing and duplicate records, modified numerical answers, invalid grader
or budget hashes, changed attempts, unresolved serious issues, stale
approvals, mismatched runtimes, blind intervention and failed memory controls.
The direct publisher stopped before registry access for absent A5 approval
on both a fresh bootstrap and a resume.

Separate adapter exercises used fresh installations of the original
6f8c108 Windows pair on Node 22 and the root alone on Node 24. Each
completed the ten integration checks and five bounded cases. The existing
30 Windows reports passed independent schedule and memory replay. The
worker sometimes sampled a higher RSS than the parent's timer. Check
both against 1 GiB and keep the strict 128 MiB growth limit.

No hosted Linux result, A4 candidate, A5 approval, registry operation
or release follows from this rehearsal. Preserve the original records
and use the harness version that produced each freeze. The blind runner
now also supports candidate-specific preparation. Its earlier version is
retained locally under `target/p45/p44-original-run.mjs`.

## P4.4 blind integration rehearsal

**Local Windows x64 pass, 2026-12-13.** Two fresh GPT-6.3 Astra sessions
at high reasoning effort received separate [public packets](testing.md#blind-integration-evaluations).
Each had one permitted file read. The tool records show only that read.
Neither received the checkout contents, worked integrations, other session,
private test inputs, grader or implementation advice. Isolation used fresh
conversation contexts, separate consumer projects and audited tool use on
one host. The sessions shared a model and had no OS-level isolation from
the checkout.

Each session supplied its own npm commands and CommonJS solution, tried
the public example once and submitted that file unchanged. The operator
relayed public results without hints. Both installed offline with scripts
disabled and optional packages omitted. Fresh grading installs reproduced
the dependency lock, loaded files and 6f8c108 build identity. Normal and
observed runs agreed on all ten hidden jobs per session, including four
rejected jobs followed by valid work and a repeat of the first input.

| Task | Runtime | Start to submission | Numerical checks | Maximum absolute error | Sampled RSS peak |
| --- | --- | ---: | ---: | ---: | ---: |
| Affine projection, squared energy and copy ownership | Node 22.22.3, npm 10.9.8, native pair | 95.8 s | 459 | 2.80e-9 | 40.2 MiB |
| Row means and spans with worker recovery | Node 24.15.0, npm 11.12.1, root-only relaxed SIMD Wasm | 98.7 s | 175 | 2.67e-15 | 64.1 MiB |

The counts include intermediate results. Both passed the frozen absolute
plus relative budget. The native session mutated both input and exported
storage. The fallback session performed the reductions on worker thread 1
throughout. Review rejected all twenty changes to otherwise passing
evidence. No installation, public API or documentation defect surfaced in
these two briefs. There were no hints, retries, failed submissions or
reported exposures. Separate operator preflight controls were excluded.

The ignored local record `target/p44/review.json` identifies both sessions,
packets, frozen inputs, submissions and results. Its sibling role directories
retain normalized access logs and copies of the raw records and solutions.
Replay also needs the original `%TEMP%/ndarx-p44-one-{native,wasm}` projects,
their corresponding `ndarx-p44-inbox-one-*` packets and the pinned archives.
Keep private material local. This exercise covers only these bounded cases.
It establishes neither human usability nor release readiness. P4.5 must
bind candidate-specific evidence to promotion. Repeat both tasks on A4.

## P4.3 installed application rehearsal

**Local Windows x64 pass, 2026-12-13.** Used the exact
[retained pair](#windows-qualification-6f8c108) and its 14 verified files
with four additional financial files from this checkout. The
[matrix procedure](testing.md#installed-application-matrix) records these
inputs separately. This leaves the original preview and kit intact.
A successor must freeze and requalify the complete consumer set together.
The [development checkout](development.md#installed-application-coverage) adds
a shared helper, array applications and their reference tests to those 18 files.

First ran the 16 T/B rows, including rejection of missing rows, mixed
identities, wrong tiers and changed results. The initial Node 24 root-only
install failed because npm 11 required an optional platform stub in the
lock. Added the missing optional entry to the derived root-only lock and
repeated the full matrix without installing the native package there.
Then added F and repeated the 20 rows after strengthening replay.

Node 22.22.3 with npm 10.9.8 and Node 24.15.0 with npm 11.12.1 each ran
native and root-only relaxed SIMD Wasm. All four installs passed 79 tests
each with no skips. The final 20 rows covered 139,776 numerical comparisons.
Each row also rejected a changed answer with the original successful exit.
Repeating the verification from the raw files passed. The maxima below
span the four installations. Times are diagnostic child elapsed times.

| Task | Maximum error / allowed error | Peak MiB | Growth MiB | Time ms |
| --- | ---: | ---: | ---: | ---: |
| T Float64 | 1.43e-8 | 79.53 | 0.74 | 614 |
| T Float32 | 0.5000 | 77.99 | 2.27 | 638 |
| B Float64 | 7.89e-7 | 74.60 | 4.73 | 161 |
| B Float32 | 0.08941 | 73.57 | 3.13 | 93 |
| F Float64 | 0.00007169 | 64.26 | 8.51 | 78 |

The Float32 high-offset mean can differ by one unit near 2²⁴. The
separate maximum input rounding errors were 1.91e-6 for T and 8.38e-4
for B. F checked all 1,012 windows per repeat, including nearly constant
returns, with maximum absolute error 1.74e-18. All data were synthetic.
A non-synthetic input remains due before beta.

Separate fresh native installs of the retained pair with current examples
passed all 12 million-row processes (three per dtype per major), four
100-job batch schedules, both original installed soaks and ten export
controls. The original checkout soaks also passed on both majors using the
retained 6f8c108 build with the same native binary hash. Maximum sampled
RSS was 802.80 MiB. Node 24 Float64 contiguous
export growth varied across three processes (97.05, 15.91 and 88.48 MiB).
All were below 128 MiB. Retain the earlier failure and all repeats.

Local evidence is under `target/p43/` (ordinary reports, fast checks
and a copy of matrix records). Full replay also needs the original
`%TEMP%/ndarx-p43-tbf-2` installations. The earlier `ndarx-p43-tb-1`,
`ndarx-p43-tb-2` and `ndarx-p43-tbf-1` directories retain intermediate
attempts. No new clean-source qualification, blind evaluation, promotion or public release was performed here.

## Windows feedback kit 6f8c108

**Local rehearsal passed on 2026-12-13. Independent feedback pending.**
The [P4.2 procedure](implementation/04-preview-and-release.md#obtain-external-feedback-from-retained-archives)
uses a separate outer ZIP. All five extracted members matched their originals.
The inner [qualified ZIP](#windows-qualification-6f8c108) remains unchanged.
The new companion scripts, form, guide and dependency lock sit outside the
frozen revision. No tester was contacted.

| Retained file | SHA-256 |
| --- | --- |
| `target/p42/ndarx-feedback-win32-x64-6f8c108.zip` | `50d1d3b0852d1f0ffeadde6b37902eede4d9a61b16fd89217a45e2f7c528841e` |
| Kit `run.mjs` | `3b3daeef0110c8e3e4169aa416f2d36ce6d8858726fab9e7ef0b56657e0f07ef` |
| Inner `local-preview.json` | `69e49117705245bd8f0902dc2ff87e614d4066ae51d83add281b33280d610386` |

On the same Windows host as P4.1, the CPU check reported x64, SSE3 and
CMPXCHG16B. A fresh directory outside the checkout used the populated npm
cache. Both offline installs passed native imports, all 74 tests, three
iterations per precision on 250,000 synthetic rows and both optional 100-job
worker schedules. The CSV error consumed at most 10.51% of the Float32
budget and less than 0.001% of Float64's. These are maintainer exercises.

| Node / npm | dtype | CSV peak MiB | Batch peak MiB | Batch warm growth MiB |
| --- | --- | ---: | ---: | ---: |
| 22.22.3 / 10.9.8 | Float64 | 258.0 | 736.5 | 26.7 |
| 22.22.3 / 10.9.8 | Float32 | 197.6 | 427.5 | 16.8 |
| 24.15.0 / 11.12.1 | Float64 | 281.1 | 804.8 | -33.7 |
| 24.15.0 / 11.12.1 | Float32 | 205.2 | 518.1 | -12.9 |

Retain `target/p42/feedback-22.json` and `feedback-24.json`. A renamed
copy of the previous same-version ZIP stopped before extraction or npm in
`target/p42/mismatch/trial/`. The first development rehearsal hit a Windows
PowerShell `Expand-Archive` overload failure. The packaged runner uses the
two-argument .NET ZIP API.

A separate Node 24 default run started with an empty npm cache. All 74
tests and both CSV exercises passed. See `target/p42/feedback-new-cache.json`.
The installed runtime and archive identities matched the offline run. npm
fetched the locked `@types/node`, `undici-types` and `fft.js` tarballs.
It also queried registry metadata for the six other optional platform
packages despite `--omit=optional`. None were installed. Use `--offline`
with a populated cache when registry lookups are unsuitable. CPU
compatibility elsewhere and independent application outcomes remain open.

## Windows qualification 6f8c108

**P4.1 local handoff ready, 2026-12-13.** Use the repaired Windows x64
bundle below. Keep `1117f57` for rollback. Both identify themselves as
`0.1.0-alpha.1`, so verify the hashes and runtime revision. Install into
separate empty directories. No public release or external testing took place.
Speed remains unknown. Use native for large repeated workloads.

The local branch `codex/p41-repair` points to
`6f8c108ca83ceb7346e502b91f6f0d14b3205e5a`, tree
`e394247a29557651c4ecf8df17b6609bf3bd8987`. A separate detached checkout
matched all 666 reviewed inputs after newline normalization. The 38 changed
inputs matched byte for byte before commit. The build used an isolated Cargo
target, Rust 1.95.0 and wasm-pack 0.13.1 on Windows build 26300, Intel Core
Ultra 5 245KF. Both release fingerprints showed empty Rust flags. Default
target features included SSE3 and cmpxchg16b. Confirm CPU compatibility
before sharing. A single host establishes no broader CPU coverage.

The local evidence directory is `target/p41-repair/`. Keep the ZIP and its
`.sha256` file together. Use the extracted manifest to verify both archives
and all 14 matching example files. Follow `examples/README.md` in a copy.
Transitive dependencies require registry access or a populated cache.

| File | SHA-256 |
| --- | --- |
| `ndarx-0.1.0-alpha.1.tgz` | `c17ae14b2c3dbb380a6b061e6df6c254d9ec4b93bbaf4951c9ef115849052575` |
| `ndarx-win32-x64-msvc-0.1.0-alpha.1.tgz` | `60e4854b91e8ba0341bdabc3f2e5223210f1990d83d47c23c31ecbea398cb8a2` |
| `ndarx-win32-x64-6f8c108.zip` | `e6296bdd1ca678bcbde7a078b28bbba4eb1cd269f65a19840a0f627fbc4bb428` |

### Integrated checks on the repair

- Rust core passed 827 tests with defaults and 824 without. Format, Clippy,
  feature, allocation and example checks passed. NumPy 2.2.6 regeneration
  left the checkout clean. API, adapter, type, compatibility, package,
  benchmark harness and documentation checks passed. Three Windows
  symlink/FIFO cases skipped in the benchmark harnesses.
- Node 22.22.3 and 24.15.0 each passed 5,554 native tests and 5,450 scalar
  Wasm tests with 104 native-only skips. Each passed parity against 791 direct
  and 336 randomized fixtures, eight ownership observations and five errors.
  SIMD and relaxed SIMD were built after scalar testing.
- On each major the paired and root-only installations ran 30 CSV and 44
  batch tests with zero skips, including five requiring installation. Natural
  fallback selected relaxed SIMD. Forced fallback and isolated checks for
  all three flavors passed. Side-by-side upgrade from `1117f57`, rollback
  and removal passed on both majors. A separate Windows ZIP extraction
  and offline Node 24 install passed all 74 tests and three iterations
  per precision on 250,000 rows.
- Root production and full npm audits found zero vulnerabilities. The strict
  Cargo audit retained exceptions for RUSTSEC-2024-0436 and RUSTSEC-2026-0173.
  The [isolated benchmark graph](benchmarking.md) still has five high and
  three critical npm findings. Keep its install scripts disabled.

### Native memory on the repair

All 18 installed controls and two checkout soaks passed without explicit
collection, worker replacement, additional delays or raised limits. The
table gives sampled peak and warm growth in MiB for the ordinary schedules.
The four separate `memory:alpha` checks passed. Large repeated Wasm
acceptance remains open.

| Control | Node 22 peak / growth | Node 24 peak / growth |
| --- | ---: | ---: |
| csv-float64 | 640.7 / -0.7 | 649.5 / -0.8 |
| csv-float32 | 428.4 / -1.1 | 436.4 / -0.7 |
| batch-float64 | 735.6 / 27.2 | 805.1 / -33.2 |
| batch-float32 | 506.7 / 17.6 | 543.0 / -103.9 |
| installed-soak | 428.9 / 4.2 | 435.7 / 4.1 |
| export-float32-c | 192.9 / 37.8 | 200.9 / 5.8 |
| export-float32-reverse | 198.2 / 41.9 | 211.1 / 2.6 |
| export-c | 215.4 / -0.5 | 235.8 / 23.7 |
| export-reverse | 212.6 / 0.0 | 224.7 / 90.2 |
| checkout-soak | 424.9 / 4.0 | 433.1 / 4.1 |

Including two additional processes per configuration, all 12 million-row
CSV processes completed ten iterations. Within each configuration the
statistics and correlation matrices agreed across processes. Every final
RSS was below its third reading. The highest peak was 649.5 MiB. Maximum
error consumed 13.83% of the Float32 budget and under 0.001% of Float64's.
The three Node 24 Float64 contiguous exports grew 23.7, 32.3 and 32.3 MiB
between batches 20 and 100. Each checked 55 million values. Retain the
earlier adverse observations. Passing these bounded schedules cannot
guarantee memory use on other workloads.

### Application measurements on the repair

Seconds from one ordinary run per configuration. Batch columns after total
are selected stage sums from 100 jobs on one worker. Float32 reduced batch
output from 1,413,255,680 to 706,627,840 bytes.

| Node | dtype | CSV | Batch total | Compute | Transpose copy | Export | Verify |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 22 | float64 | 2.57 | 9.72 | 3.39 | 0.00 | 0.39 | 0.39 |
| 22 | float32 | 2.58 | 8.59 | 2.84 | 0.97 | 0.20 | 0.42 |
| 24 | float64 | 2.16 | 10.41 | 3.35 | 0.00 | 0.39 | 0.45 |
| 24 | float32 | 2.18 | 9.64 | 2.83 | 0.95 | 0.19 | 0.82 |

**Operation timing inconclusive.** Three CPU samples (40%, 32%, 45%) missed
the local idle target of all below 40%. The lower load relative to the prior
campaign justified one diagnostic pair only. Node 22 used one thread and
NumPy 2.5.3 across eight cases, three warmups and 12 rounds at a 150 ms
target. The same installed artifact produced 6,720 and 8,264 ops/s on
Add100K, a 20.62% spread relative to the midpoint (limit 10%). The
Float64Array Add1M median absolute deviation reached 6.65% (limit 5%).
Timing stopped there. Keep all 22 rows in `logs/10-aa.json`. No accepted
workflow or peer speed comparison.

See `logs/command-index.csv`, `logs/locks.csv`, `staged.json`, `acceptance.json`
and `verified-after-timing.json` under the evidence directory. Source,
installations, examples, archive hashes and runtime identities matched
before and after the ordinary controls and the diagnostic pair.

## Working-tree review after 1117f57

The previous ZIP and its historical results below describe `1117f57`.
The subsequent fixes to typed input validation, batch deadlines and
cancellation, CSV parsing and installation checks prompted the
[successor qualification](#windows-qualification-6f8c108). The review used local engineering
builds with a null revision. No speed decision changed. Replaying the two
saved reports through the stricter comparator reproduced all 22 rows,
including four unstable measurements.

One Node 24 Float64 CSV control exceeded the 128 MiB growth limit. RSS after
yield fell to 285.0 MiB on iteration 3 and ended at 528.4 MiB. The peak was
773.3 MiB. Removing the split-line array alone still failed. The parser now
counts LF bytes in one input buffer and decodes individual rows. The matrix,
numerical operations, oracle, event-loop yields and sampling points stayed
the same. Across three fresh processes per dtype on each of Node 22 and 24,
all twelve million-row runs passed ten iterations with all 80 outputs checked
each time. The highest CSV peak was 648.4 MiB. Every final RSS was below
the corresponding third sample. Sampling and garbage collection still vary
between processes.

Local evidence is under `target/reassess-p41/`. Keep
`final-controls24/csv-float64.json` as the pre-fix failure. The new reports
are in `parser-controls22/`, `parser-controls24/` and `parser-*.json`.
The matching `review.json` summarizes all four fresh installs. Each ran 30
CSV and 44 batch tests without skips. All 18 ordinary native controls passed
across Node 22 and 24. The highest sampled peak was 805.4 MiB and the largest
warm growth was 90.8 MiB. The separately distributed example files are
essential to reproducing this change. An archive digest alone cannot
identify the parser.

## Windows qualification 1117f57

**P4.1 LOCAL HANDOFF READY, 2026-12-13.** P1.3 passes on this candidate.
Local Windows x64 only. The speed decision is INCONCLUSIVE. External use,
other platform qualification, large repeated Wasm workloads and production
release remain open. No upload, tag or publication.

### Source and artifacts

The detached build used `1117f5711d7dfe6d5fff4d05e5a2e3a8505311f6`
on `codex/p41-windows`, tree `a1804ba5308a41aa74e4c022b714c8e50eab0c9e`.
All 665 source paths matched review after line-ending normalization. The
worktree stayed clean through fixture regeneration, builds, tests and timing.
Fresh outputs used Rust 1.95.0, wasm-pack 0.13.1, Windows build 26300 and an
Intel Core Ultra 5 245KF. The isolated checkout had no inherited host tuning.
Native fingerprints had empty rustflags. Default target features included
SSE3 and cmpxchg16b. Confirm the target CPU floor before external distribution.

Evidence is in `target/p41-windows/freeze/`. See `logs/command-index.csv`,
`logs/locks.csv`, `acceptance.json`, `verified-after-timing.json` and
`logs/10-replay.log`. The retained pair and 14 files are under
`p41-qualification/consumers/pack/archives` beside the detached checkout.
The local ZIP contains those exact files and `local-preview.json`. Install
from an extracted copy following `examples/README.md`. Additional npm
dependencies need a populated cache or registry access.

| File | SHA-256 |
| --- | --- |
| `ndarx-0.1.0-alpha.1.tgz` | `86bc76884dfd6916d8683ef25dba6c2df676a87fbfe095859505ae519de06056` |
| `ndarx-win32-x64-msvc-0.1.0-alpha.1.tgz` | `8edc7c4be33fc136a7500dcf86a374d05299ee12c8795b70991f0e19f741edef` |
| `ndarx-win32-x64-1117f57.zip` | `af5c1fb8c6ffdd97b7a0c451e31fc99af334321e59125e9a27e1f87dd63ff036` |

### Validation

- npm 10.9.8 and 11.12.1 clean installs, seven platform entries, isolated
  fuzz lock, Rust format, Clippy, features, allocation and diagnostic checks
  passed. Core passed 827 tests with defaults and 824 without. NumPy 2.2.6
  regenerated the fixtures without source changes.
- Node 22.22.3 and 24.15.0 **each** passed 5,553 native tests and 5,449
  scalar Wasm tests with 104 native-only skips before building SIMD.
  Parity covered 791 direct and 336 randomized cases, eight ownership
  observations and five errors. Node 24 emitted DEP0190 for shell-based
  child process invocation. API, adapter, runtime, types, compatibility and
  documentation checks passed.
- One pair installed on both majors in independent native and root-only
  projects. All four ran 26 CSV and 39 batch tests without skips, plus
  CJS/ESM, numerical, view and strict declaration checks. Five checkout
  tests requiring installation ran here. Natural fallback selected relaxed
  SIMD. Paired forced fallback and isolated scalar, SIMD and relaxed SIMD
  passed. Separate projects exercised upgrade from the saved engineering
  pair, rollback and removal. Runtime, binding, JS closure, tarball and
  example identities were rechecked after qualification.
- Root production and full npm audits found zero vulnerabilities.
  cargo-audit 0.22.2 passed with the existing two exceptions. The isolated
  legacy benchmark graph still reported five high and three critical
  findings under numjs and its dependencies. Install scripts remained
  disabled. See [benchmark isolation](benchmarking.md). Three Windows
  symlink/FIFO cases skipped across comparison and diagnostic harnesses.

### Ordinary native memory

All 18 installed controls and the two checkout soaks passed. No explicit GC,
worker replacement, delays or raised limits. The separate `memory:alpha`
checks passed on both tiers and majors. They do not qualify P3b.

| Control | Node 22 peak / growth MiB | Node 24 peak / growth MiB |
| --- | ---: | ---: |
| csv-float64 | 700.1 / -0.6 | 773.2 / -0.7 |
| csv-float32 | 486.6 / -0.5 | 559.5 / -0.9 |
| batch-float64 | 745.3 / 26.8 | 805.3 / -33.7 |
| batch-float32 | 437.4 / 17.2 | 515.5 / -12.6 |
| installed-soak | 436.9 / 4.0 | 435.8 / 3.8 |
| export-float32-c | 200.1 / -25.3 | 210.2 / -1.1 |
| export-float32-reverse | 203.2 / 43.0 | 210.4 / -2.7 |
| export-c | 213.0 / 0.1 | 225.6 / 91.0 |
| export-reverse | 214.8 / -0.2 | 232.4 / 90.3 |
| checkout-soak | 427.9 / 4.1 | 435.5 / 4.1 |

The [earlier failure](#portable-engineering-rehearsal-and-export-failure)
is retained. Three fresh Node 24 Float64 contiguous processes on the same
installed binary measured 91.0, 85.3 and 90.9 MiB growth from batches 20
to 100. Each verified all 55 million values. The largest growth leaves
37 MiB below the 128 MiB limit. The observed RSS fluctuated. These bounded
results do not establish the cause of the earlier failure or a lifetime
guarantee for other workloads.

### Application costs

One ordinary schedule per configuration, in seconds. Batch import and
transpose copies are included in compute. Worker and controller stages can
overlap. Raw reports include individual job, iteration and transfer details.

| Node | Dtype | CSV 10 runs | Batch 100 jobs | Batch compute | Transpose copies | Export | Verification |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 22 | float64 | 3.57 | 10.42 | 3.63 | 0.00 | 0.39 | 0.41 |
| 22 | float32 | 3.56 | 10.13 | 3.17 | 1.11 | 0.19 | 0.49 |
| 24 | float64 | 2.67 | 11.17 | 3.58 | 0.00 | 0.39 | 0.49 |
| 24 | float32 | 2.85 | 10.26 | 3.00 | 1.05 | 0.18 | 0.87 |

Float32 halved batch output from 1,413,255,680 to 706,627,840 bytes.
Maximum CSV error consumed 13.83% of the Float32 budget and less than
0.001% of the Float64 budget. Keep verification separate from computation.

### Bounded operation timing

**INCONCLUSIVE.** Node 22, one thread, same adapted installed binary twice,
Python 3.14.3, NumPy 2.5.3, threadpoolctl 3.6.0 and scipy-openblas. Each
report includes 12 rounds at a 150 ms target after three warmups. CPU load
snapshots were 71% and 80%. Below are diagnostic medians in operations per
second, the larger within-run MAD percentage and the two medians' range as
a percentage of their midpoint. No speed ratio is accepted.

| Float64 case | ndarx runs 1 / 2 | MAD % | Range % | NumPy runs 1 / 2 | MAD % | Range % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| add 100K | 7625.3 / 6636.1 | 6.56 | 13.87 | 43694.6 / 45353.4 | 3.65 | 3.73 |
| add 1M | 759.9 / 665.3 | 2.99 | 13.27 | 461.8 / 451.2 | 3.05 | 2.33 |
| sum 100K | 67228.0 / 55656.3 | 4.49 | 18.83 | 48786.0 / 48023.3 | 2.74 | 1.58 |
| sum 1M | 4845.3 / 4582.5 | 3.03 | 5.58 | 3619.4 / 3553.2 | 9.09 | 1.85 |
| sum 10M | 146.1 / 123.0 | 4.18 | 17.20 | 118.1 / 139.5 | 6.68 | 16.59 |
| concatenate 2x100K | 2807.3 / 2705.3 | 1.75 | 3.70 | 2265.9 / 2343.2 | 2.34 | 3.35 |
| matmul 256 | 1491.5 / 1497.8 | 2.20 | 0.42 | 1646.8 / 1785.2 | 2.81 | 8.07 |
| matmul 512 | 216.6 / 212.2 | 2.07 | 2.04 | 186.5 / 199.9 | 3.77 | 6.94 |

The frozen offline comparator expected the historical NumPy pin and exited
2 before interpretation. A separate development-checkout fix selects the
pin from the known manifest hash. The same two unmodified reports then
validated, with exit 2 for instability. Both outcomes are retained. No
timing retry or workflow timing followed. The 5% MAD and 10% range criteria
failed even for identical bytes. Apparent differences between those runs
cannot establish a product regression. No protected or hosted claim follows.

## P4.1 preparation 2026-12-13

**PARTIAL.** Reviewed the Windows inputs against base `5d1616b`, including
the new accumulation and Float32 modules, wrapper accounting, Windows module
lifetime, worker clients and controls, numerical fixtures, manifests, safety
workflows, implementation guides and plan history. Exclude ignored binaries,
distributions and the development checkout's host-specific Cargo flags.
Watch `plan-history.md` in Rust provenance and keep all four regenerated
fixtures LF-stable on Windows. Qualification requires the clean revision and
[ordered matrix](alpha-candidate-preparation.md#52-ordered-verification-matrix).

Engineering checks in `target/p41-windows/` cover format, platform, API,
runtime, adapter, public and harness types, compatibility validation,
inventory and drift. Production and full npm audits returned zero findings.
The strict cargo-audit check passed with the two existing exceptions.
The separate NumPy 2.5.3 environment passed untimed current-profile
preflight on Python 3.14.3 with threadpoolctl 3.6.0 and scipy-openblas.
Keep NumPy 2.2.6 for fixture generation.

Node 22.22.3 on Windows x64 passed local package layout, native and scalar
Wasm smokes and a separate pack rehearsal. The earlier December 13 pair
was reinstalled to test loaded-file receipts and all nine ordinary controls
on Node 22. All passed. The largest sampled peak was 835.4 MiB and largest
warm growth 69.8 MiB. Float32 batch still took longer (32.2 vs 24.1 seconds
in this single rehearsal). These runs exercise the tooling on existing
builds with no clean identity. They cannot qualify a successor, close
the Float32 cost investigation or establish speed. Retain the exact
candidate results outside its checkout.

### Batch verification cost

The preparation run exposed avoidable number formatting on every successful
comparison. A Node 22.22.3 diagnostic used the same earlier installed native
files, request sequence and worker, timing the controller's verification of
176,655,360 full values and 1,600 summary values. Each run passed the original
limits. See `target/p41-windows/{eager,lazy}-float{32,64}.json`.

| Message formatting | Dtype | Verification seconds | Whole schedule seconds |
| --- | --- | ---: | ---: |
| Every check | Float32 | 23.64 | 30.19 |
| Failure only | Float32 | 0.46 | 9.59 |
| Failure only | Float64 | 0.45 | 10.08 |
| Every check | Float64 | 14.79 | 23.40 |

One observation per configuration isolates a harness cost common to both
precisions. These values do not rank kernel performance. Controller work
can overlap worker execution. The successor keeps the same checks, schedule,
deadline, RSS and growth bounds. It constructs error text only on failure,
reports generation, submission and verification separately, and breaks out
worker import and transpose copies inside compute. Requalify that exact
example closure with its packages before handoff.

### Portable engineering rehearsal and export failure

**P1.3 REOPENED for qualification.** The isolated worktree had no inherited
Cargo tuning and the native core/addon fingerprints recorded no rustflags.
The default MSVC target includes SSE3 and cmpxchg16b on this toolchain.
The build was staged, with null revision. It cannot establish a supported
hardware floor on another machine. Native/scalar parity passed 791 direct
and 336 randomized NumPy cases, eight ownership checks and five errors.

The local pair under `p41-windows/engineering-b/pack/archives` in the
managed worktree area was exercised on Windows x64 with Node 22.22.3 and
24.15.0. See `target/p41-windows/engineering-results2.json` and
`engineering-installs-b/` for the pair and example hashes and raw observations.
Each native and root-only install passed 26 CSV and 39 batch tests without
skips. Natural fallback selected relaxed SIMD. Disposable forced-fallback,
three-flavor numerical, upgrade, rollback and removal checks passed.
Both majors passed both CSV and persistent batch precisions and the original
installed and checkout soaks. The two batch schedules took 10.18/9.01 seconds
on Node 22 and 11.14/10.51 on Node 24 (Float64/Float32). Verification stayed
under one second each. No calibrated performance comparison was made.

Node 24's contiguous Float64 export failed the unchanged batch 20–100
growth limit of 128 MiB. The original validator discarded its samples on
failure. Preserve `ordinary24/export-c.stderr` and the exit record. The
remaining reverse and checkout controls were run independently. A diagnostic
with sender and receiver counters observed 121.6 MiB growth with the original
verifier and 32.2 MiB with deferred formatting. This does not establish
that eager formatting alone caused the failure or that a leak was fixed.

The updated test-only receiver compares all 55 million values with the same
strict semantics, formats only errors and retains failed samples. One fresh
set across all eight combinations in `target/p41-windows/exports-deferred/`
passed (maximum growth 43.1 MiB, Node 24 Float64 contiguous 32.1 MiB).
The run used the same installed binaries, counts, ownership, transfer, yield
and GC protocol. No forced GC, extra delay or budget change. Require a fresh
clean-source pass before accepting this family or running the speed campaign.

**Historical outcome (2026-10-15): native acceptance, variance/std copy reduction
and owner-lifetime diagnosis DONE locally; axis borrowing deferred and Wasm
ordinary lifetime OPEN.** The latest
[ordinary-build confirmation](#native-owner-lifetime-diagnosis) passes six
installed native stress runs at 694.7–771.4 MiB and six native soaks at
427.0–490.7 MiB, with under 4.3 MiB warm growth. The diagnostics associate RSS
variation with pending native finalization; the attempted weak-cache repair
did not help and was reverted. The accepted copying axis owner remains.
The last measured Wasm stress still failed the unchanged 1 GiB stop on both
Node majors. Earlier packets and adverse results below remain separate evidence.

## Outcome and order

1. Review the pending compatibility-freshness repair and preserve its original
   A4 failure record. Keep `npm run compat:check` in the cheap pre-freeze gate.
2. In a project outside this checkout, install one named root tarball and the
   matching Windows x64 native tarball with optional dependencies omitted.
   Repeat with only the root tarball to exercise packaged Node Wasm. Record
   archive hashes, Node/npm versions, installation steps and `showRuntime()`.
3. Use [`examples/preview-consumer/`](../examples/preview-consumer/) as an
   independent application: generate a bounded CSV, parse eight channels,
   calculate a standardized 8×8 correlation matrix, and compare every mean,
   standard deviation and matrix cell with its plain-JavaScript oracle. The
   baseline input is 250,000 rows with three iterations; the main stress case
   is 1,000,000 rows with ten iterations. Run the latter both normally and
   with `--expose-gc`, keeping those observations separate. Test ESM, CommonJS
   and strict TypeScript from the installed package on Node 22 and 24, native
   and root-only natural Wasm fallback. Keep the CSV and consumer outside the repository; no checkout
   or `ndarx/experimental` import is allowed inside the consumer.
4. Report import/setup friction, wrong results, tier selection, parse/load/
   numerical times, sampled RSS and the main-thread heartbeat separately. Numeric acceptance is
   `maximumError < 1e-6` for this finite generated input, without crashes or
   workarounds. Times and RSS are descriptive, not a NumPy/peer claim or a
   hard performance floor; sampled RSS is not peak memory. Fix an actual
   supported-path defect before adding more APIs or benchmarking machinery.
5. Record the result and decision here. This historical self-run
   established preview usability only. The current A5 gate requires the
   separate, exact-bundle application and blind evaluation.

Do not dispatch another paid A4 rehearsal merely to close this packet. A
future cross-platform candidate still needs a clean exact-SHA A3, an authorized
hosted A4, and the distinct external gates in the alpha checklist. Avoid
duplicating push-triggered CI and release-rehearsal CI when planning that run.

## Reproduction from local tarballs

Use a fresh temporary directory, copy the files from
`examples/preview-consumer/`, and install the exact source-specific root and
Windows platform archives. `--omit=optional` avoids requesting unpublished
other-platform packages; this is explicit native installation, not a test of
natural root-only registry selection. The Wasm consumer installs only root.
Then, in each installed consumer:

```powershell
node generate-csv.mjs telemetry.csv 250000
node --expose-gc run-worker.mjs telemetry.csv 3 native > baseline.json
node generate-csv.mjs telemetry-1m.csv 1000000
node run-worker.mjs telemetry-1m.csv 10 native > stress-normal.json
node --expose-gc run-worker.mjs telemetry-1m.csv 10 native > stress-gc-diagnostic.json
node run-worker.mjs telemetry-1m.csv 10 native --trace-memory > trace.json 2> trace-failure.json
node --test analyze.test.mjs
node <path-to-typescript-cli> --strict --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext typecheck.mts
```

The analyzer deliberately records both CSV parsing and numerical work. It
does not claim that synthetic telemetry is a real customer's dataset. A
user-supplied workload should replace it when one becomes available.
Use `wasm` in the root-only installation. The
[consumer README](../examples/preview-consumer/README.md) specifies input limits,
installation, worker behavior, report fields and the writable-cache fallback.

## Baseline application result

**2026-10-11: application exercise DONE; allocation-lifetime fix OPEN.**
Do not mark product readiness complete from the arithmetic pass alone.

Four fresh projects outside the checkout installed the previously retained
**local** `5d1616bc035dfc9f47e62094cb157bf16747aa08` packages. No build or checkout
import was used in a consumer. These are the September 27 local self-canary
archives, not an A4 bundle. The pending checker/docs changes and this new example
are not part of those packaged bytes.

| Archive | SHA-256 |
| --- | --- |
| `ndarx-0.1.0-alpha.1.tgz` | `d2a3eda33921a0200e1005efb69e46add0f70c28385657eff85caf4c47275a27` |
| `ndarx-win32-x64-msvc-0.1.0-alpha.1.tgz` | `4991db4b84f58e3254872989a128e6272ebc54dbc548e0cb36e204db6a11f86d` |

Installations used Node `22.22.3` / npm `10.9.8` and Node `24.15.0` / npm
`11.12.1`. All four passed CommonJS loading/axis-mean checks, actual ESM analysis,
and strict NodeNext declaration checking with TypeScript `5.9.3`. Native projects
explicitly installed both archives; Wasm projects installed only root with
optional packages omitted and selected `relaxed-simd` naturally. This does not
test a public registry install, every Wasm flavor, or other OS/architectures.

The 1M-row CSV is 154,715,911 bytes (8M numerical values), SHA-256
`2113857c329ae4cd5cbad2781284f02d344ecf7c7d11af4b4bf121985adf638e`.
The 250K-row CSV is 38,596,530 bytes, SHA-256
`65d0b4c62fca3524e5bc5319c5cc297355a334a4d93d9c7222b8af443ba9f42b`.
The baseline's final recorded pass contains 92 successful numerical iterations: four
environments times (three baseline + ten normal stress + ten forced-GC stress).
Each validates all 80 outputs. Worst absolute error was `5.77e-14`, well below
`1e-6`; no crash or unsupported API was encountered. The oracle itself is tested
against analytic means/scales/correlations. Twelve example tests cover malformed
input, constant channels, overwrite refusal, argument validation and worker errors.

### The important finding: ordinary memory growth

All values below are MiB of process RSS sampled during the million-row runs.
The heartbeat samples and per-iteration samples are separate observations, not
true peaks; either may miss a transient or exceed the other's maximum.

| Environment | Maximum heartbeat RSS, normal | Maximum heartbeat RSS, forced GC | Post-iteration RSS, first → tenth, normal |
| --- | ---: | ---: | ---: |
| Node 22 native | 2,844 | 499 | 613 → 2,811 |
| Node 24 native | 2,888 | 587 | 693 → 2,891 |
| Node 22 Wasm | 1,542 | 566 | 565 → 1,541 |
| Node 24 Wasm | 1,322 | 652 | 651 → 1,322 |

With explicit collection, post-iteration RSS stayed approximately flat after
the first run (native 199/284 MiB; Wasm 566/652 MiB). After worker exit, RSS was
about 42–43 MiB on Node 22 and 213–216 MiB on Node 24. The remaining Node 24
resident memory was not localized; do not call it a leak or claim full return
to baseline. The main-thread 20 ms timer kept running, with maximum additional
delay below 16 ms in these final stress runs. That is a local observation, not
a service latency guarantee or proof that synchronous calls are nonblocking.

Source inspection found Rust-owned buffers in `src/lib.rs` / core `SharedBuffer`
without ndarx-side V8 external-memory accounting. The forced-GC comparison
points to delayed collection of native storage rather than a permanent leak,
but does not establish the cause of every retained allocation. Node's reported
`external` statistic does not expose manual N-API pressure adjustments, so it
cannot be used to prove that these charges are absent or correct.
The existing `benchmarks/memory-check.mjs` explicitly requests GC, so
its passing post-GC contract cannot establish natural-collection behavior.
Wasm retention needs separate analysis because linear-memory capacity and
wrapper finalization have different lifetimes. The baseline predates the partial
native fix below.

Other useful observations, without a competitive speed claim:

- CSV parsing took roughly 1.0–1.65 seconds; the independent oracle took
  about 105 ms. Keep these separate from ndarx work.
- Warm normal numerical iterations had medians of roughly 224/222 ms on
  Node 22/24 native and 129/119 ms on Wasm. This was a sequential, noisy-host
  application exercise, not randomized backend or NumPy benchmarking.
- Native standardization took about 106–110 ms per warm iteration; axis mean
  and std together about 74–80 ms, versus roughly 6 ms for the final matmul.
  After fixing memory, profile broadcast/allocation and reduction paths in
  this same workload before revisiting large square-matrix microbenchmarks.
- The only install failure was an unwritable default npm cache in the
  restricted environment. A writable cache plus offline cached dependencies
  resolved it; this was not an addon-load failure.

Local raw receipts are in ignored `target/preview-consumer-20261011-evidence/`:
the `*-final.json` reports are the final example revision, with CJS diagnostics,
dependency trees, input hashes and a receipt manifest. Earlier exploratory JSON
files in that directory are not additional acceptance runs. Temporary consumers
and CSVs stay outside the checkout. Do not commit machine-private paths or data.

## Native-accounting follow-up: partial improvement, full acceptance failed

**2026-10-11: pressure-accounting repair DONE locally; ordinary lifetime milestone
OPEN.** No numerical kernel, public API or pool limit was changed, and no forced
collection was added.

- `src/external_memory.rs` now registers the actual native backing capacity with
  V8 when a Rust result becomes a JS wrapper, counts shared views once per
  environment, and removes the charge at the last wrapper's finalization.
  `src/lib.rs` routes every array-valued return through this boundary. Core
  capacity tests include an empty view retaining a reserved allocation.
- New native regressions cover parent/view/copy/export ownership, recoverable
  errors, three pairs of concurrent workers with natural/forced teardown, and
  24 ordinary allocation batches without exposed GC. The exact same small loop
  fails against the baseline package above at 768 MiB; a final-source Node 22
  run observed a maximum of 198.4 MiB and ended at 86.7 MiB. This is a bounded
  memory improvement, not a speed result or a general RSS guarantee.
- The example now stops its own worker at 1 GiB sampled process RSS. All
  **twelve** installed no-GC million-row attempts with the first accounting-fix
  archives hit that guard: three fresh processes on each of Node 22/24 native
  and root-only natural Wasm. None completed the required ten-iteration
  acceptance report. Thirteen example tests and strict declaration checks
  passed in all four installed environments; that does not override the stress
  failure.

The first-fix packet is explicitly **dirty-source local evidence**, based on
`5d1616b`, with a null clean build identity. It is not A3/A4 or a candidate bundle:

| Archive | SHA-256 |
| --- | --- |
| Root | `4c4d78d5f3990e587fb0252c48a6940a607add3c62bd0e8cf4faa5d507669d0a` |
| Windows x64 | `85151f43bfa4bf9183de68ff19c2719e87f26ad33dc114b035793ec11e59ddf6` |

Its native binary is
`57be5e92c3d553fbbd4d7750273519735f77eaf4af3e373ac905ca28f273bc3a`.
The packet's manifest and `*-failed.json` receipts are in ignored
`target/preview-memory-20261011/`; do not overwrite them with a later build or
describe the failure files as successful numerical reports. A later final
rebuild has different binary bytes; final source regression checks and packed
smokes are separate from those twelve exact-archive failures.

For that first-fix source, local regression validation passed on Node 22.22.3 and 24.15.0: 4,043
native assertions per major; 3,948 Wasm assertions with 95 expected native-only
skips per major; fresh native and Wasm package smokes, including each shipped
Wasm flavor; and the unchanged explicit-GC memory contract on both backends.
Core Rust tests passed 803 assertions, the native pressure ledger passed three,
and format/Clippy, public API/declarations, adapter capabilities, documentation
claims and compatibility freshness passed. The static inventory at that point was 1,962
definitions across 76 files; this is not the expanded runtime assertion count.
One initial Wasm run failed only during temporary Git-fixture cleanup on Windows;
bounded deletion retries fixed that harness issue, and its identity assertions
and full Wasm suite passed again. No hosted validation or publication ran.

Follow-up isolation narrowed the next investigation without establishing a
complete cause:

- Native instrumentation confirmed real backing charges and observed releases
  after explicit diagnostic collection. A tiny extra result could reproduce
  the full composition's delayed collection, so matrix multiplication alone is
  not established as the leak. Ignoring small pressure updates did not meet the
  budget and was reverted. No batching, dummy buffers or forced-GC workaround
  remains in the production code.
- The corresponding synthetic million-row calculation through the raw native
  binding completed ten iterations near 367–369 MiB, with and without the
  normal loader present and with direct or reflective dispatch. The supported
  facade composition still hit 1 GiB. This points the next investigation at
  facade ownership/collection timing, not a demonstrated numerical-kernel leak.
  Weakening the reverse facade-cache value did not solve it and was reverted;
  no speculative facade change remains. These probes are not the CSV acceptance
  workload or complete numerical-oracle runs.
- A Node 22 Wasm diagnostic with 250K rows observed 90 wrapper registrations,
  45 finalizations before explicit collection, then all 90 after it. Its linear
  memory remained at 337.9 MiB, and the next calculation reused that capacity.
  Both delayed wrapper finalization and retained/reusable linear-memory
  high-water therefore matter; unchanged RSS alone is not proof of a leak.
  This instrumented diagnostic is not the unchanged million-row acceptance
  workload and does not establish a Node 24 result.

## Facade follow-up: native acceptance passed, Wasm remains open

The next matched diagnostic isolated the native retention to the supported
facade's metadata ownership. Raw binding calls remained bounded, while the same
composition through the facade retained previous batches. Incremental-GC
retaining-path diagnostics identified write-barrier retention; disabling
incremental marking for diagnosis avoided it, but no V8 flag is part of the fix.
Removing the separate raw-array metadata WeakMap also avoided it under normal
Node settings. `js/stable-api.ts` now stores immutable metadata alongside the
backend array in the facade's existing private state. Identity and receiver
branding remain intact, and trusted raw arrays without a facade read fresh
metadata. No public disposal, dummy allocation, numerical-kernel change or
forced collection was introduced.

The new composed native regression uses ten 1M-by-8 iterations with analytically
known means, scales and correlations. It passes with this source and fails its
768 MiB guard when the removed metadata cache alone is restored in a diagnostic
load. The independent CSV application remains unchanged.

Fresh outside-checkout installs from the following **dirty-source local**
archives (base `5d1616b`, null clean build identity) produced these results:

| Environment | Ten-iteration attempts completed | Maximum sampled RSS across attempts | Iteration 3-to-10 growth |
| --- | ---: | ---: | ---: |
| Node 22 native | 3/3 | 733.4–741.3 MiB | −0.7 to −0.6 MiB |
| Node 24 native | 3/3 | 818.4–986.4 MiB | −183.9 to −0.6 MiB |
| Node 22 Wasm | 0/3 | Stopped at 1 GiB guard | No accepted report |
| Node 24 Wasm | 0/3 | Stopped at 1 GiB guard | No accepted report |

All 60 completed native iterations checked all 80 outputs with maximum absolute
error `5.76e-14` (rounded upward). Final post-yield RSS was 442.0–442.4 MiB on
Node 22 and 526.4–527.0 MiB on Node 24. One Node 24 attempt reached 986.4 MiB:
the acceptance passed, but headroom is limited and sampled RSS is not a hard
peak guarantee. Numerical time averaged 227–232 ms per iteration; this is a
noisy-host descriptive observation, not a speed comparison or improvement claim.

| Artifact | SHA-256 |
| --- | --- |
| Root archive | `9e225952f80108d6ade9227dfc2cd535177238675a3d262538c2ada088e3544e` |
| Windows x64 archive | `6aaa5df23891824ffe958860d4d0576bea8b2384d7ee23802f375579799c376c` |
| Native binary | `1e10a6b7683688ac575db9905bae2b3ed82cc871f3e7ee014976dcdcaaae93a1` |

The manifest, six successful native reports, six `*-failed.json` Wasm receipts,
and diagnostic logs are retained locally in ignored
`target/preview-lifetime-20261011/`. The earlier first-fix packet was not replaced.
Each installed environment also passed the thirteen example tests and strict
TypeScript consumer check. This is not a clean-SHA A3, hosted A4, publication or
independent-user result.

Second-fix regression validation passed on both Node majors: **4,044 native
assertions per major; 3,948 Wasm assertions plus 96 expected native-only skips
per major**. Fresh local native/Wasm package smokes (including shipped Wasm
flavors), the explicit-GC memory contract on all four combinations, 803 core
Rust tests, format/Clippy, API/adapter/public-type checks, documentation claims
and compatibility freshness passed. Static inventory: 1,963 definitions in
76 files, not the expanded runtime count. The first Rust attempt was blocked by
sandbox Git ownership access; the unchanged full suite passed with normal local
access. No hosted run or publication was performed.

Wasm is a distinct remaining issue. In the million-row synthetic composition,
ordinary finalization did reclaim completed wrapper batches, but retained linear
memory grew between collections until the guard stopped the run. A separate
250K-row diagnostic observed 90 wrappers registered and 54/72 finalized naturally
on Node 22/24; after explicit diagnostic collection all 90 finalized. Linear
memory stayed at 276.7/399.2 MiB and the next job reused it without growing.
These smaller, instrumented/forced-GC probes are not acceptance passes. They
distinguish delayed finalization and reusable allocator capacity from a proven
permanent leak; they do not make unbounded ordinary growth acceptable.

## Next implementation packet: predictable memory for real jobs

**Planning audit, 2026-10-11:** the code, six native receipts, six Wasm failures,
suite logs and archive hashes above were rechecked. Native acceptance remains
DONE for that exact workload; Wasm acceptance and the combined milestone remain
OPEN. This audit did not rerun the stress matrix or establish a new speed result.
Documentation claims, compatibility freshness, runtime-contract validation and
`git diff --check` passed after this documentation-only update; the runtime suite
results above are from the preceding implementation, not a new execution.

The earlier instruction to fix Wasm before *any* other product work was too
open-ended. This packet has two related outcomes: a bounded Wasm diagnosis
and decision, and stronger Windows-native repeated-job reliability. Wasm still
blocks a claim that both backends meet the memory target; it need not block
disjoint native development indefinitely. No fallback behavior, public API,
or release requirement was waived by that scheduling change.

| Step | Status and deliverable | Owning files |
| --- | --- | --- |
| MEM0: preserve the verified baseline | DONE for this audit: exact local archives and failures retained; native accounting/facade/composition checks remain the baseline | This packet; `src/external_memory.rs`; `js/stable-api.ts`; `tests/spec/native-memory.test.ts`; `tests/support/native-memory-child.mjs` |
| MEM1: attribute memory, not just RSS | DONE locally: bounded phase/finalizer/linear-memory traces, raw-versus-facade and forced-GC controls; native parse and later numerical high-water separated | `examples/preview-consumer/{analyze,memory-trace,run-worker}.mjs`, `analyze.test.mjs`; generated Wasm glue inspected, not edited |
| MEM2: bounded Wasm repair or explicit hold | DONE as a decision only: shared-core temporary-copy removal did not fix Wasm; storage/lifetime design hold recorded below. Wasm acceptance remains OPEN | `crates/core/src/ufunc.rs`; future ownership design in `crates/wasm/src/lib.rs` and `js/loader.ts`, with generated-boundary changes owned by the build/source |
| MEM3: native headroom and long-lived-worker soak | DONE locally: six fresh installed CSV runs and six separate 100-batch worker soaks pass; avoidable row-broadcast copies removed | `crates/core/src/ufunc.rs`; `tests/support/native-memory-{child,soak}.mjs`; `tests/spec/native-memory.test.ts`; preview consumer |
| MEM4: validate the final source and archives | DONE locally: rebuilt runtime, exact installed archive results, both Node majors' full suites/package/memory checks and final contracts; no A3/A4 or publication claim | Existing validation/package commands in `docs/development.md`; this packet; `plan.md`; `ROADMAP.md` |

The MEM labels identify this local packet, not the roadmap's release milestones.
The specifications below remain the reproduction and preservation contract;
the dated implementation section records what actually ran.

### MEM1: one discriminating diagnostic pass

1. Add an **opt-in, bounded diagnostic trace**, off by default, to the existing
   consumer. Record parse/load boundaries, each numerical stage, and post-yield
   memory. Return only numeric counters and phase names; never retain arrays,
   closures over arrays, or raw CSV strings in the report. Test that default
   output/workload behavior is unchanged. The extra observations can alter GC
   timing, so instrumented runs are diagnosis, not acceptance or speed evidence.
2. For Wasm, count wrapper creation and actual finalizer callbacks and observe
   linear-memory capacity. If needed, add test-only unique-backing live/capacity
   counters; views must not count the same allocation repeatedly. Keep probes
   out of the shipped supported API. Read generated `wasm-dist/*.js` to trace
   ownership, but fix its generator/build/source owner rather than hand-editing it.
3. Use paired 250K-row and bounded 1M-row compositions on Node 22/24. A private
   raw-binding comparison can distinguish facade retention from backend lifetime;
   it cannot replace the supported-root consumer. Keep ordinary runs separate
   from explicit-GC diagnostic controls. Stop any probe at its existing budget.
4. Write down which case the evidence supports: wrappers remain reachable;
   unreachable wrappers finalize late; released backing is not reused; or freed
   storage is reused while the Wasm high-water stays resident. Do not infer a
   permanent leak from RSS alone, or a repair from forced collection.

The native Node 24 outlier deserves the same trace: it reached 986.4 MiB,
leaving only **37.6 MiB** below the application stop. Its fourth iteration
already recorded 954.3 MiB while numerical arrays were live. Therefore the
existing evidence does **not** justify blaming CSV parsing alone. A streaming
parser may help the application, but would not by itself prove a library
lifetime fix. The 1 GiB per-array guard in `PRODUCT.md` and this example's 1 GiB
whole-process stop are different constraints.

### MEM2: fix-or-hold decision, not an unlimited investigation

After that diagnostic pass, try at most **two distinct, evidence-backed repair
approaches**. Each must preserve live parent/view ownership, independent copies
and exports, unforgeable facade receivers, worker teardown, native behavior and
the existing per-pool limits (79.96875 MiB total retained capacity, including a
32 MiB surplus allowance). Keep N-API calls on their owning JS environment; Wasm
must continue to work without a native addon. No dummy buffers, global forced
GC, special Node flags, raised memory limits or new public manual-free API.

- **Narrow fix works:** add a regression for its demonstrated cause, then run
  the unchanged installed Wasm acceptance below. Mark Wasm DONE only on that pass.
- **A storage/lifetime redesign is needed, or both approaches fail:** stop
  speculative changes and record the causal evidence, remaining uncertainty,
  proposed design, compatibility impact and decision needed. Leave Wasm OPEN.
  Continue MEM3 and native-only engineering; do not silently remove the fallback
  from the product contract or advertise the combined preview as ready.

Until Wasm is accepted, use the consumer's existing `native` expected-tier
argument for native heavy-job experiments. A fallback must not be mistaken for
a validated native run. Worker termination is application containment, not a
claim that Wasm's ordinary allocation lifetime is fixed. Any native-only public
preview, fallback-policy change or publication needs an explicit later decision.

### MEM3: establish margin and repeated-job behavior

Keep the original ten-iteration CSV acceptance unchanged. The existing
native memory child now has a **separate manual soak mode**, `npm run memory:soak:native`:
100 batches in one long-lived worker, mixing 1,024, 250,000 and 1,000,000
rows with eight channels in a fixed repeatable schedule. Make batches 20 and
100 both million-row jobs, and test that the schedule obeys this rule. Use
deterministic data with independent analytic
means/scales/correlations; check all 80 outputs after every batch. Yield as in
the current composition, with no exposed GC. Do not restart the worker between
batches or hold numerical outputs in the report.

Run three fresh processes per Node major. Sample process RSS from the parent
at 20 ms, stop at 1 GiB or five minutes, and require less than 128 MiB growth
from batch 20 to 100, measured at the same post-yield phase. Do not compare
different shapes or let a smaller final batch hide retained storage. Preserve
existing view/copy/error and concurrent-worker
regressions. Keep this longer soak separate from the default fast suite; use
short focused tests for its control/argument/failure paths. This supplements
the native DONE result; it does not retroactively redefine the old acceptance.

If attribution identifies an avoidable live buffer or a broken release path,
repair that owner and compare the same workload. Seek more headroom, but do
not promise an RSS ceiling for arbitrary hosts or introduce a new tighter
release threshold from these few local samples alone.

### MEM4: final validation and decision

For each changed runtime candidate, build and pack fresh, distinctly identified
local bytes. Preserve the original million-row CSV/hash, all ten iterations,
all 80 oracle checks, no forced GC, three fresh processes per Node major,
sampled RSS below 1 GiB and iteration-three-to-ten growth below 128 MiB. Never
substitute the smaller probe or the new soak for this acceptance. Stop repeated
runs of a failing candidate once the failure is established; retain it and
diagnose before another full matrix. Native/Wasm outcomes stay separate.

After the candidate is settled, run the existing full Node 22/24 native/Wasm
suites, appropriate Rust tests/Clippy, package smokes, post-GC memory contract,
public API/adapter/declaration checks, and `compat:check` after regenerating
the inventory for added tests. Run identity-writing jobs sequentially. Retain
the exact archive identities, failures and before/after results here; do not
start paid A4, commit, push or publish as a side effect of this packet.

Mark MEM1/MEM2 DONE only when attribution and the Wasm fix/hold decision are
recorded; record a hold explicitly as a decision, never as a repaired runtime.
Mark MEM3 DONE only when the native soak passes and high-water findings have an
evidence-backed disposition; otherwise leave it OPEN with its concrete blocker.
MEM4 requires final changed-source checks and exact-archive results. A Wasm hold
does **not** complete Wasm acceptance, the combined memory milestone or the alpha
release gates. Do not mark the whole packet DONE with native work still open.

## Memory-reliability implementation, 2026-10-11

### Attribution and bounded Wasm disposition

`memory-trace.mjs` temporarily instruments the generated NdArray finalization
registry and Wasm instance creation during import. Constructors are restored
immediately afterward; only weak memory references, numeric counters and at
most 128 phase records remain. Tracing is opt-in, off by default, outside the
shipped API, and not acceptance or timing evidence. The bounded worker preserves
partial phase records on stderr after a failed run; it never prints them as a
successful numerical result. An initial facade-finalizer probe altered native
collection behavior and was removed. Its exploratory receipts are not regressions.

The final diagnostic pass used both Node majors, 250K/1M rows, ordinary and
explicit-GC controls, and the previous exact archives:

- Native CSV parsing left roughly 211–246 MiB of used JS heap. By the first
  mean calculation, used heap fell to about 8 MiB. Later transpose/correlation
  phases still reached roughly 695/772 MiB RSS with only 6–8 MiB used JS heap.
  Thus parsing is not the sole owner of the later high-water. These observations
  do not attribute every resident byte to a specific allocator.
- Both ordinary 1M Wasm traces stopped during iteration four with roughly
  734–795 MiB of linear memory and only about 6 MiB used JS heap. They had
  created 31 NdArray wrappers but finalized only 9/10. Smaller ordinary jobs
  completed while still having outstanding wrappers. With diagnostic GC, all
  90 wrappers finalized and linear capacity stayed at about 367 MiB; earlier
  probes showed released capacity being reused by another job.
- Separate synthetic raw-Wasm and supported-facade controls both failed the
  1M guard on both Node majors. The remaining problem is not isolated to the
  facade metadata cache. This supports delayed generated-wrapper finalization
  plus retained/reusable linear-memory high-water, not a proven permanent leak.

**MEM2 decision: Wasm design hold.** One justified shared-core change reduced
temporary allocation, but its new installed Wasm archives still failed the
unchanged 1 GiB ordinary-run guard on Node 22 and 24. Stop further repetitions
of that failing candidate and speculative cache/GC changes. A second approach
is a maximum budget, not a requirement to try an unsupported hypothesis.

The follow-up is a storage/ownership design, not another GC flag: evaluate
whether actual backing storage can be made visible to the host collector, or
whether an internal ownership scope can safely release known-dead intermediates
without changing public parent/view/export lifetimes. The raw Wasm ownership
boundary is `crates/wasm/src/lib.rs`; loader integration belongs in `js/loader.ts`;
generated glue must be changed through its source/build owner. Resolve aliases,
exception cleanup, experimental interoperation and worker teardown before a
prototype is accepted. Do not add dummy pressure buffers, global GC, a native
dependency, public manual disposal, or a raised application budget. A viable
prototype must pass the existing lifetime/API contracts and then the original
installed 1M-by-8, ten-iteration, no-GC matrix, three fresh processes per Node
major. Until then, Wasm acceptance and combined memory readiness remain OPEN.

### One-owner allocation improvement and native results

`try_binary_broadcast_row` in `crates/core/src/ufunc.rs` previously copied both
inputs into snapshots, calculated a typed output, then copied that full output
again into byte storage. It now borrows ordered input guards, including
same-backing aliases, and writes directly into the existing pooled output
buffer with the existing scalar/SIMD helpers. Dtypes, accepted layouts, error
behavior, thread thresholds and the 32 MiB surplus/79.96875 MiB total per-pool
retention policy are unchanged.

For a 1M-by-8 Float64 row operation, this removes the 64,000,000-byte matrix
snapshot and a second output-sized temporary: about 122 MiB of avoidable
temporary allocation, plus the small row-vector snapshot. Standardization
invokes this path twice. The new regression failed on the old owner with two
snapshots and now observes zero. It covers all five binary operations, shared
backing and nonzero offsets, width-seven tails, Float32/Float64, independent
outputs, unchanged inputs and NaN/infinity/signed-zero cases. This is a concrete
allocation reduction, not a universal throughput claim.

The original CSV, its hash, all ten iterations, all 80 oracle outputs and the
no-GC acceptance policy were preserved in fresh outside-checkout installs:

| Environment | CSV attempts completed | Maximum sampled RSS range | Warm iteration 3-to-10 growth |
| --- | ---: | ---: | ---: |
| Node 22 native | 3/3 | 697.3–697.8 MiB | Negative, about −62 MiB |
| Node 24 native | 3/3 | 771.5–771.9 MiB | Negative, about −62 MiB |
| Node 22 Wasm | 0/1 | Stopped at 1 GiB guard | No accepted report |
| Node 24 Wasm | 0/1 | Stopped at 1 GiB guard | No accepted report |

All 4,800 native output checks passed with maximum error below `1e-6`. The
smallest observed margin increased from the prior packet's 37.6 MiB to about
252 MiB. Sampling can miss peaks; these six observations are not an all-host
memory ceiling or a production-service guarantee.

The separate native soak runs 100 varying-size jobs in **one** worker, no GC,
with batches 20 and 100 both 1M-row jobs sampled after the same three yields.
Each batch checks all 80 outputs against analytic expectations. Its limits
remain 1 GiB RSS, five minutes and less than 128 MiB batch-20-to-100 growth:

| Native soak | Baseline peak range | New peak range | New warm-to-final growth |
| --- | ---: | ---: | ---: |
| Node 22, three fresh processes | 483.0–500.6 MiB | 444.0–475.5 MiB | 3.2–3.4 MiB |
| Node 24, three fresh processes | 474.9–490.5 MiB | 430.5–434.3 MiB | 3.7–4.3 MiB |

Both six-process matrices passed: the new candidate completed 600 batches and
48,000 analytic output checks. This is a checkout-native stress supplement,
bound to the binary and harness hashes, not a replacement for installed CSV
acceptance. The default suite runs only a small three-batch control smoke and
schedule/budget/oracle validator tests; the full soak is explicitly manual.

### Exact local candidate and validation

The new packet is **dirty-source local evidence** based on `5d1616b`, with a
null clean build identity. It is not A3/A4 or a release-candidate bundle:

| Artifact | SHA-256 |
| --- | --- |
| Root archive | `6e12f3b119e59028a5b9f4cf9debb4ad9d16389942a75f0c4339993a31b8034b` |
| Windows x64 archive | `9bb725d635890360edfe0c044c97ab695327a286e1e73ddbbb443682b39484fb` |
| Native binary | `9a784b95f4585f6862a8965610b49c113beca10b7419fafc888f4ad03c1302ac` |

Ignored `target/memory-reliability-20261011/` retains the candidate manifest,
input/artifact/harness hashes, the six successful native reports, two new Wasm
failures, both soak matrices, raw/facade controls, phase traces and validation
logs. The final diagnostic manifest is `diagnostic-manifest-v2.json`; the first
observer-effect experiment remains separate. All four fresh installed consumers
passed twenty example tests and strict TypeScript checking. Native and all three
Wasm flavors were rebuilt from the changed source. Final broad validation passed:

- Node 22.22.3 and 24.15.0: **4,047 native tests per major**, and **3,950 Wasm
  tests plus 97 expected skips per major**. Native's 92 exhaustive layout tests
  run separately within the canonical launcher and are included in that total.
- Fresh packed native and Wasm consumer smokes on both majors, including the
  three shipped Wasm flavors, and all four unchanged explicit-GC memory checks.
  Post-GC success does not override the ordinary Wasm stress failure.
- **805 core Rust tests** with default features, **802** without default
  features, three native memory-ledger tests, workspace format/Clippy and
  all-target checks.
- Public API, adapter capabilities, public/harness TypeScript, runtime matrix,
  compatibility contract/freshness, API-reference freshness, documentation
  claims/links and example controls. Static inventory is **1,966 definitions
  across 76 files**, distinct from expanded runtime counts. The checkout example
  run passes nineteen controls with one explicit installed-only skip; all four
  installed consumers pass all twenty.

The first broad Node attempt failed because the scratch validation runner
overwrote Windows `Path` with an incomplete `PATH`, hiding Git and Cargo. That
failed log is retained. Normalizing the inherited path in the scratch runner
fixed the environment; the entire matrix then passed without changing or
skipping product assertions. `verified-*-validation.json` and corresponding
logs record the passing Node/contracts rerun; `final-rust-validation.json`
records Rust. No hosted job, commit, push or publication ran.

### Performance decision and next work

The old native application reports averaged about 110 ms for standardization;
the new six reports average 30–35 ms per iteration at that stage. These are
descriptive, sequential noisy-host observations, **not a controlled speedup**.
The subsequent idle check measured 43–77% CPU load; no background services were
stopped, and controlled A/B performance acceptance remains **INCONCLUSIVE**.
Keep the change for its proven copy/allocation reduction and passing memory and
correctness contracts. Do not turn these timings into a NumPy/peer percentage.

The next bounded native step is read-only attribution of column mean/std in
`crates/core/src/reduce.rs` and `stats.rs`: together they still dominate the new
profile at roughly 79–87 ms, while final matmul is around 7 ms. Reuse the same
CSV workload and `benchmarks/workflow-diagnostics.mjs`; separate strided reads,
copying and reduction dispatch before selecting another runtime owner. Only
attempt a new optimization after a reproducible cost is identified. In a
suitable timing window, use existing paired controls and preservation cases
to evaluate the row-copy change too. Leave inconclusive timing OPEN, preserve
all numerical/memory tests, and do not add APIs or a new benchmark framework.

## Next packet: read-only statistics without input-sized scratch

**2026-10-11: implementation narrowed after a failed memory-preservation check.**
Source attribution found an input-sized copy in each of the supported
application's mean and std paths. The first combined borrowing prototype passed
numeric tests but failed the long-lived native soak. The selected candidate
therefore changes only `stats.rs` variance/std reads. `reduce.rs::reduce` retains
its existing C-order copy; removing that copy remains OPEN, not implemented or
accepted just because its allocation regression passed.

| Step | Status and exact work | Owners |
| --- | --- | --- |
| STAT1: prove the allocation cause | DONE locally: three allocation controls failed on the old owners, each showing the 512 KiB fixture's input copy | `crates/core/tests/preallocated_allocations.rs`; rejected-prototype receipts below |
| STAT2: remove read-only copies | Variance/std DONE locally using a scoped typed read; median retains its owned sorting vector. Axis-reduction borrowing REJECTED for this packet and remains OPEN after the combined prototype's soak failure | `crates/core/src/stats.rs`; deferred owner `crates/core/src/reduce.rs` |
| STAT3: preserve numerical and ownership contracts | DONE locally: offsets, shared views, independent outputs, empty shapes, axis/ddof/keepdims behavior, IEEE values, dtype and fallback association; no summation-order, pool-cap or thread-threshold change | Core unit/allocation tests, native/Wasm supported-root reductions and existing NumPy fixtures |
| STAT4: validate and disposition the selected candidate | DONE locally for variance/std: rebuilt all backends, final-source checks, six fresh installed native CSV runs and six exact-binary 100-batch native soaks pass. Wasm's two guard failures are retained; its ordinary-lifetime acceptance remains OPEN | Existing preview consumer, native soak and local validation commands |

Keep the previous archive/results packet immutable as the comparator. No
runtime speed claim follows from source inspection or allocation counts.
Observe host load before controlled timing; retain an inconclusive decision
if it is unsuitable and do not stop background services. Run no timing beside
builds/tests. A new Wasm stress failure ends repetitions for that candidate;
it neither invalidates passed numerical tests nor closes the existing Wasm
storage/lifetime design hold. No public API, manual-free contract, publishing,
paid Actions or new benchmark framework is part of this packet.

### Rejected combined prototype

Ignored `target/statistics-borrow-20261011/` retains the first prototype, with
native binary SHA-256
`753b35979e36fcef985c0daa46d7780d79311dba46b0d1c91e879b24b66b64a4`
and exact archive identities in `candidate-manifest.json`. Six installed CSV
runs passed at 686–772 MiB and the full Node matrix passed, but the second
checkout-native Node 22 soak failed its unchanged growth rule: batch 20 sampled
176.9 MiB and batch 100 sampled 362.0 MiB, **185.2 MiB growth**. All 100 batches'
numerical checks passed; this is a memory-acceptance failure, not a numeric one.
Further acceptance repetitions stopped.

A separate bounded installed-package A/B/B/A control kept the same 100-batch
schedule, oracle, yields and limits. The previous package sampled 422.6/425.5 MiB
maximum RSS; the combined prototype sampled 562.2/576.9 MiB. These control runs
all passed the growth rule, but do not erase the original failure. The prototype's
post-yield RSS oscillated while JS heap stayed small; a permanent leak or exact
GC/allocator cause is not established. Restoring the axis-copy owner and retaining
only variance/std borrowing then passed all six unchanged native soaks. This is
a keep/reject boundary, not permission to raise the limit, force GC or add delays.

### Selected variance/std implementation

`stats.rs::with_contiguous_typed_slice` holds the input storage guard only during
its read callback, checks the typed alignment and logical offset/span, and does
not let a borrowed slice escape. Variance/std arithmetic and fallback dispatch
are unchanged. Median explicitly allocates its own sortable copy. The regression
suite covers offset views, source mutation after the read, independent results,
Float64/Float32/Int32, ddof/keepdims, NaN/infinity/signed zero and empty domains.
The reduction normalization/cancellation regressions are retained even though
axis borrowing was rejected.

The two retained allocation regressions pass: axis variance/std request less
than 16 KiB of output/metadata storage for the fixed 512 KiB fixture, while scalar
variance/std request zero bytes on aligned Float64/Float32/Int32 spans. The old
scalar variance request was 524,288 bytes and axis variance 524,544. The rejected
mean experiment's old request was 524,624 bytes; the production mean copy remains.
These are scoped allocator observations, not RSS or throughput claims. The selected
implementation avoids one 64,000,000-byte input copy per std call in the million-row
workflow, in addition to the earlier row-broadcast repair.

An eight-sample pre-build idle check still measured 36–50% CPU load, so controlled
timing remains inconclusive. The packet also reproduced a Windows sharing-lock
failure during Rust Git-fixture teardown, after the identity assertions had
passed. Fixture-only cleanup now validates its resolved temporary path and
retries only transient deletion errors, with a real Windows lock regression;
it does not retry or weaken identity assertions. Both core configurations pass
again on the first prototype (813 default, 810 portable tests on this Windows host). The optional
exploratory all-targets Clippy probe reports repository-wide test-style lint
debt; canonical workspace Clippy and the changed allocation-test target pass.
### Final narrowed candidate and validation

Ignored `target/variance-borrow-20261011/` owns the final archives, fresh installed
consumers, reports, source/artifact/harness hashes and validation logs. These are
**dirty-source local results** based on `5d1616b`, with null clean build identity;
they are not A3/A4 or retained release-candidate evidence. The rejected prototype
and first variance-only soak control remain in the earlier statistics directory.
`final-evidence-audit.json` rechecks the archives, unchanged CSV, installed/runtime
bytes and executable harness hashes, and indexes the successful checks and
separate failures. Later prose updates do not relabel the archived runtime bytes.

| Artifact | SHA-256 |
| --- | --- |
| Root archive | `ca63155a11c3b0642232073c27e3418671c29f3768fc64a76aabf12614d85f17` |
| Windows x64 archive | `2765e69f1fe0bfa78a4a144e473e7852ffeb6f49efc9122a0fe47b4dfea36436` |
| Final native binary | `db9a87278b2c03ab7d05e5f7742cb5c8a10360fc2877fd0d9b0cb4f8423a1390` |

The original 1M-by-8 CSV and hash, ten iterations, all 80 output checks, no-GC
policy, 1 GiB stop and warm-growth limits were unchanged:

| Environment | Installed CSV completion / maximum sampled RSS | Final exact-binary native soak / maximum sampled RSS | Soak batch-20-to-100 growth |
| --- | --- | --- | --- |
| Node 22.22.3 native | 3/3, 686.0–686.8 MiB | 3/3, 424.9–479.8 MiB | 3.6–3.7 MiB |
| Node 24.15.0 native | 3/3, 770.6–771.5 MiB | 3/3, 414.8–421.1 MiB | 3.7–3.8 MiB |
| Node 22/24 Wasm | 0/1 each; stopped at 1 GiB guard | Not native soak targets | No accepted ordinary-memory result |

All 4,800 installed native output checks passed, maximum error `5.751e-14`.
CSV iteration-three-to-ten growth was negative, about −62 MiB. All 600 native
soak batches passed 48,000 analytic checks. The soak uses the same final binary
hash as the installed native archive, but remains checkout-native evidence.
Sampling is not an all-host memory ceiling. The new soak range overlaps the
previous packet's range; do not claim a universal RSS improvement.

Final validation passed on the selected source:

- **4,049 native tests per Node major** (3,957 plus 92 isolated layout cases);
  **3,952 Wasm tests with 97 expected skips per major**.
- **812 default-feature and 809 portable core Rust tests** on this Windows
  host, three native ledger tests, formatting, canonical workspace Clippy,
  the changed allocation-test lint target and workspace all-target checks.
- Fresh native/all-flavor Wasm package smokes and four unchanged post-GC memory
  checks. All four outside-checkout consumers pass twenty example tests and
  strict TypeScript checking.
- Public API/adapter/runtime/declaration checks, compatibility validation and
  freshness (**1,968 static definitions in 76 files**), API-reference freshness,
  documentation claims/links and example controls.

The first final Node 24 native attempt stopped in Tinypool with
`ERR_IPC_CHANNEL_CLOSED` after early contract files, without a failing product
assertion. Its failed log is retained. One unchanged fresh-process retry passed
the complete Node 24 matrix; no assertion retry, worker-count change or exclusion
was added. The IPC cause is not established, and this is not a claim of a clean
hosted rehearsal. `final-js-validation.json` preserves the first attempt and
`retry-js24-validation.json` owns the separate Node 24 pass.

The six final reports average roughly 32–33.5 ms for std, versus 54–62 ms in the
previous packet, with mean still around 24–25 ms. These are descriptive busy-host
observations, **not controlled speed acceptance**. Keep the variance/std change
for its proven copy reduction and passed correctness/memory boundaries; leave
comparative timing inconclusive and axis borrowing deferred.

### Remaining work and implementation order

1. **DONE locally: native owner attribution and bounded defer decision.**
   Reuse `tests/support/native-memory-soak.mjs`'s exact schedule and
   `native-memory-child.mjs`'s ordinary worker, preserving both RSS limits and
   the batch-20/100 comparison. Any diagnostic counters belong at the existing
   `src/external_memory.rs` wrapper/backing ledger boundary, off the public API;
   distinguish outstanding unique backing bytes from allocator-resident RSS.
   `process.memoryUsage().external` alone does not measure N-API manual pressure.
   Keep diagnostic probes separate from acceptance. Reopen
   `crates/core/src/reduce.rs` only with a concrete cause and a bounded fix, not
   another same-source rerun hoping for a passing final collection phase.
   The [owner-lifetime packet](#native-owner-lifetime-diagnosis) records pending
   native backings, complete diagnostic finalization, a rejected weak-cache
   repair and the retained copying owner. Axis borrowing itself remains OPEN.
2. **OPEN: Wasm storage/lifetime design.** Follow the bounded ownership design
   in [MEM2](#attribution-and-bounded-wasm-disposition). The owners are
   `crates/wasm/src/lib.rs`, core shared storage, and `js/loader.ts`; generated
   glue is never the hand-edited owner. Prove live alias/export/error/worker
   safety before a prototype, then require the original installed ten-iteration
   matrix. No public disposal API, dummy buffers or raised limits.
3. **OPEN: controlled performance acceptance.** When a suitable host window
   exists, use the existing workflow diagnostics and paired preservation rules
   against the exact previous/final archives. Confirm whole-workflow and
   variance/std behavior without regressing Add, joins or matrix work. The
   noisy stage observations and allocator regressions are not NumPy percentages.
4. **OPEN: source freeze and release decision.** Review the full pending diff
   and developer docs, commit only when requested, then run one new exact-SHA
   local A3 if moving toward release. Hosted A4 and publication still need
   separate authorization. Apply the current A5 protocol after A4. Do not make
   them prerequisites for further disjoint local product improvements.

## Native owner-lifetime diagnosis

**2026-10-15: OWN1–OWN4 DONE locally.** Diagnostics, the bounded defer decision
and final ordinary-build validation are complete. The accepted variance/std-only
implementation remains the runtime comparator. Axis borrowing remains deferred.

| Step | Status | Work and owner |
| --- | --- | --- |
| OWN1: observe actual native owners | DONE locally | Feature-gated per-environment ledger snapshots, Rust conservation/isolation tests and real Node view/copy/export/error/worker controls |
| OWN2: reconstruct and attribute the workload | DONE locally | Matched accepted/borrowed diagnostic builds; eight supported-root traces, four raw controls, four final-GC controls, unchanged 100-batch workload. The original 185.2 MiB failure was not reproduced in these instrumented runs and remains retained |
| OWN3: cause and fix-or-defer decision | DONE: defer axis borrowing | Pending native finalization accompanies RSS variation; weak-value facade cache trial did not improve it and was reverted. No safe narrow repair is established |
| OWN4: validate the retained implementation | DONE locally | Normal native/TypeScript builds, Node 22/24 suites/package checks, both ledger configurations, contracts, six installed native CSV runs and six exact-binary native soaks pass; private getter absent from ordinary builds |

Diagnostic counters include only nonzero-capacity wrapped backing allocations.
They distinguish wrapper finalization from a rollback and account for shared
views once. They do not measure temporary vectors, byte-pool residency, JS-owned
exports or every other runtime allocation. A zero live-byte count therefore
rules out retention by this ledger; it alone cannot identify all resident pages.
Diagnostic builds/probes can alter collection and allocation history, so only
ordinary builds may establish acceptance. No forced collection, added yields or
changed RSS/growth limit is allowed in that acceptance.

### Observed owners and decision

Ignored `target/native-memory-ownership-20261015/diagnostic-manifest.json` binds
the copied JavaScript/native runtime files and source hashes. A uses the accepted
C-order input copy; B reconstructs the rejected aligned-contiguous borrowing
path with the same variance/std implementation. Both compile the same private
diagnostic feature. The original accepted and failed archive packets remain
untouched. These are local diagnostic copies, not installed/release evidence.

| Diagnostic | Node 22 maximum sampled RSS | Node 24 maximum sampled RSS | Interpretation |
| --- | --- | --- | --- |
| Accepted owner, two fresh processes each | 482.9–491.6 MiB | 473.2–481.9 MiB | 128,001,152 native backing bytes still registered at the last post-yield sample |
| Borrowed owner, two fresh processes each | 433.1–567.3 MiB | 557.7–573.4 MiB | Larger variability; final registered bytes range about 128–256 million |
| Weak-value reverse-cache trial, two processes each | 568.3–612.8 MiB | 555.2–574.0 MiB | No improvement; about 256 million registered bytes at the final sample in every run; reverted |

All these diagnostic runs completed all 100 numerical batches. Passing growth
in these instrumented observations does not override the original failed
ordinary run. In one borrowed Node 24 trace, batch-20-to-100 RSS rose 63.6 MiB
while registered backing capacity rose exactly 64,000,000 bytes (61.0 MiB).
This directly associates a substantial RSS change with unreleased array owners.
About 320 million
registered backing bytes remained after a yield in the borrowed traces, versus
about 192 million for the accepted owner. The snapshots do not distinguish a
reachable wrapper from an unreachable wrapper awaiting collection.

Raw native controls also left about 128 million registered bytes at the final
post-yield sample on both majors. The remaining behavior therefore does not
require the supported facade. Four separate final-GC controls then finalized
all **900 wrappers**, released all **800 unique backing registrations** and
balanced all **12,167,979,520 registered bytes**, leaving zero live ledger entries.
RSS after this diagnostic collection was 66.7–69.1 MiB. Those controls set
`explicitGc: true`, put the result in `gcControl`, and emit no acceptance verdict.
They support delayed finalization and releasable storage, not a demonstrated
permanent ledger leak. They do not prove the exact collection history of the
earlier uninstrumented failing process.

**Decision:** retain the accepted copying owner and the variance/std improvement.
The weak-value cache changed ownership timing without reducing outstanding
storage, so none of it is retained. A safe axis-borrowing repair needs stronger
host-visible backing lifetime or another demonstrated ownership change; do not
add forced GC, delays, speculative pressure multipliers or arbitrary size gates.
This diagnosis completes the bounded attribution task. The axis optimization,
ordinary Wasm memory acceptance and controlled speed acceptance remain OPEN.

### Retained ordinary-build confirmation

The final native build excludes `benchmark-diagnostics`; the private snapshot
getter is absent. The compiled supported facade is byte-identical to the accepted
October 11 facade (`4c428e4d00066e5f0052bf3694a50eca23acb7ff2021dbc7f99d778d31d9668b`).
Core arithmetic source and all six Wasm glue/binary artifacts are unchanged.
Wasm was exercised by full suites/package smokes, but its ordinary-memory design
hold was not reopened by these native diagnostics.

| Ordinary native check | Node 22, three fresh processes | Node 24, three fresh processes |
| --- | --- | --- |
| Installed original 1M-row CSV, ten iterations | 3/3 pass; 694.7–695.4 MiB maximum sampled RSS | 3/3 pass; 770.6–771.4 MiB |
| One-worker 100-batch soak | 3/3 pass; 427.0–490.7 MiB maximum sampled RSS | 3/3 pass; 430.5–430.8 MiB |
| Soak batch-20-to-100 growth | 3.7–3.9 MiB | 3.6–4.2 MiB |

The unchanged CSV/hash, all 80 outputs per iteration, no-GC policy, 1 GiB stop
and 128 MiB warm-growth rule remain in effect. All 4,800 installed native output
checks and 48,000 soak checks pass. These samples confirm the retained runtime;
they establish no new RSS or speed improvement.

Final validation passes **4,051 native tests** (3,959 plus 92 isolated layouts)
and **3,953 Wasm tests with 98 expected skips** on each Node major. Both majors'
native/all-flavor Wasm package smokes and post-GC checks pass. Four fresh
outside-checkout consumers each pass twenty example tests and strict TypeScript
checking. Rust's three ordinary/four diagnostic ledger tests, canonical and
diagnostic-feature Clippy, formatting and workspace all-target checks pass.
Public API, adapter, declaration, runtime, compatibility, API-reference and
documentation checks pass; the static inventory is **1,970 definitions/76 files**.
The last broader core test counts remain the separate October 11 record above;
unchanged core arithmetic did not require another complete matrix here.

| Final local artifact | SHA-256 |
| --- | --- |
| Root archive | `d9d7d6f1c5852976838d65f49f4c2de68980aacaac77b17c2289bd78bb457773` |
| Windows x64 archive | `0b8107523f5b263cd9e1d7d0f09cec6fcff477c203d202f066a4c6e3f73600ac` |
| Native binary | `5db7aedc6cca0a286962900539b6dafc8b11f7a156542e3b79e56ee10ba364aa` |

`candidate-manifest.json`, `final-*-validation.json`, ordinary acceptance reports
and `final-evidence-audit.json` live in the ignored owner-diagnostics directory.
The audit rechecks runtime/archive/input/harness identities and diagnostic
counter conservation. Per-report hashes distinguish the earlier trace harness
from its later final-GC-control extension. This is dirty-source local evidence
based on `5d1616b`, with null clean build identity. It does not complete A3/A4.

**Next action, reconciled 2026-10-23:** follow P0/P1 in [plan.md](../plan.md)
for the current native control and direct owned export. The Wasm storage/lifetime
design continues as the bounded P3 track, preserving MEM2 alias/export/error/worker
requirements and the original acceptance. Axis borrowing remains deferred.
The native diagnostics packet above is complete and need not be repeated without
new causal evidence.

## P3b Wasm ownership disposition

**18 December 2026, local repair validated for dense Float64.** A fresh installed Node 24
million-row trace stopped during batch five with 31 outstanding wrappers,
917 MiB of linear memory and 6 MiB of used JS heap. The large owners are
the input, row transforms and explicit transpose copy. The first host
snapshot prototype passed memory checks but slowed repeated reductions.
The [revised adapter](storage-invariants.md#large-wasm-float64-matrices)
borrows a private Wasm input until a derived array needs an independent
snapshot. Rust drops large temporaries before returning a Gram product.
The predicted plateau below 1 GiB and less than 128 MiB warm growth
held on the [original schedules](testing.md#installed-wasm-lifetime).
Keep the preview limits in place. The packed Wasm smoke initially rejected
nine native-only skips. With backend-specific assertions, the
[installed suites](../plan.md#installed-package-checks-on-18-december)
passed without skips on Windows, Linux and macOS.

An immutable snapshot may outlive its caller. A pending transpose retains its
parent and resolves through the same backend owner. Copies share immutable
data only and resolve independently. Raw interop and other operations resolve
the usual owner before exposing aliases. An escaping result keeps its snapshot
or its backend handle, never a view of Wasm memory. No scope, scheduled
cleanup or public release exists. Nested calls and asynchronous escapes obey
normal reachability. On errors Rust drops private locals and the facade
keeps an unresolved snapshot until construction succeeds. No generated
destructor is called manually. Native and Float32 keep their existing paths.

**2026-10-26: P3b.1 design review complete; DESIGN HOLD, not memory fixed.**
The automatic lifetime contract remains unchanged. Source inspection checked
`crates/wasm/src/lib.rs`, core shared storage/drop, `js/arena.ts`, and generated
wasm-bindgen 0.2.108 glue; no generated glue was edited. Small fallback suites
and installed-example success do not replace the original ordinary stress gate.

| Resource | Current owner / release | Required safety consequence |
| --- | --- | --- |
| Parent array handle | Generated JS wrapper owns a Rust `NdArray`; finalizer calls the generated destructor | Reachability/collection controls when Rust ownership ends; unreachable is not immediately freed |
| Transpose/slice/broadcast view | Its own Rust handle retains the shared core backing through Arc | A view may survive parent collection; disposing only the parent cannot invalidate it |
| Explicit copy | New independent core backing | Copy lifetime must not depend on its source handle |
| JS typed export | Independent JS-owned typed array; current Wasm adapter stages through a Rust Vec | Export survives ndarray collection and can transfer independently; never expose a cached linear-memory view |
| Temporary operation result | Rust locals drop on return/error; returned JS-wrapped results need finalization | Reducing scratch is distinct from reclaiming unreachable exported handles |
| Escaping result | Retained returned wrapper/view still owns its backing | A scope must explicitly preserve escaping owners and their aliases |
| Operation error / partial construction | Rust RAII drops constructed locals; wrappers already created follow their own lifetime | A proposed scope must unwind once without invalidating pre-existing arrays |
| Experimental Arena | Holds strong JS references; `free()` clears them, then GC/finalizers decide | Not deterministic Wasm release; async callbacks are rejected, but escaping values are not tracked as an ownership transfer |
| Worker exit | Tears down that worker's runtime/linear memory | Valid application isolation, not proof of bounded uninterrupted lifetime |
| Raw generated `free()` | Unregisters finalizer and zeros the pointer before destructor | Not a supported disposal API; no new alias/use-after-free/double-release contract is implied |

Core `NdArray::drop` returns pool-eligible storage only after the last Arc owner.
Pool residency and Wasm allocator free capacity can remain after live owners
drop. Wasm linear-memory capacity is a high-water quantity; it need not shrink,
but ordinary process RSS/growth must still satisfy the original unchanged bounds.
Generated cached typed views are refreshed after memory growth/detachment; a
custom host-visible-storage design must preserve this invariant, not keep stale
views into a replaced buffer. Experimental raw objects can bypass a new facade
scope, so scope-only bookkeeping would not be a complete ownership solution.

Two approaches were considered, without claiming a new prototype ran:

1. **Narrow automatic adapter repair:** retain the API and predict lower live
   backing/ordinary RSS before touching code. Current inspection finds valid
   shared-owner and generated finalizer release paths, but no newly established
   narrow bug that explains the retained Wasm failure. Native N-API external
   memory accounting has no equivalent demonstrated Wasm pressure hook here.
   Forced GC, dummy pressure, WeakRefs and extra delays are not acceptable fixes.
2. **Deterministic resource scope / host-visible backing:** potentially changes
   collection dependence, but needs a separate contract for parent/view survival,
   escaped results, exception rollback, nested scopes, async escapes, raw interop,
   repeated release and native parity. Eagerly calling generated `free()` on
   temporaries would not supply these proofs. No public disposal API or shared
   storage rewrite is authorized by this bounded narrow-repair card.

**October disposition (superseded for the dense Float64 checks above):** no falsifiable narrow implementation candidate was then
established; P3b.2 remains unstarted/design-gated. Carry the ordinary Wasm hold
into preview limitations and continue native P2/P3a work. Reopen only with a
specific ownership invariant and a predicted original-gate outcome; a new manual
resource contract cannot be reported as the old automatic contract passing.

## P0/P1 direct native export

**2026-10-26: P0/P1 DONE locally; speed remains unproven.** The current dirty
source is still based on `5d1616b`; no commit, push, hosted run or publication
was performed. A new ordinary native + TS control was built before the change,
then separate A/B archives and installed consumers were retained. The old
October artifacts/failures were not overwritten. Their temporary CSV was gone;
the unchanged generator reproduced the exact input hash
`2113857c329ae4cd5cbad2781284f02d344ecf7c7d11af4b4bf121985adf638e`.

`NdArray::copy_f64_into` checks exact destination bytes before writing and fills
logical C order under one read guard, with a byte-copy Float64 contiguous path
and alignment-independent decoding for other cases. Fixed stack metadata avoids
heap allocation even for strided conversion. The native adapter creates/roots
the independent JS buffer first and wraps it only after the core guard ends.
`toF64Array`, stable exports, raw conversion dtypes and Int32's final conversion
remain unchanged. The eliminated scratch is 8N bytes (8,000,000 bytes for 1M
elements); this is not a claim that all export allocation disappeared.

| Validation | Result |
| --- | --- |
| Core export regressions, default and no-default features | Pass: every core dtype, scalar/empty, offset/transpose/reverse/step/broadcast, unaligned source/destination, special values, wrong length before mutation |
| Allocation observation | Pass: zero heap requests inside warmed fill at 0/1/1K/1M elements, Float64/Int32 contiguous/reversed; destination allocated outside observation |
| Core suite | 780 unit tests plus integration suites pass; no-default focused export/allocation tests pass |
| Focused native Node22/24 | 70 tests pass per major |
| Focused forced-Wasm Node22/24 | 58 tests pass per major |
| Installed consumers | Native and separate root-only Wasm CJS/ESM, 20 example tests and strict declarations pass on both majors |
| Ordinary original CSV | Six runs pass, sampled RSS 694.4–771.9 MiB, same input and unchanged 10-iteration workload |
| Ordinary original soak | Six 100-batch runs pass, matching checkout/installed native digest, warm growth 3.56–3.90 MiB |
| New independent export/transfer case | All eight A/B × Node22/24 × C/reverse runs pass; one worker each, 100 alternating100K/1M outputs, every value checked; no forced GC |
| Package smokes | Native and all three Wasm fallback flavors pass; Wasm smoke's forced-GC contract is not ordinary lifetime acceptance |
| Other checks | Workspace Clippy, API/adapter/runtime, public/harness types, 57-operation contract and generated compatibility freshness pass |

New export-case sampled RSS is 236.6–277.1 MiB for A and 242.0–276.8 MiB for B.
Node24 warm growth was 94.3–108.4 MiB for A and 92.7–100.7 MiB for B, below the
unchanged128-MiB bound but not grounds for a universal lower-RSS claim.
The original CSV/soak schedules, yields and limits were not changed.

### Exact local artifacts and reports

| Artifact | SHA-256 |
| --- | --- |
| A root | `5ec9727b4dc1697a433c9559fff26fdd3d91bbbedfc7cec5d3e8b8e470f586ad` |
| A Windows archive | `0ee96ad68b72ab5e7ab3c55d81894abb8e105a0c3033b1c1ca0c417880da201c` |
| B root | `48129b8970211105e1480145a7447ffd6d27166567727f35b0843082df86959f` |
| B Windows archive | `67a973ab5da1e719cba48adb5dfb8d0590102e275bb3f33e5896796fb39d324e` |
| B native | `6d4e8f3dd93fb2e3e2c8cd8e96bfd11838632957d63f7d0ee30a1179f361efc9` |

Ignored `target/product-20261026-{a,b}/local-consumer.json` records source file
inventories and installed runtime/artifact identities; diagnostic consumers are
separate `*-diagnostic` directories with hash-verified colocation, not modified
normal-install acceptance consumers. Node24 and root-only fallback receipts use
separate directories. `target/product-20261026-ordinary/summary.json` and its
twenty raw observations bind the eight export and twelve original acceptance
runs. The ordinary soak still resolves the checkout; matching native bytes were
checked, not misrepresented as an installed-root selector.

### Performance and environment decisions

M1's explicit local workflow mode passed 22 focused source/output/retained-mode
regressions and a real four-case, three-process peer run including an owned
worker. It cannot create retained claims; the selected identity propagates into
every process and worker and is rechecked after work. The exact A control is
`target/product-20261026-aa1.json`, fixed one-thread environment, six Williams
rounds, pinned numpy-ts/TypedArray peers. Several within-process ranges exceeded
10% and a peer MAD exceeded5%; the timing decision is **INCONCLUSIVE**. No
changed host condition justified a retry, so no A/B gain is inferred. Original
durations remain available; the local owned-worker timing includes identity checks.

Current NumPy preflight stopped before timing: available `C:\Python314\python.exe`
has NumPy2.2.6 and no accepted required BLAS pool for the2.5.3 profile. Do not
upgrade the correctness interpreter in place. Set up a separate exact current
environment before resuming that scorecard; no current NumPy percentage exists.

Registry/tool downloads failed in the sandbox. Local package preparation now
defaults offline; cached dependencies worked. Matching cached wasm-bindgen
0.2.108 built scalar/SIMD/relaxed with `--no-install`, which skips downloadable
wasm-opt; record this distinct configuration, not identical optimized bytes.
The build script now preserves previous output on compile/tool failure, with
negative tests. Initial failed scratch directories are retained.
Hard-link diagnostic tests and Wasm flavor-renaming smoke passed outside the
sandbox after their sandbox EPERM failures; assertions were not relaxed.

**Decision:** retain the deterministic native allocation improvement with healthy
ordinary memory and unchanged behavior; do not claim speed improvement. Continue
P2's explicit layout/contract work. Wasm ordinary lifetime and competitive speed
remain OPEN. The complete source-freeze/release matrix is still future P4/A3 work.

## P2/P3 Float64 composition and batch workers

Implementation 2026-10-26, dirty source based on `5d1616b`. No commit, push,
publication, paid Actions or service shutdown was performed. This is local
engineering work, not a new immutable release candidate.

Implemented contract cells:

- Rank-2 dense C/F Float64 matmul, including offset/transpose/shared owners.
  Portable GEMM, faer and OpenBLAS layout dispatch are explicit; local tests
  covered portable and faer, not a new OpenBLAS build. The old C/C dispatch and
  C-only vector/equal-batch scope remain. Allocation tests exclude full-sized
  transpose staging while allowing backend packing.
- One symmetric trailing-axis broadcast rule through rank 3 for five arithmetic
  functions and six comparisons. Existing higher-rank equal shapes remain;
  comparison layout restrictions and weak JS arithmetic scalar roles remain.
- Float64 view reductions, all nine axis keepdims forms, axis variance/std
  keepdims, ddof0/1, scalar all-axis return kinds and C-contiguous rank-3 reshape.
  Axis borrowing remains deferred and empty-statistics deviations remain explicit.
- A real high-offset variance discrepancy was fixed: dense C/F full reductions
  use the same two-pass calculation, including unaligned physical spans; other
  strided Float64 inputs normalize once instead of losing precision with Welford.
  The NumPy tolerance was not widened. Axis ownership and other dtype fallbacks
  were not promoted or rewritten.

Fixture construction now applies bounded transpose/slice/broadcast descriptors
to actual views in both supported and experimental runners. The direct corpus
has 1,012 cases, with 503 selected operation cases plus runner/corpus assertions;
the randomized corpus remains 336 cases with changed substreams only in affected
families. The older runner also now rejects mismatched infinities and preserves
Boolean comparison dtype for new fixtures instead of erasing it with a cast.

### Rejected CSV view-formula switch

The new `matmul(standardized.T, standardized)` formula was numerically correct
and avoided explicit transpose materialization. Retained P2a C and P2 D runs
nevertheless showed materially higher ordinary sampled peak RSS. The D campaign
completed all six CSV and six original-soak schedules; its CSV peaks reached
**1,015.7 MiB**, versus P1 B's **694.4–771.9 MiB**. Warm growth remained within
the original gate, but peak headroom was not acceptable product progress.

Therefore the standalone CSV application restores its accepted
`standardized.T.copy()` formula and `transposeCopy` stage. The core/facade
transpose-aware matmul capability remains supported. This is a rejected
application optimization, not a fake pressure-based memory fix. Preserve all C/D
`transposeView` reports; do not rename or discard them. Further diagnosis would
need a specific finalization/packing hypothesis, not another unchanged timing loop.

Raw reports: `target/product-20261026-matmul-ordinary/`,
`target/product-20261026-composition-ordinary/`, and
`target/product-20261026-restored-csv-ordinary/`. The first restored-copy E
campaign returned to **692.8–771.7 MiB** on Node22/24 with unchanged input,
10-iteration schedule, yields, oracle and safety limits. Some early development
memory observations overlapped other checks and are retained as diagnostics;
the final isolated successor campaign below controls local acceptance.

### Persistent second application

`examples/batch-preprocessing/` owns request validation, checked 64-MiB payload
bounds, one-active/one-pending queue, copied submission snapshots, output
transfer, queue-inclusive deadlines, aborts, generation failure, recovery after
completed termination and idempotent shutdown. Unconfirmed termination closes
the controller instead of permitting two live generations. It normalizes
columns and projects variable-width batches. Full mode returns all projected
values; summary exports only mean/std/min/max vectors, never a full matrix to
discard. Its 22 tests include an independent JS numerical oracle and fault cases.

Separate uninterrupted installed runs use one generation and the exact fixed
100-job schedule: 60 full and 40 summary jobs, 176,655,360 full-value checks and
1,600 summary-value checks. D's initial Node22/24 runs passed at 851.0/878.5 MiB
sampled peaks and 54.0/69.9 MiB warm growth. Input generation, validation and
cloning remain synchronous caller work; observed heartbeat delay includes these
costs and is not a promise of zero event-loop blocking. Termination cannot
cooperatively interrupt a synchronous native call immediately.

The existing workflow diagnostic now has matched full/summary, inline/owned-worker
cases for ndarx, numpy-ts and TypedArray. Every output is checked in tests. Those
fresh-worker cases do not benchmark the persistent controller's queue policy.
No new speed result is inferred from implementing cases.

### Native worker-only teardown repair

The final unpinned D acceptance attempt stopped on Windows process exit
`3221225477` (`0xc0000005`) after all 100 batches and numerical/RSS checks had
succeeded. **The process failed; its success-shaped JSON is not a pass.** Raw
failure: `target/product-20261026-final-native-ordinary/soak-node22-3.json`.
The campaign was not resumed or spliced into a complete success summary.

A bounded smaller probe reproduced a crash after worker-only parallel sum
(`target/product-20261026-teardown-probe-v2.json`). The first probe had an
ESM/eval setup error and is not product evidence. Inspection identified a real
module-lifetime hazard: process-global Rayon/faer threads can outlive the only
Node environment that loaded the addon. Observed module reports showed D's
`.node` code unmapped after worker exit, while its process-global threads persist.
No native crash stack was available, so the exact faulting instruction is not claimed.

`src/module_lifetime.rs` now pins the containing Windows module on the first
array-producing conversion using documented FROM_ADDRESS+PIN semantics from a
normal N-API invocation. It introduces no export/dependency and does not retain
arrays or suppress finalizers. Module/code and process-global pools remain until
process exit; in-process native-binary hot-unload/replacement is not supported.
See [Microsoft's module-lifetime contract](https://learn.microsoft.com/en-us/windows/win32/api/libloaderapi/nf-libloaderapi-getmodulehandleexw)
and [Node's worker cleanup model](https://nodejs.org/api/addons.html#worker-support).
This Windows repair does not establish other platforms' unload safety.

Deterministic regression: `native-worker-teardown.mjs` loads the addon only in
the worker and checks both real process exit and post-worker module mapping.
The retained D bytes fail the mapping assertion on both Node majors; F passes
sum/matmul (`target/product-20261026-module-mapping.json`). A separate fixed
192-process counterfactual had zero crashes in both groups; that later negative
race observation does not erase the original reproduced crashes or prove a
statistical crash-rate reduction. The mapping assertion supplies the
deterministic before/after invariant. No acceptance repetition was used to erase
the failed D campaign.

### Current retained engineering artifacts and checks

Final library F: `target/product-20261026-f-pinned/archives/`:

| Archive | SHA-256 |
| --- | --- |
| Root | `a2cd3c10a1a03fdd899280df2ba94c268d703b3a3fa90f963895bdea9af3cdd0` |
| Windows x64 | `b5af780e918c48f3933628670eb6d5e8da68b2721e8d064397e742ee2a07c237` |

Receipts: `product-20261026-f-pinned`, `-f-node24`, `-f-wasm22`, `-f-wasm24`
under `target/`. Normal native and separate root-only Wasm installs pass
CJS/ESM, 20 CSV tests, 22 batch tests and strict declarations on exact Node
22.22.3 and 24.15.0. Consumer file hashes bind copied source as well as archives.
Wasm builds used cached wasm-bindgen0.2.108/no-install (no downloadable wasm-opt).

Validation completed before the final isolated ordinary campaign:

- Full native Node22 pre-pin: 4,640 tests; final F Node24: 4,642 tests. Native
  ownership/export/teardown and build-identity focused tests also pass on Node22.
- Full current-core forced-Wasm Node22 relaxed-SIMD: 4,540 pass/100 expected
  skips before adding the two native-only teardown cases. That count is not
  relabeled as a final scalar/full-freeze or Node24 full-suite result.
- Core default: 783 unit tests plus integration suites pass outside the sandbox;
  portable and faer dense-layout/allocation tests pass. Production workspace and
  prescribed example/allocation Clippy pass. The extra `--all-targets -D warnings`
  experiment failed on existing test-module lint debt, not the production check;
  its failure is not represented as a pass.
- Both packed native and Wasm smokes pass; all three Wasm flavor compact workflows
  pass. Their explicit-GC small memory smoke does not close ordinary Wasm memory.
- API, declarations, isolation, adapter, public/harness types, Tier-1 manifest,
  generated reference and package/runtime policy checks pass. Packaging caught
  broken relative README links and they were corrected. Subprocesses in packed
  smokes now have five-minute bounds. An unbounded old online npm attempt was
  stopped by exact process identity and rerun successfully using cached offline
  dependencies; no user service was stopped.

The complete immutable A3/P4 source-freeze matrix remains OPEN (clean identity,
the exact scalar/full runtime matrix, clean npm11 install/fuzz dependency and
current advisory evidence among other source-freeze obligations). Local artifacts
and maintainer examples are not an accepted A4 bundle or independent adoption.

### Current performance answer

| Case | Current F verdict |
| --- | --- |
| Add100K / Add1M | UNMEASURED; earlier exact-control A/A timing was too variable for a gain claim |
| sum100K / sum1M / sum10M | UNAVAILABLE current NumPy profile; no current percentage |
| concatenate2x100K | UNMEASURED; earlier exact-control A/A was inconclusive |
| matmul256 / matmul512 | UNAVAILABLE current NumPy profile; no current percentage |
| Complete CSV / batch full / batch summary | Correctness/usability and ordinary-memory evidence, not controlled peer speed ratios |

The implemented current scorecard requires a separate NumPy2.5.3/BLAS environment;
available Python remains the correctness NumPy2.2.6 environment. Do not upgrade it
in place. The bounded A/A attempt already failed stability, and no changed host
condition justified continuing a timing campaign. Existing raw A/A report,
local-package runner and explicit INCONCLUSIVE disposition remain available.
Throughput percentage remains `100 * ndarx_ops/s / reference_ops/s`; no librarywide
average, 80% floor or speed improvement is asserted.

### Final isolated native acceptance

F's successor campaign ran **after all builds, installs and test commands
finished**, without concurrent timing/test/build work, forced GC, sleeps,
worker replacement, raised limits or workload changes. It passed every process
exit as well as the complete payload/oracle/RSS assertions. The failed D
campaign remains separate. Runner and all 18 raw reports:
`target/product-20261026-pinned-native-validation.mjs` and
`target/product-20261026-pinned-native-ordinary/summary.json`.

| Gate | Final F result |
| --- | --- |
| Six original installed million-row CSV runs, three per major | PASS; sampled peaks 682.7–771.7 MiB, warm growth about −61.7 MiB; accepted `transposeCopy` formula |
| Six original uninterrupted 100-batch native soaks, three per major | PASS; sampled peaks 424.2–434.6 MiB, warm growth 3.68–4.21 MiB; all 100 batches and natural process exits valid |
| Persistent batch 100-job schedule, one per major | PASS; 881.4 MiB/60.0 MiB peak/growth on Node22, 875.8 MiB/72.3 MiB on Node24; one generation and every scheduled value checked |
| Four 100-batch large export/transfer controls | PASS; C/reversed on Node22/24, complete output verification, transfer independence, unchanged <1-GiB/<128-MiB limits |

Additional existing harness checks passed: comparison tests 64 pass/1 skip;
diagnostic tests 559 pass/2 skips. The no-default core suite passed 780 unit
tests and its integration suites. These add to, not replace, the exact backend
and installed checks above. Skipped or unavailable checks are not passes.

**Historical F disposition (superseded by G/H below):** P2 and P3a are DONE locally; P3b.1 is DONE as DESIGN HOLD with
Wasm ordinary capability still OPEN. P4 has reproducible local packages, two
installed tasks and a decision-ready distribution design, but not a completed
immutable source freeze or public-route implementation. P5 Float32 remains
unimplemented; NPY is conditionally DEFERRED because neither task needs it.
P6/publication/external adoption remain deferred. The whole multi-phase plan is
not reported complete.

## P5.0/P5.1 Float32 contract and owned interchange

This G receipt is a historical snapshot. Its future-work statements and
numerical exclusions describe G, not current H; the P5.2 receipt below records
the subsequent numerical implementation and its scoped validation.

### Scope and implementation — 2026-10-26

P5.0 is **DONE — design/decision only**. The
[frozen family table](competitive-improvement-plan.md#frozen-float32-slice-contract--2026-10-26)
selects NumPy2.2.6 default Float32 accumulation/results, weak-scalar rounding,
same-dtype-only arrays, bounded layouts and explicit excluded roles. The
separate `tests/crossval/float32-kernel-reference.json` has 110 planned oracle
expectations. It is not selected as implemented parity evidence. Future P5.2
must implement and promote those kernel families through the existing runner.

P5.1 is **DONE locally**:

- Supported `fromFloat32Array` copies attached Float32 typed input into owned
  storage. Intrinsic type/length/buffer/offset/attachment checks reject detached
  empty input and ignore caller-shadowed metadata. Subarrays work; shared input
  receives a non-transactional JS snapshot before adapter access.
- Audited T/reshape/slice/broadcast/copy/flatten/ascontiguous/list capabilities
  retain Float32, existing layout/rank limits and view/copy ownership. Public
  declarations agree with runtime; raw adapter methods remain private.
- `toTypedArray` returns independent transferable Float32Array data in logical
  C order for contiguous, transposed, offset, reversed and zero-stride inputs.
  Native `copy_f32_into` fills JS-owned bytes without an input-sized Rust
  temporary or f64 conversion. Wasm retains f32 marshalling/staging plus a JS
  copy; it is not zero-copy or allocation-free.
- Core tests preserve raw bits including signed zero, subnormals and a NaN
  payload on ordinary input, unaligned source/destination spans, errors before
  writes and unchanged owners. Allocation instrumentation sees zero heap
  requests during preallocated C/reversed fills at 0/1/1K/1M elements.
- Twelve new direct NumPy import/view cases run on actual Float32 inputs.
  The direct corpus now has 1024 cases, selected parity corpus 510, randomized
  corpus still 336. There are 58 bounded operation records (50 parity-tested,
  3 subsets, 5 intentional analogues), 60 root runtime exports and 23 supported
  ndarray members. These counts are not NumPy coverage percentages.

### Exact local G archives and installed checks

G is based on the dirty checkout at `5d1616bc035dfc9f47e62094cb157bf16747aa08`.
It is a local engineering artifact, not a clean candidate or A3/A4 bundle.
New native and scalar/SIMD/relaxed-SIMD Wasm builds were made, followed by TS.
Wasm used cached matching wasm-bindgen with `--no-install`; wasm-opt was skipped,
not represented as a normal optimized release build.

Archives in `target/product-20261026-g-float32/archives/`:

| G archive | SHA-256 |
| --- | --- |
| Root | `2f1938f85a074100652f4d70987f2d871f624ba1940259a5297973172f4355f2` |
| Windows x64 native | `4c2aa7a8c2944b4b25d90978fadc4fdd277fa99aa12ad7196156b30e4e42ed8b` |

Normal offline installed receipts are under `target/product-20261026-g-float32/`,
`target/product-20261026-g-node24/`, `target/product-20261026-g-wasm22/` and
`target/product-20261026-g-wasm24/`. Each `local-consumer.json` binds exact
archives, runtime, production-source inventory and copied consumer hashes.
All four pass CJS/ESM root import, the installed Float64 workflow/owned Float32
interop smoke, 20 CSV tests, 22 persistent-batch tests and strict installed
declarations. Current packed native/Wasm smokes pass too; all three Wasm flavors
execute the compact workflow including new Float32 ownership checks.

Source validation:

| Check | Result |
| --- | --- |
| Node22 full native run | 4662 pass/22 sandbox failures; all 137 tests in the five affected files pass on exact outside-sandbox rerun. Failures were denied temporary Git/junction/rename operations, not waived assertions |
| Node24 full native, canonical isolated layout launcher | 4592 + 92 = 4684 pass, no failures |
| Node22 fresh Wasm full suite | 4580 pass, 104 expected backend-specific skips; selected relaxed SIMD, not full scalar qualification |
| Focused native Float32/API/crossval/lifetime selection | 918 pass |
| Core suite | 784 unit + 38 integration tests pass; initial sandbox Git failures pass outside the sandbox |
| Types/contracts/generated docs | Public/harness types, API/isolation, both raw adapters, Tier-1 manifest, compatibility inventory, API reference, claim markers and local links pass |
| Rust formatting/lints | fmt and workspace Clippy pass; hard-link-cache fallback warnings are environment warnings, not failures |

### Isolated ordinary export acceptance

After builds, installs and test commands finished, the one-off runner
`target/product-20261026-g-export-validation.mjs` ran all eight exact installed
controls. Reports and natural process exit statuses are retained under
`target/product-20261026-g-export-ordinary/`, including `summary.json`.
No explicit GC, sleeps, worker replacement, workload reduction or raised memory
limits were used. Every case verifies every value over all 100 alternating
100K/1M-element batches, release/transfer acknowledgements and worker exit.

| Runtime / dtype / layout | Peak sampled RSS MiB | Batch20-to100 growth MiB | Result |
| --- | ---: | ---: | --- |
| Node22 / Float32 / C | 234.7 | 30.9 | PASS |
| Node22 / Float32 / reversed | 237.7 | 40.6 | PASS |
| Node24 / Float32 / C | 259.6 | 33.4 | PASS |
| Node24 / Float32 / reversed | 259.0 | 26.6 | PASS |
| Node22 / Float64 / C | 245.3 | -34.8 | PASS |
| Node22 / Float64 / reversed | 244.9 | -21.7 | PASS |
| Node24 / Float64 / C | 278.0 | 102.1 | PASS |
| Node24 / Float64 / reversed | 266.7 | 82.2 | PASS |

Unchanged gates are <1 GiB sampled RSS and <128 MiB warm growth. Different RSS
observations are not a speed verdict or proof that a complete Float32 workflow
uses half the memory. G's original CSV/native-soak/persistent-batch **large**
campaigns were not rerun in this additive interchange packet. Their F results
remain identified as F; new G installed application correctness is recorded
separately above. Ordinary long-running Wasm acceptance remains OPEN/DESIGN HOLD.

**Next:** P5.2 numerical kernels and genuine Float32 matmul, then P5.3 explicit
Float32 modes in both applications. Current Float32 arithmetic/reduction/
statistics/matmul calls intentionally still reject `NDARX_E_DTYPE`. Neither the
planned oracle nor owned interchange closes that pipeline. No speed percentage,
publication, hosted run, independent adoption or full immutable freeze is claimed.

## P5.2 Float32 numerical pipeline

### Implementation and regression findings — 2026-10-26

P5.2 is **DONE locally**. The supported root now composes owned Float32 input ->
f32 means/std -> same-dtype broadcasting normalization -> dense rank-2 f32
matmul -> independent Float32Array output. Every intermediate dtype/byte count
is checked; this is not a Float64 pipeline with a final cast.

Implemented owners:

- `ufunc.rs`: same-Float32 binary operations, both weak-scalar orders and generic
  strided/broadcast traversal perform f32 arithmetic. Five selected unary kernels
  preserve f32 results. Stable guards/types reject mixed array dtypes.
- Private `float32.rs`, `reduce.rs`, `stats.rs`: f32 accumulation/results for all
  nine reductions and two-pass variance/std, axis keepdims, ddof0/1 and strided
  views. All-axis numbers contain f32-rounded results. No full-sized f64 input
  or statistics workspace is introduced.
- `blas.rs`: genuine SGEMM on the configured backend for same-dtype dense rank-2
  inputs, with C/F/offset/shared-storage locking. Aligned physical input spans
  borrow under guards; unaligned bytes stage only f32. Output retains an owned
  f32-to-byte copy to preserve allocator layout, so GEMM is not allocation-free.
- `stable-api.ts`, types, manifest and package smoke: coordinated bounded dtype
  promotion, numerical installed workflow and exact positive/negative type checks.
  Float32 index reductions, comparisons, joins, dot, mixed arrays and vector/batch
  matmul remain excluded. The two actual applications still default to Float64.

Two gaps found and fixed during implementation:

1. Generic/scalar arithmetic and statistics could widen to f64 despite an f32
   storage label. The new precision paths and frozen cancellation/overflow/
   subnormal expectations catch this instead of merely checking output dtype.
2. Axis reduction's accepted owning C-copy erased fast-axis precision metadata.
   A transposed 129-element cancellation case returned **0 instead of NumPy's
   18**. Carrying the original Float32 fast-axis choice across that copy fixes
   sum/mean grouping without reopening the rejected borrowed-owner design.
   Empty mean/variance/std legacy messages now normalize to `NDARX_E_VALUE`
   rather than escaping as `NDARX_E_UNKNOWN`; their deliberate empty-domain
   deviation from NumPy remains documented.

The main corpus now has **1281** cases, including **257** new Float32 numerical
cases. Those execute through the existing shared supported-root runner, including
all 110 frozen expectations, 88 bounded PCG64 seed71009 cases, pairwise block
boundaries and cancellation/layout/pipeline cases. The separate 336-case randomized
corpus/substreams are unchanged. The standalone 110-case source oracle remains
provenance, not a second count of runtime evidence. Tier-1 still has 58 operation
records (50 parity-tested subsets, 3 subsets, 5 analogues); the supported direct
selection is now 767. Root inventory remains 60 runtime exports/20 types/23 array
members, with 453 experimental exports.

### Exact H artifacts and checks

H is a dirty local artifact based on `5d1616bc035dfc9f47e62094cb157bf16747aa08`,
not an immutable release candidate or A3/A4 bundle. Native, scalar/SIMD/relaxed-SIMD
Wasm and TS builds are fresh. Wasm used cached matching wasm-bindgen with
`--no-install`, which skips wasm-opt; no release-optimized timing is claimed.

Archives in `target/product-20261026-h-float32-kernels/archives/`:

| H archive | SHA-256 |
| --- | --- |
| Root | `de6f4f739ab75428fa7860068f83c54e8ac3d14b666da017a530aa6c5ddf069c` |
| Windows x64 native | `e1b29d41aa948b6a9185d3b5f39e347e2795f7a5863fab8d68541df2e1d80ae4` |

Installed receipts are under `target/product-20261026-h-float32-kernels/`,
`target/product-20261026-h-node24/`, `target/product-20261026-h-wasm22/` and
`target/product-20261026-h-wasm24/`. All four pass CJS/ESM imports, installed
Float64/Float32 numerical/ownership smoke, 20 CSV tests, 22 persistent-worker
tests and strict declarations including mixed-dtype rejection. Packed native
smoke passes on Node22; packed Wasm smokes execute all three flavors on both
Node22 and Node24, including the numerical Float32 workflow. Forced-GC package
memory smokes are diagnostics, not ordinary Wasm acceptance.

| Source check | Result |
| --- | --- |
| Full native on Node22.22.3 | 5369 + 92 isolated layout tests = **5461 PASS** |
| Full native on Node24.15.0 | 5369 + 92 isolated layout tests = **5461 PASS** |
| Full fresh Wasm on Node22, relaxed SIMD selected | **5357 PASS / 104 expected skips** |
| Default core | 786 unit + 39 integration PASS |
| No-default core | 783 unit + 39 integration PASS |
| Allocation regressions | Eight pass, including no full input widening for dense f32 transpose GEMM and no heap scratch for scalar f32 variance |
| API/adapter/types/compatibility/docs | PASS; unchanged supported inventory, promoted dtype cells backed by actual fixtures |
| Rust formatting and workspace Clippy | PASS |

The changed `preallocated_allocations` target also passes Clippy with warnings
denied. An additional broader `cargo clippy --tests -- -D warnings` audit is
**NOT clean**: it reports 374 diagnostics in older helper/test modules, including
`expect`/unwrap/style diagnostics. It reports none in the new `float32.rs` module.
This extra audit was not silently treated as passed or fixed by weakening lints;
the existing test-style backlog remains outside this bounded numerical packet.
Raw output is retained as `target/product-20261026-h-clippy-tests.stdout.jsonl`
and `target/product-20261026-h-clippy-tests.stderr.log`.

Filesystem safety suites used the normal local environment outside the sandbox
so temporary Git repositories/junctions/atomic renames could execute. No assertions
were waived. Optional OpenBLAS/faer runtime qualification and full scalar source
freeze coverage are not implied by this portable-native/Node-Wasm packet.

### H ordinary native controls

After builds/tests/installs finished, the one-off
`target/product-20261026-h-ordinary-validation.mjs` ran **14** controls. Raw stdout,
stderr, natural exit codes, copied-harness hashes and `summary.json` are retained
under `target/product-20261026-h-native-ordinary/`. Each control passed, including
process exit after success JSON; no forced GC, sleeps, worker recycling, schedule
changes or raised limits were used.

| Control | Node22 peak / warm growth MiB | Node24 peak / warm growth MiB |
| --- | ---: | ---: |
| Original million-row CSV, ten iterations, one run per major | 698.3 / -61.6 | 771.3 / -61.8 |
| Original uninterrupted 100-batch native soak, one per major | 406.6 / 3.95 | 434.0 / 3.91 |
| Original persistent-worker 100-job schedule, one per major | 877.2 / 64.9 | 873.6 / 65.6 |
| Float32 C export, 100 batches | 226.5 / 17.9 | 250.3 / 31.8 |
| Float32 reversed export, 100 batches | 234.9 / 39.4 | 235.4 / 51.5 |
| Float64 C export, 100 batches | 246.4 / 25.3 | 276.4 / 107.4 |
| Float64 reversed export, 100 batches | 252.8 / 39.2 | 263.7 / 82.0 |

CSV uses the original input hash and accepted `transposeCopy` formula; batch
checks all 176655360 full values and 1600 summary values in one generation. The
original soak's three-file test-only closure was copied byte-identically under
the installed H package so its relative `dist/index.js` lookup selected that
installed runtime. No production package/archive bytes were altered. Per-major
harness manifests record the copied sources; workload/budget/GC policy is unchanged.

These scoped controls meet <1-GiB sampled RSS/<128-MiB warm-growth gates. They
are not a repeat of F's three-runs-per-major campaign, a stable speed comparison,
or proof that complete Float32 applications use half the memory. F/G evidence
remains separately identified. The new actual Float32 application modes and their
independent accuracy/memory/performance evidence are still **P5.3 NOT IMPLEMENTED**.

**Next:** P5.3, preserving Float64 defaults and examining Float32 accuracy on large,
high-offset and cancellation-sensitive inputs. No current NumPy speed percentage,
public publication, wider-platform acceptance, independent adoption or ordinary
Wasm lifetime closure is claimed. Wasm remains OPEN/DESIGN HOLD and axis borrowing
remains DEFERRED.

## Production readiness audit 2026-11-15

This audit reviewed the current checkout based on
`5d1616bc035dfc9f47e62094cb157bf16747aa08`, rebuilt native, scalar Wasm and
TypeScript, and tested Windows x64 with Node22.22.3. Both backends reproduce the
following supported variance failures against local NumPy2.2.6.

| Input | NumPy variance | Native and scalar-Wasm variance |
| --- | ---: | ---: |
| Float64, 100,000 copies of `1e16` | 0 | 720815104 |
| Float64, 100,000 values `1e12 + (i % 7)` | 3.99995000269413 | 5.530145090579986 |
| Float32, 10,000 copies of `1e8` | 0 | 64 |

`target/audit-numeric-repro.log` retains the constant-input results and the
NumPy version. Float64 variance uses sequential mean accumulation in
`crates/core/src/stats.rs`; the Float32 failure also propagates through
`crates/core/src/float32.rs` accumulation into variance/std. The CSV reference
in `examples/preview-consumer/analyze.mjs` repeats unstable summation. The
preprocessing projection helper accepts constant high-offset columns and
returns standardized means of one. Existing large-layout and small-oracle
tests pass while these cases fail.

| Fresh check | Result and retained output |
| --- | --- |
| Native suite | 5,461 passed, `target/audit-native-tests-unsandboxed.log` |
| Scalar-Wasm suite | 5,357 passed and 104 expected skips, `target/audit-wasm-tests.log` |
| Default Rust core | 786 unit and 39 integration passed, `target/audit-rust-tests-unsandboxed.log` |
| No-default Rust core | 783 unit and 39 integration passed, `target/audit-rust-scalar.log` |
| Rust formatting and configured workspace Clippy | Passed, `target/audit-format.log` and `target/audit-clippy.log` |
| API, public/harness types, adapters, runtime, compatibility, documentation | Passed in the audit |
| Packed native and scalar-Wasm consumers | Passed, `target/audit-package-native.log` and `target/audit-package-wasm.log` |
| Production npm audit | Zero findings, `target/audit-npm-runtime.json` |
| Full npm audit | 11 affected dependency entries, two critical, three high and six moderate, `target/audit-npm-all.json`; existing CI high-severity gate fails |

Initial sandboxed package/Git-fixture checks encountered filesystem permission
errors. Reruns with normal cache and temporary-directory access passed. Source
consumer tests passed 41 cases with one installed-only skip; packed consumer
runs exercised the installed application checks. The November audit covered
Node22 and scalar Wasm. Node24 and long-running memory conclusions use the
separately dated H receipts above. All 170 H production-source hashes and both
retained package hashes matched at audit time.

Additional findings include the rejection of stepped views by supported
`copy`, `flatten` and `ascontiguousarray`, and safety workflow path filters that
omit binding-only changes under `src/` and `crates/wasm/`. Numerical repair,
P2.5 materialization and P4.0 maintenance are specified in the implementation
guides. Wasm large-job memory and current comparative performance remain open.

**Disposition.** P2 statistics and P5.2 numerical acceptance are REOPENED.
Prior implementation and receipts are retained. The revised plan places
numerical repair before P5.3 application work and final preview qualification.
The audit and plan update establish pending work; successor implementation,
runtime evidence, external use and release qualification are still required.

## Code and plan review 2026-12-12

**Scope.** Dirty Windows x64 checkout based on
`5d1616bc035dfc9f47e62094cb157bf16747aa08`. Focused probes used the existing
checkout build and [H installs](#p52-float32-numerical-pipeline), Node
22.22.3 and 24.15.0, and local Python with NumPy 2.2.6. No rebuild, full
Rust/JS matrix, repeated memory campaign, controlled timing or hosted work.
Before the documentation edits all 170 recorded H source hashes, 14 example
hashes and both archive digests matched. All 204 root and five platform files
checked in H's normal Node 22 install matched their archives. The checkout
native and scalar-Wasm binaries differ from H. The checkout build reports a
null source identity. These results characterize the observed bytes.

The [five focused test files](implementation/07-numerical-correctness.md#focused-implementation-gate)
passed 1,157 tests in each of four runs using `scripts/run-vitest.mjs`, with
and without `--force-wasm`, on Node 22 and 24. The generated source identity
was unchanged. On Node 22 the API, adapter, runtime, public and harness type
checks and compatibility validation passed. The probes below exercise gaps
in those existing tests.

| Checkout file | SHA-256 |
| --- | --- |
| `dist/index.js` | `eb858ae344bc624a3d6804ac3bbee8abd6e5441e68b009e06080978f1523baba` |
| `ndarx.win32-x64-msvc.node` | `a3c53162e8ff469b6b891187f9d79d8a8c4127b4d8a61aa5c81ddc32bc00fffb` |
| `wasm-dist/ndarx_wasm_bg.wasm` | `5195b138382afa86a4de938094b89309f7f3d734e61e717c10797f7a1583f1b9` |

### Numerical compatibility and usefulness

Both majors reproduced all three [November global variances](implementation/07-numerical-correctness.md#reproduce-the-three-audit-cases)
on checkout native/scalar Wasm and retained H native/relaxed SIMD. H's
root-only installs also selected relaxed SIMD. `NDARX_FORCE_WASM=1` bypasses
native loading. It does not pin the flavor.

Repeat the following probes using the supported root. For each column case,
construct a C-order `[rows, 8]` matrix with the indicated value in every column
of row `i`. Use axis 0 and population variance. Compare to NumPy with the same
dtype and strides and independently compute spread about a small origin.

| Case | ndarx | NumPy 2.2.6 here | Independent answer |
| --- | ---: | ---: | ---: |
| Float64, 100,000 rows of 1e16, column variance | 720815104 | 720815104 | 0 |
| Float32, 10,000 rows of 1e8, column variance | 46343544 | 46343544 | 0 |
| Float64, 100,000 rows of `1e12 + (i % 7)`, column variance | 5.530145090579986 | 5.530145090579986 | 3.9999499975 |
| Float32, 100,000 rows of `1e6 + (i % 7) * .125`, column variance | 195974.59375 | 195974.59375 | 0.0624992187109375 |
| Float64 vector `[1e16,1,-1e16,2,3,4,5,6]` repeated 32 times, sum / mean | 448 / 1.75 | 640 / 2.5 | 672 / 2.625 |

The two constant column cases and cancellation case ran across the above
backend/major combinations. The two varying column cases ran on checkout
Node 22 native and scalar Wasm. For cancellation, `nansum` returned 448 and
`nanmean` returned 2.5 despite no NaNs. On `[+0, -0]` Float64 `min` and `max`
returned +0 while the pinned oracle returned -0. The runner distinguishes
signed zeros. Treat reduction order, tie handling and application accuracy
as separate questions. The manifest lists both dtypes for `variance` and `std`
but their `support.layouts` text names only Float64.

**Float32 feasibility probe.** On checkout Node 22 native, call
`generateRequest(1000000, 8, 8)` from the batch example. Convert both arrays to
Float32, import them with `fromFloat32Array`, then use the existing formula
`matmul(divide(subtract(x, means), scales), w)`. Only the inputs to mean/std
and their axis changed in the second trial.

| Statistics input | Last mean (exact 70) | Largest absolute projection error in the first four rows × eight outputs |
| --- | ---: | ---: |
| `x`, axis 0 | 71.04130554199219 | 0.02600511498151048 |
| `x.T.copy()`, axis 1 | 70 | 1.2706622753988484e-7 |

NumPy reproduced both means. The [analytic four-pattern formula](implementation/03-workers-and-lifetime.md#p3a3-validate-installed-behavior-and-uninterrupted-lifetime)
supplied expected projections. This is a single layout experiment with a
32,000,000-byte additional input copy. It does not establish app support,
full-output accuracy, speed or peak memory. It is distinct from the existing
CSV transpose copy **after** standardization.

### Application and delivery checks

**Installed reproduction.** All 42 existing example tests passed in each of
the four retained H consumers on both Node majors (native and root-only
relaxed SIMD). Each consumer's example files matched its receipt. In every
install, `node run-worker.mjs <csv> 1 <tier>` accepted a 100,000-row CSV with
all eight fields equal to `1e16`. It returned population std 26848 for the
first channel and correlation 1 for the first two channels. The report showed
**`maximumError: 0`** because the reference made the same error. The input should
have been rejected. To reproduce, write the standard header followed by rows
`0` through `99999` with eight literal `,1e16` fields per row, UTF-8 without
BOM and CRLF after every line. The temporary fixture's SHA-256 was
`32f900af26e6f3a380ba756dc62420a0ae0004e9dc46669a2f195226e611fc21`.

- On each Node major, checkout native and forced scalar Wasm, the source
  example tests passed 41 with one installed-only skip. With a `[100000,8]`
  Float64 input filled with `1e16`, CSV `referenceStatistics` gave std 26848,
  `runPreprocessProjection` produced standardized means of 1, and a real
  `BatchClient` with `generateRequest(100000,8,2,'summary')` and constant
  values returned projected means `[0,0.125]`. Making only column zero constant
  also succeeded in full mode. All should reject constant columns.
- On both majors with real native workers, submit one `generateRequest(4,2,1,'summary')`,
  then synchronously submit another whose `values` getter submits a third
  ordinary request with `timeoutMs: 90` and returns the original values. The
  first and outer jobs resolved. The nested promise remained pending after
  `close()` and 120 ms, with both slots empty. In `client.mjs`, `submit` checks
  capacity before `inspectRequest` invokes the getter and overwrites the
  nested pending job afterwards. Its timeout no longer finds either slot.
- The checked view `arange(10).getItem('::2')` still hit `NDARX_E_VALUE` on
  `copy`, `flatten` and `ascontiguousarray` on checkout Node 22 native and scalar
  Wasm. All three facade paths require C/F contiguity.
- Root `npm audit --omit=dev --audit-level=high` exited 0 with zero entries.
  `npm audit --audit-level=high` exited 1 with 12 affected entries (3 critical,
  3 high, 6 moderate). Cargo audit 0.22.2 using the [existing policy](implementation/04-preview-and-release.md#p40-repair-dependency-health-and-safety-coverage)
  exited 1 with 20 vulnerability findings and three denied warnings in the
  root lock (329 dependencies). Both advisory queries used normal registry
  and cache access after sandbox restrictions. These counts describe the
  lockfiles. They do not establish reachability in a default installed runtime.
- `prepare-local.mjs` copies examples separately and hashes them. Its source
  filter omits `build-support/build_identity.rs`, and Git ignores this machine's
  `.cargo/config.toml` containing `target-cpu=native`. The 170 hashes alone
  cannot establish the build flags or portability of a release.

**Disposition.** The queue now separates focused repair from final acceptance
on one integrated source. P2.3–2.4, P3a and P5.2 retain their implementations
and need fresh affected evidence. No defect was fixed by this review.

## Numerical repair 2026-12-12

**Local Windows x64 implementation evidence.** The checkout is dirty at
`5d1616b` and includes untracked sources. The local x86_64 Cargo configuration
sets `target-cpu=native`. Release portability, clean build identity and
performance remain unverified. The [repair guide](implementation/07-numerical-correctness.md)
owns the regression inputs.

Before editing the kernels, a fresh native consumer under `target/numeric-red`
used the retained H archives and the new bounded CSV tests. Both constant
cases succeeded when they should have rejected. The valid alternating
`1e16` and `1e16 + 2` input reported a mean of `10000000000026850`.
The five focused Vitest files had 17 failures on each backend on Node 22.
The real persistent worker also accepted the constant request. The controlled
nested submission test ended with a promise still pending.

| Supported-root result | Before | After on native and scalar Wasm | Independent interpretation |
| --- | ---: | ---: | --- |
| Float64 variance, 100K copies of 1e16 | 720815104 | 0 | Constant |
| Float64 variance, 100K samples at `1e12 + i % 7` | 5.530145090579986 | 3.99995000269413 | Centered variance 3.9999499975 |
| Float32 variance, 10K copies of 1e8 | 64 | 0 | Constant |
| Repeated cancellation sum / mean | 448 / 1.75 | 640 / 2.5 | NumPy order matches. Exact arithmetic gives 672 / 2.625. |
| Float64 constant repeated over eight columns, axis 0 | 720815104 | 720815104 | The sequential column result agrees with NumPy. Applications must reject the data. |

The independent CSV reference uses compensated arithmetic on translated
values. Application code checks represented variation and finite positive
scales. CSV and batch translate their own buffers before reducing. The owned
projection recipe uses a supported broadcast subtraction. All three reject
both constant regressions and handle a midpoint between adjacent represented
values. The batch client rejects a nested submission before reading its
payload. Invalid numerical requests leave queued work on the same generation.

### Verification and package identity

- Ran `python tests/crossval/generate_crossval.py` twice with NumPy 2.2.6.
  The 1281, 336 and 110 existing records were byte-stable. Seventeen
  additional compact recipes retain NumPy and centered reference values.
- Ran `cargo test --locked -p ndarx-core` with default features and with
  `--no-default-features`. **826 / 823 passed** including allocation, shape,
  ownership and identity checks. Both configurations passed the four
  `sum_dispatch` example tests. Formatting and both configured Clippy checks
  passed. The identity tests required normal Git access.
- Serialized `npm run build:rs`, `npm run build:wasm` and `npm run build:ts`.
  Wasm packaging required access to the local tool cache. Node **22.22.3**
  and **24.15.0** each passed **1600 tests** on native and forced scalar
  Wasm via `node scripts/run-vitest.mjs` with and without `--force-wasm`.
  This selection adds `float32-interop`, `alpha-direct-evidence`,
  `tier1-compatibility-manifest`, `randomized-alpha-corpus`,
  `alpha-randomized-crossval` and `alpha-fixture-runner` to the five
  [focused files](implementation/07-numerical-correctness.md#focused-implementation-gate).
  Node 22 separately passed all 1362 broad cross-validation tests per
  backend. The workflow diagnostics passed 15 tests including the analytic
  preprocessing reference. No timing comparison was made.
- Source example runs on all four combinations passed 48, skipping four
  installed-only cases. Used `examples/preview-consumer/prepare-local.mjs`
  with `--pack` once, then `--root-archive` and the matching `--native-archive`
  only for the other native install. The four consumers under
  `target/numerical-20261212-{native22,native24,wasm22,wasm24}` each passed
  **24 CSV + 28 batch tests, no skips**, installed smoke and strict declarations.
  Both root-only installs selected scalar Wasm naturally. Each million-row
  test checks all 8M full values or all summary vectors. A separate installed
  `preprocess-worker.mjs` check in each consumer gave eight zero standardized
  means and first projection `[-3.125,-3.125]` after both rejections.
- The `local-consumer.json` files bind the application files separately from
  the archives. The two example READMEs were updated after these runs.
  The separate projection test copied `preprocess-worker.mjs` and
  `preprocess-contract.mjs` into `consumer/projection-test`. This is a
  local working record. Repeat with the reviewed closures at freeze.

| Artifact | SHA-256 |
| --- | --- |
| Root archive | `9ed1d45e0729032d0290cbec6924ddf71a24e097398675bc0a23617a0b12c1b9` |
| Windows x64 archive | `f6cbb65bc165996fd0986797ee2db49bea2bf77f58b946afd05b591a7b01e226` |
| Native binary | `a89bddfbbd2db697ff8376bf0345c6228c4202c1351f3117805f2650e9ca829c` |
| Scalar Wasm | `101acf31c2ad80a8b38a340b75dcc6c9e30b15ab84c94e29f5d18fffa79d38eb` |

### Ordinary native checks after repair

The local driver `target/numerical-20261212-controls.mjs` reused the H
checks with fresh paths. It verified the original million-row input hash,
installed files, archive hashes and harness copies. All **14** processes
exited successfully without forced GC. The CSV retained `transposeCopy`
and its maximum error over ten iterations was `5.30e-13` or less per major.
The 100-job batch schedule verified 176,655,360 full values and 1,600 summary
values on one worker generation per major. The unchanged limits are below
1 GiB sampled RSS and below 128 MiB warm growth. Raw outputs and hashes live
under `target/numerical-20261212-controls/`.

| Control | Node 22 peak / growth MiB | Node 24 peak / growth MiB |
| --- | ---: | ---: |
| CSV | 687.59 / −62.25 | 770.65 / −62.87 |
| Native 100-batch soak | 425.47 / 4.23 | 409.57 / 3.83 |
| Batch worker | 753.54 / 18.09 | 772.97 / 6.96 |
| Float32 C export | 221.18 / 15.88 | 255.49 / 42.92 |
| Float32 reversed export | 221.14 / 37.89 | 235.25 / 49.52 |
| Float64 C export | 244.23 / −38.22 | 276.95 / 46.92 |
| Float64 reversed export | 245.62 / −23.17 | 271.26 / 85.89 |

The full release suites, fresh process parity on reviewed source, hosted
validation, explicit Float32 application modes, independent adoption and
ordinary repeated Wasm acceptance remain open.

## Float32 application workloads 2026-12-12

**P5.3 passed locally.** The two examples default to Float64 and accept
explicit Float32. The retained Windows engineering route uses [worker limits](runtime-support.md#node-targeted-wasm)
for fallback. See [test commands and budgets](testing.md#application-precision-controls).
The inputs were the actual generated 1,000,000 × 8 batch with eight outputs
and the original million-row CSV, SHA-256
`2113857c329ae4cd5cbad2781284f02d344ecf7c7d11af4b4bf121985adf638e`.
The CSV's maximum input rounding was 6.104e-5. Batch inputs were exact.

### Formula selection

Before integration, Node 22 native direct axis 0 returned 71.04130554
for the batch's last mean of 70. Maximum projection error was 0.02601.
Direct CSV standardized error reached 0.14403. Reducing contiguous rows
of a transpose copy fixed the batch alone. The unshifted CSV still missed
941,419 checks with standardized errors up to 7.522e-6 near zero.

The December 12 formula subtracted each column's first observation in the
worker's owned typed array, used a transpose copy for contiguous statistics
and standardized in the original orientation. It kept the CSV product
transpose copy and used contiguous projected statistics in batch summary mode.
See the [December 16 update](development.md#preprocessing-at-extreme-scales)
for the current centering step. The earlier
formula passed before and after integration on both Node versions, native
and forced scalar Wasm. The independent probes checked every standardized
and projected value, all 32 summary entries and the full correlation matrix.
The following are maximum absolute errors across those probes.

| Workload | Mean bias in std units | Scale | Standardized | Output |
| --- | ---: | ---: | ---: | --- |
| Batch | 0 | 4.683e-7 | 7.567e-8 | Projection 1.271e-7, summary 6.820e-7 |
| CSV | 2.638e-7 | 2.204e-7 | 4.223e-7 | Correlation 1.515e-6 native, 2.349e-6 scalar Wasm |

### Installed coverage and ordinary controls

Windows x64, Node 22.22.3 and 24.15.0. Both majors passed 26 CSV and
38 batch tests per configuration with native, root-only scalar fallback
and forced scalar Wasm with native present. On Node 22 both packed smokes
passed. The P5 numerical and compatibility selection passed 1,879 tests
on each backend. Source application runs passed 59 and skipped the five
installed-only cases. All installed suites ran without skips.

Receipt directories `target/p53b-{native,wasm}{22,24}` bind
14 consumer files per install. The examples are outside the package.
The root and Windows native archive SHA-256 values were respectively
`5e833af63e4b22ba33c99a39285d958dd498d1739acdd1a37fffcbed02227e62` and
`f6cbb65bc165996fd0986797ee2db49bea2bf77f58b946afd05b591a7b01e226`.
The earlier `p53a` engineering set preceded README corrections and added
Wasm boundary regressions. Its controls are separate. The figures below
use only the rebuilt `p53b` installs. All recorded source, archive and
consumer hashes matched on recheck.

One ordinary native run per cell, no forced collection, no added waits
or recycling. CSV ran ten iterations, checking eight means, eight scales
and 64 correlations each time. Float32 used at most 13.83% of any budget.
Batch ran 100 jobs including 20 million-row requests on one worker,
checking 176,655,360 full values and 1,600 summary values per run.
Returned bytes fell from 1,413,255,680 to 706,627,840. CSV input storage
fell from 64,000,000 to 32,000,000 bytes. Growth compares CSV iterations
10 and 3 or batch jobs 100 and 20.

| Node | Task | Float64 peak / growth MiB | Float32 peak / growth MiB | Elapsed seconds Float64 / Float32 |
| --- | --- | ---: | ---: | ---: |
| 22 | CSV | 698.8 / −1.6 | 484.7 / −1.4 | 3.43 / 3.90 |
| 24 | CSV | 771.3 / −1.6 | 554.5 / −1.7 | 2.51 / 2.55 |
| 22 | Batch | 835.2 / +85.1 | 527.6 / +28.4 | 22.40 / 29.84 |
| 24 | Batch | 805.8 / +23.8 | 553.5 / −8.4 | 20.23 / 24.36 |

All eight runs stayed below 1 GiB sampled RSS and 128 MiB warm growth.
Float32 reduced observed peak RSS. Both batch runs took longer despite
lower summed worker compute and export times (3.88 to 3.07 seconds on Node
22 and 3.83 to 3.03 on Node 24). The schedule includes input generation,
admission, copying, validation and verification that can overlap worker
execution. Do not infer a cause by subtracting the stage totals. The
extra statistics copy alone costs 32,000,000 bytes at one million × eight.
Profile the stages under controlled conditions before drawing conclusions
about speed. Raw local outputs are in `target/p53b-controls{22,24}` and
`target/p53a-proof-*.json`. This dirty checkout based on `5d1616b` includes
untracked inputs and local CPU flags. Repeat on the reviewed P4.1 source.
SIMD flavors, general Wasm lifetime, independent users and public distribution
remain outside this result.

## Views and dependency repair 2026-12-13

P2.5 and P4.0 have local engineering evidence on the dirty checkout based on
`5d1616b` with local CPU flags and null build identity. See the
[reproduction commands](testing.md#view-and-tooling-regressions) and
[execution queue](../plan.md#execution-queue). Portable release qualification
remains open.

### View behavior

Three new regressions failed on the old layout guards. Both adapters now
use checked fallible allocation to materialize strided views. A stepped
ten-element range can be converted and reshaped into a five-row column.
Direct strided reshape still fails. NumPy 2.2.6 generated 36 new cases across
both dtypes, three operations and six layouts. The four cross-validation
artifacts reproduced byte for byte. Tests verify source metadata, identity,
independence, empty views and zero strides.

The diagnostic catalog classified some supported arithmetic, copies and
matrix products as unavailable. Its expanded native scan exposed calls to
an experimental slice method. Fixtures now use public `getItem` to build
the same physical layouts. The 90-case Rust and JS catalogs agree. Existing
reports retain their previous coverage.

### Dependency paths and safety

- Before repair, production npm had zero findings, full npm had 12 and
  RustSec had 20 vulnerabilities plus three denied warnings. After clean
  installation both npm audits reported zero. The strict RustSec audit
  passed on 208 dependencies with the same two reviewed exceptions.
- Vitest and both coverage providers moved from 3.2.6 to 4.1.12. Vite moved
  from 6.4.3 to 6.4.6. A Vite 7 trial required Node 22.12 or later on the
  22 line. The final lock preserves the full Node 22 range. npm 10 failed
  during a migration dry run. The Node 24 npm CLI generated the lock and
  npm 10 verified it with `npm ci` on Node 22.
- Cross-target Cargo inspection traced ocipkg, chrono, rustls, rustls-webpki,
  webpki-roots, serde_json and url to the unused ndarray-linalg → lax →
  intel-mkl-src build chain. The legacy `mkl` flag preserves the existing
  nalgebra fallback and reports it accurately. No kernel called MKL.
  Removing that chain also dropped proc-macro-error2.
- The system OpenBLAS build graph retained OpenSSL and webpki-root-certs.
  Rustix was also reachable through tempfile in the proptest graph.
  Targeted updates selected openssl 0.10.82, openssl-sys 0.9.118,
  webpki-root-certs 1.0.12, rustix 1.1.6, linux-raw-sys 0.12.1 and
  libc 0.2.191. Windows lacked vcpkg. In a disposable Linux container with
  Rust 1.95.0 and Debian system OpenBLAS, 784 core library tests passed.
- Both safety triggers include `src/**` and `crates/wasm/**`. Tests
  check binding-only changes, Miri and ASan core commands and full suite
  selection. CI checks the loaded tier outside the native-only skip guard.
  CI and scheduled dependency jobs enforce the local RustSec warning policy.
  Hosted CI, Miri, sanitizers and fuzz campaigns were not run locally.

### Local verification

- Both locked Rust core suites passed, including allocation and placement
  controls. The expanded storage suite passed all nine tests with and without
  default features. Workspace checks, faer, the legacy selector, Clippy
  and formatting passed.
- Rebuilt release native, scalar Wasm and TypeScript. Node 22.22.3 passed
  5,552 native tests including 92 exhaustive layout checks. Forced scalar
  Wasm passed 5,448 with 104 native-only skips. Node 24.15.0 passed the
  11-file migration selection with 2,292 native and 2,280 scalar Wasm passes
  and 12 native-only skips. On both majors separate processes agreed across
  791 direct and 336 randomized fixtures, eight ownership observations and
  five normalized errors.
- The migration exposed a stale documentation count, Vitest suite mocking
  incompatibility and broader benchmark discovery. Registration now takes
  a collector. Both majors passed 31 launcher and discovery checks.
  The diagnostic tooling suite passed 561 checks with two platform skips.
  The comparison suite passed 64 with one platform skip. A one-shot 1M sum
  smoke selected one case. No speed conclusion follows.
- Windows installs `target/d13-{native,wasm}{22,24}` used one root archive
  and the native archive only for native installs. Each passed CJS, ESM,
  strict declarations, the view smoke, 26 CSV and 38 batch tests without
  skips. Recorded source files, 14 consumer files per install, archives and
  native binaries matched on recheck. Both additional packed smokes and
  package layout verification passed.

Root archive SHA-256
`5178b1dc59fcaa13ddcb886a2c5b3ae588d923e74ddcba021a4fd811336822d1`.
Windows x64 archive SHA-256
`a6222bdc78d7328d407c858828a6785250a490ad1792ae73a9fb85a0cb2fd2f4`.
Repeat the complete memory, flavor and installation matrix at P4.1.
