// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The demo's fingertip, and its tab under the felt's band: what it is going round, and a panel to pause it, go on to
 * the next game, keep it on one, or see it through X-ray. Over the table and never part of it (CLAUDE.md, rule 1).
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { askedInWords, rulesOffered } from '../dealRules';
import { GAMES, gameHref, gameLabel, homeHref, type GameKey } from '../gameList';
import { AT_HOME, pathIs } from '../home';
import { setXray, useXray } from '../xray/mode';
import { demo, nextGame, onDemo, setDemo, switchDemo } from './mode';
import { PARTS, walkSays } from './tour';
import { demoPlayer } from './player';

/** Whether Sam sits, as the address says it, for a page opened from here to keep. */
const SAM = { turns: '', always: '&friend', never: '&friend=off' } as const;

export default function DemoPanel() {
  const { only, paused, tour } = useSyncExternalStore(onDemo, demo);
  const { on: xray } = useXray();
  const [open, setOpen] = useState(false);
  const finger = useRef<HTMLDivElement>(null);
  useEffect(() => {
    demoPlayer().finger = finger.current;
  }, []);

  /** The game this page is, by which its rules are offered and said: as it was dealt, whatever the count has got to since. */
  const [here] = useState(() => GAMES.find((g) => pathIs(g.path))?.key ?? null);
  const [rules] = useState(() => (here ? askedInWords(here) : ''));
  const [offered] = useState(() => (here ? rulesOffered(here) : []));

  /** Go round `game` alone, or all of them from the one on the table. */
  const cycle = (game: GameKey | null) => {
    const here = GAMES.findIndex((g) => pathIs(g.path));
    setDemo({ only: game, done: game ? 0 : Math.max(0, here), paused: false, ...(tour ? { tour: { part: 0, step: 0, n: null } } : {}) });
    setOpen(false);
    if (tour ? !AT_HOME : game && (AT_HOME || GAMES[here]?.key !== game)) demoPlayer().home();
  };
  const choice = (label: string, game: GameKey | null) => (
    <button key={label} type="button" className="demo__do" aria-pressed={only === game} onClick={() => cycle(game)}>
      {label}
    </button>
  );
  /** What it does with a game, which is a mode of the page: walks its ways in and out (tour.ts), or plays it through. */
  const kind = (label: string, walks: boolean) => (
    <button type="button" className="demo__do" aria-pressed={(tour !== undefined) === walks} onClick={() => location.assign(`${only ? gameHref(only) : homeHref()}?demo${walks ? '=tour' : ''}`)}>
      {label}
    </button>
  );
  /** A walk's three buttons, a music player's, always in sight. */
  const deck = tour && (
    <div className="demo__deck">
      <button type="button" className="demo__tab" title="This part again; twice for the one before" aria-label="Back: this part again" onClick={() => demoPlayer().back()}>
        {'⏮\uFE0E'}
      </button>
      <button type="button" className="demo__tab" aria-label={paused ? 'Carry on' : 'Pause'} title={paused ? 'Carry on' : 'Pause'} onClick={() => setDemo({ paused: !paused })}>
        {paused ? '▶' : '❚❚'}
      </button>
      <button type="button" className="demo__tab" title="On to the next part" aria-label="Next part" onClick={() => demoPlayer().part()}>
        {'⏭\uFE0E'}
      </button>
    </div>
  );
  return (
    <>
      <div className="demo">
        <button type="button" className="demo__tab" aria-expanded={open} onClick={() => setOpen(!open)}>
          {tour ? walkSays() : paused ? 'Demo paused' : rules ? `Demo · ${rules}` : only ? 'Demo · 1 game' : 'Demo'}
        </button>
        {deck}
        {open && (
          <div className="demo__panel" role="group" aria-label="Demo">
            <div className="demo__row">
              <button
                type="button"
                className="demo__do"
                onClick={() => {
                  setDemo({ paused: !paused });
                  setOpen(false);
                }}
              >
                {paused ? 'Carry on' : 'Pause'}
              </button>
              {!AT_HOME && (
                <button type="button" className="demo__do" onClick={() => demoPlayer().skip()}>
                  Skip this game
                </button>
              )}
              <button
                type="button"
                className="demo__do"
                aria-pressed={xray}
                onClick={() => {
                  setXray({ on: !xray });
                  setOpen(false);
                }}
              >
                X-ray
              </button>
              <button type="button" className="demo__do" onClick={() => switchDemo(false)}>
                Stop the demo
              </button>
            </div>
            <p className="demo__title">What it does</p>
            <div className="demo__row">
              {kind('Walks the ways in and out', true)}
              {kind('Plays whole games', false)}
            </div>
            {tour && (
              <>
                <p className="demo__title">Parts of the walk</p>
                <div className="demo__row">
                  {PARTS.map((p, i) => (
                    <button key={p.title} type="button" className="demo__do" aria-pressed={tour.part === i} onClick={() => demoPlayer().part(i)}>
                      {i + 1}. {p.title}
                    </button>
                  ))}
                </div>
              </>
            )}
            <p className="demo__title">Go round</p>
            <div className="demo__row">
              {choice('Every game', null)}
              {GAMES.map((g) => choice(g.label, g.key))}
            </div>
            {here && !tour && offered.length > 0 && (
              <>
                <p className="demo__title">Deal {gameLabel(here)} by</p>
                <div className="demo__row">
                  {offered.map((r) => (
                    // A page of its own, dealt afresh by them; the one on the table is left.
                    <button key={r.ask} type="button" className="demo__do" aria-pressed={r.on} onClick={() => location.assign(`${gameHref(here)}?demo=${here}&rules=${encodeURIComponent(r.ask)}${SAM[demo().sam]}`)}>
                      {r.label}
                    </button>
                  ))}
                </div>
              </>
            )}
            {AT_HOME && <p className="demo__next">Next: {gameLabel(nextGame(demo()))}</p>}
          </div>
        )}
      </div>
      <div ref={finger} className="demo__finger" aria-hidden="true" />
    </>
  );
}
