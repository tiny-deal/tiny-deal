// SPDX-License-Identifier: AGPL-3.0-or-later
#pragma once
#include "core.h"
// exact max-n on an open deal, the seat to play minimising its own points; ties broken against nobody (first found)
struct Solver {
  struct E {
    u64 k1, k2;
    int8_t v[4];
    u8 ok;
  };
  E* tab;
  int mask;
  long nodes, budget;
  static u64 mix(u64 a) {
    a ^= a >> 31;
    a *= 0x7fb5d329728ea185ull;
    a ^= a >> 27;
    a *= 0x81dadef4bc2dd44dull;
    a ^= a >> 33;
    return a;
  }
  void solve(const State& s, int8_t* v) {
    if (++nodes > budget) {
      int o[4];
      finalPts(s, o);
      for (int i = 0; i < 4; i++) v[i] = o[i];
      return;
    }
    if (s.ntr == 13) {
      int o[4];
      finalPts(s, o);
      for (int i = 0; i < 4; i++) v[i] = o[i];
      return;
    }
    E* e = 0;
    u64 k1 = 0, k2 = 0;
    if (s.nin == 0) {
      u64 pen = HEARTS | BIT(QS) | BIT(JD);
      k1 = mix(s.hand[0] + 0x9E37u) + mix(s.hand[1] * 3 + 1) * 5 + mix(s.hand[2] * 7 + 2) * 11 + mix(s.hand[3] * 13 + 3) * 17 + s.turn;
      k2 = mix((s.taken[0] & pen) + 77) + mix((s.taken[1] & pen) * 3 + 5) * 3 + mix((s.taken[2] & pen) * 7 + 9) * 7 +
           mix((s.taken[3] & pen) * 9 + 4) * 13 + s.broken + mix(k1);
      e = &tab[(k1 ^ k2) & mask];
      if (e->ok && e->k1 == k1 && e->k2 == k2) {
        for (int i = 0; i < 4; i++) v[i] = e->v[i];
        return;
      }
    }
    u64 l = legal(s), live = s.hand[0] | s.hand[1] | s.hand[2] | s.hand[3];
    for (int i = 0; i < s.nin; i++) live |= BIT(s.trick[i]);
    int me = s.turn;
    bool f = true;
    int prev = -1;
    for (u64 m = l; m; m &= m - 1) {
      int c = low(m);
      if (prev >= 0 && SUITOF(prev) == SUITOF(c) && c != QS && prev != QS && c != JD && prev != JD) {
        u64 btw = (BIT(c) - 1) & ~((BIT(prev) << 1) - 1);
        if (!(live & btw)) {
          prev = c;
          continue;
        }
      }
      prev = c;
      State t = s;
      play(t, c);
      int8_t w[4];
      solve(t, w);
      if (f || w[me] < v[me]) {
        for (int i = 0; i < 4; i++) v[i] = w[i];
        f = false;
      }
    }
    if (e) {
      e->k1 = k1;
      e->k2 = k2;
      for (int i = 0; i < 4; i++) e->v[i] = v[i];
      e->ok = 1;
    }
  }
};
extern thread_local Solver TS_;
