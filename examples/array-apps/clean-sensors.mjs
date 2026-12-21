// Columns are primary temperature, backup temperature and demand.
export function cleanSensors(np, table, destinations) {
  const shape = table.shape;
  if (table.dtype !== 'float64' || table.ndim !== 2 || shape[1] !== 3) {
    throw new TypeError('Expected a Float64 table with three columns');
  }
  return np.withFloat64Scope(s => {
    const [temperatures, targets] = s.readFiniteColumns(s.borrow(table), [[0, 1], 2], destinations);
    return { temperatures, targets };
  });
}
