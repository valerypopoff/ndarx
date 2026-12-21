// Keep the peak close to one with a power of two. Clamp to normal
// binary64 units even for subnormal inputs and log2(MAX_VALUE) == 1024.
export function columnUnit(peak) {
  return 2 ** Math.max(-1022, Math.min(1023, Math.floor(Math.log2(peak))));
}

// Work on a private row-major snapshot. Only callers reporting original
// units need to supply storage for the per-column transform.
export function conditionColumns(values, width, constantColumn, transform) {
  const rows = values.length / width;
  for (let j = 0; j < width; j++) {
    let varies = false, peak = 0;
    for (let i = j; i < values.length; i += width) {
      if (values[i] !== values[j]) varies = true;
      peak = Math.max(peak, Math.abs(values[i]));
    }
    if (!varies) throw constantColumn(j);
    const unit = columnUnit(peak);

    // A first-row outlier is a poor origin. Estimate one in JS double
    // precision, then let ndarx compute the remaining center in the dtype.
    let sum = 0, correction = 0;
    for (let i = j; i < values.length; i += width) {
      const term = values[i] / unit - correction;
      const next = sum + term;
      correction = (next - sum) - term;
      sum = next;
    }
    const origin = sum / rows;
    if (transform) {
      transform.units[j] = unit;
      transform.origins[j] = origin;
    }
    for (let i = j; i < values.length; i += width) values[i] = values[i] / unit - origin;
  }
}
