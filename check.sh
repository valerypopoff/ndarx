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
node -e 'require("node:assert").equal(typeof require("./dist/loader.js").nativeProjectionSums,"function")'
node check-wide.cjs
run() {
  node benchmarks/p0/wide-projection.mjs "$@"
}
for modes in 'fused prior chain' 'chain prior fused' 'prior fused chain' 'chain fused prior'; do
  for shape in 16x32 32x16; do
    for mode in $modes; do run "$mode" "${shape%x*}" "${shape#*x}" 4096 512; done
    for mode in $modes; do
      if [[ "$mode" != chain ]]; then run "$mode" "${shape%x*}" "${shape#*x}" 256 1024; fi
    done
  done
done
