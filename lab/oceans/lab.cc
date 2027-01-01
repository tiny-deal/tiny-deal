// SPDX-License-Identifier: AGPL-3.0-or-later
// The Ocean's Eleven lab: trains the app's networks and measures players, on this machine's cores.
//
//   sh lab/oceans/build.sh                                      makes /tmp/oceans-lab
//   oceans-lab train out.bin 30 [--from in.bin]                 thirty minutes of learning from its own games
//   oceans-lab match a.bin b.bin 1000                           on duplicate decks: each pair of decks played twice, seats changed
//   oceans-lab endings a.bin 2000 4                             against perfect play, with up to 4 cards left in each deck
//   oceans-lab leads a.bin                                      how good a lead of 5 to 0 is, by the cards left
//   oceans-lab look a.bin < positions                           its judgment of given positions (check.mts)
// Any of them with --no-wilds plays by that house rule.
//   python3 lab/oceans/export.py a.bin src/ai/oceans/models/twos-wild.json "what it is"
//
// In a match a player is a file of weights, or `rule` (the rule of thumb), or `flipper` (draws whatever happens until
// five hands up, then folds whenever it may). A file may be made worse: `a.bin+0.1` misjudges each draw by 0.1,
// `a.bin+0.1~0.04` with a nerve of 0.04 as well (src/ai/oceans/knobs.ts), and `a.bin@2` looks two cards ahead.
#include "oceans.h"

#include <chrono>
#include <functional>
#include <thread>

static const int CORES = std::max(1u, std::thread::hardware_concurrency());
static void onEveryCore(const std::function<void(int)>& work) {
  std::vector<std::thread> t;
  for (int i = 0; i < CORES; i++) t.emplace_back(work, i);
  for (auto& x : t) x.join();
}

// ---------------------------------------------------------------------------
// Training
// ---------------------------------------------------------------------------

/** A position as a network sees it, and what its answer should have been. */
struct Example {
  float x[ROWS_INPUTS];
  float target;
};
/** Where both decks are this short, the target is perfect play's own answer. */
const int EXACT_CARDS = 4;
/** How much of what the rest of the game taught passes back to the position before it. */
const float LAMBDA = 0.8f;

/**
 * Half the games start from the beginning; the others with any score and any cards left, so that it also learns the
 * positions its own good play would never reach, which are the ones people bring it.
 */
static State opening(Rng& g) {
  State s = newGame();
  if (g.unit() < 0.5f) return s;
  const int kind = g.below(6), low = kind < 2 ? 1 : 12, high = kind == 0 ? 10 : 52;
  for (int p = 0; p < 2; p++) {
    s.score[p] = g.below(HANDS_TO_WIN);
    for (int n = low + g.below(high - low + 1); s.deck[p].n > n;) s.deck[p].take(g.below(s.deck[p].n));
  }
  return s;
}

/**
 * One game against itself, every position of it an example. A position is worth its best choice, as the average over
 * the cards that could come (`seen`); what then really happened in the game corrects that, a step at a time from the
 * end, by how much better or worse each step turned out than it was expected to (temporal difference learning, as
 * TD-Gammon's). Now and then it tries the other choice, and nothing after that says anything about what came before.
 */
static void playAndLearn(const Brain& b, Rng& g, float explore, std::vector<Example>& hands, std::vector<Example>& rows) {
  struct Step {
    State s;
    float seen;
    bool strayed;
  };
  std::vector<Step> steps;
  State s = opening(g);
  while (s.phase != OVER) {
    Step e{s, 0, false};
    if (s.phase != PLAY) {
      const int samples = s.phase == HAND_OVER ? 24 : 12;
      for (int i = 0; i < samples; i++) {
        State q = s;
        q.flip(g);
        e.seen += b.chance(q) / samples;
      }
      s.flip(g);
    } else {
      const Look l = look(b, s, true);
      e.seen = s.turn == 0 ? l.best() : 1 - l.best();
      bool draws = l.draws();
      if (l.fold >= 0 && g.unit() < explore && (g.unit() < 0.6f) != draws) draws = !draws, e.strayed = true;
      if (draws) s.draw(g.below(s.deck[s.turn].n));
      else s.fold();
    }
    steps.push_back(e);
  }
  float taught = b.chance(s), expected = taught;  // of the position after
  for (int i = (int)steps.size() - 1; i >= 0; i--) {
    const State& q = steps[i].s;
    const bool last = q.deck[0].n <= EXACT_CARDS && q.deck[1].n <= EXACT_CARDS;
    taught = last ? (float)exact(q) : steps[i].seen + (steps[i].strayed ? 0 : LAMBDA * (taught - expected));
    expected = b.chance(q);
    const float target = std::min(1.f, std::max(0.f, taught));
    for (int me = 0; me < 2; me++) {
      if (q.phase == PLAY && me != q.turn) continue;
      Example x;
      see(q, me, x.x);
      x.target = me == 0 ? target : 1 - target;
      (q.phase == HAND_OVER ? hands : rows).push_back(x);
    }
  }
}

