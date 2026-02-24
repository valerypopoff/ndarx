# ndarx Comprehensive Improvement Plan (Reassessed, 2026-02-24)

## 0) Reassessment summary

This version replaces the earlier draft with a plan that is:

- realistic against the **current codebase**,
- concrete at the **file/function level**,
- explicit about **non-regression guardrails** for areas already strong.

Key correction from prior draft: some proposed work (index parse cache, basic string-index fast paths, unified binary ufunc dispatch, sort native routing) already exists and should be extended, not re-implemented.

---

## 1) Current-state grounding (what already exists)

The plan below is based on current implementation locations:

1. Indexing parser/cache and expansion:
   - `crates/core/src/indexing.rs` (`parse_and_expand_cached`, `parse_index_str`).
2. String indexing and fast-path entrypoint:
   - `crates/core/src/ndarray.rs` (`get_item_str`, `get_item_last_axis_index_fast`, `slice_axis`).
3. Strided copy/flatten path:
   - `crates/core/src/ndarray.rs` (`flatten`, `to_c_contiguous_copy`, `copy_strided_to_c_contiguous`).
   - `js/ndarray-lite.ts` (`copyStridedToContiguous`, `flatten`, `sliceAxis`).
4. Astype conversion:
   - `crates/core/src/ndarray.rs` (`astype`, existing dtype-pair fast conversions).
   - `js/api.ts` (`astype` wrapper).
5. Binary ufunc dispatch:
   - `js/ufunc.ts` (`makeBinaryUfunc`, pooled paths, unified dispatch call).
   - `src/lib.rs` (`binaryUfunc`, `addInto`/`multiplyInto` etc.).
   - `crates/core/src/ufunc.rs` (`binary_ufunc`, `binary_ufunc_into` fast paths).
6. Sort path:
   - `js/api.ts` (`sort` always routes to native sort).
   - `crates/core/src/sort.rs` (`sort_flat`, `sort_axis` fast paths).
7. Matmul/linalg backend routing:
   - `crates/core/src/blas.rs` (`configured_matmul_backend`, `dgemm_auto`).
   - `crates/core/src/linalg.rs` (`configured_decomposition_backend`, solve/det paths).
8. Bench/matrix harness:
   - `scripts/generate-compat-matrix.mjs` (tracked hotspot rows are already wired).

---

## 2) Where ndarx still loses most (focus order)

From `docs/compatibility-matrix.md`, biggest practical losses to prioritize:

1. **Indexing + strided materialization**:
   - `getItem("::2")`, `getItem("10:50,20:80")`, `getItem("...,0")`, `sliceAxis [::2]`, `flatten(transposed)`.
2. **astype conversion throughput** (`astype int32 10K`).
3. **alloc-output ufuncs** (`add` / `multiply` at 100K), while preserving prealloc parity.
4. **sort throughput** (100K / 1M).
5. **matmul** (secondary, smaller relative gap than indexing).

FFT is no longer primary optimization scope; it is a guardrail-only area in this cycle.

---

## 3) Program constraints (to avoid breaking good parts)

Hard constraints for every phase:

1. Do not degrade compatibility coverage (`453/467`) or intentional deviation contract.
2. Do not regress these already-strong rows by >5%:
   - FFT (`fft`/`rfft` 256/1024/4096),
   - prealloc ufunc path (`add(...,{out})`),
   - major reduction rows (`sum`/`min`/`max` 100K/1M).
3. Preserve semantics:
   - saturating cast behavior,
   - view/writeability rules,
   - broadcast and dtype-promotion behavior,
   - `opts.out` precedence over `pooled` in ufunc options.
4. Keep one-shot benchmark execution and CI-safe test commands.

---

## 4) Concrete phased plan (file-by-file)

## Phase 0 — Baseline lock + instrumentation

### Files

- `scripts/generate-compat-matrix.mjs`
- `benchmarks/regression.mjs`
- `benchmarks/indexing.bench.ts`

