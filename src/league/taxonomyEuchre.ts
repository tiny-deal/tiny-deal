// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What each engine on Euchre's roster is (src/league/euchre.ts): the same
 * scheme as German Whist's (taxonomy.ts), Search(Eval), in a file of its own
 * because ids repeat between games (`hard@1` is a different player in each)
 * and the two rosters are classified apart.
 *
 * Pure data, imported by the lab's digest. An id this file does not know
 * (a new agent, not yet classified) gets a fallback row rather than an error,
 * so a new agent can never take the digest down; taxonomyEuchre.test.ts
 * holds every roster id to an entry of its own, so it is classified when it
 * is added all the same.
 */
import { notation, type Taxonomy } from './taxonomy';

const row = (kind: Taxonomy['kind'], search: string, evaluation: string, scoring: Taxonomy['scoring'], variant?: string): Taxonomy => ({ kind, search, evaluation, scoring, ...(variant ? { variant } : {}) });

/** Euchre's roster, by id. */
const ROWS: Record<string, Taxonomy> = {
  'random@1': row('engine', 'Bare', 'Random', 'Rules'),
  'easy@1': row('engine', 'Bare', 'Heuristic', 'Rules', 'noisy'),
  'medium@1': row('engine', 'PIMC', 'Solve', 'Solve', '8 worlds'),
  'hard@1': row('engine', 'PIMC', 'Solve', 'Solve', '24 worlds a bid, 32 a card'),
  'engine@1': row('engine', 'PIMC', 'Solve', 'Solve', "the shared engine at Euchre's Hard preset: hard@1 re-expressed"),
  'beat@1': row('engine', 'PIMC', 'Solve', 'Solve', "engine@1 on the app's clock, at a 4× slower phone's speed"),
  'medium@2': row('engine', 'PIMC', 'Solve', 'Solve', "the shared engine at Euchre's Medium preset: 8 worlds a bid, 6 a card, slips 0.05"),
  'easy@2': row('engine', 'PIMC', 'Solve', 'Solve', "the shared engine at Euchre's Easy preset: calls by a point count; 2 worlds a card that forget voids, slips 0.2"),
  'elnet@1': row('engine', 'Network', 'euchre-lab DMC', 'Rules', 'points head'),
  'elnet+match@1': row('engine', 'Network', 'euchre-lab DMC', 'Rules', 'score-aware'),
  'elnet+search@1': row('engine', 'Network + search', 'euchre-lab DMC', 'Rules', 'score-aware; 16 consistent deals played out by the network at close card plays'),
  'elnet+match+conv@1': row('engine', 'Network', 'euchre-lab DMC', 'Rules', 'score-aware; keeps two human conventions'),
  'student256@1': row('engine', 'Network', 'distilled from euchre-lab', 'Rules', '256×256, points'),
  'hard@2/i8': row('engine', 'Network', 'euchre-lab DMC', 'Rules', 'hard@2, int8 weights'),
  'hard@2': row('engine', 'Network', 'euchre-lab DMC', 'Rules', 'score-aware; two conventions; lay-down loners'),
};

/** Whether this file classifies the id itself (rather than the fallback). */
export const euchreKnown = (id: string): boolean => id in ROWS;

/** What a Euchre engine is; an unknown id is an engine of unknown search and evaluation. */
export function taxonomyEuchre(id: string): Taxonomy {
  return ROWS[id] ?? row('engine', 'unknown', 'unknown', 'Rules');
}

/** The algorithm in the owner's notation; an unknown id's is the id. */
export function notationEuchre(id: string): string {
  return euchreKnown(id) ? notation(ROWS[id]!) : id;
}
