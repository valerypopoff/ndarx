import {
  JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM,
  isFullGitSha,
  javascriptClosureDigest,
} from '../scripts/artifact-provenance.mjs';
import { BENCHMARK_THREAD_ENV_KEYS } from './environment.mjs';
import {
  COMPARISON_NODE_GC_POLICY, COMPARISON_MAX_RSS_GROWTH_BYTES, COMPARISON_RSS_OBSERVATION_POLICY,
  COMPARISON_CASE_RSS_POLICY, comparisonLifecycleId, comparisonMemory, iterationCapFor, outputBytesPerCall,
} from './comparison-lifecycle.mjs';

/**
 * Shared schema helpers for benchmark evidence.
 *
 * A comparison is valid only when the producer has explicitly placed both
 * measurements in the same case (operation, shape, dtype, input fixture,
 * allocation contract, and thread policy). This module intentionally has no
 * "best ndarx row" fallback: that shortcut was the source of misleading
 * cross-operation win/loss totals in the compatibility matrix.
 */

export const COMPARISON_MANIFEST_SCHEMA = 1;
export const CURRENT_ALPHA_COMPARISON_MANIFEST_SCHEMA = 2;
export const COMPARISON_REPORT_SCHEMA = 3;
export const CURRENT_ALPHA_COMPARISON_POLICY = 'alpha-current-numpy-v1';

export function summarizeComparisonRounds(roundHz) {
  if (!Array.isArray(roundHz) || roundHz.length === 0
      || roundHz.some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new Error('comparison rounds must contain positive finite throughput');
  }
  const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : sorted[mid - 1] / 2 + sorted[mid] / 2;
  };
  const medianHz = median(roundHz);
  return {
    medianHz, medianNs: 1e9 / medianHz,
    madPercent: median(roundHz.map((value) => Math.abs(value - medianHz))) / medianHz * 100,
  };
}
export const COMPARISON_IMPLEMENTATION_ORDER =
  'Williams counterbalanced order across Node implementations within each case; when included, NumPy uses the same round count independently';

const OPERATION_CONTRACTS = Object.freeze({
  add: Object.freeze({
    rank: 1,
    fixture: 'arange',
    allocations: Object.freeze({
      allocate: Object.freeze({
        ndarxSurfaces: Object.freeze(['stable', 'experimental']),
        jsBaselines: Object.freeze(['Float64Array']),
      }),
      preallocate: Object.freeze({
        ndarxSurfaces: Object.freeze(['experimental']),
        jsBaselines: Object.freeze(['Float64Array', 'ndarray-ops']),
      }),
    }),
  }),
  sum: Object.freeze({
    rank: 1,
    fixture: 'arange',
    allocations: Object.freeze({
      'scalar-result': Object.freeze({
        ndarxSurfaces: Object.freeze(['stable', 'experimental']),
        jsBaselines: Object.freeze(['Float64Array', 'ndarray-ops']),
      }),
    }),
  }),
  matmul: Object.freeze({
    rank: 2,
    fixture: 'arange',
    square: true,
    allocations: Object.freeze({
      allocate: Object.freeze({
        ndarxSurfaces: Object.freeze(['stable', 'experimental']),
        jsBaselines: Object.freeze([]),
      }),
    }),
  }),
  concatenate: Object.freeze({
    rank: 2,
    fixture: 'arange-rank2',
    firstDimension: 1,
    allocations: Object.freeze({
      allocate: Object.freeze({
        ndarxSurfaces: Object.freeze(['stable', 'experimental']),
        jsBaselines: Object.freeze(['Float64Array']),
      }),
    }),
  }),
  cumsum: Object.freeze({
    rank: 1,
    fixture: 'arange',
    allocations: Object.freeze({
      allocate: Object.freeze({
        ndarxSurfaces: Object.freeze(['experimental']),
        jsBaselines: Object.freeze(['Float64Array']),
      }),
      preallocate: Object.freeze({
        ndarxSurfaces: Object.freeze(['experimental']),
        jsBaselines: Object.freeze(['Float64Array']),
      }),
    }),
  }),
  sort: Object.freeze({
    rank: 1,
    fixture: 'modular-permutation',
    allocations: Object.freeze({
      allocate: Object.freeze({
        ndarxSurfaces: Object.freeze(['experimental']),
        jsBaselines: Object.freeze(['Float64Array']),
      }),
    }),
  }),
});

const CURRENT_ALPHA_OPERATION_CONTRACTS = Object.freeze({
  add: Object.freeze({
    rank: 1,
    fixture: 'arange',
    allocations: Object.freeze({
      allocate: Object.freeze({
        ndarxSurfaces: Object.freeze(['stable']),
        jsBaselines: Object.freeze(['Float64Array']),
      }),
    }),
  }),
  sum: Object.freeze({
    rank: 1,
    fixture: 'arange',
    allocations: Object.freeze({
      'scalar-result': Object.freeze({
        ndarxSurfaces: Object.freeze(['stable']),
        jsBaselines: Object.freeze(['Float64Array']),
      }),
    }),
  }),
  matmul: Object.freeze({
    rank: 2,
    fixture: 'arange',
    square: true,
    allocations: Object.freeze({
      allocate: Object.freeze({
        ndarxSurfaces: Object.freeze(['stable']),
        jsBaselines: Object.freeze([]),
      }),
    }),
  }),
  concatenate: Object.freeze({
    rank: 2,
    fixture: 'arange-rank2',
    firstDimension: 1,
    allocations: Object.freeze({
      allocate: Object.freeze({
        ndarxSurfaces: Object.freeze(['stable']),
        jsBaselines: Object.freeze(['Float64Array']),
      }),
    }),
  }),
});

function arraysEqual(left, right) {
  return Array.isArray(left)
    && Array.isArray(right)
    && left.length === right.length
    && left.every((value, index) => value === right[index]);
}

function greatestCommonDivisor(left, right) {
  let a = left;
  let b = right;
  while (b !== 0) [a, b] = [b, a % b];
  return a;
}

/**
 * Build a Williams counterbalanced schedule.
 *
 * Even implementation counts need n rows. Odd counts need the n rows plus
 * their reversals so every directed first-order carryover occurs equally.
 */
export function buildWilliamsSchedule(items) {
  if (!Array.isArray(items) || items.length === 0) return [];
  if (items.length === 1) return [items.slice()];
  const count = items.length;
  const base = [0];
  for (let position = 1; position < count; position += 1) {
    base.push(position % 2 === 1 ? (position + 1) / 2 : count - position / 2);
  }
  const rows = Array.from({ length: count }, (_, offset) => (
    base.map((index) => items[(index + offset) % count])
  ));
  return count % 2 === 0
    ? rows
    : rows.concat(rows.map((row) => row.slice().reverse()));
}

export function requiredWilliamsRounds(implementationCounts) {
  let required = 1;
  for (const count of new Set(implementationCounts || [])) {
    if (!Number.isSafeInteger(count) || count <= 0) {
      throw new Error('implementation counts must be positive safe integers');
    }
    const cycle = buildWilliamsSchedule(Array.from({ length: count }, (_, index) => index)).length;
    required = (required * cycle) / greatestCommonDivisor(required, cycle);
  }
  return required;
}

