// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The rules menu (ADR 0023): every rule a game may be played by, one under another, as many as there are. It scrolls, so
 * the game's screen need only hold its button and never says what the rules are.
 *
 * The same list serves two things, told apart by its title. Alone it is *My house rules*: what you set stays
 * set, for this game, in this browser. At a table others can reach it is *Table Rules*: anyone at the table may change
 * any of them until it deals (anarchy, ADR 0010), each says who last did, and none of it touches your own.
 */
import { useEffect, useState } from 'react';
import { defaultOf, type HouseRule, type RuleValue } from '../engine/houseRules';
import { SEATS_RULE, type GameKey, type RoomView } from '../rooms/protocol';
import { PACE_RULE } from '../rooms/pace';
import { SuitedText } from './CardView';
import { rulesOf, tableRules } from './dealRules';

/** The rules this screen offers: a table's pace only where somebody could be kept waiting. */
export const rulesOffered = (game: GameKey, real: boolean): readonly HouseRule[] => tableRules(game).filter((r) => real || r.key !== PACE_RULE.key);

export function RulesSheet({ view, you, real, seated, seats, paused, onChoose }: {
  view: RoomView;
  you: number;
  /** A table others can reach. */
  real: boolean;
  /** How many people are in a chair: a table never has fewer seats than players. */
  seated: number;
  /** The chairs out now, which are the room's to count. */
  seats: number;
  /** An unfinished game waits, dealt by rules of its own. */
  paused: boolean;
  /** Missing when you can't: players only. */
  onChoose?(key: string, value: RuleValue): void;
}) {
  const game = view.statusQuo;
  // What you tapped shows at once; what the table says then takes over.
  const [tapped, setTapped] = useState<Record<string, RuleValue>>({});
  useEffect(() => {
    if (Object.keys(tapped).length === 0) return;
    const t = window.setTimeout(() => setTapped({}), 2500);
    return () => window.clearTimeout(t);
  }, [tapped]);
  const standing: Record<string, RuleValue> = { ...rulesOf(game, view.rules), [SEATS_RULE]: seats, ...tapped };
  const who = (key: string, choice: string): string | null => {
    const by = real ? view.ruleBy?.[key] : undefined;
    if (by === undefined) return null;
    const name = by === you ? 'You' : view.people.find((p) => p.id === by)?.name || 'Someone';
    return /^(on|off)$/i.test(choice) ? `${name} turned it ${choice.toLowerCase()}` : `${name} set it to ${choice}`;
  };
  return (
    <div className="rules">
      <p className="rules__scope">{real ? 'Anyone at the table can change these.' : 'Used whenever you play, and when you open a table.'}</p>
      <ul className="rules__list">
        {rulesOffered(game, real).map((r) => {
          const value = standing[r.key] ?? defaultOf(r);
          const now = r.choices.find((c) => c.value === value) ?? r.choices[0]!;
          return (
            <li key={r.key} className="rules__rule" data-rule={r.key}>
              <span className="rules__label">
                <SuitedText text={r.label} />
              </span>
              {/* Its line is always held where there may be one, so news moves nothing (rule 1). */}
              {real && <span className="rules__who">{who(r.key, now.label)}</span>}
              {r.note && <span className="rules__note">{r.note}</span>}
              <span className="rules__choices" role="radiogroup" aria-label={r.label}>
                {r.choices.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    role="radio"
                    aria-checked={c === now}
                    className={`rules__choice ${c === now ? 'rules__choice--on' : ''}`}
                    disabled={!onChoose || (r.key === SEATS_RULE && Number(c.value) < seated)}
                    onClick={() => {
                      if (c === now) return;
                      setTapped((t) => ({ ...t, [r.key]: c.value }));
                      onChoose?.(r.key, c.value);
                    }}
                  >
                    {c.label.charAt(0).toUpperCase() + c.label.slice(1)}
                  </button>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      {!real && paused && <p className="rules__scope">Your unfinished game keeps the rules it was dealt by.</p>}
    </div>
  );
}
