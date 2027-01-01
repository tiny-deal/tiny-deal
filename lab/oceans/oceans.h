// SPDX-License-Identifier: AGPL-3.0-or-later
// Ocean's Eleven for the lab: the rules, the networks' inputs and the look ahead, as the app has them but some
// hundreds of times faster, so that a player can learn from hundreds of thousands of its own games in half an hour.
//
// It is the same game three times over, and `npx tsx lab/oceans/check.mts` holds them together:
//   poker and the rules    src/engine/poker.ts, src/engine/oceans.ts
//   the inputs, the look   src/ai/oceans/brain.ts
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

// A card is rank * 4 + suit, ranks 2 to 14 (ace).
typedef uint8_t Card;
inline int rankOf(Card c) { return c >> 2; }
inline int suitOf(Card c) { return c & 3; }
inline int bits(uint32_t x) { return __builtin_popcount(x); }

/** Twos wild, or (the house rule) nothing. One game at a time, so one switch. */
static bool twosWild = true;
inline bool isWild(Card c) { return twosWild && rankOf(c) == 2; }

/** SplitMix64. */
struct Rng {
  uint64_t s;
  explicit Rng(uint64_t seed = 1) : s(seed * 0x9E3779B97F4A7C15ull + 0x1234567) {}
  uint64_t next() {
    s += 0x9E3779B97F4A7C15ull;
    uint64_t z = s;
    z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ull;
    z = (z ^ (z >> 27)) * 0x94D049BB133111EBull;
    return z ^ (z >> 31);
  }
  int below(int n) { return (int)(((next() >> 32) * (uint64_t)n) >> 32); }
  float unit() { return (next() >> 40) * (1.0f / 16777216.0f); }
  float bell() {
    float u = 0;
    for (int i = 0; i < 12; i++) u += unit();
    return u - 6;
  }
};

// ---------------------------------------------------------------------------
// Poker (src/engine/poker.ts)
// ---------------------------------------------------------------------------

struct Row {
  Card c[52];
  int n = 0;
  uint16_t suited[4] = {0};  // the natural ranks held in each suit, a bit each
  uint8_t count[15] = {0};   // natural cards of each rank
  int wilds = 0;
  void add(Card x) {
    c[n++] = x;
    if (isWild(x)) {
      wilds++;
      return;
    }
    suited[suitOf(x)] |= 1u << rankOf(x);
    count[rankOf(x)]++;
  }
  int longestSuit() const { return std::max({bits(suited[0]), bits(suited[1]), bits(suited[2]), bits(suited[3])}); }
};

/** A hand's worth: its category, then its five ranks, four bits each. */
inline uint32_t worth(int category, int a, int b = 0, int c = 0, int d = 0, int e = 0) {
  return (uint32_t)category << 20 | a << 16 | b << 12 | c << 8 | d << 4 | e;
}
inline int categoryOf(uint32_t v) { return v >> 20; }

/** An ace is low too. */
inline uint16_t aceLow(uint16_t ranks) { return ranks | ((ranks >> 14) & 1) << 1; }
inline uint16_t straightTo(int top) { return 0x1f << (top - 4); }

