// Fixed, synthetic MIT fixtures. These definitions own the expected matrix.
import { createHash } from 'node:crypto';

export const profile = {
  repeats: 3, deadlineMs: 60_000, peakBytes: 1024 ** 3, growthBytes: 128 * 1024 ** 2,
  majors: [22, 24], tiers: ['native', 'wasm'],
  tasks: ['T', 'B'].flatMap(task => ['float64', 'float32'].map(dtype => ({ task, dtype }))).concat({ task: 'F', dtype: 'float64' }),
};

export const key = ({ task, dtype }) => task + '-' + dtype;
export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export const channels = ['temp_c', 'pressure_bar', 'vibration_mm_s', 'power_kw',
  'flow_l_min', 'humidity_pct', 'current_a', 'speed_rpm'];
const header = ['sample_id', ...channels].join(',');
function telemetry(rows, value) {
  return [header, ...Array.from({ length: rows }, (_, i) =>
    [i, ...channels.map((_, j) => value(i, j))].join(','))].join('\n') + '\n';
}

export function fixtures(task) {
  if (task === 'T') {
    const small = telemetry(4, (i, j) => 2 ** 24 + (j + 1) * (i - 1) * 2);
    let seed = 713;
    const series = telemetry(4096, (i, j) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return 20 + j * 3 + (i % 53) / (14 + j) + (seed / 2 ** 32 - 0.5) * (1 + j);
    });
    return { small, series, constant: telemetry(3, () => 4), malformed: small.replace('0,', '0,,') };
  }
  if (task === 'B') {
    const rows = 13, features = 3, outputs = 2;
    const values = Array.from({ length: rows * features }, (_, i) =>
      (i % features + 1) * 1e4 + ((i * i + 11 * i) % 43) / 7);
    return { small: { rows, features, outputs, values, weights: [0.2, -1, 1.3, 0.8, -0.7, 0.4] },
      series: { rows: 1024, features: 8, outputs: 4 } };
  }
  if (task === 'F') {
    const prices = (n, pair) => ['date,asset_a,asset_b', ...Array.from({ length: n }, (_, i) =>
      [new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10), ...pair(i)].join(','))].join('\n') + '\n';
    const small = prices(3, i => [[8, 16], [12, 12], [9, 18]][i]);
    // Deterministic trend and two distinct cycles, in integer cents before scaling.
    return {
      small: { csv: small, window: 2 },
      series: { csv: prices(1025, i => [(12000 + 2 * i + (17 * i) % 139) / 100,
        (9000 + i + (11 * i) % 71 + (17 * i) % 139) / 100]), window: 21 },
      near: { csv: prices(12, i => [100 + (i % 2) * 1e-7, 50 + (i % 3) * 1e-7]), window: 5 },
      gap: small.replace('2020-01-03', '2020-01-05'),
      zero: small.replace(',12,12', ',0,12'),
    };
  }
  throw new Error('Unknown application');
}
