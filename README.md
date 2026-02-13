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

## Installation

```bash
npm install ndarx
```

Prebuilt native binaries are provided for all supported platforms. If no native binary is available, the library automatically falls back to a WebAssembly build.

### Supported Platforms

| OS | Architecture | Package | Notes |
|----|-------------|---------|-------|
| Linux | x64 (glibc) | `@ndarx/linux-x64-gnu` | Ubuntu, Debian, Fedora, etc. |
| Linux | x64 (musl) | `@ndarx/linux-x64-musl` | Alpine, Docker scratch |
| Linux | arm64 (glibc) | `@ndarx/linux-arm64-gnu` | AWS Graviton, Raspberry Pi OS 64-bit |
| Linux | arm64 (musl) | `@ndarx/linux-arm64-musl` | Alpine arm64 |
| macOS | x64 | `@ndarx/darwin-x64` | Intel Macs |
| macOS | arm64 | `@ndarx/darwin-arm64` | Apple Silicon (M1/M2/M3+) |
| Windows | x64 | `@ndarx/win32-x64-msvc` | Windows 10/11 |

### Runtime Tiers

| Tier | Runtime | Performance | Notes |
|------|---------|-------------|-------|
| **1 (Native)** | Prebuilt `.node` addon | Full speed (SIMD, threading) | Default on supported platforms |
| **2 (Wasm)** | WebAssembly | ~2-5x slower | Automatic fallback; portable to any environment |

Wasm artifacts are loaded with this priority order (first available wins):
1. `ndarx_wasm_relaxed_simd.js`
2. `ndarx_wasm_simd.js`
3. `ndarx_wasm.js` (scalar baseline)

The active tier can be checked at runtime:

```typescript
import { tier, wasmTierFlavor } from 'ndarx';
console.log(tier); // 'native' or 'wasm'
console.log(wasmTierFlavor); // null on native, else 'relaxed-simd' | 'simd' | 'scalar'
```

## Architecture

```
ndarx/
├── crates/
│   ├── core/          # Pure Rust ndarray engine (dtype, memory, indexing, kernels)
│   └── wasm/          # wasm-bindgen bindings (same API as native, Wasm target)
├── src/               # napi-rs binding layer (Rust → Node-API)
├── js/                # TypeScript API layer (np.* namespace + loader)
├── npm/               # Per-platform npm packages (optionalDependencies)
├── tests/             # Gold test harness + spec tests + cross-validation
└── benchmarks/        # Performance benchmark suite (vitest bench)
```

## Development

### Prerequisites

- **Rust** (stable, latest) — `rustup install stable`
- **Node.js** >= 18
- **npm** >= 9
- **wasm-pack** (optional, for Wasm tier) — `cargo install wasm-pack`

### Build

```bash
npm install

# Native addon (release)
npm run build:rs

# Native addon (debug, faster compile)
npm run build:rs:debug

# TypeScript
npm run build:ts

# Everything (native + TypeScript)
npm run build

# Wasm tier
npm run build:wasm

# Wasm tier (SIMD)
npm run build:wasm:simd

# Wasm tier (relaxed-SIMD)
npm run build:wasm:relaxed-simd

# Everything including Wasm
npm run build:all
```

### Test

```bash
# Run all JS tests (spec + gold + crossval)
npm run test:ci

# Run Rust unit tests
npm run test:rust

# Run in watch mode
npm test
```

### Lint

```bash
# Clippy (Rust)
npm run lint

# Format check (Rust)
npm run lint:fmt
```

### Benchmark

```bash
npm run bench
```

Benchmarks cover elementwise ops, reductions, linear algebra, broadcasting, indexing, array creation, view operations, and FFI overhead at various array sizes.

## CI/CD

- **PRs**: Lint + Rust tests + JS tests on Linux/macOS/Windows (debug build)
- **Releases**: Full 7-target cross-platform build matrix, release-optimized, with tests on native platforms
- **Publishing**: Automated npm publish on `v*` tags (main package + per-platform packages)

## License

MIT
