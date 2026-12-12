# P0 and P1: reproducible control and direct owned export

Read [the common guide](README.md) first. P0/P1 completed locally on 2026-10-26;
this guide now preserves their implementation and regression contract.
Outcome: remove one input-sized Rust temporary from native Float64 export without
changing the public API or accepted ownership. Timing benefit is a separate test.

## P0.1 Inspect and identify the control

**Status (2026-10-26): DONE locally — reviewed control and retained identities; no immutable release qualification.**

Read `docs/developer-preview.md`, specifically its native-owner-lifetime record,
and the existing files below. These are historical inputs, not scripts to rerun
in place:

```powershell
Get-Content target/native-memory-ownership-20261015/candidate-manifest.json
Get-Content target/native-memory-ownership-20261015/final-evidence-audit.json
```

1. Review pending production changes in `src/{lib,external_memory}.rs`,
   `js/stable-api.ts`, core `{ndarray,reduce,stats,ufunc}.rs`, new memory tests,
   preview consumer and CI. Preserve unrelated changes.
2. Resolve archive, input, consumer and Node 22/24 executable paths from the
   manifest. Check existence and SHA-256 with `Get-FileHash -Algorithm SHA256`.
   Check each runtime with `& $Node --version`; do not assume PATH selects it.
3. Verify applicability to **all** production inputs: core/adapters/JS,
   Cargo/npm manifests and locks, toolchain, build scripts and flags. The five
   hashes in the final audit alone do not establish a current-source control.
4. If applicability cannot be established, rebuild an ordinary control in a new
   destination using current owners. Preserve the old accepted artifacts. Dirty
   source must remain dirty in identity metadata, not borrow the base SHA.
5. Record control A, future candidate B, input bytes, runtime paths, unchanged
   validation reused, checks requiring repetition, and a fresh output directory.

Exit: another agent can identify and reproduce A without searching history.
Missing historical artifacts are a reuse failure, not permission to fabricate
them. A reproduced correctness/install failure must be fixed before optimizing.

## P0.2 Reproduce the installed consumer

**Status (2026-10-26): DONE locally — archive helper and installed native/fallback consumers on Node22/24.**

Owners: `examples/preview-consumer/{README.md,analyze.test.mjs,run-worker.mjs}`,
`scripts/smoke-packed-{native,wasm}.mjs`, `scripts/artifact-provenance.mjs`,
`scripts/benchmark-retained-package.mjs::prepareInstalledConsumer`.

1. Copy the example's complete file closure into a fresh writable consumer
   outside the checkout, using the established helper when possible. Do not
   modify the historical consumer or its `node_modules`.
2. Install explicit root and Windows archive paths. Run inside that consumer:

   ```powershell
   npm install --ignore-scripts --omit=optional --no-audit --no-fund <root.tgz> <windows.tgz>
   node --test analyze.test.mjs
   node <absolute-typescript-cli> --strict --noEmit --target ES2022 --module NodeNext --moduleResolution NodeNext typecheck.mts
   ```

3. Check `showRuntime()` and loaded artifact hashes. Do not count an installed
   test skipped in the checkout as an installed success. Build a separate
   root-only Wasm consumer; never reuse native `node_modules` for fallback proof.
4. Use the implemented `examples/preview-consumer/prepare-local.mjs` helper for
   explicit archives/destination or current local packing and existing checks.
   Preserve its no-overwrite/offline defaults and recorded consumer hashes. Do
   not build a release framework or invoke historical `candidate.mjs prepare`.

Exit: native install/CJS/ESM/types/example checks work from the archive pair;
fallback correctness is distinguished from its open long-run memory condition.

## P0.3 Prepare bounded measurements

**Status (2026-10-26): DONE for the local preparation/attempt; accepted current timing remains open in M2.**

Follow [M0–M2](06-performance.md). Preserve an unmodified accepted consumer and
use a separate hash-verified benchmark staging copy. The operation scorecard can
already use a local package. M1's `--local-package-root` workflow diagnostic mode
is implemented; retained mode still requires its original provenance.

No stable timing window is required to start P1. A/A noise is recorded once plus
one changed-condition retry; continue deterministic work after that budget.

## P1.1 Add the core destination-fill primitive

