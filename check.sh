#!/usr/bin/env bash
set -euo pipefail
mkdir -p "$1"
major=$(node -p 'process.versions.node.split(".")[0]')
exec > >(tee "$1/$major-filter.log") 2>&1
export RAYON_NUM_THREADS=1
node -p 'JSON.stringify({node:process.version,os:process.platform,arch:process.arch,cpu:require("os").cpus()[0].model})'
failed=0
for t in 0 1; do
  export NDARX_FORCE_WASM=$t
  node -e 'require("node:assert").equal(require("ndarx").tier,+process.env.NDARX_FORCE_WASM?"wasm":"native")'
  node node_modules/vitest/vitest.mjs run --maxWorkers=1 tests/spec || failed=1
  node --test examples/array-apps/*.test.mjs || failed=1
done
node check-filter.cjs
for i in 1 2 3 4; do
  modes="scoped raw"; controls="old new"
  if ((i%2==0)); then modes="raw scoped"; controls="new old"; fi
  for m in $controls; do
    dir=wasm-dist
    if [[ "$m" == old ]]; then dir=filter-before; fi
    node benchmarks/p0/filter-readback.mjs "$dir"
    for task in signal mixed; do
      count=4096
      if [[ "$task" == mixed ]]; then count=2048; fi
      TRIAL=$m NDARX_APP_ROUNDS=$count node -r ./compare.cjs benchmarks/p0/applications.mjs wasm "$task" | sed "s/^/$m /"
    done
  done
  for t in 0 1; do
    export NDARX_FORCE_WASM=$t
    tier=native
    if [[ "$t" == 1 ]]; then tier=wasm; fi
    for m in $modes; do
      peer=$tier
      if [[ "$m" == scoped ]]; then peer=$tier-scoped; fi
      NDARX_LEVEL_WARMUP=512 node benchmarks/p0/levels-comparison.mjs "$peer"
      for p in 32 64; do
        for pattern in regular mixed; do
          node benchmarks/p0/raw-columns.mjs spread "$m" "$p" "$pattern"
        done
      done
    done
  done
done
for t in 0 1; do
  export NDARX_FORCE_WASM=$t
  for task in levels spread; do
    for p in 32 64; do
      node --expose-gc benchmarks/p0/raw-columns.mjs "$task" raw "$p" mixed
    done
  done
done
node --expose-gc benchmarks/p0/notch.mjs real 4096 4096
test "$failed" = 0
echo "PASS Node $major"

