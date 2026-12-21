# Homebrew's rustup is keg-only, so cargo may not be on PATH.
if ! command -v cargo >/dev/null 2>&1; then
  for dir in "$HOME/.cargo/bin" /opt/homebrew/opt/rustup/bin /usr/local/opt/rustup/bin; do
    if [ -x "$dir/cargo" ]; then
      export PATH="$dir:$PATH"
      break
    fi
  done
fi
