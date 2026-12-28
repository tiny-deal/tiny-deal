// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Game books (docs/lab-dashboard.md, Reports; notebook 120): a report's games opened up, decision by decision.
 * The board and the trick log are Analysis's, seen from South; under the board, every engine's card and its
 * values for each card it weighed, beside the referees'; under that, one engine's guts, as its search recorded
 * them: each imagined deal and each card's value in it (PIMC), each playout (Hard v2), each deal of the end
 * search (Hard v4), the trees and their leaves (MOISMCTS), the replies it priced (Bare-BlindCount).
 *
 * The book's own two players are exact: what they weighed is what they weighed in the game. The others were
 * asked at the same positions, on imagined deals of their own.
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { Card } from '../../engine/cards';
import { newGame, playCard, type GameState, type PlayerId } from '../../engine/germanWhist';
import { setParams, useParam } from './address';
import { Board } from './Board';
import { CardChip } from './CardChip';
import type { VaultGame } from './live';
import { useName } from './names';
import { compass, TrickLog, Who } from './TrickLog';

export interface BookEntry {
  file: string;
  title: string;
  tags: string[];
  seats: string[];
  margin: number;
  decisions: number;
  split: number;
  note?: string;
  marks?: { move: number; text: string }[];
}

type Guts = {
  kind: string;
  judge?: string;
  candidates: Card[];
  worlds?: [string, string][];
  cells?: (number | null)[][];
  replies?: (Card | null)[][];
  lines?: string[][];
  half?: number;
  owners?: number[];
  trees?: [number, string, number, number, number, number][][];
  leaves?: { card: Card; rewards: number[]; plies: number[] }[];
  bins?: 'tricks' | 'chance';
  growth?: number[][];
  answers?: [Card, number, number][][];
};
interface EngineAnswer {
  card: Card;
  again: Card;
  inGame: boolean;
  ms: number;
  values: (number | null)[];
  visits?: number[];
  guts: Guts[];
  truth?: { cells: (number | null)[]; replies?: (Card | null)[]; lines?: string[] };
}
interface BookDecision {
  move: number;
  trick: number;
  seat: PlayerId;
  played: Card;
  rules: Card;
  candidates: Card[];
  engines: Record<string, EngineAnswer>;
  refs: { mo: number[]; moVisits: number[]; exact?: number[]; faceUp?: (number | null)[] };
}
interface Book {
  id: string;
  title: string;
  tags: string[];
  game: string;
  seed: number;
  gameNo: number;
  seats: string[];
  moves: Card[];
  result: { points: number[]; margin: number[] };
  engines: string[];
  decisions: BookDecision[];
}

const cache = new Map<string, Promise<Book | null>>();
function fetchBook(report: string, file: string): Promise<Book | null> {
  if (!/^[\w.-]+$/.test(report) || !/^[\w.-]+\.json\.gz$/.test(file)) return Promise.resolve(null);
  const url = `${import.meta.env.BASE_URL}lab/reports/${report}/${file}`;
  if (!cache.has(url))
    cache.set(
      url,
      fetch(url)
        .then((r) => (r.ok ? (r.json() as Promise<Book>) : null))
        .catch(() => null),
    );
  return cache.get(url)!;
}

/** How an engine's values read: a chance, scoring tricks out of 13 (SolveNow), or a share of deals won. */
const UNIT: Record<string, 'chance' | 'tricks' | 'share'> = {
  'hard@4': 'chance',
  'solvenow/pimc': 'tricks',
  'count@2/pimc': 'chance',
  'hard@2+settled': 'share',
  'bare/blind': 'chance',
  'mo-ismcts/medium': 'chance',
  'blindcount/mo-ismcts': 'chance',
  'solvenow/mo-ismcts': 'tricks',
};
const fmt = (v: number | null | undefined, unit: 'chance' | 'tricks' | 'share') => (v === null || v === undefined ? '—' : unit === 'tricks' ? (v * 13).toFixed(1) : `${Math.round(v * 100)}`);
const UNIT_TEXT = { chance: '% win', tricks: 'tricks', share: '% deals' };
const UNIT_TITLE = { chance: 'its chance of winning, %', tricks: 'the scoring tricks it expects, of 13', share: 'the share of its imagined deals won, %' };

/** A row's shading: the best value strongest. */
function shadeRow(values: (number | null)[]) {
  const xs = values.filter((v): v is number => v !== null);
  const lo = Math.min(...xs), hi = Math.max(...xs);
  return (v: number | null) => (v === null || hi === lo ? undefined : { background: `rgba(122, 176, 72, ${(0.06 + 0.5 * ((v - lo) / (hi - lo))).toFixed(3)})` });
}

