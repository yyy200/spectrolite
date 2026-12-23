#!/usr/bin/env bash
# Builds the wasm module twice: with SIMD, and a scalar fallback.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/env.sh

for tool in cargo wasm-pack wasm-opt; do
  command -v "$tool" >/dev/null 2>&1 || { echo "error: $tool not found, see README.md" >&2; exit 1; }
done

build() {
  local name="$1" rustflags="$2"
  shift 2
  local out="$PWD/web/src/wasm/$name"
  RUSTFLAGS="$rustflags" wasm-pack build core --release --target web \
    --out-dir "$out" --out-name spectrogram_core --no-pack "$@"
  wasm-opt -O3 "$out/spectrogram_core_bg.wasm" -o "$out/spectrogram_core_bg.wasm"
}

build simd "-C target-feature=+simd128" --features simd
build scalar ""
ls -l web/src/wasm/*/*.wasm
