import * as ndarx from 'ndarx';
import { channel } from 'node:diagnostics_channel';
import { setImmediate as turn } from 'node:timers/promises';
import { arrayType } from './contract.mjs';
import { columnUnit, conditionColumns } from '../condition-columns.mjs';

// Target temporary projection storage. Imports, statistics, the final
// output and runtime costs are extra.
const BLOCK_BYTES = 4 * 1024 * 1024;
const GROUP_BYTES = 16 * 1024 * 1024;
// Small overflows of the group capacity can increase repeated-job peaks.
const WIDE_SCORE_BYTES = 28 * 1024 * 1024;
// An opt-in diagnostic worker listens for phase names only. Never publish
// a request, result or array reference that could prolong its lifetime.
const phases = channel('ndarx.batch.projection');

export function projectionBlockRows({ mode, rows, features, outputs, dtype }, tier) {
  const summary = mode === 'summary';
  if (tier !== 'native' || (summary && outputs > features)) return rows;
  const bytes = arrayType(dtype).BYTES_PER_ELEMENT;
  // Whole summaries reduce scores in ndarx. Only centered features,
  // normalized features and scores are needed during projection.
  if (summary && rows * (2 * features + outputs) * bytes <= BLOCK_BYTES) return rows;
  // Full responses and staged summaries also export every projected row.
  const perRow = 2 * (features + outputs) * bytes;
  return Math.min(rows, Math.max(1, Math.floor(BLOCK_BYTES / perRow)));
}

// A column must fit intact to preserve the order of the reductions.
// Bound the two small assembly vectors as well for very wide inputs.
export function statisticsBlockColumns({ mode, rows, features, outputs, dtype }, tier) {
  if (tier !== 'native') return features;
  const bytes = arrayType(dtype).BYTES_PER_ELEMENT;
  if (2 * features * bytes > BLOCK_BYTES) return features;
  if (dtype === 'float32') {
    if (mode !== 'summary' || outputs >= features) return features;
    return Math.min(features, Math.floor(BLOCK_BYTES / (rows * bytes)) || features);
  }
  // Avoid packing nearly the entire matrix for small requests. A large
  // Float64 job can stream rows only when the projection is blocked.
  if (rows * features * bytes < 2 * GROUP_BYTES || (mode === 'summary' && outputs > features)) {
    return features;
  }
  return Math.floor(GROUP_BYTES / (rows * bytes)) || features;
}

// Wide summaries group the projection itself. For staged summaries,
// Float64 reuses the statistics workspace and Float32 columns are contiguous.
export function scoreBlockColumns(input, tier, columns = statisticsBlockColumns(input, tier)) {
  const { mode, rows, outputs, features, dtype } = input;
  if (mode !== 'summary' || tier !== 'native') return outputs;
  if (outputs > features) {
    const bytes = arrayType(dtype).BYTES_PER_ELEMENT;
    if (rows * outputs * bytes < WIDE_SCORE_BYTES) return outputs;
    const width = Math.floor(GROUP_BYTES / (rows * bytes));
    // The weight slice must fit the same budget. A one-column matrix
    // product can dispatch to a differently rounded vector kernel.
    if (width < 2 || features > rows || 4 * outputs * bytes > BLOCK_BYTES) return outputs;
    return Math.min(outputs, width);
  }
  if (dtype === 'float64') return Math.min(columns, outputs);
  const bytes = Float32Array.BYTES_PER_ELEMENT;
  if (4 * outputs * bytes > BLOCK_BYTES) return outputs;
  return Math.min(outputs, Math.floor(GROUP_BYTES / (rows * bytes)) || outputs);
}

// Visit rows in order within each Float64 column. Like native axis 0,
// take the last equal value so the sign of a zero extremum is preserved.
export function checkScoreExtrema(vector, minima, maxima) {
  const width = minima.length;
  const tile = Math.max(1, Math.floor(4096 / width)) * width;
  for (let start = 0; start < vector.length; start += tile) {
    const end = Math.min(start + tile, vector.length);
    for (let j = 0; j < width; j++) {
      let low = minima[j], high = maxima[j];
      for (let i = start + j; i < end; i += width) {
        const value = vector[i];
        if (!Number.isFinite(value)) throw new RangeError('projection must have finite results in requested dtype');
        if (value <= low) low = value;
        if (value >= high) high = value;
      }
      minima[j] = low;
      maxima[j] = high;
    }
  }
}

