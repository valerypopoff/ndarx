import { fitDetector, fitScreenedDetector, calibrate, evaluateDetector } from './anomaly.mjs';

// Synthetic temperature and load with independent noise. A fault adds four
// noise standard deviations to the load without changing temperature.
export function sensorWindow(rows, seed, fault = false) {
  function uniform() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return (seed + 0.5) / 4294967296;
  }
  const data = new Float64Array(rows * 2);
  for (let i = 0; i < rows; i++) {
    const radius = Math.sqrt(-2 * Math.log(uniform()));
    const angle = 2 * Math.PI * uniform();
    const temperature = 2 * radius * Math.cos(angle);
    data[2 * i] = 20 + temperature;
    data[2 * i + 1] = 50 + 2 * temperature + radius * Math.sin(angle) + (fault ? 4 : 0);
  }
  return data;
}

export function runCalibration() {
  const score = fitDetector(sensorWindow(8192, 101), 2);
  const calibration = calibrate(score, sensorWindow(32768, 202));
  const report = evaluateDetector(score, calibration, sensorWindow(100000, 303), sensorWindow(10000, 404, true));
  return { calibration, report };
}

// Add a duplicate temperature channel, a constant and a reversed load
// sensor with small measurement noise. Keep the original five-column layout.
export function sensorBank(rows, seed, fault = false) {
  const raw = sensorWindow(rows, seed, fault);
  const bank = new Float64Array(rows * 5);
  for (let i = 0; i < rows; i++) {
    const t = raw[2 * i], load = raw[2 * i + 1];
    bank[5 * i] = t;
    bank[5 * i + 1] = 2 * t;
    bank[5 * i + 2] = 1;
    bank[5 * i + 3] = load;
    bank[5 * i + 4] = 100 - load + (i % 2 ? 0.02 : -0.02);
  }
  return bank;
}

export function runScreenedCalibration() {
  const { kept, dropped, score } = fitScreenedDetector(sensorBank(8192, 101), 5);
  const calibration = calibrate(score, sensorBank(32768, 202));
  const report = evaluateDetector(score, calibration, sensorBank(100000, 303), sensorBank(10000, 404, true));
  return { kept, dropped, calibration, report };
}

if (import.meta.main) console.log(JSON.stringify(runScreenedCalibration(), null, 2));
