# ndarx NumPy Compatibility Improvements Plan

## Why this plan

`docs/compatibility-matrix.md` shows:

- **467 tracked** APIs
- **55 unsupported (not intentionally omitted)**
- **13 intentionally omitted** (JS/runtime design constraints)

This plan focuses on reducing the **55 actionable unsupported features** while preserving ndarx design choices.

---

## 1) Deep gap analysis (what to fix first)

### A. High-impact, low-risk gaps (many users blocked, easy implementation)

These are mostly convenience APIs that can be built from existing primitives:

- **Array manipulation**: `np.append`, `np.delete`, `np.insert`, `np.resize`, `np.trim_zeros`, `np.pad`
- **Broadcasting helpers**: `np.broadcast_shapes`, basic `np.broadcast`
- **Indexing helpers**: `np.choose`, `np.place`, `np.put`, `np.putmask`, `np.fill_diagonal`, `np.mask_indices`
- **Concatenation helpers**: `np.dsplit`, `np.unstack`

**Reason to prioritize:** broad NumPy parity gains with minimal core-kernel work.

### B. “Already implemented but not exposed” opportunities (fastest parity wins)

`js/p2.ts` already contains:

- `outer(...)`
- `kron(...)`
- `cross(...)`
- `tensordot(...)`

Yet matrix marks these unsupported. This likely means **public export / docs / test integration gap**, not missing algorithms.

**Reason to prioritize:** can convert 4 unsupported APIs to implemented quickly and safely.

### C. Ufunc long-tail gaps (medium effort, high parity value)

Unsupported ufunc/scalar helpers include:

- Arithmetic/log: `positive`, `reciprocal`, `exp2`, `logaddexp`, `logaddexp2`
- Hyperbolic inverse: `arcsinh/asinh`, `arccosh/acosh`, `arctanh/atanh`
- Floating-point utils: `copysign`, `frexp`, `ldexp`, `nextafter`, `spacing`
- Integer arithmetic: `gcd`, `lcm`, `floor_divide`, `float_power`, `modf`, `divmod`
- Rounding family: `rint`, `fix`, `trunc`
- Complex accessors: `real`, `imag`, `conj/conjugate`

**Reason to prioritize:** closes many paper-cut gaps and improves scientific workload portability.

### D. Iteration protocol APIs (architectural work)

- `nditer`, `ndenumerate`, `ndindex`, `nested_iters`, `flatiter`, `iterable`

**Reason to defer slightly:** these require API design for iterator objects/protocols in JS, not just pure math helpers.

### E. Runtime/introspection misc

- `i0`, `sinc`, `setbufsize`, `getbufsize`, `show_runtime`

**Reason to prioritize later:** niche but straightforward; good for completeness milestone.

---

## 2) Concrete improvement roadmap

## Phase 0 — Consistency fixes (very high ROI) (DONE)

Status: **DONE**

1. [x] **Expose already-present linear algebra helpers**
   - [x] Exported `outer`, `tensordot`, `kron`, `cross` from public API (`js/index.ts`).
   - [x] Added tests for top-level signatures and NumPy-equivalent behavior.
   - [x] Updated matrix generator entries from unsupported to implemented.

2. [x] **Add compatibility drift check in CI**
   - [x] Added `scripts/check-compat-drift.mjs` to detect exported+tested APIs still marked unsupported.
   - [x] Added `npm run compat:drift` and CI step in `.github/workflows/ci.yml`.

**Result:** unsupported actionable entries dropped by 4 (59 → 55) with no kernel-level changes.

## Phase 1 — Array/indexing convenience layer (DONE)

Status: **DONE**

Implement wrappers mostly composed from existing operations (`take`, `compress`, `concatenate`, slicing, mask ops):

