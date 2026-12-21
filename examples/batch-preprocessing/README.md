# Bounded repeated batch preprocessing

A second application example, separate from the million-row CSV analysis. It
uses only the supported `ndarx` root. Keep `condition-columns.mjs` one
directory above this folder when copying it into a project with ndarx
installed. Use Node 22 or 24 (Windows x64 native is the local target).

```js
import assert from 'node:assert/strict';
import { BatchClient } from './client.mjs';
import { generateRequest } from './contract.mjs';

const client = new BatchClient();
try {
  const result = await client.submit(generateRequest(1024, 8, 4, 'summary'));
  console.log(result.shape, result.mean, result.std);
  const generation = client.status.generation;
  const bad = generateRequest(1024, 8, 4, 'full');
  bad.values.fill(42);
  await assert.rejects(client.submit(bad), /nonzero finite population scale/);
  // The next valid request runs on the same worker.
  const single = await client.submit(generateRequest(1024, 8, 4, 'full', 'float32'));
  assert.equal(client.status.generation, generation);
  console.log(single.dtype, single.shape, single.transferBytes);
} finally {
  await client.close();
}
```

Submit `{values, weights, rows, features, outputs, mode, dtype}`.
Omit `dtype` or specify `'float64'` for two Float64Array inputs. Select
`'float32'` for two Float32Array inputs. Mixed or implicit conversions
are rejected. The full matrix or four summary vectors retain that dtype.
Float32 transposes and copies features for statistics. Score reductions
read contiguous columns from a transpose copy, staged row blocks or
directly projected output groups.
When a native Float32 summary has fewer outputs than features, the
worker can transpose complete columns in groups before importing the
row-major matrix. It reuses up to 4 MiB of scratch space and gives Node
a turn after each group. A column is never split. The worker uses the
original whole transpose if the input fits 4 MiB, a single column exceeds
4 MiB, or the two assembly vectors together would exceed 4 MiB.
Each Float32 reduction then reads contiguous lines.

Large native Float64 jobs can also compute statistics in groups. This
applies to full jobs and summaries with at most as many outputs as
features, starting at 32 MiB of input values. Each group holds complete
columns in row-major order, keeping the same axis-0 reductions. The worker
reuses up to 16 MiB of packing space, then imports one row block at a time
for projection. A column larger than 16 MiB or two assembly vectors
totaling more than 4 MiB keep the whole input import. These targets
exclude native copies, score storage and runtime overhead.

On Linux, a native Float64 summary that streams input rows and can
import all scores at once gives Node two event-loop turns before
allocating the column packing buffer. The worker releases that buffer
after computing statistics and normalizes each block in the private
input copy using the same global means and scales. It then imports the
normalized rows and multiplies them directly. This avoids two native
temporary arrays per block and keeps caller data unchanged.

Before packing, the worker scans the private Float64 snapshot in groups
of complete rows up to 32 KiB. Each column keeps its own sum and rounding
correction across those groups. This uses 25 bytes of temporary array
storage per feature. Rows wider than 32 KiB use the ordinary column scan.
Native Float32 summaries with at least 16 MiB of input values and at
most as many outputs as features use the same 4,096-value tiles (16 KiB)
and double-precision sums. Wider rows keep the ordinary scan.

Tests compare projections and summary scores
against represented-input expectations within `1e-6 + 1e-5 × |reference|`
for Float32 and `1e-10 + 1e-10 × |reference|` for Float64.

Data and weights are row-major, shaped `[rows,features]` and
`[features,outputs]`. Each column is centered and divided by its population
standard deviation before matrix projection. Rows must be at least two, values
finite and columns nonconstant. The worker checks variation after input
rounding. It divides each column by a power of two and subtracts a
compensated estimate of its mean in the private snapshot. This keeps
squared differences in range and avoids using a possible first-row outlier
as the center. ndarx computes the residual mean and population scale in
the requested precision. Constant input rejects only that job. Weights and
projected scores still need to fit that precision.
The response records the worker's backend tier and Wasm flavor. `full` returns an independent transferred
typed array shaped `[rows,outputs]`. `summary` transfers only four vectors
(`mean`, `std`, `min`, `max`) of length `outputs` to the caller.

Native jobs use a 4 MiB target for temporary projection data. A whole
summary can reduce scores directly in ndarx. With at most as many outputs
as features, it stays whole while the centered features, normalized
features and scores fit together. That costs
`rows × (2 × features + outputs) × bytesPerElement`. Full jobs and blocked
summaries also export a score matrix per block, so each block budgets
`2 × (features + outputs) × bytesPerElement` per row, with a one-row minimum.
The Linux in-place path above counts one feature import and two score
buffers, limiting the feature import to 2 MiB. With eight features and
two outputs this allows 32,768 rows per block.

For eight features and eight outputs a Float64 summary stays whole up to
21,845 rows. At 21,846 rows it projects 16,384 rows followed by 5,462 rows.
For Float32 the corresponding limit is 43,690 rows with 32,768-row blocks.
Every block uses the same statistics calculated over the entire input.
If a final remainder would select a one-row or small matrix kernel,
the worker shares it between the last two blocks. This keeps repeated
rows from rounding differently at the tested boundaries, with the same
number of projections and the same workspace limit.
The worker gives Node one event-loop turn between blocks. This target
excludes other imports, statistics and their layout copies, final output,
runtime workspace and pending releases. A turn cannot guarantee reclamation.