/** The latest examples, the oldest making way for the new. */
struct Memory {
  std::vector<Example> kept;
  size_t room, at = 0;
  explicit Memory(size_t room) : room(room) {}
  void add(const Example& e) {
    if (kept.size() < room) kept.push_back(e);
    else kept[at] = e, at = (at + 1) % room;
  }
};

/** Adam. */
struct Learner {
  Net& net;
  std::vector<float> m, v;
  std::vector<std::vector<float>> grads;
  long t = 0;
  explicit Learner(Net& n) : net(n), m(n.size, 0), v(n.size, 0), grads(CORES, std::vector<float>(n.size)) {}
  void fit(const std::vector<Example>& from, Rng& g, float rate, int batches) {
    const int each = 1024 / CORES;
    for (; batches > 0; batches--) {
      const uint64_t seed = g.next();
      onEveryCore([&](int c) {
        std::fill(grads[c].begin(), grads[c].end(), 0.f);
        Rng q(seed + c);
        for (int i = 0; i < each; i++) {
          const Example& e = from[q.below(from.size())];
          net.learn(e.x, e.target, grads[c].data());
        }
      });
      t++;
      const float cm = 1 - powf(0.9f, t), cv = 1 - powf(0.999f, t);
      for (int i = 0; i < net.size; i++) {
        float d = 0;
        for (int c = 0; c < CORES; c++) d += grads[c][i];
        d /= each * CORES;
        m[i] = 0.9f * m[i] + 0.1f * d;
        v[i] = 0.999f * v[i] + 0.001f * d * d;
        net.w[i] -= rate * (m[i] / cm) / (sqrtf(v[i] / cv) + 1e-7f);
      }
    }
  }
};

// ---------------------------------------------------------------------------
// Matches
// ---------------------------------------------------------------------------

struct Player {
  enum Kind { BRAIN, RULE, FLIPPER } kind = BRAIN;
  Brain brain;
  int ahead = 1;
  float misjudges = 0, nerve = 0;

  explicit Player(std::string s) {
    if (s == "rule" || s == "flipper") {
      kind = s == "rule" ? RULE : FLIPPER;
      return;
    }
    auto option = [&](char mark, float none) {
      const size_t at = s.rfind(mark);
      if (at == std::string::npos) return none;
      const float x = atof(s.c_str() + at + 1);
      s = s.substr(0, at);
      return x;
    };
    nerve = option('~', 0);
    misjudges = option('+', 0);
    ahead = (int)option('@', 1);
    brain = Brain::load(s.c_str());
  }

  /** The value of drawing when it can also see one choice beyond the card that comes. */
  float drawTwoAhead(const State& s) const {
    float sum = 0;
    for (int i = 0; i < s.deck[s.turn].n; i++) {
      State q = s;
      q.draw(i);
      if (q.phase != PLAY) {
        sum += brain.chance(q, s.turn);
        continue;
      }
      const float v = look(brain, q, true).best();
      sum += q.turn == s.turn ? v : 1 - v;
    }
    return sum / s.deck[s.turn].n;
  }

  bool draws(const State& s, Rng& g) const {
    if (!s.mayFold()) return true;
    if (kind == RULE) return ruleDraws(s);
    if (kind == FLIPPER) return s.score[s.turn] < HANDS_TO_WIN - 1;
    Look l = look(brain, s);
    if (ahead == 2) l.draw = drawTwoAhead(s);
    return l.draw + nerve + (misjudges > 0 ? misjudges * g.bell() : 0) >= l.fold;
  }
};

/** What a match is counted in, for each player. */
struct Tally {
  double points = 0, squares = 0;
  long pairs = 0, hands = 0;
  long choices[2] = {0, 0}, folds[2] = {0, 0};
  /** Games a player was first to five hands in, by the other's hands then: how many, the cards left, the games won. */
  double fives[2][5][4] = {};
};

