#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# The daily's solver (docs/daily.md): moon.wasm, which the page and the scripts run; committed, so nobody needs a
# compiler to build the site. Needs clang with wasm-ld (Ubuntu: clang lld).
set -eu
cd "$(dirname "$0")"
clang++ --target=wasm32 -mbulk-memory -O3 -nostdlib -fno-exceptions -fno-rtti -Wall \
  -Wl,--no-entry -Wl,-z,stack-size=262144 app.cc -o moon.wasm
