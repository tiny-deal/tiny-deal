// SPDX-License-Identifier: AGPL-3.0-or-later
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { startingRules } from './dealRules';
import { knowsRules } from '../engine/houseRules';
import { HOUSE } from '../engine/specs';
import { GAME_KEYS, PREVIEW_GAMES, type GameKey, type GameView } from '../rooms/protocol';
import { loadGame, useGameApp } from './gameRegistry';
import { APP_CHANNEL } from '../version';
import { DrawReveal, Seating, Watching } from './Seating';
import { roomHref, rooms, savedName, soloHref } from './rooms';
import { FRIEND, INVITED } from './friend/mode';
import { isPretendCode } from './friend/code';
import { DEMO, DEMO_SAM, TOUR } from './demo/mode';
import { demoSees } from './demo/table';
import { dropUnfinished, loadCast, useLocalRoom } from './useLocalRoom';
import { openRoom, useRoom } from './useRoom';
import type { RoomSeatContext } from './useRoomLink';
import { GameOver } from './GameOver';
import { takeAsked } from './InvitePanel';
import { takeRoomCode } from './roomCode';
import { FEATURES } from './features';
import { Splash } from './Splash';
import { AT_HOME, pathHere, pathIs } from './home';
import { homeHref } from './gameList';
// The lab is its own chunk: no table needs it.
const Lab = lazy(() => import('./lab/Lab').then((m) => ({ default: m.Lab })));
const Tester = lazy(() => import('./Tester').then((m) => ({ default: m.Tester })));
const StrengthPage = lazy(() => import('./lab/StrengthPage').then((m) => ({ default: m.StrengthPage })));
const Daily = lazy(() => import('./daily/Daily').then((m) => ({ default: m.Daily })));
const Moonshots = lazy(() => import('./daily/Moonshots').then((m) => ({ default: m.Moonshots })));
const TvPage = lazy(() => import('./lab/TvPage').then((m) => ({ default: m.TvPage })));
const CostsPage = lazy(() => import('./lab/CostsPage').then((m) => ({ default: m.CostsPage })));
const UsagePage = lazy(() => import('./lab/UsagePage').then((m) => ({ default: m.UsagePage })));
// So is the pretend friend, which only a pre-release tab that asked for one ever fetches (friend/mode.ts).
const FriendPanel = lazy(() => import('./friend/FriendPanel').then((m) => ({ default: m.FriendPanel })));

/** The game a path names. Hearts is the default (our number one user, 2026-10-03): anything unknown. "/" is the splash. */
function gameFromPath(): GameKey {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const path = location.pathname.startsWith(base) ? location.pathname.slice(base.length) : location.pathname;
  const game = GAME_KEYS.find((g) => g === path.replace(/^\/+|\/+$/g, ''));
  if (!game) return 'hearts';
  // A game behind the pre-release flag is not released by its address either: on the released site it is Hearts.
  if (APP_CHANNEL === 'prod' && PREVIEW_GAMES.includes(game)) return 'hearts';
  return game;
}


/**
 * An address that skips the game's screen (`?go=`): `play` starts afresh, any unfinished game of it dropped (the owner,
 * 2026-10-26, D3 A), and deals; `resume` picks up the unfinished one; `table` opens a real room for friends to join.
 * Home once sent these; now it sends you to the screen, whose buttons they are, and they are kept for the links already
 * out there and the ones we make. Read once and taken out of the address, so a reload goes back to the hand. (`solo` is
 * read as `play`.)
 */
export type Go = 'play' | 'resume' | 'table' | null;
function takeGo(game: GameKey): Go {
  try {
    const params = new URLSearchParams(location.search);
    const go = params.get('go');
    if (go === null) return null;
    params.delete('go');
    const rest = params.toString();
    history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
    const read: Go = go === 'play' || go === 'solo' ? 'play' : go === 'resume' || go === 'table' ? go : null;
    if (read === 'play') dropUnfinished(game);
    return read;
  } catch {
    return null;
  }
}

