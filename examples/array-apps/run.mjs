import { closeSync, openSync, writeFileSync } from 'node:fs';
import { setImmediate as turn } from 'node:timers/promises';
import { tier } from 'ndarx';
import { vibrationMonitor } from './signal.mjs';
import { colorCorrector } from './image.mjs';
import { fitPowerModel } from './regression.mjs';
import { signalFrame, testCard, powerReadings } from './samples.mjs';

const [task, count = '1', file, ...extra] = process.argv.slice(2);
if (!/^(?:[1-9]|10)$/.test(count) || extra.length || (file && task !== 'image') ||
    !['signal', 'image', 'regression'].includes(task)) {
  throw new Error('Usage: node run.mjs signal|image|regression [1..10] [image.ppm]');
}

function prepare() {
  if (task === 'signal') return [vibrationMonitor(255, 1020, 8, 32), [signalFrame()]];
  if (task === 'image') {
    const { pixels, width, height } = testCard();
    return [colorCorrector(), [pixels, width, height]];
  }
  const [x, y, ...test] = powerReadings();
  return [fitPowerModel(x, y), test];
}

const [plan, inputs] = prepare();
let result;
for (let i = 0; i < Number(count); i++) {
  result = plan.run(...inputs);
  await turn();
}
const { amplitudes, pixels, predictions, residuals, ...report } = result;
if (amplitudes) report.peakAcceleration = amplitudes[result.bin - 8];
if (predictions) report.heldOutRows = predictions.length;
if (pixels) {
  report.firstRGB = Array.from(pixels.subarray(0, 3));
  if (file) {
    const header = Buffer.from(`P6\n${result.width} ${result.height}\n255\n`);
    const fd = openSync(file, 'wx');
    try {
      writeFileSync(fd, header);
      writeFileSync(fd, pixels);
    } finally {
      closeSync(fd);
    }
  }
}
console.log(JSON.stringify({ task, tier, iterations: Number(count), setup: plan.setup, ...report }, null, 2));
