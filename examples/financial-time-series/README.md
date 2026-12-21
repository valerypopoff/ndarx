# Rolling two-series statistics

With Node 22 or 24 in a project containing the installed ndarx package,
run the sample from this directory.

```powershell
node rolling.mjs prices.csv 2 3 daily
node --test rolling.test.mjs
```

The arguments are the input path, returns per window, optional repetitions
(1–10), optional date policy and optional expected backend (`native` or
`wasm`). Omit the backend for normal selection. The same entry point exports
`analyzePrices(file, window, { iterations, dates, expectedTier })`.

Supply UTF-8 unquoted CSV with the exact header in prices.csv. Each row
contains an increasing ISO calendar date and two finite, strictly positive
decimal prices. Use 3–10,001 rows and at most 2 MiB. The default `daily`
policy rejects missing calendar days. Choose `observations` for irregular
dates. It treats successive observations as one interval without filling
gaps or adjusting for elapsed days. Duplicates and reversed dates fail.

For a window of W simple returns, W+1 successive prices contribute.
The JSON includes the ending date, each sample standard deviation and
the sample covariance, all using denominator W−1. Returns are fractions,
covariance is in squared fractional units and neither is annualized.
The sample's first window ends on 2024-03-01, with both standard
deviations approximately 0.53033008589 and covariance −0.28125.
Repeated calls report timings for each iteration and the last result.

Calculations use Float64 on the represented prices. The client materializes
translated windows for stable centering. Memory and work scale with
`(observations - W) × W`. Across the requested repetitions this product
must be at most 100,000 per series on Wasm or 1,000,000 on native.
Non-finite returns or outputs fail. The sample data are synthetic (MIT).
