# P3: repeated jobs and a bounded Wasm ownership decision

Read [the common guide](README.md). The 2026-10-26 implementation and ordinary
native runs remain historical evidence. The [December review](../developer-preview.md#application-and-delivery-checks)
reopened P3a numerical rejection, admission and affected installed checks.
The [December repair](../developer-preview.md#numerical-repair-2026-12-12)
passed these checks locally. Requalify at freeze.
P3b.1 ended in DESIGN HOLD. P3b.2 has no justified prototype.

## Reopened batch acceptance

`BatchClient.submit` now reserves admission before reading options or payload,
rechecks cancellation and client state before slot publication and releases
the reservation on every exit. The original defect let a request getter
overwrite a pending job and strand its promise. Preserve these regressions.

1. In `client.test.mjs` use a controllable worker to hold one active request.
   Submit a second whose `values` getter submits a third normal request once.
   Track each promise separately. Drive the worker to completion and close.
   An independent test deadline must fail the test if any promise is lost.
   Repeat with the real worker on both majors. See the
   [observed sequence](../developer-preview.md#application-and-delivery-checks).
2. Make admission atomic with respect to caller callbacks. Prefer a small
   synchronous guard through validation, cloning and slot assignment with
   cleanup on every exit. Reject a nested submit predictably. Recheck closed
   or terminating state and abort before publishing or dispatching a job.
   Preserve one-read snapshots and reject overflow before cloning. A thrown
   getter, abort or close during inspection must leave no timer, listener,
   orphaned job or reserved bytes. Prove later valid use where recovery is
   allowed. Keep FIFO and no replay.
3. Coordinate tests with [numerical repair](07-numerical-correctness.md).
   Reject one or all constant columns using represented samples even when
   computed scale is positive. Verify both output modes, a queued valid job
   and the same healthy generation after a request-level failure. Distinguish
   numerical input rejection from a worker or protocol failure.
4. Keep the admission and mixed-precision byte checks together. Repeat them on installed packages and run the fixed
   ordinary schedule at [integrated qualification](../../plan.md#one-qualification-pass).

The original contracts below still apply outside the reopened behavior.

## P3a.1 Define a second application contract

**Implemented. Preserve the represented-value guard and analytic checks.**

Read `examples/preprocess-{contract,worker}.mjs` and
`tests/spec/alpha-consumer-workflow.test.ts`. Preserve the current one-shot
worker recipe initially: fixtures and benchmarks import its side-effect-free
contract, and its worker intentionally handles one request then closes.

Implemented directory: `examples/batch-preprocessing/`, with these owners:

| File | Responsibility |
| --- | --- |
| `contract.mjs` | Validate/snapshot requests and budgets; deterministic input generation; no worker or backend imports |
| `compute.mjs` | Global feature statistics, projection and selected output. Large native full results yield between row blocks. |
| `worker.mjs` | Persistent request loop and output transfer; no queue policy |
| `client.mjs` | FIFO, worker generation, cancellation, timers and exactly-once settlement |
| `client.test.mjs` | Independent loop oracle and lifecycle/fault tests |
| `README.md` | Installed usage, limits, ownership and cancellation limitations |

The [dual-precision application contract](../../examples/batch-preprocessing/README.md)
uses the same [worker limits](../runtime-support.md#node-targeted-wasm) for both precisions.

- Use matching caller-owned Float64Arrays by default or Float32Arrays with
  `dtype: 'float32'`. Supply data `[rows,features]`, weights
  `[features,outputs]`; `rows >= 2`, other dimensions positive safe integers.
  Reject mismatched byte lengths, detached buffers and nonfinite values. Require
  ordinary ArrayBuffer backing; reject SharedArrayBuffer-backed inputs/weights.
- Normalize each column by population mean/std (`ddof=0`), then project.
  Reject zero/nonfinite scales at the application boundary. Library arithmetic
  semantics are unchanged. Compute sums/statistics through supported APIs.
- Preserve global statistics when splitting native full projections into
  blocks. Keep one job active across turns. Exercise a one-row tail with
  unequal feature and output counts, late overflow and a queued valid job.
  Verify that the worker returns no partial result and keeps its generation.
- `full` returns an independent JS-owned projection in the requested dtype
  plus shape. Transfer it from worker to caller. `summary` returns per-output mean,
  population std, min and max only. Do not export a whole matrix and discard it
  to implement summary. Both modes compute the same projected values.
- Initial limits: each input matrix, weights matrix and projected matrix <=64
  MiB; aggregate submitted input+weights <=64 MiB; one active request, at most
  one pending request and <=64 MiB pending payload. These are application
  bounds, not a guarantee that process RSS is <=64 MiB.
- Validate checked element/byte products before cloning or allocation. Clone at
  accepted submission so later caller mutation cannot alter pending work; never
  implicitly detach caller input. Transfer the controller-owned copies when
  dispatched so ownership is unambiguous.
- Per-request timeout starts on accepted submission, including queue time;
  default 60 seconds, integer milliseconds in `1..300000` (avoid Node timer
  overflow/clamping). A queued timeout
  removes that request; an active timeout fails the owned worker generation.

Tests: complete small matrices against an independent JS loop, multiple feature
and projection widths, both output modes, shape/byte bounds, pre-aborted request,
nonfinite/constant columns, detached buffers and mutation after submission.
Use a deterministic generator with known nonconstant columns; do not validate
the entire output by calling ndarx a second time.

Exit: checked contract and complete-output oracle pass before adding lifecycle
complexity. If a size/semantic choice changes, update this contract and tests
together; do not let implicit defaults diverge across client and worker.

## P3a.2 Implement one explicit worker state machine

**Implemented. Preserve the focused admission and settlement checks.**

Controller states: idle, starting, running, terminating, closed. Requests have
monotonic IDs; workers have generation IDs. Each message carries both. Use a
single settlement helper for promises, timer/abort cleanup, request removal,
byte reservations and references. Separate validation from sending messages.

| Event | Required behavior |
| --- | --- |
| Idle + accepted request | Create worker if needed, dispatch exactly one request |
| Starting/running + accepted request | Enqueue only within count/byte limits |
| Valid result | Settle active request once; release its references; dispatch next |
| Queued abort/timeout | Remove that request only; release reservation; reject it |
| Active abort/timeout | Enter terminating; reject active and queued work; terminate owned worker; no replay |
| Startup/error/unexpected exit/malformed response | Same generation-failure cleanup; later new request may create a fresh worker |
| Close | Idempotently reject work, terminate and clean up; permanently closed |
| Request while terminating/closed | Reject immediately; no unbounded recovery queue |

Accept a response only for the active request/current generation. Ignore a late
message only when it is demonstrably from an already terminated generation;
unknown/duplicate current-generation responses are protocol failures. Validate
output mode, shape, typed-array byte length and finite application values before
settling successfully. Full responses contain exactly `rows * outputs` values;
summary responses contain exactly `outputs` finite values in each of mean, std,
min and max, with no missing statistic. A known request-level validation error may keep a healthy
worker; protocol corruption may not.

`Worker.terminate()` is not cooperative cancellation inside a synchronous
Rust/N-API operation and may not resolve immediately. Do not start a replacement
until termination completes; report termination latency. A hard kill deadline
requiring child processes is a separate design, not an undocumented promise.

Required lifecycle tests, using data-URL fake workers as in
`examples/preview-consumer/analyze.test.mjs` where useful:

- FIFO/one active job; count and byte overflow rejected before cloning.
- Pre-aborted, queued-aborted and active-aborted requests.
- Abort/result and timeout/result races; every promise settles exactly once.
- Startup failure, synchronous `postMessage` failure, exit without response.
- Malformed response, wrong ID/generation, duplicate result and late old result.
- Later recovery after completed termination; close twice; request after close.
- Inputs remain attached/unmodified; only worker-owned output is transferred.
- Timers/listeners/requests and large input references are released after success,
  rejection, cancellation and shutdown. Test termination during a real native
  operation separately from a fake worker sleeping on a timer.

Existing regression command:

```powershell
node --test examples/batch-preprocessing/client.test.mjs
```

Exit: deterministic failure cleanup and real compute correctness pass. Do not
turn worker replacement into purported long-lived memory acceptance.

## P3a.3 Validate installed behavior and uninterrupted lifetime

**December installed checks and ordinary native schedule passed locally.
Repeat on the frozen successor. Ordinary Wasm acceptance remains open.**

Owners: both `scripts/smoke-packed-native.mjs` and `scripts/smoke-packed-wasm.mjs`
have explicit copied-example lists. Keep both complete. Imports must
resolve to the installed package. Run its
Node tests in native and separate root-only Wasm consumers on supported Node
majors. Source-aliased Vitest checks supplement these installs, not replace them.

```powershell
node scripts/run-vitest.mjs tests/spec/alpha-consumer-workflow.test.ts tests/spec/alpha-direct-evidence.test.ts
node scripts/run-vitest.mjs --force-wasm tests/spec/alpha-consumer-workflow.test.ts tests/spec/alpha-direct-evidence.test.ts
npm run test:preview-consumer
npm run test:package:native
npm run test:package:wasm
```

For each precision repeat this five-job schedule 20 times without interruption.

| Position modulo 5 | Rows | Features | Outputs | Mode |
| --- | ---: | ---: | ---: | --- |
| 1 | 1,024 | 8 | 4 | summary |
| 2 | 4,096 | 16 | 8 | full |
| 3 | 16,384 | 4 | 16 | summary |
| 4 | 100,000 | 8 | 8 | full |
| 0 | 1,000,000 | 8 | 8 | full |

Generate `q=[-3,-1,1,3]`, `x[r,c]=10*c+(c+1)*q[(r+c)%4]`,
`w[c,k]=(((c+1)*(k+3))%7-3)/8`. All row counts are divisible by four;
oracle column mean is `10*c` and population std is `(c+1)*sqrt(5)`. Compute
only four projected row patterns with plain JS loops. Verify every full output
and all summary statistics within `1e-10 + 1e-10*abs(expected)` for Float64
and `1e-6 + 1e-5*abs(expected)` for Float32.
Assert 60 full jobs, 40 summary jobs, 176,655,360 full-value checks and 1,600
summary-value checks. Do not allocate full reference matrices.

Execute five blocks of 20 jobs with one active/one pending, allocating requests
only as queue capacity permits. Drain at block boundaries, drop the returned
output, then sample after exactly one event-loop turn, fixed before the first
run. Jobs 20/100 are the same shape/mode with no pending work. Require one worker
generation, five-minute total deadline, sampled RSS <1 GiB and RSS100−RSS20
<128 MiB. No restarts, forced GC or sleeps. Keep fault-injection runs separate;
preserve original CSV/native-soak schedules, yields and limits unchanged.

Extend the existing workflow case/adapter owners only for matched full-output
and summary tasks after correctness passes. Report caller end-to-end latency,
compute/export/transfer stages, heartbeat delay and observed RSS. Do not compare
one implementation's summary to another's full output. An ordinary Wasm failure
stays visible and routes to P3b; it does not invalidate correct native use.

Exit: two distinct installed examples with no experimental imports, no stranded
jobs, documented normal/failure resource behavior, and no invented user adoption.

## P3b.1 Write the ownership design before a prototype

The current plan retains the Wasm ordinary-memory issue as OPEN. A narrower
Windows-native preview can progress through P4's explicit backend/workload
policy. That policy closes only its selected preview boundary. General Wasm
large-job support still requires a successful repair and ordinary-memory
acceptance on both Node majors. Record any scope decision in PRODUCT, runtime
documentation, enforced task entry points and installed negative tests together.

**18 December 2026.** The [dense Float64 ownership design](../developer-preview.md#p3b-wasm-ownership-disposition)
supersedes the October design hold for this workflow.

Time box: two focused days, maximum two evidence-backed approaches across this
continuation. Read:

- `crates/wasm/src/lib.rs::NdArray` and its view/copy/export methods.
- `crates/core/src/ndarray.rs`: `Storage`, shared backing/Arc ownership,
  `storage_capacity_bytes`, `shares_storage`, `Drop`.
- `js/{loader,arena,stable-api}.ts`, `scripts/build-wasm.mjs`, existing generated
  glue as read-only output, `examples/preview-consumer/memory-trace.mjs`.
- The original Wasm failure/raw-facade traces in `docs/developer-preview.md`.

Write the design in a dedicated section of that owning preview record. Include
rows for parent, shared view, copy, export, temporary, escaping result, exception,
worker exit and repeated release. For each give owner, release trigger, aliases,
live-byte versus allocator/high-water effect, and a falsifiable observation.

Answer explicitly: can a view outlive its parent; can export outlive ndarray;
what prevents double release/use-after-release; how are partial construction and
exceptions rolled back; can async work escape a scope; can experimental interop
bypass tracking; does memory growth invalidate a cached JS view? `Arena.free()`
currently clears references, not deterministic backend resources.

Exit: select one narrow repair with an ordinary-run prediction, or DESIGN HOLD
with the missing ownership fact and separate implementation scope. A public
disposal API/storage rewrite cannot be inferred from this card. Do not repeatedly
rerun the same failing diagnostic without a changed hypothesis.

## P3b.2 Test only the justified prototype

**18 December 2026.** Locally fixed and validated on the [original Float64 schedules](../testing.md#installed-wasm-lifetime).
The general preview scope is unchanged. The packed Wasm smoke now exercises
whole-matrix fallback behavior in all nine previously skipped cases.

Precondition: P3b.1 identifies exact owners, invariant, prediction and rollback.
Implement only those owners. First run view/export/alias/exception safety, then
the original installed ordinary Wasm acceptance. Build scalar then required
SIMD/relaxed flavors, followed by TypeScript; never edit generated glue by hand.

```powershell
node scripts/run-vitest.mjs --force-wasm tests/spec/view-semantics.test.ts tests/spec/alpha-direct-evidence.test.ts tests/spec/p3-ecosystem.test.ts tests/spec/wasm-build-identity.test.ts
npm run test:package:wasm
```

Stop acceptance repetitions on a reproduced failure. Trace/final-GC success is
diagnostic only. Record FIXED AND VALIDATED, REJECTED with control restored, or
DESIGN HOLD. A new manual resource contract passing does not mean the original
automatic-lifetime contract passed. P4 needs this disposition, not a forced fix.