static void match(const char* an, const char* bn, int pairs, uint64_t seed) {
  const Player a(an), b(bn);
  std::vector<Tally> all(CORES);
  onEveryCore([&](int core) {
    Tally& t = all[core];
    for (int i = core; i < pairs; i += CORES) {
      Rng g(seed * 1000003 + i);
      Card order[2][52];
      for (auto& o : order) {
        for (int k = 0; k < 52; k++) o[k] = 8 + k;
        for (int k = 51; k > 0; k--) std::swap(o[k], o[g.below(k + 1)]);
      }
      double pair = 0;
      for (int seatA = 0; seatA < 2; seatA++) {
        State s = newGame();
        auto top = [&](int p) {
          const Deck& d = s.deck[p];
          return (int)(std::find(d.c, d.c + d.n, order[p][52 - d.n]) - d.c);
        };
        double* five = nullptr;
        int fiveSeat = 0;
        while (s.phase != OVER) {
          if (s.phase != PLAY) {
            if (s.phase == HAND_OVER) {
              t.hands++;
              for (int p = 0; p < 2 && !five; p++)
                if (s.score[p] == HANDS_TO_WIN - 1) {
                  five = t.fives[p == seatA ? 0 : 1][s.score[1 - p]];
                  fiveSeat = p;
                  five[0]++;
                  five[1] += s.deck[p].n;
                  five[2] += s.deck[1 - p].n;
                }
            }
            s.flip(top(0), top(1));
            continue;
          }
          const int who = s.turn == seatA ? 0 : 1;
          const bool draws = (who ? b : a).draws(s, g);
          if (s.mayFold()) t.choices[who]++, t.folds[who] += !draws;
          if (draws) s.draw(top(s.turn));
          else s.fold();
        }
        auto won = [&](int seat) { return s.winner < 0 ? 0.5 : s.winner == seat; };
        if (five) five[3] += won(fiveSeat);
        pair += won(seatA) / 2;
      }
      t.points += pair;
      t.squares += pair * pair;
      t.pairs++;
    }
  });
  Tally t = all[0];
  for (int c = 1; c < CORES; c++) {
    const Tally& x = all[c];
    t.points += x.points, t.squares += x.squares, t.pairs += x.pairs, t.hands += x.hands;
    for (int p = 0; p < 2; p++) {
      t.choices[p] += x.choices[p], t.folds[p] += x.folds[p];
      for (int k = 0; k < 5; k++)
        for (int j = 0; j < 4; j++) t.fives[p][k][j] += x.fives[p][k][j];
    }
  }
  const double mean = t.points / t.pairs, se = sqrt((t.squares / t.pairs - mean * mean) / t.pairs);
  printf("%s vs %s: %.1f%% ± %.1f (95%%, %ld duplicate pairs); folds %.0f%% and %.0f%% of its choices; %.1f hands a game\n", an, bn, 100 * mean, 196 * se, t.pairs,
         100.0 * t.folds[0] / std::max(1L, t.choices[0]), 100.0 * t.folds[1] / std::max(1L, t.choices[1]), t.hands / (2.0 * t.pairs));
  for (int p = 0; p < 2; p++)
    for (int k = 0; k < 5; k++) {
      const double* f = t.fives[p][k];
      if (f[0]) printf("  %s first to five, 5 to %d: %.1f%% of games, with %.0f cards to %.0f; wins %.0f%% of them\n", p ? bn : an, k, 50 * f[0] / t.pairs, f[1] / f[0], f[2] / f[0], 100 * f[3] / f[0]);
    }
}

static void train(const char* out, double minutes, const char* from) {
  Rng g(20270101);
  Brain b;
  if (from) b = Brain::load(from);
  else b.hands.randomise(g), b.rows.randomise(g);
  Learner hands(b.hands), rows(b.rows);
  Memory handsSeen(300000), rowsSeen(1500000);
  const auto began = std::chrono::steady_clock::now();
  auto elapsed = [&] { return std::chrono::duration<double>(std::chrono::steady_clock::now() - began).count() / 60; };
  long games = 0;
  double say = 1;
  while (elapsed() < minutes) {
    const float done = elapsed() / minutes;
    const float rate = 1e-3f * powf(0.1f, done), explore = 0.02f + 0.08f * (1 - done);
    const int each = 160 / CORES;
    std::vector<std::vector<Example>> h(CORES), r(CORES);
    const uint64_t seed = g.next();
    onEveryCore([&](int c) {
      Rng q(seed + c * 991);
      for (int i = 0; i < each; i++) playAndLearn(b, q, explore, h[c], r[c]);
    });
    games += each * CORES;
    size_t newHands = 0, newRows = 0;
    for (int c = 0; c < CORES; c++) {
      for (auto& e : h[c]) handsSeen.add(e), newHands++;
      for (auto& e : r[c]) rowsSeen.add(e), newRows++;
    }
    hands.fit(handsSeen.kept, g, rate, 1 + newHands * 4 / 1024);
    rows.fit(rowsSeen.kept, g, rate, 1 + newRows * 3 / 1024);
    if (elapsed() > say) {
      say = elapsed() + std::max(1.0, minutes / 12);
      b.save(out);
      printf("%.1f minutes, %ld games. ", elapsed(), games);
      match(out, "rule", 300, games);
      fflush(stdout);
    }
  }
  b.save(out);
}

