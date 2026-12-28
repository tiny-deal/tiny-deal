// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The champions' candidates (docs/notebook.md, entry 129; the owner's request, 2026-10-13): a heavyweight, the
 * best teacher for labelling, and a lightweight, the best phone player whose every move stays under the app's
 * watchdog. Both are alloys of the parts that earned their place in entry 128: PIMC-SolveNow2 (each imagined
 * deal's solve averaged as a chance) for the opening and the run-in, a Mecha for the middle game (its edge is in
 * tricks 5 to 8), and an exact end search to finish, Hard v4's for a phone and every deal from trick 11 for a
 * teacher.
 *
 * One builder for the league and for the app: the league takes them as they are (no clock, so they replay
 * exactly and their fingerprints hold); a slow device passes `limits`, and each part stops on its clock, as the
 * app's Hard v4 does (notebook 93).
 */
import { byMove, countAgent, ismctsAgent } from './agents';
import { COUNT, type CountOptions } from './countSearch';
import { ENDGAME_RACE, type EndgameOptions } from './endgame';
import { heuristicChoice } from './heuristic';
import { ISMCTS, type IsmctsOptions } from './ismcts';
import { count2Prices, solveNow2Prices } from './mecha';
import type { Agent } from './types';

/** Each part's clock, in milliseconds: the imagined deals' search, the tree, the end search. */
export interface Limits {
  pimc?: number;
  tree?: number;
  end?: number;
}

/**
 * The app's clocks on a slow phone: the imagined deals and the end search at most 1.5 s each, as Hard v4's end
 * search (notebook 94); the tree 2.5 s, a decision of its own (notebook 129's round 1 benched the trees at 1.5 s).
 * A decision stays under the watchdog's 4 s.
 */
export const PHONE_LIMITS: Limits = { pimc: 1500, tree: 2500, end: 1500 };

export interface Candidate {
  about: string;
  agent: Agent;
  fingerprintPairs: number;
}

/** `early` before trick `from`, `middle` from it until trick `to`, `late` from `to` on. */
const during = (early: Agent, middle: Agent, late: Agent, from: number, to: number) => byMove(byMove(early, middle, from), late, to);