/** The best five's worth (0 for an empty row) and, if asked, which of the row's cards it takes, a bit each. */
static uint32_t bestFive(const Row& R, uint64_t* used = nullptr) {
  if (R.n == 0) return 0;
  const int w = R.wilds, low = twosWild ? 3 : 2;
  uint64_t u = 0;
  // Taking cards costs time, and only a tie ever asks.
  auto takeRank = [&](int r, int k) {
    if (used)
      for (int i = 0; i < R.n && k > 0; i++)
        if (!isWild(R.c[i]) && rankOf(R.c[i]) == r) u |= 1ull << i, k--;
  };
  auto takeWild = [&](int k) {
    if (used)
      for (int i = 0; i < R.n && k > 0; i++)
        if (isWild(R.c[i])) u |= 1ull << i, k--;
  };
  auto takeCard = [&](int r, int s) {
    if (used)
      for (int i = 0; i < R.n; i++)
        if (!isWild(R.c[i]) && R.c[i] == (r << 2 | s)) u |= 1ull << i;
  };
  auto done = [&](uint32_t v) {
    if (used) *used = u;
    return v;
  };
  int kick[5];
  auto kickers = [&](int a, int b, int k) {
    int m = 0;
    for (int r = 14; r >= low && m < k; r--)
      if (r != a && r != b && R.count[r]) kick[m++] = r, takeRank(r, 1);
    for (; m < 5; m++) kick[m] = 0;
  };

  const int suited = R.longestSuit();
  int most = 0;
  for (int r = low; r <= 14; r++) most = std::max(most, (int)R.count[r]);

  if (suited + w >= 5)
    for (int top = 14; top >= 5; top--) {
      int missing = 99, suit = -1;
      for (int s = 0; s < 4; s++) {
        const int m = 5 - bits(aceLow(R.suited[s]) & straightTo(top));
        if (m <= w && m < missing) missing = m, suit = s;
      }
      if (suit < 0) continue;
      for (int r = top - 4; r <= top; r++) takeCard(r == 1 ? 14 : r, suit);
      takeWild(missing);
      return done(worth(8, top, top - 1, top - 2, top - 3, top - 4));
    }

  if (most + w >= 4)
    for (int r = 14; r >= low; r--) {
      const int need = std::max(0, 4 - R.count[r]);
      if (need > w) continue;
      int natural = 0;
      for (int q = 14; q >= low && !natural; q--)
        if (q != r && R.count[q]) natural = q;
      const int asWild = r == 14 ? 13 : 14;
      const bool spare = w > need && natural < asWild;
      takeRank(r, 4);
      takeWild(need + spare);
      if (!spare && natural) takeRank(natural, 1);
      return done(worth(7, r, r, r, r, spare ? asWild : natural));
    }

  if (R.n >= 5 && most + w >= 3)
    for (int t = 14; t >= low; t--) {
      const int needT = std::max(0, 3 - R.count[t]);
      if (needT > w) continue;
      for (int p = 14; p >= low; p--) {
        const int needP = std::max(0, 2 - R.count[p]);
        if (p == t || needT + needP > w) continue;
        takeRank(t, 3);
        takeRank(p, 2);
        takeWild(needT + needP);
        return done(worth(6, t, t, t, p, p));
      }
    }

  if (suited + w >= 5) {
    uint32_t best = 0;
    int bestSpent = 99;
    uint64_t bestUsed = 0;
    for (int s = 0; s < 4; s++) {
      if (bits(R.suited[s]) + w < 5) continue;
      int ranks[5], k = 0, spent = 0;
      u = 0;
      for (int r = 14; r >= 2 && k < 5; r--) {
        if (R.suited[s] >> r & 1) ranks[k++] = r, takeCard(r, s);
        else if (spent < w) ranks[k++] = r, spent++;
      }
      if (k < 5) continue;
      takeWild(spent);
      const uint32_t v = worth(5, ranks[0], ranks[1], ranks[2], ranks[3], ranks[4]);
      if (v > best || (v == best && spent < bestSpent)) best = v, bestSpent = spent, bestUsed = u;
    }
    u = bestUsed;
    if (best) return done(best);
  }

  if (R.n >= 5) {
    const uint16_t ranks = aceLow(R.suited[0] | R.suited[1] | R.suited[2] | R.suited[3]);
    for (int top = 14; top >= 5; top--) {
      const int missing = 5 - bits(ranks & straightTo(top));
      if (missing > w) continue;
      for (int r = top - 4; r <= top; r++) takeRank(r == 1 ? 14 : r, 1);
      takeWild(missing);
      return done(worth(4, top, top - 1, top - 2, top - 3, top - 4));
    }
  }

  if (most + w >= 3)
    for (int t = 14; t >= low; t--) {
      const int need = std::max(0, 3 - R.count[t]);
      if (need > w) continue;
      kickers(t, 0, 2);
      takeRank(t, 3);
      takeWild(need);
      return done(worth(3, t, t, t, kick[0], kick[1]));
    }

  if (most + w >= 2) {
    for (int h = 14; h >= low; h--) {
      const int needH = std::max(0, 2 - R.count[h]);
      if (needH > w) continue;
      for (int l = h - 1; l >= low; l--) {
        const int needL = std::max(0, 2 - R.count[l]);
        if (needH + needL > w) continue;
        kickers(h, l, 1);
        takeRank(h, 2);
        takeRank(l, 2);
        takeWild(needH + needL);
        return done(worth(2, h, h, l, l, kick[0]));
      }
    }
    for (int p = 14; p >= low; p--) {
      const int need = std::max(0, 2 - R.count[p]);
      if (need > w) continue;
      kickers(p, 0, 3);
      takeRank(p, 2);
      takeWild(need);
      return done(worth(1, p, p, kick[0], kick[1], kick[2]));
    }
  }

  kickers(0, 0, 5);
  if (!kick[0]) {
    takeWild(1);
    return done(worth(0, 14));
  }
  return done(worth(0, kick[0], kick[1], kick[2], kick[3], kick[4]));
}