// Keep the same three passes as conditionColumns. Visit complete rows in
// tiles of 4,096 values. Both precisions use JS doubles for the sums.
export function conditionColumnTiles(values, width, constantColumn) {
  const tile = Math.floor(4096 / width) * width;
  if (!tile) return conditionColumns(values, width, constantColumn);
  const units = new Float64Array(width);
  const origins = new Float64Array(width);
  const corrections = new Float64Array(width);
  const varies = new Uint8Array(width);
  for (let start = 0; start < values.length; start += tile) {
    const end = Math.min(start + tile, values.length);
    for (let j = 0; j < width; j++) {
      let peak = units[j], different = varies[j];
      const first = values[j];
      for (let i = start + j; i < end; i += width) {
        const x = values[i];
        if (x !== first) different = 1;
        peak = Math.max(peak, Math.abs(x));
      }
      units[j] = peak;
      varies[j] = different;
    }
  }
  for (let j = 0; j < width; j++) {
    if (!varies[j]) throw constantColumn(j);
    units[j] = columnUnit(units[j]);
  }
  // Resume each compensated sum in row order. Combining tile means or
  // restarting the correction would change the represented results.
  for (let start = 0; start < values.length; start += tile) {
    const end = Math.min(start + tile, values.length);
    for (let j = 0; j < width; j++) {
      const unit = units[j];
      let sum = origins[j], correction = corrections[j];
      for (let i = start + j; i < end; i += width) {
        const term = values[i] / unit - correction;
        const next = sum + term;
        correction = (next - sum) - term;
        sum = next;
      }
      origins[j] = sum;
      corrections[j] = correction;
    }
  }
  const rows = values.length / width;
  for (let j = 0; j < width; j++) origins[j] /= rows;
  for (let start = 0; start < values.length; start += tile) {
    const end = Math.min(start + tile, values.length);
    for (let j = 0; j < width; j++) {
      const unit = units[j], origin = origins[j];
      for (let i = start + j; i < end; i += width) values[i] = values[i] / unit - origin;
    }
  }
}

// Avoid an inner loop for the common two- and four-column groups.
function packFloat64(values, features, first, width, packed) {
  let dest = 0;
  if (width === 2) {
    for (let i = first; i < values.length; i += features) {
      packed[dest++] = values[i];
      packed[dest++] = values[i + 1];
    }
  } else if (width === 4) {
    for (let i = first; i < values.length; i += features) {
      packed[dest++] = values[i];
      packed[dest++] = values[i + 1];
      packed[dest++] = values[i + 2];
      packed[dest++] = values[i + 3];
    }
  } else {
    for (let i = first; i < values.length; i += features) {
      for (let j = i; j < i + width; j++) packed[dest++] = values[j];
    }
  }
}

