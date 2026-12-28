// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Reports (docs/lab-dashboard.md; Results until 2026-10-12): the landing space for a run's results,
 * written up (the owner, 2026-10-11): crosstabs, charts, calibration, what a
 * tournament or a test found, as would once have been a page of its own. A
 * report is data, blocks of a few kinds drawn here, so a new one is a file in
 * lab-digest/reports/ and never new code.
 */
import { Fragment, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { setParams, useParam } from './address';
import { Books } from './GameBook';
import { diverge, fetchReport, fetchReports, sortKey, type Block, type Report, type ReportSummary } from './reports';

export function Results() {
  const [list, setList] = useState<ReportSummary[] | null>(null);
  const asked = useParam('report');
  useEffect(() => {
    let live = true;
    void fetchReports().then((l) => live && setList(l?.reports ?? []));
    return () => {
      live = false;
    };
  }, []);
  const chosen = asked ?? list?.[0]?.id ?? null;
  return (
    <section className="lab-results" aria-label="Reports">
      <aside className="lab-results__list" aria-label="Reports">
        <h2 className="dpanel__title">Reports</h2>
        {list === null ? (
          <p className="hint" role="status">
            Fetching the reports…
          </p>
        ) : list.length === 0 ? (
          <p className="hint">No reports yet: a run’s results are written up here once it is in.</p>
        ) : (
          <ul className="lab-vault__list">
            {list.map((r) => (
              <li key={r.id}>
                <button type="button" className={`lab-vault__run ${r.id === chosen ? 'lab-vault__run--on' : ''}`} onClick={() => setParams({ report: r.id })}>
                  <strong>{r.title}</strong>
                  <span className="hint">
                    {r.status === 'draft' ? 'draft · ' : ''}
                    {new Date(r.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                    {r.entry !== null ? ` · notebook ${r.entry}` : ''}
                  </span>
                  <span className="mono hint">{r.run}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
      {chosen && <ReportView key={chosen} id={chosen} />}
    </section>
  );
}

function ReportView({ id }: { id: string }) {
  const [r, setR] = useState<Report | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void fetchReport(id).then((x) => live && setR(x));
    return () => {
      live = false;
    };
  }, [id]);
  if (r === undefined) return <p className="hint" role="status">Fetching the report…</p>;
  if (r === null) return <p className="hint">No such report: {id}</p>;
  return (
    <article className="lab-report" aria-label={r.title}>
      <header className="lab-report__head">
        <h2 className="lab-report__title">
          {r.title}
          {r.status === 'draft' && <span className="chip-s chip-s--panel lab-report__status">draft</span>}
        </h2>
        <p className="lab-report__summary">{r.summary}</p>
        <p className="hint">
          <span className="mono">{r.run}</span> · written {new Date(r.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
          {r.entry !== null && <> · notebook entry {r.entry}</>} ·{' '}
          <button type="button" className="btn btn--quiet btn--small" onClick={() => setParams({ tab: 'vault', run: r.run, report: null }, true)}>
            its games in the Vault
          </button>
        </p>
      </header>
      {r.blocks.map((b, k) => (
        <BlockView key={b.id ?? k} block={b} report={r.id} />
      ))}
    </article>
  );
}

function BlockView({ block: b, report }: { block: Block; report: string }) {
  const body = (() => {
    switch (b.kind) {
      case 'text':
        return <Prose text={b.text ?? ''} />;
      case 'prediction':
        return <Prose text={b.text ?? ''} />;
      case 'kpis':
        return <Kpis block={b} />;
      case 'table':
        return <Table block={b} />;
      case 'heatmap':
        return <Heatmap block={b} />;
      case 'scatter':
        return <Scatter block={b} />;
      case 'forest':
        return <Forest block={b} />;
      case 'lines':
        return <Lines block={b} />;
      case 'books':
        return b.books?.length ? <Books report={report} books={b.books} /> : null;
      default:
        return null;
    }
  })();
  if (b.kind === 'kpis') return body;
  if (b.kind === 'prediction')
    return (
      <section className={`lab-report__prediction lab-report__prediction--${b.verdict ?? 'open'}`}>
        <header>
          <span className={`verdict verdict--${b.verdict ?? 'open'}`}>{VERDICT[b.verdict ?? ''] ?? b.verdict ?? 'open'}</span>
          <strong>{b.title}</strong>
        </header>
        {body}
      </section>
    );
  return (
    <section className={`dpanel dpanel--wide lab-report__block lab-report__block--${b.kind}`} id={b.id}>
      {b.title && (
        <header className="dpanel__head">
          <h3 className="dpanel__title">{b.title}</h3>
        </header>
      )}
      {b.note && <p className="hint lab-report__note">{b.note}</p>}
      {body}
    </section>
  );
}
const VERDICT: Record<string, string> = { right: 'Right', partly: 'Partly', wrong: 'Wrong', open: 'Open' };

/** A little Markdown: paragraphs, "- " lists, **bold** and `code`. Built as elements, never as HTML. */
function Prose({ text }: { text: string }) {
  const inline = (s: string): ReactNode[] =>
    s.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) =>
      part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part.startsWith('`') && part.endsWith('`') ? <code key={i}>{part.slice(1, -1)}</code> : <Fragment key={i}>{part}</Fragment>,
    );
  const paras = text.split(/\n\s*\n/);
  return (
    <div className="lab-prose">
      {paras.map((p, i) => {
        const lines = p.split('\n');
        if (lines.every((l) => l.startsWith('- ')))
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>{inline(l.slice(2))}</li>
              ))}
            </ul>
          );
        return <p key={i}>{inline(p)}</p>;
      })}
    </div>
  );
}

function Kpis({ block: b }: { block: Block }) {
  return (
    <div className="lab-kpis">
      {(b.kpis ?? []).map((k) => (
        <div key={k.label} className="lab-kpi">
          <span className="lab-kpi__label">{k.label}</span>
          <strong className="lab-kpi__value">{k.value}</strong>
          {k.sub && <span className="hint lab-kpi__sub">{k.sub}</span>}
        </div>
      ))}
    </div>
  );
}

function Table({ block: b }: { block: Block }) {
  const cols = b.columns ?? [];
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const rows = useMemo(() => {
    const rs = [...(b.rows ?? [])];
    if (!sort) return rs;
    return rs.sort((x, y) => {
      const a = sortKey(x[sort.key] ?? null), c = sortKey(y[sort.key] ?? null);
      return (typeof a === 'number' && typeof c === 'number' ? a - c : String(a).localeCompare(String(c), 'en', { numeric: true })) * sort.dir;
    });
  }, [b.rows, sort]);
  return (
    <div className="sigma__scroll">
      <table className="dtable lab-report__table">
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.key} className={c.num ? 'num' : ''} title={c.title} aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                <button type="button" className="sigma__sort" onClick={() => setSort({ key: c.key, dir: sort?.key === c.key ? (-sort.dir as 1 | -1) : c.num ? -1 : 1 })}>
                  {c.label}
                  {sort?.key === c.key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {cols.map((c) => (
                <td key={c.key} className={`${c.num ? 'num' : ''} ${c.mono ? 'mono' : ''}`}>
                  {r[c.key] === null || r[c.key] === undefined ? '—' : String(r[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A cell's colour on the block's diverging scale: green above the middle, red below, clear at it. */
const shade = (t: number) => (t >= 0 ? `rgba(122, 176, 72, ${(0.08 + 0.55 * t).toFixed(3)})` : `rgba(214, 86, 78, ${(0.08 + 0.55 * -t).toFixed(3)})`);

function Heatmap({ block: b }: { block: Block }) {
  const rows = b.rowLabels ?? [], cols = b.colLabels ?? [];
  const s = b.scale ?? { min: -1, mid: 0, max: 1 };
  // A square crosstab numbers its columns: its labels are its rows'.
  const square = rows.length === cols.length && rows.every((r, i) => r === cols[i]);
  return (
    <div className="sigma__scroll">
      <div className={`lab-heat ${square ? 'lab-heat--square' : ''}`} style={{ gridTemplateColumns: `minmax(8rem, max-content) repeat(${cols.length}, minmax(${square ? '2.1rem' : '5.5rem'}, 1fr))` }} role="table" aria-label={b.title}>
        <span role="columnheader" />
        {cols.map((c, j) => (
          <span key={j} role="columnheader" className="lab-heat__col" title={c}>
            {square ? j + 1 : c}
          </span>
        ))}
        {rows.map((r, i) => (
          <Fragment key={i}>
            <span role="rowheader" className="lab-heat__row mono">
              {square && <span className="hint">{i + 1} </span>}
              {r}
            </span>
            {cols.map((c, j) => {
              const v = b.cells?.[i]?.[j];
              const has = v !== null && v !== undefined;
              return (
                <span key={j} role="cell" className={`lab-heat__cell ${has ? '' : 'lab-heat__cell--empty'}`} style={has ? { background: shade(diverge(v, s)) } : undefined} title={has ? `${r} · ${c}: ${b.cellText?.[i]?.[j]?.replace(/\n/g, ' ') ?? v}` : undefined}>
                  {has ? (b.cellText?.[i]?.[j] ?? String(v)) : ''}
                </span>
              );
            })}
          </Fragment>
        ))}
      </div>
      {(s.low || s.high) && (
        <p className="hint lab-heat__key">
          <span className="lab-heat__swatch" style={{ background: shade(-1) }} /> {s.low} <span className="lab-heat__swatch" style={{ background: shade(0) }} /> even <span className="lab-heat__swatch" style={{ background: shade(1) }} /> {s.high}
        </p>
      )}
    </div>
  );
}

const GROUPS = ['Bare', 'PIMC', 'ISMCTS', 'MOISMCTS'];
/** The groups present, in the searches' order. */
const byGroup = (gs: (string | undefined)[]) => [...new Set(gs.filter((g): g is string => !!g))].sort((a, b) => (GROUPS.indexOf(a) + 99) % 99 - (GROUPS.indexOf(b) + 99) % 99);
const groupClass = (g?: string) => `grp--${Math.max(0, GROUPS.indexOf(g ?? '')) + (GROUPS.includes(g ?? '') ? 0 : 4)}`;

function Legend({ groups }: { groups: string[] }) {
  return (
    <p className="lab-legend hint">
      {groups.map((g) => (
        <span key={g} className="lab-legend__item">
          <span className={`lab-legend__dot ${groupClass(g)}`} /> {g}
        </span>
      ))}
    </p>
  );
}

function Forest({ block: b }: { block: Block }) {
  const items = b.items ?? [];
  const lo = Math.min(...items.map((i) => i.lo), b.zero ?? Infinity);
  const hi = Math.max(...items.map((i) => i.hi), b.zero ?? -Infinity);
  const pad = (hi - lo) * 0.04;
  const at = (v: number) => `${(((v - (lo - pad)) / (hi - lo + 2 * pad)) * 100).toFixed(2)}%`;
  const groups = byGroup(items.map((i) => i.group));
  // Whole numbers for ratings; a forest of small quantities (scoring tricks) keeps the decimals it needs.
  const digits = hi - lo < 2 ? 2 : hi - lo < 20 ? 1 : 0;
  const fmt = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`;
  return (
    <>
      {groups.length > 1 && <Legend groups={groups} />}
      <div className="lab-forest" role="table" aria-label={b.title}>
        {items.map((i) => (
          <div key={i.label} className="lab-forest__row" role="row">
            <span className="lab-forest__label mono" role="rowheader">
              {i.label}
            </span>
            <span className="lab-forest__track" role="cell" title={`${i.label}: ${fmt(i.value)} [${fmt(i.lo)}, ${fmt(i.hi)}]`}>
              {b.zero !== undefined && <span className="lab-forest__zero" style={{ left: at(b.zero) }} />}
              <span className={`lab-forest__range ${groupClass(i.group)}`} style={{ left: at(i.lo), width: `calc(${at(i.hi)} - ${at(i.lo)})` }} />
              <span className={`lab-forest__dot ${groupClass(i.group)}`} style={{ left: at(i.value) }} />
            </span>
            <span className="lab-forest__value num" role="cell">
              {fmt(i.value)} <span className="hint">[{fmt(i.lo)}, {fmt(i.hi)}]</span>
            </span>
            <span className="lab-forest__sub hint num" role="cell">
              {i.sub}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function Scatter({ block: b }: { block: Block }) {
  const pts = b.points ?? [];
  const [hover, setHover] = useState<string | null>(null);
  const W = 760, H = 420, L = 52, R = 16, T = 14, B = 44;
  const log = !!b.x?.log;
  const fx = (v: number) => (log ? Math.log10(Math.max(v, 1e-6)) : v);
  const xs = pts.map((p) => fx(p.x));
  const span = Math.max(...xs) - Math.min(...xs) || 1;
  const x0 = Math.min(...xs) - span * 0.03, x1 = Math.max(...xs) + span * 0.03;
  const ys = pts.flatMap((p) => [p.lo ?? p.y, p.hi ?? p.y]);
  const yPad = (Math.max(...ys) - Math.min(...ys)) * 0.06;
  const y0 = Math.min(...ys) - yPad, y1 = Math.max(...ys) + yPad;
  const px = (v: number) => L + ((fx(v) - x0) / (x1 - x0)) * (W - L - R);
  const py = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const ticksX = log ? Array.from({ length: Math.floor(x1) - Math.ceil(x0) + 1 }, (_, k) => 10 ** (Math.ceil(x0) + k)) : [];
  const step = niceStep((y1 - y0) / 6);
  const ticksY = Array.from({ length: Math.floor(y1 / step) - Math.ceil(y0 / step) + 1 }, (_, k) => (Math.ceil(y0 / step) + k) * step);
  const frontier = pts.filter((p) => p.on).sort((a, c) => a.x - c.x);
  const groups = byGroup(pts.map((p) => p.group));
  const unit = b.x?.unit ?? '';
  const tickText = (v: number) => (v >= 1000 ? `${v / 1000} s` : `${v} ${unit}`);
  return (
    <>
      {groups.length > 1 && <Legend groups={groups} />}
      <figure className="lab-scatter">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={b.title}>
          {ticksY.map((v) => (
            <g key={`y${v}`}>
              <line x1={L} x2={W - R} y1={py(v)} y2={py(v)} className={v === 0 ? 'lab-scatter__zero' : 'lab-scatter__grid'} />
              <text x={L - 6} y={py(v) + 4} textAnchor="end" className="lab-scatter__tick">
                {v > 0 ? `+${v}` : v}
              </text>
            </g>
          ))}
          {ticksX.map((v) => (
            <g key={`x${v}`}>
              <line x1={px(v)} x2={px(v)} y1={T} y2={H - B} className="lab-scatter__grid" />
              <text x={px(v)} y={H - B + 16} textAnchor="middle" className="lab-scatter__tick">
                {tickText(v)}
              </text>
            </g>
          ))}
          <text x={(L + W - R) / 2} y={H - 6} textAnchor="middle" className="lab-scatter__axis">
            {b.x?.label}
            {log ? ' (log scale)' : ''}
          </text>
          <text x={14} y={(T + H - B) / 2} textAnchor="middle" transform={`rotate(-90 14 ${(T + H - B) / 2})`} className="lab-scatter__axis">
            {b.y?.label}
          </text>
          {frontier.length > 1 && <polyline points={frontier.map((p) => `${px(p.x)},${py(p.y)}`).join(' ')} className="lab-scatter__frontier" />}
          {pts.map((p) => (
            <g key={p.label} className={`lab-scatter__pt ${groupClass(p.group)} ${hover === p.label ? 'lab-scatter__pt--on' : ''}`} onMouseEnter={() => setHover(p.label)} onMouseLeave={() => setHover(null)}>
              <title>{`${p.label}: ${p.y > 0 ? '+' : ''}${Math.round(p.y)}${p.lo !== undefined ? ` [${Math.round(p.lo)}, ${Math.round(p.hi ?? p.y)}]` : ''}, ${p.x < 10 ? p.x.toFixed(2) : Math.round(p.x)} ${unit}`}</title>
              {p.lo !== undefined && p.hi !== undefined && <line x1={px(p.x)} x2={px(p.x)} y1={py(p.lo)} y2={py(p.hi)} className="lab-scatter__range" />}
              <circle cx={px(p.x)} cy={py(p.y)} r={p.on ? 5.5 : 4} className="lab-scatter__dot" />
              {(p.on || hover === p.label) && (
                <text x={px(p.x) > W * 0.72 ? px(p.x) - 8 : px(p.x) + 8} y={py(p.y) - 7} textAnchor={px(p.x) > W * 0.72 ? 'end' : 'start'} className={`lab-scatter__label ${p.on ? 'lab-scatter__label--on' : ''}`}>
                  {p.label}
                </text>
              )}
            </g>
          ))}
        </svg>
        <figcaption className="hint">Labelled: the frontier. Hover a point for its name.</figcaption>
      </figure>
    </>
  );
}

/**
 * Lines over x (a trick, a chance), each series in its slot's colour (its `group`, s1 to s8, so an entity keeps
 * its colour across a report's charts; a refit dashed in its original's), with its band; a crosshair and a
 * tooltip of every series' value at the nearest x; a diagonal or a level line for reference.
 */
function Lines({ block: b }: { block: Block }) {
  const series = b.series ?? [];
  const [at, setAt] = useState<number | null>(null);
  const W = 760, H = 340, L = 52, R = 16, T = 12, B = 40;
  const allX = [...new Set(series.flatMap((s) => s.xs))].sort((a, c) => a - c);
  const ys = series.flatMap((s) => [...s.values, ...(s.lo ?? []), ...(s.hi ?? [])]).filter((v): v is number => v !== null && Number.isFinite(v));
  if (!allX.length || !ys.length) return null;
  const diagonal = b.ref === 'diagonal';
  const level = b.ref !== undefined && !diagonal ? Number(b.ref) : null;
  let y0 = Math.min(...ys, ...(level !== null ? [level] : [])), y1 = Math.max(...ys, ...(level !== null ? [level] : []));
  if (diagonal) [y0, y1] = [Math.min(y0, allX[0]!), Math.max(y1, allX.at(-1)!)];
  const pad = (y1 - y0 || 1) * 0.06;
  y0 -= pad;
  y1 += pad;
  const x0 = allX[0]!, x1 = allX.at(-1)!;
  const px = (v: number) => L + ((v - x0) / (x1 - x0 || 1)) * (W - L - R);
  const py = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const step = niceStep((y1 - y0) / 6);
  const ticksY = Array.from({ length: Math.floor(y1 / step) - Math.ceil(y0 / step) + 1 }, (_, k) => +((Math.ceil(y0 / step) + k) * step).toFixed(6));
  const ticksX = b.xLabels ? allX : niceTicks(x0, x1);
  const xText = (v: number) => (b.xLabels ? (b.xLabels[allX.indexOf(v)] ?? String(v)) : String(+v.toFixed(2)));
  const fmt = (v: number) => (Math.abs(v) >= 10 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(3));
  const path = (xs: number[], vs: (number | null)[]) => {
    let d = '';
    let pen = false;
    xs.forEach((x, i) => {
      const v = vs[i];
      if (v === null || v === undefined || !Number.isFinite(v)) return void (pen = false);
      d += `${pen ? 'L' : 'M'}${px(x).toFixed(1)},${py(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const band = (xs: number[], lo: (number | null)[], hi: (number | null)[]) => {
    const ok = xs.map((_, i) => lo[i] !== null && hi[i] !== null && Number.isFinite(lo[i]!) && Number.isFinite(hi[i]!));
    const idx = xs.map((_, i) => i).filter((i) => ok[i]);
    if (idx.length < 2) return '';
    return `M${idx.map((i) => `${px(xs[i]!).toFixed(1)},${py(hi[i]!).toFixed(1)}`).join('L')}L${[...idx].reverse().map((i) => `${px(xs[i]!).toFixed(1)},${py(lo[i]!).toFixed(1)}`).join('L')}Z`;
  };
  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    let best = allX[0]!;
    for (const v of allX) if (Math.abs(px(v) - x) < Math.abs(px(best) - x)) best = v;
    setAt(best);
  };
  const tipX = at === null ? 0 : px(at);
  return (
    <>
      {series.length > 1 && (
        <p className="lab-legend hint">
          {series.map((s) => (
            <span key={s.label} className="lab-legend__item">
              <svg width="22" height="8" aria-hidden="true">
                <line x1="1" x2="21" y1="4" y2="4" className={`lab-lines__key ${serClass(s.group)} ${s.dash ? 'lab-lines__line--dash' : ''}`} />
              </svg>
              {s.label}
            </span>
          ))}
        </p>
      )}
      <figure className="lab-scatter lab-lines">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={b.title} onMouseMove={onMove} onMouseLeave={() => setAt(null)}>
          {ticksY.map((v) => (
            <g key={`y${v}`}>
              <line x1={L} x2={W - R} y1={py(v)} y2={py(v)} className="lab-scatter__grid" />
              <text x={L - 6} y={py(v) + 4} textAnchor="end" className="lab-scatter__tick">
                {fmt(v)}
              </text>
            </g>
          ))}
          {ticksX.map((v) => (
            <text key={`x${v}`} x={px(v)} y={H - B + 16} textAnchor="middle" className="lab-scatter__tick">
              {xText(v)}
            </text>
          ))}
          <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle" className="lab-scatter__axis">
            {b.x?.label}
          </text>
          <text x={14} y={(T + H - B) / 2} textAnchor="middle" transform={`rotate(-90 14 ${(T + H - B) / 2})`} className="lab-scatter__axis">
            {b.y?.label}
          </text>
          {diagonal && <line x1={px(Math.max(x0, y0))} y1={py(Math.max(x0, y0))} x2={px(Math.min(x1, y1))} y2={py(Math.min(x1, y1))} className="lab-scatter__zero" strokeDasharray="4 4" />}
          {level !== null && <line x1={L} x2={W - R} y1={py(level)} y2={py(level)} className="lab-scatter__zero" />}
          {series.map((s) => s.lo && s.hi && <path key={`b${s.label}`} d={band(s.xs, s.lo, s.hi)} className={`lab-lines__band ${serClass(s.group)}`} />)}
          {series.map((s) => (
            <g key={s.label} className={serClass(s.group)}>
              <path d={path(s.xs, s.values)} className={`lab-lines__line ${s.dash ? 'lab-lines__line--dash' : ''}`} />
              {s.xs.map((x, i) => (s.values[i] === null || !Number.isFinite(s.values[i]!) ? null : <circle key={i} cx={px(x)} cy={py(s.values[i]!)} r={at === x ? 4 : 2.2} className="lab-lines__dot" />))}
            </g>
          ))}
          {at !== null && <line x1={tipX} x2={tipX} y1={T} y2={H - B} className="lab-lines__cross" />}
        </svg>
        {at !== null && (
          <div className="lab-lines__tip" style={{ left: `${(tipX / W) * 100}%`, transform: tipX > W * 0.6 ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)' }}>
            <strong>{b.x?.label ? `${b.x.label} ` : ''}{xText(at)}</strong>
            {series.map((s) => {
              const i = s.xs.indexOf(at);
              const v = i < 0 ? null : s.values[i];
              if (v === null || v === undefined || !Number.isFinite(v)) return null;
              const lo = s.lo?.[i], hi = s.hi?.[i];
              return (
                <span key={s.label} className="lab-lines__tiprow">
                  <span className={`lab-legend__dot ${serClass(s.group)}`} style={{ background: 'var(--ser)' }} /> {s.label} <span className="num">{fmt(v)}</span>
                  {lo !== null && lo !== undefined && hi !== null && hi !== undefined && <span className="hint num"> [{fmt(lo)}, {fmt(hi)}]</span>}
                </span>
              );
            })}
          </div>
        )}
        {b.note === undefined && <figcaption className="hint">Hover for every series’ value.</figcaption>}
      </figure>
    </>
  );
}
const serClass = (g?: string) => `ser--${/^s([1-8])$/.exec(g ?? '')?.[1] ?? '1'}`;
function niceTicks(a: number, c: number) {
  const st = niceStep((c - a) / 6);
  const out: number[] = [];
  for (let v = Math.ceil(a / st) * st; v <= c + 1e-9; v += st) out.push(+v.toFixed(6));
  return out;
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}
