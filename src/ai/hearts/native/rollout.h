// SPDX-License-Identifier: AGPL-3.0-or-later
#pragma once
#include "core.h"
// First-layer sums kept from play to play, a queue of changes for each seat, applied when that seat next chooses.
#define ACCH 512
struct Acc {
  float a[4][ACCH] __attribute__((aligned(64)));
  short q[4][96];
  int nq[4];
  int8_t th[4];
};
static inline int thermo(int tot, int to) {
  int q = tot * 10;
  int k = (q >= 0 ? q / to : -((-q + to - 1) / to)) + 1;
  return k < 0 ? 0 : k > 12 ? 12 : k;
}
static void accInit(const Net& N, const State& s, Acc& A) {
  State b = s;
  b.nin = 0;
  for (int me = 0; me < 4; me++) {
    int on[200];
    int n = encode(b, me, PEN, on);
    int k = 0;  // drop what changes every play: added when asked
    for (int i = 0; i < n; i++)
      if (!((on[i] >= 597 && on[i] < 615))) on[k++] = on[i];
    for (int i = 0; i < N.h1; i += VW) {
      v16 a = *(v16*)(N.b0 + i);
      for (int j = 0; j < k; j++) a += *(v16*)(N.w0 + (long)on[j] * N.h1 + i);
      *(v16*)(A.a[me] + i) = a;
    }
    A.nq[me] = 0;
  }
  for (int i = 0; i < 4; i++) A.th[i] = thermo(s.score[i] + s.pts[i], s.to);
}
static inline void accCopy(const Net& N, Acc& d, const Acc& s) {
  for (int m = 0; m < 4; m++) {
    for (int i = 0; i < N.h1; i += VW) *(v16*)(d.a[m] + i) = *(const v16*)(s.a[m] + i);
    d.nq[m] = s.nq[m];
    for (int i = 0; i < s.nq[m]; i++) d.q[m][i] = s.q[m][i];
    d.th[m] = s.th[m];
  }
}
#define PUSH(m, x) A.q[m][A.nq[m]++] = (x)
static inline void accPlay(State& s, Acc& A, int c) {  // positive: add input x; negative: take away ~x
  int t = s.turn;
  PUSH(t, ~c);
  for (int m = 0; m < 4; m++) PUSH(m, 52 + 52 * ((t - m) & 3) + c);
  if (s.nin && SUITOF(c) != SUITOF(s.trick[0]) && !(s.voids[t] >> SUITOF(s.trick[0]) & 1))
    for (int r = 1; r < 4; r++) PUSH((t - r) & 3, 476 + 4 * (r - 1) + SUITOF(s.trick[0]));
  bool end = s.nin == 3;
  u8 tr[4] = {s.trick[0], s.trick[1], s.trick[2], (u8)c};
  play(s, c);
  if (end) {
    int w = s.leader;
    bool any = false;
    for (int i = 0; i < 4; i++) {
      int x = tr[i];
      if (SUITOF(x) == 1 || x == QS || x == JD) {
        any = true;
        for (int m = 0; m < 4; m++) PUSH(m, 416 + 15 * ((w - m) & 3) + PEN[x]);
      }
    }
    if (any) {
      int k = thermo(s.score[w] + s.pts[w], s.to);
      while (A.th[w] < k) {
        for (int m = 0; m < 4; m++) PUSH(m, 668 + 12 * ((w - m) & 3) + A.th[w]);
        A.th[w]++;
      }
      while (A.th[w] > k) {
        A.th[w]--;
        for (int m = 0; m < 4; m++) PUSH(m, ~(668 + 12 * ((w - m) & 3) + A.th[w]));
      }
    }
  }
}
static inline int accGreedy(const Net& N, const State& s, Acc& A) {
  u64 l = legal(s);
  if (!(l & (l - 1))) return low(l);
  int me = s.turn, h1 = N.h1, h2 = N.h2;
  const float *P[96], *M[96];
  int np = 0, nm = 0;
  for (int i = 0; i < A.nq[me]; i++) {
    int x = A.q[me][i];
    if (x >= 0) P[np++] = N.w0 + (long)x * h1;
    else M[nm++] = N.w0 + (long)(~x) * h1;
  }
  A.nq[me] = 0;
  const float* V[40];
  int nv = 0;
  for (int i = 0; i < s.nin; i++) {
    int r = (s.leader + i - me) & 3;
    V[nv++] = N.w0 + (long)(260 + 52 * (r - 1) + s.trick[i]) * h1;
  }
  V[nv++] = N.w0 + (long)(597 + s.ntr) * h1;
  V[nv++] = N.w0 + (long)(610 + s.nin) * h1;
  if (s.broken) V[nv++] = N.w0 + 614l * h1;
  if (N.in == INPUTS2) {
    int ex[32];
    int ne = extras(s, me, ex);
    for (int i = 0; i < ne; i++) V[nv++] = N.w0 + (long)ex[i] * h1;
  }
  float x[ACCH] __attribute__((aligned(64))), y[MAXH] __attribute__((aligned(64)));
  for (int i = 0; i < h1; i += VW) {
    v16 a = *(v16*)(A.a[me] + i);
    for (int k = 0; k < np; k++) a += *(const v16*)(P[k] + i);
    for (int k = 0; k < nm; k++) a -= *(const v16*)(M[k] + i);
    *(v16*)(A.a[me] + i) = a;
    for (int k = 0; k < nv; k++) a += *(const v16*)(V[k] + i);
    *(v16*)(x + i) = a;
  }
  int idx[ACCH], m = 0;
  for (int i = 0; i < h1; i++) {
    idx[m] = i;
    m += x[i] > 0;
  }
  for (int i = 0; i < h2; i += VW) {
    v16 a = *(v16*)(N.b1 + i);
    for (int k = 0; k < m; k++) a += x[idx[k]] * *(v16*)(N.w1 + (long)idx[k] * h2 + i);
    *(v16*)(y + i) = a;
  }
  for (int i = 0; i < h2; i++) y[i] = y[i] < 0 ? 0 : y[i];
  int p = -1;
  float b = -1e30f;
  for (u64 z = l; z; z &= z - 1) {
    int c = low(z);
    float v = outv(N, y, c);
    if (v > b + 1e-9f) {
      b = v;
      p = c;
    }
  }
  return p;
}
static inline int rolloutA(const Net& N, State t, const Acc& B, int c, int me) {
  Acc A;
  accCopy(N, A, B);
  accPlay(t, A, c);
  while (t.ntr < 13 && !settled(t)) accPlay(t, A, accGreedy(N, t, A));
  int o[4];
  finalPts(t, o);
  return o[me];
}
