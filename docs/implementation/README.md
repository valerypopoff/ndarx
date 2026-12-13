# Implementation task guides

These guides turn the [current queue](../../plan.md) into small, reviewable work
units. They were specified on 2026-10-23 and reconciled on 2026-12-13. Completed
cards retain their regression contracts; a specified future card is **not
evidence that the work is DONE**. The
[competitive plan](../competitive-improvement-plan.md) owns rationale and scope;
`plan.md` alone owns ordering and completion status. Its
[task-card completion map](../../plan.md#task-card-completion-map) separates
implemented code from unfinished validation, unimplemented work and design holds.
Status labels in the guides are synchronized summaries, not separate queues.

## Read only the relevant context

1. Read repository `AGENTS.md`, `plan.md`, and this page.
2. Read the selected guide, its named source symbols, and the relevant section
   of [development](../development.md). Use `rg` to locate symbols; line numbers
   in old evidence may have moved.
3. Read adjacent tests before changing behavior. Do not load the historical plan
   or all implementation guides unless the selected task points to them.
4. State the card IDs being implemented and the evidence that prerequisites pass.
   If the user authorized a whole packet, continue through its cards; these are
   review boundaries, not instructions to stop after every small edit.

| Guide | Cards and prerequisite | Execution readiness |
| --- | --- | --- |
| [07 Numerical correctness](07-numerical-correctness.md) | P2.3–2.4, P5.2 and affected app checks | Focused and installed checks passed locally. Keep NumPy parity separate from application accuracy. |
| [03 Workers and lifetime](03-workers-and-lifetime.md#reopened-batch-acceptance) | P3a admission and recovery | Reentrant submission and constant rejection fixed locally. Preserve the controls in both dtypes. P3b design hold remains. |
| [04 Preview and release](04-preview-and-release.md) | P4.0–4.2 local checks passed | [Windows handoff](../developer-preview.md#windows-qualification-6f8c108) and [feedback kit](../developer-preview.md#windows-feedback-kit-6f8c108) rehearsed. External reports optional. |
| [08 Application acceptance](08-application-acceptance.md) | P4.3–4.5 rehearsed locally | T/B/F and both blind tasks passed locally. Rehearsed the [promotion checks](../application-evidence.md) with fixtures. Use A5 for the exact bundle and M7 for published applications. |
| [02 Float64 composition](02-float64-composition.md#p25-materialize-supported-views-through-the-public-api) | P2.5 materialization implemented | Installed layouts passed at freeze. Preserve the accepted CSV copy and axis ownership. |
| [05 Float32 and interchange](05-float32-and-interchange.md#p53-prove-useful-complete-workflows) | P5.3 local checks passed | Both modes passed at freeze. P5.4 conditional. |
| [06 Performance](06-performance.md) | P4.1 control measured | Same-artifact timing inconclusive. Current speed unknown. |
| [01 Native export](01-native-export.md) | P0–P1 regression reference | Implemented locally. Preserve allocation, ownership and ordinary-memory controls. |

A focused pass unlocks dependent implementation. Use
[one qualification pass](../../plan.md#one-qualification-pass) for overlapping
installed, full-suite and ordinary controls on the integrated artifact. Record
which observations close which cards. An incomplete result stays open.

## Before editing

Run from the repository root, inspecting each command's exit status:

```powershell
git status --short
git diff --stat
git diff --check
git ls-files --others --exclude-standard
```

Preserve tracked, untracked and ignored user work. An existing failure is not
permission to remove a test. Record pre-existing failures separately. Use a new
evidence directory under `target/` or the established local report location;
never overwrite old manifests, reports, archives or failed observations.

Each card names allowed owners. Read dependencies outside that set freely; edit
one only when required for the card, and explain the dependency in the handoff.
No broad refactor, additional dtype, API alias, backend or general framework is
implied. **Proposed** symbols/files/flags do not exist until implemented; do not
try to execute their future commands in advance.

## Build and check correctly

- Rust native edits require `npm run build:rs`; TypeScript edits require
  `npm run build:ts`. The latter cleans `dist`, not the native binary.
- Core changes used by Wasm require a new Wasm build before reporting current
  fallback results. Assert the actual flavor in each process. For scalar
  suites, run them before adding other flavors. Scalar `npm run build:wasm` removes generated flavors;
  build scalar, SIMD, relaxed SIMD in that order when all are required, then
  `npm run build:ts`. Do not hand-edit generated binding glue.
- Run builds and `scripts/run-vitest.mjs` invocations sequentially. That runner
  refreshes build identity; concurrent writers can invalidate evidence.
- Use `node scripts/run-vitest.mjs <test files>` and the same command with
  `--force-wasm`. `npm test` is watch-capable. `test:ci:native` covers only two
  API files, not the full suite. Vitest source aliases do not prove installed
  `dist` works. Run affected smokes early and reuse the integrated result at freeze.
- Run focused tests while editing; affected adapter/package checks when the
  packet settles; the full current [source-freeze matrix](../alpha-candidate-preparation.md#52-ordered-verification-matrix)
  once at freeze. Do not copy an obsolete command count from a past run.
- Use the pinned NumPy **2.2.6** environment for fixtures. Current performance
  uses a separate **2.5.3** environment. Never upgrade one in place for the other.
- Commands containing `<...>` are templates: substitute verified absolute paths.
  On PowerShell, invoke an executable path variable with `& $Node ...`. Run
  commands separately and inspect `$LASTEXITCODE`; do not mask earlier failures.

For behavior/test inventory changes, update the owning contracts and docs, then:

```powershell
npm run compat:matrix
npm run compat:check
npm run compat:validate
npm run api:check
npm run adapter:check
npm run typecheck:public
npm run typecheck:harness
npm run docs:api
node scripts/generate-api-reference.mjs --check
npm run docs:claims
node scripts/check-doc-links.mjs
git diff --check
```

For documentation-only edits, use the last three checks; do not rebuild or time
the product just to validate prose. Rust changes also need formatting, focused
core tests and Clippy as specified in development. Generated inventory changes
must be inspected, not accepted blindly.

## Invariants that no card may waive

- Preserve supported-root versus experimental isolation and existing accepted
  behavior beyond the new bounded cases. Wider support needs its own evidence.
- Keep checked shape/byte arithmetic, one-read caller snapshots, error codes,
  copy/alias ownership and native pressure accounting intact.
- Axis-reduction borrowing remains deferred. Its 185.2 MiB growth failure is not
  replaced by a new small test. No speculative WeakRef or pool-policy repair.
- Ordinary memory acceptance means no forced GC, diagnostic build, artificial
  pressure, raised limits, added sleeps or worker recycling to force a pass.
- Wasm small-test parity does not close its ordinary-memory hold. Native and
  Wasm results must name their actual artifacts, flavors and Node versions.
- No paid Actions, push, publication, Docker/service shutdown, or commit is
  authorized by these guides. Stop at an external-action boundary and report it.
- A noisy timing result is INCONCLUSIVE, not a blocker to deterministic allocation
  and correctness improvements, and not evidence of a speed gain.

## Completion and handoff

Use this short receipt in the existing owning evidence record, not a new ledger:

```text
Cards: <IDs>; result: implemented / rejected / design hold / blocked
Source: base SHA, dirty state, exact changed owners
Artifacts: paths and hashes; current versus reused historical checks
Contract: added cases, retained exclusions, intentional deviations
Validation: command, Node/backend, exit/result; unrun checks and reason
Benefit: measured allocation/usability/timing result; no unsupported inference
Remaining: failing case or dependency, exact owner, next card/action
```

When new evidence contradicts an accepted result, mark the affected acceptance
REOPENED and identify its repair guide. Keep implementation history and original
receipts, then collect successor evidence for changed code and artifacts.

Mark DONE only after the card's exit criteria are met. Design DONE does not mean
capability DONE; local verification does not mean released. Keep partially
completed packet rows PARTIAL and list missing acceptance. If evidence conflicts
with the plan, preserve the result and revise the plan explicitly rather than
quietly weakening the assertion. Never invent a source SHA, tester or run result.
