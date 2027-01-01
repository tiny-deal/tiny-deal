// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Home (phase F; docs/plans/23-between-games.md): what `/` opens on. A hand set down over the wordmark, a search by
 * name, and every game, each a link to its own screen (Seating.tsx), where everything about playing it is.
 */
import { useEffect, useMemo, useState } from 'react';
import { GAMES, gameHref, seatsText, type GameInfo, type GameKey } from './gameList';
import { PREVIEW_GAMES } from '../rooms/protocol';
import { CardView, SuitMark } from './CardView';
import { FEATURES } from './features';
import { FeltBar } from './Felt';
import { Sheet } from './Sheet';
import { Settings } from './Settings';
import { loadPrefs, savePrefs, type Prefs } from './storage';
import { applyLook } from './look';
import { putDown } from './useLocalRoom';
import { GAME_UI } from './gameRegistry';
import { APP_CHANNEL } from '../version';

/**
 * The games on offer, in the picker's order: every one with a reference match. The released site offers none behind the
 * flag; before release, a game behind the flag is offered once it has its match.
 */
const OFFERED = GAMES.filter((g) => !PREVIEW_GAMES.includes(g.key) || (APP_CHANNEL !== 'prod' && GAME_UI[g.key].backdrop !== undefined));

/** `/#hearts`, where a chosen game once lived: an old link or bookmark goes on to the game itself. */
const fromHash = (): GameInfo | undefined => {
  try {
    const h = decodeURIComponent(location.hash.slice(1));
    return OFFERED.find((g) => g.path === h);
  } catch {
    return undefined;
  }
};

export function Splash() {
  const [old] = useState(fromHash);
  useEffect(() => {
    document.title = 'tiny-deal';
    // Home is where a hand is put down: from here a game opens on its own screen, not in the middle of it.
    putDown();
    if (old) location.replace(gameHref(old.path));
  }, [old]);

  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [settings, setSettings] = useState(false);
  const onPrefs = (p: Prefs) => {
    setPrefs(p);
    savePrefs(p);
    applyLook(p.look);
  };

  if (old) return null;
  return (
    <div className="splash splash--directory">
      <div className="splash__bar">
        <FeltBar open={settings ? 'gear' : null} onSettings={() => setSettings(true)} />
      </div>
      <main className="splash__menu">
        <HomeHand />
        <h1 className="splash__wordmark" aria-label="tiny-deal">
          tiny
          <SuitMark suit="D" />
          deal
        </h1>
        <Directory />
      </main>
      <Sheet open={settings} title="Player Settings" onClose={() => setSettings(false)}>
        <Settings prefs={prefs} onPrefs={onPrefs} />
      </Sheet>
    </div>
  );
}

/** The house picks, in the house's order: the games to start with. Everything is also in the A–Z list below them. */
const HOUSE_PICKS: GameKey[] = ['hearts', 'euchre', 'german-whist', 'ninety-nine', 'oh-sht'];

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\*/g, 'i')
    .replace(/[^a-z0-9]/g, '');

/**
 * Home's directory (the owner, 2026-12-19, on Astra's mock): choose a house pick, or scroll on past them to every
 * game, A to Z, a plain list as long as it goes. Each game says how many it is for; the search finds by name and
 * nothing else, no filter by players. Built to hold thirty games as easily as five.
 */
/** How many games the directory lists before it leads with House picks. */
const HOUSE_PICKS_FROM = 10;

function Directory() {
  const [query, setQuery] = useState('');
  const az = useMemo(() => [...OFFERED].sort((a, b) => a.label.localeCompare(b.label, 'en')), []);
  const picks = HOUSE_PICKS.map((k) => OFFERED.find((g) => g.key === k)).filter((g): g is GameInfo => !!g);
  const q = fold(query);
  const found = q ? az.filter((g) => fold(g.label).includes(q)) : null;
  const row = (g: GameInfo) => (
    <li key={g.key}>
      <a className="splash__game" data-game={g.key} href={gameHref(g.path)}>
        <span className="splash__gamename">{g.label}</span>
        <span className="splash__seats">{seatsText(g)} players</span>
        <span className="splash__arrow" aria-hidden="true">
          ›
        </span>
      </a>
    </li>
  );
  return (
    <section className="splash__directory" aria-label="Choose a game">
      {FEATURES.daily && <DailyRow />}
      <label className="splash__find">
        <span className="splash__findicon" aria-hidden="true">
          ⌕
        </span>
        <input type="search" placeholder="Find a game" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a game" />
      </label>
      {found ? (
        found.length ? (
          <>
            <h2 className="splash__group">{found.length === 1 ? '1 game' : `${found.length} games`}</h2>
            <ul className="splash__games splash__games--list">{found.map(row)}</ul>
          </>
        ) : (
          <p className="splash__empty">
            No game is called that yet.{' '}
            <button type="button" onClick={() => setQuery('')}>
              Show every game
            </button>
          </p>
        )
      ) : (
        <>
          {/* House picks only once the list is long enough to need them (the owner, 2026-12-20: about ten games). */}
          {az.length >= HOUSE_PICKS_FROM && (
            <>
              <h2 className="splash__group">House picks</h2>
              <ul className="splash__games splash__games--list">{picks.map(row)}</ul>
            </>
          )}
          <h2 className="splash__group">All games · A–Z</h2>
          <ul className="splash__games splash__games--list">{az.map(row)}</ul>
        </>
      )}
    </section>
  );
}

/** The daily moonshot's door (docs/daily.md), first on Home: its name and no more (the owner, 2026-12-29). */
function DailyRow() {
  return (
    <a className="splash__daily" href={gameHref('daily')}>
      Daily Moonshot
      <span className="splash__arrow" aria-hidden="true">
        ›
      </span>
    </a>
  );
}

/** Home's hand: five cards set down by hand, a little askew, over the wordmark. */
function HomeHand() {
  return (
    <div className="splash__hand" aria-hidden="true">
      {(['QS', 'TD', 'KC', '7C', 'AH'] as const).map((c) => (
        <CardView key={c} card={c} size="hand" />
      ))}
    </div>
  );
}
