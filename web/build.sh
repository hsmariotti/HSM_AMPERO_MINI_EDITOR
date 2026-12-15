#!/bin/sh
# Compiles the editor's core for the browser into web/core.wasm.
# Needs rustup with the wasm32-unknown-unknown target.
set -e
here=$(cd "$(dirname "$0")" && pwd)
rustup=$(command -v rustup || echo "$(brew --prefix rustup)/bin/rustup")
tools=$(dirname "$("$rustup" which --toolchain stable cargo)")
cd "$here/.."
PATH="$tools:$PATH" CARGO_TARGET_DIR=target/web "$tools/cargo" build --release \
  --target wasm32-unknown-unknown -p hsm-web-core
cp target/web/wasm32-unknown-unknown/release/hsm_web_core.wasm web/core.wasm
ls -l web/core.wasm
