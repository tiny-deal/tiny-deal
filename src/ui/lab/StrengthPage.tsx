// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * How strong the AIs are, and the people who play them: `/strength` on the pre-release site (docs/lab-dashboard.md,
 * Strength). One ranking a game, strongest first: every row a dot and its 95% range on one scale shared by the whole
 * page, where each game's first Medium is 1000, and next to no words. Reads /lab/strength.json; writes and sends nothing.
 */
import { useEffect, useState } from 'react';
import { fetchUsage, playerName, type Names } from './usage';
import { fetchStrength, type Strength, type StrengthGame } from './strength';

const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const GRID = 250;

interface Axis {
  lo: number;
  hi: number;
}
/** The scale every game shares: wide enough for every dot, in steps of 250; a range that runs past it is cut, with an arrow. */
function axisOf(games: readonly StrengthGame[]): Axis {
  const dots = games.flatMap((g) => [...g.levels, ...g.outside, ...(g.everyone ? [g.everyone] : []), ...(g.you ? [g.you] : []), ...g.players].flatMap((r) => (r.elo === null ? [] : [r.elo])));
  return { lo: Math.min(750, Math.floor((Math.min(...dots) - 60) / GRID) * GRID), hi: Math.max(1250, Math.ceil((Math.max(...dots) + 60) / GRID) * GRID) };
}
const at = (x: number, { lo, hi }: Axis) => `${Math.min(100, Math.max(0, ((x - lo) / (hi - lo)) * 100))}%`;

interface Row {
  kind: 'level' | 'outside' | 'everyone' | 'player' | 'you';
  label: string;
  /** Beside the name: where a level is, when the two sites differ, or how many hands place a person. */
  tag?: string;
  elo: number | null;
  range: [number, number] | null;
  /** Not on the live site yet: its dot is a ring. */
  ring?: boolean;
}

const GROUP = { top: 'Top', middle: 'Middle', bottom: 'Bottom', all: 'Player' } as const;

/** Players' numbers by the `ref` of their rows, and the names some have. */
interface Players {
  numbers: Readonly<Record<string, number>>;
  names?: Names;
}
/** Everybody in a game, strongest first; whoever has no number yet comes last. */
function ranking(g: StrengthGame, { numbers, names }: Players): Row[] {
  const seen: Partial<Record<string, number>> = {};
  const rows: Row[] = [
    ...g.levels.map((r): Row => ({ kind: 'level', label: r.label, tag: !g.offered || r.where === 'both' ? undefined : r.where === 'pre' ? 'pre-release' : 'live', elo: r.elo, range: r.range, ring: r.where === 'pre' })),
    ...g.outside.map((r): Row => ({ kind: 'outside', label: r.label, elo: r.elo, range: r.range })),
    ...(g.everyone ? [{ kind: 'everyone', label: 'Everyone', tag: `${g.people.hands} hands`, ...g.everyone } satisfies Row] : []),
    ...(g.you?.elo ? [{ kind: 'you', label: 'You', tag: `${g.you.hands} hand${g.you.hands === 1 ? '' : 's'}`, elo: g.you.elo, range: g.you.range } satisfies Row] : []),
    ...g.players.map((p): Row => ({ kind: 'player', label: p.ref && numbers[p.ref] ? playerName(numbers[p.ref]!, names) : g.players.length === 1 ? 'Player' : `${GROUP[p.group]} ${(seen[p.group] = (seen[p.group] ?? 0) + 1)}`, tag: `${p.hands.replace(' to ', '–')} hands`, elo: p.elo, range: p.range })),
  ];
  return rows.sort((a, b) => (b.elo ?? -Infinity) - (a.elo ?? -Infinity) || 0);
}

function Line({ row: { kind, label, tag, elo, range, ring }, axis }: { row: Row; axis: Axis }) {
  return (
    <tr className={`srow srow--${kind}`}>
      <th scope="row" className="srow__name">
        {label}
        {tag && <span className="srow__tag">{tag}</span>}
      </th>
      <td className="srow__plot" aria-hidden="true">
        {elo !== null && range && (
          <span className="srow__track">
            <span className="srow__range" style={{ left: at(range[0], axis), right: `calc(100% - ${at(range[1], axis)})` }} />
            {range[0] < axis.lo && <span className="srow__past srow__past--lo">‹</span>}
            {range[1] > axis.hi && <span className="srow__past srow__past--hi">›</span>}
            <span className={`srow__dot ${ring ? 'srow__dot--ring' : ''}`} style={{ left: at(elo, axis) }} />
          </span>
        )}
      </td>
      <td className="srow__elo">
        {elo === null || !range ? (
          '–'
        ) : (
          <>
            {elo}
            {range[0] !== range[1] && <span className="srow__range-text">{`${range[0]}–${range[1]}`}</span>}
          </>
        )}
      </td>
    </tr>
  );
}

function Game({ g, axis, players }: { g: StrengthGame; axis: Axis; players: Players }) {
  return (
    <section className="dpanel spanel" aria-label={g.label}>
      <header className="dpanel__head">
        <h2 className="dpanel__title">{g.label}</h2>
        {!g.offered && <span className="srow__tag">pre-release</span>}
      </header>
      <div className="spanel__chart">
        <div className="spanel__grid" aria-hidden="true">
          <span className="spanel__anchor" style={{ left: at(1000, axis) }} />
        </div>
        <table className="spanel__rows">
          <colgroup>
            <col className="spanel__names" />
            <col />
            <col className="spanel__elos" />
          </colgroup>
          <thead className="visually-hidden">
            <tr>
              <th>Who</th>
              <th>Chart</th>
              <th>Elo and its 95% range</th>
            </tr>
          </thead>
          <tbody>
            {ranking(g, players).map((row) => (
              <Line key={`${row.kind} ${row.label} ${row.tag}`} row={row} axis={axis} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function StrengthPage() {
  const [data, setData] = useState<Strength | null | undefined>(undefined);
  // The same numbers as /usage: from its file, since this page's is in the repository (ADR 0021).
  const [players, setPlayers] = useState<Players>({ numbers: {} });
  useEffect(() => {
    document.title = 'AI strength';
    void fetchUsage().then((u) => setPlayers({ numbers: u?.strength ?? {}, names: u?.names }));
    void fetchStrength().then(setData);
  }, []);
  return (
    <main className="dash strength">
      <header className="dash__head">
        <h1 className="dash__title">AI strength</h1>
        <span className="dash__fresh" role="status">
          {data === undefined ? 'Fetching the numbers…' : data === null ? 'No numbers here yet.' : `Elo, ${day(data.at)}. 1000 is each game’s first Medium; bars are 95% ranges.`}
        </span>
      </header>
      {data && (
        <div className="strength__games">
          {data.games.map((g) => (
            <Game key={g.game} g={g} axis={axisOf(data.games)} players={players} />
          ))}
        </div>
      )}
    </main>
  );
}
