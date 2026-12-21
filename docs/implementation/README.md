# Implementation task guides

Use the [execution queue](../../plan.md#execution-queue) to choose work and
the [completion map](../../plan.md#task-card-completion-map) to check status.
The [competitive plan](../competitive-improvement-plan.md) explains scope.
These guides preserve regression checks and design prerequisites. A proposed
API or command may still be unimplemented.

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
| [03 Workers and lifetime](03-workers-and-lifetime.md#reopened-batch-acceptance) | P3a admission and recovery | Reentrant submission and constant rejection fixed locally. Preserve both dtypes. P3b passed local dense Float64 checks. |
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
Follow [build order](../development.md#building), then run the
[local checks](../development.md#required-local-checks) for the changed
code and verify the actual backend and Wasm flavor. `test:ci:native`
covers only two API files. Vitest aliases exercise source, so also check
the installed package. Use the [ordered matrix](../alpha-candidate-preparation.md#52-ordered-verification-matrix)
at source freeze.

Replace `<...>` arguments with verified paths. In PowerShell invoke an
executable path variable with `& $Node` and check `$LASTEXITCODE` after
each command. Review regenerated [inventory and fixture changes](../development.md#compatibility-matrix).
For prose alone, follow the [documentation checks](../development.md#checks-by-change).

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
