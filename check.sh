#!/usr/bin/env bash
set -euo pipefail
out="$1"
major=$(node -p 'process.versions.node.split(".")[0]')
mkdir -p "$out"
failed=0
check() {
  local log="$out/$major-$1.log"
  shift
  if "$@" > "$log" 2>&1; then
    echo "PASS $log"
    tail -4 "$log"
  else
    echo "FAIL $log"
    tail -24 "$log"
    failed=1
  fi
}
node -p 'JSON.stringify([process.version,process.platform,process.arch,require("ndarx").showRuntime().tier])'
unset NDARX_FORCE_WASM
check types npm run typecheck:public
for backend in native wasm; do
  if [[ $backend == wasm ]]; then export NDARX_FORCE_WASM=1; else export NDARX_FORCE_WASM=0; fi
  check "$backend-spec" node node_modules/vitest/vitest.mjs run --maxWorkers=1 tests/spec
  unset NDARX_FORCE_WASM
  check "$backend-pack" npm run "test:package:$backend"
done
check results node benchmarks/p0/public-platform.mjs
cat "$out/$major-results.log"
exit "$failed"