/** Every candidate by its roster id, each part on its clock when `limits` are given. */
export function championCandidates(limits: Limits = {}): Record<string, Candidate> {
  const sn2: CountOptions = { ...COUNT, solveNow: true, solveNowChance: true, ...(limits.pimc === undefined ? {} : { timeLimitMs: limits.pimc }) };
  const clock = limits.end === undefined ? {} : { timeLimitMs: limits.end };
  const end2: EndgameOptions = { ...ENDGAME_RACE, worlds: 16, exhaustive: 16, depth: 2, ...clock };
  const end3: EndgameOptions = { ...ENDGAME_RACE, depth: 3, ...clock };
  const mecha = (prior: IsmctsOptions['prior'], iterations = ISMCTS.iterations, blind = false) =>
    ismctsAgent({
      ...ISMCTS,
      iterations,
      observer: 'multi',
      ...(blind ? { blind: true } : { leaf: (v) => heuristicChoice(v) }),
      prior,
      ...(limits.tree === undefined ? {} : { timeLimitMs: limits.tree }),
    });
  const byCount2 = { visits: 60, values: count2Prices };
  // SolveNow2's prices are on the clock too: they are a PIMC search of their own.
  const bySn2: IsmctsOptions['prior'] = { visits: 60, values: (v, cs, rng) => solveNow2Prices(v, cs, rng, limits.pimc) };
  const pimc = countAgent(sn2);
  const c = (about: string, agent: Agent, fingerprintPairs = 1): Candidate => ({ about, agent, fingerprintPairs });
  return {
    // The heavyweights.
    'solvenow@2/pimc+end3': c('PIMC(32, SolveNow2), then the exact end search over every deal for the last three building tricks.', countAgent(sn2, end3)),
    // Round 2: the end search from further out, affordable with SolveNow2 (trick 10: about 1 s a decision, at most
    // 6; trick 9: about 4 s, at most 19). The trick-9 ones keep one fingerprint pair, which is all the test's time
    // allows: against Random their cards there match their trick-11 twins', so their fingerprints do too, and drift
    // in the deeper search alone would not show.
    'solvenow@2/pimc+end4': c('PIMC(32, SolveNow2), then the exact end search over every deal for the last four building tricks.', countAgent(sn2, { ...end3, depth: 4 }), 3),
    'solvenow@2/pimc+end5': c('PIMC(32, SolveNow2), then the exact end search over every deal for the last five building tricks.', countAgent(sn2, { ...end3, depth: 5 })),
    'sn2/mecha5-8/end3': c('PIMC-SolveNow2-1 to trick 4, Mecha-Playout(Medium)-1+count2 for tricks 5–8, then PIMC-SolveNow2-1 with the exact end search from trick 11.', during(pimc, mecha(byCount2), countAgent(sn2, end3), 5, 9)),
    'sn2/mecha5-8+sn2/end3': c("As sn2/mecha5-8/end3, the Mecha seeded by PIMC-SolveNow2-1's price.", during(pimc, mecha(bySn2), countAgent(sn2, end3), 5, 9)),
    'sn2/mecha5-10+sn2/end3': c('As sn2/mecha5-8+sn2/end3, the Mecha on to trick 10.', during(pimc, mecha(bySn2), countAgent(sn2, end3), 5, 11)),
    'sn2/mecha5-8x4+sn2/end3': c('As sn2/mecha5-8+sn2/end3, the Mecha with 8,000 passes.', during(pimc, mecha(bySn2, 8000), countAgent(sn2, end3), 5, 9)),
    // Round 2 (notebook 130): the middle-game Mecha with the deeper end searches, and the heaviest tree over 5–10.
    'sn2/mecha5-9+sn2/end4': c("PIMC-SolveNow2-1 to trick 4, Mecha-Playout(Medium)-1 seeded by PIMC-SolveNow2-1's price for tricks 5–9, then PIMC-SolveNow2-1 with the exact end search from trick 10.", during(pimc, mecha(bySn2), countAgent(sn2, { ...end3, depth: 4 }), 5, 10), 2),
    'sn2/mecha5-8+sn2/end5': c("As sn2/mecha5-8+sn2/end3, the exact end search from trick 9.", during(pimc, mecha(bySn2), countAgent(sn2, { ...end3, depth: 5 }), 5, 9)),
    'sn2/mecha5-10x4+sn2/end3': c('As sn2/mecha5-10+sn2/end3, the Mecha with 8,000 passes.', during(pimc, mecha(bySn2, 8000), countAgent(sn2, end3), 5, 11)),
    // The lightweights.
    'solvenow@2/hard4': c("PIMC(32, SolveNow2), then Hard v4's end search over at most 16 deals for moves 12 and 13.", countAgent(sn2, end2)),
    'solvenow@2/hard4+w16': c("PIMC(16, SolveNow2), then Hard v4's end search.", countAgent({ ...sn2, worlds: 16 }, end2)),
    'sn2/mechabc5-8/hard4': c("PIMC-SolveNow2-1 to trick 4, Mecha-BlindCount-1+count2 for tricks 5–8, then PIMC-SolveNow2-1 with Hard v4's end search.", during(pimc, mecha(byCount2, ISMCTS.iterations, true), countAgent(sn2, end2), 5, 9)),
    'sn2/mechabc5-8+sn2/hard4': c("As sn2/mechabc5-8/hard4, the Mecha seeded by PIMC-SolveNow2-1's price.", during(pimc, mecha(bySn2, ISMCTS.iterations, true), countAgent(sn2, end2), 5, 9), 2),
    // Round 2: the full-size Medium Mecha, the one that helped the heavyweights, on a phone's longer tree clock; and a
    // half-size one in case the clock cuts it short.
    'sn2/mecha5-8/hard4': c("PIMC-SolveNow2-1 to trick 4, Mecha-Playout(Medium)-1+count2 for tricks 5–8, then PIMC-SolveNow2-1 with Hard v4's end search.", during(pimc, mecha(byCount2), countAgent(sn2, end2), 5, 9), 2),
    'sn2/mecha1000-5-8/hard4': c('As sn2/mecha5-8/hard4 with a half-size Mecha (1,000 passes, 30 virtual visits a card).', during(pimc, mecha({ visits: 30, values: count2Prices }, 1000), countAgent(sn2, end2), 5, 9), 2),
    'sn2/mecha500-5-8/hard4': c('As sn2/mechabc5-8/hard4 with a quarter-size Mecha-Playout(Medium)-1+count2 (500 passes, 15 virtual visits a card).', during(pimc, mecha({ visits: 15, values: count2Prices }, 500), countAgent(sn2, end2), 5, 9)),
  };
}
