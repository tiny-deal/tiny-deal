// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What each engine on Schnapsen's roster is (src/league/schnapsen.ts): the same scheme as German Whist's
 * (taxonomy.ts), Search(Eval), in a file of its own because ids repeat between games.
 *
 * Pure data, imported by the lab's digest. An id this file does not know gets a fallback row rather than an error,
 * so a new agent can never take the digest down; taxonomySchnapsen.test.ts holds every roster id to an entry.
 */
import { notation, type Taxonomy } from './taxonomy';

const row = (kind: Taxonomy['kind'], search: string, evaluation: string, scoring: Taxonomy['scoring'], variant?: string): Taxonomy => ({ kind, search, evaluation, scoring, ...(variant ? { variant } : {}) });

/** Schnapsen's roster, by id. */
const ROWS: Record<string, Taxonomy> = {
  'random@1': row('engine', 'Bare', 'Random', 'Rules'),
  'chart@1': row('engine', 'Bare', 'Chart', 'Rules'),
  'easy@1': row('engine', 'Bare', 'Heuristic', 'Rules', 'noisy, shy'),
  'medium@1': row('engine', 'Bare', 'Heuristic', 'Rules'),
  'hard@1': row('engine', 'Bare', 'Heuristic', 'Rules', 'closes on a lighter lead'),
  'engine@1': row('engine', 'PIMC', 'Heuristic playouts', 'Rules', "the shared engine at Schnapsen's Hard preset: 32 deals an action"),
  'medium@2': row('engine', 'PIMC', 'Heuristic playouts', 'Rules', "the shared engine at Schnapsen's Medium preset: 6 informed deals an action, closing and the exchange by the heuristic, slips 0.75"),
  'easy@2': row('engine', 'PIMC', 'Heuristic playouts', 'Rules', "the shared engine at Schnapsen's Easy preset: 2 uninformed deals an action, closing and the exchange by the heuristic, slips 1.15"),
};

/** Whether this file classifies the id itself (rather than the fallback). */
export const schnapsenKnown = (id: string): boolean => id in ROWS;

/** What a Schnapsen engine is; an unknown id is an engine of unknown search and evaluation. */
export function taxonomySchnapsen(id: string): Taxonomy {
  return ROWS[id] ?? row('engine', 'unknown', 'unknown', 'Rules');
}

/** The algorithm in the owner's notation; an unknown id's is the id. */
export function notationSchnapsen(id: string): string {
  return schnapsenKnown(id) ? notation(ROWS[id]!) : id;
}