/** Above 0 when `a` is ahead, below when behind: first fives, then what is left of each row, and so on. */
static int compareRows(Row a, Row b) {
  auto without = [](const Row& r, uint64_t used) {
    Row rest;
    for (int i = 0; i < r.n; i++)
      if (!(used >> i & 1)) rest.add(r.c[i]);
    return rest;
  };
  for (;;) {
    if (!a.n || !b.n) return (a.n ? 1 : 0) - (b.n ? 1 : 0);
    uint64_t ua, ub;
    const uint32_t va = bestFive(a, &ua), vb = bestFive(b, &ub);
    if (va != vb) return va > vb ? 1 : -1;
    a = without(a, ua);
    b = without(b, ub);
  }
}

// ---------------------------------------------------------------------------
// The game (src/engine/oceans.ts)
// ---------------------------------------------------------------------------

/** What is left in a deck, in no order: a card turned up is any of them, as likely as another. */
struct Deck {
  Card c[52];
  int n = 0;
  uint8_t ranks[15] = {0}, suits[4] = {0};
  void add(Card x) {
    c[n++] = x;
    ranks[rankOf(x)]++;
    suits[suitOf(x)]++;
  }
  Card take(int i) {
    const Card x = c[i];
    c[i] = c[--n];
    ranks[rankOf(x)]--;
    suits[suitOf(x)]--;
    return x;
  }
};

enum Phase { HAND_OVER, FLIP, PLAY, OVER };
const int HANDS_TO_WIN = 6;

struct State {
  Deck deck[2];
  Row row[2];
  uint32_t value[2];  // each row's first five
  int score[2] = {0, 0};
  Phase phase = HAND_OVER;
  int turn = 0;
  int winner = -1;  // -1 while it goes on, and for a draw

  void endHand(int won) {
    row[0] = row[1] = Row();
    if (won >= 0 && ++score[won] >= HANDS_TO_WIN) {
      phase = OVER;
      winner = won;
      return;
    }
    if (deck[0].n && deck[1].n) {
      phase = HAND_OVER;
      return;
    }
    // A deck is out: the other wins a hand with each card it has left, until the game is won.
    for (int p = 0; p < 2; p++) score[p] += std::min(deck[p].n, HANDS_TO_WIN - score[p]);
    phase = OVER;
    winner = score[0] > score[1] ? 0 : score[1] > score[0] ? 1 : -1;
  }
  void settle() {
    const int ahead = value[0] != value[1] ? (value[0] > value[1] ? 1 : -1) : compareRows(row[0], row[1]);
    if (ahead == 0) {
      if (deck[0].n && deck[1].n) phase = FLIP;
      else endHand(deck[0].n ? 0 : deck[1].n ? 1 : -1);
      return;
    }
    const int behind = ahead < 0 ? 0 : 1;
    if (!deck[behind].n) return endHand(1 - behind);
    phase = PLAY;
    turn = behind;
  }
  void give(int seat, Card x) {
    row[seat].add(x);
    value[seat] = bestFive(row[seat]);
  }
  /** Both turn up a card: these two of their decks. */
  void flip(int i, int j) {
    if (phase == HAND_OVER) row[0] = row[1] = Row();
    give(0, deck[0].take(i));
    give(1, deck[1].take(j));
    settle();
  }
  void flip(Rng& g) {
    const int i = g.below(deck[0].n);
    flip(i, g.below(deck[1].n));
  }
  void draw(int i) {
    give(turn, deck[turn].take(i));
    settle();
  }
  void fold() { endHand(1 - turn); }
  bool mayFold() const { return phase == PLAY && score[1 - turn] < HANDS_TO_WIN - 1; }
};