1. [x] `append(a, values, axis?)`
2. [x] `delete(a, obj, axis?)`
3. [x] `insert(a, obj, values, axis?)`
4. [x] `resize(a, newShape)` (NumPy repeat semantics)
5. [x] `trim_zeros(filt, trim?)`
6. [x] `pad(a, pad_width, mode='constant', kwargs?)` (`constant`, `edge`, `reflect`)
7. [x] `choose(a, choices, mode?)`
8. [x] `place(arr, mask, vals)`
9. [x] `put(arr, ind, v, mode?)`
10. [x] `putmask(arr, mask, values)`
11. [x] `fill_diagonal(a, val, wrap?)`
12. [x] `mask_indices(n, mask_func, k?)`
13. [x] `dsplit(a, indices_or_sections)`
14. [x] `unstack(a, axis=0)`

**Result:** compatibility matrix moved all 14 APIs to implemented, reducing unsupported actionable entries from 55 to 41.

**Testing strategy:**
- Add NumPy fixture parity tests with edge cases (negative axis, broadcasting values, empty arrays, scalar shortcuts).
- Focus on shape/dtype/error parity first, micro-optimizations later.

## Phase 2 — Broadcasting and flat iteration foundations (DONE)

Status: **DONE**

1. [x] `broadcast_shapes(...shapes)` as pure shape utility.
2. [x] Lightweight `broadcast(...arrays)` object exposing shape and iter behavior enough for parity tests.
3. [x] `ndarray.flat` and `flatiter` as JS iterator-compatible views.
4. [x] `iterable(x)` helper.

**Result:** compatibility matrix moves `np.broadcast_shapes`, `np.broadcast`, `ndarray.flat`, `np.flatiter`, and `np.iterable` to implemented, reducing unsupported actionable entries from 41 to 36.

**Design note:** begin with read-only iterators, then mutate/writeback semantics if needed.

## Phase 3 — Ufunc long tail (DONE)

Status: **DONE**

### Fast math wrappers (low complexity)
- [x] `positive`, `reciprocal`, `exp2`
- [x] `arcsinh` / `asinh`, `arccosh` / `acosh`, `arctanh` / `atanh`
- [x] `copysign`
- [x] `trunc`, `fix`, `rint`
- [x] `sinc`

### Medium complexity numeric kernels
- [x] `logaddexp`, `logaddexp2` (numerically stable forms)
- [x] `frexp`, `ldexp`, `nextafter`, `spacing`
- [x] `gcd`, `lcm`, `floor_divide`, `float_power`, `modf`, `divmod`
- [x] `real`, `imag`, `conj/conjugate`

**Result:** compatibility matrix moved these Phase 3 APIs to implemented, reducing unsupported actionable entries from 36 to 10.

**Coverage:** added focused parity tests in `tests/spec/ufuncs-phase3.test.ts` for all newly implemented Phase 3 functions.

**Implementation approach:**
- Reuse unary/binary ufunc scaffolding where possible.
- For tricky functions, implement scalar reference first + vectorized map.
- Confirm dtype behavior explicitly (especially integer/float promotion and bool edge cases).

## Phase 4 — Iterator protocol completeness (DONE)

Status: **DONE**

1. [x] `ndindex(shape)` generator
2. [x] `ndenumerate(a)` generator of `[indexTuple, value]`
3. [x] `nditer([...arrays], opts?)` minimal options first (`order`, read-only)
4. [x] `nested_iters` compatibility shim built on above

**Result:** compatibility matrix now marks `np.nditer`, `np.ndenumerate`, `np.ndindex`, and `np.nested_iters` as implemented.

**Coverage:** added focused iterator-parity tests in `tests/spec/p2-completeness.test.ts` covering C/F iteration order, broadcasting tuples, scalar/empty shape behavior, read-only constraints, and nested iterator shim behavior.

**Risk management outcome:** exposed a minimal stable read-only contract first (`order: 'C' | 'F'`, readonly-only) and intentionally deferred advanced NumPy `nditer` flags.

## Phase 5 — Misc runtime/introspection (DONE)

