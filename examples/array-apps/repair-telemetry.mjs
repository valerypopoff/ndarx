// A bipolar accelerometer encodes lost samples as NaN and saturation as
// +/-Infinity. Preserve sample positions and finite readings for later FFTs.
export function repairTelemetry(np, data, channels, out) {
  const { values, nanCount, posinfCount, neginfCount, infiniteRows } =
    np.nanToNumWithCounts(data, channels, { nan: 0, posinf: 16, neginf: -16 }, out);
  return {
    samples: values, missing: nanCount, saturatedFrames: infiniteRows,
    high: posinfCount, low: neginfCount,
  };
}
