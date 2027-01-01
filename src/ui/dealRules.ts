// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The house rules a table deals by (docs/architecture.md, *House rules*). They are chosen on the game's screen
 * (RulesSheet.tsx) and its room keeps them; a table this tab opens starts with yours (myRules.ts), then those its address asks for:
 * `?rules=jack:off`, `?rules=wild:none`, several with commas. The address's are kept for the tab, since a table changes
 * the address as it goes; `?rules=` on its own clears them. Never read on the released site: there, rules are chosen at the
 * table.
 */
import { defaultOf, entryToDeal, isRulesEntry, rulesInWords, variants, type HouseRule, type RulesEntry, type RuleValue } from '../engine/houseRules';
import { HOUSE } from '../engine/specs';
import { PACE_RULE } from '../rooms/pace';
import { SEATS_RULE, type GameKey, type GameView, type TableRuleSet } from '../rooms/protocol';
import { canonical } from '../rooms/sync';
import { APP_CHANNEL } from '../version';
import { DEMO, demo, rulesTurn } from './demo/mode';
import { loadMyRules } from './myRules';
import { STAGE } from './stage';

const KEY = 'whimsy-whist:rules';

function read(): string {
  if (APP_CHANNEL === 'prod' || STAGE !== null) return '';
  try {
    const given = new URLSearchParams(location.search).get('rules');
    if (given === null) return sessionStorage.getItem(KEY) ?? '';
    if (given === '') sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, given);
    return given;
  } catch {
    // No address or no storage (a test, a worker, a locked-down browser): today's rules.
    return '';
  }
}

const ASKED = read();
/** The address itself names rules, this load: it asks for a game by them, not only for the next one dealt. */
const NAMED = (() => {
  try {
    return APP_CHANNEL !== 'prod' && STAGE === null && new URLSearchParams(location.search).has('rules');
  } catch {
    return false;
  }
})();

/** Everything a table may choose about a game: the rules it declares, then the table's own pace (which only a table with other people at it has a use for). */
export function tableRules(game: GameKey): readonly HouseRule[] {
  return [...(HOUSE[game]?.rules ?? []), PACE_RULE];
}

/** What an address asks of one game: each rule by its key, each choice by its value or its label. The rest is ignored. */
export function rulesAsked(rules: readonly HouseRule[], asked: string): Record<string, RuleValue> {
  const out: Record<string, RuleValue> = {};
  for (const part of asked.split(',')) {
    const [key, said = ''] = part.split(':').map((x) => x.trim().toLowerCase());
    const rule = rules.find((r) => r.key === key);
    if (!rule) continue;
    const choice = rule.choices.find((c) => String(c.value).toLowerCase() === said || c.label.toLowerCase() === said);
    if (choice) out[rule.key] = choice.value;
    else console.warn(`tiny-deal: ${key} has no choice "${said}" (${rule.choices.map((c) => c.label).join(', ')})`);
  }
  return out;
}

/** `?demo&rules=each`: the demo deals by each of a game's rules in turn. */
const EACH = DEMO && ASKED.trim().toLowerCase() === 'each';

/** The rules the address asks for: what a table this tab opens starts with. */
export function askedRules(game: GameKey): Record<string, RuleValue> {
  if (EACH) {
    const all = variants(HOUSE[game]);
    return { ...all[rulesTurn(demo(), all.length)] };
  }
  return rulesAsked(tableRules(game), ASKED);
}

/** What a game or a table you start begins with: your house rules (myRules.ts), under whatever the address asks for. */
export function startingRules(game: GameKey): Record<string, RuleValue> {
  return { ...(STAGE !== null ? {} : loadMyRules(game)), ...askedRules(game) };
}

/** What the demo's panel offers of a game's rules: each in turn, then each by itself, in words, as `?rules=` asks for it. Empty for a game with none. */
export function rulesOffered(game: GameKey): { label: string; ask: string; on: boolean }[] {
  const house = HOUSE[game];
  if (!house) return [];
  const now = canonical(askedRules(game));
  return [
    { label: 'Each in turn', ask: 'each', on: EACH },
    ...variants(house).map((set) => ({
      label: rulesInWords(house, entryToDeal(house, set)).join(', ') || 'As usual',
      ask: Object.entries(set).map(([key, value]) => `${key}:${String(value)}`).join(','),
      on: !EACH && canonical(set) === now,
    })),
  ];
}

/** The rules the address or the demo asks of this game that aren't the usual, in a few words: *One card*, *5 seats*. */
export function askedInWords(game: GameKey): string {
  const asked = askedRules(game);
  return (HOUSE[game]?.rules ?? []).flatMap((r) => (asked[r.key] === undefined || asked[r.key] === defaultOf(r) ? [] : [`${r.choices.find((c) => c.value === asked[r.key])!.label}${r.key === SEATS_RULE ? ' seats' : ''}`])).join(', ');
}

/** Every rule a table may choose for a game, at the value the table has chosen or its own. What this build doesn't know is left out. */
export function rulesOf(game: GameKey, chosen: TableRuleSet | undefined): Record<string, RuleValue> {
  const rules = tableRules(game);
  return Object.fromEntries(rules.map((r) => [r.key, r.choices.find((c) => c.value === chosen?.[r.key])?.value ?? defaultOf(r)]));
}

/** One rule at one value, in words: *Play to: 100*. Null for one this build doesn't know. */
export function ruleSaid(game: GameKey, key: string, value: RuleValue): string | null {
  const rule = tableRules(game).find((r) => r.key === key);
  const choice = rule?.choices.find((c) => c.value === value);
  return choice ? `${rule!.label}: ${choice.label}` : null;
}

/** The rules a drawn game is dealt by. How many sit is what the room seated, whatever its rules say: a server from before the rule seats the usual number. */
export function rulesDrawn(game: Pick<GameView, 'game' | 'rules' | 'seats'>): TableRuleSet {
  return tableRules(game.game).some((r) => r.key === SEATS_RULE) ? { ...game.rules, [SEATS_RULE]: game.seats.length } : game.rules;
}

/** The entry a game opens with, dealt by the table's rules, or null for today's. */
export function rulesToDeal(game: GameKey, chosen: TableRuleSet | undefined): RulesEntry | null {
  const house = HOUSE[game];
  return house ? entryToDeal(house, rulesOf(game, chosen)) : null;
}

/**
 * Whether an unfinished game gives way to a new one by the rules asked for: when the address names rules it isn't
 * played by, or when nothing of it has been dealt. Otherwise it is resumed, by its own.
 */
export function givesWay(actions: readonly unknown[], entry: RulesEntry | null, named: boolean = NAMED || EACH): boolean {
  if (!named && actions.length > 0) return false;
  const own = isRulesEntry(actions[0]) ? actions[0] : null;
  return canonical(own) !== canonical(entry);
}
