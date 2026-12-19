#!/usr/bin/env bash
set -euo pipefail
mkdir -p "$1"
major=$(node -p 'process.versions.node.split(".")[0]')
exec > >(tee "$1/$major-wide.log") 2>&1
export RAYON_NUM_THREADS=1 NDARX_PRIOR="$PWD/dist/projection-prior.js"
node -p '[process.version,process.platform,process.arch]'
for backend in 0 1; do
  export NDARX_FORCE_WASM=$backend
  node -e 'require("node:assert").equal(require("ndarx").tier,+process.env.NDARX_FORCE_WASM?"wasm":"native")'
  node node_modules/vitest/vitest.mjs run --maxWorkers=1 tests/spec/projection.test.ts tests/spec/public-workflows.test.ts tests/spec/workflow-metadata.test.ts
done
export NDARX_FORCE_WASM=0
node check-wide.cjs
run() {
  node benchmarks/p0/wide-projection.mjs "$@"
}
for pass in 1 2 3 4; do
  modes="fused prior js chain"; pair="fused prior"
  if (( pass % 2 == 0 )); then modes="chain js prior fused"; pair="prior fused"; fi
  for shape in 4x2 4x8 8x4 8x9 16x8 16x32 32x16 64x8 5x4 8x12; do
    for mode in $modes; do run "$mode" "${shape%x*}" "${shape#*x}" 4096 128; done
  done
  for mode in $pair; do
    run "$mode" 4 2 4096 2048
    for shape in 5x4 8x8 8x12 16x32; do run "$mode" "${shape%x*}" "${shape#*x}" 256 1024; done
  done
done