### Actions

1. Add a phase scorecard block (JSON + markdown summary) including required hotspot rows. ✅ DONE
2. Ensure each target row has baseline + candidate + delta in one artifact. ✅ DONE
3. Add explicit guard rows (FFT + prealloc add + sum/reshape/indexing stability). ✅ DONE

### Exit

- Reproducible baseline artifact and guard output committed before code tuning starts. ✅ DONE

---

## Phase 1 — Indexing overhead reduction (extend existing fast paths)

### Files

- `crates/core/src/ndarray.rs`
- `crates/core/src/indexing.rs`
- `js/ndarray-lite.ts`
- `tests/spec/indexing.test.ts`
- `tests/spec/advanced-indexing.test.ts`

### Actions

1. In `get_item_str` (`ndarray.rs`), add specialized direct handling for benchmark-heavy forms: ✅ DONE
   - single-axis positive-step slices like `"::2"`,
   - fixed two-slice 2-D forms like `"a:b,c:d"`.
2. Keep cache in `indexing.rs`, but reduce expansion/allocation overhead for repeated simple forms (without changing API semantics). ✅ DONE
3. In `js/ndarray-lite.ts`, align `_tryParseSliceStr` + `_applySliceSpecs` behavior and avoid unnecessary native fallback for pure basic slicing. ✅ DONE
4. Add edge-case coverage for negative indices/steps and ellipsis parity. ✅ DONE

### Feasible target

- `getItem("::2")`: +20-35%
- `getItem("...,0")`: +10-20%
- `getItem("10:50,20:80")`: +10-20%

---

## Phase 2 — Strided copy and flatten materialization tuning

### Files

- `crates/core/src/ndarray.rs`
- `js/ndarray-lite.ts`
- `tests/spec/slicing-astype.test.ts`

### Actions

1. Optimize Rust `copy_strided_to_c_contiguous` callers and add stride-pattern-specialized loops for common 2-D transposed and step-slice cases. ✅ DONE
2. Keep `flatten()` semantics unchanged (always copy), but reduce internal copy overhead in non-contiguous paths. ✅ DONE
3. In `js/ndarray-lite.ts`, improve `copyStridedToContiguous` for 2-D/3-D hot stride signatures and keep generic fallback intact. ✅ DONE
4. Verify view-only operations remain metadata-only (no hidden copies). ✅ DONE

### Feasible target

- `flatten(transposed)`: +30-60%
- `sliceAxis [::2]`: +15-30%
- reshape guard row: >= -2%

---

## Phase 3 — Astype conversion pipeline improvement

### Files

- `crates/core/src/ndarray.rs`
- `crates/core/src/codec.rs` (only if helper extraction needed)
- `tests/spec/slicing-astype.test.ts`

### Actions

1. Extend existing contiguous dtype-pair fast conversion table with currently hot benchmark pairs first. ✅ DONE
2. Reduce per-element branching in fallback conversion loop by hoisting invariant checks. ✅ DONE
3. Keep saturating conversion semantics unchanged and explicitly regression-test edge values. ✅ DONE
4. Avoid JS-side astype “fast path” for non-float64 conversions; keep optimization in Rust core. ✅ DONE

### Feasible target

- `astype int32 (10K)`: +25-45%

---

## Phase 4 — Alloc-output ufunc throughput (without touching strong prealloc path)

### Files

- `crates/core/src/ufunc.rs`
- `src/lib.rs`
- `js/ufunc.ts`
- `tests/spec/ufuncs.test.ts`

### Actions

1. Keep existing `binaryUfunc` unified dispatch path in place; reduce alloc-output construction overhead on native result path. ✅ DONE
2. Optimize contiguous alloc-output branch in `binary_ufunc` for add/multiply where shape/dtype are straightforward. ✅ DONE
3. Preserve `binary_ufunc_into` prealloc behavior as protected path; no algorithmic changes unless parity tests remain green. ✅ DONE
4. In JS wrapper, avoid reintroducing previously-failed tiny-array JS multiply fast path defaults. ✅ DONE

