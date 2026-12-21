#!/usr/bin/env bash
set -euo pipefail
mkdir -p "$1"
major=$(node -p 'process.versions.node.split(".")[0]')
exec > >(tee "$1/$major-repeat.log") 2>&1
export RAYON_NUM_THREADS=1 NDARX_FORCE_WASM=1
node -p 'JSON.stringify({node:process.version,os:process.platform,arch:process.arch,cpu:require("os").cpus()[0].model})'
node check-filter.cjs
for i in {1..10}; do
  modes="new old"
  if ((i%2==0));then modes="old new";fi
  for task in signal mixed; do
    count=4096
    if [[ "$task" == mixed ]];then count=2048;fi
    for m in $modes;do
      TRIAL=$m NDARX_APP_ROUNDS=$count node -r ./compare.cjs benchmarks/p0/applications.mjs wasm "$task" | sed "s/^/$m /"
    done
  done
done
echo "PASS Node $major"
