#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# Hearts' engine, built twice from the same source (docs/decisions/0016):
#   src/ai/hearts/native/hearts.wasm   what the app runs; committed, so nobody needs a compiler to build the site
#   /tmp/hearts-lab                    the lab's own program for this machine: matches, training positions, probes (lab.cc)
# Needs clang with wasm-ld (Ubuntu: clang lld) and g++.
set -eu
cd "$(dirname "$0")/../.."
clang++ --target=wasm32 -msimd128 -mbulk-memory -O3 -ffast-math -DVBYTES=16 -nostdlib -fno-exceptions -fno-rtti -Wno-everything \
  -Wl,--no-entry -Wl,-z,stack-size=262144 src/ai/hearts/native/app.cc -o src/ai/hearts/native/hearts.wasm
g++ -O3 -march=native -ffast-math -DVBYTES="${VBYTES:-32}" -Wno-psabi -o "${LAB_OUT:-/tmp/hearts-lab}" lab/hearts/lab.cc -lpthread
