// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What each engine on Hearts' roster is (src/league/hearts.ts): the same scheme as German Whist's (taxonomy.ts),
 * Search(Eval), in a file of its own because ids repeat between games (`hard@1` is a different player in each).
 * Both Hearts leagues, `hearts` (the house rules) and `hearts-standard`, share one roster, so one table.
 *
 * Pure data, imported by the lab's digest. An id this file does not know (a new agent, not yet classified) gets a
 * fallback row rather than an error, so a new agent can never take the digest down; taxonomyHearts.test.ts holds
 * every roster id to an entry of its own, so it is classified when it is added all the same.
 */
import { notation, type Taxonomy } from './taxonomy';

const row = (kind: Taxonomy['kind'], search: string, evaluation: string, scoring: Taxonomy['scoring'], variant?: string): Taxonomy => ({ kind, search, evaluation, scoring, ...(variant ? { variant } : {}) });

/** Hearts' roster, by id. */
const ROWS: Record<string, Taxonomy> = {
  'random@1': row('engine', 'Bare', 'Random', 'Rules'),
  'easy@1': row('engine', 'Bare', 'Heuristic', 'Rules', 'noisy'),
  'medium@1': row('engine', 'PIMC', 'Heuristic playouts', 'Rules', '8 worlds'),
  'hard@1': row('engine', 'PIMC', 'Heuristic playouts', 'Rules', '24 worlds, exact endgame, simulated pass'),
  'hard@1/informed': row('engine', 'PIMC', 'Heuristic playouts', 'Rules', '24 informed worlds, exact endgame, simulated pass'),
  'engine@1': row('engine', 'PIMC', 'Heuristic playouts', 'Rules', "the shared engine at Hearts' Hard preset: hard@1/informed re-expressed"),
  'medium@2': row('engine', 'PIMC', 'Heuristic playouts', 'Rules', "the shared engine at Hearts' Medium preset: 6 informed worlds, passes by the heuristic, no exact end, slips 0.5"),
  'easy@2': row('engine', 'PIMC', 'Heuristic playouts', 'Rules', "the shared engine at Hearts' Easy preset: 2 uninformed worlds, passes by the heuristic, no exact end, slips 3"),
  'hnet@1': row('engine', 'Network', 'Hearts DMC', 'Rules', 'iteration 1, points head'),
  'hnet@1+match': row('engine', 'Network', 'Hearts DMC', 'Rules', 'iteration 1, points and match heads'),
  'hnet@2': row('engine', 'Network', 'distilled from Hard', 'Rules', 'iteration 2, 512-512-256'),
  'hnet-s@2': row('engine', 'Network', 'distilled from Hard', 'Rules', 'iteration 2, 128-128'),
  'hsearch@2': row('engine', 'PIMC', 'Network playouts', 'Rules', '16 informed worlds, hnet-s@2 in every seat'),
  'hsearch@2b': row('engine', 'PIMC', 'Network playouts', 'Rules', '8 informed worlds, hnet@2 in every seat'),
  'hsearch@2+match': row('engine', 'PIMC', 'Network playouts', 'Rules', '16 informed worlds, hnet-s@2, plays for the match'),
  'hnet-s@3': row('engine', 'Network', 'distilled from hsearch@2', 'Rules', 'iteration 3, 128-128'),
  'hsearch@3': row('engine', 'PIMC', 'Network playouts', 'Rules', '16 informed worlds, hnet-s@3 in every seat'),
  'beat@1': row('engine', 'PIMC', 'Network playouts', 'Rules', "hsearch@3 on the app's clock, at a 4× slower phone's speed"),
  'hard@2': row('engine', 'PIMC', 'Network playouts', 'Rules', '128 informed worlds, hnet@4 in every seat, exact last four tricks'),
  'medium@3': row('engine', 'PIMC', 'Network playouts', 'Rules', 'hard@2 with fewer worlds, forgetting some cards, its values jittered'),
  'easy@3': row('engine', 'PIMC', 'Network playouts', 'Rules', 'hard@2 with fewer worlds, forgetting all but the big cards, its values jittered more'),
  'medium@4': row('engine', 'PIMC', 'Network playouts', 'Rules', 'medium@3, its values jittered twice as much'),
  'easy@4': row('engine', 'PIMC', 'Network playouts', 'Rules', 'easy@3, its values jittered about twice as much'),
  xinxin: row('engine', 'PIMC', 'UCT', 'Rules', "Sturtevant's xinxin, outside the repository"),
};

/** Whether this file classifies the id itself (rather than the fallback). */
export const heartsKnown = (id: string): boolean => id in ROWS;

/** What a Hearts engine is; an unknown id is an engine of unknown search and evaluation. */
export function taxonomyHearts(id: string): Taxonomy {
  return ROWS[id] ?? row('engine', 'unknown', 'unknown', 'Rules');
}

/** The algorithm in the owner's notation; an unknown id's is the id. */
export function notationHearts(id: string): string {
  return heartsKnown(id) ? notation(ROWS[id]!) : id;
}
