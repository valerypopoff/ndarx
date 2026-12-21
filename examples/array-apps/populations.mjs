import { createRng } from 'ndarx';
import { fitScreenedDetector, calibrate } from './anomaly.mjs';

const shifts = [0, 2, 4, 6];
const trainingRows = 4096, calibrationRows = 8192, evaluationRows = 16384;
const faultRows = 4096;
const width = 5;

// Each population owns eight stream IDs. The same ID can be replayed in
// any order. No draw count in one split can affect a later split.
export function simulatePopulation(seed, id, workspace = new Float64Array(width * evaluationRows),
                                   draw = (key, stream, out) => createRng(key, stream).fillNormal(out)) {
  if (!Number.isSafeInteger(id) || id < 0 || id >= 2 ** 29) throw new RangeError('Invalid population ID');
  if (!(workspace instanceof Float64Array) || workspace.length < width * evaluationRows) {
    throw new RangeError('Need storage for a complete evaluation window');
  }
  const stream = id * 8;
  const params = createRng(seed, stream);
  const temperature = 10 + 30 * params.uniform();
  const spread = 0.5 + 4 * params.uniform();
  const load = 30 + 60 * params.uniform();
  const noise = 0.25 + 2 * params.uniform();
  const slope = (params.uniform() < 0.5 ? -1 : 1) * (1 + 5 * params.uniform());

  function window(rows, split, shift = 0) {
    const data = workspace.subarray(0, rows * width);
    draw(seed, stream + split, data.subarray(0, 2 * rows));
    // Expand backwards so the two independent innovations can share
    // storage with their final five sensor readings.
    for (let i = rows - 1; i >= 0; i--) {
      const x = data[2 * i], y = data[2 * i + 1];
      const t = temperature + spread * x;
      const value = load + noise * (slope * x + y + shift);
      data[5 * i] = t;
      data[5 * i + 1] = 2 * t;
      data[5 * i + 2] = 1;
      data[5 * i + 3] = value;
      data[5 * i + 4] = 100 - value + noise * (i % 2 ? 0.02 : -0.02);
    }
    return data;
  }

  const { kept, score } = fitScreenedDetector(window(trainingRows, 1), width);
  if (kept.length !== 2 || kept[0] !== 0 || kept[1] !== 3) {
    throw new Error('Unexpected sensor selection for population ' + id);
  }
  const { threshold } = calibrate(score, window(calibrationRows, 2));
  const alerts = shifts.map((shift, i) => {
    return score.countAbove(window(shift ? faultRows : evaluationRows, 3 + i, shift), threshold);
  });
  return { id, temperature, spread, load, noise, slope, threshold, alerts };
}

export function stressDetector(seed = 20261218, count = 64) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 2 ** 29) throw new RangeError('Invalid population count');
  const workspace = new Float64Array(width * evaluationRows);
  const groups = shifts.map(shift => ({
    shift, rows: (shift ? faultRows : evaluationRows) * count,
    alerts: 0, minRate: 1, maxRate: 0, minId: 0, maxId: 0,
  }));
  for (let id = 0; id < count; id++) {
    const { alerts } = simulatePopulation(seed, id, workspace);
    for (const [i, group] of groups.entries()) {
      const rate = alerts[i] / (group.shift ? faultRows : evaluationRows);
      group.alerts += alerts[i];
      if (rate < group.minRate) { group.minRate = rate; group.minId = id; }
      if (rate > group.maxRate) { group.maxRate = rate; group.maxId = id; }
    }
  }
  return { seed, count, trainingRows, calibrationRows, groups: groups.map(g => ({ ...g, rate: g.alerts / g.rows })) };
}

if (import.meta.main) console.log(JSON.stringify(stressDetector(), null, 2));