**Status (2026-10-26): DONE locally — `copy_f64_into` and scoped allocation/layout regressions.**

Owners: `crates/core/src/ndarray.rs::{to_f64_vec,decode_element_as_f64,read_buffer}`
and `crates/core/tests/preallocated_allocations.rs::{observe,Requests}`.

Implemented API: `copy_f64_into(&self, destination: &mut [u8]) -> NdarxResult<()>`.
The name is new; use `copy_f64_into` in focused test names too.

1. Compute checked `size * size_of::<f64>()`; require exact destination length
   before writing. Wrong length must leave destination bytes unchanged.
2. Reuse existing dtype decoding and error behavior. For contiguous Float64,
   copy the checked logical byte span including source offset. Do not assume a
   generic `Vec<u8>` or sliced byte source is aligned for an f64 reference.
3. For other layouts/dtypes, acquire one storage read guard, traverse logical
   C order using checked offsets, and write each f64's native-endian bytes.
   Reuse traversal helpers where possible. Do not call lock-reacquiring `item()`
   per element, allocate an N-element vector, or mutate the source.
4. Keep `to_f64_vec()` behavior unchanged as a comparison/control. Do not change
   `Clone`, axis-reduction ownership, pools or external-memory accounting.
5. Test scalar, empty, contiguous offset, transpose, stepped/reverse and
   zero-stride views; all currently accepted raw numeric conversion dtypes;
   NaN, infinities and signed zero; deliberately unaligned source bytes.
   Compare logical output to the existing export and independent literal cases.
6. In the existing allocator test executable, allocate input/destination before
   `observe`, warm the path, then assert no 8N staging allocation. A tiny O(rank)
   iterator allocation is distinct from an input-sized buffer. Test large and
   small N so a proportional scratch allocation cannot hide under a loose cap.

```powershell
cargo test --locked -p ndarx-core copy_f64_into
cargo test --locked -p ndarx-core --no-default-features copy_f64_into
cargo test --locked -p ndarx-core --test preallocated_allocations
cargo test --locked -p ndarx-core --no-default-features --test preallocated_allocations
```

Exit: values/errors unchanged, invalid length fails before mutation, allocation
proof demonstrates elimination of the temporary rather than of the destination.

## P1.2 Wire the native adapter and preserve transfer

**Status (2026-10-26): DONE locally — independent JS-owned destination; native transfer/alias behavior validated.**

Owners: `src/lib.rs::NdArray::to_f64_typed_array`,
`js/stable-api.ts::toTypedArray`, existing direct evidence tests.

Replacement sequence: checked output byte length -> allocate/root JS ArrayBuffer
-> core fill call -> core read guard released -> existing TypedArray/N-API wrapping.
There must be **no N-API call while holding a Rust storage guard**. Do not return
an external ArrayBuffer or a view of native storage. Keep raw `toF64Array` and
the stable wrapper's Int32 conversion unchanged; P1 does not remove that latter
conversion. Do not add a new public method for the private core helper.

Extend `tests/spec/alpha-direct-evidence.test.ts` rather than duplicating its
existing export suite. Verify two exports do not share storage; mutation in
either direction is isolated; an export survives source lifetime; structured
clone/worker transfer detaches only the exported buffer; subsequent ndarray
operations still work. Include reverse, transpose, offset, scalar, empty and
special-value cases on the supported root. Raw dtype coverage belongs in core
tests, not a widened supported facade.

After sequential required rebuilds, run:

```powershell
node scripts/run-vitest.mjs tests/spec/alpha-direct-evidence.test.ts tests/spec/alpha-public-api.test.ts tests/spec/public-array-contract.test.ts tests/spec/adapter-capabilities.test.ts tests/spec/native-memory.test.ts
node scripts/run-vitest.mjs --force-wasm tests/spec/alpha-direct-evidence.test.ts tests/spec/alpha-public-api.test.ts tests/spec/public-array-contract.test.ts tests/spec/adapter-capabilities.test.ts
```

Exit: fresh native and affected Wasm artifacts preserve behavior and capability
manifests. A stale binary passing source-aliased JS tests is not completion.

## P1.3 Add a separate large-export lifetime case

