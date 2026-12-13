// Independent answers shared by the matrix and portable evidence tests.
import { generateRequest } from '../../examples/batch-preprocessing/contract.mjs';
import { referenceStatistics } from '../../examples/preview-consumer/analyze.mjs';
import { channels, fixtures } from './application-cases.mjs';

export function telemetry(csv, context, packageEntry) {
  const lines = csv.trim().split('\n').slice(1);
  const values = lines.flatMap(line => line.split(',').slice(1).map(Number));
  const represented = context.dtype === 'float32' ? values.map(Math.fround) : values;
  const ref = referenceStatistics(represented, lines.length);
  const correlationMatrix = Array.from(channels, (_, i) => Array.from(ref.correlation.slice(i * 8, i * 8 + 8)));
  const pairs = channels.flatMap((a, i) => channels.slice(i + 1).map((b, j) =>
    ({ columns: [a, b], correlation: correlationMatrix[i][i + j + 1] })));
  return {
    runtime: { node: context.node, tier: context.tier, wasmFlavor: context.flavor, buildIdentity: context.revision, explicitGc: false,
      packageEntry },
    rows: lines.length, dtype: context.dtype, maxInputRounding: Math.max(...represented.map((x,i) => Math.abs(x-values[i]))), maximumBudgetFraction: 0, runs: [{ stagesMs: {
      inputCopy: 1, mean: 1, std: 1, standardize: 1, transposeCopy: 1, correlationMatmul: 1,
    } }],
    columns: channels, statistics: channels.map((column, i) => ({
      column, mean: ref.means[i], populationStd: ref.deviations[i],
    })), correlationMatrix,
    strongestCorrelations: pairs.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation)).slice(0, 5),
  };
}

const average = v => v.reduce((a, b) => a + b) / v.length;
const deviation = v => {
  const m = average(v);
  return Math.sqrt(average(v.map(x => (x - m) ** 2)));
};

export function projection(backend, dtype) {
  const bytes = dtype === 'float32' ? 4 : 8;
  const { small, series } = fixtures('B');
  if (dtype === 'float32') {
    small.values = small.values.map(Math.fround);
    small.weights = small.weights.map(Math.fround);
  }
  const large = generateRequest(series.rows, series.features, series.outputs, 'full');
  const results = [small, large].flatMap(({ values, weights, rows, features, outputs }) => {
    const standardized = Array.from({ length: features }, (_, j) => {
      const v = Array.from({ length: rows }, (_, i) => values[i * features + j]);
      const m = average(v), s = deviation(v);
      return v.map(x => (x - m) / s);
    });
    const scores = Array.from({ length: rows * outputs }, (_, i) =>
      standardized.reduce((sum, column, j) =>
        sum + column[Math.floor(i / outputs)] * weights[j * outputs + i % outputs], 0));
    const columns = Array.from({ length: outputs }, (_, j) => scores.filter((_, i) => i % outputs === j));
    const base = { dtype, explicitGc: false, backend, shape: [rows, outputs],
      stages: { computeMs: 1, importMs: 1, transposeCopyMs: 0, exportMs: 1, endToEndMs: 3 } };
    return [
      { ...base, mode: 'full', values: scores, transferBytes: bytes * scores.length },
      { ...base, mode: 'summary', transferBytes: 4 * bytes * outputs, mean: columns.map(average),
        std: columns.map(deviation), min: columns.map(v => Math.min(...v)), max: columns.map(v => Math.max(...v)) },
    ];
  });
  return results;
}

export function financial(runtime) {
  const data = fixtures('F');
  const result = {};
  for (const name of ['small', 'series', 'near']) {
    const { csv, window } = data[name];
    const prices = csv.trim().split('\n').slice(1).map(line => line.split(','));
    const windows = prices.slice(window).map(([end], start) => {
      // Pairwise differences give sample moments without estimating the means.
      const returns = j => Array.from({ length: window }, (_, i) =>
        (prices[start+i+1][j] - prices[start+i][j]) / prices[start+i][j]);
      const a = returns(1), b = returns(2);
      function moment(x, y) {
        let sum = 0;
        for (let i = 0; i < window; i++) for (let j = 0; j < i; j++) sum += (x[i] - x[j]) * (y[i] - y[j]);
        return sum / (window * (window - 1));
      }
      return { end, volatilityA: Math.sqrt(moment(a, a)), volatilityB: Math.sqrt(moment(b, b)), covariance: moment(a, b) };
    });
    result[name] = { dtype: 'float64', dates: 'daily', ddof: 1, window, windows, observations: prices.length,
      runtime,
      runs: [{ computeMs: 1, importMs: 1, exportMs: 1, importBytes: 16 * window * windows.length,
        exportBytes: 24 * windows.length }] };
  }
  return result;
}
