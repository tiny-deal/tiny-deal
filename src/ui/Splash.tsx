// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The splash (phase F, turn 1; docs/plans/23-between-games.md): what `/` opens on. The owner, 2026-10-25: *"the
 * table, a big wordmark (Tiny<>Deal), and the five games as big options. In the background, games between AIs playing
 * at high speed … rotating whole games of each game. Once a game is chosen, only that game's scripted matches play
 * behind the menu, and the choice is Solo or Start a Table."* And on seeing it: the cards moving as they do in a game,
 * not a slideshow, and nothing behind that is interface (*"just have the cards moving around as a backdrop"*).
 *
 * Behind the menu each game's real table plays its reference match (scripts/reference-match.mts) through the game's
 * own controller, as a table at which every move arrives from the room's log: each one is applied when the table is
 * still and flies as it does in play, so no AI thinks and nothing waits on a person. The room is this page's alone and
 * reaches no server; nothing is recorded or saved (BackdropContext keeps the shell quiet). Solo and Start a Table are
 * links to the game's own address, which a game's link has always opened straight away, with `?go=` saying what to do
 * on arrival (Root.tsx).
 */
import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GAMES, gameHref, seatsText, type GameInfo, type GameKey } from './gameList';
import { PREVIEW_GAMES, type LoggedAction } from '../rooms/protocol';
import { CardView, SuitMark } from './CardView';
import { FeltBar } from './Felt';
import { Sheet } from './Sheet';
import { Settings } from './Settings';
import { loadPrefs, savePrefs, type Prefs } from './storage';
import { applyLook } from './look';
import { hasUnfinished, useLocalRoom } from './useLocalRoom';
import { BackdropContext } from './stage';
import type { RoomController } from './useRoom';
import type { RoomSeatContext } from './useRoomLink';
import { GAME_UI, useGameApp } from './gameRegistry';
import { APP_CHANNEL } from '../version';

/**
 * The games on offer, in the picker's order: every one with a match to play behind it. The released site offers none
 * behind the flag; before release, a game behind the flag is offered once it has a match to play behind it.
 */
const OFFERED = GAMES.filter((g) => !PREVIEW_GAMES.includes(g.key) || (APP_CHANNEL !== 'prod' && GAME_UI[g.key].backdrop !== undefined));

/** The finished game stays a moment before the next one starts. */
const HOLD_MS = 2400;

const pathOf = (game: GameKey) => GAMES.find((g) => g.key === game)!.path;
const fromHash = (): GameKey | null => {
  const h = decodeURIComponent(location.hash.slice(1));
  return OFFERED.find((g) => g.path === h)?.key ?? null;
};

/** Where Solo and Start a Table go: the game's own address, told what to do there. */
export const goHref = (game: GameKey, go: 'play' | 'resume' | 'table') => `${gameHref(pathOf(game))}?go=${go}`;

