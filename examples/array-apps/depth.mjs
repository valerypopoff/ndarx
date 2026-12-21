import * as np from 'ndarx';

// One row per pixel, in raster order. Depth is in metres and confidence
// ranges from zero to one. Zero depth is the missing-pixel sentinel.
export function depthFrame(points, minConfidence = 0.8, maxDepth = 8) {
  if (!(points instanceof Float32Array) || points.length % 4 !== 0) {
    throw new TypeError('expected interleaved Float32 x, y, depth, confidence');
  }
  if (!(minConfidence >= 0 && minConfidence <= 1 && Number.isFinite(minConfidence)
      && Math.fround(maxDepth) > 0 && Number.isFinite(maxDepth) && Number.isFinite(Math.fround(maxDepth)))) {
    throw new RangeError('invalid confidence threshold or depth limit');
  }
  return np.withFloat32Scope(s => {
    const { aligned, selected } = s.selectRows(points,
      [null, null, [2 ** -149, maxDepth], [minConfidence, 1]], [0, 1, 2], 2);
    return { depth: aligned, xyz: selected };
  });
}

export function depthMask(np, x, y, z, confidence, minConfidence, maxDepth) {
  const finiteXY = np.logicalAnd(np.isfinite(x), np.isfinite(y));
  const inRange = np.logicalAnd(np.greater(z, 0), np.lessEqual(z, maxDepth));
  const reliable = np.logicalAnd(np.greaterEqual(confidence, minConfidence), np.lessEqual(confidence, 1));
  return np.logicalAnd(finiteXY, np.logicalAnd(inRange, reliable));
}

// Unscoped comparison, also usable with a Float64 table.
export function selectDepth(np, table, minConfidence, maxDepth) {
  const z = table.getItem(':,2');
  const keep = depthMask(np, table.getItem(':,0'), table.getItem(':,1'), z, table.getItem(':,3'),
    minConfidence, maxDepth);
  return {
    depth: np.toTypedArray(np.where(keep, z, 0)),
    xyz: np.toTypedArray(table.booleanMask(keep, [0, 1, 2])),
  };
}
