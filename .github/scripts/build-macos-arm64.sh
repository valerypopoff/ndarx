#!/usr/bin/env bash
# Run on the tested ARM64 host, with no dependencies or binaries from either debug leg.
set -euo pipefail
# Bash 3.2 does not apply errexit to standalone [[ ... ]] commands.
[[ $GITHUB_EVENT_NAME == workflow_dispatch && $DISPATCH_MODE == rehearsal ]] || {
  echo "Expected a manual rehearsal" >&2
  exit 1
}
[[ $REVIEWED_SHA =~ ^[0-9a-f]{40}$ && $REVIEWED_SHA == "$GITHUB_SHA" ]] || {
  echo "Invalid or mismatched reviewed revision" >&2
  exit 1
}

work="$RUNNER_TEMP/ndarx-arm64-release"
test ! -e "$work"
git worktree add --detach "$work" "$REVIEWED_SHA"
cd "$work"
test "$(git rev-parse --verify HEAD)" = "$REVIEWED_SHA"
node scripts/assert-runtime-environment.mjs --target darwin-arm64
node -e 'require("node:assert/strict").equal(process.versions.node.split(".")[0], "24")'
rustc -vV | grep -Fx 'release: 1.95.0'
export CARGO_TARGET_DIR="$work/target"
npm ci

binding=ndarx.darwin-arm64.node
status=$(git status --porcelain=v1 --untracked-files=all)
if [[ -n $status || -e $binding || -L $binding ]]; then
  echo "Unexpected source changes or pre-existing ARM64 binding" >&2
  exit 1
fi
npx napi build --platform --release --target aarch64-apple-darwin --cargo-flags="--locked" --js false
[[ -f $binding && -s $binding && ! -L $binding ]] || {
  echo "Expected a nonempty regular ARM64 binding" >&2
  exit 1
}
node -e 'const binding = require("./" + process.argv[1]);
  require("node:assert/strict").equal(binding.__ndarxBuildIdentity(), process.env.REVIEWED_SHA);' "$binding"
