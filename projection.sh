set -euo pipefail
mkdir -p "$1"
major=$(node -p 'process.versions.node.split(".")[0]')
exec > >(tee "$1/$major-projection.log") 2>&1
export NDARX_FORCE_WASM=0 RAYON_NUM_THREADS=1
failed=0
for i in 1 2 3 4 5 6 7 8;do
 modes='prior fixed'
 if ((i%2==0));then modes='fixed prior';fi
 for m in $modes;do
  cp "$RUNNER_TEMP/$m.node" ndarx.darwin-arm64.node
  if ((i==1));then
   node --expose-gc projection.mjs "$m" 16 5 trace
   node --expose-gc projection.mjs "$m" 4 2 trace
  fi
  node projection.mjs "$m" 4 2 || failed=1
  node projection.mjs "$m" 16 5 || failed=1
 done
done
cp "$RUNNER_TEMP/fixed.node" ndarx.darwin-arm64.node
node projection.mjs check
node node_modules/vitest/vitest.mjs run --maxWorkers=1 tests/spec
test "$failed" = 0
