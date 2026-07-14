# Safety testing

This is the canonical guide for ndarx memory-safety checks and fuzzing. The ordinary build, lint, unit, JavaScript, compatibility, audit, and package checks are documented in [`development.md`](development.md). None of the checks below proves that the implementation is sound; each exercises a bounded set of code paths under a different detector.

## Focused storage and view contract

`crates/core/tests/storage_safety.rs` is deliberately small and public-API-only. It covers shared writes through reshape, transpose, and negative-stride views; overlapping assignment snapshot semantics; read-only broadcast views; copy isolation; and a final view that outlives the original owner.

Run it on the pinned stable toolchain from the repository root:

```bash
cargo test --locked -p ndarx-core --no-default-features --test storage_safety
```

The scalar core feature set avoids unrelated Rayon behavior and keeps the same focused test target usable under Miri and sanitizers. This file complements the full core suite; it does not replace `cargo test --locked -p ndarx-core`.

## Checked shape arithmetic

`crates/core/tests/checked_shape_arithmetic.rs` exercises hostile dimensions and products through
public core constructors, reshape, broadcast, concatenate, raw-parts validation, and stride
helpers. It also locks in scalar and zero-sized semantics. The `MAX_ARRAY_BYTES` boundary tests
use zero-stride logical views, so they can test the exact limit and the first byte above it without
attempting a boundary-sized allocation. Metadata-only `[i32::MAX, 0]` cases also verify that empty
concatenation, creation, triangular extraction, sorting, reductions, matrix norms, and advanced
indexing return without allocating or iterating the large non-zero axis. A zero-sized rank-65 shape
verifies that the shared rank limit is enforced independently of element and byte counts. Empty-matrix solve,
reduced SVD, reduced QR, least-squares, rank, and pseudoinverse cases ensure dependency
preconditions produce shape-correct results or recoverable errors instead of Rust panics or
metadata-sized empty loops.

Run the focused Rust contract with the smallest core feature set:

```bash
cargo test --locked -p ndarx-core --no-default-features --test checked_shape_arithmetic
```

After changing constructors or either JavaScript adapter, rebuild the artifacts and run the same
creation contract against both backends:

```bash
npm run build:rs:debug
npx vitest run tests/spec/creation.test.ts
npm run build:wasm
node scripts/run-vitest.mjs --force-wasm tests/spec/creation.test.ts
```

These cases must fail with a JavaScript `ValueError` before storage reservation for both
arithmetically overflowing and arithmetically valid-but-over-limit shapes. A stale `.node` or Wasm
artifact can conceal the source result, so artifact rebuilds are part of this regression check.
The small rank/element limits in the fuzz harness below are independent coverage controls and do
not replace the deterministic product-boundary tests.

`tests/spec/public-array-contract.test.ts` extends that boundary at the facade: it exercises fractional, unsafe, and native/Wasm-nonportable integer arguments; hostile JavaScript-number staging requests across direct factories and long-tail constructors, including aggregate diag_indices results and fromiter preflight; sparse oversized shape/axis vectors and nested products that must fail before copying; flat-constructor type coercion; oversized zero-byte concatenation metadata; extreme basic-index slice strides; and a 200,000-element histogram regression. It also verifies that deep-imported Lite inputs are promoted before public conversion, view, axis-reduction, and empty chunk callback results are returned. Histogram coverage verifies that impossible edge allocations fail before data-dependent range work and that explicit, strictly increasing edge arrays do not depend on the input's inferred range. Run that file through both native and forced-Wasm builds after changing adapters or JS allocation helpers.

`tests/spec/p3-ecosystem.test.ts` covers interop ownership and preflight ordering: cross-realm and shared typed arrays, misaligned buffers rejected before a large copy, stream option/shape snapshots before the first pull, fixed-block coalescing of thousands of empty or one-byte yields, and Arrow allocation checks before table callbacks. Run it through native and forced-Wasm builds after changing typed-array, Buffer, stream, or Arrow adapters.

## Miri

The dedicated CI workflow pins `nightly-2026-07-01` because Miri is coupled to a nightly compiler. Install that exact toolchain, prepare Miri's sysroot, and interpret only the focused storage test target:

```bash
rustup toolchain install nightly-2026-07-01 --profile minimal --component miri --component rust-src
cargo +nightly-2026-07-01 miri setup
cargo +nightly-2026-07-01 miri test --locked --target x86_64-unknown-linux-gnu -p ndarx-core --no-default-features --test storage_safety -- --test-threads=1
```

