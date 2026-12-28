// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * An external-process league agent for Hearts: a player that is not TypeScript at all, asked one question at a
 * time over a pipe. It exists to measure our Hearts AIs against outside programs (docs/notebook.md); nothing
 * in this file belongs to any particular program, and no third-party code is, or may be, in this repository.
 * The program being measured lives outside the repo and is named by the caller (`XINXIN_BIN`, see hearts.ts).
 *
 * ## The protocol
 *
 * Every decision is one fresh process: the request goes to its stdin, the reply comes back on its stdout, and it
 * exits. (Stateless on purpose: the process can be killed and retried, and the agent needs no cleanup. The
 * request therefore carries everything the seat knows and nothing it does not.)
 *
 * Request, one field per line (a field with no cards is its keyword alone), cards as in the engine ("2C" "TD"
 * "QS" "AH"):
 *
 *     seed <uint>                 from the league's per-seat rng, for programs that sample (30 bits)
 *     phase pass|play             a pass wants three cards back, a play wants one
 *     seat <0-3>                  the deciding seat (play passes from seat s to s+1 mod 4)
 *     dealer <0-3>
 *     dir left|right|across|hold  this deal's pass direction (left = to seat+1, right = seat-1, across = seat+2)
 *     hand <13 cards>             the seat's hand as dealt, BEFORE the pass
 *     sent <3 cards>              what it passed (empty until the pass has resolved, and on a hold deal)
 *     received <3 cards>          what it was handed (likewise)
 *     plays <seat>:<card> ...     every card played this deal, in order, across the tricks (empty on the opening lead)
 *     scores <s0> <s1> <s2> <s3>  the match totals before this deal
 *
 * Reply, one line: three cards separated by spaces for a pass, one card for a play. Anything else, an illegal
 * card, a non-zero exit or a timeout is a *fallback*: the agent plays the first legal card (the first three
 * cards of the hand for a pass) and counts it. A run with fallbacks is not a clean measurement.
 *
 * The start-of-deal hand is not in the view; it is rebuilt: hand + the cards this seat has played this deal
 * + what it sent − what it received.
 *
 * ## Counters
 *
 * `externalStats(id)` reports decisions, fallbacks and time per decision in this process. The league plays in
 * child processes, so when `EXTERNAL_STATS_FILE` is set each process appends one JSON line of its counters to
 * that file at exit.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { isCard, type Card } from '../engine/cards';
import { legalCardsFromView, type Action, type HeartsState, type HeartsView } from '../engine/hearts';
import type { LeagueAgent } from './types';

export interface ExternalStats {
  /** Decisions asked of the program (a pass is one decision). */
  decisions: number;
  /** Replies that were illegal, malformed, or never came (the process failed or timed out). */
  fallbacks: number;
  /** The reasons for the first few fallbacks, for debugging. */
  reasons: string[];
  /** Wall time per decision, process start to reply (ms). */
  totalMs: number;
  maxMs: number;
  pass: { n: number; ms: number; max: number };
  play: { n: number; ms: number; max: number };
}

const stats = new Map<string, ExternalStats>();
let hooked = false;

const fresh = (): ExternalStats => ({ decisions: 0, fallbacks: 0, reasons: [], totalMs: 0, maxMs: 0, pass: { n: 0, ms: 0, max: 0 }, play: { n: 0, ms: 0, max: 0 } });

/** This process's counters for one external agent (a zeroed record if it has not been asked anything). */
export function externalStats(id: string): ExternalStats {
  return stats.get(id) ?? fresh();
}

function record(id: string, kind: 'pass' | 'play', ms: number, fallback: string | null) {
  let s = stats.get(id);
  if (!s) stats.set(id, (s = fresh()));
  s.decisions++;
  s.totalMs += ms;
  s.maxMs = Math.max(s.maxMs, ms);
  const k = s[kind];
  k.n++;
  k.ms += ms;
  k.max = Math.max(k.max, ms);
  if (fallback !== null) {
    s.fallbacks++;
    if (s.reasons.length < 5) s.reasons.push(fallback);
  }
  const file = process.env.EXTERNAL_STATS_FILE;
  if (file && !hooked) {
    hooked = true;
    process.on('exit', () => {
      try {
        appendFileSync(file, JSON.stringify({ pid: process.pid, stats: Object.fromEntries(stats) }) + '\n');
      } catch {
        // counters are a courtesy; never let them break a run
      }
    });
  }
}

/** The request for this view, as text (exported so it can be read and tested). */
export function externalRequest(view: HeartsView, seed: number): string {
  const mine = view.seat;
  const plays = [...view.tricks.flatMap((t) => t.plays), ...view.trick];
  const played = plays.filter((p) => p.seat === mine).map((p) => p.card);
  const dealt = new Set<Card>([...view.hand, ...played, ...view.sent]);
  for (const c of view.received) dealt.delete(c);
  const cards = (xs: Iterable<Card>) => [...xs].join(' ');
  const lines = [
    `seed ${seed}`,
    `phase ${view.phase === 'pass' ? 'pass' : 'play'}`,
    `seat ${mine}`,
    `dealer ${view.dealer}`,
    `dir ${view.direction}`,
    `hand ${cards(dealt)}`,
    `sent ${cards(view.sent)}`,
    `received ${cards(view.received)}`,
    `plays ${plays.map((p) => `${p.seat}:${p.card}`).join(' ')}`,
    `scores ${view.score.join(' ')}`,
  ];
  return lines.join('\n') + '\n';
}

/** A pass is three distinct cards from the hand. */
function legalPass(view: HeartsView, cards: readonly Card[]): boolean {
  return cards.length === 3 && new Set(cards).size === 3 && cards.every((c) => view.hand.includes(c));
}

/**
 * An agent that asks `bin` (with `args`) for every decision. Not frozen (nothing here fixes its play), not
 * privileged. `timeoutMs` bounds one decision.
 */
export function externalAgent(id: string, about: string, bin: string, args: readonly string[] = [], timeoutMs = 120_000): LeagueAgent<HeartsState, HeartsView, Action> {
  return {
    id,
    about,
    frozen: false,
    privileged: false,
    act: ({ view, rng }) => {
      const passing = view.phase === 'pass';
      const legal = passing ? [] : legalCardsFromView(view);
      const fallback: Action = passing ? { type: 'pass', cards: view.hand.slice(0, 3) } : { type: 'play', card: legal[0]! };
      const t0 = performance.now();
      let why: string | null = null;
      let answer: Action | null = null;
      try {
        const out = execFileSync(bin, [...args], {
          input: externalRequest(view, Math.floor(rng() * 2 ** 30)),
          timeout: timeoutMs,
          encoding: 'utf8',
          stdio: ['pipe', 'pipe', 'pipe'],
          maxBuffer: 1 << 20,
        });
        const words = out.trim().split(/\s+/).filter(Boolean);
        if (!words.every(isCard)) why = `malformed reply "${out.trim().slice(0, 40)}"`;
        else if (passing) {
          if (legalPass(view, words as Card[])) answer = { type: 'pass', cards: words as Card[] };
          else why = `illegal pass ${words.join(' ')}`;
        } else if (words.length === 1 && legal.includes(words[0] as Card)) answer = { type: 'play', card: words[0] as Card };
        else why = `illegal play ${words.join(' ')} (legal ${legal.join(' ')})`;
      } catch (e) {
        why = `process failed: ${String((e as Error).message).split('\n').slice(0, 2).join(' | ').slice(0, 200)}`;
      }
      record(id, passing ? 'pass' : 'play', performance.now() - t0, why);
      return answer ?? fallback;
    },
  };
}
