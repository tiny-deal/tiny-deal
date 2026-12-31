// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What tiny-deal costs to run: `/costs` on the pre-release site (docs/lab-dashboard.md, Costs; ADR 0022). A bar a month,
 * and the same numbers as a table. Reads /lab/live/costs.json; writes and sends nothing.
 */
import { useEffect, useState } from 'react';
import { refreshToUpdate, useUpdate } from '../useUpdate';
import { setParams, useParam } from './address';
import { COST_LINES, fetchCosts, isDue, keptCosts, money, totalOf, type CostLine, type CostMonth, type Costs } from './costs';
import { clock } from './usage';

const dated = (date: string, how: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', how);
const long = (month: string) => dated(`${month}-01`, { month: 'long' });
const short = (month: string) => dated(`${month}-01`, month.endsWith('-01') ? { month: 'short', year: '2-digit' } : { month: 'short' });
const day = (date: string) => dated(date, { day: 'numeric', month: 'short', year: 'numeric' });

function Tile({ label, amount }: { label: string; amount: number }) {
  return (
    <div className="dpanel ctile">
      <span className="ctile__label">{label}</span>
      <span className="ctile__amount">{money(amount)}</span>
    </div>
  );
}

const Key = ({ line }: { line: CostLine }) => (
  <svg className="ckey" width="10" height="10" aria-hidden="true">
    <circle className={`udot udot--${COST_LINES.findIndex(([k]) => k === line) + 1}`} cx="5" cy="5" r="4" />
  </svg>
);

/** How tall the dearest month stands, in pixels. */
const TALL = 200;

function Bars({ months, lines }: { months: readonly CostMonth[]; lines: readonly CostLine[] }) {
  const most = Math.max(0.01, ...months.map((m) => totalOf(m, lines)));
  return (
    <ol className="cbars">
      {months.map((m, i) => (
        <li key={m.month} className="cbars__month">
          <span className="cbars__total">{money(totalOf(m, lines))}</span>
          <span className="cbars__bar">
            {[...COST_LINES].reverse().map(([k], at) => lines.includes(k) && m.lines[k] > 0 && <span key={k} className={`cbars__part cbars__part--${COST_LINES.length - at}`} style={{ height: `${(m.lines[k] / most) * TALL}px` }} />)}
          </span>
          <span className="cbars__name">
            {short(m.month)}
            {i === months.length - 1 && <span className="cbars__sofar"> so far</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** A row a month, the latest first. */
function Table({ months, lines }: { months: readonly CostMonth[]; lines: readonly CostLine[] }) {
  const columns = COST_LINES.filter(([k]) => lines.includes(k));
  return (
    <table className="dtable ctable">
      <thead>
        <tr>
          <th>Month</th>
          {columns.map(([k, label]) => (
            <th key={k} className="num">
              <Key line={k} />
              <span className="ctable__label">{label}</span>
            </th>
          ))}
          <th className="num">Total</th>
        </tr>
      </thead>
      <tbody>
        {[...months].reverse().map((m) => (
          <tr key={m.month}>
            <td>{short(m.month)}</td>
            {columns.map(([k]) => (
              <td key={k} className={`num ${m.lines[k] ? '' : 'ctable__none'}`}>
                {m.lines[k] ? money(m.lines[k]) : '–'}
              </td>
            ))}
            <td className="num ctable__total">{money(totalOf(m, lines))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Money({ data }: { data: Costs }) {
  // The AI lab is a side project to the game (the owner), so its compute runs are left out until asked for, in the address.
  const compute = useParam('compute') === 'yes';
  const lines = COST_LINES.map(([k]) => k).filter((k) => k !== 'compute' || compute);
  const [now, last] = [data.months.at(-1), data.months.at(-2)];
  return (
    <>
      <div className="ctiles">
        {now && <Tile label={`${long(now.month)} so far`} amount={totalOf(now, lines)} />}
        {last && <Tile label={long(last.month)} amount={totalOf(last, lines)} />}
        {data.months[0] && <Tile label={`Since ${dated(`${data.months[0].month}-01`, { month: 'long', year: 'numeric' })}`} amount={data.months.reduce((a, m) => a + totalOf(m, lines), 0)} />}
      </div>
      <section className="dpanel" aria-label="Costs a month">
        <header className="dpanel__head">
          <h2 className="dpanel__title">Costs a month</h2>
          <span className="dpanel__aside">US dollars{!compute && ', without the AI lab’s compute runs'}</span>
        </header>
        <div className="clegend">
          {COST_LINES.filter(([k]) => data.months.some((m) => m.lines[k] > 0)).map(([k, label]) =>
            k === 'compute' ? (
              <button key={k} type="button" className="ulegend__kind clegend__switch" aria-pressed={compute} onClick={() => setParams({ compute: compute ? null : 'yes' })}>
                <Key line={k} />
                {label}
              </button>
            ) : (
              <span key={k} className="clegend__line">
                <Key line={k} />
                {label}
              </span>
            ),
          )}
        </div>
        <Bars months={data.months} lines={lines} />
      </section>
      <section className="dpanel" aria-label="Month by month">
        <Table months={data.months} lines={lines} />
        {data.unplaced.length > 0 && <p className="cnote">Not counted, not yet known whose: {data.unplaced.map((u) => `${u.service} ${money(u.amount)}`).join(', ')}</p>}
      </section>
      {data.domains.length > 0 && (
        <section className="dpanel" aria-label="Domain names">
          <header className="dpanel__head">
            <h2 className="dpanel__title">Domain names</h2>
            <span className="dpanel__aside">Paid once, spread by the day over the term</span>
          </header>
          <table className="dtable cnames">
            <tbody>
              {data.domains.map((d) => (
                <tr key={d.name + d.from}>
                  <td>{d.name}</td>
                  <td>
                    {day(d.from)} to {day(d.to)}
                  </td>
                  <td className="num">{money(d.paid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}

/** Once this browser's copy is a week old: how often to ask for a newer one. */
const LOOK_EVERY = 6 * 60 * 60_000;

export function CostsPage() {
  // Left up for days: a newer build comes in by itself.
  const newer = useUpdate();
  useEffect(() => {
    if (newer) refreshToUpdate();
  }, [newer]);
  const [data, setData] = useState<Costs | null | undefined>(() => keptCosts() ?? undefined);
  useEffect(() => {
    document.title = 'Costs';
    // A look that fails leaves the numbers up.
    let looked = 0;
    const look = () => {
      if (document.visibilityState !== 'visible' || Date.now() - looked < LOOK_EVERY || !isDue(keptCosts(), Date.now())) return;
      looked = Date.now();
      void fetchCosts().then((next) => {
        if (!next) looked = 0;
        setData((was) => next ?? was ?? null);
      });
    };
    look();
    const timer = setInterval(look, 10 * 60_000);
    document.addEventListener('visibilitychange', look);
    window.addEventListener('online', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('online', look);
    };
  }, []);
  return (
    <main className="dash usage costs">
      <header className="dash__head">
        <h1 className="dash__title">Costs</h1>
        <span className="dash__fresh" role="status">
          {data === undefined ? 'Fetching the numbers…' : data === null ? 'No numbers here yet.' : clock(data.at)}
        </span>
      </header>
      {data && <Money data={data} />}
    </main>
  );
}
