// SPDX-License-Identifier: AGPL-3.0-or-later
// The daily moonshot's solver (docs/daily.md): whether seat 0 can take every heart and the Q♠ whatever the other three
// do, all of them working together and every card in sight; and the reply that makes it hardest. Exact, not a search
// with a horizon: it is fast because the moon is lost the moment anybody else wins a trick with a point in it.
// Freestanding: the page runs it as WebAssembly (app.cc), the script that finds hands natively (lab/daily/find.cc).
#pragma once
typedef unsigned long long u64;
typedef unsigned int u32;

namespace moon {

// A card is suit * 13 + rank, 2 low; the caller numbers them (daily/solver.ts).
enum { SPADES, HEARTS, DIAMONDS, CLUBS };
const u64 SUIT = 0x1fff, HEART = SUIT << 13, QUEEN = 1ull << 10, POINTS = HEART | QUEEN, TWO_CLUBS = 1ull << 39;
inline u64 suitMask(int s) { return SUIT << (13 * s); }
inline int low(u64 x) { return __builtin_ctzll(x); }
inline int high(u64 x) { return 63 - __builtin_clzll(x); }
inline int count(u64 x) { return __builtin_popcountll(x); }

struct Position {
  u64 hand[4];
  u64 table;  // the cards of the trick being played
  int n, leader, best, winner;  // how many of them, who led, the best so far and whose it is
  bool broken, first;  // hearts have been played; this is the first trick
  int turn() const { return (leader + n) & 3; }
  u64 live() const { return hand[0] | hand[1] | hand[2] | hand[3] | table; }
  bool dead() const { return n == 4 && winner != 0 && (table & POINTS); }
};

const int TABLE_BITS = 18;
static u64 known[1 << TABLE_BITS];  // positions at the start of a trick: the whole key, and the answer in the top bit

inline u64 legal(const Position& p, int seat) {
  u64 h = p.hand[seat];
  if (p.n == 0) {
    if (p.first) return h & TWO_CLUBS;
    u64 other = h & ~HEART;
    return !p.broken && other ? other : h;
  }
  u64 follow = h & suitMask(p.best / 13);
  if (follow) return follow;
  u64 safe = h & ~POINTS;
  return p.first && safe ? safe : h;
}

// One card, the highest, of each run nothing in play lies between: the rest come to the same thing. The queen is alone.
inline u64 distinct(u64 cards, u64 live) {
  u64 out = 0;
  for (int s = 0; s < 4; s++) {
    bool run = false;
    for (u64 l = live & suitMask(s); l;) {
      u64 b = 1ull << high(l);
      l ^= b;
      bool mine = cards & b;
      if (mine && (!run || b == QUEEN)) out |= b;
      run = mine && b != QUEEN;
    }
  }
  return out;
}

// `p` with `card` played, the trick gathered if that ends it (unless it ends the moon: `dead`).
inline Position after(const Position& p, int card) {
  Position q = p;
  int seat = p.turn();
  u64 b = 1ull << card;
  q.hand[seat] &= ~b;
  if (p.n == 0 || (card / 13 == p.best / 13 && card > p.best)) q.best = card, q.winner = seat;
  q.table |= b;
  q.n++;
  if (b & HEART) q.broken = true;
  if (q.n == 4 && !q.dead()) q.leader = q.winner, q.n = 0, q.table = 0, q.first = false;
  return q;
}

// On lead, every card of mine wins from here: in each suit I am above everyone, or can draw the last of theirs first.
inline bool claim(const Position& p) {
  if (p.first) return false;
  u64 theirs = p.hand[1] | p.hand[2] | p.hand[3];
  for (int s = 0; s < 4; s++) {
    u64 a = p.hand[0] & suitMask(s), o = theirs & suitMask(s);
    if (!a || !o || low(a) > high(o)) continue;
    int top = 0, longest = 0;
    for (u64 x = a; x && high(x) > high(o); x ^= 1ull << high(x)) top++;
    for (int d = 1; d < 4; d++) longest = count(p.hand[d] & suitMask(s)) > longest ? count(p.hand[d] & suitMask(s)) : longest;
    if (top < longest) return false;
  }
  return true;
}

// Positions looked at since a caller last set it to 0. Past `most`, a search gives up and calls the moon lost. The
// script that finds hands passes over every deal that takes long, so on the page this is only a backstop.
static u32 looked, most = 2000000;

bool wins(const Position& p);

inline bool play(const Position& p) {
  int seat = p.turn();
  bool mineToCome = ((4 - p.leader) & 3) >= p.n;
  // A point lies on somebody else's trick, and I can't take it back.
  if (p.n && (p.table & POINTS) && p.winner != 0) {
    u64 f = p.hand[0] & suitMask(p.best / 13);
    if (!mineToCome || !f || high(f) < p.best) return false;
  }
  u64 m = distinct(legal(p, seat), p.live());
  u64 over = 0;
  if (p.n)
    for (u64 x = m & suitMask(p.best / 13); x; x &= x - 1)
      if (low(x) > p.best) over |= 1ull << low(x);
  const bool me = seat == 0;
  // Likeliest first: what decides the trick, then what a side wants gone.
  u64 order[4];
  if (p.n == 0) order[0] = 0, order[1] = me ? 0 : m & HEART;
  else order[0] = p.winner == 0 || me ? over : 0, order[1] = !me && p.winner != 0 ? m & POINTS & ~suitMask(p.best / 13) : 0;
  order[2] = m & ~POINTS, order[3] = m;
  for (int i = 0; i < 4; i++) {
    u64 x = order[i] & m;
    m &= ~x;
    while (x) {
      int c = p.n == 0 ? high(x) : low(x);
      x ^= 1ull << c;
      Position q = after(p, c);
      if ((!q.dead() && wins(q)) == me) return me;
    }
  }
  return !me;
}

// Whether the moon is mine from here, whatever they do.
bool wins(const Position& p) {
  if (p.dead()) return false;
  if (p.n) return play(p);
  u64 all = p.live();
  if (!(all & POINTS)) return true;
  if (p.leader == 0 && claim(p)) return true;
  const u64 key = (all | (u64)p.leader << 52 | (u64)p.broken << 54 | (u64)p.first << 55) + 1;
  u64& slot = known[(key * 0x9E3779B97F4A7C15ull) >> (64 - TABLE_BITS)];
  if ((slot & ~(1ull << 63)) == key) return slot >> 63;
  if (++looked > most) return false;
  bool won = play(p);
  if (looked > most) return false;
  slot = key | (u64)won << 63;
  return won;
}

// The table holds one deal's positions: the key is the cards left, not who holds them.
inline void newDeal() {
  for (int i = 0; i < 1 << TABLE_BITS; i++) known[i] = 0;
}

// How likely somebody choosing blindly among cards that differ keeps the moon for `tricks` more tricks, the others
// always answering so as to make it least likely. Past the horizon it is taken as kept.
static int steps;  // looked at by `chance`, for this reply: the same on every machine, whatever `known` holds
const int MOST_STEPS = 20000;
inline double chance(const Position& p, int tricks) {
  if (p.dead() || ++steps > MOST_STEPS) return 0;
  if (p.n == 0 && (tricks <= 0 || !(p.live() & POINTS) || (p.leader == 0 && claim(p)))) return 1;
  int seat = p.turn();
  u64 m = distinct(legal(p, seat), p.live());
  double sum = 0, least = 1;
  for (u64 x = m; x; x &= x - 1) {
    Position q = after(p, low(x));
    double v = seat == 0 && !wins(q) ? 0 : chance(q, q.n == 0 ? tricks - 1 : tricks);
    sum += v;
    if (v < least) least = v;
    if (seat != 0 && least == 0) break;
  }
  return seat == 0 ? sum / count(m) : least;
}

// The stoutest defence: a card that ends the moon for certain, if there is one, a point taken now before one later;
// else the card after which it is hardest to keep, as far ahead as MOST_STEPS allows.
inline int reply(const Position& p) {
  u64 m = distinct(legal(p, p.turn()), p.live());
  int best = low(m);
  if (m & (m - 1)) {
    int ends = -1;
    for (u64 x = m; x; x &= x - 1) {
      Position q = after(p, low(x));
      if (q.dead()) return low(x);
      if (ends < 0 && !wins(q)) ends = low(x);
    }
    if (ends >= 0) best = ends;
    steps = 0;
    for (int tricks = 1; ends < 0 && tricks <= 13; tricks++) {
      double least = 2;
      int hardest = best;
      for (u64 x = m; x; x &= x - 1) {
        Position q = after(p, low(x));
        double v = chance(q, q.n == 0 ? tricks - 1 : tricks);
        if (v < least) least = v, hardest = low(x);
      }
      if (steps > MOST_STEPS) break;
      best = hardest;
    }
  }
  // Of cards that come to the same, the lowest: a high card played for nothing would only puzzle.
  u64 mine = p.hand[p.turn()], live = p.live();
  if (best != 10)
    for (int c = best - 1; c >= 0 && c / 13 == best / 13; c--) {
      if (!(live >> c & 1)) continue;
      if (!(mine >> c & 1) || c == 10) break;
      best = c;
    }
  return best;
}

}  // namespace moon
