# Why the identical-package control varied

Investigation on 15 December 2026. The [protocol](node-array-study.md#timing-pilot-protocol)
and its [first control](benchmarking.md#first-transfer-control-15-december-2026)
remain frozen. All calculations below are exploratory. Every recorded
round still counts under the original 5% relative MAD and 10% relative
range limits.

## Three different effects

**The last block slowed across both labels.** Compared with each cell's
median over its first five blocks, the final process median rose in all six
cells. The six blocks each contain one A and one B process per boundary.
Grouping process means by block accounts for 89%, 85% and 76% of their
sum of squared deviations for resident, import and complete respectively.
This describes shared time variation in a small sample. Processes in one
block share conditions and the block index does not identify their cause.

| Boundary | Last block vs prior median A / B | Largest within-process round range | Largest range predicted by repeating cycle alone |
| --- | ---: | ---: | ---: |
| Resident | +17.3% / +14.0% | 26.57% | 3.52% |
| Import | +9.3% / +9.7% | 20.03% | 1.44% |
| Complete | +9.6% / +4.8% | 16.49% | 1.75% |

**Calls follow a three-position cycle.** Each worker makes 96 measured
requests in six groups of 16 after 12 warmups. Across the 12 processes per
boundary, the median latencies in positions 1, 2 and 3 were 5.52, 8.08,
9.61 ms for resident, 9.76, 10.09, 8.22 ms for import, and 9.87, 10.41,
8.46 ms for complete. The fastest position agreed in 12/12, 12/12 and
11/12 processes respectively.

Within each process, fit a separate mean to each position modulo three.
Divide the sum of squared deviations explained by these three means by
the total within-process sum of squares, pooling sums by boundary. The
cycle describes 89.9%, 61.0% and 61.2% of individual-call variability.
Each round includes five full cycles and one extra position. Reconstructing
round means from only the fitted phases gives the rightmost column above.
The imbalance contributes to noise but cannot by itself explain the
failed rounds. Twelve warmups or simply increasing the number of blocks
cannot be assumed to eliminate this effect.

**The driver delays native cleanup.** The [driver](../benchmarks/transfer-timing.mjs)
executes every request and verification in a single synchronous turn.
The native adapter relies on [wrapper finalization](native-memory-ownership.md).
The two large temporary matrices from subtraction and division and the
projection hold about 14.4 MB of Float64 payload per request. Import adds
6.4 MB. Over 108 calls these payloads alone correspond to about 1,483 and
2,142 MiB if all remain live. This matches the scale of the peak RSS.

## Independent lifetime experiment

Used the identical installed native binary, full oracle and 108 calls.
Two fresh processes per boundary per policy ran in synchronous, yielding,
yielding, synchronous order. The only scheduling intervention was one
`setImmediate` after each verified request. Both policies allowed three
turns at the end. No forced collection or comparative timing was used.

| Boundary | Synchronous peak RSS, MiB | After three turns, MiB | Yielding peak RSS, MiB |
| --- | ---: | ---: | ---: |
| Resident | 1,563–1,577 | 275–293 | 204–213 |
| Import | 2,217–2,219 | 297–343 | 188–232 |
| Complete | 2,219 | 300–311 | 194–231 |

The schedule directly affected retention. A separate instrumented pass
recorded GC events and process page faults. In the synchronous import
probe, median fault counts by position were 4,704, 5,095 and 1,569.
GC started inside all 32 third-position calls and none of the other 64.
The complete probe showed the same GC pattern. Thus GC frequency alone
cannot explain the slow calls. In the resident probe the phase of the
fault pattern shifted. The traces came from separate processes and cannot
be joined to the original latencies as if they were simultaneous. Windows
[libuv 1.51.0](https://github.com/libuv/libuv/blob/v1.51.0/src/win/util.c#L868)
reports the Windows page-fault count through the major-fault field. These
counts do not establish disk paging.

The original control has no per-call CPU, scheduling, GC or clock-speed
trace. Concurrent work was visible during later monitoring, including WSL
and Windows background processes. It is impossible to assign the original
late slowdown to a particular process from those later snapshots.

## Does a Promise boundary suffice?

The [lifetime experiment](benchmarking.md#transfer-lifetime-experiment)
varied how often the loop allowed a pending Node immediate to run.
The Promise control suspended the async function between requests while
keeping the pending immediate from running. The other three schedules
waited for an immediate after a fixed batch, except at the end. This
distinguishes suspension of the JavaScript function from progress through
the event loop.

On 15 December 2026, Windows x64, Node 22.22.3 and the same installed
native package from `493d30f`, 30 fresh processes completed 3,240 requests.
Each request checked 200,000 projected values, the output hash and
preservation of the input. Each cell gives both process peaks in MiB,
in forward and reverse pass order. Peaks include process setup and end
with the final request before the common three-turn drain.

| Policy | Resident | Import | Complete |
| --- | ---: | ---: | ---: |
| Synchronous | 1,577.4 / 1,576.9 | 2,218.7 / 2,219.0 | 2,219.0 / 2,219.1 |
| Resolved Promise every request | 1,577.3 / 1,577.4 | 2,218.8 / 2,219.0 | 2,218.9 / 2,218.9 |
| Immediate every 36 | 628.3 / 614.9 | 809.0 / 808.9 | 808.9 / 808.9 |
| Immediate every 12 | 315.0 / 275.7 | 339.5 / 341.0 | 339.2 / 339.9 |
| Immediate every request | 194.8 / 195.5 | 232.1 / 232.3 | 194.5 / 231.0 |

All six single-boundary comparisons between the Promise and synchronous
policies differed by less than 1 MiB. In both passes, each increase in
immediate frequency reduced the peak in every boundary. With complete
delivery, allowing a turn every 12 requests reduced peak RSS by about
85%. The marker confirmed event-loop progress only in the immediate
policies. The result supports a scheduling effect on memory lifetime.
It does not quantify the separate contributions of finalizers, allocator
reuse and collection. The interval of 12 is a measured point for this
fixture, not a general safe batch size.

The host was heavily loaded around collection. These are memory-only
observations from one binary on one machine with two passes. There is
no timing conclusion. Recheck the peak table and file identities with
`python -B verify.py` from the extracted private
`target/transfer-lifetime-01.zip` bundle.

## Decision

**Quiet window unavailable on 15 December.** Two guarded waits collected
180 five-second host readings. The lowest was 18.63%. Every run of three
readings included at least one at or above 25.79%. Later snapshots
showed active Python, WSL and Node workloads. There was no launch,
no second A/A result and no comparative pilot. The remaining retry
requires three consecutive readings below 15% before invoking the
unchanged driver. Keep the driver's additional readiness check in place.

Keep the current retry identical, including synchronous calls and all
thresholds. Preserve every raw duration. Treat any result as a synchronous
burst measurement. For a separate service workload, use the immediate
and Promise controls above and measure time to complete each full batch,
including the yield, as well as peak memory. Test any new timing schedule
with its own identical-artifact control before comparing implementations.
Keep its results separate. Neither memory experiment qualifies a release
or estimates the peer effect.

## Recheck the evidence

The private local bundle `target/transfer-variance.zip` contains the first
control, frozen runner source snapshot, diagnostic scripts and raw
observations. From the extracted directory, run
`python -B transfer-variance/verify.py` to reproduce the decomposition
and summarize memory and execution conditions without timing new calls.
The files include machine-specific paths and process names. Review them
before sharing. The retry guard is separate from this read-only analysis.
