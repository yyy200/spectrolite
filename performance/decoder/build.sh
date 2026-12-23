#!/usr/bin/env bash
# Builds the app's decoder for bench.mjs: as it is (new), and without the local changes (base).
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/env.sh
build() {
  local out="$PWD/performance/decoder/wasm/$1"
  RUSTFLAGS="-C target-feature=+simd128" CARGO_TARGET_DIR="$PWD/performance/decoder/target/$1" \
    wasm-pack build core --release --target web --out-dir "$out" --out-name core --no-pack -- "${@:2}"
  wasm-opt -O3 "$out/core_bg.wasm" -o "$out/core_bg.wasm"
}
build base --no-default-features --features realfft/wasm_simd,rustfft/wasm_simd &
base=$!
build new --features simd
wait $base
