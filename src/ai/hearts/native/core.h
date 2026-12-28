// SPDX-License-Identifier: AGPL-3.0-or-later
// Hearts: rules, the 716-input encoder, the network, and searches. No allocation in the hot path.
#pragma once
#include <stdint.h>
typedef uint64_t u64;
typedef uint8_t u8;
#define SUITOF(c) ((c) / 13)
#define RANKOF(c) ((c) % 13)
static const u64 SM[4] = {0x1FFFull, 0x1FFFull << 13, 0x1FFFull << 26, 0x1FFFull << 39};
static const u64 HEARTS = 0x1FFFull << 13;
enum { QS = 10, JD = 26 + 9, C2 = 39 };
#define BIT(c) (1ull << (c))
static inline int pop(u64 x) { return __builtin_popcountll(x); }
static inline int low(u64 x) { return __builtin_ctzll(x); }
static inline int high(u64 x) { return 63 - __builtin_clzll(x); }
struct Rng {
  u64 s;
  inline u64 next() {
    u64 z = (s += 0x9E3779B97F4A7C15ull);
    z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ull;
    z = (z ^ (z >> 27)) * 0x94D049BB133111EBull;
    return z ^ (z >> 31);
  }
  inline uint32_t below(uint32_t n) { return (uint32_t)(((next() >> 32) * n) >> 32); }
  inline float f() { return (next() >> 40) * (1.0f / 16777216.0f); }
};
struct State {
  u64 hand[4], played[4], taken[4], sent[4], recv[4];
  u8 trick[4];
  u8 nin, leader, turn, ntr, broken, dir, voids[4];  // dir 0 left 1 right 2 across 3 hold; voids by absolute seat, bit suit
  int8_t pts[4];
  int score[4];
  int to;
  u8 jack;
};
static inline int cardPts(int c, int jack) { return c == QS ? 13 : SUITOF(c) == 1 ? 1 : (c == JD && jack) ? -10 : 0; }
static inline u64 legal(const State& s) {
  u64 h = s.hand[s.turn];
  if (s.ntr == 0 && s.nin == 0) return h & BIT(C2);
  u64 c = h;
  if (s.nin) {
    u64 f = h & SM[SUITOF(s.trick[0])];
    if (f) return f;
  } else if (!s.broken) {
    u64 o = h & ~HEARTS;
    if (o) c = o;
  }
  if (s.ntr == 0) {
    u64 o = c & ~(HEARTS | BIT(QS));
    if (o) c = o;
  }
  return c;
}
static inline void play(State& s, int c) {
  int t = s.turn;
  s.hand[t] &= ~BIT(c);
  s.played[t] |= BIT(c);
  if (s.nin && SUITOF(c) != SUITOF(s.trick[0])) s.voids[t] |= 1 << SUITOF(s.trick[0]);
  s.trick[s.nin++] = c;
  if (SUITOF(c) == 1) s.broken = 1;
  if (s.nin < 4) {
    s.turn = (t + 1) & 3;
    return;
  }
  int b = 0;
  for (int i = 1; i < 4; i++)
    if (SUITOF(s.trick[i]) == SUITOF(s.trick[0]) && s.trick[i] > s.trick[b]) b = i;
  int w = (s.leader + b) & 3;
  for (int i = 0; i < 4; i++) {
    s.taken[w] |= BIT(s.trick[i]);
    s.pts[w] += cardPts(s.trick[i], s.jack);
  }
  s.nin = 0;
  s.ntr++;
  s.leader = s.turn = w;
}
static inline int shooter(const State& s) {
  for (int i = 0; i < 4; i++)
    if ((s.taken[i] & (HEARTS | BIT(QS))) == (HEARTS | BIT(QS))) return i;
  return -1;
}
static inline void finalPts(const State& s, int* o) {
  int m = shooter(s);
  for (int i = 0; i < 4; i++) {
    int j = (s.jack && (s.taken[i] & BIT(JD))) ? -10 : 0;
    o[i] = m < 0 ? s.pts[i] : (i == m ? 0 : 26) + j;
  }
}
// the hand's points can no longer change: stop a playout early
static inline bool settled(const State& s) {
  u64 t = s.taken[0] | s.taken[1] | s.taken[2] | s.taken[3];
  u64 need = HEARTS | BIT(QS) | (s.jack ? BIT(JD) : 0);
  return (t & need) == need;
}

