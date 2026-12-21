# M0–M3: answer performance questions without inventing evidence

Read [the common guide](README.md). These cards accompany P0/P1 and later product
packets. They do not require hosted A4 and cannot produce protected A4 evidence.
Do not run timing alongside builds/tests/installs or alter user services.

Prepare the environment and cases alongside correctness work. Use the
[current queue](../../plan.md#establish-where-ndarx-earns-a-place-in-node)
to select a qualified package pair. The [A3 pair](../alpha-candidate-evidence.md#a3-successor-c1c239d)
supersedes the Windows preview for new local comparisons. Record the runner
revision separately, especially when using the development harness against
packages built before that harness existed.
Do not time outputs that failed correctness or ordinary memory. A prior build
that returns incorrect results cannot be the speed baseline for that task.
Use an absolute result or a valid peer where available.

Keep three questions separate.

- Use the current eight-case runner for operation throughput. It does not
  measure variance, normalization or end-to-end worker behavior.
- Use `workflow-cases.mjs` and `workflow-adapters.mjs` for matched Float64
  diagnostics with numpy-ts and plain TypedArrays. First challenge
  `preprocessOracle` with the large-offset cases from [the repair](07-numerical-correctness.md).
  Do not allow two naive reductions to validate each other.
- Use the installed CSV and batch applications themselves for Float32 versus
  Float64 comparisons. Capture the cost of each copy, dtype conversion, actual
  payload/transfer bytes, output mode, worker lifecycle, peak RSS and warm
  growth. Keep oracle time separate. The development runner at `890b4d6`
  adds [seven explicit Float32 cases](../benchmarking.md#float32-and-retained-native-packages)
  for ndarx and Pyodide. Its numpy-ts and plain TypedArray adapters remain
  Float64-only. Record unmatched comparisons as unavailable.

## M0 Prepare exact installed inputs and identify the runner

The [P4.1 installed control](../developer-preview.md#windows-qualification-6f8c108) used the current NumPy 2.5.3 environment. Preserve these staging steps for successors.

1. Resolve A/B archives and input hashes from P0. Install into separate fresh
   consumers. Validate correctness and actual backend first.
2. For the operation runner, use a **disposable benchmark consumer** with the
   exact installed native binary colocated below its ndarx package root. Normal
   npm installation puts it in a sibling platform package; `comparison-report`
   rejects a loaded `.node` outside `--package-root`.
3. Reuse staging behavior in
   `scripts/benchmark-retained-package.mjs::prepareInstalledConsumer` and identity
   helpers in `scripts/artifact-provenance.mjs` /
   `benchmarks/local-diagnostic-runtime.mjs::snapshotLocalDiagnosticSource`.
   If needed, extract a small local staging path; do not forge release provenance.
   Verify original/copied binary hashes and record the adapted diagnostic layout.
   Never modify the accepted consumer, original archives or embedded identity.
4. The staged root must include `package.json`, generated `index.js`,
   `dist/{index,experimental}.js`, `wasm-dist/` and required file closure. The
   repository checkout itself is not a valid installed `--package-root`.
5. Record Node executable/version, CPU/OS, backend/flavor, thread environment,
   input/JS/native/archive identities, source dirtiness and observed host load.
   Dirty builds retain null clean-source identity. Compiler environment captured
   by the collector is not proof of artifact compile flags.

Choose the correct existing runner:

| Purpose | Current owner and constraints |
| --- | --- |
| Current eight-case NumPy scorecard | `comparison-report.mjs --manifest benchmarks/comparison-cases-current.json`; NumPy2.5.3 profile; local installed root supported |
| Historical selected operation runner | `npm run bench:local`; hardwired historical manifest/NumPy2.2.6; no `--manifest` option |
| Peer/application diagnostics | `workflow-diagnostics.mjs` supports `--local-package-root` for local diagnostics. Retained mode requires the package root and release provenance. |
| Offline operation A/B comparison | `compare-local-reports.mjs`; accepts operation report schema, not workflow JSON |

Keep correctness NumPy2.2.6, historical comparison2.2.6 and current comparison2.5.3
environments distinct. Use exact requirement files and lock peer versions. A
version refresh is a separately labeled experiment, not an overwritten baseline.

Exit: staged package identity and the intended runner/profile are unambiguous.

## M1 Local installed workflow mode

**Status (2026-10-26): DONE locally — explicit local installed selection and identity/conflict/tamper tests; retained checks unchanged.**

Implemented 2026-10-26: `--local-package-root` is now an explicit diagnostic mode.
The retained `--package-root` still requires `--release-provenance`; those flags
have not been weakened. The steps below retain its implementation/acceptance
contract for future edits. Validation/results live in the preview record.

Owners: `benchmarks/workflow-{diagnostics,worker,adapters}.mjs`, their existing
tests, and `local-diagnostic-runtime.mjs` helpers/tests.

1. Extend existing argument parsing with an explicit local mode, mutually
   exclusive with the retained root/provenance pair. Preserve existing checkout
   diagnostic and retained modes; invalid combinations fail before measurement.
2. Reuse `snapshotLocalDiagnosticSource` and `createWorkflowAdapters({packageRoot})`.
   Bind every subprocess and owned worker to the selected absolute root and
   identity. Validate loaded bytes; reject ambient checkout fallback and runtime
   file changes during a run. Do not accept a forged clean revision.
3. Record mode and diagnostic provenance in the existing report schema while
   keeping `claimEligibility: false`. Do not weaken retained provenance readers,
   alpha evaluators, source freshness or archive-set requirements.
4. Add parser/conflict/path/identity-tamper tests, plus a bounded installed-root
   integration case proving parent, child and owned worker select the same
   package. Preserve every retained-mode rejection case. Do not add another runner.
5. Update runner help and `docs/benchmarking.md` / owning performance docs with
   the exact implemented flag. Change this guide if the chosen name differs.

```powershell
node --test benchmarks/workflow-diagnostics.test.mjs benchmarks/local-diagnostic-runtime.test.mjs
```

Exit: explicit local installed mode works with current byte identity, tests fail
on conflict/fallback/tamper, and retained checks remain strict. No timed result is
needed to establish this plumbing; correctness is required before M2.

## M2 Run one bounded current measurement campaign

**December 16 development install.** The [operation control](../benchmarking.md#timing-control-on-16-december)
failed the range screen. The [December 18 retry](../benchmarking.md#operation-timing-retry-on-18-december)
also failed. Preserve both pairs and stop timing for this campaign.
The [untimed memory cases](../benchmarking.md#installed-preprocessing-memory)
include the current conditioning step. Once timing is eligible, prefix
the three workflow IDs below with `conditioned-` for the current recipe.
Keep the two round trips, join and historical workflow results separate.

**P4.1 A/A inconclusive.** The repaired candidate’s diagnostic pair exceeded the 10% range limit on ndarx Add100K and the 5% deviation limit on Float64Array Add1M. Both reports are retained. Timing stopped. Use the procedure below for a new campaign only after conditions change.

The [December peer review](../node-readiness-2026-12-14.md#what-the-raw-rounds-show)
also found that all 13 development comparisons exceeded the range limit.
Start the next campaign with a documented change in host conditions and
the same-artifact control below. Keep protected observations and release
validation separate from these local decisions.

**December 14 installed preflight passed.** The [untimed checks](../node-readiness-2026-12-14.md#installed-comparison-preflight)
used the A3 consumer at `c1c239d`. Run operation commands from that checkout.
For the six-case workflow command below use the development harness at
`9b9f9d0` or a reviewed successor. The frozen harness lacks the round-trip
cases. Always pass the same absolute installed package path. Four load
checks prevented starting the control. No timing attempt was used.
Resume on a quiet host after recording the change in conditions.

First run untimed current-profile preflight; it cannot also take `--output`:

```powershell
$Python = '<absolute-current-profile-python.exe>'
$PackageA = '<disposable-A-consumer>\node_modules\ndarx'
$PackageB = '<disposable-B-consumer>\node_modules\ndarx'
node --expose-gc benchmarks/comparison-report.mjs --manifest benchmarks/comparison-cases-current.json --python-bin $Python --threads 1 --preflight
```

The runner's declared timing GC policy is separate from ordinary no-GC memory
acceptance; never use this command as a memory-soak pass.

One current operation report command (fresh output every time):

```powershell
node --expose-gc benchmarks/comparison-report.mjs --manifest benchmarks/comparison-cases-current.json --package-root $PackageA --python-bin $Python --threads 1 --target-ms 150 --rounds 12 --warmup 3 --output <fresh-a1.json>
```

Cases are Add100K/1M, sum100K/1M/10M, concatenate2x100K and matmul256/512.
Use repeated `--case` only for a declared targeted diagnostic; the full scorecard
needs all eight. `--quick` is smoke, not acceptance. Current runner uses singular
`--warmup`. `bench:local --mode quick` is a different historical-profile command.

Schedule and stop rules:

1. One same-artifact A/A control. If invalid/noisy, allow one retry only after an
   observed condition changes. Otherwise mark timing INCONCLUSIVE and stop timing.
2. For a current absolute scorecard, collect at least three fresh-process reports
   for the selected artifact. For an A/B change, use a counterbalanced sequence
   such as A1,B1,B2,A2,A3,B3 (three observations each). Do not discard slow runs.
3. Demand matched contracts/configuration and the plan's stability limits:
   median absolute deviation <=5% of median and full observed range <=10% of
   median for the compared quantity; evaluate both ndarx and peer observations.
   Existing stricter retained rules are not weakened. Noisy cases remain visible.
4. Never combine differing Node/backend/thread/dtype/input/output cases into one
   ratio. Check known large Add/sum/concatenate/matmul controls as well as the target.

After the same-artifact control passes, start the local workflow comparison
with these matched Float64 cases. Keep the transfer and join cases alongside
the complete workflows so that a copy cost can be distinguished from a
calculation cost. Use a fresh destination outside the checkout.

```powershell
npm run bench:workflow -- --local-package-root $PackageA `
  --implementation ndarx-stable --implementation numpy-ts --implementation typedarray `
  --case roundtrip-100k --case roundtrip-1m --case concatenate-2x100k `
  --case preprocess-inline-100k --case batch-full-inline-1k --case batch-summary-inline-1k `
  --processes 3 --rounds 6 --warmups 3 --target-ms 75 `
  --output "$env:TEMP/ndarx-workflow-$([guid]::NewGuid()).json"
```

Existing workflow flags use plural `--warmups`, minimum three `--processes`,
complete Williams-cycle `--rounds`, `--profile smoke|full`, repeated `--case` /
`--implementation`. There is **no `--threads` option**. Set/record the same
explicit environment before both versions, using keys from
`benchmarks/environment.mjs::BENCHMARK_THREAD_ENV_KEYS`; unset/inherited is a
different profile. Do not pretend the runner pins threads for you.

Current `preprocess-inline-*` exports a full projection internally but returns
only its first row. It is not a full-output benchmark. P3a added separately named
`batch-{full,summary}-{inline,worker}-1k` cases in existing `workflow-cases.mjs`
and `workflow-adapters.mjs`, with complete independent oracles. Their plumbing
is implemented, but they have no accepted timed verdict. Include ingress, compute,
export and transfer consistently across ndarx/numpy-ts/TypedArray peers.
Measure the installed persistent client separately. A fresh worker per
call pays startup costs on every request. Neither that case nor the inline
case measures steady-state service latency.

## M3 Interpret, decide and preserve the result

**Status (2026-10-26): DONE for the bounded prior attempt/decisions only, not for a speed verdict — allocation gain retained, CSV view switch rejected, failures preserved; current H ratios remain unknown.**

Use existing offline comparison for operation reports:

```powershell
npm run bench:local:compare -- --before <a1.json> --after <b1.json> --output <fresh-pair-verdict.json>
npm run bench:local:compare -- --before <a1.json> --before <a2.json> --before <a3.json> --after <b1.json> --after <b2.json> --after <b3.json> --output <fresh-set-verdict.json>
```

It accepts one pair or equal groups of 3–32 distinct reports, **not two pairs**.
For a single A/B/B/A block report its two pair verdicts separately, or collect
the third balanced pair. Never pass workflow JSON to this comparator.
Exit0 means no ndarx warning, exit1 stable >10% regression, exit2 invalid/
incomparable/inconclusive. Exit0 alone does not prove NumPy stability or a claim.
The generic comparator does not enforce this plan's fixed 10% range ceiling.
Explicitly inspect each row's `before.rangePercent` and `after.rangePercent`
and the corresponding peer observations; require <=10% for the claim, even if
the comparator exits0. Apply the 5% MAD limit too. A green pair report does not
overrule noisy retained observations.

For workflow reports, inspect correctness, raw timings and
[`warmStability`](../benchmarking.md#peer-and-application-workflow-diagnostic)
for every measured implementation. The development collector validates
process and round counts, launch indices, PIDs and positive finite latencies.
`warmSummary` pools rounds across processes. For older reports check the
expected process and round counts against the original command. Match
`cases[].results[].rounds` to `processes` by unique `processPid` and copy
the corresponding `processIndex` onto each round in memory. Reject ambiguous
PIDs. Pass that row and `{ processes, rounds }` to `summarizeWarmStability`
in `benchmarks/workflow-diagnostics.mjs` without rewriting raw evidence.
To check the calculation independently, calculate each
process's median/MAD/range from `millisecondsPerCall`, then calculate the same
statistics over process medians. Require each group and the cross-process set to
meet the limits. Keep cold observations separate and missing/malformed samples
invalid, not silently omitted. Compare matched cases/implementations only.

Report each case's units and ratio direction. For equal work, ndarx throughput
as % of NumPy = `100 * numpy_time / ndarx_time`; change versus A =
`100 * (A_time / B_time - 1)`. Lower latency percentage is a different metric.
Keep originals, exclusions and failed/unsupported outcomes beside the summary.

Reject wrong values, ownership/memory failures or a reproducible >10% protected
case loss. Smaller losses need a stated trade-off. Keep a deterministic allocation
or usability gain with inconclusive timing only when preservation checks pass,
and label speed unknown. Do not run `bench:alpha:floor` on local reports or mark
old Q1/Q2 decisions DONE from this campaign. Update the existing preview/performance
record and current packet status with a benefit/reject/inconclusive decision.
