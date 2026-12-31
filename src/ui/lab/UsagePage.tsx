// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Who plays, over time: `/usage` on the pre-release site (docs/lab-dashboard.md, Usage; ADR 0019). People a month, and
 * a dot for every game, stacked by day. Next to no words. Reads /lab/live/usage.json; writes and sends nothing. The view
 * lives in the address, so a view is a link.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { GAME_KEYS } from '../../rooms/protocol';
import { refreshToUpdate, useUpdate } from '../useUpdate';
import { setParams, useParam } from './address';
import { addDays, clock, colouring, COLOURS, daysBetween, fetchUsage, gameLabel, owner, passes, scoreLines, seatName, todayOf, type Colour, type Filters, type Kind, type Names, type Usage, type UsageGame, type UsageMonth, zoneNote } from './usage';

const dated = (date: string, how: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', how);
const day = (date: string) => dated(date, { day: 'numeric', month: 'short' });

/** The filters, each with its usual setting first. */
const FILTERS: { key: keyof Filters; label: string; options: [string, string][] }[] = [
  { key: 'days', label: 'Dates', options: [['30', '30 days'], ['90', '90 days'], ['all', 'All']] },
  { key: 'site', label: 'Site', options: [['live', 'Live'], ['pre', 'Pre-release'], ['before', 'Before 24 Oct'], ['all', 'All']] },
  { key: 'game', label: 'Game', options: [['all', 'All'], ...GAME_KEYS.map((g): [string, string] => [g, gameLabel(g)])] },
  { key: 'table', label: 'Opponents', options: [['all', 'All'], ['ais', 'AIs only'], ['people', 'Other people']] },
  { key: 'finished', label: 'Finished', options: [['all', 'All'], ['yes', 'Finished'], ['no', 'Left early']] },
  { key: 'rules', label: 'Table rules', options: [['all', 'All'], ['usual', 'Usual'], ['changed', 'Changed']] },
];

/** A setting kept in the address, its usual value left out of it. */
function useChoice(key: string, options: readonly string[]): string {
  const v = useParam(key);
  return v !== null && options.includes(v) ? v : options[0]!;
}

function Choice({ name, label, options, value }: { name: string; label: string; options: [string, string][]; value: string }) {
  return (
    <label className="ufilter">
      <span className="ufilter__label">{label}</span>
      <select className="ufilter__select" aria-label={label} value={value} onChange={(e) => setParams({ [name]: e.target.value === options[0]![0] ? null : e.target.value })}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function Months({ months, counted }: { months: readonly UsageMonth[]; counted: string | null }) {
  const most = Math.max(1, ...months.map((m) => m.people));
  return (
    <section className="dpanel" aria-label="People a month">
      <header className="dpanel__head">
        <h2 className="dpanel__title">People a month</h2>
        {months.some((m) => m.least) && <span className="dpanel__aside">{counted ? `+ at least: visits are counted from ${day(counted)}` : '+ at least'}</span>}
      </header>
      <ol className="umonths">
        {months.slice(-24).map((m) => (
          <li key={m.month} className="umonths__month">
            <span className="umonths__people">
              {m.people}
              {m.least && '+'}
            </span>
            <span className={`umonths__bar ${m.least ? 'umonths__bar--least' : ''}`} style={{ height: `${(m.people / most) * 72}px` }} />
            <span className="umonths__name">{dated(`${m.month}-01`, m.month.endsWith('-01') ? { month: 'short', year: '2-digit' } : { month: 'short' })}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

interface Dot {
  g: UsageGame;
  kind: Kind;
  /** Which day, and how far up its stack. */
  x: number;
  y: number;
}
const AXIS = 22;
const LEFT = 26;

/** The width there is, kept up with. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    const seen = new ResizeObserver(() => setWidth(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width] as const;
}

function Details({ g, names }: { g: UsageGame; names?: Names }) {
  return (
    <>
      <p className="utip__head">
        <b>{gameLabel(g.game)}</b> <span>{dated(g.date, { weekday: 'short', day: 'numeric', month: 'short' })}{zoneNote(g)}</span>
      </p>
      <table className="utip__score">
        <tbody>
          {scoreLines(g, names).map((l, i) => (
            <tr key={i} className={l.won ? 'utip__won' : ''}>
              <td>{l.score}</td>
              <th scope="row">
                {l.who}
                {l.won && ' won'}
              </th>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="utip__more">{[`${g.hands} hand${g.hands === 1 ? '' : 's'}`, g.done ? 'finished' : 'left early', ...(g.assisted ? ['with help'] : []), ...g.rules].join(' · ')}</p>
    </>
  );
}

function Dots({ days, dots, names }: { days: readonly string[]; dots: readonly Dot[]; names?: Names }) {
  const [box, width] = useWidth();
  const scroller = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState<number | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const most = Math.max(5, ...dots.map((d) => d.y + 1));
  const room = Math.max(0, width - LEFT - 4);
  // A day is never narrower than a dot that can still be seen: past that, the days scroll. A crowded day shrinks the dots, not the page.
  const dayW = Math.min(26, Math.max(9, room / days.length));
  const pitch = Math.max(3, Math.min(14, dayW, 420 / most));
  const chartW = Math.max(room, dayW * days.length);
  const h = Math.max(120, most * pitch + 8);
  const cx = (x: number) => (x + 0.5) * dayW + (chartW - dayW * days.length);
  const cy = (y: number) => h - (y + 0.5) * pitch;
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => most / s <= 5) ?? 1000;
  // A label a week, or a month where weeks would touch.
  const labels = days.flatMap((d, x) => ((dayW * 7 >= 46 ? (days.length - 1 - x) % 7 === 0 : d.endsWith('-01')) ? [{ d, x }] : []));

  // Today is on the right, and in view.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [chartW]);
  // Its details stay where they were put, so anything that scrolls puts them away.
  useEffect(() => {
    const away = () => setOn(null);
    away();
    window.addEventListener('scroll', away, true);
    return () => window.removeEventListener('scroll', away, true);
  }, [dots]);

  const seen = on === null ? null : dots[on];
  // Beside its dot, and inside the window.
  useLayoutEffect(() => {
    const el = tip.current;
    const dot = scroller.current?.querySelector('.udot--on')?.getBoundingClientRect();
    if (!el || !dot) return;
    const left = dot.right + 10 + el.offsetWidth > window.innerWidth - 8 ? dot.left - 10 - el.offsetWidth : dot.right + 10;
    el.style.left = `${Math.max(8, Math.min(left, window.innerWidth - 8 - el.offsetWidth))}px`;
    el.style.top = `${Math.max(8, Math.min(dot.top - el.offsetHeight / 2, window.innerHeight - 8 - el.offsetHeight))}px`;
  }, [seen]);

  /** The nearest dot to the pointer, within a finger of it. */
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const [px, py] = [e.clientX - r.left, e.clientY - r.top];
    let best: number | null = null;
    let near = 18;
    dots.forEach((d, i) => {
      const far = Math.hypot(cx(d.x) - px, cy(d.y) - py);
      if (far < near) [best, near] = [i, far];
    });
    setOn(best);
  };
  const keys = (e: KeyboardEvent) => {
    const move = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (e.key === 'Escape') setOn(null);
    if (!move || !dots.length) return;
    e.preventDefault();
    setOn((was) => (was === null ? dots.length - 1 : Math.min(dots.length - 1, Math.max(0, was + move))));
  };

  return (
    <div className="uchart" ref={box}>
      {width > 0 && (
        <>
          <svg className="uchart__scale" width={LEFT} height={h + AXIS} aria-hidden="true">
            {Array.from({ length: Math.floor(most / step) }, (_, i) => (i + 1) * step).map((n) => (
              <text key={n} x={LEFT - 6} y={h - n * pitch + 4} textAnchor="end">
                {n}
              </text>
            ))}
          </svg>
          <div className="uchart__days" ref={scroller}>
            <svg
              width={chartW}
              height={h + AXIS}
              tabIndex={0}
              role="group"
              aria-label="Games by day. Arrow keys step through them."
              onPointerMove={point}
              onPointerDown={point}
              onPointerLeave={(e) => e.pointerType === 'mouse' && setOn(null)}
              onKeyDown={keys}
              onBlur={() => setOn(null)}
            >
              {Array.from({ length: Math.floor(most / step) }, (_, i) => h - (i + 1) * step * pitch).map((y) => (
                <line key={y} className="uchart__grid" x1={0} x2={chartW} y1={y} y2={y} />
              ))}
              <line className="uchart__base" x1={0} x2={chartW} y1={h + 0.5} y2={h + 0.5} />
              {labels.map(({ d, x }) => (
                <text key={d} x={Math.min(cx(x), chartW - 22)} y={h + 16} textAnchor="middle">
                  {day(d)}
                </text>
              ))}
              {dots.map((d, i) => (
                <circle key={i} className={`udot udot--${d.kind.slot} ${i === on ? 'udot--on' : ''}`} cx={cx(d.x)} cy={cy(d.y)} r={pitch / 2 - (pitch > 6 ? 1 : 0.5)} />
              ))}
            </svg>
          </div>
        </>
      )}
      {seen && (
        <div className="utip" ref={tip} role="status">
          <Details g={seen.g} names={names} />
        </div>
      )}
      {!dots.length && <p className="uchart__none">No games like that.</p>}
    </div>
  );
}

/** The same games as words, newest first. */
function List({ games, names }: { games: readonly UsageGame[]; names?: Names }) {
  return (
    <details className="ulist">
      <summary>List</summary>
      <div className="ulist__scroll">
        <table className="dtable">
          <thead>
            <tr>
              <th>Date</th>
              <th>Game</th>
              <th>Player</th>
              <th>Score</th>
              <th>Hands</th>
              <th>Finished</th>
              <th>Rules</th>
            </tr>
          </thead>
          <tbody>
            {[...games].reverse().map((g, i) => (
              <tr key={i}>
                <td>{day(g.date)}{zoneNote(g)}</td>
                <td>{gameLabel(g.game)}</td>
                <td>{seatName(owner(g), names)}</td>
                <td>{scoreLines(g, names).map((l) => `${l.who} ${l.score}`).join(', ')}</td>
                <td>{g.hands}</td>
                <td>{g.done ? 'Yes' : 'No'}</td>
                <td>{g.rules.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const BY = Object.entries(COLOURS) as [Colour, string][];

function Games({ data }: { data: Usage }) {
  const by = useChoice('colour', BY.map(([k]) => k)) as Colour;
  const days = useChoice('days', FILTERS[0]!.options.map(([v]) => v));
  const site = useChoice('site', FILTERS[1]!.options.map(([v]) => v));
  const game = useChoice('game', FILTERS[2]!.options.map(([v]) => v));
  const table = useChoice('table', FILTERS[3]!.options.map(([v]) => v));
  const finished = useChoice('finished', FILTERS[4]!.options.map(([v]) => v));
  const rules = useChoice('rules', FILTERS[5]!.options.map(([v]) => v));
  const hidden = useParam('hide') ?? '';
  const values = { days, site, game, table, finished, rules };

  const colours = useMemo(() => colouring(by, data.games, data.names), [by, data]);
  const { span, dots, shown, counts } = useMemo(() => {
    const today = todayOf(data.at);
    const some = data.games.filter((g) => passes(g, { days, site, game, table, finished, rules }));
    const from = days === 'all' ? (some[0]?.date ?? today) : addDays(today, 1 - Number(days));
    const inside = some.filter((g) => g.date >= from);
    const last = inside.at(-1)?.date ?? today;
    const span = daysBetween(from, last > today ? last : today);
    const off = new Set(hidden.split(',').filter(Boolean));
    const counts = new Map<string, number>();
    for (const g of inside) counts.set(colours.of(g), (counts.get(colours.of(g)) ?? 0) + 1);
    const at = new Map(span.map((d, x) => [d, x]));
    const high = new Map<number, number>();
    const rank = new Map(colours.kinds.map((k, i) => [k.key, i]));
    const shown = inside.filter((g) => !off.has(colours.of(g)));
    const dots = shown
      .map((g) => ({ g, k: rank.get(colours.of(g))!, x: at.get(g.date)! }))
      .sort((a, b) => a.x - b.x || a.k - b.k)
      .map(({ g, k, x }): Dot => {
        const y = high.get(x) ?? 0;
        high.set(x, y + 1);
        return { g, kind: colours.kinds[k]!, x, y };
      });
    return { span, dots, shown, counts };
  }, [data, colours, days, site, game, table, finished, rules, hidden]);

  const off = hidden.split(',').filter(Boolean);
  const toggle = (key: string) => setParams({ hide: (off.includes(key) ? off.filter((k) => k !== key) : [...off, key]).join(',') || null });
  return (
    <>
      <div className="ufilters">
        {FILTERS.map((f) => (
          <Choice key={f.key} name={f.key} label={f.label} options={f.options} value={values[f.key]} />
        ))}
        <label className="ufilter ufilter--colour">
          <span className="ufilter__label">Colour by</span>
          <select className="ufilter__select" aria-label="Colour by" value={by} onChange={(e) => setParams({ colour: e.target.value === 'player' ? null : e.target.value, hide: null })}>
            {BY.map(([v, text]) => (
              <option key={v} value={v}>
                {text}
              </option>
            ))}
          </select>
        </label>
      </div>
      <section className="dpanel" aria-label="Games a day">
        <header className="dpanel__head">
          <h2 className="dpanel__title">Games a day</h2>
          <span className="dpanel__aside">{shown.length}</span>
        </header>
        <div className="ulegend">
          {colours.kinds
            .filter((k) => counts.has(k.key))
            .map((k) => (
              <button key={k.key} type="button" className="ulegend__kind" aria-pressed={!off.includes(k.key)} onClick={() => toggle(k.key)}>
                <svg width="10" height="10" aria-hidden="true">
                  <circle className={`udot udot--${k.slot}`} cx="5" cy="5" r="4" />
                </svg>
                {k.label} <span className="ulegend__count">{counts.get(k.key)}</span>
              </button>
            ))}
        </div>
        <Dots days={span} dots={dots} names={data.names} />
        <List games={shown} names={data.names} />
      </section>
    </>
  );
}

/** The numbers are made when a page asks, at most every five minutes (src/live/usageNow.ts). */
const LOOK_EVERY = 10 * 60_000;

export function UsagePage() {
  // Left up for days: a newer build comes in by itself, and the view is in the address.
  const newer = useUpdate();
  useEffect(() => {
    if (newer) refreshToUpdate();
  }, [newer]);
  const [data, setData] = useState<Usage | null | undefined>(undefined);
  useEffect(() => {
    document.title = 'Usage';
    // Left open for days, it keeps up by itself: a look for newer numbers now and then, and when the page is seen
    // again or back online (a laptop woken up). A look that fails, or finds the same numbers, changes nothing.
    const look = () => {
      if (document.visibilityState !== 'visible') return;
      void fetchUsage().then((next) => setData((was) => (was && (!next || next.at === was.at) ? was : next)));
    };
    look();
    const timer = setInterval(look, LOOK_EVERY);
    document.addEventListener('visibilitychange', look);
    window.addEventListener('online', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('online', look);
    };
  }, []);
  return (
    <main className="dash usage">
      <header className="dash__head">
        <h1 className="dash__title">Usage</h1>
        <span className="dash__fresh" role="status">
          {data === undefined ? 'Fetching the numbers…' : data === null ? 'No numbers here yet.' : clock(data.at)}
        </span>
      </header>
      {data && (
        <>
          <Months months={data.months} counted={data.counted} />
          <Games data={data} />
        </>
      )}
    </main>
  );
}