static State newGame() {
  State s;
  for (int p = 0; p < 2; p++)
    for (Card c = 8; c < 60; c++) s.deck[p].add(c);
  return s;
}

/** Seat 0's chance with both seats perfect, by playing every order of both decks: for the last few cards only. */
static double exact(const State& s);
static double exactDraw(const State& s) {
  double v = 0;
  for (int i = 0; i < s.deck[s.turn].n; i++) {
    State q = s;
    q.draw(i);
    v += exact(q);
  }
  return v / s.deck[s.turn].n;
}
static double exact(const State& s) {
  if (s.phase == OVER) return s.winner < 0 ? 0.5 : s.winner == 0;
  if (s.phase != PLAY) {
    double v = 0;
    for (int i = 0; i < s.deck[0].n; i++)
      for (int j = 0; j < s.deck[1].n; j++) {
        State q = s;
        q.flip(i, j);
        v += exact(q);
      }
    return v / (s.deck[0].n * s.deck[1].n);
  }
  const double draw = exactDraw(s);
  if (!s.mayFold()) return draw;
  State q = s;
  q.fold();
  const double fold = exact(q);
  return s.turn == 0 ? std::max(draw, fold) : std::min(draw, fold);
}

// ---------------------------------------------------------------------------
// What the networks see (src/ai/oceans/brain.ts has the words)
// ---------------------------------------------------------------------------

const int LENGTHS[12] = {0, 1, 2, 3, 5, 7, 10, 14, 19, 25, 32, 40};
const int HANDS_INPUTS = 64, ROW_INPUTS = 39, ROWS_INPUTS = HANDS_INPUTS + 2 + 2 * ROW_INPUTS;

static void writeDecks(const State& s, int me, float* x) {
  const int seat[2] = {me, 1 - me};
  for (int i = 0; i < 2; i++) {
    const Deck& d = s.deck[seat[i]];
    x[6 * i + std::min(s.score[seat[i]], HANDS_TO_WIN - 1)] = 1;
    x[12 + i] = d.n / 52.f;
    for (int k = 0; k < 12; k++) x[14 + 12 * i + k] = d.n > LENGTHS[k];
    for (int r = 2; r <= 14; r++) x[38 + 13 * i + r - 2] = d.ranks[r] * 0.25f;
  }
}

static void writeRow(const Row& R, uint32_t value, const Deck& d, float* x) {
  x[categoryOf(value)] = 1;
  for (int i = 0; i < 4; i++) x[9 + i] = (value >> (16 - 4 * i) & 15) / 14.f;
  x[13] = R.n / 10.f;
  const int past[5] = {1, 2, 3, 4, 6};
  for (int i = 0; i < 5; i++) x[14 + i] = R.n > past[i];
  int suit = 0;
  for (int s = 1; s < 4; s++) {
    const int a = bits(R.suited[s]), b = bits(R.suited[suit]);
    if (a > b || (a == b && d.suits[s] > d.suits[suit])) suit = s;
  }
  const uint16_t ranks = aceLow(R.suited[0] | R.suited[1] | R.suited[2] | R.suited[3]);
  int run = 0;
  for (int top = 14; top >= 5; top--) run = std::max(run, bits(ranks & straightTo(top)));
  const int near = bits(R.suited[suit]) + R.wilds;
  int pairs = twosWild ? d.ranks[2] : 0;
  for (int r = 2; r <= 14; r++) {
    if (R.count[r]) pairs += d.ranks[r];
    x[26 + r - 2] = R.count[r] * 0.5f;
  }
  x[19] = R.wilds * 0.5f;
  x[20] = near >= 3;
  x[21] = near >= 4;
  x[22] = run + R.wilds >= 3;
  x[23] = run + R.wilds >= 4;
  x[24] = d.n ? pairs / (float)d.n : 0;
  x[25] = d.n ? d.suits[suit] / (float)d.n : 0;
}

