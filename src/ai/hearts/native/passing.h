// SPDX-License-Identifier: AGPL-3.0-or-later
#pragma once
#include "core.h"
// The pass: three picks, one at a time, each with the picks so far among the inputs.
static int encodePass(const State& s, int me, u64 picked, int* on) {
  State t = s;
  int n = 0;
  for (u64 m = s.hand[me]; m; m &= m - 1) on[n++] = low(m);
  on[n++] = 488 + s.dir;
  on[n++] = 492;
  for (u64 m = picked; m; m &= m - 1) on[n++] = 493 + low(m);
  int best = s.score[0];
  for (int i = 1; i < 4; i++)
    if (s.score[i] < best) best = s.score[i];
  for (int i = 0; i < 4; i++) {
    int r = (i - me) & 3;
    int q = s.score[i] * 10;
    int k = (q >= 0 ? q / s.to : -((-q + s.to - 1) / s.to)) + 1;
    if (k < 0) k = 0;
    if (k > 12) k = 12;
    for (int j = 0; j < k; j++) {
      on[n++] = 615 + 12 * r + j;
      on[n++] = 668 + 12 * r + j;
    }
    if (s.score[i] == best) on[n++] = 663 + r;
  }
  if (s.jack) on[n++] = 667;
  return n;
}
static u64 netPass(const Net& N, const State& s, int me, Rng* R = 0, float noise = 0) {
  u64 p = 0;
  for (int i = 0; i < 3; i++) {
    int on[200];
    int n = encodePass(s, me, p, on);
    float y[MAXH] __attribute__((aligned(64)));
    hidden(N, on, n, y);
    int b = -1;
    float bv = -1e30f;
    for (u64 m = s.hand[me] & ~p; m; m &= m - 1) {
      int c = low(m);
      float v = outv(N, y, c);
      if (R && noise > 0) {
        float u = R->f();
        v += -__builtin_logf(-__builtin_logf(u * 0.999998f + 1e-6f)) * noise;
      }
      if (v > bv + 1e-9f) {
        bv = v;
        b = c;
      }
    }
    p |= BIT(b);
  }
  return p;
}
static void resolve(State& s, const u64* ps) {
  if (s.dir != 3) {
    int d = s.dir == 0 ? 1 : s.dir == 1 ? 3 : 2;
    for (int i = 0; i < 4; i++) s.hand[i] &= ~ps[i];
    for (int i = 0; i < 4; i++) {
      int t = (i + d) & 3;
      s.hand[t] |= ps[i];
      s.sent[i] = ps[i];
      s.recv[t] = ps[i];
    }
  }
  for (int i = 0; i < 4; i++)
    if (s.hand[i] & BIT(C2)) s.leader = s.turn = i;
}
