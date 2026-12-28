// SPDX-License-Identifier: AGPL-3.0-or-later
#define HOST
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <thread>
#include <vector>
#include <string>
#include <atomic>
#include <mutex>
#include <time.h>
#include <map>
#include "search.h"
thread_local Solver TS_;
static double cpu() {
  timespec t;
  clock_gettime(CLOCK_THREAD_CPUTIME_ID, &t);
  return t.tv_sec + t.tv_nsec * 1e-9;
}
static float half(uint16_t h) {
  int s = h >> 15, e = h >> 10 & 31, m = h & 1023;
  float v = e == 0 ? ldexpf(m, -24) : e == 31 ? INFINITY : ldexpf(m + 1024, e - 25);
  return s ? -v : v;
}
static std::map<std::string, Net*> nets;
static float* fa(size_t n) { return (float*)aligned_alloc(64, (n * 4 + 127) / 64 * 64); }
static Net* loadNet(const char* path) {  // HNT1, three weight layers
  if (nets.count(path)) return nets[path];
  FILE* f = fopen(path, "rb");
  if (!f) {
    perror(path);
    exit(1);
  }
  fseek(f, 0, 2);
  long L = ftell(f);
  rewind(f);
  u8* b = (u8*)malloc(L);
  if (fread(b, 1, L, f) != (size_t)L) exit(1);
  fclose(f);
  uint32_t hl = *(uint32_t*)(b + 4);
  std::string h((char*)b + 8, hl);
  const char* q = strstr(h.c_str(), "\"sizes\"");
  q = strchr(q, '[');
  int sz[8], n = 0;
  while (*q != ']') {
    sz[n++] = strtol(q + 1, (char**)&q, 10);
    while (*q == ' ') q++;
  }
  if (n != 4) {
    fprintf(stderr, "need 3 layers, has %d\n", n - 1);
    exit(1);
  }
  long off = 8 + hl;
  while (off & 3) off++;
  uint16_t* p = (uint16_t*)(b + off);
  Net* N = new Net;
  N->in = sz[0];
  N->h1 = sz[1];
  N->h2 = sz[2];
  N->w0 = fa((long)sz[0] * sz[1]);
  N->b0 = fa(sz[1]);
  N->w1 = fa((long)sz[1] * sz[2]);
  N->b1 = fa(sz[2]);
  N->w2 = fa((long)sz[3] * sz[2]);
  N->b2 = fa(sz[3]);
  for (int o = 0; o < sz[1]; o++)
    for (int i = 0; i < sz[0]; i++) N->w0[(long)i * sz[1] + o] = half(*p++);
  for (int o = 0; o < sz[1]; o++) N->b0[o] = half(*p++);
  for (int o = 0; o < sz[2]; o++)
    for (int i = 0; i < sz[1]; i++) N->w1[(long)i * sz[2] + o] = half(*p++);
  for (int o = 0; o < sz[2]; o++) N->b1[o] = half(*p++);
  for (int o = 0; o < sz[3]; o++)
    for (int i = 0; i < sz[2]; i++) N->w2[(long)o * sz[2] + i] = half(*p++);
  for (int o = 0; o < sz[3]; o++) N->b2[o] = half(*p++);
  return nets[path] = N;
}
static Spec parse(const char* a) {  // net[,k=v...]: w worlds, e exact tricks, b belief T, pw pass worlds, pc pass cands, r root net
  Spec S;
  memset(&S, 0, sizeof S);
  S.worlds = 16;
  S.passCands = 8;
  std::string s(a);
  size_t i = s.find(',');
  std::string dir = getenv("NETS") ? getenv("NETS") : ".";
  auto P = [&](std::string n) { return loadNet((dir + "/" + n + ".f16.bin").c_str()); };
  S.net = S.root = P(s.substr(0, i));
  while (i != std::string::npos) {
    size_t j = s.find(',', i + 1);
    std::string t = s.substr(i + 1, j == std::string::npos ? j : j - i - 1);
    size_t e = t.find('=');
    std::string k = t.substr(0, e), v = e == std::string::npos ? "1" : t.substr(e + 1);
    if (k == "w") S.worlds = atoi(v.c_str());
    else if (k == "e") S.endTricks = atoi(v.c_str());
    else if (k == "b") S.belief = atof(v.c_str());
    else if (k == "pw") S.passWorlds = atoi(v.c_str());
    else if (k == "pc") S.passCands = atoi(v.c_str());
    else if (k == "net") S.netOnly = 1;
    else if (k == "r") S.root = P(v);
    else {
      fprintf(stderr, "? %s\n", k.c_str());
      exit(1);
    }
    i = j;
  }
  return S;
}
struct Out {
  int score[4];
  int hands;
  double t[2];
  long dec[2];
  int moons[2];
  int pts[2];
};
static void initSolver() {
  if (!TS_.tab) {
    TS_.mask = (1 << 16) - 1;
    TS_.tab = (Solver::E*)calloc(1 << 16, sizeof(Solver::E));
    TS_.budget = 2000000;
  }
}
static void deal(State& s, u64 seed, int hand, const int* score, int to, int jack) {
  Rng R{seed * 1000003ull + hand * 7919ull};
  memset(&s, 0, sizeof s);
  int d[52];
  for (int i = 0; i < 52; i++) d[i] = i;
  for (int i = 51; i > 0; i--) {
    int j = R.below(i + 1);
    int t = d[i];
    d[i] = d[j];
    d[j] = t;
  }
  for (int i = 0; i < 52; i++) s.hand[i / 13] |= BIT(d[i]);
  s.dir = hand & 3;
  s.jack = jack;
  s.to = to;
  for (int i = 0; i < 4; i++) s.score[i] = score[i];
}
static Out match(const Spec* A[4], const int side[4], u64 seed, int to, int jack) {
  Out o;
  memset(&o, 0, sizeof o);
  int sc[4] = {0, 0, 0, 0};
  for (int h = 0; h < 200; h++) {
    State s;
    deal(s, seed, h, sc, to, jack);
    Rng R{seed * 7777777ull + h * 31337ull + side[0] * 99991};
    u64 ps[4] = {0, 0, 0, 0};
    if (s.dir != 3)
      for (int i = 0; i < 4; i++) {
        double t0 = cpu();
        ps[i] = searchPass(*A[i], s, i, R);
        o.t[side[i]] += cpu() - t0;
      }
    resolve(s, ps);
    static thread_local Hist H;
    H.n = 0;
    while (s.ntr < 13) {
      u64 l = legal(s);
      int c;
      if (l & (l - 1)) {
        int w = side[s.turn];
        double t0 = cpu();
        c = searchPlay(*A[s.turn], s, H, R).card;
        o.t[w] += cpu() - t0;
        o.dec[w]++;
      } else c = low(l);
      H.at[H.n] = s;
      H.seat[H.n] = s.turn;
      H.card[H.n++] = c;
      play(s, c);
    }
    int p[4];
    finalPts(s, p);
    int m = shooter(s);
    if (m >= 0) o.moons[side[m]]++;
    int mx = -999;
    for (int i = 0; i < 4; i++) {
      sc[i] += p[i];
      o.pts[side[i]] += p[i];
      if (sc[i] > mx) mx = sc[i];
    }
    o.hands++;
    if (mx >= to) break;
  }
  for (int i = 0; i < 4; i++) o.score[i] = sc[i];
  return o;
}
int main(int c, char** v) {
  initTables();
  if (!strcmp(v[1], "check")) {  // lines: n picks; replays TS games: see check.mts
    Net* N = loadNet(v[2]);
    FILE* f = fopen(v[3], "r");
    char line[4096];
    int bad = 0, n = 0;
    State s;
    while (fgets(line, sizeof line, f)) {
      if (line[0] == 'D') {
        memset(&s, 0, sizeof s);
        int cs[52], k = 0;
        char* q = line + 1;
        int d, sc[4];
        d = strtol(q, &q, 10);
        for (int i = 0; i < 4; i++) sc[i] = strtol(q, &q, 10);
        for (; k < 52; k++) cs[k] = strtol(q, &q, 10);
        for (int i = 0; i < 52; i++) s.hand[i / 13] |= BIT(cs[i]);
        s.dir = d;
        s.jack = 1;
        s.to = 50;
        for (int i = 0; i < 4; i++) s.score[i] = sc[i];
        u64 ps[4] = {0, 0, 0, 0};
        if (d != 3)
          for (int i = 0; i < 4; i++) {
            ps[i] = netPass(*N, s, i);
            u64 want = 0;
            for (int j = 0; j < 3; j++) want |= BIT(strtol(q, &q, 10));
            n++;
            if (want != ps[i]) bad++;
            ps[i] = want;
          }
        resolve(s, ps);
      } else {
        int want = atoi(line + 1);
        int g = greedy(*N, s);
        n++;
        if (g != want) {
          bad++;
        }
        play(s, want);
      }
    }
    printf("%d decisions, %d differ\n", n, bad);
    return 0;
  }

  if (!strcmp(v[1], "gen")) {  // gen net out positions seed [moons] : true-deal rollouts of every legal card, the net in every seat;
                               // with `moons`, mostly positions where one seat alone has taken points
    Net* N = loadNet(v[2]);
    long want = atol(v[4]);
    u64 seed = atoll(v[5]);
    bool moons = c > 6;
    int J = getenv("JOBS") ? atoi(getenv("JOBS")) : 4;
    std::atomic<long> done{0};
    std::vector<std::thread> th;
    for (int j = 0; j < J; j++)
      th.emplace_back([&, j] {
        Rng R{seed * 1000003ull + j * 77777ull + 5};
        R.next();
        std::string b = std::string(v[3]) + "." + std::to_string(seed) + "." + std::to_string(j);
        FILE *fi = fopen((b + ".idx").c_str(), "wb"), *fr = fopen((b + ".rec").c_str(), "wb");
        auto emit = [&](const int* on, int n, int k, const u8* cs, const int8_t* vs, int pass) {
          uint16_t x[240];
          for (int i = 0; i < n; i++) x[i] = on[i];
          fwrite(x, 2, n, fi);
          u8 r[28];
          memset(r, 0, 28);
          r[0] = n;
          r[1] = k | (pass << 4);
          memcpy(r + 2, cs, k);
          memcpy(r + 15, vs, k);
          fwrite(r, 1, 28, fr);
          done++;
        };
        while (done < want) {
          int to;
          float u = R.f();
          to = u < .7 ? 50 : u < .78 ? 27 : u < .9 ? 100 : u < .95 ? 150 : 200;
          int jack = R.f() < .88;
          int sc[4];
          float w = R.f() * to;
          for (int i = 0; i < 4; i++) {
            sc[i] = (int)(R.f() * w) - (int)(R.f() * 8);
            if (sc[i] >= to) sc[i] = to - 1;
          }
          if (R.f() < .25)
            for (int i = 0; i < 4; i++) sc[i] = 0;
          State s;
          deal(s, R.next() >> 20, R.below(4), sc, to, jack);
          u64 ps[4] = {0, 0, 0, 0};
          if (s.dir != 3) {
            for (int i = 0; i < 4; i++) ps[i] = netPass(*N, s, i, &R, R.f() < .3 ? 0.03f : 0);
            if (R.f() < .5) {
              int me = R.below(4), lev = R.below(3);
              u64 p = 0;
              u64 full = ps[me];
              for (int i = 0; i < lev; i++) {
                u64 q = full & ~p;
                int t = R.below(pop(q));
                while (t--) q &= q - 1;
                p |= q & -q;
              }
              int on[200];
              int n = encodePass(s, me, p, on);
              u8 cs[13];
              int8_t vs[13];
              int k = 0;
              for (u64 m = s.hand[me] & ~p; m; m &= m - 1) {
                int c0 = low(m);
                u64 pk = p | BIT(c0);
                while (pop(pk) < 3) {
                  int o2[200];
                  int n2 = encodePass(s, me, pk, o2);
                  float y[MAXH] __attribute__((aligned(64)));
                  hidden(*N, o2, n2, y);
                  int b = -1;
                  float bv = -1e30f;
                  for (u64 z = s.hand[me] & ~pk; z; z &= z - 1) {
                    float x = outv(*N, y, low(z));
                    if (x > bv) {
                      bv = x;
                      b = low(z);
                    }
                  }
                  pk |= BIT(b);
                }
                u64 q[4] = {ps[0], ps[1], ps[2], ps[3]};
                q[me] = pk;
                State t = s;
                resolve(t, q);
                cs[k] = c0;
                vs[k++] = rollout(*N, t, me);
              }
              emit(on, n, k, cs, vs, 1);
            }
          }
          resolve(s, ps);
          int moon = R.f() < (moons ? .3f : .12f) ? (int)R.below(4) : -1;
          if (moon >= 0) {
            int bs = -1;
            for (int i = 0; i < 4; i++) {
              int v0 = 0;
              for (u64 m = s.hand[i]; m; m &= m - 1) v0 += RANKOF(low(m)) >= 9;
              if (v0 > bs) {
                bs = v0;
                moon = i;
              }
            }
          }
          while (s.ntr < 13 && !settled(s)) {
            u64 l = legal(s);
            if (!(l & (l - 1))) {
              play(s, low(l));
              continue;
            }
            int on[240];
            int me = s.turn;
            int n = encode(s, me, PEN, on);
            n += extras(s, me, on + n);
            u64 q0 = HEARTS | BIT(QS);
            int nt = 0, tp = 0;
            for (int i = 0; i < 4; i++)
              if (s.taken[i] & q0) {
                nt++;
                tp = pop(s.taken[i] & q0);
              }
            if (R.f() < (nt == 1 && tp >= 4 ? 1.f : moons ? .04f : .3f)) {
              u8 cs[13];
              int8_t vs[13];
              int k = 0;
              Acc B;
              accInit(*N, s, B);
              for (u64 m = l; m; m &= m - 1) {
                int c = low(m);
                cs[k] = c;
                vs[k++] = rolloutA(*N, s, B, c, me);
              }
              emit(on, n, k, cs, vs, 0);
            }
            int c;
            float e = R.f();
            if (e < .02) {
              u64 q = l;
              int t = R.below(pop(l));
              while (t--) q &= q - 1;
              c = low(q);
            } else {
              float y[MAXH] __attribute__((aligned(64)));
              int nn = n;
              if (N->in == INPUTS) {
                nn = 0;
                while (nn < n && on[nn] < INPUTS) nn++;
              }
              hidden(*N, on, nn, y);
              float bv = -1e30f;
              c = 0;
              for (u64 m = l; m; m &= m - 1) {
                float x = outv(*N, y, low(m));
                if (me == moon) x += RANKOF(low(m)) * 0.02f;
                if (e < .17) x -= logf(-logf(R.f() * 0.999998f + 1e-6f)) * 0.05f;
                if (x > bv) {
                  bv = x;
                  c = low(m);
                }
              }
            }
            play(s, c);
          }
        }
        fclose(fi);
        fclose(fr);
      });
    for (auto& t : th) t.join();
    printf("%ld records\n", (long)done);
    return 0;
  }
  if (!strcmp(v[1], "acc")) {
    Net* N = loadNet(v[2]);
    Rng R{5};
    int bad = 0, n = 0;
    for (int g = 0; g < 4000; g++) {
      int sc[4] = {(int)R.below(50) - 5, (int)R.below(50) - 5, (int)R.below(50), 0};
      State s;
      deal(s, g, g & 3, sc, 50, g % 5 ? 1 : 0);
      u64 ps[4] = {0, 0, 0, 0};
      if (s.dir != 3)
        for (int i = 0; i < 4; i++) ps[i] = netPass(*N, s, i);
      resolve(s, ps);
      int k = R.below(20);
      while (k--) {
        u64 l = legal(s);
        int t = R.below(pop(l));
        while (t--) l &= l - 1;
        play(s, low(l));
      }
      Acc A;
      accInit(*N, s, A);
      while (s.ntr < 13) {
        int a = greedy(*N, s), b = accGreedy(*N, s, A);
        n++;
        bad += a != b;
        u64 l = legal(s);
        if (R.f() < .5) a = low(l);
        accPlay(s, A, a);
      }
    }
    printf("%d choices, %d differ\n", n, bad);
    return 0;
  }
  if (!strcmp(v[1], "probe")) {  // probe spec file [hand trick]
    Spec S = parse(v[2]);
    FILE* f = fopen(v[3], "r");
    initSolver();
    char line[4096];
    State s;
    static Hist H;
    int hand = 0, wh = c > 4 ? atoi(v[4]) : 0, wt = c > 5 ? atoi(v[5]) : 0;
    Rng R{9};
    auto nm = [](int x) {
      static char b[4][4];
      static int q;
      q = (q + 1) & 3;
      b[q][0] = "23456789TJQKA"[x % 13];
      b[q][1] = "SHDC"[x / 13];
      b[q][2] = 0;
      return b[q];
    };
    while (fgets(line, sizeof line, f)) {
      if (line[0] == 'D') {
        hand++;
        H.n = 0;
        memset(&s, 0, sizeof s);
        char* q = line + 1;
        s.dir = strtol(q, &q, 10);
        for (int i = 0; i < 4; i++) s.score[i] = strtol(q, &q, 10);
        for (int i = 0; i < 52; i++) s.hand[i / 13] |= BIT(strtol(q, &q, 10));
        s.jack = 1;
        s.to = 50;
        u64 ps[4] = {0, 0, 0, 0};
        if (s.dir != 3)
          for (int i = 0; i < 12; i++) ps[i / 3] |= BIT(strtol(q, &q, 10));
        resolve(s, ps);
        continue;
      }
      int x = atoi(line + 1);
      if (s.turn == 0 && (!wh || (hand == wh && s.ntr + 1 == wt))) {
        Res r = searchPlay(S, s, H, R);
        if (r.k > 1) {
          printf("H%d T%d played %s, picks %s :", hand, s.ntr + 1, nm(x), nm(r.card));
          for (int k = 0; k < r.k; k++) printf(" %s=%.1f", nm(r.cs[k]), r.v[k]);
          puts("");
        }
      }
      H.at[H.n] = s;
      H.seat[H.n] = s.turn;
      H.card[H.n++] = x;
      play(s, x);
    }
    return 0;
  }
  if (!strcmp(v[1], "moon")) {  // moon refnet positions spec... : a defender's choices where one card lets the moon through and another
                                // stops it (played on by refnet, the true deal)
    std::string dir = getenv("NETS");
    auto P = [&](const char* n) { return loadNet((dir + "/" + n + ".f16.bin").c_str()); };
    Net* F = P(v[2]);
    int want = atoi(v[3]);
    int q = c - 4;
    Spec T[8];
    static Hist none;
    none.n = 0;
    initSolver();
    long hit[8] = {0}, n = 0;
    double base = 0;
    for (int i = 0; i < q; i++) T[i] = parse(v[4 + i]);
    Rng R{77};
    long hit2[8] = {0}, n2 = 0;
    for (u64 g = 0; n < want; g++) {
      int sc[4] = {0, 0, 0, 0};
      State s;
      deal(s, 900000 + g, R.below(4), sc, 50, 1);
      u64 ps[4] = {0, 0, 0, 0};
      if (s.dir != 3)
        for (int i = 0; i < 4; i++) ps[i] = netPass(*F, s, i);
      resolve(s, ps);
      int sh = R.below(4), bs = -1;
      for (int i = 0; i < 4; i++) {
        int x = 0;
        for (u64 m = s.hand[i]; m; m &= m - 1) x += RANKOF(low(m)) >= 9;
        if (x > bs) {
          bs = x;
          sh = i;
        }
      }
      while (s.ntr < 13 && !settled(s)) {
        u64 l = legal(s);
        int me = s.turn;
        if (!(l & (l - 1))) {
          play(s, low(l));
          continue;
        }
        u64 t = s.taken[sh] & (HEARTS | BIT(QS));
        bool lone = pop(t) >= 5;
        for (int i = 0; i < 4; i++)
          if (i != sh && (s.taken[i] & (HEARTS | BIT(QS)))) lone = false;
        if (lone && me != sh) {
          Acc B;
          accInit(*F, s, B);
          u64 save = 0;
          int cnt = 0;
          for (u64 m = l; m; m &= m - 1) {
            int c0 = low(m);
            cnt++;
            State u = s;
            play(u, c0);
            while (u.ntr < 13 && !settled(u)) play(u, greedy(*F, u));
            if (shooter(u) < 0) save |= BIT(c0);
          }
          if (save && save != l) {
            n++;
            base += (double)pop(save) / cnt;
            bool early = s.ntr < 9;
            n2 += early;
            for (int i = 0; i < q; i++) {
              bool h = save >> searchPlay(T[i], s, none, R).card & 1;
              hit[i] += h;
              hit2[i] += h && early;
            }
          }
        }
        int c0;
        if (me == sh) {
          float bv = -1e30f;
          int on[240];
          int k = encode(s, me, PEN, on);
          if (F->in == INPUTS2) k += extras(s, me, on + k);
          float y[MAXH] __attribute__((aligned(64)));
          hidden(*F, on, k, y);
          c0 = 0;
          for (u64 m = l; m; m &= m - 1) {
            float x = outv(*F, y, low(m)) + RANKOF(low(m)) * 0.03f;
            if (x > bv) {
              bv = x;
              c0 = low(m);
            }
          }
        } else c0 = greedy(*F, s);
        play(s, c0);
      }
    }
    printf("%ld moon decisions (%ld before trick 10); a random card stops it %.0f%%\n", n, n2, 100 * base / n);
    for (int i = 0; i < q; i++) printf("  %s stops it %.1f%%, before trick 10 %.1f%%\n", v[4 + i], 100. * hit[i] / n, 100. * hit2[i] / n2);
    return 0;
  }
  if (!strcmp(v[1], "duel")) {
    Spec A = parse(v[2]), B = parse(v[3]);
    int pairs = atoi(v[4]);
    u64 seed = c > 5 ? atoll(v[5]) : 1;
    int to = c > 6 ? atoi(v[6]) : 50;
    int jack = c > 7 ? atoi(v[7]) : 1;
    int J = getenv("JOBS") ? atoi(getenv("JOBS")) : 4;
    double lim = getenv("SECS") ? atof(getenv("SECS")) : 1e9;
    std::atomic<int> nx{0};
    std::vector<double> pt, mg;
    std::mutex mu;
    Out T;
    memset(&T, 0, sizeof T);
    std::vector<std::thread> th;
    time_t t0 = time(0);
    for (int j = 0; j < J; j++)
      th.emplace_back([&] {
        initSolver();
        int i;
        while ((i = nx++) < pairs && time(0) - t0 < lim) {
          double p = 0, m = 0;
          Out o[2];
          for (int g = 0; g < 2; g++) {
            int side[4];
            const Spec* S[4];
            for (int k = 0; k < 4; k++) {
              side[k] = (k + g) & 1;
              S[k] = side[k] ? &B : &A;
            }
            o[g] = match(S, side, seed * 1000000 + i, to, jack);
            int best = 1e9, w = 0, wa = 0;
            for (int k = 0; k < 4; k++)
              if (o[g].score[k] < best) best = o[g].score[k];
            for (int k = 0; k < 4; k++)
              if (o[g].score[k] == best) {
                w++;
                wa += !side[k];
              }
            p += 0.5 * wa / w;
            m += 0.5 * (o[g].pts[1] - o[g].pts[0]) / 2.0 / o[g].hands;
          }
          std::lock_guard<std::mutex> l(mu);
          pt.push_back(p);
          mg.push_back(m);
          for (int g = 0; g < 2; g++) {
            T.hands += o[g].hands;
            for (int k = 0; k < 2; k++) {
              T.t[k] += o[g].t[k];
              T.dec[k] += o[g].dec[k];
              T.moons[k] += o[g].moons[k];
            }
          }
        }
      });
    for (auto& t : th) t.join();
    auto st = [](std::vector<double>& x, double& m, double& e) {
      m = 0;
      for (double y : x) m += y;
      m /= x.size();
      double s = 0;
      for (double y : x) s += (y - m) * (y - m);
      e = 1.96 * sqrt(s / x.size() / (x.size() - 1));
    };
    double a, b, d, e;
    st(pt, a, b);
    st(mg, d, e);
    printf("%s vs %s: %zu pairs  wins %.1f%% ±%.1f  points/hand %+.3f ±%.3f  ms/decision %.2f %.2f  moons/hand %.2f%% %.2f%%\n", v[2], v[3],
           pt.size(), 100 * a, 100 * b, d, e, 1000 * T.t[0] / (T.dec[0] + 1), 1000 * T.t[1] / (T.dec[1] + 1), 100. * T.moons[0] / T.hands,
           100. * T.moons[1] / T.hands);
    return 0;
  }
}
