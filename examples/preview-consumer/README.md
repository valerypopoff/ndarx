# Telemetry-analysis consumer

This standalone Node.js application turns a bounded, numeric telemetry CSV into
per-channel means, population standard deviations, an 8-by-8 correlation matrix,
and the five strongest channel pairs. It uses only the supported `ndarx` root API.
The generated data is synthetic, not a customer's workload.

Float64 is the default. Use `--dtype float32` to round at CSV ingress,
run ndarx operations in Float32 and export Float32 results.
Report numbers are JSON. `maxInputRounding` measures the largest input change
separately from computation error. The worker rejects overflow and columns
that become constant at the requested precision.

On Windows x64 use Node 22 or 24. Copy the supplied example files, including
the `batch-preprocessing` subdirectory, into a fresh project **outside the
ndarx checkout**. Check each file and both archives against the supplier's
SHA-256 list with `Get-FileHash -Algorithm SHA256`. Keep the originals.
Run from the copy and replace the archive placeholders with actual paths.

```powershell
npm init -y
npm install --ignore-scripts --omit=optional <root-archive.tgz> <windows-x64-archive.tgz>
node -e "console.log(require('ndarx').showRuntime())"
node --test batch-preprocessing/client.test.mjs
node generate-csv.mjs telemetry.csv 250000
node run-worker.mjs telemetry.csv 3 native > report.json
node run-worker.mjs telemetry.csv 3 native --dtype float32 > report32.json
node --test analyze.test.mjs
```

Check for `native` and the expected build revision before large jobs. The
tests should have zero failures and skips. The two reports should name
the requested precision, 250000 rows and three runs. See
`batch-preprocessing/README.md` for the batch API and expected shape.

To upgrade, install the new pair and its own examples in another empty
project, repeat these checks, then switch to it. To roll back, switch back
to the previously verified directory or repeat its installation from the
saved files. Never mix revisions or rely on npm replacing same-version
archives in place. In the disposable project, uninstall with
`npm uninstall --ignore-scripts ndarx ndarx-win32-x64-msvc`. Check that
`npm ls --depth=0` no longer lists either package. Keep data and original
archives separate.

If the default npm cache
is not writable, add `--cache <writable-directory>`. `--offline` is optional and
works only when the transitive packages are already cached. There is no supported
public npm release yet. The generator refuses to overwrite an existing file.

For natural Wasm fallback, use another empty project, install only the root archive
with `--omit=optional`. The worker checks its actual backend even if the tier
argument is omitted. Wasm preview jobs allow at most 100,000 rows across
iterations. For example, generate a 10,000-row file and run
`node run-worker.mjs small.csv 3 wasm --dtype float32`. Use native for
larger work. For isolated lifetime diagnosis only, an explicit `wasm` tier
and `--diagnostic-wasm` permit the historical stress case under the same
deadline and RSS guard. The report identifies this exception.

For a larger exercise:

```powershell
node generate-csv.mjs telemetry-1m.csv 1000000
node run-worker.mjs telemetry-1m.csv 10 native > stress-normal.json
node --expose-gc run-worker.mjs telemetry-1m.csv 10 native > stress-gc-diagnostic.json
```

