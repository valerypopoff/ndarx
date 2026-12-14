# Native copy lifetimes and the RSS limits

Updated 2026-12-15 for the Windows x64 development checkout and
[isolated successor review](#successor-review).
The [copy-on-write prototype](#copy-on-write-prototype) passed the local
controls below. The earlier eager measurements are retained as a baseline. The
[macOS investigation](alpha-candidate-evidence.md#within-batch-allocation-and-mapped-copies)
covers separate candidates. Release qualification remains open.

## What can be promised

| Property | Enforcing boundary | Verdict |
| --- | --- | --- |
| One logical array or new result fits the current 1 GiB limit | Shape and allocation checks | Enforceable per array. Several legal arrays can exceed this together. |
| Input isolation, independent copies, writes visible through views | Rust ownership and locks | Enforceable. A retained view can keep a much larger parent allocation alive. |
| Count exposed capacity once per backing per Node environment | Native wrapper ledger | Enforceable for registered live storage. This excludes inputs, temporary Rust allocations, allocator retention and other environments. |
| Each of ten samples below 768 MiB and growth from sample 3 to 10 below 128 MiB | [Native release controls](testing.md) after three event-loop turns per batch | Measurable and achievable on individual runs. The current model cannot guarantee the same lifetime schedule on every run. |
| Always keep the whole process under either budget | No process-wide admission or reclamation deadline | Impossible for arbitrary callers under this contract. Even one legal request can exceed 768 MiB. |

The separate worker soak samples process RSS against 1 GiB and checks
warm growth. Sampling can miss peaks between observations. A bounded
worker queue limits requests in flight, while completed requests may
still have pending native finalizers.

## Eager baseline

1. [The binding](../src/lib.rs) copies the supplied Float64Array into
   Rust-owned storage. Each call to [`try_copy`](../crates/core/src/ndarray.rs)
   allocates and fills independent contiguous storage synchronously.
   Views instead retain an `Arc<SharedBuffer>` with a common storage lock.
2. [`ArrayOutput`](../src/external_memory.rs) wraps a completed result,
   then accounts for its capacity using the environment and storage
   identity. The 320 MiB pacing threshold and 2 KiB steps influence
   [external memory pressure](https://nodejs.org/api/n-api.html#napi_adjust_external_memory).
   The bytes have already been allocated. No operation here reserves
   headroom or requires older wrappers to have finalized.
3. Losing a JS reference allows collection. On the stable Node-API path
   Node 24.15 [queues finalizers](https://github.com/nodejs/node/blob/v24.15.0/src/js_native_api_v8.cc#L65-L76)
   and [schedules a later drain](https://github.com/nodejs/node/blob/v24.15.0/src/node_api.cc#L90-L106).
   The ledger cannot distinguish an intentionally reachable wrapper
   from one awaiting collection or finalization.
4. The finalizer drops its Rust handle and removes its ledger reference.
   The last wrapper reverses the charge. Actual storage lives until its
   last Rust owner drops. These 57,600,000-byte buffers exceed the
   [8 MiB cache admission limit](storage-invariants.md#byte-pool-invariant).
   Reducing pool capacity cannot fix this case. The system allocator
   can retain resident pages beyond the end of ownership.

The earlier macOS trace reached 771.22 MiB **before the first free**.
After eight releases RSS was still 771.34 MiB. The separate mapped-copy
experiment returned about 54.93 MiB at each of 324 copy releases, yet
one ownership trial grew from 387.03 to 551.92 MiB with four then eight
live buffers. Three extra resident copies alone cost 164.79 MiB.
These observations explain why improving deallocation alone is inadequate.
They do not establish exactly when each JS reference became unreachable.

## Local reproduction

Follow the [build and run instructions](testing.md#reproducing-overlapping-native-copies).
The [reproducer](../scripts/reproduce-native-overlap.mjs) runs the four
original schedules plus a write-heavy control in separate processes.
The following expectations describe the **eager baseline**. Each imports 900,000 × 8 Float64 values and
makes three independent copies per batch. Each backing is 54.93 MiB.
Four are 219.73 MiB. Twelve are 659.18 MiB, leaving just 53.89 MiB
for everything else under 768 MiB if the JS input and all twelve
allocations are resident. Sixteen total 878.91 MiB before the input.

| Schedule | Deliberate change from the release control | Required observation |
| --- | --- | --- |
| `burst` | Four synchronous batches without intermediate turns, no forced GC, no array wrappers escape the batch | 4, 8, 12, 16 live backings |
| `burst-marking` | Three such batches with the separate marking control's 1.2 million reachable JS objects | 4, 8, 12 live backings |
| `steady` | Keep just the current batch reachable, request GC and wait three turns each time | Four at every sample, zero after cleanup |
| `delayed` | Same as steady, also keep batch nine reachable at sample ten | Four at sample three, eight at ten, zero after cleanup |

The burst cases record a separate observation after three turns without
requiring a particular collection outcome. The paired controls force
a known difference in reachability. They reproduce the outstanding
allocation counts seen on macOS without assuming its GC timing or
allocator behavior. A clean final ledger rules out a permanent wrapper
leak **in those controlled trials**. The tests say nothing about an
unrelated workload's ability to release memory.

### Windows x64 eager observations

Node 22.22.3 and 24.15.0, Cargo dev and release builds, three repetitions
per combination. All 48 diagnostic children matched the ownership
schedule. RSS is descriptive and varies by host.

| Schedule | Across 12 children |
| --- | --- |
| Synchronous burst | Peak sample 972.89–980.55 MiB. Four owners remained after three turns in each trial. |
| Burst with marking graph | Peak sample 836.64–840.14 MiB |
| Steady | Growth −0.86 to −0.48 MiB |
| Delayed | Growth 218.92–219.83 MiB |

For comparison, the unchanged `copy-burst` control with ordinary
bindings passed once in each combination. The highest sampled RSS was
322.04 MiB and the largest growth was 0.012 MiB. The existing ledger
test passed in all four diagnostic builds/runtimes, including views,
exports, failed operations and worker isolation. These local checks
do not establish macOS qualification or reproduce a failure of the
unchanged Windows gate.

## Copy-on-write prototype

Native `NdArray.copy()` now uses
[`try_copy_on_write`](../crates/core/src/ndarray.rs) for full, C-contiguous,
owned arrays over 8 MiB with zero offset and capacity equal to logical
bytes. A copy has a distinct owner and lock. All views follow their own
owner through first write. A partial array, a view, a strided layout or
a vector with excess capacity takes the eager path. The core's ordinary
`try_copy`, flatten, JS input and output copies, and Wasm retain their
previous behavior. The prototype is active in both ordinary and diagnostic
Node builds of this checkout.

The [storage rules](storage-invariants.md#shared-storage-and-mutation-invariant)
cover detachment and physical accounting. Mutating even one value can now
require a full-buffer allocation and fail at write time. The final owner
can reuse its storage. Copies remain logically independent for
`sharesMemory`, `mayShareMemory`, view mutation and lock ordering.

### Development checkout validation

Node 22.22.3 and 24.15.0, Windows x64, Cargo dev and release. The local
debug profile uses the repository's configured optimizations. All four
combinations used isolated native bindings built with locked dependencies.

| Control | Trials | Maximum sampled RSS | Maximum growth, batch 10 minus 3 |
| --- | ---: | ---: | ---: |
| Ordinary, all four workloads | 60/60 | 434.30 MiB | 55.59 MiB |
| Ordinary, rapid-copy subset | 24/24 | 432.44 MiB | 55.59 MiB |
| Instrumented, all four workloads | 60/60 | 439.82 MiB | 55.59 MiB |
| Instrumented, rapid-copy subset | 24/24 | 432.62 MiB | 55.59 MiB |

Each set uses six copy trials and three of each composition per combination.
All retain ten batches, three turns, no exposed GC and strict **RSS < 768 MiB**
and **growth < 128 MiB**. The ordinary copy maximum exceeded the earlier
four-run eager sample of 322.04 MiB. The pressure schedule now sees fewer
charged bytes and more batches can coexist. The results establish local
headroom and reduced physical capacity per read-only batch. They do not
establish lower RSS at every sample.

### Deliberate overlap and writes

Three repetitions per combination, 60 fresh instrumented processes.
Each schedule matched its exact physical allocation and logical wrapper
counts. The reproducible property is the ownership schedule. RSS is
host dependent.

| Schedule | Physical buffers at the relevant sample | Observed RSS metric |
| --- | --- | --- |
| Synchronous burst | 4 for 16 wrappers | Peak 313.51–320.76 MiB |
| Marking graph | 3 for 12 wrappers | Peak 332.67–344.19 MiB |
| Steady | 1, then 0 after cleanup | Growth 0.04–0.11 MiB |
| Delayed | 1 at batch three, 2 at ten, 0 after cleanup | Growth 54.97–55.04 MiB |
| Write every owner | 16 for 16 wrappers | **Peak 972.88–980.73 MiB** |

The last case mutates the import and all three copies through the native
binding in each of four synchronous batches. It deliberately exceeds the
768 MiB threshold with no intermediate turns. This remains a real limit
of the design. None of the five schedules substitutes for the release
controls.

The first-write cost was measured separately in ordinary bindings. Each
trial imported the same 900,000 × 8 Float64 input before timing, chained
three copies, then wrote one scalar into each copy. The import stayed live.
Two warmups preceded nine measured iterations with GC and three turns
between iterations. Across the four combinations the median time for the
copy chain was 0.009–0.011 ms versus 50.73–52.83 ms eager. Including all
three first writes the medians were 52.15–53.20 ms versus 50.76–52.85 ms
eager. These are local diagnostics. Small timing differences are inconclusive.

### Correctness and remaining limits

- In each profile, 793 core and 10 binding unit tests passed with diagnostics,
  along with 34 integration tests for allocation, storage, layout and shape.
  The allocation test denies a first write through a view, verifies original
  values and physical identity, retries and checks that a second write
  needs no full-size allocation. Other tests cover concurrent writers,
  typed storage, charge failure and sibling finalization during charging.
- The [native mutation suite](../tests/support/native-copy-on-write.mjs)
  passed on both runtimes and profiles, with and without diagnostics.
  It covers Float32 and Float64 parent collection, exports, masks,
  overlap, scalar and paired writes, in-place operations, cumulative and
  ufunc outputs, and two FFT outputs sharing the initial physical buffer.
  Nine focused Vitest suites passed 609 tests in each of the four Node
  and build combinations. Public and cross-validation type checks passed.
- Strict Clippy passed on the libraries, binding tests and allocation test.
  The broader test lint run flagged existing `expect` and `panic` uses in
  the build-identity tests and their included build helper.
- Local logs and JSON observations are under `target/cow-local/`. These
  are development results. No macOS execution, clean successor
  qualification or hosted release acceptance is implied.

A hard bound on library-owned bytes still requires reservations before
allocation, a defined rejection path and accounting for concurrent work
and temporaries. A hard process limit requires host isolation and a
recovery policy. Keep both safety limits and check both macOS profiles
before treating the historical failure as resolved.

## Successor review

The isolated successor starts at `c1c239d`. Its scope excludes the
diagnostic macOS workflow, mapped-copy experiment, Pyodide work and
separate reduction and concatenation optimizations. The development
measurements above belong to the earlier checkout.

Review reproduced a partial update when the second paired index was
invalid. The first value became 77 and the ledger registered an extra
backing. With the repair, validation fails before any value changes.
Empty slices, empty in-place operations and all-false masks also used
to allocate a complete private buffer. The native regression now checks
for zero new backings, including a strided mask with true values outside
the selection, and exactly one allocation on the following real write.

Overlapping assignments and ufunc writes use fallible snapshots. The
allocation test denies the snapshot and the first private allocation
separately, then checks that a retry through a view succeeds. FFT output
publication avoids the previous conversions and additional full-size
snapshots after detachment. The paired output check covers adjacent
destinations with nonzero offsets and rejected overlapping outputs.

### Windows successor checks on December 15

With Node 22.22.3 and 24.15.0, each in debug and optimized builds,
the isolated code passed all 60 ordinary trials and all 60 instrumented
trials. The original ten batches, three turns and both strict limits
remain in force. Sampled maxima were 434.08 MiB RSS and 55.64 MiB
growth for ordinary builds, 434.14 MiB and 55.66 MiB with the ledger.
Each read-only batch registered four wrappers and one physical backing.
All eight combinations also passed the separate mutation checks.

One replay of each of five diagnostic schedules per combination of
runtime and profile confirmed the expected counts. The read-only burst
peaked at 320.61 MiB. Writing every copy still reached **980.23 MiB**
without intermediate turns. These diagnostic schedules cannot establish
a process-wide bound or qualify macOS.

The diagnostic Rust suites passed 835 tests in each profile, including
the four selected integration targets. The no-default-features library
and allocation tests passed 796 tests. Formatting, workspace Clippy,
allocation and example Clippy, binding test Clippy, package platform,
type, API, documentation and compatibility checks passed. Local review
logs are stored outside the candidate under `target/cow-review/` in the
development checkout. The first temporary release test directories
omitted the public API fixture. Restoring it from the candidate resolved
the import failure. All 13 focused Vitest suites passed 924 tests in
each of the four ordinary build and runtime combinations.

These are focused pre-commit checks. Run the [clean A3 matrix](alpha-candidate-preparation.md#52-ordered-verification-matrix)
on the immutable successor before using it for release qualification.

## macOS page lifetime after copy-on-write

At `3707c4c`, [the macOS trials](https://github.com/valerypopoff/ndarx/actions/runs/49389101496)
registered one 57,600,000-byte backing per rapid-copy batch. All six optimized
ledger trials dropped from six live backings to one at batch seven. RSS
remained near 497 MiB through batch ten. The 8 MiB pool cutoff excludes
those buffers. Returning a vector to the allocator does not guarantee a
drop in resident pages.

On macOS the native binding copies Float32, Float64 and Int32 inputs above
8 MiB directly into private anonymous mappings. A write that separates a
large shared owner uses the same allocation policy. Views keep the logical
owner alive and unmodified copies keep the physical mapping alive. The
last release unmaps it. Existing owned vectors retain their allocator.
Mapping failure returns a value error before replacing any shared data.
Neither the reporting schedule nor the pressure limits change.

For the separate diagnostic build described in [testing](testing.md#focused-macos-memory-investigation),
run each control in a new process after the ordinary and ledger trials.

```sh
node --expose-gc scripts/diagnose-page-reuse.mjs heap
node --expose-gc scripts/diagnose-page-reuse.mjs import
```

Both retain six last copies twice. The heap case fills vectors with ones.
The import case copies the same values from a typed array. Compare RSS
after all backings have been finalized, then after allocating again.
Forced collection isolates page release from scheduling. It cannot qualify
the ordinary workload or bound memory while owners remain live.
