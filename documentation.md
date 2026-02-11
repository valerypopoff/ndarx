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
7. [Elementwise Operations (Ufuncs)](#elementwise-operations-ufuncs)
8. [Reductions](#reductions)
9. [Linear Algebra](#linear-algebra)
10. [Indexing & Slicing](#indexing--slicing)
11. [Memory Model](#memory-model)
12. [Phase 5: JS/TS API Layer](#phase-5-jsts-api-layer--feels-like-numpy)
13. [Phase 6: Packaging, Distribution & CI/CD](#phase-6-packaging-distribution--cicd)
14. [Known Deviations from NumPy](#known-deviations-from-numpy)
15. [Testing Infrastructure](#testing-infrastructure)
16. [Build & Development](#build--development)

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

### `astype(dtype)`

Cast the array to a new dtype. Returns a new owned C-contiguous copy (even if the dtype is unchanged, matching NumPy behavior). Uses saturating cast semantics for integer targets.

```typescript
const a = array([1.5, 2.7, 3.0], [3]);
const b = a.astype('int32');   // [1, 2, 3] (truncated)
const c = a.astype('float32'); // [1.5, 2.7, 3.0] (reduced precision)
const d = array([0, 1, -1, 0.5], [4]).astype('bool'); // [false, true, true, true]
```

### `sliceAxis(axis, start?, stop?, step?)`

Slice along a single axis, returning a **view**. Follows NumPy's slice semantics including negative indices and steps.

```typescript
const a = arange(0, 10, 1);
a.sliceAxis(0, 0, 3);          // [0, 1, 2] — first 3 elements
a.sliceAxis(0, 0, 10, 2);      // [0, 2, 4, 6, 8] — every other
a.sliceAxis(0, null, null, -1); // [9, 8, 7, ..., 0] — reversed
a.sliceAxis(0, -3, null);       // [7, 8, 9] — last 3
a.sliceAxis(0, -10, null, -1);  // [] — out-of-range negative-step start (NumPy-compatible)

const m = array([1,2,3,4,5,6,7,8,9], [3, 3]);
m.sliceAxis(0, 0, 2);           // shape [2, 3] — first 2 rows
m.sliceAxis(1, 1, 3);           // shape [3, 2] — columns 1..2
```

The result is always a view (`isView === true`), sharing memory with the source.

### `indexAxis(axis, index)`

Integer index along a single axis, **reducing that dimension**. Returns a view with `ndim - 1` dimensions.

```typescript
const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
a.indexAxis(0, 0);   // shape [3]: [1, 2, 3] — row 0
a.indexAxis(0, -1);  // shape [3]: [4, 5, 6] — last row
a.indexAxis(1, 0);   // shape [2]: [1, 4] — column 0

// 1D array → 0-d scalar array
array([10, 20, 30], [3]).indexAxis(0, 1); // shape [], item=20
```

Supports negative indices. Throws on out-of-bounds.

### `getItem(indexStr)`

Multi-dimensional basic indexing from a NumPy-style index string. Supports integer indices, slices (`start:stop:step`), ellipsis (`...`), and `newaxis`. Returns a **view** — no data is copied.

```typescript
const a = array([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);

a.getItem('0:2, 1:3');     // shape [2, 2]: [[2,3],[5,6]]
a.getItem('0');             // shape [3]: [1, 2, 3] — row 0
a.getItem('1, 2');          // shape []: scalar 6
a.getItem('-1, -1');        // shape []: scalar 9
a.getItem('0, 1:3');        // shape [2]: [2, 3]
a.getItem('::2');           // shape [2, 3]: rows 0 and 2
a.getItem('..., 0');        // shape [3]: column 0 — [1, 4, 7]
a.getItem('newaxis, :, :'); // shape [1, 3, 3] — new leading dim
```

Integer indices reduce dimensions (like NumPy). Slices preserve them. Ellipsis expands to fill remaining dimensions. At most one ellipsis is allowed.

### `getItemSpecs(specs)`

Multi-dimensional indexing from structured spec objects. Each spec is a plain object:

```typescript
const a = array([1, 2, 3, 4, 5, 6], [2, 3]);

// Equivalent to a.getItem('1, 0:2')
a.getItemSpecs([
  { type: 'index', value: 1 },
  { type: 'slice', start: 0, stop: 2 },
]);

// Spec types:
// { type: 'index', value: number }    — integer index
// { type: 'slice', start?, stop?, step? } — slice (all fields optional)
// { type: 'ellipsis' }                — expands to fill dims
// { type: 'newaxis' }                 — inserts length-1 dim
```

Use `toSpecObjects(keys)` to convert `IndexKey[]` (from `parseIndexString` or `s` tag) to spec objects.
Numeric fields (`value`, `start`, `stop`, `step`) must be finite integers.

### `booleanMask(mask)`

Select elements where `mask` is `true`. The mask must be dtype `'bool'` and broadcast-compatible with the array shape. Always returns a **1-D copy** of the selected elements.

```typescript
const a = array([10, 20, 30, 40, 50], [5]);
const mask = array([1, 0, 1, 0, 1], [5], 'bool');
a.booleanMask(mask);  // shape [3]: [10, 30, 50]

// 2D — flattened selection
const m = array([1, 2, 3, 4], [2, 2]);
const bmask = array([1, 0, 0, 1], [2, 2], 'bool');
m.booleanMask(bmask);  // shape [2]: [1, 4]
```

Throws on dtype mismatch (non-bool mask) or shape mismatch. Preserves the source array's dtype.

### `take(indices, axis)`

Take elements along an axis using an array of integer indices (fancy indexing). Always returns a **copy**.

```typescript
const a = array([1, 2, 3, 4, 5, 6, 7, 8, 9], [3, 3]);

a.take([2, 0], 0);    // shape [2, 3]: rows 2 and 0
a.take([2, 0], 1);    // shape [3, 2]: columns 2 and 0
a.take([2, 0], -1);   // negative axis supported
a.take([-1], 0);       // negative indices supported
a.take([1, 1, 1], 0);  // duplicate indices allowed
a.take([], 0);         // empty: shape [0, 3]
```

Throws on out-of-bounds indices, invalid axis, or non-integer indices/axis.

### `setItemScalar(indices, value)`

Set a single element by multi-dimensional index.

```typescript
const a = array([1, 2, 3, 4], [2, 2]);
a.setItemScalar([0, 1], 99);  // a[0,1] = 99
```

### `setSliceScalar(indexStr, value)`

Assign a scalar value to all elements in a slice region.

```typescript
const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
a.setSliceScalar('0', 99);       // row 0 = 99 → [99,99,99,4,5,6]
a.setSliceScalar(':, 1', 0);     // column 1 = 0
a.setSliceScalar('0:2, 0:2', 0); // subarray = 0
a.setSliceScalar('::2', -1);     // every other element = -1
```

### `setSliceArray(indexStr, source)`

Assign values from a source array to a slice region. The source shape must match the target slice shape (or be broadcastable as a 0-d scalar).

```typescript
const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
const row = array([10, 20, 30], [3]);
a.setSliceArray('1', row);  // row 1 = [10, 20, 30]
```

### `setBooleanMaskScalar(mask, value)`

Set elements selected by a boolean mask to a scalar value.

```typescript
const a = array([1, 2, 3, 4, 5], [5]);
const mask = array([1, 0, 1, 0, 1], [5], 'bool');
a.setBooleanMaskScalar(mask, 0);  // → [0, 2, 0, 4, 0]
```

### `flatten()`

Returns a 1-D C-contiguous **copy** of the array.

```typescript
const a = array([1, 2, 3, 4, 5, 6], [2, 3]);
a.flatten();     // shape [6]: [1, 2, 3, 4, 5, 6]
a.T.flatten();   // shape [6]: [1, 4, 2, 5, 3, 6] — C-order of transposed
array([42], []).flatten(); // shape [1]: [42]
```

### `toF64Array()`

Return all elements decoded to a `number[]` (f64). Useful for extracting array data into JS.

```typescript
const a = array([1, 2, 3, 4], [2, 2], 'int32');
a.toF64Array(); // [1, 2, 3, 4]
```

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

Returns a NumPy-style string representation of the array data. Float64 (default dtype) omits the dtype suffix. Large arrays (>1000 elements) are summarized with `...`.

```typescript
array([1, 2, 3], [3]).toString();
// "array([1.0, 2.0, 3.0])"

array([1, 2, 3, 4], [2, 2]).toString();
// "array([[1.0, 2.0],\n       [3.0, 4.0]])"

array([1, 2], [2], 'int32').toString();
// "array([1, 2], dtype='int32')"

array([1, 0, 1], [3], 'bool').toString();
// "array([ True, False,  True], dtype='bool')"

zeros([0]).toString();
// "array([], shape=(0,))"
```

### `shapeStr()`

Returns a NumPy-style shape string.

```typescript
zeros([3, 4]).shapeStr();  // "(3, 4)"
zeros([5]).shapeStr();     // "(5,)"   — trailing comma for 1-d
zeros([]).shapeStr();      // "()"     — 0-d
```

---

## Elementwise Operations (Ufuncs)

All ufuncs support **broadcasting** (NumPy rules) and **NEP 50 dtype promotion**.

### Binary ufuncs

| Function | Operation | Signature |
|----------|-----------|-----------------------------------------------|
| `add(a, b)` | `a + b` | Two arrays (broadcast) |
| `addScalar(a, scalar)` | `a + scalar` | Array + JS number |
| `subtract(a, b)` | `a - b` | Two arrays (broadcast) |
| `subtractScalar(a, scalar)` | `a - scalar` | Array - JS number |
| `multiply(a, b)` | `a * b` | Two arrays (broadcast) |
| `multiplyScalar(a, scalar)` | `a * scalar` | Array × JS number |
| `divide(a, b)` | `a / b` | Two arrays (broadcast) |
| `divideScalar(a, scalar)` | `a / scalar` | Array ÷ JS number |
| `power(a, b)` | `a ** b` | Two arrays (broadcast) |
| `powerScalar(a, scalar)` | `a ** scalar` | Array ^ JS number |

```typescript
import { add, multiply, powerScalar, array } from 'ndarx';

const a = array([1, 2, 3], [3]);
const b = array([4, 5, 6], [3]);
add(a, b);           // [5, 7, 9]
multiply(a, b);      // [4, 10, 18]
powerScalar(a, 2);   // [1, 4, 9]

// Broadcasting: (2,3) + (3,) → (2,3)
const m = array([1,2,3,4,5,6], [2, 3]);
add(m, array([10, 20, 30], [3])); // [[11,22,33],[14,25,36]]
```

Scalar functions use the **weak scalar rule** from NEP 50: an integer-like scalar does not upcast an integer array, but a fractional scalar promotes integer arrays to `float64`.

**True division always produces float:** `divide` and `divideScalar` always return `float64` when both inputs are integer or boolean dtypes, matching NumPy's `np.divide` (true division) behavior. Other arithmetic ops (`add`, `subtract`, `multiply`, `power`) follow normal NEP 50 promotion and preserve integer dtypes.

### Unary ufuncs

| Function | Operation | Result dtype |
|----------|-----------|------------------------------------------|
| `negative(a)` | `-a` | Same as input (`bool` → `int8`) |
| `abs(a)` | `\|a\|` | Same as input |
| `sqrt(a)` | `√a` | `float64` for int/bool input, else same |
| `exp(a)` | `eᵃ` | `float64` for int/bool input, else same |
| `log(a)` | `ln(a)` | `float64` for int/bool input, else same |

```typescript
import { negative, abs, sqrt, exp, log, array } from 'ndarx';

negative(array([1, -2, 3], [3])); // [-1, 2, -3]
abs(array([-3, -1, 0, 2], [4]));  // [3, 1, 0, 2]
sqrt(array([4, 9, 16], [3]));     // [2, 3, 4]
```

**Special values:** `sqrt(-1)` → NaN, `log(0)` → -Infinity, `log(-1)` → NaN. Division `1/0` → Infinity, `0/0` → NaN. All ufuncs propagate NaN through arithmetic (matching IEEE 754). NaN comparisons follow IEEE 754: `NaN == NaN` → false, `NaN < x` → false.

### Comparison ufuncs

All return a `bool`-dtype array.

| Function | Operation |
|----------|------------------|
| `equal(a, b)` | `a == b` |
| `notEqual(a, b)` | `a != b` |
| `less(a, b)` | `a < b` |
| `lessEqual(a, b)` | `a <= b` |
| `greater(a, b)` | `a > b` |
| `greaterEqual(a, b)` | `a >= b` |

```typescript
import { equal, less, array } from 'ndarx';

equal(array([1,2,3], [3]), array([1,0,3], [3])); // [true, false, true]
less(array([1,5,3], [3]), array([2,3,3], [3]));   // [true, false, false]
```

---

## Reductions

Reduction methods are available on every `NdArray` instance.

### Full reductions (all elements → scalar)

| Method | Returns | Empty array |
|--------|---------|------------------|
| `.sumAll()` | `number` | `0` |
| `.meanAll()` | `number` | throws |
| `.minAll()` | `number` | throws |
| `.maxAll()` | `number` | throws |
| `.argminAll()` | `number` (flat index) | throws |
| `.argmaxAll()` | `number` (flat index) | throws |
| `.prodAll()` | `number` | `1` |

```typescript
const a = array([1, 2, 3, 4], [4]);
a.sumAll();    // 10
a.meanAll();   // 2.5
a.minAll();    // 1
a.maxAll();    // 4
a.argminAll(); // 0
a.argmaxAll(); // 3
a.prodAll();   // 24
```

**NaN propagation:** All reduction operations propagate NaN through IEEE 754 arithmetic. `sumAll`, `meanAll`, `prodAll` return NaN if any element is NaN. `minAll` and `maxAll` explicitly propagate NaN (matching NumPy's `np.min` / `np.max` behavior). The same applies to axis variants.

### NaN-aware reductions

These skip NaN values instead of propagating them, matching NumPy's `np.nansum`, `np.nanmean`, `np.nanmin`, `np.nanmax`.

| Method | Returns | Empty array | All-NaN |
|--------|---------|-------------|----------|
| `.nansumAll()` | `number` | `0` | `0` |
| `.nanmeanAll()` | `number` | `NaN` | `NaN` |
| `.nanminAll()` | `number` | throws | `NaN` |
| `.nanmaxAll()` | `number` | throws | `NaN` |

Axis variants: `.nansumAxis(axis, keepdims?)`, `.nanmeanAxis(axis, keepdims?)`, `.nanminAxis(axis, keepdims?)`, `.nanmaxAxis(axis, keepdims?)`.
For `nanmean`, empty slices also produce `NaN` (NumPy-compatible value behavior; NumPy additionally emits a warning).

```typescript
const a = array([1, NaN, 3], [3]);
a.nansumAll();   // 4  (skips NaN)
a.nanmeanAll();  // 2  (mean of [1, 3])
a.nanminAll();   // 1
a.nanmaxAll();   // 3

const m = array([1, NaN, 3, 4, 5, 6], [2, 3]);
m.nansumAxis(1);  // shape [2]: [4, 15]
m.nanmeanAxis(1); // shape [2]: [2, 5]
```

**argmin/argmax NaN handling:** `argminAll` and `argmaxAll` return the index of the first NaN encountered in the array, matching NumPy's `np.argmin` / `np.argmax` behavior. The same applies to `argminAxis` and `argmaxAxis`.

For scalar arrays, `nansumAll()` follows NumPy semantics: a scalar `NaN` reduces to `0`.

**argmin/argmax on 0-d arrays:** `argminAll` and `argmaxAll` correctly return `0` (the flat index of the single element) for 0-dimensional arrays.

### Axis reductions (reduce along one axis → array)

| Method | Signature | Result dtype |
|--------|-----------|----------------------------|
| `.sumAxis(axis, keepdims?)` | → `NdArray` | int→int64, uint→uint64, else same |
| `.meanAxis(axis, keepdims?)` | → `NdArray` | always `float64` |
| `.minAxis(axis, keepdims?)` | → `NdArray` | same as input |
| `.maxAxis(axis, keepdims?)` | → `NdArray` | same as input |
| `.argminAxis(axis, keepdims?)` | → `NdArray` | `int64` |
| `.argmaxAxis(axis, keepdims?)` | → `NdArray` | `int64` |
| `.prodAxis(axis, keepdims?)` | → `NdArray` | int→int64, uint→uint64, else same |

`axis` accepts negative values (for example `-1` means the last axis).

```typescript
const m = array([1,2,3,4,5,6], [2, 3]);
m.sumAxis(0);           // shape [3]: [5, 7, 9]
m.sumAxis(1);           // shape [2]: [6, 15]
m.sumAxis(0, true);     // shape [1, 3]: [[5, 7, 9]] (keepdims)
m.meanAxis(1);          // shape [2]: [2, 5]
m.argminAxis(1);        // shape [2]: [0, 0]
```

---

## Linear Algebra

Linear algebra operations use the `matrixmultiply` crate for efficient GEMM (pure Rust, no external BLAS dependency).

### `dot(a, b)`

NumPy-compatible dot product. Behavior depends on input dimensionality:

| a | b | Result | Description |
|---|---|--------|-------------|
| 1-D | 1-D | 0-d scalar | Inner product |
| 2-D | 1-D | 1-D | Matrix-vector product |
| 1-D | 2-D | 1-D | Vector-matrix product |
| 2-D | 2-D | 2-D | Matrix multiply |
| N-D | 1-D | N-1-D | Contract `a`'s last axis with `b` axis 0 |
| N-D | M-D (M>=2) | N+M-2-D | Contract `a`'s last axis with `b`'s second-last axis |
| 0-d | any | broadcast | Elementwise multiply |

```typescript
import { array, dot } from 'ndarx';

// Inner product
const a = array([1, 2, 3], [3]);
const b = array([4, 5, 6], [3]);
dot(a, b).item([]);  // 32  (1*4 + 2*5 + 3*6)

// Matrix-vector
const M = array([1, 2, 3, 4, 5, 6], [2, 3]);
dot(M, a);  // shape [2]: [14, 32]

// Matrix multiply
const A = array([1, 2, 3, 4], [2, 2]);
const B = array([5, 6, 7, 8], [2, 2]);
dot(A, B);  // shape [2, 2]: [[19, 22], [43, 50]]

// N-D dot: (2,3,4) . (4,5) -> (2,3,5)
const X = array(Array(2 * 3 * 4).fill(1), [2, 3, 4]);
const Y = array(Array(4 * 5).fill(1), [4, 5]);
dot(X, Y);  // shape [2, 3, 5]
```

**Dtype promotion:** `dot`/`matmul` preserve the promoted operand dtype (NumPy-compatible). Examples: `int32 @ int32 -> int32`, `bool @ bool -> bool`, `float32 @ float64 -> float64`.

**Integer overflow semantics:** integer outputs use wrapping arithmetic (NumPy-style fixed-width behavior). Example: `int32([50000,50000]) @ int32([50000,50000]) -> 705032704` (wraps modulo `2^32`).

### `matmul(a, b)`

NumPy-compatible matrix product (`@` operator). Same as `dot` for 1-D and 2-D cases, but also supports N-D batched matmul with broadcasting on batch dimensions.

- **0-d inputs are rejected** (unlike `dot`).
- **N-D × N-D:** Last two dimensions are the matrix dims; leading dimensions are broadcast.
- **Zero-size batch dimensions are supported:** for example `(0,2,3) @ (0,3,4) -> (0,2,4)` (empty result, no error).

```typescript
import { array, matmul } from 'ndarx';

// Batched matmul: (2,2,3) @ (2,3,2) → (2,2,2)
const a = array([1,2,3,4,5,6,7,8,9,10,11,12], [2, 2, 3]);
const b = array([1,2,3,4,5,6,7,8,9,10,11,12], [2, 3, 2]);
matmul(a, b);  // shape [2, 2, 2]

// 3-D × 1-D: (2,2,3) @ (3,) → (2,2)
matmul(a, array([1,2,3], [3]));  // shape [2, 2]

// Broadcast batch: (1,2,3) @ (2,3,2) → (2,2,2)
matmul(array([1,2,3,4,5,6], [1, 2, 3]), b);  // shape [2, 2, 2]
```

---

## Indexing & Slicing

### Native slicing and indexing

`sliceAxis` and `indexAxis` methods on `NdArray` provide single-axis NumPy-style slicing and integer indexing. For multi-dimensional indexing, use `getItem` (string-based) or `getItemSpecs` (structured specs). Boolean mask indexing is via `booleanMask`, and fancy indexing via `take`. See [Array Methods](#array-methods) for full details.

### JS-side indexing utilities

JS-side indexing utilities are provided for advanced indexing patterns. These parse NumPy-style index strings into structured objects.

### `parseIndexString(str)`

```typescript
import { parseIndexString, ellipsis } from 'ndarx';

parseIndexString('2');          // [2]
parseIndexString('-1');         // [-1]
parseIndexString('1:3');        // [{ start: 1, stop: 3, step: undefined }]
parseIndexString('::2');        // [{ start: undefined, stop: undefined, step: 2 }]
parseIndexString('::-1');       // reverse slice
parseIndexString('...');        // [ellipsis]
parseIndexString('newaxis, :'); // [newaxis, { start: undefined, ... }]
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

### `toSpecObjects(keys)`

Convert an `IndexKey[]` (from `parseIndexString` or `s` tag) to an array of spec objects suitable for `getItemSpecs`.

```typescript
import { toSpecObjects, s, ellipsis, newaxis } from 'ndarx';

toSpecObjects([0]);                        // [{ type: 'index', value: 0 }]
toSpecObjects([ellipsis]);                 // [{ type: 'ellipsis' }]
toSpecObjects([newaxis]);                  // [{ type: 'newaxis' }]
toSpecObjects([{ start: 1, stop: 3 }]);   // [{ type: 'slice', start: 1, stop: 3 }]
toSpecObjects(s`1:3, ::2`);               // two slice specs
```

### Validation

- Step = 0 is rejected
- Non-integer slice components throw
- NaN and Infinity are rejected
- Integer index tokens are parsed strictly (`'1.5'` and `'1abc'` are rejected)
- Empty index components (for example from a stray comma like `'1,'`) are rejected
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

## Phase 5: JS/TS API Layer — "Feels Like NumPy"

### Free Function Reductions (Options Object Pattern)

All reductions are available as free functions with an options object matching NumPy's keyword arguments:

```ts
import { sum, mean, min, max, prod, argmin, argmax } from 'ndarx';

sum(a);                              // full reduction → number
sum(a, { axis: 0 });                 // axis reduction → NdArray
sum(a, { axis: 1, keepdims: true }); // keepdims

mean(a);                 min(a);                 max(a);
prod(a);                 argmin(a);              argmax(a);
```

NaN-aware variants: `nansum`, `nanmean`, `nanmin`, `nanmax`.

### Conditional Selection — `where_`

```ts
import { where_, greater, zerosLike } from 'ndarx';

const cond = greater(a, 3);         // Bool array
const r = where_(cond, a, zerosLike(a));  // select from a or zeros
```

- All three arrays are broadcast together (NumPy rules).
- Condition must be Bool dtype.
- Result dtype is `promote(x.dtype, y.dtype)`.
- Named `where_` (trailing underscore) because `where` is a JS reserved word.

### Clipping — `clip`

```ts
a.clip(0, 255);           // method: clamp to [0, 255]
a.clip(0, null);           // min only
a.clip(null, 1.0);         // max only
clipArray(a, 0, 255);      // free function variant
```

- At least one of `aMin`/`aMax` must be provided.
- NaN passes through (NaN compares false with `<` and `>`).
- Result dtype matches input dtype.

### `tolist()` — Nested JS Arrays

```ts
import { tolist, arrayNested } from 'ndarx';

tolist(array([1, 2, 3], [3]));                  // [1, 2, 3]
tolist(array([1, 2, 3, 4, 5, 6], [2, 3]));     // [[1,2,3],[4,5,6]]
tolist(array([42], []));                         // 42 (number)
```

- 0-d → `number`, 1-d → `number[]`, 2-d → `number[][]`, N-d → recursively nested.
- Built in JS from flat data + shape (native `tolistFlat()` returns `number[]`).

### `toString()` — NumPy-Style Repr

```ts
a.toString();
// "array([[0.0, 0.0, 0.0],\n       [0.0, 0.0, 0.0]])"

array([1, 2], [2], 'int32').toString();
// "array([1, 2], dtype='int32')"

array([1, 0, 1], [3], 'bool').toString();
// "array([ True, False,  True], dtype='bool')"
```

- Float64 (default dtype) omits the dtype suffix.
- Bool arrays display `True`/`False` matching NumPy's repr format.
- Large arrays (>1000 elements) are summarized with `...`.
- Empty arrays show shape: `array([], shape=(0,))`.

### Creation Helpers — `*Like` Functions

```ts
import { zerosLike, onesLike, emptyLike, fullLike } from 'ndarx';

zerosLike(a);              // same shape + dtype as a
onesLike(a, 'float32');    // same shape, override dtype
fullLike(a, 42);           // filled with 42
emptyLike(a);              // zero-filled (same shape + dtype)
```

### `arrayNested` — Create from Nested JS Arrays

```ts
import { arrayNested } from 'ndarx';

arrayNested([[1, 2, 3], [4, 5, 6]]);           // shape [2, 3], float64
arrayNested([[1, 2], [3, 4]], 'int32');         // shape [2, 2], int32
arrayNested(42);                                 // 0-d scalar
```

- Infers shape from nesting depth. Validates consistent sub-array lengths.
- `inferShapeAndFlatten(data)` is also exported for manual use.

### Free Function Utilities

```ts
import { reshape, transpose, flatten } from 'ndarx';

reshape(a, [2, 3]);       // same as a.reshape([2, 3])
transpose(a);              // same as a.T
flatten(a);                // same as a.flatten()
```

### Complete `INdArray` Interface

The `INdArray` TypeScript interface (`js/ndarray.ts`) documents the full public contract for ndarx arrays, including:

- All properties: `shape`, `strides`, `dtype`, `ndim`, `size`, `nbytes`, `T`, `isView`, `isCContiguous`, `isFContiguous`
- Core methods: `reshape`, `copy`, `toString`, `shapeStr`, `item`, `toF64Array`, `flatten`, `astype`
- Slicing/indexing: `sliceAxis`, `indexAxis`, `getItem`, `getItemSpecs`, `booleanMask`, `take`
- Mutation: `setItemScalar`, `setSliceScalar`, `setSliceArray`, `setBooleanMaskScalar`
- Clipping: `clip`
- Memory: `bufferPtr`, `sharesMemory`
- All low-level reduction methods (full + axis variants, including NaN-aware)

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
| Rust unit tests     | `crates/core/src/*.rs`       | `cargo test` | Core logic (563 tests)                   |
| JS spec tests       | `tests/spec/*.test.ts`       | vitest       | API-level behavior (1153 tests)          |
| Gold comparison     | `tests/gold/gold.test.ts`    | vitest       | NumPy-exact output matching (74 tests)   |
| Cross-validation    | `tests/crossval/*.test.ts`   | fast-check   | Property-based invariant testing (290 tests) |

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
├── crates/
│   ├── core/src/          # Rust core library (pure, no JS deps)
│   │   ├── ndarray.rs     # NdArray struct, constructors, methods
│   │   ├── dtype.rs       # DType enum, promotion rules
│   │   ├── flags.rs       # ArrayFlags, contiguity computation
│   │   ├── broadcast.rs   # Broadcasting shape/stride logic
│   │   ├── indexing.rs    # Slice resolution, index normalization
│   │   ├── ufunc.rs       # Ufunc engine: binary/unary/compare ops with broadcasting
│   │   ├── reduce.rs      # Reduction engine: sum/mean/min/max/argmin/argmax/prod + nan-aware
│   │   └── blas.rs        # Linear algebra: dot, matmul (via matrixmultiply crate)
│   └── wasm/src/          # WebAssembly bindings (wasm-bindgen, same API as native)
│       └── lib.rs         # wasm-bindgen wrapper around ndarx-core
├── src/lib.rs             # napi-rs bindings (native .node addon)
├── js/                    # TypeScript API layer
│   ├── index.ts           # Main entry point, re-exports
│   ├── loader.ts          # Binding loader: native-first, Wasm-fallback
│   ├── ndarray.ts         # INdArray interface (complete)
│   ├── api.ts             # Phase 5: free functions, _like helpers, tolist, arrayNested
│   ├── dtypes.ts          # Dtype utilities
│   ├── indexing.ts        # Slice parsing, index helpers
│   └── ufunc.ts           # Ufunc options
├── npm/                   # Per-platform npm packages (optionalDependencies)
│   ├── linux-x64-gnu/     # @ndarx/linux-x64-gnu
│   ├── linux-x64-musl/    # @ndarx/linux-x64-musl
│   ├── linux-arm64-gnu/   # @ndarx/linux-arm64-gnu
│   ├── linux-arm64-musl/  # @ndarx/linux-arm64-musl
│   ├── darwin-x64/        # @ndarx/darwin-x64
│   ├── darwin-arm64/      # @ndarx/darwin-arm64
│   └── win32-x64-msvc/    # @ndarx/win32-x64-msvc
├── benchmarks/            # Performance benchmark suite (vitest bench)
│   ├── elementwise.bench.ts      # Ufunc benchmarks at 1K/100K/10M
│   ├── reductions.bench.ts       # Reduction benchmarks (full + axis)
│   ├── linalg.bench.ts           # dot/matmul at 10×10 to 1000×1000
│   ├── broadcasting.bench.ts     # Broadcasting shape combos
│   ├── creation-views.bench.ts   # Creation, views, FFI overhead
│   └── indexing.bench.ts         # getItem, booleanMask, take
├── tests/
│   ├── spec/              # Specification tests
│   ├── gold/              # Gold comparison tests
│   │   ├── generate.py    # Fixture generator
│   │   ├── gold.test.ts   # Comparison tests
│   │   └── fixtures/      # Generated .npy + .json fixtures
│   ├── crossval/          # Cross-validation tests (ndarx vs NumPy)
│   │   ├── generate_crossval.py  # Fixture generator
│   │   ├── crossval.test.ts      # Comparison tests
│   │   └── fixtures.json         # Generated fixtures
│   └── harness/           # Test utilities
│       └── npy-reader.ts  # .npy binary format parser
├── .github/workflows/     # CI/CD pipelines
│   ├── ci.yml             # PR checks: lint, Rust tests, JS tests (3 platforms)
│   └── release.yml        # Release: 7-target cross-build + Wasm + npm publish
├── Cargo.toml             # Rust workspace config
├── package.json           # Node.js project config
├── vitest.config.ts       # Test runner config
└── plan.md                # Full project plan
```

### Current test counts

| Suite            | Tests |
|------------------|-------|
| Rust unit        | 563   |
| JS spec          | 838   |
| Gold comparison  | 74    |
| Cross-validation | 290   |
| **Total**        | **1765** (563 + 838 + 74 + 290) |

---

## Phase 6: Packaging, Distribution & CI/CD

### 6.1 Prebuilt Binaries via napi-rs

ndarx ships prebuilt native `.node` binaries for 7 platform targets via npm `optionalDependencies`. Each platform has its own scoped package (e.g., `@ndarx/linux-x64-gnu`) that contains only the binary for that platform. At `npm install` time, npm automatically downloads only the package matching the user's platform.

**Target matrix:**

| Target | OS | Arch | Notes |
|--------|------|------|-------|
| `x86_64-unknown-linux-gnu` | Linux | x64 | glibc (Ubuntu, Debian, etc.) |
| `x86_64-unknown-linux-musl` | Linux | x64 | musl (Alpine, Docker scratch) |
| `aarch64-unknown-linux-gnu` | Linux | arm64 | glibc (AWS Graviton, RPi 64-bit) |
| `aarch64-unknown-linux-musl` | Linux | arm64 | musl (Alpine arm64) |
| `x86_64-apple-darwin` | macOS | x64 | Intel Macs |
| `aarch64-apple-darwin` | macOS | arm64 | Apple Silicon (M1/M2/M3+) |
| `x86_64-pc-windows-msvc` | Windows | x64 | MSVC toolchain |

**Release build optimizations** (`Cargo.toml [profile.release]`):
- LTO enabled (`lto = true`)
- Debug symbols stripped (`strip = "symbols"`)
- Maximum optimization (`opt-level = 3`)

### 6.2 Fallback Tiers

**Tier 1 (Native):** Prebuilt `.node` addon — full speed with SIMD auto-vectorization and threading support.

**Tier 2 (Wasm):** WebAssembly build from the **same Rust core** crate via `wasm-pack` + `wasm-bindgen`. Runs anywhere Node.js 18+ runs, no native compilation needed. ~2-5x slower than native due to Wasm overhead and no BLAS.

The `js/loader.ts` module handles automatic tier selection:
1. Try to load the native `.node` addon
2. If unavailable, fall back to the Wasm binding (`wasm-dist/ndarx_wasm.js`)
3. If both fail, throw a descriptive error with fix instructions

The active tier is exposed as `tier` in the public API:

```typescript
import { tier } from 'ndarx';
console.log(tier); // 'native' or 'wasm'
```

**Wasm build:** The `crates/wasm/` crate wraps `ndarx-core` (with `default-features = false` to disable `rayon` threading) and exposes the same API surface via `wasm-bindgen`. Built with `wasm-pack build crates/wasm --target nodejs`.

### 6.3 CI/CD Pipelines

**CI workflow** (`.github/workflows/ci.yml`) — runs on PRs and pushes to `main`:
- **Lint job:** `cargo fmt --check` + `cargo clippy -D warnings`
- **Rust test job:** `cargo test -p ndarx-core`
- **JS test job:** Matrix of Linux/macOS/Windows, debug build + `vitest run`

**Release workflow** (`.github/workflows/release.yml`) — runs on `v*` tags:
- **Build matrix:** 7 native targets (Docker-based for Linux, native for macOS/Windows) + Wasm
- **Test matrix:** Release binaries tested on Linux/Windows/macOS x64 + macOS arm64
- **Publish:** Automated `npm publish` for the main package and all platform packages
- **GitHub Release:** Auto-generated release notes

**Cost control:** Full 7-target matrix only on release tags. PRs build debug on the host platform only.

### 6.4 Benchmark Suite

Comprehensive benchmarks in `benchmarks/` using vitest's built-in bench:

| File | Covers |
|------|--------|
| `elementwise.bench.ts` | add, multiply, power, sqrt, abs, negative at 1K/100K/10M |
| `reductions.bench.ts` | sumAll, meanAll, minAll, maxAll, argmin, argmax, axis reductions |
| `linalg.bench.ts` | 1D dot product, 2D matmul 10×10 to 1000×1000, matrix-vector |
| `broadcasting.bench.ts` | (N,)+(1,), (M,N)+(N,), (M,N)+(M,1), 3D broadcast |
| `creation-views.bench.ts` | zeros, arange, linspace, array; transpose, reshape, sliceAxis; FFI overhead |
| `indexing.bench.ts` | getItem string, booleanMask, take |

Run with `npm run bench`.

### 6.5 Phase 6 Audit

**Bugs found and fixed:**

1. **Erroneous `napi.package` field in `package.json`**: The `"package": { "name": "@ndarx/cli" }` sub-field is not a standard `@napi-rs/cli` config option and the value `@ndarx/cli` doesn't match any package in the project. The `napi artifacts` command uses `napi.name` to derive platform package directory names. Removed the erroneous field.

2. **`[profile.release]` in `crates/wasm/Cargo.toml` silently ignored**: Cargo only respects `[profile.*]` sections in the workspace root `Cargo.toml`. The `opt-level = "s"` and `lto = true` settings in the wasm member crate had no effect — the workspace root's `opt-level = 3` was always used. Removed the ineffective section.

3. **`aarch64-unknown-linux-musl` cross-compilation would fail in CI**: The release workflow's cross-compile step ran inside the `lts-alpine` (x86_64) Docker image without configuring the aarch64-musl cross-linker. The napi CLI tries zig first (not installed in the image), then falls back to the host `cc` (x86_64), which produces "Relocations in generic ELF (EM: 183)" link errors. Fixed by setting `CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER=/aarch64-linux-musl-cross/bin/aarch64-linux-musl-gcc` in the Docker run step.

4. **Wasm `NdArray` missing `getItemSpecs` method (API surface gap)**: The native (napi-rs) binding exposes `getItemSpecs(specs)` for structured multi-dimensional indexing via spec objects (`{ type: "index", value: N }`, `{ type: "slice", ... }`, etc.). The Wasm binding lacked this method entirely, meaning `getItemSpecs` calls would silently fail at runtime on the Wasm tier. Added the method using `serde-wasm-bindgen` (already a dependency) to deserialize JS spec objects into `IndexSpec` values.

### 6.6 Phase 6 Audit v2

**Bugs found and fixed (3):**

1. **`package.json` `files` array missing `index.js` and `index.d.ts`**: The napi-rs auto-generated `index.js` at the project root is the platform detection loader that `js/loader.ts` requires at runtime via `require(join(_projectRoot, 'index.js'))`. Without it in the `files` array, the published npm tarball would exclude this file, causing the native tier to always fail to load. Added `"index.js"` and `"index.d.ts"` to the `files` array.

2. **`prepublishOnly` script would fail in the CI publish job**: The `prepublishOnly` script ran `npm run build` which includes `npm run build:rs` (i.e., `napi build --platform --release`), requiring a Rust toolchain. The release workflow's publish job only has Node.js installed — no Rust. This would cause `npm publish` to crash before publishing. Changed `prepublishOnly` to `npm run build:ts` (TypeScript-only), since native binaries are pre-built by the matrix build jobs.

3. **Missing `napi prepublish` step in release.yml publish job**: The publish job downloaded pre-built `.node` artifacts and ran `napi artifacts` to move them to `npm/` directories, but never generated the `index.js` platform detection loader. The `napi artifacts` command only moves binaries — it does not generate `index.js`. Without this file, the published package would be unable to load any native binding. Added `npx napi prepublish --skip-gh-release` step before `npm publish`.

**Modified files:**
- `package.json` — Added `"index.js"` and `"index.d.ts"` to `files` array; changed `prepublishOnly` from `"npm run build"` to `"npm run build:ts"`
- `.github/workflows/release.yml` — Added `npx napi prepublish --skip-gh-release` step in the publish job

Test counts unchanged: 563 Rust + 1202 JS (838 spec + 74 gold + 290 crossval) = 1765 total. All green.

### 6.7 Phase 6 Audit v3

**Bugs found and fixed (2):**

1. **Wasm tier not tested in CI release workflow**: The plan explicitly requires: *"Run the full gold test suite against both tiers in CI. This doubles test time but is non-negotiable for correctness."* The `release.yml` `test` job only tested native bindings — there was no job that tested the Wasm tier. A regression in the Wasm bindings (e.g., a missing method, wrong argument mapping) would ship undetected. Added a `test-wasm` job that depends on `build-wasm`, downloads the Wasm artifact to `wasm-dist/`, builds TypeScript, and runs the full test suite. Without a native `.node` file present, the loader automatically falls back to the Wasm tier. The `publish` job now depends on `[build, build-wasm, test, test-wasm]`.

2. **Unused `RUSTFLAGS="--cfg wasm"` in release.yml Wasm build**: The `build-wasm` job set `RUSTFLAGS: "--cfg wasm"` but no code anywhere in the codebase uses `#[cfg(wasm)]`. This was dead config that created a false inconsistency with the local `build:wasm` npm script (which does not set this flag). Removed the env var from the workflow step.

**Modified files:**
- `.github/workflows/release.yml` — Added `test-wasm` job; added `test-wasm` to publish job dependencies; removed unused `RUSTFLAGS` env var from `build-wasm` job

Test counts unchanged: 563 Rust + 1202 JS (838 spec + 74 gold + 290 crossval) = 1765 total. All green.

### 6.8 Phase 6 Audit v4

**Issues found and fixed (2):**

1. **Unused `js-sys` dependency in `crates/wasm/Cargo.toml`**: The `js-sys = "0.3"` dependency was listed but never imported anywhere in `crates/wasm/src/lib.rs`. All JS interop types (`JsValue`, `JsError`) come from `wasm_bindgen::prelude`, not `js-sys`. The unused dependency increases Wasm build time and binary size unnecessarily. Removed.

2. **Redundant Wasm artifact download in release.yml publish job**: The "Download all artifacts" step already downloads every artifact (including `wasm-binding`) to `artifacts/`. A separate "Download Wasm artifact" step then downloaded the same artifact again from GitHub's API to `wasm-dist/`. Replaced the redundant download with a local `cp -r artifacts/wasm-binding/* wasm-dist/`.

**New JS tests added (11 new, 1213 total — 849 spec + 74 gold + 290 crossval):**
- api.test.ts: 11 new in 2 new describe blocks:
  - Phase 6 — Loader & tier (2): tier is 'native', tier is a valid string
  - Phase 6 — Loader re-exports are all defined (9): NdArray class, creation functions, binary ufuncs, unary ufuncs, comparison ufuncs, linear algebra, conditional & clipping, NdArray instance method surface completeness, smoke test for all loader exports

**Modified files:**
- `crates/wasm/Cargo.toml` — Removed unused `js-sys` dependency
- `.github/workflows/release.yml` — Replaced redundant Wasm artifact download with local copy
- `tests/spec/api.test.ts` — Added 11 Phase 6 audit tests

Test counts: 563 Rust + 1213 JS (849 spec + 74 gold + 290 crossval) = 1776 total. All green.

### 6.9 Phase 6 Audit v5

**Bug found and fixed (1):**

1. **Wasm binding returned TypedArrays instead of regular JS Arrays for 4 methods**: In `wasm-bindgen`, returning `Vec<u32>` produces a `Uint32Array`, `Vec<i32>` produces an `Int32Array`, and `Vec<f64>` produces a `Float64Array`. The native napi-rs binding returns regular JS `Array` for all of these. This meant the Wasm tier had **incompatible return types** that would cause the entire test suite to fail on the Wasm tier (`test-wasm` job in `release.yml`):
   - `shape()` → `Uint32Array` instead of `number[]` — `expect(a.shape).toEqual([2, 3])` would fail
   - `strides()` → `Int32Array` instead of `number[]` — same issue
   - `tolistFlat()` → `Float64Array` instead of `number[]` — breaks `tolist()` in `api.ts` (`.slice()` returns TypedArray, not Array)
   - `toF64Array()` → `Float64Array` instead of `number[]` — breaks all test helpers using `items()`

   Fixed by re-adding the `js-sys` dependency (removed in audit v4 as "unused" — but actually needed) and converting all 4 return types to `js_sys::Array`, which produces regular JS Arrays matching the native tier.

**New JS tests added (4 new, 1217 total — 853 spec + 74 gold + 290 crossval):**
- api.test.ts: 4 new in Phase 6 — Loader re-exports are all defined:
  - shape returns a regular Array (not TypedArray)
  - strides returns a regular Array (not TypedArray)
  - toF64Array returns a regular Array (not TypedArray)
  - tolistFlat returns a regular Array (not TypedArray)

**Modified files:**
- `crates/wasm/Cargo.toml` — Re-added `js-sys = "0.3"` dependency
- `crates/wasm/src/lib.rs` — Changed `shape()`, `strides()`, `tolist_flat_js()`, `to_f64_array()` to return `js_sys::Array` instead of `Vec<T>`
- `tests/spec/api.test.ts` — Added 4 return-type compatibility tests

Test counts: 563 Rust + 1217 JS (853 spec + 74 gold + 290 crossval) = 1780 total. All green.

### 6.10 Phase 6 Audit v6

**Bugs found and fixed (2):**

1. **Release `test` jobs lack `index.js` platform loader generation** (release.yml): The `test` job downloads pre-built `.node` binaries from the build matrix but never generates the `index.js` platform detection loader. The loader in `js/loader.ts` tries `require(join(_projectRoot, 'index.js'))` — but this file is gitignored and only created by `napi build` or `napi prepublish`. Since the Wasm artifact is also not downloaded in native test jobs, both tiers fail and the tests would crash with "Failed to load ndarx binding." Fixed by adding `npx napi prepublish --skip-gh-release` step before TypeScript build in the `test` job (matching the existing step in the `publish` job).

2. **`tier is "native"` test will fail on Wasm tier CI job** (api.test.ts): The test hardcoded `expect(tier).toBe('native')`, but the `test-wasm` job (added in audit v3) runs the full test suite against the Wasm tier where `tier` is `'wasm'`. This test would fail in CI every release. Changed to `expect(['native', 'wasm']).toContain(tier)` so both tiers are accepted, matching the existing second test in the same describe block.

**Modified files:**
- `.github/workflows/release.yml` — Added `npx napi prepublish --skip-gh-release` step in the `test` job before TypeScript build
- `tests/spec/api.test.ts` — Changed tier assertion from hardcoded `'native'` to accept both valid values

Test counts unchanged: 563 Rust + 1217 JS (853 spec + 74 gold + 290 crossval) = 1780 total. All green.

### 6.11 Phase 6 Audit v7

**Bug found and fixed (1):**

1. **`test:gold` npm script has wrong path** (package.json): The script `"test:gold": "vitest run tests/spec/gold"` pointed to a non-existent directory. Gold tests are at `tests/gold/`, not `tests/spec/gold`. The script silently ran zero tests and reported success — masking any gold test regressions when run standalone. Fixed to `"test:gold": "vitest run tests/gold/"`.

**Cleanup:**
- Removed unnecessary `benchmarks/.gitkeep` — the directory now has 6 real benchmark files.

**New JS tests added (10 new, 1227 total — 863 spec + 74 gold + 290 crossval):**
- api.test.ts: 10 new in 1 new describe block:
  - Phase 6 — Return type contracts (cross-tier safety) (10): shape elements are plain numbers, strides elements are plain numbers, tolistFlat elements are plain numbers, toF64Array elements are plain numbers, size returns plain number, nbytes returns plain number, item returns plain number, sumAll returns plain number, fromFloat64Array accepts TypedArray input, fromInt32Array accepts TypedArray input

**Modified files:**
- `package.json` — Fixed `test:gold` script path from `tests/spec/gold` to `tests/gold/`
- `benchmarks/.gitkeep` — Removed (unnecessary with real benchmark files present)
- `tests/spec/api.test.ts` — Added 10 cross-tier return type contract tests

Test counts: 563 Rust + 1227 JS (863 spec + 74 gold + 290 crossval) = 1790 total. All green.
