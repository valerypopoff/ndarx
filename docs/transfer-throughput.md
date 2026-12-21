# Scheduling, throughput and memory in Node.js

## Pilot protocol

The [lifetime study](transfer-variability.md#does-a-promise-boundary-suffice)
observed lower peak RSS when requests yielded to Node immediates. The
primary question here is how much processing throughput changes when
yielding every 12 requests compared with a synchronous burst. Measure the
change in peak memory in the same processes. Treat the other intervals and
the resolved-Promise control as exploratory. No release or speed claims.

Use [the scheduling driver](../benchmarks/transfer-throughput.mjs) with
the same installed native package for every process. This study has its
own controls. It cannot substitute for or use the older transfer retry.

### Workload and clock

Each process loads the complete 100K-row Float64 projection with eight
columns and two outputs, resident weights, fresh request input, recomputed
population statistics and owned JavaScript output. Run 12 synchronous
warmups and three Node immediates before the measured stream. Do not force
collection. Keep the seven benchmark thread settings at one. They are
declarations, not measured thread counts.

Run 108 requests in one stream. Divide it into three consecutive groups
of 36 without inserting extra yields. All three-call cycles and the
specified batch sizes divide 36. Compare a synchronous burst, a resolved
Promise per call and Node immediates every 36, 12 or 1 calls. The final
scheduled wait counts too. A pending immediate checks event-loop progress.

Start the clock after preparing a fresh JS request and before importing
it. Stop after full result delivery and the scheduled wait. Hold the
current request and output through that wait. Then check request integrity,
the full independent oracle and the matching preflight digest before
dropping the references. Keep all calls, including stalls. Record peak
process RSS through request 108 including setup, sample RSS every 12
requests, and record whole-stream wall time including checks, input copies
and sampling. Work between calls may still affect later calls. A yielded
result remains live longer here than in the earlier memory-only study.
Do not pool the studies.

### Order and acceptance

Before each timing phase require three consecutive five-second windows
below 15% CPU over at most 36 readings. Record host utilization during
each child process, including the child itself. This diagnoses changes in
load without dropping runs after the fact. Stop on a busy host, failure
or inconclusive control. Keep failed attempts.

1. Run two labels of the same binary for both burst and turn-12 in four
   balanced blocks, one fresh sequential process per label and policy.
   Each condition occupies every position once.
2. Use the existing 5% relative MAD and 10% relative range limits within
   each process and across the four process medians per cell. Each round
   value is the mean of its 36 durations. Require all paired B/A latency
   ratios for both policies and their ratio of ratios between 1/1.10 and
   1.10. No comparisons proceed unless all checks pass.
3. After another quiet window run all five policies in ten balanced blocks
   with mirrored order. Apply the same stability limits across rounds and
   processes. Keep every pilot result even if unstable, suppressing the
   comparative summary in that case.

Within a block, throughput relative to burst is the burst median latency
divided by the policy median latency. Memory relative to burst is the
policy peak RSS divided by burst peak RSS. A stable pilot reports medians
of the ten paired ratios. The independent unit for subsequent planning
is a whole block. A pilot cannot establish generality or power by itself.
