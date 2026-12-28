// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The little Markdown the lab notebook is written in (docs/notebook.md), drawn
 * as elements, never as HTML: paragraphs, "- " and "1. " lists (an item runs
 * on over indented lines), pipe tables, fenced code, rules, and inline
 * **bold**, *italic*, `code` and bare links. "Entry 70", "entries 61 and 94"
 * become links to those pages, through `entryLink`.
 */
import { Fragment, type ReactNode } from 'react';

type Block =
  | { t: 'p'; text: string }
  | { t: 'ul' | 'ol'; items: string[]; start: number }
  | { t: 'table'; head: string[]; rows: string[][]; align: ('left' | 'right' | 'center' | undefined)[] }
  | { t: 'code'; text: string }
  | { t: 'hr' }
  | { t: 'h'; level: number; text: string };

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

export function parse(md: string): Block[] {
  const lines = md.split('\n');
  const out: Block[] = [];
  let i = 0;
  const isList = (l: string) => /^- /.test(l) || /^\d+\. /.test(l);
  while (i < lines.length) {
    const l = lines[i]!;
    if (!l.trim()) {
      i++;
      continue;
    }
    if (/^```/.test(l)) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i]!)) body.push(lines[i++]!);
      i++;
      out.push({ t: 'code', text: body.join('\n') });
      continue;
    }
    if (/^---+$/.test(l.trim())) {
      out.push({ t: 'hr' });
      i++;
      continue;
    }
    const h = /^(#{1,6}) (.*)$/.exec(l);
    if (h) {
      out.push({ t: 'h', level: h[1]!.length, text: h[2]! });
      i++;
      continue;
    }
    if (/^\|/.test(l) && /^\|?\s*:?-{3,}/.test(lines[i + 1] ?? '')) {
      const head = cells(l);
      const align = cells(lines[i + 1]!).map((c) => (/^:-+:$/.test(c) ? 'center' : /-+:$/.test(c) ? 'right' : /^:-+/.test(c) ? 'left' : undefined));
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && /^\|/.test(lines[i]!)) rows.push(cells(lines[i++]!));
      out.push({ t: 'table', head, rows, align });
      continue;
    }
    if (isList(l)) {
      const ordered = /^\d+\. /.test(l);
      const start = ordered ? Number(/^(\d+)/.exec(l)![1]) : 1;
      const items: string[] = [];
      while (i < lines.length && (ordered ? /^\d+\. /.test(lines[i]!) : /^- /.test(lines[i]!))) {
        let item = lines[i]!.replace(/^(- |\d+\. )/, '');
        i++;
        // An item runs on over indented lines (and over a blank line, when the next line is indented too).
        while (i < lines.length && (/^\s{2,}\S/.test(lines[i]!) || (!lines[i]!.trim() && /^\s{2,}\S/.test(lines[i + 1] ?? '')))) {
          item += lines[i]!.trim() ? ` ${lines[i]!.trim()}` : '\n\n';
          i++;
        }
        items.push(item);
        if (i < lines.length && !lines[i]!.trim() && i + 1 < lines.length && (ordered ? /^\d+\. /.test(lines[i + 1]!) : /^- /.test(lines[i + 1]!))) i++;
      }
      out.push({ t: ordered ? 'ol' : 'ul', items, start });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !isList(lines[i]!) && !/^```|^---+$|^#{1,6} /.test(lines[i]!) && !(/^\|/.test(lines[i]!) && /^\|?\s*:?-{3,}/.test(lines[i + 1] ?? ''))) para.push(lines[i++]!.trim());
    out.push({ t: 'p', text: para.join(' ') });
  }
  return out;
}

const ENTRY = /\b([Ee]ntr(?:y|ies)) (\d+(?:(?:, | and | to |–)\d+)*)/g;
const INLINE = /(\*\*[^*]+?\*\*|\*[^*\s][^*]*?\*|`[^`]+`|https?:\/\/[^\s)<]+[^\s)<.,;:])/g;

function withEntries(text: string, key: string, entryLink?: (n: number) => ReactNode): ReactNode[] {
  if (!entryLink) return [text];
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(ENTRY)) {
    out.push(text.slice(last, m.index));
    out.push(`${m[1]} `);
    const nums = m[2]!;
    let j = 0;
    for (const part of nums.split(/(\d+)/)) {
      if (/^\d+$/.test(part)) out.push(<Fragment key={`${key}-${m.index}-${j++}`}>{entryLink(Number(part)) ?? part}</Fragment>);
      else if (part) out.push(part);
    }
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

export function inline(text: string, entryLink?: (n: number) => ReactNode): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (/^\*\*.+\*\*$/.test(part)) return <strong key={i}>{inline(part.slice(2, -2), entryLink)}</strong>;
    if (/^\*[^*].*\*$/.test(part)) return <em key={i}>{inline(part.slice(1, -1), entryLink)}</em>;
    if (/^`.+`$/.test(part)) return <code key={i}>{part.slice(1, -1)}</code>;
    if (/^https?:\/\//.test(part))
      return (
        <a key={i} href={part} target="_blank" rel="noopener noreferrer">
          {part.replace(/^https?:\/\//, '')}
        </a>
      );
    return <Fragment key={i}>{withEntries(part, String(i), entryLink)}</Fragment>;
  });
}

export function Markdown({ text, entryLink }: { text: string; entryLink?: (n: number) => ReactNode }) {
  const blocks = parse(text);
  const item = (s: string) => s.split('\n\n').map((p, k) => (k ? <p key={k}>{inline(p, entryLink)}</p> : <Fragment key={k}>{inline(p, entryLink)}</Fragment>));
  return (
    <div className="lab-prose lab-md">
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'p':
            return <p key={i}>{inline(b.text, entryLink)}</p>;
          case 'h': {
            const H = `h${Math.min(6, b.level + 2)}` as 'h3' | 'h4' | 'h5' | 'h6';
            return <H key={i}>{inline(b.text, entryLink)}</H>;
          }
          case 'ul':
            return (
              <ul key={i}>
                {b.items.map((x, j) => (
                  <li key={j}>{item(x)}</li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={i} start={b.start}>
                {b.items.map((x, j) => (
                  <li key={j}>{item(x)}</li>
                ))}
              </ol>
            );
          case 'table':
            return (
              <div key={i} className="sigma__scroll">
                <table className="dtable lab-md__table">
                  <thead>
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={j} style={b.align[j] ? { textAlign: b.align[j] } : undefined}>
                          {inline(c, entryLink)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>
                        {r.map((c, k) => (
                          <td key={k} style={b.align[k] ? { textAlign: b.align[k] } : undefined}>
                            {inline(c, entryLink)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'code':
            return (
              <pre key={i} className="lab-md__code">
                <code>{b.text}</code>
              </pre>
            );
          case 'hr':
            return <hr key={i} />;
        }
      })}
    </div>
  );
}
