#!/usr/bin/env bash
# Prints a hash of everything the mobile apps' core is built from, to tell whether a built core is current
set -euo pipefail

cd "$(dirname "$0")/.."
find crates Cargo.toml Cargo.lock rust-toolchain.toml -type f \
  -not -path 'crates/wasm/*' -not -path 'crates/core/examples/*' -not -name .DS_Store -print0 |
  LC_ALL=C sort -z | xargs -0 shasum -a 256 | shasum -a 256 | cut -d ' ' -f 1