export function Splash() {
  // The chosen game lives in the address, so Back returns to the directory.
  const [chosen, setChosen] = useState<GameKey | null>(fromHash);

  useEffect(() => {
    document.title = 'tiny-deal';
    const on = () => setChosen(fromHash());
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);

  const choose = (game: GameKey | null) => {
    history.pushState(
      null,
      '',
      game ? `#${pathOf(game)}` : location.pathname,
    );
    setChosen(game);
  };

  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [settings, setSettings] = useState(false);

  const onPrefs = (p: Prefs) => {
    setPrefs(p);
    savePrefs(p);
    applyLook(p.look);
  };

  const behind = useBehind(chosen);
  const info = chosen
    ? GAMES.find((g) => g.key === chosen)!
    : null;

  const unfinished = useMemo(
    () => (chosen ? hasUnfinished(chosen) : false),
    [chosen],
  );

  const wordmark = (
    <h1 className="splash__wordmark" aria-label="tiny-deal">
      tiny
      <SuitMark suit="D" />
      deal
    </h1>
  );

  return (
    <div
      className={`splash ${
        info ? 'splash--game' : 'splash--directory'
      }`}
      data-behind={behind.game}
    >
      <div className="splash__bar">
        {info && (
          <button
            type="button"
            className="splash__back"
            aria-label="Back to Home"
            onClick={() => choose(null)}
          >
            <span
              className="splash__back-arrow"
              aria-hidden="true"
            />
            Home
          </button>
        )}

        <FeltBar
          open={settings ? 'gear' : null}
          onSettings={() => setSettings(true)}
        />
      </div>

      <main className="splash__menu">
        {info ? (
          <>
            <div className="splash__identity">
              <LiveHand
                layerKey={
                  behind.layers.find((l) => !l.leaving)!.key
                }
              >
                <BackdropContext.Provider value={true}>
                  {behind.layers.map((l) =>
                    l.game === info.key ? (
                      <Layer key={l.key} leaving={l.leaving}>
                        <Quietly onError={behind.next}>
                          <Backdrop
                            game={l.game}
                            start={!l.pending}
                            onOver={behind.next}
                          />
                        </Quietly>
                      </Layer>
                    ) : null,
                  )}
                </BackdropContext.Provider>
              </LiveHand>

              {wordmark}
            </div>

            <GameChoices
              info={info}
              unfinished={unfinished}
            />
          </>
        ) : (
          <>
            <HomeHand />
            {wordmark}
            <Directory onChoose={choose} />
          </>
        )}
      </main>

      <Sheet
        open={settings}
        title="Player Settings"
        onClose={() => setSettings(false)}
      >
        <Settings prefs={prefs} onPrefs={onPrefs} />
      </Sheet>
    </div>
  );
}

/**
 * Home's hand, alive.
 *
 * The replay still has a whole viewport in which to lay out its real
 * table. Only the aperture around our seat is visible. Align to the
 * felt, not to the viewport: the scoreboard occupies a strip on a
 * phone and a column on a wide laptop.
 *
 * Translate the scene, never scale it. In particular, the difference
 * between any two card/deck client rects remains a distance in the
 * match's own CSS pixels.
 */
function LiveHand({
  layerKey,
  children,
}: {
  layerKey: number;
  children: ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;

    let resize: ResizeObserver | undefined;

    const attach = () => {
      const felt = el.querySelector<HTMLElement>(
        '.splash__layer:not(.splash__layer--leaving) .felt',
      );

      // The local controller may not have produced its table yet.
      if (!felt) return;

      mounted.disconnect();

      const place = () => {
        const scene = el.getBoundingClientRect();
        const table = felt.getBoundingClientRect();

        if (!table.width || !table.height) return;

        // Relative measurements cancel any existing translation.
        // CSS puts the scene's left edge at the aperture's centre,
        // and its bottom edge at the aperture's bottom.
        const x = table.left - scene.left + table.width / 2;
        const y = scene.bottom - table.bottom;

        el.style.setProperty('--live-x', `${-x}px`);
        el.style.setProperty('--live-y', `${y}px`);
        el.dataset.placed = '';
      };

      resize = new ResizeObserver(place);
      resize.observe(el);
      resize.observe(felt);
      place();
    };

    const mounted = new MutationObserver(attach);

    mounted.observe(el, {
      childList: true,
      subtree: true,
    });

    attach();

    return () => {
      mounted.disconnect();
      resize?.disconnect();
    };
  }, [layerKey]);

  return (
    <div
      className="splash__aperture"
      aria-hidden="true"
      inert
    >
      <div ref={stage} className="splash__behind">
        {children}
      </div>
    </div>
  );
}

/**
 * A directory row, opened.
 *
 * One accent represents the likeliest next action. A saved game takes
 * precedence over starting afresh. The other routes retain the
 * directory's ruled-list vocabulary.
 */
