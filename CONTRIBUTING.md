# Contributing to ndarx

ndarx is in a pre-alpha maturation phase. Contributions are welcome when they make the narrow Node.js numerical-array product safer, more reproducible, or better evidenced. The immediate work is the supported-root versus `ndarx/experimental` boundary, exact numeric/type semantics, manifest-driven conformance, and release proof. New API breadth and speculative performance work should wait unless they directly unblock the current [`ROADMAP.md`](ROADMAP.md) gates.

## Before changing code

Read:

1. [`PRODUCT.md`](PRODUCT.md) for the product boundary and support language.
2. [`ROADMAP.md`](ROADMAP.md) for current priorities and release blockers.
3. [`docs/architecture.md`](docs/architecture.md) to find the owning implementation seam.
4. [`docs/development.md`](docs/development.md) for the pinned build and verification contract.
5. The focused document for the area, such as storage, compatibility, testing, benchmarking, or release assembly.

Avoid building a parallel implementation when the Rust core or an existing JavaScript module already owns the behavior. Preserve unrelated local changes when working in a non-clean checkout.

## Set up the checkout

Required versions and clean setup are canonical in [`docs/development.md`](docs/development.md). In short:

```bash
npm ci
rustc --version
cargo --version
npm run build:debug
```

Rust commands must use the committed Rust 1.95.0 toolchain and `Cargo.lock`. Node.js 22.x and 24.x are the only current target majors; root and platform manifests enforce `>=22 <23 || >=24 <25`. Widening that range requires matching source, retained-package, and runtime-floor evidence.

## Make a focused change

- Start from the owning seam in [`docs/architecture.md`](docs/architecture.md).
- Keep stable-root changes inside the approved alpha contract; broad or provisional behavior belongs behind the explicit experimental entry point planned in the roadmap.
- Keep Tier-1 compatibility claims narrower than the evidence.
- Treat backend selection, array identity, dtype promotion, errors, view aliasing, and packaging as observable contracts.
- Add regression coverage at the lowest useful layer and at the public boundary when behavior is user-visible.
- Whenever code changes, update the owning developer documentation in the same change. This is a repository requirement, not optional cleanup.
- Do not hand-edit generated `index.js`, `index.d.ts`, compatibility reports, `dist/`, Wasm output, or native binaries; change the owner and regenerate.

## Verify before review

Choose focused tests while iterating, then run the applicable clean checks. The baseline is:

```bash
cargo fmt --all -- --check
cargo clippy --locked --workspace -- -D warnings
cargo test --locked -p ndarx-core
cargo check --locked --workspace --all-targets
cargo check --locked -p ndarx-core --no-default-features
cargo check --locked -p ndarx-core --no-default-features --features faer-backend
npm run build:ts
npm run test:ci
npm run compat:drift
npm audit --omit=dev --audit-level=high
cargo audit
```

Run the native or Wasm build first when the affected check imports the compiled package. See [`docs/testing.md`](docs/testing.md) for safety/fuzz work and [`docs/releasing.md`](docs/releasing.md) for package changes.

### Benchmark rule

Vitest benchmarks must be one-shot in automation and ordinary verification:

```bash
npm run bench
npm run bench:elementwise
npx vitest bench --run benchmarks/<suite>.bench.ts
```

Never run plain `vitest bench ...` unless watch mode was explicitly requested. Do not commit generated `.js` or source-map siblings beside benchmark TypeScript files. Performance claims need comparable environment metadata and a valid baseline; consult the canonical benchmarking guide before interpreting a result.

## Compatibility evidence

An export is not supported merely because it exists. Use the status vocabulary and evidence requirements in [`docs/compatibility.md`](docs/compatibility.md). A `parity-tested` entry needs direct mapped evidence for its declared arguments, dtypes, layouts, errors, and backends.

If a behavior deliberately differs from NumPy, document the difference and use `intentional analogue` or `supported subset` rather than broad compatibility language.

## Change handoff

A reviewable contribution should explain:

- the user-visible or engineering problem;
- the owning seam and why the change belongs there;
- behavioral, safety, or packaging risks;
- tests and commands run, including the backend; and
- documentation and compatibility records updated.

Do not publish packages, create releases, or change release credentials as part of an ordinary contribution. Security reports follow [`SECURITY.md`](SECURITY.md), not a public issue.
