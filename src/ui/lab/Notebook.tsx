// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Notebook (docs/lab-dashboard.md): the lab notebook, a page an entry and
 * a page a part, newest entry first, searchable, every "entry N" a link. Its
 * data is the notebook's public copy (scripts/lab/notebook.mts, as
 * /lab/notebook.json), checked a minute at a time so entries written during a
 * long piece of work turn up as they land. Entries about individual people's
 * play are withheld from that copy, and show as such.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { setParams, useParam } from './address';
import { Markdown } from './markdown';

interface Page {
  id: string;
  kind: 'part' | 'entry';
  title: string;
  date: string | null;
  entry: number | null;
  text: string;
}
interface Notebook {
  at: string;
  commit: string;
  pages: Page[];
  withheld: { entry: number; date: string; reason: string }[];
}

const EVERY = 60_000;
async function fetchNotebook(): Promise<Notebook | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}lab/notebook.json`, { cache: 'no-cache' });
    if (!res.ok) return null;
    const n = (await res.json()) as Notebook;
    return Array.isArray(n.pages) ? n : null;
  } catch {
    return null;
  }
}

type Item = { id: string; kind: 'part' | 'entry' | 'withheld'; title: string; date: string | null; entry: number | null; reason?: string; mark?: string };

export function Notebook() {
  const [nb, setNb] = useState<Notebook | null | undefined>(undefined);
  const [q, setQ] = useState('');
  const asked = useParam('page');
  const view = useRef<HTMLElement>(null);
  useEffect(() => {
    let live = true;
    const load = () => void fetchNotebook().then((n) => live && setNb((old) => (n && old && n.at === old.at ? old : n)));
    load();
    const id = setInterval(() => document.visibilityState === 'visible' && load(), EVERY);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);
  const items = useMemo<Item[]>(() => {
    if (!nb) return [];
    const entries: Item[] = [
      ...nb.pages.filter((p) => p.kind === 'entry').map((p) => ({ id: p.id, kind: 'entry' as const, title: p.title, date: p.date, entry: p.entry })),
      ...nb.withheld.map((w) => ({ id: `e${w.entry}`, kind: 'withheld' as const, title: 'Withheld', date: w.date, entry: w.entry, reason: w.reason })),
    ].sort((a, b) => b.entry! - a.entry!);
    const parts: Item[] = nb.pages.filter((p) => p.kind === 'part').map((p) => ({ id: p.id, kind: 'part' as const, title: p.title.replace(/^Part [IVX]+\. /, ''), date: null, entry: null, mark: /^Part ([IVX]+)\./.exec(p.title)?.[1] ?? '·' }));
    // The entries, newest first; then the reference pages (the notebook's preface and its parts), apart.
    return [...entries, ...parts];
  }, [nb]);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length || !nb) return items;
    const text = new Map(nb.pages.map((p) => [p.id, `${p.title} ${p.text}`.toLowerCase()]));
    return items.filter((it) => words.every((w) => (text.get(it.id) ?? it.title.toLowerCase()).includes(w) || String(it.entry ?? '') === w));
  }, [items, q, nb]);
  if (nb === undefined) return <p className="hint" role="status">Fetching the notebook…</p>;
  if (nb === null) return <p className="hint">The notebook has not been published yet.</p>;
  const chosen = items.find((it) => it.id === asked) ?? items.find((it) => it.entry !== null) ?? items[0];
  const page = chosen ? nb.pages.find((p) => p.id === chosen.id) : undefined;
  const entryIds = items.filter((it) => it.entry !== null).map((it) => it.id);
  const at = chosen ? entryIds.indexOf(chosen.id) : -1;
  const go = (id: string) => {
    setParams({ page: id });
    view.current?.scrollTo?.({ top: 0 });
    document.querySelector('.dash')?.scrollTo?.({ top: 0 });
  };
  const link = (n: number) =>
    items.some((it) => it.entry === n) ? (
      <a
        href={`?tab=notebook&page=e${n}`}
        className="lab-md__entry"
        onClick={(e) => {
          e.preventDefault();
          go(`e${n}`);
        }}
      >
        {n}
      </a>
    ) : null;
  return (
    <section className="lab-results lab-notebook" aria-label="The notebook">
      <aside className="lab-results__list" aria-label="Pages">
        <h2 className="dpanel__title">Notebook</h2>
        <input className="sigma__search" type="search" placeholder="Search the notebook" aria-label="Search the notebook" value={q} onChange={(e) => setQ(e.target.value)} />
        <p className="hint lab-notebook__count" role="status">
          {q ? `${shown.length} of ${items.length} pages` : `${items.filter((i) => i.entry !== null).length} entries · updated ${new Date(nb.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`}
        </p>
        <ul className="lab-notebook__list">
          {shown.map((it, i) => (
            <li key={it.id}>
              {it.kind === 'part' && (i === 0 || shown[i - 1]!.kind !== 'part') && <span className="lab-notebook__group">Reference</span>}
              <button type="button" className={`lab-notebook__item ${it.id === chosen?.id ? 'lab-notebook__item--on' : ''} ${it.kind === 'withheld' ? 'lab-notebook__item--held' : ''}`} onClick={() => go(it.id)}>
                <span className="lab-notebook__no mono">{it.entry ?? it.mark}</span>
                <span className="lab-notebook__title">{it.kind === 'withheld' ? <em>withheld</em> : it.title}</span>
                {it.date && <span className="hint lab-notebook__date">{it.date.slice(5)}</span>}
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <article className="lab-report lab-notebook__page" ref={view} aria-label={chosen?.title}>
        {chosen && (
          <>
            <header className="lab-report__head">
              <p className="hint">
                {chosen.entry !== null ? `Entry ${chosen.entry}` : chosen.mark && chosen.mark !== '·' ? `Part ${chosen.mark}` : 'The notebook'}
                {chosen.date && ` · ${chosen.date}`}
              </p>
              <h2 className="lab-report__title">{chosen.kind === 'withheld' ? `Entry ${chosen.entry}: withheld` : chosen.title}</h2>
              {at >= 0 && (
                <nav className="lab-notebook__nav" aria-label="Neighbouring entries">
                  <button type="button" className="btn btn--quiet btn--small" disabled={at >= entryIds.length - 1} onClick={() => go(entryIds[at + 1]!)}>
                    ← Earlier
                  </button>
                  <button type="button" className="btn btn--quiet btn--small" disabled={at <= 0} onClick={() => go(entryIds[at - 1]!)}>
                    Later →
                  </button>
                </nav>
              )}
            </header>
            <div className="dpanel dpanel--wide">
              {chosen.kind === 'withheld' ? (
                <p className="hint">Withheld from the public notebook: {chosen.reason}. People’s play is published only as populations of at least ten games; this entry stays in the repository.</p>
              ) : (
                <Markdown text={page?.text ?? ''} entryLink={link} />
              )}
            </div>
          </>
        )}
      </article>
    </section>
  );
}
