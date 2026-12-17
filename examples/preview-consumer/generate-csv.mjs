import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const output = process.argv[2];
const rows = Number(process.argv[3] ?? 250_000);
if (!output || !Number.isSafeInteger(rows) || rows < 2 || rows > 1_000_000) {
  throw new Error('Usage: node generate-csv.mjs <output.csv> [rows: 2..1000000]');
}

function* csvLines() {
  yield 'sample_id,temp_c,pressure_bar,vibration_mm_s,power_kw,flow_l_min,humidity_pct,current_a,speed_rpm\n';
  for (let i = 0; i < rows; i += 1) {
    const hour = i / 60;
    const cycle = Math.sin(hour / 6);
    const load = (i % 97) / 97;
    const values = [
      21 + 4 * cycle + 0.4 * load,
      2.1 + 0.2 * Math.cos(hour / 5) + 0.05 * load,
      0.8 + 0.1 * Math.sin(hour / 3) + 0.03 * (i % 11),
      12 + 1.5 * load + 0.8 * cycle,
      42 + 3 * Math.cos(hour / 7) + 0.7 * load,
      55 + 6 * Math.sin(hour / 9) - 0.5 * load,
      8 + 0.9 * load + 0.5 * cycle,
      1_450 + 35 * Math.cos(hour / 4) + 10 * load,
    ];
    yield `${i},${values.join(',')}\n`;
  }
}
await pipeline(Readable.from(csvLines(), { objectMode: false }), createWriteStream(output, { encoding: 'utf8', flags: 'wx' }));
console.log(`Wrote ${rows} telemetry rows to ${output}`);
