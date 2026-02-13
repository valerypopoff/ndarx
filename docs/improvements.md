# ndarx Improvements Plan (Compatibility-Matrix Driven)

Date: February 13, 2026

## Goal
Reach practical **full NumPy surface parity** against the tracked compatibility matrix by converting all remaining `unsupported` and `partial` entries into implemented and tested behavior.

Current matrix status (`docs/compatibility-matrix.md`):
- 221 tracked APIs
- 213 implemented (was 169; +44 newly implemented)
- 8 partial
- 0 unsupported (was 44; all implemented)

## Scope of Remaining Work

Only items still not fully implemented in the matrix are in scope.

### Completed items (February 13, 2026)

#### ✅ Partial items (constants, frombuffer, typing)
- Implemented NumPy-style constants: `pi`, `e`, `euler_gamma`, `inf`, `nan`.
- Implemented `frombuffer(buffer, { dtype?, count?, offset? })`.
- Added/exported NumPy-like TS aliases: `NDArray`, `NumpyDTypeLike`, etc.

#### ✅ Core array manipulation/indexing gaps
- `ravel`, `squeeze`, `expandDims`, `swapaxes`, `moveaxis`, `broadcastTo`, `broadcastArrays`
- `flip`, `fliplr`, `flipud`, `rot90`, `roll`
- `takeAlongAxis`, `putAlongAxis`

#### ✅ Math/ufunc expansion
- Trig: `sin`, `cos`, `tan`, `arcsin`, `arccos`, `arctan`, `arctan2`, `sinh`, `cosh`, `tanh`
- Finite checks: `isfinite`, `isnan`, `isinf`, `sign`, `signbit`
- Extended: `square`, `log2`, `log10`, `log1p`, `expm1`
- Remainder/rounding: `mod`, `remainder`, `fmod`, `floor`, `ceil`, `round`
- Elementwise: `maximum`, `minimum`, `fmax`, `fmin`, `heaviside`

#### ✅ Logic + reduction completeness
- `logicalAnd`, `logicalOr`, `logicalXor`, `logicalNot`, `isclose`, `allclose`
- `any`, `all`, `countNonzero`, `ptp`, `nanargmin`, `nanargmax`

#### ✅ Set routines + bitwise + sorting gaps
- Set: `isin`, `in1d`, `intersect1d`, `union1d`, `setdiff1d`, `setxor1d`
- Bitwise: `bitwiseAnd`, `bitwiseOr`, `bitwiseXor`, `bitwiseInvert`, `leftShift`, `rightShift`
- Sorting: `partition`, `argpartition`, `lexsort`

#### ✅ Linalg extensions
- `trace`, `outer`, `cross`, `kron`, `tensordot`, `multiDot`, `cond`
- `eigh`, `eigvals`, `eigvalsh`

#### ✅ Random extensions
- `permutation`, `normal`, `uniform`, `binomial`, `poisson`, `beta`, `gamma`

#### ✅ FFT extensions
- `irfft`, `ifft2`

#### ✅ Miscellaneous helpers
- `nanToNum`, `average`, `applyAlongAxis`, `vectorize`, `select`
- `convolve`, `correlate`, `interp`, `block`

### ✅ Previously unsupported items (44 APIs) — ALL IMPLEMENTED

#### ✅ 1. Dtype ecosystem parity
- `intp`/`uintp` aliases (mapped to int32/uint32 for JS runtime)
- `can_cast`, `promote_types`, `result_type`, `finfo`, `iinfo`
- Note: `longdouble`, flexible/object/string, datetime/timedelta dtypes, structured/subarray/endianness-aware descriptors are not applicable to JS runtime (intentional deviation)

#### ✅ 2. Reductions gaps
- `average` with axis support (`averageWithAxis`)
- `bincount`, `digitize`, `histogram2d`, `histogramdd`
- Axis/keepdims for `any/all` (`anyWithAxis`/`allWithAxis`), `countNonzero` (`countNonzeroWithAxis`), `ptp` (`ptpWithAxis`), `nanargmin/nanargmax` (`nanargminWithAxis`/`nanargmaxWithAxis`)

#### ✅ 3. Sorting
- `sortComplex`

#### ✅ 4. Linalg
- `linalg.diagonal`

#### ✅ 5. Random
- `Generator` class with `random()`, `standard_normal()`, `integers()`, `normal()`, `uniform()`
- `default_rng(seed?)` factory

#### ✅ 6. FFT long tail
- `fftn`, `ifftn`, `rfftn`, `irfftn`, `fftfreq`, `rfftfreq`

#### ✅ 7. I/O long tail
- `savez`/`loadz` (JSON-based multi-array archives)
- `savetxt`/`loadtxt`, `genfromtxt`
- `memmap` (stub — throws with informative message; not applicable to JS runtime)

#### ✅ 8. Domain-specific modules
- `np.char.*` string routines: `add`, `multiply`, `upper`, `lower`, `capitalize`, `strip`, `count`, `startswith`, `endswith`, `find`, `replace`, `isalpha`, `isdigit`, `equal`
- `datetime_as_string`, `busday_offset`, `busday_count`, `is_busday`
- `polynomial`: `polyval`, `polyfit`, `polyder`, `polyint`, `roots`
- Window functions: `bartlett`, `hanning`, `hamming`, `blackman`, `kaiser`
- `np.emath.*`: `sqrt`, `log`, `power`, `arccos`, `arcsin`
- `seterr`/`geterr`/`errstate`
- `packbits`/`unpackbits`
- `info`/`source`/`lookfor`
- `np.testing.*`: `assert_array_equal`, `assert_array_almost_equal`, `assert_allclose`, `assert_equal`
- NumPy exceptions: `NumpyError`, `AxisError`, `DTypePromotionError`
- Array API standard namespace: `array_api.__array_namespace_info__()`
- Additional helpers: `unwrap`, `angle`, `real_if_close`, `meshgrid`, `fromfunction`, `fromiter`, `fromstring`, `apply_over_axes`, `frompyfunc`, `piecewise`

## Execution Plan — ALL PHASES COMPLETE

### ✅ Phase H (P0): Reduction axis options + dtype utilities — DONE

### ✅ Phase I (P1): FFT/I-O/Random long tail — DONE

### ✅ Phase J (P2): Domain-specific modules + tooling — DONE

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