/** The chance the next card puts the seat that is behind ahead, by first fives; level counts as half. */
static float catchUp(const State& s) {
  const Deck& d = s.deck[s.turn];
  const Row& R = s.row[s.turn];
  const uint32_t target = s.value[1 - s.turn];
  auto gain = [&](Card c) {
    Row q = R;
    q.add(c);
    const uint32_t v = bestFive(q);
    return v > target ? 1.f : v == target ? 0.5f : 0.f;
  };
  float sum = 0;
  if (R.longestSuit() + R.wilds >= 4) {
    for (int i = 0; i < d.n; i++) sum += gain(d.c[i]);
  } else {
    for (int r = 2; r <= 14; r++)
      if (d.ranks[r]) sum += d.ranks[r] * gain(r << 2);
  }
  return d.n ? sum / d.n : 0;
}

/** Seat `me`'s view of `s` into `x` (ROWS_INPUTS long; between hands only the first HANDS_INPUTS matter). */
static void see(const State& s, int me, float* x) {
  memset(x, 0, sizeof(float) * ROWS_INPUTS);
  writeDecks(s, me, x);
  if (s.phase == HAND_OVER) return;
  x[64] = s.phase == FLIP;
  x[65] = s.phase == PLAY ? catchUp(s) : 0;
  writeRow(s.row[me], s.value[me], s.deck[me], x + 66);
  writeRow(s.row[1 - me], s.value[1 - me], s.deck[1 - me], x + 66 + ROW_INPUTS);
}

// ---------------------------------------------------------------------------
// The networks
// ---------------------------------------------------------------------------

/** Two hidden layers, ReLU; weights flat, in the order brain.ts reads them: w1 by input, b1, w2 by h1, b2, w3, b3. */
struct Net {
  int in, h1, h2;
  int b1, w2, b2, w3, b3, size;  // where each part starts
  std::vector<float> w;
  Net(int in, int h1, int h2) : in(in), h1(h1), h2(h2) {
    b1 = in * h1;
    w2 = b1 + h1;
    b2 = w2 + h1 * h2;
    w3 = b2 + h2;
    b3 = w3 + h2;
    size = b3 + 1;
    w.assign(size, 0);
  }
  void randomise(Rng& g) {
    for (int i = 0; i < b1; i++) w[i] = g.bell() * sqrtf(2.f / 40);
    for (int i = w2; i < b2; i++) w[i] = g.bell() * sqrtf(2.f / h1);
    for (int i = w3; i < b3; i++) w[i] = g.bell() * 0.05f;
  }
  float forward(const float* x, float* a, float* b) const {
    const float* W = w.data();
    memcpy(a, W + b1, h1 * sizeof(float));
    for (int i = 0; i < in; i++)
      if (x[i] != 0)
        for (int j = 0; j < h1; j++) a[j] += x[i] * W[i * h1 + j];
    memcpy(b, W + b2, h2 * sizeof(float));
    for (int i = 0; i < h1; i++) {
      if (a[i] <= 0) {
        a[i] = 0;
        continue;
      }
      for (int j = 0; j < h2; j++) b[j] += a[i] * W[w2 + i * h2 + j];
    }
    float out = W[b3];
    for (int j = 0; j < h2; j++) {
      if (b[j] < 0) b[j] = 0;
      out += b[j] * W[w3 + j];
    }
    return out;
  }
  float operator()(const float* x) const {
    float a[256], b[256];
    return forward(x, a, b);
  }
  /** Adds to `g` how each weight should move for the answer at `x` to come nearer `target` (cross-entropy). */
  void learn(const float* x, float target, float* g) const {
    float a[256], b[256], da[256], db[256];
    const float* W = w.data();
    const float e = 1 / (1 + expf(-forward(x, a, b))) - target;
    g[b3] += e;
    for (int j = 0; j < h2; j++) {
      g[w3 + j] += e * b[j];
      db[j] = b[j] > 0 ? e * W[w3 + j] : 0;
      g[b2 + j] += db[j];
    }
    for (int i = 0; i < h1; i++) {
      da[i] = 0;
      if (a[i] <= 0) continue;
      float s = 0;
      for (int j = 0; j < h2; j++) {
        s += W[w2 + i * h2 + j] * db[j];
        g[w2 + i * h2 + j] += a[i] * db[j];
      }
      da[i] = s;
      g[b1 + i] += s;
    }
    for (int i = 0; i < in; i++)
      if (x[i] != 0)
        for (int j = 0; j < h1; j++) g[i * h1 + j] += x[i] * da[j];
  }
};

