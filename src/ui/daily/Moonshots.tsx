// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The moonshot puzzles by number (docs/daily.md, *To share*): `/moonshots` lists them, `/moonshots/3` is the third, on
 * the daily's own page (Daily.tsx). For the owner to send to friends: nothing on the site leads here, and search engines
 * are asked to leave it out.
 */
import { useEffect, useState } from 'react';
import { PUZZLES, puzzleAt } from '../../daily/moonshot';
import { gameHref, homeHref } from '../gameList';
import { pathHere } from '../home';
import { Daily } from './Daily';
import { loadProgress } from './progress';

/** The number the address names, or null for the list: also for one there is no puzzle of. */
function numberAsked(): number | null {
  const n = Number(/^moonshots\/(\d+)$/.exec(pathHere())?.[1]);
  return puzzleAt(n) ? n : null;
}

export function Moonshots() {
  const [puzzle] = useState(numberAsked);
  useEffect(() => {
    const tag = Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex' });
    document.head.append(tag);
    return () => tag.remove();
  }, []);
  return puzzle === null ? <List /> : <Daily puzzle={puzzle} />;
}

function List() {
  useEffect(() => {
    document.title = 'Moonshot Puzzles';
  }, []);
  return (
    <main className="moonshots">
      <a className="moonshots__home" href={homeHref()}>
        tiny-deal
      </a>
      <h1 className="moonshots__title">Moonshot Puzzles</h1>
      <ol className="moonshots__list">
        {Array.from({ length: PUZZLES }, (_, i) => i + 1).map((n) => {
          const { shot } = loadProgress('puzzle', n, puzzleAt(n)!.seed);
          return (
            <li key={n}>
              <a className={shot ? 'moonshots__one moonshots__one--shot' : 'moonshots__one'} href={gameHref(`moonshots/${n}`)} aria-label={`Puzzle ${n}${shot ? ', won' : ''}`}>
                {n}
              </a>
            </li>
          );
        })}
      </ol>
    </main>
  );
}
