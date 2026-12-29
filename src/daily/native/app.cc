// SPDX-License-Identifier: AGPL-3.0-or-later
// The daily's solver as WebAssembly (moon.h; daily/solver.ts is its other side). Built by build.sh.
#include "moon.h"
using namespace moon;
#define EXPORT(name) extern "C" __attribute__((export_name(#name)))


// What the caller writes: who holds each card (4: it is gone), the trick's cards in order, and how things stand.
static unsigned char in[52 + 3 + 4];
static unsigned char kept[52];

static Position position() {
  Position p{};
  for (int c = 0; c < 52; c++)
    if (in[c] < 4) p.hand[in[c]] |= 1ull << c;
  const unsigned char* trick = in + 52;
  int n = in[55];
  looked = 0;
  p.leader = in[56], p.broken = in[57], p.first = in[58];
  for (int i = 0; i < n; i++) {
    p.hand[p.turn()] |= 1ull << trick[i];
    p = after(p, trick[i]);
  }
  return p;
}

EXPORT(input) unsigned char* input() { return in; }
EXPORT(output) unsigned char* output() { return kept; }
EXPORT(begin) void begin() { newDeal(); }
EXPORT(forced) int forced() { return wins(position()); }
// Marks, of the cards the seat to play may play, those that leave the moon forced.
EXPORT(keep) void keep() {
  Position p = position();
  u64 m = legal(p, p.turn());
  for (int c = 0; c < 52; c++) {
    kept[c] = 0;
    if (!(m >> c & 1)) continue;
    Position q = after(p, c);
    kept[c] = q.dead() || !wins(q) ? 1 : 2;
  }
}
// How far the last call looked, and how far a call may look.
EXPORT(effort) int effort() { return looked; }
EXPORT(limit) void limit(int n) { most = n; }
// Nothing is remembered from one answer to the next, so the same position gets the same answer whatever came before.
EXPORT(answer) int answer() {
  newDeal();
  return reply(position());
}