/** The book's game as the trick log reads it, and every position. */
function asGame(b: Book): { game: VaultGame; states: GameState[] } {
  const states: GameState[] = [newGame(b.seed, 0)];
  for (const c of b.moves) states.push(playCard(states.at(-1)!, c));
  const game = {
    id: b.game,
    game: 'german-whist',
    seed: b.seed,
    seats: b.seats.map((agent) => ({ kind: 'ai', agent })),
    actions: b.moves.map((card, i) => ({ seat: states[i]!.turn, action: { type: 'play', card }, by: b.seats[states[i]!.turn]! })),
    result: b.result,
    ms: 0,
    run: b.game.split('/')[0] ?? '',
    shard: 0,
  } as unknown as VaultGame;
  return { game, states };
}

export function Books({ report, books }: { report: string; books: BookEntry[] }) {
  const asked = Number(useParam('book') ?? 0);
  const at = Number.isInteger(asked) && asked >= 0 && asked < books.length ? asked : 0;
  const entry = books[at]!;
  const name = useName();
  return (
    <div className="gb">
      <nav className="gb__books" aria-label="The games">
        {books.map((b, k) => (
          <button key={b.file} type="button" className={`gb__book ${k === at ? 'gb__book--on' : ''}`} onClick={() => setParams({ book: k ? String(k) : null, dec: null, eng: null })}>
            <span className="gb__no mono">{k + 1}</span>
            <span className="gb__booktitle">{b.title}</span>
            <span className="hint gb__bookwho">
              {b.seats.map((s) => name(s)).join(' v ')}
            </span>
            <span className="gb__tags">
              {b.tags.map((t) => (
                <span key={t} className="chip-s gb__tag">
                  {t}
                </span>
              ))}
              <span className="hint">
                {b.split} of {b.decisions} split
              </span>
            </span>
          </button>
        ))}
      </nav>
      <BookView key={entry.file} report={report} entry={entry} />
    </div>
  );
}

function BookView({ report, entry }: { report: string; entry: BookEntry }) {
  const [book, setBook] = useState<Book | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void fetchBook(report, entry.file).then((b) => live && setBook(b));
    return () => {
      live = false;
    };
  }, [report, entry.file]);
  if (book === undefined) return <p className="hint" role="status">Fetching the game book…</p>;
  if (book === null) return <p className="hint">This game book could not be fetched.</p>;
  return <Opened book={book} entry={entry} />;
}

function Opened({ book, entry }: { book: Book; entry: BookEntry }) {
  const name = useName();
  const { game, states } = useMemo(() => asGame(book), [book]);
  const decs = book.decisions;
  const askedMove = Number(useParam('dec') ?? NaN);
  const k = Math.max(0, decs.findIndex((d) => d.move === askedMove));
  const d = decs[k]!;
  const south = (useParam('south') === '1' ? 1 : 0) as PlayerId;
  const kRef = useRef(k);
  kRef.current = k;
  const go = (i: number) => {
    const j = Math.max(0, Math.min(decs.length - 1, i));
    kRef.current = j;
    setParams({ dec: String(decs[j]!.move) });
  };
  const turn = () => setParams({ south: new URLSearchParams(location.search).get('south') === '1' ? null : '1' });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'ArrowRight') go(kRef.current + 1);
      else if (e.key === 'ArrowLeft') go(kRef.current - 1);
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') turn();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const s = states[d.move]!;
  const agents = book.seats.map((x) => name(x));
  const marks = new Map((entry.marks ?? []).map((m) => [m.move, m.text]));
  const [pa = 0, pb = 0] = book.result.points;
  const winner = pa > pb ? 0 : pb > pa ? 1 : null;
  return (
    <section className="gb__opened" aria-label={entry.title}>
      <header className="gb__head">
        <div>
          <h3 className="dpanel__title">{entry.title}</h3>
          <span className="hint">
            {winner === null ? 'a draw' : `${agents[winner]} won`} by {Math.abs(book.result.margin[0] ?? 0)} scoring tricks · <span className="mono">{book.game}</span>{' '}
            <button type="button" className="btn btn--quiet btn--small" onClick={() => setParams({ tab: 'analysis', game: book.game, move: String(d.move), south: south ? '1' : null, book: null, dec: null, eng: null, report: null }, true)}>
              in Analysis
            </button>
          </span>
        </div>
      </header>
      {entry.note && <p className="lab-prose gb__note">{entry.note}</p>}
      <div className="lab-analysis__body">
        <div className="lab-analysis__main">
          <Board state={s} south={south} agents={agents} mover={d.seat} nextCard={d.played} over={false} label={`Decision ${k + 1} of ${decs.length}`}>
            <div className="aboard__steps">
              <button type="button" className="btn btn--small" onClick={() => go(k - 1)} disabled={k === 0} aria-label="The decision before">
                ◀
              </button>
              <span className="mono aboard__at">
                decision {k + 1} of {decs.length} · trick {d.trick}
              </span>
              <button type="button" className="btn btn--small" onClick={() => go(k + 1)} disabled={k === decs.length - 1} aria-label="The decision after">
                ▶
              </button>
              <button type="button" className="btn btn--small aboard__turn" onClick={turn} aria-label="Turn the table" title="Turn the table: the other player at the bottom (↑)">
                ⟳
              </button>
            </div>
          </Board>
          <Strip decs={decs} at={k} onPick={go} marks={marks} south={south} />
          {marks.get(d.move) && <p className="gb__mark lab-prose">{marks.get(d.move)}</p>}
          <Table book={book} d={d} south={south} trump={s.trump} />
        </div>
        <div className="lab-analysis__side">
          <TrickLog game={game} states={states} at={d.move} onPick={(m) => go(decs.findIndex((x) => x.move >= m))} south={south} />
        </div>
      </div>
      {/* The guts take the whole width: thirty-two deals of a dozen cards, or a tree. */}
      <GutsView book={book} d={d} trump={s.trump} south={south} />
    </section>
  );
}