#define INPUTS 716
#define INPUTS2 925
// The extra inputs (networks of INPUTS2): what a small network finds hard to work out from the raw cards.
// 716: 4 seats x 12, the one seat holding every point so far (hearts in six bands, with or without the queen); 764: no points taken yet;
// 765: my cards that nothing unseen beats; 817: my cards that beat nothing unseen; 869: 4 suits x 14, how many the others still hold.
static inline int extras(const State& s, int me, int* on) {
  int n = 0;
  int who = -1, cnt = 0;
  for (int i = 0; i < 4; i++)
    if (s.taken[i] & (HEARTS | BIT(QS))) {
      who = i;
      cnt++;
    }
  if (cnt == 0) on[n++] = 764;
  else if (cnt == 1) {
    int h = pop(s.taken[who] & HEARTS);
    int b = h <= 1 ? 0 : h <= 3 ? 1 : h <= 6 ? 2 : h <= 9 ? 3 : h <= 11 ? 4 : 5;
    on[n++] = 716 + 12 * ((who - me) & 3) + b + ((s.taken[who] & BIT(QS)) ? 6 : 0);
  }
  u64 out = ((1ull << 52) - 1) & ~(s.played[0] | s.played[1] | s.played[2] | s.played[3] | s.hand[me]);
  for (int k = 0; k < 4; k++) {
    u64 o = out & SM[k], h = s.hand[me] & SM[k];
    on[n++] = 869 + 14 * k + pop(o);
    u64 top = o ? h & ~((1ull << high(o)) - 1) : h, bot = o ? h & ((1ull << low(o)) - 1) : 0;
    for (u64 m = top; m; m &= m - 1) on[n++] = 765 + low(m);
    for (u64 m = bot; m; m &= m - 1) on[n++] = 817 + low(m);
  }
  return n;
}
static int encode(const State& s, int me, const u8* penidx, int* on) {  // play phase only
  int n = 0;
  for (u64 m = s.hand[me]; m; m &= m - 1) on[n++] = low(m);
  for (int r = 0; r < 4; r++)
    for (u64 m = s.played[(me + r) & 3]; m; m &= m - 1) on[n++] = 52 + 52 * r + low(m);
  for (int i = 0; i < s.nin; i++) {
    int r = (s.leader + i - me) & 3;
    if (r) on[n++] = 260 + 52 * (r - 1) + s.trick[i];
  }
  for (int r = 0; r < 4; r++)
    for (u64 m = s.taken[(me + r) & 3] & (HEARTS | BIT(QS) | BIT(JD)); m; m &= m - 1) on[n++] = 416 + 15 * r + penidx[low(m)];
  for (int r = 1; r < 4; r++) {
    int v = s.voids[(me + r) & 3];
    for (int k = 0; k < 4; k++)
      if (v >> k & 1) on[n++] = 476 + 4 * (r - 1) + k;
  }
  on[n++] = 488 + s.dir;
  for (u64 m = s.sent[me]; m; m &= m - 1) on[n++] = 493 + low(m);
  for (u64 m = s.recv[me]; m; m &= m - 1) on[n++] = 545 + low(m);
  on[n++] = 597 + s.ntr;
  on[n++] = 610 + s.nin;
  if (s.broken) on[n++] = 614;
  int best = s.score[0];
  for (int i = 1; i < 4; i++)
    if (s.score[i] < best) best = s.score[i];
  for (int i = 0; i < 4; i++) {
    int r = (i - me) & 3;
    for (int w = 0; w < 2; w++) {
      int tot = s.score[i] + (w ? s.pts[i] : 0);
      int q = tot * 10;
      int k = (q >= 0 ? q / s.to : -((-q + s.to - 1) / s.to)) + 1;
      if (k < 0) k = 0;
      if (k > 12) k = 12;
      for (int j = 0; j < k; j++) on[n++] = (w ? 668 : 615) + 12 * r + j;
    }
    if (s.score[i] == best) on[n++] = 663 + r;
  }
  if (s.jack) on[n++] = 667;
  return n;
}
typedef float v16 __attribute__((vector_size(VBYTES), aligned(4)));
#define VW (VBYTES / 4)
// three-layer MLP; weights: l0 [in][h1] (transposed), l1 [in][h2] transposed too, l2 [out][h2]
struct Net {
  int in, h1, h2;
  float *w0, *b0, *w1, *b1, *w2, *b2;
};
static inline float dot(const float* a, const float* b, int n) {
  v16 s = {};
  for (int i = 0; i < n; i += VW) s += *(const v16*)(a + i) * *(const v16*)(b + i);
  float r = 0;
  for (int i = 0; i < VW; i++) r += s[i];
  return r;
}
#define MAXH 1024
static inline void hidden(const Net& N, const int* on, int n, float* y) {
  float x[MAXH] __attribute__((aligned(64)));
  int h1 = N.h1, h2 = N.h2;
  for (int i = 0; i < h1; i += VW) {
    v16 a = *(v16*)(N.b0 + i);
    for (int k = 0; k < n; k++) a += *(v16*)(N.w0 + (long)on[k] * h1 + i);
    *(v16*)(x + i) = a;
  }
  for (int i = 0; i < h2; i++) y[i] = N.b1[i];
  int idx[MAXH], m = 0;
  for (int i = 0; i < h1; i++)
    if (x[i] > 0) idx[m++] = i;
  for (int i = 0; i < h2; i += VW) {
    v16 a = *(v16*)(N.b1 + i);
    for (int k = 0; k < m; k++) a += x[idx[k]] * *(v16*)(N.w1 + (long)idx[k] * h2 + i);
    *(v16*)(y + i) = a;
  }
  for (int i = 0; i < h2; i++)
    if (y[i] < 0) y[i] = 0;
}
static inline float outv(const Net& N, const float* y, int o) { return N.b2[o] + dot(N.w2 + (long)o * N.h2, y, N.h2); }
static u8 PEN[52];
static void initTables() {
  for (int i = 0; i < 13; i++) PEN[13 + i] = i;
  PEN[QS] = 13;
  PEN[JD] = 14;
}
static inline int greedy(const Net& N, const State& s) {
  u64 l = legal(s);
  if (!(l & (l - 1))) return low(l);
  int on[200];
  int n = encode(s, s.turn, PEN, on);
  if (N.in == INPUTS2) n += extras(s, s.turn, on + n);
  float y[MAXH] __attribute__((aligned(64)));
  hidden(N, on, n, y);
  int p = -1;
  float b = -1e30f;
  for (u64 m = l; m; m &= m - 1) {
    int c = low(m);
    float v = outv(N, y, c);
    if (v > b + 1e-9f) {
      b = v;
      p = c;
    }
  }
  return p;
}
// An imagined deal: every unseen card to a seat with room for it, by room left, no seat given a suit it has shown out
// of, the seat's own three still where it passed them. A player who forgets (app.cc) has more cards it thinks may be
// out than there are places for: the spare ones are left out, but never one of `sure`.
static void sampleWorld(const State& s, int me, Rng& R, u64* out, u64 sure = 0) {
  u64 seen = s.hand[me];
  for (int i = 0; i < 4; i++) seen |= s.played[i];
  for (int i = 0; i < s.nin; i++) seen |= BIT(s.trick[i]);
  u64 un = ((1ull << 52) - 1) & ~seen;
  int need[5];
  int room = 0;
  for (int i = 0; i < 4; i++) {
    need[i] = i == me ? 0 : 13 - s.ntr - (((i - s.leader) & 3) < s.nin);
    room += need[i];
  }
  need[4] = pop(un) - room;
  u64 base[5] = {0, 0, 0, 0, 0};
  if (s.dir != 3) {
    int to = (me + (s.dir == 0 ? 1 : s.dir == 1 ? 3 : 2)) & 3;
    u64 k = s.sent[me] & un;
    if (pop(k) <= need[to]) {
      base[to] = k;
      un &= ~k;
      need[to] -= pop(k);
    }
  }
  int cs[52], n = 0;
  for (u64 m = un; m; m &= m - 1) cs[n++] = low(m);
  for (int att = 0; att < 40; att++) {
    int left[5];
    u64 h[5];
    for (int i = 0; i < 5; i++) {
      left[i] = need[i];
      h[i] = base[i];
    }
    for (int i = n - 1; i > 0; i--) {
      int j = R.below(i + 1);
      int t = cs[i];
      cs[i] = cs[j];
      cs[j] = t;
    }
    auto may = [&](int j, int c) { return j == 4 ? !(sure >> c & 1) : j != me && (att >= 36 || !(s.voids[j] >> SUITOF(c) & 1)); };
    int seats = need[4] > 0 ? 5 : 4;
    bool ok = true;
    for (int a = 0; a <= seats && ok; a++)
      for (int i = 0; i < n; i++) {
        int c = cs[i], na = 0, tot = 0;
        for (int j = 0; j < seats; j++)
          if (may(j, c)) {
            na++;
            tot += left[j];
          }
        if (na != a) continue;
        if (tot <= 0) {
          ok = false;
          break;
        }
        int r = R.below(tot);
        for (int j = 0; j < seats; j++)
          if (may(j, c)) {
            r -= left[j];
            if (r < 0) {
              h[j] |= BIT(c);
              left[j]--;
              break;
            }
          }
      }
    if (ok) {
      for (int i = 0; i < 4; i++) out[i] = h[i];
      out[me] = s.hand[me];
      return;
    }
  }
  // Nothing fits (never seen without forgetting): any deal that fills the hands.
  int j = 0;
  for (int i = 0; i < 4; i++) out[i] = base[i];
  out[me] = s.hand[me];
  for (int i = 0; i < 4; i++)
    for (int r = need[i]; r > 0; r--) out[i] |= BIT(cs[j++]);
}
