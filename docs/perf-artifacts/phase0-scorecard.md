# Phase 0 Scorecard

- Tier: native
- force-wasm: off
- Samples: 1
- Baseline: D:\Programming\ndarx\benchmarks\baseline.phase0.json
- Guard pass: YES (0 failures)

| Row | Baseline ops/s | Candidate ops/s | Delta |
| --- | ---: | ---: | ---: |
| array_from_js_1K | n/a | 40147.7 | n/a |
| copy_1K | n/a | 273150.5 | n/a |
| add_alloc_1M | n/a | 391.9 | n/a |
| add_prealloc_100K | n/a | 17831.3 | n/a |
| sum_1M | n/a | 2881.4 | n/a |
| reshape_10K | n/a | 2288641.1 | n/a |
| indexing_ellipsis_0 | n/a | 429818.3 | n/a |
| fft_1024 | n/a | 50377.5 | n/a |
| cumsum_1M | n/a | 268.7 | n/a |
| sort_1M | n/a | 370.7 | n/a |
| concatenate_2x100K | n/a | 2201.9 | n/a |

