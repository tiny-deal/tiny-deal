// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * *My house rules* (ADR 0023): how you like each game played, kept in this browser, one set per game. A game you start,
 * and a table you open, begins with a copy of them. Nothing at a shared table ever writes here: what is changed there is
 * that table's.
 *
 * Only what differs from the game's usual is kept, so a rule you never touched follows the game if its usual changes. The
 * pace isn't kept: it is a shared table's, and means nothing alone.
 */
import { defaultOf, type HouseRule, type RuleValue } from '../engine/houseRules';
import { HOUSE } from '../engine/specs';
import { DEMO } from './demo/mode';
import type { GameKey, TableRuleSet } from '../rooms/protocol';

const KEY = 'whimsy-whist:my-rules:v1';
/** A demo's own are its tab's, so nothing it sets is ever yours. */
const kept = (): Storage => (DEMO ? sessionStorage : localStorage);

/** The part of `set` that is worth keeping: rules this build knows, at a choice still offered, that aren't the usual. */
export function unusual(rules: readonly HouseRule[], set: unknown): Record<string, RuleValue> {
  if (typeof set !== 'object' || set === null) return {};
  const given = set as Record<string, unknown>;
  return Object.fromEntries(rules.flatMap((r) => r.choices.filter((c) => c.value === given[r.key] && c.value !== defaultOf(r)).map((c) => [r.key, c.value])));
}

function readAll(): Record<string, unknown> {
  try {
    const all: unknown = JSON.parse(kept().getItem(KEY) ?? '{}');
    return typeof all === 'object' && all !== null ? (all as Record<string, unknown>) : {};
  } catch {
    // No storage, or something else's: the usual rules.
    return {};
  }
}

/** Your house rules for `game`: what differs from the usual. */
export function loadMyRules(game: GameKey): Record<string, RuleValue> {
  return unusual(HOUSE[game]?.rules ?? [], readAll()[game]);
}

/** Make `set` your house rules for `game`, all of them. */
export function saveMyRules(game: GameKey, set: TableRuleSet): void {
  try {
    kept().setItem(KEY, JSON.stringify({ ...readAll(), [game]: unusual(HOUSE[game]?.rules ?? [], set) }));
  } catch {
    // Private mode: they last as long as this table does.
  }
}
