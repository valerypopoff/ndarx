# ndarx Improvements Plan (Compatibility-Matrix Driven)

Date: February 13, 2026

## Goal
Reach practical **full NumPy surface parity** against the tracked compatibility matrix by converting all remaining `unsupported` and `partial` entries into implemented and tested behavior.

Current matrix status (`docs/compatibility-matrix.md`):
- 221 tracked APIs
- 115 implemented
- 3 partial
- 103 unsupported

## Scope of Remaining Work

Only items still not fully implemented in the matrix are in scope.

### Partial items to complete first

1. Constants namespace parity
   - `np.inf / np.nan` currently only via JS constants; expose NumPy-style constants surface.
2. `frombuffer` parity
   - Align signature/semantics with NumPy (`dtype`, count/offset-like behavior, view/copy expectations as feasible in JS).
3. `numpy.typing` parity layer
   - Expand TS types toward NumPy-compatible typing contracts (or publish explicit compatibility subset).

### Unsupported items (grouped by matrix category)

1. Core array manipulation/indexing gaps
   - `ravel`, `squeeze`, `expand_dims`, `swapaxes`, `moveaxis`, `broadcast_to`, `broadcast_arrays`, `flip*`, `rot90`, `roll`
   - `take_along_axis`, `put_along_axis`

2. Math/ufunc expansion
   - Trig/inverse/hyperbolic families, finite/NaN checks, sign/signbit
   - `square`, extended log/exp family (`log2`, `log10`, `log1p`, `expm1`)
   - remainder/mod families, `fmax/fmin`, `heaviside`, rounding family

3. Reductions/statistics/counting
   - `any/all`, `count_nonzero`, `ptp`, `nanargmin/nanargmax`
   - `average`, `bincount`, `digitize`, `histogram2d`, `histogramdd`

4. Sorting/searching/set logic/bitwise
   - `partition/argpartition`, `lexsort`, `sort_complex`
   - set routines (`isin`, `intersect1d`, `union1d`, `setdiff1d`, `setxor1d`)
   - logical routines (`logical_*`, `allclose`, `isclose`)
   - bitwise routines and shifts

5. Dtype ecosystem parity
   - aliases and families (`intp/uintp`, `longdouble`, flexible/object/string, datetime/timedelta)
   - structured/subarray/endianness-aware descriptors
   - dtype utility routines (`can_cast`, `promote_types`, `result_type`, `finfo`, `iinfo`)

6. Linalg + random + FFT + I/O completeness
   - linalg: `eigh`, `eigvalsh`, `eigvals`, `multi_dot`, `cond`, `trace`, `diagonal`, `outer`, `cross`, `tensordot`, `kron`
   - random: `permutation`, Generator/default_rng model, distribution family (`uniform`, `binomial`, `poisson`, `beta`, `gamma`, `normal` alias parity)
   - FFT: `irfft`, `ifft2`, `fftn` family and frequency helpers
   - I/O: `savez`, `savez_compressed`, `loadtxt`, `savetxt`, `genfromtxt`, `memmap`

7. Extended NumPy namespaces/modules
   - `np.char.*` string functionality
   - datetime business-day helpers (`busday_*`, formatting helpers)
   - polynomial legacy + `numpy.polynomial.*`
   - window functions, masked arrays
   - `np.emath.*`, functional programming helpers, miscellaneous helpers
   - NumPy exception hierarchy compatibility
   - Array API standard namespace support (`__array_namespace__`)
   - NumPy testing helper surface (`np.testing.*`)

## Execution Plan (Remaining Only)

### Phase E (P0): High-usage numerical parity

Focus: highest practical impact first.

- Array manipulation essentials: `ravel`, `squeeze`, `expand_dims`, `swapaxes`, `moveaxis`, `broadcast_to`
- Core logic/reductions: `any`, `all`, `count_nonzero`, `isfinite`, `isnan`, `isinf`
- Ufunc essentials: trig, rounding, remainder/mod, `maximum/minimum` family
- Random essentials: `permutation`, `normal`, `uniform`
- FFT essentials: `irfft`, `ifft2`

Acceptance:
- Crossval fixtures added for all deterministic additions.
- New APIs available on both native and Wasm tiers with parity tests.

### Phase F (P1): dtype + indexing + linalg completeness

- Dtype routine APIs and descriptor support where feasible in JS runtime model
- `take_along_axis`, `put_along_axis`
- Remaining high-value linalg gaps (`eigh`, `eigvalsh`, `eigvals`, `multi_dot`, `cond`, `trace`, `outer`, `cross`, `tensordot`, `kron`)

Acceptance:
- Matrix moves all Phase F items to implemented/partial with explicit notes.
- Compatibility behavior documented per API where semantics intentionally differ.

### Phase G (P2): long-tail NumPy modules + tooling parity

- I/O long tail (`savez*`, text I/O, `memmap` strategy)
- Set/string/datetime/polynomial/window/masked-array modules
- `numpy.typing` compatibility improvements
- `np.testing.*`, exceptions namespace, Array API namespace

Acceptance:
- No unsupported items remain in targeted phase scope.
- Generated matrix and migration docs updated in same PRs.

## Quality Gates (unchanged)

- Every compatibility feature PR must include:
  1. Native + Wasm tests
  2. Cross-validation cases (where deterministic)
  3. Matrix regeneration (`npm run compat:matrix`)
  4. Documentation updates for semantics and deviations

- CI must keep matrix freshness enforcement enabled.

## Definition of Done

ndarx reaches the parity objective when:
- `docs/compatibility-matrix.md` has no `unsupported` entries for the selected NumPy target surface.
- Any unavoidable runtime/model differences are clearly labeled as intentional deviations.
- Native/Wasm parity and cross-validation remain green for all implemented compatibility features.
