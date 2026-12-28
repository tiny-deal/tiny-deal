// SPDX-License-Identifier: AGPL-3.0-or-later
#pragma once
#include "../../src/ai/hearts/native/core.h"
#include "../../src/ai/hearts/native/endgame.h"
#include "../../src/ai/hearts/native/passing.h"
#include "../../src/ai/hearts/native/rollout.h"
struct Hist {
  u8 n;
  u8 seat[52], card[52];
  State at[52];
};
struct Spec {
  const Net* net;
  const Net* root;
  int worlds;
  int endTricks;
  float belief;
  int mcts;
  float c;
  int passWorlds;
  int passCands;
  int netOnly;
  float prior;
  int opp;
  float osoft;
};
static inline int rollout(const Net& N, State t, int me) {
  while (t.ntr < 13 && !settled(t)) play(t, greedy(N, t));
  int o[4];
  finalPts(t, o);
  return o[me];
}
// log-likelihood of the others' plays so far, were the hidden hands these, under softmax(net points / T)
static float loglik(const Net& N, const Hist& H, int me, const u64* w, float T) {
  float L = 0;
  u64 h[4] = {w[0], w[1], w[2], w[3]};
  for (int i = H.n - 1; i >= 0; i--) {
    int p = H.seat[i];
    h[p] |= BIT(H.card[i]);
    if (p == me) continue;
    State s = H.at[i];
    for (int j = 0; j < 4; j++) {
      s.hand[j] = h[j];
      s.sent[j] = s.recv[j] = 0;
    }
    u64 l = legal(s);
    if (!(l & (l - 1))) continue;
    int on[200];
    int n = encode(s, p, PEN, on);
    if (N.in == INPUTS2) n += extras(s, p, on + n);
    float y[MAXH] __attribute__((aligned(64)));
    hidden(N, on, n, y);
    float v[13], mx = -1e30f, pv = 0;
    int k = 0;
    for (u64 m = l; m; m &= m - 1) {
      int c = low(m);
      float x = outv(N, y, c) * 26 / T;
      v[k++] = x;
      if (x > mx) mx = x;
      if (c == H.card[i]) pv = x;
    }
    float z = 0;
    for (int j = 0; j < k; j++) z += __builtin_expf(v[j] - mx);
    float pr = __builtin_expf(pv - mx) / z;
    L += __builtin_logf(0.03f / k + 0.97f * pr);
  }
  return L;
}
struct Res {
  int card;
  int k;
  int cs[13];
  float v[13];
  int n;
};
static Res searchPlay(const Spec& S, const State& s0, const Hist& H, Rng& R) {
  Res r;
  r.k = 0;
  r.n = 0;
  int me = s0.turn;
  State s = s0;
  for (int i = 0; i < 4; i++)
    if (i != me) s.sent[i] = s.recv[i] = 0;
  u64 l = legal(s);
  for (u64 m = l; m; m &= m - 1) {
    r.v[r.k] = 0;
    r.cs[r.k++] = low(m);
  }
  if (r.k == 1) {
    r.card = r.cs[0];
    return r;
  }
  if (S.netOnly) {
    r.card = greedy(*S.root, s0);
    return r;
  }
  bool exact = S.endTricks && (13 - s.ntr) <= S.endTricks;
  int W = S.worlds, M = S.belief > 0 ? W * 4 : W;
  static thread_local u64 ws[4096][4];
  static thread_local float lw[4096];
  if (M > 4096) M = 4096;
  float mx = -1e30f;
  for (int i = 0; i < M; i++) {
    sampleWorld(s, me, R, ws[i]);
    if (S.belief > 0) {
      lw[i] = loglik(*S.net, H, me, ws[i], S.belief);
      if (lw[i] > mx) mx = lw[i];
    }
  }
  double cum = 0;
  static thread_local double cw[4096];
  if (S.belief > 0)
    for (int i = 0; i < M; i++) {
      cum += __builtin_expf(lw[i] - mx);
      cw[i] = cum;
    }
  double u0 = S.belief > 0 ? R.f() * cum / W : 0;
  int q = 0;
  for (int i = 0; i < W; i++) {
    int wi = i;
    if (S.belief > 0) {
      double u = u0 + i * cum / W;
      while (q < M - 1 && cw[q] < u) q++;
      wi = q;
    }
    State b = s;
    for (int j = 0; j < 4; j++) b.hand[j] = ws[wi][j];
    Acc B;
    if (exact) TS_.nodes = 0;
    else accInit(*S.net, b, B);
    for (int k = 0; k < r.k; k++) {
      State t = b;
      play(t, r.cs[k]);
      if (exact) {
        int8_t v[4];
        TS_.solve(t, v);
        r.v[k] += v[me];
      } else r.v[k] += rolloutA(*S.net, b, B, r.cs[k], me);
    }
    r.n++;
  }
  int bi = 0;
  for (int k = 0; k < r.k; k++) {
    r.v[k] /= r.n;
    if (r.v[k] < r.v[bi] - 1e-6f) bi = k;
  }
  r.card = r.cs[bi];
  return r;
}
static u64 searchPass(const Spec& S, const State& s, int me, Rng& R) {
  u64 c[64];
  int n = 0;
  c[n++] = netPass(*S.root, s, me);
  if (!S.passWorlds || S.netOnly) return c[0];
  for (int i = 0; i < S.passCands * 4 && n < S.passCands; i++) {
    u64 p = netPass(*S.root, s, me, &R, 0.06f);
    bool d = false;
    for (int j = 0; j < n; j++) d |= c[j] == p;
    if (!d) c[n++] = p;
  }
  double v[64] = {0};
  for (int w = 0; w < S.passWorlds; w++) {
    State b = s;
    int cs[39], k = 0;
    for (int i = 0; i < 52; i++)
      if (!(s.hand[me] >> i & 1)) cs[k++] = i;
    for (int i = 38; i > 0; i--) {
      int j = R.below(i + 1);
      int t = cs[i];
      cs[i] = cs[j];
      cs[j] = t;
    }
    k = 0;
    for (int i = 0; i < 4; i++)
      if (i != me) {
        b.hand[i] = 0;
        for (int j = 0; j < 13; j++) b.hand[i] |= BIT(cs[k++]);
      }
    u64 ps[4];
    for (int i = 0; i < 4; i++)
      if (i != me) ps[i] = netPass(*S.net, b, i);
    for (int j = 0; j < n; j++) {
      State t = b;
      ps[me] = c[j];
      resolve(t, ps);
      for (int i = 0; i < 4; i++)
        if (i != me) t.sent[i] = t.recv[i] = 0;
      v[j] += rollout(*S.net, t, me);
    }
  }
  int b = 0;
  for (int j = 1; j < n; j++)
    if (v[j] < v[b] - 1e-6) b = j;
  return c[b];
}