function GameChoices({
  info,
  unfinished,
}: {
  info: GameInfo;
  unfinished: boolean;
}) {
  return (
    <section
      className="splash__chosen"
      aria-labelledby="splash-game-name"
    >
      <header className="splash__game-heading">
        <h2
          id="splash-game-name"
          className="splash__name"
        >
          {info.label}
        </h2>

        <span className="splash__seats">
          {seatsText(info)} players
        </span>
      </header>

      <div className="splash__go">
        {unfinished && (
          <a
            className="btn btn--primary splash__resume"
            href={goHref(info.key, 'resume')}
          >
            Resume previous game
          </a>
        )}

        <a
          className={
            unfinished
              ? 'splash__route splash__play'
              : 'btn btn--primary splash__play'
          }
          href={goHref(info.key, 'play')}
        >
          {unfinished ? (
            <>
              <span>Play now</span>

              <span className="splash__route-note">
                New game
              </span>

              <span
                className="splash__route-arrow"
                aria-hidden="true"
              />
            </>
          ) : (
            'Play now'
          )}
        </a>

        <a
          className="splash__route splash__table"
          href={goHref(info.key, 'table')}
        >
          <span>Start a Table</span>

          <span className="splash__route-note">
            With friends
          </span>

          <span
            className="splash__route-arrow"
            aria-hidden="true"
          />
        </a>
      </div>
    </section>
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

function Directory({ onChoose }: { onChoose(game: GameKey): void }) {
  const [query, setQuery] = useState('');
  const az = useMemo(() => [...OFFERED].sort((a, b) => a.label.localeCompare(b.label, 'en')), []);
  const picks = HOUSE_PICKS.map((k) => OFFERED.find((g) => g.key === k)).filter((g): g is GameInfo => !!g);
  const q = fold(query);
  const found = q ? az.filter((g) => fold(g.label).includes(q)) : null;
  const row = (g: GameInfo) => (
    <li key={g.key}>
      <button type="button" className="splash__game" data-game={g.key} onClick={() => onChoose(g.key)}>
        <span className="splash__gamename">{g.label}</span>
        <span className="splash__seats">{seatsText(g)} players</span>
        <span className="splash__arrow" aria-hidden="true">
          ›
        </span>
      </button>
    </li>
  );
  return (
    <section className="splash__directory" aria-label="Choose a game">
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

/**
 * Which match plays behind. With no game chosen, a whole game of each game in turn, starting anywhere; with one
 * chosen, that game's, again and again. `next` is called when the match behind is over.
 *
 * Changing matches never blinks (the owner, 2026-10-26, D2 A: *"the cards all went into a pile, then went in front of
 * the dealer before seamlessly merging into the new replay … the ghost players just toss their cards in and re-deal"*):
 * the table going is kept on top while its cards fly to the deck of the one coming, set up underneath; then in one
 * frame the old goes and the new deals from that deck.
 */
interface BehindLayer {
  key: number;
  game: GameKey;
  /** The table going: its cards gather, on top. */
  leaving: boolean;
  /** The table coming: set up, not yet shown. */
  pending: boolean;
}

/** How long the cards take to reach the next table's deck before it deals. */
const GATHER_MS = 560;

function useBehind(chosen: GameKey | null): { game: GameKey; layers: BehindLayer[]; next(): void } {
  const nextKey = useRef(1);
  const [layers, setLayers] = useState<BehindLayer[]>(() => [
    { key: 0, game: chosen ?? OFFERED[Math.floor(Math.random() * OFFERED.length)]!.key, leaving: false, pending: false },
  ]);
  const current = layers.find((l) => !l.leaving)!;
  const swap = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(swap.current), []);

  const switchTo = useCallback((pick: (game: GameKey) => GameKey) => {
    setLayers((ls) => {
      const going = ls.find((l) => l.leaving) ?? { ...ls.find((l) => !l.leaving)!, leaving: true, pending: false };
      const from = ls.find((l) => !l.leaving)!.game;
      return [{ key: nextKey.current++, game: pick(from), leaving: false, pending: true }, going];
    });
    window.clearTimeout(swap.current);
    swap.current = window.setTimeout(() => setLayers((ls) => ls.filter((l) => !l.leaving).map((l) => ({ ...l, pending: false }))), GATHER_MS);
  }, []);

  // Choosing a game starts its match at once; going back to all five carries on from there.
  useEffect(() => {
    if (chosen && chosen !== current.game) switchTo(() => chosen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen]);
  const chosenRef = useRef(chosen);
  chosenRef.current = chosen;
  const next = useCallback(() => {
    window.setTimeout(() => {
      switchTo((g) => chosenRef.current ?? OFFERED[(OFFERED.findIndex((o) => o.key === g) + 1) % OFFERED.length]!.key);
    }, HOLD_MS);
  }, [switchTo]);
  return { game: current.game, layers, next };
}

/**
 * One table behind the menu. Going, its cards fly from wherever they lie straight to the next table's deck, which then
 * deals (the owner, 2026-10-26: simpler than a pile before the Dealer, and plenty good enough).
 */
function Layer({ leaving, children }: { leaving: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!leaving || !el) return;
    const cards = [...el.querySelectorAll<HTMLElement>('.card')];
    // The next table is set up underneath, its deck where its Dealer will deal from; it may take a frame or two to
    // appear. Failing that, the middle of the table.
    const deck = () => {
      const next = [...(el.parentElement?.querySelectorAll('.splash__layer:not(.splash__layer--leaving)') ?? [])].find((l) => l !== el);
      return next?.querySelector('[data-anchor="pack"], [data-anchor="stock"]')?.getBoundingClientRect() ?? null;
    };
    const middle = () =>
      (el.querySelector('.kit4__middle, .kit3__middle, .kit5__middle, .kit__middle') ?? el.querySelector('.felt'))?.getBoundingClientRect() ?? null;
    let raf = 0;
    let tries = 0;
    const fly = () => {
      const at = deck() ?? (++tries < 8 ? null : middle());
      if (!at || at.width === 0) {
        raf = requestAnimationFrame(fly);
        return;
      }
      const tx = at.left + at.width / 2;
      const ty = at.top + at.height / 2;
      cards.forEach((card, i) => {
        const r = card.getBoundingClientRect();
        if (r.width === 0) return;
        card.style.transition = `transform ${GATHER_MS - 160}ms cubic-bezier(0.4, 0, 0.2, 1) ${Math.min(i * 5, 80)}ms`;
        card.style.transform = `translate(${tx - (r.left + r.width / 2)}px, ${ty - (r.top + r.height / 2)}px)`;
      });
    };
    raf = requestAnimationFrame(fly);
    return () => cancelAnimationFrame(raf);
  }, [leaving]);
  return (
    <div ref={ref} className={`splash__layer ${leaving ? 'splash__layer--leaving' : ''}`}>
      {children}
    </div>
  );
}

/**
 * One game's match, played on its real table. The table is a staged local one (never saved); its log is the whole
 * match from the start, and nobody at it may move (`me` is no one), so its controller applies the log one move at a
 * time, each when the table is still, with the flights of a real game. The room's `over` is the cue for the next match.
 */
function Backdrop({ game, start, onOver }: { game: GameKey; /** Shown and dealt: until then only set up, under the table going. */ start: boolean; onOver(): void }) {
  const local = useLocalRoom(game, true);
  const view = local.room;
  const played = view && view.phase !== 'seating' ? (view.games[view.games.length - 1] ?? null) : null;
  const match = GAME_UI[game].backdrop!;
  const whole = useMemo<LoggedAction[]>(() => match.actions.map((action, index) => ({ index, seat: 0, action })), [match]);
  // A controller builds its game from the log it mounts with, without a flight: so the table mounts on an empty log,
  // and the match arrives just after, to be played out move by move.
  const [arrived, setArrived] = useState(false);
  // A match joined partway (`from`) mounts with what is already played, shown at once, and plays on from there.
  const joined = useMemo(() => whole.slice(0, match.from ?? 0), [whole, match]);
  const log = arrived ? whole : joined;
  const overRef = useRef(onOver);
  overRef.current = onOver;
  const done = useRef(false);
  const room = useMemo<RoomController | null>(
    () =>
      played
        ? {
            room: view,
            log,
            logGame: played.number,
            logReady: true,
            moved: null,
            me: null,
            error: null,
            gone: false,
            move: async (m) => {
              if (m.type === 'over' && !done.current) {
                done.current = true;
                overRef.current();
              }
            },
            append: async () => false,
          }
        : null,
    [view, played, log],
  );
  const net = useMemo<RoomSeatContext | null>(
    // Waiting under the table going, it is drawn undealt, its deck before its Dealer, for the cards going to fly to;
    // shown, it deals (the owner, 2026-10-26).
    () => (room && played ? { room, game: { ...played, seed: match.seed, dealer: match.dealer, dealt: start }, me: 0, leave: () => {}, local: true, assisted: false } : null),
    [room, played, match, start],
  );
  // Its table is its own chunk: the match arrives only once the table is here to mount on the empty log.
  const App = useGameApp(game);
  const ready = net !== null && start && App !== null;
  useEffect(() => {
    if (ready) setArrived(true);
  }, [ready]);
  if (!net || !App) return null;
  return <App net={net} />;
}

/**
 * The backdrop is scenery, so it must never take the splash down with it (CLAUDE.md rule 9): a match that fails is
 * dropped, quietly, and the next one starts.
 */
class Quietly extends Component<{ onError(): void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.warn('tiny-deal: the match behind the splash failed, so the next one plays', err);
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
