# Bounded repeated batch preprocessing

A second application example, separate from the million-row CSV analysis. It
uses only the supported `ndarx` root. Copy this directory next to an installed
package and use Node 22 or 24 (Windows x64 native is the local target):

```js
import { BatchClient } from './client.mjs';
import { generateRequest } from './contract.mjs';

const client = new BatchClient();
try {
  const result = await client.submit(generateRequest(1024, 8, 4, 'summary'));
  console.log(result.shape, result.mean, result.std);
  const single = await client.submit(generateRequest(1024, 8, 4, 'full', 'float32'));
  console.log(single.dtype, single.values, single.transferBytes);
} finally {
  await client.close();
}
```

Submit `{values, weights, rows, features, outputs, mode, dtype}`.
Omit `dtype` or specify `'float64'` for two Float64Array inputs. Select
`'float32'` for two Float32Array inputs. Mixed or implicit conversions
are rejected. The full matrix or four summary vectors retain that dtype.
Float32 uses a transposed copy for feature statistics and, in summary
mode, a second transposed copy for score statistics. Each reduction then
reads contiguous lines. Tests compare projections and summary scores
against represented-input expectations within `1e-6 + 1e-5 × |reference|`
for Float32 and `1e-10 + 1e-10 × |reference|` for Float64.

Data and weights are row-major, shaped `[rows,features]` and
`[features,outputs]`. Each column is centered and divided by its population
standard deviation before matrix projection. Rows must be at least two, values
finite and columns nonconstant. The worker compares represented samples,
subtracts each first observation in the transferred snapshot, then computes
mean and scale on those differences. Constant input rejects only that job.
The response records the worker's backend tier and Wasm flavor. `full` returns an independent transferred
typed array shaped `[rows,outputs]`. `summary` exports only four vectors
(`mean`, `std`, `min`, `max`) of length `outputs`; it still computes projection.

Use `new BatchClient({ expectedTier: 'native' })` to require native in the
worker. Actual tier, Wasm flavor, GC exposure, dtype and result transfer
bytes are reported. Without a tier requirement the worker still enforces
the Wasm preview budget per generation. It allows up to 16 features and
16 outputs, 100 jobs, 1,000,000 total rows and 8,000,000 elements each
of cumulative input and projected output. Summary jobs count the full
projection. Admitted attempts count even if normalization fails. For
repeated large jobs install the matching native archive. No automatic
retry or worker recycling occurs.

Each matrix and the aggregate submitted input+weights are bounded to 64 MiB.
These are payload bounds, not process RSS guarantees. Ordinary attached
ArrayBuffer-backed input is required. The client checks genuine view bounds
and accepts subviews. Shared and detached buffers are rejected.
Accepted submissions clone input once, so caller mutation cannot change queued
work and caller buffers are never detached. Controller-owned copies transfer
to the worker. One active and at most one pending job are accepted; overflow is
rejected before inspecting or cloning the payload. A nested submission from
an option or request getter rejects during admission. Closing or aborting
inside a getter prevents the outer request from being dispatched. No automatic replay occurs.

`submit(request, { signal, timeoutMs })` defaults to 60 seconds including queue
time. The integer timeout range is 1–300000 ms. An expired queued request
is never dispatched, even if the timer callback is delayed. A reply must
pass validation before its deadline. Queued cancellation removes only that
request. Active cancellation, timeout or protocol/worker failure rejects both
slots and terminates that generation. New submissions are rejected during
termination. Await `client.waitForTermination()` before recovery. Worker
termination cannot cooperatively interrupt synchronous native code immediately;
`status.terminationMs` records the observed delay, not a hard-kill guarantee.
`close()` is idempotent and permanently rejects further submissions. The
`workerFactory` constructor option exists for fault injection in example tests.

```powershell
node --test client.test.mjs
node soak.mjs
node soak.mjs float32
```

Tests compare both output modes with compensated JavaScript calculations,
check every million-row projection against four analytic patterns and exercise
queue, ownership, cancellation, failure and recovery behavior. The ordinary
100-job soak requires native and uses one uninterrupted worker, the fixed schedule documented in
`soak.mjs`, every-value analytic checks, five post-drain samples, <1 GiB sampled
RSS, <128 MiB RSS100−RSS20 and a five-minute deadline. No forced GC or sleeps.
Each job records request generation, synchronous submission (including the
snapshot) and controller verification as `generateMs`, `submitMs` and
`verifyMs`. The worker's `computeMs` includes `importMs` and the combined
`transposeCopyMs` for Float32 statistics. `exportMs` covers typed output
creation. `endToEndMs` starts at submission and includes queueing. Work
overlaps between jobs, so these times do not add up to elapsed time.
Failure messages are formatted only for rejected values. These local
measurements do not establish a speed comparison. Wasm correctness is separate from its still-open long-run memory hold.
