# ndarx Documentation

**ndarx** is a NumPy-compatible N-dimensional array library for Node.js, powered by a Rust core via napi-rs. It targets NumPy 2.1+ semantics including NEP 50 type promotion rules.

---

## Table of Contents

1. [Architecture](#architecture)
2. [Data Types (dtype)](#data-types)
3. [NEP 50 Type Promotion](#nep-50-type-promotion)
4. [Array Creation](#array-creation)
5. [Array Properties](#array-properties)
6. [Array Methods](#array-methods)
7. [Indexing & Slicing (JS Utilities)](#indexing--slicing)
8. [Memory Model](#memory-model)
9. [Testing Infrastructure](#testing-infrastructure)
10. [Build & Development](#build--development)

---

## Architecture

### Layers

```
┌───────────────────────────┐
│  JS/TS API  (js/*.ts)     │  Public namespace: import { zeros, arange, ... } from 'ndarx'
├───────────────────────────┤
│  napi-rs bindings (src/)  │  Thin bridge: type conversion, error mapping
├───────────────────────────┤
│  ndarx-core (Rust crate)  │  All computation: ndarray struct, dtype, broadcasting, flags
└───────────────────────────┘
```

- **`crates/core/`** — Pure Rust library (`ndarx-core`). Contains the `NdArray` struct, dtype system, broadcasting logic, indexing utilities, and array flags. No Node.js dependencies.
- **`src/lib.rs`** — napi-rs binding layer. Wraps `ndarx-core` types for JavaScript consumption. Handles `Vec<u32>` ↔ `Vec<usize>` shape conversion, dtype string parsing, and error mapping to JS exceptions.
- **`js/`** — TypeScript entry point and utilities. Re-exports native functions, provides dtype metadata, indexing helpers, and type definitions.

### Key Design Decisions

- **Rust owns all array memory.** JavaScript receives references to Rust-managed `NdArray` objects. No raw buffer is exposed to JS garbage collection.
- **Byte-based strides internally.** The Rust core uses byte strides (matching NumPy's internal convention). The JS API exposes **element-based strides** (bytes ÷ itemsize) for ergonomics.
- **`Arc<Vec<u8>>` shared buffers.** Views share the same underlying buffer via reference counting, enabling zero-copy transpose, reshape, and slicing operations.
- **NumPy 2.1+ semantics only.** Legacy NumPy quirks abandoned in 2.0+ are not replicated.

---

## Data Types

ndarx supports 14 data types, matching NumPy's core dtype system:

| Category  | Types                                | Sizes (bytes)      |
|-----------|--------------------------------------|--------------------|
| Boolean   | `bool`                               | 1                  |
| Signed    | `int8`, `int16`, `int32`, `int64`    | 1, 2, 4, 8        |
| Unsigned  | `uint8`, `uint16`, `uint32`, `uint64`| 1, 2, 4, 8        |
| Float     | `float16`, `float32`, `float64`      | 2, 4, 8           |
| Complex   | `complex64`, `complex128`            | 8, 16             |

### JS-side dtype utilities

```typescript
import { dtypes, isDType, isIntegerLike } from 'ndarx';

isDType('float32');        // true
isDType('string');         // false

dtypes.float64.itemsize;   // 8
dtypes.float64.kind;       // 'float'
dtypes.float64.char;       // 'd'

isIntegerLike(5);          // true  (no fractional part)
isIntegerLike(5.5);        // false
isIntegerLike(NaN);        // false
```

`isIntegerLike` is used for the JS "weak scalar" rule (see NEP 50 section).

### Rust dtype implementation

The `DType` enum in `crates/core/src/dtype.rs` provides:
- `itemsize()` — byte size per element
- `str_code()` / `char_code()` — NumPy-compatible string identifiers
- `from_str_code()` — parse dtype strings (e.g., `"float64"`, `"f8"`, `"float"`)
- `is_bool()`, `is_integer()`, `is_float()`, `is_complex()`, `is_numeric()` — classification
- `promote()` — NEP 50 promotion table
- `promote_scalar_number()` — weak scalar rule for JS numbers

---

## NEP 50 Type Promotion

ndarx implements [NEP 50](https://numpy.org/neps/nep-0050-scalar-promotion.html) dtype-based promotion rules. **No value-based casting** — promotion is determined entirely by the dtype of the operands.

### Promotion table (array + array)

When two arrays interact, the result dtype follows the standard NumPy promotion lattice:

```
bool → int8 → int16 → int32 → int64
                                  ↘
bool → uint8 → uint16 → uint32 → uint64
                                    ↘
                    float16 → float32 → float64
                                          ↘
                              complex64 → complex128
```

Key rules:
- `int32 + float64 → float64`
- `int32 + uint8 → int32`
- `float32 + float64 → float64`
- `bool + anything → anything`

### JS `number` weak scalar rule

JavaScript has no distinct `int` vs `float` scalar types — everything is `number` (float64). ndarx uses a **weak scalar** rule:

1. Check if the JS `number` is "integer-like" (`Number.isFinite(x) && Number.isInteger(x)`).
2. If integer-like → treat as a weak integer scalar (promotes like `int` in NumPy NEP 50).
3. If fractional/NaN/Infinity → treat as a weak float scalar.

**Weak scalar + array → array's dtype wins** (unless the scalar needs a wider type):
- `int_scalar + int32_array → int32` (weak int doesn't widen)
- `float_scalar + int32_array → float64` (float always widens integers)
- `int_scalar + float32_array → float32` (weak int respects float array)

---

## Array Creation

All creation functions return `NdArray` objects.

### `zeros(shape, dtype?)`

Create an array filled with zeros.

```typescript
import { zeros } from 'ndarx';

const a = zeros([3, 4]);            // 3×4 float64 zeros
const b = zeros([5], 'int32');      // 5-element int32 zeros
const c = zeros([]);                // 0-d scalar zero
const d = zeros([0, 4]);            // zero-size array
```

### `ones(shape, dtype?)`

Create an array filled with ones.

```typescript
import { ones } from 'ndarx';

const a = ones([3, 4]);             // 3×4 float64 ones
const b = ones([5], 'int32');       // int32 ones
const c = ones([]);                 // 0-d scalar one
```

### `full(shape, fillValue, dtype?)`

Create an array filled with a given value.

```typescript
import { full } from 'ndarx';

const a = full([3, 4], 7.0);        // 3×4 of 7.0, float64
const b = full([2, 2], 42, 'int32');
const c = full([], 99.5);           // 0-d scalar
```

### `array(data, shape, dtype?)`

Create an array from a flat JS number array with a given shape.

```typescript
import { array } from 'ndarx';

const a = array([1, 2, 3, 4, 5, 6], [2, 3]);          // 2×3 float64
const b = array([10, 20, 30], [3], 'int32');           // 1D int32
const c = array([42], []);                              // 0-d scalar
```

Data values are cast to the target dtype. See [Known Deviations](#known-deviations-from-numpy) for integer overflow behavior.

### `arange(startOrStop, stop?, step?, dtype?)`

Create a 1-D array with evenly spaced values in a half-open interval.

```typescript
import { arange } from 'ndarx';

const a = arange(10);               // [0, 1, 2, ..., 9] float64
const b = arange(2, 7);             // [2, 3, 4, 5, 6]
const c = arange(0, 10, 2);         // [0, 2, 4, 6, 8]
const d = arange(0, 1, 0.25);       // [0, 0.25, 0.5, 0.75]
const e = arange(5, 0, -1);         // [5, 4, 3, 2, 1]
const f = arange(0, 5, 1, 'int32'); // int32 result
```

Follows NumPy's signature: `arange(stop)` or `arange(start, stop, step)`.

Throws if any argument is NaN or Infinity, or if step is zero.

### `linspace(start, stop, num?, dtype?)`

Create a 1-D array with `num` evenly spaced values between `start` and `stop` (inclusive endpoints).

```typescript
import { linspace } from 'ndarx';

const a = linspace(0, 1);           // 50 points (default)
const b = linspace(0, 1, 5);        // [0, 0.25, 0.5, 0.75, 1.0]
const c = linspace(1, -1, 3);       // [1, 0, -1]
```

The endpoint is always exactly `stop` (no floating-point drift).

Throws if `start` or `stop` is NaN or Infinity.

### `empty(shape, dtype?)`

Create an array with unspecified contents. In ndarx, this is zero-filled for safety (unlike NumPy's truly uninitialized memory).

```typescript
import { empty } from 'ndarx';

const a = empty([3, 4], 'float32');
```

### `fromFloat64Array(data, shape)` / `fromInt32Array(data, shape)`

Create arrays directly from JS TypedArrays. Data is **copied** into a Rust-owned buffer.

```typescript
import { fromFloat64Array, fromInt32Array } from 'ndarx';

const a = fromFloat64Array(new Float64Array([1, 2, 3, 4]), [2, 2]);
const b = fromInt32Array(new Int32Array([10, 20, 30]), [3]);
const c = fromFloat64Array(new Float64Array([42]), []);     // 0-d scalar
```

---

## Array Properties

| Property     | Type       | Description                                      |
|-------------|------------|--------------------------------------------------|
| `shape`     | `number[]` | Dimensions of the array                          |
| `strides`   | `number[]` | Element-based strides (not byte strides)         |
| `ndim`      | `number`   | Number of dimensions (`shape.length`)            |
| `size`      | `number`   | Total number of elements                         |
| `nbytes`    | `number`   | Total bytes (`size × dtype.itemsize`)            |
| `dtype`     | `string`   | Data type name (e.g., `'float64'`)               |
| `isView`    | `boolean`  | Whether the array is a view of another           |
| `isCContiguous` | `boolean` | Whether the data is C-contiguous (row-major)  |
| `isFContiguous` | `boolean` | Whether the data is Fortran-contiguous (col-major) |
| `T`         | `NdArray`  | Transposed view (always a view, never copies)    |

### 0-d (scalar) arrays

All operations correctly handle 0-dimensional arrays:

```typescript
const scalar = zeros([]);
scalar.ndim;    // 0
scalar.size;    // 1
scalar.shape;   // []
scalar.strides; // []
scalar.item([]); // 0
```

---

## Array Methods

### `reshape(newShape)`

Returns a view with the given shape (when possible). If the array is not contiguous (neither C nor F), an error is thrown.

```typescript
const a = arange(12);
const b = a.reshape([3, 4]);     // 3×4 view
const c = a.reshape([6, -1]);    // [6, 2] — -1 infers the dimension
const d = zeros([]).reshape([1]); // 0-d to 1-d
const e = zeros([1]).reshape([]); // 1-d to 0-d
```

Rules:
- Total elements must be preserved
- At most one `-1` dimension (inferred)
- Non-contiguous arrays cannot be reshaped (throws; copy the array first with `.copy()`)
- Multiple `-1` or indivisible sizes throw errors
- For zero-size arrays with `-1`: the inferred dimension defaults to `1` (matching NumPy's simple case, e.g., `zeros([0]).reshape([0, -1])` → `[0, 1]`)

### `transpose()` / `.T`

Returns a view with reversed axes. Always a view — never copies data.

```typescript
const a = zeros([3, 4]);
const t = a.T;           // shape [4, 3], view
t.isView;                // true

// Double transpose is identity
a.T.T.shape;             // [3, 4]

// 1D transpose is a no-op
zeros([5]).T.shape;       // [5]

// 3D transpose reverses all axes
zeros([2, 3, 4]).T.shape; // [4, 3, 2]
```

### `copy()`

Returns an independent, owned, C-contiguous copy. The result always has `isView === false`, `isCContiguous === true`, and does not share memory with the source.

```typescript
const a = zeros([3, 4]);
const t = a.T;
const c = t.copy();
c.shape;          // [4, 3]
c.isView;         // false (owns its data)
c.isCContiguous;  // true  (always)
c.sharesMemory(a); // false
```

### `item(indices)`

Extract a single element as a JS `number`. Indices must match the array's `ndim`.

```typescript
const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
a.item([0, 0]);  // 1
a.item([1, 2]);  // 6

const s = zeros([]);
s.item([]);      // 0 (0-d array)
```

Throws for out-of-bounds or wrong number of indices.

**Precision caveats:**
- `item()` returns a JS `number` (float64). For `int64` and `uint64` arrays, values outside the safe integer range (`±2^53`) will lose precision.
- For `complex64`/`complex128` arrays, only the real part is returned.
- For `float16` arrays, values are decoded from half-precision and may have ~3 digits of accuracy.

### `sharesMemory(other)`

Check whether two arrays share the same underlying buffer. Views of the same array return `true`; copies return `false`.

```typescript
const a = zeros([3, 4]);
const t = a.T;           // view
const c = a.copy();      // independent copy

t.sharesMemory(a);       // true  — transpose shares memory
c.sharesMemory(a);       // false — copy has its own buffer
```

### `bufferPtr()`

Returns an opaque integer identifying the underlying buffer. Two arrays that share memory return the same value.

```typescript
const a = zeros([3, 4]);
const t = a.T;
a.bufferPtr() === t.bufferPtr();  // true
```

### `toString()`

Returns a descriptive string.

```typescript
zeros([3, 4]).toString();  // "ndarx.array(shape=(3, 4), dtype=float64)"
```

### `shapeStr()`

Returns a NumPy-style shape string.

```typescript
zeros([3, 4]).shapeStr();  // "(3, 4)"
zeros([5]).shapeStr();     // "(5,)"   — trailing comma for 1-d
zeros([]).shapeStr();      // "()"     — 0-d
```

---

## Indexing & Slicing

JS-side indexing utilities are provided for future native indexing support. These parse NumPy-style index strings into structured objects.

### `parseIndexString(str)`

```typescript
import { parseIndexString, ellipsis } from 'ndarx';

parseIndexString('2');          // [2]
parseIndexString('-1');         // [-1]
parseIndexString('1:3');        // [{ start: 1, stop: 3, step: undefined }]
parseIndexString('::2');        // [{ start: undefined, stop: undefined, step: 2 }]
parseIndexString('::-1');       // reverse slice
parseIndexString('...');        // [ellipsis]
parseIndexString('1:3, :, ::2'); // multi-dim
```

### `s` template tag

```typescript
import { s } from 'ndarx';

const idx = s`1:3, ::2`;       // parsed slice array
const start = 0, stop = 10;
s`${start}:${stop}`;           // interpolation supported
```

### Special symbols

```typescript
import { newaxis, ellipsis } from 'ndarx';
// newaxis — adds a new dimension (Symbol)
// ellipsis — represents ... (Symbol)
```

### Validation

- Step = 0 is rejected
- Non-integer slice components throw
- NaN and Infinity are rejected
- At most 3 colon-separated parts

---

## Memory Model

### Ownership & Views

```
NdArray {
  buffer: Arc<Vec<u8>>,   // Shared, reference-counted
  shape: Vec<usize>,
  strides: Vec<isize>,    // Byte strides (can be negative)
  offset: usize,          // Byte offset into buffer
  dtype: DType,
  flags: ArrayFlags,
}
```

- **Owned arrays** (`owns_data = true`): Created by `zeros`, `ones`, `array`, `arange`, etc. The `Arc` has a single strong reference.
- **Views** (`owns_data = false`): Created by `transpose`, `reshape` (when possible). Share the same `Arc<Vec<u8>>` buffer. Changes to the underlying data (when mutation is supported) would be visible through all views.

### ArrayFlags

```rust
struct ArrayFlags {
    c_contiguous: bool,   // Row-major contiguous
    f_contiguous: bool,   // Column-major contiguous
    writeable: bool,      // Can be mutated
    owns_data: bool,      // Owns the buffer
}
```

Contiguity is computed from shape, strides, and itemsize. A 1-D array is both C- and F-contiguous. A scalar (0-d) is always both.

### Zero-size arrays

Arrays with a 0 in the shape (e.g., `zeros([0, 4])`) have `size = 0`, `nbytes = 0`, and an empty buffer. All metadata (shape, strides, dtype) is still maintained.

---

## Known Deviations from NumPy

### Saturating integer casts (vs. NumPy wrapping)

When casting `f64` values to unsigned integer dtypes, Rust uses **saturating** semantics rather than NumPy's C-style **wrapping** casts:

| Operation            | NumPy (wrapping) | ndarx (saturating) |
|----------------------|------------------|--------------------|
| `-1.0` → `uint8`    | `255`            | `0`                |
| `300.0` → `uint8`   | `44`             | `255`              |
| `-1.0` → `uint16`   | `65535`          | `0`                |

This applies to `array()`, `full()`, `arange()`, `linspace()`, and `from_f64_vec()` when the target dtype is unsigned. Signed integer casts also saturate at the type's min/max bounds.

This is an intentional design choice for safety — saturating casts avoid surprising wraparound behavior.

### NaN / Infinity → integer casting

Rust's saturating cast defines behavior for special float values cast to integers:

| Value            | → signed int (e.g. `int32`) | → unsigned int (e.g. `uint8`) |
|------------------|----------------------------|-------------------------------|
| `NaN`            | `0`                        | `0`                           |
| `+Infinity`      | `MAX` (e.g. `2147483647`)  | `MAX` (e.g. `255`)           |
| `-Infinity`      | `MIN` (e.g. `-2147483648`) | `0`                           |

NumPy raises warnings or produces platform-dependent results for these casts. ndarx produces deterministic, well-defined results.

For float dtypes (`float16`, `float32`, `float64`), NaN and Infinity are preserved as expected.

For `bool`, the rule is `value != 0.0` — so `NaN` (which is not equal to `0.0`) becomes `true` (`1`).

### `empty()` is zero-filled

Unlike NumPy's `empty()` which returns uninitialized memory, ndarx's `empty()` always zero-fills the buffer for safety.

---

## Testing Infrastructure

### Test layers

| Layer               | Location                     | Framework    | Purpose                                 |
|---------------------|------------------------------|--------------|------------------------------------------|
| Rust unit tests     | `crates/core/src/*.rs`       | `cargo test` | Core logic (216 tests)                   |
| JS spec tests       | `tests/spec/*.test.ts`       | vitest       | API-level behavior (301 tests)           |
| Gold comparison     | `tests/gold/gold.test.ts`    | vitest       | NumPy-exact output matching (74 tests)   |
| Property-based      | `tests/spec/property.test.ts`| fast-check   | Invariant testing with random inputs     |

### Gold test harness

The gold test harness validates that ndarx produces identical results to NumPy:

1. **`tests/gold/generate.py`** — Python script that runs NumPy operations and saves results as `.npy` + `meta.json` fixture pairs.
2. **`tests/harness/npy-reader.ts`** — TypeScript `.npy` file parser that reads NumPy's binary format (v1.0/v2.0).
3. **`tests/gold/gold.test.ts`** — Loads fixtures and compares ndarx output against NumPy, checking shapes, dtypes, and element values with configurable tolerance (`rtol=1e-7`, `atol=1e-14`).

#### Generating fixtures

```bash
python tests/gold/generate.py    # Requires NumPy >= 2.1
```

Fixtures are committed to `tests/gold/fixtures/` so JS tests don't need Python at runtime.

#### Fixture format

```
tests/gold/fixtures/<name>/
├── result.npy    # NumPy binary array data
└── meta.json     # { name, dtype, shape, is_fortran, size, ... }
```

### Property-based testing

Uses [fast-check](https://github.com/dubzzz/fast-check) to verify invariants over random inputs:

- **Reshape**: preserves element count, round-trips, `-1` inference
- **Transpose**: double transpose = identity, reverses shape, preserves size, always a view
- **Dtype system**: `isDType` validity, `isIntegerLike` classification
- **Creation**: `zeros` all-zero, `full` fill values, `arange` element count and monotonicity
- **Copy**: independent arrays with same values

### Running tests

```bash
# All JavaScript tests (spec + gold + property)
npx vitest run

# Rust core tests
cargo test -p ndarx-core

# Specific test file
npx vitest run tests/spec/creation.test.ts
```

---

## Build & Development

### Prerequisites

- **Rust** (stable toolchain)
- **Node.js** ≥ 18
- **Python** ≥ 3.10 + NumPy ≥ 2.1 (for gold fixture generation only)

### Building

```bash
# Build native binary (debug)
npx napi build --platform

# Build native binary (release)
npx napi build --platform --release

# Build TypeScript
npx tsc
```

### Project structure

```
ndarx/
├── crates/core/src/       # Rust core library
│   ├── ndarray.rs         # NdArray struct, constructors, methods
│   ├── dtype.rs           # DType enum, promotion rules
│   ├── flags.rs           # ArrayFlags, contiguity computation
│   ├── broadcast.rs       # Broadcasting shape/stride logic
│   ├── indexing.rs        # Slice resolution, index normalization
│   ├── ufunc.rs           # Ufunc op enums (Phase 4)
│   ├── reduce.rs          # Reduction op enums (Phase 4)
│   └── blas.rs            # BLAS integration placeholder (Phase 4)
├── src/lib.rs             # napi-rs bindings
├── js/                    # TypeScript API layer
│   ├── index.ts           # Main entry point, re-exports
│   ├── ndarray.ts         # INdArray interface
│   ├── dtypes.ts          # Dtype utilities
│   ├── indexing.ts        # Slice parsing, index helpers
│   └── ufunc.ts           # Ufunc options (Phase 4)
├── tests/
│   ├── spec/              # Specification tests
│   ├── gold/              # Gold comparison tests
│   │   ├── generate.py    # Fixture generator
│   │   ├── gold.test.ts   # Comparison tests
│   │   └── fixtures/      # Generated .npy + .json fixtures
│   └── harness/           # Test utilities
│       └── npy-reader.ts  # .npy binary format parser
├── Cargo.toml             # Rust workspace config
├── package.json           # Node.js project config
├── vitest.config.ts       # Test runner config
└── plan.md                # Full project plan
```

### Current test counts

| Suite           | Tests |
|-----------------|-------|
| Rust unit       | 216   |
| JS spec         | 301   |
| Gold comparison | 74    |
| **Total**       | **591** (216 + 375) |
