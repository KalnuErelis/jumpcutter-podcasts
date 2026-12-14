#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
set -euo pipefail
cd "$(dirname "$0")"
set --
if [ -n "${WASM_SYSROOT:-}" ]; then
  host=$(rustc -vV | awk '/^host:/ { print $2 }')
  set -- --sysroot "$WASM_SYSROOT" -C "linker=$(rustc --print sysroot)/lib/rustlib/$host/bin/rust-lld"
fi
rustc "$@" detector.rs --edition=2024 --crate-type=cdylib --target wasm32-unknown-unknown \
  -C target-feature=+simd128 -C opt-level=s -C panic=abort -C strip=symbols -C lto=fat \
  -C codegen-units=1 -C link-arg=-zstack-size=16384 -o detector.wasm
