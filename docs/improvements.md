# ndarx Improvements Plan (Compatibility-Matrix Driven)

Date: February 13, 2026

## Goal
Reach practical **full NumPy surface parity** against the tracked compatibility matrix by converting all remaining `unsupported` and `partial` entries into implemented and tested behavior.

Current matrix status (`docs/compatibility-matrix.md`):
- 221 tracked APIs
- 169 implemented
- 8 partial
- 44 unsupported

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

### Remaining unsupported items (44 APIs)

1. Dtype ecosystem parity
   - aliases/families: `intp/uintp`, `longdouble`, flexible/object/string, datetime/timedelta
   - structured/subarray/endianness-aware descriptors
   - dtype routines: `can_cast`, `promote_types`, `result_type`, `finfo`, `iinfo`

2. Reductions gaps
   - `average` (axis support), `bincount`, `digitize`, `histogram2d`, `histogramdd`
   - Axis/keepdims support for `any/all`, `countNonzero`, `ptp`, `nanargmin/nanargmax`

3. Sorting: `sort_complex`

4. Linalg: `linalg.diagonal` (use `diag()` as workaround)

5. Random: Generator/default_rng model

6. FFT long tail: `fftn`, `ifftn`, `rfftn`, `irfftn`, `fftfreq`

7. I/O long tail: `savez*`, `loadtxt/savetxt`, `genfromtxt`, `memmap`

8. Domain-specific modules (not expected for core parity)
   - `np.char.*` string routines
   - `datetime_as_string`, `busday_*`
   - Polynomial legacy + `numpy.polynomial.*`
   - Window functions, masked arrays
   - `np.emath.*`, `np.errstate`/`seterr`/`geterr`
   - `packbits/unpackbits`, `info/source/lookfor`
   - `np.testing.*` assertions
   - NumPy exceptions hierarchy
   - Array API standard namespace

## Execution Plan (Remaining Only)

### Phase H (P0): Reduction axis options + dtype utilities

- Extend `any/all/countNonzero/ptp/nanargmin/nanargmax` with axis/keepdims
- Implement `bincount`, `digitize`, `histogram2d/dd`
- Implement `finfo`, `iinfo`, `can_cast`, `promote_types`, `result_type`

### Phase I (P1): FFT/I-O/Random long tail

- FFT: `fftn` family, `fftfreq`
- I/O: `savez*`, text I/O helpers
- Random: Generator/default_rng adapter

### Phase J (P2): Domain-specific modules + tooling

- String, datetime, polynomial, window, masked-array modules
- Testing helpers, exceptions namespace, Array API standard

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
