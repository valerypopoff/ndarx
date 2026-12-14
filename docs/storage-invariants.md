# Storage ownership invariants

This document records the allocation and ownership rules that Rust core code must preserve.
Violating these rules can introduce undefined behavior even when functional tests pass.

## Byte-pool invariant

The thread-local buffer pool in `crates/core/src/pool.rs` owns only `Vec<u8>`
allocations. Every allocation placed in the pool must have been created as a
`Vec<u8>`, and it must eventually be dropped as a `Vec<u8>`.

Each thread-local global pool and each active arena has its own retained-capacity
budget of 83,853,312 bytes (79.96875 MiB), the original worst-case eight entries
per explicit class plus eight 8 MiB large entries. This is not a process-memory
bound: live arrays, multiple threads/arenas, metadata and allocator overhead are
additional. Individual cached byte buffers remain limited to 4 KiB..8 MiB, and
explicit-class admissions require a normalized capacity: original 4/8/16 KiB
steps, then 16 KiB quanta through 1 MiB. Larger eligible capacities are unchanged.
The coarse bucket taxonomy is unchanged; finer quanta do not create more baseline
slots. Explicit surplus has a separate 32 MiB budget within the original ceiling.
An unchanged worst-case ceiling does not make surplus caching memory-neutral:
workloads may leave more buffers resident after GC. Compare absolute post-GC RSS
as well as growth from the warmed baseline; the latter can hide cache preloading.

The first eight occupied slots per bucket are protected from surplus eviction.
Explicit classes may retain up to 64 entries while both byte budgets allow it.
Append admissions above eight cannot evict anything. A below-eight admission may
reclaim only explicit classes' above-eight surplus, largest classes first; this
cannot consume another class's protected occupancy. When count or byte limits
block an append, a return may instead strictly upgrade the smallest of that
bucket's first eight protected entries. This also applies to a full large bucket.
Upgrades do not increase surplus charge and may reclaim surplus for the total
byte ceiling. If no protected entry can be upgraded, an explicit bucket may
replace one or two strictly smaller surplus entries from that same bucket. One
victim is used when the replacement fits both byte budgets; otherwise two smaller
victims suffice because each capacity exceeds half the coarse class ceiling.
Victims and final budgets are checked before mutation; insufficient eligible
victims reject the return unchanged. This fallback cannot remove protected entries,
equal/larger capacities, or another bucket's surplus. Its final count never grows,
so no metadata allocation is required. A failed optional metadata reserve
declines caching without upgrading or evicting. Takes choose the smallest sufficient
buffer; first-fit plus swap removal does not preserve the same mixed-size reuse behavior
after replacement. This protects baseline admission, not every surplus cache hit
or a universal performance claim.

An explicit bucket's last entry is an O(1) take when it has the normalized requested
capacity; otherwise a bounded best-fit search checks actual capacity, including
within the requested coarse bucket. Mixed-size entries must never use an unchecked pop.

Accounting uses actual `Vec::capacity()`, never logical ndarray size or requested
bytes. Every take, admission, replacement and surplus eviction updates that sum.
Surplus accounting sums only explicit entries at indices eight and above. If
swap removal takes a protected entry, the last surplus entry is promoted into its
position: subtract that promoted entry's capacity from surplus, not the taken
entry's capacity. Protected upgrades target only the first eight indices, which
surplus reclamation cannot invalidate. Retention protects eight occupied positions,
not eight immediate hits for every quantum or the old class ceiling; strict upgrades repair smaller
protected capacities as larger buffers return. Same-bucket surplus replacement
prevents smaller extras from permanently occupying the byte allowance needed for
repeated larger requests. This is not a guarantee for arbitrary live working sets.
Optional bucket metadata is reserved fallibly before mutating cached state; a
failed reserve declines caching. Eviction drops byte vectors directly and never
re-enters pool TLS. Ordinary active-arena return overflow can fall back to the
global pool; arena-exit merge overflow is discarded at its designated destination.
Final byte storage is eligible for return only when `NdArray::drop` obtains
exclusive storage through `Arc::get_mut`, into the dropping thread's current
pool/arena. Extra storage owners or overlapping last drops can bypass reuse and
deallocate normally; they must never permit premature reclamation. Typed owners
retain their original allocation layout and never enter this byte cache.

