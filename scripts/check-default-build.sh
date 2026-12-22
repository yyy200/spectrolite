#!/usr/bin/env bash
# Fails if the default build contains WebGPU code, or if the check itself no longer works.
# Run after `npm run build` and `npm run build:gpu`.
set -euo pipefail
cd "$(dirname "$0")/../web"

for text in '@compute' 'navigator.gpu'; do
  if grep -rnoF -- "$text" dist; then
    echo "error: the default build contains $text" >&2
    exit 1
  fi
  # Finding nothing only means something if the text would have survived the build.
  if ! grep -rqF -- "$text" dist-gpu; then
    echo "error: the WebGPU build doesn't contain $text, so this check proves nothing" >&2
    exit 1
  fi
done
echo "The default build contains no WebGPU code."
