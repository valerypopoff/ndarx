# ndarx

> NumPy-compatible N-dimensional array library for Node.js, powered by Rust.

**ndarx** brings NumPy 2.x semantics to the Node.js ecosystem with native performance via Rust + napi-rs. Zero Python dependency — prebuilt binaries for all major platforms.

## Status

🚧 **Early development** — not yet ready for production use.

## Goals

- **Semantic compatibility** with NumPy 2.x (NEP 50 type promotion, broadcasting, indexing, view/copy behavior)
- **Performance parity** for core operations via Rust + BLAS/LAPACK, with SIMD and threading
- **Node-native distribution** via prebuilt binaries (napi-rs cross-compilation)
- **Alignment with the Python Array API Standard (2024.12)**

## Architecture

```
ndarx/
├── crates/core/       # Rust ndarray engine (dtype, memory model, indexing, kernels)
├── src/               # napi-rs binding layer (Rust → Node-API)
├── js/                # TypeScript API layer (np.* namespace)
├── tests/             # Gold test harness + spec tests
└── benchmarks/        # Performance comparison suite
```

### Tiers

| Tier | Runtime | Performance | Notes |
|------|---------|-------------|-------|
| **1 (Native)** | Prebuilt `.node` addon | Full speed (BLAS, SIMD, threading) | Default on supported platforms |
| **2 (Wasm)** | WebAssembly | ~2-5x slower | Portable fallback; no native compilation needed |

## Development

### Prerequisites

- **Rust** (stable, latest) — `rustup install stable`
- **Node.js** >= 18
- **npm** >= 9

### Build

```bash
npm install
npm run build
```

### Test

```bash
npm test
```

## License

MIT
