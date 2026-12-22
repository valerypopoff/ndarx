#!/bin/sh
set -eu
cd "$(dirname "$0")"
export INVENTORY=fcd531454bf20910dd82525055cfa5c792d23040c990960155d4b0a7836bfdd2
test "$(node -p process.platform)" = darwin
test "$(sw_vers -productVersion | cut -d. -f1)" = 15
arch=$(node -p process.arch)
case "$arch" in x64|arm64) ;; *) exit 1;; esac
major=$(node -p 'process.versions.node.split(".")[0]')
case "$major" in 22|24|26) ;; *) exit 1;; esac
work=$(mktemp -d)
trap 'node -e "require(\"node:fs\").rmSync(process.argv[1],{recursive:true,force:true})" "$work"' EXIT
tar xf input/cli.tar -C "$work"
export npm_execpath="$work/npm/bin/npm-cli.js"
test "$(node "$npm_execpath" --version)" = 11.19.1
node input/test.mjs "darwin-$arch" "$major" lifecycle