Caching is optional at thread teardown and on reentrant access. An array-owning TLS
key can outlive the cache keys: allocating or dropping that array must not access a
destroyed `LocalKey` with a panicking operation. Unavailable or already borrowed arena
and global caches are skipped, preserving ownership through fresh allocation or ordinary
`Vec<u8>` deallocation. A skipped arena can fall back to the available global cache;
it must not alter the unavailable/borrowed arena or duplicate the buffer's ownership.

The physical allocation is either `Storage::Bytes(Vec<u8>)` or
`Storage::F64(Vec<f64>)`. A single layer of `Storage::Shared(Arc<Storage>)`
can retain either owner across independent large native copies.
Guards expose both variants as bytes while the enum
retains the allocation's real owner and layout. GEMM and other audited
`float64` kernels can therefore move a completed `Vec<f64>` into final ndarray
storage without copying its completed values into the byte pool. The current
typed work buffer remains initialized before it is exposed as `&mut [f64]`.
When the last
array/view handle drops, `Storage::F64` drops as `Vec<f64>`; it is never returned
to the byte pool.

Other typed scratch buffers are likewise allocated and dropped with their
original element type. A typed result may become final no-copy storage only
through a matching typed `Storage` variant and a checked contiguous-output
constructor. Otherwise its `bytemuck::Pod` representation must be copied into
byte-owned storage.

Do not transfer ownership between `Vec<T>` and `Vec<u8>` with `ManuallyDrop` and
`Vec::from_raw_parts`. The allocator layout includes alignment: for example, an allocation made
for `Vec<f64>` has a different layout from one made for `Vec<u8>`, even when their byte capacities
match. Pointer alignment alone does not make those layouts interchangeable.

If typed pooling is introduced, use separate type-specific pools or an owner
that records the exact allocation `Layout` and deallocates with that same
layout. Adding another typed final-storage variant requires checked byte-length,
dtype, alignment, drop, and no-pool regression coverage.

The `take_*_buffer_uninit` names are retained temporarily for existing internal callers, but the
returned primitive elements are initialized to zero. Safe `Vec<T>` values must not expose
uninitialized elements through their length. A future cleanup may rename these helpers once the
kernel call sites have stabilized.

## Shape, stride, offset, and byte-size invariant

`crates/core/src/shape.rs` owns shape-derived arithmetic. Array constructors and operations must
use its checked helpers for element products, byte sizes, C/F byte strides, and byte offsets;
adapters must not recompute those values with unchecked `usize` or `isize` arithmetic. An empty
shape remains a scalar with one element, while any zero dimension produces an empty array. Every
dimension, product, stride, and reachable byte offset must fit the platform's `isize` address
model before array metadata is created.

JavaScript-facing rank is limited to 64, and dimensions and byte strides additionally stay within the common signed 32-bit range used by wasm32 metadata, even on 64-bit native hosts. The central shape-product helper enforces the rank and dimension limits before multiplying, so zero-sized outputs cannot hide an oversized metadata vector or axis. This applies to zero-sized arrays too: an empty allocation does not make otherwise unrepresentable rank, dimension, or stride metadata portable. Validated raw parts require every byte stride to be divisible by the dtype itemsize and reject sparse reachable spans above the same array limit. Basic multidimensional indexing constructs views through that validated raw-parts boundary as well; a large slice step cannot leave native-only stride metadata behind. Slice-length arithmetic handles the full signed step range without negating the minimum integer, so an extreme negative step either creates portable metadata or returns a normal validation error instead of trapping on wasm32.

The JS facade checks shape rank and axis-vector length before `Array.from`, N-API, or wasm-bindgen
can materialize caller metadata. Nested and flat constructors validate rank, shape products, staging
size, and every source value before allocating or applying JavaScript numeric coercion. Public
shape and axis vectors are copied with bounded indexed reads, so custom iterators, live proxies,
and mutation across an `await` cannot change metadata after validation. `tolist()` also budgets the
intermediate nested containers, not only the zero-sized array's flat payload.

Zero-sized kernels must also return before reserving scratch space or starting loops whose bounds
come from an individual non-zero axis. A valid shape such as `[i32::MAX, 0]` has no elements, so
concatenation, creation, triangular extraction, sorting, reductions, norms, and advanced indexing
must do constant work with respect to that large metadata-only dimension.

Empty norms preserve reduction identity rules: Frobenius and Euclidean empty norms are zero, while
an infinity norm with no rows or a matrix one-norm with no columns returns a recoverable
`ValueError` because the required maximum has no identity.

