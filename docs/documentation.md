# ndarx Developer Documentation

**ndarx** is an alpha-candidate dense numerical array library for Node.js with familiar NumPy semantics. It combines a Rust core, a napi-rs native adapter, a Node-targeted Wasm adapter, a narrow supported TypeScript facade, and a broad explicitly experimental compatibility layer.

## Current product contract and document authority

This manual accumulated implementation notes and historical phase material during the original prototype sprint. It is useful for finding code and understanding intended behavior, but not every older completion, performance, or compatibility statement is a current guarantee.

Use the documentation in this order:

1. [`PRODUCT.md`](../PRODUCT.md) defines the `v0.1` user, runtime, dtype and API support contract, non-goals, compatibility language, and alpha gates.
2. [`ROADMAP.md`](../ROADMAP.md) records the current alpha-to-beta execution plan, dependencies, and release gates.
3. [`runtime-support.md`](runtime-support.md) owns the exact Node, OS, architecture, glibc, and musl alpha matrix.
4. [`plan.md`](../plan.md) contains the recovery audit and detailed rationale.
5. [`docs/compatibility.md`](compatibility.md) defines the evidence policy, and [`docs/tier1-compatibility.json`](tier1-compatibility.json) records the validated Tier-1 claims.
6. This manual documents implementation surfaces and known behavior.
7. Generated compatibility and performance reports are inventories and measurements, not product guarantees.

The checked-in NumPy oracle is pinned to **NumPy 2.2.6**. This identifies the version used to generate the cross-validation fixtures; it does not imply complete compatibility with that NumPy release.

The broad prototype API is experimental. Tier-1 support is intentionally limited to the operation families and dtypes in `PRODUCT.md`, and an API is considered NumPy-compatible only when its supported behavior has direct mapped evidence.

> **Legacy import rule:** unless a section is explicitly identified as part of
> the generated alpha reference, its code samples describe the broad prototype
> and must be read as imports from `ndarx/experimental`, even where an older
> snippet still says `ndarx`. The supported root is documented by
> [`api-reference.md`](api-reference.md), [`getting-started.md`](getting-started.md),
> and the checked examples under [`examples/`](../examples/). This historical
> manual is not an alternative root-export contract; prototype sections will be
> split or archived during beta documentation cleanup.

---

## Table of Contents

