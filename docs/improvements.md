# Planned Improvements

## Merge Compatibility Matrix & Performance Benchmarks into One File

### Context

The project has two separate auto-generated docs: `docs/compatibility-matrix.md` (NumPy compatibility table) and `docs/performance-reports.md` (benchmark data). The goal is a single unified file that interleaves compatibility tables with performance benchmark tables for the same categories, following the pattern:

```
[Compat table for category X]
[Benchmark table for category X (key operations only)]
[Compat table for category Y]
[Benchmark table for category Y (key operations only)]
...
```

### Benchmarking Selection Logic

**Benchmark a category when ALL of these apply:**
1. The category involves **computation or allocation** (not just metadata/constants)
2. There is **existing benchmark data** for representative operations
3. Users would **reasonably care** about performance for these operations

**6 categories get benchmarks, the rest don't:**

| Category | Benchmarked? | Reason |
|----------|-------------|--------|
| Creation | Yes | Array allocation overhead matters; data from `creation-views.microbench.mjs` |
| Array Manipulation | Yes | View vs copy performance; data from `creation-views.microbench.mjs` |
| Indexing | Yes | Hot path for data access; data from `indexing.bench.ts` |
| Ufuncs | Yes | Core computation; cross-library data from `vs-alternatives.bench.ts` |
| Reductions | Yes | Core computation; cross-library data from `vs-alternatives.bench.ts` |
| Linear Algebra | Yes | Flagship matmul/dot; cross-library data from `vs-alternatives.bench.ts` |
| All others (20 categories) | No | Constants, metadata, type info, specialized/niche ops, or no benchmark data |

### Changes

#### 1. Modify `scripts/generate-compat-matrix.mjs` — DONE

**Add `BENCH_DATA` constant** (after `COMPAT_ENTRIES`): A map from category name to benchmark table data. Each entry has:
- `description`: One-line context for the benchmarks
- `env`: Environment string (platform, Node version, etc.)
- `tables`: Array of benchmark tables, each with a `title`, `columns`, and `rows`

Example structure:
```js
const BENCH_DATA = {
  'Ufuncs': {
    description: 'Elementwise add (float64, array + array, allocating output).',
    env: 'Windows 10, AMD, Node v18.20.8, ndarx native release build.',
    tables: [
      {
        title: 'Elementwise add — float64, array + array',
        columns: ['Library', '1K (ops/s)', '100K (ops/s)', '1M (ops/s)'],
        rows: [
          ['ndarx', '131,896', '1,807', '209'],
          ['ndarray-ops', '363,041', '4,710', '425'],
          ['numjs', '92,582', '1,144', '131'],
          ['Float64Array loop', '749,813', '7,948', '561'],
          ['NumPy (alloc)', '873,668', '1,565', '284'],
        ],
      },
    ],
  },
  // ... similar for Reductions, Linear Algebra, Creation, etc.
};
```

**Modify `generateMarkdown()`**: After outputting each category's compatibility table, check if `BENCH_DATA[category]` exists. If so, render:
- A `### Performance` sub-heading
- Environment note (small italic text)
- Each benchmark table from the data
- A blank line separator

**Modify `generateJSON()`**: Add a `benchmarks` key to the JSON output so the benchmark data is also machine-readable.

#### 2. Benchmark Data to Include — DONE

**Ufuncs** — Cross-library elementwise add comparison (1K/100K/1M):
- ndarx, ndarray-ops, numjs, Float64Array, NumPy (alloc + prealloc)
- Source: `vs-alternatives.bench.ts` + `numpy-baseline.py`

**Reductions** — Cross-library sum comparison (1M/10M):
- ndarx (parallel), ndarray-ops, numjs, Float64Array, NumPy
- Source: `reduction-parallel.bench.ts` + `vs-alternatives.bench.ts`

**Linear Algebra** — Cross-library matmul comparison (64/256/512):
- ndarx, ndarray-gemm, numjs, Float64Array triple loop, NumPy
- Source: `vs-alternatives.bench.ts` + `numpy-baseline.py`

**Creation** — ndarx-only creation throughput (small/medium/large):
- zeros, arange, linspace, array-from-JS at various sizes
- Source: `creation-views.microbench.mjs`

**Array Manipulation** — ndarx-only view/copy throughput:
- transpose view, reshape, sliceAxis, copy, flatten
- Source: `creation-views.microbench.mjs`

**Indexing** — ndarx-only indexing throughput:
- getItem string slicing, booleanMask, take
- Source: `indexing.bench.ts`

#### 3. Update `docs/performance-reports.md` — DONE

Strip it down to a **benchmarking infrastructure guide** only — keep:
- "How to Run Benchmarks Locally" section
- Regression guard docs
- Wasm slowdown reporting docs
- Performance Initiatives & Improvements history

Remove (moved into compat matrix):
- Cross-library comparison tables
- Full rerun measurements
- Throughput targets
- Memory usage table

Rename to `docs/benchmarking-guide.md` and update any references.

#### 4. Update header / footer of generated file — DONE

- Title: `# NumPy Compatibility & Performance Matrix`
- Auto-gen header references the script
- Add a "Benchmark Environment" section near the top with the test env details
- Add note at bottom: "For benchmark infrastructure (running locally, regression guard, CI), see `docs/benchmarking-guide.md`."

### Files Modified

1. **`scripts/generate-compat-matrix.mjs`** — Add `BENCH_DATA`, modify `generateMarkdown()` and `generateJSON()`
2. **`docs/performance-reports.md`** — Rename to `docs/benchmarking-guide.md`, strip benchmark data tables (keep infrastructure docs only)
3. **`docs/compatibility-matrix.md`** — Regenerated by running the script (not manually edited)

### Verification

1. Run `node scripts/generate-compat-matrix.mjs` — should succeed and produce the merged file
2. Verify `docs/compatibility-matrix.md` has interleaved compat + benchmark tables
3. Verify `docs/compatibility-matrix.json` includes benchmark data
4. Verify `docs/benchmarking-guide.md` has only infrastructure content
5. Spot-check that benchmark numbers match the original `performance-reports.md` values