Empty linear-algebra inputs must be handled before entering decomposition dependencies that assume
at least one element or traverse a metadata-only dimension. Solve, reduced SVD, reduced QR, least
squares, and pseudoinverse return their
shape-correct empty results; matrix rank is zero when the caller supplies a tolerance and otherwise
returns a recoverable `ValueError`, matching the pinned NumPy oracle rather than allowing a
dependency assertion to panic the process.

`MAX_ARRAY_BYTES` is the single product-wide byte ceiling. It is currently 1 GiB and applies both
to owned arrays and to the logical byte span of views, including zero-stride broadcast views. It
also applies at the native N-API and Wasm boundaries. JS-generated random distributions,
inverse-FFT reconstruction, FFT frequency helpers, explicit FFT resize lengths, and JS long-tail
constructors such as resize, pad, meshgrid, insert, fromfunction, fromiter, and diag_indices check
the same
ceiling before creating a JavaScript Array or TypedArray; because their staging representation is
a JavaScript Number, they conservatively budget eight bytes per element even when the final dtype
is narrower. Multi-result helpers preflight their aggregate staging, and unbounded fromiter growth
checks the ceiling incrementally. Lengths must also be positive safe integers before shape products
are computed. This
is a temporary ndarx safety limit, not a NumPy or operating-system limit. Keep the Rust and facade
values synchronized; raising or making the limit configurable requires a bounded-memory design
and cross-backend tests first.

Arithmetic overflow, a logical byte span above `MAX_ARRAY_BYTES`, and allocator rejection from a
fallible reserve are recoverable `ValueError` results on explicitly fallible public paths.
Untrusted native and Wasm size inputs use those paths before reserving shape-derived storage, and
BLAS rejects narrow-dtype-to-f64 staging that would exceed the temporary ceiling. Some owned
snapshots, typed conversions, and compatibility helpers still use infallible `Vec` clone/resize
operations after size validation; under extreme aggregate memory pressure Rust may abort rather
than return an ndarray error. The crate-private unchecked raw-parts constructor is only
for audited paths that derive metadata from an already-valid array or from a fully checked owned
buffer; it must never become an adapter entry point.

The ceiling bounds one ndarray's logical span, not total process memory. Shape-derived temporaries
that accept untrusted sizes use the same ceiling and fallible reserve helpers, but an operation can
still hold multiple bounded operands, snapshots, and outputs at once. FFT-owned output and scratch
vectors reserve fallibly before resizing. Per thread, each complex/real FFT plan family retains at
most 32 requested lengths, and FFT work buffers above 16 MiB are released after use; planner and
native linear-algebra dependencies may still allocate internal workspace. Memory-intensive algorithms must therefore remain explicit
about temporary storage even when every individual shape is valid.

## Exact integer computation invariant

Integer-result ufuncs must never decode operands through `f64`. IEEE-754 cannot
retain every integer bit once an intermediate exceeds 2^53; in particular,
converting a uint32 multiplication result to `f64` before modular reduction can
erase the low bits. All integer layouts therefore use the exact modular kernel
in `crates/core/src/ufunc.rs`. Optimized contiguous, strided, scalar, broadcast,
`out=`, or in-place paths may replace that kernel only when their complete
integer-width and layout matrix proves identical results and pre-mutation error
behavior.

Integer reductions use exact checked accumulators. Full, axis, and keepdims
ndarray results are written directly to their declared typed storage. Scalar
extraction of an integer result to a JavaScript number is allowed only inside
the safe-integer interval; accumulator overflow, target-integer overflow, or an
unsafe integer scalar is a recoverable `NDARX_E_INTEGER_REDUCTION_RANGE`
error. An explicitly floating output and the inherently floating mean/nanmean
operations use normal `f64` conversion after exact accumulation, so an
intermediate integer total above the JavaScript safe range is not by itself an
error. This is intentionally different from treating `int64` storage as a
JavaScript-number promise.

## Pool lifecycle

- `take_buffer` returns a length-zero `Vec<u8>` with sufficient capacity for trusted, already
  bounded internal paths. User-controlled allocation paths use `try_take_buffer` so allocator
  rejection is reported rather than taking Rust's abort-on-OOM path.
- Callers initialize every byte they expose by increasing the vector length through safe methods
  such as `resize` or `extend_from_slice`. In particular, a fallible multi-chunk writer must not
  call `set_len` for the complete output before all writes succeed: initialize the destination
  first or use a fully `MaybeUninit`-based implementation that never creates safe references to
  unwritten elements.
