# Runtime support contract

This page owns the deliberately narrow `0.1.0-alpha.N` runtime floors. [`scripts/package-contract.mjs`](../scripts/package-contract.mjs) owns the machine-readable values, and `npm run runtime:check` prevents package metadata and the retained-package rehearsal or public-promotion workflows from drifting away from them. The validator parses `.github/workflows/release.yml` for concrete retained-package rows and `.github/workflows/publish-candidate.yml` for the public-install rows; missing, duplicate, or extra tuples fail instead of passing because a required string happens to occur elsewhere in YAML. It also parses executable `run` blocks in each native runtime job and requires that job's exact target/floor assertion; comments and unrelated steps do not count as runtime evidence.

Until the first alpha candidate passes the complete retained-artifact workflow and application gates, these are candidate support boundaries rather than a claim that prebuilt packages are publicly available.

## Node.js

| Runtime | Status |
|---|---|
| Node.js 22.x | Supported alpha major; source and retained native/Wasm evidence required |
| Node.js 24.x | Supported alpha major and release build runtime |
| Node.js 23.x | Unsupported non-LTS line |
| Node.js 25.x and later | Outside `engines` and unsupported; untested future majors are not implied |

The package engine is exactly <!-- ndarx-claim: node-engine-range -->`>=22 <23 || >=24 <25`<!-- /ndarx-claim -->. The disjoint range intentionally declares only the two target LTS majors supported and leaves Node 23, Node 25, and later outside the contract. The internal workflow predicate accepts only complete stable numeric Node versions (optionally prefixed with `v`) before checking that major, so malformed suffixes cannot pass as runtime evidence. npm reports an engine mismatch as a warning by default and rejects installation only when `engine-strict` is enabled; ndarx does not add a surprise load-time major-version gate. Support is re-evaluated explicitly when the matrix changes.

## Native targets and floors

| Package target | Declared alpha floor | Retained-package evidence |
|---|---|---|
| `darwin-arm64`, `darwin-x64` | macOS 15 | Node 22 and 24 on explicit `macos-15`/`macos-15-intel` runners |
| `win32-x64-msvc` | Windows 11 24H2 or Windows Server 2025 | Node 22 and 24 on the explicit `windows-2025` runner; A5 also requires a Windows 11 x64 application run |
| `linux-arm64-gnu`, `linux-x64-gnu` | glibc 2.36, represented by Debian 12 | Node 22 and 24 in digest-pinned Bookworm images on both architectures |
| `linux-arm64-musl`, `linux-x64-musl` | musl 1.2.6, represented by Alpine 3.24 | Node 22 and 24 in digest-pinned Alpine images on both architectures |

These are minimum claimed release environments, not all environments on which the code might happen to load. Older operating systems, older libc versions, Windows arm64, Linux architectures other than x64/arm64, and macOS before 15 are unsupported for the first alpha.

The Linux runtime containers execute the exact retained root and platform archives. Before installing anything, [`scripts/assert-runtime-environment.mjs`](../scripts/assert-runtime-environment.mjs) measures the actual package target, distro, and libc. It reads the distro identity from `os-release`, obtains glibc from Node's runtime report, and obtains musl from `ldd --version`. Target, distro ID, and libc family are exact matches. Distro and libc versions use dot-segment prefixes: Debian `12` accepts `12` and `12.x` but not `120` or `13`, while musl `1.2.6` accepts only `1.2.6` and any `1.2.6.x` form. This permits patch-level image refreshes without silently moving the documented major/minor floor.

The same target assertion runs on the direct host jobs before and after publication, so matrix labels cannot claim a different OS, architecture, or libc selector than the process executing the smoke. The host-native jobs separately run the full JavaScript suite and packed consumer workflow on macOS and Windows. `showRuntime()` reports the selected tier and target. Its `platform.package` field names the associated platform package only while the native tier is active and is `null` under Wasm; it is a sanitized label, not a filesystem loading path.

## Node-targeted Wasm

