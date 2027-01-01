// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * House rules, and a rules version, that travel in the game's own log (docs/decisions/0008-house-rules-in-the-log.md).
 *
 * A game is its seed, its first dealer and its actions (spec.ts). One played by anything but the rules every log has
 * meant so far opens with one more entry, written by the Dealer's client as it deals:
 *
 *     { type: 'rules', v: 1, set: { jack: false } }
 *
 * `set` holds only what differs from the default, and a game on every default at version 1 writes no entry at all, so
 * a log without one is, and stays, today's rules. Everything that holds a log (the room, a save, a record, the
 * worker's view) therefore carries the rules with no change of its own.
 *
 * A game declares its rules as data (`HouseRules`), its engine reads `state.rules`, and `withHouseRules` does the
 * rest to its spec. The entry never reaches the engine and isn't among its `actions`: the spec puts it in front of the
 * record, from the state's own rules.
 */
import type { GameSpec } from './spec';

export type RuleValue = string | number | boolean;

export interface HouseRule {
  /** Its name in the log, the address and `state.rules`. Never reused for something else. */
  readonly key: string;
  /** What the table calls it: *Wild cards*. */
  readonly label: string;
  /** A line under its name in the menu, where the choices' own words don't say enough, or somebody is owed the credit. */
  readonly note?: string;
  readonly choices: readonly { readonly value: RuleValue; readonly label: string }[];
  /** Choices no table offers any more. A log that names one is still played by it. */
  readonly retired?: readonly { readonly value: RuleValue; readonly label: string }[];
  /** What a log that doesn't mention it means. For good: to change it, change the version, and say the new one in `since`. */
  readonly default: RuleValue;
  /** A default changed by a later version of the rules: what a log of that version, or any after it, means by not mentioning it. */
  readonly since?: { readonly version: number; readonly default: RuleValue };
}

/** The choice a log names, offered still or not. */
const choiceOf = (rule: HouseRule, value: RuleValue | undefined) => [...rule.choices, ...(rule.retired ?? [])].find((c) => c.value === value);

/** What a rule is when nobody says: by a log of `version`, or in a new game. */
export const defaultOf = (rule: HouseRule, version = Infinity): RuleValue => (rule.since && version >= rule.since.version ? rule.since.default : rule.default);

export interface HouseRules {
  /** The versions of the rules this build can still play, oldest first; new games are dealt by the last. A log with no entry is 1. */
  readonly versions: readonly number[];
  readonly rules: readonly HouseRule[];
}

/** One game's rules: a value for every declared key, and `version` when it isn't 1. */
export type RuleSettings = Readonly<Record<string, RuleValue>>;

export interface RulesEntry {
  readonly type: 'rules';
  readonly v: number;
  readonly set: RuleSettings;
}

/** A log opens with rules this build does not know: a newer one wrote it. Refreshing is the way on. */
export class UnknownRules extends Error {}

export function isRulesEntry(action: unknown): action is RulesEntry {
  return typeof action === 'object' && action !== null && (action as { type?: unknown }).type === 'rules';
}

/** What an entry sets, every declared rule given a value. No entry is version 1's defaults. Throws `UnknownRules`. */
export function settingsOf(house: HouseRules | undefined, entry?: RulesEntry): RuleSettings {
  const settings: Record<string, RuleValue> = Object.fromEntries((house?.rules ?? []).map((r) => [r.key, defaultOf(r, entry?.v ?? 1)]));
  if (!entry) return settings;
  if (!house || !house.versions.includes(entry.v)) throw new UnknownRules(`rules version ${String(entry.v)} is not known here`);
  // Anything more would be lost when the entry is written back, and the log would never agree with the room's.
  if (Object.keys(entry).some((k) => k !== 'type' && k !== 'v' && k !== 'set')) throw new UnknownRules('a rules entry that says more than this build reads');
  if (typeof entry.set !== 'object' || entry.set === null) throw new UnknownRules('a rules entry with no settings');
  for (const [key, value] of Object.entries(entry.set)) {
    const rule = house.rules.find((r) => r.key === key);
    // An entry names only what differs, so one rule set has one entry and every client's log agrees with the room's.
    if (!rule || value === defaultOf(rule, entry.v) || !choiceOf(rule, value)) throw new UnknownRules(`the rule ${key}: ${String(value)} is not known here`);
    settings[key] = value;
  }
  if (entry.v !== 1) settings.version = entry.v;
  else if (Object.keys(entry.set).length === 0) throw new UnknownRules('a rules entry that sets nothing');
  return settings;
}