export function comparisonCaseSet(selectedCount, manifestCount) {
  if (!Number.isSafeInteger(manifestCount) || manifestCount < 1
      || !Number.isSafeInteger(selectedCount) || selectedCount < 1
      || selectedCount > manifestCount) {
    throw new Error('selected and manifest case counts must be valid positive counts');
  }
  return selectedCount === manifestCount ? 'full' : 'subset';
}

export function expectedOutputLength(benchmarkCase) {
  const n = benchmarkCase?.shape?.at(-1);
  switch (benchmarkCase?.operation) {
    case 'sum': return 1;
    case 'matmul': return n * n;
    case 'concatenate': return n * 2;
    case 'add':
    case 'cumsum':
    case 'sort': return n;
    default: return null;
  }
}

export function expectedOutputShape(benchmarkCase) {
  const n = benchmarkCase?.shape?.at(-1);
  switch (benchmarkCase?.operation) {
    case 'sum': return [];
    case 'matmul': return [n, n];
    case 'concatenate': return [2, n];
    case 'add':
    case 'cumsum':
    case 'sort': return [n];
    default: return null;
  }
}

export function expectedMeasurementKeys(benchmarkCase, includeNumpy = true) {
  const keys = [
    ...(benchmarkCase?.ndarxSurfaces || []).map((surface) => `ndarx/${surface}`),
    ...(benchmarkCase?.jsBaselines || []).map((library) => `${library}/not-applicable`),
  ];
  if (includeNumpy) keys.push('NumPy/not-applicable');
  return keys;
}

export function expectedInputDescriptors(benchmarkCase) {
  const n = benchmarkCase?.shape?.at(-1);
  const vector = [n];
  switch (benchmarkCase?.operation) {
    case 'add': return [
      { name: 'left', shape: vector },
      { name: 'right', shape: vector },
    ];
    case 'matmul': return [
      { name: 'left', shape: [n, n] },
      { name: 'right', shape: [n, n] },
    ];
    case 'concatenate': return [
      { name: 'left', shape: [1, n] },
      { name: 'right', shape: [1, n] },
    ];
    case 'sum':
    case 'cumsum':
    case 'sort': return [{ name: 'source', shape: vector }];
    default: return [];
  }
}

export { JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM, javascriptClosureDigest };

