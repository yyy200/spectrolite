#!/usr/bin/env bash
# Builds spectrolite's MP3 decoder on its own, with the same flags as the app's SIMD build.
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/env.sh
out="$PWD/performance/js/wasm"
RUSTFLAGS="-C target-feature=+simd128" wasm-pack build performance/js/decoder --release --target web \
  --out-dir "$out" --out-name decoder --no-pack --features simd
wasm-opt -O3 "$out/decoder_bg.wasm" -o "$out/decoder_bg.wasm"
