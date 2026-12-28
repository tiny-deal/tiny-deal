// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What each engine on Oh Sh*t's roster is (src/league/ohSht.ts): the same scheme as German Whist's (taxonomy.ts),
 * Search(Eval), in a file of its own because ids repeat between games.
 *
 * Pure data, imported by the lab's digest. An id this file does not know gets a fallback row rather than an error,
 * so a new agent can never take the digest down; taxonomyOhSht.test.ts holds every roster id to an entry.
 */
import { notation, type Taxonomy } from './taxonomy';

const row = (kind: Taxonomy['kind'], search: string, evaluation: string, scoring: Taxonomy['scoring'], variant?: string): Taxonomy => ({ kind, search, evaluation, scoring, ...(variant ? { variant } : {}) });

/** Oh Sh*t's roster, by id. */
const ROWS: Record<string, Taxonomy> = {
  'random@1': row('engine', 'Bare', 'Random', 'Rules'),
  'chart@1': row('engine', 'Bare', 'Chart', 'Rules', 'bids by the count, plays by the policy'),
  'easy@1': row('engine', 'PIMC', 'Policy playouts', 'Rules', "the shared engine at Oh Sh*t's Easy preset: bids by the count, 2 uninformed deals a card, slips 3"),
  'medium@1': row('engine', 'PIMC', 'Policy playouts', 'Rules', "the shared engine at Oh Sh*t's Medium preset: 12 deals a bid, 8 a card, informed, slips 1"),
  'hard@1': row('engine', 'PIMC', 'Policy playouts', 'Rules', "the shared engine at Oh Sh*t's Hard preset: 48 deals a bid, 32 a card, informed"),
  'beat@1': row('engine', 'PIMC', 'Policy playouts', 'Rules', "hard@1 on the app's clock, at a 4× slower phone's speed"),
};

/** Whether this file classifies the id itself (rather than the fallback). */
export const ohShtKnown = (id: string): boolean => id in ROWS;

/** What an Oh Sh*t engine is; an unknown id is an engine of unknown search and evaluation. */
export function taxonomyOhSht(id: string): Taxonomy {
  return ROWS[id] ?? row('engine', 'unknown', 'unknown', 'Rules');
}

/** The algorithm in the owner's notation; an unknown id's is the id. */
export function notationOhSht(id: string): string {
  return ohShtKnown(id) ? notation(ROWS[id]!) : id;
}
