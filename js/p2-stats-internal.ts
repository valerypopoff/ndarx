/** Private numeric helpers shared by the experimental statistics owner. */

export function minMaxNumbers(
  values: readonly number[],
  emptyMin: number,
  emptyMax: number,
): [number, number] {
  if (values.length === 0) return [emptyMin, emptyMax];
  let min = values[0];
  let max = values[0];
  for (let i = 1; i < values.length; i++) {
    const value = values[i];
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return [min, max];
}
