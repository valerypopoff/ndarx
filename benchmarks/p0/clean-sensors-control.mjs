// Columns are primary temperature, backup temperature and demand.
export function manual(np, table, destinations) {
  const shape = table.shape;
  if (table.dtype !== 'float64' || table.ndim !== 2 || shape[1] !== 3) {
    throw new TypeError('Expected a Float64 table with three columns');
  }
  // Freeze the previous application cutoff for paired comparisons.
  const rows = shape[0];
  if (np.tier === 'wasm' && destinations === undefined && rows > 131072) {
    return composed(np, table);
  }
  return np.withFloat64Scope(s => {
    const [temperatures, targets] = s.readFiniteColumns(s.borrow(table), [[0, 1], 2], destinations);
    return { temperatures, targets };
  });
}

// Kept as a reference for the allocation benchmark.
export function composed(np, table) {
  if (table.dtype !== 'float64' || table.ndim !== 2 || table.shape[1] !== 3) {
    throw new TypeError('Expected a Float64 table with three columns');
  }
  return np.withFloat64Scope(s => {
    const data = s.borrow(table);
    const primary = s.slice(data, ':,0');
    const backup = s.slice(data, ':,1');
    const demand = s.slice(data, ':,2');
    const valid = s.isfinite(primary);
    const temperature = s.where(valid, primary, backup);
    // Checking the selected reading saves one full-length mask.
    const keep = s.logicalAnd(s.isfinite(temperature), s.isfinite(demand));
    return {
      temperatures: s.read(s.booleanMask(temperature, keep)),
      targets: s.read(s.booleanMask(demand, keep)),
    };
  });
}
