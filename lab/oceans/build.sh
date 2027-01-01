#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-or-later
# The Ocean's Eleven lab's program for this machine (lab.cc says what it does). The app needs none of this: it runs
# src/ai/oceans/brain.ts on the weights in src/ai/oceans/models. Needs clang (or CXX=g++).
set -eu
cd "$(dirname "$0")"
"${CXX:-clang++}" -std=c++17 -O3 -march=native -ffast-math -pthread -o "${LAB_OUT:-/tmp/oceans-lab}" lab.cc