- `return_buffer` accepts only byte-owned allocations and clears their length before storage;
  typed final storage bypasses it and drops under its original element type.
- Pool retention is byte-bounded as well as count-bounded: explicit size classes end at 1 MiB,
  the large bucket retains only capacities through 8 MiB, and larger buffers are returned to the
  allocator. The original eight-per-bucket worst case remains the byte ceiling:
  83,853,312 bytes (79.96875 MiB) per thread-local global pool and independently per arena.
  Active nested arenas do not share one aggregate budget; this is neither total process RSS
  nor a bound on live arrays. Keep small-class and large-buffer reuse protected across workload
  transitions: explicit surplus must yield to baseline admissions under the rules above.
  The rejected earlier 2026-09-05 larger-bucket experiment preserved this ceiling but
  regressed large-array allocation. The current candidate adds baseline protection and
  best-fit large reuse; ordered allocator-request probes validate allocation traffic,
  not direct admission counts, universal speedups or memory non-regression.
- Arena scopes change where byte buffers wait for reuse; they do not change ownership or layout.
  Ordinary return overflow may fall back to the global pool; exiting an arena merges only
  what fits the destination buckets and drops excess. These are distinct reclamation paths.
- `NdArray` can return a buffer only when the final exclusive array/view handle is dropped. The final
  handle may be a view rather than the object whose metadata says `owns_data`; `Arc` liveness, not
  that metadata flag, controls reclamation.

Focused regression tests live in the `pool.rs` and `ndarray.rs` test modules.
The Rust core suite also exercises ufunc, sort, cumulative-statistics,
ndarray-construction, and matrix-multiplication callers that produce byte-owned
or typed final storage.

## JavaScript typed-array boundary

Native arrays own their bytes. `fromFloat64Array` and `fromInt32Array` copy JavaScript typed-array
contents into Rust-owned storage; later mutations on either side are independent. The native
`toF64View` compatibility hook returns `null`, and callers must use `toF64Array` when they need an
owned JavaScript copy. Typed-array brand, length, and backing-buffer checks use intrinsic getters
instead of caller-overridable iteration. `SharedArrayBuffer`-backed inputs are snapshotted into an
ordinary typed array before crossing N-API or wasm-bindgen, including the Lite promotion path. The
public facade never returns `NdArrayLite`; direct internal/legacy tests
may still construct it, and its `toF64View()` can return a live `Float64Array` because both the
array and its storage remain in JavaScript. Public conversion and view helpers promote a directly
imported Lite input before returning, so the internal class cannot leak back through `asarray`,
reshape/transpose/flatten, ravel/squeeze/axis moves, or broadcast helpers. The reverse
`NdArrayLite.toNative()` conversion is a copy boundary, not a write-through adapter. Ufunc wrappers that receive a directly imported Lite
`out=` array therefore compute independently and explicitly copy the completed result back into
Lite storage.

Do not reintroduce an externally-owned raw pointer or a persistent JavaScript view over native
bytes. A Rust mutex cannot govern access after an `ArrayBuffer` is transferred to another worker,
so that boundary would require a separate design and concurrency contract.

Stream and Arrow adapters validate and snapshot explicit options and shapes before invoking caller
callbacks or consuming input. Buffer output and number-staging sizes are checked before alignment
copies. Stream payloads are capped incrementally and coalesced into bounded 64 KiB blocks; empty or
one-byte yields therefore cannot create an unbounded retained list while remaining under the byte
ceiling.

## Shared-storage and mutation invariant

Native arrays share `Arc<SharedBuffer>` handles. `SharedBuffer` owns a
`Mutex<Storage>`, where `Storage` is the private byte/f64 owner described above.
Reads and writes are represented by guards over its byte view instead of
manufacturing mutable slices from an `Arc`. Views share the same mutex and
therefore observe one another's completed writes. The representation is `Send`
and `Sync`; correctness does not depend on Node.js staying single-threaded.

Native `copy()` may share immutable physical storage only for full,
zero-offset, C-contiguous owners above 8 MiB whose logical byte length
equals both stored length and capacity. A copy creates a new
`Arc<SharedBuffer>` with a separate lock and owned C layout. Logical
identity controls all alias checks and lock ordering, including ufunc
outputs and concatenation. Views always follow their own logical owner.
The eager Rust copy path remains available for every layout.

