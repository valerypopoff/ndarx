import { withFloat64Scope } from 'ndarx';

// Each row contains cumulative kWh readings at one interval boundary.
// rates[i] prices the interval between rows i and i + 1 for every meter.
export function validateReadings(readings, meters, rates) {
  if (!(readings instanceof Float64Array) || !(rates instanceof Float64Array) ||
      !Number.isSafeInteger(meters) || meters < 1 || !rates.length ||
      readings.length !== (rates.length + 1) * meters) {
    throw new RangeError('expected one more row of meter readings than interval prices');
  }
  for (let i = 0; i < readings.length; i++) {
    if (!Number.isFinite(readings[i]) || (i >= meters && readings[i] < readings[i - meters])) {
      throw new RangeError('split the series at missing readings or meter resets');
    }
  }
  for (let i = 0; i < rates.length; i++) {
    if (!Number.isFinite(rates[i])) throw new RangeError('expected finite interval prices');
  }
}

export function runningEnergyCost(readings, meters, rates) {
  validateReadings(readings, meters, rates);
  return withFloat64Scope(s => {
    const totals = s.from(readings, [rates.length + 1, meters]);
    const prices = s.from(rates, [rates.length, 1]);
    const usage = s.diff(totals, { axis: 0 });
    const costs = s.multiply(usage, prices);
    return s.read(s.cumsum(costs, { axis: 0 }));
  });
}
