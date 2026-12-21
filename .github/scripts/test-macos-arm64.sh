#!/usr/bin/env bash
# One invocation per setup-node step on the same disposable macos-15 runner.
set -euo pipefail

profile=$1
major=$2
case "$profile:$major" in
  debug:22|debug:24|debug:26|release:22|release:24|release:26) ;;
  *) echo "Unexpected macOS test configuration: $profile $major" >&2; exit 1 ;;
esac

node -e 'const assert = require("node:assert/strict");
  console.log(process.version, process.platform, process.arch, process.execPath);
  assert.equal(process.versions.node.split(".")[0], process.argv[1]);
  assert.equal(process.platform, "darwin");
  assert.equal(process.arch, "arm64");' "$major"

# Never inherit a previous leg's dependencies, native output or modified fixtures.
work="$RUNNER_TEMP/ndarx-node-$major"
git worktree add --detach "$work" "$GITHUB_SHA"
cd "$work"
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
node scripts/assert-runtime-environment.mjs --target darwin-arm64
npm ci

if [[ $profile == debug ]]; then
  npx napi build --platform --cargo-flags="--locked"
  npm run build:ts
  npm run api:check
  npm run typecheck:public
  npm run typecheck:harness
  npm run runtime:check
  NDARX_EXPECT_TIER=native npm run test:ci
  node examples/preprocess.mjs
  node examples/preprocess-worker.mjs
  node examples/interop.mjs
  node examples/matrix.mjs
  npm run package:loader
  npm run test:app
else
  inputs="$RUNNER_TEMP/inputs"
  cp "$inputs/bindings/ndarx.darwin-arm64.node" .
  cp -R "$inputs/wasm-dist" "$inputs/release-packages" .
  npm run package:loader
  npm run build:ts
  npm run package:verify
  cargo --version
  cargo fetch --locked
  CARGO_NET_OFFLINE=true NDARX_EXPECT_TIER=native npm run test:ci
  npm run test:package:native -- --release-directory release-packages
fi