- [Current product contract and document authority](#current-product-contract-and-document-authority)

1. [Architecture](#architecture)
2. [Data Types (dtype)](#data-types)
3. [NEP 50 Type Promotion](#nep-50-type-promotion)
4. [Array Creation](#array-creation)
5. [Sorting & Searching](#sorting--searching)
6. [Concatenation & Stacking](#concatenation--stacking)
7. [Array Properties](#array-properties)
8. [Array Methods](#array-methods)
9. [Elementwise Operations (Ufuncs)](#elementwise-operations-ufuncs)
10. [Reductions](#reductions)
11. [Linear Algebra](#linear-algebra)
12. [Indexing & Slicing](#indexing--slicing)
13. [Memory Model](#memory-model)
14. [JS/TS API Layer](#jsts-api-layer--feels-like-numpy)
15. [Packaging, Distribution & CI/CD](releasing.md)
16. [Known Deviations from NumPy](#known-deviations-from-numpy)
17. [Testing Infrastructure](#testing-infrastructure)
18. [Build & Development](#build--development)
19. [P2 Completion Additions](#p2-completion-additions)
20. [NumPy Migration Guide](#numpy-migration-guide)
21. [Performance Caveats & Tier Behavior](#performance-caveats--tier-behavior)
22. [NumPy Compatibility Reference](#numpy-compatibility-reference)

---

## Architecture

### Layers

```text
TypeScript public facade and dispatch (`js/`)
  |-- napi-rs native adapter (`src/`) -> Rust core (`crates/core/`)
  |-- Node.js Wasm adapter (`crates/wasm/`) -> Rust core
  `-- experimental JavaScript orchestration (results rematerialized in the active backend)

Internal/legacy deep imports only: `js/ndarray-lite.ts`
```

- **`crates/core/`** — Rust library (`ndarx-core`) containing shared storage, dtype, indexing, ufunc, reduction, linalg, FFT, and other numerical machinery. It has no Node.js dependency.
- **`src/lib.rs`** — napi-rs binding layer for the native addon. It is a substantial adapter and dispatch surface, not only type conversion.
- **`crates/wasm/`** — wasm-bindgen adapter built specifically for the Node.js target.
- **`js/ndarray-lite.ts`** — quarantined JavaScript/Float64Array implementation retained for internal tests and legacy deep imports; public calls do not return it.
- **`js/p2-core.ts` and related modules** — long-tail JavaScript implementations, fallback
  algorithms, and experimental compatibility stubs; characterized domains such as I/O live in
  their dedicated `p2-*` owners while `p2-core.ts` preserves deep-import compatibility.
- **`js/loader.ts`** — native-first loader with a Node.js Wasm fallback.

### Key Design Decisions

- **The supported root has one exact facade identity across backends.** Each supported result is a proxy over a fresh blank target, with one shared null-rooted 23-member prototype of receiver-sensitive methods and getters. The non-constructible `NdArray` token recognizes only facade proxies. Native and Wasm classes remain private receivers, and the experimental entry exposes their broader behavior explicitly.
- **Raw backend identity is capability-based.** The loader records genuine binding and verified method results in a private `WeakSet`, captures the backend getters and methods used by the supported facade before prototype mutation, and invokes them only on trusted receivers. A forged prototype or mutable `instanceof` result is not a supported array brand.
- **Supported inputs have one-read dispatch semantics.** Nested data, shapes, indices, options, and join pairs are detached into plain snapshots before validation and backend use, so changing getters cannot produce native/Wasm coercion drift or validation/use mismatches.
- **Public error normalization is fail-safe.** Native, Wasm, JavaScript, and validation failures become `NdarxError`; hostile `message` or `code` accessors and unprintable thrown values are handled without leaking a secondary exception.
- **Byte-based strides internally.** The Rust core uses byte strides (matching NumPy's internal convention). The JS API exposes **element-based strides** (bytes ÷ itemsize) for ergonomics.
- **Shared native views use lock-mediated storage.** Arrays share
  `Arc<SharedBuffer>` handles whose bytes are protected by a mutex. JavaScript
  typed-array inputs are copied and native storage is not exposed as a
  persistent JS view. Updated fresh binary and binary `out=` paths acquire
  distinct storage in storage-ID order; a binary source is snapshotted only
  when it aliases the destination. Integer and in-place fallbacks retain their
  documented private-result or snapshot strategy. See
  [`storage-invariants.md`](storage-invariants.md).
- **Wasm means Node.js fallback.** The current build uses `wasm-pack --target nodejs`; browser portability is not part of `v0.1`.
- **NumPy 2.2.6 is the fixture oracle.** Compatibility is asserted only for directly evidenced behavior, not for an entire NumPy version or namespace.

### Dispatch & Promotion Internals

- **Centralized JS dispatch policy:** `js/dispatch-policy.ts` keeps every public Lite-result threshold disabled. Re-enabling one requires the native/Wasm identity, metadata, bounds, storage, and parity contracts to remain green.
- **Legacy promotion boundary:** JS wrappers still accept a directly imported `NdArrayLite` through `promote()` / `promoteAll()`, but public conversions and view helpers promote before returning, and `out=` copy-back remains an explicit ownership boundary.
- **Backend materialization:** public JS fallback computations construct their result through the selected backend; they do not return JS-owned array wrappers.
- **Immutable public metadata:** the supported facade freezes and caches shape/stride snapshots without modifying the shared raw backend prototype, while shared receiver-sensitive accessors read through loader-captured backend getters and value-export methods return detached storage copies.
- **Codec safety boundary:** core codec includes `decode_element_safe` for non-panicking decode on malformed input.

---

## Data Types

The prototype recognizes 14 dtype labels and allocates the following storage widths. Recognition and storage are not equivalent to complete arithmetic or NumPy parity.

| Category  | Types                                | Sizes (bytes)      |
|-----------|--------------------------------------|--------------------|
| Boolean   | `bool`                               | 1                  |
| Signed    | `int8`, `int16`, `int32`, `int64`    | 1, 2, 4, 8         |
| Unsigned  | `uint8`, `uint16`, `uint32`, `uint64`| 1, 2, 4, 8         |
| Float     | `float16`, `float32`, `float64`      | 2, 4, 8            |
| Complex   | `complex64`, `complex128`            | 8, 16              |

The supported alpha inventory is role-based rather than Cartesian: `bool`,
`int32`, `uint8`, `uint32`, `float32`, and `float64` each have at least one
recorded role, while the exact accepted dtype for every operation is listed in
[`tier1-compatibility.json`](tier1-compatibility.json). In particular, the
current compute-heavy arithmetic and reduction surface is primarily float64;
membership in the inventory does not make a dtype valid for every operation.

The broader `v0.1` target remains:

- supported target: `bool`, `int8`, `int16`, `int32`, `uint8`, `uint16`, `uint32`, `float32`, and `float64`;
- experimental: `float16`, `int64`, and `uint64`, pending direct promotion and scalar round-trip evidence; and
- not Tier-1 arithmetic: `complex64` and `complex128`, pending a coherent JavaScript scalar, codec, ufunc, reduction, FFT, and linalg model.

JavaScript `number` cannot exactly represent every `int64` or `uint64` value. Do not claim exact 64-bit integer scalar round-tripping until the public `BigInt`/`number` contract is explicit and tested.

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

### `array(data, dtype?)`

Primary NumPy-style constructor. Accepts nested JS arrays or a scalar.

```typescript
import { array } from 'ndarx';

const a = array([[1, 2, 3], [4, 5, 6]]);              // shape [2, 3], float64
const b = array([[10, 20], [30, 40]], 'int32');       // shape [2, 2], int32
const c = array(42);                                    // 0-d scalar
```

Backward-compatible legacy form `array(flatData, shape, dtype?)` is still supported.

### `arrayFromFlat(data, shape, dtype?)`

Explicit low-level flat constructor with shape.

```typescript
import { arrayFromFlat } from 'ndarx';

const a = arrayFromFlat([1, 2, 3, 4, 5, 6], [2, 3]);  // shape [2, 3], float64
const b = arrayFromFlat([10, 20, 30], [3], 'int32');  // 1-D int32
const c = arrayFromFlat([42], []);                     // 0-d scalar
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

### `eye(n, m?, k?, dtype?)`

Create a 2-D identity matrix or rectangular matrix with ones on a diagonal.

```typescript
import { eye } from 'ndarx';

const I = eye(3);                   // 3×3 identity, float64
const R = eye(3, 4);               // 3×4 with ones on main diagonal
const K = eye(3, undefined, 1);    // 3×3 with ones on superdiagonal
```

### `diag(a, k?)`

Extract a diagonal or construct a diagonal matrix.

```typescript
import { diag, array } from 'ndarx';

// 1-D → 2-D: construct diagonal matrix
diag(array([1, 2, 3], [3]));        // 3×3 diagonal matrix
diag(array([1, 2], [2]), 1);       // 3×3 with [1,2] on superdiagonal

// 2-D → 1-D: extract diagonal
const m = array([1,2,3,4,5,6,7,8,9], [3, 3]);
diag(m);                            // [1, 5, 9] main diagonal
diag(m, 1);                        // [2, 6] superdiagonal
```

### `tril(a, k?)` / `triu(a, k?)`

Lower/upper triangle of a matrix.

```typescript
import { tril, triu, array } from 'ndarx';

const m = array([1,2,3,4,5,6,7,8,9], [3, 3]);
tril(m);     // lower triangle (zeros above main diagonal)
triu(m);     // upper triangle (zeros below main diagonal)
tril(m, 1);  // include one diagonal above main
```

---

## Sorting & Searching

### `sort(a, opts?)`

Sort an array along an axis (or flattened). Returns a new sorted array.

NaN values are sorted to the end (matching NumPy behavior). Uses IEEE 754 total ordering.

```typescript
import { sort, array } from 'ndarx';

sort(array([3, 1, 4, 1, 5], [5]));                    // [1, 1, 3, 4, 5]
sort(array([3, 1, 2, 6, 4, 5], [2, 3]), { axis: 1 }); // sort each row
sort(array([NaN, 2, 1, NaN, 3], [5]));                 // [1, 2, 3, NaN, NaN]
```

### `argsort(a, opts?)`

Return the indices that would sort an array. NaN values are placed at the end (matching NumPy).

```typescript
import { argsort, array } from 'ndarx';

argsort(array([3, 1, 2], [3]));  // [1, 2, 0]
```

### `searchsorted(a, v, side?, sorter?)`

Binary search in a sorted 1-D array. Returns indices where values should be inserted. The output shape matches `v`'s shape (including 0-d scalar output for scalar input).

```typescript
import { searchsorted, array } from 'ndarx';

const a = array([1, 2, 3, 4, 5, 6], [6]);
const v = array([2.5, 0, 5.5], [3]);
searchsorted(a, v, 'left');   // [2, 0, 5]
searchsorted(a, v, 'right');  // [2, 0, 5]
searchsorted(array([30, 10, 20]), array([15, 25]), 'left', [1, 2, 0]); // [1, 2]
```

`side` must be `'left'` or `'right'`; other values throw a `ValueError`.

---

## Concatenation & Stacking

All concatenation and stacking functions perform dtype promotion across inputs (following NEP 50 rules). For example, concatenating an `int32` array with a `float64` array produces a `float64` result.

### `concatenate(arrays, opts?)`

Join arrays along an existing axis.

```typescript
import { concatenate, array } from 'ndarx';

const a = array([1, 2, 3], [3]);
const b = array([4, 5], [2]);
concatenate([a, b]);                              // [1, 2, 3, 4, 5]

const m1 = array([1,2,3,4], [2, 2]);
const m2 = array([5,6,7,8], [2, 2]);
concatenate([m1, m2], { axis: 0 });              // shape [4, 2]
concatenate([m1, m2], { axis: 1 });              // shape [2, 4]
```

### `stack(arrays, opts?)`

Stack arrays along a new axis.

```typescript
import { stack, array } from 'ndarx';

const a = array([1, 2, 3], [3]);
const b = array([4, 5, 6], [3]);
stack([a, b]);                    // shape [2, 3]
stack([a, b], { axis: 1 });      // shape [3, 2]
```

### `vstack(arrays)` / `hstack(arrays)`

Vertical (row-wise) and horizontal (column-wise) stacking.

```typescript
import { vstack, hstack, array } from 'ndarx';

const a = array([1, 2, 3], [3]);
const b = array([4, 5, 6], [3]);
vstack([a, b]);  // shape [2, 3]
hstack([a, b]);  // shape [6]
```

### `split(a, indices, opts?)` / `splitEqual(a, sections, opts?)`

Split an array into sub-arrays.

```typescript
import { split, splitEqual, array } from 'ndarx';

const a = array([1,2,3,4,5,6], [6]);
split(a, [2, 4]);          // [[1,2], [3,4], [5,6]]
splitEqual(a, 3);           // [[1,2], [3,4], [5,6]]
```

Split outputs are storage-sharing views. The core does not decode and re-encode their elements, so exact integer and complex bit patterns are preserved.

---

## Array Properties

| Property     | Type       | Description                                      |
|-------------|------------|--------------------------------------------------|
| `shape`     | `number[]` | Dimensions of the array                          |
| `strides`   | `number[]` | Element-based strides (not byte strides)         |
| `ndim`      | `number`   | Number of dimensions (`shape.length`)            |
| `size`      | `number`   | Total number of elements                         |
| `nbytes`    | `number`   | Total bytes (`size × dtype.itemsize`)            |
| `itemSize`  | `number`   | Bytes per element for the current dtype          |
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

Returns a view with the given shape when the array is C-contiguous. If the array is not C-contiguous (e.g. a transpose or non-contiguous slice), it is first copied to C order, then reshaped — no error is thrown.

```typescript
const a = arange(12);
const b = a.reshape([3, 4]);     // 3×4 view (C-contiguous → view)
const c = a.reshape([6, -1]);    // [6, 2] — -1 infers the dimension
const d = zeros([]).reshape([1]); // 0-d to 1-d
const e = zeros([1]).reshape([]); // 1-d to 0-d

// Non-contiguous: copies to C order first
const t = a.reshape([3, 4]).T;   // F-contiguous view
const r = t.reshape([12]);       // copies → new C-contiguous array
r.sharesMemory(a);               // false (copy was made)
```

Rules:
- Total elements must be preserved
- At most one `-1` dimension (inferred)
- Non-C-contiguous arrays are copied to C order before reshaping (no error; check `sharesMemory` if a view is required)
- Multiple `-1` or indivisible sizes throw errors
- For zero-size arrays with `-1`, inference works when the known dimensions have a nonzero product (for example, `zeros([0]).reshape([-1, 3])` → `[0, 3]`). A zero known dimension makes inference ambiguous, so shapes such as `[0, -1]` are rejected.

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

a.getItem('0:2, 1:3');      // shape [2, 2]: [[2,3],[5,6]]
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

a.take([2, 0], 0);     // shape [2, 3]: rows 2 and 0
a.take([2, 0], 1);     // shape [3, 2]: columns 2 and 0
a.take([2, 0], -1);    // negative axis supported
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

### `mayShareMemory(other)`

Conservative overlap probe similar to NumPy's `np.may_share_memory`. Returns `true` when overlap is possible, and `false` only when overlap is impossible.

```typescript
const a = arange(10);
const left = a.getItem('0:5');
const right = a.getItem('5:10');

left.sharesMemory(right);    // true  — same backing buffer
left.mayShareMemory(right);  // false — byte ranges are disjoint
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

### Out-parameter ufuncs

The `*Into` functions write results into a pre-allocated output array, avoiding allocation overhead in hot loops (analogous to NumPy's `out=` parameter):

| Function | Operation |
|----------|-----------|
| `addInto(a, b, out)` | `out = a + b` |
| `subtractInto(a, b, out)` | `out = a - b` |
| `multiplyInto(a, b, out)` | `out = a * b` |
| `divideInto(a, b, out)` | `out = a / b` |

For convenience, the JS API also supports NumPy-style options on binary ufuncs:

```typescript
add(a, b, { out });
subtract(a, b, { out });
multiply(a, b, { out });
divide(a, b, { out });
```

Both binary and unary ufunc wrappers also accept `{ pooled: true }` to reuse internal output buffers for repeated same-shape calls.

```typescript
import { addInto, zeros, array } from 'ndarx';

const a = array([1, 2, 3], [3]);
const b = array([4, 5, 6], [3]);
const out = zeros([3]);
addInto(a, b, out);  // out is now [5, 7, 9], with no new result-array allocation
```

When pooling is enabled, the pooled output dtype always matches the computed result dtype (for example: `negative(bool) -> int8`, `sqrt(int32) -> float64`).

Requirements: `out` must be writeable, have the correct promoted dtype, and
have a shape that matches the broadcast result of `a` and `b`. C-contiguous
and non-contiguous views are both supported. A `TypeError` is thrown if dtype
compatibility fails. Binary non-integer `out=` locks distinct source and
destination storage in storage-ID order and snapshots only sources that share
the destination allocation; exact-integer paths compute a private result and
then perform an ordered destination copy. Unary `out=` still snapshots its
input before destination locking. These strategies preserve deterministic
read-before-write behavior for same-object and overlapping base/view calls.
`NdArrayLite.toNative()` returns an independent native copy; when a Lite array
is used as `out`, binary and unary wrappers explicitly copy the completed
result back instead of relying on write-through native storage.

### In-place ufunc methods

NdArray instances expose in-place methods that mutate the array directly:

| Method | Operation |
|--------|-----------|
| `a.addInPlace(b)` | `a += b` |
| `a.subtractInPlace(b)` | `a -= b` |
| `a.multiplyInPlace(b)` | `a *= b` |
| `a.divideInPlace(b)` | `a /= b` |
| `a.addScalarInPlace(s)` | `a += s` |
| `a.subtractScalarInPlace(s)` | `a -= s` |
| `a.multiplyScalarInPlace(s)` | `a *= s` |
| `a.divideScalarInPlace(s)` | `a /= s` |

```typescript
const a = array([1, 2, 3], [3], 'float64');
a.addScalarInPlace(10);  // a is now [11, 12, 13] — no new array allocated
```

Requirements: the array must be writeable, and the result dtype must match the array's dtype (no implicit upcasting). For array–array in-place ops, the operand must be broadcastable to the array's shape. Non-integer operands are snapshotted before mutation; exact-integer operations compute a complete private result before the destination copy. Same-object and overlapping-view calls therefore retain read-before-write semantics.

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

### Phase 3 ufunc long-tail additions

The following NumPy-style helpers are also available as free functions:

- Fast unary wrappers: `positive`, `reciprocal`, `exp2`, `arcsinh`/`asinh`, `arccosh`/`acosh`, `arctanh`/`atanh`, `copysign`, `trunc`, `fix`, `rint`, `sinc`
- Stable pairwise log helpers: `logaddexp(a, b)`, `logaddexp2(a, b)`
- Floating-point decomposition/helpers: `frexp(a) -> [mantissa, exponent]`, `ldexp(mantissa, exponent)`, `nextafter(a, b)`, `spacing(a)`
- Integer/numeric helpers: `gcd(a, b)`, `lcm(a, b)`, `floor_divide(a, b)`, `float_power(a, b)`, `modf(a) -> [frac, int]`, `divmod(a, b) -> [quot, rem]`
- Complex accessors/helpers: `real(x)`, `imag(x)`, `conj(x)`, `conjugate(x)`

All of these follow the same broadcasting model as other ufunc helpers.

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

Axis variants: `.nansumAxis(axis, keepdims?)`, `.nanmeanAxis(axis, keepdims?)`, `.nanminAxis(axis, keepdims?)`, `.nanmaxAxis(axis, keepdims?)` where `axis` can be a single integer or an axis tuple (`number[]`).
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

### Axis reductions (reduce along one or more axes → array)

| Method | Signature | Result dtype |
|--------|-----------|----------------------------|
| `.sumAxis(axis, keepdims?)` | → `NdArray` | int→int64, uint→uint64, else same |
| `.meanAxis(axis, keepdims?)` | → `NdArray` | always `float64` |
| `.minAxis(axis, keepdims?)` | → `NdArray` | same as input |
| `.maxAxis(axis, keepdims?)` | → `NdArray` | same as input |
| `.argminAxis(axis, keepdims?)` | → `NdArray` | `int64` |
| `.argmaxAxis(axis, keepdims?)` | → `NdArray` | `int64` |
| `.prodAxis(axis, keepdims?)` | → `NdArray` | int→int64, uint→uint64, else same |

`axis` accepts:
- a single integer (including negatives, e.g. `-1` for last axis)
- an axis tuple (`number[]`) for multi-axis reduction
- an empty tuple (`[]`) for a no-op reduction shape-wise while still applying reduction dtype rules

```typescript
const m = array([1,2,3,4,5,6], [2, 3]);
m.sumAxis(0);           // shape [3]: [5, 7, 9]
m.sumAxis(1);           // shape [2]: [6, 15]
m.sumAxis(0, true);     // shape [1, 3]: [[5, 7, 9]] (keepdims)
m.meanAxis(1);          // shape [2]: [2, 5]
m.argminAxis(1);        // shape [2]: [0, 0]

const t = arange(24).reshape([2, 3, 4]);
t.sumAxis([0, 2]);        // shape [3]
t.meanAxis([0, 2], true); // shape [1, 3, 1]
```

### Statistical methods (P2-C)

| Method | Signature | Description |
|--------|-----------|-------------|
| `.varAll(ddof?)` | → `number` | Variance of all elements |
| `.stdAll(ddof?)` | → `number` | Standard deviation of all elements |
| `.varAxis(axis, ddof?, keepdims?)` | → `NdArray` | Variance along an axis |
| `.stdAxis(axis, ddof?, keepdims?)` | → `NdArray` | Std dev along an axis |
| `.cumsum(axis?)` | → `NdArray` | Cumulative sum (flat or along axis) |
| `.cumprod(axis?)` | → `NdArray` | Cumulative product (flat or along axis) |
| `.medianAll()` | → `number` | Median of all elements |

`ddof` = degrees of freedom correction: 0 = population variance (default, matches NumPy), 1 = sample variance.

```typescript
const a = array([1, 2, 3, 4, 5], [5]);
a.varAll();         // 2.0  (population variance)
a.varAll(1);        // 2.5  (sample variance)
a.stdAll();         // √2 ≈ 1.414
a.cumsum();         // [1, 3, 6, 10, 15]
a.cumprod();        // [1, 2, 6, 24, 120]
a.medianAll();      // 3.0

const m = array([1,2,3,4,5,6], [2, 3]);
m.cumsum(1);        // cumsum along axis 1
m.varAxis(0);       // variance along axis 0
```

Free function variants are also available: `variance(a, opts?)`, `std(a, opts?)`, `cumsum(a, opts?)`, `cumprod(a, opts?)`, `median(a)`.

---

## Linear Algebra

GEMM dispatch uses OpenBLAS when that feature is built, otherwise faer when
enabled, and otherwise the portable `matrixmultiply` kernel. An MKL-only build
still uses `matrixmultiply` for matmul; MKL remains a decomposition backend.

### `dot(a, b)`

NumPy-style dot product. The dimensional cases below are implemented, but compatibility support is
limited to the cases and dtypes mapped in [`tier1-compatibility.json`](tier1-compatibility.json):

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

**Dtype promotion:** `dot`/`matmul` preserve the ndarx-promoted operand dtype. NumPy parity is
claimed only for evidence-mapped cases. Examples: `int32 @ int32 -> int32`,
`bool @ bool -> bool`, `float32 @ float64 -> float64`.

**Integer overflow semantics:** integer outputs use wrapping arithmetic (NumPy-style fixed-width behavior). Example: `int32([50000,50000]) @ int32([50000,50000]) -> 705032704` (wraps modulo `2^32`).

### `matmul(a, b)`

NumPy-style matrix product (`@` operator). It matches `dot` for 1-D and 2-D cases and also
supports N-D batched matmul with broadcasting on batch dimensions; the supported compatibility
scope remains the evidence mapped in the Tier-1 manifest.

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

### Additional top-level linear algebra helpers

These helpers are available both at the top level and under `linalg.*`:

- `outer(a, b)` / `linalg.outer(a, b)`
- `tensordot(a, b, axes?)` / `linalg.tensordot(a, b, axes?)`
- `kron(a, b)` / `linalg.kron(a, b)`
- `cross(a, b)` / `linalg.cross(a, b)`

### `linalg` namespace (P2-A)

The `linalg` namespace provides NumPy-inspired linear algebra routines backed by the `nalgebra`
crate (pure Rust, no external LAPACK dependency). Each routine is compatibility-supported only for
the arguments, shapes, and dtypes linked from the Tier-1 manifest; the broader namespace remains
experimental.

#### `linalg.solve(a, b)`

Solve a linear system `Ax = b`. `a` must be square. `b` can be 1-D or 2-D.

```typescript
import { linalg, array } from 'ndarx';

const A = array([2,1, 1,3], [2, 2]);
const b = array([5, 7], [2]);
linalg.solve(A, b);   // [1.6, 1.8]
```

#### `linalg.inv(a)`

Compute the matrix inverse. Throws for singular matrices.

```typescript
linalg.inv(array([1,2, 3,4], [2, 2]));  // [[-2, 1], [1.5, -0.5]]
```

#### `linalg.det(a)`

Compute the determinant of a square matrix.

```typescript
linalg.det(array([1,2, 3,4], [2, 2]));  // -2
```

#### `linalg.norm(a, ord?)`

Compute vector or matrix norm.

| Input | `ord` | Result |
|-------|-------|--------|
| 1-D | `undefined`/`"2"` | Euclidean (L2) norm |
| 1-D | `"1"` | Sum of absolute values |
| 1-D | `"inf"` | Max absolute value |
| 2-D | `undefined`/`"fro"` | Frobenius norm |
| 2-D | `"1"` | Max absolute column sum |
| 2-D | `"inf"` | Max absolute row sum |

```typescript
linalg.norm(array([3, 4], [2]));         // 5.0
linalg.norm(array([3, 4], [2]), '1');    // 7.0
```

#### `linalg.svd(a)`

Singular Value Decomposition. Returns `[u, s, vh]` where `a ≈ u @ diag(s) @ vh`.

```typescript
const [u, s, vh] = linalg.svd(array([1,0,0, 0,1,0], [2, 3]));
// u: shape [2,2], s: shape [2], vh: shape [2,3]
```

#### `linalg.qr(a)`

QR decomposition. Returns `[q, r]` where `a = q @ r`.

```typescript
const [q, r] = linalg.qr(array([1,2, 3,4], [2, 2]));
```

#### `linalg.cholesky(a)`

Cholesky decomposition. Returns lower-triangular `L` where `a = L @ L^T`. Input must be symmetric positive-definite.

```typescript
linalg.cholesky(array([4,2, 2,3], [2, 2]));  // lower triangular L
```

#### `linalg.lstsq(a, b)`

Least-squares solution to `Ax = b`. Works for over- and under-determined systems (SVD-based). The SVD singular-value threshold follows NumPy's default: `max(M, N) * eps * max_sv`.

```typescript
// Fit y = 2x + 1 to points (0,1), (1,3), (2,5)
const A = array([0,1, 1,1, 2,1], [3, 2]);
const b = array([1, 3, 5], [3]);
linalg.lstsq(A, b);  // [2.0, 1.0]
```

#### `linalg.pinv(a)`

Moore-Penrose pseudoinverse via SVD.

#### `linalg.matrix_rank(a, tol?)`

Compute the numerical rank of a matrix using SVD. Returns a number.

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

The native representation makes shared mutation explicit in the storage type. JavaScript typed-array boundaries copy, and raw native byte slices or pointers are not exposed through the safe public core API. Changes to shared mutation, pooling, or raw exposure still require updating [`storage-invariants.md`](storage-invariants.md) and its focused tests.

```
NdArray {
  buffer: Arc<SharedBuffer>, // Shared; Mutex<Vec<u8>> protects bytes
  shape: Vec<usize>,
  strides: Vec<isize>,    // Byte strides (can be negative)
  offset: usize,          // Byte offset into buffer
  dtype: DType,
  flags: ArrayFlags,
}
```

- **Owned arrays** (`owns_data = true`): Created by `zeros`, `ones`, `array`, `arange`, and related constructors.
- **Views** (`owns_data = false`): Created by `transpose`, `reshape` when possible, and slicing. They share the same `SharedBuffer`, so completed mutations are visible through aliases. The final surviving handle returns the byte allocation to the pool, even when that handle is a view.
- **Read/write access:** Core-only guards keep byte slices scoped to one operation. Snapshot-based mutation paths finish input copies before taking a write guard. Exact-integer read-only kernels reuse one guard for shared storage or acquire distinct guards by storage ID; exact-integer in-place/`out=` kernels compute a private result and copy it under the same ordering. Both strategies prevent recursive locks, cross-thread lock-order cycles, and partial mutation on recoverable compute errors.
- **Threading:** `NdArray` is `Send + Sync`; correctness does not rely on a single-threaded JavaScript runtime.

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

## JS/TS API Layer — "Feels Like NumPy"

### Free Function Reductions (Options Object Pattern)

All reductions are available as free functions with an options object matching NumPy's keyword arguments:

```ts
import { sum, mean, min, max, prod, argmin, argmax } from 'ndarx';

sum(a);                              // full reduction → number
sum(a, { axis: 0 });                 // axis reduction → NdArray
sum(a, { axis: 1, keepdims: true }); // keepdims
sum(a, { axis: [0, 2] });            // multi-axis reduction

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
- `where_` is historical ndarx API naming retained for existing callers; `where` is not a JavaScript reserved word.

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

### `tolist()` - Nested JS Arrays

```ts
import { array, tolist } from 'ndarx';

const a = array([[1, 2, 3], [4, 5, 6]]);
a.tolist();                  // [[1,2,3],[4,5,6]]
tolist(a);                   // convenience wrapper, same result
const s = array(42);
s.tolist();                  // 42 (number)
```

- `NdArray.prototype.tolist()` is the primary NumPy-style method.
- Free `tolist(a)` remains as a convenience wrapper.
- 0-d -> `number`, 1-d -> `number[]`, 2-d -> `number[][]`, N-d -> recursively nested.
- Nested container creation is preflighted against the temporary JS staging limit, including
  zero-element shapes with very large metadata-only dimensions.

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

### `arrayNested` - Compatibility Alias

```ts
import { arrayNested } from 'ndarx';

arrayNested([[1, 2, 3], [4, 5, 6]]);           // shape [2, 3], float64
arrayNested([[1, 2], [3, 4]], 'int32');         // shape [2, 2], int32
arrayNested(42);                                 // 0-d scalar
```

- `arrayNested(data, dtype?)` is kept for backwards compatibility.
- Prefer `array(data, dtype?)` for new code.
- `inferShapeAndFlatten(data)` is also exported for manual use.

### Free Function Statistics

```ts
import { variance, std, cumsum, cumprod, median } from 'ndarx';

variance(a);                          // population variance (ddof=0)
variance(a, { ddof: 1 });            // sample variance
variance(a, { axis: 0 });            // axis variance → NdArray
std(a);                               // population std (ddof=0)
std(a, { axis: 1, keepdims: true }); // axis std with keepdims
cumsum(a);                            // cumulative sum (flattened)
cumsum(a, { axis: 0 });              // cumulative sum along axis 0
cumprod(a);                           // cumulative product (flattened)
cumprod(a, { axis: 1 });             // cumulative product along axis 1
median(a);                            // median of all elements → number
```

- `variance` and `std` accept a `ddof` parameter (degrees of freedom correction, default 0).
- `cumsum` and `cumprod` return a new NdArray; when `axis` is omitted the array is flattened first. The output dtype matches the input dtype (e.g., an `int32` cumsum returns `int32`).
- `median` always returns a scalar (`number`).

### Free Function Sorting & Searching

```ts
import { sort, argsort, searchsorted, partition, argpartition, lexsort } from 'ndarx';

sort(a);                  // sort flattened → 1-D NdArray
sort(a, { axis: 0 });    // sort along axis 0
argsort(a);               // indices that would sort (flattened)
argsort(a, { axis: -1 }); // argsort along last axis
searchsorted(a, v);       // left-insertion index
searchsorted(a, v, 'right'); // right-insertion index
partition(a, 2);          // flattened partition (1-D output)
argpartition(a, 2);       // indices for flattened partition
lexsort([k1, k2]);        // indirect stable sort (last key is primary)
```

- `sort` **preserves input dtype** (e.g., sorting an `int32` array produces `int32`).
- `argsort` and `searchsorted` always return `float64` (index arrays).
- Negative axis supported for `sort` and `argsort`.
- `searchsorted` handles NaN correctly: NaN values sort to the end of the array.
- `partition` and `argpartition` currently operate on flattened data and return 1-D arrays.

### Free Function Concatenation & Stacking

```ts
import { concatenate, stack, vstack, hstack, split, splitEqual } from 'ndarx';

concatenate([a, b], 0);        // join along axis 0
concatenate([a, b, c], 1);     // join along axis 1
concatenate([a, b], -1);       // join along last axis (negative axis supported)
stack([a, b]);                  // stack along new axis 0
stack([a, b], 1);               // stack along new axis 1
vstack([a, b]);                 // vertical stack (row-wise)
hstack([a, b]);                 // horizontal stack (column-wise)
split(a, [2, 5], 0);           // split at indices [2, 5] along axis 0
split(a, [1], -1);             // split along last axis
splitEqual(a, 3, 0);           // split into 3 equal parts along axis 0
```

- All concat/split operations support **negative axis** (e.g., `-1` = last axis).
- Output **dtype is preserved** from the first input array (e.g., concatenating `int32` arrays produces `int32`).

### Free Function Creation

```ts
import { eye, diag, tril, triu } from 'ndarx';

eye(3);                         // 3×3 identity matrix (float64)
eye(3, 4);                      // 3×4, ones on main diagonal
eye(3, 4, 1);                   // 3×4, ones on superdiagonal
diag([1, 2, 3]);                // 3×3 diagonal matrix from 1-D
diag(matrix);                   // extract main diagonal from 2-D
tril(matrix);                   // lower triangle
triu(matrix, 1);                // upper triangle, k=1 offset
```

- `diag`, `tril`, and `triu` **preserve the input dtype**.
- `eye` accepts an optional `dtype` parameter (default `float64`).

### Free Function Utilities

```ts
import { reshape, transpose, flatten } from 'ndarx';

reshape(a, [2, 3]);       // same as a.reshape([2, 3])
transpose(a);              // same as a.T
flatten(a);                // same as a.flatten()
```

### `linalg` Namespace

```ts
import { linalg } from 'ndarx';

linalg.solve(A, b);       // solve Ax = b
linalg.inv(A);             // matrix inverse
linalg.det(A);             // determinant → number
linalg.norm(a);            // Frobenius/L2 norm → number
linalg.svd(A);             // [U, S, Vh] singular value decomposition
linalg.qr(A);              // [Q, R] QR factorization
linalg.cholesky(A);        // lower Cholesky factor
linalg.lstsq(A, b);        // least-squares solution
linalg.pinv(A);            // Moore-Penrose pseudo-inverse
linalg.matrix_rank(A);     // numerical rank → number
```

All `linalg` functions accept float64 2-D arrays. SVD returns `[U, S, Vh]` as a 3-element array; QR returns `[Q, R]`.

### Experimental `ExperimentalNdArray` Interface

The broad `ExperimentalNdArray` TypeScript interface (`js/ndarray.ts`) documents the raw backend-facing
contract available from `ndarx/experimental`. `RawNdArray` is an explicit alias for new consumers;
`INdArray` remains only as a compatibility alias in that experimental entrypoint. The supported root
instead exposes the narrower `SupportedNdArray` facade. The experimental contract includes:

- All properties: `shape`, `strides`, `dtype`, `ndim`, `size`, `nbytes`, `T`, `isView`, `isCContiguous`, `isFContiguous`
- Core methods: `reshape`, `copy`, `toString`, `shapeStr`, `item`, `toF64Array`, `flatten`, `astype`
- Slicing/indexing: `sliceAxis`, `indexAxis`, `getItem`, `getItemSpecs`, `booleanMask`, `take`
- Mutation: `setItemScalar`, `setSliceScalar`, `setSliceArray`, `setBooleanMaskScalar`
- Clipping: `clip`
- Memory: `bufferPtr`, `sharesMemory`, `mayShareMemory`
- Statistics: `varAll`, `varAxis`, `stdAll`, `stdAxis`, `cumsum`, `cumprod`, `medianAll`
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
| Rust unit tests     | `crates/core/src/*.rs`       | `cargo test` | Core logic                               |
| JS spec tests       | `tests/spec/*.test.ts`       | vitest       | API-level behaviour and regressions      |
| Gold comparison     | `tests/gold/gold.test.ts`    | vitest       | Selected NumPy fixture comparisons       |
| Cross-validation    | `tests/crossval/*.test.ts`   | vitest       | Selected NumPy fixture comparisons       |

Use test-runner output for current counts. Counts are not compatibility evidence.

### Gold test harness

The gold test harness validates selected ndarx results against checked-in NumPy fixtures:

1. **`tests/gold/generate.py`** — Python script that runs NumPy operations and saves results as `.npy` + `meta.json` fixture pairs.
2. **`tests/harness/npy-reader.ts`** — TypeScript `.npy` file parser that reads NumPy's binary format (v1.0/v2.0).
3. **`tests/gold/gold.test.ts`** — Loads fixtures and compares ndarx output against NumPy, checking shapes, dtypes, and element values with configurable tolerance (`rtol=1e-7`, `atol=1e-14`).

#### Generating fixtures

```bash
python tests/gold/generate.py    # Use the pinned NumPy 2.2.6 environment
```

Fixtures are committed to `tests/gold/fixtures/` so JS tests don't need Python at runtime.

#### Fixture format

```
tests/gold/fixtures/<name>/
├── result.npy    # NumPy binary array data
└── meta.json     # { name, dtype, shape, is_fortran, size, ... }
```

### Cross-validation

The `tests/crossval/` suite executes the checked-in records in `tests/crossval/fixtures.json`, whose `total_cases` field owns the current count. Cases are grouped by category (creation, ufuncs, reductions, broadcasting, indexing, linalg, dtype promotion, weak scalars, NaN/Inf, astype, where/clip, and more). Fixtures are generated by `tests/crossval/generate_crossval.py` with the exact NumPy 2.2.6 environment and committed for review.

Numerical assertions use explicit dtype/context tolerance policy (`allclose`-style):
- exact comparison for integer/bool dtypes,
- dtype-specific base tolerances for float dtypes,
- context scaling for `reduction` and `linalg` style operations.

### Property-based testing

`tests/spec/property.test.ts` uses [fast-check](https://github.com/dubzzz/fast-check) to verify invariants over random inputs:

- **Reshape**: preserves element count, round-trips, `-1` inference
- **Transpose**: double transpose = identity, reverses shape, preserves size, always a view
- **Dtype system**: `isDType` validity, `isIntegerLike` classification
- **Creation**: `zeros` all-zero, `full` fill values, `arange` element count and monotonicity
- **Copy**: independent arrays with same values
- **Indexing fuzz invariants**: randomized `sliceAxis`/`getItem` and `indexAxis`/`getItem` equivalence checks
- **Shape-transform fuzz invariants**: reshape/transpose round-trip and flatten-order preservation

### Running tests

```bash
# All JavaScript tests (spec + gold + property)
npm run test:ci

# Rust core tests
cargo test -p ndarx-core

# Specific test file
npm run test:ci -- tests/spec/creation.test.ts
```

---

## Build & Development

### Prerequisites

- **Rust** (repository-pinned toolchain; see `rust-toolchain.toml`)
- **Node.js** 22.x or 24.x (the only current target majors)
- **Python** + NumPy 2.2.6 for reference fixtures; canonical comparison
  reports additionally require the pinned `threadpoolctl` dependency in
  `benchmarks/requirements-comparison.txt`

### Building

```bash
# Build native binary (debug) and TypeScript
npm run build:debug

# Build native binary (release)
npm run build:rs

# Build TypeScript
npm run build:ts

# Optional Node.js Wasm fallback
npm run build:wasm
```

See [`docs/development.md`](development.md) for the clean-clone and CI-equivalent workflow.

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
│   │   ├── ufunc.rs       # Ufunc engine: binary/unary/compare/in-place/into ops, contiguous fast paths
│   │   ├── reduce.rs      # Reduction engine: sum/mean/min/max/argmin/argmax/prod + nan-aware, contiguous fast paths
│   │   ├── blas.rs        # Linear algebra: dot, matmul (OpenBLAS/faer/matrixmultiply dispatch)
│   │   ├── stats.rs       # Statistical functions: var, std, cumsum, cumprod, median
│   │   ├── creation.rs    # Array creation: eye, diag, tril, triu
│   │   └── concat.rs      # Concatenation: concatenate, stack, vstack, hstack, split
│   └── wasm/src/          # Node-targeted WebAssembly adapter (wasm-bindgen)
│       └── lib.rs         # wasm-bindgen wrapper around ndarx-core
├── src/lib.rs             # napi-rs bindings (native .node addon)
├── js/                    # TypeScript API layer
│   ├── index.ts           # Main entry point, re-exports
│   ├── loader.ts          # Binding loader: native-first, Node-Wasm fallback
│   ├── ndarray-lite.ts    # Internal small-float64 JS implementation
│   ├── p2-core.ts         # Long-tail JS implementation and compatibility barrel
│   ├── p2-array.ts        # Extracted construction/grid experimental domain
│   ├── p2-array-compat.ts # Experimental p2Array namespace compatibility adapter
│   ├── p2-ufunc.ts        # Extracted elementwise/logical/bitwise experimental domain
│   ├── p2-ufunc-internal.ts # Private ufunc broadcast-map helpers
│   ├── p2-stats.ts        # Extracted statistics/reduction experimental domain
│   ├── p2-stats-internal.ts # Private statistics numeric helpers
│   ├── p2-fft.ts          # Extracted FFT/frequency/shift experimental domain
│   ├── p2-linalg.ts       # Extracted linear-algebra/einsum experimental domain
│   ├── p2-linalg-internal.ts # Private linalg numerical fallback helpers
│   ├── p2-io.ts           # Extracted persistence/text-I/O experimental domain
│   ├── p2-random.ts       # Extracted random/Generator experimental domain
│   ├── p2-misc.ts         # Extracted iteration/broadcast/runtime experimental domain
│   ├── p2-misc-internal.ts # Private miscellaneous scalar helpers
│   ├── p2-misc-compat.ts  # Experimental p2Misc compatibility adapter
│   ├── p2-stack.ts        # Extracted experimental stacking/splitting/composition domain
│   ├── ndarray.ts         # Current array interface and wrappers
│   ├── api.ts             # Free functions: reductions, stats, sort, concat, creation, linalg namespace
│   ├── dtypes.ts          # Dtype utilities
│   ├── indexing.ts        # Slice parsing, index helpers
│   └── ufunc.ts           # Ufunc options
├── npm/                   # Per-platform npm packages (optionalDependencies)
│   ├── linux-x64-gnu/     # ndarx-linux-x64-gnu
│   ├── linux-x64-musl/    # ndarx-linux-x64-musl
│   ├── linux-arm64-gnu/   # ndarx-linux-arm64-gnu
│   ├── linux-arm64-musl/  # ndarx-linux-arm64-musl
│   ├── darwin-x64/        # ndarx-darwin-x64
│   ├── darwin-arm64/      # ndarx-darwin-arm64
│   └── win32-x64-msvc/    # ndarx-win32-x64-msvc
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
│   ├── ci.yml             # PR checks
│   ├── release.yml        # Non-publishing retained-artifact rehearsal
│   └── publish-candidate.yml # Exact-artifact protected promotion
├── Cargo.toml             # Rust workspace config
├── package.json           # Node.js project config
├── PRODUCT.md             # Product contract and alpha gates
├── ROADMAP.md             # Current alpha-to-beta execution plan
├── plan.md                # Recovery audit and detailed rationale
└── vitest.config.ts       # Test runner config
```

### Verification suites

Do not maintain a hand-written total here; test counts change and a global count is not compatibility evidence. Obtain current results from the commands themselves:

```bash
npm run test:ci
npm run test:ci:wasm:all
npm run test:rust
```

The checked-in cross-validation fixture document records its current count in `total_cases` and its exact oracle in `numpy_version`. Each record proves only its exercised case; CI regenerates the document with NumPy 2.2.6 and rejects byte drift.

### Coverage

Coverage can be measured with `cargo-llvm-cov` (Rust) and `@vitest/coverage-v8` (JS/TS):

```bash
# Rust
cargo llvm-cov -p ndarx-core --summary-only

# JS/TS (requires @vitest/coverage-v8 matching the installed vitest version)
npx vitest run --coverage --coverage.provider=v8
```

Historical coverage percentages from February 2026 are not a current release gate and have been omitted. Record the toolchain, command, backend, and commit with any new coverage report. High aggregate coverage does not replace focused aliasing, allocation, backend-parity, dtype, layout, error, or package-consumer tests.

---

## P2 Completion Additions

The following APIs were completed in the JS layer (`js/p2.ts`) and loader augmentation (`js/loader.ts`) to close the remaining P2 surface gaps while keeping native/wasm parity.

### New Exports

```typescript
// Sorting/searching completeness
unique(a)
uniqueWithIndices(a)

// Statistics completeness
percentile(a, q, axis?)
quantile(a, q, axis?)
histogram(a, bins?, range?)
corrcoef(x, y?)
cov(m, y?, rowvar?, ddof?)

// Creation completeness
diagflat(a, k?)
tri(n, m?, k?, dtype?)
tile(a, reps)
repeat(a, repeats, axis?)

// Phase 1 convenience layer (array/indexing)
append(a, values, axis?)
delete(a, obj, axis?)
insert(a, obj, values, axis?)
resize(a, newShape)
trim_zeros(filt, trim?)
pad(a, pad_width, mode?, kwargs?)
choose(a, choices, mode?)
place(arr, mask, vals)
put(arr, ind, v, mode?)
putmask(arr, mask, values)
fill_diagonal(a, val, wrap?)
mask_indices(n, mask_func, k?)

// Concatenation completeness
dstack(arrays)
columnStack(arrays)
rowStack(arrays)
vsplit(a, indicesOrSections)
hsplit(a, indicesOrSections)
dsplit(a, indicesOrSections)
unstack(a, axis?)

// Linear algebra completeness
linalg.eig(a)
linalg.lu(a)

// Contraction
einsum(equation, ...operands)

// Random module
random.seed(seed)
random.rand(...shape)
random.randn(...shape)
random.randint(low, high?, shape?)
random.choice(a, size?, replace?, p?)
random.permutation(x)
random.shuffle(a)

// FFT (complex outputs as split real/imag arrays)
fft(aOrComplex)
ifft(aOrComplex)
fft2(aOrComplex)
rfft(a)

// I/O baseline
save(path, a)
load(path)
```

### Fancy Indexing and Unified Assignment

`NdArray` now supports array-form indexing and assignment convenience wrappers:

```typescript
// Fancy getItem
a.getItem([0, 2, 4]);
m.getItem([[0, 1], [2, 0]]);

// Unified setItem
a.setItem('0:3', value);
a.setItem([0, 2, 4], [99, 88, 77]);
m.setItem([[0, 1], [2, 0]], [10, 20]);
```

### Notes

- `linalg.eig` now supports general real square matrices and returns split complex outputs:
  - `valuesReal`, `valuesImag`, `vectorsReal`, `vectorsImag`
  - Backward-compatible aliases: `values` = `valuesReal`, `vectors` = `vectorsReal`
  - Edge cases: `0x0` input returns empty outputs, and real-eigenvalue vectors are phase-normalized so `vectorsReal` remains usable.
- `einsum` supports ellipsis (`...`) in both input and output terms.
  - In implicit mode (no `->`), output labels follow NumPy ordering: ellipsis first, then single-occurrence labels in alphabetical order.
- `random.shuffle` now follows NumPy semantics for N-D arrays (shuffle axis 0).
- `random.permutation(x)` now follows NumPy semantics:
  - integer `x` -> permutation of `arange(x)`
  - array input -> permute along axis 0, preserving shape/dtype
- `random.choice(..., replace=false, p)` supports weighted sampling without replacement.
- `random.choice(a, ...)` now throws a clear error when `a` is empty and samples are requested (`"a cannot be empty unless no samples are taken"`).
- FFT APIs return complex values as `{ real: NdArray, imag: NdArray }`.
  - `fft`, `ifft`, and `fft2` accept either real input arrays or split-complex input (`{ real, imag }`).
- `save/load` use ndarx JSON format (`ndarx.save.v1`) as the initial NumPy-style baseline.
  - Non-finite floating values are preserved (`NaN`, `Infinity`, `-Infinity`) via tagged JSON tokens.
- NumPy-style constants are exported from the main API: `pi`, `e`, `euler_gamma`, `inf`, `nan`.
- NumPy-style `frombuffer` is available in JS interop:
  - `frombuffer(buffer, { dtype?, count?, offset? })`
  - Defaults match NumPy (`dtype='float64'`, `count=-1`, `offset=0`) and returns a 1-D array.
  - Note: ndarx currently materializes an owned array rather than exposing a mutable zero-copy view.
- NumPy-like typing aliases are exported for TS users:
  - `NDArray`, `NumpyDTypeLike`, `AxisLike`, `ShapeLike`, `NumpyArrayLike`, `NumpyFromBufferOptions`.

### 6.13 P3 Ecosystem and DX Guardrails

P3 introduced Arena tracking, chunked processing, and stream/buffer interop. The following guardrails are now enforced to prevent silent data corruption and misleading CI results.

**Arena (`js/arena.ts`)**
- An `Arena` instance's `run()` method is intentionally **synchronous-only**.
- Passing an async callback now throws `Arena.run() does not support async callbacks`.
- Reason: tracking context is stack-based and process-global; async callbacks can lose tracking across `await` boundaries.

**Chunked processing (`js/chunked.ts`)**
- Callback outputs are now validated even when the input array is empty.
- Callbacks must always return an NdArray-like 1-D result with the exact chunk length.

**Interop hardening (`js/interop.ts`)**
- `fromStream()` now validates `mode` (`'text' | 'binary'`) and throws on invalid values.
- Text parsing in `fromStream()` is now strict: invalid tokens (for example `"1,foo,3"`) throw instead of being silently dropped.
- Stream shapes and separators are snapshotted before input is consumed. Payload is capped
  incrementally, and tiny or empty yields are coalesced into bounded blocks before concatenation.
- `toStream()` now validates `chunkElements` as a positive integer (prevents infinite loops).
- `toStream()` text mode now preserves separators across chunk boundaries when `trailingNewline: false`.
- `fromBuffer()` validates a captured shape and all output/staging limits before copying a
  misaligned `Buffer` slice to aligned storage.
- Typed-array inputs use intrinsic brand/length checks; shared backing buffers are snapshotted
  before the native boundary. Arrow options and unconditional allocation limits are checked before
  invoking table callbacks. Optional Arrow module/table methods are treated as guarded opaque
  capabilities: receiver binding is preserved, unused fallbacks are not read, and hostile getters
  fail as an unsupported integration shape rather than escaping through the shared adapter.

---

## NumPy Migration Guide

This section provides a mechanical translation reference for developers migrating Python NumPy code to ndarx. The goal is to make the translation as predictable as possible: for each NumPy pattern, the ndarx equivalent is shown side-by-side.

### Import Patterns

```python
# NumPy
import numpy as np
```

```typescript
// ndarx — named imports (recommended)
import { zeros, array, sum, dot, linalg } from 'ndarx';

// ndarx — namespace import (np.* style)
import * as np from 'ndarx';
np.zeros([3, 4]);
np.array([[1, 2], [3, 4]]);

// ndarx — CommonJS
const np = require('ndarx');
```

### Array Creation

| NumPy | ndarx |
|-------|-------|
| `np.array([[1,2],[3,4]])` | `array([[1,2],[3,4]])` |
| `np.zeros((3,4))` | `zeros([3,4])` |
| `np.ones((3,4), dtype='int32')` | `ones([3,4], 'int32')` |
| `np.full((2,3), 7.0)` | `full([2,3], 7.0)` |
| `np.arange(0, 10, 2)` | `arange(0, 10, 2)` |
| `np.linspace(0, 1, 50)` | `linspace(0, 1, 50)` |
| `np.eye(3)` | `eye(3)` |
| `np.frombuffer(buf, dtype=np.float64, count=2, offset=8)` | `frombuffer(buf, { dtype: 'float64', count: 2, offset: 8 })` |
| `np.zeros_like(a)` | `zerosLike(a)` |
| `np.tile(a, (2,3))` | `tile(a, [2,3])` |
| `np.repeat(a, 3, axis=0)` | `repeat(a, 3, 0)` |

**Key difference:** NumPy uses tuples `(3, 4)` for shapes; ndarx uses arrays `[3, 4]`.

### Constants

| NumPy | ndarx |
|-------|-------|
| `np.pi` | `pi` |
| `np.e` | `e` |
| `np.euler_gamma` | `euler_gamma` |
| `np.inf` | `inf` |
| `np.nan` | `nan` |

### Indexing & Slicing

| NumPy | ndarx |
|-------|-------|
| `a[0]` | `a.indexAxis(0, 0)` |
| `a[1:3]` | `a.sliceAxis(0, 1, 3)` |
| `a[::2]` | `a.sliceAxis(0, null, null, 2)` |
| `a[1, 2:4]` | `a.getItem('1, 2:4')` |
| `a[..., 0]` | `a.getItem('..., 0')` |
| `a[np.newaxis, :]` | `a.getItem('newaxis, :')` |
| `a[mask]` | `a.booleanMask(mask)` |
| `a[[0, 2, 4]]` | `a.take([0, 2, 4], 0)` |
| `a[0, 1] = 99` | `a.setItemScalar([0, 1], 99)` |
| `a[1:3] = 0` | `a.setSliceScalar('1:3', 0)` |
| `a[mask] = 0` | `a.setBooleanMaskScalar(mask, 0)` |

### Operations

| NumPy | ndarx |
|-------|-------|
| `a + b` | `add(a, b)` |
| `a - b` | `subtract(a, b)` |
| `a * b` | `multiply(a, b)` |
| `a / b` | `divide(a, b)` |
| `a ** 2` | `powerScalar(a, 2)` |
| `a + 5` | `addScalar(a, 5)` |
| `-a` | `negative(a)` |
| `np.abs(a)` | `abs(a)` |
| `np.sqrt(a)` | `sqrt(a)` |
| `np.exp(a)` | `exp(a)` |
| `np.log(a)` | `log(a)` |
| `a == b` | `equal(a, b)` |
| `a < b` | `less(a, b)` |
| `np.where(cond, x, y)` | `where_(cond, x, y)` |
| `np.clip(a, 0, 1)` | `a.clip(0, 1)` |

**In-place operations:**

| NumPy | ndarx |
|-------|-------|
| `a += b` | `a.addInPlace(b)` |
| `a *= 2` | `a.multiplyScalarInPlace(2)` |
| `np.add(a, b, out=c)` | `add(a, b, { out: c })` or `addInto(a, b, c)` |

### Reductions

| NumPy | ndarx |
|-------|-------|
| `np.sum(a)` | `sum(a)` |
| `np.sum(a, axis=0)` | `sum(a, { axis: 0 })` |
| `np.sum(a, axis=0, keepdims=True)` | `sum(a, { axis: 0, keepdims: true })` |
| `np.sum(a, axis=(0,2))` | `sum(a, { axis: [0, 2] })` |
| `np.mean(a)` | `mean(a)` |
| `np.min(a)` / `np.max(a)` | `min(a)` / `max(a)` |
| `np.argmin(a)` / `np.argmax(a)` | `argmin(a)` / `argmax(a)` |
| `np.nansum(a)` | `nansum(a)` |
| `np.var(a, ddof=1)` | `variance(a, { ddof: 1 })` |
| `np.std(a)` | `std(a)` |
| `np.cumsum(a)` | `cumsum(a)` |
| `np.median(a)` | `median(a)` |
| `np.percentile(a, 25)` | `percentile(a, 25)` |
| `np.histogram(a, bins=10)` | `histogram(a, 10)` |

### Linear Algebra

| NumPy | ndarx |
|-------|-------|
| `np.dot(a, b)` | `dot(a, b)` |
| `a @ b` | `matmul(a, b)` |
| `np.linalg.solve(A, b)` | `linalg.solve(A, b)` |
| `np.linalg.inv(A)` | `linalg.inv(A)` |
| `np.linalg.det(A)` | `linalg.det(A)` |
| `np.linalg.norm(a)` | `linalg.norm(a)` |
| `np.linalg.svd(A)` | `linalg.svd(A)` → `[U, S, Vh]` |
| `np.linalg.qr(A)` | `linalg.qr(A)` → `[Q, R]` |
| `np.linalg.eig(A)` | `linalg.eig(A)` → `{ valuesReal, valuesImag, vectorsReal, vectorsImag }` |
| `np.einsum('ij,jk->ik', A, B)` | `einsum('ij,jk->ik', A, B)` |

### Random

| NumPy | ndarx |
|-------|-------|
| `np.random.seed(42)` | `random.seed(42)` |
| `np.random.rand(3, 4)` | `random.rand(3, 4)` |
| `np.random.randn(3, 4)` | `random.randn(3, 4)` |
| `np.random.randint(0, 10, size=(3,))` | `random.randint(0, 10, [3])` |
| `np.random.choice(a, size=5, replace=False, p=probs)` | `random.choice(a, [5], false, probs)` |
| `np.random.permutation(x)` | `random.permutation(x)` |
| `np.random.shuffle(a)` | `random.shuffle(a)` |

### FFT

| NumPy | ndarx |
|-------|-------|
| `np.fft.fft(a)` | `fft(a)` → `{ real, imag }` |
| `np.fft.ifft(a)` | `ifft(a)` → `{ real, imag }` |
| `np.fft.fft2(a)` | `fft2(a)` → `{ real, imag }` |
| `np.fft.rfft(a)` | `rfft(a)` → `{ real, imag }` |

**Key difference:** NumPy returns complex arrays; ndarx returns `{ real: NdArray, imag: NdArray }` since JavaScript has no native complex number type.

### I/O

| NumPy | ndarx |
|-------|-------|
| `np.save('file.npy', a)` | `save('file.json', a)` |
| `np.load('file.npy')` | `load('file.json')` |

**Key difference:** ndarx uses a JSON-based format (`ndarx.save.v1`), not NumPy's binary `.npy` format.

### Common Pattern Translations

**Pipeline example:**
```python
# NumPy
import numpy as np
a = np.arange(12).reshape(3, 4)
b = np.sum(a, axis=1, keepdims=True)
c = a / b
mask = c > 0.25
result = c[mask]
```

```typescript
// ndarx
import { arange, sum, divide, greater, array } from 'ndarx';
const a = arange(12).reshape([3, 4]);
const b = sum(a, { axis: 1, keepdims: true });
const c = divide(a, b);
const mask = greater(c, array(0.25));  // scalar → 0-d array
const result = c.booleanMask(mask);
```

**Memory-efficient loop with Arena:**
```python
# NumPy — Python GC handles temporaries
for i in range(1000):
    tmp = a + b
    result += tmp
```

```typescript
// ndarx — use a one-shot Arena to release tracked JS references promptly
import { Arena, add } from 'ndarx';
for (let i = 0; i < 1000; i++) {
  const arena = new Arena();
  try {
    arena.run(() => {
      const tmp = add(a, b);
      result.addInPlace(tmp);
    });
  } finally {
    arena.free(); // drops tracked references; GC/finalizers reclaim storage later
  }
}
```

---

## Performance Caveats & Tier Behavior

### Tier Architecture

The development checkout contains two Rust-backed execution tiers plus JavaScript execution paths:

| Tier | Binary | When used | Performance |
|------|--------|-----------|-------------|
| **Native** | Platform-specific `.node` addon | Primary development backend | Measure on the target platform |
| **Wasm** | `wasm-dist/*.wasm` | Node.js development fallback | Measure on the target Node/CPU combination |

The loader is designed to select native first and then Node.js Wasm. Package assembly is not yet alpha-ready, and backend parity is a goal under contract testing rather than a blanket guarantee.

Wasm loading uses a flavor priority chain and picks the first available artifact:

1. `ndarx_wasm_relaxed_simd.js` (`relaxed-simd`)
2. `ndarx_wasm_simd.js` (`simd`)
3. `ndarx_wasm.js` (scalar baseline)

This prefers more capable Wasm variants when the Node.js runtime supports them. It does not make the artifact browser-portable.

**Checking the active tier:**
```typescript
import { tier, wasmTierFlavor } from 'ndarx';

console.log(tier);            // 'native' or 'wasm'
console.log(wasmTierFlavor);  // null on native, otherwise 'relaxed-simd' | 'simd' | 'scalar'
```

**Forcing Wasm (for testing):**
```bash
NDARX_FORCE_WASM=1 node scripts/run-vitest.mjs
```

**Building Wasm flavors explicitly:**

```bash
# Scalar baseline
npm run build:wasm

# SIMD
npm run build:wasm:simd

# Relaxed-SIMD
npm run build:wasm:relaxed-simd
```

### Native vs Wasm performance

No cross-platform slowdown ratio is part of the current product contract. Backend, compiler, CPU features, Node version, array shape, layout, dtype, warmup, and benchmark version all affect the result. Run `npm run bench:wasm:report` locally and record that environment with any reported ratio.

### Performance Best Practices

1. **Prefer contiguous arrays** — C-contiguous arrays hit fast paths in ufuncs and reductions. Transposed or strided views may fall back to generic (slower) iteration.

2. **Use `out=` / `*Into` for hot loops** — Reuse result storage:
   ```typescript
   const out = zeros([n]);
   for (let i = 0; i < iterations; i++) {
      addInto(a, b, out);  // reuses the destination array
   }
   ```

3. **Use one-shot `Arena` scopes for temporary-reference cleanup** — Drop tracked JS references promptly in loops:
   ```typescript
   const arena = new Arena();
   try {
     arena.run(() => {
       const tmp = multiply(a, b);
       result.addInPlace(tmp);
     });
   } finally {
     arena.free(); // GC/finalizers reclaim the unreferenced storage later
   }
   ```

4. **Batch operations** — Prefer vectorized operations over element-wise loops:
   ```typescript
   // ❌ Slow: element-by-element
   for (let i = 0; i < a.size; i++) { /* ... */ }

   // ✅ Fast: vectorized
   const result = add(a, b);
   ```

5. **Minimize dtype conversions** — `astype()` always copies. Keep data in the target dtype from creation.

6. **Multi-axis reductions** — `sum(a, { axis: [0, 2] })` avoids the intermediate array and second API dispatch required by `sum(sum(a, { axis: 2 }), { axis: 0 })`; benchmark the actual shape and layout before making a throughput claim.

7. **Full-array `sum`/`mean` fast path** — On large C-contiguous `float64` arrays, ndarx uses chunked native parallel reduction; avoid forcing strided views when reduction throughput matters.

8. **P2 hot-path kernels are native-backed with specialization matrix dispatch** — `quantile`/`nanquantile`, histogram count accumulation, `ravel_multi_index`/`unravel_index`, `vdot`/`vecdot`, and core random distributions (`exponential`, `standard_t`, `multivariate_normal`) run through Rust kernels on native tier.

   For native kernels, ndarx uses a shared specialization matrix:
   - C-contiguous fast path for `float64` / `float32` / `int32`
   - Strided/F-contiguous specialized traversal for the same dtype set
   - Small-array fallback (`size <= 32`) to avoid specialization setup overhead
   - Graceful fallback to generic decoding for unsupported layouts/dtypes

### Benchmark Infrastructure

| Command | Purpose |
|---------|---------|
| `npm run bench` | First-party benchmark suite, one-shot |
| `npm run bench:elementwise` | Elementwise suite, one-shot |
| `npm run bench:install:python && npm run bench:install && npm run bench:comparisons` | Canonical manifest-driven NumPy/JavaScript comparison report, one-shot |
| `npm run bench:comparisons:vitest` | Retained isolated legacy competitor inventory, one-shot |
| `node benchmarks/regression.mjs --threshold 10 --baseline <path>` | Fail-closed regression comparison against an explicit schema-2 baseline |
| `npm run bench:wasm:report` | Generate native:wasm ratio report |
| `node scripts/generate-perf-report.mjs` | Stamp a versioned performance snapshot |

### Benchmark interpretation

Historical ratios and snapshots in `docs/perf-artifacts/` describe their recorded environment only. They are not current guarantees. The current enforcement and baseline policy lives in `docs/benchmarking.md`. A protected comparison must fail when its baseline metadata is missing or incompatible; silently skipping a comparison is not a passing performance gate.

---

## NumPy Compatibility Reference

### Compatibility Matrix

The canonical evidence policy is maintained in [`docs/compatibility.md`](compatibility.md), and the machine-readable Tier-1 contract is [`docs/tier1-compatibility.json`](tier1-compatibility.json). A separate generated broad inventory is maintained at `docs/compatibility-matrix.md` and `docs/compatibility-matrix.json`; its status and similarity fields are useful for discovery and drift work, but they are not sufficient evidence for product support or a NumPy parity percentage.

**Regenerate:**
```bash
node scripts/generate-compat-matrix.mjs --inventory-only  # statuses/docs only; preserves benchmark snapshot
node scripts/generate-compat-matrix.mjs                   # intentionally remeasure benchmarks
```

**Quick lookup:** Open `docs/compatibility-matrix.md` and search for the NumPy name to find a possible ndarx analogue. Verify the implementation and mapped tests before relying on the status.

**JSON format:** `docs/compatibility-matrix.json` provides machine-readable data for tooling integration.

**Current enforcement boundary:** `node scripts/validate-tier1-compatibility.mjs` validates the Tier-1 status vocabulary and its test, fixture, and backend evidence. `npm run compat:drift` catches selected structural drift in the broad inventory, but it does not prove that a manually labelled broad-inventory entry has NumPy semantics.

**Prioritization matrix regression guard:** `tests/spec/prioritization-matrix.test.ts` provides a targeted P0-P3 smoke/parity suite (impact-vs-effort plan items) so completed checklist features stay exercised end-to-end.

### API support criteria

Compatibility records must distinguish `exists`, `supported subset`, `parity-tested`, `intentional analogue`, `stub`, and `unsupported`, as defined in `PRODUCT.md`. An API may be called `parity-tested` only when all of the following are true:

- the public signature and TypeScript types identify the supported contract;
- supported arguments, dtypes, shapes, layouts, errors, and backends are documented;
- direct NumPy fixtures or differential tests cover the promised behavior and edge cases;
- native, Node-Wasm, and internal JavaScript dispatch agree wherever they can execute that behavior;
- known deviations are explicit; and
- the compatibility record links to that evidence.

Benchmark presence is useful for non-trivial numeric paths but does not establish semantic support.

### Intentional Gap Accounting Policy

Do not mix intentional runtime deviations with accidental parity gaps when tracking coverage KPIs.

- Mark intentional deviations explicitly with rationale.
- Provide nearest ndarx equivalent when available.
- Keep these entries visible in the compatibility matrix notes, but report them separately from feature-completion progress.

### Known deviations and experimental analogues

The following examples must not be counted as exact NumPy parity:

| Area | Current ndarx behavior | Compatibility classification |
|------|-------------------------|------------------------------|
| Integer casts | Some conversions use saturating behavior rather than NumPy wrapping | Intentional deviation, pending Tier-1 specification |
| `empty()` | May initialize storage rather than expose uninitialized values | Intentional analogue |
| Strides | The JavaScript surface reports element strides rather than NumPy C-API byte strides | Intentional analogue |
| `save` / `load` / `savez` | Private JSON or gzip formats rather than genuine `.npy` / `.npz` | Intentional analogue; not NumPy file interoperability |
| FFT and complex values | Split real/imaginary structures coexist with incomplete complex dtype semantics | Experimental |
| `memmap` | Placeholder that throws | Stub / unsupported |
| DLPack | Copied JavaScript object rather than the DLPack protocol | Unsupported |
| Array API and introspection | Namespace or diagnostic placeholders | Stub / unsupported |

`where` is a valid JavaScript identifier. The `where_` spelling is an ndarx API choice, not a language requirement.

### Cross-Validation Against NumPy

ndarx maintains cross-validation and gold-fixture suites that compare selected outputs against NumPy:

- `tests/crossval/fixtures.json` owns the current case count and was generated with NumPy 2.2.6;
- gold tests consume checked-in `.npy` fixtures; and
- generators live in `tests/crossval/generate_crossval.py` and `tests/gold/generate.py`.

These are valuable behavioral samples. A global fixture or test count does not prove each exported API, dtype, argument combination, layout, error, or backend.

To verify parity:
```bash
npm run test:ci             # Native JS/TS suite
npm run test:ci:wasm:all    # Forced Node-Wasm JS/TS suite
npm run test:rust           # Rust core suite
```

### Versioned Performance Reports

Performance snapshots are captured with environment metadata (date, platform, Node version, git hash) using:

```bash
node scripts/generate-perf-report.mjs [--baseline path/to/baseline.json]
```

Generated historical reports belong in `docs/performance-reports.md`. Treat them as environment-specific records; `docs/benchmarking.md` and the performance policy in `ROADMAP.md` define the work required before they become enforced release evidence.

### Release notes protocol

An alpha release should include:

1. **Compatibility delta** — New implementations, upgraded APIs, newly tracked APIs.
2. **Performance delta** — KPI changes vs previous baseline.
3. **Tier-parity delta** — Any native/wasm behavior differences introduced or resolved.

Every candidate must add a dated, versioned `CHANGELOG.md` section with a
`Known limitations` subsection linking to `docs/alpha-limitations.md`.
`scripts/check-release-tag.mjs` enforces that shape before tag approval; the
retained manifest, checksums, notices, SBOM, and post-publication reports provide
the artifact-specific evidence alongside the human release notes.

---

## DType Utilities

### `finfo(dtype)` / `iinfo(dtype)`

Query machine limits for floating-point and integer types, matching NumPy's `np.finfo` / `np.iinfo`.

```typescript
import { finfo, iinfo } from 'ndarx';

const fi = finfo('float64');
fi.eps;    // 2.220446049250313e-16
fi.max;    // 1.7976931348623157e+308
fi.nmant;  // 52

const ii = iinfo('int32');
ii.min;    // -2147483648
ii.max;    // 2147483647
```

### `can_cast(from, to, casting?)` / `promote_types(t1, t2)` / `result_type(...args)`

Type promotion and casting queries following NumPy rules.

```typescript
import { can_cast, promote_types, result_type } from 'ndarx';

can_cast('int32', 'float64');            // true (safe)
can_cast('float64', 'int32');            // false (safe)
can_cast('float64', 'int8', 'unsafe');   // true
promote_types('int32', 'float32');       // 'float64' (NumPy NEP50)
result_type('int32', 'float64');         // 'float64'
```

### `intp` / `uintp`

Pointer-sized integer aliases (mapped to `int32`/`uint32` in JS runtime).

## Reduction Axis/Keepdims Extensions

The following reductions now accept `{ axis, keepdims }` options:

| Function | Description |
|----------|-------------|
| `anyWithAxis(a, { axis?, keepdims? })` | Test if any element is true along axis |
| `allWithAxis(a, { axis?, keepdims? })` | Test if all elements are true along axis |
| `countNonzeroWithAxis(a, { axis?, keepdims? })` | Count non-zero elements along axis |
| `ptpWithAxis(a, { axis?, keepdims? })` | Peak-to-peak (max - min) along axis |
| `nanargminWithAxis(a, { axis?, keepdims? })` | Index of min ignoring NaN along axis |
| `nanargmaxWithAxis(a, { axis?, keepdims? })` | Index of max ignoring NaN along axis |
| `averageWithAxis(a, weights?, axis?)` | Weighted average along axis |
| `nanvar(a, { axis?, ddof?, keepdims?, out? })` | NaN-aware variance |
| `nanstd(a, { axis?, ddof?, keepdims?, out? })` | NaN-aware standard deviation |
| `nanmedian(a, axis?)` | NaN-aware median |
| `nanquantile(a, q, axis?)` | NaN-aware quantile |
| `nanpercentile(a, q, axis?)` | NaN-aware percentile |
| `nanprod(a, { axis?, keepdims?, out? })` | NaN-aware product (NaN treated as 1) |
| `nancumsum(a, { axis?, out? })` | NaN-aware cumulative sum (NaN treated as 0) |
| `nancumprod(a, { axis?, out? })` | NaN-aware cumulative product (NaN treated as 1) |
| `histogram_bin_edges(a, bins?, range?)` | Standalone histogram edge computation |

```typescript
import { anyWithAxis, countNonzeroWithAxis, array } from 'ndarx';

const a = array([[0, 1], [0, 0]]);
anyWithAxis(a, { axis: 1 });                  // [true, false]
countNonzeroWithAxis(a, { axis: 1 });          // [1, 0]
```

## Counting Helpers

| Function | Description |
|----------|-------------|
| `bincount(x, weights?, minlength?)` | Count occurrences of each non-negative integer |
| `digitize(x, bins, right?)` | Return indices of bins to which values belong |
| `histogram2d(x, y, bins?, range?)` | Compute 2-D histogram |
| `histogramdd(sample, bins?, range?)` | Compute N-D histogram |

- `histogram2d` treats inputs as paired samples `(x[i], y[i])`; non-finite values drop that pair.

## Sorting

| Function | Description |
|----------|-------------|
| `sortComplex(a)` | Sort array by real part (complex-compatible) |

## Linear Algebra: `linalg.diagonal`

```typescript
import { linalg, array } from 'ndarx';

const a = array([[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
linalg.diagonal(a);      // [1, 5, 9]
linalg.diagonal(a, 1);   // [2, 6]
linalg.diagonal(a, -1);  // [4, 8]
```

Additional linalg parity helpers:
- `vdot`, `inner`, `vecdot`, `matvec`, `vecmat`, `einsum_path`
- `linalg.slogdet`, `linalg.matrix_power`, `linalg.tensorinv`, `linalg.tensorsolve`
- `linalg.matrix_norm`, `linalg.vector_norm`, `linalg.svdvals`

## Random: Generator / default_rng

NumPy-style `Generator` class with `default_rng` factory, matching `numpy.random.default_rng`.

```typescript
import { default_rng, Generator } from 'ndarx';

const rng = default_rng(42);        // Seeded generator
rng.random(5);                       // 5 uniform [0, 1) values
rng.standard_normal([3, 3]);         // 3x3 standard normal
rng.integers(0, 10, 20);            // 20 integers in [0, 10)
rng.integers(0, 10, 20, { endpoint: true, dtype: 'int32' }); // [0, 10], int32
rng.choice(array([[1,2],[3,4],[5,6]]), 2, false, undefined, 0, true); // sample rows
rng.normal(0, 1, [2, 3]);           // 2x3 normal(0, 1)
rng.uniform(2, 5, 100);             // 100 uniform [2, 5)
rng.bytes(16);                       // Uint8Array of random bytes
rng.spawn(2);                        // spawn child generators
rng.permuted(array([[1, 2], [3, 4]]), 0); // permuted copy along axis
```

Additional random helpers:
- `random.multivariate_normal(mean, cov, size?)`
- `random.exponential(scale?, size?)`
- `random.standard_t(df, size?)`

## FFT Long Tail

| Function | Description |
|----------|-------------|
| `fftn(a, axes?)` | N-dimensional forward FFT |
| `ifftn(a, axes?)` | N-dimensional inverse FFT |
| `rfftn(a, axes?)` | N-dimensional real-input FFT |
| `irfftn(a, s?, axes?)` | N-dimensional inverse of `rfftn` |
| `fftfreq(n, d?)` | DFT sample frequencies |
| `rfftfreq(n, d?)` | DFT sample frequencies (real FFT) |
| `fftshift(a, axes?)` | Shift zero-frequency component to center |
| `ifftshift(a, axes?)` | Inverse of `fftshift` |
| `hfft(a, n?)` | Hermitian FFT helper |
| `ihfft(a, n?)` | Inverse Hermitian FFT helper |

Notes:
- `d` must be a finite non-zero number for both `fftfreq` and `rfftfreq`.

## I/O Long Tail

| Function | Description |
|----------|-------------|
| `savez(path, { name: array, ... })` | Save multiple arrays to JSON archive |
| `savez_compressed(path, { name: array, ... })` | Save multiple arrays to gzip-compressed JSON archive |
| `loadz(path)` | Load multiple arrays from JSON archive |
| `NpzFile` / `npzfile(path)` | Lazy archive reader; arrays are materialized on first `get(name)` |
| `fromregex(path, regexp, dtype?)` | Parse regex capture groups from text into a numeric array |
| `a.tofile(path, { sep? })` | Write ndarray data to file (binary by default, text when `sep` is set) |
| `savetxt(path, a, { delimiter?, header?, footer? })` | Save array to text file |
| `loadtxt(path, { delimiter?, skiprows?, comments? })` | Load array from text file |
| `genfromtxt(path, { delimiter?, skip_header?, comments?, filling_values?, missing_values? })` | Load with missing value handling |
| `memmap(path)` | Stub — throws (not applicable to JS runtime) |

Notes:
- With string delimiters, `loadtxt` treats empty fields as invalid numeric data and throws.
- With string delimiters, `genfromtxt` preserves empty fields and fills them using `filling_values` (default `NaN`).
- `loadz` auto-detects plain JSON and gzip-compressed JSON archives.
- `NpzFile` is lazy by array key, but archive JSON is still parsed eagerly.
- `fromregex` returns numeric arrays only (NumPy structured dtypes are not supported in ndarx).
- `tofile` binary mode supports core primitive numeric dtypes; use text mode for unsupported dtypes.

## Array API / DLPack Interop

| Function | Description |
|----------|-------------|
| `to_dlpack(a)` | Copy an ndarray into a private JS shape/dtype/data object; not DLPack |
| `from_dlpack(x)` | Copy from that private JS object or the prototype's `__dlpack__()` shim; not DLPack interoperability |
| `array_api.from_dlpack(x)` | Array API namespace entrypoint for DLPack import |
| `a.__dlpack__()` / `a.__dlpack_device__()` | NdArray protocol methods (CPU device only) |

Notes:
- The current `to_dlpack`/`from_dlpack` names describe a private JS copy protocol. They do not implement DLPack and are outside the `v0.1` compatibility contract.
- Device support is CPU-only.

## Domain-Specific Modules

### `char.*` — String Routines

```typescript
import { char } from 'ndarx';

char.add(['a', 'b'], ['c', 'd']);    // ['ac', 'bd']
char.upper(['hello']);                // ['HELLO']
char.count(['banana'], 'a');         // [3]
```

### Datetime Helpers

```typescript
import { datetime_as_string, busday_offset, is_busday } from 'ndarx';

datetime_as_string(new Date());       // ISO string
busday_offset('2024-01-19', 1);       // '2024-01-22' (skips weekend)
is_busday('2024-01-15');              // true (Monday)
```

Notes:
- `busday_offset`, `busday_count`, and `is_busday` expect `YYYY-MM-DD` date strings.
- Business-day calculations are UTC-based for timezone-stable behavior.

### Polynomial

```typescript
import { polynomial } from 'ndarx';

polynomial.polyval([2, 3, 1], array([0, 1, 2]));  // [1, 6, 15]
polynomial.polyfit(x, y, 1);                        // [slope, intercept]
polynomial.polyder([3, 2, 1]);                      // [6, 2]
polynomial.roots([1, -3, 2]);                        // [2, 1]
```

### Window Functions

`bartlett(M)`, `hanning(M)`, `hamming(M)`, `blackman(M)`, `kaiser(M, beta)`

### Error State

```typescript
import { seterr, geterr, errstate } from 'ndarx';

const old = seterr({ divide: 'ignore' });
geterr();  // { divide: 'ignore', ... }
seterr(old);  // restore

const ctx = new errstate({ divide: 'raise' });
ctx.enter();
// ... code ...
ctx.exit();
```

Notes:
- `seterr` keys are limited to: `divide`, `over`, `under`, `invalid`.
- Allowed modes are: `ignore`, `warn`, `raise`, `call`, `print`, `log`.
- Unknown keys or invalid modes throw immediately.

### Bit Manipulation

```typescript
import { packbits, unpackbits, array } from 'ndarx';

const bits = array([1, 0, 1, 0, 0, 0, 0, 1], 'uint8');
const packed = packbits(bits);      // [0xA1]
const unpacked = unpackbits(packed); // [1, 0, 1, 0, 0, 0, 0, 1]
```

### Testing Assertions

```typescript
import { testing, array } from 'ndarx';

testing.assert_array_equal(array([1, 2]), array([1, 2]));
testing.assert_allclose(a, b, 1e-7, 0);
testing.assert_equal(1, 1);
```

### Exceptions

```typescript
import { exceptions } from 'ndarx';

throw new exceptions.AxisError(3, 2);  // "axis 3 is out of bounds for array of dimension 2"
throw new exceptions.DTypePromotionError('cannot promote');
```

### Additional Helpers

| Function | Description |
|----------|-------------|
| `unwrap(p, discont?)` | Unwrap phase angles |
| `angle(z)` | Compute angle of complex numbers |
| `real_if_close(a, tol?)` | Return real array if imaginary parts are near zero |
| `asarray / asanyarray / ascontiguousarray / asfortranarray / require` | NumPy-style conversion and layout helpers |
| `atleast_1d / atleast_2d / atleast_3d` | Ensure minimum dimensionality (single input returns array, multiple inputs return array list) |
| `logspace / geomspace` | Geometric/logarithmic spaced sampling helpers |
| `indices / ix_ / vander` | Grid and Vandermonde creation helpers |
| `ogrid(...sliceSpecs)` | Open-grid helper (`'start:stop:step'` string or `[start, stop, step]` tuple specs) |
| `mgrid(...sliceSpecs)` | Dense grid helper (`'start:stop:step'` string or `[start, stop, step]` tuple specs) |
| `rollaxis / permute_dims / matrix_transpose` | Additional axis-reordering helpers |
| `broadcast_shapes(...shapes)` | Shape-only broadcast resolution helper (NumPy rules) |
| `broadcast(...arrays)` | Lightweight broadcast iterator object exposing `shape`, `nd`, `numiter`, and JS iteration over value tuples |
| `a.flat / flatiter(a)` | C-order flat iteration helpers (read-only iterator semantics) |
| `ndindex(shape)` | Generates C-order index tuples for a shape (including scalar `[]` shape support) |
| `ndenumerate(a)` | Yields `[indexTuple, value]` pairs over array elements in C-order |
| `nditer(arrays, { order?, readonly? })` | Read-only iterator over one or more broadcasted operands with `order: 'C' | 'F'` |
| `nested_iters(arrays, opts?)` | Compatibility shim returning outer multi-operand iterator plus per-operand iterators |
| `iterable(x)` | Returns whether `x` implements the JS iteration protocol |
| `copyto(dst, src, { casting?, where? })` | Broadcasted in-place copy with optional casting rule and where mask |
| `unique(a, { axis?, return_index?, return_inverse?, return_counts? })` | NumPy-style unique options in one entrypoint |
| `take / nonzero / argwhere / flatnonzero / extract / compress` | Indexing selection helpers |
| `ravel_multi_index / unravel_index` | Coordinate <-> flat index conversion |
| `diag_indices* / tril_indices* / triu_indices*` | Diagonal/triangle index tuple helpers |
| `meshgrid(...xi)` | Create coordinate matrices from coordinate vectors (NumPy default Cartesian/`indexing='xy'`) |
| `fromfunction(fn, shape)` | Construct array by executing function over each coordinate (`shape` dims must be non-negative integers) |
| `fromiter(iter, dtype?, count?)` | Create array from iterable (`count` must be `-1` or a non-negative integer; values must be numeric) |
| `fromstring(str, { sep? })` | Create array from string of numbers |
| `apply_over_axes(fn, a, axes)` | Apply function over multiple axes |
| `frompyfunc(fn, nin, nout)` | Create vectorized function (`nout=1` currently supported) |
| `piecewise(x, condlist, funclist)` | Evaluate piecewise-defined function (matching list lengths required) |
| `i0(a)` | Modified Bessel function of the first kind (order 0), elementwise |
| `setbufsize(size)` / `getbufsize()` | Advisory JS-level ufunc buffer-size tuning/query helpers |
| `show_runtime()` | Runtime/backend report (binding tier/flavor plus Node runtime metadata) |
| `savez_compressed(path, arrays)` | Gzip-compressed ndarx JSON multi-array archive |
| `to_dlpack(a) / from_dlpack(x)` | Private JS shape/dtype/data copy helpers; not DLPack |
| `info()` / `source(fn)` / `lookfor(query)` | Placeholder string helpers; not NumPy introspection |

Notes:
- `apply_over_axes` re-inserts reduced dimensions as singleton axes (NumPy-like keepdims shape behavior).
- `frompyfunc` validates declared arity (`nin`) at call time.
- `piecewise` validates that each condition matches `x` element count.
- `setbufsize` / `getbufsize` are advisory JS-layer tunables and do not alter Rust core allocation behavior.
- `show_runtime()` is useful for diagnostics and CI assertions across native/wasm tier selection.
- `permute_dims`, `rollaxis`, and `matrix_transpose` preserve view semantics (share memory) on native tier.
- `broadcast(...arrays)` currently provides read-only iteration semantics intended for parity-focused workflows.
- `a.flat` and `flatiter(a)` are iterator-centric foundations; writeback/mutation semantics are intentionally deferred.
- `nditer(...)` currently exposes a minimal stable contract: read-only iteration plus `order: 'C' | 'F'`; advanced NumPy flags are intentionally deferred.
- `nested_iters(...)` is implemented as a compatibility shim over `nditer(...)` and follows the same read-only constraints.
- `broadcastTo` uses read-only broadcast views on native tier; `copyto(dst, src)` is the write path when materialization/mutation is needed.
- `copyto` enforces `casting` rules before writing (`same_kind` by default); use `casting: 'unsafe'` for narrowing conversions.

### `emath` automatic-domain behavior

`emath` functions return complex objects `{ re, im }` when a real-only operation leaves the real domain:
- `sqrt(x)` for `x < 0`
- `log(x)` for `x < 0`
- `power(x, p)` for `x < 0` and non-integer `p`
- `arccos(x)` / `arcsin(x)` for `|x| > 1`
