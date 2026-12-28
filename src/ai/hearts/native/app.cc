// SPDX-License-Identifier: AGPL-3.0-or-later
// The app's door to the engine (engine.ts): a position goes in as bytes, each choice's expected points come out.
#define thread_local
extern "C" {
void *memset(void *d, int c, unsigned long n) {
  unsigned char *p = (unsigned char *)d;
  while (n--) *p++ = c;
  return d;
}
void *memcpy(void *d, const void *s, unsigned long n) {
  unsigned char *p = (unsigned char *)d;
  const unsigned char *q = (const unsigned char *)s;
  while (n--) *p++ = *q++;
  return d;
}
float expf(float x) {
  if (x < -80) return 0;
  int k = (int)(x * 1.44269504f + (x < 0 ? -.5f : .5f));
  float r = x - k * 0.69314718f;
  union {
    int i;
    float f;
  } u;
  u.i = (k + 127) << 23;
  return u.f * (1 + r * (1 + r * (.5f + r * (.16666667f + r * (.04166667f + r * .00833333f)))));
}
float logf(float x) {
  union {
    float f;
    int i;
  } u;
  u.f = x;
  int e = (u.i >> 23) - 127;
  u.i = (u.i & 0x7fffff) | 0x3f800000;
  float m = u.f;
  if (m > 1.41421356f) {
    m *= .5f;
    e++;
  }
  float t = (m - 1) / (m + 1), t2 = t * t;
  return 2 * t * (1 + t2 * (.3333333f + t2 * (.2f + t2 * .1428571f))) + e * 0.69314718f;
}
}
#include "core.h"
#include "endgame.h"
#include "passing.h"
#include "rollout.h"
#define DOOR(name) extern "C" __attribute__((export_name(#name)))

Solver TS_;
static Solver::E table[1 << 15];
static Net N;
static float W[1200000] __attribute__((aligned(16)));
static State s;
static Rng R;
static int me, k, cards[13];
static float total[13];
static int judged;
// A position: see position() in engine.ts, which writes it in this order.
static struct {
  u8 seat, pass, dir, jack, to, leader, nin, trick[4], ntr, broken, where[52], taker[52], sent[52], recv[52], voids[4];
  int8_t pad[3];
  int score[4];
  unsigned seed;
} in;

DOOR(position) void *position() { return &in; }
DOOR(totals) float *totals() { return total; }
DOOR(choices) int *choices() { return cards; }
DOOR(weights) float *weights(int inputs, int h1, int h2) {
  initTables();
  TS_.tab = table;
  TS_.mask = (1 << 15) - 1;
  TS_.budget = 300000;
  if (((long)inputs * h1 + h1 + (long)h1 * h2 + h2 + 52l * h2 + 52) > 1200000) return 0;
  float *p = W;
  N.in = inputs;
  N.h1 = h1;
  N.h2 = h2;
  N.w0 = p;
  p += inputs * h1;
  N.b0 = p;
  p += h1;
  N.w1 = p;
  p += h1 * h2;
  N.b1 = p;
  p += h2;
  N.w2 = p;
  p += 52 * h2;
  N.b2 = p;
  return W;
}
/** Read the position; how many choices there are (passing: the thirteen cards; playing: the legal ones). */
DOOR(begin) int begin() {
  memset(&s, 0, sizeof s);
  R.s = in.seed * 0x9E3779B97F4A7C15ull + 1;
  R.next();
  me = in.seat;
  s.dir = in.dir;
  s.jack = in.jack;
  s.to = in.to;
  s.leader = in.leader;
  s.nin = in.nin;
  s.ntr = in.ntr;
  s.broken = in.broken;
  s.turn = (in.leader + in.nin) & 3;
  for (int i = 0; i < 4; i++) {
    s.trick[i] = in.trick[i];
    s.voids[i] = in.voids[i];
    s.score[i] = in.score[i];
  }
  for (int c = 0; c < 52; c++) {
    if (in.where[c] == 4) s.hand[me] |= BIT(c);
    else if (in.where[c] < 4) s.played[in.where[c]] |= BIT(c);
    if (in.taker[c] < 4) {
      s.taken[in.taker[c]] |= BIT(c);
      s.pts[in.taker[c]] += cardPts(c, s.jack);
    }
    if (in.sent[c]) s.sent[me] |= BIT(c);
    if (in.recv[c]) s.recv[me] |= BIT(c);
  }
  k = judged = 0;
  for (u64 m = in.pass ? s.hand[me] : legal(s); m; m &= m - 1) {
    total[k] = 0;
    cards[k++] = low(m);
  }
  return k;
}
/** The network's three, `noise` jittering its picks: the cards as bits 0–5, 6–11, 12–17. */
DOOR(pass) int pass(float noise) {
  u64 p = netPass(N, s, me, noise > 0 ? &R : 0, noise);
  int out = 0;
  for (int i = 0; i < 3; i++, p &= p - 1) out |= low(p) << (6 * i);
  return out;
}
/** Imagine `n` more deals and add each choice's points to `totals`; how many deals so far. In the last `exactTricks` each is played out
 * exactly. */
DOOR(imagine) int imagine(int n, int exactTricks) {
  bool exact = 13 - s.ntr <= exactTricks;
  // What nobody loses track of (brain.ts): if it is unseen, somebody holds it.
  u64 sure = BIT(QS) | (0xFull << JD);
  for (int i = 0; i < 4; i++)
    if (pop(s.taken[i] & HEARTS) >= 5) sure |= HEARTS;
  for (; n > 0; n--, judged++) {
    State b = s;
    sampleWorld(s, me, R, b.hand, sure);
    Acc A;
    if (exact) TS_.nodes = 0;
    else accInit(N, b, A);
    for (int i = 0; i < k; i++) {
      if (!exact) {
        total[i] += rolloutA(N, b, A, cards[i], me);
        continue;
      }
      State t = b;
      int8_t v[4];
      play(t, cards[i]);
      TS_.solve(t, v);
      total[i] += v[me];
    }
  }
  return judged;
}