export function parseThroughputCell(cell) {
  if (typeof cell === 'number' && Number.isFinite(cell) && cell >= 0) return cell;
  if (typeof cell !== 'string' || /\bN\/A\b/i.test(cell)) return null;
  const match = cell.match(/-?\d[\d,]*(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0].replace(/,/g, ''));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function canonicalBenchmarkLibraryName(label) {
  const raw = String(label || '');
  if (/ndarx/i.test(raw)) return 'ndarx';
  if (/numpy/i.test(raw)) return 'NumPy';
  if (/tensorflow\.js/i.test(raw)) return 'TensorFlow.js';
  if (/numjs/i.test(raw)) return 'numjs';
  if (/mathjs/i.test(raw)) return 'mathjs';
  if (/ml-matrix/i.test(raw)) return 'ml-matrix';
  if (/fft\.js/i.test(raw)) return 'fft.js';
  if (/ndarray-gemm/i.test(raw)) return 'ndarray-gemm';
  if (/ndarray-ops/i.test(raw)) return 'ndarray-ops';
  if (/ndarray/i.test(raw)) return 'ndarray ecosystem';
  if (/float64array/i.test(raw)) return 'Float64Array loop';
  return raw.replace(/[`*]/g, '').trim() || 'Unknown';
}

function accumulatorFor(map, name) {
  if (!map.has(name)) {
    map.set(name, { wins: 0, losses: 0, ties: 0, comparable: 0 });
  }
  return map.get(name);
}

function recordResult(totals, byCompetitor, competitorName, candidate, competitor) {
  const acc = accumulatorFor(byCompetitor, competitorName);
  totals.comparable += 1;
  acc.comparable += 1;
  if (candidate > competitor) {
    totals.wins += 1;
    acc.wins += 1;
  } else if (candidate < competitor) {
    totals.losses += 1;
    acc.losses += 1;
  } else {
    totals.ties += 1;
    acc.ties += 1;
  }
}

/**
 * Summarize compatibility tables using explicit operation-aligned groups.
 *
 * comparisonGroups entries have this form:
 *   {
 *     id: 'add/float64/allocate',
 *     candidateRow: 0,
 *     competitorRows: [3, 7],
 *     columns: [1, 2]
 *   }
 *
 * Row/column positions refer to the rendered table after its 1K columns have
 * been stripped. Missing, invalid, or ambiguous groups are skipped. They are
 * never guessed from labels.
 */
export function buildOperationAlignedWinLossSummary(benchData, includeSection = () => true) {
  const totals = { wins: 0, losses: 0, ties: 0, comparable: 0 };
  const byCompetitor = new Map();
  const cases = [];

  for (const [category, data] of Object.entries(benchData || {})) {
    if (!includeSection(category)) continue;
    for (const table of data?.tables || []) {
      const rows = Array.isArray(table?.rows) ? table.rows : [];
      const columns = Array.isArray(table?.columns) ? table.columns : [];
      for (const group of table?.comparisonGroups || []) {
        if (!group || typeof group.id !== 'string') continue;
        const candidateRow = rows[group.candidateRow];
        if (!Array.isArray(candidateRow)
            || canonicalBenchmarkLibraryName(candidateRow[0]) !== 'ndarx') continue;

        const metricColumns = Array.isArray(group.columns)
          ? group.columns
          : columns.slice(1).map((_, index) => index + 1);
        const competitorRows = Array.isArray(group.competitorRows)
          ? group.competitorRows
          : [];

        for (const column of metricColumns) {
          if (!Number.isInteger(column) || column <= 0 || column >= columns.length) continue;
          const candidateValue = parseThroughputCell(candidateRow[column]);
          if (candidateValue == null) continue;

          for (const competitorRowIndex of competitorRows) {
            const competitorRow = rows[competitorRowIndex];
            if (!Array.isArray(competitorRow)) continue;
            const competitorName = canonicalBenchmarkLibraryName(competitorRow[0]);
            if (!competitorName || competitorName === 'ndarx') continue;
            const competitorValue = parseThroughputCell(competitorRow[column]);
            if (competitorValue == null) continue;

            recordResult(
              totals,
              byCompetitor,
              competitorName,
              candidateValue,
              competitorValue,
            );
            cases.push({
              id: `${group.id}/${String(columns[column])}`,
              category,
              table: table.title,
              column: columns[column],
              candidate: candidateValue,
              competitor: competitorValue,
              competitorName,
            });
          }
        }
      }
    }
  }

  const byCompetitorSorted = Array.from(byCompetitor.entries())
    .sort((left, right) => (
      right[1].comparable - left[1].comparable || left[0].localeCompare(right[0])
    ))
    .map(([name, stats]) => ({ name, ...stats }));

  return { ...totals, cases, byCompetitor: byCompetitorSorted };
}

export function validateComparisonManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object') return ['manifest must be an object'];
  const isCurrentAlphaPolicy = manifest.schemaVersion === CURRENT_ALPHA_COMPARISON_MANIFEST_SCHEMA;
  const expectedManifestKeys = isCurrentAlphaPolicy
    ? ['cases', 'fixture', 'numpyVersion', 'policy', 'schemaVersion']
    : ['cases', 'fixture', 'numpyVersion', 'schemaVersion'];
  if (!arraysEqual(Object.keys(manifest).sort(), expectedManifestKeys)) {
    errors.push(`manifest must contain exactly ${expectedManifestKeys.join(', ')}`);
  }
  if (!isCurrentAlphaPolicy && manifest.schemaVersion !== COMPARISON_MANIFEST_SCHEMA) {
    errors.push(`schemaVersion must be ${COMPARISON_MANIFEST_SCHEMA} or ${CURRENT_ALPHA_COMPARISON_MANIFEST_SCHEMA}`);
  }
  const requiredNumpyVersion = isCurrentAlphaPolicy ? '2.5.3' : '2.2.6';
  if (manifest.numpyVersion !== requiredNumpyVersion) {
    errors.push(`numpyVersion must be exactly ${requiredNumpyVersion}`);
  }
  if (isCurrentAlphaPolicy && manifest.policy !== CURRENT_ALPHA_COMPARISON_POLICY) {
    errors.push(`policy must be exactly ${CURRENT_ALPHA_COMPARISON_POLICY}`);
  }
  const operationContracts = isCurrentAlphaPolicy
    ? CURRENT_ALPHA_OPERATION_CONTRACTS
    : OPERATION_CONTRACTS;
  const fixture = manifest.fixture;
  if (!fixture || typeof fixture !== 'object') {
    errors.push('fixture must be an object');
  } else {
    const fixtureKeys = Object.keys(fixture).sort();
    if (!arraysEqual(fixtureKeys, ['arange', 'sort', 'sortModulus', 'sortMultiplier'])) {
      errors.push('fixture must contain exactly arange, sort, sortMultiplier, and sortModulus');
    }
    if (fixture.arange !== 'float64 values 0..n-1') {
      errors.push('fixture.arange must declare the canonical float64 arange fixture');
    }
    if (fixture.sort !== 'float64 modular sequence ((i + 1) * 48271) % 2147483647') {
      errors.push('fixture.sort must declare the canonical modular sort fixture');
    }
    if (fixture.sortMultiplier !== 48_271 || fixture.sortModulus !== 2_147_483_647) {
      errors.push('fixture sort multiplier/modulus must match the canonical fixture');
    }
  }
  if (!Array.isArray(manifest.cases) || manifest.cases.length === 0) {
    errors.push('cases must be a non-empty array');
    return errors;
  }

  const ids = new Set();
  for (const [index, benchmarkCase] of manifest.cases.entries()) {
    const at = `cases[${index}]`;
    if (!benchmarkCase || typeof benchmarkCase !== 'object') {
      errors.push(`${at} must be an object`);
      continue;
    }
    const caseKeys = Object.keys(benchmarkCase).sort();
    if (!arraysEqual(caseKeys, [
      'allocation',
      'dtype',
      'id',
      'inputFixture',
      'jsBaselines',
      'label',
      'ndarxSurfaces',
      'operation',
      'shape',
    ])) {
      errors.push(`${at} must contain exactly the declared comparison case fields`);
    }
    if (typeof benchmarkCase.id !== 'string' || benchmarkCase.id.length === 0) {
      errors.push(`${at}.id must be a non-empty string`);
    } else if (ids.has(benchmarkCase.id)) {
      errors.push(`${at}.id duplicates ${benchmarkCase.id}`);
    } else {
      ids.add(benchmarkCase.id);
      const expectedPrefix = `${benchmarkCase.operation}/${benchmarkCase.dtype}/${benchmarkCase.allocation}/`;
      if (!benchmarkCase.id.startsWith(expectedPrefix)
          || benchmarkCase.id.length === expectedPrefix.length) {
        errors.push(`${at}.id must encode operation, dtype, and allocation`);
      }
    }
    for (const field of ['operation', 'dtype', 'allocation', 'inputFixture']) {
      if (typeof benchmarkCase[field] !== 'string' || benchmarkCase[field].length === 0) {
        errors.push(`${at}.${field} must be a non-empty string`);
      }
    }
    const operationContract = operationContracts[benchmarkCase.operation];
    const allocationContract = operationContract?.allocations?.[benchmarkCase.allocation];
    if (!operationContract) {
      errors.push(`${at}.operation is not a supported comparison operation`);
    } else if (!allocationContract) {
      errors.push(`${at}.allocation does not match ${benchmarkCase.operation}`);
    }
    if (benchmarkCase.dtype !== 'float64') {
      errors.push(`${at}.dtype must be float64 for the current comparison contract`);
    }
    if (!Array.isArray(benchmarkCase.shape)
        || benchmarkCase.shape.length === 0
        || benchmarkCase.shape.some((value) => !Number.isSafeInteger(value) || value <= 0)) {
      errors.push(`${at}.shape must contain positive safe integers`);
    }
    if (operationContract && benchmarkCase.shape?.length !== operationContract.rank) {
      errors.push(`${at}.shape rank must be ${operationContract.rank} for ${benchmarkCase.operation}`);
    }
    if (operationContract?.square && benchmarkCase.shape?.[0] !== benchmarkCase.shape?.[1]) {
      errors.push(`${at}.shape must be square for ${benchmarkCase.operation}`);
    }
    if (operationContract?.firstDimension !== undefined
        && benchmarkCase.shape?.[0] !== operationContract.firstDimension) {
      errors.push(`${at}.shape first dimension must be ${operationContract.firstDimension}`);
    }
    if (operationContract && benchmarkCase.inputFixture !== operationContract.fixture) {
      errors.push(`${at}.inputFixture must be ${operationContract.fixture} for ${benchmarkCase.operation}`);
    }
    if (!arraysEqual(benchmarkCase.ndarxSurfaces, allocationContract?.ndarxSurfaces)) {
      errors.push(
        `${at}.ndarxSurfaces must exactly match ${benchmarkCase.operation}/${benchmarkCase.allocation}`,
      );
    }
    if (!arraysEqual(benchmarkCase.jsBaselines, allocationContract?.jsBaselines)) {
      errors.push(
        `${at}.jsBaselines must exactly match ${benchmarkCase.operation}/${benchmarkCase.allocation}`,
      );
    }
    if (typeof benchmarkCase.label !== 'string' || benchmarkCase.label.length === 0) {
      errors.push(`${at}.label must be a non-empty string`);
    }
  }
  return errors;
}

/** Build pairwise ratios without collapsing unlike cases into one score. */
export function buildPairwiseComparisons(cases) {
  const comparisons = [];
  for (const benchmarkCase of cases || []) {
    const measurements = Array.isArray(benchmarkCase?.measurements)
      ? benchmarkCase.measurements
      : [];
    const correctMeasurements = measurements.filter(
      (measurement) => measurement?.correctness?.status === 'pass',
    );
    const competitors = correctMeasurements.filter((measurement) => measurement.library !== 'ndarx');
    for (const candidate of correctMeasurements.filter((measurement) => measurement.library === 'ndarx')) {
      for (const competitor of competitors) {
        const candidateHz = candidate?.statistics?.medianHz;
        const competitorHz = competitor?.statistics?.medianHz;
        if (!(candidateHz > 0) || !(competitorHz > 0)) continue;
        comparisons.push({
          caseId: benchmarkCase.id,
          operation: benchmarkCase.operation,
          shape: benchmarkCase.shape,
          dtype: benchmarkCase.dtype,
          allocation: benchmarkCase.allocation,
          inputFixture: benchmarkCase.inputFixture,
          threadPolicy: benchmarkCase.threadPolicy,
          lifecyclePolicy: benchmarkCase.lifecyclePolicy,
          ndarxSurface: candidate.apiSurface,
          competitor: competitor.library,
          competitorSurface: competitor.apiSurface,
          ratio: candidateHz / competitorHz,
          percentDelta: (candidateHz / competitorHz - 1) * 100,
        });
      }
    }
  }
  return comparisons;
}

function validRss(sample) {
  return Number.isSafeInteger(sample?.initialRssBytes) && sample.initialRssBytes > 0
    && Number.isSafeInteger(sample.maximumObservedRssBytes)
    && sample.maximumObservedRssBytes >= sample.initialRssBytes
    && sample.maximumObservedRssGrowthBytes === sample.maximumObservedRssBytes - sample.initialRssBytes
    && sample.maximumObservedRssGrowthBytes <= COMPARISON_MAX_RSS_GROWTH_BYTES;
}

function validateCaseMemory(memory, cases, errors) {
  if (!Array.isArray(memory.cases) || !Array.isArray(cases)
      || memory.cases.length !== cases.length
      || memory.cases.some((sample, index) => !validRss(sample) || sample.id !== cases[index]?.id)
      || !Number.isSafeInteger(memory.coordinatorMaximumRssBytes)
      || memory.coordinatorMaximumRssBytes < memory.initialRssBytes) {
    errors.push('memory must cover every case in manifest order with valid coordinator and case RSS');
    return;
  }
  if (cases.length === 1 && (memory.cases[0].initialRssBytes !== memory.initialRssBytes
      || memory.cases[0].maximumObservedRssBytes > memory.coordinatorMaximumRssBytes)) {
    errors.push('single case memory must use the original process baseline and fit its observed maximum');
  }
  try {
    const combined = comparisonMemory({
      initialRssBytes: memory.initialRssBytes,
      maximumObservedRssBytes: memory.coordinatorMaximumRssBytes,
    }, memory.cases);
    if (combined.maximumObservedRssBytes !== memory.maximumObservedRssBytes) {
      errors.push('memory must include the coordinator and the largest case RSS');
    }
  } catch (error) {
    errors.push(error.message);
  }
}

/** Validate the policy/provenance fields that make a generated report auditable. */
export function validateComparisonEvidenceReport(report, {
  requireCurrentLifecycle = false,
  expectedNumpyVersion = '2.2.6',
} = {}) {
  const errors = [];
  const supportedNumpyVersions = new Set(['2.2.6', '2.5.3']);
  if (!supportedNumpyVersions.has(expectedNumpyVersion)) {
    errors.push('expectedNumpyVersion must be a supported pinned NumPy version');
  }
  const knownMatmulBackends = new Set(['matrixmultiply', 'openblas', 'faer']);
  const knownDecompositionBackends = new Set(['nalgebra', 'mkl', 'openblas', 'faer']);
  const sha256Pattern = /^[a-f0-9]{64}$/;
  const positiveFinite = (value) => Number.isFinite(value) && value > 0;
  const measurementKey = (measurement) => `${measurement?.library}/${measurement?.apiSurface}`;
  const validateChecksum = (value, expectedLength, at) => {
    if (!value || typeof value !== 'object') {
      errors.push(`${at} must be recorded`);
      return;
    }
    if (value.length !== expectedLength) errors.push(`${at}.length must be ${expectedLength}`);
    if (value.encoding !== 'float64-le') errors.push(`${at}.encoding must be float64-le`);
    if (!sha256Pattern.test(value.exactSha256 || '')) {
      errors.push(`${at}.exactSha256 must be a lowercase SHA-256 digest`);
    }
    if (!Array.isArray(value.sampleIndices) || !Array.isArray(value.sampleValues)
        || value.sampleIndices.length !== value.sampleValues.length) {
      errors.push(`${at} sample arrays must have equal lengths`);
    }
  };
  if (!report || typeof report !== 'object') return ['report must be an object'];
  if (report.schemaVersion !== COMPARISON_REPORT_SCHEMA) {
    errors.push(`schemaVersion must be ${COMPARISON_REPORT_SCHEMA}`);
  }
  if (report.source?.gitRevision !== null && !isFullGitSha(report.source?.gitRevision)) {
    errors.push('source.gitRevision must be a full clean Git SHA or null');
  }
  if (typeof report.source?.worktreeDirty !== 'boolean') {
    errors.push('source.worktreeDirty must be recorded');
  }
  if (!sha256Pattern.test(report.source?.manifest?.sha256 || '')) {
    errors.push('source.manifest.sha256 must be recorded');
  }
  if (typeof report.source?.manifest?.path !== 'string' || report.source.manifest.path.length === 0) {
    errors.push('source.manifest.path must be recorded');
  }
  const artifact = report.source?.nativeArtifact;
  if (!artifact || typeof artifact !== 'object') {
    errors.push('source.nativeArtifact must be recorded');
  } else {
    if (typeof artifact.path !== 'string' || artifact.path.length === 0) {
      errors.push('source.nativeArtifact.path must be recorded');
    }
    if (!sha256Pattern.test(artifact.sha256 || '')) {
      errors.push('source.nativeArtifact.sha256 must be recorded');
    }
    if (!Number.isSafeInteger(artifact.sizeBytes) || artifact.sizeBytes <= 0) {
      errors.push('source.nativeArtifact.sizeBytes must be positive');
    }
    if (typeof artifact.modifiedAt !== 'string' || Number.isNaN(Date.parse(artifact.modifiedAt))) {
      errors.push('source.nativeArtifact.modifiedAt must be an ISO timestamp');
    }
  }
  const javascriptArtifacts = report.source?.loadedJavaScriptArtifacts;
  if (!Array.isArray(javascriptArtifacts) || javascriptArtifacts.length < 2) {
    errors.push('source.loadedJavaScriptArtifacts must record the complete loaded dist closure');
  } else {
    const relativePaths = [];
    for (const [index, javascriptArtifact] of javascriptArtifacts.entries()) {
      const at = `source.loadedJavaScriptArtifacts[${index}]`;
      if (typeof javascriptArtifact?.path !== 'string' || javascriptArtifact.path.length === 0) {
        errors.push(`${at}.path must be recorded`);
      }
      if (typeof javascriptArtifact?.relativePath !== 'string'
          || javascriptArtifact.relativePath.length === 0
          || javascriptArtifact.relativePath.includes('\\')
          || javascriptArtifact.relativePath.includes('\0')
          || javascriptArtifact.relativePath.startsWith('/')
          || /^[A-Za-z]:/.test(javascriptArtifact.relativePath)
          || javascriptArtifact.relativePath.split('/').some((part) => part === '' || part === '.' || part === '..')) {
        errors.push(`${at}.relativePath must be a normalized path below dist`);
      } else {
        relativePaths.push(javascriptArtifact.relativePath);
      }
      if (!sha256Pattern.test(javascriptArtifact?.sha256 || '')) {
        errors.push(`${at}.sha256 must be recorded`);
      }
      if (!Number.isSafeInteger(javascriptArtifact?.sizeBytes) || javascriptArtifact.sizeBytes <= 0) {
        errors.push(`${at}.sizeBytes must be positive`);
      }
      if (typeof javascriptArtifact?.modifiedAt !== 'string'
          || Number.isNaN(Date.parse(javascriptArtifact.modifiedAt))) {
        errors.push(`${at}.modifiedAt must be an ISO timestamp`);
      }
    }
    const sortedRelativePaths = relativePaths.slice().sort((left, right) => left.localeCompare(right));
    if (new Set(relativePaths).size !== relativePaths.length
        || JSON.stringify(relativePaths) !== JSON.stringify(sortedRelativePaths)) {
      errors.push('source.loadedJavaScriptArtifacts must be unique and sorted by relativePath');
    }
    const entryPaths = new Set(javascriptArtifacts.map((entry) => entry.path));
    if (!entryPaths.has(report.source?.stableEntry)
        || !entryPaths.has(report.source?.experimentalEntry)) {
      errors.push('source.loadedJavaScriptArtifacts must include both loaded entry points');
    }
    const closure = report.source?.loadedJavaScriptClosure;
    if (!closure || typeof closure !== 'object') {
      errors.push('source.loadedJavaScriptClosure must be recorded');
    } else {
      if (typeof closure.root !== 'string' || closure.root.length === 0) {
        errors.push('source.loadedJavaScriptClosure.root must be recorded');
      }
      if (closure.algorithm !== JAVASCRIPT_CLOSURE_DIGEST_ALGORITHM) {
        errors.push('source.loadedJavaScriptClosure.algorithm is unknown');
      }
      if (closure.fileCount !== javascriptArtifacts.length) {
        errors.push('source.loadedJavaScriptClosure.fileCount must match the loaded closure');
      }
      const totalSizeBytes = javascriptArtifacts.reduce(
        (total, artifactEntry) => total + (artifactEntry?.sizeBytes || 0),
        0,
      );
      if (closure.totalSizeBytes !== totalSizeBytes) {
        errors.push('source.loadedJavaScriptClosure.totalSizeBytes must match the loaded closure');
      }
      if (closure.sha256 !== javascriptClosureDigest(javascriptArtifacts)) {
        errors.push('source.loadedJavaScriptClosure.sha256 must match the ordered loaded closure');
      }
    }
  }
  if (!report.source?.packageIdentity || typeof report.source.packageIdentity !== 'object') {
    errors.push('source.packageIdentity must be recorded');
  } else if (report.source.packageIdentity.name !== report.source?.runtimeIdentity?.package?.name
      || report.source.packageIdentity.version !== report.source?.runtimeIdentity?.package?.version) {
    errors.push('source.packageIdentity must match the loaded runtime package identity');
  }
  if (!report.source?.runtimeIdentity || typeof report.source.runtimeIdentity !== 'object') {
    errors.push('source.runtimeIdentity must be recorded');
  }
  if (!['checkout', 'package-root', 'retained-package'].includes(report.source?.packageMode)) {
    errors.push('source.packageMode must be checkout, package-root, or retained-package');
  }
  const releaseProvenance = report.source?.releaseProvenance;
  if (report.source?.packageMode === 'retained-package') {
    if (!releaseProvenance || typeof releaseProvenance !== 'object') {
      errors.push('retained-package evidence must record release provenance');
    } else {
      if (typeof releaseProvenance.path !== 'string' || releaseProvenance.path.length === 0) {
        errors.push('release provenance path must be recorded');
      }
      if (!sha256Pattern.test(releaseProvenance.sha256 || '')
          || !sha256Pattern.test(releaseProvenance.manifestSha256 || '')) {
        errors.push('release provenance digests must be recorded');
      }
      if (!Array.isArray(releaseProvenance.archives) || releaseProvenance.archives.length < 2
          || releaseProvenance.archives.some((archive) => !sha256Pattern.test(archive?.sha256 || ''))) {
        errors.push('release provenance must record the validated root and platform archives');
      }
    }
  } else if (releaseProvenance !== null) {
    errors.push('only retained-package evidence may record release provenance');
  }
  if (!['established', 'not-established'].includes(report.source?.sourceArtifactMatch)) {
    errors.push('source.sourceArtifactMatch must be established or not-established');
  }
  const matchComponents = report.source?.sourceArtifactMatchComponents;
  if (!matchComponents || typeof matchComponents !== 'object') {
    errors.push('source.sourceArtifactMatchComponents must be recorded');
  } else {
    if (typeof matchComponents.nativeBuildIdentityMatchesRevision !== 'boolean') {
      errors.push('source.sourceArtifactMatchComponents.nativeBuildIdentityMatchesRevision must be recorded');
    }
    if (!['established', 'not-established'].includes(matchComponents.javascriptSourceMatch)) {
      errors.push('source.sourceArtifactMatchComponents.javascriptSourceMatch must be recorded');
    }
    if (matchComponents.nativeBuildIdentity !== report.source?.runtimeIdentity?.package?.buildIdentity) {
      errors.push('source native build identity does not match runtime identity');
    }
    if (matchComponents.javascriptBuildIdentity !== null
        && !isFullGitSha(matchComponents.javascriptBuildIdentity)) {
      errors.push('source JavaScript build identity must be a full Git SHA or null');
    }
    for (const field of [
      'javascriptBuildIdentityMatchesRevision',
      'javascriptClosureMatchesSidecar',
      'bindingMatchesJavaScript',
    ]) {
      if (typeof matchComponents[field] !== 'boolean') {
        errors.push(`source.sourceArtifactMatchComponents.${field} must be recorded`);
      }
    }
    const retainedRecordMatchesPackage = report.source?.packageMode === 'retained-package'
      ? true
      : null;
    if (matchComponents.retainedReleaseProvenanceMatchesPackage !== retainedRecordMatchesPackage) {
      errors.push('source.sourceArtifactMatchComponents.retainedReleaseProvenanceMatchesPackage must match package mode');
    }
    if (matchComponents.javascriptClosureKind !== 'comparison') {
      errors.push('source.sourceArtifactMatchComponents.javascriptClosureKind must be comparison');
    }
    const knownJavaScriptReasons = new Set([
      'javascript-build-identity-missing',
      'javascript-build-identity-invalid',
      'javascript-build-identity-unavailable',
      'javascript-closure-digest-mismatch',
    ]);
    if (matchComponents.javascriptIdentityReason !== null
        && !knownJavaScriptReasons.has(matchComponents.javascriptIdentityReason)) {
      errors.push('source.sourceArtifactMatchComponents.javascriptIdentityReason is unknown');
    }
    const derivedNativeMatch = isFullGitSha(matchComponents.nativeBuildIdentity)
      && matchComponents.nativeBuildIdentity === report.source?.gitRevision;
    if (matchComponents.nativeBuildIdentityMatchesRevision !== derivedNativeMatch) {
      errors.push('source native build identity match must be derived from the recorded revision');
    }
    const derivedJavaScriptMatch = isFullGitSha(matchComponents.javascriptBuildIdentity)
      && matchComponents.javascriptBuildIdentity === report.source?.gitRevision
      && matchComponents.javascriptClosureMatchesSidecar === true;
    if (matchComponents.javascriptBuildIdentityMatchesRevision !== derivedJavaScriptMatch) {
      errors.push('source JavaScript build identity match must be derived from the recorded revision and closure');
    }
    if (matchComponents.javascriptSourceMatch
        !== (derivedJavaScriptMatch ? 'established' : 'not-established')) {
      errors.push('JavaScript source/artifact match must be derived from its recorded identity and closure');
    }
    const completeMatch = report.source?.packageMode === 'retained-package'
      && matchComponents.retainedReleaseProvenanceMatchesPackage === true
      && matchComponents.nativeBuildIdentityMatchesRevision === true
      && matchComponents.javascriptSourceMatch === 'established'
      && matchComponents.bindingMatchesJavaScript === true;
    if (report.source?.sourceArtifactMatch !== (completeMatch ? 'established' : 'not-established')) {
      errors.push('source.sourceArtifactMatch is inconsistent with the complete loaded artifact set');
    }
  }
  if (typeof report.claimEligibility?.eligible !== 'boolean') {
    errors.push('claimEligibility.eligible must be recorded');
  }
  if (report.claimEligibility?.scope
      !== 'source/artifact/report provenance prerequisite; not sufficient for controlled performance or release claims') {
    errors.push('claimEligibility.scope must state that this is only a provenance prerequisite');
  }
  const selection = report.selection;
  if (!selection || typeof selection !== 'object') {
    errors.push('selection must be recorded');
  } else {
    if (!sha256Pattern.test(selection.manifestSha256 || '')) {
      errors.push('selection.manifestSha256 must be recorded');
    }
    if (selection.manifestSha256 !== report.source?.manifest?.sha256) {
      errors.push('selection.manifestSha256 does not match source provenance');
    }
    if (selection.manifestPath !== report.source?.manifest?.path) {
      errors.push('selection.manifestPath does not match source provenance');
    }
    if (!['canonical', 'custom'].includes(selection.manifestKind)) {
      errors.push('selection.manifestKind must be canonical or custom');
    }
    if (!['full', 'subset'].includes(selection.caseSet)) {
      errors.push('selection.caseSet must be full or subset');
    }
    if (!['full', 'quick-smoke'].includes(selection.runMode)) {
      errors.push('selection.runMode must be full or quick-smoke');
    }
    if (!Array.isArray(selection.selectedCaseIds)) {
      errors.push('selection.selectedCaseIds must be recorded');
    }
    if (!Number.isSafeInteger(selection.manifestCaseCount) || selection.manifestCaseCount <= 0) {
      errors.push('selection.manifestCaseCount must be positive');
    }
    if (selection.selectedCaseCount !== selection.selectedCaseIds?.length) {
      errors.push('selection.selectedCaseCount must match selectedCaseIds');
    }
    if (selection.caseSet === 'full'
        && selection.selectedCaseCount !== selection.manifestCaseCount) {
      errors.push('selection.caseSet full requires every manifest case');
    }
    if (selection.caseSet === 'subset'
        && !(selection.selectedCaseCount < selection.manifestCaseCount)) {
      errors.push('selection.caseSet subset requires fewer than all manifest cases');
    }
    if (typeof selection.numpyIncluded !== 'boolean') {
      errors.push('selection.numpyIncluded must be recorded');
    }
  }
  const eligibilityReasons = [];
  const matchComponentsForEligibility = report.source?.sourceArtifactMatchComponents;
  if (report.source?.packageMode !== 'retained-package') {
    eligibilityReasons.push('not-retained-package');
  }
  if (report.source?.gitRevision === null) eligibilityReasons.push('source-revision-unavailable');
  if (!isFullGitSha(matchComponentsForEligibility?.nativeBuildIdentity)) {
    eligibilityReasons.push('native-build-identity-missing');
  } else if (matchComponentsForEligibility?.nativeBuildIdentityMatchesRevision !== true) {
    eligibilityReasons.push('native-build-identity-mismatch');
  }
  if (matchComponentsForEligibility?.javascriptIdentityReason) {
    eligibilityReasons.push(matchComponentsForEligibility.javascriptIdentityReason);
  } else if (matchComponentsForEligibility?.javascriptBuildIdentityMatchesRevision !== true) {
    eligibilityReasons.push('javascript-build-identity-mismatch');
  }
  if (matchComponentsForEligibility?.bindingMatchesJavaScript !== true) {
    eligibilityReasons.push('binding-javascript-identity-mismatch');
  }
  if (report.source?.sourceArtifactMatch !== 'established') {
    eligibilityReasons.push('complete-source-artifact-match-not-established');
  }
  if (report.source?.worktreeDirty === true) eligibilityReasons.push('worktree-dirty');
  if (selection?.manifestKind === 'custom') eligibilityReasons.push('custom-manifest');
  if (selection?.caseSet === 'subset') eligibilityReasons.push('case-subset');
  if (selection?.numpyIncluded === false) eligibilityReasons.push('numpy-skipped');
  if (selection?.runMode === 'quick-smoke') eligibilityReasons.push('quick-smoke-policy');
  if (!Array.isArray(report.claimEligibility?.reasons)
      || JSON.stringify(report.claimEligibility.reasons) !== JSON.stringify(eligibilityReasons)) {
    errors.push('claimEligibility.reasons must exactly match every report-visible disqualifier');
  }
  if (report.claimEligibility?.eligible !== (eligibilityReasons.length === 0)) {
    errors.push('claimEligibility.eligible is inconsistent with report-visible disqualifiers');
  }
  if (typeof report.environment?.node !== 'string'
      || typeof report.environment?.cpuModel !== 'string') {
    errors.push('environment Node and CPU provenance must be recorded');
  }
  const linalgBackends = report.environment?.ndarxLinalgBackends;
  if (!linalgBackends || typeof linalgBackends !== 'object') {
    errors.push('environment.ndarxLinalgBackends must be recorded');
  } else {
    if (!knownDecompositionBackends.has(linalgBackends.decomposition)) {
      errors.push('environment.ndarxLinalgBackends.decomposition is unknown');
    }
    if (report.cases?.some((benchmarkCase) => benchmarkCase.operation === 'matmul')
        && !knownMatmulBackends.has(linalgBackends.matmul)) {
      errors.push('environment.ndarxLinalgBackends.matmul is unknown for matmul evidence');
    }
  }
  if (typeof report.environment?.threadPolicy !== 'string'
      || report.environment.threadPolicy.length === 0) {
    errors.push('environment.threadPolicy must be recorded');
  }
  if (report.environment?.threadMode !== 'inherited'
      && !/^[1-9]\d*$/.test(report.environment?.threadMode || '')) {
    errors.push('environment.threadMode must be inherited or a positive integer');
  }
  if (report.environment?.garbageCollectionExposed !== true) {
    errors.push('environment.garbageCollectionExposed must be true');
  }
  const lifecycle = report.methodology?.lifecycle;
  const current = lifecycle?.id === comparisonLifecycleId(lifecycle?.allocationIterationBudgetBytes);
  if (!lifecycle || typeof lifecycle !== 'object') {
    errors.push('methodology.lifecycle must be recorded');
  } else {
    if (!Number.isSafeInteger(lifecycle.allocationIterationBudgetBytes)
        || lifecycle.allocationIterationBudgetBytes <= 0) {
      errors.push('methodology.lifecycle.allocationIterationBudgetBytes must be positive');
    }
    const prefix = `bounded-output-${lifecycle.allocationIterationBudgetBytes}-bytes-`;
    const legacy = lifecycle.id === `${prefix}v1`;
    if (!current && (requireCurrentLifecycle || (!legacy && lifecycle.id !== `${prefix}v2`))) {
      errors.push('methodology.lifecycle.id must identify the supported allocation budget and current v3 lifecycle for retained enforcement');
    }
    if (legacy) {
      if (lifecycle.nodeGarbageCollection !== 'outside-timed-region-between-implementations') {
        errors.push('methodology.lifecycle.nodeGarbageCollection does not match historical v1');
      }
    } else {
      if (lifecycle.nodeGarbageCollection !== COMPARISON_NODE_GC_POLICY) {
        errors.push('methodology.lifecycle.nodeGarbageCollection must describe the enforced finalizer drain');
      }
      if (lifecycle.maximumObservedRssGrowthBytes !== COMPARISON_MAX_RSS_GROWTH_BYTES
          || lifecycle.rssObservation !== (current ? COMPARISON_CASE_RSS_POLICY : COMPARISON_RSS_OBSERVATION_POLICY)) {
        errors.push('methodology.lifecycle must record the fixed observed RSS guard policy');
      }
      const memory = report.memory;
      if (!validRss(memory)) {
        errors.push('memory observed RSS growth is inconsistent or exceeds the diagnostic guard');
      } else if (current) {
        validateCaseMemory(memory, report.cases, errors);
      }
    }
  }
  const timing = report.methodology?.timing;
  if (!timing || typeof timing !== 'object') {
    errors.push('methodology.timing must be recorded');
  } else {
    if (!positiveFinite(timing.targetMillisecondsPerRound)) {
      errors.push('methodology.timing.targetMillisecondsPerRound must be positive');
    }
    if (!Number.isSafeInteger(timing.rounds) || timing.rounds <= 0) {
      errors.push('methodology.timing.rounds must be positive');
    }
    if (!Number.isSafeInteger(timing.warmupCalls) || timing.warmupCalls < 0) {
      errors.push('methodology.timing.warmupCalls must be non-negative');
    }
  }
  if (report.methodology?.implementationOrder !== COMPARISON_IMPLEMENTATION_ORDER) {
    errors.push('methodology.implementationOrder must record Williams counterbalancing');
  }
  if (selection?.numpyIncluded) {
    const numpy = report.numpyEnvironment;
    for (const key of ['python', 'pythonImplementation', 'platform', 'machine', 'processor']) {
      if (typeof numpy?.[key] !== 'string' || !numpy[key].trim()) errors.push(`numpyEnvironment.${key} must be recorded`);
    }
    if (numpy?.numpy !== expectedNumpyVersion || numpy?.threadpoolctl !== '3.6.0') {
      errors.push(`numpyEnvironment must record pinned NumPy ${expectedNumpyVersion} and threadpoolctl 3.6.0`);
    }
    if (!numpy?.numpyConfig || typeof numpy.numpyConfig !== 'object' || Array.isArray(numpy.numpyConfig)) {
      errors.push('numpyEnvironment.numpyConfig must record the runtime build configuration');
    }
    if (numpy?.threadMode !== report.environment?.threadMode || numpy?.threadPolicy !== report.environment?.threadPolicy) {
      errors.push('numpyEnvironment thread policy must match the Node report');
    }
    if (!numpy?.threadEnvironment || BENCHMARK_THREAD_ENV_KEYS.some((key) => (
      typeof numpy.threadEnvironment[key] !== 'string'
      || (numpy.threadMode !== 'inherited' && numpy.threadEnvironment[key] !== numpy.threadMode)
    ))) errors.push('numpyEnvironment must record every requested numeric thread variable');
    if (!Array.isArray(numpy?.threadPools)) errors.push('numpyEnvironment.threadPools must be recorded');
    else {
      const relevant = numpy.threadPools.filter((pool) => ['blas', 'openmp'].includes(pool?.user_api));
      if (report.cases?.some((entry) => entry.operation === 'matmul')
          && !relevant.some((pool) => pool.user_api === 'blas' && /openblas|mkl|blis|accelerate/i.test(pool.internal_api || ''))) {
        errors.push('NumPy matmul requires an identified tuned BLAS thread pool');
      }
      if (relevant.some((pool) => !Number.isSafeInteger(pool.num_threads) || pool.num_threads <= 0
          || (numpy.threadMode !== 'inherited' && pool.num_threads !== Number(numpy.threadMode)))) {
        errors.push('NumPy observed thread pools do not satisfy the declared thread policy');
      }
    }
    const numpyPolicy = report.numpyPolicy;
    if (!numpyPolicy || typeof numpyPolicy !== 'object') {
      errors.push('numpyPolicy must be recorded when NumPy is included');
    } else {
      if (numpyPolicy.targetMillisecondsPerRound !== timing?.targetMillisecondsPerRound
          || numpyPolicy.rounds !== timing?.rounds
          || numpyPolicy.warmupCalls !== timing?.warmupCalls) {
        errors.push('numpyPolicy timing does not match Node methodology');
      }
      if (numpyPolicy.lifecyclePolicy !== lifecycle?.id) {
        errors.push('numpyPolicy lifecycle does not match Node methodology');
      }
      if (numpyPolicy.threadPolicy !== report.environment?.threadPolicy) {
        errors.push('numpyPolicy thread policy does not match Node environment');
      }
    }
  } else if (report.numpyPolicy != null) {
    errors.push('numpyPolicy must be null when NumPy is skipped');
  }

  if (!Array.isArray(report.cases) || report.cases.length === 0) {
    errors.push('cases must be a non-empty array');
    return errors;
  }
  if (selection && JSON.stringify(selection.selectedCaseIds) !== JSON.stringify(
    report.cases.map((benchmarkCase) => benchmarkCase.id),
  )) {
    errors.push('selection.selectedCaseIds must exactly match report case order');
  }
  for (const [index, benchmarkCase] of report.cases.entries()) {
    const at = `cases[${index}]`;
    if (benchmarkCase.threadPolicy !== report.environment?.threadPolicy) {
      errors.push(`${at}.threadPolicy does not match environment provenance`);
    }
    if (benchmarkCase.lifecyclePolicy !== lifecycle?.id) {
      errors.push(`${at}.lifecyclePolicy does not match methodology provenance`);
    }
    if (JSON.stringify(benchmarkCase.timingPolicy) !== JSON.stringify(timing)) {
      errors.push(`${at}.timingPolicy does not match methodology provenance`);
    }
    if (!Number.isSafeInteger(benchmarkCase.iterationCap) || benchmarkCase.iterationCap <= 0) {
      errors.push(`${at}.iterationCap must be a positive safe integer`);
    } else if (current && (!Array.isArray(benchmarkCase.shape)
        || benchmarkCase.outputBytesPerCall !== outputBytesPerCall(benchmarkCase)
        || benchmarkCase.iterationCap !== iterationCapFor(benchmarkCase, lifecycle.allocationIterationBudgetBytes))) {
      errors.push(`${at} output size or iterationCap does not match its allocation budget`);
    }
    const expectedKeys = expectedMeasurementKeys(benchmarkCase, selection?.numpyIncluded === true);
    const nodePeers = expectedKeys.filter((key) => !key.startsWith('NumPy/')).length;
    if (nodePeers < 1 || nodePeers > 4) {
      errors.push(`${at} must declare between one and four supported Node implementations`);
    } else {
      const requiredRounds = requiredWilliamsRounds([nodePeers]);
      if (timing?.rounds % requiredRounds !== 0) {
        errors.push(`${at} timing rounds must cover complete Williams counterbalance cycles (${requiredRounds})`);
      }
    }
    const actualKeys = (benchmarkCase.measurements || []).map(measurementKey);
    if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) {
      errors.push(`${at}.measurements must exactly match the declared surfaces and baselines`);
    }
    const expectedLength = expectedOutputLength(benchmarkCase);
    const expectedShape = expectedOutputShape(benchmarkCase);
    const expectedInputs = expectedInputDescriptors(benchmarkCase);
    const inputSize = Array.isArray(benchmarkCase.shape) ? benchmarkCase.shape.at(-1) : null;
    const inputLength = benchmarkCase.operation === 'matmul' && Number.isFinite(inputSize)
      ? inputSize ** 2
      : inputSize;
    validateChecksum(benchmarkCase.inputChecksum, inputLength, `${at}.inputChecksum`);
    for (const [measurementIndex, measurement] of (benchmarkCase.measurements || []).entries()) {
      const measurementAt = `${at}.measurements[${measurementIndex}]`;
      const iterations = measurement?.statistics?.iterationsPerRound;
      if (!Number.isSafeInteger(iterations) || iterations <= 0) {
        errors.push(`${measurementAt} iterationsPerRound is invalid`);
      } else if (iterations > benchmarkCase.iterationCap) {
        errors.push(`${measurementAt} exceeds the case iteration cap`);
      }
      if (!positiveFinite(measurement?.statistics?.medianHz)
          || !positiveFinite(measurement?.statistics?.medianNs)) {
        errors.push(`${measurementAt} median throughput/time must be positive and finite`);
      }
      const roundHz = measurement?.statistics?.roundHz;
      if (!Array.isArray(roundHz) || roundHz.length !== timing?.rounds
          || roundHz.some((value) => !positiveFinite(value))) {
        errors.push(`${measurementAt}.statistics.roundHz must contain one positive value per round`);
      } else if (roundHz.length > 0) {
        for (const [key, expected] of Object.entries(summarizeComparisonRounds(roundHz))) {
          const actual = measurement.statistics[key];
          if (!Number.isFinite(expected) || !Number.isFinite(actual)
              || Math.abs(actual - expected) > 1e-10 * Math.max(1, Math.abs(expected))) {
            errors.push(`${measurementAt}.statistics.${key} must match the raw rounds`);
          }
        }
      }
      if (!Number.isFinite(measurement?.statistics?.madPercent)
          || measurement.statistics.madPercent < 0) {
        errors.push(`${measurementAt}.statistics.madPercent must be finite and non-negative`);
      }
      if (measurement?.correctness?.status !== 'pass') {
        errors.push(`${measurementAt}.correctness.status must be pass`);
      }
      if (measurement?.correctness?.outputDtype !== benchmarkCase.dtype) {
        errors.push(`${measurementAt}.correctness.outputDtype must match the declared dtype`);
      }
      if (!arraysEqual(measurement?.correctness?.outputShape, expectedShape)) {
        errors.push(`${measurementAt}.correctness.outputShape does not match the operation contract`);
      }
      validateChecksum(measurement?.correctness?.checksum, expectedLength, `${measurementAt}.correctness.checksum`);
      const allocationProof = measurement?.correctness?.allocation;
      const expectedAllocationProof = benchmarkCase.allocation === 'allocate'
        ? {
            contract: 'allocate',
            proof: 'fresh-non-shared',
            secondCallSameObject: false,
            firstSecondShareMemory: false,
            outputSharesInput: false,
          }
        : benchmarkCase.allocation === 'preallocate'
          ? {
              contract: 'preallocate',
              proof: 'supplied-destination',
              secondCallSameObject: true,
              firstSecondShareMemory: true,
              outputSharesInput: false,
            }
          : {
              contract: 'scalar-result',
              proof: 'scalar-result',
              secondCallSameObject: null,
              firstSecondShareMemory: null,
              outputSharesInput: null,
            };
      if (JSON.stringify(allocationProof) !== JSON.stringify(expectedAllocationProof)) {
        errors.push(`${measurementAt}.correctness.allocation does not prove the declared contract`);
      }
      const recordedInputs = measurement?.correctness?.inputs;
      if (!Array.isArray(recordedInputs) || recordedInputs.length !== expectedInputs.length) {
        errors.push(`${measurementAt}.correctness.inputs must record every operation input`);
      } else {
        for (const [inputIndex, expectedInput] of expectedInputs.entries()) {
          const input = recordedInputs[inputIndex];
          const inputAt = `${measurementAt}.correctness.inputs[${inputIndex}]`;
          const expectedInputLength = expectedInput.shape.reduce((product, value) => product * value, 1);
          if (input?.name !== expectedInput.name) {
            errors.push(`${inputAt}.name must be ${expectedInput.name}`);
          }
          if (input?.dtype !== benchmarkCase.dtype) {
            errors.push(`${inputAt}.dtype must match the declared dtype`);
          }
          if (!arraysEqual(input?.shape, expectedInput.shape)) {
            errors.push(`${inputAt}.shape does not match the operation contract`);
          }
          validateChecksum(input?.before, expectedInputLength, `${inputAt}.before`);
          validateChecksum(input?.after, expectedInputLength, `${inputAt}.after`);
          if (input?.before?.exactSha256 !== input?.after?.exactSha256) {
            errors.push(`${inputAt} was mutated by the measured operation`);
          }
          if (input?.before?.exactSha256 !== benchmarkCase.inputChecksum?.exactSha256) {
            errors.push(`${inputAt} does not match the declared input fixture`);
          }
        }
      }
    }
    const peerHashes = new Set((benchmarkCase.measurements || []).map(
      (measurement) => measurement?.correctness?.checksum?.exactSha256,
    ));
    if (peerHashes.size !== 1 || peerHashes.has(undefined)) {
      errors.push(`${at}.measurements correctness hashes must agree across every exact-case peer`);
    }
  }
  if (JSON.stringify(report.comparisons) !== JSON.stringify(buildPairwiseComparisons(report.cases))) {
    errors.push('comparisons must exactly match correctness-passing exact-case measurements');
  }
  return errors;
}