/**
 * Path-based routing: "/" is the splash (Splash.tsx, phase F), and every game
 * has its own path (/german-whist, /hearts, /euchre…), which opens its screen
 * (Seating.tsx), or the hand this tab was in; an unknown path is Hearts. A
 * `?room=` link plays at a real table instead of a local one — every table,
 * solo included, is a room; solo's is just local to this tab and nobody
 * else can ever reach it, until an invite makes it real
 * (docs/plans/02-unify.md).
 */
export function Root() {
  // The lab's door: an address nothing links to (docs/backlog.md, phase 2).
  const [lab] = useState(() => FEATURES.lab && pathIs('lab'));
  // How strong the AIs are, on the same terms (docs/lab-dashboard.md, Strength).
  const [tester] = useState(() => new URLSearchParams(location.search).has('tester'));
  const [strength] = useState(() => FEATURES.lab && pathIs('strength'));
  const [daily] = useState(() => FEATURES.daily && pathIs('daily'));
  // The puzzles by number, or one of them: addresses to share, which nothing links to.
  const [moonshots] = useState(() => FEATURES.moonshots && /^moonshots(\/|$)/.test(pathHere()));
  const [tv] = useState(() => {
    // Its first address, `/live`, still leads there.
    if (FEATURES.lab && pathIs('live')) history.replaceState(null, '', `${import.meta.env.BASE_URL}tv${location.search}`);
    return FEATURES.lab && pathIs('tv');
  });
  const [usage] = useState(() => FEATURES.lab && pathIs('usage'));
  const [costs] = useState(() => FEATURES.lab && pathIs('costs'));
  if (lab)
    return (
      <Suspense fallback={null}>
        <Lab />
      </Suspense>
    );
  // A tester's browser, set up once by its link (tester.ts), on either site.
  if (tester)
    return (
      <Suspense fallback={null}>
        <Tester />
      </Suspense>
    );
  if (strength)
    return (
      <Suspense fallback={null}>
        <StrengthPage />
      </Suspense>
    );
  if (tv)
    return (
      <Suspense fallback={null}>
        <TvPage />
      </Suspense>
    );
  if (usage)
    return (
      <Suspense fallback={null}>
        <UsagePage />
      </Suspense>
    );
  if (costs)
    return (
      <Suspense fallback={null}>
        <CostsPage />
      </Suspense>
    );
  if (moonshots)
    return (
      <Suspense fallback={null}>
        <Moonshots />
      </Suspense>
    );
  if (daily)
    return (
      <Suspense fallback={null}>
        <Daily />
      </Suspense>
    );
  return <Home />;
}

function Home() {
  return AT_HOME ? <Splash /> : <Tables />;
}


function Tables() {
  // Read once: the page keeps its game for its whole life, even after the
  // address follows the table to another game (TableGate), or the local
  // room would be built again under it.
  // Taken out of the address bar at once (roomCode.ts: streamer-safe).
  const [code, setCode] = useState(takeRoomCode);
  const [game] = useState(gameFromPath);
  // Its table's chunk, fetched while the room opens.
  useEffect(() => void loadGame(game).catch(() => {}), [game]);
  const [go, setGo] = useState(() => takeGo(game));
  // A pretend friend's table is a real one as far as anything below knows: a code, and somebody else at it.
  const [friend] = useState(FRIEND !== null && FRIEND !== INVITED && code === null);
  // One who comes when invited: this page's rooms are pretend ones from the start, and the table is your own until then.
  const [pretend] = useState(FRIEND === INVITED && (code === null || isPretendCode(code)));
  const [set, setSet] = useState(!pretend);
  useEffect(() => {
    if (!set) void import('./friend').then((m) => (m.awaitFriend(), setSet(true)));
  }, [set]);
  useEffect(() => {
    if (!friend || code) return;
    let live = true;
    void import('./friend').then((m) => m.friendTable(game)).then((t) => live && setCode(t.code));
    return () => {
      live = false;
    };
  }, [friend, code, game]);
  // An arrival's ask is acted on once: a seating after End game is a fresh table, not another deal (the owner, 2026-10-26).
  const goUsed = useCallback(() => setGo(null), []);
  // Start a Table opens a fresh one at once: your own table would resume an unfinished game first, and deal you
  // into it (the owner, 2026-10-27). That game stays where it was, under Resume.
  if (!set || (friend && !code)) return null;
  if (!code && go === 'table') return <OpenTable game={game} />;
  return (
    <>
      <TableGate code={code} game={game} go={code ? null : go} goUsed={goUsed} />
      {/* A demo's Sam needs no telling what to do. */}
      {(friend || pretend) && DEMO_SAM === null && !TOUR && (
        <Suspense fallback={null}>
          <FriendPanel game={game} />
        </Suspense>
      )}
    </>
  );
}