// ---------------------------------------------------------------------------
// Against perfect play, and what a lead is worth
// ---------------------------------------------------------------------------

static void endings(const char* path, int positions, int cards) {
  const Brain b = Brain::load(path);
  struct Sum {
    int n = 0, wrong = 0;
    double lost = 0, ruleLost = 0;
  };
  std::vector<Sum> all(CORES);
  onEveryCore([&](int c) {
    Rng g(99 + c);
    Sum& t = all[c];
    while (t.n < positions / CORES) {
      State s = newGame();
      const int more = 1 + g.below(5);
      for (int p = 0; p < 2; p++) {
        s.score[p] = 2 + g.below(3);
        for (int n = 2 + g.below(cards - 1) + more; s.deck[p].n > n;) s.deck[p].take(g.below(s.deck[p].n));
      }
      s.flip(g);
      auto small = [&] { return s.deck[0].n <= cards && s.deck[1].n <= cards; };
      while (s.phase == FLIP || (s.phase == PLAY && !small())) s.phase == PLAY ? s.draw(g.below(s.deck[s.turn].n)) : s.flip(g);
      if (!s.mayFold()) continue;
      State q = s;
      q.fold();
      const double gain = (exactDraw(s) - exact(q)) * (s.turn == 0 ? 1 : -1);
      if (fabs(gain) < 1e-9) continue;  // either will do
      t.n++;
      if (look(b, s).draws() != (gain > 0)) t.wrong++, t.lost += fabs(gain);
      if (ruleDraws(s) != (gain > 0)) t.ruleLost += fabs(gain);
    }
  });
  Sum t;
  for (auto& x : all) t.n += x.n, t.wrong += x.wrong, t.lost += x.lost, t.ruleLost += x.ruleLost;
  printf("%d endings of up to %d cards a deck where the choice matters: right in %.1f%%, losing %.2f%% of a game a choice (the rule of thumb %.2f%%)\n", t.n, cards,
         100 - 100.0 * t.wrong / t.n, 100 * t.lost / t.n, 100 * t.ruleLost / t.n);
}

static void leads(const char* path) {
  const Brain b = Brain::load(path);
  Rng g(3);
  for (int them = 0; them <= 3; them++) {
    printf("leading 5 to %d\n   my cards | theirs: 45    40    35    30    25\n", them);
    for (int mine = 35; mine >= 10; mine -= 5) {
      printf("   %8d |      ", mine);
      for (int theirs = 45; theirs >= 25; theirs -= 5) {
        double sum = 0;
        for (int i = 0; i < 200; i++) {
          State s = newGame();
          s.score[0] = 5, s.score[1] = them;
          while (s.deck[0].n > mine) s.deck[0].take(g.below(s.deck[0].n));
          while (s.deck[1].n > theirs) s.deck[1].take(g.below(s.deck[1].n));
          sum += b.chance(s);
        }
        printf("%5.0f%%", sum / 2);
      }
      puts("");
    }
  }
}

/** Each line: turn, the two scores, then deck 0, deck 1, row 0 and row 1, cards as numbers, -1 ending each. */
static void looks(const char* path) {
  const Brain b = Brain::load(path);
  State s;
  while (scanf("%d %d %d", &s.turn, &s.score[0], &s.score[1]) == 3) {
    int c;
    for (int p = 0; p < 2; p++)
      while (scanf("%d", &c) == 1 && c >= 0) s.deck[p].add(c);
    for (int p = 0; p < 2; p++)
      while (scanf("%d", &c) == 1 && c >= 0) s.give(p, c);
    const int turn = s.turn;
    s.settle();
    const bool agreed = s.phase == PLAY && s.turn == turn;  // on who is behind
    const Look l = look(b, s);
    printf("%d %.6f %.6f\n", agreed, l.draw, l.fold);
    s = State();
  }
}

int main(int argc, char** argv) {
  std::vector<const char*> v;
  const char* from = nullptr;
  for (int i = 1; i < argc; i++) {
    const std::string s = argv[i];
    if (s == "--no-wilds") twosWild = false;
    else if (s == "--from") from = argv[++i];
    else v.push_back(argv[i]);
  }
  const std::string what = v.empty() ? "" : v[0];
  if (what == "train" && v.size() == 3) train(v[1], atof(v[2]), from);
  else if (what == "match" && v.size() >= 4) match(v[1], v[2], atoi(v[3]), v.size() > 4 ? atoll(v[4]) : 1);
  else if (what == "endings" && v.size() == 4) endings(v[1], atoi(v[2]), atoi(v[3]));
  else if (what == "leads" && v.size() == 2) leads(v[1]);
  else if (what == "look" && v.size() == 2) looks(v[1]);
  else return fprintf(stderr, "train, match, endings, leads or look: see the top of lab/oceans/lab.cc\n"), 1;
}