/** Every decision of the game in a row: how far the engines split there, the marked ones starred. */
function Strip({ decs, at, onPick, marks, south }: { decs: BookDecision[]; at: number; onPick(i: number): void; marks: Map<number, string>; south: PlayerId }) {
  return (
    <div className="gb__strip" aria-label="The decisions">
      {decs.map((d, i) => {
        const cards = Object.values(d.engines).map((e) => e.card);
        const distinct = new Set(cards).size;
        return (
          <button key={d.move} type="button" className={`gb__dec gb__dec--${Math.min(3, distinct)} ${i === at ? 'gb__dec--on' : ''}`} onClick={() => onPick(i)} title={`Trick ${d.trick}, ${compass(d.seat, south)} to play: ${distinct === 1 ? 'every engine agrees' : `${distinct} different cards`}${marks.has(d.move) ? ' · a note' : ''}`}>
            <span className="mono">{d.trick}</span>
            <span className="gb__decwho">{compass(d.seat, south)}</span>
            {marks.has(d.move) && <span className="gb__star">★</span>}
          </button>
        );
      })}
    </div>
  );
}

/** The engines' cards and values at a decision, and the referees'. */
function Table({ book, d, south, trump }: { book: Book; d: BookDecision; south: PlayerId; trump: string }) {
  const name = useName();
  const asked = useParam('eng');
  const chosen = asked && d.engines[asked] ? asked : (book.engines.find((e) => d.engines[e]?.inGame) ?? book.engines[0]!);
  const tally = new Map<Card, number>();
  for (const e of Object.values(d.engines)) tally.set(e.card, (tally.get(e.card) ?? 0) + 1);
  const [most, mostN] = [...tally].sort((a, b) => b[1] - a[1])[0]!;
  const refBest = d.candidates[d.refs.mo.indexOf(Math.max(...d.refs.mo))]!;
  const refRow = (label: string, values: (number | null)[] | undefined, show: (v: number | null) => string, title: string, visits?: number[]) =>
    values && (
      <tr className="gb__ref">
        <th scope="row" title={title}>
          {label}
        </th>
        <td />
        <td />
        {values.map((v, i) => (
          <td key={i} className="num" style={shadeRow(values)(v)}>
            {show(v)}
            {visits && <span className="gb__sub">{Math.round((100 * visits[i]!) / visits.reduce((a, b) => a + b, 0))}%</span>}
          </td>
        ))}
        <td />
      </tr>
    );
  return (
    <div className="dpanel gb__table" aria-label="The engines at this decision">
      <p className="hint gb__summary">
        <span className="mono">
          <Who pos={compass(d.seat, south)}>{name(book.seats[d.seat]!)}</Who>
        </span>{' '}
        played <CardChip card={d.played} size="sm" trump={trump} />. {mostN === Object.keys(d.engines).length ? 'Every engine plays' : `${mostN} of ${Object.keys(d.engines).length} engines play`} <CardChip card={most} size="sm" trump={trump} />; the referee likes <CardChip card={refBest} size="sm" trump={trump} /> best.
      </p>
      <div className="sigma__scroll">
        <table className="dtable gb__grid">
          <thead>
            <tr>
              <th>Engine</th>
              <th title="Its card; and, on other imagined deals, its card again">Plays</th>
              <th className="num">ms</th>
              {d.candidates.map((c) => (
                <th key={c} className="num">
                  <CardChip card={c} size="sm" trump={trump} mark={c === d.played} />
                  {c === d.rules && <span className="gb__sub" title="Medium's card, the engines' tie-break">M</span>}
                </th>
              ))}
              <th>Unit</th>
            </tr>
          </thead>
          <tbody>
            {book.engines.map((id) => {
              const e = d.engines[id];
              if (!e) return null;
              const unit = UNIT[id] ?? 'chance';
              const sh = shadeRow(e.values);
              const vsum = e.visits?.reduce((a, b) => a + b, 0) ?? 0;
              return (
                <tr key={id} className={`${id === chosen ? 'gb__row--on' : ''}`}>
                  <th scope="row">
                    <button type="button" className="gb__eng" onClick={() => setParams({ eng: id })} title="Open its guts below">
                      {name(id)}
                      {e.inGame && <span className="chip-s gb__ingame">in the game</span>}
                    </button>
                  </th>
                  <td className="gb__plays">
                    <CardChip card={e.card} size="sm" trump={trump} />
                    {e.again !== e.card && (
                      <span className="gb__again" title="On other imagined deals it plays this instead">
                        ↻ <CardChip card={e.again} size="sm" trump={trump} />
                      </span>
                    )}
                  </td>
                  <td className="num hint">{e.ms < 10 ? e.ms.toFixed(1) : Math.round(e.ms)}</td>
                  {d.candidates.map((c, i) => (
                    <td key={c} className={`num ${c === e.card ? 'gb__pick' : ''}`} style={sh(e.values[i] ?? null)}>
                      {fmt(e.values[i], unit)}
                      {e.visits && vsum > 0 && <span className="gb__sub">{Math.round((100 * e.visits[i]!) / vsum)}%</span>}
                    </td>
                  ))}
                  <td className="hint gb__unit" title={`${UNIT_TITLE[unit]}${e.visits ? '; under it, its share of the root visits' : ''}`}>
                    {UNIT_TEXT[unit]}
                    {e.visits ? ', visits' : ''}
                  </td>
                </tr>
              );
            })}
            {refRow('Referee', d.refs.mo, (v) => fmt(v, 'chance'), 'MOISMCTS with Playout(Medium) leaves, 20,000 passes: its mean, and its visits', d.refs.moVisits)}
            {refRow('Exact', d.refs.exact, (v) => fmt(v, 'share'), 'From trick 11: the share of 64 imagined deals in which the card forces a won scoring phase, every line searched to the end')}
            {refRow('Face up', d.refs.faceUp, (v) => (v === null ? '?' : v ? '✓' : '✗'), 'The true deal with every card face up, searched to the end: does the card force a win?')}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function GutsView({ book, d, trump, south }: { book: Book; d: BookDecision; trump: string; south: PlayerId }) {
  const name = useName();
  const asked = useParam('eng');
  const id = asked && d.engines[asked] ? asked : (book.engines.find((e) => d.engines[e]?.inGame) ?? book.engines[0]!);
  const e = d.engines[id]!;
  const unit = UNIT[id] ?? 'chance';
  return (
    <div className="dpanel gb__guts" aria-label={`${name(id)}: its guts`}>
      <header className="dpanel__head">
        <h4 className="dpanel__title">
          {name(id)}: what it weighed{' '}
          <span className="hint">{e.inGame ? '· exactly as in the game' : '· asked here, on imagined deals of its own'}</span>
        </h4>
      </header>
      {e.guts.length === 0 && <p className="hint">It weighed nothing here: one card, or a rule.</p>}
      {e.guts.map((g, i) => (
        <Fragment key={i}>
          {g.kind === 'pimc' && <Deals g={g} trump={trump} unit={g.judge === 'solvenow' ? 'tricks' : 'chance'} truth={e.truth} pick={e.card} />}
          {g.kind === 'playout' && <Playouts g={g} trump={trump} truth={e.truth} pick={e.card} />}
          {g.kind === 'forcing' && <Forcing g={g} trump={trump} pick={e.card} />}
          {g.kind === 'ismcts' && <Trees g={g} trump={trump} unit={unit} pick={e.card} south={south} />}
          {g.kind === 'blind' && <Replies g={g} trump={trump} pick={e.card} />}
        </Fragment>
      ))}
    </div>
  );
}

/** The cards every imagined deal gives the opponent: the ones the mover knows they hold. */
function alwaysTheirs(worlds: [string, string][]): Set<string> {
  const sets = worlds.map((w) => new Set(w[0].split(' ')));
  return new Set([...(sets[0] ?? [])].filter((c) => sets.every((s) => s.has(c))));
}

function DealCards({ deal, known, trump }: { deal: [string, string]; known: Set<string>; trump: string }) {
  const theirs = deal[0].split(' ').filter((c) => c && !known.has(c));
  const stock = deal[1].split(' ').filter(Boolean).slice(1);
  return (
    <>
      <td>
        <span className="gb__cards">
          {theirs.map((c) => (
            <CardChip key={c} card={c} size="sm" trump={trump} />
          ))}
        </span>
      </td>
      <td>
        <span className="gb__cards gb__stock">
          {stock.slice(0, 4).map((c) => (
            <CardChip key={c} card={c} size="sm" trump={trump} />
          ))}
          {stock.length > 4 && <span className="hint">+{stock.length - 4}</span>}
        </span>
      </td>
    </>
  );
}

/** Sorting a table of deals by one card's column (or not). */
function useSort(n: number) {
  const [by, setBy] = useState<number | null>(null);
  return { by, setBy: (i: number) => setBy(by === i ? null : i), order: (cells: (number | null)[][]) => (by === null ? [...Array(n).keys()] : [...Array(n).keys()].sort((a, b) => (cells[b]![by] ?? -1) - (cells[a]![by] ?? -1))) };
}

/** PIMC: each imagined deal, each card's value in it, and the reply that made it. */
function Deals({ g, trump, unit, truth, pick }: { g: Guts; trump: string; unit: 'chance' | 'tricks'; truth?: EngineAnswer['truth']; pick: Card }) {
  const worlds = g.worlds ?? [];
  const cells = g.cells ?? [];
  const known = alwaysTheirs(worlds);
  const sort = useSort(worlds.length);
  const mean = g.candidates.map((_, j) => cells.reduce((t, r) => t + (r[j] ?? 0), 0) / Math.max(1, cells.length));
  const show = (v: number | null) => (v === null ? '—' : unit === 'tricks' ? String(Math.round(v * 13)) : String(Math.round(v * 100)));
  const tone = (v: number | null) => (v === null ? undefined : unit === 'tricks' ? (Math.round(v * 13) >= 7 ? 'gb__win' : 'gb__loss') : undefined);
  const scale = shadeRow(cells.flat());
  return (
    <div className="gb__deals">
      <p className="hint">
        {worlds.length} imagined deals, judged by {g.judge === 'solvenow' ? 'SolveNow (the scoring tricks it would take if building ended after this trick, solved exactly; 7 or more wins)' : g.judge === 'blindcount' ? 'BlindCount, from its own view of each deal' : 'the count, with both hands seen'}; each card's trick finished by the reply worst for it.
        {known.size > 0 && (
          <>
            {' '}
            Known in their hand, so in every deal:{' '}
            {[...known].map((c) => (
              <CardChip key={c} card={c} size="sm" trump={trump} />
            ))}
          </>
        )}{' '}
        Click a card to sort by it.
      </p>
      <div className="sigma__scroll">
        <table className="dtable gb__dealtable">
          <thead>
            <tr>
              <th className="num">#</th>
              <th>Their hidden cards</th>
              <th>Stock, next</th>
              {g.candidates.map((c, j) => (
                <th key={c} className="num">
                  <button type="button" className="sigma__sort" onClick={() => sort.setBy(j)}>
                    <CardChip card={c} size="sm" trump={trump} mark={c === pick} />
                    {sort.by === j ? ' ▼' : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {truth && (
              <tr className="gb__truth" title="Not part of its thinking: what it would conclude had it imagined the true deal">
                <th scope="row" className="num">
                  true
                </th>
                <td colSpan={2} className="hint">
                  the deal as it really was
                </td>
                {truth.cells.map((v, j) => (
                  <td key={j} className={`num ${tone(v) ?? ''}`}>
                    {show(v)}
                    {truth.replies?.[j] && <CardChip card={truth.replies[j]!} size="sm" trump={trump} dim />}
                  </td>
                ))}
              </tr>
            )}
            <tr className="gb__mean">
              <th scope="row" className="num">
                mean
              </th>
              <td colSpan={2} className="hint">
                its values: the mean over the deals
              </td>
              {mean.map((v, j) => (
                <td key={j} className="num">
                  {unit === 'tricks' ? (v * 13).toFixed(2) : (v * 100).toFixed(1)}
                </td>
              ))}
            </tr>
            {sort.order(cells).map((w) => (
              <tr key={w}>
                <th scope="row" className="num hint">
                  {w + 1}
                </th>
                <DealCards deal={worlds[w]!} known={known} trump={trump} />
                {cells[w]!.map((v, j) => (
                  <td key={j} className={`num ${tone(v) ?? ''}`} style={unit === 'chance' ? scale(v) : undefined}>
                    {show(v)}
                    {g.replies?.[w]?.[j] && <CardChip card={g.replies[w]![j]!} size="sm" trump={trump} dim />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Cards played out, a gap at each trick's end; `first` cards complete the trick in hand. */
function Line({ line, first, trump }: { line: string; first: number; trump: string }) {
  const cards = line.split(' ').filter(Boolean);
  const groups: string[][] = [];
  let k = 0;
  if (first > 0) groups.push(cards.slice(0, (k = first)));
  for (; k < cards.length; k += 2) groups.push(cards.slice(k, k + 2));
  return (
    <span className="gb__line">
      {groups.map((gr, i) => (
        <span key={i} className="gb__linetrick">
          {gr.map((c) => (
            <CardChip key={c} card={c} size="sm" trump={trump} />
          ))}
        </span>
      ))}
    </span>
  );
}

/** Hard v2: each imagined deal played out by Medium's rules from each seat's own view, then solved. */
function Playouts({ g, trump, truth, pick }: { g: Guts; trump: string; truth?: EngineAnswer['truth']; pick: Card }) {
  const worlds = g.worlds ?? [];
  const cells = g.cells ?? [];
  const known = alwaysTheirs(worlds);
  const sort = useSort(worlds.length);
  const [open, setOpen] = useState<[number, number] | null>(null);
  const mark = (v: number | null) => (v === null ? '—' : v === 1 ? '✓' : v === 0 ? '✗' : '½');
  const first = (line: string) => (line.split(' ').length % 2 === 1 ? 1 : 2);
  return (
    <div className="gb__deals">
      <p className="hint">
        {worlds.length} imagined deals, each card played out to the end of building by Medium's rules for both sides (each from its own view of the deal), then the scoring phase solved: ✓ won, ✗ lost. A card clearly behind after {g.half} deals is dropped (—). Click a verdict for its playout.
      </p>
      <div className="sigma__scroll">
        <table className="dtable gb__dealtable">
          <thead>
            <tr>
              <th className="num">#</th>
              <th>Their hidden cards</th>
              <th>Stock, next</th>
              {g.candidates.map((c, j) => (
                <th key={c} className="num">
                  <button type="button" className="sigma__sort" onClick={() => sort.setBy(j)}>
                    <CardChip card={c} size="sm" trump={trump} mark={c === pick} />
                    {sort.by === j ? ' ▼' : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {truth && (
              <tr className="gb__truth" title="Not part of its thinking: the true deal, played out the same way">
                <th scope="row" className="num">
                  true
                </th>
                <td colSpan={2} className="hint">
                  the deal as it really was
                </td>
                {truth.cells.map((v, j) => (
                  <td key={j} className={`num ${v === 1 ? 'gb__win' : v === 0 ? 'gb__loss' : ''}`}>
                    {mark(v)}
                  </td>
                ))}
              </tr>
            )}
            <tr className="gb__mean">
              <th scope="row" className="num">
                won
              </th>
              <td colSpan={2} className="hint">
                its values: the share of deals won
              </td>
              {g.candidates.map((_, j) => {
                const xs = cells.map((r) => r[j]).filter((v): v is number => v !== null && v !== undefined);
                return (
                  <td key={j} className="num">
                    {xs.length ? `${Math.round((100 * xs.reduce((a, b) => a + b, 0)) / xs.length)}%` : '—'}
                  </td>
                );
              })}
            </tr>
            {sort.order(cells).map((w) => (
              <Fragment key={w}>
                <tr>
                  <th scope="row" className="num hint">
                    {w + 1}
                  </th>
                  <DealCards deal={worlds[w]!} known={known} trump={trump} />
                  {cells[w]!.map((v, j) => (
                    <td key={j} className={`num ${v === 1 ? 'gb__win' : v === 0 ? 'gb__loss' : ''}`}>
                      {v === null ? (
                        '—'
                      ) : (
                        <button type="button" className="gb__cellbtn" onClick={() => setOpen(open?.[0] === w && open[1] === j ? null : [w, j])}>
                          {mark(v)}
                        </button>
                      )}
                    </td>
                  ))}
                </tr>
                {open?.[0] === w && g.lines?.[w]?.[open[1]] && (
                  <tr className="gb__open">
                    <td colSpan={3 + g.candidates.length}>
                      <Line line={g.lines[w]![open[1]]!} first={first(g.lines[w]![open[1]]!)} trump={trump} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Hard v4's end search: in each deal, does the card force a won scoring phase? */
function Forcing({ g, trump, pick }: { g: Guts; trump: string; pick: Card }) {
  const worlds = g.worlds ?? [];
  const cells = g.cells ?? [];
  const known = alwaysTheirs(worlds);
  return (
    <div className="gb__deals">
      <p className="hint">
        The end search, moves 12 and 13: {worlds.length} deals (every one there could be, when that is few enough), every legal card searched exactly to the end in each: ✓ forces a won scoring phase. It overrules the count's card only for one that forces in more deals; a card that can no longer catch up stops being searched (—).
      </p>
      <div className="sigma__scroll">
        <table className="dtable gb__dealtable">
          <thead>
            <tr>
              <th className="num">#</th>
              <th>Their hidden cards</th>
              <th>Stock, next</th>
              {g.candidates.map((c) => (
                <th key={c} className="num">
                  <CardChip card={c} size="sm" trump={trump} mark={c === pick} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="gb__mean">
              <th scope="row" className="num">
                forced
              </th>
              <td colSpan={2} />
              {g.candidates.map((_, j) => (
                <td key={j} className="num">
                  {cells.filter((r) => r[j] === 1).length}
                </td>
              ))}
            </tr>
            {cells.map((row, w) => (
              <tr key={w}>
                <th scope="row" className="num hint">
                  {w + 1}
                </th>
                <DealCards deal={worlds[w]!} known={known} trump={trump} />
                {row.map((v, j) => (
                  <td key={j} className={`num ${v === 1 ? 'gb__win' : v === 0 ? 'gb__loss' : ''}`}>
                    {v === null ? '—' : v ? '✓' : '✗'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Bars for a histogram, small. */
function Bars({ xs, label, on }: { xs: number[]; label: (i: number) => string; on?: (i: number) => boolean }) {
  const hi = Math.max(1, ...xs);
  return (
    <span className="gb__bars" role="img" aria-label={xs.map((x, i) => `${label(i)}: ${x}`).join(', ')}>
      {xs.map((x, i) => (
        <span key={i} className={`gb__bar ${on?.(i) ? 'gb__bar--on' : ''}`} style={{ height: `${(100 * x) / hi}%` }} title={`${label(i)}: ${x}`} />
      ))}
    </span>
  );
}

/** How the root's visits grew, every 100 passes: each card's share, the chosen card bold. */
function Growth({ growth, candidates, pick }: { growth: number[][]; candidates: Card[]; pick: Card }) {
  const W = 360, H = 120, L = 28, B = 16;
  if (growth.length < 2) return null;
  const px = (i: number) => L + (i / (growth.length - 1)) * (W - L - 6);
  const share = growth.map((row) => row.map((v) => v / Math.max(1, row.reduce((a, b) => a + b, 0))));
  const hi = Math.max(0.2, ...share.flat());
  const py = (v: number) => 4 + (1 - v / hi) * (H - B - 4);
  return (
    <figure className="gb__growth">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Each root card's share of the visits as the passes went on">
        {[0, hi / 2, hi].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - 6} y1={py(v)} y2={py(v)} className="lab-scatter__grid" />
            <text x={L - 4} y={py(v) + 3} textAnchor="end" className="lab-scatter__tick">
              {Math.round(v * 100)}%
            </text>
          </g>
        ))}
        <text x={(L + W) / 2} y={H - 2} textAnchor="middle" className="lab-scatter__tick">
          passes, 100 to {growth.length * 100}
        </text>
        {candidates.map((c, j) => (
          <polyline key={c} points={share.map((row, i) => `${px(i).toFixed(1)},${py(row[j]!).toFixed(1)}`).join(' ')} className={`gb__gline ${c === pick ? 'gb__gline--on' : ''}`}>
            <title>{c}</title>
          </polyline>
        ))}
      </svg>
      <figcaption className="hint">Each root card's share of the visits as the passes went on; its card bold.</figcaption>
    </figure>
  );
}

/** MOISMCTS: the root's cards, their leaves, how the choice formed, and the trees to explore. */
function Trees({ g, trump, unit, pick, south }: { g: Guts; trump: string; unit: 'chance' | 'tricks' | 'share'; pick: Card; south: PlayerId }) {
  const [owner, setOwner] = useState(0);
  const trees = g.trees ?? [];
  const tree = trees[owner] ?? [];
  const root = tree[0];
  const total = root?.[2] ?? 0;
  const bins = g.bins ?? 'chance';
  const binLabel = (i: number) => (bins === 'tricks' ? `${i} tricks` : `${i * 5}–${i * 5 + 5}%`);
  return (
    <div className="gb__trees">
      <p className="hint">
        {total} passes, each down the tree on a fresh imagined deal until it adds a node, which is scored {unit === 'tricks' ? 'by SolveNow (the scoring tricks if building ended there)' : 'at the leaf'}; the card visited most is played. Rewards are its own chance{unit === 'tricks' ? ' (here, scoring tricks of 13)' : ''}, from the side to move at the root.
      </p>
      <div className="sigma__scroll">
        <table className="dtable gb__rootable">
          <thead>
            <tr>
              <th>Card</th>
              <th className="num">Visits</th>
              <th className="num">Mean</th>
              <th title="The rewards its passes brought back: how spread the leaves under it are">Leaves' rewards</th>
              <th title="How many plies below the root its passes' leaves were">Leaves' depth, plies 1–8</th>
            </tr>
          </thead>
          <tbody>
            {(g.leaves ?? []).map((l) => {
              const node = tree.find((n) => n[0] === 0 && n[1] === l.card);
              const n = l.rewards.reduce((a, b) => a + b, 0);
              const mean = n ? l.rewards.reduce((t, x, i) => t + x * (bins === 'tricks' ? i : i * 5 + 2.5), 0) / n : 0;
              return (
                <tr key={l.card} className={l.card === pick ? 'gb__row--on' : ''}>
                  <td>
                    <CardChip card={l.card} size="sm" trump={trump} mark={l.card === pick} />
                  </td>
                  <td className="num">
                    {n} <span className="hint">({Math.round((100 * n) / Math.max(1, total))}%)</span>
                  </td>
                  <td className="num">{node ? fmt(node[3], unit) : bins === 'tricks' ? mean.toFixed(1) : `${Math.round(mean)}`}</td>
                  <td>
                    <Bars xs={l.rewards} label={binLabel} on={bins === 'tricks' ? (i) => i >= 7 : (i) => i >= 10} />
                  </td>
                  <td>
                    <Bars xs={l.plies.slice(1, 9)} label={(i) => `${i + 1} plies`} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {g.growth && <Growth growth={g.growth} candidates={g.candidates} pick={pick} />}
      <div className="gb__treehead">
        <strong>The tree</strong>
        {trees.length > 1 && (
          <span className="gb__owners">
            {trees.map((_, i) => (
              <button key={i} type="button" className={`btn btn--small ${i === owner ? '' : 'btn--quiet'}`} onClick={() => setOwner(i)}>
                {i === 0 ? 'its own' : "its opponent's"}
              </button>
            ))}
          </span>
        )}
        <span className="hint">
          Nodes with at least {Math.max(4, Math.ceil(total / 250))} visits; open one to see under it. A card is a play ({compass(0, south)}/{compass(1, south)} who made it); “drew · up” is what the tree's owner learns as a building trick ends: the card they drew and the next face-up card. Means are the root's{unit === 'tricks' ? ' scoring tricks' : ' chance'}.
        </span>
      </div>
      <TreeNodes tree={tree} at={0} depth={0} trump={trump} unit={unit} south={south} open={pick} />
    </div>
  );
}

function TreeNodes({ tree, at, depth, trump, unit, south, open: first }: { tree: [number, string, number, number, number, number][]; at: number; depth: number; trump: string; unit: 'chance' | 'tricks' | 'share'; south: PlayerId; open?: string }) {
  const kids = tree.map((n, i) => [n, i] as const).filter(([n]) => n[0] === at).sort((a, b) => b[0][2] - a[0][2]);
  const [open, setOpen] = useState<Set<number>>(() => new Set(kids.filter(([n]) => n[1] === first).map(([, i]) => i)));
  if (!kids.length) return null;
  const parentN = tree[at]?.[2] ?? 1;
  return (
    <ul className={`gb__nodes ${depth === 0 ? 'gb__nodes--root' : ''}`}>
      {kids.map(([n, i]) => {
        const [, key, visits, mean, avail, mover] = n;
        const has = tree.some((m) => m[0] === i);
        const outcome = key.startsWith('~');
        const [drew, up] = outcome ? key.slice(1).split('/') : [];
        return (
          <li key={i}>
            <button type="button" className="gb__node" disabled={!has} onClick={() => setOpen((o) => new Set(o.has(i) ? [...o].filter((x) => x !== i) : [...o, i]))} aria-expanded={has ? open.has(i) : undefined}>
              <span className="gb__twist">{has ? (open.has(i) ? '▾' : '▸') : '·'}</span>
              {outcome ? (
                <span className="gb__outcome">
                  drew {drew ? <CardChip card={drew} size="sm" trump={trump} /> : '—'} · up {up ? <CardChip card={up} size="sm" trump={trump} /> : '—'}
                </span>
              ) : (
                <span>
                  <span className="hint mono">{mover >= 0 ? compass(mover, south) : ''}</span> <CardChip card={key} size="sm" trump={trump} />
                </span>
              )}
              <span className="gb__nodebar">
                <span style={{ width: `${Math.min(100, (100 * visits) / parentN)}%` }} />
              </span>
              <span className="mono gb__nodenum">
                {visits}
                {/* Availability counts only in the chooser's own tree: shown where it says something. */}
                {!outcome && avail >= visits && avail < 0.95 * parentN ? <span className="hint" title="passes in which it was legal">/{avail}</span> : null}
              </span>
              <span className="mono gb__nodenum">{fmt(mean, unit)}</span>
            </button>
            {open.has(i) && <TreeNodes tree={tree} at={i} depth={depth + 1} trump={trump} unit={unit} south={south} />}
          </li>
        );
      })}
    </ul>
  );
}

/** Bare-BlindCount: each card's worth, averaged over the replies it might meet, each with its chance. */
function Replies({ g, trump, pick }: { g: Guts; trump: string; pick: Card }) {
  return (
    <div className="gb__deals">
      <p className="hint">No imagined deals: its own hand priced exactly, the opponent's by expectation. Each card is worth the average, over the replies the opponent might hold (the one worst for it they can play, by suit), of the position it leaves; the loser's draw is an average unseen card.</p>
      <div className="gb__replies">
        {g.candidates.map((c, j) => {
          const rs = [...(g.answers?.[j] ?? [])].sort((a, b) => b[1] - a[1]);
          const mass = rs.reduce((t, r) => t + r[1], 0);
          const worth = mass ? rs.reduce((t, r) => t + r[1] * r[2], 0) / mass : 0;
          return (
            <div key={c} className={`gb__reply ${c === pick ? 'gb__row--on' : ''}`}>
              <span className="gb__replyhead">
                <CardChip card={c} size="sm" trump={trump} mark={c === pick} /> <span className="mono">{Math.round(worth * 100)}%</span>
              </span>
              <span className="gb__replylist">
                {rs.slice(0, 8).map(([r, p, v]) => (
                  <span key={r} className="gb__replyitem" title={`${r}: ${Math.round((100 * p) / mass)}% likely, leaving ${Math.round(v * 100)}%`}>
                    <CardChip card={r} size="sm" trump={trump} dim />
                    <span className="hint">{Math.round((100 * p) / mass)}%</span>→<span className="mono">{Math.round(v * 100)}</span>
                  </span>
                ))}
                {rs.length > 8 && <span className="hint">+{rs.length - 8}</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