/** The game on this table is played by rules this page is too old to know (src/engine/houseRules.ts). */
function NewerRules() {
  return (
    <div className="crashed" role="alert">
      <div className="crashed__card">
        <p className="crashed__title">This table has newer rules.</p>
        <p className="crashed__detail">This page is older than the game being played. Refresh to keep playing.</p>
        <button type="button" className="btn btn--primary" onClick={() => location.reload()}>
          Refresh
        </button>
        <a className="btn btn--quiet crashed__home" href={homeHref()}>
          Home
        </a>
      </div>
    </div>
  );
}

function GameFor({ game, net }: { game: GameKey; net: RoomSeatContext }) {
  const App = useGameApp(game);
  // A newer build dealt this game, by rules this one doesn't have: say so rather than play another game beside it.
  if (net.room.logGame === net.game.number && !knowsRules(HOUSE[game], net.room.log[0]?.action)) return <NewerRules />;
  return App ? <App net={net} /> : null;
}

/**
 * Every table, real or local: following a link (or simply opening the app)
 * seats you, and the table shows whatever phase it is in — seating between
 * games, the game for those playing it, a watching view for anyone who
 * isn't. See docs/flows.md, and docs/plans/02-unify.md for what makes a
 * local table a room like any other.
 */
function TableGate({
  code,
  game,
  go,
  goUsed,
}: {
  code: string | null;
  game: GameKey;
  go: Go;
  goUsed(): void;
}) {
  const client = code ? rooms() : null;
  const networked = useRoom(client, code, { name: savedName() });
  const local = useLocalRoom(code ? null : game, undefined, go === 'resume');
  const room = code ? networked : local;

  const view = room.room;
  const you = room.me?.you ?? null;
  const played = view && view.phase !== 'seating' ? (view.games[view.games.length - 1] ?? null) : null;
  useEffect(() => {
    if (DEMO) demoSees({ room, game: played });
  }, [room, played]);
  const seat = played && you !== null ? played.seats.indexOf(you) : -1;
  const role = view?.people.find((p) => p.id === you)?.role ?? null;
  // An arrival's ask (Play now, Resume) is for the table as it opens: opened already playing (a game resumed), it
  // has nothing to do, and must not act at the first seating after it, readying you at once (the owner, 2026-10-27).
  const opensPlaying = !!view && view.phase !== 'seating';
  useEffect(() => {
    if (go && opensPlaying) goUsed();
  }, [go, opensPlaying, goUsed]);
  const net = useMemo<RoomSeatContext | null>(
    () =>
      played && seat >= 0
        ? { room, game: played, me: seat, leave: () => location.assign(soloHref(played.game)), local: !code, assisted: !code && local.assisted }
        : null,
    [room, played, seat, code, local.assisted],
  );
  // Not playing it: watch it from a chair (the owner, 2026-10-26). Your own, if you were away; else an AI's, the same
  // one for as long as you watch (by your id), with a tap to take it. A game of people only is watched from above.
  const watched = played && role !== 'seated' ? (role === 'lapsed' && seat >= 0 ? seat : pickAiSeat(played, you)) : null;
  const watch = useMemo<RoomSeatContext | null>(
    () => (played && watched !== null ? { room, game: played, me: watched, leave: () => location.assign(homeHref()), local: !code, assisted: false, watching: true } : null),
    [room, played, watched, code],
  );

  // At your own table the address follows the game being played: the table
  // may choose another game at seating, and a reload must come back to that
  // game, which is the one saved (useLocalRoom), not the one you opened.
  const playing = !code && played && !played.over ? played.game : null;
  useEffect(() => {
    if (!playing) return;
    const path = new URL(soloHref(playing), location.href).pathname;
    if (location.pathname !== path) history.replaceState(null, '', path + location.hash);
  }, [playing]);

  const sawSeating = useRef(false);
  const [reveal, setReveal] = useState<number | null>(null);
  useEffect(() => {
    if (view?.phase === 'seating') sawSeating.current = true;
    else if (played && sawSeating.current) {
      sawSeating.current = false;
      if (played.draw.disputed) setReveal(played.number);
    }
  }, [view?.phase, played]);
  const endReveal = useCallback(() => setReveal(null), []);
  const drawn = played && reveal === played.number ? <DrawReveal game={played} onDone={endReveal} /> : null;
  // Come to a hand in progress, there is nowhere to say what was copied: not kept for a later seating either.
  useEffect(() => {
    if (code && opensPlaying) takeAsked();
  }, [code, opensPlaying]);
  const over = played && view?.phase === 'over' ? <GameOver room={room} game={played} rematch={code ? undefined : local.rematch} /> : null;


  if (code && !client) return <div className="room-wait" role="status">Rooms are not available on this copy of the game.</div>;
  if (!played) return <Seating code={code} room={room} local={code ? null : local} game={game} go={go} goUsed={goUsed} />;
  if (watch && room.logReady && room.logGame === played.number)
    return (
      <>
        <GameFor key={`${played.number}:${watch.me}:${room.returns ?? 0}`} game={played.game} net={watch} />
        {drawn}
        {over}
      </>
    );
  if (!net || role !== 'seated')
    return (
      <>
        <Watching code={code} room={room} game={played} />
        {drawn}
        {over}
      </>
    );
  if (!room.logReady || room.logGame !== played.number) return <Seating code={code} room={room} local={code ? null : local} game={game} go={go} goUsed={goUsed} />;
  return (
    <>
      {/* The same key as when your seat is watched, above: gone and back, it is the same table going on, unless it went on
          more than a trick without you: then it is drawn as it stands now. */}
      <GameFor key={`${played.number}:${net.me}:${room.returns ?? 0}`} game={played.game} net={net} />
      {drawn}
      {over}
    </>
  );
}

/** The AI seat a watcher watches: one of the game's AI seats, chosen by the watcher's id so it holds still. */
function pickAiSeat(game: GameView, you: number | null): number | null {
  const ais = game.seats.flatMap((id, seat) => (id === null ? [seat] : []));
  return ais.length === 0 ? null : ais[(you ?? 0) % ais.length]!;
}

/** A fresh Table for `game`, with your AIs and your house rules, opened and gone to (`?go=table`). */
function OpenTable({ game }: { game: GameKey }) {
  const [failed, setFailed] = useState(false);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    const api = rooms();
    if (!api) return setFailed(true);
    openRoom(api, game, savedName(), undefined, undefined, loadCast() ?? undefined, startingRules(game))
      .then((room) => location.assign(roomHref(game, room)))
      .catch((err) => {
        console.error('tiny-deal: the table could not be opened', err);
        setFailed(true);
      });
  }, [game]);
  return (
    <div className="room-wait" role="status">
      {failed ? (
        <>
          The table could not be opened. <a href={homeHref()}>Home</a>
        </>
      ) : (
        'Opening a table…'
      )}
    </div>
  );
}