struct Brain {
  Net hands, rows;
  Brain(int a = 96, int b = 32, int c = 128, int d = 64) : hands(HANDS_INPUTS, a, b), rows(ROWS_INPUTS, c, d) {}

  void save(const char* path) const {
    FILE* f = fopen(path, "wb");
    const int sizes[6] = {hands.in, hands.h1, hands.h2, rows.in, rows.h1, rows.h2};
    fwrite(sizes, sizeof(int), 6, f);
    fwrite(hands.w.data(), sizeof(float), hands.size, f);
    fwrite(rows.w.data(), sizeof(float), rows.size, f);
    fclose(f);
  }
  static Brain load(const char* path) {
    FILE* f = fopen(path, "rb");
    int k[6];
    if (!f || fread(k, sizeof(int), 6, f) != 6) perror(path), exit(1);
    Brain b(k[1], k[2], k[4], k[5]);
    if (fread(b.hands.w.data(), sizeof(float), b.hands.size, f) != (size_t)b.hands.size ||
        fread(b.rows.w.data(), sizeof(float), b.rows.size, f) != (size_t)b.rows.size)
      perror(path), exit(1);
    fclose(f);
    return b;
  }

  /** Seat 0's chance of winning the game. */
  float chance(const State& s) const {
    if (s.phase == OVER) return s.winner < 0 ? 0.5f : s.winner == 0;
    float x[ROWS_INPUTS];
    if (s.phase == PLAY) {
      see(s, s.turn, x);
      const float p = 1 / (1 + expf(-rows(x)));
      return s.turn == 0 ? p : 1 - p;
    }
    const Net& net = s.phase == HAND_OVER ? hands : rows;
    see(s, 0, x);
    const float a = net(x);
    see(s, 1, x);
    return 1 / (1 + expf((net(x) - a) / 2));
  }
  float chance(const State& s, int me) const { return me == 0 ? chance(s) : 1 - chance(s); }
};

/** The two choices of the seat that is behind, as its chance of the game; `fold` is -1 where it may not. */
struct Look {
  float draw, fold;
  bool draws() const { return draw >= fold; }
  float best() const { return std::max(draw, fold); }
};

/**
 * Every card that could come. With `quick`, for training, one card of each rank answers for the rest while the row is
 * three or more short of a flush; the app weighs them all.
 */
static Look look(const Brain& b, const State& s, bool quick = false) {
  Look l{0, -1};
  const int me = s.turn;
  const Deck& d = s.deck[me];
  if (s.mayFold()) {
    State q = s;
    q.fold();
    l.fold = b.chance(q, me);
  }
  auto after = [&](int i) {
    State q = s;
    q.draw(i);
    return b.chance(q, me);
  };
  if (quick && s.row[me].longestSuit() + s.row[me].wilds < 3) {
    int at[15];
    for (int i = 0; i < d.n; i++) at[rankOf(d.c[i])] = i;
    for (int r = 2; r <= 14; r++)
      if (d.ranks[r]) l.draw += d.ranks[r] * after(at[r]);
  } else {
    for (int i = 0; i < d.n; i++) l.draw += after(i);
  }
  l.draw /= d.n;
  return l;
}

/** The rule of thumb (src/ai/oceans/heuristic.ts): does it draw? */
static bool ruleDraws(const State& s) {
  const int me = s.turn, needMe = HANDS_TO_WIN - s.score[me], needThem = HANDS_TO_WIN - s.score[1 - me];
  const int spent = s.row[me].n, left = s.deck[me].n;
  float allowance = (left + spent) / (float)std::max(1, needMe + needThem - 1) * 1.05f;
  if (needMe == 1) allowance *= 2;
  if (spent >= allowance) return false;
  const int gap = categoryOf(s.value[1 - me]) - categoryOf(s.value[me]);
  if (gap <= 0 && spent <= 2) return true;
  const float base[5] = {0.45f, 0.3f, 0.18f, 0.1f, 0.05f};
  const float p = std::min(0.9f, base[std::min(std::max(gap, 0), 4)] * (1 + (twosWild ? s.deck[me].ranks[2] : 0) / (float)left * 4));
  return 1 / p <= allowance - spent + 1;
}