The experimental alpha targets **bounded Node fallback**. Use native for
repeated large jobs. These limits apply to the example applications on all
supported platforms. The general loader still selects Wasm when native is
missing. It cannot enforce application budgets for arbitrary calling code.
An explicit mismatched tier fails even for small work. When native is
missing or Wasm is forced, the executing application checks these bounds
before calling numerical kernels.

- Telemetry allows up to 100,000 total row visits per analysis
  (`rows × iterations`) in either precision. Only the explicit diagnostic
  combination `wasm --diagnostic-wasm` opts into the historical stress path.
  Keep that path inside `run-worker.mjs` with the original RSS and time stops.
- A batch Wasm generation permits up to 100 jobs, 1,000,000 cumulative
  rows, 8,000,000 cumulative sample elements and 8,000,000 cumulative
  projected elements. Each request allows at most 16 features and 16 outputs.
  These counts include admitted numerical failures and full projections in
  summary mode. One million-row 8×8 job exhausts the generation. The
  100-job large soak requires native. For more work, install the matching
  native package. There is no automatic retry.
- Rolling financial statistics allow 3–10,001 price rows, 1–10 iterations
  and at most 100,000 rolling cells across all iterations on Wasm
  (`(price rows − window) × window × iterations`). The native cap is 1,000,000.

These engineering limits bound the tested workloads. They do not guarantee
a memory ceiling for every mix of inputs.

The Wasm package is a fallback for Node.js 22 and 24. The retained scalar artifact is mandatory; SIMD and relaxed-SIMD flavors are optional accelerators selected by feature probing. Release CI runs the full forced-Wasm suite and the packed root-only fallback smoke on both Node majors.

This does not establish browser, Deno, Bun, edge-worker, or WASI support.

**Known pre-release memory limitation:** local Wasm archives still fail ordinary
million-row telemetry stress on Windows/Node 22/24 at the application's 1 GiB
process stop, despite passing numerical and explicit-GC checks. The last measured
variance/std-copy-reduced candidate failed once on each major; repeated failing
runs were stopped. The [statistics packet](developer-preview.md#next-packet-read-only-statistics-without-input-sized-scratch)
records the latest exact archives and failures. The earlier
[memory-reliability packet](developer-preview.md#memory-reliability-implementation-2026-10-11)
records raw/facade controls, delayed wrapper finalization and reusable linear
high-water, with an explicit storage/lifetime design hold and unchanged
acceptance target. Correctness and fallback loading do not establish bounded
memory for repeated large jobs. This remains an open product issue, not a
change to the runtime matrix or permission to claim the fallback ready.

## Changing the matrix

Local product work currently targets Windows x64 with Node 22/24. The
[local preview helper](../examples/preview-consumer/prepare-local.mjs) verifies
the actual selected backend and retains root/native hashes. This engineering
route does not change any target floor or satisfy the seven-target publisher.
For large repeated work, assert native selection explicitly; fallback loading
and small numerical parity do not establish the Wasm ordinary-memory contract.
The [Wasm ownership disposition](developer-preview.md#p3b-wasm-ownership-disposition)
is DESIGN HOLD, not a successful storage repair.

Changing a runtime claim requires one coordinated change:

1. update `NODE_ENGINE_RANGE`, `SUPPORTED_NODE_MAJORS`, `RUNTIME_FLOORS`, and `PLATFORM_PACKAGES` in [`scripts/package-contract.mjs`](../scripts/package-contract.mjs), including the structured Linux family, distro, and version-prefix fields;
2. update the retained-package jobs in `.github/workflows/release.yml` and the public-install jobs in `.github/workflows/publish-candidate.yml` with the complete exact matrix tuple sets, explicit runners or digest-pinned runtime images, and the matching runtime-floor assertion;
3. synchronize platform manifests and the npm lockfile;
4. update this page, [`PRODUCT.md`](../PRODUCT.md), and the alpha limitations/checklist; and
5. run `npm run runtime:check`, package verification, and the complete release rehearsal.

A newer hosted runner or container tag must not silently widen the support promise.