After ndarx copies the input or the current block, the worker can reuse
the corresponding part of its private snapshot. When reading in blocks,
each write ends at or before the first unread input element.
Full jobs reuse it when the widths match. Blocked summaries also reuse it
for narrower outputs. The worker assembles scores in row order for Float64
or as contiguous columns for Float32. Large summaries can import complete
columns in groups of up to 16 MiB. Float64 reuses the input statistics
workspace and tracks each column's minimum and maximum during finite
checks, taking the last equal value. Float32 imports contiguous subviews
for all four reductions. Each mean and standard deviation still uses
every row in order. Once the final import owns a copy, the worker
discards its private score storage. The total score bytes imported are
unchanged.

When outputs outnumber features and the scores total at least 28 MiB,
native summaries can project groups of complete columns directly. The worker normalizes
the input once, then multiplies by slices of the weights and reduces
each group without exporting or reimporting scores. Each group holds
up to 16 MiB of scores. A one-column tail includes its neighbor to
keep matrix multiplication rounding. The worker keeps whole projection
if fewer than two columns fit, features outnumber rows, or the four
response vectors exceed 4 MiB together. Wasm keeps whole projection.

For native Linux Float64 summaries that fill at least four complete
output groups, the worker can reuse its private snapshot if the input
values total less than 16 MiB. It computes column statistics in ndarx, subtracts
and divides in the snapshot, then imports the normalized values once
for all groups. This saves a native centered matrix. The extra import
is included in `importMs`. The worker yields twice before normalization
and before each group, then once after each product to let Node clean
up earlier native arrays before the reductions. After the last group
it drops the normalized input reference and yields twice before replying.
These turns do not
guarantee reclamation. See the [wide-only and mixed measurements](../../docs/native-memory-ownership.md#tail-latency-of-wide-summaries).

The caller keeps its original arrays. The worker sends a complete result only
after every block passes the finite-value checks. If the last row overflows,
the job rejects and the queued job can still run on the same worker.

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
node soak.mjs float64 --extended
node soak.mjs float32 --extended
```

Tests compare both output modes with compensated JavaScript calculations,
check every million-row projection against four analytic patterns and exercise
queue, ownership, cancellation, failure and recovery behavior. The ordinary
100-job soak requires native and uses one uninterrupted worker, the fixed schedule documented in
`soak.mjs`, every-value analytic checks, five post-drain samples, <1 GiB sampled
RSS, <128 MiB RSS100−RSS20 and a five-minute deadline. No forced GC or sleeps.
The optional extended check repeats that schedule three times without
replacing the worker. It checks the same growth limit in each 100-job
window and across jobs 20 through 300, with the same peak and deadline.
Keep its reports separate from the ordinary 100-job records.
Each job records request generation, synchronous submission (including the
snapshot) and controller verification as `generateMs`, `submitMs` and
`verifyMs`. The worker's `computeMs` includes `conditionMs` for preparing
the private input snapshot, `importMs` (including group,
block and score imports), `columnPackMs` for separate Float64 input
packing passes (the first group can be filled inside `conditionMs`),
`scorePackMs` for packing Float64 scores,
`transposeCopyMs` for Float32 statistics and column assembly, and turns
between blocks. `scoreImportMs` is part of `importMs`. The largest
individual score import is reported as `maxScoreImportBytes`, zero for
direct reductions and full responses. `projectionColumns` records the
maximum number of output columns per multiplication. `exportMs` is the sum of `typedExportMs`
for typed exports, `finiteCheckMs` for validation and any extrema tracking, and `rowCopyMs`
for row-major block copies. Count these components only once.

Four intervals within `computeMs` accumulate across blocks and groups.
`featureReductionMs` covers input mean and standard deviation,
`normalizeMs` covers centering and scaling, `matmulMs` covers matrix
multiplication and `scoreReductionMs` covers summary reduction calls.
Full responses have no score reductions. Extrema tracked while checking
exported scores stay in `finiteCheckMs`.
The two reduction totals break down into `featureMeanMs`, `featureStdMs`
and `scoreMeanMs`, `scoreStdMs`, `scoreMinMs`, `scoreMaxMs` respectively.
A zero extrema timer on a streamed Float64 summary means the export check
already collected that value.

For the built-in worker, `endToEndMs` includes client input validation
(`inspectMs`), the private copy (`snapshotMs`), time until dispatch
(`dispatchWaitMs`, including any queue or worker creation), dispatch to
worker receipt (`handoffMs`), worker receipt to reply (`workerMs`),
return delivery (`replyMs`) and client reply validation (`responseCheckMs`).
Delivery includes scheduling. `workerMs` already covers worker input
checks (`workerInspectMs`), computation and export. Custom workers without
timestamps omit the cross-thread intervals.
`endToEndMs` starts at submission and includes queueing. Work
overlaps between jobs, so these times do not add up to elapsed time.
Failure messages are formatted only for rejected values. These local
measurements do not establish a speed comparison. Wasm correctness is separate from its still-open long-run memory hold.