Miri reports undefined behavior only in executions it interprets. A passing run is useful evidence for these cases, not a proof about every input, interleaving, SIMD path, FFI boundary, or dependency. The focused target also avoids platform FFI and optional native BLAS backends that Miri cannot interpret reliably. See the [Miri project documentation](https://github.com/rust-lang/miri#using-miri) for its execution model and limitations.

## Linux AddressSanitizer

The Linux job rebuilds the standard library and the focused test target with AddressSanitizer on `x86_64-unknown-linux-gnu`:

```bash
rustup toolchain install nightly-2026-07-01 --profile minimal --component rust-src
RUSTFLAGS="-Zsanitizer=address -Zub-checks=yes" \
RUSTDOCFLAGS="-Zsanitizer=address -Zub-checks=yes" \
ASAN_OPTIONS="detect_leaks=1:detect_stack_use_after_return=1:halt_on_error=1" \
cargo +nightly-2026-07-01 test --locked -Zbuild-std --target x86_64-unknown-linux-gnu -p ndarx-core --no-default-features --test storage_safety -- --test-threads=1
```

The command is Linux-specific and requires nightly Rust plus `rust-src`. Always retain the explicit `--target`: it prevents sanitizer flags from being applied to host build scripts and procedural macros. `-Zub-checks=yes` explicitly enables rustc's best-effort runtime precondition checks, which are useful but incomplete and are not LLVM UBSan.

Rust's supported `-Zsanitizer` values do not include LLVM UndefinedBehaviorSanitizer (`undefined`), so the workflow does not pretend that linking an UBSan runtime instruments Rust code. Miri is the focused Rust undefined-behavior detector here. If rustc adds supported UBSan instrumentation later, add it as a separate pinned job after validating the official [Rust sanitizer support matrix](https://doc.rust-lang.org/nightly/unstable-book/compiler-flags/sanitizer.html).

## Bounded cargo-fuzz target

`fuzz/` is an independent Cargo workspace, not a member of the release workspace. Its lockfile pins fuzz-only dependencies without adding `libfuzzer-sys` to production resolution. The `bounded_ndarray_ops` target uses raw bytes as a compact operation stream through public `ndarx-core` APIs.

Each input is capped at:

- 256 input bytes, with bytes beyond that ignored defensively by the harness;
- rank 3;
- four elements per dimension, for at most 64 initially allocated elements;
- Tier-1 bool, integer-through-32-bit, `float32`, and `float64` dtypes;
- 32 view, slice, reshape, indexing, conversion, broadcast, overlapping-assignment, or mutation operations.

Those bounds keep fuzzing focused on storage and shape semantics instead of out-of-memory behavior. They are harness limits, not product limits.

Install the pinned tools and build the target on a supported cargo-fuzz host:

```bash
rustup toolchain install nightly-2026-07-01 --profile minimal
cargo +nightly-2026-07-01 install cargo-fuzz --locked --version 0.13.2
cargo +nightly-2026-07-01 fetch --locked --manifest-path fuzz/Cargo.toml
cargo +nightly-2026-07-01 fuzz build bounded_ndarray_ops
```

Run a finite local smoke campaign equivalent to CI:

```bash
cargo +nightly-2026-07-01 fuzz run bounded_ndarray_ops -- -max_total_time=30 -timeout=10 -max_len=256 -rss_limit_mb=2048
```

For a longer manual campaign, increase `-max_total_time` deliberately. Do not remove the target's allocation and operation bounds. Crashes are written below `fuzz/artifacts/`; evolving corpus files live below `fuzz/corpus/`. Both are local artifacts and ignored until a minimized regression input is intentionally reviewed and promoted to a deterministic test.

`cargo-fuzz` uses libFuzzer and sanitizer instrumentation. It needs nightly Rust and a supported compiler/host; the CI job is the canonical Linux environment. A 30-second smoke run checks that the harness builds and reaches operations, but it is not meaningful coverage evidence by itself.

## CI ownership

`.github/workflows/safety.yml` is independent from the main CI workflow and runs when the Rust core, its lock/toolchain inputs, the fuzz workspace, or the safety workflow changes. It has three non-interactive jobs:

1. Miri interprets the focused storage tests.
2. Linux AddressSanitizer and rustc's best-effort UB checks run the same contract with an instrumented standard library.
3. cargo-fuzz builds the bounded target and runs it for 30 seconds with a 2 GiB RSS limit.

The workflow pins the nightly date, cargo-fuzz version, Linux runner generation, and checkout/upload action commits. When updating any pin, run the local commands above and record why the version moved.