**Passed locally at `1117f57`.** The [Node 24 rehearsal failure](../developer-preview.md#portable-engineering-rehearsal-and-export-failure)
is retained. All eight clean-source export cases and two extra Node 24
contiguous controls passed at [qualification](../developer-preview.md#windows-qualification-1117f57).
Keep the original lifecycle and budgets on successors.

Owners: existing `tests/support/native-memory-{child,soak}.mjs`,
`tests/spec/native-memory.test.ts`, and the installed consumer helper from P0.

Add a named mode; **do not change the original `soak` mode or CSV schedule**.
Specify 100 batches alternating 100K and 1M Float64 outputs, with batches 20 and
100 both 1M. Freeze the lifecycle before measuring either build:

1. For each batch, create a fresh source with `v(i)=((i%257)-128)/8`; construct
   the ndarray through the installed supported root. Do not reuse a native
   source in A but recreate it in B. Release the JS staging source after import.
2. Export inside a helper whose local ndarray/view references end before sending
   the result. Transfer only the fresh JS-owned export to the receiver.
3. Receiver verifies every element by the formula, releases the result, then
   acknowledges the batch. Sender waits for that acknowledgement, yields exactly
   one event-loop turn and samples. Do not start the next batch early. At most
   one output is in flight; no output is intentionally retained at sampling.
4. Run C-order and reverse-view variants as separate named 100-batch cases.
   Reverse-view expected element i is `v(N-1-i)`. Use the same source allocation,
   transfer, drop/ack/yield/sample schedule on A and B; record it in the result.

Bound the entire case to five minutes, sampled RSS below 1 GiB and batch-20 to
batch-100 warm growth below 128 MiB. No forced GC or extra settlement sleeps.
Run identical cases on A and B; a new test passing only B is not an A/B result.

Make the new mode accept the explicit installed root if needed, validate its
identity, and propagate it into the owned worker. Never infer that the existing
ordinary `soak` supports a package-root argument: it does not.

Exit: full output correctness and unchanged ownership under repeated ordinary
use; no acceptance claim from diagnostics or forced collection.

## P1.4 Close the packet, not just the loop change

**Status (2026-10-26): DONE locally — deterministic allocation gain and ordinary memory accepted; speed INCONCLUSIVE.**

Once B settles, run unchanged controls on Node 22/24, three fresh processes per
major for ordinary installed CSV and the original soak, plus the new export case.
Use verified absolute executable paths from P0, not two runs of the PATH default.
For each major, the direct soak command from the repository root is:

```powershell
& $Node --version
& $Node tests/support/native-memory-child.mjs soak
```

Run the installed CSV from its consumer with `& $Node run-worker.mjs
<original-telemetry-1m.csv> 10 native`. Inspect/preserve `NODE_OPTIONS`; do not
allow inherited diagnostic flags to change ordinary acceptance. Verify the
soak receipt reports `explicitGc: false`. If isolating child options is needed,
restore the caller environment afterward rather than changing machine settings.

For package smokes, select verified `$NpmCli` and call the scripts directly so
their Node/npm children inherit `process.execPath`, without changing PATH:

```powershell
$PreviousNpmExecPath = $env:npm_execpath
try {
  $env:npm_execpath = $NpmCli
  & $Node scripts/smoke-packed-native.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Native package smoke failed' }
  & $Node scripts/smoke-packed-wasm.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Wasm package smoke failed' }
} finally {
  $env:npm_execpath = $PreviousNpmExecPath
}
```

Record actual child versions. These shorthand scripts otherwise use PATH:

```powershell
npm run memory:soak:native
npm run test:package:native
npm run test:package:wasm
```

The original installed CSV command remains `node run-worker.mjs
<original-telemetry-1m.csv> 10 native` inside its consumer. It validates 80
outputs, not a million-row export. The original soak uses the checkout; verify
its ordinary `.node` digest matches the installed native artifact and label the
result accurately. Do not add unsupported budget/path flags.

Run M2/M3 once within their timing budget. Reject ownership/errors/memory failures
or a reproducible material regression. With inconclusive timing, retain a proven
allocation improvement only if behavior and ordinary memory pass; report speed
unknown. Update `docs/development.md`, the owning preview evidence, and P0/P1
status in `plan.md`. No automatic commit or release action follows.