The ordinary run is important: forced garbage collection can hide allocation-
lifetime problems. The baseline `5d1616b` package reached roughly 2.8–2.9 GiB RSS
on native and 1.3–1.5 GiB on Wasm during ten million-row iterations without forced
collection. This was not a recommended steady-state memory budget. The later
native backing-pressure and facade-metadata repairs passed six fresh installed
million-row runs on Node 22/24 below the unchanged 1 GiB limit, without forced GC;
their worst sampled observation was 986.4 MiB. The subsequent row-broadcast copy
reduction passed six new installed runs at 697–772 MiB. The October 11 variance/std
copy reduction passed six runs at 686.0–771.5 MiB. Its October 15 ordinary-build
confirmation passes six runs at 694.7–771.4 MiB. A combined mean/std borrowing
prototype failed the native soak and was rejected; axis borrowing is deferred.
Wasm still crosses the
same limit on both Node majors: **Wasm lifetime remains an open product issue**
under a documented storage/ownership design hold. These are local sampled
observations, not a universal memory bound or release-readiness claim.
Keep the explicit `native` expected-tier argument for heavy native
experiments so an automatic fallback cannot be mistaken for a native result.
Use one bounded job per worker for application experiments; do not
treat this example as a production server or launch unbounded concurrent jobs.
See the [current development result and remaining work](https://github.com/valerypopoff/ndarx/blob/main/docs/developer-preview.md#float32-application-workloads-2026-12-12).

`run-worker.mjs` keeps parsing and synchronous ndarx calls off the main thread,
returns only the small report, samples process RSS, records a 20 ms heartbeat,
and terminates its worker after five minutes or when sampled process RSS reaches
1 GiB. It also refuses to start if process RSS is already at that limit. A budget
failure exits nonzero with diagnostic JSON on stderr, not a successful report
on stdout. The historical million-row Wasm stress case requires explicit
`wasm --diagnostic-wasm` and may still hit this guard. Sampling can
miss transient peaks, so this is a safety stop rather than an OS-enforced memory
cap. Do not raise the limit to turn the failing acceptance run green.
`analyze.mjs` runs the same job
directly and blocks its calling thread during parsing and numerical work.
The input format is intentionally restricted: exact header, sequential sample
IDs, eight unquoted finite numeric channels, 2–1,000,000 rows, at most 256 MiB,
and nonconstant columns. The parser reads one bounded file buffer, counts
line breaks before allocating the matrix and decodes one row at a time.
This is not a general-purpose CSV importer.

Every iteration checks all 80 outputs (8 means, 8 scales, 64 matrix cells) against
an independent plain-JavaScript calculation. Float64 requires absolute error
below `1e-6` against the represented reference. Float32 requires relative scale error below `1e-5` and center
error below `1e-5` times the reference scale before adding offsets back.
Correlation allows `1e-6 + 1e-5 × |reference|`. Reported means additionally
allow one Float32 rounding step (`2^-23 × |mean|`) and `1e-6` absolute.
`maximumError` is the largest reported output error. `maximumBudgetFraction`
includes the rounding checks below and must stay below one.
Float32 uses a separate transposed copy for fast-axis
statistics. The report records its cost as `statisticsCopy`.
The reference uses compensated differences from the reading closest to
zero, or from zero for mixed signs. The worker separately divides each
column by a power of two and subtracts a compensated estimate of its
center in JavaScript before storing the differences in the parser-owned
array. It restores the original units for reported means and scales.
Correlations use the standardized differences.

For Float64 columns where the absolute reference mean or population
scale reaches `2^29`, the worker computes the two reported statistics
from exact integer moments of the parsed values and rounds once to the
nearest Float64, breaking ties to even. The restored ndarx statistic and
the compensated estimate must each be within
`Number.EPSILON × (|rounded answer| + 8 × population scale)` of that result.
`maximumRoundingCorrection` records the largest change to a restored
ndarx statistic in original units. The extra work is included in
`oracleMs`. Correlations still use the ndarx results.

Tests check the reference against analytic scales and correlations. The report separates CSV
parsing, oracle, import, and numerical times; `numericMs` includes the small output
validation/report work. Stage times are diagnostic. `memoryAfterYield` follows
three event-loop turns, with collection requested only when `explicitGc` is true.
RSS is sampled, includes CSV/JS/runtime/backend storage, and is not peak memory.
Timing includes host noise and does not establish a NumPy or competitor claim.

Dense transpose matmul supports `matmul(standardized.T, standardized)` without
an explicit copy. However, the ordinary CSV experiment raised sampled peaks to
as much as 1,016 MiB versus the accepted roughly 694–772 MiB control. The example
therefore retains `standardized.T.copy()` and the `transposeCopy` stage. This
rejects an application optimization, not the correctly implemented matmul
capability. Earlier `transposeView` reports are preserved as adverse evidence.
The repeated-job schedule and safety limits remain unchanged.
Native/Wasm core GEMM may still allocate packing workspace.

For **diagnosis only**, opt into bounded phase tracing in a fresh worker:

```powershell
node run-worker.mjs telemetry-1m.csv 10 native --trace-memory > trace.json 2> trace-failure.json
```

For the same diagnostic on a root-only install, replace `native` with
`wasm --diagnostic-wasm`. `memory-trace.mjs` records parse/load and
numerical phases, process memory, generated NdArray wrapper registrations and
actual finalizations, and observed Wasm linear-memory capacity. It temporarily
instruments import-time constructors, restores them immediately, and keeps at
most 128 numeric-only records plus weak references to memories. Failed runs
preserve partial phase records on stderr. Tracing can change GC timing: never
use it, or `--expose-gc`, for the ordinary acceptance or a speed comparison.
The default workload and report have no trace field or registry instrumentation.

The 30 tests cover parser and reference behavior, bounded worker shutdown,
failure reports, tracing and default-versus-trace equality. Five require an
installed consumer. They include a 100,000-row constant CSV, a single
constant channel among varying channels and adjacent large Float64 values.
Run these after installing the archives. The separate manual native
100-batch soak lives in the main repository (`npm run memory:soak:native`), not
in this standalone application's package.

To check the installed public declarations, use an available TypeScript compiler
(the test does not import ndarx source):

```powershell
node <path-to-typescript-cli> --strict --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext typecheck.mts
```