Status: **DONE**

1. [x] `i0` helper
2. [x] `setbufsize` / `getbufsize` as JS-level tunables (advisory)
3. [x] `show_runtime` reporting backend tier/flavor/runtime build info

**Result:** compatibility matrix now marks `np.i0`, `np.setbufsize`, `np.getbufsize`, and `np.show_runtime` as implemented, reducing unsupported actionable entries from 6 to 2.

**Coverage:** added focused Phase 5 tests in `tests/spec/phase-h-j-parity.test.ts` for:
- numeric/value parity and edge behavior (`i0` evenness, NaN/Infinity handling)
- buffer-size tunable state transitions and input validation (`setbufsize`/`getbufsize`)
- runtime-report contract consistency with loader tier/flavor and Node runtime metadata (`show_runtime`)

---

## 3) Prioritization matrix (impact vs effort) (DONE)

Status: **DONE**

All P0-P3 items below are implemented, exported in `js/index.ts`, reflected as implemented in `docs/compatibility-matrix.md`, and covered by spec tests.

### P0 (Do first)

- [x] Export + test `outer/tensordot/kron/cross`
- [x] Implement `broadcast_shapes`
- [x] Add `append/delete/insert/resize`
- [x] Add `dsplit/unstack`

### P1

- [x] `pad` (core modes)
- [x] `choose/place/put/putmask/fill_diagonal`
- [x] `trim_zeros`
- [x] `real/imag/conj`

### P2

- [x] Ufunc long tail: `logaddexp*`, `frexp/ldexp/nextafter/spacing`, `gcd/lcm/floor_divide/divmod/modf`
- [x] Iteration helpers: `ndindex`, `ndenumerate`, `iterable`

### P3

- [x] Full `nditer`/`nested_iters`
- [x] `i0`, buffer-size helpers, `show_runtime`

---

## 4) Engineering improvements to accelerate unsupported feature delivery

1. **Create a “compat adapters” module**
   - Place thin wrappers in one area (e.g., `js/compat-adapters.ts`) to avoid polluting low-level kernels.

2. **Standardize option parsing utilities**
   - Shared normalization for `axis`, negative indices, `mode` enums, and shape args.
   - Reduces bugs across append/delete/insert/pad/put-family APIs.

3. **Parity test harness template**
   - For each new API: `basic`, `edge`, `error`, `dtype`, `broadcast` fixture sets.
   - Keep tests table-driven to add unsupported features quickly.

4. **Status-lifecycle policy in generator**
   - Move feature states through: `unsupported -> partial -> implemented` with explicit criteria.
   - Require test links before status promotion.

5. **Expose intentional omissions separately in docs**
   - Keep unsupported actionable list clean so contributors target feasible work only.

---

## 5) Proposed milestone targets

- **Milestone A (1-2 releases):** close easy parity gaps and export-ready linalg features.
- **Milestone B (next 1-2 releases):** finish array/indexing convenience + pad core modes.
- **Milestone C:** complete ufunc long tail and lightweight iteration helpers.
- **Milestone D:** advanced iterator/runtime polish.

---

## 6) Out of scope (intentional omissions)

Keep excluded unless project direction changes:

- Matrix-class semantics (`asmatrix` family)
- Non-JS-native dtype families (`object_`, `void_`, structured/flexible dtypes, etc.)
- C-runtime-specific NumPy helpers (`get_include`, `show_config`)
- Full masked-array subsystem (`np.ma`)

---

## Bottom line

The fastest path to major compatibility gains is:

1. **Flip hidden existing implementations to public/support status** (`outer/tensordot/kron/cross`).
2. **Add array/indexing convenience APIs as wrappers over existing primitives.**
3. **Systematically clear ufunc long-tail gaps with shared kernel scaffolding and parity tests.**

This sequence should remove a large fraction of the 59 unsupported entries without destabilizing core ndarx internals.

