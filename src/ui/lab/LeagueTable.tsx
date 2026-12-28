// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The league table (docs/lab-dashboard.md): every game's engines and alloys
 * (German Whist's in src/league/taxonomy.ts, Euchre's in taxonomyEuchre.ts)
 * and people (German Whist's only), in the manner of Sigma's tables. The Game
 * column filters them, and the base view shows German Whist. Its
 * own module, so the private page (private.tsx) renders the same table from
 * a private digest without the app's shell.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_GAME, gameLabel, signed, type Digest, type Engine, type People } from './digest';
import { setParams } from './address';
import { apply, facets, fromQuery, isBase, NONE, toQuery, type Column, type View } from './view';

// ------------------------------------------------------------------ the league table

/** A row of the league table: an engine, or a population of people (digest.people). */
type Row = Omit<Engine, 'kind'> & { kind: Engine['kind'] | 'people'; population: string | null; games: number | null; people?: People };

function engineRow(e: Engine): Row {
  // A digest from before games had a field is German Whist's alone.
  return { ...e, game: e.game ?? DEFAULT_GAME, population: null, games: e.latest?.games ?? null };
}

/** A row's own key: an id like `hard@1` is a player in each game. */
const rowKey = (e: Row) => `${e.game}/${e.id}`;

function peopleRow(p: People, floor: number): Row {
  const latest = p.rating !== null && p.range ? { id: p.id, rating: p.rating, range: p.range, run: '', field: 0 } : null;
  const games = p.games ? `${p.won} of ${p.games} games won at the end of building` : p.held ? `fewer than ${floor} games so far` : 'no games yet';
  return {
    id: p.id, game: DEFAULT_GAME, name: p.id, current: true, kind: 'people', search: '', evaluation: '', notation: 'People at the table', switchAt: null, scoring: 'Solve', variant: null, sees: null, runs: 0,
    family: 'People', about: `${p.label}: ${games}.`, frozen: false, privileged: false, ledger: null, latest, status: 'people', note: `${p.label}: ${games}.`,
    population: p.population, games: p.games || null, people: p,
  };
}

/** An engine that sees only what its seat sees: every one but the oracles. */
const FAIR = 'plays fair';
const KIND: Record<Row['kind'], string> = { engine: 'Engine', alloy: 'Alloy', people: 'People' };
const day = (run: string) => `${run.slice(0, 4)}-${run.slice(4, 6)}-${run.slice(6, 8)}`;

const COLUMNS: Column<Row>[] = [
  { key: 'id', label: 'Player', value: (e) => e.name },
  { key: 'game', label: 'Game', value: (e) => gameLabel(e.game), filterable: true },
  { key: 'current', label: 'Current', value: (e) => (e.current ? 'current' : 'past'), filterable: true, hidden: true },
  { key: 'kind', label: 'Type', value: (e) => KIND[e.kind], filterable: true },
  { key: 'population', label: 'Population', value: (e) => e.population, filterable: true },
  { key: 'search', label: 'Search', value: (e) => e.search, filterable: true },
  { key: 'evaluation', label: 'Evaluation', value: (e) => e.evaluation, filterable: true },
  { key: 'switchAt', label: 'Switch', value: (e) => e.switchAt, filterable: true },
  { key: 'rating', label: 'Rating', value: (e) => e.latest?.rating ?? null, numeric: true },
  { key: 'range', label: '±', value: (e) => (e.latest ? Math.round((e.latest.range[1] - e.latest.range[0]) / 2) : null), numeric: true },
  { key: 'ledger', label: 'Panel', value: (e) => e.ledger, facet: (e) => (e.ledger === null ? NONE : 'on the panel'), numeric: true, filterable: true },
  { key: 'games', label: 'Games', value: (e) => e.games, numeric: true },
  { key: 'runs', label: 'Runs', value: (e) => (e.kind === 'people' ? null : e.runs), numeric: true },
  { key: 'status', label: 'Status', value: (e) => e.status, filterable: true },
  { key: 'scoring', label: 'Scoring', value: (e) => (e.game === DEFAULT_GAME ? e.scoring : null), filterable: true, hidden: true },
  { key: 'sees', label: 'Sees', value: (e) => e.sees, facet: (e) => (e.sees ? `sees ${e.sees}` : FAIR), filterable: true, hidden: true },
  { key: 'frozen', label: 'Frozen', value: (e) => (e.frozen ? 'frozen' : 'live'), filterable: true, hidden: true },
  { key: 'rated', label: 'Last rated', value: (e) => (e.latest ? day(e.latest.run) : null), filterable: true, hidden: true },
  { key: 'field', label: 'Field', value: (e) => e.latest?.field ?? null, numeric: true, hidden: true },
  { key: 'variant', label: 'Settings', value: (e) => e.variant, hidden: true },
  { key: 'note', label: 'Note', value: (e) => e.note ?? e.about },
];
const BY_KEY = new Map(COLUMNS.map((c) => [c.key, c]));

/** The base view: German Whist's current engines (candidates, the panel, the next run's roster) and people, best first. Another game is one filter click away. */
const BASE: View = { sort: { key: 'rating', dir: 'desc' }, filters: { game: [gameLabel(DEFAULT_GAME)], sees: [FAIR], current: ['current'] }, group: null, q: '', columns: null };
const BASE_COLUMNS = COLUMNS.filter((c) => !c.hidden).map((c) => c.key);
const text = (e: Row) => [e.name, e.id, gameLabel(e.game), e.notation, e.about, e.note ?? '', e.variant ?? '', e.status].join(' ');

function useView(): [View, (v: View) => void] {
  const [view, setView] = useState(() => fromQuery(new URLSearchParams(location.search), BASE));
  const set = useCallback((v: View) => {
    setView(v);
    // Only the view's own parameters; the tab and the rest of the address stay as they are.
    const mine = (k: string) => k === 'sort' || k === 'group' || k === 'q' || k === 'cols' || k.startsWith('f.');
    const updates: Record<string, string | null> = Object.fromEntries([...new URLSearchParams(location.search).keys()].filter(mine).map((k) => [k, null]));
    for (const [k, value] of toQuery(v, BASE)) updates[k] = value;
    setParams(updates);
  }, []);
  return [view, set];
}

export function LeagueTable({ digest }: { digest: Digest }) {
  const [view, setView] = useView();
  const [menu, setMenu] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const engines = useMemo(() => [...(digest.people ?? []).map((p) => peopleRow(p, digest.humans.floor)), ...digest.engines.map(engineRow)], [digest]);
  const { groups, shown } = useMemo(() => apply(engines, COLUMNS, view, text), [engines, view]);
  const visible = (view.columns ?? BASE_COLUMNS).map((k) => BY_KEY.get(k)).filter((c): c is Column<Row> => !!c);
  // The bars' axis spans the rows shown, so a filtered view spreads out; far outliers (Random) sit pinned at the edge.
  const [lo, hi] = useMemo(() => {
    const xs = groups.flatMap((g) => g.rows.flatMap((e) => (e.latest ? e.latest.range : []))).filter((x) => x > -200);
    return [Math.min(-10, ...xs) - 5, Math.max(10, ...xs) + 5];
  }, [groups]);
  const sortBy = (key: string) => setView({ ...view, sort: { key, dir: view.sort.key === key && view.sort.dir === 'desc' ? 'asc' : 'desc' } });
  const chips = Object.entries(view.filters);

  return (
    <section className="dpanel dpanel--wide sigma" aria-label="The league">
      <header className="dpanel__head">
        <h2 className="dpanel__title">The league</h2>
        <span className="dpanel__aside">
          Elo, each game on its own scale (German Whist: Hard v2 = 0; Euchre and Hearts: set by their runs’ anchor); each engine’s latest rating, from the latest run of its game it played; people’s, for German Whist only, from their games against the engines. An alloy switches search or evaluation along the way (docs/league.md).
        </span>
      </header>

      <div className="sigma__bar">
        <input className="sigma__search" type="search" placeholder="Search" aria-label="Search the table" value={view.q} onChange={(e) => setView({ ...view, q: e.target.value })} />
        <label className="sigma__group">
          Group by{' '}
          <select value={view.group ?? ''} onChange={(e) => setView({ ...view, group: e.target.value || null })} aria-label="Group by">
            <option value="">nothing</option>
            {COLUMNS.filter((c) => c.filterable).map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <Menu label="Columns" open={menu === '@columns'} onOpen={(o) => setMenu(o ? '@columns' : null)}>
          {COLUMNS.filter((c) => c.key !== 'id').map((c) => {
            const on = visible.includes(c);
            return (
              <label key={c.key} className="sigma__check">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => {
                    const keys = on ? visible.filter((v) => v !== c).map((v) => v.key) : COLUMNS.filter((x) => x === c || visible.includes(x)).map((x) => x.key);
                    setView({ ...view, columns: keys.join() === BASE_COLUMNS.join() ? null : keys });
                  }}
                />
                {c.label}
              </label>
            );
          })}
        </Menu>
        <span className="sigma__count" role="status">
          {shown} of {engines.length} rows
        </span>
        <button type="button" className="btn btn--small sigma__reset" disabled={isBase(view, BASE)} onClick={() => setView(BASE)}>
          Reset view
        </button>
      </div>

      {chips.length > 0 && (
        <div className="sigma__chips" aria-label="Filters">
          {chips.map(([key, values]) => {
            const c = BY_KEY.get(key)!;
            return (
              <span key={key} className="sigma__chip">
                <button type="button" className="sigma__chip-text" onClick={() => setMenu(key)}>
                  {c.label}: {values.length ? values.join(', ') : 'nothing'}
                </button>
                <button
                  type="button"
                  className="sigma__chip-x"
                  aria-label={`Clear the ${c.label} filter`}
                  onClick={() => {
                    const filters = { ...view.filters };
                    delete filters[key];
                    setView({ ...view, filters });
                  }}
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}

      <div className="sigma__scroll">
        <table className="dtable sigma__table">
          <thead>
            <tr>
              {visible.map((c) => (
                <th key={c.key} className={`${c.numeric ? 'num' : ''} sigma__th sigma__th--${c.key}`} aria-sort={view.sort.key === c.key ? (view.sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  <button type="button" className="sigma__sort" onClick={() => sortBy(c.key)}>
                    {c.label}
                    {view.sort.key === c.key ? (view.sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
                  </button>
                  {c.filterable && (
                    <Menu label={`Filter ${c.label}`} glyph={view.filters[c.key] ? '◆' : '▾'} open={menu === c.key} onOpen={(o) => setMenu(o ? c.key : null)}>
                      <ColumnFilter column={c} engines={engines} view={view} setView={setView} />
                    </Menu>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => [
              g.key !== null && (
                <tr key={`g-${g.key}`} className="sigma__grouprow">
                  <td colSpan={visible.length}>
                    <strong>{g.key}</strong> <GroupSummary rows={g.rows} />
                  </td>
                </tr>
              ),
              ...g.rows.flatMap((e) => [
                <tr key={rowKey(e)} className={`sigma__row ${open === rowKey(e) ? 'sigma__row--open' : ''}`} onClick={() => setOpen(open === rowKey(e) ? null : rowKey(e))} aria-expanded={open === rowKey(e)}>
                  {visible.map((c) => (
                    <td key={c.key} className={`${c.numeric ? 'num' : ''} sigma__td--${c.key}`}>
                      <CellView column={c} engine={e} lo={lo} hi={hi} />
                    </td>
                  ))}
                </tr>,
                open === rowKey(e) && (
                  <tr key={`${rowKey(e)}-more`} className="sigma__more">
                    <td colSpan={visible.length}>
                      <Detail engine={e} />
                    </td>
                  </tr>
                ),
              ]),
            ])}
          </tbody>
        </table>
      </div>
      {shown === 0 && <p className="hint">No engine matches this view.</p>}
    </section>
  );
}

function GroupSummary({ rows }: { rows: readonly Row[] }) {
  const rated = rows.filter((e) => e.latest).map((e) => e.latest!.rating).sort((a, b) => a - b);
  const median = rated.length ? rated[Math.floor((rated.length - 1) / 2)]! : null;
  return (
    <span className="hint">
      {' '}
      · {rows.length} row{rows.length === 1 ? '' : 's'}
      {rated.length > 0 && <> · best {signed(rated.at(-1)!)} · median {signed(median!)}</>}
    </span>
  );
}

function CellView({ column, engine: e, lo, hi }: { column: Column<Row>; engine: Row; lo: number; hi: number }) {
  switch (column.key) {
    case 'id':
      return (
        <span className="sigma__name">
          <span className="mono">{e.name}</span>
          {e.frozen && <span className="frozen" title="Frozen: its play is fixed by a fingerprint"> ❄</span>}
          {e.name !== e.id && <span className="sigma__oldid mono">{e.id}</span>}
        </span>
      );
    case 'kind':
      return <span className={`chip-s chip-s--${e.kind}`}>{KIND[e.kind]}</span>;
    case 'rating':
      return e.latest ? (
        <span className="sigma__rating">
          <span>{signed(e.latest.rating)}</span>
          <Bar rating={e.latest.rating} range={e.latest.range} lo={lo} hi={hi} />
        </span>
      ) : (
        <>{NONE}</>
      );
    case 'ledger':
      return <>{e.ledger === null ? NONE : signed(e.ledger)}</>;
    case 'status':
      return <span className={`chip-s chip-s--${e.status.split(' ')[0]}`}>{e.status}</span>;
    case 'note':
      return <span className="sigma__note">{e.note ?? e.about}</span>;
    default: {
      const v = column.value(e);
      return <>{v === null || v === '' ? NONE : String(v)}</>;
    }
  }
}

/** A rating and its range on the table's shared axis, the zero marked. */
function Bar({ rating, range, lo, hi }: { rating: number; range: [number, number]; lo: number; hi: number }) {
  const at = (x: number) => `${(100 * (Math.min(hi, Math.max(lo, x)) - lo)) / (hi - lo)}%`;
  return (
    <span className="rbar" aria-hidden="true" title={`${signed(range[0])} to ${signed(range[1])}`}>
      <span className="rbar__zero" style={{ left: at(0) }} />
      <span className="rbar__range" style={{ left: at(range[0]), right: `calc(100% - ${at(range[1])})` }} />
      <span className="rbar__dot" style={{ left: at(rating) }} />
    </span>
  );
}

function Detail({ engine: e }: { engine: Row }) {
  if (e.people) return <PeopleDetail people={e.people} />;
  return (
    <dl className="sigma__detail">
      <dt>Game</dt>
      <dd>{gameLabel(e.game)}</dd>
      <dt>Algorithm</dt>
      <dd className="mono">{e.notation}</dd>
      {e.variant && (
        <>
          <dt>Settings</dt>
          <dd>{e.variant}</dd>
        </>
      )}
      {e.game === DEFAULT_GAME && (
        <>
          <dt>Scoring phase</dt>
          <dd>{e.scoring === 'Solve' ? 'Solved exactly' : 'By its own rules'}</dd>
        </>
      )}
      {e.sees && (
        <>
          <dt>Sees</dt>
          <dd>{e.sees} (an oracle)</dd>
        </>
      )}
      <dt>What it is</dt>
      <dd>{e.about}</dd>
      {e.note && (
        <>
          <dt>Note</dt>
          <dd>{e.note}</dd>
        </>
      )}
      <dt>Rated</dt>
      <dd>
        {e.latest ? (
          <>
            {signed(e.latest.rating)} [{signed(e.latest.range[0])}, {signed(e.latest.range[1])}] in run <span className="mono">{e.latest.run}</span>, a field of {e.latest.field}; in {e.runs} run{e.runs === 1 ? '' : 's'} in all
          </>
        ) : (
          'In no run the digest has'
        )}
        {e.ledger !== null && <> · the panel’s ledger holds it at {signed(e.ledger)}</>}
      </dd>
    </dl>
  );
}

function PeopleDetail({ people: p }: { people: People }) {
  return (
    <dl className="sigma__detail">
      <dt>Game</dt>
      <dd>{gameLabel(DEFAULT_GAME)} only, so far: people are rated on German Whist’s games alone</dd>
      <dt>Who</dt>
      <dd>
        {p.population === 'a player'
          ? 'One Keep-stats ID (one device), by a letter that holds only within this pull of the records: private, never published'
          : `${p.population === 'lab players' ? 'Everyone who played German Whist against the lab’s engines (Lab opponents on)' : 'Everyone who played German Whist against the app’s own levels'}, as one population; never one person`}
      </dd>
      <dt>Rating</dt>
      <dd>
        {p.rating !== null && p.range ? (
          <>
            {signed(p.rating)} [{signed(p.range[0])}, {signed(p.range[1])}]: the maximum-likelihood performance against each opponent’s own rating (the panel’s ledger, else its latest), {p.won} of {p.games} games won
          </>
        ) : p.held ? (
          'Fewer than ten games so far: a rating appears from ten'
        ) : (
          'No games yet'
        )}
      </dd>
      <dt>Scored</dt>
      <dd>At the end of building, by Solve: a forced win once the stock is gone is the person’s win</dd>
      {p.opponents.length > 0 && (
        <>
          <dt>Against</dt>
          <dd className="mono">{p.opponents.join(' · ')}</dd>
        </>
      )}
    </dl>
  );
}

function ColumnFilter({ column, engines, view, setView }: { column: Column<Row>; engines: readonly Row[]; view: View; setView(v: View): void }) {
  // Every value the column takes, counted within the view's other filters (as Sigma counts them).
  const values = facets(engines, column);
  const others = { ...view, filters: Object.fromEntries(Object.entries(view.filters).filter(([k]) => k !== column.key)), group: null };
  const within = new Map(facets(apply(engines, COLUMNS, others, text).groups[0]!.rows, column).map((f) => [f.value, f.n]));
  const kept = view.filters[column.key];
  const set = (next: readonly string[] | undefined) => {
    const filters = { ...view.filters };
    if (next === undefined || next.length === values.length) delete filters[column.key];
    else filters[column.key] = next;
    setView({ ...view, filters });
  };
  return (
    <div className="sigma__filter">
      <div className="sigma__filter-actions">
        <button type="button" className="btn btn--quiet btn--small" onClick={() => setView({ ...view, sort: { key: column.key, dir: 'asc' } })}>
          Sort A→Z
        </button>
        <button type="button" className="btn btn--quiet btn--small" onClick={() => setView({ ...view, group: column.key })}>
          Group by
        </button>
        <button type="button" className="btn btn--quiet btn--small" onClick={() => set(undefined)}>
          All
        </button>
      </div>
      {values.map(({ value }) => {
        const on = !kept || kept.includes(value);
        const n = within.get(value) ?? 0;
        return (
          <div key={value} className="sigma__value">
            <label className="sigma__check">
              <input type="checkbox" checked={on} onChange={() => set(on ? (kept ?? values.map((v) => v.value)).filter((v) => v !== value) : [...(kept ?? []), value])} />
              <span>{value}</span>
              <span className="hint">{n}</span>
            </label>
            <button type="button" className="sigma__only" onClick={() => set([value])}>
              only
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** A small popover: a button, and a panel that closes on a click outside or Escape. */
function Menu({ label, glyph, open, onOpen, children }: { label: string; glyph?: string; open: boolean; onOpen(open: boolean): void; children: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null);
  // Fixed to the viewport, under its button: the table's scrolling box would clip it otherwise.
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !box.current) return;
    const r = box.current.getBoundingClientRect();
    setAt({ top: r.bottom + 4, left: Math.max(8, Math.min(r.left, innerWidth - 232)) });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => box.current && !box.current.contains(e.target as Node) && onOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onOpen(false);
    const scrolled = () => onOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    document.querySelector('.dash')?.addEventListener('scroll', scrolled);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
      document.querySelector('.dash')?.removeEventListener('scroll', scrolled);
    };
  }, [open, onOpen]);
  return (
    <span className="sigma__menu" ref={box}>
      <button type="button" className={glyph ? 'sigma__menu-glyph' : 'btn btn--quiet btn--small'} aria-label={label} aria-expanded={open} onClick={() => onOpen(!open)}>
        {glyph ?? label}
      </button>
      {open && (
        <div className="sigma__pop" role="dialog" aria-label={label} style={at ? { top: at.top, left: at.left } : { visibility: 'hidden' }}>
          {children}
        </div>
      )}
    </span>
  );
}