Every core write must acquire the fallible write guard. Under that owner's
mutex, a unique physical owner resumes direct access. Otherwise allocate
and fill a complete private buffer before replacing the shared allocation.
A failed reservation leaves all owners intact. A tiny view can trigger
this full cost. Shared allocations exceed pool admission size and drop
using their original vector types.

Every native binding write must use `NdArray::mutate` or prepare its
destinations through that method before publishing a multi-output result.
The Node ledger groups wrappers by logical owner, then counts large owners
per environment and physical allocation. The capacity charge survives until
the final owner disappears. Reserve potential first-write pressure outside
all locks and registry borrows. Reconcile actual identity after the core
call, including error returns. Move all views together on detach, refund
an unused reservation, and never expose a physical address to JavaScript.
Validate the full batch of paired indices before writing. Validate
broadcast and dtype constraints on empty outputs too, then skip the
write guard. Masked updates acquire that guard at the first selected
element. Overlapping input snapshots must propagate allocation failures
before mutation. FFT outputs detach before either component is published
and copy directly from the completed typed results into their checked
contiguous spans, including offset views.
See the [local checks](native-memory-ownership.md#copy-on-write-prototype).

The raw guards and their byte slices are crate-private and scoped to the operation that acquired
them. External adapters can request `snapshot_buffer()`, which returns an owned copy, but they
cannot retain a slice into native storage. The former safe raw-pointer getter was removed. The
unchecked raw-parts constructor is also crate-private; callers outside `ndarx-core` use validated
or owned-contiguous constructors.

Contiguity is derived from validated shape and byte-stride metadata in both raw-parts constructors;
caller-provided or shortcut-provided C/F flags never reach the stored array unchanged. This is a
correctness boundary because clone, flatten, reshape, concatenate, and other memcpy fast paths
trust those flags. Mutability and logical ownership metadata remain explicit, while layout is
computed. Regression coverage includes zero-stride raw parts and a last-axis index view whose
physical stride is not contiguous.

A Rust `Mutex` is not reentrant. Code must not acquire two guards when operands
might be the same allocation, and it must not hold a guard while calling a
helper that can lock that array again. The current rules are:

- updated read-only multi-input paths acquire distinct storage in ascending
  storage-ID order and reuse one guard when inputs share storage; the
  same-shape contiguous and general fresh binary-ufunc paths, contiguous
  `float64` matmul, and concatenate follow this rule;
- concatenate acquires each unique input storage once, even when several views
  refer to it, and writes directly to its private result allocation;
- fresh same-shape contiguous binary and cumulative kernels hold their input
  guard(s) for the kernel and write directly into result storage; they do not
  snapshot an entire input merely to cross a helper boundary;
- non-contiguous cumulative fallbacks for `float64`, `float32`, `int32`, and
  `int64` also hold one input guard and decode each logical strided element at
  its declared width. Float32 therefore rounds after every step, while signed
  integers wrap at 32 or 64 bits, independent of whether the input is
  contiguous, transposed, or reversed;
- binary `out=` with storage distinct from both sources locks all read/write
  guards in storage-ID order. If a source shares the destination allocation,
  snapshot only that source (once when both source roles are the same
  allocation) before taking the destination write guard;
- experimental cumulative `out=` locks distinct contiguous input/output
  storage in storage-ID order. It returns `false` without modification for
  aliases, non-contiguous or read-only outputs, shape/dtype mismatch, or a
  dtype outside `float64`, `float32`, `int32`, and `int64`; the JavaScript layer
  then uses its compute-before-copy fallback;
- general layout or conversion fallbacks may still use owned snapshots. A fast
  path must not broaden its guard scope unless same-storage, base/view, and
  opposite-order tests prove it cannot deadlock or observe a partial write;
- output pairs such as FFT real/imaginary destinations reject overlapping storage; and
- guard lifetimes end before dispatching into another array operation.

These strategies preserve deterministic read-before-write behavior while
avoiding unnecessary full-buffer copies and cross-thread lock-order cycles. A
future optimization may change the snapshot or guard strategy only if it
preserves atomic failure behavior and the same-object, base/view,
disjoint-view, and opposite-order regression coverage first.

Focused coverage includes base/view mutation, assignment in both overlap directions, same-array
binary and in-place calls, unary and binary aliased outputs, opposite operand order from two
threads, final-view pool reclamation, and the public storage tests in
`crates/core/tests/storage_safety.rs`.
