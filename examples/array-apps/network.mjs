import * as np from 'ndarx';

// Each resistor joins two nodes. The reference node (ground) is -1.
export function conductance(nodes, resistors) {
  if (!Number.isSafeInteger(nodes) || nodes < 1) throw new RangeError('Invalid node count');
  const matrix = new Float64Array(nodes * nodes);
  for (const [a, b, ohms] of resistors) {
    if (![a, b].every(i => Number.isInteger(i) && i >= -1 && i < nodes) ||
        a === b || !Number.isFinite(ohms) || ohms <= 0) {
      throw new RangeError('Invalid resistor');
    }
    const g = 1 / ohms;
    if (a >= 0) matrix[a * nodes + a] += g;
    if (b >= 0) matrix[b * nodes + b] += g;
    if (a >= 0 && b >= 0) {
      matrix[a * nodes + b] -= g;
      matrix[b * nodes + a] -= g;
    }
  }
  return np.fromFloat64Array(matrix, [nodes, nodes]);
}

// Currents in amperes, one row per node and one column per load case.
export function voltages(resistors, currents) {
  return np.solve(conductance(currents.shape[0], resistors), currents);
}
