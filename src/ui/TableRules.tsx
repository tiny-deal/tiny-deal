// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The table's rules, on the table at seating (the owner, 2026-12-22): what this game may be played by, each a tap away,
 * so people try them. Whoever is playing may change any of them until the table deals (anarchy), and a change clears
 * everyone's Ready (rooms.ts); a watcher only reads them.
 *
 * Said in words on the felt, as an AI's level is: a rule's name over its value, and a tap for the next one. Five fit the
 * smallest phone.
 */
import { useEffect, useState } from 'react';
import { defaultOf, type HouseRule, type RuleValue } from '../engine/houseRules';
import { SEATS_RULE, type GameKey, type TableRuleSet } from '../rooms/protocol';
import { PACE_RULE } from '../rooms/pace';
import { rulesOf, tableRules } from './dealRules';

export function TableRules({ game, chosen, seats, seated, paced, onChoose }: { game: GameKey; chosen: TableRuleSet | undefined; /** The chairs out now, and how many people are in them: a table never has fewer seats than players. */ seats: number; seated: number; /** A table others can sit at, whose turns have a time limit: its pace is one of its rules. */ paced: boolean; onChoose?(key: string, value: RuleValue): void }) {
  // What you tapped shows at once, and so the next tap goes on from it; what the table says then takes over.
  const [tapped, setTapped] = useState<Record<string, RuleValue>>({});
  useEffect(() => {
    if (Object.keys(tapped).length === 0) return;
    const t = window.setTimeout(() => setTapped({}), 2500);
    return () => window.clearTimeout(t);
  }, [tapped]);
  const canChange = onChoose !== undefined;
  const rules = tableRules(game).filter((r) => paced || r.key !== PACE_RULE.key);
  if (rules.length === 0) return null;
  // The chairs are the room's to count.
  const standing: Record<string, RuleValue> = { ...rulesOf(game, chosen), [SEATS_RULE]: seats };
  const valueOf = (r: HouseRule) => tapped[r.key] ?? standing[r.key] ?? defaultOf(r);
  const set = (r: HouseRule, value: RuleValue) => {
    setTapped((t) => ({ ...t, [r.key]: value }));
    onChoose?.(r.key, value);
  };
  return (
    <div className="trules" role="group" aria-label="Table rules">
      {rules.map((r) => {
        const at = r.choices.findIndex((c) => c.value === valueOf(r));
        // The next choice round that everyone can sit down to.
        const after = r.choices.map((_, i) => r.choices[(at + 1 + i) % r.choices.length]!).find((c) => r.key !== SEATS_RULE || Number(c.value) >= seated) ?? r.choices[at]!;
        return (
          <button
            key={r.key}
            type="button"
            className="trules__rule"
            disabled={!canChange || after === r.choices[at]}
            aria-label={`${r.label}: ${r.choices[at]!.label}. ${after === r.choices[at] ? 'As few as can sit here now.' : 'Tap for the next choice.'}`}
            onClick={() => set(r, after.value)}
          >
            <span className="trules__label">{r.label}</span>
            <span className="trules__value">
              {/* Every choice in one cell, so the widest holds the width (rule 1). */}
              {r.choices.map((c, i) => (
                <span key={c.label} className={i === at ? undefined : 'trules__off'}>
                  {c.label}
                </span>
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );
}