/** The entry that says these settings, or null when a log without one already means them. */
export function entryOf(house: HouseRules, settings: RuleSettings): RulesEntry | null {
  const v = typeof settings.version === 'number' ? settings.version : 1;
  const set = Object.fromEntries(house.rules.filter((r) => settings[r.key] !== undefined && settings[r.key] !== defaultOf(r, v)).map((r) => [r.key, settings[r.key]!]));
  return v === 1 && Object.keys(set).length === 0 ? null : { type: 'rules', v, set };
}

/** The entry a new game opens with when its Dealer chose `chosen`: the newest version, or null for today's rules. */
export function entryToDeal(house: HouseRules, chosen: RuleSettings): RulesEntry | null {
  const version = house.versions[house.versions.length - 1] ?? 1;
  return entryOf(house, version === 1 ? chosen : { ...chosen, version });
}

/** Every house rule at each of its choices, one away from the defaults at a time, and all of them away at once; the defaults first. */
export function variants(house: HouseRules | undefined): RuleSettings[] {
  if (!house?.rules.length) return [{}];
  const away = house.rules.map((r) => ({ key: r.key, values: r.choices.map((c) => c.value).filter((v) => v !== defaultOf(r)) }));
  const each = away.flatMap(({ key, values }) => values.map((v) => ({ [key]: v })));
  return away.length > 1 ? [{}, ...each, Object.fromEntries(away.map(({ key, values }) => [key, values[0]!]))] : [{}, ...each];
}

/** A log's rules, and the actions the engine plays. Throws `UnknownRules`. */
export function openLog(house: HouseRules | undefined, log: readonly unknown[]): { settings: RuleSettings; actions: readonly unknown[] } {
  const first = log[0];
  return isRulesEntry(first) ? { settings: settingsOf(house, first), actions: log.slice(1) } : { settings: settingsOf(house), actions: log };
}

/** Whether this build can play a game whose log opens with `first`. */
export function knowsRules(house: HouseRules | undefined, first: unknown): boolean {
  if (!isRulesEntry(first)) return true;
  try {
    settingsOf(house, first);
    return true;
  } catch {
    return false;
  }
}

/** The rules a game is played by that aren't the default, in words: *Wild cards: none*. */
export function rulesInWords(house: HouseRules | undefined, first: unknown): string[] {
  if (!house || !isRulesEntry(first) || !knowsRules(house, first)) return [];
  return house.rules.flatMap((r) => {
    const choice = choiceOf(r, first.set[r.key]);
    return choice ? [`${r.label}: ${choice.label}`] : [];
  });
}

/**
 * A game's spec with its house rules read from the log. `newGame` deals by the settings; `of` reads them back off a
 * state (its `rules`). The entry is only ever the first action: it re-deals the untouched game by its rules.
 */
export function withHouseRules<State, Action, Spec extends GameSpec<State, Action>>(
  spec: Spec & GameSpec<State, Action>,
  house: HouseRules,
  newGame: (seed: number, dealer: number, settings: RuleSettings) => State,
  of: (state: State) => RuleSettings,
): Spec {
  const record = (state: State) => {
    const r = spec.record(state);
    const entry = entryOf(house, of(state));
    return entry ? { ...r, actions: [entry as Action, ...r.actions] } : r;
  };
  const apply = (state: State, action: Action): State => {
    if (!isRulesEntry(action)) return spec.apply(state, action);
    const r = record(state);
    if (r.actions.length > 0) throw new Error('the rules are set before anything is played');
    return newGame(r.seed, r.dealer, settingsOf(house, action));
  };
  return {
    ...spec,
    house,
    apply,
    record,
    // Dealt by its rules from the start: how many sit at the table may be one of them, and the first dealer any of those.
    replay: (r) => {
      const [first, ...rest] = r.actions;
      return isRulesEntry(first) ? rest.reduce(apply, newGame(r.seed, r.dealer, settingsOf(house, first))) : spec.replay(r);
    },
  };
}
