# Standalone ndarx applications

Copy this directory next to a local installation of ndarx. The programs
use the public root and Node built-ins. Run `node run.mjs signal 3`,
`node run.mjs image 3` or `node run.mjs regression 3`. The final
argument is a repeat count from 1 to 10. Each command generates its own
deterministic MIT-licensed example data (no random seed or downloads).
Import the functions directly to process your own typed arrays.

## Alert ranking

```js
import { rankAlerts } from './alerts.mjs';
const alerts = Float64Array.of(
  7, 21, 1700000000000, 42,
  9, 13, 1700000000001, 60,
  7, 98, 1700000000002, 38,
  NaN, 5, 1700000000003, 11,
);
const top = rankAlerts(alerts, 2); // IDs 13 and 21
const queue = rankAlerts(alerts); // sensor IDs in order 13, 21, 98, 5
```

Each row holds severity, sensor ID, timestamp in milliseconds and reading.
Supply rows in arrival order. The [example](alerts.mjs) keeps equal
severities in that order, followed by unscored rows. It returns a fresh
flat Float64Array with every field attached to its original alert.
Pass a nonnegative safe integer to limit dispatch. Zero returns an empty
buffer. Omitting the limit or asking for more than the queue returns all
rows. For a partial result of up to 32 alerts, the example keeps a short
list of indices in JavaScript and copies only the winning rows. Shared
input needs a snapshot first. Larger requests use scoped full ranking.
Run `node --test alerts.test.mjs` here to verify ordering and ownership.

## Interval energy costs

Use cumulative kWh readings in row-major order, one row per time
boundary and one column per meter. Supply one price per kWh per
interval. The price applies to every meter. The output is the running
cost since the first reading, one row per interval, in the price currency.

```js
import { runningEnergyCost } from './energy.mjs';
const readings = Float64Array.of(100, 20, 102, 24, 105, 24);
const prices = Float64Array.of(.125, .25);
const costs = runningEnergyCost(readings, 2, prices);
// Float64Array [0.25, 0.5, 1, 0.5]
```

The [example](energy.mjs) takes differences down the rows, multiplies
by time-varying prices and accumulates each meter separately. Readings
must be finite and nondecreasing. Split the series at outages or counter
resets. Negative prices are allowed. This estimates costs without
currency rounding. Run `node --test energy.test.mjs` in this directory
to check a year of quarter-hour data.

## Missing sensor readings

