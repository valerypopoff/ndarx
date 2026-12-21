#!/usr/bin/env bash
set -euo pipefail
node -e 'console.log(process.version, process.platform, process.arch); require("node:assert/strict").equal(process.versions.node.split(".")[0], "26")'
npm --version
case "$EXPECTED_TARGET" in
  *-musl) floor=musl ;;
  *-gnu) floor=glibc ;;
  *) floor= ;;
esac
node scripts/assert-runtime-environment.mjs --target "$EXPECTED_TARGET" ${floor:+--floor "$floor"}
for mode in 0 1; do
  export NDARX_FORCE_WASM=$mode
  if [[ $mode == 1 ]]; then set -- --force-wasm; else set --; fi
  node scripts/run-vitest.mjs "$@" tests/spec/finite-means.test.ts tests/spec/projection.test.ts tests/spec/extreme-std.test.ts
  npm run test:app
done