### Feasible target

- `add` alloc 100K: +15-30%
- `multiply` alloc 100K: +15-30%
- `add(...,{out})`: within +/-5% guard window

---

## Phase 5 — Sort stabilization and throughput tuning

### Files

- `crates/core/src/sort.rs`
- `js/api.ts`
- `tests/spec/sorting-searching.test.ts` (or create if missing)

### Actions

1. Keep JS routing in `api.ts` pinned to native sort (already correct). ✅ DONE
2. In Rust `sort_axis`, reduce temporary `Vec` churn (`line`) and improve contiguous line extraction/write-back loops. ✅ DONE
3. Keep NaN ordering behavior stable (`total_cmp` semantics). ✅ DONE
4. Add benchmark/test coverage for 1K/100K/1M and axis variants. ✅ DONE

### Feasible target

- `sort` 100K: +15-25%
- `sort` 1M: +10-20%

---

## Phase 6 — Matmul secondary pass (backend-safe)

### Files

- `crates/core/src/blas.rs`
- `crates/core/src/linalg.rs`
- `crates/core/src/tuning.rs`
- `tests/spec/linalg.test.ts`

### Actions

1. Profile packing/conversion overhead around `to_f64_flat` and dgemm input preparation. ✅ DONE
2. Add/expand no-copy fast lane when inputs are already contiguous float64 and layout-compatible. ✅ DONE
3. Tune `PARALLEL_DGEMM_MIN_FLOPS` only with guard validation; avoid broad backend changes. ✅ DONE
4. Keep decomposition backend behavior unchanged unless explicitly measured. ✅ DONE

### Feasible target

- matmul 64x64: +8-15%
- matmul 256x256: +5-12%
- matmul 512x512: +3-8%

---

## Phase 7 — Safety rails and CI hardening

### Files

- `scripts/bench-regression-warn.mjs`
- `.github/workflows/ci.yml`
- `changes.md`

### Actions

1. Emit phase scorecard + guard summary artifacts in CI. ✅ DONE
2. Track and fail on >5% regressions in protected rows. ✅ DONE
3. Record each completed phase in `changes.md` with before/after measured values. ✅ DONE

---

## 5) End-state goals (revised to realistic + high impact)

Target values for this cycle (aggressive but plausible from current baseline):

1. Indexing/view:
   - `getItem("::2")`: `469k -> 620k+`
   - `getItem("...,0")`: `844k -> 1.0M+`
   - `getItem("10:50,20:80")`: `687k -> 820k+`
   - `flatten(transposed)`: `15.1k -> 22k+`
2. Conversion:
   - `astype int32 (10K)`: `33.9k -> 46k+`
3. Ufunc alloc path:
   - `add` alloc 100K: `4.88k -> 5.9k+`
   - `multiply` alloc 100K: `4.92k -> 5.9k+`
4. Sort:
   - 100K: `334 -> 400+`
   - 1M: `31 -> 36+`
5. Linalg:
   - matmul 64x64: `30.5k -> 33k+`
   - matmul 256x256: `985 -> 1,050+`
   - matmul 512x512: `141 -> 148+`

---

## 6) Validation protocol per phase

1. Correctness:
   - `npm run test:ci`
   - `npm run test:gold`
   - `npm run test:crossval`
2. Performance:
   - targeted benches first,
   - then compatibility-matrix regeneration,
   - then regression guard.
3. Release gates:
   - no protected-row regression >5%,
   - phase target rows meet minimum improvement,
   - no compatibility count drop.

---

## 7) Immediate execution order

1. Phase 0 (baseline lock).
2. Phase 1 + 2 (largest losses, lowest architectural risk).
3. Phase 3 + 4 (astype and alloc-output ufunc).
4. Phase 5 (sort stabilization).
5. Phase 6 (matmul secondary pass).
6. Phase 7 (continuous guardrail hardening).