export async function compute(input) {
  const started = performance.now();
  phases.publish('received');
  // Only the transferred worker snapshot is modified. Translate before
  // reduction so a rounded large mean cannot erase a small real signal.
  const { values, features, rows, outputs, dtype } = input;
  const Type = arrayType(dtype);
  const single = dtype === 'float32';
  const columns = statisticsBlockColumns(input, ndarx.tier);
  const scoreColumns = scoreBlockColumns(input, ndarx.tier, columns);
  const groupedScores = scoreColumns < outputs;
  const wideGroups = groupedScores && outputs > features;
  const summary = input.mode === 'summary';
  const streamRows = !single && columns < features;
  const collectExtrema = summary && streamRows;
  const minima = collectExtrema ? new Type(outputs).fill(Infinity) : undefined;
  const maxima = collectExtrema ? new Type(outputs).fill(-Infinity) : undefined;
  const largeSingle = single && summary && ndarx.tier === 'native' && outputs <= features
    && values.byteLength >= GROUP_BYTES;
  const condition = streamRows || largeSingle || (wideGroups && values.byteLength >= GROUP_BYTES)
    ? conditionColumnTiles : conditionColumns;
  const conditionStart = performance.now();
  condition(values, features, () => new RangeError('columns require nonzero finite population scale'));
  const conditionMs = performance.now() - conditionStart;
  const typed = (array) => {
    if (array.dtype !== dtype) throw new Error('unexpected intermediate precision');
    return array;
  };
  const from = single ? ndarx.fromFloat32Array : ndarx.fromFloat64Array;
  let importMs = 0;
  function importValues(data, shape) {
    const start = performance.now();
    const result = typed(from(data, shape));
    importMs += performance.now() - start;
    return result;
  }
  let transposeCopyMs = 0;
  let columnPackMs = 0;
  let scorePackMs = 0, scoreImportMs = 0, maxScoreImportBytes = 0;
  let scoreWorkspace;
  const reductionInput = array => {
    if (!single) return array;
    const start = performance.now();
    const copy = typed(array.T.copy());
    transposeCopyMs += performance.now() - start;
    return copy;
  };
  const axis = single ? 1 : 0;
  function statistics(lines) {
    return [typed(ndarx.mean(lines, { axis })), typed(ndarx.std(lines, { axis, ddof: 0 }))];
  }
  async function groupedStatistics(columns) {
    // Preserve each dtype's existing layout and reduction axis. Only the
    // number of independent columns in a call changes.
    const packed = new Type(columns * rows);
    if (groupedScores && !single) scoreWorkspace = packed;
    const centers = new Type(features);
    const deviations = new Type(features);
    for (let first = 0; first < features; first += columns) {
      const width = Math.min(columns, features - first);
      const start = performance.now();
      if (single) {
        let dest = 0;
        for (let j = first; j < first + width; j++) {
          for (let i = j; i < values.length; i += features) packed[dest++] = values[i];
        }
        transposeCopyMs += performance.now() - start;
      } else {
        packFloat64(values, features, first, width, packed);
        columnPackMs += performance.now() - start;
      }
      const lines = importValues(packed.subarray(0, rows * width), single ? [width, rows] : [rows, width]);
      const [mean, scale] = statistics(lines);
      centers.set(ndarx.toTypedArray(mean), first);
      deviations.set(ndarx.toTypedArray(scale), first);
      phases.publish('columnGroup');
      await turn();
    }
    return [importValues(centers, [features]), importValues(deviations, [features])];
  }
  const grouped = columns < features ? await groupedStatistics(columns) : undefined;
  const x = streamRows ? undefined : importValues(values, [rows, features]);
  // Wide projections read only the owned native input, never the snapshot.
  if (wideGroups) values.buffer.transfer(0);
  const w = importValues(input.weights, [features, outputs]);
  phases.publish(streamRows ? 'weightsImported' : 'imported');
  const [means, scales] = grouped ?? statistics(reductionInput(x));
  phases.publish('statistics');
  for (const scale of ndarx.toTypedArray(scales)) {
    if (!Number.isFinite(scale) || scale <= 0) throw new RangeError('columns require nonzero finite population scale');
  }
  const blockRows = projectionBlockRows(input, ndarx.tier);
  let typedExportMs = 0, finiteCheckMs = 0, rowCopyMs = 0;
  function normalize(block) {
    const centered = typed(ndarx.subtract(block, means));
    return typed(ndarx.divide(centered, scales));
  }
  function project(block) {
    return typed(ndarx.matmul(normalize(block), w));
  }
  function projectColumns(normalized, first, width) {
    const weights = typed(w.getItem(`:,${first}:${first + width}`).copy());
    // Write Float32 directly in reduction order: (Z W)^T = W^T Z^T.
    return single ? typed(ndarx.matmul(weights.T, normalized.T)) : typed(ndarx.matmul(normalized, weights));
  }
  function exportValues(array, destination, offset, trackExtrema = false) {
    const start = performance.now();
    const vector = ndarx.toTypedArray(array);
    const exported = performance.now();
    typedExportMs += exported - start;
    if (!(vector instanceof Type)) throw new RangeError('projection must have finite results in requested dtype');
    // Validate the entire block before copying any of it into the snapshot.
    if (trackExtrema) {
      checkScoreExtrema(vector, minima, maxima);
    } else {
      for (let i = 0; i < vector.length; i++) {
        if (!Number.isFinite(vector[i])) throw new RangeError('projection must have finite results in requested dtype');
      }
    }
    const checked = performance.now();
    finiteCheckMs += checked - exported;
    if (destination) {
      destination.set(vector, offset);
      rowCopyMs += performance.now() - checked;
    }
    return vector;
  }
  const blocked = rows > blockRows;
  let result;
  if (blocked) {
    // Full responses must transfer an exact-size buffer. A summary can
    // use a shorter view because only the four reduced vectors leave here.
    result = summary ? values.subarray(0, rows * outputs)
      : features === outputs ? values : new Type(rows * outputs);
    // faer uses a vector kernel for a single row and a small product
    // below 32³ terms. They can round identical rows differently. Share
    // a short remainder between the final two blocks, keeping the cap
    // and number of projections unchanged.
    const tail = rows % blockRows;
    const balance = tail === 1 || (tail > 0 && tail * features * outputs < 32 ** 3);
    const penultimate = balance ? rows - tail - blockRows : -1;
    for (let start = 0; start < rows;) {
      if (start) await turn();
      phases.publish('beforeBlock');
      const end = start === penultimate
        ? start + Math.ceil((blockRows + tail) / 2)
        : Math.min(rows, start + blockRows);
      // The import owns a copy before any result is written. In a reused
      // snapshot end * outputs <= end * features, so unread rows are safe.
      const block = streamRows
        ? importValues(values.subarray(start * features, end * features), [end - start, features])
        : x.getItem(`${start}:${end},:`);
      if (streamRows) phases.publish('blockImported');
      const scores = project(block);
      if (summary && single) {
        // Assemble the same contiguous lines as scores.T.copy() directly,
        // keeping row order across blocks without a full transpose copy.
        const vector = exportValues(scores);
        const copyStart = performance.now();
        for (let column = 0; column < outputs; column++) {
          let dest = column * rows + start;
          for (let i = column; i < vector.length; i += outputs) result[dest++] = vector[i];
        }
        transposeCopyMs += performance.now() - copyStart;
      } else {
        exportValues(scores, result, start * outputs, collectExtrema);
      }
      phases.publish('afterBlock');
      start = end;
    }
  }
  function importScores(first, width) {
    let data;
    if (single) {
      data = result.subarray(first * rows, (first + width) * rows);
    } else if (groupedScores) {
      const start = performance.now();
      packFloat64(result, outputs, first, width, scoreWorkspace);
      scorePackMs += performance.now() - start;
      data = scoreWorkspace.subarray(0, rows * width);
    } else {
      data = result;
    }
    maxScoreImportBytes = Math.max(maxScoreImportBytes, data.byteLength);
    const before = importMs;
    const scores = importValues(data, single ? [width, rows] : [rows, width]);
    scoreImportMs += importMs - before;
    if (first + width === outputs) {
      // fromFloat*Array now owns the final group. Only private worker
      // buffers are discarded. Full responses still transfer their scores.
      result.buffer.transfer(0);
      scoreWorkspace?.buffer.transfer(0);
    }
    return scores;
  }
  let exported;
  if (summary) {
    const normalized = wideGroups ? normalize(x) : undefined;
    const ops = collectExtrema ? [ndarx.mean, ndarx.std] : [ndarx.mean, ndarx.std, ndarx.min, ndarx.max];
    exported = groupedScores ? ops.map(() => new Type(outputs)) : [];
    for (let offset = 0; offset < outputs; offset += scoreColumns) {
      if (offset) await turn();
      // For a singleton tail, recompute its neighbor in the same order.
      // This avoids a switch to vector multiplication for that last column.
      const first = wideGroups ? Math.min(offset, outputs - 2) : offset;
      const width = Math.min(scoreColumns, outputs - first);
      const scores = wideGroups ? projectColumns(normalized, first, width)
        : blocked ? importScores(first, width) : reductionInput(project(x));
      phases.publish(groupedScores ? 'scoreGroup' : 'scores');
      for (const [i, op] of ops.entries()) {
        const vector = exportValues(typed(op(scores, { axis })));
        if (groupedScores) exported[i].set(vector, first);
        else exported.push(vector);
      }
    }
    if (collectExtrema) exported.push(minima, maxima);
    if (groupedScores) phases.publish('scores');
  } else {
    exported = [blocked ? result : exportValues(project(x))];
  }
  phases.publish('exported');
  const exportMs = typedExportMs + finiteCheckMs + rowCopyMs;
  const stages = { computeMs: performance.now() - started - exportMs, exportMs, conditionMs, importMs, transposeCopyMs, columnPackMs,
    scorePackMs, scoreImportMs, maxScoreImportBytes, projectionColumns: wideGroups ? scoreColumns : outputs,
    typedExportMs, finiteCheckMs, rowCopyMs };
  const backend = { tier: ndarx.tier, wasmFlavor: ndarx.wasmTierFlavor };
  const transferBytes = exported.reduce((total, vector) => total + vector.byteLength, 0);
  const common = { mode: input.mode, shape: [input.rows, input.outputs], stages, backend,
    dtype, transferBytes, explicitGc: typeof global.gc === 'function' };
  return input.mode === 'full' ? { ...common, values: exported[0] }
    : { ...common, mean: exported[0], std: exported[1], min: exported[2], max: exported[3] };
}