This example uses [nanstdColumns](../../docs/development.md#raw-channel-reductions).
Each row contains two sensors. Missing values affect only their own
column. A faulty infinite reading leaves that column's spread undefined.

```js
import { sensorSpread } from './sensor-spread.mjs';
const result = sensorSpread(Float32Array.of(1, 8, NaN, 8, 5, NaN), 2);
// result.missing is 2 and result.std is Float32Array [2, 0].
```

Use [sample spread](../../docs/development.md#statistics-with-missing-readings)
when estimating from a sample. The example reports population spread.

## Three-axis vibration levels

Use calibrated, gravity-removed samples in x, y, z order. The units of
the result match the input acceleration. This measures total vibration
across the band. Use the spectral monitor to locate individual tones.

```js
import { vibrationLevels } from './signal.mjs';
const { axes, resultant } = vibrationLevels(Float64Array.of(3, -4, 0, -3, 4, 0));
// axes contains [3, 4, 0] and resultant is 5.
```

The example uses [rmsColumns](../../docs/development.md#raw-channel-reductions) and takes
the Euclidean norm of the three results. Each frame owns its output.
An incomplete frame or nonfinite level throws.

## Depth camera

[depthFrame](depth.mjs) takes a Float32Array of interleaved x, y, depth
and confidence values in raster order. It rejects points with nonfinite
coordinates, nonpositive or excessive depth, or confidence outside
the accepted range. Thresholds are inclusive and round to Float32.

```js
import { depthFrame } from './depth.mjs';
const pixels = Float32Array.of(1, 2, 3, 0.95, 4, 5, 6, 0.3);
const { depth, xyz } = depthFrame(pixels, 0.8, 8);
// depth holds [3, 0] for display. xyz holds [1, 2, 3] for geometry.
```

Both outputs own their bytes. The depth plane preserves pixel positions
with zero for invalid pixels. The compact cloud keeps the surviving points
in input order. The example calls `selectFloat32Rows` directly. It also
works as `scope.selectRows` inside a Float32 scope. The smallest positive Float32 value, `2 ** -149`,
implements a strict positive depth check with inclusive bounds.

For live frames, allocate once and pass the same buffers on each call.
Consume the results before the next frame overwrites them.

```js
const rows = pixels.length / 4;
const buffers = { aligned: new Float32Array(rows), selected: new Float32Array(3 * rows) };
const frame = depthFrame(pixels, 0.8, 8, buffers);
// Use frame.xyz for the valid prefix. Keep buffers.selected at full capacity.
```

See the [application comparison](../../docs/benchmarking.md#fused-float32-row-selection).

## Live telemetry dashboard

A dashboard can keep a single chronological frame and advance one batch
on each update. When the input comes from two synchronized Float64
streams, supply the number of columns in the left stream as the fourth
argument. The right stream supplies the remaining columns. Both must
contain complete row-major batches in separate storage from the panel.

```js
import { telemetryFrame } from './telemetry-frame.mjs';

const panel = telemetryFrame(2, 3, 3, 2); // two rows, three columns, three batches
const memory = Float64Array.of(120, 32, 124, 33);
const buffers = Float64Array.of(8, 9);
const frame = panel.append([memory, buffers]);
console.log(frame.slice(-6)); // 120, 32, 8, 124, 33, 9
```

Pass an array of pairs to `panel.reset` for a complete refresh. This
path uses `interleaveFloat64Into` and accepts ordinary,
unshared Float64Array views. For existing Float64 matrices, omit the
fourth argument and supply one matrix per batch.

```js
import * as np from 'ndarx';
import { telemetryFrame } from './telemetry-frame.mjs';

const panel = telemetryFrame(2, 2, 3); // two rows, two counters, three batches
const frame = panel.append(np.array([[120, 32], [124, 33]]));
console.log(frame.slice(-4)); // newest readings, earlier slots start at zero
```

Use `panel.reset(batches)` to initialize from a complete history. Each
`append` shifts old rows in place and writes directly into the last
slot using `copyToFloat64Array` for matrix inputs. Treat the view as
read-only and consume it before the next update. Copy it if you need a
snapshot or a transferable buffer. For independent full replacements
on Wasm, prefer `np.toTypedArray(np.concatenate(batches))` when latency
matters. Run `node --test telemetry-frame.test.mjs` to check the example.

## Telemetry compression

`compressTelemetry(values, width, fraction = 0.99)` in `telemetry.mjs`
takes a row-major Float64Array of nonnegative integer byte counters.
Each row is one sample. Keep all columns in the same units. The function
centers each column and keeps the fewest principal components that
explain the requested fraction of total centered variation.
`restoreTelemetry(archive)` reconstructs approximate readings from the
mean, scores and axes. Constant traces store just the mean and dimensions.

This is lossy compression for trend analysis. A high overall variance
fraction can hide spikes in a small counter. Keep raw samples for exact
limits or incident review. Compare payload sizes before storing the
archive because high-rank input may expand.

```js
import { compressTelemetry, restoreTelemetry } from './telemetry.mjs';
const trace = Float64Array.of(100, 10, 200, 20, 300, 30, 400, 40);
const archive = compressTelemetry(trace, 2);
console.log(archive.rank, restoreTelemetry(archive));
```

## Forecast preparation

`prepareForecast(data, width, split, features)` in `prepare.mjs` accepts
a chronological Float64 table with a timestamp, sensor reading and quality
flag pairs, then a target. For example, with three sensors and eight
columns, `prepareForecast(data, 8, 800, [2, 0])` trains on rows 0–799
and holds out the rest. The model sees the third and first sensors in
that order. By default the caller supplies cleaned readings and flags
are excluded from the model.

```js
const sensors = table.getItem(':,1:-1:2');
const train = sensors.getItem(`:${split}`).take(features, 1);
const test = sensors.getItem(`${split}:`).take(features, 1);
```

The slices share the imported table. Only selected features are gathered.
The training mean centers both partitions to avoid leaking future data.
The returned `center`, `trainX`, `trainY`, `testX` and `testY` own their
data. Run `node --test prepare.test.mjs` to check ordering and isolation.

For raw readings, use `prepareForecast(data, 8, 800, [2, 0], { requireQuality: true })`.
Within each original time partition, keep only rows with a finite target,
finite selected readings and a quality flag of 1 for each selected sensor.
Unselected sensors have no effect. An empty partition raises a RangeError.
The training mean uses only retained training rows.

Quality filtering normally packs the selected readings and targets directly
into one private Float64 buffer. The example reuses it for both partitions
and later calls. Each import takes an independent snapshot, so keeping an
earlier result is safe. Shared input gets a local snapshot before filtering.
The workspace grows up to 4 MiB per loaded module. Larger requests use
the table and mask path without growing the cache.

On that path the same mask selects features and targets in chronological order.
For a partition with one 0/1 byte per observation, the selection is

```js
const mask = np.equal(np.fromUint8Array(flags, [flags.length]), np.ones([1]));
const x = input.booleanMask(mask, [2, 0]);
const y = labels.booleanMask(mask);
```

Here `input` is the partition's sensor view and `labels` is its target
column. The column list is relative to that view. When all rows pass,
the example uses the existing column gather and label copy.

## Seeded sensor populations

Run `node populations.mjs` here to fit 64 simulated sensor populations
and report healthy false alarms and detection rates for three fault sizes.
The output includes the IDs with the lowest and highest rates.
Reproduce any population independently of its original execution order.

```js
import { createRng } from 'ndarx';
import { simulatePopulation } from './populations.mjs';

const rng = createRng(42, 7);
const probability = rng.uniform();           // number in [0, 1)
const samples = rng.normal([100, 2]);        // owned Float64 ndarx array
const buffer = new Float64Array(100);
rng.fillNormal(buffer);                      // overwrite the supplied view
console.log(simulatePopulation(20261218, 21));
```

Use `uniform` for unit uniform draws and `normal` for standard normals.
A length or shape requests an array. `fillNormal` and `fillUniform`
accept non-shared Float64Array views. Calls advance a local generator.
Recreate the same seed and stream to replay the sequence.

The experiment varies sensor baselines, noise, spread and signed load
sensitivity. A shift of four adds four noise standard deviations to
load. Only the training window determines which sensors to keep.
Independent healthy data sets the cutoff. Evaluation counts alerts
without storing a score vector for each window.

## Sensor anomalies

Wasm training uses `withFloat64Scope` to release intermediate matrices immediately.
The fitted scorer keeps independent statistics and can outlive later
training calls, including failed fits.

Fit a baseline on healthy temperature and load readings. The synthetic
sensor bank also includes a duplicate temperature channel, a constant
channel and a reversed, slightly noisy load channel.

```js
import { fitScreenedDetector, calibrate } from './anomaly.mjs';
import { sensorBank } from './calibration.mjs';

const { kept, dropped, score } = fitScreenedDetector(sensorBank(8192, 101), 5);
console.log(kept, dropped); // Keep columns 0 and 3. Inspect each rejection.
const { threshold } = calibrate(score, sensorBank(32768, 202), 0.01);
const alerts = Array.from(score(sensorBank(100, 303)), x => x > threshold);
```

Screening uses only training rows. Put preferred sensors first. The
example skips constant channels and drops a channel if its absolute
Pearson correlation with any retained channel reaches 0.999. Pass a
different cutoff as the third argument. It factors the retained
correlation matrix and scales each row of the factor by the corresponding
sample standard deviation. Supply the original column order and units on
every call. Scoring reads retained channels directly.

Review the dropped list. A fault confined to a discarded sensor is
invisible to this model. Pairwise screening cannot remove every linear
dependency. Use `fitDetector` for a known independent set. Both paths
require more training rows than retained features and a positive-definite
model. Neither adds regularization.

Calibration estimates the median and 99th percentile of squared
Mahalanobis distances in a separate healthy window. Scores equal to the
cutoff stay normal. For a precomputed boolean mask, `np.countNonzero(mask)` counts alerts
without gathering scores. For existing Float64 scores, `countAlerts(scores, threshold)`
uses a scoped comparison on ndarx vectors or a direct loop on a Float64Array.
Use `score.countAbove(batch, threshold)` when scoring only for a count.
Run `node calibration.mjs` here to measure false
alarms, missed faults and the median shift on independent synthetic
holdouts. Run `node --test anomaly.test.mjs` to compare with the original
two-sensor model.

## Resistor network

`network.mjs` builds a dense conductance matrix for a small network.
Each edge lists two node indices and resistance in ohms. Use -1 for
ground and give every node a path to ground. The two columns below
inject one ampere at node 0 and node 1 respectively.

```js
import * as np from 'ndarx';
import { voltages } from './network.mjs';

const edges = [[0, 1, 2], [1, -1, 4]];
const currents = np.array([[1, 0], [0, 1]]);
console.log(voltages(edges, currents).tolist()); // [[6, 4], [4, 4]] volts
```

Run `node --test network.test.mjs` here. The example solves all load
cases with one `solve` call. A floating network has no unique voltage
reference. The tests include a detected singular circuit and recovery.

## Regression diagnostics

`diagnoseFit(design, targets)` in `influence.mjs` returns coefficients,
row leverage and signed leave-one-out errors (observed minus predicted).
Supply a fixed, well-conditioned Float64 design with more rows than
columns and a Float64 target vector. Include a column of ones for an
intercept. Run `node --test influence.test.mjs` here or
`node benchmarks/p0/influence.mjs check` from the repository root.

For repeated JS batches use `diagnoseBatch(design, targets, columns)`.
Pass two Float64Arrays with the design in row-major order. All three
outputs are independent Float64Arrays. The Wasm path uses scoped
factorizations and a solve so the large Q matrix can be released before
the next request. Native uses direct calls. Both leave the original data intact.

For row i the squared norm of Q's row is its leverage h. Dividing the
ordinary residual by `1 - h` gives the error when that row is omitted.
A large leverage identifies an unusual combination of predictors.
A large deletion error identifies a poor prediction. They can occur
on different rows. The example checks a conservative condition bound on R and uses its
singular values when the bound is inconclusive. It rejects unstable
fits and deletions.
If preprocessing depends on the deleted row, refit that step too.
For forecasting, keep the chronological holdout for measuring future
performance. These diagnostics only describe the fitted observations.

## Train and predict

For repeated jobs, `trainAndScoreBatch` accepts the same arguments as
`trainAndScore` and returns a reusable model, an independent Float64Array
of predictions and the mean absolute error. Native uses the ordinary
solver. Wasm uses `withFloat64Scope` for the entire job. Both split by
time before quality filtering. Training statistics never include test
rows. Both use the reusable preparation buffer described above. When a
partition exceeds the workspace budget, the scoped mask path uses

```js
const mask = s.rowMask(flags);
const x = s.booleanMask(readings, mask, columns);
const y = s.booleanMask(targets, mask);
```

On the mask path, when every row passes, use `s.take(readings, columns, 1)` and
`s.copy(targets)`. Only the model center and coefficients need
`s.keep`. Use `predictForecast` with the returned model after the scope
closes.

### Forecast safeguards

When a predictor or target has a large common offset, such as Unix
seconds with sub-microsecond differences, use the **relative** option.
Column zero of the table is still metadata. To fit time as a feature,
include it in a selected sensor column with its quality flag.

```js
const batch = trainValidatedBatch(table, 4, 64, [0], {
  centering: 'relative', requireQuality: true,
  maxConditionNumber: 1e6, maxHoldoutMAE: 0.3,
});
const future = predictForecast(batch.model, nextReadings);
```

Choose the holdout limit in target units. Relative centering subtracts
the first accepted training row from each feature and the training target
before computing means. The model stores `reference` and `targetReference`.
Its `center` and `targetMean` describe differences from those references.
Keep all four fields and use `predictForecast` to restore the target last.
Reconstructing predictions from the absolute intercept can lose precision.
When fitting in steps, pass the option to `prepareForecast`.

Use this mode for tightly clustered readings. A distant first observation
can lose small differences during subtraction. The default stays unchanged.
Neither mode can restore time differences already rounded away on input.

`forecast.mjs` fits a linear model with an intercept, scores held-out
observations and predicts new readings. Run `node --test forecast.test.mjs`
for a complete example with quality flags and duplicate features.

```js
import * as np from 'ndarx';
import { trainValidatedBatch, predictForecast } from './forecast.mjs';

// Each row holds time, sensor A, flag A, sensor B, flag B and target.
const data = new Float64Array([
  0, 0, 1, 0, 1, 5,
  1, 1, 1, 0, 1, 7,
  2, 0, 1, 1, 1, 2,
  3, 1, 1, 1, 1, 4,
  4, 4, 1, 2, 1, 7,
]);
// The last labeled row moves the sensors outside their training range.
const { model, predictions, mae } = trainValidatedBatch(data, 6, 4, [0, 1], {
  requireQuality: true, maxConditionNumber: 1e6, maxHoldoutMAE: 0.1,
});
const next = predictForecast(model, np.array([[5, 2]]));
console.log([...predictions], mae, next.tolist()); // approximately [7], 0, [9]
```

Choose limits for your feature scales and target units. Put representative
independent sensor shifts after the training split. The example helper
throws on a conditioning warning (`error.cause.code`) or an unacceptable
holdout mean absolute error. Keep the previous approved model on failure.
For reporting without rejection, call `trainAndScoreBatch` directly.

Pass `diagnostics: true` to `trainAndScore`, `trainAndScoreBatch` or
`fitForecast(prepared, options)` to inspect the centered training features.
`model.diagnostics` gives `rank`, `fullColumnRank`, `conditionNumber`,
`cutoff` and an independent Float64Array of `singularValues`. Omit the
option to skip the report. The intercept is fitted separately.

Set `maxConditionNumber` on any of these three functions for a training-time
warning. Choose a finite limit of at least 1 using your feature scales and
holdout results. The example's 1e6 is illustrative. The model has a
`conditionWarning` only when the design lacks full column rank
(`RANK_DEFICIENT`) or the ratio exceeds the limit (`ILL_CONDITIONED`).
Equality passes for full-rank designs. Each warning includes a message,
rank, measured condition number and configured limit. The caller decides
whether to log it or withhold predictions. Omit `diagnostics` to avoid
retaining the spectrum. Omit both options for the ordinary fit.

Check `fullColumnRank` first. A large condition number can indicate
sensitivity even at full rank. Feature units affect this number. Test
predictions where correlated sensors can change independently before
relying on the fit. See the [shifted sensor example](../../docs/workflow-comparison.md#forecast-conditioning).

The training partition supplies both feature and target means. The model
stores those means, the weights and the equivalent intercept in original
coordinates. Prediction uses centered arithmetic to avoid cancellation
around large feature offsets. Pass new readings in the selected feature
order, without flags or targets. Mean absolute error uses retained test
rows only. Keep the model for repeated calls without retaining the training
matrix. The solver itself fits no implicit intercept.

## Vibration monitor

`vibrationMonitor(length, sampleRate, firstBin, lastBin)` in
`signal.mjs` prepares a reusable monitor. Call
`monitor.run(samples)` with a finite Float64Array. The demo removes
gravity and finds a 60 Hz component of about 1.499 m/s². Amplitudes
start at `firstBin` and use peak units. Frequencies are bin centers
without interpolation or windowing. Peaks within 1e-12 relative tie
at the lower bin. Use up to 4,096 samples and any consecutive positive
bins below Nyquist. Invalid lengths and bands with no amplitude above
1e-12 of the largest change from sample zero throw.

For example, `vibrationMonitor(4096, 16384, 1, 2047)` reports the entire
positive band at 4 Hz spacing. The monitor uses `rfft` for more than 64 bins
and for 64 bins on a 4,096-sample frame. It exports just the requested
components and reuses the real export for amplitudes. Other bands keep
the sine/cosine projection. Pass `'fft'` or `'bank'` as a fifth argument
to compare them. Use `'full'` for the previous full FFT control.
The bank is limited to 64 bins. To reconstruct a frame,
pass the full complex spectrum to `ifft` before taking amplitudes.

On Wasm each call uses one `withFloat64Scope`. It borrows the projection
bank when needed and releases all private arrays before the next frame,
including after a rejected frame. Each amplitude vector has independent
storage. Use the updated checkout for the full FFT control, which uses
the new scoped `fft` for real vectors. Run `node --test signal.test.mjs`
to compare the spectra and check recovery.

## Vibration notch filter

```js
import { vibrationNotch } from './signal.mjs';
const filter = vibrationNotch(4096, 4096, 49, 51);
const samples = Float64Array.from({ length: 4096 }, (_, t) =>
  9.81 + Math.sin(2 * Math.PI * 17 * t / 4096) + 2 * Math.cos(2 * Math.PI * 50 * t / 4096));
const cleaned = filter.run(samples); // Independently owned output.
const destination = new Float64Array(samples.length);
filter.run(samples, destination); // Reuse this destination on the next frame.
```

For a periodic 4,096-sample block at 4,096 Hz, this removes bins 49
through 51 Hz while keeping the offset and 17 Hz vibration. Reuse the
same filter for subsequent blocks. For streaming, pass a separate non-shared
Float64Array of exactly the frame length. The filter returns that view and
overwrites it only on success. Consume its contents before the next call.
Omit the destination to retain independent frames. Underneath, the
supported `filterFloat64Frame(samples, gain, true, destination)` uses the
cached real transform plans and a shared scratch buffer per thread.
Pass `'full'` as the fifth argument to `vibrationNotch` for the full FFT
comparison. Both methods multiply both quadratures by the same gain.

The band must contain a bin strictly between DC and Nyquist. The
example accepts 3–4,096 samples. A sharp frequency mask can ring and
off-bin tones can leak. The example treats each frame as periodic and
does not join arbitrary streaming blocks seamlessly.

## Camera color correction

`colorCorrector('RGB')` or `colorCorrector('BGR')` in `image.mjs`
creates a reusable green-spill correction. Call
`corrector.run(bytes, width, height)` with tightly packed row-major
Uint8Array or Buffer data, including an offset view.
`np.fromUint8Array(bytes, [width * height, 3], 'float32')` widens the
selected channels. The fixed matrix uses multiples of 1/16, so Float32
represents every product and sum exactly for byte inputs.
`np.toUint8ClampedArray` returns owned RGB bytes, rounding ties to even.
Neither conversion needs a JavaScript float buffer per frame. Above
131,072 pixels the native client combines two byte blocks to limit
peak matrix storage. Incorrect lengths, invalid
dimensions and more than 262,144 pixels throw.

Run `node run.mjs image 3 corrected.ppm` to write the 160 × 90 card
as a binary PPM file. Its first pixel is [0, 0, 34]. Existing files
are never replaced.

## Power calibration

Call `fitPowerModel(trainingTemperatures, trainingWatts)` from
`regression.mjs` with two aligned Float64Arrays. Use the returned
`model.run(testTemperatures, testWatts)` on separate observations.
The example simulates a temperature-dependent load sampled every
15 minutes with one spike during training. Ordinary least squares
includes that spike. Expect about 12.47 W/°C, 400.74 W at 0 °C and
2.24 W held-out RMSE. Residuals are measured minus predicted watts.
Use 2–100,000 training and 1–100,000 test rows. Length mismatches,
constant predictors, nonfinite readings and overflowing fits throw.
For extreme readings, the fit rescales each training column by a power
of two before computing centered dot products. It reports the slope in
the original units. If squaring residuals overflows or loses tiny errors,
the model recomputes RMSE relative to the largest absolute residual.
Predictions and residuals must still fit in Float64.
The model checks lengths before projection. A nonfinite input always
produces a nonfinite sum of squared errors, which triggers a separate
validation pass to distinguish bad readings from an overflowing square.
For large macOS Wasm batches the model keeps one private scratch vector
of at most 800,000 bytes. Predictions and residuals are independent
fixed-length views on separate resizable buffers in that path. Keeping
an earlier result is safe across later calls and rejected requests.

`setup` counts one-time transfers and `copies` counts one request.
Both measure typed-array payloads at the public API boundary. Scalar
returns, JS result construction, file writing and backend scratch
storage are excluded. Reuse the monitor, matrix and model across calls.

## Development checks

For extreme vibration readings, the monitor rescales the frame before
centering and projection. It chooses the winning bin in scaled units,
then restores amplitudes to the input units. A winning amplitude that
rounds to zero or overflows cannot be reported and raises a range error.

Use three repetitions per case, one process per task, ordinary GC,
60 seconds per process, peak RSS below 1 GiB and RSS growth below
128 MiB between the first and last completed requests. Sample after
one event-loop turn per response. Test rejection then recovery on the
same plan. The external verifier checks the full result of each run.

| Task | Workload and output | Acceptance |
| --- | --- | --- |
| Signal | 255 Float64 accelerometer readings at 1020 Hz, bins 8–32, dominant 60 Hz | All one-sided peak amplitudes within 1e-10 absolute plus 1e-10 relative of direct DFT, exact winning bin |
| Image | 160 × 90 interleaved RGB8 patch with a 13-byte prefix, RGB8 output | Exact geometry and every channel byte after clamping and rounding |
| Regression | 512 training and 128 held-out Float64 temperature and power readings in °C and W | All predictions, residuals and fit statistics within 1e-9 absolute plus 1e-11 relative of scalar least squares |

The signal tolerance covers accumulation and trigonometric differences.
The image uses binary fractions so half-byte ties are exact. For large
intercept tests use exact binary fractions and require exact answers.
